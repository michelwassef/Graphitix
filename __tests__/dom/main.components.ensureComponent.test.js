describe('Main.components.ensureComponent', () => {
  beforeEach(() => {
    jest.resetModules();
    if (typeof global.window !== 'object') {
      global.window = {};
    }
    global.window.Main = undefined;
    global.window.Components = undefined;
    global.window.Shared = undefined;
  });

  test('does not initialize a component for a different active owner', () => {
    const ensure = jest.fn();
    window.Components = { box: { ensure } };
    window.Main = { session: { workspaceState: { activeTabId: 'b' } } };
    require('../../js/main/components.js');
    window.Main.components.ensureComponent('box', { ensureOptions: { tabId: 'a' } });
    expect(ensure).not.toHaveBeenCalled();
  });

  test('a delayed bundle cannot bind stale controls after a newer activation of the same owner', async () => {
    const ensure = jest.fn();
    let token = 1;
    window.Components = {};
    window.Main = { session: { workspaceState: { activeTabId: 'a' } },
      domControls: { isActivationCurrent: candidate => candidate === token } };
    jest.doMock('../../js/components/box.js', () => {
      window.Components.box = { ensure };
      return {};
    });
    require('../../js/main/components.js');
    const result = window.Main.components.ensureComponent('box', { ensureOptions: { tabId: 'a', workspaceActivationToken: 1 } });
    token = 2;
    await result;
    expect(ensure).not.toHaveBeenCalled();
    jest.dontMock('../../js/components/box.js');
  });

  test.each([
    ['false', () => false],
    ['throw', () => { throw new Error('injected initialization failure'); }],
    ['async false', () => Promise.resolve(false)],
    ['async rejection', () => Promise.reject(new Error('injected initialization failure'))]
  ].flatMap(([label, ensure]) => [true, false].map(cached => [label, cached, ensure])))(
    'initialization refusal (%s, cached=%s) never returns a component',
    async (_label, cached, ensure) => {
      const component = { ready: false, ensure: jest.fn(ensure) };
      window.Components = cached ? { box: component } : {};
      if (!cached) {
        jest.doMock('../../js/components/box.js', () => {
          window.Components.box = component;
          return {};
        });
      }
      try {
        require('../../js/main/components.js');
        expect(await window.Main.components.ensureComponent('box')).toBeNull();
        expect(component.ensure).toHaveBeenCalledTimes(1);
      } finally {
        if (!cached) jest.dontMock('../../js/components/box.js');
      }
    }
  );

  test('a late cached initialization cannot certify a superseded owner', async () => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    window.Components = { box: { ensure: () => pending } };
    window.Main = { session: { workspaceState: { activeTabId: 'a' } } };
    require('../../js/main/components.js');
    const result = window.Main.components.ensureComponent('box', { ensureOptions: { tabId: 'a' } });
    window.Main.session.workspaceState.activeTabId = 'b';
    finish(true);
    expect(await result).toBeNull();
  });

  function bootstrapEnsureFixture(ensure) {
    const tab = { id: 'a', type: 'box' };
    const sibling = { id: 'b', type: 'box' };
    const workspaceState = { activeTabId: tab.id, tabs: [tab, sibling] };
    const config = { type: 'box', ensure: jest.fn(ensure) };
    const domControls = {
      createDomHandles: () => ({}), hideWorkspaceElement: jest.fn(),
      markWorkspaceInitialized: jest.fn(), ensureDefaultPayload: jest.fn(),
      getActivationSequence: () => 1, isActivationCurrent: token => token === 1
    };
    window.Main = {
      session: { workspaceState, getActiveTab: () => workspaceState.tabs.find(item => item.id === workspaceState.activeTabId) },
      components: { registry: { box: config } }, domControls,
      previews: {}, sessionActions: {}, tabDrag: {}
    };
    require('../../js/main/bootstrap.js');
    window.Main.bootstrap.init(window.Main);
    return { tab, sibling, config, domControls, workspaceState };
  }

  test.each([
    ['false', () => false], ['null', () => null],
    ['async false', () => Promise.resolve(false)], ['async null', () => Promise.resolve(null)]
  ])('bootstrap initialization refusal (%s) cannot certify a default workspace', async (_label, ensure) => {
    const { domControls } = bootstrapEnsureFixture(ensure);
    await Promise.resolve();
    expect(domControls.markWorkspaceInitialized).not.toHaveBeenCalled();
    expect(domControls.ensureDefaultPayload).not.toHaveBeenCalled();
  });

  test('bootstrap initialization cannot publish a late receipt for a superseded owner', async () => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    const { workspaceState, sibling, domControls } = bootstrapEnsureFixture(() => pending);
    workspaceState.activeTabId = sibling.id;
    finish(true);
    await Promise.resolve();
    expect(domControls.markWorkspaceInitialized).not.toHaveBeenCalled();
    expect(domControls.ensureDefaultPayload).not.toHaveBeenCalled();
  });

  test('bootstrap initialization accepts the current owner and preserves synchronous setup', () => {
    const { tab, config, domControls } = bootstrapEnsureFixture(() => undefined);
    expect(config.ensure).toHaveBeenCalledWith(expect.objectContaining({
      tab, tabId: tab.id, type: tab.type, workspaceActivationToken: 1
    }));
    expect(domControls.markWorkspaceInitialized).toHaveBeenCalledWith('box', { reason: 'bootstrap-active' });
    expect(domControls.ensureDefaultPayload).toHaveBeenCalledTimes(1);
  });

  test('returns loaded component synchronously when present globally', () => {
    if (typeof global.window.Components !== 'object') {
      global.window.Components = {};
    }
    if (typeof global.window.Shared !== 'object') {
      global.window.Shared = { debounceFrame: fn => fn };
    }
    if (typeof global.window.Components !== 'object') {
      global.window.Components = {};
    }
    const component = { ready: true, ensure: jest.fn(() => null) };
    global.window.Components.box = component;
    require('../../js/main/components.js');

    const result = window.Main.components.ensureComponent('box');

    expect(component.ensure).toHaveBeenCalled();
    expect(result).toBe(component);
  });

  test('workspace lifecycle wrapping preserves component deactivation forwarding', () => {
    const deactivateTab = jest.fn(() => true);
    global.window.Components = { roc: { deactivateTab } };
    global.window.Shared = {
      debounceFrame: fn => fn,
      componentLifecycle: {
        register: jest.fn(descriptor => descriptor),
        attachWorkspace: jest.fn(workspace => {
          const originalDeactivate = workspace.deactivateTab;
          workspace.__lifecycleDescriptor = {};
          workspace.deactivateTab = (tab, meta) => originalDeactivate?.(tab, meta);
          return workspace;
        })
      }
    };
    require('../../js/main/components.js');

    const tab = { id: 'roc-a', type: 'roc' };
    window.Main.components.registry.roc.deactivateTab(tab, { reason: 'test-switch' });

    expect(deactivateTab).toHaveBeenCalledWith(tab, { reason: 'test-switch' });
  });

  test('resolves loaded component asynchronously when ensure returns a promise', async () => {
    if (typeof global.window.Components !== 'object') {
      global.window.Components = {};
    }
    if (typeof global.window.Shared !== 'object') {
      global.window.Shared = { debounceFrame: fn => fn };
    }
    const component = { ready: false, ensure: jest.fn(() => Promise.resolve('ok')) };
    global.window.Components.box = component;
    require('../../js/main/components.js');

    const result = window.Main.components.ensureComponent('box');

    expect(result).toBeInstanceOf(Promise);
    const resolved = await result;
    expect(resolved).toBe(component);
    expect(component.ensure).toHaveBeenCalled();
  });

  test('promotes an uninitialized passive ensure to full initialization while preserving draw suppression', () => {
    global.window.Components = {};
    global.window.Shared = { debounceFrame: fn => fn };
    const component = { ready: false, ensure: jest.fn(() => null) };
    global.window.Components.venn = component;
    require('../../js/main/components.js');

    window.Main.components.ensureComponent('venn', {
      ensureOptions: {
        tabId: 'workspace-3',
        passiveControls: true,
        liveDomFastPath: true,
        liveDomReuse: true,
        skipInitialDraw: true,
        suppressDraw: true,
        reason: 'recovery-restore'
      }
    });

    expect(component.ensure).toHaveBeenCalledWith(expect.objectContaining({
      tabId: 'workspace-3',
      passiveControls: false,
      liveDomFastPath: false,
      liveDomReuse: false,
      skipInitialDraw: true,
      suppressDraw: true,
      reason: 'recovery-restore'
    }));
  });

  test('preserves passive projection options for an already initialized component', () => {
    global.window.Components = {};
    global.window.Shared = { debounceFrame: fn => fn };
    const component = { ready: true, ensure: jest.fn(() => null) };
    global.window.Components.pca = component;
    require('../../js/main/components.js');

    window.Main.components.ensureComponent('pca', {
      ensureOptions: {
        tabId: 'workspace-4',
        passiveControls: true,
        liveDomFastPath: true,
        reason: 'tab-switch'
      }
    });

    expect(component.ensure).toHaveBeenCalledWith(expect.objectContaining({
      tabId: 'workspace-4',
      passiveControls: true,
      liveDomFastPath: true,
      reason: 'tab-switch'
    }));
  });

  test('registry publication validators scope checks to the primary graph surface', () => {
    const hasRenderableGraphContent = jest.fn(() => false);
    const pcaHasRenderedGraph = jest.fn(() => false);
    global.window.Components = {};
    global.window.Components.pca = { hasRenderedGraph: pcaHasRenderedGraph };
    global.window.Shared = {
      debounceFrame: fn => fn,
      componentLifecycle: { hasRenderableGraphContent }
    };
    require('../../js/main/components.js');
    const root = document.createElement('div');

    expect(window.Main.components.registry.pca.hasRenderedGraph({ root })).toBe(false);
    expect(pcaHasRenderedGraph).toHaveBeenCalledWith({ root });

    expect(window.Main.components.registry.line.hasRenderedGraph({ root, tabId: 'workspace-4' })).toBe(false);
    expect(hasRenderableGraphContent).toHaveBeenLastCalledWith(root, {
      selectors: ['#linePlot'],
      contentSelectors: ['#lineSvg [data-series]', 'canvas'],
      allowText: false,
      owner: { tabId: 'workspace-4', component: 'line' }
    });

    expect(window.Main.components.registry.heatmap.hasRenderedGraph({ root })).toBe(false);
    expect(hasRenderableGraphContent).toHaveBeenLastCalledWith(root, {
      selectors: ['#heatmapSvg'],
      contentSelectors: [
        '[data-export-layer="heatmap-cells"] rect:not([data-heatmap-cell-hit-layer])',
        '[data-export-layer="heatmap-cells"] path[data-heatmap-vector-cell-bucket]',
        '[data-export-layer="heatmap-cells"] [data-heatmap-cell-value]',
        '[data-export-layer="heatmap-cells"] canvas',
        '[data-export-layer="heatmap-cells"] img[data-graphitix-render-cache-canvas-bitmap="true"]',
        '[data-export-layer="heatmap-cells"] img[data-graphitix-render-cache-canvas-restored="true"]',
        '[data-export-layer="heatmap-cells"] image[data-heatmap-raster-export="1"]'
      ],
      allowText: false
    });
  });

  test('every workspace distinguishes structural table state from renderable graph data', () => {
    global.window.Components = {};
    global.window.Shared = { debounceFrame: fn => fn };
    require('../../js/main/components.js');

    const structuralOnlyPayloads = {
      venn: { type: 'venn', data: { listA: '', listB: '', listC: '' } },
      box: {
        type: 'box',
        data: [['Group', 'Control', ''], ['Condition', 'A', 'B'], ['', '', '']],
        config: { tableFormat: 'grouped' }
      },
      scatter: { type: 'scatter', data: [['Label', 'X', 'Y'], ['', '', '']], config: {} },
      pca: {
        type: 'pca',
        data: [['Label point', 'No', 'No'], ['Group', 'A', 'A'], ['Sample', 'S1', 'S2'], ['', '', '']],
        config: { tableFormat: 'grouped' }
      },
      line: { type: 'line', data: [['Group', 'A', 'A'], ['X', 'Y1', 'Y2'], ['', '', '']], config: { tableFormat: 'grouped' } },
      heatmap: { type: 'heatmap', data: [['', 'A'], ['Gene', '']], config: {} },
      surface: { type: 'surface', data: [['X', 'Y', 'Z'], ['', '', '']], config: {} },
      roc: { type: 'roc', data: [['Class', 'Score'], ['', '']], config: {} },
      survival: { type: 'survival', data: [['Group', 'Time', 'Event'], ['', '', '']], config: {} },
      hist: { type: 'hist', data: [['Value'], ['']], config: {} },
      pie: { type: 'pie', data: [['Label', 'Value'], ['', '']], config: {} }
    };

    Object.entries(structuralOnlyPayloads).forEach(([type, payload]) => {
      const workspace = window.Main.components.registry[type];
      expect(typeof workspace.hasRenderablePayload).toBe('function');
      expect(workspace.hasRenderablePayload(payload, { tab: { id: `${type}-empty`, type, payload } })).toBe(false);
    });

    const renderablePayloads = {
      venn: { type: 'venn', data: { listA: 'A\nB', listB: 'B\nC', listC: '' } },
      box: { type: 'box', data: [['Group', 'Control', ''], ['Condition', 'A', 'B'], ['', 1.2, 3.4]], config: { tableFormat: 'grouped' } },
      scatter: { type: 'scatter', data: [['Label', 'X', 'Y'], ['A', 1, 2]], config: {} },
      pca: { type: 'pca', data: [['Label point', 'No', 'No'], ['Variable', 'A', 'B'], ['V1', 1, 2], ['V2', 2, 3]], config: {} },
      line: { type: 'line', data: [['X', 'Y'], [1, 2]], config: {} },
      heatmap: { type: 'heatmap', data: [['', 'A'], ['Gene', 2]], config: {} },
      surface: { type: 'surface', data: [['X', 'Y', 'Z'], [1, 2, 3]], config: {} },
      roc: { type: 'roc', data: [['Class', 'Score'], ['Control', 0.1], ['Case', 0.9]], config: {} },
      survival: { type: 'survival', data: [['Group', 'Time', 'Event'], ['A', 12, 1]], config: {} },
      hist: { type: 'hist', data: [['Value'], [4]], config: {} },
      pie: { type: 'pie', data: [['Label', 'Value'], ['A', 5]], config: {} }
    };
    Object.entries(renderablePayloads).forEach(([type, payload]) => {
      expect(window.Main.components.registry[type].hasRenderablePayload(payload)).toBe(true);
    });

    expect(window.Main.components.registry.box.hasRenderablePayload({
      ...renderablePayloads.box,
      exclusions: { rows: [2], cols: [], cells: [] }
    })).toBe(false);
  });

  test('compatibility fallbacks do not advertise persistence capabilities', () => {
    global.window.Components = {};
    global.window.Shared = { debounceFrame: fn => fn };
    const component = { ready: true, ensure: jest.fn(() => null) };
    global.window.Components.box = component;
    require('../../js/main/components.js');

    window.Main.components.ensureComponent('box');

    expect(typeof component.captureRuntimeState).toBe('function');
    expect(component.captureRuntimeState.__graphitixLifecycleFallback).toBe(true);
    expect(window.Main.components.getLifecycleCapabilities('box').captureRuntimeState).toBe(false);
    expect(window.Main.components.registry.box.__lifecycleContract.captureRuntimeState).toBe(false);
  });

  test('declared component persistence hooks are published as capabilities', () => {
    global.window.Components = {};
    global.window.Shared = { debounceFrame: fn => fn };
    const component = {
      ready: true,
      ensure: jest.fn(() => null),
      captureRuntimeState: jest.fn(() => ({ ready: true })),
      applyRuntimeState: jest.fn(() => true),
      isRenderCacheCurrent: jest.fn(() => false)
    };
    global.window.Components.box = component;
    require('../../js/main/components.js');

    window.Main.components.ensureComponent('box');

    const capabilities = window.Main.components.getLifecycleCapabilities('box');
    expect(capabilities.captureRuntimeState).toBe(true);
    expect(capabilities.applyRuntimeState).toBe(true);
    expect(capabilities.isRenderCacheCurrent).toBe(true);
    expect(window.Main.components.registry.box.__lifecycleContract.captureRuntimeState).toBe(true);
    expect(window.Main.components.registry.box.__lifecycleContract.applyRuntimeState).toBe(true);
    expect(window.Main.components.registry.box.__lifecycleContract.isRenderCacheCurrent).toBe(true);
    expect(window.Main.components.registry.box.isRenderCacheCurrent({ tabId: 'box-a' })).toBe(false);
    expect(component.isRenderCacheCurrent).toHaveBeenCalledWith(expect.objectContaining({
      tabId: 'box-a',
      componentKey: 'box',
      type: 'box'
    }));
  });

  test('Heatmap registry draw delegates directly to its owner-scoped draw cycle', () => {
    const draw = jest.fn();
    const buildSessionMeta = jest.fn((componentKey, options) => ({
      tabId: options.tabId,
      sessionGeneration: 7,
      componentKey
    }));
    global.window.Components = { heatmap: { ready: true, draw } };
    global.window.Shared = {
      debounceFrame: fn => fn,
      componentLifecycle: {
        createTabScopedFrameDebouncer: (_owner, _key, fn) => fn,
        shouldSuppressDraw: jest.fn(() => false),
        emitLifecycleEvent: jest.fn()
      },
      workspaceTabs: {
        buildSessionMeta,
        isSessionMetaCurrent: jest.fn(() => true),
        createTabScopedScheduler: jest.fn(config => options => {
          const meta = buildSessionMeta(config.componentKey, options);
          return config.scheduleRaw({
            ...options,
            sessionGeneration: meta.sessionGeneration,
            __workspaceSessionMeta: meta
          });
        })
      }
    };
    require('../../js/main/components.js');

    window.Main.components.registry.heatmap.draw({
      tabId: 'workspace-heavy-heatmap',
      force: true,
      forceDraw: true,
      reason: 'workspace-draw-fallback'
    });

    expect(buildSessionMeta).not.toHaveBeenCalled();
    expect(window.Shared.workspaceTabs.isSessionMetaCurrent).not.toHaveBeenCalled();
    expect(draw).toHaveBeenCalledWith(expect.objectContaining({
      tabId: 'workspace-heavy-heatmap',
      forceDraw: true,
      reason: 'workspace-draw-fallback'
    }));
  });


});
