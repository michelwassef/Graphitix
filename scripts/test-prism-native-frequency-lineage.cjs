#!/usr/bin/env node
'use strict';
// Native Prism parameters/source lineage only. Saved result CSV values are
// independent regression oracles, never used as imported Graphitix results.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');

const histogramPath = process.argv[2];
const responsePath = process.argv[3];
if (!histogramPath || !responsePath) {
  console.error('Usage: node scripts/test-prism-native-frequency-lineage.cjs histogram.prism drug-response.prism');
  process.exit(2);
}
global.window = global;
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.alert = () => {};
global.FileReader = class FileReader {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(
      bytes => this.onload({ target: { result: bytes } }),
      error => this.onerror(error)
    );
  }
};
for (const mod of ['prismBinary', 'prismSourceModel', 'prismAnalyses', 'tableImport']) {
  require(path.join(__dirname, '..', 'js', 'shared', `${mod}.js`));
}

async function inspect(filePath, options = {}, bytes = fs.readFileSync(filePath)) {
  const file = Object.assign(new Blob([bytes]), { name: path.basename(filePath) });
  const errors = [];
  const result = await Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    inspectPrismOnly: true,
    suppressPrismBatch: true,
    ...options,
    onError: error => errors.push(error?.message || String(error))
  });
  assert.deepEqual(errors, []);
  assert.ok(result, 'Prism import inspection was unavailable');
  return result;
}

(async () => {
  const hist = await inspect(histogramPath);
  const histGraph = hist.prismImportViews.filter(view =>
    view.prismMeta?.supported !== false && view.prismMeta?.component === 'hist');
  assert.equal(histGraph.length, 1, 'Histogram must have exactly one executable derived presentation');
  assert.equal(hist.prismMeta.component, 'hist', 'Welcome selection must choose the executable Histogram');
  assert.equal(hist.prismGraphId, histGraph[0].graphId);
  assert.equal(hist.prismTableId, histGraph[0].tableId);
  const plan = hist.prismFrequencyGraphPlan;
  assert.equal(plan.graphId, histGraph[0].graphId);
  assert.ok(plan.analysisId && plan.sourceDatasetIds.length === 1 && plan.resultDatasetId);
  assert.equal(plan.frequencySettings.createMode, 'frequency');
  assert.equal(plan.frequencySettings.tabulateMode, 'count');
  assert.equal(plan.frequencySettings.binningMode, 'auto');
  assert.ok(!Object.hasOwn(plan, 'nativeResultRows'));
  assert.ok(!Object.hasOwn(plan, 'frequencyCounts'));
  // Styling is owned by the analysis-result graph, not its original source
  // graph. Its native result observations must never become Histogram input.
  const style = hist.prismStyle;
  assert.equal(style?.title, 'Frequency distribution');
  assert.equal(style?.xLabel, 'Bin Center');
  assert.equal(style?.yLabel, 'Number of values');
  assert.equal(style?.axisThickness?.points, 1);
  const axis = Shared.tableImport.resolvePrismAxisStyle(style);
  assert.deepEqual(axis.axisTargetPx, { x: 288, y: 192 });
  assert.equal(axis.strokeWidth, 1.9168);
  assert.deepEqual(axis.tickIntervals, { x: 1, y: 5 });
  const fonts = Shared.tableImport.resolvePrismFontStyles(style);
  assert.deepEqual(fonts.xTick, { fontSize: '11pt', fontWeight: '700', fontFamily: 'Arial' });
  assert.equal(fonts.graphTitle.fontSize, '14pt');
  assert.ok(hist.prismGraphBinary?.axisGeometry && hist.prismStyle.nativePlotStyles.length === 1);
  assert.equal(hist.prismStyle.nativePlotStyles[0].graphDataSetId, plan.resultDatasetId);
  assert.equal(hist.prismStyle.seriesStyles.length, 0,
    'Saved frequency-result series may not masquerade as source observations');

  const tableOnly = hist.prismImportViews.find(view =>
    !view.graphId && view.prismMeta?.supported !== false);
  assert.ok(tableOnly, 'Original source data needs an explicit editable view');
  const raw = await inspect(histogramPath, {
    prismTableId: tableOnly.tableId, prismGraphId: '', prismTableOnly: true
  });
  assert.equal(raw.prismMeta.component, 'box');
  assert.equal(raw.prismGraphId, '', 'Table-only projection must not inherit a native graph');
  assert.equal(raw.prismTableId, hist.prismTableId);
  assert.equal(raw.prismFrequencyGraphPlan, undefined);

  const unsupportedOriginalGraph = hist.prismImportViews.filter(view =>
    view.graphId && view.prismMeta?.supported === false);
  assert.equal(unsupportedOriginalGraph.length, 1,
    'Unsupported native source graph must retain an explicit inventory entry');

  // Confirm neither selected native graph settings nor cached Prism result cells
  // determine which calculation Graphitix imports.
  const mutatedZip = await JSZip.loadAsync(fs.readFileSync(histogramPath));
  const metadata = JSON.parse(await mutatedZip.file('document.json').async('string'));
  const nativeSheetUids = metadata.sheets.data;
  const derivedSheet = await Promise.all(Object.keys(mutatedZip.files)
    .filter(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name))
    .map(async name => JSON.parse(await mutatedZip.file(name).async('string'))));
  const resultSheet = derivedSheet.find(sheet => sheet.table?.uid &&
    !nativeSheetUids.includes(sheet.uid) && sheet.table?.format === 'view'
    && sheet.table?.dataFormat === 'y_single');
  if (resultSheet) {
    const resultPath = `data/tables/${resultSheet.table.uid}/data.csv`;
    const previous = await mutatedZip.file(resultPath).async('string');
    mutatedZip.file(resultPath, previous.replace(/\d+(?=\r?\n)/, '987654'));
    const changed = await inspect(histogramPath, {}, await mutatedZip.generateAsync({ type: 'nodebuffer' }));
    assert.deepEqual(changed.prismFrequencyGraphPlan, plan);
  }

  const drug = await inspect(responsePath);
  assert.ok(drug.prismImportViews.some(view => view.graphId
    && view.prismMeta?.component === 'scatter' && view.prismMeta?.supported !== false));
  assert.ok(drug.prismImportViews.some(view => view.prismMeta?.graphTypeSource === 'recomputed-x-transform'),
    'Existing source-to-LOG10(X)-to-derived Scatter support must remain intact');
  assert.equal(drug.prismFrequencyGraphPlan, undefined,
    'Drug-response XY transforms must not be misidentified as histograms');
  console.log('PASS native Prism Histogram and drug-response: source UUIDs, automatic derived bins, exact graph family, source-only import, unsupported native original graph disclosed');
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
