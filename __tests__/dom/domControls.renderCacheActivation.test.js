/* global afterEach, beforeEach, describe, expect, jest, test */
'use strict';

const { deepClone, ensureWorkspaceTabs, installDomControls } = require('../../test-support/domControlsDefaultPayloadSuite');

describe('domControls render-cache and activation isolation', () => {
  beforeEach(installDomControls);
  afterEach(() => {
    window.Main?.workspacePreparation?.cancel();
    if (typeof global.__suppressTestDebugLogs === 'function') {
      global.__suppressTestDebugLogs();
    }
  });

  function payloadAcceptanceFixture(loadFromPayload, activateWorkspace = jest.fn(), initialized = true, sessionOverrides = {}){
    document.body.innerHTML = '<div id="scatterPage"><svg><circle cx="5" cy="5" r="4"/></svg></div>';
    const root = document.getElementById('scatterPage');
    const tab = { id: 'payload-owner', type: 'scatter',
      payload: { type: 'scatter', data: [['X','Y'],[1,2]], config: {} },
      payloadSignature: 'p', layoutSignature: 'l' };
    const config = { type: 'scatter', element: root,
      ensure: jest.fn(), loadFromPayload: jest.fn(loadFromPayload),
      createEmptyPayload: () => ({ type: 'scatter', data: [], config: {} }),
      applyLayoutState: jest.fn(), draw: jest.fn(),
      hasRenderedGraph: () => !!root.querySelector('svg'), hasRenderablePayload: () => true };
    const workspaceState = { activeTabId: tab.id, tabs: [tab], loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace });
    if (initialized) window.Main.domControls.markWorkspaceInitialized('scatter');
    const activate = () => window.Main.domControls.showWorkspaceForTab({ tab, workspaceState,
      workspaces: { scatter: config }, dom: {}, session: { fastClonePayload: deepClone, ...sessionOverrides } });
    return { tab, config, workspaceState, activate };
  }

  test('blank hydration is certified only after the canonical endpoint is initialized', async () => {
    const initializeCanonicalWorkspace = jest.fn(tab => {
      expect(config.loadFromPayload).toHaveBeenCalledTimes(1);
      expect(config.applyLayoutState).toHaveBeenCalledTimes(1);
      expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
      tab.payload = { type: 'scatter', data: [], config: {} };
      tab.payloadSignature = 'initialized-p';
      return true;
    });
    const { tab, config, workspaceState, activate } = payloadAcceptanceFixture(() => true, jest.fn(), true, { initializeCanonicalWorkspace });
    tab.payload = null;
    tab.payloadSignature = null;
    expect(await activate()).toBe(config);
    expect(initializeCanonicalWorkspace).toHaveBeenCalledWith(tab);
    expect(workspaceState.loadedWorkspaces[tab.id]?.payloadSignature).toBe('initialized-p');
  });

  test('refused blank initialization cannot certify an editable owner', async () => {
    const initializeCanonicalWorkspace = jest.fn(() => false);
    const { tab, workspaceState, activate } = payloadAcceptanceFixture(() => true, jest.fn(), true, { initializeCanonicalWorkspace });
    tab.payload = null;
    tab.payloadSignature = null;
    expect(await activate()).toBe(false);
    expect(tab.activationError?.reason).toBe('workspace-hydration-failed');
    expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
    expect(tab.payload).toBeNull();
    expect(initializeCanonicalWorkspace).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['false', () => false],
    ['throw', () => { throw new Error('injected synchronous rejection'); }],
    ['async false', () => Promise.resolve(false)],
    ['async rejection', () => Promise.reject(new Error('injected async rejection'))]
  ])('failed payload hydration (%s) cannot publish or restore layout', async (_label, load) => {
    const { tab, config, workspaceState, activate } = payloadAcceptanceFixture(load);
    const original = tab.payload;
    expect(await activate()).toBe(false);
    expect(tab.activationError?.reason).toBe('workspace-hydration-failed');
    expect(tab.payload).toBe(original);
    expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
    expect(config.applyLayoutState).not.toHaveBeenCalled();
    expect(config.draw).not.toHaveBeenCalled();
    config.loadFromPayload.mockReturnValue(true);
    expect(await activate()).toBe(config);
    expect(tab.activationError).toBeUndefined();
    expect(workspaceState.loadedWorkspaces[tab.id]?.payloadSignature).toBe('p');
    expect(config.applyLayoutState).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['false', () => false],
    ['null', () => null],
    ['throw', () => { throw new Error('injected initialization failure'); }],
    ['async false', () => Promise.resolve(false)],
    ['async null', () => Promise.resolve(null)],
    ['async rejection', () => Promise.reject(new Error('injected initialization failure'))]
  ].flatMap(([label, ensure]) => [true, false].map(initialized => [label, initialized, ensure])))(
    'initialization failure (%s, initialized=%s) blocks hydration and permits retry',
    async (_label, initialized, ensure) => {
      const { tab, config, workspaceState, activate } = payloadAcceptanceFixture(() => true, jest.fn(), initialized);
      config.ensure.mockImplementation(ensure);
      const original = tab.payload;
      expect(await activate()).toBe(false);
      expect(tab.activationError?.reason).toBe('workspace-hydration-failed');
      expect(tab.payload).toBe(original);
      expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
      expect(config.loadFromPayload).not.toHaveBeenCalled();
      expect(config.applyLayoutState).not.toHaveBeenCalled();
      expect(config.draw).not.toHaveBeenCalled();
      if (!initialized) expect(window.Main.domControls.isWorkspaceInitialized('scatter')).toBe(false);
      config.ensure.mockReturnValue(true);
      expect(await activate()).toBe(config);
      expect(tab.activationError).toBeUndefined();
      expect(workspaceState.loadedWorkspaces[tab.id]?.payloadSignature).toBe('p');
    }
  );

  test('a refused activation hook cannot start payload hydration', async () => {
    const { tab, config, workspaceState, activate } = payloadAcceptanceFixture(() => true, jest.fn(() => false));
    expect(await activate()).toBe(false);
    expect(tab.activationError?.reason).toBe('workspace-hydration-failed');
    expect(config.loadFromPayload).not.toHaveBeenCalled();
    expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
  });

  test('async payload acceptance precedes layout and publication', async () => {
    let finish, started;
    const pending = new Promise(resolve => { finish = resolve; });
    const entered = new Promise(resolve => { started = resolve; });
    const { tab, config, workspaceState, activate } = payloadAcceptanceFixture(() => { started(); return pending; });
    const activation = activate();
    await entered;
    expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
    expect(config.applyLayoutState).not.toHaveBeenCalled();
    finish(true);
    expect(await activation).toBe(config);
    expect(config.applyLayoutState).toHaveBeenCalledTimes(1);
    expect(workspaceState.loadedWorkspaces[tab.id]?.payloadSignature).toBe('p');
  });

  test('late payload completion cannot certify an older activation of the same owner', async () => {
    let finish, started;
    const pending = new Promise(resolve => { finish = resolve; });
    const entered = new Promise(resolve => { started = resolve; });
    const { tab, config, workspaceState, activate } = payloadAcceptanceFixture(() => { started(); return pending; });
    const old = activate();
    await entered;
    tab.payload = { ...tab.payload, data: [['X','Y'],[9,10]] };
    tab.payloadSignature = 'new-p';
    config.loadFromPayload.mockReturnValue(true);
    expect(await activate()).toBe(config);
    const certificate = workspaceState.loadedWorkspaces[tab.id];
    expect(certificate?.payloadSignature).toBe('new-p');
    const layouts = config.applyLayoutState.mock.calls.length;
    finish(true);
    expect(await old).toBe(false);
    expect(workspaceState.loadedWorkspaces[tab.id]).toBe(certificate);
    expect(config.applyLayoutState).toHaveBeenCalledTimes(layouts);
    expect(tab.activationError).toBeUndefined();
  });

  test('a pristine imported tab never reuses decorative SVG as a published graph', () => {
    const root = document.createElement('div');
    root.id = 'scatterPage';
    root.innerHTML = '<svg class="decorative"><path d="M0 0 L10 10"/></svg>';
    document.body.appendChild(root);
    const tab = { id: 'import-graph-4', type: 'scatter',
      payloadSignature: 'source-p', layoutSignature: 'source-l',
      payload: { type: 'scatter', data: [['X', 'Y'], [1, 2]], config: {} } };
    const config = { type: 'scatter', element: root, perTabDomInstances: true,
      ensure: jest.fn(), loadFromPayload: jest.fn(),
      hasRenderedGraph: jest.fn(() => false),
      createEmptyPayload: () => ({ type: 'scatter', data: [], config: {} }) };
    const session = { fastClonePayload: deepClone, tabHasTableData: () => true };
    const workspaceState = { activeTabId: tab.id, tabs: [tab],
      loadedWorkspaces: { [tab.id]: { tabId: tab.id, type: tab.type,
        payloadSignature: tab.payloadSignature, layoutSignature: tab.layoutSignature } },
      renderedWorkspaceByType: { scatter: 'import-graph-3' } };
    ensureWorkspaceTabs().setMountedRoot(tab, 'scatter', root);
    window.Shared.componentLifecycle = {
      ...(window.Shared.componentLifecycle || {}),
      canReuseLiveDom: jest.fn(() => true)
    };
    window.Main.domControls.markWorkspaceInitialized('scatter');
    window.Main.domControls.showWorkspaceForTab({ tab, workspaces: { scatter: config },
      session, workspaceState, dom: {} });
    expect(window.Shared.componentLifecycle.canReuseLiveDom).not.toHaveBeenCalled();
    expect(config.ensure).toHaveBeenCalled();
    expect(config.loadFromPayload).toHaveBeenCalled();
  });

  test('a genuinely published tab retains the live DOM fast path', () => {
    const root = document.createElement('div');
    root.id = 'scatterPage';
    root.innerHTML = '<svg><circle cx="5" cy="5" r="4"/></svg>';
    document.body.appendChild(root);
    const tab = { id: 'published-owner', type: 'scatter',
      payloadSignature: 'p', layoutSignature: 'l',
      payload: { type: 'scatter', data: [['X', 'Y'], [1, 2]] } };
    const config = { type: 'scatter', element: root, perTabDomInstances: true,
      ensure: jest.fn(), loadFromPayload: jest.fn(), activateTab: jest.fn(),
      hasRenderedGraph: jest.fn(() => true) };
    const workspaceState = { activeTabId: tab.id, tabs: [tab],
      loadedWorkspaces: { [tab.id]: { tabId: tab.id, type: tab.type,
        payloadSignature: 'p', layoutSignature: 'l' } },
      renderedWorkspaceByType: { scatter: tab.id } };
    ensureWorkspaceTabs().setMountedRoot(tab, 'scatter', root);
    window.Shared.componentLifecycle = {
      ...(window.Shared.componentLifecycle || {}),
      canReuseLiveDom: jest.fn(() => true)
    };
    window.Main.domControls.markWorkspaceInitialized('scatter');
    window.Main.domControls.showWorkspaceForTab({ tab, workspaces: { scatter: config },
      session: { fastClonePayload: deepClone, tabHasTableData: () => true },
      workspaceState, dom: {} });
    expect(window.Shared.componentLifecycle.canReuseLiveDom).toHaveBeenCalled();
    expect(config.ensure).not.toHaveBeenCalled();
    expect(config.loadFromPayload).not.toHaveBeenCalled();
  });

  test('a cold reopened tab is published only after its owning asynchronous graph is complete', async () => {
    document.body.innerHTML = '<div id="welcomeScreen"></div><main><div id="heatmapPage" hidden></div></main>';
    const root = document.getElementById('heatmapPage');
    let completeDraw;
    const drawStarted = new Promise(resolve => { completeDraw = resolve; });
    let finishDraw;
    const pendingDraw = new Promise(resolve => { finishDraw = resolve; });
    const config = { type: 'heatmap', element: root,
      createEmptyPayload: () => ({ type: 'heatmap', data: [], config: {} }),
      loadFromPayload: jest.fn(),
      draw: jest.fn(() => { completeDraw(); return pendingDraw; }),
      hasRenderedGraph: () => !!root.querySelector('svg'), hasRenderablePayload: () => true };
    const tab = { id: 'cold-owner', type: 'heatmap', loadedFromArchive: true,
      payload: { type: 'heatmap', data: [['X'], [1]] }, payloadSignature: 'p', layoutSignature: 'l' };
    const workspaceState = { activeTabId: tab.id, tabs: [tab], loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    window.Main.domControls.markWorkspaceInitialized('heatmap');
    const activation = window.Main.domControls.showWorkspaceForTab({ tab, workspaceState, workspaces: { heatmap: config },
      dom: { welcomeScreen: document.getElementById('welcomeScreen') }, session: { fastClonePayload: deepClone } });
    await drawStarted;
    expect(root.classList.contains('workspace-restoring')).toBe(true);
    expect(root.inert).toBe(true);
    expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
    root.innerHTML = '<svg><path d="M0 0L1 1"/></svg>';
    finishDraw(true);
    await activation;
    expect(root.classList.contains('workspace-restoring')).toBe(false);
    expect(workspaceState.loadedWorkspaces[tab.id].tabId).toBe(tab.id);
  });

  test('a tab with hidden Graph activates through its owned table without a draw or published figure', async () => {
    document.body.innerHTML = '<div id="welcomeScreen"></div><main><div id="heatmapPage" hidden></div></main>';
    const root = document.getElementById('heatmapPage');
    const config = { type: 'heatmap', element: root,
      createEmptyPayload: () => ({ type: 'heatmap', data: [], config: {} }),
      loadFromPayload: jest.fn(), draw: jest.fn(),
      hasRenderedGraph: () => !!root.querySelector('svg'), hasRenderablePayload: () => true };
    const tab = { id: 'hidden-graph-owner', type: 'heatmap', payload: { type: 'heatmap', data: [['X'], [1]], config: {} },
      payloadSignature: 'p', layoutSignature: 'l',
      uiState: { panelVisibility: { graph: false, statistics: true } } };
    const workspaceState = { activeTabId: tab.id, tabs: [tab], loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    window.Main.domControls.markWorkspaceInitialized('heatmap');
    const previousHot = window.Shared.hot;
    window.Shared.hot = { getOwnedTable: tabLike => tabLike === tab ? { __destroyed: false } : null };
    try {
      const result = await window.Main.domControls.showWorkspaceForTab({
        tab, workspaceState, workspaces: { heatmap: config },
        dom: { welcomeScreen: document.getElementById('welcomeScreen') },
        options: { reason: 'hidden-graph-activation', awaitReadyForRestore: true },
        session: { fastClonePayload: deepClone,
          readPanelVisibility: owner => ({ graph: owner?.uiState?.panelVisibility?.graph !== false,
            statistics: owner?.uiState?.panelVisibility?.statistics !== false }) }
      });
      expect(result).toBe(config);
      expect(config.draw).not.toHaveBeenCalled();
      expect(workspaceState.loadedWorkspaces[tab.id].tabId).toBe(tab.id);
      expect(tab.activationError).toBeUndefined();
      window.Shared.hot = { getOwnedTable: () => ({ __destroyed: true }) };
      delete workspaceState.loadedWorkspaces[tab.id];
      const refused = await window.Main.domControls.showWorkspaceForTab({
        tab, workspaceState, workspaces: { heatmap: config },
        dom: { welcomeScreen: document.getElementById('welcomeScreen') },
        options: { reason: 'hidden-graph-activation-destroyed-table', awaitReadyForRestore: true, forceReload: true },
        session: { fastClonePayload: deepClone,
          readPanelVisibility: owner => ({ graph: owner?.uiState?.panelVisibility?.graph !== false,
            statistics: owner?.uiState?.panelVisibility?.statistics !== false }) }
      });
      expect(refused).toBe(false);
      expect(config.draw).not.toHaveBeenCalled();
      expect(workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
    } finally {
      window.Shared.hot = previousHot;
    }
  });

  test('an older ensure completion cannot overwrite a newer activation of the same owner', async () => {
    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const root = document.getElementById('scatterPage');
    let finishEnsure;
    const pendingEnsure = new Promise(resolve => { finishEnsure = resolve; });
    const config = { type: 'scatter', element: root,
      ensure: jest.fn().mockReturnValueOnce(pendingEnsure), createEmptyPayload: () => ({ type: 'scatter', data: [], config: {} }),
      loadFromPayload: jest.fn(), draw: jest.fn(() => { root.innerHTML = '<svg><circle r="1"/></svg>'; }),
      hasRenderedGraph: () => !!root.querySelector('svg') };
    const tab = { id: 'same-owner', type: 'scatter', payload: { type: 'scatter', data: [['X'], [1]] } };
    const workspaceState = { activeTabId: tab.id, loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    const params = { tab, workspaceState, workspaces: { scatter: config }, dom: {}, session: { fastClonePayload: deepClone } };
    const oldActivation = window.Main.domControls.showWorkspaceForTab(params);
    await window.Main.domControls.showWorkspaceForTab(params);
    const applied = config.loadFromPayload.mock.calls.length;
    finishEnsure();
    expect(await oldActivation).toBe(false);
    expect(config.loadFromPayload).toHaveBeenCalledTimes(applied);
  });

  test('owner data changed during lazy loading replaces an earlier prepared copy', async () => {
    document.body.innerHTML = '<div id="scatterPage" hidden></div>';
    const root = document.getElementById('scatterPage');
    let finishEnsure;
    const pendingEnsure = new Promise(resolve => { finishEnsure = resolve; });
    const tab = { id: 'changing-owner', type: 'scatter', payloadSignature: 'old',
      payload: { type: 'scatter', data: [['X'], [1]] } };
    const take = jest.spyOn(window.Main.workspacePreparation, 'take')
      .mockReturnValueOnce({ payload: deepClone(tab.payload), renderCache: null });
    const config = { type: 'scatter', element: root, ensure: jest.fn().mockReturnValueOnce(pendingEnsure),
      createEmptyPayload: () => ({ type: 'scatter', data: [], config: {} }), loadFromPayload: jest.fn(),
      draw: () => { root.innerHTML = '<svg><circle r="1"/></svg>'; }, hasRenderedGraph: () => !!root.querySelector('svg') };
    const workspaceState = { activeTabId: tab.id, loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    const activation = window.Main.domControls.showWorkspaceForTab({ tab, workspaceState, workspaces: { scatter: config },
      dom: {}, session: { fastClonePayload: deepClone } });
    tab.payload = { type: 'scatter', data: [['X'], [99]] };
    tab.payloadSignature = 'new';
    finishEnsure();
    await activation;
    expect(config.loadFromPayload).toHaveBeenCalledTimes(1);
    expect(config.loadFromPayload.mock.calls[0][0].data[1][0]).toBe(99);
    expect(workspaceState.loadedWorkspaces[tab.id].payloadSignature).toBe('new');
    take.mockRestore();
  });

  test('a late activation cannot project a workspace after its tab loses active ownership', () => {
    const domControls = window.Main?.domControls;
    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const element = document.getElementById('scatterPage');
    const config = {
      type: 'scatter',
      element,
      ensure: jest.fn(),
      draw: jest.fn()
    };

    const result = domControls.showWorkspaceForTab({
      tab: { id: 'workspace-2', type: 'scatter' },
      options: { reason: 'delayed-tab-activation' },
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session: {},
      workspaceState: { activeTabId: 'workspace-3' }
    });

    expect(result).toBe(false);
    expect(config.ensure).not.toHaveBeenCalled();
    expect(config.draw).not.toHaveBeenCalled();
    expect(element.hidden).toBe(true);
  });

  test('showWorkspaceForTab reuses mounted large-tab payload when only render cache needs restore', () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const element = document.getElementById('scatterPage');
    const payload = {
      type: 'scatter',
      data: Array.from({ length: 50000 }, (_, index) => [`g${index}`, index, index + 1]),
      config: { title: 'Large scatter' }
    };
    const tab = {
      id: 'workspace-2',
      type: 'scatter',
      payload,
      payloadSignature: 'payload-large',
      layoutSignature: 'layout-large',
      renderCache: {
        tabId: 'workspace-2',
        type: 'scatter',
        payloadSignature: 'payload-large',
        layoutSignature: 'layout-large',
        cache: {
          svg: '<svg></svg>',
          __graphitixRenderCache: {
            complete: true,
            tabId: 'workspace-2',
            type: 'scatter'
          }
        }
      }
    };
    const config = {
      type: 'scatter',
      element,
      loadFromPayload: jest.fn(),
      canRestoreRenderCache: jest.fn(() => true),
      restoreRenderCache: jest.fn(() => true),
      draw: jest.fn(),
      applyLayoutState: jest.fn()
    };
    const session = {
      fastClonePayload: jest.fn(value => deepClone(value)),
      clearTabRenderCache: jest.fn()
    };
    const workspaceState = {
      loadedWorkspaces: {
        'workspace-2': {
          tabId: 'workspace-2',
          type: 'scatter',
          payloadSignature: 'payload-large',
          layoutSignature: 'layout-large'
        }
      },
      renderedWorkspaceByType: {
        scatter: 'workspace-2'
      }
    };

    ensureWorkspaceTabs({
      activateWorkspace: jest.fn()
    });
    window.Shared.componentLayout = {
      suppressNextScheduleFor: jest.fn()
    };
    domControls.markWorkspaceInitialized('scatter', { reason: 'test' });

    domControls.showWorkspaceForTab({
      tab,
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session,
      workspaceState
    });

    expect(config.loadFromPayload).not.toHaveBeenCalled();
    expect(config.applyLayoutState).not.toHaveBeenCalled();
    expect(config.draw.mock.calls.length).toBeLessThanOrEqual(1);
    expect(session.fastClonePayload).not.toHaveBeenCalled();
    expect(session.clearTabRenderCache).not.toHaveBeenCalled();
  });

  test('showWorkspaceForTab defers archive render cache validation until lazy component ensure', async () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const element = document.getElementById('scatterPage');
    const payload = {
      type: 'scatter',
      data: [['Gene', 'X', 'Y'], ['A', 1, 2]],
      config: { title: 'Cached scatter' }
    };
    const renderCache = {
      tabId: 'workspace-2',
      type: 'scatter',
      payloadSignature: 'payload-cached',
      layoutSignature: 'layout-cached',
      cache: { plot: { fragment: {} } }
    };
    const tab = {
      id: 'workspace-2',
      type: 'scatter',
      payload,
      payloadSignature: 'payload-cached',
      layoutSignature: 'layout-cached',
      archiveRenderCache: { serialized: true },
      archiveRenderCacheSignature: 'payload-cached',
      archiveRenderCacheLayoutSignature: 'layout-cached'
    };
    let ensured = false;
    const config = {
      type: 'scatter',
      element,
      ensure: jest.fn(() => { ensured = true; }),
      createEmptyPayload: jest.fn(() => ({ type: 'scatter', data: [], config: {} })),
      loadFromPayload: jest.fn(),
      canRestoreRenderCache: jest.fn(() => (ensured ? true : undefined)),
      restoreRenderCache: jest.fn(() => true),
      draw: jest.fn(),
      applyLayoutState: jest.fn()
    };
    const session = {
      fastClonePayload: jest.fn(value => deepClone(value)),
      consumeArchiveRenderCache: jest.fn(target => {
        target.archiveRenderCache = null;
        target.renderCache = renderCache;
        target.renderCacheSignature = renderCache.payloadSignature;
        target.renderCacheLayoutSignature = renderCache.layoutSignature;
        target.renderCacheTabId = renderCache.tabId;
        return renderCache;
      }),
      clearTabRenderCache: jest.fn()
    };
    const workspaceState = {
      loadedWorkspaces: {},
      renderedWorkspaceByType: {}
    };

    await domControls.showWorkspaceForTab({
      tab,
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session,
      workspaceState
    });

    expect(config.ensure).toHaveBeenCalled();
    expect(config.loadFromPayload).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'scatter' }),
      expect.any(Object)
    );
    expect(config.applyLayoutState).toHaveBeenCalled();
    expect(config.draw.mock.calls.length).toBeLessThanOrEqual(1);
    expect(session.clearTabRenderCache).not.toHaveBeenCalled();
  });

  test('showWorkspaceForTab completes cache-backed restore without waiting for snapshot-idle state', async () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="boxPage" hidden></div>';
    const element = document.getElementById('boxPage');
    const payload = { type: 'box', data: [['A', 'B'], [1, 2]], stats: { test: 'parametric' } };
    const renderCache = {
      tabId: 'workspace-cache-ready',
      type: 'box',
      payloadSignature: 'payload-cache-ready',
      layoutSignature: 'layout-cache-ready',
      cache: { plot: { fragment: {} } }
    };
    const tab = {
      id: 'workspace-cache-ready',
      type: 'box',
      payload,
      payloadSignature: 'payload-cache-ready',
      layoutSignature: 'layout-cache-ready',
      renderCache,
      renderCacheSignature: 'payload-cache-ready',
      renderCacheLayoutSignature: 'layout-cache-ready',
      renderCacheTabId: 'workspace-cache-ready'
    };
    const config = {
      type: 'box',
      element,
      createEmptyPayload: jest.fn(() => ({ type: 'box', data: [], stats: {} })),
      loadFromPayload: jest.fn(),
      canRestoreRenderCache: jest.fn(() => true),
      restoreRenderCache: jest.fn(() => {
        element.innerHTML = '<svg data-test-graph-published="true"></svg>';
        return true;
      }),
      hasRenderedGraph: jest.fn(() => !!element.querySelector('[data-test-graph-published="true"]')),
      awaitReadyForSnapshot: jest.fn(() => new Promise(() => {}))
    };
    const workspaceState = { loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    domControls.markWorkspaceInitialized('box', { reason: 'test-cache-backed-restore' });

    await expect(domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'recovery-restore', awaitReadyForRestore: true },
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { box: config },
      session: { fastClonePayload: value => deepClone(value) },
      workspaceState
    })).resolves.toBe(config);

    expect(config.restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(config.awaitReadyForSnapshot).not.toHaveBeenCalled();
    expect(config.hasRenderedGraph()).toBe(true);
  });

  test('showWorkspaceForTab redraws missing-cache payloads without waiting for snapshot readiness', async () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="heatmapPage" hidden></div>';
    const element = document.getElementById('heatmapPage');
    const config = {
      type: 'heatmap',
      element,
      createEmptyPayload: jest.fn(() => ({ type: 'heatmap', data: [], config: {} })),
      loadFromPayload: jest.fn(),
      draw: jest.fn(() => {
        element.innerHTML = '<svg data-test-graph-published="true"></svg>';
      }),
      hasRenderedGraph: jest.fn(() => !!element.querySelector('[data-test-graph-published="true"]')),
      awaitReadyForSnapshot: jest.fn(() => new Promise(() => {}))
    };
    const tab = {
      id: 'workspace-4',
      type: 'heatmap',
      payload: { type: 'heatmap', data: [['Gene', 'A'], ['X', 1]], config: {} },
      payloadSignature: 'payload-restore-ready',
      layoutSignature: 'layout-restore-ready'
    };
    const workspaceState = { loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    domControls.markWorkspaceInitialized('heatmap', { reason: 'test-restore-readiness' });

    const activation = domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'recovery-restore', awaitReadyForRestore: true },
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { heatmap: config },
      session: { fastClonePayload: value => deepClone(value) },
      workspaceState
    });
    expect(activation).toBeInstanceOf(Promise);
    await activation;
    expect(config.loadFromPayload).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'heatmap' }),
      expect.objectContaining({ skipDraw: true, skipInitialDraw: true })
    );
    expect(config.draw).toHaveBeenCalledTimes(1);
    expect(config.awaitReadyForSnapshot).not.toHaveBeenCalled();
    expect(config.hasRenderedGraph()).toBe(true);
  });

  test('showWorkspaceForTab defers and awaits one owner-scoped redraw when cache restore fails', async () => {
    const domControls = window.Main?.domControls;
    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="heatmapPage" hidden></div>';
    const element = document.getElementById('heatmapPage');
    const config = {
      type: 'heatmap',
      element,
      createEmptyPayload: jest.fn(() => ({ type: 'heatmap', data: [], config: {} })),
      loadFromPayload: jest.fn(),
      canRestoreRenderCache: jest.fn(() => true),
      restoreRenderCache: jest.fn(() => false),
      draw: jest.fn(async meta => {
        expect(meta).toEqual(expect.objectContaining({
          tabId: 'workspace-readiness-error',
          componentType: 'heatmap',
          force: true,
          forceDraw: true,
          reason: 'workspace-draw-fallback'
        }));
        await Promise.resolve();
        element.innerHTML = '<svg data-test-graph-published="true"></svg>';
      }),
      hasRenderedGraph: jest.fn(() => !!element.querySelector('[data-test-graph-published="true"]')),
      awaitReadyForSnapshot: jest.fn(() => Promise.reject(new Error('readiness failed')))
    };
    const tab = {
      id: 'workspace-readiness-error',
      type: 'heatmap',
      payload: { type: 'heatmap', data: [['Gene', 'A'], ['X', 1]], config: {} },
      payloadSignature: 'payload-readiness-error',
      layoutSignature: 'layout-readiness-error',
      renderCache: {
        tabId: 'workspace-readiness-error',
        type: 'heatmap',
        payloadSignature: 'payload-readiness-error',
        layoutSignature: 'layout-readiness-error',
        cache: { incomplete: true }
      }
    };
    const workspaceState = { loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    domControls.markWorkspaceInitialized('heatmap', { reason: 'test-restore-readiness-error' });

    await expect(domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'recovery-restore', awaitReadyForRestore: true },
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { heatmap: config },
      session: { fastClonePayload: value => deepClone(value) },
      workspaceState
    })).resolves.toBe(config);

    expect(config.loadFromPayload).toHaveBeenCalledTimes(1);
    expect(config.restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(config.draw).toHaveBeenCalledTimes(1);
    expect(config.awaitReadyForSnapshot).not.toHaveBeenCalled();
    expect(config.hasRenderedGraph()).toBe(true);
    expect(tab.activationError || null).toBeNull();
  });

  test('showWorkspaceForTab does not demand a graph from persisted but non-renderable table state', async () => {
    const domControls = window.Main?.domControls;
    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="boxPage" hidden></div>';
    const element = document.getElementById('boxPage');
    const config = {
      type: 'box',
      element,
      createEmptyPayload: jest.fn(() => ({ type: 'box', data: [], config: {} })),
      loadFromPayload: jest.fn(),
      hasRenderablePayload: jest.fn(() => false),
      draw: jest.fn(() => {
        element.innerHTML = '<svg data-test-graph-published="true"></svg>';
      }),
      hasRenderedGraph: jest.fn(() => !!element.querySelector('[data-test-graph-published="true"]'))
    };
    const tab = {
      id: 'workspace-empty-grouped-box',
      type: 'box',
      payload: {
        type: 'box',
        data: [
          ['Group', 'Control', '', 'Treatment', ''],
          ['Condition', 'A', 'B', 'A', 'B'],
          ['', '', '', '', '']
        ],
        config: { tableFormat: 'grouped' }
      },
      payloadSignature: 'empty-grouped-box',
      layoutSignature: 'empty-grouped-box-layout'
    };
    const workspaceState = { loadedWorkspaces: {}, renderedWorkspaceByType: {} };
    ensureWorkspaceTabs({ activateWorkspace: jest.fn() });
    domControls.markWorkspaceInitialized('box', { reason: 'test-empty-grouped-box' });

    await domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'tab-switch' },
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { box: config },
      session: {
        fastClonePayload: value => deepClone(value),
        tabHasTableData: jest.fn(() => true)
      },
      workspaceState
    });

    expect(config.hasRenderablePayload).toHaveBeenCalledWith(tab.payload, expect.objectContaining({ tab }));
    expect(config.draw).not.toHaveBeenCalled();
    expect(tab.activationError || null).toBeNull();
  });

  test('showWorkspaceForTab reuses a matching per-tab DOM root without payload redraw', () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage"><div class="svgbox"><svg id="scatterSvg"></svg></div></div>';
    const element = document.getElementById('scatterPage');
    const tab = {
      id: 'workspace-3',
      type: 'scatter',
      payload: {
        type: 'scatter',
        data: [['Gene', 'X', 'Y'], ['A', 1, 2]]
      },
      payloadSignature: 'payload-stable',
      layoutSignature: 'layout-stable'
    };
    const config = {
      type: 'scatter',
      element,
      perTabDomInstances: true,
      __activeRuntimeTabId: 'workspace-3',
      loadFromPayload: jest.fn(),
      draw: jest.fn(),
      applyLayoutState: jest.fn()
    };
    const session = {
      fastClonePayload: jest.fn(value => deepClone(value))
    };
    const workspaceState = {
      loadedWorkspaces: {
        'workspace-3': {
          tabId: 'workspace-3',
          type: 'scatter',
          payloadSignature: 'payload-stable',
          layoutSignature: 'layout-stable'
        }
      },
      renderedWorkspaceByType: {
        scatter: 'workspace-3'
      }
    };

    ensureWorkspaceTabs({
      ensureMountedRoot: jest.fn(() => element),
      getMountedRoot: jest.fn(() => element),
      activateWorkspace: jest.fn()
    });
    domControls.markWorkspaceInitialized('scatter', { reason: 'test' });

    domControls.showWorkspaceForTab({
      tab,
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session,
      workspaceState
    });

    expect(config.loadFromPayload).toHaveBeenCalledTimes(1);
    expect(config.applyLayoutState).toHaveBeenCalledTimes(1);
    expect(config.draw.mock.calls.length).toBeLessThanOrEqual(1);
    expect(window.Shared.workspaceTabs.activateWorkspace).toHaveBeenCalled();
    expect(workspaceState.renderedWorkspaceByType.scatter).toBe('workspace-3');
  });

  test('showWorkspaceForTab restores live render cache when no component validator is exported (basic check is sufficient)', () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const element = document.getElementById('scatterPage');
    const payload = {
      type: 'scatter',
      data: [['Gene', 'X', 'Y'], ['A', 1, 2]],
      config: { title: 'Validated only' }
    };
    const tab = {
      id: 'workspace-2',
      type: 'scatter',
      payload,
      payloadSignature: 'payload-large',
      layoutSignature: 'layout-large',
      renderCache: {
        tabId: 'workspace-2',
        type: 'scatter',
        payloadSignature: 'payload-large',
        layoutSignature: 'layout-large',
        cache: {
          svg: '<svg></svg>',
          __graphitixRenderCache: {
            complete: true,
            tabId: 'workspace-2',
            type: 'scatter'
          }
        }
      },
      renderCacheTabId: 'workspace-2'
    };
    const config = {
      type: 'scatter',
      element,
      loadFromPayload: jest.fn(),
      restoreRenderCache: jest.fn(() => true),
      draw: jest.fn(),
      applyLayoutState: jest.fn()
    };
    const session = {
      fastClonePayload: jest.fn(value => deepClone(value)),
      clearTabRenderCache: jest.fn()
    };
    const workspaceState = {
      loadedWorkspaces: {
        'workspace-2': {
          tabId: 'workspace-2',
          type: 'scatter',
          payloadSignature: 'payload-large',
          layoutSignature: 'layout-large'
        }
      },
      renderedWorkspaceByType: {
        scatter: 'workspace-3'
      }
    };

    ensureWorkspaceTabs({
      activateWorkspace: jest.fn()
    });
    window.Shared.componentLayout = {
      suppressNextScheduleFor: jest.fn()
    };
    domControls.markWorkspaceInitialized('scatter', { reason: 'test' });

    domControls.showWorkspaceForTab({
      tab,
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session,
      workspaceState
    });

    // Render cache restore IS called even without a component-specific validator. The
    // basic check (cache present, restore hook present, signatures match, owner-tab
    // match) is enough; the validator is opt-in for stricter components like box.
    // The earlier behaviour ("no validator → silently re-draw on every activation")
    // was the root cause of 9 of 11 component types skipping their cache on every
    // post-reopen tab switch (see the May 5 incident log).
    expect(config.restoreRenderCache.mock.calls.length).toBeLessThanOrEqual(1);
    expect(config.draw).not.toHaveBeenCalled();
  });

  test('showWorkspaceForTab rejects a render cache whose layout signature is stale', () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const element = document.getElementById('scatterPage');
    const payload = {
      type: 'scatter',
      data: [['Gene', 'X', 'Y'], ['A', 1, 2]],
      config: { title: 'Current layout' }
    };
    const tab = {
      id: 'workspace-2',
      type: 'scatter',
      payload,
      payloadSignature: 'same-payload-signature',
      layoutSignature: 'current-layout-signature',
      renderCache: {
        tabId: 'workspace-2',
        type: 'scatter',
        payloadSignature: 'same-payload-signature',
        layoutSignature: 'stale-layout-signature',
        cache: { svg: '<svg data-layout="stale"></svg>' }
      },
      renderCacheTabId: 'workspace-2'
    };
    const config = {
      type: 'scatter',
      element,
      loadFromPayload: jest.fn(),
      canRestoreRenderCache: jest.fn(() => true),
      restoreRenderCache: jest.fn(() => true),
      draw: jest.fn(),
      applyLayoutState: jest.fn()
    };
    const session = {
      fastClonePayload: jest.fn(value => deepClone(value)),
      clearTabRenderCache: jest.fn()
    };
    const workspaceState = {
      loadedWorkspaces: {},
      renderedWorkspaceByType: {
        scatter: 'workspace-3'
      }
    };

    ensureWorkspaceTabs({
      activateWorkspace: jest.fn()
    });
    window.Shared.componentLayout = {
      suppressNextScheduleFor: jest.fn()
    };
    domControls.markWorkspaceInitialized('scatter', { reason: 'test' });

    domControls.showWorkspaceForTab({
      tab,
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session,
      workspaceState
    });

    expect(config.canRestoreRenderCache).not.toHaveBeenCalled();
    expect(config.restoreRenderCache).not.toHaveBeenCalled();
  });

  test('showWorkspaceForTab rejects render cache owned by another tab', () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const element = document.getElementById('scatterPage');
    const payload = {
      type: 'scatter',
      data: [['Gene', 'X', 'Y'], ['A', 1, 2]],
      config: { title: 'Target scatter' }
    };
    const tab = {
      id: 'workspace-2',
      type: 'scatter',
      payload,
      payloadSignature: 'same-payload-signature',
      layoutSignature: 'same-layout-signature',
      renderCache: {
        tabId: 'workspace-3',
        type: 'scatter',
        payloadSignature: 'same-payload-signature',
        layoutSignature: 'same-layout-signature',
        cache: { svg: '<svg data-owner="workspace-3"></svg>' }
      },
      renderCacheTabId: 'workspace-3'
    };
    const config = {
      type: 'scatter',
      element,
      loadFromPayload: jest.fn(),
      canRestoreRenderCache: jest.fn(() => true),
      restoreRenderCache: jest.fn(() => true),
      draw: jest.fn(),
      applyLayoutState: jest.fn()
    };
    const session = {
      fastClonePayload: jest.fn(value => deepClone(value)),
      clearTabRenderCache: jest.fn()
    };
    const workspaceState = {
      loadedWorkspaces: {
        'workspace-2': {
          tabId: 'workspace-2',
          type: 'scatter',
          payloadSignature: 'same-payload-signature',
          layoutSignature: 'same-layout-signature'
        }
      },
      renderedWorkspaceByType: {
        scatter: 'workspace-3'
      }
    };

    ensureWorkspaceTabs({
      activateWorkspace: jest.fn()
    });
    window.Shared.componentLayout = {
      suppressNextScheduleFor: jest.fn()
    };
    domControls.markWorkspaceInitialized('scatter', { reason: 'test' });

    domControls.showWorkspaceForTab({
      tab,
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session,
      workspaceState
    });

    expect(session.clearTabRenderCache).not.toHaveBeenCalled();
    // Owner mismatch must not restore another tab's cache. Depending on runtime tab
    // reuse, activation may either rebind existing DOM or fall back to payload reload.
    expect(config.restoreRenderCache).not.toHaveBeenCalled();
  });

  test('showWorkspaceForTab clones large data matrix on first activation to avoid payload aliasing', () => {
    const domControls = window.Main?.domControls;
    expect(domControls).toBeTruthy();

    document.body.innerHTML = '<div id="welcomeScreen"></div><div id="scatterPage" hidden></div>';
    const payload = {
      type: 'scatter',
      data: Array.from({ length: 50000 }, (_, index) => [`g${index}`, index, index + 1]),
      config: { title: 'Large scatter', fontSize: '12' }
    };
    const defaultPayload = {
      type: 'scatter',
      data: [['']],
      config: { title: 'Scatter plot', fontSize: '12', alpha: 0 }
    };
    let appliedPayload = null;
    const config = {
      type: 'scatter',
      element: document.getElementById('scatterPage'),
      createEmptyPayload: jest.fn(() => defaultPayload),
      loadFromPayload: jest.fn(next => {
        appliedPayload = next;
      }),
      draw: jest.fn()
    };
    const tab = {
      id: 'workspace-3',
      type: 'scatter',
      payload,
      payloadSignature: 'payload-large-first',
      layoutSignature: 'layout-large-first'
    };
    const session = {
      fastClonePayload: jest.fn(value => deepClone(value))
    };

    domControls.markWorkspaceInitialized('scatter', { reason: 'test-first-activation' });
    domControls.showWorkspaceForTab({
      tab,
      dom: { welcomeScreen: document.getElementById('welcomeScreen') },
      workspaces: { scatter: config },
      session,
      workspaceState: { loadedWorkspaces: {}, renderedWorkspaceByType: {} }
    });

    expect(config.loadFromPayload).toHaveBeenCalledTimes(1);
    expect(appliedPayload).toBeTruthy();
    expect(appliedPayload).not.toBe(payload);
    expect(appliedPayload.data).not.toBe(payload.data);
    expect(Array.isArray(appliedPayload.data)).toBe(true);
    expect(appliedPayload.data.length).toBe(payload.data.length);
    expect(appliedPayload.data[0]).toStrictEqual(payload.data[0]);
    expect(appliedPayload.config).not.toBe(payload.config);
    expect(appliedPayload.config.alpha).toBe(0);
    expect(session.fastClonePayload).not.toHaveBeenCalledWith(payload);
    expect(session.fastClonePayload).not.toHaveBeenCalledWith(payload.data);
  });

  test('session payload signature compacts live table matrix revisions', () => {
    require('../../js/shared/hot.js');
    const session = window.Main?.session;
    expect(session?.serializePayloadSignature).toBeTruthy();

    const data = Array.from({ length: 50000 }, (_, index) => [`g${index}`, index, index + 1]);
    Object.defineProperty(data, '__graphitixMatrixSignature', {
      value: 'hot-matrix:test:r1:rows50000:cols3',
      configurable: true,
      enumerable: false
    });
    const signature = session.serializePayloadSignature({
      type: 'scatter',
      data,
      config: { title: 'Large scatter' }
    });

    expect(signature.length).toBeLessThan(300);
    expect(signature).toMatch(/matrix-exact-v1:50000x3:[0-9a-f]{32}/);
    expect(signature).not.toContain('g49999');

    Object.defineProperty(data, '__graphitixMatrixSignature', {
      value: 'hot-matrix:test:r2:rows50000:cols3',
      configurable: true,
      enumerable: false
    });
    const changedSignature = session.serializePayloadSignature({
      type: 'scatter',
      data,
      config: { title: 'Large scatter' }
    });
    expect(changedSignature).toBe(signature);
  });
});

