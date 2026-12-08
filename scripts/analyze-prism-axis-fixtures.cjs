'use strict';

// Offline, read-only evidence for controlled native Prism axis experiments.
// It deliberately distinguishes decoded semantics from native Prism E5 proof.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('../libs/jszip.min.js');
const prismBinary = require('../js/shared/prismBinary.js');

const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_GRAPH_BYTES = 32 * 1024 * 1024;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const contractFields = Object.freeze(['mode', 'min', 'max', 'interval', 'tickStart', 'settingsMode', 'settingsFlags']);

function numericFieldSamples(outer, axis) {
  const ranges = prismBinary.locateAxisNumericFields(outer)?.[axis]?.range;
  if (!ranges || contractFields.some(field => !ranges[field])) {
    throw new Error(`Missing independently located ${axis.toUpperCase()}-axis numeric fields.`);
  }
  return Object.fromEntries(contractFields.map(field => {
    const location = ranges[field];
    const byteCount = { uint16: 2, float64: 8 }[location.type];
    if (!byteCount || location.offset + byteCount > outer.bytes.length) {
      throw new Error(`Unrecognized ${axis}.${field} storage type.`);
    }
    return [field, { value: location.value, offset: location.offset, byteCount,
      ...(location.mirrorOffset == null ? {} : { mirrorOffset: location.mirrorOffset }) }];
  }));
}

async function readProject(bytes, filename) {
  assert.ok(bytes.byteLength > 0 && bytes.byteLength <= MAX_INPUT_BYTES, `Invalid Prism file size: ${filename}`);
  const archive = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const nonDirectories = Object.keys(archive.files).filter(name => !archive.files[name].dir);
  assert.ok(nonDirectories.length > 0 && nonDirectories.length <= 2000, `Unexpected archive member count: ${filename}`);
  const loadJson = async name => {
    const member = archive.file(name);
    assert.ok(member, `${filename}: missing ${name}`);
    return JSON.parse(await member.async('string'));
  };
  const document = await loadJson('document.json');
  const graphIds = document.sheets?.graphs;
  const dataSheetIds = document.sheets?.data;
  assert.ok(Array.isArray(graphIds) && graphIds.length === 1 && typeof graphIds[0] === 'string',
    `${filename}: exactly one explicitly identified graph is required`);
  assert.ok(Array.isArray(dataSheetIds) && dataSheetIds.length === 1, `${filename}: exactly one source data sheet is required`);
  const graphId = graphIds[0];
  const dataSheetId = dataSheetIds[0];
  const graphSheet = await loadJson(`graphs/${graphId}/sheet.json`);
  const dataSheet = await loadJson(`data/sheets/${dataSheetId}/sheet.json`);
  const binaryPath = `graphs/${graphId}/data.bin`;
  assert.ok(archive.file(binaryPath), `${filename}: missing PCFF graph`);
  const binary = new Uint8Array(await archive.file(binaryPath).async('uint8array'));
  assert.ok(binary.length <= MAX_GRAPH_BYTES, `${filename}: PCFF graph is too large`);
  const outer = prismBinary.parseOuter(binary);
  assert.ok(outer, `${filename}: unrecognized PCFF graph layout`);
  const decoded = prismBinary.extractAxisRanges(outer);
  const scales = prismBinary.extractAxisScales(outer);
  assert.ok(decoded?.x && decoded?.primaryY && decoded?.secondaryY, `${filename}: axis ranges could not be decoded`);
  assert.equal(scales?.primaryY?.type, 'linear', `${filename}: this experiment requires a linear Y axis`);
  const sourceMembers = nonDirectories.filter(name => name.startsWith('data/')).sort();
  assert.ok(sourceMembers.length > 0, `${filename}: missing original data`);
  const sourceHashes = Object.fromEntries(await Promise.all(sourceMembers.map(async name =>
    [name, hash(Buffer.from(await archive.file(name).async('uint8array')))])));
  return {
    filename, sha256: hash(bytes), prismVersion: document.createdBy?.version || '',
    prismPlatform: document.createdBy?.platform || '', formatVersion: document.formatVersion || '',
    graphId, dataSheetId, tableId: dataSheet.table?.uid || '',
    graphDatasetIds: graphSheet.inputDataSets || [], sourceDatasetIds: dataSheet.table?.dataSets || [],
    sourceHashes, files: nonDirectories.sort(), graphBinaryHash: hash(binary),
    axisRanges: decoded, axisScales: scales,
    fields: { x: numericFieldSamples(outer, 'x'), y: numericFieldSamples(outer, 'y') },
    records: outer.records.map(record => ({ type: record.type, size: record.size,
      bytes: binary.subarray(record.start, record.start + record.size) }))
  };
}

function summarizeChanges(baseline, candidate) {
  assert.equal(candidate.graphId, baseline.graphId, 'Graph UID changed between controlled fixtures');
  assert.equal(candidate.dataSheetId, baseline.dataSheetId, 'Data-sheet UID changed between controlled fixtures');
  assert.equal(candidate.tableId, baseline.tableId, 'Source table UID changed between controlled fixtures');
  assert.equal(candidate.prismVersion, baseline.prismVersion, 'Prism authoring version changed between fixtures');
  assert.equal(candidate.prismPlatform, baseline.prismPlatform, 'Prism platform changed between fixtures');
  assert.equal(candidate.formatVersion, baseline.formatVersion, 'Prism project profile changed between fixtures');
  assert.deepEqual(candidate.graphDatasetIds, baseline.graphDatasetIds, 'Graph dataset identities changed');
  assert.deepEqual(candidate.sourceDatasetIds, baseline.sourceDatasetIds, 'Source dataset identities changed');
  assert.deepEqual(candidate.sourceHashes, baseline.sourceHashes, 'Raw source data changed between fixtures');
  assert.deepEqual(candidate.axisRanges.x, baseline.axisRanges.x, 'X axis changed in a Y-axis-only experiment');
  assert.deepEqual(candidate.axisRanges.secondaryY, baseline.axisRanges.secondaryY,
    'Secondary Y axis changed in a primary-Y experiment');
  assert.deepEqual(candidate.axisScales, baseline.axisScales, 'Axis scale type changed between fixtures');

  const modifiedFields = contractFields.flatMap(field => {
    const from = baseline.fields.y[field];
    const to = candidate.fields.y[field];
    return from.value === to.value ? [] : [{ field, from: from.value, to: to.value,
      fromOffset: from.offset, toOffset: to.offset, ...(from.mirrorOffset == null
        ? {} : { fromMirrorOffset: from.mirrorOffset, toMirrorOffset: to.mirrorOffset }) }];
  });
  const changedRecords = [];
  const matchedRecords = Math.min(baseline.records.length, candidate.records.length);
  for (let index = 0; index < matchedRecords; index += 1) {
    const left = baseline.records[index];
    const right = candidate.records[index];
    if (left.type !== right.type || left.size !== right.size) {
      changedRecords.push({ index, fromType: left.type, toType: right.type,
        fromSize: left.size, toSize: right.size, changedByteCount: null });
      continue;
    }
    let changes = 0;
    for (let i = 0; i < left.size; i += 1) if (left.bytes[i] !== right.bytes[i]) changes += 1;
    if (changes) changedRecords.push({ index, type: left.type, size: left.size, changedByteCount: changes });
  }
  const baseFiles = new Set(baseline.files);
  const candidateFiles = new Set(candidate.files);
  return {
    fieldChanges: modifiedFields,
    recordComparison: {
      baselineCount: baseline.records.length,
      candidateCount: candidate.records.length,
      changedRecords
    },
    additionalArchiveMembers: candidate.files.filter(name => !baseFiles.has(name)),
    removedArchiveMembers: baseline.files.filter(name => !candidateFiles.has(name))
  };
}

function manifestCheck(projects, manifest) {
  assert.equal(manifest.schemaVersion, 1, 'Unrecognized controlled axis manifest schema');
  assert.ok(Array.isArray(manifest.cases) && manifest.cases.length > 1, 'Axis manifest needs multiple cases');
  assert.equal(new Set(manifest.cases.map(item => item.filename)).size, manifest.cases.length,
    'Duplicate manifest fixture filename');
  for (let index = 0; index < projects.length; index += 1) {
    const actual = projects[index];
    const expected = manifest.cases[index];
    assert.equal(actual.filename, expected.filename);
    assert.equal(actual.sha256, expected.sha256, `${actual.filename}: source hash changed`);
    assert.deepEqual(actual.axisRanges.primaryY, expected.primaryY,
      `${actual.filename}: Y-axis decode differs from native evidence`);
    assert.equal(actual.prismVersion, manifest.prismVersion);
    assert.equal(actual.formatVersion, manifest.formatVersion);
  }
}

async function analyze(inputDirectory, manifest) {
  const projects = [];
  for (const item of manifest.cases) {
    const bytes = await fs.readFile(path.join(inputDirectory, item.filename));
    projects.push(await readProject(bytes, item.filename));
  }
  manifestCheck(projects, manifest);
  const baseline = projects[0];
  return {
    schemaVersion: 1, evidenceStage: 'E1-native-decode; import-adapters-verified-without-live-owner',
    limits: ['No live owner/renderer or .graph reopen was exercised', 'No native Prism open/reopen executed', 'Non-axis PCFF changes are recorded, not attributed to the Y axis'],
    prismVersion: baseline.prismVersion, prismPlatform: baseline.prismPlatform,
    formatVersion: baseline.formatVersion,
    projectIdentity: { graphId: baseline.graphId, dataSheetId: baseline.dataSheetId,
      tableId: baseline.tableId, graphDatasetIds: baseline.graphDatasetIds },
    cases: projects.map(project => ({ filename: project.filename, sha256: project.sha256,
      graphBinaryHash: project.graphBinaryHash, yRange: project.axisRanges.primaryY,
      xRange: project.axisRanges.x, flags: {
        summaryMode: project.fields.y.mode.value,
        settingsMode: project.fields.y.settingsMode.value,
        settingsFlags: project.fields.y.settingsFlags.value
      }, ...summarizeChanges(baseline, project) }))
  };
}

function argument(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? '' : process.argv[index + 1] || '';
}

async function main() {
  const input = argument('--input');
  if (!input) throw new Error('Usage: node scripts/analyze-prism-axis-fixtures.cjs --input <fixture-directory> [--output <report.json>]');
  const manifestPath = argument('--manifest') || path.join(__dirname, '..',
    'refactors-todo/Graphitix_Prism_Refactor_Handoff/research/axis-20261111-native-manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const report = await analyze(path.resolve(input), manifest);
  const output = argument('--output');
  if (output) {
    await fs.mkdir(path.dirname(path.resolve(output)), { recursive: true });
    await fs.writeFile(path.resolve(output), JSON.stringify(report, null, 2) + '\n');
  }
  for (const sample of report.cases) {
    console.log(`${sample.filename}: ${sample.yRange.manual ? 'manual' : 'automatic'} `
      + `Y ${sample.yRange.min}..${sample.yRange.max}, step ${sample.yRange.majorTickInterval}, `
      + `origin ${sample.yRange.tickStart}; ${sample.fieldChanges.length} native field changes, `
      + `${sample.recordComparison.changedRecords.length} changed PCFF records`);
  }
  console.log('PASS: Prism source identities, original data, independent axis fields and manifest match.');
}

module.exports = { analyze, readProject, summarizeChanges, manifestCheck, numericFieldSamples };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
