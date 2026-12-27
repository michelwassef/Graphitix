(function() {
  'use strict';

  const Main = window.Main = window.Main || {};
  const namespace = Main.sessionActions = Main.sessionActions || {};
  const RECOVERY_INTERACTION_ACTIVE_CODE = 'GRAPHITIX_RECOVERY_INTERACTION_ACTIVE';

  if(typeof window.Shared?.renderCacheSchema?.validate !== 'function' && typeof require === 'function'){
    try {
      require('../shared/renderCacheSchema.js');
    } catch (err) {
      console.debug('Debug: sessionActions renderCacheSchema helper require failed', { message: err?.message || String(err) });
    }
  }

  function debug(context, message, payload) {
    const Shared = context?.Shared || window.Shared;
    if (!(typeof Shared?.isDebugEnabled === 'function' && Shared.isDebugEnabled())) {
      return;
    }
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug('Debug: sessionActions.' + message, payload || {});
    }
  }

  function assertRecoveryInteractionAvailable(context, policy, stage) {
    const Shared = context?.Shared || window.Shared;
    const blocker = Main.snapshotPolicy?.getAutomaticSnapshotBlocker(policy?.snapshotKind, Shared);
    if (!blocker) return;
    const error = new Error(`Automatic checkpoint deferred: ${blocker}.`);
    error.code = RECOVERY_INTERACTION_ACTIVE_CODE;
    error.reason = blocker;
    error.stage = stage || 'checkpoint';
    throw error;
  }

  function ensureGraphArchiveApi(Shared) {
    if (Shared?.graphArchive && typeof Shared.graphArchive.parseFile === 'function') {
      return Shared.graphArchive;
    }
    if (typeof require === 'function') {
      try {
        require('../shared/graphArchive.js');
      } catch (err) {
        // no-op; browser builds and some tests do not expose require paths
      }
    }
    if (Shared?.graphArchive && typeof Shared.graphArchive.parseFile === 'function') {
      return Shared.graphArchive;
    }
    return null;
  }

  function ensureGraphFileName(context, name, fallback) {
    const Shared = context?.Shared || window.Shared;
    const helper = Shared?.graphArchive?.ensureGraphFileName;
    if (typeof helper === 'function') {
      return helper(name, fallback || 'workspace.graph');
    }
    const base = String(name || fallback || 'workspace.graph').trim() || 'workspace.graph';
    return /\.graph$/i.test(base) ? base : `${base}.graph`;
  }

  function canLoadFile(context) {
    const { session, withSessionContext } = context || {};
    return !!session
      && typeof session.applySessionData === 'function'
      && typeof withSessionContext === 'function';
  }

  const DOCUMENT_OPEN_OVERLAY_ID = 'documentOpenOverlay';
  let documentOperationSequence = 0;
  let lastDocumentOpenError = null;

  function formatDocumentOperationTitle(kind, fileName) {
    const safeName = String(fileName || '').trim();
    const verb = kind === 'recovery' ? 'Recovering' : (kind === 'append' ? 'Adding' : 'Opening');
    return safeName ? `${verb} “${safeName}”…` : `${verb} file…`;
  }

  function ensureDocumentOpenOverlay() {
    if (typeof document === 'undefined' || !document.body || !document.createElement) {
      return null;
    }
    const existing = document.getElementById(DOCUMENT_OPEN_OVERLAY_ID);
    if (existing) {
      return existing;
    }
    const overlay = document.createElement('div');
    overlay.id = DOCUMENT_OPEN_OVERLAY_ID;
    overlay.className = 'document-open-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'documentOpenTitle');
    overlay.setAttribute('aria-describedby', 'documentOpenDetail');
    overlay.tabIndex = -1;
    overlay.innerHTML = [
      '<div class="document-open-overlay__panel">',
      '  <div class="document-open-overlay__spinner" aria-hidden="true"></div>',
      '  <h2 id="documentOpenTitle" class="document-open-overlay__title"></h2>',
      '  <p id="documentOpenDetail" class="document-open-overlay__detail" aria-live="polite"></p>',
      '  <div class="document-open-overlay__progress" aria-hidden="true"><span></span></div>',
      '  <div class="document-open-overlay__actions" hidden>',
      '    <button type="button" class="btn" data-document-open-action="retry">Choose another file</button>',
      '    <button type="button" class="btn btn-secondary" data-document-open-action="close">Close</button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(overlay);
    return overlay;
  }

  function lockDocumentInteraction(operation) {
    if (!operation || typeof document === 'undefined' || !document.body) {
      return;
    }
    operation.previousBodyBusy = document.body.getAttribute('aria-busy');
    document.body.setAttribute('aria-busy', 'true');
  }

  function unlockDocumentInteraction(operation) {
    if (!operation || typeof document === 'undefined' || !document.body) {
      return;
    }
    if (operation.previousBodyBusy === null || operation.previousBodyBusy === undefined) {
      document.body.removeAttribute('aria-busy');
    } else {
      document.body.setAttribute('aria-busy', operation.previousBodyBusy);
    }
  }

  function renderDocumentOperation(operation) {
    const overlay = operation?.overlay;
    if (!overlay) {
      return;
    }
    const title = overlay.querySelector('.document-open-overlay__title');
    const detail = overlay.querySelector('.document-open-overlay__detail');
    const actions = overlay.querySelector('.document-open-overlay__actions');
    const progress = overlay.querySelector('.document-open-overlay__progress span');
    overlay.dataset.state = operation.status || 'loading';
    overlay.hidden = false;
    if (title) title.textContent = operation.title || formatDocumentOperationTitle(operation.kind, operation.fileName);
    if (detail) detail.textContent = operation.detail || 'Reading file…';
    if (actions) actions.hidden = operation.status !== 'error';
    if (progress) {
      const total = Math.max(0, Number(operation.total) || 0);
      const current = Math.max(0, Math.min(total, Number(operation.current) || 0));
      progress.style.width = total > 0 ? `${Math.round((current / total) * 100)}%` : '';
      progress.parentElement?.classList?.toggle('is-indeterminate', total <= 0);
    }
  }

  function beginWorkspaceOperation(context, meta = {}) {
    const workspaceState = context?.workspaceState;
    if (!workspaceState) {
      return null;
    }
    if (workspaceState.documentOperation?.active) {
      throw new Error('Another document operation is already in progress.');
    }
    const topology = meta.kind === 'topology';
    if (!topology) workspaceState.documentGeneration = (Number(workspaceState.documentGeneration) || 0) + 1;
    window.Main?.workspacePreparation?.cancel();
    const reason = String(meta.reason || 'graph-load');
    const kind = topology ? 'topology' : reason.includes('recovery')
      ? 'recovery'
      : (meta.loadMode === 'append' ? 'append' : 'open');
    const operation = {
      active: true,
      token: `document-open-${Date.now()}-${++documentOperationSequence}`,
      kind,
      status: 'loading',
      fileName: String(meta.fileName || '').trim(),
      title: topology ? (meta.title || 'Updating linked graphs') : formatDocumentOperationTitle(kind, meta.fileName),
      detail: topology ? 'Updating workspace' : 'Reading file…',
      current: 0,
      total: 0,
      overlay: ensureDocumentOpenOverlay(),
      context,
      previousFocus: typeof document !== 'undefined' ? document.activeElement : null
    };
    if (!topology) lastDocumentOpenError = null;
    workspaceState.documentOperation = {
      active: true,
      token: operation.token,
      kind: operation.kind,
      status: operation.status,
      fileName: operation.fileName
    };
    context.hideDuplicatePrompt?.();
    lockDocumentInteraction(operation);
    renderDocumentOperation(operation);
    context.renderTabs?.();
    if (operation.overlay) {
      operation.overlay.onclick = event => {
        const action = event.target?.closest?.('[data-document-open-action]')?.dataset?.documentOpenAction;
        if (!action || operation.status !== 'error') return;
        const retryInput = context?.dom?.sessionFileInput || null;
        finishDocumentOpenTransaction(context, operation, { restoreFocus: action !== 'retry' });
        if (action === 'retry' && retryInput && typeof retryInput.click === 'function') {
          window.setTimeout(() => {
            retryInput.value = '';
            retryInput.click();
          }, 0);
        }
      };
      const modal = window.Shared?.modalLifecycle;
      if (modal?.open) {
        modal.open(operation.overlay, {
          initialFocus: operation.overlay,
          returnFocus: () => {
            const activeTabId = context?.workspaceState?.activeTabId;
            return Array.from(document.querySelectorAll('.workspace-tab'))
              .find(tab => tab.dataset.tabId === activeTabId)
              || operation.previousFocus;
          },
          fallbackFocus: operation.previousFocus,
          onEscape: () => {
            if (operation.status === 'error') {
              operation.overlay.querySelector('[data-document-open-action="close"]')?.click();
            }
          }
        });
      } else {
        operation.overlay.focus({ preventScroll: true });
      }
    }
    return operation;
  }

  function updateDocumentOpenTransaction(operation, update = {}) {
    if (!operation?.active) {
      return;
    }
    Object.assign(operation, update);
    const workspaceState = operation.context?.workspaceState;
    if (workspaceState?.documentOperation?.token === operation.token) {
      workspaceState.documentOperation = {
        active: true,
        token: operation.token,
        kind: operation.kind,
        status: operation.status,
        fileName: operation.fileName
      };
    }
    renderDocumentOperation(operation);
  }

  function finishDocumentOpenTransaction(context, operation, options = {}) {
    if (!operation?.active) {
      return;
    }
    operation.active = false;
    unlockDocumentInteraction(operation);
    if (operation.overlay) {
      operation.overlay.removeAttribute('data-state');
      operation.overlay.onclick = null;
    }
    if (context?.workspaceState?.documentOperation?.token === operation.token) {
      context.workspaceState.documentOperation = null;
    }
    context?.renderTabs?.();
    if (operation.overlay) {
      const modal = window.Shared?.modalLifecycle;
      if (modal?.isOpen?.(operation.overlay)) {
        modal.close(operation.overlay, { restoreFocus: options.restoreFocus !== false });
      } else {
        operation.overlay.hidden = true;
        if (options.restoreFocus !== false) {
          const activeTabId = context?.workspaceState?.activeTabId;
          const focusTarget = Array.from(document.querySelectorAll('.workspace-tab'))
            .find(tab => tab.dataset.tabId === activeTabId) || operation.previousFocus;
          focusTarget?.focus?.({ preventScroll: true });
        }
      }
    }
  }

  // Reuse the document interaction lock without replacing its generation.
  namespace.runTopologyOperation = async function(context, title, apply) {
    const state = context?.workspaceState;
    if (!state || state.documentOperation?.active || state.prismImportOperation?.active) return false;
    const operation = beginWorkspaceOperation(context, { kind: 'topology', title });
    const tabs = state.tabs, generation = state.documentGeneration;
    const isCurrent = () => state.tabs === tabs && state.documentGeneration === generation
      && state.documentOperation?.token === operation.token;
    try {
      return await apply(isCurrent);
    } finally {
      finishDocumentOpenTransaction(context, operation);
    }
  };

  function failDocumentOpenTransaction(context, operation, error) {
    if (!operation?.active) {
      return;
    }
    const canPresentError = !!operation.overlay;
    lastDocumentOpenError = {
      at: Date.now(),
      fileName: operation.fileName,
      message: error?.message || String(error || ''),
      stack: error?.stack || ''
    };
    updateDocumentOpenTransaction(operation, {
      status: 'error',
      title: operation.fileName
        ? `Couldn’t open “${operation.fileName}”`
        : 'Couldn’t open this file',
      detail: 'The file may be damaged or from an unsupported Graphitix version. Your current workspace is unchanged.',
      current: 0,
      total: 0,
      errorMessage: error?.message || String(error || '')
    });
    if (!canPresentError) {
      finishDocumentOpenTransaction(context, operation);
    }
  }

  namespace.beginDocumentOpenTransaction = beginWorkspaceOperation;
  namespace.updateDocumentOpenTransaction = updateDocumentOpenTransaction;
  namespace.finishDocumentOpenTransaction = finishDocumentOpenTransaction;
  namespace.getDocumentOpenDiagnostics = () => lastDocumentOpenError ? { ...lastDocumentOpenError } : null;

  function getGraphTabsFromWorkspaceState(workspaceState) {
    if (!Array.isArray(workspaceState?.tabs)) {
      return [];
    }
    return workspaceState.tabs.filter(tab => tab && !tab.isWelcome && typeof tab.type === 'string' && tab.type.length > 0);
  }

  function hasActiveDocumentOperation(context) {
    return context?.workspaceState?.documentOperation?.active === true;
  }

  function findTabById(workspaceState, tabId) {
    if (!tabId || !Array.isArray(workspaceState?.tabs)) {
      return null;
    }
    return workspaceState.tabs.find(tab => tab && tab.id === tabId) || null;
  }

  function resolveSessionFileTabId(workspaceState) {
    const storedTabId = String(workspaceState?.sessionFileTabId || '').trim();
    if (storedTabId) {
      return storedTabId;
    }
    const graphTabs = getGraphTabsFromWorkspaceState(workspaceState);
    if (graphTabs.length !== 1) {
      return null;
    }
    const tabId = String(graphTabs[0].id || '').trim();
    if (tabId) {
      workspaceState.sessionFileTabId = tabId;
    }
    return tabId || null;
  }

  function resolveSessionFileTargetKind(workspaceState) {
    if (workspaceState?.sessionFileTargetKind === 'new'
      || workspaceState?.sessionFileTargetKind === 'existing') {
      return workspaceState.sessionFileTargetKind;
    }
    return workspaceState?.sessionFileHandle
      || workspaceState?.sessionFileName
      || workspaceState?.sessionFilePath
      || workspaceState?.sessionFileScope
      ? 'existing'
      : 'new';
  }

  function resolveSessionFileScope(workspaceState) {
    if (workspaceState?.sessionFileScope === 'tab' || workspaceState?.sessionFileScope === 'workspace') {
      return workspaceState.sessionFileScope;
    }
    return getGraphTabsFromWorkspaceState(workspaceState).length === 1 ? 'tab' : 'workspace';
  }

  function cloneWithSession(session, value) {
    const cloneFn = session?.fastClonePayload || session?.clonePayload;
    if (typeof cloneFn === 'function') {
      return cloneFn.call(session, value);
    }
    return value;
  }

  function cloneSnapshotIntent(intent) {
    if (!intent || typeof intent !== 'object') {
      return {};
    }
    return { ...intent };
  }

  function getSnapshotPolicyApi() {
    const policy = Main?.snapshotPolicy;
    if (policy && typeof policy === 'object') {
      return policy;
    }
    return null;
  }

  function resolvePersistSnapshotIntent(options = {}) {
    const snapshotPolicy = getSnapshotPolicyApi();
    if (snapshotPolicy && typeof snapshotPolicy.resolvePersistSnapshotIntent === 'function') {
      return snapshotPolicy.resolvePersistSnapshotIntent(options);
    }
    const explicit = cloneSnapshotIntent(options.snapshotIntent);
    if (Object.keys(explicit).length) {
      return explicit;
    }
    return {
      saveLike: false,
      allowSkipLivePayloadCapture: true,
      lifecycleSnapshot: true,
      runSkippedPayloadDriftProbe: false,
      promoteSkippedPayloadDrift: false,
      reasonSkippable: true
    };
  }
  namespace.resolvePersistSnapshotIntent = resolvePersistSnapshotIntent;

  function resolveArchiveBuildPolicy(options = {}) {
    const snapshotPolicy = getSnapshotPolicyApi();
    if (snapshotPolicy && typeof snapshotPolicy.resolveArchiveBuildPolicy === 'function') {
      return snapshotPolicy.resolveArchiveBuildPolicy(options);
    }
    const snapshotKind = String(options.snapshotKind || '').trim().toLowerCase() || 'lifecycle-checkpoint';
    const mode = String(options.mode || '').trim().toLowerCase();
    const reason = String(options.reason || '').trim().toLowerCase();
    const autosaveLike = mode === 'autosave' || snapshotKind === 'autosave' || reason.includes('autosave');
    const captureRenderCache = typeof options.captureRenderCacheBeforeSnapshot === 'boolean'
      ? options.captureRenderCacheBeforeSnapshot
      : !autosaveLike;
    const includeRenderCache = typeof options.includeRenderCacheInSnapshot === 'boolean'
      ? options.includeRenderCacheInSnapshot
      : !autosaveLike;
    return {
      snapshotKind,
      snapshotIntent: resolvePersistSnapshotIntent(options),
      captureRenderCache,
      includeRenderCache,
      preserveRenderCacheTabScope: includeRenderCache ? 'all' : 'active-only',
      policyId: 'fallback'
    };
  }

  function rehomeArchiveValue(session, value, tabId) {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof session?.rehomeTabScopedState === 'function') {
      return session.rehomeTabScopedState(value, tabId);
    }
    return cloneWithSession(session, value);
  }

  function rehomeArchiveString(session, value, tabId) {
    if (typeof value !== 'string') {
      return value;
    }
    if (typeof session?.remapRuntimeWorkspaceString === 'function') {
      return session.remapRuntimeWorkspaceString(value, tabId);
    }
    return value.replace(/workspace-\d+/g, String(tabId || ''));
  }

  function persistActiveTabIfNeeded(context, options = {}) {
    const { session, withSessionContext } = context || {};
    if (!session || typeof session.getActiveTab !== 'function' || typeof session.persistActiveTabState !== 'function') {
      return;
    }
    const active = session.getActiveTab();
    if (!active || active.isWelcome || !active.type) {
      return;
    }
    const reason = options.reason || 'archive-save';
    const snapshotIntent = resolvePersistSnapshotIntent(options);
    // Display-only zoom changes do not alter graph content. Capturing a live
    // render cache here would detach and reattach the visible SVG later.
    const zoomOnlyLayoutMutation = active.payloadDirty !== true
      && String(active.lastUserModifiedReason || '') === 'resizer-zoom-change';
    const shouldCaptureRenderCache = options.captureRenderCache === true && !zoomOnlyLayoutMutation;
    const preserveRenderCacheTabIds = Array.isArray(options.preserveRenderCacheTabIds)
      ? options.preserveRenderCacheTabIds.filter(Boolean)
      : [active.id];
    session.persistActiveTabState(active, withSessionContext({
      reason,
      forcePreviewCapture: true,
      captureRenderCache: shouldCaptureRenderCache,
      captureRenderCacheIfNeeded: options.captureRenderCacheIfNeeded === true && !zoomOnlyLayoutMutation,
      preserveRenderCacheTabIds,
      disableRenderCachePrune: true,
      origin: 'lifecycle',
      snapshotIntent
    }));
  }
  namespace.persistActiveTabIfNeeded = persistActiveTabIfNeeded;

  function cacheEnvelopeMatchesSnapshot(tab, envelope, payloadSignature, layoutSignature) {
    if (!envelope || typeof envelope !== 'object' || !envelope.cache) {
      return false;
    }
    const tabId = String(tab?.id || '');
    const ownerTabId = String(envelope.tabId || tab?.renderCacheTabId || '');
    const expectedComponentType = String(tab?.type || '');
    const cachedPayloadSignature = envelope.payloadSignature ?? tab?.renderCacheSignature ?? null;
    const cachedLayoutSignature = envelope.layoutSignature ?? tab?.renderCacheLayoutSignature ?? null;
    const provenanceValid = window.Shared?.renderCacheSchema?.matches?.(envelope.cache, {
      tabId,
      component: expectedComponentType,
      payload: tab.payload
    }, {
      // Archived caches are reusable only when they were captured under the
      // current restore contract. Older caches remain safe to open through the
      // payload redraw path, but must not be copied into a newly saved archive.
      requireVersion: true,
      requireComplete: true
    }) === true;
    return !!tabId
      && !!expectedComponentType
      && ownerTabId === tabId
      && provenanceValid
      && cachedPayloadSignature === payloadSignature
      && cachedLayoutSignature === layoutSignature;
  }

  async function buildArchiveTabSnapshot(context, tab, options = {}) {
    const { session, workspaces } = context || {};
    if (!tab || tab.isWelcome || !tab.type) {
      return null;
    }

    const source = tab.datasetId ? (options.linkedDatasets?.get(tab.datasetId)
      || session.linkedDatasetStore?.get(tab.datasetId)) : null;
    const sourceChanged = !!source && (tab.linkedDatasetProjectionPending === true
      || tab.linkedDatasetRevision !== source.revision);
    const projection = source && tab.dataBindings?.[0]
      ? session.readLinkedOwnerProjection(tab, source)
      : { payload: tab.payload, binding: tab.dataBindings?.[0] };
    const dataBindings = (tab.dataBindings || []).map((binding, index) => index === 0 ? projection.binding : binding);
    if (!source) session?.projectLinkedDatasetTab?.(tab);
    const deferArchiveNormalization = options.deferArchiveNormalization === true
      && options.includeRenderCache !== true;
    // The tab session is the sole canonical authority after hydration. Active-tab
    // persistence has already captured and normalized live payload/layout state.
    // Re-enriching layout here creates a second, archive-only geometry commit after
    // the render cache was captured and invalidates otherwise exact provenance.
    const capturedPayload = projection.payload;
    const payload = deferArchiveNormalization
      ? (capturedPayload || null)
      : cloneWithSession(session, capturedPayload || null);
    const layout = deferArchiveNormalization
      ? (tab.layoutState || null)
      : cloneWithSession(session, tab.layoutState || null);

    const config = workspaces?.[tab.type] || null;
    const includeRenderCache = options.includeRenderCache === true && !sourceChanged;

    const archivePayloadForSignature = deferArchiveNormalization ? payload : rehomeArchiveValue(session, payload, tab.id);
    const matrixSignatures = !sourceChanged && typeof session?.capturePayloadMatrixSignatures === 'function'
      ? session.capturePayloadMatrixSignatures(tab.payload || null)
      : [];
    const archiveMatrixSignatures = deferArchiveNormalization
      ? matrixSignatures
      : rehomeArchiveValue(session, matrixSignatures, tab.id);
    session?.restorePayloadMatrixSignatures?.(archivePayloadForSignature, archiveMatrixSignatures);
    const archiveLayoutForSignature = deferArchiveNormalization ? layout : rehomeArchiveValue(session, layout, tab.id);
    const archivePayloadSignature = deferArchiveNormalization && !source
      ? (tab.payloadSignature || null)
      : (typeof session?.serializePayloadSignature === 'function'
      ? session.serializePayloadSignature(archivePayloadForSignature || null)
      : (tab.payloadSignature || null));
    const archiveLayoutSignature = deferArchiveNormalization
      ? (tab.layoutSignature || null)
      : (typeof session?.serializePayloadSignature === 'function'
      ? session.serializePayloadSignature(archiveLayoutForSignature || null)
      : (tab.layoutSignature || null));
    let cacheSnapshot = null;
    if (includeRenderCache && cacheEnvelopeMatchesSnapshot(tab, tab.renderCache, archivePayloadSignature, archiveLayoutSignature)) {
      const serialized = typeof session?.serializeRenderCacheForArchive === 'function'
        ? session.serializeRenderCacheForArchive(tab.renderCache.cache)
        : null;
      if (serialized) {
        cacheSnapshot = {
          cache: serialized,
          payloadSignature: tab.renderCache.payloadSignature ?? tab.renderCacheSignature ?? archivePayloadSignature,
          layoutSignature: tab.renderCache.layoutSignature ?? tab.renderCacheLayoutSignature ?? archiveLayoutSignature
        };
      }
    }

    if (!cacheSnapshot && includeRenderCache && tab.archiveRenderCache && typeof tab.archiveRenderCache === 'object') {
      const archiveCacheEnvelope = {
        cache: tab.archiveRenderCache,
        tabId: tab.id,
        payloadSignature: tab.archiveRenderCacheSignature ?? null,
        layoutSignature: tab.archiveRenderCacheLayoutSignature ?? null
      };
      if (cacheEnvelopeMatchesSnapshot(tab, archiveCacheEnvelope, archivePayloadSignature, archiveLayoutSignature)) {
        cacheSnapshot = {
          cache: cloneWithSession(session, tab.archiveRenderCache),
          payloadSignature: archiveCacheEnvelope.payloadSignature,
          layoutSignature: archiveCacheEnvelope.layoutSignature
        };
      }
    }

    const archiveRenderCache = cacheSnapshot?.cache || null;
    // A hidden Graph owner contributes no preview to the snapshot. Skip the
    // missing-preview regeneration as well; the boundary stays at the owner.
    const previewAllowed = typeof context?.previews?.mayShowTabPreview === 'function'
      ? context.previews.mayShowTabPreview(tab)
      : true;
    const hasUsablePreview = previewAllowed && (typeof context?.previews?.hasUsableStoredPreview === 'function'
      ? context.previews.hasUsableStoredPreview(tab)
      : !!(tab.previewMarkup && String(tab.previewMarkup).trim()));
    if (previewAllowed && !hasUsablePreview && archiveRenderCache && config && context?.previews?.updateTabPreviewFromWorkspace) {
      const previousRenderCache = tab.renderCache || null;
      const previousRenderCacheSignature = tab.renderCacheSignature || null;
      const previousRenderCacheLayoutSignature = tab.renderCacheLayoutSignature || null;
      const previousRenderCacheTabId = tab.renderCacheTabId || null;
      try {
        tab.renderCache = {
          cache: archiveRenderCache,
          tabId: tab.id,
          type: tab.type || null,
          payloadSignature: cacheSnapshot.payloadSignature,
          layoutSignature: cacheSnapshot.layoutSignature,
          capturedAt: Date.now(),
          captureSequence: Number(previousRenderCache?.captureSequence || 0)
        };
        tab.renderCacheSignature = cacheSnapshot.payloadSignature;
        tab.renderCacheLayoutSignature = cacheSnapshot.layoutSignature;
        tab.renderCacheTabId = tab.id;
        context.previews.updateTabPreviewFromWorkspace(tab, config, {
          reason: 'archive-save-preview-from-render-cache',
          forceCapture: true,
          allowPreviewClear: false
        });
        if (typeof context.previews.awaitPendingCaptures === 'function') {
          await context.previews.awaitPendingCaptures([tab.id]);
        }
      } catch (err) {
        console.debug('Debug: archive preview fallback from render cache failed', {
          tabId: tab.id,
          type: tab.type,
          message: err?.message || String(err)
        });
      } finally {
        tab.renderCache = previousRenderCache;
        tab.renderCacheSignature = previousRenderCacheSignature;
        tab.renderCacheLayoutSignature = previousRenderCacheLayoutSignature;
        tab.renderCacheTabId = previousRenderCacheTabId;
      }
    }

    return {
      title: tab.title || 'Workspace',
      type: tab.type || tab?.payload?.type || null,
      runtimeTabId: tab.id || null,
      datasetId: tab.datasetId || null,
      linkGroupId: tab.linkGroupId || null,
      dataBindings: cloneWithSession(session, dataBindings),
      linkedSourceData: source?.cells || null,
      linkedSourceRevision: source?.revision ?? null,
      linkedSourceRows: source ? { ids: source.rowIds, nextId: source.nextRowId } : null,
      linkedSourceColumns: source ? { ids: source.columnIds, nextId: source.nextColumnId } : null,
      linkedSourceSchema: source?.schema || null,
      matrixSignatures: archiveMatrixSignatures,
      payload: archivePayloadForSignature,
      layout: archiveLayoutForSignature,
      previewMarkup: previewAllowed && !sourceChanged && typeof tab.previewMarkup === 'string'
        ? (deferArchiveNormalization ? tab.previewMarkup : rehomeArchiveString(session, tab.previewMarkup, tab.id))
        : null,
      previewSignature: previewAllowed && !sourceChanged ? tab.previewSignature || null : null,
      previewMeta: previewAllowed && !sourceChanged ? (deferArchiveNormalization
        ? (tab.previewMeta || null)
        : rehomeArchiveValue(session, tab.previewMeta || null, tab.id)) : null,
      archiveRenderCache: archiveRenderCache && typeof archiveRenderCache === 'object'
        ? rehomeArchiveValue(session, archiveRenderCache, tab.id)
        : null,
      archiveRenderCacheSignature: archiveRenderCache ? cacheSnapshot.payloadSignature : null,
      archiveRenderCacheLayoutSignature: archiveRenderCache ? cacheSnapshot.layoutSignature : null,
      uiState: tab.uiState && typeof tab.uiState === 'object'
        ? (deferArchiveNormalization ? tab.uiState : rehomeArchiveValue(session, tab.uiState, tab.id))
        : null,
      prismImportName: tab.prismImportName || '',
      prismBinding: tab.prismBinding && typeof tab.prismBinding === 'object'
        ? cloneWithSession(session, tab.prismBinding)
        : null
    };
  }

  async function buildScopeSnapshot(context, scope, options = {}) {
    const { session, workspaceState, withSessionContext } = context || {};
    if (!session || !workspaceState || typeof withSessionContext !== 'function') {
      return null;
    }
    const activeProjectionTab = session.getActiveTab?.() || null;
    const activeTab = findTabById(workspaceState, activeProjectionTab?.id) || activeProjectionTab;
    const sourceScope = scope === 'source';
    const activeInSourceScope = !sourceScope
      || String(activeTab?.prismBinding?.sourceId || '') === String(options.sourceId || '');
    const canonicalActiveState = !!(activeTab?.payload && activeTab.payloadDirty !== true);
    assertRecoveryInteractionAvailable(context, {
      snapshotKind: options.snapshotKind
    }, 'before-active-owner-capture');
    if (activeInSourceScope && !(options.skipActiveProjectionCapture === true && canonicalActiveState)) {
      options.assertSaveTarget?.();
      persistActiveTabIfNeeded(context, {
        reason: options.reason || 'archive-save',
        snapshotKind: options.snapshotKind || 'archive-save',
        snapshotIntent: options.snapshotIntent || null,
        captureRenderCache: options.captureRenderCache === true,
        captureRenderCacheIfNeeded: options.captureRenderCache === true,
        preserveRenderCacheTabIds: options.preserveRenderCacheTabIds
      });
    }
    if (typeof context?.previews?.awaitPendingCaptures === 'function') {
      const pendingTabIds = scope === 'workspace'
        ? getGraphTabsFromWorkspaceState(workspaceState).map(tab => tab.id)
        : (sourceScope
          ? getGraphTabsFromWorkspaceState(workspaceState)
            .filter(tab => String(tab?.prismBinding?.sourceId || '') === String(options.sourceId || ''))
            .map(tab => tab.id)
          : [options.targetTabId || activeTab?.id].filter(Boolean));
      await context.previews.awaitPendingCaptures(pendingTabIds);
    }
    options.assertSaveTarget?.();

    if (scope === 'workspace' || sourceScope) {
      const graphTabs = getGraphTabsFromWorkspaceState(workspaceState)
        .filter(tab => !sourceScope || String(tab?.prismBinding?.sourceId || '') === String(options.sourceId || ''));
      const activeId = options.snapshotActiveTabId
        || session.getActiveTab?.()?.id
        || null;
      const activeIndex = graphTabs.findIndex(tab => tab.id === activeId);
      return {
        activeIndex: activeIndex >= 0 ? activeIndex : (graphTabs.length ? 0 : -1),
        tabs: (await Promise.all(graphTabs.map(tab => buildArchiveTabSnapshot(context, tab, options)))).filter(Boolean)
      };
    }

    const targetTabId = options.targetTabId || session.getActiveTab?.()?.id || null;
    const tab = findTabById(workspaceState, targetTabId);
    const snapshot = await buildArchiveTabSnapshot(context, tab, options);
    if (!snapshot) {
      return null;
    }
    return {
      activeIndex: 0,
      tabs: [snapshot]
    };
  }

  function resolveArchiveNameForScope(context, scope, options = {}) {
    const { session, workspaceState } = context || {};
    const existingName = workspaceState?.sessionFileName || '';
    if (scope === 'workspace') {
      return ensureGraphFileName(context, options.fileName || existingName, 'workspace.graph');
    }
    const active = options.targetTabId
      ? findTabById(workspaceState, options.targetTabId)
      : (typeof session?.getActiveTab === 'function' ? session.getActiveTab() : null);
    const tabTitle = String(active?.title || '').trim();
    const safeTitle = tabTitle.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'workspace';
    return ensureGraphFileName(context, options.fileName || existingName, `${safeTitle}.graph`);
  }

  function shouldConfirmWorkspaceReplacement(context) {
    const { session, workspaceState } = context || {};
    if (!session || !workspaceState) {
      return false;
    }
    const isDirty = !!workspaceState.sessionUserDirty;
    const hasData = typeof session.graphTabsHaveData === 'function'
      ? !!session.graphTabsHaveData()
      : getGraphTabsFromWorkspaceState(workspaceState).length > 0;
    return isDirty && hasData;
  }

  function confirmWorkspaceReplacement(context) {
    if (!shouldConfirmWorkspaceReplacement(context)) {
      return true;
    }
    const message = 'This will replace your current workspace tabs. Continue without saving first?';
    if (typeof window.confirm === 'function') {
      const confirmed = window.confirm(message);
      debug(context, 'confirmWorkspaceReplacement', { confirmed });
      return confirmed;
    }
    return true;
  }

  async function awaitWithTimeout(promise, timeoutMs, label, details = {}) {
    const ms = Math.max(250, Number(timeoutMs) || 0);
    let timer = null;
    let timedOut = false;
    const timerApi = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
      ? { set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window) }
      : { set: setTimeout, clear: clearTimeout };
    const timeout = new Promise(resolve => {
      timer = timerApi.set(() => {
        timedOut = true;
        console.warn('Debug: sessionActions async step timed out', {
          label,
          timeoutMs: ms,
          ...details
        });
        resolve({ timedOut: true, label });
      }, ms);
    });
    try {
      const value = await Promise.race([Promise.resolve(promise), timeout]);
      return timedOut ? { timedOut: true, label } : { timedOut: false, value };
    } finally {
      if (timer !== null) {
        try { timerApi.clear(timer); } catch (_err) {}
      }
    }
  }

  async function awaitWorkspaceReadyForSnapshot(context, tab, options = {}) {
    const { workspaces } = context || {};
    if (!tab || !tab.type || !workspaces) {
      return { skipped: true, reason: 'missing-tab-or-workspaces' };
    }
    const config = workspaces[tab.type] || null;
    if (!config || typeof config.awaitReadyForSnapshot !== 'function') {
      return { skipped: true, reason: 'missing-hook' };
    }
    try {
      const timeoutMs = Number.isFinite(Number(options.timeoutMs))
        ? Math.max(250, Number(options.timeoutMs))
        : 4500;
      const outcome = await awaitWithTimeout(config.awaitReadyForSnapshot({
        tab,
        tabId: tab.id,
        type: tab.type,
        componentKey: tab.type,
        reason: options.reason || 'snapshot-ready',
        timeoutMs: Math.min(timeoutMs, 3500)
      }), timeoutMs, 'awaitWorkspaceReadyForSnapshot', {
        tabId: tab.id,
        type: tab.type,
        reason: options.reason || 'snapshot-ready'
      });
      if (outcome?.timedOut) {
        return { ok: false, timedOut: true, reason: 'snapshot-ready-timeout' };
      }
      const result = outcome?.value || { ok: true };
      debug(context, 'awaitWorkspaceReadyForSnapshot.complete', {
        tabId: tab.id,
        type: tab.type,
        reason: options.reason || 'snapshot-ready',
        ok: result?.ok !== false,
        skipped: !!result?.skipped
      });
      return result || { ok: true };
    } catch (err) {
      console.error('awaitWorkspaceReadyForSnapshot error', { tabId: tab.id, type: tab.type, err });
      return { ok: false, error: err?.message || String(err) };
    }
  }

  namespace.awaitWorkspaceReadyForSnapshot = awaitWorkspaceReadyForSnapshot;

  function createSnapshotReadinessError(tab, result, reason) {
    const error = new Error(`Snapshot deferred because ${tab?.type || 'component'} has not published a settled graph frame.`);
    error.code = 'GRAPHITIX_SNAPSHOT_NOT_READY';
    error.tabId = tab?.id || null;
    error.component = tab?.type || null;
    error.reason = result?.reason || reason || 'snapshot-not-ready';
    error.readiness = result || null;
    return error;
  }

  async function createDocumentCheckpoint(context, options = {}) {
    const { session, workspaceState } = context || {};
    if (!session || !workspaceState) {
      throw new Error('Document checkpoint unavailable: missing session context.');
    }
    // Tie the checkpoint to the revision present before readiness or capture
    // awaits. An edit during snapshot construction must remain dirty on save.
    const sessionRevision = Number(workspaceState.sessionRevision) || 0;
    let sourceDescriptors = cloneWithSession(session, workspaceState.sourceDocuments || []);
    let projectDetails = cloneWithSession(session, workspaceState.projectDetails || []);
    const releaseAssets = window.Main?.prismDocuments?.retainSourceAssets?.(sourceDescriptors);
    try {
      const sourceId = String(options.sourceId || '').trim();
      const scope = sourceId ? 'source' : (options.scope === 'tab' ? 'tab' : 'workspace');
      const requestedSnapshotKind = options.snapshotKind || 'document-snapshot';
      const policy = resolveArchiveBuildPolicy({
        mode: options.policyMode || options.mode || 'manual-save',
        snapshotKind: requestedSnapshotKind,
        snapshotIntent: options.snapshotIntent,
        reason: options.reason || 'document-snapshot',
        scope,
        captureRenderCacheBeforeSnapshot: options.captureRenderCacheBeforeSnapshot,
        includeRenderCacheInSnapshot: options.includeRenderCacheInSnapshot
      });
      const captureRenderCache = policy.captureRenderCache === true;
      const includeRenderCache = policy.includeRenderCache === true;
      // Worker-backed normalization is a post-capture optimization only. It must
      // never change which live owner state is captured or whether readiness is
      // awaited.
      const deferArchiveNormalization = options.useWorker !== false
        && policy.snapshotKind === 'recovery'
        && !includeRenderCache;

      const activeTab = typeof session.getActiveTab === 'function' ? session.getActiveTab() : null;
      const activeInSourceScope = !sourceId
        || String(activeTab?.prismBinding?.sourceId || '') === sourceId;
      if (activeTab && activeInSourceScope && !activeTab.isWelcome && activeTab.type) {
        const readiness = await awaitWorkspaceReadyForSnapshot(context, activeTab, {
          reason: options.readyReason || `${options.reason || 'document-checkpoint'}-active-ready`,
          timeoutMs: options.readyTimeoutMs
        });
        if (readiness?.ok === false) {
          throw createSnapshotReadinessError(
            activeTab,
            readiness,
            options.readyReason || `${options.reason || 'document-checkpoint'}-active-ready`
          );
        }
      }
      assertRecoveryInteractionAvailable(context, policy, 'after-readiness');
      options.assertSaveTarget?.();

      // Capture mutable document/source information at the same boundary as
      // save coverage. An edit during readiness must not be cleared by an
      // older metadata snapshot paired with a newer tab revision.
      sourceDescriptors = cloneWithSession(session, workspaceState.sourceDocuments || []);
      projectDetails = cloneWithSession(session, workspaceState.projectDetails || []);
      const graphTabs = getGraphTabsFromWorkspaceState(workspaceState)
        .filter(tab => !sourceId || String(tab?.prismBinding?.sourceId || '') === sourceId);
      // Bind coverage to the revisions being captured, before snapshot work can
      // yield to later edits. Archive snapshots identify owners by runtimeTabId.
      const capturedCoverage = graphTabs.map(tab => typeof session.captureTabSaveCoverage === 'function'
        ? session.captureTabSaveCoverage(tab) : { tab, userRevision: Number(tab.userRevision) || 0 });
      const linkedDatasets = session.captureLinkedDatasetReadView?.(graphTabs);
      const preserveRenderCacheTabIds = policy.preserveRenderCacheTabScope === 'all'
        ? graphTabs.map(tab => tab?.id).filter(Boolean)
        : (activeInSourceScope ? [activeTab?.id || null].filter(Boolean) : []);
      const snapshot = await buildScopeSnapshot(context, scope, {
        ...options,
        linkedDatasets,
        reason: options.reason || 'document-snapshot',
        snapshotKind: policy.snapshotKind || requestedSnapshotKind,
        snapshotIntent: policy.snapshotIntent,
        captureRenderCache,
        includeRenderCache,
        deferArchiveNormalization,
        // Recovery and manual save share the same active-owner payload, layout,
        // preview, and completed render-cache checkpoint contract.
        skipActiveProjectionCapture: sourceId && !activeInSourceScope,
        sourceId,
        preserveRenderCacheTabIds
      });
      if (!snapshot || !Array.isArray(snapshot.tabs) || !snapshot.tabs.length) {
        return null;
      }
      const referencedSources = new Set(snapshot.tabs.map(tab => tab.prismBinding?.sourceId).filter(Boolean));
      for (const descriptor of sourceDescriptors.filter(source => referencedSources.has(source.sourceId))) {
        const current = workspaceState.sourceDocuments?.find(source => source.sourceId === descriptor.sourceId);
        if (current && (current.baselineHash !== descriptor.baselineHash
          || current.sourceGeneration !== descriptor.sourceGeneration)) {
          throw Object.assign(new Error('A Prism source changed while its workspace snapshot was being captured.'), {
            code: 'PRISM_SOURCE_CHANGED_DURING_CHECKPOINT'
          });
        }
      }
      const sourceArchive = await window.Main?.prismDocuments?.captureArchiveState?.(
        snapshot.tabs,
        sourceDescriptors
      ) || { documents: [], assets: [] };
      const snapshotTabIds = new Set(snapshot.tabs.map(tab => String(tab?.runtimeTabId || '')).filter(Boolean));
      const coverage = capturedCoverage
        .filter(entry => snapshotTabIds.has(String(entry.tab?.id || '')));
      return {
        scope,
        snapshot,
        sourceArchive,
        projectDetails,
        policy,
        fileName: resolveArchiveNameForScope(context, scope, options),
        sessionRevision,
        coverage,
        createdAt: Date.now()
      };
    } finally { releaseAssets?.(); }
  }

  namespace.createDocumentCheckpoint = createDocumentCheckpoint;

  async function serializeDocumentCheckpoint(context, checkpoint, options = {}) {
    if (!checkpoint?.snapshot || !Array.isArray(checkpoint.snapshot.tabs)) {
      throw new Error('Document checkpoint serialization requires a valid checkpoint.');
    }
    const Shared = context?.Shared || window.Shared;
    const graphArchive = ensureGraphArchiveApi(Shared);
    if (!graphArchive || typeof graphArchive.buildArchiveBlob !== 'function') {
      throw new Error('Shared.graphArchive.buildArchiveBlob is unavailable.');
    }
    return graphArchive.buildArchiveBlob({
      tabs: checkpoint.snapshot.tabs,
      activeIndex: checkpoint.snapshot.activeIndex,
      fileName: checkpoint.fileName,
      scope: checkpoint.scope,
      sourceDocuments: checkpoint.sourceArchive?.documents || [],
      sourceAssets: checkpoint.sourceArchive?.assets || [],
      projectDetails: checkpoint.projectDetails || [],
      compression: options.compression || 'STORE',
      payloadMode: options.payloadMode || 'full',
      useWorker: options.useWorker !== false,
      onPhase: options.onPhase
    });
  }

  namespace.serializeDocumentCheckpoint = serializeDocumentCheckpoint;

  async function applyParsedSession(context, parsed, meta = {}) {
    if (!canLoadFile(context)) {
      throw new Error('Session load unavailable: missing applySessionData context.');
    }
    const { session, withSessionContext, hideDuplicatePrompt, renderTabs, activateTab, showGraphSelection, workspaceState } = context;
    const sessionPayload = parsed?.session;
    if (!sessionPayload || !Array.isArray(sessionPayload.tabs)) {
      throw new Error('Invalid parsed archive payload: missing tabs.');
    }
    const loadMode = meta.loadMode === 'append' ? 'append' : 'replace';
    const requestedScope = sessionPayload.scope === 'workspace' || sessionPayload.scope === 'tab'
      ? sessionPayload.scope
      : null;
    const parsedScope = requestedScope || (sessionPayload.tabs.length > 1 ? 'workspace' : (sessionPayload.tabs.length === 1 ? 'tab' : null));

    let payloadToApply = sessionPayload;
    let fileScope = parsedScope;
    let fileHandle = meta.openAsCopy === true ? null : (meta.fileHandle || null);
    let fileName = meta.fileName || '';
    let existingTabCount = 0;
    let addedTabCount = sessionPayload.tabs.length;
    const prismDocuments = window.Main?.prismDocuments || null;
    let archiveSourceDocuments = Array.isArray(sessionPayload.sourceDocuments)
      ? sessionPayload.sourceDocuments
      : [];
    let archiveSourceAssets = Array.isArray(parsed?.sourceAssets) ? parsed.sourceAssets : [];
    let incomingSourceIdMap = new Map();
    let restoredSourceDocuments = [];

    if (loadMode === 'append') {
      const existingCheckpoint = await createDocumentCheckpoint(context, {
        scope: 'workspace',
        reason: meta.reason || 'graph-load-append-existing',
        snapshotKind: 'append-existing',
        policyMode: 'manual-save',
        captureRenderCacheBeforeSnapshot: true
      });
      const existingSnapshot = existingCheckpoint?.snapshot || null;
      const existingTabs = Array.isArray(existingSnapshot?.tabs) ? existingSnapshot.tabs : [];
      existingTabCount = existingTabs.length;
      const incoming = Array.isArray(sessionPayload.tabs) ? sessionPayload.tabs : [];
      const incomingTabs = incoming.some(tab => tab?.datasetId || tab?.payload?.sourceAxes)
        ? window.Shared.linkedDatasets.namespaceArchiveSources(existingTabs, incoming) : incoming;
      if (archiveSourceDocuments.length && typeof prismDocuments?.namespaceArchiveForAppend === 'function') {
        const namespaced = prismDocuments.namespaceArchiveForAppend({
          documents: archiveSourceDocuments,
          assets: archiveSourceAssets
        });
        archiveSourceDocuments = namespaced.documents;
        archiveSourceAssets = namespaced.assets;
        incomingSourceIdMap = namespaced.idMap;
      }
      const incomingActiveIndex = Number.isFinite(sessionPayload?.activeIndex)
        && sessionPayload.activeIndex >= 0
        && sessionPayload.activeIndex < incomingTabs.length
        ? sessionPayload.activeIndex
        : 0;
      addedTabCount = incomingTabs.length;
      const mergedTabs = [];
      existingTabs.forEach(tab => {
        mergedTabs.push({
          title: tab?.title || 'Workspace',
          type: tab?.type || tab?.payload?.type || null,
          archiveRuntimeTabId: tab?.archiveRuntimeTabId || tab?.runtimeTabId || null,
          datasetId: tab?.datasetId || null,
          linkGroupId: tab?.linkGroupId || null,
          dataBindings: tab?.dataBindings || [],
          linkedSourceData: tab?.linkedSourceData || null,
          linkedSourceRows: tab?.linkedSourceRows || null,
          linkedSourceColumns: tab?.linkedSourceColumns || null,
          linkedSourceRevision: tab?.linkedSourceRevision ?? null,
          linkedSourceSchema: tab?.linkedSourceSchema || null,
          payload: cloneWithSession(session, tab?.payload || null),
          layout: cloneWithSession(session, tab?.layout || null),
          previewMarkup: typeof tab?.previewMarkup === 'string' ? tab.previewMarkup : null,
          previewSignature: tab?.previewSignature || null,
          previewMeta: cloneWithSession(session, tab?.previewMeta || null),
          archiveRenderCache: cloneWithSession(session, tab?.archiveRenderCache || null),
          archiveRenderCacheSignature: tab?.archiveRenderCacheSignature || null,
          archiveRenderCacheLayoutSignature: tab?.archiveRenderCacheLayoutSignature || null,
          uiState: cloneWithSession(session, tab?.uiState || null),
          prismImportName: tab?.prismImportName || '',
          prismBinding: tab?.prismBinding && typeof tab.prismBinding === 'object'
            ? cloneWithSession(session, tab.prismBinding)
            : null
        });
      });
      // Scientific source identities were resolved together above. Visual
      // groups have their own namespace and cannot join unrelated documents.
      const existingGroupIds = new Set(existingTabs.map(tab => tab.linkGroupId).filter(Boolean));
      const incomingGroupMap = new Map();
      const uniqueAppendId = () => {
        if (window.crypto?.randomUUID) return window.crypto.randomUUID();
        throw new Error('Secure identifier generation is required to append linked datasets.');
      };
      const namespaceIncomingId = (value, seen, replacementMap) => {
        if (!value) return null;
        if (replacementMap.has(value)) return replacementMap.get(value);
        const next = seen.has(value) ? uniqueAppendId() : value;
        seen.add(next);
        replacementMap.set(value, next);
        return next;
      };
      incomingTabs.forEach(tab => {
        const remappedGroupId = namespaceIncomingId(tab.linkGroupId, existingGroupIds, incomingGroupMap);
        mergedTabs.push({
          title: tab?.title || 'Workspace',
          type: tab?.type || tab?.payload?.type || null,
          archiveRuntimeTabId: tab?.archiveRuntimeTabId || tab?.runtimeTabId || null,
          datasetId: tab.datasetId || null,
          linkGroupId: remappedGroupId,
          dataBindings: tab.datasetId ? cloneWithSession(session, tab.dataBindings || []) : [],
          linkedSourceData: tab?.linkedSourceData || null,
          linkedSourceRows: tab?.linkedSourceRows || null,
          linkedSourceColumns: tab?.linkedSourceColumns || null,
          linkedSourceRevision: tab?.linkedSourceRevision ?? null,
          linkedSourceSchema: tab?.linkedSourceSchema || null,
          payload: cloneWithSession(session, tab?.payload || null),
          layout: cloneWithSession(session, tab?.layout || null),
          previewMarkup: typeof tab?.previewMarkup === 'string' ? tab.previewMarkup : null,
          previewSignature: tab?.previewSignature || null,
          previewMeta: cloneWithSession(session, tab?.previewMeta || null),
          archiveRenderCache: cloneWithSession(session, tab?.archiveRenderCache || null),
          archiveRenderCacheSignature: tab?.archiveRenderCacheSignature || null,
          archiveRenderCacheLayoutSignature: tab?.archiveRenderCacheLayoutSignature || null,
          uiState: cloneWithSession(session, tab?.uiState || null),
          prismImportName: tab?.prismImportName || '',
          prismBinding: tab?.prismBinding && typeof tab.prismBinding === 'object'
            ? {
              ...cloneWithSession(session, tab.prismBinding),
              sourceId: incomingSourceIdMap.get(String(tab.prismBinding.sourceId || ''))
                || String(tab.prismBinding.sourceId || '')
            }
            : null
        });
      });
      payloadToApply = {
        ...sessionPayload,
        activeIndex: existingTabs.length + incomingActiveIndex,
        projectDetails: [
          ...(workspaceState.projectDetails || []),
          ...(sessionPayload.projectDetails || []).map(section => ({ ...section, id: `append-${window.crypto.randomUUID()}` }))
        ],
        sourceDocuments: [
          ...(Array.isArray(workspaceState?.sourceDocuments) ? cloneWithSession(session, workspaceState.sourceDocuments) : []),
          ...archiveSourceDocuments
        ],
        tabs: mergedTabs,
        scope: 'workspace'
      };
      fileScope = 'workspace';
      fileHandle = null;
      fileName = '';
    }

    try {
      if (typeof prismDocuments?.restoreArchiveState === 'function') {
        restoredSourceDocuments = await prismDocuments.restoreArchiveState(
          archiveSourceDocuments,
          archiveSourceAssets
        );
        if (loadMode === 'append') {
          const existingDocuments = Array.isArray(workspaceState?.sourceDocuments)
            ? cloneWithSession(session, workspaceState.sourceDocuments)
            : [];
          payloadToApply = {
            ...payloadToApply,
            sourceDocuments: [...existingDocuments, ...restoredSourceDocuments]
          };
        } else {
          payloadToApply = {
            ...payloadToApply,
            sourceDocuments: restoredSourceDocuments
          };
        }
      }

      const loadOptions = withSessionContext({
        reason: meta.reason || 'graph-load',
        fileHandle,
        fileName,
        fileScope,
        fileTargetKind: loadMode === 'append' || meta.openAsCopy === true ? 'new' : 'existing',
        hideDuplicatePrompt,
        renderTabs,
        activateTab,
        showGraphSelection
      });
      updateDocumentOpenTransaction(meta.documentOperation, {
        detail: payloadToApply.tabs.length === 1
          ? 'Restoring workspace…'
          : `Restoring ${payloadToApply.tabs.length} workspaces…`,
        current: 0,
        total: Math.max(1, payloadToApply.tabs.length)
      });
      const restoreResult = await session.applySessionData(payloadToApply, loadOptions);
      prismDocuments?.commitRestoredSources?.(restoredSourceDocuments);
      updateDocumentOpenTransaction(meta.documentOperation, {
        detail: 'Finishing…',
        current: Math.max(1, payloadToApply.tabs.length),
        total: Math.max(1, payloadToApply.tabs.length)
      });
      if (loadMode === 'append') {
        if (workspaceState) {
          workspaceState.sessionFileHandle = null;
          workspaceState.sessionFileName = ensureGraphFileName(context, '', 'workspace.graph');
          workspaceState.sessionFileScope = 'workspace';
          workspaceState.sessionFileTabId = null;
          workspaceState.sessionFileTargetKind = 'new';
        }
        if (existingTabCount > 0 && typeof session.markSessionDirty === 'function') {
          session.markSessionDirty('graph-load-append', { existingTabCount, addedTabCount, origin: 'user' });
        }
      }
      debug(context, 'applyParsedSession.complete', {
        loadMode,
        scope: fileScope,
        existingTabCount,
        addedTabCount,
        tabCount: payloadToApply.tabs.length
      });
      return {
        status: 'loaded',
        scope: fileScope,
        tabCount: payloadToApply.tabs.length,
        source: parsed?.source || 'unknown',
        loadMode,
        addedTabCount,
        restoreResult: restoreResult || null
      };
    } finally {
      prismDocuments?.releaseStagedSources?.(restoredSourceDocuments);
    }
  }

  async function restoreDocumentArchive(context, source, meta = {}, validatedArchive = null) {
    const Shared = context?.Shared || window.Shared;
    const graphArchive = ensureGraphArchiveApi(Shared);
    if (!graphArchive || typeof graphArchive.parseFile !== 'function') {
      throw new Error('Shared.graphArchive.parseFile is unavailable.');
    }
    const transactionMeta = {
      ...meta,
      fileName: meta.fileName || source?.name || 'workspace.graph'
    };
    const documentOperation = beginWorkspaceOperation(context, transactionMeta);
    try {
      const parsed = validatedArchive || await graphArchive.parseFile(source, {
        fileName: transactionMeta.fileName
      });
      debug(context, 'restoreDocumentArchive.parsed', {
        source: parsed?.source || 'unknown',
        tabCount: parsed?.session?.tabs?.length || 0,
        reason: meta.reason || 'graph-load'
      });
      const result = await applyParsedSession(context, parsed, {
        ...meta,
        fileName: transactionMeta.fileName,
        documentOperation
      });
      finishDocumentOpenTransaction(context, documentOperation);
      window.Main?.workspacePreparation?.start(context);
      return result;
    } catch (err) {
      failDocumentOpenTransaction(context, documentOperation, err);
      throw err;
    }
  }

  namespace.restoreDocumentArchive = restoreDocumentArchive;

  namespace.loadWorkspaceFile = async function loadWorkspaceFile(context, file, meta = {}) {
    return restoreDocumentArchive(context, file, {
      ...meta,
      reason: meta.reason || 'graph-load'
    });
  };

  namespace.saveWorkspaceArchiveWithScope = async function saveWorkspaceArchiveWithScope(context, options = {}) {
    const Shared = context?.Shared || window.Shared;
    const { session, workspaceState, sessionFileTypes } = context || {};
    const graphArchive = ensureGraphArchiveApi(Shared);
    if (!Shared?.fileIO || !graphArchive) {
      throw new Error('Save unavailable: missing Shared.fileIO or Shared.graphArchive.');
    }
    if (!session || !workspaceState) {
      throw new Error('Save unavailable: missing session context.');
    }
    if (hasActiveDocumentOperation(context)) {
      return { status: 'cancelled', reason: 'document-operation' };
    }

    const fileTargetKind = resolveSessionFileTargetKind(workspaceState);
    const existingFileScope = resolveSessionFileScope(workspaceState);
    const requestedScope = options.scope === 'workspace' || options.scope === 'tab'
      ? options.scope
      : null;
    const scope = requestedScope || (fileTargetKind === 'existing' ? existingFileScope : 'workspace');
    const targetTabId = scope === 'tab'
      ? String(options.targetTabId
        || (fileTargetKind === 'existing' ? resolveSessionFileTabId(workspaceState) : '')
        || session.getActiveTab?.()?.id
        || '').trim() || null
      : null;
    const rememberFile = options.rememberFile !== false;
    const requestedSnapshotKind = options.snapshotKind
      || (options.reason === 'autosave' ? 'autosave' : 'archive-save');
    const isAutosave = requestedSnapshotKind === 'autosave';
    const saveRevision = Number(workspaceState.sessionRevision) || 0;
    const fileHandle = workspaceState.sessionFileHandle;
    const targetTabs = workspaceState.tabs;
    const targetTabIdMatches = scope !== 'tab'
      || (fileTargetKind === 'existing' && resolveSessionFileTabId(workspaceState) === targetTabId);
    if (!options.forcePicker && fileTargetKind === 'existing' && !fileHandle) {
      return {
        status: 'error',
        reason: 'existing-file-handle-unavailable',
        fileName: workspaceState.sessionFileName || 'workspace.graph'
      };
    }
    if (!options.forcePicker && fileTargetKind === 'existing'
      && (scope !== existingFileScope || !targetTabIdMatches)) {
      return {
        status: 'error',
        reason: 'existing-file-target-mismatch',
        fileName: workspaceState.sessionFileName || ''
      };
    }
    const canReuseHandle = !options.forcePicker
      && fileTargetKind === 'existing'
      && !!fileHandle
      && scope === existingFileScope
      && (scope !== 'tab' || resolveSessionFileTabId(workspaceState) === targetTabId);
    const targetTab = scope === 'tab' ? findTabById(workspaceState, targetTabId) : null;
    if (!getGraphTabsFromWorkspaceState(workspaceState).length || (scope === 'tab' && !targetTab)) {
      return { status: 'cancelled', reason: 'no-tabs' };
    }
    const isCurrentTarget = () => workspaceState.tabs === targetTabs
      && !hasActiveDocumentOperation(context)
      && (scope !== 'tab' || findTabById(workspaceState, targetTabId) === targetTab);
    const assertCurrentTarget = () => {
      if (!isCurrentTarget()) {
        throw Object.assign(new Error('The save document changed.'), {
          name: 'GraphFileOwnerError', code: 'GRAPHITIX_SAVE_TARGET_CHANGED', status: 'cancelled'
        });
      }
    };
    const fileName = resolveArchiveNameForScope(context, scope, { ...options, targetTabId });
    let checkpoint = null;
    let checkpointPromise = null;
    const prepareCheckpoint = () => {
      if (!checkpointPromise) {
        checkpointPromise = (async () => {
          assertCurrentTarget();
          const captured = await createDocumentCheckpoint(context, {
            ...options, scope, targetTabId,
            reason: options.reason || 'archive-save',
            snapshotKind: requestedSnapshotKind,
            policyMode: isAutosave ? 'autosave' : 'manual-save',
            readyReason: 'pre-save-active-ready',
            assertSaveTarget: assertCurrentTarget
          });
          assertCurrentTarget();
          if (!captured) {
            throw Object.assign(new Error('The save document has no graph tabs.'), {
              name: 'GraphFileOwnerError', code: 'GRAPHITIX_SAVE_TARGET_CHANGED', status: 'cancelled'
            });
          }
          captured.sessionRevision = saveRevision;
          checkpoint = captured;
          return captured;
        })();
      }
      return checkpointPromise;
    };
    // Manual saves obtain their destination/permission during the click, then
    // capture canonical state through fileIO's lazy payload contract.
    // Autosave has no picker and retains its readiness deferral contract.
    if (isAutosave) {
      try {
        await prepareCheckpoint();
      } catch (err) {
        if (err?.code === RECOVERY_INTERACTION_ACTIVE_CODE) {
          return { status: 'skipped', reason: err.reason };
        }
        if (err?.code === 'GRAPHITIX_SNAPSHOT_NOT_READY') {
          return { status: 'skipped', reason: 'snapshot-not-ready' };
        }
        if (err?.code === 'GRAPHITIX_SAVE_TARGET_CHANGED') {
          return { status: 'cancelled', reason: 'file-target-changed' };
        }
        throw err;
      }
    }
    let archiveBlobPromise = null;
    const getArchiveBlob = () => {
      if (!archiveBlobPromise) {
        archiveBlobPromise = (async () => {
          const captured = await prepareCheckpoint();
          const blob = await serializeDocumentCheckpoint(context, captured, {
            compression: options.compression, payloadMode: options.payloadMode, useWorker: options.useWorker
          });
          assertCurrentTarget();
          return blob;
        })();
      }
      return archiveBlobPromise;
    };

    const saveFn = options.forcePicker || fileTargetKind === 'new'
      ? Shared.fileIO.saveGraphFileAs
      : Shared.fileIO.saveGraphFile;
    let result;
    try {
      result = await saveFn({
        context: 'workspace',
        fileHandle: canReuseHandle ? fileHandle : null,
        getPayload: getArchiveBlob,
        fileName,
        downloadFileName: fileName,
        fileTypes: sessionFileTypes,
        mimeType: 'application/zip',
        setFileHandle: handle => {
          if (rememberFile && isCurrentTarget()) {
            workspaceState.sessionFileHandle = handle || null;
            workspaceState.sessionFilePath = handle?.__desktopFilePath || '';
            workspaceState.sessionFileScope = scope;
            workspaceState.sessionFileTabId = targetTabId;
            workspaceState.sessionFileTargetKind = 'existing';
          }
          debug(context, 'save.handleStored', { hasHandle: !!handle, scope });
        },
        setFileName: name => {
          if (rememberFile && isCurrentTarget()) {
            workspaceState.sessionFileName = ensureGraphFileName(context, name || fileName, fileName);
            workspaceState.sessionFileScope = scope;
            workspaceState.sessionFileTabId = targetTabId;
            workspaceState.sessionFileTargetKind = 'existing';
          }
          debug(context, 'save.fileNameStored', { name: rememberFile ? workspaceState.sessionFileName : name, scope, rememberFile });
        }
      });
    } catch (err) {
      if (err?.code !== 'GRAPHITIX_SAVE_TARGET_CHANGED') throw err;
      return { status: 'cancelled', reason: 'file-target-changed' };
    }
    if (!isCurrentTarget() || result?.error?.code === 'GRAPHITIX_SAVE_TARGET_CHANGED') {
      return { status: 'cancelled', reason: 'file-target-changed' };
    }
    const snapshotPolicy = checkpoint?.policy || {};
    const snapshotKind = snapshotPolicy.snapshotKind || requestedSnapshotKind;
    const captureRenderCache = snapshotPolicy.captureRenderCache === true;

    if (result && (result.status === 'saved' || result.status === 'downloaded')) {
      if (rememberFile && typeof session.clearSessionDirty === 'function') {
        if (scope === 'tab' && typeof session.markTabCoverageSaved === 'function') {
          session.markTabCoverageSaved(checkpoint.coverage, checkpoint.sessionRevision, 'graph-tab-save-success');
        } else {
          session.clearSessionDirty('graph-save-success', checkpoint.sessionRevision);
        }
      }
      const fileNameAfterSave = ensureGraphFileName(context, result.fileName || workspaceState.sessionFileName || fileName, fileName);
      if (rememberFile) {
        if (result.status === 'saved') {
          workspaceState.sessionFileName = fileNameAfterSave;
          workspaceState.sessionFilePath = result.filePath || workspaceState.sessionFileHandle?.__desktopFilePath || workspaceState.sessionFilePath || '';
          workspaceState.sessionFileScope = scope;
          workspaceState.sessionFileTabId = targetTabId;
          workspaceState.sessionFileTargetKind = 'existing';
        } else if (options.forcePicker) {
          // A downloaded Save As copy has no reusable browser handle. Retire
          // the old target so later Save cannot silently overwrite it.
          workspaceState.sessionFileHandle = null;
          workspaceState.sessionFileName = fileNameAfterSave;
          workspaceState.sessionFilePath = '';
          workspaceState.sessionFileScope = null;
          workspaceState.sessionFileTabId = null;
          workspaceState.sessionFileTargetKind = 'new';
        } else if (fileTargetKind === 'new') {
          // Download fallback created a copy, but did not give us a target we
          // can update in place on the next Save.
          workspaceState.sessionFileName = fileNameAfterSave;
          workspaceState.sessionFileTargetKind = 'new';
        }
      }
      window.dispatchEvent(new CustomEvent('graphitix:document-state-change', {
        detail: {
          type: rememberFile && result.status === 'saved' ? 'saved' : 'saved-copy',
          dirty: !!workspaceState.sessionDirty,
          userDirty: !!workspaceState.sessionUserDirty,
          revision: Number(workspaceState.sessionRevision) || 0,
          savedRevision: checkpoint.sessionRevision,
          fileName: rememberFile ? (workspaceState.sessionFileName || fileNameAfterSave) : (result.fileName || fileName),
          filePath: rememberFile ? workspaceState.sessionFilePath : (result.filePath || ''),
          fileScope: scope,
          reason: options.reason || 'graph-save-success'
        }
      }));
    }

    debug(context, 'saveWorkspaceArchiveWithScope.result', {
      scope,
      status: result?.status || null,
      via: result?.via || null,
      snapshotKind,
      captureRenderCache,
      snapshotPolicyId: snapshotPolicy.policyId || 'unknown'
    });
    return Object.assign({ scope }, result || {},
      result && (result.status === 'saved' || result.status === 'downloaded')
        ? { savedRevision: checkpoint.sessionRevision,
          savedTabRevisions: checkpoint.coverage.map(entry => ({ tabId: entry.tab.id,
            userRevision: entry.userRevision, datasetId: entry.datasetId || null,
            datasetRevision: entry.datasetRevision ?? null })) }
        : {});
  };

  namespace.handleSessionSaveClick = async function handleSessionSaveClick(context, options = {}) {
    const { workspaceState, session } = context || {};
    const hasRequestedScope = options.scope === 'tab' || options.scope === 'workspace';
    const scope = hasRequestedScope
      ? options.scope
      : (resolveSessionFileTargetKind(workspaceState) === 'existing'
        ? resolveSessionFileScope(workspaceState)
        : 'workspace');
    debug(context, 'handleSessionSaveClick.scope', { scope, explicit: options.scope || null });

    const targetTabId = scope === 'tab'
      ? String(options.targetTabId
        || (resolveSessionFileTargetKind(workspaceState) === 'existing' ? resolveSessionFileTabId(workspaceState) : '')
        || session?.getActiveTab?.()?.id
        || '').trim() || null
      : null;
    const snapshotActiveTabId = String(session?.getActiveTab?.()?.id || '').trim() || null;
    const nativeSaveOptions = {
      ...options,
      scope,
      ...(targetTabId ? { targetTabId } : {}),
      snapshotActiveTabId
    };
    const isManualSave = (options.forcePicker !== true || options.promptFormat === true)
      && options.nativeOnly !== true
      && options.skipFormatPrompt !== true
      && options.snapshotKind !== 'autosave'
      && options.reason !== 'autosave';
    const initiatingTabId = String(options.initiatingTabId
      || (options.promptFormat === true && options.targetTabId ? options.targetTabId : '')
      || snapshotActiveTabId
      || '').trim();
    const initiatingTab = (Array.isArray(workspaceState?.tabs) ? workspaceState.tabs : [])
      .find(tab => tab?.id === initiatingTabId) || null;
    const sourceId = String(initiatingTab?.prismBinding?.sourceId || '');
    if (isManualSave && sourceId) {
      const linkedTabs = (Array.isArray(workspaceState?.tabs) ? workspaceState.tabs : [])
        .filter(tab => String(tab?.prismBinding?.sourceId || '') === sourceId);
      const descriptor = (Array.isArray(workspaceState?.sourceDocuments) ? workspaceState.sourceDocuments : [])
        .find(item => String(item?.sourceId || '') === sourceId);
      const prismDocuments = window.Main?.prismDocuments || null;
      const availability = prismDocuments?.getSaveAvailability?.(initiatingTabId) || {};
      let prismSaveAvailable = availability.available === true
        && typeof prismDocuments?.saveToPrism === 'function';
      let blockedReason = prismSaveAvailable
        ? (availability.reason || 'The current Prism save capability passed its checks.')
        : (availability.reason === 'not-prism-linked'
          ? 'Prism writing is not enabled for this source yet. Save as .graph to preserve your Graphitix changes.'
          : (!availability.available
            ? (availability.reason || 'Prism writing has not passed its format validation gates. Save as .graph to preserve your Graphitix changes.')
            : 'The Prism save handler is not installed for this source. Save as .graph to preserve your Graphitix changes.'));
      const prompt = window.Main?.saveFormatPrompt?.request;
      if (typeof prompt !== 'function') {
        return { status: 'error', reason: 'save-format-prompt-unavailable' };
      }
      const existingTabTargetMismatch = resolveSessionFileTargetKind(workspaceState) === 'existing'
        && resolveSessionFileScope(workspaceState) === 'tab'
        && resolveSessionFileTabId(workspaceState) !== initiatingTabId;
      const graphSaveOptions = existingTabTargetMismatch
        ? { ...nativeSaveOptions, scope: 'workspace', targetTabId: null, forcePicker: true }
        : nativeSaveOptions;
      const nativeGraphTabs = (Array.isArray(workspaceState?.tabs) ? workspaceState.tabs : [])
        .filter(tab => tab && !tab.isWelcome && tab.type)
        .filter(tab => graphSaveOptions.scope !== 'tab'
          || tab.id === graphSaveOptions.targetTabId);
      const choiceTabs = workspaceState.tabs;
      const choiceSources = workspaceState.sourceDocuments;
      const choiceBinding = initiatingTab.prismBinding;
      const choiceLinkedBindings = linkedTabs.map(tab => tab.prismBinding);
      const choiceGeneration = descriptor?.sourceGeneration;
      const targetKeys = ['sessionFileHandle', 'sessionFileName', 'sessionFilePath',
        'sessionFileScope', 'sessionFileTabId', 'sessionFileTargetKind'];
      const choiceFileTarget = targetKeys.map(key => workspaceState[key]);
      const choiceOwnerCurrent = () => {
        const currentNativeTabs = getGraphTabsFromWorkspaceState(workspaceState)
          .filter(tab => graphSaveOptions.scope !== 'tab' || tab.id === graphSaveOptions.targetTabId);
        const currentLinkedTabs = (workspaceState.tabs || [])
          .filter(tab => String(tab?.prismBinding?.sourceId || '') === sourceId);
        return workspaceState.tabs === choiceTabs
          && workspaceState.sourceDocuments === choiceSources
          && choiceTabs.includes(initiatingTab)
          && initiatingTab.prismBinding === choiceBinding
          && descriptor?.sourceGeneration === choiceGeneration
          && !hasActiveDocumentOperation(context)
          && targetKeys.every((key, index) => workspaceState[key] === choiceFileTarget[index])
          && currentLinkedTabs.length === linkedTabs.length
          && currentLinkedTabs.every((tab, index) => tab === linkedTabs[index]
            && tab.prismBinding === choiceLinkedBindings[index])
          && currentNativeTabs.length === nativeGraphTabs.length
          && currentNativeTabs.every((tab, index) => tab === nativeGraphTabs[index]);
      };
      let preparedPrismSave = null;
      let blockedSaveResult = prismSaveAvailable ? null : { status: 'blocked', reason: blockedReason };
      if (prismSaveAvailable && typeof prismDocuments?.preflightSaveToPrism === 'function') {
        const checked = await prismDocuments.preflightSaveToPrism(context, {
          initiatingTabId, sourceId, sourceGeneration: choiceGeneration
        });
        if (checked?.status === 'ready') preparedPrismSave = checked.prepared || null;
        else {
          blockedSaveResult = checked?.result || { status: 'blocked', reason: 'Prism save preflight failed.' };
          blockedReason = String(blockedSaveResult.reason || 'Prism save preflight failed.');
          prismSaveAvailable = false;
        }
      }
      if (!choiceOwnerCurrent()) return { status: 'cancelled', reason: 'save-choice-owner-changed' };
      const runChoice = action => choiceOwnerCurrent()
        ? action() : { status: 'cancelled', reason: 'save-choice-owner-changed' };
      return prompt.call(window.Main.saveFormatPrompt, {
        sourceName: descriptor?.originalName || availability.sourceName || 'Prism project',
        linkedTabs: linkedTabs.map(tab => ({
          title: tab.title || 'Workspace',
          modified: tab.userModified === true || tab.payloadDirty === true || tab.layoutDirty === true
        })),
        nativeScopeLabel: graphSaveOptions.scope === 'tab'
          ? 'Current tab'
          : 'Workspace',
        prismAvailable: prismSaveAvailable,
        blockedReason,
        blockedResult: blockedSaveResult,
        onPrism: prismSaveAvailable
          ? () => runChoice(() => prismDocuments.saveToPrism(context, {
            initiatingTabId, sourceId, sourceGeneration: choiceGeneration, preparedSave: preparedPrismSave
          }))
          : null,
        onNative: () => runChoice(() => namespace.saveWorkspaceArchiveWithScope(context, graphSaveOptions))
      });
    }

    return namespace.saveWorkspaceArchiveWithScope(context, nativeSaveOptions);
  };

  namespace.handleSessionLoadClick = async function handleSessionLoadClick(context, options = {}) {
    const Shared = context?.Shared || window.Shared;
    const { sessionFileTypes, dom } = context || {};
    if (!Shared?.fileIO || typeof Shared.fileIO.openGraphFile !== 'function') {
      console.warn('Load unavailable: missing Shared.fileIO.openGraphFile');
      dom?.sessionFileInput?.click?.();
      return { status: 'error', reason: 'no-open-handler' };
    }
    if (hasActiveDocumentOperation(context)) {
      return { status: 'cancelled', reason: 'document-operation' };
    }
    if (!confirmWorkspaceReplacement(context)) {
      return { status: 'cancelled', reason: 'replace-denied' };
    }

    let lastHandle = null;
    let lastName = '';
    try {
      const result = await Shared.fileIO.openGraphFile({
        context: 'workspace',
        setFileHandle: handle => {
          lastHandle = handle || null;
          debug(context, 'load.handleCaptured', { hasHandle: !!handle });
        },
        setFileName: name => {
          lastName = String(name || '').trim();
          debug(context, 'load.fileNameCaptured', { name: lastName });
        },
        fileTypes: sessionFileTypes,
        loadFromFile: async file => {
          await namespace.loadWorkspaceFile(context, file, {
            reason: options.reason || 'graph-load-picker',
            fileHandle: lastHandle,
            fileName: file?.name || lastName
          });
        },
        triggerInput: () => {
          if (dom?.sessionFileInput) {
            dom.sessionFileInput.value = '';
            dom.sessionFileInput.click();
          }
        }
      });
      debug(context, 'handleSessionLoadClick.result', {
        status: result?.status || null,
        via: result?.via || null
      });
      return result;
    } catch (err) {
      debug(context, 'handleSessionLoadClick.error', { message: err?.message || String(err) });
      return { status: 'error', error: err };
    }
  };

  namespace.handleDesktopOpenFilePath = async function handleDesktopOpenFilePath(context, filePath, options = {}) {
    const Shared = context?.Shared || window.Shared;
    const normalizedPath = String(filePath || '').trim();
    if (!normalizedPath) {
      return { status: 'error', reason: 'missing-file-path' };
    }
    if (hasActiveDocumentOperation(context)) {
      return { status: 'cancelled', reason: 'document-operation' };
    }
    if (!Shared?.fileIO || typeof Shared.fileIO.openGraphFilePath !== 'function') {
      console.warn('Desktop file open unavailable: missing Shared.fileIO.openGraphFilePath');
      return { status: 'error', reason: 'no-desktop-path-open-handler' };
    }
    if (!confirmWorkspaceReplacement(context)) {
      return { status: 'cancelled', reason: 'replace-denied' };
    }

    let lastHandle = null;
    let lastName = '';
    try {
      const result = await Shared.fileIO.openGraphFilePath({
        context: 'desktop-file-association',
        filePath: normalizedPath,
        setFileHandle: handle => {
          lastHandle = handle || null;
          debug(context, 'desktopOpen.handleCaptured', { hasHandle: !!handle });
        },
        setFileName: name => {
          lastName = String(name || '').trim();
          debug(context, 'desktopOpen.fileNameCaptured', { name: lastName });
        },
        loadFromFile: async file => {
          await namespace.loadWorkspaceFile(context, file, {
            reason: options.reason || 'desktop-file-association',
            fileHandle: lastHandle,
            fileName: file?.name || lastName,
            filePath: normalizedPath
          });
        }
      });
      debug(context, 'handleDesktopOpenFilePath.result', {
        status: result?.status || null,
        via: result?.via || null,
        filePath: normalizedPath
      });
      return result;
    } catch (err) {
      debug(context, 'handleDesktopOpenFilePath.error', {
        filePath: normalizedPath,
        message: err?.message || String(err)
      });
      return { status: 'error', filePath: normalizedPath, error: err };
    }
  };

  namespace.handleSessionInputChange = function handleSessionInputChange(context, event) {
    const input = event?.target;
    const file = input?.files && input.files[0];
    if (!file) {
      debug(context, 'handleSessionInputChange.noFile');
      return;
    }
    if (hasActiveDocumentOperation(context)) {
      if (input) input.value = '';
      return;
    }
    if (!confirmWorkspaceReplacement(context)) {
      if (input) {
        input.value = '';
      }
      return;
    }
    const fileName = String(file.name || '').trim();
    namespace.loadWorkspaceFile(context, file, {
      reason: 'graph-load-input',
      fileHandle: null,
      fileName
    }).catch(err => {
      debug(context, 'handleSessionInputChange.error', { message: err?.message || String(err) });
    }).finally(() => {
      if (input) {
        input.value = '';
      }
    });
  };

  namespace.shouldWarnBeforeUnload = function shouldWarnBeforeUnload(context) {
    const { session, workspaceState, withSessionContext } = context || {};
    if (!session || !workspaceState || typeof withSessionContext !== 'function') {
      return false;
    }
    let persistedActive = false;
    try {
      const active = session.getActiveTab?.();
      if (active && !active.isWelcome) {
        // GTX-024: ordinary file import now publishes through an owner transaction.
        // Other user commands (including table-format conversions) still use projection
        // loads and later component capture. Until all such commands have a certified
        // owner commit boundary, a clean payload is not proof of live-state equivalence.
        // Retain the live capture for both unsaved-data detection and recovery.
        persistedActive = !!session.persistActiveTabState(active, withSessionContext({
          reason: 'beforeunload',
          origin: 'lifecycle',
          snapshotIntent: {
            saveLike: false,
            lifecycleSnapshot: true,
            captureLivePayload: true,
            allowSkipLivePayloadCapture: false,
            reasonSkippable: false,
            snapshotCapture: true
          },
          captureRenderCache: false
        }));
      }
    } catch (err) {
      console.error('beforeunload persist error', err);
    }
    const hasData = typeof session.graphTabsHaveData === 'function'
      ? !!session.graphTabsHaveData()
      : getGraphTabsFromWorkspaceState(workspaceState).length > 0;
    const shouldWarn = !!workspaceState.sessionUserDirty && hasData;
    debug(context, 'shouldWarnBeforeUnload', {
      shouldWarn,
      dirty: !!workspaceState.sessionDirty,
      userDirty: !!workspaceState.sessionUserDirty,
      hasData,
      persistedActive
    });
    return shouldWarn;
  };

  namespace.buildWorkspaceArchiveBlob = async function buildWorkspaceArchiveBlob(context, options = {}) {
    if (hasActiveDocumentOperation(context)) {
      return null;
    }
    const Shared = context?.Shared || window.Shared;
    const graphArchive = ensureGraphArchiveApi(Shared);
    if (!graphArchive || typeof graphArchive.buildArchiveBlob !== 'function') {
      throw new Error('Shared.graphArchive.buildArchiveBlob is unavailable.');
    }
    const now = () => window.performance?.now?.() ?? Date.now();
    const checkpointStartedAt = now();
    const checkpoint = await createDocumentCheckpoint(context, {
      ...options,
      scope: options.scope === 'tab' ? 'tab' : 'workspace',
      reason: options.reason || 'document-snapshot',
      snapshotKind: options.snapshotKind || 'document-snapshot',
      policyMode: options.policyMode || options.mode || 'manual-save'
    });
    options.onPhase?.({ phase: 'checkpoint', ms: now() - checkpointStartedAt });
    if (!checkpoint) {
      return null;
    }
    const serializationStartedAt = now();
    const blob = await serializeDocumentCheckpoint(context, checkpoint, options);
    options.onPhase?.({ phase: 'serialization-total', ms: now() - serializationStartedAt });
    return blob;
  };

  namespace.applyArchiveBlob = async function applyArchiveBlob(context, blob, meta = {}, validatedArchive = null) {
    return restoreDocumentArchive(context, blob, {
      ...meta,
      reason: meta.reason || 'recovery-restore',
      fileHandle: meta.fileHandle || null,
      fileName: meta.fileName || blob?.name || '',
      loadMode: meta.loadMode || 'replace'
    }, validatedArchive);
  };

  namespace.autosaveWorkspace = async function autosaveWorkspace(context, options = {}) {
    const { workspaceState, session } = context || {};
    if (!workspaceState || !session) {
      return { status: 'error', reason: 'missing-context' };
    }
    if (hasActiveDocumentOperation(context)) {
      return { status: 'skipped', reason: 'document-operation' };
    }
    if (!workspaceState.sessionUserDirty) {
      return { status: 'skipped', reason: 'clean' };
    }
    const scope = workspaceState.sessionFileScope === 'tab' ? 'tab' : 'workspace';
    const targetTabId = scope === 'tab' ? resolveSessionFileTabId(workspaceState) : null;
    if (scope === 'tab'
      && (!targetTabId || targetTabId !== String(session.getActiveTab?.()?.id || '').trim())) {
      return { status: 'skipped', reason: 'file-target-tab-inactive' };
    }
    const handle = workspaceState.sessionFileHandle;
    if (handle?.__desktopFilePath) {
      return namespace.saveWorkspaceArchiveWithScope(context, {
        ...options,
        reason: options.reason || 'autosave',
        snapshotKind: 'autosave',
        scope,
        targetTabId,
        forcePicker: false
      });
    }
    if (handle && typeof handle.queryPermission === 'function') {
      try {
        const permission = await handle.queryPermission({ mode: 'readwrite' });
        if (permission === 'granted') {
          return namespace.saveWorkspaceArchiveWithScope(context, {
            ...options,
            reason: options.reason || 'autosave',
            snapshotKind: 'autosave',
            scope,
            targetTabId,
            forcePicker: false
          });
        }
      } catch (err) {
        debug(context, 'autosaveWorkspace.permissionCheckFailed', { message: err?.message || String(err) });
      }
    }
    return { status: 'skipped', reason: 'no-file-target' };
  };

  console.debug('Debug: sessionActions.js wiring complete', { exports: Object.keys(namespace) });
})();
