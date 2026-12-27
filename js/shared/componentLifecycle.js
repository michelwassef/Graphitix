(function(global){
  "use strict";
  const Shared = global.Shared = global.Shared || {};
  const namespace = Shared.componentLifecycle = Shared.componentLifecycle || {};

  namespace.DRAW_OUTCOME = namespace.DRAW_OUTCOME || Object.freeze({
    COMPLETE: 'complete',
    CANCELLED: 'cancelled',
    SKIPPED: 'skipped'
  });

  const DEFAULT_SNAPSHOT_TIMEOUT_MS = 1800;
  const DEFAULT_SETTLE_FRAMES = 2;
  const GRAPH_EDIT_LISTENER_REGISTRY_KEY = typeof Symbol === 'function' && typeof Symbol.for === 'function'
    ? Symbol.for('graphitix.componentLifecycle.graphEditIntentListener')
    : '__graphitixComponentLifecycleGraphEditIntentListener';

  function isDebugEnabled(){
    try{
      return !!(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled());
    }catch(_err){
      return false;
    }
  }

  function debug(message, payload){
    if(isDebugEnabled()){
      console.debug(message, payload || {});
    }
  }

  const RENDER_IMPACT_ORDER = Object.freeze({
    paint: 1,
    layout: 2,
    analysis: 3,
    structural: 4
  });

  namespace.normalizeRenderImpact = function normalizeRenderImpact(value, fallback = 'analysis'){
    const normalized = String(value || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(RENDER_IMPACT_ORDER, normalized)
      ? normalized
      : fallback;
  };

  namespace.mergeRenderImpact = function mergeRenderImpact(previous, next, fallback = 'analysis'){
    if(previous == null && next != null){
      return namespace.normalizeRenderImpact(next, fallback);
    }
    if(next == null && previous != null){
      return namespace.normalizeRenderImpact(previous, fallback);
    }
    const previousImpact = namespace.normalizeRenderImpact(previous, fallback);
    const nextImpact = namespace.normalizeRenderImpact(next, fallback);
    return RENDER_IMPACT_ORDER[nextImpact] >= RENDER_IMPACT_ORDER[previousImpact]
      ? nextImpact
      : previousImpact;
  };

  // Results saved before a data/settings change are not evidence of a current
  // computation. Missing legacy signatures are intentionally not trusted.
  namespace.matchesComputedResultSignature = function matchesComputedResultSignature(saved, current){
    return typeof saved === 'string' && saved.length > 0 && saved === current;
  };

  // An accepted analysis context is independent of whether Calculate has run.
  // Restore its identity from the owner payload, never the mounted predecessor.
  namespace.readSavedStatisticsContext = function readSavedStatisticsContext(signature, version){
    const revision = Number(version);
    return typeof signature === 'string' && signature.length > 0
      && Number.isSafeInteger(revision) && revision > 0
      ? {signature, version:revision} : null;
  };

  // For analyses whose interpretation ignores unentered trailing cells,
  // identify the evaluated observations rather than the allocated editor.
  // Retain every interior position, including excluded cells. This is a
  // signature input only, never a source matrix or an editor mutation.
  namespace.canonicalBlankPaddedAnalysisMatrix = function canonicalBlankPaddedAnalysisMatrix(matrix){
    if(!Array.isArray(matrix)) return [];
    const present = value => value != null && value !== '';
    let rows = 0, columns = 0;
    matrix.forEach((row, r) => {
      if(!Array.isArray(row)) return;
      for(let c = row.length - 1; c >= 0; c--){
        if(present(row[c])){
          rows = r + 1;
          columns = Math.max(columns, c + 1);
          break;
        }
      }
    });
    return Array.from({length: rows}, (_, r) =>
      Array.from({length: columns}, (_, c) => present(matrix[r]?.[c]) ? matrix[r][c] : null));
  };

  namespace.isPresentationOnlyDraw = function isPresentationOnlyDraw(options = {}){
    const impact = namespace.normalizeRenderImpact(options?.renderImpact, 'analysis');
    return impact === 'paint' || impact === 'layout';
  };

  function warn(message, payload){
    console.warn(message, payload || {});
  }

  function nextFrame(){
    return new Promise(resolve => {
      if(typeof global.requestAnimationFrame === 'function'){
        global.requestAnimationFrame(() => resolve());
      }else if(typeof global.setTimeout === 'function'){
        global.setTimeout(resolve, 0);
      }else{
        resolve();
      }
    });
  }

  namespace.waitForAnimationFrames = async function waitForAnimationFrames(count = DEFAULT_SETTLE_FRAMES){
    const frames = Math.max(0, Math.floor(Number(count) || 0));
    for(let i = 0; i < frames; i += 1){
      await nextFrame();
    }
    return true;
  };

  function getComponentWorkRevision(tab){
    return global.Main?.session?.getComponentWorkRevision?.(tab) ?? (Number(tab?.userRevision) || 0);
  }

  // A deferred calculation belongs to the exact source revision, not to
  // a result model, a projected DOM, or the currently selected component.
  namespace.captureStatsRequestSource = function captureStatsRequestSource(owner, tab){
    if(!tab || String(tab.id) !== String(owner?.tabId || '')) return null;
    const manager = owner.managers?.dataViews;
    const viewId = manager?.getActiveViewId?.();
    const view = viewId && manager.getView?.(viewId);
    const matrix = owner.managers?.hot?.getData?.();
    if(!Array.isArray(matrix) || !viewId || !view
      || typeof Shared.hot?.computeSourceContentSignature !== 'function') return null;
    return {
      tab, revision: getComponentWorkRevision(tab),
      viewId, signature: Shared.hot.computeSourceContentSignature(matrix),
      exclusions: JSON.stringify(view.exclusions || null)
    };
  };

  namespace.matchesStatsRequestSource = function matchesStatsRequestSource(request, source){
    return !!request && !!source && request.tab === source.tab
      && request.revision === source.revision && request.viewId === source.viewId
      && request.signature === source.signature && request.exclusions === source.exclusions;
  };

  // Calculation intent is workspace-owner state, not numerical result state.
  // Persist the small policy with the existing archive UI state; timers and
  // readiness projections belong to the owning workspace session record only.
  // Components keep their existing calculation, signature and publication paths.
  const calculationAdapters = new Map();
  const calculationDebounceMs = 300;
  const calculationPolicy = namespace.statsCalculation = {};

  function calculationTab(componentKey, owner){
    const id = typeof owner === 'string' ? owner : owner?.tabId || owner?.id;
    if(!id || !calculationAdapters.has(componentKey)) return null;
    const tab = global.Main?.session?.workspaceState?.tabs?.find(entry => entry.id === id);
    if(tab?.type !== componentKey) return null;
    if(owner?.id && !owner?.tabId && owner !== tab) return null;
    return tab;
  }

  function activeCalculationTab(tab){
    return global.Main?.session?.getActiveTab?.() === tab
      && calculationTab(tab.type, tab) === tab;
  }

  // Legacy files did not persist calculation history. These are evidence of a
  // completed analysis, not permission to display the saved results as current.
  // The component still has to verify its own scientific result signature.
  function savedCalculationEvidence(tab, payload){
    const stats = payload?.config?.stats;
    switch(tab.type){
      case 'box': return !!(stats?.deferredModel && stats.deferredContextSignature)
        || (Number(stats?.lastRunVersion) > 0 && !!stats.contextSignature);
      case 'scatter': return Number(stats?.lastRunVersion) > 0 && !!stats.contextSignature;
      case 'line': return Number(stats?.lastRunVersion) > 0 && !!stats.signature;
      case 'pie': return !!stats?.lastRunSignature;
      case 'hist': return !!stats?.analysisModel && !!stats.analysisSignature && stats.analysisSignature !== 'stale';
      case 'roc': return !!payload?.stats?.analysisSignature
        && !!(payload.stats.compareResult || payload.stats.singleCurveInference);
      case 'survival': return !!payload?.stats;
      case 'venn': return !!payload?.analysis?.lastSignificance;
      default: return false;
    }
  }

  function readCalculationPolicy(tab, previousPayload = tab.payload){
    const saved = tab.uiState?.statisticsCalculation;
    if(saved?.component === tab.type){
      return { component: tab.type, autoRecalculate: saved.autoRecalculate !== false,
        hasCalculated: saved.hasCalculated === true,
        confirmationRequired: saved.confirmationRequired === true,
        pendingData: saved.pendingData === true && saved.autoRecalculate !== false
          && saved.hasCalculated === true && saved.confirmationRequired !== true };
    }
    return { component: tab.type, autoRecalculate: true,
      hasCalculated: savedCalculationEvidence(tab, previousPayload),
      confirmationRequired: false, pendingData: false };
  }

  function writeCalculationPolicy(tab, policy){
    const previous = tab.uiState?.statisticsCalculation;
    if(previous && Object.keys(policy).every(key => previous[key] === policy[key])) return;
    tab.uiState = { ...tab.uiState, statisticsCalculation: policy };
  }

  function calculationRuntime(tab, create = true){
    const record = create
      ? Shared.workspaceTabs?.ensureSessionRecord?.(tab, tab.type, { reason: 'statistics-calculation-policy' })
      : Shared.workspaceTabs?.getSessionRecord?.(tab, tab.type, { reason: 'statistics-calculation-policy' });
    if(!record) return null;
    if(create && !record.statsCalculation){
      record.statsCalculation = { phase: 'ready', disabled: true, task: null };
    }
    return record.statsCalculation || null;
  }

  function cancelCalculationTask(runtime){
    if(!runtime) return;
    if(runtime.task?.timer != null) global.clearTimeout(runtime.task.timer);
    runtime.task = null;
  }

  function invalidateCalculationIntent(runtime){
    if(!runtime) return;
    cancelCalculationTask(runtime);
    runtime.phase = 'ready';
  }

  function refreshCalculationAction(tab, statusMessage){
    if(!activeCalculationTab(tab)) return;
    const runtime = calculationRuntime(tab, false);
    const adapter = calculationAdapters.get(tab.type);
    const root = Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type);
    const button = root?.querySelector?.(`#${adapter.buttonId}`);
    if(runtime && button){
      Shared.statsReporting?.projectCalculationAction?.(button, { component: tab.type, owner: tab,
        presentationOnly: true, statusMessage });
      adapter.afterProjection?.(tab.id);
    }
  }

  // A fit can remain current while an independently requested analysis output
  // is stale. Use the same owner scheduler and require every registered output
  // to be current before completing the shared calculation intent.
  function requiredOutputsCurrent(tab){
    const check = calculationAdapters.get(tab.type)?.outputsCurrent;
    return !check || check(tab.id) === true;
  }

  function completeCalculation(tab){
    if(!requiredOutputsCurrent(tab)) return false;
    recordAcceptedCalculation(tab,true);
    return true;
  }

  // A fit and its dependent report have separate admission lifetimes. An
  // accepted fit is durable calculation evidence even if a newer report
  // request still requires confirmation. Do not lose that evidence or mark
  // the complete request current merely because the numerical fit finished.
  function recordAcceptedCalculation(tab,outputsCurrent){
    const policy = readCalculationPolicy(tab);
    writeCalculationPolicy(tab, { ...policy, hasCalculated: true,
      confirmationRequired: !outputsCurrent, pendingData: false });
    cancelCalculationTask(calculationRuntime(tab, false));
  }

  function abandonAutomaticCalculation(tab, runtime, statusMessage){
    const policy = readCalculationPolicy(tab);
    writeCalculationPolicy(tab, { ...policy, pendingData: false });
    cancelCalculationTask(runtime);
    refreshCalculationAction(tab, statusMessage);
  }

  function calculationInteractionLocked(){
    const workspace = global.Main?.session?.workspaceState;
    return workspace?.documentOperation?.active === true || workspace?.prismImportOperation?.active === true;
  }

  function calculationSourceAdmitted(tab){
    return !tab.activationError && !tab.linkedDatasetProjectionPending
      && !global.Main?.session?.hasPendingLinkedSummaryTable?.(tab);
  }

  function scheduleAutomaticCalculation(tab){
    if(!activeCalculationTab(tab) || !calculationSourceAdmitted(tab) || !readCalculationPolicy(tab).pendingData) return;
    const runtime = calculationRuntime(tab);
    if(!runtime || runtime.task) return;
    const task = { stage: 'queued', timer: null };
    runtime.task = task;
    const isCurrent = () => calculationTab(tab.type, tab) === tab
      && calculationRuntime(tab, false) === runtime && runtime.task === task
      && readCalculationPolicy(tab).pendingData;
    const isActive = () => isCurrent() && activeCalculationTab(tab) && calculationSourceAdmitted(tab);
    const pause = () => { if(runtime.task === task) cancelCalculationTask(runtime); };
    const settle = async () => {
      const component = global.Components?.[tab.type];
      if(!component?.awaitReadyForSnapshot) return false;
      const result = await component.awaitReadyForSnapshot({ tabId: tab.id,
        reason: 'automatic-statistics-data-change', timeoutMs: 30000 });
      return result?.ok === true;
    };
    task.timer = global.setTimeout(async () => {
      task.timer = null;
      if(!isActive()){ pause(); return; }
      if(calculationInteractionLocked()){
        pause(); scheduleAutomaticCalculation(tab); return;
      }
      task.stage = 'waiting';
      try{
        // Reuse the existing owner publication barrier. Never calculate against
        // the context of a previous draw, an unsettled linked projection or an
        // older computation which is still completing.
        const ready = await settle();
        if(!isActive()){ pause(); return; }
        if(calculationInteractionLocked()){
          pause(); scheduleAutomaticCalculation(tab); return;
        }
        if(!ready){ abandonAutomaticCalculation(tab, runtime, 'Statistics could not be updated automatically. Recalculate statistics to retry.'); return; }
        if(runtime.phase === 'current' && requiredOutputsCurrent(tab)){
          // An existing owner calculation (including native import) already
          // produced current results, or the effective observations did not change.
          completeCalculation(tab); refreshCalculationAction(tab); return;
        }
        if(runtime.disabled){ abandonAutomaticCalculation(tab, runtime); return; }
        task.stage = 'calculating';
        const result = await calculationAdapters.get(tab.type).run(tab.id);
        if(!isActive()){ pause(); return; }
        if(result === false){ abandonAutomaticCalculation(tab, runtime, 'Statistics could not be updated automatically. Recalculate statistics to retry.'); return; }
        const finished = await settle();
        if(!isActive()){ pause(); return; }
        if(finished && runtime.phase === 'current' && requiredOutputsCurrent(tab)){
          completeCalculation(tab); refreshCalculationAction(tab);
        }else{
          // Failure or insufficient input is a manual retry, not a retry loop.
          abandonAutomaticCalculation(tab, runtime);
        }
      }catch(error){
        if(isActive()){
          abandonAutomaticCalculation(tab, runtime);
          console.error('Automatic statistics calculation failed', { tabId: tab.id, component: tab.type, error });
        }else pause();
      }
    }, calculationDebounceMs);
  }

  calculationPolicy.register = function registerStatsCalculation(componentKey, adapter){
    if(typeof adapter?.run !== 'function' || typeof adapter?.buttonId !== 'string'){
      throw new TypeError('Statistics calculation requires a run adapter and button ID.');
    }
    if(adapter.outputsCurrent != null && typeof adapter.outputsCurrent !== 'function'){
      throw new TypeError('Statistics output currentness must be an owner-scoped predicate.');
    }
    if(adapter.invalidateOutputs != null && typeof adapter.invalidateOutputs !== 'function'){
      throw new TypeError('Statistics output invalidation must be an owner-scoped operation.');
    }
    calculationAdapters.set(componentKey, Object.freeze({ run: adapter.run, buttonId: adapter.buttonId,
      afterProjection: adapter.afterProjection, replaysSource: adapter.replaysSource, outputsCurrent: adapter.outputsCurrent,
      invalidateOutputs:adapter.invalidateOutputs }));
  };

  // A real Calculate click may mark the owner dirty before its handler runs.
  // Calculations that require committed observations must settle that owner's
  // existing canonical capture before acquiring a derived-publication receipt.
  // Do not infer completion from the persistence return value (no-op is valid).
  calculationPolicy.prepareCommittedSource = function prepareCommittedCalculationSource(componentKey, owner){
    const tab = calculationTab(componentKey, owner);
    if(!tab || !activeCalculationTab(tab) || tab.linkedDatasetProjectionPending) return false;
    const api = global.Main.session;
    if(tab.payloadDirty){
      api.persistActiveTabState?.(tab, {
        reason: 'stats-compute-source-checkpoint', origin: 'lifecycle',
        snapshotIntent: { captureLivePayload: true, allowSkipLivePayloadCapture: false }
      });
    }
    return activeCalculationTab(tab) && !tab.payloadDirty && !tab.linkedDatasetProjectionPending
      && tab.payload?.type === componentKey;
  };

  // The admitted graph's analysis context is durable even before Calculate
  // runs. Publish only its own context fields, at the same owner boundary as
  // the accepted scene. Never use a later paint edit or archive capture to
  // smuggle an uncommitted context into the payload.
  calculationPolicy.publishXYReadyContext = function(componentKey, owner, drawReceipt, state){
    const tab = calculationTab(componentKey, owner);
    if(!['line','scatter'].includes(componentKey) || !tab || !state
      || !calculationSourceAdmitted(tab) || !namespace.isCurrentOwnerDrawPublication(drawReceipt,tab)) return false;
    const context = namespace.readSavedStatisticsContext(state.signature,state.version);
    if(!context || state.lastRunVersion !== 0 || state.computationPending || state.restorePending) return false;
    const api = global.Main.session;
    const table = Shared.hot?.getOwnedTable?.(tab);
    const manager = table && Shared.hot.getAttachedDataViewsManager(table);
    const raw = manager?.getView('raw');
    if(!raw || !Shared.dataViewPersistence.sameRawValues(raw.data,tab.payload?.data)) return false;
    const fields = componentKey === 'line'
      ? {'config.stats.signature':context.signature,'config.stats.version':context.version}
      : {'config.stats.contextSignature':context.signature,'config.stats.contextVersion':context.version};
    // A previous calculated endpoint is retired by the scientific/source
    // transaction, not by a context-only scene publication.
    if(tab.payload?.config?.stats?.lastRunVersion > 0) return false;
    const receipt = api.captureDerivedPublicationOwner(tab);
    return !!receipt && api.publishDerivedTabPayload(receipt,fields,{reason:componentKey+'-analysis-context-ready',acceptUnchanged:true});
  };

  calculationPolicy.read = function readStatsCalculation(componentKey, owner){
    const tab = calculationTab(componentKey, owner);
    return tab ? readCalculationPolicy(tab) : null;
  };

  // Reusing a workspace copies its durable analysis intent, not its live
  // task or computation state. The target validates its own numerical results.
  calculationPolicy.copyForDuplicate = function copyStatsCalculationForDuplicate(componentKey, sourceId, targetId){
    const source = calculationTab(componentKey, sourceId);
    const target = calculationTab(componentKey, targetId);
    if(!source || !target || source === target) return false;
    writeCalculationPolicy(target, readCalculationPolicy(source));
    return true;
  };

  calculationPolicy.settingsChanged = function statsSettingsChanged(componentKey, owner, {outputOnly=false,previousPolicy,outputsPrepared=false}={}){
    const tab = calculationTab(componentKey, owner);
    if(!tab) return;
    const policy = previousPolicy || readCalculationPolicy(tab);
    calculationAdapters.get(componentKey).invalidateOutputs?.(tab.id,'settings',{outputsPrepared});
    const runtime=calculationRuntime(tab);
    const preserveBasis=outputOnly&&['current','calculating'].includes(runtime?.phase);
    if(preserveBasis) cancelCalculationTask(runtime);
    else invalidateCalculationIntent(runtime);
    if(policy.hasCalculated) writeCalculationPolicy(tab, { ...policy, confirmationRequired: true, pendingData: false });
  };

  // Scientific controls are drafts until the owner and its computed outputs
  // have been admitted together. Reuse field-local owner history; recipes and
  // native identity remain ordinary configuration, not a second analysis model.
  calculationPolicy.commitSettings = function commitScientificSettings(componentKey,owner,{
    preparePayload,project,outputKeys,selectSourceView,selectInferenceState,preparePredictionChange, ...command
  }){
    const tab = calculationTab(componentKey,owner);
    if(!tab || !activeCalculationTab(tab) || !calculationSourceAdmitted(tab)) return false;
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      ...command,tab,scientificSettings:!preparePredictionChange,xyPredictionPreferences:!!preparePredictionChange,
      prepareCommit(candidate,state){
        if(!calculationSourceAdmitted(tab) || calculationTab(componentKey,owner)!==tab) return null;
        const change=preparePredictionChange?preparePredictionChange(candidate,state):{
          impact:'scientific',outputKeys,payload:preparePayload(candidate,state)};
        if(!change?.payload || change.impact==='none') return null;
        const keys=change.outputKeys||[];
        const retireKeys=change.retireKeys||[];
        const previousPolicy = readCalculationPolicy(tab);
        const table = Shared.hot?.getOwnedTable?.(tab);
        const manager = table && Shared.hot.getAttachedDataViewsManager(table);
        const selectViewId=selectSourceView?.(state);
        const outputs = keys.length||selectViewId!==undefined
          ? manager?.prepareComputedInvalidation(keys,{selectViewId,retireKeys}) : null;
        if(selectViewId!==undefined&&!outputs) return null;
        const inference=selectInferenceState
          ? Shared.statsInference.prepareTabState(tab,selectInferenceState(state),{reason:command.reason}) : null;
        if(selectInferenceState&&!inference) return null;
        // A persisted current output cannot be silently retained if its
        // ordinary live DataViews owner is unavailable.
        const ownedOutputs = (candidate.dataViews?.views || []).filter(view=>
          view.kind==='derived' && view.transformSpec?.runtimeOnly===true
          && view.replayable!==true && keys.includes(view.computationKey));
        const required=ownedOutputs.filter(view=>view.sourceDataStale!==true);
        const retired=ownedOutputs.filter(view=>retireKeys.includes(view.computationKey));
        if(required.length !== (outputs?.count || 0)
          || required.some(view=>!outputs.outputIds.includes(view.id))
          || retired.length!==(outputs?.retiredIds?.length||0)
          || retired.some(view=>!outputs.retiredIds.includes(view.id))) return null;
        let payload = change.payload;
        if(outputs?.count||outputs?.retiredIds?.length||outputs?.selectionChanged){
          const graph = outputs.serialize({includeData:true});
          if(!Shared.dataViewPersistence.sameRawValues(Shared.dataViewPersistence.findRawView(graph)?.data,payload.data)) return null;
          payload = {...payload,dataViews:graph,activeDataViewId:graph.activeViewId};
        }
        return {payload,previousPolicy,change,isCurrent:()=>outputs?.isCurrent()!==false&&inference?.isCurrent()!==false,
          install(){outputs?.publish({deferNotifications:true});inference?.install();},
          notify(){outputs?.notify();inference?.notify();}};
      },
      project(state,phase,prepared){
        if(prepared.change.impact!=='presentation') calculationPolicy.settingsChanged(componentKey,owner,{
          outputOnly:prepared.change.impact==='report',previousPolicy:prepared.previousPolicy,outputsPrepared:true});
        project(state,phase,prepared);
        // Output readiness must read the newly installed preferences, not
        // the request which this transaction has just superseded.
        if(prepared.change.impact==='report'){
          const runtime=calculationRuntime(tab,false);
          const complete=runtime?.phase==='current'&&completeCalculation(tab);
          refreshCalculationAction(tab,complete?'Statistics up to date.'
            :runtime?.phase==='calculating'?undefined:calculationPolicy.invalidationMessage(componentKey,owner));
        }
      }
    });
  };

  calculationPolicy.sourceChanged = function statsSourceChanged(tab, previousPayload = tab?.payload, {deferNotification} = {}){
    if(!tab || calculationTab(tab.type, tab) !== tab) return;
    // Replayable native computed views already follow their source through
    // DataViews. Do not schedule a second calculation for those recipes.
    if(calculationAdapters.get(tab.type).replaysSource?.(previousPayload)) return;
    calculationAdapters.get(tab.type).invalidateOutputs?.(tab.id,'source',{deferNotification});
    const policy = readCalculationPolicy(tab, previousPayload);
    if(!policy.hasCalculated) return;
    const runtime = calculationRuntime(tab);
    invalidateCalculationIntent(runtime);
    writeCalculationPolicy(tab, { ...policy, pendingData: policy.autoRecalculate && !policy.confirmationRequired });
    // Do not leave a completed action visible until the scheduled redraw.
    const notify = () => {
      refreshCalculationAction(tab, calculationPolicy.invalidationMessage(tab.type, tab));
      scheduleAutomaticCalculation(tab);
    };
    if(deferNotification) deferNotification(notify);
    else notify();
  };

  // An admitted scientific endpoint is installed before any owner projection.
  // Presentation is not the mechanism that completes its calculation intent.
  calculationPolicy.installAccepted = function installAcceptedCalculation(componentKey, owner){
    const tab = calculationTab(componentKey, owner);
    if(!tab) return;
    const runtime = calculationRuntime(tab);
    const completed = requiredOutputsCurrent(tab);
    recordAcceptedCalculation(tab,completed);
    if(runtime){ runtime.phase = 'current'; runtime.disabled = false; }
    return completed;
  };
  calculationPolicy.succeeded = function statsCalculationSucceeded(componentKey, owner){
    const tab = calculationTab(componentKey, owner);
    if(!tab) return;
    const completed = calculationPolicy.installAccepted(componentKey, tab);
    refreshCalculationAction(tab);
    return completed;
  };

  calculationPolicy.resume = function resumeStatsCalculation(tab){
    if(tab && calculationTab(tab.type, tab) === tab) scheduleAutomaticCalculation(tab);
  };

  calculationPolicy.pause = function pauseStatsCalculation(tab){
    if(tab && calculationTab(tab.type, tab) === tab) cancelCalculationTask(calculationRuntime(tab, false));
  };

  calculationPolicy.setAutomatic = function setAutomaticStatistics(componentKey, owner, enabled){
    const tab = calculationTab(componentKey, owner);
    if(!tab || !activeCalculationTab(tab)) return false;
    const policy = readCalculationPolicy(tab);
    if(policy.autoRecalculate === !!enabled) return false;
    if(!enabled) cancelCalculationTask(calculationRuntime(tab, false));
    writeCalculationPolicy(tab, { ...policy, autoRecalculate: !!enabled, pendingData: enabled ? policy.pendingData : false });
    global.Main?.session?.markSessionDirty?.('statistics-auto-recalculation-preference', {
      tabId: tab.id, type: tab.type, affectsPayload: false, origin: 'user'
    });
    refreshCalculationAction(tab, !enabled && policy.pendingData
      ? 'Data changed. Recalculate statistics to update the results.' : undefined);
    return true;
  };

  calculationPolicy.invalidationMessage = function statisticsInvalidationMessage(componentKey, owner, message){
    const tab=calculationTab(componentKey,owner);
    const policy = tab&&readCalculationPolicy(tab);
    if(!policy) return message || 'Statistics ready to calculate.';
    if(calculationRuntime(tab,false)?.phase==='current'&&!requiredOutputsCurrent(tab)){
      return 'Fit is up to date. Update predictions to calculate the requested results.';
    }
    if(!policy.hasCalculated) return 'Statistics ready to calculate.';
    if(policy.pendingData) return 'Updating statistics following data changes.';
    return message || 'Statistics settings or data changed. Recalculate statistics to update the results.';
  };

  // Only a component's own currentness checks may record successful results.
  // Repainting the button or toggling the preference cannot complete an analysis.
  calculationPolicy.project = function projectStatsCalculation(componentKey, owner, phase, disabled){
    const tab = calculationTab(componentKey, owner);
    if(!tab || !activeCalculationTab(tab)) return null;
    const runtime = calculationRuntime(tab);
    if(!runtime) return null;
    // The component supplies the basis phase; dependent-output readiness is
    // projected independently and must not overwrite that scientific state.
    runtime.phase = phase;
    if(typeof disabled === 'boolean') runtime.disabled = disabled;
    const policy = readCalculationPolicy(tab);
    if(runtime.phase === 'current' && (!policy.pendingData || runtime.task?.stage === 'calculating')){
      completeCalculation(tab);
    }
    scheduleAutomaticCalculation(tab);
    return calculationPolicy.presentation(componentKey, owner);
  };

  calculationPolicy.presentation = function statsCalculationPresentation(componentKey, owner){
    const tab = calculationTab(componentKey, owner);
    if(!tab || !activeCalculationTab(tab)) return null;
    const runtime = calculationRuntime(tab, false);
    if(!runtime) return null;
    const policy = readCalculationPolicy(tab);
    const busy = runtime.phase === 'calculating' || runtime.phase === 'preparing';
    return {
      phase: policy.pendingData && (!runtime.disabled || busy) ? 'recalculating'
        : busy ? runtime.phase
        : runtime.phase==='current' ? (requiredOutputsCurrent(tab)?'current':'outputs-pending')
        : policy.hasCalculated ? 'invalidated' : 'ready',
      disabled: runtime.disabled,
      autoRecalculate: policy.autoRecalculate,
      pendingData: policy.pendingData,
      busy,
      hasCalculated: policy.hasCalculated
    };
  };

  namespace.mergeDrawOptions = function mergeDrawOptions(prev, next){
    if(!prev){
      return next ? { ...next } : {};
    }
    if(!next){
      return { ...prev };
    }
    const prevView = !!prev.viewOnly;
    const nextView = !!next.viewOnly;
    const merged = {
      ...prev,
      ...next,
      force: !!(prev.force || next.force),
      forceOverlay: !!(prev.forceOverlay || next.forceOverlay),
      viewOnly: prevView && nextView,
      reason: next.reason || prev.reason,
      resizePhase: next.resizePhase || prev.resizePhase,
      forceCanvasRecompute: !!(prev.forceCanvasRecompute || next.forceCanvasRecompute)
    };
    if(Object.prototype.hasOwnProperty.call(prev, 'renderImpact')
      || Object.prototype.hasOwnProperty.call(next, 'renderImpact')){
      merged.renderImpact = namespace.mergeRenderImpact(
        Object.prototype.hasOwnProperty.call(prev, 'renderImpact') ? prev.renderImpact : null,
        Object.prototype.hasOwnProperty.call(next, 'renderImpact') ? next.renderImpact : 'analysis'
      );
    }
    return merged;
  };

  namespace.createSessionShapeGuard = function createSessionShapeGuard(options = {}){
    const fields = Array.isArray(options.fields)
      ? options.fields.filter(field => field && typeof field.key === 'string' && field.key)
      : [];
    const getOwnerKey = typeof options.getOwnerKey === 'function'
      ? options.getOwnerKey
      : session => session?.tabId || '';
    const normalizedBySession = new WeakMap();

    return function shapeSession(session){
      if(!session || typeof session !== 'object'){
        return null;
      }
      const ownerKey = String(getOwnerKey(session) || '');
      const previous = normalizedBySession.get(session);
      const ownerChanged = !previous || previous.ownerKey !== ownerKey;
      const currentFields = Object.create(null);

      fields.forEach(field => {
        const read = typeof field.get === 'function'
          ? () => field.get(session)
          : () => session[field.key];
        const current = read();
        if(ownerChanged || !previous || previous.fields[field.key] !== current){
          const normalized = typeof field.normalize === 'function'
            ? field.normalize(current, session)
            : current;
          if(typeof field.set === 'function'){
            field.set(session, normalized);
          }else{
            session[field.key] = normalized;
          }
        }
        currentFields[field.key] = read();
      });

      normalizedBySession.set(session, {
        ownerKey,
        fields: currentFields
      });
      return session;
    };
  };

  const ownerControlHandlerRegistry = new WeakMap();

  namespace.bindOwnerControlHandler = function bindOwnerControlHandler(config = {}){
    const node = config?.node || null;
    if(!node || typeof node.addEventListener !== 'function' || typeof config?.handler !== 'function'){
      return false;
    }
    const eventName = String(config.eventName || '').trim();
    if(!eventName){
      return false;
    }
    const componentKey = normalizeLifecycleTabId(config.componentKey || 'component') || 'component';
    const key = String(config.key || 'handler');
    const registryKey = `${componentKey}:${eventName}:${key}`;
    let nodeHandlers = ownerControlHandlerRegistry.get(node);
    if(!nodeHandlers){
      nodeHandlers = new Map();
      ownerControlHandlerRegistry.set(node, nodeHandlers);
    }
    const previous = nodeHandlers.get(registryKey) || null;
    if(previous){
      node.removeEventListener(eventName, previous.handler, previous.options);
      if(typeof config.onUnbind === 'function'){
        config.onUnbind(previous);
      }
    }

    const getReason = typeof config.getReason === 'function'
      ? config.getReason
      : context => String(config.reason || `${componentKey}-control-${context.key}`);
    const wrapped = event => {
      const target = event?.currentTarget || event?.target || node;
      const reason = getReason({
        componentKey,
        eventName,
        key,
        event,
        target,
        node
      });
      const meta = {
        componentKey,
        eventName,
        key,
        event,
        target,
        node,
        reason
      };
      const invokeHandler = owner => config.handler.call(node, event, owner);
      if(typeof config.runOwnerCallback === 'function'){
        return config.runOwnerCallback(event, reason, invokeHandler, meta);
      }
      const owner = typeof config.resolveOwner === 'function'
        ? config.resolveOwner(event, meta)
        : null;
      if(typeof config.isOwnerActive === 'function' && config.isOwnerActive(owner, meta) !== true){
        return undefined;
      }
      return invokeHandler(owner);
    };
    const record = {
      node,
      componentKey,
      eventName,
      key,
      handler: wrapped,
      options: config.eventOptions
    };
    node.addEventListener(eventName, wrapped, config.eventOptions);
    nodeHandlers.set(registryKey, record);
    if(typeof config.onBind === 'function'){
      config.onBind(record);
    }
    return true;
  };

  namespace.hasOwnerControlHandlers = function hasOwnerControlHandlers(node, componentKey = ''){
    const nodeHandlers = ownerControlHandlerRegistry.get(node) || null;
    if(!nodeHandlers){
      return false;
    }
    const prefix = `${normalizeLifecycleTabId(componentKey || 'component') || 'component'}:`;
    for(const key of nodeHandlers.keys()){
      if(key.startsWith(prefix)){
        return true;
      }
    }
    return false;
  };

  namespace.createOwnerControlBinder = function createOwnerControlBinder(options = {}){
    const defaults = { ...(options || {}) };
    return function ownerControlBinder(node, eventName, key, handler, eventOptions){
      return namespace.bindOwnerControlHandler({
        ...defaults,
        node,
        eventName,
        key,
        handler,
        eventOptions: eventOptions === undefined ? defaults.eventOptions : eventOptions
      });
    };
  };

  function isPlainDrawObject(value){
    if(!value || typeof value !== 'object'){
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === null || Object.prototype.toString.call(value) === '[object Object]';
  }

  function isLiveDrawObject(value){
    if(!value || typeof value !== 'object'){
      return false;
    }
    if(typeof Node !== 'undefined' && value instanceof Node){
      return true;
    }
    if(typeof Event !== 'undefined' && value instanceof Event){
      return true;
    }
    if(typeof value.nodeType === 'number' || typeof value.addEventListener === 'function'){
      return true;
    }
    if(typeof value.preventDefault === 'function' || typeof value.stopPropagation === 'function'){
      return true;
    }
    if(value.window === value || value.document === value || value.ownerDocument){
      return true;
    }
    return false;
  }

  function sanitizeDrawValue(value, seen, depth){
    if(value == null){
      return value;
    }
    const type = typeof value;
    if(type === 'string' || type === 'number' || type === 'boolean'){
      return Number.isNaN(value) ? undefined : value;
    }
    if(type === 'bigint'){
      return value.toString();
    }
    if(type === 'function' || type === 'symbol' || type === 'undefined'){
      return undefined;
    }
    if(isLiveDrawObject(value)){
      return undefined;
    }
    if(depth > 8){
      return undefined;
    }
    if(seen.has(value)){
      return undefined;
    }
    seen.add(value);
    if(Array.isArray(value)){
      const arr = value
        .map(item => sanitizeDrawValue(item, seen, depth + 1))
        .filter(item => item !== undefined);
      seen.delete(value);
      return arr;
    }
    if(!isPlainDrawObject(value)){
      seen.delete(value);
      return undefined;
    }
    const out = {};
    Object.keys(value).forEach(key => {
      if(key === 'tab'
        || key === 'event'
        || key === 'target'
        || key === 'currentTarget'
        || key === 'srcElement'
        || key === 'ownerDocument'
        || key === 'session'
        || key === 'root'
        || key === 'hot'
        || key === 'hotInstance'
        || key === 'manager'
        || key === 'dataViews'
        || key === 'scheduler'){
        return;
      }
      const sanitized = sanitizeDrawValue(value[key], seen, depth + 1);
      if(sanitized !== undefined){
        out[key] = sanitized;
      }
    });
    seen.delete(value);
    return out;
  }

  namespace.sanitizeDrawOptions = function sanitizeDrawOptions(options = {}, owner = {}){
    const source = options && typeof options === 'object' ? options : {};
    const sanitized = sanitizeDrawValue(source, new WeakSet(), 0);
    const out = sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized) ? sanitized : {};
    const ownerTabId = String(owner?.tabId || source.tabId || source.workspaceTabId || '').trim();
    if(ownerTabId){
      out.tabId = ownerTabId;
    }else{
      delete out.tabId;
    }
    delete out.workspaceTabId;
    const ownerGeneration = Number(owner?.sessionGeneration ?? owner?.generation ?? source.sessionGeneration ?? source.generation);
    if(Number.isFinite(ownerGeneration) && ownerGeneration > 0){
      out.sessionGeneration = ownerGeneration;
    }
    const reason = String(source.reason || owner?.reason || out.reason || 'component-draw').trim();
    out.reason = reason || 'component-draw';
    const fallbackImpact = source.structural === true
      ? 'structural'
      : (source.viewOnly === true ? 'layout' : 'analysis');
    out.renderImpact = namespace.normalizeRenderImpact(source.renderImpact, fallbackImpact);
    return out;
  };


  namespace.sanitizeComponentDrawOptions = function sanitizeComponentDrawOptions(componentKey = '', options = {}, owner = {}){
    const key = normalizeLifecycleTabId(componentKey) || 'component';
    const source = options && typeof options === 'object' ? options : {};
    const ownerMeta = owner && typeof owner === 'object' ? owner : {};
    return namespace.sanitizeDrawOptions(source, {
      tabId: ownerMeta.tabId || source.tabId || source.workspaceTabId || null,
      sessionGeneration: ownerMeta.sessionGeneration || ownerMeta.generation || source.sessionGeneration || source.generation || null,
      reason: ownerMeta.reason || source.reason || `${key}-draw`
    });
  };

  // Queue slots are optional state, not draw requests. `sanitizeDrawOptions()` deliberately
  // manufactures a reason for a real request, so feeding null/{} through it creates phantom
  // pending work. Components with owner-scoped deferred queues use this helper to preserve
  // absence as null while sharing the exact same plain-data sanitation contract.
  namespace.sanitizeOptionalComponentDrawOptions = function sanitizeOptionalComponentDrawOptions(componentKey = '', options = null, owner = {}){
    if(!isPlainDrawObject(options) || !Object.keys(options).length){
      return null;
    }
    return namespace.sanitizeComponentDrawOptions(componentKey, options, owner);
  };

  function resolveLifecycleSession(session = null, options = {}){
    if(typeof options.ensureSession === 'function'){
      return options.ensureSession(session || options.fallbackSession || null);
    }
    return session || options.fallbackSession || null;
  }

  namespace.ownedDataViewsManagerBelongsToSession = function ownedDataViewsManagerBelongsToSession(manager = null, session = null, componentKey = '', options = {}){
    const shaped = resolveLifecycleSession(session, options);
    return !!(manager && shaped && namespace.ownedObjectBelongsToSession(manager, shaped, componentKey, options));
  };

  namespace.ownedHotBelongsToSession = function ownedHotBelongsToSession(hotInstance = null, session = null, componentKey = '', options = {}){
    const shaped = resolveLifecycleSession(session, options);
    if(!hotInstance || !shaped){
      return false;
    }
    const tabId = normalizeLifecycleTabId(shaped.tabId || options.tabId || '');
    const ownerTabId = namespace.resolveOwnedObjectTabId(hotInstance, componentKey, options);
    if(!tabId){
      return !!(options.allowMissingSessionTabId && ownerTabId);
    }
    return !!ownerTabId && ownerTabId === tabId;
  };


  function normalizeLifecycleTabId(value){
    return String(value || '').trim();
  }

  function resolveRegisteredWorkspaceTabId(owner, componentKey = ''){
    const ownerTabId = normalizeLifecycleTabId(owner?.id || '');
    const ownerType = normalizeLifecycleTabId(owner?.type || '');
    const key = normalizeLifecycleTabId(componentKey);
    if(!ownerTabId || !key || ownerType !== key){
      return '';
    }
    const tabs = global.Main?.session?.workspaceState?.tabs;
    const registeredTab = Array.isArray(tabs)
      ? tabs.find(tab => tab && normalizeLifecycleTabId(tab.id || '') === ownerTabId)
      : null;
    return registeredTab && normalizeLifecycleTabId(registeredTab.type || '') === key
      ? ownerTabId
      : '';
  }

  function resolveExplicitLifecycleOwnerTabId(owner = null, componentKey = '', options = {}){
    const key = normalizeLifecycleTabId(componentKey || options?.component?.__componentKey || '');
    const componentField = key ? `__${key}TabId` : '';
    const scalarOwner = (typeof owner === 'string' || typeof owner === 'number') ? owner : '';
    const objectOwner = owner && typeof owner === 'object' ? owner : null;
    return normalizeLifecycleTabId(
      scalarOwner
      || objectOwner?.tabId
      || objectOwner?.session?.tabId
      || resolveRegisteredWorkspaceTabId(objectOwner, key)
      || (componentField ? objectOwner?.[componentField] : '')
      || objectOwner?.__workspaceTabId
      || objectOwner?.__graphitixTabId
      || objectOwner?.__ownerTabId
      || objectOwner?.__hotWorkspaceTabId
      || options?.tabId
      || options?.workspaceTabId
      || options?.tab?.id
      || ''
    );
  }

  namespace.resolveOwnedObjectTabId = function resolveOwnedObjectTabId(owner = null, componentKey = '', options = {}){
    if(!owner || typeof owner !== 'object'){
      return '';
    }
    const key = normalizeLifecycleTabId(componentKey);
    const componentField = key ? `__${key}TabId` : '';
    const candidates = [];
    if(componentField){
      candidates.push(owner[componentField]);
    }
    candidates.push(
      owner.__workspaceTabId,
      owner.__graphitixTabId,
      owner.__ownerTabId,
      owner.__hotWorkspaceTabId,
      owner.tabId
    );
    const nestedOwners = Array.isArray(options.nestedOwners)
      ? options.nestedOwners
      : ['hot', 'manager', 'dataViews'];
    nestedOwners.forEach(name => {
      const nested = owner?.[name];
      if(!nested || typeof nested !== 'object' || nested === owner){
        return;
      }
      if(componentField){
        candidates.push(nested[componentField]);
      }
      candidates.push(
        nested.__workspaceTabId,
        nested.__graphitixTabId,
        nested.__ownerTabId,
        nested.__hotWorkspaceTabId,
        nested.tabId
      );
    });
    [owner.rootElement, owner.container, owner.__hostContainer, owner[`__${key}HostContainer`]].forEach(node => {
      if(!node || typeof node !== 'object'){
        return;
      }
      candidates.push(
        node.dataset?.workspaceTabId,
        node.dataset?.tabId,
        node.getAttribute?.('data-workspace-tab-id'),
        node.getAttribute?.('data-tab-id')
      );
    });
    for(const candidate of candidates){
      const tabId = normalizeLifecycleTabId(candidate);
      if(tabId){
        return tabId;
      }
    }
    return '';
  };


  namespace.resolveTabIdFromTarget = function resolveTabIdFromTarget(target = null, options = {}){
    const selector = String(options?.selector || '[data-workspace-tab-id], [data-tab-id], [data-workspace-instance-root="true"]').trim();
    const readCandidate = node => {
      if(!node || typeof node !== 'object'){
        return '';
      }
      return normalizeLifecycleTabId(
        node.dataset?.workspaceTabId
        || node.dataset?.tabId
        || node.getAttribute?.('data-workspace-tab-id')
        || node.getAttribute?.('data-tab-id')
        || ''
      );
    };
    if(target && typeof target.closest === 'function' && selector){
      const owner = target.closest(selector);
      const ownerTabId = readCandidate(owner);
      if(ownerTabId){
        return ownerTabId;
      }
    }
    let cursor = target || null;
    const doc = global.document || null;
    while(cursor && cursor !== doc){
      const tabId = readCandidate(cursor);
      if(tabId){
        return tabId;
      }
      cursor = cursor.parentElement || cursor.parentNode || null;
    }
    return '';
  };


  // A control event must prove the owning workspace tab from its DOM ancestry.
  // An explicit tab hint is only acceptable when it agrees with that owner.
  // A missing target (programmatic call) may still use the caller's explicit ID
  // or its established active-session fallback; an ownerless DOM event may not.
  namespace.resolveControlEventTabId = function resolveControlEventTabId(event = null, meta = {}){
    const target = event?.currentTarget || event?.target || meta?.target || null;
    const explicit = normalizeLifecycleTabId(meta?.tabId || '');
    if(!target){
      return explicit;
    }
    if(target.isConnected === false){ return null; }
    const owner = namespace.resolveTabIdFromTarget(target);
    return owner && (!explicit || explicit === owner) ? owner : null;
  };

  namespace.persistOwnedUserState = function persistOwnedUserState(componentKey = '', owner = null, options = {}){
    const key = normalizeLifecycleTabId(componentKey);
    const source = options && typeof options === 'object' ? options : {};
    const ownerTabId = normalizeLifecycleTabId(
      source.tabId
      || (typeof owner === 'string' || typeof owner === 'number' ? owner : '')
      || owner?.tabId
      || owner?.session?.tabId
      || namespace.resolveOwnedObjectTabId(owner, key)
      || ''
    );
    if(!key || !ownerTabId){
      debug('Debug: lifecycle owner payload persistence skipped without explicit ownership', {
        componentKey: key || null,
        tabId: ownerTabId || null,
        reason: source.reason || 'owned-user-state'
      });
      return false;
    }

    const sessionApi = global.Main?.session || null;
    const workspace = sessionApi?.workspaceState || null;
    if(!sessionApi || !Array.isArray(workspace?.tabs)){
      warn('Lifecycle owner payload persistence unavailable without a workspace tab index', {
        componentKey: key,
        tabId: ownerTabId,
        reason: source.reason || 'owned-user-state'
      });
      return false;
    }
    const ownerTab = workspace.tabs.find(tab => tab && normalizeLifecycleTabId(tab.id) === ownerTabId) || null;
    if(!ownerTab){
      warn('Lifecycle owner payload persistence refused an unknown workspace tab', {
        componentKey: key,
        tabId: ownerTabId,
        reason: source.reason || 'owned-user-state'
      });
      return false;
    }
    if(normalizeLifecycleTabId(ownerTab.type) !== key){
      warn('Lifecycle owner payload persistence refused a component/tab type mismatch', {
        componentKey: key,
        tabId: ownerTabId,
        tabType: ownerTab.type || null,
        reason: source.reason || 'owned-user-state'
      });
      return false;
    }

    const activeTabId = normalizeLifecycleTabId(workspace.activeTabId || '');
    // A Prism import has already constructed component-native owner state and
    // provides a serializable projection. Persist that projection identically
    // for active and inactive tabs; never let active DOM capture silently
    // substitute a different model for the same imported graph.
    if(source.origin === 'import' && source.payloadPatch && typeof source.payloadPatch === 'object'){
      const patch = source.payloadPatch;
      const importProjection = global.Shared?.tableImport;
      if(typeof importProjection?.applyPrismOwnerPayloadPatch !== 'function'
        || typeof importProjection?.matchesPrismOwnerPayloadPatch !== 'function'
        || typeof sessionApi.updateTabPayload !== 'function') return false;
      const reason = String(source.reason || `${key}-import-owner-state`).trim() || `${key}-import-owner-state`;
      // Capture non-presentation state (data, analytical options, layout) from
      // the active owner before overlaying the normalized presentation receipt.
      if(activeTabId === ownerTabId && typeof sessionApi.persistActiveTabState === 'function'){
        sessionApi.persistActiveTabState(ownerTab, {
          reason: `${reason}:canonical-capture`,
          origin: 'lifecycle',
          snapshotIntent: { captureLivePayload: true, allowSkipLivePayloadCapture: false },
          captureRenderCache: false
        });
      }
      const changed = sessionApi.updateTabPayload(ownerTab, payload => {
        const next = payload && typeof payload === 'object' && !Array.isArray(payload)
          ? payload : { type: key, config: {} };
        if(!next.type) next.type = key;
        return importProjection.applyPrismOwnerPayloadPatch(next, patch);
      }, { reason, origin: 'import' });
      // updateTabPayload returns false for no-op projections as well as errors.
      // Check committed fields; never mark an unsuccessfully stored import as
      // accepted just because a component reported a successful style read.
      if(!importProjection.matchesPrismOwnerPayloadPatch(ownerTab.payload, patch)) return false;
      const workspaceConfig = global.Main?.components?.registry?.[key] || null;
      if(changed && workspaceConfig){
        try{
          global.Shared?.workspaceTabs?.captureRuntimeState?.(ownerTab, key, workspaceConfig, {
            reason, source: 'prism-import-owner-projection'
          });
        }catch(err){
          warn('Imported owner runtime snapshot capture failed', {
            componentKey: key, tabId: ownerTabId, reason,
            message: err?.message || String(err)
          });
        }
      }
      return true;
    }
    if(!activeTabId || activeTabId !== ownerTabId){
      const payloadPatch = source.payloadPatch;
      if(payloadPatch && typeof payloadPatch === 'object' && !Array.isArray(payloadPatch)
        && typeof sessionApi.updateTabPayload === 'function'){
        let safePatch = null;
        try{
          safePatch = JSON.parse(JSON.stringify(payloadPatch));
        }catch(_err){
          safePatch = null;
        }
        if(safePatch && typeof safePatch === 'object' && !Array.isArray(safePatch)){
          const reason = String(source.reason || `${key}-user-state-change`).trim() || `${key}-user-state-change`;
          const changed = sessionApi.updateTabPayload(ownerTab, payload => {
            const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
            const exactConfigFields = new Set(Array.isArray(source.replaceConfigFields) ? source.replaceConfigFields : []);
            const merge = (target, patch, inConfig = false) => {
              // An explicitly replaced field is owned in its entirety,
              // including absence in the component's canonical projection.
              if(inConfig){
                for(const field of exactConfigFields){
                  if(!Object.hasOwn(patch,field)) delete target[field];
                }
              }
              Object.entries(patch).forEach(([field, value]) => {
                // Undo snapshots own whole style maps; recursive merge would resurrect removed overrides.
                if(inConfig && exactConfigFields.has(field)){
                  target[field] = value;
                }else if(isRecord(value)){
                  target[field] = merge(isRecord(target[field]) ? target[field] : {}, value, target === next && field === 'config');
                }else{
                  target[field] = value;
                }
              });
              return target;
            };
            const next = isRecord(payload) ? payload : { type: key, config: {} };
            if(!next.type){ next.type = key; }
            return merge(next, safePatch);
          }, { reason, origin: source.origin || 'user' });
          if(changed){
            const workspaceConfig = global.Main?.components?.registry?.[key] || null;
            try{
              global.Shared?.workspaceTabs?.captureRuntimeState?.(ownerTab, key, workspaceConfig, {
                reason,
                source: 'owner-session-write-through'
              });
            }catch(err){
              warn('Lifecycle owner runtime snapshot capture failed after payload write-through', {
                componentKey: key,
                tabId: ownerTabId,
                reason,
                message: err?.message || String(err)
              });
            }
          }
          return changed !== false;
        }
      }
      debug('Debug: lifecycle owner payload persistence skipped for inactive owner', {
        componentKey: key,
        tabId: ownerTabId,
        activeTabId: activeTabId || null,
        reason: source.reason || 'owned-user-state'
      });
      return false;
    }

    const reason = String(source.reason || `${key}-user-state-change`).trim() || `${key}-user-state-change`;
    const persistOptions = {
      reason,
      origin: 'user',
      snapshotIntent: {
        ...(source.snapshotIntent && typeof source.snapshotIntent === 'object' ? source.snapshotIntent : {}),
        captureLivePayload: true,
        allowSkipLivePayloadCapture: false
      }
    };
    try{
      if(typeof sessionApi.persistUserModifiedTabState === 'function'){
        return sessionApi.persistUserModifiedTabState(ownerTab, persistOptions) !== false;
      }
      if(typeof sessionApi.markTabUserModified === 'function'){
        sessionApi.markTabUserModified(ownerTab, reason, { origin: 'user', affectsPayload: true });
      }
      if(typeof sessionApi.persistActiveTabState === 'function'){
        return sessionApi.persistActiveTabState(ownerTab, persistOptions) !== false;
      }
    }catch(err){
      warn('Lifecycle owner payload persistence failed', {
        componentKey: key,
        tabId: ownerTabId,
        reason,
        message: err?.message || String(err)
      });
      return false;
    }
    warn('Lifecycle owner payload persistence unavailable', {
      componentKey: key,
      tabId: ownerTabId,
      reason
    });
    return false;
  };


  namespace.resolveWorkspaceActiveTabId = function resolveWorkspaceActiveTabId(componentKey = ''){
    const key = normalizeLifecycleTabId(componentKey);
    if(!key){
      return '';
    }
    const workspace = global.Main?.session?.workspaceState || null;
    const activeId = normalizeLifecycleTabId(workspace?.activeTabId || '');
    if(activeId && Array.isArray(workspace?.tabs)){
      const activeTab = workspace.tabs.find(tab => tab && normalizeLifecycleTabId(tab.id || '') === activeId) || null;
      if(activeTab){
        return activeTab.type === key ? activeId : '';
      }
      const sessionTab = global.Main?.session?.getActiveTab?.() || null;
      return normalizeLifecycleTabId(sessionTab?.id || '') === activeId && sessionTab?.type === key
        ? activeId
        : '';
    }
    const workspaceInfo = global.Shared?.workspaceTabs?.getActiveSessionInfo?.(key) || null;
    const workspaceInfoTabId = normalizeLifecycleTabId(workspaceInfo?.tabId || '');
    if(workspaceInfoTabId){
      return workspaceInfoTabId;
    }
    return '';
  };

  namespace.resolveActiveComponentTabId = function resolveActiveComponentTabId(componentKey = '', component = null, activeSession = null, options = {}){
    const explicit = normalizeLifecycleTabId(
      options?.tabId
      || options?.workspaceTabId
      || options?.tab?.id
      || options?.tab
      || ''
    );
    if(explicit){
      return explicit;
    }
    const key = normalizeLifecycleTabId(componentKey || component?.__componentKey || options?.componentKey || '');
    // The workspace session is the canonical active-owner source. The mounted
    // component registry can still describe the previous owner during a tab
    // transition, so it must not win here.
    const workspaceTabId = key
      ? normalizeLifecycleTabId(namespace.resolveWorkspaceActiveTabId(key) || '')
      : '';
    if(workspaceTabId){
      return workspaceTabId;
    }
    const boundTabId = normalizeLifecycleTabId(component?.__boundTabId || '');
    if(boundTabId){
      return boundTabId;
    }
    const activeTabId = normalizeLifecycleTabId(activeSession?.tabId || '');
    if(activeTabId){
      return activeTabId;
    }
    return normalizeLifecycleTabId(namespace.resolveOwnedObjectTabId(options?.owner || null, key, options) || '');
  };


  namespace.resolveProjectionTabId = function resolveProjectionTabId(component = null, projectedSession = null){
    return normalizeLifecycleTabId(component?.__boundTabId || projectedSession?.tabId || '');
  };


  namespace.canOwnerUseLiveProjection = function canOwnerUseLiveProjection(componentKey = '', owner = null, options = {}){
    const key = normalizeLifecycleTabId(componentKey || options?.component?.__componentKey || '');
    const ownerTabId = resolveExplicitLifecycleOwnerTabId(owner, key, options);
    if(!key || !ownerTabId){
      return false;
    }

    const session = options?.session
      || owner?.session
      || (owner && typeof owner === 'object' && owner?.tabId ? owner : null);
    const sessionTabId = normalizeLifecycleTabId(session?.tabId || '');
    const workspaceOwnerTabId = namespace.resolveWorkspaceActiveTabId(key);
    const componentBoundTabId = normalizeLifecycleTabId(options?.component?.__boundTabId || '');
    const projectedSessionTabId = normalizeLifecycleTabId(options?.projectedSession?.tabId || '');
    const hasProjectionAuthority = !!(componentBoundTabId || projectedSessionTabId);
    const projectionOwnersAgree = hasProjectionAuthority
      && (!componentBoundTabId || componentBoundTabId === ownerTabId)
      && (!projectedSessionTabId || projectedSessionTabId === ownerTabId);

    const workspaceTabs = global.Shared?.workspaceTabs || null;
    const hasMountedRootResolver = typeof workspaceTabs?.getMountedRoot === 'function';
    const mountedRoot = hasMountedRootResolver
      ? (workspaceTabs.getMountedRoot(ownerTabId, key) || null)
      : null;
    const hasExplicitRoot = Object.prototype.hasOwnProperty.call(options || {}, 'root');
    const liveRoot = hasExplicitRoot ? (options.root || null) : mountedRoot;
    const rootMatchesMountedRecord = !hasMountedRootResolver || !mountedRoot || mountedRoot === liveRoot;
    const rootConnected = liveRoot?.isConnected === true;
    const rootTabId = normalizeLifecycleTabId(namespace.resolveTabIdFromTarget(liveRoot) || '');
    const rootOwnerAgrees = rootTabId === ownerTabId
      || (!rootTabId && hasMountedRootResolver && mountedRoot === liveRoot);

    return !!(
      workspaceOwnerTabId
      && workspaceOwnerTabId === ownerTabId
      && projectionOwnersAgree
      && sessionTabId
      && sessionTabId === ownerTabId
      && rootMatchesMountedRecord
      && rootConnected
      && rootOwnerAgrees
    );
  };


  namespace.isOwnerActivationTarget = function isOwnerActivationTarget(componentKey = '', owner = null, options = {}){
    const key = normalizeLifecycleTabId(componentKey || options?.component?.__componentKey || '');
    const ownerTabId = resolveExplicitLifecycleOwnerTabId(owner, key, options);
    return !!(key && ownerTabId && namespace.resolveWorkspaceActiveTabId(key) === ownerTabId);
  };


  namespace.resolveOwnerCaptureContext = function resolveOwnerCaptureContext(componentKey = '', context = {}, options = {}){
    const key = normalizeLifecycleTabId(componentKey || options?.component?.__componentKey || '');
    const source = context && typeof context === 'object' ? context : {};
    const requestedTabId = normalizeLifecycleTabId(
      source.tabId
      || source.workspaceTabId
      || source.tab?.id
      || source.tab
      || ''
    );
    const workspace = global.Main?.session?.workspaceState || null;
    const tabs = Array.isArray(workspace?.tabs) ? workspace.tabs : [];
    const requestedTab = requestedTabId
      ? (tabs.find(tab => tab && normalizeLifecycleTabId(tab.id || '') === requestedTabId) || source.tab || null)
      : null;
    const workspaceActiveTabId = normalizeLifecycleTabId(workspace?.activeTabId || '');
    const workspaceOwnerTabId = namespace.resolveWorkspaceActiveTabId(key);
    const componentBoundTabId = normalizeLifecycleTabId(options?.component?.__boundTabId || '');
    const projectedSessionTabId = normalizeLifecycleTabId(options?.projectedSession?.tabId || '');
    const projectionTabId = componentBoundTabId || projectedSessionTabId;
    const sessionTabId = normalizeLifecycleTabId(options?.session?.tabId || '');
    const rootTabId = normalizeLifecycleTabId(
      namespace.resolveTabIdFromTarget(options?.root || null)
      || namespace.resolveOwnedObjectTabId(options?.root || null, key)
      || ''
    );
    const additionalOwnerTabIds = Array.isArray(options?.owners)
      ? options.owners.map(owner => normalizeLifecycleTabId(
          owner?.tabId
          || owner?.session?.tabId
          || namespace.resolveOwnedObjectTabId(owner, key)
          || ''
        )).filter(Boolean)
      : [];
    const liveOwnerTabIds = [componentBoundTabId, projectedSessionTabId, sessionTabId, rootTabId, ...additionalOwnerTabIds].filter(Boolean);
    const liveOwnersAgree = !requestedTabId || liveOwnerTabIds.every(tabId => tabId === requestedTabId);
    const hasWorkspaceOwner = !!workspaceActiveTabId;
    const workspaceOwnerAgrees = !requestedTabId
      || (!hasWorkspaceOwner ? options.allowMissingWorkspaceOwner === true : workspaceOwnerTabId === requestedTabId);
    return {
      requestedTabId: requestedTabId || null,
      requestedTab,
      workspaceActiveTabId: workspaceActiveTabId || null,
      workspaceOwnerTabId: workspaceOwnerTabId || null,
      projectionTabId: projectionTabId || null,
      componentBoundTabId: componentBoundTabId || null,
      projectedSessionTabId: projectedSessionTabId || null,
      sessionTabId: sessionTabId || null,
      rootTabId: rootTabId || null,
      canCaptureLive: !!requestedTabId && workspaceOwnerAgrees && liveOwnersAgree
    };
  };

  // Backward-compatible alias. Owner resolution is not payload-specific: runtime/UI
  // capture paths use the same invariant that live DOM/module mirrors are readable only
  // when every available ownership authority agrees with the requested tab.
  namespace.resolvePayloadCaptureContext = namespace.resolveOwnerCaptureContext;


  namespace.resolveActiveSessionForComponent = function resolveActiveSessionForComponent(config = {}){
    const key = normalizeLifecycleTabId(config?.componentKey || config?.component?.__componentKey || '');
    const getSession = typeof config?.getSession === 'function' ? config.getSession : null;
    const ensureSession = typeof config?.ensureSession === 'function' ? config.ensureSession : value => value || null;
    if(!key || !getSession){
      return ensureSession(config?.projectedSession || config?.activeSession || null);
    }
    const component = config?.component || null;
    const meta = config?.meta && typeof config.meta === 'object' ? config.meta : {};
    const projectedSession = ensureSession(config?.projectedSession || config?.activeSession || null);
    const projectedTabId = normalizeLifecycleTabId(projectedSession?.tabId || '');
    const explicitTabId = normalizeLifecycleTabId(
      config?.tabId
      || config?.workspaceTabId
      || config?.tab?.id
      || meta?.tabId
      || meta?.workspaceTabId
      || meta?.tab?.id
      || meta?.tab
      || ''
    );
    const workspaceTabId = namespace.resolveWorkspaceActiveTabId(key);
    const boundTabId = normalizeLifecycleTabId(component?.__boundTabId || '');
    const ownerTabId = normalizeLifecycleTabId(namespace.resolveOwnedObjectTabId(config?.owner || null, key, config?.ownerOptions || {}) || '');
    const projectedMatchesBound = !!projectedTabId && (!boundTabId || projectedTabId === boundTabId);
    const projectedMatchesWorkspace = !!projectedTabId && (!workspaceTabId || projectedTabId === workspaceTabId);
    const tabId = explicitTabId
      || workspaceTabId
      || (projectedMatchesBound && projectedMatchesWorkspace ? projectedTabId : '')
      || boundTabId
      || ownerTabId;
    if(tabId){
      const nextMeta = {
        ...(meta || {}),
        tabId,
        reason: meta.reason || config?.reason || `${key}-active-session`
      };
      return ensureSession(getSession(tabId, nextMeta, { create: config?.create !== false }));
    }
    if(projectedSession && projectedMatchesWorkspace){
      return projectedSession;
    }
    return null;
  };

  namespace.isOwnerActiveForComponent = function isOwnerActiveForComponent(owner = null, componentKey = '', component = null, activeSession = null, options = {}){
    const key = normalizeLifecycleTabId(componentKey || component?.__componentKey || options?.componentKey || '');
    const ownerTabId = normalizeLifecycleTabId(
      owner?.tabId
      || owner?.session?.tabId
      || namespace.resolveOwnedObjectTabId(owner, key, options)
      || ''
    );
    if(!ownerTabId){
      return options.allowMissingOwner !== false;
    }
    const activeTabId = namespace.resolveActiveComponentTabId(key, component, activeSession, options);
    return !!activeTabId && ownerTabId === activeTabId;
  };

  namespace.ownedObjectBelongsToSession = function ownedObjectBelongsToSession(owner = null, session = null, componentKey = '', options = {}){
    const tabId = normalizeLifecycleTabId(session?.tabId || options.tabId || '');
    if(!owner || !tabId){
      return false;
    }
    const ownerTabId = namespace.resolveOwnedObjectTabId(owner, componentKey, options);
    return !!ownerTabId && ownerTabId === tabId;
  };

  namespace.markOwnedObject = function markOwnedObject(owner = null, componentKey = '', tabLike = null, options = {}){
    if(!owner || typeof owner !== 'object'){
      return owner;
    }
    const tabId = normalizeLifecycleTabId(tabLike?.id || tabLike || options.tabId || '');
    if(!tabId){
      return owner;
    }
    const key = normalizeLifecycleTabId(componentKey);
    if(key){
      owner[`__${key}TabId`] = tabId;
    }
    owner.__workspaceTabId = tabId;
    owner.__ownerTabId = tabId;
    if(options.graphitix !== false){
      owner.__graphitixTabId = tabId;
    }
    return owner;
  };


  namespace.ensureOwnedDataViewsManager = function ensureOwnedDataViewsManager(config = {}){
    const hotInstance = config?.hotInstance || null;
    const componentKey = normalizeLifecycleTabId(config?.componentKey || '');
    if(!hotInstance || typeof hotInstance.getData !== 'function' || !componentKey){
      return null;
    }
    if(typeof global.Shared?.dataViews?.createManager !== 'function'){
      return null;
    }
    const managerField = String(config?.managerField || `__${componentKey}DataViewsManager`).trim();
    if(!managerField){
      return null;
    }
    const ownerTabId = normalizeLifecycleTabId(config?.ownerTabId || namespace.resolveOwnedObjectTabId(hotInstance, componentKey) || '');
    if(ownerTabId){
      namespace.markOwnedObject(hotInstance, componentKey, ownerTabId);
    }
    const runtimeKey = config?.runtimeKey == null ? '' : String(config.runtimeKey);
    const runtimeKeyField = String(config?.runtimeKeyField || (runtimeKey ? `__${componentKey}RuntimeKey` : '')).trim();
    const existingManager = hotInstance[managerField] || null;
    if(existingManager && runtimeKey && runtimeKeyField && existingManager[runtimeKeyField] !== runtimeKey){
      existingManager.unmount?.();
      hotInstance[managerField] = null;
    }
    let created = false;
    if(!hotInstance[managerField]){
      const createOptions = config?.createOptions && typeof config.createOptions === 'object'
        ? { ...config.createOptions }
        : {};
      if(!createOptions.componentKey){
        createOptions.componentKey = componentKey;
      }
      if(!Object.prototype.hasOwnProperty.call(createOptions, 'initialData')){
        createOptions.initialData = hotInstance.getData() || [];
      }
      hotInstance[managerField] = global.Shared.dataViews.createManager({ ...createOptions, ownerTable: hotInstance });
      created = true;
    }
    const manager = hotInstance[managerField] || null;
    if(!manager){
      return null;
    }
    if(ownerTabId){
      namespace.markOwnedObject(manager, componentKey, ownerTabId);
    }
    manager.hot = manager.hot || hotInstance;
    if(runtimeKey && runtimeKeyField){
      manager[runtimeKeyField] = runtimeKey;
    }
    if(config?.hostContainerField && config?.container){
      hotInstance[config.hostContainerField] = config.container;
    }
    if(created && typeof config?.onCreated === 'function'){
      config.onCreated(manager, { hotInstance, componentKey, ownerTabId });
    }
    const wrapper = config?.wrapper || null;
    const tableContainer = config?.container || null;
    if(wrapper && tableContainer){
      manager.mount?.({ wrapper, tableContainer });
      manager.refresh?.();
      if(config?.markWrapperOwner !== false){
        wrapper.__dataViewsOwner = manager;
      }
    }
    if(typeof config?.onReady === 'function'){
      config.onReady(manager, { hotInstance, componentKey, ownerTabId, created });
    }
    return manager;
  };


  namespace.refreshOwnedDataViewsManagerFromHot = function refreshOwnedDataViewsManagerFromHot(config = {}){
    const hotInstance = config?.hotInstance || null;
    if(!hotInstance || typeof hotInstance.getData !== 'function'){
      return null;
    }
    if(Shared.dataViews?.isTableProjectionActive?.(hotInstance)){
      return config?.manager || null;
    }
    const componentKey = normalizeLifecycleTabId(config?.componentKey || '');
    const managerField = String(config?.managerField || (componentKey ? `__${componentKey}DataViewsManager` : '')).trim();
    let manager = config?.manager || (managerField ? hotInstance[managerField] : null) || null;
    const session = config?.session || null;
    if(manager && session && typeof config?.belongsToSession === 'function' && !config.belongsToSession(manager, session)){
      manager = null;
    }
    if(!manager){
      return null;
    }
    manager.updateActiveData?.(Shared.hot.readDataViewsInputMatrix(hotInstance));
    const updateExclusions = manager.updateActiveExclusions || manager.updateSharedExclusions;
    updateExclusions?.call(manager, hotInstance.exportExclusions?.() || null);
    manager.updateActiveFilters?.(hotInstance.exportFilters?.() || null);
    if(config?.refresh === true || config?.reason === 'afterLoadData'){
      manager.refresh?.();
    }
    return manager;
  };


  function defaultNotesControlIsUsable(control = null){
    return !!(control
      && typeof control === 'object'
      && control.root
      && control.root.isConnected
      && typeof control.setValue === 'function'
      && typeof control.setOpen === 'function');
  }

  function notesControlBelongsToContext(control = null, config = {}){
    if(!defaultNotesControlIsUsable(control)){
      return false;
    }
    const container = config?.container || null;
    const controlRoot = control.root || null;
    if(container && controlRoot !== container && !container.contains?.(controlRoot)){
      return false;
    }
    const componentKey = normalizeLifecycleTabId(config?.componentKey || '');
    const ownerTabId = normalizeLifecycleTabId(config?.ownerTabId || '');
    const currentOwnerTabId = normalizeLifecycleTabId(namespace.resolveOwnedObjectTabId(control, componentKey) || '');
    if(ownerTabId && currentOwnerTabId && currentOwnerTabId !== ownerTabId){
      return false;
    }
    return true;
  }
  namespace.notesControlBelongsToContext = notesControlBelongsToContext;

  function markOwnedNotesControl(control = null, componentKey = '', ownerTabId = ''){
    if(!control || typeof control !== 'object' || !ownerTabId){
      return control;
    }
    namespace.markOwnedObject(control, componentKey, ownerTabId);
    namespace.markOwnedObject(control.root, componentKey, ownerTabId);
    namespace.markOwnedObject(control.details, componentKey, ownerTabId);
    namespace.markOwnedObject(control.editor, componentKey, ownerTabId);
    return control;
  }

  namespace.ensureOwnedNotesControl = function ensureOwnedNotesControl(config = {}){
    const componentKey = normalizeLifecycleTabId(config?.componentKey || '');
    const container = config?.container || null;
    const notesState = config?.notesState && typeof config.notesState === 'object' ? config.notesState : null;
    const currentControl = config?.control || notesState?.control || null;
    const ownerTabId = normalizeLifecycleTabId(config?.ownerTabId || config?.session?.tabId || '');
    const debugLog = typeof config?.debugLog === 'function' ? config.debugLog : null;

    if(!container){
      debugLog?.(config?.missingContainerMessage || `Debug: ${componentKey || 'component'} notes mount skipped`, { reason: 'missing-container' });
      return null;
    }

    const helper = global.Shared?.notes || null;
    if(!helper || typeof helper.mountFoldable !== 'function'){
      console.warn(config?.unavailableMessage || `${componentKey || 'component'} notes helper unavailable`, { hasSharedNotes: !!helper });
      return null;
    }

    const canUseControl = typeof config?.canUseControl === 'function'
      ? config.canUseControl
      : null;
    const baseControlUsable = notesControlBelongsToContext(currentControl, {
      container,
      componentKey,
      ownerTabId
    });
    if(baseControlUsable && (!canUseControl || canUseControl(currentControl))){
      markOwnedNotesControl(currentControl, componentKey, ownerTabId);
      if(typeof config?.applyToControl === 'function'){
        config.applyToControl(currentControl, notesState);
      }else{
        currentControl.setValue?.(notesState?.text || '');
        currentControl.setOpen?.(!!notesState?.open);
      }
      if(notesState){
        notesState.control = currentControl;
      }
      return currentControl;
    }

    const mountOptions = {
      ownerTabId,
      container,
      id: config?.id || (componentKey ? `${componentKey}-notes` : 'component-notes'),
      title: config?.title || 'Notes',
      placeholder: config?.placeholder || 'Write notes about the data being analyzed...',
      richText: config?.richText !== false,
      scopeId: config?.scopeId || componentKey || null,
      fontKey: config?.fontKey || 'notes',
      value: config?.value == null ? (notesState?.text || '') : String(config.value),
      open: config?.open == null ? !!notesState?.open : !!config.open,
      onChange: value => {
        if(typeof config?.onChange === 'function'){
          config.onChange(value);
        }
      },
      onToggle: open => {
        if(typeof config?.onToggle === 'function'){
          config.onToggle(!!open);
        }
      }
    };

    const control = helper.mountFoldable(mountOptions);
    markOwnedNotesControl(control, componentKey, ownerTabId);
    if(notesState){
      notesState.control = control || null;
    }
    if(typeof config?.onReady === 'function'){
      config.onReady(control, { componentKey, ownerTabId, container });
    }
    return control;
  };

  namespace.isResizePreviewDraw = function isResizePreviewDraw(options = {}){
    return options.reason === 'resize' && (options.resizePhase === 'start' || options.resizePhase === 'move');
  };

  namespace.resolveDrawCooldownMs = function resolveDrawCooldownMs(options = {}, config = {}){
    if(options.force || options.forceOverlay){
      return 0;
    }
    const isResizeLive = namespace.isResizePreviewDraw(options);
    if(options.viewOnly){
      if(isResizeLive){
        return Number.isFinite(Number(config.resizeLiveMs)) ? Math.max(0, Number(config.resizeLiveMs)) : 0;
      }
      const pointCount = Number(config.pointCount);
      const threshold = Number(config.pointThreshold);
      if(Number.isFinite(pointCount) && Number.isFinite(threshold) && pointCount >= threshold){
        return Number.isFinite(Number(config.largeViewMs)) ? Math.max(0, Number(config.largeViewMs)) : 50;
      }
      return Number.isFinite(Number(config.viewMs)) ? Math.max(0, Number(config.viewMs)) : 0;
    }
    return Number.isFinite(Number(config.defaultMs)) ? Math.max(0, Number(config.defaultMs)) : 80;
  };

  namespace.nowMs = function nowMs(){
    return (global.performance && typeof global.performance.now === 'function')
      ? global.performance.now()
      : Date.now();
  };

  namespace.scheduleDrawWithCooldown = function scheduleDrawWithCooldown(config = {}){
    const options = config.options && typeof config.options === 'object' ? config.options : {};
    const runtime = config.runtime && typeof config.runtime === 'object' ? config.runtime : {};
    const lastDrawAt = Number(runtime.lastDrawAt) || 0;
    const cooldownMs = Math.max(0, Number(config.cooldownMs) || 0);
    if(options.force || !lastDrawAt || cooldownMs <= 0){
      return false;
    }
    const elapsed = namespace.nowMs() - lastDrawAt;
    if(elapsed >= cooldownMs){
      return false;
    }
    const updateRuntime = typeof config.updateRuntime === 'function' ? config.updateRuntime : null;
    const getRuntime = typeof config.getRuntime === 'function' ? config.getRuntime : () => runtime;
    const run = typeof config.run === 'function' ? config.run : null;
    const scheduleTimeout = typeof config.scheduleTimeout === 'function' ? config.scheduleTimeout : null;
    if(!updateRuntime || !run || !scheduleTimeout){
      return false;
    }
    const mergeOptions = typeof config.mergeOptions === 'function' ? config.mergeOptions : namespace.mergeDrawOptions;
    updateRuntime(nextRuntime => {
      nextRuntime.pendingOptions = mergeOptions(nextRuntime.pendingOptions, options);
    });
    const latestRuntime = getRuntime() || runtime;
    if(latestRuntime.cooldownTimer == null || latestRuntime.cooldownTimer === false){
      const wait = Math.max(0, cooldownMs - elapsed);
      const timeoutLabel = config.timeoutLabel || 'draw-cooldown';
      const timer = scheduleTimeout(timeoutLabel, () => {
        let pending = null;
        let shouldRun = true;
        updateRuntime(nextRuntime => {
          nextRuntime.cooldownTimer = null;
          if(typeof config.isCurrent === 'function' && !config.isCurrent(nextRuntime)){
            nextRuntime.pendingOptions = null;
            shouldRun = false;
            return;
          }
          pending = nextRuntime.pendingOptions;
          nextRuntime.pendingOptions = null;
        });
        if(shouldRun){
          run(pending || options);
        }
      }, wait, options);
      if(timer == null || timer === false){
        let pending = null;
        updateRuntime(nextRuntime => {
          pending = nextRuntime.pendingOptions;
          nextRuntime.pendingOptions = null;
          nextRuntime.cooldownTimer = null;
        });
        run(pending || options);
        return true;
      }
      updateRuntime(nextRuntime => {
        nextRuntime.cooldownTimer = timer;
      });
    }
    return true;
  };

  namespace.runDrawWithOverlayPaintGate = function runDrawWithOverlayPaintGate(config = {}){
    const run = typeof config.run === 'function' ? config.run : null;
    if(!run){
      return false;
    }
    const overlayController = config.overlayController || null;
    const shouldDelay = !!(config.delayForOverlay && overlayController?.isActive?.());
    if(!shouldDelay){
      run();
      return true;
    }
    const component = config.component || null;
    const componentKey = String(config.componentKey || 'component');
    const reason = config.reason || config.options?.reason || 'draw';
    const tabId = config.tabId || config.options?.tabId || null;
    const debugLog = typeof config.debugLog === 'function' ? config.debugLog : null;
    const runAfterFrame = () => {
      debugLog?.(`Debug: ${componentKey} autoDraw deferred for overlay`, { reason });
      if(config.extraAnimationFrame === true){
        const raf = typeof global.requestAnimationFrame === 'function'
          ? global.requestAnimationFrame.bind(global)
          : cb => global.setTimeout(cb, 0);
        raf(run);
      }else{
        run();
      }
    };
    const scheduleFrame = typeof config.scheduleFrame === 'function'
      ? config.scheduleFrame
      : callback => namespace.scheduleComponentFrame?.(
        component,
        componentKey,
        { tabId, reason },
        callback,
        typeof config.onFrameStale === 'function' ? config.onFrameStale : null
      );
    const scheduled = scheduleFrame(runAfterFrame);
    if(scheduled == null || scheduled === false){
      debugLog?.(`Debug: ${componentKey} overlay defer fallback executed`, { reason, tabId });
      run();
    }
    return true;
  };

  namespace.createStructuralDrawOptions = function createStructuralDrawOptions(reason, options = {}){
    const source = options && typeof options === 'object' ? options : {};
    return {
      ...source,
      reason: String(reason || source.reason || 'structural-view-change'),
      renderImpact: 'structural',
      structural: true,
      forceOverlay: true,
      viewOnly: source.viewOnly === true,
      silentOverlay: false,
      userInitiated: source.userInitiated !== false
    };
  };

  function raceWithTimeout(value, ms){
    return new Promise((resolve, reject) => {
      if(typeof global.setTimeout !== 'function'){
        Promise.resolve(value).then(resolve, reject);
        return;
      }
      const timer = global.setTimeout(() => resolve({ timedOut: true }), Math.max(0, Number(ms) || 0));
      Promise.resolve(value).then(result => {
        global.clearTimeout(timer);
        resolve(result);
      }, error => {
        global.clearTimeout(timer);
        reject(error);
      });
    });
  }

  function waitForPublicationSignal(target, meta, timeoutMs){
    return new Promise(resolve => {
      let finished = false;
      let timer = null;
      let observer = null;
      const cleanups = [];
      const componentKey = meta.componentKey || target?.type || target?.componentKey || target?.__componentKey || null;
      const tabId = String(meta.tabId || meta.tab?.id || '').trim() || null;
      const finish = result => {
        if(finished){ return; }
        finished = true;
        if(timer != null){ global.clearTimeout(timer); }
        if(observer){ observer.disconnect(); }
        cleanups.forEach(cleanup => cleanup());
        resolve(result);
      };
      const check = () => {
        const publication = namespace.isPublicationSettled(target, { ...meta, componentKey, tabId });
        if(publication.ok){
          finish({ settled: true, publication });
        }
      };
      const unsubscribeLifecycle = namespace.onLifecycleEvent?.(event => {
        if(componentKey && event?.componentKey !== componentKey){ return; }
        if(tabId && event?.tabId && String(event.tabId) !== tabId){ return; }
        check();
      });
      if(typeof unsubscribeLifecycle === 'function') cleanups.push(unsubscribeLifecycle);
      const root = resolveSnapshotPublicationRoot(componentKey, { ...meta, tabId });
      if(root && typeof global.MutationObserver === 'function'){
        observer = new global.MutationObserver(check);
        observer.observe(root, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ['data-graph-frame-publication', 'aria-hidden']
        });
      }
      timer = global.setTimeout(() => finish({
        timedOut: true,
        publication: namespace.isPublicationSettled(target, { ...meta, componentKey, tabId })
      }), Math.max(0, Number(timeoutMs) || 0));
      let jobsSubscriptionReady = false;
      const unsubscribeJobs = Shared.jobs?.onChange?.(() => {
        if(jobsSubscriptionReady) check();
      });
      if(typeof unsubscribeJobs === 'function') cleanups.push(unsubscribeJobs);
      jobsSubscriptionReady = true;
      check();
    });
  }

  async function maybeAwait(value){
    if(value && typeof value.then === 'function'){
      return value;
    }
    return value;
  }

  function resolveSnapshotPublicationRoot(componentKey, meta = {}){
    if(meta?.root){
      return meta.root;
    }
    const tabLike = meta?.tab || meta?.tabId || null;
    return Shared.workspaceTabs?.getMountedRoot?.(tabLike, componentKey || null)
      || Shared.workspaceTabs?.getSessionRecord?.(tabLike, componentKey || null)?.dom?.root
      || null;
  }

  namespace.isPublicationSettled = function isPublicationSettled(target, meta = {}){
    const componentKey = meta.componentKey || target?.type || target?.componentKey || target?.__componentKey || null;
    const tabId = String(meta.tabId || meta.tab?.id || '').trim() || null;
    let idle = true;
    let idleError = null;
    if(target && typeof target.isIdleForSnapshot === 'function'){
      try{
        const value = target.isIdleForSnapshot({ ...meta, componentKey, tabId });
        idle = !(value && typeof value.then === 'function') && value === true;
        if(value && typeof value.then === 'function'){
          idleError = 'async-idle-predicate';
        }
      }catch(err){
        idle = false;
        idleError = err?.message || String(err);
      }
    }
    // A component's local idle flag covers its own transient state, not the
    // asynchronous publication which follows an accepted draw. In particular,
    // the frame may be committed before descriptive reports and owner state.
    // Use the same exact-owner attempt receipt as render-cache admission.
    const owner = resolveDrawAttemptOwner(componentKey,tabId);
    const attempt = owner && ownerDrawAttempts.get(owner.tab);
    const publishing = !!attempt && attempt.status === 'pending'
      && matchesDrawOwner(attempt.receipt,owner);
    const queued = !!tabId && target?.__asyncScope?.snapshot?.(tabId)?.idle === false;
    idle = idle && !publishing && !queued;
    const root = resolveSnapshotPublicationRoot(componentKey, { ...meta, tabId });
    let staged = false;
    try{
      staged = Shared.framePublication?.hasStaged?.({
        root,
        component: componentKey,
        tabId
      }) === true;
    }catch(err){
      staged = true;
      idleError = idleError || err?.message || String(err);
    }
    return {
      ok: idle && !staged,
      componentKey,
      tabId,
      idle,
      staged,
      idleError,
      root
    };
  };

  namespace.awaitReadyForSnapshot = async function awaitReadyForSnapshot(target, meta = {}){
    const componentKey = meta.componentKey || target?.type || target?.componentKey || target?.__componentKey || null;
    const timeoutMs = Number.isFinite(Number(meta.timeoutMs)) ? Math.max(100, Number(meta.timeoutMs)) : DEFAULT_SNAPSHOT_TIMEOUT_MS;
    const settleFrames = Number.isFinite(Number(meta.settleFrames)) ? Math.max(0, Number(meta.settleFrames)) : DEFAULT_SETTLE_FRAMES;
    const startedAt = Date.now();
    const deadline = startedAt + timeoutMs;
    const tabId = meta.tabId || meta.tab?.id || null;
    const failure = (reason, details = {}) => {
      const elapsedMs = Date.now() - startedAt;
      warn('Debug: component snapshot readiness rejected', {
        componentKey,
        tabId,
        reason,
        elapsedMs,
        timeoutMs,
        ...details
      });
      return { ok: false, componentKey, tabId, reason, elapsedMs, ...details };
    };
    const waitUntilPublicationSettled = async () => {
      let last = namespace.isPublicationSettled(target, { ...meta, componentKey, tabId });
      while(!last.ok && Date.now() < deadline){
        const signal = await waitForPublicationSignal(
          target,
          { ...meta, componentKey, tabId },
          Math.max(1, deadline - Date.now())
        );
        last = signal?.publication || namespace.isPublicationSettled(target, { ...meta, componentKey, tabId });
        if(signal?.timedOut){ break; }
      }
      return last;
    };
    try{
      if(target && typeof target.whenIdle === 'function'){
        const remaining = Math.max(1, deadline - Date.now());
        const idleResult = await raceWithTimeout(
          maybeAwait(target.whenIdle({ ...meta, componentKey, tabId })),
          remaining
        );
        if(idleResult?.timedOut){
          return failure('idle-timeout');
        }
        if(idleResult && typeof idleResult === 'object' && idleResult.ok === false){
          return failure(idleResult.reason || 'idle-rejected', { idleResult });
        }
      }

      const settledBeforeFrames = await waitUntilPublicationSettled();
      if(!settledBeforeFrames.ok){
        return failure(settledBeforeFrames.staged ? 'frame-publication-pending' : 'component-not-idle', {
          staged: settledBeforeFrames.staged,
          idle: settledBeforeFrames.idle,
          idleError: settledBeforeFrames.idleError || null
        });
      }

      const settleResult = settleFrames > 0
        ? await raceWithTimeout(
          namespace.waitForAnimationFrames(settleFrames).then(() => ({ timedOut: false })),
          Math.max(1, deadline - Date.now())
        )
        : { timedOut: false };
      if(settleResult?.timedOut){
        return failure('settle-timeout');
      }
      const settledAfterFrames = await waitUntilPublicationSettled();
      if(!settledAfterFrames.ok){
        return failure(settledAfterFrames.staged ? 'frame-publication-pending' : 'component-not-idle', {
          staged: settledAfterFrames.staged,
          idle: settledAfterFrames.idle,
          idleError: settledAfterFrames.idleError || null
        });
      }

      debug('Debug: component ready for snapshot', {
        componentKey,
        tabId,
        elapsedMs: Date.now() - startedAt,
        reason: meta.reason || 'snapshot'
      });
      return { ok: true, componentKey, tabId, elapsedMs: Date.now() - startedAt };
    }catch(err){
      warn('Debug: component awaitReadyForSnapshot failed', {
        componentKey,
        tabId,
        reason: meta.reason || 'snapshot',
        err: err?.message || String(err)
      });
      return { ok: false, componentKey, tabId, reason: 'snapshot-readiness-error', error: err?.message || String(err) };
    }
  };

  function getWrapper(meta){
    return meta?.renderCache && typeof meta.renderCache === 'object' ? meta.renderCache : null;
  }

  function getGraphicPayload(cache){
    if(!cache || typeof cache !== 'object'){
      return null;
    }
    const graphicKey = typeof cache?.__graphitixRenderCache?.graphicKey === 'string'
      ? cache.__graphitixRenderCache.graphicKey
      : null;
    return (graphicKey && cache[graphicKey]) || cache.plot || cache.preview || cache.graph || cache.svg || cache.stage || cache.renderState || null;
  }

  function textHasMeaningfulMarkup(text, options = {}){
    const markup = String(text || '');
    if(!markup.trim()){
      return false;
    }
    if(options.markupPattern instanceof RegExp){
      return options.markupPattern.test(markup);
    }
    return /<(svg|canvas|path|circle|rect|line|polyline|polygon|g|text|table|div)\b/i.test(markup);
  }

  function payloadHasRenderableContent(payload, options = {}){
    if(!payload || typeof payload !== 'object'){
      return false;
    }
    if(payload.__graphitixKind === 'fragment-payload' && Array.isArray(payload.nodes)){
      return payload.nodes.some(node => textHasMeaningfulMarkup(node?.markup, options));
    }
    const fragment = payload.fragment || null;
    if(fragment){
      if(typeof fragment.querySelector === 'function'){
        const selectors = Array.isArray(options.selectors) && options.selectors.length
          ? options.selectors
          : ['svg', 'canvas', 'table', '.plotly', '.chart', '[data-render-cache-node]'];
        if(selectors.some(selector => {
          try{ return !!fragment.querySelector(selector); }
          catch(_err){ return false; }
        })){
          return true;
        }
      }
      if(Number(fragment.childNodes?.length || 0) > 0){
        return true;
      }
    }
    if(Number(payload.count) > 0){
      return true;
    }
    if(typeof payload.markup === 'string' || typeof payload.html === 'string' || typeof payload.svg === 'string'){
      return textHasMeaningfulMarkup(payload.markup || payload.html || payload.svg, options);
    }
    return false;
  }

  function createCanvasBitmapImage(sourceCanvas, cloneCanvas){
    if(!sourceCanvas || !cloneCanvas || typeof sourceCanvas.toDataURL !== 'function'){
      return null;
    }
    let dataUrl = '';
    try{
      dataUrl = String(sourceCanvas.toDataURL('image/png') || '').trim();
    }catch(_err){
      return null;
    }
    if(!dataUrl){
      return null;
    }
    const doc = cloneCanvas.ownerDocument || global.document;
    if(!doc || typeof doc.createElementNS !== 'function'){
      return null;
    }
    const image = doc.createElementNS('http://www.w3.org/1999/xhtml', 'img');
    for(const attribute of Array.from(cloneCanvas.attributes || [])){
      if(attribute.name === 'data-graphitix-render-cache-canvas-restored'
        || attribute.name === 'data-graphitix-render-cache-canvas-pending-hydration'){
        continue;
      }
      try{
        image.setAttributeNS(attribute.namespaceURI || null, attribute.name, attribute.value);
      }catch(_err){
        image.setAttribute(attribute.name, attribute.value);
      }
    }
    image.setAttribute('src', dataUrl);
    image.setAttribute('data-graphitix-render-cache-canvas-bitmap', 'true');
    image.style.pointerEvents = cloneCanvas.style?.pointerEvents || 'none';
    return image;
  }

  function replaceCanvasCloneWithBitmapImage(sourceCanvas, cloneCanvas){
    const image = createCanvasBitmapImage(sourceCanvas, cloneCanvas);
    if(!image || !cloneCanvas?.parentNode){
      return false;
    }
    cloneCanvas.parentNode.replaceChild(image, cloneCanvas);
    return true;
  }

  function copyCanvasBitmapsIntoSnapshot(sourceNode, cloneNode){
    const sourceCanvases = Array.from(sourceNode?.querySelectorAll?.('canvas') || []);
    const cloneCanvases = Array.from(cloneNode?.querySelectorAll?.('canvas') || []);
    if(sourceCanvases.length !== cloneCanvases.length){
      return false;
    }
    for(let index = 0; index < sourceCanvases.length; index += 1){
      if(!replaceCanvasCloneWithBitmapImage(sourceCanvases[index], cloneCanvases[index])){
        return false;
      }
    }
    return true;
  }

  namespace.snapshotCacheableChildren = function snapshotCacheableChildren(node, options = {}){
    if(!node){ return null; }
    const doc = node.ownerDocument || global.document;
    const fragment = doc?.createDocumentFragment?.() || null;
    if(!fragment){ return null; }
    const transientResizerSelector = '.resizer-options-control[open], .resizer-axeslength-control[open]';
    let count = 0;
    for(const child of Array.from(node.childNodes || [])){
      if(child?.nodeType === 1 && child.getAttribute?.('data-graph-frame-publication') === 'staged'){
        continue;
      }
      const clone = typeof child?.cloneNode === 'function' ? child.cloneNode(true) : null;
      if(!clone){
        return null;
      }
      if(clone.matches?.(transientResizerSelector)){
        clone.removeAttribute('open');
      }
      clone.querySelectorAll?.(transientResizerSelector).forEach(control => control.removeAttribute('open'));
      let snapshotNode = clone;
      if(options.copyCanvasBitmaps === true){
        const childTagName = String(child.tagName || '').toLowerCase();
        if(childTagName === 'canvas'){
          snapshotNode = createCanvasBitmapImage(child, clone);
          if(!snapshotNode){
            return null;
          }
        }else if(!copyCanvasBitmapsIntoSnapshot(child, clone)){
          return null;
        }
      }
      if(Shared.renderCacheSchema?.copySceneCapabilities
        && !Shared.renderCacheSchema.copySceneCapabilities(child,snapshotNode)) return null;
      fragment.appendChild(snapshotNode);
      count += 1;
    }
    return { fragment, count };
  };

  namespace.payloadHasRenderableContent = payloadHasRenderableContent;
  namespace.getGraphicPayload = getGraphicPayload;
  namespace.isGraphFrameLayoutAuthorityWrite = function isGraphFrameLayoutAuthorityWrite(options = {}){
    if(options.layoutAuthority === true || options.writeLayout === true || options.writeStyle === true){
      return true;
    }
    const reason = String(options.reason || '').toLowerCase();
    return !!(
      reason.includes('layout-apply')
      || reason.includes('apply-layout')
      || reason.includes('restore-layout')
      || reason.includes('manual-resize')
      || reason.includes('user-resize')
      || reason.includes('publication-style')
      || reason.includes('regression-size')
      || reason.includes('external-layout-authority')
    );
  };


  namespace.validateRenderCache = function validateRenderCache(cache, meta = {}, spec = {}){
    const componentKey = spec.componentKey || meta.type || meta.componentKey || null;
    const wrapper = getWrapper(meta);
    const tabId = String(meta.tabId || meta.tab?.id || '').trim() || null;
    const ownerTabId = wrapper?.tabId ? String(wrapper.tabId) : null;
    const ownerType = wrapper?.type ? String(wrapper.type) : null;
    const expectedType = componentKey ? String(componentKey) : null;
    const expectedPayloadSignature = meta.payloadSignature ?? meta.tab?.payloadSignature ?? null;
    const expectedLayoutSignature = meta.layoutSignature ?? meta.tab?.layoutSignature ?? null;
    const payloadSignature = wrapper?.payloadSignature ?? null;
    const layoutSignature = wrapper?.layoutSignature ?? null;
    let ok = true;
    let reason = null;
    if(!cache || typeof cache !== 'object'){
      ok = false;
      reason = 'missing-cache-object';
    }else if(ownerTabId && tabId && ownerTabId !== tabId){
      ok = false;
      reason = 'owner-tab-mismatch';
    }else if(ownerType && expectedType && ownerType !== expectedType){
      ok = false;
      reason = 'owner-type-mismatch';
    }else if(payloadSignature !== null && expectedPayloadSignature !== null && payloadSignature !== expectedPayloadSignature){
      ok = false;
      reason = 'payload-signature-mismatch';
    }else if(layoutSignature !== null && expectedLayoutSignature !== null && layoutSignature !== expectedLayoutSignature && meta?.renderCache?.archiveBacked !== true){
      ok = false;
      reason = 'layout-signature-mismatch';
    }
    const graphicPayload = getGraphicPayload(cache);
    let graphOk = payloadHasRenderableContent(graphicPayload, spec.graph || spec);
    const requiredSections = Array.isArray(spec.requiredSections) ? spec.requiredSections : [];
    const missingSections = requiredSections.filter(key => !payloadHasRenderableContent(cache?.[key], spec.sections?.[key] || {}));
    const graphFallbackSections = Array.isArray(spec.graphFallbackSections)
      ? spec.graphFallbackSections.filter(key => typeof key === 'string' && key.trim())
      : [];
    const graphFallbackRenderable = graphFallbackSections.filter(key => payloadHasRenderableContent(cache?.[key], spec.sections?.[key] || {}));
    const usedGraphFallback = !!(!graphOk && graphFallbackRenderable.length);
    if(usedGraphFallback){
      graphOk = true;
    }
    if(ok && spec.requireGraph !== false && !graphOk){
      ok = false;
      reason = 'missing-graph-cache';
    }else if(ok && missingSections.length){
      ok = false;
      reason = `missing-section:${missingSections.join(',')}`;
    }
    const sectionCounts = {};
    if(cache && typeof cache === 'object'){
      Object.keys(cache).forEach(key => {
        const value = cache[key];
        if(value && typeof value === 'object'){
          sectionCounts[key] = Number(value.count || value.nodes?.length || value.fragment?.childNodes?.length || 0);
        }
      });
    }
    if(!ok){
      debug('Debug: component render cache validation rejected', {
        componentKey,
        tabId,
        reason,
        ownerTabId,
        ownerType,
        graphOk,
        graphFallbackSections,
        graphFallbackRenderable,
        missingSections,
        sectionCounts
      });
      return false;
    }
    debug('Debug: component render cache validation accepted', {
      componentKey,
      tabId,
      graphOk,
      graphFallbackUsed: usedGraphFallback,
      graphFallbackSections,
      graphFallbackRenderable,
      sectionCounts,
      reason: meta.reason || 'render-cache-validate'
    });
    return true;
  };

  function extractTabId(tabLike, meta = {}){
    return (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || meta?.tabId || null;
  }



  const restoreTransactionStack = namespace.__restoreTransactionStack || [];
  namespace.__restoreTransactionStack = restoreTransactionStack;

  function normalizeLifecycleComponentKey(value){
    return String(value || '').trim();
  }

  namespace.beginRestoreTransaction = function beginRestoreTransaction(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || meta.tab?.type || 'component');
    const tabId = requireExplicitTabId(meta, 'restore-transaction', key);
    if(!tabId){
      return function endMissingRestoreTransaction(){ return false; };
    }
    const token = {
      componentKey: key,
      tabId,
      reason: meta.reason || 'restore-transaction',
      startedAt: Date.now(),
      suppressDraw: meta.suppressDraw === true,
      suppressAutoDraw: meta.suppressAutoDraw === true || meta.suppressDraw === true,
      suppressResizeDraw: meta.suppressResizeDraw === true || meta.suppressDraw === true,
      suppressStatsRecompute: meta.suppressStatsRecompute === true || meta.suppressDraw === true,
      suppressAutosize: meta.suppressAutosize !== false,
      passiveControls: meta.passiveControls !== false,
    };
    restoreTransactionStack.push(token);
    debug('Debug: lifecycle restore transaction started', token);
    let closed = false;
    return function endRestoreTransaction(extra = {}){
      if(closed){ return false; }
      closed = true;
      const idx = restoreTransactionStack.lastIndexOf(token);
      if(idx >= 0){ restoreTransactionStack.splice(idx, 1); }
      debug('Debug: lifecycle restore transaction ended', {
        componentKey: key,
        tabId,
        reason: extra.reason || token.reason,
        elapsedMs: Date.now() - token.startedAt
      });
      return true;
    };
  };

  namespace.getRestoreTransaction = function getRestoreTransaction(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || meta.tab?.type || '');
    const tabId = resolveExplicitTabIdFromMeta(meta);
    if(!tabId){
      return null;
    }
    for(let i = restoreTransactionStack.length - 1; i >= 0; i -= 1){
      const entry = restoreTransactionStack[i];
      if(key && entry.componentKey && entry.componentKey !== key){ continue; }
      if(tabId && entry.tabId && entry.tabId !== tabId){ continue; }
      return entry;
    }
    return null;
  };

  namespace.isRestoreTransactionActive = function isRestoreTransactionActive(componentKey, meta = {}){
    return !!namespace.getRestoreTransaction(componentKey, meta);
  };

  namespace.withRestoreTransaction = function withRestoreTransaction(componentKey, meta, fn){
    const end = namespace.beginRestoreTransaction(componentKey, meta || {});
    try{
      const result = typeof fn === 'function' ? fn() : undefined;
      if(result && typeof result.then === 'function'){
        return result.finally(() => end({ reason: meta?.reason || 'restore-transaction-async' }));
      }
      end({ reason: meta?.reason || 'restore-transaction' });
      return result;
    }catch(err){
      end({ reason: `${meta?.reason || 'restore-transaction'}:error` });
      throw err;
    }
  };

  namespace.derivedCache = namespace.derivedCache || {};
  namespace.derivedCache.create = function createDerivedCache(componentKey, spec = {}){
    const key = normalizeLifecycleComponentKey(componentKey || spec.componentKey || 'component');
    const values = new Map();
    function normalizeSignature(signature){
      return String(signature == null ? '' : signature);
    }
    return {
      componentKey: key,
      serializable: spec.serializable === true,
      get(signature){
        return values.get(normalizeSignature(signature)) || null;
      },
      set(signature, value){
        const sig = normalizeSignature(signature);
        if(!sig){ return null; }
        values.set(sig, value);
        debug('Debug: derived cache stored', { componentKey: key, signature: sig, size: values.size });
        return value;
      },
      getOrBuild(signature, builder, meta = {}){
        const sig = normalizeSignature(signature);
        if(sig && values.has(sig)){
          debug('Debug: derived cache hit', { componentKey: key, signature: sig, reason: meta.reason || null });
          return values.get(sig);
        }
        const value = typeof builder === 'function' ? builder() : null;
        if(sig && value != null){ values.set(sig, value); }
        debug('Debug: derived cache built', { componentKey: key, signature: sig, reason: meta.reason || null, cached: sig ? values.has(sig) : false });
        return value;
      },
      clear(reason = 'clear'){
        const size = values.size;
        values.clear();
        debug('Debug: derived cache cleared', { componentKey: key, size, reason });
        return size;
      },
      snapshot(){
        return { componentKey: key, serializable: spec.serializable === true, size: values.size };
      }
    };
  };



  const lifecycleEventLog = namespace.__eventLog || [];
  namespace.__eventLog = lifecycleEventLog;
  const lifecycleEventListeners = namespace.__eventListeners || new Set();
  namespace.__eventListeners = lifecycleEventListeners;
  namespace.onLifecycleEvent = function onLifecycleEvent(listener){
    if(typeof listener !== 'function'){
      return () => {};
    }
    lifecycleEventListeners.add(listener);
    return function unsubscribeLifecycleEvent(){
      lifecycleEventListeners.delete(listener);
    };
  };
  namespace.emitLifecycleEvent = function emitLifecycleEvent(event = {}){
    const normalized = {
      index: Number(namespace.__eventSeq = (Number(namespace.__eventSeq) || 0) + 1),
      at: Date.now(),
      componentKey: normalizeLifecycleComponentKey(event.componentKey || event.type || event.component || ''),
      type: normalizeLifecycleComponentKey(event.type || event.componentKey || event.component || ''),
      tabId: event.tabId || event.workspaceTabId || event.tab?.id || null,
      action: event.action || event.kind || 'event',
      reason: event.reason || null,
      phase: event.phase || null,
      details: event.details || null
    };
    lifecycleEventLog.push(normalized);
    if(lifecycleEventLog.length > 10000){
      lifecycleEventLog.splice(0, lifecycleEventLog.length - 10000);
    }
    if(isDebugEnabled()){
      console.debug('Debug: lifecycle event', normalized);
    }
    lifecycleEventListeners.forEach(listener => {
      try {
        listener(normalized);
      } catch (err) {
        warn('Debug: lifecycle event listener error', { message: err?.message || String(err) });
      }
    });
    if(typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function'){
      try {
        global.dispatchEvent(new global.CustomEvent('graphitix:lifecycle-event', {
          detail: normalized
        }));
      } catch (err) {
        warn('Debug: lifecycle event dispatch failed', { message: err?.message || String(err) });
      }
    }
    return normalized;
  };
  // A draw attempt is not a workspace initialization. Track the newest
  // attempt for the exact tab object, independently of its canonical payload
  // and layout certificate. Component renderers still own scene admission.
  const ownerDrawAttempts = new WeakMap();
  const trackedDrawSettlements = new WeakSet();
  let ownerDrawSequence = 0;

  function resolveDrawAttemptOwner(componentKey, tabId){
    const session = global.Main?.session;
    const workspace = session?.workspaceState;
    const tab = workspace?.tabs?.find(item => item.id === tabId && item.type === componentKey);
    if(!tab || workspace.activeTabId !== tab.id) return null;
    const record = Shared.workspaceTabs?.getSessionRecord?.(tab, componentKey) || null;
    const datasetId = tab.datasetId || null;
    return { workspace, tab, record, generation: record?.generation ?? null,
      documentGeneration: workspace.documentGeneration, workRevision: getComponentWorkRevision(tab),
      datasetId, datasetRevision: datasetId ? session.linkedDatasetStore?.get(datasetId)?.revision : null };
  }

  function matchesDrawOwner(receipt, owner){
    return !!owner && owner.workspace === receipt.workspace
      && owner.tab === receipt.tab && owner.record === receipt.record
      && owner.generation === receipt.generation && owner.documentGeneration === receipt.documentGeneration
      && owner.datasetId === receipt.datasetId
      && (!receipt.datasetId || (Number.isSafeInteger(receipt.datasetRevision) && owner.datasetRevision === receipt.datasetRevision));
  }

  function readDrawRetainedEndpoint(tab, target){
    const { frame, plot } = target || {};
    if(!frame?.isConnected || !plot?.isConnected || !frame.contains(plot)) return null;
    return { payload: tab.payload, payloadVersion: tab.payloadVersion, payloadSignature: tab.payloadSignature,
      layout: tab.layoutState, layoutVersion: tab.layoutVersion, layoutSignature: tab.layoutSignature,
      frameMarkup: frame.outerHTML, nodes: Array.from(plot.childNodes) };
  }

  namespace.beginOwnerDrawPublication = function beginOwnerDrawPublication(componentKey, tabId, retainedTarget = null){
    const owner = resolveDrawAttemptOwner(componentKey, tabId);
    if(!owner) return null;
    const prior = ownerDrawAttempts.get(owner.tab);
    const graphHiddenAtStart = namespace.isGraphHidden(componentKey, { tabId: owner.tab.id }) === true;
    const receipt = Object.freeze({ ...owner, componentKey, id: ++ownerDrawSequence, graphHiddenAtStart });
    const retained = retainedTarget && prior?.status === namespace.DRAW_OUTCOME.COMPLETE
      && matchesDrawOwner(prior.receipt, owner) && prior.revision === owner.workRevision
      ? readDrawRetainedEndpoint(owner.tab, retainedTarget) : null;
    ownerDrawAttempts.set(owner.tab, { receipt, status: 'pending', revision: owner.workRevision,
      retained, retainedTarget, hiddenSuppressed: graphHiddenAtStart });
    return receipt;
  };

  namespace.isCurrentOwnerDrawPublication = function isCurrentOwnerDrawPublication(receipt, tab){
    if(!receipt || receipt.tab !== tab) return false;
    const latest = ownerDrawAttempts.get(tab);
    const owner = resolveDrawAttemptOwner(receipt.componentKey, tab.id);
    return latest?.receipt === receipt && latest.status === 'pending'
      && matchesDrawOwner(receipt, owner) && owner.workRevision === receipt.workRevision;
  };

  // A hidden Graph panel owns no live paint. Draws may still compute analysis
  // and update the Statistics panel, but they must never certify a figure
  // publication until the Graph panel is visible again.
  namespace.isGraphHidden = function isGraphHidden(componentKey, meta = {}){
    const session = global.Main?.session || null;
    if(!session || typeof session.readPanelVisibility !== 'function') return false;
    const tabId = String(meta.tabId || meta.workspaceTabId || meta.tab?.id || '').trim();
    if(!tabId) return false;
    const tabs = session.workspaceState?.tabs;
    if(!Array.isArray(tabs)) return false;
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.component || meta.type || '');
    const tab = tabs.find(item => item && item.id === tabId && (!key || item.type === key));
    return !!tab && session.readPanelVisibility(tab)?.graph === false;
  };

  namespace.markOwnerDrawGraphHidden = function markOwnerDrawGraphHidden(componentKey, tabId){
    const owner = resolveDrawAttemptOwner(componentKey, tabId);
    if(!owner) return false;
    const latest = ownerDrawAttempts.get(owner.tab);
    if(!latest || latest.status !== 'pending' || !matchesDrawOwner(latest.receipt, owner)) return false;
    latest.hiddenSuppressed = true;
    return true;
  };

  namespace.settleOwnerDrawPublication = function settleOwnerDrawPublication(receipt, event, { presentation = null, retainPrevious = false } = {}){
    if(!receipt) return namespace.emitLifecycleEvent(event);
    const latest = ownerDrawAttempts.get(receipt.tab);
    const owner = resolveDrawAttemptOwner(receipt.componentKey, receipt.tab.id);
    const sameAttempt = latest?.receipt === receipt && latest.status === 'pending';
    const ownerCurrent = sameAttempt && matchesDrawOwner(receipt, owner);
    const transition = ownerCurrent && presentation
      && global.Main.session.consumeDrawPresentation?.(presentation, receipt) === true;
    const current = ownerCurrent && (owner.workRevision === receipt.workRevision || transition);
    const graphHiddenSuppressed = event.phase === namespace.DRAW_OUTCOME.COMPLETE
      && (receipt.graphHiddenAtStart === true
        || (sameAttempt && latest?.hiddenSuppressed === true)
        || namespace.isGraphHidden(receipt.componentKey, { tabId: receipt.tab.id }));
    const settledPhase = graphHiddenSuppressed ? namespace.DRAW_OUTCOME.CANCELLED : event.phase;
    let retained = false;
    if(current && retainPrevious && settledPhase === namespace.DRAW_OUTCOME.CANCELLED && latest.retained){
      const before = latest.retained;
      const after = readDrawRetainedEndpoint(owner.tab, latest.retainedTarget);
      retained = !!after && Object.keys(before).filter(key => key !== 'nodes').every(key => Object.is(before[key], after[key]))
        && before.nodes.length === after.nodes.length && before.nodes.every((node, i) => node === after.nodes[i]);
    }
    if(sameAttempt){
      latest.status = current ? (retained ? namespace.DRAW_OUTCOME.COMPLETE : settledPhase) : 'stale';
      latest.revision = owner?.workRevision;
      latest.retained = null;
      latest.retainedTarget = null;
    }
    const publication = Object.freeze({ id: receipt.id, current: !!current,
      accepted: !!current && settledPhase === namespace.DRAW_OUTCOME.COMPLETE,
      ...(graphHiddenSuppressed ? { graphHiddenSuppressed: true } : {}),
      ...(retained ? { retained: true } : {}) });
    trackedDrawSettlements.add(publication);
    if(publication.accepted){
      const root = Shared.workspaceTabs?.getMountedRoot?.(receipt.tab, receipt.componentKey);
      Shared.cartesianAxisPresentationControls?.projectPublishedBars?.(root, receipt.componentKey);
      Shared.graphPresentationToolbar?.projectPublishedLegendDimensions?.(root, receipt.componentKey);
      global.Components?.[receipt.componentKey]?.projectPublishedDimensions?.(root);
    }
    return namespace.emitLifecycleEvent({ ...event, phase: settledPhase, componentKey: receipt.componentKey,
      tabId: receipt.tab.id, details: { ...event.details, publication,
        ...(graphHiddenSuppressed ? { requestedPhase: event.phase } : {}) } });
  };

  namespace.isTrackedDrawSettlement = function isTrackedDrawSettlement(event){
    return trackedDrawSettlements.has(event?.details?.publication);
  };

  namespace.canReuseOwnerDrawPublication = function canReuseOwnerDrawPublication(tab){
    const latest = ownerDrawAttempts.get(tab);
    // A tab can be converted to another graph family; do not carry the
    // previous component's attempt into its new owner lifecycle.
    if(!latest || latest.receipt.componentKey !== tab.type) return true;
    const workspace = global.Main?.session?.workspaceState;
    return latest.receipt.workspace === workspace && workspace?.tabs?.includes(tab)
      && latest.receipt.documentGeneration === workspace.documentGeneration
      && latest.status === namespace.DRAW_OUTCOME.COMPLETE;
  };

  // Called only after the existing cache owner/provenance checks and actual
  // scene restoration have succeeded, never merely on activation completion.
  namespace.acceptRestoredOwnerDrawPublication = function acceptRestoredOwnerDrawPublication(tab){
    const latest = ownerDrawAttempts.get(tab);
    if(!latest) return true;
    const owner = resolveDrawAttemptOwner(tab.type, tab.id);
    if(!owner || owner.tab !== tab) return false;
    const receipt = Object.freeze({ ...owner, componentKey: tab.type, id: ++ownerDrawSequence });
    ownerDrawAttempts.set(tab, { receipt, status: namespace.DRAW_OUTCOME.COMPLETE, revision: owner.workRevision });
    return true;
  };

  namespace.getLifecycleEvents = function getLifecycleEvents(cursor = 0){
    return lifecycleEventLog.slice(Math.max(0, Number(cursor) || 0));
  };
  namespace.getLifecycleEventCursor = function getLifecycleEventCursor(){
    return lifecycleEventLog.length;
  };
  namespace.waitForLifecycleEvent = function waitForLifecycleEvent(criteria = {}){
    const source = criteria && typeof criteria === 'object' ? criteria : {};
    const componentKey = normalizeLifecycleComponentKey(source.componentKey || source.type || source.component || '');
    const tabId = String(source.tabId || source.workspaceTabId || source.tab?.id || '').trim();
    const actions = new Set(
      (Array.isArray(source.actions) ? source.actions : [source.action])
        .filter(Boolean)
        .map(action => String(action))
    );
    const afterCursor = Math.max(0, Number(source.afterCursor) || 0);
    const predicate = typeof source.predicate === 'function' ? source.predicate : null;
    const timeoutMs = Number.isFinite(Number(source.timeoutMs))
      ? Math.max(1, Number(source.timeoutMs))
      : 30000;
    const matches = event => {
      if(componentKey && event.componentKey !== componentKey){ return false; }
      if(tabId && String(event.tabId || '') !== tabId){ return false; }
      if(actions.size && !actions.has(String(event.action || ''))){ return false; }
      return !predicate || predicate(event) === true;
    };
    const existing = lifecycleEventLog.slice(afterCursor).find(matches);
    if(existing){
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const finish = (event, error) => {
        if(settled){ return; }
        settled = true;
        lifecycleEventListeners.delete(listener);
        if(timer != null && typeof global.clearTimeout === 'function'){
          global.clearTimeout(timer);
        }
        if(error){
          reject(error);
        }else{
          resolve(event);
        }
      };
      const listener = event => {
        if(matches(event)){
          finish(event, null);
        }
      };
      lifecycleEventListeners.add(listener);
      if(typeof global.setTimeout === 'function'){
        timer = global.setTimeout(() => {
          const label = [componentKey, tabId, Array.from(actions).join('|')].filter(Boolean).join(':') || 'lifecycle event';
          finish(null, new Error(`Timed out waiting for ${label}.`));
        }, timeoutMs);
      }
    });
  };

  const renderRestoreTransactionStack = namespace.__renderRestoreTransactionStack || [];
  namespace.__renderRestoreTransactionStack = renderRestoreTransactionStack;
  const postRestoreDrawSuppressions = namespace.__postRestoreDrawSuppressions || Object.create(null);
  namespace.__postRestoreDrawSuppressions = postRestoreDrawSuppressions;

  function buildSuppressionKey(componentKey, tabId){
    const key = normalizeLifecycleComponentKey(componentKey || 'component') || 'component';
    return `${key}::${tabId || '__missing__'}`;
  }

  function markPostRestoreDrawSuppression(componentKey, tabId, meta = {}){
    const resolvedTabId = String(tabId || '').trim() || requireExplicitTabId(meta, 'post-restore-draw-suppression', componentKey);
    if(!resolvedTabId){
      return null;
    }
    const key = buildSuppressionKey(componentKey, resolvedTabId);
    const delayMs = Number.isFinite(Number(meta.delayMs)) ? Math.max(0, Number(meta.delayMs)) : 1400;
    const count = Number.isFinite(Number(meta.count)) ? Math.max(0, Math.floor(Number(meta.count))) : 16;
    postRestoreDrawSuppressions[key] = {
      componentKey: normalizeLifecycleComponentKey(componentKey || 'component'),
      tabId: resolvedTabId,
      until: Date.now() + delayMs,
      count,
      reason: meta.reason || 'post-render-cache-restore'
    };
    namespace.emitLifecycleEvent({ componentKey, tabId: resolvedTabId, action: 'post-restore-draw-suppression-start', reason: meta.reason || 'post-render-cache-restore', details: { delayMs, count } });
    return postRestoreDrawSuppressions[key];
  }

  function consumePostRestoreSuppression(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || 'component');
    const tabId = resolveExplicitTabIdFromMeta(meta);
    if(!tabId){
      return null;
    }
    const candidates = [buildSuppressionKey(key, tabId)];
    const now = Date.now();
    for(const candidate of candidates){
      const entry = postRestoreDrawSuppressions[candidate];
      if(!entry){ continue; }
      const active = Number(entry.until) > now || Number(entry.count) > 0;
      if(!active){
        delete postRestoreDrawSuppressions[candidate];
        continue;
      }
      if(Number(entry.count) > 0){ entry.count -= 1; }
      if(Number(entry.count) <= 0 && Number(entry.until) <= now){
        delete postRestoreDrawSuppressions[candidate];
      }
      return entry;
    }
    return null;
  }

  namespace.markPostRestoreDrawSuppression = markPostRestoreDrawSuppression;
  namespace.clearPostRestoreDrawSuppression = function clearPostRestoreDrawSuppression(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || 'component');
    const tabId = requireExplicitTabId(meta, 'clear-post-restore-suppression', key);
    if(!tabId){
      return false;
    }
    delete postRestoreDrawSuppressions[buildSuppressionKey(key, tabId)];
    namespace.emitLifecycleEvent({ componentKey: key, tabId, action: 'post-restore-draw-suppression-cleared', reason: meta.reason || 'clear-post-restore-suppression' });
    return true;
  };

  function normalizeTransactionFlags(meta = {}){
    return {
      suppressDraw: meta.suppressDraw === true,
      suppressAutoDraw: meta.suppressAutoDraw === true || meta.suppressDraw === true,
      suppressResizeDraw: meta.suppressResizeDraw === true || meta.suppressDraw === true,
      suppressStatsRecompute: meta.suppressStatsRecompute === true || meta.suppressDraw === true,
      passiveControls: meta.passiveControls !== false,
      allowPostSuppress: meta.allowPostSuppress === true,
      allowExplicitUserDraw: meta.allowExplicitUserDraw === true,
      postSuppressMs: Number.isFinite(Number(meta.postSuppressMs)) ? Math.max(0, Number(meta.postSuppressMs)) : 1400,
      postSuppressCount: Number.isFinite(Number(meta.postSuppressCount)) ? Math.max(0, Math.floor(Number(meta.postSuppressCount))) : 16
    };
  }

  namespace.beginRenderCacheRestoreTransaction = function beginRenderCacheRestoreTransaction(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || meta.tab?.type || 'component');
    const tabId = requireExplicitTabId(meta, 'render-cache-restore-transaction', key);
    if(!tabId){
      return function endMissingRenderCacheRestoreTransaction(){ return false; };
    }
    const flags = normalizeTransactionFlags({ suppressDraw: true, suppressAutoDraw: true, suppressResizeDraw: true, suppressStatsRecompute: true, ...meta });
    const token = {
      componentKey: key,
      tabId,
      reason: meta.reason || 'render-cache-restore-transaction',
      startedAt: Date.now(),
      ...flags
    };
    renderRestoreTransactionStack.push(token);
    namespace.emitLifecycleEvent({ componentKey: key, tabId, action: 'render-cache-restore-transaction-start', reason: token.reason, details: flags });
    let closed = false;
    return function endRenderCacheRestoreTransaction(extra = {}){
      if(closed){ return false; }
      closed = true;
      const idx = renderRestoreTransactionStack.lastIndexOf(token);
      if(idx >= 0){ renderRestoreTransactionStack.splice(idx, 1); }
      if(extra.cancelPostSuppress !== true && token.allowPostSuppress === true && token.suppressDraw === true){
        markPostRestoreDrawSuppression(key, tabId, {
          delayMs: token.postSuppressMs,
          count: token.postSuppressCount,
          reason: extra.reason || token.reason || 'render-cache-restore-transaction-end'
        });
      }
      namespace.emitLifecycleEvent({ componentKey: key, tabId, action: 'render-cache-restore-transaction-end', reason: extra.reason || token.reason, details: { elapsedMs: Date.now() - token.startedAt, postSuppress: extra.cancelPostSuppress !== true && token.allowPostSuppress === true } });
      return true;
    };
  };

  namespace.withRenderCacheRestoreTransaction = function withRenderCacheRestoreTransaction(componentKey, meta, fn){
    const end = namespace.beginRenderCacheRestoreTransaction(componentKey, meta || {});
    try{
      const result = typeof fn === 'function' ? fn() : undefined;
      if(result && typeof result.then === 'function'){
        return result.finally(() => end({ reason: meta?.reason || 'render-cache-restore-transaction-async' }));
      }
      end({ reason: meta?.reason || 'render-cache-restore-transaction' });
      return result;
    }catch(err){
      end({ reason: `${meta?.reason || 'render-cache-restore-transaction'}:error` });
      throw err;
    }
  };

  namespace.getRenderCacheRestoreTransaction = function getRenderCacheRestoreTransaction(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || meta.tab?.type || '');
    const tabId = resolveExplicitTabIdFromMeta(meta);
    if(!tabId){
      return null;
    }
    for(let i = renderRestoreTransactionStack.length - 1; i >= 0; i -= 1){
      const entry = renderRestoreTransactionStack[i];
      if(key && entry.componentKey && entry.componentKey !== key){ continue; }
      if(tabId && entry.tabId && entry.tabId !== tabId){ continue; }
      return entry;
    }
    return null;
  };

  namespace.shouldSuppressDraw = function shouldSuppressDraw(componentKey, meta = {}){
    const reason = String(meta.reason || meta.source || '').toLowerCase();
    if(meta.forceDraw === true || meta.userInitiated === true || reason.includes('user-') || reason.includes('manual-draw')){
      return false;
    }
    const tx = namespace.getRenderCacheRestoreTransaction(componentKey, meta) || namespace.getRestoreTransaction?.(componentKey, meta) || null;
    if(!tx){
      const post = consumePostRestoreSuppression(componentKey, meta);
      if(post){
        namespace.emitLifecycleEvent({ componentKey, tabId: resolveTabIdFromMeta(meta), action: 'draw-suppressed', reason: meta.reason || post.reason || 'post-render-cache-restore', details: { source: meta.source || null, postRestore: true } });
        return true;
      }
      return false;
    }
    if(tx.suppressDraw === true){ return true; }
    if(tx.suppressAutoDraw === true && (reason.includes('auto') || reason.includes('initial') || reason.includes('payload') || reason.includes('restore'))){ return true; }
    if(tx.suppressResizeDraw === true && (reason.includes('resize') || reason.includes('layout') || reason.includes('sync') || reason.includes('observer'))){ return true; }
    return false;
  };

  function resolveSessionApi(){
    return global.Main?.session || null;
  }

  function resolveWorkspaceRegistryEntry(componentKey){
    const key = normalizeLifecycleComponentKey(componentKey);
    if(!key){
      return null;
    }
    if(global.Main?.components && typeof global.Main.components.get === 'function'){
      try{
        return global.Main.components.get(key) || null;
      }catch(_err){
        return null;
      }
    }
    return null;
  }

  function validateRehydratedSvgInteractions(svg){
    if(!svg || typeof svg.querySelectorAll !== 'function'){
      return { ok: false, axis: { total: 0, bound: 0 }, inline: { total: 0, bound: 0 }, labels: { total: 0, bound: 0 } };
    }
    const axisNodes = Array.from(svg.querySelectorAll('[data-axis-control="1"]'))
      .filter(node => node?.dataset?.axisHitTarget !== '1');
    const inlineNodes = Array.from(svg.querySelectorAll('[data-inline-editable="1"]'));
    const labelNodes = Array.from(svg.querySelectorAll(
      '[data-keyboard-movable="label"][data-font-role="graphTitle"], [data-keyboard-movable="label"][data-label-drag-position-key], g[data-layer="point-labels"] text[data-point-label-key]'
    ));
    const ownerRoot = svg.closest?.('[data-workspace-tab-id],[data-tab-id]') || null;
    const ownerTabId = String(ownerRoot?.dataset?.workspaceTabId || ownerRoot?.dataset?.tabId || '').trim();
    const axisBound = axisNodes.filter(node => (
      Shared.axisControls?.isAxisElementBound?.(node) === true
      || !!node?.__graphitixAxisControlBinding?.handler
    )).length;
    const inlineBound = inlineNodes.filter(node => !!node?.__graphitixInlineEditBinding?.dblclick).length;
    const labelsBound = labelNodes.filter(node => node?.__graphitixLabelDragBinding?.svg === svg
      && (!ownerTabId || node.__graphitixLabelDragBinding?.tabId === ownerTabId)).length;
    return {
      ok: axisBound === axisNodes.length && inlineBound === inlineNodes.length && labelsBound === labelNodes.length,
      axis: { total: axisNodes.length, bound: axisBound },
      inline: { total: inlineNodes.length, bound: inlineBound },
      labels: { total: labelNodes.length, bound: labelsBound }
    };
  }

  namespace.rehydrateRenderCacheInteractions = function rehydrateRenderCacheInteractions(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || meta.tab?.type || '');
    const tabId = resolveExplicitTabIdFromMeta(meta) || meta.tab?.id || null;
    const component = meta.component || global.Components?.[key] || null;
    const root = meta.root
      || Shared.workspaceTabs?.getMountedRoot?.(meta.tab || tabId || null, key)
      || resolveWorkspaceRegistryEntry(key)?.element
      || null;
    if(!key || !root){
      return false;
    }
    const primarySelector = `#${key}Svg`;
    const svgCandidates = Array.from(root.querySelectorAll?.(`${primarySelector}, .svgbox svg, [data-graph-edit-surface="1"] svg`) || []);
    const svgs = Array.from(new Set(svgCandidates));
    let commonReady = true;
    let boundSvgCount = 0;
    svgs.forEach(svg => {
      const editableTextCount = svg.querySelectorAll?.('text[data-font-editable="1"], text[data-font-key]')?.length || 0;
      const bound = Shared.chartStyle?.bindSvgInteractions?.(svg, {
        scopeId: key,
        tabId
      }) === true;
      if(bound){
        boundSvgCount += 1;
      }else if(editableTextCount > 0){
        commonReady = false;
      }
    });
    let componentReady = false;
    if(typeof component?.rehydrateGraphInteractions === 'function'){
      componentReady = component.rehydrateGraphInteractions({
        ...meta,
        componentKey: key,
        type: key,
        tabId,
        root,
        svgs
      }) !== false;
    }
    const interactionValidation = svgs.map(validateRehydratedSvgInteractions);
    const semanticReady = interactionValidation.every(entry => entry.ok);
    const ok = commonReady && componentReady && semanticReady;
    if(ok && tabId && root === Shared.workspaceTabs?.getMountedRoot?.(tabId,key)){
      Shared.cartesianAxisPresentationControls?.projectPublishedBars?.(root,key);
      Shared.graphPresentationToolbar?.projectPublishedLegendDimensions?.(root,key);
      component?.projectPublishedDimensions?.(root);
    }
    namespace.emitLifecycleEvent({
      componentKey: key,
      tabId,
      action: ok ? 'render-cache-interactions-rehydrated' : 'render-cache-interactions-rejected',
      reason: meta.reason || 'render-cache-restore',
      details: {
        svgCount: svgs.length,
        boundSvgCount,
        commonReady,
        componentReady,
        semanticReady,
        interactionValidation
      }
    });
    return ok;
  };

  function resolveTabForGraphEdit(componentKey, meta = {}){
    const session = resolveSessionApi();
    const requestedTabId = String(
      meta.tabId
      || meta.workspaceTabId
      || meta.tab?.id
      || meta.targetTabId
      || ''
    ).trim();
    const tabs = Array.isArray(session?.workspaceState?.tabs) ? session.workspaceState.tabs : [];
    if(requestedTabId){
      return tabs.find(tab => tab && String(tab.id || '') === requestedTabId) || meta.tab || null;
    }
    const active = typeof session?.getActiveTab === 'function' ? session.getActiveTab() : null;
    if(active && (!componentKey || String(active.type || '') === String(componentKey || ''))){
      return active;
    }
    return null;
  }

  function tabHasGraphCache(tab){
    return !!(
      tab
      && (
        tab.renderCache
        || tab.renderCacheSignature
        || tab.archiveRenderCache
        || tab.archiveRenderCacheSignature
      )
    );
  }

  namespace.beginGraphEdit = function beginGraphEdit(componentKey, meta = {}){
    const key = normalizeLifecycleComponentKey(componentKey || meta.componentKey || meta.type || meta.tab?.type || '');
    if(!key){
      return { ok: false, reason: 'missing-component-key' };
    }
    const session = resolveSessionApi();
    const tab = resolveTabForGraphEdit(key, meta);
    const tabId = tab?.id || meta.tabId || null;
    const hadGraphCache = tabHasGraphCache(tab);
    try{
      if(tab && typeof session?.clearTabRenderCache === 'function'){
        session.clearTabRenderCache(tab, { reason: meta.reason || 'graph-edit' });
      }
      if(tab && typeof session?.clearTabArchiveRenderCache === 'function'){
        session.clearTabArchiveRenderCache(tab, { reason: meta.reason || 'graph-edit' });
      }
    }catch(err){
      warn('Debug: graph edit cache invalidation failed', {
        componentKey: key,
        tabId,
        reason: meta.reason || 'graph-edit',
        err: err?.message || String(err)
      });
    }
    try{
      if(tabId){
        namespace.clearPostRestoreDrawSuppression(key, {
          tabId,
          reason: meta.reason || 'graph-edit'
        });
      }
    }catch(_err){}
    try{
      if(tabId && Shared.componentLayout?.releaseSuppressedSchedulesFor){
        Shared.componentLayout.releaseSuppressedSchedulesFor(key, {
          tabId,
          reason: meta.reason || 'graph-edit'
        });
      }
    }catch(_err){}
    namespace.emitLifecycleEvent({
      componentKey: key,
      tabId,
      action: 'graph-edit-begin',
      reason: meta.reason || 'graph-edit',
      details: {
        hadGraphCache,
        redrawRequested: false,
        source: meta.source || null
      }
    });
    return {
      ok: true,
      componentKey: key,
      tabId,
      tab,
      hadGraphCache,
      redrawRequested: false,
      redrawPromise: null
    };
  };

  function resolveGraphEditOwner(target){
    if(!target || typeof target.closest !== 'function'){
      return null;
    }
    const owner = target.closest('[data-workspace-component], [data-workspace-instance-root="true"]');
    const componentKey = String(
      owner?.dataset?.workspaceComponent
      || owner?.getAttribute?.('data-workspace-component')
      || ''
    ).trim();
    const tabId = String(
      owner?.dataset?.workspaceTabId
      || owner?.dataset?.tabId
      || owner?.getAttribute?.('data-workspace-tab-id')
      || owner?.getAttribute?.('data-tab-id')
      || ''
    ).trim();
    return { owner, componentKey, tabId };
  }

  function isManagedGraphDragTarget(target){
    if(!target || typeof target.closest !== 'function'){
      return false;
    }
    if(target.closest('[data-axis-control="1"], [data-axis-hit-target="1"]')){
      return true;
    }
    if(Shared.isManagedLegendDragTarget?.(target) === true){
      return true;
    }
    // Serialized SVG markers are descriptive only. A drag may bypass restored-
    // graph rehydration only when a live Plot3D controller currently owns it.
    return Shared.plot3d?.isManagedRotationGestureTarget?.(target) === true;
  }

  function consumeManagedGraphClick(target){
    if(target?.closest?.('[data-axis-control="1"], [data-axis-hit-target="1"]')){
      return true;
    }
    if(Shared.isManagedLegendDragTarget?.(target) === true){
      return true;
    }
    return Shared.plot3d?.consumeManagedRotationClick?.(target) === true;
  }

  function isGraphSurfaceEventTarget(target){
    if(!target || typeof target.closest !== 'function'){
      return false;
    }
    if(target.closest('.ag-root, .ag-theme-alpine, [data-hot-wrapper], [id$="HotWrapper"], [id$="TablePanel"]')){
      return false;
    }
    if(target.closest('.workspace-toolbar, .font-toolbar-host, .shared-color-picker, .config-panel, .stats-advisor, [id$="StatsPanel"], [id$="StatsContent"], [id$="StatsResults"]')){
      return false;
    }
    if(target.closest('.resizer, .resizer-control-tray, .resizer-bottom-tray')){
      return false;
    }
    return !!target.closest('.svgbox, svg, canvas, [id$="Plot"], [id$="GraphPanel"], [data-graph-edit-surface="1"]');
  }

  function resolveToolbarGraphEditComponent(target){
    if(!target || typeof target.closest !== 'function'){
      return '';
    }
    const host = target.closest('.font-toolbar-host[data-font-toolbar-scope]');
    if(host?.dataset?.fontToolbarScope){
      return String(host.dataset.fontToolbarScope || '').trim();
    }
    const topbar = target.closest('.workspace-page__topbar[data-toolbar]');
    if(topbar?.dataset?.toolbar){
      return String(topbar.dataset.toolbar || '').trim();
    }
    const scopedPanel = target.closest('[data-scope], [data-component], [data-workspace-component]');
    return String(
      scopedPanel?.dataset?.scope
      || scopedPanel?.dataset?.component
      || scopedPanel?.dataset?.workspaceComponent
      || ''
    ).trim();
  }

  function isGraphToolbarEditTarget(target){
    if(!target || typeof target.closest !== 'function'){
      return false;
    }
    if(target.closest('[data-session-affects-payload="0"], [data-session-ignore-dirty="1"]')){
      return false;
    }
    return !!target.closest([
      '.font-toolbar-host',
      '.workspace-toolbar__panel--font',
      '.workspace-toolbar__panel--axis',
      '.workspace-toolbar__panel--symbol',
      '.axis-controls-panel',
      '.heatmap-palette-controls-panel',
      '.grid-controls-panel',
      '.significance-controls-panel',
      '[data-point-controls="1"]'
    ].join(', '));
  }

  function getEventPointerIdentity(event){
    if(!event){
      return null;
    }
    return typeof event.pointerId === 'number' ? `pointer:${event.pointerId}` : `mouse:${Number(event.button) || 0}`;
  }

  function getEventPoint(event){
    if(!event){
      return null;
    }
    const x = Number(event.clientX);
    const y = Number(event.clientY);
    if(!Number.isFinite(x) || !Number.isFinite(y)){
      return null;
    }
    return { x, y };
  }

  function resolveGraphEditEventContext(target){
    const owner = resolveGraphEditOwner(target);
    // SVG is also used for ordinary interface icons. An event must identify
    // a real workspace owner; the active graph is not a fallback owner.
    if(!owner?.componentKey || !owner.tabId){
      return null;
    }
    const componentKey = owner.componentKey;
    const tab = resolveTabForGraphEdit(componentKey, { tabId: owner.tabId, target });
    if(!tab || tab.type !== componentKey){
      return null;
    }
    return {
      componentKey,
      tabId: tab.id,
      tab,
      owner,
      target
    };
  }

  function releaseRegisteredGraphEditIntentListener(doc, ownerToken = null){
    const registration = doc?.[GRAPH_EDIT_LISTENER_REGISTRY_KEY] || null;
    if(!registration || (ownerToken && registration.ownerToken !== ownerToken)){
      return false;
    }
    try{
      registration.cleanup?.();
    }finally{
      if(doc?.[GRAPH_EDIT_LISTENER_REGISTRY_KEY] === registration){
        delete doc[GRAPH_EDIT_LISTENER_REGISTRY_KEY];
      }
    }
    return true;
  }

  namespace.installGraphEditIntentListener = function installGraphEditIntentListener(){
    const doc = global.document;
    if(!doc || typeof doc.addEventListener !== 'function' || namespace.__graphEditIntentListenerInstalled){
      return false;
    }
    // The document owns this singleton listener set. Fresh module evaluation
    // (tests, hot reload, or a repeated bootstrap) must replace the previous
    // closure instead of leaving multiple capture listeners active.
    releaseRegisteredGraphEditIntentListener(doc);
    const ownerToken = {};
    const registrations = [];
    let cleaned = false;
    const cleanup = () => {
      if(cleaned){
        return false;
      }
      cleaned = true;
      for(const registration of registrations){
        doc.removeEventListener(registration.type, registration.handler, registration.options);
      }
      registrations.length = 0;
      if(doc[GRAPH_EDIT_LISTENER_REGISTRY_KEY]?.ownerToken === ownerToken){
        delete doc[GRAPH_EDIT_LISTENER_REGISTRY_KEY];
      }
      if(namespace.__graphEditIntentListenerOwnerToken === ownerToken){
        namespace.__graphEditIntentListenerCleanup = null;
        namespace.__graphEditIntentListenerOwnerToken = null;
        namespace.__graphEditIntentListenerInstalled = false;
      }
      return true;
    };
    doc[GRAPH_EDIT_LISTENER_REGISTRY_KEY] = { ownerToken, cleanup };
    namespace.__graphEditIntentListenerInstalled = true;
    namespace.__graphEditIntentListenerOwnerToken = ownerToken;
    namespace.__graphEditIntentListenerCleanup = cleanup;
    const addGraphEditListener = (type, handler, options) => {
      doc.addEventListener(type, handler, options);
      registrations.push({ type, handler, options });
    };
    const isTrustedGraphEditEvent = event => !!(event && (event.isTrusted === true || event.__graphitixUserTrusted === true));
    let pendingGraphDragIntent = null;
    const clearPendingGraphDragIntent = () => {
      pendingGraphDragIntent = null;
    };
    const startGraphDragIntent = event => {
      if(!isTrustedGraphEditEvent(event)){
        return;
      }
      const target = event.target;
      if(isManagedGraphDragTarget(target) || !isGraphSurfaceEventTarget(target)){
        clearPendingGraphDragIntent();
        return;
      }
      const context = resolveGraphEditEventContext(target);
      if(!context?.componentKey || !tabHasGraphCache(context.tab)){
        clearPendingGraphDragIntent();
        return;
      }
      const point = getEventPoint(event);
      if(!point){
        clearPendingGraphDragIntent();
        return;
      }
      pendingGraphDragIntent = {
        componentKey: context.componentKey,
        tabId: context.tabId || null,
        target,
        source: target?.id || target?.tagName || 'graph',
        identity: getEventPointerIdentity(event),
        x: point.x,
        y: point.y
      };
    };
    const maybeCommitGraphDragIntent = event => {
      if(!pendingGraphDragIntent || !isTrustedGraphEditEvent(event)){
        return;
      }
      const identity = getEventPointerIdentity(event);
      if(pendingGraphDragIntent.identity && identity && pendingGraphDragIntent.identity !== identity){
        return;
      }
      const point = getEventPoint(event);
      if(!point){
        return;
      }
      const dx = point.x - pendingGraphDragIntent.x;
      const dy = point.y - pendingGraphDragIntent.y;
      if((dx * dx) + (dy * dy) < 16){
        return;
      }
      const intent = pendingGraphDragIntent;
      clearPendingGraphDragIntent();
      namespace.beginGraphEdit(intent.componentKey, {
        tabId: intent.tabId || null,
        target: intent.target || null,
        source: intent.source || 'graph-drag',
        reason: 'graph-edit-drag'
      });
    };
    addGraphEditListener('pointerdown', startGraphDragIntent, true);
    addGraphEditListener('mousedown', startGraphDragIntent, true);
    addGraphEditListener('pointermove', maybeCommitGraphDragIntent, true);
    addGraphEditListener('mousemove', maybeCommitGraphDragIntent, true);
    addGraphEditListener('pointerup', clearPendingGraphDragIntent, true);
    addGraphEditListener('mouseup', clearPendingGraphDragIntent, true);
    addGraphEditListener('pointercancel', clearPendingGraphDragIntent, true);
    addGraphEditListener('click', event => {
      if(!isTrustedGraphEditEvent(event)){
        return;
      }
      const target = event.target;
      if(consumeManagedGraphClick(target) || !isGraphSurfaceEventTarget(target)){
        return;
      }
      const context = resolveGraphEditEventContext(target);
      if(!context?.componentKey){
        return;
      }
      namespace.beginGraphEdit(context.componentKey, {
        tabId: context.tabId || null,
        target,
        source: target?.id || target?.tagName || 'graph',
        reason: 'graph-edit-click'
      });
    }, true);
    const toolbarHandler = reason => event => {
      if(!isTrustedGraphEditEvent(event)){
        return;
      }
      const target = event.target;
      if(!isGraphToolbarEditTarget(target)){
        return;
      }
      const componentKey = resolveToolbarGraphEditComponent(target)
        || global.Main?.session?.getActiveTab?.()?.type
        || '';
      if(!componentKey){
        return;
      }
      namespace.beginGraphEdit(componentKey, {
        target,
        source: target?.id || target?.tagName || 'toolbar',
        reason
      });
    };
    addGraphEditListener('input', toolbarHandler('graph-toolbar-input'), true);
    addGraphEditListener('change', toolbarHandler('graph-toolbar-change'), true);
    addGraphEditListener('mousedown', toolbarHandler('graph-toolbar-mousedown'), true);
    addGraphEditListener('click', event => {
      if(!isTrustedGraphEditEvent(event)){
        return;
      }
      const target = event.target;
      if(!isGraphToolbarEditTarget(target)){
        return;
      }
      const interactive = target?.closest?.('button, [role="button"], [data-action], [data-transform-option], [data-transform-apply], [data-transform-clear]');
      if(!interactive){
        return;
      }
      const componentKey = resolveToolbarGraphEditComponent(target)
        || global.Main?.session?.getActiveTab?.()?.type
        || '';
      if(!componentKey){
        return;
      }
      namespace.beginGraphEdit(componentKey, {
        target,
        source: interactive?.id || interactive?.tagName || 'toolbar-click',
        reason: 'graph-toolbar-click'
      });
    }, true);
    debug('Debug: graph edit intent listener installed');
    return true;
  };

  namespace.uninstallGraphEditIntentListener = function uninstallGraphEditIntentListener(){
    const doc = global.document;
    const ownerToken = namespace.__graphEditIntentListenerOwnerToken || null;
    const removed = ownerToken
      ? releaseRegisteredGraphEditIntentListener(doc, ownerToken)
      : false;
    if(!removed && typeof namespace.__graphEditIntentListenerCleanup === 'function'){
      namespace.__graphEditIntentListenerCleanup();
    }
    namespace.__graphEditIntentListenerCleanup = null;
    namespace.__graphEditIntentListenerOwnerToken = null;
    namespace.__graphEditIntentListenerInstalled = false;
    return true;
  };

  if(typeof global.document !== 'undefined'){
    if(global.document.readyState === 'loading'){
      global.document.addEventListener('DOMContentLoaded', () => namespace.installGraphEditIntentListener(), { once: true });
    }else{
      namespace.installGraphEditIntentListener();
    }
  }

  function cssNumber(value){
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }

  function isElementChainVisible(element){
    if(!element || !element.isConnected){
      return false;
    }
    let node = element;
    while(node && node.nodeType === 1){
      if(node.hasAttribute?.('hidden') || node.getAttribute?.('aria-hidden') === 'true'){
        return false;
      }
      try{
        const style = typeof global.getComputedStyle === 'function' ? global.getComputedStyle(node) : null;
        if(style){
          if(style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse'){
            return false;
          }
          const opacity = cssNumber(style.opacity);
          if(Number.isFinite(opacity) && opacity <= 0){
            return false;
          }
        }
      }catch(_err){}
      node = node.parentElement;
    }
    return true;
  }

  function hasRenderableBox(element, minimumExtent = 1){
    if(!element || typeof element.getBoundingClientRect !== 'function'){
      return null;
    }
    try{
      const rect = element.getBoundingClientRect();
      const width = Number(rect?.width);
      const height = Number(rect?.height);
      if(!Number.isFinite(width) || !Number.isFinite(height)){
        return null;
      }
      return width > minimumExtent && height > minimumExtent;
    }catch(_err){
      return null;
    }
  }

  function hasSvgNodeGeometry(node){
    if(!node || typeof node !== 'object'){
      return false;
    }
    if(typeof node.getBBox === 'function'){
      try{
        const box = node.getBBox();
        if(box && Number.isFinite(box.width) && Number.isFinite(box.height) && (Number(box.width) > 0 || Number(box.height) > 0)){
          return true;
        }
      }catch(_err){}
    }
    const tag = String(node.tagName || '').toLowerCase();
    if(tag === 'path'){
      return String(node.getAttribute?.('d') || '').trim().length > 0;
    }
    if(tag === 'circle'){
      return Number(node.getAttribute?.('r')) > 0;
    }
    if(tag === 'ellipse'){
      return Number(node.getAttribute?.('rx')) > 0 || Number(node.getAttribute?.('ry')) > 0;
    }
    if(tag === 'line'){
      const x1 = Number(node.getAttribute?.('x1'));
      const y1 = Number(node.getAttribute?.('y1'));
      const x2 = Number(node.getAttribute?.('x2'));
      const y2 = Number(node.getAttribute?.('y2'));
      return Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Number.isFinite(y2) && (x1 !== x2 || y1 !== y2);
    }
    if(tag === 'polyline' || tag === 'polygon'){
      const points = String(node.getAttribute?.('points') || '').trim();
      return points.split(/\s+/).length >= 2;
    }
    if(tag === 'text'){
      return String(node.textContent || '').trim().length > 0;
    }
    const width = Number(node.getAttribute?.('width'));
    const height = Number(node.getAttribute?.('height'));
    return (Number.isFinite(width) && width > 0) || (Number.isFinite(height) && height > 0);
  }

  function normalizeGraphContentSelectors(selectors){
    if(typeof selectors === 'string'){
      const value = selectors.trim();
      return value ? [value] : [];
    }
    if(!Array.isArray(selectors)){
      return [];
    }
    return selectors
      .map(selector => String(selector || '').trim())
      .filter(Boolean);
  }

  function collectGraphContentScopes(root, selectors){
    const normalizedSelectors = normalizeGraphContentSelectors(selectors);
    if(normalizedSelectors.length === 0){
      return [root];
    }
    const scopes = [];
    const seen = new Set();
    const addScope = scope => {
      if(!scope || seen.has(scope)){
        return;
      }
      seen.add(scope);
      scopes.push(scope);
    };
    normalizedSelectors.forEach(selector => {
      try{
        if(typeof root.matches === 'function' && root.matches(selector)){
          addScope(root);
        }
      }catch(_err){}
      try{
        Array.from(root.querySelectorAll(selector)).forEach(addScope);
      }catch(_err){}
    });
    return scopes;
  }

  function collectScopeElements(scope, selector){
    const elements = [];
    const seen = new Set();
    const addElement = element => {
      if(!element || seen.has(element)){
        return;
      }
      seen.add(element);
      elements.push(element);
    };
    try{
      if(typeof scope.matches === 'function' && scope.matches(selector)){
        addElement(scope);
      }
    }catch(_err){}
    try{
      Array.from(scope.querySelectorAll(selector)).forEach(addElement);
    }catch(_err){}
    return elements;
  }

  function hasRenderableCanvasContent(canvas){
    if(!canvas || !isElementChainVisible(canvas)){
      return false;
    }
    // A raster data mark can legitimately occupy a fractional CSS pixel.
    // Its backing store and projected geometry are independent quantities.
    const box = hasRenderableBox(canvas, 0);
    const pixelWidth = Number(canvas.width) || 0;
    const pixelHeight = Number(canvas.height) || 0;
    return box !== false && pixelWidth > 0 && pixelHeight > 0;
  }

  function hasRenderableSelectedContent(scope, contentSelectors){
    const candidates = [];
    const seen = new Set();
    contentSelectors.forEach(selector => {
      collectScopeElements(scope, selector).forEach(candidate => {
        if(!seen.has(candidate)){
          seen.add(candidate);
          candidates.push(candidate);
        }
      });
    });
    for(let i = 0; i < candidates.length; i += 1){
      const candidate = candidates[i];
      if(!isElementChainVisible(candidate)){
        continue;
      }
      const tag = String(candidate.tagName || '').toLowerCase();
      if(tag === 'canvas'){
        if(hasRenderableCanvasContent(candidate)){
          return true;
        }
        continue;
      }
      if(hasSvgNodeGeometry(candidate)){
        return true;
      }
    }
    return false;
  }

  // A finished Cartesian scene need not contain a visible data mark: the
  // ordinary axis range may exclude every observation. Require both the
  // existing committed frame and its owner-published layout, not bare axes.
  function hasPublishedCartesianScene(scope, owner){
    if(!owner?.tabId || !owner?.component) return false;
    return collectScopeElements(scope, 'svg[data-cartesian-layout-complete="true"]').some(svg => {
      const frame = svg.closest('[data-graph-frame-publication]');
      if(!frame || !scope.contains(frame) || frame.dataset.graphFramePublication !== 'committed'
        || frame.dataset.graphFrameOwnerTabId !== String(owner.tabId)
        || frame.dataset.graphFrameComponent !== owner.component
        || !isElementChainVisible(svg) || hasRenderableBox(svg) === false) return false;
      const provenance = Shared.cartesianLayout?.capturePublicationProvenance?.(svg, owner);
      return provenance?.complete === true
        && ['cartesianPlotWidth', 'cartesianPlotHeight'].every(key => {
          const value = Number(svg.dataset[key]);
          return Number.isFinite(value) && value > 0;
        });
    });
  }

  namespace.hasRenderableGraphContent = function hasRenderableGraphContent(root, options = {}){
    if(!root || typeof root.querySelector !== 'function'){
      return false;
    }
    const scopes = collectGraphContentScopes(root, options.selectors);
    if(scopes.length === 0){
      return false;
    }
    const contentSelectors = normalizeGraphContentSelectors(options.contentSelectors);
    const allowText = options.allowText !== false;
    const svgCandidateSelector = allowText
      ? 'path,circle,ellipse,rect,line,polyline,polygon,text,image,foreignObject,foreignobject,use'
      : 'path,circle,ellipse,rect,line,polyline,polygon,image,foreignObject,foreignobject,use';
    for(let scopeIndex = 0; scopeIndex < scopes.length; scopeIndex += 1){
      const scope = scopes[scopeIndex];
      if(!isElementChainVisible(scope)){
        continue;
      }
      const publishedNotice = scope.matches?.('[data-plot-notice="1"]')
        ? scope
        : scope.querySelector?.('[data-plot-notice="1"]');
      if(publishedNotice && isElementChainVisible(publishedNotice)){
        return true;
      }
      const scopeBox = hasRenderableBox(scope);
      if(scopeBox === false){
        continue;
      }
      if(contentSelectors.length > 0){
        if(hasRenderableSelectedContent(scope, contentSelectors)
          || hasPublishedCartesianScene(scope, options.owner)){
          return true;
        }
        continue;
      }
      const canvases = collectScopeElements(scope, 'canvas');
      for(let i = 0; i < canvases.length; i += 1){
        if(hasRenderableCanvasContent(canvases[i])){
          return true;
        }
      }
      const svgs = collectScopeElements(scope, 'svg');
      for(let i = 0; i < svgs.length; i += 1){
        const svg = svgs[i];
        if(!isElementChainVisible(svg)){
          continue;
        }
        const svgBox = hasRenderableBox(svg);
        if(svgBox === false){
          continue;
        }
        const candidates = Array.from(svg.querySelectorAll(svgCandidateSelector));
        for(let j = 0; j < candidates.length; j += 1){
          const node = candidates[j];
          if(!isElementChainVisible(node)){
            continue;
          }
          if(hasSvgNodeGeometry(node)){
            return true;
          }
        }
      }
    }
    return false;
  };

  namespace.canReuseLiveDom = function canReuseLiveDom(tab, meta = {}){
    if(!tab || !tab.id || !tab.type || meta.forceReload === true || !namespace.canReuseOwnerDrawPublication(tab)){
      return false;
    }
    const root = meta.root || Shared.workspaceTabs?.getMountedRoot?.(tab, tab.type) || Shared.workspaceTabs?.getSessionRecord?.(tab, tab.type)?.dom?.root || null;
    if(!namespace.hasRenderableGraphContent(root)){
      return false;
    }
    const cached = meta.cachedWorkspace || null;
    const payloadSignature = meta.payloadSignature ?? tab.payloadSignature ?? null;
    const layoutSignature = meta.layoutSignature ?? tab.layoutSignature ?? null;
    const payloadOk = !cached || cached.payloadSignature === payloadSignature;
    const layoutOk = !cached || cached.layoutSignature === layoutSignature;
    return !!(payloadOk && layoutOk);
  };

  namespace.bindTabActivation = function bindTabActivation(options = {}){
    const component = options.component || null;
    const componentKey = options.componentKey || component?.type || null;
    function sharedActivateTab(tab, meta = {}){
      const targetTabId = extractTabId(tab, meta);
      const prepareRuntimeTargetOnly = meta?.prepareRuntimeTarget === true || meta?.bindOnly === true;
      const componentWasReady = component?.ready === true;
      const passiveProjectionRequested = meta?.liveDomFastPath === true
        || meta?.liveDomReuse === true
        || meta?.passiveControls === true;
      if(component){
        component.__boundTabId = targetTabId || component.__boundTabId || null;
      }
      let root = typeof options.resolveRoot === 'function' ? options.resolveRoot(tab || targetTabId || null, meta) : null;
      if(typeof options.setRoot === 'function'){
        options.setRoot(root, meta);
      }
      let rebound = false;
      if(typeof options.ensureBindings === 'function'){
        rebound = !!options.ensureBindings(tab || targetTabId || null, meta);
        if(rebound){
          debug('Debug: component activation handled by shared DOM rebind', {
            componentKey,
            tabId: targetTabId,
            reason: meta.reason || 'activate-tab',
            prepareRuntimeTargetOnly
          });
        }
      }
      const passiveRebindFalselyPublishedReadiness = !!component
        && !componentWasReady
        && passiveProjectionRequested
        && component.ready === true;
      if(passiveRebindFalselyPublishedReadiness){
        component.ready = false;
        debug('Debug: passive activation rebind could not satisfy first initialization', {
          componentKey,
          tabId: targetTabId,
          reason: meta.reason || 'activate-tab'
        });
      }
      if(component && !component.ready && typeof options.init === 'function'){
        options.init({ root: root || undefined, tabId: targetTabId || undefined, reason: meta.reason || 'activate-tab' });
        if(prepareRuntimeTargetOnly){
          if(typeof options.getSentinel === 'function'){
            component.__domSentinel = options.getSentinel() || component.__domSentinel || null;
          }
          debug('Debug: component runtime target prepared during init', { componentKey, tabId: targetTabId, reason: meta.reason || 'prepare-runtime-target' });
        }
        return true;
      }
      if(prepareRuntimeTargetOnly){
        if(typeof options.getSentinel === 'function' && component){
          component.__domSentinel = options.getSentinel() || component.__domSentinel || null;
        }
        debug('Debug: component runtime target prepared', {
          componentKey,
          tabId: targetTabId,
          rebound,
          reason: meta.reason || 'prepare-runtime-target'
        });
        return true;
      }
      if(typeof options.afterReady === 'function'){
        options.afterReady(tab, meta, { root, tabId: targetTabId, rebound });
      }
      if(typeof options.ensureRenderReadiness === 'function'){
        try{
          options.ensureRenderReadiness(tab, meta, {
            root,
            tabId: targetTabId,
            rebound
          });
        }catch(err){
          warn('Debug: component shared activation render-readiness error', {
            componentKey,
            tabId: targetTabId,
            reason: meta.reason || 'activate-tab',
            message: err?.message || String(err)
          });
        }
      }
      if(typeof options.getSentinel === 'function' && component){
        component.__domSentinel = options.getSentinel() || component.__domSentinel || null;
      }
      debug('Debug: component shared activation complete', { componentKey, tabId: targetTabId, reason: meta.reason || 'activate-tab' });
      return true;
    }
    sharedActivateTab.__supportsPrepareRuntimeTarget = true;
    return sharedActivateTab;
  };

  namespace.createDeactivateHandler = function createDeactivateHandler(options = {}){
    const component = options.component || null;
    const componentKey = options.componentKey || component?.type || null;
    return function sharedDeactivateTab(tab, meta = {}){
      const tabId = extractTabId(tab, meta);
      if(typeof options.cancel === 'function'){
        try{ options.cancel(tab, meta); }
        catch(err){ warn('Debug: component deactivate cancel error', { componentKey, err: err?.message || String(err) }); }
      }
      if(component){
        component.__runtimeGeneration = (Number(component.__runtimeGeneration) || 0) + 1;
        try{
          if(tabId){
            component.__asyncScope?.cancelAllForTab?.(tabId, meta.reason || 'deactivate-tab');
          }else{
            warn('Debug: component deactivate skipped async-scope cancel without tab id', {
              componentKey,
              reason: meta.reason || 'deactivate-tab'
            });
          }
        }catch(err){
          warn('Debug: component deactivate async-scope cancel error', { componentKey, tabId, err: err?.message || String(err) });
        }
      }
      debug('Debug: component shared deactivation complete', {
        componentKey,
        tabId,
        generation: component?.__runtimeGeneration || null,
        reason: meta.reason || 'deactivate-tab'
      });
      return true;
    };
  };



  const descriptorRegistry = namespace.__descriptorRegistry || new Map();
  namespace.__descriptorRegistry = descriptorRegistry;

  function cloneForLifecycle(value){
    if(value == null){ return value; }
    try{
      if(typeof global.structuredClone === 'function'){
        return global.structuredClone(value);
      }
    }catch(_err){}
    try{ return JSON.parse(JSON.stringify(value)); }
    catch(_err){ return value; }
  }

  const TRANSIENT_RUNTIME_KEYS = new Set([
    'activecontroller',
    'activepromise',
    'activetask',
    'animationframeid',
    'asyncstate',
    'asynctoken',
    'controller',
    'deferredhiddendrawoptions',
    'drawasyncstate',
    'drawinprogress',
    'drawscheduled',
    'drawtoken',
    'intervalid',
    'pendingdrawoptions',
    'pendingdrawopts',
    'pendingpromise',
    'pendingrequests',
    'pendingtask',
    'promise',
    'rafid',
    'requestanimationframeid',
    'restorepending',
    'rotationpending',
    'rotationpendinglogged',
    'signal',
    'skipnextdraw',
    'statscomputationpending',
    'statsrestorepending',
    'statstoken',
    'timeoutid',
    'timerid',
    'worker',
    'workerapi',
    'workers'
  ]);

  function isTransientRuntimeKey(key){
    const normalized = String(key || '').replace(/[-_\s]/g, '').toLowerCase();
    if(!normalized || normalized === '__runtimeowner'){
      return false;
    }
    if(TRANSIENT_RUNTIME_KEYS.has(normalized)){
      return true;
    }
    return /^pending[a-z0-9]/.test(normalized)
      || /pending$/.test(normalized)
      || /promise$/.test(normalized)
      || /controller$/.test(normalized)
      || /worker$/.test(normalized)
      || /(timeout|interval|timer|raf|animationframe).*id$/.test(normalized);
  }

  function isPlainRuntimeObject(value){
    if(!value || typeof value !== 'object'){
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function sanitizeRuntimeValue(value, state, path){
    if(value == null){
      return value;
    }
    const valueType = typeof value;
    if(valueType === 'function' || valueType === 'symbol' || valueType === 'bigint'){
      state.removed.push(path || '<root>');
      return undefined;
    }
    if(valueType !== 'object'){
      return value;
    }
    if(typeof value.then === 'function'){
      state.removed.push(path || '<root>');
      return undefined;
    }
    if(value.nodeType || value === global || value === global.window || value instanceof WeakMap || value instanceof WeakSet){
      state.removed.push(path || '<root>');
      return undefined;
    }
    // `seen` is a recursion stack, not a global visited set. Repeated references
    // are valid durable data and must be cloned at every location; only a value
    // encountered again on the current path is a true cycle.
    if(state.seen.has(value)){
      state.removed.push(path || '<root>');
      return undefined;
    }
    state.seen.add(value);
    try{
      if(value instanceof Date){
        return value.toISOString();
      }
      if(Array.isArray(value)){
        // Array indexes are semantic (stats-table cell metadata is the clearest
        // example). Never compact an array when a transient/uncloneable value is
        // removed; JSON-compatible null preserves the original position.
        const next = new Array(value.length);
        for(let index = 0; index < value.length; index += 1){
          if(!Object.prototype.hasOwnProperty.call(value, index)){
            next[index] = null;
            continue;
          }
          const sanitized = sanitizeRuntimeValue(value[index], state, `${path || '<root>'}[${index}]`);
          next[index] = sanitized === undefined ? null : sanitized;
        }
        return next;
      }
      if(value instanceof Map){
        const next = {};
        value.forEach((entryValue, entryKey) => {
          const key = String(entryKey);
          if(isTransientRuntimeKey(key)){
            state.removed.push(path ? `${path}.${key}` : key);
            return;
          }
          const sanitized = sanitizeRuntimeValue(entryValue, state, path ? `${path}.${key}` : key);
          if(sanitized !== undefined){
            next[key] = sanitized;
          }
        });
        return next;
      }
      if(value instanceof Set){
        const next = [];
        Array.from(value).forEach((item, index) => {
          const sanitized = sanitizeRuntimeValue(item, state, `${path || '<root>'}[${index}]`);
          if(sanitized !== undefined){
            next.push(sanitized);
          }
        });
        return next;
      }
      if(!isPlainRuntimeObject(value)){
        state.removed.push(path || '<root>');
        return undefined;
      }
      const next = {};
      Object.keys(value).forEach(key => {
        const childPath = path ? `${path}.${key}` : key;
        if(isTransientRuntimeKey(key)){
          state.removed.push(childPath);
          return;
        }
        const sanitized = sanitizeRuntimeValue(value[key], state, childPath);
        if(sanitized !== undefined){
          next[key] = sanitized;
        }
      });
      return next;
    }finally{
      state.seen.delete(value);
    }
  }

  namespace.sanitizeRuntimeSnapshot = function sanitizeRuntimeSnapshot(snapshot, meta = {}){
    if(!snapshot || typeof snapshot !== 'object'){
      return snapshot || null;
    }
    const state = { seen: new WeakSet(), removed: [] };
    const sanitized = sanitizeRuntimeValue(snapshot, state, '') || {};
    if(state.removed.length){
      debug('Debug: transient runtime snapshot fields removed', {
        componentKey: meta.componentKey || meta.type || null,
        tabId: meta.tabId || meta.tab?.id || null,
        removed: state.removed,
        reason: meta.reason || 'sanitize-runtime-snapshot'
      });
    }
    return sanitized;
  };

  function stableStringify(value){
    const seen = new WeakSet();
    const normalize = input => {
      if(input === null || typeof input !== 'object'){
        return input;
      }
      if(seen.has(input)){
        return '[Circular]';
      }
      seen.add(input);
      try{
        if(Array.isArray(input)){
          return input.map(item => normalize(item));
        }
        const out = {};
        Object.keys(input).sort().forEach(key => {
          const item = input[key];
          if(typeof item !== 'function'){
            out[key] = normalize(item);
          }
        });
        return out;
      }finally{
        seen.delete(input);
      }
    };
    try{ return JSON.stringify(normalize(value)); }
    catch(_err){ try{ return JSON.stringify(value); }catch(_err2){ return ''; } }
  }

  function payloadSignature(value){
    try{
      const session = global.Main?.session;
      if(session && typeof session.serializePayloadSignature === 'function'){
        return session.serializePayloadSignature(value);
      }
    }catch(_err){}
    return stableStringify(value);
  }

  function diffPayloadPaths(before, after, path = '', output = []){
    if(before === after){ return output; }
    const beforeIsObj = before && typeof before === 'object';
    const afterIsObj = after && typeof after === 'object';
    if(!beforeIsObj || !afterIsObj){
      if(payloadSignature(before) !== payloadSignature(after)){
        output.push(path || '<root>');
      }
      return output;
    }
    if(Array.isArray(before) || Array.isArray(after)){
      if(payloadSignature(before) !== payloadSignature(after)){
        output.push(path || '<root>');
      }
      return output;
    }
    const keys = Array.from(new Set([...Object.keys(before || {}), ...Object.keys(after || {})])).sort();
    keys.forEach(key => {
      const nextPath = path ? `${path}.${key}` : key;
      if(!(key in before) || !(key in after)){
        output.push(nextPath);
        return;
      }
      diffPayloadPaths(before[key], after[key], nextPath, output);
    });
    return output;
  }

  function extractComponentKey(value){
    return String(value?.componentKey || value?.type || value?.component || value?.key || '').trim();
  }

  function resolveExplicitTabIdFromMeta(meta = {}){
    return String(meta.tabId || meta.workspaceTabId || meta.tab?.id || '').trim() || null;
  }

  function isStrictTabOwnership(meta = {}){
    return !!(
      meta.strictTabOwnership === true
      || meta.strictLifecycleOwnership === true
      || meta.strictRuntimeOwner === true
      || namespace.__strictRuntimeOwnership === true
      || isDebugEnabled()
      || (typeof process !== 'undefined' && process?.env?.NODE_ENV === 'test')
    );
  }

  function reportMissingTabOwnership(action, componentKey, meta = {}){
    const payload = {
      componentKey: String(componentKey || meta.componentKey || meta.type || '').trim() || null,
      action: action || meta.reason || 'lifecycle',
      reason: meta.reason || action || 'lifecycle'
    };
    if(isStrictTabOwnership(meta)){
      throw new Error(`componentLifecycle requires explicit tab id: ${JSON.stringify(payload)}`);
    }
    warn('Debug: component lifecycle skipped without explicit tab id', payload);
    return null;
  }

  function requireExplicitTabId(meta = {}, action = 'lifecycle', componentKey = null){
    const tabId = resolveExplicitTabIdFromMeta(meta);
    if(tabId){
      return tabId;
    }
    return reportMissingTabOwnership(action, componentKey, meta);
  }

  function resolveTabIdFromMeta(meta = {}){
    return resolveExplicitTabIdFromMeta(meta);
  }

  namespace.normalizePayloadEnvelope = function normalizePayloadEnvelope(payload, descriptor = {}, meta = {}){
    const componentKey = extractComponentKey(descriptor) || String(meta.type || meta.componentKey || payload?.type || payload?.component || '').trim() || null;
    const config = payload && typeof payload === 'object' ? (payload.config || {}) : {};
    return {
      version: Number(payload?.version || descriptor.schemaVersion || 3) || 3,
      component: componentKey,
      data: cloneForLifecycle(payload?.data ?? payload?.rawData ?? payload?.table ?? null),
      config: cloneForLifecycle(config),
      stats: cloneForLifecycle(payload?.stats ?? config?.stats ?? null),
      styles: cloneForLifecycle(payload?.styles ?? config?.fontStyles ?? config?.style ?? null),
      layout: cloneForLifecycle(payload?.layout ?? payload?.layoutState ?? config?.layout ?? null),
      annotations: cloneForLifecycle(payload?.annotations ?? config?.annotations ?? config?.significance ?? null),
      notes: cloneForLifecycle(payload?.notes ?? config?.notes ?? null),
      meta: {
        type: payload?.type || componentKey,
        sourceVersion: payload?.version ?? null,
        normalizedAt: meta.includeTimestamp === true ? Date.now() : null
      },
      original: cloneForLifecycle(payload || null)
    };
  };

  namespace.diffPayload = function diffPayload(before, after, descriptor = {}, meta = {}){
    const normalize = typeof descriptor.normalizePayload === 'function'
      ? descriptor.normalizePayload
      : namespace.normalizePayloadEnvelope;
    const left = normalize(before, descriptor, meta);
    const right = normalize(after, descriptor, meta);
    const changedPaths = diffPayloadPaths(left, right).slice(0, 200);
    return {
      ok: changedPaths.length === 0,
      changedPaths,
      beforeSignature: payloadSignature(left),
      afterSignature: payloadSignature(right)
    };
  };

  namespace.validatePayload = function validatePayload(payload, descriptor = {}, meta = {}){
    const componentKey = extractComponentKey(descriptor) || meta.componentKey || meta.type || null;
    const errors = [];
    if(!payload || typeof payload !== 'object'){
      errors.push('payload-not-object');
    }
    if(componentKey && payload && typeof payload === 'object'){
      const payloadType = String(payload.type || payload.component || componentKey || '').trim();
      if(payloadType && payloadType !== componentKey){
        errors.push(`payload-type-mismatch:${payloadType}`);
      }
    }
    if(typeof descriptor.validatePayload === 'function'){
      try{
        const custom = descriptor.validatePayload(payload, meta);
        if(custom === false){ errors.push('custom-validator-failed'); }
        if(Array.isArray(custom?.errors)){ errors.push(...custom.errors); }
      }catch(err){
        errors.push(`custom-validator-error:${err?.message || String(err)}`);
      }
    }
    return { ok: errors.length === 0, errors, componentKey };
  };

  function shouldRunLifecycleRoundTripSelfTest(meta = {}){
    if(meta.roundTripSelfTest === false){
      return false;
    }
    if(meta.roundTripSelfTest === true || meta.forceRoundTripSelfTest === true){
      return true;
    }
    if(global.Shared?.__payloadRoundTripSelfTest === true || global.GraphitixPayloadRoundTripSelfTest === true){
      return true;
    }
    try{
      if(global.localStorage?.getItem?.('graphitix.payloadRoundTripSelfTest') === '1'){
        return true;
      }
    }catch(err){
      // localStorage may be unavailable in sandboxed contexts.
    }
    return false;
  }

  function summarizeTopLevelChangedKeys(changedPaths = []){
    if(!Array.isArray(changedPaths) || !changedPaths.length){
      return [];
    }
    const keys = new Set();
    changedPaths.forEach(path => {
      const top = String(path || '').split('.')[0].trim();
      if(top){
        keys.add(top);
      }
    });
    return Array.from(keys);
  }

  namespace.roundTripPayload = function roundTripPayload(workspace, payload, meta = {}){
    const componentKey = meta.componentKey || meta.type || workspace?.type || null;
    const descriptor = namespace.getDescriptor(componentKey) || workspace?.__lifecycleDescriptor || { componentKey };
    if(!workspace || typeof workspace.loadFromPayload !== 'function' || typeof workspace.getPayload !== 'function'){
      return { skipped: true, reason: 'missing-payload-hooks', componentKey };
    }
    if(!shouldRunLifecycleRoundTripSelfTest(meta)){
      return { ok: true, skipped: true, reason: 'disabled', componentKey };
    }
    let beforeRuntime = null;
    let beforePayload = null;
    try{
      const payloadReadMeta = { ...meta, componentKey, reason: `${meta.reason || 'round-trip'}:capture-before-payload` };
      beforePayload = cloneForLifecycle(workspace.getPayload(payloadReadMeta));
      if(typeof workspace.captureRuntimeState === 'function'){
        beforeRuntime = cloneForLifecycle(workspace.captureRuntimeState({ ...meta, componentKey, reason: `${meta.reason || 'round-trip'}:capture-runtime` }));
      }
      const testPayload = cloneForLifecycle(payload || beforePayload || null);
      const validation = namespace.validatePayload(testPayload, descriptor, meta);
      if(!validation.ok){
        warn('Debug: lifecycle payload validation failed before round-trip', { componentKey, tabId: resolveTabIdFromMeta(meta), errors: validation.errors });
      }
      workspace.loadFromPayload(cloneForLifecycle(testPayload), {
        ...meta,
        componentKey,
        reason: `${meta.reason || 'round-trip'}:apply-test-payload`,
        skipDraw: true,
        skipInitialDraw: true,
        skipPayloadSizing: true,
        roundTripSelfTest: true
      });
      const after = cloneForLifecycle(workspace.getPayload({
        ...payloadReadMeta,
        reason: `${meta.reason || 'round-trip'}:capture-after-payload`
      }));
      const diff = namespace.diffPayload(testPayload, after, descriptor, meta);
      const changedTopLevelKeys = summarizeTopLevelChangedKeys(diff.changedPaths);
      if(!diff.ok){
        warn('Debug: lifecycle payload round-trip mismatch', {
          componentKey,
          tabId: resolveTabIdFromMeta(meta),
          changedPaths: diff.changedPaths.slice(0, 50),
          changedTopLevelKeys,
          totalChangedPaths: diff.changedPaths.length,
          reason: meta.reason || 'round-trip'
        });
      }else{
        debug('Debug: lifecycle payload round-trip passed', { componentKey, tabId: resolveTabIdFromMeta(meta), reason: meta.reason || 'round-trip' });
      }
      return { ...diff, skipped: false, validation, changedTopLevelKeys };
    }catch(err){
      console.error('lifecycle payload round-trip error', { componentKey, tabId: resolveTabIdFromMeta(meta), err });
      return { ok: false, skipped: false, error: err?.message || String(err), changedPaths: ['<round-trip-error>'], changedTopLevelKeys: ['<round-trip-error>'] };
    }finally{
      if(beforePayload && typeof workspace.loadFromPayload === 'function'){
        try{
          workspace.loadFromPayload(cloneForLifecycle(beforePayload), {
            ...meta,
            componentKey,
            reason: `${meta.reason || 'round-trip'}:restore-before-payload`,
            skipDraw: true,
            skipInitialDraw: true,
            skipPayloadSizing: true,
            roundTripSelfTestRestore: true
          });
        }catch(err){ console.error('lifecycle round-trip payload restore error', { componentKey, err }); }
      }
      if(beforeRuntime && typeof workspace.applyRuntimeState === 'function'){
        try{ workspace.applyRuntimeState(beforeRuntime, { ...meta, componentKey, reason: `${meta.reason || 'round-trip'}:restore-runtime` }); }
        catch(err){ console.error('lifecycle round-trip runtime restore error', { componentKey, err }); }
      }
    }
  };

  namespace.normalizeRenderCacheEnvelope = function normalizeRenderCacheEnvelope(cache, meta = {}, descriptor = {}){
    const componentKey = extractComponentKey(descriptor) || meta.componentKey || meta.type || cache?.__graphitixRenderCache?.type || null;
    const wrapper = meta.renderCache || cache?.__graphitixRenderCache || {};
    return {
      version: 2,
      component: componentKey,
      tabId: wrapper.tabId || meta.tabId || meta.tab?.id || null,
      payloadSignature: wrapper.payloadSignature ?? meta.payloadSignature ?? meta.tab?.payloadSignature ?? null,
      layoutSignature: wrapper.layoutSignature ?? meta.layoutSignature ?? meta.tab?.layoutSignature ?? null,
      createdAt: wrapper.createdAt || wrapper.capturedAt || Date.now(),
      sections: cloneForLifecycle(cache || {}),
      graphicKey: cache?.__graphitixRenderCache?.graphicKey || descriptor.renderCache?.graphicKey || null
    };
  };

  namespace.createRenderCacheValidator = function createRenderCacheValidator(descriptor = {}){
    return function descriptorRenderCacheValidator(cache, meta = {}){
      const spec = descriptor.renderCache || descriptor.cache || {};
      return namespace.validateRenderCache(cache, meta, {
        componentKey: extractComponentKey(descriptor),
        requireGraph: spec.requireGraph !== false,
        graph: spec.graph || {
          selectors: spec.selectors || spec.graphSelectors || [],
          markupPattern: spec.markupPattern || spec.graphMarkupPattern || undefined
        },
        requiredSections: spec.requiredSections || [],
        sections: spec.sections || {}
      });
    };
  };

  namespace.createAsyncScope = function createAsyncScope(componentKey, options = {}){
    const key = String(componentKey || options.componentKey || 'component');
    const tabScopes = new Map();
    function isStrict(meta = {}){
      return !!(
        meta.strictAsyncScope === true
        || meta.strictRuntimeOwner === true
        || namespace.__strictRuntimeOwnership === true
        || isDebugEnabled()
        || (typeof process !== 'undefined' && process?.env?.NODE_ENV === 'test')
      );
    }
    function missingTab(action, meta = {}){
      const payload = { componentKey: key, reason: meta.reason || action };
      if(isStrict(meta)){
        throw new Error(`componentLifecycle async scope requires an explicit tab id: ${JSON.stringify(payload)}`);
      }
      warn('Debug: component lifecycle async scope missing tab id', payload);
      return null;
    }
    function getScope(tabId, action = 'async-scope', meta = {}){
      const id = String(tabId || '').trim();
      if(!id){
        return missingTab(action, meta);
      }
      let scope = tabScopes.get(id);
      if(!scope){
        scope = { generation: 0, timers: new Set(), rafs: new Set(), promises: new Set(), cleanups: new Set() };
        tabScopes.set(id, scope);
      }
      return scope;
    }
    function makeMeta(meta = {}){
      const tabId = resolveExplicitTabIdFromMeta(meta);
      const scope = getScope(tabId, 'get-meta', meta);
      if(!scope){
        return null;
      }
      return { ...meta, componentKey: key, tabId, asyncGeneration: scope.generation };
    }
    function isCurrent(meta = {}){
      const tabId = resolveExplicitTabIdFromMeta(meta);
      const scope = getScope(tabId, 'is-current', meta);
      if(!scope){
        return false;
      }
      return Number(meta.asyncGeneration) === Number(scope.generation);
    }
    function notifySettlement(tabId, reason){
      namespace.emitLifecycleEvent({componentKey:key,tabId,action:'async-settled',reason});
    }
    return {
      getMeta: makeMeta,
      isCurrent,
      nextToken(meta = {}){
        const tabId = resolveExplicitTabIdFromMeta(meta);
        const scope = getScope(tabId, 'next-token', meta);
        if(!scope){
          return null;
        }
        scope.generation += 1;
        return { ...meta, componentKey: key, tabId, asyncGeneration: scope.generation };
      },
      setTimeout(meta, fn, delay = 0){
        const scoped = makeMeta(meta || {});
        if(!scoped){
          return null;
        }
        const scope = getScope(scoped.tabId);
        const timer = global.setTimeout(() => {
          scope.timers.delete(timer);
          try{
            if(isCurrent(scoped)){
              fn(scoped);
            }else{
              debug('Debug: lifecycle async timeout skipped stale scope', { componentKey: key, tabId: scoped.tabId });
            }
          }finally{
            notifySettlement(scoped.tabId,scoped.reason || 'owner-timeout');
          }
        }, Math.max(0, Number(delay) || 0));
        scope.timers.add(timer);
        return timer;
      },
      clearTimeout(timer){
        if(timer == null){
          return false;
        }
        let cleared = false;
        tabScopes.forEach((scope,tabId) => {
          if(scope?.timers?.has?.(timer)){
            try{ global.clearTimeout(timer); }catch(_err){}
            scope.timers.delete(timer);
            cleared = true;
            notifySettlement(tabId,'owner-timeout-cancelled');
          }
        });
        return cleared;
      },
      requestAnimationFrame(meta, fn, onStale){
        const scoped = makeMeta(meta || {});
        if(!scoped){
          return null;
        }
        const scope = getScope(scoped.tabId);
        const schedule = typeof global.requestAnimationFrame === 'function'
          ? global.requestAnimationFrame.bind(global)
          : cb => global.setTimeout(cb, 0);
        const cancel = typeof global.cancelAnimationFrame === 'function'
          ? global.cancelAnimationFrame.bind(global)
          : id => global.clearTimeout(id);
        let entry = null;
        const raf = schedule(() => {
          if(entry){
            scope.rafs.delete(entry);
          }
          try{
            if(isCurrent(scoped)){
              fn(scoped);
            }else{
              debug('Debug: lifecycle async frame skipped stale scope', { componentKey: key, tabId: scoped.tabId });
              if(typeof onStale === 'function'){
                onStale(scoped);
              }
            }
          }finally{
            // A synchronous frame can enqueue further owner work. Notify only
            // after its callback has established the resulting barrier state.
            notifySettlement(scoped.tabId,scoped.reason || 'owner-frame');
          }
        });
        entry = { id: raf, cancel };
        scope.rafs.add(entry);
        return raf;
      },
      cancelAnimationFrame(rafId){
        if(rafId == null){
          return false;
        }
        let cancelled = false;
        tabScopes.forEach((scope,tabId) => {
          if(!scope?.rafs){
            return;
          }
          Array.from(scope.rafs).forEach(entry => {
            if(entry?.id === rafId){
              try{ entry.cancel(entry.id); }catch(_err){}
              scope.rafs.delete(entry);
              cancelled = true;
              notifySettlement(tabId,'owner-frame-cancelled');
            }
          });
        });
        return cancelled;
      },
      registerCleanup(meta, cleanup){
        if(typeof cleanup !== 'function'){
          return () => {};
        }
        const scoped = makeMeta(meta || {});
        if(!scoped){
          return () => {};
        }
        const scope = getScope(scoped.tabId);
        if(!scope){
          return () => {};
        }
        scope.cleanups.add(cleanup);
        return () => {
          try{ scope.cleanups.delete(cleanup); }catch(_err){}
        };
      },
      runPromise(meta, promise, onResolve, onReject){
        const scoped = makeMeta(meta || {});
        if(!scoped){
          return Promise.resolve(promise);
        }
        const scope = getScope(scoped.tabId);
        const wrapped = Promise.resolve(promise)
          .then(value => {
            if(isCurrent(scoped) && typeof onResolve === 'function'){
              return onResolve(value, scoped);
            }
            return value;
          })
          .catch(err => {
            if(isCurrent(scoped) && typeof onReject === 'function'){
              return onReject(err, scoped);
            }
            throw err;
          })
          .finally(() => {
            // Acceptance callbacks can themselves publish asynchronously.
            // Release the owner barrier only after that work has settled.
            if(scope.promises.delete(wrapped)){
              notifySettlement(scoped.tabId,scoped.reason || 'owner-promise');
            }
          });
        scope.promises.add(wrapped);
        return wrapped;
      },
      snapshot(tabId, meta = {}){
        const id = String(tabId || '').trim();
        const scope = getScope(id, 'snapshot', { ...meta, tabId: id });
        if(!scope){
          return null;
        }
        return {
          componentKey: key,
          tabId: id,
          generation: scope.generation,
          pending: {
            timers: scope.timers.size,
            animationFrames: scope.rafs.size,
            promises: scope.promises.size,
            cleanups: scope.cleanups.size
          },
          idle: scope.timers.size === 0
            && scope.rafs.size === 0
            && scope.promises.size === 0
        };
      },
      cancelAllForTab(tabId, reason = 'cancel-all'){
        const id = String(tabId || '').trim();
        const scope = getScope(id, 'cancel-all', { tabId: id, reason });
        if(!scope){
          return false;
        }
        scope.generation += 1;
        scope.cleanups?.forEach(cleanup => {
          try{ cleanup({ componentKey: key, tabId: id, reason }); }
          catch(err){ warn('Debug: lifecycle async cleanup failed', { componentKey: key, tabId: id, reason, err: err?.message || String(err) }); }
        });
        scope.timers.forEach(timer => { try{ global.clearTimeout(timer); }catch(_err){} });
        scope.timers.clear();
        scope.rafs.forEach(entry => { try{ entry.cancel(entry.id); }catch(_err){} });
        scope.rafs.clear();
        scope.promises.clear();
        debug('Debug: lifecycle async scope cancelled', { componentKey: key, tabId: id, generation: scope.generation, reason });
        notifySettlement(id,reason);
        return true;
      }
    };
  };

  namespace.scheduleComponentFrame = function scheduleComponentFrame(component, componentKey, meta = {}, fn, onStale = null){
    if(typeof fn !== 'function'){
      return null;
    }
    const tabId = requireExplicitTabId({ ...(meta || {}), tab: meta?.tab || meta?.tabLike || null }, 'component-frame', componentKey || component?.__componentKey || null);
    if(!tabId){
      return null;
    }
    const key = componentKey || component?.__componentKey || meta?.componentKey || 'component';
    const scope = component.__asyncScope || namespace.createAsyncScope(key);
    component.__asyncScope = scope;
    return scope.requestAnimationFrame({
      ...(meta || {}),
      tabId,
      componentKey: key,
      reason: meta?.reason || 'component-frame'
    }, scoped => fn(scoped), scoped => {
      if(typeof onStale === 'function'){
        onStale(scoped);
      }
    });
  };

  namespace.scheduleComponentTimeout = function scheduleComponentTimeout(component, componentKey, meta = {}, fn, delay = 0){
    if(typeof fn !== 'function'){
      return null;
    }
    const tabId = requireExplicitTabId({ ...(meta || {}), tab: meta?.tab || meta?.tabLike || null }, 'component-timeout', componentKey || component?.__componentKey || null);
    if(!tabId){
      return null;
    }
    const key = componentKey || component?.__componentKey || meta?.componentKey || 'component';
    const scope = component.__asyncScope || namespace.createAsyncScope(key);
    component.__asyncScope = scope;
    return scope.setTimeout({
      ...(meta || {}),
      tabId,
      componentKey: key,
      reason: meta?.reason || 'component-timeout'
    }, scoped => fn(scoped), delay);
  };

  namespace.clearComponentTimeout = function clearComponentTimeout(component, timer){
    if(timer == null){
      return false;
    }
    const scope = component?.__asyncScope || null;
    if(scope && typeof scope.clearTimeout === 'function' && scope.clearTimeout(timer)){
      return true;
    }
    try{ global.clearTimeout(timer); return true; }catch(_err){ return false; }
  };

  namespace.cancelComponentFrame = function cancelComponentFrame(component, frameId){
    if(frameId == null){
      return false;
    }
    const scope = component?.__asyncScope || null;
    if(scope && typeof scope.cancelAnimationFrame === 'function' && scope.cancelAnimationFrame(frameId)){
      return true;
    }
    try{
      if(typeof global.cancelAnimationFrame === 'function'){
        global.cancelAnimationFrame(frameId);
      }else{
        global.clearTimeout(frameId);
      }
      return true;
    }catch(_err){
      return false;
    }
  };

  namespace.createTabScopedFrameDebouncer = function createTabScopedFrameDebouncer(component, componentKey, fn, options = {}){
    if(typeof fn !== 'function'){
      return function noopScopedFrameDebounce(){ return null; };
    }
    const key = String(componentKey || component?.__componentKey || options.componentKey || 'component');
    const pendingByTab = new Map();
    const cleanupRegistered = new Set();

    function clearTab(tabId){
      const id = String(tabId || '').trim();
      if(id){
        pendingByTab.delete(id);
      }
    }

    function ensureCleanup(tabId){
      const id = String(tabId || '').trim();
      if(!id || cleanupRegistered.has(id)){
        return;
      }
      const scope = component.__asyncScope || namespace.createAsyncScope(key);
      component.__asyncScope = scope;
      if(scope && typeof scope.registerCleanup === 'function'){
        scope.registerCleanup({ tabId: id, componentKey: key, reason: 'tab-scoped-frame-debouncer-cleanup' }, () => {
          pendingByTab.delete(id);
        });
      }
      cleanupRegistered.add(id);
    }

    const mergeOptions = typeof options.mergeOptions === 'function'
      ? options.mergeOptions
      : namespace.mergeDrawOptions;

    function mergePendingArgs(previousArgs, nextArgs){
      const previousFirst = previousArgs?.[0];
      const nextFirst = nextArgs?.[0];
      if(typeof mergeOptions !== 'function'
        || !isPlainDrawObject(previousFirst)
        || !isPlainDrawObject(nextFirst)){
        return nextArgs;
      }
      const mergedFirst = mergeOptions(previousFirst, nextFirst);
      return [mergedFirst || nextFirst, ...nextArgs.slice(1)];
    }

    const debounced = function tabScopedFrameDebounced(...args){
      const firstArg = args[0] && typeof args[0] === 'object' ? args[0] : {};
      const meta = {
        ...(firstArg || {}),
        tabId: firstArg.tabId || firstArg.workspaceTabId || firstArg.tab?.id || firstArg.__workspaceSessionMeta?.tabId || null,
        componentKey: key,
        reason: firstArg.reason || firstArg.source || options.reason || 'tab-scoped-frame-debounce'
      };
      const tabId = requireExplicitTabId(meta, 'tab-scoped-frame-debounce', key);
      if(!tabId){
        return null;
      }
      ensureCleanup(tabId);
      const existing = pendingByTab.get(tabId) || { scheduled: false, args: null, context: null };
      existing.args = existing.args
        ? mergePendingArgs(existing.args, args)
        : args;
      existing.context = this;
      pendingByTab.set(tabId, existing);
      if(existing.scheduled){
        return existing.handle || true;
      }
      existing.scheduled = true;
      const scope = component.__asyncScope || namespace.createAsyncScope(key);
      component.__asyncScope = scope;
      let handle = null;
      const clearPending = () => {
        const pending = pendingByTab.get(tabId);
        if(!pending || (handle != null && pending.handle !== handle)){
          return null;
        }
        pendingByTab.delete(tabId);
        pending.scheduled = false;
        return pending;
      };
      handle = scope.requestAnimationFrame({ ...meta, tabId }, () => {
        const pending = clearPending();
        if(!pending){
          return;
        }
        const traceMarker = global.Shared?.hot?.isPasteTraceEnabled?.() === true
          ? global.Shared.hot.markPasteTrace
          : null;
        const drawStartedAt = (global.performance && typeof global.performance.now === 'function')
          ? global.performance.now()
          : Date.now();
        traceMarker?.(tabId, 'component-draw-start', {
          componentKey: key,
          reason: meta.reason || options.reason || 'tab-scoped-frame-debounce'
        });
        try{
          const result = fn.apply(pending.context, pending.args || []);
          if(result && typeof result.then === 'function'){
            const publication = result.then(() => {
              traceMarker?.(tabId, 'component-draw-end', {
                componentKey: key,
                reason: meta.reason || options.reason || 'tab-scoped-frame-debounce',
                drawDurationMs: Number((((global.performance && typeof global.performance.now === 'function')
                  ? global.performance.now() : Date.now()) - drawStartedAt).toFixed(3))
              });
            }, error => {
              traceMarker?.(tabId, 'component-draw-end', {
                componentKey: key,
                reason: meta.reason || options.reason || 'tab-scoped-frame-debounce',
                drawDurationMs: Number((((global.performance && typeof global.performance.now === 'function')
                  ? global.performance.now() : Date.now()) - drawStartedAt).toFixed(3)),
                error: error?.message || String(error)
              });
              throw error;
            });
            // The animation-frame receipt has been consumed, but the
            // scheduled owner's graph/report publication is still running.
            scope.runPromise({...meta,tabId},publication);
          }else{
            traceMarker?.(tabId, 'component-draw-end', {
              componentKey: key,
              reason: meta.reason || options.reason || 'tab-scoped-frame-debounce',
              drawDurationMs: Number((((global.performance && typeof global.performance.now === 'function')
                ? global.performance.now() : Date.now()) - drawStartedAt).toFixed(3))
            });
          }
        }catch(error){
          traceMarker?.(tabId, 'component-draw-end', {
            componentKey: key,
            reason: meta.reason || options.reason || 'tab-scoped-frame-debounce',
            drawDurationMs: Number((((global.performance && typeof global.performance.now === 'function')
              ? global.performance.now() : Date.now()) - drawStartedAt).toFixed(3)),
            error: error?.message || String(error)
          });
          throw error;
        }
      }, staleMeta => {
        const pending = pendingByTab.get(tabId) || null;
        if(!pending || (handle != null && pending.handle !== handle)){
          return;
        }
        pending.scheduled = false;
        pending.handle = null;
        const retryAllowed = options.retryOnStale === true
          && (typeof options.shouldRetryStale !== 'function'
            || options.shouldRetryStale({
              component,
              componentKey: key,
              tabId,
              meta: staleMeta || meta,
              args: pending.args || [],
              context: pending.context
            }) !== false);
        if(!retryAllowed){
          pendingByTab.delete(tabId);
          try{
            options.onStaleDiscard?.({
              component,
              componentKey: key,
              tabId,
              meta: staleMeta || meta,
              args: pending.args || [],
              context: pending.context
            });
          }catch(err){
            console.error('componentLifecycle tab-scoped stale discard handler error', {
              componentKey: key,
              tabId,
              err
            });
          }
          return;
        }
        debug('Debug: component lifecycle tab-scoped frame requeued after stale generation', {
          componentKey: key,
          tabId,
          reason: meta.reason || options.reason || 'tab-scoped-frame-debounce'
        });
        debounced.apply(pending.context, pending.args || []);
      });
      if(handle == null){
        pendingByTab.delete(tabId);
        existing.scheduled = false;
        existing.handle = null;
        return null;
      }
      existing.handle = handle;
      return handle;
    };

    debounced.hasPending = function hasPending(tabLike){
      const tabId = String(typeof tabLike === 'string' ? tabLike : tabLike?.id || '').trim();
      return !!tabId && pendingByTab.get(tabId)?.scheduled === true;
    };

    debounced.clear = function clearDebounced(tabLike){
      const tabId = typeof tabLike === 'string' ? tabLike : tabLike?.id;
      clearTab(tabId);
    };
    debounced.clearAll = function clearAllDebounced(){
      pendingByTab.clear();
    };
    return debounced;
  };

  namespace.createStateModel = function createStateModel(componentKey, factories = {}){
    const key = String(componentKey || 'component');
    const getRecord = (tabLike, meta = {}) => {
      const tabId = String((tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || meta.tabId || meta.workspaceTabId || meta.tab?.id || '').trim();
      if(!tabId){
        return reportMissingTabOwnership('state-model', key, meta);
      }
      const record = Shared.workspaceTabs?.ensureSessionRecord?.(tabId, key, { ...(meta || {}), reason: meta.reason || 'state-model' }) || null;
      if(!record){
        warn('Debug: lifecycle state model missing session record', { componentKey: key, tabId, reason: meta.reason || 'state-model' });
        return null;
      }
      record.runtime = record.runtime || {};
      record.runtime.__stateModel = record.runtime.__stateModel || {};
      record.runtime.__stateModel[key] = record.runtime.__stateModel[key] || {};
      return record.runtime.__stateModel[key];
    };
    const ensureBucket = (tabLike, bucket, factory, meta = {}) => {
      const model = getRecord(tabLike, meta);
      if(!model){
        return null;
      }
      if(!model[bucket]){
        model[bucket] = typeof factory === 'function' ? factory() : {};
      }
      return model[bucket];
    };
    const api = {
      componentKey: key,
      payload: (tabLike, meta = {}) => ensureBucket(tabLike, 'payload', factories.payload, meta),
      runtime: (tabLike, meta = {}) => ensureBucket(tabLike, 'runtime', factories.runtime, meta),
      ui: (tabLike, meta = {}) => ensureBucket(tabLike, 'ui', factories.ui, meta),
      layout: (tabLike, meta = {}) => ensureBucket(tabLike, 'layout', factories.layout, meta),
      cache: (tabLike, meta = {}) => ensureBucket(tabLike, 'cache', factories.cache, meta),
      async: (tabLike, meta = {}) => ensureBucket(tabLike, 'async', factories.async, meta),
      set(tabLike, bucket, value, meta = {}){
        const model = getRecord(tabLike, meta);
        if(!model){ return null; }
        model[bucket] = cloneForLifecycle(value);
        return model[bucket];
      },
      merge(tabLike, bucket, value, meta = {}){
        const model = getRecord(tabLike, meta);
        if(!model){ return null; }
        const current = model[bucket] && typeof model[bucket] === 'object' && !Array.isArray(model[bucket]) ? model[bucket] : {};
        const incoming = value && typeof value === 'object' && !Array.isArray(value) ? value : { value };
        model[bucket] = { ...current, ...cloneForLifecycle(incoming) };
        return model[bucket];
      },
      clear(tabLike, bucket, meta = {}){
        const model = getRecord(tabLike, meta);
        if(!model){ return false; }
        if(bucket){ delete model[bucket]; }
        else { Object.keys(model).forEach(keyName => { delete model[keyName]; }); }
        return true;
      },
      snapshot(tabLike, meta = {}){
        const model = getRecord(tabLike, meta);
        return model ? cloneForLifecycle(model) : null;
      },
      all: (tabLike, meta = {}) => getRecord(tabLike, meta)
    };
    return api;
  };



  function resolveRuntimeOwnerKey(componentOrKey){
    if(componentOrKey && typeof componentOrKey === 'object'){
      return String(componentOrKey.__componentKey || componentOrKey.type || componentOrKey.componentKey || '').trim();
    }
    return String(componentOrKey || '').trim();
  }

  function getRuntimeOwnerSnapshotKey(componentKey){
    const key = String(componentKey || '').trim();
    return key ? `__workspaceTabs__:${key}` : '';
  }

  function runtimeOwnerStrict(meta = {}){
    return !!(
      meta.strictRuntimeOwner === true
      || namespace.__strictRuntimeOwnership === true
      || (isDebugEnabled() && meta.allowMissingTabId !== true)
    );
  }

  function resolveRuntimeOwnerTab(meta = {}){
    const tabLike = meta.tab || meta.tabLike || meta.tabId || meta.workspaceTabId || null;
    const hasExplicitTab = !!(tabLike && (typeof tabLike === 'object' ? tabLike.id != null : String(tabLike).trim()));
    const tab = hasExplicitTab
      ? (global.Shared?.workspaceTabs?.resolveTab?.(tabLike) || null)
      : null;
    const tabId = String(tab?.id || (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || '').trim();
    return { tab, tabId };
  }

  function reportRuntimeOwnerViolation(message, payload = {}, meta = {}){
    if(runtimeOwnerStrict(meta)){
      throw new Error(`${message}: ${JSON.stringify(payload)}`);
    }
    warn(message, payload);
    return null;
  }

  function runtimeSnapshotMatchesOwner(snapshot, componentKey, tabId){
    if(!snapshot || typeof snapshot !== 'object'){
      return false;
    }
    // All identity claims must agree; the outer record and legacy mirror
    // cannot override the authoritative owner stamp.
    const records = [snapshot, snapshot.__runtimeOwner, snapshot.__internalState,
      snapshot.ownedRuntime, snapshot.ownedRuntime?.__runtimeOwner];
    return records.every(record => !record || (
      [record.tabId, record.workspaceTabId].every(id => id == null || String(id).trim() === tabId)
      && (record.componentKey == null || String(record.componentKey).trim() === componentKey)
    ));
  }

  namespace.runtimeSnapshotMatchesOwner = runtimeSnapshotMatchesOwner;

  // Legacy module mirrors were never an archive authority. Preserve the
  // explicit snapshot and documented fields, not its duplicate projection.
  function withoutLegacyRuntimeMirror(snapshot){
    if(!snapshot || !Object.prototype.hasOwnProperty.call(snapshot, '__internalState')){ return snapshot; }
    const { __internalState, ...canonical } = snapshot;
    return canonical;
  }

  // Snapshot provenance belongs to the lifetime of the indexed tab object,
  // not its reusable string ID or the active component's draw generation.
  const runtimeOwnerLifetimes = new WeakMap();
  let nextRuntimeOwnerLifetime = 0;

  function getRuntimeOwnerLifetime(tab, componentKey){
    if(!tab){ return null; }
    const session = global.Shared?.workspaceTabs?.getSessionRecord?.(tab, componentKey);
    const identity = session || tab;
    let lifetime = runtimeOwnerLifetimes.get(identity);
    if(!lifetime){
      lifetime = { id: ++nextRuntimeOwnerLifetime, sequence: 0 };
      runtimeOwnerLifetimes.set(identity, lifetime);
    }
    return lifetime;
  }

  function runtimeSnapshotIsCurrent(snapshot, tab, componentKey){
    const stamp = snapshot?.__runtimeOwner;
    if(stamp?.version !== 3 && stamp?.lifetime == null){ return true; } // Legacy runtime input.
    const lifetime = getRuntimeOwnerLifetime(tab, componentKey);
    return !!lifetime && stamp.lifetime === lifetime.id
      && stamp.sequence === lifetime.sequence
      && stamp.userRevision === getComponentWorkRevision(tab)
      && stamp.payloadVersion === (Number(tab.payloadVersion) || 0);
  }

  namespace.resolveComponentRuntimeOwner = function resolveComponentRuntimeOwner(componentKey, meta = {}, tabLike = null){
    const references = [tabLike, meta.tab, meta.tabLike, meta.tabId, meta.workspaceTabId];
    const explicitIds = references.map(value => typeof value === 'object' ? value?.id : value);
    const tabId = String(explicitIds.find(id => id != null && String(id).trim()) || '').trim();
    const tabs = global.Main?.session?.workspaceState?.tabs;
    const tab = Array.isArray(tabs) ? tabs.find(item => String(item?.id || '') === tabId) : null;
    if(!tabId || explicitIds.some(id => id != null && String(id).trim() !== tabId)
      || (Array.isArray(tabs) && (!tab || (tab.type && tab.type !== componentKey)
        || references.some(ref => ref && typeof ref === 'object' && ref !== tab)))){
      return null;
    }
    return { ...meta, ...(tab ? { tab } : {}), tabId, componentKey };
  };

  namespace.prepareComponentRuntimeRestore = function prepareComponentRuntimeRestore(componentKey, snapshot, meta = {}){
    const owner = namespace.resolveComponentRuntimeOwner(componentKey, meta);
    if(!owner){ return null; }
    if(snapshot != null && (!runtimeSnapshotMatchesOwner(snapshot, componentKey, owner.tabId)
      || (owner.tab && typeof owner.tab === 'object' && !runtimeSnapshotIsCurrent(snapshot, owner.tab, componentKey)))){
      return null;
    }
    return { snapshot: withoutLegacyRuntimeMirror(snapshot), meta: owner };
  };

  function buildOwnedRuntimeSnapshot(componentKey, snapshot, tabId, meta = {}){
    const owned = namespace.sanitizeRuntimeSnapshot(withoutLegacyRuntimeMirror(snapshot), {
      ...(meta || {}),
      componentKey,
      tabId,
      reason: meta.reason || 'runtime-owner-hydrate'
    }) || {};
    const tab = global.Shared?.workspaceTabs?.resolveTab?.(tabId) || null;
    if(tab){ global.Shared?.workspaceTabs?.ensureSessionRecord?.(tab, componentKey, meta); }
    const lifetime = getRuntimeOwnerLifetime(tab, componentKey);
    // Re-publishing an already captured record cannot make its provenance newer.
    const priorStamp = snapshot.__runtimeOwner;
    const provenance = priorStamp?.lifetime != null
      ? { lifetime: priorStamp.lifetime, sequence: priorStamp.sequence,
          userRevision: priorStamp.userRevision, payloadVersion: priorStamp.payloadVersion }
      : (lifetime ? { lifetime: lifetime.id, sequence: ++lifetime.sequence,
          userRevision: getComponentWorkRevision(tab), payloadVersion: Number(tab.payloadVersion) || 0 } : {});
    owned.__runtimeOwner = {
      version: lifetime ? 3 : 2,
      componentKey,
      tabId,
      ...provenance,
      storedAt: Date.now(),
      reason: meta.reason || 'runtime-owner-hydrate'
    };
    if(!owned.tabId && tabId){
      owned.tabId = tabId;
    }
    if(!owned.componentKey){
      owned.componentKey = componentKey;
    }
    return owned;
  }

  function storeOwnedRuntimeSnapshot(componentOrKey, componentKey, tab, tabId, owned, meta = {}){
    const snapshotKey = getRuntimeOwnerSnapshotKey(componentKey);
    try{
      const workspace = global.Shared?.workspaceTabs;
      if(typeof workspace?.setRuntimeSnapshot === 'function'){
        const stored = workspace.setRuntimeSnapshot(tab || tabId || null, snapshotKey, owned, {
          ...(meta || {}),
          tabId,
          reason: meta.reason || 'runtime-owner-hydrate'
        });
        if(!stored){ return null; }
      }
    }catch(err){
      warn('Debug: component runtime owner workspace store failed', { componentKey, tabId, err: err?.message || String(err) });
      return null;
    }
    try{
      const runtime = global.Shared?.workspaceTabs?.getSessionRuntime?.(tab || tabId || null, componentKey, { ...(meta || {}), tabId, reason: meta.reason || 'runtime-owner-session-store' }) || null;
      if(runtime && runtime.componentRuntimeSnapshot){
        delete runtime.componentRuntimeSnapshot;
      }
      if(runtime && runtime.runtimeOwner){
        delete runtime.runtimeOwner;
      }
    }catch(err){
      warn('Debug: component runtime owner session store failed', { componentKey, tabId, err: err?.message || String(err) });
    }
    return owned;
  }

  namespace.createRuntimeOwner = function createRuntimeOwner(componentOrKey, options = {}){
    const componentKey = resolveRuntimeOwnerKey(componentOrKey) || resolveRuntimeOwnerKey(options.componentKey || options.type);
    if(!componentKey){
      throw new Error('componentLifecycle.createRuntimeOwner requires a component key');
    }
    const snapshotKey = getRuntimeOwnerSnapshotKey(componentKey);
    const createDefaultRecord = typeof options.createDefaultRecord === 'function'
      ? options.createDefaultRecord
      : (typeof options.createRecord === 'function' ? options.createRecord : null);
    const normalizeRecord = typeof options.normalizeRecord === 'function' ? options.normalizeRecord : null;
    const requireSessionRuntimeByDefault = options.requireSessionRuntime !== false;
    const resolveOwner = (meta = {}) => {
      const resolved = resolveRuntimeOwnerTab(meta);
      if(!resolved.tabId){
        return reportRuntimeOwnerViolation('Debug: component runtime owner missing tab id', {
          componentKey,
          reason: meta.reason || 'runtime-owner'
        }, meta);
      }
      const ownerMeta = namespace.resolveComponentRuntimeOwner(componentKey, {
        ...meta, tab: meta.tab || resolved.tab || resolved.tabId
      });
      if(!ownerMeta){
        return reportRuntimeOwnerViolation('Debug: component runtime owner rejected unindexed or conflicting tab', {
          componentKey, tabId: resolved.tabId, reason: meta.reason || 'runtime-owner'
        }, meta);
      }
      return { tabId: ownerMeta.tabId, tab: typeof ownerMeta.tab === 'object' ? ownerMeta.tab : resolved.tab };
    };
    const read = (meta = {}) => {
      const resolved = resolveOwner(meta);
      if(!resolved){ return null; }
      let snapshot = null;
      try{
        snapshot = global.Shared?.workspaceTabs?.getRuntimeSnapshot?.(resolved.tab || resolved.tabId, snapshotKey, { ...(meta || {}), tabId: resolved.tabId, reason: meta.reason || 'runtime-owner-read' }) || null;
      }catch(err){
        warn('Debug: component runtime owner session read failed', { componentKey, tabId: resolved.tabId, err: err?.message || String(err) });
      }
      if(snapshot && !runtimeSnapshotMatchesOwner(snapshot, componentKey, resolved.tabId)){
        return reportRuntimeOwnerViolation('Debug: component runtime owner snapshot rejected', {
          componentKey,
          tabId: resolved.tabId,
          owner: snapshot.__runtimeOwner || null,
          reason: meta.reason || 'runtime-owner-read'
        }, meta);
      }
      return snapshot ? cloneForLifecycle(snapshot) : null;
    };

    const stampRecord = (record, tabId, meta = {}) => {
      if(!record || typeof record !== 'object'){
        return null;
      }
      const owner = record.__runtimeOwner && typeof record.__runtimeOwner === 'object' ? record.__runtimeOwner : null;
      if(!runtimeSnapshotMatchesOwner(record, componentKey, tabId)){
        return reportRuntimeOwnerViolation('Debug: component runtime owner record rejected', {
          componentKey,
          tabId,
          owner: owner || { componentKey: record.componentKey || null, tabId: record.tabId || null },
          reason: meta.reason || 'runtime-owner-record'
        }, meta);
      }
      record.componentKey = record.componentKey || componentKey;
      record.tabId = record.tabId || tabId;
      record.__runtimeOwner = {
        version: 2,
        componentKey,
        tabId,
        storedAt: Date.now(),
        reason: meta.reason || 'runtime-owner-record'
      };
      return record;
    };

    const readRecord = (tabLike = null, meta = {}, recordOptions = {}) => {
      const resolved = resolveOwner({ ...(meta || {}), tab: tabLike || meta.tab || null });
      if(!resolved){ return null; }
      let record = null;
      try{
        record = global.Shared?.workspaceTabs?.getOwnedRuntimeRecord?.(resolved.tab || resolved.tabId, componentKey, {
          ...(meta || {}),
          tabId: resolved.tabId,
          reason: meta.reason || 'runtime-owner-record-read'
        }) || null;
      }catch(err){
        warn('Debug: component runtime owner record read failed', { componentKey, tabId: resolved.tabId, err: err?.message || String(err) });
      }
      if(!record){
        return null;
      }
      if(!runtimeSnapshotMatchesOwner(record, componentKey, resolved.tabId)){
        return reportRuntimeOwnerViolation('Debug: component runtime owner record read rejected', {
          componentKey,
          tabId: resolved.tabId,
          owner: record.__runtimeOwner || { componentKey: record.componentKey || null, tabId: record.tabId || null },
          reason: meta.reason || 'runtime-owner-record-read'
        }, meta);
      }
      if(normalizeRecord && recordOptions.normalize !== false){
        record = storeRecord(resolved.tab || resolved.tabId, record, {
          ...(meta || {}),
          tabId: resolved.tabId,
          reason: meta.reason || 'runtime-owner-record-read-normalize'
        }) || record;
      }
      if(recordOptions.requireHydrated === true && record.hydrated !== true){
        return null;
      }
      return record;
    };

    const storeRecord = (tabLike = null, record = null, meta = {}) => {
      const resolved = resolveOwner({ ...(meta || {}), tab: tabLike || meta.tab || null });
      if(!resolved || !record || typeof record !== 'object'){
        return null;
      }
      const stamped = stampRecord(record, resolved.tabId, meta);
      if(!stamped){
        return null;
      }
      const next = normalizeRecord ? (normalizeRecord(stamped, { ...(meta || {}), tabId: resolved.tabId }) || stamped) : stamped;
      try{
        return global.Shared?.workspaceTabs?.setOwnedRuntimeRecord?.(resolved.tab || resolved.tabId, componentKey, next, {
          ...(meta || {}),
          tabId: resolved.tabId,
          reason: meta.reason || 'runtime-owner-record-store'
        }) || null;
      }catch(err){
        warn('Debug: component runtime owner record store failed', { componentKey, tabId: resolved.tabId, err: err?.message || String(err) });
        return null;
      }
    };

    const ensureRecord = (tabLike = null, meta = {}, recordOptions = {}) => {
      const resolved = resolveOwner({ ...(meta || {}), tab: tabLike || meta.tab || null });
      if(!resolved){ return null; }
      const requireSessionRuntime = recordOptions.requireSessionRuntime !== undefined
        ? recordOptions.requireSessionRuntime !== false
        : requireSessionRuntimeByDefault;
      if(requireSessionRuntime && !global.Shared?.workspaceTabs?.getSessionRuntime?.(resolved.tab || resolved.tabId, componentKey, { ...(meta || {}), tabId: resolved.tabId, reason: meta.reason || 'runtime-owner-record-ensure' })){
        warn('Debug: component runtime owner record missing shared runtime', {
          componentKey,
          tabId: resolved.tabId,
          reason: meta.reason || 'runtime-owner-record-ensure'
        });
        return null;
      }
      let record = readRecord(resolved.tab || resolved.tabId, { ...(meta || {}), tabId: resolved.tabId }, { requireHydrated: false });
      if(!record && recordOptions.create !== false){
        record = createDefaultRecord ? createDefaultRecord(resolved.tabId, meta) : { version: 1, componentKey, tabId: resolved.tabId };
      }
      if(!record){
        return null;
      }
      const stored = storeRecord(resolved.tab || resolved.tabId, record, {
        ...(meta || {}),
        tabId: resolved.tabId,
        reason: meta.reason || 'runtime-owner-record-ensure'
      });
      if(recordOptions.requireHydrated === true && stored?.hydrated !== true){
        return null;
      }
      return stored;
    };

    return {
      componentKey,
      snapshotKey,
      hydrate(snapshot, meta = {}){
        const resolved = resolveOwner(meta);
        if(!resolved || !snapshot || typeof snapshot !== 'object'){
          return null;
        }
        if(!runtimeSnapshotMatchesOwner(snapshot, componentKey, resolved.tabId)){
          return reportRuntimeOwnerViolation('Debug: component runtime owner hydrate rejected mismatched snapshot', {
            componentKey,
            tabId: resolved.tabId,
            owner: snapshot.__runtimeOwner || null,
            reason: meta.reason || 'runtime-owner-hydrate'
          }, meta);
        }
        if(resolved.tab && !runtimeSnapshotIsCurrent(snapshot, resolved.tab, componentKey)){
          return null;
        }
        const owned = buildOwnedRuntimeSnapshot(componentKey, snapshot, resolved.tabId, meta);
        return storeOwnedRuntimeSnapshot(componentOrKey, componentKey, resolved.tab, resolved.tabId, owned, meta);
      },
      bind(existing = null, meta = {}){
        const snapshot = existing && typeof existing === 'object' ? existing : read(meta);
        const resolved = resolveOwner(meta);
        if(!resolved || !snapshot || typeof snapshot !== 'object'){
          return null;
        }
        if(!runtimeSnapshotMatchesOwner(snapshot, componentKey, resolved.tabId)){
          return reportRuntimeOwnerViolation('Debug: component runtime owner bind rejected mismatched snapshot', {
            componentKey,
            tabId: resolved.tabId,
            owner: snapshot.__runtimeOwner || null,
            reason: meta.reason || 'runtime-owner-bind'
          }, meta);
        }
        if(resolved.tab && !runtimeSnapshotIsCurrent(snapshot, resolved.tab, componentKey)){ return null; }
        return cloneForLifecycle(withoutLegacyRuntimeMirror(snapshot));
      },
      capture(snapshotOrFactory, meta = {}){
        const snapshot = typeof snapshotOrFactory === 'function'
          ? snapshotOrFactory(meta)
          : snapshotOrFactory;
        if(!snapshot || typeof snapshot !== 'object'){
          return null;
        }
        return this.hydrate(snapshot, { ...meta, reason: meta.reason || 'runtime-owner-capture' });
      },
      get(meta = {}){
        return read(meta);
      },
      getRecord(tabLike = null, meta = {}, recordOptions = {}){
        return readRecord(tabLike, meta, recordOptions);
      },
      ensureRecord(tabLike = null, meta = {}, recordOptions = {}){
        return ensureRecord(tabLike, meta, recordOptions);
      },
      setRecord(tabLike = null, record = null, meta = {}){
        return storeRecord(tabLike, record, meta);
      },
      rememberRecord(tabLike = null, record = null, meta = {}){
        return storeRecord(tabLike, record, { ...(meta || {}), reason: meta.reason || 'runtime-owner-record-remember' });
      },
      bindRecord(tabLike = null, meta = {}, recordOptions = {}){
        return readRecord(tabLike, { ...(meta || {}), reason: meta.reason || 'runtime-owner-record-bind' }, {
          ...(recordOptions || {}),
          requireHydrated: recordOptions.requireHydrated !== false
        });
      },
      captureRecord(recordOrFactory, tabLike = null, meta = {}){
        const record = typeof recordOrFactory === 'function' ? recordOrFactory(meta) : recordOrFactory;
        return storeRecord(tabLike, record, { ...(meta || {}), reason: meta.reason || 'runtime-owner-record-capture' });
      },
      dispose(tabLike = null, meta = {}){
        const resolved = resolveRuntimeOwnerTab({ ...(meta || {}), tab: tabLike || meta.tab || null });
        const tabId = resolved.tabId;
        if(!tabId){
          return reportRuntimeOwnerViolation('Debug: component runtime owner dispose missing tab id', {
            componentKey,
            reason: meta.reason || 'runtime-owner-dispose'
          }, meta) || false;
        }
        let cleared = false;
        try{
          cleared = !!global.Shared?.workspaceTabs?.clearRuntimeSnapshot?.(resolved.tab || tabId, snapshotKey, {
            ...(meta || {}),
            tabId,
            reason: meta.reason || 'runtime-owner-dispose'
          }) || cleared;
        }catch(err){
          warn('Debug: component runtime owner workspace dispose failed', { componentKey, tabId, err: err?.message || String(err) });
        }
        try{
          cleared = !!global.Shared?.workspaceTabs?.clearOwnedRuntimeRecord?.(resolved.tab || tabId, componentKey, {
            reason: meta.reason || 'runtime-owner-dispose'
          }) || cleared;
        }catch(err){
          warn('Debug: component runtime owner session dispose failed', { componentKey, tabId, err: err?.message || String(err) });
        }
        debug('Debug: component runtime owner disposed', {
          componentKey,
          tabId,
          cleared,
          reason: meta.reason || 'runtime-owner-dispose'
        });
        return cleared;
      }
    };
  };

  namespace.rememberComponentRuntimeSnapshot = function rememberComponentRuntimeSnapshot(componentOrKey, snapshot, meta = {}){
    const componentKey = resolveRuntimeOwnerKey(componentOrKey) || resolveRuntimeOwnerKey(meta.componentKey || meta.type);
    if(!componentKey || !snapshot || typeof snapshot !== 'object'){
      return null;
    }
    const owner = namespace.createRuntimeOwner(componentKey);
    const owned = owner.hydrate(snapshot, {
      ...(meta || {}),
      reason: meta.reason || 'remember-component-runtime'
    });
    if(!owned){
      warn('Debug: component runtime snapshot was not remembered without explicit ownership', {
        componentKey,
        tabId: resolveExplicitTabIdFromMeta(meta),
        reason: meta.reason || 'remember-component-runtime'
      });
      return null;
    }
    debug('Debug: component runtime snapshot remembered', {
      componentKey,
      tabId: owned.__runtimeOwner?.tabId || null,
      reason: meta.reason || 'remember-component-runtime'
    });
    return owned;
  };

  namespace.getComponentRuntimeSnapshot = function getComponentRuntimeSnapshot(componentOrKey, meta = {}){
    const componentKey = resolveRuntimeOwnerKey(componentOrKey) || resolveRuntimeOwnerKey(meta.componentKey || meta.type);
    if(!componentKey){
      return null;
    }
    const owner = namespace.createRuntimeOwner(componentKey);
    return owner.get(meta);
  };

  namespace.resolveComponentRuntimeSnapshot = function resolveComponentRuntimeSnapshot(componentOrKey, snapshot, meta = {}){
    const componentKey = resolveRuntimeOwnerKey(componentOrKey) || resolveRuntimeOwnerKey(meta.componentKey || meta.type);
    const tabId = resolveExplicitTabIdFromMeta(meta);
    if(!tabId){
      reportRuntimeOwnerViolation('Debug: component runtime snapshot resolve requires explicit tab id', {
        componentKey,
        reason: meta.reason || 'resolve-component-runtime'
      }, meta);
      return null;
    }
    if(snapshot && typeof snapshot === 'object'){
      const admission = namespace.prepareComponentRuntimeRestore(componentKey, snapshot, { ...meta, tabId });
      if(admission){ return admission.snapshot; }
      warn('Debug: component runtime snapshot argument rejected for owner mismatch', {
        componentKey,
        tabId,
        owner: snapshot.__runtimeOwner || null,
        reason: meta.reason || 'resolve-component-runtime'
      });
      return null;
    }
    const stored = namespace.getComponentRuntimeSnapshot(componentOrKey, { ...(meta || {}), tabId });
    const admission = namespace.prepareComponentRuntimeRestore(componentKey, stored, { ...meta, tabId });
    return admission?.snapshot || null;
  };





  namespace.componentTable = namespace.componentTable || {};
  namespace.componentTable.create = function createComponentTable(spec = {}){
    const componentKey = spec.componentKey || spec.type || null;
    return {
      componentKey,
      getInstance(){
        try{ return typeof spec.getInstance === 'function' ? spec.getInstance() : null; }
        catch(err){ warn('Debug: component table getInstance failed', { componentKey, err: err?.message || String(err) }); return null; }
      },
      ensureForActiveTab(meta = {}){
        try{
          if(typeof spec.ensureForActiveTab === 'function'){
            return spec.ensureForActiveTab(meta);
          }
          return this.getInstance();
        }catch(err){
          warn('Debug: component table ensureForActiveTab failed', { componentKey, tabId: resolveTabIdFromMeta(meta), err: err?.message || String(err) });
          return null;
        }
      },
      captureUiState(meta = {}){
        const instance = this.getInstance();
        return Shared.hot?.captureHotUiState?.(instance, { componentKey, ...meta }) || null;
      },
      applyUiState(state, meta = {}){
        const instance = this.ensureForActiveTab(meta);
        return Shared.hot?.applyHotUiState?.(instance, state, { componentKey, ...meta }) || false;
      },
      disposeForTab(tabId, meta = {}){
        return Shared.hot?.disposeTableForTab?.(componentKey, tabId, { ...meta, componentKey });
      }
    };
  };

  namespace.register = function registerComponentLifecycle(descriptor = {}){
    const componentKey = extractComponentKey(descriptor);
    if(!componentKey){
      warn('Debug: component lifecycle descriptor ignored without key', descriptor);
      return null;
    }
    const normalized = {
      version: 1,
      componentKey,
      type: descriptor.type || componentKey,
      schemaVersion: descriptor.schemaVersion || 3,
      root: descriptor.root || {},
      table: descriptor.table ? namespace.componentTable.create({ componentKey, ...descriptor.table }) : null,
      payload: descriptor.payload || {},
      runtime: descriptor.runtime || {},
      layout: descriptor.layout || {},
      renderCache: descriptor.renderCache || descriptor.cache || {},
      snapshot: descriptor.snapshot || {},
      draw: descriptor.draw || {},
      asyncScope: descriptor.asyncScope || namespace.createAsyncScope(componentKey),
      stateModel: descriptor.stateModel || namespace.createStateModel(componentKey, {
        payload: () => ({}), runtime: () => ({}), ui: () => ({}), layout: () => ({}), cache: () => ({}), async: () => ({})
      }),
      component: descriptor.component || null,
      workspace: descriptor.workspace || null,
      normalizePayload: descriptor.normalizePayload || ((payload, _descriptor, meta) => namespace.normalizePayloadEnvelope(payload, normalized, meta)),
      validatePayload: descriptor.validatePayload || null
    };
    normalized.canRestoreRenderCache = namespace.createRenderCacheValidator(normalized);
    descriptorRegistry.set(componentKey, normalized);
    debug('Debug: component lifecycle descriptor registered', { componentKey, hasTable: !!normalized.table, hasRenderCacheSpec: !!normalized.renderCache });
    return normalized;
  };

  namespace.getDescriptor = function getDescriptor(componentKey){
    return descriptorRegistry.get(String(componentKey || '').trim()) || null;
  };



  function resolveTabForStateModel(meta = {}, fallback = null){
    if(meta?.tab && typeof meta.tab === 'object' && meta.tab.id != null){ return meta.tab; }
    if(meta?.tabId || meta?.workspaceTabId){ return meta.tabId || meta.workspaceTabId; }
    if(fallback && (typeof fallback === 'object' ? fallback.id != null : String(fallback).trim())){ return fallback; }
    return null;
  }

  function rememberStateBucket(stateModel, bucket, value, meta = {}, fallback = null){
    if(!stateModel || value === undefined){
      return value;
    }
    const tabLike = resolveTabForStateModel(meta, fallback);
    if(!tabLike){
      reportMissingTabOwnership(`state-bucket:${bucket}`, meta.componentKey || meta.type || null, meta);
      return value;
    }
    try{
      stateModel.set(tabLike, bucket, value, meta);
    }catch(err){
      warn('Debug: lifecycle state bucket write failed', { bucket, err: err?.message || String(err) });
    }
    return value;
  }

  function wrapWorkspaceStateHook(workspace, descriptor, hookName, bucket, mode){
    if(!workspace || typeof workspace[hookName] !== 'function'){
      return;
    }
    const flag = `__lifecycleStateWrapped_${hookName}`;
    if(workspace[flag]){
      return;
    }
    const original = workspace[hookName];
    workspace[hookName] = function lifecycleStateWrappedHook(...args){
      const lastArg = args.length ? args[args.length - 1] : null;
      const meta = lastArg && typeof lastArg === 'object' && !Array.isArray(lastArg) ? lastArg : {};
      const fallbackTabId = resolveExplicitTabIdFromMeta(meta)
        || descriptor?.component?.__boundTabId
        || workspace.__boundTabId
        || workspace.__workspaceTabId
        || workspace.__graphitixTabId
        || null;
      const lifecycleMeta = {
        componentKey: descriptor?.componentKey || descriptor?.type || null,
        type: descriptor?.type || descriptor?.componentKey || null,
        ...(fallbackTabId ? { tabId: fallbackTabId } : {}),
        ...meta
      };
      const stateModel = descriptor.stateModel || workspace.__stateModel || null;
      const finalize = value => {
        if(hookName === 'restoreRenderCache' && value){
          const interactionsReady = namespace.rehydrateRenderCacheInteractions(
            lifecycleMeta.componentKey,
            {
              ...lifecycleMeta,
              component: descriptor?.component || global.Components?.[lifecycleMeta.componentKey] || null,
              reason: lifecycleMeta.reason || 'render-cache-restore'
            }
          );
          if(!interactionsReady){
            return false;
          }
        }
        if(mode !== 'apply'){
          rememberStateBucket(stateModel, bucket, value, lifecycleMeta);
        }
        return value;
      };
      if(mode === 'apply'){
        rememberStateBucket(stateModel, bucket, args[0], lifecycleMeta);
      }
      const result = original.apply(this, args);
      if(result && typeof result.then === 'function'){
        return result.then(finalize);
      }
      return finalize(result);
    };
    workspace[flag] = true;
  }

  function wrapComponentStateHook(componentKey, component, descriptor, hookName, bucket, mode){
    if(!component || typeof component[hookName] !== 'function'){
      return;
    }
    const flag = `__lifecycleStateWrapped_${hookName}`;
    if(component[flag]){
      return;
    }
    const original = component[hookName];
    component[hookName] = function lifecycleComponentStateWrappedHook(...args){
      const lastArg = args.length ? args[args.length - 1] : null;
      const meta = lastArg && typeof lastArg === 'object' && !Array.isArray(lastArg) ? lastArg : {};
      const fallbackTabId = resolveExplicitTabIdFromMeta(meta)
        || component.__boundTabId
        || component.__workspaceTabId
        || component.__graphitixTabId
        || descriptor?.component?.__boundTabId
        || null;
      const lifecycleMeta = {
        componentKey,
        type: descriptor?.type || componentKey,
        ...(fallbackTabId ? { tabId: fallbackTabId } : {}),
        ...meta
      };
      const stateModel = descriptor?.stateModel || component.__stateModel || null;
      if(mode === 'apply'){
        rememberStateBucket(stateModel, bucket, args[0], lifecycleMeta);
      }
      const result = original.apply(this, args);
      if(result && typeof result.then === 'function'){
        return result.then(value => {
          if(mode !== 'apply'){
            rememberStateBucket(stateModel, bucket, value, lifecycleMeta);
          }
          return value;
        });
      }
      if(mode !== 'apply'){
        rememberStateBucket(stateModel, bucket, result, lifecycleMeta);
      }
      return result;
    };
    component[flag] = true;
    debug('Debug: lifecycle component state hook wrapped', { componentKey, hookName, bucket, mode });
  }

  namespace.attachComponent = function attachComponent(componentKey, component, descriptorLike = {}){
    const key = String(componentKey || descriptorLike.componentKey || component?.__componentKey || '').trim();
    if(!key || !component || typeof component !== 'object'){
      return component;
    }
    const descriptor = descriptorRegistry.get(key) || namespace.register({ componentKey: key, type: key, ...descriptorLike });
    descriptor.component = component;
    descriptor.stateModel = descriptor.stateModel || namespace.createStateModel(key, {
      payload: () => ({}), runtime: () => ({}), ui: () => ({}), layout: () => ({}), cache: () => ({}), async: () => ({})
    });
    component.__lifecycleDescriptor = descriptor;
    component.__stateModel = component.__stateModel || descriptor.stateModel;
    component.__asyncScope = component.__asyncScope || descriptor.asyncScope || namespace.createAsyncScope(key);
    component.__componentKey = component.__componentKey || key;
    wrapComponentStateHook(key, component, descriptor, 'captureRuntimeState', 'runtime', 'capture');
    wrapComponentStateHook(key, component, descriptor, 'applyRuntimeState', 'runtime', 'apply');
    wrapComponentStateHook(key, component, descriptor, 'captureUiState', 'ui', 'capture');
    wrapComponentStateHook(key, component, descriptor, 'applyUiState', 'ui', 'apply');
    wrapComponentStateHook(key, component, descriptor, 'captureRenderCache', 'cache', 'capture');
    wrapComponentStateHook(key, component, descriptor, 'restoreRenderCache', 'cache', 'apply');
    debug('Debug: lifecycle component attached to state model', { componentKey: key });
    return component;
  };

  namespace.attachWorkspace = function attachWorkspace(workspace, descriptorLike = {}){
    if(!workspace || !workspace.type){
      return workspace;
    }
    const componentKey = workspace.type;
    const descriptor = descriptorRegistry.get(componentKey) || namespace.register({ componentKey, type: componentKey, workspace, ...descriptorLike });
    descriptor.workspace = workspace;
    descriptor.stateModel = descriptor.stateModel || namespace.createStateModel(componentKey, {
      payload: () => ({}), runtime: () => ({}), ui: () => ({}), layout: () => ({}), cache: () => ({}), async: () => ({})
    });
    workspace.__lifecycleDescriptor = descriptor;
    workspace.__stateModel = workspace.__stateModel || descriptor.stateModel;
    workspace.__asyncScope = workspace.__asyncScope || descriptor.asyncScope || namespace.createAsyncScope(componentKey);
    if(typeof workspace.normalizePayload !== 'function'){
      workspace.normalizePayload = (payload, meta) => namespace.normalizePayloadEnvelope(payload, descriptor, meta || {});
    }
    if(typeof workspace.validatePayload !== 'function'){
      workspace.validatePayload = (payload, meta) => namespace.validatePayload(payload, descriptor, meta || {});
    }
    if(typeof workspace.diffPayload !== 'function'){
      workspace.diffPayload = (before, after, meta) => namespace.diffPayload(before, after, descriptor, meta || {});
    }
    const originalRoundTrip = workspace.roundTripPayload;
    workspace.roundTripPayload = (payload, meta = {}) => {
      if(typeof descriptor.payload?.roundTrip === 'function'){
        return descriptor.payload.roundTrip(workspace, payload, meta);
      }
      if(typeof originalRoundTrip === 'function' && originalRoundTrip.__sharedLifecycleRoundTrip !== true){
        const result = originalRoundTrip(payload, meta);
        if(result && result.ok === false){
          return result;
        }
      }
      return namespace.roundTripPayload(workspace, payload, { ...meta, componentKey });
    };
    workspace.roundTripPayload.__sharedLifecycleRoundTrip = true;
    if(typeof workspace.canRestoreRenderCache !== 'function' && descriptor.renderCache){
      workspace.canRestoreRenderCache = descriptor.canRestoreRenderCache;
    }
    const originalDeactivate = workspace.deactivateTab;
    if(!workspace.__sharedLifecycleDeactivateWrapped){
      workspace.deactivateTab = (tab, meta = {}) => {
        const result = typeof originalDeactivate === 'function' ? originalDeactivate(tab, meta) : undefined;
        try{ descriptor.asyncScope?.cancelAllForTab?.((tab && typeof tab === 'object' ? tab.id : tab) || meta.tabId || null, meta.reason || 'workspace-deactivate'); }
        catch(err){ warn('Debug: lifecycle workspace async cancel failed', { componentKey, err: err?.message || String(err) }); }
        return result;
      };
      workspace.__sharedLifecycleDeactivateWrapped = true;
    }
    wrapWorkspaceStateHook(workspace, descriptor, 'getPayload', 'payload', 'capture');
    wrapWorkspaceStateHook(workspace, descriptor, 'loadFromPayload', 'payload', 'apply');
    wrapWorkspaceStateHook(workspace, descriptor, 'captureRuntimeState', 'runtime', 'capture');
    wrapWorkspaceStateHook(workspace, descriptor, 'applyRuntimeState', 'runtime', 'apply');
    wrapWorkspaceStateHook(workspace, descriptor, 'captureUiState', 'ui', 'capture');
    wrapWorkspaceStateHook(workspace, descriptor, 'applyUiState', 'ui', 'apply');
    wrapWorkspaceStateHook(workspace, descriptor, 'getLayoutState', 'layout', 'capture');
    wrapWorkspaceStateHook(workspace, descriptor, 'applyLayoutState', 'layout', 'apply');
    wrapWorkspaceStateHook(workspace, descriptor, 'captureRenderCache', 'cache', 'capture');
    wrapWorkspaceStateHook(workspace, descriptor, 'restoreRenderCache', 'cache', 'apply');
    return workspace;
  };



  namespace.snapshotWorkspaceSync = function snapshotWorkspaceSync(workspace, tab, meta = {}){
    const componentKey = workspace?.type || meta.componentKey || meta.type || tab?.type || null;
    if(!workspace || !componentKey){
      return { ok: false, reason: 'missing-workspace' };
    }
    const captureMeta = { ...meta, tab, tabId: tab?.id || meta.tabId || null, componentKey, type: componentKey, reason: meta.reason || 'lifecycle-snapshot-sync' };
    let payload = null;
    let runtime = null;
    let uiState = null;
    let layoutState = null;
    let renderCache = null;
    let stateModel = null;
    const snapshotIntent = meta?.snapshotIntent && typeof meta.snapshotIntent === 'object' ? meta.snapshotIntent : {};
    const skipLivePayloadCapture = meta?.skipLivePayloadCapture === true
      || snapshotIntent.captureLivePayload === false
      || snapshotIntent.skipLivePayloadCapture === true;
    try{ payload = skipLivePayloadCapture ? (tab?.payload || null) : (typeof workspace.getPayload === 'function' ? workspace.getPayload(captureMeta) : tab?.payload || null); }
    catch(err){ warn('Debug: lifecycle snapshot payload capture failed', { componentKey, tabId: captureMeta.tabId, err: err?.message || String(err) }); }
    try{ runtime = typeof workspace.captureRuntimeState === 'function' ? workspace.captureRuntimeState(captureMeta) : null; }
    catch(err){ warn('Debug: lifecycle snapshot runtime capture failed', { componentKey, tabId: captureMeta.tabId, err: err?.message || String(err) }); }
    try{ uiState = typeof workspace.captureUiState === 'function' ? workspace.captureUiState(captureMeta) : null; }
    catch(err){ warn('Debug: lifecycle snapshot ui capture failed', { componentKey, tabId: captureMeta.tabId, err: err?.message || String(err) }); }
    try{ layoutState = typeof workspace.getLayoutState === 'function' ? workspace.getLayoutState(captureMeta) : null; }
    catch(err){ warn('Debug: lifecycle snapshot layout capture failed', { componentKey, tabId: captureMeta.tabId, err: err?.message || String(err) }); }
    if(meta.captureRenderCache !== false){
      try{
        const captureOwnedCache = () => typeof workspace.captureRenderCache === 'function'
          ? workspace.captureRenderCache(captureMeta)
          : null;
        renderCache = typeof Shared.withVisibleInlineTitleTargetsForCapture === 'function'
          ? Shared.withVisibleInlineTitleTargetsForCapture(captureMeta.tabId, captureOwnedCache)
          : captureOwnedCache();
      }
      catch(err){ warn('Debug: lifecycle snapshot render cache capture failed', { componentKey, tabId: captureMeta.tabId, err: err?.message || String(err) }); }
    }
    try{ stateModel = workspace.__stateModel?.snapshot?.(tab || captureMeta.tabId || null, captureMeta) || null; }
    catch(err){ warn('Debug: lifecycle snapshot state model capture failed', { componentKey, tabId: captureMeta.tabId, err: err?.message || String(err) }); }
    return { ok: true, componentKey, payload, runtime, uiState, layoutState, renderCache, stateModel, diagnostics: { capturedAt: Date.now(), reason: captureMeta.reason, sync: true } };
  };

  namespace.snapshotWorkspace = async function snapshotWorkspace(workspace, tab, meta = {}){
    const componentKey = workspace?.type || meta.componentKey || meta.type || tab?.type || null;
    if(!workspace || !componentKey){
      return { ok: false, reason: 'missing-workspace' };
    }
    const tabId = requireExplicitTabId({ ...(meta || {}), tab, tabId: tab?.id || meta.tabId || null }, 'lifecycle-snapshot', componentKey);
    if(!tabId){
      return { ok: false, reason: 'missing-tab-id' };
    }
    const captureMeta = { ...meta, tab, tabId, componentKey, type: componentKey, reason: meta.reason || 'lifecycle-snapshot' };
    await namespace.awaitReadyForSnapshot(workspace, captureMeta);
    const payload = typeof workspace.getPayload === 'function' ? workspace.getPayload(captureMeta) : tab?.payload || null;
    const runtime = typeof workspace.captureRuntimeState === 'function' ? workspace.captureRuntimeState(captureMeta) : null;
    const uiState = typeof workspace.captureUiState === 'function' ? workspace.captureUiState(captureMeta) : null;
    const layoutState = typeof workspace.getLayoutState === 'function' ? workspace.getLayoutState(captureMeta) : null;
    let renderCache = null;
    if(meta.captureRenderCache !== false){
      const captureOwnedCache = () => typeof workspace.captureRenderCache === 'function'
        ? workspace.captureRenderCache(captureMeta)
        : null;
      renderCache = typeof Shared.withVisibleInlineTitleTargetsForCapture === 'function'
        ? Shared.withVisibleInlineTitleTargetsForCapture(captureMeta.tabId, captureOwnedCache)
        : captureOwnedCache();
    }
    const stateModel = workspace.__stateModel?.snapshot?.(tab || tabId, captureMeta) || null;
    return { ok: true, componentKey, payload, runtime, uiState, layoutState, renderCache, stateModel, diagnostics: { capturedAt: Date.now(), reason: captureMeta.reason } };
  };

  namespace.restoreWorkspace = async function restoreWorkspace(workspace, snapshot, meta = {}){
    const componentKey = workspace?.type || snapshot?.componentKey || meta.componentKey || meta.type || null;
    if(!workspace || !snapshot){
      return { ok: false, reason: 'missing-workspace-or-snapshot' };
    }
    const tabId = requireExplicitTabId(meta, 'lifecycle-restore-workspace', componentKey);
    if(!tabId){
      return { ok: false, reason: 'missing-tab-id' };
    }
    const restoreMeta = { ...meta, tabId, componentKey, type: componentKey, reason: meta.reason || 'lifecycle-restore-workspace' };
    return namespace.withRestoreTransaction(componentKey, restoreMeta, () => {
    if(snapshot.stateModel && workspace.__stateModel){
      try{
        const tabLike = restoreMeta.tab || restoreMeta.tabId;
        ['payload', 'runtime', 'ui', 'layout', 'cache', 'async'].forEach(bucket => {
          if(Object.prototype.hasOwnProperty.call(snapshot.stateModel, bucket)){
            workspace.__stateModel.set(tabLike, bucket, snapshot.stateModel[bucket], restoreMeta);
          }
        });
      }catch(err){ warn('Debug: lifecycle restore state model seed failed', { componentKey, tabId, err: err?.message || String(err) }); }
    }
    if(snapshot.payload && typeof workspace.loadFromPayload === 'function'){
      workspace.loadFromPayload(snapshot.payload, { ...restoreMeta, reason: meta.reason || 'lifecycle-restore-payload' });
    }
    if(snapshot.runtime && typeof workspace.applyRuntimeState === 'function'){
      workspace.applyRuntimeState(snapshot.runtime, { ...restoreMeta, reason: meta.reason || 'lifecycle-restore-runtime' });
    }
    if(snapshot.layoutState && typeof workspace.applyLayoutState === 'function'){
      workspace.applyLayoutState(snapshot.layoutState, { ...restoreMeta, reason: meta.reason || 'lifecycle-restore-layout' });
    }
    if(snapshot.uiState && typeof workspace.applyUiState === 'function'){
      workspace.applyUiState(snapshot.uiState, { ...restoreMeta, reason: meta.reason || 'lifecycle-restore-ui' });
    }
    if(snapshot.renderCache && typeof workspace.restoreRenderCache === 'function'){
      workspace.restoreRenderCache(snapshot.renderCache, { ...restoreMeta, reason: meta.reason || 'lifecycle-restore-render-cache' });
    }
    return { ok: true, componentKey, tabId };
    });
  };

})(typeof window !== 'undefined' ? window : globalThis);
