'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Blob } = require('node:buffer');

const nativePath = process.argv[2];
const requestedAnalysisId = process.argv[3] === '--receipt' ? '' : (process.argv[3] || '');
const receiptIndex = process.argv.indexOf('--receipt');
const receiptPath = receiptIndex >= 0 ? process.argv[receiptIndex + 1] || '' : '';
assert.ok(nativePath && fs.existsSync(nativePath), 'First argument: a .prism file');

global.window = global;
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
require('../js/shared/prismBinary.js');
require('../js/shared/tableImport.js');
require('../js/shared/regression.js');
const analyses = require('../js/shared/prismAnalyses.js');
const { compareNativeResultFields } = require('./lib/prism-result-oracle.cjs');
console.debug = () => {};

async function main() {
  const nativeBytes = fs.readFileSync(nativePath);
  const zip = await global.JSZip.loadAsync(nativeBytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith('data/sheets/') || !name.endsWith('/sheet.json')) continue;
    const id = name.split('/')[2];
    sourceSheets.set(id, JSON.parse(await zip.file(name).async('string')));
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const readText = async name => zip.file(name)
    ? zip.file(name).async('string') : null;
  const definitions = await analyses.discover({
    document, sourceSheets, readJson, readText
  });
  const candidates = definitions.filter(definition =>
    definition.analysisClass === 'SIMPLE_LINEAR_REGRESSION'
    && definition.settings?.test === 'linear-regression'
  );
  const definition = requestedAnalysisId
    ? candidates.find(item => item.id === requestedAnalysisId)
    : candidates[0];
  assert.ok(definition, 'No stored-result Simple Linear Regression definition found');
  assert.equal(definition.engine, 'regression');

  const errors = [];
  let importedRows = null;
  const input = {
    files: [Object.assign(new Blob([fs.readFileSync(nativePath)]), {
      name: path.basename(nativePath)
    })],
    dataset: {}
  };
  const imported = await global.Shared.tableImport.openFile(input, {
    prismTableId: definition.sourceSheetIds[0],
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
  const sourceTable = sourceSheets.get(definition.sourceSheetIds[0])?.table;
  assert.equal(sourceTable?.format, 'xy');
  assert.equal(sourceTable?.dataFormat, 'y_single');
  const indexes = [1, 2];
  const points = importedRows.slice(1).map(row => ({
    x: Number(row[indexes[0]]),
    y: Number(row[indexes[1]])
  })).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
  assert.ok(points.length >= 2);

  const fit = global.Shared.regressionTools.fitRegression(points, {
    modelId: 'linear',
    fitSpec: { alpha: 0.05 }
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
  const bridge = analyses.createNativeAnalysisBridge(definition);
  const comparison = compareNativeResultFields(
    { results: oracle },
    fit,
    (() => {
      const models = oracle.content.models || {};
      const keys = Object.keys(models);
      assert.equal(keys.length, 1, 'Expected exactly one source model');
      const prefix = `results.content.models.${keys[0]}.value.model`;
      const paths = [
        ['parameters.Slope.estimate','summary.slope'],
        ['parameters.Y-intercept.estimate','summary.intercept'],
        ['parameters.Slope.se','coefficientStats[1].standardError'],
        ['parameters.Slope.significanceTest.pValue.value','coefficientStats[1].pValue'],
        ['parameters.Slope.ci.lower','coefficientStats[1].ciLow'],
        ['parameters.Slope.ci.upper','coefficientStats[1].ciHigh'],
        ['parameters.Y-intercept.se','coefficientStats[0].standardError'],
        ['parameters.Y-intercept.ci.lower','coefficientStats[0].ciLow'],
        ['parameters.Y-intercept.ci.upper','coefficientStats[0].ciHigh'],
        ['parameters.X-intercept.estimate','derived.xIntercept'],
        ['goodnessOfFit.lfv','metrics.sse'],
        ['goodnessOfFit.r2','metrics.r2'],
        ['goodnessOfFit.df','metrics.degreesOfFreedom'],
        ['goodnessOfFit.syx','metrics.syx']
      ];
      return paths.map(([key, target]) => ({ nativePath:`${prefix}.${key}`,
        graphitixPath:target, kind:'numeric', absoluteTolerance: key.includes('.ci.') ? 1e-7 : 1e-10,
        relativeTolerance:key.includes('.ci.') ? 1e-7 : 1e-9 }));
    })()
  );
  assert.equal(comparison.status, 'numerically-matched');
  assert.equal(comparison.fields.length, 14);
  assert.ok(comparison.fields.some(field => field.nativePath.endsWith('.goodnessOfFit.df') && field.status === 'matched'));
  assert.ok(comparison.fields.some(field => field.nativePath.endsWith('.goodnessOfFit.syx') && field.status === 'matched'));
  assert.ok(comparison.fields.some(field => field.nativePath.endsWith('.parameters.Slope.ci.lower') && field.status === 'matched'));
  assert.ok(comparison.fields.some(field => field.nativePath.endsWith('.parameters.Slope.ci.upper') && field.status === 'matched'));
  assert.ok(comparison.fields.some(field => field.nativePath.endsWith('.parameters.Y-intercept.ci.lower') && field.status === 'matched'));
  assert.ok(comparison.fields.some(field => field.nativePath.endsWith('.parameters.Y-intercept.ci.upper') && field.status === 'matched'));
  assert.ok(comparison.fields.some(field => field.nativePath.endsWith('.parameters.X-intercept.estimate') && field.status === 'matched'));
  assert.ok(!Object.hasOwn(bridge, 'resultViewDataCount'));

  const maxDelta = Math.max(...comparison.fields.map(field => Number(field.delta || 0)));

  const receipt = {
    schemaVersion: 1,
    runner: 'scripts/test-prism-analysis-linear-regression.cjs',
    sourceFile: path.resolve(nativePath),
    sourceHash: crypto.createHash('sha256').update(nativeBytes).digest('hex'),
    transport: path.extname(nativePath).slice(1).toLowerCase(),
    nativeAnalysisId: definition.id,
    analysisClass: definition.analysisClass,
    graphitixEngine: 'regression',
    status: 'numerically-matched',
    sourcePoints: points.length,
    nativeResultRows: resultRows,
    fieldCount: comparison.fields.length,
    maxDelta,
    fields: comparison.fields
  };
  if(receiptPath){
    fs.mkdirSync(path.dirname(path.resolve(receiptPath)), { recursive: true });
    fs.writeFileSync(path.resolve(receiptPath), `${JSON.stringify(receipt, null, 2)}\n`);
  }
  console.log(`PASS Simple Linear Regression ${definition.id}: ${points.length} source points, ${resultRows} native result rows, max delta ${maxDelta}`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
