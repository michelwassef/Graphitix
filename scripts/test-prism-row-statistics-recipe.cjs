'use strict';
// A source-only contract. The atlas fixture and independent native numeric
// oracles stay outside the distributable Graphitix program ZIP.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

global.window = global;
global.Shared = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file){
    file.arrayBuffer().then(result => this.onload({target: {result}}),
      error => this.onerror({target: {error}}));
  }
};
for(const name of ['hot','stats','boxStatsModel','dataViewPersistence',
  'dataTransforms','dataViews','prismSourceModel','prismBinary','linkedDatasets',
  'prismAnalyses','tableImport']) require(`../js/shared/${name}.js`);

const atlasRoot = process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!atlasRoot){
  console.error('Usage: node scripts/test-prism-row-statistics-recipe.cjs /path/to/extracted/Prism-compatibility-atlas-20261113');
  process.exit(2);
}
const project = path.join(atlasRoot, 'seeds/portfolio-rainbow-scatter/baseline.prism');
const readiness = require(path.join(atlasRoot,
  'decoding-production/row-column-recipe-readiness-20261115/readiness.json'));
const expectedHash = readiness.selectedProfile.originalSource.sha256;
const analysisId = readiness.selectedProfile.analysis.uid;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const approximately = (actual, expected) => {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < 1e-9,
    `${actual} differs from ${expected}`);
};

async function main(){
  const bytes = fs.readFileSync(project);
  assert.equal(hash(bytes), expectedHash, 'Do not silently substitute a different native fixture');
  const zip = await JSZip.loadAsync(bytes);
  const read = name => zip.file(name).async('string').then(JSON.parse);
  const nativeSheet = await read(`analyses/${analysisId}/sheet.json`);
  const nativeParameters = await read(`analyses/${analysisId}/parameters.json`);
  const errors = [];
  const imported = await Shared.tableImport.openFile({
    files: [Object.assign(new Blob([bytes]), {name: 'native-row-stats.prism'})], dataset: {}
  }, {suppressPrismBatch: true, prismAnalysisId: analysisId,
    onRows: rows => ({importedRows: rows}), onError: error => errors.push(String(error))});
  assert.deepEqual(errors, []);
  assert.equal(imported?.prismMeta?.adapter, 'box-grouped');
  const selected = imported.prismPreferredAnalysis;
  assert.equal(selected?.id, analysisId);
  assert.equal(selected?.settings?.type, 'rowStatistics');
  assert.equal(selected?.status, 'supported');
  assert.deepEqual(selected.nativeDescriptor.parameters, nativeParameters);
  assert.equal(selected.nativeDescriptor.sheet.uid, nativeSheet.uid);
  assert.equal(selected.nativeDescriptor.results, undefined);
  const raw = imported.importedRows;
  const binding = {
    dataSheetId: selected.sourceSheetIds[0],
    datasetIds: selected.nativeDescriptor.sourceTable.datasetIds,
    sourceCellMap: imported.prismMeta.prismSourceMap
  };
  const recipe = Shared.prismAnalyses.bindRowStatisticsSource(selected, binding, raw);
  assert.ok(recipe);
  assert.deepEqual(recipe.sourceColumnIndexes, [16,12,8,4,0],
    'Actual reversed visible dataset order is bound by UUID, not source index');
  const compute = (matrix, exclusions = null, spec = recipe) =>
    Shared.dataTransforms.applyTransform(matrix, spec, {sourceExclusions: exclusions});
  const expectedData = readiness.selectedProfile.numericOracle.baselineNativeOutput;
  const compare = (actual, expected) => {
    assert.equal(actual.ok, true, actual.error);
    assert.deepEqual(actual.data[0], ['Row title', 'Mean', 'SD', 'N']);
    assert.equal(actual.data.length, expected.length + 1);
    for(const [index, [label,mean,sd,n]] of expected.entries()){
      assert.equal(actual.data[index+1][0], label);
      approximately(actual.data[index+1][1], mean);
      approximately(actual.data[index+1][2], sd);
      assert.equal(actual.data[index+1][3], n);
    }
  };
  compare(compute(raw), expectedData);
  // Real Box imports pad to minRows=100; the Prism map must stay tied to
  // exactly its three source rows, without treating blank grid rows as data.
  const padded = structuredClone(raw);
  while(padded.length < 100) padded.push(Array(raw[0].length).fill(''));
  const paddedRecipe = Shared.prismAnalyses.bindRowStatisticsSource(selected, binding, padded);
  assert.deepEqual(paddedRecipe.sourceColumnIndexes, [16, 12, 8, 4, 0]);
  compare(compute(padded, null, paddedRecipe), expectedData);
  const foreignObservation = structuredClone(padded);
  foreignObservation[27][16] = 999;
  assert.equal(Shared.prismAnalyses.bindRowStatisticsSource(selected, binding, foreignObservation), null);
  assert.equal(compute(foreignObservation, null, paddedRecipe).ok, false,
    'Unmapped nonblank rows are schema changes, not ignored observations');
  const paddedColumn = padded.map(row => [...row, '']);
  paddedColumn[2][20] = 777;
  assert.equal(Shared.prismAnalyses.bindRowStatisticsSource(selected, binding, paddedColumn), null);
  const edited = structuredClone(raw);
  edited[2][16] = 175.5;
  compare(compute(edited), readiness.selectedProfile.numericOracle.recalculatedNativeOutput);
  assert.equal(compute(edited).data[1][1], 348.7,
    'Do not trust the stale native result for an edited source');

  for(const [mask, expectedN, expectedMean] of [
    [{cols: [16],rows: [],cells: []}, 4, (165+543+560+300)/4],
    [{cols: [16,17,18,19],rows: [],cells: []}, 4, (165+543+560+300)/4],
    [{cols: [],rows: [],cells: [[2,16]]}, 4, (165+543+560+300)/4]
  ]){
    const result = compute(raw, mask);
    assert.equal(result.ok, true, result.error);
    assert.equal(result.data[1][3], expectedN);
    approximately(result.data[1][1], expectedMean);
  }
  const categoryExcluded = compute(raw, {cols: [0,4,8,12,16],rows: [],cells: []});
  assert.equal(categoryExcluded.ok, false, 'N=0 must remain unavailable');
  assert.equal(compute(raw, {rows: [2],cols: [],cells: []}).ok, false);
  const missing = structuredClone(raw);
  missing[2][16] = '';
  assert.equal(compute(missing).ok, false, 'Blank included values must not be silently dropped');
  const malformed = structuredClone(raw);
  malformed[2][16] = 'not-a-number';
  assert.equal(compute(malformed).ok, false);
  const switchedHeaders = structuredClone(raw);
  switchedHeaders[0][16] = 'another source';
  assert.equal(compute(switchedHeaders).ok, false, 'Source schema changes invalidate the recipe');

  for(const [location, value] of [
    [['content','calc','statistics'],'MEDIAN'],
    [['content','graph','create'],true],
    [['content','data','scope'],'COLUMN'],
    [['content','options','confidenceLevel'],99],
    [['content','calc','otherActive'],true]
  ]){
    const modified = structuredClone(selected.nativeDescriptor);
    let current = modified.parameters;
    for(const key of location.slice(0,-1)) current = current[key];
    current[location.at(-1)] = value;
    const def = Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor: modified});
    assert.equal(def.status, 'unsupported', `${location.join('.')} should fail closed`);
  }
  const misbound = structuredClone(selected.nativeDescriptor);
  misbound.sourceTable.datasetIds.reverse();
  assert.equal(Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor: misbound}).status, 'unsupported');
  assert.equal(Shared.prismAnalyses.bindRowStatisticsSource(selected, {...binding, datasetIds:['foreign']},raw), null);

  function publish(manager, source){
    const result = compute(source, manager.getView('raw').exclusions);
    assert.equal(result.ok, true, result.error);
    const rawView = manager.getView('raw');
    return manager.publishComputedView({
      computationKey: `prism:row-statistics:${analysisId}`,
      title: 'Row statistics', data: result.data, sourceViewId: 'raw',
      transformSpec: recipe, transformOptions: {}, replayable: true,
      expectedSourceRevision: rawView.revision, shareExclusions: false,
      exclusions: null, summary: result.summary, activate: false
    });
  }
  const ownerA = Shared.dataViews.createManager({componentKey: 'box',initialData: raw});
  const ownerB = Shared.dataViews.createManager({componentKey: 'box',initialData: raw});
  const resultA = publish(ownerA, raw);
  const resultB = publish(ownerB, raw);
  assert.ok(resultA?.id && resultB?.id && ownerA !== ownerB,
    'View IDs are owner-local and may coincide without leaking data');
  ownerA.updateActiveData(edited);
  compare({ok:true,data:ownerA.getView(resultA.id).data},readiness.selectedProfile.numericOracle.recalculatedNativeOutput);
  assert.equal(ownerB.getView(resultB.id).data[1][1],343.6);
  ownerA.updateActiveExclusions({rows: [],cols: [16],cells: []});
  assert.equal(ownerA.getView(resultA.id).data[1][3],4);
  assert.equal(ownerB.getView(resultB.id).data[1][3],5);
  const stored = ownerA.serialize({includeData:true});
  stored.views = stored.views.map(view=>view.id===resultA.id
    ? {...view,data:[],sourceDataStale:true}:view);
  const reopened = Shared.dataViews.createManager({componentKey:'box',initialData: []});
  assert.ok(reopened.deserialize(stored,{fallbackData:edited,silent:true,activate:false}));
  assert.deepEqual(reopened.getView(resultA.id).data,ownerA.getView(resultA.id).data);
  assert.equal(reopened.getView(resultA.id).id,resultA.id);
  console.log('PASS native ROW_STATISTICS schema/UUID binding, independent 4-row numeric oracles, source/exclusion replay, two owners and DataViews restoration');
}
main().catch(error => {console.error(error.stack);process.exitCode=1;});
