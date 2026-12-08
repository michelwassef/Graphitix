'use strict';
// Source-owned parameter mapping is identical on fresh import, recovery and
// different component owners. Does not require GraphPad Prism or native results.
const assert = require('node:assert/strict');
global.window = global;
global.Components = {};
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
const analyses = global.Shared.prismAnalyses;
require('../js/components/roc.js');
const createRocState = global.Components.roc.__testHooks.createDurableState;

function nativeRocDefinition(confidenceMethod = 'WILSON'){
  const analysisId = 'native-roc-1';
  const tableId = 'native-table-1';
  const dataIds = ['control', 'patient'];
  const sheet = {
    uid: analysisId, analysisClass: 'ROC_CURVE',
    inputSheets: [{ uid: tableId }], inputDataSets: dataIds.map(uid => ({ uid }))
  };
  const parameters = {
    $id: 'analyses/roc_curve/parameters.schema.json',
    content: { data: { controlID: { col: { uid: 'control' } },
      patientID: { col: { uid: 'patient' } } },
    options: { confidenceMethod, confidenceLevel: 95 } }
  };
  return {
    id: analysisId, analysisClass: 'ROC_CURVE', engine: 'roc',
    sourceSheetIds: [tableId], datasetIds: dataIds.slice(), status: 'unsupported',
    // Deliberately forged legacy runtime settings must have no authority.
    settings: { test: 'roc', confidenceMethod: 'CLOPPER_PEARSON',
      confidenceLevel: 0.6, aucConfidenceMethod: 'normal', exactRecompute: true },
    nativeDescriptor: {
      uid: analysisId, sheet, parameters, inputSheets: [tableId],
      inputDatasets: dataIds.slice(), sourceTable: {
        sheetId: tableId, format: 'column', datasetIds: dataIds.slice()
      },
      results: { content: { aucTest: { area: 1, ci: { lower: 0.8, upper: 1 } } } },
      resultViews: [{ uid: 'result-view', dataCsv: '1,999999\n' }]
    }
  };
}

const fresh = nativeRocDefinition();
const sanitized = analyses.parameterOnlyDefinition(fresh);
assert.equal(sanitized.status, 'unsupported', 'No owner-execution claim');
assert.deepEqual(sanitized.settings, {
  test: 'roc', datasetIds: ['control', 'patient'], reportResultsAs: null,
  confidenceMethod: 'WILSON', confidenceLevel: 0.95, aucConfidenceMethod: 'normal'
});
assert.equal(sanitized.sourceColumnIndexes.length, 0, 'No stale physical indexes');
const bridged = analyses.createNativeAnalysisBridge(fresh);
assert.equal(bridged.status, 'parameter-mapped-not-executable');
assert.deepEqual(bridged.settings, sanitized.settings);
assert.deepEqual(analyses.parameterOnlyBridge(JSON.parse(JSON.stringify(bridged))), bridged);
assert.ok(!Object.hasOwn(bridged.nativeDescriptor, 'results'));
assert.ok(!('exactRecompute' in bridged.settings));
assert.ok(!Object.hasOwn(bridged.resultViews[0], 'dataCsv'));

const recovered = createRocState({ prismAnalysisBridges: [{
  analysisId: fresh.id, nativeDescriptor: fresh.nativeDescriptor, engine: 'roc',
  status: 'executable', sourceContentSignature: 'native-owner-content',
  settings: fresh.settings, nativeResultStatus: 'stored',
  resultFields: [{ path: 'auc', value: 999999 }]
}] });
assert.equal(recovered.prismAnalysisBridges.length, 1);
assert.deepEqual(recovered.prismAnalysisBridges[0].settings, sanitized.settings);
assert.equal(recovered.prismAnalysisBridges[0].status, 'parameter-mapped-not-executable');
assert.ok(!Object.hasOwn(recovered.prismAnalysisBridges[0], 'sourceContentSignature'));
assert.ok(!Object.hasOwn(recovered.prismAnalysisBridges[0], 'resultFields'));

const variants = [
  { name: 'unknown schema', update: def => { def.nativeDescriptor.parameters.$id = 'unknown/roc'; } },
  { name: 'extra active setting', update: def => { def.nativeDescriptor.parameters.content.options.newMethod = true; } },
  { name: 'swapped source UUID', update: def => { def.nativeDescriptor.sheet.inputDataSets.reverse(); } },
  { name: 'wrong source table', update: def => { def.nativeDescriptor.sourceTable.sheetId = 'another'; } },
  { name: 'wrong source table format', update: def => { def.nativeDescriptor.sourceTable.format = 'xy'; } },
  { name: 'missing source table', update: def => { delete def.nativeDescriptor.sourceTable; } },
  { name: 'unexpected data ID', update: def => { def.nativeDescriptor.parameters.content.data.patientID.col.uid = 'unknown'; } }
];
for(const { name, update } of variants){
  const def = nativeRocDefinition();
  update(def);
  const bridge = analyses.parameterOnlyBridge({
    analysisId: def.id, nativeDescriptor: def.nativeDescriptor,
    settings: def.settings, status: 'executable', engine: 'roc'
  });
  assert.equal(bridge.status, 'unsupported', name);
  assert.equal(bridge.settings, null, name);
  assert.equal(bridge.engine, null, name);
  const owner = createRocState({ prismAnalysisBridges: [bridge] });
  assert.equal(owner.prismAnalysisBridges[0].settings, null, name);
  assert.ok(owner.prismAnalysisBridges[0].nativeDescriptor.parameters,
    'Native parameters are retained for later support');
}

// Matching one of two native source columns is insufficient for binding a
// complete ROC analysis to an imported graph; a derived result-sheet view
// with both original UUIDs remains valid regardless of its display sheet ID.
assert.equal(analyses.createNativeAnalysisBridges([fresh], {
  sourceSheetId: 'native-table-1', sourceDatasetIds: ['control']
}).length, 0);
assert.equal(analyses.createNativeAnalysisBridges([fresh], {
  sourceSheetId: 'native-table-1', sourceDatasetIds: ['control', 'patient']
}).length, 1);
assert.equal(analyses.createNativeAnalysisBridges([fresh], {
  sourceSheetId: 'derived-result-sheet', sourceDatasetIds: ['control', 'patient']
}).length, 1);
const partialView = analyses.forTable([fresh], 'native-table-1', ['control']);
assert.equal(partialView.analyses[0].reason, 'projected-source-datasets-do-not-match');
assert.equal(analyses.createNativeAnalysisBridges(partialView.analyses, {
  sourceSheetId: 'native-table-1', sourceDatasetIds: ['control', 'patient']
}).length, 0, 'A previously rejected view projection cannot regain settings');

// Independent owner sessions must never share a mutable native parameter set.
const otherNative = nativeRocDefinition('CLOPPER_PEARSON');
const otherOwner = createRocState({ prismAnalysisBridges: [{
  nativeDescriptor: otherNative.nativeDescriptor, analysisId: otherNative.id,
  settings: otherNative.settings
}] });
assert.equal(otherOwner.prismAnalysisBridges[0].settings.confidenceMethod, 'CLOPPER_PEARSON');
assert.equal(recovered.prismAnalysisBridges[0].settings.confidenceMethod, 'WILSON');
otherOwner.prismAnalysisBridges[0].settings.confidenceLevel = 0.9;
assert.equal(recovered.prismAnalysisBridges[0].settings.confidenceLevel, 0.95);

console.log('PASS authoritative native ROC mapping, legacy restore, unknown-schema rejection, owner isolation, result stripping');
