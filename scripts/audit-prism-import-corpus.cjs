'use strict';

// Compare native Prism graphs with the real Graphitix file-import workflow.
// Inputs are read-only. Native Prism exports and Graphitix screenshots are
// written beneath the selected artifacts directory.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const pako = require('pako');
const prismBinary = require('../js/shared/prismBinary.js');
const tableImport = require('../js/shared/tableImport.js');
const { JSDOM } = require('jsdom');
const { chromium } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../e2e/helpers/vendorOverrides');

const ROOT = path.resolve(__dirname, '..');
const INPUT = path.resolve(argument('--input') || 'C:/Users/Michel/Documents/testfiles');
const OUTPUT = path.resolve(argument('--output') || path.join(ROOT, 'artifacts/prism-import-corpus',
  new Date().toISOString().replace(/[:.]/g, '-')));
const PHASE = argument('--phase') || 'all';
const PROJECT_FILTER = argument('--project') || '';
const FOCUSED_RECEIPTS_ARG = argument('--focused-receipts');
const FOCUSED_RECEIPTS = FOCUSED_RECEIPTS_ARG ? path.resolve(FOCUSED_RECEIPTS_ARG) : '';
const RESUME_RENDER = process.argv.includes('--resume');
const PRISM = process.env.PRISM_EXE;
const BASE_URL = process.env.PRISM_AUDIT_BASE_URL || '';
const MAX_TEMPLATE_BYTES = 128 * 1024 * 1024;

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || '' : '';
}

function matchApplicationReceipt(traces, result) {
  const ownerTabId = String(result?.prismImportOwnerTabId || '');
  const tableId = String(result?.prismTableId || '');
  const graphId = String(result?.prismGraphAssociation?.graphSheetId
    || result?.prismGraphAssociation?.graphId || '');
  if (!ownerTabId || !graphId) return null;
  return [...(Array.isArray(traces) ? traces : [])].reverse().find(trace => trace.event === 'application'
    && String(trace.tableId || '') === tableId
    && String(trace.targetOwnerTabId || '') === ownerTabId
    && String(trace.association?.graphSheetId || trace.association?.graphId || '') === graphId) || null;
}

async function loadFocusedNumericalReceipts() {
  if (!FOCUSED_RECEIPTS) return [];
  const stat = await fs.stat(FOCUSED_RECEIPTS);
  const files = stat.isDirectory()
    ? (await fs.readdir(FOCUSED_RECEIPTS)).filter(name => name.toLowerCase().endsWith('.json'))
      .map(name => path.join(FOCUSED_RECEIPTS, name)).sort()
    : [FOCUSED_RECEIPTS];
  const receipts = [];
  for (const file of files) {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    const values = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.receipts) ? parsed.receipts : [parsed]);
    values.forEach(receipt => {
      if (receipt && typeof receipt === 'object'
        && receipt.sourceHash && receipt.nativeAnalysisId && receipt.status) {
        receipts.push(receipt);
      }
    });
  }
  return indexFocusedNumericalReceipts(receipts);
}

function focusedReceiptRank(receipt) {
  const status = String(receipt?.status || '').trim();
  const statusRank = status === 'numerically-matched' || status === 'matched' ? 2
    : (status === 'mismatch' ? 1 : 0);
  const fieldCount = Number(receipt?.fieldCount);
  return {
    fieldCount: Number.isFinite(fieldCount) ? fieldCount : 0,
    statusRank
  };
}

function indexFocusedNumericalReceipts(receipts) {
  const selected = new Map();
  for (const receipt of Array.isArray(receipts) ? receipts : []) {
    const key = `${receipt?.sourceHash || ''}|${receipt?.nativeAnalysisId || ''}`;
    if (!receipt?.sourceHash || !receipt?.nativeAnalysisId) continue;
    const previous = selected.get(key);
    if (!previous) {
      selected.set(key, receipt);
      continue;
    }
    const nextRank = focusedReceiptRank(receipt);
    const previousRank = focusedReceiptRank(previous);
    if (nextRank.fieldCount > previousRank.fieldCount
      || (nextRank.fieldCount === previousRank.fieldCount && nextRank.statusRank > previousRank.statusRank)) {
      selected.set(key, receipt);
    }
  }
  return [...selected.values()];
}

function safeKey(name, index, hash) {
  return `${String(index + 1).padStart(3, '0')}-${hash.slice(0, 10)}`;
}

function hasPzfxXmlContent(bytes) {
  let prefix;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    prefix = bytes.subarray(2, 514).toString('utf16le');
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    const end = 2 + Math.min(512, bytes.length - 2);
    const alignedEnd = end - ((end - 2) % 2);
    const bigEndianPrefix = Buffer.from(bytes.subarray(2, alignedEnd));
    bigEndianPrefix.swap16();
    prefix = bigEndianPrefix.toString('utf16le');
  } else {
    prefix = bytes.subarray(0, 512).toString('utf8');
  }
  return /^\uFEFF?\s*</.test(prefix);
}

function normalizeText(value) {
  return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

function compareLineGroupIdentity(tab = {}) {
  if (tab.component !== 'line') return null;
  const sourceLabels = Array.isArray(tab.meta?.groupLabels) ? tab.meta.groupLabels : [];
  if (!sourceLabels.length) return null;
  const importedLabels = Array.isArray(tab.styleConfig?.groupLabels) ? tab.styleConfig.groupLabels : [];
  const normalizeIdentity = value => String(value == null ? '' : value).normalize('NFC').trim();
  const labelsMatch = sourceLabels.length === importedLabels.length
    && sourceLabels.every((label, index) => normalizeIdentity(label) === normalizeIdentity(importedLabels[index]));
  const nativeStyleLabels = (Array.isArray(tab.nativeStyle?.seriesStyles) ? tab.nativeStyle.seriesStyles : [])
    .map(style => normalizeIdentity(style?.dataSetTitle || style?.title))
    .filter(Boolean);
  const appliedStyleKeys = new Set([
    ...Object.keys(tab.styleConfig?.seriesStyles || {}),
    ...Object.keys(tab.styleConfig?.labelColors || {})
  ].map(normalizeIdentity));
  const missingStyleKeys = nativeStyleLabels.filter(label => !appliedStyleKeys.has(label));
  const styleKeysMatch = nativeStyleLabels.length === 0 || missingStyleKeys.length === 0;
  const sourceReplicates = tab.meta?.replicatesCount != null
    && Number.isFinite(Number(tab.meta.replicatesCount))
    ? Number(tab.meta.replicatesCount) : null;
  const importedReplicates = tab.styleConfig?.replicates != null
    && Number.isFinite(Number(tab.styleConfig.replicates))
    ? Number(tab.styleConfig.replicates) : null;
  const replicatesMatch = sourceReplicates == null ? null : importedReplicates === sourceReplicates;
  return {
    matched: labelsMatch && styleKeysMatch && replicatesMatch !== false,
    labelsMatch,
    styleKeysMatch,
    replicatesMatch,
    sourceReplicates,
    importedReplicates,
    sourceLabels,
    importedLabels,
    missingStyleKeys
  };
}

function projectGraph(info, ordinal, key) {
  const association = info?.sourceAssociation || null;
  const textObjects = Array.isArray(info?.textObjects) ? info.textObjects.map(item => ({
    value: String(item?.value ?? ''), role: item?.role || '', visible: item?.visible ?? null,
    fontSize: item?.fontSize ?? null,
    bold: typeof item?.bold === 'boolean' ? item.bold : null,
    italic: typeof item?.italic === 'boolean' ? item.italic : null,
    runs: Array.isArray(item?.runs) ? item.runs.map(run => ({ start: run.start,
      properties: { ...run.properties } })) : null
  })) : [];
  const displayLabel = (role, value) => {
    const roleObjects = textObjects.filter(item => item.role === role);
    return roleObjects.length === 1 && roleObjects[0].visible === false ? '' : normalizeText(value);
  };
  return {
    ordinal,
    key: `g${String(ordinal).padStart(3, '0')}`,
    sourceLocator: info?.sourceLocator || '',
    graphId: info?.graphId || '',
    nativePng: '',
    nativeSheetName: '',
    nativeImageMapping: null,
    labels: {
      title: displayLabel('title', info?.labels?.title),
      x: displayLabel('xLabel', info?.labels?.xLabel),
      y: displayLabel('yLabel', info?.labels?.yLabel),
      sheet: normalizeText(info?.sheetName)
    },
    sourceAssociation: association ? {
      status: association.status || '',
      method: association.method || '',
      tableId: association.tableId || '',
      tableName: normalizeText(association.tableName),
      columnIndices: Array.isArray(association.columnIndices) ? association.columnIndices : []
    } : null,
    sourceGraphType: info?.columnGraphType || '',
    columnPointMode: info?.columnPointMode || '',
    columnPointModes: Array.isArray(info?.columnPointModes) ? info.columnPointModes : null,
    pieSlices: Array.isArray(info?.pieSlices) ? info.pieSlices : null,
    seriesPlotModes: Array.isArray(info?.seriesPlotModes) ? info.seriesPlotModes : null,
    seriesConnections: Array.isArray(info?.seriesConnections) ? info.seriesConnections : [],
    seriesStyleRecordSizes: Array.isArray(info?.seriesStyleRecordSizes) ? info.seriesStyleRecordSizes : [],
    textObjects,
    axisGeometry: info?.axisGeometry || null,
    seriesCount: Array.isArray(info?.seriesStyles) ? info.seriesStyles.length : null,
    coverage: info?.coverage || null,
    seriesStyles: Array.isArray(info?.seriesStyles) ? info.seriesStyles.map(style => ({
      dataSetIndex: style?.dataSetIndex,
      title: normalizeText(style?.title),
      symbolColor: style?.symbolColor || null,
      symbolVisible: style?.symbolVisible ?? null,
      fillColor: style?.fillColor || null,
      borderColor: style?.borderColor || null,
      symbolBorderColor: style?.symbolBorderColor || null,
      shape: style?.shape || '',
      symbolOutlined: style?.symbolOutlined === true,
      symbolBorderThickness: style?.symbolBorderThickness || null,
      lineColor: style?.lineColor || null,
      lineThickness: style?.lineThickness || null
    })) : []
  };
}

async function listSourceFiles(directory) {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listSourceFiles(filename));
    else if (/\.(?:prism|pzfx)$/i.test(entry.name)) files.push(filename);
  }
  return files.sort((left, right) => left.localeCompare(right));
}

async function inspectPzfx(bytes, key) {
  const extracted = tableImport.extractPzfxXmlAndOpaquePayload(new Uint8Array(bytes));
  if(!extracted.hasXmlDocument) throw new Error('PZFX XML document is incomplete.');
  const xml = extracted.xmlText;
  const DOMParser = new JSDOM('').window.DOMParser;
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  const parserErrors = doc.getElementsByTagName('parsererror');
  if(parserErrors.length) throw new Error('Invalid PZFX XML document.');
  const templateMatches = Array.from(doc.getElementsByTagNameNS('*', 'Template'));
  const graphInfos = [];
  let expandedBytes = 0;
  for (const [templateIndex, node] of templateMatches.entries()) {
    const encoded = String(node.textContent || '').replace(/\s+/g, '');
    if (!encoded) continue;
    if (encoded.length > 8 * 1024 * 1024
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      throw new Error('Invalid or oversized Prism graph template.');
    }
    const raw = pako.inflate(Buffer.from(encoded, 'base64'));
    expandedBytes += raw.byteLength;
    if (expandedBytes > MAX_TEMPLATE_BYTES) throw new Error('Prism graph templates exceed the audit limit.');
    const templateGraphs = await prismBinary.inspectAll(raw, compressed => pako.inflate(compressed));
    templateGraphs.forEach((info, graphIndex) => {
      graphInfos.push({ ...info, sourceLocator: `pzfx-template:${templateIndex}:graph:${graphIndex}` });
    });
  }
  return {
    format: 'pzfx',
    xmlVersion: doc.documentElement.getAttribute('PrismXMLVersion') || '',
    templateCount: templateMatches.length,
    xmlBytes: Buffer.byteLength(xml),
    analyses: [],
    graphs: graphInfos.map((info, index) => projectGraph(info, index + 1, key)),
    graphCount: graphInfos.length
  };
}

async function inspectPrism(bytes, key) {
  const zip = await require('jszip').loadAsync(bytes);
  const document = await zip.file('document.json')?.async('string').then(JSON.parse);
  if (!document) throw new Error('Prism document.json not found.');
  const graphIds = Array.isArray(document?.sheets?.graphs) ? document.sheets.graphs.filter(Boolean) : [];
  const analysisIds = Array.isArray(document?.sheets?.analyses) ? document.sheets.analyses.filter(Boolean) : [];
  const analyses = [];
  for (const analysisId of analysisIds) {
    const sheet = JSON.parse(await zip.file(`analyses/${analysisId}/sheet.json`)?.async('string') || 'null');
    const parameters = JSON.parse(await zip.file(`analyses/${analysisId}/parameters.json`)?.async('string') || 'null');
    const results = JSON.parse(await zip.file(`analyses/${analysisId}/results.json`)?.async('string') || 'null');
    const resultViews = [];
    for (const ref of Array.isArray(sheet?.resultSheets) ? sheet.resultSheets : []) {
      const resultId = typeof ref === 'string' ? ref : ref?.uid;
      if (!resultId) continue;
      const raw = JSON.parse(await zip.file(`analyses/${analysisId}/result_sheets/${resultId}.json`)?.async('string') || 'null');
      resultViews.push({ uid: String(resultId), raw, declaration: ref });
    }
    analyses.push({ id: String(analysisId), sheet, parameters, results, resultViews });
  }
  const graphs = [];
  for (const [index, graphId] of graphIds.entries()) {
    const [sheetText, binary] = await Promise.all([
      zip.file(`graphs/${graphId}/sheet.json`)?.async('string'),
      zip.file(`graphs/${graphId}/data.bin`)?.async('uint8array')
    ]);
    const sheet = sheetText ? JSON.parse(sheetText) : {};
    const info = binary ? await prismBinary.inspect(binary, compressed => pako.inflate(compressed)) : null;
    const graph = projectGraph(info || {}, index + 1, key);
    graph.graphId = graphId;
    graph.inputDataSets = Array.isArray(sheet.inputDataSets) ? sheet.inputDataSets : [];
    graphs.push(graph);
  }
  return {
    format: 'prism',
    analyses,
    graphs,
    graphCount: graphs.length
  };
}

async function inventory() {
  const files = await listSourceFiles(INPUT);
  if (!files.length) throw new Error(`No .prism or .pzfx files found in ${INPUT}.`);
  const projects = [];
  for (const [index, filename] of files.entries()) {
    const bytes = await fs.readFile(filename);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    const key = safeKey(path.basename(filename), index, hash);
    const record = {
      key,
      file: path.relative(INPUT, filename).split(path.sep).join('/'),
      sourcePath: filename,
      size: bytes.byteLength,
      sha256: hash,
      status: 'ok'
    };
    try {
      const expectsPzfxXml = /\.pzfx$/i.test(filename);
      if (expectsPzfxXml && !hasPzfxXmlContent(bytes)) {
        record.status = 'format-mismatch';
        record.format = 'unknown';
        record.declaredFormat = 'pzfx';
        record.detectedContent = bytes.subarray(0, 8).toString('ascii').replace(/[^\x20-\x7e]/g, '.');
        record.error = 'The .pzfx extension is present, but the file content is not XML.';
        record.graphs = [];
        record.graphCount = 0;
        projects.push(record);
        if ((index + 1) % 10 === 0 || index + 1 === files.length) {
          console.log(`Inventory ${index + 1}/${files.length}: ${record.file} (format mismatch)`);
        }
        continue;
      }
      Object.assign(record, /\.pzfx$/i.test(filename)
        ? await inspectPzfx(bytes, key)
        : await inspectPrism(bytes, key));
      if (record.graphCount > 0) await fs.mkdir(path.join(OUTPUT, 'native', key), { recursive: true });
    } catch (error) {
      record.status = 'inventory-error';
      record.error = error?.message || String(error);
      record.graphs = [];
      record.graphCount = 0;
    }
    projects.push(record);
    if ((index + 1) % 10 === 0 || index + 1 === files.length) {
      console.log(`Inventory ${index + 1}/${files.length}: ${record.file}`);
    }
  }
  const report = {
    generatedAt: new Date().toISOString(),
    sourceDirectory: INPUT,
    projectCount: projects.length,
    graphCount: projects.reduce((total, item) => total + (item.graphCount || 0), 0),
    inventoryErrors: projects.filter(item => item.status !== 'ok').length,
    projects
  };
  await fs.writeFile(path.join(OUTPUT, 'inventory.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Inventory complete: ${report.projectCount} projects, ${report.graphCount} native graphs.`);
  return report;
}

function quoted(value) {
  if (/["\r\n]/.test(value)) throw new Error('Prism script paths cannot contain quotes or line breaks.');
  return `"${value}"`;
}

function nativeCommands(projects, marker) {
  const commands = [];
  for (const project of projects) {
    const nativeDirectory = path.join(OUTPUT, 'native', project.key);
    commands.push(`Open ${quoted(project.sourcePath)}`);
    for (let ordinal = 1; ordinal <= project.graphCount; ordinal += 1) {
      const stem = `ui-g${String(ordinal).padStart(3, '0')}`;
      // WTitle only applies to tables. %S reports the active graph sheet name.
      commands.push(`GoTo G, ${ordinal}`,
        `OpenOutput ${quoted(path.join(nativeDirectory, `${stem}.sheet.txt`))}, Clear`, 'WText %S', 'CloseOutput');
      commands.push(`ExportPNG ${quoted(path.join(nativeDirectory, `${stem}.png`))}`);
    }
    commands.push('Close');
  }
  commands.push(`OpenOutput ${quoted(marker)}, Clear`, 'WText %S', 'CloseOutput', 'CloseScriptDialog');
  return commands.join('\r\n') + '\r\n';
}

async function prismProcessExists() {
  try {
    const output = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Prism.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    return output.toLowerCase().includes('prism.exe');
  } catch (_error) {
    return false;
  }
}

async function runPrismScript(projects, name, timeoutMs) {
  const script = path.join(OUTPUT, 'scripts', `${name}.pzc`);
  const marker = path.join(OUTPUT, 'scripts', `${name}.complete.txt`);
  const log = `${script.slice(0, -path.extname(script).length)}.log`;
  for (const project of projects) {
    const nativeDirectory = path.join(OUTPUT, 'native', project.key);
    for (let ordinal = 1; ordinal <= project.graphCount; ordinal += 1) {
      const stem = `ui-g${String(ordinal).padStart(3, '0')}`;
      await Promise.all(['png', 'svg', 'title.txt', 'sheet.txt'].map(extension =>
        fs.rm(path.join(nativeDirectory, `${stem}.${extension}`), { force: true })));
    }
  }
  await fs.writeFile(script, nativeCommands(projects, marker));
  await fs.rm(marker, { force: true });
  await fs.rm(log, { force: true });
  const child = spawn(PRISM, [`@${script}`], { windowsHide: true, stdio: 'ignore' });
  let launchError;
  child.on('error', error => { launchError = error; });
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (launchError) throw launchError;
    if (await fs.stat(marker).catch(() => null)) {
      if (child.exitCode === null && child.pid) child.kill();
      return { status: 'completed', script, marker };
    }
    const logText = await fs.readFile(log, 'utf8').catch(() => '');
    if (/problem!\s*not completed because of error/i.test(logText)) {
      if (child.exitCode === null && child.pid) child.kill();
      return { status: 'script-error', script, marker, error: logText.trim() };
    }
    await new Promise(resolve => { setTimeout(resolve, 500); });
  }
  if (child.exitCode === null && child.pid) child.kill();
  return { status: 'timeout', script, marker };
}

function matchNativeExportToGraph(graphs, record) {
  const sheetName = normalizeText(record.sheetName || record.sheetTitle);
  if (!sheetName) return { candidates: [], method: 'sheet-name-missing' };
  const candidates = graphs.filter(graph => normalizeText(graph.labels?.sheet) === sheetName);
  // Prism's %S expands to a file-safe sheet name. Require that the
  // observed spelling is unique and agrees with the enumerated graph.
  const fileSafe = graphs.filter(graph => normalizeText(graph.labels?.sheet).replace(/[:/]/g, '_') === sheetName);
  if (fileSafe.some(graph => !candidates.includes(graph))) {
    if (fileSafe.length > 1) return { candidates: fileSafe, method: 'file-safe-sheet-name' };
    if (fileSafe[0]?.ordinal === record.ordinal && Number.isInteger(record.ordinal)) {
      return { candidates: fileSafe, method: 'file-safe-sheet-name-and-ordinal' };
    }
  }
  return { candidates, method: 'sheet-name' };
}

async function mapNativeExports(projects, outputDirectory = OUTPUT) {
  const mappingSummary = { mapped: 0, unresolved: 0, incompleteProjects: 0, projects: [] };
  for (const project of projects) {
    for (const graph of project.graphs) {
      graph.nativePng = '';
      graph.nativeSheetName = '';
      graph.nativeImageMapping = null;
    }
    const nativeDirectory = path.join(outputDirectory, 'native', project.key);
    const exportRecords = await Promise.all(Array.from({ length: project.graphCount }, async (_value, index) => {
      const ordinal = index + 1;
      const stem = `ui-g${String(ordinal).padStart(3, '0')}`;
      const sheetName = normalizeText(await fs.readFile(path.join(nativeDirectory, `${stem}.sheet.txt`), 'utf8').catch(() => ''));
      return { ordinal, sheetName };
    }));
    const complete = exportRecords.every((record, index) => record.ordinal === index + 1)
      && (await Promise.all(exportRecords.map(async record => {
        const stem = `ui-g${String(record.ordinal).padStart(3, '0')}`;
        const [png, sheet] = await Promise.all([
          fs.stat(path.join(nativeDirectory, `${stem}.png`)).catch(() => null),
          fs.stat(path.join(nativeDirectory, `${stem}.sheet.txt`)).catch(() => null)
        ]);
        return !!png && !!sheet;
      }))).every(Boolean);
    if (!complete) {
      mappingSummary.incompleteProjects += 1;
      mappingSummary.unresolved += project.graphCount;
      project.nativeImageMappings = [];
      project.nativeExports = exportRecords.map(record => ({ ...record, status: 'unverified-export' }));
      for (const graph of project.graphs) graph.nativeImageMapping = { status: 'unmapped', reason: 'incomplete-native-export' };
      mappingSummary.projects.push({ file: project.file, status: 'incomplete-native-export', exportedViews: exportRecords.filter(record => record.sheetName).length });
      continue;
    }

    const graphAssignments = new Set();
    const mappings = [];
    for (const record of exportRecords) {
      const stem = `ui-g${String(record.ordinal).padStart(3, '0')}`;
      const pngPath = `native/${project.key}/${stem}.png`;
      const { candidates, method } = matchNativeExportToGraph(project.graphs, record);
      if (candidates.length === 1 && !graphAssignments.has(candidates[0].key)) {
        const graph = candidates[0];
        graphAssignments.add(graph.key);
        graph.nativePng = pngPath;
        graph.nativeSheetName = record.sheetName;
        graph.nativeImageMapping = { status: 'mapped', method, uiOrdinal: record.ordinal,
          sheetName: record.sheetName, sourceLocator: graph.sourceLocator || graph.graphId || '' };
        mappings.push({ ...record, status: 'mapped', method, graphKey: graph.key,
          graphLocator: graph.sourceLocator || graph.graphId || '', png: pngPath });
        mappingSummary.mapped += 1;
      } else {
        const status = candidates.length > 1 || (candidates.length === 1 && graphAssignments.has(candidates[0].key))
          ? 'ambiguous-graph-identity' : 'no-matching-native-identity';
        mappings.push({ ...record, status, method, candidateGraphKeys: candidates.map(graph => graph.key), png: pngPath });
      }
    }
    const mappedKeys = new Set(mappings.filter(item => item.status === 'mapped').map(item => item.graphKey));
    for (const graph of project.graphs) {
      if (mappedKeys.has(graph.key)) continue;
      graph.nativeImageMapping = { status: 'unmapped', reason: 'no-unique-ui-graph-match' };
    }
    mappingSummary.unresolved += project.graphCount - mappedKeys.size;
    project.nativeImageMappings = mappings;
    project.nativeExports = mappings.map(({ graphKey, graphLocator, ...record }) => record);
    mappingSummary.projects.push({ file: project.file, status: mappings.every(item => item.status === 'mapped')
      ? 'mapped' : 'partially-mapped', mappedViews: mappings.filter(item => item.status === 'mapped').length,
    unresolvedViews: mappings.filter(item => item.status !== 'mapped').length });
  }
  return mappingSummary;
}

async function nativeExport(inventoryReport) {
  if (process.platform !== 'win32') throw new Error('Native Prism export requires Windows.');
  if (!PRISM) throw new Error('Set PRISM_EXE to the local Prism executable.');
  await fs.access(PRISM);
  if (await prismProcessExists()) throw new Error('Close GraphPad Prism before starting the scripted export phase.');
  let projects = inventoryReport.projects.filter(item => item.graphCount > 0 && item.status === 'ok');
  if (PROJECT_FILTER) {
    projects = projects.filter(project => project.file === PROJECT_FILTER || project.key === PROJECT_FILTER);
    if (projects.length !== 1) {
      throw new Error(`Expected one corpus project named '${PROJECT_FILTER}', found ${projects.length}.`);
    }
  }
  const failures = [];
  const batchSize = Number(argument('--native-batch-size') || 8);
  const timeoutMs = Number(process.env.PRISM_TIMEOUT_MS || 240000);
  await fs.mkdir(path.join(OUTPUT, 'scripts'), { recursive: true });
  for (let offset = 0, batch = 0; offset < projects.length; offset += batchSize, batch += 1) {
    const entries = projects.slice(offset, offset + batchSize);
    let result = await runPrismScript(entries, `native-batch-${String(batch + 1).padStart(3, '0')}`, timeoutMs);
    if (result.status !== 'completed') {
      console.warn(`Native batch ${batch + 1} did not finish; retrying its ${entries.length} projects one by one.`);
      for (const [index, project] of entries.entries()) {
        result = await runPrismScript([project], `native-retry-${project.key}`, timeoutMs);
        if (result.status !== 'completed') failures.push({ project: project.file, ...result });
        console.log(`Native retry ${index + 1}/${entries.length}: ${project.file} ${result.status}`);
      }
    }
    console.log(`Native batch ${batch + 1}: ${entries.at(-1).file} ${result.status}`);
  }
  const imageMapping = await mapNativeExports(projects);
  const report = { generatedAt: new Date().toISOString(), projectCount: projects.length,
    graphCount: projects.reduce((count, item) => count + item.graphCount, 0), failures, imageMapping };
  await fs.writeFile(path.join(OUTPUT, 'native-status.json'), JSON.stringify(report, null, 2) + '\n');
  await fs.writeFile(path.join(OUTPUT, 'inventory.json'), JSON.stringify(inventoryReport, null, 2) + '\n');
  console.log(`Native export complete: ${imageMapping.mapped}/${report.graphCount} graph images mapped; ${failures.length} project retries failed.`);
  return report;
}

async function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => { resolve(address.port); });
    });
  });
}

async function startServer() {
  if (BASE_URL) return { baseUrl: BASE_URL, process: null };
  const port = await availablePort();
  const serverProcess = spawn(process.execPath, [path.join(ROOT, 'scripts/e2e-server.cjs'), '--port', String(port)], {
    cwd: ROOT, windowsHide: true, stdio: 'ignore'
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/index.html`);
      if (response.ok) return { baseUrl, process: serverProcess };
    } catch (_error) { /* server is still starting */ }
    await new Promise(resolve => { setTimeout(resolve, 250); });
  }
  serverProcess.kill();
  throw new Error('Graphitix audit server did not start.');
}

async function downloadGraphPng(page, type, destination) {
  const controls = page.locator(`#${type}ExportControls`);
  await controls.getByRole('button', { name: 'Download', exact: true }).click({ timeout: 10000 });
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    controls.getByRole('menuitem', { name: 'PNG', exact: true }).click({ timeout: 10000 })
  ]);
  await download.saveAs(destination);
}

async function waitForSnapshotReadiness(page, tabId, componentKey) {
  return page.evaluate(async ({ id, type }) => {
    const component = window.Components?.[type];
    if (typeof component?.awaitReadyForSnapshot !== 'function') {
      return { ok: false, reason: 'readiness-unavailable', componentKey: type, tabId: id };
    }
    if (document.fonts?.ready) {
      const fontsReady = await Promise.race([
        document.fonts.ready.then(() => true),
        new Promise(resolve => { setTimeout(() => resolve(false), 30000); })
      ]);
      if (!fontsReady) return { ok: false, reason: 'font-load-timeout', componentKey: type, tabId: id };
    }
    return component.awaitReadyForSnapshot({
      tabId: id, reason: 'prism-corpus-audit', timeoutMs: 30000, settleFrames: 2
    });
  }, { id: tabId, type: componentKey });
}

async function importAndCaptureProject(browser, baseUrl, project) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  const dialogs = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => {
    const message = dialog.message();
    dialogs.push(message);
    await dialog.accept();
    // An unsupported or unreadable project can be rejected before the
    // workspace import transaction is started.
    if (dialog.type() === 'alert' && /^(No supported Prism views could be imported\.|Graphitix could not inspect this Prism file\.)/.test(message)) {
      await page.evaluate(message => {
        const state = window.__prismCorpusAudit;
        if (!state || state.completion) return;
        state.unsupported = message.startsWith('No supported Prism views');
        if (!state.unsupported) state.failures.push(message);
        state.completion = 'inspection-rejected';
      }, message);
    }
  });
  await installLocalCdnOverrides(page);
  // Use the browser-download destination instead of opening a native picker.
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });
  try {
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.Main?.session?.workspaceState?.tabs);
    await page.evaluate(() => {
      const state = window.__prismCorpusAudit = { imports: [], plan: null, traces: [], completion: null, failures: [], unsupported: false };
      // The project transaction, not the first component import, owns
      // completion of all views (including typed-summary owners).
      const documents = window.Main.prismDocuments;
      const endImportOperation = documents.endImportOperation;
      documents.endImportOperation = function (operation) {
        const active = operation?.active;
        try {
          const result = endImportOperation.call(this, operation);
          if (active) {
            if (operation.aborted) state.failures.push('Prism project import was rolled back.');
            state.completion = 'project-transaction';
          }
          return result;
        } catch (error) {
          state.failures.push(error?.message || String(error));
          state.completion = 'transaction-error';
          throw error;
        }
      };
      const findApplicationReceipt = (traces, result) => {
        const ownerTabId = String(result?.prismImportOwnerTabId || '');
        const tableId = String(result?.prismTableId || '');
        const graphId = String(result?.prismGraphAssociation?.graphSheetId
          || result?.prismGraphAssociation?.graphId || '');
        if (!ownerTabId || !graphId) return null;
        return [...traces].reverse().find(trace => trace.event === 'application'
          && String(trace.tableId || '') === tableId
          && String(trace.targetOwnerTabId || '') === ownerTabId
          && String(trace.association?.graphSheetId || trace.association?.graphId || '') === graphId) || null;
      };
      const importer = window.Shared?.tableImport;
      const openFile = importer?.openFile;
      if (typeof openFile !== 'function') throw new Error('Graphitix table importer is unavailable.');
      importer.setPrismImportTrace?.(true);
      importer.setPrismImportTraceSink?.(record => state.traces.push(record));
      importer.openFile = async function (...args) {
        const options = args[1] || {};
        try {
          const result = await openFile.apply(this, args);
          if (options.inspectPrismOnly === true) {
            state.plan = {
              tableCount: result?.prismTableCount || 0,
              views: (result?.prismWorkspaceImport?.views || result?.prismImportViews || []).map(view => ({
                id: view.id, tableId: view.tableId, graphId: view.graphId, title: view.title,
                supported: view.prismMeta?.supported !== false,
                reason: view.prismMeta?.unsupportedReason || '',
                dataOnly: !view.graphId
              })),
              tables: (result?.prismTables || []).map(table => ({
                id: table.id, title: table.title, meta: table.prismMeta ? {
                  kind: table.prismMeta.kind, component: table.prismMeta.component,
                  supported: table.prismMeta.supported, unsupportedReason: table.prismMeta.unsupportedReason,
                  tableType: table.prismMeta.tableType, tableFormat: table.prismMeta.tableFormat,
                  dataFormat: table.prismMeta.dataFormat, graphType: table.prismMeta.graphType,
                  graphTypeSource: table.prismMeta.graphTypeSource,
                  seriesCount: table.prismMeta.seriesCount, replicatesCount: table.prismMeta.replicatesCount,
                  groupLabels: table.prismMeta.groupLabels?.slice?.(0, 80) || [],
                  rowLabelCount: table.prismMeta.rowLabels?.length || 0
                } : null
              }))
            };
          } else if (result?.prismMeta && result.prismImportAccepted === true) {
            const summarize = (value, depth = 0) => {
              if (value == null || typeof value !== 'object') return value;
              if (depth >= 4) return Array.isArray(value) ? { count: value.length } : '[object]';
              if (Array.isArray(value)) {
                const sample = value.slice(0, 200).map(item => summarize(item, depth + 1));
                return value.length > sample.length ? { count: value.length, sample } : sample;
              }
              const entries = Object.entries(value);
              const sample = Object.fromEntries(entries.slice(0, 200).map(([key, item]) => [key, summarize(item, depth + 1)]));
              return entries.length > 200 ? { count: entries.length, sample } : sample;
            };
            state.imports.push({
              tableId: result.prismTableId || '', tableTitle: result.prismTableTitle || '',
              ownerTabId: result.prismImportOwnerTabId || '',
              component: result.prismMeta.component || '', meta: summarize(result.prismMeta),
              association: result.prismGraphAssociation || null,
              graph: summarize(result.prismGraphBinary), style: summarize(result.prismStyle),
              nativeAnalyses: summarize(result.prismAnalyses),
              prismApplication: findApplicationReceipt(state.traces, result),
              rows: Number(result.rows) || 0, cols: Number(result.cols) || 0
            });
          }
          return result;
        } catch (error) {
          state.failures.push(error?.message || String(error));
          throw error;
        }
      };
    });
    const bytes = await fs.readFile(project.sourcePath);
    await page.locator('#welcomeGraphFileInput').setInputFiles({
      name: project.file, mimeType: 'application/octet-stream', buffer: bytes
    });
    await page.waitForFunction(() => Boolean(window.__prismCorpusAudit?.completion), null,
      { timeout: Number(process.env.GRAPHITIX_IMPORT_TIMEOUT_MS || 600000) });
    const initial = await page.evaluate(() => ({
      plan: window.__prismCorpusAudit.plan,
      imports: window.__prismCorpusAudit.imports,
      failures: window.__prismCorpusAudit.failures,
      unsupported: window.__prismCorpusAudit.unsupported,
      importCompletion: window.__prismCorpusAudit.completion,
      tabs: window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome).map(tab => ({
        id: tab.id, type: tab.type, title: tab.title,
        tableId: tab.prismBinding?.dataSheetId || tab.payload?.meta?.prismTableId || '',
        graphId: tab.prismBinding?.graphId || '',
        rows: tab.payload?.data?.length ?? null,
        columns: tab.payload?.data?.[0]?.length ?? null
      }))
    }));
    const importByOwner = new Map(initial.imports.map(item => [String(item.ownerTabId), item]));
    const tabRecords = [];
    for (const [index, tab] of initial.tabs.entries()) {
      const imported = importByOwner.get(String(tab.id)) || null;
      try {
        const tabButton = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"]`);
        await tabButton.scrollIntoViewIfNeeded();
        await tabButton.click({ timeout: 10000 });
        await page.waitForFunction(id => window.Main.session.getActiveTab?.()?.id === id, tab.id, { timeout: 60000 });
      } catch (error) {
        const activationState = await page.evaluate(requestedTabId => {
          const active = window.Main?.session?.getActiveTab?.();
          const target = document.querySelector(`#workspaceTabsList .workspace-tab[data-tab-id="${requestedTabId}"]`);
          return {
            requestedTabId,
            targetExists: Boolean(target),
            targetSelected: target?.getAttribute('aria-selected') || target?.className || '',
            activeTabId: active?.id || '',
            activeTabTitle: active?.title || '',
            activeTabType: active?.type || ''
          };
        }, tab.id).catch(() => null);
        tabRecords.push({
          tabId: tab.id, title: tab.title, component: tab.type,
          tableId: imported?.tableId || tab.tableId || '',
          tableTitle: imported?.tableTitle || initial.plan?.tables?.find(table => table.id === tab.tableId)?.title || '',
          graphId: tab.graphId,
          graphTitle: imported?.graph?.labels?.title || '',
          graphLabels: imported?.graph?.labels || null,
          graphAssociation: imported?.association || null,
          meta: imported?.meta || null,
          nativeStyle: imported?.style || null,
          nativeAnalyses: imported?.nativeAnalyses || null,
          prismApplication: imported?.prismApplication || null,
          importedRows: tab.rows ?? imported?.rows ?? 0,
          importedColumns: tab.columns ?? imported?.cols ?? 0,
          renderer: null,
          captureStatus: 'activation-failed',
          captureReadiness: { ok: false, reason: 'tab-activation-failed' },
          captureStability: 'unverified', captureAttempts: 0,
          captureSettleDelayMs: null,
          captureError: JSON.stringify({ message: error?.message || String(error), activationState }),
          captureSelector: '', svgFile: '', pngFile: ''
        });
        continue;
      }
      let captureReadiness = await waitForSnapshotReadiness(page, tab.id, tab.type);
      const live = await page.evaluate(({ type }) => {
        const component = window.Components?.[type];
        const payload = component?.getPayload?.() || null;
        const summarize = (value, depth = 0) => {
          if (value == null || typeof value !== 'object') return value;
          if (depth >= 4) return Array.isArray(value) ? { count: value.length } : '[object]';
          if (Array.isArray(value)) {
            const sample = value.slice(0, 200).map(item => summarize(item, depth + 1));
            return value.length > sample.length ? { count: value.length, sample } : sample;
          }
          const entries = Object.entries(value);
          const sample = Object.fromEntries(entries.slice(0, 200).map(([key, item]) => [key, summarize(item, depth + 1)]));
          return entries.length > 200 ? { count: entries.length, sample } : sample;
        };
        const svgCandidates = Array.from(document.querySelectorAll('svg')).map(element => ({ element, kind: 'svg', rect: element.getBoundingClientRect() }))
          .filter(item => item.rect.width > 100 && item.rect.height > 100
            && getComputedStyle(item.element).display !== 'none' && item.element.getClientRects().length > 0)
          .sort((left, right) => right.rect.width * right.rect.height - left.rect.width * left.rect.height);
        const canvasCandidates = Array.from(document.querySelectorAll('canvas')).map(element => ({ element, kind: 'canvas', rect: element.getBoundingClientRect() }))
          .filter(item => item.rect.width > 100 && item.rect.height > 100
            && getComputedStyle(item.element).display !== 'none' && item.element.getClientRects().length > 0)
          .sort((left, right) => right.rect.width * right.rect.height - left.rect.width * left.rect.height);
        const rendererCandidates = [...svgCandidates, ...canvasCandidates]
          .sort((left, right) => right.rect.width * right.rect.height - left.rect.width * left.rect.height);
        const plotHost = document.getElementById(`${type}Plot`);
        const plotHostRect = plotHost?.getBoundingClientRect?.();
        const selectedCandidate = rendererCandidates[0] || (plotHostRect && plotHostRect.width > 100 && plotHostRect.height > 100
          ? { element: plotHost, kind: 'container', rect: plotHostRect } : null);
        const selected = selectedCandidate?.element || null;
        const selectedKind = selectedCandidate?.kind || '';
        const payloadSummary = payload ? { config: summarize(payload.config || {}),
          rows: payload.data?.length || 0, columns: payload.data?.[0]?.length || 0 } : null;
        if (!selected) return { payload: payloadSummary, renderer: null };
        const texts = selectedKind === 'svg' ? Array.from(selected.querySelectorAll('text')).map(element => {
          const titleLines = Array.from(element.querySelectorAll('tspan[data-title-line]'));
          const text = titleLines.length
            ? titleLines.map(line => (line.textContent || '').trim()).join('\n')
            : (element.textContent || '').replace(/\s+/g, ' ').trim();
          const runs = [];
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for(let node = walker.nextNode(); node; node = walker.nextNode()){
            const style = getComputedStyle(node.parentElement);
            runs.push({ text: node.nodeValue, fontSize: style.fontSize,
              fontStyle: style.fontStyle, fontWeight: style.fontWeight, fill: style.fill });
          }
          return {
            text,
            runs,
            role: element.getAttribute('data-font-role') || '',
            fontSize: getComputedStyle(element).fontSize,
            fontStyle: getComputedStyle(element).fontStyle,
            fontWeight: getComputedStyle(element).fontWeight,
            fill: element.getAttribute('fill') || ''
          };
        }).filter(item => item.text) : [];
        const textForRole = role => {
          const matches = texts.filter(item => item.role === role).map(item => item.text);
          return matches.length ? matches.join('\n') : '';
        };
        const coloredElements = selectedKind === 'svg' ? Array.from(selected.querySelectorAll('[fill],[stroke]')) : [];
        const colorCounts = {};
        for (const element of coloredElements) {
          for (const color of [element.getAttribute('fill'), element.getAttribute('stroke')]) {
            if (!color || color === 'none' || color === 'transparent') continue;
            colorCounts[color] = (colorCounts[color] || 0) + 1;
          }
        }
        return {
          renderer: {
            kind: selectedKind,
            viewBox: selected.getAttribute('viewBox') || '',
            width: selected.getAttribute('width') || '', height: selected.getAttribute('height') || '',
            rect: { width: selectedCandidate.rect.width, height: selectedCandidate.rect.height },
            graphTitle: textForRole('graphTitle') || selected.getAttribute('data-parameter-title') || '',
            xLabel: textForRole('xTitle') || selected.getAttribute('data-parameter-x-label') || '',
            yLabel: textForRole('yTitle') || selected.getAttribute('data-parameter-y-label') || '',
            axisLengthX: Number(selected.getAttribute('data-cartesian-axis-length-x')) || null,
            axisLengthY: Number(selected.getAttribute('data-cartesian-axis-length-y')) || null,
            plotX: Number(selected.getAttribute('data-cartesian-plot-x')) || null,
            plotY: Number(selected.getAttribute('data-cartesian-plot-y')) || null,
            plotWidth: Number(selected.getAttribute('data-cartesian-plot-width')
              || selected.getAttribute('data-scatter-plot-w')) || null,
            plotHeight: Number(selected.getAttribute('data-cartesian-plot-height')
              || selected.getAttribute('data-scatter-plot-h')) || null,
            texts, colorCounts,
            markCount: selected.querySelectorAll('[data-plot-point="1"],[data-box-point="1"],[data-point="1"]').length
          },
          payload: payloadSummary
        };
      }, { type: tab.type });
      let svgFile = '';
      let pngFile = '';
      let captureError = '';
      let captureAttempts = 0;
      const rendererKind = live.renderer?.kind || '';
      // The component plot host survives a redraw; the selected SVG often does
      // not. Capture through the stable owner host and re-resolve its SVG below.
      const captureSelector = rendererKind ? `#${tab.type}Plot` : '';
      if (captureReadiness?.ok && captureSelector) {
        const base = `graphitix/${project.key}/tab-${String(index + 1).padStart(3, '0')}`;
        const svgDestination = path.join(OUTPUT, `${base}.svg`);
        const pngDestination = path.join(OUTPUT, `${base}.png`);
        await fs.mkdir(path.dirname(svgDestination), { recursive: true });
        const capture = page.locator(captureSelector);
        try {
          captureAttempts = 1;
          await downloadGraphPng(page, tab.type, pngDestination);
          if (rendererKind === 'svg') {
            const svgContent = await capture.evaluate(element => {
              const candidates = Array.from(element.querySelectorAll('svg')).map(svg => ({
                svg, rect: svg.getBoundingClientRect()
              })).filter(item => item.rect.width > 100 && item.rect.height > 100
                && getComputedStyle(item.svg).display !== 'none' && item.svg.getClientRects().length > 0)
                .sort((left, right) => right.rect.width * right.rect.height - left.rect.width * left.rect.height);
              return candidates[0]?.svg?.outerHTML || '';
            });
            if (Buffer.byteLength(svgContent) <= 16 * 1024 * 1024) {
              await fs.writeFile(svgDestination, svgContent);
              svgFile = `${base}.svg`;
            }
          }
          pngFile = `${base}.png`;
        } catch (error) {
          captureError = error?.message || String(error);
          await fs.rm(pngDestination, { force: true });
        }
      }
      const captureStatus = !captureReadiness?.ok ? 'not-ready'
        : (pngFile ? 'captured' : (captureSelector ? 'capture-failed' : 'no-renderer'));
      const config = live.payload?.config || {};
      const styleConfig = Object.fromEntries(Object.entries(config).filter(([key]) =>
        /axis|title|label|font|style|color|symbol|shape|fill|border|width|size|graphType|chartType|stackOrder|groupLayout|presentation|origin|range|tick|frame|grid|whisker|error|line|marker|opacity|transparen|mode|replicate|summary/i.test(key)));
      tabRecords.push({
        tabId: tab.id, title: tab.title, component: tab.type,
        tableId: imported?.tableId || tab.tableId || '',
        tableTitle: imported?.tableTitle || initial.plan?.tables?.find(table => table.id === tab.tableId)?.title || '',
        graphId: tab.graphId,
        graphTitle: imported?.graph?.labels?.title || '',
        graphLabels: imported?.graph?.labels || null,
        graphAssociation: imported?.association || null,
        meta: imported?.meta || null,
        nativeStyle: imported?.style || null,
        nativeAnalyses: imported?.nativeAnalyses || null,
        prismApplication: imported?.prismApplication || null,
        importedRows: live.payload?.rows ?? tab.rows ?? imported?.rows ?? 0,
        importedColumns: live.payload?.columns ?? tab.columns ?? imported?.cols ?? 0,
        styleConfig,
        renderer: live.renderer,
        captureStatus,
        captureReadiness: captureReadiness || { ok: false, reason: 'readiness-result-missing' },
        captureStability: captureStatus === 'captured' ? 'owner-ready-before-export' : 'unverified',
        captureSource: pngFile ? 'graphitix-png-download' : null,
        captureAttempts,
        captureSettleDelayMs: null,
        captureError,
        captureSelector,
        svgFile, pngFile
      });
    }
    return { project: project.file, plan: initial.plan, tabs: tabRecords,
      importCompletion: initial.importCompletion, unsupported: initial.unsupported,
      failedImports: initial.failures, pageErrors: errors, dialogs };
  } finally {
    await page.close();
  }
}

function isCompleteCapture(result) {
  // Older receipts may describe only the first graph of an unfinished batch.
  return result?.importCompletion === 'project-transaction'
    && result.status === 'captured'
    && !result.failedImports?.length && !result.pageErrors?.length
    && result.tabs?.length > 0
    && result.tabs.every(tab => tab.captureStatus === 'captured'
      && tab.captureSource === 'graphitix-png-download');
}

async function graphitixRender(inventoryReport) {
  const resultByKey = new Map();
  const importsPath = path.join(OUTPUT, 'graphitix-imports.json');
  // A project-filtered rerun is an incremental update to the selected corpus
  // artifact, even when --resume was not requested. Never discard the other
  // projects' completed import/capture records.
  if (RESUME_RENDER || PROJECT_FILTER) {
    try {
      const previous = JSON.parse(await fs.readFile(importsPath, 'utf8'));
      const keyByFile = new Map();
      for (const project of inventoryReport.projects) {
        const keys = keyByFile.get(project.file) || [];
        keys.push(project.key);
        keyByFile.set(project.file, keys);
      }
      for (const item of previous.projects || []) {
        const key = item.projectKey || (keyByFile.get(item.project)?.length === 1
          ? keyByFile.get(item.project)[0] : '');
        if (key) resultByKey.set(key, item);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  let selectedProjects = inventoryReport.projects.map((project, index) => ({ project, index }));
  if (PROJECT_FILTER) {
    selectedProjects = selectedProjects.filter(({ project }) =>
      project.file === PROJECT_FILTER || project.key === PROJECT_FILTER);
    if (selectedProjects.length !== 1) {
      throw new Error(`Expected one corpus project named '${PROJECT_FILTER}', found ${selectedProjects.length}.`);
    }
  }
  let completedThisRun = 0;
  const writeCheckpoint = async () => {
    const projects = inventoryReport.projects.map(project => resultByKey.get(project.key)).filter(Boolean);
    await fs.writeFile(importsPath, JSON.stringify({ generatedAt: new Date().toISOString(), projects }, null, 2) + '\n');
  };
  const server = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    for (const { project, index } of selectedProjects) {
      const previous = resultByKey.get(project.key);
      if (RESUME_RENDER && isCompleteCapture(previous)) continue;
      let result;
      if (project.status !== 'ok') {
        result = { project: project.file,
          status: project.status === 'format-mismatch' ? 'unsupported-input-format' : 'inventory-error',
          error: project.error, tabs: [] };
      } else {
        try {
          result = await importAndCaptureProject(browser, server.baseUrl, project);
          result.status = result.failedImports.length || result.pageErrors.length ? 'partial-import'
            : (result.unsupported ? 'unsupported-project'
              : (!result.tabs.length ? 'no-imported-tabs'
                : (result.tabs.some(tab => tab.captureStatus !== 'captured') ? 'partial-capture' : 'captured')));
        } catch (error) {
          result = { project: project.file, status: 'import-or-render-error', error: error?.message || String(error), tabs: [] };
        }
      }
      result.projectKey = project.key;
      resultByKey.set(project.key, result);
      completedThisRun += 1;
      if (completedThisRun % 5 === 0 || completedThisRun === selectedProjects.length) {
        console.log(`Graphitix import/render ${index + 1}/${inventoryReport.projects.length}: ${project.file} (${result.status})`);
        await writeCheckpoint();
      }
    }
  } finally {
    await browser?.close();
    server.process?.kill();
  }
  const results = inventoryReport.projects.map(project => resultByKey.get(project.key)).filter(Boolean);
  await writeCheckpoint();
  const counts = results.reduce((all, item) => { all[item.status] = (all[item.status] || 0) + 1; return all; }, {});
  await fs.writeFile(path.join(OUTPUT, 'graphitix-status.json'), JSON.stringify({ projectCount: results.length,
    expectedProjectCount: inventoryReport.projects.length,
    pendingProjectCount: inventoryReport.projects.length - results.length,
    importedTabs: results.reduce((count, item) => count + (item.tabs?.length || 0), 0),
    uncapturedTabs: results.reduce((count, item) => count + (item.tabs || []).filter(tab => tab.captureStatus !== 'captured').length, 0),
    counts }, null, 2) + '\n');
  return results;
}

function resolveGraphMatches(project, tab) {
  const graphs = Array.isArray(project.graphs) ? project.graphs : [];
  const explicitGraphId = String(tab.graphId || tab.graphAssociation?.graphSheetId || '').trim();
  if (explicitGraphId) {
    const exactGraph = graphs.filter(graph => graph.sourceLocator === explicitGraphId || graph.graphId === explicitGraphId);
    return { matches: exactGraph, method: 'source-graph-id' };
  }
  // An explicitly recorded empty graph identity is a data-only view.
  // Legacy audit receipts lacking the field retain their old fallback.
  if (tab.graphId === '') return { matches: [], method: 'table-only-fallback' };
  if (project.format === 'pzfx' && tab.tableId) {
    const sourceMatches = graphs.filter(graph => graph.sourceAssociation?.status === 'matched'
      && graph.sourceAssociation.tableId === tab.tableId
      && (!tab.tableTitle || graph.sourceAssociation?.tableName === normalizeText(tab.tableTitle)));
    if (sourceMatches.length) return { matches: sourceMatches, method: 'source-table-id' };
  }
  return { matches: [], method: tab.tableId ? 'table-only-fallback' : 'unresolved' };
}

function findGraphMatches(project, tab) {
  return resolveGraphMatches(project, tab).matches;
}

function graphHasImportedTable(graph, tabs, plannedTables) {
  const association = graph.sourceAssociation;
  if (association?.status !== 'matched') return false;
  const tableId = String(association.tableId || '');
  const tableTitle = normalizeText(association.tableName);
  return tabs.some(tab => String(tab.tableId || '') === tableId
      && normalizeText(tab.tableTitle) === tableTitle)
    || plannedTables.some(table => String(table.id || '') === tableId
      && normalizeText(table.title) === tableTitle);
}

function comparableRgb(value) {
  const color = String(value || '').trim().toLowerCase();
  if(/^#[0-9a-f]{6}$/.test(color)) return color;
  if(/^#[0-9a-f]{3}$/.test(color)) return '#' + [...color.slice(1)].map(channel => channel + channel).join('');
  const match = /^rgba?\(([^)]+)\)$/.exec(color);
  if(!match) return '';
  const channels = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if(channels.length < 3 || channels.some(channel => !Number.isFinite(channel))
    || (channels.length === 4 && channels[3] <= 0)) return '';
  return '#' + channels.slice(0, 3).map(channel => Math.max(0, Math.min(255, Math.round(channel)))
    .toString(16).padStart(2, '0')).join('');
}

function absentNativeSeriesColors(graph, component, renderedColors) {
  // Box-family appearance cannot be inferred independently from this parser's
  // graph-type classifier. Leave it for native PNG review instead of claiming
  // parser agreement as visual evidence.
  if (component === 'box') return [];
  const connections = new Map((graph?.seriesConnections || []).map(item => [item.dataSetIndex, item.connectLines]));
  const pointModes = new Map((graph?.columnPointModes || []).map(item => [item.dataSetIndex, item.pointsVisible]));
  const expected = [];
  const include = color => {
    if(color?.hex && color.opacity > 0) expected.push(color.hex.toLowerCase());
  };
  if(component === 'pie'){
    (graph?.pieSlices || []).forEach(slice => include(slice.fillColor));
  }
  for(const style of component === 'pie' ? [] : graph?.seriesStyles || []){
    const filledColumn = component === 'box' && ['bar', 'box', 'violin'].includes(graph.sourceGraphType);
    if(filledColumn) include(style.fillColor);
    if(component === 'survival' || (component === 'line' && connections.get(style.dataSetIndex) === true)) include(style.lineColor);
    const pointsVisible = style.symbolVisible !== false
      && (!filledColumn || pointModes.get(style.dataSetIndex) === true || graph.columnPointMode === 'overlay');
    if(pointsVisible){
      include(style.symbolColor);
      if(style.symbolOutlined) include(style.symbolBorderColor);
    }
  }
  const rendered = new Set(renderedColors.map(comparableRgb).filter(Boolean));
  return [...new Set(expected)].filter(color => !rendered.has(color));
}

function isBoldFont(value) {
  return /bold|bolder/i.test(value || '') || Number(value) >= 600;
}

function textStyleCharacters(runs) {
  return runs.flatMap(run => Array.from(run.text).filter(character => !/\s/.test(character))
    .map(character => ({ character, bold: run.bold, italic: run.italic, size: run.size })));
}

function nativeTextStyleCharacters(item) {
  const value = String(item.value || '');
  const style = { bold: item.bold, italic: item.italic, size: Number(item.fontSize) * 96 / 72 };
  return textStyleCharacters(item.runs.map((run, index) => {
    const properties = run.properties || {};
    const flags = properties[2];
    if(Number.isInteger(flags) && flags >= 0 && flags <= 3){
      style.bold = (flags & 1) !== 0;
      style.italic = (flags & 2) !== 0;
    }
    const size = properties[9] != null ? Number(properties[9]) / 1000 : Number(properties[1]);
    if(Number.isFinite(size) && size > 0){ style.size = size * 96 / 72; }
    return { text: value.slice(run.start, item.runs[index + 1]?.start ?? value.length), ...style };
  }));
}

function compareNativeTextStyles(graph, renderer) {
  const roleMap = { title: 'graphTitle', xLabel: 'xTitle', yLabel: 'yTitle' };
  const expected = (graph?.textObjects || []).filter(item => roleMap[item.role]
    && item.visible !== false
    && (typeof item.italic === 'boolean' || typeof item.bold === 'boolean'
      || Number(item.fontSize) > 0 || item.runs?.length > 1));
  const rendered = Array.isArray(renderer?.texts) ? renderer.texts : [];
  const result = { eligible: expected.length, matched: 0, missingOrAmbiguous: 0,
    italicExpectedTrue: 0, italicExpectedTrueMatched: 0, italicExpectedTrueUnmatched: 0,
    italicCompared: 0, italicMismatches: 0,
    boldExpectedTrue: 0, boldExpectedTrueMatched: 0, boldExpectedTrueUnmatched: 0,
    boldCompared: 0, boldMismatches: 0, fontSizeCompared: 0, fontSizeMismatches: 0,
    inlineExpected: 0, inlineCompared: 0, inlineMismatches: 0, inlineUnverified: 0, mismatches: [] };
  for (const item of expected) {
    result.italicExpectedTrue += Number(item.italic === true);
    result.boldExpectedTrue += Number(item.bold === true);
    const targetRole = roleMap[item.role];
    const matches = rendered.filter(candidate => candidate.role === targetRole
      && normalizeText(candidate.text) === normalizeText(item.value));
    if (matches.length !== 1) {
      result.missingOrAmbiguous += 1;
      if (item.italic === true) result.italicExpectedTrueUnmatched += 1;
      if (item.bold === true) result.boldExpectedTrueUnmatched += 1;
      continue;
    }
    const actual = matches[0];
    result.matched += 1;
    const actualItalic = /italic|oblique/i.test(actual.fontStyle || '');
    const actualBold = isBoldFont(actual.fontWeight);
    const difference = { text: item.value, role: item.role || '', expected: {}, actual: {} };
    let differs = false;
    if (typeof item.italic === 'boolean') {
      result.italicCompared += 1;
      if (item.italic) result.italicExpectedTrueMatched += 1;
      difference.expected.italic = item.italic;
      difference.actual.italic = actualItalic;
      if (item.italic !== actualItalic) { result.italicMismatches += 1; differs = true; }
    }
    if (typeof item.bold === 'boolean') {
      result.boldCompared += 1;
      if (item.bold) result.boldExpectedTrueMatched += 1;
      difference.expected.bold = item.bold;
      difference.actual.bold = actualBold;
      if (item.bold !== actualBold) { result.boldMismatches += 1; differs = true; }
    }
    if(Number(item.fontSize) > 0 && Number.isFinite(parseFloat(actual.fontSize))){
      result.fontSizeCompared += 1;
      difference.expected.sizePx = Number(item.fontSize) * 96 / 72;
      difference.actual.sizePx = parseFloat(actual.fontSize);
      if(Math.abs(difference.expected.sizePx - difference.actual.sizePx) > 0.05){
        result.fontSizeMismatches += 1;
        differs = true;
      }
    }
    if(!Array.isArray(item.runs) || !item.runs.length){
      result.inlineUnverified += 1;
    }else if(item.runs.length > 1){
      result.inlineExpected += 1;
      if(!Array.isArray(actual.runs) || !actual.runs.length){
        result.inlineUnverified += 1;
      }else{
        result.inlineCompared += 1;
        const expectedCharacters = nativeTextStyleCharacters(item);
        const actualCharacters = textStyleCharacters(actual.runs.map(run => ({ text: run.text,
          bold: isBoldFont(run.fontWeight), italic: /italic|oblique/i.test(run.fontStyle || ''),
          size: parseFloat(run.fontSize) })));
        const mismatch = expectedCharacters.length !== actualCharacters.length
          || expectedCharacters.some((expected, index) => {
            const rendered = actualCharacters[index];
            return !rendered || expected.character !== rendered.character
              || (typeof expected.bold === 'boolean' && expected.bold !== rendered.bold)
              || (typeof expected.italic === 'boolean' && expected.italic !== rendered.italic)
              || (expected.size > 0 && Math.abs(expected.size - rendered.size) > 0.05);
          });
        if(mismatch){
          result.inlineMismatches += 1;
          difference.inlineRunsDiffer = true;
          differs = true;
        }
      }
    }
    if (differs) result.mismatches.push(difference);
  }
  return result;
}

function compare(inventoryReport, importReports) {
  const joined = [];
  for (const project of inventoryReport.projects) {
    const rendered = importReports.find(item => item.project === project.file);
    const tabs = rendered?.tabs || [];
    const plannedTables = rendered?.plan?.tables || [];
    const matchedGraphKeys = new Set();
    for (const tab of tabs) {
      const resolution = resolveGraphMatches(project, tab);
      const matches = resolution.matches;
      const graph = matches.length === 1 ? matches[0] : null;
      if (graph) matchedGraphKeys.add(graph.key);
      const expected = graph?.labels || null;
      const actual = tab.renderer || null;
      const canInspectRenderedText = actual?.kind === 'svg' && Array.isArray(actual.texts);
      const nativeTextStyleReview = graph && canInspectRenderedText
        ? compareNativeTextStyles(graph, actual) : null;
      const renderedLabel = (role, legacyValue) => {
        const values = (actual?.texts || []).filter(item => item.role === role).map(item => item.text);
        return values.length ? values.join('\n') : (legacyValue || '');
      };
      const encodedLabelDifferences = expected && canInspectRenderedText ? {
        title: normalizeText(expected.title) === normalizeText(renderedLabel('graphTitle', actual.graphTitle)),
        x: normalizeText(expected.x) === normalizeText(renderedLabel('xTitle', actual.xLabel)),
        y: normalizeText(expected.y) === normalizeText(renderedLabel('yTitle', actual.yLabel))
      } : null;
      const renderedColors = actual ? Object.keys(actual.colorCounts || {}) : [];
      const canInspectRenderedColors = actual?.kind === 'svg';
      const absentColors = canInspectRenderedColors ? absentNativeSeriesColors(graph, tab.component, renderedColors) : [];
      const lineGroupIdentity = compareLineGroupIdentity(tab);
      const geometry = graph?.coverage?.fields?.axisGeometry === 'decoded' && actual
        ? {
            expectedWidth: graph?.axisGeometry?.x?.cssPixelsAt96Dpi || null,
            actualWidth: actual.axisLengthX,
            expectedHeight: graph?.axisGeometry?.y?.cssPixelsAt96Dpi || null,
            actualHeight: actual.axisLengthY
          } : null;
      const fieldIssues = [];
      const reviewSignals = [];
      if (matches.length === 0) fieldIssues.push(resolution.method === 'table-only-fallback'
        ? 'table-only-fallback-excluded-from-native-graph-coverage' : 'no-native-graph-match');
      if (matches.length > 1) fieldIssues.push('ambiguous-native-graph-match');
      if (graph && tab.graphAssociation?.status !== 'matched') {
        if (tab.graphAssociation) fieldIssues.push('native-graph-settings-not-applied');
        else reviewSignals.push('native-graph-settings-application-unverified');
      }
      if (encodedLabelDifferences && Object.values(encodedLabelDifferences).some(value => !value)) {
        reviewSignals.push('encoded-label-text-differs');
      }
      if (absentColors.length) reviewSignals.push('native-series-color-not-found-in-svg');
      if (graph && !canInspectRenderedColors) reviewSignals.push('native-series-color-comparison-unverified');
      if (graph && tab.component === 'box') reviewSignals.push('native-mark-appearance-unverified-by-independent-classifier');
      if (graph && tab.component === 'box' && tab.nativeStyle?.graphType === 'bar'
        && ['y_single', 'y_replicates'].includes(tab.meta?.dataFormat)) {
        const metric = tab.nativeStyle.barSummary;
        const direction = tab.nativeStyle.barErrorMode;
        if (metric && tab.styleConfig?.barSummary !== metric) fieldIssues.push('bar-summary-metric-not-applied');
        if (direction && tab.styleConfig?.errorMode !== direction) fieldIssues.push('bar-error-direction-not-applied');
        if (!metric && tab.nativeStyle.seriesPlotTypes?.some(plot => plot.errorCode !== 0)) {
          reviewSignals.push('native-bar-summary-unverified');
        }
      }
      if (nativeTextStyleReview?.mismatches.length) reviewSignals.push('native-text-style-differs');
      if (nativeTextStyleReview?.inlineUnverified) reviewSignals.push('native-text-runs-unverified');
      if (lineGroupIdentity && !lineGroupIdentity.matched) reviewSignals.push('imported-line-group-identity-differs');
      if (lineGroupIdentity?.replicatesMatch === false) reviewSignals.push('imported-line-replicate-count-differs');
      if (graph && graph.nativeImageMapping?.status !== 'mapped') reviewSignals.push('native-image-unmapped');
      if (geometry && ((geometry.expectedWidth != null && geometry.actualWidth != null
        && Math.abs(geometry.expectedWidth - geometry.actualWidth) > 0.75)
        || (geometry.expectedHeight != null && geometry.actualHeight != null
          && Math.abs(geometry.expectedHeight - geometry.actualHeight) > 0.75))) {
        fieldIssues.push('axis-length-does-not-match-native');
      }
      if (!tab.pngFile) fieldIssues.push('graphitix-render-not-captured');
      if (tab.captureReadiness?.ok !== true) fieldIssues.push('graphitix-render-not-settled');
      joined.push({
        project: project.file, projectKey: project.key,
        tableId: tab.tableId, tableTitle: tab.tableTitle, graphitixTabTitle: tab.title,
        component: tab.component, graphType: tab.styleConfig?.graphType || tab.meta?.graphType || '',
        graphAssociationStatus: tab.graphAssociation?.status || '',
        graphAssociationReason: tab.graphAssociation?.reason || '', matchMethod: resolution.method,
        nativeGraphOrdinal: graph?.ordinal || null, nativeGraphLocator: graph?.sourceLocator || graph?.graphId || '',
        nativeGraphTitle: expected?.title || '',
        nativeGraphSheet: expected?.sheet || '', nativeGraphType: graph?.sourceGraphType || '',
        nativeImageMapping: graph?.nativeImageMapping || null, nativeSheetName: graph?.nativeSheetName || '',
        nativeColumnPointMode: graph?.columnPointMode || '', nativeColumnPointModes: graph?.columnPointModes || null,
        nativeSeriesPlotModes: graph?.seriesPlotModes || null,
        nativeSeriesStyleRecordSizes: graph?.seriesStyleRecordSizes || [],
        graphMatchCount: matches.length, nativePng: graph?.nativePng || '', graphitixPng: tab.pngFile,
        graphitixSvg: tab.svgFile, captureStatus: tab.captureStatus || '',
        captureReadiness: tab.captureReadiness || null, captureStability: tab.captureStability || 'unverified',
        captureAttempts: tab.captureAttempts || 0, captureSettleDelayMs: tab.captureSettleDelayMs || null,
        captureError: tab.captureError || '',
        graphLabelsMatch: encodedLabelDifferences,
        nativeTextStyleReview,
        lineGroupIdentity,
        nativeSeriesCount: graph?.seriesCount ?? null, absentNativeColors: absentColors,
        nativeCoverage: graph?.coverage?.fields || null, graphitixAxisLength: actual ? {
          x: actual.axisLengthX, y: actual.axisLengthY
        } : null,
        axisLengthComparison: geometry,
        importedRows: tab.importedRows, importedColumns: tab.importedColumns,
        renderer: actual ? { kind: actual.kind, viewBox: actual.viewBox, plotX: actual.plotX, plotY: actual.plotY,
          plotWidth: actual.plotWidth, plotHeight: actual.plotHeight,
          markCount: actual.markCount, colorCounts: actual.colorCounts || {},
          graphTitle: actual.graphTitle, xLabel: actual.xLabel, yLabel: actual.yLabel,
          texts: actual.texts } : null,
        candidateIssues: fieldIssues, reviewSignals,
        nativeStyles: graph?.seriesStyles || [],
        appliedStyles: tab.styleConfig || {}
      });
    }
    for (const graph of project.graphs || []) {
      if (matchedGraphKeys.has(graph.key)) continue;
      const ownerCount = tabs.filter(tab => findGraphMatches(project, tab).some(match => match.key === graph.key)).length;
      const importedTableExists = graphHasImportedTable(graph, tabs, plannedTables);
      const issue = ownerCount > 1 ? 'native-graph-view-is-ambiguous'
        : (graph.sourceAssociation?.status === 'matched'
          ? (importedTableExists ? 'native-graph-view-not-matched' : 'native-source-table-not-imported')
          : 'native-source-association-unresolved');
      joined.push({
        project: project.file, projectKey: project.key,
        tableId: graph.sourceAssociation?.tableId || '', tableTitle: graph.sourceAssociation?.tableName || '',
        graphitixTabTitle: '', component: '', graphType: graph.sourceGraphType || '',
        graphAssociationStatus: '', graphAssociationReason: '', matchMethod: 'unresolved',
        nativeGraphOrdinal: graph.ordinal, nativeGraphLocator: graph.sourceLocator || graph.graphId || '',
        nativeGraphTitle: graph.labels.title,
        nativeGraphSheet: graph.labels.sheet, nativeGraphType: graph.sourceGraphType || '',
        nativeImageMapping: graph.nativeImageMapping || null, nativeSheetName: graph.nativeSheetName || '',
        nativeColumnPointMode: graph.columnPointMode || '', nativeColumnPointModes: graph.columnPointModes || null,
        nativeSeriesPlotModes: graph.seriesPlotModes || null,
        nativeSeriesStyleRecordSizes: graph.seriesStyleRecordSizes || [],
        graphMatchCount: ownerCount, nativePng: graph.nativePng, graphitixPng: '', graphitixSvg: '',
        graphLabelsMatch: null, nativeSeriesCount: graph.seriesCount, absentNativeColors: [],
        nativeTextStyleReview: null,
        nativeCoverage: graph.coverage?.fields || null, graphitixAxisLength: null, importedRows: null,
        importedColumns: null, renderer: null,
        candidateIssues: [issue], reviewSignals: graph.nativeImageMapping?.status === 'mapped' ? [] : ['native-image-unmapped'],
        nativeStyles: graph.seriesStyles || [], appliedStyles: {}
      });
    }
  }
  return joined;
}

function canonicalStyleForNativeGraph(graph) {
  return {
    title: graph?.labels?.title || '',
    xLabel: graph?.labels?.x || '',
    yLabel: graph?.labels?.y || '',
    axisGeometry: graph?.axisGeometry || null,
    seriesStyles: graph?.seriesStyles || [],
    seriesPlotTypes: graph?.seriesPlotModes || [],
    seriesConnections: graph?.seriesConnections || [],
    pieSlices: graph?.pieSlices || null,
    coverage: graph?.coverage ? { fields: graph.coverage.fields || {} } : null
  };
}

function csvCell(value) {
  if(value == null) return '""';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return `"${String(text).replaceAll('"', '""')}"`;
}

function rendererEvidenceForNativePath(nativePath, comparison) {
  const labels = comparison?.graphLabelsMatch;
  if (!labels || comparison.captureStatus !== 'captured' || comparison.captureReadiness?.ok !== true) {
    return null;
  }
  const labelMap = {
    'graph.title': 'title',
    'graph.axes.xLabel': 'x',
    'graph.axes.yLabel': 'y'
  };
  const labelKey = labelMap[String(nativePath || '')];
  if (labelKey && labels[labelKey] === true) {
    return { kind: 'renderer-readback', source: 'corpus-comparison', property: labelKey };
  }
  return null;
}

async function writeFidelityArtifacts(inventoryReport, importReports, comparisonRows = []) {
  const inventoryLines = [];
  const fieldRows = [];
  const analysisRows = [];
  const flatten = (value, prefix, visit) => {
    if(value == null || typeof value !== 'object'){
      visit(prefix, value);
      return;
    }
    if(Array.isArray(value)){
      if(!value.length) visit(prefix, value);
      value.forEach((item, index) => flatten(item, `${prefix}[${index}]`, visit));
      return;
    }
    const entries = Object.entries(value);
    if(!entries.length) visit(prefix, value);
    entries.forEach(([key, item]) => flatten(item, `${prefix}.${key}`, visit));
  };
  for (const project of inventoryReport.projects) {
    for (const graph of project.graphs || []) {
      const nativeGraphId = graph.sourceLocator || graph.graphId || graph.key || '';
      const nativeFields = tableImport.buildPrismFieldFidelity(canonicalStyleForNativeGraph(graph), {
        sourceHash: project.sha256,
        transport: project.format || path.extname(project.file).slice(1),
        serializerProfile: graph.coverage?.styleSchema || '',
        nativeGraphId
      });
      inventoryLines.push(JSON.stringify({
        sourceHash: project.sha256,
        transport: project.format || path.extname(project.file).slice(1),
        serializerProfile: graph.coverage?.styleSchema || '',
        nativeGraphId,
        nativeObjectId: graph.sourceLocator || graph.graphId || null,
        objectType: 'graph',
        fields: nativeFields
      }));
      const rendered = importReports.find(item => item.project === project.file);
      const tabs = rendered?.tabs || [];
      const matchingTabs = tabs.filter(tab => resolveGraphMatches(project, tab).matches.some(item => item.key === graph.key));
      const tab = matchingTabs.length === 1 ? matchingTabs[0] : null;
      const application = tab?.prismApplication || null;
      const applicationFields = new Map((application?.fieldFidelity || [])
        .map(field => [field.nativePath, field]));
      const comparison = (comparisonRows || []).find(row => row.project === project.file
        && String(row.nativeGraphLocator || '') === String(nativeGraphId)) || null;
      for (const nativeField of nativeFields) {
        const applied = applicationFields.get(nativeField.nativePath);
        const rendererEvidence = applied?.rendererEvidence
          || rendererEvidenceForNativePath(nativeField.nativePath, comparison);
        fieldRows.push({
          ...nativeField,
          targetOwnerTabId: applied?.targetOwnerTabId || application?.targetOwnerTabId || null,
          GraphitixConfigPath: applied?.GraphitixConfigPath || null,
          appliedValue: applied?.appliedValue ?? null,
          rendererEvidence,
          status: applied?.status || (tab ? 'not-applied' : 'not-imported'),
          reason: applied?.reason || (tab ? 'no-field-receipt' : 'no-unique-imported-owner')
        });
      }
    }
    const rendered = importReports.find(item => item.project === project.file);
    for (const analysis of project.analyses || []) {
      const analysisId = String(analysis.id || analysis.sheet?.uid || '');
      const importedAnalysis = (rendered?.tabs || []).flatMap(tab => Array.isArray(tab.nativeAnalyses) ? tab.nativeAnalyses : [])
        .find(item => String(item?.id || '') === analysisId) || null;
      const addAnalysisRow = (nativePath, decodedValue) => analysisRows.push({
        sourceHash: project.sha256,
        transport: project.format || path.extname(project.file).slice(1),
        serializerProfile: analysis.parameters?.$id || '',
        nativeAnalysisId: analysisId,
        nativePath,
        decodedValue,
        GraphitixConfigPath: importedAnalysis ? `state.prismAnalyses[${analysisId}]${nativePath.startsWith('parameters') ? '.nativeDescriptor.parameters' : '.nativeDescriptor'}` : null,
        appliedValue: importedAnalysis ? decodedValue : null,
        status: importedAnalysis ? 'preserved' : 'not-imported',
        reason: importedAnalysis ? 'native-descriptor-retained' : 'no-imported-analysis-owner'
      });
      flatten(analysis.parameters || {}, 'parameters', (nativePath, value) =>
        addAnalysisRow(nativePath, value));
      flatten(analysis.results || {}, 'results', (nativePath, value) => addAnalysisRow(nativePath, value));
      flatten(analysis.resultViews || [], 'results.resultViews', (nativePath, value) =>
        addAnalysisRow(nativePath, value));
      (Array.isArray(analysis.sheet?.inputDataSets) ? analysis.sheet.inputDataSets : []).forEach((binding, index) =>
        addAnalysisRow(`sheet.inputDataSets[${index}]`, binding));
    }
  }
  await fs.writeFile(path.join(OUTPUT, 'native-object-inventory.jsonl'), inventoryLines.length
    ? `${inventoryLines.join('\n')}\n` : '');
  const fieldHeader = ['sourceHash', 'transport', 'serializerProfile', 'nativeGraphId', 'nativeObjectId',
    'plotObjectId', 'datasetUid', 'nativePath', 'rawValue', 'provenance', 'decodedValue', 'targetOwnerTabId',
    'GraphitixConfigPath', 'appliedValue', 'rendererEvidence', 'status', 'reason'];
  const fieldCsv = [fieldHeader.join(','), ...fieldRows.map(row => fieldHeader.map(key => csvCell(row[key])).join(','))].join('\r\n') + '\r\n';
  await fs.writeFile(path.join(OUTPUT, 'native-field-fidelity.csv'), fieldCsv);
  const analysisHeader = ['sourceHash', 'transport', 'serializerProfile', 'nativeAnalysisId', 'nativePath',
    'decodedValue', 'GraphitixConfigPath', 'appliedValue', 'status', 'reason'];
  const analysisCsv = [analysisHeader.join(','), ...analysisRows.map(row => analysisHeader.map(key => csvCell(row[key])).join(','))].join('\r\n') + '\r\n';
  await fs.writeFile(path.join(OUTPUT, 'native-analysis-fidelity.csv'), analysisCsv);
  return {
    objectCount: inventoryLines.length,
    fieldCount: fieldRows.length,
    analysisCount: analysisRows.length,
    inventoryLines,
    fieldRows,
    analysisRows
  };
}

function buildFidelityMatrix(inventoryReport, comparisonRows, fidelity, focusedReceipts = []) {
  const projectsByHash = new Map((inventoryReport?.projects || [])
    .map(project => [String(project.sha256 || ''), project]));
  const matrix = new Map();
  const ensure = dimensions => {
    const key = [dimensions.scope, dimensions.transport, dimensions.serializerProfile,
      dimensions.graphFamily, dimensions.tableFormat, dimensions.analysisSchema].join('|');
    if (!matrix.has(key)) {
      matrix.set(key, {
        scope: dimensions.scope,
        transport: dimensions.transport,
        serializerProfile: dimensions.serializerProfile,
        graphFamily: dimensions.graphFamily,
        tableFormat: dimensions.tableFormat,
        analysisSchema: dimensions.analysisSchema,
        sourceCells: null,
        sourceDatasets: null,
        graphs: 0,
        renderedGraphs: 0,
        nativeProperties: 0,
        decodedProperties: 0,
        appliedProperties: 0,
        renderedProperties: 0,
        unsupportedProperties: 0,
        ambiguousProperties: 0,
        unverifiedProperties: 0,
        missingProperties: 0,
        notImportedProperties: 0,
        analysisDefinitions: 0,
        analysisParameterFields: 0,
        analysisResultFields: 0,
        nativeResultsOnlyAnalyses: 0,
        numericallyMatchedAnalyses: 0,
        focusedNumericallyMatchedAnalyses: 0,
        nativeCertifiedWrites: 0,
        sourceCellsStatus: 'not-observed-by-this-audit',
        sourceDatasetsStatus: 'not-observed-by-this-audit',
        numericalStatus: 'unverified',
        writebackStatus: 'not-audited'
      });
    }
    return matrix.get(key);
  };
  const graphKeys = new Set();
  for (const field of fidelity?.fieldRows || []) {
    const project = projectsByHash.get(String(field.sourceHash || ''));
    const graph = (project?.graphs || []).find(item => String(item.sourceLocator || item.graphId || item.key || '')
      === String(field.nativeGraphId || ''));
    const comparison = (comparisonRows || []).find(row => row.project === project?.file
      && String(row.nativeGraphSheet || row.nativeGraphTitle || '') === String(graph?.nativeSheetName || graph?.labels?.sheet || graph?.labels?.title || ''))
      || (comparisonRows || []).find(row => row.project === project?.file
        && String(row.nativeGraphOrdinal || '') === String(graph?.ordinal || ''));
    const record = ensure({
      scope: 'graph',
      transport: String(field.transport || project?.format || 'unknown'),
      serializerProfile: String(field.serializerProfile || graph?.coverage?.styleSchema || 'unknown'),
      graphFamily: String(comparison?.nativeGraphType || graph?.sourceGraphType || 'unknown'),
      tableFormat: String(comparison?.nativeTableFormat || 'unknown'),
      analysisSchema: ''
    });
    const graphKey = `${field.sourceHash}|${field.nativeGraphId}`;
    if (!graphKeys.has(graphKey)) {
      graphKeys.add(graphKey);
      record.graphs += 1;
      if (comparison?.captureStatus === 'captured' && comparison.captureReadiness?.ok === true) {
        record.renderedGraphs += 1;
      }
    }
    record.nativeProperties += 1;
    const status = String(field.status || '');
    if (status !== 'not-imported' && status !== 'missing') record.decodedProperties += 1;
    if (status === 'applied') {
      record.appliedProperties += 1;
    }
    if (status === 'unsupported') record.unsupportedProperties += 1;
    if (status === 'ambiguous') record.ambiguousProperties += 1;
    if (status === 'unverified' || status === 'not-applied' || status === 'legacy-unverified') {
      record.unverifiedProperties += 1;
    }
    if (status === 'missing') record.missingProperties += 1;
    if (status === 'not-imported') record.notImportedProperties += 1;
    const rendererEvidence = field.rendererEvidence;
    if (rendererEvidence && typeof rendererEvidence === 'object'
      && ['renderer-readback', 'rendered', 'render-readback'].includes(String(rendererEvidence.kind || ''))) {
      record.renderedProperties += 1;
    }
  }
  const analysisKeys = new Set();
  const focusedReceiptByAnalysis = new Map(indexFocusedNumericalReceipts(focusedReceipts).map(receipt => [
    `${receipt.sourceHash}|${receipt.nativeAnalysisId}`, receipt
  ]));
  const numericallyMatchedByMatrix = new Map();
  const nativeResultsOnlyByMatrix = new Map();
  for (const field of fidelity?.analysisRows || []) {
    const record = ensure({
      scope: 'analysis',
      transport: String(field.transport || 'unknown'),
      serializerProfile: String(field.serializerProfile || 'unknown'),
      graphFamily: 'analysis',
      tableFormat: 'analysis',
      analysisSchema: String(field.serializerProfile || 'unknown')
    });
    const analysisKey = `${field.sourceHash}|${field.nativeAnalysisId}`;
    if (!analysisKeys.has(analysisKey)) {
      analysisKeys.add(analysisKey);
      record.analysisDefinitions += 1;
      if (focusedReceiptByAnalysis.get(analysisKey)?.status === 'numerically-matched') {
        record.focusedNumericallyMatchedAnalyses += 1;
      }
    }
    const nativePath = String(field.nativePath || '');
    if (nativePath.startsWith('parameters')) record.analysisParameterFields += 1;
    if (nativePath.startsWith('results')) record.analysisResultFields += 1;
    if (String(field.status || '') === 'preserved') {
      record.numericalStatus = record.numericalStatus === 'matched' ? 'matched' : 'offline-oracle-not-recomputed';
      const nativeOnly = nativeResultsOnlyByMatrix.get(
        [record.scope, record.transport, record.serializerProfile, record.graphFamily,
          record.tableFormat, record.analysisSchema].join('|')
      ) || new Set();
      nativeOnly.add(analysisKey);
      nativeResultsOnlyByMatrix.set(
        [record.scope, record.transport, record.serializerProfile, record.graphFamily,
          record.tableFormat, record.analysisSchema].join('|'), nativeOnly
      );
    }
    if (String(field.status || '') === 'numerical-match') {
      const matrixKey = [record.scope, record.transport, record.serializerProfile,
        record.graphFamily, record.tableFormat, record.analysisSchema].join('|');
      const matched = numericallyMatchedByMatrix.get(matrixKey) || new Set();
      matched.add(analysisKey);
      numericallyMatchedByMatrix.set(matrixKey, matched);
      record.numericalStatus = 'matched';
    }
  }
  for (const [key, matched] of numericallyMatchedByMatrix) {
    const record = matrix.get(key);
    if (record) record.numericallyMatchedAnalyses = matched.size;
  }
  for (const [key, nativeOnly] of nativeResultsOnlyByMatrix) {
    const record = matrix.get(key);
    const matched = numericallyMatchedByMatrix.get(key) || new Set();
    if (record) record.nativeResultsOnlyAnalyses = [...nativeOnly]
      .filter(analysisKey => !matched.has(analysisKey)).length;
  }
  return [...matrix.values()].sort((left, right) => [left.scope, left.transport,
    left.serializerProfile, left.graphFamily, left.tableFormat, left.analysisSchema]
    .join('|').localeCompare([right.scope, right.transport, right.serializerProfile,
      right.graphFamily, right.tableFormat, right.analysisSchema].join('|')));
}

function nativeAnalysisFunctionality(analysisClass) {
  switch (String(analysisClass || '')) {
    case 'CORRELATION':
      return 'Heatmap source-observation Spearman recomputation; no imported matrix';
    case 'ROC_CURVE':
      return 'ROC settings only; independently recompute from original observations';
    case 'SIMPLE_LINEAR_REGRESSION':
      return 'Scatter/Line regression parameters; fitted curves must be Graphitix-computed';
    case 'T_TESTS_AND_NONPARAMETRIC':
      return 'Box statistics; strict Mann-Whitney execution only for validated options';
    case 'TWO_WAY_ANOVA':
      return 'Box/statistics workspace; native descriptor retained, exact mapping unverified';
    default:
      return 'Native descriptor retained; no validated Graphitix equivalent';
  }
}

function buildAnalysisCompatibilityMatrix(inventoryReport, importReports, fidelity, focusedReceipts = []) {
  const focusedReceiptByAnalysis = new Map(indexFocusedNumericalReceipts(focusedReceipts).map(receipt => [
    `${receipt.sourceHash}|${receipt.nativeAnalysisId}`, receipt
  ]));
  const rowsByAnalysis = new Map();
  for (const row of fidelity?.analysisRows || []) {
    const key = `${row.sourceHash}|${row.nativeAnalysisId}`;
    const entry = rowsByAnalysis.get(key) || {
      parameterPaths: new Set(), resultPaths: new Set(), statuses: new Set()
    };
    const nativePath = String(row.nativePath || '');
    if (nativePath.startsWith('parameters')) entry.parameterPaths.add(nativePath);
    if (nativePath.startsWith('results')) entry.resultPaths.add(nativePath);
    if (row.status) entry.statuses.add(String(row.status));
    rowsByAnalysis.set(key, entry);
  }
  const output = [];
  for (const project of inventoryReport?.projects || []) {
    const rendered = (importReports || []).find(item => item.project === project.file);
    const importedAnalyses = (rendered?.tabs || []).flatMap(tab =>
      Array.isArray(tab.nativeAnalyses) ? tab.nativeAnalyses : []);
    for (const analysis of project.analyses || []) {
      const analysisId = String(analysis.id || analysis.sheet?.uid || '');
      const bridge = importedAnalyses.find(item => String(item?.id || item?.analysisId || '') === analysisId)
        || null;
      const evidence = rowsByAnalysis.get(`${project.sha256}|${analysisId}`) || {
        parameterPaths: new Set(), resultPaths: new Set(), statuses: new Set()
      };
      const focusedReceipt = focusedReceiptByAnalysis.get(`${project.sha256}|${analysisId}`) || null;
      const engine = String(bridge?.engine || focusedReceipt?.graphitixEngine || '').trim() || null;
      const graphitixFunctionality = engine === 'box'
        ? 'Box exact two-sample Mann-Whitney candidate'
        : (engine === 'survival'
          ? 'Survival parameter-only bridge; execution must be validated'
          : (engine === 'regression'
            ? 'Scatter/Line parameter-only regression bridge'
            : nativeAnalysisFunctionality(analysis.sheet?.analysisClass)));
      // Only the offline oracle can claim numerical equivalence. Runtime
      // Prism descriptors contain parameters and identities, never results.
      const numericalMatch = String(focusedReceipt?.status || '').trim();
      const equivalenceStatus = ['matched', 'numerically-matched'].includes(numericalMatch)
        ? 'numerically-matched'
        : (numericalMatch === 'mismatch'
          ? 'mismatch'
          : (bridge ? 'parameters-only-not-verified' : 'not-imported'));
      output.push({
        sourceHash: project.sha256,
        transport: project.format || path.extname(project.file).slice(1),
        serializerProfile: analysis.parameters?.$id || null,
        nativeAnalysisId: analysisId,
        title: String(analysis.sheet?.title || ''),
        analysisClass: String(analysis.sheet?.analysisClass || ''),
        sourceSheetIds: Array.isArray(analysis.sheet?.inputSheets)
          ? analysis.sheet.inputSheets.map(item => String(item?.uid || item)).filter(Boolean) : [],
        datasetIds: Array.isArray(analysis.sheet?.inputDataSets)
          ? analysis.sheet.inputDataSets.map(item => String(item?.uid || item)).filter(Boolean) : [],
        nativeParameterPaths: [...evidence.parameterPaths].sort(),
        nativeResultPaths: [...evidence.resultPaths].sort(),
        nativeParameterFieldCount: evidence.parameterPaths.size,
        nativeResultFieldCount: evidence.resultPaths.size,
        graphitixEngine: engine,
        graphitixFunctionality,
        parameterMappingStatus: bridge?.status || 'native-retained',
        nativeResultsStatus: bridge ? 'opaque-original-only' : 'not-imported',
        nativeResultMaterialization: 'not-imported',
        numericalEquivalence: equivalenceStatus,
        focusedNumericalStatus: focusedReceipt?.status || 'not-run',
        focusedNumericalRunner: focusedReceipt?.runner || null,
        focusedNumericalFieldCount: focusedReceipt?.fieldCount ?? null,
        focusedNumericalMaxDelta: focusedReceipt?.maxRelativeDelta ?? focusedReceipt?.maxDelta ?? null,
        reason: bridge?.reason || (focusedReceipt?.status === 'numerically-matched'
          ? 'focused numerical match; no matching Graphitix owner capture'
          : (bridge
            ? 'native descriptor retained; numerical comparison not certified'
            : 'native descriptor present in inventory; no matching Graphitix owner capture'))
      });
    }
  }
  return output.sort((left, right) => [left.transport, left.nativeAnalysisId]
    .join('|').localeCompare([right.transport, right.nativeAnalysisId].join('|')));
}

async function writeFidelityMatrix(inventoryReport, comparisonRows, fidelity, focusedReceipts = []) {
  const rows = buildFidelityMatrix(inventoryReport, comparisonRows, fidelity, focusedReceipts);
  await fs.writeFile(path.join(OUTPUT, 'fidelity-matrix.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    sourceDirectory: INPUT,
    focusedNumericalReceipts: focusedReceipts || [],
    rows
  }, null, 2) + '\n');
  const header = ['scope', 'transport', 'serializerProfile', 'graphFamily', 'tableFormat',
    'analysisSchema', 'sourceCells', 'sourceDatasets', 'graphs', 'renderedGraphs', 'nativeProperties',
    'decodedProperties', 'appliedProperties', 'renderedProperties', 'unsupportedProperties',
    'ambiguousProperties', 'unverifiedProperties', 'missingProperties', 'notImportedProperties',
    'analysisDefinitions', 'analysisParameterFields', 'analysisResultFields',
    'nativeResultsOnlyAnalyses', 'numericallyMatchedAnalyses', 'focusedNumericallyMatchedAnalyses',
    'nativeCertifiedWrites',
    'sourceCellsStatus', 'sourceDatasetsStatus', 'numericalStatus', 'writebackStatus'];
  const csv = [header.join(','), ...rows.map(row => header.map(key => csvCell(row[key])).join(','))].join('\r\n') + '\r\n';
  await fs.writeFile(path.join(OUTPUT, 'fidelity-matrix.csv'), csv);
  return rows;
}

async function writeAnalysisCompatibilityMatrix(inventoryReport, importReports, fidelity, focusedReceipts = []) {
  const rows = buildAnalysisCompatibilityMatrix(inventoryReport, importReports, fidelity, focusedReceipts);
  await fs.writeFile(path.join(OUTPUT, 'analysis-compatibility-matrix.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    sourceDirectory: INPUT,
    focusedNumericalReceipts: focusedReceipts || [],
    rows
  }, null, 2) + '\n');
  const header = ['sourceHash', 'transport', 'serializerProfile', 'nativeAnalysisId', 'title',
    'analysisClass', 'sourceSheetIds', 'datasetIds', 'nativeParameterPaths', 'nativeResultPaths',
    'nativeParameterFieldCount', 'nativeResultFieldCount', 'graphitixEngine',
    'graphitixFunctionality', 'parameterMappingStatus', 'nativeResultsStatus',
    'nativeResultMaterialization',
    'numericalEquivalence', 'focusedNumericalStatus', 'focusedNumericalRunner',
    'focusedNumericalFieldCount', 'focusedNumericalMaxDelta', 'reason'];
  const csv = [header.join(','), ...rows.map(row => header.map(key => csvCell(row[key])).join(','))]
    .join('\r\n') + '\r\n';
  await fs.writeFile(path.join(OUTPUT, 'analysis-compatibility-matrix.csv'), csv);
  const receiptHeader = ['sourceHash', 'transport', 'nativeAnalysisId', 'analysisClass',
    'graphitixEngine', 'runner', 'sourcePoints', 'sourceRows', 'nativeResultRows',
    'fieldCount', 'maxRelativeDelta', 'maxDelta', 'status', 'sourceFile'];
  const receiptCsv = [receiptHeader.join(','), ...(focusedReceipts || []).map(receipt =>
    receiptHeader.map(key => csvCell(receipt[key])).join(','))].join('\r\n') + '\r\n';
  await fs.writeFile(path.join(OUTPUT, 'focused-numerical-receipts.csv'), receiptCsv);
  return rows;
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

async function writeComparison(inventoryReport, importReports, focusedReceipts = []) {
  const rows = compare(inventoryReport, importReports);
  const fidelity = await writeFidelityArtifacts(inventoryReport, importReports, rows);
  const fidelityMatrix = await writeFidelityMatrix(inventoryReport, rows, fidelity, focusedReceipts);
  const analysisMatrix = await writeAnalysisCompatibilityMatrix(inventoryReport, importReports, fidelity, focusedReceipts);
  const counts = {};
  const reviewSignalCounts = {};
  const matchCounts = {};
  const textStyleReview = { eligible: 0, matched: 0, missingOrAmbiguous: 0,
    italicExpectedTrue: 0, italicExpectedTrueMatched: 0, italicExpectedTrueUnmatched: 0,
    italicCompared: 0, italicMismatches: 0,
    boldExpectedTrue: 0, boldExpectedTrueMatched: 0, boldExpectedTrueUnmatched: 0,
    boldCompared: 0, boldMismatches: 0, fontSizeCompared: 0, fontSizeMismatches: 0,
    inlineExpected: 0, inlineCompared: 0, inlineMismatches: 0, inlineUnverified: 0, mismatchRows: 0 };
  for (const row of rows) for (const issue of row.candidateIssues || []) counts[issue] = (counts[issue] || 0) + 1;
  for (const row of rows) {
    for (const signal of row.reviewSignals || []) reviewSignalCounts[signal] = (reviewSignalCounts[signal] || 0) + 1;
    if (row.nativeTextStyleReview) {
      for (const key of Object.keys(textStyleReview)) {
        if (key === 'mismatchRows') continue;
        textStyleReview[key] += row.nativeTextStyleReview[key] || 0;
      }
      if (row.nativeTextStyleReview.mismatches.length) textStyleReview.mismatchRows += 1;
    }
    if (row.graphitixTabTitle) {
      const method = row.matchMethod || 'unresolved';
      matchCounts[method] = (matchCounts[method] || 0) + 1;
    }
  }
  const nativeImageMapping = inventoryReport.projects.reduce((summary, project) => {
    const mapped = (project.nativeImageMappings || []).filter(mapping => mapping.status === 'mapped').length;
    summary.mapped += mapped;
    summary.unmapped += Math.max(0, (project.graphCount || 0) - mapped);
    return summary;
  }, { mapped: 0, unmapped: 0 });
  const fileFailures = importReports.filter(item => item.status !== 'captured'
    || item.failedImports?.length || item.pageErrors?.length).map(item => ({
    project: item.project, status: item.status, error: item.error || null,
    failedImports: item.failedImports || [], pageErrors: item.pageErrors || []
  }));
  const nativeExportFailures = inventoryReport.projects.flatMap(project => {
    const missing = (project.graphs || []).filter(graph => !graph.nativePng);
    return missing.length ? [{ project: project.file, graphs: missing.map(graph => ({
      ordinal: graph.ordinal, sheet: graph.labels?.sheet, reason: graph.nativeImageMapping?.reason
    })) }] : [];
  });
  const pairedGraphs = new Set(rows.filter(row => row.nativePng && row.graphitixPng)
    .map(row => JSON.stringify([row.projectKey, row.nativeGraphOrdinal]))).size;
  const report = { generatedAt: new Date().toISOString(), sourceDirectory: INPUT,
    projects: inventoryReport.projectCount, nativeGraphs: inventoryReport.graphCount,
    nativeImageMapping, pairedGraphs, fileFailures, nativeExportFailures,
    graphitixTabs: importReports.reduce((total, item) => total + (item.tabs?.length || 0), 0),
    candidateIssueCounts: counts, reviewSignalCounts, matchCounts, textStyleReview,
    fidelity: { objectCount: fidelity.objectCount, fieldCount: fidelity.fieldCount,
      analysisCount: fidelity.analysisCount, matrixRows: fidelityMatrix.length,
      focusedNumericalReceipts: focusedReceipts.length,
      analysisMatrixRows: analysisMatrix.length }, rows };
  await fs.writeFile(path.join(OUTPUT, 'comparison.json'), JSON.stringify(report, null, 2) + '\n');
  const csv = ['project,tableId,tableTitle,component,nativeGraphOrdinal,nativeGraphTitle,nativeGraphType,nativeImageMappingStatus,nativeImageMappingMethod,graphType,matchMethod,graphAssociationStatus,graphMatchCount,captureStatus,captureReady,captureReason,captureStability,captureAttempts,captureSettleDelayMs,importedRows,importedColumns,candidateIssues,reviewSignals,nativePng,graphitixPng',
    ...rows.map(row => [row.project, row.tableId, row.tableTitle, row.component, row.nativeGraphOrdinal,
      row.nativeGraphTitle, row.nativeGraphType, row.nativeImageMapping?.status || '', row.nativeImageMapping?.method || '',
      row.graphType, row.matchMethod, row.graphAssociationStatus,
      row.graphMatchCount, row.captureStatus, row.captureReadiness?.ok === true, row.captureReadiness?.reason || '',
      row.captureStability || 'unverified', row.captureAttempts || 0, row.captureSettleDelayMs || '',
      row.importedRows, row.importedColumns,
      (row.candidateIssues || []).join('; '), (row.reviewSignals || []).join('; '), row.nativePng, row.graphitixPng]
      .map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))].join('\r\n') + '\r\n';
  await fs.writeFile(path.join(OUTPUT, 'comparison.csv'), csv);
  const issueOptions = [...new Set([...Object.keys(counts), ...Object.keys(reviewSignalCounts)])].sort();
  const cards = rows.map(row => {
    const native = row.nativePng ? `<img src="${escapeHtml(row.nativePng)}" loading="lazy">` : '<p>Native graph export unavailable</p>';
    const app = row.graphitixPng ? `<img src="${escapeHtml(row.graphitixPng)}" loading="lazy">` : '<p>Graphitix graph not imported</p>';
    const issues = [...(row.candidateIssues || []), ...(row.reviewSignals || [])];
    const searchable = [row.project, row.graphitixTabTitle, row.tableTitle, row.nativeGraphTitle,
      row.nativeGraphSheet, row.component, row.nativeGraphType, row.graphType].filter(Boolean).join(' ');
  return `<article data-issues="${escapeHtml(issues.join('|'))}" data-search="${escapeHtml(searchable.toLowerCase())}"><h2>${escapeHtml(row.project)} · ${escapeHtml(row.nativeGraphOrdinal || '—')} · ${escapeHtml(row.nativeGraphSheet || row.nativeGraphTitle || row.tableTitle)}</h2><p>${escapeHtml(row.component)} / capture: ${escapeHtml(row.captureStatus || 'not-applicable')} · ${escapeHtml((row.candidateIssues || []).join(', ') || 'no structural candidate')} · ${escapeHtml((row.reviewSignals || []).join(', ') || 'no review signal')}</p><div class="images"><section><h3>Prism</h3>${native}</section><section><h3>Graphitix</h3>${app}</section></div><details><summary>Details</summary><pre>${escapeHtml(JSON.stringify({ tableId: row.tableId, matchMethod: row.matchMethod, graphAssociationStatus: row.graphAssociationStatus, graphAssociationReason: row.graphAssociationReason, nativeImageMapping: row.nativeImageMapping, nativeSheetName: row.nativeSheetName, captureStatus: row.captureStatus, captureReadiness: row.captureReadiness, captureStability: row.captureStability, captureAttempts: row.captureAttempts, captureSettleDelayMs: row.captureSettleDelayMs, captureError: row.captureError, graphLabelsMatch: row.graphLabelsMatch, nativeTextStyleReview: row.nativeTextStyleReview, lineGroupIdentity: row.lineGroupIdentity, nativeGraphType: row.nativeGraphType, graphType: row.graphType, nativeColumnPointMode: row.nativeColumnPointMode, nativeColumnPointModes: row.nativeColumnPointModes, nativeSeriesPlotModes: row.nativeSeriesPlotModes, nativeSeriesStyleRecordSizes: row.nativeSeriesStyleRecordSizes, nativeCoverage: row.nativeCoverage, absentNativeColors: row.absentNativeColors, renderer: row.renderer, candidateIssues: row.candidateIssues, reviewSignals: row.reviewSignals }, null, 2))}</pre></details></article>`;
  }).join('\n');
  const options = issueOptions.map(issue => `<option value="${escapeHtml(issue)}">${escapeHtml(issue)}</option>`).join('');
  const failureSummary = `<p>${pairedGraphs} graphs with both PNGs · ${fileFailures.length} projects with Graphitix import or capture failures · ${nativeExportFailures.length} projects with missing or unmatched Prism exports.</p>
    <details><summary>Project failures</summary><pre>${escapeHtml(JSON.stringify({
      graphitix: fileFailures, prism: nativeExportFailures
    }, null, 2))}</pre></details>`;
  const html = `<!doctype html><meta charset="utf-8"><title>Prism import comparison</title><style>body{font:14px system-ui;margin:24px;background:#f5f6f8;color:#20252b}h1{font-size:24px}header{position:sticky;top:0;background:#f5f6f8;padding:10px 0;z-index:2}input,select{font:inherit;padding:8px;border:1px solid #aeb7c2;border-radius:4px;margin-right:8px}article{background:white;border:1px solid #ccd2d9;border-radius:8px;margin:14px 0;padding:14px}h2{font-size:16px;margin:0 0 5px}p{color:#545d68}.images{display:grid;grid-template-columns:1fr 1fr;gap:12px}.images section{min-width:0}.images img{max-width:100%;max-height:620px;object-fit:contain;background:white;border:1px solid #ddd}.images p{padding:30px;background:#f5f6f8}pre{white-space:pre-wrap}#count{color:#545d68}</style><h1>Prism import comparison</h1><p>${report.projects} projects · ${report.nativeGraphs} native graphs · ${report.graphitixTabs} imported Graphitix tabs. Match counts: ${escapeHtml(JSON.stringify(matchCounts))}. Label, color, and text-style signals require visual confirmation.</p><header><input id="search" type="search" placeholder="Search files, tables, or graph types"><select id="issue"><option value="">All records</option>${options}</select><span id="count"></span></header>${cards}<script>const cards=[...document.querySelectorAll('article')],q=document.querySelector('#search'),f=document.querySelector('#issue'),count=document.querySelector('#count');function update(){const term=q.value.trim().toLowerCase(),issue=f.value;let shown=0;for(const card of cards){const ok=(!term||card.dataset.search.includes(term))&&(!issue||card.dataset.issues.split('|').includes(issue));card.hidden=!ok;if(ok)shown++;}count.textContent=shown+' of '+cards.length+' records';}q.addEventListener('input',update);f.addEventListener('change',update);update();</script>`;
  await fs.writeFile(path.join(OUTPUT, 'review.html'), html.replace('<header>', `${failureSummary}<header>`));
  console.log(JSON.stringify({ projects: report.projects, nativeGraphs: report.nativeGraphs,
    graphitixTabs: report.graphitixTabs, nativeImageMapping, matchCounts, candidateIssueCounts: counts,
    reviewSignalCounts, textStyleReview }, null, 2));
  return report;
}

async function main() {
  if (!['all', 'inventory', 'native', 'render', 'report', 'analysis'].includes(PHASE)) throw new Error(`Unknown phase: ${PHASE}`);
  await fs.mkdir(OUTPUT, { recursive: true });
  const focusedReceipts = await loadFocusedNumericalReceipts();
  let inventoryReport;
  let importReports;
  if (PHASE === 'inventory' || PHASE === 'all') inventoryReport = await inventory();
  else inventoryReport = JSON.parse(await fs.readFile(path.join(OUTPUT, 'inventory.json'), 'utf8'));
  if (PHASE === 'native' || PHASE === 'all') await nativeExport(inventoryReport);
  if (PHASE === 'render' || PHASE === 'all') importReports = await graphitixRender(inventoryReport);
  if (PHASE === 'report') {
    importReports = JSON.parse(await fs.readFile(path.join(OUTPUT, 'graphitix-imports.json'), 'utf8')).projects;
    await mapNativeExports(inventoryReport.projects, OUTPUT);
  }
  if (PHASE === 'analysis') {
    const fidelity = await writeFidelityArtifacts(inventoryReport, []);
    const fidelityMatrix = await writeFidelityMatrix(inventoryReport, [], fidelity, focusedReceipts);
    const analysisMatrix = await writeAnalysisCompatibilityMatrix(inventoryReport, [], fidelity, focusedReceipts);
    console.log(JSON.stringify({
      projects: inventoryReport.projectCount,
      nativeGraphs: inventoryReport.graphCount,
      analysisDefinitions: analysisMatrix.length,
      fidelityRows: fidelityMatrix.length,
      analysisFields: fidelity.analysisCount,
      focusedNumericalReceipts: focusedReceipts.length
    }, null, 2));
  }
  if (PHASE === 'report' || PHASE === 'all') {
    if (importReports.length !== inventoryReport.projects.length) {
      throw new Error(`Cannot compare an incomplete render run: ${importReports.length}/${inventoryReport.projects.length} projects captured.`);
    }
    await writeComparison(inventoryReport, importReports, focusedReceipts);
  }
  if (PHASE === 'inventory') console.log(`Next: node scripts/audit-prism-import-corpus.cjs --phase native --input "${INPUT}" --output "${OUTPUT}"`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error?.stack || error?.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = { compareLineGroupIdentity, hasPzfxXmlContent, mapNativeExports, matchNativeExportToGraph,
  nativeCommands, normalizeText, projectGraph, compareNativeTextStyles, absentNativeSeriesColors,
  buildFidelityMatrix, buildAnalysisCompatibilityMatrix, resolveGraphMatches, matchApplicationReceipt, isCompleteCapture };
