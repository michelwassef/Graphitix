'use strict';

// Native Prism XY regression contract. Numerical oracles are read only in this
// offline test; neither the importer nor the owner receives native results.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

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
    file.arrayBuffer().then(result => this.onload({ target: { result } }),
      error => this.onerror(error));
  }
};
for (const moduleName of ['prismBinary', 'prismSourceModel', 'tableImport',
  'chartStyle', 'regression', 'prismAnalyses', 'componentLifecycle']) {
  require(`../js/shared/${moduleName}.js`);
}
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
require('../js/components/line.js');

const analyses = Shared.prismAnalyses;
const archiveRoot = process.argv[2] || process.env.PRISM_ATLAS_ROOT;
const nativeSource = archiveRoot
  ? (archiveRoot.endsWith('.prism') ? archiveRoot
    : path.join(archiveRoot, 'seeds/user-e-distances-copie/baseline.prism'))
  : null;
const fixtures = [
  path.resolve(__dirname, '..', '__tests__/fixtures/prism-binary/v10/controlled/linear-replicates-individual-1715.prism'),
  ...(nativeSource && fs.existsSync(nativeSource) ? [nativeSource] : [])
];

function close(actual, expected, tol, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`);
}

async function runFixture(file) {
  const bytes = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(bytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for (const name of Object.keys(zip.files)) {
    if (name.startsWith('data/sheets/') && name.endsWith('/sheet.json')) {
      sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
    }
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const definitions = (await analyses.discover({ document, sourceSheets, readJson }))
    .filter(definition => definition.analysisClass === 'SIMPLE_LINEAR_REGRESSION');
  assert.ok(definitions.length, 'Expected at least one native XY OLS recipe');
  for (const def of definitions) {
    let rows;
    const errors = [];
    const imported = await Shared.tableImport.openFile({
      files: [Object.assign(new Blob([bytes]), { name: path.basename(file) })], dataset: {}
    }, {
      prismTableId: def.sourceSheetIds[0], suppressPrismBatch: true,
      onRows: matrix => { rows = matrix; return { count: matrix.length }; },
      onError: error => errors.push(String(error))
    });
    assert.deepEqual(errors, []);
    assert.ok(rows?.length >= 4 && imported?.prismSourceBinding);
    const bridges = analyses.createNativeAnalysisBridges(imported.prismAnalyses, {
      sourceSheetId: imported.prismTableId,
      sourceDatasetIds: imported.prismSourceBinding.viewDatasetIds,
      analysisClasses: ['SIMPLE_LINEAR_REGRESSION']
    });
    assert.equal(bridges.length, 1);
    const args = {
      component: 'scatter', rows, sourceBinding: imported.prismSourceBinding,
      exclusions: imported.prismExclusions
    };
    const scatterPlan = analyses.planNativeXYLinearRegression(bridges, args);
    assert.ok(scatterPlan, `${path.basename(file)} ${def.id}: should bind native XY OLS core`);
    assert.deepEqual(scatterPlan.controls, { regressionMode: 'linear', fitMethod: 'ols' });
    assert.equal(scatterPlan.sourceDatasetId, def.datasetIds[0]);
    assert.equal(scatterPlan.sourceXDatasetId, imported.prismSourceBinding.xDatasetId);
    const experimentalUnits = analyses.resolveNativeXYOwnerObservations(bridges[0], args);
    assert.ok(experimentalUnits && experimentalUnits.unitContractVersion === 1);
    assert.equal(experimentalUnits.subjectIdentity, null,
      'Native row alignment does not establish a biological subject identity');
    assert.equal(experimentalUnits.observationGroups[0].observationCount,
      scatterPlan.observationCount);
    assert.ok(experimentalUnits.rowUnits.every(unit => Number.isInteger(unit.sourceRowIndex)));
    if(experimentalUnits.source.dataFormat === 'y_replicates'){
      const replicateColumns = imported.prismSourceBinding.sourceCellMap.sourceColumns
        .filter(column => column.role === 'y' && column.datasetUid === def.datasetIds[0]);
      assert.ok(replicateColumns.length > 1);
      assert.ok(experimentalUnits.rowUnits.every(unit =>
        unit.datasets[def.datasetIds[0]].length === replicateColumns.length));
      assert.equal(experimentalUnits.observationGroups[0].observations.length,
        experimentalUnits.rowUnits.reduce((count, unit) => count +
          (unit.x === null ? 0 : unit.datasets[def.datasetIds[0]]
            .filter(entry => entry.value !== null).length),0),
        'Replicates must be counted individually, never as inferred paired subjects');
    }
    assert.deepEqual(scatterPlan.deferredNativeOutputs,
      ['inverse-X-confidence-interval', 'prediction-at-X-confidence-interval']);
    // Resolve Line against its OWN projected view. Passing Scatter's table
    // into a Line planner would falsely suggest that the native UUIDs were
    // unavailable or that Line could consume Scatter's display columns.
    let lineRows;
    const lineErrors = [];
    const importedLine = await Shared.tableImport.openFile({
      files: [Object.assign(new Blob([bytes]), { name: path.basename(file) })], dataset: {}
    }, {
      componentKey: 'line', prismTableId: def.sourceSheetIds[0], suppressPrismBatch: true,
      onRows: matrix => { lineRows = matrix; return { count: matrix.length }; },
      onError: error => lineErrors.push(String(error))
    });
    assert.deepEqual(lineErrors, []);
    assert.ok(lineRows?.length >= 4 && importedLine?.prismSourceBinding,
      'Line must use its own source-bound table projection');
    const lineBridges = analyses.createNativeAnalysisBridges(importedLine.prismAnalyses, {
      sourceSheetId: importedLine.prismTableId,
      sourceDatasetIds: importedLine.prismSourceBinding.viewDatasetIds,
      analysisClasses: ['SIMPLE_LINEAR_REGRESSION']
    });
    assert.equal(lineBridges.length, 1);
    const linePlan = analyses.planNativeXYLinearRegression(lineBridges, {
      component: 'line', rows: lineRows,
      sourceBinding: importedLine.prismSourceBinding,
      exclusions: importedLine.prismExclusions
    });
    assert.ok(linePlan,
      `${path.basename(file)} ${def.id}: native OLS must bind its Line-projected data`);
    assert.equal(linePlan.observationCount, scatterPlan.observationCount,
      'Both component-specific projections must preserve the native observation count');
    assert.equal(linePlan.sourceXDatasetId, scatterPlan.sourceXDatasetId);
    assert.equal(linePlan.sourceDatasetId, scatterPlan.sourceDatasetId);
    assert.deepEqual(linePlan.controls, scatterPlan.controls);
    assert.equal(analyses.planNativeXYLinearRegression(bridges, {
      ...args, component: 'line'
    }), null, 'A Scatter-projected source must not masquerade as Line data');

    // Reconstruct observations from the same UUID-bound physical input map.
    const sourceColumns = imported.prismSourceBinding.sourceCellMap.sourceColumns;
    const xCol = sourceColumns.find(col => col.role === 'x'
      && col.datasetUid === imported.prismSourceBinding.xDatasetId);
    const yCols = sourceColumns.filter(col => col.role === 'y'
      && col.datasetUid === def.datasetIds[0]);
    const offset = sourceColumns.some(col => col.role === 'row-title') ? 0 : 1;
    const points = rows.slice(1).flatMap(row => {
      const x = Number(row[xCol.physicalColumn + offset]);
      return yCols.flatMap(col => {
        const raw = row[col.physicalColumn + offset];
        return raw == null || String(raw).trim() === '' ? [] : [{ x, y: Number(raw) }];
      });
    });
    assert.equal(points.length, scatterPlan.observationCount);
    const shared = Shared.regressionTools.fitRegression(points, {
      modelId: 'linear', fitSpec: { alpha: 0.05 }
    });
    assert.ok(shared?.summary && shared.metrics?.sampleSize === points.length);
    const line = Components.line.__testHooks.computeLineStats(points, 'pearson', {
      regressionMode: 'linear', alpha: 0.05
    });
    const scatter = Components.scatter.__testHooks.computeScatterStats(points, 'pearson', {
      regressionMode: 'linear', fitMethod: 'ols'
    });
    for (const fit of [line.regression, scatter.regression]) {
      close(fit.summary.slope, shared.summary.slope, 1e-12, 'shared/component slope');
      close(fit.summary.intercept, shared.summary.intercept, 1e-12, 'shared/component intercept');
      assert.equal(fit.metrics.sampleSize, points.length);
    }
    // Read results.json ONLY HERE as an external numerical reference.
    const oracle = await readJson(`analyses/${def.id}/results.json`);
    const value = Object.values(oracle?.content?.models || {})[0]?.value;
    if (value) {
      close(shared.summary.slope, value.model.parameters.Slope.estimate, 1e-8, 'native Prism slope');
      close(shared.summary.intercept, value.model.parameters['Y-intercept'].estimate,
        1e-8, 'native Prism intercept');
      close(shared.metrics.r2, value.model.goodnessOfFit.r2, 1e-8, 'native Prism R²');
      assert.equal(shared.metrics.sampleSize, value.dataSummary.pointsAnalyzed);
    } else {
      // The controlled 1715 fixture has a parameter-only results.json; its
      // independent numerical values are transcribed in the test contract.
      assert.ok(file.includes('linear-replicates-individual-1715.prism'),
        'Only the controlled 1715 fixture may omit the native numerical OLS oracle');
      close(shared.summary.slope, 15.25, 1e-10, 'controlled Prism slope');
      close(shared.summary.intercept, 9.333333333333332, 1e-10,
        'controlled Prism intercept');
    }
    assert.ok(!Object.hasOwn(bridges[0].nativeDescriptor, 'results'),
      'Prism oracle must never enter the imported bridge');

    const wrongSheetBridge = analyses.parameterOnlyBridge(bridges[0]);
    wrongSheetBridge.nativeDescriptor.sheet.inputSheets = ['other-source-sheet'];
    assert.equal(analyses.planNativeXYLinearRegression([wrongSheetBridge], args), null,
      'A forged native analysis input-sheet UUID must not restore OLS');
    const wrongDatasetBridge = analyses.parameterOnlyBridge(bridges[0]);
    wrongDatasetBridge.nativeDescriptor.sheet.inputDataSets = ['other-dataset'];
    assert.equal(analyses.planNativeXYLinearRegression([wrongDatasetBridge], args), null,
      'A forged native input dataset UUID must not restore OLS');
    const wrongSource = { ...args, sourceBinding: { ...args.sourceBinding,
      xDatasetId: 'different-X' } };
    assert.equal(analyses.planNativeXYLinearRegression(bridges, wrongSource), null);
    assert.equal(analyses.planNativeXYLinearRegression(bridges, { ...args,
      exclusions: { cells: [{ row: 1, col: 2 }] } }), null);
    const wrongRows = rows.map(row => row.slice());
    wrongRows[1][xCol.physicalColumn + offset] = 'not a number';
    assert.equal(analyses.planNativeXYLinearRegression(bridges, { ...args,
      rows: wrongRows }), null);
    const alteredBridge = analyses.parameterOnlyBridge(bridges[0]);
    alteredBridge.nativeDescriptor.parameters.content.calc.interpolation = true;
    assert.equal(analyses.planNativeXYLinearRegression([alteredBridge], args), null);
    // Reopen-style recovery cannot launder a fake result or become executable.
    const recovered = analyses.parameterOnlyBridge(JSON.parse(JSON.stringify({
      ...bridges[0], status: 'executable', results: { slope: -999 }
    })));
    assert.ok(recovered && !Object.hasOwn(recovered, 'results'));
    assert.ok(analyses.planNativeXYLinearRegression([recovered], args));
    console.log('PASS XY', path.basename(file), def.id,
      `n=${points.length}`, `slope=${shared.summary.slope}`, `R2=${shared.metrics.r2}`);
  }
}
(async () => {
  for (const file of fixtures) await runFixture(file);
  console.log('PASS native XY OLS core source/UUID mapping, real Prism numerical oracles, line/scatter engine parity, strict fail-closed options');
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
