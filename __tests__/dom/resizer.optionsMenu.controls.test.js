/*
 * Shared resizer contracts.
 * These tests exercise one focused concern through a shared DOM harness.
 */

const { createResizerOptionsMenuHarness } = require('../../test-support/resizerOptionsMenuSuite');

describe('Shared resizer options menu controls', () => {
  const harness = createResizerOptionsMenuHarness();

  beforeEach(harness.setup);

  test('passive layout restoration projects both unzoomed fields without scheduling a redraw', () => {
    const box = harness.createSvgBox();
    const onResize = jest.fn();
    window.Shared.attachResizableBox(box, {
      componentName: 'hist', tabId: 'tab-a', defaultWidth: 420, defaultHeight: 320,
      minWidth: 120, minHeight: 90, onResize
    });
    const api = box.__sharedResizableBoxApi;
    api.setZoomLevel(0.75, { mode: 'fit' });
    expect(api.getZoomLevel()).toBe(0.75);
    onResize.mockClear();
    const width = box.querySelector('.resizer-size-width');
    const height = box.querySelector('.resizer-size-height');
    api.applySize({ axis: 'both', width: 372, height: 300, forceExact: true, suppressOnResize: true });
    expect(box.dataset.graphWidthPx).toBe('372');
    expect(box.dataset.graphHeightPx).toBe('300');
    expect([width.value, height.value]).toEqual(['372', '300']);
    expect(onResize).not.toHaveBeenCalled();
    api.destroy();
  });

  test('creates controls directly in the header without staging a tray inside the graph', () => {
    const box = harness.createSvgBox();
    const frame = document.createElement('div');
    frame.className = 'graph-frame';
    const header = document.createElement('div');
    header.className = 'graph-controls-header';
    box.before(frame);
    frame.append(header, box);
    const appendToGraph = jest.spyOn(box, 'appendChild');

    window.Shared.attachResizableBox(box, { defaultWidth: 420, defaultHeight: 320, controlsHost: header });

    expect(header.querySelectorAll(':scope > .resizer-control-tray')).toHaveLength(1);
    expect(box.querySelector('.resizer-control-tray')).toBeNull();
    expect(appendToGraph.mock.calls.some(([node]) => node.classList?.contains('resizer-control-tray'))).toBe(false);
    box.__sharedResizableBoxApi.destroy();
  });

  test('explicit zoom and manual resizing replace fit intent in the owning session', async () => {
    const tab = { id: 'tab-a', type: 'scatter' };
    const record = { runtime: {} };
    window.Shared.workspaceTabs = {
      resolveTab: () => tab,
      ensureSessionRecord: () => record
    };
    const commitTabLayout = jest.fn((owner, layout) => {
      expect(owner).toBe(tab);
      owner.layoutState = layout;
      return true;
    });
    window.Main = {
      session: { workspaceState: { activeTabId: tab.id, tabs: [tab] }, getActiveTab: () => tab, commitTabLayout },
      domControls: {},
      components: { registry: { scatter: { applyLayoutState: layout => {
        window.Shared.resizer.restoreGraphViewState(tab, layout);
        return true;
      } } } }
    };
    window.Shared.componentLifecycle = { beginRestoreTransaction: () => () => {} };
    window.Shared.componentLayout = {
      captureStateFor: () => ({ svgBox: {}, graphView: { ...record.runtime.graphView } }),
      withTabLayoutOverrides: layout => layout
    };
    window.Shared.chartStyle = { getDefaultGraphViewScale: () => 0.95 };
    jest.resetModules();
    require('../../js/shared/undo.js');
    require('../../js/shared/resizer.js');
    const box = harness.createSvgBox();
    box.dataset.workspaceTabId = tab.id;
    window.Shared.attachResizableBox(box, {
      tabId: tab.id, componentName: tab.type, defaultWidth: 420, defaultHeight: 320
    });
    const api = box.__sharedResizableBoxApi;
    expect(api.getViewState()).toEqual({ version: 1, mode: 'fit' });
    api.setZoomLevel(1.25, { reason: 'publication-style-zoom' });
    expect(record.runtime.graphView).toEqual({ version: 1, mode: 'manual', zoomLevel: 1.25 });
    record.runtime.graphView = { version: 1, mode: 'fit' };
    expect(api.beginUserResize('x')).toBe(true);
    expect(record.runtime.graphView).toEqual({ version: 1, mode: 'manual', zoomLevel: 1.25 });
    api.finishUserResize();
    expect(commitTabLayout).toHaveBeenCalledTimes(1);
    expect(tab.layoutState.graphView).toEqual({ version: 1, mode: 'manual', zoomLevel: 1.25 });
    expect(await window.Shared.undoManager.undo({ tabId: tab.id })).toBe(true);
    expect(record.runtime.graphView).toEqual({ version: 1, mode: 'fit' });
    expect(tab.layoutState.graphView).toEqual({ version: 1, mode: 'fit' });
    expect(await window.Shared.undoManager.redo({ tabId: tab.id })).toBe(true);
    expect(record.runtime.graphView).toEqual({ version: 1, mode: 'manual', zoomLevel: 1.25 });
    expect(tab.layoutState.graphView).toEqual(record.runtime.graphView);
    api.destroy();
    delete window.Main;
  });

  test('Fit displays a large imported figure at a normal footprint without changing its dimensions', () => {
    const tab = { id: 'tab-native', type: 'box' };
    const record = { runtime: {} };
    window.Shared.workspaceTabs = { resolveTab: () => tab, ensureSessionRecord: () => record };
    window.Main = { session: { workspaceState: { activeTabId: tab.id } } };
    window.Shared.chartStyle = {
      getDefaultGraphViewScale: () => 1,
      getDefaultGraphSize: () => ({ width: 300, height: 300 })
    };
    jest.resetModules();
    require('../../js/shared/resizer.js');
    const box = harness.createSvgBox();
    box.dataset.workspaceTabId = tab.id;
    box.dataset.graphWidthPx = '1500';
    box.dataset.graphHeightPx = '600';
    window.Shared.attachResizableBox(box, {
      tabId: tab.id, componentName: tab.type, defaultWidth: 300, defaultHeight: 300
    });
    const api = box.__sharedResizableBoxApi;
    const baseWidth = Number(box.dataset.graphWidthPx);
    expect(api.getFitZoomLevel()).toBeCloseTo(0.2);
    api.setViewMode('fit', { markUserModified: false });
    expect(api.getViewState()).toEqual({ version: 1, mode: 'fit' });
    expect(api.getZoomLevel()).toBeCloseTo(0.2);
    expect(Number(box.dataset.graphWidthPx)).toBe(baseWidth);
    api.setZoomLevel(0.3, { reason: 'input' });
    expect(api.getZoomLevel()).toBeCloseTo(0.3);
    expect(api.getViewState()).toEqual({ version: 1, mode: 'manual', zoomLevel: 0.3 });
    expect(Number(box.dataset.graphWidthPx)).toBe(baseWidth);
    api.destroy();
    delete window.Main;
  });

  test('keeps zoom visible and moves standard graph options into a cog menu', () => {
    const box = harness.createSvgBox();

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      onResize: jest.fn()
    });

    const tray = box.querySelector('.resizer-control-tray');
    const options = tray?.querySelector(':scope > .resizer-options-control');
    const zoom = tray?.querySelector(':scope > .resizer-zoom-control');
    const menu = options?.querySelector('.resizer-options-menu');

    expect(options).toBeTruthy();
    expect(zoom).toBeTruthy();
    expect(tray.firstElementChild).toBe(options);
    expect(zoom.previousElementSibling).toBe(options);
    expect(options?.querySelector('svg.resizer-options-icon path')).toBeTruthy();
    expect(menu?.querySelector('.resizer-aspect-control')).toBeTruthy();
    expect(menu?.querySelector('.resizer-fontresize-control')).toBeTruthy();
    expect(tray.querySelector(':scope > .resizer-aspect-control')).toBeNull();
    expect(tray.querySelector(':scope > .resizer-fontresize-control')).toBeNull();
  });

  test.each([false, true])('adds tab-scoped title controls with separate header: %s', separateHeader => {
    const setRoleVisibility = jest.fn(() => true);
    const recordStateChange = jest.fn();
    window.Shared.fontControls = {
      areRolesVisible: jest.fn(() => true),
      setRoleVisibility
    };
    window.Shared.styleUndo = { recordStateChange };
    const box = harness.createSvgBox();
    box.dataset.workspaceTabId = 'tab-a';
    let controlsHost = box;
    if(separateHeader){
      const frame = document.createElement('div');
      frame.className = 'graph-frame';
      controlsHost = document.createElement('div');
      controlsHost.className = 'graph-controls-header';
      box.before(frame);
      frame.append(controlsHost, box);
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const xTitle = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    xTitle.dataset.fontRole = 'xTitle';
    svg.appendChild(xTitle);
    box.appendChild(svg);

    window.Shared.attachResizableBox(box, {
      componentName: 'scatter',
      tabId: 'tab-a',
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90
    });

    const graphInput = controlsHost.querySelector('.resizer-graph-title-checkbox');
    const axesInput = controlsHost.querySelector('.resizer-axes-title-checkbox');
    expect(graphInput).toBeTruthy();
    expect(axesInput).toBeTruthy();
    expect(graphInput.checked).toBe(true);
    expect(axesInput.checked).toBe(true);
    expect(axesInput.closest('label').hidden).toBe(false);

    graphInput.checked = false;
    graphInput.dispatchEvent(new Event('change', { bubbles: true }));
    expect(setRoleVisibility).toHaveBeenCalledWith(
      'scatter',
      'graphTitle',
      false,
      expect.objectContaining({
        tabId: 'tab-a',
        recordUndo: true,
        undoLabel: 'title-visibility:graph'
      })
    );
    expect(recordStateChange).not.toHaveBeenCalled();
  });

  test('normalizes graph option order when the legend is registered before shared controls', () => {
    window.Shared.fontControls = {
      areRolesVisible: jest.fn(() => true),
      setRoleVisibility: jest.fn(() => true)
    };
    const box = harness.createSvgBox();
    const legend = document.createElement('label');
    legend.className = 'config-panel__checkbox config-panel__checkbox--inline';
    legend.innerHTML = '<input type="checkbox" checked><span>Show legend</span>';

    window.Shared.resizer.ensureLegendControlPlacement({
      svgBox: box,
      control: legend,
      debugLabel: 'early-legend'
    });
    window.Shared.attachResizableBox(box, {
      componentName: 'scatter',
      tabId: 'tab-a',
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90
    });

    const axes = document.createElement('details');
    axes.className = 'resizer-axeslength-control';
    const summary = document.createElement('summary');
    summary.textContent = 'Axes length';
    axes.appendChild(summary);
    window.Shared.resizer.ensureGraphOptionsMenu({
      svgBox: box,
      controls: [axes],
      debugLabel: 'axes-length'
    });

    const menu = box.querySelector('.resizer-options-menu');
    const labels = Array.from(menu.children).map(control => (
      control.matches('.resizer-size-control-group')
        ? control.getAttribute('aria-label')
        : control.matches('.resizer-axeslength-control')
          ? control.querySelector('summary')?.textContent
          : control.querySelector('span')?.textContent
    ));
    expect(labels).toEqual([
      'Graph size controls',
      'Lock ratio',
      'Proportional font resize',
      'Show graph title',
      'Show axes titles',
      'Show X axis title',
      'Show Y axis title',
      'Show Z axis title',
      'Show legend',
      'Axes length'
    ]);
    expect(menu.querySelector('.resizer-size-width')?.getAttribute('aria-label')).toBe('Graph width in pixels');
    expect(menu.querySelector('.resizer-size-height')?.getAttribute('aria-label')).toBe('Graph height in pixels');
    for (const field of menu.querySelectorAll('.resizer-size-control-group input')) {
      expect(field.getAttribute('data-undo-ignore')).toBe('1');
      expect(field.getAttribute('data-session-ignore-dirty')).toBe('1');
    }
  });

  test('tracks axis-title applicability from the active rendered graph', async () => {
    window.Shared.fontControls = {
      areRolesVisible: jest.fn(() => true),
      setRoleVisibility: jest.fn(() => true)
    };
    const box = harness.createSvgBox();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    box.appendChild(svg);

    window.Shared.attachResizableBox(box, {
      componentName: 'pie',
      tabId: 'tab-a',
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90
    });

    const axesControl = box.querySelector('.resizer-axes-title-control');
    expect(axesControl.hidden).toBe(true);

    const yTitle = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    yTitle.dataset.fontRole = 'yTitle';
    svg.appendChild(yTitle);
    await Promise.resolve();

    expect(axesControl.hidden).toBe(false);

    yTitle.remove();
    await Promise.resolve();

    expect(axesControl.hidden).toBe(true);
  });

  test('places component graph options in the shared menu', async () => {
    const box = harness.createSvgBox();

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      onResize: jest.fn()
    });

    const legend = document.createElement('label');
    legend.className = 'config-panel__checkbox config-panel__checkbox--inline';
    legend.innerHTML = '<input type="checkbox" checked><span>Show legend</span>';

    window.Shared.resizer.ensureLegendControlPlacement({
      svgBox: box,
      control: legend,
      debugLabel: 'test-legend'
    });

    const tray = box.querySelector('.resizer-control-tray');
    const axes = document.createElement('details');
    axes.className = 'resizer-axeslength-control';
    const summary = document.createElement('summary');
    summary.className = 'resizer-axeslength-summary';
    summary.textContent = 'Axes length';
    axes.appendChild(summary);
    tray.appendChild(axes);
    await Promise.resolve();

    const menu = box.querySelector('.resizer-options-menu');
    expect(menu?.querySelector('.resizer-legend-control')).toBe(legend);
    expect(menu?.querySelector('.resizer-axeslength-control')).toBe(axes);
    expect(axes.hasAttribute('open')).toBe(false);
    expect(tray.querySelector(':scope > .resizer-legend-control')).toBeNull();
    expect(tray.querySelector(':scope > .resizer-axeslength-control')).toBeNull();
  });

  test('reopens axes length options whenever the cog menu opens', async () => {
    const box = harness.createSvgBox();

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      onResize: jest.fn()
    });

    const tray = box.querySelector('.resizer-control-tray');
    const axes = document.createElement('details');
    axes.className = 'resizer-axeslength-control';
    const summary = document.createElement('summary');
    summary.className = 'resizer-axeslength-summary';
    summary.textContent = 'Axes length';
    axes.appendChild(summary);
    tray.appendChild(axes);
    await Promise.resolve();

    const options = box.querySelector('.resizer-options-control');
    expect(axes.hasAttribute('open')).toBe(false);
    axes.removeAttribute('open');
    options.setAttribute('open', '');
    options.dispatchEvent(new Event('toggle'));

    expect(axes.hasAttribute('open')).toBe(true);
  });

  test('closes the cog menu when clicking outside it', () => {
    const box = harness.createSvgBox();

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      onResize: jest.fn()
    });

    const options = box.querySelector('.resizer-options-control');
    const menu = box.querySelector('.resizer-options-menu');
    const outside = document.createElement('button');
    document.body.appendChild(outside);

    options.setAttribute('open', '');
    menu.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(options.hasAttribute('open')).toBe(true);

    outside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(options.hasAttribute('open')).toBe(false);
  });
});

