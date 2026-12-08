'use strict';

const prismAnalyses = require('../../js/shared/prismAnalyses.js');

// Prism's saved statistical answers are not part of imported Graphitix state.
// Original results may be consulted by separate offline numerical-oracle tests.
describe('Prism analysis parameter-only contract', () => {
  const nativeDefinition = (overrides = {}) => ({
    id: 'analysis-1',
    title: 'Original Prism analysis',
    analysisClass: 'SIMPLE_LINEAR_REGRESSION',
    sourceSheetIds: ['source-sheet'],
    datasetIds: ['raw-y'],
    engine: 'regression',
    settings: { test: 'linear-regression', modelId: 'linear' },
    status: 'unsupported',
    nativeDescriptor: {
      uid: 'analysis-1',
      sheet: { title: 'Original Prism analysis', analysisClass: 'SIMPLE_LINEAR_REGRESSION' },
      parameters: { $id: 'analyses/simple_linear_regression/parameters.schema.json',
        content: { data: { handleReplicatesAs: 'AVERAGE' }, calc: { confidenceLevel: 95 } } },
      source: { results: 'analyses/analysis-1/results.json',
        parameters: 'analyses/analysis-1/parameters.json' },
      inputSheets: ['source-sheet'],
      inputDatasets: ['raw-y'],
      results: { content: { Slope: 125, nativeP: 0.00001 } },
      resultViews: [{ uid: 'result-1', dataSheet: 'result-sheet',
        dataSetIds: ['fit-y'], xDataSet: 'fit-x',
        dataCsv: '123456,999999', observations: [{ value: 999999 }],
        matrix: [[99999]], dataSetMetadata: [{ nativeValue: 99999 }] }]
    },
    ...overrides
  });

  test('retains precise analysis parameters, source identities, and only result-view IDs', () => {
    const sanitized = prismAnalyses.parameterOnlyDefinition(nativeDefinition());
    expect(sanitized.id).toBe('analysis-1');
    expect(sanitized.datasetIds).toEqual(['raw-y']);
    expect(sanitized.nativeDescriptor.parameters.content.data.handleReplicatesAs).toBe('AVERAGE');
    expect(sanitized.nativeDescriptor).not.toHaveProperty('results');
    expect(sanitized.nativeDescriptor.resultViews).toEqual([{
      uid: 'result-1', locator: '', dataSheet: 'result-sheet',
      dataSetIds: ['fit-y'], xDataSet: 'fit-x'
    }]);
  });

  test('native result values never alter the executable bridge', () => {
    const original = nativeDefinition();
    const modified = nativeDefinition({ nativeDescriptor: {
      ...original.nativeDescriptor,
      results: { content: { Slope: -3e200, nativeP: 1 } },
      resultViews: [{ ...original.nativeDescriptor.resultViews[0],
        dataCsv: '1,-9999', matrix: [[-9999]], observations: [{ value: -9999 }] }]
    } });
    const bridge1 = prismAnalyses.createNativeAnalysisBridge(original);
    const bridge2 = prismAnalyses.createNativeAnalysisBridge(modified);
    expect(bridge1).toEqual(bridge2);
    expect(bridge1.status).toBe('unsupported');
    for (const field of ['numericalMatch', 'resultFields', 'resultViewDataCount',
      'nativeResultStatus', 'comparisonContract']) {
      expect(bridge1).not.toHaveProperty(field);
    }
    expect(bridge1.nativeDescriptor).not.toHaveProperty('results');
  });

  test('a legacy .graph bridge is stripped of cached statistics and result curves', () => {
    const old = { analysisId: 'legacy-analysis', analysisClass: 'ROC_CURVE',
      nativeDescriptor: nativeDefinition().nativeDescriptor, status: 'native-results-only',
      resultFields: [{ path: 'results.auc', value: 0.99 }],
      resultViews: [{ dataCsv: '1,2' }],
      nativeResultStatus: 'stored-result-fields',
      numericalMatch: 'numerically-matched',
      sourceContentSignature: 'raw-source-sha' };
    const sanitized = prismAnalyses.parameterOnlyBridge(old);
    expect(sanitized).not.toHaveProperty('sourceContentSignature');
    expect(sanitized).not.toHaveProperty('resultFields');
    expect(sanitized.resultViews).toHaveLength(1);
    expect(sanitized).not.toHaveProperty('nativeResultStatus');
    expect(sanitized).not.toHaveProperty('numericalMatch');
    expect(sanitized.nativeDescriptor).not.toHaveProperty('results');
    expect(sanitized).not.toHaveProperty('nativeCurveOverlays');
  });

  test('has no API that materializes saved native fitted-curve values', () => {
    expect(prismAnalyses.createNativeGraphCurveOverlays).toBeUndefined();
  });

  test('preserves analysis association by dataset ID, without demanding the source sheet', () => {
    const result = prismAnalyses.forTable([{
      id: 'result-analysis', status: 'unsupported',
      sourceSheetIds: ['original-sheet'], datasetIds: ['derived-result'], nativeDescriptor: {}
    }], 'derived-sheet', [null, { uid: 'derived-result' }]);
    expect(result.analyses).toHaveLength(1);
    expect(result.analyses[0].sourceColumnIndexes).toEqual([1]);
    expect(result.preferred).toBeNull();
  });

  test('legacy statistical answers do not convert unsupported parameters into a supported analysis', () => {
    const unsupported = nativeDefinition({ settings: null, status: 'unsupported' });
    const bridge = prismAnalyses.createNativeAnalysisBridge(unsupported);
    expect(bridge.status).toBe('unsupported');
    expect(bridge.settings).toBeNull();
    expect(bridge.nativeDescriptor.parameters).toEqual(unsupported.nativeDescriptor.parameters);
    const summary = prismAnalyses.summarizeNativeAnalysis(unsupported);
    expect(summary.nativeResultStatus).toBe('not-imported');
    expect(summary.resultFieldCount).toBe(0);
    expect(summary.resultValueFieldCount).toBe(0);
    expect(summary.resultViewCount).toBe(1);
  });

  test('changing genuine parameters changes the executable definition', () => {
    const base = nativeDefinition();
    const edited = nativeDefinition({ nativeDescriptor: {
      ...base.nativeDescriptor,
      parameters: { ...base.nativeDescriptor.parameters,
        content: { ...base.nativeDescriptor.parameters.content,
          calc: { confidenceLevel: 90 } } }
    } });
    const a = prismAnalyses.createNativeAnalysisBridge(base);
    const b = prismAnalyses.createNativeAnalysisBridge(edited);
    expect(a.nativeDescriptor.parameters).not.toEqual(b.nativeDescriptor.parameters);
  });
});

describe('Prism source-bound execution eligibility', () => {
  const sheetId = 'source-data-sheet';
  const dataIds = ['native-a', 'native-b'];
  const sheet = { analysisClass: 'T_TESTS_AND_NONPARAMETRIC',
    isAllDataAnalyzed: true, inputSheets: [{ uid: sheetId }],
    inputDataSets: dataIds.map(uid => ({ uid })) };
  const parameters = { $id: 'analyses/two_sample_tests/parameters.schema.json',
    content: { experimentalDesign: 'MANN_WHITNEY_TEST',
      options: { pValueTailType: 'P_VALUE_TWO_TAILED', swapDirection: false, significanceLevel: 0.05 },
      calc: { ciOfDifferenceBetweenMedians: false } } };
  const definition = () => ({ id: 'native-analysis', analysisClass: sheet.analysisClass,
    engine: 'box', status: 'supported', sourceSheetIds: [sheetId],
    datasetIds: dataIds.slice(), settings: { test: 'nonparametric', paired: false,
      mode: 'all', nonParametricVariant: 'mannWhitney', alternative: 'two-sided',
      resamplingMode: 'exact', datasetIds: dataIds.slice() },
    nativeDescriptor: { uid: 'native-analysis', sheet: JSON.parse(JSON.stringify(sheet)),
      parameters: JSON.parse(JSON.stringify(parameters)),
      inputSheets: [sheetId], inputDatasets: dataIds.slice(),
      sourceTable: { sheetId, format: 'column', dataFormat: 'y_single', datasetIds: dataIds.slice() } } });

  test('preserves a verified native recipe but does not claim the owner has computed results', () => {
    const parsed = definition();
    const bridge = prismAnalyses.createNativeAnalysisBridge(parsed);
    expect(prismAnalyses.parameterOnlyDefinition(parsed).status).toBe('supported');
    expect(bridge.status).toBe('parameter-mapped-not-executable');
    expect(bridge).not.toHaveProperty('nativeResultStatus');
    expect(prismAnalyses.parameterOnlyBridge(JSON.parse(JSON.stringify(bridge))).status)
      .toBe('parameter-mapped-not-executable');
  });

  test.each([
    { label: 'unsupported schema', mutate: d => { d.nativeDescriptor.parameters.$id = 'unknown/schema'; } },
    { label: 'reversed input dataset identity', mutate: d => {
      d.nativeDescriptor.sheet.inputDataSets.reverse();
    } },
    { label: 'noncolumn source', mutate: d => { d.nativeDescriptor.sourceTable.format = 'xy'; } },
    { label: 'unexpected option', mutate: d => {
      d.nativeDescriptor.parameters.content.options.extraFlag = true;
    } },
    { label: 'unsupported tail', mutate: d => {
      d.nativeDescriptor.parameters.content.options.pValueTailType = 'P_VALUE_ONE_TAILED';
    } }
  ])('rejects forged supported status with $label', ({ mutate }) => {
    const old = definition();
    expect(prismAnalyses.parameterOnlyDefinition(old).status).toBe('supported');
    mutate(old);
    old.nativeDescriptor.results = { content: { maliciousP: 0 } };
    const normalized = prismAnalyses.parameterOnlyDefinition(old);
    expect(normalized.status).toBe('unsupported');
    expect(normalized.nativeDescriptor).not.toHaveProperty('results');
    expect(prismAnalyses.createNativeAnalysisBridge(old).status)
      .toBe('unsupported');
    const restored = prismAnalyses.parameterOnlyBridge({ analysisId: old.id,
      status: 'executable', engine: old.engine, settings: old.settings,
      nativeDescriptor: old.nativeDescriptor, datasetIds: old.datasetIds,
      sourceSheetIds: old.sourceSheetIds });
    expect(restored.status).toBe('unsupported');
    expect(restored).not.toHaveProperty('nativeResultStatus');
  });

  test('untrusted regression exactRecompute flag cannot declare executable', () => {
    const regression = definition();
    regression.analysisClass = 'NONLINEAR_REGRESSION';
    regression.engine = 'regression';
    regression.status = 'unsupported';
    regression.settings = { test: 'nonlinear-regression', exactRecompute: true };
    regression.nativeDescriptor.sheet = { analysisClass: 'NONLINEAR_REGRESSION' };
    regression.nativeDescriptor.parameters = {
      $id: 'analyses/nonlinear_regression/parameters.schema.json', content: {}
    };
    expect(prismAnalyses.createNativeAnalysisBridge(regression).status)
      .toBe('unsupported');
  });
});

describe('Prism recovered ROC parameter authority', () => {
  const descriptor = () => ({
    uid: 'analysis-roc',
    sheet: { analysisClass: 'ROC_CURVE', inputSheets: [{ uid: 'native-sheet' }],
      inputDataSets: [{ uid: 'control' }, { uid: 'patient' }] },
    parameters: { $id: 'analyses/roc_curve/parameters.schema.json',
      content: { data: { controlID: { col: { uid: 'control' } },
        patientID: { col: { uid: 'patient' } } },
      options: { confidenceMethod: 'WILSON', confidenceLevel: 95 } } },
    inputSheets: ['native-sheet'], inputDatasets: ['control', 'patient'],
    sourceTable: { sheetId: 'native-sheet', format: 'column', datasetIds: ['control', 'patient'] }
  });

  test('uses native parameters, never forged legacy ROC runtime settings', () => {
    const restored = prismAnalyses.parameterOnlyBridge({ analysisId: 'analysis-roc',
      nativeDescriptor: descriptor(), status: 'executable', engine: 'roc',
      settings: { test: 'roc', confidenceMethod: 'CLOPPER_PEARSON',
        confidenceLevel: 0.6, exactRecompute: true },
      resultFields: [{ path: 'auc', value: 999 }] });
    expect(restored.status).toBe('parameter-mapped-not-executable');
    expect(restored.settings.confidenceMethod).toBe('WILSON');
    expect(restored.settings.confidenceLevel).toBe(0.95);
    expect(restored.settings).not.toHaveProperty('exactRecompute');
    expect(restored).not.toHaveProperty('resultFields');
  });

  test.each(['unknown-schema', 'missing-source', 'reordered-inputs', 'unexpected-option'])(
    'retains but does not apply $type', type => {
    const native = descriptor();
    if(type === 'unknown-schema') native.parameters.$id = 'analyses/unknown/schema.json';
    if(type === 'missing-source') native.sourceTable.sheetId = 'other-sheet';
    if(type === 'reordered-inputs') native.sheet.inputDataSets.reverse();
    if(type === 'unexpected-option') native.parameters.content.options.unknownMethod = true;
    const restored = prismAnalyses.parameterOnlyBridge({ analysisId: native.uid,
      nativeDescriptor: native, status: 'executable', engine: 'roc',
      settings: { test: 'roc', confidenceMethod: 'WILSON' } });
    expect(restored.status).toBe('unsupported');
    expect(restored.settings).toBeNull();
    expect(restored.nativeDescriptor.parameters).toBeDefined();
  });
});
