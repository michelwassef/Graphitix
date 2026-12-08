describe('chartStyle.axisTicks.buildScale', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
  });

  test('uses small spans instead of inflating to unit range', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.002,
      dataMax: 0.018,
      targetTickCount: 6
    });

    expect(scale.ticks.length).toBeGreaterThan(2);
    expect(scale.step).toBeLessThan(0.05);
    expect(scale.max - scale.min).toBeLessThan(0.1);
  });

  test('keeps imported manual bounds and anchors ticks at Prism tick start', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 200,
      dataMax: 400,
      manualMin: 220,
      manualMax: 380,
      targetTickCount: 5,
      fixedStep: 40,
      tickStart: 220
    });

    expect(scale).toMatchObject({ min: 220, max: 380, step: 40 });
    expect(scale.ticks).toEqual([220, 260, 300, 340, 380]);
  });

  test('uses Prism cached automatic bounds without marking them as manual', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0,
      dataMax: 400,
      autoRangeDataMin: 235,
      autoRangeDataMax: 365,
      autoRangeHint: { min: 200, max: 400, tickInterval: 50, tickStart: 200 },
      fixedStep: 50,
      targetTickCount: 5
    });

    expect(scale).toMatchObject({ min: 200, max: 400, step: 50 });
    expect(scale.ticks).toEqual([200, 250, 300, 350, 400]);
  });

  test('keeps missing optional range ticks unset', () => {
    const { chartStyle } = window.Shared;
    expect(chartStyle.axisTicks.normalizeAutoRangeHint({
      min: 0,
      max: 10,
      tickInterval: null,
      tickStart: null
    })).toEqual({ min: 0, max: 10, tickInterval: null, tickStart: null });
  });

  test('ignores a cached automatic range when data no longer fits or the user set manual bounds', () => {
    const { chartStyle } = window.Shared;
    const autoRangeHint = { min: 200, max: 400, tickInterval: 50, tickStart: 200 };
    const expanded = chartStyle.axisTicks.buildScale({
      dataMin: 0,
      dataMax: 450,
      autoRangeDataMin: 235,
      autoRangeDataMax: 450,
      autoRangeHint,
      fixedStep: 50,
      targetTickCount: 5
    });
    const manual = chartStyle.axisTicks.buildScale({
      dataMin: 200,
      dataMax: 400,
      manualMin: 220,
      manualMax: 380,
      autoRangeHint,
      fixedStep: 40,
      tickStart: 220,
      targetTickCount: 5
    });

    expect(expanded.min).toBeLessThanOrEqual(235);
    expect(expanded.max).toBeGreaterThanOrEqual(450);
    expect(manual).toMatchObject({ min: 220, max: 380, step: 40 });
  });

  test.each([2, 10])('log%s cached automatic limits never replace current data extrema', base => {
    const { chartStyle } = window.Shared;
    const transform = value => Math.log(value) / Math.log(base);
    const hint = { min: 1, max: base ** 2, tickStart: 1, tickInterval: 1 };
    const valid = { min: 0, max: 3, ticks: [], step: 1 };
    expect(chartStyle.axisTicks.applyLogTicks(valid, { fallbackMin: 0.1, fallbackMax: 1.8,
      autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
    expect(valid).toMatchObject({ min: 0, max: 2, ticks: [0, 1, 2], step: 1 });
    const stale = { min: 0, max: 3, ticks: [], step: 1 };
    expect(chartStyle.axisTicks.applyLogTicks(stale, { fallbackMin: 0.1, fallbackMax: 2.4,
      autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
    expect(stale.max).toBeGreaterThanOrEqual(2.4);
    const manual = { min: 0, max: 3, ticks: [], step: 1 };
    chartStyle.axisTicks.applyLogTicks(manual, { fallbackMin: 0.1, fallbackMax: 2.4,
      manualMin: 0.3, manualMax: 1.7, autoRangeHint: hint, transformAutoRangeValue: transform });
    expect(manual).toMatchObject({ min: 0.3, max: 1.7 });
  });

  test('rejects invalid projected and excessively dense logarithmic range hints', () => {
    const { chartStyle } = window.Shared;
    const transform = value => value > 0 ? Math.log10(value) : null;
    for(const hint of [{ min: 0, max: 100 }, { min: 1, max: 100, tickInterval: 0.00001 }]){
      const scale = { min: 0, max: 2, ticks: [], step: 1 };
      expect(chartStyle.axisTicks.applyLogTicks(scale, { fallbackMin: 0.2, fallbackMax: 1.8,
        autoRangeHint: hint, transformAutoRangeValue: transform })).toBe(true);
      expect(scale).toMatchObject({ min: 0, max: 2, ticks: [0, 1, 2], step: 1 });
    }
  });

  test('keeps a manual frame whose span is not a multiple of the tick interval', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.4,
      dataMax: 3.5,
      manualMin: 0.3,
      manualMax: 3.7,
      fixedStep: 1,
      targetTickCount: 5
    });

    expect(scale).toMatchObject({ min: 0.3, max: 3.7, step: 1 });
    expect(scale.ticks).toEqual([0.3, 1.3, 2.3, 3.3]);
  });

  test('never emits a tick outside the manual frame', () => {
    const { chartStyle } = window.Shared;
    const cases = [
      { manualMin: 0.3, manualMax: 3.7, fixedStep: 1 },
      { manualMin: 0.1, manualMax: 0.5, fixedStep: 0.3 },
      { manualMin: 0, manualMax: 100, fixedStep: 30 },
      { manualMin: -2.5, manualMax: 2.5, fixedStep: 0.7 },
      { manualMin: 0.3, manualMax: 0.5, fixedStep: 1 }
    ];
    cases.forEach(options => {
      const scale = chartStyle.axisTicks.buildScale({ dataMin: 0, dataMax: 1, ...options });
      expect(scale.min).toBe(options.manualMin);
      expect(scale.max).toBe(options.manualMax);
      expect(scale.ticks.length).toBeGreaterThan(0);
      expect(Math.min(...scale.ticks)).toBeGreaterThanOrEqual(options.manualMin);
      expect(Math.max(...scale.ticks)).toBeLessThanOrEqual(options.manualMax);
    });
  });

  test('honours a manual maximum exactly and rounds only the automatic minimum', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.35,
      dataMax: 3.4,
      manualMax: 3.7,
      fixedStep: 1,
      targetTickCount: 5
    });

    expect(scale.max).toBe(3.7);
    expect(scale.ticks[scale.ticks.length - 1]).toBe(3.7);
    expect(scale.min).toBeLessThanOrEqual(0.35);
    expect(scale.ticks.every(tick => tick <= 3.7 && tick >= scale.min)).toBe(true);
  });

  test('honours a manual minimum exactly and rounds only the automatic maximum', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 0.35,
      dataMax: 3.4,
      manualMin: 0.5,
      fixedStep: 1,
      targetTickCount: 5
    });

    expect(scale.min).toBe(0.5);
    expect(scale.ticks[0]).toBe(0.5);
    expect(scale.max).toBeGreaterThanOrEqual(3.4);
    expect(scale.max - scale.ticks[scale.ticks.length - 1]).toBeLessThan(1e-9);
  });
});
