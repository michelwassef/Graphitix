#!/usr/bin/env node
'use strict';
// Shared source/analysis batch contract. Real independent native oracles are
// checked by the companion parity scripts; joint/multi-Y variants below are
// explicitly synthetic parameter/source fixtures, NOT native Prism oracles.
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
global.FileReader = class {
  readAsArrayBuffer(file){ file.arrayBuffer().then(buffer => this.onload({target:{result:buffer}}),
    error => this.onerror(error)); }
};
for(const name of ['prismBinary','prismSourceModel','tableImport',
  'chartStyle','regression','prismAnalyses','componentLifecycle','dataTransforms']){
  require(`../js/shared/${name}.js`);
}
require('../js/shared/workspaceToolbar.js');
require('../js/components/line.js');
const atlas = process.argv[2];
if(!atlas) throw Error('Usage: node scripts/test-prism-xy-stat-batch-contract.cjs <extracted-atlas-root>');
const correlationFile = path.join(atlas, 'seeds/user-figure-pnas/baseline.prism');
const regressionFile = path.join(atlas, 'seeds/user-e-distances-copie/baseline.prism');
for(const file of [correlationFile, regressionFile]){
  if(!fs.existsSync(file)) throw Error(`Missing required authentic atlas fixture: ${file}`);
}
const clone = value => JSON.parse(JSON.stringify(value));
const planner = Shared.prismAnalyses;

async function importForClass(file, analysisClass, componentKey = 'scatter'){
  const bytes = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(bytes);
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sourceSheets = new Map();
  for(const name of Object.keys(zip.files)){
    if(name.startsWith('data/sheets/') && name.endsWith('/sheet.json')){
      sourceSheets.set(name.split('/')[2], JSON.parse(await zip.file(name).async('string')));
    }
  }
  const definitions = (await planner.discover({document, sourceSheets,
    readJson: async name => zip.file(name) ? JSON.parse(await zip.file(name).async('string')) : null
  })).filter(def => def.analysisClass === analysisClass && def.nativeDescriptor?.sourceTable?.format === 'xy');
  assert.ok(definitions.length, `Expected authentic native ${analysisClass} fixture`);
  const definition = definitions[0];
  let rows = null;
  const imported = await Shared.tableImport.openFile({
    files: [Object.assign(new Blob([bytes]), {name:path.basename(file)})], dataset:{}
  }, { componentKey, prismTableId: definition.sourceSheetIds[0], suppressPrismBatch:true,
    onRows: matrix => {rows = matrix; return {count:matrix.length};},
    onError: error => {throw Error(String(error));} });
  const bridges = planner.createNativeAnalysisBridges(imported.prismAnalyses, {
    analysisClasses:[analysisClass], sourceSheetId:imported.prismTableId,
    sourceDatasetIds:imported.prismSourceBinding.viewDatasetIds
  });
  assert.equal(bridges.length, 1);
  return {bridge:bridges[0], rows, binding:imported.prismSourceBinding,
    exclusions:imported.prismExclusions};
}

(async () => {
  const pearsonOrSpearman = await importForClass(correlationFile, 'CORRELATION');
  const nativeOLS = await importForClass(regressionFile, 'SIMPLE_LINEAR_REGRESSION');
  const args = {component:'scatter', rows:pearsonOrSpearman.rows,
    sourceBinding:pearsonOrSpearman.binding, exclusions:pearsonOrSpearman.exclusions};
  const nativeCorrelation = pearsonOrSpearman.bridge;
  const solo = planner.planNativeXYAnalysisBatch([nativeCorrelation],args);
  assert.equal(solo?.status, 'supported');
  assert.equal(solo.regression, null);
  assert.equal(solo.correlation.observationCount, 27);
  const originalXY = planner.resolveNativeXYOwnerObservations(nativeCorrelation,args);
  assert.equal(originalXY.version,1);
  assert.equal(originalXY.observationGroups.length,1);
  assert.equal(originalXY.observationGroups[0].observationCount,27);
  assert.equal(originalXY.completeSourceRowIndexes.length,27);
  assert.equal(originalXY.completeNativeRowIndexes.length,27);
  assert.equal(new Set(originalXY.completeNativeRowIndexes).size,27);
  assert.ok(originalXY.observationGroups[0].observations.every(item =>
    Number.isInteger(item.sourceRowIndex) && item.sourceRowIndex >= 0));
  assert.equal(originalXY.unitContractVersion, 1);
  assert.equal(originalXY.subjectIdentity, null,
    'A common source row does not prove biological subject pairing');
  assert.equal(originalXY.rowUnits.length, 27);
  assert.ok(originalXY.rowUnits.every(unit => unit.inputComplete && unit.sourceComplete
    && Object.keys(unit.datasets).length === 1));
  assert.deepEqual(originalXY.observationGroups[0].completeNativeRowIndexes,
    originalXY.completeNativeRowIndexes);

  // Real XY pairwise missingness: a Y value without X is an unmatched
  // observation, not grounds for discarding the entire analysis.
  const missingX = clone(args.rows);
  const xViewIndex = args.sourceBinding.sourceCellMap.sourceCells[1]
    .findIndex(cell => cell?.role === 'x');
  assert.ok(xViewIndex >= 0);
  missingX[2][xViewIndex] = '';
  const missingProjection = planner.resolveNativeXYOwnerObservations(nativeCorrelation,
    {...args, rows:missingX});
  assert.equal(missingProjection.observationGroups[0].observationCount,26);
  assert.equal(missingProjection.completeSourceRowIndexes.length,26);
  assert.equal(missingProjection.rowUnits.length,27,
    'A row missing X retains its original provenance without becoming an XY pair');
  assert.equal(missingProjection.rowUnits.filter(unit => unit.x === null).length,1);
  assert.equal(planner.planNativeXYCorrelation([nativeCorrelation],
    {...args,rows:missingX})?.observationCount,26);

  // Full-row provenance matters: a later cell's native UUID, original row,
  // or duplicate source-row assignment must not be accepted just because
  // the first data row maps correctly.
  const tamperCell = edit => {
    const sourceBinding = clone(args.sourceBinding);
    edit(sourceBinding.sourceCellMap);
    return planner.resolveNativeXYOwnerObservations(nativeCorrelation,
      {...args, sourceBinding});
  };
  assert.equal(tamperCell(map => {
    const laterY = map.sourceCells[3].find(cell => cell?.role === 'y');
    laterY.datasetUid = 'WRONG-NATIVE-UUID';
  }), null,'A later mismapped dataset must fail validation');
  assert.equal(tamperCell(map => {
    const laterY = map.sourceCells[3].find(cell => cell?.role === 'y');
    laterY.row = 999;
  }), null,'A later mismapped native row must fail validation');
  assert.equal(tamperCell(map => {
    const laterCells = map.sourceCells[3];
    for(const cell of laterCells){if(cell?.role === 'x' || cell?.role === 'y') cell.row = 0;}
    map.dataRows[2].sourceRow = 0;
  }),null,'Duplicate native source-row identity must fail validation');
  assert.equal(tamperCell(map => {
    map.sourceCells[3].find(cell => cell?.role === 'y').flags.push('EXCLUDED');
  }),null,'Later excluded source cells must not enter statistical observations');

  // Adapt the genuine native OLS *parameter schema* to the same actual XY
  // observation source. This constructs a controlled combination the atlas
  // does NOT contain; it never substitutes saved regression results.
  const combinedOLS = clone(nativeOLS.bridge);
  const source = nativeCorrelation.nativeDescriptor;
  const ols = combinedOLS.nativeDescriptor;
  ols.sourceTable = clone(source.sourceTable);
  ols.inputDatasets = clone(source.inputDatasets);
  ols.inputSheets = clone(source.inputSheets);
  ols.sheet.inputDataSets = clone(source.sheet.inputDataSets);
  ols.sheet.inputSheets = clone(source.sheet.inputSheets);
  ols.sheet.isAllDataAnalyzed = true;
  combinedOLS.sourceSheetIds = clone(nativeCorrelation.sourceSheetIds);
  combinedOLS.datasetIds = clone(nativeCorrelation.datasetIds);
  combinedOLS.analysisId = 'synthetic-ols-same-source';
  assert.ok(planner.planNativeXYLinearRegression([combinedOLS],args),
    'A native OLS parameter schema should bind to the synthetic same-source combination');
  const both = planner.planNativeXYAnalysisBatch([nativeCorrelation,combinedOLS],args);
  assert.equal(both?.status,'supported');
  assert.equal(both.analysisIds.length,2);
  assert.equal(both.regression.sourceDatasetId,both.correlation.sourceDatasetId);
  assert.equal(both.regression.observationCount,27);
  const opposite = planner.planNativeXYAnalysisBatch([combinedOLS,nativeCorrelation],args);
  assert.deepEqual(both,opposite,'Analysis order must not change the output');
  const forged = clone(nativeCorrelation);
  forged.nativeDescriptor.results = {content:{pValue:0,coefficient:1}};
  assert.deepEqual(planner.planNativeXYAnalysisBatch([forged,combinedOLS],args),both,
    'Forged Prism stored numerical results must never affect the plan');
  const differentCI = clone(nativeCorrelation);
  differentCI.nativeDescriptor.parameters.content.options.confidenceLevel = 90;
  const independent90 = planner.planNativeXYAnalysisBatch([combinedOLS,differentCI],args);
  assert.equal(independent90.status,'supported',
    'Independent regression/association confidence levels must remain separately executable');
  assert.deepEqual(independent90.inference,{
    regressionConfidenceLevel:95,associationConfidenceLevel:90
  });
  assert.equal(independent90.correlation.confidenceLevel,90);
  assert.equal(independent90.regression.confidenceLevel,95);
  const different99 = clone(nativeCorrelation);
  different99.nativeDescriptor.parameters.content.options.confidenceLevel = 99;
  assert.deepEqual(planner.planNativeXYAnalysisBatch([combinedOLS,different99],args).inference,{
    regressionConfidenceLevel:95,associationConfidenceLevel:99
  });
  const unsupportedOlsLevel = clone(combinedOLS);
  unsupportedOlsLevel.nativeDescriptor.parameters.content.graph.regressionLineBands.level = 90;
  assert.equal(planner.planNativeXYAnalysisBatch([nativeCorrelation,unsupportedOlsLevel],args).status,
    'unsupported', 'Unvalidated OLS confidence must block atomic execution');
  assert.equal(planner.planNativeXYAnalysisBatch([nativeCorrelation,nativeCorrelation],args).status,
    'ambiguous','Two correlations cannot silently share the same owner');
  const otherSource = clone(combinedOLS);
  otherSource.nativeDescriptor.sourceTable.xDataSet = 'wrong-X-uuid';
  assert.equal(planner.planNativeXYAnalysisBatch([nativeCorrelation,otherSource],args).status,
    'unsupported','Invalid OLS must block the entire correlation+OLS transaction');
  assert.equal(planner.planNativeXYAnalysisBatch([otherSource,nativeCorrelation],args).status,
    'unsupported','Invalid analyses must block the batch regardless of discovery order');
  const invalidCorrelation = clone(nativeCorrelation);
  invalidCorrelation.nativeDescriptor.parameters.content.options.confidenceLevel = 91;
  assert.equal(planner.planNativeXYAnalysisBatch([invalidCorrelation,combinedOLS],args).status,
    'unsupported','Invalid correlation must not silently execute a valid regression');
  assert.equal(planner.planNativeXYAnalysisBatch([combinedOLS,invalidCorrelation],args).status,
    'unsupported','Mixed-method validation must be order independent');

  // Multi-Y source contract. This is source projection only: no statistical
  // method is permitted to treat these observations as one pooled sample.
  const secondY = 'TEST-OTHER-Y-DATASET-UUID';
  const wider = clone(nativeCorrelation);
  wider.nativeDescriptor.sourceTable.datasetIds.push(secondY);
  const widerProjection = planner.resolveNativeXYOwnerObservations(wider,args);
  assert.equal(widerProjection.completeSourceRowIndexes,null,
    'Unprojected source Y values cannot establish complete-source rows');
  assert.equal(widerProjection.observationGroups.length,1,
    'Subset analysis must remain bound to exactly its declared Y dataset');
  assert.equal(planner.planNativeXYCorrelation([wider],args)?.observationCount,27,
    'Pairwise deletion may use a single Y dataset from a wider source');
  const completeRow = clone(wider);
  completeRow.nativeDescriptor.parameters.content.options.excludeIncompleteRows = true;
  assert.equal(planner.planNativeXYCorrelation([completeRow],args),null,
    'Complete-row policy must not ignore unprojected Y datasets');
  const multi = clone(wider);
  multi.nativeDescriptor.inputDatasets.push(secondY);
  multi.nativeDescriptor.sheet.inputDataSets.push(secondY);
  const binding = clone(args.sourceBinding);
  binding.viewDatasetIds.push(secondY);
  const sampleY = binding.sourceCellMap.sourceColumns.find(col => col.role === 'y');
  const nextY = {...clone(sampleY), datasetUid:secondY,
    physicalColumn:pearsonOrSpearman.rows[0].length};
  binding.sourceCellMap.sourceColumns.push(nextY);
  for(const cells of binding.sourceCellMap.sourceCells){
    const sample = cells.find(cell => cell?.role === 'y');
    cells.push(sample ? {...clone(sample), datasetUid:secondY} : null);
  }
  const rows = pearsonOrSpearman.rows.map((row,index) =>
    row.concat(index===0 ? ['Second Y'] : (index===2 ? [''] : [String(index)])));
  const multiArgs = {...args,rows,sourceBinding:binding};
  const groups = planner.resolveNativeXYOwnerObservations(multi,multiArgs);
  assert.equal(groups?.observationGroups.length,2);
  assert.deepEqual(groups.datasetIds,multi.nativeDescriptor.inputDatasets);
  assert.equal(groups.observationGroups[0].observationCount,27);
  assert.equal(groups.observationGroups[1].observationCount,26);
  assert.equal(groups.completeSourceRowIndexes.length,26);
  assert.equal(groups.rowUnits.length,27);
  assert.equal(groups.rowUnits.filter(unit => unit.sourceComplete === false).length,1);
  assert.equal(groups.subjectIdentity,null,
    'Aligned native XY rows are not proof of biological subject identity');
  assert.ok(groups.rowUnits.every(unit =>
    Object.keys(unit.datasets).length === 2
    && unit.datasets[multi.nativeDescriptor.inputDatasets[0]].length === 1
    && unit.datasets[secondY].length === 1));
  assert.equal(groups.observationGroups[1].completeNativeRowIndexes.length,26);
  assert.equal(groups.points,undefined,'Multi-Y observations must never be silently pooled');
  // Inspect a single analysis inside a wider *source* without claiming its
  // view can execute this method. The first Y is still the only target; the
  // second Y must be validated before source-wide complete cases are claimed.
  const readOnlySubset = planner.resolveNativeXYOwnerObservations(wider,
    {...multiArgs, projectionOnly:true});
  assert.equal(readOnlySubset?.observationGroups.length,1);
  assert.equal(readOnlySubset?.observationGroups[0].observationCount,27);
  assert.equal(readOnlySubset?.completeSourceRowIndexes.length,26);
  assert.equal(readOnlySubset?.rowUnits[1].sourceComplete,false);
  assert.equal(planner.resolveNativeXYOwnerObservations(wider,multiArgs),null,
    'A selected analysis inside a wider owner needs per-series execution settings');
  assert.equal(planner.planNativeXYCorrelation([wider],multiArgs),null,
    'Read-only source inspection must not authorize mixed owner calculations');
  assert.equal(planner.planNativeXYCorrelation([wider],
    {...multiArgs,projectionOnly:true}),null,
    'A read-only superset view cannot bypass the owner execution gate');
  const compact = planner.resolveNativeXYOwnerObservations(nativeCorrelation,
    {...args,includeRowUnits:false});
  assert.equal(compact.rowUnits,undefined,
    'Ordinary statistical recomputation must not materialize the full native row catalogue');
  assert.deepEqual(compact.points,originalXY.points);
  assert.equal(planner.planNativeXYCorrelation([multi],multiArgs),null);
  assert.equal(planner.planNativeXYLinearRegression([multi],multiArgs),null);
  assert.equal(planner.resolveNativeXYOwnerObservations(multi,args),null,
    'A partial view cannot claim a multi-input analysis');
  const badColumn = clone(binding);
  badColumn.sourceCellMap.sourceCells[1].at(-1).datasetUid = 'wrong-uuid';
  assert.equal(planner.resolveNativeXYOwnerObservations(multi,
    {...multiArgs,sourceBinding:badColumn}),null,
    'An invalid physical-cell UUID must fail closed');
  // Read-only subset validation must not trust the unselected source dataset
  // when asserting the source-wide missingness mask.
  assert.equal(planner.resolveNativeXYOwnerObservations(wider, {
    ...multiArgs,sourceBinding:badColumn,projectionOnly:true
  }),null);
  // The original source row, not its display position, is the stable input
  // identity: physically moving complete source rows must preserve this map.
  const shifted = clone(multiArgs);
  shifted.rows[2] = multiArgs.rows[3].slice();
  shifted.rows[3] = multiArgs.rows[2].slice();
  shifted.sourceBinding.sourceCellMap.sourceCells[2] = clone(
    multiArgs.sourceBinding.sourceCellMap.sourceCells[3]);
  shifted.sourceBinding.sourceCellMap.sourceCells[3] = clone(
    multiArgs.sourceBinding.sourceCellMap.sourceCells[2]);
  shifted.sourceBinding.sourceCellMap.dataRows[1] = clone(
    multiArgs.sourceBinding.sourceCellMap.dataRows[2]);
  shifted.sourceBinding.sourceCellMap.dataRows[2] = clone(
    multiArgs.sourceBinding.sourceCellMap.dataRows[1]);
  const moved = planner.resolveNativeXYOwnerObservations(multi,shifted);
  assert.ok(moved);
  assert.equal(moved.rowUnits[1].sourceRowIndex,groups.rowUnits[2].sourceRowIndex);
  assert.equal(moved.rowUnits[2].sourceRowIndex,groups.rowUnits[1].sourceRowIndex);
  const nativeOLSLine = await importForClass(regressionFile,'SIMPLE_LINEAR_REGRESSION','line');
  // Uniform multi-Y OLS: every analysis is independently source-bound;
  // the ordinary Line engine, not the importer, computes one fit per Y.
  // This is a controlled synthesis from authentic Prism OLS parameters, NOT
  // a native Prism multi-Y numerical oracle.
  const lineY2 = 'CONTROLLED-SECOND-OLS-Y-UUID';
  const lineFirst = clone(nativeOLSLine.bridge);
  lineFirst.nativeDescriptor.sourceTable.datasetIds.push(lineY2);
  const lineSecond = clone(lineFirst);
  lineSecond.analysisId = 'controlled-second-ols-analysis';
  lineSecond.nativeDescriptor.inputDatasets = [lineY2];
  lineSecond.nativeDescriptor.sheet.inputDataSets = [lineY2];
  const lineBinding = clone(nativeOLSLine.binding);
  const lineRows = clone(nativeOLSLine.rows);
  lineBinding.viewDatasetIds.push(lineY2);
  const oldYColumn = lineBinding.sourceCellMap.sourceColumns.find(col => col.role === 'y');
  assert.ok(oldYColumn);
  lineBinding.sourceCellMap.sourceColumns.push({ ...clone(oldYColumn), datasetUid: lineY2,
    physicalColumn: lineRows[0].length });
  const yColumnIndex = lineBinding.sourceCellMap.sourceCells[1].findIndex(cell => cell?.role === 'y');
  const xColumnIndex = lineBinding.sourceCellMap.sourceCells[1].findIndex(cell => cell?.role === 'x');
  assert.ok(yColumnIndex >= 0 && xColumnIndex >= 0);
  lineBinding.sourceCellMap.sourceCells.forEach(cells => {
    const yCell = cells[yColumnIndex];
    cells.push(yCell ? {...clone(yCell), datasetUid:lineY2} : null);
  });
  lineRows.forEach((row, index) => row.push(index === 0 ? 'Controlled Y2'
    : (index % 23 === 0 ? '' : String(Number(row[xColumnIndex]) * 2 + 7))));
  const lineMultiArgs = {component:'line',rows:lineRows,sourceBinding:lineBinding,
    exclusions:nativeOLSLine.exclusions};
  const lineMulti = planner.planNativeXYAnalysisBatch([lineSecond,lineFirst],lineMultiArgs);
  assert.equal(lineMulti?.status,'supported');
  assert.equal(lineMulti?.mode,'uniform-line-ols');
  assert.deepEqual(lineMulti.datasets.map(plan => plan.sourceDatasetId),
    lineBinding.viewDatasetIds,'Native source UUID order, not analysis discovery order, owns each fit');
  assert.equal(lineMulti.datasets[0].observationCount,
    planner.resolveNativeXYOwnerObservations(lineFirst,{
      ...lineMultiArgs,allowOwnedSubsetExecution:true,includeRowUnits:false
    }).points.length);
  assert.ok(lineMulti.datasets[1].observationCount < lineMulti.datasets[0].observationCount,
    'Missing Y2 must not remove independent Y1 observations');
  const lineModel = Components.line.__testHooks.build2dSeriesDataModel(lineRows, {replicates:1});
  assert.ok(lineModel.ok && lineModel.seriesWithData.length === 2,
    'Ordinary Line must recognize two independent Y series');
  const perSeries = Components.line.__testHooks.projectStatisticalSeries(lineModel.seriesWithData,'mean');
  assert.deepEqual(perSeries.map(item => item.points.filter(Boolean).length),
    lineMulti.datasets.map(plan => plan.observationCount),
    'Graphitix Line and Prism source-bound plans must use identical original observations');
  const fits = perSeries.map(entry => Shared.regressionTools.fitRegression(
    entry.points.filter(Boolean),{modelId:'linear',fitSpec:{alpha:0.05}}));
  assert.ok(fits.every(fit => fit?.summary && fit.metrics?.sampleSize >= 3));
  assert.ok(Math.abs(fits[1].summary.slope-2) < 1e-10);
  assert.ok(Math.abs(fits[1].summary.intercept-7) < 1e-10);
  assert.equal(fits[0].metrics.sampleSize,lineMulti.datasets[0].observationCount);
  const editedLine = clone(lineRows);
  editedLine[3][2] = Number(editedLine[3][2])+30;
  const editedSeries = Components.line.__testHooks.projectStatisticalSeries(
    Components.line.__testHooks.build2dSeriesDataModel(editedLine,{replicates:1}).seriesWithData,'mean');
  const editedFit = Shared.regressionTools.fitRegression(editedSeries[1].points.filter(Boolean),
    {modelId:'linear',fitSpec:{alpha:0.05}});
  assert.notEqual(editedFit.summary.slope,fits[1].summary.slope,
    'A Y2 source edit must change Y2 OLS without needing Prism numerical results');
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,lineSecond],lineMultiArgs).status,
    'supported','Reordering analysis definitions must not affect the result');
  assert.equal(planner.planNativeXYLinearRegression([lineFirst],lineMultiArgs),null,
    'Standalone native OLS must not claim a subset of a larger owner');
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst],lineMultiArgs).status,'unsupported',
    'Partial multi-Y analysis batches must not calculate unrequested datasets');
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,lineSecond],{
    ...lineMultiArgs,component:'scatter'
  }).status,'ambiguous','Scatter multi-Y execution is not yet certified');
  const duplicateY = clone(lineFirst);
  duplicateY.analysisId = 'duplicate-native-ols';
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,duplicateY],lineMultiArgs).status,
    'ambiguous','Two native OLS analyses for one Y cannot silently overwrite');
  const missingLine = clone(lineMultiArgs);
  missingLine.rows[4][2] = '';
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,lineSecond],missingLine).status,
    'supported','Missing Y data remain per-series, not a reason for cross-series pooling');
  const wrongLineMap = clone(lineMultiArgs);
  wrongLineMap.sourceBinding.sourceCellMap.sourceCells[4][2].datasetUid = 'WRONG';
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,lineSecond],wrongLineMap).status,
    'ambiguous','A bad second Y source cell must reject every OLS in the owner');
  const otherMode = clone(lineSecond);
  otherMode.nativeDescriptor.parameters.content.model.constrainLineToFixedPoint = true;
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,otherMode],lineMultiArgs).status,
    'ambiguous','A different native regression method must not be coerced to OLS');
  const mixedFamily = clone(nativeCorrelation);
  mixedFamily.analysisId = 'controlled-correlation-conflict';
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,lineSecond,mixedFamily],lineMultiArgs).status,
    'ambiguous','Multi-Y OLS and correlation require per-dataset inference ownership');
  const nonlinear = clone(lineFirst);
  nonlinear.analysisClass = 'NONLINEAR_REGRESSION';
  assert.equal(planner.planNativeXYAnalysisBatch([lineFirst,nonlinear],lineMultiArgs).status,
    'conflict','A native nonlinear fit must not silently overwrite an XY OLS import');
  assert.equal(planner.planNativeXYAnalysisBatch([nativeCorrelation,nonlinear],args).status,
    'conflict','Association+nonlinear conflict is rejected at the common boundary');
  console.log('PASS controlled independent multi-Y Line OLS, all source UUIDs, missingness and atomic conflicts');
  console.log('PASS authentic single-XY 27-observation source; controlled multi-Y row/UUID projection');
  console.log('PASS coherent correlation+OLS batch; independent confidence, duplicate analyses, forged results and incomplete source rejection');
})().catch(error => {console.error(error);process.exitCode=1;});
