const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box theme-aware fill color resolution', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    hooks = window.Components?.box?.__testHooks;
  });

  test('exposes the color-resolution hooks', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveThemeAwareDefaultTraceColors).toBe('function');
    expect(typeof hooks.isBoxThemeNeutralColorToken).toBe('function');
    expect(typeof hooks.resolveIndividualPointThemeDefaults).toBe('function');
  });

  describe('grayscale scheme', () => {
    test('honors an explicit white fill instead of remapping to a gray default', () => {
      const { fillColor } = hooks.resolveThemeAwareDefaultTraceColors({
        schemeId: 'grayscale',
        colorIndex: 0,
        fillColor: '#FFFFFF'
      });
      expect(fillColor.toLowerCase()).toBe('#ffffff');
    });

    test('white is not treated as a theme-neutral token', () => {
      expect(hooks.isBoxThemeNeutralColorToken('#FFFFFF', { schemeId: 'grayscale' })).toBe(false);
      expect(hooks.isBoxThemeNeutralColorToken('white', { schemeId: 'grayscale' })).toBe(false);
    });

    test('still seeds a gray default when no fill is set', () => {
      const { fillColor } = hooks.resolveThemeAwareDefaultTraceColors({
        schemeId: 'grayscale',
        colorIndex: 0,
        fillColor: '',
        preferUnifiedDefault: true
      });
      expect(fillColor.toLowerCase()).toBe('#d1d1d1');
      const config = window.Components.box.createEmptyPayload().config;
      expect(config).toMatchObject({
        graphType: 'bar', pointMode: 'overlay', fill: '#D1D1D1', border: '#000000',
        borderWidth: '1', errorBarWidth: '1', errorMode: 'upper', barSummary: 'mean-sd',
        pointGlobalStyle: { size: 3, sizeMode: 'manual', fill: '#000000', borderColor: '#000000', borderWidth: 0 }
      });
      config.pointGlobalStyle.size = 9;
      expect(window.Components.box.createEmptyPayload().config.pointGlobalStyle.size).toBe(3);
    });

    test('honors explicit black instead of remapping it as a theme default', () => {
      expect(hooks.isBoxThemeNeutralColorToken('#000000', { schemeId: 'grayscale' })).toBe(false);
      const { fillColor } = hooks.resolveThemeAwareDefaultTraceColors({
        schemeId: 'grayscale',
        colorIndex: 1,
        fillColor: '#000000'
      });
      expect(fillColor.toLowerCase()).toBe('#000000');
    });

    test('box-shape white now matches individual-value-point behavior (homogeneity)', () => {
      const shapeFill = hooks.resolveThemeAwareDefaultTraceColors({
        schemeId: 'grayscale',
        colorIndex: 0,
        fillColor: '#FFFFFF'
      }).fillColor.toLowerCase();
      const pointFill = String(hooks.resolveIndividualPointThemeDefaults({
        schemeId: 'grayscale',
        colorIndex: 0,
        fillColor: '#FFFFFF'
      }).fill).toLowerCase();
      expect(shapeFill).toBe('#ffffff');
      expect(pointFill).toBe('#ffffff');
      expect(shapeFill).toBe(pointFill);
    });
  });

  describe('dark scheme', () => {
    test('honors explicit white instead of remapping it as a theme default', () => {
      expect(hooks.isBoxThemeNeutralColorToken('#FFFFFF', { schemeId: 'dark' })).toBe(false);
      const { fillColor } = hooks.resolveThemeAwareDefaultTraceColors({
        schemeId: 'dark',
        colorIndex: 0,
        fillColor: '#FFFFFF'
      });
      expect(fillColor.toLowerCase()).toBe('#ffffff');
    });
  });
});
