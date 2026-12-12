'use strict';

async function clearRecoverySnapshot(page, options = {}) {
  await page.evaluate(async ({ clearSnapshot, clearCanonicalJournal, clearLocalMirror }) => {
    const keys = window.Main?.documentState?.getRecoveryStorageKeys?.() || {
      prefix: '', snapshot: 'active-recovery', local: 'graphitix.canonical-journal.v1'
    };
    const request = window.indexedDB.open('graphitix-document-state', 2);
    const db = await new Promise((resolve, reject) => {
      request.onupgradeneeded = () => {
        for (const name of ['snapshots', 'canonical-journal']) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB open failed.'));
    });
    try {
      const stores = [];
      if (clearSnapshot && db.objectStoreNames.contains('snapshots')) stores.push('snapshots');
      if (clearCanonicalJournal && db.objectStoreNames.contains('canonical-journal')) stores.push('canonical-journal');
      if (stores.length) await new Promise((resolve, reject) => {
        const transaction = db.transaction(stores, 'readwrite');
        if (stores.includes('snapshots')) transaction.objectStore('snapshots').delete(keys.snapshot);
        if (stores.includes('canonical-journal')) {
          const store = transaction.objectStore('canonical-journal');
          const request = store.getAllKeys();
          request.onsuccess = () => {
            for (const key of request.result) {
              if (keys.prefix ? String(key).startsWith(keys.prefix) : !String(key).startsWith('recovery:')) store.delete(key);
            }
          };
        }
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error('Recovery state clear failed.'));
      });
    } finally {
      db.close();
      if (clearLocalMirror) window.localStorage?.removeItem?.(keys.local);
    }
  }, {
    clearSnapshot: options.clearSnapshot !== false,
    clearCanonicalJournal: options.clearCanonicalJournal !== false,
    clearLocalMirror: options.clearLocalMirror ?? options.clearCanonicalJournal !== false
  });
}

async function seedRecoveryArchive(page, base64, options = {}) {
  const updatedAt = options.updatedAt ?? Date.now();
  const meta = {
    app: 'Graphitix',
    kind: 'recovery',
    version: 1,
    savedAt: new Date(updatedAt).toISOString(),
    updatedAt,
    reason: options.reason || 'e2e-recovery-driver',
    dirty: options.dirty !== false,
    hasData: options.hasData !== false,
    tabCount: Number(options.tabCount) || 1,
    ...(Number.isFinite(Number(options.revision)) ? { revision: Number(options.revision) } : {}),
    ...(options.recoveryDocumentId ? { recoveryDocumentId: options.recoveryDocumentId } : {}),
    fileName: options.fileName || 'workspace.graph',
    filePath: options.filePath || '',
    fileScope: options.fileScope || 'workspace'
  };
  await page.evaluate(async ({ encoded, snapshotMeta }) => {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    const request = window.indexedDB.open('graphitix-document-state');
    const db = await new Promise((resolve, reject) => {
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('snapshots')) {
          request.result.createObjectStore('snapshots');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB open failed.'));
    });
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('snapshots', 'readwrite');
        transaction.objectStore('snapshots').put({
          meta: snapshotMeta,
          blob: new Blob([bytes], { type: 'application/zip' })
        }, window.Main?.documentState?.getRecoveryStorageKeys().snapshot || 'active-recovery');
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error('Recovery snapshot write failed.'));
      });
    } finally {
      db.close();
    }
  }, { encoded: base64, snapshotMeta: meta });
  return meta;
}

async function reloadAndAcceptRecovery(page, options = {}) {
  let accepted = false;
  const timeout = Number.isFinite(Number(options.timeout)) ? Number(options.timeout) : 20_000;
  const handler = async dialog => {
    if (dialog.type() === 'beforeunload') {
      await dialog.accept();
      return;
    }
    if (/recover/i.test(dialog.message())) {
      accepted = true;
      await dialog.accept();
      return;
    }
    await dialog.dismiss();
  };
  page.on('dialog', handler);
  try {
    const recoveryDialog = page.waitForEvent('dialog', {
      predicate: dialog => /recover|restore/i.test(dialog.message()),
      timeout
    }).catch(() => null);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await recoveryDialog;
    if (typeof options.afterReload === 'function') {
      await options.afterReload();
    }
  } finally {
    page.off('dialog', handler);
  }
  return accepted;
}

async function requestRecoveryCheckpoint(page, reason = 'e2e-recovery-checkpoint') {
  return page.evaluate(async checkpointReason => {
    const writer = window.Main?.documentState?.writeRecoverySnapshot;
    if (typeof writer !== 'function') {
      throw new Error('Recovery checkpoint writer unavailable');
    }
    return writer(checkpointReason);
  }, reason);
}

module.exports = {
  clearRecoverySnapshot,
  reloadAndAcceptRecovery,
  seedRecoveryArchive,
  requestRecoveryCheckpoint
};
