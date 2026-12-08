'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const JSZip = require(path.join(__dirname, '..', 'libs/jszip.min.js'));
const { inventory } = require('./audit-prism-analysis-lineage.cjs');
(async () => {
  const zip = new JSZip();
  const add = (name, data) => zip.file(name, JSON.stringify(data));
  add('document.json', { sheets: { data: ['RAW'], analyses: ['ANALYSIS'], graphs: ['G_RESULT', 'G_RAW'] } });
  add('data/sheets/RAW/sheet.json', { title: 'Experimental data', table: { format: 'column', dataSets: ['Y1'] } });
  add('data/sheets/RESULT/sheet.json', { title: 'Spearman correlations', table: { format: 'view', dataSets: ['R1'] } });
  add('analyses/ANALYSIS/sheet.json', { title: 'Correlation of Experimental data', analysisClass: 'CORRELATION',
    isCalculated: true, inputSheets: [{ uid: 'RAW' }], inputDataSets: [{ uid: 'Y1' }],
    resultSheets: [{ uid: 'VIEW', title: 'Spearman r' }] });
  add('analyses/ANALYSIS/result_sheets/VIEW.json', { dataSheet: 'RESULT', graphId: 1 });
  add('analyses/ANALYSIS/parameters.json', { $id: 'analyses/correlation/parameters.schema.json', content: { graph: { heatMap: true } } });
  add('graphs/G_RESULT/sheet.json', { title: 'Spearman r heatmap', inputDataSets: ['R1'] });
  add('graphs/G_RAW/sheet.json', { title: 'Observed values', inputDataSets: ['Y1'] });
  const report = await inventory(await zip.generateAsync({ type: 'uint8array' }), 'synthetic.prism');
  assert.equal(report.analysisCount, 1);
  assert.deepEqual(report.sourceDataSheets[0].dependentAnalysisIds, ['ANALYSIS']);
  assert.equal(report.analyses[0].heatMapRequested, true);
  assert.deepEqual(report.analyses[0].resultViews[0].datasetIds, ['R1']);
  assert.deepEqual(report.graphs[0].nativeAnalysisIds, ['ANALYSIS']);
  assert.equal(report.graphs[0].isAnalysisResultGraph, true);
  assert.equal(report.graphs[1].isAnalysisResultGraph, false);
  assert.equal(report.graphs[1].ambiguousOrMixedSources, false);
  console.log('PASS analysis UID lineage / native heatmap result / raw data separation');
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
