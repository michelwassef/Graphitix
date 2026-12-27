describe('componentLayout zoom behavior contract', () => {
  const setVisible = (el) => {
    if(!el){ return; }
    Object.defineProperty(el, 'offsetParent', {
      configurable: true,
      get(){ return document.body; }
    });
    el.getClientRects = () => [{ width: 1, height: 1 }];
  };

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="linePage" class="workspace-page">
        <div class="wrap">
          <div id="lineTablePanel" class="panel"></div>
          <div id="linePanelResizer" class="panel-resizer"></div>
          <div id="lineGraphPanel" class="panel">
            <div class="diagram-area">
              <div id="lineSvgBox" class="svgbox">
                <div id="linePlot"></div>
              </div>
              <div id="lineConfigPanel" class="config-options"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    window.Shared = {
      chartStyle: {
        DEFAULT_WIDTH: 640,
        DEFAULT_HEIGHT: 640,
        RESIZE_MIN_SCALE: 0.3,
        RESIZE_MAX_SCALE: 3,
        DEFAULT_ASPECT_RATIO: 1,
        DEFAULT_ASPECT_LOCKED: true,
        getDefaultGraphViewScale: () => 0.95,
        isProportionalFontResizeEnabled: () => false,
        registerProportionalFontResizeControl: () => {}
      },
      graphSizing: {
        ensureCssVariables: () => {},
        getSizing: () => ({
          width: 400,
          height: 400,
          minWidth: 120,
          minHeight: 120,
          maxWidth: 1200,
          maxHeight: 1200,
          aspectRatio: 1,
          aspectLocked: false
        })
      },
      axisControls: {
        refreshActivePanel: jest.fn()
      },
      isDebugEnabled: () => false
    };

    const tablePanel = document.getElementById('lineTablePanel');
    const graphPanel = document.getElementById('lineGraphPanel');
    const configPanel = document.getElementById('lineConfigPanel');
    const svgBox = document.getElementById('lineSvgBox');
    [tablePanel, graphPanel, configPanel, svgBox].forEach(setVisible);

    tablePanel.getBoundingClientRect = () => ({ width: 360, height: 640 });
    graphPanel.getBoundingClientRect = () => ({ width: 980, height: 640 });
    configPanel.getBoundingClientRect = () => ({ width: 260, height: 640 });
    svgBox.getBoundingClientRect = () => ({
      width: Number.parseFloat(svgBox.style.width) || 400,
      height: Number.parseFloat(svgBox.style.height) || 400
    });

    require('../../js/shared/resizer.js');
    require('../../js/shared/componentLayout.js');
  });

  test('layout restoration cannot erase or overwrite the mounted renderer envelope', () => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel', graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel', panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox', resizeTarget: '#lineSvgBox'
      }
    });
    const box = layout.elements.svgBox;
    box.dataset.graphContentEnvelope = 'true';
    box.dataset.graphPresentationWidth = '500';
    box.dataset.cartesianLayoutGeneration = '7';
    box.dataset.boxRenderFrameWidthPx = '500';
    box.dataset.boxRenderFrameHeightPx = '400';
    box.dataset.boxRenderFrameAspectRatio = '1.25';
    box.dataset.boxRenderFrameAspectLocked = 'true';
    const state = layout.captureState();
    for (const key of ['WidthPx', 'HeightPx', 'AspectRatio', 'AspectLocked']) {
      expect(state.svgBox.dataset[`boxRenderFrame${key}`]).toBeUndefined();
    }
    expect(state.svgBox.dataset.graphContentEnvelope).toBeUndefined();
    expect(state.svgBox.dataset.graphPresentationWidth).toBeUndefined();
    expect(state.svgBox.dataset.cartesianLayoutGeneration).toBeUndefined();
    layout.applyState(state, { resetStyles: true, resetDataset: true, skipSchedule: true });
    expect(box.dataset.graphContentEnvelope).toBe('true');
    expect(box.dataset.graphPresentationWidth).toBe('500');
    expect(box.dataset.cartesianLayoutGeneration).toBe('7');
    state.svgBox.dataset.graphContentEnvelope = 'false';
    state.svgBox.dataset.graphPresentationWidth = '100';
    state.svgBox.dataset.cartesianLayoutGeneration = '2';
    state.svgBox.dataset.boxRenderFrameWidthPx = '100';
    layout.applyState(state, { resetStyles: true, resetDataset: true, skipSchedule: true });
    expect(box.dataset.boxRenderFrameWidthPx).toBe('500');
    expect(box.dataset.graphContentEnvelope).toBe('true');
    expect(box.dataset.graphPresentationWidth).toBe('500');
    expect(box.dataset.cartesianLayoutGeneration).toBe('7');
    layout.destroy();
  });

  test('revealing a hidden Graph panel schedules one owner redraw', () => {
    const previousMain = window.Main;
    const previousWorkspaceTabs = window.Shared.workspaceTabs;
    const previousLifecycle = window.Shared.componentLifecycle;
    const lifecycleEvents = [];
    const visibility = { graph: true, statistics: true };
    const tab = { id: 'reveal-tab', type: 'line', payload: {}, layoutState: {} };
    const scheduleDraw = jest.fn();
    window.Shared.componentLifecycle = {
      getLifecycleEventCursor: () => lifecycleEvents.length,
      emitLifecycleEvent: event => {
        lifecycleEvents.push(event);
        return event;
      },
      getLifecycleEvents: cursor => lifecycleEvents.slice(cursor)
    };
    window.Main = {
      session: {
        getActiveTab: () => tab,
        readPanelVisibility: () => ({ ...visibility })
      }
    };
    window.Shared.workspaceTabs = {
      getMountedRoot: () => null,
      resolveTab: id => (id === tab.id ? tab : null)
    };
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      tabId: tab.id,
      scheduleDraw,
      selectors: {
        tablePanel: '#lineTablePanel', graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel', panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox', resizeTarget: '#lineSvgBox'
      }
    });
    try {
      const graphPanel = document.getElementById('lineGraphPanel');
      const cursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
      scheduleDraw.mockClear();
      visibility.graph = false;
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(true);
      expect(scheduleDraw).not.toHaveBeenCalled();
      visibility.graph = true;
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(false);
      expect(scheduleDraw).toHaveBeenCalledTimes(1);
      expect(scheduleDraw).toHaveBeenCalledWith(expect.objectContaining({
        tabId: tab.id,
        reason: 'graph-panel-revealed',
        source: 'panel-visibility'
      }));
      const revealEvents = window.Shared.componentLifecycle.getLifecycleEvents(cursor)
        .filter(event => event.action === 'draw-request' && event.reason === 'graph-panel-revealed');
      expect(revealEvents).toHaveLength(1);
      expect(revealEvents[0]).toMatchObject({ componentKey: 'line', tabId: tab.id });
    } finally {
      layout.destroy();
      window.Main = previousMain;
      window.Shared.workspaceTabs = previousWorkspaceTabs;
      window.Shared.componentLifecycle = previousLifecycle;
    }
  });

  test('rendered theme marker never becomes a layout authority', () => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel', graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel', panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox', resizeTarget: '#lineSvgBox'
      }
    });
    const box = layout.elements.svgBox;
    box.dataset.colorScheme = 'normal-dark';
    const state = layout.captureState();
    expect(state.svgBox.dataset.colorScheme).toBeUndefined();
    layout.applyState(state, { resetStyles: true, resetDataset: true, skipSchedule: true });
    expect(box.dataset.colorScheme).toBe('normal-dark');
    state.svgBox.dataset.colorScheme = 'grayscale';
    layout.applyState(state, { resetStyles: true, resetDataset: true, skipSchedule: true });
    expect(box.dataset.colorScheme).toBe('normal-dark');
    expect(layout.captureState().svgBox.dataset.colorScheme).toBeUndefined();
    layout.destroy();
  });

  test('layout capture preserves resizer authority when a checkbox projection disagrees', () => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      }
    });
    layout.elements.svgBox.__sharedResizableBoxApi.setAspectLocked(false, { preserveGeometry: true });
    layout.elements.controlsHost.querySelector('.resizer-aspect-checkbox').checked = true;

    expect(layout.captureState().svgBox.dataset.resizerAspectLocked).toBe('false');
    expect(layout.elements.svgBox.__sharedResizableBoxApi.getState().aspectLocked).toBe(false);
  });

  test('canonical drawable dimensions survive fractional viewing zoom and border rounding', () => {
    const box = document.getElementById('lineSvgBox');
    box.dataset.graphWidthPx = '360';
    box.dataset.graphHeightPx = '360';
    box.style.setProperty('--graph-frame-border-width', '1px');
    box.style.setProperty('--graph-frame-padding-inline', '14px');
    box.style.padding = '0px 10.22px 10.22px';
    box.style.border = '0.73px solid transparent';
    box.style.setProperty('--graph-frame-padding-bottom', '14px');
    box.dataset.resizerZoomLevel = '0.73';
    box.style.width = '263px';
    box.style.height = '263px';
    const frame = window.Shared.componentLayout.resolveDrawableFrame({ svgBox: box });
    expect(frame.width).toBe(330);
    expect(frame.height).toBe(344);
    box.dataset.resizerZoomLevel = '1';
    box.style.width = '360px';
    box.style.height = '360px';
    box.style.padding = '0px 14px 14px';
    box.style.border = '1px solid transparent';
    const actual = window.Shared.componentLayout.resolveDrawableFrame({ svgBox: box });
    expect(actual.width).toBe(frame.width);
    expect(actual.height).toBe(frame.height);
  });

  test.each([false, true])('fractional canonical figure survives sizing, viewing zoom and layout restoration (locked=%s)', locked => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: { tablePanel: '#lineTablePanel', graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel', panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox', resizeTarget: '#lineSvgBox' }
    });
    const box = layout.elements.svgBox;
    const api = box.__sharedResizableBoxApi;
    api.setAspectLocked(locked, { preserveGeometry: true });
    api.applySize({ width: 300.16, height: 280.84, forceExact: true, suppressOnResize: true });
    const assertBase = () => expect(box.dataset).toMatchObject({ graphWidthPx: '300.16', graphHeightPx: '280.84',
      svgWidth: '300.16', svgHeight: '280.84', resizerBaseWidth: '300.16', resizerBaseHeight: '280.84' });
    assertBase();
    window.Shared.applyResizableBoxZoom(box, { level: 1.25, reason: 'zoom-test' });
    assertBase();
    expect(box.style.width).toBe('375.2px');
    expect(box.style.height).toBe('351.05px');
    const saved = layout.captureState();
    expect(saved.svgBox.dataset).toMatchObject({ graphWidthPx: '300.16', graphHeightPx: '280.84',
      resizerBaseWidth: '300.16', resizerBaseHeight: '280.84' });
    api.applySize({ width: 420, height: 390, forceExact: true, suppressOnResize: true });
    layout.applyState(saved, { resetStyles: true, resetDataset: true, skipSchedule: true });
    assertBase();
    expect(box.style.width).toBe('375.2px');
    expect(box.style.height).toBe('351.05px');
    expect(layout.captureState().svgBox).toEqual(saved.svgBox);
    layout.destroy();
  });

  test('Cartesian panel synchronization preserves the admitted frame despite CSS zoom quantization', () => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: { tablePanel: '#lineTablePanel', graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel', panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox', resizeTarget: '#lineSvgBox' },
      resizableBoxOptions: { cartesianLayoutTransactionEnabled: true }
    });
    const box = layout.elements.svgBox;
    box.__sharedResizableBoxApi.applySize({ width: 398.8375, height: 334, forceExact: true, suppressOnResize: true });
    window.Shared.applyResizableBoxZoom(box, { level: 1.25, reason: 'zoom-test' });
    // Chromium serializes 498.546875px to 498.547px.
    box.style.width = '498.547px';
    box.dataset.resizerWidth = box.style.width;
    layout.syncPanels({ source: 'resize', phase: 'end', skipSchedule: true });
    const expected = { graphWidthPx: '398.8375', svgWidth: '398.8375', resizerBaseWidth: '398.8375',
      graphHeightPx: '334', svgHeight: '334', resizerBaseHeight: '334' };
    expect(box.dataset).toMatchObject(expected);
    expect(layout.captureState().svgBox.dataset).toMatchObject(expected);
    layout.destroy();
  });

  test('saved sizing bounds retain figures smaller than the current new-figure minimum', () => {
    const box = document.getElementById('lineSvgBox');
    window.Shared.attachResizableBox(box, { defaultWidth: 360, defaultHeight: 360, minWidth: 108, minHeight: 108 });
    const api = box.__sharedResizableBoxApi;
    api.restoreSizingState({ defaultWidth: 256, defaultHeight: 256, minWidth: 77, minHeight: 77 });
    api.applySize({ width: 90, height: 90, forceExact: true, suppressOnResize: true });
    expect(box.dataset.graphWidthPx).toBe('90');
    expect(box.dataset.graphHeightPx).toBe('90');
    expect(api.getState().minWidth).toBe(77);
    api.destroy();
  });

  test('zoom resize phase is layout-only (no scheduleDraw / no user onResize callback)', () => {
    const syncPanelSpy = jest.fn((table, graph, config, scheduleDraw, options) => {
      if(options?.svgBox?.style && options.preserveSvgBoxPresentation !== true){
        options.svgBox.style.width = '400px';
      }
      if(typeof scheduleDraw === 'function'){
        scheduleDraw();
      }
      return { table, graph, config };
    });
    window.Shared.syncPanelWidths = syncPanelSpy;

    const scheduleDraw = jest.fn();
    const userResize = jest.fn();

    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      },
      scheduleDraw,
      resizableBoxOptions: {
        onResize: userResize
      }
    });

    const svgBox = layout.elements.svgBox;
    scheduleDraw.mockClear();
    userResize.mockClear();
    syncPanelSpy.mockClear();
    window.Shared.applyResizableBoxZoom(svgBox, { level: 1.4, reason: 'zoom-test' });

    const zoomContent = svgBox.querySelector('.resizer-zoom-content');
    expect(zoomContent).toBeTruthy();
    expect(zoomContent.style.getPropertyValue('--resizer-content-zoom')).toBe('1.4');
    expect(svgBox.style.width).toBe('560px');
    expect(scheduleDraw).not.toHaveBeenCalled();
    expect(userResize).not.toHaveBeenCalled();

    expect(syncPanelSpy).toHaveBeenCalled();
    const lastSyncCall = syncPanelSpy.mock.calls[syncPanelSpy.mock.calls.length - 1];
    expect(lastSyncCall[4]?.skipSchedule).toBe(true);
  });

  test('unchanged geometry still projects changed viewing intent', () => {
    let view = { version: 1, mode: 'manual', zoomLevel: 1 };
    window.Shared.resizer.getGraphViewState = () => view;
    window.Shared.resizer.restoreGraphViewState = (_tabId, state) => {
      view = { ...state.graphView };
      return view;
    };
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel', graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel', panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox', resizeTarget: '#lineSvgBox'
      }
    });
    const state = layout.captureState();
    state.graphView = { ...view };
    layout.applyState(state, { skipSchedule: true });
    const fitted = layout.captureState();
    fitted.graphView = { version: 1, mode: 'fit' };
    expect(layout.applyState(fitted, { skipIfUnchanged: true, skipSchedule: true })).toBe(true);
    expect(view).toEqual(fitted.graphView);
    expect(document.querySelector('[aria-label="Fit graph to window"]').getAttribute('aria-pressed')).toBe('true');
    expect(layout.applyState(layout.captureState(), { skipIfUnchanged: true, skipSchedule: true })).toBe(false);
  });

  test('component resize callback is the sole draw-request owner', () => {
    const syncPanelSpy = jest.fn((table, graph, config, scheduleDraw, options) => {
      if(typeof scheduleDraw === 'function'){
        scheduleDraw();
      }
      return { table, graph, config, options };
    });
    window.Shared.syncPanelWidths = syncPanelSpy;

    const scheduleDraw = jest.fn();
    const userResize = jest.fn();

    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      },
      scheduleDraw,
      resizableBoxOptions: {
        onResize: userResize
      }
    });

    const svgBox = layout.elements.svgBox;
    scheduleDraw.mockClear();
    userResize.mockClear();
    syncPanelSpy.mockClear();

    window.Shared.applyResizableBoxSize(svgBox, {
      width: 520,
      height: 460,
      reason: 'programmatic-test'
    });

    expect(scheduleDraw).not.toHaveBeenCalled();
    expect(userResize).toHaveBeenCalledWith('programmatic', expect.any(Object));

    expect(syncPanelSpy).toHaveBeenCalled();
    const lastSyncCall = syncPanelSpy.mock.calls[syncPanelSpy.mock.calls.length - 1];
    expect(lastSyncCall[4]?.skipSchedule).toBe(true);
  });

  test('component-owned resize callback respects lifecycle draw suppression', () => {
    const syncPanelSpy = jest.fn((table, graph, config, scheduleDraw, options) => ({
      table,
      graph,
      config,
      options
    }));
    window.Shared.syncPanelWidths = syncPanelSpy;
    const shouldSuppressDraw = jest.fn(() => true);
    window.Shared.componentLifecycle = { shouldSuppressDraw };

    const scheduleDraw = jest.fn();
    const userResize = jest.fn();
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      tabId: 'line-passive-tab',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      },
      scheduleDraw,
      resizableBoxOptions: {
        onResize: userResize
      }
    });

    scheduleDraw.mockClear();
    userResize.mockClear();
    shouldSuppressDraw.mockClear();
    window.Shared.applyResizableBoxSize(layout.elements.svgBox, {
      width: 520,
      height: 460,
      reason: 'passive-activation-layout-sync'
    });

    expect(scheduleDraw).not.toHaveBeenCalled();
    expect(userResize).not.toHaveBeenCalled();
    expect(shouldSuppressDraw).toHaveBeenCalledWith('line', expect.objectContaining({
      component: 'line',
      componentKey: 'line',
      tabId: 'line-passive-tab',
      source: 'resize',
      phase: 'programmatic',
      userInitiated: false
    }));
  });

  test('layout registry is scoped by component type and tab id', () => {
    document.body.innerHTML = `
      <div id="tabA" data-workspace-tab-id="scatter-a">
        <div id="scatterTablePanel" class="panel"></div>
        <div id="scatterGraphPanel" class="panel">
          <div id="scatterSvgBox" class="svgbox" data-resizer-aspect-locked="false"><div></div></div>
          <div id="scatterConfigPanel" class="config-options"></div>
        </div>
      </div>
      <div id="tabB" data-workspace-tab-id="scatter-b">
        <div id="scatterTablePanelB" class="panel"></div>
        <div id="scatterGraphPanelB" class="panel">
          <div id="scatterSvgBoxB" class="svgbox" data-resizer-aspect-locked="true"><div></div></div>
          <div id="scatterConfigPanelB" class="config-options"></div>
        </div>
      </div>
    `;
    const tabA = document.getElementById('tabA');
    const tabB = document.getElementById('tabB');
    [tabA, tabB].forEach(root => {
      root.querySelectorAll('.panel,.svgbox').forEach(setVisible);
    });
    const svgA = document.getElementById('scatterSvgBox');
    const svgB = document.getElementById('scatterSvgBoxB');
    svgA.dataset.resizerLockedGeometryRatio = '1.25';
    svgA.dataset.resizerLockedGeometryInsetX = '80';
    svgA.dataset.resizerLockedGeometryInsetY = '60';
    svgB.dataset.resizerLockedGeometryRatio = '0.75';
    svgB.dataset.resizerLockedGeometryInsetX = '110';
    svgB.dataset.resizerLockedGeometryInsetY = '45';
    svgA.getBoundingClientRect = () => ({ width: 400, height: 300 });
    svgB.getBoundingClientRect = () => ({ width: 500, height: 250 });
    window.Shared.syncPanelWidths = jest.fn();

    window.Shared.componentLayout.createStandardPanels({
      componentName: 'scatter',
      tabId: 'scatter-a',
      selectors: {
        tablePanel: '#tabA #scatterTablePanel',
        graphPanel: '#tabA #scatterGraphPanel',
        configPanel: '#tabA #scatterConfigPanel',
        svgBox: '#tabA #scatterSvgBox',
        resizeTarget: '#tabA #scatterSvgBox'
      }
    });
    window.Shared.componentLayout.createStandardPanels({
      componentName: 'scatter',
      tabId: 'scatter-b',
      selectors: {
        tablePanel: '#tabB #scatterTablePanelB',
        graphPanel: '#tabB #scatterGraphPanelB',
        configPanel: '#tabB #scatterConfigPanelB',
        svgBox: '#tabB #scatterSvgBoxB',
        resizeTarget: '#tabB #scatterSvgBoxB'
      }
    });

    const stateA = window.Shared.componentLayout.captureStateFor('scatter', { tabId: 'scatter-a' });
    const stateB = window.Shared.componentLayout.captureStateFor('scatter', { tabId: 'scatter-b' });

    expect(stateA?.svgBox?.dataset?.resizerAspectLocked).toBe('false');
    expect(stateB?.svgBox?.dataset?.resizerAspectLocked).toBe('true');
    expect(stateA?.svgBox?.dataset?.resizerLockedGeometryRatio).toBe('1.25');
    expect(stateB?.svgBox?.dataset?.resizerLockedGeometryRatio).toBe('0.75');
    expect(stateA?.svgBox?.dataset?.resizerLockedGeometryInsetX).toBe('80');
    expect(stateB?.svgBox?.dataset?.resizerLockedGeometryInsetY).toBe('45');
  });

  test('restored workspace split overrides stale manual panel-width markers', () => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      },
      panelSyncOptions: { lockGraphPanelWidth: false }
    });
    const tablePanel = layout.elements.tablePanel;
    const graphPanel = layout.elements.graphPanel;

    layout.applyState({
      component: 'line',
      workspace: { tableFraction: 0.52 },
      tablePanel: { dataset: { panelManualWidth: 'true', panelDefaultWidth: '360' } },
      graphPanel: { dataset: { panelManualWidth: 'true', panelDefaultWidth: '980' } }
    }, { skipSchedule: true });

    expect(tablePanel.style.flex).toBe('0.52 1 0px');
    expect(graphPanel.style.flex).toBe('0.48 1 0px');
    expect(tablePanel.dataset.panelManualWidth).toBeUndefined();
    expect(graphPanel.dataset.panelManualWidth).toBeUndefined();
  });

  test.each([
    [0, 'table'],
    [1, 'graph']
  ])('workspace split endpoint %s restores the collapsed %s panel', (fraction, collapsedPanel) => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      }
    });

    layout.applyState({ component: 'line', workspace: { tableFraction: fraction } }, { skipSchedule: true });

    const { tablePanel, graphPanel } = layout.elements;
    const collapsed = collapsedPanel === 'table' ? tablePanel : graphPanel;
    expect(layout.captureState().workspace.tableFraction).toBe(fraction);
    expect(collapsed.inert).toBe(true);
    expect(collapsed.hasAttribute('inert')).toBe(true);
    expect(collapsed.getAttribute('aria-hidden')).toBe('true');
    expect(collapsed.style.visibility).toBe('hidden');
    expect(tablePanel.style.minWidth).toBe('0px');
    expect(graphPanel.style.minWidth).toBe('0px');
    expect(tablePanel.style.maxWidth).toBe('none');
    expect(graphPanel.style.maxWidth).toBe('none');
    expect(document.getElementById('linePanelResizer').dataset.panelSplitEdge).toBe(fraction === 0 ? 'start' : 'end');
    expect(document.getElementById('linePanelResizer').getAttribute('aria-valuenow')).toBe(String(fraction * 100));

    layout.applyState({ component: 'line', workspace: { tableFraction: 1 - fraction } }, { skipSchedule: true });
    expect(collapsed.inert).toBe(false);
    expect(collapsed.hasAttribute('inert')).toBe(false);
    expect(collapsed.getAttribute('aria-hidden')).toBeNull();
    expect(collapsed.style.visibility).toBe('');
  });

  test('pending schedule suppression applies when layout is created after restore begins', () => {
    const syncPanelSpy = jest.fn((table, graph, config, scheduleDraw, options) => {
      if(typeof scheduleDraw === 'function'){
        scheduleDraw();
      }
      return { table, graph, config, options };
    });
    window.Shared.syncPanelWidths = syncPanelSpy;
    const scheduleDraw = jest.fn();

    expect(window.Shared.componentLayout.suppressNextScheduleFor('line', {
      tabId: 'line-restore-tab',
      reason: 'render-cache-restore-prepare',
      delayMs: 5000,
      count: 2
    })).toBe(true);

    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      tabId: 'line-restore-tab',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      },
      scheduleDraw
    });

    expect(scheduleDraw).not.toHaveBeenCalled();
    expect(syncPanelSpy).toHaveBeenCalled();
    expect(syncPanelSpy.mock.calls[0][4]?.skipSchedule).toBe(true);

    layout.syncPanels();
    expect(scheduleDraw).not.toHaveBeenCalled();
    const lastSyncCall = syncPanelSpy.mock.calls[syncPanelSpy.mock.calls.length - 1];
    expect(lastSyncCall[4]?.skipSchedule).toBe(true);
  });

  test('drawable frame ignores a presentation-expanded zoom viewport when svgbox owns the user frame', () => {
    document.body.innerHTML = `
      <div class="svgbox" data-resizer-zoom-level="1" data-graph-content-envelope="true">
        <div class="resizer-zoom-viewport">
          <div class="resizer-zoom-content">
            <div id="boxPlot"></div>
          </div>
        </div>
      </div>
    `;
    const svgBox = document.querySelector('.svgbox');
    const viewport = document.querySelector('.resizer-zoom-viewport');
    const plot = document.getElementById('boxPlot');
    svgBox.getBoundingClientRect = () => ({ width: 472, height: 320, top: 0, left: 0, right: 472, bottom: 320 });
    viewport.getBoundingClientRect = () => ({ width: 542, height: 403, top: 0, left: 0, right: 542, bottom: 403 });
    Object.defineProperty(plot, 'clientWidth', { configurable: true, get: () => 542 });
    Object.defineProperty(plot, 'clientHeight', { configurable: true, get: () => 403 });

    const frame = window.Shared.componentLayout.resolveDrawableFrame({
      componentName: 'box',
      svgBox,
      plot
    });

    expect(frame.source).toBe('svgbox');
    expect(frame.width).toBe(472);
    expect(frame.height).toBe(320);
    expect(frame.rawHeight).toBe(403);
    expect(frame.constrained).toBe(true);
  });

  test('drawable frame falls back to svgbox instead of promoting plot output to authority', () => {
    document.body.innerHTML = `
      <div class="svgbox" data-resizer-zoom-level="1">
        <div id="linePlot"></div>
      </div>
    `;
    const svgBox = document.querySelector('.svgbox');
    const plot = document.getElementById('linePlot');
    svgBox.getBoundingClientRect = () => ({ width: 510, height: 340, top: 0, left: 0, right: 510, bottom: 340 });
    Object.defineProperty(plot, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(plot, 'clientHeight', { configurable: true, get: () => 620 });

    const frame = window.Shared.componentLayout.resolveDrawableFrame({
      componentName: 'line',
      svgBox,
      plot
    });

    expect(frame.source).toBe('svgbox');
    expect(frame.width).toBe(510);
    expect(frame.height).toBe(340);
    expect(frame.constrained).toBe(true);
  });

  test('component aspect policy is enforced on projection and restore, never on capture', () => {
    window.Shared.syncPanelWidths = jest.fn();
    const policy = jest.fn(({ elements }) => {
      const svgBox = elements.svgBox;
      svgBox.__sharedResizableBoxApi?.setAspectLocked?.(true, {
        reason: 'forced-component-policy',
        preserveGeometry: true
      });
      window.Shared.aspectLock.apply(svgBox.dataset, true, { syncGraph: true });
      const checkbox = elements.controlsHost.querySelector('.resizer-aspect-checkbox');
      if(checkbox){
        checkbox.checked = true;
        checkbox.disabled = true;
      }
      return true;
    });

    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      },
      syncAspectLockPolicy: policy
    });

    const svgBox = layout.elements.svgBox;
    expect(policy).not.toHaveBeenCalled();
    const before = svgBox.__sharedResizableBoxApi.getState().aspectLocked;
    expect(layout.captureState().svgBox.dataset.resizerAspectLocked).toBe(String(before));
    expect(policy).not.toHaveBeenCalled();
    layout.syncAspectLockPolicy('initialized-owner-projection');
    const captured = layout.captureState();
    expect(policy).toHaveBeenCalledTimes(1);
    expect(captured.svgBox.dataset).toEqual(expect.objectContaining({
      resizerAspectLocked: 'true',
      graphAspectLocked: 'true',
      aspectLocked: 'true'
    }));
    expect(svgBox.__sharedResizableBoxApi.getState().aspectLocked).toBe(true);

    const conflicting = JSON.parse(JSON.stringify(captured));
    conflicting.svgBox.dataset.resizerAspectLocked = 'false';
    conflicting.svgBox.dataset.graphAspectLocked = 'false';
    conflicting.svgBox.dataset.aspectLocked = 'false';
    layout.applyState(conflicting, { reason: 'forced-policy-restore' });

    expect(svgBox.dataset).toEqual(expect.objectContaining({
      resizerAspectLocked: 'true',
      graphAspectLocked: 'true',
      aspectLocked: 'true'
    }));
    expect(svgBox.__sharedResizableBoxApi.getState().aspectLocked).toBe(true);
    expect(svgBox.closest('.graph-frame')?.querySelector('.resizer-aspect-checkbox').checked).toBe(true);
    expect(layout.elements.controlsHost.querySelector('.resizer-aspect-checkbox').disabled).toBe(true);
    expect(policy).toHaveBeenCalled();
  });

  test('restored responsive split keeps its requested fraction across flex remeasurement', () => {
    window.Shared.syncPanelWidths = jest.fn();
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      }
    });
    const snapshot = layout.captureState();
    snapshot.workspace = { version: 1, tableFraction: 0.3417167783911672 };

    layout.applyState(snapshot, { reason: 'responsive-split-restore' });

    expect(layout.captureState().workspace).toEqual(snapshot.workspace);
  });

  test('capturing layout while panels are stacked preserves the saved horizontal split', () => {
    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'line',
      selectors: {
        tablePanel: '#lineTablePanel',
        graphPanel: '#lineGraphPanel',
        configPanel: '#lineConfigPanel',
        panelResizer: '#linePanelResizer',
        svgBox: '#lineSvgBox',
        resizeTarget: '#lineSvgBox'
      }
    });
    const savedWorkspace = { version: 1, tableFraction: 0.34 };
    layout.applyState({ component: 'line', workspace: savedWorkspace }, { skipSchedule: true });
    layout.elements.tablePanel.dataset.panelManualWidth = 'true';
    layout.elements.graphPanel.dataset.panelManualWidth = 'true';
    layout.elements.tablePanel.parentElement.style.flexDirection = 'column';

    expect(layout.captureState().workspace).toEqual(savedWorkspace);
  });

});

describe('componentLayout observer scheduling contract', () => {
  test('observer sync does not redraw when panel geometry did not change', () => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="rocTablePanel"></div>
      <div id="rocGraphPanel"><div id="rocSvgBox"></div><div id="rocConfigPanel"></div></div>
    `;
    let observerCallback = null;
    window.ResizeObserver = class ResizeObserver {
      constructor(callback){ observerCallback = callback; }
      observe(){}
      disconnect(){}
    };
    window.Shared = {
      chartStyle: {
        DEFAULT_WIDTH: 320,
        DEFAULT_HEIGHT: 320,
        RESIZE_MIN_SCALE: 0.3,
        RESIZE_MAX_SCALE: 3,
        DEFAULT_ASPECT_RATIO: 1,
        DEFAULT_ASPECT_LOCKED: false,
        isProportionalFontResizeEnabled: () => false,
        registerProportionalFontResizeControl: () => {}
      },
      graphSizing: {
        ensureCssVariables: () => {},
        getSizing: () => ({ width: 320, height: 320, minWidth: 120, minHeight: 120, maxWidth: 1200, maxHeight: 1200, aspectRatio: 1, aspectLocked: false })
      },
      isDebugEnabled: () => false
    };
    let tableHeight = 400;
    const table = document.getElementById('rocTablePanel');
    table.getBoundingClientRect = () => ({ width: 240, height: tableHeight });
    document.getElementById('rocGraphPanel').getBoundingClientRect = () => ({ width: 500, height: 500 });
    document.getElementById('rocConfigPanel').getBoundingClientRect = () => ({ width: 300, height: 500 });
    document.getElementById('rocSvgBox').getBoundingClientRect = () => ({ width: 320, height: 320 });

    require('../../js/shared/resizer.js');
    require('../../js/shared/componentLayout.js');

    const scheduleDraw = jest.fn();
    window.Shared.syncPanelWidths = jest.fn((tablePanel, graphPanel, configPanel, schedule, options) => {
      if(options?.forceSchedule === true && typeof schedule === 'function'){
        schedule();
      }
      return { layoutChanged: false };
    });

    const layout = window.Shared.componentLayout.createStandardPanels({
      componentName: 'roc',
      selectors: {
        tablePanel: '#rocTablePanel',
        graphPanel: '#rocGraphPanel',
        configPanel: '#rocConfigPanel',
        svgBox: '#rocSvgBox',
        resizeTarget: '#rocSvgBox'
      },
      scheduleDraw
    });

    scheduleDraw.mockClear();
    tableHeight = 900;
    observerCallback();

    expect(window.Shared.syncPanelWidths).toHaveBeenCalled();
    const observerCall = window.Shared.syncPanelWidths.mock.calls.at(-1);
    expect(observerCall[4]?.forceSchedule).toBe(false);
    expect(scheduleDraw).not.toHaveBeenCalled();

    layout.destroy();
    const replacementApi = { destroy: jest.fn() };
    document.getElementById('rocSvgBox').__sharedResizableBoxApi = replacementApi;
    window.Shared.syncPanelWidths.mockClear();
    tableHeight = 600;
    observerCallback();
    layout.syncPanels();
    expect(layout.captureState()).toBeNull();
    expect(layout.applyState(null, { resetStyles: true })).toBe(false);
    layout.destroy();
    expect(window.Shared.syncPanelWidths).not.toHaveBeenCalled();
    expect(replacementApi.destroy).not.toHaveBeenCalled();
  });

  test('Statistics-only projection moves the bound PCA method control into its Statistics host and restores it', () => {
    const previousMain = window.Main;
    const previousShared = window.Shared;
    try {
      jest.resetModules();
      document.body.innerHTML = `
        <div id="pcaPage" class="workspace-page">
          <div class="wrap">
            <div id="pcaTablePanel" class="panel"></div>
            <div id="pcaPanelResizer" class="panel-resizer"></div>
            <div id="pcaGraphPanel" class="panel">
              <fieldset id="pcaMethodCtl"><select id="pcaMethod"></select></fieldset>
              <span id="pcaSibling"></span>
              <div id="pcaStatsAlgorithmHost" class="stats-region-control-host" hidden></div>
              <div id="pcaSvgBox" class="svgbox"></div>
              <div id="pcaConfigPanel" class="config-options"></div>
            </div>
          </div>
        </div>
      `;
      const tab = { id: 'pca-tab', type: 'pca', payload: { config: {} },
        uiState: { panelVisibility: { graph: false, statistics: true } } };
      window.Shared = {
        chartStyle: {
          DEFAULT_WIDTH: 320, DEFAULT_HEIGHT: 320,
          RESIZE_MIN_SCALE: 0.3, RESIZE_MAX_SCALE: 3,
          DEFAULT_ASPECT_RATIO: 1, DEFAULT_ASPECT_LOCKED: false,
          isProportionalFontResizeEnabled: () => false,
          registerProportionalFontResizeControl: () => {}
        },
        graphSizing: {
          ensureCssVariables: () => {},
          getSizing: () => ({ width: 320, height: 320, minWidth: 120, minHeight: 120,
            maxWidth: 1200, maxHeight: 1200, aspectRatio: 1, aspectLocked: false })
        },
        workspaceTabs: { resolveTab: id => id === tab.id ? tab : null },
        isDebugEnabled: () => false,
        syncPanelWidths: jest.fn()
      };
      const graphPanel = document.getElementById('pcaGraphPanel');
      const fieldset = document.getElementById('pcaMethodCtl');
      const select = document.getElementById('pcaMethod');
      const sibling = document.getElementById('pcaSibling');
      const host = document.getElementById('pcaStatsAlgorithmHost');
      const tablePanel = document.getElementById('pcaTablePanel');
      const configPanel = document.getElementById('pcaConfigPanel');
      const svgBox = document.getElementById('pcaSvgBox');
      [tablePanel, graphPanel, configPanel, svgBox].forEach(el => {
        Object.defineProperty(el, 'offsetParent', { configurable: true, get(){ return document.body; } });
        el.getClientRects = () => [{ width: 1, height: 1 }];
      });
      tablePanel.getBoundingClientRect = () => ({ width: 240, height: 400 });
      graphPanel.getBoundingClientRect = () => ({ width: 500, height: 500 });
      configPanel.getBoundingClientRect = () => ({ width: 300, height: 500 });
      svgBox.getBoundingClientRect = () => ({ width: 320, height: 320 });
      require('../../js/shared/resizer.js');
      require('../../js/shared/componentLayout.js');
      window.Main = { session: { readPanelVisibility: () => ({ graph: false, statistics: true }) } };
      const layout = window.Shared.componentLayout.createStandardPanels({
        componentName: 'pca',
        tabId: 'pca-tab',
        selectors: {
          tablePanel: '#pcaTablePanel', graphPanel: '#pcaGraphPanel',
          configPanel: '#pcaConfigPanel', panelResizer: '#pcaPanelResizer',
          svgBox: '#pcaSvgBox', resizeTarget: '#pcaSvgBox'
        }
      });
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(true);
      expect(host.hidden).toBe(false);
      expect(fieldset.parentElement).toBe(host);
      expect(host.contains(select)).toBe(true);
      select.focus();
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(fieldset.parentElement).toBe(host);
      expect(document.activeElement).toBe(select);
      window.Main.session.readPanelVisibility = () => ({ graph: true, statistics: true });
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(fieldset.parentElement).toBe(graphPanel);
      expect(fieldset.nextElementSibling).toBe(sibling);
      expect(host.hidden).toBe(true);
      expect(host.childElementCount).toBe(0);
      layout.destroy();
    } finally {
      window.Main = previousMain;
      window.Shared = previousShared;
    }
  });

  test.each([
    ['surface', 'surfaceInterpretationFieldset', 'surfaceStatsInterpretationHost'],
    ['heatmap', 'heatmapClusteringFieldset', 'heatmapStatsClusteringHost'],
    ['roc', 'rocClassificationFieldset', 'rocStatsClassificationHost'],
    ['hist', 'histBinsFieldset', 'histStatsBinsHost']
  ])('Statistics-only projection moves the bound %s analysis control into its Statistics host and restores it', (type, sourceId, hostId) => {
    const previousMain = window.Main;
    const previousShared = window.Shared;
    try {
      jest.resetModules();
      document.body.innerHTML = `
        <div id="${type}Page" class="workspace-page">
          <div class="wrap">
            <div id="${type}TablePanel" class="panel"></div>
            <div id="${type}PanelResizer" class="panel-resizer"></div>
            <div id="${type}GraphPanel" class="panel">
              <fieldset id="${sourceId}"><select id="${type}SharedControl"></select></fieldset>
              <span id="${type}Sibling"></span>
              <div id="${hostId}" class="stats-region-control-host" hidden></div>
              <div id="${type}SvgBox" class="svgbox"></div>
              <div id="${type}ConfigPanel" class="config-options"></div>
            </div>
          </div>
        </div>
      `;
      const tab = { id: `${type}-tab`, type, payload: { config: {} },
        uiState: { panelVisibility: { graph: false, statistics: true } } };
      window.Shared = {
        chartStyle: {
          DEFAULT_WIDTH: 320, DEFAULT_HEIGHT: 320,
          RESIZE_MIN_SCALE: 0.3, RESIZE_MAX_SCALE: 3,
          DEFAULT_ASPECT_RATIO: 1, DEFAULT_ASPECT_LOCKED: false,
          isProportionalFontResizeEnabled: () => false,
          registerProportionalFontResizeControl: () => {}
        },
        graphSizing: {
          ensureCssVariables: () => {},
          getSizing: () => ({ width: 320, height: 320, minWidth: 120, minHeight: 120,
            maxWidth: 1200, maxHeight: 1200, aspectRatio: 1, aspectLocked: false })
        },
        workspaceTabs: { resolveTab: id => id === tab.id ? tab : null },
        isDebugEnabled: () => false,
        syncPanelWidths: jest.fn()
      };
      const graphPanel = document.getElementById(`${type}GraphPanel`);
      const fieldset = document.getElementById(sourceId);
      const select = document.getElementById(`${type}SharedControl`);
      const sibling = document.getElementById(`${type}Sibling`);
      const host = document.getElementById(hostId);
      const tablePanel = document.getElementById(`${type}TablePanel`);
      const configPanel = document.getElementById(`${type}ConfigPanel`);
      const svgBox = document.getElementById(`${type}SvgBox`);
      [tablePanel, graphPanel, configPanel, svgBox].forEach(el => {
        Object.defineProperty(el, 'offsetParent', {
          configurable: true,
          get(){
            return document.body;
          }
        });
        el.getClientRects = () => [{ width: 1, height: 1 }];
      });
      tablePanel.getBoundingClientRect = () => ({ width: 240, height: 400 });
      graphPanel.getBoundingClientRect = () => ({ width: 500, height: 500 });
      configPanel.getBoundingClientRect = () => ({ width: 300, height: 500 });
      svgBox.getBoundingClientRect = () => ({ width: 320, height: 320 });
      require('../../js/shared/resizer.js');
      require('../../js/shared/componentLayout.js');
      window.Main = { session: { readPanelVisibility: () => ({ graph: false, statistics: true }) } };
      const layout = window.Shared.componentLayout.createStandardPanels({
        componentName: type,
        tabId: tab.id,
        selectors: {
          tablePanel: `#${type}TablePanel`, graphPanel: `#${type}GraphPanel`,
          configPanel: `#${type}ConfigPanel`, panelResizer: `#${type}PanelResizer`,
          svgBox: `#${type}SvgBox`, resizeTarget: `#${type}SvgBox`
        }
      });
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(host.hidden).toBe(false);
      expect(fieldset.parentElement).toBe(host);
      expect(host.contains(select)).toBe(true);
      select.focus();
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(fieldset.parentElement).toBe(host);
      expect(document.activeElement).toBe(select);
      window.Main.session.readPanelVisibility = () => ({ graph: true, statistics: true });
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(fieldset.parentElement).toBe(graphPanel);
      expect(fieldset.nextElementSibling).toBe(sibling);
      expect(host.hidden).toBe(true);
      expect(host.childElementCount).toBe(0);
      window.Main.session.readPanelVisibility = () => ({ graph: true, statistics: false });
      window.Shared.componentLayout.syncPanelVisibility(tab);
      expect(fieldset.parentElement).toBe(graphPanel);
      expect(fieldset.nextElementSibling).toBe(sibling);
      expect(host.hidden).toBe(true);
      layout.destroy();
    } finally {
      window.Main = previousMain;
      window.Shared = previousShared;
    }
  });

});
