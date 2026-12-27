// Asserts the headline post-reopen contract: every tab activation reuses its
// archiveRenderCache (or live renderCache) without ever invoking config.draw().
// Covers two distinct activation paths inside Main.domControls.showWorkspaceForTab:
//   (a) first-time activation after reopen — full apply path with canRestoreRender=true.
//   (b) re-activation of an already-loaded tab — canReuseWorkspaceForActivation path.
// First activation restores the cache; a completed live projection is reused
// on reactivation. Neither path invokes config.draw().

describe('tab switch reuse-cache contract (post-reopen)', () => {
  let session;
  let domControls;

  beforeEach(() => {
    jest.resetModules();
    if (typeof global.__resetGrid__ === 'function') {
      global.__resetGrid__();
    }
    delete window.Main;
    delete window.Shared;
    document.body.innerHTML = `
      <section id="workspacePages">
        <div id="boxPage" data-workspace-component="box"></div>
        <div id="scatterPage" data-workspace-component="scatter"></div>
        <div id="linePage" data-workspace-component="line"></div>
      </section>
    `;
    require('../../js/shared/theme/themeCatalog.js');
    require('../../js/shared/colorSchemes.js');
    require('../../js/main/session.js');
    require('../../js/main/domControls.js');
    session = window.Main?.session;
    domControls = window.Main?.domControls;
    expect(session).toBeTruthy();
    expect(domControls).toBeTruthy();
    // Minimal stubs for the optional shared dependencies that showWorkspaceForTab probes
    // through optional chaining. Returning empty objects keeps every branch guarded.
    window.Shared = window.Shared || {};
    window.Shared.workspaceTabs = window.Shared.workspaceTabs || {};
    window.Shared.componentLayout = window.Shared.componentLayout || {};
    window.Shared.graphSizing = window.Shared.graphSizing || {};
    window.Shared.fileIO = window.Shared.fileIO || {};
  });

  afterEach(() => {
    delete window.Main;
    delete window.Shared;
    document.body.innerHTML = '';
  });

  function createGraphTab({ id, type, payloadSignature = `${id}-payload-sig`, layoutSignature = `${id}-layout-sig`, archiveRenderCache = null }) {
    const tab = session.createTab({
      title: `${type}-tab`,
      type,
      payload: { type, data: [['col']], config: {} },
      payloadSignature,
      layoutState: { component: type },
      layoutSignature,
      loadedFromArchive: true
    });
    tab.archiveRenderCache = archiveRenderCache || {
      kind: `${type}-archive-cache`,
      __graphitixRenderCache: window.Shared.renderCacheSchema.createMetadata({
        component: type, tabId: tab.id, complete: true
      })
    };
    tab.archiveRenderCacheSignature = payloadSignature;
    tab.archiveRenderCacheLayoutSignature = layoutSignature;
    session.workspaceState.tabs.push(tab);
    return tab;
  }

  function makeWorkspaceConfig(type, { validator = true } = {}) {
    let element = document.getElementById(`${type}Page`);
    if (!element) {
      element = document.createElement('div');
      element.id = `${type}Page`;
      element.setAttribute('data-workspace-component', type);
      document.getElementById('workspacePages').appendChild(element);
    }
    let hydratedOwner = null;
    const publish = ownerId => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.dataset.owner = ownerId;
      svg.appendChild(document.createElementNS(svg.namespaceURI, 'path'));
      element.replaceChildren(svg);
    };
    const draw = jest.fn(() => { if (hydratedOwner) publish(hydratedOwner); });
    const restoreRenderCache = jest.fn((cache, { tabId }) => {
      if (hydratedOwner !== tabId || cache.__graphitixRenderCache.tabId !== tabId) return false;
      publish(tabId);
      return true;
    });
    const canRestoreRenderCache = jest.fn(() => true);
    const ensure = jest.fn(options => {
      if (options?.skipInitialDraw !== true) {
        draw({ reason: 'ensure-initial-draw' });
      }
    });
    const config = {
      type,
      element,
      draw,
      ensure,
      restoreRenderCache,
      ...(validator ? { canRestoreRenderCache } : {}),
      // Activation requires actual owner hydration before cache publication.
      loadFromPayload: jest.fn((payload, { tabId }) => {
        if (payload?.type !== type || !tabId) return false;
        hydratedOwner = tabId;
        return true;
      }),
      hasRenderedGraph: ({ tabId }) => element.querySelector('svg')?.dataset.owner === tabId,
      applyLayoutState: jest.fn()
    };
    return { config, draw, restoreRenderCache, canRestoreRenderCache, ensure };
  }

  test('first-time activation after reopen: archiveRenderCache restored, draw NOT called', async () => {
    const tab = createGraphTab({ id: 'tab-1', type: 'box' });
    const { config, draw, restoreRenderCache } = makeWorkspaceConfig('box');

    expect(await domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'test-first-activation' },
      dom: {},
      workspaces: { box: config },
      session,
      workspaceState: session.workspaceState
    })).toBe(config);

    expect(restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(restoreRenderCache).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        tab,
        tabId: tab.id,
        type: 'box'
      })
    );
    expect(draw).not.toHaveBeenCalled();
    // Runtime now promotes archive cache metadata for future reuse and does not eagerly
    // consume/archive-clear on first restore unless explicitly requested.
    expect(tab.archiveRenderCache).toEqual(expect.objectContaining({ kind: 'box-archive-cache' }));
    expect(tab.renderCache).toEqual(expect.objectContaining({
      tabId: tab.id,
      type: 'box',
      promotedFromArchive: true
    }));
  });

  test('re-activation after first activation: takes the reuse path, draw NOT called', async () => {
    const tab = createGraphTab({ id: 'tab-2', type: 'scatter' });
    const { config, draw, restoreRenderCache } = makeWorkspaceConfig('scatter');

    // First activation hydrates the owner, restores its graph and records the
    // completed projection. The promoted cache remains available for later use.
    expect(await domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'test-first' },
      dom: {},
      workspaces: { scatter: config },
      session,
      workspaceState: session.workspaceState
    })).toBe(config);
    expect(restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(draw).not.toHaveBeenCalled();
    // Re-activate: canReuseWorkspaceForActivation should fire and the path returns
    // without redrawing or overwriting its already-published owner graph.
    restoreRenderCache.mockClear();
    draw.mockClear();
    expect(await domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'test-reactivate' },
      dom: {},
      workspaces: { scatter: config },
      session,
      workspaceState: session.workspaceState
    })).toBe(config);
    expect(draw).not.toHaveBeenCalled();
    // The reuse path returns silently — restore is unnecessary because the DOM is
    // already authoritative. The contract is "no draw"; restore-call count is 0 here.
    expect(restoreRenderCache).not.toHaveBeenCalled();
  });

  test('every tab in a multi-tab reopen restores from cache without draw', async () => {
    const boxTab = createGraphTab({ id: 'tab-1', type: 'box' });
    const scatterTab = createGraphTab({ id: 'tab-2', type: 'scatter' });
    const lineTab = createGraphTab({ id: 'tab-3', type: 'line' });
    const box = makeWorkspaceConfig('box');
    const scatter = makeWorkspaceConfig('scatter');
    const line = makeWorkspaceConfig('line');
    const workspaces = { box: box.config, scatter: scatter.config, line: line.config };

    for (const tab of [boxTab, scatterTab, lineTab]) {
      session.workspaceState.activeTabId = tab.id;
      expect(await domControls.showWorkspaceForTab({
        tab,
        options: { reason: 'multi-tab-reopen' },
        dom: {},
        workspaces,
        session,
        workspaceState: session.workspaceState
      })).toBe(workspaces[tab.type]);
    }

    expect(box.restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(scatter.restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(line.restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(box.draw).not.toHaveBeenCalled();
    expect(scatter.draw).not.toHaveBeenCalled();
    expect(line.draw).not.toHaveBeenCalled();
  });

  test('component without canRestoreRenderCache validator still restores from cache (regression: only box+scatter used to)', async () => {
    // Reproduces the production bug from the May 5 reopen log: 9 of 11 component
    // types (venn, line, heatmap, surface, pca, pie, hist, roc, survival) bypass
    // their archiveRenderCache and re-draw on every activation because they don't
    // export a canRestoreRenderCache validator. The basic check (cache present +
    // restore hook + signature match) is enough; the validator is opt-in.
    const tab = createGraphTab({ id: 'tab-no-validator', type: 'venn' });
    const { config: validatorlessConfig } = makeWorkspaceConfig('venn', { validator: false });

    expect(await domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'no-validator-restore' },
      dom: {},
      workspaces: { venn: validatorlessConfig },
      session,
      workspaceState: session.workspaceState
    })).toBe(validatorlessConfig);

    expect(validatorlessConfig.restoreRenderCache).toHaveBeenCalledTimes(1);
    expect(validatorlessConfig.draw).not.toHaveBeenCalled();
  });

  test('all 11 component types restore from archiveRenderCache without drawing', async () => {
    // The full registry coverage that the production bug needed. Every component
    // type the user exposes must hit the cache-restore path on reopen.
    const TYPES = ['box', 'scatter', 'venn', 'line', 'heatmap', 'surface', 'pca', 'pie', 'hist', 'roc', 'survival'];
    const stubs = {};
    const workspaces = {};
    TYPES.forEach(type => {
      const { config, draw, restoreRenderCache } = makeWorkspaceConfig(type, {
        validator: type === 'box' || type === 'scatter'
      });
      stubs[type] = { draw, restoreRenderCache };
      workspaces[type] = config;
    });

    for (const [idx, type] of TYPES.entries()) {
      const tab = createGraphTab({ id: `tab-all-${idx}`, type });
      session.workspaceState.activeTabId = tab.id;
      expect(await domControls.showWorkspaceForTab({
        tab,
        options: { reason: 'all-types-reopen' },
        dom: {},
        workspaces,
        session,
        workspaceState: session.workspaceState
      })).toBe(workspaces[type]);
    }

    TYPES.forEach(type => {
      expect(stubs[type].restoreRenderCache).toHaveBeenCalledTimes(1);
      expect(stubs[type].draw).not.toHaveBeenCalled();
    });
  });

  test('tab switch with mismatched payloadSignature falls back to draw (negative control)', async () => {
    const tab = createGraphTab({
      id: 'tab-mismatch',
      type: 'box',
      payloadSignature: 'fresh-sig'
    });
    // Mark the archive cache as belonging to a different signature so the validator
    // rejects it. With no valid cache to restore, restoreRenderCache must NOT be called
    // and draw MUST be the only output path.
    tab.archiveRenderCacheSignature = 'stale-sig';
    const { config, draw, restoreRenderCache } = makeWorkspaceConfig('box');
    expect(await domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'mismatched-sig' },
      dom: {},
      workspaces: { box: config },
      session,
      workspaceState: session.workspaceState
    })).toBe(config);

    expect(restoreRenderCache).not.toHaveBeenCalled();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  test('an unhydrated owner cannot publish its otherwise matching archive cache', async () => {
    const tab = createGraphTab({ id: 'tab-unhydrated', type: 'box' });
    const { config, draw, restoreRenderCache } = makeWorkspaceConfig('box');
    delete config.loadFromPayload;

    expect(await domControls.showWorkspaceForTab({
      tab,
      options: { reason: 'missing-payload-loader' },
      dom: {},
      workspaces: { box: config },
      session,
      workspaceState: session.workspaceState
    })).toBe(false);

    expect(tab.activationError?.reason).toBe('workspace-hydration-failed');
    expect(session.workspaceState.loadedWorkspaces[tab.id]).toBeUndefined();
    expect(restoreRenderCache).not.toHaveBeenCalled();
    expect(draw).not.toHaveBeenCalled();
  });
});
