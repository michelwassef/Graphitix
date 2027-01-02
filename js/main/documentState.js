(function() {
  'use strict';

  const Main = window.Main = window.Main || {};
  const namespace = Main.documentState = Main.documentState || {};
  const AUTOSAVE_PREF_KEY = 'graphitix.autosave.enabled';
  const WEB_DB_NAME = 'graphitix-document-state';
  const WEB_DB_STORE = 'snapshots';
  const WEB_JOURNAL_STORE = 'canonical-journal';
  const WEB_DB_VERSION = 2;
  const JOURNAL_META_KEY = 'meta';
  const RECOVERY_KEY = 'active-recovery';
  const CANONICAL_JOURNAL_LOCAL_KEY = 'graphitix.canonical-journal.v1';
  const RECOVERY_SCOPE_KEY = 'graphitix.recovery.scope';
  const RECOVERY_SCOPE_PREFIX = 'recovery:';
  const LEGACY_SCOPE = 'legacy';
  // Recovery uses a trailing debounce so heavy mutations, redraws, and statistics work can
  // settle before checkpoint capture touches the main thread. Archive serialization and
  // compression are already delegated to graphArchive.worker.js; live session capture must
  // remain with the owner-aware main-thread state model.
  const RECOVERY_DELAY_MS = 2500;
  const RECOVERY_CLEAR_RETRY_MS = 5000;
  // Continuous edits may keep restarting the trailing timer, so cap deferral. The
  // periodic checkpoint uses the same pending window instead of bypassing the delay.
  const RECOVERY_MAX_DEFER_MS = 10000;
  const RECOVERY_INTERVAL_MS = 10000;
  const AUTOSAVE_INTERVAL_MS = 30000;

  let state = null;
  let recoveryTimer = null;
  let recoveryClearRetryTimer = null;
  let recoveryClearRetryTarget = null;
  let recoveryInterval = null;
  let autosaveInterval = null;
  let webDbPromise = null;
  let recoveryWriteSequence = 0;
  let recoveryClearInFlightCount = 0;
  let recoveryClearStartRevision = 0;
  let documentStorageQueue = Promise.resolve();
  let documentStateChangeHandler = null;
  let rotationGestureHandler = null;
  let ownerInteractionSettledHandler = null;
  let recoveryTimerRevision = 0;
  let recoveryPendingSince = 0;
  let recoveryInFlightRevision = 0;
  let lastRecoverySavedRevision = 0;
  let canonicalJournalWrite = Promise.resolve();
  let canonicalJournalSequence = 0;
  let canonicalJournalPendingRequest = null;
  let canonicalJournalWriteActive = false;
  let canonicalJournalTabOrder = null;
  let recoveryDocumentIdentity = null;
  let recoveryScope = null;
  let preferredRecoveryScope = null;
  let recoveryScopeLease = null;
  let recoveryScopeExclusive = false;
  let canonicalJournalDocumentId = null;
  let previewChangesUnsubscribe = null;
  let lastRecoveryPerformance = null;
  let recoverySnapshotActiveRequest = null;
  let recoverySnapshotPendingRequest = null;
  let autosaveInFlightRevision = 0;
  let lastAutosaveNoTargetRevision = 0;
  let savedMessageTimer = null;
  let savedTitleMessage = '';

  function getSessionRevision() {
    return Number(state?.workspaceState?.sessionRevision) || 0;
  }


  function isRecoverySnapshotCurrent() {
    const revision = getSessionRevision();
    return revision > 0 && lastRecoverySavedRevision >= revision;
  }

  function hasDirtyRecoveryRevision() {
    return !state?.restoringRecovery
      && !!state?.workspaceState?.sessionUserDirty
      && !isRecoverySnapshotCurrent();
  }

  function hasRecoverySnapshotDue() {
    if (!hasDirtyRecoveryRevision()) {
      return false;
    }
    const revision = getSessionRevision();
    const inFlight = revision > 0
      ? recoveryInFlightRevision === revision
      : recoveryInFlightRevision < 0;
    const pending = recoverySnapshotPendingRequest;
    const queued = pending
      && pending.state === state
      && pending.workspaceState === state.workspaceState
      && pending.scope === recoveryScope
      && pending.documentGeneration === state.workspaceState.documentGeneration
      && pending.revision === revision;
    return !inFlight && !queued;
  }

  function getAutomaticSnapshotBlocker(kind = 'recovery') {
    try {
      return Main.snapshotPolicy.getAutomaticSnapshotBlocker(kind);
    } catch (err) {
      debug('snapshot.interactionProbeFailed', { message: err?.message || String(err) });
      return null;
    }
  }

  function deferRecoveryForInteraction(reason) {
    // Preserve the pending checkpoint even when a recovery build is currently
    // unwinding. An interaction may end before the in-flight guard is released;
    // retaining this marker lets the finally path resume immediately instead of
    // losing the checkpoint until the periodic interval.
    if (!hasDirtyRecoveryRevision()) {
      return false;
    }
    if (!recoveryPendingSince) {
      recoveryPendingSince = Date.now();
    }
    clearRecoveryTimer();
    debug('recovery.deferredForInteraction', {
      reason,
      revision: getSessionRevision(),
      pendingSince: recoveryPendingSince
    });
    return true;
  }

  // The canonical commit is already complete. Rich snapshots independently
  // await the existing save-grade readiness contract in sessionActions.
  function persistCommittedRecoveryState(detail = {}) {
    if (!state?.workspaceState?.sessionUserDirty || state.restoringRecovery) return;
    persistCanonicalJournalNow(detail);
    scheduleCanonicalJournal(detail, { skipSessionFlush: true });
    scheduleRecoverySnapshot(detail.reason || 'canonical-commit');
  }

  function createRecoveryId() {
    return Array.from(window.crypto.getRandomValues(new Uint8Array(16)),
      byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function getRecoveryDocumentId() {
    const generation = state.workspaceState.documentGeneration;
    if (!recoveryDocumentIdentity || recoveryDocumentIdentity.generation !== generation) {
      recoveryDocumentIdentity = { generation, id: createRecoveryId() };
    }
    return recoveryDocumentIdentity.id;
  }

  function validRecoveryScope(scope) {
    return scope === LEGACY_SCOPE || /^[a-f0-9]{32}$/.test(scope || '');
  }

  function recoveryStorageKeys(scope = recoveryScope) {
    const prefix = scope && scope !== LEGACY_SCOPE ? RECOVERY_SCOPE_PREFIX + scope + ':' : '';
    return {
      prefix,
      snapshot: prefix + RECOVERY_KEY,
      journalMeta: prefix + JOURNAL_META_KEY,
      local: prefix ? CANONICAL_JOURNAL_LOCAL_KEY + ':' + scope : CANONICAL_JOURNAL_LOCAL_KEY
    };
  }

  function scopeFromKey(key, suffix) {
    if (key === suffix) return LEGACY_SCOPE;
    if (typeof key !== 'string' || !key.startsWith(RECOVERY_SCOPE_PREFIX) || !key.endsWith(':' + suffix)) return null;
    const scope = key.slice(RECOVERY_SCOPE_PREFIX.length, -(suffix.length + 1));
    return validRecoveryScope(scope) && scope !== LEGACY_SCOPE ? scope : null;
  }

  function journalKeyRange(scope) {
    const { prefix } = recoveryStorageKeys(scope);
    return prefix && window.IDBKeyRange ? window.IDBKeyRange.bound(prefix, prefix + '\uffff') : undefined;
  }

  function ownsJournalKey(key, scope) {
    const { prefix } = recoveryStorageKeys(scope);
    if (typeof key !== 'string') return false;
    return prefix ? key.startsWith(prefix) : !key.startsWith(RECOVERY_SCOPE_PREFIX);
  }

  function rememberRecoveryScope(scope) {
    if (isDesktop()) return;
    try {
      if (window.sessionStorage.getItem(RECOVERY_SCOPE_KEY) !== scope) window.sessionStorage.setItem(RECOVERY_SCOPE_KEY, scope);
    }
    catch (err) { debug('recovery.scopePreferenceUnavailable', { message: err?.message || String(err) }); }
  }

  // Browser-managed lifetime ownership, including abrupt renderer death.
  function claimRecoveryScope(scope) {
    const locks = window.navigator?.locks;
    if (!locks?.request) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      let release;
      const held = new Promise(done => { release = done; });
      locks.request(RECOVERY_SCOPE_PREFIX + scope, { mode: 'exclusive', ifAvailable: true }, lock => {
        if (!lock) { resolve(null); return; }
        resolve({ scope, release });
        return held;
      }).catch(reject);
    });
  }

  function initializeRecoveryScope() {
    if (isDesktop()) { recoveryScope = LEGACY_SCOPE; return; }
    try {
      const preferred = window.sessionStorage.getItem(RECOVERY_SCOPE_KEY);
      if (validRecoveryScope(preferred)) preferredRecoveryScope = preferred;
    } catch (err) { debug('recovery.scopePreferenceUnavailable', { message: err?.message || String(err) }); }
    recoveryScope = createRecoveryId();
    // Fresh random namespaces can be written synchronously; request the
    // exclusive lifetime claim before publishing any recovery records.
    const scope = recoveryScope;
    recoveryScopeLease = claimRecoveryScope(scope).then(lease => {
      if (recoveryScope === scope) recoveryScopeExclusive = !!lease;
      return lease;
    }).catch(err => {
      debug('recovery.scopeClaimFailed', { message: err?.message || String(err) });
      return null;
    });
  }

  function switchRecoveryScope(scope, lease) {
    const previous = recoveryScopeLease;
    recoveryScope = scope;
    recoveryScopeLease = Promise.resolve(lease);
    recoveryScopeExclusive = true;
    rememberRecoveryScope(scope);
    previous?.then(owner => owner?.release());
  }

  function debug(message, payload) {
    const Shared = window.Shared || {};
    if (!(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled())) {
      return;
    }
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug('Debug: documentState.' + message, payload || {});
    }
  }

  function isDesktop() {
    return !!(window.desktop && window.desktop.isDesktop);
  }

  function readAutosavePreference() {
    try {
      return window.localStorage.getItem(AUTOSAVE_PREF_KEY) === '1';
    } catch (err) {
      return false;
    }
  }

  function writeAutosavePreference(enabled) {
    try {
      window.localStorage.setItem(AUTOSAVE_PREF_KEY, enabled ? '1' : '0');
    } catch (err) {
      debug('autosavePreference.writeSkipped', { message: err?.message || String(err) });
    }
  }

  function openWebDb() {
    if (webDbPromise) {
      return webDbPromise;
    }
    webDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable.'));
        return;
      }
      const request = window.indexedDB.open(WEB_DB_NAME, WEB_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(WEB_DB_STORE)) {
          db.createObjectStore(WEB_DB_STORE);
        }
        if (!db.objectStoreNames.contains(WEB_JOURNAL_STORE)) {
          db.createObjectStore(WEB_JOURNAL_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB open failed.'));
    });
    return webDbPromise;
  }

  async function putWebSnapshot(record, canWrite = null) {
    const db = await openWebDb();
    if(typeof canWrite === 'function' && !canWrite()){
      return false;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(WEB_DB_STORE, 'readwrite');
      tx.objectStore(WEB_DB_STORE).put(record, recoveryStorageKeys().snapshot);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB snapshot write failed.'));
    });
  }

  function enqueueDocumentStorageOperation(operation) {
    const result = documentStorageQueue.catch(() => {}).then(operation);
    documentStorageQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  async function getWebSnapshot(scope = recoveryScope) {
    const db = await openWebDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(WEB_DB_STORE, 'readonly');
      const request = tx.objectStore(WEB_DB_STORE).get(recoveryStorageKeys(scope).snapshot);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('IndexedDB snapshot read failed.'));
    });
  }

  async function clearWebSnapshot(canClear = null, scope = recoveryScope) {
    const db = await openWebDb();
    if(typeof canClear === 'function' && !canClear()){
      return false;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(WEB_DB_STORE, 'readwrite');
      tx.objectStore(WEB_DB_STORE).delete(recoveryStorageKeys(scope).snapshot);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB snapshot clear failed.'));
    });
  }

  async function putCanonicalJournal(meta, tabs, datasets, canWrite = null) {
    const db = await openWebDb();
    if(typeof canWrite === 'function' && !canWrite()){
      return false;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(WEB_JOURNAL_STORE, 'readwrite');
      const store = tx.objectStore(WEB_JOURNAL_STORE);
      const scope = recoveryScope;
      const { prefix, journalMeta } = recoveryStorageKeys(scope);
      const retainedKeys = new Set([journalMeta,
        ...meta.tabOrder.map(id => prefix + 'tab:' + id),
        ...datasets.map(dataset => prefix + 'dataset:' + dataset.id)]);
      const keys = store.getAllKeys(journalKeyRange(scope));
      keys.onsuccess = () => {
        keys.result.forEach(key => { if (ownsJournalKey(key, scope) && !retainedKeys.has(key)) store.delete(key); });
      };
      store.put(meta, journalMeta);
      for (const tab of tabs) if (tab?.id) store.put(tab, prefix + 'tab:' + tab.id);
      for (const dataset of datasets) store.put(dataset, prefix + 'dataset:' + dataset.id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB journal write failed.'));
    });
  }

  function readStoreEntries(db, storeName, range) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const read = request => new Promise((done, fail) => {
        request.onsuccess = () => done(request.result);
        request.onerror = () => fail(request.error || new Error('Recovery storage read failed.'));
      });
      Promise.all([read(store.getAllKeys(range)), read(store.getAll(range))])
        .then(([keys, values]) => resolve(keys.map((key, index) => [key, values[index]])), reject);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Recovery storage read failed.'));
    });
  }

  function journalFromEntries(entries, scope) {
    const { prefix, journalMeta } = recoveryStorageKeys(scope);
    const records = entries.filter(([key]) => ownsJournalKey(key, scope));
    const meta = records.find(([key]) => key === journalMeta)?.[1] || null;
    if (!meta && records.length) throw new Error('Recovery journal metadata is missing.');
    if (!meta) return null;
    if (meta.kind !== 'canonical-journal') throw new Error('Invalid recovery journal metadata.');
    const tabs = [];
    const datasets = [];
    for (const [key, record] of records) {
      if (key === journalMeta) continue;
      if (record?.kind === 'canonical-tab' && key === prefix + 'tab:' + record.id) tabs.push(record);
      else if (record?.kind === 'canonical-dataset' && key === prefix + 'dataset:' + record.id) datasets.push(record);
      else throw new Error('Invalid recovery journal record identity.');
    }
    return { meta, tabs, datasets };
  }

  async function getCanonicalJournalMeta(scope) {
    const db = await openWebDb();
    return new Promise((resolve, reject) => {
      const request = db.transaction(WEB_JOURNAL_STORE, 'readonly').objectStore(WEB_JOURNAL_STORE)
        .get(recoveryStorageKeys(scope).journalMeta);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Recovery metadata read failed.'));
    });
  }

  async function getCanonicalJournal(scope = recoveryScope) {
    const db = await openWebDb();
    return journalFromEntries(await readStoreEntries(db, WEB_JOURNAL_STORE, journalKeyRange(scope)), scope);
  }

  async function clearCanonicalJournal(canClear = null, scope = recoveryScope) {
    const db = await openWebDb();
    if (typeof canClear === 'function' && !canClear()) return false;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(WEB_JOURNAL_STORE, 'readwrite');
      const store = tx.objectStore(WEB_JOURNAL_STORE);
      const keys = store.getAllKeys(journalKeyRange(scope));
      keys.onsuccess = () => {
        if (typeof canClear === 'function' && !canClear()) return;
        for (const key of keys.result) if (ownsJournalKey(key, scope)) store.delete(key);
      };
      tx.oncomplete = () => resolve(typeof canClear !== 'function' || canClear());
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB journal clear failed.'));
    });
  }

  async function listRecoveryScopes() {
    const scopes = new Set();
    if (window.indexedDB) {
      try {
        const db = await openWebDb();
        for (const [store, suffix] of [[WEB_DB_STORE, RECOVERY_KEY], [WEB_JOURNAL_STORE, JOURNAL_META_KEY]]) {
          const keys = await new Promise((resolve, reject) => {
            const request = db.transaction(store, 'readonly').objectStore(store).getAllKeys();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          for (const key of keys) {
            const scope = scopeFromKey(key, suffix);
            if (scope) scopes.add(scope);
          }
        }
      } catch (err) { debug('recovery.scopeDiscoveryFailed', { message: err?.message || String(err) }); }
    }
    try { for (const scope of localRecoveryScopes()) scopes.add(scope); }
    catch (err) { debug('recovery.scopeDiscoveryFailed', { message: err?.message || String(err) }); }
    return [...scopes];
  }

  function localRecoveryScopes() {
    const scopes = [];
    const storage = window.localStorage;
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key === CANONICAL_JOURNAL_LOCAL_KEY) scopes.push(LEGACY_SCOPE);
      else if (key?.startsWith(CANONICAL_JOURNAL_LOCAL_KEY + ':')) {
        const scope = key.slice(CANONICAL_JOURNAL_LOCAL_KEY.length + 1);
        if (validRecoveryScope(scope) && scope !== LEGACY_SCOPE) scopes.push(scope);
      }
    }
    return scopes;
  }

  function base64ToBlob(dataBase64) {
    const binary = window.atob(String(dataBase64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'application/zip' });
  }

  function getDisplayName() {
    const workspaceState = state?.workspaceState || {};
    return String(workspaceState.sessionFileName || '').trim() || 'Untitled.graph';
  }

  function cloneCanonicalValue(value) {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof state?.session?.fastClonePayload === 'function') {
      return state.session.fastClonePayload(value);
    }
    if (typeof state?.session?.clonePayload === 'function') {
      return state.session.clonePayload(value);
    }
    if (typeof window.structuredClone === 'function') {
      return window.structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
  }

  function readLocalCanonicalJournal(strict = false, scope = recoveryScope) {
    try {
      const raw = window.localStorage.getItem(recoveryStorageKeys(scope).local);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw);
      if (strict && (!parsed?.meta || !Array.isArray(parsed.tabs))) {
        throw new Error('The local recovery journal is invalid.');
      }
      return parsed?.meta && Array.isArray(parsed?.tabs) ? parsed : null;
    } catch (err) {
      debug('journal.localReadFailed', { message: err?.message || String(err) });
      if (strict) throw err;
      return null;
    }
  }

  function writeLocalCanonicalJournal(journal) {
    if (!journal?.meta || !Array.isArray(journal.tabs)) {
      return false;
    }
    try {
      window.localStorage.setItem(recoveryStorageKeys().local, JSON.stringify(journal));
      return true;
    } catch (err) {
      // Thumbnails are optional; they must never consume the quota needed for
      // canonical data. The asynchronous IndexedDB journal retains the images.
      if (err?.name === 'QuotaExceededError' && journal.tabs.some(tab => tab.previewMarkup)) {
        const tabs = journal.tabs.map(({ previewMarkup, previewSignature, previewMeta, ...tab }) => tab);
        try {
          window.localStorage.setItem(recoveryStorageKeys().local, JSON.stringify({ ...journal, tabs }));
          return true;
        } catch (fallbackError) {
          debug('journal.localWriteSkipped', { message: fallbackError?.message || String(fallbackError) });
          return false;
        }
      }
      debug('journal.localWriteSkipped', { message: err?.message || String(err) });
      return false;
    }
  }

  function clearLocalCanonicalJournal(scope = recoveryScope) {
    let storage;
    try {
      storage = window.localStorage;
    } catch (err) {
      debug('journal.localClearUnavailable', { message: err?.message || String(err) });
      return true;
    }
    if (!storage) return true;
    try {
      const key = recoveryStorageKeys(scope).local;
      storage.removeItem(key);
      return storage.getItem(key) === null;
    } catch (err) {
      debug('journal.localClearFailed', { message: err?.message || String(err) });
      return false;
    }
  }

  function cancelRecoveryClearRetry() {
    if (recoveryClearRetryTimer) {
      window.clearTimeout(recoveryClearRetryTimer);
    }
    recoveryClearRetryTimer = null;
    recoveryClearRetryTarget = null;
  }

  function scheduleRecoveryClearRetry(reason, expectedRevision, options) {
    if (expectedRevision === null || expectedRevision === undefined) return;
    const revision = Number(expectedRevision);
    if (!Number.isFinite(revision) || revision < 0 || !state) return;
    if (recoveryClearRetryTimer && recoveryClearRetryTarget?.revision === revision) return;
    cancelRecoveryClearRetry();
    recoveryClearRetryTarget = { revision, scope: recoveryScope, reason, options: { ...options } };
    recoveryClearRetryTimer = window.setTimeout(() => {
      const target = recoveryClearRetryTarget;
      recoveryClearRetryTimer = null;
      recoveryClearRetryTarget = null;
      if (!target || target.scope !== recoveryScope || getSessionRevision() !== target.revision
        || (state?.workspaceState?.sessionUserDirty && target.options.allowDirty !== true)) {
        return;
      }
      void clearRecoverySnapshot(target.reason, target.revision, target.options);
    }, RECOVERY_CLEAR_RETRY_MS);
  }

  function resolveJournalTabId(detail = {}) {
    return String(
      detail.tabId
      || detail.details?.tabId
      || detail.ownerTabId
      || ''
    ).trim();
  }

  function hasCurrentJournalProjection(tab, datasetRevision) {
    return !tab.datasetId || (tab.linkedDatasetProjectionPending !== true
      && tab.linkedDatasetRevision === datasetRevision);
  }

  function buildCanonicalJournalState(detail = {}, forceAll = false) {
    const workspaceState = state?.workspaceState || {};
    const allTabs = Array.isArray(workspaceState.tabs) ? workspaceState.tabs : [];
    const graphTabs = allTabs.filter(tab => tab && !tab.isWelcome && tab.type);
    if (!graphTabs.length) {
      return null;
    }
    const requestDetail = detail?.detail && typeof detail.detail === 'object' ? detail.detail : detail;
    const requestedTabIds = Array.isArray(detail?.tabIds)
      ? detail.tabIds.map(value => String(value || '').trim()).filter(Boolean)
      : [resolveJournalTabId(requestDetail)].filter(Boolean);
    const changedTabIds = new Set(requestedTabIds);
    const writeAllTabs = forceAll || detail?.writeAll === true || changedTabIds.size === 0;
    const tabsToWrite = writeAllTabs
      ? graphTabs
      : graphTabs.filter(tab => changedTabIds.has(String(tab.id || '')));
    const graphTabIds = graphTabs.map(tab => String(tab.id || '')).filter(Boolean);
    const activeIndex = graphTabIds.indexOf(String(workspaceState.activeTabId || ''));
    const revision = getSessionRevision();
    const datasetIds = new Set(graphTabs.map(tab => tab.datasetId).filter(Boolean));
    const datasets = Array.from(datasetIds, id => {
      const dataset = state.session.linkedDatasetStore.get(id);
      if (!dataset) throw new Error('Recovery references a missing linked dataset.');
      return { kind: 'canonical-dataset', id, revision: dataset.revision,
        rows: { ids: dataset.rowIds, nextId: dataset.nextRowId },
        columns: { ids: dataset.columnIds, nextId: dataset.nextColumnId },
        ...(dataset.schema ? { schema: dataset.schema } : {}),
        // Store records and their scalar matrices are immutable. IndexedDB
        // structured-clones the record at put; the local mirror serializes now.
        data: dataset.cells };
    });
    const datasetRevisions = new Map(datasets.map(dataset => [dataset.id, dataset.revision]));
    return {
      meta: {
        kind: 'canonical-journal',
        version: 2,
        recoveryDocumentId: getRecoveryDocumentId(),
        recoveryExclusive: recoveryScopeExclusive,
        dirty: true,
        hasData: true,
        revision,
        updatedAt: Date.now(),
        savedAt: new Date().toISOString(),
        fileName: workspaceState.sessionFileName || '',
        filePath: workspaceState.sessionFilePath || '',
        fileScope: workspaceState.sessionFileScope || 'workspace',
        fileTargetKind: workspaceState.sessionFileTargetKind || 'new',
        fileTargetTabId: workspaceState.sessionFileScope === 'tab'
          ? (workspaceState.sessionFileTabId || null)
          : null,
        activeTabId: workspaceState.activeTabId || null,
        activeIndex: activeIndex >= 0 ? activeIndex : 0,
        tabCount: graphTabs.length,
        projectDetails: cloneCanonicalValue(workspaceState.projectDetails || []),
        tabOrder: graphTabIds,
        datasets: datasets.map(({ id, revision: datasetRevision }) => ({ id, revision: datasetRevision })),
        tabMeta: graphTabs.map(tab => ({
          id: tab.id,
          title: tab.title || 'Workspace',
          type: tab.type || tab?.payload?.type || null
        })),
        sourceDocuments: Array.isArray(workspaceState.sourceDocuments)
          ? cloneCanonicalValue(workspaceState.sourceDocuments.filter(source =>
            graphTabs.some(tab => tab.prismBinding?.sourceId === source.sourceId)))
          : []
      },
      datasets,
      tabs: tabsToWrite.map(tab => ({
        kind: 'canonical-tab',
        id: tab.id,
        title: tab.title || 'Workspace',
        type: tab.type || tab?.payload?.type || null,
        runtimeTabId: tab.id,
        ...cloneCanonicalValue(typeof state.session.captureRecoveryTabState === 'function'
          ? state.session.captureRecoveryTabState(tab) : { payload: tab.payload || null }),
        layout: cloneCanonicalValue(tab.layoutState || null),
        ...(hasCurrentJournalProjection(tab, datasetRevisions.get(tab.datasetId))
          ? Main.previews?.captureCurrentPreview?.(tab) : null),
        uiState: cloneCanonicalValue(tab.uiState || null),
        prismImportName: tab.prismImportName || '',
        prismBinding: tab.prismBinding && typeof tab.prismBinding === 'object'
          ? cloneCanonicalValue(tab.prismBinding)
          : null
      }))
    };
  }

  function scheduleCanonicalJournal(detail = {}, options = {}) {
    if (!state?.workspaceState?.sessionUserDirty || state.restoringRecovery) {
      return;
    }
    rememberRecoveryScope(recoveryScope);
    const sequence = ++canonicalJournalSequence;
    const requestTabId = resolveJournalTabId(detail);
    const affectedTabIds = detail.affectedTabIds || detail.details?.affectedTabIds;
    const requestedTabIds = Array.isArray(options.tabIds)
      ? options.tabIds.map(value => String(value || '').trim()).filter(Boolean)
      : [requestTabId, ...(Array.isArray(affectedTabIds) ? affectedTabIds : [])]
        .map(value => String(value || '').trim()).filter(Boolean);
    const requestWritesAllTabs = options.writeAll === true
      || (!Array.isArray(options.tabIds) && !requestTabId);
    const documentGeneration = state.workspaceState.documentGeneration;
    const scope = recoveryScope;
    const previousRequest = canonicalJournalPendingRequest?.scope === scope
      && canonicalJournalPendingRequest?.documentGeneration === documentGeneration
      ? canonicalJournalPendingRequest : null;
    const pendingTabIds = new Set([
      ...(previousRequest?.tabIds || []),
      ...requestedTabIds
    ]);
    canonicalJournalPendingRequest = {
      detail,
      sequence,
      documentGeneration,
      scope,
      tabIds: [...pendingTabIds],
      writeAll: requestWritesAllTabs || previousRequest?.writeAll === true,
      skipSessionFlush: options.skipSessionFlush === true && (!previousRequest || previousRequest.skipSessionFlush === true)
    };
    if (canonicalJournalWriteActive) {
      return;
    }
    canonicalJournalWriteActive = true;
    canonicalJournalWrite = canonicalJournalWrite
      .catch(() => {})
      .then(async () => {
        do {
          const request = canonicalJournalPendingRequest;
          canonicalJournalPendingRequest = null;
          if (!request) {
            break;
          }
          try {
            // User handlers may mark a tab dirty before their final canonical payload
            // write. Capture after the current mutation stack has completed.
            await Promise.resolve();
            if (!request.skipSessionFlush && typeof state?.session?.flushCanonicalUserMutationState === 'function') {
              await state.session.flushCanonicalUserMutationState();
            }
            if (recoveryScope !== request.scope || state?.workspaceState?.documentGeneration !== request.documentGeneration) continue;
            const currentTabOrder = (state?.workspaceState?.tabs || [])
              .filter(tab => tab && !tab.isWelcome && tab.type)
              .map(tab => String(tab.id || ''))
              .filter(Boolean);
            const forceAll = canonicalJournalDocumentId !== getRecoveryDocumentId()
              || !canonicalJournalTabOrder
              || JSON.stringify(canonicalJournalTabOrder) !== JSON.stringify(currentTabOrder);
            const journal = buildCanonicalJournalState(request, forceAll);
            if (!journal || !state?.workspaceState?.sessionUserDirty || state.restoringRecovery) {
              break;
            }
            debug('journal.beforeWrite', {
              sequence: request.sequence,
              currentSequence: canonicalJournalSequence,
              revision: journal.meta.revision,
              changedTabIds: request.writeAll || forceAll ? null : request.tabIds.slice(),
              tabs: journal.tabs.map(tab => ({
                id: tab.id,
                type: tab.type,
                graphType: tab.payload?.config?.graphType || tab.payload?.config?.plotMode || null,
                whiskerRule: tab.payload?.config?.whisker?.rule || null
              }))
            });
            const journalRevision = Number(journal.meta.revision) || 0;
            const canWrite = () => request.sequence === canonicalJournalSequence
              && recoveryScope === request.scope
              && state?.workspaceState?.documentGeneration === request.documentGeneration
              && getSessionRevision() === journalRevision
              && !!state?.workspaceState?.sessionUserDirty
              && !state?.restoringRecovery;
            const releaseAssets = window.Main?.prismDocuments?.retainSourceAssets?.(journal.meta.sourceDocuments);
            let written;
            try {
              written = await enqueueDocumentStorageOperation(() =>
                putCanonicalJournal(journal.meta, journal.tabs, journal.datasets, canWrite)
              );
            } finally { releaseAssets?.(); }
            if(!written){
              // Reject the obsolete snapshot, not its uncommitted owner coverage.
              const pending = canonicalJournalPendingRequest;
              if (pending?.scope === request.scope && pending.documentGeneration === request.documentGeneration) {
                pending.tabIds = [...new Set([...request.tabIds, ...pending.tabIds])];
                pending.writeAll = pending.writeAll || request.writeAll || forceAll;
                pending.skipSessionFlush = pending.skipSessionFlush && request.skipSessionFlush;
              }
              debug('journal.writeSkippedStale', {
                sequence: request.sequence,
                currentSequence: canonicalJournalSequence,
                revision: journalRevision,
                currentRevision: getSessionRevision()
              });
              continue;
            }
            canonicalJournalTabOrder = journal.meta.tabOrder.slice();
            canonicalJournalDocumentId = journal.meta.recoveryDocumentId;
            debug('journal.written', {
              revision: journal.meta.revision,
              tabCount: journal.meta.tabCount,
              changedTabIds: request.writeAll || forceAll ? null : request.tabIds.slice()
            });
          } catch (err) {
            // A failed partial transaction did not commit its owner coverage.
            // Re-establish the complete baseline on the next journal request.
            canonicalJournalTabOrder = null;
            canonicalJournalDocumentId = null;
            debug('journal.writeFailed', { message: err?.message || String(err) });
          }
        } while (canonicalJournalPendingRequest);
      })
      .finally(() => {
        canonicalJournalWriteActive = false;
        if (canonicalJournalPendingRequest && state?.workspaceState?.sessionUserDirty && !state.restoringRecovery) {
          window.queueMicrotask?.(() => {
            if (canonicalJournalPendingRequest && !canonicalJournalWriteActive) {
              const pending = canonicalJournalPendingRequest;
              canonicalJournalPendingRequest = null;
              scheduleCanonicalJournal(pending.detail, {
                tabIds: pending.tabIds,
                writeAll: pending.writeAll,
                skipSessionFlush: pending.skipSessionFlush
              });
            }
          });
        }
      });
  }

  function persistCanonicalJournalNow(detail = {}) {
    if (!state?.workspaceState?.sessionUserDirty || state.restoringRecovery) {
      return false;
    }
    let journal;
    try {
      journal = buildCanonicalJournalState(detail, true);
    } catch (err) {
      debug('journal.captureFailed', { message: err?.message || String(err) });
      return false;
    }
    if (!journal) return false;
    rememberRecoveryScope(recoveryScope);
    const written = writeLocalCanonicalJournal(journal);
    if (written) {
      debug('journal.localWritten', {
        revision: journal.meta.revision,
        tabCount: journal.meta.tabCount,
        changedTabId: resolveJournalTabId(detail) || null
      });
    }
    return written;
  }

  async function buildRecoveryRecordFromJournal(journal, earlierCheckpoint = null) {
    const graphArchive = window.Shared?.graphArchive || null;
    if (!journal?.meta || !Array.isArray(journal.meta.tabOrder)
      || !Array.isArray(journal.tabs) || !graphArchive
      || typeof graphArchive.buildArchiveBlob !== 'function') {
      return null;
    }
    const tabsById = new Map(journal.tabs.map(tab => [String(tab?.id || ''), tab]));
    const tabOrder = journal.meta.tabOrder.map(id => String(id || ''));
    if (tabsById.size !== journal.tabs.length
      || new Set(tabOrder).size !== tabOrder.length
      || tabOrder.length !== tabsById.size
      || tabOrder.some(id => {
        const tab = tabsById.get(id);
        return !id || !tab?.payload || !(tab.type || tab.payload.type)
          || (tab.runtimeTabId != null && String(tab.runtimeTabId) !== id);
      })) {
      throw new Error('Recovery tab directory is incomplete or duplicated.');
    }
    const datasets = new Map();
    for (const descriptor of journal.meta.datasets || []) {
      const record = journal.datasets?.find(dataset => dataset.id === descriptor.id);
      if (!record || record.revision !== descriptor.revision || datasets.has(record.id)
        || !Array.isArray(record.data) || !record.data.every(Array.isArray)) {
        throw new Error('Recovery dataset snapshot is missing or inconsistent.');
      }
      datasets.set(record.id, { ...record, rows: window.Shared.linkedDatasets.normalizeSourceRows(record.data, record.rows),
        columns: window.Shared.linkedDatasets.normalizeSourceColumns(record.data, record.columns),
        schema: window.Shared.linkedDatasets.normalizeSourceSchema(record.schema, record.data) });
    }
    const bindingSnapshots = new Map();
    const restoreProjection = tab => {
      if (bindingSnapshots.has(tab)) return bindingSnapshots.get(tab);
      const dataset = datasets.get(tab.datasetId);
      const projected = dataset && tab.dataBindings?.[0]
        ? window.Shared.linkedDatasets.projectBinding(tab.payload, tab.dataBindings[0], {
          cells: dataset.data, rowIds: dataset.rows.ids, columnIds: dataset.columns.ids, schema: dataset.schema,
          revision: dataset.revision
        })
        : { payload: tab.payload, binding: tab.dataBindings?.[0] };
      const snapshot = { payload: projected.payload,
        bindings: (tab.dataBindings || []).map((binding, index) => index === 0 ? projected.binding : binding) };
      bindingSnapshots.set(tab, snapshot);
      return snapshot;
    };
    const restorePayload = tab => {
      if (!tab.datasetId) return tab.payload || null;
      const dataset = datasets.get(tab.datasetId);
      if (!dataset) throw new Error('Recovery tab references a missing dataset.');
      const projected = restoreProjection(tab);
      return window.Shared.linkedDatasets.projectPayload(projected.payload, dataset.data, {
        stale: tab.linkedDatasetProjectionPending === true || tab.linkedDatasetRevision !== dataset.revision, binding: projected.bindings[0]
      });
    };
    const tabs = tabOrder.map(id => tabsById.get(id)).map(tab => ({
      title: tab.title || 'Workspace',
      type: tab.type || tab.payload?.type || null,
      runtimeTabId: tab.runtimeTabId || tab.id || null,
      datasetId: tab.datasetId || null,
      linkGroupId: tab.linkGroupId || null,
      dataBindings: restoreProjection(tab).bindings,
      linkedSourceData: tab.datasetId ? datasets.get(tab.datasetId).data : null,
      linkedSourceRows: tab.datasetId ? datasets.get(tab.datasetId).rows : null,
      linkedSourceRevision: tab.datasetId ? datasets.get(tab.datasetId).revision : null,
      linkedSourceColumns: tab.datasetId ? datasets.get(tab.datasetId).columns : null,
      linkedSourceSchema: tab.datasetId ? datasets.get(tab.datasetId).schema : null,
      payload: restorePayload(tab),
      layout: tab.layout || null,
      // The journal record and its preview were captured together. A linked
      // source may have advanced since that owner record was last written.
      ...(hasCurrentJournalProjection(tab, datasets.get(tab.datasetId)?.revision) ? {
        previewMarkup: tab.previewMarkup || null,
        previewSignature: tab.previewSignature || null,
        previewMeta: tab.previewMeta || null
      } : null),
      archiveRenderCache: null,
      archiveRenderCacheSignature: null,
      archiveRenderCacheLayoutSignature: null,
      uiState: tab.uiState || null,
      prismImportName: typeof tab.prismImportName === 'string' ? tab.prismImportName : '',
      prismBinding: tab.prismBinding && typeof tab.prismBinding === 'object'
        ? tab.prismBinding
        : null
    }));
    if (earlierCheckpoint?.meta?.recoveryDocumentId
      && earlierCheckpoint.meta.recoveryDocumentId === journal.meta.recoveryDocumentId) {
      const cachedOwners = new Map((earlierCheckpoint.parsed?.session?.tabs || [])
        .map(tab => [tab.archiveRuntimeTabId, tab]));
      for (const tab of tabs) {
        const previous = cachedOwners.get(tab.runtimeTabId);
        if (!previous?.archiveRenderCache || previous.type !== tab.type) continue;
        const candidate = {
          ...tab,
          archiveRenderCache: previous.archiveRenderCache,
          archiveRenderCacheSignature: previous.archiveRenderCacheSignature,
          archiveRenderCacheLayoutSignature: previous.archiveRenderCacheLayoutSignature
        };
        // Use the ordinary archive admission contract; never re-sign old data.
        if (state.session.isCurrentArchiveRenderCache?.(candidate)) {
          tab.archiveRenderCache = candidate.archiveRenderCache;
          tab.archiveRenderCacheSignature = candidate.archiveRenderCacheSignature;
          tab.archiveRenderCacheLayoutSignature = candidate.archiveRenderCacheLayoutSignature;
        }
      }
    }
    if (!tabs.length) {
      return null;
    }
    const sourceArchive = await window.Main?.prismDocuments?.captureArchiveState?.(
      tabs,
      journal.meta.sourceDocuments
    ) || { documents: [], assets: [] };
    const activeIndex = Math.min(
      Math.max(0, Number(journal.meta.activeIndex) || 0),
      tabs.length - 1
    );
    const blob = await graphArchive.buildArchiveBlob({
      tabs,
      activeIndex,
      fileName: journal.meta.fileName || 'recovered.graph',
      scope: 'workspace',
      sourceDocuments: sourceArchive.documents,
      sourceAssets: sourceArchive.assets,
      projectDetails: journal.meta.projectDetails || [],
      compression: 'STORE',
      payloadMode: 'full',
      useWorker: false
    });
    if (!blob) {
      return null;
    }
    return {
      blob,
      meta: {
        ...journal.meta,
        kind: 'recovery',
        source: 'canonical-journal'
      }
    };
  }

  function currentWorkspaceHasRecoverableData() {
    if (!state?.session || typeof state.session.graphTabsHaveData !== 'function') {
      const tabs = Array.isArray(state?.workspaceState?.tabs) ? state.workspaceState.tabs : [];
      return tabs.some(tab => tab && !tab.isWelcome && tab.type);
    }
    return !!state.session.graphTabsHaveData();
  }

  function parsedSessionHasRecoverableData(parsed) {
    const tabs = Array.isArray(parsed?.session?.tabs) ? parsed.session.tabs : [];
    if (!tabs.length) {
      return false;
    }
    if (typeof state?.session?.tabHasTableData !== 'function') {
      return true;
    }
    return tabs.some(tabData => state.session.tabHasTableData({
      id: 'recovery-preview',
      type: tabData?.type || tabData?.payload?.type || null,
      payload: tabData?.payload || null,
      isWelcome: false
    }));
  }

  function recoveryRecordHasRecoverableData(record) {
    if (!record?.blob) {
      return false;
    }
    if (Number.isFinite(Number(record?.meta?.tabCount)) && Number(record.meta.tabCount) <= 0) {
      return false;
    }
    if (record.meta && Object.prototype.hasOwnProperty.call(record.meta, 'hasData')) {
      return !!record.meta.hasData;
    }
    // Candidate admission has already parsed the archive when the parser is available.
    return record.parsed ? parsedSessionHasRecoverableData(record.parsed) : true;
  }

  function syncTitle(meta = {}) {
    if (!state) {
      return;
    }
    const workspaceState = state.workspaceState || {};
    const activeTab = workspaceState.tabs?.find(tab => tab.id === workspaceState.activeTabId);
    const sourceId = activeTab?.prismBinding?.sourceId;
    const importedName = (sourceId && workspaceState.sourceDocuments?.find(source => source.sourceId === sourceId)?.originalName)
      || activeTab?.prismImportName;
    const fileName = !workspaceState.sessionFileName && importedName
      ? `Imported: ${importedName}` : getDisplayName();
    const dirty = !!workspaceState.sessionUserDirty;
    const display = `${fileName}${dirty ? ' *' : ''}`;
    const titleDisplay = savedTitleMessage || display;
    const titleEls = Array.from(document.querySelectorAll('[data-document-title="1"]'));
    const statusEls = Array.from(document.querySelectorAll('[data-document-status="1"]'));
    const autosaveEls = Array.from(document.querySelectorAll('input[data-document-autosave="1"]'));
    titleEls.forEach(titleEl => {
      titleEl.textContent = titleDisplay;
      titleEl.title = workspaceState.sessionFilePath || fileName;
    });
    statusEls.forEach(statusEl => {
      const autosave = state.autosaveEnabled ? 'Autosave On' : 'Autosave Off';
      const savedState = dirty ? 'Unsaved changes' : 'Saved';
      statusEl.textContent = `${autosave} · ${savedState}`;
    });
    autosaveEls.forEach(autosaveEl => {
      autosaveEl.checked = !!state.autosaveEnabled;
    });
    document.title = `Graphitix - ${display}`;
    debug('syncTitle', { fileName, dirty, reason: meta.reason || 'sync' });
  }

  function showSavedTitleMessage(detail = {}) {
    const fileName = String(detail.fileName || getDisplayName()).trim() || 'Untitled.graph';
    savedTitleMessage = `Saved: ${fileName}`;
    if (savedMessageTimer) {
      window.clearTimeout(savedMessageTimer);
    }
    syncTitle({ reason: detail.reason || 'saved-message' });
    savedMessageTimer = window.setTimeout(() => {
      savedTitleMessage = '';
      savedMessageTimer = null;
      syncTitle({ reason: 'saved-message-clear' });
    }, 2200);
  }

  async function buildRecoveryRecord(reason, phaseMetrics, assertSaveTarget) {
    if (!state?.sessionActions || typeof state.sessionActions.buildWorkspaceArchiveBlob !== 'function') {
      return null;
    }
    const context = state.getSessionActionsContext();
    const blob = await state.sessionActions.buildWorkspaceArchiveBlob(context, {
      reason,
      scope: 'workspace',
      useWorker: true,
      snapshotKind: 'recovery',
      policyMode: 'recovery',
      assertSaveTarget,
      onPhase: metric => {
        if(metric?.phase && Number.isFinite(Number(metric.ms))){
          phaseMetrics[metric.phase] = Number(metric.ms);
        }
      }
    });
    assertSaveTarget();
    if (!blob || !currentWorkspaceHasRecoverableData()) {
      return null;
    }
    const workspaceState = state.workspaceState || {};
    const graphTabs = Array.isArray(workspaceState.tabs)
      ? workspaceState.tabs.filter(tab => tab && !tab.isWelcome && tab.type)
      : [];
    return {
      blob,
      meta: {
        app: 'Graphitix',
        kind: 'recovery',
        version: 1,
        recoveryDocumentId: getRecoveryDocumentId(),
        recoveryExclusive: recoveryScopeExclusive,
        savedAt: new Date().toISOString(),
        updatedAt: Date.now(),
        reason,
        dirty: !!workspaceState.sessionUserDirty,
        hasData: true,
        tabCount: graphTabs.length,
        revision: getSessionRevision(),
        fileName: workspaceState.sessionFileName || '',
        filePath: workspaceState.sessionFilePath || '',
        fileScope: workspaceState.sessionFileScope || null,
        fileTargetKind: workspaceState.sessionFileTargetKind || 'new',
        fileTargetTabId: workspaceState.sessionFileScope === 'tab'
          ? (workspaceState.sessionFileTabId || null)
          : null
      }
    };
  }

  function createRecoverySnapshotRequest(reason) {
    return {
      reason,
      state,
      workspaceState: state?.workspaceState,
      scope: recoveryScope,
      documentGeneration: state?.workspaceState?.documentGeneration,
      revision: getSessionRevision()
    };
  }

  function sameRecoverySnapshotRequest(left, right) {
    return left?.state === right?.state
      && left?.workspaceState === right?.workspaceState
      && left?.scope === right?.scope
      && left?.documentGeneration === right?.documentGeneration
      && left?.revision === right?.revision;
  }

  function startRecoverySnapshotRequest(request) {
    recoverySnapshotActiveRequest = request;
    const run = writeRecoverySnapshotOnce(request);
    return run.finally(() => {
      if (recoverySnapshotActiveRequest !== request) return;
      recoverySnapshotActiveRequest = null;
      const pending = recoverySnapshotPendingRequest;
      recoverySnapshotPendingRequest = null;
      if (!pending) return;
      startRecoverySnapshotRequest(pending).then(pending.resolve, pending.reject);
    });
  }

  function writeRecoverySnapshot(reason = 'recovery') {
    const request = createRecoverySnapshotRequest(reason);
    const active = recoverySnapshotActiveRequest;
    if (!active) {
      return startRecoverySnapshotRequest(request);
    }
    if (sameRecoverySnapshotRequest(active, request)) {
      return Promise.resolve({ status: 'skipped', reason: 'in-flight', revision: request.revision });
    }
    const pending = recoverySnapshotPendingRequest;
    if (sameRecoverySnapshotRequest(pending, request)) {
      return Promise.resolve({ status: 'skipped', reason: 'in-flight', revision: request.revision });
    }
    if (pending) {
      pending.resolve({
        status: 'skipped',
        reason: 'superseded',
        revision: pending.revision,
        currentRevision: request.revision
      });
    }
    return new Promise((resolve, reject) => {
      recoverySnapshotPendingRequest = { ...request, resolve, reject };
    });
  }

  function ownsRecoverySnapshot(request) {
    return request.state === state && request.workspaceState === state?.workspaceState
      && request.scope === recoveryScope && request.documentGeneration === state?.workspaceState?.documentGeneration;
  }

  async function writeRecoverySnapshotOnce(request) {
    const { reason, revision } = request;
    if (!ownsRecoverySnapshot(request)) {
      return { status: 'skipped', reason: 'stale-owner', revision: request.revision };
    }
    if (state?.restoringRecovery) {
      return { status: 'skipped', reason: 'restore-in-progress' };
    }
    if (!state?.workspaceState?.sessionUserDirty) {
      return { status: 'skipped', reason: 'clean' };
    }
    if (recoveryClearInFlightCount > 0) {
      return { status: 'skipped', reason: 'recovery-clear-in-progress' };
    }
    if (revision !== getSessionRevision()) {
      return {
        status: 'skipped',
        reason: 'stale-revision',
        revision,
        currentRevision: getSessionRevision()
      };
    }
    const blocker = getAutomaticSnapshotBlocker();
    if (blocker) {
      deferRecoveryForInteraction(reason);
      return { status: 'deferred', reason: blocker, revision };
    }
    if (revision > 0 && lastRecoverySavedRevision >= revision) {
      debug('recovery.write.skippedCurrent', { reason, revision });
      return { status: 'skipped', reason: 'current', revision };
    }
    const documentGeneration = state.workspaceState.documentGeneration;
    const scope = recoveryScope;
    rememberRecoveryScope(scope);
    const inFlightToken = revision > 0 ? revision : -1;
    if (recoveryInFlightRevision === inFlightToken) {
      debug('recovery.write.skippedInFlight', { reason, revision });
      return { status: 'skipped', reason: 'in-flight', revision };
    }
    const sequence = ++recoveryWriteSequence;
    recoveryInFlightRevision = inFlightToken;
    let interactionDeferred = false;
    let snapshotReadinessDeferred = false;
    const recoveryJob = window.Shared?.jobs?.start?.({
      kind: 'recovery',
      component: 'document',
      label: 'Saving recovery snapshot...',
      message: 'Saving recovery snapshot...',
      reason,
      cancellable: false
    }) || null;
    const now = () => window.performance?.now?.() ?? Date.now();
    const totalStartedAt = now();
    const phaseMetrics = {};
    try {
      // Readiness and preview capture can yield across document replacement.
      const record = await buildRecoveryRecord(reason, phaseMetrics, () => {
        if (!ownsRecoverySnapshot(request)) {
          throw Object.assign(new Error('Recovery owner retired.'), { code: 'GRAPHITIX_RECOVERY_OWNER_RETIRED' });
        }
      });
      const currentRevision = getSessionRevision();
      if(revision > 0 && currentRevision !== revision){
        debug('recovery.write.staleRevision', { reason, revision, currentRevision });
        return { status: 'skipped', reason: 'stale-revision', revision, currentRevision };
      }
      if (sequence !== recoveryWriteSequence || recoveryScope !== scope || state?.workspaceState?.documentGeneration !== documentGeneration) {
        debug('recovery.write.superseded', { reason, sequence, latest: recoveryWriteSequence });
        return { status: 'skipped', reason: 'superseded' };
      }
      if (!record) {
        const cleared = await clearRecoverySnapshot('no-recoverable-data', revision, { allowDirty: true });
        if (cleared) {
          lastRecoverySavedRevision = revision;
        }
        return { status: 'skipped', reason: 'no-recoverable-data' };
      }
      const storageStartedAt = now();
      const canWrite = () => sequence === recoveryWriteSequence
        && recoveryScope === scope
        && state?.workspaceState?.documentGeneration === documentGeneration
        && getSessionRevision() === revision;
      const via = await enqueueDocumentStorageOperation(async () => {
        if (!canWrite()) {
          return null;
        }
        if (isDesktop() && typeof window.desktop.writeRecoverySnapshot === 'function') {
          await window.desktop.writeRecoverySnapshot({
            meta: record.meta,
            dataBuffer: await record.blob.arrayBuffer()
          });
          return 'desktop';
        }
        const written = await putWebSnapshot({
          meta: record.meta,
          blob: record.blob
        }, canWrite);
        return written ? 'web' : null;
      });
      phaseMetrics.storage = now() - storageStartedAt;
      if (!via || !canWrite()) {
        return { status: 'skipped', reason: 'stale-storage-completion', revision };
      }
      lastRecoverySavedRevision = revision;
      lastRecoveryPerformance = {
        ...phaseMetrics,
        total: now() - totalStartedAt,
        bytes: record.blob.size,
        revision,
        via
      };
      debug(`recovery.write.${via}`, { bytes: record.blob.size, reason });
      return { status: 'saved', via, bytes: record.blob.size };
    } catch (err) {
      if (err?.code === 'GRAPHITIX_RECOVERY_OWNER_RETIRED') {
        return { status: 'skipped', reason: 'stale-owner', revision };
      }
      if (err?.code === 'GRAPHITIX_RECOVERY_INTERACTION_ACTIVE') {
        interactionDeferred = true;
        deferRecoveryForInteraction(`${reason}:${err.stage || 'checkpoint'}`);
        debug('recovery.write.deferredDuringCheckpoint', {
          reason,
          stage: err.stage || null,
          revision
        });
        return { status: 'deferred', reason: err.reason || 'active-rotation-gesture', revision };
      }
      if (err?.code === 'GRAPHITIX_SNAPSHOT_NOT_READY') {
        snapshotReadinessDeferred = true;
        debug('recovery.write.deferredForSnapshotReadiness', {
          reason,
          snapshotReason: err.reason || null,
          tabId: err.tabId || null,
          component: err.component || null,
          revision
        });
        return { status: 'deferred', reason: 'snapshot-not-ready', revision };
      }
      window.Shared?.jobs?.fail?.(recoveryJob?.id, err);
      console.error('documentState recovery snapshot error', err);
      return { status: 'error', error: err };
    } finally {
      if (recoveryJob && !window.Shared?.jobs?.isCancelled?.(recoveryJob.id)) {
        window.Shared?.jobs?.complete?.(recoveryJob.id, { reason });
      }
      if (recoveryInFlightRevision === inFlightToken) {
        recoveryInFlightRevision = 0;
      }
      if (interactionDeferred && !getAutomaticSnapshotBlocker() && hasRecoverySnapshotDue()) {
        scheduleRecoverySnapshot(`${reason}-interaction-settled`);
      } else if (snapshotReadinessDeferred && hasRecoverySnapshotDue()) {
        scheduleRecoverySnapshot(`${reason}-snapshot-ready-retry`);
      }
    }
  }

  function clearRecoveryTimer() {
    if (recoveryTimer) {
      window.clearTimeout(recoveryTimer);
    }
    recoveryTimer = null;
    recoveryTimerRevision = 0;
  }

  function scheduleRecoverySnapshot(reason = 'document-change') {
    if (!hasRecoverySnapshotDue()) {
      debug('recovery.schedule.skipped', {
        reason,
        revision: getSessionRevision(),
        lastRecoverySavedRevision,
        recoveryInFlightRevision
      });
      return;
    }
    if (getAutomaticSnapshotBlocker()) {
      deferRecoveryForInteraction(reason);
      return;
    }
    const now = Date.now();
    if (!recoveryPendingSince) {
      recoveryPendingSince = now;
    }
    const scheduledRevision = getSessionRevision();
    const remainingMaxDefer = Math.max(0, RECOVERY_MAX_DEFER_MS - (now - recoveryPendingSince));
    const delay = Math.min(RECOVERY_DELAY_MS, remainingMaxDefer);
    clearRecoveryTimer();
    recoveryTimerRevision = scheduledRevision;
    recoveryTimer = window.setTimeout(() => {
      const timerRevision = recoveryTimerRevision;
      clearRecoveryTimer();
      if (timerRevision > 0 && lastRecoverySavedRevision >= timerRevision) {
        recoveryPendingSince = 0;
        debug('recovery.timer.skippedCurrent', { reason, scheduledRevision: timerRevision, lastRecoverySavedRevision });
        return;
      }
      if (getAutomaticSnapshotBlocker()) {
        deferRecoveryForInteraction(reason);
        return;
      }
      recoveryPendingSince = 0;
      void writeRecoverySnapshot(reason);
    }, delay);
    debug('recovery.schedule', { reason, revision: recoveryTimerRevision, delay });
  }

  async function clearRecoveryScopeRecords(scope, isCurrentClearTarget, sources = null) {
    const includes = source => !sources || sources.has(source);
    if (!isCurrentClearTarget()) return { stale: true, failures: [] };
    const failures = [];

    if (includes('local') && !clearLocalCanonicalJournal(scope)) {
      failures.push({ store: 'local-journal', message: 'Local recovery journal remains present.' });
    }

    if (!isCurrentClearTarget()) return { stale: true, failures };
    if (includes('snapshot') && isDesktop() && typeof window.desktop.clearRecoverySnapshot === 'function') {
      try {
        await window.desktop.clearRecoverySnapshot();
      } catch (err) {
        failures.push({ store: 'desktop-snapshot', message: err?.message || String(err) });
      }
    } else if (includes('snapshot') && window.indexedDB) {
      try {
        const snapshotCleared = await clearWebSnapshot(isCurrentClearTarget, scope);
        if (!snapshotCleared && !isCurrentClearTarget()) return { stale: true, failures };
        if (!snapshotCleared) failures.push({ store: 'web-snapshot', message: 'Snapshot clear was not committed.' });
      } catch (err) {
        failures.push({ store: 'web-snapshot', message: err?.message || String(err) });
      }
    }

    if (!isCurrentClearTarget()) return { stale: true, failures };
    if (includes('indexeddb') && window.indexedDB) {
      try {
        const journalCleared = await clearCanonicalJournal(isCurrentClearTarget, scope);
        if (!journalCleared && !isCurrentClearTarget()) return { stale: true, failures };
        if (!journalCleared) failures.push({ store: 'indexeddb-journal', message: 'Journal clear was not committed.' });
      } catch (err) {
        failures.push({ store: 'indexeddb-journal', message: err?.message || String(err) });
      }
    }
    return { stale: false, failures };
  }

  async function clearRecoverySnapshot(reason = 'clear', expectedRevision = null, options = {}) {
    const allowDirty = options.allowDirty === true;
    const scope = recoveryScope;
    const isCurrentClearTarget = () => recoveryScope === scope
      && (expectedRevision === null || expectedRevision === undefined
        || (getSessionRevision() === Number(expectedRevision)
          && (allowDirty || !state?.workspaceState?.sessionUserDirty)));
    const currentRevision = getSessionRevision();
    if (!isCurrentClearTarget()) {
      debug('recovery.clear.skippedStale', {
        reason,
        expectedRevision: Number(expectedRevision),
        currentRevision,
        userDirty: !!state?.workspaceState?.sessionUserDirty
      });
      return false;
    }
    cancelRecoveryClearRetry();
    if (recoveryClearInFlightCount === 0) {
      recoveryClearStartRevision = currentRevision;
    }
    recoveryClearInFlightCount += 1;
    recoveryWriteSequence += 1;
    canonicalJournalSequence += 1;
    canonicalJournalPendingRequest = null;
    canonicalJournalTabOrder = null;
    canonicalJournalDocumentId = null;
    try {
      const outcome = await enqueueDocumentStorageOperation(() =>
        clearRecoveryScopeRecords(scope, isCurrentClearTarget));

      if (outcome?.stale || !isCurrentClearTarget()) {
        debug('recovery.clear.skippedStale', {
          reason,
          expectedRevision: Number(expectedRevision),
          currentRevision: getSessionRevision(),
          userDirty: !!state?.workspaceState?.sessionUserDirty
        });
        return false;
      }
      if (!outcome || outcome.failures.length) {
        debug('recovery.clearFailed', {
          reason,
          failures: outcome?.failures || [{ message: 'Storage clear did not complete.' }]
        });
        scheduleRecoveryClearRetry(reason, expectedRevision, { allowDirty });
        return false;
      }
      if (!state?.workspaceState?.sessionUserDirty && Number.isFinite(Number(expectedRevision))) {
        lastRecoverySavedRevision = Math.max(lastRecoverySavedRevision, Number(expectedRevision));
      }
      debug('recovery.clear', { reason });
      window.Main?.prismDocuments?.scheduleAssetCollection?.();
      return true;
    } catch (err) {
      debug('recovery.clearFailed', { reason, message: err?.message || String(err) });
      if (isCurrentClearTarget()) {
        scheduleRecoveryClearRetry(reason, expectedRevision, { allowDirty });
      }
      return false;
    } finally {
      recoveryClearInFlightCount = Math.max(0, recoveryClearInFlightCount - 1);
      if (recoveryClearInFlightCount === 0) {
        const clearStartRevision = recoveryClearStartRevision;
        recoveryClearStartRevision = 0;
        const latestRevision = getSessionRevision();
        if (state?.workspaceState?.sessionUserDirty && latestRevision > clearStartRevision) {
          const latestChange = {
            type: 'dirty',
            revision: latestRevision,
            userDirty: true,
            reason: `${reason}-newer-revision`,
            details: { origin: 'user', directPayloadMutation: true }
          };
          persistCanonicalJournalNow(latestChange);
          scheduleCanonicalJournal(latestChange, { writeAll: true });
          scheduleRecoverySnapshot(`${reason}-newer-revision`);
        }
      }
    }
  }

  async function readStoredRecoverySnapshot(scope = recoveryScope) {
    try {
      if (isDesktop() && typeof window.desktop.readRecoverySnapshot === 'function') {
        const result = await window.desktop.readRecoverySnapshot();
        if (!result?.exists || !result?.dataBase64) {
          return null;
        }
        return {
          meta: result.meta || {},
          blob: base64ToBlob(result.dataBase64)
        };
      }
      const record = await getWebSnapshot(scope);
      if (!record?.blob) {
        return null;
      }
      return record;
    } catch (err) {
      debug('recovery.readFailed', { message: err?.message || String(err) });
      return null;
    }
  }

  function recoveryUpdatedAt(meta) {
    return Number(meta?.updatedAt) || Date.parse(meta?.savedAt) || 0;
  }

  function orderRecoveryCandidates(candidates, scope) {
    const byRevision = (left, right) => (Number(right.meta.revision) || 0) - (Number(left.meta.revision) || 0);
    const identities = new Set(candidates.map(candidate => candidate.meta.recoveryDocumentId).filter(Boolean));
    const splitLegacy = !isDesktop() && scope === LEGACY_SCOPE && identities.size > 1;
    if (!splitLegacy) return [candidates.sort(byRevision)];
    // Old versions could leave different documents in the former global
    // slot. Their revisions are incomparable; keep their backends separate.
    const groups = new Map();
    for (const candidate of candidates) {
      const id = candidate.meta.recoveryDocumentId || null;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(candidate);
    }
    const groupTime = group => Math.max(...group.map(candidate => recoveryUpdatedAt(candidate.meta)));
    return [...groups.values()].sort((a, b) => groupTime(b) - groupTime(a))
      .map(group => group.sort(byRevision));
  }

  async function readRecoverySnapshot(scope = recoveryScope) {
    const stored = await readStoredRecoverySnapshot(scope);
    const read = async () => {
      let durable = null;
      if (window.indexedDB) {
        try { durable = await getCanonicalJournal(scope); }
        catch (err) { debug('journal.readFailed', { message: err?.message || String(err) }); }
      }
      return { local: readLocalCanonicalJournal(false, scope), durable };
    };
    const build = async journals => {
      const candidates = [
        { source: 'snapshot', meta: stored?.meta, record: stored },
        { source: 'indexeddb', meta: journals.durable?.meta, journal: journals.durable },
        { source: 'local', meta: journals.local?.meta, journal: journals.local }
      ].filter(candidate => candidate.meta);
      const groups = orderRecoveryCandidates(candidates, scope);
      const admit = (record, group) => {
        if (!isDesktop() && scope === LEGACY_SCOPE) {
          record.legacySources = new Set(group.map(candidate => candidate.source));
        }
        return record;
      };
      const parse = async record => {
        if (!record?.blob) return null;
        const parser = window.Shared?.graphArchive?.parseFile;
        if (typeof parser === 'function') {
          record.parsed = await parser(record.blob, {
            fileName: record.meta.fileName || 'recovered.graph'
          });
          if (!Array.isArray(record.parsed?.session?.tabs) || !record.parsed.session.tabs.length) {
            throw new Error('Recovery archive has no valid tab directory.');
          }
        }
        return record;
      };
      let parsedCheckpoint;
      const readCheckpoint = async () => {
        if (parsedCheckpoint === undefined) {
          try { parsedCheckpoint = await parse(stored); }
          catch (err) {
            debug('recovery.candidateRejected', { source: 'snapshot', message: err?.message || String(err) });
            parsedCheckpoint = null;
          }
        }
        return parsedCheckpoint;
      };
      for (const group of groups) for (const candidate of group) {
        try {
          if (candidate.source === 'snapshot') {
            const record = await readCheckpoint();
            if (record) return admit(record, group);
            continue;
          }
          // Rich artifacts are eligible only within the same persistent lineage.
          const earlier = stored?.meta?.recoveryDocumentId
            && stored.meta.recoveryDocumentId === candidate.meta.recoveryDocumentId
            ? await readCheckpoint() : null;
          const record = await parse(await buildRecoveryRecordFromJournal(candidate.journal, earlier));
          if (record) return admit(record, group);
        } catch (err) {
          debug('recovery.candidateRejected', { source: candidate.source, message: err?.message || String(err) });
        }
      }
      return null;
    };
    const retain = window.Main?.prismDocuments?.withRecoverySourceReferences;
    return typeof retain === 'function' ? retain(read, build) : build(await read());
  }

  function captureRecoveryRestoreTarget() {
    const workspaceState = state?.workspaceState || null;
    return {
      workspaceState,
      session: state?.session || null,
      revision: getSessionRevision(),
      tabsReference: workspaceState?.tabs || null,
      tabs: Array.isArray(workspaceState?.tabs) ? workspaceState.tabs.slice() : [],
      activeTabId: workspaceState?.activeTabId || null,
      nextId: workspaceState?.nextId
    };
  }

  function isRecoveryRestoreTargetCurrent(target) {
    const workspaceState = state?.workspaceState || null;
    return !!target
      && workspaceState === target.workspaceState
      && state?.session === target.session
      && !workspaceState?.documentOperation?.active
      && getSessionRevision() === target.revision
      && workspaceState?.tabs === target.tabsReference
      && Array.isArray(workspaceState?.tabs)
      && workspaceState.tabs.length === target.tabs.length
      && workspaceState.tabs.every((tab, index) => tab === target.tabs[index])
      && (workspaceState.activeTabId || null) === target.activeTabId
      && workspaceState.nextId === target.nextId;
  }

  async function* browserRecoverySelections(restoreTarget) {
    const ranked = [];
    const exclusiveOwnershipAvailable = !!(await recoveryScopeLease);
    let held = new Set();
    try {
      const locks = await window.navigator?.locks?.query?.();
      held = new Set((locks?.held || []).map(lock => lock.name));
    } catch (err) { debug('recovery.scopeQueryFailed', { message: err?.message || String(err) }); }
    // A reloading window has exactly one recovery lineage. Only a genuinely
    // new window may discover an abandoned workspace from another namespace.
    const scopes = preferredRecoveryScope ? [preferredRecoveryScope] : await listRecoveryScopes();
    for (const scope of scopes) {
      if (scope === recoveryScope || held.has(RECOVERY_SCOPE_PREFIX + scope)) continue;
      const local = readLocalCanonicalJournal(false, scope);
      const snapshot = await readStoredRecoverySnapshot(scope);
      let durableMeta = null;
      try { durableMeta = await getCanonicalJournalMeta(scope); }
      catch (err) { debug('journal.readFailed', { message: err?.message || String(err) }); }
      const metadata = [local?.meta, snapshot?.meta, durableMeta].filter(Boolean);
      if (!metadata.length) continue;
      const updatedAt = Math.max(...metadata.map(recoveryUpdatedAt), 0);
      const claimable = scope === LEGACY_SCOPE || metadata.some(meta => meta.recoveryExclusive === true);
      ranked.push({ scope, updatedAt, claimable });
    }
    ranked.sort((a, b) => b.updatedAt - a.updatedAt);
    for (const { scope, claimable } of ranked) {
      if (!isRecoveryRestoreTargetCurrent(restoreTarget)) return;
      // Without Web Locks we can offer a non-destructive copy, but cannot
      // safely adopt or delete a namespace which may still have a live writer.
      const copyOnly = !exclusiveOwnershipAvailable || !claimable;
      let lease = null;
      if (!copyOnly) {
        try { lease = await claimRecoveryScope(scope); }
        catch (err) { debug('recovery.scopeClaimFailed', { message: err?.message || String(err) }); }
        if (!lease) continue;
      }
      try {
        const record = await readRecoverySnapshot(scope);
        if (!record?.meta?.dirty || !record.blob || !isRecoveryRestoreTargetCurrent(restoreTarget)) continue;
        yield { record, scope, lease, copyOnly };
      } catch (err) {
        debug('recovery.scopeRejected', { scope, message: err?.message || String(err) });
      } finally {
        // The adopted scope transfers its lease to the active renderer.
        // Skipped, discarded, migrated or failed selections release theirs.
        if (recoveryScope !== scope) lease?.release();
      }
    }
  }

  async function* recoverySelections(restoreTarget) {
    if (isDesktop()) yield { record: await readRecoverySnapshot(), scope: recoveryScope };
    else yield* browserRecoverySelections(restoreTarget);
  }

  async function discardRecoverySelection(selection, target, reason) {
    if (selection.copyOnly) return;
    if (isDesktop()) {
      await clearRecoverySnapshot(reason, target.revision);
      return;
    }
    // A foreign namespace can only be cleared while its startup claim is held.
    if (!selection.lease || selection.lease.scope !== selection.scope) return;
    const outcome = await enqueueDocumentStorageOperation(() =>
      clearRecoveryScopeRecords(selection.scope, () => isRecoveryRestoreTargetCurrent(target), selection.record.legacySources));
    if (outcome.failures.length) debug('recovery.scopeClearFailed', { scope: selection.scope, failures: outcome.failures });
    window.Main?.prismDocuments?.scheduleAssetCollection?.();
  }

  async function persistRestoredRecoveryCopy(record) {
    const target = captureRecoveryRestoreTarget();
    const scope = recoveryScope;
    const canWrite = () => recoveryScope === scope && isRecoveryRestoreTargetCurrent(target)
      && !!state?.workspaceState?.sessionUserDirty;
    rememberRecoveryScope(scope);
    const copy = {
      blob: record.blob,
      meta: {
        ...record.meta, recoveryDocumentId: getRecoveryDocumentId(), recoveryExclusive: recoveryScopeExclusive,
        revision: target.revision, updatedAt: Date.now(), savedAt: new Date().toISOString()
      }
    };
    try {
      const committed = await enqueueDocumentStorageOperation(() => putWebSnapshot(copy, canWrite));
      if (canWrite()) persistCanonicalJournalNow({ reason: 'recovery-copy' });
      return committed;
    } catch (err) {
      debug('recovery.copyCheckpointFailed', { message: err?.message || String(err) });
      if (canWrite()) persistCanonicalJournalNow({ reason: 'recovery-copy' });
      return false;
    }
  }

  async function restoreSelectedRecovery() {
    const restoreTarget = captureRecoveryRestoreTarget();
    if (restoreTarget.workspaceState?.documentOperation?.active) {
      return false;
    }
    for await (const selection of recoverySelections(restoreTarget)) {
      const record = selection.record;
      if (!record?.blob || !record?.meta?.dirty) continue;
      const hasRecoverableData = recoveryRecordHasRecoverableData(record);
      if (!isRecoveryRestoreTargetCurrent(restoreTarget)) {
        debug('recovery.restoreSkippedWorkspaceChanged', {
          startingRevision: restoreTarget.revision,
          currentRevision: getSessionRevision()
        });
        return false;
      }
      if (!hasRecoverableData) {
        await discardRecoverySelection(selection, restoreTarget, 'no-recoverable-data');
        continue;
      }
      const fileName = record.meta.fileName || 'recovered.graph';
      const savedAt = record.meta.savedAt ? new Date(record.meta.savedAt).toLocaleString() : 'a previous session';
      const firstGraph = record.parsed?.session?.tabs?.[0]?.title;
      const description = firstGraph ? ' (' + firstGraph + ')' : '';
      const message = 'Graphitix found recovered changes for ' + fileName + description + ' from ' + savedAt + '.';
      const action = selection.copyOnly
        ? ' Exclusive recovery ownership is unavailable for this record. Restore a separate copy? The original recovery record will be kept.'
        : ' Restore them now? Cancel discards only this recovery copy.';
      const shouldRestore = typeof window.confirm !== 'function' || window.confirm(message + action);
      if (!shouldRestore) {
        await discardRecoverySelection(selection, restoreTarget, 'user-discarded-recovery');
        return false;
      }
      record.blob.name = fileName;
      state.restoringRecovery = true;
      try {
        const restoreMeta = { reason: 'recovery-restore', fileName: record.meta.fileName || '' };
        if (record.parsed) {
          await state.sessionActions.applyArchiveBlob(state.getSessionActionsContext(), record.blob, restoreMeta, record.parsed);
        } else {
          await state.sessionActions.applyArchiveBlob(state.getSessionActionsContext(), record.blob, restoreMeta);
        }
        // A recovered document continues the durable revision lineage. Do not
        // restart at the new renderer's revision 0 and lose to an older checkpoint.
        state.session.adoptRecoveredRevision?.(record.meta.revision);
        if (!selection.copyOnly && typeof record.meta.recoveryDocumentId === 'string' && record.meta.recoveryDocumentId) {
          recoveryDocumentIdentity = {
            generation: state.workspaceState.documentGeneration,
            id: record.meta.recoveryDocumentId
          };
        }
        state.workspaceState.sessionFileHandle = null;
        state.workspaceState.sessionFilePath = record.meta.filePath || '';
        state.workspaceState.sessionFileName = record.meta.fileName || fileName;
        state.workspaceState.sessionFileScope = record.meta.fileScope || 'workspace';
        state.workspaceState.sessionFileTargetKind = record.meta.fileTargetKind === 'existing'
          || (!record.meta.fileTargetKind && (record.meta.fileName || record.meta.filePath))
          ? 'existing'
          : 'new';
        const recoveredGraphTabs = Array.isArray(state.workspaceState.tabs)
          ? state.workspaceState.tabs.filter(tab => tab && !tab.isWelcome && tab.type)
          : [];
        state.workspaceState.sessionFileTabId = state.workspaceState.sessionFileScope === 'tab'
          ? (record.meta.fileTargetTabId || (recoveredGraphTabs.length === 1 ? recoveredGraphTabs[0].id : null))
          : null;
        state.session.markSessionDirty('recovery-restored', {
          fileName: state.workspaceState.sessionFileName,
          recoveredAt: record.meta.savedAt || null,
          origin: 'user'
        });
        // The recovered archive already is the exact checkpoint for this newly dirty
        // revision. Rebuilding it immediately would re-read the just-projected DOM,
        // mutate canonical state, and invalidate the cache that was successfully
        // restored. The next genuine user revision schedules the next checkpoint.
        clearRecoveryTimer();
        recoveryPendingSince = 0;
        recoveryTimerRevision = 0;
        lastRecoverySavedRevision = getSessionRevision();
      } finally {
        state.restoringRecovery = false;
      }
      if (selection.lease && selection.scope !== LEGACY_SCOPE) {
        switchRecoveryScope(selection.scope, selection.lease);
      } else if (!isDesktop()) {
        // Legacy records migrate by committing the already admitted archive,
        // never by recapturing live component state. Without a lock, recovery
        // is a copy and the original namespace is intentionally retained.
        const committed = await persistRestoredRecoveryCopy(record);
        if (committed && selection.lease && selection.scope === LEGACY_SCOPE) {
          const outcome = await enqueueDocumentStorageOperation(() =>
            clearRecoveryScopeRecords(selection.scope, () => true, record.legacySources));
          if (outcome.failures.length) debug('recovery.legacyMigrationClearFailed', { failures: outcome.failures });
          window.Main?.prismDocuments?.scheduleAssetCollection?.();
        }
      }
      syncTitle({ reason: 'recovery-restored' });
      return true;
    }
    return false;
  }

  async function maybeRestoreRecovery(options = {}) {
    // Explicit public examples start a new browser recovery lineage. Do not
    // discover, adopt, or discard a different window's recovery records.
    const fresh = options.freshBrowserDocument === true && !isDesktop();
    const restored = fresh ? false : await restoreSelectedRecovery();
    // Bind even a clean startup to its own window. Otherwise reloading an
    // empty or saved workspace re-enters global abandoned-record discovery.
    if (state && recoveryScope) rememberRecoveryScope(recoveryScope);
    return restored;
  }

  async function runAutosave(reason = 'autosave') {
    if (!state?.autosaveEnabled) {
      return { status: 'skipped', reason: 'disabled' };
    }
    if (!state.workspaceState?.sessionUserDirty) {
      return { status: 'skipped', reason: 'clean' };
    }
    const blocker = getAutomaticSnapshotBlocker('autosave');
    if (blocker) return { status: 'deferred', reason: blocker };
    const revision = getSessionRevision();
    if (revision > 0 && autosaveInFlightRevision === revision) {
      return { status: 'skipped', reason: 'in-flight', revision };
    }
    if (revision > 0 && lastAutosaveNoTargetRevision === revision && !state.workspaceState?.sessionFileHandle) {
      if (hasRecoverySnapshotDue()) {
        await writeRecoverySnapshot(`${reason}-private-snapshot`);
      }
      return { status: 'skipped', reason: 'no-file-target', revision };
    }
    autosaveInFlightRevision = revision;
    const autosaveJob = window.Shared?.jobs?.start?.({
      kind: 'save',
      component: 'document',
      label: 'Autosaving workspace...',
      message: 'Autosaving workspace...',
      reason,
      cancellable: false
    }) || null;
    let result = null;
    try {
      result = await state.sessionActions.autosaveWorkspace(state.getSessionActionsContext(), { reason });
      if (result?.status === 'saved' || result?.status === 'downloaded') {
        const savedRevision = Number.isFinite(Number(result.savedRevision))
          ? Number(result.savedRevision)
          : revision;
        const currentRevision = getSessionRevision();
        if (savedRevision === currentRevision && !state.workspaceState?.sessionUserDirty) {
          // The save path's clean-state event owns recovery deletion. Record the
          // revision here only for save adapters that do not emit that event.
          lastRecoverySavedRevision = Math.max(lastRecoverySavedRevision, savedRevision);
        } else if (hasRecoverySnapshotDue() && !recoveryTimer) {
          scheduleRecoverySnapshot(`${reason}-newer-revision`);
        }
      } else {
        if (result?.reason === 'no-file-target') {
          lastAutosaveNoTargetRevision = revision;
        }
        if (hasRecoverySnapshotDue()) {
          await writeRecoverySnapshot(`${reason}-private-snapshot`);
        }
      }
    } finally {
      if (autosaveJob && !window.Shared?.jobs?.isCancelled?.(autosaveJob.id)) {
        window.Shared?.jobs?.complete?.(autosaveJob.id, { reason });
      }
      if (autosaveInFlightRevision === revision) {
        autosaveInFlightRevision = 0;
      }
    }
    syncTitle({ reason });
    return result;
  }

  function setAutosaveEnabled(enabled, meta = {}) {
    state.autosaveEnabled = !!enabled;
    writeAutosavePreference(state.autosaveEnabled);
    if (state.autosaveEnabled) {
      void runAutosave(meta.reason || 'autosave-enabled');
    }
    syncTitle({ reason: meta.reason || 'autosave-toggle' });
  }

  function handleAutosaveToggle(event) {
    const autosaveToggle = event.target?.closest?.('input[data-document-autosave="1"]');
    if (autosaveToggle) {
      setAutosaveEnabled(autosaveToggle.checked, { reason: 'autosave-toggle-ui' });
    }
  }

  function bindUi() {
    document.addEventListener('change', handleAutosaveToggle, true);

  }

  namespace.init = function init(options = {}) {
    if (state) {
      syncTitle({ reason: 'init-repeat' });
      return namespace;
    }
    state = {
      session: options.session,
      sessionActions: options.sessionActions,
      workspaceState: options.workspaceState,
      getSessionActionsContext: options.getSessionActionsContext,
      dom: options.dom || {},
      autosaveEnabled: readAutosavePreference(),
      restoringRecovery: false
    };
    initializeRecoveryScope();
    previewChangesUnsubscribe = Main.previews?.subscribePreviewChanges?.((tab, change) => {
      if (!change?.changed || !state?.workspaceState?.tabs?.includes(tab)) return;
      scheduleCanonicalJournal({ tabId: tab.id, reason: 'preview-publication' });
    }) || null;
    bindUi();
    documentStateChangeHandler = event => {
      if (!state) {
        return;
      }
      const type = event?.detail?.type || 'change';
      if (type === 'saved' || type === 'saved-copy') {
        showSavedTitleMessage(event.detail || {});
      }
      syncTitle({ reason: type });
      if (state.workspaceState?.sessionUserDirty) {
        const changeDetails = event?.detail?.details || {};
        const directPayloadMutation = changeDetails.directPayloadMutation === true
          && changeDetails.origin !== 'lifecycle';
        if (directPayloadMutation) {
          persistCommittedRecoveryState({
            ...changeDetails,
            reason: event?.detail?.reason || type
          });
        } else {
          scheduleCanonicalJournal(event?.detail || {});
          scheduleRecoverySnapshot(type);
        }
      } else if ((type === 'saved' || type === 'clean') && !state.restoringRecovery) {
        clearRecoveryTimer();
        recoveryPendingSince = 0;
        lastAutosaveNoTargetRevision = 0;
        const revision = Number(event?.detail?.revision ?? getSessionRevision());
        void clearRecoverySnapshot(type, revision);
      }
    };
    window.addEventListener('graphitix:document-state-change', documentStateChangeHandler);
    rotationGestureHandler = event => {
      const detail = event?.detail || {};
      if (detail.phase !== 'end' || Number(detail.activeCount) > 0 || !hasRecoverySnapshotDue()) {
        return;
      }
      scheduleRecoverySnapshot(`${detail.componentKey || 'plot3d'}-rotation-settled`);
    };
    window.addEventListener('graphitix:plot3d-rotation-gesture', rotationGestureHandler);
    ownerInteractionSettledHandler = () => {
      if (!getAutomaticSnapshotBlocker() && hasRecoverySnapshotDue()) {
        scheduleRecoverySnapshot('owner-interaction-settled');
      }
    };
    window.addEventListener('graphitix:owner-interaction-settled', ownerInteractionSettledHandler);
    recoveryInterval = window.setInterval(() => {
      if (!hasRecoverySnapshotDue()) {
        return;
      }
      if (recoveryTimer) {
        return;
      }
      if (getAutomaticSnapshotBlocker()) {
        deferRecoveryForInteraction('recovery-interval');
        return;
      }
      if (recoveryPendingSince) {
        scheduleRecoverySnapshot('recovery-interval-resume');
        return;
      }
      void writeRecoverySnapshot('recovery-interval');
    }, RECOVERY_INTERVAL_MS);
    autosaveInterval = window.setInterval(() => {
      void runAutosave('autosave-interval');
    }, AUTOSAVE_INTERVAL_MS);
    syncTitle({ reason: 'init' });
    debug('init', {
      autosaveEnabled: state.autosaveEnabled,
      isDesktop: isDesktop()
    });
    return namespace;
  };

  namespace.getPrismRecoveryAssetIds = async function getPrismRecoveryAssetIds() {
    const db = await openWebDb();
    const entries = await readStoreEntries(db, WEB_JOURNAL_STORE);
    const scopes = new Set(entries.map(([key]) => scopeFromKey(key, JOURNAL_META_KEY)).filter(Boolean));
    // An incomplete namespace cannot authorize asset deletion.
    for (const [key] of entries) {
      if (typeof key === 'string' && key.startsWith(RECOVERY_SCOPE_PREFIX)) {
        const scope = key.split(':')[1];
        if (!scopes.has(scope)) throw new Error('Recovery journal metadata is missing.');
      } else if (!scopes.has(LEGACY_SCOPE)) throw new Error('Legacy recovery journal metadata is missing.');
    }
    const journals = [...scopes].map(scope => journalFromEntries(entries, scope));
    for (const scope of localRecoveryScopes()) journals.push(readLocalCanonicalJournal(true, scope));
    return journals.flatMap(journal => {
      if (!journal) return [];
      if (!Array.isArray(journal.meta?.tabOrder)
        || (journal.meta.sourceDocuments != null && !Array.isArray(journal.meta.sourceDocuments))) {
        throw new Error('Recovery source references could not be validated.');
      }
      const tabIds = new Set(journal.meta.tabOrder);
      const recordedIds = new Set((journal.tabs || []).map(tab => tab.id));
      if (tabIds.size !== journal.meta.tabOrder.length || [...tabIds].some(id => !recordedIds.has(id))) {
        throw new Error('Recovery tab directory is incomplete or duplicated.');
      }
      const sourceIds = new Set((journal?.tabs || []).filter(tab => tabIds.has(tab.id))
        .map(tab => tab.prismBinding?.sourceId).filter(Boolean));
      for (const id of sourceIds) {
        if (!journal.meta.sourceDocuments?.some(source => source.sourceId === id)) {
          throw new Error('A recovery source descriptor is missing.');
        }
      }
      return (Array.isArray(journal?.meta?.sourceDocuments) ? journal.meta.sourceDocuments : [])
        .filter(source => sourceIds.has(source.sourceId)).flatMap(source => [
          String(source?.baselineAssetId || source?.sourceId || ''),
          String(source?.previousBaselineAssetId || ''),
          String(source?.pendingSave?.candidateAssetId || '')
        ]);
    }).filter(Boolean);
  };

  namespace.getRecoveryStorageKeys = () => recoveryStorageKeys();
  namespace.setAutosaveEnabled = setAutosaveEnabled;
  namespace.writeRecoverySnapshot = writeRecoverySnapshot;
  namespace.getRecoveryPerformance = () => lastRecoveryPerformance ? { ...lastRecoveryPerformance } : null;
  namespace.clearRecoverySnapshot = clearRecoverySnapshot;
  namespace.persistCanonicalJournalNow = persistCanonicalJournalNow;
  namespace.scheduleCanonicalJournal = scheduleCanonicalJournal;
  namespace.persistCommittedRecoveryState = persistCommittedRecoveryState;
  namespace.maybeRestoreRecovery = maybeRestoreRecovery;
  namespace.runAutosave = runAutosave;
  namespace.syncTitle = syncTitle;
  namespace.dispose = function dispose() {
    document.removeEventListener('change', handleAutosaveToggle, true);
    clearRecoveryTimer();
    cancelRecoveryClearRetry();
    if (savedMessageTimer) window.clearTimeout(savedMessageTimer);
    if (recoveryInterval) window.clearInterval(recoveryInterval);
    if (autosaveInterval) window.clearInterval(autosaveInterval);
    if (documentStateChangeHandler) window.removeEventListener('graphitix:document-state-change', documentStateChangeHandler);
    if (rotationGestureHandler) window.removeEventListener('graphitix:plot3d-rotation-gesture', rotationGestureHandler);
    if (ownerInteractionSettledHandler) window.removeEventListener('graphitix:owner-interaction-settled', ownerInteractionSettledHandler);
    previewChangesUnsubscribe?.();
    previewChangesUnsubscribe = null;
    recoveryDocumentIdentity = null;
    const lease = recoveryScopeLease;
    recoveryScopeLease = null;
    recoveryScopeExclusive = false;
    recoveryScope = null;
    preferredRecoveryScope = null;
    documentStorageQueue.finally(() => lease?.then(owner => owner?.release()));
    canonicalJournalDocumentId = null;
    recoveryPendingSince = 0;
    canonicalJournalSequence += 1;
    canonicalJournalPendingRequest = null;
    canonicalJournalTabOrder = null;
    canonicalJournalWriteActive = false;
    canonicalJournalWrite = Promise.resolve();
    recoveryInterval = null;
    autosaveInterval = null;
    documentStateChangeHandler = null;
    rotationGestureHandler = null;
    ownerInteractionSettledHandler = null;
    state = null;
  };
})();
