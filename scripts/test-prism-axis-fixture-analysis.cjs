'use strict';

// Dependency-free regression: synthetic mutations test the evidence tool;
// --input additionally verifies genuine user-supplied Prism fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Blob } = require('node:buffer');
const JSZip = require('../libs/jszip.min.js');

global.window = global;
global.JSZip = JSZip;
global.pako = require('../libs/pako.min.js');
global.Shared = {};
global.alert = () => {};
global.FileReader = class FileReader {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(result => this.onload({ target: { result } }),
      error => this.onerror(error));
  }
};
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
global.Components = {};
global.Main = {};
require('../js/components/scatter.js');
const evidence = require('./analyze-prism-axis-fixtures.cjs');

async function importProject(bytes, filename) {
  const errors = [];
  const file = Object.assign(new Blob([bytes]), { name: filename });
  const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    suppressPrismBatch: true, renameTab: false,
    onRows: rows => ({ importedRows: rows }),
    onError: (error, message) => errors.push(message || error?.message)
  });
  assert.deepEqual(errors, [], `${filename}: import failed`);
  assert.ok(result?.prismStyle, `${filename}: source view was not associated`);
  return result;
}

async function syntheticRegression() {
  const root = path.join(__dirname, '..', '__tests__/fixtures/prism-binary/v10/prism-linked.prism');
  const source = await fs.readFile(root);
  const auto = await evidence.readProject(source, 'synthetic-auto.prism');
  const sourceZip = await JSZip.loadAsync(source);
  const graphPath = `graphs/${auto.graphId}/data.bin`;
  const graphBytes = await sourceZip.file(graphPath).async('uint8array');
  const { after } = global.Shared.prismCodec.patchAxisNumericFields(graphBytes, [
    { path: '/payload/config/yMin', baseline: null, value: 1 },
    { path: '/payload/config/yMax', baseline: null, value: 21 },
    { path: '/payload/config/axis/tickInterval/y', baseline: 2, value: 5 },
    { path: '/payload/config/axis/tickStart/y', baseline: 0, value: 5 }
  ], { component: 'scatter' });
  sourceZip.file(graphPath, after);
  const edited = await sourceZip.generateAsync({ type: 'nodebuffer' });
  const manual = await evidence.readProject(edited, 'synthetic-manual.prism');
  const comparison = evidence.summarizeChanges(auto, manual);
  assert.deepEqual(manual.axisRanges.primaryY, {
    manual: true, min: 1, max: 21, majorTickInterval: 5, tickStart: 5
  });
  assert.deepEqual(comparison.fieldChanges.map(entry => entry.field), [
    'mode', 'min', 'max', 'interval', 'tickStart', 'settingsMode', 'settingsFlags'
  ]);
  assert.equal(comparison.additionalArchiveMembers.length, 0);
  assert.equal(comparison.removedArchiveMembers.length, 0);

  const dataMember = Object.keys(auto.sourceHashes).find(name => name.endsWith('/data.csv'));
  const broken = await JSZip.loadAsync(edited);
  broken.file(dataMember, 'changed source data');
  const badData = await evidence.readProject(await broken.generateAsync({ type: 'nodebuffer' }), 'tampered.prism');
  assert.throws(() => evidence.summarizeChanges(auto, badData), /Raw source data changed/);
  const badIdentity = { ...manual, graphDatasetIds: ['wrong-dataset-id'] };
  assert.throws(() => evidence.summarizeChanges(auto, badIdentity), /Graph dataset identities changed/);
  const metadataOnly = await JSZip.loadAsync(source);
  const document = JSON.parse(await metadataOnly.file('document.json').async('string'));
  document.modificationDate = '2099-01-01T00:00:00Z';
  metadataOnly.file('document.json', JSON.stringify(document));
  const restored = await evidence.readProject(await metadataOnly.generateAsync({ type: 'nodebuffer' }), 'metadata-only.prism');
  assert.deepEqual(evidence.summarizeChanges(auto, restored).fieldChanges, [],
    'Non-axis archive changes must not appear as axis-field changes');
  console.log('PASS synthetic axis extraction, edit discrimination, source integrity, and metadata-only invariance');
}

async function nativeRegression(inputDirectory) {
  const manifest = JSON.parse(await fs.readFile(path.join(__dirname, '..',
    'refactors-todo/Graphitix_Prism_Refactor_Handoff/research/axis-20261111-native-manifest.json'), 'utf8'));
  const report = await evidence.analyze(inputDirectory, manifest);
  assert.equal(report.cases.length, 4);
  assert.deepEqual(report.cases.map(item => item.flags), [
    { summaryMode: 0, settingsMode: 0, settingsFlags: 0 },
    { summaryMode: 12, settingsMode: 12, settingsFlags: 1 },
    { summaryMode: 12, settingsMode: 12, settingsFlags: 1 },
    { summaryMode: 0, settingsMode: 0, settingsFlags: 0 }
  ]);
  assert.ok(report.cases[1].additionalArchiveMembers.some(item => item.includes('floating_notes/')),
    'The unrelated floating note in B must be explicitly reported');
  assert.deepEqual(report.cases[3].fieldChanges, [],
    'The restored-auto fixture must be axis-semantically equivalent to A');
  const sourceArchive = await JSZip.loadAsync(await fs.readFile(path.join(inputDirectory, manifest.cases[0].filename)));
  const graphPath = `graphs/${report.projectIdentity.graphId}/data.bin`;
  const sourceGraph = await sourceArchive.file(graphPath).async('uint8array');
  for (const target of manifest.cases.filter(item => item.primaryY.manual)) {
    const { after, ranges } = global.Shared.prismCodec.patchAxisNumericFields(sourceGraph, [
      { path: '/payload/config/yMin', baseline: null, value: target.primaryY.min },
      { path: '/payload/config/yMax', baseline: null, value: target.primaryY.max },
      { path: '/payload/config/axis/tickInterval/y', baseline: 5, value: target.primaryY.majorTickInterval },
      { path: '/payload/config/axis/tickStart/y', baseline: 0, value: target.primaryY.tickStart }
    ], { component: 'scatter' });
    const decoded = global.Shared.prismBinary.parseOuter(after);
    assert.deepEqual(global.Shared.prismBinary.extractAxisRanges(decoded).primaryY, target.primaryY,
      `${target.filename}: candidate fails semantic readback`);
    const allowed = new Set(ranges.flatMap(range => Array.from({ length: range.length },
      (_unused, index) => range.offset + index)));
    for (let byte = 0; byte < sourceGraph.length; byte += 1) {
      if (sourceGraph[byte] !== after[byte]) {
        assert.ok(allowed.has(byte), `${target.filename}: candidate wrote outside located fields`);
      }
    }
    const flags = global.Shared.prismBinary.locateAxisNumericFields(decoded).y.range.settingsFlags.value;
    assert.equal(flags, 9, 'Existing writer flag profile unexpectedly changed');
    assert.notEqual(flags, report.cases.find(item => item.filename === target.filename).flags.settingsFlags,
      'Native Prism stores a different flag combination; E5 must verify candidate behavior');
  }
  console.log('PASS A-to-B/C existing codec candidate: semantic readback and bounded byte writes (not E5)');
  for (const item of manifest.cases) {
    const imported = await importProject(await fs.readFile(path.join(inputDirectory, item.filename)), item.filename);
    const projected = global.Shared.tableImport.resolvePrismAxisStyle(imported.prismStyle);
    assert.equal(imported.prismMeta.component, 'scatter', `${item.filename}: incorrect component association`);
    assert.deepEqual(imported.prismStyle.axisRanges.primaryY, item.primaryY);
    assert.deepEqual(projected.ranges.y || null, item.primaryY.manual ? {
      min: item.primaryY.min, max: item.primaryY.max,
      tickInterval: item.primaryY.majorTickInterval, tickStart: item.primaryY.tickStart
    } : null);
    assert.deepEqual(projected.autoRanges.y || null, item.primaryY.manual ? null : {
      min: item.primaryY.min, max: item.primaryY.max,
      tickInterval: item.primaryY.majorTickInterval, tickStart: item.primaryY.tickStart
    });
    assert.deepEqual(imported.prismStyle.axisRanges.x,
      { manual: false, min: 0, max: 15, majorTickInterval: 5, tickStart: 0 });
    const adapter = global.Components.scatter.__testHooks.resolveImportedAxisSettings(null, imported.prismStyle);
    assert.equal(adapter.y.manualMin, item.primaryY.manual ? item.primaryY.min : null);
    assert.equal(adapter.y.manualMax, item.primaryY.manual ? item.primaryY.max : null);
    assert.deepEqual(adapter.y.autoRangeHint, item.primaryY.manual ? null : {
      min: item.primaryY.min, max: item.primaryY.max,
      tickInterval: item.primaryY.majorTickInterval, tickStart: item.primaryY.tickStart
    });
    assert.equal(adapter.y.tickStart, item.primaryY.tickStart);
    assert.equal(adapter.y.logEnabled, false);
  }
  console.log('PASS four original native Prism fixtures: field semantics, archive identity and importer/component axis adapters');
}

(async () => {
  await syntheticRegression();
  const index = process.argv.indexOf('--input');
  if (index !== -1) {
    const input = process.argv[index + 1];
    assert.ok(input, '--input requires the directory containing four genuine Prism files');
    await nativeRegression(path.resolve(input));
  } else {
    console.log('Native fixture tests not run (pass --input <directory> to enable them).');
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
