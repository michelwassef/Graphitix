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
try {
  Object.defineProperty(global, 'navigator', { value: { userAgent: 'node' }, configurable: true });
} catch (_error) {}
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
require('../js/shared/summaryData.js');
const analyses = require('../js/shared/prismAnalyses.js');
console.debug = () => {};

function finite(value) {
  if (typeof value === 'string' && value.trim() === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function nativeEstimate(entry) {
  if (!entry || typeof entry !== 'object') return null;
  for (const value of Object.values(entry)) {
    const estimate = finite(value?.value?.estimate);
    if (estimate !== null) return estimate;
  }
  return null;
}

function nativeScalar(entry) {
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const direct = finite(entry.value);
    if (direct !== null) return direct;
    for (const value of Object.values(entry)) {
      const scalar = nativeScalar(value);
      if (scalar !== null) return scalar;
    }
  }
  return finite(entry);
}

function initialValueForDataset(initialValues, name, datasetId) {
  const entries = Array.isArray(initialValues?.[name]) ? initialValues[name] : [];
  const match = entries.find(entry => String(entry?.dataSet?.col?.uid || '') === String(datasetId));
  return finite(match?.value);
}

function compareField(fields, name, nativeValue, graphitixValue) {
  const left = finite(nativeValue);
  const right = finite(graphitixValue);
  assert.notEqual(left, null, `${name}: native value is missing`);
  assert.notEqual(right, null, `${name}: Graphitix value is missing`);
  const delta = Math.abs(left - right);
  const relative = delta / Math.max(1, Math.abs(left));
  assert.ok(relative <= 5e-5, `${name}: relative delta ${relative} exceeds tolerance (${left} vs ${right})`);
  fields.push({ name, native: left, graphitix: right, delta, relative });
}

async function main() {
  const nativeBytes = fs.readFileSync(nativePath);
  const zip = await global.JSZip.loadAsync(nativeBytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith('data/sheets/') || !name.endsWith('/sheet.json')) continue;
    sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
  }
  const readJson = async name => zip.file(name)
    ? JSON.parse(await zip.file(name).async('string')) : null;
  const readText = async name => zip.file(name)
    ? zip.file(name).async('string') : null;
  const definitions = await analyses.discover({ document, sourceSheets, readJson, readText });
  const candidates = definitions.filter(definition =>
    definition.analysisClass === 'NONLINEAR_REGRESSION'
    && definition.settings?.modelId === 'doseResponse4pl'
  );
  const definition = requestedAnalysisId
    ? candidates.find(item => item.id === requestedAnalysisId)
    : candidates[0];
  assert.ok(definition, 'No stored-result nonlinear regression definition found');
  assert.equal(definition.settings?.equationName, 'Sigmoidal, 4PL, X is concentration');

  const errors = [];
  let importedRows = null;
  const imported = await global.Shared.tableImport.openFile({
    files: [Object.assign(new Blob([fs.readFileSync(nativePath)]), {
      name: path.basename(nativePath)
    })],
    dataset: {}
  }, {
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
  assert.equal(sourceTable?.dataFormat, 'y_replicates');
  const replicateCount = Number(sourceTable.replicatesCount) || 1;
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
  const models = oracle.content.models;
  const fields = [];
  let pointCount = 0;
  for (const modelEntry of Object.values(models)) {
    const datasetId = String(modelEntry?.id?.col?.uid || '');
    const datasetIndex = definition.datasetIds.indexOf(datasetId);
    assert.ok(datasetIndex >= 0, `Unknown native dataset ${datasetId}`);
    const label = modelEntry?.id?.col?.title || datasetId;
    const startColumn = 2 + (datasetIndex * replicateCount);
    const points = [];
    for (const row of importedRows.slice(1)) {
      const x = finite(row[1]);
      if (x === null) continue;
      for (let offset = 0; offset < replicateCount; offset += 1) {
        const y = finite(row[startColumn + offset]);
        if (y !== null) points.push({ x, y });
      }
    }
    assert.ok(points.length >= 4, `Not enough points for ${datasetId}`);
    pointCount += points.length;
    const initialValues = {
      bottom: initialValueForDataset(definition.settings.initialValues, 'Bottom', datasetId),
      top: initialValueForDataset(definition.settings.initialValues, 'Top', datasetId),
      IC50: initialValueForDataset(definition.settings.initialValues, 'IC50', datasetId),
      hillSlope: initialValueForDataset(definition.settings.initialValues, 'HillSlope', datasetId)
    };
    const fit = global.Shared.regressionTools.fitRegression(points, {
      modelId: 'doseResponse4pl',
      fitSpec: { alpha: 0.05, xScale: 'raw-concentration', initialValues }
    });
    assert.equal(fit.xScale, 'raw-concentration');
    const nativeModel = modelEntry.value;
    const nativeParameters = nativeModel.parameters || {};
    const nativeGoodness = nativeModel.goodnessOfFit || {};
    compareField(fields, `${label} Bottom`, nativeEstimate(nativeParameters.Bottom), fit.summary?.parameters?.Bottom);
    compareField(fields, `${label} Top`, nativeEstimate(nativeParameters.Top), fit.summary?.parameters?.Top);
    compareField(fields, `${label} IC50`, nativeEstimate(nativeParameters.IC50), fit.summary?.parameters?.IC50);
    compareField(fields, `${label} LogIC50`, nativeEstimate(nativeParameters.logIC50), fit.summary?.parameters?.LogIC50);
    compareField(fields, `${label} HillSlope`, nativeEstimate(nativeParameters.HillSlope), fit.summary?.parameters?.HillSlope);
    compareField(fields, `${label} SSE`, nativeScalar(nativeGoodness.ss), fit.metrics?.sse);
    compareField(fields, `${label} R2`, nativeScalar(nativeGoodness.r2), fit.metrics?.r2);
    compareField(fields, `${label} df`, nativeScalar(nativeGoodness.df), Number(fit.metrics?.sampleSize) - 4);
  }


  // Controlled entered-summary projection of the native parameter profile.
  // Use independent test observations (not the native result cache). The
  // original bundled Prism project is raw, not a summary-authored fixture.
  const controlled = structuredClone(definition);
  const source = controlled.nativeDescriptor.sourceTable;
  source.dataFormat = 'y_sd_n';
  const analysisSource = {sheetId:source.sheetId,datasetIds:source.datasetIds,xDatasetId:source.xDataSet};
  const schema = {layout:'xy',datasets:source.datasetIds.length,
    format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const reference = require('../__tests__/fixtures/summary-4pl-profile-oracle.json').cases;
  const groups = Object.values(reference).map(entry => entry.groups);
  assert.equal(groups.length,source.datasetIds.length);
  const matrix = [['X',...groups.flatMap((_entry,i)=>[`Series ${i+1}`,'',''])],
    ...groups[0].map(([x],row)=>[x,...groups.flatMap(group=>{
      const ys=group[row][1];const mean=ys.reduce((sum,y)=>sum+y,0)/ys.length;
      return [mean,Math.sqrt(ys.reduce((sum,y)=>sum+(y-mean)**2,0)/(ys.length-1)),ys.length];
    })])];
  const snapshot = {schema,matrix};
  const plan = (def=controlled, input=snapshot, component='scatter') => analyses.planXYOwnerImport({
    prismAnalyses:[def],analysisSource},component,input.matrix,input);
  const planned = plan();
  assert.equal(planned.batch?.status,'supported',JSON.stringify(planned.batch));
  assert.deepEqual(planned.batch.regression.controls,{regressionMode:'doseResponse4pl',fitMethod:'ols',
    doseResponseXScale:'raw-concentration',parameterConfidenceMethod:'profile-likelihood',showCI:false,showPI:false});
  assert.equal(planned.bridges.length,1);
  assert.equal(planned.batch.regression.observationCount,groups.flat(1).reduce((sum,[_x,ys])=>sum+ys.length,0));
  const bands = structuredClone(controlled);
  bands.nativeDescriptor.parameters.content.graph.curveBands.type='CONFIDENCE';
  assert.equal(plan(bands).batch.regression.controls.showCI,true);
  bands.nativeDescriptor.parameters.content.graph.curveBands.level=90;
  assert.notEqual(plan(bands).batch?.status,'supported');
  for(const mutate of [c=>{c.method.weighting.type='RELATIVE';},c=>{c.model.initialValues.Bottom[0].isAuto=false;},
    c=>{c.model.constraints.Bottom={type:'FIXED',value:1};},c=>{c.diagnostics.runsTest=true;},
    c=>{c.data.handleReplicatesAs='AVERAGE';},c=>{c.interpolation.enabled=true;}]){
    const invalid=structuredClone(controlled);mutate(invalid.nativeDescriptor.parameters.content);
    const rejected=plan(invalid);assert.notEqual(rejected.batch?.status,'supported');assert.equal(rejected.bridges.length,1);
  }
  const invalid=structuredClone(snapshot);invalid.matrix[1][0]=-1;
  assert.notEqual(plan(controlled,invalid).batch?.status,'supported');
  assert.notEqual(plan(controlled,snapshot,'line').batch?.status,'supported');
  const rawPlan=analyses.planXYOwnerImport(imported,'scatter',importedRows);
  assert.equal(rawPlan.batch?.status,'supported',JSON.stringify(rawPlan.batch));
  assert.deepEqual(rawPlan.batch.regression.controls,planned.batch.regression.controls);
  console.log('PASS native 4PL raw owner and controlled entered-summary owner, confidence bands and strict admission negatives');

  const maxRelative = Math.max(...fields.map(field => field.relative));
  const receipt = {
    schemaVersion: 1,
    runner: 'scripts/test-prism-analysis-4pl.cjs',
    sourceFile: path.resolve(nativePath),
    sourceHash: crypto.createHash('sha256').update(nativeBytes).digest('hex'),
    transport: path.extname(nativePath).slice(1).toLowerCase(),
    nativeAnalysisId: definition.id,
    analysisClass: definition.analysisClass,
    graphitixEngine: 'regression',
    status: 'numerically-matched',
    sourcePoints: pointCount,
    nativeResultRows: resultRows,
    fieldCount: fields.length,
    maxRelativeDelta: maxRelative,
    fields
  };
  if(receiptPath){
    fs.mkdirSync(path.dirname(path.resolve(receiptPath)), { recursive: true });
    fs.writeFileSync(path.resolve(receiptPath), `${JSON.stringify(receipt, null, 2)}\n`);
  }
  console.log(`PASS 4PL ${definition.id}: ${pointCount} source points, ${resultRows} native result rows, ${fields.length} fields, max relative delta ${maxRelative}`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
