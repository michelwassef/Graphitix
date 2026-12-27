describe('ROC explicit classification setup', () => {
  beforeEach(() => {
    jest.resetModules();
    global.Shared = {};
    global.Components = {};
    window.Shared = global.Shared;
    window.Components = global.Components;
    // ROC draw-queue normalization is intentionally owned by the shared lifecycle
    // contract. Load that owner instead of reintroducing a component-local fallback.
    require('../../js/shared/numericMoments.js');
    require('../../js/shared/componentLifecycle.js');
    require('../../js/shared/chartStyle.js');
    require('../../js/shared/cartesianAxisPresentation.js');
    require('../../js/components/roc.js');
  });

  function hooks(){
    return window.Components.roc.__testHooks;
  }

  test('physical ROC roles survive duplicate names, reordered outcome and dormant score columns',()=>{
    const roles={sourceIdentity:'source-a',outcomeColumnId:10,comparisonColumnIds:[12,11]};
    const evidence={sourceIdentity:'source-a',columnIds:[10,11,12],rowIds:[0,21,22]};
    const data=[['Same','Renamed outcome','Same'],[.7,0,.2],[.4,1,.8]];
    const projected=hooks().resolveAnalysisColumns(data,roles,evidence,[2,0,1]);
    expect(projected.labelIndex).toBe(1);
    expect(projected.scores).toEqual([12,11]);
    expect(projected.compareSelection).toBe('0,1');
    const signatureSource=hooks().signatureSource({data,roles,evidence,...projected,physicalRows:[0,1,2]});
    expect(signatureSource.data).toEqual([['Renamed outcome','Same','Same'],[0,.7,.2],[1,.4,.8]]);
    expect(signatureSource.roleContext).toEqual({sourceIdentity:'source-a',roleIdentity:'source-a',
      outcomeColumnId:10,scoreColumnIds:[12,11],rowIds:[0,21,22]});
    const signature=hooks().buildAnalysisSignature(signatureSource);
    expect(hooks().buildAnalysisSignature({...signatureSource,roleContext:{...signatureSource.roleContext,sourceIdentity:'source-b'}})).not.toBe(signature);
    expect(hooks().buildAnalysisSignature(JSON.parse(signature))).toBe(signature);
    const removed=hooks().resolveAnalysisColumns([['Same','Renamed outcome'],[.7,0]],roles,evidence,[2,0]);
    expect(removed.compareSelection).toBeNull();
    expect(hooks().resolveAnalysisColumns(data,roles,{...evidence,sourceIdentity:'source-b'},[2,0,1]).scoreColumns).toEqual([]);
    expect(hooks().resolveAnalysisColumns(data,roles,evidence,[2,1,1]).labelIndex).toBe(-1);
  });

  test('projected ROC roles use owner axes and signatures retain linked source lineage',()=>{
    const roles={sourceIdentity:'roc-owner',outcomeColumnId:31,comparisonColumnIds:null};
    const evidence={sourceIdentity:'linked-source',sourceRevision:9,roleIdentity:'roc-owner',roleRevision:4,
      columnIds:[null,null],roleColumnIds:[31,44],rowIds:[null,21,22]};
    const data=[['Class','Score'],['dead',.1],['alive',.8]];
    const projected=hooks().resolveAnalysisColumns(data,roles,evidence,[0,1]);
    expect(projected.labelIndex).toBe(0);
    expect(projected.scoreColumns).toEqual([1]);
    expect(projected.columnIds).toEqual([31,44]);
    const signatureSource=hooks().signatureSource({data,roles,evidence,...projected,physicalRows:[0,1,2]});
    expect(signatureSource.roleContext).toEqual({sourceIdentity:'linked-source',sourceRevision:9,
      roleIdentity:'roc-owner',outcomeColumnId:31,scoreColumnIds:[44],rowIds:[null,21,22]});
    expect(hooks().resolveAnalysisColumns(data,{...roles,sourceIdentity:'another-owner'},evidence,[0,1]).labelIndex).toBe(-1);
    expect(hooks().buildAnalysisSignature({...signatureSource,roleContext:{...signatureSource.roleContext,
      sourceRevision:10}})).not.toBe(hooks().buildAnalysisSignature(signatureSource));
  });

  test('empirical ROC variance includes joint ties without changing DeLong', () => {
    const pairs = hooks().buildCanonicalAnalysisPairs([0, 0, 1, 1], [0, 1, 1, 2],
      { positiveClass: 1, scoreDirection: 'higher' });
    const empirical = hooks().computeSingleAucInference(pairs, 0.05, 'normal-null',
      { aucVarianceMethod: 'hanley-mcneil-empirical', aucCiMethod: 'normal' });
    const delong = hooks().computeSingleAucInference(pairs, 0.05, 'normal-null',
      { aucVarianceMethod: 'delong', aucCiMethod: 'normal' });
    expect(empirical.auc).toBeCloseTo(7 / 8, 14);
    expect(empirical.se ** 2).toBeCloseTo(31 / 768, 14);
    expect(delong.se ** 2).toBeCloseTo(1 / 32, 14);
  });

  test('Wilson/Brown uses one-sided rare-tail limits and preserves the ordinary setting', () => {
    window.jStat = require('../../libs/jstat.min.js');
    const pairs = hooks().buildCanonicalAnalysisPairs(
      [...Array(55).fill(1), ...Array(45).fill(0)],
      [...Array(3).fill(1), ...Array(52).fill(0), ...Array(45).fill(0)],
      { positiveClass: 1, scoreDirection: 'higher' });
    const rows = hooks().buildThresholdMetricsTable(pairs, 0.05, 'wilson-brown');
    const cutoff = rows.find(row => row.tp === 3 && row.fp === 0);
    expect(cutoff.rateCiMethod).toBe('wilson-brown');
    expect(cutoff.sensitivityCi.low).toBeCloseTo(0.014867117221162789, 12);
    expect(hooks().createDurableState({ intervalSettings: { rateCiMethod: 'wilson-brown' } })
      .intervalSettings.rateCiMethod).toBe('wilson-brown');
  });

  test('Wilson/Brown retains Wilson at endpoints and handles small denominators', () => {
    window.jStat = require('../../libs/jstat.min.js');
    const pairs = hooks().buildCanonicalAnalysisPairs([1, 0, 1, 0], [3, 2, 1, 0],
      { positiveClass: 1, scoreDirection: 'higher' });
    const wilson = hooks().buildThresholdMetricsTable(pairs, 0.05, 'wilson');
    const hybrid = hooks().buildThresholdMetricsTable(pairs, 0.05, 'wilson-brown');
    for (const [index, row] of hybrid.entries()) {
      for (const [field, successes, total] of [
        ['sensitivityCi', row.tp, row.tp + row.fn], ['specificityCi', row.tn, row.tn + row.fp],
        ['ppvCi', row.tp, row.tp + row.fp], ['npvCi', row.tn, row.tn + row.fn]
      ]) {
        if (successes === 0 || successes === total) expect(row[field]).toEqual(wilson[index][field]);
      }
    }
    const mixed = hybrid.find(row => row.tp === 1 && row.fp === 1);
    // Poisson quantile for one success is -ln(1-alpha); both tails are reflected.
    expect(mixed.sensitivityCi.low).toBeCloseTo(-Math.log1p(-0.05) / 2, 12);
    expect(mixed.sensitivityCi.high).toBeCloseTo(1 + Math.log1p(-0.05) / 2, 12);
    const narrow = hooks().buildThresholdMetricsTable(pairs, 0.99, 'wilson-brown');
    expect(narrow.find(row => row.tp === 1 && row.fp === 1).sensitivityCi).toBeNull();
  });

  test('normalizes positive class 0 with lower-positive scores once', () => {
    const pairs = hooks().buildCanonicalAnalysisPairs(
      [0, 0, 1, 1],
      [0.1, 0.2, 0.8, 0.9],
      { positiveClass: 0, scoreDirection: 'lower' }
    );
    expect(pairs.map(pair => pair.label)).toEqual([1, 1, 0, 0]);
    expect(pairs.map(pair => pair.score)).toEqual([-0.1, -0.2, -0.8, -0.9]);
    expect(pairs.map(pair => pair.originalScore)).toEqual([0.1, 0.2, 0.8, 0.9]);
    expect(hooks().computeCurveMetric(pairs, 'roc')).toBe(1);
    expect(hooks().computeCurveMetric(pairs, 'pr')).toBe(1);

    const cutoff = hooks().selectYoudenThreshold(hooks().buildThresholdMetricsTable(pairs));
    expect(cutoff).toEqual(expect.objectContaining({ tp: 2, fp: 0, tn: 2, fn: 0, sensitivity: 1, specificity: 1 }));
    expect(hooks().originalThreshold(cutoff.threshold, 'lower')).toBeCloseTo(0.2, 12);
    expect(hooks().cutoffOperator('lower')).toBe('≤');
  });

  test('normalizes positive class 1 with higher-positive scores', () => {
    const pairs = hooks().buildCanonicalAnalysisPairs(
      [0, 0, 1, 1],
      [0.1, 0.2, 0.8, 0.9],
      { positiveClass: 1, scoreDirection: 'higher' }
    );
    const curve = hooks().buildRankedCurve(pairs, 'roc');
    expect(curve.metric).toBe(1);
    expect(curve.points.at(-1)).toEqual(expect.objectContaining({ x: 1, y: 1 }));
    expect(hooks().cutoffOperator('higher')).toBe('≥');
  });

  test('uses typed exact label matching', () => {
    const pairs = hooks().buildCanonicalAnalysisPairs(
      ['1', 1, '1', 1],
      [0.9, 0.8, 0.7, 0.6],
      { positiveClass: '1', scoreDirection: 'higher' }
    );
    expect(pairs.map(pair => pair.label)).toEqual([1, 0, 1, 0]);
  });

  test('excludes blank and non-numeric scores instead of coercing them to zero', () => {
    const pairs = hooks().buildCanonicalAnalysisPairs(
      [0, 1, 0, 1],
      ['', null, '0.25', 'bad'],
      { positiveClass: 1, scoreDirection: 'higher' }
    );
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toEqual(expect.objectContaining({ originalScore: 0.25, analysisScore: 0.25 }));
  });

  test('requires exactly two valid outcome classes and migrates legacy 0/1 to positive 1', () => {
    expect(hooks().resolveClassificationSetup([0, 1, 0], {}).positiveClass).toBe(1);
    expect(hooks().resolveClassificationSetup([0, 1, 2], {}).valid).toBe(false);
    expect(hooks().resolveClassificationSetup([null, '', 0, 1], {}).valid).toBe(true);
    expect(hooks().createDurableState({}).scoreDirection).toBe('higher');
  });

  test('does not reverse AUC below 0.5 and emits the required warning', () => {
    const pairs = hooks().buildCanonicalAnalysisPairs(
      [0, 0, 1, 1],
      [0.9, 0.8, 0.2, 0.1],
      { positiveClass: 1, scoreDirection: 'higher' }
    );
    const auc = hooks().computeCurveMetric(pairs, 'roc');
    expect(auc).toBe(0);
    expect(hooks().getAucDirectionWarning([{ auc }], 'roc')).toBe(
      'AUC is below 0.5. Verify the positive class and score direction. The curve was not automatically reversed.'
    );
  });

  test('classification settings participate in comparison signatures and durable snapshots', () => {
    const pairs = [{ label: 1, score: 1 }, { label: 0, score: 0 }];
    const base = { graphType: 'roc', pairsA: pairs, pairsB: pairs, positiveClass: 1, negativeClass: 0, scoreDirection: 'higher' };
    expect(hooks().buildCompareSignature(base)).not.toBe(
      hooks().buildCompareSignature({ ...base, positiveClass: 0, negativeClass: 1 })
    );
    expect(hooks().buildCompareSignature(base)).not.toBe(
      hooks().buildCompareSignature({ ...base, scoreDirection: 'lower' })
    );
    const analysisBase = { data: [[0, 0.1], [1, 0.9]], graphType: 'roc', positiveClass: 1, negativeClass: 0, scoreDirection: 'higher' };
    expect(hooks().buildAnalysisSignature(analysisBase)).not.toBe(
      hooks().buildAnalysisSignature({ ...analysisBase, positiveClass: 0, negativeClass: 1 })
    );
    expect(hooks().buildAnalysisSignature(analysisBase)).not.toBe(
      hooks().buildAnalysisSignature({ ...analysisBase, scoreDirection: 'lower' })
    );
    expect(hooks().createDurableState({ positiveClass: 0, negativeClass: 1, scoreDirection: 'lower' }))
      .toEqual(expect.objectContaining({ positiveClass: 0, negativeClass: 1, scoreDirection: 'lower' }));
  });

  test('analysis signatures ignore unused grid padding', () => {
    const base = {
      data: [['Label', 'Score'], [0, 0.1], [1, 0.9]],
      graphType: 'roc',
      positiveClass: 1,
      negativeClass: 0,
      scoreDirection: 'higher'
    };
    const padded = {
      ...base,
      data: [['Label', 'Score', null, null], [0, 0.1, null, null], [1, 0.9, null, null], [null, null, null, null]]
    };
    expect(hooks().buildAnalysisSignature(padded)).toBe(hooks().buildAnalysisSignature(base));
  });
  test('keeps manual auto-draw pending state separate from draw-publication runtime', () => {
    const durable = hooks().createDurableState({ drawPending: true });
    expect(durable).not.toHaveProperty('drawPending');

    const runtime = hooks().createDrawRuntime({
      scheduled: false,
      inProgress: false,
      pendingDrawOptions: { reason: 'legacy-pending-draw' }
    });
    expect(runtime).toEqual(expect.objectContaining({
      scheduled: false,
      inProgress: false,
      requestOptions: null,
      deferredOptions: null
    }));
    expect(runtime).not.toHaveProperty('pendingOptions');
    expect(hooks().mergeDrawOptions(
      { tabId: 'owner-a', viewOnly: false, reason: 'full-redraw' },
      { tabId: 'owner-a', viewOnly: true, reason: 'resize' }
    )).toMatchObject({ tabId: 'owner-a', viewOnly: false, reason: 'resize' });
    expect(hooks().mergeDrawOptions(
      { tabId: 'owner-a', renderImpact: 'layout', reason: 'legend-toggle' },
      { tabId: 'owner-a', renderImpact: 'analysis', reason: 'data-change' }
    )).toMatchObject({ renderImpact: 'analysis' });
    expect(hooks().mergeDrawOptions(null, null)).toBeNull();

    const deferred = hooks().createDrawRuntime({
      scheduled: false,
      inProgress: false,
      deferredOptions: { tabId: 'owner-a', viewOnly: false, reason: 'inactive-replay' }
    });
    expect(hooks().isDrawRuntimeSnapshotIdle(deferred)).toBe(true);
    expect(hooks().isDrawRuntimeCacheCurrent(deferred)).toBe(false);
    expect(hooks().isDrawRuntimeSnapshotIdle({ scheduled: true, inProgress: false })).toBe(false);
    expect(hooks().isDrawRuntimeSnapshotIdle({ scheduled: false, inProgress: true })).toBe(false);
  });

});
