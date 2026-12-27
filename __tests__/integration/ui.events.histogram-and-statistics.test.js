'use strict';

const { ensureJStatStub, activateWorkspace, getExampleData, flushAsyncWork } = require('../../test-support/uiEventsTestSetup');
const { installSvgTextGeometry } = require('../setup/svgTextGeometry');

describe('UI events: Histogram and statistics', () => {

  test('Histogram: Load Example populates data', async () => {
    await activateWorkspace('hist');
    const btn = document.getElementById('histLoadExample');
    expect(btn).toBeTruthy();
    btn.click();
    await flushAsyncWork();
    const loads = (global.__GRID_CALLS__ || []).filter(c => c.type === 'loadData' && c.containerId === 'histHot');
    expect(loads.length).toBeGreaterThan(0);
    const expectedHeader = getExampleData('hist', 'default')[0];
    const populated = loads.find(call => JSON.stringify(call.firstRow) === JSON.stringify(expectedHeader));
    expect(populated?.firstRow).toEqual(expectedHeader);
    await flushAsyncWork();
  });

  test('Histogram: automatic X range includes negative values', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const xMinInput = document.getElementById('histXMin');
    expect(component).toBeTruthy();
    expect(xMinInput?.value).toBe('');

    const tab = window.Main?.tabs?.getActiveTab?.();
    const payload = component.createEmptyPayload();
    expect(payload.config?.axisLimits?.xMin).toBeNull();
    payload.data = [
      ['Values'],
      [-8],
      [-4],
      [2]
    ];
    component.loadFromPayload(payload, {
      source: 'test-negative-auto-x-range',
      tab,
      tabId: tab?.id
    });
    expect(xMinInput?.value).toBe('');
    await component.draw({ reason: 'test-negative-auto-x-range' });
    await flushAsyncWork(20);

    const tickValues = Array.from(document.querySelectorAll('#histSvg text'))
      .map(node => Number(node.textContent))
      .filter(Number.isFinite);
    expect(Math.min(...tickValues)).toBeLessThanOrEqual(-8);
    expect(component.getPayload()?.config?.axisLimits?.xMin).toBeNull();
  });

  test('Histogram: manual X minimum still overrides automatic range', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    const payload = component.createEmptyPayload();
    payload.data = [['Values'], [-8], [-4], [2]];
    payload.config.axisLimits.xMin = -3.3;
    component.loadFromPayload(payload, {
      source: 'test-manual-x-minimum',
      tab,
      tabId: tab?.id
    });
    await component.draw({ reason: 'test-manual-x-minimum' });
    await flushAsyncWork(20);

    expect(document.getElementById('histXMin')?.value).toBe('-3.3');
    expect(component.getPayload()?.config?.axisLimits?.xMin).toBe(-3.3);
    const tickValues = Array.from(document.querySelectorAll('#histSvg text'))
      .map(node => Number(node.textContent))
      .filter(Number.isFinite);
    expect(Math.min(...tickValues)).toBeCloseTo(-3.3, 10);
  });

  test('Histogram: multi-series legend preserves the SVG aspect ratio', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    const payload = component.createEmptyPayload();
    payload.data = [
      ['Control', 'Treatment'],
      [38, 41],
      [42, 46],
      [50, 55],
      [62, 70]
    ];
    component.loadFromPayload(payload, {
      source: 'test-multi-series-legend-aspect',
      tab,
      tabId: tab?.id
    });
    await component.draw({ reason: 'test-multi-series-legend-aspect' });
    await flushAsyncWork(20);

    const svg = document.getElementById('histSvg');
    expect(svg?.querySelectorAll('[data-font-role="legend"]').length).toBe(2);
    expect(svg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
  });

  test('Histogram: empty bins and shared separators render no duplicate strokes', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    const payload = component.createEmptyPayload();
    payload.data = [['Values'], [0], [0], [0], [1], [1], [2], [10]];
    payload.config.frequency = {
      ...(payload.config.frequency || {}),
      binningMode: 'width',
      manualBinWidth: 1,
      firstCenterAuto: false,
      firstCenter: 0,
      lastCenterAuto: false,
      lastCenter: 10
    };
    component.loadFromPayload(payload, {
      source: 'test-empty-bin-baseline',
      tab,
      tabId: tab?.id,
      skipDraw: true
    });
    await component.draw({ reason: 'test-empty-bin-baseline' });
    await flushAsyncWork(20);

    const activeRoot = window.Shared?.workspaceTabs?.getMountedRoot?.(tab, 'hist') || document;
    const bars = Array.from(activeRoot.querySelectorAll(
      '#histSvg [data-hist-bar="1"][data-series-role="hist-fill"]'
    ));
    expect(bars.length).toBeGreaterThan(0);
    expect(bars.every(bar => {
      const points = Array.from(String(bar.getAttribute('d') || '').matchAll(
        /[ML]\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g
      ));
      const yValues = new Set(points.map(match => Number(match[2]).toFixed(6)));
      return yValues.size > 1;
    })).toBe(true);
    expect(bars.every(bar => !bar.hasAttribute('stroke') || bar.getAttribute('stroke') === 'none')).toBe(true);
    const borders = activeRoot.querySelectorAll(
      '#histSvg [data-series-role="hist-border"][data-series-key="col-0"]'
    );
    expect(borders).toHaveLength(1);
    const borderCommands = Array.from(String(borders[0].getAttribute('d') || '').matchAll(
      /([ML])\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g
    )).map(match => ({
      command: match[1],
      x: Number(match[2]),
      y: Number(match[3])
    }));
    const verticalSegments = [];
    let previousPoint = null;
    borderCommands.forEach(command => {
      if(command.command === 'L' && previousPoint && previousPoint.x === command.x){
        verticalSegments.push({
          x: command.x,
          start: Math.min(previousPoint.y, command.y),
          end: Math.max(previousPoint.y, command.y)
        });
      }
      previousPoint = command;
    });
    const segmentKeys = verticalSegments.map(segment => (
      `${segment.x.toFixed(6)}:${segment.start.toFixed(6)}:${segment.end.toFixed(6)}`
    ));
    expect(new Set(segmentKeys).size).toBe(segmentKeys.length);
    const segmentsByX = verticalSegments.reduce((groups, segment) => {
      const key = segment.x.toFixed(6);
      if(!groups.has(key)){
        groups.set(key, []);
      }
      groups.get(key).push(segment);
      return groups;
    }, new Map());
    let touchingJointCount = 0;
    segmentsByX.forEach(segments => {
      const ordered = segments.slice().sort((left, right) => left.start - right.start);
      for(let index = 1; index < ordered.length; index += 1){
        expect(ordered[index - 1].end).toBeLessThanOrEqual(ordered[index].start + 1e-6);
        if(Math.abs(ordered[index - 1].end - ordered[index].start) <= 1e-6){
          touchingJointCount += 1;
        }
      }
    });
    expect(touchingJointCount).toBeGreaterThan(0);
  });

  test('Histogram: graph options own the legend toggle and Trace transparency round-trips', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    const legendToggle = document.getElementById('histShowLegend');
    expect(component).toBeTruthy();
    expect(legendToggle?.closest('.resizer-options-menu')).toBeTruthy();
    expect(legendToggle?.closest('.config-panel')).toBeNull();

    const payload = component.createEmptyPayload();
    payload.data = [
      ['Control', 'Treatment'],
      [38, 41],
      [42, 46],
      [50, 55],
      [62, 70]
    ];
    component.loadFromPayload(payload, {
      source: 'test-trace-transparency',
      tab,
      tabId: tab?.id
    });
    await component.draw({ reason: 'test-trace-transparency' });
    await flushAsyncWork(20);

    const stageLegendViewport = jest.spyOn(window.Shared.chartStyle, 'stageLegendViewport');
    legendToggle.checked = false;
    legendToggle.dispatchEvent(new Event('change', { bubbles: true }));
    await flushAsyncWork(20);
    expect(stageLegendViewport).not.toHaveBeenCalled();
    expect(component.getPayload()?.config?.showLegend).toBe(false);
    stageLegendViewport.mockRestore();

    const defaultTrace = document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-trace"]');
    const defaultFill = document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-fill"]');
    const defaultBorder = document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-border"]');
    expect(Number(defaultTrace?.getAttribute('opacity'))).toBeCloseTo(0.65, 6);
    expect(defaultFill?.getAttribute('fill-opacity')).toBe('1');
    expect(defaultBorder).toBeTruthy();
    expect(defaultBorder?.hasAttribute('stroke-opacity')).toBe(false);

    const controlBar = document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-fill"]');
    expect(controlBar).toBeTruthy();
    controlBar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushAsyncWork(5);

    const transparencyInput = document.querySelector(
      '[aria-label="Trace"] .additional-line-controls-panel__transparency-input'
    );
    expect(transparencyInput).toBeTruthy();
    expect(Number(transparencyInput.value)).toBe(35);
    transparencyInput.value = '45';
    transparencyInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushAsyncWork(20);

    const saved = component.getPayload();
    expect(saved?.config?.seriesOpacities?.['col-0']).toBeCloseTo(0.55, 6);
    expect(
      Number(document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-trace"]')?.getAttribute('opacity'))
    ).toBeCloseTo(0.55, 6);
    expect(
      document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-fill"]')?.getAttribute('fill-opacity')
    ).toBe('1');
    expect(
      document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-border"]')?.hasAttribute('stroke-opacity')
    ).toBe(false);

    component.loadFromPayload(saved, {
      source: 'test-trace-transparency-reload',
      tab,
      tabId: tab?.id
    });
    await component.draw({ reason: 'test-trace-transparency-reload' });
    await flushAsyncWork(20);

    expect(component.getPayload()?.config?.seriesOpacities?.['col-0']).toBeCloseTo(0.55, 6);
    expect(
      Number(document.querySelector('#histSvg [data-series-key="col-0"][data-series-role="hist-trace"]')?.getAttribute('opacity'))
    ).toBeCloseTo(0.55, 6);
  });

  test('Histogram: grid and axes paint above data marks in overlay and panel layouts', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    expect(component).toBeTruthy();
    expect(tab).toBeTruthy();

    for (const [plotMode, display] of [
      ['histogram', 'overlay'],
      ['density', 'overlay'],
      ['histogram', 'panels'],
      ['density', 'panels']
    ]) {
      const payload = component.createEmptyPayload();
      payload.data = [
        ['Control', 'Treatment'],
        [38, 41],
        [42, 46],
        [50, 55],
        [62, 70]
      ];
      payload.config = {
        ...(payload.config || {}),
        plotMode,
        showGrid: true,
        seriesLayout: { display, arrangement: 'grid', sharedY: true },
        ...(plotMode === 'density' ? { distributions: { selected: ['normal'], showPdf: true } } : {})
      };
      const reason = `test-hist-layer-order-${plotMode}-${display}`;
      component.loadFromPayload(payload, {
        source: reason,
        tab,
        tabId: tab.id,
        skipDraw: true
      });
      await component.draw({ reason, tabId: tab.id });
      await flushAsyncWork(20);

      const svg = document.getElementById('histSvg');
      expect(svg).toBeTruthy();
      if (plotMode === 'density') {
        expect(svg.querySelectorAll('[data-overlay-type="pdf"]').length).toBeGreaterThan(0);
      }
      const markSelector = '[data-series-role="hist-trace"], [data-series-role="hist-fill"], '
        + '[data-series-role="hist-border"], [data-series-role="density-area"], [data-series-role="density-line"], '
        + '[data-overlay-type], .hist-overlay';
      if (display === 'overlay') {
        const children = Array.from(svg.children);
        const gridIndex = children.findIndex(node => node.getAttribute('data-grid-control') === '1');
        const dataIndex = children.findIndex(node => node.getAttribute('data-layer') === 'hist-data');
        const axisIndex = children.findIndex(node => node.getAttribute('data-presentation-part') === 'axis-roles');
        expect(gridIndex).toBeGreaterThanOrEqual(0);
        expect(dataIndex).toBeGreaterThan(gridIndex);
        expect(axisIndex).toBeGreaterThan(dataIndex);
        const dataLayer = children[dataIndex];
        const marks = Array.from(svg.querySelectorAll(markSelector));
        expect(marks.length).toBeGreaterThan(0);
        expect(marks.every(node => node.closest('[data-layer="hist-data"]') === dataLayer)).toBe(true);
      } else {
        const panels = Array.from(svg.querySelectorAll('[data-hist-panel-index]'));
        expect(panels.length).toBeGreaterThan(0);
        panels.forEach(panel => {
          const children = Array.from(panel.children);
          const gridIndex = children.findIndex(node => node.getAttribute('data-hist-panel-grid') === '1');
          const dataIndex = children.findIndex(node => node.getAttribute('data-layer') === 'hist-panel-data');
          const axisIndex = children.findIndex(node => node.getAttribute('data-presentation-part') === 'axis-roles');
          expect(gridIndex).toBeGreaterThanOrEqual(0);
          expect(dataIndex).toBeGreaterThan(gridIndex);
          expect(axisIndex).toBeGreaterThan(dataIndex);
          const dataLayer = children[dataIndex];
          const marks = Array.from(panel.querySelectorAll(markSelector));
          expect(marks.length).toBeGreaterThan(0);
          expect(marks.every(node => node.closest('[data-layer="hist-panel-data"]') === dataLayer)).toBe(true);
        });
      }
    }
  });

  test('Histogram: zero density border thickness omits density outlines in overlay and panel layouts', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    const drawDensity = async (borderWidth, display) => {
      const payload = component.createEmptyPayload();
      payload.data = [['Values'], [85], [89], [103], [110], [115], [122], [139], [145]];
      payload.config = {
        ...(payload.config || {}),
        plotMode: 'density',
        borderWidth,
        seriesLayout: { display, arrangement: 'grid', sharedY: true }
      };
      const reason = `test-hist-density-border-${display}-${borderWidth}`;
      component.loadFromPayload(payload, {
        source: reason,
        tab,
        tabId: tab.id,
        skipDraw: true
      });
      await component.draw({ reason, tabId: tab.id });
      await flushAsyncWork(20);
      return document.getElementById('histSvg');
    };

    for (const display of ['overlay', 'panels']) {
      let svg = await drawDensity(0, display);
      expect(svg.querySelectorAll('[data-series-role="density-area"]').length).toBeGreaterThan(0);
      expect(svg.querySelectorAll('[data-series-role="density-line"]').length).toBe(0);
      expect(svg.querySelectorAll('[data-series-role="hist-border"]').length).toBe(0);

      svg = await drawDensity(2.5, display);
      const lines = Array.from(svg.querySelectorAll('[data-series-role="density-line"]'));
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every(node => Number(node.getAttribute('stroke-width')) > 0)).toBe(true);

      svg = await drawDensity(0, display);
      expect(svg.querySelectorAll('[data-series-role="density-line"]').length).toBe(0);
    }
  });

  test('Histogram: density border width live projection reaches zero without clamping', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    const payload = component.createEmptyPayload();
    payload.data = [['Values'], [85], [89], [103], [110], [115], [122], [139], [145]];
    payload.config = {
      ...(payload.config || {}),
      plotMode: 'density',
      borderWidth: 2,
      distributions: { selected: ['normal'], showPdf: true },
      seriesLayout: { display: 'panels', arrangement: 'grid', sharedY: true }
    };
    component.loadFromPayload(payload, {
      source: 'test-hist-density-border-live-zero',
      tab,
      tabId: tab.id,
      skipDraw: true
    });
    await component.draw({ reason: 'test-hist-density-border-live-zero', tabId: tab.id });
    await flushAsyncWork(20);

    const svg = document.getElementById('histSvg');
    const line = svg.querySelector('[data-series-role="density-line"]');
    const curve = svg.querySelector('[data-overlay-type="pdf"]');
    expect(line).toBeTruthy();
    expect(curve).toBeTruthy();
    const curveWidth = curve.getAttribute('stroke-width');
    expect(Number(curveWidth)).toBeGreaterThan(0);
    expect(Number(line.getAttribute('stroke-width'))).toBeGreaterThan(0);
    const applied = window.Shared.visualProjection.apply(svg, {
      component: 'hist',
      channel: 'trace-border',
      tabId: tab.id,
      attributes: { strokeWidth: 0 }
    });
    expect(applied).toBe(true);
    expect(line.getAttribute('stroke-width')).toBe('0');
    expect(curve.getAttribute('stroke-width')).toBe(curveWidth);
  });

  test('Histogram: Trace border thickness changes one series unless Scope is Global', async () => {
    await activateWorkspace('hist');
    await flushAsyncWork(20);

    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    expect(component).toBeTruthy();
    expect(tab).toBeTruthy();

    const closePickers = () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    };

    for (const [plotMode, display] of [
      ['histogram', 'overlay'],
      ['density', 'panels']
    ]) {
      const payload = component.createEmptyPayload();
      payload.data = [
        ['Control', 'Treatment'],
        [38, 41],
        [42, 46],
        [50, 55],
        [62, 70],
        [72, 80]
      ];
      payload.config = {
        ...(payload.config || {}),
        plotMode,
        borderWidth: 2,
        seriesLayout: { display, arrangement: 'grid', sharedY: true }
      };
      const reason = `test-hist-border-scope-${plotMode}-${display}`;
      component.loadFromPayload(payload, {
        source: reason,
        tab,
        tabId: tab.id,
        skipDraw: true
      });
      await component.draw({ reason, tabId: tab.id });
      await flushAsyncWork(20);

      const borderRole = plotMode === 'density' ? 'density-line' : 'hist-border';
      const targetRole = plotMode === 'density' ? 'density-area' : 'hist-fill';
      const readWidth = key => Number(
        document.querySelector(`#histSvg [data-series-key="${key}"][data-series-role="${borderRole}"]`)
          ?.getAttribute('stroke-width')
      );
      const openTraceToolbar = async key => {
        const target = document.querySelector(`#histSvg [data-series-key="${key}"][data-series-role="${targetRole}"]`);
        expect(target).toBeTruthy();
        target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await flushAsyncWork(5);
        const toolbar = document.querySelector('.font-toolbar-host--visible [aria-label="Trace"]');
        expect(toolbar).toBeTruthy();
        return toolbar;
      };

      const initial0 = readWidth('col-0');
      const initial1 = readWidth('col-1');
      expect(initial0).toBeGreaterThan(0);
      expect(initial1).toBeGreaterThan(0);

      let toolbar = await openTraceToolbar('col-0');
      toolbar.querySelector('.shared-border-style-chip')
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await flushAsyncWork(5);
      const pickerInput = document.querySelector('.shared-color-picker[data-visible="1"] input[aria-label="Border thickness"]');
      expect(pickerInput).toBeTruthy();
      pickerInput.value = '5';
      pickerInput.dispatchEvent(new Event('input', { bubbles: true }));
      pickerInput.dispatchEvent(new Event('change', { bubbles: true }));
      await flushAsyncWork(20);
      closePickers();
      await flushAsyncWork(5);

      const scopedPayload = component.getPayload();
      expect(scopedPayload?.config?.seriesBorderWidths?.['col-0']).toBeCloseTo(5, 6);
      expect(Number(scopedPayload?.config?.borderWidth)).toBe(2);
      const scoped0 = readWidth('col-0');
      const scoped1 = readWidth('col-1');
      expect(scoped0).toBeGreaterThan(initial0);
      expect(scoped1).toBeCloseTo(initial1, 6);

      component.loadFromPayload(scopedPayload, {
        source: `${reason}-reload`,
        tab,
        tabId: tab.id,
        skipDraw: true
      });
      await component.draw({ reason: `${reason}-reload`, tabId: tab.id });
      await flushAsyncWork(20);
      expect(readWidth('col-0')).toBeCloseTo(scoped0, 6);
      expect(readWidth('col-1')).toBeCloseTo(scoped1, 6);

      toolbar = await openTraceToolbar('col-0');
      const scopeSelect = toolbar.querySelector('select');
      expect(scopeSelect).toBeTruthy();
      scopeSelect.value = 'global';
      scopeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await flushAsyncWork(5);
      const canonicalWidthInput = toolbar.querySelector('input[aria-label="Border thickness"]');
      expect(canonicalWidthInput).toBeTruthy();
      canonicalWidthInput.value = '3.5';
      canonicalWidthInput.dispatchEvent(new Event('input', { bubbles: true }));
      canonicalWidthInput.dispatchEvent(new Event('change', { bubbles: true }));
      await flushAsyncWork(20);

      const globalPayload = component.getPayload();
      expect(Number(globalPayload?.config?.borderWidth)).toBeCloseTo(3.5, 6);
      expect(globalPayload?.config?.seriesBorderWidths).toEqual({});
      const global0 = readWidth('col-0');
      const global1 = readWidth('col-1');
      expect(global0).toBeCloseTo(global1, 6);
      expect(global0).toBeGreaterThan(scoped1);
      closePickers();
      await flushAsyncWork(5);
    }
  });

  test('Proportion Graph: Load Example populates data', async () => {
    await activateWorkspace('pie');
    const btn = document.getElementById('pieLoadExample');
    expect(btn).toBeTruthy();
    btn.click();
    await flushAsyncWork();
    const loads = (global.__GRID_CALLS__ || []).filter(c => c.type === 'loadData' && c.containerId === 'pieHot');
    expect(loads.length).toBeGreaterThan(0);
    const expectedHeader = getExampleData('pie', 'default')[0];
    const populated = loads.find(call => JSON.stringify(call.firstRow) === JSON.stringify(expectedHeader));
    expect(populated?.firstRow).toEqual(expectedHeader);
    await flushAsyncWork();
  });

  test('Correlation Heatmap: Load Example populates data', async () => {
    await activateWorkspace('heatmap');
    const btn = document.getElementById('heatmapLoadExample');
    expect(btn).toBeTruthy();
    btn.click();
    await flushAsyncWork();
    const loads = (global.__GRID_CALLS__ || []).filter(c => c.type === 'loadData' && c.containerId === 'heatmapHot');
    expect(loads.length).toBeGreaterThan(0);
    const expectedHeader = getExampleData('heatmap', 'default')[0];
    const populated = loads.find(call => JSON.stringify(call.firstRow) === JSON.stringify(expectedHeader));
    expect(populated?.firstRow).toEqual(expectedHeader);
    let overlayCleared = false;
    for(let i = 0; i < 80; i += 1){
      await flushAsyncWork(4);
      const overlay = document.querySelector('#heatmapGraphPanel .venn-loading-overlay');
      const visible = !!overlay
        && overlay.hidden !== true
        && overlay.getAttribute('aria-hidden') !== 'true'
        && overlay.classList.contains('is-visible');
      if(!visible){
        overlayCleared = true;
        break;
      }
    }
    expect(overlayCleared).toBe(true);
  });

  test('Surface Plot: Load Example populates data', async () => {
    const restoreSvgTextGeometry = installSvgTextGeometry();
    try {
      await activateWorkspace('surface');
      const btn = document.getElementById('surfaceLoadExample');
      expect(btn).toBeTruthy();
      btn.click();
      await flushAsyncWork();
      const surface = window.Components?.surface;
      const readiness = await surface?.awaitReadyForSnapshot?.({
        reason: 'surface-example-populates-data',
        timeoutMs: 10000,
        settleFrames: 1
      });
      expect(readiness?.ok).toBe(true);
      const loads = (global.__GRID_CALLS__ || []).filter(c => c.type === 'loadData' && c.containerId === 'surfaceHot');
      expect(loads.length).toBeGreaterThan(0);
    } finally {
      restoreSvgTextGeometry();
    }
  });

  test('ROC: Load Example populates data', async () => {
    const cleanupJStat = ensureJStatStub();
    try {
      await activateWorkspace('roc');
      const btn = document.getElementById('rocLoadExample');
      expect(btn).toBeTruthy();
      btn.click();
      await flushAsyncWork();
      const loads = (global.__GRID_CALLS__ || []).filter(c => c.type === 'loadData' && c.containerId === 'rocHot');
      expect(loads.length).toBeGreaterThan(0);
      const firstRow = loads[loads.length - 1].firstRow;
      expect(firstRow).toEqual(getExampleData('roc', 'default')[0]);
      await flushAsyncWork();
    } finally {
      cleanupJStat();
    }
  });

  test('ROC stats escape series names that look like HTML', async () => {
    const cleanupJStat = ensureJStatStub();
    try {
      await activateWorkspace('roc');
      const htmlName = 'Model <em>Injected</em>';
      const roc = window.Components.roc;
      const tabId = window.Main.session.getActiveTab().id;
      const payload = roc.createEmptyPayload();
      payload.data = [
        ['Label', htmlName],
        [1, 0.92],
        [0, 0.12],
        [1, 0.88],
        [0, 0.05]
      ];
      roc.loadFromPayload(payload, { tabId, reason: 'test-roc-html-series-stats' });
      await roc.draw({ tabId, reason: 'test-roc-html-series-stats' });
      await roc.awaitReadyForSnapshot({ tabId, reason: 'test-roc-html-series-stats' });
      await flushAsyncWork(20);

      const statsResults = document.getElementById('rocStatsResults');
      expect(statsResults).toBeTruthy();
      expect(statsResults.textContent || '').toContain(htmlName);
      expect(statsResults.querySelector('em')).toBeNull();
      expect(statsResults.innerHTML).toContain('&lt;em&gt;');
    } finally {
      cleanupJStat();
    }
  });

  test('Survival: Load Example populates data', async () => {
    await activateWorkspace('survival');
    const btn = document.getElementById('survivalLoadExample');
    expect(btn).toBeTruthy();
    btn.click();
    await flushAsyncWork();
    const loads = (global.__GRID_CALLS__ || []).filter(c => c.type === 'loadData' && c.containerId === 'survivalHot');
    expect(loads.length).toBeGreaterThan(0);
    const expectedFirstRow = getExampleData('survival', 'default')[0];
    const populated = loads.find(call => JSON.stringify(call.firstRow) === JSON.stringify(expectedFirstRow));
    expect(populated?.firstRow).toEqual(expectedFirstRow);
    await flushAsyncWork();
  });

  test('Survival: Cox model handles 1200 rows promptly', async () => {
    await activateWorkspace('survival');
    const comp = window.Components?.survival;
    expect(comp).toBeTruthy();
    const state = comp?.__getState?.();
    expect(state?.hot).toBeTruthy();

    const bigDataset = [];
    const rows = 1200;
    for(let i = 0; i < rows; i += 1){
      const group = i % 2 === 0 ? 'Control' : 'Treatment';
      const cycle = Math.floor(i / 200);
      const baseTime = (i % 200) / 10 + 0.5 + cycle * 0.1;
      const event = i % 3 === 0 ? 1 : 0;
      const entry = event ? 0 : Math.max(0, baseTime - 0.25);
      bigDataset.push([group, Number(baseTime.toFixed(3)), event, Number(entry.toFixed(3))]);
    }
    state.hot.loadData(bigDataset);
    const coxToggle = document.getElementById('survivalFitCox');
    expect(coxToggle).toBeTruthy();
    coxToggle.checked = true;
    const loadedData = state.hot.getData();
    expect(Array.isArray(loadedData)).toBe(true);
    expect(loadedData.length).toBe(rows);
    expect(loadedData[0][0]).toBe('Control');
    expect(typeof loadedData[0][1]).toBe('number');
    expect(typeof loadedData[0][2]).toBe('number');
    const directSummary = window.Components.survival.__testHooks?.collectSeries?.();
    expect(directSummary?.series?.length).toBeGreaterThan(1);
    // Cox fitting is optional and user-triggered; calling draw alone does not
    // request it, so this workload test invokes the production fitter directly.
    const start = performance.now();
    const coxModel = window.Components.survival.__testHooks.fitCoxModel(directSummary, { enabled: true });
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(5000);
    expect(coxModel.available).toBe(true);
    expect(coxModel.debug?.recordCount).toBe(rows);
    expect(coxModel.debug?.eventGroupCount).toBeGreaterThan(0);
    expect(coxModel.debug?.maxRiskCount).toBeGreaterThan(0);
    const prepared = window.Components.survival.__testHooks?.prepareCoxData(directSummary);
    expect(prepared?.available).toBe(true);
    expect(Array.isArray(prepared?.eventsByTime)).toBe(true);
    expect(prepared.eventsByTime.every(evt => evt && evt.riskSet === undefined)).toBe(true);
    expect(prepared.entryOrder.length).toBe(prepared.data.length);
  });

});
