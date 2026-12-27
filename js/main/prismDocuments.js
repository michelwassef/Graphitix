(function() {
  'use strict';

  const Main = window.Main = window.Main || {};
  const api = Main.prismDocuments = Main.prismDocuments || {};
  const SOURCE_SCHEMA_VERSION = 1;
  const runtimeHandles = new Map();
  const sourceSaveLocks = new Set();
  const fileSourceIds = new WeakMap();
  const importDocumentIds = new WeakMap();
  const preparingSourceIdentities = new WeakMap();
  let workspaceState = null;
  let session = null;

  function rememberSourceTarget(sourceId, handle) {
    if (!handle) return;
    runtimeHandles.set(sourceId, handle);
  }

  function createId() {
    if (typeof window.crypto?.randomUUID === 'function') return `prism-${window.crypto.randomUUID()}`;
    const random = Math.random().toString(36).slice(2);
    return `prism-${Date.now().toString(36)}-${random}`;
  }

  function bytesOf(value) {
    if (value instanceof Uint8Array) return value;
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return new Uint8Array(value);
  }

  function clonePlain(value) {
    if (value == null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  let assetStore = null;
  let operationCount = 0;
  let collectionTimer = null;
  const stagedRestores = new WeakMap();

  function descriptorAssets(documents) {
    return (Array.isArray(documents) ? documents : []).flatMap(descriptor => [
      String(descriptor?.baselineAssetId || descriptor?.sourceId || ''),
      String(descriptor?.previousBaselineAssetId || ''),
      String(descriptor?.pendingSave?.candidateAssetId || '')
    ]).filter(Boolean);
  }

  function liveSourceIds() {
    return new Set([...(workspaceState?.tabs || []).map(tab => tab?.prismBinding?.sourceId), ...sourceSaveLocks].filter(Boolean));
  }

  function storage() {
    if (!assetStore) {
      assetStore = window.Shared.prismAssetStore.create({
        getLiveRoots: () => descriptorAssets(currentDescriptors().filter(descriptor => liveSourceIds().has(descriptor.sourceId))),
        getRecoveryRoots: async () => {
          const reader = window.Main?.documentState?.getPrismRecoveryAssetIds;
          // Until recovery is initialized, no complete reachability proof exists.
          if (typeof reader !== 'function') throw new Error('Prism recovery roots are not ready.');
          return reader();
        }
      });
    }
    return assetStore;
  }

  function scheduleCollection() {
    if (collectionTimer != null) return;
    collectionTimer = window.setTimeout(() => {
      collectionTimer = null;
      api.collectRetiredAssets().catch(error => {
        if (window.Shared?.isDebugEnabled?.()) console.debug('Prism asset collection deferred', { message: error.message });
      });
    }, 250);
  }

  function beginAssetOperation() {
    operationCount++;
    const release = storage().hold();
    return () => { release(); operationCount--; scheduleCollection(); };
  }

  async function storeAsset(id, blob) { return storage().put(id, blob); }
  async function readAsset(id) { return storage().get(id); }
  api.retainSourceAssets = function retainSourceAssets(documents) {
    const ids = descriptorAssets(documents);
    if (!ids.length) return () => {};
    const release = storage().retain(ids);
    return () => { release(); scheduleCollection(); };
  };

  api.withRecoverySourceReferences = async function withRecoverySourceReferences(read, consume) {
    try {
      return await storage().withReferences(read,
        journals => [
          ...descriptorAssets(journals.local?.meta?.sourceDocuments),
          ...descriptorAssets(journals.durable?.meta?.sourceDocuments)
        ], consume);
    } finally { scheduleCollection(); }
  };

  api.scheduleAssetCollection = scheduleCollection;

  api.collectRetiredAssets = async function collectRetiredAssets() {
    if (!assetStore) return { status: 'empty' };
    if (!operationCount) {
      const sourceIds = liveSourceIds();
      const descriptors = currentDescriptors();
      for (let index = descriptors.length - 1; index >= 0; index--) {
        const id = descriptors[index].sourceId;
        if (sourceIds.has(id)) continue;
        descriptors.splice(index, 1);
        runtimeHandles.delete(id);
      }
    }
    return storage().collect();
  };

  const normalizedSourceDescriptors = new WeakSet();
  function currentDescriptors() {
    if (!workspaceState) return [];
    if (!Array.isArray(workspaceState.sourceDocuments)) workspaceState.sourceDocuments = [];
    // Old .graph files can include Prism result JSON/CSV in source descriptor
    // copies. Keep the original Prism bytes in the asset store, not in the
    // scientific state. Sanitize once per hydrated document object.
    for(const descriptor of workspaceState.sourceDocuments){
      if(!descriptor || typeof descriptor !== 'object'
        || normalizedSourceDescriptors.has(descriptor)) continue;
      const sanitize = window.Shared?.prismAnalyses?.parameterOnlyDefinition;
      if(typeof sanitize === 'function' && Array.isArray(descriptor.nativeAnalysisDescriptors)){
        descriptor.nativeAnalysisDescriptors = descriptor.nativeAnalysisDescriptors
          .map(definition => sanitize(definition))
          .filter(Boolean);
        normalizedSourceDescriptors.add(descriptor);
      }
    }
    return workspaceState.sourceDocuments;
  }

  function descriptorFor(sourceId, descriptors = currentDescriptors()) {
    return descriptors.find(item => item?.sourceId === sourceId) || null;
  }

  function makeTableIndex(result) {
    return (Array.isArray(result?.prismTables) ? result.prismTables : []).map((table, index) => ({
      sheetId: String(table?.id || ''),
      title: String(table?.title || `Table ${index + 1}`),
      component: String(table?.prismMeta?.component || ''),
      supported: table?.prismMeta?.supported !== false,
      tableType: String(table?.prismMeta?.tableType || ''),
      dataFormat: String(table?.prismMeta?.dataFormat || '')
    })).filter(table => table.sheetId);
  }

  function isImportOwnerCurrent(token) {
    return !!token && token.workspaceState === workspaceState
      && token.documentGeneration === (Number(workspaceState?.documentGeneration) || 0)
      && token.sourceDocuments === workspaceState?.sourceDocuments
      && workspaceState.tabs.includes(token.tab)
      && token.tab.prismBinding === token.binding
      && workspaceState.documentOperation?.active !== true;
  }

  function assertImportOwner(token) {
    if (!isImportOwnerCurrent(token)) {
      throw Object.assign(new Error('The Prism import owner changed.'), { code: 'PRISM_IMPORT_OWNER_CHANGED' });
    }
  }

  // Only the exact importing owner may resolve the provisional source
  // identity. Nothing is published to the durable binding before retention.
  api.getAnalysisSourceBinding = function getAnalysisSourceBinding(tab) {
    if (!tab || !workspaceState?.tabs?.includes(tab)) return null;
    if (tab.prismBinding) return tab.prismBinding;
    const preparing = preparingSourceIdentities.get(tab);
    return preparing && isImportOwnerCurrent(preparing.ownerToken) ? preparing.identity : null;
  };

  function journalSourceBinding(tab) {
    window.Main?.documentState?.scheduleCanonicalJournal?.({
      tabId: tab.id, reason: 'prism-source-binding'
    }, { writeAll: true, skipSessionFlush: true });
  }

  async function registerSource(file, result, sourceContext, ownerToken) {
    assertImportOwner(ownerToken);
    let sourceId = file && typeof file === 'object' ? fileSourceIds.get(file) : null;
    if (sourceId && descriptorFor(sourceId)) {
      const existingHandle = sourceContext?.fileHandle;
      if (existingHandle) rememberSourceTarget(sourceId, existingHandle);
      return descriptorFor(sourceId);
    }
    const inspected = sourceContext?.sourceBytes
      ? await window.Shared?.prismDocument?.inspectBytes?.(file.name, sourceContext.sourceBytes)
      : await window.Shared?.prismDocument?.inspectSource?.(file);
    if (!inspected) throw new Error('Prism source inspection is unavailable.');
    assertImportOwner(ownerToken);
    const existingDocuments = currentDescriptors();
    const hasNativeAnalysisIndex = Array.isArray(result?.prismNativeAnalysisDescriptors);
    const hasCompleteNativeAnalysisIndex = hasNativeAnalysisIndex && result.prismNativeAnalysisDescriptorsComplete !== false;
    const nativeAnalysisDescriptors = (hasNativeAnalysisIndex
      ? result.prismNativeAnalysisDescriptors
      : (Array.isArray(result?.prismAnalyses) ? result.prismAnalyses : []))
      .map(definition => window.Shared?.prismAnalyses?.parameterOnlyDefinition?.(definition))
      .filter(Boolean);
    if (sourceContext?.fileHandle) {
      for (const candidate of existingDocuments) {
        const candidateHandle = runtimeHandles.get(String(candidate?.sourceId || ''));
        if (!candidateHandle || typeof candidateHandle.isSameEntry !== 'function') continue;
        let sameEntry = false;
        try {
          sameEntry = await candidateHandle.isSameEntry(sourceContext.fileHandle);
        } catch (_error) {
          // A failed identity probe grants no authority to merge source groups.
          sameEntry = false;
        }
        assertImportOwner(ownerToken);
        if (sameEntry && candidate.baselineHash === inspected.sha256
          && Number(candidate.baselineByteLength) === inspected.byteLength) {
          if (hasCompleteNativeAnalysisIndex
            || !Array.isArray(candidate.nativeAnalysisDescriptors)
            || candidate.nativeAnalysisDescriptors.length === 0) {
            candidate.nativeAnalysisDescriptors = nativeAnalysisDescriptors;
            candidate.nativeAnalysisDescriptorsComplete = hasCompleteNativeAnalysisIndex;
          }
          rememberSourceTarget(String(candidate.sourceId), sourceContext.fileHandle);
          fileSourceIds.set(file, String(candidate.sourceId));
          return candidate;
        }
      }
    }
    sourceId = createId();
    const blob = new Blob([inspected.bytes], { type: 'application/octet-stream' });
    await storeAsset(sourceId, blob);
    assertImportOwner(ownerToken);
    storage().cache(sourceId, blob);
    const sourceFormat = result?.prismMeta?.sourceFormat === 'pzfx' ? 'pzfx' : 'prism';
    const projectNotes = clonePlain(result.prismProjectNotes || []);
    const descriptor = {
      sourceId,
      schemaVersion: SOURCE_SCHEMA_VERSION,
      sourceFormat,
      originalName: inspected.name,
      sourceGeneration: 1,
      baselineHash: inspected.sha256,
      baselineByteLength: inspected.byteLength,
      baselineAssetId: sourceId,
      previousBaselineAssetId: null,
      identity: sourceContext?.fileHandle ? 'handle-captured' : 'relink-required',
      prismProfile: {
        formatVersion: String(result?.prismDocumentProfile?.formatVersion || ''),
        prismVersion: String(result?.prismDocumentProfile?.prismVersion || ''),
        prismPlatform: String(result?.prismDocumentProfile?.prismPlatform || '')
      },
      objectIndex: { tables: makeTableIndex(result) },
      nativeAnalysisDescriptors,
      nativeAnalysisDescriptorsComplete: hasCompleteNativeAnalysisIndex,
      nativeProvenanceRevision: 1
    };
    descriptor.projectNotes = projectNotes;
    descriptor.baselineProjectNotes = clonePlain(projectNotes);
    currentDescriptors().push(descriptor);
    if (file && typeof file === 'object') fileSourceIds.set(file, sourceId);
    if (sourceContext?.fileHandle) rememberSourceTarget(sourceId, sourceContext.fileHandle);
    return descriptor;
  }

  // Keep the native, decoded graph presentation alongside its source asset,
  // not in the editable Graphitix payload. The original archive bytes remain
  // authoritative; this is a diagnostic/serialization index keyed by native
  // graph identity and the exact original source hash.
  function retainOriginalGraphSettings(descriptor, result) {
    const graphId = String(result?.prismSourceBinding?.graphId
      || result?.prismGraphAssociation?.graphSheetId || '').trim();
    // The decoder's pre-application snapshot is the native original. Style
    // handlers can mutate result.prismStyle while populating owner controls.
    const pristineStyle = result?.prismOriginalStyle;
    if (!graphId || !pristineStyle || !descriptor) return null;
    const nativeSettings = descriptor.originalGraphSettings || (descriptor.originalGraphSettings = {});
    // A source can advance after validated saveback. Earlier generations
    // remain immutable; never relabel them as the new source's native values.
    const key = `${descriptor.baselineHash}:${graphId}`;
    const existing = nativeSettings[key];
    if (existing) {
      return { version: 1, graphId, sourceHash: existing.sourceHash };
    }
    // Prism graph styles are presentation/structural descriptors only. Never
    // copy saved native statistical result values into the Graphitix owner.
    nativeSettings[key] = {
      version: 1,
      graphId,
      sourceHash: descriptor.baselineHash,
      sourceGeneration: descriptor.sourceGeneration,
      settings: clonePlain(pristineStyle)
    };
    return { version: 1, graphId, sourceHash: descriptor.baselineHash };
  }

  async function captureImportedTabBaseline(ownerToken, importedNotes = null) {
    const tab = ownerToken?.tab || null;
    if (!tab) return null;
    const activeOwner = () => String(workspaceState?.activeTabId || session?.getActiveTab?.()?.id || '') === String(tab.id || '');
    const component = window.Components?.[tab.type];
    const declined = (reason, details = {}) => {
      if (window.Shared?.tableImport?.isPrismImportTraceEnabled?.() === true) {
        console.info('[Graphitix Prism import trace]', { event: 'saveback-baseline-declined', tabId: tab.id,
          component: tab.type, reason, lastUserModifiedReason: tab.lastUserModifiedReason || null, ...details });
      }
      return null;
    };
    if (!activeOwner() || typeof component?.awaitReadyForSnapshot !== 'function'
      || typeof session?.persistActiveTabState !== 'function') return declined('owner-or-readiness-contract-unavailable');
    let revision = Number(tab.userRevision) || 0;
    const controls = window.Main?.domControls;
    const activation = controls?.getActivationSequence?.();
    const sameActivation = () => activation === undefined || controls?.isActivationCurrent?.(activation) === true;
    try {
      const ready = await component.awaitReadyForSnapshot({
        tabId: tab.id, reason: 'prism-import-saveback-baseline', timeoutMs: 30_000
      });
      assertImportOwner(ownerToken);
      if (ready?.ok !== true) return declined('owner-not-ready', { readinessReason: ready?.reason || null });
      if (!activeOwner() || !sameActivation()) return declined('activation-changed');
      if ((Number(tab.userRevision) || 0) !== revision) return declined('revision-changed-during-readiness', { revision, currentRevision: tab.userRevision });
      if (importedNotes != null) {
        if (!window.Shared.notes.importForOwner(tab.id, importedNotes)) return declined('notes-owner-unavailable');
        revision = Number(tab.userRevision) || 0;
      }
      // Import initialization publishes the settled owner, rather than reading
      // an existing archive checkpoint. The provisional imported payload can
      // still contain an axis target consumed during the first rendered frame.
      // Complete the initial publication before copying the immutable baseline.
      // A user edit during either wait must never enter that baseline.
      const captureReceipt = { captured: false };
      session.persistActiveTabState(tab, {
        reason: 'prism-import-saveback-baseline',
        origin: 'lifecycle',
        snapshotIntent: {
          captureLivePayload: true,
          allowSkipLivePayloadCapture: false,
          snapshotCapture: false
        },
        captureRenderCache: false,
        captureReceipt
      });
      assertImportOwner(ownerToken);
      if (!captureReceipt.captured) return declined('owner-capture-declined');
      if (!activeOwner() || !sameActivation()) return declined('activation-changed-during-capture');
      if ((Number(tab.userRevision) || 0) !== revision) return declined('revision-changed-during-capture', { revision, currentRevision: tab.userRevision });
      return {
        payload: clonePlain(tab.payload),
        layoutState: clonePlain(tab.layoutState || null),
        title: tab.title,
        type: tab.type,
        uiState: clonePlain(tab.uiState || null),
        capturedFrom: 'settled-owner-session'
      };
    } catch (error) {
      console.warn('Prism save baseline could not capture the settled owner state.', {
        tabId: tab.id,
        type: tab.type,
        message: error?.message || String(error)
      });
      return null;
    }
  }

  // Import preparation and retained provenance use the same normalized source
  // identity. It contains no source asset or write authority until retention
  // and settled owner capture have both completed.
  function createImportedSourceIdentity(result, tab) {
    const source = result?.prismSourceBinding || {};
    const computation=tab.dataBindings?.[0]?.computed;
    let groupedSource=null;
    if(computation?.kind==='grouped-cell-reduction'){
      const owners=workspaceState.tabs.filter(owner=>owner.datasetId===tab.datasetId
        &&owner.dataBindings?.[0]?.groupedReductionOwnerKey===computation.sourceOwnerKey);
      if(owners.length!==1||owners[0]===tab||!computation.sourceProjection
        ||owners[0].prismBinding?.tableId!==source.tableId
        ||owners[0].prismBinding?.dataSheetId!==source.dataSheetId){
        throw new Error('Missing canonical native grouped reduction source owner.');
      }
      groupedSource=owners[0].prismBinding;
    }
    return {
      dataSheetId: String(source.dataSheetId || result?.prismTableId || ''),
      tableId: String(source.tableId || ''),
      graphId: String(source.graphId || result?.prismGraphAssociation?.graphSheetId || ''),
      datasetIds: Array.isArray(source.datasetIds) ? source.datasetIds.map(String) : [],
      viewDatasetIds: Array.isArray(source.viewDatasetIds) ? source.viewDatasetIds.map(String)
        : (Array.isArray(source.datasetIds) ? source.datasetIds.map(String) : []),
      sourceCellMap: source.sourceCellMap && typeof source.sourceCellMap === 'object'
        ? clonePlain(source.sourceCellMap) : (result?.prismMeta?.prismSourceMap
          ? clonePlain(result.prismMeta.prismSourceMap) : null),
      // The store normalizes imported projections (row plans, row IDs,
      // local rows). Capture the actual owned projection, not its input.
      sourceProjection: groupedSource ? clonePlain(computation.sourceProjection) : result.prismSourceTable?.projection
        ? clonePlain(tab.dataBindings?.[0]?.projection || result.prismSourceTable.projection) : null,
      ...(computation && (result.prismSourceTable||groupedSource)
        ? {sourceComputation:clonePlain(computation)} : {}),
      sourceHeader: groupedSource ? clonePlain(groupedSource.sourceHeader) : result.prismSourceTable?.data?.[0] ? result.prismSourceTable.data[0].slice() : null,
      sourceRowIds: groupedSource ? computation.sourceRowIds.slice() : Array.isArray(tab?.dataBindings?.[0]?.projection?.rowPlan?.sourceRowIds)
        ? tab.dataBindings[0].projection.rowPlan.sourceRowIds.slice() : null,
      ...(source.derivedTransform ? { derivedTransform: clonePlain(source.derivedTransform) } : {}),
      ...(source.derivedFrequency ? { derivedFrequency: clonePlain(source.derivedFrequency) } : {}),
      graphDatasetIds: Array.isArray(source.graphDatasetIds) ? source.graphDatasetIds.map(String) : [],
      graphPlotIds: Array.isArray(source.graphPlotIds) ? source.graphPlotIds.map(value => value == null ? null : String(value)) : [],
      nativePlotStyles: Array.isArray(source.nativePlotStyles)
        ? clonePlain(source.nativePlotStyles) : [],
      nativeAnalysisSummaries: Array.isArray(result.prismAnalyses)
        ? result.prismAnalyses.map(analysis => window.Shared?.prismAnalyses?.summarizeNativeAnalysis?.(analysis)).filter(Boolean)
        : [],
      tableType: String(source.tableType || ''),
      xDatasetId: String(source.xDatasetId || ''),
      rowTitlesDatasetId: String(source.rowTitlesDatasetId || ''),
      sourceFormat: String(source.sourceFormat || 'prism'),
      dataFormat: String(source.dataFormat || result?.prismMeta?.dataFormat || ''),
      component: String(result?.prismMeta?.component || tab?.type || ''),
      graphType: String(result?.prismMeta?.graphType || ''),
      prismProfile: {
        formatVersion: String(result?.prismDocumentProfile?.formatVersion || ''),
        prismVersion: String(result?.prismDocumentProfile?.prismVersion || ''),
        prismPlatform: String(result?.prismDocumentProfile?.prismPlatform || '')
      }
    };
  }

  async function makeBinding(sourceId, result, tab, baseline, sourceIdentity) {
    const source = result?.prismSourceBinding || {};
    const payload = baseline?.payload ?? null;
    const layoutState = baseline?.layoutState ?? null;
    const metadata = {
      title: baseline?.title ?? tab?.title,
      type: baseline?.type ?? tab?.type,
      uiState: baseline?.uiState ?? tab?.uiState
    };
    let savebackProof = null;
    const graphBytes = result?.prismGraphBinaryBytes;
    const parsedGraph = graphBytes ? window.Shared?.prismBinary?.parseOuter?.(graphBytes) : null;
    const prismAxisThickness = parsedGraph
      ? window.Shared?.prismBinary?.extractAxisThickness?.(parsedGraph)
      : null;
    const sourceTableOnly = source.sourceTableOnly === true && !source.graphId && !!result.prismSourceTable;
    if (!sourceTableOnly && source.retentionOnly !== true && baseline && window.Shared?.prismDocument?.createSavebackProof) {
      savebackProof = await window.Shared.prismDocument.createSavebackProof(
        payload,
        layoutState,
        metadata
      );
      if (graphBytes && parsedGraph) {
        if (prismAxisThickness) savebackProof.prismAxisThicknessPoints = prismAxisThickness.points;
        // Every Prism graph that has a parsed binary needs its own hash.
        // Without this, non-Box numeric edits could never be authorized.
        savebackProof.prismGraphBinaryHash = await window.Shared.prismDocument.sha256(graphBytes);
      }
    }
    const retentionOnly = source.retentionOnly === true || (tab?.payload?.config?.inputData !== undefined
      && !savebackProof?.prismGraphBinaryHash&&!sourceTableOnly);
    const retentionProof = retentionOnly && baseline ? {
      sourceHash:descriptorFor(sourceId).baselineHash,
      state:await window.Shared.prismDocument.createSavebackProof(payload,layoutState,metadata)
    } : null;
    // Even an unqualified table can have hidden physical columns. Verify
    // preservation of its complete source, not only the rendered view.
    const tableRetentionOnly = !retentionOnly && source.tableRetentionOnly === true;
    const retainedMatrix=result.prismSourceTable?.data || (sourceIdentity.sourceComputation?.kind==='grouped-cell-reduction'
      ? session.linkedDatasetStore.get(tab.datasetId)?.cells : null);
    const retainedSourceMatrixHash = (retentionOnly || tableRetentionOnly) && retainedMatrix
      ? await window.Shared.prismDocument.sourceMatrixHash(retainedMatrix) : null;
    if (retentionOnly) savebackProof = null;
    const originalGraphSettingsRef = retainOriginalGraphSettings(descriptorFor(sourceId), result);
    return {
      schemaVersion: SOURCE_SCHEMA_VERSION,
      sourceId,
      ...(retentionOnly ? { retentionOnly: true, ...(retentionProof ? {retentionProof} : {}) } : {}),
      ...(sourceTableOnly&&!retentionOnly ? {sourceTableOnly:true} : {}),
      ...(tableRetentionOnly ? {tableRetentionOnly:true} : {}),
      ...(retainedSourceMatrixHash ? {retainedSourceMatrixHash} : {}),
      ...(originalGraphSettingsRef ? { originalGraphSettingsRef } : {}),
      ...(result.prismProjectNotes?.find(section => section.kind === 'project') ? {
        infoNoteId: result.prismProjectNotes.find(section => section.kind === 'project').id,
        infoNoteBaselineHtml: String(payload?.config?.notes?.text || '')
      } : {}),
      ...sourceIdentity,
      savebackProof,
      projectionVersion: 1,
      baselinePayloadSignature: session?.serializePayloadSignature?.(payload) || null,
      baselinePayloadSignatureKind: 'graphitix-fast-session-v1'
    };
  }

  api.init = function init(options = {}) {
    workspaceState = options.workspaceState || window.Main?.session?.workspaceState || workspaceState;
    session = options.session || window.Main?.session || session;
    if (workspaceState && !Array.isArray(workspaceState.sourceDocuments)) {
      workspaceState.sourceDocuments = [];
    }
    storage();
    window.removeEventListener('graphitix:document-state-change', scheduleCollection);
    window.addEventListener('graphitix:document-state-change', scheduleCollection);
    scheduleCollection();
    return api;
  };

  api.captureImportOwner = function captureImportOwner(options = {}) {
    const ownerId = String(options.importOwnerTabId || '').trim();
    const tabs = Array.isArray(workspaceState?.tabs) ? workspaceState.tabs : [];
    const resolveTableOwner = window.Shared?.hot?.resolveTableOwnerSessionAndTab;
    const tab = ownerId
      ? tabs.find(item => item?.id === ownerId)
      : (typeof resolveTableOwner === 'function'
        ? resolveTableOwner({ hotInstance: options.hot })?.tab
        : (options.hot ? null : session?.getActiveTab?.()));
    if (!tab || !tabs.includes(tab) || tab.isWelcome || !tab.type) return null;
    return { workspaceState, sourceDocuments: currentDescriptors(), tab, binding: tab.prismBinding,
      documentGeneration: Number(workspaceState.documentGeneration) || 0 };
  };

  function isImportBatchCurrent(token) {
    return !!token && token.workspaceState === workspaceState && token.tabs === workspaceState?.tabs
      && token.sourceDocuments === workspaceState?.sourceDocuments
      && token.documentGeneration === (Number(workspaceState?.documentGeneration) || 0)
      && workspaceState.tabs.includes(token.firstOwner)
      && workspaceState.documentOperation?.active !== true
      && (!token.importOperation || (token.importOperation.active
        && workspaceState.prismImportOperation === token.importOperation));
  }

  api.assertImportBatchCurrent = function assertImportBatchCurrent(token) {
    if (!isImportBatchCurrent(token)) {
      throw Object.assign(new Error('Prism batch import was cancelled because its document changed.'), {
        code: 'PRISM_IMPORT_BATCH_CANCELLED'
      });
    }
  };

  api.describeImportLimitations = function describeImportLimitations(tables = [], views = []) {
    const details = [];
    for (const view of [...tables, ...views]) {
      const label = `${view.graphId ? 'Graph' : 'Table'} ${view.title || view.id || 'Untitled'}`;
      if (view.prismMeta?.supported === false) {
        details.push(`${label}: ${view.prismMeta.unsupportedReason || 'Unsupported Prism view.'}`);
      } else {
        for (const limitation of view.prismMeta?.importLimitations || []) {
          details.push(`${label}: ${limitation}`);
        }
      }
    }
    return [...new Set(details)];
  };

  // The Prism import promise owns every graph/table created by its batch.
  // User navigation must not observe these owners until all source bindings,
  // derived projections, and ready-for-snapshot publications have settled.
  api.beginImportOperation = function beginImportOperation(file) {
    if (!workspaceState || workspaceState.prismImportOperation?.active
      || workspaceState.documentOperation?.active) {
      throw new Error('Another document import is in progress.');
    }
    const operation = {
      active: true,
      token: createId(),
      documentGeneration: Number(workspaceState.documentGeneration) || 0,
      fileName: String(file?.name || ''),
      workspace: workspaceState,
      tabs: workspaceState.tabs,
      // Existing owners are outside this import transaction. Only tabs created
      // by this import may be removed on failure.
      baselineTabIds: new Set(workspaceState.tabs.map(tab => tab.id)),
      baselineActiveTabId: workspaceState.activeTabId,
      importedTabs: new Set(),
      planLimitations: null,
      retentionLimitations: new Set(),
      aborted: false
    };
    workspaceState.prismImportOperation = operation;
    const overlay = document.createElement('div');
    overlay.className = 'prism-import-operation-overlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.textContent = 'Importing Prism tables and graphs…';
    Object.assign(overlay.style, {
      position: 'fixed', inset: '0', zIndex: '2147483646',
      display: 'flex', justifyContent: 'center', alignItems: 'center',
      background: 'rgba(0, 0, 0, 0.35)', color: '#fff',
      font: '600 16px Arial, sans-serif', pointerEvents: 'auto'
    });
    document.body.appendChild(overlay);
    operation.overlay = overlay;
    operation.preventKeyboardMutation = event => {
      if (!operation.active || event.key === 'Tab') return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener('keydown', operation.preventKeyboardMutation, true);
    Main.tabs?.renderTabs?.();
    return operation;
  };

  // Roll back only newly-created Prism owners. Never close or overwrite an
  // owner that preceded this import (notably for direct component imports).
  // This uses the same tab-disposal contract as ordinary close, so owner-local
  // workers, linked datasets, render caches and listeners are released there.
  api.abortImportOperation = function abortImportOperation(operation) {
    if (!operation?.active || operation.aborted) return;
    operation.aborted = true;
    if (operation.workspace !== workspaceState || workspaceState.prismImportOperation !== operation
      || operation.tabs !== workspaceState.tabs
      || operation.documentGeneration !== (Number(workspaceState.documentGeneration) || 0)) return;
    const imported = workspaceState.tabs.filter(tab => !operation.baselineTabIds.has(tab.id));
    for (const tab of imported.reverse()) {
      Main.tabs?.closeTab?.(tab.id, {
        reason: 'prism-import-rollback', force: true, skipPrompt: true,
        skipPersist: true, skipDirty: true, allowDuringPrismImport: true
      });
      if (workspaceState.tabs.includes(tab)) {
        throw new Error(`Failed to roll back imported Prism owner ${tab.id}.`);
      }
    }
    const restore = operation.baselineActiveTabId;
    if (restore && workspaceState.tabs.some(tab => tab.id === restore)
      && workspaceState.activeTabId !== restore) {
      Main.tabs.activateTab(restore, {
        reason: 'prism-import-rollback', skipPersist: true, allowDuringPrismImport: true
      });
    }
    session?.pruneLinkedDatasets?.();
    api.scheduleAssetCollection();
  };

  api.endImportOperation = function endImportOperation(operation) {
    if (!operation?.active) return;
    operation.active = false;
    document.removeEventListener('keydown', operation.preventKeyboardMutation, true);
    operation.overlay?.remove();
    if (operation.workspace?.prismImportOperation === operation) {
      operation.workspace.prismImportOperation = null;
      if (!operation.aborted && operation.workspace === workspaceState
        && operation.tabs === workspaceState.tabs
        && operation.documentGeneration === (Number(workspaceState.documentGeneration) || 0)) {
        const owners = [...operation.importedTabs].filter(tab => workspaceState.tabs.includes(tab));
        if (owners.length) {
          window.Shared?.prismFidelityDetails?.publishImportNotice(owners, [
            ...(operation.planLimitations || []), ...operation.retentionLimitations
          ]);
        }
      }
    }
    Main.tabs?.renderTabs?.();
    Main.documentState?.syncTitle?.({ reason: 'prism-import-complete' });
  };

  // Native Prism graph inventory, not the first selected view or its source
  // table, determines the visual graph-tab order. Reorder only owners created
  // by this import: existing workspaces and every owner session remain intact.
  function orderImportedGraphOwners(views, firstResult, ownerByView) {
    const nativeRank = new Map((firstResult?.prismNativeGraphInventory || []).map((graph, index) => [
      String(graph.graphId || ''), index
    ]));
    const viewKey = view => `${String(view?.tableId || view?.id || '')}\u0000${String(view?.graphId || '')}`;
    const ordered = views.map((view, index) => ({
      view, index, owner: ownerByView.get(viewKey(view)),
      rank: nativeRank.has(String(view?.graphId || ''))
        ? nativeRank.get(String(view.graphId))
        : (Number.isInteger(view?.prismGraphOrdinal) ? view.prismGraphOrdinal : index)
    })).filter(item => item.owner);
    ordered.sort((left, right) => left.rank - right.rank || left.index - right.index);
    const blocks = new Map();
    for(const { owner } of ordered){
      const key = owner.linkGroupId || owner;
      if(!blocks.has(key)) blocks.set(key, []);
      blocks.get(key).push(owner);
    }
    const owners = [...blocks.values()].flat();
    const ownerIds = new Set(owners.map(owner => owner.id));
    if(ownerIds.size !== owners.length) {
      throw new Error('Prism import contains duplicate graph owners.');
    }
    const positions = [];
    workspaceState.tabs.forEach((tab, index) => {
      if(ownerIds.has(tab.id)) positions.push(index);
    });
    if(positions.length !== owners.length) {
      throw new Error('Prism graph owner disappeared before ordering.');
    }
    const changed = positions.some((position, index) => workspaceState.tabs[position] !== owners[index]);
    if(changed){
      positions.forEach((position, index) => { workspaceState.tabs[position] = owners[index]; });
      window.Main?.tabs?.renderTabs?.();
    }
  }

  api.runImportBatch = async function runImportBatch(file, firstResult, callbacks) {
    const firstOwner = workspaceState?.tabs?.find(tab => tab?.id === firstResult?.prismImportOwnerTabId);
    const token = { workspaceState, tabs: workspaceState?.tabs, sourceDocuments: workspaceState?.sourceDocuments,
      documentGeneration: Number(workspaceState?.documentGeneration) || 0, firstOwner,
      importOperation: workspaceState?.prismImportOperation };
    const check = () => api.assertImportBatchCurrent(token);
    try {
      check();
      const workspacePlan = firstResult?.prismWorkspaceImport;
      const tables = workspacePlan?.tables || (Array.isArray(firstResult?.prismTables) ? firstResult.prismTables : []);
      const views = workspacePlan?.views || (Array.isArray(firstResult?.prismImportViews) && firstResult.prismImportViews.length
        ? firstResult.prismImportViews
        : tables.map(table => ({
            id: table?.id || '', tableId: table?.id || '', graphId: '',
            title: table?.title || '', prismMeta: table?.prismMeta || null
          })));
      const selectedView = views.find(view => String(view?.tableId || '') === String(firstResult.prismTableId || '')
        && String(view?.graphId || '') === String(firstResult.prismGraphId || ''));
      const ownerByView = new Map();
      const viewKey = view => `${String(view?.tableId || view?.id || '')}\u0000${String(view?.graphId || '')}`;
      if(selectedView) ownerByView.set(viewKey(selectedView), firstOwner);
      const component = callbacks.resolveComponent(firstResult?.prismMeta || selectedView?.prismMeta);
      if (!component) throw new Error('The selected Prism table is not supported.');
      await callbacks.awaitReady(component, firstOwner.id);
      check();
      const publicationOrder=[...views.filter(view=>!view.groupedReductionPlan),...views.filter(view=>view.groupedReductionPlan)];
      for (const view of publicationOrder) {
        const type = callbacks.resolveComponent(view?.prismMeta);
        const isSelected = String(view?.tableId || view?.id || '') === String(firstResult.prismTableId || '')
          && String(view?.graphId || '') === String(firstResult.prismGraphId || '');
        if (isSelected || !type) continue;
        check();
        const sourceView=view.groupedReductionPlan ? views.find(candidate=>candidate.id===view.groupedReductionPlan.sourceViewId) : null;
        const sourceOwner=sourceView ? ownerByView.get(viewKey(sourceView)) : null;
        if(view.groupedReductionPlan && !sourceOwner) throw new Error('The grouped Heatmap source was not published.');
        const result = await callbacks.importTable(file, type, view, token, sourceOwner);
        check();
        const ownerId = String(result?.prismImportOwnerTabId || '');
        if (!result || result.prismImportAccepted === false || !workspaceState.tabs.some(tab => tab.id === ownerId)) {
          throw new Error(`Could not import Prism graph ${view?.title || view?.id || view?.tableId || ''}.`);
        }
        await callbacks.awaitReady(type, ownerId);
        check();
        ownerByView.set(viewKey(view), workspaceState.tabs.find(tab => tab.id === ownerId));
      }
      check();
      if(ownerByView.size > 1) orderImportedGraphOwners(views, firstResult, ownerByView);
      if (token.importOperation) {
        const operation = token.importOperation;
        operation.importedTabs.add(firstOwner);
        for (const owner of ownerByView.values()) operation.importedTabs.add(owner);
        // Only the final workspace admission plan can describe skipped views:
        // a raw-reader rejection may have been admitted as a typed summary.
        operation.planLimitations = api.describeImportLimitations(tables, views);
      }
      return { status: 'completed' };
    } catch (error) {
      if (error?.code === 'PRISM_IMPORT_BATCH_CANCELLED' || !isImportBatchCurrent(token)) {
        return { status: 'cancelled' };
      }
      throw error;
    }
  };

  // Both native raw owners and fixed entered-summary projections bind the
  // same canonical source identity. This does not grant native write access.
  api.bindImportedSourceView = function bindImportedSourceView(file, tab, tableId, sourceTable) {
    if(!file || !tableId || !sourceTable || !workspaceState.tabs.includes(tab)) throw new Error('Missing native source owner or identity.');
    if (!importDocumentIds.has(file)) importDocumentIds.set(file, createId());
    return session.bindImportedSourceView(tab, {
      sourceKey: `${importDocumentIds.get(file)}:${tableId}`,
      data: sourceTable.data, projection: sourceTable.projection, computed:sourceTable.computed
    });
  };

  api.bindImportedTab = async function bindImportedTab(file, result, context = {}) {
    if (!file || !result || !/\.(prism|pzfx)$/i.test(String(file.name || ''))
      || context.options?.inspectPrismOnly === true) return { status: 'skipped' };
    const ownerToken = context.ownerToken;
    if (result.prismImportAccepted !== true || !isImportOwnerCurrent(ownerToken)
      || (result.prismImportOwnerTabId && result.prismImportOwnerTabId !== ownerToken.tab.id)) {
      return { status: 'cancelled', reason: 'import-owner-changed' };
    }
    const tab = ownerToken.tab;
    if (result.prismMeta?.component && tab.type !== result.prismMeta.component) {
      return { status: 'skipped', reason: 'owner-component-mismatch' };
    }
    const operation = workspaceState.prismImportOperation;
    if (operation?.active && !operation.aborted) {
      operation.importedTabs.add(tab);
      operation.planLimitations ??= api.describeImportLimitations(
        result.prismWorkspaceImport?.tables || result.prismTables || [],
        result.prismWorkspaceImport?.views || result.prismImportViews || []);
      for (const limitation of window.Shared.projectNotes?.formattingLimitations?.(result.prismProjectNotes) || []) {
        operation.retentionLimitations.add(limitation);
      }
      for (const limitation of window.Shared.prismSemanticProjection?.graphPresentationLimitations(
        result.prismSourceBinding?.nativePlotStyles, tab.type, result.prismMeta?.graphType || result.prismSourceBinding?.graphType) || []) {
        operation.retentionLimitations.add(`${tab.title || tab.id}: ${limitation}`);
      }
    }
    tab.prismImportName = String(file.name || '');
    if(workspaceState.activeTabId === tab.id) Main.documentState?.syncTitle?.({ reason:'prism-import-provenance' });
    // Accepted replacement data no longer belongs to the previous source.
    // Publish that provenance change before awaiting retention of the new file.
    if (tab.prismBinding) {
      tab.prismBinding = null;
      ownerToken.binding = null;
      journalSourceBinding(tab);
    }
    const endAssetOperation = beginAssetOperation();
    let derivedProjectionComplete = false;
    let preparingSource = null;
    try {
      // Register the single canonical source before projecting a dependent
      // primary. Two Prism graphs of one table share source identity, but the
      // derived graph owns neither a Raw AG Grid tab nor an editable source.
      if (result.prismSourceTable) {
        const sourceKey = `${importDocumentIds.get(file)}:${result.prismTableId}`;
        const binding = tab.dataBindings?.[0];
        // Typed owners must bind before mounting so their grid is the source
        // projection from its first activation. Reuse that admitted binding.
        const alreadyBound = window.Shared.linkedDatasets.isSummaryProjection(binding?.projection)
          && window.Shared.linkedDatasets.isSummaryProjection(result.prismSourceTable.projection);
        const source = alreadyBound ? session.linkedDatasetStore.get(tab.datasetId)
          : api.bindImportedSourceView(file, tab, result.prismTableId, result.prismSourceTable);
        if (alreadyBound && (!source || binding.sourceKey !== sourceKey)) {
          throw new Error('The admitted native summary source identity changed.');
        }
        if (result.prismDerivedGraphPlan) {
          const plan = result.prismDerivedGraphPlan;
          if (plan.graphId !== result.prismGraphId || plan.sourceSheetId !== result.prismTableId
            || !plan.computation || plan.computation.analysisId !== plan.transformAnalysisId) {
            throw new Error('The native computed graph is not bound to its source table.');
          }
          const component = window.Components?.[tab.type];
          const ready = await component?.awaitReadyForSnapshot?.({
            tabId: tab.id, reason: 'prism-computed-primary-ready', timeoutMs: 30_000
          });
          assertImportOwner(ownerToken);
          if (ready?.ok !== true || session.getActiveTab() !== tab) throw new Error('Prism computed owner is not ready.');
          session.publishLinkedComputedPrimary(tab, plan.computation);
          // Fit controls are graph-specific; the primary computation and
          // owner publication above are identical for every component.
          if (plan.fitRecipe) {
            const applied = component?.applyImportedTransformFit?.({
              tabId: tab.id, analysisId: plan.transformAnalysisId,
              transform: plan.transform, fitRecipe: plan.fitRecipe
            });
            if (applied?.ok !== true) throw new Error('Cannot apply native fit: ' + (applied?.reason || 'unknown'));
          }
          component.draw?.({ tabId: tab.id, reason: 'prism-computed-primary-import', force: true, renderImpact: 'structural' });
        }
        window.Shared?.undoManager?.clearTab?.(tab.id, { reason: 'prism-source-baseline' });
        Main.tabs?.renderTabs?.();
        journalSourceBinding(tab);
      } else if(result.prismDerivedGraphPlan){
        throw new Error('The Prism computed graph has no canonical source.');
      }
      if(result.prismHistogramPlan){
        const plan = result.prismHistogramPlan;
        if(!result.prismSourceTable || tab.type !== 'hist'
          || plan.graphId !== result.prismGraphId
          || plan.sourceSheetId !== result.prismTableId){
          throw new Error('The native frequency graph is not bound to its original source.');
        }
        const applied = window.Components?.hist?.applyImportedPrismFrequencyGraph?.({
          tabId: tab.id, plan, graphId: result.prismGraphId,
          style: result.prismStyle || null,
          title: result.prismNativeGraphInventory?.find(graph =>
            graph.graphId === result.prismGraphId)?.title || 'Histogram'
        });
        if(applied?.ok !== true){
          throw new Error(`Cannot apply native frequency analysis: ${applied?.reason || 'unknown'}`);
        }
      }
      // A failed derived projection is not a successful data import. Native
      // source-byte retention may independently degrade to Graphitix-only, but
      // source→computed semantics must not silently degrade or use saved results.
      derivedProjectionComplete = true;
      const retainable = ['prism', 'pzfx'].includes(result.prismMeta?.sourceFormat) && !!result.prismSourceBinding;
      const sourceIdentity = retainable ? createImportedSourceIdentity(result, tab) : null;
      const prepare = context.options?.preparePrismSource;
      const revision = Number(tab.userRevision) || 0;
      const controls = window.Main?.domControls;
      const activation = controls?.getActivationSequence?.();
      const activeOwner = () => String(workspaceState?.activeTabId || session?.getActiveTab?.()?.id || '') === String(tab.id);
      let preparation;
      if (sourceIdentity && typeof prepare === 'function' && activeOwner()) {
        // The ordinary calculation may need the decoded source UUIDs before
        // the immutable saveback baseline exists. Scope that identity to this
        // import, never to the mounted component or a provisional saved tab.
        preparingSource = { ownerToken, identity: sourceIdentity };
        preparingSourceIdentities.set(tab, preparingSource);
        preparation=await prepare({ tabId: tab.id, result });
        assertImportOwner(ownerToken);
        // A missing calculated report is not loss of the original project.
        // Retain the immutable source without a proof of complete import.
        if(preparation?.status==='unavailable'){
          console.warn('Prism owner report preparation unavailable.',{tabId:tab.id,reason:preparation.reason});
          operation?.retentionLimitations.add((tab.title||tab.id)+': Imported analysis report could not be calculated ('+preparation.reason+').');
        }
      }
      const info = result.prismProjectNotes?.find(section => section.kind === 'project');
      const currentPreparation = preparation?.status!=='unavailable'&&(Number(tab.userRevision) || 0) === revision
        && (activation === undefined || controls?.isActivationCurrent?.(activation) === true);
      const baseline = currentPreparation
        ? await captureImportedTabBaseline(ownerToken, info ? window.Shared.projectNotes.toHtml(info.notes) : null)
        : null;
      assertImportOwner(ownerToken);
      if (!retainable) {
        return { status: 'bound', tabId: tab.id };
      }
      const descriptor = await registerSource(file, result, {
        ...(context.sourceContext || {}),
        sourceBytes: context.sourceBytes || null
      }, ownerToken);
      assertImportOwner(ownerToken);
      const binding = await makeBinding(descriptor.sourceId, result, tab, baseline, sourceIdentity);
      assertImportOwner(ownerToken);
      // Retain original source identity independently of graph presentation
      // proof capture. Retention-only bindings do not gain write admission.
      if(binding.sourceProjection
        &&window.Shared.prismSourceModel.supportsEditableSourceFormat(binding.tableType,binding.dataFormat)
        &&result.prismSourceTable
        &&window.Shared.prismDocument.nativeSourceRole(binding,tab.dataBindings?.[0]) !== 'computed-primary'){
        const source=session.linkedDatasetStore.get(tab.datasetId);
        if(!source) throw new Error('Missing canonical native source for saveback proof.');
        const proof=await window.Shared.prismDocument.createSourceTableProof(descriptor,binding,result.prismSourceTable.data);
        assertImportOwner(ownerToken);
        if(await window.Shared.prismDocument.sourceMatrixHash(source.cells)!==proof.matrixHash){
          throw new Error('The imported native source changed before its baseline was captured.');
        }
        assertImportOwner(ownerToken);
        window.Shared.prismDocument.registerSourceTableProof(descriptor,proof);
      }
      if (context.options?.prismImportTrace === true
        || window.Shared?.tableImport?.isPrismImportTraceEnabled?.() === true) {
        const proof = binding.savebackProof || null;
        const width = Number(baseline?.payload?.config?.axis?.strokeWidth);
        console.info('[Graphitix Prism import trace]', {
          event: 'saveback-baseline',
          file: String(file.name || ''),
          tabId: tab.id,
          component: tab.type,
          capturedFrom: baseline?.capturedFrom || 'unavailable',
          boxAxisStrokeWidth: Number.isFinite(width) && width > 0 ? width : null,
          prismAxisThicknessPoints: proof?.prismAxisThicknessPoints ?? null,
          proofSchemaVersion: proof?.schemaVersion ?? null,
          axisThicknessSupported: proof?.axisThicknessSupported === true,
          graphBinaryAvailable: Number(result?.prismGraphBinaryBytes?.byteLength) > 0
        });
      }
      const duplicateView = workspaceState.tabs.some(other => other !== tab
        && other.prismBinding?.sourceId === binding.sourceId
        && other.prismBinding?.dataSheetId === binding.dataSheetId
        && other.prismBinding?.graphId === binding.graphId);
      if (duplicateView) {
        tab.prismBinding = null;
        ownerToken.binding = null;
        return { status: 'detached', reason: 'source-view-already-linked', tabId: tab.id };
      }
      tab.prismBinding = binding;
      ownerToken.binding = binding;
      if (workspaceState.activeTabId === tab.id) Main.documentState?.syncTitle?.({ reason: 'prism-source-bound' });
      Main.projectDetails?.refresh();
      const table = descriptor.objectIndex.tables.find(item => item.sheetId === binding.dataSheetId);
      if (!table && binding.dataSheetId) {
        descriptor.objectIndex.tables.push({
          sheetId: binding.dataSheetId,
          title: String(result.prismTableTitle || ''),
          component: tab.type,
          supported: true,
          tableType: String(result.prismMeta?.tableType || ''),
          dataFormat: String(result.prismMeta?.dataFormat || '')
        });
      }
      if (context.sourceContext?.fileHandle) rememberSourceTarget(descriptor.sourceId, context.sourceContext.fileHandle);
      journalSourceBinding(tab);
      return { status: 'bound', sourceId: descriptor.sourceId, tabId: tab.id };
    } catch (error) {
      if (error?.code === 'PRISM_IMPORT_OWNER_CHANGED') {
        return { status: 'cancelled', reason: 'import-owner-changed' };
      }
      if (!derivedProjectionComplete
        && (result.prismDerivedGraphPlan || result.prismHistogramPlan)) {
        throw error;
      }
      if (operation?.active && !operation.aborted && isImportOwnerCurrent(ownerToken)) {
        operation.retentionLimitations.add(`${tab.title || tab.id}: The original Prism project could not be retained. Save as .graph to preserve editable data.`);
      }
      console.warn('Prism source retention unavailable; imported tab remains Graphitix-only.', {
        name: error?.name || '',
        code: error?.code || '',
        message: error?.message || String(error)
      });
      return { status: 'unavailable', reason: error?.code || 'source-retention-failed' };
    } finally {
      if (preparingSourceIdentities.get(tab) === preparingSource) preparingSourceIdentities.delete(tab);
      endAssetOperation();
    }
  };

  api.getSaveAvailability = function getSaveAvailability(tabId) {
    const tab = (workspaceState?.tabs || []).find(item => item?.id === String(tabId || ''));
    const binding = tab?.prismBinding || null;
    const descriptor = binding ? descriptorFor(String(binding.sourceId || '')) : null;
    if (!binding || !descriptor) return { available: false, reason: 'not-prism-linked' };
    const codec = window.Shared?.prismCodec?.capabilities;
    const profileCapability = codec?.profile;
    const profile = binding.prismProfile || {};
    // Version alone is not a write capability: preflight verifies each
    // graph's actual PCFF records before any external file is modified.
    const profileSupported = binding.sourceFormat === 'pzfx'
      ? typeof window.Shared?.pzfxTransport?.open === 'function'
      : window.Shared?.prismCapabilities?.isSupportedProfile(profile) === true;
    const sourceOnlyFrequency = window.Shared?.prismDocument?.isFrequencySourceCopyCandidate(binding,tab.dataBindings?.[0]) === true
      && !!window.Shared.prismDocument.getSourceTableProof(descriptor,binding);
    if (profileCapability?.writeEnabled !== true || !profileSupported
      || !(profileCapability.components.includes(binding.component)
        || (binding.sourceFormat === 'prism' && profile.formatVersion === '1-2-0'
          && profileCapability.analysisComponents.includes(binding.component))
        || sourceOnlyFrequency)) {
      return {
        available: false,
        sourceId: descriptor.sourceId,
        sourceName: descriptor.originalName || 'Prism project',
        reason: 'The linked Prism format and version do not have a compatible binary writer.'
      };
    }
    const proof = binding.savebackProof;
    // Schema <=5 can authorize a legacy binary patch, but cannot prove what
    // Graphitix-local owner state was present at its original baseline. The
    // postwrite coordinator cannot safely promote that proof. Fail before
    // target selection rather than writing a file that cannot be reconciled.
    if (proof?.schemaVersion < 6) {
      return {
        available: false,
        sourceId: descriptor.sourceId,
        sourceName: descriptor.originalName || 'Prism project',
        reason: 'This workspace uses an older Prism import record. Reimport the original Prism project to enable copy export.'
      };
    }
    const currentProof = binding.sourceTableOnly === true
      ? !!window.Shared.prismDocument.getSourceTableProof(descriptor, binding)
      : [6, 7].includes(proof?.schemaVersion) && !!proof.invariantHash
        && proof.axisThicknessSupported !== undefined
        && /^[a-f0-9]{64}$/i.test(String(proof.prismGraphBinaryHash || ''));
    if (!currentProof) {
      return {
        available: false,
        sourceId: descriptor.sourceId,
        sourceName: descriptor.originalName || 'Prism project',
        reason: binding.sourceTableOnly
          ? 'This tab has no complete native source-table baseline. Reimport the Prism project.'
          : 'This tab has no complete graph-binary save baseline. Reimport the Prism project.'
      };
    }
    return {
      available: true,
      sourceId: descriptor.sourceId,
      sourceName: descriptor.originalName || 'Prism project',
      reason: 'Export a validated Prism copy from the retained source. The original file is never updated. Save a .graph file to preserve the complete workspace.'
    };
  };

  function assertSaveOwner(workspace, sourceId, descriptor, generation, owners, checkpoint) {
    if (workspaceState !== workspace || !workspace || workspace.documentOperation?.active === true
      || descriptorFor(sourceId) !== descriptor || Number(descriptor.sourceGeneration) !== Number(generation)) {
      throw Object.assign(new Error('The Prism save was cancelled because its source or workspace changed.'), { code: 'PRISM_SAVE_OWNER_CHANGED' });
    }
    for (const owner of owners) {
      if (!workspace.tabs.includes(owner.tab) || owner.tab.prismBinding !== owner.binding
        || owner.tab.prismBinding?.sourceId !== sourceId) {
        throw Object.assign(new Error('The Prism save was cancelled because a linked tab changed.'), { code: 'PRISM_SAVE_OWNER_CHANGED' });
      }
    }
    const currentOwners = workspace.tabs.filter(tab => tab?.prismBinding?.sourceId === sourceId);
    if (currentOwners.length !== owners.length || currentOwners.some((tab, index) => tab !== owners[index].tab)) {
      throw Object.assign(new Error('The linked Prism graph set changed during Save.'), { code: 'PRISM_SAVE_OWNER_CHANGED' });
    }
    const coverage = new Map((checkpoint?.coverage || []).map(item => [item.tab?.id, item]));
    for (const owner of owners) {
      const captured = coverage.get(owner.tab.id);
      if (!captured || Number(owner.tab.userRevision || 0) !== Number(captured.userRevision || 0)) {
        throw Object.assign(new Error('A linked Prism tab changed while Save was preparing. Save again after the edit settles.'), { code: 'PRISM_SAVE_REVISION_CHANGED' });
      }
    }
  }

  async function preparePrismSave(context, owners) {
    const { ownerWorkspace, ownerSession, descriptor, sourceId, generation, initiatingTabId } = owners;
    const source = await readAsset(String(descriptor.baselineAssetId || sourceId));
    if (!source) throw new Error('The retained Prism baseline is unavailable.');
    const sourceBytes = new Uint8Array(await source.arrayBuffer());
    const sourceHash = await window.Shared.prismDocument.sha256(sourceBytes);
    if (sourceBytes.byteLength !== Number(descriptor.baselineByteLength)
      || sourceHash !== String(descriptor.baselineHash || '').toLowerCase()) {
      throw new Error('The retained Prism baseline failed its integrity check.');
    }
    const actionApi = window.Main?.sessionActions;
    if (!actionApi || typeof actionApi.createDocumentCheckpoint !== 'function') {
      throw new Error('Prism save checkpoint support is unavailable.');
    }
    const linkedOwners = ownerWorkspace.tabs
      .filter(tab => String(tab?.prismBinding?.sourceId || '') === sourceId)
      .map(tab => ({ tab, binding: tab.prismBinding }));
    if (!linkedOwners.length) throw new Error('No current Graphitix tabs are linked to this Prism project.');
    const checkpoint = await actionApi.createDocumentCheckpoint(context, {
      sourceId,
      reason: 'prism-copy-export',
      snapshotKind: 'document-snapshot',
      policyMode: 'manual-save',
      captureRenderCacheBeforeSnapshot: false,
      includeRenderCacheInSnapshot: false
    });
    if (!checkpoint) throw new Error('The linked Prism tabs could not be captured for saving.');
    assertSaveOwner(ownerWorkspace, sourceId, descriptor, generation, linkedOwners, checkpoint);
    const linkedSnapshots = checkpoint.snapshot.tabs
      .filter(tab => String(tab?.prismBinding?.sourceId || '') === sourceId)
      .map(tab => ({ tab, binding: tab.prismBinding }));
    if (linkedSnapshots.length !== linkedOwners.length) {
      throw Object.assign(new Error('The Prism save snapshot did not contain every linked graph.'), {
        code: 'PRISM_SAVE_SOURCE_SCOPE_INCOMPLETE'
      });
    }
    const preflight = await window.Shared.prismWriter.preflight({
      sourceBytes,
      descriptor: checkpoint.sourceArchive.documents.find(item => item.sourceId === sourceId) || descriptor,
      bindings: linkedSnapshots
    });
    assertSaveOwner(ownerWorkspace, sourceId, descriptor, generation, linkedOwners, checkpoint);
    return {
      ownerWorkspace, ownerSession, descriptor, sourceId, generation, initiatingTabId,
      sourceBytes, sourceHash, owners: linkedOwners, checkpoint, preflight
    };
  }

  api.preflightSaveToPrism = async function preflightSaveToPrism(context = {}, options = {}) {
    const ownerWorkspace = workspaceState;
    const ownerSession = session;
    const sourceId = String(options.sourceId || '');
    const descriptor = descriptorFor(sourceId);
    const generation = Number(options.sourceGeneration);
    const initiatingTabId = String(options.initiatingTabId || '');
    if (!sourceId || !descriptor || !Number.isSafeInteger(generation)
      || Number(descriptor.sourceGeneration) !== generation) {
      return { status: 'blocked', result: { status: 'blocked', reason: 'source-owner-changed' } };
    }
    const availability = api.getSaveAvailability(initiatingTabId);
    if (!availability.available) {
      return { status: 'blocked', result: { status: 'blocked', reason: availability.reason } };
    }
    // Keep historical pending-write metadata and retained source intact.
    // Copy export cannot establish a verified replacement baseline.
    if (descriptor.pendingSave) return { status: 'blocked', result: {
      status: 'blocked', reason: 'A previous original-file update was interrupted. Save the workspace as .graph and reimport the current Prism file before exporting a copy.'
    } };
    const endAssetOperation = beginAssetOperation();
    try {
      const prepared = await preparePrismSave(context, {
        ownerWorkspace, ownerSession, descriptor, sourceId, generation, initiatingTabId
      });
      if (!prepared.preflight.available) {
        return {
          status: 'blocked',
          result: {
            status: 'blocked',
            savePolicy: prepared.preflight.savePolicy || 'blocked-unsupported',
            reason: prepared.preflight.reason,
            changes: prepared.preflight.changes || []
          }
        };
      }
      return { status: 'ready', prepared, result: null };
    } catch (error) {
      return { status: 'blocked', result: { status: 'blocked', reason: error?.message || String(error) } };
    } finally {
      endAssetOperation();
    }
  };

  api.saveToPrism = async function saveToPrism(context = {}, options = {}) {
    const ownerWorkspace = workspaceState;
    const ownerSession = session;
    const sourceId = String(options.sourceId || '');
    const descriptor = descriptorFor(sourceId);
    const generation = Number(options.sourceGeneration);
    const initiatingTabId = String(options.initiatingTabId || '');
    const prepared = options.preparedSave || null;
    if (!sourceId || !descriptor || !Number.isSafeInteger(generation)
      || Number(descriptor.sourceGeneration) !== generation) {
      return { status: 'cancelled', reason: 'source-owner-changed' };
    }
    if (prepared && (prepared.ownerWorkspace !== ownerWorkspace
      || prepared.ownerSession !== ownerSession || prepared.descriptor !== descriptor
      || prepared.sourceId !== sourceId || prepared.generation !== generation
      || prepared.initiatingTabId !== initiatingTabId)) {
      return { status: 'cancelled', reason: 'prism-preflight-owner-changed' };
    }
    if (sourceSaveLocks.has(sourceId)) return { status: 'cancelled', reason: 'source-save-already-running' };
    const availability = api.getSaveAvailability(initiatingTabId);
    if (!availability.available) return { status: 'blocked', reason: availability.reason };
    if (descriptor.pendingSave) return { status: 'blocked',
      reason: 'A previous original-file update was interrupted. Save as .graph and reimport the current Prism file.' };
    sourceSaveLocks.add(sourceId);
    const endAssetOperation = beginAssetOperation();
    try {
      const save = prepared || await preparePrismSave(context, {
        ownerWorkspace, ownerSession, descriptor, sourceId, generation, initiatingTabId
      });
      const { preflight, owners, checkpoint } = save;
      if (!preflight.available) return {
        status: 'blocked', savePolicy: preflight.savePolicy || 'blocked-unsupported',
        reason: preflight.reason, changes: preflight.changes || []
      };
      // The writer's proof applies to retained source bytes, not a mutable
      // external pathname. Export a separate copy; never promote the original
      // baseline or clear workspace dirty coverage on a download.
      const unchanged = preflight.status === 'no-change';
      const bytes = unchanged ? save.sourceBytes : bytesOf(preflight.candidateBytes);
      const expectedHash = unchanged ? save.sourceHash : preflight.candidateHash;
      const hash = await window.Shared.prismDocument.sha256(bytes);
      if (!bytes.length || !expectedHash || hash !== expectedHash) {
        throw new Error('The Prism copy failed its integrity check.');
      }
      assertSaveOwner(ownerWorkspace, sourceId, descriptor, generation, owners, checkpoint);
      const extension = descriptor.sourceFormat === 'pzfx' ? '.pzfx' : '.prism';
      const stem = String(descriptor.originalName || 'Prism project').replace(/\.(?:prism|pzfx)$/i, '');
      const fileName = stem + '-Graphitix-copy-' + createId() + extension;
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      if (window.Shared.fileIO?.downloadBlob?.(blob, fileName) !== true) {
        throw new Error('The Prism copy download could not be started.');
      }
      return { status: 'downloaded', format: 'prism-copy', fileName,
        savePolicy: preflight.savePolicy, candidateHash: hash, safeToClose: false,
        savedTabRevisions: [], changes: preflight.stateChanges || [] };
    } catch (error) {
      return { status: 'error', safeToClose: false,
        reason: error?.code || 'prism-copy-export-failed', message: error?.message || String(error), error };
    } finally {
      sourceSaveLocks.delete(sourceId);
      endAssetOperation();
      await api.collectRetiredAssets().catch(() => {});
    }
  };

  api.captureArchiveState = async function captureArchiveState(tabSnapshots, descriptors = currentDescriptors()) {
    const tabs = Array.isArray(tabSnapshots) ? tabSnapshots : [];
    const sourceIds = [...new Set(tabs.map(tab => String(tab?.prismBinding?.sourceId || '')).filter(Boolean))];
    if (!sourceIds.length) return { documents: [], assets: [] };
    const selectedDocuments = [];
    const selectedAssets = [];
    const sourceSnapshots = sourceIds.map(sourceId => {
      const descriptor = descriptorFor(sourceId, descriptors);
      if (!descriptor) {
        throw Object.assign(new Error(`Prism source metadata is missing for ${sourceId}.`), {
          code: 'PRISM_SOURCE_DESCRIPTOR_MISSING', sourceId
        });
      }
      return clonePlain(descriptor);
    });
    const endAssetOperation = beginAssetOperation();
    try {
      for (const descriptor of sourceSnapshots) {
        const sourceId = descriptor.sourceId;
        const asset = await readAsset(String(descriptor.baselineAssetId || sourceId));
        if (!asset || typeof asset.arrayBuffer !== 'function') {
          throw Object.assign(new Error(`The original Prism bytes are unavailable for ${descriptor.originalName || sourceId}.`), {
            code: 'PRISM_SOURCE_ASSET_MISSING', sourceId
          });
        }
        const bytes = await asset.arrayBuffer();
        const hash = await window.Shared?.prismDocument?.sha256?.(bytes);
        if (bytes.byteLength !== Number(descriptor.baselineByteLength)
          || !/^[a-f0-9]{64}$/i.test(String(descriptor.baselineHash || ''))
          || hash !== String(descriptor.baselineHash || '').toLowerCase()) {
          throw Object.assign(new Error(`The retained Prism source failed its integrity check for ${descriptor.originalName || sourceId}.`), {
            code: 'PRISM_SOURCE_ASSET_INVALID', sourceId
          });
        }
        selectedDocuments.push(descriptor);
        selectedAssets.push({ sourceId, bytes });
      }
      return { documents: selectedDocuments, assets: selectedAssets };
    } finally { endAssetOperation(); }
  };

  api.restoreArchiveState = async function restoreArchiveState(documents, assets) {
    const normalizedDocs = Array.isArray(documents) ? clonePlain(documents) : [];
    if (!normalizedDocs.length) return normalizedDocs;
    const normalizedAssets = Array.isArray(assets) ? assets : [];
    const assetById = new Map(normalizedAssets.map(asset => [String(asset?.sourceId || ''), asset?.bytes]).filter(([id, bytes]) => id && bytes));
    const seen = new Set();
    const staged = [];
    for (const descriptor of normalizedDocs) {
      window.Shared.prismDocument.validateDescriptor(descriptor);
      const sourceId = String(descriptor?.sourceId || '');
      if (!/^[A-Za-z0-9_-]{1,160}$/.test(sourceId) || seen.has(sourceId)) {
        throw Object.assign(new Error('The .graph archive has an invalid or duplicate Prism source ID.'), {
          code: 'PRISM_SOURCE_DESCRIPTOR_INVALID', sourceId
        });
      }
      seen.add(sourceId);
      const bytes = assetById.get(String(descriptor?.baselineAssetId || sourceId));
      if (!bytes) {
        throw Object.assign(new Error(`The .graph archive is missing the Prism source bytes for ${descriptor.originalName || sourceId}.`), {
          code: 'PRISM_SOURCE_ASSET_MISSING', sourceId
        });
      }
      const view = ArrayBuffer.isView(bytes)
        ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        : new Uint8Array(bytes);
      const hash = await window.Shared?.prismDocument?.sha256?.(view);
      if (view.byteLength !== Number(descriptor.baselineByteLength)
        || hash !== String(descriptor.baselineHash || '').toLowerCase()) {
        throw Object.assign(new Error(`The .graph archive contains invalid Prism source bytes for ${descriptor.originalName || sourceId}.`), {
          code: 'PRISM_SOURCE_ASSET_INVALID', sourceId
        });
      }
      window.Shared.projectNotes?.migrateUnchangedFieldIdentities(descriptor);
      const blob = new Blob([view], { type: 'application/octet-stream' });
      // A failed workspace restore must not replace an existing live source
      // asset or revoke that source's handle. Each hydration stages a new asset.
      const assetId = createId();
      descriptor.identity = 'relink-required';
      descriptor.baselineAssetId = assetId;
      descriptor.previousBaselineAssetId = null;
      if (descriptor.pendingSave) descriptor.pendingSave.candidateAssetId = null;
      staged.push({ descriptor, assetId, blob });
    }
    const endAssetOperation = beginAssetOperation();
    stagedRestores.set(normalizedDocs, endAssetOperation);
    for (const { descriptor, assetId, blob } of staged) {
      storage().cache(assetId, blob);
      try {
        await storeAsset(assetId, blob);
        descriptor.assetStatus = 'available';
      } catch (_error) {
        descriptor.assetStatus = 'runtime-only';
      }
    }
    return normalizedDocs;
  };

  api.releaseStagedSources = function releaseStagedSources(documents) {
    stagedRestores.get(documents)?.();
    stagedRestores.delete(documents);
  };

  api.commitRestoredSources = function commitRestoredSources(documents) {
    api.releaseStagedSources(documents);
    for (const descriptor of Array.isArray(documents) ? documents : []) {
      runtimeHandles.delete(String(descriptor.sourceId || ''));
    }
  };

  api.dispose = async function dispose() {
    window.removeEventListener('graphitix:document-state-change', scheduleCollection);
    if (collectionTimer != null) window.clearTimeout(collectionTimer);
    collectionTimer = null;
    await assetStore?.dispose();
    assetStore = null;
  };

  api.namespaceArchiveForAppend = function namespaceArchiveForAppend(archive) {
    const sourceArchive = archive && typeof archive === 'object' ? archive : {};
    const sourceDocuments = Array.isArray(sourceArchive.documents) ? clonePlain(sourceArchive.documents) : [];
    const sourceAssets = Array.isArray(sourceArchive.assets) ? sourceArchive.assets : [];
    const idMap = new Map(sourceDocuments.map(descriptor => [
      String(descriptor?.sourceId || ''), createId()
    ]).filter(([oldId]) => oldId));
    sourceDocuments.forEach(descriptor => {
      const oldId = String(descriptor.sourceId || '');
      const nextId = idMap.get(oldId);
      descriptor.sourceId = nextId;
      descriptor.baselineAssetId = nextId;
      descriptor.previousBaselineAssetId = null;
      if (descriptor.pendingSave) descriptor.pendingSave.candidateAssetId = null;
      descriptor.identity = 'relink-required';
      descriptor.assetStatus = 'available';
      descriptor.nativeProvenanceRevision = (Number(descriptor.nativeProvenanceRevision) || 0) + 1;
    });
    const assets = sourceAssets.map(asset => ({
      sourceId: idMap.get(String(asset?.sourceId || '')) || '',
      bytes: asset?.bytes
    })).filter(asset => asset.sourceId && asset.bytes);
    return { documents: sourceDocuments, assets, idMap };
  };

})(typeof window !== 'undefined' ? window : globalThis);
