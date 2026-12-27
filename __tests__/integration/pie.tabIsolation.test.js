const { loadProductionBootstrap } = require('../../test-support/productionLoader');
const { waitForIntegrationOwnerReady } = require('../../test-support/readiness');

describe('Pie tab host isolation', () => {
  jest.setTimeout(240000);

  async function flush() {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  async function handleGraphSelection(Main, type) {
    const maybe = Main.tabs.handleGraphSelection(type, { reason: 'test-selection' });
    if (maybe && typeof maybe.then === 'function') {
      await maybe;
    }
    const prompt = document.getElementById('duplicatePrompt');
    if (prompt && !prompt.hasAttribute('hidden')) {
      const emptyBtn = document.getElementById('duplicateEmpty');
      if (emptyBtn && typeof emptyBtn.click === 'function') {
        emptyBtn.click();
      }
    }
    await flush();
    const activeTabId = Main.session?.getActiveTab?.()?.id || null;
    await waitForIntegrationOwnerReady({
      type: 'pie',
      ...(activeTabId ? { expectedTabId: activeTabId } : {}),
      requireMountedRoot: true
    });
  }

  beforeEach(() => {
    jest.resetModules();
    if (typeof global.__restoreTestDebugLogs === 'function') {
      global.__restoreTestDebugLogs();
    }
    if (typeof global.__resetGrid__ === 'function') {
      global.__resetGrid__();
    }

    loadProductionBootstrap({
      vendorMode: 'fake',
      preloadComponents: ['pie']
    });
  });

  afterEach(() => {
    if (typeof global.__suppressTestDebugLogs === 'function') {
      global.__suppressTestDebugLogs();
    }
  });

  test('opening a second pie tab does not duplicate the AG Grid host', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');

    const pie = window.Components?.pie;
    expect(pie).toBeTruthy();

    const loadExample = document.getElementById('pieLoadExample');
    expect(loadExample).toBeTruthy();
    loadExample.click();
    await flush();

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pie');

    const wrapper = document.getElementById('pieHotWrapper');
    expect(wrapper).toBeTruthy();
    expect(wrapper.querySelectorAll(':scope > [id=\"pieHot\"]').length).toBe(1);
    expect(document.querySelectorAll('#pieHotWrapper [id=\"pieHot\"]').length).toBe(1);
  });

  test('readiness appears once in the action row and not again in the results panel', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');
    const root = document.getElementById('piePage');
    const tabId = Main.session?.getActiveTab?.()?.id || null;
    root?.querySelector('#pieLoadExample')?.click();
    await waitForIntegrationOwnerReady({
      type: 'pie',
      expectedTabId: tabId,
      requireMountedRoot: true,
      condition: () => root?.querySelector('#pieStatsStatus')?.textContent.trim() === 'Statistics ready to calculate.'
    });

    const status = root?.querySelector('#pieStatsStatus')?.textContent || '';
    const results = root?.querySelector('#pieStatsResults')?.textContent || '';
    expect(root?.querySelector('#pieComputeStats')?.textContent).toBe('Calculate statistics');
    expect(status).toBe('Statistics ready to calculate.');
    expect(results).not.toContain('Statistics ready to calculate.');
  });

  test('same-type activation moves Pie bound-session authority to the activated owner', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');
    const pie = window.Components?.pie;
    const tabA = Main.session?.getActiveTab?.();
    expect(pie).toBeTruthy();
    expect(tabA?.id).toBeTruthy();
    expect(pie.__boundTabId).toBe(tabA.id);

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pie');
    const tabB = Main.session?.getActiveTab?.();
    expect(tabB?.id).toBeTruthy();
    expect(tabB.id).not.toBe(tabA.id);
    expect(pie.__boundTabId).toBe(tabB.id);

    await Main.tabs.activateTab(tabA.id, { reason: 'pie-bound-owner-regression-a' });
    await flush();
    await waitForIntegrationOwnerReady({ type: 'pie', expectedTabId: tabA.id, requireMountedRoot: true });
    expect(pie.__boundTabId).toBe(tabA.id);

    await Main.tabs.activateTab(tabB.id, { reason: 'pie-bound-owner-regression-b' });
    await flush();
    await waitForIntegrationOwnerReady({ type: 'pie', expectedTabId: tabB.id, requireMountedRoot: true });
    expect(pie.__boundTabId).toBe(tabB.id);
  });

  test('a retained inactive advisor toggle cannot change either Pie session', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');
    const pie = window.Components?.pie;
    const tabA = Main.session?.getActiveTab?.();
    const rootA = window.Shared?.workspaceTabs?.getMountedRoot?.(tabA, 'pie')
      || document.getElementById('piePage');
    const loadExampleA = rootA?.querySelector('#pieLoadExample');
    expect(pie && tabA && rootA && loadExampleA).toBeTruthy();
    loadExampleA.click();
    await flush();

    const sessionA = pie.__testHooks?.getSession?.(tabA.id);
    const advisorToggleA = rootA.querySelector('#pieStatsAdvisor .stats-advisor__toggle');
    expect(sessionA && advisorToggleA).toBeTruthy();
    expect(sessionA.advisor?.open).not.toBe(true);

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pie');
    const tabB = Main.session?.getActiveTab?.();
    const rootB = window.Shared?.workspaceTabs?.getMountedRoot?.(tabB, 'pie')
      || document.getElementById('piePage');
    const loadExampleB = rootB?.querySelector('#pieLoadExample');
    expect(tabB?.id).not.toBe(tabA.id);
    expect(rootB && loadExampleB).toBeTruthy();
    loadExampleB.click();
    await flush();

    const sessionB = pie.__testHooks.getSession(tabB.id);
    const advisorToggleB = rootB.querySelector('#pieStatsAdvisor .stats-advisor__toggle');
    expect(sessionB && advisorToggleB).toBeTruthy();
    expect(sessionB.advisor?.open).not.toBe(true);

    advisorToggleA.click();

    expect(sessionA.advisor.open).toBe(false);
    expect(sessionB.advisor.open).toBe(false);
    expect(advisorToggleB.textContent).toBe('Help me choose');
  });

  test('a retained inactive example button cannot load data into either Pie session', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');
    const pie = window.Components?.pie;
    const tabA = Main.session?.getActiveTab?.();
    const rootA = window.Shared?.workspaceTabs?.getMountedRoot?.(tabA, 'pie')
      || document.getElementById('piePage');
    const loadExampleA = rootA?.querySelector('#pieLoadExample');
    const sessionA = pie?.__testHooks?.getSession?.(tabA?.id);
    expect(loadExampleA && sessionA?.managers?.hot).toBeTruthy();

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pie');
    const tabB = Main.session?.getActiveTab?.();
    const rootB = window.Shared?.workspaceTabs?.getMountedRoot?.(tabB, 'pie')
      || document.getElementById('piePage');
    const sessionB = pie.__testHooks.getSession(tabB?.id);
    expect(tabB?.id).not.toBe(tabA.id);
    expect(sessionB?.managers?.hot).toBeTruthy();

    const readData = session => JSON.parse(JSON.stringify(session.managers.hot.getData()));
    const dataA = readData(sessionA);
    const dataB = readData(sessionB);
    loadExampleA.click();
    await flush();

    expect(readData(sessionA)).toEqual(dataA);
    expect(readData(sessionB)).toEqual(dataB);
    expect(rootB?.querySelector('#pieLoadExample')).toBeTruthy();
  });

  test('retained inactive Pie statistics controls cannot mutate either owner', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');
    const pie = window.Components.pie;
    const tabA = Main.session.getActiveTab();
    const rootA = window.Shared.workspaceTabs.getMountedRoot(tabA, 'pie') || document.getElementById('piePage');
    rootA.querySelector('#pieLoadExample').click();
    await flush();
    const sessionA = pie.__testHooks.getSession(tabA.id);
    const oldScope = rootA.querySelector('#pieStatsControls .box-stats-options__column--primary select');
    expect(sessionA && oldScope).toBeTruthy();
    const originalA = sessionA.state.stats.scope;

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pie');
    const tabB = Main.session.getActiveTab();
    const rootB = window.Shared.workspaceTabs.getMountedRoot(tabB, 'pie') || document.getElementById('piePage');
    rootB.querySelector('#pieLoadExample').click();
    await flush();
    const sessionB = pie.__testHooks.getSession(tabB.id);
    const originalB = sessionB.state.stats.scope;

    oldScope.value = originalA === 'gof' ? 'all' : 'gof';
    oldScope.dispatchEvent(new Event('change', { bubbles: true }));
    expect(Main.session.getActiveTab().id).toBe(tabB.id);
    expect(sessionA.state.stats.scope).toBe(originalA);
    expect(sessionB.state.stats.scope).toBe(originalB);
    expect(pie.__boundTabId).toBe(tabB.id);
  });

  test('an inactive Pie payload cannot replace the active sibling projection', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');
    const pie = window.Components?.pie;
    const tabA = Main.session.getActiveTab();
    const payloadA = {
      type: 'pie',
      data: [['Category', 'Value'], ['A', 1]],
      config: { title: 'Owner A' }
    };
    pie.loadFromPayload(payloadA, { tabId: tabA.id, skipDraw: true });

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pie');
    const tabB = Main.session.getActiveTab();
    const payloadB = {
      type: 'pie',
      data: [['Category', 'Value'], ['B', 2]],
      config: { title: 'Owner B' }
    };
    pie.loadFromPayload(payloadB, { tabId: tabB.id, skipDraw: true });
    const payloadBBefore = JSON.stringify(tabB.payload || null);
    const sessionBBefore = JSON.stringify(pie.__testHooks.getSession(tabB.id).state);

    pie.loadFromPayload({ ...payloadA, config: { title: 'Late Owner A' } }, {
      tabId: tabA.id,
      skipDraw: true,
      reason: 'late-inactive-owner'
    });

    expect(pie.__boundTabId).toBe(tabB.id);
    expect(JSON.stringify(tabB.payload || null)).toBe(payloadBBefore);
    expect(JSON.stringify(pie.__testHooks.getSession(tabB.id).state)).toBe(sessionBBefore);
  });

  test('reinitializing pie does not stack import file-picker handlers', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');

    const pie = window.Components?.pie;
    const activeTab = Main.session?.getActiveTab?.();
    const root = document.getElementById('piePage');
    const importButton = document.getElementById('pieImport');
    const fileInput = document.getElementById('pieFile');
    expect(pie).toBeTruthy();
    expect(root).toBeTruthy();
    expect(importButton).toBeTruthy();
    expect(fileInput).toBeTruthy();

    const fileClick = jest.spyOn(fileInput, 'click').mockImplementation(() => {});

    pie.ready = false;
    pie.init({ root, tabId: activeTab?.id || null, reason: 'test-rebind-1' });
    pie.ready = false;
    pie.init({ root, tabId: activeTab?.id || null, reason: 'test-rebind-2' });

    importButton.click();
    expect(fileClick).toHaveBeenCalledTimes(1);
  });

  test('Pie DataView changes dirty the owning payload without contaminating an active sibling', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');

    const loadExample = document.getElementById('pieLoadExample');
    expect(loadExample).toBeTruthy();
    loadExample.click();
    await flush();

    const tabA = Main.session?.getActiveTab?.();
    const rootA = window.Shared?.workspaceTabs?.getMountedRoot?.(tabA, 'pie')
      || document.getElementById('piePage');
    const wrapperA = rootA?.querySelector?.('#pieHotWrapper');
    const managerA = wrapperA?.__dataViewsOwner || null;
    expect(tabA?.id).toBeTruthy();
    expect(managerA).toBeTruthy();

    const rawA = managerA.getView?.('raw');
    expect(Array.isArray(rawA?.data)).toBe(true);
    const derivedA = managerA.createDerivedView({
      title: 'Pie owner persistence derived',
      data: rawA.data.map(row => Array.isArray(row) ? row.slice() : row),
      transformSpec: { type: 'pie-owner-persistence-test' },
      activate: true,
      reason: 'pie-owner-persistence-test'
    });
    expect(derivedA?.id).toBeTruthy();

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'pie');
    const tabB = Main.session?.getActiveTab?.();
    expect(tabB?.id).toBeTruthy();
    expect(tabB.id).not.toBe(tabA.id);

    tabA.payloadDirty = false;
    tabA.payloadDirtyReason = '';
    tabA.userModified = false;
    tabB.payloadDirty = false;
    tabB.payloadDirtyReason = '';
    tabB.userModified = false;

    managerA.activateView('raw', { reason: 'tab-click' });
    await flush();

    expect(tabA.payloadDirty).toBe(true);
    expect(tabA.payloadDirtyReason).toBe('pie-data-view-activate');
    expect(tabA.userModified).toBe(true);
    expect(tabB.payloadDirty).toBe(false);
    expect(tabB.userModified).toBe(false);
  });

  test('user style control routes through the view-refresh suppression contract as userInitiated', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');

    const pie = window.Components?.pie;
    expect(pie).toBeTruthy();
    const loadExample = document.getElementById('pieLoadExample');
    expect(loadExample).toBeTruthy();
    loadExample.click();
    await flush();

    // Stand in a recording componentLifecycle so we can observe the suppression check.
    // Pre-fix, style controls called the tab-scoped scheduler raw (no source/userInitiated),
    // so the post-render-cache-restore guard could drop the first style edit after reopen.
    const calls = [];
    const previousLifecycle = window.Shared.componentLifecycle;
    window.Shared.componentLifecycle = Object.assign({}, previousLifecycle, {
      shouldSuppressDraw: (componentKey, meta) => {
        calls.push({ componentKey, meta: meta || {} });
        return false;
      },
      emitLifecycleEvent: () => {}
    });
    try {
      const showFrame = document.getElementById('pieShowFrame');
      expect(showFrame).toBeTruthy();
      showFrame.checked = !showFrame.checked;
      showFrame.dispatchEvent(new Event('change', { bubbles: true }));
      await flush();

      const refreshCall = calls.find(
        entry => entry.componentKey === 'pie' && entry.meta.source === 'pie-view-refresh'
      );
      expect(refreshCall).toBeTruthy();
      expect(refreshCall.meta.reason).toBe('frame-toggle');
      expect(refreshCall.meta.userInitiated).toBe(true);
    } finally {
      window.Shared.componentLifecycle = previousLifecycle;
    }
  });

  test('render-cache capture rollback preserves the live Pie statistics control DOM', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'pie');

    const pie = window.Components?.pie;
    expect(pie).toBeTruthy();
    const loadExample = document.getElementById('pieLoadExample');
    expect(loadExample).toBeTruthy();
    loadExample.click();
    await flush();

    const activeTab = Main.session?.getActiveTab?.() || null;
    const plot = document.getElementById('piePlot');
    expect(plot).toBeTruthy();
    plot.replaceChildren();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'pieSvg';
    svg.setAttribute('viewBox', '0 0 100 100');
    const trace = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    trace.setAttribute('data-pie-trace', '1');
    trace.setAttribute('d', 'M 50 50 L 90 50 A 40 40 0 0 1 50 90 Z');
    svg.appendChild(trace);
    plot.appendChild(svg);
    expect(plot.querySelector('#pieSvg [data-pie-trace="1"]')).toBe(trace);

    const controls = document.getElementById('pieStatsControls');
    const controlsSentinel = controls?.firstElementChild || null;
    const focusTarget = controls?.querySelector('input:not([disabled]), select:not([disabled]), button:not([disabled])') || null;
    expect(controlsSentinel).toBeTruthy();
    expect(focusTarget).toBeTruthy();
    focusTarget.focus();
    expect(document.activeElement).toBe(focusTarget);

    const renderCache = pie.captureRenderCache?.({
      tab: activeTab,
      tabId: activeTab?.id || null,
      payload: activeTab?.payload || null,
      reason: 'test-pie-capture-rollback'
    });
    expect(renderCache).toBeTruthy();
    expect(pie.restoreRenderCache?.(renderCache, {
      tab: activeTab,
      tabId: activeTab?.id || null,
      payload: activeTab?.payload || null,
      reason: 'test-pie-capture-rollback',
      restoreLiveAfterCapture: true,
      skipStateMutation: true
    })).toBe(true);

    expect(controls.firstElementChild).toBe(controlsSentinel);
    expect(document.activeElement).toBe(focusTarget);
  });

});
