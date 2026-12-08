const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box summary helpers', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    hooks = window.Components?.box?.__testHooks;
  });

  test('computeTraceSummary returns accurate quartiles', () => {
    expect(hooks).toBeDefined();
    const values = [5, 1, 9, 3, 7, 11, 2, 8];
    const summary = hooks.computeTraceSummary(values);
    expect(summary.count).toBe(values.length);
    expect(summary.mean).toBeCloseTo(values.reduce((sum, v) => sum + v, 0) / values.length, 10);
    expect(summary.median).toBeCloseTo(6, 10);
    expect(summary.q1).toBeCloseTo(2.75, 10);
    expect(summary.q3).toBeCloseTo(8.25, 10);
    expect(summary.iqr).toBeCloseTo(5.5, 10);
    expect(summary.sd).toBeGreaterThan(0);
  });

  test.each([false, true])('Prism quartiles use its interpolated ranks with sorted=%s', requireSorted => {
    const values = [11, 1, 7, 3, 9, 5];
    const summary = hooks.computeTraceSummary(values, { quartileMethod: 'prism', requireSorted });
    expect(summary).toMatchObject({ q1: 2.5, median: 6, q3: 9.5, iqr: 7 });
    const small = hooks.computeTraceSummary([2, 8], { quartileMethod: 'prism', requireSorted });
    expect(small).toMatchObject({ q1: 2, median: 5, q3: 8 });
  });

  test.each([['prism', 2.5, 9.5], ['linear', 3.5, 8.5]])('category aggregate respects owner quartile method %s', (quartileMethod, low, high) => {
    const values = [11, 1, 7, 3, 9, 5];
    const domain = { min: Infinity, max: -Infinity };
    // Category-wide aggregation has no per-trace precomputed distribution.
    // It must give exactly the same interval as an ordinary series.
    const category = { y: values };
    const series = { y: values, __distribution: hooks.computeTraceSummary(values, { quartileMethod }) };
    for(const trace of [category, series]){
      expect(hooks.resolveBoxSummaryOverlayDomain([trace], 'median-iqr', domain, {
        summaryOnly: true, quartileMethod
      })).toEqual({ min: low, max: high });
      expect(trace.__summarySpec).toMatchObject({ centerValue: 6, lowValue: low, highValue: high, sampleCount: 6 });
    }
    expect(values).toEqual([11, 1, 7, 3, 9, 5]);
  });

  test('minimum-to-maximum whiskers keep every observation', () => {
    const values = [1, 2, 3, 4, 5, 6, 100];
    const summary = hooks.computeTraceSummary(values, { quartileMethod: 'prism' });
    const fences = hooks.computeWhiskerFences({ ...summary, rule: 'range' });
    expect(hooks.resolveWhiskerExtents(values, { ...fences, q1: summary.q1, q3: summary.q3 }))
      .toMatchObject({ wMin: 1, wMax: 100, outliers: [] });
    const tukey = hooks.computeWhiskerFences({ ...summary, rule: 'iqr15' });
    expect(hooks.resolveWhiskerExtents(values, { ...tukey, q1: summary.q1, q3: summary.q3 }))
      .toMatchObject({ wMin: 1, wMax: 6, outliers: [100] });
  });

  test.each([false, true])('percentile whiskers interpolate instead of snapping to observations (sorted=%s)', requireSorted => {
    const values = [10, 1, 8, 2, 9, 3, 7, 4, 6, 5];
    for(const [quartileMethod, low, high] of [['prism', 1.1, 9.9], ['linear', 1.9, 9.1]]){
      const summary = hooks.computeTraceSummary(values, { quartileMethod, requireSorted, includePercentileWhiskers: true });
      const fences = hooks.computeWhiskerFences({ ...summary, rule: 'percentile10-90' });
      const extents = hooks.resolveWhiskerExtents(values, { ...fences, q1: summary.q1, q3: summary.q3 });
      expect(extents.wMin).toBeCloseTo(low, 12);
      expect(extents.wMax).toBeCloseTo(high, 12);
      expect(extents.outliers).toEqual([10, 1]);
      expect(hooks.resolveTraceVisibleUpperBoundForAutoAxis({ graphType: 'box', summary, valueList: values,
        whiskerRule: 'percentile10-90' })).toBeCloseTo(high, 12);
    }
    expect(hooks.computeTraceSummary(values).percentileWhiskers).toBeUndefined();
    expect(values).toEqual([10, 1, 8, 2, 9, 3, 7, 4, 6, 5]);
  });

  test('Prism small samples and tied percentile endpoints keep in-range observations', () => {
    for(const values of [[2], [2, 8], Array(10).fill(5)]){
      const summary = hooks.computeTraceSummary(values, { quartileMethod: 'prism', includePercentileWhiskers: true });
      const fences = hooks.computeWhiskerFences({ ...summary, rule: 'percentile10-90' });
      expect(hooks.resolveWhiskerExtents(values, { ...fences, q1: summary.q1, q3: summary.q3 }))
        .toEqual({wMin: Math.min(...values), wMax: Math.max(...values), outliers: []});
    }
  });

  test('benchmarkSummaries reports positive duration', () => {
    const result = hooks.benchmarkSummaries({ rows: 1500, cols: 12 });
    expect(result.rows).toBe(1500);
    expect(result.cols).toBe(12);
    expect(result.points).toBe(1500 * 12);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });
});


describe('Ordinary categorical summary model', () => {
  let model, typed;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    model = window.Shared.boxStatsModel;
    typed = window.Shared.summaryData;
  });

  test('matches native Prism 10 exact median ranks and achieved coverage, including the discriminating n=17 sample', () => {
    const cases = [
      {values: Array.from({length:17}, (_,i)=>(i+1)**2), low:25, high:169, coverage:0.950958251953125},
      {values: Array.from({length:18}, (_,i)=>i+1), low:5, high:14, coverage:0.9691162109375},
      {values: Array.from({length:19}, (_,i)=>i+1), low:5, high:15, coverage:0.9807891845703125}
    ];
    for(const {values, low, high, coverage} of cases){
      const summary = model.resolveTraceSummary(values, {mode:'median-ci'});
      expect(summary).toMatchObject({lowValue:low, highValue:high, hasInterval:true, meetsConfidence:true});
      expect(summary.achievedConfidence).toBeCloseTo(coverage,12);
    }
  });

  test.each([2,3,4,5])('reports the attainable rather than nominal confidence at n=%i', n => {
    const values=Array.from({length:n}, (_,i)=>i+1);
    const result=model.resolveTraceSummary(values,{mode:'median-ci'});
    expect(result).toMatchObject({lowValue:1,highValue:n,hasInterval:true,meetsConfidence:false});
    expect(result.achievedConfidence).toBeCloseTo(1-2**(1-n),12);
    expect(result.confidenceLevel).toBe(.95);
  });

  test('attainable confidence boundaries select the narrowest interval exactly', () => {
    const values=Array.from({length:17},(_,i)=>i+1);
    const result=model.resolveTraceSummary(values,{mode:'median-ci',confidenceLevel:0.950958251953125});
    expect(result).toMatchObject({lowValue:5,highValue:13,achievedConfidence:0.950958251953125,meetsConfidence:true});
    const small=model.resolveTraceSummary([1,2,3,4,5],{mode:'median-ci',confidenceLevel:0.9375});
    expect(small).toMatchObject({achievedConfidence:0.9375,meetsConfidence:true});
  });

  test('confidence policy belongs to the calculation and never mutates its inputs', () => {
    const values=Object.freeze(Array.from({length:17},(_,i)=>17-i));
    const distribution=Object.freeze(model.computeTraceSummary(values,{requireSorted:false}));
    const a=model.resolveTraceSummary(values,{mode:'median-ci',distribution,confidenceLevel:.90});
    const b=model.resolveTraceSummary(values,{mode:'median-ci',distribution,confidenceLevel:.99});
    expect(a.highValue-a.lowValue).toBeLessThan(b.highValue-b.lowValue);
    expect(model.resolveTraceSummary(values,{mode:'median-ci',distribution,confidenceLevel:.90})).toEqual(a);
    expect(values[0]).toBe(17);
    expect(distribution.sortedValues).toBeNull();
  });

  test.each(['geo-mean','geo-mean-ci','geo-mean-gsd'])('rejects nonpositive included observations for %s without replacing the center', mode => {
    for(const values of [[1,0,9],[1,-1,9]]){
      const result=model.resolveTraceSummary(values,{mode});
      expect(result).toMatchObject({valid:false,hasInterval:false,reason:'nonpositive-geometric-observation',sampleCount:3});
      expect(result.centerValue).toBeNaN();
    }
    const positive=model.resolveTraceSummary([1,9,null,''],{mode});
    expect(positive.sampleCount).toBe(2);
    expect(positive.centerValue).toBeCloseTo(3,12);
  });

  test('zero spread has a degenerate finite CI, while a singleton cannot estimate uncertainty', () => {
    const constant=model.resolveTraceSummary([5,5,5],{mode:'mean-ci'});
    expect(constant).toMatchObject({centerValue:5,lowValue:5,highValue:5,hasInterval:true});
    for(const mode of ['mean-sd','mean-sem','mean-ci','geo-mean-ci','geo-mean-gsd','median-ci']){
      const result=model.resolveTraceSummary([5],{mode});
      expect(result.hasInterval).toBe(false);
      expect(result.centerValue).toBeCloseTo(5,12);
    }
  });

  test('raw and entered mean CI share one Student-t interval kernel', () => {
    const values=[1,4,5,9,13];
    const d=model.computeTraceSummary(values);
    const raw=model.resolveTraceSummary(values,{mode:'mean-ci',confidenceLevel:.90});
    const record = typed.createReader({version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true})
      .readRecord([[d.mean,d.sd,d.count]],0,0);
    const entered = typed.resolveUncertainty(record,'ci',.90);
    expect(raw.lowValue).toBeCloseTo(entered.lower,12);
    expect(raw.highValue).toBeCloseTo(entered.upper,12);
    expect(raw.lowValue).toBeCloseTo(1.9485732241427671,12); // SciPy independent t interval
    expect(raw.highValue).toBeCloseTo(10.851426775857231,12);
    expect(raw.hasInterval).toBe(true);
  });
});
