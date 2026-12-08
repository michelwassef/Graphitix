describe('Canonical recovery Prism asset references', () => {
  let originalIndexedDB;
  let records;
  let recordKeys;
  let readFails;

  beforeEach(() => {
    jest.resetModules();
    records = [];
    recordKeys = null;
    readFails = false;
    originalIndexedDB = Object.getOwnPropertyDescriptor(window, 'indexedDB');
    const db = {
      objectStoreNames: { contains: () => true },
      transaction: () => ({ objectStore: () => ({ getAllKeys: () => {
        const request = {};
        queueMicrotask(() => { request.result = recordKeys || records.map(record => record.kind === 'canonical-journal' ? 'meta' : 'tab:' + record.id); request.onsuccess?.(); });
        return request;
      }, getAll: () => {
        const request = {};
        queueMicrotask(() => {
          if (readFails) { request.error = new Error('Journal unreadable'); request.onerror?.(); }
          else { request.result = records; request.onsuccess?.(); }
        });
        return request;
      } }) })
    };
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: {
      open: () => {
        const request = { result: db };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      }
    } });
    window.localStorage.clear();
    window.Main = {};
    window.Shared = {};
    require('../../js/main/documentState.js');
  });

  afterEach(() => {
    window.Main.documentState.dispose();
    if (originalIndexedDB) Object.defineProperty(window, 'indexedDB', originalIndexedDB);
    else delete window.indexedDB;
    window.localStorage.clear();
    delete window.Main;
    delete window.Shared;
  });

  test('unions local and durable journal baselines, previous copies and pending candidates', async () => {
    const meta = { kind: 'canonical-journal', tabOrder: ['tab-a'], sourceDocuments: [
      { sourceId: 'source-a', baselineAssetId: 'baseline-a', previousBaselineAssetId: 'previous-a',
        pendingSave: { candidateAssetId: 'candidate-a' } },
      { sourceId: 'unused-source', baselineAssetId: 'unused-asset' }
    ] };
    const tab = { kind: 'canonical-tab', id: 'tab-a', prismBinding: { sourceId: 'source-a' } };
    records = [meta, tab, { kind: 'canonical-tab', id: 'closed-tab', prismBinding: { sourceId: 'unused-source' } }];
    window.localStorage.setItem('graphitix.canonical-journal.v1', JSON.stringify({
      meta: { ...meta, sourceDocuments: [{ sourceId: 'source-a', baselineAssetId: 'local-newer' }] }, tabs: [tab]
    }));
    expect((await window.Main.documentState.getPrismRecoveryAssetIds()).sort())
      .toEqual(['baseline-a', 'candidate-a', 'local-newer', 'previous-a']);
  });

  test('retains Prism assets referenced by every independent recovery namespace', async () => {
    const scopeA = 'a'.repeat(32);
    const scopeB = 'b'.repeat(32);
    const scoped = (sourceId, baselineAssetId) => [
      { kind: 'canonical-journal', tabOrder: ['workspace-2'], sourceDocuments: [{ sourceId, baselineAssetId }] },
      { kind: 'canonical-tab', id: 'workspace-2', prismBinding: { sourceId } }
    ];
    records = [...scoped('source-a', 'baseline-a'), ...scoped('source-b', 'baseline-b')];
    recordKeys = [scopeA, scopeB].flatMap(scope => [
      'recovery:' + scope + ':meta', 'recovery:' + scope + ':tab:workspace-2'
    ]);
    const [meta, tab] = scoped('source-local', 'baseline-local');
    localStorage.setItem('graphitix.canonical-journal.v1:' + 'c'.repeat(32), JSON.stringify({ meta, tabs: [tab] }));
    expect((await window.Main.documentState.getPrismRecoveryAssetIds()).sort())
      .toEqual(['baseline-a', 'baseline-b', 'baseline-local']);
    records = records.slice(2);
    recordKeys = recordKeys.slice(2);
    expect((await window.Main.documentState.getPrismRecoveryAssetIds()).sort()).toEqual(['baseline-b', 'baseline-local']);
  });

  test('journal read errors propagate instead of claiming there are no recovery references', async () => {
    readFails = true;
    await expect(window.Main.documentState.getPrismRecoveryAssetIds()).rejects.toThrow('Journal unreadable');
  });

  test('corrupt local journals cannot authorize source collection', async () => {
    window.localStorage.setItem('graphitix.canonical-journal.v1', '{broken');
    await expect(window.Main.documentState.getPrismRecoveryAssetIds()).rejects.toThrow();
  });

  test('missing source metadata cannot authorize source collection', async () => {
    records = [{ kind: 'canonical-journal', tabOrder: ['a'], sourceDocuments: [] },
      { kind: 'canonical-tab', id: 'a', prismBinding: { sourceId: 'missing' } }];
    await expect(window.Main.documentState.getPrismRecoveryAssetIds()).rejects.toThrow('descriptor is missing');
  });
});
