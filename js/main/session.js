(function() {
  "use strict";
  const Main = window.Main = window.Main || {};
  const Shared = window.Shared = window.Shared || {};
  if(typeof Shared.renderCacheSchema?.validate !== 'function' && typeof require === 'function'){
    try {
      require('../shared/renderCacheSchema.js');
    } catch (err) {
      console.debug('Debug: session renderCacheSchema helper require failed', { message: err?.message || String(err) });
    }
  }
  if(typeof Shared.workspaceTabs?.ensureTabState !== 'function' && typeof require === 'function'){
    try {
      require('../shared/workspaceTabs.js');
    } catch (err) {
      console.debug('Debug: session workspaceTabs helper require failed', { message: err?.message || String(err) });
    }
  }
  const namespace = Main.session = Main.session || {};
  const emitRenderCacheEvent = event => Shared.renderCacheDiagnostics?.emit?.(event);

  /**
   * @typedef {Object} WorkspaceTab
   * @property {string} id Unique identifier for the tab.
   * @property {string} title Display title shown in the tab list.
   * @property {string|null} [type] Workspace type slug used to resolve component behavior.
   * @property {*} [payload] Serialized component payload used when restoring the workspace.
   * @property {string|null} [payloadSignature] Cached signature of the payload for fast comparisons.
   * @property {string|null} [duplicateSource] Optional source tab identifier when duplicating.
   * @property {boolean} [isWelcome] Flag indicating the tab is the static welcome screen.
   * @property {boolean} [allowClose] Whether the tab can be closed by the user.
   * @property {boolean} [isRenaming] True when the inline rename UI is active.
   * @property {string|null} [previewMarkup] Cached HTML preview string for quick hover previews.
   * @property {string|null} [previewSignature] Signature used to detect preview changes.
   * @property {Object|null} [previewMeta] Metadata captured when generating previews.
   * @property {string|null} [previewSuppressedSignature] Empty payload revision that must not recapture stale graph DOM.
   * @property {Object|null} [layoutState] Serialized panel/layout sizing information.
   * @property {string|null} [layoutSignature] Cached signature of the layout state.
   */

  /**
   * @typedef {Object} WorkspaceState
   * @property {WorkspaceTab[]} tabs Ordered list of workspace tabs.
   * @property {string|null} activeTabId Identifier of the currently active tab.
   * @property {number} nextId Incrementing counter used when generating tab IDs.
   * @property {string|null} pendingDuplicateSource Tab ID staged for duplication confirmation.
   * @property {string|null} lastActiveGraphId Last non-welcome tab viewed by the user.
   * @property {string|null} renameFocusId Tab ID requesting focus after rename toggles.
   * @property {Object|null} pendingClosePrompt Tracks the state for unsaved-close prompts.
   * @property {FileSystemFileHandle|Object|null} sessionFileHandle Handle returned by the File System Access API.
   * @property {string} sessionFileName Friendly name of the current session file.
   * @property {'tab'|'workspace'|null} sessionFileScope Scope of the last saved/opened `.graph` archive.
   * @property {string|null} sessionFileTabId Owner tab for a tab-scoped `.graph` file target.
   * @property {'new'|'existing'} sessionFileTargetKind Whether Save may create the initial file or must update an existing one.
   * @property {boolean} sessionDirty True when the in-memory session differs from disk.
   * @property {number} sessionRevision Monotonic counter incremented on dirty-state changes.
   * @property {Object|null} documentOperation Active document-level transaction, if any.
   * @property {Object|null} prismImportOperation Active Prism source/derived import barrier, if any.
   * @property {string|null} draggingTabId Tab currently being dragged in the UI.
   * @property {number|null} dragStartIndex Starting index for the active drag operation.
   * @property {string|null} dragOverTabId Tab currently hovered while dragging.
   * @property {boolean} dragInsertBefore Whether the drop marker appears before the hovered tab.
   */

  const workspaceState = namespace.workspaceState || {
    tabs: [],
    activeTabId: null,
    nextId: 1,
    pendingDuplicateSource: null,
    lastActiveGraphId: null,
    loadedWorkspaces: {},
    renderedWorkspaceByType: {},
    renameFocusId: null,
    pendingClosePrompt: null,
    sessionFileHandle: null,
    sessionFileName: '',
    sessionFilePath: '',
    sessionFileScope: null,
    sessionFileTabId: null,
    sessionFileTargetKind: 'new',
    sessionDirty: false,
    sessionUserDirty: false,
    unscopedUserDirty: false,
    sessionRevision: 0,
    sourceDocuments: [],
    projectDetails: [],
    documentGeneration: 0,
    documentOperation: null,
    prismImportOperation: null,
    draggingTabId: null,
    dragStartIndex: null,
    dragOverTabId: null,
    dragInsertBefore: true
  };
  namespace.workspaceState = workspaceState;
  const linkedDatasetStore = Shared.linkedDatasets?.createStore?.(workspaceState, { admitProjectedSummarySource: true }) || null;
  namespace.linkedDatasetStore = linkedDatasetStore;
  const linkedHistoryScopes = new Map();
  const linkedHistoryAnchors = new Map();
  // Canonical owner projection and retained table admission have distinct
  // lifetimes. A source transaction invalidates only the exact old table.
  const pendingLinkedSummaryTables = new WeakMap();
  const pendingLinkedOwnerAssignments = new WeakMap();

  if (typeof workspaceState.sessionUserDirty !== 'boolean') {
    workspaceState.sessionUserDirty = !!workspaceState.sessionDirty;
  }
  if (!Object.prototype.hasOwnProperty.call(workspaceState, 'documentOperation')) {
    workspaceState.documentOperation = null;
  }
  if (!Object.prototype.hasOwnProperty.call(workspaceState, 'prismImportOperation')) {
    workspaceState.prismImportOperation = null;
  }
  if (!Array.isArray(workspaceState.sourceDocuments)) {
    workspaceState.sourceDocuments = [];
  }
  const MAX_WARM_RENDER_CACHES_TOTAL = 64;
  const MAX_WARM_RENDER_CACHES_PER_TYPE = 2;
  const INPUT_TYPES_WITH_CHANGE = new Set([
    'checkbox', 'radio', 'range', 'color', 'date', 'datetime-local', 'file', 'month', 'time', 'week'
  ]);
  let renderCacheCaptureSequence = 0;
  let renderCachePruneSuspendDepth = 0;
  let canonicalUserMutationCaptureTail = Promise.resolve();
  let pendingCanonicalUserMutationTabs = new Map();
  let canonicalUserMutationCaptureScheduled = false;

  function setRenderCachePruneSuspended(suspended) {
    if (suspended) {
      renderCachePruneSuspendDepth += 1;
    } else if (renderCachePruneSuspendDepth > 0) {
      renderCachePruneSuspendDepth -= 1;
    }
    return renderCachePruneSuspendDepth > 0;
  }

  function isRenderCachePruneSuspended() {
    return renderCachePruneSuspendDepth > 0;
  }
  console.debug('Debug: session workspaceState initialized', { tabCount: workspaceState.tabs.length });

  const LIVE_CAPTURE_SKIP_REASONS = new Set([
    'archive-save',
    'document-snapshot',
    'recovery-interval',
    'beforeunload',
    'autosave',
    'autosave-interval',
    'autosave-enabled'
  ]);

  function normalizeReason(value) {
    return String(value || '').trim();
  }

  function resolveSnapshotIntent(options = {}) {
    const raw = options?.snapshotIntent;
    if (!raw || typeof raw !== 'object') {
      const snapshotKind = String(options?.snapshotKind || '').trim();
      const directIntent = {};
      [
        'captureLivePayload',
        'allowSkipLivePayloadCapture',
        'skipLivePayloadCapture',
        'lifecycleSnapshot',
        'reasonSkippable',
        'saveLike',
        'snapshotCapture'
      ].forEach(key => {
        if (Object.prototype.hasOwnProperty.call(options, key)) {
          directIntent[key] = options[key];
        }
      });
      if (snapshotKind) {
        const resolver = Main?.sessionActions?.resolvePersistSnapshotIntent;
        if (typeof resolver === 'function') {
          try {
            const resolved = resolver({ snapshotKind });
            if (resolved && typeof resolved === 'object') {
              return { ...resolved, ...directIntent };
            }
          } catch (err) {
            console.debug('Debug: session snapshot intent resolver failed', {
              snapshotKind,
              message: err?.message || String(err)
            });
          }
        }
      }
      return directIntent;
    }
    return raw;
  }

  function isLiveCaptureSkippableReason(reason) {
    const normalized = normalizeReason(reason);
    if (!normalized) {
      return false;
    }
    return LIVE_CAPTURE_SKIP_REASONS.has(normalized)
      || normalized.startsWith('resizer-')
      || normalized.includes('warmup')
      || normalized === 'activate-switch'
      || normalized === 'duplicate-before-create'
      || normalized === 'duplicate-context-reuse'
      || normalized === 'cached-workspace-bind'
      || normalized.endsWith('-dom-rebind')
      || normalized.endsWith('-bind-owned-runtime')
      || normalized.endsWith('-private-snapshot');
  }

  function isLayoutOnlyTabDirty(tabLike) {
    const tab = resolveTab(tabLike);
    return !!(tab
      && !tab.isWelcome
      && tab.userModified === true
      && tab.layoutDirty === true
      && tab.payloadDirty !== true
      && tab.payload);
  }

  function isSaveLikeLiveCaptureReason(reason, options = {}) {
    const snapshotIntent = resolveSnapshotIntent(options);
    if (snapshotIntent.captureLivePayload === true || snapshotIntent.saveLike === true) {
      return true;
    }
    if (snapshotIntent.captureLivePayload === false || snapshotIntent.saveLike === false) {
      return false;
    }
    const normalized = normalizeReason(reason).toLowerCase();
    if (options.manualSave === true || options.forceLivePayloadCapture === true) {
      return true;
    }
    if (!normalized || normalized.includes('autosave')) {
      return false;
    }
    return normalized === 'archive-save'
      || normalized === 'document-snapshot'
      || normalized === 'unsaved-save'
      || normalized.includes('save')
      || normalized.includes('snapshot');
  }

  function assertNoStaleRuntimeWorkspaceIds(label, targetTabId, value) {
    const expected = String(targetTabId || '').trim();
    if (!expected || !value || typeof collectRuntimeWorkspaceIds !== 'function') {
      return [];
    }
    const staleIds = Array.from(collectRuntimeWorkspaceIds(value)).filter(id => id && id !== expected);
    if (staleIds.length) {
      console.warn('Debug: session stale runtime workspace ids after rehome', {
        label,
        targetTabId: expected,
        staleIds
      });
    } else {
      console.debug('Debug: session runtime workspace ids rehome verified', {
        label,
        targetTabId: expected
      });
    }
    return staleIds;
  }

  function isLifecycleDirtyReason(reason, details = {}) {
    if (details?.origin === 'user') {
      return false;
    }
    if (details?.origin === 'lifecycle') {
      return true;
    }
    return false;
  }

  function hasUserModifiedTabs() {
    return Array.isArray(workspaceState.tabs)
      && workspaceState.tabs.some(tab => tab && !tab.isWelcome && isTabUserModified(tab));
  }

  function isTabUserModified(tabLike) {
    const tab = resolveTab(tabLike);
    const dataset = tab?.datasetId && linkedDatasetStore?.get(tab.datasetId);
    return !!tab && (tab.userModified === true || !!dataset && tab.savedDatasetRevision !== dataset.revision);
  }

  function captureTabSaveCoverage(tab) {
    return { tab, userRevision: Number(tab.userRevision) || 0,
      datasetId: tab.datasetId || null,
      datasetRevision: tab.datasetId ? linkedDatasetStore.get(tab.datasetId).revision : null };
  }

  function captureLinkedDatasetReadView(tabs) {
    return new Map(tabs.filter(tab => tab.datasetId).map(tab =>
      [tab.datasetId, linkedDatasetStore.get(tab.datasetId)]));
  }

  function resolveTab(tabLike) {
    if (!tabLike) {
      return null;
    }
    if (typeof tabLike === 'object' && tabLike.id) {
      return tabLike;
    }
    const tabId = String(tabLike || '').trim();
    if (!tabId || !Array.isArray(workspaceState.tabs)) {
      return null;
    }
    return workspaceState.tabs.find(tab => tab && tab.id === tabId) || null;
  }

  function cleanupDisposedTabBookkeeping(tab, meta = {}) {
    const tabId = tab?.id || null;
    if (!tabId) {
      return false;
    }
    if (workspaceState.loadedWorkspaces && typeof workspaceState.loadedWorkspaces === 'object') {
      if (workspaceState.loadedWorkspaces[tabId]) {
        delete workspaceState.loadedWorkspaces[tabId];
      }
      Object.keys(workspaceState.loadedWorkspaces).forEach(key => {
        const entry = workspaceState.loadedWorkspaces[key];
        if (entry && entry.tabId === tabId) {
          delete workspaceState.loadedWorkspaces[key];
        }
      });
    }
    if (workspaceState.pendingDuplicateSource === tabId) {
      workspaceState.pendingDuplicateSource = null;
    }
    if (window.Shared?.undoManager?.clearTab) {
      try {
        window.Shared.undoManager.clearTab(tabId, {
          reason: meta.reason || 'dispose-tab'
        });
      } catch (err) {
        console.error('disposeWorkspaceTabResources undo cleanup error', { tabId, err });
      }
    }
    return true;
  }

  function disposeWorkspaceTabResources(tabLike, meta = {}) {
    const tab = resolveTab(tabLike) || (tabLike && typeof tabLike === 'object' ? tabLike : null);
    if (!tab || !tab.id) {
      console.debug('Debug: disposeWorkspaceTabResources skipped', {
        reason: meta.reason || 'dispose-tab',
        hasTab: !!tab
      });
      return false;
    }
    const reason = meta.reason || 'dispose-tab';
    const type = String(meta.type || tab.type || '').trim();
    retireDerivedPublicationOwner(tab);
    Shared.componentLifecycle?.statsCalculation?.pause(tab);
    window.Main?.workspacePreparation?.disposeTab(tab);
    let disposed = false;
    try {
      if (window.Shared?.workspaceTabs?.disposeTab) {
        disposed = !!window.Shared.workspaceTabs.disposeTab(tab, {
          ...meta,
          type,
          reason
        }) || disposed;
      }
    } catch (err) {
      console.error('disposeWorkspaceTabResources workspace dispose error', {
        tabId: tab.id,
        type,
        reason,
        err
      });
    }
    cleanupDisposedTabBookkeeping(tab, { ...meta, reason });
    console.debug('Debug: workspace tab resources disposed', {
      tabId: tab.id,
      type: type || null,
      reason,
      disposed
    });
    return disposed;
  }

  function disposeWorkspaceTabs(tabList, meta = {}) {
    const tabs = Array.isArray(tabList) ? tabList.slice() : [];
    let count = 0;
    tabs.forEach(tab => {
      if (!tab || typeof tab !== 'object') {
        return;
      }
      if (disposeWorkspaceTabResources(tab, {
        ...meta,
        type: meta.type || tab.type || null,
        reason: meta.reason || 'dispose-tabs'
      })) {
        count += 1;
      }
    });
    console.debug('Debug: workspace tabs resources disposed', {
      count,
      total: tabs.length,
      reason: meta.reason || 'dispose-tabs'
    });
    return count;
  }

  // Document/save/render revisions and scientific publication epochs are
  // different authorities. Scientific epochs belong to a live owner lifetime
  // and advance at admitted payload endpoints, never at history notification.
  // A legacy runtime-first edit must settle its existing canonical capture
  // before a scoped calculation may publish. Unclassified edits without an
  // available capture conservatively retire both scientific scopes.
  const calculationAuthorities = new WeakMap();
  // Only a visibility edit can advance save coverage without retiring component work.
  const visibilityOnlyRevisions = new WeakMap();
  const acceptedDerivedPublication = Symbol('accepted-derived-publication');
  const completedOwnerCapture = Symbol('completed-owner-capture');

  function calculationAuthority(tab) {
    let authority = calculationAuthorities.get(tab);
    if (!authority) {
      authority = { lifetime: 0, retired: false, fit: 0, report: 0, pending: false };
      calculationAuthorities.set(tab, authority);
    }
    return authority;
  }

  function advanceCalculationAuthority(tab, impact) {
    const authority = calculationAuthority(tab);
    if (impact === 'scientific') authority.fit += 1;
    if (impact === 'scientific' || impact === 'report') authority.report += 1;
  }

  // Parking an owner in history preserves its admitted data and caches, not
  // its authority to deliver work. Keep admission closed throughout retirement
  // (including synchronous cancellation callbacks), and open a new lifetime
  // only when the exact owner is explicitly admitted again.
  function retireDerivedPublicationOwner(tab) {
    if (!tab || typeof tab !== 'object' || tab.isWelcome) return false;
    const authority = calculationAuthority(tab);
    if (authority.retired) return false;
    authority.lifetime += 1;
    authority.retired = true;
    return true;
  }

  function restoreDerivedPublicationOwner(tab) {
    if (!workspaceState.tabs.includes(tab)) return false;
    const authority = calculationAuthorities.get(tab);
    if (!authority?.retired) return false;
    authority.retired = false;
    return true;
  }

  function admitPayloadMutation(assignment) {
    const {tab, payload, meta, changed} = assignment;
    if (!['line','scatter'].includes(tab.type) || meta[acceptedDerivedPublication]) return;
    const authority = calculationAuthority(tab);
    if (changed) {
      const impact = Shared.regressionTools?.classifyXYOwnerMutation?.(tab.type, tab.payload, payload)
        || 'scientific';
      advanceCalculationAuthority(tab, impact);
    }
    if (meta[completedOwnerCapture]) authority.pending = false;
  }

  function publicationRevision(tab, scope) {
    const authority = calculationAuthority(tab);
    if (authority.retired) return null;
    if (scope === 'all') return getComponentWorkRevision(tab);
    if (!['scatter', 'line'].includes(tab.type)) return null;
    if (authority.pending) return null;
    if (scope === 'xy-fit') return authority.fit;
    if (scope === 'xy-prediction') return authority.report;
    return null;
  }

  function getComponentWorkRevision(tab) {
    const revision = Number(tab?.userRevision) || 0;
    const visibility = visibilityOnlyRevisions.get(tab);
    return visibility?.saveRevision === revision ? visibility.workRevision : revision;
  }

  function advanceDocumentRevision(tab) {
    visibilityOnlyRevisions.delete(tab);
    tab.userRevision = (Number(tab.userRevision) || 0) + 1;
  }

  function markTabUserModified(tabLike, reason, meta = {}) {
    const tab = resolveTab(tabLike);
    if (!tab || tab.isWelcome) {
      return false;
    }
    const affectsPayload = meta.affectsPayload !== false;
    advanceDocumentRevision(tab);
    if (affectsPayload && ['line','scatter'].includes(tab.type)) {
      const authority = calculationAuthority(tab);
      if (workspaceState.activeTabId === tab.id && meta.captureCanonical !== false
        && typeof Main.components?.registry?.[tab.type]?.getPayload === 'function') {
        authority.pending = true;
      } else {
        advanceCalculationAuthority(tab, 'scientific');
        authority.pending = false;
      }
    }
    tab.userModified = true;
    tab.lastUserModifiedReason = normalizeReason(reason) || 'user-modified';
    tab.lastUserModifiedAt = Date.now();
    if (affectsPayload) {
      tab.payloadDirty = true;
      tab.payloadDirtyReason = tab.lastUserModifiedReason;
      tab.layoutDirty = false;
      tab.layoutDirtyReason = '';
    } else {
      tab.layoutDirty = true;
      tab.layoutDirtyReason = tab.lastUserModifiedReason;
    }
    // Root-cause fix: any user mutation makes previously captured render caches stale.
    // Invalidate both runtime and archive caches immediately so tab switching can never
    // replay pre-change visuals over post-change controls/data/layout.
    clearTabRenderCache(tab, { reason: meta.reason || tab.lastUserModifiedReason || 'user-modified' });
    clearTabArchiveRenderCache(tab, { reason: meta.reason || tab.lastUserModifiedReason || 'user-modified' });
    if (meta.markSessionDirty !== false) {
      markSessionDirty(tab.lastUserModifiedReason, {
        tabId: tab.id,
        type: tab.type || null,
        origin: meta.origin || 'user',
        affectsPayload,
        userRevisionAdvanced: true
      });
    }
    // Payload-affecting mutations need a canonical capture after their handlers
    // finish. Tracked controls checkpoint at window bubble; the queued capture
    // is the fallback when propagation prevents that checkpoint. Layout-only
    // mutations already persist through the layout path.
    const shouldCaptureCanonical = meta.captureCanonical === true
      || (meta.captureCanonical !== false && affectsPayload);
    if (shouldCaptureCanonical && meta.origin !== 'lifecycle') {
      queueCanonicalUserMutationCapture(tab, tab.lastUserModifiedReason);
    }
    console.debug('Debug: tab user modification marked', {
      tabId: tab.id,
      type: tab.type || null,
      reason: tab.lastUserModifiedReason,
      affectsPayload,
      payloadDirty: !!tab.payloadDirty
    });
    return true;
  }

  // Convenience wrapper: components don't need to look up the active tab themselves.
  // Call from any onChange / click handler that mutates component state without
  // routing through updateTabPayload. The drift detector catches anything still
  // missing this call, but wiring it directly lets the persist machinery flush
  // promptly instead of relying on a later persist-active to notice the drift.
  function markActiveTabUserModified(reason, meta = {}) {
    const active = getActiveTab();
    if (!active || active.isWelcome) {
      return false;
    }
    return markTabUserModified(active, reason, Object.assign({ origin: 'user' }, meta || {}));
  }

  function markTabPayloadFlushed(tab, reason) {
    if (!tab) {
      return false;
    }
    const wasDirty = !!tab.payloadDirty;
    tab.payloadDirty = false;
    tab.payloadDirtyReason = '';
    tab.layoutDirty = false;
    tab.layoutDirtyReason = '';
    tab.lastPayloadFlushedReason = normalizeReason(reason) || 'payload-flushed';
    tab.lastPayloadFlushedAt = Date.now();
    if (wasDirty) {
      console.debug('Debug: tab payload dirty flag cleared', {
        tabId: tab.id,
        type: tab.type || null,
        reason: tab.lastPayloadFlushedReason
      });
    }
    return wasDirty;
  }

  function markAllTabsClean(reason) {
    if (!Array.isArray(workspaceState.tabs)) {
      return;
    }
    workspaceState.tabs.forEach(tab => {
      if (!tab || tab.isWelcome) {
        return;
      }
      tab.userModified = false;
      tab.savedUserRevision = Number(tab.userRevision) || 0;
      tab.savedDatasetRevision = tab.datasetId ? linkedDatasetStore.get(tab.datasetId).revision : null;
      tab.payloadDirty = false;
      tab.payloadDirtyReason = '';
      tab.layoutDirty = false;
      tab.layoutDirtyReason = '';
      tab.lastCleanReason = normalizeReason(reason) || 'clean';
      tab.lastCleanAt = Date.now();
    });
  }

  function markSessionDirty(reason, details) {
    const wasDirty = workspaceState.sessionDirty;
    const userDirty = !isLifecycleDirtyReason(reason, details || {});
    if (userDirty) {
      if (details?.scope === 'workspace') workspaceState.unscopedUserDirty = true;
      const tabId = String(details?.tabId || '').trim();
      const tab = tabId ? resolveTab(tabId) : null;
      if (tab && !tab.isWelcome) {
        if (details?.userRevisionAdvanced !== true) {
          advanceDocumentRevision(tab);
        }
        tab.userModified = true;
        tab.lastUserModifiedReason = normalizeReason(reason) || 'user-modified';
        tab.lastUserModifiedAt = Date.now();
      } else {
        workspaceState.unscopedUserDirty = true;
      }
    }
    workspaceState.sessionDirty = true;
    workspaceState.sessionUserDirty = !!workspaceState.sessionUserDirty || userDirty || hasUserModifiedTabs();
    workspaceState.sessionRevision = (Number(workspaceState.sessionRevision) || 0) + 1;
    notifySessionDocumentState('dirty', {
      dirty: workspaceState.sessionDirty,
      userDirty: workspaceState.sessionUserDirty,
      wasDirty,
      revision: workspaceState.sessionRevision,
      reason: reason || 'unspecified',
      details: details || null
    });
    console.debug('Debug: session dirty flag updated', {
      reason: reason || 'unspecified',
      wasDirty,
      userDirty: workspaceState.sessionUserDirty,
      details: details || null
    });
  }

  function adoptRecoveredRevision(revision) {
    const recovered = Number(revision);
    if (!Number.isSafeInteger(recovered) || recovered < 0 || recovered >= Number.MAX_SAFE_INTEGER) return;
    workspaceState.sessionRevision = Math.max(Number(workspaceState.sessionRevision) || 0, recovered);
  }

  function clearSessionDirty(reason, expectedRevision) {
    const currentRevision = Number(workspaceState.sessionRevision) || 0;
    const hasExpectedRevision = expectedRevision !== undefined && expectedRevision !== null;
    if (hasExpectedRevision && currentRevision !== Number(expectedRevision)) {
      console.debug('Debug: session dirty clear skipped for stale save', {
        reason: reason || 'session-clean',
        expectedRevision: Number(expectedRevision),
        currentRevision
      });
      return false;
    }
    const wasDirty = workspaceState.sessionDirty;
    workspaceState.sessionDirty = false;
    workspaceState.sessionUserDirty = false;
    workspaceState.unscopedUserDirty = false;
    markAllTabsClean(reason || 'session-clean');
    notifySessionDocumentState('clean', {
      dirty: workspaceState.sessionDirty,
      userDirty: workspaceState.sessionUserDirty,
      wasDirty,
      revision: workspaceState.sessionRevision,
      reason: reason || 'unspecified'
    });
    console.debug('Debug: session dirty flag cleared', {
      reason: reason || 'unspecified',
      wasDirty
    });
    return true;
  }

  function markTabCoverageSaved(coverage, expectedSessionRevision, reason = 'tab-save-success') {
    const currentRevision = Number(workspaceState.sessionRevision) || 0;
    const sessionRevisionMatches = currentRevision === Number(expectedSessionRevision);
    const savedTabIds = [];
    (Array.isArray(coverage) ? coverage : []).forEach(entry => {
      const tab = entry?.tab;
      if (!tab || !Array.isArray(workspaceState.tabs) || !workspaceState.tabs.includes(tab)
        || Number(tab.userRevision || 0) !== Number(entry.userRevision || 0)
        || (tab.datasetId || null) !== (entry.datasetId || null)
        || (tab.datasetId && linkedDatasetStore.get(tab.datasetId).revision !== entry.datasetRevision)) return;
      tab.userModified = false;
      tab.payloadDirty = false;
      tab.payloadDirtyReason = '';
      tab.layoutDirty = false;
      tab.layoutDirtyReason = '';
      tab.savedUserRevision = Number(entry.userRevision) || 0;
      tab.savedDatasetRevision = entry.datasetRevision ?? null;
      tab.lastCleanReason = normalizeReason(reason) || 'tab-save-success';
      tab.lastCleanAt = Date.now();
      savedTabIds.push(tab.id);
    });
    const hasRemainingUserEdits = workspaceState.unscopedUserDirty === true || hasUserModifiedTabs();
    const wasDirty = workspaceState.sessionDirty;
    workspaceState.sessionUserDirty = hasRemainingUserEdits;
    if (hasRemainingUserEdits) {
      workspaceState.sessionDirty = true;
    } else if (sessionRevisionMatches) {
      workspaceState.sessionDirty = false;
    }
    notifySessionDocumentState('saved-coverage', {
      dirty: workspaceState.sessionDirty,
      userDirty: workspaceState.sessionUserDirty,
      wasDirty,
      revision: currentRevision,
      savedRevision: Number(expectedSessionRevision),
      savedTabIds,
      reason
    });
    return {
      status: sessionRevisionMatches ? 'saved' : (savedTabIds.length ? 'partial' : 'stale'),
      savedTabIds,
      remainingUserEdits: hasRemainingUserEdits,
      sessionRevisionMatches
    };
  }

  function notifySessionDocumentState(type, detail = {}) {
    try {
      const eventDetail = {
        type,
        fileName: workspaceState.sessionFileName || '',
        filePath: workspaceState.sessionFilePath || '',
        fileScope: workspaceState.sessionFileScope || null,
        revision: Number(workspaceState.sessionRevision) || 0,
        ...detail
      };
      window.dispatchEvent(new CustomEvent('graphitix:document-state-change', { detail: eventDetail }));
    } catch (err) {
      console.debug('Debug: session document state event skipped', { type, message: err?.message || String(err) });
    }
  }

  const nativeStructuredClone = typeof window.structuredClone === 'function'
    ? window.structuredClone.bind(window)
    : (typeof structuredClone === 'function' ? structuredClone : null);

  function fastClonePayload(value, meta = {}) {
    if (value === null || typeof value !== 'object') {
      if (meta) {
        meta.method = 'identity';
      }
      return value;
    }
    const targetType = Array.isArray(value)
      ? 'array'
      : (value?.constructor && value.constructor.name) || typeof value;
    if (nativeStructuredClone) {
      try {
        const structuredResult = nativeStructuredClone(value);
        if (meta) {
          meta.method = 'structuredClone';
          meta.type = targetType;
        }
        console.debug('Debug: fastClonePayload using structuredClone', { type: targetType });
        return structuredResult;
      } catch (err) {
        console.debug('Debug: fastClonePayload structuredClone fallback', { type: targetType, err });
      }
    }
    const state = { circular: false };
    const clone = cloneValue(value, new WeakMap(), state);
    if (meta) {
      meta.method = 'fallback';
      meta.type = targetType;
      meta.circular = state.circular;
    }
    console.debug('Debug: fastClonePayload using fallback clone', {
      type: targetType,
      circularDetected: state.circular
    });
    return clone;
  }

  function cloneValue(value, seen, state) {
    if (value === null || typeof value !== 'object') {
      return value;
    }
    if (seen.has(value)) {
      state.circular = true;
      console.debug('Debug: fastClonePayload circular reference detected');
      return null;
    }
    if (value instanceof Date) {
      return new Date(value.getTime());
    }
    if (value instanceof RegExp) {
      return new RegExp(value.source, value.flags);
    }
    if (value instanceof ArrayBuffer) {
      return value.slice(0);
    }
    if (ArrayBuffer.isView(value)) {
      if (typeof DataView !== 'undefined' && value instanceof DataView) {
        const buffer = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
        return new DataView(buffer);
      }
      const Ctor = value.constructor;
      try {
        return new Ctor(value);
      } catch (err) {
        console.debug('Debug: fastClonePayload typed array clone fallback', {
          type: value.constructor?.name || 'typed-array',
          err
        });
        const buffer = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
        return new Ctor(buffer);
      }
    }
    if (Array.isArray(value)) {
      const result = new Array(value.length);
      seen.set(value, result);
      for (let i = 0; i < value.length; i++) {
        result[i] = cloneValue(value[i], seen, state);
      }
      seen.delete(value);
      return result;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      console.debug('Debug: fastClonePayload unsupported prototype clone passthrough', {
        type: value.constructor?.name || 'object'
      });
      return value;
    }
    const clone = {};
    seen.set(value, clone);
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      clone[key] = cloneValue(value[key], seen, state);
    }
    seen.delete(value);
    return clone;
  }

  function clonePayload(payload) {
    if (!payload) return null;
    try {
      const meta = {};
      const cloned = fastClonePayload(payload, meta);
      console.debug('Debug: clonePayload completed', meta);
      return cloned;
    } catch (err) {
      console.error('clonePayload error', err);
      return null;
    }
  }

  function mixHash(hash, value) {
    return Math.imul(hash ^ value, 16777619) >>> 0;
  }

  function hashString(hash, str = '') {
    let next = hash;
    for (let i = 0; i < str.length; i++) {
      next = mixHash(next, str.charCodeAt(i));
    }
    return mixHash(next, 0x9e);
  }

  const hashNumberFloat = new Float64Array(1);
  const hashNumberBytes = new Uint8Array(hashNumberFloat.buffer);

  function hashNumber(hash, value) {
    if (!Number.isFinite(value)) {
      if (Number.isNaN(value)) {
        return mixHash(hash, 0x4f);
      }
      return mixHash(hash, value > 0 ? 0x4a : 0x4b);
    }
    if (Number.isInteger(value) && value <= 0x7fffffff && value >= -0x80000000) {
      return mixHash(hash, value | 0);
    }
    hashNumberFloat[0] = value;
    let next = hash;
    for (let i = 0; i < hashNumberBytes.length; i++) {
      next = mixHash(next, hashNumberBytes[i]);
    }
    return next;
  }

  function hashTypedArray(hash, view) {
    const buffer = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    let next = mixHash(hash, 0x27);
    for (let i = 0; i < buffer.length; i++) {
      next = mixHash(next, buffer[i]);
    }
    next = mixHash(next, buffer.length & 0xff);
    return mixHash(next, (view.BYTES_PER_ELEMENT || 1) & 0xff);
  }

  function hashPayloadValue(value, hash, seen) {
    if (value === null) {
      return mixHash(hash, 0x11);
    }
    const type = typeof value;
    if (type === 'undefined') {
      return mixHash(hash, 0x12);
    }
    if (type === 'boolean') {
      return mixHash(hash, value ? 0x13 : 0x14);
    }
    if (type === 'number') {
      return hashNumber(mixHash(hash, 0x15), value);
    }
    if (type === 'string') {
      return hashString(mixHash(hash, 0x16), value);
    }
    if (type === 'bigint') {
      return hashString(mixHash(hash, 0x17), value.toString());
    }
    if (type === 'symbol') {
      return hashString(mixHash(hash, 0x18), value.description || value.toString());
    }
    if (type === 'function') {
      return hashString(mixHash(hash, 0x19), value.name || 'anonymous');
    }
    if (seen.has(value)) {
      return mixHash(hash, 0x1a);
    }
    seen.set(value, true);
    let next = hash;
    if (Array.isArray(value)) {
      next = mixHash(next, 0x21);
      for (let i = 0; i < value.length; i++) {
        const item = value[i];
        if (item === null) {
          next = mixHash(next, 0x35);
          continue;
        }
        const itemType = typeof item;
        if (itemType === 'number') {
          next = hashNumber(mixHash(next, 0x31), item);
        } else if (itemType === 'string') {
          next = hashString(mixHash(next, 0x32), item);
        } else if (itemType === 'boolean') {
          next = mixHash(next, item ? 0x33 : 0x34);
        } else if (itemType === 'undefined') {
          next = mixHash(next, 0x36);
        } else {
          next = hashPayloadValue(item, next, seen);
        }
      }
      next = mixHash(next, value.length & 0xff);
    } else if (value instanceof Date) {
      next = hashNumber(mixHash(next, 0x22), value.getTime());
    } else if (value instanceof RegExp) {
      next = hashString(mixHash(next, 0x23), `${value.source}/${value.flags}`);
    } else if (value instanceof ArrayBuffer) {
      next = hashTypedArray(mixHash(next, 0x24), new Uint8Array(value));
    } else if (ArrayBuffer.isView(value)) {
      next = hashTypedArray(mixHash(next, 0x25), value);
    } else {
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        next = hashString(mixHash(next, 0x26), proto.constructor?.name || 'custom');
      } else {
        next = mixHash(next, 0x28);
      }
      const keys = Object.keys(value).sort();
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        next = hashString(next, key);
        next = hashPayloadValue(value[key], next, seen);
      }
      next = mixHash(next, keys.length & 0xff);
    }
    seen.delete(value);
    return next;
  }

  function serializePayloadSignature(value) {
    return serializePayloadSignatureWithPolicy(value, 'current');
  }

  function serializePayloadSignatureWithPolicy(value, policy) {
    if (value === undefined || value === null) {
      return null;
    }
    const collectionSignatureCache = new WeakMap();
    const compactPayloadSignatures = (input, seen = new WeakMap()) => {
      // Statistics context signatures and physical axis ID vectors can be
      // much larger than the compacted table itself. Keep the actual payload
      // intact and use the same length-framed, full-content checksum for
      // these scalar/vector leaves in the cache identity only.
      if (policy === 'current' && typeof input === 'string' && input.length > 4096) {
        const signature = Shared.hot?.computeExactMatrixContentSignature?.([[input]]);
        if (signature) return { __graphitixPayloadLeafSignature: 'string', signature };
      }
      if (input === null || typeof input !== 'object') {
        return input;
      }
      // HOT revision stamps and legacy component-sampled fingerprints are not
      // exact content identities. They may survive cloning/reopening, or become
      // stale after a direct matrix mutation. Never trust their text, even when
      // it happens to resemble an exact digest. A 2-D matrix is compacted only
      // after recomputing its full-content checksum.
      // Representation depends only on the persisted matrix shape, not on
      // whether a grid has assigned a runtime revision stamp. The legacy
      // policy is used exclusively to verify existing archive provenance.
      if (Array.isArray(input) && Array.isArray(input[0])
        && (input.length > 500 || (policy === 'legacy-matrix-stamps' && typeof input.__graphitixMatrixSignature === 'string'))) {
        if (collectionSignatureCache.has(input)) {
          return collectionSignatureCache.get(input);
        }
        const signature = Shared.hot?.computeExactMatrixContentSignature?.(input);
        if (typeof signature === 'string' && signature) {
          const compact = { __graphitixMatrixSignature: signature, rows: input.length };
          collectionSignatureCache.set(input, compact);
          return compact;
        }
        // If the shared identity service is absent, the original matrix must
        // remain in the JSON signature. Inexact signatures are not acceptable.
      }
      if (policy === 'current' && Array.isArray(input) && input.length > 500
        && input.every(item => item == null || ['string', 'number', 'boolean'].includes(typeof item))) {
        if (collectionSignatureCache.has(input)) return collectionSignatureCache.get(input);
        const signature = Shared.hot?.computeExactMatrixContentSignature?.([input]);
        if (signature) {
          const compact = { __graphitixPayloadLeafSignature: 'vector', signature };
          collectionSignatureCache.set(input, compact);
          return compact;
        }
      }
      if (seen.has(input)) {
        return seen.get(input);
      }
      if (Array.isArray(input)) {
        const cloned = new Array(input.length);
        seen.set(input, cloned);
        for (let i = 0; i < input.length; i += 1) {
          cloned[i] = compactPayloadSignatures(input[i], seen);
        }
        return cloned;
      }
      const proto = Object.getPrototypeOf(input);
      if (proto !== Object.prototype && proto !== null) {
        return input;
      }
      const cloned = {};
      // A literal payload object must not impersonate a generated leaf
      // placeholder. Escape the reserved marker even in nested objects.
      const compact = policy === 'current' && Object.hasOwn(input, '__graphitixPayloadLeafSignature')
        ? { __graphitixPayloadLeafSignature: 'literal-object', value: cloned } : cloned;
      seen.set(input, compact);
      Object.keys(input).forEach(key => {
        cloned[key] = compactPayloadSignatures(input[key], seen);
      });
      return compact;
    };
    const isBinary = value instanceof ArrayBuffer || ArrayBuffer.isView(value);
    if (!isBinary) {
      try {
        const compacted = compactPayloadSignatures(value);
        const serialized = JSON.stringify(compacted);
        console.debug('Debug: serializePayloadSignature computed', {
          method: compacted === value ? 'json' : 'json-matrix-signature',
          length: serialized?.length || 0
        });
        return serialized;
      } catch (err) {
        console.debug('Debug: serializePayloadSignature json fallback engaged', { err });
      }
    }
    try {
      const hash = hashPayloadValue(value, 2166136261, new WeakMap()) >>> 0;
      const signature = `h1:${hash.toString(16).padStart(8, '0')}`;
      console.debug('Debug: serializePayloadSignature computed', {
        method: isBinary ? 'hash-binary' : 'hash-fallback',
        signature
      });
      return signature;
    } catch (err) {
      console.error('serializePayloadSignature error', err);
      return `error:${Date.now()}`;
    }
  }

  // Legacy stamps remain archive metadata for reopen compatibility. They are
  // never authoritative input identities for payload/cache invalidation.
  function capturePayloadMatrixSignatures(value){
    const signatures = [];
    const seen = new WeakSet();
    const visit = (node, path) => {
      if(!node || typeof node !== 'object'){
        return;
      }
      if(Array.isArray(node)){
        const signature = String(node.__graphitixMatrixSignature || '').trim();
        if(signature){
          signatures.push({ path: path.slice(), signature });
          return;
        }
        if(seen.has(node)){ return; }
        seen.add(node);
        node.forEach((child, index) => visit(child, path.concat(index)));
        return;
      }
      if(seen.has(node)){ return; }
      seen.add(node);
      Object.keys(node).forEach(key => visit(node[key], path.concat(key)));
    };
    visit(value, []);
    return signatures;
  }

  function restorePayloadMatrixSignatures(value, signatures){
    if(!value || typeof value !== 'object' || !Array.isArray(signatures)){
      return value;
    }
    signatures.forEach(entry => {
      if(!Array.isArray(entry?.path) || !entry.path.length){
        return;
      }
      let matrix = value;
      for(const part of entry.path){
        matrix = matrix?.[part];
        if(matrix == null){ return; }
      }
      const signature = String(entry.signature || '').trim();
      if(!Array.isArray(matrix) || !signature){
        return;
      }
      try{
        Object.defineProperty(matrix, '__graphitixMatrixSignature', {
          value: signature,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }catch(_err){}
    });
    return value;
  }

  function notifyPreviewIndicator(tab) {
    const previews = Main.previews;
    if (previews && typeof previews.syncTabPreviewIndicator === 'function') {
      previews.syncTabPreviewIndicator(tab);
    }
  }

  const RENDER_CACHE_ARCHIVE_VERSION = 1;
  const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

  function isPlainSerializableObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function isDocumentFragmentLike(value) {
    return !!value && typeof value === 'object' && Number(value.nodeType) === 11;
  }

  function isFragmentPayloadLike(value) {
    return !!value
      && typeof value === 'object'
      && Object.prototype.hasOwnProperty.call(value, 'fragment')
      && isDocumentFragmentLike(value.fragment);
  }

  function syncFormStateIntoClone(sourceNode, cloneNode) {
    if (!sourceNode || !cloneNode || Number(sourceNode.nodeType) !== 1 || Number(cloneNode.nodeType) !== 1) {
      return;
    }
    const sourceElements = [sourceNode];
    const cloneElements = [cloneNode];
    if (typeof sourceNode.querySelectorAll === 'function') {
      sourceElements.push(...sourceNode.querySelectorAll('*'));
    }
    if (typeof cloneNode.querySelectorAll === 'function') {
      cloneElements.push(...cloneNode.querySelectorAll('*'));
    }
    const count = Math.min(sourceElements.length, cloneElements.length);
    for (let i = 0; i < count; i += 1) {
      const sourceEl = sourceElements[i];
      const cloneEl = cloneElements[i];
      const tagName = String(sourceEl.tagName || '').toLowerCase();
      if (tagName === 'input') {
        try {
          cloneEl.value = sourceEl.value;
          cloneEl.setAttribute('value', sourceEl.value);
        } catch (err) {
          console.debug('Debug: archive render cache input sync skipped', { message: err?.message || String(err) });
        }
        const inputType = String(sourceEl.getAttribute?.('type') || sourceEl.type || '').toLowerCase();
        if (inputType === 'checkbox' || inputType === 'radio') {
          cloneEl.checked = !!sourceEl.checked;
          if (sourceEl.checked) {
            cloneEl.setAttribute('checked', '');
          } else {
            cloneEl.removeAttribute('checked');
          }
        }
      } else if (tagName === 'textarea') {
        cloneEl.value = sourceEl.value;
        cloneEl.textContent = sourceEl.value;
      } else if (tagName === 'select') {
        const sourceOptions = sourceEl.options || [];
        const cloneOptions = cloneEl.options || [];
        const optionCount = Math.min(sourceOptions.length, cloneOptions.length);
        for (let optionIndex = 0; optionIndex < optionCount; optionIndex += 1) {
          cloneOptions[optionIndex].selected = !!sourceOptions[optionIndex].selected;
          if (sourceOptions[optionIndex].selected) {
            cloneOptions[optionIndex].setAttribute('selected', '');
          } else {
            cloneOptions[optionIndex].removeAttribute('selected');
          }
        }
        cloneEl.selectedIndex = sourceEl.selectedIndex;
      }
    }
  }

  function collectCanvasNodes(root) {
    if (!root || Number(root.nodeType) !== 1) {
      return [];
    }
    const nodes = [];
    if (String(root.tagName || '').toLowerCase() === 'canvas') {
      nodes.push(root);
    }
    if (typeof root.querySelectorAll === 'function') {
      nodes.push(...Array.from(root.querySelectorAll('canvas')));
    }
    return nodes;
  }

  function canvasToRenderCacheDataUrl(canvas) {
    if (!canvas || typeof canvas.toDataURL !== 'function') {
      return '';
    }
    try {
      return canvas.toDataURL('image/png') || '';
    } catch (err) {
      console.debug('Debug: archive render cache canvas bitmap skipped', {
        message: err?.message || String(err)
      });
      return '';
    }
  }

  function copyCanvasBitmapStateIntoClone(sourceNode, cloneNode) {
    const sourceCanvases = collectCanvasNodes(sourceNode);
    if (!sourceCanvases.length) {
      return 0;
    }
    const cloneCanvases = collectCanvasNodes(cloneNode);
    const count = Math.min(sourceCanvases.length, cloneCanvases.length);
    let copied = 0;
    for (let i = 0; i < count; i += 1) {
      const sourceCanvas = sourceCanvases[i];
      const cloneCanvas = cloneCanvases[i];
      const dataUrl = canvasToRenderCacheDataUrl(sourceCanvas);
      if (!dataUrl || !cloneCanvas?.parentNode) {
        continue;
      }
      const doc = cloneCanvas.ownerDocument || global.document || null;
      if (!doc) {
        continue;
      }
      const image = typeof doc.createElementNS === 'function'
        ? doc.createElementNS('http://www.w3.org/1999/xhtml', 'img')
        : doc.createElement('img');
      image.setAttribute('src', dataUrl);
      image.setAttribute('data-graphitix-render-cache-canvas-bitmap', 'true');
      const width = Math.max(1, Number(sourceCanvas.width) || Number(cloneCanvas.getAttribute?.('width')) || 1);
      const height = Math.max(1, Number(sourceCanvas.height) || Number(cloneCanvas.getAttribute?.('height')) || 1);
      image.setAttribute('width', cloneCanvas.getAttribute?.('width') || String(width));
      image.setAttribute('height', cloneCanvas.getAttribute?.('height') || String(height));
      const className = cloneCanvas.getAttribute?.('class');
      if (className) {
        image.setAttribute('class', className);
      }
      const styleText = cloneCanvas.getAttribute?.('style') || '';
      if (styleText) {
        image.setAttribute('style', styleText);
      }
      image.style.display = cloneCanvas.style?.display || 'block';
      image.style.width = cloneCanvas.style?.width || `${width}px`;
      image.style.height = cloneCanvas.style?.height || `${height}px`;
      image.style.background = cloneCanvas.style?.background || 'transparent';
      image.style.pointerEvents = 'none';
      cloneCanvas.parentNode.replaceChild(image, cloneCanvas);
      copied += 1;
    }
    return copied;
  }

  function serializeDomNode(node) {
    if (!node) {
      return null;
    }
    const nodeType = Number(node.nodeType) || 0;
    if (nodeType === 3) {
      return { kind: 'text', text: node.textContent || '' };
    }
    if (nodeType === 8) {
      return { kind: 'comment', text: node.textContent || '' };
    }
    if (nodeType !== 1) {
      return { kind: 'text', text: node.textContent || '' };
    }
    const clone = typeof node.cloneNode === 'function' ? node.cloneNode(true) : null;
    if (!clone) {
      return { kind: 'text', text: node.textContent || '' };
    }
    syncFormStateIntoClone(node, clone);
    const canvasBitmapCount = copyCanvasBitmapStateIntoClone(node, clone);
    if (canvasBitmapCount && typeof clone.setAttribute === 'function') {
      clone.setAttribute('data-graphitix-render-cache-canvas-bitmaps', String(canvasBitmapCount));
    }
    const namespaceUri = String(node.namespaceURI || '').trim() || null;
    let markup = '';
    try {
      if (namespaceUri === SVG_NAMESPACE && typeof XMLSerializer !== 'undefined') {
        markup = new XMLSerializer().serializeToString(clone);
      } else {
        markup = typeof clone.outerHTML === 'string'
          ? clone.outerHTML
          : (typeof XMLSerializer !== 'undefined' ? new XMLSerializer().serializeToString(clone) : '');
      }
    } catch (err) {
      console.error('serializeDomNode markup error', err);
      markup = typeof clone.outerHTML === 'string' ? clone.outerHTML : '';
    }
    return {
      kind: 'element',
      namespaceUri,
      tagName: String(node.tagName || clone.tagName || '').toLowerCase(),
      markup
    };
  }

  function serializeFragmentPayload(value) {
    const fragment = value?.fragment;
    if (!isDocumentFragmentLike(fragment)) {
      return null;
    }
    const childNodes = Array.from(fragment.childNodes || []);
    const capabilities = Shared.renderCacheSchema.collectSceneCapabilities(fragment);
    if(capabilities === null) return null;
    return {
      __graphitixKind: 'fragment-payload',
      version: RENDER_CACHE_ARCHIVE_VERSION,
      count: Number(value?.count) || childNodes.length,
      nodes: childNodes.map(serializeDomNode).filter(Boolean),
      ...(capabilities.length ? {sceneCapabilities:serializeRenderCacheValue(capabilities)} : {})
    };
  }

  function serializeRenderCacheValue(value, seen = new WeakMap()) {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'bigint') {
      return { __graphitixKind: 'bigint', value: value.toString() };
    }
    if (value instanceof Date) {
      return { __graphitixKind: 'date', value: value.toISOString() };
    }
    if (value instanceof RegExp) {
      return { __graphitixKind: 'regexp', source: value.source, flags: value.flags };
    }
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
      return { __graphitixKind: 'array-buffer', values: Array.from(new Uint8Array(value)) };
    }
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(value)) {
      return {
        __graphitixKind: 'typed-array',
        ctor: value.constructor?.name || 'Uint8Array',
        values: Array.from(value)
      };
    }
    if (isFragmentPayloadLike(value)) {
      return serializeFragmentPayload(value);
    }
    if (Array.isArray(value)) {
      return value.map(item => serializeRenderCacheValue(item, seen));
    }
    if (value instanceof Set) {
      return {
        __graphitixKind: 'set',
        values: Array.from(value).map(item => serializeRenderCacheValue(item, seen))
      };
    }
    if (value instanceof Map) {
      return {
        __graphitixKind: 'map',
        entries: Array.from(value.entries()).map(([key, entryValue]) => ([
          serializeRenderCacheValue(key, seen),
          serializeRenderCacheValue(entryValue, seen)
        ]))
      };
    }
    if (typeof value !== 'object') {
      return value;
    }
    if (seen.has(value)) {
      return { __graphitixKind: 'circular-ref' };
    }
    seen.set(value, true);
    if (!isPlainSerializableObject(value)) {
      const cloned = clonePayload(value);
      if (cloned === value) {
        return null;
      }
      return serializeRenderCacheValue(cloned, seen);
    }
    const result = {};
    Object.keys(value).forEach(key => {
      result[key] = serializeRenderCacheValue(value[key], seen);
    });
    seen.delete(value);
    return result;
  }

  function deserializeNodeSpec(spec, doc) {
    if (!spec || typeof spec !== 'object') {
      return null;
    }
    if (spec.kind === 'text') {
      return doc.createTextNode(String(spec.text || ''));
    }
    if (spec.kind === 'comment') {
      return doc.createComment(String(spec.text || ''));
    }
    if (spec.kind !== 'element') {
      return null;
    }
    const markup = String(spec.markup || '').trim();
    if (!markup) {
      return null;
    }
    try {
      if (spec.namespaceUri === SVG_NAMESPACE && typeof DOMParser !== 'undefined') {
        const parser = new DOMParser();
        const isSvgRoot = /^<svg[\s>]/i.test(markup);
        const source = isSvgRoot
          ? markup
          : `<svg xmlns="${SVG_NAMESPACE}">${markup}</svg>`;
        const parsed = parser.parseFromString(source, 'image/svg+xml');
        const root = parsed?.documentElement || null;
        if (!root) {
          return null;
        }
        if (isSvgRoot) {
          return doc.importNode(root, true);
        }
        const fragment = doc.createDocumentFragment();
        Array.from(root.childNodes || []).forEach(child => {
          fragment.appendChild(doc.importNode(child, true));
        });
        return fragment;
      }
      const template = doc.createElement('template');
      template.innerHTML = markup;
      if (template.content.childNodes.length === 1) {
        return template.content.firstChild;
      }
      return template.content;
    } catch (err) {
      console.error('deserializeNodeSpec error', err);
      return null;
    }
  }

  function deserializeFragmentPayload(value, doc = document) {
    if (!value || value.__graphitixKind !== 'fragment-payload' || !doc) {
      return null;
    }
    const fragment = doc.createDocumentFragment();
    const nodes = Array.isArray(value.nodes) ? value.nodes : [];
    nodes.forEach(spec => {
      const node = deserializeNodeSpec(spec, doc);
      if (!node) {
        return;
      }
      if (node.nodeType === 11) {
        fragment.appendChild(node);
      } else {
        fragment.appendChild(node);
      }
    });
    if(!Shared.renderCacheSchema.hydrateSceneCapabilities(fragment,
      deserializeRenderCacheValue(value.sceneCapabilities ?? []))) return null;
    return {
      fragment,
      count: Number(value.count) || fragment.childNodes.length
    };
  }

  function reviveTypedArray(value) {
    const ctorName = String(value?.ctor || 'Uint8Array');
    const values = Array.isArray(value?.values) ? value.values : [];
    const ctor = typeof window !== 'undefined' && window[ctorName]
      ? window[ctorName]
      : globalThis?.[ctorName];
    if (typeof ctor !== 'function') {
      return Uint8Array.from(values);
    }
    try {
      return new ctor(values);
    } catch (err) {
      console.debug('Debug: reviveTypedArray fallback', { ctorName, message: err?.message || String(err) });
      return Uint8Array.from(values);
    }
  }

  function deserializeRenderCacheValue(value) {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof value !== 'object') {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map(deserializeRenderCacheValue);
    }
    const kind = value.__graphitixKind;
    if (kind === 'fragment-payload') {
      return deserializeFragmentPayload(value, document);
    }
    if (kind === 'typed-array') {
      return reviveTypedArray(value);
    }
    if (kind === 'array-buffer') {
      return new Uint8Array(Array.isArray(value.values) ? value.values : []).buffer;
    }
    if (kind === 'date') {
      return new Date(value.value);
    }
    if (kind === 'regexp') {
      return new RegExp(String(value.source || ''), String(value.flags || ''));
    }
    if (kind === 'bigint') {
      try {
        return BigInt(String(value.value || '0'));
      } catch (err) {
        return 0n;
      }
    }
    if (kind === 'set') {
      const values = Array.isArray(value.values) ? value.values : [];
      return new Set(values.map(deserializeRenderCacheValue));
    }
    if (kind === 'map') {
      const entries = Array.isArray(value.entries) ? value.entries : [];
      return new Map(entries.map(entry => {
        if (!Array.isArray(entry) || entry.length < 2) {
          return [null, null];
        }
        return [
          deserializeRenderCacheValue(entry[0]),
          deserializeRenderCacheValue(entry[1])
        ];
      }));
    }
    if (kind === 'circular-ref') {
      return null;
    }
    const result = {};
    Object.keys(value).forEach(key => {
      result[key] = deserializeRenderCacheValue(value[key]);
    });
    return result;
  }

  function clearTabArchiveRenderCache(tab, meta = {}) {
    if (!tab) {
      return false;
    }
    const hadCache = !!(tab.archiveRenderCache || tab.archiveRenderCacheSignature || tab.archiveRenderCacheLayoutSignature);
    tab.archiveRenderCache = null;
    tab.archiveRenderCacheSignature = null;
    tab.archiveRenderCacheLayoutSignature = null;
    if (hadCache) {
      console.debug('Debug: archive render cache cleared', {
        tabId: tab.id,
        type: tab.type || null,
        reason: meta.reason || 'clear-archive-render-cache'
      });
    }
    return hadCache;
  }

  function detectRenderCacheGraphicKey(cache){
    if(!cache || typeof cache !== 'object'){
      return null;
    }
    const metaKey = typeof cache.__graphitixRenderCache?.graphicKey === 'string'
      ? cache.__graphitixRenderCache.graphicKey
      : null;
    if(metaKey && cache[metaKey]){
      return metaKey;
    }
    const candidates = ['preview', 'plot', 'svg', 'stage', 'graph'];
    for(const key of candidates){
      const value = cache[key];
      if(value && typeof value === 'object'){
        if(value.fragment || Number(value.count) > 0 || value.__graphitixKind === 'fragment-payload' || Array.isArray(value.nodes)){
          return key;
        }
      }
    }
    return null;
  }


  function cloneRenderCacheForStorage(cache) {
    if (!cache || typeof cache !== 'object') {
      return cache || null;
    }
    try {
      return deserializeRenderCacheValue(serializeRenderCacheValue(cache));
    } catch (err) {
      console.warn('cloneRenderCacheForStorage failed; storing live cache object as fallback', { err });
      return cache;
    }
  }

  function restoreLiveDomAfterRenderCacheCapture(config, captured, tab, reason, options = {}) {
    if (!config || typeof config.restoreRenderCache !== 'function' || !captured) {
      return false;
    }
    const restoreCache = options.rollbackOnly === true
      ? Shared.renderCacheSchema?.createRollbackView?.(captured, {
          tabId: tab?.id || null,
          component: tab?.type || null,
          reason: `${reason || 'persist-active'}:rollback-invalid-capture`
        }) || captured
      : captured;
    try {
      const restored = !!config.restoreRenderCache(restoreCache, {
        tab,
        tabId: tab?.id || null,
        type: tab?.type || null,
        reason: `${reason || 'persist-active'}:restore-live-after-cache-capture`,
        restoreLiveAfterCapture: true,
        rollbackOnly: options.rollbackOnly === true,
        skipStateMutation: true
      });
      console.debug('Debug: live DOM restored after render cache capture', {
        tabId: tab?.id || null,
        type: tab?.type || null,
        reason: reason || 'persist-active',
        rollbackOnly: options.rollbackOnly === true,
        restored
      });
      return restored;
    } catch (err) {
      console.error('restoreLiveDomAfterRenderCacheCapture error', {
        tabId: tab?.id || null,
        type: tab?.type || null,
        reason: reason || 'persist-active',
        rollbackOnly: options.rollbackOnly === true,
        err
      });
      return false;
    }
  }

  function captureRenderCacheForStorage(config, tab, reason) {
    let rawCaptured = null;
    let captured = null;
    let rawValidation = null;
    try {
      const captureOwnedRenderCache = () => config.captureRenderCache({
        tabId: tab.id,
        type: tab.type,
        reason
      });
      rawCaptured = typeof Shared.withVisibleInlineTitleTargetsForCapture === 'function'
        ? Shared.withVisibleInlineTitleTargetsForCapture(tab.id, captureOwnedRenderCache)
        : captureOwnedRenderCache();
      if (!rawCaptured) {
        emitRenderCacheEvent({
          tabId: tab?.id,
          component: tab?.type,
          phase: 'capture',
          outcome: 'miss',
          reason: 'component-returned-empty-cache',
          source: 'runtime',
          payloadSignature: tab?.payloadSignature,
          layoutSignature: tab?.layoutSignature
        });
        return { captured: null, cacheForStorage: null, archiveCache: null };
      }
      rawValidation = Shared.renderCacheSchema?.validate?.(rawCaptured, {
        tabId: tab.id,
        component: tab.type,
        payload: tab.payload
      }, {
        requireVersion: true,
        requireComplete: true
      }) || { ok: false, errors: ['render-cache-schema-unavailable'] };
      if (!rawValidation.ok) {
        emitRenderCacheEvent({
          tabId: tab?.id,
          component: tab?.type,
          phase: 'capture',
          outcome: 'rejected',
          reason: rawValidation.errors?.[0] || 'invalid-component-provenance',
          source: 'runtime',
          cacheOwnerTabId: rawValidation.ownerTabId || null,
          payloadSignature: tab?.payloadSignature,
          layoutSignature: tab?.layoutSignature,
          details: {
            errors: Array.from(rawValidation.errors || []),
            embeddedComponentType: rawValidation.componentType || null
          }
        });
        return { captured: null, cacheForStorage: null, archiveCache: null };
      }

      captured = normalizeRenderCacheShapeForTab(rawCaptured, tab, { reason });
      let archiveCache = null;
      let cacheForStorage = null;
      if (captured) {
        try {
          archiveCache = normalizeRenderCacheShapeForTab(
            serializeRenderCacheValue(captured),
            tab,
            { reason: `${reason}:archive-checkpoint` }
          );
          cacheForStorage = normalizeRenderCacheShapeForTab(
            deserializeRenderCacheValue(archiveCache),
            tab,
            { reason: `${reason}:storage-clone` }
          );
        } catch (err) {
          console.warn('captureRenderCacheForStorage serialization failed; retaining runtime cache only', {
            tabId: tab.id,
            type: tab.type || null,
            reason,
            err
          });
          archiveCache = null;
          cacheForStorage = normalizeRenderCacheShapeForTab(
            cloneRenderCacheForStorage(captured),
            tab,
            { reason: `${reason}:storage-clone-fallback` }
          );
        }
      }
      emitRenderCacheEvent({
        tabId: tab?.id,
        component: tab?.type,
        phase: 'capture',
        outcome: cacheForStorage ? 'captured' : 'miss',
        reason,
        source: 'runtime',
        cacheOwnerTabId: getRenderCacheOwnerTabId(cacheForStorage),
        payloadSignature: tab?.payloadSignature,
        layoutSignature: tab?.layoutSignature
      });
      return { captured, cacheForStorage, archiveCache };
    } finally {
      const liveCapture = captured || rawCaptured;
      // A component may explicitly snapshot its graph without moving live DOM.
      // Replaying such a snapshot would needlessly replace the mounted frame
      // after every ordinary control change.
      const liveDomPreserved = rawCaptured?.__graphitixLiveDomPreserved === true
        || captured?.__graphitixLiveDomPreserved === true;
      if (liveCapture && !liveDomPreserved) {
        restoreLiveDomAfterRenderCacheCapture(config, liveCapture, tab, reason, {
          rollbackOnly: !!rawCaptured && rawValidation?.ok !== true
        });
      }
    }
  }

  function storeArchiveReadyRenderCache(tab, serializedCache, meta = {}) {
    if (!tab) {
      return false;
    }
    const payloadSignature = tab.payloadSignature || null;
    const layoutSignature = tab.layoutSignature || null;
    if (!payloadSignature || !layoutSignature) {
      clearTabArchiveRenderCache(tab, { reason: `${meta.reason || 'render-cache-capture'}:missing-provenance` });
      return false;
    }

    const ownerTabId = getRenderCacheOwnerTabId(serializedCache);
    const componentType = getRenderCacheComponentType(serializedCache);
    const provenanceMatches = renderCacheProvenanceMatchesTab(serializedCache, tab, { requireVersion: true });
    if (!serializedCache || typeof serializedCache !== 'object' || !provenanceMatches) {
      const existingMatchesCurrent = !!tab.archiveRenderCache
        && tab.archiveRenderCacheSignature === payloadSignature
        && tab.archiveRenderCacheLayoutSignature === layoutSignature
        && renderCacheProvenanceMatchesTab(tab.archiveRenderCache, tab, { requireVersion: true });
      if (!existingMatchesCurrent) {
        clearTabArchiveRenderCache(tab, { reason: `${meta.reason || 'render-cache-capture'}:archive-checkpoint-invalid` });
      }
      const expectedOwnerTabId = String(tab.id || '');
      const expectedComponentType = String(tab.type || '');
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'archive-checkpoint',
        outcome: 'miss',
        reason: !serializedCache || typeof serializedCache !== 'object'
          ? 'serialization-failed'
          : (ownerTabId !== expectedOwnerTabId ? 'owner-mismatch' : 'component-mismatch'),
        source: 'runtime',
        cacheOwnerTabId: ownerTabId,
        payloadSignature,
        layoutSignature,
        details: { componentType, expectedComponentType }
      });
      return false;
    }

    tab.archiveRenderCache = serializedCache;
    tab.archiveRenderCacheSignature = payloadSignature;
    tab.archiveRenderCacheLayoutSignature = layoutSignature;
    emitRenderCacheEvent({
      tabId: tab.id,
      component: tab.type,
      phase: 'archive-checkpoint',
      outcome: 'stored',
      reason: meta.reason || 'render-cache-capture',
      source: 'runtime',
      cacheOwnerTabId: ownerTabId,
      payloadSignature,
      layoutSignature,
      details: {
        captureSequence: Number(meta.captureSequence || 0),
        capturedAt: Number(meta.capturedAt || 0)
      }
    });
    return true;
  }

  function isRenderCacheCaptureSettled(tab, config, reason) {
    if (!tab || !config) {
      return { ok: false, reason: 'missing-tab-or-config' };
    }
    const meta = {
      tab,
      tabId: tab.id,
      type: tab.type,
      componentKey: tab.type,
      reason: `${reason || 'render-cache-capture'}:publication-settled`
    };
    const lifecycleResult = Shared.componentLifecycle?.isPublicationSettled?.(config, meta) || null;
    if (lifecycleResult) {
      return lifecycleResult;
    }
    let idle = true;
    try {
      if (typeof config.isIdleForSnapshot === 'function') {
        idle = config.isIdleForSnapshot(meta) === true;
      }
    } catch (err) {
      return { ok: false, idle: false, staged: false, reason: 'idle-check-error', error: err?.message || String(err) };
    }
    const root = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type) || null;
    let staged = false;
    try {
      staged = Shared.framePublication?.hasStaged?.({ root, component: tab.type, tabId: tab.id }) === true;
    } catch (err) {
      return { ok: false, idle, staged: true, reason: 'publication-check-error', error: err?.message || String(err) };
    }
    return { ok: idle && !staged, idle, staged, reason: idle && !staged ? null : (staged ? 'frame-publication-pending' : 'component-not-idle') };
  }

  function captureAndStoreRenderCache(tab, config, options = {}) {
    if (!tab || !config || typeof config.captureRenderCache !== 'function') {
      return null;
    }
    const reason = options.reason || 'persist-active';
    const publicationState = isRenderCacheCaptureSettled(tab, config, reason);
    if (publicationState.ok !== true) {
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'capture',
        outcome: 'rejected',
        reason: publicationState.staged ? 'frame-publication-pending' : 'component-not-idle',
        source: 'runtime',
        payloadSignature: tab.payloadSignature || null,
        layoutSignature: tab.layoutSignature || null,
        details: {
          idle: publicationState.idle !== false,
          staged: publicationState.staged === true,
          error: publicationState.error || publicationState.idleError || null
        }
      });
      return null;
    }
    let renderCacheCurrent = true;
    try {
      if (typeof config.isRenderCacheCurrent === 'function') {
        renderCacheCurrent = config.isRenderCacheCurrent({
          tab,
          tabId: tab.id,
          type: tab.type,
          componentKey: tab.type,
          payloadSignature: tab.payloadSignature || null,
          layoutSignature: tab.layoutSignature || null,
          reason: `${reason}:cache-currentness`
        }) !== false;
      }
    } catch (err) {
      renderCacheCurrent = false;
      console.error('render cache currentness check error', {
        tabId: tab.id,
        type: tab.type,
        reason,
        err
      });
    }
    if (!renderCacheCurrent || Shared.componentLifecycle?.canReuseOwnerDrawPublication?.(tab) === false) {
      // Snapshot readiness and render-cache freshness are separate contracts. A component
      // may be perfectly safe to save while intentionally waiting for a manual redraw.
      // In that case persist the canonical payload/layout, but never certify the older DOM
      // frame under the newer payload signature.
      clearTabRenderCache(tab, { reason: `${reason}:render-state-stale` });
      clearTabArchiveRenderCache(tab, { reason: `${reason}:render-state-stale` });
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'capture',
        outcome: 'miss',
        reason: 'render-state-stale',
        source: 'runtime',
        payloadSignature: tab.payloadSignature || null,
        layoutSignature: tab.layoutSignature || null
      });
      return null;
    }
    if (typeof config.hasRenderedGraph === 'function' && config.hasRenderedGraph({
      tab,
      tabId: tab.id,
      type: tab.type,
      reason: `${reason}:cache-capture-eligibility`
    }) !== true) {
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'capture',
        outcome: 'miss',
        reason: 'graph-not-published',
        source: 'runtime',
        payloadSignature: tab.payloadSignature || null,
        layoutSignature: tab.layoutSignature || null
      });
      return null;
    }
    const { captured, cacheForStorage, archiveCache } = captureRenderCacheForStorage(config, tab, reason);
    if (!cacheForStorage) {
      clearTabRenderCache(tab, { reason: `${reason}:capture-empty` });
      return null;
    }
    const capturedAt = Date.now();
    tab.renderCommitVersion = Math.max(
      Number(tab.renderCommitVersion || 0),
      Number(tab.payloadVersion || 0),
      Number(tab.layoutVersion || 0)
    );
    const captureSequence = ++renderCacheCaptureSequence;
    tab.renderCache = {
      cache: cacheForStorage,
      tabId: tab.id,
      type: tab.type || null,
      payloadSignature: tab.payloadSignature || null,
      layoutSignature: tab.layoutSignature || null,
      payloadVersion: Number(tab.payloadVersion || 0),
      layoutVersion: Number(tab.layoutVersion || 0),
      renderCommitVersion: Number(tab.renderCommitVersion || 0),
      capturedAt,
      captureSequence
    };
    tab.renderCacheSignature = tab.renderCache.payloadSignature;
    tab.renderCacheLayoutSignature = tab.renderCache.layoutSignature;
    tab.renderCacheTabId = tab.id;
    if (tab.previewMeta && tab.previewSignature === tab.renderCache.payloadSignature) {
      tab.previewMeta.renderCacheSequence = tab.renderCache.captureSequence;
      tab.previewMeta.renderCacheCapturedAt = capturedAt;
    }
    storeArchiveReadyRenderCache(tab, archiveCache, {
      reason,
      capturedAt,
      captureSequence
    });
    if (options.disablePrune !== true) {
      pruneWarmRenderCaches({
        preserveTabIds: [tab.id, ...(options.preserveTabIds || [])],
        reason
      });
    }
    return captured || cacheForStorage;
  }

  function resolveRenderCacheGraphicRoot(cache, graphicKey){
    if(!cache || typeof cache !== 'object' || !graphicKey) return null;
    const graphic = cache[graphicKey];
    if(!graphic || typeof graphic !== 'object') return null;
    return graphic.fragment || graphic.root || graphic.node || null;
  }

  function normalizeRenderCacheShapeForTab(cache, tab, meta = {}){
    if(!cache || typeof cache !== 'object'){
      return cache || null;
    }
    const graphicKey = detectRenderCacheGraphicKey(cache);
    const normalized = Shared.renderCacheSchema?.withPresentationMetadata?.(cache, {
      graphicKey,
      previewKey: graphicKey,
      reason: meta?.reason || 'render-cache-normalize'
    }) || null;
    if(!normalized) return null;

    // Cartesian layout is derived presentation state.  Keep its publication
    // provenance with the render cache so reopen/recovery can prove that the
    // envelope came from this exact owner/payload/layout publication without
    // ever merging that geometry into the canonical user-frame snapshot.
    const graphicRoot = resolveRenderCacheGraphicRoot(normalized, graphicKey);
    const hasPublishedCartesian = graphicRoot?.dataset?.cartesianLayoutComplete === 'true'
      || !!graphicRoot?.querySelector?.('[data-cartesian-layout-complete="true"]');
    // Publication owner/generation comes from the settled rendered frame. Payload
    // and layout freshness are certified separately by isRenderCacheCurrent()
    // against this explicit owner before capture. Live SVG publications may carry
    // signatures, but they are optional because several migrated renderers publish
    // geometry before the session checkpoint serializes its canonical layout.
    const cartesian = Shared.cartesianLayout?.capturePublicationProvenance?.(graphicRoot, {
      tabId: tab?.id || null,
      component: tab?.type || null
    }) || null;
    if(hasPublishedCartesian && (!cartesian || !(Number(cartesian.publicationGeneration) > 0))){
      console.warn('render cache rejected: Cartesian publication provenance is incomplete', {
        tabId: tab?.id || null,
        type: tab?.type || null,
        reason: meta?.reason || 'render-cache-normalize'
      });
      return null;
    }
    if(cartesian){
      normalized.__graphitixRenderCache = {
        ...normalized.__graphitixRenderCache,
        // Cache provenance is signature-exact even when the live publication is
        // owner/generation-only: by this point the capture is settled/current and
        // tab.payloadSignature/layoutSignature are the canonical checkpoint state.
        cartesianLayout: {
          ...cartesian,
          payloadSignature: tab?.payloadSignature || null,
          layoutSignature: tab?.layoutSignature || null
        }
      };
    }
    return normalized;
  }

  function peekArchiveRenderCache(tab, meta = {}) {
    if (!tab) {
      return null;
    }
    if (tab.renderCache && tab.renderCache.cache) {
      return tab.renderCache;
    }
    if (!tab.archiveRenderCache) {
      return null;
    }
    const payloadSignature = tab.archiveRenderCacheSignature || null;
    const layoutSignature = tab.archiveRenderCacheLayoutSignature || null;
    if (!payloadSignature || !layoutSignature) {
      console.debug('Debug: archive render cache rejected without complete provenance signatures', {
        tabId: tab.id || null,
        type: tab.type || null,
        reason: meta.reason || 'archive-render-cache-peeked'
      });
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'archive-read',
        outcome: 'rejected',
        reason: 'missing-signature-provenance',
        source: 'archive',
        payloadSignature,
        layoutSignature
      });
      return null;
    }
    const deserializedCache = deserializeRenderCacheValue(tab.archiveRenderCache);
    const embeddedOwnerTabId = getRenderCacheOwnerTabId(deserializedCache);
    const embeddedComponentType = getRenderCacheComponentType(deserializedCache);
    if (!renderCacheProvenanceMatchesTab(deserializedCache, tab, { requireVersion: true })) {
      const expectedOwnerTabId = String(tab.id || '');
      const expectedComponentType = String(tab.type || '');
      const cacheVersion = Number(deserializedCache?.__graphitixRenderCache?.version);
      const currentCacheVersion = Number(Shared.renderCacheSchema?.SCHEMA_VERSION);
      const versionMismatch = !Number.isFinite(cacheVersion) || cacheVersion !== currentCacheVersion;
      const minorGeometryMismatch = !Shared.renderCacheSchema.isMinorDensityGeometryCurrent(
        Shared.renderCacheSchema.getMetadata(deserializedCache), tab.type, tab.payload);
      console.debug('Debug: archive render cache rejected by owner/component/schema provenance', {
        tabId: tab.id || null,
        type: tab.type || null,
        embeddedOwnerTabId,
        embeddedComponentType,
        cacheVersion: Number.isFinite(cacheVersion) ? cacheVersion : null,
        currentCacheVersion: Number.isFinite(currentCacheVersion) ? currentCacheVersion : null,
        reason: meta.reason || 'archive-render-cache-peeked'
      });
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'owner-check',
        outcome: 'rejected',
        reason: versionMismatch
          ? 'schema-version-mismatch'
          : minorGeometryMismatch ? 'minor-density-geometry-version-mismatch'
          : (embeddedOwnerTabId !== expectedOwnerTabId
            ? (embeddedOwnerTabId ? 'owner-mismatch' : 'owner-missing')
            : (embeddedComponentType ? 'component-mismatch' : 'component-missing')),
        source: 'archive',
        cacheOwnerTabId: embeddedOwnerTabId,
        payloadSignature,
        layoutSignature,
        details: { embeddedComponentType, expectedComponentType, cacheVersion, currentCacheVersion }
      });
      return null;
    }
    const cache = normalizeRenderCacheShapeForTab(deserializedCache, tab, {
      reason: meta.reason || 'archive-render-cache-peeked'
    });
    if (!cache) {
      console.debug('Debug: archive render cache peek skipped', {
        tabId: tab?.id || null,
        reason: 'empty-cache',
        meta
      });
      return null;
    }
    const payloadVersion = Number(tab.payloadVersion || 0);
    const layoutVersion = Number(tab.layoutVersion || 0);
    const renderCommitVersion = Number(tab.renderCommitVersion || 0);
    if (renderCommitVersion < payloadVersion || renderCommitVersion < layoutVersion) {
      console.debug('Debug: archive render cache rejected by render-commit barrier', {
        tabId: tab.id,
        payloadVersion,
        layoutVersion,
        renderCommitVersion,
        reason: meta.reason || 'archive-render-cache-peeked'
      });
      emitRenderCacheEvent({
        tabId: tab.id,
        component: tab.type,
        phase: 'commit-barrier',
        outcome: 'rejected',
        reason: 'render-commit-stale',
        source: 'archive',
        cacheOwnerTabId: embeddedOwnerTabId,
        payloadSignature,
        layoutSignature,
        details: { payloadVersion, layoutVersion, renderCommitVersion }
      });
      return null;
    }
    emitRenderCacheEvent({
      tabId: tab.id,
      component: tab.type,
      phase: 'archive-read',
      outcome: 'eligible',
      reason: meta.reason || 'archive-render-cache-peeked',
      source: 'archive',
      cacheOwnerTabId: embeddedOwnerTabId,
      payloadSignature,
      layoutSignature
    });
    return {
      cache,
      tabId: tab.id,
      type: tab.type || null,
      payloadSignature,
      layoutSignature,
      payloadVersion,
      layoutVersion,
      renderCommitVersion,
      archiveBacked: true,
      capturedAt: Date.now(),
      captureSequence: Number(tab.renderCache?.captureSequence || 0)
    };
  }

  function consumeArchiveRenderCache(tab, meta = {}) {
    if (!tab || tab.renderCache) {
      return tab?.renderCache || null;
    }
    const peeked = peekArchiveRenderCache(tab, {
      ...meta,
      reason: meta.reason || 'archive-render-cache-consumed'
    });
    if (!peeked) {
      return null;
    }
    clearTabArchiveRenderCache(tab, { reason: meta.reason || 'archive-render-cache-consumed' });
    const capturedAt = Date.now();
    tab.renderCache = {
      cache: peeked.cache,
      tabId: tab.id,
      type: tab.type || null,
      payloadSignature: peeked.payloadSignature || null,
      layoutSignature: peeked.layoutSignature || null,
      payloadVersion: Number(peeked.payloadVersion || tab.payloadVersion || 0),
      layoutVersion: Number(peeked.layoutVersion || tab.layoutVersion || 0),
      renderCommitVersion: Number(peeked.renderCommitVersion || tab.renderCommitVersion || 0),
      capturedAt,
      captureSequence: ++renderCacheCaptureSequence,
      promotedFromArchive: true
    };
    tab.renderCacheSignature = tab.renderCache.payloadSignature;
    tab.renderCacheLayoutSignature = tab.renderCache.layoutSignature;
    tab.renderCacheTabId = tab.id;
    console.debug('Debug: archive render cache consumed', {
      tabId: tab.id,
      type: tab.type || null,
      reason: meta.reason || 'archive-render-cache-consumed'
    });
    return tab.renderCache;
  }


  function promoteArchiveRenderCacheToRuntime(tab, renderCacheWrapper, meta = {}) {
    if (!tab) {
      return null;
    }
    let wrapper = renderCacheWrapper && renderCacheWrapper.cache ? renderCacheWrapper : null;
    if (!wrapper) {
      wrapper = peekArchiveRenderCache(tab, {
        ...meta,
        reason: meta.reason || 'archive-render-cache-promote'
      });
    }
    if (!wrapper || !wrapper.cache) {
      return null;
    }
    const capturedAt = Date.now();
    tab.renderCache = {
      cache: wrapper.cache,
      tabId: tab.id,
      type: tab.type || null,
      payloadSignature: wrapper.payloadSignature || tab.archiveRenderCacheSignature || tab.payloadSignature || null,
      layoutSignature: wrapper.layoutSignature || tab.archiveRenderCacheLayoutSignature || tab.layoutSignature || null,
      payloadVersion: Number(wrapper.payloadVersion || tab.payloadVersion || 0),
      layoutVersion: Number(wrapper.layoutVersion || tab.layoutVersion || 0),
      renderCommitVersion: Number(wrapper.renderCommitVersion || tab.renderCommitVersion || 0),
      capturedAt,
      captureSequence: ++renderCacheCaptureSequence,
      promotedFromArchive: true
    };
    tab.renderCacheSignature = tab.renderCache.payloadSignature;
    tab.renderCacheLayoutSignature = tab.renderCache.layoutSignature;
    tab.renderCacheTabId = tab.id;
    const consumeArchive = meta.consumeArchive === true || meta.preserveArchive === false;
    if (consumeArchive) {
      clearTabArchiveRenderCache(tab, { reason: meta.reason || 'archive-render-cache-promoted' });
    }
    console.debug('Debug: archive render cache promoted to runtime', {
      tabId: tab.id,
      type: tab.type || null,
      reason: meta.reason || 'archive-render-cache-promoted',
      archivePreserved: !consumeArchive,
      payloadSignatureLength: tab.renderCacheSignature ? String(tab.renderCacheSignature).length : 0,
      layoutSignatureLength: tab.renderCacheLayoutSignature ? String(tab.renderCacheLayoutSignature).length : 0
    });
    return tab.renderCache;
  }

  function serializeRenderCacheForArchive(cache) {
    return serializeRenderCacheValue(cache);
  }

  function clearTabRenderCache(tab, meta = {}) {
    if (!tab) {
      return false;
    }
    const hadCache = !!(tab.renderCache || tab.renderCacheSignature || tab.renderCacheLayoutSignature || tab.renderCacheTabId);
    tab.renderCache = null;
    tab.renderCacheSignature = null;
    tab.renderCacheLayoutSignature = null;
    tab.renderCacheTabId = null;
    if (hadCache) {
      console.debug('Debug: workspace render cache cleared', {
        tabId: tab.id,
        type: tab.type || null,
        reason: meta.reason || 'clear-render-cache'
      });
    }
    return hadCache;
  }

  function normalizePreservedRenderCacheTabIds(value) {
    if (!Array.isArray(value)) {
      return new Set();
    }
    return new Set(
      value
        .map(item => String(item || '').trim())
        .filter(Boolean)
    );
  }

  function getRenderCacheCapturedAt(tab) {
    return Number(tab?.renderCache?.capturedAt) || 0;
  }

  function getRenderCacheCaptureSequence(tab) {
    return Number(tab?.renderCache?.captureSequence) || 0;
  }

  function sortTabsByOldestRenderCache(a, b) {
    const capturedDelta = getRenderCacheCapturedAt(a) - getRenderCacheCapturedAt(b);
    if (capturedDelta !== 0) {
      return capturedDelta;
    }
    const sequenceDelta = getRenderCacheCaptureSequence(a) - getRenderCacheCaptureSequence(b);
    if (sequenceDelta !== 0) {
      return sequenceDelta;
    }
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  }

  function pruneWarmRenderCaches(options = {}) {
    if (renderCachePruneSuspendDepth > 0 && !options.force) {
      console.debug('Debug: warm render cache prune suspended', {
        depth: renderCachePruneSuspendDepth,
        reason: options.reason || 'unspecified'
      });
      return 0;
    }
    const maxTotal = Math.max(0, Number(options.maxTotal ?? MAX_WARM_RENDER_CACHES_TOTAL) || 0);
    const maxPerType = Math.max(0, Number(options.maxPerType ?? MAX_WARM_RENDER_CACHES_PER_TYPE) || 0);
    const preserveIds = normalizePreservedRenderCacheTabIds(options.preserveTabIds);
    const candidates = Array.isArray(workspaceState.tabs)
      ? workspaceState.tabs.filter(tab => tab && tab.renderCache && !preserveIds.has(tab.id))
      : [];
    if (!candidates.length) {
      return 0;
    }
    let cleared = 0;
    const clearCache = (tab, reason) => {
      if (clearTabRenderCache(tab, { reason })) {
        cleared += 1;
      }
    };
    const byType = new Map();
    candidates.forEach(tab => {
      const typeKey = String(tab.type || '');
      const bucket = byType.get(typeKey) || [];
      bucket.push(tab);
      byType.set(typeKey, bucket);
    });
    byType.forEach((tabsForType, typeKey) => {
      const sorted = tabsForType.slice().sort(sortTabsByOldestRenderCache);
      if (maxPerType <= 0) {
        sorted.forEach(tab => clearCache(tab, `warm-cache-prune:type:${typeKey || 'unknown'}`));
        return;
      }
      const overflow = sorted.length - maxPerType;
      if (overflow > 0) {
        sorted.slice(0, overflow).forEach(tab => clearCache(tab, `warm-cache-prune:type:${typeKey || 'unknown'}`));
      }
    });
    if (maxTotal >= 0) {
      const remaining = candidates
        .filter(tab => tab.renderCache && !preserveIds.has(tab.id))
        .sort(sortTabsByOldestRenderCache);
      const overflow = remaining.length - maxTotal;
      if (overflow > 0) {
        remaining.slice(0, overflow).forEach(tab => clearCache(tab, 'warm-cache-prune:total'));
      }
    }
    if (cleared > 0) {
      console.debug('Debug: warm render cache pruned', {
        cleared,
        maxTotal,
        maxPerType,
        preserveIds: Array.from(preserveIds)
      });
    }
    return cleared;
  }

  function prepareTabPayloadAssignment(tab, payload, meta = {}) {
    if (!tab) {
      console.debug('Debug: assignTabPayload skipped', { reason: 'no-tab', meta });
      return null;
    }
    // Defensive guard: never overwrite an existing populated payload with null. This
    // happens when the recovery-interval autosave fires while a tab's component is
    // still binding — the component's getPayload() returns null (no live state yet)
    // and we'd otherwise wipe the loaded-from-disk payload, leaving an empty AG-Grid
    // and a render cache that can't be re-validated. The correct behaviour is to
    // treat such calls as no-ops; once the component is fully bound, getPayload()
    // returns real data and a subsequent recovery-interval call will persist it.
    if (!payload && tab.payload) {
      const reason = meta.reason || 'unspecified';
      // Whitelist of reasons that are explicitly clearing the payload. Everything else
      // (recovery-interval, archive-save, persist-active, etc.) is treated as an
      // unintended null read from a tab whose component is still binding.
      const allowExplicitClear = meta.allowClear === true
        || reason === 'graph-selection-reset'
        || reason === 'graph-payload-reset'
        || reason === 'payload-clear';
      if (!allowExplicitClear) {
        console.debug('Debug: assignTabPayload null-overwrite refused', {
          tabId: tab.id,
          reason,
          hadPriorPayload: true
        });
        return null;
      }
    }
    const axisApi = Shared.linkedDatasets?.sourceAxes;
    if (axisApi && payload) {
      const forkSource=meta.sourceMutation?.kind==='fork' && resolveTab(meta.sourceMutation.sourceOwnerId);
      const forkReduction=tab.type==='heatmap' && forkSource?.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction';
      if (tab.datasetId) payload = axisApi.withoutIndependent(payload);
      else if (axisApi.supportsIndependent(tab.type, payload) || forkReduction) {
        const mutation = meta.sourceMutation || (tab.type === 'roc' && Array.isArray(payload.data)
          && !payload.sourceAxes && !tab.payload?.sourceAxes ? {kind:'edit'} : null);
        if (mutation?.kind === 'fork' && mutation.sourceOwnerId) {
          const source = resolveTab(mutation.sourceOwnerId);
          if (!source || source === tab || source.type !== tab.type || !workspaceState.tabs.includes(source)) {
            throw new Error('Source duplication requires a distinct current owner.');
          }
          if (source.datasetId) {
            const record = linkedDatasetStore.get(source.datasetId);
            payload = axisApi.fromLinked(payload,source.dataBindings[0],record,{fork:true});
            payload = axisApi.withIndependent(tab.payload,payload,{kind:'ownership'});
          } else {
            payload = axisApi.withIndependent(tab.payload,payload,mutation);
          }
        } else {
          payload = axisApi.withIndependent(tab.payload,payload,mutation || null);
        }
      }
    }
    if (meta.prepareSourcePolicy) payload = meta.prepareSourcePolicy(payload);
    const previousSignature = tab.payloadSignature || null;
    const nextSignature = serializePayloadSignature(payload);
    const changed = previousSignature !== nextSignature;
    // A prepared joint presentation must not publish layout if its payload
    // normalizes to a no-op. Both signatures were prepared before mutation.
    const layoutSnapshot = meta.layoutSnapshot;
    if (layoutSnapshot && (!changed || layoutSnapshot.tab !== tab)) return null;
    return { tab, payload, meta, previousSignature, nextSignature, changed, layoutSnapshot };
  }

  function installTabPayloadAssignment(assignment) {
    const { tab, payload, meta, previousSignature, nextSignature, changed, layoutSnapshot } = assignment;
    admitPayloadMutation(assignment);
    const hadPublishedGraph = !!(
      tab.previewMarkup
      || tab.previewSignature
      || tab.previewMeta
      || tab.renderCache
      || tab.archiveRenderCache
    );
    tab.payload = payload || null;
    tab.payloadSignature = nextSignature;
    // Install both durable endpoints before cache/preview observers or the
    // document dirty notification can observe the accepted presentation.
    if (layoutSnapshot) commitUserModifiedTabLayoutSnapshot(layoutSnapshot);
    if (!payload) {
      tab.previewMarkup = null;
      tab.previewSignature = null;
      tab.previewMeta = null;
      clearTabRenderCache(tab, { reason: meta.reason || 'payload-null' });
      clearTabArchiveRenderCache(tab, { reason: meta.reason || 'payload-null' });
    }
    if (changed) {
      tab.payloadVersion = Number(tab.payloadVersion || 0) + 1;
      if (meta.renderEquivalent === true) {
        if (tab.renderCache) {
          tab.renderCache.payloadSignature = nextSignature;
          tab.renderCache.cache = updateRenderCacheCartesianPayloadSignature(
            tab.renderCache.cache,
            nextSignature
          );
          tab.renderCacheSignature = nextSignature;
        }
        if (tab.archiveRenderCache) {
          tab.archiveRenderCache = updateRenderCacheCartesianPayloadSignature(
            tab.archiveRenderCache,
            nextSignature
          );
          tab.archiveRenderCache.payloadSignature = nextSignature;
          tab.archiveRenderCacheSignature = nextSignature;
        }
        if (tab.previewMarkup && tab.previewSignature === previousSignature) {
          tab.previewSignature = nextSignature;
        }
      } else {
        // A render cache is valid only for the exact payload that produced it.
        clearTabRenderCache(tab, { reason: meta.reason || 'payload-changed' });
        clearTabArchiveRenderCache(tab, { reason: meta.reason || 'payload-changed' });
      }
    }
    return { ...assignment, hadPublishedGraph };
  }

  function finishTabPayloadAssignment(assignment) {
    const { tab, payload, meta, nextSignature, changed, hadPublishedGraph } = assignment;
    if (!payload) {
      notifyPreviewIndicator(tab);
      console.debug('Debug: preview cleared via assignTabPayload', { tabId: tab.id, reason: meta.reason || 'payload-null' });
    }
    // A prepared synchronous setting edit has an admitted, owner-local
    // projection. Publish it only after the payload is accepted and caches
    // invalidated, before preview and document observers can sample it.
    if (changed || meta.acceptUnchanged === true) meta.projectAcceptedOwner?.();
    if (payload && tab.type) {
      const hasRenderablePayload = Main.components?.registry?.[tab.type]?.hasRenderablePayload;
      if (typeof hasRenderablePayload === 'function') {
        try {
          if (hasRenderablePayload(payload, { tab, reason: meta.reason || 'assign-tab-payload' }) === false) {
            if (hadPublishedGraph && nextSignature) {
              tab.previewSuppressedSignature = nextSignature;
            }
            if (typeof Main.previews?.clearTabPreview === 'function') {
              Main.previews.clearTabPreview(tab, { reason: meta.reason || 'non-renderable-payload' });
            } else {
              tab.previewMarkup = null;
              tab.previewSignature = null;
              tab.previewMeta = null;
              notifyPreviewIndicator(tab);
            }
          } else {
            tab.previewSuppressedSignature = null;
          }
        } catch (err) {
          console.debug('Debug: assigned payload renderability check failed', {
            tabId: tab.id,
            type: tab.type,
            message: err?.message || String(err)
          });
        }
      }
    }
    try{
      const statsTest = payload && payload.config && payload.config.stats ? payload.config.stats.test : null;
      console.debug('Debug: assignTabPayload applied', {
        tabId: tab.id,
        reason: meta.reason || 'unspecified',
        changed,
        hasPayload: !!payload,
        statsTest
      });
    }catch(e){
      console.debug('Debug: assignTabPayload applied (no stats)', { tabId: tab.id, reason: meta.reason || 'unspecified', changed, hasPayload: !!payload });
    }
    return changed;
  }

  function publishTabPayloadAssignment(assignment) {
    const installed = installTabPayloadAssignment(assignment);
    if (installed.changed || installed.meta.acceptUnchanged === true) installed.meta.installAcceptedOwner?.();
    return finishTabPayloadAssignment(installed);
  }

  function assignTabPayload(tab, payload, meta = {}) {
    // Lifecycle checkpoints may capture presentation but cannot silently
    // replace a previously admitted scientific source-owner endpoint.
    const dependents = groupedReductionDependents(tab);
    if (dependents.length) {
      try {
        const record = linkedDatasetStore.get(tab.datasetId);
        for (const member of dependents) {
          const computed = member.dataBindings[0].computed;
          const proof = Shared.linkedDatasets.describeGroupedReduction(record,payload,
            tab.dataBindings[0].groupedReductionOwnerKey, tab.dataBindings[0].projection, computed);
          if (JSON.stringify(computed)!==JSON.stringify(proof)) return false;
        }
      } catch { return false; }
    }
    const assignment = prepareTabPayloadAssignment(tab, payload, meta);
    return assignment ? publishTabPayloadAssignment(assignment) : false;
  }

  // A command owns only the fields changed by its accepted source policy.
  // Validate the endpoint before touching the editor or shared dataset.
  function canReplaySourcePolicy(tab, delta, direction) {
    if (!delta) return true;
    const component = window.Components?.[tab?.type];
    const expected = direction === 'undo' ? delta.after : delta.before;
    const other = direction === 'undo' ? delta.before : delta.after;
    const pending = tab.datasetId && pendingLinkedOwner(tab, linkedDatasetStore.get(tab.datasetId));
    return component?.matchesTableSourceDefaults?.(pendingLinkedPayload(tab, pending).config, expected, other) === true;
  }

  function withSourcePolicy(payload, delta, direction) {
    const { before, after } = delta;
    const config = Shared.undoManager.presentation.replayFields(payload.config,
      direction === 'undo' ? after : before, direction === 'undo' ? before : after);
    return { ...payload, config };
  }

  // A preference command may only change its own endpoint. The independent
  // scientific authority is classified from the actual admitted mutation.
  function admitXYPredictionPreferenceEndpoint(tab, previous, next, impact) {
    if (!previous || !next || !workspaceState.tabs.includes(tab)) return false;
    if (impact === 'scientific') return true;
    const equal = Shared.undoManager.presentation.sameFields;
    const section = tab.type === 'line' ? 'regression' : 'stats';
    const strip = payload => {
      const config = {...payload.config};
      const fields = {...config[section]};
      for (const key of Object.keys(Shared.regressionTools.normalizeXYPredictionPreferences())) delete fields[key];
      config[section] = fields;
      return {...payload,config};
    };
    const before = strip(previous), after = strip(next);
    if (impact === 'presentation') return equal(before,after);
    if (impact !== 'report') return false;
    const oldGraph = before.dataViews, newGraph = after.dataViews;
    if (equal(oldGraph,newGraph)) return equal(before,after);
    if (!oldGraph || !newGraph) return false;
    const isOutput = view => view.kind === 'derived' && view.transformSpec?.runtimeOnly === true
      && view.replayable !== true && view.computationKey === tab.type + ':predictions';
    const oldOutputs = oldGraph.views.filter(isOutput);
    const newOutputs = newGraph.views.filter(isOutput);
    const enabled = Shared.regressionTools.normalizeXYPredictionPreferences(next.config[section]).predictionSettings.enabled;
    if (enabled ? !equal(newOutputs,oldOutputs.map(view=>({...view,sourceDataStale:true,replayProof:null}))) : newOutputs.length) return false;
    const selected = oldOutputs.find(view=>view.id===oldGraph.activeViewId);
    if (newGraph.activeViewId!==oldGraph.activeViewId && (!selected || newGraph.activeViewId!==selected.sourceViewId)) return false;
    if (after.activeDataViewId!==newGraph.activeViewId) return false;
    for (const [payload,graph] of [[before,oldGraph],[after,newGraph]]) {
      payload.dataViews={...graph,views:graph.views.filter(view=>!isOutput(view)),activeViewId:null};
      delete payload.activeDataViewId;
    }
    return equal(before,after);
  }

  function commitTabPayload(tabLike, nextPayload, meta = {}) {
    const tab = resolveTab(tabLike);
    if (!tab || tab.isWelcome || !tab.type) {
      console.debug('Debug: commitTabPayload skipped', {
        tabId: typeof tabLike === 'string' ? tabLike : tabLike?.id || null,
        reason: 'missing-tab'
      });
      return false;
    }
    const projectAcceptedOwner = meta.projectAcceptedOwner;
    const installAcceptedOwner = meta.installAcceptedOwner;
    if (projectAcceptedOwner !== undefined
      && (typeof projectAcceptedOwner !== 'function' || !workspaceState.tabs.includes(tab)
        || nextPayload?.type !== tab.type)) return false;
    if (installAcceptedOwner !== undefined
      && (typeof installAcceptedOwner !== 'function' || !workspaceState.tabs.includes(tab)
        || nextPayload?.type !== tab.type)) return false;
    const jointLayout = Object.hasOwn(meta, 'presentationLayout');
    const layoutSnapshot = jointLayout ? prepareTabLayoutAssignment(tab, meta.presentationLayout) : null;
    if (jointLayout && (!layoutSnapshot || !workspaceState.tabs.includes(tab)
      || nextPayload?.type !== tab.type || meta.renderEquivalent === true)) return false;
    const previousPayload = tab.payload;
    const previousSignature = tab.payloadSignature || serializePayloadSignature(previousPayload || null);
    // Source-dependent ordinary settings belong to the same canonical commit
    // as the accepted table mutation, not to an afterChange or draw callback.
    // Keep the existing component data adapters and row-local copy path intact.
    const tableSource = meta.tableSource;
    const sourceComponent = window.Components?.[tab.type];
    const policy = tableSource?.policy;
    let sourceDefaults;
    const prepareSourcePolicy = !tab.datasetId && tableSource?.table && workspaceState.tabs.includes(tab)
      && Shared.hot?.getOwnedTable?.(tab) === tableSource.table && nextPayload?.type === tab.type
      && sourceComponent?.resolveTableSourceDefaults ? payload => {
      if (policy?.direction) sourceDefaults = policy.delta;
      else if (meta.statsSourceChanged === true) {
        sourceDefaults = sourceComponent.resolveTableSourceDefaults(payload,
          { ...tableSource, tab, previousData: previousPayload?.data, sourceMutation:meta.sourceMutation });
      }
      return sourceDefaults ? withSourcePolicy(payload, sourceDefaults, policy?.direction) : payload;
    } : undefined;
    const projectSource = tableSource?.table && workspaceState.tabs.includes(tab)
      && Shared.hot?.getOwnedTable?.(tab) === tableSource.table && nextPayload?.type === tab.type
      && typeof sourceComponent?.projectTableSourcePayload === 'function';
    const assignment = prepareTabPayloadAssignment(tab, nextPayload, {
      reason: meta.reason || 'update-tab-payload',
      allowClear: meta.allowClear === true,
      renderEquivalent: meta.renderEquivalent === true,
      sourceMutation: meta.sourceMutation,
      prepareSourcePolicy,
      installAcceptedOwner: () => {
        if(sourceDefaults) sourceComponent.installTableSourceDefaults?.(tab);
        installAcceptedOwner?.();
      },
      projectAcceptedOwner: () => {
        if (projectSource) sourceComponent.projectTableSourcePayload(tab, tableSource.table);
        projectAcceptedOwner?.();
        if (sourceDefaults) {
          if (policy && !policy.direction) policy.delta = sourceDefaults;
          sourceComponent.projectTableSourceDefaults?.(tab);
        }
      },
      layoutSnapshot
    });
    if (!assignment) return false;
    const reductionOwners = groupedReductionDependents(tab);
    const reductionEntries = [];
    if (reductionOwners.length && assignment.changed) {
      try {
        const record = linkedDatasetStore.get(tab.datasetId);
        for (const member of reductionOwners) {
          const computed = member.dataBindings[0].computed;
          const proof = Shared.linkedDatasets.describeGroupedReduction(record,assignment.payload,
            tab.dataBindings[0].groupedReductionOwnerKey, tab.dataBindings[0].projection, computed);
          if (JSON.stringify(computed)===JSON.stringify(proof)) continue;
          const entry = prepareGroupedDependentAssignment(member, record, proof);
          if (!entry) return false;
          reductionEntries.push(entry);
        }
      } catch (error) {
        console.debug('Debug: grouped reduction metadata admission refused', error);
        return false;
      }
    }
    // Narrow commands still validate their endpoint. Publication authority
    // itself is classified once, at canonical assignment, for every caller.
    const scientificSettings = meta.scientificSettings === true;
    let impact = scientificSettings ? 'scientific' : null;
    if(meta.xyPredictionPreferences === true){
      if(scientificSettings || !['line','scatter'].includes(tab.type)) return false;
      const section=tab.type==='line'?'regression':'stats';
      impact=Shared.regressionTools.classifyXYPredictionPreferenceChange(previousPayload?.config?.[section],assignment.payload?.config?.[section]);
      if(impact==='none'||!admitXYPredictionPreferenceEndpoint(tab,previousPayload,assignment.payload,impact)) return false;
    }
    if(meta.xyOverlayPreferences === true){
      if(impact || !['line','scatter'].includes(tab.type) || !previousPayload?.config) return false;
      const presentation=Shared.undoManager.presentation;
      const select=config=>Shared.regressionTools.xyOverlay.select(tab.type,config);
      const before=select(previousPayload.config), after=select(assignment.payload.config);
      if(presentation.sameFields(before,after)) return false;
      const expected={...previousPayload,config:presentation.replayFields(previousPayload.config,before,after)};
      if(!presentation.sameFields(expected,assignment.payload)) return false;
      impact='presentation';
    }
    if (impact && !assignment.changed) return false;
    if (!assignment.changed) {
      publishTabPayloadAssignment(assignment);
      return false;
    }
    // Install the whole admitted owner closure before invalidating science
    // or exposing a projection to observers. Independent and linked owners
    // share this publication order; only linked work cancels shared jobs.
    for (const entry of reductionEntries) entry.member.dataBindings[0] = entry.binding;
    const sourceAssignment = installTabPayloadAssignment(assignment);
    const installed = reductionEntries.map(entry => installTabPayloadAssignment(entry.assignment));
    sourceAssignment.meta.installAcceptedOwner?.();
    const sourceEntries = meta.statsSourceChanged === true ? [{member:tab,previousPayload}] : [];
    const notify = reductionEntries.length
      ? invalidateLinkedSourceWork([...sourceEntries,...reductionEntries])
      : invalidateSourceCalculations(sourceEntries);
    finishTabPayloadAssignment(sourceAssignment);
    installed.forEach(finishTabPayloadAssignment);
    notify();
    return finishTabPayloadCommit(tab, previousSignature, meta);
  }

  function finishTabPayloadCommit(tab, previousSignature, meta) {
    markTabPayloadFlushed(tab, meta.reason || 'update-tab-payload');
    // markSessionDirty owns user-modification bookkeeping for canonical commits.
    // Lifecycle projections must not invalidate an in-flight analysis receipt.
    markSessionDirty(meta.reason || 'update-tab-payload', {
      tabId: tab.id,
      type: tab.type || null,
      origin: meta.origin || 'user',
      directPayloadMutation: true,
      previousSignature,
      nextSignature: tab.payloadSignature || null
    });
    console.debug('Debug: commitTabPayload applied', {
      tabId: tab.id,
      type: tab.type || null,
      reason: meta.reason || 'update-tab-payload'
    });
    return true;
  }

  // Structural presentation preparation shares the canonical assignment and
  // source normalization above. It cannot change a table/source or announce
  // a user edit before its mounted owner has admitted the candidate scene.
  const preparedPresentations = new WeakMap();
  const publishedDrawPresentations = new WeakMap();
  function readPresentationAuthority(tab) {
    const datasetId = tab.datasetId || null;
    return { documentGeneration: workspaceState.documentGeneration,
      payload: tab.payload, payloadSignature: tab.payloadSignature, payloadVersion: tab.payloadVersion,
      layout: tab.layoutState, layoutSignature: tab.layoutSignature, layoutVersion: tab.layoutVersion,
      userRevision: tab.userRevision, type: tab.type, datasetId,
      datasetRevision: datasetId ? linkedDatasetStore?.get(datasetId)?.revision : null };
  }

  function prepareTabPresentation(tab, nextPayload, meta = {}) {
    if (!tab || !workspaceState.tabs.includes(tab) || tab.isWelcome || !tab.type
      || workspaceState.activeTabId !== tab.id || nextPayload?.type !== tab.type
      || meta.tableSource || meta.sourceMutation || meta.statsSourceChanged || meta.renderEquivalent
      || meta.projectAcceptedOwner !== undefined || !isPlainSerializableObject(nextPayload)
      || !isPlainSerializableObject(nextPayload.config)) return null;
    try {
      const authority = readPresentationAuthority(tab);
      const drawPublication = meta.drawPublication || null;
      if(drawPublication && (!Shared.componentLifecycle?.isCurrentOwnerDrawPublication?.(drawPublication, tab)
        || (meta.origin && meta.origin !== 'user'))) return null;
      if (authority.datasetId && !Number.isSafeInteger(authority.datasetRevision)) return null;
      const { config: _oldConfig, ...oldSource } = tab.payload || {};
      const { config: _nextConfig, ...nextSource } = nextPayload;
      if (serializePayloadSignature(oldSource) !== serializePayloadSignature(nextSource)) return null;
      // Preserve source identity; detach the proposed settings from the caller.
      const config = clonePayload(nextPayload.config);
      const configSignature = serializePayloadSignature(nextPayload.config);
      if (!config || !configSignature?.startsWith('{') || serializePayloadSignature(config) !== configSignature) return null;
      let layoutSnapshot = null;
      if (Object.hasOwn(meta, 'presentationLayout')) {
        const layout = meta.presentationLayout;
        if (layout !== null && (!isPlainSerializableObject(layout) || !serializePayloadSignature(layout)?.startsWith('{'))) return null;
        layoutSnapshot = prepareTabLayoutAssignment(tab, layout);
        if (!layoutSnapshot && serializePayloadSignature(layout) !== authority.layoutSignature) return null;
      }
      const commitMeta = { reason: meta.reason || 'presentation-change', origin: meta.origin || 'user' };
      const assignment = prepareTabPayloadAssignment(tab, { ...tab.payload, config }, { ...commitMeta, layoutSnapshot });
      if (!assignment?.changed) return null;
      const receipt = Object.freeze({ tabId: tab.id, payloadSignature: assignment.nextSignature,
        layoutSignature: layoutSnapshot?.nextSignature ?? authority.layoutSignature });
      preparedPresentations.set(receipt, { authority, tab, assignment, commitMeta, drawPublication });
      return receipt;
    } catch (error) {
      console.debug('Debug: presentation preparation refused', error);
      return null;
    }
  }

  function canPublishTabPresentation(receipt) {
    const entry = preparedPresentations.get(receipt);
    if (!entry || !workspaceState.tabs.includes(entry.tab) || workspaceState.activeTabId !== entry.tab.id) return false;
    const current = readPresentationAuthority(entry.tab);
    return Object.keys(entry.authority).every(key => Object.is(current[key], entry.authority[key]))
      && (!entry.drawPublication || Shared.componentLifecycle?.isCurrentOwnerDrawPublication?.(entry.drawPublication, entry.tab) === true);
  }

  function publishTabPresentation(receipt, projectAcceptedOwner) {
    if (!canPublishTabPresentation(receipt) || (projectAcceptedOwner !== undefined && typeof projectAcceptedOwner !== 'function')) return false;
    const { tab, assignment, commitMeta, drawPublication, authority } = preparedPresentations.get(receipt);
    preparedPresentations.delete(receipt);
    publishTabPayloadAssignment({ ...assignment, meta: { ...assignment.meta, projectAcceptedOwner } });
    const after = drawPublication ? readPresentationAuthority(tab) : null;
    const changed = finishTabPayloadCommit(tab, assignment.previousSignature, commitMeta);
    if(changed && after && after.userRevision === authority.userRevision
      && after.payload === assignment.payload && after.payloadSignature === receipt.payloadSignature
      && after.layoutSignature === receipt.layoutSignature){
      const expected = { ...after, userRevision: authority.userRevision + 1 };
      const current = readPresentationAuthority(tab);
      if(Object.keys(expected).every(key => Object.is(current[key], expected[key]))) {
        publishedDrawPresentations.set(receipt, { drawPublication, tab, expected });
      }
    }
    return changed;
  }

  // Only the prepared transaction bound to this exact draw may authorize its
  // revision transition. A later unrelated write cannot refresh the proof.
  function consumeDrawPresentation(receipt, drawPublication){
    const proof = publishedDrawPresentations.get(receipt);
    if(!proof || proof.drawPublication !== drawPublication || proof.tab !== drawPublication.tab
      || workspaceState.activeTabId !== proof.tab.id || !workspaceState.tabs.includes(proof.tab)) return false;
    publishedDrawPresentations.delete(receipt);
    const current = readPresentationAuthority(proof.tab);
    return Object.keys(proof.expected).every(key => Object.is(current[key], proof.expected[key]));
  }

  // A result publication is not a user edit. Capture the durable source
  // revision before the computation; the component still owns its numerical
  // context/generation guard. Never resolve a stale receipt by tab ID alone.
  function reconcileHeatmapDerivedOutput(tab, fields, source){
    if(!source || tab.linkedDatasetProjectionPending) return null;
    const table = Shared.hot?.getOwnedTable?.(tab);
    const manager = table && Shared.hot.getAttachedDataViewsManager(table);
    if(!manager || manager !== source.manager) return null;
    const stats = fields.stats;
    const { view, method, useAbsolute } = Shared.heatmapScaleModel.normalizeCorrelationSettings(tab.payload.config);
    if(stats && stats.type !== 'empty' && stats.type !== (view === 'values' ? 'values' : 'correlation')) return null;
    const graph = manager.serialize({includeData:true});
    const result = Shared.dataViewPersistence.reconcileComputedOutputGraph(tab.payload,graph,{
      computationKey: 'heatmap:correlation-matrix',
      transformType: 'heatmapCorrelationMatrix',
      expectOutput: stats?.type === 'correlation'
    },source);
    if(!result) return null;
    if(stats?.type === 'correlation'){
      const output = graph.views.find(entry => entry.computationKey === 'heatmap:correlation-matrix');
      const spec = output?.transformSpec;
      if(spec?.axis !== (view === 'corr-rows' ? 'rows' : 'columns')
        || spec.method !== method || spec.useAbsolute !== useAbsolute
        || spec.numericalVersion !== Shared.dataViewPersistence.HEATMAP_NUMERICAL_VERSION) return null;
    }
    return result;
  }

  const derivedResultPaths = Object.freeze({
    hist: Object.freeze([]),
    survival: Object.freeze(['stats', 'config.statsPanels']),
    heatmap: Object.freeze(['stats','config.statsPanelModel','renderModelCache']),
    venn: Object.freeze(['analysis.goResult','analysis.goFormatted','analysis.goOrganism',
      'analysis.goPerformed','analysis.stringSvg','analysis.stringEnrichment','analysis.stringPerformed']),
    roc: Object.freeze(['stats.compareResult','stats.analysisSignature','stats.statsPanelSignature',
      'stats.resultsModel','stats.reportModel','stats.singleCurveInference','stats.curveEstimates']),
    box: Object.freeze(['config.stats.deferredModel','config.stats.deferredContextSignature',
      'config.stats.deferredContextVersion','config.stats.deferredAutoShowSignificance','config.stats.tableModel',
      'config.stats.resultsModel','config.stats.reportModel','config.stats.report','config.stats.assumptions',
      'config.stats.annotationModel','config.stats.rowRandomMethodStale','config.stats.lastRunVersion',
      'config.stats.contextSignature','config.showSignificanceBars']),
    line: Object.freeze(['config.stats.panelModel','config.stats.resultsModel','config.stats.reportModel',
      'config.stats.lastRunVersion','config.stats.hasResults','config.stats.recomputeRequested',
      'config.stats.signature','config.stats.version','config.stats.ordinaryFitArchive','config.regression.seriesSummaries']),
    scatter: Object.freeze(['config.stats.resultsModel','config.stats.reportModel','config.stats.lastRunVersion',
      'config.stats.recomputeRequested','config.stats.contextSignature','config.stats.contextVersion',
      'config.stats.precomputedStats','config.stats.precomputedSignature','config.stats.ordinaryFitArchive',
      'config.regression.summary'])
  });
  function captureDerivedPublicationOwner(tabLike, { scope = 'all' } = {}) {
    const tab = resolveTab(tabLike);
    if (!tab || !workspaceState.tabs.includes(tab) || !Object.hasOwn(derivedResultPaths, tab.type)) return null;
    const revision = publicationRevision(tab, scope);
    if (revision === null) return null;
    const datasetId = tab.datasetId || null;
    const datasetRevision = datasetId ? linkedDatasetStore?.get(datasetId)?.revision : null;
    if (datasetId && !Number.isSafeInteger(datasetRevision)) return null;
    return Object.freeze({ tab, component: tab.type, scope, revision,
      lifetime: calculationAuthority(tab).lifetime,
      documentGeneration: workspaceState.documentGeneration, datasetId, datasetRevision });
  }

  function isDerivedPublicationOwnerLive(receipt) {
    if (!receipt || !Object.hasOwn(derivedResultPaths, receipt.component) || !workspaceState.tabs.includes(receipt.tab)) return false;
    const tab = receipt.tab;
    const authority = calculationAuthorities.get(tab);
    return tab.type === receipt.component && !!authority && !authority.retired && authority.lifetime === receipt.lifetime
      && receipt.documentGeneration === workspaceState.documentGeneration
      && (tab.datasetId || null) === receipt.datasetId
      && (!receipt.datasetId || linkedDatasetStore?.get(receipt.datasetId)?.revision === receipt.datasetRevision);
  }

  function isDerivedPublicationCurrent(receipt) {
    if (!isDerivedPublicationOwnerLive(receipt)) return false;
    const revision = publicationRevision(receipt.tab, receipt.scope);
    return revision !== null && revision === receipt.revision;
  }

  // Explicit output retirement (including a rejected archive admission) is
  // part of the same owner authority as an admitted report preference edit.
  // It cannot retire the independently valid fit or a different tab lifetime.
  function retireXYPredictionPublication(tab) {
    if (!workspaceState.tabs.includes(tab) || !['line','scatter'].includes(tab.type)) return false;
    advanceCalculationAuthority(tab,'report');
    return true;
  }

  async function settleDerivedPublicationOwner(receipt) {
    if (isDerivedPublicationOwnerLive(receipt)
      && calculationAuthorities.get(receipt.tab)?.pending) {
      await flushCanonicalUserMutationState();
    }
    return isDerivedPublicationCurrent(receipt);
  }

  function validateComputedOperations(receipt, meta, operations){
    if(receipt.component==='hist'){
      const [frequency]=operations;
      if(receipt.scope!=='all'||operations.length!==1||frequency.computationKey!=='hist:frequency-table'
        || frequency.transformType!==Shared.histFrequencyModel.HIST_FREQUENCY_TABLE_TRANSFORM) return null;
      return {prediction:null};
    }
    if(!['line','scatter'].includes(receipt.component)||!['xy-fit','xy-prediction'].includes(receipt.scope)) return null;
    const diagnosticTypes=new Map(receipt.component==='scatter'
      ? [['scatter:residuals','residuals'],['scatter:residual-qq','qq-residuals']]
      : receipt.component==='line' ? [['line:residuals','residuals']] : []);
    const predictionKey=receipt.component+':predictions';
    const prediction=operations.find(operation=>operation.computationKey===predictionKey);
    const resultReceipt=receipt.scope==='xy-fit'?meta.resultReceipt:receipt;
    if(prediction && (!['all','xy-prediction'].includes(resultReceipt?.scope)
      || resultReceipt.tab!==receipt.tab || !isDerivedPublicationCurrent(resultReceipt)
      || prediction.transformType!=='xy-predictions' || !prediction.resultId)) return null;
    const fitOperations=operations.filter(operation=>operation!==prediction);
    if(receipt.scope==='xy-fit' ? fitOperations.length!==diagnosticTypes.size
      : fitOperations.length!==0 || !prediction) return null;
    if(fitOperations.some(operation=>diagnosticTypes.get(operation.computationKey)!==operation.transformType)) return null;
    return {prediction,resultReceipt};
  }

  function reconcilePreparedPublication(receipt, meta){
    const tab=receipt.tab, prepared=meta.computedPublication;
    const table=Shared.hot?.getOwnedTable?.(tab);
    const manager=table&&Shared.hot.getAttachedDataViewsManager(table);
    if(!manager?.ownsPreparedComputedPublication?.(prepared)) return null;
    const operations=prepared.operations;
    const validated=validateComputedOperations(receipt,meta,operations);
    if(!validated) return null;
    const {prediction,resultReceipt}=validated;
    const persistence=Shared.dataViewPersistence;
    const graph=prepared.serialize({includeData:true});
    const before=manager.serialize({includeData:true});
    const raw=persistence.findRawView(before);
    if(!raw||!persistence.sameRawValues(raw.data,tab.payload.data)) return null;
    // Validate the pre-transaction graph against the canonical owner. The
    // prepared manager can then refresh only real downstream dependencies.
    // Unrelated transforms and independent output families are not writable.
    const keys=new Set(operations.map(operation=>operation.computationKey));
    const retained=records=>(records||[]).filter(view=>view.kind==='derived'&&!keys.has(view.computationKey));
    if(JSON.stringify(retained(before.views))!==JSON.stringify(retained(tab.payload.dataViews?.views))) return null;
    for(const operation of operations){
      const source=manager.getView(operation.sourceViewId);
      if(!source||source.revision!==operation.sourceRevision||persistence.isPresentationView(source)
        || !persistence.isViewLineageCurrent(before.views,source.id)) return null;
      const matches=graph.views.filter(view=>view.computationKey===operation.computationKey);
      if(!operation.resultId){if(matches.length) return null;continue;}
      const view=matches[0];
      if(matches.length!==1||view.id!==operation.resultId||view.sourceViewId!==source.id
        || view.sourceDatasetRevision!==source.revision||view.transformSpec?.type!==operation.transformType
        || view.transformSpec.runtimeOnly!==true||view.replayable===true||view.replayProof!=null
        || view.sourceDataStale===true||!persistence.isViewLineageCurrent(graph.views,view.id)
        || (operation===prediction ? !persistence.isPresentationView(view)
          : persistence.isPresentationView(view)
            || (receipt.component!=='hist'&&view.transformSpec.numericalVersion!==persistence.REGRESSION_RESIDUAL_VERSION))) return null;
    }
    if(!isDerivedPublicationCurrent(receipt)||!prepared.isCurrent()
      ||(prediction&&!isDerivedPublicationCurrent(resultReceipt))) return null;
    return graph;
  }

  function publishDerivedTabPayload(receipt, fields, meta = {}) {
    if (!isDerivedPublicationCurrent(receipt) || !fields || typeof fields !== 'object'
      || Array.isArray(fields)) return false;
    const tab = receipt.tab;
    const paths = Object.keys(fields);
    const xyScoped=receipt.scope==='xy-fit'||receipt.scope==='xy-prediction';
    if ((!paths.length && !meta.computedPublication) || paths.some(path => !derivedResultPaths[receipt.component].includes(path))
      || (xyScoped&&!meta.computedPublication)
      || (receipt.scope==='xy-fit'&&paths.length!==derivedResultPaths[receipt.component].length)
      || (receipt.scope === 'xy-prediction' && paths.length)) return false;
    if (!tab.payload || tab.payload.type !== receipt.component) return false;
    // Survival's descriptive panels and optional inference describe one calculation.
    if (receipt.component === 'survival' && paths.length !== derivedResultPaths.survival.length) return false;
    // Heatmap publishes the report and its computed topology as one bundle.
    // The existing terminal-result receipt contract remains unchanged.
    const computedOutput = receipt.component === 'heatmap'
      ? reconcileHeatmapDerivedOutput(tab, fields, meta.computedSource) : null;
    if(receipt.component === 'heatmap' && (!computedOutput || meta.computedPublication
      || paths.length !== derivedResultPaths.heatmap.length)) return false;

    // A user-requested Box calculation may automatically reveal significance
    // brackets on an ordinary graph. This is not general style-write authority.
    if (paths.includes('config.showSignificanceBars')
      && (receipt.component !== 'box' || fields['config.showSignificanceBars'] !== true
        || tab.prismBinding?.graphId || !Number.isSafeInteger(fields['config.stats.lastRunVersion'])
        || fields['config.stats.lastRunVersion'] <= 0
        || !fields['config.stats.contextSignature']
        || !(fields['config.stats.resultsModel'] || fields['config.stats.reportModel']))) return false;
    const next = clonePayload(tab.payload);
    if (!next) return false;
    for (const path of paths) {
      const parts = path.split('.');
      let parent = next;
      for (const part of parts.slice(0, -1)) {
        if (parent[part] == null) parent[part] = {};
        if (typeof parent[part] !== 'object' || Array.isArray(parent[part])) return false;
        parent = parent[part];
      }
      // Clone the published result; neither the worker nor runtime owner may
      // retain a mutable reference into the canonical archive payload.
      const cloned = clonePayload({ value: fields[path] });
      if (!cloned || !Object.hasOwn(cloned, 'value')) return false;
      // The absence of an eligible ordinary fit is an explicit retirement,
      // not a null archive or permission to retain a previous fit receipt.
      if (path === 'config.stats.ordinaryFitArchive' && cloned.value === null) delete parent[parts.at(-1)];
      else parent[parts.at(-1)] = cloned.value;
    }
    // Computed tables enter the same canonical owner transaction as the
    // accepted calculation. A previously mutated live graph is not a publication.
    if(meta.computedPublication){
      const graph=reconcilePreparedPublication(receipt,meta);
      if(!graph) return false;
      if(Shared.dataViewPersistence.shouldPersistDataViews(graph)){
        next.dataViews=graph;
        next.activeDataViewId=graph.activeViewId;
      }else{
        delete next.dataViews;
        delete next.activeDataViewId;
      }
    }
    if(computedOutput) Object.assign(next,computedOutput);
    if(!isDerivedPublicationCurrent(receipt)) return false;
    const reason = meta.reason || 'derived-result-publication';
    let accepted=false;
    const changed=assignTabPayload(tab,next,{reason,[acceptedDerivedPublication]:true,renderEquivalent:meta.renderEquivalent===true,
      acceptUnchanged:meta.acceptUnchanged===true,
      installAcceptedOwner(){
        if(meta.computedPublication&&!meta.computedPublication.publish({deferNotifications:true})){
          throw new Error('Prepared computed publication lost its owner graph.');
        }
        meta.installAcceptedOwner?.();
        if(xyScoped){
          Shared.componentLifecycle?.statsCalculation?.installAccepted?.(receipt.component,tab);
        }
        accepted=true;
      },
      projectAcceptedOwner(){
        meta.computedPublication?.notify();
        meta.projectAcceptedOwner?.();
      }
    });
    if(!accepted) return false;
    if(!changed) return meta.acceptUnchanged===true;
    // Do not flush dirty flags: this operation does not capture user controls
    // or layout. Advance the document revision for archive/recovery capture.
    markSessionDirty(reason, { tabId: tab.id, type: tab.type, origin: 'lifecycle', derivedPublication: true });
    return true;
  }

  function updateTabPayload(tabLike, updater, meta = {}) {
    const tab = resolveTab(tabLike);
    if (!tab || tab.isWelcome || !tab.type) {
      console.debug('Debug: updateTabPayload skipped', {
        tabId: typeof tabLike === 'string' ? tabLike : tabLike?.id || null,
        reason: 'missing-tab'
      });
      return false;
    }
    if (typeof updater !== 'function') {
      console.warn('updateTabPayload requires an updater function', { tabId: tab.id, type: tab.type || null });
      return false;
    }
    let nextPayload;
    try {
      const draft = clonePayload(tab.payload || null);
      const result = updater(draft, tab);
      nextPayload = typeof result === 'undefined' ? draft : result;
    } catch (err) {
      console.error('updateTabPayload updater error', { tabId: tab.id, type: tab.type || null, err });
      return false;
    }
    const changed = commitTabPayload(tab, nextPayload, meta);
    if (changed) {
      console.debug('Debug: updateTabPayload applied', {
        tabId: tab.id,
        type: tab.type || null,
        reason: meta.reason || 'update-tab-payload'
      });
    }
    return changed;
  }

  function persistUserModifiedTabState(tabLike, options = {}) {
    const tab = resolveTab(tabLike) || getActiveTab();
    if (!tab || tab.isWelcome || !tab.type) {
      return false;
    }
    const reason = normalizeReason(options.reason) || 'user-state-change';
    markTabUserModified(tab, reason, {
      origin: 'user',
      affectsPayload: options.affectsPayload !== false,
      captureCanonical: options.captureCanonical
    });
    return persistActiveTabState(tab, {
      ...options,
      reason
    });
  }

  function captureTabLayoutSnapshot(tabLike, options = {}) {
    const tab = resolveTab(tabLike);
    if (!tab || tab.isWelcome || !tab.type) {
      return null;
    }
    const reason = normalizeReason(options.reason) || 'user-layout-change';
    const layoutCapture = captureExactTabLayoutClone(tab, reason);
    const previousLayoutClone = clonePayload(tab.layoutState || null);
    const layoutClone = layoutCapture.captured ? layoutCapture.clone : previousLayoutClone;
    const previousSignature = tab.layoutSignature || serializePayloadSignature(tab.layoutState || null);
    const nextSignature = serializePayloadSignature(layoutClone);
    return {
      tab,
      layoutCapture,
      layoutClone,
      previousSignature,
      nextSignature,
      commit: !!(layoutCapture.captured && !layoutCapture.fallback && layoutCapture.clone)
    };
  }

  function commitUserModifiedTabLayoutSnapshot(snapshot) {
    if (!snapshot?.commit || !snapshot.tab) {
      return false;
    }
    const { tab, layoutClone, previousSignature, nextSignature } = snapshot;
    syncTabLayoutAspectStateFromClone(tab, layoutClone);
    tab.layoutState = layoutClone;
    tab.layoutSignature = nextSignature;
    const changed = previousSignature !== nextSignature;
    if (changed) {
      tab.layoutVersion = Number(tab.layoutVersion || 0) + 1;
    }
    tab.layoutDirty = false;
    tab.layoutDirtyReason = '';
    if (workspaceState.loadedWorkspaces && workspaceState.activeTabId === tab.id) {
      workspaceState.loadedWorkspaces[tab.id] = {
        tabId: tab.id,
        type: tab.type || null,
        payloadSignature: tab.payloadSignature,
        layoutSignature: tab.layoutSignature
      };
    }
    return changed;
  }


  // Prepare an explicit layout assignment without touching owner state.
  // The same snapshot publisher handles a layout-only or joint presentation.
  function prepareTabLayoutAssignment(tab, layout) {
    if (!tab || !workspaceState.tabs.includes(tab) || tab.isWelcome || !tab.type
      || (layout !== null && !isPlainSerializableObject(layout))) return null;
    const layoutClone = clonePayload(layout);
    if (layout !== null && !layoutClone) return null;
    const previousSignature = tab.layoutSignature || serializePayloadSignature(tab.layoutState || null);
    const nextSignature = serializePayloadSignature(layoutClone);
    if (previousSignature === nextSignature) return null;
    return {tab, layoutClone, previousSignature, nextSignature, commit: true};
  }

  // Commit an accepted owner layout without recapturing a different DOM.
  function commitTabLayout(tabLike, layout, meta = {}) {
    const tab = resolveTab(tabLike);
    const snapshot = prepareTabLayoutAssignment(tab, layout);
    if (!snapshot) return false;
    const reason = meta.reason || 'presentation-layout';
    markTabUserModified(tab, reason, {
      origin: 'user', affectsPayload: false, captureCanonical: false, markSessionDirty: false
    });
    commitUserModifiedTabLayoutSnapshot(snapshot);
    meta.installAcceptedOwner?.();
    markSessionDirty(tab.lastUserModifiedReason, {
      tabId: tab.id, type: tab.type, origin: 'user', affectsPayload: false, userRevisionAdvanced: true
    });
    return true;
  }

  function captureUserModifiedTabLayout(tabLike, options = {}) {
    const snapshot = captureTabLayoutSnapshot(tabLike, options);
    if (!snapshot?.commit) return { accepted: false, changed: false, layout: null };
    const changed = commitUserModifiedTabLayoutSnapshot(snapshot);
    return { accepted: true, changed, layout: snapshot.layoutClone };
  }

  function captureCanonicalOwnerState(tab, reason, origin) {
    if (!tab || tab.isWelcome || !tab.type || workspaceState.activeTabId !== tab.id) {
      return false;
    }
    const config = Main.components?.registry?.[tab.type];
    if (!config || typeof config.getPayload !== 'function') {
      return false;
    }
    let payload = null;
    try {
      payload = config.getPayload({
        tab,
        tabId: tab.id,
        type: tab.type,
        reason,
        origin,
        canonicalCapture: true
      });
    } catch (err) {
      console.debug('Debug: canonical owner payload capture skipped', {
        tabId: tab.id,
        type: tab.type,
        reason,
        message: err?.message || String(err)
      });
      return false;
    }
    if (!payload || payload.type !== tab.type) {
      return false;
    }
    const payloadClone = clonePayload(payload);
    if (!payloadClone) return false;
    const initializing = origin === 'lifecycle';
    const layoutSnapshot = captureTabLayoutSnapshot(tab, { reason });
    // A blank workspace acquires its first durable checkpoint from the
    // successfully hydrated owner, not from an unmounted default template.
    if (initializing && (tab.payload != null || tab.datasetId || !layoutSnapshot?.commit
      || workspaceState.activeTabId !== tab.id || !workspaceState.tabs.includes(tab))) return false;
    if (Shared.workspaceTabs?.captureSharedPayloadState) {
      Shared.workspaceTabs.captureSharedPayloadState(tab, tab.type, payloadClone, config, { reason });
    }
    if (initializing) return assignTabPayload(tab, payloadClone, { reason, allowClear: false, layoutSnapshot, [completedOwnerCapture]:true });
    const payloadChanged = assignTabPayload(tab, payloadClone, { reason, allowClear: false, [completedOwnerCapture]:true });
    const layoutChanged = commitUserModifiedTabLayoutSnapshot(layoutSnapshot);
    return payloadChanged || layoutChanged;
  }

  function captureCanonicalUserMutationState(tabLike, options = {}) {
    return captureCanonicalOwnerState(resolveTab(tabLike), normalizeReason(options.reason) || 'canonical-user-mutation', 'user');
  }

  function initializeCanonicalWorkspace(tab) {
    if (!tab || !workspaceState.tabs.includes(tab) || workspaceState.activeTabId !== tab.id
      || tab.isWelcome || !tab.type) return false;
    if (tab.payload != null) {
      // Some components establish the payload during hydration. Keep that
      // accepted source and settings; materialize only the missing layout.
      if (tab.layoutState != null && tab.layoutSignature) return true;
      const snapshot = captureTabLayoutSnapshot(tab, { reason: 'workspace-canonical-bootstrap' });
      if (!snapshot?.commit) return false;
      commitUserModifiedTabLayoutSnapshot(snapshot);
      return true;
    }
    if (tab.datasetId) return false;
    // Graph creation already owns the document/user revision. Initialization
    // only materializes its accepted baseline; it is not another user edit.
    return captureCanonicalOwnerState(tab, 'workspace-canonical-bootstrap', 'lifecycle');
  }

  function checkpointCanonicalUserMutation(tabLike, reason) {
    const owner = resolveTab(tabLike);
    if (!owner || owner.isWelcome || !owner.type || workspaceState.activeTabId !== owner.id) {
      return false;
    }

    const normalizedReason = normalizeReason(reason) || 'canonical-user-mutation';
    captureCanonicalUserMutationState(owner, { reason: normalizedReason });
    const documentState = window.Main?.documentState;
    const persistenceDetail = {
      tabId: owner.id,
      reason: normalizedReason
    };
    documentState?.persistCommittedRecoveryState?.(persistenceDetail);
    return true;
  }

  function captureCompletedWorkspaceMutation(target, reason) {
    const ownerTabId = resolveWorkspaceOwnerTabIdFromTarget(target);
    const owner = ownerTabId ? resolveTab(ownerTabId) : null;
    const componentKey = resolveWorkspaceComponentKeyFromTarget(target);
    if (!owner || owner.isWelcome || !componentKey || owner.type !== componentKey
      || workspaceState.activeTabId !== owner.id) {
      return false;
    }

    pendingCanonicalUserMutationTabs.delete(String(owner.id));
    return checkpointCanonicalUserMutation(owner, reason);
  }

  function inputWaitsForChange(target) {
    const tagName = String(target?.tagName || '').toUpperCase();
    if (tagName === 'SELECT') {
      return true;
    }
    if (tagName !== 'INPUT') {
      return false;
    }
    return INPUT_TYPES_WITH_CHANGE.has(String(target.type || 'text').toLowerCase());
  }

  // The document-level dirty listener runs in capture phase so it cannot miss
  // delegated controls. Its timer is only a fallback: the window-bubble listener
  // captures synchronously after ordinary target/document handlers. A native
  // select emits input before change, so its final value is captured on change.
  function queueCanonicalUserMutationCapture(tabLike, reason) {
    const tab = resolveTab(tabLike);
    const tabId = String(tab?.id || '').trim();
    if (!tab || tab.isWelcome || !tab.type || !tabId || workspaceState.activeTabId !== tabId) {
      return canonicalUserMutationCaptureTail;
    }
    pendingCanonicalUserMutationTabs.set(tabId, {
      tabId,
      reason: normalizeReason(reason) || 'canonical-user-mutation'
    });
    if (canonicalUserMutationCaptureScheduled) {
      return canonicalUserMutationCaptureTail;
    }
    canonicalUserMutationCaptureScheduled = true;
    canonicalUserMutationCaptureTail = canonicalUserMutationCaptureTail
      .catch(() => {})
      .then(() => new Promise(resolve => {
        setTimeout(resolve, 0);
      }))
      .then(() => {
        const pending = pendingCanonicalUserMutationTabs;
        pendingCanonicalUserMutationTabs = new Map();
        canonicalUserMutationCaptureScheduled = false;
        pending.forEach(entry => {
          const owner = resolveTab(entry.tabId);
          if (!owner || owner.isWelcome || workspaceState.activeTabId !== entry.tabId) {
            return;
          }
          checkpointCanonicalUserMutation(owner, entry.reason);
        });
      });
    return canonicalUserMutationCaptureTail;
  }

  function flushCanonicalUserMutationState() {
    return canonicalUserMutationCaptureTail.catch(() => {});
  }

  function getActiveTab() {
    const activeId = workspaceState.activeTabId || null;
    const tab = workspaceState.tabs.find(item => item.id === activeId) || null;
    if (!tab) {
      console.debug('Debug: session getActiveTab fallback', { activeId });
    }
    return tab;
  }

  function escapeRegExp(value) {
    return (value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function generateUniqueTabTitle(baseTitle, options = {}) {
    const excludeId = options.excludeTabId || null;
    const trimmedBase = (baseTitle || '').trim();
    const normalizedBase = trimmedBase || 'Workspace';
    const suffixMatch = normalizedBase.match(/^(.*\S)\s#(\d+)$/);
    const collisionBase = suffixMatch && suffixMatch[1]
      ? suffixMatch[1].trim()
      : normalizedBase;
    const pattern = new RegExp(`^${escapeRegExp(collisionBase)}(?:\\s#(\\d+))?$`);
    let highestIndex = 0;
    const collisions = [];
    workspaceState.tabs.forEach(tab => {
      if (!tab || (excludeId && tab.id === excludeId)) {
        return;
      }
      const title = (tab.title || '').trim();
      if (!title) {
        return;
      }
      const match = title.match(pattern);
      if (!match) {
        return;
      }
      const number = match[1] ? parseInt(match[1], 10) : 1;
      if (Number.isFinite(number) && number > highestIndex) {
        highestIndex = number;
      }
      collisions.push({ tabId: tab.id, title });
    });
    if (highestIndex === 0) {
      console.debug('Debug: session unique title computed', {
        baseTitle: normalizedBase,
        collisionBase,
        uniqueTitle: normalizedBase,
        excludeId,
        highestIndex,
        collisionCount: collisions.length
      });
      return normalizedBase;
    }
    const uniqueTitle = `${collisionBase} #${highestIndex + 1}`;
    console.debug('Debug: session unique title computed', {
      baseTitle: normalizedBase,
      collisionBase,
      uniqueTitle,
      excludeId,
      highestIndex,
      collisionCount: collisions.length
    });
    return uniqueTitle;
  }

  // Cancel work for the admitted owner closure, including inactive peers.
  // Never reuse an analysis receipt from before the accepted source revision.
  function invalidateSourceCalculations(entries) {
    const notifications = [];
    // Install invalidation for the entire owner closure before cancelling
    // jobs or projecting controls, both of which may invoke observers.
    for (const {member,previousPayload} of entries) {
      Shared.componentLifecycle?.statsCalculation?.sourceChanged(member, previousPayload, {
        deferNotification: callback => notifications.push(callback)
      });
    }
    return () => notifications.forEach(notify => notify());
  }

  function invalidateLinkedSourceWork(entries) {
    const notify = invalidateSourceCalculations(entries);
    for (const {member} of entries) {
      const component = window.Components?.[member.type];
      const workspace = Main.components?.registry?.[member.type];
      const scopes = new Set([component?.__asyncScope, component?.__drawAsyncScope,
        component?.__statsAsyncScope, workspace?.__asyncScope].filter(Boolean));
      scopes.forEach(scope => scope.cancelAllForTab(member.id, 'linked-source-changed'));
      Shared.jobs?.cancelForTab?.(member.id, 'linked-source-changed');
    }
    return notify;
  }

  function pendingLinkedOwner(tab, record) {
    const pending = pendingLinkedOwnerAssignments.get(tab);
    return pending && pending.record === record && pending.previousPayload === tab.payload
      && pending.previousBinding === tab.dataBindings[0] ? pending : null;
  }

  // A later observation-only revision may defer the matrix without
  // discarding metadata admitted by an earlier source edit. All consumers
  // of pending owner state must use the same prepared base.
  function pendingLinkedPayload(tab, pending) {
    return pending?.assignment?.payload || pending?.basePayload || tab.payload;
  }

  function projectLinkedOwnerPayload(member, payload, binding, record, stale, needsDataProjection = true) {
    const api = Shared.linkedDatasets;
    const projected = api.projectBinding(payload, binding, record);
    let next = api.projectPayload(projected.payload, record.cells, { binding: projected.binding, stale });
    const component = window.Components?.[member.type];
    if (needsDataProjection && !next.config?.inputData && component?.applyTablePayloadData) {
      next = component.applyTablePayloadData({ ...next, config: { ...next.config } }, next.data,
        { tab: member, reason: 'linked-source-prepare' }) || next;
    }
    return { payload: next, binding: projected.binding };
  }

  function prepareGroupedDependentAssignment(member, record, computation, { history, tableUi } = {}) {
    const api = Shared.linkedDatasets;
    const previousBinding = member.dataBindings[0];
    const computed = previousBinding.computed;
    const previousPayload = member.payload;
    let reductionTransform;
    if (JSON.stringify(computation.resultAxes) !== JSON.stringify(computed.resultAxes)) {
      if (!history) return null;
      reductionTransform = api.planGroupedResultRoleChange(previousPayload,computed.resultAxes,computation.resultAxes,
        tableUi,history.get(member.id));
      if (!reductionTransform) return null;
    }
    const binding = { ...previousBinding, computed: computation };
    const projected = projectLinkedOwnerPayload(member, reductionTransform?.payload || previousPayload, binding, record, true);
    const assignment = prepareTabPayloadAssignment(member, projected.payload,
      { reason: 'linked-source-publication', origin: 'workspace-dataset' });
    if (!assignment) return null;
    return { member, record, previousPayload, previousBinding, binding: projected.binding,
      assignment, reductionTransform, component: window.Components?.[member.type], immediate: true };
  }

  function groupedReductionDependents(tab) {
    const key = tab?.dataBindings?.[0]?.groupedReductionOwnerKey;
    return key ? linkedDatasetStore.members(tab.datasetId).filter(member =>
      member.dataBindings?.[0]?.computed?.version === 5
      && member.dataBindings[0].computed.sourceOwnerKey === key) : [];
  }

  function generatedReductionTitle(tab, source, computation, previousSourceTitle=source.title){
    const mode=tab.uiState?.groupedReductionTitleMode;
    if(mode==='authored') return null;
    if(mode!=='generated'){
      // Prior ordinary archives had no provenance flag. Only the exact
      // historical generated name (including allocator suffix) is eligible.
      if(tab.prismBinding) return null;
      const base=previousSourceTitle+' - '+tab.dataBindings[0].computed.title;
      if(!new RegExp('^'+escapeRegExp(base)+'(?: #\\d+)?$').test(tab.title)) return null;
    }
    return generateUniqueTabTitle(source.title+' - '+computation.title,{excludeTabId:tab.id});
  }

  function refreshGroupedReductionTitles(source, previousSourceTitle){
    for(const owner of groupedReductionDependents(source)){
      const title=generatedReductionTitle(owner,source,owner.dataBindings[0].computed,previousSourceTitle);
      if(title!==null){
        owner.title=title;
        owner.uiState={...owner.uiState,groupedReductionTitleMode:'generated'};
      }
    }
  }

  function resolveGroupedReductionSource(tab) {
    const computed=tab?.dataBindings?.[0]?.computed;
    if(tab?.type!=='heatmap'||computed?.version!==5||computed.kind!=='grouped-cell-reduction'
      ||tab.linkedDatasetProjectionPending===true||!workspaceState.tabs.includes(tab)) return null;
    const record=linkedDatasetStore.get(tab.datasetId);
    if(!record||record.revision!==computed.sourceRevision) return null;
    const owners=linkedDatasetStore.members(tab.datasetId).filter(member=>
      member.dataBindings?.[0]?.groupedReductionOwnerKey===computed.sourceOwnerKey);
    if(owners.length!==1||owners[0].linkedDatasetProjectionPending===true) return null;
    return {record,source:owners[0],computed};
  }

  function canEditGroupedReduction(tab) {
    return getActiveTab()===tab && !!resolveGroupedReductionSource(tab);
  }

  // Result-owner commands alter the scientific recipe, not the shared
  // observations. Reuse dependent preparation and linked publication so
  // the binding, matrix, view graph, caches and editor share one endpoint.
  function changeGroupedReduction(tab, changes) {
    const api=Shared.linkedDatasets, undo=Shared.undoManager;
    if(!canEditGroupedReduction(tab)||!undo) return false;
    const before=api.groupedReductionEndpoint(tab.dataBindings[0].computed);
    let after;
    try { after=api.editGroupedReductionEndpoint(before,changes); }
    catch { return false; }
    if(JSON.stringify(before)===JSON.stringify(after)) return false;
    const apply=(expected,endpoint,phase)=>{
      const context=resolveGroupedReductionSource(tab);
      if(!context||JSON.stringify(api.groupedReductionEndpoint(context.computed))!==JSON.stringify(expected)) return undo.BLOCKED;
      const {record,source}=context;
      const active=getActiveTab()===tab;
      const table=active?Shared.hot.getOwnedTable(tab):null;
      if(active&&!table?.prepareLinkedSourcePublication) return undo.BLOCKED;
      let entry;
      try{
        const sourceBinding=source.dataBindings[0];
        const proof=api.describeGroupedReduction(record,source.payload,sourceBinding.groupedReductionOwnerKey,
          sourceBinding.projection,endpoint);
        entry=prepareGroupedDependentAssignment(tab,record,proof);
        if(!entry) return undo.BLOCKED;
        entry.title=generatedReductionTitle(tab,source,proof);
        if(table){
          entry.editor=table.prepareLinkedSourcePublication(entry.assignment.payload,{
            reason:'grouped-reduction-recipe',source:'linked-dataset-history',computationChanged:true
          });
          if(!entry.editor) return undo.BLOCKED;
          entry.assignment=prepareTabPayloadAssignment(tab,entry.editor.payload,
            {reason:'grouped-reduction-recipe',origin:'workspace-dataset'});
        }
      }catch(error){
        console.debug('Debug: grouped reduction recipe admission refused',error);
        return undo.BLOCKED;
      }
      if(!entry.assignment||!entry.assignment.changed||linkedDatasetStore.get(record.id)!==record
        ||tab.payload!==entry.previousPayload||tab.dataBindings[0]!==entry.previousBinding
        ||(entry.editor&&!entry.editor.isCurrent())) return undo.BLOCKED;
      let notifyHistory;
      advanceDocumentRevision(tab);
      publishLinkedSourcePublication([entry],{changed:false,after:record,revision:record.revision},
        {policies:new Map(),beforeProjection:()=>{
          if(phase==='commit') undo.record({tabId:tab.id,scope:tab.type,label:'grouped-reduction-recipe',
            undo:()=>apply(after,before,'undo'),redo:()=>apply(before,after,'redo')},
          {deferNotification:notify=>{notifyHistory=notify;}});
        }},tab,table);
      markSessionDirty('grouped-reduction-recipe',{tabId:tab.id,origin:'user',userRevisionAdvanced:true});
      entry.editor?.notify();
      if(active) Shared.workspaceToolbar?.refreshGroupedReduction?.(tab);
      if(entry.title!==null) Main.tabs?.renderTabs?.();
      notifyHistory?.();
      return true;
    };
    return apply(before,after,'commit')===true;
  }

  // Archive readers must use the same admitted endpoint as tab activation.
  // Reading it must not activate an owner, publish it, or run its adapter
  // again. Direct lazy peers have no prepared metadata to recover.
  function readLinkedOwnerProjection(tab, record) {
    const pending = pendingLinkedOwner(tab, record);
    if (pending?.assignment) return { payload: pending.assignment.payload, binding: pending.binding };
    const stale = tab.linkedDatasetProjectionPending === true || tab.linkedDatasetRevision !== record.revision;
    if (stale && !pending) return projectLinkedOwnerPayload(tab, tab.payload, tab.dataBindings[0], record, true);
    const api = Shared.linkedDatasets;
    const projected = api.projectBinding(pendingLinkedPayload(tab, pending), pending?.binding || tab.dataBindings[0], record);
    return { payload: api.projectPayload(projected.payload, record.cells, { stale, binding: projected.binding }),
      binding: projected.binding };
  }

  function projectLinkedDatasetTab(tab) {
    if (!tab?.linkedDatasetProjectionPending || !tab.datasetId) return false;
    if (!linkedDatasetStore) throw new Error('Linked dataset store is unavailable.');
    const snapshot = linkedDatasetStore.get(tab.datasetId);
    const old = tab.payload;
    if (!old || !Array.isArray(old.data)) throw new Error('Missing linked tab payload during projection.');
    const pending = pendingLinkedOwner(tab, snapshot);
    pendingLinkedOwnerAssignments.delete(tab);
    if (pending?.assignment) {
      tab.dataBindings[0] = pending.binding;
      tab.linkedDatasetRevision = snapshot.revision;
      tab.linkedDatasetProjectionPending = false;
      publishTabPayloadAssignment(pending.assignment);
      return true;
    }
    const projected = pending
      ? { payload: Shared.linkedDatasets.projectPayload(pendingLinkedPayload(tab, pending), snapshot.cells, { stale: true, binding: pending.binding }),
        binding: pending.binding }
      : projectLinkedOwnerPayload(tab, old, tab.dataBindings[0], snapshot, true);
    tab.dataBindings[0] = projected.binding;
    tab.linkedDatasetRevision = snapshot.revision;
    tab.linkedDatasetProjectionPending = false;
    assignTabPayload(tab, projected.payload, { reason: 'linked-dataset-projection', origin: 'workspace-dataset' });
    return true;
  }

  function captureRecoveryTabState(tab) {
    if (!tab.datasetId) return { payload: tab.payload || null };
    const dataset = linkedDatasetStore.get(tab.datasetId);
    if (!dataset) throw new Error('Recovery references a missing linked dataset.');
    const pending = pendingLinkedOwner(tab, dataset);
    const admitted = pending?.assignment;
    const binding = pending?.binding || tab.dataBindings[0];
    return { datasetId: dataset.id, linkGroupId: tab.linkGroupId,
      dataBindings: pending ? [binding, ...tab.dataBindings.slice(1)] : tab.dataBindings,
      // Prepared metadata and descendants are already current. Direct lazy
      // projections still omit Raw and keep their original revision until
      // recovery can rebind the separately stored canonical matrix.
      linkedDatasetRevision: admitted ? dataset.revision : tab.linkedDatasetRevision,
      linkedDatasetProjectionPending: !admitted && tab.linkedDatasetProjectionPending === true,
      payload: Shared.linkedDatasets.projectPayload(pendingLinkedPayload(tab, pending), dataset.cells, {
        includeData: false, binding
      }) };
  }

  function ensureLinkedHistoryScope(datasetId) {
    if (!linkedHistoryScopes.has(datasetId)) {
      linkedHistoryScopes.set(datasetId, Shared.undoManager.registerSharedScope(datasetId, () => {
        const owners = new Set(linkedDatasetStore.members(datasetId).map(member => member.id));
        for (const owner of linkedHistoryAnchors.get(datasetId)?.keys() || []) {
          if (workspaceState.tabs.includes(owner)) owners.add(owner.id);
        }
        return [...owners];
      }));
    }
  }

  // Undoing a first link removes the canonical dataset, but the original
  // source must still be able to redo the promotion and subsequent edits.
  function retainLinkedHistoryScope(datasetId, owner) {
    let anchors = linkedHistoryAnchors.get(datasetId);
    if (!anchors) linkedHistoryAnchors.set(datasetId, anchors = new Map());
    anchors.set(owner, (anchors.get(owner) || 0) + 1);
    ensureLinkedHistoryScope(datasetId);
    let retained = true;
    return () => {
      if (!retained) return;
      retained = false;
      const count = anchors.get(owner) || 0;
      if (count > 1) anchors.set(owner, count - 1); else anchors.delete(owner);
      if (!anchors.size) linkedHistoryAnchors.delete(datasetId);
      pruneLinkedDatasets();
    };
  }

  function pruneLinkedDatasets() {
    linkedDatasetStore?.prune();
    for (const [id, release] of linkedHistoryScopes) {
      if (!linkedDatasetStore.get(id) && !linkedHistoryAnchors.has(id)) {
        linkedHistoryScopes.delete(id);
        release();
      }
    }
  }

  function getLinkedTableContext(instance) {
    if (!linkedDatasetStore || !instance) return null;
    const tabId = Shared.hot?.resolveTableTabId?.({ hotInstance: instance });
    const tab = tabId && workspaceState.tabs.find(item => item.id === tabId);
    if (!tab?.datasetId || !tab.linkGroupId || tab.dataBindings?.[0]?.computed) return null;
    const manager = Shared.hot.getAttachedDataViewsManager(instance);
    const analysisViewId = manager ? manager.getAnalysisViewId() : (tab.payload?.activeDataViewId || 'raw');
    if (analysisViewId !== 'raw') return null;
    const record = linkedDatasetStore.get(tab.datasetId);
    if (!record) throw new Error('A tab refers to a missing shared dataset.');
    return { tab, record };
  }

  // Import publishes one canonical Raw matrix and its source binding before
  // any graph-specific calculation. Spreadsheet capacity is not source data.
  function bindImportedSourceView(tab, spec) {
    const api = Shared.linkedDatasets;
    const rawProjection = spec.projection
      && !spec.computed && !api.isSummaryProjection(spec.projection);
    if (!rawProjection) return linkedDatasetStore.importView(tab, spec);
    const persistence = Shared.dataViewPersistence;
    const binding = linkedDatasetStore.prepareImportView(tab, spec);
    const primary = binding.primary;
    const table = Shared.hot.getOwnedTable(tab);
    const manager = table && Shared.hot.getAttachedDataViewsManager(table);
    const raw = manager?.getView('raw');
    if (!persistence.sameRawValues(primary, tab.payload?.data)
      || (manager && (!raw || !persistence.sameRawValues(primary, raw.data)))
      || (table && (!manager || manager.getActiveViewId() === 'raw')
        && !persistence.sameRawValues(primary, table.getSourceData()))) {
      throw new Error('Imported observations disagree with their canonical projection.');
    }
    // Prepare all dependent views before installing any source identity.
    // Publication uses the existing owner-payload acceptance callback.
    const prepared = manager?.prepareRawDataUpdate(primary);
    if (manager && (!prepared || !prepared.isCurrent())) {
      throw new Error('Imported Raw source is not available for publication.');
    }
    let next = { ...tab.payload, data: primary };
    if (manager) {
      const graph = prepared.serialize({ includeData: true });
      if (persistence.shouldPersistDataViews(graph)) {
        next.dataViews = graph;
        next.activeDataViewId = graph.activeViewId;
      } else {
        delete next.dataViews;
        delete next.activeDataViewId;
      }
    } else {
      next = persistence.bindCanonicalRawMatrix(next);
    }
    next = api.sourceAxes.withoutIndependent(next);
    const publish = () => {
      binding.publish();
      if (prepared && !prepared.publish()) {
        throw new Error('Imported Raw source changed before publication.');
      }
    };
    // Binding-only admission is legitimate when the payload is already
    // canonical. Do not manufacture a data revision to admit that identity.
    if (serializePayloadSignature(next) === serializePayloadSignature(tab.payload)) {
      publish();
    } else if (!commitTabPayload(tab, next, {
      reason: 'native-raw-source-admission', origin: 'import',
      sourceMutation: { kind: 'ownership' }, projectAcceptedOwner: publish
    })) {
      throw new Error('Imported Raw source publication was refused.');
    }
    return binding.record;
  }

  // An admitted linked owner can acquire a computed primary without a
  // second dataset or a component-specific grid path. Prepare the projection
  // before changing the binding; the import transaction owns rollback.
  function publishLinkedComputedPrimary(tab, computed) {
    if (!workspaceState.tabs.includes(tab) || getActiveTab() !== tab
      || !tab.datasetId || tab.dataBindings?.[0]?.computed || tab.linkedDatasetProjectionPending) {
      throw new Error('The computed primary owner is not ready.');
    }
    const table = Shared.hot?.getOwnedTable?.(tab);
    const manager = table && Shared.hot.getAttachedDataViewsManager(table);
    const source = linkedDatasetStore.get(tab.datasetId);
    if (!manager || !source) throw new Error('The computed primary source or its mounted DataViews owner is unavailable.');
    // The newly imported owner has live DataViews before its first payload
    // publication. Capture that exact owner, not a component-global snapshot.
    const dataViews = manager.serialize();
    if (!dataViews.views.some(view => view.id === 'raw')) throw new Error('The computed primary owner has no source view.');
    const binding = { ...tab.dataBindings[0], computed };
    const next = Shared.linkedDatasets.projectPayload({ ...tab.payload, dataViews,
      activeDataViewId: dataViews.activeViewId }, source.cells, { stale: true, binding });
    tab.dataBindings = [binding];
    assignTabPayload(tab, next, { reason: 'linked-computed-primary-import', origin: 'workspace-dataset' });
    projectLinkedDatasetTable(tab, table, next, { restoreTableMetadata: true, sourceProjection: true });
    if (manager.getView('raw')?.readOnly !== true) throw new Error('The computed primary was not published read-only.');
    return true;
  }

  function pendingLinkedSummaryTable(tab) {
    if (!tab?.datasetId) return null;
    const table = Shared.hot.getOwnedTable(tab);
    const pending = table && pendingLinkedSummaryTables.get(table);
    return pending?.owner === tab && pending.datasetId === tab.datasetId ? table : null;
  }

  // Before any component binding or DataViews capture, admit the committed
  // source to its retained editor. New editors are constructed from payload.
  function admitLinkedSummaryTable(tab) {
    const table = pendingLinkedSummaryTable(tab);
    if (!table) return true;
    const pending = pendingLinkedSummaryTables.get(table);
    const record = linkedDatasetStore.get(tab.datasetId);
    if (getActiveTab() !== tab || !record || tab.linkedDatasetProjectionPending
      || tab.linkedDatasetRevision !== record.revision || pending.revision !== record.revision) {
      throw new Error('Linked summary table requires the current canonical owner projection.');
    }
    projectLinkedDatasetTable(tab, table, tab.payload, { restoreTableMetadata: true, sourceProjection: true });
    return true;
  }

  function projectLinkedDatasetTable(tab, table, payload, { restoreTableMetadata = false, sourceProjection = false } = {}) {
    const pending = sourceProjection && pendingLinkedSummaryTable(tab) === table
      ? pendingLinkedSummaryTables.get(table) : null;
    const manager = Shared.hot.getAttachedDataViewsManager(table);
    if (restoreTableMetadata) Shared.hot?.setPayloadSyncSuppressed?.(table, true);
    try {
      const schema = payload.config?.inputData;
      const hasViews = !!(manager && payload.dataViews);
      const projectSource = () => {
        if (schema && JSON.stringify(table.getSummarySourceSchema?.()) !== JSON.stringify(schema)) {
          Shared.hot.validateOwnerSourcePayload(table, payload, tab.type);
        } else if ((!hasViews || schema) && table.loadData(payload.data, {
          source: 'linked-dataset-history', skipUndo: true, structureOperation: 'view-projection',
          ...(restoreTableMetadata ? { exclusions: payload.exclusions, filters: payload.filters } : {}) }) === false) {
          throw new Error('Linked table rejected its committed source projection.');
        }
      };
      // Typed DataViews expose terminal reports, not a switchable input
      // matrix. Their activation callbacks deliberately never load the grid.
      // Admit the committed typed input before replacing its result graph;
      // load hooks must not capture it into the previous Raw view.
      if (hasViews && schema) Shared.dataViews.withTableProjection(table, projectSource);
      else projectSource();
      if (hasViews) {
        manager.deserialize(payload.dataViews, { fallbackData: payload.data, sourceProjection });
      }
      if (restoreTableMetadata && (!manager || manager.getAnalysisViewId() === 'raw')) {
        table.applyExclusions?.(payload.exclusions, { silent: true, source: 'linked-dataset-history' });
        table.applyFilters?.(payload.filters, { schedule: false, reason: 'linked-dataset-history' });
        Shared.hot?.applyHotUiState?.(table, tab.uiState?.component?.table, { tabId: tab.id, reason: 'linked-dataset-history' });
      }
      if (pending) {
        const admitted = table.getSummarySourcePayload();
        if (pendingLinkedSummaryTables.get(table) !== pending
          || JSON.stringify(admitted?.schema) !== JSON.stringify(payload.config.inputData)
          || !Shared.dataViewPersistence.sameRawMatrix(admitted.matrix, payload.data)) {
          throw new Error('Linked summary table did not admit its committed source.');
        }
        pendingLinkedSummaryTables.delete(table);
      }
    } finally {
      if (restoreTableMetadata) Shared.hot?.setPayloadSyncSuppressed?.(table, false);
    }
  }

  // Permanent independent copy. Transfer source authority before publishing
  // the copied payload, and project the mounted active owner through the
  // existing table/DataViews boundary. Inactive owners hydrate on activation
  // from their changed payload signature; never touch their hidden grid.
  function linkedSourceDetachmentReason(tab){
    if(!workspaceState.tabs.includes(tab)||!tab.datasetId||!linkedDatasetStore.get(tab.datasetId)) return 'No linked source is available.';
    if(groupedReductionDependents(tab).length) return 'Detach or close the dependent grouped reductions first.';
    const computed=tab.dataBindings[0]?.computed;
    if(computed?.kind==='grouped-cell-reduction' && !Shared.linkedDatasets.canTransferGroupedMatrixRoles(tab.payload,computed)){
      return 'The saved label typography cannot be mapped to the physical matrix roles.';
    }
    return null;
  }

  function detachLinkedSource(tab) {
    if(linkedSourceDetachmentReason(tab)) return false;
    Shared.undoManager?.flushPendingTransactions('unlink-tab', { tabId: tab.id });
    projectLinkedDatasetTab(tab);
    if(linkedSourceDetachmentReason(tab)) return false;
    const record = linkedDatasetStore.get(tab.datasetId);
    const binding = tab.dataBindings[0];
    const previousPayload = tab.payload;
    const payload = Shared.linkedDatasets.sourceAxes.fromLinked(previousPayload, binding, record, { fork: true });
    const matrixTransfer=binding.computed?.kind==='grouped-cell-reduction';
    const xyOwner = ['scatter','line'].includes(tab.type);
    const predictionTransfer = xyOwner
      && (previousPayload.config?.[tab.type==='scatter'?'stats':'regression']?.predictionSettings
        || previousPayload.dataViews?.views?.some(view=>view.computationKey===tab.type+':predictions'));
    const fontTransfer = xyOwner && Shared.datasetPresentation.legendOccurrences.hasFonts(previousPayload.config?.fontStyles);
    const presentationTransfer = xyOwner && (previousPayload.config?.legendMembership
      || previousPayload.config?.legendText
      || fontTransfer
      || previousPayload.config?.prismDatasetPresentation?.some(record=>record.sourceDatasetId));
    const xyTransfer = predictionTransfer || presentationTransfer;
    const component = window.Components?.[tab.type];
    if (xyTransfer && typeof component?.applyXYSourceTransfer !== 'function') {
      throw new Error('XY source transfer requires the ordinary owner adapter.');
    }
    linkedDatasetStore.unlink(tab);
    // Native source authority does not transfer to an independent copy.
    tab.prismBinding = null;
    Shared.hot.setSourceIdentity(tab, Symbol('input-source'));
    assignTabPayload(tab, payload, { reason: 'unlink-tab', sourceMutation: { kind: 'ownership' } });
    Shared.undoManager?.discardOwnerTopology(tab.id);
    if(matrixTransfer){
      Shared.workspaceTabs.projectAcceptedFontStyles(tab,tab.payload.config.fontStyles||null);
      if(tab.uiState?.groupedReductionTitleMode){
        tab.uiState={...tab.uiState};
        delete tab.uiState.groupedReductionTitleMode;
      }
    }
    if (xyTransfer) component.applyXYSourceTransfer(tab,tab.payload,{predictionTransfer:!!predictionTransfer,fontTransfer:!!fontTransfer});
    if ((binding.computed || xyTransfer) && getActiveTab() === tab) {
      const table = Shared.hot.getOwnedTable(tab);
      if (table) projectLinkedDatasetTable(tab, table, tab.payload, { restoreTableMetadata: true });
    }
    if (predictionTransfer) Shared.componentLifecycle?.statsCalculation?.sourceChanged(tab,previousPayload);
    return true;
  }

  // Every structural source transaction (including history) prepares all
  // direct owners before publishing any source identity. The two axes compose
  // in inverse order on undo so detached cell metadata keeps its coordinates.
  function planLinkedSourceOwners(before, after, history, activeInstance, { reverse = false, localProjection, categorical, groupedRoles } = {}) {
    const api = Shared.linkedDatasets;
    const groupedConditions = categorical?.kind === 'grouped-conditions';
    const rowsChanged = !categorical && api.sourceAxisChanged(before, after, 'row');
    const columnsChanged = !!(categorical || groupedRoles) || api.sourceAxisChanged(before, after, 'column');
    if (rowsChanged && !canGrowLinkedRows(before.id)) return null;
    const active = getActiveTab();
    const plans = [];
    for (const member of linkedDatasetStore.members(before.id)) {
      const pending = pendingLinkedOwner(member, before);
      const binding = pending?.binding || member.dataBindings[0];
      const component = window.Components?.[member.type];
      // Shape-changing results are prepared from the admitted source owner
      // after direct owners, using their independent result-role transform.
      if (binding.computed?.version === 5) continue;
      if (columnsChanged && (binding.computed
        || typeof component?.planLinkedColumnTransform !== 'function'
        || typeof component?.applyLinkedColumnTransform !== 'function')) return null;
      // Computed primary views are projected, never edited. Mapped source
      // owners use the same preparation boundary as direct owners.
      if (binding.computed && !api.isSummaryProjection(binding.projection)) continue;
      const live = member.id === active?.id && activeInstance && !member.linkedDatasetProjectionPending
        && getLinkedTableContext(activeInstance)?.tab.id === member.id;
      let payload = live && !groupedRoles
        ? Main.components?.registry?.[member.type]?.getPayload?.({ tab: member, tabId: member.id,
          reason: 'linked-source-transform' }) || member.payload
        : pendingLinkedPayload(member, pending);
      if (!payload) return null;
      const summaryBinding = localProjection?.tabId === member.id
        ? { ...binding, projection: localProjection.projection } : binding;
      if (columnsChanged && binding.projection && !binding.computed) {
        payload = { ...payload, data: api.projectData(before.cells, summaryBinding.projection) };
      }
      const nativeCategoricalTransform = categorical
        && (api.isSummaryProjection(binding.projection) || groupedConditions);
      const nativeRawXYReorder = columnsChanged && !rowsChanged && !binding.projection && !binding.computed
        && api.isColumnPermutation(before.columnIds, after.columnIds)
        && ['line', 'scatter'].includes(member.type) && !payload.config?.inputData
        && payload.config?.viewMode !== '3d';
      const rawXYProjection = columnsChanged && !categorical && !rowsChanged && !!summaryBinding.projection
        && !api.isSummaryProjection(summaryBinding.projection) && !binding.computed
        && api.isColumnPermutation(before.columnIds, after.columnIds)
        && ['line', 'scatter'].includes(member.type) && !payload.config?.inputData
        && api.projectRawXYColumnReorder(payload, summaryBinding, before, after, history.columns.get(member.id));
      const summaryXYReorder = columnsChanged && !categorical && !rowsChanged && !!summaryBinding.projection
        && api.isSummaryProjection(summaryBinding.projection)
        && api.isColumnPermutation(before.columnIds, after.columnIds)
        && component?.supportsLinkedSummaryAxisTransform?.(payload, { preserveObservationRows: true })
        && api.projectXYSeriesColumnReorder(payload, summaryBinding, before, after,
          history.columns.get(member.id));
      if (columnsChanged && member.prismBinding && !nativeCategoricalTransform
        && !nativeRawXYReorder && !rawXYProjection && !summaryXYReorder) return null;
      if (categorical) {
        if (payload.dataViews?.views?.some(view => view.id !== 'raw' && view.kind !== 'raw')) return null;
        if (live) payload = api.withOwnerSourceMetadata(payload, activeInstance.exportExclusions?.() || payload.exclusions);
        const project = (source,detached) => {
          const projected = groupedConditions ? api.projectGroupedConditions(source,binding,before,after,detached)
            : api.projectSummaryAxes(source,binding,before,after,detached,categorical.selections?.get(member.id));
          if (!projected) return null;
          const transform = projected.transform;
          const exclusions = transform.exclusions(source.exclusions);
          const planned = component.planLinkedColumnTransform(source,transform,projected.payload.data,exclusions,projected);
          return planned && {payload:api.withOwnerSourceMetadata(planned,exclusions,transform.filters(source.filters)),
            binding:projected.binding,transform,detached:transform.detached};
        };
        const projected = project(payload,history.columns.get(member.id));
        if (!projected) return null;
        const {transform} = projected;
        const installPresentationHistory = Shared.undoManager.presentation.prepareSourceRebase(member,history,payload,project);
        if (!installPresentationHistory) return null;
        const tableUi = live ? Shared.hot?.captureHotUiState?.(activeInstance) : member.uiState?.component?.table;
        plans.push({ member, component, binding: projected.binding,
          payload: api.projectPayload(projected.payload,
            after.cells, { stale: true, binding: projected.binding }),
          tableUi: transform.table(tableUi), columnDetached: transform.detached,installPresentationHistory });
        continue;
      }
      if (binding.projection) {
        const candidateBinding = summaryBinding;
        if (columnsChanged) {
          if (rowsChanged || payload.dataViews?.views?.some(view => view.id !== 'raw' && view.kind !== 'raw')
            || !api.isColumnPermutation(before.columnIds, after.columnIds)
            || (api.isSummaryProjection(candidateBinding.projection) ? !summaryXYReorder : !rawXYProjection)) return null;
          if (live) payload = api.withOwnerSourceMetadata(payload, activeInstance.exportExclusions?.() || payload.exclusions);
          const project = (source, detached) => {
            const projected = api.isSummaryProjection(candidateBinding.projection)
              ? api.projectXYSeriesColumnReorder(source, candidateBinding, before, after, detached)
              : api.projectRawXYColumnReorder(source, candidateBinding, before, after, detached);
            if (!projected) return null;
            const transform = projected.transform;
            const exclusions = transform.exclusions(source.exclusions);
            const planned = component.planLinkedColumnTransform(source, projected.ownerTransform || transform,
              projected.payload.data, exclusions, projected);
            return planned && { payload: api.withOwnerSourceMetadata(planned, exclusions,
              transform.filters(source.filters)), binding: projected.binding, transform, detached: transform.detached };
          };
          const projected = project(payload, history.columns.get(member.id));
          if (!projected) return null;
          const installPresentationHistory = Shared.undoManager.presentation.prepareSourceRebase(member, history, payload, project);
          if (!installPresentationHistory) return null;
          const { transform } = projected;
          const tableUi = live ? Shared.hot?.captureHotUiState?.(activeInstance) : member.uiState?.component?.table;
          plans.push({ member, component, binding: projected.binding,
            payload: api.projectPayload(projected.payload, after.cells, { stale: true, binding: projected.binding }),
            tableUi: transform.table(tableUi), columnDetached: transform.detached, installPresentationHistory });
          continue;
        }
        if (live) payload = api.withOwnerSourceMetadata(payload, activeInstance.exportExclusions?.() || payload.exclusions);
        const projected = api.projectBinding(payload, candidateBinding, after);
        // Validate the new coordinate mapping before publishing the source.
        api.projectData(after.cells, projected.binding.projection);
        const saved = history.rows.get(member.id) || {};
        const oldKeys = api.projectionRowKeys(binding.projection);
        const newKeys = api.projectionRowKeys(projected.binding.projection);
        const rowPlan = component?.planLinkedRowTransform?.(member, projected.payload, oldKeys, newKeys, saved.component);
        if (component?.planLinkedRowTransform && !rowPlan) return null;
        const tableUi = live ? Shared.hot?.captureHotUiState?.(activeInstance) : member.uiState?.component?.table;
        plans.push({ member, component, binding: projected.binding,
          payload: api.withOwnerSourceMetadata(rowPlan?.payload || projected.payload, projected.payload.exclusions),
          tableUi, rowPlan, rowDetached: { component: rowPlan?.detached } });
        continue;
      }
      if (columnsChanged && payload.dataViews?.views?.some(view => view.id !== 'raw' && view.kind !== 'raw')) return null;
      let tableUi = live ? Shared.hot?.captureHotUiState?.(activeInstance) : member.uiState?.component?.table;
      let rowPlan = null, rowDetached = null, columnDetached = null, installPresentationHistory;
      if (live && (rowsChanged || columnsChanged)) payload = api.withOwnerSourceMetadata(payload,
        activeInstance.exportExclusions?.() || payload.exclusions);
      const planRows = () => {
        if (!rowsChanged) return true;
        const saved = history.rows.get(member.id) || {};
        const result = api.remapRowExclusions(payload.exclusions, before.rowIds, after.rowIds, saved.exclusions);
        rowPlan = component?.planLinkedRowTransform?.(member, payload, before.rowIds, after.rowIds, saved.component);
        if (component?.planLinkedRowTransform && !rowPlan) return false;
        payload = api.withOwnerSourceMetadata(rowPlan?.payload || payload, result.exclusions);
        rowDetached = { exclusions: result.detached, component: rowPlan?.detached };
        return true;
      };
      const planColumns = () => {
        if (!columnsChanged) return true;
        // The live editor may already display the candidate matrix. Old
        // headers and populated slots must come from the pre-edit source.
        const roleChange = groupedRoles && { before, after,
          from:groupedRoles[reverse?'after':'before'],to:groupedRoles[reverse?'before':'after'] };
        if(roleChange && member.type !== 'box') return false;
        const project = (source,detached) => {
          const transform = api.columnIdentityTransform(before.columnIds,after.columnIds,detached);
          const exclusions = transform.exclusions(source.exclusions);
          const filters = transform.filters(source.filters);
          const planned = component.planLinkedColumnTransform({...source,data:before.cells},transform,after.cells,exclusions,null,roleChange);
          return planned && {payload:api.withOwnerSourceMetadata(planned,exclusions,filters),transform,detached:transform.detached};
        };
        const projected = project(payload,history.columns.get(member.id));
        if (!projected) return false;
        installPresentationHistory = Shared.undoManager.presentation.prepareSourceRebase(member,history,payload,project);
        if (!installPresentationHistory) return false;
        const {transform} = projected;
        payload = projected.payload;
        tableUi = transform.table(tableUi);
        columnDetached = transform.detached;
        return true;
      };
      if (!(reverse ? planColumns() && planRows() : planRows() && planColumns())) return null;
      if (columnsChanged) payload = api.projectPayload(payload, after.cells, { stale: true, binding });
      plans.push({ member, component, payload, tableUi, rowPlan, rowDetached, columnDetached,installPresentationHistory });
    }
    return { plans, rowsChanged, columnsChanged, groupedRoles:!!groupedRoles || groupedConditions };
  }

  function planLinkedSourcePolicies(before, after, plan, origin, source, localProjection) {
    const policies = new Map();
    for (const member of linkedDatasetStore.members(before.id)) {
      const component = window.Components?.[member.type];
      if (!component?.resolveTableSourceDefaults) continue;
      const owner = plan?.plans.find(item => item.member === member);
      const pending = pendingLinkedOwner(member, before);
      const previousBinding = pending?.binding || member.dataBindings[0];
      const previousPayload = pendingLinkedPayload(member, pending);
      let binding = owner?.binding || previousBinding;
      if (localProjection?.tabId === member.id && !owner?.binding) {
        binding = { ...binding, projection: localProjection.projection };
      }
      // Reduction policies must inspect the reduced candidate, which is
      // available only after the actual source owner has been prepared.
      if (binding.computed?.version === 5) continue;
      const payload = owner?.payload || previousPayload;
      // Row/column plans address a specific source revision. Project each
      // endpoint using its own binding: an appended observation does not
      // exist in the previous matrix and a deleted row can change ordinals.
      const matrix = (endpoint, endpointBinding, record) => endpointBinding.projection || endpointBinding.computed
        ? Shared.linkedDatasets.projectPayload(endpoint, record.cells, { binding: endpointBinding }).data : record.cells;
      const candidate = { ...payload, data: matrix(payload, binding, after) };
      const delta = component.resolveTableSourceDefaults(candidate,
        { tab: member, source: member === origin ? source : 'linked-edit', previousData: matrix(previousPayload, previousBinding, before),
          sourceEvidence:member.type==='roc' ? Shared.linkedDatasets.sourceAxes.resolveOwner(candidate,binding,after) : undefined,
          previousEvidence:member.type==='roc' ? Shared.linkedDatasets.sourceAxes.resolveOwner(previousPayload,
            previousBinding,before) : undefined });
      if (delta) policies.set(member, delta);
    }
    return policies;
  }

  function prepareLinkedSourceStructure(before, after, instance, localProjection, categorical, groupedRoles) {
    const api = Shared.linkedDatasets;
    if (!groupedRoles && !api.sourceAxisChanged(before, after, 'row') && !api.sourceAxisChanged(before, after, 'column')) return {};
    const history = { rows: new Map(), columns: new Map(), reductions: new Map() };
    const plan = planLinkedSourceOwners(before, after, history, instance, { localProjection, categorical, groupedRoles });
    return plan ? { plan, history } : null;
  }

  // Extend the source store's existing preparation gate to the complete
  // owner closure. Inactive owners retain their prepared payload receipt,
  // not a mounted editor or an independently accepted source mutation.
  function prepareLinkedSourcePublication(before, after, prepared, origin, localProjection, prepareOrigin, direction = null) {
    const api = Shared.linkedDatasets;
    const labelsChanged = !api.sourceAxisChanged(before, after, 'column')
      && before.cells[0] !== after.cells[0]
      && JSON.stringify(before.cells[0]) !== JSON.stringify(after.cells[0]);
    const activeAtStart = getActiveTab();
    const members = linkedDatasetStore.members(before.id);
    const affected = before === after ? members.filter(member => member.id === localProjection?.tabId) : members;
    const entries = [];
    for (const member of affected) {
      const structural = prepared.plan?.plans.find(item => item.member === member);
      const previousPayload = member.payload;
      const previousBinding = member.dataBindings[0];
      const pending = pendingLinkedOwner(member, before);
      let payload = structural?.payload || pendingLinkedPayload(member, pending);
      let binding = structural?.binding || pending?.binding || previousBinding;
      if (binding.computed?.version === 5) continue;
      if (localProjection?.tabId === member.id && !structural?.binding) binding = { ...binding, projection: localProjection.projection };
      const component = window.Components?.[member.type];
      const policy = prepared.policies.get(member);
      // Direct identity projections have no dependent admission work. Retain
      // the canonical immutable revision instead of copying and hashing a
      // dense matrix for every inactive peer on each keystroke.
      const needsDataProjection = !!component?.applyTablePayloadData
        && (structural || binding.projection || binding.computed || after.schema
          || component.requiresTablePayloadDataProjection?.(payload,{tab:member,before,after}) !== false);
      if(member !== origin && !structural && !policy && !(labelsChanged && component?.describeLinkedSourceLabels)
        && before !== after && !binding.projection && !binding.computed && !binding.groupedReductionOwnerKey
        && !after.schema && !needsDataProjection && !payload.dataViews?.views?.some(view=>view.id !== 'raw' && view.kind !== 'raw')) {
        entries.push({ member, record: after, previousPayload, previousBinding, binding, immediate:false,
          basePayload:payload === previousPayload ? undefined : payload });
        continue;
      }
      const projected = projectLinkedOwnerPayload(member, payload, binding, after,
        member !== origin && !(structural && prepared.plan.columnsChanged), needsDataProjection);
      const sourceLabels = labelsChanged && component?.applyLinkedSourceLabels
        ? api.planXYOwnerSourceLabels(
          api.projectPayload(pendingLinkedPayload(member, pending), before.cells,
            { binding: pending?.binding || previousBinding }),
          projected.payload, pending?.binding || previousBinding, projected.binding, before, after,
          component.describeLinkedSourceLabels)
        : null;
      binding = projected.binding;
      payload = sourceLabels || projected.payload;
      if (policy) payload = withSourcePolicy(payload, policy, direction);
      const editor = member === origin && prepareOrigin
        ? prepareOrigin(payload,{restoreMetadata:!!structural,tableUi:structural?.tableUi}) : null;
      if (member === origin && prepareOrigin && !editor) return null;
      if (editor) payload = editor.payload;
      const assignment = prepareTabPayloadAssignment(member, payload, {
        reason: 'linked-source-publication', origin: 'workspace-dataset'
      });
      if (!assignment) return null;
      entries.push({ member, record: after, previousPayload, previousBinding, binding, assignment, editor, structural, component,
        sourceLabels: !!sourceLabels,
        immediate:!!editor || !!structural || !!policy || !!sourceLabels || !!binding.groupedReductionOwnerKey
          || localProjection?.tabId === member.id || before === after });
    }
    // Prepare the result against the admitted source-owner endpoint, not
    // against another graph of the same matrix or the previous mask.
    for (const member of members) {
      const previousBinding = member.dataBindings[0];
      const computed = previousBinding.computed;
      if (computed?.version !== 5) continue;
      const owners = entries.filter(entry => entry.binding.groupedReductionOwnerKey === computed.sourceOwnerKey);
      if (before === after && !owners.length) continue;
      if (owners.length !== 1 || !owners[0].assignment || owners[0].binding.computed) return null;
      const source = owners[0];
      const proof = api.describeGroupedReduction(after, source.assignment.payload,
        computed.sourceOwnerKey, source.binding.projection, computed);
      const tableUi = member === origin && prepareOrigin
        ? Shared.hot.captureHotUiState(Shared.hot.getOwnedTable(member)) : member.uiState?.component?.table;
      const entry = prepareGroupedDependentAssignment(member, after, proof,
        {history:prepared.history?.reductions,tableUi});
      if (!entry) return null;
      if (member === origin && prepareOrigin) {
        entry.editor = prepareOrigin(entry.assignment.payload, { sourceProjection: true, restoreMetadata: true,
          tableUi:entry.reductionTransform?.tableUi });
        if (!entry.editor) return null;
        entry.assignment = prepareTabPayloadAssignment(member, entry.editor.payload,
          { reason: 'linked-source-publication', origin: 'workspace-dataset' });
        if (!entry.assignment) return null;
      }
      entries.push(entry);
    }
    const currentMembers = linkedDatasetStore.members(before.id);
    if (getActiveTab() !== activeAtStart || currentMembers.length !== members.length
      || members.some((member,index)=>currentMembers[index] !== member)
      || entries.some(entry =>
        entry.member.payload !== entry.previousPayload || entry.member.dataBindings[0] !== entry.previousBinding
        || (entry.editor && !entry.editor.isCurrent()))) return null;
    return entries;
  }

  function publishLinkedSourcePublication(entries, transaction, prepared, origin, instance) {
    const { plan, history, policies } = prepared;
    const installed = [];
    for (const entry of entries) {
      const { member, structural, binding } = entry;
      if (entry.reductionTransform) {
        history.reductions.set(member.id,entry.reductionTransform.detached);
        if (entry.reductionTransform.tableUi) member.uiState = {...member.uiState,
          component:{...member.uiState?.component,table:entry.reductionTransform.tableUi}};
      }
      if (structural && history) {
        if (plan.rowsChanged) history.rows.set(member.id, structural.rowDetached);
        if (plan.columnsChanged) history.columns.set(member.id, structural.columnDetached);
        structural.installPresentationHistory?.();
        if (structural.tableUi) member.uiState = { ...member.uiState,
          component: { ...member.uiState?.component, table: structural.tableUi } };
      }
      if (entry.immediate) {
        if(entry.title!=null){
          member.title=entry.title;
          member.uiState={...member.uiState,groupedReductionTitleMode:'generated'};
        }
        member.dataBindings[0] = binding;
        member.linkedDatasetRevision = transaction.revision;
        member.linkedDatasetProjectionPending = false;
        pendingLinkedOwnerAssignments.delete(member);
      } else {
        member.linkedDatasetProjectionPending = true;
        pendingLinkedOwnerAssignments.set(member, entry);
      }
      if (transaction.changed) {
        if (member !== origin && Shared.linkedDatasets.isSummaryProjection(binding.projection)) {
          const table = Shared.hot.getOwnedTable(member);
          if (table) pendingLinkedSummaryTables.set(table, { owner: member, datasetId: transaction.after.id, revision: transaction.revision });
        }
        clearTabRenderCache(member, { reason: 'linked-source-changed' });
        clearTabArchiveRenderCache(member, { reason: 'linked-source-changed' });
      }
    }
    // Install every immediate endpoint before any owner/editor callbacks.
    // Lazy peers have a prepared receipt for this exact source revision.
    for (const entry of entries) if(entry.immediate) installed.push(installTabPayloadAssignment(entry.assignment));
    for (const entry of entries) if(entry.immediate && policies.has(entry.member)){
      entry.component?.installTableSourceDefaults?.(entry.member);
    }
    const activeEntry = entries.find(entry=>entry.editor);
    activeEntry?.editor.installViews?.();
    prepared.beforeProjection?.();
    for (const entry of entries) if(entry.reductionTransform && entry.immediate
      && JSON.stringify(entry.previousPayload.config.fontStyles)!==JSON.stringify(entry.assignment.payload.config.fontStyles)){
      Shared.workspaceTabs.projectAcceptedFontStyles(entry.member,entry.assignment.payload.config.fontStyles||null);
    }
    const notifyScientificInvalidation = invalidateLinkedSourceWork(entries);
    if (activeEntry) {
      activeEntry.editor.publish();
      activeEntry.component?.projectTableSourcePayload?.(activeEntry.member, instance);
    }
    for (const entry of entries) {
      const { member, assignment, component, structural } = entry;
      if (!entry.immediate) continue;
      if (policies.has(member)) component?.projectTableSourceDefaults?.(member);
      if (entry.sourceLabels) component.applyLinkedSourceLabels(member, assignment.payload);
      if (plan?.columnsChanged && structural) component.applyLinkedColumnTransform(member, assignment.payload,{groupedRoles:plan.groupedRoles});
      if (structural?.rowPlan) component.applyLinkedRowTransform(member, structural.rowPlan);
    }
    notifyScientificInvalidation();
    installed.forEach(finishTabPayloadAssignment);
    if (transaction.changed) {
      for (const {member} of entries) {
        if (member === origin) continue;
        Main.previews?.clearTabPreview?.(member, { reason: 'linked-source-changed' });
        member.previewMarkup = null;
        member.previewSignature = null;
      }
    }
  }

  // The store builds and validates the immutable candidate first. Owner
  // planning is the commit gate for every workspace source mutation.
  function transactLinkedSource(tab, record, operation, mutation, instance, reason, source,
    { localChanges = [], localProjection, categorical, prepareOrigin, clipboardCut, groupedRoles } = {}) {
    if (!prepareOrigin && instance?.prepareLinkedSourcePublication) prepareOrigin = (payload, context) =>
      instance.prepareLinkedSourcePublication(payload,{...context,reason,source});
    if (!prepareOrigin || getActiveTab() !== tab) return null;
    let prepared;
    const transaction = linkedDatasetStore[operation]({ datasetId: record.id, expectedRevision: record.revision,
      originTabId: tab.id, ...mutation, prepare(before, after) {
        try {
          prepared = prepareLinkedSourceStructure(before, after, instance, localProjection,
            categorical ? { kind:categorical.kind,selections: categorical.selections?.after } : null,groupedRoles);
          if (prepared?.plan && getActiveTab()?.id !== tab.id) return false;
          if (prepared) {
            prepared.policies = planLinkedSourcePolicies(before, after, prepared.plan, tab, source, localProjection);
            prepared.publication = prepareLinkedSourcePublication(before, after, prepared, tab, localProjection, prepareOrigin);
            if (!prepared.publication) return false;
          }
          return !!prepared;
        } catch (error) {
          console.debug('Debug: linked source publication refused', error);
          return false;
        }
      } });
    if (transaction.blocked) return null;
    if (!transaction.changed && localChanges.length) {
      prepared = { policies: new Map() };
      try { prepared.publication = prepareLinkedSourcePublication(record, record, prepared, tab, localProjection, prepareOrigin); }
      catch (error) { console.debug('Debug: local source publication refused', error); return null; }
      if (!prepared.publication) return null;
    }
    if (prepared?.publication) {
      publishLinkedSourcePublication(prepared.publication, { ...transaction, after: transaction.after || record }, prepared, tab, instance);
      let cutReceipt;
      if (transaction.changed) cutReceipt = recordLinkedDatasetTransaction(tab, transaction, reason, source,
        prepared.policies, localChanges, prepared.history, categorical, clipboardCut, prepared.publication,groupedRoles);
      else if(localChanges.length) recordLocalSourceTransaction(tab, record.id, localChanges);
      prepared.publication.find(entry => entry.editor)?.editor.notify?.();
      return { changed: transaction.changed, reprojected: true, ...(cutReceipt ? {clipboardCut:cutReceipt} : {}) };
    }
    return { changed: false, reprojected: false };
  }

  function replaceLinkedSource(tab, record, replacement, instance, reason, source, prepareOrigin, clipboardCut) {
    return transactLinkedSource(tab, record, 'replace', replacement, instance, reason, source, { prepareOrigin, clipboardCut });
  }

  function changeLinkedGroupedDimensions(tab, table, span) {
    if(getActiveTab()!==tab || !tab?.datasetId || tab.linkedDatasetProjectionPending
      || Shared.hot.getOwnedTable(tab)!==table || tab.dataBindings?.[0]?.computed
      || tab.dataBindings?.[0]?.projection) return false;
    const record = linkedDatasetStore.get(tab.datasetId);
    const prepared = window.Components?.[tab.type]?.prepareLinkedGroupedDimensions?.(tab.payload,record,span);
    if(!prepared) return false;
    const {groupedRoles,...replacement}=prepared;
    return transactLinkedSource(tab,record,'replace',replacement,table,'linked-grouped-dimensions',
      'grouped-replicates',{groupedRoles})?.changed===true;
  }

  function linkedSummaryAxisContext(instance, column, axis, action) {
    const context = getLinkedTableContext(instance);
    if (!context || getActiveTab()?.id !== context.tab.id || context.tab.linkedDatasetProjectionPending) return null;
    const { tab, record } = context;
    const members = linkedDatasetStore.members(record.id);
    if (axis === 'condition' && tab.type === 'box' && !tab.payload.config?.inputData) {
      const api = Shared.linkedDatasets;
      const layouts = new Map();
      for (const member of members) {
        const binding = member.dataBindings?.[0];
        if (binding?.computed?.version === 5) continue;
        const pending = pendingLinkedOwner(member,record);
        const payload = pendingLinkedPayload(member,pending);
        const layout = api.describeProjectedGroupedConditions(payload,pending?.binding || binding,record);
        if (!layout || !window.Components?.[member.type]?.supportsLinkedProjectedGroupedConditions?.(payload,layout)) return null;
        layouts.set(member.id,layout);
      }
      const layout = layouts.get(tab.id);
      if (!layout || !Number.isSafeInteger(column) || column < 0 || column >= layout.span*layout.count
        || (action === 'delete' && layout.span === 1)) return null;
      return {...context,layout,groupedConditions:true,condition:column%layout.span};
    }
    const layouts = Shared.linkedDatasets.describeSummaryAxisOwners(members, record, axis);
    const layout = layouts?.get(tab.id);
    const block = Shared.linkedDatasets.summaryBlockAt(layout, column);
    if (!block
      || members.some(member => !window.Components?.[member.type]?.supportsLinkedSummaryAxisTransform?.(member.payload))) return null;
    const group = layout.groups[block.group ?? block.dataset];
    if (action === 'delete' && (axis === 'condition' ? layout.conditionIds.length === 1
      : [...layouts.values()].some(other => other.groups.length === 1 && other.groups[0].id === group.id))) return null;
    return { ...context, layouts, layout, group };
  }

  function canAlterLinkedSummaryAxis(instance, column, axis, action) {
    return !!linkedSummaryAxisContext(instance, column, axis, action);
  }

  function alterLinkedSummaryAxis(instance, column, axis, action) {
    const context = linkedSummaryAxisContext(instance, column, axis, action);
    if (!context) return false;
    const { tab, record, layouts, layout, group } = context;
    const next = context.groupedConditions
      ? Shared.linkedDatasets.planConditionSplice(record,layout.sourceRows,context.condition,action)
      : Shared.linkedDatasets.planSummarySplice(layout, record, { column, axis, action });
    if (!next) return false;
    const after = { ...record, cells: next.data, rowIds: next.rowIds || record.rowIds,
      columnIds: next.columnIds || record.columnIds };
    // New native datasets are selected by the origin only. Removal affects
    // all graphs selecting that source identity. Keep selection history apart
    // from owner-local presentation history, which is remapped live.
    let selections;
    if (axis === 'dataset') {
      const before = new Map([...layouts].map(([id, value]) => [id, value.groups.map(item => item.id)]));
      const retained = new Set(after.columnIds);
      const following = new Map([...before].map(([id, groups]) => [id, groups.filter(key => retained.has(key))]));
      if (action !== 'delete') {
        const origin = following.get(tab.id);
        origin.splice(origin.indexOf(group.id) + Number(action === 'after'), 0, after.columnIds[next.structure.index]);
      }
      selections = { before, after: following };
    }
    try {
      const result = transactLinkedSource(tab, record, 'replace',
        { ...next, datasetSelections: selections?.after }, instance,
        'linked-dataset-' + axis, action, { categorical: { axis, selections,
          ...(context.groupedConditions ? {kind:'grouped-conditions'} : {}) } });
      return result?.changed === true;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      window.alert?.(error.message);
      return false;
    }
  }

  function reorderLinkedSourceColumns(instance, order, source) {
    const context = getLinkedTableContext(instance);
    if (!context) return false;
    const { tab, record } = context;
    if (getActiveTab()?.id !== tab.id || tab.linkedDatasetProjectionPending) return false;
    const permutation = Shared.linkedDatasets.canonicalColumnPermutation(order, record.columnIds.length);
    if (!permutation) return false;
    const canonicalOrder = permutation.oldByNew;
    const data = permutation.matrix(record.cells);
    const result = replaceLinkedSource(tab, record, { data,
      structure: { axis: 'column', kind: 'permutation', beforeSize: canonicalOrder.length, oldByNew: canonicalOrder },
      rowIds: record.rowIds, nextRowId: record.nextRowId }, instance, 'linked-dataset-column-reorder', source);
    return result?.changed === true;
  }

  function alterLinkedSourceColumns(instance, action, index, amount, source) {
    const context = getLinkedTableContext(instance);
    if (!context) return false;
    const { tab, record } = context;
    if (getActiveTab()?.id !== tab.id || tab.linkedDatasetProjectionPending || record.schema
      || !Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(amount) || amount < 1) return false;
    const width = record.columnIds.length;
    const removing = action === 'remove_col';
    const at = action === 'insert_col_start' ? 0 : index +
      (action === 'insert_col_right' || action === 'insert_col_end' ? 1 : 0);
    if (at > width) return false;
    const remove = removing ? Math.min(amount, width - at) : 0;
    if ((removing && !remove) || width - remove + (removing ? 0 : amount) < 1) return false;
    const splice = Shared.linkedDatasets.planDirectColumnSplice(record, { index: at, remove, insert: removing ? 0 : amount });
    const component = window.Components?.[tab.type];
    const next = component?.prepareLinkedColumnSplice ? component.prepareLinkedColumnSplice(tab.payload, record, splice) : splice;
    if (!next) return false;
    const result = replaceLinkedSource(tab, record, { data: next.data, structure: next.structure,
      rowIds: record.rowIds, nextRowId: record.nextRowId }, instance, 'linked-dataset-column-splice', source || action);
    return result?.changed === true;
  }

  function alterDirectLinkedRows(instance, context, action, index, amount, source) {
    const { tab, record } = context;
    if (getActiveTab()?.id !== tab.id || tab.linkedDatasetProjectionPending || !canGrowLinkedRows(record.id)) return false;
    if (!Number.isSafeInteger(index) || !Number.isSafeInteger(amount) || amount < 1
      || index < (instance.getSettings?.().fixedRowsTop || 0)) return false;
    const physicalRows = instance.getSourceData().length;
    const removing = action === 'remove_row';
    const at = Math.min(physicalRows, index + (action === 'insert_row_below' ? 1 : 0));
    const remove = removing ? Math.min(amount, physicalRows - at) : 0;
    if (removing && !remove) return false;
    const next = Shared.linkedDatasets.planDirectRowSplice(record, { index: at, remove,
      insert: removing ? 0 : amount, physicalRows });
    const result = replaceLinkedSource(tab, record, next, instance, 'linked-dataset-rows', source || action);
    return result?.changed === true;
  }

  function recordLinkedDatasetTransaction(tab, transaction, reason, source, policies, localChanges = [], history = null, categorical = null, clipboardCut = null, publication = [], groupedRoles = null) {
    if (!transaction.changed) return;
    const datasetId = tab.datasetId;
    const originTabId = tab.id;
    const undo = Shared.undoManager;
    let cutReceipt;
    if (undo) {
      ensureLinkedHistoryScope(datasetId);
      const apply = (expectedCells, restored, direction, replayLocalChanges) => {
        // Remap each owner's current settings, not historical full payloads:
        // a sibling can have made independent presentation changes since the move.
        const active = getActiveTab();
        const table = active?.datasetId === datasetId
          ? Shared.hot.getOwnedTable(active) : null;
        const activeOwner = active?.datasetId === datasetId ? active : null;
        const prepareEditor = table?.prepareLinkedSourcePublication
          ? (payload, context) => table.prepareLinkedSourcePublication(payload,
            { ...context, reason: `linked-dataset-${direction}`, source: 'linked-dataset-history' }) : null;
        if (activeOwner && !prepareEditor) return undo.BLOCKED;
        let prepared;
        const owner = replayLocalChanges.length && workspaceState.tabs.find(item => item.id === originTabId && item.datasetId === datasetId);
        const localProjection = owner ? { tabId: owner.id, projection: Shared.linkedDatasets.applyLocalChanges(
          (pendingLinkedOwner(owner, linkedDatasetStore.get(datasetId))?.binding || owner.dataBindings[0]).projection,
          replayLocalChanges, direction === 'undo' ? 'before' : 'after') } : null;
        const selections = categorical?.selections?.[direction === 'undo' ? 'before' : 'after'];
        for (const [member, delta] of policies) {
          if (member.datasetId !== datasetId || !workspaceState.tabs.includes(member)
            || !canReplaySourcePolicy(member, delta, direction)) return undo.BLOCKED;
        }
        const result = linkedDatasetStore.restore({ datasetId, expectedCells, cells: restored.cells,
          rowIds: restored.rowIds, columnIds: restored.columnIds, datasetSelections: selections,
          prepare(before, after) {
            try {
              const plan = history && planLinkedSourceOwners(before, after, history, table, {
                reverse: direction === 'undo', localProjection,
                categorical: categorical ? { kind:categorical.kind,selections } : null,groupedRoles
              });
              if (history && !plan) return false;
              prepared = { plan, history, policies };
              prepared.publication = prepareLinkedSourcePublication(before, after, prepared,
                activeOwner, localProjection, prepareEditor, direction);
            } catch (error) {
              console.debug('Debug: linked history publication refused', error);
              return false;
            }
            return !!prepared.publication;
          } });
        if (result.blocked) {
          window.alert?.('This shared history entry requires compatible linked table layouts. Detach incompatible projections before retrying.');
          return undo.BLOCKED;
        }
        publishLinkedSourcePublication(prepared.publication, result, prepared, activeOwner, table);
        markSessionDirty(`linked-dataset-${direction}`, { tabId: active?.datasetId === datasetId
          ? active.id : linkedDatasetStore.members(datasetId)[0]?.id,
          datasetId, origin: 'user',
          affectedTabIds: prepared.publication.map(({ member }) => member.id) });
        prepared.publication?.find(entry => entry.editor)?.editor.notify?.();
        return true;
      };
      const entry = (before, label, replayLocalChanges = localChanges) => ({ tabId: originTabId, sharedScope: datasetId, label,sourceStructureHistory:history,
        undo: () => apply(transaction.after.cells, before, 'undo', replayLocalChanges),
        redo: () => apply(before.cells, transaction.after, 'redo', replayLocalChanges) });
      // Compose accepted source and local-cell endpoints, never two history
      // callbacks. Local coordinates must retain the same projection layout.
      // Structural/policy/label-changing cuts require a wider composition proof.
      const sourceLabels = publication.some(entry => entry.sourceLabels);
      const originEntry = publication.find(entry => entry.member === tab);
      const token = source === 'cut' && !history && !policies.size && !categorical && !sourceLabels ? {} : null;
      const combinedLocal = source === 'paste' && clipboardCut?.tab === tab
        && clipboardCut.after === transaction.before && (!clipboardCut.localChanges?.length
          || (!history && clipboardCut.projection === originEntry?.previousBinding.projection))
        ? Shared.linkedDatasets.composeLocalChanges(clipboardCut.localChanges || [], localChanges) : null;
      const composed = !sourceLabels && combinedLocal && undo.replaceCurrentSharedSource(clipboardCut.token,
          entry(clipboardCut.before,'linked-dataset-move',combinedLocal));
      if (!composed && undo.record({ ...entry(transaction.before, source ? `${reason}:${source}` : reason),
        sourceComposition: token }) && token) {
        cutReceipt = { token, tab, before:transaction.before, after:transaction.after, localChanges,
          projection:originEntry?.binding.projection };
      }
    }
    markSessionDirty(reason, { tabId: originTabId, datasetId, source, origin: 'user',
      affectedTabIds: publication.map(({ member }) => member.id) });
    return cutReceipt;
  }

  function canGrowLinkedRows(datasetId) {
    return linkedDatasetStore.members(datasetId).every(member => !member.dataBindings[0]?.projection
      || !!member.dataBindings[0].projection.rowPlan);
  }

  function recordLocalSourceTransaction(tab, datasetId, changes) {
    const undo = Shared.undoManager;
    const apply = direction => {
      const owner = workspaceState.tabs.find(item => item.id === tab.id && item.datasetId === datasetId);
      const record = linkedDatasetStore.get(datasetId);
      if (!owner || !record) return false;
      const active = getActiveTab() === owner;
      const table = active ? Shared.hot.getOwnedTable(owner) : null;
      if (active && !table?.prepareLinkedSourcePublication) return undo.BLOCKED;
      const prepared = { policies: new Map() };
      let entries;
      try {
        const binding = pendingLinkedOwner(owner, record)?.binding || owner.dataBindings[0];
        const projection = Shared.linkedDatasets.applyLocalChanges(binding.projection, changes, direction);
        entries = prepareLinkedSourcePublication(record, record, prepared, active ? owner : null,
          { tabId: owner.id, projection }, table && ((payload, context) => table.prepareLinkedSourcePublication(payload,
            { ...context, reason: 'source-projection-history', source: 'linked-dataset-history' })));
      } catch (error) {
        console.debug('Debug: local source history refused', error);
        return undo.BLOCKED;
      }
      if (!entries) return undo.BLOCKED;
      publishLinkedSourcePublication(entries, { changed: false, after: record, revision: record.revision }, prepared, owner, table);
      markSessionDirty('source-projection-edit', { tabId: owner.id, origin: 'user' });
      entries.find(entry => entry.editor)?.editor.notify?.();
      return true;
    };
    undo?.record({ tabId: tab.id, label: 'source-projection-edit', sourceHistory: true,
      undo: () => apply('before'), redo: () => apply('after') });
    markSessionDirty('source-projection-edit', { tabId: tab.id, origin: 'user' });
  }

  function canEditLinkedSourceCell(instance, row, col) {
    const ownerId = Shared.hot?.resolveTableTabId?.({ hotInstance: instance });
    const owner = workspaceState.tabs.find(tab => tab.id === ownerId);
    if(owner?.dataBindings?.[0]?.computed) return false;
    const context = getLinkedTableContext(instance);
    const projection = context?.tab.dataBindings[0]?.projection;
    if (context?.tab.linkedDatasetProjectionPending === true) return false;
    if (!projection) return true;
    if (Array.isArray(projection.cells[row])) return col >= 0 && col < projection.cells[row].length;
    return !Shared.linkedDatasets.isSummaryProjection(projection)
      && row >= projection.cells.length && !!projection.rowPlan && canGrowLinkedRows(context.tab.datasetId)
      && col >= 0 && col < projection.rowPlan.blocks.at(-1).columns.length;
  }

  function canAlterLinkedSummaryRows(instance) {
    const context = getLinkedTableContext(instance);
    const projection = context?.tab.dataBindings[0]?.projection;
    return !!(Shared.linkedDatasets.isSummaryProjection(projection) && projection.rowPlan
      && getActiveTab()?.id === context.tab.id && !context.tab.linkedDatasetProjectionPending
      && canGrowLinkedRows(context.tab.datasetId));
  }

  function alterLinkedSourceRows(instance, action, index, amount, source) {
    const context = getLinkedTableContext(instance);
    if (!context || !/^(insert_row(?:_above|_below)?|remove_row)$/.test(action)) return false;
    const projection = context.tab.dataBindings[0]?.projection;
    if (!projection) return alterDirectLinkedRows(instance, context, action, index, amount, source);
    if (!projection.rowPlan || !canGrowLinkedRows(context.tab.datasetId)) return false;
    const typed = Shared.linkedDatasets.isSummaryProjection(projection);
    if (typed && (!canAlterLinkedSummaryRows(instance) || !Number.isSafeInteger(index)
      || !Number.isSafeInteger(amount) || amount < 1
      || index < projection.rowPlan.headerRows || index >= projection.cells.length)) return false;
    const { tab, record } = context;
    if (tab.linkedDatasetProjectionPending) throw new Error('A stale table cannot change shared source rows.');
    if (!Number.isSafeInteger(index) || !Number.isSafeInteger(amount) || amount < 1 || index < projection.rowPlan.headerRows) return true;
    if (typed) {
      const removing = action === 'remove_row';
      const rows = projection.cells.length - projection.rowPlan.headerRows
        + (removing ? -Math.min(amount, projection.cells.length - index) : amount);
      if (rows < 1) return false;
      for (const member of linkedDatasetStore.members(record.id)) {
        try {
          Shared.summaryData.validateIndependentDimensions(member.payload.config.inputData, rows);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          window.alert?.(error.message);
          return false;
        }
      }
    }
    const indexById = new Map(record.rowIds.map((id, row) => [id, row]));
    const sourceIndex = row => {
      const key = projection.rowPlan.keys[row - projection.rowPlan.headerRows];
      return key ? indexById.get(Number(key.split(':')[1])) : record.cells.length;
    };
    const data = record.cells.slice();
    const ids = record.rowIds.slice();
    let nextRowId = record.nextRowId;
    if (action === 'remove_row') {
      const removed = new Set(Array.from({ length: Math.min(amount, projection.cells.length - index) },
        (_unused, offset) => sourceIndex(index + offset)));
      for (let row = data.length - 1; row > 0; row--) if (removed.has(row)) { data.splice(row, 1); ids.splice(row, 1); }
    } else {
      const at = Math.min(data.length, sourceIndex(index) + (action === 'insert_row_below' ? 1 : 0));
      data.splice(at, 0, ...Array.from({ length: amount }, () => Array(projection.width).fill('')));
      ids.splice(at, 0, ...Array.from({ length: amount }, () => nextRowId++));
    }
    const result = replaceLinkedSource(tab, record, { data, rowIds: ids, nextRowId }, instance,
      'linked-dataset-rows', source || action);
    return result?.changed === true;
  }

  function commitLinkedSourceMutation(instance, { changes = [], source, replace = false, structure, matrix, prepareOrigin, clipboardCut } = {}) {
    const context = getLinkedTableContext(instance);
    if (!context) return false;
    const { tab, record } = context;
    if (tab.linkedDatasetProjectionPending === true) throw new Error('A stale table cannot overwrite a newer shared source.');
    const current = matrix;
    if (!Array.isArray(current)) return false;
    const binding = tab.dataBindings[0];
    const reject = message => {
      window.alert?.(message);
      return { changed: false, reprojected: false, blocked: true };
    };
    if (getActiveTab()?.id !== tab.id) return reject('Activate the owning tab before replacing shared data.');
    if (binding?.projection) {
      const before = binding.projection;
      const writes = new Map();
      if (replace && current.some((row, r) => row.some((value, col) =>
        value != null && value !== '' && col >= (before.cells[r]?.length ?? before.rowPlan?.blocks.at(-1)?.columns.length ?? 0)))) {
        return reject('This replacement needs a new source-table mapping.');
      }
      const coordinates = replace ? [
        ...before.cells.flatMap((row, r) => row.map((_value, col) => ({ row: r, col }))),
        ...current.flatMap((row, r) => r < before.cells.length ? [] : row.flatMap((value, col) =>
          value != null && value !== '' ? [{ row: r, col }] : []))
      ] : changes;
      const lastRow = coordinates.reduce((last, change) => current[change.row]?.[change.col] != null
        && current[change.row][change.col] !== '' ? Math.max(last, change.row) : last, before.cells.length - 1);
      const appendRows = Math.max(0, lastRow + 1 - before.cells.length);
      if (appendRows && (Shared.linkedDatasets.isSummaryProjection(before) || !before.rowPlan || !canGrowLinkedRows(tab.datasetId))) return reject('This view does not have an admitted observation-row growth mapping.');
      const planned = appendRows ? Shared.linkedDatasets.appendedRows(record, appendRows) : record;
      const after = appendRows ? Shared.linkedDatasets.projectRows(before, planned) : before;
      const localChanges = [];
      const lastKey = before.rowPlan?.keys.at(-1);
      const appendBlock = lastKey ? Number(lastKey.split(':')[0]) : 0;
      for (const { row, col } of coordinates) {
        const value = current[row]?.[col] ?? '';
        const key = row < before.cells.length ? Shared.linkedDatasets.localRowKey(before, row)
          : `${appendBlock}:${record.nextRowId + row - before.cells.length}`;
        const projectedRow = row < before.cells.length ? (appendRows && before.rowPlan && row >= before.rowPlan.headerRows
          ? after.rowPlan.keys.indexOf(key) + after.rowPlan.headerRows : row)
          : after.rowPlan.keys.indexOf(key) + after.rowPlan.headerRows;
        const index = after.cells[projectedRow]?.[col];
        if (index === undefined) return reject('This edit needs a new source-table mapping.');
        if (index === null) {
          const previous = after.local[projectedRow][col];
          if (!Object.is(previous, value)) localChanges.push({ key, col, before: previous, after: value });
        } else {
          const sourceRow = Math.floor(index / before.width), sourceCol = index % before.width;
          if (writes.has(index) && !Object.is(writes.get(index).value, value)) {
            return reject('Conflicting edits refer to the same shared source cell.');
          }
          writes.set(index, { row: sourceRow, col: sourceCol, value });
        }
      }
      const authored=[...writes.values()];
      const expanded=tab.prismBinding
        ? Shared.prismDocument.expandSourceTitleWrites(tab.prismBinding,planned,authored) : authored;
      if(!expanded) return reject('Conflicting or unresolved native dataset title identities.');
      const cells = expanded.filter(({ row, col, value }) => !Object.is(planned.cells[row][col], value));
      const projected = localChanges.length ? Shared.linkedDatasets.applyLocalChanges(before, localChanges, 'after') : before;
      const committed = transactLinkedSource(tab, record, 'commit', { changes: cells, appendRows }, instance,
        'linked-dataset-edit', source, { localChanges, localProjection: { tabId: tab.id, projection: projected },
          prepareOrigin, clipboardCut });
      if (!committed) return reject('This source has incompatible observation-row metadata.');
      return committed.reprojected ? { ...committed, changed: committed.changed || localChanges.length > 0 }
        : committed.changed || localChanges.length > 0;
    }
    if (!replace && !structure) {
      const edit = Shared.linkedDatasets.planDirectCellEdits(record, current, changes);
      if (edit) {
        if (!edit.cells.length) return false;
        if (edit.appendRows && !canGrowLinkedRows(record.id)) return reject('This source has an incompatible observation-row projection.');
        const result = transactLinkedSource(tab, record, 'commit', { changes: edit.cells, appendRows: edit.appendRows }, instance,
          edit.appendRows ? 'linked-dataset-rows' : 'linked-dataset-edit', source, { prepareOrigin, clipboardCut });
        if (!result) return reject('This source has incompatible observation-row metadata.');
        return result.reprojected ? result : result.changed;
      }
      // A meaningful cell entered beyond the source width is a structural
      // append, not permission to promote the entire padded grid to source data.
      const data = Shared.linkedDatasets.planExpandedCellEdits(record, current, changes);
      const result = replaceLinkedSource(tab, record, { data }, instance, 'linked-dataset-structure', source, prepareOrigin, clipboardCut);
      return result || reject('This linked table layout requires explicit compatible column editing.');
    }
    const result = replaceLinkedSource(tab, record, { data: current, structure }, instance, 'linked-dataset-structure', source, prepareOrigin);
    return result || reject('This replacement is incompatible with one or more linked table layouts.');
  }

  function createTab(options = {}) {
    const typedProjection = Shared.linkedDatasets?.isSummaryProjection?.(options.dataBindings?.[0]?.projection) === true;
    if (options.linkedSourceSchema != null || (options.payload?.config?.inputData !== undefined && options.datasetId && !typedProjection)) {
      throw new Error('Linked summary tables require a native role projection.');
    }
    const summaryBinding = Shared.prismDocument?.isSummarySourceBinding(options.prismBinding) === true;
    if ((options.prismBinding && Shared.prismDocument.isSummaryWritebackBinding(options.prismBinding) && !typedProjection)
      || (typedProjection && (!options.datasetId || (options.prismBinding && !summaryBinding) || !options.linkedSourceData))) {
      throw new Error('Invalid linked summary owner.');
    }
    if (options.payload?.config?.inputData !== undefined) {
      const source = Shared.summaryData.withSourcePayload(options.payload, options.payload.config.inputData, options.payload.data);
      if (source.type !== options.type || (options.prismBinding && !summaryBinding) || !Shared.summaryData.supportsSummaryLayout(options.type, source.config.inputData)) {
        throw new Error('Unsupported summary table.');
      }
      options = Shared.summaryData.migrateBoxOwner({ ...options, payload: source });
    }
    if (options.payload?.sourceAxes != null) {
      if (options.datasetId || !Shared.linkedDatasets.sourceAxes.supportsIndependent(options.type, options.payload)) {
        throw new Error('Independent source axes require a supported ordinary owner.');
      }
      const axes = Shared.linkedDatasets.sourceAxes.readIndependent(options.payload);
      options = { ...options, payload: { ...options.payload, sourceAxes: axes } };
    }
    const index = workspaceState.tabs.length + 1;
    const id = `workspace-${workspaceState.nextId++}`;
    const tab = {
      id,
      // An archive title is already an allocated user-visible name. Running
      // the allocator again makes restoration depend on the saved tab order.
      title: options.loadedFromArchive === true
        ? (options.title || `Workspace ${index}`)
        : generateUniqueTabTitle(options.title || `Workspace ${index}`, { excludeTabId: id }),
      type: options.type || null,
      payload: options.payload || null,
      payloadSignature: options.payloadSignature !== undefined
        ? options.payloadSignature
        : serializePayloadSignature(options.payload || null),
      duplicateSource: options.duplicateSource || null,
      datasetId: options.datasetId || null,
      linkGroupId: options.linkGroupId || null,
      dataBindings: Array.isArray(options.dataBindings) ? clonePayload(options.dataBindings) : [],
      linkedSourceData: options.linkedSourceData || null,
      linkedSourceRows: options.linkedSourceRows || null,
      linkedSourceRevision: options.linkedSourceRevision ?? null,
      linkedSourceColumns: options.linkedSourceColumns || null,
      linkedSourceSchema: options.linkedSourceSchema || null,
      linkedDatasetRevision: options.datasetId ? 0 : null,
      savedDatasetRevision: options.datasetId ? 0 : null,
      prismImportName: typeof options.prismImportName === 'string' ? options.prismImportName : '',
      prismBinding: options.prismBinding && typeof options.prismBinding === 'object'
        ? clonePayload(options.prismBinding)
        : null,
      isWelcome: !!options.isWelcome,
      allowClose: options.allowClose !== false,
      isRenaming: false,
      previewMarkup: options.previewMarkup || null,
      previewSignature: options.previewSignature || null,
      previewMeta: options.previewMeta || null,
      renderCache: null,
      renderCacheSignature: null,
      renderCacheLayoutSignature: null,
      renderCacheTabId: null,
      archiveRenderCache: options.archiveRenderCache || null,
      archiveRenderCacheSignature: options.archiveRenderCacheSignature || null,
      archiveRenderCacheLayoutSignature: options.archiveRenderCacheLayoutSignature || null,
      layoutState: options.layoutState || null,
      layoutSignature: options.layoutSignature !== undefined
        ? options.layoutSignature
        : serializePayloadSignature(options.layoutState || null),
      payloadVersion: Number.isFinite(Number(options.payloadVersion))
        ? Math.max(0, Number(options.payloadVersion))
        : 1,
      layoutVersion: Number.isFinite(Number(options.layoutVersion))
        ? Math.max(0, Number(options.layoutVersion))
        : 1,
      renderCommitVersion: Number.isFinite(Number(options.renderCommitVersion))
        ? Math.max(0, Number(options.renderCommitVersion))
        : 1,
      userModified: options.userModified === true,
      userRevision: Math.max(0, Number(options.userRevision) || 0),
      savedUserRevision: Math.max(0, Number(options.savedUserRevision) || 0),
      lastUserModifiedReason: '',
      lastUserModifiedAt: 0,
      payloadDirty: options.payloadDirty === true,
      payloadDirtyReason: options.payloadDirtyReason || '',
      layoutDirty: options.layoutDirty === true,
      layoutDirtyReason: options.layoutDirtyReason || '',
      lastPayloadFlushedReason: '',
      lastPayloadFlushedAt: 0,
      loadedFromArchive: options.loadedFromArchive === true,
      sharedState: options.sharedState && typeof options.sharedState === 'object'
        ? options.sharedState
        : { runtime: {}, resources: {}, styles: {}, metadata: {} },
      // UI preferences and captured controls round-trip with the owning tab.
      uiState: options.uiState && typeof options.uiState === 'object'
        ? clonePayload(options.uiState)
        : null
    };
    if (tab.uiState && Object.hasOwn(tab.uiState, 'panelVisibility')) {
      copyPanelVisibility(tab, tab);
    }
    // A hidden Graph owner never keeps a stored preview, including legacy or
    // inconsistent archives that saved both. Render caches stay reusable.
    if (!readPanelVisibility(tab).graph) {
      tab.previewMarkup = null;
      tab.previewSignature = null;
      tab.previewMeta = null;
    }
    if (tab.isWelcome) {
      tab.allowClose = false;
    }
    Shared.workspaceTabs?.ensureTabState?.(tab);
    console.debug('Debug: session createTab generated', {
      id,
      index,
      duplicateSource: tab.duplicateSource,
      isWelcome: tab.isWelcome
    });
    return tab;
  }

  function hasMeaningfulCellValue(value, seen = new Set()) {
    if (value === null || value === undefined) {
      return false;
    }
    if (typeof value === 'number') {
      return !Number.isNaN(value);
    }
    if (typeof value === 'string') {
      return value.trim().length > 0;
    }
    if (typeof value === 'boolean') {
      return true;
    }
    if (Array.isArray(value)) {
      if (seen.has(value)) {
        console.debug('Debug: hasMeaningfulCellValue detected circular array reference');
        return false;
      }
      seen.add(value);
      return value.some(item => hasMeaningfulCellValue(item, seen));
    }
    if (typeof value === 'object') {
      if (seen.has(value)) {
        console.debug('Debug: hasMeaningfulCellValue detected circular object reference');
        return false;
      }
      seen.add(value);
      const keys = Object.keys(value);
      if (!keys.length) {
        return false;
      }
      return keys.some(key => hasMeaningfulCellValue(value[key], seen));
    }
    return true;
  }

  function isPcaDefaultLabelFlagValue(value) {
    if (value === null || value === undefined) {
      return true;
    }
    if (typeof value === 'boolean') {
      return value === false;
    }
    if (typeof value === 'number') {
      return value === 0;
    }
    if (typeof value === 'string') {
      const text = value.trim().toLowerCase();
      return text === '' || text === 'false' || text === '0';
    }
    return false;
  }

  function isPcaStructuralRowLabel(value) {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (!normalized) {
      return false;
    }
    return normalized === 'variable'
      || normalized === 'variables'
      || normalized === 'sample'
      || normalized === 'samples'
      || normalized === 'group'
      || normalized === 'groups'
      || normalized === 'label point'
      || normalized === 'label points'
      || normalized === 'labelpoint';
  }

  function pcaTabHasMeaningfulData(matrix, tableFormat, tabId) {
    if (!Array.isArray(matrix)) {
      return false;
    }
    const grouped = tableFormat === 'grouped';
    const labelRowIndex = 0;
    const groupRowIndex = 1;
    const sampleRowIndex = grouped ? 2 : 1;
    const dataStartRow = grouped ? 3 : 2;

    for (let r = dataStartRow; r < matrix.length; r += 1) {
      const row = matrix[r];
      if (!Array.isArray(row)) {
        continue;
      }
      for (let c = 1; c < row.length; c += 1) {
        if (hasMeaningfulCellValue(row[c])) {
          console.debug('Debug: pca tab data detected in matrix body', { tabId, rowIndex: r, colIndex: c });
          return true;
        }
      }
      if (hasMeaningfulCellValue(row[0]) && !isPcaStructuralRowLabel(row[0])) {
        console.debug('Debug: pca tab data detected in matrix body label column', { tabId, rowIndex: r, colIndex: 0 });
        return true;
      }
    }

    const sampleRow = Array.isArray(matrix[sampleRowIndex]) ? matrix[sampleRowIndex] : [];
    for (let c = 1; c < sampleRow.length; c += 1) {
      if (hasMeaningfulCellValue(sampleRow[c])) {
        console.debug('Debug: pca tab data detected in sample header row', { tabId, rowIndex: sampleRowIndex, colIndex: c });
        return true;
      }
    }

    if (grouped) {
      const groupRow = Array.isArray(matrix[groupRowIndex]) ? matrix[groupRowIndex] : [];
      for (let c = 1; c < groupRow.length; c += 1) {
        if (hasMeaningfulCellValue(groupRow[c])) {
          console.debug('Debug: pca tab data detected in group header row', { tabId, rowIndex: groupRowIndex, colIndex: c });
          return true;
        }
      }
    }

    const labelRow = Array.isArray(matrix[labelRowIndex]) ? matrix[labelRowIndex] : [];
    for (let c = 1; c < labelRow.length; c += 1) {
      if (!isPcaDefaultLabelFlagValue(labelRow[c])) {
        console.debug('Debug: pca tab data detected in label-point row', { tabId, rowIndex: labelRowIndex, colIndex: c });
        return true;
      }
    }

    console.debug('Debug: pca tab considered empty after structural row check', {
      tabId,
      tableFormat: grouped ? 'grouped' : 'standard'
    });
    return false;
  }

  function tabHasTableData(tab) {
    const tabId = tab?.id || null;
    if (!tab || !tab.payload) {
      console.debug('Debug: tab data inspection skipped', { tabId, reason: 'no-tab-or-payload' });
      return false;
    }
    // Special-case: treat Venn workspaces as having data only when list/count
    // inputs contain user values. Default labels (A/B/C) should not trigger
    // unsaved-close prompts on an otherwise empty tab.
    if (tab.type === 'venn') {
      try {
        const d = tab.payload.data || {};
        const hasList = (d.listA || '').toString().trim().length > 0
          || (d.listB || '').toString().trim().length > 0
          || (d.listC || '').toString().trim().length > 0;
        const counts = [d.nA, d.nB, d.nC, d.nAB, d.nAC, d.nBC, d.nABC];
        const hasCounts = counts.some(n => Number(n) > 0);
        if (!hasList && !hasCounts) {
          console.debug('Debug: venn tab considered empty (no input lists or counts)', { tabId });
          return false;
        }
        // otherwise fall through to generic inspection
      } catch (err) {
        console.debug('Debug: venn empty-check error', { tabId, err });
      }
    }
    if (tab.type === 'pca') {
      try {
        const matrix = tab.payload.data;
        if (Array.isArray(matrix)) {
          return pcaTabHasMeaningfulData(matrix, tab.payload?.config?.tableFormat, tabId);
        }
      } catch (err) {
        console.debug('Debug: pca empty-check error', { tabId, err });
      }
    }
    if (tab.type === 'line') {
      try {
        const matrix = tab.payload.data;
        if (Array.isArray(matrix)) {
          const tableFormat = String(tab.payload?.config?.tableFormat || '').toLowerCase();
          const viewMode = String(tab.payload?.config?.viewMode || '').toLowerCase();
          const structuralRows = tableFormat === 'grouped' || tableFormat === '3d' || viewMode === '3d' ? 2 : 1;
          for (let rowIndex = structuralRows; rowIndex < matrix.length; rowIndex += 1) {
            const row = matrix[rowIndex];
            if (Array.isArray(row) && row.some(hasMeaningfulCellValue)) {
              return true;
            }
          }
          return false;
        }
      } catch (err) {
        console.debug('Debug: line empty-check error', { tabId, err });
      }
    }
    // General header-detection heuristic for table-like payloads across
    // components: if the first row appears to be textual headers (and
    // contains no numeric values) treat it as a header and ignore it when
    // deciding whether the workspace contains user-entered data. For the
    // `line` component we also ignore a header row if it contains textual
    // labels (legacy behavior).
    const matrix = tab.payload.data;
    if (Array.isArray(matrix) && matrix.length > 0 && Array.isArray(matrix[0])) {
      try {
        const header = matrix[0];
        const headerHasText = header.some(cell => typeof cell === 'string' && cell.trim().length > 0);
        const headerHasNumeric = header.some(cell => {
          if (typeof cell === 'number' && Number.isFinite(cell)) return true;
          if (typeof cell === 'string' && cell.trim().length > 0) {
            const n = Number(cell);
            return !Number.isNaN(n) && Number.isFinite(n);
          }
          return false;
        });
        let startRow = 0;
        if (tab.type === 'line' && headerHasText) {
          startRow = 1;
        } else if (headerHasText && !headerHasNumeric) {
          startRow = 1;
        }
        if (startRow > 0) {
          for (let r = startRow; r < matrix.length; r++) {
            const row = matrix[r];
            if (!Array.isArray(row)) continue;
            for (let c = 0; c < row.length; c++) {
              if (hasMeaningfulCellValue(row[c])) {
                console.debug('Debug: tab data detected after header skip', { tabId, rowIndex: r, colIndex: c, type: tab.type });
                return true;
              }
            }
          }
          console.debug('Debug: tab considered empty after header skip', { tabId, type: tab.type });
          return false;
        }
      } catch (err) {
        console.debug('Debug: header-detection error', { tabId, err, type: tab.type });
      }
    }
    if (Array.isArray(matrix)) {
      let rowCount = 0;
      let colCount = 0;
      for (let r = 0; r < matrix.length; r++) {
        const row = matrix[r];
        if (!Array.isArray(row)) {
          continue;
        }
        rowCount += 1;
        colCount = Math.max(colCount, row.length);
        for (let c = 0; c < row.length; c++) {
          if (hasMeaningfulCellValue(row[c])) {
            console.debug('Debug: tab data detected', { tabId, rowIndex: r, colIndex: c });
            return true;
          }
        }
      }
      console.debug('Debug: tab data inspection complete', { tabId, rowsChecked: rowCount, colsChecked: colCount, found: false });
      return false;
    }
    if (matrix && typeof matrix === 'object') {
      const keys = Object.keys(matrix);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (hasMeaningfulCellValue(matrix[key])) {
          console.debug('Debug: tab object data detected', { tabId, key });
          return true;
        }
      }
      console.debug('Debug: tab object data inspection complete', { tabId, keysChecked: keys.length });
      return false;
    }
    console.debug('Debug: tab data inspection skipped', { tabId, reason: 'unrecognized-data-structure', type: typeof matrix });
    return false;
  }

  function graphTabsHaveData() {
    return workspaceState.tabs.some(tab => !tab.isWelcome && tab.type && tabHasTableData(tab));
  }

  function describeTopLevelPayloadDrift(previousPayload, livePayload, limit = 24) {
    const previousObj = previousPayload && typeof previousPayload === 'object' ? previousPayload : null;
    const liveObj = livePayload && typeof livePayload === 'object' ? livePayload : null;
    if (!previousObj || !liveObj) {
      return [];
    }
    const keys = new Set([...Object.keys(previousObj), ...Object.keys(liveObj)]);
    const changed = [];
    keys.forEach(key => {
      if (changed.length >= limit) {
        return;
      }
      try {
        const previousSignature = serializePayloadSignature(previousObj[key]);
        const liveSignature = serializePayloadSignature(liveObj[key]);
        if (previousSignature !== liveSignature) {
          changed.push(key);
        }
      } catch (err) {
        changed.push(key);
      }
    });
    return changed;
  }


  const RUNTIME_WORKSPACE_ID_PATTERN = /workspace-\d+/g;

  function normalizeRuntimeTabId(value) {
    const text = typeof value === 'string' ? value.trim() : String(value || '').trim();
    return text || '';
  }

  function remapRuntimeWorkspaceString(value, targetTabId) {
    const target = normalizeRuntimeTabId(targetTabId);
    if (!target || typeof value !== 'string' || !RUNTIME_WORKSPACE_ID_PATTERN.test(value)) {
      RUNTIME_WORKSPACE_ID_PATTERN.lastIndex = 0;
      return value;
    }
    RUNTIME_WORKSPACE_ID_PATTERN.lastIndex = 0;
    return value.replace(RUNTIME_WORKSPACE_ID_PATTERN, target);
  }

  function rehomeTabScopedStateInPlace(value, targetTabId, options = {}, seen = new WeakSet(), path = '') {
    const target = normalizeRuntimeTabId(targetTabId);
    if (!target || value === null || value === undefined) {
      return value;
    }
    if (typeof value === 'string') {
      return remapRuntimeWorkspaceString(value, target);
    }
    if (typeof value !== 'object') {
      return value;
    }
    if (seen.has(value)) {
      return value;
    }
    seen.add(value);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) {
        value[i] = rehomeTabScopedStateInPlace(value[i], target, options, seen, `${path}[${i}]`);
      }
      return value;
    }
    Object.keys(value).forEach(key => {
      const nextKey = options.remapKeys === false ? key : remapRuntimeWorkspaceString(key, target);
      const childPath = path ? `${path}.${key}` : key;
      const remapped = rehomeTabScopedStateInPlace(value[key], target, options, seen, childPath);
      if (nextKey !== key) {
        delete value[key];
      }
      value[nextKey] = remapped;
    });
    return value;
  }

  function rehomeTabScopedState(value, targetTabId, options = {}) {
    if (value === null || value === undefined) {
      return value;
    }
    const clone = clonePayload(value);
    return rehomeTabScopedStateInPlace(clone, targetTabId, options);
  }

  function collectRuntimeWorkspaceIds(value, out = new Set(), seen = new WeakSet()) {
    if (value === null || value === undefined) {
      return out;
    }
    if (typeof value === 'string') {
      const matches = value.match(/workspace-\d+/g);
      if (matches) {
        matches.forEach(id => out.add(id));
      }
      return out;
    }
    if (typeof value !== 'object' || seen.has(value)) {
      return out;
    }
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(item => collectRuntimeWorkspaceIds(item, out, seen));
      return out;
    }
    Object.entries(value).forEach(([key, child]) => {
      collectRuntimeWorkspaceIds(key, out, seen);
      collectRuntimeWorkspaceIds(child, out, seen);
    });
    return out;
  }

  function shouldRunSkippedPayloadDriftProbe(reason, options = {}) {
    const snapshotIntent = resolveSnapshotIntent(options);
    if (typeof snapshotIntent.runSkippedPayloadDriftProbe === 'boolean') {
      return snapshotIntent.runSkippedPayloadDriftProbe;
    }
    if (options.disableDriftProbe === true) {
      return false;
    }
    if (options.forceDriftProbe === true) {
      return true;
    }
    if (typeof window !== 'undefined' && window.Shared && window.Shared.__driftDetectOnSkip === false) {
      return false;
    }
    if (typeof window !== 'undefined' && window.Shared && window.Shared.__driftDetectOnSkip === true) {
      return true;
    }
    const normalized = normalizeReason(reason);
    if (normalized === 'archive-save' || normalized === 'document-snapshot' || normalized === 'unsaved-save') {
      return true;
    }
    if (normalized.includes('save') && !normalized.includes('autosave')) {
      return true;
    }
    if (options.manualSave === true || options.origin === 'user') {
      return true;
    }
    if (typeof window !== 'undefined') {
      let debugFlag = window.__GRAPHITIX_DEBUG__ === true || window.__GRAPHITIX_DEV__ === true;
      try {
        debugFlag = debugFlag || window.localStorage?.getItem?.('graphitix.debug') === 'true';
      } catch (err) {
        // Accessing localStorage can throw under some browser privacy/sandbox modes.
      }
      if (debugFlag) {
        return true;
      }
    }
    return false;
  }

  function shouldPromoteSkippedPayloadDrift(reason, options = {}) {
    const snapshotIntent = resolveSnapshotIntent(options);
    if (typeof snapshotIntent.promoteSkippedPayloadDrift === 'boolean') {
      return snapshotIntent.promoteSkippedPayloadDrift;
    }
    if (options.promoteDriftProbePayload === false) {
      return false;
    }
    if (options.promoteDriftProbePayload === true) {
      return true;
    }
    const normalized = normalizeReason(reason).toLowerCase();
    if (options.manualSave === true || options.origin === 'user' || options.origin === 'regression') {
      return true;
    }
    return isSaveLikeLiveCaptureReason(normalized, options);
  }

  function shouldWarnOnPayloadDrift() {
    if (typeof window === 'undefined' || !window.Shared) {
      return false;
    }
    return window.Shared.__strictPayloadDriftWarnings === true;
  }

  function shouldInvalidateArchiveOnLayoutSignatureChange(tab, options = {}) {
    if (!tab) {
      return false;
    }
    if (options.preserveArchiveRenderCache === true) {
      return false;
    }
    if (options.invalidateArchiveRenderCache === true) {
      return true;
    }
    const origin = String(options.origin || '').trim().toLowerCase();
    if (origin === 'user') {
      return true;
    }
    if (tab.payloadDirty || tab.userModified) {
      return true;
    }
    return false;
  }

  function captureExactTabLayoutClone(tab, reason) {
    if (!tab || !tab.type || !Shared.componentLayout?.captureStateFor) {
      return { captured: false, clone: null, raw: null };
    }
    let raw = null;
    try {
      raw = Shared.componentLayout.captureStateFor(tab.type, {
        tabId: tab.id,
        exact: true,
        reason
      });
    } catch (err) {
      console.error('captureExactTabLayoutClone error', {
        tabId: tab.id,
        type: tab.type,
        reason,
        err
      });
      return { captured: false, clone: null, raw: null };
    }
    if (!raw) {
      // A valid live-DOM fast path may intentionally avoid a full component rebind.
      // For save/recovery/deactivation snapshots, keep the last authoritative tab
      // layout instead of emitting a hard warning that fails the regression harness.
      // User-visible size changes still go through the active layout registry, so a
      // missing exact registry here means "reuse stored layout", not "invent a new
      // layout".
      if (tab.layoutState && typeof tab.layoutState === 'object') {
        const fallback = Shared.componentLayout?.withTabLayoutOverrides
          ? Shared.componentLayout.withTabLayoutOverrides(tab.layoutState, tab)
          : tab.layoutState;
        console.debug('Debug: captureExactTabLayoutClone using stored layout fallback', {
          tabId: tab.id,
          type: tab.type,
          reason,
          previousLayoutSignature: tab.layoutSignature || null
        });
        return { captured: true, clone: clonePayload(fallback), raw: null, fallback: true };
      }
      console.debug('Debug: captureExactTabLayoutClone unavailable without stored fallback', {
        tabId: tab.id,
        type: tab.type,
        reason,
        previousLayoutSignature: tab.layoutSignature || null
      });
      return { captured: false, clone: null, raw: null };
    }
    const withOverrides = Shared.componentLayout?.withTabLayoutOverrides
      ? Shared.componentLayout.withTabLayoutOverrides(raw, tab)
      : raw;
    return {
      captured: true,
      clone: clonePayload(withOverrides),
      raw
    };
  }

  function syncTabLayoutAspectStateFromClone(tab, layoutClone) {
    const aspectLocked = layoutClone?.svgBox?.dataset?.resizerAspectLocked;
    if (aspectLocked !== 'true' && aspectLocked !== 'false') {
      return false;
    }
    tab.sharedState = tab.sharedState || {};
    tab.sharedState.layout = tab.sharedState.layout || {};
    tab.sharedState.layout.resizer = tab.sharedState.layout.resizer || {};
    tab.sharedState.layout.resizer.aspectLocked = aspectLocked === 'true';
    if (layoutClone?.svgBox?.dataset?.resizerAspectRatio) {
      tab.sharedState.layout.resizer.aspectRatio = String(layoutClone.svgBox.dataset.resizerAspectRatio);
    }
    return true;
  }

  // Return the existing owner checkpoint without hydrating or mounting a workspace.
  function getCurrentRenderCacheCheckpoint(tab) {
    if (!tab?.id || !tab?.type || !tab.payloadSignature || !tab.layoutSignature) {
      return null;
    }
    const runtime = tab.renderCache;
    if (runtime?.cache
      && String(runtime.tabId || '') === String(tab.id)
      && runtime.payloadSignature === tab.payloadSignature
      && runtime.layoutSignature === tab.layoutSignature
      && renderCacheProvenanceMatchesTab(runtime.cache, tab, { requireVersion: true })) {
      return runtime.cache;
    }
    if (tab.archiveRenderCache
      && tab.archiveRenderCacheSignature === tab.payloadSignature
      && tab.archiveRenderCacheLayoutSignature === tab.layoutSignature
      && renderCacheProvenanceMatchesTab(tab.archiveRenderCache, tab, { requireVersion: true })) {
      return tab.archiveRenderCache;
    }
    return null;
  }

  function tabHasCurrentRenderCacheCheckpoint(tab) {
    return !!getCurrentRenderCacheCheckpoint(tab);
  }

  function persistActiveTabState(tab = getActiveTab(), options = {}) {
    if (!tab || !tab.type) {
      return false;
    }
    const workspaces = options.workspaces || (window.Main?.components?.registry) || {};
    const previews = options.previews || window.Main?.previews || null;
    const config = workspaces?.[tab.type];
    if (!config || typeof config.getPayload !== 'function') {
      console.debug('Debug: persistActiveTabState skipped', {
        tabId: tab?.id,
        type: tab?.type,
        reason: 'missing-config'
      });
      return false;
    }
    const reason = options.reason || 'persist-active';
    const layoutOnlyDirtyAtEntry = isLayoutOnlyTabDirty(tab);
    const snapshotIntent = resolveSnapshotIntent(options);
    // Skip the live-state read for any persist call where the tab is clean (no
    // user modifications since last flush) AND the call is either autosave-like
    // (recovery-interval, archive-save, etc.) OR a lifecycle event (tab activation
    // switch, deactivation, warmup, etc.). For these calls tab.payload is already
    // authoritative — running config.getPayload() risks projecting half-bound
    // component state over a perfectly good loaded-from-disk payload.
    const isLifecycleOrigin = options.origin === 'lifecycle';
    const saveCaptureRequested = snapshotIntent.captureLivePayload === true
      || isSaveLikeLiveCaptureReason(reason, options);
    if(saveCaptureRequested){
      Shared.checkpointInlineTitleEditForTab?.(tab.id, reason);
    }
    // Archive/checkpoint readers reuse a complete accepted endpoint. A clean
    // mounted view is a projection of that endpoint, not a second authority.
    // Pending edits and not-yet-initialized owners still take the live capture
    // path. Explicit non-snapshot mutation captures retain their own contract.
    const canonicalSnapshot = snapshotIntent.snapshotCapture === true
      && !!tab.payload && !!tab.payloadSignature && !!tab.layoutState && !!tab.layoutSignature
      && !tab.payloadDirty && !tab.layoutDirty && !tab.linkedDatasetProjectionPending;
    const shouldCaptureLivePayloadForSave = saveCaptureRequested && !canonicalSnapshot;
    const allowSkipLivePayloadCapture = canonicalSnapshot || snapshotIntent.allowSkipLivePayloadCapture !== false;
    const lifecycleSkipEligible = snapshotIntent.lifecycleSnapshot === true
      || (snapshotIntent.lifecycleSnapshot !== false && isLifecycleOrigin);
    const reasonSkipEligible = snapshotIntent.reasonSkippable === true
      || (snapshotIntent.reasonSkippable !== false && isLiveCaptureSkippableReason(reason));
    const explicitSkipLivePayloadCapture = snapshotIntent.skipLivePayloadCapture === true
      || snapshotIntent.captureLivePayload === false;
    const livePayloadAlreadyFlushed = !!(tab.payload && !tab.payloadDirty);
    const cleanTabSkipEligible = livePayloadAlreadyFlushed && !tab.userModified;
    const lifecycleCleanPayloadSkipEligible = livePayloadAlreadyFlushed
      && tab.userModified
      && (explicitSkipLivePayloadCapture || reasonSkipEligible || lifecycleSkipEligible)
      && !shouldCaptureLivePayloadForSave;
    const shouldSkipLivePayloadCapture = !!(tab.payload
      && !tab.payloadDirty
      && !shouldCaptureLivePayloadForSave
      && allowSkipLivePayloadCapture
      && (canonicalSnapshot || cleanTabSkipEligible || lifecycleCleanPayloadSkipEligible)
      && (canonicalSnapshot || explicitSkipLivePayloadCapture || reasonSkipEligible || lifecycleSkipEligible));
    const shouldCaptureRenderCache = () => options.captureRenderCache === true
      && !(options.captureRenderCacheIfNeeded === true && tabHasCurrentRenderCacheCheckpoint(tab));
    const captureRenderCacheOnly = () => {
      if (!shouldCaptureRenderCache()) {
        return null;
      }
      try {
        return captureAndStoreRenderCache(tab, config, {
          reason,
          disablePrune: options.disableRenderCachePrune === true,
          preserveTabIds: options.preserveRenderCacheTabIds || []
        });
      } catch (err) {
        console.error('persistActiveTabState render cache error', { tabId: tab.id, type: tab.type, err });
        return null;
      }
    };
    if (shouldSkipLivePayloadCapture) {
      const previousLayoutSignature = tab.layoutSignature || null;
      if (Shared.workspaceTabs?.captureRuntimeState) {
        Shared.workspaceTabs.captureRuntimeState(tab, tab.type, config, {
          reason
        });
      }
      const preserveCanonicalLayout = !!(
        tab.layoutState
        && tab.layoutSignature
        && !layoutOnlyDirtyAtEntry
        && (canonicalSnapshot || tabHasCurrentRenderCacheCheckpoint(tab))
        && options.forceLiveLayoutCapture !== true
      );
      let skippedLayoutChanged = false;
      if (preserveCanonicalLayout) {
        console.debug('Debug: persistActiveTabState preserved canonical layout for exact checkpoint', {
          tabId: tab.id,
          type: tab.type,
          reason,
          layoutSignatureLength: tab.layoutSignature.length
        });
      } else {
        const skippedLayoutCapture = captureExactTabLayoutClone(tab, reason);
        if (skippedLayoutCapture.captured) {
          const skippedLayoutClone = skippedLayoutCapture.clone;
          syncTabLayoutAspectStateFromClone(tab, skippedLayoutClone);
          tab.layoutState = skippedLayoutClone;
          tab.layoutSignature = serializePayloadSignature(skippedLayoutClone);
          skippedLayoutChanged = previousLayoutSignature !== tab.layoutSignature;
          if (skippedLayoutChanged) {
            tab.layoutVersion = Number(tab.layoutVersion || 0) + 1;
          }
          tab.layoutDirty = false;
          tab.layoutDirtyReason = '';
          if (skippedLayoutChanged) {
            if (shouldInvalidateArchiveOnLayoutSignatureChange(tab, options)) {
              clearTabArchiveRenderCache(tab, { reason: options.reason || 'layout-changed-skip' });
            } else {
              console.debug('Debug: archive render cache preserved across layout signature drift (skip path)', {
                tabId: tab.id,
                type: tab.type || null,
                reason: options.reason || 'layout-changed-skip',
                origin: options.origin || null
              });
            }
          }
        } else {
          console.warn('persistActiveTabState kept previous layout because exact tab layout capture failed', {
            tabId: tab.id,
            type: tab.type,
            reason,
            previousLayoutSignature
          });
        }
      }
      if (!workspaceState.loadedWorkspaces) {
        workspaceState.loadedWorkspaces = {};
      }
      if (workspaceState.activeTabId === tab.id) {
        workspaceState.loadedWorkspaces[tab.id] = {
          tabId: tab.id,
          type: tab.type || null,
          payloadSignature: tab.payloadSignature,
          layoutSignature: tab.layoutSignature
        };
        const capturedUiState = captureWorkspaceUiState(tab);
        if (capturedUiState) {
          tab.uiState = capturedUiState;
        }
      }
      captureRenderCacheOnly();
      if (previews && typeof previews.updateTabPreviewFromWorkspace === 'function') {
        previews.updateTabPreviewFromWorkspace(tab, config, {
          reason: options.reason || 'persist-active-skip',
          forceCapture: skippedLayoutChanged
        });
      }
      // Best-effort drift probe for clean tabs whose live payload capture is skipped.
      // For explicit save/user/regression snapshots we now promote detected drift into
      // the authoritative tab payload to prevent stale reopen payloads.
      let driftHealed = false;
      if (!canonicalSnapshot && !layoutOnlyDirtyAtEntry && shouldRunSkippedPayloadDriftProbe(reason, options) && typeof config.getPayload === 'function') {
        try {
          const probe = config.getPayload({
            tabId: tab.id,
            type: tab.type,
            reason: `${reason}:skipped-drift-probe`,
            origin: options.origin || null
          });
          if (probe) {
            const probeSig = serializePayloadSignature(probe);
            if (probeSig && tab.payloadSignature && probeSig !== tab.payloadSignature) {
              const changedTopLevelKeys = describeTopLevelPayloadDrift(tab.payload, probe);
              const shouldPromote = shouldPromoteSkippedPayloadDrift(reason, options);
              const driftLog = {
                tabId: tab.id,
                type: tab.type,
                reason,
                origin: options.origin || null,
                changedTopLevelKeys,
                changedTopLevelKeysText: changedTopLevelKeys.join(','),
                cachedSignatureLength: tab.payloadSignature.length,
                liveSignatureLength: probeSig.length
              };
              if (shouldPromote) {
                const changed = assignTabPayload(tab, clonePayload(probe), {
                  reason: `${reason}:skipped-drift-promote`
                });
                markTabPayloadFlushed(tab, `${reason}:skipped-drift-promote`);
                if (changed) {
                  clearTabRenderCache(tab, { reason: `${reason}:skipped-drift-promote` });
                  clearTabArchiveRenderCache(tab, { reason: `${reason}:skipped-drift-promote` });
                  driftHealed = true;
                  console.debug('Debug: persistActiveTabState skipped-path drift observed and promoted', driftLog);
                }
              } else if (shouldWarnOnPayloadDrift()) {
                console.warn('persistActiveTabState DRIFT on skipped path (clean tab projects different payload)', driftLog);
              } else {
                console.debug('Debug: persistActiveTabState skipped-path drift observed', driftLog);
              }
            }
          }
        } catch (err) {
          console.debug('Debug: persistActiveTabState skipped-path drift probe failed', {
            tabId: tab.id,
            type: tab.type,
            reason,
            message: err?.message || String(err)
          });
        }
      }
      if (driftHealed && previews && typeof previews.updateTabPreviewFromWorkspace === 'function') {
        previews.updateTabPreviewFromWorkspace(tab, config, {
          reason: `${options.reason || 'persist-active-skip'}:drift-heal-preview`,
          forceCapture: true
        });
      }
      // Snapshot callers need a receipt for the accepted endpoint, even
      // when no live capture was necessary. Keep this distinct from a fresh
      // live layout read (required by presentation-edit preparation).
      if (canonicalSnapshot && preserveCanonicalLayout && options.captureReceipt
        && typeof options.captureReceipt === 'object') {
        const accepted = workspaceState.tabs.includes(tab)
          && workspaceState.activeTabId === tab.id
          && !tab.payloadDirty && !tab.layoutDirty && !tab.linkedDatasetProjectionPending
          && tab.payloadSignature === serializePayloadSignature(tab.payload)
          && tab.layoutSignature === serializePayloadSignature(tab.layoutState);
        options.captureReceipt.captured = accepted;
        options.captureReceipt.exactLayout = false;
        options.captureReceipt.source = accepted ? 'canonical-checkpoint' : null;
      }
      console.debug('Debug: persistActiveTabState skipped live payload capture', {
        tabId: tab.id,
        type: tab.type,
        reason,
        driftHealed,
        payloadDirty: !!tab.payloadDirty,
        userModified: !!tab.userModified
      });
      return false;
    }
    // If the tab has been loaded from disk but its component has never bound to it
    // (no entry in loadedWorkspaces), getPayload() will read live state that doesn't
    // match the loaded-from-disk payload — typically returning null/empty because
    // the component's data structures haven't been hydrated yet. Persisting that
    // partial state would overwrite the authoritative archive payload. Skip.
    const isAutosaveLikeReason = snapshotIntent.reasonSkippable === true
      || (snapshotIntent.reasonSkippable !== false && isLiveCaptureSkippableReason(reason));
    if (isAutosaveLikeReason && tab.payload && !workspaceState.loadedWorkspaces?.[tab.id]) {
      console.debug('Debug: persistActiveTabState skipped (tab not bound)', {
        tabId: tab.id,
        type: tab.type,
        reason
      });
      return false;
    }
    try {
      const payload = config.getPayload({
        tabId: tab.id,
        type: tab.type,
        reason: `${reason}:authoritative-capture`,
        origin: options.origin || null
      });
      let payloadClone = clonePayload(payload);
      if (Shared.workspaceTabs?.captureSharedPayloadState) {
        Shared.workspaceTabs.captureSharedPayloadState(tab, tab.type, payloadClone, config, {
          reason
        });
      }
      if (tab.datasetId && tab.linkGroupId && linkedDatasetStore) {
        const authoritative = linkedDatasetStore.snapshot(tab.datasetId);
        payloadClone = Shared.linkedDatasets.projectPayload(payloadClone, authoritative.data, {
          binding: tab.dataBindings[0],
          preserveShape: !tab.dataBindings[0]?.projection
        });
      }
      if (typeof config.roundTripPayload === 'function') {
        try {
          const roundTripResult = config.roundTripPayload(payloadClone, {
            tab,
            tabId: tab.id,
            type: tab.type,
            reason,
            origin: options.origin || null
          });
          if (roundTripResult && roundTripResult.ok === false) {
            console.warn('Debug: persistActiveTabState payload round-trip self-test failed', {
              tabId: tab.id,
              type: tab.type,
              reason,
              changedTopLevelKeys: roundTripResult.changedTopLevelKeys || null,
              error: roundTripResult.error || null
            });
          }
        } catch (err) {
          console.error('persistActiveTabState payload round-trip self-test error', { tabId: tab.id, type: tab.type, reason, err });
        }
      }
      const layoutSnapshot = captureTabLayoutSnapshot(tab, { reason });
      const layoutCapture = layoutSnapshot?.layoutCapture || { captured: false };
      const layoutClone = layoutSnapshot?.layoutClone || clonePayload(tab.layoutState || null);
      if (layoutCapture.captured) {
        syncTabLayoutAspectStateFromClone(tab, layoutClone);
      } else {
        console.warn('persistActiveTabState will reuse previous layout because exact tab layout capture failed', {
          tabId: tab.id,
          type: tab.type,
          reason,
          previousLayoutSignature: tab.layoutSignature || null
        });
      }
      const previousLayoutSignature = tab.layoutSignature || null;
      // Drift detector: when the live read produces a different signature than the
      // clean cached payload, *something* in the component mutated state without
      // routing through markTabUserModified / updateTabPayload. Surface the offender
      // by name so we can find and migrate it. Skipped in production-disabled debug,
      // and skipped when payloadDirty is true (in which case drift is expected).
      if (!tab.payloadDirty && tab.payload && payloadClone) {
        const livePayloadSignature = serializePayloadSignature(payloadClone);
        const previousPayloadSignature = tab.payloadSignature || null;
        if (previousPayloadSignature && livePayloadSignature !== previousPayloadSignature) {
          const changedTopLevelKeys = describeTopLevelPayloadDrift(tab.payload, payloadClone);
          const driftLog = {
            tabId: tab.id,
            type: tab.type || null,
            reason,
            origin: options.origin || null,
            changedTopLevelKeys,
            changedTopLevelKeysText: changedTopLevelKeys.join(','),
            previousSignatureLength: previousPayloadSignature.length,
            liveSignatureLength: livePayloadSignature.length
          };
          if (shouldWarnOnPayloadDrift()) {
            console.warn('persistActiveTabState payload drift detected (clean tab projected a different signature)', driftLog);
          } else {
            console.debug('Debug: persistActiveTabState payload drift observed (auto-healed by live capture)', driftLog);
          }
        }
      }
      const changed = assignTabPayload(tab, payloadClone, { reason, [completedOwnerCapture]:true });
      markTabPayloadFlushed(tab, reason);
      tab.layoutState = layoutClone;
      tab.layoutSignature = serializePayloadSignature(layoutClone);
      const layoutChanged = previousLayoutSignature !== tab.layoutSignature;
      if (layoutChanged) {
        tab.layoutVersion = Number(tab.layoutVersion || 0) + 1;
      }
      if (layoutChanged) {
        if (shouldInvalidateArchiveOnLayoutSignatureChange(tab, options)) {
          clearTabArchiveRenderCache(tab, { reason: options.reason || 'layout-changed' });
        } else {
          console.debug('Debug: archive render cache preserved across layout signature drift', {
            tabId: tab.id,
            type: tab.type || null,
            reason: options.reason || 'layout-changed',
            origin: options.origin || null
          });
        }
      }
      const previewNeedsCapture = options.forcePreviewCapture === true
        || changed
        || layoutChanged
        || (tab.previewSignature !== tab.payloadSignature)
        || (tab.layoutSignature && tab.previewMeta?.layoutSignature !== tab.layoutSignature);
      let previewChanged = false;
      if (previews && typeof previews.updateTabPreviewFromWorkspace === 'function') {
        previewChanged = previews.updateTabPreviewFromWorkspace(tab, config, {
          reason: options.reason || 'persist-active',
          forceCapture: previewNeedsCapture
        });
      } else {
        console.debug('Debug: persistActiveTabState preview skipped', {
          tabId: tab.id,
          hasPreviews: !!previews
        });
      }
      if (shouldCaptureRenderCache()) {
        try {
          const captured = captureAndStoreRenderCache(tab, config, {
            reason: options.reason || 'persist-active',
            disablePrune: options.disableRenderCachePrune === true,
            preserveTabIds: options.preserveRenderCacheTabIds || []
          });
          console.debug('Debug: workspace render cache captured', {
            tabId: tab.id,
            type: tab.type,
            hasCache: !!captured
          });
        } catch (err) {
          console.error('persistActiveTabState render cache error', { tabId: tab.id, type: tab.type, err });
        }
      }
      if (!workspaceState.loadedWorkspaces) {
        workspaceState.loadedWorkspaces = {};
      }
      if (workspaceState.activeTabId === tab.id) {
        workspaceState.loadedWorkspaces[tab.id] = {
          tabId: tab.id,
          type: tab.type || null,
          payloadSignature: tab.payloadSignature,
          layoutSignature: tab.layoutSignature
        };
      }
      // Capture workspace UI state for the active tab (toolbar sub-page + per-component
      // state like table scroll/selection). Inactive tabs aren't mounted, so their state
      // isn't accessible — they keep whatever uiState they previously had.
      if (workspaceState.activeTabId === tab.id) {
        const captured = captureWorkspaceUiState(tab);
        if (captured) {
          tab.uiState = captured;
        }
      }
      if (changed || layoutChanged) {
        const lifecyclePersist = isLifecycleDirtyReason(reason, options || {});
        if (!lifecyclePersist) {
          tab.userModified = true;
          tab.lastUserModifiedReason = reason;
          tab.lastUserModifiedAt = Date.now();
        }
        // Recovery snapshots and beforeunload captures for tracked pending control changes read
        // live state to persist it; they must NOT advance the session revision. Doing so re-dirties
        // the session, which reschedules another recovery write, whose capture re-detects layout
        // drift, and so on. Update tab.payload/layout for the snapshot but leave the revision alone.
        if (!snapshotIntent.snapshotCapture) {
          markSessionDirty(options.reason || 'tab-state-updated', {
            tabId: tab.id,
            type: tab.type,
            layoutChanged,
            origin: lifecyclePersist ? 'lifecycle' : (options.origin || null)
          });
        }
      }
      // Export runtime only after the owner payload and user revision commit.
      Shared.workspaceTabs?.captureRuntimeState?.(tab, tab.type, config, { reason });
      console.debug('Debug: workspace state persisted', {
        tabId: tab.id,
        type: tab.type,
        hasPayload: !!tab.payload,
        changed,
        previewChanged,
        hasLayout: !!tab.layoutState,
        layoutChanged
      });
      if (options.captureReceipt && typeof options.captureReceipt === 'object') {
        options.captureReceipt.captured = !!(payloadClone && typeof payloadClone === 'object' && layoutCapture.captured);
        options.captureReceipt.exactLayout = !!(layoutCapture.raw && !layoutCapture.fallback);
        options.captureReceipt.source = options.captureReceipt.captured ? 'live-capture' : null;
      }
      return changed;
    } catch (err) {
      console.error('persistActiveTabState error', { tabId: tab.id, type: tab.type, err });
      return false;
    }
  }

  function readPanelVisibility(tab) {
    const visibility = tab?.uiState?.panelVisibility;
    return { graph: visibility?.graph !== false, statistics: visibility?.statistics !== false };
  }

  function writePanelVisibility(tab, visibility) {
    const uiState = { ...tab.uiState };
    if (visibility.graph && visibility.statistics) delete uiState.panelVisibility;
    else uiState.panelVisibility = visibility;
    tab.uiState = Object.keys(uiState).length ? uiState : null;
  }

  function copyPanelVisibility(source, target) {
    writePanelVisibility(target, readPanelVisibility(source));
  }

  // Clearing is the accepted hide transition for the owner's tab preview.
  // Main.previews owns the remaining projection and pending-work cleanup.
  function clearHiddenTabPreview(tab, reason) {
    if (readPanelVisibility(tab).graph) return;
    const previews = Main.previews;
    if (typeof previews?.clearTabPreview === 'function') {
      previews.clearTabPreview(tab, { reason });
      return;
    }
    tab.previewMarkup = null;
    tab.previewSignature = null;
    tab.previewMeta = null;
  }

  function setPanelVisibility(tabLike, panel, visible) {
    const tab = resolveTab(tabLike);
    const undo = Shared.undoManager;
    if (!tab || (panel !== 'graph' && panel !== 'statistics') || typeof visible !== 'boolean'
      || typeof undo?.record !== 'function') return false;
    const documentGeneration = workspaceState.documentGeneration;
    const canEdit = () => {
      if (workspaceState.documentGeneration !== documentGeneration || getActiveTab() !== tab
        || tab.isWelcome || workspaceState.documentOperation?.active || workspaceState.prismImportOperation?.active) return false;
      const root = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type);
      return root?.isConnected && !root.hidden && root.dataset.workspaceTabId === tab.id;
    };
    if (!canEdit() || readPanelVisibility(tab)[panel] === visible) return false;
    undo.flushPendingTransactions('panel-visibility', { tabId: tab.id });
    if (!canEdit()) return false;
    const before = readPanelVisibility(tab)[panel];
    if (before === visible) return false;

    const layout = Shared.componentLayout;
    const workspace = tab.layoutState?.workspace;
    const revealFromMaximizedTable = visible && workspace?.tableFraction === 1
      && (panel === 'graph' || layout?.getPanelVisibility?.(tab)?.statisticsAvailable === true);
    const beforeSplit = revealFromMaximizedTable ? clonePayload(workspace) : undefined;
    const remembered = beforeSplit?.lastExpandedTableFraction
      ?? (beforeSplit && layout?.getDefaultStateFor?.(tab.type, { tabId: tab.id, exact: true })
        ?.workspace?.tableFraction);
    const afterSplit = beforeSplit === undefined ? undefined
      : (Number.isFinite(remembered) && remembered > 0 && remembered < 1
        ? { version: 1, tableFraction: remembered } : null);
    const project = (value, split) => {
      layout?.syncPanelVisibility?.(tab, split);
      Shared.workspaceToolbar?.refreshPanelVisibility?.(tab);
      if (panel === 'graph' && value === false) {
        clearHiddenTabPreview(tab, 'panel-visibility-hidden');
      }
    };
    const apply = (value, split) => {
      const visibility = { ...readPanelVisibility(tab), [panel]: value };
      if (split !== undefined) {
        return commitTabLayout(tab, { ...tab.layoutState, workspace: split }, {
          reason: 'panel-visibility',
          installAcceptedOwner() {
            writePanelVisibility(tab, visibility);
            project(value, split);
          }
        });
      }
      const workRevision = getComponentWorkRevision(tab);
      writePanelVisibility(tab, visibility);
      advanceDocumentRevision(tab);
      visibilityOnlyRevisions.set(tab, { saveRevision: tab.userRevision, workRevision });
      project(value);
      markSessionDirty('panel-visibility', {
        tabId: tab.id, origin: 'user', affectsPayload: false, userRevisionAdvanced: true
      });
      return true;
    };
    const replay = (expected, value, expectedSplit, split) => {
      if (!canEdit() || readPanelVisibility(tab)[panel] !== expected) return undo.BLOCKED;
      if (expectedSplit !== undefined
        && serializePayloadSignature(tab.layoutState?.workspace ?? null) !== serializePayloadSignature(expectedSplit)) {
        return undo.BLOCKED;
      }
      return apply(value, split) || undo.BLOCKED;
    };

    let notifyHistory;
    if (!undo.record({
      tabId: tab.id, label: `panel-visibility:${panel}`,
      undo: () => replay(visible, before, afterSplit, beforeSplit),
      redo: () => replay(before, visible, beforeSplit, afterSplit)
    }, { deferNotification: notify => { notifyHistory = notify; } })) return false;
    const changed = apply(visible, afterSplit);
    notifyHistory?.();
    return changed;
  }

  function setExportOptions(tabLike, options = {}) {
    const tab = resolveTab(tabLike);
    if (!tab || tab.isWelcome) return false;
    const transparentBackground = options.transparentBackground === true;
    if ((tab.uiState?.export?.transparentBackground === true) === transparentBackground) return false;
    tab.uiState = {
      ...tab.uiState,
      export: { ...tab.uiState?.export, transparentBackground }
    };
    markTabUserModified(tab, 'export-background', { affectsPayload: false, captureCanonical: false });
    return true;
  }

  // Capture the active projections while retaining other owner UI preferences.
  function captureWorkspaceUiState(tab) {
    if (!tab || tab.isWelcome || !tab.type) {
      return null;
    }
    const toolbar = captureWorkspaceToolbarUiState(tab);
    const componentUi = captureWorkspaceComponentUiState(tab);
    if (!toolbar && !componentUi && !tab.uiState) {
      return null;
    }
    const merged = Object.assign({}, tab.uiState || {});
    if (toolbar) {
      Object.assign(merged, toolbar);
    }
    if (componentUi) {
      merged.component = Object.assign({}, merged.component || {}, componentUi);
    }
    return merged;
  }

  // Top-level workspace UI-state apply for the active tab. Restores the toolbar sub-page
  // and dispatches the per-component state. Each leg is best-effort and isolated by its
  // own try/catch so a flaky component cannot prevent the rest of the activation path.
  function applyWorkspaceUiState(tab, options = {}) {
    if (!tab || !tab.uiState || tab.isWelcome) {
      return false;
    }
    let appliedAny = false;
    try {
      if (applyWorkspaceToolbarUiState(tab, options)) {
        appliedAny = true;
      }
    } catch (err) {
      console.error('applyWorkspaceUiState toolbar error', { tabId: tab.id, type: tab.type, err });
    }
    if (tab.uiState.component) {
      try {
        if (applyWorkspaceComponentUiState(tab, options)) {
          appliedAny = true;
        }
      } catch (err) {
        console.error('applyWorkspaceUiState component error', { tabId: tab.id, type: tab.type, err });
      }
    }
    return appliedAny;
  }

  // Capture per-component UI state via the registry hook (component opts in by exposing
  // captureUiState on its public API and the registry forwarder). Returns null if the
  // active tab type doesn't expose the hook or returns nothing meaningful.
  function captureWorkspaceComponentUiState(tab) {
    if (!tab || tab.isWelcome || !tab.type) {
      return null;
    }
    const config = window.Main?.components?.registry?.[tab.type] || null;
    if (!config || typeof config.captureUiState !== 'function') {
      return null;
    }
    try {
      const captured = config.captureUiState({ tabId: tab.id, type: tab.type });
      if (captured && typeof captured === 'object' && Object.keys(captured).length > 0) {
        return captured;
      }
    } catch (err) {
      console.error('captureWorkspaceComponentUiState error', { tabId: tab.id, type: tab.type, err });
    }
    return null;
  }

  function applyWorkspaceComponentUiState(tab, options = {}) {
    if (!tab || tab.isWelcome || !tab.type || !tab.uiState || !tab.uiState.component) {
      return false;
    }
    const config = window.Main?.components?.registry?.[tab.type] || null;
    if (!config || typeof config.applyUiState !== 'function') {
      return false;
    }
    try {
      return !!config.applyUiState(tab.uiState.component, {
        tabId: tab.id,
        type: tab.type,
        reason: options.reason || 'apply-component-uiState'
      });
    } catch (err) {
      console.error('applyWorkspaceComponentUiState error', { tabId: tab.id, type: tab.type, err });
      return false;
    }
  }

  function captureWorkspaceToolbarUiState(tab) {
    if (!tab || tab.isWelcome || !tab.type) {
      return null;
    }
    let mountedRoot = null;
    try {
      mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type) || null;
    } catch (err) {
      console.error('captureWorkspaceToolbarUiState getMountedRoot error', { tabId: tab.id, type: tab.type, err });
      mountedRoot = null;
    }
    const toolbar = mountedRoot?.querySelector?.('.workspace-toolbar');
    if (!toolbar || !toolbar.dataset) {
      return null;
    }
    const captured = {};
    const activeSection = String(toolbar.dataset.toolbarActiveSection || '').trim();
    const manualSection = String(toolbar.dataset.toolbarManualSection || '').trim();
    if (activeSection) {
      captured.toolbarActiveSection = activeSection;
    }
    if (manualSection && manualSection !== activeSection) {
      captured.toolbarManualSection = manualSection;
    }
    return Object.keys(captured).length ? captured : null;
  }

  function applyWorkspaceToolbarUiState(tab, options = {}) {
    if (!tab || tab.isWelcome || !tab.type || !tab.uiState) {
      return false;
    }
    const desiredSection = String(tab.uiState.toolbarActiveSection || '').trim();
    if (!desiredSection) {
      return false;
    }
    let mountedRoot = null;
    try {
      mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type) || null;
    } catch (err) {
      console.error('applyWorkspaceToolbarUiState getMountedRoot error', { tabId: tab.id, type: tab.type, err });
      mountedRoot = null;
    }
    const toolbar = mountedRoot?.querySelector?.('.workspace-toolbar');
    if (!toolbar || typeof Shared.workspaceToolbar?.activateSectionById !== 'function') {
      // Fall back to direct dataset manipulation if no helper is exported. The toolbar
      // module's setToolbarActiveSection is internal, but the dataset is the source of
      // truth read by syncToolbarContextSection on the next interaction.
      if (toolbar && toolbar.dataset) {
        toolbar.dataset.toolbarActiveSection = desiredSection;
        if (tab.uiState.toolbarManualSection) {
          toolbar.dataset.toolbarManualSection = String(tab.uiState.toolbarManualSection);
        }
        // Toggle the visible section/tab classes manually since we have no helper.
        const sections = toolbar.querySelectorAll('.workspace-toolbar__section[data-toolbar-section-id]');
        let matched = false;
        sections.forEach(section => {
          const isActive = section.dataset.toolbarSectionId === desiredSection;
          section.classList.toggle('workspace-toolbar__section--active', isActive);
          section.toggleAttribute('hidden', !isActive);
          if (isActive) matched = true;
        });
        if (matched) {
          const tabs = toolbar.querySelectorAll('.workspace-toolbar__tab[data-toolbar-section-target]');
          tabs.forEach(tabEl => {
            const isActive = tabEl.dataset.toolbarSectionTarget === desiredSection;
            tabEl.classList.toggle('workspace-toolbar__tab--active', isActive);
            tabEl.setAttribute('aria-selected', isActive ? 'true' : 'false');
            tabEl.tabIndex = isActive ? 0 : -1;
          });
          console.debug('Debug: workspace toolbar uiState applied via fallback', {
            tabId: tab.id,
            type: tab.type,
            section: desiredSection,
            reason: options.reason || 'apply-uiState'
          });
          return true;
        }
      }
      return false;
    }
    try {
      const activated = Shared.workspaceToolbar.activateSectionById(toolbar, desiredSection, {
        manual: true,
        clearContext: true,
        resetOverflow: true
      });
      if (!activated) {
        return false;
      }
      console.debug('Debug: workspace toolbar uiState applied', {
        tabId: tab.id,
        type: tab.type,
        section: desiredSection,
        reason: options.reason || 'apply-uiState'
      });
      return true;
    } catch (err) {
      console.error('applyWorkspaceToolbarUiState error', { tabId: tab.id, type: tab.type, err });
      return false;
    }
  }

  function getRenderCacheOwnerTabId(cache) {
    return Shared.renderCacheSchema?.getOwnerTabId?.(cache) || null;
  }

  function getRenderCacheComponentType(cache) {
    return Shared.renderCacheSchema?.getComponentType?.(cache) || null;
  }

  function renderCacheProvenanceMatchesTab(cache, tab, options = {}) {
    if (!cache || typeof cache !== 'object' || !tab) {
      return false;
    }
    return Shared.renderCacheSchema?.matches?.(cache, {
      tabId: tab.id,
      component: tab.type,
      payload: tab.payload
    }, {
      requireVersion: options.requireVersion === true,
      requireComplete: options.requireComplete !== false
    }) === true;
  }

  function updateRenderCacheCartesianPayloadSignature(cache, payloadSignature) {
    const metadata = cache?.__graphitixRenderCache;
    const cartesian = metadata?.cartesianLayout;
    if (!cartesian || typeof cartesian !== 'object') {
      return cache;
    }
    return {
      ...cache,
      __graphitixRenderCache: {
        ...metadata,
        cartesianLayout: {
          ...cartesian,
          payloadSignature: payloadSignature || null
        }
      }
    };
  }

  function matchesArchivedSignature(value, storedSignature) {
    return !!storedSignature && (
      storedSignature === serializePayloadSignature(value)
      || storedSignature === serializePayloadSignatureWithPolicy(value, 'matrix-only')
      || storedSignature === serializePayloadSignatureWithPolicy(value, 'legacy-matrix-stamps')
    );
  }

  function resolveRehomedArchiveCacheSignatures(tabData, clonedPayload, clonedLayout, targetTabId) {
    const archiveCache = tabData?.archiveRenderCache;
    if (!archiveCache || typeof archiveCache !== 'object') {
      return { valid: false, payloadSignature: null, layoutSignature: null };
    }
    const storedPayloadSignature = tabData.archiveRenderCacheSignature || null;
    const storedLayoutSignature = tabData.archiveRenderCacheLayoutSignature || null;
    const sourceRuntimeTabId = String(tabData.archiveRuntimeTabId || tabData.runtimeTabId || '').trim() || null;
    const embeddedOwnerTabId = getRenderCacheOwnerTabId(archiveCache);
    const embeddedComponentType = getRenderCacheComponentType(archiveCache);
    const expectedComponentType = String(tabData?.type || '').trim() || null;
    const ownerProvenanceValid = !!sourceRuntimeTabId
      && !!embeddedOwnerTabId
      && embeddedOwnerTabId === sourceRuntimeTabId;
    const componentProvenanceValid = !!expectedComponentType
      && !!embeddedComponentType
      && embeddedComponentType === expectedComponentType;
    const schemaProvenanceValid = renderCacheProvenanceMatchesTab(archiveCache, {
      id: sourceRuntimeTabId,
      type: expectedComponentType,
      payload: clonedPayload
    }, { requireVersion: true });
    const minorGeometryCurrent = Shared.renderCacheSchema.isMinorDensityGeometryCurrent(
      Shared.renderCacheSchema.getMetadata(archiveCache), expectedComponentType, clonedPayload);
    const payloadProvenanceValid = matchesArchivedSignature(tabData.payload || null, storedPayloadSignature);
    const layoutProvenanceValid = matchesArchivedSignature(tabData.layout || null, storedLayoutSignature);
    const cartesianProvenance = archiveCache?.__graphitixRenderCache?.cartesianLayout || null;
    const cartesianProvenanceValid = !cartesianProvenance || (
      cartesianProvenance.complete === true
      && String(cartesianProvenance.owner?.tabId || '') === String(sourceRuntimeTabId || '')
      && String(cartesianProvenance.owner?.component || '') === String(expectedComponentType || '')
      && Number(cartesianProvenance.publicationGeneration) > 0
      && cartesianProvenance.payloadSignature === storedPayloadSignature
      && cartesianProvenance.layoutSignature === storedLayoutSignature
    );
    if (!ownerProvenanceValid || !componentProvenanceValid || !schemaProvenanceValid || !payloadProvenanceValid || !layoutProvenanceValid || !cartesianProvenanceValid) {
      const cacheVersion = Number(archiveCache?.__graphitixRenderCache?.version);
      const currentCacheVersion = Number(Shared.renderCacheSchema?.SCHEMA_VERSION);
      console.debug('Debug: session rejected archive render cache provenance', {
        targetTabId,
        type: tabData?.type || null,
        sourceRuntimeTabId,
        embeddedOwnerTabId,
        embeddedComponentType,
        expectedComponentType,
        ownerProvenanceValid,
        componentProvenanceValid,
        schemaProvenanceValid,
        payloadProvenanceValid,
        layoutProvenanceValid,
        cartesianProvenanceValid
      });
      emitRenderCacheEvent({
        tabId: targetTabId,
        component: tabData?.type,
        phase: 'runtime-rehome',
        outcome: 'rejected',
        reason: !ownerProvenanceValid
          ? (embeddedOwnerTabId ? 'owner-mismatch' : 'owner-missing')
          : (!componentProvenanceValid
            ? (embeddedComponentType ? 'component-mismatch' : 'component-missing')
            : (!schemaProvenanceValid
              ? (Number.isFinite(cacheVersion) && cacheVersion === currentCacheVersion
                ? (minorGeometryCurrent ? 'render-cache-schema-invalid' : 'minor-density-geometry-version-mismatch')
                : 'schema-version-mismatch')
              : (!payloadProvenanceValid
                ? 'payload-signature-mismatch'
                : (!layoutProvenanceValid ? 'layout-signature-mismatch' : 'cartesian-publication-provenance-mismatch')))),
        source: 'archive',
        cacheOwnerTabId: embeddedOwnerTabId,
        runtimeOwnerTabId: targetTabId,
        payloadSignature: storedPayloadSignature,
        layoutSignature: storedLayoutSignature,
        details: {
          sourceRuntimeTabId,
          embeddedComponentType,
          expectedComponentType,
          ownerProvenanceValid,
          componentProvenanceValid,
          schemaProvenanceValid,
          payloadProvenanceValid,
          layoutProvenanceValid,
          cartesianProvenanceValid
        }
      });
      return { valid: false, payloadSignature: null, layoutSignature: null };
    }
    return {
      valid: true,
      payloadSignature: serializePayloadSignature(clonedPayload || null),
      layoutSignature: serializePayloadSignature(clonedLayout || null)
    };
  }

  function rehomeCartesianArchiveCacheProvenance(cache, targetTabId, componentType, signatures) {
    const cartesian = cache?.__graphitixRenderCache?.cartesianLayout;
    if (!cartesian || !signatures?.valid) {
      return cache;
    }
    cartesian.owner = {
      ...(cartesian.owner && typeof cartesian.owner === 'object' ? cartesian.owner : {}),
      tabId: targetTabId,
      component: componentType
    };
    cartesian.payloadSignature = signatures.payloadSignature;
    cartesian.layoutSignature = signatures.layoutSignature;
    return cache;
  }

  const WORKSPACE_REPLACEMENT_STATE_KEYS = [
    'tabs',
    'activeTabId',
    'nextId',
    'pendingDuplicateSource',
    'lastActiveGraphId',
    'loadedWorkspaces',
    'renderedWorkspaceByType',
    'renameFocusId',
    'pendingClosePrompt',
    'sessionFileHandle',
    'sessionFileName',
    'sessionFilePath',
    'sessionFileScope',
    'sessionFileTabId',
    'sessionFileTargetKind',
    'sessionDirty',
    'sessionUserDirty',
    'unscopedUserDirty',
    'sessionRevision',
    'sourceDocuments',
    'projectDetails',
    'draggingTabId',
    'dragStartIndex',
    'dragOverTabId',
    'dragInsertBefore'
  ];

  function captureWorkspaceReplacementState() {
    const snapshot = {};
    WORKSPACE_REPLACEMENT_STATE_KEYS.forEach(key => {
      snapshot[key] = workspaceState[key];
    });
    return snapshot;
  }

  function restoreWorkspaceReplacementState(snapshot) {
    WORKSPACE_REPLACEMENT_STATE_KEYS.forEach(key => {
      workspaceState[key] = snapshot[key];
    });
  }

  // Schema migration precedes owner publication, including never-mounted tabs.
  // Box legacy center ratios and their canonical body gaps are render-equivalent.
  // Keep the original archive payload available for cache provenance validation.
  function migrateRestoredPayload(type, payload) {
    const spacing = payload?.config?.groupSpacing;
    if (type !== 'box' || !spacing || typeof spacing !== 'object'
      || Object.hasOwn(spacing, 'version')) return payload;
    const config = { ...payload.config };
    const canonical = Shared.cartesianLayout.categoricalGroupSpacing.normalize(spacing);
    if (canonical) config.groupSpacing = canonical;
    else delete config.groupSpacing;
    return { ...payload, config };
  }

  function stageSessionTabs(tabs, startId) {
    const priorTabs = workspaceState.tabs;
    const priorNextId = workspaceState.nextId;
    const welcomeAndGraphTabs = [];
    const graphTabs = [];
    let nextId = Math.max(1, Number(startId) || 1);
    try {
      workspaceState.tabs = welcomeAndGraphTabs;
      workspaceState.nextId = nextId;
      const welcomeTab = createTab({ title: 'Welcome', isWelcome: true, allowClose: false });
      welcomeAndGraphTabs.push(welcomeTab);
      tabs.forEach((tabData, index) => {
        if (!tabData || typeof tabData.type !== 'string') {
          console.warn('applySessionData skipping invalid tab', { index, tabData });
          return;
        }
        const predictedRuntimeTabId = `workspace-${workspaceState.nextId}`;
        const sourcePayload = clonePayload(tabData.payload) || null;
        const clonedMatrixSignatures = rehomeTabScopedState(tabData.matrixSignatures || [], predictedRuntimeTabId);
        restorePayloadMatrixSignatures(sourcePayload, clonedMatrixSignatures);
        const clonedPayload = migrateRestoredPayload(tabData.type, sourcePayload);
        const clonedLayout = rehomeTabScopedState(tabData.layout || null, predictedRuntimeTabId);
        const clonedArchiveRenderCache = tabData.archiveRenderCache && typeof tabData.archiveRenderCache === 'object'
          ? rehomeTabScopedState(tabData.archiveRenderCache, predictedRuntimeTabId)
          : null;
        const clonedUiState = tabData.uiState && typeof tabData.uiState === 'object'
          ? rehomeTabScopedState(tabData.uiState, predictedRuntimeTabId)
          : null;
        // Check the committed owner preference before rehoming a saved preview.
        const previewGeometryCurrent = readPanelVisibility({ uiState: clonedUiState }).graph
          && Shared.renderCacheSchema.isMinorDensityGeometryCurrent(
            tabData.previewMeta, tabData.type, clonedPayload);
        const clonedPreviewMeta = previewGeometryCurrent && tabData.previewMeta && typeof tabData.previewMeta === 'object'
          ? rehomeTabScopedState(tabData.previewMeta, predictedRuntimeTabId)
          : null;
        const clonedPreviewMarkup = previewGeometryCurrent && typeof tabData.previewMarkup === 'string'
          ? remapRuntimeWorkspaceString(tabData.previewMarkup, predictedRuntimeTabId)
          : null;
        const oldRuntimeIds = Array.from(collectRuntimeWorkspaceIds({
          layout: tabData.layout || null,
          previewMarkup: tabData.previewMarkup || null,
          previewMeta: tabData.previewMeta || null,
          archiveRenderCache: tabData.archiveRenderCache || null,
          uiState: tabData.uiState || null
        })).filter(id => id !== predictedRuntimeTabId);
        if (oldRuntimeIds.length) {
          console.debug('Debug: session remapped archive runtime tab ids', {
            title: tabData.title || `Workspace ${index + 1}`,
            type: tabData.type,
            targetTabId: predictedRuntimeTabId,
            oldRuntimeIds
          });
        }
        const staleRuntimeIds = [
          ...assertNoStaleRuntimeWorkspaceIds('layout', predictedRuntimeTabId, clonedLayout),
          ...assertNoStaleRuntimeWorkspaceIds('previewMeta', predictedRuntimeTabId, clonedPreviewMeta),
          ...assertNoStaleRuntimeWorkspaceIds('previewMarkup', predictedRuntimeTabId, clonedPreviewMarkup),
          ...assertNoStaleRuntimeWorkspaceIds('archiveRenderCache', predictedRuntimeTabId, clonedArchiveRenderCache),
          ...assertNoStaleRuntimeWorkspaceIds('uiState', predictedRuntimeTabId, clonedUiState)
        ];
        const rehomedArchiveCacheSignatures = resolveRehomedArchiveCacheSignatures(
          tabData,
          clonedPayload,
          clonedLayout,
          predictedRuntimeTabId
        );
        if (rehomedArchiveCacheSignatures.valid && clonedArchiveRenderCache) {
          rehomeCartesianArchiveCacheProvenance(
            clonedArchiveRenderCache,
            predictedRuntimeTabId,
            tabData.type,
            rehomedArchiveCacheSignatures
          );
        }
        if (staleRuntimeIds.length) {
          console.warn('Debug: session archive tab contains stale runtime ids after rehome', {
            title: tabData.title || `Workspace ${index + 1}`,
            type: tabData.type,
            targetTabId: predictedRuntimeTabId,
            staleRuntimeIds: Array.from(new Set(staleRuntimeIds))
          });
        }
        // Preserve only a preview proved current against the original archive.
        // Unverified historical previews retain their historical signature.
        let previewSignature = previewGeometryCurrent ? (tabData.previewSignature || null) : null;
        if (clonedPayload !== sourcePayload && clonedPreviewMarkup
          && matchesArchivedSignature(tabData.payload, previewSignature)
          && matchesArchivedSignature(tabData.layout, tabData.previewMeta?.layoutSignature)) {
          previewSignature = serializePayloadSignature(clonedPayload);
          clonedPreviewMeta.layoutSignature = serializePayloadSignature(clonedLayout);
        }
        const newTab = createTab({
          title: tabData.title || `Workspace ${index + 1}`,
          type: tabData.type,
          payload: clonedPayload,
          layoutState: clonedLayout,
          previewMarkup: clonedPreviewMarkup,
          previewSignature,
          previewMeta: clonedPreviewMeta,
          archiveRenderCache: rehomedArchiveCacheSignatures.valid ? clonedArchiveRenderCache : null,
          archiveRenderCacheSignature: rehomedArchiveCacheSignatures.payloadSignature,
          archiveRenderCacheLayoutSignature: rehomedArchiveCacheSignatures.layoutSignature,
          loadedFromArchive: true,
          userModified: false,
          payloadDirty: false,
          uiState: clonedUiState,
          datasetId: tabData.datasetId || null,
          linkGroupId: tabData.linkGroupId || null,
          dataBindings: tabData.dataBindings || [],
          linkedSourceData: tabData.linkedSourceData || null,
          linkedSourceRows: tabData.linkedSourceRows || null,
          linkedSourceRevision: tabData.linkedSourceRevision ?? null,
          linkedSourceColumns: tabData.linkedSourceColumns || null,
          linkedSourceSchema: tabData.linkedSourceSchema || null,
          prismImportName: tabData.prismImportName,
          prismBinding: tabData.prismBinding && typeof tabData.prismBinding === 'object'
            ? clonePayload(tabData.prismBinding)
            : null
        });
        graphTabs.push(newTab);
        welcomeAndGraphTabs.push(newTab);
        console.debug('Debug: session tab staged', {
          index,
          tabId: newTab.id,
          type: newTab.type,
          hasPayload: !!clonedPayload,
          hasLayout: !!clonedLayout
        });
      });
      nextId = workspaceState.nextId;
      return { tabs: welcomeAndGraphTabs, graphTabs, welcomeTab, nextId };
    } finally {
      workspaceState.tabs = priorTabs;
      workspaceState.nextId = priorNextId;
    }
  }

  async function applySessionData(session, options = {}) {
    const tabs = Array.isArray(session?.tabs) ? session.tabs : [];
    const reason = options.reason || 'session-load';
    if (typeof options.hideDuplicatePrompt === 'function') {
      options.hideDuplicatePrompt();
      console.debug('Debug: session apply requested duplicate prompt hide', { reason });
    }
    const previous = captureWorkspaceReplacementState();
    const previousLinkedData = linkedDatasetStore?.captureState?.() || null;
    // Older appends could persist the same independent scientific source ID
    // in unrelated owners. Normalize that namespace before staging; never
    // merge matrices or alter linked-group ownership to repair a collision.
    const namespacedTabs = tabs.some(tab => tab?.datasetId || tab?.payload?.sourceAxes)
      ? Shared.linkedDatasets.namespaceArchiveSources([], tabs) : tabs;
    const staged = stageSessionTabs(namespacedTabs, previous.nextId);
    // Validate the entire replacement before mutating any live workspace state.
    linkedDatasetStore?.validateTabs?.(staged.tabs);
    const requestedIndex = typeof session?.activeIndex === 'number' ? session.activeIndex : -1;
    const targetTab = (requestedIndex >= 0 && requestedIndex < staged.graphTabs.length)
      ? staged.graphTabs[requestedIndex]
      : (staged.graphTabs[0] || null);

    // Rebuild and render are inside the rollback boundary; a failing hydration
    // must never leave the old workspace with the new dataset registry.
    try {
    workspaceState.tabs = staged.tabs;
    linkedDatasetStore?.rebuildFromTabs();
    // Publish archived typography for every admitted owner, including tabs
    // that will not be mounted until the user first visits them.
    for (const tab of staged.graphTabs) {
      const styles = Shared.workspaceTabs?.readPayloadFontStyles?.(tab, tab.payload);
      if (styles) Shared.workspaceTabs.projectAcceptedFontStyles(tab, styles, { broadcast: false });
    }
    workspaceState.activeTabId = staged.welcomeTab.id;
    workspaceState.pendingDuplicateSource = null;
    workspaceState.lastActiveGraphId = null;
    workspaceState.loadedWorkspaces = {};
    workspaceState.renderedWorkspaceByType = {};
    workspaceState.renameFocusId = null;
    workspaceState.pendingClosePrompt = null;
    workspaceState.nextId = staged.nextId;
    workspaceState.draggingTabId = null;
    workspaceState.dragStartIndex = null;
    workspaceState.dragOverTabId = null;
    workspaceState.dragInsertBefore = true;
    workspaceState.sourceDocuments = Array.isArray(session?.sourceDocuments)
      ? clonePayload(session.sourceDocuments)
      : [];
    workspaceState.projectDetails = Array.isArray(session?.projectDetails)
      ? clonePayload(session.projectDetails) : [];
    if (Object.prototype.hasOwnProperty.call(options, 'fileHandle')) {
      workspaceState.sessionFileHandle = options.fileHandle;
      workspaceState.sessionFilePath = options.fileHandle?.__desktopFilePath || options.filePath || '';
    }
    if (options.fileName) {
      workspaceState.sessionFileName = options.fileName;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'filePath')) {
      workspaceState.sessionFilePath = options.filePath || workspaceState.sessionFilePath || '';
    }
    workspaceState.sessionFileScope = Object.prototype.hasOwnProperty.call(options, 'fileScope')
      ? (options.fileScope || null)
      : (tabs.length > 1 ? 'workspace' : (tabs.length === 1 ? 'tab' : null));
    workspaceState.sessionFileTabId = workspaceState.sessionFileScope === 'tab'
      ? (targetTab?.id || null)
      : null;
    workspaceState.sessionFileTargetKind = options.fileTargetKind === 'new' ? 'new' : 'existing';
    options.renderTabs?.();

      if (targetTab && typeof options.activateTab === 'function') {
        const activationResult = await Promise.resolve(options.activateTab(targetTab.id, {
          skipPersist: true,
          awaitReadyForRestore: true,
          allowDuringDocumentOperation: true,
          reason
        }));
        if (activationResult === false || targetTab.activationError) {
          throw new Error(targetTab.activationError?.message || 'The restored workspace could not be activated.');
        }
      } else if (!targetTab && typeof options.showGraphSelection === 'function') {
        window.Shared?.undoManager?.refreshState?.(staged.welcomeTab.id, reason || 'session-empty');
        options.showGraphSelection({ reason: 'session-empty' });
      }
    } catch (err) {
      disposeWorkspaceTabs(staged.tabs, { reason: `${reason}-rollback-dispose-staged` });
      restoreWorkspaceReplacementState(previous);
      if (previousLinkedData) linkedDatasetStore?.restoreState?.(previousLinkedData);
      options.renderTabs?.();
      const previousActive = previous.tabs.find(tab => tab?.id === previous.activeTabId) || null;
      if (previousActive && typeof options.activateTab === 'function') {
        try {
          await Promise.resolve(options.activateTab(previousActive.id, {
            skipPersist: true,
            allowDuringDocumentOperation: true,
            reason: `${reason}-rollback`
          }));
        } catch (rollbackErr) {
          console.error('session restore rollback activation error', { tabId: previousActive.id, err: rollbackErr });
        }
      } else if (typeof options.showGraphSelection === 'function') {
        options.showGraphSelection({ reason: `${reason}-rollback-empty` });
      }
      console.debug('Debug: session apply rolled back', { reason, message: err?.message || String(err) });
      throw err;
    }

    disposeWorkspaceTabs(previous.tabs, { reason: `${reason}-commit-dispose-previous` });
    pruneLinkedDatasets();
    window.Shared?.undoManager?.clear?.({ reason });
    clearSessionDirty(reason);
    notifySessionDocumentState('loaded', {
      dirty: workspaceState.sessionDirty,
      userDirty: workspaceState.sessionUserDirty,
      reason
    });
    console.debug('Debug: session applied atomically', {
      requestedIndex,
      resolvedIndex: targetTab ? staged.graphTabs.indexOf(targetTab) : -1,
      tabCount: staged.graphTabs.length,
      reason
    });
    return {
      welcomeTabId: staged.welcomeTab.id,
      targetTabId: targetTab ? targetTab.id : null,
      graphTabCount: staged.graphTabs.length
    };
  }

  namespace.workspaceState = workspaceState;
  namespace.markSessionDirty = markSessionDirty;
  namespace.adoptRecoveredRevision = adoptRecoveredRevision;
  namespace.clearSessionDirty = clearSessionDirty;
  namespace.markTabCoverageSaved = markTabCoverageSaved;
  namespace.captureTabSaveCoverage = captureTabSaveCoverage;
  namespace.captureLinkedDatasetReadView = captureLinkedDatasetReadView;
  namespace.isTabUserModified = isTabUserModified;
  namespace.captureRecoveryTabState = captureRecoveryTabState;
  namespace.readLinkedOwnerProjection = readLinkedOwnerProjection;
  namespace.pruneLinkedDatasets = pruneLinkedDatasets;
  namespace.retainLinkedHistoryScope = retainLinkedHistoryScope;
  namespace.fastClonePayload = fastClonePayload;
  namespace.clonePayload = clonePayload;
  namespace.serializePayloadSignature = serializePayloadSignature;
  namespace.capturePayloadMatrixSignatures = capturePayloadMatrixSignatures;
  namespace.restorePayloadMatrixSignatures = restorePayloadMatrixSignatures;
  namespace.markTabUserModified = markTabUserModified;
  namespace.markActiveTabUserModified = markActiveTabUserModified;
  namespace.isLayoutOnlyTabDirty = isLayoutOnlyTabDirty;
  namespace.disposeWorkspaceTabResources = disposeWorkspaceTabResources;
  namespace.disposeWorkspaceTabs = disposeWorkspaceTabs;
  namespace.assignTabPayload = assignTabPayload;
  namespace.commitTabPayload = commitTabPayload;
  namespace.prepareTabPresentation = prepareTabPresentation;
  namespace.canPublishTabPresentation = canPublishTabPresentation;
  namespace.publishTabPresentation = publishTabPresentation;
  namespace.consumeDrawPresentation = consumeDrawPresentation;
  namespace.updateTabPayload = updateTabPayload;
  namespace.captureDerivedPublicationOwner = captureDerivedPublicationOwner;
  namespace.isDerivedPublicationCurrent = isDerivedPublicationCurrent;
  namespace.retireDerivedPublicationOwner = retireDerivedPublicationOwner;
  namespace.restoreDerivedPublicationOwner = restoreDerivedPublicationOwner;
  namespace.retireXYPredictionPublication = retireXYPredictionPublication;
  namespace.settleDerivedPublicationOwner = settleDerivedPublicationOwner;
  namespace.publishDerivedTabPayload = publishDerivedTabPayload;
  namespace.persistUserModifiedTabState = persistUserModifiedTabState;
  namespace.captureUserModifiedTabLayout = captureUserModifiedTabLayout;
  namespace.commitTabLayout = commitTabLayout;
  namespace.captureCanonicalUserMutationState = captureCanonicalUserMutationState;
  namespace.initializeCanonicalWorkspace = initializeCanonicalWorkspace;
  namespace.flushCanonicalUserMutationState = flushCanonicalUserMutationState;
  namespace.clearTabRenderCache = clearTabRenderCache;
  namespace.clearTabArchiveRenderCache = clearTabArchiveRenderCache;
  namespace.peekArchiveRenderCache = peekArchiveRenderCache;
  namespace.getCurrentRenderCacheCheckpoint = getCurrentRenderCacheCheckpoint;
  namespace.isCurrentArchiveRenderCache = tabData => resolveRehomedArchiveCacheSignatures(
    tabData, tabData.payload, tabData.layout, tabData.runtimeTabId || tabData.archiveRuntimeTabId
  ).valid;
  namespace.cloneRenderCacheForRestore = cloneRenderCacheForStorage;
  namespace.consumeArchiveRenderCache = consumeArchiveRenderCache;
  namespace.promoteArchiveRenderCacheToRuntime = promoteArchiveRenderCacheToRuntime;
  namespace.serializeRenderCacheForArchive = serializeRenderCacheForArchive;
  namespace.rehomeTabScopedState = rehomeTabScopedState;
  namespace.remapRuntimeWorkspaceString = remapRuntimeWorkspaceString;
  namespace.pruneWarmRenderCaches = pruneWarmRenderCaches;
  namespace.setRenderCachePruneSuspended = setRenderCachePruneSuspended;
  namespace.isRenderCachePruneSuspended = isRenderCachePruneSuspended;
  namespace.getActiveTab = getActiveTab;
  namespace.setExportOptions = setExportOptions;
  namespace.readPanelVisibility = readPanelVisibility;
  namespace.copyPanelVisibility = copyPanelVisibility;
  namespace.setPanelVisibility = setPanelVisibility;
  namespace.getComponentWorkRevision = getComponentWorkRevision;
  namespace.generateUniqueTabTitle = generateUniqueTabTitle;
  namespace.createTab = createTab;
  namespace.canReplaySourcePolicy = canReplaySourcePolicy;
  namespace.commitLinkedSourceMutation = commitLinkedSourceMutation;
  namespace.hasGroupedReductionDependents = tab => groupedReductionDependents(tab).length > 0;
  namespace.canEditGroupedReduction = canEditGroupedReduction;
  namespace.changeGroupedReduction = changeGroupedReduction;
  namespace.refreshGroupedReductionTitles = refreshGroupedReductionTitles;
  namespace.changeLinkedGroupedDimensions = changeLinkedGroupedDimensions;
  // Examples replace the component layout as well as its source data. Until
  // that command has a shared layout transaction, require an independent owner.
  namespace.canLoadExampleForTab = tabId => {
    const tab = workspaceState.tabs.find(item => item.id === tabId);
    if (!tab?.datasetId) return true;
    window.alert?.('Unlink this graph before loading an example that replaces its table layout.');
    return false;
  };
  namespace.reorderLinkedSourceColumns = reorderLinkedSourceColumns;
  namespace.canEditLinkedSourceCell = canEditLinkedSourceCell;
  namespace.alterLinkedSourceRows = alterLinkedSourceRows;
  namespace.canAlterLinkedSummaryRows = canAlterLinkedSummaryRows;
  namespace.canAlterLinkedSummaryAxis = canAlterLinkedSummaryAxis;
  namespace.alterLinkedSummaryAxis = alterLinkedSummaryAxis;
  namespace.alterLinkedSourceColumns = alterLinkedSourceColumns;
  namespace.isLinkedTableSource = instance => !!getLinkedTableContext(instance);
    namespace.getLinkedSourceProjection = instance => {
      const context = getLinkedTableContext(instance);
      if (context) return context.tab.dataBindings[0]?.projection || null;
      const owner = workspaceState.tabs.find(tab => tab.id === Shared.hot?.resolveTableTabId?.({hotInstance: instance}));
      const binding = owner?.dataBindings?.[0];
      return binding?.computed && Shared.linkedDatasets.isSummaryProjection(binding.projection) ? binding.projection : null;
    };
    namespace.preparePrismSourceImport = tabId => {
      const tab = workspaceState.tabs.find(item => item.id === tabId);
      if (tab?.datasetId) { linkedDatasetStore.unlink(tab); pruneLinkedDatasets(); }
    };
  namespace.projectLinkedDatasetTab = projectLinkedDatasetTab;
  namespace.hasPendingLinkedSummaryTable = tab => !!pendingLinkedSummaryTable(tab);
  namespace.admitLinkedSummaryTable = admitLinkedSummaryTable;
  namespace.detachLinkedSource = detachLinkedSource;
  namespace.linkedSourceDetachmentReason = linkedSourceDetachmentReason;
  namespace.bindImportedSourceView = bindImportedSourceView;
  namespace.publishLinkedComputedPrimary = publishLinkedComputedPrimary;
  namespace.hasMeaningfulCellValue = hasMeaningfulCellValue;
  namespace.tabHasTableData = tabHasTableData;
  namespace.graphTabsHaveData = graphTabsHaveData;
  namespace.persistActiveTabState = persistActiveTabState;
  namespace.captureWorkspaceUiState = captureWorkspaceUiState;
  namespace.applyWorkspaceUiState = applyWorkspaceUiState;
  namespace.applySessionData = applySessionData;

  function isDomLikeTarget(target) {
    return !!(target && typeof target === 'object' && typeof target.closest === 'function');
  }

  function resolveWorkspaceOwnerTabIdFromTarget(target) {
    if (!isDomLikeTarget(target)) return '';
    const owner = target.closest('[data-workspace-tab-id], [data-tab-id], [data-workspace-instance-root="true"]');
    const dataset = owner?.dataset || null;
    return String(dataset?.workspaceTabId || dataset?.tabId || owner?.getAttribute?.('data-workspace-tab-id') || owner?.getAttribute?.('data-tab-id') || '').trim();
  }

  function resolveWorkspaceComponentKeyFromTarget(target) {
    if (!isDomLikeTarget(target)) return '';
    const owner = target.closest('[data-workspace-component]');
    const dataset = owner?.dataset || null;
    return String(dataset?.workspaceComponent || owner?.getAttribute?.('data-workspace-component') || '').trim();
  }

  function isInsideWorkspaceTarget(target) {
    if (!isDomLikeTarget(target)) return false;
    return !!target.closest('[data-workspace-component], [data-workspace-instance-root="true"]');
  }

  function isDocumentStateTarget(target) {
    if (!isDomLikeTarget(target)) return false;
    return !!target.closest('input[data-document-autosave="1"], [data-document-title="1"], [data-document-status="1"]');
  }

  function shouldIgnoreDirtyTrackingTarget(target) {
    if (!isDomLikeTarget(target)) return false;
    return !!target.closest('[data-session-ignore-dirty="1"], [data-session-affects-payload="0"]');
  }

  function resolveTargetAffectsPayload(target) {
    if (!isDomLikeTarget(target)) return true;
    const node = target.closest('[data-session-affects-payload]');
    if (!node) return true;
    const raw = String(node.getAttribute('data-session-affects-payload') || '').trim().toLowerCase();
    return !(raw === '0' || raw === 'false' || raw === 'no');
  }

  function clearPostRestoreSuppressionForMutation(tabId, componentKey, reason, source) {
    const resolvedTabId = String(tabId || '').trim();
    const resolvedComponentKey = String(componentKey || '').trim();
    if (!resolvedTabId || !resolvedComponentKey) {
      return;
    }
    try {
      Shared.componentLifecycle?.clearPostRestoreDrawSuppression?.(resolvedComponentKey, {
        tabId: resolvedTabId,
        reason: reason || 'user-input'
      });
    } catch (err) {
      console.warn('Global user-input listener could not clear post-restore draw suppression', {
        tabId: resolvedTabId,
        componentKey: resolvedComponentKey,
        reason,
        source: source || 'unknown',
        message: err?.message || String(err)
      });
    }
    try {
      Shared.componentLayout?.releaseSuppressedSchedulesFor?.(resolvedComponentKey, {
        tabId: resolvedTabId,
        reason: reason || 'user-input'
      });
    } catch (err) {
      console.warn('Global user-input listener could not release component layout suppression', {
        tabId: resolvedTabId,
        componentKey: resolvedComponentKey,
        reason,
        source: source || 'unknown',
        message: err?.message || String(err)
      });
    }
  }

  function markWorkspaceTargetUserModified(targetOrTabLike, reason, meta = {}) {
    const source = meta.source || 'unknown';
    const reasonText = normalizeReason(reason) || 'workspace-mutation';
    const tabLikeId = !isDomLikeTarget(targetOrTabLike)
      ? (typeof targetOrTabLike === 'string'
          ? targetOrTabLike.trim()
          : (targetOrTabLike && typeof targetOrTabLike === 'object' ? String(targetOrTabLike.id || '').trim() : ''))
      : '';
    const explicitTabId = String(meta.tabId || meta.ownerTabId || tabLikeId || '').trim();
    const explicitComponentKey = String(meta.componentKey || '').trim();
    const target = isDomLikeTarget(targetOrTabLike) ? targetOrTabLike : null;
    if (target) {
      if (isDocumentStateTarget(target) || shouldIgnoreDirtyTrackingTarget(target)) {
        return false;
      }
      if (meta.requireWorkspace !== false && !isInsideWorkspaceTarget(target)) {
        return false;
      }
    }
    const ownerId = explicitTabId || resolveWorkspaceOwnerTabIdFromTarget(target);
    let resolvedTabId = ownerId;
    let resolvedComponentKey = explicitComponentKey || resolveWorkspaceComponentKeyFromTarget(target);
    if (ownerId && !resolvedComponentKey) {
      const ownerTab = resolveTab(ownerId);
      resolvedComponentKey = String(ownerTab?.type || '').trim();
    }
    const activeTab = (!resolvedTabId || !resolvedComponentKey)
      ? getActiveTab()
      : null;
    if (!resolvedTabId) {
      resolvedTabId = String(activeTab?.id || '').trim();
    }
    if (!resolvedComponentKey) {
      resolvedComponentKey = String(activeTab?.type || '').trim();
    }
    const affectsPayload = Object.prototype.hasOwnProperty.call(meta, 'affectsPayload')
      ? meta.affectsPayload !== false
      : resolveTargetAffectsPayload(target);
    let marked = false;
    if (resolvedTabId) {
      marked = !!markTabUserModified(resolvedTabId, reasonText, {
        origin: meta.origin || 'user',
        source,
        ownerResolvedFrom: explicitTabId ? 'explicit-tab' : (ownerId ? 'workspace-dom' : 'active-tab'),
        affectsPayload,
        markSessionDirty: meta.markSessionDirty !== false,
        captureCanonical: meta.captureCanonical
      });
    } else {
      marked = !!markActiveTabUserModified(reasonText, {
        origin: meta.origin || 'user',
        source,
        affectsPayload,
        markSessionDirty: meta.markSessionDirty !== false,
        captureCanonical: meta.captureCanonical
      });
      resolvedTabId = String(getActiveTab()?.id || '').trim();
      resolvedComponentKey = resolvedComponentKey || String(getActiveTab()?.type || '').trim();
    }
    if (marked) {
      clearPostRestoreSuppressionForMutation(resolvedTabId, resolvedComponentKey, reasonText, source);
    }
    return marked;
  }

  namespace.markWorkspaceTargetUserModified = markWorkspaceTargetUserModified;

  // Single document-level listener that promotes ANY user-trusted input/change/click
  // event inside a workspace component into a tab-dirty mark. It resolves the owning
  // per-tab DOM root first, then falls back to the active tab. This saves us from
  // wiring individual control handlers across components while avoiding accidental
  // active-tab writes from late or delegated UI events.
  //
  // Programmatic events from component setup/restore code use dispatchEvent() which
  // produces isTrusted=false, so they correctly do NOT mark anything dirty. Shared
  // controls that intentionally synthesize events must call markWorkspaceTargetUserModified.
  //
  // Components that already call markTabUserModified / persistUserModifiedTabState
  // explicitly remain correct — markTabUserModified is idempotent.
  function installGlobalUserInputListener() {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
      return;
    }
    if (namespace.__globalUserInputListenerInstalled) {
      return;
    }
    namespace.__globalUserInputListenerInstalled = true;
    const callMark = (reason, source, ownerTabId, affectsPayload = true, componentKey = '', target = null) => {
      try {
        const sess = (typeof window !== 'undefined' && window.Main && window.Main.session) || namespace;
        if (!sess || typeof sess.markWorkspaceTargetUserModified !== 'function') return;
        const explicitTarget = target || null;
        if (explicitTarget) {
          sess.markWorkspaceTargetUserModified(explicitTarget, reason, {
            origin: 'user',
            source: source || 'unknown',
            affectsPayload,
            // The listener runs in capture phase. The session queues exactly
            // one owner-scoped capture after the complete native gesture.
            captureCanonical: true,
            ownerTabId,
            componentKey
          });
        } else if (ownerTabId || componentKey) {
          sess.markWorkspaceTargetUserModified(null, reason, {
            origin: 'user',
            source: source || 'unknown',
            affectsPayload,
            // The listener runs in capture phase. The session queues exactly
            // one owner-scoped capture after the complete native gesture.
            captureCanonical: true,
            ownerTabId,
            componentKey,
            requireWorkspace: false
          });
        }
      } catch (err) { /* listener must never throw */ }
    };
    // Production browsers set event.isTrusted=true for real user input. JSDOM hard-codes
    // isTrusted=false on every dispatched event, so unit tests need a deterministic way
    // to simulate the user-trusted condition. The Symbol below is the test backdoor —
    // setting event[USER_TRUSTED_FLAG] = true on a JSDOM-dispatched event makes the
    // listener treat it as user input. Real browsers never set this property.
    const USER_TRUSTED_FLAG = namespace.__USER_TRUSTED_FLAG__ = '__graphitixUserTrusted';
    const isTrustedUserEvent = event => !!(event && (event.isTrusted === true || event[USER_TRUSTED_FLAG] === true));
    const canTrackTarget = target => {
      if (!target || !isInsideWorkspaceTarget(target)) return false;
      if (isDocumentStateTarget(target) || shouldIgnoreDirtyTrackingTarget(target)) return false;
      return !(target.closest && target.closest('[data-workspace-tablist], .workspace-tab'));
    };
    const handler = reason => event => {
      if (!isTrustedUserEvent(event)) return;
      const target = event.target;
      if (!canTrackTarget(target)) return;
      callMark(
        reason,
        target?.id || target?.tagName,
        resolveWorkspaceOwnerTabIdFromTarget(target),
        resolveTargetAffectsPayload(target),
        resolveWorkspaceComponentKeyFromTarget(target),
        target
      );
    };
    document.addEventListener('change', handler('control-change'), true);
    document.addEventListener('input', handler('control-input'), true);
    const checkpointAfterControlHandler = reason => event => {
      if (!isTrustedUserEvent(event)) return;
      const target = event.target;
      if (!canTrackTarget(target)) return;
      if (reason === 'control-input' && inputWaitsForChange(target)) return;
      // Staged transforms return before their data is ready. Keep the queued
      // owner checkpoint instead of serializing the old matrix inside the event.
      if (target.closest?.('[data-session-defer-checkpoint="1"]')) return;
      captureCompletedWorkspaceMutation(target, reason);
    };
    window.addEventListener('change', checkpointAfterControlHandler('control-change'));
    window.addEventListener('input', checkpointAfterControlHandler('control-input'));
    window.addEventListener('click', event => {
      if (!isTrustedUserEvent(event)) return;
      const target = event.target;
      if (!canTrackTarget(target)) return;
      const interactive = target.closest && target.closest('button, [role="button"], [data-action]');
      if (!interactive || (target.closest && target.closest('.workspace-tab, [data-workspace-tablist]'))) return;
      captureCompletedWorkspaceMutation(target, 'control-click');
    });
    // Click handler is gated to interactive controls (button-like). Plain reads of
    // text/cells must not trigger dirty.
    document.addEventListener('click', event => {
      if (!isTrustedUserEvent(event)) return;
      const target = event.target;
      if (!canTrackTarget(target)) return;
      const interactive = target.closest && target.closest('button, [role="button"], [data-action]');
      if (!interactive) return;
      // Skip the workspace tab strip and its close buttons (lifecycle, not content).
      if (target.closest && target.closest('.workspace-tab, [data-workspace-tablist]')) return;
      callMark(
        'control-click',
        interactive?.id || 'button',
        resolveWorkspaceOwnerTabIdFromTarget(target),
        resolveTargetAffectsPayload(target),
        resolveWorkspaceComponentKeyFromTarget(target),
        target
      );
    }, true);
    window.addEventListener('beforeunload', () => {
      const active = getActiveTab();
      if (!active || !workspaceState.sessionUserDirty) return;
      // A direct payload commit is already canonical in the owning session. Do not
      // overwrite it from the active component projection during unload. Reconcile
      // live controls only when a tracked user mutation is still awaiting its
      // settled capture; completed mutations have already written through.
      if (pendingCanonicalUserMutationTabs.has(String(active.id || ''))) {
        captureCanonicalUserMutationState(active, { reason: 'beforeunload' });
      }
      window.Main?.documentState?.persistCanonicalJournalNow?.({
        tabId: active.id,
        reason: 'beforeunload'
      });
    });
    console.debug('Debug: Main session global user-input listener installed');
  }

  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installGlobalUserInputListener);
  } else {
    installGlobalUserInputListener();
  }
  namespace.installGlobalUserInputListener = installGlobalUserInputListener;

  // Legacy unqualified producers retain their existing invalidation policy
  // until they migrate to owner draw receipts. Tracked draw freshness is
  // checked independently by reuse and render-cache admission.
  if (typeof Shared.componentLifecycle?.onLifecycleEvent === 'function'
    && !namespace.__cancelledDrawInvalidationUnsubscribe) {
    namespace.__cancelledDrawInvalidationUnsubscribe = Shared.componentLifecycle.onLifecycleEvent(event => {
      if (event?.action !== 'draw-settled' || event?.phase !== 'cancelled'
        || Shared.componentLifecycle.isTrackedDrawSettlement?.(event)) {
        return;
      }
      const tabId = String(event.tabId || '').trim();
      const tab = tabId ? resolveTab(tabId) : null;
      if (!tab || !tab.type || tab.type !== event.componentKey) {
        return;
      }
      if (workspaceState.loadedWorkspaces?.[tabId]) {
        delete workspaceState.loadedWorkspaces[tabId];
      }
    });
  }

  console.debug('Debug: Main session module initialized', { exportedHelpers: Object.keys(namespace) });
})();
