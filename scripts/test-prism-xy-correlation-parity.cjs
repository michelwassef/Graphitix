'use strict';

// A real native XY correlation is independently compared with Prism's saved
// numerical oracle only in this offline test. Application code never reads it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

console.debug = () => {};
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.FileReader = class {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(buffer => this.onload({ target: { result: buffer } }),
      error => this.onerror(error));
  }
};
for(const mod of ['stats','prismBinary','prismSourceModel','prismAnalyses',
  'tableImport','regression','componentLifecycle']) require(`../js/shared/${mod}.js`);
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
require('../js/components/line.js');

const file = process.argv[2] || process.env.PRISM_XY_CORRELATION_SOURCE;
if(!file || !fs.existsSync(file)) {
  console.error('Usage: node scripts/test-prism-xy-correlation-parity.cjs <atlas/seeds/user-figure-pnas/baseline.prism>');
  process.exit(2);
}
const nearly = (actual, expected, tolerance, label) => {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected}, got ${actual}, tolerance ${tolerance}`);
};

(async () => {
  const bytes = fs.readFileSync(file);
  const sourceSha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const zip = await JSZip.loadAsync(bytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for(const name of Object.keys(zip.files)){
    if(name.startsWith('data/sheets/') && name.endsWith('/sheet.json')){
      sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
    }
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const defs = (await Shared.prismAnalyses.discover({ document, sourceSheets, readJson }))
    .filter(entry => entry.analysisClass === 'CORRELATION'
      && entry.nativeDescriptor?.sourceTable?.format === 'xy');
  assert.equal(defs.length, 1, 'Fixture must contain exactly one source-bound XY correlation');
  const def = defs[0];
  let rows = null;
  const errors = [];
  const imported = await Shared.tableImport.openFile({
    files: [Object.assign(new Blob([bytes]), { name: path.basename(file) })], dataset: {}
  }, { prismTableId: def.sourceSheetIds[0], suppressPrismBatch: true,
    onRows: matrix => { rows = matrix; return { count: matrix.length }; },
    onError: error => errors.push(String(error)) });
  assert.deepEqual(errors, []);
  assert.equal(rows.length, 28);
  const bridges = Shared.prismAnalyses.createNativeAnalysisBridges(imported.prismAnalyses, {
    analysisClasses: ['CORRELATION'], sourceSheetId: imported.prismTableId,
    sourceDatasetIds: imported.prismSourceBinding.viewDatasetIds
  });
  assert.equal(bridges.length, 1);
  const args = { component: 'scatter', rows,
    sourceBinding: imported.prismSourceBinding, exclusions: imported.prismExclusions };
  const planner = Shared.prismAnalyses.planNativeXYCorrelation;
  const plan = planner(bridges, args);
  assert.ok(plan && plan.method === 'spearman' && plan.pValueCalibration === 'asymptotic-t');
  assert.equal(plan.confidenceLevel, 95);
  assert.equal(plan.observationCount, 27);
  assert.equal(plan.sourceXDatasetId, imported.prismSourceBinding.xDatasetId);
  assert.equal(plan.sourceDatasetId, def.datasetIds[0]);
  const points = rows.slice(1).map(row => ({ x: Number(row[1]), y: Number(row[2]) }));
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const shared = Shared.stats.spearmanPermutationTest(xs, ys,
    { inference: plan.pValueCalibration });
  const sync = Components.scatter.__testHooks.computeScatterStats(points, plan.method,
    { associationSelection: plan.method, regressionMode: 'linear',
      fitSpec: { correlationInference: plan.pValueCalibration,
        confidenceLevel: plan.confidenceLevel } });
  const ci = Shared.stats.correlationConfidenceInterval(shared.rho, points.length,
    1 - plan.confidenceLevel / 100, plan.method);
  assert.equal(shared.method, 'two-sided t approximation');
  nearly(sync.r, shared.rho, 1e-12, 'Scatter and shared rho');
  nearly(sync.p, shared.pValue, 1e-12, 'Scatter and shared p');
  nearly(sync.correlationCI.low, ci.low, 1e-12, 'Scatter lower CI');
  nearly(sync.correlationCI.high, ci.high, 1e-12, 'Scatter upper CI');
  // Association-only must be an actual no-fit analysis in the shared engine,
  // not a linear fit whose curve happens to be hidden.
  for (const mode of ['none', 'linear']) {
    const calculated = Components.scatter.__testHooks.computeScatterStats(points, plan.method, {
      associationSelection: plan.method, regressionMode: mode,
      fitSpec: { confidenceLevel: 95, correlationInference: plan.pValueCalibration }
    });
    nearly(calculated.r, shared.rho, 1e-12, `${mode} correlation coefficient`);
    nearly(calculated.p, shared.pValue, 1e-12, `${mode} correlation p-value`);
    if(mode === 'none') {
      assert.equal(calculated.regression, null);
      assert.ok(Number.isNaN(calculated.r2), 'An association has no model R²');
      assert.ok(Number.isNaN(calculated.m) && Number.isNaN(calculated.b),
        'No fitted slope/intercept should leak into an association-only analysis');
      assert.deepEqual(calculated.derived, {});
    }else {
      assert.ok(calculated.regression, 'Ordinary linear fitting remains available');
    }
  }

  // The other XY component must use exactly the same method-specific
  // confidence interval. Its ordinary permutation p-value remains unchanged.
  const line = Components.line.__testHooks.computeLineCorrelationStats(
    'spearman', xs, ys, jStat, 0.05);
  nearly(line.ci.low, ci.low, 1e-12, 'Line Spearman CI lower');
  nearly(line.ci.high, ci.high, 1e-12, 'Line Spearman CI upper');
  assert.equal(line.pMethod, Shared.stats.spearmanPermutationTest(xs, ys).method);

  // The worker previously computed a t tail regardless of the selected
  // permutation policy and used Pearson variance for Spearman confidence.
  // This checks both policies against the shared engine, independent of DOM.
  const workerMessages = [];
  const workerContext = {
    Shared, jStat, postMessage: message => workerMessages.push(message)
  };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,
    '../js/workers/scatter.worker.js'), 'utf8'), {
    self: workerContext, console, Float64Array, Math, Number, Array, Object, Map, Set,
    String, JSON, parseFloat, isFinite, Infinity, NaN
  }, { filename: 'scatter.worker.js' });
  for(const inference of ['asymptotic-t', 'permutation']){
    const options = { fitSpec: { correlationInference: inference, confidenceLevel: 95 },
      points, method: 'spearman', regressionMode: 'linear', fitMethod: 'ols' };
    workerContext.onmessage({ data: { id: inference, action: 'scatter-stats', payload: options } });
    const response = workerMessages.pop();
    assert.equal(response?.ok, true, JSON.stringify(response));
    const expected = Shared.stats.spearmanPermutationTest(xs, ys, { inference });
    nearly(response.result.r, expected.rho, 1e-12, `${inference} worker rho`);
    nearly(response.result.p, expected.pValue, 1e-12, `${inference} worker p`);
    nearly(response.result.correlationCI.low, ci.low, 1e-12, `${inference} worker CI low`);
    nearly(response.result.correlationCI.high, ci.high, 1e-12, `${inference} worker CI high`);
    assert.equal(response.result.pMethod, expected.method);
    const noFitPayload = { ...options, regressionMode: 'none' };
    workerContext.onmessage({ data: { id: `${inference}-association`,
      action: 'scatter-stats', payload: noFitPayload } });
    const associationOnly = workerMessages.pop();
    assert.equal(associationOnly?.ok, true, JSON.stringify(associationOnly));
    assert.equal(associationOnly.result.regression, null);
    assert.ok(Number.isNaN(associationOnly.result.r2));
    assert.ok(Number.isNaN(associationOnly.result.m) && Number.isNaN(associationOnly.result.b));
    assert.equal(associationOnly.result.curveSamples.length, 0);
    nearly(associationOnly.result.r, expected.rho, 1e-12, `${inference} association-only worker rho`);
    nearly(associationOnly.result.p, expected.pValue, 1e-12, `${inference} association-only worker p`);
    nearly(associationOnly.result.correlationCI.low, ci.low, 1e-12, `${inference} association-only worker CI`);
  }

  // Native result blobs are reference-only, never used by the planner.
  const oracle = await readJson(`analyses/${def.id}/results.json`);
  const entry = Object.values(oracle.content.spearmanTestModel)[0];
  const original = Object.values(entry.value)[0].value;
  assert.equal(original.n, 27);
  nearly(shared.rho, original.r, 1e-12, 'native Spearman coefficient');
  nearly(shared.pValue, original.pValue.value, 1e-12, 'native two-sided p-value');
  nearly(ci.low, original.rCI.lower, 5e-9, 'native 95% CI low');
  nearly(ci.high, original.rCI.upper, 5e-9, 'native 95% CI high');
  assert.ok(!Object.hasOwn(bridges[0].nativeDescriptor, 'results'));

  const editBridge = patch => {
    const copy = Shared.prismAnalyses.parameterOnlyBridge(bridges[0]);
    patch(copy.nativeDescriptor);
    return copy;
  };
  // All confidence settings bind as owner controls; no cached Prism
  // interval may be used to supply a 90% or 99% result.
  for (const level of [90,99]) {
    const alternative = editBridge(descriptor => {
      descriptor.parameters.content.options.confidenceLevel = level;
    });
    const planned = planner([alternative], args);
    assert.equal(planned.confidenceLevel, level);
    const calculated = Components.scatter.__testHooks.computeScatterStats(points, planned.method,
      { associationSelection: planned.method, regressionMode: 'linear',
        fitSpec: { correlationInference: planned.pValueCalibration,
          confidenceLevel: 95, associationConfidenceLevel: level } });
    const interval = Shared.stats.correlationConfidenceInterval(shared.rho, points.length,
      1 - level / 100, 'spearman');
    nearly(calculated.correlationCI.low, interval.low, 1e-12, `${level}% lower`);
    nearly(calculated.correlationCI.high, interval.high, 1e-12, `${level}% upper`);
    assert.ok(calculated.regression, 'Independent correlation confidence must preserve OLS fitting');
    // Main-thread and worker engines must independently honor both levels.
    workerContext.onmessage({data:{id:`independent-${level}`,action:'scatter-stats',payload:{
      points, method:'spearman', regressionMode:'linear', fitMethod:'ols',
      fitSpec:{ correlationInference:planned.pValueCalibration,
        confidenceLevel:95, associationConfidenceLevel:level }
    }}});
    const workerIndependent = workerMessages.pop();
    assert.equal(workerIndependent?.ok,true,JSON.stringify(workerIndependent));
    nearly(workerIndependent.result.correlationCI.low,interval.low,1e-12,`${level}% worker lower`);
    nearly(workerIndependent.result.correlationCI.high,interval.high,1e-12,`${level}% worker upper`);
    assert.ok(workerIndependent.result.regression, 'Worker must retain the ordinary fitted model');
  }
  const pearsonBridge = editBridge(descriptor => {
    descriptor.parameters.content.experimentalDesign = 'PARAMETRIC';
  });
  const pearsonPlan = planner([pearsonBridge], args);
  assert.equal(pearsonPlan.method, 'pearson');
  const pearsonResult = Components.scatter.__testHooks.computeScatterStats(points, 'pearson',
    { associationSelection: 'pearson', regressionMode: 'linear', fitSpec: {confidenceLevel: 95} });
  nearly(pearsonResult.r, jStat.corrcoeff(xs, ys), 1e-12, 'Pearson XY r');
  assert.equal(planner([editBridge(descriptor => {
    descriptor.parameters.content.options.confidenceLevel = 91;
  })], args), null);
  assert.equal(planner([editBridge(descriptor => {
    descriptor.parameters.content.graph.heatMap = true;
  })], args), null);
  assert.equal(planner(bridges, { ...args, component: 'line' }), null);
  assert.equal(planner([editBridge(descriptor => {
    descriptor.sheet.inputSheets = ['wrong-sheet'];
  })], args), null);
  assert.equal(planner([editBridge(descriptor => {
    descriptor.sheet.inputDataSets = ['wrong-dataset'];
  })], args), null);
  assert.equal(planner([editBridge(descriptor => {
    descriptor.parameters.content.pairwiseDesign.controlID.col.uid = 'wrong-X';
  })], args), null);
  assert.equal(planner([editBridge(descriptor => {
    descriptor.parameters.content.pairwiseDesign.selectedPairID[1].col.uid = 'wrong-Y';
  })], args), null);
  assert.equal(planner([editBridge(descriptor => {
    descriptor.parameters.content.options.pValueTailType = 'P_VALUE_ONE_TAILED';
  })], args), null);
  const completeRowPolicy = planner([editBridge(descriptor => {
    descriptor.parameters.content.options.excludeIncompleteRows = true;
  })], args);
  assert.equal(plan.missingnessPolicy, 'pairwise');
  assert.equal(completeRowPolicy?.missingnessPolicy, 'complete-row');
  assert.equal(completeRowPolicy.observationCount, plan.observationCount);
  // One Y dataset means these policies select identical original pairs.
  const incompleteRows = rows.map(row => row.slice());
  incompleteRows[2][2] = '';
  const pairwiseIncomplete = planner(bridges, { ...args, rows: incompleteRows });
  const completeIncomplete = planner([editBridge(descriptor => {
    descriptor.parameters.content.options.excludeIncompleteRows = true;
  })], { ...args, rows: incompleteRows });
  assert.equal(pairwiseIncomplete?.observationCount, 26);
  assert.equal(completeIncomplete?.observationCount, 26);
  assert.equal(planner([editBridge(descriptor => {
    descriptor.parameters.content.options.excludeIncompleteRows = 'false';
  })], args), null);
  assert.equal(planner(bridges, { ...args, exclusions: { cells: [{ row: 1, col: 2 }] } }), null);
  const rowsWithMalformedX = rows.map(row => row.slice());
  rowsWithMalformedX[1][1] = 'broken';
  assert.equal(planner(bridges, { ...args, rows: rowsWithMalformedX }), null);
  const forged = Shared.prismAnalyses.parameterOnlyBridge({
    ...bridges[0], status: 'executable', results: { r: -0.99 }, settings: { method:'pearson' }
  });
  assert.ok(forged && !Object.hasOwn(forged, 'results'));
  assert.deepEqual(planner([forged], args), plan);

  console.log('PASS native XY correlation source+pair UUID binding, unsupported options, forged-result rejection');
  console.log('PASS native Spearman n/r/p/95% CI, shared/worker no-fit inference and unchanged linear regression');
  console.log('SOURCE_SHA256=' + sourceSha256);
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
