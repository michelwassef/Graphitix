'use strict';
// Offline contract: Prism supplies parameters and dataset identity only.
// The normal Box statistics engine computes its report from included observations.
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
global.Components = {};
global.jStat = require('../libs/jstat.min.js');
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
const prism = require('../js/shared/prismAnalyses.js');
require('../js/components/box.js');

const ids = ['native-A', 'native-B'];
const sheetId = 'original-sheet';
const definition = {
  id: 'analysis-one',
  nativeDescriptor: {
    uid: 'analysis-one',
    sheet: {
      uid: 'analysis-one', analysisClass: 'T_TESTS_AND_NONPARAMETRIC',
      isAllDataAnalyzed: true,
      inputSheets: [{ uid: sheetId }],
      inputDataSets: ids.map(uid => ({ uid }))
    },
    parameters: {
      $id: 'analyses/two_sample_tests/parameters.schema.json',
      content: { experimentalDesign: 'MANN_WHITNEY_TEST', options: {
        pValueTailType: 'P_VALUE_TWO_TAILED', significanceLevel: 0.05,
        swapDirection: false
      } }
    },
    sourceTable: { sheetId, format: 'column', dataFormat: 'y_single', datasetIds: ids },
    inputSheets: [sheetId], inputDatasets: ids,
    // Untrusted values from a legacy .graph must never influence the result.
    results: { content: { pValue: 0, uStatistic: -999 } }
  },
  status: 'executable', engine: 'box', settings: { pValue: 0 }
};
const mapped = prism.parameterOnlyDefinition(definition);
assert.equal(mapped.status, 'supported');
assert.equal(mapped.engine, 'box');
assert.deepEqual(mapped.settings, {
  statsTest: 'nonparametric', statsPaired: false, statsMode: 'all',
  statsRunOmnibus: false, statsRunPairwise: true, statsTrendTest: false, statsCiAlternative: null,
  statsNonParametricVariant: 'mannWhitney', statsAlternative: 'two-sided',
  statsResamplingMode: 'exact', statsOutlierMode: 'none',
  statsCorrection: 'none', statsCorrectionExplicit: true,
  statsPostHoc: 'standard', statsCiLevel: 0.95, statsAdvancedOpen: true
});
assert.equal(prism.recomputeExactBoxOwnerSnapshot, undefined);
assert.equal(prism.recomputeExactBoxOwnerReport, undefined);
assert.equal(prism.bindExactBoxOwnerInput, undefined);
assert.ok(!('results' in mapped.nativeDescriptor));
const bridge = prism.createNativeAnalysisBridge(mapped);
assert.equal(bridge.status, 'parameter-mapped-not-executable');
assert.deepEqual(bridge.settings, mapped.settings);
assert.deepEqual(prism.parameterOnlyBridge(JSON.parse(JSON.stringify(bridge))), bridge);
assert.ok(!Object.hasOwn(bridge, 'parameterFields'),
  'Do not persist a second flattened copy of native parameter values');
const forgedSummary = prism.summarizeNativeAnalysis({ id: 'forged',
  status: 'supported', engine: 'box', settings: mapped.settings });
assert.equal(forgedSummary.status, 'unsupported');
assert.equal(forgedSummary.engine, null);
assert.equal(forgedSummary.settings, null);

const hooks = Components.box.__testHooks;
const rowsA = [
  ['Group A', 'Group B', 'Unrelated'],
  [1, 4, 99], [2, 5, 100], [3, 6, 101], [7, 8, 102]
];
const excludedA = { rows: [4], cols: [2], cells: [[2, 0]] };
const rowsB = [
  ['Group A', 'Group B', 'Unrelated'],
  [3, 4, 99], [5.5, 5, 100], [7, 6, 101], [9, 8, 102]
];
function tab(id, rows, exclusions){
  return { id, type: 'box', payload: { data: rows, exclusions },
    prismBinding: { dataSheetId: sheetId, datasetIds: ids } };
}
const tabA = tab('box-A', rowsA, excludedA);
const tabB = tab('box-B', rowsB, { rows: [], cols: [2], cells: [] });
const sessionA = hooks.normalizeOwnedState({ prismAnalyses: [mapped],
  prismImportedAnalysisId: mapped.id, stats: mapped.settings,
  selection: { selectedCols: [0, 1], colOrder: [0, 1] } }, tabA.id);
const sessionB = hooks.normalizeOwnedState({ prismAnalyses: [mapped],
  prismImportedAnalysisId: mapped.id, stats: mapped.settings,
  selection: { selectedCols: [0, 1], colOrder: [0, 1] } }, tabB.id);
assert.deepEqual(sessionA.prismAnalysisBridge.settings, mapped.settings);
assert.deepEqual(sessionB.prismAnalysisBridge.settings, mapped.settings);
const hydrationOwner={tabId:'hydrate-owner',state:hooks.normalizeOwnedState({prismAnalyses:[mapped],
  prismImportedAnalysisId:mapped.id,stats:mapped.settings},'hydrate-owner')};
hooks.commitSelectionState({selectedCols:[0,1]},hydrationOwner,{origin:'hydrate'});
assert.equal(hydrationOwner.state.prismImportedAnalysisId,mapped.id,
  'Hydrating the saved input selection is not a user change of analysis');
hooks.commitSelectionState({selectedCols:[0,2]},hydrationOwner);
assert.equal(hydrationOwner.state.prismImportedAnalysisId,null,
  'A genuine user input change still detaches native analysis identity');
// Recovered UI settings are independent Graphitix state: conflicting saved
// options must detach native equivalence, without erasing the source recipe.
// Imports must overwrite pre-existing outlier workflows through the ordinary
// Box session commit API, not by mutating an active-module mirror.
const preexisting = { tabId: 'preexisting', state: hooks.normalizeOwnedState({
  stats: { statsOutlierMode: 'grubbs', statsTrendTest: true }
}, 'preexisting') };
assert.equal(hooks.commitStatsState(mapped.settings, preexisting).changed, true);
assert.equal(preexisting.state.stats.statsOutlierMode, 'none');
for(const [key, expected] of Object.entries(mapped.settings)){
  assert.deepEqual(preexisting.state.stats[key], expected,
    `Canonical Prism option ${key} must reach the ordinary Box session`);
}

// Every ordinary editable inference option uses the same owner contract.
const otherOwner = { tabId: 'other-owner', state: hooks.normalizeOwnedState({}, 'other-owner') };
const otherSettingsBefore = structuredClone(otherOwner.state.stats);
const ordinaryOptions = {
  statsSphericityCorrection: 'greenhouse-geisser', statsTrendTest: true,
  statsNormalityMethod: 'dagostino', statsVarianceMethod: 'bartlett',
  statsDistributionDiagnostic: 'normal-vs-lognormal', statsCorrection: 'holm',
  statsCorrectionExplicit: true
};
assert.equal(hooks.commitStatsState(ordinaryOptions, preexisting).changed, true);
assert.equal(hooks.commitStatsState(ordinaryOptions, preexisting).changed, false);
const restoredOrdinary = hooks.normalizeOwnedState(JSON.parse(JSON.stringify(preexisting.state)), preexisting.tabId);
for (const [key, value] of Object.entries(ordinaryOptions)) {
  assert.deepEqual(restoredOrdinary.stats[key], value);
  assert.deepEqual(otherOwner.state.stats[key], otherSettingsBefore[key], key + ' must not leak');
}
assert.equal(hooks.commitStatsState({ unsupportedNativeResult: 1 }, preexisting).changed, false);
assert.equal(Object.hasOwn(preexisting.state.stats, 'unsupportedNativeResult'), false);

// The native definition is still available after the user changes a test or
// its input selection, but the active analysis must lose Prism equivalence.
const ownerA = { tabId: tabA.id, state: sessionA };
const ownerB = { tabId: tabB.id, state: sessionB };
assert.equal(hooks.commitStatsState({ statsAdvancedOpen: false }, ownerA).changed, true);
assert.equal(sessionA.prismImportedAnalysisId, mapped.id, 'Presentation options are not scientific parameters');
assert.equal(hooks.commitStatsState({ statsAlternative: 'greater' }, ownerA).changed, true);
assert.equal(sessionA.prismImportedAnalysisId, null);
assert.equal(sessionA.prismAnalysisBridge, null);
assert.equal(sessionA.prismAnalyses.length, 1);
assert.equal(sessionB.prismImportedAnalysisId, mapped.id, 'Other owners must not be modified');
assert.deepEqual(hooks.commitSelectionState({ selectedCols: [0, 1] }, ownerB),
  { selectedCols: [0, 1], selectionInitialized: true, columnIndexing: 'source-column-v1', colOrder: [0, 1] });
assert.equal(sessionB.prismImportedAnalysisId, mapped.id);
hooks.commitSelectionState({ selectedCols: [0, 2] }, ownerB);
assert.equal(sessionB.prismImportedAnalysisId, null);
assert.equal(sessionB.prismAnalysisBridge, null);
assert.equal(sessionB.prismAnalyses.length, 1);

const editedSettings = hooks.normalizeOwnedState({
  prismAnalyses: [mapped], prismImportedAnalysisId: mapped.id,
  stats: { ...mapped.settings, statsResamplingMode: 'asymptotic' },
  selection: { selectedCols: [0, 1] }
}, 'edited-owner');
assert.equal(editedSettings.prismImportedAnalysisId, null);
assert.equal(editedSettings.prismAnalysisBridge, null);
assert.equal(editedSettings.prismAnalyses.length, 1);
assert.equal(editedSettings.stats.statsResamplingMode, 'asymptotic',
  'A user-edited Graphitix test remains their test, not an imported Prism result');

function regularBoxModel(tab, owner){
  const included = hooks.getStatsMatrixForTab(tab, { tabId: tab.id });
  assert.deepEqual(included, Shared.hot.applyExclusionsToMatrix(tab.payload.data, tab.payload.exclusions));
  const linked = prism.forTable([mapped], sheetId, [...ids, 'unrelated']);
  assert.deepEqual(linked.preferred.sourceColumnIndexes, [0, 1]);
  assert.equal(prism.validateExactBoxInput(linked.preferred, tab.payload.data, tab.payload.exclusions), true);
  const selection = linked.preferred.sourceColumnIndexes.map(index => ({
    index, label: included[0][index],
    values: included.slice(1).map(row => row[index]).filter(Number.isFinite)
  }));
  const result = Shared.boxStatsModel.computeBoxStatsModel({
    mode: 'single', selection, ...owner.stats, statsAlpha: 0.05
  });
  assert.equal(result.ok, true);
  assert.equal(result.analysis.id, 'mannWhitney');
  assert.equal(result.pairs.length, 1);
  assert.equal(result.pairs[0].computationMethod, 'exact');
  assert.ok(Number.isFinite(result.pairs[0].stat));
  assert.ok(Number.isFinite(result.pairs[0].rawP));
  assert.ok(result.report && result.tables.length > 0);
  return result;
}
function ownerInputSignature(tab){
  const included = hooks.getStatsMatrixForTab(tab, { tabId: tab.id });
  const traces = hooks.getStatsTracesFromMatrix(included, { tabId: tab.id });
  return hooks.buildStatsSignature(traces);
}
const initialSignature = ownerInputSignature(tabA);
const exclusionEdit = structuredClone(tabA);
exclusionEdit.payload.exclusions = { rows: [], cols: [], cells: [[1, 0]] };
assert.notEqual(ownerInputSignature(exclusionEdit), initialSignature,
  'A source-cell exclusion changes the normal Box computation signature');
const sourceEdit = structuredClone(tabA);
sourceEdit.payload.data[3][0] = 200;
assert.notEqual(ownerInputSignature(sourceEdit), initialSignature,
  'A source observation edit changes the normal Box computation signature');
const resultA = regularBoxModel(tabA, sessionA);
const resultB = regularBoxModel(tabB, sessionB);
assert.equal(resultA.groupSummaries[0].n, 2);
assert.equal(resultA.groupSummaries[1].n, 3);
assert.notEqual(resultA.pairs[0].rawP, 0);
assert.notEqual(resultA.pairs[0].stat, resultB.pairs[0].stat);
const before = JSON.stringify(resultA);
tabB.payload.data[1][0] = 1000;
regularBoxModel(tabB, sessionB);
assert.equal(JSON.stringify(resultA), before, 'A second owner cannot mutate the first result');
const roundTripA = JSON.parse(JSON.stringify(sessionA));
assert.deepEqual(hooks.normalizeOwnedState(roundTripA, tabA.id).prismAnalysisBridge,
  sessionA.prismAnalysisBridge, 'Native parameters survive JSON recovery');
const unsupported = structuredClone(definition);
unsupported.nativeDescriptor.parameters.content.options.unknownOption = true;
assert.equal(prism.parameterOnlyDefinition(unsupported).settings, null);
assert.equal(prism.forTable([mapped], sheetId, ['native-A']).preferred, null,
  'A partial graph may not auto-configure a complete native analysis');
assert.equal(prism.validateExactBoxInput(prism.forTable([mapped], sheetId, ids).preferred,
  rowsA, { rows: [], cols: [], cells: [[1, 0]] }), true,
  'HOT cell coordinate pairs are accepted');
console.log('PASS C09 canonical parameter translation -> ordinary Box report, exclusions, legacy result rejection, owner isolation, JSON recovery');
