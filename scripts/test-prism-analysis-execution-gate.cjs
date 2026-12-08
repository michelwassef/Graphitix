'use strict';
// Dependency-free, native-Prism-independent C09 regression. Do not use
// cached Prism statistics as inputs or execution eligibility evidence.
const assert = require('node:assert/strict');
const analyses = require('../js/shared/prismAnalyses.js');
const analysisId = 'native-analysis-1';
const sheetId = 'native-source-table-1';
const sourceDataSetIds = ['native-data-A', 'native-data-B'];
const sheet = {
  uid: analysisId, title: 'Mann–Whitney', analysisClass: 'T_TESTS_AND_NONPARAMETRIC',
  isAllDataAnalyzed: true, inputSheets: [{ uid: sheetId }],
  inputDataSets: sourceDataSetIds.map(uid => ({ uid }))
};
const parameters = {
  $id: 'analyses/two_sample_tests/parameters.schema.json',
  content: { experimentalDesign: 'MANN_WHITNEY_TEST',
    options: { pValueTailType: 'P_VALUE_TWO_TAILED', significanceLevel: 0.05, swapDirection: false },
    output: { significantDigitCount: 4,
      pValueStyle: { type: 'UNKNOWN', decimalDigitCount: 2147483647 } },
    calc: { computeEffectSize: false } }
};
const sourceSheets = new Map([[sheetId, {
  table: { format: 'column', dataFormat: 'y_single', dataSets: sourceDataSetIds.map(uid => ({ uid })) }
}]]);
const readJson = async path => {
  if(path.endsWith('/results.json')) throw Error('Runtime must not read native results');
  if(path.endsWith('/sheet.json')) return sheet;
  if(path.endsWith('/parameters.json')) return parameters;
  throw Error(`Unexpected Prism member ${path}`);
};
async function discoverWith(source = sourceSheets, nativeParameters = parameters){
  return analyses.discover({ document: { sheets: { analyses: [analysisId] } },
    sourceSheets: source, readJson: async path =>
      path.endsWith('/parameters.json') ? nativeParameters : readJson(path),
    readText: async () => { throw Error('No derived Prism CSV in runtime'); } });
}
(async () => {
  const originals = await discoverWith();
  assert.equal(originals.length, 1);
  const original = originals[0];
  assert.equal(original.status, 'supported');
  assert.deepEqual(original.nativeDescriptor.parameters.content.output, parameters.content.output,
    'Native presentation parameters remain preserved separately from Graphitix controls');
  assert.deepEqual(original.nativeDescriptor.sourceTable, {
    sheetId, format: 'column', dataFormat: 'y_single', datasetIds: sourceDataSetIds
  });
  const trusted = analyses.createNativeAnalysisBridge(original);
  assert.equal(trusted.status, 'parameter-mapped-not-executable',
    'Native settings alone cannot certify data eligibility or owner computation');
  assert.equal(trusted.engine, 'box');
  assert.ok(!Object.hasOwn(trusted, 'nativeResultStatus'));
  assert.ok(!Object.hasOwn(trusted.nativeDescriptor, 'results'));
  assert.equal(analyses.parameterOnlyBridge(JSON.parse(JSON.stringify(trusted))).status,
    'parameter-mapped-not-executable', 'Verified definition survives recovery without invented execution');

  // A legacy .graph cannot certify its own execution, even if it advertises
  // itself as supported/exact. The original native settings are the authority.
  for(const malformed of [
    { parameters: { $id: 'analyses/unknown/schema.json', content: {} } },
    { parameters: { ...parameters, content: { ...parameters.content,
      options: { ...parameters.content.options, swapDirection: true } } } },
    { sourceTable: { sheetId, format: 'xy', datasetIds: sourceDataSetIds } },
    { sourceTable: { sheetId, format: 'column', datasetIds: ['different-dataset'] } },
    { sheet: { ...sheet, isAllDataAnalyzed: false } },
    { sourceTable: { sheetId, format: 'column', datasetIds: [sourceDataSetIds[0], '', sourceDataSetIds[1]] } },
    { parameters: { ...parameters, content: { ...parameters.content,
      unknownSettingsGroup: { switchOn: true } } } },
    { parameters: { ...parameters, content: { ...parameters.content, output: true } } },
    { parameters: { ...parameters, content: { ...parameters.content, output: [] } } },
    { sheet: { ...sheet, inputDataSets: [{ uid: sourceDataSetIds[1] }, { uid: sourceDataSetIds[0] }] } }
  ]){
    const compromised = {
      ...original, status: 'supported', engine: 'box',
      nativeDescriptor: { ...original.nativeDescriptor, ...malformed,
        results: { content: { pValue: 0 } } }
    };
    const sanitized = analyses.parameterOnlyDefinition(compromised);
    assert.equal(sanitized.status, 'unsupported', 'Unverified native settings downgraded');
    assert.equal(analyses.createNativeAnalysisBridge(compromised).status,
      'unsupported', 'Bridge cannot inherit unverified stored settings');
    assert.equal(analyses.parameterOnlyBridge({
      analysisId, status: 'supported', engine: 'box', settings: original.settings,
      nativeDescriptor: compromised.nativeDescriptor,
      sourceSheetIds: original.sourceSheetIds, datasetIds: original.datasetIds
    }).status, 'unsupported');
    assert.ok(!Object.hasOwn(sanitized.nativeDescriptor, 'results'));
  }

  const forgedSettings = { ...original, settings: { ...original.settings, exactRecompute: true } };
  assert.equal(analyses.createNativeAnalysisBridge(forgedSettings).status,
    'parameter-mapped-not-executable', 'Untrusted execution hints are ignored; only native options matter');
  assert.ok(!('exactRecompute' in analyses.createNativeAnalysisBridge(forgedSettings).settings));
  const unknown = { id:'bogus', analysisClass:'ROC_CURVE', engine:'roc',
    status:'unsupported', settings:{test:'roc',exactRecompute:true},
    nativeDescriptor:{uid:'bogus',sheet:{analysisClass:'ROC_CURVE'},
      parameters:{$id:'analyses/unknown/schema.json',content:{options:{}}},
      inputDatasets:sourceDataSetIds} };
  assert.equal(analyses.parameterOnlyBridge(unknown).status,
    'unsupported', 'Unknown ROC schema cannot retain unverified runtime settings');
  assert.equal(analyses.parameterOnlyBridge(unknown).settings, null);
  const regression = { ...unknown, analysisClass:'NONLINEAR_REGRESSION',
    engine:'regression', status:'unsupported',
    settings:{test:'nonlinear-regression',exactRecompute:true} };
  assert.equal(analyses.createNativeAnalysisBridge(regression).status,
    'unsupported', 'Stored regression hints cannot certify an engine');

  const wrong = await discoverWith(sourceSheets, { ...parameters, content: {
    ...parameters.content, options: { ...parameters.content.options, unsupportedOption: true }
  } });
  assert.equal(wrong[0].status, 'unsupported');
  assert.equal(analyses.createNativeAnalysisBridge(wrong[0]).status, 'unsupported');
  const nonColumn = await discoverWith(new Map([[sheetId, {
    table: { format:'xy',dataSets:sourceDataSetIds.map(uid => ({uid})) }
  }]]));
  assert.equal(nonColumn[0].status, 'unsupported');
  const unsupportedOutput = await discoverWith(sourceSheets, { ...parameters, content: {
    ...parameters.content, output: { ...parameters.content.output, computationMode: 'unknown' }
  } });
  assert.equal(unsupportedOutput[0].status, 'unsupported',
    'Unknown native output flags are not treated as presentation defaults');
  console.log('PASS native parameter/UUID validation, supported MW recovery, forged status rejection, regression/ROC non-executable status');
})().catch(error => { console.error(error.stack || error); process.exitCode=1; });
