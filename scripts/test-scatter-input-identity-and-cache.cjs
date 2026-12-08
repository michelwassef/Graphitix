'use strict';
const assert = require('node:assert/strict');

global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/componentLifecycle.js');
require('../js/shared/chartStyle.js');
require('../js/shared/regression.js');
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
const h = Components.scatter.__testHooks;

const row = (datasetIndex, label, x, y, sourceRow, sourceColumn) => ({
  seriesId: `group:${datasetIndex}`, datasetIndex, plotObjectId: String(datasetIndex),
  nativeDatasetId: `dataset-${datasetIndex}`, label, series: label, x, y,
  pointName: `point-${sourceRow}`, sourceRow, sourceColumn,
  replicateIndex: 1, xReplicates: [x]
});
const dataset = (datasetIndex, ys) => ys.map((y, i) =>
  row(datasetIndex, 'Control', i + 1, y, i + 1, datasetIndex + 2));
const obs = [...dataset(0, [3, 5, 7, 9]), ...dataset(1, [8, 7, 6, 5])];
const context = (statisticalObservations, displayPoints = [], tabId = 'workspace-A', extra = {}) =>
  h.buildStatsContextPayload({
    statisticalObservations, points: displayPoints, tabId,
    groupedScatterActive: true, domain: { minX: 1, maxX: 4 }, ...extra
  });

const ctx = context(obs);
assert.equal(ctx.points.length, 8, 'all eight source observations must be retained');
assert.equal(ctx.groupedSeries.length, 2, 'duplicate labels must never merge datasets');
assert.deepEqual(ctx.groupedSeries.map(g => g.id), ['group:0', 'group:1']);
assert.deepEqual(ctx.groupedSeries.map(g => g.label), ['Control', 'Control']);
assert.deepEqual(ctx.groupedSeries.map(g => g.plotObjectId), ['0','1']);
assert.deepEqual(ctx.groupedSeries.map(g => g.nativeDatasetId), ['dataset-0', 'dataset-1']);
assert.deepEqual(ctx.groupedSeries.map(g => g.points.length), [4, 4]);
assert.deepEqual(ctx.groupedSeries.map(g => g.points[0].sourceColumn), [2, 3]);

const log = console.debug;
console.debug = () => {};
try {
  const fits = ctx.groupedSeries.map(g => h.computeScatterStats(g.points, 'pearson', {
    regressionMode: 'linear', fitMethod: 'ols', fitSpec: {}
  }).regression);
  assert.ok(fits.every(Boolean));
  // Independent analytical reference: y = 1 + 2*x and y = 9 - x.
  const coeff = fits.map(fit => fit.coefficients);
  assert.ok(Math.abs(coeff[0][0] - 1) < 1e-10);
  assert.ok(Math.abs(coeff[0][1] - 2) < 1e-10);
  assert.ok(Math.abs(coeff[1][0] - 9) < 1e-10);
  assert.ok(Math.abs(coeff[1][1] + 1) < 1e-10);
} finally {
  console.debug = log;
}

const comparison = h.buildGroupedComparisonReport(ctx.groupedSeries);
assert.equal(comparison.pairwiseRows.length, 1);
assert.equal(comparison.pairwiseRows[0].pair,
  'Control (dataset 1) vs Control (dataset 2)',
  'pairwise statistical reports must disambiguate duplicate titles');
const previousDebug = console.debug;
console.debug = () => {};
try {
  const globalGroups = ctx.groupedSeries.map(g => ({
    ...g,
    stats: { regression: h.fitScatterRegressionModel(g.points, { mode:'linear', method:'ols', fitSpec:{} }) }
  }));
  const globalModel = h.buildGroupedGlobalFitAnalysis(globalGroups, {
    regressionModeValue:'linear', fitMethodValue:'ols', fitSpec:{}
  });
  assert.ok(globalModel?.activeSeriesStats?.length === 2);
  assert.deepEqual(globalModel.activeSeriesStats.map(s => s.id), ['group:0','group:1']);
  assert.deepEqual(globalModel.activeSeriesStats.map(s => s.plotObjectId), ['0','1']);
} finally {
  console.debug = previousDebug;
}

// Same source observations, distinct presentations and active tabs: data
// signature is portable, while the runtime cache is tab-scoped separately.
const meanMarkers = [
  { ...row(0, 'Control', 1, 4, 1, 2), replicates: [3, 5] },
  { ...row(1, 'Control', 1, 7.5, 1, 3), replicates: [8, 7] }
];
const asPoints = context(obs, meanMarkers, 'workspace-A');
const asIndividuals = context(obs, obs.map(p => ({ ...p, isGroupedReplicatePoint: true })), 'workspace-B');
assert.deepEqual(asPoints.points, asIndividuals.points);
assert.equal(h.buildStatsSignature(asPoints), h.buildStatsSignature(asIndividuals),
  'display mode and workspace ID must not change analysis-input signature');

// Known equal-moment LOWESS counterexample, including same n, sums and cross-moments.
const x = [1, 2, 3, 4, 5];
const first = x.map((v,i)=>({x:v,y:[1,2,3,5,4][i]}));
const second = x.map((v,i)=>({x:v,y:[1,2,4,3,5][i]}));
const scalar = points => h.buildStatsContextPayload({points,groupedScatterActive:false,tabId:'workspace-A'});
assert.notEqual(h.buildStatsSignature(scalar(first)), h.buildStatsSignature(scalar(second)),
  'different observations with equal aggregate moments must invalidate fitted curves');
const reordered = scalar(first.slice().reverse());
assert.notEqual(h.buildStatsSignature(scalar(first)), h.buildStatsSignature(reordered),
  'order-sensitive regression diagnostics must not reuse a previous residual sequence');
const sameXyDifferentIdentity = obs.map(p => ({...p, seriesId: `group:${1 - p.datasetIndex}`, datasetIndex: 1 - p.datasetIndex}));
assert.notEqual(h.buildStatsSignature(ctx), h.buildStatsSignature(context(sameXyDifferentIdentity)),
  'source identity is part of the exact input contract');
// Missing or empty source cells must not become synthetic zeros.
const withMissing = context([
  ...obs, { ...row(2, 'Control', null, 10, 9, 7) },
  { ...row(2, 'Control', 3, null, 10, 7) },
  { ...row(2, 'Control', '', 11, 11, 7) }
]);
assert.equal(withMissing.points.length, obs.length);
assert.equal(withMissing.groupedSeries.length, 2);

assert.notEqual(h.buildStatsSignature(ctx, {controlSignature:'linear'}),
  h.buildStatsSignature(ctx, {controlSignature:'lowess'}),
  'analysis option changes invalidate the signature');
assert.equal(h.hasDrawableRegression({groupedSeriesStats:[{stats:{regression:null}}]}),false);
assert.equal(h.hasDrawableRegression({groupedSeriesStats:[{stats:{regression:null}}, {stats:{regression:{mode:'linear'}}}]}),true);
assert.equal(h.hasDrawableRegression({regression:{mode:'linear'}}),true);

const shifted = context(obs, [], 'workspace-A', { logX:true, logY:true, logPlusOneX:true, logPlusOneY:true });
assert.equal(shifted.points[0].x,1);
assert.equal(shifted.points[0].y,3);
assert.deepEqual(shifted.points[0].xReplicates,[1], 'raw X source metadata is unchanged');
assert.equal(h.buildStatsSignature(shifted),h.buildStatsSignature(ctx), 'log+1 changes display only, not analysis input or signature');

console.log('PASS: duplicate-label dataset isolation, independent OLS oracle, presentation and tab parity, exact input signature, LOWESS collision repro, provenance and log transforms');
