describe('ROC statistical standardization', () => {
  beforeEach(() => {
    jest.resetModules();
    global.Shared = {};
    global.Components = {};
    window.Shared = global.Shared;
    window.Components = global.Components;
    const jStatModule = require('jstat');
    const jStat = jStatModule?.jStat || jStatModule;
    global.jStat = jStat;
    window.jStat = jStat;
    require('../../test-support/componentTestBootstrap.js').loadComponentTestBootstrap('roc');
  });

  function referencePairs() {
    const rows = [
      ...Array.from({ length: 17 }, (_, index) => [1, 20 - index]),
      [0, 3],
      [1, 2],
      [1, 1],
      [1, -1.739706],
      [0, -2],
      [1, -3],
      ...Array.from({ length: 9 }, (_, index) => [0, -4 - index])
    ];
    return rows.map(([label, score], observationIndex) => ({ label, score, observationIndex }));
  }

  test('matches the reference AUC, logit DeLong interval, exact Mann–Whitney p value, and Youden cutoff', () => {
    const hooks = window.Components.roc.__testHooks;
    const pairs = referencePairs();
    const inference = hooks.computeSingleAucInference(pairs, 0.05, 'auto');
    const threshold = hooks.selectYoudenThreshold(hooks.buildThresholdMetricsTable(pairs));

    expect(hooks.computeCurveMetric(pairs, 'roc')).toBeCloseTo(0.9783549783549783, 14);
    expect(inference.auc).toBeCloseTo(0.9783549783549783, 14);
    expect(inference.se).toBeCloseTo(0.0204428, 6);
    expect(inference.ciLow).toBeCloseTo(0.8720314289050685, 12);
    expect(inference.ciHigh).toBeCloseTo(0.9966756572188933, 12);
    expect(inference.pValue).toBeCloseTo(2.945177535301828e-7, 14);
    expect(inference.pMethod).toBe('exact Mann–Whitney');
    expect(inference.mannWhitneyU).toBe(226);
    expect(threshold.threshold).toBeCloseTo(-1.739706, 6);
    expect(threshold.sensitivity).toBeCloseTo(20 / 21, 14);
    expect(threshold.specificity).toBeCloseTo(10 / 11, 14);
    expect(threshold.youden).toBeCloseTo((20 / 21) + (10 / 11) - 1, 14);
  });


  test('empirical Hanley–McNeil variance and uncorrected normal null are independent ordinary ROC options', () => {
    const h = window.Components.roc.__testHooks;
    const pairs = referencePairs();
    const positives = pairs.filter(p => p.label === 1), negatives = pairs.filter(p => p.label === 0);
    const m = positives.length, n = negatives.length;
    const k = (p, q) => p.score > q.score ? 1 : p.score === q.score ? 0.5 : 0;
    const placementsP = positives.map(p => negatives.reduce((s,q) => s+k(p,q),0)/n);
    const placementsN = negatives.map(q => positives.reduce((s,p) => s+k(p,q),0)/m);
    const A = placementsP.reduce((s,v) => s+v,0)/m;
    const Q1 = placementsN.reduce((s,v) => s+v*v,0)/n;
    const Q2 = placementsP.reduce((s,v) => s+v*v,0)/m;
    const oracleVariance = (A*(1-A)+(m-1)*(Q1-A*A)+(n-1)*(Q2-A*A))/(m*n);
    const ordinary = h.computeSingleAucInference(pairs,0.1,'normal-null',
      {aucCiMethod:'normal',aucVarianceMethod:'hanley-mcneil-empirical'});
    expect(ordinary.variance).toBeCloseTo(oracleVariance,14);
    expect(ordinary.se).toBeCloseTo(0.021295504546257227,14);
    expect(ordinary.ciLow).toBeCloseTo(0.9433269904643057,12);
    expect(ordinary.pValue).toBeCloseTo(1.1641503497055381e-5,13);
    expect(ordinary.pMethod).toBe('normal AUC null, no tie or continuity correction');
    expect(ordinary.varianceMethod).toBe('hanley-mcneil-empirical');
    const delong = h.computeSingleAucInference(pairs,0.1,'normal-null',{aucCiMethod:'normal'});
    expect(delong.pValue).toBe(ordinary.pValue);
    expect(delong.se).not.toBe(ordinary.se);
    expect(h.describeAucIntervals([{aucCiMethod:'normal',aucVarianceMethod:ordinary.varianceMethod}],90))
      .toContain('normal-approximation Hanley–McNeil (empirical Q)');
    expect(h.buildSingleCurveSignature({singleRocPMethod:'normal-null'}))
      .not.toBe(h.buildSingleCurveSignature({singleRocPMethod:'auto'}));
  });

  test('complete separation retains an unavailable DeLong CI and reports population uncertainty', () => {
    const hooks = window.Components.roc.__testHooks;
    const pairs = [
      { label: 1, score: 4 }, { label: 1, score: 3 },
      { label: 0, score: 2 }, { label: 0, score: 1 }
    ];
    for(const sign of [1, -1]){
      const inference = hooks.computeSingleAucInference(pairs.map(pair => ({ ...pair, score: sign * pair.score })));
      expect(inference).toMatchObject({ auc: sign === 1 ? 1 : 0, se: 0, ciLow: null, ciHigh: null });
      const stat = { name: 'Separated', auc: inference.auc, aucSe: inference.se, aucCiLow: inference.ciLow, aucCiHigh: inference.ciHigh };
      expect(hooks.getAucCiWarnings([stat])).toEqual([expect.stringContaining('zero estimated variance')]);
      expect(hooks.getAucCiWarnings([stat], 'pr')).toEqual([]);
      const summary = hooks.buildFigureSummary([stat]);
      const rows = summary.sections.find(section => section.key === 'results').rows;
      expect(rows[0].valueParts.join('')).toContain('CI unavailable');
      expect(rows[0].valueParts.join('')).not.toContain('CI [');
      expect(rows[0].valueParts.join('')).not.toContain('U =');
      expect(summary.sections.find(section => section.key === 'diagnostics').rows).toContainEqual(
        expect.objectContaining({ label: 'AUC CI limitation', value: expect.stringContaining('population uncertainty') })
      );
    }
    // Exactly one discordant comparison among 50 x 50 positive-negative comparisons.
    const nearPairs = [
      ...Array.from({ length: 49 }, (_, i) => ({ label: 0, score: i })),
      { label: 1, score: 49 }, { label: 0, score: 50 },
      ...Array.from({ length: 49 }, (_, i) => ({ label: 1, score: 51 + i }))
    ];
    const near = hooks.computeSingleAucInference(nearPairs);
    expect(near.auc).toBeCloseTo(0.9996, 14);
    expect(near.auc.toFixed(3)).toBe('1.000');
    expect(near.ciLow).toBeLessThan(near.auc);
    const nearPerfect = { auc: near.auc, aucSe: near.se, aucCiLow: near.ciLow, aucCiHigh: near.ciHigh };
    expect(hooks.getAucCiWarnings([nearPerfect])).toEqual([]);
    expect(hooks.getAucCiWarnings([{ name: 'Near', ...nearPerfect }, { name: 'Perfect', auc: 1, aucSe: 0 }])).toEqual(
      [expect.stringMatching(/^Perfect:.*zero estimated variance/)]
    );
    expect(hooks.getAucCiWarnings([{ auc: 1, aucSe: NaN }])[0]).not.toContain('zero estimated variance');
  });

  test('mixed interval reporting follows computed methods, including Wilson accuracy', () => {
    const h = window.Components.roc.__testHooks;
    const pairs = referencePairs();
    const make = (name, aucMethod, rateMethod) => {
      const auc = h.computeSingleAucInference(pairs,0.05,'auto',{aucCiMethod:aucMethod});
      const cutoff = h.selectYoudenThreshold(h.buildThresholdMetricsTable(pairs,0.05,rateMethod));
      return { name, auc:auc.auc, aucCiLow:auc.ciLow, aucCiHigh:auc.ciHigh,
        aucCiMethod:auc.ciMethod, rateCiMethod:cutoff.rateCiMethod, accuracyCi:cutoff.accuracyCi };
    };
    const stats = [make('Normal','normal','clopper-pearson'),make('Logit','logit','wilson')];
    expect(h.describeAucIntervals(stats,95)).toContain('Normal: normal-approximation DeLong; Logit: logit-transformed DeLong');
    expect(h.describeRateIntervals(stats,95)).toContain('Normal: Clopper-Pearson exact; Logit: Wilson score; accuracy: Wilson score');
    expect(stats[0].accuracyCi).toEqual(stats[1].accuracyCi);
    expect(h.describeAucIntervals([{name:'Legacy'}],95)).toContain('method not recorded');
    const summary = h.buildFigureSummary(stats);
    expect(JSON.stringify(summary)).toContain('Normal: normal-approximation DeLong; Logit: logit-transformed DeLong');
  });

  test('cutoff metrics report intervals for accuracy and likelihood ratios', () => {
    const hooks = window.Components.roc.__testHooks;
    const rows = hooks.buildThresholdMetricsTable(referencePairs());
    const cutoff = hooks.selectYoudenThreshold(rows);
    expect(cutoff.accuracyCi).toEqual(expect.objectContaining({ low: expect.any(Number), high: expect.any(Number) }));
    expect(cutoff.accuracyCi.low).toBeLessThanOrEqual(cutoff.accuracy);
    expect(cutoff.accuracyCi.high).toBeGreaterThanOrEqual(cutoff.accuracy);
    expect(cutoff.lrPositiveCi).toEqual(expect.objectContaining({ low: expect.any(Number), high: expect.any(Number) }));
    expect(cutoff.lrPositiveCi.low).toBeLessThan(cutoff.lrPositive);
    expect(cutoff.lrPositiveCi.high).toBeGreaterThan(cutoff.lrPositive);
    expect(cutoff.lrNegativeCi).toEqual(expect.objectContaining({ low: expect.any(Number), high: expect.any(Number) }));
  });

  test('single-curve on-plot control reports AUC and p value while multi-curve mode keeps comparison text', () => {
    const hooks = window.Components.roc.__testHooks;
    const inference = hooks.computeSingleAucInference(referencePairs(), 0.05, 'auto');
    const single = hooks.buildOnPlotPresentation({
      seriesCount: 1,
      graphType: 'roc',
      stats: [{ auc: inference.auc, pVal: inference.pValue }]
    });

    expect(single.label).toBe('Stats on plot');
    expect(single.lines).toEqual(['AUC = 0.978; p < 0.001']);

    const comparison = hooks.buildOnPlotPresentation({
      seriesCount: 2,
      graphType: 'roc',
      compareResultModel: { displayText: 'ΔAUC = 0.120; p = 0.031' }
    });
    expect(comparison.label).toBe('Stats on plot');
    expect(comparison.lines).toEqual(['ΔAUC = 0.120; p = 0.031']);
  });

  test('single-curve inference can be restored only for the matching analysis signature', () => {
    const hooks = window.Components.roc.__testHooks;
    const signature = hooks.buildSingleCurveSignature({
      data: [['Label', 'Assay A'], [1, 0.9], [0, 0.2]],
      graphType: 'roc',
      positiveClass: 1,
      negativeClass: 0,
      scoreDirection: 'higher',
      singleRocPMethod: 'auto'
    });
    const calculated = [{
      serie: { name: 'Assay A' },
      aucUncertainty: {
        se: 0.12,
        ciLow: 0.6,
        ciHigh: 1,
        pValue: 0.031,
        pMethod: 'exact Mann–Whitney',
        pRequestedMethod: 'auto',
        pFallbackReason: null,
        mannWhitneyU: 2,
        mannWhitneyZ: null,
        exactPValue: true
      }
    }];
    const saved = hooks.captureSingleCurveInference(calculated, signature);
    const estimateOnly = [{ serie: { name: 'Assay A' }, aucUncertainty: { se: 0.12, ciLow: 0.6, ciHigh: 1 } }];

    expect(hooks.applySingleCurveInference(estimateOnly, saved, signature)[0].aucUncertainty).toMatchObject({
      pValue: 0.031,
      pMethod: 'exact Mann–Whitney',
      mannWhitneyZ: null
    });
    expect(hooks.applySingleCurveInference(estimateOnly, saved, `${signature}:changed`)[0]).toBe(estimateOnly[0]);
  });

  test('ordinary and legacy imported confidence settings use the same interval plan; retained recipes cannot override edits', () => {
    const h = window.Components.roc.__testHooks;
    const makeBridge = (id, level) => Shared.prismAnalyses.createNativeAnalysisBridge({nativeDescriptor:{
      uid:id,sheet:{uid:id,analysisClass:'ROC_CURVE',isAllDataAnalyzed:true,
        inputSheets:[{uid:'sheet'}],inputDataSets:[{uid:'control'},{uid:'patient'}]},
      inputSheets:['sheet'],inputDatasets:['control','patient'],
      sourceTable:{sheetId:'sheet',format:'column',dataFormat:'y_single',datasetIds:['control','patient']},
      parameters:{$id:'analyses/roc_curve/parameters.schema.json',content:{
        data:{controlID:{col:{uid:'control'}},patientID:{col:{uid:'patient',title:'A'}}},
        options:{reportResultsAs:'PERCENTAGE',confidenceMethod:'CLOPPER_PEARSON',confidenceLevel:level}
      }}
    }});
    const bridges = [makeBridge('a',90),makeBridge('b',95)];
    const profile = h.resolveImportedIntervalSettings(bridges,'a');
    expect(profile).toEqual({confidenceLevel:0.9,aucCiMethod:'normal',aucVarianceMethod:'hanley-mcneil-empirical',rateCiMethod:'clopper-pearson'});
    expect(h.resolveImportedIntervalSettings(bridges)).toBeNull();
    expect(()=>h.resolveImportedIntervalSettings(bridges,'missing')).toThrow();
    const manual = h.createDurableState({intervalSettings:profile});
    const imported = h.createDurableState({prismAnalysisBridges:[bridges[0]]});
    expect(imported.prismAnalysisBridges).toHaveLength(1);
    expect(imported.intervalSettings).toEqual({...profile,aucVarianceMethod:'delong'});
    const edited = h.createDurableState({...imported,intervalSettings:{confidenceLevel:0.8,aucCiMethod:'logit',rateCiMethod:'wilson'}});
    expect(h.resolveIntervalPlan({state:edited},['A'],0.05)).toEqual({alpha:1-0.8,profiles:[{aucCiMethod:'logit',aucVarianceMethod:'delong',rateCiMethod:'wilson'}]});
    expect(h.resolveIntervalPlan({state:manual},['A'],0.05).alpha).toBe(h.resolveIntervalPlan({state:imported},['A'],0.05).alpha);
    expect(h.resolveIntervalPlan({state:imported},['A'],0.05).profiles[0].aucVarianceMethod).toBe('delong');
    const plan = h.resolveIntervalPlan({state:manual},['A'],0.05);
    const analysis = h.buildSeriesAnalysis({name:'A',pairs:referencePairs()},'roc','auto',true,plan.alpha,plan.profiles[0]);
    // Independent empirical-Q placement variance and SciPy normal quantile.
    expect(analysis.aucUncertainty.ciLow).toBeCloseTo(0.9433269904643057,12);
    expect(analysis.aucUncertainty.ciHigh).toBe(1);
    expect(analysis.aucUncertainty.ciLevel).toBe(0.9);
    const rows = h.buildThresholdMetricsTable(referencePairs(),plan.alpha,plan.profiles[0].rateCiMethod);
    const cutoff = h.selectYoudenThreshold(rows);
    expect(cutoff.rateCiMethod).toBe('clopper-pearson');
    expect(cutoff.specificityCi.low).toBeCloseTo(0.6356405107527575,10);
    expect(cutoff.specificityCi.high).toBeCloseTo(0.9953478282678027,10);
    expect(h.getConfidencePercent([{ciLevel:0.9}],{session:{state:manual}})).toBe(90);
    expect(h.getConfidencePercent([{ciLevel:0.975}],{session:{state:manual}})).toBe(97.5);
    expect(h.createDurableState(JSON.parse(JSON.stringify(manual))).intervalSettings).toEqual(profile);
    expect(h.resolveIntervalPlan({state:h.createDurableState({})},['A'],0.05)).toEqual({alpha:0.05,profiles:[{aucCiMethod:'logit',aucVarianceMethod:'delong',rateCiMethod:'wilson'}]});
  });


  test('full-precision ROC curve summaries are durable only for the matching owner signature',()=>{
    const hooks=window.Components.roc.__testHooks;
    const thresholdRows=hooks.buildThresholdMetricsTable(referencePairs(),0.1,'clopper-pearson').map(row=>({
      ...row,analysisThreshold:row.threshold,cutoffOperator:'≥'
    }));
    const selected=hooks.selectYoudenThreshold(thresholdRows);
    const stat={name:'Assay',auc:0.9783549783549783,aucSe:0.021295504546257227,
      aucCiLow:0.9433269904643057,aucCiHigh:1,ciLevel:0.9,
      aucCiMethod:'normal',aucVarianceMethod:'hanley-mcneil-empirical',rateCiMethod:'clopper-pearson',
      positiveCount:21,negativeCount:11,pVal:1.1641503497055381e-5,pRequestedMethod:'normal-null',
      thresholdRows,thr:selected.threshold,cutoffOperator:'≥',thresholdMethod:'Youden index',
      aucZ:3.85,mannWhitneyU:226};
    const captured=hooks.captureCurveEstimates([stat],'analysis-A');
    expect(captured.curves[0].aucCiLow).toBe(stat.aucCiLow);
    expect(captured.curves[0].aucSe).toBe(stat.aucSe);
    expect(captured.curves[0].pVal).toBe(stat.pVal);
    const cutoff=captured.curves[0].cutoff;
    expect(cutoff.rows).toHaveLength(thresholdRows.length);
    expect(cutoff.rows[cutoff.selectedIndex].threshold).toBe(selected.threshold);
    expect(cutoff.rows[cutoff.selectedIndex].sensitivity).toBe(20/21);
    expect(cutoff.rows[cutoff.selectedIndex].specificity).toBe(10/11);
    expect(cutoff.rows[cutoff.selectedIndex].sensitivityCi).toEqual(selected.sensitivityCi);
    expect(cutoff.rows[0].lrPositive).toBe('Infinity');
    expect(cutoff.rows.at(-1).npv).toBeNull();
    expect(cutoff.rows.at(-1).npvCi).toBeNull();
    expect(captured.curves[0].mannWhitneyU).toBe(226);
    expect(captured.curves[0].thresholdRows).toBeUndefined();
    const lower=hooks.captureCurveEstimates([{...stat,cutoffOperator:'≤',thr:-selected.threshold,
      thresholdRows:thresholdRows.map(row=>({...row,threshold:-row.analysisThreshold,cutoffOperator:'≤'}))}],'lower');
    expect(lower.curves[0].cutoff.rows[cutoff.selectedIndex].threshold).toBe(-selected.threshold);
    expect(lower.curves[0].cutoff.rows[0].cutoffOperator).toBe('≤');
    const archived=JSON.parse(JSON.stringify(captured));
    const owner={state:{analysisSignature:'analysis-A'},results:{curveEstimates:archived}};
    expect(hooks.currentCurveEstimates(owner)).toEqual(captured);
    expect(hooks.currentCurveEstimates({...owner,state:{analysisSignature:'analysis-B'}})).toBeNull();
    expect(hooks.currentCurveEstimates({state:owner.state,results:{}})).toBeNull();
    const unavailable=hooks.captureCurveEstimates([{...stat,aucSe:NaN,aucCiLow:null,aucCiHigh:null,pVal:NaN}],'analysis-A');
    expect(unavailable.curves[0].aucSe).toBeNull();
    expect(unavailable.curves[0].aucCiLow).toBeNull();
    expect(unavailable.curves[0].pVal).toBeNull();
    for(const malformed of [
      {...archived,version:1},
      {...archived,version:3},
      {...archived,curves:[{...archived.curves[0],cutoff:undefined}]},
      {...archived,curves:[{...archived.curves[0],cutoff:{...cutoff,selectedIndex:-1}}]},
      {...archived,curves:[{...archived.curves[0],cutoff:{...cutoff,rows:cutoff.rows.slice(0,-1)}}]},
      {...archived,curves:[{...archived.curves[0],cutoff:{...cutoff,rows:[cutoff.rows[1],...cutoff.rows]}}]},
      {...archived,curves:[{...archived.curves[0],index:1}]},
      {...archived,curves:[{...archived.curves[0],aucCiHigh:0.5}]},
      {...archived,curves:[{...archived.curves[0],aucCiHigh:null}]},
      {...archived,curves:[{...archived.curves[0],positiveCount:-1}]}
    ]){
      expect(hooks.currentCurveEstimates({...owner,results:{curveEstimates:malformed}})).toBeNull();
    }
  });

  test('legacy single-curve p-value cache never restores stale interval estimates', () => {
    const h = window.Components.roc.__testHooks;
    const setup = { data:[['Label','A'],[0,1],[1,2]],graphType:'roc',positiveClass:1,negativeClass:0,scoreDirection:'higher',singleRocPMethod:'auto' };
    const oldSignature = JSON.stringify({...setup,alpha:0.05,nativeAnalysisSettings:null});
    const legacy = {signature:oldSignature,curves:[{index:0,name:'A',aucUncertainty:{pValue:0.25,ciLow:0.1,ciHigh:0.99,se:0.6,pMethod:'exact'}}]};
    const current = [{serie:{name:'A'},aucUncertainty:{se:0.2,ciLow:0.5,ciHigh:0.9,ciMethod:'normal',ciLevel:0.9}}];
    const applied = h.applySingleCurveInference(current,legacy,h.buildSingleCurveSignature(setup));
    expect(applied[0].aucUncertainty).toMatchObject({pValue:0.25,se:0.2,ciLow:0.5,ciHigh:0.9,ciMethod:'normal',ciLevel:0.9});
    expect(h.applySingleCurveInference(current,legacy,h.buildSingleCurveSignature({...setup,scoreDirection:'lower'}))).toBe(current);
  });

  test('single precision-recall curve uses the same stats toggle with average precision', () => {
    const hooks = window.Components.roc.__testHooks;
    const presentation = hooks.buildOnPlotPresentation({
      seriesCount: 1,
      graphType: 'pr',
      stats: [{ avgPrecision: 0.91234 }]
    });
    expect(presentation.label).toBe('Stats on plot');
    expect(presentation.lines).toEqual(['AP = 0.912']);
  });

  test('uses tie-corrected asymptotic Mann–Whitney inference when scores are tied', () => {
    const hooks = window.Components.roc.__testHooks;
    const pairs = [
      { label: 1, score: 0.8 },
      { label: 0, score: 0.8 },
      { label: 1, score: 0.6 },
      { label: 0, score: 0.4 }
    ];
    const result = hooks.computeSingleAucInference(pairs, 0.05, 'auto');
    expect(result.auc).toBeCloseTo(0.625, 14);
    expect(result.pMethod).toContain('asymptotic Mann–Whitney');
    expect(result.exactPValue).toBe(false);
    expect(result.pValue).toBeGreaterThan(0);
    expect(result.pValue).toBeLessThanOrEqual(1);
  });

  test('reports an exact-test fallback when exact inference is requested with ties', () => {
    const hooks = window.Components.roc.__testHooks;
    const result = hooks.computeMannWhitneyInference([
      { label: 1, score: 1 },
      { label: 0, score: 1 },
      { label: 1, score: 0 },
      { label: 0, score: -1 }
    ], 'exact');
    expect(result.exact).toBe(false);
    expect(result.fallbackReason).toMatch(/tied scores/i);
  });

  test('groups tied scores so AUC is independent of row order', () => {
    const hooks = window.Components.roc.__testHooks;
    const first = [
      { label: 1, score: 0.8 },
      { label: 0, score: 0.8 },
      { label: 1, score: 0.6 },
      { label: 0, score: 0.4 }
    ];
    const reordered = [first[1], first[0], first[2], first[3]];
    expect(hooks.computeCurveMetric(first, 'roc')).toBeCloseTo(0.625, 14);
    expect(hooks.computeCurveMetric(reordered, 'roc')).toBeCloseTo(0.625, 14);
  });

  test('DeLong comparison aligns paired scores by observation index', () => {
    const hooks = window.Components.roc.__testHooks;
    const first = [
      { observationIndex: 0, label: 1, score: 0.9 },
      { observationIndex: 1, label: 1, score: 0.8 },
      { observationIndex: 2, label: 0, score: 0.3 },
      { observationIndex: 3, label: 0, score: 0.2 }
    ];
    const second = [first[2], first[0], first[3], first[1]].map(row => ({ ...row, score: row.score - 0.05 }));
    const result = hooks.delongCurveDiff(first, second);
    expect(result.pairedCount).toBe(4);
    expect(result.diff).toBeCloseTo(0, 14);
    expect(result.inferenceAvailable).toBe(false);
    expect(result.p).toBeNull();
    expect(result.ci).toBeNull();
  });
  test('paired identity and degenerate inference survive result serialization',()=>{
    const h=window.Components.roc.__testHooks;
    const a=[4,3,2,1].map((score,observationIndex)=>({score,observationIndex,label:observationIndex<2?1:0}));
    const b=a.map(row=>({...row,score:-row.score}));
    const c=b.map((row,i)=>({...row,observationIndex:i===1?10:row.observationIndex}));
    const signature=h.buildCompareSignature({pairsA:a,pairsB:b});
    expect(h.buildCompareSignature({pairsA:a,pairsB:c})).not.toBe(signature);
    expect(h.buildCompareSignature({pairsA:a,pairsB:b.slice().reverse()})).toBe(signature);
    expect(h.delongCurveDiff(a,c)).toBeNull();
    const result=h.delongCurveDiff(a,b,0.1);
    expect(result).toMatchObject({diff:1,se:0,inferenceAvailable:false,p:null,ci:null,pairedCount:4,ciLevel:0.9});
    const restored=h.normalizeCompareResult(JSON.parse(JSON.stringify({signature,result})));
    expect(restored.result).toMatchObject(result);
    expect(h.formatCompareResult('roc','delong',restored.result)).toContain('inference unavailable');
    expect(h.formatCompareResult('roc','delong',restored.result)).not.toContain('p = 0');
    expect(h.delongCurveDiff(a,[...b,b[0]])).toBeNull();
    const bootstrap=h.bootstrapCurveDiff(a,b,'roc',100,123);
    expect(bootstrap).toMatchObject({diff:1,p:null,ci:null,inferenceAvailable:false,pairedCount:4,method:'paired-bootstrap'});
    expect(h.formatCompareResult('roc','bootstrap',bootstrap)).toContain('zero variation');
  });
  test('persists the p-value display mode in the saved ROC statistics panel model', () => {
    const hooks = window.Components.roc.__testHooks;
    const source = {
      resultsModel: {
        schemaVersion: 1,
        kind: 'stats-panel',
        children: [{ type: 'stats-table', model: { pValueScientific: false, rows: [] } }],
        pValueScientific: false
      },
      reportModel: null
    };
    const scientific = hooks.setStatsPanelPValueScientific(source, true);
    expect(scientific.resultsModel.pValueScientific).toBe(true);
    expect(scientific.resultsModel.children[0].model.pValueScientific).toBe(true);
    expect(source.resultsModel.pValueScientific).toBe(false);
    expect(source.resultsModel.children[0].model.pValueScientific).toBe(false);

    const decimal = hooks.setStatsPanelPValueScientific(scientific, false);
    expect(decimal.resultsModel.pValueScientific).toBe(false);
  });


  test('legend metric labels use compact two-decimal ROC AUC while preserving PR formatting', () => {
    const hooks = window.Components.roc.__testHooks;
    const pairs = referencePairs();
    const rocLabel = hooks.buildLegendMetricLabel({ name: 'Assay A', pairs }, 'roc', 'auto');
    expect(rocLabel).toMatch(/^Assay A\nAUC = [0-9]+\.[0-9]{2}$/);
    expect(rocLabel).not.toMatch(/CI|\[|\]/);
    const prLabel = hooks.buildLegendMetricLabel({ name: 'Assay A', pairs }, 'pr', 'auto');
    expect(prLabel).toMatch(/^Assay A\nAP = [0-9.]+$/);
  });

  test('default ROC axes stay equal and horizontal resize remains continuous from that baseline', () => {
    const hooks = window.Components.roc.__testHooks;
    const svgBox = document.createElement('div');
    svgBox.dataset.resizerDefaultWidth = '427';
    svgBox.dataset.resizerDefaultHeight = '427';
    svgBox.dataset.resizerBaseWidth = '427';
    svgBox.dataset.resizerBaseHeight = '427';
    const baseMargin = { top: 38, right: 100, bottom: 66, left: 70 };

    const effectivePlotWidth = (naturalWidth, adjustedMargin) => (
      naturalWidth - (adjustedMargin.right - baseMargin.right)
    );

    // At canonical size the natural 313 px X span receives a fixed 79 px
    // right-side gutter, making it equal to the 234 px Y span.
    let adjusted = hooks.applyDefaultXAxisGutter(baseMargin, 313, 234, svgBox);
    expect(adjusted.right).toBe(179);
    expect(effectivePlotWidth(313, adjusted)).toBe(234);

    // Horizontal drag keeps that same gutter. A 1 px / 32 px box shrink must
    // therefore produce the same 1 px / 32 px X-axis shrink with no mode jump.
    svgBox.dataset.resizerBaseWidth = '426';
    adjusted = hooks.applyDefaultXAxisGutter(baseMargin, 312, 234, svgBox);
    expect(adjusted.right).toBe(179);
    expect(effectivePlotWidth(312, adjusted)).toBe(233);

    svgBox.dataset.resizerBaseWidth = '395';
    adjusted = hooks.applyDefaultXAxisGutter(baseMargin, 281, 234, svgBox);
    expect(adjusted.right).toBe(179);
    expect(effectivePlotWidth(281, adjusted)).toBe(202);

    // Vertical resizing is independent: compensate the current height delta
    // when deriving the canonical gutter, leaving the X geometry untouched.
    svgBox.dataset.resizerBaseHeight = '400';
    adjusted = hooks.applyDefaultXAxisGutter(baseMargin, 281, 207, svgBox);
    expect(adjusted.right).toBe(179);
    expect(effectivePlotWidth(281, adjusted)).toBe(202);

    // Legacy/unbound DOM keeps the ordinary margin contract.
    expect(hooks.applyDefaultXAxisGutter(baseMargin, 313, 234, null)).toEqual(baseMargin);
  });

});
