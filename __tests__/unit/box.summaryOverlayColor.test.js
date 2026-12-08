const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Box summary overlay color precedence', () => {
  let hooks;

  beforeAll(() => {
    jest.resetModules();
    loadComponentTestBootstrap('box');
    hooks = window.Components?.box?.__testHooks;
  });

  test('single visible raw observation replaces only the redundant SD or SEM center stroke', () => {
    const draw = hooks.shouldDrawStripSummaryOverlay;
    for(const mode of ['mean-sd','mean-sem']){
      expect(draw(mode,{},false,1,1)).toBe(false);
      expect(draw(mode,{},false,2,2)).toBe(true);
      expect(draw(mode,{},false,1,0)).toBe(true);
      expect(draw(mode,{enteredSummary:{}},false,1,1)).toBe(true);
    }
    expect(draw('mean-point',{},false,1,1)).toBe(true);
    expect(draw('none',{},false,2,2)).toBe(false);
    expect(draw('mean-sd',{},true,2,2)).toBe(false);
  });

  test('explicit summary color overrides grayscale fallback', () => {
    expect(hooks).toBeDefined();
    expect(typeof hooks.resolveBoxSummaryOverlayColor).toBe('function');

    const color = hooks.resolveBoxSummaryOverlayColor(
      { color: '#ff0000' },
      '#7a7a7a',
      '#2e2e2e',
      { schemeId: 'grayscale' }
    );

    expect(color).toBe('#ff0000');
  });

  test('grayscale fallback stays black when no explicit summary color is set', () => {
    const color = hooks.resolveBoxSummaryOverlayColor(
      null,
      '#7a7a7a',
      '#2e2e2e',
      { schemeId: 'grayscale' }
    );

    expect(color).toBe('#000000');
  });
});
