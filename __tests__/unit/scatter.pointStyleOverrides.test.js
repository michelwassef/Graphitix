const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Scatter point Fill/Shape overrides', () => {
  beforeEach(() => {
    jest.resetModules();
    global.Main = {};
    global.Components = {};
    global.Shared = {};
    loadComponentTestBootstrap('scatter');
  });

  test('keeps an edited point style when unique labels use uniform defaults', () => {
    const hooks = window.Components.scatter.__testHooks;

    expect(hooks.resolveLabelVisualStyle('sample-8', {
      useUniformLabelStyle: true,
      fill: '#000000',
      fallbackShape: 'circle',
      styleOverride: { fill: '#ff0000', shape: 'triangle' }
    })).toEqual({
      fill: '#ff0000',
      shape: 'triangle',
      legendLabel: ''
    });

    expect(hooks.resolveLabelVisualStyle('sample-9', {
      useUniformLabelStyle: true,
      fill: '#000000',
      fallbackShape: 'square'
    })).toEqual({
      fill: '#000000',
      shape: 'circle',
      legendLabel: ''
    });
  });

  test('orders grouped legends by dataset identity rather than first nonempty observation', () => {
    const hooks = window.Components.scatter.__testHooks;
    const points = [
      { seriesId:'C', datasetIndex:2, series:'Third' },
      { seriesId:'A', datasetIndex:0, series:'First' },
      { seriesId:'B', datasetIndex:1, series:'Second' },
      { seriesId:'C', datasetIndex:2, series:'Third' }
    ];
    expect(hooks.buildGroupedLegendSeries(points).map(e => e.id)).toEqual(['A','B','C']);
  });

  test('keeps a Prism legend label separate from the data group name', () => {
    const hooks = window.Components.scatter.__testHooks;
    expect(hooks.resolveLabelVisualStyle('Lymphoma', {
      styleOverride: { fill: '#ff00ff', legendLabel: 'Lymphoma > EZH2 LOF' }
    })).toEqual({
      fill: '#ff00ff',
      shape: 'circle',
      legendLabel: 'Lymphoma > EZH2 LOF'
    });
  });

  test('applies Global shape when unique-label shape maps are empty', () => {
    const hooks = window.Components.scatter.__testHooks;
    expect(hooks.applyGlobalShape('square')).toBe('square');

    expect(hooks.resolveLabelVisualStyle('sample-8', {
      useUniformLabelStyle: true,
      fill: '#000000',
      fallbackShape: 'circle'
    }).shape).toBe('square');
  });

  test('atomically restores heterogeneous point shapes after Global shape', () => {
    const hooks = window.Components.scatter.__testHooks;
    hooks.applyAggregateSymbolStyleState({
      globalShape: null,
      labelShapes: {},
      labelColors: {},
      labelStyles: {
        A: { shape: 'triangle' },
        B: { shape: 'diamond' }
      }
    }, 'test-seed');
    const before = hooks.captureAggregateSymbolStyleState();

    hooks.applyGlobalShape('square');
    expect(hooks.resolveLabelVisualStyle('A', { useUniformLabelStyle: true }).shape).toBe('square');

    expect(hooks.applyAggregateSymbolStyleState(before, 'undo')).toBe(true);
    expect(hooks.resolveLabelVisualStyle('A', { useUniformLabelStyle: true }).shape).toBe('triangle');
    expect(hooks.resolveLabelVisualStyle('B', { useUniformLabelStyle: true }).shape).toBe('diamond');
  });
});
