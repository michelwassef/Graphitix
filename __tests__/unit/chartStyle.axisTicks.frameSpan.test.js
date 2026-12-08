describe('chartStyle.axisTicks.resolveFrameSpan', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
  });

  test('spans the manual frame even when the last tick stops short of it', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: -7.5,
      dataMax: 2.5,
      manualMin: -10,
      manualMax: 4,
      targetTickCount: 6
    });

    expect(scale.ticks[scale.ticks.length - 1]).toBe(2.5);
    expect(chartStyle.axisTicks.resolveFrameSpan(scale, value => value)).toEqual({
      start: -10,
      end: 4
    });
  });

  test('uses manual Prism-style limits rather than the first or last major tick', () => {
    const { chartStyle } = window.Shared;
    const scale = chartStyle.axisTicks.buildScale({
      dataMin: 2,
      dataMax: 15,
      manualMin: 1,
      manualMax: 21,
      fixedStep: 5,
      tickStart: 5,
      targetTickCount: 5
    });
    expect(scale.ticks).toEqual([5, 10, 15, 20]);
    const project = value => 230 - (value - 1) * 9.6;
    expect(chartStyle.axisTicks.resolveFrameSpan(scale, project)).toEqual({
      start: project(21),
      end: project(1)
    });
  });

  test('orders the span for an inverted pixel projection', () => {
    const { chartStyle } = window.Shared;
    const project = value => 400 - value * 10;

    expect(chartStyle.axisTicks.resolveFrameSpan({ min: -10, max: 4 }, project)).toEqual({
      start: 360,
      end: 500
    });
  });

  test('returns null when the scale or projection cannot resolve pixels', () => {
    const { chartStyle } = window.Shared;
    const project = value => value;

    expect(chartStyle.axisTicks.resolveFrameSpan(null, project)).toBeNull();
    expect(chartStyle.axisTicks.resolveFrameSpan({ min: -10, max: 4 }, null)).toBeNull();
    expect(chartStyle.axisTicks.resolveFrameSpan({ min: NaN, max: 4 }, project)).toBeNull();
    expect(chartStyle.axisTicks.resolveFrameSpan({ min: -10, max: 4 }, () => NaN)).toBeNull();
  });
});
