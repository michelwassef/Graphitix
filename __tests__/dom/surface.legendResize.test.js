const { loadComponentTestBootstrap } = require('../../test-support/componentTestBootstrap');

describe('Surface legend resize metrics', () => {
  beforeEach(() => {
    jest.resetModules();
    window.Shared = window.Shared || {};
    window.Components = window.Components || {};
    loadComponentTestBootstrap('surface');
  });

  test('legend uses the Heatmap fixed display-space geometry at every graph size', () => {
    const hooks = window.Components?.surface?.__testHooks;
    expect(hooks?.resolveLegendMetrics).toBeTruthy();
    expect(hooks?.resolvePlotMargins).toBeTruthy();

    const largeMargin = hooks.resolvePlotMargins({ width: 600, height: 600, fontSize: 16, showLegend: true });
    const smallMargin = hooks.resolvePlotMargins({ width: 300, height: 300, fontSize: 16, showLegend: true });
    const large = hooks.resolveLegendMetrics({
      width: 600,
      height: 600,
      margin: largeMargin,
      fontSize: 16,
      drawableFrame: { width: 600, height: 600 }
    });
    const small = hooks.resolveLegendMetrics({
      width: 300,
      height: 300,
      margin: smallMargin,
      fontSize: 16,
      drawableFrame: { width: 300, height: 300 }
    });

    [large, small].forEach(metrics => {
      expect(metrics.barHeight * metrics.displayScale).toBeCloseTo(80);
      expect(metrics.barWidth * metrics.displayScale).toBeCloseTo(15);
      expect(metrics.tickLength * metrics.displayScale).toBeCloseTo(4.2);
      expect(metrics.tickLabelGap * metrics.displayScale).toBeCloseTo(2);
    });
  });

  test('legend label font size follows the current scaled graph font size', () => {
    const hooks = window.Components?.surface?.__testHooks;
    const margin = hooks.resolvePlotMargins({ width: 300, height: 300, fontSize: 10, showLegend: true });
    const metrics = hooks.resolveLegendMetrics({ width: 300, height: 300, margin, fontSize: 10 });

    expect(metrics.legendFontSize).toBeCloseTo(7.5);
    expect(metrics.legendFontSize).toBeLessThan(9);
  });

  test('legend display geometry compensates for SVG projection scale', () => {
    const hooks = window.Components?.surface?.__testHooks;
    const margin = hooks.resolvePlotMargins({ width: 420, height: 420, fontSize: 12, showLegend: true });
    const metrics = hooks.resolveLegendMetrics({
      width: 420,
      height: 420,
      margin,
      fontSize: 12,
      drawableFrame: { width: 210, height: 210 }
    });

    expect(metrics.displayScale).toBe(0.5);
    expect(metrics.barWidth).toBe(30);
    expect(metrics.barHeight).toBe(160);
  });

  test('legend metrics can reserve space for graph-scope legend font overrides', () => {
    const hooks = window.Components?.surface?.__testHooks;
    const margin = hooks.resolvePlotMargins({ width: 420, height: 420, fontSize: 12, showLegend: true });
    const metrics = hooks.resolveLegendMetrics({ width: 420, height: 420, margin, fontSize: 12, legendFontSize: 20 });

    expect(metrics.legendFontSize).toBe(20);
    expect(metrics.tickLabelGap).toBe(4);
  });

  test('the scale rail uses the title-extended frame while legacy drag positions keep their old anchor', () => {
    const hooks = window.Components.surface.__testHooks;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.appendChild(svg);
    const options = { width: 420, height: 420, graphWidth: 436, margin: { top: 40, right: 80, bottom: 40 }, fontSize: 12, min: 0, max: 1, colorRamp: 'viridis' };
    const metrics = hooks.resolveLegendMetrics(options);
    const position = () => svg.querySelector('g.surface-legend').getAttribute('transform');

    hooks.renderLegend(svg, options);
    expect(position()).toBe(`translate(${436 + metrics.legendRightPad},40)`);
    hooks.renderLegend(svg, { ...options, position: { anchor: 'right-reserve', relX: 2, relY: 0.5 } });
    expect(position()).toBe(`translate(${436 + 2 * metrics.legendRightPad},210)`);
    hooks.renderLegend(svg, { ...options, position: { relX: 2, relY: 0.5 } });
    expect(position()).toBe(`translate(${340 + 2 * metrics.legendRightPad},210)`);
    expect(Number(svg.querySelector('[data-surface-color-scale-bar="1"]').getAttribute('width'))).toBe(15);
  });

  test('restored legend gradients migrate to their tab owner without duplicating definitions', () => {
    const hooks = window.Components.surface.__testHooks;
    const createSvg = tabId => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.dataset.workspaceTabId = tabId;
      document.body.appendChild(svg);
      return svg;
    };
    const a = createSvg('workspace-101');
    const b = createSvg('workspace-102');
    const options = { width: 420, height: 420, margin: { top: 40, right: 80, bottom: 40 }, fontSize: 12, min: 0, max: 1 };
    try {
      hooks.renderLegend(a, { ...options, colorRamp: 'viridis' });
      hooks.renderLegend(b, { ...options, colorRamp: 'magma' });
      const gradient = a.querySelector('defs linearGradient');
      const legend = a.querySelector('g.surface-legend');
      const bar = legend.querySelector('[data-surface-color-scale-bar="1"]');
      const peer = b.innerHTML;
      expect(gradient.id).toBe('surface-scale-workspace-101');
      expect(b.querySelector('defs linearGradient').id).toBe('surface-scale-workspace-102');
      gradient.id = 'surfaceGradientScale-old-document';
      legend.setAttribute('data-gradient-id', gradient.id);
      bar.setAttribute('fill', `url(#${gradient.id})`);
      const obsolete = gradient.cloneNode(true);
      obsolete.id = 'surfaceGradientScale-older-document';
      gradient.parentNode.appendChild(obsolete);
      hooks.renderLegend(a, { ...options, colorRamp: 'plasma' });
      expect(Array.from(a.querySelectorAll('defs linearGradient'))).toEqual([gradient]);
      expect(gradient.id).toBe('surface-scale-workspace-101');
      expect(legend.getAttribute('data-gradient-id')).toBe(gradient.id);
      expect(legend.querySelector('[data-surface-color-scale-bar="1"]').getAttribute('fill')).toBe(`url(#${gradient.id})`);
      expect(gradient.querySelectorAll('stop')).toHaveLength(6);
      expect(b.innerHTML).toBe(peer);
    } finally {
      a.remove();
      b.remove();
    }
  });

  test('ordinary Surface preset scales retain historical colors and share their actual legend stops', () => {
    const hooks = window.Components.surface.__testHooks;
    const ramps = {
      grayscale: ['#000000','#2e2e2e','#525252','#737373','#969696','#bdbdbd','#e0e0e0','#ffffff'],
      viridis: ['#440154','#3b528b','#21908d','#5dc863','#fde725'],
      plasma: ['#0d0887','#6a00a8','#b12a90','#e16462','#fca636','#f0f921'],
      magma: ['#0c081b','#2a115b','#5c1f78','#933d6c','#c75b54','#f48834','#fbf671'],
      turbo: ['#30123b','#4145ab','#2f9df4','#43ecb0','#fde54c','#f45f2a','#821529'],
      bluered: ['#1f77b4','#6baed6','#c7e9ff','#fee0d2','#fcbba1','#ef3b2c']
    };
    const rgb = hex => `rgb(${[1,3,5].map(i => Number.parseInt(hex.slice(i,i+2),16)).join(',')})`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.appendChild(svg);
    for(const [colorRamp, colors] of Object.entries(ramps)){
      const min = -1;
      const max = colors.length - 2;
      const color = hooks.createColorScale(min, max, colorRamp);
      const constant = hooks.createColorScale(2, 2, colorRamp);
      colors.forEach((hex,i) => expect(color(min+i)).toBe(rgb(hex)));
      expect(color(min-1)).toBe(rgb(colors[0]));
      expect(color(max+1)).toBe(rgb(colors.at(-1)));
      expect(constant(2)).toBe(rgb(colors[Math.floor(colors.length/2)]));
      expect(color(NaN)).toBe(constant(2));
      hooks.renderLegend(svg, { width: 420, height: 420, margin: { top:40,right:80,bottom:40 },
        fontSize:12, min, max, colorRamp });
      const stops = Array.from(svg.querySelectorAll('stop[data-quantitative-ramp="1"]'));
      expect(stops.map(stop => stop.getAttribute('stop-color'))).toEqual(colors);
      expect(stops.map(stop => stop.getAttribute('offset')))
        .toEqual(colors.map((hex,i) => `${i/(colors.length-1)*100}%`));
    }
    svg.remove();
  });

  test('continuous legend labels retain scale semantics and their rendered size', () => {
    const hooks = window.Components?.surface?.__testHooks;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.appendChild(svg);

    hooks.renderLegend(svg, {
      width: 420,
      height: 420,
      margin: hooks.resolvePlotMargins({ width: 420, height: 420, fontSize: 12, showLegend: true }),
      fontSize: 12,
      min: 0,
      max: 1,
      colorRamp: 'viridis'
    });

    const legend = svg.querySelector('g.surface-legend');
    const bar = legend.querySelector('[data-surface-color-scale-bar="1"]');
    const ticks = Array.from(legend.querySelectorAll('[data-surface-color-scale-tick="1"]'));
    const labels = Array.from(legend.querySelectorAll('text'));
    expect(legend.dataset.surfaceLegendHeightMode).toBe('fixed');
    expect(legend.dataset.surfaceLegendDisplayHeight).toBe('80');
    expect(legend.dataset.surfaceLegendDisplayWidth).toBe('15');
    expect(bar.getAttribute('width')).toBe('15');
    expect(bar.getAttribute('height')).toBe('80');
    expect(bar.getAttribute('stroke')).toBe('#333');
    expect(bar.getAttribute('stroke-width')).toBe('1');
    expect(bar.getAttribute('vector-effect')).toBe('non-scaling-stroke');
    expect(ticks).toHaveLength(5);
    expect(labels).toHaveLength(5);
    expect(labels.map(label => label.textContent)).toEqual(['0', '0.25', '0.5', '0.75', '1']);
    expect(ticks.map(tick => Number(tick.getAttribute('y1')))).toEqual([80, 60, 40, 20, 0]);
    ticks.forEach(tick => {
      expect(tick.getAttribute('stroke')).toBe('#333');
      expect(tick.getAttribute('stroke-width')).toBe('1');
      expect(tick.getAttribute('vector-effect')).toBe('non-scaling-stroke');
    });
    labels.forEach(label => {
      expect(label.dataset.fontRole).toBe('scaleTick');
      expect(label.dataset.fontCollection).toBe('scale');
      expect(label.dataset.fontEditable).toBe('1');
      expect(label.getAttribute('font-size')).toBe('9');
      expect(label.getAttribute('text-anchor')).toBe('start');
      expect(label.getAttribute('dominant-baseline')).toBe('middle');
    });
    expect(svg.querySelector('g.surface-legend [data-font-legend-frame="1"]')).toBeNull();
  });

  test('saved graph title font size survives the surface redraw base-size reset', () => {
    const hooks = window.Components?.surface?.__testHooks;
    const fontControls = window.Shared?.fontControls;
    expect(hooks?.applySavedFontStyle).toBeTruthy();
    expect(fontControls?.importScopeStyles).toBeTruthy();

    const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    title.dataset.fontScope = 'surface';
    title.dataset.fontKey = 'graphTitle';
    title.dataset.fontEditable = '1';
    title.setAttribute('font-size', '12');

    fontControls.importScopeStyles('surface', {
      graphTitle: { fontSize: '24px', fontSizeResizeReference: 1 }
    }, { prune: false, broadcast: false });

    // Surface reuses its title node, so every redraw first reapplies the computed
    // graph base size. The saved per-title style must then be restored, matching
    // the behavior of 3D scatter where text nodes are freshly marked each draw.
    title.setAttribute('font-size', '10');
    hooks.applySavedFontStyle(title);

    expect(title.getAttribute('font-size')).toBe('24px');
  });

});
