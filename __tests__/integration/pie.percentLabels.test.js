const { loadProductionBootstrap } = require('../../test-support/productionLoader');

describe('Pie percentage labels', () => {
  jest.setTimeout(240000);

  async function flushAsyncWork(iterations = 20){
    for(let index = 0; index < iterations; index += 1){
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  async function activateWorkspace(type){
    const graphSelection = window.Main?.tabs?.handleGraphSelection;
    expect(typeof graphSelection).toBe('function');
    const result = graphSelection(type);
    if(result && typeof result.then === 'function'){
      await result;
    }
    await Promise.resolve();
  }

  function setFixedPiePlotDimensions(width, height){
    const plot = document.getElementById('piePlot');
    const svgBox = document.querySelector('#pieGraphPanel .svgbox');
    expect(plot).toBeTruthy();
    expect(svgBox).toBeTruthy();
    if(svgBox?.style){
      svgBox.style.width = `${width}px`;
      svgBox.style.height = `${height}px`;
    }
    const readWidth = () => Number.parseFloat(svgBox?.style?.width) || width;
    const readHeight = () => Number.parseFloat(svgBox?.style?.height) || height;
    Object.defineProperty(plot, 'clientWidth', {
      configurable: true,
      get: readWidth
    });
    Object.defineProperty(plot, 'clientHeight', {
      configurable: true,
      get: readHeight
    });
    plot.getBoundingClientRect = () => {
      const currentWidth = readWidth();
      const currentHeight = readHeight();
      return { width: currentWidth, height: currentHeight, top: 0, left: 0, right: currentWidth, bottom: currentHeight };
    };
    svgBox.getBoundingClientRect = () => {
      const currentWidth = readWidth();
      const currentHeight = readHeight();
      return { width: currentWidth, height: currentHeight, top: 0, left: 0, right: currentWidth, bottom: currentHeight };
    };
  }

  beforeEach(() => {
    jest.resetModules();
    delete window.Main;
    delete window.Components;
    delete window.Shared;
    delete global.Main;
    delete global.Components;
    delete global.Shared;
    if(typeof global.__restoreTestDebugLogs === 'function'){
      global.__restoreTestDebugLogs();
    }
    if(typeof global.__resetGrid__ === 'function'){
      global.__resetGrid__();
    }

    loadProductionBootstrap({
      vendorMode: 'fake',
      preloadComponents: ['pie']
    });
  });

  afterEach(() => {
    if(typeof global.__suppressTestDebugLogs === 'function'){
      global.__suppressTestDebugLogs();
    }
  });

  test('plot-stat summaries use the analysis-specific effect-size label', () => {
    const hooks = window.Components?.pie?.__testHooks;
    expect(hooks).toBeTruthy();
    const dataModel = {
      columns: [
        { index: 1, label: 'Observed' },
        { index: 2, label: 'Expected' }
      ],
      rows: [
        { category: 'A', values: { 1: 30, 2: 20 } },
        { category: 'B', values: { 1: 20, 2: 20 } },
        { category: 'C', values: { 1: 10, 2: 20 } }
      ]
    };

    const gof = hooks.buildPlotStatsLines(dataModel, {
      scope: 'gof',
      test: 'chi-square',
      valueColumn: 1,
      expectedColumn: 2
    });
    expect(gof).toHaveLength(1);
    expect(gof[0]).toContain("Cohen's w (Pearson \u03c7\u00b2) = 0.408");
    expect(gof[0]).not.toMatch(/Cram[ée]r's V/);

    const contingency = hooks.buildPlotStatsLines(dataModel, {
      scope: 'all',
      test: 'chi-square',
      selectedCols: new Set([1, 2]),
      sparseThreshold: 5,
      yatesCorrection: false
    });
    expect(contingency).toHaveLength(1);
    expect(contingency[0]).toContain("Cram\u00e9r's V (Pearson \u03c7\u00b2) = 0.211");
  });

  test('shared radial percentage auto-fit shrinks to the narrowest slice', () => {
    const hooks = window.Components?.pie?.__testHooks;
    expect(hooks).toBeTruthy();

    const fractions = [0.05, 0.15, 0.35, 0.45];
    let startAngle = 0;
    const slices = fractions.map((fraction, index) => {
      const endAngle = startAngle + (Math.PI * 2 * fraction);
      const slice = {
        seriesIndex: 0,
        sliceIndex: index,
        text: `${(fraction * 100).toFixed(1)}%`,
        cx: 120,
        cy: 120,
        startAngle,
        endAngle,
        innerRadius: 0,
        outerRadius: 64,
        preferredRadius: 38
      };
      startAngle = endAngle;
      return slice;
    });

    const layout = hooks.computeRadialPercentLabelLayout({
      slices,
      baseFontSize: 12,
      fontScale: 1
    });

    expect(layout).toBeTruthy();
    expect(layout.placements).toHaveLength(4);
    expect(layout.fontSize).toBeLessThan(12);
    expect(layout.fontSize).toBeGreaterThan(0);
  });

  test('native Prism Pie imports retain the 12 o’clock start orientation', () => {
    const hooks = window.Components?.pie?.__testHooks;
    expect(hooks?.resolvePrismPieStartAngle).toEqual(expect.any(Function));
    expect(hooks.resolvePrismPieStartAngle({ pieSlices: [{ index: 0 }] })).toBe('-90');
    expect(hooks.resolvePrismPieStartAngle({ startAngle: 0, pieSlices: [{ index: 0 }] })).toBe('0');
    expect(hooks.resolvePrismPieStartAngle({})).toBeNull();
  });

  test('pie draw renders percentage labels in a dedicated top layer with one common font size', async () => {
    await activateWorkspace('pie');
    setFixedPiePlotDimensions(760, 360);

    window.Components.pie.loadFromPayload({
      type: 'pie',
      data: [
        ['Category', 'Observed', 'Expected'],
        ['A', 5, 25],
        ['B', 15, 25],
        ['C', 35, 25],
        ['D', 45, 25]
      ],
      config: {
        title: 'Proportion graph',
        chartType: 'pie',
        showPercents: true,
        showFrame: false,
        showLegend: true,
        startAngle: '0',
        fontSize: '12'
      }
    });
    const activeTab = window.Main.tabs.getActiveTab();
    await window.Components.pie.draw({
      force: true,
      reason: 'pie-percent-label-render-test',
      tabId: activeTab?.id
    });
    await flushAsyncWork(10);

    const svg = document.querySelector('#piePlot svg');
    expect(svg).toBeTruthy();

    const dataLayer = svg.querySelector('g[data-layer="pie-data"]');
    const labelLayer = svg.querySelector('g[data-layer="pie-labels"]');
    expect(dataLayer).toBeTruthy();
    expect(labelLayer).toBeTruthy();

    const children = Array.from(svg.children);
    expect(children.indexOf(labelLayer)).toBeGreaterThan(children.indexOf(dataLayer));

    const percentLabels = Array.from(labelLayer.querySelectorAll('text'))
      .filter(node => /%$/.test(node.textContent || ''));
    expect(percentLabels).toHaveLength(8);

    const fontSizes = new Set(percentLabels.map(node => node.getAttribute('font-size')));
    expect(fontSizes.size).toBe(1);
    percentLabels.forEach(node => {
      expect(node.parentNode).toBe(labelLayer);
    });
  });

  test('imported radial dimensions publish overflow around the canonical frame', async () => {
    await activateWorkspace('pie');
    setFixedPiePlotDimensions(300, 240);
    const component = window.Components.pie;
    component.loadFromPayload({
      type: 'pie',
      data: [['Category', 'Y1'], ['non-responsive', 4254], ['responsive', 289]],
      config: {
        title: '', chartType: 'pie', prismRadialDiameterPx: 288,
        showLegend: true, showPercents: false, fontSize: '12'
      }
    });
    const tabId = window.Main.tabs.getActiveTab().id;
    await component.draw({ force: true, tabId });
    await flushAsyncWork(10);

    const svg = document.querySelector('#piePlot svg');
    const frame = component.__testHooks.resolveDrawableFrame(document.getElementById('piePlot'));
    const baseHeight = Number(svg.dataset.graphContentBaseHeight);
    const baseWidth = Number(svg.dataset.graphContentBaseWidth);
    expect(baseHeight).toBeCloseTo(Math.floor(frame.height), 3);
    expect(baseWidth).toBeCloseTo(Math.floor(frame.width), 3);
    expect(Number(svg.dataset.graphContentReserveBottom)).toBeCloseTo(
      Number(svg.getAttribute('height')) - baseHeight, 3
    );
    expect(Number(svg.dataset.graphContentReserveBottom)).toBeGreaterThan(0);
    const box = svg.closest('.svgbox');
    expect(box.dataset.graphContentEnvelope).toBe('true');
    expect(parseFloat(box.style.getPropertyValue('--graph-content-extra-bottom'))).toBeGreaterThan(0);

    const trace = svg.querySelector('[data-pie-trace]');
    const path = trace.getAttribute('d');
    const center = /^M ([\d.e+-]+) ([\d.e+-]+)/i.exec(path);
    const radius = Number(/A ([\d.e+-]+)/i.exec(path)[1]);
    expect(radius * 2).toBeCloseTo(288, 5);
    expect(Number(center[2]) - radius).toBeGreaterThanOrEqual(0);
    expect(Number(center[2]) + radius).toBeLessThan(Number(svg.getAttribute('height')));
    // Imported size needs only its diameter plus title/label space.
    expect(Number(svg.getAttribute('height'))).toBeLessThan(450);
  });

  test('omits all-zero categories from the radial projection', async () => {
    await activateWorkspace('pie');
    setFixedPiePlotDimensions(760, 360);

    window.Components.pie.loadFromPayload({
      type: 'pie',
      data: [
        ['Category', 'Observed'],
        ['A', 25],
        ['B', 29],
        ['C', 7],
        ['D', 2],
        ['E', 0]
      ],
      config: {
        title: 'Round trip pie',
        chartType: 'pie',
        showPercents: false,
        showLegend: true,
        fontSize: '12'
      }
    });
    const activeTab = window.Main.tabs.getActiveTab();
    await window.Components.pie.draw({ force: true, reason: 'pie-zero-category-test', tabId: activeTab?.id });
    await flushAsyncWork(10);

    const svg = document.querySelector('#piePlot svg');
    expect(svg).toBeTruthy();
    expect(svg.querySelectorAll('[data-pie-trace]').length).toBe(4);
    expect(svg.querySelector('[data-pie-trace-label="E"]')).toBeNull();
    expect(Array.from(svg.querySelectorAll('text')).map(node => node.textContent)).not.toContain('E');
  });

  test('keeps Prism outer borders independent of slice strokes and category legend colors', async () => {
    await activateWorkspace('pie');
    setFixedPiePlotDimensions(760, 360);

    window.Components.pie.loadFromPayload({
      type: 'pie',
      data: [
        ['Category', 'Observed'],
        ['A', 25],
        ['B', 29],
        ['C', 7],
        ['D', 2]
      ],
      config: {
        title: 'Outer border',
        chartType: 'pie',
        showLegend: true,
        borderWidth: 0,
        outerBorderEnabled: true,
        outerBorderColor: '#0000ff',
        outerBorderWidth: 5,
        fontSize: '12'
      }
    });
    const activeTab = window.Main.tabs.getActiveTab();
    await window.Components.pie.draw({ force: true, reason: 'pie-outer-border-test', tabId: activeTab?.id });
    await flushAsyncWork(10);

    const svg = document.querySelector('#piePlot svg');
    const borders = svg.querySelectorAll('[data-pie-outer-border="true"]');
    expect(borders).toHaveLength(1);
    expect(borders[0].getAttribute('stroke')).toBe('#0000ff');
    expect(Number(borders[0].getAttribute('stroke-width'))).toBe(5);
    const slices = Array.from(svg.querySelectorAll('[data-pie-trace]'));
    expect(slices).toHaveLength(4);
    expect(slices.every(node => !node.hasAttribute('stroke'))).toBe(true);
    const colorsByCategory = new Map(slices.map(node => [
      node.getAttribute('data-pie-trace-label'), node.getAttribute('fill')
    ]));
    expect(new Set(colorsByCategory.values()).size).toBe(4);
    const swatches = Array.from(svg.querySelectorAll('[data-legend-swatch="1"]'));
    expect(swatches).toHaveLength(4);
    for(const swatch of swatches){
      expect(colorsByCategory.has(swatch.getAttribute('data-legend-key'))).toBe(true);
      expect(swatch.getAttribute('fill')).toBe(colorsByCategory.get(swatch.getAttribute('data-legend-key')));
    }
  });

  test('stacked axis tick length change preserves the manual tick interval', async () => {
    await activateWorkspace('pie');
    setFixedPiePlotDimensions(760, 360);

    window.Components.pie.loadFromPayload({
      type: 'pie',
      data: [
        ['Category', 'Observed', 'Expected'],
        ['A', 25, 15],
        ['B', 35, 30],
        ['C', 20, 40]
      ],
      config: {
        title: 'Stacked proportions',
        chartType: 'stacked',
        showPercents: true,
        showFrame: false,
        showLegend: true,
        startAngle: '0',
        fontSize: '12'
      }
    });
    const activeTab = window.Main.tabs.getActiveTab();
    await window.Components.pie.draw({
      force: true,
      reason: 'pie-stacked-axis-controls-test',
      tabId: activeTab?.id
    });
    await flushAsyncWork(10);

    const axisLines = Array.from(document.querySelectorAll(
      '#piePlot svg g[data-layer="pie-axis"] line[data-axis-control="1"]'
    ));
    const yAxis = axisLines.find(line => {
      const width = Math.abs(Number(line.getAttribute('x2')) - Number(line.getAttribute('x1')));
      const height = Math.abs(Number(line.getAttribute('y2')) - Number(line.getAttribute('y1')));
      return height > width;
    });
    expect(yAxis).toBeTruthy();
    yAxis.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const panel = document.querySelector(
      '.font-toolbar-host[data-font-toolbar-scope="pie"] .axis-controls-panel'
    );
    expect(panel).toBeTruthy();
    const tickIntervalInput = panel.querySelector(
      '.axis-controls-panel__field--numeric:not(.axis-controls-panel__field--major-tick-length) input[type="number"]'
    );
    const tickLengthInput = panel.querySelector(
      '.axis-controls-panel__field--major-tick-length input[type="number"]'
    );
    expect(tickIntervalInput).toBeTruthy();
    expect(tickLengthInput).toBeTruthy();

    tickIntervalInput.value = '25';
    tickIntervalInput.dispatchEvent(new Event('change', { bubbles: true }));
    tickLengthInput.value = '9';
    tickLengthInput.dispatchEvent(new Event('change', { bubbles: true }));
    await flushAsyncWork(20);

    const payload = window.Components.pie.getPayload();
    expect(payload.config.axis.tickIntervalY).toBe(25);
    expect(payload.config.axis.majorTickLengthY).toBe(9);

    window.Components.pie.loadFromPayload(payload, {
      source: 'pie-stacked-axis-controls-reopen-test',
      skipDraw: true
    });
    const reopenedPayload = window.Components.pie.getPayload();
    expect(reopenedPayload.config.axis.tickIntervalY).toBe(25);
    expect(reopenedPayload.config.axis.majorTickLengthY).toBe(9);
  });
});
