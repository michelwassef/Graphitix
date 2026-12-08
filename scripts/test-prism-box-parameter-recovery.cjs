'use strict';
// Dependency-free owner hydration regression. Prism result values must never
// influence Box's native analysis mapping or survive .graph serialization.
const assert = require('node:assert/strict');
global.window = global;
global.Components = {};
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
const analyses = global.Shared.prismAnalyses;
require('../js/components/box.js');
const normalize = global.Components.box.__testHooks.normalizeOwnedState;

const tableId = 'native-sheet-1';
const datasetIds = ['native-A', 'native-B'];
const nativeDescriptor = {
  uid: 'native-mann-whitney',
  sheet: {
    uid: 'native-mann-whitney', title: 'Original Mann–Whitney',
    analysisClass: 'T_TESTS_AND_NONPARAMETRIC', isAllDataAnalyzed: true,
    inputSheets: [{ uid: tableId }], inputDataSets: datasetIds.map(uid => ({ uid }))
  },
  parameters: {
    $id: 'analyses/two_sample_tests/parameters.schema.json',
    content: { experimentalDesign: 'MANN_WHITNEY_TEST',
      options: { pValueTailType: 'P_VALUE_TWO_TAILED', significanceLevel: 0.05, swapDirection: false },
      calc: { computeEffectSize: false } }
  },
  sourceTable: { sheetId: tableId, format: 'column', dataFormat: 'y_single', datasetIds: datasetIds.slice() },
  inputSheets: [tableId], inputDatasets: datasetIds.slice(),
  results: { content: { p: 0 } },
  resultViews: [{ uid: 'result-view-1', dataCsv: '999,999\n' }]
};
const selected = 'native-mann-whitney';
const nativeDefinition = { id: selected, nativeDescriptor };
const forgedBridge = {
  analysisId: selected, nativeDescriptor,
  settings: { test: 'parametric', resamplingMode: 'asymptotic', exactRecompute: true },
  status: 'executable', engine: 'box',
  numericalMatch: 'pass', nativeResultStatus: 'stored',
  resultFields: [{ path: 'p', value: 0 }], resultValueFieldCount: 1
};
const record = {
  prismAnalyses: [nativeDefinition],
  prismImportedAnalysisId: selected,
  prismAnalysisBridge: forgedBridge,
  selection: { selectedCols: [0, 1], colOrder: [0, 1] },
  stats: { statsTest: 'nonparametric', statsResamplingMode: 'exact' }
};
const ownerA = normalize(JSON.parse(JSON.stringify(record)), 'box-owner-A');
assert.equal(ownerA.tabId, 'box-owner-A');
assert.equal(ownerA.prismImportedAnalysisId, selected);
assert.equal(ownerA.prismAnalyses.length, 1);
assert.equal(ownerA.prismAnalyses[0].status, 'supported');
assert.equal(ownerA.prismAnalysisBridge.status, 'parameter-mapped-not-executable');
assert.equal(ownerA.prismAnalysisBridge.engine, 'box');
assert.equal(ownerA.prismAnalysisBridge.settings.statsResamplingMode, 'exact');
assert.ok(!Object.hasOwn(ownerA.prismAnalysisBridge, 'nativeResultStatus'));
assert.ok(!Object.hasOwn(ownerA.prismAnalysisBridge, 'resultFields'));
assert.ok(!Object.hasOwn(ownerA.prismAnalysisBridge, 'resultValueFieldCount'));
assert.ok(!Object.hasOwn(ownerA.prismAnalysisBridge.nativeDescriptor, 'results'));
assert.ok(!Object.hasOwn(ownerA.prismAnalysisBridge.resultViews[0], 'dataCsv'));
assert.equal(ownerA.stats.statsResamplingMode, 'exact');

const snapshot = JSON.parse(JSON.stringify(ownerA));
const reopened = normalize(snapshot, 'box-owner-A');
assert.deepEqual(reopened.prismAnalysisBridge, ownerA.prismAnalysisBridge,
  'Pure native settings must be identical after .graph JSON hydration');
assert.deepEqual(reopened.selection.selectedCols, [0, 1]);
const ownerB = normalize(JSON.parse(JSON.stringify(record)), 'box-owner-B');
assert.equal(ownerB.tabId, 'box-owner-B');
ownerB.prismAnalysisBridge.nativeDescriptor.parameters.content.options.significanceLevel = 0.02;
ownerB.prismAnalyses[0].nativeDescriptor.parameters.content.options.significanceLevel = 0.02;
assert.equal(ownerA.prismAnalysisBridge.nativeDescriptor.parameters.content.options.significanceLevel, 0.05,
  'Prism source parameters are isolated between same-component tab owners');
assert.equal(reopened.prismAnalysisBridge.nativeDescriptor.parameters.content.options.significanceLevel, 0.05);

const noInventory = normalize({ ...record, prismAnalyses: [] }, 'legacy-box-owner');
assert.equal(noInventory.prismImportedAnalysisId, selected,
  'A valid legacy bridge remains recoverable when the analysis inventory is absent');
assert.equal(noInventory.prismAnalysisBridge.status, 'parameter-mapped-not-executable');
assert.equal(noInventory.prismAnalyses.length, 1);

const unknown = JSON.parse(JSON.stringify(record));
unknown.prismAnalyses[0].nativeDescriptor.parameters.$id = 'analyses/unsupported/schema.json';
const invalid = normalize(unknown, 'invalid-box-owner');
assert.equal(invalid.prismImportedAnalysisId, null);
assert.equal(invalid.prismAnalysisBridge, null);
assert.ok(invalid.prismAnalyses[0].nativeDescriptor.parameters,
  'Unsupported native parameters are retained for future support');

const mismatch = normalize({ ...record, prismImportedAnalysisId: 'wrong-analysis' }, 'mismatch-owner');
assert.equal(mismatch.prismAnalysisBridge, null);
assert.equal(mismatch.prismImportedAnalysisId, null);
const repeated = normalize({ ...record, prismAnalyses: [nativeDefinition, nativeDefinition] }, 'duplicates-owner');
assert.equal(repeated.prismAnalysisBridge, null, 'Duplicate native analysis identities must not be selected');

const tampered = JSON.parse(JSON.stringify(record));
tampered.prismAnalysisBridge.nativeDescriptor.parameters.content.options.significanceLevel = 0.15;
const authoritative = normalize(tampered, 'authoritative-owner');
assert.equal(authoritative.prismAnalysisBridge.settings.statsResamplingMode, 'exact',
  'The source analysis inventory, not the stale bridge, determines computation options');
assert.equal(authoritative.prismAnalysisBridge.nativeDescriptor.parameters.content.options.significanceLevel, 0.05);

// A native recipe must load the same scientific settings regardless of the
// previous analysis. Use the actual owner commit path, not a copied model.
const hooks = global.Components.box.__testHooks;
const bound = analyses.forTable([analyses.parameterOnlyDefinition(nativeDefinition)], tableId, datasetIds).preferred;
assert.equal(bound.status, 'supported');
const clean = { tabId: 'recipe-clean', state: normalize({}, 'recipe-clean') };
const dirty = { tabId: 'recipe-dirty', state: normalize({}, 'recipe-dirty') };
hooks.commitStatsState({ statsNormalityMethod: 'anderson-darling', statsSeed: 123,
  statsMonteCarloIterations: 300, statsCustomPairs: [{ai: 1, bi: 0}], statsMode: 'custom',
  statsCiAlternative: 'less', statsRunOmnibus: true, statsRef: 1,
  statsReportPScientific: true, statsResultsTab: 'comparisons' }, dirty);
const beforeClean = JSON.parse(JSON.stringify(clean.state));
hooks.applyAnalysisRecipeSettings(dirty, bound);
assert.deepEqual(clean.state, beforeClean, 'Selecting a recipe must not change another owner');
hooks.applyAnalysisRecipeSettings(clean, bound);
const scientific = ({statsAdvancedOpen, statsResultsTab, statsReportPScientific, ...settings}) => settings;
assert.deepEqual(scientific(dirty.state.stats), scientific(clean.state.stats), 'A recipe must replace all scientific settings');
assert.deepEqual(dirty.state.selection.selectedCols, [0, 1]);
assert.equal(dirty.state.stats.statsReportPScientific, true);
assert.equal(dirty.state.stats.statsResultsTab, 'comparisons');
assert.equal(dirty.state.stats.statsCiAlternative, null);
assert.deepEqual(dirty.state.stats.statsCustomPairs, []);
assert.deepEqual(dirty.state.stats, normalize(JSON.parse(JSON.stringify(dirty.state)), 'recipe-dirty').stats);

console.log('PASS Box native definition authority, forged-result stripping, legacy recovery, selected-ID rejection, isolated owner sessions and deterministic recipe selection');

const reversedRecipe = analyses.forTable([analyses.parameterOnlyDefinition(nativeDefinition)], tableId, datasetIds.slice().reverse()).preferred;
assert.equal(reversedRecipe.status,'supported');
const contrastOwner = {tabId:'contrast-owner',state:normalize({},'contrast-owner')};
hooks.applyAnalysisRecipeSettings(contrastOwner,reversedRecipe);
assert.deepEqual(contrastOwner.state.stats.statsContrastColumns,[1,0]);
assert.deepEqual(hooks.resolveContrastColumns([0,1],contrastOwner.state.stats.statsContrastColumns),[1,0]);
assert.deepEqual(normalize(JSON.parse(JSON.stringify(contrastOwner.state)),contrastOwner.tabId).stats.statsContrastColumns,[1,0]);
assert.deepEqual(hooks.remapContrastColumns([1,0],index=>[2,0][index]),[0,2]);
assert.deepEqual(hooks.remapContrastColumns([1,0],index=>index===0?null:1),[]);
assert.deepEqual(hooks.resolveContrastColumns([0,2],[1,0]),[0,2]);
console.log('PASS ordinary ordered contrast, swapped source recipe, owner serialization and source-column remapping');

// Editing ordinary settings and inputs must retain the selected native UUID,
// without mutating its recipe or allowing another owner to inherit the edit.
const editable = {tabId:'editable-owner',state:normalize(JSON.parse(JSON.stringify(record)),'editable-owner')};
const originalRecipe = JSON.parse(JSON.stringify(editable.state.prismAnalysisBridge.nativeDescriptor));
hooks.commitStatsState({statsTest:'parametric',statsPaired:false},editable);
assert.equal(editable.state.prismImportedAnalysisId,selected);
assert.deepEqual(editable.state.prismAnalysisEdit,{schemaVersion:1,analysisId:selected});
assert.deepEqual(editable.state.prismAnalysisBridge.nativeDescriptor,originalRecipe);
hooks.commitSelectionState({selectedCols:[0,2]},editable);
assert.deepEqual(editable.state.selection.selectedCols,[0,2]);
const edited = normalize(JSON.parse(JSON.stringify(editable.state)),editable.tabId);
assert.equal(edited.prismImportedAnalysisId,selected);
assert.deepEqual(edited.prismAnalysisEdit,editable.state.prismAnalysisEdit);
assert.equal(edited.stats.statsTest,'parametric');
assert.deepEqual(edited.selection.selectedCols,[0,2]);
assert.deepEqual(edited.prismAnalysisBridge.nativeDescriptor,originalRecipe);
assert.equal(ownerA.prismAnalysisEdit,null);
assert.equal(ownerA.stats.statsTest,'nonparametric');
const forged = normalize({...JSON.parse(JSON.stringify(edited)),prismAnalysisEdit:{schemaVersion:1,analysisId:'foreign'}},'forged-edit');
assert.equal(forged.prismAnalysisEdit,null);
assert.equal(forged.prismImportedAnalysisId,null);
console.log('PASS identity-bound native edit intent, ordinary settings, source selection, serialization and owner isolation');
