const { IDBFactory } = require('fake-indexeddb');
const { createPrismLockManager } = require('../../test-support/prismLockManager');

describe('Prism source asset lifetime', () => {
  let indexedDB;
  let locks;
  let stores;

  beforeEach(() => {
    jest.resetModules();
    indexedDB = new IDBFactory();
    locks = createPrismLockManager();
    stores = [];
    global.window = { Shared: {}, crypto: require('crypto').webcrypto };
    require('../../js/shared/prismAssetStore.js');
  });

  afterEach(async () => {
    for (const store of stores) await store.dispose();
    delete global.window;
  });

  function create(roots = [], recovery = [], extra = {}) {
    const store = window.Shared.prismAssetStore.create({ indexedDB, locks,
      getLiveRoots: () => roots, getRecoveryRoots: async () => recovery, ...extra });
    stores.push(store);
    return store;
  }

  async function keys() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('graphitix-prism-source-assets', 2);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('assets', 'readonly');
        const query = tx.objectStore('assets').getAllKeys();
        let value;
        query.onsuccess = () => { value = query.result; };
        tx.oncomplete = () => { db.close(); resolve(value); };
      };
    });
  }

  test('collects only unreachable assets; live, previous baseline and pending recovery survive', async () => {
    const roots = ['live', 'previous'];
    const recovery = ['pending'];
    const store = create(roots, recovery);
    for (const id of ['live', 'previous', 'pending', 'orphan']) await store.put(id, id);
    expect(await store.collect()).toEqual({ status: 'collected', removed: ['orphan'] });
    expect(await keys()).toEqual(['live', 'pending', 'previous']);
    roots.splice(0);
    recovery.splice(0);
    await store.collect();
    expect(await keys()).toEqual([]);
  });

  test('in-flight snapshots remain pinned until their lease is released', async () => {
    const store = create();
    await store.put('captured', 'original');
    const release = store.retain(['captured']);
    await store.collect();
    expect(await store.get('captured')).toBe('original');
    release();
    await store.collect();
    expect(await keys()).toEqual([]);
  });

  test('operation holds protect newly allocated assets during staging and release on rollback', async () => {
    const store = create();
    const release = store.hold();
    await store.put('staged', 'bytes');
    await store.collect();
    expect(await keys()).toEqual(['staged']);
    release();
    release();
    await store.collect();
    expect(await keys()).toEqual([]);
  });

  test('another live window protects its assets; closed windows leave collectable ownership records', async () => {
    const first = create(['first']);
    const second = create(['second']);
    await first.put('first', 'A');
    await second.put('second', 'B');
    await second.put('old-second', 'C');
    await first.collect();
    expect(await keys()).toEqual(['first', 'old-second', 'second']);
    // The peer explicitly publishes its reduced references without losing its
    // live baseline. A subsequent collection need not wait for it to close.
    await second.collect();
    expect(await keys()).toEqual(['first', 'second']);
    await second.dispose();
    await first.collect();
    expect(await keys()).toEqual(['first']);
  });

  test('recovery roots protect an asset even after its window closes', async () => {
    const first = create(['source']);
    await first.put('source', 'retained');
    await first.dispose();
    const recovery = ['source'];
    const reopened = create([], recovery);
    await reopened.collect();
    expect(await reopened.get('source')).toBe('retained');
    recovery.splice(0);
    await reopened.collect();
    expect(await keys()).toEqual([]);
  });

  test('recovery read failure never authorizes deletion', async () => {
    const store = create([], [], { getRecoveryRoots: async () => { throw new Error('journal unavailable'); } });
    await store.put('recoverable', 'bytes');
    await expect(store.collect()).rejects.toThrow('journal unavailable');
    expect(await keys()).toEqual(['recoverable']);
  });

  test('without cross-window locks, durable collection is deferred', async () => {
    const store = create([], [], { locks: null });
    await store.put('possibly-owned-by-peer', 'bytes');
    expect(await store.collect()).toMatchObject({ status: 'deferred' });
    expect(await keys()).toEqual(['possibly-owned-by-peer']);
  });

  test('roots and new holds acquired during asynchronous collection are respected', async () => {
    const roots = [];
    let releaseRead;
    const store = create(roots, [], { getRecoveryRoots: () => new Promise(resolve => { releaseRead = resolve; }) });
    await store.put('late', 'bytes');
    const pending = store.collect();
    while (!releaseRead) await new Promise(resolve => setImmediate(resolve));
    const release = store.hold();
    releaseRead([]);
    await pending;
    expect(await keys()).toEqual(['late']);
    release();
  });

  test('legacy open clients block storage migration; recovery survives the later upgrade', async () => {
    const legacy = await new Promise((resolve, reject) => {
      const request = indexedDB.open('graphitix-prism-source-assets', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('assets');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise(resolve => {
      const tx = legacy.transaction('assets', 'readwrite');
      tx.objectStore('assets').put('recovery bytes', 'legacy');
      tx.oncomplete = resolve;
    });
    const store = create([], ['legacy']);
    await expect(store.put('new', 'bytes')).rejects.toThrow('Close older Graphitix windows');
    legacy.close();
    await store.collect();
    expect(await store.get('legacy')).toBe('recovery bytes');
    expect(await keys()).toEqual(['legacy']);
  });

  test('recovery metadata selection publishes references before another window can collect', async () => {
    const original = create(['source']);
    await original.put('source', 'original bytes');
    await original.dispose();
    const reader = create();
    const collector = create();
    let finishRead;
    let finishConsumption;
    const consumed = new Promise(resolve => { finishConsumption = resolve; });
    const recovery = reader.withReferences(
      () => new Promise(resolve => { finishRead = resolve; }),
      value => value.ids,
      async () => { await consumed; return reader.get('source'); }
    );
    while (!finishRead) await new Promise(resolve => setImmediate(resolve));
    const collecting = collector.collect();
    // The backing journal may now be cleared. Its selected copy is already
    // inside the lifecycle lock and becomes a reader lease before GC proceeds.
    finishRead({ ids: ['source'] });
    await collecting;
    expect(await keys()).toEqual(['source']);
    finishConsumption();
    await expect(recovery).resolves.toBe('original bytes');
    await reader.collect();
    expect(await keys()).toEqual([]);
  });
});
