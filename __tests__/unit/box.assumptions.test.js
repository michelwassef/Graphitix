const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box assumption helpers', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    const jStatModule = require('jstat');
    const jStat = jStatModule?.jStat || jStatModule;
    global.jStat = jStat;
    if (typeof window !== 'undefined') {
      window.jStat = jStat;
    }
    loadComponentTestBootstrap('box');
    hooks = window.Components?.box?.__testHooks;
  });

  function varianceReference(groups) {
    const cleaned = groups.map(group => (Array.isArray(group) ? group.filter(Number.isFinite) : []));
    const medians = cleaned.map(group => {
      if (!group.length) {
        return NaN;
      }
      const sorted = group.slice().sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    });
    const transformed = cleaned.map((group, idx) => group.map(value => Math.abs(value - (medians[idx] || 0))));
    const totalN = transformed.reduce((sum, g) => sum + g.length, 0);
    const k = transformed.length;
    if (totalN <= k) {
      return { statistic: NaN, df1: k - 1, df2: Math.max(totalN - k, 0) };
    }
    const groupMeans = transformed.map(group => group.reduce((sum, v) => sum + v, 0) / (group.length || 1));
    const grandMean = transformed.reduce((sum, group, idx) => sum + groupMeans[idx] * (group.length || 0), 0) / totalN;
    let ssBetween = 0;
    let ssWithin = 0;
    transformed.forEach((group, idx) => {
      const mean = groupMeans[idx] || 0;
      ssBetween += (group.length || 0) * Math.pow(mean - grandMean, 2);
      group.forEach(val => {
        ssWithin += Math.pow(val - mean, 2);
      });
    });
    const df1 = k - 1;
    const df2 = totalN - k;
    const msBetween = ssBetween / (df1 || 1);
    const msWithin = ssWithin / (df2 || 1);
    const F = msWithin === 0 ? Infinity : msBetween / msWithin;
    return { statistic: F, df1, df2 };
  }

  test('D?Agostino-Pearson matches an independent SciPy fixture and rejects constants', () => {
    const values = [1,2,3,4,5,6,7,9,13,16,19,30];
    for(const offset of [0, 1e8, 1e12]){
      const input = values.map(value => value + offset);
      const result = hooks.computeDagostino(input);
      expect(result.statistic).toBeCloseTo(6.4054424665907215, 11);
      expect(result.pValue).toBeCloseTo(0.04065143129921636, 12);
      expect(result.passed).toBe(false);
    }
    const constant = hooks.computeDagostino(new Array(20).fill(3));
    expect(constant.passed).toBeNull();
    expect(constant.pValue).toBeNaN();
  });

  test('computeQQPoints respects sample limits', () => {
    expect(hooks).toBeDefined();
    const values = Array.from({ length: 10000 }, (_, idx) => idx / 10);
    const enforcedMinimum = hooks.computeQQPoints(values, { maxSampleSize: 10 });
    expect(enforcedMinimum).toHaveLength(25);
    const cappedSample = hooks.computeQQPoints(values, { maxSampleSize: 50 });
    expect(cappedSample).toHaveLength(50);
    expect(cappedSample[0].observed).toBeLessThan(cappedSample[cappedSample.length - 1].observed);
  });

  test('computeVarianceDiagnostics aligns with reference', () => {
    expect(hooks).toBeDefined();
    const groupA = Array.from({ length: 250 }, (_, idx) => Math.sin(idx / 5) * 3 + 20 + (idx % 5));
    const groupB = Array.from({ length: 260 }, (_, idx) => Math.cos(idx / 7) * 4 + 18 + (idx % 3));
    const result = hooks.computeVarianceDiagnostics([groupA, groupB], ['A', 'B']);
    const reference = varianceReference([groupA, groupB]);
    expect(result.statistic).toBeCloseTo(reference.statistic, 8);
    expect(result.df1).toBe(reference.df1);
    expect(result.df2).toBe(reference.df2);
    expect(result.pValue).toBeGreaterThanOrEqual(0);
    expect(result.pValue).toBeLessThanOrEqual(1);
  });

  test('lognormal t test reports a geometric-mean ratio on the original scale', () => {
    expect(hooks).toBeDefined();
    const groupA = [2, 4, 8, 16, 32];
    const groupB = [1, 2, 4, 8, 16];
    const result = hooks.lognormalTTestEqualVariance(groupA, groupB, { ciLevel: 0.95 });
    expect(result.scale).toBe('ratio');
    expect(result.estimateLabel).toMatch(/Geometric mean ratio/i);
    expect(result.ratio).toBeCloseTo(2, 8);
    expect(result.ciLow).toBeGreaterThan(0);
    expect(result.geoMeanA).toBeGreaterThan(result.geoMeanB);
  });

  test('lognormal Welch t test rejects non-positive values', () => {
    expect(hooks).toBeDefined();
    const result = hooks.lognormalWelchTTest([0, 2, 4], [1, 2, 3], { ciLevel: 0.95 });
    expect(result.available).toBe(false);
    expect(result.message).toMatch(/strictly positive/i);
  });
});
