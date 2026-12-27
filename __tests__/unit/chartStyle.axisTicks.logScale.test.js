describe('chartStyle.axisTicks.applyLogTicks', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
  });

  test('extends auto log range to cover integer decades', () => {
    const { chartStyle } = window.Shared;
    const axisTicks = chartStyle.axisTicks;
    const minLog = Math.log10(2);
    const maxLog = Math.log10(750);
    const scale = { min: minLog, max: maxLog, ticks: [], step: 0.5 };
    const applied = axisTicks.applyLogTicks(scale, {
      fallbackMin: minLog,
      fallbackMax: maxLog
    });
    expect(applied).toBe(true);
    expect(scale.min).toBe(0);
    expect(scale.max).toBe(3);
    expect(scale.ticks).toEqual([0, 1, 2, 3]);
    expect(scale.step).toBe(1);
  });

  test('aligns imported exponent ranges to the declared interval and start', () => {
    const { chartStyle } = window.Shared;
    const scale = { min: -5.4, max: 3.1, ticks: [], step: 0.5 };
    expect(chartStyle.axisTicks.applyLogTicks(scale, {
      fallbackMin: -5.4,
      fallbackMax: 3.1,
      tickInterval: 2,
      tickStart: 1
    })).toBe(true);
    expect(scale).toMatchObject({ min: -7, max: 5, step: 2 });
    expect(scale.ticks).toEqual([-7, -5, -3, -1, 1, 3, 5]);
  });

  test('uses one shared base-aware transform for values and tick labels', () => {
    const { chartStyle } = window.Shared;
    expect(chartStyle.transformLogValue(1 / 32, 2)).toBeCloseTo(-5);
    expect(chartStyle.invertLogValue(-5, 2)).toBeCloseTo(1 / 32);
    expect(chartStyle.createAxisTickFormatter([1 / 32], { notation: 'decimal', logScale: true })(1 / 32)).toBe('0.03125');
    expect(chartStyle.transformLogValue(1000, 10)).toBeCloseTo(3);
  });

  test('uses compact powers for extreme decimal ticks on base-10 log axes', () => {
    const { chartStyle } = window.Shared;
    const values = [1e-5, 1, 1e5, 1e10, 1e15, 1e20];
    const format = chartStyle.createAxisTickFormatter(values, {
      notation: 'decimal', logScale: true, logBase: 10
    });
    expect(values.map(format)).toEqual(['10⁻⁵', '10⁰', '10⁵', '10¹⁰', '10¹⁵', '10²⁰']);
  });

  test.each([2, 10])('logarithm numbering labels coordinates independently of raw values, base %s', base => {
    const style = window.Shared.chartStyle;
    const values = [-4, -1, 0, 0.5, 5].map(exponent => Math.pow(base, exponent));
    const format = style.createAxisTickFormatter(values, { notation: 'logarithm', logScale: true, logBase: base });
    expect(values.map(format)).toEqual(['-4', '-1', '0', '0.5', '5']);
    expect(style.formatAxisValue(0, { notation: 'logarithm', logScale: true, logBase: base, logOffset: 1 })).toBe('0');
    expect(style.formatAxisValue(8, { notation: 'logarithm', logScale: false, logBase: base })).toBe('8');
  });

  test('projects explicit hide and offset policies without changing raw values', () => {
    const { chartStyle } = window.Shared;
    const raw = [-2, -1, 0, 1, 10];
    expect(raw.map(value => chartStyle.projectLogCoordinate(value, 10, 'hide')))
      .toEqual([null, null, null, 0, 1]);
    expect(raw.map(value => chartStyle.projectLogCoordinate(value, 10, 'offset')))
      .toEqual([null, null, 0, Math.log(2) / Math.log(10), Math.log(11) / Math.log(10)]);
    expect(chartStyle.summarizeNonpositiveValues(raw))
      .toEqual({ count: 3, zeros: 1, negatives: 2, offsetInvalid: 2 });
    expect(raw).toEqual([-2, -1, 0, 1, 10]);
  });

  test('treats blank cells as missing and supports nullable policy state', () => {
    const { chartStyle } = window.Shared;
    expect(chartStyle.projectLogCoordinate(null)).toBeNull();
    expect(chartStyle.projectLogCoordinate('')).toBeNull();
    expect(chartStyle.projectLogCoordinate('   ')).toBeNull();
    expect(chartStyle.summarizeNonpositiveValues([null, '', '  ', 0, -1]))
      .toEqual({ count: 2, zeros: 1, negatives: 1, offsetInvalid: 1 });
    expect(chartStyle.normalizeLogDisplayPolicy(null, false, null)).toBeNull();
    expect(chartStyle.normalizeLogDisplayPolicy(null)).toBe('hide');
  });

  test('updates a supplied warning element without creating another host', () => {
    const { chartStyle } = window.Shared;
    const warning = { hidden: true, textContent: '' };
    const updated = chartStyle.updateLogDisplayWarning({
      element: warning,
      axis: 'x',
      policy: 'hide',
      values: [null, '', 0, -2],
      otherMessage: '3 observations exceed the plotted range.'
    });
    expect(updated.message).toBe('3 observations exceed the plotted range. 2 nonpositive observations are hidden on the log X axis.');
    expect(warning.textContent).toBe(updated.message);
    expect(warning.hidden).toBe(false);
    chartStyle.updateLogDisplayWarning({ element: warning, axis: 'x', policy: 'offset', values: [0, -2] });
    expect(warning.hidden).toBe(true);
  });

  test('respects manual bounds when overriding log ticks', () => {
    const { chartStyle } = window.Shared;
    const axisTicks = chartStyle.axisTicks;
    const scale = { min: 1.1, max: 2.9, ticks: [], step: 0.5 };
    const applied = axisTicks.applyLogTicks(scale, {
      manualMin: 1,
      manualMax: 3,
      fallbackMin: 1.1,
      fallbackMax: 2.9
    });
    expect(applied).toBe(true);
    expect(scale.min).toBe(1);
    expect(scale.max).toBe(3);
    expect(scale.ticks).toEqual([1, 2, 3]);
    expect(scale.step).toBe(1);
  });

  test('falls back gracefully when no integer powers fall within manual range', () => {
    const { chartStyle } = window.Shared;
    const axisTicks = chartStyle.axisTicks;
    const originalTicks = [0.3, 0.4, 0.5];
    const scale = { min: 0.3, max: 0.6, ticks: [...originalTicks], step: 0.2 };
    const applied = axisTicks.applyLogTicks(scale, {
      manualMin: 0.3,
      manualMax: 0.6,
      fallbackMin: 0.3,
      fallbackMax: 0.6
    });
    expect(applied).toBe(false);
    expect(scale.ticks).toEqual(originalTicks);
    expect(scale.min).toBe(0.3);
    expect(scale.max).toBe(0.6);
  });

  test('aligns to fallback range when auto scale is wider than data', () => {
    const { chartStyle } = window.Shared;
    const axisTicks = chartStyle.axisTicks;
    const scale = { min: -5, max: 0, ticks: [], step: 1 };
    const applied = axisTicks.applyLogTicks(scale, {
      fallbackMin: -3.2,
      fallbackMax: -1.1
    });
    expect(applied).toBe(true);
    expect(scale.min).toBe(-4);
    expect(scale.max).toBe(-1);
    expect(scale.ticks).toEqual([-4, -3, -2, -1]);
    expect(scale.step).toBe(1);
  });
});
