describe('chartStyle.formatAxisValue', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../js/vendor.js');
    require('../../js/shared/chartStyle.js');
  });

  test('keeps explicit Decimal log ticks decimal without zero rounding', () => {
    const { chartStyle } = window.Shared;

    expect(chartStyle.formatAxisValue(1e-6, {
      notation: 'decimal',
      maxDecimals: 2,
      logScale: true
    })).toBe('0.000001');
    expect(chartStyle.formatAxisValue(1e-7, {
      notation: 'decimal',
      maxDecimals: 2,
      logScale: true
    })).toBe('0.0000001');
    expect(chartStyle.formatAxisValue(1e-10, {
      notation: 'decimal',
      maxDecimals: 2,
      logScale: true
    })).toBe('0.0000000001');
    expect(chartStyle.formatAxisValue(1e-20, {
      notation: 'decimal',
      maxDecimals: 2,
      logScale: true
    })).toBe('0.00000000000000000001');
    expect(chartStyle.formatAxisValue(0, {
      notation: 'decimal',
      maxDecimals: 2,
      logScale: true
    })).toBe('0');
  });

  test('uses one power-of-ten notation for Automatic log ticks', () => {
    const { chartStyle } = window.Shared;

    expect(chartStyle.resolveAxisNotation({ notation: 'auto', logScale: true })).toBe('scientific');
    expect(chartStyle.resolveAxisNotation({ notation: 'decimal', logScale: true })).toBe('decimal');

    expect([
      1e-1,
      1e-2,
      1e-3,
      1e-7,
      1e-10
    ].map(value => chartStyle.formatAxisValue(value, {
      notation: 'auto',
      maxDecimals: 2,
      logScale: true
    }))).toEqual(['10⁻¹', '10⁻²', '10⁻³', '10⁻⁷', '10⁻¹⁰']);
  });

  test('keeps ordinary decimal rounding unchanged outside log axes', () => {
    const { chartStyle } = window.Shared;

    expect(chartStyle.formatAxisValue(1e-7, {
      notation: 'decimal',
      maxDecimals: 2
    })).toBe('0');
  });

  test('resolves one automatic notation for a complete linear tick set', () => {
    const { chartStyle } = window.Shared;
    const ticks = [0, 2500, 5000, 7500, 10000];
    const formatter = chartStyle.createAxisTickFormatter(ticks, { notation: 'auto', maxDecimals: 2 });

    expect(chartStyle.resolveAxisNotationForTicks(ticks, { notation: 'auto' })).toBe('scientific');
    expect(ticks.map(formatter)).toEqual(['0', '2.5×10³', '5×10³', '7.5×10³', '10⁴']);
  });

  test('keeps small automatic linear ticks in one scientific notation', () => {
    const { chartStyle } = window.Shared;
    const ticks = [0, 0.01, 0.001, 0.0001];
    const formatter = chartStyle.createAxisTickFormatter(ticks, { notation: 'auto', maxDecimals: 2 });

    expect(chartStyle.resolveAxisNotationForTicks(ticks, { notation: 'auto' })).toBe('scientific');
    expect(ticks.map(formatter)).toEqual(['0', '10⁻²', '10⁻³', '10⁻⁴']);
  });

  test('uses the same decimal precision throughout a linear axis', () => {
    const { chartStyle } = window.Shared;
    const ticks = [0, 0.05, 0.1, 0.15000000000000002, 0.2];
    for(const notation of ['auto', 'decimal']){
      const format = chartStyle.createAxisTickFormatter(ticks, { notation });
      expect(ticks.map(format)).toEqual(['0.00', '0.05', '0.10', '0.15', '0.20']);
    }
  });

  test('derives precision independently for signed and differently spaced axes', () => {
    const { chartStyle } = window.Shared;
    const signed = [-1, -0.5, 0, 0.5, 1];
    const other = [0, 0.125, 0.25, 0.375];
    const formatSigned = chartStyle.createAxisTickFormatter(signed);
    const formatOther = chartStyle.createAxisTickFormatter(other);
    expect(signed.map(formatSigned)).toEqual(['-1.0', '-0.5', '0.0', '0.5', '1.0']);
    expect(other.map(formatOther)).toEqual(['0.000', '0.125', '0.250', '0.375']);
    expect(formatSigned(0.5)).toBe('0.5');
    expect(formatSigned(0.125)).toBe('0.125');
  });

  test('preserves explicit trimming, fixed digits, and logarithmic decimal formatting', () => {
    const { chartStyle } = window.Shared;
    const ticks = [0, 0.05, 0.1];
    const format = options => ticks.map(chartStyle.createAxisTickFormatter(ticks, options));
    expect(format({ notation: 'decimal', trimTrailingZeros: true })).toEqual(['0', '0.05', '0.1']);
    expect(format({ notation: 'decimal', decimalDigits: 3, trimTrailingZeros: false }))
      .toEqual(['0.000', '0.050', '0.100']);
    expect(format({ notation: 'decimal', logScale: true })).toEqual(['0', '0.05', '0.1']);
    expect(chartStyle.createAxisTickFormatter([])(0.1)).toBe('0.1');
  });

  test('keeps automatic decimal axes decimal when no threshold is crossed', () => {
    const { chartStyle } = window.Shared;
    const ticks = [0, 2500, 5000, 7500, 9999];
    const formatter = chartStyle.createAxisTickFormatter(ticks, { notation: 'auto', maxDecimals: 2 });

    expect(chartStyle.resolveAxisNotationForTicks(ticks, { notation: 'auto' })).toBe('decimal');
    expect(ticks.map(formatter)).toEqual(['0', '2500', '5000', '7500', '9999']);
  });
});
