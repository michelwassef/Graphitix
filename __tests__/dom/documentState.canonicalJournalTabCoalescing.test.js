describe('documentState canonical journal tab coalescing', () => {
  let stores;
  let pendingTransactions;
  let originalIndexedDb;
  const keys = () => window.Main.documentState.getRecoveryStorageKeys();
  const journalKey = key => keys().prefix + key;

  function createControlledIndexedDb() {
    stores = new Map();
    pendingTransactions = [];
    const database = {
      objectStoreNames: {
        contains: name => stores.has(name)
      },
      createObjectStore(name) {
        stores.set(name, new Map());
        return {};
      },
      transaction(storeName) {
        const operations = [];
        let completeHandler = null;
        let errorHandler = null;
        const transaction = {
          error: null,
          objectStore() {
            return {
              getAllKeys() {
                const request = {};
                queueMicrotask(() => {
                  request.result = Array.from(stores.get(storeName).keys());
                  request.onsuccess?.();
                });
                return request;
              },
              put(value, key) {
                operations.push({ value, key });
              },
              delete(key) {
                operations.push({ deleteKey:key });
              },
              clear() {
                operations.push({ clear:true });
              }
            };
          },
          set oncomplete(handler) {
            completeHandler = handler;
            pendingTransactions.push({
              storeName,
              get operationKinds() { return operations.map(operation => operation.clear ? 'clear'
                : Object.prototype.hasOwnProperty.call(operation, 'deleteKey') ? 'delete'
                : 'put'); },
              complete() {
                const store = stores.get(storeName);
                operations.forEach(operation => {
                  if(operation.clear){
                    store.clear();
                  }else if(Object.prototype.hasOwnProperty.call(operation, 'deleteKey')){
                    store.delete(operation.deleteKey);
                  }else{
                    store.set(operation.key, operation.value);
                  }
                });
                completeHandler?.();
              },
              fail(error = new Error('Injected IndexedDB transaction failure.')) {
                transaction.error = error;
                errorHandler?.();
              }
            });
          },
          set onerror(handler) {
            errorHandler = handler;
          }
        };
        return transaction;
      }
    };
    return {
      open: jest.fn(() => {
        const request = { result: database };
        queueMicrotask(() => {
          request.onupgradeneeded?.();
          request.onsuccess?.();
        });
        return request;
      })
    };
  }

  async function flushMicrotasks() {
    for (let pass = 0; pass < 12; pass += 1) {
      await Promise.resolve();
    }
  }

  async function waitForTransactionCount(count) {
    for (let pass = 0; pass < 30 && pendingTransactions.length < count; pass += 1) {
      await flushMicrotasks();
    }
    expect(pendingTransactions.length).toBeGreaterThanOrEqual(count);
  }

  test('journal writes lease captured source assets through transaction completion', async () => {
    const release = jest.fn();
    window.Main.prismDocuments = { retainSourceAssets: jest.fn(() => release) };
    const source = { sourceId: 'source-a', baselineAssetId: 'baseline-a' };
    const workspaceState = {
      tabs: [{ id: 'tab-a', type: 'box', payload: { type: 'box' }, prismBinding: { sourceId: 'source-a' } }],
      sourceDocuments: [source, { sourceId: 'closed-source', baselineAssetId: 'unused' }],
      activeTabId: 'tab-a', sessionUserDirty: true, sessionRevision: 1
    };
    window.Main.documentState.init({ session: {}, sessionActions: {}, workspaceState,
      getSessionActionsContext: () => ({ workspaceState }), dom: {} });
    window.Main.documentState.scheduleCanonicalJournal({ tabId: 'tab-a' }, { skipSessionFlush: true });
    await waitForTransactionCount(1);
    expect(window.Main.prismDocuments.retainSourceAssets).toHaveBeenCalledWith([source]);
    expect(release).not.toHaveBeenCalled();
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    expect(release).toHaveBeenCalledTimes(1);
    expect(stores.get('canonical-journal').get(journalKey('meta')).sourceDocuments).toEqual([source]);
  });

  beforeEach(() => {
    jest.resetModules();
    originalIndexedDb = Object.getOwnPropertyDescriptor(window, 'indexedDB');
    Object.defineProperty(window, 'indexedDB', {
      value: createControlledIndexedDb(),
      configurable: true
    });
    window.localStorage.clear();
    window.Main = {};
    window.Shared = { isDebugEnabled: () => false };
    require('../../js/main/snapshotPolicy.js');
    require('../../js/main/documentState.js');
  });

  afterEach(() => {
    window.Main?.documentState?.dispose?.();
    delete window.Main;
    delete window.Shared;
    if (originalIndexedDb) {
      Object.defineProperty(window, 'indexedDB', originalIndexedDb);
    } else {
      delete window.indexedDB;
    }
  });

  test('preview publication updates only its owner journal record without a user revision', async () => {
    const tabs = ['a', 'b'].map(id => ({
      id, type: 'box', payload: { type: 'box', marker: id },
      payloadSignature: id, layoutSignature: 'layout-' + id
    }));
    const workspaceState = { tabs, activeTabId: 'b', documentGeneration: 1,
      sessionUserDirty: true, sessionRevision: 7 };
    const session = window.Main.session = {
      workspaceState, flushCanonicalUserMutationState: jest.fn().mockResolvedValue(true)
    };
    require('../../js/main/previews.js');
    const previews = window.Main.previews;
    const documentState = window.Main.documentState;
    documentState.init({ session, sessionActions: {}, workspaceState,
      getSessionActionsContext: () => ({ session, workspaceState }), dom: {} });
    documentState.scheduleCanonicalJournal({ tabId: 'b' });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    const baselineB = stores.get('canonical-journal').get(journalKey('tab:b'));

    const owner = tabs[0];
    owner.previewMarkup = '<svg xmlns="http://www.w3.org/2000/svg"><text>A</text></svg>';
    owner.previewSignature = owner.payloadSignature;
    owner.previewMeta = { format: 'svg', layoutSignature: owner.layoutSignature };
    previews.syncTabPreviewIndicator(owner, { changed: true });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    const journal = stores.get('canonical-journal');
    expect(journal.get(journalKey('tab:a'))).toMatchObject({
      previewMarkup: owner.previewMarkup, previewSignature: 'a', payload: owner.payload
    });
    expect(journal.get(journalKey('tab:b'))).toBe(baselineB);
    expect(journal.get(journalKey('meta')).revision).toBe(7);
    expect(workspaceState.sessionRevision).toBe(7);

    previews.syncTabPreviewIndicator(owner);
    previews.syncTabPreviewIndicator({ ...owner }, { changed: true });
    await flushMicrotasks();
    expect(pendingTransactions).toHaveLength(0);

    previews.clearTabPreview(owner);
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    expect(journal.get(journalKey('tab:a')).previewMarkup).toBeUndefined();
    expect(workspaceState.sessionRevision).toBe(7);
  });

  test('hidden Graph owner journal records never carry preview artifacts', async () => {
    const owner = {
      id: 'hidden-owner', type: 'box', payload: { type: 'box', marker: 'h' },
      payloadSignature: 'h', layoutSignature: 'layout-h',
      uiState: { panelVisibility: { graph: false, statistics: true } }
    };
    const workspaceState = { tabs: [owner], activeTabId: owner.id, documentGeneration: 1,
      sessionUserDirty: true, sessionRevision: 9 };
    const session = window.Main.session = {
      workspaceState, flushCanonicalUserMutationState: jest.fn().mockResolvedValue(true)
    };
    require('../../js/main/previews.js');
    const previews = window.Main.previews;
    const documentState = window.Main.documentState;
    documentState.init({ session, sessionActions: {}, workspaceState,
      getSessionActionsContext: () => ({ session, workspaceState }), dom: {} });
    owner.previewMarkup = '<svg xmlns="http://www.w3.org/2000/svg"><text>stale</text></svg>';
    owner.previewSignature = 'h';
    owner.previewMeta = { format: 'svg', layoutSignature: 'layout-h' };
    expect(previews.captureCurrentPreview(owner)).toBeNull();
    documentState.scheduleCanonicalJournal({ tabId: owner.id });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    const record = stores.get('canonical-journal').get(journalKey('tab:hidden-owner'));
    expect(record.uiState).toEqual({ panelVisibility: { graph: false, statistics: true } });
    expect(record.previewMarkup).toBeUndefined();
    expect(record.previewSignature).toBeUndefined();
    expect(record.previewMeta).toBeUndefined();
  });

  test('keeps canonical local journal data when optional thumbnails exhaust quota', () => {
    const tab = {
      id: 'a', type: 'box', payload: { type: 'box', data: [['A'], [1]] },
      payloadSignature: 'payload', layoutSignature: 'layout',
      previewMarkup: '<svg xmlns="http://www.w3.org/2000/svg"><text>A</text></svg>',
      previewSignature: 'payload', previewMeta: { format: 'svg', layoutSignature: 'layout' }
    };
    const workspaceState = { tabs: [tab], activeTabId: 'a', sessionUserDirty: true, sessionRevision: 4 };
    const session = window.Main.session = { workspaceState };
    require('../../js/main/previews.js');
    window.Main.documentState.init({ session, sessionActions: {}, workspaceState,
      getSessionActionsContext: () => ({ session, workspaceState }), dom: {} });
    const original = Storage.prototype.setItem;
    const setter = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function(key, value) {
      if (key === keys().local && JSON.parse(value).tabs.some(record => record.previewMarkup)) {
        throw new DOMException('Quota exhausted', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    });
    try {
      expect(window.Main.documentState.persistCanonicalJournalNow()).toBe(true);
      expect(setter.mock.calls.filter(([key]) => key === keys().local)).toHaveLength(2);
      const journal = JSON.parse(localStorage.getItem(keys().local));
      expect(journal.meta.revision).toBe(4);
      expect(journal.tabs[0].payload).toEqual(tab.payload);
      expect(journal.tabs[0].previewMarkup).toBeUndefined();
      expect(journal.tabs[0].previewSignature).toBeUndefined();
      expect(journal.tabs[0].previewMeta).toBeUndefined();
      expect(window.Main.previews.captureCurrentPreview(tab)?.previewMarkup).toBe(tab.previewMarkup);
    } finally {
      setter.mockRestore();
    }
  });

  test('keeps every changed tab when journal requests queue behind an active write', async () => {
    const tabIds = ['tab-a', 'tab-b', 'tab-c'];
    const workspaceState = {
      tabs: tabIds.map(id => ({
        id,
        type: 'box',
        isWelcome: false,
        title: id,
        payload: { type: 'box', marker: `old-${id}` },
        layoutState: {},
        uiState: {}
      })),
      activeTabId: 'tab-a',
      sessionUserDirty: true,
      sessionDirty: true,
      sessionRevision: 1,
      sessionFileName: 'journal-test.graph',
      sessionFileScope: 'tab',
      sessionFileTabId: 'tab-a'
    };
    const session = { flushCanonicalUserMutationState: jest.fn().mockResolvedValue(true) };
    window.Main.documentState.init({
      session,
      sessionActions: {},
      workspaceState,
      getSessionActionsContext: () => ({ session, workspaceState }),
      dom: {}
    });

    const schedule = tabId => window.Main.documentState.scheduleCanonicalJournal(
      { tabId },
      { skipSessionFlush: true }
    );

    // Establish a complete baseline journal so later writes are partial by tab.
    schedule('tab-a');
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();

    workspaceState.tabs.forEach(tab => {
      tab.payload.marker = `new-${tab.id}`;
    });

    // Hold the first partial write open while two other owners queue changes.
    schedule('tab-a');
    await waitForTransactionCount(1);
    schedule('tab-b');
    schedule('tab-c');
    pendingTransactions.shift().complete();
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();

    const journal = stores.get('canonical-journal');
    expect(journal.get(journalKey('meta'))).toEqual(expect.objectContaining({
      fileScope: 'tab',
      fileTargetTabId: 'tab-a'
    }));
    const recoveredMarkers = Object.fromEntries(tabIds.map(id => [
      id,
      journal.get(journalKey('tab:' + id))?.payload?.marker || null
    ]));
    expect(recoveredMarkers).toEqual({
      'tab-a': 'new-tab-a',
      'tab-b': 'new-tab-b',
      'tab-c': 'new-tab-c'
    });
  });

  test('superseding a captured partial journal retains the earlier owner coverage', async () => {
    const workspaceState = {
      tabs: ['a','b','c'].map(id => ({
        id, type:'box', payload:{type:'box', marker:'old-'+id}
      })),
      activeTabId:'a', sessionUserDirty:true, sessionDirty:true,
      sessionRevision:1, documentGeneration:1
    };
    const session = { flushCanonicalUserMutationState:jest.fn().mockResolvedValue(true) };
    const documentState = window.Main.documentState;
    documentState.init({
      session, sessionActions:{}, workspaceState,
      getSessionActionsContext:()=>({session,workspaceState}), dom:{}
    });
    documentState.scheduleCanonicalJournal({tabId:'a'});
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();

    let releaseCapture;
    session.flushCanonicalUserMutationState.mockImplementationOnce(() => new Promise(resolve => {
      releaseCapture = resolve;
    }));
    workspaceState.tabs[0].payload.marker = 'new-a';
    workspaceState.tabs[1].payload.marker = 'new-b';
    workspaceState.sessionRevision = 2;
    documentState.scheduleCanonicalJournal({tabId:'a', affectedTabIds:['a','b']});
    await flushMicrotasks();
    expect(typeof releaseCapture).toBe('function');
    expect(pendingTransactions).toHaveLength(0);

    workspaceState.tabs[2].payload.marker = 'new-c';
    workspaceState.sessionRevision = 3;
    documentState.scheduleCanonicalJournal({tabId:'c'});
    releaseCapture(true);
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    const journal = stores.get('canonical-journal');
    expect(journal.get(journalKey('meta')).revision).toBe(3);
    expect(['a','b','c'].map(id=>journal.get(journalKey('tab:'+id)).payload.marker))
      .toEqual(['new-a','new-b','new-c']);
  });

  test('an older recovery clear cannot erase a newer canonical journal revision', async () => {
    const workspaceState = {
      tabs:[{
        id:'tab-a',
        type:'box',
        isWelcome:false,
        title:'A',
        payload:{ type:'box', marker:'revision-1' },
        layoutState:{},
        uiState:{}
      }],
      activeTabId:'tab-a',
      sessionUserDirty:false,
      sessionDirty:false,
      sessionRevision:1,
      sessionFileName:'journal-clear-race.graph',
      sessionFileScope:'workspace'
    };
    const session = { flushCanonicalUserMutationState:jest.fn().mockResolvedValue(true) };
    window.Main.documentState.init({
      session,
      sessionActions:{},
      workspaceState,
      getSessionActionsContext:() => ({ session, workspaceState }),
      dom:{}
    });

    const clearPromise = window.Main.documentState.clearRecoverySnapshot('old-clean-revision', 1);
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('snapshots');

    workspaceState.sessionRevision = 2;
    workspaceState.sessionUserDirty = true;
    workspaceState.sessionDirty = true;
    workspaceState.tabs[0].payload.marker = 'revision-2';
    window.Main.documentState.scheduleCanonicalJournal({ tabId:'tab-a' }, { skipSessionFlush:true });
    await flushMicrotasks();
    expect(pendingTransactions.map(transaction => transaction.storeName)).toEqual(['snapshots']);

    const recoveryClear = pendingTransactions.find(transaction => transaction.storeName === 'snapshots');
    expect(recoveryClear).toBeTruthy();
    pendingTransactions.splice(pendingTransactions.indexOf(recoveryClear), 1)[0].complete();
    await waitForTransactionCount(1);
    const journalWrite = pendingTransactions.find(transaction => transaction.storeName === 'canonical-journal');
    expect(journalWrite?.operationKinds).toEqual(['put', 'put']);
    pendingTransactions.splice(pendingTransactions.indexOf(journalWrite), 1)[0].complete();
    await clearPromise;
    await flushMicrotasks();

    expect(stores.get('canonical-journal').get(journalKey('meta'))?.revision).toBe(2);
    expect(stores.get('canonical-journal').get(journalKey('tab:tab-a'))?.payload?.marker).toBe('revision-2');
  });

  test('a failed desktop snapshot clear still clears the independent IndexedDB journal and reports failure', async () => {
    const workspaceState = {
      tabs:[{
        id:'tab-a', type:'box', isWelcome:false, title:'A',
        payload:{ type:'box', marker:'revision-1' }, layoutState:{}, uiState:{}
      }],
      activeTabId:'tab-a', sessionUserDirty:true, sessionDirty:true, sessionRevision:1,
      sessionFileName:'journal-clear-desktop.graph', sessionFileScope:'workspace'
    };
    const session = { flushCanonicalUserMutationState:jest.fn().mockResolvedValue(true) };
    window.Main.documentState.init({
      session,
      sessionActions:{},
      workspaceState,
      getSessionActionsContext:() => ({ session, workspaceState }),
      dom:{}
    });
    window.Main.documentState.scheduleCanonicalJournal({ tabId:'tab-a' }, { skipSessionFlush:true });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    expect(stores.get('canonical-journal').size).toBeGreaterThan(0);

    window.desktop = {
      isDesktop:true,
      clearRecoverySnapshot:jest.fn().mockRejectedValue(new Error('injected desktop delete failure'))
    };
    const clearPromise = window.Main.documentState.clearRecoverySnapshot('desktop-clear-failure', 1, { allowDirty:true });
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('canonical-journal');
    pendingTransactions.shift().complete();

    await expect(clearPromise).resolves.toBe(false);
    expect(window.desktop.clearRecoverySnapshot).toHaveBeenCalledTimes(1);
    expect(stores.get('canonical-journal').size).toBe(0);
    delete window.desktop;
  });

  test('a failed web snapshot transaction still clears its journal and can be retried at the same revision', async () => {
    const workspaceState = {
      tabs:[{
        id:'tab-a', type:'box', isWelcome:false, title:'A',
        payload:{ type:'box', marker:'revision-1' }, layoutState:{}, uiState:{}
      }],
      activeTabId:'tab-a', sessionUserDirty:true, sessionDirty:true, sessionRevision:1,
      sessionFileName:'journal-clear-web.graph', sessionFileScope:'workspace'
    };
    const session = { flushCanonicalUserMutationState:jest.fn().mockResolvedValue(true) };
    window.Main.documentState.init({
      session,
      sessionActions:{},
      workspaceState,
      getSessionActionsContext:() => ({ session, workspaceState }),
      dom:{}
    });
    window.Main.documentState.scheduleCanonicalJournal({ tabId:'tab-a' }, { skipSessionFlush:true });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    stores.get('snapshots').set(keys().snapshot, { meta:{ revision:1 }, blob:{ size:1 } });

    const clearPromise = window.Main.documentState.clearRecoverySnapshot('web-clear-failure', 1, { allowDirty:true });
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('snapshots');
    pendingTransactions.shift().fail(new Error('injected web snapshot transaction failure'));
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('canonical-journal');
    pendingTransactions.shift().complete();

    await expect(clearPromise).resolves.toBe(false);
    expect(stores.get('snapshots').has(keys().snapshot)).toBe(true);
    expect(stores.get('canonical-journal').size).toBe(0);

    const retryPromise = window.Main.documentState.clearRecoverySnapshot('web-clear-retry', 1, { allowDirty:true });
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('snapshots');
    pendingTransactions.shift().complete();
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('canonical-journal');
    pendingTransactions.shift().complete();

    await expect(retryPromise).resolves.toBe(true);
    expect(stores.get('snapshots').has(keys().snapshot)).toBe(false);
    expect(stores.get('canonical-journal').size).toBe(0);
  });

  test('partial journal pruning and recovery clear preserve sibling workspace records', async () => {
    const workspaceState = {
      tabs: [{ id: 'tab-a', type: 'box', isWelcome: false, title: 'A',
        payload: { type: 'box' }, layoutState: {}, uiState: {} }],
      activeTabId: 'tab-a', sessionUserDirty: true, sessionDirty: true, sessionRevision: 1,
      sessionFileName: 'isolated.graph', sessionFileScope: 'workspace'
    };
    const session = { flushCanonicalUserMutationState: jest.fn().mockResolvedValue(true) };
    const documentState = window.Main.documentState;
    documentState.init({ session, sessionActions: {}, workspaceState,
      getSessionActionsContext: () => ({ session, workspaceState }), dom: {} });
    documentState.scheduleCanonicalJournal({ tabId: 'tab-a' }, { skipSessionFlush: true });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();

    const foreign = 'recovery:' + 'f'.repeat(32) + ':';
    const journal = stores.get('canonical-journal');
    const peerEntries = new Map([
      [foreign + 'meta', { kind: 'canonical-journal' }],
      [foreign + 'tab:tab-a', { kind: 'canonical-tab', id: 'tab-a' }],
      [foreign + 'dataset:source-a', { kind: 'canonical-dataset', id: 'source-a' }],
      ['meta', { kind: 'canonical-journal' }],
      ['dataset:source-a', { kind: 'canonical-dataset', id: 'source-a' }]
    ]);
    for (const [key, record] of peerEntries) journal.set(key, record);
    journal.set(journalKey('dataset:source-a'), { kind: 'canonical-dataset', id: 'source-a' });
    const snapshots = stores.get('snapshots');
    const peerSnapshot = { meta: { revision: 1 }, blob: { size: 2 } };
    snapshots.set(foreign + 'active-recovery', peerSnapshot);
    snapshots.set(keys().snapshot, { meta: { revision: 1 }, blob: { size: 1 } });

    workspaceState.sessionRevision = 2;
    documentState.scheduleCanonicalJournal({ tabId: 'tab-a' }, { skipSessionFlush: true });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    expect(journal.has(journalKey('dataset:source-a'))).toBe(false);
    for (const [key, record] of peerEntries) expect(journal.get(key)).toBe(record);

    const clearing = documentState.clearRecoverySnapshot('scoped-clear', 2, { allowDirty: true });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await expect(clearing).resolves.toBe(true);
    expect(journal).toEqual(peerEntries);
    expect(snapshots.get(foreign + 'active-recovery')).toBe(peerSnapshot);
    expect(snapshots.has(keys().snapshot)).toBe(false);
  });

  test('a failed IndexedDB journal clear reports failure after deleting the web snapshot', async () => {
    const workspaceState = {
      tabs:[{
        id:'tab-a', type:'box', isWelcome:false, title:'A',
        payload:{ type:'box', marker:'revision-1' }, layoutState:{}, uiState:{}
      }],
      activeTabId:'tab-a', sessionUserDirty:true, sessionDirty:true, sessionRevision:1,
      sessionFileName:'journal-clear-order.graph', sessionFileScope:'workspace'
    };
    const session = { flushCanonicalUserMutationState:jest.fn().mockResolvedValue(true) };
    window.Main.documentState.init({
      session,
      sessionActions:{},
      workspaceState,
      getSessionActionsContext:() => ({ session, workspaceState }),
      dom:{}
    });
    window.Main.documentState.scheduleCanonicalJournal({ tabId:'tab-a' }, { skipSessionFlush:true });
    await waitForTransactionCount(1);
    pendingTransactions.shift().complete();
    await flushMicrotasks();
    stores.get('snapshots').set(keys().snapshot, { meta:{ revision:1 }, blob:{ size:1 } });
    expect(stores.get('canonical-journal').size).toBeGreaterThan(0);

    const clearPromise = window.Main.documentState.clearRecoverySnapshot('journal-clear-failure', 1, { allowDirty:true });
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('snapshots');
    pendingTransactions.shift().complete();
    await waitForTransactionCount(1);
    expect(pendingTransactions[0].storeName).toBe('canonical-journal');
    pendingTransactions.shift().fail(new Error('injected journal transaction failure'));

    await expect(clearPromise).resolves.toBe(false);
    expect(stores.get('snapshots').has(keys().snapshot)).toBe(false);
    expect(stores.get('canonical-journal').size).toBeGreaterThan(0);
  });
});
