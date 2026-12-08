'use strict';

const { createPayloadTabForSession, registerSessionAssignTabPayloadFixture } = require('../../test-support/sessionAssignTabPayloadTestSetup');

describe('session.assignTabPayload: dirty state', () => {

  let session;

  registerSessionAssignTabPayloadFixture(value => { session = value; });

  const createTabWithPayload = () => createPayloadTabForSession(session);

  test('derived publication preserves user edits and rejects stale or replaced owners', () => {
    const first = createTabWithPayload();
    const sibling = createTabWithPayload();
    const receipt = session.captureDerivedPublicationOwner(first);
    const revision = first.userRevision;
    const sessionRevision = session.workspaceState.sessionRevision;
    session.workspaceState.activeTabId = sibling.id;
    const value = { rows: [1, 2] };
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': value})).toBe(true);
    value.rows.push(3);
    expect(first.payload.config.stats.deferredModel.rows).toEqual([1, 2]);
    expect(sibling.payload.config.stats).toBeUndefined();
    expect(first.userRevision).toBe(revision);
    expect(first.userModified).toBe(false);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(session.workspaceState.sessionRevision).toBeGreaterThan(sessionRevision);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.test': 'parametric'})).toBe(false);
    const unchangedRevision = session.workspaceState.sessionRevision;
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': {rows:[1,2]}})).toBe(false);
    expect(session.workspaceState.sessionRevision).toBe(unchangedRevision);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': null,
      'config.stats.test': 'parametric'})).toBe(false);
    expect(first.payload.config.stats.deferredModel.rows).toEqual([1,2]);
    session.markTabUserModified(first, 'actual-edit', {origin:'user',captureCanonical:false});
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': null})).toBe(false);
    const updated = session.captureDerivedPublicationOwner(first);
    const dirtyRevision = first.userRevision;
    expect(session.publishDerivedTabPayload(updated, {'config.stats.deferredModel': null})).toBe(true);
    expect(first.userRevision).toBe(dirtyRevision);
    expect(first.payloadDirty).toBe(true);
    expect(first.userModified).toBe(true);
    expect(first.lastUserModifiedReason).toBe('actual-edit');
    const index = session.workspaceState.tabs.indexOf(first);
    session.workspaceState.tabs[index] = {...first};
    expect(session.publishDerivedTabPayload(updated, {'config.stats.deferredModel': value})).toBe(false);
  });

  test('canonical lifecycle projections preserve pending result receipts and existing user-edit identity', () => {
    const owner = createTabWithPayload();
    const sibling = createTabWithPayload();
    const receipt = session.captureDerivedPublicationOwner(owner);
    const revision = session.workspaceState.sessionRevision;
    const siblingPayload = JSON.stringify(sibling.payload);
    session.workspaceState.activeTabId = sibling.id;

    expect(session.updateTabPayload(owner, payload => {
      payload.config.showLegend = false;
      return payload;
    }, { reason: 'automatic-legend-default', origin: 'lifecycle' })).toBe(true);
    expect(owner.payload.config.showLegend).toBe(false);
    expect(owner.userRevision).toBe(receipt.userRevision);
    expect(owner.userModified).toBe(false);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(session.workspaceState.sessionRevision).toBeGreaterThan(revision);
    expect(session.isDerivedPublicationCurrent(receipt)).toBe(true);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': {rows:[1,2]}})).toBe(true);
    expect(JSON.stringify(sibling.payload)).toBe(siblingPayload);

    expect(session.updateTabPayload(owner, payload => {
      payload.data[1][0] = 123;
      return payload;
    }, { reason: 'actual-source-edit', origin: 'user' })).toBe(true);
    expect(session.isDerivedPublicationCurrent(receipt)).toBe(false);
    const editedReceipt = session.captureDerivedPublicationOwner(owner);
    const modifiedAt = owner.lastUserModifiedAt;
    expect(session.updateTabPayload(owner, payload => {
      payload.config.showLegend = true;
      return payload;
    }, { reason: 'automatic-legend-default', origin: 'lifecycle' })).toBe(true);
    expect(owner.userModified).toBe(true);
    expect(owner.lastUserModifiedReason).toBe('actual-source-edit');
    expect(owner.lastUserModifiedAt).toBe(modifiedAt);
    expect(session.isDerivedPublicationCurrent(editedReceipt)).toBe(true);
    expect(session.publishDerivedTabPayload(receipt, {'config.stats.deferredModel': null})).toBe(false);
    expect(JSON.stringify(sibling.payload)).toBe(siblingPayload);
  });

  test('export background writes only the owning tab and survives workspace capture', () => {
    const first = createTabWithPayload();
    const second = createTabWithPayload();
    session.workspaceState.activeTabId = first.id;
    expect(session.setExportOptions(first.id, { transparentBackground: true })).toBe(true);
    expect(first.uiState.export.transparentBackground).toBe(true);
    expect(second.uiState?.export).toBeUndefined();
    expect(first.payloadDirty).not.toBe(true);
    expect(first.userModified).toBe(true);
    expect(session.captureWorkspaceUiState(first).export.transparentBackground).toBe(true);
    expect(session.setExportOptions(first.id, { transparentBackground: true })).toBe(false);
    expect(session.setExportOptions(first.id, { transparentBackground: false })).toBe(true);
  });

  test('dirty loaded tab flushes live payload once, then clears payloadDirty', () => {
    const tab = createTabWithPayload();
    tab.loadedFromArchive = true;
    tab.userModified = true;
    tab.payloadDirty = true;
    session.workspaceState.activeTabId = tab.id;
    session.workspaceState.loadedWorkspaces[tab.id] = {
      tabId: tab.id,
      type: tab.type,
      payloadSignature: tab.payloadSignature,
      layoutSignature: tab.layoutSignature
    };
    window.Main.components = {
      registry: {
        box: {
          getPayload: jest.fn(() => ({ type: 'box', data: [['A'], [42]], config: {} }))
        }
      }
    };

    const changed = session.persistActiveTabState(tab, { reason: 'archive-save' });

    expect(changed).toBe(true);
    expect(window.Main.components.registry.box.getPayload).toHaveBeenCalledTimes(1);
    expect(tab.payload.data).toEqual([['A'], [42]]);
    expect(tab.payloadDirty).toBe(false);
    expect(tab.userModified).toBe(true);
    const [metaArg] = window.Main.components.registry.box.getPayload.mock.calls[0] || [];
    expect(metaArg).toEqual(expect.objectContaining({
      tabId: tab.id,
      type: tab.type,
      reason: 'archive-save:authoritative-capture'
    }));
  });

  test('lifecycle dirty reasons do not create user-dirty session state', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = false;

    session.markSessionDirty('activate-switch', { tabId: tab.id, origin: 'lifecycle' });

    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(tab.userModified).toBe(false);
    expect(tab.payloadDirty).toBe(false);
  });

  test('lifecycle-like reason without explicit origin is treated as user dirty', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = false;

    session.markSessionDirty('archive-save', { tabId: tab.id });

    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('persistActiveTabState lifecycle origin can flush state without user-dirty', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = true;
    session.workspaceState.activeTabId = tab.id;
    session.workspaceState.loadedWorkspaces[tab.id] = {
      tabId: tab.id,
      type: tab.type,
      payloadSignature: tab.payloadSignature,
      layoutSignature: tab.layoutSignature
    };
    window.Main.components = {
      registry: {
        box: {
          getPayload: jest.fn(() => ({ type: 'box', data: [['lifecycle-flush']], config: {} }))
        }
      }
    };

    const changed = session.persistActiveTabState(tab, { reason: 'archive-save', origin: 'lifecycle' });

    expect(changed).toBe(true);
    expect(tab.payload.data).toEqual([['lifecycle-flush']]);
    expect(tab.userModified).toBe(false);
    expect(tab.payloadDirty).toBe(false);
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
  });

  test('user modifications set user-dirty session and payload flags', () => {
    const tab = createTabWithPayload();

    const marked = session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });

    expect(marked).toBe(true);
    expect(tab.userModified).toBe(true);
    expect(tab.payloadDirty).toBe(true);
    expect(tab.payloadDirtyReason).toBe('table-cell-edit');
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('layout-only user modifications do not recapture payload from the live projection', async () => {
    const tab = createTabWithPayload();
    session.workspaceState.activeTabId = tab.id;
    window.Main.components = {
      registry: {
        box: { getPayload: jest.fn(() => ({ type: 'box', data: [['live-projection']] })) }
      }
    };
    const capture = jest.spyOn(session, 'captureCanonicalUserMutationState');

    session.markTabUserModified(tab, 'graph-resize', {
      origin: 'user',
      affectsPayload: false
    });
    await new Promise(resolve => setTimeout(resolve, 5));

    expect(capture).not.toHaveBeenCalled();
    expect(tab.payload.data).toEqual([['Lib1', 'Lib2'], [180, 109], [337, 204]]);
  });

  test('clearSessionDirty clears both session and per-tab user dirty state', () => {
    const tab = createTabWithPayload();
    session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });

    session.clearSessionDirty('graph-save-success');

    expect(session.workspaceState.sessionDirty).toBe(false);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(tab.userModified).toBe(false);
    expect(tab.payloadDirty).toBe(false);
  });

  test('stale save cannot clear a newer dirty revision', () => {
    const tab = createTabWithPayload();
    session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });
    const savedRevision = session.workspaceState.sessionRevision;

    session.markTabUserModified(tab, 'table-cell-edit', { origin: 'user' });

    expect(session.clearSessionDirty('graph-save-success', savedRevision)).toBe(false);
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
    expect(tab.userModified).toBe(true);
    expect(tab.payloadDirty).toBe(true);
  });

  test('tab-scoped save clears only the captured tab and keeps sibling edits dirty', () => {
    const savedTab = createTabWithPayload();
    const siblingTab = createTabWithPayload();
    session.markTabUserModified(savedTab, 'axis-thickness', { origin: 'user' });
    session.markTabUserModified(siblingTab, 'title-edit', { origin: 'user' });
    const expectedRevision = session.workspaceState.sessionRevision;
    const coverage = [{ tab: savedTab, userRevision: savedTab.userRevision }];

    const result = session.markTabCoverageSaved(coverage, expectedRevision);

    expect(result).toMatchObject({ status: 'saved', savedTabIds: [savedTab.id], remainingUserEdits: true });
    expect(savedTab.userModified).toBe(false);
    expect(savedTab.payloadDirty).toBe(false);
    expect(siblingTab.userModified).toBe(true);
    expect(session.workspaceState.sessionDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('tab-scoped save leaves a tab dirty when it changes after capture', () => {
    const tab = createTabWithPayload();
    session.markTabUserModified(tab, 'axis-thickness', { origin: 'user' });
    const coverage = [{ tab, userRevision: tab.userRevision }];
    const expectedRevision = session.workspaceState.sessionRevision;
    session.markTabUserModified(tab, 'font-size', { origin: 'user' });

    const result = session.markTabCoverageSaved(coverage, expectedRevision);

    expect(result).toMatchObject({ status: 'stale', savedTabIds: [], remainingUserEdits: true, sessionRevisionMatches: false });
    expect(tab.userModified).toBe(true);
    expect(tab.payloadDirty).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

  test('clean tab on lifecycle activate-switch never reads live payload state', () => {
    // Reproduces the gap where switching tabs (origin: 'lifecycle') triggered a full
    // getPayload() read on the previous tab, even when that tab was clean and
    // loaded-from-disk. A racing component (state.hot still binding) could project
    // a different payload than what was on disk, invalidating the just-restored
    // render cache. Lifecycle-origin persist must be a no-op for clean tabs.
    const tab = createTabWithPayload();
    tab.loadedFromArchive = true;
    tab.userModified = false;
    tab.payloadDirty = false;
    session.workspaceState.activeTabId = tab.id;
    session.workspaceState.loadedWorkspaces[tab.id] = {
      tabId: tab.id,
      type: tab.type,
      payloadSignature: tab.payloadSignature,
      layoutSignature: tab.layoutSignature
    };
    const getPayload = jest.fn(() => ({ type: 'box', data: [['live-leak']], config: {} }));
    window.Main.components = {
      registry: { box: { getPayload } }
    };

    const changed = session.persistActiveTabState(tab, {
      reason: 'activate-switch',
      origin: 'lifecycle'
    });

    expect(changed).toBe(false);
    expect(getPayload).not.toHaveBeenCalled();
    expect(tab.payload.data).toEqual([['Lib1', 'Lib2'], [180, 109], [337, 204]]);
  });

  test('clean canonical payload is preserved when adding a tab', () => {
    const tab = createTabWithPayload();
    tab.userModified = false;
    tab.payloadDirty = false;
    session.workspaceState.activeTabId = tab.id;
    const getPayload = jest.fn(() => ({ type: 'box', data: [['stale-dom']], config: {} }));
    window.Main.components = {
      registry: { box: { getPayload } }
    };

    const changed = session.persistActiveTabState(tab, {
      reason: 'add-tab-before-new',
      origin: 'lifecycle',
      snapshotKind: 'lifecycle-checkpoint'
    });

    expect(changed).toBe(false);
    expect(getPayload).not.toHaveBeenCalled();
    expect(tab.payload.data).toEqual([['Lib1', 'Lib2'], [180, 109], [337, 204]]);
  });

});
