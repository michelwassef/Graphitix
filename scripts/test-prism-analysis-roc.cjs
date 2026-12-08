'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Blob } = require('node:buffer');

const nativePath = process.argv[2];
const requestedAnalysisId = process.argv[3]?.startsWith('--') ? '' : (process.argv[3] || '');
const graphIndex = process.argv.indexOf('--graph');
const requestedGraphId = graphIndex >= 0 ? process.argv[graphIndex + 1] || '' : '';
const receiptIndex = process.argv.indexOf('--receipt');
const receiptPath = receiptIndex >= 0 ? process.argv[receiptIndex + 1] || '' : '';
assert.ok(nativePath && fs.existsSync(nativePath), 'First argument: a .prism file');

global.window = global;
global.Components = {};
global.Shared = {};
try {
  Object.defineProperty(global, 'navigator', { value: { userAgent: 'node' }, configurable: true });
} catch (_error) {}
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(
      result => this.onload({ target: { result } }),
      error => this.onerror(error)
    );
  }
};

require('../js/shared/componentLifecycle.js');
require('../js/shared/resampling.js');
require('../js/shared/numericMoments.js');
require('../js/shared/cartesianAxisPresentation.js');
require('../js/shared/prismBinary.js');
require('../js/shared/tableImport.js');
require('../js/components/roc.js');
const analyses = require('../js/shared/prismAnalyses.js');
console.debug = () => {};

function numeric(value) {
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function compare(name, nativeValue, graphitixValue, tolerance, fields) {
  const left = numeric(nativeValue);
  const right = numeric(graphitixValue);
  assert.notEqual(left, null, `${name}: native value is missing`);
  assert.notEqual(right, null, `${name}: Graphitix value is missing`);
  const delta = Math.abs(left - right);
  assert.ok(delta <= tolerance, `${name}: delta ${delta} exceeds tolerance`);
  fields.push({ name, native: left, graphitix: right, delta });
}

async function main() {
  const nativeBytes = fs.readFileSync(nativePath);
  const zip = await global.JSZip.loadAsync(nativeBytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith('data/sheets/') || !name.endsWith('/sheet.json')) continue;
    sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const readText = async name => zip.file(name)
    ? zip.file(name).async('string') : null;
  const definitions = await analyses.discover({ document, sourceSheets, readJson, readText });
  const candidates = definitions.filter(definition =>
    definition.analysisClass === 'ROC_CURVE'
    && definition.settings?.test === 'roc'
  );
  const definition = requestedAnalysisId
    ? candidates.find(item => item.id === requestedAnalysisId)
    : candidates[0];
  assert.ok(definition, 'No stored-result ROC definition found');

  const errors = [];
  let importedRows = null;
  const imported = await global.Shared.tableImport.openFile({
    files: [Object.assign(new Blob([fs.readFileSync(nativePath)]), {
      name: path.basename(nativePath)
    })],
    dataset: {}
  }, {
    prismTableId: definition.sourceSheetIds[0],
    ...(requestedGraphId ? { prismGraphId: requestedGraphId } : {}),
    inspectPrismOnly: false,
    suppressPrismBatch: true,
    onRows: rows => {
      importedRows = rows;
      return { rows: rows.length, cols: rows[0]?.length || 0 };
    },
    onError: (error, message) => errors.push(error?.message || message)
  });
  assert.deepEqual(errors, []);
  assert.ok(imported && Array.isArray(importedRows));
  assert.ok(imported.prismAnalyses?.some(item => item.id === definition.id));

  const controlScores = [];
  const patientScores = [];
  if(requestedGraphId){
    assert.equal(imported.prismMeta?.graphTypeSource, 'verified-native-roc-recomputed');
    assert.equal(imported.prismMeta?.component, 'roc');
    assert.equal(imported.prismSourceBinding?.graphId, requestedGraphId);
    assert.deepEqual(imported.prismMeta.nativeAnalysisUids, [definition.id]);
    const classes = imported.prismMeta.classLabels;
    assert.equal(classes.length, 2);
    for(const row of importedRows.slice(1)){
      const score = numeric(row[1]);
      if(score === null) continue;
      assert.ok(classes.includes(row[0]), 'Unknown imported outcome class');
      (row[0] === classes[0] ? controlScores : patientScores).push(score);
    }
  }else{
    for (const row of importedRows.slice(1)) {
      const control = numeric(row[0]);
      const patient = numeric(row[1]);
      if (control !== null) controlScores.push(control);
      if (patient !== null) patientScores.push(patient);
    }
  }
  assert.ok(controlScores.length > 0 && patientScores.length > 0);
  const labels = [
    ...Array(controlScores.length).fill(0),
    ...Array(patientScores.length).fill(1)
  ];
  const scores = [...controlScores, ...patientScores];
  const hooks = global.Components.roc.__testHooks;
  const pairs = hooks.buildCanonicalAnalysisPairs(labels, scores, {
    positiveClass: 1,
    scoreDirection: 'higher'
  });
  const curve = hooks.buildRankedCurve(pairs, 'roc');
  const settings = definition.settings;
  const profile = hooks.resolveImportedIntervalSettings([analyses.createNativeAnalysisBridge(definition)], definition.id);
  assert.equal(profile.rateCiMethod, settings.confidenceMethod.toLowerCase().replaceAll('_', '-'));
  assert.deepEqual(hooks.createDurableState({ intervalSettings: profile }).intervalSettings, profile);
  const inference = hooks.computeSingleAucInference(pairs, 1 - profile.confidenceLevel,
    settings.aucHypothesisMethod, {
      aucCiMethod: profile.aucCiMethod, aucVarianceMethod: profile.aucVarianceMethod
    });
  // Oracle values are loaded ONLY here, by this standalone certification
  // script. They never enter Prism discovery or Graphitix's analysis state.
  const oracle = await readJson(`analyses/${definition.id}/results.json`);
  assert.ok(oracle?.content, 'Expected offline Prism result reference');
  assert.ok(!Object.hasOwn(definition.nativeDescriptor, 'results'));
  const viewCsvs = await Promise.all((definition.nativeDescriptor.resultViews || []).map(async view => {
    const tableId = view.sheet?.table?.uid;
    return tableId ? readText(`data/tables/${tableId}/data.csv`) : null;
  }));
  const resultRows = Math.max(0, ...viewCsvs.filter(Boolean).map(csv => csv.trim().split(/\r?\n/).length));
  const nativeAuc = oracle.content.aucTest;
  const nativeSummary = oracle.content.dataSummary;
  const nativeAlpha = Number.isFinite(Number(nativeAuc.ci?.level))
    ? 1 - (Number(nativeAuc.ci.level) / 100) : 0.05;
  assert.ok(Math.abs(nativeAlpha - (1 - profile.confidenceLevel)) < 1e-12);
  const fields = [];
  compare('AUC', nativeAuc.area, curve.metric, 1e-12, fields);
  compare('AUC standard error', nativeAuc.se, inference.se, 1e-12, fields);
  compare('control count', nativeSummary.controlCount, curve.negatives, 0, fields);
  compare('patient count', nativeSummary.patientCount, curve.positives, 0, fields);
  compare('AUC CI low', nativeAuc.ci?.lower, inference.ciLow, 1e-12, fields);
  compare('AUC CI high', nativeAuc.ci?.upper, inference.ciHigh, 1e-12, fields);
  compare('p value', nativeAuc.pValue?.value, inference.pValue, 2e-16, fields);

  if(settings.confidenceMethod === 'WILSON_BROWN'){
    const rows = hooks.buildThresholdMetricsTable(pairs, nativeAlpha, profile.rateCiMethod);
    // Prism labels a partition by its midpoint; Graphitix uses the included
    // observed score. Compare the actual counts, not unequal cutoff labels.
    for(const row of rows){
      const native = oracle.content.sensitivitySpecificity.find(item =>
        Math.abs(item.sensitivity.value / 100 - row.sensitivity) < 1e-12 &&
        Math.abs(item.specificity.value / 100 - row.specificity) < 1e-12);
      assert.ok(native, `Missing native partition for ${row.threshold}`);
      assert.equal(row.rateCiMethod, 'wilson-brown');
      for(const field of ['sensitivity', 'specificity']){
        compare(`${row.threshold}: ${field} lower`, native[field].ci.lower / 100, row[`${field}Ci`].low, 1e-9, fields);
        compare(`${row.threshold}: ${field} upper`, native[field].ci.upper / 100, row[`${field}Ci`].high, 1e-9, fields);
      }
    }
  }

  const bridge = analyses.createNativeAnalysisBridge(definition);
  assert.equal(bridge.analysisClass, 'ROC_CURVE');
  assert.ok(!Object.hasOwn(bridge, 'resultViewDataCount'));

  const maxDelta = Math.max(...fields.map(field => field.delta));
  const receipt = {
    schemaVersion: 1,
    runner: 'scripts/test-prism-analysis-roc.cjs',
    sourceFile: path.resolve(nativePath),
    sourceHash: crypto.createHash('sha256').update(nativeBytes).digest('hex'),
    transport: path.extname(nativePath).slice(1).toLowerCase(),
    nativeAnalysisId: definition.id,
    analysisClass: definition.analysisClass,
    graphitixEngine: 'roc',
    status: 'numerically-matched',
    sourcePoints: pairs.length,
    nativeResultRows: resultRows,
    fieldCount: fields.length,
    maxDelta,
    fields
  };
  if(receiptPath){
    fs.mkdirSync(path.dirname(path.resolve(receiptPath)), { recursive: true });
    fs.writeFileSync(path.resolve(receiptPath), `${JSON.stringify(receipt, null, 2)}\n`);
  }
  console.log(`PASS ROC ${definition.id}: ${pairs.length} source points, ${resultRows} native result rows, ${fields.length} fields, max delta ${maxDelta}`);
}

main().catch(error => {
  console.error(error.stack);
  process.exitCode = 1;
});
