/*
 * Shared resizer contracts.
 * These tests exercise one focused concern through a shared DOM harness.
 */

const { createResizerOptionsMenuHarness } = require('../../test-support/resizerOptionsMenuSuite');

describe('Shared resizer aspect and geometry contracts', () => {
  const harness = createResizerOptionsMenuHarness();

  beforeEach(harness.setup);

  test('passive aspect projection never authors payload or layout in an accepted owner', () => {
    const previousMain = window.Main;
    const tab = { id: 'tab-a', type: 'line', payload: { type: 'line', config: {} },
      layoutState: { version: 1, svgBox: { dataset: { resizerAspectLocked: 'true', resizerAspectRatio: '1.3125' } } } };
    window.Main = { session: { workspaceState: { activeTabId: tab.id, tabs: [tab] }, getActiveTab: () => tab } };
    try {
      require('../../js/shared/graphSizing.js');
      const before = JSON.stringify([tab.payload, tab.layoutState]);
      const box = harness.createSvgBox();
      window.Shared.attachResizableBox(box, { componentName: 'line', tabId: tab.id,
        defaultWidth: 420, defaultHeight: 320, aspectLocked: true });
      const api = box.__sharedResizableBoxApi;
      api.setAspectLocked(false, { reason: 'control-sync' });
      expect(api.getState().aspectLocked).toBe(false);
      api.setAspectLocked(true, { reason: 'restore-policy' });
      expect(api.getState().aspectLocked).toBe(true);
      expect(JSON.stringify([tab.payload, tab.layoutState])).toBe(before);
    } finally { window.Main = previousMain; }
  });

  test.each([false, true])('zoom projects the canonical locked frame without solving resize constraints (Cartesian: %s)', cartesianLayoutTransactionEnabled => {
    const previousMain = window.Main;
    const tab = { id: 'tab-a', type: 'line' };
    window.Main = { session: { workspaceState: { activeTabId: tab.id, tabs: [tab] }, getActiveTab: () => tab } };
    try {
      const box = harness.createSvgBox();
      window.Shared.attachResizableBox(box, {
        componentName: 'line', tabId: 'tab-a',
        defaultWidth: 420, defaultHeight: 320,
        minWidth: 120, minHeight: 90,
        aspectLocked: true, cartesianLayoutTransactionEnabled
      });
      // A resize constraint is deliberately different from the existing frame;
      // viewing must preserve the frame without recalibrating that constraint.
      box.dataset.resizerLockedGeometryRatio = '2';
      box.dataset.resizerLockedConstraintRatio = '2';
      box.dataset.resizerLockedGeometryInsetX = '30';
      box.dataset.resizerLockedGeometryInsetY = '40';
      const api = box.__sharedResizableBoxApi;
      const ratio = api.getState().aspectRatio;
      for (const zoom of [0.5, 1.5, 1]) {
        api.setZoomLevel(zoom);
        expect(api.getZoomLevel()).toBe(zoom);
        expect(Number(box.dataset.resizerBaseWidth)).toBe(420);
        expect(Number(box.dataset.resizerBaseHeight)).toBe(320);
        expect(Number.parseFloat(box.dataset.resizerWidth)).toBe(420 * zoom);
        expect(Number.parseFloat(box.dataset.resizerHeight)).toBe(320 * zoom);
        expect(api.getState().aspectRatio).toBe(ratio);
      }
    } finally { window.Main = previousMain; }
  });

  test('supports an immutable aspect policy without exposing a Lock ratio control', () => {
    const box = harness.createSvgBox();
    box.dataset.resizerAspectLocked = 'false';

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      forceAspectLocked: true,
      showAspectControl: false
    });

    expect(box.querySelector('.resizer-aspect-control')).toBeNull();
    expect(box.querySelector('.resizer-aspect-checkbox')).toBeNull();
    expect(box.dataset.resizerAspectLocked).toBe('true');
    expect(box.__sharedResizableBoxApi.getState().aspectLocked).toBe(true);

    box.__sharedResizableBoxApi.setAspectLocked(false, { reason: 'test-forced-policy' });
    expect(box.dataset.resizerAspectLocked).toBe('true');
    expect(box.__sharedResizableBoxApi.getState().aspectLocked).toBe(true);
  });

  test('immutable aspect policy cannot be bypassed by a programmatic simulated unlock', () => {
    const box = harness.createSvgBox();

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      forceAspectLocked: true,
      showAspectControl: false
    });

    box.__sharedResizableBoxApi.applySize({
      axis: 'x',
      width: 500,
      reason: 'test-forced-programmatic-axis-resize',
      updateAspectRatio: false,
      preserveAspectLock: true,
      forceExact: true,
      simulateAspectLock: false
    });

    const state = box.__sharedResizableBoxApi.getState();
    expect(state.forcedAspectLocked).toBe(true);
    expect(state.aspectLocked).toBe(true);
    expect(box.dataset.resizerAspectLocked).toBe('true');
  });

  test('lock ratio toggle is geometry-neutral and does not request a redraw', () => {
    const box = harness.createSvgBox();
    const onResize = jest.fn();

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      aspectLocked: true,
      onResize
    });

    const checkbox = box.querySelector('.resizer-aspect-checkbox');
    expect(checkbox).toBeTruthy();
    expect(checkbox.checked).toBe(true);

    const before = {
      width: box.style.width,
      height: box.style.height,
      aspectRatio: box.dataset.resizerAspectRatio
    };
    onResize.mockClear();

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onResize).not.toHaveBeenCalled();
    expect(box.style.width).toBe(before.width);
    expect(box.style.height).toBe(before.height);
    expect(box.dataset.resizerAspectLocked).toBe('false');
    expect(box.dataset.resizerUnlockedStyleScaleBase).toBeTruthy();
    expect(Number(box.dataset.resizerUnlockedStyleScaleBase)).toBeCloseTo(1, 6);

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(onResize).not.toHaveBeenCalled();
    expect(box.style.width).toBe(before.width);
    expect(box.style.height).toBe(before.height);
    expect(box.dataset.resizerAspectLocked).toBe('true');
    expect(Number(box.dataset.resizerAspectRatio)).toBeCloseTo(420 / 320, 6);
    expect(Number(box.dataset.resizerAspectRatio)).toBeCloseTo(Number(before.aspectRatio), 6);
  });

  test('lock transitions preserve the renderer style baseline and handle clicks remain no-ops', () => {
    const box = harness.createSvgBox();
    const onResize = jest.fn();
    box.style.width = '494px';
    box.style.height = '405px';

    window.Shared.attachResizableBox(box, {
      defaultWidth: 427,
      defaultHeight: 427,
      minWidth: 120,
      minHeight: 90,
      aspectLocked: false,
      onResize
    });

    const renderedRawScale = Math.sqrt((463.3333435058594 / 427) * (316.3333435058594 / 427));
    const renderedStyleScale = 0.9494858648816641;
    box.dataset.resizerRenderedRawStyleScale = String(renderedRawScale);
    box.dataset.resizerRenderedStyleScale = String(renderedStyleScale);
    box.dataset.resizerUnlockedStyleScaleBase = String(renderedStyleScale);

    const checkbox = box.querySelector('.resizer-aspect-checkbox');
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(Number(box.dataset.resizerLockedStyleScaleBase))
      .toBeCloseTo(renderedRawScale / renderedStyleScale, 9);

    const vertical = box.querySelector('.resizer-vertical');
    vertical.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 494, clientY: 200 }));
    document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 494, clientY: 200 }));

    expect(onResize).not.toHaveBeenCalled();
    expect(box.style.width).toBe('494px');
    expect(box.style.height).toBe('405px');

    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(Number(box.dataset.resizerUnlockedStyleScaleBase)).toBeCloseTo(renderedStyleScale, 9);
    vertical.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 494, clientY: 200 }));
    document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 494, clientY: 200 }));

    expect(onResize).not.toHaveBeenCalled();
    expect(box.style.width).toBe('494px');
    expect(box.style.height).toBe('405px');
  });

  test('locked resize preserves the rendered x-axis to y-axis ratio', () => {
    const box = harness.createSvgBox();
    const onResize = jest.fn();
    window.Shared.axisControls = {
      measureRenderedAxes: jest.fn(() => ({ x: 300, y: 200, ratio: 1.5 }))
    };
    box.style.width = '500px';
    box.style.height = '360px';

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      aspectLocked: false,
      aspectRatio: 1,
      onResize
    });

    const checkbox = box.querySelector('.resizer-aspect-checkbox');
    const before = { width: box.style.width, height: box.style.height };
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(box.style.width).toBe(before.width);
    expect(box.style.height).toBe(before.height);
    expect(Number(box.dataset.resizerLockedGeometryRatio)).toBeCloseTo(1.5, 9);
    expect(Number(box.dataset.resizerLockedGeometryInsetX)).toBeCloseTo(200, 9);
    expect(Number(box.dataset.resizerLockedGeometryInsetY)).toBeCloseTo(160, 9);

    window.Shared.applyResizableBoxSize(box, {
      axis: 'x',
      width: 650,
      updateAspectRatio: false,
      forceExact: false
    });

    const nextWidth = Number.parseFloat(box.style.width);
    const nextHeight = Number.parseFloat(box.style.height);
    expect((nextWidth - 200) / (nextHeight - 160)).toBeCloseTo(1.5, 6);
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenCalledWith('programmatic');
  });

  test('Cartesian live drag keeps its starting layout transaction across redraw publications', () => {
    require('../../js/shared/componentLayout.js');
    const box = harness.createSvgBox();
    box.style.width = '500px';
    box.style.height = '400px';
    const previews = [];
    const onResize = jest.fn(phase => {
      if(phase !== 'move') return;
      const { width, height } = window.Shared.componentLayout.resolveDrawableFrame({ svgBox: box });
      const generation = previews.length + 2;
      const replacementPlan = window.Shared.cartesianLayout.planCartesianLayout({
        owner: { tabId: 'tab-a', component: 'box', generation },
        userFrame: { width, height },
        baselineMargins: { top: 90, right: 70, bottom: 150, left: 160 },
        requiredMargins: { top: 90, right: 70, bottom: 150, left: 160 },
        lock: { enabled: true, targetRatio: 0.75, drive: 'width' },
        minimumPlot: { width: 20, height: 20 }
      });
      previews.push({ width, height });
      expect(window.Shared.cartesianLayout.publishCartesianLayout(box, replacementPlan, {
        tabId: 'tab-a', component: 'box', generation, resizePhase: 'move'
      })).toBe(true);
    });

    window.Shared.attachResizableBox(box, {
      componentName: 'box', tabId: 'tab-a',
      defaultWidth: 500, defaultHeight: 400,
      minWidth: 120, minHeight: 90,
      maxWidth: 1200, maxHeight: 1000,
      aspectLocked: true,
      cartesianLayoutTransactionEnabled: true,
      onResize
    });
    const startingPlan = window.Shared.cartesianLayout.planCartesianLayout({
      owner: { tabId: 'tab-a', component: 'box', generation: 1 },
      userFrame: { width: 500, height: 400 },
      baselineMargins: { top: 30, right: 20, bottom: 60, left: 70 },
      requiredMargins: { top: 30, right: 20, bottom: 110, left: 120 },
      lock: { enabled: true, targetRatio: 1.5, drive: 'width' },
      minimumPlot: { width: 20, height: 20 }
    });
    expect(window.Shared.cartesianLayout.publishCartesianLayout(box, startingPlan, {
      tabId: 'tab-a', component: 'box', generation: 1
    })).toBe(true);

    const vertical = box.querySelector('.resizer-vertical');
    vertical.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 500, clientY: 200 }));
    document.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 460, clientY: 200 }));
    document.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 430, clientY: 200 }));

    const expected = window.Shared.cartesianLayout.solveLockedUserFrame({
      userFrame: startingPlan.userFrame,
      proposal: { width: 430, height: 400 },
      frameInsets: startingPlan.lock.frameInsets,
      axisFrameModel: startingPlan.axisFrameModel,
      targetRatio: startingPlan.lock.targetRatio,
      drive: 'width',
      bounds: { minWidth: 120, minHeight: 90, maxWidth: 1200, maxHeight: 1000 },
      minimumPlot: startingPlan.minimumPlot
    });
    expect(previews).toHaveLength(2);
    expect(previews[1]).toEqual(expected.userFrame);
    expect(box.__sharedResizableBoxApi.getCartesianLayoutPlan()).toBe(startingPlan);
    expect(Number.parseFloat(box.style.width)).toBe(expected.userFrame.width);
    expect(Number.parseFloat(box.style.height)).toBe(expected.userFrame.height);
    expect(Number(box.dataset.graphWidthPx)).toBe(expected.userFrame.width);
    expect(Number(box.dataset.graphHeightPx)).toBe(expected.userFrame.height);

    document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 430, clientY: 200 }));
  });

  test('migrated locked resize holds the canonical frame until an owner-scoped plan is published', () => {
    const box = harness.createSvgBox();
    box.style.width = '500px';
    box.style.height = '400px';
    window.Shared.axisControls = { measureRenderedAxes: jest.fn(() => ({ x: 300, y: 150 })) };

    window.Shared.attachResizableBox(box, {
      componentName: 'line',
      tabId: 'tab-a',
      defaultWidth: 500,
      defaultHeight: 400,
      minWidth: 180,
      minHeight: 160,
      aspectLocked: true,
      cartesianLayoutTransactionEnabled: true
    });

    window.Shared.applyResizableBoxSize(box, { axis: 'x', width: 750, forceExact: false });
    expect(box.style.width).toBe('500px');
    expect(box.style.height).toBe('400px');
    expect(window.Shared.axisControls.measureRenderedAxes).not.toHaveBeenCalled();
    expect(box.__sharedResizableBoxApi.calibrateLockedGeometryConstraint()).toBe(false);
  });

  test('Cartesian lock toggle captures the published rendered-axis ratio without changing geometry', () => {
    const box = harness.createSvgBox();
    box.style.width = '500px';
    box.style.height = '400px';
    const onResize = jest.fn();
    window.Shared.attachResizableBox(box, {
      componentName: 'line', tabId: 'tab-a',
      defaultWidth: 500, defaultHeight: 400, minWidth: 180, minHeight: 160,
      aspectLocked: false, cartesianLayoutTransactionEnabled: true, onResize
    });
    const plan = window.Shared.cartesianLayout.planCartesianLayout({
      owner: { tabId: 'tab-a', component: 'line', generation: 4 },
      userFrame: { width: 500, height: 400 },
      baselineMargins: { top: 30, right: 20, bottom: 60, left: 70 },
      axisLengths: { x: 360, y: 240 },
      minimumPlot: { width: 20, height: 20 }
    });
    expect(window.Shared.cartesianLayout.publishCartesianLayout(box, plan, {
      tabId: 'tab-a', component: 'line', generation: 4
    })).toBe(true);
    const before = { width: box.style.width, height: box.style.height };
    const checkbox = box.querySelector('.resizer-aspect-checkbox');
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(box.style.width).toBe(before.width);
    expect(box.style.height).toBe(before.height);
    expect(Number(box.dataset.resizerCartesianPlotRatio)).toBeCloseTo(1.5, 9);
    expect(onResize).not.toHaveBeenCalled();
  });

  test.each([
    ['layout', 2],
    ['user', 1.5]
  ])('Cartesian ratio source %s applies its ownership rule to later publications', (cartesianRatioSource, expectedRatio) => {
    const box = harness.createSvgBox();
    box.style.width = '500px';
    box.style.height = '400px';
    window.Shared.attachResizableBox(box, {
      componentName: 'pca', tabId: 'tab-a',
      defaultWidth: 500, defaultHeight: 400, minWidth: 120, minHeight: 90,
      aspectLocked: true, cartesianLayoutTransactionEnabled: true,
      ...(cartesianRatioSource === 'layout' ? { cartesianRatioSource } : {})
    });

    const publish = (generation, yLength) => {
      const plan = window.Shared.cartesianLayout.planCartesianLayout({
        owner: { tabId: 'tab-a', component: 'pca', generation },
        userFrame: { width: 500, height: 400 },
        baselineMargins: { top: 30, right: 20, bottom: 60, left: 70 },
        axisLengths: { x: 360, y: yLength },
        minimumPlot: { width: 20, height: 20 }
      });
      expect(window.Shared.cartesianLayout.publishCartesianLayout(box, plan, {
        tabId: 'tab-a', component: 'pca', generation
      })).toBe(true);
    };

    publish(1, 240);
    expect(Number(box.dataset.resizerCartesianPlotRatio)).toBeCloseTo(1.5, 9);
    publish(2, 180);

    expect(Number(box.dataset.resizerCartesianPlotRatio)).toBeCloseTo(expectedRatio, 9);
  });

  test('Cartesian reset uses only the orientation-specific user frame and never adds legacy automatic reserves', () => {
    const box = harness.createSvgBox();
    box.style.width = '700px';
    box.style.height = '500px';
    const resolveResetFrameSize = jest.fn(() => ({ widthPx: 310, heightPx: 470 }));
    const resolveAutomaticFrameReserves = jest.fn(() => ({ widthPx: 90, heightPx: 60 }));

    window.Shared.attachResizableBox(box, {
      componentName: 'box', tabId: 'tab-a',
      defaultWidth: 420, defaultHeight: 320, minWidth: 120, minHeight: 90,
      cartesianLayoutTransactionEnabled: true,
      resolveResetFrameSize,
      resolveAutomaticFrameReserves
    });

    box.querySelector('.resizer-corner').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(box.style.width).toBe('310px');
    expect(box.style.height).toBe('470px');
    expect(resolveResetFrameSize).toHaveBeenCalledTimes(1);
    expect(resolveAutomaticFrameReserves).not.toHaveBeenCalled();
  });

  test('clearing a Cartesian publication clears the resizer-owned plan and lock target', () => {
    const box = harness.createSvgBox();
    window.Shared.attachResizableBox(box, {
      componentName: 'line', tabId: 'tab-a',
      defaultWidth: 500, defaultHeight: 400, minWidth: 180, minHeight: 160,
      aspectLocked: true, cartesianLayoutTransactionEnabled: true
    });
    const plan = window.Shared.cartesianLayout.planCartesianLayout({
      owner: { tabId: 'tab-a', component: 'line', generation: 5 },
      userFrame: { width: 500, height: 400 },
      baselineMargins: { top: 30, right: 20, bottom: 60, left: 70 },
      minimumPlot: { width: 20, height: 20 }
    });
    expect(window.Shared.cartesianLayout.publishCartesianLayout(box, plan, {
      tabId: 'tab-a', component: 'line', generation: 5
    })).toBe(true);
    expect(box.__sharedResizableBoxApi.getCartesianLayoutPlan()).toBe(plan);
    expect(window.Shared.cartesianLayout.clearPublishedLayout(box, { tabId: 'tab-a', component: 'line' })).toBe(true);
    expect(box.__sharedResizableBoxApi.getCartesianLayoutPlan()).toBeNull();
    expect(box.dataset.resizerCartesianPlotRatio).toBeUndefined();
  });

  test('locked resize accepts component-owned non-axis geometry', () => {
    const box = harness.createSvgBox();
    let measurement = {
      width: 280,
      height: 175,
      constraintWidth: 440,
      constraintHeight: 300
    };
    const measureLockedGeometry = jest.fn(() => measurement);
    box.style.width = '500px';
    box.style.height = '360px';

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      aspectLocked: false,
      measureLockedGeometry
    });
    const checkbox = box.querySelector('.resizer-aspect-checkbox');
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    expect(measureLockedGeometry).toHaveBeenCalled();
    expect(Number(box.dataset.resizerLockedGeometryRatio)).toBeCloseTo(1.6, 9);
    expect(Number(box.dataset.resizerLockedConstraintRatio)).toBeCloseTo(440 / 300, 9);
    expect(Number(box.dataset.resizerLockedGeometryInsetX)).toBeCloseTo(60, 9);
    expect(Number(box.dataset.resizerLockedGeometryInsetY)).toBeCloseTo(60, 9);

    measurement = {
      width: 260,
      height: 175,
      constraintWidth: 450,
      constraintHeight: 300
    };
    expect(box.__sharedResizableBoxApi.calibrateLockedGeometryConstraint()).toBe(true);
    expect(Number(box.dataset.resizerLockedConstraintRatio))
      .toBeCloseTo((450 / 300) * 1.6 / (260 / 175), 9);
  });

  test('ResizeObserver ignores geometry applied by explicit or silent programmatic resizing', () => {
    const originalResizeObserver = window.ResizeObserver;
    let observerCallback = null;
    window.ResizeObserver = class ResizeObserverMock {
      constructor(callback){ observerCallback = callback; }
      observe(){}
      disconnect(){}
    };
    jest.resetModules();
    window.Shared = {};
    require('../../js/shared/resizer.js');
    let now = 1_000;
    const dateNow = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const box = harness.createSvgBox();
    const onResize = jest.fn();

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      onResize
    });
    observerCallback?.();
    expect(onResize).not.toHaveBeenCalled();

    box.__sharedResizableBoxApi.applySize({
      width: 450, height: 330, axis: 'both', suppressOnResize: true,
      reason: 'layout-restore'
    });
    now += 1_000;
    observerCallback?.();
    expect(onResize).not.toHaveBeenCalled();

    window.Shared.applyResizableBoxSize(box, { width: 460, height: 340, axis: 'both' });
    expect(onResize).toHaveBeenLastCalledWith('programmatic');
    now += 1_000;
    observerCallback?.();
    expect(onResize).toHaveBeenCalledTimes(1);

    const measure = box.getBoundingClientRect;
    box.getBoundingClientRect = () => ({ width: 0, height: 0 });
    observerCallback();
    box.getBoundingClientRect = measure;
    observerCallback();
    expect(onResize).toHaveBeenCalledTimes(1);

    box.style.width = '470px';
    observerCallback();
    expect(onResize).toHaveBeenLastCalledWith('observe');
    dateNow.mockRestore();
    window.ResizeObserver = originalResizeObserver;
  });

  test.each([false, true])('exact two-axis projection refuses out-of-bounds frames without mutation (locked=%s)', locked => {
    const box = harness.createSvgBox();
    const onResize = jest.fn();
    window.Shared.attachResizableBox(box, { defaultWidth: 420, defaultHeight: 320,
      minWidth: 120, minHeight: 90, maxWidth: 600, maxHeight: 500, aspectLocked: locked, onResize });
    const api = box.__sharedResizableBoxApi;
    api.setZoomLevel(1.25);
    onResize.mockClear();
    const snapshot = () => ({ style: box.style.cssText, dataset: { ...box.dataset }, api: api.getState() });
    const before = snapshot();
    const project = (width, height) => api.applySize({ axis: 'both', width, height,
      forceExact: true, requireExactFrame: true, preserveAspectLock: true,
      updateDefaults: false, authorityMode: 'transient', suppressOnResize: true });
    for (const [width, height] of [[601, 300.16], [300.16, 501], [1, 300.16], [300.16, 1]]) {
      expect(project(width, height)).toBeNull();
      expect(snapshot()).toEqual(before);
      expect(onResize).not.toHaveBeenCalled();
    }
    expect(project(310.16, 280.84)).toMatchObject({ baseWidth: 310.16, baseHeight: 280.84 });
    expect(api.getState()).toMatchObject({ defaultWidth: before.api.defaultWidth,
      defaultHeight: before.api.defaultHeight, aspectLocked: locked, zoomLevel: 1.25 });
    expect(box.dataset).toMatchObject({ graphWidthPx: '310.16', graphHeightPx: '280.84',
      resizerBaseWidth: '310.16', resizerBaseHeight: '280.84' });
    expect(box.style.width).toBe('387.7px');
    expect(box.style.height).toBe('351.05px');
    expect(onResize).not.toHaveBeenCalled();
  });

  test.each([false, true])('prepared exact size is owner-bound and publishes ordinary fractional geometry once (locked=%s)', locked => {
    const box = harness.createSvgBox();
    const peer = harness.createSvgBox();
    const onResize = jest.fn();
    for (const target of [box, peer]) {
      window.Shared.attachResizableBox(target, { defaultWidth: 420, defaultHeight: 320,
        minWidth: 120, minHeight: 90, maxWidth: 600, maxHeight: 500, aspectLocked: locked, onResize });
      target.__sharedResizableBoxApi.setZoomLevel(1.25);
    }
    onResize.mockClear();
    const api = box.__sharedResizableBoxApi;
    const peerApi = peer.__sharedResizableBoxApi;
    const snapshot = target => ({ style: target.style.cssText, dataset: { ...target.dataset }, api: target.__sharedResizableBoxApi.getState() });
    const before = snapshot(box);
    const peerBefore = snapshot(peer);
    const options = { axis: 'both', width: 310.16, height: 280.84, forceExact: true,
      requireExactFrame: true, preserveAspectLock: true, updateDefaults: false,
      authorityMode: 'transient', suppressOnResize: true };
    expect(api.prepareExactSize({ ...options, width: 601 })).toBeNull();
    expect(api.prepareExactSize({ ...options, suppressOnResize: false })).toBeNull();
    const receipt = api.prepareExactSize(options);
    expect(receipt).toEqual({ width: 310.16, height: 280.84 });
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(snapshot(box)).toEqual(before);
    expect(peerApi.canPublishExactSize(receipt)).toBe(false);
    expect(peerApi.publishExactSize(receipt)).toBeNull();
    expect(snapshot(peer)).toEqual(peerBefore);
    expect(api.publishExactSize({ ...receipt })).toBeNull();
    expect(api.canPublishExactSize(receipt)).toBe(true);
    expect(api.publishExactSize(receipt)).toMatchObject({ baseWidth: 310.16, baseHeight: 280.84 });
    expect(api.publishExactSize(receipt)).toBeNull();
    expect(peerApi.applySize(options)).toMatchObject({ baseWidth: 310.16, baseHeight: 280.84 });
    expect(api.getState()).toEqual(peerApi.getState());
    expect(box.style.width).toBe(peer.style.width);
    expect(box.style.height).toBe(peer.style.height);
    expect(onResize).not.toHaveBeenCalled();
    const stale = api.prepareExactSize({ ...options, width: 350 });
    api.setZoomLevel(1.5);
    onResize.mockClear();
    const zoomed = snapshot(box);
    expect(api.canPublishExactSize(stale)).toBe(false);
    expect(api.publishExactSize(stale)).toBeNull();
    expect(snapshot(box)).toEqual(zoomed);
    expect(onResize).not.toHaveBeenCalled();
  });

  test.each([false, true])('prepared layout projects the exact base frame and saved zoom without live writes (locked=%s)', locked => {
    require('../../js/shared/graphSizing.js');
    const box = harness.createSvgBox();
    window.Shared.attachResizableBox(box, { defaultWidth: 420, defaultHeight: 320,
      minWidth: 120, minHeight: 90, maxWidth: 600, maxHeight: 500, aspectLocked: locked });
    const api = box.__sharedResizableBoxApi;
    api.setZoomLevel(1.25);
    const layout = { version: 1, graphView: { mode: 'manual', zoomLevel: 1.25 },
      workspace: { tableFraction: 0.4 }, svgBox: { style: { width: box.style.width, height: box.style.height }, dataset: { ...box.dataset } } };
    const before = JSON.stringify(layout);
    const live = box.outerHTML;
    const receipt = api.prepareExactSize({ axis: 'both', width: 310.16, height: 280.84,
      forceExact: true, requireExactFrame: true, updateAspectRatio: true, preserveAspectLock: true,
      authorityMode: 'transient', suppressOnResize: true });
    const next = api.projectPreparedFrameLayout(layout, receipt, null);
    expect(JSON.stringify(layout)).toBe(before);
    expect(box.outerHTML).toBe(live);
    expect(next.workspace).toEqual(layout.workspace);
    expect(next.svgBox.dataset).toMatchObject({ graphWidthPx: '310.16', graphHeightPx: '280.84',
      resizerBaseWidth: '310.16', resizerBaseHeight: '280.84', resizerDefaultWidth: '420', resizerDefaultHeight: '320',
      resizerAspectLocked: String(locked), resizerAspectRatio: String(310.16 / 280.84) });
    expect(next.svgBox.style).toMatchObject({ width: '387.7px', height: '351.05px' });
    expect(api.publishExactSize(receipt)).toMatchObject({ baseWidth: 310.16, baseHeight: 280.84 });
    expect(box.style.width).toBe(next.svgBox.style.width);
    expect(box.style.height).toBe(next.svgBox.style.height);
    expect(api.projectPreparedFrameLayout(layout, receipt, null)).toBeNull();
  });

  test('transient programmatic sizing preserves the manual-resize state', () => {
    const box = harness.createSvgBox();
    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90
    });

    expect(box.dataset.resizerResized).toBe('false');
    window.Shared.applyResizableBoxSize(box, {
      width: 440,
      height: 330,
      axis: 'both',
      authorityMode: 'transient'
    });
    expect(box.dataset.resizerResized).toBe('false');

    window.Shared.applyResizableBoxSize(box, { width: 450, height: 340, axis: 'both' });
    expect(box.dataset.resizerResized).toBe('true');
    window.Shared.applyResizableBoxSize(box, {
      width: 460,
      height: 350,
      axis: 'both',
      authorityMode: 'transient'
    });
    expect(box.dataset.resizerResized).toBe('true');
  });

  test('attaching an already locked graph never normalizes its current geometry', () => {
    const box = harness.createSvgBox();
    box.style.width = '510px';
    box.style.height = '330px';
    box.dataset.resizerAspectLocked = 'true';
    box.dataset.resizerAspectRatio = String(510 / 330);

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      aspectRatio: 1,
      onResize: jest.fn()
    });

    expect(box.style.width).toBe('510px');
    expect(box.style.height).toBe('330px');
    expect(Number(box.dataset.resizerAspectRatio)).toBeCloseTo(510 / 330, 9);
  });

  test('double-click reset adds automatic frame reserves exactly once', () => {
    const box = harness.createSvgBox();
    box.style.width = '700px';
    box.style.height = '500px';
    const onResize = jest.fn();
    const resolveAutomaticFrameReserves = jest.fn(() => ({ widthPx: 80, heightPx: 40 }));

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      resolveAutomaticFrameReserves,
      onResize
    });

    const corner = box.querySelector('.resizer-corner');
    corner.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(box.style.width).toBe('500px');
    expect(box.style.height).toBe('360px');

    corner.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(box.style.width).toBe('500px');
    expect(box.style.height).toBe('360px');
    expect(resolveAutomaticFrameReserves).toHaveBeenCalledTimes(2);
    expect(onResize).toHaveBeenNthCalledWith(1, 'reset');
    expect(onResize).toHaveBeenNthCalledWith(2, 'reset');
  });

  test('double-click reset uses a component orientation frame before adding reserves', () => {
    const box = harness.createSvgBox();
    box.style.width = '700px';
    box.style.height = '500px';
    const resolveResetFrameSize = jest.fn(() => ({ widthPx: 300, heightPx: 460 }));

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      resolveResetFrameSize,
      resolveAutomaticFrameReserves: () => ({ widthPx: 30, heightPx: 20 })
    });

    box.querySelector('.resizer-corner').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(box.style.width).toBe('330px');
    expect(box.style.height).toBe('480px');
    expect(resolveResetFrameSize).toHaveBeenCalledTimes(1);
  });

  test('double-click reset remains unchanged without automatic frame reserves', () => {
    const box = harness.createSvgBox();
    box.style.width = '700px';
    box.style.height = '500px';

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90
    });

    box.querySelector('.resizer-corner').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(box.style.width).toBe('420px');
    expect(box.style.height).toBe('320px');
  });

  test('programmatic lock enforcement updates resizer state even when the checkbox projection already looks locked', () => {
    const box = harness.createSvgBox();
    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      aspectLocked: false
    });

    const checkbox = box.querySelector('.resizer-aspect-checkbox');
    checkbox.checked = true;
    box.dataset.resizerAspectLocked = 'true';
    expect(box.__sharedResizableBoxApi.getState().aspectLocked).toBe(false);

    box.__sharedResizableBoxApi.setAspectLocked(true, { reason: 'test-forced-lock' });

    expect(box.__sharedResizableBoxApi.getState().aspectLocked).toBe(true);
    expect(checkbox.checked).toBe(true);
    expect(box.dataset.resizerAspectLocked).toBe('true');
  });

  test('default aspect lock does not overwrite a persisted tab value on reattach', () => {
    const box = harness.createSvgBox();
    box.dataset.resizerAspectLocked = 'false';

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      aspectLocked: true,
      onResize: jest.fn()
    });

    const checkbox = box.querySelector('.resizer-aspect-checkbox');
    expect(box.dataset.resizerAspectLocked).toBe('false');
    expect(checkbox?.checked).toBe(false);

    window.Shared.attachResizableBox(box, {
      defaultWidth: 420,
      defaultHeight: 320,
      minWidth: 120,
      minHeight: 90,
      defaultAspectLocked: true,
      onResize: jest.fn()
    });

    const reattachedCheckbox = box.querySelector('.resizer-aspect-checkbox');
    expect(box.dataset.resizerAspectLocked).toBe('false');
    expect(reattachedCheckbox?.checked).toBe(false);
  });
});

