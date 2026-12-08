'use strict';

// GraphPad Prism author-provided regression fixture. Prism's saved
// result table is consulted ONLY by this offline test; the application
// imports source observations and native parameters, never stored results.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');

console.debug = () => {};
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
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
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
const analyses = require('../js/shared/prismAnalyses.js');
require('../js/components/line.js');
require('../js/components/scatter.js');

function close(actual, expected, tolerance, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected} ± ${tolerance}, got ${actual}`);
}

async function main() {
  const source = path.join(__dirname, '..', '__tests__/fixtures/prism-binary/v10/controlled',
    'linear-replicates-individual-1715.prism');
  const bytes = fs.readFileSync(source);
  const zip = await global.JSZip.loadAsync(bytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  assert.ok(document.createdBy.version);

  const sourceSheets = new Map();
  for (const name of Object.keys(zip.files)) {
    if (name.startsWith('data/sheets/') && name.endsWith('/sheet.json')) {
      sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
    }
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const definitions = await analyses.discover({ document, sourceSheets, readJson });
  assert.equal(definitions.length, 1);
  const definition = definitions[0];
  assert.equal(definition.analysisClass, 'SIMPLE_LINEAR_REGRESSION');
  assert.equal(definition.nativeDescriptor.sourceTable.dataFormat, 'y_replicates');
  assert.equal(definition.settings.handleReplicatesAs, 'INDIVIDUAL');
  assert.equal(definition.settings.modelId, 'linear');
  assert.equal(definition.settings.confidence.x.enabled, true);
  assert.equal(definition.settings.confidence.y.enabled, true);
  assert.equal(definition.settings.curveBands.type, 'NONE');
  assert.equal(definition.nativeDescriptor.sourceTable.xDataSet,
    '50BCE321-D451-438B-8C44-5E8F33279601');
  assert.ok(!Object.hasOwn(definition.nativeDescriptor, 'results'));

  const bridges = analyses.createNativeAnalysisBridges(definitions, {
    sourceSheetId: definition.sourceSheetIds[0],
    sourceDatasetIds: definition.datasetIds,
    analysisClasses: ['SIMPLE_LINEAR_REGRESSION']
  });
  assert.equal(bridges.length, 1);
  assert.equal(bridges[0].status, 'parameter-mapped-not-executable');
  assert.equal(analyses.regressionControlsForBridges(bridges), null,
    'Do not configure a mean-based regression for Prism individual replicates');
  assert.deepEqual(analyses.parameterOnlyBridge(JSON.parse(JSON.stringify(bridges[0]))).settings,
    bridges[0].settings, 'Native parameter mapping must survive JSON recovery');

  let matrix = null;
  const errors = [];
  const imported = await global.Shared.tableImport.openFile({
    files: [Object.assign(new Blob([bytes]), { name: '1715.prism' })],
    dataset: {}
  }, {
    prismTableId: definition.sourceSheetIds[0],
    suppressPrismBatch: true,
    onRows: rows => {
      matrix = rows;
      return { rows: rows.length, cols: rows[0]?.length || 0 };
    },
    onError: (error, message) => errors.push(error?.message || message)
  });
  assert.deepEqual(errors, []);
  assert.ok(imported && Array.isArray(matrix));
  assert.equal(imported.prismAnalyses.length, 1);
  assert.equal(imported.prismAnalyses[0].settings.handleReplicatesAs, 'INDIVIDUAL');
  assert.equal(imported.prismMeta?.replicatesCount, 2);
  assert.deepEqual(matrix[0], ['Labels', 'Time', 'Group 1', ''],
    'An untitled Prism dataset must use the standard grouped Scatter header');
  assert.deepEqual(imported.prismMeta?.groupLabels, ['Group 1']);
  const nativeMarkers = imported.prismStyle?.seriesStyles?.filter(series => series.symbolVisible);
  assert.equal(nativeMarkers?.length, 1);
  assert.equal(nativeMarkers[0].plotObjectId, 0);
  assert.equal(nativeMarkers[0].dataSetTitle, '',
    'Do not fabricate a native title to carry marker styling');
  assert.equal(nativeMarkers[0].symbolColor.hex, '#000000');
  assert.equal(nativeMarkers[0].symbolSize, 4);
  assert.equal(nativeMarkers[0].shape, 'circle');

  // Follow the importer-provided native UUID/physical-column provenance.
  // Its extra display-label column precedes the native physical columns.
  const sourceColumns = imported.prismMeta.prismSourceMap.sourceColumns;
  const x = sourceColumns.filter(col => col.role === 'x'
    && col.datasetUid === imported.prismSourceBinding.xDatasetId);
  const y = sourceColumns.filter(col => col.role === 'y'
    && col.datasetUid === definition.datasetIds[0]);
  assert.equal(x.length, 1);
  assert.equal(y.length, 2);
  const points = [];
  for (const row of matrix.slice(1)) {
    const xv = Number(row[x[0].physicalColumn + 1]);
    for (const col of y) {
      const raw = row[col.physicalColumn + 1];
      if (raw != null && String(raw).trim() !== '') {
        points.push({ x: xv, y: Number(raw) });
      }
    }
  }
  assert.deepEqual(points, [
    { x: 1, y: 23 }, { x: 1, y: 28 },
    { x: 2, y: 35 }, { x: 2, y: 41 },
    { x: 3, y: 51 }, { x: 3, y: 61 }
  ]);

  // In grouped 'individual values' mode the renderer must not invent a
  // summary marker. Its statistics context must still retain all replicates.
  const individualPoints = points.map(point => ({ ...point,
    series: 'Group 1', label: 'Group 1', isGroupedReplicatePoint: true }));
  const individualStats = global.Components.scatter.__testHooks.buildStatsContextPayload({
    points: individualPoints, groupedScatterActive: true, tabId: 'fixture-owner'
  });
  assert.deepEqual(individualStats.points.map(point => [point.x, point.y]),
    points.map(point => [point.x, point.y]));
  const withSummary = global.Components.scatter.__testHooks.buildStatsContextPayload({
    points: [
      { x: 1, y: 25.5, replicates: [23, 28], series: 'Group 1', isGroupedReplicatePoint: false },
      ...individualPoints.filter(point => point.x !== 1)
    ], groupedScatterActive: true, tabId: 'fixture-owner'
  });
  assert.deepEqual(withSummary.points.map(point => [point.x, point.y]),
    points.map(point => [point.x, point.y]),
    'Summary presentation must preserve the exact raw observations for regression');

  const fit = global.Shared.regressionTools.fitRegression(points, {
    modelId: 'linear', fitSpec: { alpha: 0.05 }
  });
  assert.equal(fit.metrics.sampleSize, 6);
  close(fit.summary.slope, 15.25, 0.000001, 'Prism slope');
  close(fit.summary.intercept, 9.333, 0.001, 'Prism intercept');
  close(fit.metrics.r2, 0.9113, 0.0001, 'Prism R²');
  close(fit.metrics.syx, 4.759, 0.001, 'Prism residual SD');
  close(fit.coefficientStats[1].standardError, 2.379, 0.001, 'Prism slope SE');
  close(fit.coefficientStats[1].pValue, 0.0030, 0.0001, 'Prism slope p');
  close(fit.coefficientStats[1].ciLow, 8.645, 0.002, 'Prism slope CI low');
  close(fit.coefficientStats[1].ciHigh, 21.86, 0.005, 'Prism slope CI high');

  // Both ordinary engines can fit the six individual pairs when supplied
  // explicitly. This does NOT certify their current grouped-table pipelines.
  const line = global.Components.line.__testHooks.computeLineStats(points, 'pearson', {
    regressionMode: 'linear', alpha: 0.05
  });
  const scatter = global.Components.scatter.__testHooks.computeScatterStats(points, 'pearson', {
    regressionMode: 'linear', fitMethod: 'ols'
  });
  for (const regression of [line.regression, scatter.regression]) {
    close(regression.summary.slope, 15.25, 1e-8, 'component slope');
    close(regression.summary.intercept, 9.333333333333332, 1e-8, 'component intercept');
    assert.equal(regression.metrics.sampleSize, 6);
  }

  // Current Line grouped presentation uses three replicate means for its
  // statistics; their degrees of freedom do not match Prism's six raw pairs.
  const grouped = global.Components.line.__testHooks.build2dSeriesDataModel([
    ['X', 'Series 1', ''],
    ...matrix.slice(1).map(row => [row[1], row[2], row[3]])
  ], { replicates: 2 });
  assert.equal(grouped.seriesWithData.length, 1);
  assert.equal(grouped.seriesWithData[0].points.length, 3);
  close(grouped.seriesWithData[0].points[0].y, 25.5, 1e-12, 'mean of X=1 replicates');
  const meanFit = global.Shared.regressionTools.fitRegression(grouped.seriesWithData[0].points, {
    modelId: 'linear', fitSpec: { alpha: 0.05 }
  });
  assert.equal(meanFit.metrics.sampleSize, 3);
  assert.notEqual(meanFit.metrics.degreesOfFreedom, fit.metrics.degreesOfFreedom);

  // Prism stores the displayed tabular result in a derived data.csv;
  // results.json contains only the AnalysisResults class. Neither is imported.
  const resultObject = await readJson(`analyses/${definition.id}/results.json`);
  assert.deepEqual(Object.keys(resultObject), ['@class']);
  const tabular = definition.nativeDescriptor.resultViews.find(view =>
    view.sheet?.title?.includes('Tabular results'));
  assert.ok(tabular?.sheet?.table?.uid);
  const resultCsv = await zip.file(`data/tables/${tabular.sheet.table.uid}/data.csv`).async('string');
  assert.match(resultCsv, /Slope,15\.25/);
  assert.match(resultCsv, /R square,0\.9113/);

  const derived = global.Shared.regressionTools.computeDerivedLinearStats(fit);
  assert.ok(derived?.xInterceptCi, 'Graphitix exposes a delta-method X-intercept interval');
  assert.ok(Math.abs(derived.xInterceptCi.low - (-2.662)) > 0.1,
    'Prism X-intercept interval uses a non-equivalent interval calculation');

  console.log('PASS real Prism: native INDIVIDUAL parameters, source UUIDs, '
    + 'six-pair OLS parity, Line/Scatter engine parity, no cached results, '
    + 'fail-closed grouped import, and documented X-intercept CI mismatch');
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
