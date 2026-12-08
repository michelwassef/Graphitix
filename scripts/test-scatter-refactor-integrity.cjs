'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
const originalDebug = console.debug;
console.debug = () => {};
try {
  // The optimizer, enriched model and persisted result must agree on k.
  const points = Array.from({length:27}, (_,i) => {
    const x = -3 + i * 0.25;
    return {x, y: 1 + 9 / Math.pow(1 + Math.pow(10, -1.2*(x-0.1)), 1.4) + 0.025*Math.sin(i)};
  });
  const constrained = h.fitScatterRegressionModel(points, {
    mode:'doseResponse5pl',method:'ols',fitSpec:{parameters:{LogLocation:{value:0.1,fixed:true}}}
  });
  assert.equal(constrained.metrics.parameterCount,4);
  assert.equal(constrained.metrics.residualDf,23);
  assert.equal(constrained.intervals.degreesOfFreedom,23);
  const likelihood = 27*(Math.log(2*Math.PI)+1+Math.log(constrained.metrics.sse/27));
  const k=5; // Four free mean parameters plus Gaussian residual variance.
  assert.ok(Math.abs(constrained.metrics.aic-(likelihood+2*k))<1e-8);
  assert.ok(Math.abs(constrained.metrics.aicc-(likelihood+2*k+2*k*(k+1)/(27-k-1)))<1e-8);
  assert.ok(Math.abs(constrained.metrics.bic-(likelihood+k*Math.log(27)))<1e-8);
  const reportPoints = Array.from({length:8},(_,i)=>({x:i+1,y:2*i+1+(i%2)}));
  const reportStats = h.computeScatterStats(reportPoints,'pearson',{
    regressionMode:'linear',fitMethod:'ols',fitSpec:{range:{minX:2,maxX:6}}
  });
  const report = h.buildScatterStatsDetailReport({points:reportPoints,pointSummary:{count:8}},reportStats,{
    regressionModeValue:'linear',fitMethodValue:'ols',fitSpec:{range:{minX:2,maxX:6}}
  });
  assert.equal(report.summaryRows.find(row=>row.metric==='N (paired)').value,'8');
  assert.equal(report.summaryRows.find(row=>row.metric==='N (fit)').value,'5');
  assert.ok(report.advancedRows.some(row=>row.metric==='Residual SD'));
  assert.ok(!report.advancedRows.some(row=>row.metric==='Sy.x'));
  // Residual publication belongs to the manager captured by the fit, even
  // if another owner has the same source ID and revision.
  require('../js/shared/dataTransforms.js');
  require('../js/shared/dataViewPersistence.js');
  require('../js/shared/dataViews.js');
  const ownerA = Shared.dataViews.createManager({componentKey:'scatter',initialData:[['X','Y'],[1,2]]});
  const ownerB = Shared.dataViews.createManager({componentKey:'scatter',initialData:[['X','Y'],[1,9]]});
  const fitContext = {points:reportPoints,__computedViewSource:{
    manager:ownerA,sourceViewId:'raw',expectedSourceRevision:ownerA.getView('raw').revision
  }};
  assert.equal(ownerA.getView('raw').revision,ownerB.getView('raw').revision);
  assert.equal(h.upsertScatterResidualsDataView(fitContext,reportStats.regression),true);
  assert.equal(ownerA.getViewCount(),2);
  assert.equal(ownerB.getViewCount(),1);
  ownerA.updateViewData('raw',[['X','Y'],[2,3]]);
  assert.equal(h.upsertScatterResidualsDataView(fitContext,reportStats.regression),false);
  assert.equal(ownerA.getViews().find(v=>v.kind==='derived').sourceDataStale,true);
  ownerA.destroy();
  ownerB.destroy();
  const make = (index, values, id = String(index)) => values.map((y, row) => ({
    seriesId: `group:${index}`, datasetIndex: index, nativeDatasetId: `native-${index}`,
    plotObjectId: id, label: 'Control', series: 'Control',
    x: row + 1, y, sourceRow: row, sourceColumn: index + 2, replicateIndex: 1
  }));
  const groups = [make(0, [3, 5, 7, 9]), make(1, [8, 7, 6, 5]), make(2, [2, 4])];
  const mixed = h.buildStatsContextPayload({
    groupedScatterActive: true,
    statisticalObservations: groups.flat(),
    points: groups.flat().map(p => ({ ...p, y: p.y / 2 })),
    tabId: 'tab-1'
  });
  assert.deepEqual(mixed.groupedSeries.map(g => g.points.length), [4, 4, 2]);
  const currentGroupedSignature = h.buildStatsSignature(mixed);
  const oldGroupedSignature = JSON.parse(currentGroupedSignature);
  assert.equal(oldGroupedSignature[6],'requested-grouped-comparisons-v1');
  oldGroupedSignature.splice(6,1);
  assert.equal(h.isCurrentStatsSignature(currentGroupedSignature),true);
  assert.equal(h.isCurrentStatsSignature(JSON.stringify(oldGroupedSignature)),false);
  const separate = mixed.groupedSeries.map(g => ({
    ...g,
    stats: h.computeScatterStats(g.points, 'pearson', {
      regressionMode: 'linear', fitMethod: 'ols', fitSpec: {}
    })
  }));
  const guarded = h.buildGroupedGlobalFitAnalysis(separate, {
    regressionModeValue: 'linear', fitMethodValue: 'ols', fitSpec: {}
  });
  assert.ok(guarded, 'an incomplete global comparison must return a visible warning');
  assert.deepEqual(guarded.activeSeriesStats.map(s => s.id), ['group:0', 'group:1', 'group:2']);
  assert.ok(guarded.warnings.some(w => w.includes('group:2')));
  assert.equal(guarded.sharedFit, null);
  assert.equal(guarded.commonCurve, null);
  // The shared engine must never silently fit only a subset of a requested
  // global comparison, independently of Scatter's owner-scoped gate.
  const groupedInputs = groups.map((series, index) => ({ label: `Group ${index + 1}`, points: series }));
  assert.equal(Shared.regressionTools.fitGroupedRegression(groupedInputs, {
    mode: 'linear', method: 'ols', fitSpec: {}
  }), null);
  const acceptedShared = Shared.regressionTools.fitGroupedRegression(groupedInputs.slice(0, 2), {
    mode: 'linear', method: 'ols', fitSpec: {}
  });
  assert.equal(acceptedShared.activeSeries.length, 2);
  const eligible = h.buildGroupedGlobalFitAnalysis(separate.slice(0, 2), {
    regressionModeValue: 'linear', fitMethodValue: 'ols', fitSpec: {}
  });
  assert.ok(eligible?.activeSeriesStats?.length === 2);
  assert.deepEqual(eligible.activeSeriesStats.map(s => s.id), ['group:0', 'group:1']);
  // A mixture of summary and individual glyphs at one source location is
  // ambiguous without the canonical table collection. Fail closed.
  const summary = { ...groups[0][0], rowIndex: 0, replicates: [1, 3], y: 2 };
  const individual = { ...groups[0][0], rowIndex: 0, isGroupedReplicatePoint: true, y: 1 };
  const ambiguous = h.buildStatsContextPayload({ points: [summary, individual], groupedScatterActive: true });
  assert.equal(ambiguous.points.length, 0);
  assert.match(ambiguous.observationError, /source table observations/);
  const canonical = h.buildStatsContextPayload({
    points: [summary, individual], statisticalObservations: groups[0], groupedScatterActive: true
  });
  assert.equal(canonical.points.length, 4);
  assert.equal(canonical.observationError, null);
  // Data identity, plot-object styling and legend names must be separate concepts.
  const legend = h.buildGroupedLegendSeries(groups.flat());
  assert.deepEqual(legend.map(e => e.id), ['group:0', 'group:1', 'group:2']);
  assert.deepEqual(legend.map(e => e.styleKey), ['plot:0', 'plot:1', 'plot:2']);
  assert.deepEqual(legend.map(e => e.displayLabel), [
    'Control (dataset 1)', 'Control (dataset 2)', 'Control (dataset 3)'
  ]);
  const styleA = h.resolveLabelVisualStyle('Control', {
    plotObjectId: '0', seriesId: 'group:0', fill: '#ababab',
    duplicateGroupLabel: true, groupColorFallback: '#aa0000'
  });
  const styleB = h.resolveLabelVisualStyle('Control', {
    plotObjectId: '1', seriesId: 'group:1', fill: '#ababab',
    duplicateGroupLabel: true, groupColorFallback: '#0000aa'
  });
  assert.equal(styleA.fill, '#aa0000');
  assert.equal(styleB.fill, '#0000aa');
  const labelCollision = h.buildGroupedLegendSeries([
    {seriesId:'group:0', label:'Control', datasetIndex:0},
    {seriesId:'group:1', label:'Control', datasetIndex:1}
  ]);
  assert.deepEqual(labelCollision.map(e => e.styleKey), ['group:0', 'group:1']);
  for(const mode of ['linear','exponential','deming','lowess']){
    const legacy = JSON.parse(h.buildStatsSignature(mixed));
    legacy[5] = JSON.stringify(['pearson',mode,'ols']);
    assert.equal(h.isCurrentStatsSignature(JSON.stringify(legacy)),false);
    legacy[5] = JSON.stringify(['pearson',mode,Shared.regressionTools.resultContractVersion(mode),'ols']);
    assert.equal(h.isCurrentStatsSignature(JSON.stringify(legacy)),false, 'Legacy inference contract must be recomputed');
  }
  const signature = h.buildStatsSignature(mixed);
  assert.equal(h.isCurrentStatsSignature(signature), true);
  assert.equal(h.isCurrentStatsSignature('count:4|sumX:10|sumY:20'), false);
  assert.equal(h.isCurrentStatsSignature(''), false);
  assert.equal(h.isCurrentStatsSignature('scatter-stats-v1'), false);
  const current = h.buildStatsContextPayload({ statisticalObservations: groups.flat(), groupedScatterActive:true });
  const refit = h.buildStatsSignature(current);
  assert.notEqual(refit, 'count:4|sumX:10|sumY:20');
  const source = fs.readFileSync(require('node:path').resolve(__dirname, '../js/components/scatter.js'), 'utf8');
  assert.match(source, /autoComputeRestoredStats = true;\s*scatterDebug\('Debug: scatter stats restore scheduled recompute'/);
  assert.match(source, /autoCompute: !savedPrecomputedStats \|\| !isCurrentScatterStatsSignature\(savedSig\)/);
  assert.match(source, /datasetScoped \? \{ labelStyles: nextColors \} : \{ labelColors: nextColors \}/);
  console.log('PASS: complete-group global-fit eligibility, duplicate plot identity and palette, per-dataset legend style state, ambiguous legacy fail-closed, legacy signature migration');
} finally {
  console.debug = originalDebug;
}
