'use strict';
// Execute authentic Prism t-test fixtures through the normal .prism importer.
// Native result JSON is an independent TEST ORACLE only: never passed to an
// importer, owner session, Graphitix worker, or statistical calculation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.window = global;
global.Shared = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file){
    file.arrayBuffer().then(result => this.onload({target:{result}}),
      error => this.onerror({target:{error}}));
  }
};
for(const name of ['hot','stats','boxStatsModel','dataViewPersistence',
  'dataTransforms','dataViews','prismSourceModel','prismBinary','linkedDatasets',
  'prismAnalyses','tableImport']) require(`../js/shared/${name}.js`);

const root = process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!root){
  console.error('Usage: node scripts/test-prism-stat-batch-native-parity.cjs <extracted-atlas-root>');
  process.exit(2);
}
const cases = Object.freeze([
  { fixture:'recipe-two-sample-unpaired-t-test', design:'UNPAIRED_T_TEST', key:'unpairedTTestModel', field:'unpairedTTest', method:'student-t' },
  { fixture:'recipe-two-sample-welch-t-test', design:'WELCH_T_TEST', key:'welchTTestModel', field:'welchTTest', method:'welch-t' },
  { fixture:'recipe-two-sample-paired-t-test', design:'PAIRED_T_TEST', key:'pairedTTestModel', field:'pairedTTest', method:'paired-t' }
]);
const nearly = (actual, expected, label, absolute = 2e-11) => {
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected), `${label} must be finite`);
  assert.ok(Math.abs(actual - expected) <= absolute + 2e-13 * Math.abs(expected),
    `${label}: Graphitix ${actual}, Prism ${expected}`);
};
const parseObservation = value => {
  if(value == null || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
};
function compute(source, def){
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def, source), true);
  const order = Shared.prismAnalyses.orderedNativeTwoSampleColumns(def);
  assert.equal(order.length, 2);
  const selection = order.map(index => {
    const values = [];
    const rowIndices = [];
    for(let row = 1; row < source.length; row++){
      const n = parseObservation(source[row]?.[index]);
      if(n != null){
        values.push(n);
        rowIndices.push(row);
      }
    }
    return { index, label:source[0][index], values, rowIndices };
  });
  const model = Shared.boxStatsModel.computeBoxStatsModel({
    mode:'single', selection, ...def.settings,
    statsParametricVariant:def.settings.statsPairwiseParametricVariant,
    statsAlpha:0.05
  });
  assert.equal(model?.ok, true, JSON.stringify(model?.error));
  assert.equal(model.pairs.length, 1);
  return model.pairs[0];
}

async function importedFixture(spec){
  const file = path.join(root, 'variants', spec.fixture, 'project.prism');
  const bytes = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(bytes);
  const read = name => zip.file(name).async('string').then(JSON.parse);
  const analysisPaths = Object.keys(zip.files).filter(name => /^analyses\/[^/]+\/parameters.json$/.test(name));
  const analyses = await Promise.all(analysisPaths.map(async name => {
    const uid = name.split('/')[1];
    return { uid, params:await read(name) };
  }));
  const candidates = analyses.filter(item => item.params?.content?.experimentalDesign === spec.design);
  assert.equal(candidates.length, 1, 'Select the NEW calculated analysis, not the original saved Mann–Whitney result');
  const { uid, params } = candidates[0];
  const sheet = await read(`analyses/${uid}/sheet.json`);
  const oracle = await read(`analyses/${uid}/results.json`);
  assert.equal(sheet.isCalculated, true);
  assert.equal(oracle.content?.status?.error, 'VALID');
  const nativeTest = oracle.content[spec.key][spec.field];
  assert.equal(nativeTest.status, 'VALID');
  const nativeEstimate = spec.design === 'PAIRED_T_TEST'
    ? oracle.content[spec.key].meanOfDifferences
    : oracle.content[spec.key].differenceOfMeans;
  const nativeInterval = spec.design === 'PAIRED_T_TEST'
    ? nativeEstimate.confidenceIntervalOfDifferences
    : nativeEstimate.confidenceIntervalOfDifference;
  const inputSheetId = sheet.inputSheets[0].uid;
  const errors = [];
  const imported = await Shared.tableImport.openFile({
    files:[Object.assign(new Blob([bytes]),{name:`${spec.fixture}.prism`})], dataset:{}
  }, {
    prismTableId:inputSheetId, prismAnalysisId:uid, suppressPrismBatch:true,
    onRows:rows => ({importedRows:rows}),
    onError:error => errors.push(String(error))
  });
  assert.deepEqual(errors, []);
  assert.equal(imported.prismMeta.adapter, 'box-single');
  assert.equal(imported.prismPreferredAnalysis?.id, uid);
  const def = imported.prismPreferredAnalysis;
  assert.equal(def.experimentalDesign, spec.design);
  assert.equal(def.status, 'supported');
  assert.deepEqual(def.nativeDescriptor.parameters, params);
  assert.equal(def.nativeDescriptor.results, undefined);
  assert.equal(def.nativeDescriptor.sourceTable.sheetId, inputSheetId);
  const matrix = imported.importedRows;
  const boundOrder = Shared.prismAnalyses.orderedNativeTwoSampleColumns(def);
  assert.deepEqual(boundOrder, [1,0], 'Prism swapDirection=true reverses the physical source-column order');
  const pair = compute(matrix, def);
  assert.equal(pair.computationMethod, spec.method);
  nearly(pair.stat, nativeTest.t, `${spec.design}.t`);
  nearly(pair.df, nativeTest.df, `${spec.design}.df`);
  nearly(pair.rawP, nativeTest.pValue.value, `${spec.design}.p`);
  nearly(pair.diff, spec.design === 'PAIRED_T_TEST' ? nativeEstimate.mean : nativeEstimate.difference,
    `${spec.design}.effect`);
  nearly(pair.ciLow, nativeInterval.lower, `${spec.design}.ciLow`);
  nearly(pair.ciHigh, nativeInterval.upper, `${spec.design}.ciHigh`);
  // Reopen derives the recipe from immutable native parameters; forged runtime
  // status, settings and physical column indexes cannot authorize a recipe.
  const descriptor = structuredClone(def.nativeDescriptor);
  const restored = Shared.prismAnalyses.parameterOnlyDefinition({ nativeDescriptor:descriptor });
  assert.equal(restored.status, 'supported');
  const rebound = Shared.prismAnalyses.forTable([restored], inputSheetId,
    def.nativeDescriptor.sourceTable.datasetIds, uid).preferred;
  assert.deepEqual(Shared.prismAnalyses.orderedNativeTwoSampleColumns(rebound), [1,0]);
  const swapped = structuredClone(def);
  swapped.nativeDescriptor.parameters.content.options.swapDirection = false;
  const noSwap = Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor: swapped.nativeDescriptor});
  assert.equal(noSwap.status, 'supported');
  const noSwapBound = Shared.prismAnalyses.forTable([noSwap], inputSheetId,
    def.nativeDescriptor.sourceTable.datasetIds,uid).preferred;
  assert.deepEqual(Shared.prismAnalyses.orderedNativeTwoSampleColumns(noSwapBound), [0,1]);
  nearly(compute(matrix,noSwapBound).diff,-pair.diff,`${spec.design}.signed reversal`);
  const edit = structuredClone(matrix);
  edit[1][boundOrder[0]] = Number(edit[1][boundOrder[0]]) + 14;
  const recomputed = compute(edit,def);
  assert.notEqual(recomputed.diff,pair.diff,'Source edit must calculate a fresh effect');
  const malformed = structuredClone(matrix);
  malformed[2][boundOrder[0]] = 'not-an-observation';
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,malformed),false);
  for(const [option, value] of [['significanceLevel',0.01],
    ['swapDirection','yes']]){
    const changed=structuredClone(descriptor);
    changed.parameters.content.options[option] = value;
    assert.equal(Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:changed}).status,
      'unsupported',`Unverified ${option} must fail closed`);
  }
  // One-sided Prism tests use a directional p-value and a two-sided CI.
  // Only the observed swapDirection=true profile is promoted by the native
  // one-sided fixture test; an unsupported direction is rejected on reopen.
  const oneTail = structuredClone(descriptor);
  oneTail.parameters.content.options.pValueTailType = 'P_VALUE_ONE_TAILED';
  const directional = Shared.prismAnalyses.parameterOnlyDefinition({ nativeDescriptor:oneTail });
  assert.equal(directional.status,'supported');
  assert.equal(directional.settings.statsAlternative,'greater');
  assert.equal(directional.settings.statsCiAlternative,'two-sided');
  oneTail.parameters.content.options.swapDirection = false;
  assert.equal(Shared.prismAnalyses.parameterOnlyDefinition({ nativeDescriptor:oneTail }).status,
    'unsupported','An unverified one-sided direction must fail closed');
  if(spec.design === 'PAIRED_T_TEST'){
    const missing = structuredClone(matrix);
    missing[1][boundOrder[0]] = '';
    assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,missing),false,
      'Unverified missing-pair policy must not silently remove a pair');
  }
  console.log(`${spec.design}: import, signed binding, Prism t/df/p/effect/CI parity, fresh edit, and strict rejection PASS`);
}
(async()=>{
  for(const spec of cases) await importedFixture(spec);
  console.log(`Native statistical parity: ${cases.length} independent calculated Prism analyses PASS`);
})().catch(error=>{ console.error(error.stack || error); process.exitCode=1; });
