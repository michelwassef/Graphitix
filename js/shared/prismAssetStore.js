(function() {
  'use strict';

  const Shared = window.Shared = window.Shared || {};
  const DATABASE = 'graphitix-prism-source-assets';
  // Version 1 clients do not participate in lifetime tracking. Their open
  // connections must block this upgrade rather than permit unsafe collection.
  const VERSION = 2;
  const MUTEX = `${DATABASE}:lifecycle-v2`;
  const OWNER_PREFIX = `${DATABASE}:owner:`;

  function create(options = {}) {
    const locks = options.locks || window.navigator?.locks;
    const indexedDB = options.indexedDB || window.indexedDB;
    const ownerId = options.ownerId || window.crypto?.randomUUID?.()
      || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const blobs = new Map();
    const known = new Set();
    const leases = new Map();
    let databasePromise;
    let ownerReady;
    let ownerLifetime;
    let releaseOwner;
    let disposed = false;
    let holds = 0;
    let queue = Promise.resolve();

    function open() {
      if (databasePromise) return databasePromise;
      databasePromise = new Promise((resolve, reject) => {
        if (!indexedDB) { reject(new Error('Prism source storage is unavailable.')); return; }
        const request = indexedDB.open(DATABASE, VERSION);
        let cancelled = false;
        request.onupgradeneeded = () => {
          for (const name of ['assets', 'owners']) {
            if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          if (cancelled) { db.close(); return; }
          db.onversionchange = () => { db.close(); databasePromise = null; };
          resolve(db);
        };
        request.onerror = () => reject(request.error || new Error('Could not open Prism source storage.'));
        request.onblocked = () => {
          cancelled = true;
          reject(new Error('Close older Graphitix windows before updating Prism source storage.'));
        };
      });
      databasePromise.catch(() => { databasePromise = null; });
      return databasePromise;
    }

    function transact(db, names, mode, execute) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(names, mode);
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('Prism source storage transaction failed.'));
        try { execute(tx, value => { result = value; }); }
        catch (error) { tx.abort(); reject(error); }
      });
    }

    function ready() {
      if (disposed) return Promise.reject(new Error('Prism source storage has been disposed.'));
      if (!locks?.request) return Promise.resolve();
      if (!ownerReady) {
        ownerReady = new Promise((resolve, reject) => {
          const held = new Promise(done => { releaseOwner = done; });
          ownerLifetime = locks.request(`${OWNER_PREFIX}${ownerId}`, { mode: 'exclusive' }, async () => {
            resolve();
            await held;
          }).catch(reject);
        });
      }
      return ownerReady;
    }

    function locked(operation) {
      const run = async () => {
        await ready();
        return locks?.request ? locks.request(MUTEX, { mode: 'exclusive' }, operation) : operation();
      };
      const next = queue.then(run, run);
      queue = next.catch(() => {});
      return next;
    }

    function retain(ids) {
      const token = {};
      leases.set(token, new Set(Array.from(ids || [], String).filter(Boolean)));
      return () => leases.delete(token);
    }

    function pinned() {
      return new Set([...(holds ? known : []), ...[...leases.values()].flatMap(ids => [...ids])]);
    }

    function hold() {
      holds++;
      let released = false;
      return () => { if (!released) { released = true; holds--; } };
    }

    async function put(id, blob) {
      return locked(async () => {
        const db = await open();
        known.add(id);
        await transact(db, ['assets', 'owners'], 'readwrite', tx => {
          tx.objectStore('assets').put(blob, id);
          tx.objectStore('owners').put({ ownerId, assetIds: [...known] }, ownerId);
        });
        blobs.set(id, blob);
      });
    }

    async function get(id) {
      return locked(async () => {
        if (blobs.has(id)) return blobs.get(id);
        const db = await open();
        known.add(id);
        const blob = await transact(db, ['assets', 'owners'], 'readwrite', (tx, setResult) => {
          tx.objectStore('owners').put({ ownerId, assetIds: [...known] }, ownerId);
          const request = tx.objectStore('assets').get(id);
          request.onsuccess = () => setResult(request.result || null);
        });
        if (blob) blobs.set(id, blob);
        return blob;
      });
    }

    function cache(id, blob) {
      // Runtime-only restore is allowed when durable storage is unavailable.
      // This reference is still governed by the same roots and operation leases.
      known.add(id);
      blobs.set(id, blob);
    }

    async function withReferences(read, getIds, consume) {
      // Read durable metadata and publish this reader's references under the
      // collector mutex. A journal cleared by another window cannot expose a
      // gap between recovery selection and its first asynchronous asset read.
      const captured = await locked(async () => {
        const value = await read();
        const ids = Array.from(getIds(value) || [], String).filter(Boolean);
        const release = retain(ids);
        try {
          for (const id of ids) known.add(id);
          if (ids.length && indexedDB) {
            const db = await open();
            await transact(db, 'owners', 'readwrite', tx => {
              tx.objectStore('owners').put({ ownerId, assetIds: [...known] }, ownerId);
            });
          }
          return { value, release };
        } catch (error) { release(); throw error; }
      });
      try { return await consume(captured.value); }
      finally { captured.release(); }
    }

    async function collect() {
      return locked(async () => {
        // Failure to read recovery roots aborts collection. Missing permission
        // to coordinate peer windows permits memory retirement only.
        const recovery = await options.getRecoveryRoots();
        const roots = new Set([...(options.getLiveRoots() || []), ...recovery, ...pinned()].filter(Boolean));
        for (const id of blobs.keys()) if (!roots.has(id)) blobs.delete(id);
        if (!locks?.request) return { status: 'deferred', reason: 'cross-window-locks-unavailable' };
        const db = await open();
        const owners = await transact(db, 'owners', 'readonly', (tx, setResult) => {
          const request = tx.objectStore('owners').getAll();
          request.onsuccess = () => setResult(request.result || []);
        });
        const staleOwners = [];
        for (const owner of owners) {
          if (owner.ownerId === ownerId) continue;
          await locks.request(`${OWNER_PREFIX}${owner.ownerId}`, { mode: 'exclusive', ifAvailable: true }, lock => {
            if (lock) staleOwners.push(owner.ownerId);
            else for (const id of owner.assetIds || []) roots.add(id);
          });
        }
        // Re-read synchronous roots after awaits: edits/restore publication and
        // new operation leases may have appeared while peers were checked.
        const ownRoots = new Set([...(options.getLiveRoots() || []), ...recovery, ...pinned()].filter(Boolean));
        for (const id of ownRoots) roots.add(id);
        const removed = [];
        await transact(db, ['assets', 'owners'], 'readwrite', tx => {
          const ownerStore = tx.objectStore('owners');
          ownerStore.put({ ownerId, assetIds: [...ownRoots] }, ownerId);
          for (const id of staleOwners) ownerStore.delete(id);
          const assets = tx.objectStore('assets');
          const request = assets.openKeyCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            if (!roots.has(String(cursor.key))) { assets.delete(cursor.key); removed.push(String(cursor.key)); }
            cursor.continue();
          };
        });
        known.clear();
        for (const id of ownRoots) known.add(id);
        return { status: 'collected', removed };
      });
    }

    async function dispose() {
      await queue;
      disposed = true;
      releaseOwner?.();
      await ownerLifetime;
      if (databasePromise) (await databasePromise).close();
      blobs.clear();
    }

    return Object.freeze({ put, get, cache, retain, hold, withReferences, collect, dispose });
  }

  Shared.prismAssetStore = Object.freeze({ create });
})();
