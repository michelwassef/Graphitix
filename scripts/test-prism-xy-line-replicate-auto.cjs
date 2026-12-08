'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const originalLog = console.debug;
console.debug = () => {};
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.alert = () => {};
global.FileReader = class { readAsArrayBuffer(file){ file.arrayBuffer().then(
 result => this.onload({ target: { result } }), err => this.onerror(err)); } };
for (const moduleName of ['prismBinary','prismSourceModel','tableImport',
  'chartStyle','regression','prismAnalyses','componentLifecycle', 'dataTransforms']) {
  require(`../js/shared/${moduleName}.js`);
}
require('../js/shared/workspaceToolbar.js');
require('../js/components/line.js');
require('../js/components/scatter.js');

async function run(){
  const file = path.resolve(__dirname, '../__tests__/fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.prism');
  const bytes = fs.readFileSync(file);
  const input = Object.assign(new Blob([bytes]), {name: path.basename(file)});
  let rows;
  const errors = [];
  const result = await Shared.tableImport.openFile({files:[input], dataset:{}}, {
    componentKey: 'line', suppressPrismBatch:true,
    onRows: matrix => { rows=matrix; return {count:matrix.length}; },
    onError: msg => errors.push(String(msg))
  });
  assert.deepEqual(errors, []);
  assert.equal(result.prismMeta.kind,'line');
  assert.equal(result.prismMeta.tableFormat,'grouped');
  assert.equal(result.prismMeta.replicatesCount,2);
  assert.equal(result.prismSourceBinding.dataFormat,'y_replicates');
  assert.equal(String(rows[0][0]).trim().toLowerCase(), 'time');
  assert.equal(Number(rows[1][0]), 1);
  assert.equal(rows[0].length,3);
  const bridges = Shared.prismAnalyses.createNativeAnalysisBridges(result.prismAnalyses, {
    analysisClasses: ['SIMPLE_LINEAR_REGRESSION'], sourceSheetId:result.prismTableId,
    sourceDatasetIds:result.prismSourceBinding.viewDatasetIds
  });
  const plan = Shared.prismAnalyses.planNativeXYLinearRegression(bridges,{
    component:'line',rows,sourceBinding:result.prismSourceBinding,
    exclusions:result.prismExclusions
  });
  assert.ok(plan, 'Line must restore a source-bound INDIVIDUAL OLS recipe');
  assert.equal(plan.observationCount,6);
  const model = Components.line.__testHooks.build2dSeriesDataModel(rows, { replicates: 2 });
  assert.ok(model.ok && model.seriesWithData.length === 1);
  const displayed = model.seriesWithData[0].points.filter(Boolean);
  assert.equal(displayed.length, 3, 'Line graph presents three replicate means');
  const analysed = Components.line.__testHooks.projectStatisticalSeries(model.seriesWithData, 'individual');
  assert.equal(analysed[0].points.length, 6, 'Prism INDIVIDUAL fits every replicate');
  const modelFit = Shared.regressionTools.fitRegression(analysed[0].points,
    { modelId: 'linear', fitSpec: { alpha: 0.05 } });
  assert.ok(Math.abs(modelFit.summary.slope - 15.25) < 1e-10);
  const changedRows = rows.map(row => row.slice());
  changedRows[1][1] = Number(changedRows[1][1]) + 5;
  const changedModel = Components.line.__testHooks.build2dSeriesDataModel(changedRows, { replicates: 2 });
  const changedPoints = Components.line.__testHooks.projectStatisticalSeries(changedModel.seriesWithData,'individual')[0].points;
  const changedFit = Shared.regressionTools.fitRegression(changedPoints,
    { modelId: 'linear', fitSpec: { alpha: 0.05 } });
  assert.notEqual(changedFit.summary.slope, modelFit.summary.slope,
    'Changing a replicate must change the fit, not only the displayed mean');

  const pts = rows.slice(1).flatMap(row => [1,2].map(c=>({x:Number(row[0]),y:Number(row[c])})));
  const fit=Shared.regressionTools.fitRegression(pts,{modelId:'linear',fitSpec:{alpha:0.05}});
  assert.ok(fit);
  assert.ok(Math.abs(fit.summary.slope-15.25)<1e-10);
  assert.ok(Math.abs(fit.metrics.r2-0.911265306122449)<1e-12);
  console.log('PASS Line Prism INDIVIDUAL import: X/Y projection, UUID mapping, 6 observations and OLS oracle');
}
run().catch(e=>{console.error(e.stack||e);process.exitCode=1;}).finally(()=>{console.debug=originalLog;});
