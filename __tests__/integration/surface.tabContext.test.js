const { loadProductionBootstrap } = require('../../test-support/productionLoader');
const { waitForIntegrationOwnerReady } = require('../../test-support/readiness');

describe('Surface tab context isolation', () => {
  jest.setTimeout(240000);

  async function flush() {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  async function activateTabById(Main, tabId, reason) {
    const maybe = Main.tabs.activateTab(tabId, { reason: reason || 'test-activate' });
    if (maybe && typeof maybe.then === 'function') {
      await maybe;
    }
    await flush();
    await waitForIntegrationOwnerReady({ type: 'surface', expectedTabId: tabId });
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
    await waitForIntegrationOwnerReady({ type: 'surface' });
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
      preloadComponents: ['surface']
    });
  });

  afterEach(() => {
    if (typeof global.__suppressTestDebugLogs === 'function') {
      global.__suppressTestDebugLogs();
    }
  });

  test.each(['first edit', 'undo', 'redo'])('refused quantitative publication must not change owner state or history: %s', async phase => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'surface');
    const component = window.Components.surface;
    const tab = Main.tabs.getActiveTab();
    const owner = component.__testHooks.getSession(tab.id);
    expect(owner).toBeTruthy();
    const capture = () => ({
      style: component.getQuantitativeStyle(tab.id),
      payload: JSON.stringify(tab.payload),
      revision: tab.userRevision,
      history: window.Shared.undoManager.getTabHistoryInfo(tab.id)
    });
    const initial = capture();
    expect(initial.style).toBeTruthy();
    const palette = initial.style.palette === 'plasma' ? 'magma' : 'plasma';
    const manager = window.Shared.undoManager;
    if (phase !== 'first edit') {
      expect(component.changeQuantitativeStyle(tab.id, { palette })).toBe(true);
      expect(component.getQuantitativeStyle(tab.id).palette).toBe(palette);
      if (phase === 'redo') expect(manager.undo({ tabId: tab.id })).toBe(true);
    }
    const before = capture();
    const commit = jest.spyOn(Main.session, 'commitTabPayload').mockReturnValue(false);
    try {
      const result = phase === 'first edit'
        ? component.changeQuantitativeStyle(tab.id, { palette })
        : manager[phase]({ tabId: tab.id });
      expect(commit).toHaveBeenCalledTimes(1);
      expect({ result, state: capture() }).toEqual({ result: false, state: before });
    } finally {
      commit.mockRestore();
    }
  });

  test.each(['first edit', 'undo', 'redo'])('refused scalar canonical publication preserves Surface owner and history: %s', async phase => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'surface');
    const component = window.Components.surface;
    const tab = Main.tabs.getActiveTab();
    const owner = component.__testHooks.getSession(tab.id);
    const manager = window.Shared.undoManager;
    const control = component.__getState().controls.showFrame;
    expect(owner).toBeTruthy();
    expect(control).toBeTruthy();
    const toggle = () => {
      control.checked = !control.checked;
      control.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const capture = () => ({
      setting: owner.state.settings.showFrame,
      control: control.checked,
      mirror: component.__getState().settings.showFrame,
      payload: JSON.stringify(tab.payload),
      revision: tab.userRevision,
      history: manager.getTabHistoryInfo(tab.id)
    });
    if (phase !== 'first edit') {
      const initial = capture();
      toggle();
      expect(owner.state.settings.showFrame).toBe(!initial.setting);
      expect(tab.payload.config.settings.showFrame).toBe(!initial.setting);
      if (phase === 'redo') {
        expect(manager.undo({ tabId: tab.id })).toBe(true);
        expect(owner.state.settings.showFrame).toBe(initial.setting);
      }
    }
    const before = capture();
    const commit = jest.spyOn(Main.session, 'commitTabPayload').mockReturnValue(false);
    try {
      let result;
      if (phase === 'first edit') toggle();
      else result = manager[phase]({ tabId: tab.id });
      expect(commit).toHaveBeenCalledTimes(1);
      expect({ result, state: capture() }).toEqual({
        result: phase === 'first edit' ? undefined : false,
        state: before
      });
    } finally {
      commit.mockRestore();
    }
  });

  test('accepted scalar publication exposes coherent live and saved state to document observers', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'surface');
    const component = window.Components.surface;
    const tab = Main.tabs.getActiveTab();
    const owner = component.__testHooks.getSession(tab.id);
    const manager = window.Shared.undoManager;
    const control = component.__getState().controls.showFrame;
    const initial = owner.state.settings.showFrame;
    expect(tab.payload).toBeTruthy();
    const initialSettings = tab.payload.config.settings || {};
    const initialSaved = initialSettings.showFrame;
    const initialPresent = Object.hasOwn(initialSettings, 'showFrame');
    if (initialPresent) expect(initialSaved).toBe(initial);
    const revision = tab.userRevision;
    const events = [];
    const observe = event => {
      if (event.detail.type === 'dirty' && event.detail.details?.tabId === tab.id) {
        events.push({
          revision: tab.userRevision,
          saved: tab.payload.config.settings?.showFrame,
          present: Object.hasOwn(tab.payload.config.settings || {}, 'showFrame'),
          owner: owner.state.settings.showFrame,
          mirror: component.__getState().settings.showFrame,
          control: control.checked
        });
      }
    };
    window.addEventListener('graphitix:document-state-change', observe);
    try {
      control.checked = !initial;
      control.dispatchEvent(new Event('change', { bubbles: true }));
      expect(manager.undo({ tabId: tab.id })).toBe(true);
      expect(manager.redo({ tabId: tab.id })).toBe(true);
      const history = manager.getTabHistoryInfo(tab.id);
      // A repeated event with the same semantic value is not a new edit.
      control.dispatchEvent(new Event('change', { bubbles: true }));
      expect(manager.getTabHistoryInfo(tab.id)).toEqual(history);
      expect(tab.userRevision).toBe(revision + 3);
      // A sparse archive/default baseline must remain sparse on undo.
      // Compare the exact saved representation separately from its live value.
      expect(events).toEqual([!initial, initial, !initial].map((value, index) => ({
        revision: revision + index + 1,
        saved: index === 1 ? initialSaved : value,
        present: index === 1 ? initialPresent : true,
        owner: value, mirror: value, control: value
      })));
    } finally {
      window.removeEventListener('graphitix:document-state-change', observe);
    }
  });

  test('refused inactive presentation canonical publication does not report acceptance', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'surface');
    const component = window.Components.surface;
    const tab = Main.tabs.getActiveTab();
    const control = component.__getState().controls.showFrame;
    control.checked = !control.checked;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    expect(tab.payload.config.settings.showFrame).toBe(control.checked);
    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'surface');
    const peer = Main.tabs.getActiveTab();
    expect(peer.id).not.toBe(tab.id);
    const capture = () => ({
      payload: JSON.stringify(tab.payload),
      revision: tab.userRevision,
      history: window.Shared.undoManager.getTabHistoryInfo(tab.id),
      peerPayload: JSON.stringify(peer.payload),
      peerRevision: peer.userRevision
    });
    const before = capture();
    const candidate = {
      ...tab.payload,
      config: {
        ...tab.payload.config,
        settings: { ...tab.payload.config.settings, showFrame: !tab.payload.config.settings.showFrame }
      }
    };
    const commit = jest.spyOn(Main.session, 'commitTabPayload').mockReturnValue(false);
    try {
      const result = await window.Shared.undoManager.presentation.commit(tab, candidate, undefined);
      expect(commit).toHaveBeenCalledTimes(1);
      expect({ result, state: capture() }).toEqual({ result: false, state: before });
    } finally {
      commit.mockRestore();
    }
  });

  test.each(['combined acceptance', 'combined refusal', 'layout refusal'])('inactive presentation transaction is atomic: %s', async phase => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'surface');
    const control = window.Components.surface.__getState().controls.showFrame;
    const tab = Main.tabs.getActiveTab();
    control.checked = !control.checked;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    expect(tab.payload.config.settings.showFrame).toBe(control.checked);
    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'surface');
    const peer = Main.tabs.getActiveTab();
    expect(peer.id).not.toBe(tab.id);
    expect(tab.layoutState).toBeTruthy();
    const beforePayload = tab.payload;
    const beforeLayout = tab.layoutState;
    const nextFrame = !beforePayload.config.settings.showFrame;
    const nextLock = beforeLayout.svgBox?.dataset?.resizerAspectLocked === 'true' ? 'false' : 'true';
    const candidate = {
      ...beforePayload,
      config: {
        ...beforePayload.config,
        settings: { ...beforePayload.config.settings, showFrame: nextFrame }
      }
    };
    const layout = {
      ...beforeLayout,
      svgBox: {
        ...beforeLayout.svgBox,
        dataset: { ...beforeLayout.svgBox?.dataset, resizerAspectLocked: nextLock }
      }
    };
    const capture = () => ({
      payload: tab.payload,
      layout: tab.layoutState,
      revision: tab.userRevision,
      sessionRevision: Main.session.workspaceState.sessionRevision,
      history: window.Shared.undoManager.getTabHistoryInfo(tab.id),
      peerPayload: peer.payload,
      peerLayout: peer.layoutState,
      peerRevision: peer.userRevision
    });
    const before = capture();
    const events = [];
    const observe = event => {
      if (event.detail.type === 'dirty' && event.detail.details?.tabId === tab.id) {
        events.push({
          frame: tab.payload.config.settings.showFrame,
          lock: tab.layoutState.svgBox?.dataset?.resizerAspectLocked
        });
      }
    };
    const mock = phase === 'combined refusal' ? jest.spyOn(Main.session, 'commitTabPayload').mockReturnValue(false)
      : phase === 'layout refusal' ? jest.spyOn(Main.session, 'commitTabLayout').mockReturnValue(false) : null;
    window.addEventListener('graphitix:document-state-change', observe);
    try {
      const result = await window.Shared.undoManager.presentation.commit(tab,
        phase === 'layout refusal' ? undefined : candidate, layout);
      const after = capture();
      if (phase === 'combined acceptance') {
        expect(result).toBe(true);
        expect(after.payload).toEqual(candidate);
        expect(after.layout).toEqual(layout);
        expect(after.payload.data).toBe(beforePayload.data);
        expect({ revision: after.revision, sessionRevision: after.sessionRevision, events }).toEqual({
          revision: before.revision + 1,
          sessionRevision: before.sessionRevision + 1,
          events: [{ frame: nextFrame, lock: nextLock }]
        });
        expect(after.history).toEqual(before.history);
        expect(after.peerPayload).toBe(before.peerPayload);
        expect(after.peerLayout).toBe(before.peerLayout);
        expect(after.peerRevision).toBe(before.peerRevision);
      } else {
        expect(mock).toHaveBeenCalledTimes(1);
        expect({ result, events, revision: after.revision, sessionRevision: after.sessionRevision }).toEqual({
          result: false, events: [], revision: before.revision, sessionRevision: before.sessionRevision
        });
        expect(after).toEqual(before);
      }
    } finally {
      mock?.mockRestore();
      window.removeEventListener('graphitix:document-state-change', observe);
    }
  });

  test('surface restores tab-scoped non-payload state when switching between surface tabs', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'surface');

    const surface = window.Components?.surface;
    expect(surface).toBeTruthy();

    const tabA = Main.tabs.getActiveTab();
    expect(tabA?.type).toBe('surface');

    surface.applyRuntimeState({
      fileName: 'surface-a.graph',
      autoDrawEnabled: false,
      autoDrawReason: { type: 'manual' }
    }, { tabId: tabA.id, reason: 'test-seed-surface-a' });

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'surface');

    const tabB = Main.tabs.getActiveTab();
    expect(tabB?.type).toBe('surface');
    expect(tabB?.id).not.toBe(tabA?.id);

    surface.applyRuntimeState({
      fileName: 'surface-b.graph',
      autoDrawEnabled: true,
      autoDrawReason: null
    }, { tabId: tabB.id, reason: 'test-seed-surface-b' });

    await activateTabById(Main, tabA.id, 'test-surface-return-a');
    const restoredA = surface.__getState();
    expect(restoredA.fileName).toBe('surface-a.graph');
    expect(restoredA.autoDrawEnabled).toBe(false);
    expect(restoredA.autoDrawReason).toEqual({ type: 'manual' });

    await activateTabById(Main, tabB.id, 'test-surface-return-b');
    const restoredB = surface.__getState();
    expect(restoredB.fileName).toBe('surface-b.graph');
    expect(restoredB.autoDrawEnabled).toBe(true);
    expect(restoredB.autoDrawReason).toBeNull();
    expect(restoredB.drawPending).toBe(false);
  });

  test('capturing an inactive surface owner never rebinds or samples the mounted sibling projection', async () => {
    const Main = window.Main;
    await handleGraphSelection(Main, 'surface');

    const surface = window.Components?.surface;
    expect(surface).toBeTruthy();

    const tabA = Main.tabs.getActiveTab();
    surface.applyRuntimeState({
      fileName: 'surface-owner-a.graph',
      autoDrawEnabled: false,
      autoDrawReason: { type: 'manual-a' }
    }, { tabId: tabA.id, reason: 'test-seed-inactive-owner-a' });

    Main.tabs.handleAddTabClick();
    await flush();
    await handleGraphSelection(Main, 'surface');

    const tabB = Main.tabs.getActiveTab();
    expect(tabB?.id).not.toBe(tabA?.id);
    surface.applyRuntimeState({
      fileName: 'surface-owner-b.graph',
      autoDrawEnabled: true,
      autoDrawReason: { type: 'manual-b' }
    }, { tabId: tabB.id, reason: 'test-seed-mounted-owner-b' });

    expect(surface.__boundTabId).toBe(tabB.id);
    expect(surface.__getState().fileName).toBe('surface-owner-b.graph');

    const inactiveSnapshot = surface.captureRuntimeState({
      tabId: tabA.id,
      reason: 'test-capture-inactive-owner-a'
    });

    expect(inactiveSnapshot).toBeTruthy();
    expect(inactiveSnapshot.fileName).toBe('surface-owner-a.graph');
    expect(inactiveSnapshot.autoDrawEnabled).toBe(false);
    expect(inactiveSnapshot.autoDrawReason).toEqual({ type: 'manual-a' });

    // Capturing A must not project A or copy B's mounted state into A.
    expect(surface.__boundTabId).toBe(tabB.id);
    expect(surface.__getState().fileName).toBe('surface-owner-b.graph');
    expect(surface.__getState().autoDrawEnabled).toBe(true);
    expect(surface.__getState().autoDrawReason).toEqual({ type: 'manual-b' });

    const ownerASession = surface.__testHooks.getSession(tabA.id);
    const ownerBSession = surface.__testHooks.getSession(tabB.id);
    expect(ownerASession?.state?.fileName).toBe('surface-owner-a.graph');
    expect(ownerBSession?.state?.fileName).toBe('surface-owner-b.graph');

    expect(surface.applyRuntimeState({
      fileName: 'surface-owner-a-updated.graph',
      autoDrawEnabled: true,
      autoDrawReason: { type: 'inactive-a-update' }
    }, { tabId: tabA.id, reason: 'test-apply-inactive-owner-a' })).toBe(true);

    // Applying A while B is mounted updates only A's owner record/session.
    expect(surface.__boundTabId).toBe(tabB.id);
    expect(surface.__getState().fileName).toBe('surface-owner-b.graph');
    expect(surface.__getState().autoDrawReason).toEqual({ type: 'manual-b' });
    expect(surface.__testHooks.getSession(tabA.id)?.state?.fileName).toBe('surface-owner-a-updated.graph');
    expect(surface.__testHooks.getSession(tabA.id)?.managers).not.toHaveProperty('fileHandle');
  });

});
