'use strict';

// SG00: reproducible, read-only inventory of the bundled native Prism corpus.
// Native contents are never copied into the report or a generated program archive.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const JSZip = require('../libs/jszip.min.js');
const prismBinary = require('../js/shared/prismBinary.js');
const sourceModel = require('../js/shared/prismSourceModel.js');
const semantics = require('../js/shared/prismGraphSemantics.js');

const DEFAULT_INPUT = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary');
const MAX_DOCUMENT = 128 * 1024 * 1024;
const MAX_GRAPH = 32 * 1024 * 1024;
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inflate = (bytes, expanded) => zlib.inflateSync(bytes, { maxOutputLength: expanded });
const count = (counts, key) => { counts[key] = (counts[key] || 0) + 1; };

async function collectFiles(directory, base = directory){
  const collected = [];
  for(const entry of (await fs.readdir(directory, { withFileTypes: true }))
    .sort((left, right) => left.name < right.name ? -1 : (left.name > right.name ? 1 : 0))){
    const full = path.join(directory, entry.name);
    if(entry.isDirectory()) collected.push(...await collectFiles(full, base));
    else if(entry.isFile() && /\.(prism|pzfx)$/i.test(entry.name)){
      collected.push({ path: full, relative: path.relative(base, full).split(path.sep).join('/') });
    }
  }
  return collected;
}

function summarizeGraph(binary, binaryInfo, descriptor){
  const objects = binaryInfo.graphObjectTree || [];
  const profiles = {};
  const mirrors = { matched: 0, mismatched: 0, unknown: 0 };
  for(const object of objects){
    count(profiles, object.profile || 'unknown');
    count(mirrors, object.mirror ? (object.mirror.coordinateMatch && object.mirror.stateMatch
      ? 'matched' : 'mismatched') : 'unknown');
  }
  return {
    ...descriptor, binarySha256: sha(binary),
    family: binaryInfo.graphFamilyEvidence?.family || 'unknown',
    familyConfidence: binaryInfo.graphFamilyEvidence?.confidence || 'unresolved',
    familyCandidates: binaryInfo.graphFamilyEvidence?.candidates || [],
    drawingObjectCount: objects.length, profiles, mirrors,
    nativePlotReferences: Array.isArray(binaryInfo.seriesStyles)
      ? binaryInfo.seriesStyles.length : null,
    graphObjectDiagnostics: (binaryInfo.graphObjectDiagnostics || []).map(entry => entry.code)
  };
}

// Audit-time independent byte verification. The semantic builder never reads
// the source buffer; these assertions catch accidental false native anchors.
function verifyNativeFieldAnchors(binary, view){
  const bytes = Buffer.from(binary);
  let fieldSpans = 0;
  let geometrySpans = 0;
  const check = site => {
    const offset = site.recordOffset;
    if(!Number.isSafeInteger(offset) || offset < 0 || offset + 6 > bytes.length)
      throw new Error('Semantic origin has no bounded native record header');
    const size = bytes.readUInt32LE(offset + 2);
    if(bytes.readUInt16LE(offset) !== Number.parseInt(site.recordType, 16)
      || size !== site.recordSize || site.payloadOffset < offset + 6 || site.payloadOffset + site.byteWidth > offset + 6 + size)
      throw new Error('Semantic origin lies outside its declared native record');
    const position = site.payloadOffset;
    const actual = site.encoding === 'u8-le' ? bytes.readUInt8(position)
      : site.encoding === 'u16-le' ? bytes.readUInt16LE(position)
      : site.encoding === 'u32-le' ? bytes.readUInt32LE(position)
      : site.encoding === 'f64-le' ? bytes.readDoubleLE(position) : null;
    if(actual !== null && !Object.is(actual, site.observedValue))
      throw new Error('Semantic source value does not match native bytes');
  };
  for(const field of view.fields){
    for(const site of field.provenance){ check(site); fieldSpans++; }
  }
  for(const drawing of view.objects){
    for(const site of drawing.geometry?.provenance || []){ check(site); geometrySpans++; }
  }
  return { fieldSpans, geometrySpans };
}

async function analyzePrism(bytes){
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const documentEntry = archive.file('document.json');
  if(!documentEntry) return { graphs: [], status: 'missing-document-json' };
  const document = JSON.parse(await documentEntry.async('string'));
  const declared = new Set(Array.isArray(document.sheets?.graphs) ? document.sheets.graphs : []);
  const stored = Object.keys(archive.files).filter(name => /^graphs\/[^/]+\/data\.bin$/.test(name))
    .map(name => name.split('/')[1]);
  const ids = [...new Set([...declared, ...stored])].sort();
  const graphInfoById = new Map();
  const binaries = new Map();
  const graphs = [];
  for(const uid of ids){
    const file = archive.file(`graphs/${uid}/data.bin`);
    if(!file){
      graphs.push({ uid, status: 'missing-graph-pcff', family: 'unknown' });
      continue;
    }
    const binary = await file.async('uint8array');
    if(binary.length > MAX_GRAPH) throw new Error('Graph PCFF member exceeds size limit');
    const info = await prismBinary.inspect(binary, inflate);
    if(!info){
      graphs.push({ uid, status: 'unsupported-graph-format', family: 'unknown' });
      continue;
    }
    graphInfoById.set(uid, info);
    binaries.set(uid, binary);
    graphs.push(summarizeGraph(binary, info, { uid, status: 'pcff-decoded',
      declaredActive: declared.has(uid),
      semanticStatus: declared.has(uid) ? 'not-built' : 'undeclared-physical-member' }));
  }
  const docHash = sha(bytes);
  // Use the production source index, not a second source-ownership implementation.
  const readJson = async name => {
    const entry = archive.file(name);
    if(!entry) return null;
    return JSON.parse(await entry.async('string'));
  };
  const index = await sourceModel.buildModernIndex({
    sourceHash: docHash, document, readJson,
    readBinaryInfo: async (_sheet, locator) => graphInfoById.get(locator) || null
  });
  for(const graph of graphs){
    if(graph.status !== 'pcff-decoded' || !graph.declaredActive) continue;
    const binary = binaries.get(graph.uid);
    const info = graphInfoById.get(graph.uid);
    const record = index.graphsByUidOrLocator.get(graph.uid);
    try {
      const view = semantics.build({
        source: { transport: 'prism', sourceSha256: docHash, serializer: 'pcffgra4',
          formatVersion: document.formatVersion, prismVersion: document.createdBy?.version,
          platform: document.createdBy?.platform },
        graph: { uid: record?.uid || graph.uid, locator: graph.uid,
          sourceBinarySha256: sha(binary) },
        sourceIndex: index, binaryInfo: info
      });
      graph.nativeSpanVerification = verifyNativeFieldAnchors(binary, view);
      graph.semanticStatus = 'built-read-only';
      graph.semanticNodes = view.objects.length;
      graph.plotReferenceCount = view.coverage.plotReferenceCount;
      graph.semanticRoles = {};
      graph.semanticRelations = {};
      for(const node of view.objects){
        if(node.nativeRole === 'drawing' && node.semanticRole) count(graph.semanticRoles, node.semanticRole);
      }
      for(const edge of view.edges){
        if(!['contains', 'plots-dataset', 'references'].includes(edge.relation)){
          count(graph.semanticRelations, edge.relation);
        }
      }
      graph.semanticFieldRoles = {};
      graph.semanticFieldStatuses = {};
      graph.anchoredFieldCount = 0;
      graph.fieldAnchorCount = 0;
      graph.anchoredDrawingGeometryCount = view.objects.filter(node =>
        node.nativeRole === 'drawing' && node.geometry?.provenance?.length === 2).length;
      for(const field of view.fields){
        count(graph.semanticFieldRoles, field.role);
        count(graph.semanticFieldStatuses, field.readStatus);
        graph.fieldAnchorCount += field.provenance.length;
        if(field.provenance.length) graph.anchoredFieldCount++;
      }
      graph.unresolvedDiagnostics = view.diagnostics.map(entry => entry.code);
    }catch(error){
      graph.semanticStatus = 'unresolved';
      graph.semanticError = String(error?.message || error);
    }
  }
  return { graphs, status: 'indexed', formatVersion: document.formatVersion || null,
    prismVersion: document.createdBy?.version || null,
    activeAnalysisCount: Array.isArray(document.sheets?.analyses) ? document.sheets.analyses.length : 0,
    sourceIndexErrorCount: index.errors.length, sourceIndexUnresolvedCount: index.unresolvedReferences.length };
}

function decodeXml(bytes){
  if(bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le');
  if(bytes[0] === 0xfe && bytes[1] === 0xff){
    const copy = Buffer.from(bytes.subarray(2));
    if(copy.length % 2 !== 0) throw new Error('Truncated UTF-16 XML document');
    return copy.swap16().toString('utf16le');
  }
  return bytes.toString('utf8');
}

async function analyzePzfx(bytes){
  const xml = decodeXml(bytes);
  const templates = [...xml.matchAll(/<Template(?:\s[^>]*)?>([\s\S]*?)<\/Template>/gi)];
  if(!templates.length) return { status: 'no-pcff-template', graphs: [] };
  const graphs = [];
  for(let templateIndex = 0; templateIndex < templates.length; templateIndex += 1){
    const packed = Buffer.from(templates[templateIndex][1].replace(/\s/g, ''), 'base64');
    const decoded = zlib.inflateSync(packed, { maxOutputLength: MAX_GRAPH });
    const members = prismBinary.extractTemplateGraphs(decoded);
    for(let graphIndex = 0; graphIndex < members.length; graphIndex += 1){
      const binary = members[graphIndex].bytes;
      const info = await prismBinary.inspect(binary, inflate);
      if(!info) continue;
      graphs.push(summarizeGraph(binary, info, {
        uid: null, locator: `template:${templateIndex}:${graphIndex}`,
        status: 'pcff-decoded', semanticStatus: 'source-index-not-joined'
      }));
    }
  }
  return { status: 'template-decoded', graphs };
}

async function audit(input = DEFAULT_INPUT){
  const files = await collectFiles(input);
  const entries = [];
  const families = {};
  const profiles = {};
  const statuses = {};
  const semanticRoles = {};
  const semanticRelations = {};
  const roleCoverageByFamily = {};
  const fieldCoverageByFamily = {};
  const fieldRoles = {};
  const fieldStatuses = {};
  let verifiedFieldAnchorCount = 0;
  let verifiedGeometryAnchorCount = 0;
  let anchoredFieldCount = 0;
  let fieldAnchorCount = 0;
  let anchoredDrawingGeometryCount = 0;
  let nativeGraphSections = 0;
  let semanticallyIndexed = 0;
  let detectedAnalyses = 0;
  const uniqueBinaries = new Set();
  for(const file of files){
    const bytes = await fs.readFile(file.path);
    const transport = path.extname(file.path).slice(1).toLowerCase();
    const entry = { path: file.relative, transport, fileSha256: sha(bytes) };
    try {
      if(bytes.length > MAX_DOCUMENT) throw new Error('Document exceeds size limit');
      Object.assign(entry, transport === 'prism'
        ? await analyzePrism(bytes) : await analyzePzfx(bytes));
    }catch(error){
      entry.status = 'decode-error';
      entry.error = String(error?.message || error);
      entry.graphs = [];
    }
    count(statuses, entry.status);
    detectedAnalyses += entry.activeAnalysisCount || 0;
    for(const graph of entry.graphs){
      nativeGraphSections++;
      if(graph.binarySha256) uniqueBinaries.add(graph.binarySha256);
      if(graph.semanticStatus === 'built-read-only') semanticallyIndexed++;
      count(families, graph.family || 'unknown');
      const family = graph.family || 'unknown';
      if(!roleCoverageByFamily[family]) roleCoverageByFamily[family] = {
        joinedGraphs: 0, resolvedRoleGraphs: 0, roles: {}, relations: {}
      };
      if(graph.semanticStatus === 'built-read-only'){
        if(!fieldCoverageByFamily[family]) fieldCoverageByFamily[family] = {
          joinedGraphs: 0, fields: {}, statuses: {}, anchoredFields: 0,
          fieldAnchors: 0, anchoredDrawingGeometry: 0
        };
        const fieldCoverage = fieldCoverageByFamily[family];
        fieldCoverage.joinedGraphs++;
        verifiedFieldAnchorCount += graph.nativeSpanVerification.fieldSpans;
        verifiedGeometryAnchorCount += graph.nativeSpanVerification.geometrySpans;
        anchoredFieldCount += graph.anchoredFieldCount;
        fieldAnchorCount += graph.fieldAnchorCount;
        anchoredDrawingGeometryCount += graph.anchoredDrawingGeometryCount;
        fieldCoverage.anchoredFields += graph.anchoredFieldCount;
        fieldCoverage.fieldAnchors += graph.fieldAnchorCount;
        fieldCoverage.anchoredDrawingGeometry += graph.anchoredDrawingGeometryCount;
        for(const [role, total] of Object.entries(graph.semanticFieldRoles)){
          fieldRoles[role] = (fieldRoles[role] || 0) + total;
          fieldCoverage.fields[role] = (fieldCoverage.fields[role] || 0) + total;
        }
        for(const [status, total] of Object.entries(graph.semanticFieldStatuses)){
          fieldStatuses[status] = (fieldStatuses[status] || 0) + total;
          fieldCoverage.statuses[status] = (fieldCoverage.statuses[status] || 0) + total;
        }
        const coverage = roleCoverageByFamily[family];
        coverage.joinedGraphs++;
        if(Object.keys(graph.semanticRoles || {}).length) coverage.resolvedRoleGraphs++;
        for(const [name, total] of Object.entries(graph.semanticRoles || {})){
          semanticRoles[name] = (semanticRoles[name] || 0) + total;
          coverage.roles[name] = (coverage.roles[name] || 0) + total;
        }
        for(const [name, total] of Object.entries(graph.semanticRelations || {})){
          semanticRelations[name] = (semanticRelations[name] || 0) + total;
          coverage.relations[name] = (coverage.relations[name] || 0) + total;
        }
      }
      for(const [name, total] of Object.entries(graph.profiles || {})){
        profiles[name] = (profiles[name] || 0) + total;
      }
    }
    entries.push(entry);
  }
  return { schemaVersion: 1, inputKind: 'bundled-fixtures', fileCount: files.length,
    nativeGraphSections, uniqueGraphBinaries: uniqueBinaries.size,
    semanticallyIndexed, nativeAnalysisEntries: detectedAnalyses,
    families, profiles, semanticRoles, semanticRelations, roleCoverageByFamily,
    fieldCoverageByFamily, fieldRoles, fieldStatuses,
    anchoredFieldCount, fieldAnchorCount, anchoredDrawingGeometryCount,
    verifiedFieldAnchorCount, verifiedGeometryAnchorCount,
    fileStatuses: statuses, entries };
}

function relationAtlas(report){
  return {
    schemaVersion: 1,
    evidenceLevel: 'E1/native-structural-source-cross-reference-only',
    fileCount: report.fileCount,
    nativeGraphSections: report.nativeGraphSections,
    uniqueGraphBinaries: report.uniqueGraphBinaries,
    semanticallyIndexed: report.semanticallyIndexed,
    families: report.families,
    semanticRoles: report.semanticRoles,
    semanticRelations: report.semanticRelations,
    roleCoverageByFamily: report.roleCoverageByFamily,
    limitations: [
      'Only declared active modern graphs have source-index-joined views; PZFX sections are not yet joined.',
      'Radial 0x002F six-byte references remain unclassified, not silently mapped to plot IDs.',
      'Axis spines, custom ticks, annotations and physical coordinate transforms remain unverified.',
      'No owner-state, rendering, .graph recovery or native Prism edit certification is implied.'
    ]
  };
}

function fieldAtlas(report){
  return {
    schemaVersion: 1,
    evidenceLevel: 'E1/native-record-location-only',
    fileCount: report.fileCount,
    nativeGraphSections: report.nativeGraphSections,
    semanticallyIndexed: report.semanticallyIndexed,
    families: report.families,
    fieldRoles: report.fieldRoles,
    fieldStatuses: report.fieldStatuses,
    anchoredFieldCount: report.anchoredFieldCount,
    fieldAnchorCount: report.fieldAnchorCount,
    anchoredDrawingGeometryCount: report.anchoredDrawingGeometryCount,
    verifiedFieldAnchorCount: report.verifiedFieldAnchorCount,
    verifiedGeometryAnchorCount: report.verifiedGeometryAnchorCount,
    fieldCoverageByFamily: report.fieldCoverageByFamily,
    limitations: [
      'Source locations and cross-record agreement prove E1 decoding only, not Prism semantic precedence.',
      'Color values overridden by compressed property trees are not assigned speculative PCFF origins.',
      'Text style records are anchored as opaque run records, not independently writable font fields.',
      'Native drawing coordinates retain unknown units; automatic values are not promoted to effective bounds.',
      'No component projection, renderer certification, .graph recovery or native writer permission is asserted.'
    ]
  };
}

async function main(){
  const inputIndex = process.argv.indexOf('--input');
  const outputIndex = process.argv.indexOf('--output');
  const relationIndex = process.argv.indexOf('--relation-output');
  const fieldIndex = process.argv.indexOf('--field-output');
  const input = inputIndex < 0 ? DEFAULT_INPUT : path.resolve(process.argv[inputIndex + 1]);
  const output = outputIndex < 0 ? null : path.resolve(process.argv[outputIndex + 1]);
  const relationOutput = relationIndex < 0 ? null : path.resolve(process.argv[relationIndex + 1]);
  const fieldOutput = fieldIndex < 0 ? null : path.resolve(process.argv[fieldIndex + 1]);
  const report = await audit(input);
  const json = JSON.stringify(report, null, 2) + '\n';
  if(output){
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, json);
  }
  if(relationOutput){
    await fs.mkdir(path.dirname(relationOutput), { recursive: true });
    await fs.writeFile(relationOutput, JSON.stringify(relationAtlas(report), null, 2) + '\n');
  }
  if(fieldOutput){
    await fs.mkdir(path.dirname(fieldOutput), { recursive: true });
    await fs.writeFile(fieldOutput, JSON.stringify(fieldAtlas(report), null, 2) + '\n');
  }
  if(output || relationOutput || fieldOutput){
    console.log(`Prism semantic audit: ${report.fileCount} documents, `
      + `${report.nativeGraphSections} graph sections, ${report.semanticallyIndexed} joined native views`);
  }else process.stdout.write(json);
}

if(require.main === module){
  main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
}
module.exports = Object.freeze({ audit, analyzePrism, analyzePzfx, collectFiles, relationAtlas, fieldAtlas,
  verifyNativeFieldAnchors });
