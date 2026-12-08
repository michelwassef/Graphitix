const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { COMPONENT_MATRIX, openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { activateTab } = require('../helpers/uiDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

async function writeOwnerNote(page, component, value) {
  await page.evaluate(({type, value}) => {
    const tab = window.Main.session.workspaceState.tabs.find(t => t.id === window.Main.session.workspaceState.activeTabId);
    if(tab.type !== type) throw new Error('Wrong active owner');
    const root = window.Shared.workspaceTabs.getMountedRoot(tab, type);
    const editor = root?.querySelector('.shared-notes__editor, .shared-notes__textarea');
    if(!editor) throw new Error('Missing notes editor');
    if(editor instanceof HTMLTextAreaElement) editor.value = value;
    else editor.textContent = value;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }, {type:component.type,value});
}

async function readOwnerNote(page, type, tabId) {
  return page.evaluate(async ({type,tabId}) => {
    const module = window.Components[type];
    const tab = window.Main.session.workspaceState.tabs.find(t => t.id === tabId);
    const snapshot = await module.captureRuntimeState({tab,tabId});
    const payload = module.getPayload({tab,tabId});
    const active = window.Main.session.workspaceState.activeTabId === tabId;
    const editor = active ? window.Shared.workspaceTabs.getMountedRoot(tab,type)?.querySelector('.shared-notes__editor, .shared-notes__textarea') : null;
    return {
      note: (payload?.config?.notes || payload?.notes)?.text,
      runtime: snapshot?.notes?.text ?? snapshot?.ownedRuntime?.notes?.text,
      editor: editor ? (editor instanceof HTMLTextAreaElement ? editor.value : editor.innerHTML) : null,
      legacy: !!snapshot?.__internalState,
      active,
      bound:module.__boundTabId
    };
  }, {type,tabId});
}

for(const component of COMPONENT_MATRIX){
  test(`inactive runtime capture and restore preserve ${component.type} owners`, async ({ page }) => {
    test.setTimeout(120_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await writeOwnerNote(page, component, 'Owner A notes');
    const ownerA = await page.evaluate(async type => {
      const tab = window.Main.session.workspaceState.tabs.find(t => t.id === window.Main.session.workspaceState.activeTabId);
      await window.Main.session.persistUserModifiedTabState(tab, { reason: 'owner-note-a', origin: 'user' });
      return tab.id;
    }, component.type);
    const aBefore = await readOwnerNote(page,component.type,ownerA);
    expect(aBefore.note).toBe('Owner A notes');
    expect(aBefore.runtime).toBe('Owner A notes');
    expect(aBefore.legacy).toBe(false);
    await openComponentFromWelcome(page, component, { first: false, loadExample: true });
    const ownerB = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
    expect(ownerB).not.toBe(ownerA);
    await writeOwnerNote(page, component, 'Owner B notes');
    const beforeB = await readOwnerNote(page,component.type,ownerB);
    expect(beforeB.note).toBe('Owner B notes');
    const result = await page.evaluate(async ({type,ownerA,ownerB}) => {
      const module=window.Components[type];
      const snapshot=await module.captureRuntimeState({tabId:ownerA});
      const applied=await module.applyRuntimeState(snapshot,{tabId:ownerA,reason:'inactive-runtime-isolation'});
      const foreign=await module.applyRuntimeState(snapshot,{tabId:ownerB,reason:'wrong-owner-rejection'});
      const conflicting=await module.applyRuntimeState({...snapshot,tabId:ownerB,
        __internalState:{tabId:ownerB,componentKey:type,targets:{notesState:{text:'Owner A notes'}}}
      },{tabId:ownerB,reason:'conflicting-owner-rejection'});
      return { applied,foreign,conflicting,bound:module.__boundTabId,
        active:window.Main.session.workspaceState.activeTabId };
    }, {type:component.type,ownerA,ownerB});
    expect(result.applied).toBe(true);
    expect(result.foreign).toBe(false);
    expect(result.conflicting).toBe(false);
    expect(result.active).toBe(ownerB);
    expect(result.bound).toBe(ownerB);
    expect(await readOwnerNote(page,component.type,ownerB)).toEqual(beforeB);
    const inactiveA = await readOwnerNote(page,component.type,ownerA);
    expect(inactiveA.note).toBe('Owner A notes');
    expect(inactiveA.runtime).toBe('Owner A notes');
    expect(inactiveA.legacy).toBe(false);
    await activateTab(page,ownerA,component);
    expect((await readOwnerNote(page,component.type,ownerA)).editor).toBe('Owner A notes');
    await activateTab(page,ownerB,component);
    expect((await readOwnerNote(page,component.type,ownerB)).editor).toBe('Owner B notes');
    const archive=await buildWorkspaceArchive(page,{scope:'workspace'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:component.type});
    await waitForComponentOwnerReady(page,component.type,{requireMountedRoot:true,requireIdle:true});
    const reopened=await page.evaluate(type=>window.Main.session.workspaceState.tabs.filter(t=>t.type===type)
      .map(t=>({id:t.id,note:(t.payload?.config?.notes||t.payload?.notes)?.text})),component.type);
    expect(reopened.map(t=>t.note).sort()).toEqual(['Owner A notes','Owner B notes']);
    for(const entry of reopened){
      await activateTab(page,entry.id,component);
      expect((await readOwnerNote(page,component.type,entry.id)).editor).toBe(entry.note);
    }
    expect(issues.critical).toEqual([]);
  });
}

// Exercise the capture boundary independently of tab-switch side effects.
// A lazy tab is indexed with its own payload, but has no mounted session.
for (const component of COMPONENT_MATRIX) {
  test('lazy capture and publication failure are owner-safe: ' + component.type, async ({ page }) => {
    test.setTimeout(60_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await writeOwnerNote(page, component, 'Mounted owner only');
    const result = await page.evaluate(async type => {
      const main = window.Main.session;
      const module = window.Components[type];
      const active = main.getActiveTab();
      await main.persistUserModifiedTabState(active, { reason: 'lazy-owner-note', origin: 'user' });
      const lazy = main.createTab({ type, title: 'Uninitialized owner', payload: module.createEmptyPayload() });
      main.workspaceState.tabs.push(lazy);
      try {
        const lazySnapshot = module.captureRuntimeState({ tab: lazy, tabId: lazy.id });
        const workspace = window.Shared.workspaceTabs;
        const storedLazy = workspace.getLifecycleRuntimeSnapshot(lazy, type);
        const originalStore = workspace.setRuntimeSnapshot;
        let rejected;
        try {
          workspace.setRuntimeSnapshot = () => null;
          rejected = module.captureRuntimeState({ tab: active, tabId: active.id });
        } finally {
          workspace.setRuntimeSnapshot = originalStore;
        }
        const current = module.captureRuntimeState({ tab: active, tabId: active.id });
        const payload = module.getPayload({ tabId: active.id });
        return {
          lazySnapshot: lazySnapshot && {
            tabId: lazySnapshot.tabId,
            notes: lazySnapshot.notes || lazySnapshot.ownedRuntime?.notes
          },
          storedLazy: !!storedLazy,
          rejected: rejected === null,
          currentOwner: current?.__runtimeOwner?.tabId,
          activeId: active.id,
          stillActive: main.workspaceState.activeTabId === active.id && module.__boundTabId === active.id,
          note: (payload.config?.notes || payload.notes)?.text
        };
      } finally {
        window.Shared.workspaceTabs.disposeTab(lazy, { type, reason: 'test-lazy-owner-dispose' });
        main.workspaceState.tabs.splice(main.workspaceState.tabs.indexOf(lazy), 1);
      }
    }, component.type);
    expect(result.lazySnapshot).toBeNull();
    expect(result.storedLazy).toBe(false);
    expect(result.rejected).toBe(true);
    expect(result.currentOwner).toBe(result.activeId);
    expect(result.stillActive).toBe(true);
    expect(result.note).toBe('Mounted owner only');
  });
}
