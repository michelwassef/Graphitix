'use strict';
const assert = require('node:assert/strict');
const originalDebug = console.debug;
console.debug = () => {};
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/datasetPresentation.js');
require('../js/shared/componentLifecycle.js');
require('../js/shared/chartStyle.js');
require('../js/shared/regression.js');
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
const h = Components.scatter.__testHooks;

try {
  const make = (index, label, ys) => ys.map((y, sourceRow) => ({
    seriesId: `group:${index}`, datasetIndex: index, plotObjectId: `plot-${index}`,
    nativeDatasetId: `native-${index}`, series: label, label,
    pointName: label, x: sourceRow + 1, y, sourceRow, sourceColumn: index + 1
  }));
  const original = [...make(0,'Control', [2,5,7,9]), ...make(1,'Control',[8,7,5,2])];
  const create = (observations, domain, points = observations) => h.buildStatsContextPayload({
    groupedScatterActive: true, statisticalObservations: observations, points,
    tabId: 'tab-a', domain
  });
  const initial = create(original, { minX: 1, maxX: 4 });
  const zoomed = create(original, { minX: -10, maxX: 100 });
  assert.deepEqual(initial.domain, {minX: 1, maxX: 4});
  assert.deepEqual(zoomed.domain, initial.domain, 'fit domain must use observations, not plot limits');
  assert.deepEqual(zoomed.viewDomain, {minX:-10,maxX:100});
  assert.equal(h.buildStatsSignature(initial), h.buildStatsSignature(zoomed), 'view-only changes cannot invalidate a model');
  const renamed = original.map(pt => ({ ...pt, series: pt.datasetIndex ? 'Drug B' : 'Drug A',
    label: pt.datasetIndex ? 'Drug B' : 'Drug A', pointName:'new visual caption' }));
  const renamedContext = create(renamed, { minX:0, maxX:10 }, renamed.map(pt => ({ ...pt, y: 0 })));
  assert.equal(h.buildStatsSignature(renamedContext), h.buildStatsSignature(initial), 'caption and marker projection are not analysis inputs');
  const modified = renamed.map(pt => ({ ...pt, y: pt.datasetIndex === 0 && pt.sourceRow === 0 ? pt.y + 0.125 : pt.y }));
  assert.notEqual(h.buildStatsSignature(create(modified, {minX:1,maxX:4})), h.buildStatsSignature(initial), 'real observation changes must invalidate fit');
  assert.notEqual(h.buildStatsSignature(initial, {controlSignature:'new-fit-spec'}), h.buildStatsSignature(initial), 'analysis parameter changes must invalidate fit');
  assert.ok(h.isCurrentStatsSignature(h.buildStatsSignature(initial)));
  assert.equal(h.isCurrentStatsSignature('["scatter-stats-v2"]'), false, 'older snapshots require safe migration');
  const fit = initial.groupedSeries.map(g => ({
    ...g,
    stats: h.computeScatterStats(g.points, 'pearson', {
      regressionMode:'linear', fitMethod:'ols', fitSpec:{}, domain: initial.domain
    })
  }));
  const comparison = h.buildGroupedComparisonReport(fit);
  assert.ok(comparison?.pairwiseRows?.length === 1);
  assert.deepEqual([comparison.pairwiseRows[0].leftId, comparison.pairwiseRows[0].rightId], ['group:0','group:1']);
  const globalFit = h.buildGroupedGlobalFitAnalysis(fit, {
    regressionModeValue:'linear', fitMethodValue:'ols', fitSpec:{}, domain: initial.domain
  });
  const computed = {
    grouped:true, groupedSeriesStats:fit,
    groupedSeriesStatsSeparate:fit,
    groupedLinearComparison:comparison,
    groupedGlobalFit:globalFit
  };
  const before = JSON.stringify(computed);
  const projected = h.projectGroupedStatsLabels(computed, renamedContext.groupedSeries);
  assert.ok(projected, 'only the presentation of stored statistics should change');
  assert.deepEqual(projected.groupedSeriesStats.map(g => g.label), ['Drug A','Drug B']);
  assert.deepEqual(projected.groupedGlobalFit.activeSeriesStats.map(g => g.label), ['Drug A','Drug B']);
  assert.equal(projected.groupedLinearComparison.pairwiseRows[0].pair, 'Drug A vs Drug B');
  assert.equal(projected.groupedLinearComparison.pairwiseRows[0].leftId, 'group:0');
  assert.equal(projected.groupedLinearComparison.pairwiseRows[0].rightId, 'group:1');
  assert.equal(JSON.stringify(computed), before, 'relabeling must never mutate cached fitted data');
  const eachFit = projected.groupedSeriesStats.map(g => g.stats.regression);
  const originalFit = computed.groupedSeriesStats.map(g => g.stats.regression);
  eachFit.forEach((model, idx) => {
    assert.deepEqual(model.coefficients, originalFit[idx].coefficients);
    assert.deepEqual(model.metrics, JSON.parse(JSON.stringify(originalFit[idx].metrics)));
    assert.deepEqual(model.intervals, originalFit[idx].intervals);
  });
  assert.equal(h.projectGroupedStatsLabels(projected, renamedContext.groupedSeries), null, 'unchanged labels must not trigger report churn');
  const sampled = h.buildCurveSamples(eachFit[0], { minX:-2, maxX:8, sampleCount:5 });
  assert.equal(sampled.length, 20, 'view-only curve sampling is separate from model fitting');
  assert.equal(sampled[0].x, -2);
  assert.equal(sampled[19].x, 8);
  const narrow = h.projectCurveSamplesToView(eachFit[0].intervals.samples, 2.5, 2.7);
  assert.ok(narrow.length >= 2, 'narrowed viewport must retain a drawable interval band');
  assert.equal(narrow[0].x, 2.5);
  assert.equal(narrow[narrow.length - 1].x, 2.7);
  assert.ok(narrow.every(point => point.x >= 2.5 && point.x <= 2.7));
  assert.ok(narrow.every(point => Number.isFinite(point.ciLow) && Number.isFinite(point.piHigh)));
  const outside = h.projectCurveSamplesToView(eachFit[0].intervals.samples, 20, 25);
  assert.equal(outside.length, 0, 'do not extrapolate intervals from sampled data without an analytic model');
  assert.equal(h.resolveGroupedTrendColor({id:'group:0',label:'Drug A',plotObjectId:'plot-0',datasetIndex:0}, {fallbackColor:'#234567'}, '#234567'), '#234567');
  console.log('PASS: model signature excludes axis/caption, source/parameter changes invalidate, grouped reports reproject labels by ID, fit/CI/p-values unchanged, viewport samples and one-group color');
} finally { console.debug=originalDebug; }
