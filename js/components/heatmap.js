(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.numericMoments){
    if(typeof require === 'function') Shared.numericMoments = require('../shared/numericMoments.js');
    else if(typeof global.importScripts === 'function') global.importScripts('../shared/numericMoments.js');
  }
  if(!Shared.heatmapClustering&&typeof require==='function'){
    Shared.heatmapClustering=require('../shared/heatmapClustering.js');
  }
  if(!Shared.heatmapInputModel && typeof require==='function') Shared.heatmapInputModel=require('../shared/heatmapInputModel.js');
  const heatmapScaleModel = Shared.heatmapScaleModel = Shared.heatmapScaleModel || {};
  if(typeof heatmapScaleModel.normalizeHeatmapPalette !== 'function' && typeof require === 'function'){
    try{
      require('../shared/heatmapScaleModel.js');
    }catch(_err){
      // Browser builds load heatmapScaleModel.js before the component.
    }
  }
  const hexToRgb = (...args) => heatmapScaleModel.hexToRgb(...args);
  const resolveHeatmapValueColorDomain = (...args) => heatmapScaleModel.resolveHeatmapValueColorDomain(...args);
  const normalizeHeatmapPalette = (...args) => heatmapScaleModel.normalizeHeatmapPalette(...args);
  const normalizeHeatmapValueScale = (...args) => heatmapScaleModel.normalizeHeatmapValueScale(...args);
  const normalizeHeatmapLegendHeightMode = (...args) => heatmapScaleModel.normalizeHeatmapLegendHeightMode(...args);
  const isHeatmapValueView = (...args) => heatmapScaleModel.isHeatmapValueView(...args);
  const normalizeHeatmapMetric = (...args) => heatmapScaleModel.normalizeHeatmapMetric(...args);
  const resolveHeatmapCorrelationLegendTitle = (...args) => heatmapScaleModel.resolveHeatmapCorrelationLegendTitle(...args);
  if(typeof Shared.componentLifecycle?.bindOwnerControlHandler !== 'function' && typeof require === 'function'){
    require('../shared/componentLifecycle.js');
  }
  const Components = global.Components = global.Components || {};
  const heatmap = Components.heatmap = Components.heatmap || {};

  function resolveHeatmapRenderImpact(options = {}, fallback = 'analysis'){
    const source = options && typeof options === 'object' ? options : {};
    const normalizedFallback = Shared.componentLifecycle?.normalizeRenderImpact?.(fallback, 'analysis') || 'analysis';
    if(Object.prototype.hasOwnProperty.call(source, 'renderImpact')){
      return Shared.componentLifecycle?.normalizeRenderImpact?.(source.renderImpact, normalizedFallback) || normalizedFallback;
    }
    if(source.structural === true){ return 'structural'; }
    const invalidation = String(source.invalidate || '').trim().toLowerCase();
    if(invalidation === 'data'){ return 'analysis'; }
    if(invalidation === 'layout' || source.viewOnly === true){ return 'layout'; }
    if(invalidation === 'style'){ return 'paint'; }
    return normalizedFallback;
  }

  function isHeatmapPresentationDraw(options = {}){
    return Shared.componentLifecycle?.isPresentationOnlyDraw?.({
      renderImpact: resolveHeatmapRenderImpact(options)
    }) === true;
  }

  function sanitizeHeatmapDrawOptions(options = {}, owner = {}){
    const source = options && typeof options === 'object' ? options : {};
    const renderImpact = resolveHeatmapRenderImpact(source);
    const sanitized = Shared.componentLifecycle?.sanitizeComponentDrawOptions?.('heatmap', {
      ...source,
      renderImpact
    }, owner) || {
      ...source,
      renderImpact,
      reason: source.reason || owner?.reason || 'heatmap-draw'
    };
    sanitized.renderImpact = resolveHeatmapRenderImpact(sanitized, renderImpact);
    if(Object.prototype.hasOwnProperty.call(source, 'viewOnly') || isHeatmapPresentationDraw({ renderImpact })){
      sanitized.viewOnly = isHeatmapPresentationDraw(sanitized);
    }
    return sanitized;
  }

  const normalizeHeatmapQueuedDrawOptions = (options, owner = {}) => (
    Shared.componentLifecycle?.sanitizeOptionalComponentDrawOptions?.('heatmap', options, owner) || null
  );

  function getHeatmapRuntimeOwner(){
    return Shared.componentLifecycle?.createRuntimeOwner?.(heatmap, { componentKey: 'heatmap' }) || null;
  }

  function resolveHeatmapOwnedRuntimeSnapshot(snapshot = null, meta = {}){
    return getHeatmapRuntimeOwner()?.bind(snapshot || null, {
      ...(meta || {}),
      componentKey: 'heatmap',
      reason: meta?.reason || 'heatmap-owned-runtime-resolve'
    }) || (snapshot == null
      ? getHeatmapSession(meta?.tab || meta?.tabId || null, meta, { create: false })?.state || null
      : null);
  }

  function applyExistingHeatmapOwnedRuntimeRecord(tabLike = null, meta = {}){
    const session = bindHeatmapSessionForTab(tabLike || meta?.tabId || null, {
      ...(meta || {}),
      reason: meta?.reason || 'heatmap-owned-runtime-activate-bind'
    });
    const snapshot = getHeatmapRuntimeOwner()?.bind(null, {
      ...(meta || {}),
      tab: tabLike || meta?.tab || null,
      componentKey: 'heatmap',
      reason: meta?.reason || 'heatmap-owned-runtime-activate-apply'
    });
    if(snapshot && typeof heatmap.applyRuntimeState === 'function'){
      return heatmap.applyRuntimeState(snapshot, {
        ...(meta || {}),
        reason: meta?.reason || 'heatmap-owned-runtime-activate-apply'
      });
    }
    if(session){
      return applyHeatmapSessionStateToActive(session, { syncUi: true });
    }
    return false;
  }


  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const fontControls = Shared.fontControls = Shared.fontControls || {};
  const dendrogramControls = Shared.dendrogramControls = Shared.dendrogramControls || {};
  const notesHelper = Shared.notes = Shared.notes || {};
  if(typeof notesHelper.mountFoldable !== 'function' && typeof require === 'function'){
    try{
      require('../shared/notes.js');
    }catch(err){
      debugLog('Debug: heatmap component notes helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataTransformsApi = Shared.dataTransforms = Shared.dataTransforms || {};
  if(typeof dataTransformsApi.applyTransform !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataTransforms.js');
    }catch(err){
      debugLog('Debug: heatmap component dataTransforms helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataViewsApi = Shared.dataViews = Shared.dataViews || {};
  if(typeof dataViewsApi.createManager !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataViews.js');
    }catch(err){
      debugLog('Debug: heatmap component dataViews helper require failed', { message: err?.message || String(err) });
    }
  }
  const notesState = { text: '', open: false, control: null };
  const exportFontStyles = (scopeId, options = {}) => (fontControls && typeof fontControls.exportScopeStyles === 'function')
    ? fontControls.exportScopeStyles(scopeId, options)
    : null;
  const importFontStyles = (scopeId, styles, options = {}) => {
    if(fontControls && typeof fontControls.importScopeStyles === 'function'){
      fontControls.importScopeStyles(scopeId, styles, {
        ...(options || {}),
        prune: options?.prune !== false
      });
    }
  };
  const formControls = Shared.formControls = Shared.formControls || {};
  heatmap.__installed = true;
  heatmap.ready = false;

  function debugLog(label, ...rest){
    try{
      if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
        return;
      }
    }catch(err){
      // Ignore toggle errors and log by default
    }
    if(typeof console !== 'undefined' && typeof console.debug === 'function'){
      if(rest.length){
        console.debug(label, ...rest);
      }else{
        console.debug(label);
      }
    }
  }

  const nowMs = () => {
    if(global.performance && typeof global.performance.now === 'function'){
      return global.performance.now();
    }
    return Date.now();
  };

  if(!Shared.tableImport || typeof Shared.tableImport.openFile !== 'function'){
    debugLog('Debug: heatmap component awaiting Shared.tableImport helpers');
  }

  const ensureGraphViewport = Shared.graphViewport?.createEnsurer
    ? Shared.graphViewport.createEnsurer('heatmap')
    : (svg, options = {}) => {
      const fn = Shared.ensureGraphViewport || Shared.autoResizeSvg || global.ensureGraphViewport || global.autoResizeSvg;
      if(typeof fn === 'function'){
        fn(svg, { component: 'heatmap', debugLabel: 'heatmap-viewport-fallback', ...options });
        return;
      }
      debugLog('Debug: heatmap ensureGraphViewport helper missing', {
        hasShared: !!Shared,
        hasAutoResize: typeof Shared?.autoResizeSvg === 'function'
      });
    };
  debugLog('Debug: heatmap graph viewport helper configured', {
    hasGraphViewport: typeof Shared.graphViewport?.ensure === 'function',
    usesFactory: typeof Shared.graphViewport?.createEnsurer === 'function'
  });

  const makeEditable = (el, onChange, options) => {
    const fn = Shared.makeEditable || global.makeEditable;
    if(typeof fn === 'function'){
      return fn(el, onChange, options);
    }
    console.warn('heatmap component makeEditable fallback missing');
    return undefined;
  };

  function resolveHeatmapAsyncTabId(meta = {}, hotInstance = null){
    const activeTab = global.Main?.session?.getActiveTab?.() || null;
    return String(
      meta?.tabId
      || meta?.workspaceTabId
      || meta?.tab?.id
      || meta?.__workspaceSessionMeta?.tabId
      || hotInstance?.__heatmapTabId
      || state.hot?.__heatmapTabId
      || getHeatmapProjectionTabId()
      || Shared.workspaceTabs?.getActiveSessionInfo?.('heatmap')?.tabId
      || (activeTab?.type === 'heatmap' ? activeTab.id : null)
      || ''
    ).trim() || null;
  }

  function scheduleHeatmapAsyncFrame(reason, fn, meta = {}){
    if(typeof fn !== 'function'){
      return null;
    }
    return Shared.componentLifecycle?.scheduleComponentFrame?.(heatmap, 'heatmap', {
      ...(meta || {}),
      tabId: resolveHeatmapAsyncTabId(meta),
      reason: reason || meta?.reason || 'heatmap-frame'
    }, () => fn()) || null;
  }

  let heatmapFontEventBound = false;
  const scheduleHeatmapFontRefresh = (() => {
    const runRefresh = (options = {}) => {
      const ownerTabId = String(options?.tabId || getHeatmapProjectionTabId() || '').trim() || null;
      const reason = options?.reason || 'font-style-change';
      if(state.isRendering){
        scheduleHeatmapFontRefresh(reason, { tabId: ownerTabId });
        return;
      }
      const ownerSession = ownerTabId
        ? getHeatmapSession(ownerTabId, { tabId: ownerTabId, reason }, { create: false })
        : getActiveHeatmapSessionForState();
      const ownerRuntime = getHeatmapDrawRuntime(ownerSession, { seedFromActive: !ownerSession });
      if(ownerRuntime?.inlineTextEditing){
        debugLog('Debug: heatmap font refresh skipped during inline text edit', {
          tabId: ownerSession?.tabId || ownerTabId || null,
          reason
        });
        return;
      }
      scheduleHeatmapDrawForSession(ownerSession, {
        tabId: ownerTabId || undefined,
        renderImpact: 'layout',
        reason
      });
    };
    const debounced = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(heatmap, 'heatmap', runRefresh, { reason: 'heatmap-font-refresh' })
      : null;
    const schedule = (reason, options = {}) => {
      const tabId = String(options?.tabId || getHeatmapProjectionTabId() || '').trim() || null;
      const request = { tabId, reason: reason || 'font-style-change' };
      if(debounced){
        return debounced(request);
      }
      runRefresh(request);
      return null;
    };
    schedule.clear = tabId => debounced?.clear?.(tabId);
    return schedule;
  })();

  const ensureHeatmapFontEventListener = () => {
    if(heatmapFontEventBound || !global.document || typeof global.document.addEventListener !== 'function'){
      return;
    }
    global.document.addEventListener('fontControls:styleChanged', event => {
      if(state.isRendering){ return; }
      const detail = event?.detail || {};
      if(Shared.statsFigureSummary?.isSummaryStyleEvent?.(detail)){
        return;
      }
      const scopeId = detail.scopeId || null;
      const storeKey = detail.storeKey || '';
      if(scopeId === 'heatmap' || (typeof storeKey === 'string' && storeKey.startsWith('heatmap::'))){
        scheduleHeatmapFontRefresh('font-style-event', { tabId: detail.tabId || null });
      }
    });
    heatmapFontEventBound = true;
    debugLog('Debug: heatmap font style listener attached');
  };

  let heatmapTextResizeObserver = null;
  let heatmapTextResizeObserverTarget = null;
  let heatmapTextResizeObserverSize = null;
  const HEATMAP_RESIZE_OBSERVER_EPSILON = 0.5;
  const readHeatmapObservedSize = target => {
    const rect = target?.getBoundingClientRect?.();
    return rect ? { width: rect.width, height: rect.height } : null;
  };
  const heatmapObservedSizeChangedEnough = (previous, next, epsilon = HEATMAP_RESIZE_OBSERVER_EPSILON) => {
    if(!previous || !next){ return true; }
    return Math.abs(previous.width - next.width) > epsilon
      || Math.abs(previous.height - next.height) > epsilon;
  };
  const stripAspectMatrixTransform = (transform) => {
    const trimmed = typeof transform === 'string' ? transform.trim() : '';
    if(!trimmed){ return ''; }
    const withoutLeading = trimmed.replace(/^matrix\([^)]*\)\s*/i, '');
    const withoutTrailing = withoutLeading.replace(/\s*matrix\([^)]*\)\s*$/i, '');
    return withoutTrailing.trim();
  };
  const getHeatmapBaseTransform = (text) => {
    if(!text){ return ''; }
    const attrValue = typeof text.getAttribute === 'function'
      ? text.getAttribute('data-heatmap-base-transform')
      : null;
    if(typeof attrValue === 'string'){
      return attrValue;
    }
    // The label painter owns rotation. Aspect correction replaces only its
    // own matrix and must preserve horizontal and bottom-facing labels too.
    // Reuse the painted transform rather than adding metadata to dense labels.
    const transform = typeof text.getAttribute === 'function' ? text.getAttribute('transform') : '';
    return stripAspectMatrixTransform(transform || '');
  };
  const applyHeatmapTextAspect = (reason) => {
    const svg = state.svg;
    if(!svg){ return; }
    const svgBox = state.svgBox || svg.closest?.('.svgbox') || null;
    const rendererAspectLocked = shouldHeatmapRendererPreserveAspect(svg.dataset?.heatmapModelType, svgBox,
      getActiveHeatmapSessionForState()?.state?.controls?.matrixExtentPt);
    const svgRect = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
    const viewBox = svg.viewBox?.baseVal;
    applyTextAspectCorrection({
      svg,
      svgBox,
      viewBoxWidth: viewBox?.width,
      viewBoxHeight: viewBox?.height,
      displayWidth: svgRect?.width,
      displayHeight: svgRect?.height,
      aspectLocked: rendererAspectLocked,
      debugLabel: reason || 'heatmap-text-resize',
      textScaleMode: HEATMAP_TEXT_SCALE_MODE
    });
  };
  const scheduleHeatmapResizeRefresh = (() => {
    const runRefresh = (options = {}) => {
      const nextReason = options?.reason || 'resize';
      const ownerTabId = String(options?.tabId || getHeatmapProjectionTabId() || '').trim() || null;
      if(state.isRendering){
        scheduleHeatmapResizeRefresh(nextReason, { tabId: ownerTabId });
        return;
      }
      const projectedTabId = String(getHeatmapProjectionTabId() || '').trim() || null;
      if(ownerTabId && projectedTabId && ownerTabId !== projectedTabId){
        debugLog('Debug: heatmap stale resize refresh discarded', {
          reason: nextReason,
          ownerTabId,
          projectedTabId
        });
        return;
      }
      const ownerSession = ownerTabId
        ? getHeatmapSession(ownerTabId, { tabId: ownerTabId, reason: nextReason }, { create: false })
        : getActiveHeatmapSessionForState();
      if(isHeatmapWorkspaceHidden()){
        debugLog('Debug: heatmap resize refresh skipped while hidden', { reason: nextReason, tabId: ownerTabId });
        return;
      }
      // Missing private render metrics require a normal owner-scoped redraw. Keep the
      // same scheduler contract as Scatter instead of creating a restore-only draw path.
      if(!state.textAspectMetrics && state.hot && state.svg){
        debugLog('Debug: heatmap resize refresh scheduling render-state rebuild', {
          reason: nextReason,
          tabId: ownerTabId
        });
        scheduleHeatmapDrawForSession(ownerSession, {
          tabId: ownerTabId || undefined,
          force: true,
          reason: `heatmap-render-state-refresh-${nextReason}`
        });
        return;
      }
      applyHeatmapTextAspect(`heatmap-resize-aspect-${nextReason}`);
      scheduleHeatmapDrawForSession(ownerSession, {
        tabId: ownerTabId || undefined,
        renderImpact: 'layout',
        reason: nextReason
      });
    };
    const debounced = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(heatmap, 'heatmap', runRefresh, { reason: 'heatmap-resize-refresh' })
      : null;
    const schedule = (reason, options = {}) => {
      const request = {
        tabId: String(options?.tabId || getHeatmapProjectionTabId() || '').trim() || null,
        reason: reason || 'resize'
      };
      if(debounced){
        return debounced(request);
      }
      runRefresh(request);
      return null;
    };
    schedule.clear = tabId => debounced?.clear?.(tabId);
    return schedule;
  })();

  const ensureHeatmapTextResizeObserver = () => {
    if(typeof global.ResizeObserver !== 'function'){
      return;
    }
    const target = state.svgBox || state.svg?.closest?.('.svgbox') || null;
    if(!target){ return; }
    if(heatmapTextResizeObserver && heatmapTextResizeObserverTarget === target){
      return;
    }
    heatmapTextResizeObserver?.disconnect?.();
    const ownerTabId = String(state.svg?.dataset?.fontTabId || getHeatmapProjectionTabId() || '').trim() || null;
    heatmapTextResizeObserverTarget = target;
    heatmapTextResizeObserverSize = readHeatmapObservedSize(target);
    heatmapTextResizeObserver = new global.ResizeObserver(() => {
      if(heatmapTextResizeObserverTarget !== target){ return; }
      const nextSize = readHeatmapObservedSize(target);
      if(!heatmapObservedSizeChangedEnough(heatmapTextResizeObserverSize, nextSize)){
        debugLog('Debug: heatmap text ResizeObserver ignored unchanged size', {
          tabId: ownerTabId,
          lastSize: heatmapTextResizeObserverSize,
          nextSize
        });
        return;
      }
      heatmapTextResizeObserverSize = nextSize;
      if(Shared.resizer?.isDisplayOnlyZoomResize?.(target, nextSize)){
        return;
      }
      const observeMutedUntil = Number(target.dataset?.heatmapResizeObserveMutedUntil) || 0;
      if(target.dataset?.heatmapResizeActive === 'true' || Date.now() <= observeMutedUntil){
        return;
      }
      scheduleHeatmapResizeRefresh('resize-observer', { tabId: ownerTabId });
    });
    heatmapTextResizeObserver.observe(target);
    debugLog('Debug: heatmap text resize observer attached', {
      tabId: ownerTabId,
      observedSize: heatmapTextResizeObserverSize
    });
  };

  function disconnectHeatmapResizeObserver(ownerRoot = null){
    const shouldDisconnectResize = !ownerRoot || heatmapNodeBelongsToRoot(heatmapTextResizeObserverTarget, ownerRoot);
    if(shouldDisconnectResize){
      heatmapTextResizeObserver?.disconnect?.();
      heatmapTextResizeObserver = null;
      heatmapTextResizeObserverTarget = null;
      heatmapTextResizeObserverSize = null;
    }
  }

  const DEFAULT_ROWS = 100;
  const DEFAULT_COLS = 6;
  let emptyPayloadTemplate = null;
  const heatmapUndoManager = Shared.undoManager || null;

  function seedHeatmapDefaultHeaderRow(matrix){
    if(!Array.isArray(matrix) || !Array.isArray(matrix[0])){
      return matrix;
    }
    const headerRow = matrix[0];
    if(headerRow.length > 0){
      headerRow[0] = 'Row labels';
    }
    const sampleCount = Math.min(Math.max(0, headerRow.length - 1), Math.max(0, DEFAULT_COLS - 1));
    for(let idx = 0; idx < sampleCount; idx += 1){
      headerRow[idx + 1] = `Sample ${idx + 1}`;
    }
    return matrix;
  }

  function ensureHeatmapDefaultHeaderRow(hotInstance){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function' || typeof hot.setDataAtCell !== 'function'){
      return false;
    }
    const data = hot.getData() || [];
    const headerRow = Array.isArray(data[0]) ? data[0] : [];
    const hasBodyData = data.slice(1).some(row => Array.isArray(row) && row.some(value => value != null && String(value).trim() !== ''));
    if(hasBodyData){
      return false;
    }
    const colCount = Math.min(DEFAULT_COLS, Math.max(0, typeof hot.countCols === 'function' ? hot.countCols() : headerRow.length));
    if(colCount <= 0){
      return false;
    }
    const changes = [];
    const firstHeader = headerRow[0] != null ? String(headerRow[0]).trim() : '';
    if(!firstHeader){
      changes.push([0, 0, 'Row labels']);
    }
    for(let col = 1; col < colCount; col += 1){
      const current = headerRow[col] != null ? String(headerRow[col]).trim() : '';
      if(!current){
        changes.push([0, col, `Sample ${col}`]);
      }
    }
    if(!changes.length){
      return false;
    }
    hot.setDataAtCell(changes, 'heatmap-default-header-seed');
    return true;
  }

  function cloneSimple(value){
    if(!value) return null;
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      console.error('heatmap cloneSimple error', err);
      return null;
    }
  }

  function stableHeatmapJson(value){
    if(value == null || typeof value !== 'object'){
      return JSON.stringify(value);
    }
    if(Array.isArray(value)){
      return `[${value.map(item => stableHeatmapJson(item)).join(',')}]`;
    }
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableHeatmapJson(value[key])}`).join(',')}}`;
  }

  function hashHeatmapSignature(value){
    const text = typeof value === 'string' ? value : stableHeatmapJson(value);
    let hash = 2166136261;
    for(let idx = 0; idx < text.length; idx += 1){
      hash ^= text.charCodeAt(idx);
      hash = Math.imul(hash, 16777619);
    }
    return `h${(hash >>> 0).toString(36)}`;
  }

  function createHeatmapSettingsSignature(settings){
    const source = settings && typeof settings === 'object' ? settings : {};
    return hashHeatmapSignature({
      view: source.view || null,
      decimals: source.decimals ?? null,
      correlationMethod: source.correlationMethod || null,
      useAbsolute: !!source.useAbsolute,
      maskLower: !!source.maskLower,
      showValues: !!source.showValues,
      showSignificance: !!source.showSignificance,
      computeInference: !!source.computeInference,
      correlationConfidenceLevel: source.correlationConfidenceLevel ?? null,
      excludeIncompleteRows: !!source.excludeIncompleteRows,
      significanceDisplay: source.significanceDisplay || null,
      cellSize: source.cellSize ?? null,
      ...(source.matrixExtentPt != null ? { matrixExtentPt: source.matrixExtentPt } : {}),
      ...serializeHeatmapMatrixAppearance(source.matrixAppearance),
      fontSize: source.fontSize ?? null,
      palette: source.palette || null,
      valueScale: source.valueScale || null,
      legendHeightMode: source.legendHeightMode || null,
      filters: source.filters || null,
      adjust: source.adjust || null,
      clustering: source.clustering || null
    });
  }

  function createHeatmapDataSignatureFromProcessed(processed){
    const source = processed && typeof processed === 'object' ? processed : {};
    return hashHeatmapSignature({
      matrix: Array.isArray(source.matrix) ? source.matrix : [],
      rowLabels: Array.isArray(source.rowLabels) ? source.rowLabels : [],
      columnLabels: Array.isArray(source.columnLabels) ? source.columnLabels : [],
      ...(source.rowMeta?.some(meta=>meta.roleFontKey) ? {roleRows:source.rowMeta.map(meta=>meta.roleFontKey)} : {}),
      ...(source.columnMeta?.some(meta=>meta.roleFontKey) ? {roleColumns:source.columnMeta.map(meta=>meta.roleFontKey)} : {})
    });
  }

  const HEATMAP_RENDER_MODEL_CACHE_VERSION = 9;

  function captureHeatmapRenderModelCache(session = null){
    const runtime = getHeatmapRenderRuntime(session || getActiveHeatmapSessionForState(), {
      seedFromActive: !session
    });
    if(!runtime?.lastRenderModel || !runtime.dataSignature || !runtime.settingsSignature){
      return null;
    }
    const model = cloneSimple(runtime.lastRenderModel);
    if(!model){
      return null;
    }
    return {
      version: HEATMAP_RENDER_MODEL_CACHE_VERSION,
      dataSignature: runtime.dataSignature,
      settingsSignature: runtime.settingsSignature,
      model,
      viewOptions: cloneSimple(runtime.lastViewOptions)
    };
  }

  function restoreHeatmapRenderModelCache(cache, session = null){
    const source = cache && typeof cache === 'object' ? cache : null;
    const valid = source?.version === HEATMAP_RENDER_MODEL_CACHE_VERSION
      && typeof source.dataSignature === 'string'
      && typeof source.settingsSignature === 'string'
      && source.model
      && typeof source.model === 'object';
    const model = valid
      ? cloneSimple(source.model)
      : null;
    updateHeatmapRenderRuntime(session || getActiveHeatmapSessionForState(), runtime => {
      runtime.lastRenderModel = model;
      runtime.lastViewOptions = model ? cloneSimple(source.viewOptions) : null;
      runtime.dataSignature = model ? source.dataSignature : null;
      runtime.settingsSignature = model ? source.settingsSignature : null;
    }, { seedFromActive: true });
    return !!model;
  }

  function ensureEmptyPayloadTemplate(){
    if(emptyPayloadTemplate){
      return;
    }
    emptyPayloadTemplate = { type: 'heatmap', config: {} };
  }
  const NS = 'http://www.w3.org/2000/svg';
  const HEATMAP_RENDER_COMPLETE_ATTRIBUTE = 'data-heatmap-render-complete';
  const HEATMAP_RENDER_STATE_ATTRIBUTE = 'data-heatmap-render-state';
  const HEATMAP_ROW_LAYOUT_ATTRIBUTE = 'data-heatmap-row-layout';
  const HEATMAP_ROW_LAYOUT_VERSION = 'matrix-appearance-v2';
  const HEATMAP_PHYSICAL_LAYOUT_VERSION = 'physical-matrix-appearance-v3';
  const HEATMAP_AUTO_DRAW_ROW_THRESHOLD = 5000;
  const HEATMAP_AUTO_DRAW_COL_THRESHOLD = 5000;
  const HEATMAP_AUTO_DRAW_CELL_THRESHOLD = 50000;
  // Full pairwise correlations and hierarchical clustering are quadratic in
  // the number of items, irrespective of the number of observations/features.
  // The cap is applied *before* constructing dense distance/result matrices.
  const HEATMAP_MAX_PAIRWISE_ITEMS = 512;
  const HEATMAP_DATA_VIEW_MAX = 12;
  const DEFAULT_HEATMAP_FONT_SIZE_PT = 12;
  const DEFAULT_HEATMAP_PALETTE = heatmapScaleModel.DEFAULT_HEATMAP_PALETTE || Object.freeze({
    negative: '#0000ff',
    zero: '#ffffff',
    positive: '#ff0000'
  });
  const DEFAULT_HEATMAP_VALUE_SCALE = Object.freeze({
    min: null,
    max: null
  });
  const DEFAULT_HEATMAP_LEGEND_HEIGHT_MODE = heatmapScaleModel.DEFAULT_HEATMAP_LEGEND_HEIGHT_MODE || 'match-heatmap';
  const HEATMAP_FIXED_LEGEND_HEIGHT_PX = 80;
  const HEATMAP_ROW_LABEL_LEGEND_GAP_FACTOR = 1.5;
  const HEATMAP_ROW_LABEL_LEGEND_GAP_MIN_PX = 20;
  const HEATMAP_ROW_LABEL_LEGEND_GAP_MAX_PX = 30;
  const HEATMAP_COLOR_SCALE_WIDTH_PX = 15;
  const HEATMAP_COLOR_SCALE_TICK_LENGTH_PX = 4.2;
  const HEATMAP_COLOR_SCALE_LEGACY_TICK_LABEL_GAP_PX = 5;
  const HEATMAP_COLOR_SCALE_TICK_LABEL_GAP_PX = typeof chartStyle.resolveTickLabelGap === 'function'
    ? chartStyle.resolveTickLabelGap(DEFAULT_HEATMAP_FONT_SIZE_PT)
    : 2;
  const HEATMAP_COLOR_SCALE_TRAILING_RESERVE_PX = Math.max(
    0,
    HEATMAP_COLOR_SCALE_LEGACY_TICK_LABEL_GAP_PX - HEATMAP_COLOR_SCALE_TICK_LABEL_GAP_PX
  );
  const HEATMAP_CORRELATION_LEGEND_TITLE_GAP_PX = 10;
  const HEATMAP_CORRELATION_LEGEND_TITLE_LINE_HEIGHT_FACTOR = 1.15;
  const HEATMAP_TEXT_SCALE_MODE = 'preserve-fit';
  const HEATMAP_TRANSFORM_SCOPE_DEFAULT = Object.freeze({
    headerRows: 1,
    startCol: 0
  });
  const DEFAULT_DENDROGRAM_COLOR = '#3d3d3d';
  const DEFAULT_DENDROGRAM_MODE = 'auto';
  const DEFAULT_DENDROGRAM_THICKNESS_PT = 1;
  const MIN_DENDROGRAM_THICKNESS_PT = 0.25;
  const HEATMAP_MAX_LAYOUT_REFLOW_PASSES = 1;
  // Multiline title clearance is measured after viewport projection and may need
  // a few bounded layout passes as transformed label bounds settle.
  const HEATMAP_MAX_MULTILINE_TITLE_REFLOW_PASSES = 3;
  const HEATMAP_CANVAS_CELL_THRESHOLD = 12000;
  const HEATMAP_CANVAS_NODE_COST_THRESHOLD = 18000;
  const HEATMAP_CANVAS_MAX_DIMENSION = 4096;
  const HEATMAP_CANVAS_MAX_PIXELS = 8000000;
  const HEATMAP_CANVAS_MIN_AXIS_RESOLUTION = 2048;
  const HEATMAP_CANVAS_DPR_CAP = 2;
  const HEATMAP_LIVE_MAX_ROW_LABELS = 160;
  const HEATMAP_LIVE_MAX_COLUMN_LABELS = 120;
  const HEATMAP_LIVE_ROW_LABEL_MIN_GAP_PX = 10;
  const HEATMAP_LIVE_COLUMN_LABEL_MIN_GAP_PX = 12;
  const HEATMAP_HEAVY_SCENE_MIN_WIDTH = 360;
  const HEATMAP_HEAVY_SCENE_MIN_HEIGHT = 300;
  const HEATMAP_HEAVY_SCENE_MAX_WIDTH = 4096;
  const HEATMAP_HEAVY_SCENE_MAX_HEIGHT = 4096;
  const HEATMAP_CLUSTER_WORKER = {
    url: 'js/workers/heatmap.worker.js',
    minItems: 60,
    minCells: 12000,
    timeoutMs: 20000
  };
  const HEATMAP_TRANSFORM_WORKER_TIMEOUT_MS = 120000;
  const HEATMAP_LOAD_SOURCE_DATA_VIEW_SWITCH = 'heatmap-data-view-switch';
  const HEATMAP_LOAD_SOURCE_CORRELATION_TAB_ACTIVATE = 'heatmap-correlation-tab-activate';
  const HEATMAP_LOAD_SOURCE_CORRELATION_SYNC = 'heatmap-correlation-view-sync';
  const HEATMAP_RUNTIME_KEY = `heatmap-runtime-${Math.random().toString(36).slice(2, 10)}`;

  function shouldSkipHeatmapDataViewSyncForLoadSource(source){
    return source === HEATMAP_LOAD_SOURCE_DATA_VIEW_SWITCH
      || source === HEATMAP_LOAD_SOURCE_CORRELATION_TAB_ACTIVATE
      || source === HEATMAP_LOAD_SOURCE_CORRELATION_SYNC;
  }

  let heatmapDataToolbarBound = false;
  const heatmapDataToolbarLastActivationByTabId = new Map();

  const state = {
    root: null,
    hot: null,
    scheduleDraw: () => {},
    fileName: 'correlation-heatmap.graph',
    titleText: 'Heatmap',
    rowAxisTitleText: '',
    svg: null,
    svgBox: null,
    statsEl: null,
    layout: null,
    minSvgWidth: 0,
    lastDataShape: { rows: 0, cols: 0 },
    lastAutoDrawEvaluation: null,
    performance: { loadData: null, draw: null, evaluation: null },
    lastViewOptions: null,
    lastStats: null,
    statsPanelModel: { resultsModel: null, reportModel: null },
    logPlusOne: false,
    isRendering: false,
    drawToken: 0,
    suspendControlSchedule: false,
    suspendDataViewMaterialization: false,
    activeMaterializedViewId: null,
    textAspectMetrics: null,
    emptyPlotNoticeEl: null,
    dendrogramSettings: {
      mode: DEFAULT_DENDROGRAM_MODE,
      thicknessPt: DEFAULT_DENDROGRAM_THICKNESS_PT,
      color: DEFAULT_DENDROGRAM_COLOR
    },
    labelPositions: { title: null },
    colorScheme: 'normal',
    palette: { ...DEFAULT_HEATMAP_PALETTE },
    valueScale: { ...DEFAULT_HEATMAP_VALUE_SCALE },
    lastResolvedValueScale: null,
    legendHeightMode: DEFAULT_HEATMAP_LEGEND_HEIGHT_MODE,
    clusterControlsTouched: false,
    clusterDefaultsAutoApplied: false,
    suspendAutoClusterDefaults: false
  };

  function resolveHeatmapRoot(tabLike){
    return Shared.workspaceTabs?.resolveComponentRoot?.({
      tabLike: tabLike || null,
      componentKey: 'heatmap',
      currentRoot: state.root,
      staticRootId: 'heatmapPage'
    }) || null;
  }

  function queryHeatmapRoot(selector, tabLike){
    const root = resolveHeatmapRoot(tabLike);
    if(!root || !selector){
      return null;
    }
    return root.querySelector?.(selector) || null;
  }

  function getHeatmapNodeById(id, tabLike){
    if(!id){
      return null;
    }
    const root = resolveHeatmapRoot(tabLike);
    if(root?.getElementById){
      const byId = root.getElementById(id);
      if(byId){
        return byId;
      }
    }
    return root?.querySelector?.(`#${id}`) || null;
  }

  function resolveHeatmapDrawableFrame(targetEl){
    const target = targetEl || state.svg || getHeatmapNodeById('heatmapSvg');
    const svgBox = state.svgBox
      || state.layout?.elements?.svgBox
      || target?.closest?.('.svgbox')
      || queryHeatmapRoot('#heatmapGraphPanel .svgbox')
      || null;
    const frame = Shared.componentLayout?.resolveDrawableFrame?.({
      componentName: 'heatmap',
      plot: target,
      svgBox,
      graphPanel: state.layout?.elements?.graphPanel || queryHeatmapRoot('#heatmapGraphPanel')
    });
    if(frame){
      return frame;
    }
    return {
      width: Math.max(0, Number(target?.clientWidth) || 0),
      height: Math.max(0, Number(target?.clientHeight) || 0),
      rawWidth: Math.max(0, Number(target?.clientWidth) || 0),
      rawHeight: Math.max(0, Number(target?.clientHeight) || 0),
      constrained: false,
      source: 'plot-fallback',
      authority: 'plot-fallback',
      svgBox,
      viewport: null,
      zoomScale: 1
    };
  }

  function createDefaultHeatmapTabContext(){
    const controls = normalizeHeatmapControlState();
    return {
      fileName: 'correlation-heatmap.graph',
      titleText: 'Heatmap',
      rowAxisTitleText: '',
      prismDerivedResult: null,
      logPlusOne: false,
      activeMaterializedViewId: null,
      controls,
      dendrogramSettings: {
        mode: DEFAULT_DENDROGRAM_MODE,
        thicknessPt: DEFAULT_DENDROGRAM_THICKNESS_PT,
        color: DEFAULT_DENDROGRAM_COLOR
      },
      labelPositions: { title: null },
      colorScheme: getDefaultHeatmapColorScheme(),
      palette: { ...DEFAULT_HEATMAP_PALETTE },
      valueScale: { ...DEFAULT_HEATMAP_VALUE_SCALE },
      legendHeightMode: DEFAULT_HEATMAP_LEGEND_HEIGHT_MODE,
      clusterControlsTouched: false,
      clusterDefaultsAutoApplied: false,
      suspendAutoClusterDefaults: false,
      lastDataShape: { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: null,
      performance: { loadData: null, draw: null, evaluation: null },
      notes: {
        text: '',
        open: false
      }
    };
  }

  function captureHeatmapNotesSnapshot(session = null){
    return getHeatmapNotesState(session || getActiveHeatmapSessionForState(), { syncFromControl: true });
  }

  function buildHeatmapTabContextSnapshotFromState(session = null){
    const defaults = createDefaultHeatmapTabContext();
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const ownerState = owner?.state || null;
    const clusterState = getHeatmapClusterState(owner);
    return {
      fileName: typeof ownerState?.fileName === 'string' && ownerState.fileName.trim()
        ? ownerState.fileName.trim()
        : defaults.fileName,
      prismDerivedResult: sourceOnlyPrismCorrelationIdentity(ownerState?.prismDerivedResult),
      titleText: ownerState?.titleText != null ? String(ownerState.titleText) : (state.titleText != null ? String(state.titleText) : defaults.titleText),
      rowAxisTitleText: ownerState?.rowAxisTitleText == null ? defaults.rowAxisTitleText : String(ownerState.rowAxisTitleText),
      logPlusOne: !!state.logPlusOne,
      activeMaterializedViewId: ownerState?.activeMaterializedViewId == null
        ? (state.activeMaterializedViewId == null ? null : String(state.activeMaterializedViewId))
        : String(ownerState.activeMaterializedViewId),
      controls: syncHeatmapControlStateToSession(owner, captureHeatmapControlStateFromDom()),
      dendrogramSettings: getHeatmapDendrogramSettings(owner),
      labelPositions: cloneSimple(state.labelPositions || defaults.labelPositions) || { ...defaults.labelPositions },
      colorScheme: getHeatmapColorScheme(owner),
      palette: getHeatmapPalette(owner),
      valueScale: state.palette?.version === 1 ? null : normalizeHeatmapValueScale(state.valueScale),
      legendHeightMode: normalizeHeatmapLegendHeightMode(state.legendHeightMode),
      clusterControlsTouched: !!clusterState.clusterControlsTouched,
      clusterDefaultsAutoApplied: !!clusterState.clusterDefaultsAutoApplied,
      suspendAutoClusterDefaults: !!clusterState.suspendAutoClusterDefaults,
      lastDataShape: cloneSimple(state.lastDataShape) || { ...defaults.lastDataShape },
      lastAutoDrawEvaluation: cloneSimple(state.lastAutoDrawEvaluation),
      lastStats: cloneSimple(state.lastStats),
      statsPanelModel: captureHeatmapStatsPanelModel(null, owner),
      performance: cloneSimple(state.performance) || { ...defaults.performance },
      notes: captureHeatmapNotesSnapshot(owner)
    };
  }

  function applyHeatmapTabContextSnapshot(context, options = {}){
    const defaults = createDefaultHeatmapTabContext();
    const source = context && typeof context === 'object' ? context : defaults;
    const ownerSession = ensureHeatmapSessionOwnershipShape(options.session)
      || getHeatmapProjectionSession({ reason: 'heatmap-apply-tab-context' })
      || getActiveHeatmapSessionForState();
    setHeatmapFileName(source.fileName, {
      session: ownerSession,
      force: true,
      skipExportRefresh: options.skipExportRefresh === true
    });
    state.titleText = source.titleText != null ? String(source.titleText) : defaults.titleText;
    state.rowAxisTitleText = source.rowAxisTitleText == null ? defaults.rowAxisTitleText : String(source.rowAxisTitleText);
    if(ownerSession){
      ownerSession.state.rowAxisTitleText = state.rowAxisTitleText;
    }
    state.logPlusOne = !!source.logPlusOne;
    setHeatmapColorScheme(source.colorScheme, ownerSession);
    setHeatmapActiveMaterializedViewId(
      source.activeMaterializedViewId == null ? null : String(source.activeMaterializedViewId),
      ownerSession
    );
    if(options.syncUi !== false){
      applyHeatmapControlStateToDom(source.controls || defaults.controls);
    }else{
      syncHeatmapControlStateToSession(ownerSession, source.controls || defaults.controls);
      state.logPlusOne = !!normalizeHeatmapControlState(source.controls || defaults.controls).adjust.logPlusOne;
    }
    state.dendrogramSettings = updateHeatmapDendrogramSettings(source.dendrogramSettings || defaults.dendrogramSettings, ownerSession);
    state.labelPositions = cloneSimple(source.labelPositions) || { ...defaults.labelPositions };
    state.palette = normalizeHeatmapPalette(source.palette);
    state.valueScale = state.palette.version === 1 ? null : normalizeHeatmapValueScale(source.valueScale);
    state.legendHeightMode = normalizeHeatmapLegendHeightMode(source.legendHeightMode);
    // Projection of an admitted owner must not invalidate its render cache.
    // Source and configuration mutations own invalidation; in particular a
    // cold cache restore has already installed this owner's resolved scale.
    state.lastResolvedValueScale = ownerSession?.cache?.renderRuntime?.lastResolvedValueScale || null;
    updateHeatmapClusterState({
      clusterControlsTouched: !!source.clusterControlsTouched,
      clusterDefaultsAutoApplied: !!source.clusterDefaultsAutoApplied,
      suspendAutoClusterDefaults: !!source.suspendAutoClusterDefaults
    }, ownerSession);
    state.lastDataShape = cloneSimple(source.lastDataShape) || { ...defaults.lastDataShape };
    state.lastAutoDrawEvaluation = cloneSimple(source.lastAutoDrawEvaluation) || null;
    state.lastStats = cloneSimple(source.lastStats) || null;
    state.statsPanelModel = normalizeHeatmapStatsPanelModel(source.statsPanelModel || {});
    state.performance = cloneSimple(source.performance) || { ...defaults.performance };
    if(options.syncUi !== false){
      if(state.lastStats){
        updateStats(state.lastStats);
      }else{
        restoreHeatmapStatsPanelModel(state.statsPanelModel, ownerSession);
      }
      projectHeatmapRowAxisTitleControl(ownerSession);
    }
    syncHeatmapNotesStateToSession(ownerSession, source.notes || defaults.notes);
    if(options.syncUi !== false){
      syncHeatmapPaletteInputs(ownerSession?.root || resolveHeatmapRoot(ownerSession?.tabId || null));
      applyHeatmapNotesStateToControl(ownerSession);
    }
  }

  const heatmapSessionsByTabId = new Map();
  // Transient visible-DOM projection bridge. Durable state belongs to the owner session map.
  let projectedHeatmapSession = null;

  // Compatibility bridge: visible-DOM projection tab id. Delete after every projection entrypoint receives explicit owner tab metadata.
  function getHeatmapProjectionTabId(){
    return Shared.componentLifecycle?.resolveProjectionTabId?.(heatmap, projectedHeatmapSession) || String(heatmap.__boundTabId || projectedHeatmapSession?.tabId || '').trim();
  }

  function getHeatmapProjectionSession(meta = {}, options = {}){
    const tabId = getHeatmapProjectionTabId();
    if(!tabId){ return null; }
    return getHeatmapSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'heatmap-projection-session' }, { create: options.create !== false });
  }

  function createDefaultHeatmapRefs(root = null){
    return {
      root: root || null,
      svg: null,
      svgBox: null,
      statsEl: null,
      emptyPlotNoticeEl: null,
      controls: null,
      notesControl: null
    };
  }

  function createDefaultHeatmapResultsState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      stats: cloneSimple(src.stats ?? src.lastStats ?? null) || null,
      statsPanelModel: normalizeHeatmapStatsPanelModel(src.statsPanelModel || {})
    };
  }

  function createDefaultHeatmapRenderRuntime(source = {}, options = {}){
    const src = source && typeof source === 'object' ? source : {};
    const lastRenderModel = options.retainModel === true
      ? (src.lastRenderModel || null)
      : (cloneSimple(src.lastRenderModel || null) || null);
    return {
      // Live owner-runtime normalization may retain the immutable model reference. New
      // sessions and restored records clone it so no mutable cache object can cross tabs.
      lastRenderModel,
      lastViewOptions: cloneSimple(src.lastViewOptions || null) || null,
      textAspectMetrics: cloneSimple(src.textAspectMetrics || null) || null,
      labelProjection: cloneSimple(src.labelProjection || null) || null,
      lastResolvedValueScale: cloneSimple(src.lastResolvedValueScale || null) || null,
      lastDataShape: cloneSimple(src.lastDataShape || null) || { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: cloneSimple(src.lastAutoDrawEvaluation || null) || null,
      titleLayout: cloneSimple(src.titleLayout || null) || null,
      pendingTitleLayout: cloneSimple(src.pendingTitleLayout || null) || null,
      // These signatures describe the committed lastRenderModel only. In-progress draw
      // request signatures live on the async draw token and must never advance this
      // pair before the matching model is committed. Otherwise cancel/retry can make
      // an older model look valid for newer owner data.
      dataSignature: typeof src.dataSignature === 'string' ? src.dataSignature : null,
      settingsSignature: typeof src.settingsSignature === 'string' ? src.settingsSignature : null,
      updatedAt: Date.now()
    };
  }

  function ensureHeatmapRenderRuntimeShape(runtime){
    if(!runtime || typeof runtime !== 'object'){
      return createDefaultHeatmapRenderRuntime();
    }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'lastRenderModel')){ runtime.lastRenderModel = null; }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'lastViewOptions')){ runtime.lastViewOptions = null; }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'textAspectMetrics')){ runtime.textAspectMetrics = null; }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'labelProjection')){ runtime.labelProjection = null; }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'lastResolvedValueScale')){ runtime.lastResolvedValueScale = null; }
    if(!runtime.lastDataShape || typeof runtime.lastDataShape !== 'object'){
      runtime.lastDataShape = { rows: 0, cols: 0 };
    }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'lastAutoDrawEvaluation')){ runtime.lastAutoDrawEvaluation = null; }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'titleLayout')){ runtime.titleLayout = null; }
    if(!Object.prototype.hasOwnProperty.call(runtime, 'pendingTitleLayout')){ runtime.pendingTitleLayout = null; }
    runtime.dataSignature = typeof runtime.dataSignature === 'string' ? runtime.dataSignature : null;
    runtime.settingsSignature = typeof runtime.settingsSignature === 'string' ? runtime.settingsSignature : null;
    runtime.updatedAt = Number.isFinite(Number(runtime.updatedAt)) ? Number(runtime.updatedAt) : Date.now();
    return runtime;
  }

  function createDefaultHeatmapDrawRuntime(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    const rawToken = Number(src.token ?? src.drawToken);
    const rawCycleId = Number(src.cycleId);
    const rawCompletedCycleId = Number(src.completedCycleId);
    return {
      token: Number.isFinite(rawToken) && rawToken >= 0 ? rawToken : 0,
      cycleId: Number.isFinite(rawCycleId) && rawCycleId >= 0 ? rawCycleId : 0,
      completedCycleId: Number.isFinite(rawCompletedCycleId) && rawCompletedCycleId >= 0 ? rawCompletedCycleId : 0,
      scheduled: src.scheduled === true,
      inProgress: src.inProgress === true,
      lastStatus: typeof src.lastStatus === 'string' ? src.lastStatus : 'idle',
      lastReason: typeof src.lastReason === 'string' ? src.lastReason : null,
      // requestOptions mirrors the exact draw currently accepted/running for this owner.
      // Keeping it until terminal completion lets deactivation move an in-flight request into
      // the replay queue instead of losing it mid-render. deferredOptions is the single
      // owner-scoped replay queue for any work that cannot run
      // now (inactive owner, hidden workspace, or stale frame). Scatter uses the same one-queue
      // model; keeping a second hidden queue created redundant state and divergent cleanup paths.
      requestOptions: normalizeHeatmapQueuedDrawOptions(src.requestOptions || src.scheduledDrawOptions),
      deferredOptions: normalizeHeatmapQueuedDrawOptions(
        src.deferredOptions || src.pendingDrawOptions || src.pendingOptions || src.deferredHiddenDrawOptions
      ),
      deferredDrawReplayHandle: src.deferredDrawReplayHandle || null,
      updatedAt: Date.now()
    };
  }

  function normalizeHeatmapSessionTabId(tabLike = null, meta = {}){
    const direct = typeof tabLike === 'string' || typeof tabLike === 'number' ? tabLike : null;
    const objectTabId = tabLike && typeof tabLike === 'object' ? (tabLike.id || tabLike.tabId || tabLike.workspaceTabId || null) : null;
    const resolved = direct
      || objectTabId
      || meta?.tabId
      || meta?.workspaceTabId
      || meta?.tab?.id
      || meta?.__workspaceSessionMeta?.tabId
      || resolveHeatmapAsyncTabId(meta || {}, state.hot)
      || getHeatmapProjectionTabId()
      || '';
    return String(resolved || '').trim();
  }

  function normalizeHeatmapDendrogramStyle(value = {}){
    const source = value && typeof value === 'object' ? value : {};
    const mode = source.mode === 'fixed' ? 'fixed' : DEFAULT_DENDROGRAM_MODE;
    const thicknessPt = Number(source.thicknessPt);
    const color = typeof source.color === 'string' ? source.color.trim() : '';
    return {
      mode,
      thicknessPt: Number.isFinite(thicknessPt) && thicknessPt > 0
        ? Math.max(MIN_DENDROGRAM_THICKNESS_PT, thicknessPt)
        : DEFAULT_DENDROGRAM_THICKNESS_PT,
      color: color || DEFAULT_DENDROGRAM_COLOR
    };
  }

  function normalizeHeatmapDendrogramSettings(value){
    const row = normalizeHeatmapDendrogramStyle(value);
    const column = normalizeHeatmapDendrogramStyle({ ...row, ...value?.column });
    return packHeatmapDendrogramStyles(row, column);
  }

  function packHeatmapDendrogramStyles(row, column){
    return Object.keys(row).every(key => row[key] === column[key]) ? row : { ...row, column };
  }

  function heatmapDendrogramStyle(settings, scope){
    return normalizeHeatmapDendrogramStyle(scope === 'column' ? settings.column || settings : settings);
  }

  function resolveHeatmapDendrogramStrokeWidthCssPx(settings, autoScaledThickness){
    const normalized = normalizeHeatmapDendrogramStyle(settings);
    if(normalized.mode !== 'fixed'){
      return autoScaledThickness;
    }
    const converted = Shared.exportProjection?.pointsToCssPx?.(normalized.thicknessPt);
    return Number.isFinite(converted) && converted > 0
      ? converted
      : normalized.thicknessPt * (96 / 72);
  }

  function createHeatmapSession({ tabId, root = null, initialState = null } = {}){
    const normalizedTabId = String(tabId || '').trim();
    const durableState = initialState && typeof initialState === 'object'
      ? { ...createDefaultHeatmapTabContext(), ...(cloneSimple(initialState) || initialState) }
      : createDefaultHeatmapTabContext();
    durableState.prismDerivedResult = sourceOnlyPrismCorrelationIdentity(durableState.prismDerivedResult);
    durableState.controls = normalizeHeatmapControlState(durableState.controls || durableState.config || {});
    durableState.logPlusOne = !!durableState.controls.adjust.logPlusOne;
    durableState.lastStats = cloneSimple(durableState.lastStats || null) || null;
    durableState.statsPanelModel = normalizeHeatmapStatsPanelModel(durableState.statsPanelModel || {});
    durableState.notes = normalizeHeatmapNotesState(durableState.notes || {});
    durableState.dendrogramSettings = normalizeHeatmapDendrogramSettings(durableState.dendrogramSettings);
    return {
      componentKey: 'heatmap',
      tabId: normalizedTabId,
      root: root || null,
      state: durableState,
      refs: createDefaultHeatmapRefs(root || null),
      cache: {
        renderRuntime: createDefaultHeatmapRenderRuntime(initialState?.renderState || initialState || {}),
        completedClusters: new Map()
      },
      listeners: new Map(),
      timers: {
        drawRuntime: createDefaultHeatmapDrawRuntime(),
        materialization: { token: 0, frameHandle: null, task: null }
      },
      workers: new Map(),
      managers: {
        hot: null,
        dataViews: null,
        layout: null
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      results: createDefaultHeatmapResultsState(initialState || {})
    };
  }

  function ensureHeatmapSessionOwnershipShape(session){
    if(!session || typeof session !== 'object'){
      return null;
    }
    session.componentKey = 'heatmap';
    session.tabId = String(session.tabId || '').trim();
    session.root = session.root || null;
    if(!session.state || typeof session.state !== 'object'){
      session.state = createDefaultHeatmapTabContext();
    }else{
      const defaults = createDefaultHeatmapTabContext();
      Object.keys(defaults).forEach(key => {
        if(!Object.prototype.hasOwnProperty.call(session.state, key)){
          session.state[key] = defaults[key];
        }
      });
    }
    session.state.controls = normalizeHeatmapControlState(session.state.controls || session.state.config || {});
    session.state.logPlusOne = !!session.state.controls.adjust.logPlusOne;
    session.state.statsPanelModel = normalizeHeatmapStatsPanelModel(session.state.statsPanelModel || {});
    session.state.notes = normalizeHeatmapNotesState(session.state.notes || {});
    session.state.dendrogramSettings = normalizeHeatmapDendrogramSettings(session.state.dendrogramSettings);
    session.state.clusterControlsTouched = !!session.state.clusterControlsTouched;
    session.state.clusterDefaultsAutoApplied = !!session.state.clusterDefaultsAutoApplied;
    session.state.suspendAutoClusterDefaults = !!session.state.suspendAutoClusterDefaults;
    session.refs = session.refs && typeof session.refs === 'object' ? session.refs : createDefaultHeatmapRefs(session.root || null);
    session.refs.root = session.refs.root || session.root || null;
    session.refs.controls = session.refs.controls && typeof session.refs.controls === 'object' ? session.refs.controls : null;
    session.cache = session.cache && typeof session.cache === 'object' ? session.cache : {};
    session.cache.renderRuntime = ensureHeatmapRenderRuntimeShape(session.cache.renderRuntime);
    session.cache.completedClusters = session.cache.completedClusters instanceof Map ? session.cache.completedClusters : new Map();
    session.listeners = session.listeners instanceof Map ? session.listeners : new Map();
    session.timers = session.timers && typeof session.timers === 'object' ? session.timers : {};
    session.timers.drawRuntime = createDefaultHeatmapDrawRuntime(session.timers.drawRuntime || {});
    session.timers.materialization = session.timers.materialization && typeof session.timers.materialization === 'object'
      ? session.timers.materialization
      : { token: 0, frameHandle: null, task: null };
    session.timers.materialization.token = Math.max(0, Number(session.timers.materialization.token) || 0);
    session.workers = session.workers instanceof Map ? session.workers : new Map();
    session.managers = session.managers && typeof session.managers === 'object' ? session.managers : {};
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'hot')){ session.managers.hot = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'dataViews')){ session.managers.dataViews = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'layout')){ session.managers.layout = null; }
    session.results = createDefaultHeatmapResultsState(session.results || {
      stats: session.state.lastStats,
      statsPanelModel: session.state.statsPanelModel
    });
    session.updatedAt = Number.isFinite(Number(session.updatedAt)) ? Number(session.updatedAt) : Date.now();
    return session;
  }

  function isHeatmapSessionActiveForModuleState(session){
    if(!session || typeof session !== 'object' || !String(session.tabId || '').trim()){ return false; }
    return Shared.componentLifecycle?.canOwnerUseLiveProjection?.('heatmap', session, {
      component: heatmap,
      projectedSession: projectedHeatmapSession,
      session,
      root: state.root || null
    }) === true;
  }

  function getHeatmapSession(tabLike = null, meta = {}, options = {}){
    const tabId = normalizeHeatmapSessionTabId(tabLike, meta);
    if(!tabId){
      return options.fallbackActive === true ? ensureHeatmapSessionOwnershipShape(projectedHeatmapSession) : null;
    }
    let session = heatmapSessionsByTabId.get(tabId) || null;
    if(!session && options.create === true){
      const payloadConfig = Shared.workspaceTabs?.resolveTab?.(tabId)?.payload?.config;
      const initialState = options.initialState || (payloadConfig
        ? { controls: normalizeHeatmapControlState(payloadConfig) }
        : null);
      session = createHeatmapSession({
        tabId,
        root: resolveHeatmapRoot(tabLike || tabId || null) || (String(getHeatmapProjectionTabId() || '') === tabId ? state.root : null),
        initialState
      });
      heatmapSessionsByTabId.set(tabId, session);
    }
    return ensureHeatmapSessionOwnershipShape(session);
  }

  function getHeatmapWorkspaceActiveTabId(){
    return String(Shared.componentLifecycle?.resolveWorkspaceActiveTabId?.('heatmap') || '').trim();
  }

  function getActiveHeatmapSessionForState(){
    // Global Heatmap state is only a projection of one owner session. Prefer that exact
    // owner until activation explicitly rebinds the projection; workspace selection can
    // change earlier than the DOM and must never redirect module-state reads by itself.
    const projectedTabId = getHeatmapProjectionTabId();
    if(projectedTabId){
      return getHeatmapSession(projectedTabId, {
        tabId: projectedTabId,
        reason: 'active-heatmap-session-projection'
      }, { create: true });
    }
    if(projectedHeatmapSession){
      return ensureHeatmapSessionOwnershipShape(projectedHeatmapSession);
    }
    const workspaceActiveTabId = getHeatmapWorkspaceActiveTabId();
    return workspaceActiveTabId
      ? getHeatmapSession(workspaceActiveTabId, {
          tabId: workspaceActiveTabId,
          reason: 'active-heatmap-session-workspace-fallback'
        }, { create: true })
      : null;
  }

  function scheduleHeatmapDrawForSession(session = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(!shaped){
      return false;
    }
    if(Shared.hot?.shouldDeferOwnerProjectionDraw?.(shaped, options)){
      return false;
    }
    const sourceOptions = normalizeDrawOptions(options || {});
    const scheduleOptions = sanitizeHeatmapDrawOptions({
      ...sourceOptions,
      tabId: shaped.tabId || sourceOptions.tabId || undefined,
      reason: sourceOptions.reason || 'heatmap-session-draw'
    });
    if(!isHeatmapSessionActiveForModuleState(shaped)){
      updateHeatmapDrawRuntime(shaped, runtime => {
        runtime.deferredOptions = mergeHeatmapDrawOptionState(
          runtime.deferredOptions,
          scheduleOptions,
          { preservePreviousReason: 'view-only' }
        );
        runtime.lastStatus = 'deferred';
        runtime.lastReason = scheduleOptions.reason || runtime.lastReason || 'inactive-owner';
      }, { mirrorActive: false });
      shaped.updatedAt = Date.now();
      return false;
    }
    if(typeof state.scheduleDraw !== 'function'){
      return false;
    }
    shaped.updatedAt = Date.now();
    const scheduled = state.scheduleDraw(sanitizeHeatmapDrawOptions(scheduleOptions));
    return scheduled !== false;
  }

  function scheduleActiveHeatmapDraw(options = {}){
    return scheduleHeatmapDrawForSession(getActiveHeatmapSessionForState(), options);
  }

  function normalizeHeatmapLabelPositions(value){
    return cloneSimple(value) || { title: null };
  }

  function patchHeatmapVisualState(session = null, patch = {}, meta = {}){
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const hasTitle = Object.prototype.hasOwnProperty.call(patch || {}, 'titleText');
    const hasPositions = Object.prototype.hasOwnProperty.call(patch || {}, 'labelPositions');
    const nextTitle = hasTitle ? String(patch.titleText == null ? '' : patch.titleText) : state.titleText;
    const nextPositions = hasPositions ? normalizeHeatmapLabelPositions(patch.labelPositions) : normalizeHeatmapLabelPositions(state.labelPositions);
    if(owner?.state){
      if(hasTitle){ owner.state.titleText = nextTitle; }
      if(hasPositions){ owner.state.labelPositions = nextPositions; }
      owner.updatedAt = Date.now();
      debugLog('Debug: heatmap visual state patched to owner session', {
        tabId: owner.tabId || null,
        reason: meta?.reason || null,
        title: hasTitle,
        labelPositions: hasPositions
      });
    }
    if(!owner || isHeatmapSessionActiveForModuleState(owner)){
      if(hasTitle){ state.titleText = nextTitle; }
      if(hasPositions){ state.labelPositions = nextPositions; }
    }
    return { titleText: nextTitle, labelPositions: nextPositions };
  }

  function commitHeatmapLabelPosition(owner, key, value){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab || !owner?.state) return false;
    const reason = 'heatmap-' + key + '-position';
    return Shared.styleUndo.commitLabelPosition({
      tab, key, value,
      read: () => normalizeHeatmapLabelPositions(owner.state.labelPositions)[key] ?? null,
      isLive: () => heatmapSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => getPayload({ tab, tabId: owner.tabId }),
      project(next){
        const nextPositions = normalizeHeatmapLabelPositions({ ...normalizeHeatmapLabelPositions(owner.state.labelPositions), [key]: next });
        owner.state.labelPositions = nextPositions;
        owner.updatedAt = Date.now();
        if(isHeatmapSessionActiveForModuleState(owner)){
          state.labelPositions = nextPositions;
          Shared.graphPresentationToolbar?.refresh?.();
        }
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('heatmap', { tabId: owner.tabId, reason });
        if(isHeatmapSessionActiveForModuleState(owner)) scheduleHeatmapDrawForSession(owner, { reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
      }
    });
  }

  function patchHeatmapLabelPosition(session = null, key, value, meta = {}){
    const nextPositions = normalizeHeatmapLabelPositions({
      ...normalizeHeatmapLabelPositions(state.labelPositions),
      [key]: value || null
    });
    return patchHeatmapVisualState(session, { labelPositions: nextPositions }, meta);
  }

  function captureHeatmapTitleLayoutBaseline(ownerSession = null, title = null){
    const svg = title?.ownerSVGElement || state.svg || null;
    const runtime = ownerSession?.cache?.renderRuntime || {};
    const projection = svg?.__heatmapLabelProjection || runtime.labelProjection || null;
    if(!svg || !projection){ return null; }
    const lineHeight = Number(runtime.titleLayout?.lineHeight)
      || Number(title?.dataset?.titleLineHeight)
      || Number.parseFloat(global.getComputedStyle?.(title)?.fontSize || '')
      || Number.parseFloat(title?.getAttribute?.('font-size') || '')
      || 16;
    const titleText = ownerSession?.state?.titleText != null
      ? String(ownerSession.state.titleText)
      : String(title?.dataset?.titleBlockText ?? title?.textContent ?? '');
    return {
      lineCount: titleText.replace(/\r\n?/g, '\n').split('\n').length,
      lineHeight,
      additionalExtent: runtime.titleLayout?.additionalExtent,
      clearanceExtraExtent: runtime.titleLayout?.clearanceExtraExtent,
      titleX: Number(title?.getAttribute?.('x')) || 0,
      titleY: Number(title?.getAttribute?.('y')) || 0,
      sceneWidth: Number(svg.dataset?.heatmapSceneWidth) || 0,
      sceneHeight: Number(svg.dataset?.heatmapSceneHeight) || 0,
      modelType: String(svg.dataset?.heatmapModelType || ''),
      view: String(svg.dataset?.heatmapView || ''),
      layoutKey: runtime.titleLayout?.layoutKey || null
    };
  }

  function areHeatmapLayoutArraysEqual(left, right, mode = 'string'){
    if(!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length){ return false; }
    return left.every((value, index) => {
      if(mode === 'number'){
        return Math.abs((Number(value) || 0) - (Number(right[index]) || 0)) <= 1e-6;
      }
      if(mode === 'boolean') return !!value === !!right[index];
      return String(value ?? '') === String(right[index] ?? '');
    });
  }

  function buildHeatmapTitleLayoutKey(options = {}){
    const frame = options.drawableFrame || {};
    return JSON.stringify({
      modelType: options.modelType || '',
      view: options.view || '',
      rowCount: Number(options.rowCount) || 0,
      columnCount: Number(options.columnCount) || 0,
      cellSize: Number(options.cellSize) || 0,
      matrixExtentPt: options.matrixExtentPt,
      ...serializeHeatmapMatrixAppearance(options.matrixAppearance),
      frameWidth: Number(frame.width) || 0,
      frameHeight: Number(frame.height) || 0,
      titleFontSize: Number(options.titleFontSize) || 0,
      scaleFontSize: Number(options.scaleFontSize) || 0,
      maxRowLabelFontSize: Number(options.maxRowLabelFontSize) || 0,
      maxColumnLabelFontSize: Number(options.maxColumnLabelFontSize) || 0,
      maxRowLabelWidth: Number(options.maxRowLabelWidth) || 0,
      maxColumnLabelWidth: Number(options.maxColumnLabelWidth) || 0,
      rowLabelDisplaySizeOverrides: (options.rowLabelDisplaySizeOverrides || []).map(Boolean),
      columnLabelDisplaySizeOverrides: (options.columnLabelDisplaySizeOverrides || []).map(Boolean),
      rowDendrogram: options.showRowDendrogram === true,
      columnDendrogram: options.showColumnDendrogram === true,
      rendererAspectLocked: options.rendererAspectLocked === true,
      resizerAspectLocked: options.resizerAspectLocked === true
    });
  }

  function heatmapTitleLayoutMatchesProjection(layout, projection, options = {}){
    if(!layout || !projection || layout.modelType !== String(options.modelType || '')
      || layout.view !== String(options.view || '')
      || layout.layoutKey !== options.layoutKey){
      return false;
    }
    return areHeatmapLayoutArraysEqual(projection.rowLabels, options.rowLabels)
      && areHeatmapLayoutArraysEqual(projection.columnLabels, options.columnLabels)
      && areHeatmapLayoutArraysEqual(projection.rowLabelFontSizes, options.rowLabelFontSizes, 'number')
      && areHeatmapLayoutArraysEqual(projection.columnLabelFontSizes, options.columnLabelFontSizes, 'number')
      && areHeatmapLayoutArraysEqual(projection.rowLabelDisplaySizeOverrides, options.rowLabelDisplaySizeOverrides, 'boolean')
      && areHeatmapLayoutArraysEqual(projection.columnLabelDisplaySizeOverrides, options.columnLabelDisplaySizeOverrides, 'boolean');
  }

  function bindHeatmapTitleInlineInteraction(title, ownerSession = null){
    const owner = ensureHeatmapSessionOwnershipShape(ownerSession || getActiveHeatmapSessionForState());
    if(!title || !owner || typeof makeEditable !== 'function'){ return false; }
    let initialValue = null;
    const applyTitle = (value, reason = 'heatmap-title-edit') => {
      const nextValue = value != null ? String(value) : '';
      patchHeatmapVisualState(owner, { titleText: nextValue }, { reason });
      if(title.isConnected && !Shared.fontControls?.setTitleText?.(title, nextValue) && title.textContent !== nextValue){ title.textContent = nextValue; }
      return nextValue;
    };
    makeEditable(title, txt => {
      const nextValue = txt != null ? String(txt) : '';
      const previous = initialValue != null
        ? String(initialValue)
        : String(owner.state?.titleText ?? title.textContent ?? '');
      applyTitle(nextValue, 'heatmap-title-commit');
      if(previous !== nextValue){
        scheduleHeatmapDrawForSession(owner, {
          tabId: owner.tabId || undefined,
          renderImpact: 'layout',
          reason: 'heatmap-title-commit'
        });
        recordHeatmapChange('heatmap:title', previous, nextValue, value => {
          applyTitle(value, 'heatmap-title-undo-redo');
          scheduleHeatmapDrawForSession(owner, {
            tabId: owner.tabId || undefined,
            renderImpact: 'layout',
            reason: 'heatmap-title-undo-redo'
          });
          return true;
        });
      }else{
        updateHeatmapRenderRuntime(owner, runtime => { runtime.pendingTitleLayout = null; });
      }
      initialValue = null;
    }, {
      getInitialValue: () => String(owner.state?.titleText ?? title.textContent ?? ''),
      onEditCheckpoint: (currentValue, _target, reason) => {
        const nextValue = currentValue != null ? String(currentValue) : '';
        if(reason === 'history-restore'){
          initialValue = nextValue;
          return true;
        }
        const previous = initialValue != null
          ? String(initialValue)
          : String(owner.state?.titleText ?? title.textContent ?? '');
        if(previous === nextValue) return false;
        recordHeatmapChange('heatmap:title', previous, nextValue, value => {
          applyTitle(value, 'heatmap-title-undo-redo');
          scheduleHeatmapDrawForSession(owner, {
            tabId: owner.tabId || undefined,
            renderImpact: 'layout',
            reason: 'heatmap-title-undo-redo'
          });
          return true;
        });
        initialValue = nextValue;
        return true;
      },
      onEditStart: () => {
        initialValue = String(owner.state?.titleText ?? title.textContent ?? '');
        const baseline = captureHeatmapTitleLayoutBaseline(owner, title);
        if(baseline){
          updateHeatmapRenderRuntime(owner, runtime => {
            runtime.pendingTitleLayout = baseline;
          });
        }
        updateHeatmapDrawRuntime(owner, runtime => { runtime.inlineTextEditing = true; }, { seedFromActive: true });
      },
      onInput: value => {
        applyTitle(value, 'heatmap-title-input');
        Shared.textBlock?.markDraftModified?.(title, owner, 'heatmap', 'heatmap-title-draft');
      },
      onEditEnd: () => {
        // makeEditable reports the initial value when Escape cancels. Input is
        // mirrored to the owner session for live state, so restore that owner
        // value before ending the edit instead of leaving a hidden mutation.
        if(initialValue != null){
          const restoredValue = String(initialValue);
          patchHeatmapVisualState(owner, { titleText: restoredValue }, { reason: 'heatmap-title-cancel' });
          Shared.textBlock?.markDraftModified?.(title, owner, 'heatmap', 'heatmap-title-cancel');
          if(title.isConnected && title.textContent !== restoredValue){
            title.textContent = restoredValue;
          }
          updateHeatmapRenderRuntime(owner, runtime => { runtime.pendingTitleLayout = null; });
        }
        initialValue = null;
        updateHeatmapDrawRuntime(owner, runtime => { runtime.inlineTextEditing = false; }, { seedFromActive: true });
      }
    });
    return true;
  }

  function rehydrateHeatmapInlineTextInteractions(svg, ownerSession = null){
    const title = svg?.querySelector?.('[data-font-role="graphTitle"]') || null;
    return title ? bindHeatmapTitleInlineInteraction(title, ownerSession) : true;
  }

  function bindHeatmapSessionForTab(tabLike = null, meta = {}){
    const tabId = normalizeHeatmapSessionTabId(tabLike, meta);
    if(!tabId){
      return null;
    }
    if(projectedHeatmapSession && projectedHeatmapSession.tabId && projectedHeatmapSession.tabId !== tabId){
      captureHeatmapSessionStateFromActive(projectedHeatmapSession, {
        ...(meta || {}),
        allowProjectedOwnerCapture: true,
        reason: meta?.reason || 'heatmap-session-switch-capture'
      });
    }
    const session = getHeatmapSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'heatmap-session-bind' }, { create: true });
    if(!session){ return null; }
    projectedHeatmapSession = session;
    heatmap.__heatmapSessionTabId = session.tabId;
    const workspaceActiveTabId = getHeatmapWorkspaceActiveTabId();
    const sessionIsActiveOwner = !workspaceActiveTabId || workspaceActiveTabId === session.tabId;
    if(!heatmap.__boundTabId || sessionIsActiveOwner){
      heatmap.__boundTabId = session.tabId;
    }
    const resolvedRoot = resolveHeatmapRoot(tabLike || tabId || null) || session.root || (sessionIsActiveOwner ? state.root : null) || null;
    session.root = resolvedRoot || session.root || null;
    if(sessionIsActiveOwner){
      // Session binding establishes ownership only. DOM projection is a separate lifecycle
      // step and must run after the target root, controls, table, and layout are ready.
      // Keeping projection out of this resolver prevents recursive/partial initialization
      // when workspace hooks and component.init() both bind the same owner.
      syncHeatmapDrawRuntimeMirror(session.timers.drawRuntime, session);
      syncHeatmapRenderRuntimeMirror(session.cache.renderRuntime, session);
      syncHeatmapResultsMirror(session.results, session);
    }
    session.updatedAt = Date.now();
    return session;
  }

  function syncHeatmapSessionRefsFromActive(session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || projectedHeatmapSession);
    if(!shaped){ return null; }
    if(shaped.tabId && !isHeatmapSessionActiveForModuleState(shaped)){
      return shaped;
    }
    const activeRoot = state.root || null;
    if(shaped.root && activeRoot && shaped.root !== activeRoot){
      debugLog('Debug: heatmap session ref capture skipped for mismatched root', {
        tabId: shaped.tabId || null,
        reason: 'owner-root-mismatch'
      });
      return shaped;
    }
    shaped.root = activeRoot || shaped.root || null;
    shaped.refs.root = shaped.root || null;
    shaped.refs.svg = heatmapNodeBelongsToRoot(state.svg, shaped.root) ? state.svg : null;
    shaped.refs.svgBox = heatmapNodeBelongsToRoot(state.svgBox, shaped.root) ? state.svgBox : null;
    shaped.refs.statsEl = heatmapNodeBelongsToRoot(state.statsEl, shaped.root) ? state.statsEl : null;
    shaped.refs.emptyPlotNoticeEl = heatmapNodeBelongsToRoot(state.emptyPlotNoticeEl, shaped.root)
      ? state.emptyPlotNoticeEl
      : null;
    shaped.refs.controls = resolveHeatmapControlRefs(shaped.root, refs);
    shaped.refs.notesControl = heatmapNodeBelongsToRoot(notesState.control, shaped.root)
      ? notesState.control
      : null;
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function getHeatmapHotOwnerTabId(hotInstance){
    return String(Shared.componentLifecycle?.resolveOwnedObjectTabId?.(hotInstance, 'heatmap') || '').trim();
  }

  function getHeatmapTabIdFromTarget(target = null){
    return String(Shared.componentLifecycle?.resolveTabIdFromTarget?.(target) || '').trim();
  }

  function getHeatmapActiveTabId(){
    return String(Shared.componentLifecycle?.resolveActiveComponentTabId?.('heatmap', heatmap, projectedHeatmapSession) || '').trim();
  }

  function getHeatmapCallbackOwner(meta = {}){
    const target = meta?.target || meta?.event?.currentTarget || meta?.event?.target || null;
    const tabId = String(meta?.tabId || getHeatmapHotOwnerTabId(meta?.hot) || getHeatmapTabIdFromTarget(target) || getHeatmapActiveTabId() || '').trim();
    return {
      tabId,
      session: tabId
        ? getHeatmapSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'heatmap-callback-owner' }, { create: true })
        : getActiveHeatmapSessionForState(),
      hot: meta?.hot || null
    };
  }

  function isHeatmapCallbackOwnerActive(owner = null){
    const ownerTabId = String(owner?.tabId || owner?.session?.tabId || '').trim();
    if(!ownerTabId){ return false; }
    return !!owner?.session && isHeatmapSessionActiveForModuleState(owner.session);
  }

  function getHeatmapSessionForHot(hotInstance = null, meta = {}, options = {}){
    const tabId = getHeatmapHotOwnerTabId(hotInstance);
    if(tabId){
      return getHeatmapSession(tabId, { ...(meta || {}), tabId }, { create: options.create === true });
    }
    return options.fallbackActive === false ? null : getActiveHeatmapSessionForState();
  }

  function getHeatmapSessionForDrawOptions(options = {}, meta = {}){
    const source = options && typeof options === 'object' ? options : {};
    if(source.session && typeof source.session === 'object'){
      return ensureHeatmapSessionOwnershipShape(source.session);
    }
    const tabId = String(source.tabId || meta?.tabId || '').trim();
    if(tabId){
      return getHeatmapSession(tabId, { ...(meta || {}), ...(source || {}), tabId }, { create: false });
    }
    const hotSession = getHeatmapSessionForHot(source.hot || source.hotInstance || meta?.hot || meta?.hotInstance || null, meta || {}, { create: false, fallbackActive: false });
    if(hotSession){
      return hotSession;
    }
    return meta?.fallbackActive === false ? null : getActiveHeatmapSessionForState();
  }

  const heatmapHotBelongsToSession = (hotInstance, session = null) => (
    Shared.componentLifecycle?.ownedHotBelongsToSession?.(hotInstance, session, 'heatmap', {
      ensureSession: ownerSession => ensureHeatmapSessionOwnershipShape(ownerSession || projectedHeatmapSession || getActiveHeatmapSessionForState())
    }) === true
  );

  const heatmapDataViewsManagerBelongsToSession = (manager = null, session = null) => (
    Shared.componentLifecycle?.ownedDataViewsManagerBelongsToSession?.(manager, session, 'heatmap', {
      ensureSession: ownerSession => ensureHeatmapSessionOwnershipShape(ownerSession || projectedHeatmapSession || getActiveHeatmapSessionForState())
    }) === true
  );

  function syncHeatmapSessionManagersFromActive(session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || projectedHeatmapSession);
    if(!shaped){ return null; }
    const hotBelongsToSession = heatmapHotBelongsToSession(state.hot, shaped);
    if(hotBelongsToSession){
      const manager = state.hot?.__heatmapDataViewsManager || null;
      shaped.managers.hot = state.hot;
      shaped.managers.dataViews = heatmapDataViewsManagerBelongsToSession(manager, shaped) ? manager : shaped.managers.dataViews || null;
    }
    if(!shaped.managers.hot || !heatmapHotBelongsToSession(shaped.managers.hot, shaped)){
      shaped.managers.hot = null;
      shaped.managers.dataViews = null;
    }
    if(isHeatmapSessionActiveForModuleState(shaped)){
      shaped.managers.layout = state.layout || shaped.managers.layout || null;
    }
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function syncHeatmapDrawRuntimeMirror(runtime, session = null){
    if(!runtime){
      return null;
    }
    const shouldMirror = !session || isHeatmapSessionActiveForModuleState(session);
    if(shouldMirror){
      state.drawToken = Number(runtime.token) || 0;
      deferredDrawReplayHandle = runtime.deferredDrawReplayHandle || null;
    }
    return runtime;
  }

  function getHeatmapDrawRuntime(session = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(shaped?.timers){
      if(options.seedFromActive === true){
        shaped.timers.drawRuntime = createDefaultHeatmapDrawRuntime({
          ...(shaped.timers.drawRuntime || {}),
          token: state.drawToken,
          requestOptions: shaped.timers.drawRuntime?.requestOptions || null,
          deferredOptions: shaped.timers.drawRuntime?.deferredOptions || null,
          deferredDrawReplayHandle
        });
      }else{
        shaped.timers.drawRuntime = createDefaultHeatmapDrawRuntime(shaped.timers.drawRuntime || {});
      }
      return syncHeatmapDrawRuntimeMirror(shaped.timers.drawRuntime, shaped);
    }
    return syncHeatmapDrawRuntimeMirror(createDefaultHeatmapDrawRuntime({
      token: state.drawToken,
      deferredOptions: null,
      deferredDrawReplayHandle
    }), null);
  }

  function updateHeatmapDrawRuntime(session = null, mutator = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const runtime = getHeatmapDrawRuntime(shaped, { seedFromActive: options.seedFromActive === true });
    if(typeof mutator === 'function'){
      mutator(runtime);
    }
    runtime.updatedAt = Date.now();
    if(shaped){
      shaped.timers.drawRuntime = runtime;
      shaped.updatedAt = Date.now();
    }
    return syncHeatmapDrawRuntimeMirror(runtime, shaped);
  }

  function syncHeatmapRenderRuntimeMirror(runtime, session = null){
    if(!runtime){
      return null;
    }
    const shouldMirror = !session || isHeatmapSessionActiveForModuleState(session);
    if(shouldMirror){
      state.lastViewOptions = runtime.lastViewOptions || null;
      state.textAspectMetrics = runtime.textAspectMetrics || null;
      state.lastResolvedValueScale = runtime.lastResolvedValueScale || null;
      state.lastDataShape = cloneSimple(runtime.lastDataShape || null) || { rows: 0, cols: 0 };
      state.lastAutoDrawEvaluation = cloneSimple(runtime.lastAutoDrawEvaluation || null) || null;
    }
    return runtime;
  }

  function getHeatmapRenderRuntime(session = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(shaped?.cache){
      const runtime = ensureHeatmapRenderRuntimeShape(shaped.cache.renderRuntime);
      if(options.seedFromActive === true){
        runtime.lastViewOptions = state.lastViewOptions || null;
        runtime.textAspectMetrics = state.textAspectMetrics || null;
        runtime.lastResolvedValueScale = state.lastResolvedValueScale || null;
        runtime.lastDataShape = state.lastDataShape || { rows: 0, cols: 0 };
        runtime.lastAutoDrawEvaluation = state.lastAutoDrawEvaluation || null;
      }
      shaped.cache.renderRuntime = runtime;
      return syncHeatmapRenderRuntimeMirror(runtime, shaped);
    }
    return syncHeatmapRenderRuntimeMirror(createDefaultHeatmapRenderRuntime({
      lastRenderModel: null,
      lastViewOptions: state.lastViewOptions,
      textAspectMetrics: state.textAspectMetrics,
      lastResolvedValueScale: state.lastResolvedValueScale,
      lastDataShape: state.lastDataShape,
      lastAutoDrawEvaluation: state.lastAutoDrawEvaluation
    }), null);
  }

  function updateHeatmapRenderRuntime(session = null, mutator = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const runtime = getHeatmapRenderRuntime(shaped, { seedFromActive: options.seedFromActive === true });
    if(typeof mutator === 'function'){
      mutator(runtime);
    }
    runtime.updatedAt = Date.now();
    if(shaped){
      shaped.cache.renderRuntime = runtime;
      shaped.updatedAt = Date.now();
    }
    return syncHeatmapRenderRuntimeMirror(runtime, shaped);
  }


  function getHeatmapActiveRenderModel(session = null){
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    return owner?.cache?.renderRuntime?.lastRenderModel || null;
  }

  function syncHeatmapResultsMirror(results, session = null){
    if(!results){
      return null;
    }
    const normalized = createDefaultHeatmapResultsState(results);
    const shouldMirror = !session || isHeatmapSessionActiveForModuleState(session);
    if(shouldMirror){
      state.lastStats = cloneSimple(normalized.stats || null) || null;
      state.statsPanelModel = normalizeHeatmapStatsPanelModel(normalized.statsPanelModel || {});
    }
    if(session){
      session.results = normalized;
      session.state.lastStats = cloneSimple(normalized.stats || null) || null;
      session.state.statsPanelModel = normalizeHeatmapStatsPanelModel(normalized.statsPanelModel || {});
      session.updatedAt = Date.now();
    }
    return normalized;
  }

  function updateHeatmapResultsState(session = null, mutator = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const results = createDefaultHeatmapResultsState(shaped?.results || {
      stats: state.lastStats,
      statsPanelModel: state.statsPanelModel
    });
    if(typeof mutator === 'function'){
      mutator(results);
    }
    return syncHeatmapResultsMirror(results, shaped || null);
  }

  function captureHeatmapSessionStateFromActive(session = null, meta = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(!shaped){
      return null;
    }
    const isOutgoingProjectedOwner = meta?.allowProjectedOwnerCapture === true
      && shaped === projectedHeatmapSession
      && (!shaped.root || !state.root || shaped.root === state.root);
    if(shaped.tabId && !isHeatmapSessionActiveForModuleState(shaped) && !isOutgoingProjectedOwner){
      shaped.updatedAt = Date.now();
      debugLog('Debug: heatmap inactive-session capture skipped active mirror read', {
        tabId: shaped.tabId || null,
        activeTabId: getHeatmapActiveTabId() || null,
        reason: meta?.reason || 'heatmap-session-capture'
      });
      return shaped;
    }
    const existingRenderRuntime = createDefaultHeatmapRenderRuntime(shaped.cache?.renderRuntime || {}, { retainModel: true });
    shaped.state = buildHeatmapTabContextSnapshotFromState(shaped);
    shaped.results = createDefaultHeatmapResultsState({
      stats: shaped.state.lastStats,
      statsPanelModel: shaped.state.statsPanelModel
    });
    shaped.cache.renderRuntime = createDefaultHeatmapRenderRuntime({
      lastRenderModel: existingRenderRuntime.lastRenderModel || null,
      lastViewOptions: state.lastViewOptions || existingRenderRuntime.lastViewOptions || null,
      textAspectMetrics: state.textAspectMetrics || existingRenderRuntime.textAspectMetrics || null,
      labelProjection: state.svg?.__heatmapLabelProjection || existingRenderRuntime.labelProjection || null,
      lastResolvedValueScale: state.lastResolvedValueScale || existingRenderRuntime.lastResolvedValueScale || null,
      lastDataShape: state.lastDataShape || existingRenderRuntime.lastDataShape || { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: state.lastAutoDrawEvaluation || existingRenderRuntime.lastAutoDrawEvaluation || null,
      titleLayout: existingRenderRuntime.titleLayout || null,
      pendingTitleLayout: existingRenderRuntime.pendingTitleLayout || null,
      dataSignature: existingRenderRuntime.dataSignature || null,
      settingsSignature: existingRenderRuntime.settingsSignature || null
    }, { retainModel: true });
    shaped.timers.drawRuntime = createDefaultHeatmapDrawRuntime({
      ...(shaped.timers.drawRuntime || {}),
      token: state.drawToken,
      deferredOptions: shaped.timers.drawRuntime?.deferredOptions || null,
      deferredDrawReplayHandle
    });
    syncHeatmapSessionRefsFromActive(shaped);
    syncHeatmapSessionManagersFromActive(shaped);
    shaped.updatedAt = Date.now();
    debugLog('Debug: heatmap session captured from active state', {
      tabId: shaped.tabId || null,
      reason: meta?.reason || null,
      hasRenderModel: !!shaped.cache.renderRuntime.lastRenderModel,
      hasStats: !!shaped.results.stats
    });
    return shaped;
  }

  function applyHeatmapSessionStateToActive(session = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(!shaped){
      return false;
    }
    applyHeatmapTabContextSnapshot(shaped.state, {
      session: shaped,
      syncUi: options.syncUi !== false,
      skipExportRefresh: options.skipExportRefresh === true
    });
    syncHeatmapRenderRuntimeMirror(shaped.cache.renderRuntime, shaped);
    syncHeatmapResultsMirror(shaped.results, shaped);
    syncHeatmapDrawRuntimeMirror(shaped.timers.drawRuntime, shaped);
    syncHeatmapSessionRefsFromActive(shaped);
    syncHeatmapSessionManagersFromActive(shaped);
    shaped.updatedAt = Date.now();
    return true;
  }

  function setHeatmapSessionStateFromRuntimeRecord(record, meta = {}){
    if(!record || typeof record !== 'object'){
      return null;
    }
    const tabId = normalizeHeatmapSessionTabId(meta?.tab || meta?.tabId || record.tabId || null, meta);
    if(!tabId){
      return null;
    }
    const session = getHeatmapSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'heatmap-session-state-from-runtime' }, { create: true });
    if(!session){
      return null;
    }
    const preservedPayloadState = meta?.preservePayloadState === true
      ? cloneSimple(session.state)
      : null;
    const preservedPayloadResults = meta?.preservePayloadState === true
      ? cloneSimple(session.results)
      : null;
    const { __runtimeOwner, tabId: runtimeTabId, componentKey, ...restoredRecord } = cloneSimple(record) || record;
    session.state = {
      ...createDefaultHeatmapTabContext(),
      ...(preservedPayloadState || {}),
      ...restoredRecord
    };
    if(meta?.preservePayloadState === true && preservedPayloadState){
      // A recovery/open transaction may encounter a stale default runtime mirror
      // created before the archived payload was hydrated. Payload-backed Heatmap
      // settings remain authoritative for that transaction; runtime still fills
      // fields that the payload does not own.
      [
        'titleText',
        'rowAxisTitleText',
        'prismDerivedResult',
        'labelPositions',
        'colorScheme',
        'palette',
        'valueScale',
        'legendHeightMode',
        'dendrogramSettings',
        'clusterControlsTouched',
        'clusterDefaultsAutoApplied',
        'notes',
        'activeMaterializedViewId'
      ].forEach(key => {
        if(Object.prototype.hasOwnProperty.call(preservedPayloadState, key)){
          session.state[key] = cloneSimple(preservedPayloadState[key]) ?? preservedPayloadState[key];
        }
      });
    }
    session.state.prismDerivedResult = sourceOnlyPrismCorrelationIdentity(session.state.prismDerivedResult);
    session.state.controls = normalizeHeatmapControlState(
      (meta?.preservePayloadState === true ? preservedPayloadState?.controls : null)
      || restoredRecord.controls
      || restoredRecord.config
      || preservedPayloadState?.controls
      || preservedPayloadState?.config
      || {}
    );
    session.results = createDefaultHeatmapResultsState({
      stats: session.state.lastStats,
      statsPanelModel: session.state.statsPanelModel
    });
    if(preservedPayloadResults && typeof preservedPayloadResults === 'object'){
      session.results = createDefaultHeatmapResultsState({
        ...session.results,
        ...preservedPayloadResults
      });
    }
    if(record.renderState && typeof record.renderState === 'object'){
      session.cache.renderRuntime = createDefaultHeatmapRenderRuntime(record.renderState);
    }
    session.updatedAt = Date.now();
    return session;
  }

  function ensureHeatmapPerformanceState(){
    if(state.performance && typeof state.performance === 'object'){
      return state.performance;
    }
    state.performance = { loadData: null, draw: null, evaluation: null };
    return state.performance;
  }

  function recordHeatmapPerformance(section, data){
    if(!section){
      return;
    }
    const perfState = ensureHeatmapPerformanceState();
    const previous = perfState[section] || {};
    const payload = { timestamp: Date.now(), ...(data || {}) };
    if(section === 'draw' && payload.status === 'skipped' && payload.viewOnly === true){
      // View-only skips are stale projection attempts, not successful owner draws.
      // Do not advance the draw timestamp or tests/runtime can observe a previous
      // correlation model as if it were the settled Data values render.
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        debugLog('Debug: heatmap performance skipped stale view-only draw', { payload });
      }
      return;
    }
    if(section === 'draw'){
      payload.sequence = (Number(previous.sequence) || 0) + 1;
    }
    perfState[section] = payload;
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: heatmap performance mark', { section, payload });
    }
  }

  const heatmapOverlayController = Shared.loadingOverlay?.createPendingController?.({
    component: 'heatmap',
    message: 'Rendering heatmap...',
    isHeavy: Shared.loadingOverlay?.createTableHeavyPredicate?.({
      getHot: () => state.hot,
      startRow: 1,
      startCol: 1,
      rowThreshold: 500,
      cellThreshold: 5000
    }),
    getTabId: () => getHeatmapProjectionTabId() || null,
    getHost: () => (
      state.svgBox
      || getHeatmapNodeById('heatmapGraphPanel')?.querySelector?.('.svgbox')
      || getHeatmapNodeById('heatmapGraphPanel')
    )
  });

  function markHeatmapOverlayPending(reason){
    heatmapOverlayController?.markPending(reason);
    debugLog('Debug: heatmap overlay pending flagged',{ reason: reason || 'data-change' });
  }

  function queueHeatmapOverlay(reason, options = {}){
    return heatmapOverlayController?.queue(reason, options) || false;
  }

  function resolveHeatmapOverlay(reason){
    heatmapOverlayController?.resolve(reason);
  }

  function forceHeatmapOverlay(reason, options = {}){
    return heatmapOverlayController?.force(reason, options) || false;
  }

  function normalizeHeatmapMatrixExtent(value){
    const extent = Number(value);
    return Number.isFinite(extent * (4 / 3)) && extent >= 1 ? extent : null;
  }

  function heatmapMatrixRatio(appearance, rows, columns){
    if(appearance.proportions === 'matrix') return 1;
    if(appearance.proportions === 'cells') return columns / rows;
    return appearance.preservedRatio;
  }

  // Fit inside the space left by the existing label, legend and tree layout.
  // Automatic scenes may have different horizontal and vertical scales.
  function fitHeatmapMatrix(layout, ratio, scaleX, scaleY, rows, columns){
    const logicalRatio = ratio * scaleY / scaleX;
    const width = Math.min(layout.heatmapWidth, layout.heatmapHeight * logicalRatio);
    const height = Math.min(layout.heatmapHeight, layout.heatmapWidth / logicalRatio);
    const dx = (layout.heatmapWidth - width) / 2;
    const dy = (layout.heatmapHeight - height) / 2;
    return {
      ...layout,
      matrixLeft: layout.matrixLeft + dx, matrixTop: layout.matrixTop + dy,
      dataStartX: layout.dataStartX + dx, dataStartY: layout.dataStartY + dy,
      heatmapWidth: width, heatmapHeight: height,
      cellWidth: width / columns, cellHeight: height / rows
    };
  }

  function resolveHeatmapMatrixCellSize({ rowCount, columnCount, cellSize, matrixExtentPt }){
    const extent = normalizeHeatmapMatrixExtent(matrixExtentPt);
    return extent === null ? Math.max(1, Number(cellSize) || 1)
      : extent * (4 / 3) / Math.max(1, rowCount, columnCount);
  }

  const HEATMAP_MATRIX_APPEARANCE_DEFAULTS = Object.freeze({
    proportions: 'preserve', preservedRatio: null, rowLabels: 'right', columnLabels: 'top', columnRotation: 'vertical',
    cellGrid: true, missingMarker: 'none', matrixBorder: false,
    colorBarWidthPx: null, colorBarGapPx: null, colorBarTickPx: null, colorBarTickCount: null
  });

  function normalizeHeatmapOptionalDimension(value, minimum){
    if(value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= minimum ? number : null;
  }

  // Archives and native adapters encode fixed square cells by omitting the
  // shape, and a fixed square matrix with squareFrame. Keep that wire format.
  function normalizeHeatmapMatrixAppearance(value, extent = null){
    const defaultShape = normalizeHeatmapMatrixExtent(extent) === null
      ? 'preserve' : (value?.squareFrame === true ? 'matrix' : 'cells');
    const proportions = ['preserve', 'cells', 'matrix'].includes(value?.proportions)
      ? value.proportions : defaultShape;
    return {
      proportions,
      preservedRatio: Number.isFinite(value?.preservedRatio) && value.preservedRatio > 0 ? value.preservedRatio : null,
      rowLabels: ['left', 'hidden'].includes(value?.rowLabels) ? value.rowLabels : 'right',
      columnLabels: value?.columnLabels === 'bottom' ? 'bottom' : 'top',
      columnRotation: value?.columnRotation === 'horizontal' ? 'horizontal' : 'vertical',
      cellGrid: value?.cellGrid !== false,
      missingMarker: value?.missingMarker === 'cross' ? 'cross' : 'none',
      matrixBorder: value?.matrixBorder === true,
      colorBarWidthPx: normalizeHeatmapOptionalDimension(value?.colorBarWidthPx, 1),
      colorBarGapPx: normalizeHeatmapOptionalDimension(value?.colorBarGapPx, 0),
      colorBarTickPx: normalizeHeatmapOptionalDimension(value?.colorBarTickPx, 0),
      colorBarTickCount: Number.isInteger(Number(value?.colorBarTickCount))
        && Number(value.colorBarTickCount) >= 2 && Number(value.colorBarTickCount) <= 10
        ? Number(value.colorBarTickCount) : null
    };
  }

  function serializeHeatmapMatrixAppearance(value){
    const appearance = normalizeHeatmapMatrixAppearance(value);
    const overrides = Object.fromEntries(Object.entries(appearance)
      .filter(([key, setting]) => setting !== HEATMAP_MATRIX_APPEARANCE_DEFAULTS[key]));
    return Object.keys(overrides).length ? {matrixAppearance: overrides} : {};
  }

  function serializeHeatmapMatrixSettings({matrixExtentPt, matrixAppearance}){
    const config = serializeHeatmapMatrixAppearance(matrixAppearance);
    if(matrixExtentPt === null) return config;
    const {proportions = 'preserve', ...fields} = config.matrixAppearance || {};
    if(proportions === 'preserve') fields.proportions = proportions;
    if(proportions === 'matrix') fields.squareFrame = true;
    return Object.keys(fields).length ? {matrixExtentPt, matrixAppearance: fields} : {matrixExtentPt};
  }

  function projectHeatmapProportions(view){
    if(!refs.proportions) return;
    refs.proportions.closest('label').hidden = view !== 'values';
    refs.proportions.disabled = view !== 'values';
  }

  function projectHeatmapMatrixAppearanceControls(appearance){
    for(const [key,value] of Object.entries(appearance)){
      const input = refs[key];
      if(!input) continue;
      if(typeof value === 'boolean') input.checked = value;
      else if(input.type === 'number') chartStyle.dimensionField.project(input,{authored:value});
      else input.value = value ?? '';
    }
  }

  function projectHeatmapRowAxisTitleControl(owner){
    const root = resolveHeatmapRoot(owner?.tabId || null);
    const input = root?.querySelector?.('#heatmapRowAxisTitle') || null;
    if(input){
      input.value = owner?.state?.rowAxisTitleText == null ? '' : String(owner.state.rowAxisTitleText);
    }
  }

  heatmap.projectPublishedDimensions = function(root){
    const svg = root?.querySelector('#heatmapSvg');
    const matrix = svg?.querySelector('[data-export-layer="heatmap-cells"]');
    const legend = svg?.querySelector('[data-heatmap-legend-display-width]');
    const projection = matrix ? Shared.exportProjection.resolve(svg) : null;
    const value = raw => chartStyle.dimensionField.optionalValue(raw);
    const width = value(svg?.dataset.heatmapMatrixWidth);
    const height = value(svg?.dataset.heatmapMatrixHeight);
    const scale = projection?.logicalToPhysical;
    const extent = scale && width!==null && height!==null
      ? Shared.exportProjection.cssPxToPoints(Math.max(width*scale.x,height*scale.y)) : null;
    for(const [id,effective] of [
      ['heatmapMatrixExtent',extent],
      ['heatmapColorBarWidth',value(legend?.dataset.heatmapLegendDisplayWidth)],
      ['heatmapColorBarGap',legend ? value(svg.dataset.heatmapLegendGapPx) : null],
      ['heatmapColorBarTickLength',value(legend?.dataset.heatmapLegendDisplayTickLength)]
    ]){
      const input = root?.querySelector('#'+id);
      if(input) chartStyle.dimensionField.refreshEffective(input,effective,effective===null?'Automatic (not rendered)':'Automatic');
    }
  };

  function commitHeatmapMatrixAppearance(key, value){
    if(state.suspendControlSchedule) return false;
    const owner = getHeatmapProjectionSession({reason: 'heatmap-matrix-appearance'});
    const tab = global.Main?.session?.workspaceState?.tabs.find(item => item.id === owner?.tabId);
    if(!owner || !tab) return false;
    const read = () => {
      const {matrixExtentPt, matrixAppearance} = owner.state.controls;
      return {matrixExtentPt, matrixAppearance};
    };
    const next = read();
    const appearance = {...next.matrixAppearance};
    if(key === 'matrixExtentPt') next.matrixExtentPt = value;
    else appearance[key] = value;

    // Sample the active matrix once, at the user's transition to a physical
    // size. Redraw, zoom, history and reopen use the saved ratio directly.
    if(next.matrixExtentPt === null){
      appearance.preservedRatio = null;
    }else if((key === 'matrixExtentPt' || key === 'proportions')
      && appearance.proportions === 'preserve' && !appearance.preservedRatio
      && owner.state.controls.view === 'values'){
      const matrix = measureHeatmapLockedGeometry({container: resolveHeatmapRoot(owner.tabId)});
      if(!matrix) return false;
      appearance.preservedRatio = matrix.width / matrix.height;
    }
    next.matrixAppearance = normalizeHeatmapMatrixAppearance(appearance);
    const reason = 'heatmap-matrix-appearance';
    const accepted = Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, reason, scope: 'heatmapGraphPanel', label: `heatmap:${key}`,
      isLive: () => heatmapSessionsByTabId.get(owner.tabId) === owner,
      read, next,
      selectConfig: ({matrixExtentPt, matrixAppearance}) => ({
        ...(matrixExtentPt != null ? {matrixExtentPt} : {}),
        ...(matrixAppearance ? {matrixAppearance} : {})
      }),
      configChange: serializeHeatmapMatrixSettings(next),
      captureInitialPayload: () => getPayload({tabId: owner.tabId, tab}),
      project(snapshot){
        Object.assign(owner.state.controls, snapshot);
        owner.updatedAt = Date.now();
        if(isHeatmapSessionActiveForModuleState(owner)){
          chartStyle.dimensionField.project(refs.matrixExtent, {authored:snapshot.matrixExtentPt});
          projectHeatmapMatrixAppearanceControls(snapshot.matrixAppearance);
        }
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('heatmap', {tabId: owner.tabId, reason});
        scheduleHeatmapDrawForSession(owner, {reason, userInitiated: true, renderImpact: 'layout'});
      }
    });
    projectHeatmapMatrixAppearanceControls(read().matrixAppearance);
    return accepted;
  }

  function commitHeatmapRowAxisTitle(value){
    if(state.suspendControlSchedule) return false;
    const owner = getHeatmapProjectionSession({reason: 'heatmap-row-axis-title'});
    const tab = global.Main?.session?.workspaceState?.tabs.find(item => item.id === owner?.tabId);
    if(!owner || !tab) return false;
    const read = () => ({ yLabel: String(owner.state.rowAxisTitleText ?? '') });
    const next = { yLabel: String(value ?? '') };
    const reason = 'heatmap-row-axis-title';
    const accepted = Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, reason, scope: 'heatmapGraphPanel', label: 'heatmap:row-axis-title',
      isLive: () => heatmapSessionsByTabId.get(owner.tabId) === owner,
      read, next,
      selectConfig: config => Object.hasOwn(config, 'yLabel') ? { yLabel: config.yLabel } : {},
      configChange: next,
      captureInitialPayload: () => getPayload({tabId: owner.tabId, tab}),
      project(snapshot){
        owner.state.rowAxisTitleText = String(snapshot.yLabel ?? '');
        owner.updatedAt = Date.now();
        if(isHeatmapSessionActiveForModuleState(owner)){
          state.rowAxisTitleText = owner.state.rowAxisTitleText;
          projectHeatmapRowAxisTitleControl(owner);
        }
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('heatmap', {tabId: owner.tabId, reason});
        scheduleHeatmapDrawForSession(owner, {reason, userInitiated: true, renderImpact: 'layout'});
      }
    });
    projectHeatmapRowAxisTitleControl(owner);
    return accepted;
  }

  function normalizeHeatmapControlState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    const filters = src.filters && typeof src.filters === 'object' ? src.filters : {};
    const adjust = src.adjust && typeof src.adjust === 'object' ? src.adjust : {};
    const clustering = src.clustering && typeof src.clustering === 'object' ? src.clustering : {};
    const rowsCluster = clustering.rows && typeof clustering.rows === 'object' ? clustering.rows : {};
    const columnsCluster = clustering.columns && typeof clustering.columns === 'object' ? clustering.columns : {};
    const { view, method, useAbsolute } = heatmapScaleModel.normalizeCorrelationSettings(src);
    const isCorrelation = view.startsWith('corr');
    const decimals = clampDecimals(src.decimals);
    const cellSize = Math.max(12, Number(src.cellSize) || 60);
    const fontSize = Math.max(6, Number(src.fontSize) || DEFAULT_HEATMAP_FONT_SIZE_PT);
    const centerRowsMode = adjust.centerRowsMode ?? adjust.centerRows ?? src.centerRowsMode ?? null;
    const centerColumnsMode = adjust.centerColumnsMode ?? adjust.centerColumns ?? src.centerColumnsMode ?? null;
    const normalizeNumber = (value, fallback) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : fallback;
    };
    return {
      view,
      method,
      useAbsolute,
      maskLower: isCorrelation ? !!src.maskLower : false,
      showValues: src.showValues !== false,
      showValuesUserOverride: src.showValuesUserOverride === true,
      showSignificance: isCorrelation ? !!src.showSignificance : false,
      computeInference: isCorrelation ? !!src.computeInference : false,
      correlationConfidenceLevel: [90, 95, 99].includes(Number(src.correlationConfidenceLevel))
        ? Number(src.correlationConfidenceLevel) : 95,
      excludeIncompleteRows: isCorrelation ? !!src.excludeIncompleteRows : false,
      significanceDisplay: ['pvalue', 'stars'].includes(src.significanceDisplay) ? src.significanceDisplay : 'star',
      significanceCorrection: ['bh','by','holm','none'].includes(String(src.significanceCorrection || '').toLowerCase())
        ? String(src.significanceCorrection).toLowerCase()
        : 'bh',
      decimals,
      cellSize,
      matrixExtentPt: normalizeHeatmapMatrixExtent(src.matrixExtentPt),
      matrixAppearance: normalizeHeatmapMatrixAppearance(src.matrixAppearance, src.matrixExtentPt),
      fontSize,
      filters: {
        presentEnabled: !!filters.presentEnabled,
        presentThreshold: normalizeNumber(filters.presentThreshold, 80),
        sdEnabled: !!filters.sdEnabled,
        sdThreshold: normalizeNumber(filters.sdThreshold, 2),
        absEnabled: !!filters.absEnabled,
        absCount: Math.max(1, Math.floor(normalizeNumber(filters.absCount, 1))),
        absValue: normalizeNumber(filters.absValue, 2),
        rangeEnabled: !!filters.rangeEnabled,
        rangeThreshold: normalizeNumber(filters.rangeThreshold, 2)
      },
      adjust: {
        logTransform: !!adjust.logTransform,
        logPlusOne: !!(adjust.logPlusOne ?? src.logPlusOne),
        centerRowsMode: centerRowsMode ? normalizeHeatmapMetric(centerRowsMode, 'mean') : null,
        normalizeRows: !!adjust.normalizeRows,
        centerColumnsMode: centerColumnsMode ? normalizeHeatmapMetric(centerColumnsMode, 'mean') : null,
        normalizeColumns: !!adjust.normalizeColumns
      },
      clustering: {
        rows: {
          enabled: rowsCluster.enabled !== false,
          metric: normalizeHeatmapMetric(rowsCluster.metric, 'pearson'),
          showDendrogram: rowsCluster.showDendrogram !== false
        },
        columns: {
          enabled: columnsCluster.enabled !== false,
          metric: normalizeHeatmapMetric(columnsCluster.metric, 'pearson'),
          showDendrogram: columnsCluster.showDendrogram !== false
        },
        linkage: normalizeHeatmapMetric(clustering.linkage, 'average')
      }
    };
  }

  function captureHeatmapControlStateFromDom(){
    const activeControls = normalizeHeatmapControlState(
      getActiveHeatmapSessionForState()?.state?.controls || {}
    );
    return normalizeHeatmapControlState({
      view: refs.view?.value || activeControls.view,
      method: refs.method?.value || activeControls.method,
      useAbsolute: refs.absValues ? !!refs.absValues.checked : activeControls.useAbsolute,
      maskLower: refs.maskLower ? !!refs.maskLower.checked : activeControls.maskLower,
      showValues: refs.showValues ? !!refs.showValues.checked : activeControls.showValues,
      showValuesUserOverride: activeControls?.showValuesUserOverride === true,
      showSignificance: refs.showSignificance ? !!refs.showSignificance.checked : activeControls.showSignificance,
      computeInference: activeControls.computeInference,
      correlationConfidenceLevel: refs.correlationConfidenceLevel?.value ?? activeControls.correlationConfidenceLevel,
      excludeIncompleteRows: activeControls.excludeIncompleteRows,
      significanceDisplay: refs.significanceDisplay?.value || activeControls.significanceDisplay,
      significanceCorrection: refs.significanceCorrection?.value || activeControls?.significanceCorrection || 'bh',
      decimals: refs.decimals?.value ?? activeControls.decimals,
      cellSize: refs.cellSize?.value ?? activeControls.cellSize,
      matrixExtentPt: activeControls.matrixExtentPt,
      matrixAppearance: activeControls.matrixAppearance,
      fontSize: refs.fontSize?.value ?? activeControls.fontSize,
      filters: {
        presentEnabled: refs.filterPresentEnable ? !!refs.filterPresentEnable.checked : activeControls.filters.presentEnabled,
        presentThreshold: refs.filterPresentValue?.value ?? activeControls.filters.presentThreshold,
        sdEnabled: refs.filterSdEnable ? !!refs.filterSdEnable.checked : activeControls.filters.sdEnabled,
        sdThreshold: refs.filterSdValue?.value ?? activeControls.filters.sdThreshold,
        absEnabled: refs.filterAbsEnable ? !!refs.filterAbsEnable.checked : activeControls.filters.absEnabled,
        absCount: refs.filterAbsCount?.value ?? activeControls.filters.absCount,
        absValue: refs.filterAbsValue?.value ?? activeControls.filters.absValue,
        rangeEnabled: refs.filterRangeEnable ? !!refs.filterRangeEnable.checked : activeControls.filters.rangeEnabled,
        rangeThreshold: refs.filterRangeValue?.value ?? activeControls.filters.rangeThreshold
      },
      adjust: {
        logTransform: refs.logTransform ? !!refs.logTransform.checked : activeControls.adjust.logTransform,
        logPlusOne: activeControls.adjust.logPlusOne,
        centerRowsMode: refs.centerGenes
          ? (refs.centerGenes.checked ? (getCheckedRadioValue('heatmapCenterGenesMode') || 'mean') : null)
          : activeControls.adjust.centerRowsMode,
        normalizeRows: refs.normalizeGenes ? !!refs.normalizeGenes.checked : activeControls.adjust.normalizeRows,
        centerColumnsMode: refs.centerArrays
          ? (refs.centerArrays.checked ? (getCheckedRadioValue('heatmapCenterArraysMode') || 'mean') : null)
          : activeControls.adjust.centerColumnsMode,
        normalizeColumns: refs.normalizeArrays ? !!refs.normalizeArrays.checked : activeControls.adjust.normalizeColumns
      },
      clustering: {
        rows: {
          enabled: refs.clusterGenes ? !!refs.clusterGenes.checked : activeControls.clustering.rows.enabled,
          metric: refs.genesMetric?.value || activeControls.clustering.rows.metric,
          showDendrogram: refs.showRowDendrogram ? !!refs.showRowDendrogram.checked : activeControls.clustering.rows.showDendrogram
        },
        columns: {
          enabled: refs.clusterArrays ? !!refs.clusterArrays.checked : activeControls.clustering.columns.enabled,
          metric: refs.arraysMetric?.value || activeControls.clustering.columns.metric,
          showDendrogram: refs.showColumnDendrogram ? !!refs.showColumnDendrogram.checked : activeControls.clustering.columns.showDendrogram
        },
        linkage: refs.linkage?.value || activeControls.clustering.linkage
      }
    });
  }

  function syncHeatmapControlStateToSession(session = null, controls = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const normalized = normalizeHeatmapControlState(controls || captureHeatmapControlStateFromDom());
    if(shaped){
      shaped.state.controls = normalized;
      shaped.state.logPlusOne = !!normalized.adjust.logPlusOne;
      shaped.updatedAt = Date.now();
    }
    if(options.updateMirror !== false){
      state.logPlusOne = !!normalized.adjust.logPlusOne;
    }
    return normalized;
  }

  function getHeatmapControlState(session = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(options.syncFromDom === true || !shaped?.state?.controls){
      return syncHeatmapControlStateToSession(shaped, captureHeatmapControlStateFromDom(), options);
    }
    return normalizeHeatmapControlState(shaped.state.controls);
  }

  function normalizeHeatmapNotesState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      text: src.text == null ? '' : String(src.text),
      open: !!src.open
    };
  }

  function syncHeatmapNotesStateToSession(session = null, notes = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const normalized = normalizeHeatmapNotesState(notes || notesState);
    if(shaped){
      shaped.state.notes = { ...normalized };
      shaped.updatedAt = Date.now();
    }
    const shouldMirror = options.updateMirror !== false
      && (!shaped || isHeatmapSessionActiveForModuleState(shaped));
    if(shouldMirror){
      notesState.text = normalized.text;
      notesState.open = normalized.open;
    }
    return normalized;
  }

  function getHeatmapNotesState(session = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    let source = shaped?.state?.notes || notesState;
    if(options.syncFromControl === true){
      const noteControl = options.control || notesState.control || shaped?.refs?.notesControl || null;
      if(noteControl && typeof noteControl.getValue === 'function'){
        source = {
          text: noteControl.getValue(),
          open: typeof noteControl.isOpen === 'function' ? noteControl.isOpen() : source.open
        };
      }
    }
    return syncHeatmapNotesStateToSession(shaped, source, options);
  }

  function applyHeatmapNotesStateToControl(session = null, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const normalized = getHeatmapNotesState(shaped, { updateMirror: true });
    const noteControl = options.control || notesState.control || shaped?.refs?.notesControl || null;
    if(noteControl){
      if(typeof noteControl.setValue === 'function'){
        noteControl.setValue(normalized.text);
      }
      if(typeof noteControl.setOpen === 'function'){
        noteControl.setOpen(!!normalized.open);
      }
    }
    return normalized;
  }

  function getHeatmapDendrogramSettings(session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const next = normalizeHeatmapDendrogramSettings(
      shaped?.state?.dendrogramSettings || state.dendrogramSettings
    );
    if(!shaped || isHeatmapSessionActiveForModuleState(shaped)){
      state.dendrogramSettings = { ...next };
    }
    if(shaped){
      shaped.state.dendrogramSettings = { ...next };
      shaped.updatedAt = Date.now();
    }
    return { ...next };
  }

  function updateHeatmapDendrogramSettings(patch = {}, session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const next = normalizeHeatmapDendrogramSettings(patch);
    if(!shaped || isHeatmapSessionActiveForModuleState(shaped)){
      state.dendrogramSettings = { ...next };
    }
    if(shaped){
      shaped.state.dendrogramSettings = { ...next };
      shaped.updatedAt = Date.now();
    }
    return { ...next };
  }

  function getHeatmapClusterState(session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const source = shaped?.state || state;
    const next = {
      clusterControlsTouched: !!source.clusterControlsTouched,
      clusterDefaultsAutoApplied: !!source.clusterDefaultsAutoApplied,
      suspendAutoClusterDefaults: !!source.suspendAutoClusterDefaults
    };
    if(!shaped || isHeatmapSessionActiveForModuleState(shaped)){
      Object.assign(state, next);
    }
    if(shaped){
      Object.assign(shaped.state, next);
      shaped.updatedAt = Date.now();
    }
    return next;
  }

  function updateHeatmapClusterState(patch = {}, session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const next = { ...getHeatmapClusterState(shaped), ...(patch || {}) };
    next.clusterControlsTouched = !!next.clusterControlsTouched;
    next.clusterDefaultsAutoApplied = !!next.clusterDefaultsAutoApplied;
    next.suspendAutoClusterDefaults = !!next.suspendAutoClusterDefaults;
    if(!shaped || isHeatmapSessionActiveForModuleState(shaped)){
      Object.assign(state, next);
    }
    if(shaped){
      Object.assign(shaped.state, next);
      shaped.updatedAt = Date.now();
    }
    return next;
  }

  function setHeatmapActiveMaterializedViewId(viewId = null, session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const normalized = viewId == null || viewId === '' ? null : String(viewId);
    if(!shaped || isHeatmapSessionActiveForModuleState(shaped)){
      state.activeMaterializedViewId = normalized;
    }
    if(shaped){
      shaped.state.activeMaterializedViewId = normalized;
      shaped.updatedAt = Date.now();
    }
    return normalized;
  }

  function projectHeatmapClusteringControls(controls){
    const axes = [
      { settings: controls.clustering.rows, toggle: refs.clusterGenes, metric: refs.genesMetric,
        dendrogram: refs.showRowDendrogram, hidden: controls.view === 'corr-columns' },
      { settings: controls.clustering.columns, toggle: refs.clusterArrays, metric: refs.arraysMetric,
        dendrogram: refs.showColumnDendrogram, hidden: controls.view === 'corr-rows' }
    ];
    for(const { settings, toggle, metric, dendrogram, hidden } of axes){
      const group = toggle?.closest?.('.heatmap-subgroup');
      const label = dendrogram?.closest?.('label');
      if(group) group.hidden = hidden;
      if(label) label.hidden = hidden;
      if(toggle) toggle.disabled = hidden;
      if(metric) metric.disabled = hidden || !settings.enabled;
      if(dendrogram) dendrogram.disabled = hidden || !settings.enabled;
    }
  }

  function applyHeatmapControlStateToDom(controls, options = {}){
    const normalized = normalizeHeatmapControlState(controls);
    const owner = ensureHeatmapSessionOwnershipShape(options.session || getActiveHeatmapSessionForState());
    if(owner && !isHeatmapSessionActiveForModuleState(owner)){
      syncHeatmapControlStateToSession(owner, normalized, { updateMirror: false });
      return normalized;
    }
    if(refs.view){ refs.view.value = normalized.view; }
    if(refs.method){ refs.method.value = normalized.method; }
    if(refs.absValues){ refs.absValues.checked = !!normalized.useAbsolute; }
    if(refs.maskLower){ refs.maskLower.checked = !!normalized.maskLower; }
    if(refs.showValues){ refs.showValues.checked = !!normalized.showValues; }
    if(refs.showSignificance){ refs.showSignificance.checked = !!normalized.showSignificance; }
    if(refs.correlationConfidenceLevel){ refs.correlationConfidenceLevel.value = String(normalized.correlationConfidenceLevel); }
    if(refs.significanceCorrection){ refs.significanceCorrection.value = normalized.significanceCorrection || 'bh'; }
    if(refs.significanceDisplay){ refs.significanceDisplay.value = normalized.significanceDisplay; }
    if(refs.decimals){ refs.decimals.value = String(normalized.decimals); }
    if(refs.cellSize){
      refs.cellSize.value = String(normalized.cellSize);
      if(refs.cellSizeVal){ refs.cellSizeVal.textContent = refs.cellSize.value; }
    }
    projectHeatmapProportions(normalized.view);
    if(refs.matrixExtent){ chartStyle.dimensionField.project(refs.matrixExtent,{authored:normalized.matrixExtentPt}); }
    projectHeatmapMatrixAppearanceControls(normalized.matrixAppearance);
    if(refs.fontSize){
      refs.fontSize.value = String(normalized.fontSize);
      if(refs.fontSize.dataset){ refs.fontSize.dataset.fontBasePt = String(normalized.fontSize); }
      chartStyle.renderFontSizeLabel?.({ element: refs.fontSizeVal, pt: normalized.fontSize, input: refs.fontSize, manual: true });
    }
    if(refs.filterPresentEnable){ refs.filterPresentEnable.checked = !!normalized.filters.presentEnabled; }
    if(refs.filterPresentValue){ refs.filterPresentValue.value = String(normalized.filters.presentThreshold); }
    if(refs.filterSdEnable){ refs.filterSdEnable.checked = !!normalized.filters.sdEnabled; }
    if(refs.filterSdValue){ refs.filterSdValue.value = String(normalized.filters.sdThreshold); }
    if(refs.filterAbsEnable){ refs.filterAbsEnable.checked = !!normalized.filters.absEnabled; }
    if(refs.filterAbsCount){ refs.filterAbsCount.value = String(normalized.filters.absCount); }
    if(refs.filterAbsValue){ refs.filterAbsValue.value = String(normalized.filters.absValue); }
    if(refs.filterRangeEnable){ refs.filterRangeEnable.checked = !!normalized.filters.rangeEnabled; }
    if(refs.filterRangeValue){ refs.filterRangeValue.value = String(normalized.filters.rangeThreshold); }
    if(refs.logTransform){ refs.logTransform.checked = !!normalized.adjust.logTransform; }
    state.logPlusOne = !!normalized.adjust.logPlusOne;
    if(refs.centerGenes){ refs.centerGenes.checked = !!normalized.adjust.centerRowsMode; }
    const rowMode = normalized.adjust.centerRowsMode || 'mean';
    const rowRadio = queryHeatmapRoot(`input[name="heatmapCenterGenesMode"][value="${rowMode}"]`);
    if(rowRadio){ rowRadio.checked = true; }
    if(refs.normalizeGenes){ refs.normalizeGenes.checked = !!normalized.adjust.normalizeRows; }
    if(refs.centerArrays){ refs.centerArrays.checked = !!normalized.adjust.centerColumnsMode; }
    const columnMode = normalized.adjust.centerColumnsMode || 'mean';
    const columnRadio = queryHeatmapRoot(`input[name="heatmapCenterArraysMode"][value="${columnMode}"]`);
    if(columnRadio){ columnRadio.checked = true; }
    if(refs.normalizeArrays){ refs.normalizeArrays.checked = !!normalized.adjust.normalizeColumns; }
    if(refs.clusterGenes){ refs.clusterGenes.checked = !!normalized.clustering.rows.enabled; }
    if(refs.genesMetric){ refs.genesMetric.value = normalized.clustering.rows.metric; }
    if(refs.showRowDendrogram){ refs.showRowDendrogram.checked = !!normalized.clustering.rows.showDendrogram; }
    if(refs.clusterArrays){ refs.clusterArrays.checked = !!normalized.clustering.columns.enabled; }
    if(refs.arraysMetric){ refs.arraysMetric.value = normalized.clustering.columns.metric; }
    if(refs.showColumnDendrogram){ refs.showColumnDendrogram.checked = !!normalized.clustering.columns.showDendrogram; }
    if(refs.linkage){ refs.linkage.value = normalized.clustering.linkage; }
    projectHeatmapClusteringControls(normalized);
    syncHeatmapControlStateToSession(owner || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), normalized);
    if(options.dispatch === true){
      [
        refs.view, refs.method, refs.significanceDisplay,
        refs.filterPresentEnable, refs.filterSdEnable, refs.filterAbsEnable, refs.filterRangeEnable,
        refs.centerGenes, refs.centerArrays, refs.normalizeGenes, refs.normalizeArrays,
        refs.clusterGenes, refs.clusterArrays, refs.linkage
      ].forEach(el => el?.dispatchEvent?.(new Event('change')));
      [refs.cellSize, refs.fontSize].forEach(el => el?.dispatchEvent?.(new Event('input')));
    }
    return normalized;
  }

  function shouldShowHeatmapValues(matrix){
    return !matrix.some(row => Array.isArray(row) && row.some((value, column) =>
      column > 10 && value != null && String(value).trim() !== ''));
  }

  function getHeatmapPalette(session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    return normalizeHeatmapPalette((shaped?.state || state).palette);
  }

  function getHeatmapValueScale(session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const source = shaped?.state || state;
    return source.palette?.version === 1 ? source.palette.scale : normalizeHeatmapValueScale(source.valueScale);
  }

  function getHeatmapLegendHeightMode(session = null){
    const shaped = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const mode = normalizeHeatmapLegendHeightMode(shaped?.state?.legendHeightMode || state.legendHeightMode);
    if(!shaped || isHeatmapSessionActiveForModuleState(shaped)){
      state.legendHeightMode = mode;
    }
    if(shaped){
      shaped.state.legendHeightMode = mode;
      shaped.updatedAt = Date.now();
    }
    return mode;
  }

  function syncHeatmapPaletteInputs(doc, session = null){
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const palette = getHeatmapPalette(owner);
    if(owner && !isHeatmapSessionActiveForModuleState(owner)) return palette;
    const root = doc || owner?.root || global.document;
    if(!root?.querySelectorAll) return palette;
    Shared.colorSchemes?.syncQuantitativeFields?.('heatmap', root);
    root.querySelectorAll('select[data-heatmap-legend-height-mode]').forEach(select => {
      select.value = getHeatmapLegendHeightMode(owner);
    });
    return palette;
  }

  heatmap.getQuantitativeStyle = function getQuantitativeStyle(tabId){
    const owner = heatmapSessionsByTabId.get(tabId);
    if(!owner) return null;
    const colors = getHeatmapPalette(owner);
    const correlation = !isHeatmapValueView(owner.state.controls?.view);
    const resolved = owner.cache?.renderRuntime?.lastResolvedValueScale;
    return heatmapScaleModel.readQuantitativeStyle(colors,getHeatmapValueScale(owner),correlation,
      {min:resolved?.autoMin,max:resolved?.autoMax});
  };

  heatmap.changeQuantitativeStyle = function changeQuantitativeStyle(tabId, patch){
    const owner = heatmapSessionsByTabId.get(tabId);
    if(!owner || !isHeatmapSessionActiveForModuleState(owner) || state.suspendControlSchedule) return false;
    const current = heatmap.getQuantitativeStyle(tabId);
    // Correlation owns a fixed scientific domain but shares the ordinary
    // palette and interpolation policy with the value view.
    if(current.correlation && patch.scale && Object.keys(patch.scale).some(key => key !== 'interpolation')) return false;
    const capture = () => ({
      colors: getHeatmapPalette(owner),
      valueScale: owner.state.palette?.version === 1 ? null : getHeatmapValueScale(owner)
    });
    const before = capture();
    const after = heatmapScaleModel.editQuantitativeStyle(before.colors,before.valueScale,
      current.correlation,current.stats,patch);
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === tabId);
    const reason = 'heatmap-palette-change';
    const selectConfig = config => ({
      ...(Object.hasOwn(config, 'colors') ? { colors: config.colors } : {}),
      ...(Object.hasOwn(config, 'valueScale') ? { valueScale: config.valueScale } : {})
    });
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, reason, scope: 'heatmapGraphPanel', label: 'heatmap:palette',
      isLive: () => heatmapSessionsByTabId.get(tabId) === owner,
      read: capture, next: after, selectConfig, configChange: after,
      captureInitialPayload: () => getPayload({ tabId, tab }),
      project(snapshot){
        const palette = normalizeHeatmapPalette(snapshot.colors);
        const valueScale = palette.version === 1 ? null : normalizeHeatmapValueScale(snapshot.valueScale);
        Object.assign(owner.state, { palette, valueScale });
        owner.updatedAt = Date.now();
        if(isHeatmapSessionActiveForModuleState(owner)) Object.assign(state, { palette, valueScale });
      },
      afterCommit(){
        if(isHeatmapSessionActiveForModuleState(owner)) Shared.colorSchemes.refreshActiveTabVisuals(reason);
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('heatmap', { tabId, reason });
        scheduleHeatmapDrawForSession(owner, { reason, userInitiated: true, renderImpact: 'layout' });
      }
    });
  };

  function commitHeatmapLegendHeightMode(owner, mode){
    const tab = global.Main?.session?.workspaceState?.tabs.find(item => item.id === owner?.tabId);
    if(!owner || !tab || state.suspendControlSchedule) return false;
    const reason = 'legend-height-mode';
    const read = () => ({ legendHeightMode: getHeatmapLegendHeightMode(owner) });
    const next = { legendHeightMode: normalizeHeatmapLegendHeightMode(mode) };
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab, reason, scope: 'heatmapGraphPanel', label: 'heatmap:legend-height-mode',
      isLive: () => heatmapSessionsByTabId.get(owner.tabId) === owner,
      read, next,
      selectConfig: config => Object.hasOwn(config, 'legendHeightMode') ? { legendHeightMode: config.legendHeightMode } : {},
      configChange: next,
      captureInitialPayload: () => getPayload({tabId: owner.tabId, tab}),
      project(snapshot){
        owner.state.legendHeightMode = normalizeHeatmapLegendHeightMode(snapshot.legendHeightMode);
        owner.updatedAt = Date.now();
        if(isHeatmapSessionActiveForModuleState(owner)){
          state.legendHeightMode = owner.state.legendHeightMode;
          syncHeatmapPaletteInputs(owner.root);
        }
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('heatmap', {tabId: owner.tabId, reason});
        scheduleHeatmapDrawForSession(owner, {reason, userInitiated: true, renderImpact: 'layout'});
      }
    });
  }

  function resolveHeatmapToolbarHost(doc){
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(toolbarApi && typeof toolbarApi.resolveHost === 'function'){
      return toolbarApi.resolveHost('heatmap');
    }
    const root = doc || global.document;
    if(!root){
      return null;
    }
    return root.querySelector('.font-toolbar-host[data-font-toolbar-scope="heatmap"]') || null;
  }

  function ensureHeatmapToolbarHost(doc){
    return resolveHeatmapToolbarHost(doc);
  }

  function resetHeatmapPaletteHostLayout(host){
    if(!host){
      return;
    }
    host.classList.remove('font-toolbar-host--heatmap-dual');
    host.style.removeProperty('display');
    host.style.removeProperty('grid-auto-flow');
    host.style.removeProperty('grid-auto-columns');
    host.style.removeProperty('column-gap');
    host.style.removeProperty('align-items');
    host.style.removeProperty('justify-content');
  }

  function clearHeatmapPalettePanel(host){
    if(!host || typeof host.querySelectorAll !== 'function'){
      return;
    }
    Shared.getWorkspaceToolbarApi().removePanels(host, '[data-heatmap-format-panel]');
  }

  function setHeatmapToolbarHostVisible(host){
    if(!host){
      return;
    }
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(toolbarApi && typeof toolbarApi.showHost === 'function'){
      toolbarApi.showHost(host);
      return;
    }
    host.style.display = 'flex';
    host.classList.add('font-toolbar-host--visible');
  }

  function detachHeatmapPaletteDocClick(host){
    if(!host || !host.__heatmapPaletteDocClickHandler || !global.document){
      return;
    }
    global.document.removeEventListener('click', host.__heatmapPaletteDocClickHandler, true);
    host.__heatmapPaletteDocClickHandler = null;
  }

  function attachHeatmapPaletteDocClick(host){
    if(!host || !global.document){
      return;
    }
    detachHeatmapPaletteDocClick(host);
    const onDocClick = event => {
      const target = event?.target || null;
      if(!target){
        return;
      }
      if(host.contains(target)){
        return;
      }
      if(typeof Shared.isColorPickerOpenFor === 'function' && Shared.isColorPickerOpenFor(host)){
        return;
      }
      if(target.closest && target.closest('.shared-color-picker')){
        return;
      }
      detachHeatmapPaletteDocClick(host);
      clearHeatmapPalettePanel(host);
      resetHeatmapPaletteHostLayout(host);
      const toolbarApi = Shared.getWorkspaceToolbarApi();
      if(toolbarApi && typeof toolbarApi.hideHost === 'function'){
        toolbarApi.hideHost(host);
      }else{
        host.classList.remove('font-toolbar-host--visible');
        host.style.display = 'none';
      }
    };
    global.document.addEventListener('click', onDocClick, true);
    host.__heatmapPaletteDocClickHandler = onDocClick;
  }

  function showHeatmapPaletteFormatControls(options = {}){
    const doc = options.document || global.document;
    const toolbarApi = Shared.getWorkspaceToolbarApi();
    if(!doc){
      return null;
    }
    const appendToHost = options.appendToHost === true;
    if(!appendToHost && options.skipHideAll !== true && typeof Shared.hideAllFormatControls === 'function'){
      try{
        Shared.hideAllFormatControls({ force: true });
      }catch(err){
        debugLog('Debug: heatmap palette hideAllFormatControls failed', { error: err?.message || String(err) });
      }
    }
    const host = options.host || ensureHeatmapToolbarHost(doc);
    if(!host){
      return null;
    }
    detachHeatmapPaletteDocClick(host);
    clearHeatmapPalettePanel(host);
    if(!appendToHost){
      resetHeatmapPaletteHostLayout(host);
    }

    const panelParts = toolbarApi.createSubPanel({
      title: 'Heatmap colors',
      panelClass: 'heatmap-palette-controls-panel',
      rowClass: 'workspace-toolbar__form workspace-toolbar__form--single heatmap-palette-controls additional-line-controls-panel__row',
      dataset: { heatmapPaletteControls: '1', heatmapFormatPanel: 'colors' }
    });
    const panel = panelParts.panel;
    const form = panelParts.row;

    Shared.colorSchemes.createQuantitativeFields('heatmap', form);
    const createOptionsPanel = (title, key) => toolbarApi.createSubPanel({
      title,
      role: 'group',
      ariaLabel: title,
      rowClass: 'workspace-toolbar__form workspace-toolbar__form--single additional-line-controls-panel__row',
      dataset: { heatmapFormatPanel: key }
    });
    const optionsPanel = options.target === 'color-bar' ? createOptionsPanel('Color bar', 'color-bar')
      : options.target === 'matrix' ? createOptionsPanel('Matrix', 'matrix') : null;
    const borrowedFields = optionsPanel ? [{
      row: optionsPanel.row,
      source: resolveHeatmapRoot()?.querySelector(`[data-heatmap-format-fields="${options.target}"]`)
    }] : [];

    if(options.target === 'color-bar'){
      const legendField = doc.createElement('label');
      legendField.className = 'additional-line-controls-panel__field heatmap-palette-controls__field';

      const legendCaption = doc.createElement('span');
      legendCaption.className = 'additional-line-controls-panel__field-label';
      legendCaption.textContent = 'Legend height';
      legendField.appendChild(legendCaption);

      const legendSelect = doc.createElement('select');
      legendSelect.className = 'additional-line-controls-panel__input additional-line-controls-panel__input--select';
      legendSelect.dataset.heatmapLegendHeightMode = '1';
      legendSelect.setAttribute('aria-label', legendCaption.textContent);
      [
        { value: 'match-heatmap', label: 'Match heatmap' },
        { value: 'fixed', label: 'Fixed height' }
      ].forEach(optionConfig => {
        const option = doc.createElement('option');
        option.value = optionConfig.value;
        option.textContent = optionConfig.label;
        legendSelect.appendChild(option);
      });
      legendSelect.value = getHeatmapLegendHeightMode();
      bindHeatmapControlHandler(legendSelect, 'change', 'legend-height-mode', (_event, owner) => {
        commitHeatmapLegendHeightMode(owner.session, legendSelect.value);
      });
      legendField.appendChild(legendSelect);
      optionsPanel.row.appendChild(legendField);
    }

    toolbarApi.mountPanels(host, optionsPanel ? [panel, optionsPanel.panel] : [panel], { appendToHost, borrowedFields });
    syncHeatmapPaletteInputs(doc);
    if(toolbarApi && typeof toolbarApi.showHost === 'function'){
      toolbarApi.showHost(host, appendToHost ? { hostClass: 'font-toolbar-host--heatmap-dual' } : undefined);
    }else{
      setHeatmapToolbarHostVisible(host);
      if(appendToHost){
        host.classList.add('font-toolbar-host--heatmap-dual');
      }
    }

    if(!appendToHost){
      attachHeatmapPaletteDocClick(host);
      Shared.colorSchemes.revealQuantitativePreset('heatmap');
    }

    debugLog('Debug: heatmap palette toolbar shown', {
      appendToHost,
      hasHost: true
    });
    return { host, panel };
  }

  heatmap.showQuantitativeControls = showHeatmapPaletteFormatControls;

  function handleHeatmapSvgFormatClick(event){
    const target = event?.target || null;
    const svg = state.svg;
    if(!target || !svg || !svg.contains(target)){
      return;
    }
    const legendTarget = typeof target.closest === 'function'
      ? target.closest('[data-heatmap-palette-trigger="legend"]')
      : null;
    if(legendTarget){
      showHeatmapPaletteFormatControls({ document: global.document, target: legendTarget.matches('[data-heatmap-color-scale-bar="1"]') ? 'color-bar' : null });
      return;
    }
    const cellTarget = typeof target.closest === 'function'
      ? target.closest('[data-export-layer="heatmap-cells"], [data-layer="cells"]')
      : null;
    if(cellTarget){
      showHeatmapPaletteFormatControls({ document: global.document, target: 'matrix' });
      return;
    }
    let textTarget = target;
    if(textTarget.tagName?.toLowerCase() !== 'text' && typeof textTarget.closest === 'function'){
      const ownerText = textTarget.closest('text');
      if(ownerText){
        textTarget = ownerText;
      }
    }
    if(!textTarget || textTarget.tagName?.toLowerCase() !== 'text'){
      return;
    }
    if(textTarget.dataset?.fontEditable === '0'){
      return;
    }
    const scope = textTarget.dataset?.fontScope || svg.dataset?.fontScope || null;
    if(scope !== 'heatmap'){
      return;
    }
    const host = resolveHeatmapToolbarHost(global.document);
    if(!host || !host.classList || !host.classList.contains('font-toolbar-host--visible')){
      return;
    }
    showHeatmapPaletteFormatControls({
      document: global.document,
      host,
      appendToHost: true,
      skipHideAll: true
    });
  }

  function createDendrogramControlConfig(orientation, tabId){
    const reason = 'heatmap-dendrogram-style';
    const getOwner = () => heatmapSessionsByTabId.get(tabId);
    return {
      orientation,
      scopeId: 'heatmap',
      ownerTabId: tabId,
      readScope(scope){
        const owner = getOwner();
        if(!owner) return null;
        const settings = getHeatmapDendrogramSettings(owner);
        if(scope !== 'both') return heatmapDendrogramStyle(settings, scope);
        const row = heatmapDendrogramStyle(settings, 'row');
        const column = heatmapDendrogramStyle(settings, 'column');
        return Object.fromEntries(Object.keys(row).map(key => [key, row[key] === column[key] ? row[key] : null]));
      },
      commitScope(scope, change){
        const owner = getOwner();
        const tab = global.Main?.session?.getActiveTab?.();
        if(!owner || tab?.id !== tabId || state.suspendControlSchedule) return false;
        const read = () => ({ dendrogram: getHeatmapDendrogramSettings(owner) });
        const current = read().dendrogram;
        const style = axis => normalizeHeatmapDendrogramStyle({ ...heatmapDendrogramStyle(current, axis),
          ...(scope === 'both' || scope === axis ? change : {}) });
        const next = { dendrogram: packHeatmapDendrogramStyles(style('row'), style('column')) };
        return Shared.undoManager.presentation.commitOwnedConfigFields({
          tab, reason, scope: 'heatmapGraphPanel', label: 'heatmap:dendrogram-style',
          isLive: () => getOwner() === owner,
          read, next, configChange: next,
          selectConfig: config => Object.hasOwn(config, 'dendrogram') ? { dendrogram: config.dendrogram } : {},
          captureInitialPayload: () => getPayload({tabId, tab}),
          project(snapshot){
            updateHeatmapDendrogramSettings(snapshot.dendrogram, owner);
            Shared.dendrogramControls?.refresh?.(tabId);
          },
          afterCommit(){
            Shared.componentLifecycle.clearPostRestoreDrawSuppression('heatmap', {tabId, reason});
            scheduleHeatmapDrawForSession(owner, {reason, userInitiated: true, renderImpact: 'layout'});
          }
        });
      }
    };
  }

  function runWithHeatmapControlSuspension(callback){
    const previousSchedule = !!state.suspendControlSchedule;
    const previousMaterialization = !!state.suspendDataViewMaterialization;
    state.suspendControlSchedule = true;
    state.suspendDataViewMaterialization = true;
    try{
      return typeof callback === 'function' ? callback() : undefined;
    }finally{
      state.suspendControlSchedule = previousSchedule;
      state.suspendDataViewMaterialization = previousMaterialization;
    }
  }

  function shouldSkipHeatmapHotSchedule(scheduleMeta){
    const source = String(scheduleMeta?.source || '').trim();
    if(shouldSkipHeatmapDataViewSyncForLoadSource(source)){
      debugLog('Debug: heatmap skipped rescheduled draw for derived grid sync', {
        source
      });
      return true;
    }
    return false;
  }

  function normalizeHeatmapExclusionState(payload){
    const rows = Array.isArray(payload?.rows)
      ? payload.rows.map(value => Number(value)).filter(Number.isInteger).sort((a, b) => a - b)
      : [];
    const cols = Array.isArray(payload?.cols)
      ? payload.cols.map(value => Number(value)).filter(Number.isInteger).sort((a, b) => a - b)
      : [];
    const cells = Array.isArray(payload?.cells)
      ? payload.cells
        .map(pair => {
          const row = Number(pair?.row ?? pair?.[0]);
          const col = Number(pair?.col ?? pair?.[1]);
          if(!Number.isInteger(row) || !Number.isInteger(col)){
            return null;
          }
          return `${row}:${col}`;
        })
        .filter(Boolean)
        .sort()
      : [];
    return { rows, cols, cells };
  }

  function areHeatmapExclusionStatesEqual(left, right){
    const normalizedLeft = normalizeHeatmapExclusionState(left);
    const normalizedRight = normalizeHeatmapExclusionState(right);
    if(normalizedLeft.rows.length !== normalizedRight.rows.length
      || normalizedLeft.cols.length !== normalizedRight.cols.length
      || normalizedLeft.cells.length !== normalizedRight.cells.length){
      return false;
    }
    for(let i = 0; i < normalizedLeft.rows.length; i += 1){
      if(normalizedLeft.rows[i] !== normalizedRight.rows[i]){
        return false;
      }
    }
    for(let i = 0; i < normalizedLeft.cols.length; i += 1){
      if(normalizedLeft.cols[i] !== normalizedRight.cols[i]){
        return false;
      }
    }
    for(let i = 0; i < normalizedLeft.cells.length; i += 1){
      if(normalizedLeft.cells[i] !== normalizedRight.cells[i]){
        return false;
      }
    }
    return true;
  }

  function syncHeatmapHotExclusions(hotInstance, exclusions, reason){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.applyExclusions !== 'function'){
      return false;
    }
    const current = typeof hot.exportExclusions === 'function'
      ? hot.exportExclusions()
      : (Shared.hot?.exportExclusions ? Shared.hot.exportExclusions(hot) : null);
    if(areHeatmapExclusionStatesEqual(current, exclusions)){
      debugLog('Debug: heatmap exclusion sync skipped', {
        reason: reason || null
      });
      return false;
    }
    hot.applyExclusions(exclusions || null, {
      silent: true,
      source: reason || 'heatmap-exclusion-sync'
    });
    debugLog('Debug: heatmap exclusion sync applied', {
      reason: reason || null,
      exclusions: normalizeHeatmapExclusionState(exclusions)
    });
    return true;
  }

  function activateHeatmapDataToolbar(reason){
    const now = Date.now();
    const tabId = String(getHeatmapProjectionTabId() || Shared.workspaceTabs?.getActiveSessionInfo?.('heatmap')?.tabId || 'global');
    const lastActivation = Number(heatmapDataToolbarLastActivationByTabId.get(tabId)) || 0;
    if(now - lastActivation < 80){
      return false;
    }
    heatmapDataToolbarLastActivationByTabId.set(tabId, now);
    const activated = !!Shared.workspaceToolbar?.activateSection?.('heatmap', 'Data');
    if(activated){
      debugLog('Debug: heatmap data toolbar activated', { reason: reason || 'unknown' });
    }
    return activated;
  }

  function ensureHeatmapDataViewsForHot(hotInstance, options = {}){
    const ownerTabId = getHeatmapHotOwnerTabId(hotInstance) || getHeatmapProjectionTabId() || null;
    const hostWrapper = options.wrapper || getHeatmapNodeById('heatmapHotWrapper') || null;
    const hostContainer = options.container || hotInstance?.__heatmapHostContainer || getHeatmapNodeById('heatmapHot') || null;
    const manager = Shared.componentLifecycle?.ensureOwnedDataViewsManager?.({
      hotInstance,
      componentKey: 'heatmap',
      managerField: '__heatmapDataViewsManager',
      ownerTabId,
      runtimeKey: HEATMAP_RUNTIME_KEY,
      runtimeKeyField: '__heatmapRuntimeKey',
      hostContainerField: '__heatmapHostContainer',
      wrapper: hostWrapper,
      container: hostContainer,
      createOptions: {
        componentKey: 'heatmap',
        maxViews: HEATMAP_DATA_VIEW_MAX,
        initialData: hotInstance?.getData?.() || [],
        onComputedInvalidated({ affected }){
          if(!affected.some(item => item.type === 'heatmapCorrelationMatrix')) return;
          const owner = getHeatmapSessionForHot(hotInstance,
            { reason: 'heatmap-computed-source-change' }, { create: false });
          if(!owner) return;
          // Existing Heatmap draw recomputes the correlation and publishes it
          // through the same owner DataViews manager. Its draw token rejects
          // results from superseded source revisions.
          scheduleHeatmapDrawForSession(owner, {
            reason: 'computed-source-change', renderImpact: 'structural'
          });
        },
        onActiveViewChanged(view, context){
          if(!view || !hotInstance || typeof hotInstance.loadData !== 'function'){
            return;
          }
          const isCorrelationView = isHeatmapCorrelationMatrixDataView(view);
          const viewsManager = hotInstance.__heatmapDataViewsManager || null;
          const nextTransformState = resolveHeatmapDataTransformControlStateForView(view, viewsManager);
          const closedViewId = String(context?.previousViewId || '').trim();
          const activeMaterializedId = String(getActiveHeatmapSessionForState()?.state?.activeMaterializedViewId || state.activeMaterializedViewId || '').trim();
          const closedActiveMaterialized = context?.reason === 'tab-close'
            && !!closedViewId
            && !!activeMaterializedId
            && closedViewId === activeMaterializedId;
          const closedToNonMaterialized = context?.reason === 'tab-close'
            && !isHeatmapMaterializedDataView(view)
            && !nextTransformState;
          if(closedActiveMaterialized || closedToNonMaterialized){
            clearHeatmapAdjustAndFilterControls();
          }else{
            applyHeatmapDataTransformControlState(nextTransformState);
          }
          setHeatmapActiveMaterializedViewId(isHeatmapMaterializedDataView(view) ? view.id : null);
          hotInstance.__heatmapPendingProgrammaticLoadSource = isCorrelationView
            ? HEATMAP_LOAD_SOURCE_CORRELATION_TAB_ACTIVATE
            : HEATMAP_LOAD_SOURCE_DATA_VIEW_SWITCH;
          Shared.dataViews.applyViewToTable(hotInstance, view, {
            loadOptions: {
              source: hotInstance.__heatmapPendingProgrammaticLoadSource
            },
            suppressLoadSchedule: !isCorrelationView || context?.reason === 'computed-source-published',
            applyExclusions(_table, exclusions){
              syncHeatmapHotExclusions(hotInstance, exclusions, 'active-view-change');
            },
            filterReason: 'heatmap-data-view-switch'
          });
          if(!isCorrelationView){
            const viewSession = getHeatmapSessionForHot(hotInstance, { reason: 'heatmap-data-view-switch' }, { create: false })
              || getActiveHeatmapSessionForState();
            markHeatmapOverlayPending('data-view-switch');
            scheduleHeatmapDrawForSession(viewSession, {
              renderImpact: 'structural',
              reason: 'data-view-switch',
              userInitiated: String(context?.reason || '').trim().toLowerCase() === 'tab-click'
            });
          }
        },
        onInteraction(interaction){
          if(interaction?.reason === 'tab-close'){
            const nextActiveView = hotInstance.__heatmapDataViewsManager?.getActiveView?.() || null;
            const nextTransformState = resolveHeatmapDataTransformControlStateForView(
              nextActiveView,
              hotInstance.__heatmapDataViewsManager || null
            );
            if(nextTransformState){
              applyHeatmapDataTransformControlState(nextTransformState);
            }else{
              clearHeatmapAdjustAndFilterControls();
            }
          }
          activateHeatmapDataToolbar('data-tab-interaction');
        }
      },
      onCreated(){
        debugLog('Debug: heatmap data views manager created', {
          tabId: getHeatmapHotOwnerTabId(hotInstance) || null
        });
      }
    });
    if(!manager){
      return null;
    }
    const activeView = manager.getActiveView?.() || null;
    setHeatmapActiveMaterializedViewId(isHeatmapMaterializedDataView(activeView) ? activeView.id : null);
    const managerSession = getHeatmapSession(getHeatmapHotOwnerTabId(hotInstance) || getHeatmapProjectionTabId() || null, {
      tabId: getHeatmapHotOwnerTabId(hotInstance) || getHeatmapProjectionTabId() || null,
      reason: 'heatmap-data-views-manager'
    }, { create: true }) || getActiveHeatmapSessionForState();
    if(managerSession?.managers){
      managerSession.managers.hot = hotInstance;
      managerSession.managers.dataViews = heatmapDataViewsManagerBelongsToSession(manager, managerSession) ? manager : managerSession.managers.dataViews || null;
      managerSession.updatedAt = Date.now();
    }
    return manager;
  }

  function syncHeatmapActiveDataViewFromHot(hotInstance, reason){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function'){
      return;
    }
    const pendingLoadSource = String(hot.__heatmapPendingProgrammaticLoadSource || '').trim();
    const ownerSession = getHeatmapSessionForHot(hot, { reason: 'heatmap-active-dataview-sync' }, { create: false, fallbackActive: false })
      || getActiveHeatmapSessionForState();
    if((reason === 'afterChange' || reason === 'afterLoadData') && shouldSkipHeatmapDataViewSyncForLoadSource(pendingLoadSource)){
      debugLog('Debug: heatmap active data view sync skipped for programmatic load', {
        reason,
        source: pendingLoadSource
      });
      if(reason === 'afterLoadData'){
        hot.__heatmapPendingProgrammaticLoadSource = '';
      }
      captureHeatmapStatsPanelModel(null, ownerSession);
      return;
    }
    const manager = Shared.componentLifecycle?.refreshOwnedDataViewsManagerFromHot?.({
      hotInstance: hot,
      componentKey: 'heatmap',
      managerField: '__heatmapDataViewsManager',
      session: ownerSession,
      belongsToSession: heatmapDataViewsManagerBelongsToSession,
      reason
    });
    if(reason === 'afterLoadData'){
      hot.__heatmapPendingProgrammaticLoadSource = '';
    }
    return manager;
  }

  function replaceHeatmapDataset(matrix, options = {}){
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(!hot || typeof hot.loadData !== 'function'){
      console.warn('heatmap dataset replace skipped - hot not ready', { reason: options.reason || null });
      return false;
    }
    const nextData = Array.isArray(matrix) ? matrix : [];
    const manager = ensureHeatmapDataViewsForHot(hot, {
      wrapper: getHeatmapNodeById('heatmapHotWrapper') || null,
      container: hot.__heatmapHostContainer || getHeatmapNodeById('heatmapHot') || null
    });
    if(manager && typeof manager.initialize === 'function'){
      manager.initialize(nextData, {
        rawTitle: options.rawTitle || 'Raw'
      });
    }
    setHeatmapActiveMaterializedViewId(null);
    hot.loadData(nextData, options.loadOptions || undefined);
    syncHeatmapHotExclusions(hot, null, 'dataset-replace');
    if(options.scheduleDraw !== false){
      const drawOptions = {
        force: options.force !== false,
        renderImpact: 'structural',
        reason: options.reason || 'dataset-replace',
        tabId: resolveHeatmapAsyncTabId(options, hot)
      };
      scheduleHeatmapDrawForSession(getHeatmapSessionForHot(hot, drawOptions, { create: false }), drawOptions);
    }
    debugLog('Debug: heatmap dataset replaced', {
      reason: options.reason || 'dataset-replace',
      rows: nextData.length,
      cols: nextData[0]?.length || 0,
      resetViews: !!manager
    });
    return true;
  }

  function applyHeatmapToolbarTransformToNewView(transformSpec, options = {}){
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(!hot){
      return false;
    }
    const manager = ensureHeatmapDataViewsForHot(hot, {
      wrapper: getHeatmapNodeById('heatmapHotWrapper') || null,
      container: hot.__heatmapHostContainer || getHeatmapNodeById('heatmapHot') || null
    });
    if(!manager || typeof manager.applyTransform !== 'function'){
      console.warn('heatmap data transform skipped: Shared.dataViews unavailable');
      return false;
    }
    const viewContext = resolveHeatmapViewContext(hot);
    const keepCorrelationActive = isHeatmapCorrelationMatrixDataView(viewContext.activeView);
    syncHeatmapActiveDataViewFromHot(hot, 'transform-before');
    const transformRequest = {
      title: options.title,
      sourceViewId: viewContext.sourceViewId || 'raw',
      activate: !keepCorrelationActive,
      reason: options.reason || 'toolbar-transform',
      transformOptions: Object.assign({}, HEATMAP_TRANSFORM_SCOPE_DEFAULT, options.transformOptions || {})
    };
    const linked = Shared.workspaceToolbar.submitLinkedTransform('heatmap', hot, manager, transformSpec, transformRequest);
    if(linked) return linked;
    const result = manager.applyTransform(transformSpec, transformRequest);
    if(!result?.ok){
      const message = result?.error || 'Transformation failed.';
      if(typeof global.alert === 'function'){
        global.alert(`Unable to transform data: ${message}`);
      }
      debugLog('Debug: heatmap toolbar transform failed', {
        message,
        transform: transformSpec?.type || null
      });
      return false;
    }
    if(keepCorrelationActive && result?.view?.id){
      manager.selectComputedSource(manager.getActiveViewId(), result.view.id);
    }
    activateHeatmapDataToolbar('transform-applied');
    debugLog('Debug: heatmap toolbar transform created view', {
      title: result?.view?.title || null,
      summary: result?.result?.summary || null
    });
    return true;
  }

  function promptHeatmapCustomExpression(){
    const toolbarApi = Shared.workspaceToolbar || null;
    const expression = String(toolbarApi?.getCustomTransformExpression?.('heatmap') || '').trim();
    if(expression){
      return expression;
    }
    toolbarApi?.openCustomTransformEditor?.('heatmap');
    if(typeof global.alert === 'function'){
      global.alert('Enter a custom transformation formula using x, then click "Apply custom".');
    }
    return null;
  }

  function applyHeatmapToolbarTransformPipelineToNewView(transformSpecs, options = {}){
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(!hot){
      return false;
    }
    const manager = ensureHeatmapDataViewsForHot(hot, {
      wrapper: getHeatmapNodeById('heatmapHotWrapper') || null,
      container: hot.__heatmapHostContainer || getHeatmapNodeById('heatmapHot') || null
    });
    if(!manager || typeof manager.applyPipeline !== 'function'){
      console.warn('heatmap data transform pipeline skipped: Shared.dataViews unavailable');
      return false;
    }
    const specs = Array.isArray(transformSpecs) ? transformSpecs.filter(Boolean) : [];
    if(!specs.length){
      return false;
    }
    const viewContext = resolveHeatmapViewContext(hot);
    const keepCorrelationActive = isHeatmapCorrelationMatrixDataView(viewContext.activeView);
    syncHeatmapActiveDataViewFromHot(hot, 'transform-before');
    const transformRequest = {
      title: options.title,
      sourceViewId: viewContext.sourceViewId || 'raw',
      activate: !keepCorrelationActive,
      reason: options.reason || 'toolbar-transform-pipeline',
      transformOptions: Object.assign({}, HEATMAP_TRANSFORM_SCOPE_DEFAULT, options.transformOptions || {})
    };
    const linked = Shared.workspaceToolbar.submitLinkedTransform('heatmap', hot, manager, specs, transformRequest);
    if(linked) return linked;
    const result = manager.applyPipeline(specs, transformRequest);
    if(!result?.ok){
      const message = result?.error || 'Transformation failed.';
      if(typeof global.alert === 'function'){
        global.alert(`Unable to transform data: ${message}`);
      }
      debugLog('Debug: heatmap toolbar transform pipeline failed', {
        message,
        stepCount: specs.length
      });
      return false;
    }
    if(keepCorrelationActive && result?.view?.id){
      manager.selectComputedSource(manager.getActiveViewId(), result.view.id);
    }
    activateHeatmapDataToolbar('transform-pipeline-applied');
    debugLog('Debug: heatmap toolbar transform pipeline created view', {
      title: result?.view?.title || null,
      stepCount: Array.isArray(result?.result?.steps) ? result.result.steps.length : specs.length
    });
    return true;
  }

  function applyHeatmapToolbarSelectedTransforms(){
    const toolbarApi = Shared.workspaceToolbar || null;
    const selected = toolbarApi?.getSelectedTransforms?.('heatmap') || [];
    if(!Array.isArray(selected) || !selected.length){
      return false;
    }
    const resolved = [];
    for(let i = 0; i < selected.length; i += 1){
      const optionKey = selected[i];
      if(optionKey === 'custom'){
        const customExpression = promptHeatmapCustomExpression();
        if(!customExpression){
          return false;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption('custom', customExpression);
        if(customTransform){
          resolved.push(customTransform);
        }
        continue;
      }
      const next = Shared.workspaceToolbar.resolveTransformOption(optionKey);
      if(next){
        resolved.push(next);
      }
    }
    if(!resolved.length){
      return false;
    }
    const ok = resolved.length === 1
      ? applyHeatmapToolbarTransformToNewView(resolved[0].spec, {
        title: resolved[0].title,
        reason: 'toolbar-transform-multi-single'
      })
      : applyHeatmapToolbarTransformPipelineToNewView(
        resolved.map(item => item.spec),
        { reason: 'toolbar-transform-multi' }
      );
    return Shared.workspaceToolbar.finishTransformSelection('heatmap', ok);
  }

  function bindHeatmapDataToolbar(){
    if(heatmapDataToolbarBound || !global.document){
      return;
    }
    global.document.addEventListener('click', event => {
      const closeButton = event.target?.closest?.('#heatmapHotWrapper .data-view-tabs__close[data-view-id]');
      if(closeButton){
        activateHeatmapDataToolbar('data-tab-close');
        return;
      }
      const button = Shared.workspaceToolbar.getTransformActionButton(event, 'heatmap');
      if(!button){
        return;
      }
      const transformSection = button.closest?.('.workspace-toolbar__section[data-transform-section="1"]');
      if(button.id === 'heatmapTransformApplySelected'){
        applyHeatmapToolbarSelectedTransforms();
        return;
      }
      if(button.id === 'heatmapTransformCustomApply'){
        const customExpression = promptHeatmapCustomExpression();
        if(!customExpression){
          return;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption('custom', customExpression);
        if(!customTransform){
          return;
        }
        if(transformSection?.dataset?.transformMultiMode === '1'){
          const selected = Shared.workspaceToolbar?.getSelectedTransforms?.('heatmap') || [];
          if(Array.isArray(selected) && selected.includes('custom')){
            applyHeatmapToolbarSelectedTransforms();
          }else{
            applyHeatmapToolbarTransformToNewView(customTransform.spec, { title: customTransform.title });
          }
          return;
        }
        applyHeatmapToolbarTransformToNewView(customTransform.spec, { title: customTransform.title });
        return;
      }
      if(!transformSection){
        return;
      }
      if(transformSection?.dataset?.transformMultiMode === '1'){
        return;
      }
      const optionKey = String(button.dataset?.transformOption || '').trim();
      if(!optionKey){
        return;
      }
      if(optionKey === 'custom'){
        const customExpression = promptHeatmapCustomExpression();
        if(!customExpression){
          return;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption(optionKey, customExpression);
        if(customTransform){
          applyHeatmapToolbarTransformToNewView(customTransform.spec, { title: customTransform.title });
        }
        return;
      }
      const resolved = Shared.workspaceToolbar.resolveTransformOption(optionKey);
      if(resolved){
        applyHeatmapToolbarTransformToNewView(resolved.spec, { title: resolved.title });
      }
    }, true);
    const wrapper = getHeatmapNodeById('heatmapHotWrapper');
    if(wrapper && !wrapper.__heatmapDataToolbarFocusBound){
      wrapper.addEventListener('mousedown', () => {
        activateHeatmapDataToolbar('table-mousedown');
      }, true);
      wrapper.__heatmapDataToolbarFocusBound = true;
    }
    heatmapDataToolbarBound = true;
  }

  function recordHeatmapChange(label, previous, next, apply){
    if(!heatmapUndoManager || typeof heatmapUndoManager.recordStateChange !== 'function'){
      return;
    }
    if(typeof apply !== 'function'){
      return;
    }
    const recorder = Shared.styleUndo?.recordStateChange || (opts => heatmapUndoManager.recordStateChange(opts));
    recorder({
      manager: heatmapUndoManager,
      label,
      scope: 'heatmapGraphPanel',
      from: previous,
      to: next,
      apply(value){
        apply(value);
        return true;
      }
    });
  }

  function deriveHeatmapExportFileName(){
    const baseName = typeof state.fileName === 'string' ? state.fileName.trim() : '';
    const sanitized = baseName.replace(/\.graph$/i, '');
    return sanitized || 'correlation-heatmap';
  }

  function refreshHeatmapExportControls(){
    if(!Shared.exporter || typeof Shared.exporter.mountSvgControls !== 'function'){
      return;
    }
    const exportFileName = deriveHeatmapExportFileName();
    Shared.exporter.mountSvgControls({
      container: getHeatmapNodeById('heatmapExportControls'),
      getSvg: () => heatmap.getExportSvg?.() || resolveHeatmapPreviewSourceSvg(),
      getHybridSvg: () => resolveHeatmapPreviewSourceSvg(),
      fileName: exportFileName,
      contextLabel: 'heatmap-export',
      componentName: 'heatmap',
      hybridOptions: {
        label: 'SVG (matrix as PNG)',
        fileNameSuffix: '-light',
        layers: [
          {
            selector: '[data-export-layer="heatmap-cells"]',
            label: 'heatmap-cells',
            padding: 2,
            scale: 4
          }
        ]
      }
    });
    debugLog('Debug: heatmap export controls configured', { fileName: exportFileName });
  }

  function setHeatmapFileName(name, options = {}){
    const trimmed = typeof name === 'string' ? name.trim() : '';
    const normalized = trimmed || 'correlation-heatmap.graph';
    const owner = ensureHeatmapSessionOwnershipShape(options.session || getActiveHeatmapSessionForState());
    const shouldMirror = !owner || isHeatmapSessionActiveForModuleState(owner);
    if(!options.force && shouldMirror && state.fileName === normalized){
      return;
    }
    if(owner){
      owner.state.fileName = normalized;
      owner.updatedAt = Date.now();
    }
    if(shouldMirror){
      state.fileName = normalized;
    }
    if(shouldMirror && !options.skipExportRefresh){
      refreshHeatmapExportControls();
    }
  }

  const refs = {};
  const HEATMAP_CONTROL_REF_IDS = Object.freeze({
    view: 'heatmapView',
    method: 'heatmapMethod',
    absValues: 'heatmapAbsValues',
    maskLower: 'heatmapMaskLower',
    showValues: 'heatmapShowValues',
    showSignificance: 'heatmapShowSignificance',
    correlationConfidenceLevel: 'heatmapCorrelationConfidenceLevel',
    significanceDisplay: 'heatmapSignificanceDisplay',
    significanceCorrection: 'heatmapSignificanceCorrection',
    decimals: 'heatmapDecimals',
    cellSize: 'heatmapCellSize',
    cellSizeVal: 'heatmapCellSizeVal',
    matrixExtent: 'heatmapMatrixExtent',
    proportions: 'heatmapProportions',
    rowLabels: 'heatmapRowLabelSide',
    rowAxisTitle: 'heatmapRowAxisTitle',
    columnLabels: 'heatmapColumnLabelSide',
    columnRotation: 'heatmapColumnLabelRotation',
    cellGrid: 'heatmapCellGrid',
    missingMarker: 'heatmapMissingMarker',
    matrixBorder: 'heatmapMatrixBorder',
    colorBarWidthPx: 'heatmapColorBarWidth',
    colorBarGapPx: 'heatmapColorBarGap',
    colorBarTickPx: 'heatmapColorBarTickLength',
    colorBarTickCount: 'heatmapColorBarTickCount',
    fontSize: 'heatmapFontSize',
    fontSizeVal: 'heatmapFontSizeVal',
    filterPresentEnable: 'heatmapFilterPresentEnable',
    filterPresentValue: 'heatmapFilterPresentValue',
    filterSdEnable: 'heatmapFilterSdEnable',
    filterSdValue: 'heatmapFilterSdValue',
    filterAbsEnable: 'heatmapFilterAbsEnable',
    filterAbsCount: 'heatmapFilterAbsCount',
    filterAbsValue: 'heatmapFilterAbsValue',
    filterRangeEnable: 'heatmapFilterRangeEnable',
    filterRangeValue: 'heatmapFilterRangeValue',
    logTransform: 'heatmapLogTransform',
    centerGenes: 'heatmapCenterGenes',
    centerArrays: 'heatmapCenterArrays',
    normalizeGenes: 'heatmapNormalizeGenes',
    normalizeArrays: 'heatmapNormalizeArrays',
    clusterGenes: 'heatmapClusterGenes',
    clusterArrays: 'heatmapClusterArrays',
    genesMetric: 'heatmapGenesMetric',
    arraysMetric: 'heatmapArraysMetric',
    linkage: 'heatmapLinkage',
    showRowDendrogram: 'heatmapShowRowDendrogram',
    showColumnDendrogram: 'heatmapShowColumnDendrogram'
  });

  function resolveHeatmapOwnedDomNode(value){
    if(!value){ return null; }
    if(typeof value.nodeType === 'number'){
      return value;
    }
    const ownedRoot = value?.root || null;
    return ownedRoot && typeof ownedRoot.nodeType === 'number' ? ownedRoot : null;
  }

  function heatmapNodeBelongsToRoot(value, root){
    const node = resolveHeatmapOwnedDomNode(value);
    if(!node || !root || typeof root.nodeType !== 'number'){
      return false;
    }
    if(node === root){ return true; }
    if(typeof root.contains !== 'function'){
      return false;
    }
    return root.contains(node);
  }

  function resolveHeatmapControlRefs(root, source = null){
    const controls = {};
    for(const [key, id] of Object.entries(HEATMAP_CONTROL_REF_IDS)){
      const owned = source?.[key] || null;
      controls[key] = heatmapNodeBelongsToRoot(owned, root)
        ? owned
        : (root?.querySelector?.(`#${id}`) || null);
    }
    return controls;
  }

  function replaceHeatmapActiveControlRefs(source){
    Object.keys(refs).forEach(key => { delete refs[key]; });
    Object.assign(refs, source || {});
    return refs;
  }

  function bindHeatmapDomProjectionForSession(session, root, options = {}){
    const shaped = ensureHeatmapSessionOwnershipShape(session);
    const ownerRoot = root || shaped?.root || null;
    if(!shaped || !ownerRoot){ return false; }
    state.root = ownerRoot;
    shaped.root = ownerRoot;
    replaceHeatmapActiveControlRefs(resolveHeatmapControlRefs(ownerRoot, shaped.refs?.controls));
    state.svg = ownerRoot.querySelector?.('#heatmapSvg') || null;
    state.svgBox = state.svg?.closest?.('.svgbox') || ownerRoot.querySelector?.('#heatmapGraphPanel .svgbox') || null;
    state.statsEl = ownerRoot.querySelector?.('#heatmapStatsContent') || null;
    state.emptyPlotNoticeEl = heatmapNodeBelongsToRoot(shaped.refs?.emptyPlotNoticeEl, ownerRoot)
      ? shaped.refs.emptyPlotNoticeEl
      : null;
    notesState.control = heatmapNodeBelongsToRoot(shaped.refs?.notesControl, ownerRoot)
      ? shaped.refs.notesControl
      : null;
    if(state.svg?.dataset){
      state.svg.dataset.fontScope = 'heatmap';
      state.svg.dataset.fontTabId = shaped.tabId;
      state.svg.dataset.workspaceTabId = shaped.tabId;
    }
    if(shaped.managers?.hot && heatmapHotBelongsToSession(shaped.managers.hot, shaped)){
      state.hot = shaped.managers.hot;
    }else if(state.hot && !heatmapHotBelongsToSession(state.hot, shaped)){
      state.hot = null;
    }
    const layoutRoot = shaped.managers?.layout?.elements?.svgBox || null;
    if(layoutRoot && heatmapNodeBelongsToRoot(layoutRoot, ownerRoot)){
      state.layout = shaped.managers.layout;
      state.svgBox = layoutRoot;
    }else if(state.layout?.elements?.svgBox && !heatmapNodeBelongsToRoot(state.layout.elements.svgBox, ownerRoot)){
      state.layout = null;
    }
    shaped.refs.root = ownerRoot;
    shaped.refs.svg = state.svg;
    shaped.refs.svgBox = state.svgBox;
    shaped.refs.statsEl = state.statsEl;
    shaped.refs.emptyPlotNoticeEl = state.emptyPlotNoticeEl;
    shaped.refs.controls = resolveHeatmapControlRefs(ownerRoot, refs);
    shaped.refs.notesControl = notesState.control;
    shaped.updatedAt = Date.now();
    if(options.syncUi === true){
      applyHeatmapSessionStateToActive(shaped, { syncUi: true, skipExportRefresh: true });
    }
    return true;
  }

  function resolveHeatmapStatsPanelContext(session = null){
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const canUseLiveProjection = !owner || isHeatmapSessionActiveForModuleState(owner);
    const root = owner?.root || null;
    const ownedRef = owner?.refs?.statsEl || null;
    const belongsToOwner = node => !!node && (!root || node === root || root.contains?.(node));
    let target = null;
    if(canUseLiveProjection){
      if(belongsToOwner(ownedRef)){
        target = ownedRef;
      }else{
        const resolved = getHeatmapNodeById('heatmapStatsContent', owner?.tabId || null)
          || state.statsEl;
        target = belongsToOwner(resolved) ? resolved : null;
      }
    }
    return { owner, canUseLiveProjection, target };
  }

  function ensureHeatmapStatsReportHost(session = null){
    const { target } = resolveHeatmapStatsPanelContext(session);
    const reporting = Shared.statsReporting;
    if(!target || !reporting || typeof reporting.ensureReportHost !== 'function'){
      return target?.__statsReportHost || null;
    }
    return reporting.ensureReportHost(target, {
      id: 'heatmapStatsReportHost',
      className: 'stats-report-host',
      attachToTarget: true,
      position: 'last'
    });
  }
  function clearHeatmapStatsReportHost(session = null){
    const { target } = resolveHeatmapStatsPanelContext(session);
    const reporting = Shared.statsReporting;
    if(target && reporting && typeof reporting.clearReportHost === 'function'){
      reporting.clearReportHost(target);
    }
  }

  function normalizeHeatmapStatsPanelModel(source = {}){
    if(Shared.statsReporting && typeof Shared.statsReporting.normalizeSavedPanelModel === 'function'){
      return Shared.statsReporting.normalizeSavedPanelModel(source);
    }
    const src = source && typeof source === 'object' ? source : {};
    return { resultsModel: cloneSimple(src.resultsModel) || null, reportModel: cloneSimple(src.reportModel) || null };
  }

  function heatmapStatsPanelNodeHasStatContent(node){
    if(!node || typeof node !== 'object'){ return false; }
    if(node.kind === 'stats-report' || node.type === 'stats-table'){ return true; }
    const className = typeof node.className === 'string' ? node.className : '';
    if(/(?:^|\s)(?:stats-table-card|stats-report-panel|stats-assumption-container)(?:\s|$)/.test(className)){ return true; }
    if(node.type === 'element' && String(node.tag || '').toLowerCase() === 'strong'){ return true; }
    return Array.isArray(node.children) && node.children.some(heatmapStatsPanelNodeHasStatContent);
  }

  function heatmapStatsPanelModelHasContent(model){
    const normalized = normalizeHeatmapStatsPanelModel(model);
    return heatmapStatsPanelNodeHasStatContent(normalized.resultsModel)
      || heatmapStatsPanelNodeHasStatContent(normalized.reportModel);
  }

  function captureHeatmapStatsPanelModel(fallback = null, session = null){
    const context = resolveHeatmapStatsPanelContext(session);
    const shaped = context.owner;
    const previous = normalizeHeatmapStatsPanelModel(
      fallback
      || shaped?.results?.statsPanelModel
      || shaped?.state?.statsPanelModel
      || (context.canUseLiveProjection ? state.statsPanelModel : null)
      || {}
    );
    let normalized = previous;
    if(context.target && Shared.statsReporting && typeof Shared.statsReporting.capturePanelModel === 'function'){
      const captured = normalizeHeatmapStatsPanelModel(Shared.statsReporting.capturePanelModel(context.target) || {});
      normalized = heatmapStatsPanelModelHasContent(captured) ? captured : previous;
    }
    if(shaped){
      syncHeatmapResultsMirror({
        stats: shaped.results?.stats || (context.canUseLiveProjection ? state.lastStats : shaped.state?.lastStats) || null,
        statsPanelModel: normalized
      }, shaped);
      shaped.state.statsPanelModel = normalizeHeatmapStatsPanelModel(normalized);
      shaped.updatedAt = Date.now();
    }
    if(context.canUseLiveProjection){
      state.statsPanelModel = normalizeHeatmapStatsPanelModel(normalized);
    }
    return normalized;
  }

  function restoreHeatmapStatsPanelModel(model, session = null, options = {}){
    const context = resolveHeatmapStatsPanelContext(session);
    const shaped = context.owner;
    const normalized = normalizeHeatmapStatsPanelModel(model);
    if(shaped){
      syncHeatmapResultsMirror({
        stats: shaped.results?.stats || (context.canUseLiveProjection ? state.lastStats : shaped.state?.lastStats) || null,
        statsPanelModel: normalized
      }, shaped);
      shaped.state.statsPanelModel = normalizeHeatmapStatsPanelModel(normalized);
      shaped.updatedAt = Date.now();
    }
    if(!context.canUseLiveProjection){
      return false;
    }
    if(!context.target || !heatmapStatsPanelModelHasContent(normalized) || !Shared.statsReporting || typeof Shared.statsReporting.restorePanelModel !== 'function'){
      return false;
    }
    state.statsPanelModel = normalizeHeatmapStatsPanelModel(normalized);
    const reportHost = ensureHeatmapStatsReportHost(shaped);
    const restored = Shared.statsReporting.restorePanelModel(context.target, normalized, {
      ensureReportHost: reportHost ? () => reportHost : undefined,
      clearMainWhenMissing: false,
      scheduleFigureSummary: options.scheduleFigureSummary !== false
    });
    return !!(restored?.restoredMain || restored?.restoredReport || context.target.querySelector?.('.stats-table-card, .stats-report-panel, table'));
  }

  let scheduleDrawHeatmapRaw = () => {};
  let deferredDrawReplayHandle = null;

  function clearHeatmapCommittedRenderRuntime(runtime){
    if(!runtime || typeof runtime !== 'object'){
      return;
    }
    runtime.lastRenderModel = null;
    runtime.lastViewOptions = null;
    runtime.textAspectMetrics = null;
    runtime.labelProjection = null;
    runtime.lastResolvedValueScale = null;
    runtime.titleLayout = null;
    runtime.pendingTitleLayout = null;
    runtime.dataSignature = null;
    runtime.settingsSignature = null;
  }

  function clearCachedRenderState(session = null){
    updateHeatmapRenderRuntime(session || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), runtime => {
      clearHeatmapCommittedRenderRuntime(runtime);
    }, { seedFromActive: true });
    updateHeatmapResultsState(session || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), results => {
      results.stats = null;
    });
    debugLog('Debug: heatmap cached render cleared');
  }

  function invalidateHeatmapTransientRenderState(reason){
    clearHeatmapDeferredDrawReplay();
    updateHeatmapDrawRuntime(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), runtime => {
      runtime.deferredOptions = null;
      runtime.scheduled = false;
      runtime.requestOptions = null;
      runtime.token = (Number(runtime.token) || 0) + 1;
    }, { seedFromActive: true });
    clearCachedRenderState();
    debugLog('Debug: heatmap transient render state invalidated', {
      reason: reason || 'unknown',
      drawToken: state.drawToken
    });
  }

  function invalidateHeatmapViewFamilyRenderState(session = null, reason = 'heatmap-view-family-change'){
    const targetSession = session || getActiveHeatmapSessionForState();
    clearHeatmapDeferredDrawReplay();
    updateHeatmapDrawRuntime(targetSession, runtime => {
      runtime.deferredOptions = null;
      runtime.scheduled = false;
      runtime.requestOptions = null;
      runtime.token = (Number(runtime.token) || 0) + 1;
    }, { seedFromActive: true });
    updateHeatmapRenderRuntime(targetSession, runtime => {
      clearHeatmapCommittedRenderRuntime(runtime);
    }, { seedFromActive: true });
    updateHeatmapResultsState(targetSession, results => {
      results.stats = null;
    });
    debugLog('Debug: heatmap view-family render state invalidated', {
      reason,
      tabId: targetSession?.tabId || null
    });
  }


  function captureHeatmapRenderStateSnapshot(session = null){
    const requested = ensureHeatmapSessionOwnershipShape(session || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }));
    const activeOwner = !!requested && isHeatmapSessionActiveForModuleState(requested);
    const shaped = activeOwner
      ? captureHeatmapSessionStateFromActive(requested, { reason: 'heatmap-render-state-capture' })
      : requested;
    const renderRuntime = shaped?.cache?.renderRuntime || createDefaultHeatmapRenderRuntime({
      lastRenderModel: null,
      lastViewOptions: activeOwner ? state.lastViewOptions : null,
      textAspectMetrics: activeOwner ? state.textAspectMetrics : null,
      labelProjection: activeOwner ? state.svg?.__heatmapLabelProjection || null : null,
      titleLayout: activeOwner ? shaped?.cache?.renderRuntime?.titleLayout || null : null,
      pendingTitleLayout: activeOwner ? shaped?.cache?.renderRuntime?.pendingTitleLayout || null : null,
      lastResolvedValueScale: activeOwner ? state.lastResolvedValueScale : null,
      lastDataShape: activeOwner ? state.lastDataShape : { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: activeOwner ? state.lastAutoDrawEvaluation : null
    });
    return {
      lastRenderModel: cloneSimple(renderRuntime.lastRenderModel),
      lastViewOptions: cloneSimple(renderRuntime.lastViewOptions),
      lastStats: cloneSimple(shaped?.results?.stats || null),
      statsPanelModel: normalizeHeatmapStatsPanelModel(
        shaped?.results?.statsPanelModel || (activeOwner ? captureHeatmapStatsPanelModel(null, shaped) : {})
      ),
      textAspectMetrics: cloneSimple(renderRuntime.textAspectMetrics),
      labelProjection: cloneSimple(renderRuntime.labelProjection),
      lastResolvedValueScale: cloneSimple(renderRuntime.lastResolvedValueScale),
      lastDataShape: cloneSimple(renderRuntime.lastDataShape),
      lastAutoDrawEvaluation: cloneSimple(renderRuntime.lastAutoDrawEvaluation),
      dataSignature: typeof renderRuntime.dataSignature === 'string' ? renderRuntime.dataSignature : null,
      settingsSignature: typeof renderRuntime.settingsSignature === 'string' ? renderRuntime.settingsSignature : null,
      titleLayout: cloneSimple(renderRuntime.titleLayout),
      pendingTitleLayout: cloneSimple(renderRuntime.pendingTitleLayout)
    };
  }

  function restoreHeatmapRenderStateSnapshot(snapshot, session = null){
    const source = snapshot && typeof snapshot === 'object' ? snapshot : null;
    const ownerSession = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(!source || !ownerSession){
      clearCachedRenderState(ownerSession || null);
      return false;
    }
    updateHeatmapRenderRuntime(ownerSession, runtime => {
      runtime.lastRenderModel = cloneSimple(source.lastRenderModel) || null;
      runtime.lastViewOptions = cloneSimple(source.lastViewOptions) || null;
      runtime.textAspectMetrics = cloneSimple(source.textAspectMetrics) || null;
      runtime.labelProjection = cloneSimple(source.labelProjection) || null;
      runtime.lastResolvedValueScale = cloneSimple(source.lastResolvedValueScale) || null;
      runtime.lastDataShape = cloneSimple(source.lastDataShape) || { rows: 0, cols: 0 };
      runtime.lastAutoDrawEvaluation = cloneSimple(source.lastAutoDrawEvaluation) || null;
      runtime.titleLayout = cloneSimple(source.titleLayout) || null;
      runtime.pendingTitleLayout = cloneSimple(source.pendingTitleLayout) || null;
      runtime.dataSignature = typeof source.dataSignature === 'string' ? source.dataSignature : null;
      runtime.settingsSignature = typeof source.settingsSignature === 'string' ? source.settingsSignature : null;
    }, { seedFromActive: true });
    updateHeatmapResultsState(ownerSession, results => {
      results.stats = cloneSimple(source.lastStats) || null;
      results.statsPanelModel = normalizeHeatmapStatsPanelModel(source.statsPanelModel || {});
    });
    if(isHeatmapSessionActiveForModuleState(ownerSession)){
      applyHeatmapSessionStateToActive(ownerSession, { syncUi: false, skipExportRefresh: true });
    }
    debugLog('Debug: heatmap render state restored', {
      tabId: ownerSession.tabId || null,
      hasModel: !!getHeatmapActiveRenderModel(ownerSession),
      hasViewOptions: !!state.lastViewOptions,
      hasStats: !!state.lastStats,
      hasTextAspectMetrics: !!state.textAspectMetrics,
      hasLabelProjection: !!source.labelProjection
    });
    return true;
  }




  function normalizeDrawOptions(options){
    if(!options){
      return {};
    }
    if(typeof options === 'string'){
      return { reason: options };
    }
    if(typeof options === 'object'){
      return sanitizeHeatmapDrawOptions(options);
    }
    return {};
  }

  function mergeHeatmapDrawOptionState(previousOptions, nextOptions, options = {}){
    const previous = normalizeHeatmapQueuedDrawOptions(previousOptions);
    const normalizedNext = normalizeHeatmapQueuedDrawOptions(nextOptions);
    if(!normalizedNext){
      return previous;
    }
    if(!previous){
      return normalizedNext;
    }
    const next = Shared.componentLifecycle?.mergeDrawOptions
      ? Shared.componentLifecycle.mergeDrawOptions(previous, normalizedNext)
      : { ...previous, ...normalizedNext };
    const mergedImpact = resolveHeatmapRenderImpact(next);
    // A queued full/forced redraw must never be downgraded by a later presentation
    // request (for example, a resize racing with a control-driven model switch).
    next.viewOnly = !next.force && isHeatmapPresentationDraw({ renderImpact: mergedImpact });
    if(!Object.prototype.hasOwnProperty.call(normalizedNext, 'reason') && previous.reason){
      const preserveMode = options.preservePreviousReason || 'always';
      if(preserveMode === 'always' || (preserveMode === 'view-only' && next.viewOnly)){
        next.reason = previous.reason;
      }
    }
    return normalizeHeatmapQueuedDrawOptions(next);
  }

  function isHeatmapWorkspaceHidden(){
    const page = getHeatmapNodeById('heatmapPage')
      || state.svg?.closest?.('.workspace-page')
      || null;
    if(!page){
      return false;
    }
    if(page.hidden === true){
      return true;
    }
    if(typeof page.getAttribute === 'function' && page.getAttribute('hidden') !== null){
      return true;
    }
    try{
      const style = typeof global.getComputedStyle === 'function'
        ? global.getComputedStyle(page)
        : null;
      if(style && (style.display === 'none' || style.visibility === 'hidden')){
        return true;
      }
    }catch(err){
      console.error('heatmap workspace visibility check error', err);
    }
    return false;
  }

  function queueHeatmapDeferredDraw(options){
    const opts = normalizeDrawOptions(options);
    const normalizedOpts = opts && typeof opts === 'object' ? sanitizeHeatmapDrawOptions(opts) : {};
    const targetSession = getHeatmapSession(normalizedOpts.tabId || getHeatmapProjectionTabId() || null, {
      tabId: normalizedOpts.tabId || getHeatmapProjectionTabId() || null,
      reason: 'heatmap-deferred-hidden-draw-options'
    }, { create: true }) || getActiveHeatmapSessionForState();
    const runtime = getHeatmapDrawRuntime(targetSession, { seedFromActive: !targetSession });
    const next = mergeHeatmapDrawOptionState(
      runtime?.deferredOptions || null,
      opts && typeof opts === 'object' ? normalizedOpts : null,
      { preservePreviousReason: 'always' }
    );
    updateHeatmapDrawRuntime(targetSession, drawRuntime => {
      drawRuntime.deferredOptions = next;
    });
    return next;
  }

  function clearHeatmapDeferredDrawReplay(session = null){
    const targetSession = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const runtime = getHeatmapDrawRuntime(targetSession, { seedFromActive: !targetSession });
    const handle = runtime?.deferredDrawReplayHandle || ((!targetSession || isHeatmapSessionActiveForModuleState(targetSession)) ? deferredDrawReplayHandle : null) || null;
    if(handle == null){
      return;
    }
    Shared.componentLifecycle?.cancelComponentFrame?.(heatmap, handle);
    if(!targetSession || isHeatmapSessionActiveForModuleState(targetSession)){
      deferredDrawReplayHandle = null;
    }
    updateHeatmapDrawRuntime(targetSession || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), drawRuntime => {
      drawRuntime.deferredDrawReplayHandle = null;
    });
  }

  function scheduleHeatmapDeferredDrawReplay(reason, session = null){
    const flushSession = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const drawOwner = flushSession || getActiveHeatmapSessionForState();
    const initialRuntime = getHeatmapDrawRuntime(drawOwner, { seedFromActive: !drawOwner });
    if(!initialRuntime?.deferredOptions){
      return false;
    }
    const mirrorHandle = handle => {
      updateHeatmapDrawRuntime(drawOwner, runtime => {
        runtime.deferredDrawReplayHandle = handle || null;
      });
      if(!drawOwner || isHeatmapSessionActiveForModuleState(drawOwner)){
        deferredDrawReplayHandle = handle || null;
      }
    };
    clearHeatmapDeferredDrawReplay(drawOwner);
    const flush = () => {
      mirrorHandle(null);
      if(isHeatmapWorkspaceHidden()){
        debugLog('Debug: heatmap queued draw flush deferred - still hidden', { reason: reason || 'visibility-flush' });
        return;
      }
      const flushRuntime = getHeatmapDrawRuntime(drawOwner, { seedFromActive: !drawOwner });
      const queued = cloneSimple(flushRuntime?.deferredOptions || null) || null;
      if(!queued || !Object.keys(queued).length){
        return;
      }
      const replay = sanitizeHeatmapDrawOptions({
        ...queued,
        tabId: queued.tabId || drawOwner?.tabId || getHeatmapProjectionTabId() || null,
        reason: queued.reason || reason || 'queued-draw-flush'
      });
      updateHeatmapDrawRuntime(drawOwner, runtime => {
        runtime.deferredOptions = null;
      });
      debugLog('Debug: heatmap queued draw flush scheduled', {
        reason: reason || 'visibility-flush',
        pendingReason: replay.reason || null,
        viewOnly: !!replay.viewOnly,
        force: !!replay.force,
        tabId: replay.tabId || null
      });
      scheduleHeatmapDrawForSession(drawOwner, replay);
    };
    const firstHandle = scheduleHeatmapAsyncFrame(reason || 'hidden-draw-flush-first-frame', () => {
      const secondHandle = scheduleHeatmapAsyncFrame(reason || 'hidden-draw-flush-second-frame', flush);
      mirrorHandle(secondHandle);
    });
    mirrorHandle(firstHandle);
    return firstHandle != null;
  }

  function updateHeatmapDataShape(shape){
    if(!shape || typeof shape !== 'object'){
      return;
    }
    const rows = Number(shape.rows);
    const cols = Number(shape.cols);
    const normalizedRows = Number.isFinite(rows) ? rows : state.lastDataShape.rows;
    const normalizedCols = Number.isFinite(cols) ? cols : state.lastDataShape.cols;
    if(normalizedRows === state.lastDataShape.rows && normalizedCols === state.lastDataShape.cols){
      return;
    }
    state.lastDataShape = { rows: normalizedRows, cols: normalizedCols };
    updateHeatmapRenderRuntime(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), runtime => {
      runtime.lastDataShape = cloneSimple(state.lastDataShape) || { rows: normalizedRows, cols: normalizedCols };
    }, { seedFromActive: true });
    debugLog('Debug: heatmap data shape updated', { rows: normalizedRows, cols: normalizedCols });
  }

  function evaluateHeatmapDataShape(meta = {}){
    const hot = state.hot;
    const perfStart = nowMs();
    let totalRows = Number(meta?.shape?.rows);
    let totalCols = Number(meta?.shape?.cols);
    let cellEstimate = 0;
    let thresholdExceeded = false;
    const finalize = (result, overrides = {}) => {
      const payload = {
        source: meta?.source || null,
        rows: overrides.rows ?? totalRows,
        cols: overrides.cols ?? totalCols,
        cellEstimate: overrides.cellEstimate ?? cellEstimate,
        thresholdExceeded: overrides.thresholdExceeded ?? thresholdExceeded,
        totalMs: nowMs() - perfStart
      };
      recordHeatmapPerformance('evaluation', payload);
      return result;
    };
    if(!hot){
      return finalize({ liveUpdateEnabled: true, reason: null, thresholdExceeded: false }, {
        rows: Number.isFinite(totalRows) ? totalRows : 0,
        cols: Number.isFinite(totalCols) ? totalCols : 0
      });
    }
    if(!Number.isFinite(totalRows) || totalRows < 0){
      if(typeof hot.countSourceRows === 'function'){
        totalRows = hot.countSourceRows();
      }else if(typeof hot.getSourceData === 'function'){
        const source = hot.getSourceData();
        totalRows = Array.isArray(source) ? source.length : 0;
      }else if(typeof hot.countRows === 'function'){
        totalRows = hot.countRows();
      }else{
        totalRows = state.lastDataShape.rows;
      }
    }
    if(!Number.isFinite(totalCols) || totalCols < 0){
      if(typeof hot.countSourceCols === 'function'){
        totalCols = hot.countSourceCols();
      }else if(typeof hot.getSourceData === 'function'){
        const source = hot.getSourceData();
        const firstRow = Array.isArray(source) && source.length ? source[0] : null;
        totalCols = Array.isArray(firstRow) ? firstRow.length : 0;
      }else if(typeof hot.countCols === 'function'){
        totalCols = hot.countCols();
      }else{
        totalCols = state.lastDataShape.cols;
      }
    }
    if(typeof Shared.hot?.estimateFilledShape === 'function'){
      const filled = Shared.hot.estimateFilledShape(hot);
      if(Number.isFinite(filled?.rows) && filled.rows >= 0 && filled.rows < totalRows){
        totalRows = filled.rows;
      }
      if(Number.isFinite(filled?.cols) && filled.cols >= 0 && filled.cols < totalCols){
        totalCols = filled.cols;
      }
    }
    cellEstimate = Math.max(0, totalRows) * Math.max(1, totalCols);
    thresholdExceeded = totalRows >= HEATMAP_AUTO_DRAW_ROW_THRESHOLD
      || totalCols >= HEATMAP_AUTO_DRAW_COL_THRESHOLD
      || cellEstimate >= HEATMAP_AUTO_DRAW_CELL_THRESHOLD;
    state.lastAutoDrawEvaluation = {
      totalRows,
      totalCols,
      cellEstimate,
      thresholdExceeded,
      totalMs: nowMs() - perfStart
    };
    updateHeatmapRenderRuntime(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), runtime => {
      runtime.lastAutoDrawEvaluation = cloneSimple(state.lastAutoDrawEvaluation) || null;
    }, { seedFromActive: true });
    updateHeatmapDataShape({ rows: totalRows, cols: totalCols });
    debugLog('Debug: heatmap draw evaluation', state.lastAutoDrawEvaluation);
    return finalize({
      liveUpdateEnabled: true,
      reason: thresholdExceeded ? 'threshold-exceeded' : null,
      thresholdExceeded
    });
  }

  function hasHeatmapBodyData(matrix){
    if(!Array.isArray(matrix) || matrix.length < 2){
      return false;
    }
    for(let rowIndex = 1; rowIndex < matrix.length; rowIndex += 1){
      const row = Array.isArray(matrix[rowIndex]) ? matrix[rowIndex] : [];
      for(let colIndex = 1; colIndex < row.length; colIndex += 1){
        if(!isHeatmapMatrixCellEmpty(row[colIndex])){
          return true;
        }
      }
    }
    return false;
  }

  // Graph-type and input-format neutral: defaults must never request a
  // quadratic row-clustering job on a large source table. Explicit user choices
  // remain in the owner's state and are checked again before allocation.
  function resolveHeatmapAutomaticClustering(rows, columns){
    return {
      rows: Number.isInteger(rows) && rows >= 2 && rows <= HEATMAP_MAX_PAIRWISE_ITEMS,
      columns: Number.isInteger(columns) && columns >= 2 && columns <= HEATMAP_MAX_PAIRWISE_ITEMS
    };
  }

  function resolveHeatmapPairwiseWorkload(itemCount, action){
    if(!Number.isSafeInteger(itemCount) || itemCount < 0){
      return { ok: false, message: 'Invalid heatmap dimension.' };
    }
    if(itemCount > HEATMAP_MAX_PAIRWISE_ITEMS){
      const pairs = itemCount * (itemCount - 1) / 2;
      return {
        ok: false,
        message: `${action} requires ${pairs.toLocaleString('en-US')} pairs for ${itemCount.toLocaleString('en-US')} items. `
          + `The supported limit is ${HEATMAP_MAX_PAIRWISE_ITEMS} items. `
          + 'Select correlation between columns, or reduce the number of items before running this analysis.'
      };
    }
    return { ok: true, message: null };
  }

  // Only these fields participate in a source edit. Metrics, linkage and
  // presentation always belong to the current owner, including linked peers.
  function heatmapSourcePolicy(config){
    const { rows, columns } = config.clustering || {};
    const axis = value => ({ enabled: !!value?.enabled, showDendrogram: !!value?.showDendrogram });
    return {
      clustering: { rows: axis(rows), columns: axis(columns) },
      clusterControlsTouched: !!config.clusterControlsTouched,
      clusterDefaultsAutoApplied: !!config.clusterDefaultsAutoApplied,
      showValues: config.showValues !== false,
      showValuesUserOverride: config.showValuesUserOverride !== false
    };
  }

  heatmap.resolveTableSourceDefaults = function resolveHeatmapTableSourceDefaults(payload, { tab, table, source, previousData }){
    const owner = getHeatmapSession(tab.id, { reason: 'heatmap-source-defaults' }, { create: false });
    if((table && (!owner || !heatmapHotBelongsToSession(table, owner))) || owner?.state.suspendAutoClusterDefaults
      || owner?.state.prismDerivedResult || payload.config?.prismDerivedResult) return null;
    // A mounted table can commit immediately after applying presentation to
    // its owner. Linked peers instead supply their prepared payload endpoint.
    const currentConfig = table
      ? { ...owner.state.controls, clusterControlsTouched: owner.state.clusterControlsTouched,
          clusterDefaultsAutoApplied: owner.state.clusterDefaultsAutoApplied }
      : (payload.config || {});
    const before = heatmapSourcePolicy(currentConfig);
    const after = { ...before };
    if(!before.showValuesUserOverride) after.showValues = shouldShowHeatmapValues(payload.data);
    const first = !before.clusterControlsTouched && !before.clusterDefaultsAutoApplied
      && !hasHeatmapBodyData(previousData);
    if((source === 'example-load' || first) && hasHeatmapBodyData(payload.data)){
      const defaults = resolveHeatmapAutomaticClustering(payload.data.length - 1, payload.data[0]?.length || 0);
      const axis = enabled => ({ enabled, showDendrogram: enabled });
      after.clustering = { rows: axis(defaults.rows), columns: axis(defaults.columns) };
      after.clusterControlsTouched = false;
      after.clusterDefaultsAutoApplied = true;
    }
    return after.clustering === before.clustering && after.showValues === before.showValues
      ? null : { before, after };
  };

  heatmap.matchesTableSourceDefaults = function matchesTableSourceDefaults(config, expected, other){
    const current = heatmapSourcePolicy(config);
    if(expected.showValues !== other.showValues && current.showValuesUserOverride !== expected.showValuesUserOverride) return false;
    if(expected.clustering !== other.clustering && current.clusterControlsTouched !== expected.clusterControlsTouched) return false;
    const restored = Shared.undoManager.presentation.replayFields(current, other, expected);
    return JSON.stringify(restored) === JSON.stringify(current);
  };

  heatmap.projectTableSourceDefaults = function projectHeatmapTableSourceDefaults(tab){
    const owner = getHeatmapSession(tab.id, { reason: 'heatmap-source-defaults-committed' }, { create: false });
    if(!owner) return;
    const config = tab.payload.config;
    updateHeatmapClusterState({
      clusterControlsTouched: !!config.clusterControlsTouched,
      clusterDefaultsAutoApplied: !!config.clusterDefaultsAutoApplied
    }, owner);
    const next = { ...getHeatmapControlState(owner), clustering: config.clustering, showValues: config.showValues };
    const active = isHeatmapSessionActiveForModuleState(owner);
    syncHeatmapControlStateToSession(owner, next, { updateMirror: active });
    if(active) applyHeatmapControlStateToDom(next, { session: owner });
  };

  function scheduleDrawHeatmap(options){
    const opts = normalizeDrawOptions(options);
    const resolvedTabId = resolveHeatmapAsyncTabId(opts, state.hot);
    const scheduleOpts = sanitizeHeatmapDrawOptions(resolvedTabId ? { ...opts, tabId: resolvedTabId } : opts);
    const nextReason = scheduleOpts.reason || scheduleOpts.source || 'heatmap-draw';
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('heatmap', { ...scheduleOpts, tabId: scheduleOpts.tabId || null, reason: nextReason })){
      debugLog('Debug: heatmap draw suppressed by lifecycle', { reason: nextReason, tabId: scheduleOpts.tabId || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'heatmap', tabId: scheduleOpts.tabId || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'heatmap-scheduler' } });
      return false;
    }
    if(isHeatmapWorkspaceHidden()){
      const pending = queueHeatmapDeferredDraw(scheduleOpts);
      debugLog('Debug: heatmap draw deferred while hidden', {
        reason: pending?.reason || scheduleOpts.reason || null,
        viewOnly: !!pending?.viewOnly,
        force: !!pending?.force
      });
      return true;
    }
    if(isHeatmapPresentationDraw(scheduleOpts)){
      return typeof scheduleDrawHeatmapRaw === 'function'
        ? scheduleDrawHeatmapRaw(scheduleOpts) !== false
        : false;
    }
    if(scheduleOpts.force){
      if(!scheduleOpts.skipThresholdEvaluation){
        evaluateHeatmapDataShape({ source: scheduleOpts.reason || 'force' });
      }
      return typeof scheduleDrawHeatmapRaw === 'function'
        ? scheduleDrawHeatmapRaw(scheduleOpts) !== false
        : false;
    }
    evaluateHeatmapDataShape({ source: scheduleOpts.reason || 'schedule' });
    return typeof scheduleDrawHeatmapRaw === 'function'
      ? scheduleDrawHeatmapRaw(scheduleOpts) !== false
      : false;
  }

  state.scheduleDraw = (opts) => scheduleDrawHeatmap(opts);

  function attachHeatmapSelectAutoSize(select, label){
    if(!select){ return; }
    if(typeof formControls.attachSelectAutoSize === 'function'){
      formControls.attachSelectAutoSize(select, label || 'heatmap');
      return;
    }
    const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    const watcher = typeof formControls.watchSelectAutoSize === 'function' ? formControls.watchSelectAutoSize : null;
    const autoSizer = typeof formControls.autoSizeSelect === 'function' ? formControls.autoSizeSelect : null;
    const contextLabel = label || 'heatmap';
    try{
      if(watcher){
        watcher(select);
        if(debugEnabled){
          debugLog('Debug: heatmap select auto-size watcher attached', {
            id: select.id || null,
            label: contextLabel
          });
        }
      }else if(autoSizer){
        autoSizer(select);
        if(debugEnabled){
          debugLog('Debug: heatmap select auto-size applied without watcher', {
            id: select.id || null,
            label: contextLabel
          });
        }
      }else if(debugEnabled){
        debugLog('Debug: heatmap select auto-size helper unavailable', {
          id: select.id || null,
          label: contextLabel
        });
      }
    }catch(err){
      if(debugEnabled){
        debugLog('Debug: heatmap select auto-size attach error', {
          id: select.id || null,
          label: contextLabel,
          error: err?.message || String(err)
        });
      }
    }
  }

  const markFontEditable = (node, role, key, ownerTabId = null) => {
    if(!node){ return; }
    const tabId = ownerTabId
      || state.svg?.dataset?.fontTabId
      || getHeatmapProjectionTabId()
      || heatmap.__boundTabId
      || null;
    const payload = { role: role || null, key: key || role || null, tabId, text: node?.textContent || null };
    if(fontControls && typeof fontControls.markText === 'function'){
      fontControls.markText(node, { scopeId: 'heatmap', role, key, tabId });
    } else if(node.dataset){
      node.dataset.fontEditable = '1';
      node.dataset.fontScope = 'heatmap';
      if(tabId){ node.dataset.fontTabId = String(tabId); }
      if(role){ node.dataset.fontRole = role; }
      if(key || role){ node.dataset.fontKey = key || role; }
    }
    if(role && (role === 'cellValue' || role.includes('Tick'))){ return; }
    debugLog('Debug: heatmap font mark applied', payload); // Debug: font tagging summary
  };

  const resolveUniformHeatmapFontSize = (sizes, fallback) => {
    const values = Array.isArray(sizes) ? sizes : [];
    const first = Number(values[0] ?? fallback);
    if(!Number.isFinite(first)){ return null; }
    for(let index = 1; index < values.length; index += 1){
      const value = Number(values[index] ?? fallback);
      if(!Number.isFinite(value) || Math.abs(value - first) > 1e-9){
        return null;
      }
    }
    return first;
  };

  const markDenseHeatmapLabel = (node, role, key, ownerTabId = null) => {
    if(!node){ return; }
    const tabId = ownerTabId
      || state.svg?.dataset?.fontTabId
      || getHeatmapProjectionTabId()
      || heatmap.__boundTabId
      || null;
    if(fontControls && typeof fontControls.markText === 'function'){
      const isRowLabel = role === 'rowLabel';
      fontControls.markText(node, {
        scopeId: 'heatmap',
        role,
        key,
        tabId,
        collection: isRowLabel ? 'rowLabels' : 'columnLabels',
        collectionLabel: isRowLabel ? 'Row labels' : 'Column labels',
        compactContext: true,
        deferRegistration: true
      });
      return;
    }
    if(node.dataset){
      node.dataset.fontEditable = '1';
      node.dataset.fontKey = key || role || '';
    }
  };

  const markDenseHeatmapLabelGroup = (group, role, ownerTabId = null) => {
    if(!group){ return; }
    const tabId = ownerTabId
      || state.svg?.dataset?.fontTabId
      || getHeatmapProjectionTabId()
      || heatmap.__boundTabId
      || null;
    if(group.dataset){
      group.dataset.fontEditable = '1';
      group.dataset.fontScope = 'heatmap';
      group.dataset.fontRole = role;
      if(tabId){ group.dataset.fontTabId = String(tabId); }
    }
    if(fontControls && typeof fontControls.markText === 'function'){
      fontControls.markText(group, {
        scopeId: 'heatmap',
        key: '__graph__',
        tabId
      });
    }
  };


  function $(id){
    return getHeatmapNodeById(id);
  }

  function initHot(){
    if(typeof Shared.hot?.createStandardTable !== 'function'){
      console.error('heatmap initHot missing Shared.hot.createStandardTable');
      return;
    }
    const data = seedHeatmapDefaultHeaderRow(Shared.createEmptyData ? Shared.createEmptyData(DEFAULT_ROWS, DEFAULT_COLS) : []);
    const createHeatmapTable = (container) => {
      let instance = null;
      instance = Shared.hot.createStandardTable(container, { rows: DEFAULT_ROWS, cols: DEFAULT_COLS }, scheduleMeta => {
        if(shouldSkipHeatmapHotSchedule(scheduleMeta)){
          return;
        }
        const tableDrawOptions = sanitizeHeatmapDrawOptions({
          ...(scheduleMeta && typeof scheduleMeta === 'object' ? scheduleMeta : {}),
          reason: scheduleMeta?.source || scheduleMeta?.reason || 'table-change'
        });
        scheduleHeatmapDrawForSession(getHeatmapSessionForHot(instance, tableDrawOptions, { create: false }), tableDrawOptions);
      }, {
        debugLabel: 'heatmap',
        ariaLabel: 'Heatmap input data table',
        data,
        pinFirstColumn: true,
        pinFirstRow: true,
        scheduleOnLoadData: true,
        hotOptions: {
          stretchH: 'all',
          minSpareRows: 5,
          afterChange(changes){
            if(changes){
              syncHeatmapActiveDataViewFromHot(instance, 'afterChange');
            }
          },
          afterLoadData(){
            syncHeatmapActiveDataViewFromHot(instance, 'afterLoadData');
          },
          afterSelectionEnd(){
            activateHeatmapDataToolbar('table-selection');
          },
          afterCreateRow(){
            syncHeatmapActiveDataViewFromHot(instance, 'afterChange');
          },
          afterCreateCol(){
            syncHeatmapActiveDataViewFromHot(instance, 'afterChange');
          },
          afterRemoveRow(){
            syncHeatmapActiveDataViewFromHot(instance, 'afterChange');
          },
          afterRemoveCol(){
            syncHeatmapActiveDataViewFromHot(instance, 'afterChange');
          },
          afterUndo(){
          },
          afterRedo(){
          }
        }
      });
      if(instance){
        instance.__heatmapHostContainer = container || null;
      }
      return instance;
    };
    const patchHeatmapLoadDataPerformance = (hot) => {
      if(!hot || typeof hot.loadData !== 'function' || hot.__heatmapPerfPatched){
        return hot;
      }
      const originalLoadData = hot.loadData;
      hot.loadData = function patchedHeatmapLoadData(){
        const dataset = arguments[0];
        let rows = 0;
        let cols = 0;
        if(Array.isArray(dataset)){
          rows = dataset.length;
          cols = Array.isArray(dataset[0]) ? dataset[0].length : 0;
          updateHeatmapDataShape({ rows, cols });
        }
        const start = nowMs();
        const result = originalLoadData.apply(this, arguments);
        const afterLoad = nowMs();
        evaluateHeatmapDataShape(
          rows || cols
            ? { source: 'load-data', shape: { rows, cols } }
            : { source: 'load-data' }
        );
        const afterEvaluation = nowMs();
        recordHeatmapPerformance('loadData', {
          rows,
          cols,
          totalMs: afterEvaluation - start,
          hotMs: afterLoad - start,
          evaluationMs: afterEvaluation - afterLoad
        });
        return result;
      };
      hot.__heatmapPerfPatched = true;
      return hot;
    };
    const ensureHeatmapHotForActiveTab = () => {
      let wrapper = getHeatmapNodeById('heatmapHotWrapper');
      let baseContainer = getHeatmapNodeById('heatmapHot');
      if(!wrapper){
        wrapper = baseContainer?.parentNode || getHeatmapNodeById('heatmapPage') || global.document?.body || global.document?.documentElement;
      }
      if(!baseContainer){
        baseContainer = document.createElement('div');
        baseContainer.id = 'heatmapHot';
        if(wrapper && !wrapper.contains(baseContainer)){
          wrapper.appendChild(baseContainer);
        }
      }
      if(typeof Shared.hot?.ensureTableForTab !== 'function' || !wrapper || !baseContainer){
        if(!state.hot){
          state.hot = createHeatmapTable(baseContainer);
        }
        if(state.hot){
          const tableTabId = Shared.hot?.resolveTableTabId?.({
            type: 'heatmap',
            component: heatmap,
            wrapper,
            container: baseContainer,
            reason: 'heatmap-ensure-hot'
          }) || null;
          state.hot.__heatmapHostContainer = baseContainer || null;
          state.hot.__heatmapTabId = tableTabId;
          ensureHeatmapDefaultHeaderRow(state.hot);
          ensureHeatmapDataViewsForHot(state.hot, {
            wrapper,
            container: baseContainer
          });
          syncHeatmapActiveDataViewFromHot(state.hot, 'ensure-active-tab');
          global.__LAST_HEATMAP_HOT__ = state.hot;
          patchHeatmapLoadDataPerformance(state.hot);
        }
        return state.hot;
      }
      const entry = Shared.hot.ensureTableForTab({
        type: 'heatmap',
        tabId: Shared.hot.resolveTableTabId({
          type: 'heatmap',
          component: heatmap,
          wrapper,
          container: baseContainer,
          reason: 'heatmap-ensure-hot'
        }),
        wrapper,
        container: baseContainer,
        createInstance: createHeatmapTable
      });
      if(entry?.instance){
        state.hot = entry.instance;
      }
      if(!state.hot && baseContainer){
        state.hot = createHeatmapTable(baseContainer);
      }
      if(state.hot){
        state.hot.__heatmapHostContainer = entry?.container || baseContainer || null;
        state.hot.__heatmapTabId = entry?.tabId || getHeatmapProjectionTabId() || null;
        ensureHeatmapDefaultHeaderRow(state.hot);
        ensureHeatmapDataViewsForHot(state.hot, {
          wrapper,
          container: entry?.container || baseContainer
        });
        syncHeatmapActiveDataViewFromHot(state.hot, 'ensure-active-tab');
        global.__LAST_HEATMAP_HOT__ = state.hot;
        patchHeatmapLoadDataPerformance(state.hot);
      }
      return state.hot;
    };
    state.hot = ensureHeatmapHotForActiveTab();
    state.ensureHotForActiveTab = ensureHeatmapHotForActiveTab;
  }

  function clampDecimals(value){
    const num = Number(value);
    if(!Number.isFinite(num)) return 2;
    return Math.min(6, Math.max(0, Math.round(num)));
  }

  function toNumericPValue(value){
    if(typeof Shared.pValueFormatter?.toNumericValue === 'function'){
      return Shared.pValueFormatter.toNumericValue(value);
    }
    if(value === null || value === undefined || typeof value === 'boolean' || typeof value === 'symbol') return NaN;
    if(typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Number)) return NaN;
    if(typeof value === 'string' && value.trim() === '') return NaN;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : NaN;
  }

  function getHeatmapPValueFormatter(){
    return Shared.pValueFormatter?.format
      || Shared.formatters?.formatPValue
      || Shared.formatPValue
      || null;
  }

  function formatHeatmapPValue(value){
    const scientific = Shared.statsReporting?.getPValueFormatScientific?.({
      target: state.statsEl || $('heatmapStatsContent'),
      tabId: getHeatmapProjectionTabId() || null
    }) === true;
    if(typeof Shared.statsReporting?.formatPValueNumber === 'function'){
      return Shared.statsReporting.formatPValueNumber(value, { scientific });
    }
    const formatter = getHeatmapPValueFormatter();
    if(typeof formatter === 'function'){
      return formatter(value, { scientific, forceScientific: scientific });
    }
    const numeric = toNumericPValue(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1
      ? String(numeric)
      : 'n/a';
  }

  function formatHeatmapPExpression(value, options = {}){
    const reporting = Shared.statsReporting;
    if(reporting && typeof reporting.formatPValueExpression === 'function'){
      return reporting.formatPValueExpression(value, {
        label: options.label || 'p',
        operator: options.operator || '=',
        target: state.statsEl || $('heatmapStatsContent'),
        tabId: getHeatmapProjectionTabId() || null
      });
    }
    const display = String(formatHeatmapPValue(value));
    const match = /^(<=|>=|≤|≥|<|>)\s*(.*)$/.exec(display);
    return match ? `${options.label || 'p'} ${match[1]} ${match[2]}` : `${options.label || 'p'} = ${display}`;
  }

  function getHeatmapCorrelationSymbol(method){
    return String(method || '').trim().toLowerCase() === 'spearman' ? 'rₛ' : 'r';
  }

  function getHeatmapStatsInferenceTabId(){
    return getHeatmapProjectionTabId() || getActiveHeatmapSessionForState()?.tabId || null;
  }

  function getHeatmapSignificanceMethod(){
    const method = String(refs.significanceCorrection?.value || getHeatmapControlState(getActiveHeatmapSessionForState())?.significanceCorrection || 'bh').toLowerCase();
    return ['bh','by','holm','none'].includes(method) ? method : 'bh';
  }

  function getHeatmapInferenceLevel(method = getHeatmapSignificanceMethod()){
    const value = Number(Shared.statsInference?.getComparisonLevel?.({
      tabId: getHeatmapStatsInferenceTabId(),
      method
    }));
    if(Number.isFinite(value) && value > 0 && value < 1){
      return value;
    }
    const semantics = Shared.statsInference?.getMethodSemantics?.(method);
    return semantics?.criterion === 'fdr'
      ? (Shared.statsInference?.DEFAULT_TARGET_FDR || 0.05)
      : (Shared.statsInference?.DEFAULT_ALPHA || 0.05);
  }

  function formatHeatmapInferenceLevelLabel(value){
    const numeric = Number(value);
    if(typeof Shared.statsInference?.formatLevel === 'function'){
      return Shared.statsInference.formatLevel(Number.isFinite(numeric) ? numeric : 0.05);
    }
    return Number.isFinite(numeric) ? String(numeric) : '0.05';
  }

  const bindHeatmapControlHandler = Shared.componentLifecycle.createOwnerControlBinder({
    componentKey: 'heatmap',
    resolveOwner: (event, meta) => getHeatmapCallbackOwner({
      event,
      target: meta?.target,
      reason: meta?.reason
    }),
    isOwnerActive: isHeatmapCallbackOwnerActive
  });

  function getCheckedRadioValue(name){
    const checked = queryHeatmapRoot(`input[name="${name}"]:checked`);
    if(checked){
      debugLog('Debug: heatmap radio value read', { name, value: checked.value });
      return checked.value;
    }
    debugLog('Debug: heatmap radio value missing', { name });
    return null;
  }

  function syncHeatmapAspectLockPolicy(options = {}){
    const tabId = String(options.tabId || getHeatmapProjectionTabId() || '').trim() || null;
    const session = getHeatmapSession(tabId, {
      tabId,
      reason: options.reason || 'heatmap-aspect-policy'
    }, { create: false });
    if(!session || !isHeatmapSessionActiveForModuleState(session)){
      return false;
    }
    const controls = getHeatmapControlState(session, { syncFromDom: false, updateMirror: false });
    const view = String(options.view || controls?.view || 'corr-columns');
    const isCorrelation = view.startsWith('corr');
    const svgBox = options.svgBox
      || session?.refs?.svgBox
      || state.layout?.elements?.svgBox
      || state.svgBox
      || null;
    if(!svgBox?.dataset){
      return false;
    }
    const controlsHost = Shared.resizer?.getGraphControlsHost?.({ svgBox }) || svgBox;
    const checkbox = controlsHost.querySelector?.('.resizer-aspect-checkbox') || null;
    const api = svgBox.__sharedResizableBoxApi || null;
    const forceUnlock = options.forceUnlock === true && !isCorrelation;
    const previousDisabled = !!checkbox?.disabled;
    const previousToken = String(svgBox.dataset.resizerAspectLocked || '');
    const currentLocked = typeof api?.getState === 'function'
      ? api.getState()?.aspectLocked === true
      : isSvgBoxAspectLocked(svgBox);
    const desiredLocked = isCorrelation ? true : (forceUnlock ? false : currentLocked);

    if(typeof api?.setAspectLocked === 'function' && currentLocked !== desiredLocked){
      api.setAspectLocked(desiredLocked, {
        reason: options.reason || 'heatmap-aspect-policy',
        preserveGeometry: true
      });
    }
    if(typeof Shared.aspectLock?.apply === 'function'){
      Shared.aspectLock.apply(svgBox.dataset, desiredLocked, { syncGraph: true });
    }else{
      const token = desiredLocked ? 'true' : 'false';
      svgBox.dataset.resizerAspectLocked = token;
      svgBox.dataset.graphAspectLocked = token;
      svgBox.dataset.aspectLocked = token;
    }
    if(checkbox){
      checkbox.checked = desiredLocked;
      checkbox.disabled = isCorrelation;
    }
    applySvgBoxAspect(svgBox, { locked: desiredLocked });
    return currentLocked !== desiredLocked
      || previousToken !== (desiredLocked ? 'true' : 'false')
      || previousDisabled !== isCorrelation;
  }

  function initControls(){
    refs.view = $('heatmapView');
    refs.method = $('heatmapMethod');
    refs.absValues = $('heatmapAbsValues');
    refs.maskLower = $('heatmapMaskLower');
    refs.showValues = $('heatmapShowValues');
    refs.showSignificance = $('heatmapShowSignificance');
    refs.correlationConfidenceLevel = $('heatmapCorrelationConfidenceLevel');
    refs.significanceDisplay = $('heatmapSignificanceDisplay');
    refs.significanceCorrection = $('heatmapSignificanceCorrection');
    refs.decimals = $('heatmapDecimals');
    refs.cellSize = $('heatmapCellSize');
    refs.cellSizeVal = $('heatmapCellSizeVal');
    refs.matrixExtent = $('heatmapMatrixExtent');
    refs.proportions = $('heatmapProportions');
    refs.rowLabels = $('heatmapRowLabelSide');
    refs.rowAxisTitle = $('heatmapRowAxisTitle');
    refs.columnLabels = $('heatmapColumnLabelSide');
    refs.columnRotation = $('heatmapColumnLabelRotation');
    refs.cellGrid = $('heatmapCellGrid');
    refs.missingMarker = $('heatmapMissingMarker');
    refs.matrixBorder = $('heatmapMatrixBorder');
    refs.colorBarWidthPx = $('heatmapColorBarWidth');
    refs.colorBarGapPx = $('heatmapColorBarGap');
    refs.colorBarTickPx = $('heatmapColorBarTickLength');
    refs.colorBarTickCount = $('heatmapColorBarTickCount');
    for(const [key,unit,min] of [['matrixExtent','pt',1],['colorBarWidthPx','px',1],
      ['colorBarGapPx','px',0],['colorBarTickPx','px',0]]){
      if(refs[key]) chartStyle.dimensionField.configure(refs[key],{unit,min,help:refs[key].closest('label')?.title});
    }
    refs.fontSize = $('heatmapFontSize');
    refs.fontSizeVal = $('heatmapFontSizeVal');
    refs.filterPresentEnable = $('heatmapFilterPresentEnable');
    refs.filterPresentValue = $('heatmapFilterPresentValue');
    refs.filterSdEnable = $('heatmapFilterSdEnable');
    refs.filterSdValue = $('heatmapFilterSdValue');
    refs.filterAbsEnable = $('heatmapFilterAbsEnable');
    refs.filterAbsCount = $('heatmapFilterAbsCount');
    refs.filterAbsValue = $('heatmapFilterAbsValue');
    refs.filterRangeEnable = $('heatmapFilterRangeEnable');
    refs.filterRangeValue = $('heatmapFilterRangeValue');
    refs.logTransform = $('heatmapLogTransform');
    refs.centerGenes = $('heatmapCenterGenes');
    refs.centerArrays = $('heatmapCenterArrays');
    refs.normalizeGenes = $('heatmapNormalizeGenes');
    refs.normalizeArrays = $('heatmapNormalizeArrays');
    refs.clusterGenes = $('heatmapClusterGenes');
    refs.clusterArrays = $('heatmapClusterArrays');
    refs.genesMetric = $('heatmapGenesMetric');
    refs.arraysMetric = $('heatmapArraysMetric');
    refs.linkage = $('heatmapLinkage');
    const heatmapAutoSizeTargets=[
      refs.view,
      refs.method,
      refs.significanceDisplay,
      refs.genesMetric,
      refs.arraysMetric,
      refs.linkage
    ];
    heatmapAutoSizeTargets.filter(Boolean).forEach(select=>{
      attachHeatmapSelectAutoSize(select, 'heatmap');
    });
    refs.showRowDendrogram = $('heatmapShowRowDendrogram');
    refs.showColumnDendrogram = $('heatmapShowColumnDendrogram');
    state.statsEl = $('heatmapStatsContent');
    ensureHeatmapStatsReportHost();

    if(refs.cellSizeVal && refs.cellSize){
      refs.cellSizeVal.textContent = refs.cellSize.value;
    }
    if(refs.fontSize?.dataset){
      refs.fontSize.dataset.fontBasePt = String(refs.fontSize.value);
      debugLog('Debug: heatmap font size base initialized', { value: refs.fontSize.value });
    }
    chartStyle.renderFontSizeLabel({
      element: refs.fontSizeVal,
      pt: Number(refs.fontSize?.value || DEFAULT_HEATMAP_FONT_SIZE_PT),
      input: refs.fontSize,
      manual: true
    });
    state.legendHeightMode = normalizeHeatmapLegendHeightMode(state.legendHeightMode);
    syncHeatmapPaletteInputs(resolveHeatmapRoot());

    const syncControlsBeforeSchedule = () => {
      const owner = getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' });
      syncHeatmapControlStateToSession(owner, captureHeatmapControlStateFromDom());
      return owner;
    };
    const persistUserControls = (owner, reason) => {
      const sessionApi = global.Main?.session || null;
      if(owner?.tabId && typeof sessionApi?.persistUserModifiedTabState === 'function'){
        sessionApi.persistUserModifiedTabState(owner.tabId, {
          reason: reason || 'heatmap-user-control-change'
        });
      }
    };
    const schedule = (renderImpact = 'analysis') => {
      if(state.suspendControlSchedule){
        return;
      }
      const owner = syncControlsBeforeSchedule();
      persistUserControls(owner, 'heatmap-user-control-change');
      scheduleActiveHeatmapDraw({ renderImpact, reason: 'user-control-change', userInitiated: true });
    };
    const scheduleViewOnly = (reason, renderImpact = 'layout') => {
      if(state.suspendControlSchedule){
        return;
      }
      const owner = syncControlsBeforeSchedule();
      persistUserControls(owner, reason || 'heatmap-user-view-change');
      scheduleActiveHeatmapDraw({
        renderImpact,
        reason: reason || 'user-view-only-change',
        userInitiated: true
      });
    };
    const materialize = reason => {
      if(state.suspendControlSchedule || state.suspendDataViewMaterialization){
        return false;
      }
      syncControlsBeforeSchedule();
      return materializeHeatmapSelectionToDataView(reason);
    };

    const statsInferenceHost = $('heatmapStatsInferenceControls');
    if(statsInferenceHost && typeof Shared.statsInference?.mountControls === 'function'){
      Shared.statsInference.mountControls(statsInferenceHost, {
        tabId: () => getHeatmapStatsInferenceTabId(),
        method: () => getHeatmapSignificanceMethod(),
        includeOverall: false,
        includeComparisons: () => String(refs.view?.value || '').startsWith('corr')
        && !!refs.showSignificance?.checked
        && !getHeatmapControlState(getHeatmapProjectionSession())?.computeInference,
        compact: true,
        source: 'heatmap-stats-inference',
        onChange: ({ key }) => scheduleViewOnly(`stats-inference-${key}-change`, 'paint')
      });
    }

    const updateViewControlState = ({ previousView = null } = {}) => {
      const view = refs.view?.value || 'corr-columns';
      const isCorrelation = view.startsWith('corr');
      projectHeatmapProportions(view);
      const isCorrelationColumns = view === 'corr-columns';
      const isCorrelationRows = view === 'corr-rows';
      // Only a user view change leaves a correlation family. Projecting
      // an existing Data-values owner must preserve its saved lock choice.
      const enteringDataValues = !isCorrelation && String(previousView || '').startsWith('corr');
      Shared.statsInference?.refreshMountedControls?.(getHeatmapStatsInferenceTabId());
      const correlationOnlyRows = resolveHeatmapRoot()?.querySelectorAll?.('.heatmap-correlation-only') || [];
      correlationOnlyRows.forEach(row => {
        if(row){
          row.hidden = !isCorrelation;
        }
      });
      if(refs.method){
        refs.method.disabled = !isCorrelation;
      }
      if(refs.absValues){
        refs.absValues.disabled = !isCorrelation;
        if(!isCorrelation){
          refs.absValues.checked = false;
        }
      }
      if(refs.maskLower){
        refs.maskLower.disabled = !isCorrelation;
        if(!isCorrelation){
          refs.maskLower.checked = false;
        }
      }
      if(refs.showValues){
        refs.showValues.disabled = false;
      }
      const significanceEnabled = !!refs.showSignificance?.checked;
      const showInferenceControls = isCorrelation && significanceEnabled;
      if(refs.correlationConfidenceLevel){
        const ownerControls = getHeatmapControlState(getHeatmapProjectionSession());
        const visible = isCorrelation && (significanceEnabled || ownerControls.computeInference);
        refs.correlationConfidenceLevel.disabled = !visible;
        const field = refs.correlationConfidenceLevel.closest('label');
        if(field) field.hidden = !visible;
      }
      if(refs.showSignificance){
        refs.showSignificance.disabled = !isCorrelation;
      }
      if(refs.significanceCorrection){
        refs.significanceCorrection.disabled = !isCorrelation;
        const field = refs.significanceCorrection.closest?.('label');
        if(field){ field.hidden = !showInferenceControls; }
      }
      if(refs.significanceDisplay){
        refs.significanceDisplay.disabled = !isCorrelation || !significanceEnabled;
        const numericOption = refs.significanceDisplay.querySelector('option[value="pvalue"]');
        if(numericOption){
          numericOption.disabled = !!refs.showValues?.checked;
          numericOption.textContent = numericOption.disabled ? 'p / adjusted p (values hidden)' : 'p / adjusted p';
        }
        const field = refs.significanceDisplay.closest?.('label');
        if(field){ field.hidden = !showInferenceControls; }
      }

      projectHeatmapClusteringControls(captureHeatmapControlStateFromDom());

      // Correlation views force the shared resizer lock. Data-values view keeps the
      // user's lock choice, except for the existing one-time unlock when leaving a
      // correlation family. One policy owns checkbox, resizer runtime, and dataset aliases.
      try{
        syncHeatmapAspectLockPolicy({
          tabId: getHeatmapProjectionTabId() || null,
          svgBox: state.svgBox || state.layout?.elements?.svgBox || null,
          view,
          forceUnlock: enteringDataValues,
          reason: 'heatmap-view-control-state'
        });
        if(refs.showValues && enteringDataValues){
          refs.showValues.checked = false;
        }
      }catch(err){
        debugLog('Debug: heatmap updateViewControlState aspect toggle error', err?.message || err);
      }
      debugLog('Debug: heatmap view state updated', {
        view,
        isCorrelation,
        enteringDataValues,
        hideRowClustering: isCorrelationColumns,
        hideColumnClustering: isCorrelationRows,
        hideRowDendrogram: isCorrelationColumns,
        hideColumnDendrogram: isCorrelationRows
      });
      syncHeatmapPaletteInputs(resolveHeatmapRoot());
    };

    const registerFilter = (enableEl, valueEls = []) => {
      if(!enableEl) return;
      const toggle = () => {
        const disabled = !enableEl.checked;
        valueEls.forEach(el => {
          if(!el) return;
          el.disabled = disabled;
          el.classList.toggle('disabled', disabled);
        });
      };
      bindHeatmapControlHandler(enableEl, 'change', `filter-toggle-${enableEl.id || 'unknown'}`, () => {
        toggle();
        debugLog('Debug: heatmap filter toggled', { id: enableEl.id, enabled: enableEl.checked });
        if(materialize(`filter-toggle-${enableEl.id}`)){
          return;
        }
        schedule();
      });
      valueEls.forEach(el => {
        bindHeatmapControlHandler(el, 'input', `filter-value-${el?.id || 'unknown'}`, () => {
          debugLog('Debug: heatmap filter value changed', { id: el.id, value: el.value });
          syncControlsBeforeSchedule();
          if(!materialize(`filter-value-${el.id}`)){
            schedule();
          }
        });
        bindHeatmapControlHandler(el, 'change', `filter-commit-${el?.id || 'unknown'}`, () => {
          if(enableEl.checked){
            materialize(`filter-value-${el.id}`);
          }
        });
      });
      toggle();
    };

    const registerCenter = (checkbox, radioName) => {
      if(!checkbox) return;
      const radios = Array.from(resolveHeatmapRoot()?.querySelectorAll?.(`input[name="${radioName}"]`) || []);
      const toggle = () => {
        const disabled = !checkbox.checked;
        radios.forEach(radio => {
          radio.disabled = disabled;
        });
      };
      bindHeatmapControlHandler(checkbox, 'change', `center-toggle-${checkbox.id || radioName}`, () => {
        toggle();
        debugLog('Debug: heatmap center toggle', { id: checkbox.id, enabled: checkbox.checked });
        if(materialize(`center-toggle-${checkbox.id}`)){
          return;
        }
        schedule();
      });
      radios.forEach(radio => {
        bindHeatmapControlHandler(radio, 'change', `center-mode-${radioName}`, () => {
          debugLog('Debug: heatmap center mode changed', { name: radioName, value: radio.value });
          if(materialize(`center-mode-${radioName}`)){
            return;
          }
          schedule();
        });
      });
      toggle();
    };

    const registerCluster = (checkbox, select, dendrogramToggle) => {
      if(!checkbox) return;
      const update = () => {
        const enabled = checkbox.checked;
        if(select){ select.disabled = !enabled; }
        if(dendrogramToggle){ dendrogramToggle.disabled = !enabled; }
      };
      bindHeatmapControlHandler(checkbox, 'change', `cluster-toggle-${checkbox.id || 'unknown'}`, () => {
        if(!state.suspendControlSchedule){
          updateHeatmapClusterState({ clusterControlsTouched: true });
        }
        update();
        updateViewControlState();
        debugLog('Debug: heatmap cluster toggle', { id: checkbox.id, enabled: checkbox.checked });
        schedule();
      });
      bindHeatmapControlHandler(select, 'change', `cluster-select-${select?.id || 'unknown'}`, () => {
        if(!state.suspendControlSchedule){
          updateHeatmapClusterState({ clusterControlsTouched: true });
        }
        updateViewControlState();
        debugLog('Debug: heatmap cluster metric change', { id: select.id, value: select.value });
        schedule();
      });
      bindHeatmapControlHandler(dendrogramToggle, 'change', `dendrogram-toggle-${dendrogramToggle?.id || 'unknown'}`, () => {
        if(!state.suspendControlSchedule){
          updateHeatmapClusterState({ clusterControlsTouched: true });
        }
        updateViewControlState();
        debugLog('Debug: heatmap dendrogram toggle', { id: dendrogramToggle.id, checked: dendrogramToggle.checked });
        schedule();
      });
      update();
    };

    bindHeatmapControlHandler(refs.view, 'change', 'view-change', (_event, owner) => {
      const ownerSession = owner?.session || getActiveHeatmapSessionForState();
      const previousModelType = getHeatmapRenderRuntime(ownerSession, { seedFromActive: false })?.lastRenderModel?.type || null;
      if(state.suspendControlSchedule){
        updateViewControlState();
        return;
      }
      const previousView = getHeatmapControlState(ownerSession, { syncFromDom: false, updateMirror: false })?.view;
      updateViewControlState({ previousView });
      const controls = syncHeatmapControlStateToSession(ownerSession, captureHeatmapControlStateFromDom());
      if(ownerSession.state.palette?.valueRamp) Shared.colorSchemes.refreshActiveTabVisuals('heatmap-legacy-view');
      const nextModelType = controls.view === 'values' ? 'values' : 'correlation';
      if(previousModelType && previousModelType !== nextModelType){
        invalidateHeatmapViewFamilyRenderState(ownerSession, 'user-view-change-family-switch');
      }
      debugLog('Debug: heatmap view changed', {
        value: refs.view.value,
        previousModelType,
        nextModelType,
        tabId: ownerSession?.tabId || null
      });
      state.ensureHotForActiveTab?.();
      updateHeatmapDrawRuntime(ownerSession, runtime => {
        runtime.deferredOptions = null;
        runtime.token = (Number(runtime.token) || 0) + 1;
      }, { seedFromActive: false });
      persistUserControls(ownerSession, 'heatmap-user-view-change');
      scheduleHeatmapDrawForSession(ownerSession, Shared.componentLifecycle.createStructuralDrawOptions('user-view-change', {
        tabId: ownerSession?.tabId || getHeatmapActiveTabId() || undefined,
        userInitiated: true
      }));
    });
    bindHeatmapControlHandler(refs.method, 'change', 'method-change', () => {
      debugLog('Debug: heatmap method changed', { value: refs.method.value });
      schedule();
    });
    bindHeatmapControlHandler(refs.logTransform, 'change', 'log-transform', () => {
      const enabling = !!refs.logTransform.checked;
      if(enabling){
        const raw = collectTableData();
        if(raw && raw.matrix){
          let hasZeros = false;
          let hasNegatives = false;
          for(let i = 0; i < raw.matrix.length && !hasNegatives; i += 1){
            for(let j = 0; j < raw.matrix[i].length && !hasNegatives; j += 1){
              const value = raw.matrix[i][j];
              if(Number.isFinite(value)){
                if(value < 0){
                  hasNegatives = true;
                }else if(value === 0){
                  hasZeros = true;
                }
              }
            }
          }
          if(hasZeros && !hasNegatives){
            const useLogPlusOne = global.confirm('Your data contains zero values. Would you like to add +1 to all values before log transform?\n\nThis will compute log2(x+1) instead of log2(x).');
            if(useLogPlusOne){
              state.logPlusOne = true;
              debugLog('Debug: heatmap log+1 enabled by user confirmation');
            }else{
              refs.logTransform.checked = false;
              state.logPlusOne = false;
              debugLog('Debug: heatmap log transform cancelled by user');
              return;
            }
          }else{
            state.logPlusOne = false;
          }
        }
      }else{
        state.logPlusOne = false;
      }
      debugLog('Debug: heatmap logTransform changed', { id: refs.logTransform.id, checked: refs.logTransform.checked, logPlusOne: state.logPlusOne });
      syncControlsBeforeSchedule();
      if(materialize('log-transform')){
        return;
      }
      schedule();
    });
    [refs.normalizeGenes, refs.normalizeArrays].forEach(el => {
      bindHeatmapControlHandler(el, 'change', `normalize-toggle-${el?.id || 'unknown'}`, () => {
        debugLog('Debug: heatmap toggle changed', { id: el.id, checked: el.checked });
        if(materialize(`normalize-toggle-${el.id}`)){
          return;
        }
        schedule();
      });
    });
    [refs.showRowDendrogram, refs.showColumnDendrogram].forEach(el => {
      bindHeatmapControlHandler(el, 'change', `dendrogram-toggle-${el?.id || 'unknown'}`, () => {
        if(!state.suspendControlSchedule){
          updateHeatmapClusterState({ clusterControlsTouched: true });
        }
        debugLog('Debug: heatmap toggle changed', { id: el.id, checked: el.checked });
        schedule();
      });
    });
    [refs.absValues, refs.maskLower, refs.showValues, refs.showSignificance].forEach(el => {
      bindHeatmapControlHandler(el, 'change', `view-toggle-${el?.id || 'unknown'}`, () => {
        if(el === refs.showValues && !state.suspendControlSchedule){
          const owner = getHeatmapProjectionSession({ reason: 'heatmap-show-values-user-toggle' });
          const controls = getHeatmapControlState(owner);
          syncHeatmapControlStateToSession(owner, {
            ...controls,
            showValues: !!refs.showValues.checked,
            showValuesUserOverride: true
          });
        }
        updateViewControlState();
        debugLog('Debug: heatmap view toggle changed', { id: el.id, checked: el.checked });
        if(el === refs.showSignificance && el.checked){
          schedule();
        }else{
          scheduleViewOnly(`toggle-${el?.id || 'unknown'}`, 'paint');
        }
      });
    });
    bindHeatmapControlHandler(refs.correlationConfidenceLevel, 'change', 'correlation-confidence-level', () => {
      schedule();
    });
    bindHeatmapControlHandler(refs.significanceCorrection, 'change', 'significance-correction', () => {
      updateViewControlState();
      debugLog('Debug: heatmap significance correction changed', { value: refs.significanceCorrection?.value || null });
      schedule();
    });
    bindHeatmapControlHandler(refs.significanceDisplay, 'change', 'significance-display', () => {
      updateViewControlState();
      debugLog('Debug: heatmap significance display changed', { value: refs.significanceDisplay?.value || null });
      scheduleViewOnly('significance-display', 'paint');
    });
    bindHeatmapControlHandler(refs.decimals, 'input', 'decimals', () => {
      if(refs.decimals){
        refs.decimals.value = String(clampDecimals(refs.decimals.value));
        debugLog('Debug: heatmap decimals changed', { value: refs.decimals.value });
      }
      scheduleViewOnly('decimals', 'layout');
    });
    bindHeatmapControlHandler(refs.cellSize, 'input', 'cell-size', () => {
      if(refs.cellSizeVal && refs.cellSize){
        refs.cellSizeVal.textContent = refs.cellSize.value;
      }
      debugLog('Debug: heatmap cell size changed', { value: refs.cellSize?.value });
      scheduleViewOnly('cell-size', 'layout');
    });
    bindHeatmapControlHandler(refs.matrixExtent, 'change', 'matrix-extent', () => {
      const field = chartStyle.dimensionField.read(refs.matrixExtent);
      if(field.valid && commitHeatmapMatrixAppearance('matrixExtentPt', field.value)) return;
      const owner = getHeatmapProjectionSession();
      if(owner) chartStyle.dimensionField.project(refs.matrixExtent, {authored:owner.state.controls.matrixExtentPt});
    });
    for(const key of Object.keys(HEATMAP_MATRIX_APPEARANCE_DEFAULTS)){
      if(key === 'preservedRatio') continue;
      bindHeatmapControlHandler(refs[key], 'change', key, () => {
        const input = refs[key];
        const field = input.type === 'number' ? chartStyle.dimensionField.read(input) : null;
        if(!input.validity.valid || (field && !field.valid)){
          projectHeatmapMatrixAppearanceControls(getHeatmapControlState(getHeatmapProjectionSession()).matrixAppearance);
          return;
        }
        commitHeatmapMatrixAppearance(key, field ? field.value : input.type === 'checkbox' ? input.checked : input.value);
      });
    }
    bindHeatmapControlHandler(refs.rowAxisTitle, 'change', 'row-axis-title', () => {
      commitHeatmapRowAxisTitle(refs.rowAxisTitle?.value || '');
    });
    bindHeatmapControlHandler(refs.fontSize, 'input', 'font-size', () => {
      if(refs.fontSize){
        if(refs.fontSize.dataset){
          refs.fontSize.dataset.fontBasePt = String(refs.fontSize.value);
        }
        chartStyle.renderFontSizeLabel({ element: refs.fontSizeVal, pt: Number(refs.fontSize.value), input: refs.fontSize, manual: true });
        debugLog('Debug: heatmap font size changed', { value: refs.fontSize.value });
      }
      scheduleViewOnly('font-size', 'layout');
    });

    registerFilter(refs.filterPresentEnable, [refs.filterPresentValue]);
    registerFilter(refs.filterSdEnable, [refs.filterSdValue]);
    registerFilter(refs.filterAbsEnable, [refs.filterAbsCount, refs.filterAbsValue]);
    registerFilter(refs.filterRangeEnable, [refs.filterRangeValue]);
    registerCenter(refs.centerGenes, 'heatmapCenterGenesMode');
    registerCenter(refs.centerArrays, 'heatmapCenterArraysMode');
    registerCluster(refs.clusterGenes, refs.genesMetric, refs.showRowDendrogram);
    registerCluster(refs.clusterArrays, refs.arraysMetric, refs.showColumnDendrogram);
    bindHeatmapControlHandler(refs.linkage, 'change', 'linkage', () => {
      debugLog('Debug: heatmap linkage method changed', { value: refs.linkage.value });
      schedule();
    });

    const loadExampleData = () => {
      if(global.Main?.session?.canLoadExampleForTab?.(getHeatmapProjectionTabId()) === false) return;
      const exampleRecord = Shared.exampleDatasets?.get?.('heatmap');
      const example = exampleRecord?.data;
      if(!Array.isArray(example)){
        console.warn('heatmap example load skipped: biomedical example registry unavailable');
        return;
      }
      markHeatmapOverlayPending('example-data');
      if(!replaceHeatmapDataset(example, {
        reason: 'example-load',
        loadOptions: {
        source: 'example-load',
        recordUndo: true,
        undoLabel: 'table:heatmap:example-load'
        }
      })){
        return;
      }
      Shared.exampleDatasets?.applyNotesState?.(notesState, exampleRecord);
      syncHeatmapNotesStateToSession(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), notesState);
      captureHeatmapSessionStateFromActive(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), {
        reason: 'heatmap-example-load'
      });
      Shared.colorSchemes?.applyToActiveTab?.('heatmap', Shared.colorSchemes?.getDefaultSchemeId?.('heatmap') || 'normal', { resetQuantitative: true });
      debugLog('heatmap example loaded');
    };
    bindHeatmapControlHandler($('heatmapLoadExample'), 'click', 'load-example', loadExampleData);

    const importBtn = $('heatmapImport');
    const fileInput = $('heatmapFile');
    const openImportPicker = () => {
      if(fileInput){
        fileInput.value = '';
        fileInput.click();
      }
    };
    heatmap.__desktopCommandActions = {
      loadExampleData: () => {
        loadExampleData();
        return { status: 'handled' };
      },
      importData: () => {
        if(!fileInput || typeof fileInput.click !== 'function'){
          return { status: 'skipped', reason: 'component-command-unavailable' };
        }
        openImportPicker();
        return { status: 'sent' };
      }
    };
    bindHeatmapControlHandler(importBtn, 'click', 'import-table', openImportPicker);
    bindHeatmapControlHandler(fileInput, 'change', 'import-file', async () => {
      const tableImport = Shared.tableImport;
      if(!tableImport || typeof tableImport.openFile !== 'function'){
        console.warn('heatmap import skipped - Shared.tableImport.openFile unavailable');
        return;
      }
      const importOwnerTabId = String(state.hot?.__heatmapTabId || getHeatmapProjectionTabId() || '').trim() || null;
      try{
        await tableImport.openFile(fileInput, {
          hot: state.hot,
          minCols: 2,
          minRows: DEFAULT_ROWS,
          scheduleDraw: (meta = {}) => {
            const tabId = meta.tabId || importOwnerTabId;
            markHeatmapOverlayPending({ reason: 'file-import', tabId });
            scheduleActiveHeatmapDraw({
              ...meta,
              tabId,
              force: true,
              renderImpact: 'structural',
              reason: 'import-load',
              skipThresholdEvaluation: true
            });
          },
          debugLabel: 'heatmap',
          componentKey: 'heatmap',
          onBeforeCompleted: (result, meta = {}) => {
            if(!result?.prismHeatmapPresentation) return;
            const tabId = String(meta.tabId || importOwnerTabId || '');
            const owner = getHeatmapSession(tabId, {
              tabId, reason: 'prism-derived-heatmap-import'
            }, { create: false });
            if(!owner || !isHeatmapSessionActiveForModuleState(owner)) return;
            // The importer captured a content-derived identity from the raw
            // observations. Never substitute the owner's temporary HOT revision;
            // that would invalidate correct results on reopening a .graph file.
            applyConfig({ ...getConfig(owner), ...result.prismHeatmapPresentation,
              ...(result.prismAnalysisProvenance ? { prismDerivedResult: result.prismAnalysisProvenance } : {}) }, { session: owner });
          },
          onProcessed: info => debugLog('heatmap data imported', info),
          onCompleted: (_result, meta = {}) => {
            const renderReason = 'import-load';
            const tabId = meta.tabId || importOwnerTabId;
            markHeatmapOverlayPending({ reason: renderReason, tabId });
            forceHeatmapOverlay({ reason: renderReason, tabId }, { message: 'Rendering heatmap...' });
            // resolve after draw completes
          },
          onOwnerInactive: (result, meta) => {
            if(!result?.prismHeatmapPresentation) return null;
            // Shared lifecycle writes through to the original inactive tab,
            // never whichever Heatmap tab happens to be projected now.
            return { payloadPatch: { config: {
              ...result.prismHeatmapPresentation,
              ...(result.prismAnalysisProvenance ? { prismDerivedResult: result.prismAnalysisProvenance } : {})
            } } };
          }
        });
      }catch(err){
        console.error('heatmap import failed', err);
      }
    });
    refreshHeatmapExportControls();

    if(typeof global.addEventListener === 'function'){
      global.addEventListener('stats:pvalue-format-change', event => {
        const targetId = event?.detail?.targetId || null;
        const eventTabId = event?.detail?.tabId || null;
        if(targetId && targetId !== 'heatmapStatsContent' && targetId !== 'heatmapStats'){
          return;
        }
        const drawOptions = {
          renderImpact: 'layout',
          reason: 'stats-pvalue-format',
          ...(eventTabId ? { tabId: eventTabId } : {})
        };
        if(eventTabId){
          const targetSession = getHeatmapSession(eventTabId, {
            tabId: eventTabId,
            reason: 'stats-pvalue-format'
          }, { create: false });
          if(!targetSession){
            debugLog('Debug: heatmap p-value event skipped (owner session missing)', { tabId: eventTabId });
            return;
          }
          scheduleHeatmapDrawForSession(targetSession, drawOptions);
          return;
        }
        scheduleActiveHeatmapDraw(drawOptions);
      });
    }

    const owner = getHeatmapProjectionSession({ reason: 'heatmap-init-controls' });
    if(owner){
      applyHeatmapControlStateToDom(getHeatmapControlState(owner), { session: owner });
    }
    updateViewControlState();
  }

  function cloneMatrix(matrix){
    return Array.isArray(matrix) ? matrix.map(row => row.slice()) : [];
  }

  function cloneHeatmapDataViewsPayload(payload){
    if(!payload || typeof payload !== 'object'){
      return null;
    }
    const cloned = cloneSimple(payload);
    return cloned && typeof cloned === 'object' ? cloned : null;
  }

  function parseHeatmapInputData(data, contextLabel, inputRoles = {}){
    const parsed=Shared.heatmapInputModel.parse(data,inputRoles);
    debugLog(`Debug: heatmap ${contextLabel || 'collectTableData'} input interpretation`, {
      rows:parsed?.matrix.length || 0, columns:parsed?.columnLabels.length || 0,
      rowLabels:parsed?.firstColumnHasNonNumericText || false,
      skippedRows:parsed?.skippedRows || 0, removedEmptyColumns:parsed?.removedEmptyColumns || 0
    });
    return parsed;
  }

  function resolveHeatmapInputRoles(hot, view){
    const ownerId=getHeatmapHotOwnerTabId(hot);
    const owner=ownerId && global.Main?.session?.workspaceState?.tabs?.find(tab=>tab.id===ownerId);
    const computed=owner?.dataBindings?.[0]?.computed;
    const grouped=owner?.type==='heatmap' && (computed?.kind==='grouped-cell-reduction'
      || owner.payload?.config?.matrixInputRoles==='labelled');
    const materialized=isHeatmapMaterializedDataView(view);
    return {
      rowLabels:materialized || (grouped && view?.kind==='raw'),
      preserveEmptyAxes:grouped && (materialized || view?.kind==='raw')
    };
  }

  function readHeatmapInputMatrix(context, roles){
    if(!roles.preserveEmptyAxes) return dataViewsApi.readAnalysisSourceMatrix(context);
    // The computed view defines its own matrix extent, independent of spare
    // grid capacity and of the presence of numeric observations in any axis.
    const view=context.sourceView;
    const ownerId=getHeatmapHotOwnerTabId(context.hot);
    const owner=ownerId && global.Main?.session?.workspaceState?.tabs?.find(tab=>tab.id===ownerId);
    const proof=owner?.dataBindings?.[0]?.computed;
    const source=view?.kind==='raw' ? owner?.payload?.data : view?.data;
    if(!Array.isArray(source)) return [];
    const rows=view?.kind==='raw' && proof?.resultAxes ? proof.resultAxes.rows.length+1 : source.length;
    const cols=view?.kind==='raw' && proof?.resultAxes ? proof.resultAxes.columns.length+1 : source[0]?.length || 0;
    const matrix=source.slice(0,rows).map(row=>row.slice(0,cols));
    const included=Shared.hot.applyExclusionsToMatrix(matrix,view.exclusions);
    // Result exclusions mask observations, not the physical axis identities.
    return included.map((row,r)=>r===0?matrix[0]:row.map((value,c)=>c===0?matrix[r][0]:value));
  }

  function collectTableData(){
    const context=resolveHeatmapViewContext();
    if(!context.hot || typeof context.hot.getData!=='function') return null;
    const roles=resolveHeatmapInputRoles(context.hot,context.sourceView);
    const parsed=parseHeatmapInputData(readHeatmapInputMatrix(context,roles),'collectTableData',roles);
    const owner=global.Main?.session?.workspaceState?.tabs?.find(tab=>tab.id===getHeatmapHotOwnerTabId(context.hot));
    if(parsed && roles.preserveEmptyAxes && context.sourceView?.kind==='raw'){
      const record=owner?.datasetId?global.Main.session.linkedDatasetStore.get(owner.datasetId):null;
      const identity=Shared.linkedDatasets.heatmapRoleIdentity(owner,record);
      if(!identity) throw new Error('Invalid Heatmap matrix role identity.');
      for(const meta of parsed.rowMeta) meta.roleFontKey=identity.rows[meta.originalIndex];
      for(const meta of parsed.columnMeta) meta.roleFontKey=identity.columns[meta.originalIndex-1];
    }
    return parsed;
  }

  function collectTableDataFromMatrix(matrix, roles){
    return parseHeatmapInputData(matrix,'collectTableDataFromMatrix',roles);
  }

  function filterRowsBySettings(matrix, rowLabels, rowMeta, filters, columnCount){
    if(!filters){
      return { matrix, rowLabels, rowMeta, removed: [] };
    }
    const presentEnabled = !!filters.presentEnabled;
    const sdEnabled = !!filters.sdEnabled;
    const absEnabled = !!filters.absEnabled;
    const rangeEnabled = !!filters.rangeEnabled;
    if(!presentEnabled && !sdEnabled && !absEnabled && !rangeEnabled){
      return { matrix, rowLabels, rowMeta, removed: [] };
    }
    const keptMatrix = [];
    const keptLabels = [];
    const keptMeta = [];
    const removed = [];
    const presentThreshold = Number.isFinite(filters.presentThreshold) ? filters.presentThreshold : null;
    const sdThreshold = Number.isFinite(filters.sdThreshold) ? filters.sdThreshold : null;
    const absThreshold = Number.isFinite(filters.absValue) ? filters.absValue : null;
    const absCountThreshold = Number.isFinite(filters.absCount) ? filters.absCount : null;
    const rangeThreshold = Number.isFinite(filters.rangeThreshold) ? filters.rangeThreshold : null;
    for(let i = 0; i < matrix.length; i += 1){
      const row = matrix[i];
      const values = Array.isArray(row) ? row : [];
      let finiteCount = 0;
      let min = Infinity;
      let max = -Infinity;
      let absPassCount = 0;
      for(let valueIndex = 0; valueIndex < values.length; valueIndex += 1){
        const value = values[valueIndex];
        if(!Number.isFinite(value)){ continue; }
        finiteCount += 1;
        if(rangeEnabled){
          if(value < min){ min = value; }
          if(value > max){ max = value; }
        }
        if(absEnabled && Number.isFinite(absThreshold) && Math.abs(value) >= absThreshold){
          absPassCount += 1;
        }
      }
      const percentPresent = columnCount > 0 ? (finiteCount / columnCount) * 100 : 0;
      const sd=sdEnabled?Shared.numericMoments.standardDeviation(values.length,i=>values[i]):NaN;
      const range = rangeEnabled && finiteCount ? max - min : NaN;
      const passesPresent = !presentEnabled || presentThreshold === null || percentPresent >= presentThreshold;
      const passesSd = !sdEnabled || sdThreshold === null || (Number.isFinite(sd) && sd >= sdThreshold);
      const passesAbs = !absEnabled || absThreshold === null || absCountThreshold === null || absPassCount >= absCountThreshold;
      const passesRange = !rangeEnabled || rangeThreshold === null || (Number.isFinite(range) && range >= rangeThreshold);
      if(passesPresent && passesSd && passesAbs && passesRange){
        keptMatrix.push(values);
        keptLabels.push(rowLabels[i]);
        keptMeta.push(rowMeta[i]);
      }else{
        removed.push({
          label: rowLabels[i],
          percentPresent,
          sd,
          absPassCount,
          range
        });
      }
    }
    debugLog('Debug: heatmap filterRowsBySettings result', {
      originalRows: matrix.length,
      keptRows: keptMatrix.length,
      removedRows: removed.length,
      filters
    });
    return { matrix: keptMatrix, rowLabels: keptLabels, rowMeta: keptMeta, removed };
  }

  function applyLogTransform(matrix,usePlusOne){
    let converted = 0;
    let invalid = 0;
    const log2 = value => Math.log(value) / Math.log(2);
    for(let i = 0; i < matrix.length; i += 1){
      for(let j = 0; j < matrix[i].length; j += 1){
        const value = matrix[i][j];
        if(!Number.isFinite(value)) continue;
        if(usePlusOne){
          // When log+1 is enabled, allow non-negative values (zeros become log2(1) = 0)
          if(value >= 0){
            matrix[i][j] = log2(value + 1);
            converted += 1;
          }else{
            matrix[i][j] = NaN;
            invalid += 1;
          }
        }else{
          if(value > 0){
            matrix[i][j] = log2(value);
            converted += 1;
          }else{
            matrix[i][j] = NaN;
            invalid += 1;
          }
        }
      }
    }
    debugLog('Debug: heatmap applyLogTransform complete', { converted, invalid, usePlusOne });
    return { converted, invalid };
  }

  function centerRows(matrix, mode){
    let adjusted = 0;
    for(const row of matrix){
      adjusted += Shared.numericMoments.centerVector(row.length, i => row[i], (i, value) => { row[i] = value; }, mode);
    }
    debugLog('Debug: heatmap centerRows applied', { mode, adjusted });
    return adjusted;
  }

  function normalizeRows(matrix){
    let normalized = 0, skipped = 0;
    for(const row of matrix){
      const result = Shared.numericMoments.normalize(row.length, i => row[i], (i, value) => { row[i] = value; });
      normalized += result.normalized;
      if(result.skipped) skipped += 1;
    }
    debugLog('Debug: heatmap normalizeRows applied', { normalized, skipped });
    return { normalized, skipped };
  }

  function centerColumns(matrix, mode){
    let adjusted = 0;
    const rows = matrix.length;
    const columns = matrix[0]?.length || 0;
    for(let column = 0; column < columns; column++){
      adjusted += Shared.numericMoments.centerVector(rows, i => matrix[i][column], (i, value) => { matrix[i][column] = value; }, mode);
    }
    debugLog('Debug: heatmap centerColumns applied', { mode, adjusted });
    return adjusted;
  }

  function normalizeColumns(matrix){
    let normalized = 0, skipped = 0;
    const rows = matrix.length;
    const columns = matrix[0]?.length || 0;
    for(let column = 0; column < columns; column++){
      const result = Shared.numericMoments.normalize(rows, i => matrix[i][column],
        (i, value) => { matrix[i][column] = value; });
      normalized += result.normalized;
      if(result.skipped) skipped += 1;
    }
    debugLog('Debug: heatmap normalizeColumns applied', { normalized, skipped });
    return { normalized, skipped };
  }

  function applyAdjustments(matrix, adjust){
    if(!adjust){
      return {};
    }
    const summary = {};
    if(adjust.centerRowsMode){
      summary.centerRows = centerRows(matrix, adjust.centerRowsMode);
    }
    if(adjust.normalizeRows){
      summary.normalizeRows = normalizeRows(matrix);
    }
    if(adjust.centerColumnsMode){
      summary.centerColumns = centerColumns(matrix, adjust.centerColumnsMode);
    }
    if(adjust.normalizeColumns){
      summary.normalizeColumns = normalizeColumns(matrix);
    }
    debugLog('Debug: heatmap applyAdjustments summary', summary);
    return summary;
  }

  // Preserve every variable (including its UUID-bound position), dropping
  // only observation positions where any analyzed variable is missing. For
  // row-correlations observations are columns, not rows.
  function selectHeatmapCompleteObservations(matrix, axis){
    if(!Array.isArray(matrix) || !matrix.length) return [];
    if(axis === 'rows'){
      const width = matrix[0]?.length || 0;
      const included = Array.from({length:width}, (_unused, index) => index)
        .filter(index => matrix.every(row => Number.isFinite(row?.[index])));
      return matrix.map(row => included.map(index => row[index]));
    }
    return matrix.filter(row => Array.isArray(row) && row.every(Number.isFinite));
  }

  function buildAxisItems(matrix, labels, axis){
    if(!Array.isArray(matrix) || !Array.isArray(labels)){
      return [];
    }
    if(axis === 'rows'){
      return labels.map((label, index) => ({ label, index, vector: matrix[index] ? matrix[index].slice() : [] }));
    }
    if(axis === 'columns'){
      const columnCount = labels.length;
      const items = [];
      for(let colIndex = 0; colIndex < columnCount; colIndex += 1){
        const vector = matrix.map(row => row[colIndex]);
        items.push({ label: labels[colIndex], index: colIndex, vector });
      }
      return items;
    }
    return [];
  }

  function alignVectors(vecA, vecB){
    const length = Math.min(vecA?.length || 0, vecB?.length || 0);
    const xs = [];
    const ys = [];
    for(let i = 0; i < length; i += 1){
      const a = vecA[i];
      const b = vecB[i];
      if(Number.isFinite(a) && Number.isFinite(b)){
        xs.push(a);
        ys.push(b);
      }
    }
    return { xs, ys };
  }

  function computeHeatmapCorrelationPValueInfo(corr, xs, ys, method, options = {}){
    const count = Math.min(xs?.length || 0, ys?.length || 0);
    if(count < 3 || !Number.isFinite(corr)) return {pValue:NaN,method:'not estimable',exact:false,hasTies:false};
    if(method === 'uncentered'){
      return { pValue:NaN, method:'not computed for uncentered correlation', exact:false, hasTies:false };
    }
    if(method === 'spearman'){
      const result = Shared.stats?.spearmanPermutationTest?.(xs, ys, { pairCount: options.pairCount });
      return {
        pValue: result?.available === true ? result.pValue : NaN,
        method: result?.method || 'not calculated',
        exact: result?.exact === true,
        hasTies: result?.hasTies === true,
        reason: result?.reason || null
      };
    }
    const pValue=Shared.stats.pearsonAssociation(xs,ys).p;
    return {
      pValue,
      method:method === 'pearson' ? 'two-sided Student t approximation' : 'two-sided t approximation',
      exact:false,
      hasTies:false
    };
  }

  function computeUncenteredCorrelation(xs,ys){
    return Shared.numericMoments.pairedGeometry(xs,ys,false).r;
  }

  function calculateCorrelationEntry(vecA, vecB, method, calculateInference = false, inferenceOptions = {}){
    const { xs, ys } = alignVectors(vecA, vecB);
    const count = xs.length;
    if(count < 2 && method !== 'uncentered'){
      return { corr: NaN, count, pValue: NaN };
    }
    let corr;
    if(method === 'spearman'){
      corr = computeCorrelation(xs, ys, 'spearman');
    }else if(method === 'uncentered'){
      corr = computeUncenteredCorrelation(xs, ys);
    }else{
      corr = computeCorrelation(xs, ys, 'pearson');
    }
    const normalized = Number.isFinite(corr) ? Math.max(-1, Math.min(1, corr)) : NaN;
    const inference = calculateInference
      ? computeHeatmapCorrelationPValueInfo(normalized, xs, ys, method, inferenceOptions)
      : { pValue: NaN, method: null, exact: false, hasTies: false };
    return {
      corr: normalized,
      count,
      pValue: inference.pValue,
      pMethod: inference.method,
      exactPValue: inference.exact,
      hasTies: inference.hasTies
    };
  }

  function createHeatmapSpearmanRankCache(items, method, calculateInference){
    if(method !== 'spearman' || calculateInference === true
      || !items.every(item => item.vector.every(Number.isFinite))){
      return null;
    }
    // Only complete vectors can share ranks across pairs: with missing values,
    // Spearman requires independently ranking each pairwise-complete subset.
    return items.map(item => rankValues(item.vector));
  }

  function calculateHeatmapMatrixPair(items, i, j, method, calculateInference, pairCount, ranks){
    if(ranks){
      const value = computePearson(ranks[i], ranks[j]);
      return {
        corr: Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : NaN,
        count: items[i].vector.length,
        pValue: NaN, pMethod: null, exactPValue: false, hasTies: false
      };
    }
    return calculateCorrelationEntry(items[i].vector, items[j].vector,
      method, calculateInference, { pairCount });
  }

  function hierarchicalCluster(items,metric,linkage){
    const workload=resolveHeatmapPairwiseWorkload(items?.length??0,'Hierarchical clustering');
    if(!workload.ok) throw new RangeError(workload.message);
    return normalizeClusterResult(Shared.heatmapClustering.hierarchicalCluster(items,metric,linkage),items);
  }

  function normalizeClusterResult(result, items){
    const size = Array.isArray(items) ? items.length : 0;
    const fallbackOrder = Array.from({ length: size }, (_, idx) => idx);
    const normalized = result && typeof result === 'object' ? result : {};
    const order = Array.isArray(normalized.order) ? normalized.order : fallbackOrder;
    const tree = normalized.tree || null;
    const steps = Array.isArray(normalized.steps) ? normalized.steps : [];
    const maxDistance = Number.isFinite(normalized.maxDistance) ? normalized.maxDistance : 0;
    const baseDistances = { size, values: new Float32Array(0), released: true };
    return {
      order,
      tree,
      steps,
      maxDistance,
      baseDistances,
      algorithm: typeof normalized.algorithm === 'string' ? normalized.algorithm : null
    };
  }

  function shouldUseClusterWorker(items){
    const count = Array.isArray(items) ? items.length : 0;
    const vectorLength = count > 0 ? (items[0]?.vector?.length || 0) : 0;
    const cells = count * vectorLength;
    return count >= HEATMAP_CLUSTER_WORKER.minItems || cells >= HEATMAP_CLUSTER_WORKER.minCells;
  }

  function buildClusterWorkerPayload(items, metric, linkage){
    return {
      items: items.map((item, idx) => ({
        index: Number.isInteger(item?.index) ? item.index : idx,
        vector: Array.isArray(item?.vector) ? item.vector : []
      })),
      metric,
      linkage
    };
  }

  function isHeatmapAsyncCurrent(asyncState){
    return !asyncState?.scope || !!(asyncState.meta && asyncState.scope.isCurrent(asyncState.meta));
  }

  function isHeatmapDrawCurrent(drawToken, asyncState){
    const tabId = asyncState?.meta?.tabId || asyncState?.meta?.workspaceTabId || getHeatmapProjectionTabId() || null;
    const session = tabId ? getHeatmapSession(tabId, { tabId, reason: 'heatmap-draw-current-check' }, { create: false }) : getActiveHeatmapSessionForState();
    const runtime = getHeatmapDrawRuntime(session, { seedFromActive: !session });
    const currentToken = runtime ? Number(runtime.token) || 0 : Number(state.drawToken) || 0;
    const meta = asyncState?.meta && typeof asyncState.meta === 'object' ? asyncState.meta : {};
    if(typeof meta.dataSignature === 'string' && typeof runtime?.dataSignature === 'string' && meta.dataSignature !== runtime.dataSignature){
      return false;
    }
    if(typeof meta.settingsSignature === 'string' && typeof runtime?.settingsSignature === 'string' && meta.settingsSignature !== runtime.settingsSignature){
      return false;
    }
    const executionCurrent = !asyncState?.execution || !!asyncState.execution.isCurrent?.();
    return drawToken === currentToken && isHeatmapAsyncCurrent(asyncState) && executionCurrent;
  }

  function createHeatmapClusterCacheKey(items, metric, linkage, label, asyncState = null){
    const meta = asyncState?.meta && typeof asyncState.meta === 'object' ? asyncState.meta : {};
    const dataSignature = typeof meta.dataSignature === 'string' ? meta.dataSignature : '';
    if(!dataSignature){ return null; }
    // dataSignature identifies the fully processed matrix supplied to clustering.
    // Render-only settings are deliberately excluded: cancel/retry may change
    // presentation state without changing the exact clustering problem.
    return [label || 'unknown', metric || '', linkage || '', items.length, dataSignature].join('|');
  }

  function getCompletedHeatmapCluster(session, cacheKey){
    if(!session || !cacheKey || !(session.cache?.completedClusters instanceof Map)){ return null; }
    return session.cache.completedClusters.get(cacheKey)?.result || null;
  }

  function rememberCompletedHeatmapCluster(session, cacheKey, result){
    if(!session || !cacheKey || !result){ return false; }
    session.cache = session.cache && typeof session.cache === 'object' ? session.cache : {};
    const cache = session.cache.completedClusters instanceof Map ? session.cache.completedClusters : new Map();
    session.cache.completedClusters = cache;
    cache.delete(cacheKey);
    cache.set(cacheKey, { result });
    while(cache.size > 2){ cache.delete(cache.keys().next().value); }
    return true;
  }

  function resolveCluster(items, metric, linkage, drawToken, label, asyncState = null){
    // Enforce the same pairwise budget for direct callers and worker jobs.
    const workload = resolveHeatmapPairwiseWorkload(items?.length ?? 0, 'Hierarchical clustering');
    if(!workload.ok){
      return { result: null, promise: null, error: workload.message };
    }
    if(!Array.isArray(items) || items.length < 2){
      return { result: null, promise: null };
    }
    if(!shouldUseClusterWorker(items)){
      try{
        return {result:hierarchicalCluster(items,metric,linkage),promise:null};
      }catch(error){
        return {result:null,promise:null,error:error.message};
      }
    }
    const workerApi = Shared.Workers;
    if(!workerApi
      || typeof workerApi.runTask !== 'function'
      || typeof workerApi.isSupported !== 'function'
      || !workerApi.isSupported()){
      debugLog('Debug: heatmap large clustering skipped - worker unavailable', { label, count: items.length });
      return { result: null, promise: null };
    }
    const payload = buildClusterWorkerPayload(items, metric, linkage);
    const workerTabId = asyncState?.meta?.tabId || getHeatmapProjectionTabId() || null;
    const workerMeta = asyncState?.meta && typeof asyncState.meta === 'object' ? asyncState.meta : {};
    const workerSession = workerTabId ? getHeatmapSession(workerTabId, { tabId: workerTabId, reason: 'heatmap-cluster-worker' }, { create: false }) : getActiveHeatmapSessionForState();
    const cacheKey = createHeatmapClusterCacheKey(items, metric, linkage, label, asyncState);
    const cachedCluster = getCompletedHeatmapCluster(workerSession, cacheKey);
    if(cachedCluster){
      debugLog('Debug: heatmap completed cluster reused', { label, count: items.length, tabId: workerTabId || null });
      return { result: cachedCluster, promise: null };
    }
    const workerRecordBase = {
      label: label || null,
      itemCount: items.length,
      metric,
      linkage,
      drawToken,
      componentKey: 'heatmap',
      tabId: workerTabId || null,
      sessionGeneration: workerMeta.sessionGeneration || null,
      dataSignature: typeof workerMeta.dataSignature === 'string' ? workerMeta.dataSignature : null,
      settingsSignature: typeof workerMeta.settingsSignature === 'string' ? workerMeta.settingsSignature : null
    };
    if(workerSession?.workers){
      workerSession.workers.set(`cluster:${label || 'unknown'}`, {
        ...workerRecordBase,
        status: 'pending',
        startedAt: Date.now()
      });
      workerSession.updatedAt = Date.now();
    }
    const drawJob = Shared.jobs?.getActiveFor?.({ component: 'heatmap', tabId: workerTabId, kind: 'graph' }) || null;
    const task = workerApi.runTask({
      name: `heatmap-cluster:${workerTabId || 'unowned'}`,
      url: HEATMAP_CLUSTER_WORKER.url,
      action: 'hierarchicalCluster',
      payload,
      timeoutMs: HEATMAP_CLUSTER_WORKER.timeoutMs,
      signal: drawJob?.signal || null,
      cancelStrategy: 'terminate'
    });
    const unregisterCleanup = asyncState?.scope?.registerCleanup?.(asyncState.meta, meta => {
      task.cancel?.(meta?.reason || 'heatmap-cluster-stale');
    }) || (() => {});
    const promise = task.then((result) => {
      if(!isHeatmapDrawCurrent(drawToken, asyncState)){
        if(workerSession?.workers){
          workerSession.workers.set(`cluster:${label || 'unknown'}`, {
            ...workerRecordBase,
            status: 'stale',
            completedAt: Date.now()
          });
          workerSession.updatedAt = Date.now();
        }
        debugLog('Debug: heatmap cluster worker result ignored', { label, reason: 'stale-draw' });
        return null;
      }
      const normalized = normalizeClusterResult(result, items);
      rememberCompletedHeatmapCluster(workerSession, cacheKey, normalized);
      if(workerSession?.workers){
        workerSession.workers.set(`cluster:${label || 'unknown'}`, {
          ...workerRecordBase,
          status: 'done',
          algorithm: normalized?.algorithm || null,
          completedAt: Date.now()
        });
        workerSession.updatedAt = Date.now();
      }
      return normalized;
    }).catch((err) => {
      const current = isHeatmapDrawCurrent(drawToken, asyncState);
      if(workerSession?.workers){
        workerSession.workers.set(`cluster:${label || 'unknown'}`, {
          ...workerRecordBase,
          status: current ? 'error' : 'cancelled',
          error: err?.message || String(err),
          completedAt: Date.now()
        });
        workerSession.updatedAt = Date.now();
      }
      debugLog('Debug: heatmap cluster worker failed', { label, message: err?.message || String(err) });
      return current ? {error:err?.message || String(err)} : null;
    }).finally(() => {
      unregisterCleanup();
    });
    debugLog('Debug: heatmap cluster worker scheduled', { label, count: items.length });
    return { result: null, promise };
  }

  function clusterResultOrError(state){
    return state.error ? {error:state.error} : state.result;
  }

  // A completed empty analysis is an authoritative result, unlike a stale or
  // cancelled draw. Retire only the derived correlation output for this owner.
  function completeHeatmapEmptyAnalysis(settings, drawToken, asyncState, session, {
    context, message, reason, stats = { type: 'empty', message }
  }){
    if(!isHeatmapDrawCurrent(drawToken, asyncState)) return false;
    syncHeatmapCorrelationMatrixDataView(null, settings, { context, reason });
    renderEmpty(message, session);
    updateStats(stats);
    return true;
  }

  function collectSettings(session = null, options = {}){
    const controls = getHeatmapControlState(session || getActiveHeatmapSessionForState(), { syncFromDom: options.syncFromDom !== false });
    const isCorrelation = controls.view.startsWith('corr');
    const colors = getHeatmapPalette(session);
    const valueScale = getHeatmapValueScale(session);
    const palette = !isCorrelation && colors.valueRamp && valueScale.mode
      ? Shared.quantitativeRamp.normalizeStyle({ version: 1, palette: colors.valueRamp, scale: valueScale, missingColor: colors.missingColor })
      : colors;
    const settings = {
      view: controls.view,
      decimals: controls.decimals,
      correlationMethod: controls.method,
      useAbsolute: isCorrelation ? !!controls.useAbsolute : false,
      maskLower: isCorrelation ? !!controls.maskLower : false,
      showValues: !!controls.showValues,
      showSignificance: isCorrelation ? !!controls.showSignificance : false,
      computeInference: isCorrelation ? !!controls.computeInference : false,
      correlationConfidenceLevel: controls.correlationConfidenceLevel,
      excludeIncompleteRows: isCorrelation ? !!controls.excludeIncompleteRows : false,
      significanceDisplay: controls.significanceDisplay,
      significanceCorrection: controls.significanceCorrection || 'bh',
      // Native correlation's confidence level also specifies its unadjusted
      // significance threshold. Derive it from the same owner-owned setting
      // rather than carrying a second, potentially inconsistent Prism value.
      inferenceLevel: isCorrelation && controls.computeInference
        ? 1 - controls.correlationConfidenceLevel / 100
        : getHeatmapInferenceLevel(controls.significanceCorrection || 'bh'),
      cellSize: controls.cellSize,
      matrixExtentPt: controls.matrixExtentPt,
      matrixAppearance: controls.matrixAppearance,
      fontSize: controls.fontSize,
      palette,
      valueScale,
      legendHeightMode: getHeatmapLegendHeightMode(session || getActiveHeatmapSessionForState()),
      filters: { ...controls.filters },
      adjust: {
        logTransform: !!controls.adjust.logTransform,
        logPlusOne: !!controls.adjust.logPlusOne,
        centerRowsMode: controls.adjust.centerRowsMode || null,
        normalizeRows: !!controls.adjust.normalizeRows,
        centerColumnsMode: controls.adjust.centerColumnsMode || null,
        normalizeColumns: !!controls.adjust.normalizeColumns
      },
      clustering: {
        rows: { ...controls.clustering.rows },
        columns: { ...controls.clustering.columns },
        linkage: controls.clustering.linkage
      }
    };
    state.logPlusOne = !!settings.adjust.logPlusOne;
    debugLog('Debug: heatmap collectSettings summary', settings);
    return settings;
  }

  function extractViewOptions(settings){
    if(!settings){
      return null;
    }
    return {
      view: settings.view,
      decimals: settings.decimals,
      useAbsolute: settings.useAbsolute,
      maskLower: settings.maskLower,
      showValues: settings.showValues,
      showSignificance: settings.showSignificance,
      computeInference: settings.computeInference,
      correlationConfidenceLevel: settings.correlationConfidenceLevel,
      excludeIncompleteRows: settings.excludeIncompleteRows,
      significanceDisplay: settings.significanceDisplay,
      significanceCorrection: settings.significanceCorrection || 'bh',
      inferenceLevel: settings.inferenceLevel,
      cellSize: settings.cellSize,
      matrixExtentPt: settings.matrixExtentPt,
      matrixAppearance: settings.matrixAppearance,
      fontSize: settings.fontSize,
      palette: settings.palette,
      colors: settings.palette,
      valueScale: settings.valueScale,
      legendHeightMode: settings.legendHeightMode,
      correlationMethod: settings.correlationMethod
    };
  }

  function adjustHeatmapPValueFamily(rawPValues, correction){
    const method = ['bh', 'by', 'holm', 'none'].includes(String(correction || '').toLowerCase())
      ? String(correction).toLowerCase()
      : 'bh';
    const values = Array.isArray(rawPValues) ? rawPValues.map(toNumericPValue) : [];
    if(method === 'none'){
      return values;
    }
    const adjustPValues = Shared.stats?.adjustPValues;
    if(typeof adjustPValues !== 'function'){
      throw new Error('Heatmap correlation significance correction requires Shared.stats.adjustPValues.');
    }
    const adjusted = adjustPValues(values, { method });
    return values.map((raw, index) => {
      const candidate = toNumericPValue(adjusted?.[index]);
      return Number.isFinite(candidate) && candidate >= 0 && candidate <= 1 ? candidate : raw;
    });
  }

  function applyHeatmapCorrelationCorrection(model, correction){
    if(model?.type !== 'correlation' || !Array.isArray(model.cells)){ return model; }
    const method = ['bh', 'by', 'holm', 'none'].includes(String(correction || '').toLowerCase())
      ? String(correction).toLowerCase()
      : 'bh';
    const pairResults = [];
    for(let row = 0; row < model.cells.length; row += 1){
      for(let column = row + 1; column < model.cells[row].length; column += 1){
        const cell = model.cells[row]?.[column];
        if(Number.isFinite(toNumericPValue(cell?.raw))){
          pairResults.push({
            row,
            column,
            raw:cell.raw,
            rawPValue:cell.pValue
          });
        }
      }
    }
    const adjustedPairResults = adjustHeatmapPairResults(pairResults, method);
    const alreadyCurrent = model.significanceCorrection === method
      && adjustedPairResults.every(pair => {
        const expected = pair.adjustedPValue;
        const current = model.cells[pair.row]?.[pair.column]?.adjustedPValue;
        const mirrored = model.cells[pair.column]?.[pair.row]?.adjustedPValue;
        return expected === null
          ? current === null && mirrored === null
          : toNumericPValue(current) === expected && toNumericPValue(mirrored) === expected;
      });
    if(alreadyCurrent){
      return model;
    }
    const cells = model.cells.map(row => row.slice());
    adjustedPairResults.forEach(pair => {
      cells[pair.row][pair.column] = { ...cells[pair.row][pair.column], adjustedPValue:pair.adjustedPValue };
      if(cells[pair.column]?.[pair.row]){
        cells[pair.column][pair.row] = { ...cells[pair.column][pair.row], adjustedPValue:pair.adjustedPValue };
      }
    });
    return { ...model, cells, significanceCorrection: method };
  }

  function getHeatmapComputablePairResultIndexes(pairResults){
    const source = Array.isArray(pairResults) ? pairResults : [];
    const indices = [];
    source.forEach((pair, index) => {
      const rawPValue = toNumericPValue(pair?.rawPValue ?? pair?.pValue);
      if(Number.isFinite(toNumericPValue(pair?.raw)) && Number.isFinite(rawPValue) && rawPValue >= 0 && rawPValue <= 1){
        indices.push(index);
      }
    });
    return indices;
  }

  function adjustHeatmapPairResults(pairResults, correction){
    const source = Array.isArray(pairResults) ? pairResults : [];
    const indices = getHeatmapComputablePairResultIndexes(source);
    const rawPValues = indices.map(index => toNumericPValue(source[index]?.rawPValue ?? source[index]?.pValue));
    const adjusted = adjustHeatmapPValueFamily(rawPValues, correction);
    const output = source.map(pair => ({ ...pair, adjustedPValue:null }));
    indices.forEach((index, order) => {
      const rawPValue = toNumericPValue(output[index]?.rawPValue ?? output[index]?.pValue);
      output[index].adjustedPValue = Number.isFinite(rawPValue) && rawPValue >= 0 && rawPValue <= 1
        ? adjusted[order]
        : null;
    });
    return output;
  }

  function prepareProcessedDataFromRaw(raw, settings){
    if(!raw){
      return { ok: false, reason: 'no-data' };
    }
    // Analysis and presentation must never mutate the HOT-owned source. Clone
    // only when a numerical transform will write into the matrix; unmodified
    // column correlations otherwise pay an unnecessary full-dataset copy.
    const transforms = settings.adjust || {};
    const mutatesValues = !!(transforms.logTransform || transforms.centerRowsMode
      || transforms.normalizeRows || transforms.centerColumnsMode || transforms.normalizeColumns);
    let matrix = mutatesValues ? cloneMatrix(raw.matrix) : raw.matrix;
    const logResult = settings.adjust?.logTransform ? applyLogTransform(matrix,!!settings.adjust.logPlusOne) : null;
    const filterResult = filterRowsBySettings(matrix, raw.rowLabels, raw.rowMeta, settings.filters, raw.columnLabels.length);
    matrix = filterResult.matrix;
    let rowLabels = filterResult.rowLabels;
    let rowMeta = filterResult.rowMeta;
    let columnLabels = raw.columnLabels.slice();
    let columnMeta = raw.columnMeta.slice();
    let pruneResult = Shared.heatmapInputModel.pruneColumns(matrix, columnLabels, columnMeta, raw.preserveEmptyAxes);
    matrix = pruneResult.matrix;
    columnLabels = pruneResult.columnLabels;
    columnMeta = pruneResult.columnMeta;
    if(matrix.length === 0 || columnLabels.length === 0){
      debugLog('Debug: heatmap prepareProcessedData filtered all data', {
        rowsRemaining: matrix.length,
        columnsRemaining: columnLabels.length
      });
      return {
        ok: false,
        reason: 'filtered-out',
        filterResult,
        pruneResult
      };
    }
    const adjustConfig = {
      centerRowsMode: settings.adjust?.centerRowsMode,
      normalizeRows: !!settings.adjust?.normalizeRows,
      centerColumnsMode: settings.adjust?.centerColumnsMode,
      normalizeColumns: !!settings.adjust?.normalizeColumns
    };
    const adjustmentSummary = applyAdjustments(matrix, adjustConfig);
    pruneResult = Shared.heatmapInputModel.pruneColumns(matrix, columnLabels, columnMeta, raw.preserveEmptyAxes);
    matrix = pruneResult.matrix;
    columnLabels = pruneResult.columnLabels;
    columnMeta = pruneResult.columnMeta;
    if(matrix.length === 0 || columnLabels.length === 0){
      debugLog('Debug: heatmap prepareProcessedData removed all columns after adjustment');
      return {
        ok: false,
        reason: 'adjustment-empty',
        filterResult,
        adjustmentSummary,
        pruneResult
      };
    }
    rowLabels = rowLabels.slice();
    rowMeta = rowMeta.slice();
    let finiteCount = 0;
    let finiteSum = 0;
    let min = Infinity;
    let max = -Infinity;
    for(const row of matrix){
      for(const value of row){
        if(!Number.isFinite(value)){
          continue;
        }
        finiteCount++;
        finiteSum += value;
        if(value < min) min = value;
        if(value > max) max = value;
      }
    }
    if(!finiteCount){
      min = NaN;
      max = NaN;
    }
    const mean = finiteCount ? (finiteSum / finiteCount) : NaN;
    return {
      ok: true,
      matrix,
      rowLabels,
      columnLabels,
      rowMeta,
      columnMeta,
      raw,
      filterResult,
      adjustmentSummary,
      logResult,
      stats: {
        min,
        max,
        mean,
        finiteCount,
        initialRows: raw.rowLabels.length,
        initialColumns: raw.columnLabels.length,
        rowsFiltered: filterResult.removed.length,
        columnsRemoved: raw.columnLabels.length - columnLabels.length,
        skippedRows: raw.skippedRows,
        logApplied: !!settings.adjust?.logTransform
      }
    };
  }

  function prepareProcessedData(settings){
    const raw = collectTableData();
    if(!raw){
      debugLog('Debug: heatmap prepareProcessedData missing raw data');
      return { ok: false, reason: 'no-data' };
    }
    return prepareProcessedDataFromRaw(raw, settings);
  }

  function collectHeatmapDataTransformTokens(settings){
    const tokens = [];
    const adjust = settings?.adjust || {};
    const filters = settings?.filters || {};
    if(adjust.logTransform){
      tokens.push(adjust.logPlusOne ? 'log2(x+1)' : 'log2(x)');
    }
    if(filters.presentEnabled){
      const value = Number(filters.presentThreshold);
      const threshold = Number.isFinite(value) ? value : '';
      tokens.push(`Present ≥ ${threshold}%`);
    }
    if(filters.sdEnabled){
      const value = Number(filters.sdThreshold);
      const threshold = Number.isFinite(value) ? value : '';
      tokens.push(`SD ≥ ${threshold}`);
    }
    if(filters.absEnabled){
      const count = Number(filters.absCount);
      const absValue = Number(filters.absValue);
      const countText = Number.isFinite(count) ? count : '';
      const valueText = Number.isFinite(absValue) ? absValue : '';
      tokens.push(`Abs count ≥ ${countText} @ ${valueText}`);
    }
    if(filters.rangeEnabled){
      const value = Number(filters.rangeThreshold);
      const threshold = Number.isFinite(value) ? value : '';
      tokens.push(`Range ≥ ${threshold}`);
    }
    if(adjust.centerRowsMode){
      tokens.push(`Center rows (${adjust.centerRowsMode})`);
    }
    if(adjust.centerColumnsMode){
      tokens.push(`Center cols (${adjust.centerColumnsMode})`);
    }
    if(adjust.normalizeRows){
      tokens.push('Normalize rows (z)');
    }
    if(adjust.normalizeColumns){
      tokens.push('Normalize cols (z)');
    }
    return tokens;
  }

  function hasHeatmapDataTransformSelection(settings){
    return collectHeatmapDataTransformTokens(settings).length > 0;
  }

  function normalizeHeatmapDataTransformState(source){
    const filters = source?.filters || {};
    const adjust = source?.adjust || {};
    const normalizeMode = (value) => {
      const normalized = String(value || '').trim().toLowerCase();
      if(normalized === 'median'){
        return 'median';
      }
      if(normalized === 'mean'){
        return 'mean';
      }
      return null;
    };
    const toNumberOr = (value, fallback) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : fallback;
    };
    return {
      filters: {
        presentEnabled: !!filters.presentEnabled,
        presentThreshold: toNumberOr(filters.presentThreshold, 80),
        sdEnabled: !!filters.sdEnabled,
        sdThreshold: toNumberOr(filters.sdThreshold, 0),
        absEnabled: !!filters.absEnabled,
        absCount: Math.max(1, Math.round(toNumberOr(filters.absCount, 1))),
        absValue: toNumberOr(filters.absValue, 0),
        rangeEnabled: !!filters.rangeEnabled,
        rangeThreshold: toNumberOr(filters.rangeThreshold, 0)
      },
      adjust: {
        logTransform: !!adjust.logTransform,
        logPlusOne: !!adjust.logPlusOne,
        centerRowsMode: normalizeMode(adjust.centerRowsMode ?? adjust.centerRows),
        normalizeRows: !!adjust.normalizeRows,
        centerColumnsMode: normalizeMode(adjust.centerColumnsMode ?? adjust.centerColumns),
        normalizeColumns: !!adjust.normalizeColumns
      }
    };
  }

  function parseHeatmapDataTransformStateFromSummary(summaryLabel){
    const text = String(summaryLabel || '').trim();
    if(!text || text === 'heatmap-transform'){
      return null;
    }
    const parsed = normalizeHeatmapDataTransformState();
    let matched = false;
    text.split(/\s+\+\s+/).forEach(token => {
      const trimmed = String(token || '').trim();
      let match = null;
      if(!trimmed){
        return;
      }
      if(/^log2\(x\+1\)$/i.test(trimmed)){
        parsed.adjust.logTransform = true;
        parsed.adjust.logPlusOne = true;
        matched = true;
        return;
      }
      if(/^log2\(x\)$/i.test(trimmed)){
        parsed.adjust.logTransform = true;
        matched = true;
        return;
      }
      match = trimmed.match(/^Present >=\s*(-?\d+(?:\.\d+)?)%$/i);
      if(match){
        parsed.filters.presentEnabled = true;
        parsed.filters.presentThreshold = Number(match[1]);
        matched = true;
        return;
      }
      match = trimmed.match(/^SD >=\s*(-?\d+(?:\.\d+)?)$/i);
      if(match){
        parsed.filters.sdEnabled = true;
        parsed.filters.sdThreshold = Number(match[1]);
        matched = true;
        return;
      }
      match = trimmed.match(/^Abs count >=\s*(-?\d+(?:\.\d+)?)\s*@\s*(-?\d+(?:\.\d+)?)$/i);
      if(match){
        parsed.filters.absEnabled = true;
        parsed.filters.absCount = Number(match[1]);
        parsed.filters.absValue = Number(match[2]);
        matched = true;
        return;
      }
      match = trimmed.match(/^Range >=\s*(-?\d+(?:\.\d+)?)$/i);
      if(match){
        parsed.filters.rangeEnabled = true;
        parsed.filters.rangeThreshold = Number(match[1]);
        matched = true;
        return;
      }
      match = trimmed.match(/^Center rows \((mean|median)\)$/i);
      if(match){
        parsed.adjust.centerRowsMode = String(match[1]).toLowerCase();
        matched = true;
        return;
      }
      match = trimmed.match(/^Center cols \((mean|median)\)$/i);
      if(match){
        parsed.adjust.centerColumnsMode = String(match[1]).toLowerCase();
        matched = true;
        return;
      }
      if(/^Normalize rows \(z\)$/i.test(trimmed)){
        parsed.adjust.normalizeRows = true;
        matched = true;
        return;
      }
      if(/^Normalize cols \(z\)$/i.test(trimmed)){
        parsed.adjust.normalizeColumns = true;
        matched = true;
      }
    });
    return matched ? parsed : null;
  }

  function resolveHeatmapMaterializedTransformState(view){
    if(!isHeatmapMaterializedDataView(view)){
      return null;
    }
    const explicit = view?.transformSpec?.dataTransformState;
    if(explicit && typeof explicit === 'object'){
      return normalizeHeatmapDataTransformState(explicit);
    }
    return parseHeatmapDataTransformStateFromSummary(view?.summary?.transform);
  }

  function resolveHeatmapDataTransformControlStateForView(view, manager){
    let candidate = view || null;
    const viewsManager = manager || null;
    const visited = new Set();
    while(candidate && isHeatmapCorrelationMatrixDataView(candidate) && !visited.has(candidate.id)){
      visited.add(candidate.id);
      const nextId = String(candidate.sourceViewId || 'raw');
      candidate = viewsManager?.getView?.(nextId) || null;
    }
    return resolveHeatmapMaterializedTransformState(candidate);
  }

  function applyHeatmapDataTransformControlState(transformState){
    const normalized = transformState ? normalizeHeatmapDataTransformState(transformState) : null;
    runWithHeatmapControlSuspension(() => {
      if(normalized){
        if(refs.filterPresentValue){ refs.filterPresentValue.value = String(normalized.filters.presentThreshold); }
        if(refs.filterSdValue){ refs.filterSdValue.value = String(normalized.filters.sdThreshold); }
        if(refs.filterAbsCount){ refs.filterAbsCount.value = String(normalized.filters.absCount); }
        if(refs.filterAbsValue){ refs.filterAbsValue.value = String(normalized.filters.absValue); }
        if(refs.filterRangeValue){ refs.filterRangeValue.value = String(normalized.filters.rangeThreshold); }
        const rowMode = normalized.adjust.centerRowsMode || 'mean';
        const rowRadio = queryHeatmapRoot(`input[name="heatmapCenterGenesMode"][value="${rowMode}"]`);
        if(rowRadio){ rowRadio.checked = true; }
        const colMode = normalized.adjust.centerColumnsMode || 'mean';
        const colRadio = queryHeatmapRoot(`input[name="heatmapCenterArraysMode"][value="${colMode}"]`);
        if(colRadio){ colRadio.checked = true; }
        state.logPlusOne = !!normalized.adjust.logPlusOne;
      }else{
        state.logPlusOne = false;
      }
      if(refs.logTransform){
        refs.logTransform.checked = !!normalized?.adjust?.logTransform;
      }
      if(refs.centerGenes){
        refs.centerGenes.checked = !!normalized?.adjust?.centerRowsMode;
        refs.centerGenes.dispatchEvent(new Event('change'));
      }
      if(refs.centerArrays){
        refs.centerArrays.checked = !!normalized?.adjust?.centerColumnsMode;
        refs.centerArrays.dispatchEvent(new Event('change'));
      }
      if(refs.normalizeGenes){
        refs.normalizeGenes.checked = !!normalized?.adjust?.normalizeRows;
      }
      if(refs.normalizeArrays){
        refs.normalizeArrays.checked = !!normalized?.adjust?.normalizeColumns;
      }
      if(refs.filterPresentEnable){
        refs.filterPresentEnable.checked = !!normalized?.filters?.presentEnabled;
        refs.filterPresentEnable.dispatchEvent(new Event('change'));
      }
      if(refs.filterSdEnable){
        refs.filterSdEnable.checked = !!normalized?.filters?.sdEnabled;
        refs.filterSdEnable.dispatchEvent(new Event('change'));
      }
      if(refs.filterAbsEnable){
        refs.filterAbsEnable.checked = !!normalized?.filters?.absEnabled;
        refs.filterAbsEnable.dispatchEvent(new Event('change'));
      }
      if(refs.filterRangeEnable){
        refs.filterRangeEnable.checked = !!normalized?.filters?.rangeEnabled;
        refs.filterRangeEnable.dispatchEvent(new Event('change'));
      }
    });
    syncHeatmapControlStateToSession(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), captureHeatmapControlStateFromDom());
  }

  function buildHeatmapDerivedViewTitle(settings){
    const tokens = collectHeatmapDataTransformTokens(settings);
    if(!tokens.length){
      return 'Derived';
    }
    const joined = tokens.join(' + ');
    return joined.length > 56 ? `${joined.slice(0, 53)}...` : joined;
  }

  function buildHeatmapDerivedViewSummary(settings, processed){
    const tokens = collectHeatmapDataTransformTokens(settings);
    const summaryLabel = tokens.join(' + ');
    return {
      transform: summaryLabel || 'heatmap-transform',
      rows: Number(processed?.matrix?.length) || 0,
      cols: Number(processed?.columnLabels?.length) || 0,
      changedCells: Number(processed?.stats?.finiteCount) || 0,
      numericCells: Number(processed?.stats?.finiteCount) || 0,
      skippedCells: 0,
      warnings: []
    };
  }

  function buildHeatmapDerivedTableData(processed){
    if(!processed || !processed.ok){
      return null;
    }
    const rowHeader = processed.raw?.rowHeaderLabel || 'Row';
    const header = [rowHeader].concat(Array.isArray(processed.columnLabels) ? processed.columnLabels.slice() : []);
    const rows = Array.isArray(processed.matrix)
      ? processed.matrix.map((row, rowIndex) => {
        const sourceLabel = processed.rowLabels?.[rowIndex];
        const label = sourceLabel == null || String(sourceLabel).trim() === ''
          ? `Row ${rowIndex + 1}`
          : String(sourceLabel);
        const values = Array.isArray(row)
          ? row.map(value => (Number.isFinite(value) ? value : ''))
          : [];
        return [label, ...values];
      })
      : [];
    return [header, ...rows];
  }

  function isHeatmapMaterializedDataView(view){
    return !!(view && view.kind === 'derived' && view.transformSpec?.type === 'heatmapMaterialized');
  }

  function isHeatmapCorrelationMatrixDataView(view){
    return !!(view && view.kind === 'derived' && view.transformSpec?.type === 'heatmapCorrelationMatrix');
  }

  function resolveHeatmapMaterializationSourceView(manager, view){
    let candidate = view || null;
    const visited = new Set();
    while(candidate && isHeatmapMaterializedDataView(candidate) && !visited.has(candidate.id)){
      visited.add(candidate.id);
      const nextId = String(candidate.sourceViewId || 'raw');
      const nextView = manager?.getView?.(nextId) || null;
      if(!nextView || nextView === candidate){
        break;
      }
      candidate = nextView;
    }
    return candidate || manager?.getView?.('raw') || null;
  }

  function resolveHeatmapViewContext(hotInstance){
    const hot = hotInstance || state.ensureHotForActiveTab?.() || state.hot || null;
    return dataViewsApi.resolveAnalysisSourceContext(hot, hot?.__heatmapDataViewsManager || null, isHeatmapCorrelationMatrixDataView);
  }

  function getHeatmapCorrelationMatrixViewRecords(manager){
    if(!manager || typeof manager.getViews !== 'function' || typeof manager.getView !== 'function'){
      return [];
    }
    return (manager.getViews() || [])
      .map(view => manager.getView(view.id))
      .filter(isHeatmapCorrelationMatrixDataView);
  }

  function buildHeatmapCorrelationMatrixViewTitle(settings){
    return settings?.view === 'corr-rows'
      ? 'Correlation matrix (rows)'
      : 'Correlation matrix (columns)';
  }

  function buildHeatmapCorrelationMatrixViewSummary(settings, model){
    return {
      transform: 'correlation-matrix',
      axis: settings?.view === 'corr-rows' ? 'rows' : 'columns',
      method: settings?.correlationMethod || 'pearson',
      display: settings?.useAbsolute ? 'absolute' : 'signed',
      rows: Number(model?.orderedRowLabels?.length) || 0,
      cols: Number(model?.orderedColumnLabels?.length) || 0
    };
  }

  function buildHeatmapCorrelationMatrixViewData(model, settings){
    if(!model || model.type !== 'correlation'){
      return null;
    }
    const rowHeader = settings?.view === 'corr-rows' ? 'Row' : 'Column';
    const header = [rowHeader].concat(Array.isArray(model.orderedColumnLabels) ? model.orderedColumnLabels.slice() : []);
    const useAbsolute = !!settings?.useAbsolute;
    const rows = Array.isArray(model.cells)
      ? model.cells.map((row, rowIndex) => {
        const label = model.orderedRowLabels?.[rowIndex] || `${rowHeader} ${rowIndex + 1}`;
        const values = Array.isArray(row)
          ? row.map(cell => {
            const raw = cell?.raw;
            if(!Number.isFinite(raw)){
              return '';
            }
            return useAbsolute ? Math.abs(raw) : raw;
          })
          : [];
        return [label, ...values];
      })
      : [];
    return [header, ...rows];
  }

  function isHeatmapMatrixCellEmpty(value){
    return value == null || value === '';
  }

  function trimHeatmapViewMatrix(matrix){
    if(!Array.isArray(matrix)){
      return [];
    }
    let rowEnd = matrix.length;
    while(rowEnd > 0){
      const row = Array.isArray(matrix[rowEnd - 1]) ? matrix[rowEnd - 1] : [];
      const hasData = row.some(cell => !isHeatmapMatrixCellEmpty(cell));
      if(hasData){
        break;
      }
      rowEnd -= 1;
    }
    const trimmedRows = matrix.slice(0, rowEnd).map(row => Array.isArray(row) ? row.slice() : []);
    let colEnd = 0;
    trimmedRows.forEach(row => {
      for(let colIndex = row.length - 1; colIndex >= 0; colIndex -= 1){
        if(!isHeatmapMatrixCellEmpty(row[colIndex])){
          colEnd = Math.max(colEnd, colIndex + 1);
          break;
        }
      }
    });
    return trimmedRows.map(row => row.slice(0, colEnd));
  }

  function areHeatmapViewMatricesEqual(left, right){
    const normalizedLeft = trimHeatmapViewMatrix(left);
    const normalizedRight = trimHeatmapViewMatrix(right);
    if(normalizedLeft === normalizedRight){
      return true;
    }
    if(!Array.isArray(normalizedLeft) || !Array.isArray(normalizedRight) || normalizedLeft.length !== normalizedRight.length){
      return false;
    }
    for(let rowIndex = 0; rowIndex < normalizedLeft.length; rowIndex += 1){
      const leftRow = normalizedLeft[rowIndex];
      const rightRow = normalizedRight[rowIndex];
      if(!Array.isArray(leftRow) || !Array.isArray(rightRow) || leftRow.length !== rightRow.length){
        return false;
      }
      for(let colIndex = 0; colIndex < leftRow.length; colIndex += 1){
        const leftValue = leftRow[colIndex];
        const rightValue = rightRow[colIndex];
        if(Number.isNaN(leftValue) && Number.isNaN(rightValue)){
          continue;
        }
        if(leftValue !== rightValue){
          return false;
        }
      }
    }
    return true;
  }

  function removeHeatmapCorrelationMatrixDataViews(options = {}){
    const manager = options.manager || resolveHeatmapViewContext(options.hot).manager;
    if(!manager || typeof manager.removeView !== 'function'){
      return false;
    }
    const views = getHeatmapCorrelationMatrixViewRecords(manager);
    if(!views.length){
      return false;
    }
    const activeViewId = String(manager.getActiveViewId?.() || '');
    let removedAny = false;
    views.forEach(view => {
      if(!view?.id){
        return;
      }
      removedAny = manager.removeView(view.id, {
        reason: options.reason || 'heatmap-correlation-view-remove',
        fallbackViewId: String(view.sourceViewId || options.fallbackViewId || 'raw'),
        silent: view.id !== activeViewId,
        userMutation: false
      }) || removedAny;
    });
    return removedAny;
  }

  function syncHeatmapCorrelationMatrixDataView(model, settings, options = {}){
    const context = options.context || resolveHeatmapViewContext(options.hot);
    const manager = context.manager;
    const hot = context.hot;
    if(!manager){
      return false;
    }
    const isCorrelation = settings?.view === 'corr-columns' || settings?.view === 'corr-rows';
    if(!isCorrelation || !model || model.type !== 'correlation'){
      return removeHeatmapCorrelationMatrixDataViews({
        manager,
        hot,
        fallbackViewId: context.sourceViewId || 'raw',
        reason: options.reason || 'heatmap-correlation-view-clear'
      });
    }
    const data = buildHeatmapCorrelationMatrixViewData(model, settings);
    if(!Array.isArray(data) || !data.length){
      return false;
    }
    const title = buildHeatmapCorrelationMatrixViewTitle(settings);
    const summary = buildHeatmapCorrelationMatrixViewSummary(settings, model);
    const transformSpec = {
      type: 'heatmapCorrelationMatrix',
      numericalVersion: Shared.dataViewPersistence.HEATMAP_NUMERICAL_VERSION,
      axis: settings.view === 'corr-rows' ? 'rows' : 'columns',
      method: settings.correlationMethod || 'pearson',
      useAbsolute: !!settings.useAbsolute
    };
    const targetView = getHeatmapCorrelationMatrixViewRecords(manager)[0] || null;
    const published = manager.publishComputedView({
      viewId: targetView?.id || null,
      computationKey: 'heatmap:correlation-matrix',
      title, data, sourceViewId: context.sourceViewId || 'raw',
      expectedSourceRevision: context.sourceRevision,
      transformSpec, summary, shareExclusions: false, exclusions: null,
      activate: options.activate === true,
      reason: options.reason || 'heatmap-correlation-view-sync'
    });
    if(!published) return false;
    manager.setViewExclusionSharing(published.id, false, { exclusions: null });
    if(String(manager.getActiveViewId?.() || '') === published.id
      && hot && typeof hot.loadData === 'function'){
      const currentData = typeof hot.getData === 'function' ? hot.getData() : null;
      if(!areHeatmapViewMatricesEqual(currentData, data)){
        hot.__heatmapPendingProgrammaticLoadSource = HEATMAP_LOAD_SOURCE_CORRELATION_SYNC;
        hot.loadData(data, { source: HEATMAP_LOAD_SOURCE_CORRELATION_SYNC });
      }
      syncHeatmapHotExclusions(hot, null, 'correlation-view-sync');
    }
    return true;
  }

  function stripHeatmapAdjustAndFilters(settings){
    return {
      ...settings,
      filters: {
        ...(settings?.filters || {}),
        presentEnabled: false,
        sdEnabled: false,
        absEnabled: false,
        rangeEnabled: false
      },
      adjust: {
        ...(settings?.adjust || {}),
        logTransform: false,
        logPlusOne: false,
        centerRowsMode: null,
        normalizeRows: false,
        centerColumnsMode: null,
        normalizeColumns: false
      }
    };
  }

  function resolveHeatmapEffectiveSettings(settings){
    const context = resolveHeatmapViewContext();
    if(isHeatmapMaterializedDataView(context.sourceView)){
      return stripHeatmapAdjustAndFilters(settings);
    }
    return settings;
  }

  function clearHeatmapAdjustAndFilterControls(){
    applyHeatmapDataTransformControlState(null);
  }

  function findHeatmapMaterializedViewForSource(manager, sourceViewId){
    const views = manager?.getViews?.() || [];
    const sourceId = String(sourceViewId || 'raw');
    for(let i = 0; i < views.length; i += 1){
      const view = views[i];
      if(!isHeatmapMaterializedDataView(view)){
        continue;
      }
      const viewSourceId = String(view.sourceViewId || 'raw');
      if(viewSourceId === sourceId){
        return view;
      }
    }
    return null;
  }

  function prepareHeatmapMaterialization(reason, ownerSession = null){
    if(state.suspendDataViewMaterialization){
      return null;
    }
    const session = ensureHeatmapSessionOwnershipShape(ownerSession || getActiveHeatmapSessionForState());
    const hot = session?.managers?.hot || state.ensureHotForActiveTab?.() || state.hot;
    if(!hot){
      return null;
    }
    const manager = ensureHeatmapDataViewsForHot(hot, {
      wrapper: getHeatmapNodeById('heatmapHotWrapper') || null,
      container: hot.__heatmapHostContainer || getHeatmapNodeById('heatmapHot') || null
    });
    if(!manager || typeof manager.createDerivedView !== 'function'){
      console.warn('heatmap data transform skipped: Shared.dataViews unavailable');
      return null;
    }
    syncHeatmapActiveDataViewFromHot(hot, 'transform-before');
    const viewContext = resolveHeatmapViewContext(hot);
    const activeView = viewContext.activeView;
    const sourceViewId = viewContext.sourceViewId || 'raw';
    const keepCorrelationActive = isHeatmapCorrelationMatrixDataView(activeView);
    const sourceView = manager.getView?.(sourceViewId) || manager.getView?.('raw') || null;
    const materializationSourceView = resolveHeatmapMaterializationSourceView(manager, sourceView);
    const materializationSourceViewId = String(materializationSourceView?.id || sourceView?.sourceViewId || sourceViewId || 'raw');
    const inputRoles=resolveHeatmapInputRoles(hot,materializationSourceView);
    const sourceData=inputRoles.preserveEmptyAxes
      ? readHeatmapInputMatrix({...viewContext,sourceView:materializationSourceView},inputRoles)
      : (Array.isArray(materializationSourceView?.data) ? materializationSourceView.data : (hot.getData?.() || []));
    const settings = collectSettings(session);
    const existingMaterialized = isHeatmapMaterializedDataView(activeView)
      ? activeView
      : (isHeatmapMaterializedDataView(sourceView)
        ? sourceView
        : findHeatmapMaterializedViewForSource(manager, materializationSourceViewId));
    return {
      reason,
      session,
      hot,
      manager,
      activeView,
      keepCorrelationActive,
      materializationSourceViewId,
      sourceRevision: materializationSourceView?.revision ?? null,
      sourceData,
      inputRoles,
      settings,
      existingMaterialized
    };
  }

  function clearHeatmapMaterializedSelection(context){
    const {
      manager,
      activeView,
      keepCorrelationActive,
      materializationSourceViewId,
      existingMaterialized
    } = context;
    if(!existingMaterialized){
      return false;
    }
    const wasActive = existingMaterialized.id === manager.getActiveViewId?.() && !keepCorrelationActive;
    if(keepCorrelationActive){
      if(!manager.selectComputedSource(activeView.id, materializationSourceViewId)) return false;
    }
    manager.removeView(existingMaterialized.id, {
      reason: 'heatmap-transform-clear',
      silent: !wasActive
    });
    if(wasActive && materializationSourceViewId !== 'raw'){
      manager.activateView(materializationSourceViewId, { reason: 'heatmap-transform-clear' });
    }
    return true;
  }

  function reportHeatmapMaterializationFailure(result, reason){
    if(result?.reason === 'filtered-out' && typeof global.alert === 'function'){
      global.alert('No rows passed the selected filters. Adjust filter thresholds and try again.');
    }else if(result?.reason === 'adjustment-empty' && typeof global.alert === 'function'){
      global.alert('All columns were removed after adjustments. Please review normalization/centering settings.');
    }else if(result?.reason === 'no-data' && typeof global.alert === 'function'){
      global.alert('No valid numeric matrix was found to apply the selected heatmap transformations.');
    }
    debugLog('Debug: heatmap data view materialization skipped', {
      reason: reason || 'transform',
      processedReason: result?.reason || null
    });
  }

  function commitHeatmapMaterialization(context, result){
    if(context.manager.getActiveView() !== context.activeView
      || context.manager.getView(context.materializationSourceViewId)?.revision !== context.sourceRevision) return false;
    if(!result?.ok){
      reportHeatmapMaterializationFailure(result, context.reason);
      return false;
    }
    const derivedData = Array.isArray(result.data)
      ? result.data
      : buildHeatmapDerivedTableData(result.processed);
    if(!Array.isArray(derivedData) || !derivedData.length){
      return false;
    }
    const {
      manager,
      keepCorrelationActive,
      materializationSourceViewId,
      existingMaterialized,
      settings,
      reason
    } = context;
    const workerSummary = result.summary || null;
    const summary = result.processed
      ? buildHeatmapDerivedViewSummary(settings, result.processed)
      : {
          transform: collectHeatmapDataTransformTokens(settings).join(' + ') || 'heatmap-transform',
          rows: Number(workerSummary?.rows) || Math.max(0, derivedData.length - 1),
          cols: Number(workerSummary?.cols) || Math.max(0, (derivedData[0]?.length || 1) - 1),
          changedCells: Number(workerSummary?.finiteCount) || 0,
          numericCells: Number(workerSummary?.finiteCount) || 0,
          skippedCells: 0,
          warnings: []
        };
    const createdView = manager.createDerivedView({
      title: buildHeatmapDerivedViewTitle(settings),
      data: derivedData,
      sourceViewId: materializationSourceViewId,
      transformSpec: {
        type: 'heatmapMaterialized',
        numericalVersion: Shared.dataViewPersistence.HEATMAP_NUMERICAL_VERSION,
        dataTransformState: normalizeHeatmapDataTransformState(settings)
      },
      summary,
      shareExclusions: false,
      exclusions: null,
      activate: false,
      expectedSourceRevision: context.sourceRevision,
      reason: reason || 'heatmap-transform'
    });
    if(!createdView || !createdView.id){
      return false;
    }
    if(keepCorrelationActive){
      if(!manager.selectComputedSource(manager.getActiveViewId(), createdView.id)){
        manager.removeView(createdView.id, { reason: 'heatmap-transform-cancelled', silent: true });
        return false;
      }
    }else{
      manager.activateView(createdView.id, { reason: reason || 'heatmap-transform' });
    }
    if(existingMaterialized){
      manager.removeView(existingMaterialized.id, { reason: 'heatmap-transform-update', silent: true });
    }
    debugLog('Debug: heatmap derived data view created', {
      title: createdView.title || null,
      rows: derivedData.length,
      cols: derivedData[0]?.length || 0,
      reason: reason || 'heatmap-transform'
    });
    return true;
  }

  function materializeHeatmapSelectionSynchronously(context){
    const sourceRaw = collectTableDataFromMatrix(context.sourceData, context.inputRoles);
    if(!sourceRaw){
      reportHeatmapMaterializationFailure({ reason: 'no-data' }, context.reason);
      return false;
    }
    const processed = prepareProcessedDataFromRaw(sourceRaw, context.settings);
    return commitHeatmapMaterialization(context, {
      ok: !!processed?.ok,
      reason: processed?.reason,
      processed
    });
  }

  function cancelHeatmapMaterialization(session, reason){
    const runtime = ensureHeatmapSessionOwnershipShape(session)?.timers?.materialization;
    if(!runtime){ return; }
    runtime.token = (Number(runtime.token) || 0) + 1;
    if(runtime.frameHandle != null){
      Shared.componentLifecycle?.cancelComponentFrame?.(heatmap, runtime.frameHandle);
      try{ global.clearTimeout?.(runtime.frameHandle); }catch(_err){}
      runtime.frameHandle = null;
    }
    runtime.task?.cancel?.(reason || 'heatmap-transform-replaced');
    runtime.task = null;
  }

  function runHeatmapMaterialization(reason, session, token){
    const shaped = ensureHeatmapSessionOwnershipShape(session);
    const runtime = shaped?.timers?.materialization;
    if(!runtime || runtime.token !== token || !isHeatmapSessionActiveForModuleState(shaped)){
      return false;
    }
    const context = prepareHeatmapMaterialization(reason, shaped);
    if(!context){
      return false;
    }
    if(!hasHeatmapDataTransformSelection(context.settings)){
      return clearHeatmapMaterializedSelection(context);
    }
    const workerApi = Shared.Workers;
    if(!workerApi?.isSupported?.() || typeof workerApi.runTask !== 'function'){
      return materializeHeatmapSelectionSynchronously(context);
    }
    const workerKey = 'transform:materialize';
    const workerRecord = {
      componentKey: 'heatmap',
      tabId: shaped.tabId,
      action: 'materializeDataTransform',
      status: 'pending',
      startedAt: Date.now()
    };
    shaped.workers.set(workerKey, workerRecord);
    const task = workerApi.runTask({
      name: `heatmap-transform:${shaped.tabId}`,
      url: HEATMAP_CLUSTER_WORKER.url,
      action: 'materializeDataTransform',
      payload: {
        data: context.sourceData,
        inputRoles: context.inputRoles,
        settings: normalizeHeatmapDataTransformState(context.settings)
      },
      timeoutMs: HEATMAP_TRANSFORM_WORKER_TIMEOUT_MS,
      cancelStrategy: 'terminate'
    });
    runtime.task = task;
    task.then(result => {
      const current = runtime.token === token && isHeatmapSessionActiveForModuleState(shaped);
      shaped.workers.set(workerKey, {
        ...workerRecord,
        status: current ? 'done' : 'stale',
        completedAt: Date.now()
      });
      if(current){
        commitHeatmapMaterialization(context, result);
      }
    }).catch(err => {
      const cancelled = workerApi.isCancellationError?.(err) || runtime.token !== token;
      shaped.workers.set(workerKey, {
        ...workerRecord,
        status: cancelled ? 'cancelled' : 'error',
        completedAt: Date.now()
      });
      if(!cancelled && typeof global.alert === 'function'){
        global.alert('Unable to apply the selected heatmap transformations.');
      }
    }).finally(() => {
      if(runtime.task === task){ runtime.task = null; }
    });
    return true;
  }

  function materializeHeatmapSelectionToDataView(reason){
    const session = ensureHeatmapSessionOwnershipShape(getActiveHeatmapSessionForState());
    if(!session){
      return false;
    }
    cancelHeatmapMaterialization(session, 'heatmap-transform-replaced');
    const runtime = session.timers.materialization;
    const token = runtime.token;
    const scheduleNextFrame = callback => {
      const handle = scheduleHeatmapAsyncFrame(reason || 'heatmap-transform', callback, {
        tabId: session.tabId
      });
      return handle != null ? handle : global.setTimeout?.(callback, 0);
    };
    runtime.frameHandle = scheduleNextFrame(() => {
      if(runtime.token !== token){ return; }
      runtime.frameHandle = scheduleNextFrame(() => {
        runtime.frameHandle = null;
        runHeatmapMaterialization(reason, session, token);
      });
    });
    return true;
  }

  function resolveHeatmapValueScaleStats(stats, overrides, palette){
    const normalizedOverrides = normalizeHeatmapValueScale(overrides);
    const autoMin = Number(stats?.min);
    const autoMax = Number(stats?.max);
    const hasMinOverride = Number.isFinite(normalizedOverrides.min);
    const hasMaxOverride = Number.isFinite(normalizedOverrides.max);
    const customized = hasMinOverride || hasMaxOverride;
    if(palette?.version === 1){
      const domain = resolveHeatmapValueColorDomain(stats, palette);
      return { ...domain, min: domain.domainMin, max: domain.domainMax,
        autoMin, autoMax, customized, hasMinOverride, hasMaxOverride };
    }
    let min = hasMinOverride ? normalizedOverrides.min : autoMin;
    let max = hasMaxOverride ? normalizedOverrides.max : autoMax;

    if(Number.isFinite(min) && Number.isFinite(max) && min > max){
      if(hasMinOverride && hasMaxOverride){
        [min, max] = [max, min];
      }else{
        min = autoMin;
        max = autoMax;
      }
    }

    if(customized && Number.isFinite(min) && Number.isFinite(max) && min === max && autoMin !== autoMax){
      min = autoMin;
      max = autoMax;
    }

    const resolved = {
      min,
      max,
      autoMin,
      autoMax,
      customized,
      hasMinOverride,
      hasMaxOverride
    };
    Object.assign(resolved, resolveHeatmapValueColorDomain(resolved, palette));
    debugLog('Debug: heatmap value scale resolved', resolved);
    return resolved;
  }

  function resolveHeatmapModelValueScale(model, viewOptions){
    if(!model || model.type !== 'values'){
      return null;
    }
    const baseStats = model.valueStats?.stats || {
      min: model.valueStats?.min,
      max: model.valueStats?.max
    };
    const overrideScale = (viewOptions && Object.prototype.hasOwnProperty.call(viewOptions, 'valueScale'))
      ? viewOptions.valueScale
      : model.valueStats?.scale;
    return resolveHeatmapValueScaleStats(baseStats, overrideScale, viewOptions?.palette);
  }

  function computePearson(xs, ys){
    return Shared.numericMoments.pairedGeometry(xs,ys).r;
  }

  const rankValues=values=>Shared.numericMoments.rankValues(values);

  function computeCorrelation(xs, ys, method){
    if(xs.length !== ys.length || xs.length < 2) return NaN;
    if(method === 'spearman'){
      const rankX = rankValues(xs);
      const rankY = rankValues(ys);
      return computePearson(rankX, rankY);
    }
    return computePearson(xs, ys);
  }

  function formatHeatmapSvgNumber(value, precision = 2){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){ return '0'; }
    const digits = Math.max(0, Math.min(8, Math.floor(Number(precision) || 0)));
    const rounded = Number(numeric.toFixed(digits));
    return Object.is(rounded, -0) ? '0' : String(rounded);
  }

  function formatHeatmapExportNumber(value){
    return formatHeatmapSvgNumber(value, 6);
  }

  function normalizeHeatmapDendrogramSegment(axis, fixed, start, end){
    const fixedValue = Number(fixed);
    const startValue = Number(start);
    const endValue = Number(end);
    if(!Number.isFinite(fixedValue) || !Number.isFinite(startValue) || !Number.isFinite(endValue)){
      return null;
    }
    const first = Math.min(startValue, endValue);
    const second = Math.max(startValue, endValue);
    if(Math.abs(second - first) <= 1e-9){
      return null;
    }
    return {
      axis: axis === 'horizontal' ? 'horizontal' : 'vertical',
      fixed: fixedValue,
      start: first,
      end: second
    };
  }

  function appendHeatmapDendrogramBranch(segments, orientation, a, nodeCoord, b){
    if(!Array.isArray(segments) || !a || !b || !nodeCoord){
      return;
    }
    if(orientation === 'horizontal'){
      const firstStem = normalizeHeatmapDendrogramSegment('vertical', a.x, a.y, nodeCoord.y);
      const secondStem = normalizeHeatmapDendrogramSegment('vertical', b.x, b.y, nodeCoord.y);
      const crossbar = normalizeHeatmapDendrogramSegment('horizontal', nodeCoord.y, a.x, b.x);
      if(firstStem){ segments.push(firstStem); }
      if(secondStem){ segments.push(secondStem); }
      if(crossbar){ segments.push(crossbar); }
      return;
    }
    const firstStem = normalizeHeatmapDendrogramSegment('horizontal', a.y, a.x, nodeCoord.x);
    const secondStem = normalizeHeatmapDendrogramSegment('horizontal', b.y, b.x, nodeCoord.x);
    const crossbar = normalizeHeatmapDendrogramSegment('vertical', nodeCoord.x, a.y, b.y);
    if(firstStem){ segments.push(firstStem); }
    if(secondStem){ segments.push(secondStem); }
    if(crossbar){ segments.push(crossbar); }
  }

  function mergeHeatmapDendrogramSegments(segments, precision = 4){
    const buckets = new Map();
    const digits = Math.max(2, Math.min(8, Math.floor(Number(precision) || 4)));
    const quantize = value => Number(Number(value).toFixed(digits));
    (Array.isArray(segments) ? segments : []).forEach(segment => {
      if(!segment){ return; }
      const axis = segment.axis === 'horizontal' ? 'horizontal' : 'vertical';
      const fixed = quantize(segment.fixed);
      const start = quantize(Math.min(segment.start, segment.end));
      const end = quantize(Math.max(segment.start, segment.end));
      if(!Number.isFinite(fixed) || !Number.isFinite(start) || !Number.isFinite(end) || end - start <= 1e-9){
        return;
      }
      const key = `${axis}:${fixed}`;
      if(!buckets.has(key)){
        buckets.set(key, { axis, fixed, intervals: [] });
      }
      buckets.get(key).intervals.push([start, end]);
    });
    const epsilon = Math.pow(10, -digits) * 1.5;
    const merged = [];
    buckets.forEach(bucket => {
      const intervals = bucket.intervals.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
      let current = null;
      intervals.forEach(interval => {
        if(!current){
          current = interval.slice();
          return;
        }
        if(interval[0] <= current[1] + epsilon){
          current[1] = Math.max(current[1], interval[1]);
          return;
        }
        merged.push({ axis: bucket.axis, fixed: bucket.fixed, start: current[0], end: current[1] });
        current = interval.slice();
      });
      if(current){
        merged.push({ axis: bucket.axis, fixed: bucket.fixed, start: current[0], end: current[1] });
      }
    });
    return merged.sort((left, right) => (
      left.axis.localeCompare(right.axis)
      || left.fixed - right.fixed
      || left.start - right.start
      || left.end - right.end
    ));
  }

  function buildHeatmapDendrogramPath(segments, precision = 4){
    return (Array.isArray(segments) ? segments : []).map(segment => {
      const fixed = formatHeatmapSvgNumber(segment.fixed, precision);
      const start = formatHeatmapSvgNumber(segment.start, precision);
      const end = formatHeatmapSvgNumber(segment.end, precision);
      return segment.axis === 'horizontal'
        ? `M${start} ${fixed}H${end}`
        : `M${fixed} ${start}V${end}`;
    }).join('');
  }

  function parseHeatmapDendrogramPath(pathData){
    const numberPattern = '([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?)';
    const segmentPattern = new RegExp(
      `M\\s*${numberPattern}[\\s,]+${numberPattern}\\s*([HV])\\s*${numberPattern}`,
      'gi'
    );
    const segments = [];
    let match = null;
    while((match = segmentPattern.exec(String(pathData || '')))){
      const first = Number(match[1]);
      const second = Number(match[2]);
      const command = String(match[3] || '').toUpperCase();
      const end = Number(match[4]);
      const segment = command === 'H'
        ? normalizeHeatmapDendrogramSegment('horizontal', second, first, end)
        : normalizeHeatmapDendrogramSegment('vertical', first, second, end);
      if(segment){
        segments.push(segment);
      }
    }
    return segments;
  }

  function computeHeatmapDendrogramEffectiveDistances(tree){
    if(!tree){
      return { distances: new Map(), maxDistance: 0, inversionCount: 0 };
    }
    const distances = new Map();
    const stack = [{ node: tree, visited: false }];
    let maxDistance = 0;
    let inversionCount = 0;
    while(stack.length){
      const entry = stack.pop();
      const node = entry?.node || null;
      if(!node){ continue; }
      const isLeaf = !node.left || !node.right;
      if(isLeaf){
        distances.set(node, 0);
        continue;
      }
      if(!entry.visited){
        stack.push({ node, visited: true });
        stack.push({ node: node.right, visited: false });
        stack.push({ node: node.left, visited: false });
        continue;
      }
      const leftDistance = Number(distances.get(node.left)) || 0;
      const rightDistance = Number(distances.get(node.right)) || 0;
      const rawDistance = Math.max(0, Number(node.distance) || 0);
      const childDistance = Math.max(leftDistance, rightDistance);
      if(rawDistance + 1e-10 < childDistance){
        inversionCount += 1;
      }
      const effectiveDistance = Math.max(rawDistance, childDistance);
      distances.set(node, effectiveDistance);
      maxDistance = Math.max(maxDistance, effectiveDistance);
    }
    return { distances, maxDistance, inversionCount };
  }

  function buildHeatmapDendrogramGeometry({
    tree,
    order,
    startX,
    startY,
    length,
    cellSize,
    cellStep,
    maxDistance,
    orientation = 'vertical',
    direction = 1
  } = {}){
    if(!tree || !Array.isArray(order) || order.length === 0 || !Number.isFinite(length) || length <= 0){
      return null;
    }
    const orderIndex = new Map();
    order.forEach((itemIndex, position) => {
      orderIndex.set(itemIndex, position);
    });
    const leafStep = Number.isFinite(Number(cellStep)) && Number(cellStep) > 0
      ? Number(cellStep)
      : (Number.isFinite(Number(cellSize)) && Number(cellSize) > 0 ? Number(cellSize) : 1);
    const effective = computeHeatmapDendrogramEffectiveDistances(tree);
    const safeMaxDistance = Math.max(
      Number(maxDistance) > 0 ? Number(maxDistance) : 0,
      effective.maxDistance,
      Number.EPSILON
    );
    const positions = new Map();
    const rawSegments = [];
    const axisDirection = Number(direction) < 0 ? -1 : 1;
    const stack = [{ node: tree, visited: false }];
    let branchCount = 0;
    while(stack.length){
      const entry = stack.pop();
      const node = entry?.node || null;
      if(!node){ continue; }
      const isLeaf = !node.left || !node.right;
      if(isLeaf){
        const rawIndex = Array.isArray(node.indices) ? node.indices[0] : null;
        const orderPos = orderIndex.has(rawIndex) ? orderIndex.get(rawIndex) : 0;
        if(orientation === 'horizontal'){
          positions.set(node, {
            x: startX + orderPos * leafStep + leafStep / 2,
            y: startY,
            distance: 0
          });
        }else{
          positions.set(node, {
            x: startX,
            y: startY + orderPos * leafStep + leafStep / 2,
            distance: 0
          });
        }
        continue;
      }
      if(!entry.visited){
        stack.push({ node, visited: true });
        stack.push({ node: node.right, visited: false });
        stack.push({ node: node.left, visited: false });
        continue;
      }
      const leftPos = positions.get(node.left);
      const rightPos = positions.get(node.right);
      if(!leftPos || !rightPos){
        continue;
      }
      const distance = Number(effective.distances.get(node)) || 0;
      if(orientation === 'horizontal'){
        const nodeY = startY + axisDirection * (distance / safeMaxDistance) * length;
        const nodeX = (leftPos.x + rightPos.x) / 2;
        appendHeatmapDendrogramBranch(rawSegments, 'horizontal', leftPos, { x: nodeX, y: nodeY }, rightPos);
        positions.set(node, { x: nodeX, y: nodeY, distance });
      }else{
        const nodeX = startX + axisDirection * (distance / safeMaxDistance) * length;
        const nodeY = (leftPos.y + rightPos.y) / 2;
        appendHeatmapDendrogramBranch(rawSegments, 'vertical', leftPos, { x: nodeX, y: nodeY }, rightPos);
        positions.set(node, { x: nodeX, y: nodeY, distance });
      }
      branchCount += 1;
    }
    const segments = mergeHeatmapDendrogramSegments(rawSegments, 4);
    return {
      root: positions.get(tree) || null,
      leafStep,
      branchCount,
      rawSegmentCount: rawSegments.length,
      segmentCount: segments.length,
      inversionCount: effective.inversionCount,
      direction: axisDirection,
      maxDistance: safeMaxDistance,
      segments,
      path: buildHeatmapDendrogramPath(segments, 4)
    };
  }

  function renderDendrogram({
    doc,
    defs,
    svg,
    ownerTabId,
    clipBounds,
    parent,
    tree,
    order,
    startX,
    startY,
    length,
    cellSize,
    cellStep,
    maxDistance,
    orientation = 'vertical',
    direction = 1,
    strokeWidth = 1.5
  }){
    const hasBasics = doc && parent && tree && Array.isArray(order) && order.length > 0;
    if(!hasBasics || !Number.isFinite(length) || length <= 0){
      debugLog('Debug: heatmap renderDendrogram skipped', {
        hasBasics,
        startX,
        startY,
        length,
        orientation
      });
      return null;
    }
    const geometry = buildHeatmapDendrogramGeometry({
      tree,
      order,
      startX,
      startY,
      length,
      cellSize,
      cellStep,
      maxDistance,
      orientation,
      direction
    });
    if(!geometry){
      return null;
    }
    const settings = heatmapDendrogramStyle(
      getHeatmapDendrogramSettings(heatmapSessionsByTabId.get(ownerTabId)), orientation === 'vertical' ? 'row' : 'column');
    const dendrogramColor = settings.color || DEFAULT_DENDROGRAM_COLOR;
    const group = doc.createElementNS(NS, 'g');
    group.setAttribute('class', 'heatmap-dendrogram');
    group.setAttribute('data-dendrogram-orientation', orientation);
    group.setAttribute('data-dendrogram-direction', geometry.direction < 0 ? 'reverse' : 'forward');
    group.setAttribute('data-heatmap-vector-overlay', '1');
    group.setAttribute('fill', 'none');
    group.setAttribute('stroke', dendrogramColor);
    group.setAttribute('stroke-width', String(strokeWidth));
    // Every compact branch is an independent subpath. Square caps overlap at
    // shared endpoints; the allocated dendrogram clip keeps terminal caps out
    // of the matrix without changing branch coordinates.
    group.setAttribute('stroke-linecap', 'square');
    group.setAttribute('stroke-linejoin', 'miter');
    group.setAttribute('shape-rendering', 'geometricPrecision');
    group.setAttribute('vector-effect', 'non-scaling-stroke');
    group.setAttribute('data-dendrogram-branch-count', String(geometry.branchCount));
    group.setAttribute('data-dendrogram-segment-count', String(geometry.segmentCount));
    group.setAttribute('data-dendrogram-raw-segment-count', String(geometry.rawSegmentCount));
    group.setAttribute('data-dendrogram-inversion-count', String(geometry.inversionCount));
    const clipId = buildHeatmapDendrogramClipId(ownerTabId, svg, orientation);
    if(defs && clipId){
      const clipPath = doc.createElementNS(NS, 'clipPath');
      clipPath.setAttribute('id', clipId);
      clipPath.setAttribute('clipPathUnits', 'userSpaceOnUse');
      const clipRect = doc.createElementNS(NS, 'rect');
      const boundsX = Number(clipBounds?.x) || 0;
      const boundsY = Number(clipBounds?.y) || 0;
      const boundsWidth = Math.max(0, Number(clipBounds?.width) || 0);
      const boundsHeight = Math.max(0, Number(clipBounds?.height) || 0);
      const growsBackward = geometry.direction < 0;
      if(orientation === 'horizontal'){
        clipRect.setAttribute('x', formatHeatmapSvgNumber(boundsX, 4));
        clipRect.setAttribute('width', formatHeatmapSvgNumber(boundsWidth, 4));
        const clipY = growsBackward ? boundsY : startY;
        const clipBottom = growsBackward ? startY : boundsY + boundsHeight;
        clipRect.setAttribute('y', formatHeatmapSvgNumber(clipY, 4));
        clipRect.setAttribute('height', formatHeatmapSvgNumber(Math.max(0, clipBottom - clipY), 4));
      }else{
        const clipX = growsBackward ? boundsX : startX;
        const clipRight = growsBackward ? startX : boundsX + boundsWidth;
        clipRect.setAttribute('x', formatHeatmapSvgNumber(clipX, 4));
        clipRect.setAttribute('width', formatHeatmapSvgNumber(Math.max(0, clipRight - clipX), 4));
        clipRect.setAttribute('y', formatHeatmapSvgNumber(boundsY, 4));
        clipRect.setAttribute('height', formatHeatmapSvgNumber(boundsHeight, 4));
      }
      clipPath.appendChild(clipRect);
      defs.appendChild(clipPath);
      group.setAttribute('clip-path', `url(#${clipId})`);
      group.setAttribute('data-dendrogram-matrix-boundary-clipped', 'true');
    }
    if(geometry.path){
      const path = doc.createElementNS(NS, 'path');
      path.setAttribute('d', geometry.path);
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      path.setAttribute('data-dendrogram-branch-count', String(geometry.branchCount));
      path.setAttribute('data-dendrogram-segment-count', String(geometry.segmentCount));
      group.appendChild(path);
    }
    parent.appendChild(group);
    if(dendrogramControls && typeof dendrogramControls.registerDendrogramElement === 'function'){
      dendrogramControls.registerDendrogramElement(group, createDendrogramControlConfig(orientation, ownerTabId));
      debugLog('Debug: heatmap dendrogram registered with controls', { orientation });
    }
    debugLog('Debug: heatmap renderDendrogram complete', {
      orientation,
      startX,
      startY,
      length,
      requestedMaxDistance: maxDistance,
      effectiveMaxDistance: geometry.maxDistance,
      root: geometry.root,
      leafCount: order.length,
      branchCount: geometry.branchCount,
      rawSegmentCount: geometry.rawSegmentCount,
      segmentCount: geometry.segmentCount,
      inversionCount: geometry.inversionCount,
      leafStep: geometry.leafStep
    });
    return group;
  }

  function textColorForBackground(fill){
    const rgb = hexToRgb(fill.startsWith('#') ? fill : (() => {
      const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(fill);
      if(m){
        return `#${Number(m[1]).toString(16).padStart(2,'0')}${Number(m[2]).toString(16).padStart(2,'0')}${Number(m[3]).toString(16).padStart(2,'0')}`;
      }
      return '#d0d0d0';
    })());
    const luminance = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
    return luminance > 160 ? '#222' : '#fff';
  }

  function shouldUseHeatmapCellCanvas({ modelType, rowCount, columnCount, showCellText } = {}){
    if(modelType !== 'values'){
      return false;
    }
    const rows = Math.max(0, Number(rowCount) || 0);
    const columns = Math.max(0, Number(columnCount) || 0);
    const cellCount = rows * columns;
    const estimatedNodeCost = cellCount * (showCellText ? 2 : 1);
    return cellCount >= HEATMAP_CANVAS_CELL_THRESHOLD
      || estimatedNodeCost >= HEATMAP_CANVAS_NODE_COST_THRESHOLD;
  }

  function clampHeatmapNumber(value, min, max){
    const numeric = Number(value);
    const lower = Number.isFinite(Number(min)) ? Number(min) : -Infinity;
    const upper = Number.isFinite(Number(max)) ? Number(max) : Infinity;
    if(!Number.isFinite(numeric)){
      return lower;
    }
    return Math.min(upper, Math.max(lower, numeric));
  }

  function resolveHeatmapRowLabelLegendGapPx(fontSizePx){
    const fontSize = Math.max(1, Number(fontSizePx) || DEFAULT_HEATMAP_FONT_SIZE_PT);
    return clampHeatmapNumber(
      Math.round(fontSize * HEATMAP_ROW_LABEL_LEGEND_GAP_FACTOR),
      HEATMAP_ROW_LABEL_LEGEND_GAP_MIN_PX,
      HEATMAP_ROW_LABEL_LEGEND_GAP_MAX_PX
    );
  }

  function resolveHeatmapProjectedRowLabelRail({
    maxRowLabelWidthPx = 42,
    rowLabelFontSizePx = DEFAULT_HEATMAP_FONT_SIZE_PT,
    rowLabelDisplayScale = 1,
    rowLabelPaddingPx = 6,
    rowLabels = 'right'
  } = {}){
    const displayScale = Number.isFinite(Number(rowLabelDisplayScale)) && Number(rowLabelDisplayScale) > 0
      ? Number(rowLabelDisplayScale)
      : 1;
    const labelPaddingPx = Math.max(0, Number(rowLabelPaddingPx) || 0);
    const displayedLabelWidthPx = Math.max(0, Number(maxRowLabelWidthPx) || 0) * displayScale;
    const displayedFontSizePx = Math.max(1, Number(rowLabelFontSizePx) || DEFAULT_HEATMAP_FONT_SIZE_PT) * displayScale;
    return {
      displayScale,
      displayedLabelWidthPx,
      displayedFontSizePx,
      labelPaddingPx,
      labelColumnWidthPx: rowLabels === 'hidden' ? 0 : labelPaddingPx + displayedLabelWidthPx,
      legendGapPx: resolveHeatmapRowLabelLegendGapPx(displayedFontSizePx)
    };
  }

  function resolveHeatmapProjectedRowLabelScale({
    metrics,
    scaleX = 1,
    scaleY = 1,
    rendererAspectLocked = false,
    independentLabels = false,
    rowLabels = 'right'
  } = {}){
    if(rowLabels === 'hidden') return 1;
    const rawScaleX = Number.isFinite(Number(scaleX)) && Number(scaleX) > 0 ? Number(scaleX) : 1;
    const rawScaleY = Number.isFinite(Number(scaleY)) && Number(scaleY) > 0 ? Number(scaleY) : 1;
    const lockedScale = Math.min(rawScaleX, rawScaleY);
    const projectedScaleX = rendererAspectLocked ? lockedScale : rawScaleX;
    const projectedScaleY = rendererAspectLocked ? lockedScale : rawScaleY;
    const fallbackScale = rendererAspectLocked
      ? lockedScale
      : (Math.sqrt(projectedScaleX * projectedScaleY) || 1);
    const roleScales = resolveHeatmapRoleTextScales({
      metrics,
      scaleX: projectedScaleX,
      scaleY: projectedScaleY,
      fallbackScale,
      independentLabels
    });
    if(Number.isFinite(roleScales?.rowLabel) && roleScales.rowLabel > 0){
      return roleScales.rowLabel;
    }
    return resolveHeatmapReadableTextScale({
      metrics,
      scaleX: projectedScaleX,
      scaleY: projectedScaleY,
      fallbackScale
    }).textScale;
  }

  // Both scene solvers reserve the same four bands around the matrix. Assign
  // those measured bands to their chosen sides before drawing any content.
  // Moving labels swaps the opposite dendrogram band; cell pitch is unchanged.
  function placeHeatmapLabelBands(layout, value){
    const appearance = normalizeHeatmapMatrixAppearance(value);
    const left = appearance.rowLabels === 'left';
    const hidden = appearance.rowLabels === 'hidden';
    const bottom = appearance.columnLabels === 'bottom';
    const columnDendrogramBand = layout.columnDendroHeight
      ? layout.columnDendroHeight + layout.dendrogramPadding : 0;
    return {
      ...layout,
      dataStartX: layout.dataStartX + (left ? layout.labelColumnWidth - layout.rowDendroWidth : 0),
      dataStartY: layout.dataStartY + (bottom ? columnDendrogramBand - layout.labelRowHeight : 0),
      rightMatrixBand: left ? layout.rowDendroWidth : (hidden ? 0 : layout.labelColumnWidth)
    };
  }

  function resolveHeatmapColorBarTargets(appearance, automaticGap){
    const settings = normalizeHeatmapMatrixAppearance(appearance);
    return {
      scalePadding: settings.colorBarGapPx ?? automaticGap,
      scaleWidth: settings.colorBarWidthPx ?? HEATMAP_COLOR_SCALE_WIDTH_PX,
      scaleTickLength: settings.colorBarTickPx ?? HEATMAP_COLOR_SCALE_TICK_LENGTH_PX
    };
  }

  function resolveHeavyHeatmapSceneLayout(options = {}){
    const rowCount = Math.max(1, Number(options.rowCount) || 1);
    const columnCount = Math.max(1, Number(options.columnCount) || 1);
    const frameWidth = clampHeatmapNumber(
      options.frameWidth,
      HEATMAP_HEAVY_SCENE_MIN_WIDTH,
      HEATMAP_HEAVY_SCENE_MAX_WIDTH
    );
    const frameHeight = clampHeatmapNumber(
      options.frameHeight,
      HEATMAP_HEAVY_SCENE_MIN_HEIGHT,
      HEATMAP_HEAVY_SCENE_MAX_HEIGHT
    );
    const titleFontSize = Math.max(8, Number(options.titleFontSize) || 16);
    const titleAdditionalExtent = Math.max(0, Number(options.titleAdditionalExtent) || 0);
    const rowFontSize = Math.max(6, Number(options.maxRowLabelFontSize) || 12);
    const columnFontSize = Math.max(6, Number(options.maxColumnLabelFontSize) || 12);
    const scaleFontSize = Math.max(6, Number(options.scaleFontSize) || 12);
    const outerPadding = clampHeatmapNumber(Math.round(titleFontSize * 0.75), 10, 24);
    const horizontalEdgePadding = chartStyle.resolveGraphHorizontalEdgePadding
      ? chartStyle.resolveGraphHorizontalEdgePadding()
      : 8;
    const titleGap = clampHeatmapNumber(Math.round(titleFontSize * 0.38), 6, 14);
    const titleHeight = clampHeatmapNumber(Math.round(titleFontSize * 1.15), 16, 34) + titleAdditionalExtent;
    const columnLabelPadding = clampHeatmapNumber(Math.round(columnFontSize * 0.45), 5, 12);
    const columnLabelDescenderPad = clampHeatmapNumber(Math.ceil(columnFontSize * 0.25), 3, 8);
    const maxColumnLabelReserve = Math.max(42, Math.min(140, frameHeight * 0.30));
    const labelRowHeight = clampHeatmapNumber(
      Math.ceil((options.matrixAppearance?.columnRotation === 'horizontal' ? columnFontSize * 1.15
        : (Number(options.maxColumnLabelWidth) || 0)) + columnLabelPadding * 2 + columnLabelDescenderPad),
      Math.max(38, columnFontSize * 2.6),
      maxColumnLabelReserve
    );
    const dendrogramGap = 8;
    const rowDendroWidth = options.showRowDendrogram
      ? clampHeatmapNumber(Math.round(frameWidth * 0.13), 42, 88)
      : 0;
    const columnDendroHeight = options.showColumnDendrogram
      ? clampHeatmapNumber(Math.round(frameHeight * 0.12), 34, 72)
      : 0;
    const scaleLabelReservePx = Math.max(48, Math.ceil(scaleFontSize * 3));
    const baseReservedLeft = horizontalEdgePadding + rowDendroWidth;
    const baseReservedRight = horizontalEdgePadding;
    const bottomPadding = outerPadding;
    const dataStartX = baseReservedLeft;
    const dataStartY = outerPadding + titleHeight + titleGap + labelRowHeight;
    const totalHeight = frameHeight + titleAdditionalExtent;
    const reservedBottom = bottomPadding
      + (columnDendroHeight ? columnDendroHeight + dendrogramGap : 0);
    const heatmapHeight = Math.max(64, totalHeight - dataStartY - reservedBottom);
    const drawableFrame = options.drawableFrame || { width: frameWidth, height: frameHeight };
    const rawScaleX = Number(drawableFrame.width) > 0 ? Number(drawableFrame.width) / frameWidth : 1;
    const rawScaleY = Number(drawableFrame.height) > 0 ? Number(drawableFrame.height) / frameHeight : 1;
    const geometryScaleY = options.rendererAspectLocked
      ? Math.min(rawScaleX, rawScaleY)
      : rawScaleY;
    const labelMatrixGapDisplayPx = columnLabelPadding * geometryScaleY;
    const buildHorizontalLayout = rowLabelDisplayScale => {
      const projectedRail = resolveHeatmapProjectedRowLabelRail({
        maxRowLabelWidthPx: options.maxRowLabelWidth,
        rowLabelFontSizePx: rowFontSize,
        rowLabelDisplayScale,
        rowLabelPaddingPx: labelMatrixGapDisplayPx,
        rowLabels: options.matrixAppearance?.rowLabels
      });
      const colorBar = resolveHeatmapColorBarTargets(options.matrixAppearance, projectedRail.legendGapPx);
      const rightRailTargetWidth = projectedRail.labelColumnWidthPx
        + colorBar.scalePadding
        + colorBar.scaleWidth
        + colorBar.scaleTickLength
        + HEATMAP_COLOR_SCALE_TICK_LABEL_GAP_PX
        + scaleLabelReservePx;
      const rightRail = resolveHeatmapRightRailLayout({
        baseTotalWidth: frameWidth - rightRailTargetWidth,
        totalHeight: frameHeight,
        drawableFrame,
        rendererAspectLocked: !!options.rendererAspectLocked,
        maxRowLabelWidthPx: options.maxRowLabelWidth,
        rowLabelFontSizePx: rowFontSize,
        rowLabelDisplayScale,
        rowLabelPaddingDisplayPx: labelMatrixGapDisplayPx,
        matrixAppearance: options.matrixAppearance,
        scaleLabelReservePx
      });
      const scaleLabelGap = rightRail.scaleTickLength
        + rightRail.scaleTickLabelGap
        + rightRail.scaleLabelReserve;
      const reservedRight = baseReservedRight
        + rightRail.labelColumnWidth
        + rightRail.scalePadding
        + rightRail.scaleWidth
        + scaleLabelGap;
      const heatmapWidth = Math.max(48, frameWidth - dataStartX - reservedRight);
      return { ...rightRail, scaleLabelGap, heatmapWidth };
    };
    // Correlation rows share the column-label scale. Solve the rail and cell width
    // together so longer labels reserve their rendered width instead of overlapping
    // the legend.
    let horizontal = buildHorizontalLayout(1);
    let rowLabelDisplayScale = 1;
    for(let pass = 0; pass < 8; pass += 1){
      const nextScale = resolveHeatmapProjectedRowLabelScale({
        metrics: {
          normalizedHeavyScene: true,
          rowCount,
          columnCount,
          cellSize: Math.max(1, Math.min(horizontal.heatmapWidth / columnCount, heatmapHeight / rowCount)),
          cellWidth: horizontal.heatmapWidth / columnCount,
          cellHeight: heatmapHeight / rowCount,
          maxRowLabelFontSize: rowFontSize,
          maxColumnLabelFontSize: columnFontSize,
          rowLabelDisplaySizeOverride: options.rowLabelDisplaySizeOverride === true,
          columnLabelDisplaySizeOverride: options.columnLabelDisplaySizeOverride === true
        },
        scaleX: rawScaleX,
        scaleY: rawScaleY,
        rendererAspectLocked: false,
        independentLabels: options.independentLabels === true,
        rowLabels: options.matrixAppearance?.rowLabels
      });
      if(Math.abs(nextScale - rowLabelDisplayScale) < 0.0001){
        break;
      }
      rowLabelDisplayScale = nextScale;
      horizontal = buildHorizontalLayout(rowLabelDisplayScale);
    }
    const {
      labelColumnWidth,
      scaleWidth,
      scalePadding,
      scaleTickLength,
      scaleTickLabelGap,
      scaleLabelReserve,
      scaleLabelGap,
      heatmapWidth
    } = horizontal;
    return placeHeatmapLabelBands({
      normalized: true,
      totalWidth: frameWidth,
      totalHeight,
      matrixLeft: horizontalEdgePadding,
      matrixTop: outerPadding + titleHeight + titleGap,
      dataStartX,
      dataStartY,
      heatmapWidth,
      heatmapHeight,
      cellWidth: heatmapWidth / columnCount,
      cellHeight: heatmapHeight / rowCount,
      labelColumnWidth,
      rowLabelDisplayScale,
      labelMatrixGapDisplayPx,
      scaleGapDisplayPx: horizontal.scaleGapDisplayPx,
      labelRowHeight,
      labelPaddingX: columnLabelPadding,
      labelPaddingY: columnLabelPadding,
      labelDescenderPadY: columnLabelDescenderPad,
      rowDendroWidth,
      columnDendroHeight,
      dendrogramPadding: dendrogramGap,
      scaleWidth,
      scalePadding,
      scaleTickLength,
      scaleTickLabelGap,
      scaleLabelReserve,
      scaleLabelGap,
      outerPadding,
      titleGap,
      aspectAdjust: { adjustX: 1, adjustY: 1, scaleX: 1, scaleY: 1, textScale: 1, scaleMode: 'normalized' }
    }, options.matrixAppearance);
  }

  function resolveHeatmapCanvasBitmapSize({
    rowCount,
    columnCount,
    heatmapWidth,
    heatmapHeight,
    totalWidth,
    totalHeight,
    drawableFrame
  } = {}){
    const rows = Math.max(1, Number(rowCount) || 1);
    const columns = Math.max(1, Number(columnCount) || 1);
    const logicalWidth = Math.max(1, Number(heatmapWidth) || columns);
    const logicalHeight = Math.max(1, Number(heatmapHeight) || rows);
    const frameWidth = Math.max(1, Number(drawableFrame?.width) || logicalWidth);
    const frameHeight = Math.max(1, Number(drawableFrame?.height) || logicalHeight);
    const viewWidth = Math.max(1, Number(totalWidth) || logicalWidth);
    const viewHeight = Math.max(1, Number(totalHeight) || logicalHeight);
    const dpr = Math.max(1, Math.min(HEATMAP_CANVAS_DPR_CAP, Number(global.devicePixelRatio) || 1));
    const projectedWidth = Math.max(1, logicalWidth * (frameWidth / viewWidth));
    const projectedHeight = Math.max(1, logicalHeight * (frameHeight / viewHeight));
    let width = Math.ceil(Math.max(projectedWidth * dpr, Math.min(columns, HEATMAP_CANVAS_MIN_AXIS_RESOLUTION)));
    let height = Math.ceil(Math.max(projectedHeight * dpr, Math.min(rows, HEATMAP_CANVAS_MIN_AXIS_RESOLUTION)));
    const dimensionScale = Math.min(1, HEATMAP_CANVAS_MAX_DIMENSION / Math.max(width, height));
    if(dimensionScale < 1){
      width = Math.max(1, Math.floor(width * dimensionScale));
      height = Math.max(1, Math.floor(height * dimensionScale));
    }
    const pixelScale = Math.min(1, Math.sqrt(HEATMAP_CANVAS_MAX_PIXELS / Math.max(1, width * height)));
    if(pixelScale < 1){
      width = Math.max(1, Math.floor(width * pixelScale));
      height = Math.max(1, Math.floor(height * pixelScale));
    }
    return {
      width,
      height,
      dpr,
      projectedWidth,
      projectedHeight
    };
  }

  function paintHeatmapCellCanvas(canvas, orderedCells, options = {}){
    const ctx = canvas?.getContext?.('2d');
    if(!ctx || typeof ctx.fillRect !== 'function'){
      return false;
    }
    const rowCount = Math.max(1, Number(options.rowCount) || 1);
    const columnCount = Math.max(1, Number(options.columnCount) || 1);
    const bitmapWidth = Math.max(1, Number(canvas.width) || 1);
    const bitmapHeight = Math.max(1, Number(canvas.height) || 1);
    const appearanceAdapter = Shared.themeRuntime?.createAppearanceAdapter?.(options.appearance) || null;
    const cellPixelWidth = bitmapWidth / columnCount;
    const cellPixelHeight = bitmapHeight / rowCount;
    const drawText = !!options.showCellText && cellPixelWidth >= 10 && cellPixelHeight >= 7;
    const requestedFontSize = Number(options.cellValueFontSize);
    const scaledFontSize = Math.max(4, Math.min(
      cellPixelHeight * 0.72,
      (Number.isFinite(requestedFontSize) && requestedFontSize > 0 ? requestedFontSize : 8)
        * (bitmapHeight / Math.max(1, Number(options.heatmapHeight) || bitmapHeight))
    ));
    ctx.clearRect?.(0, 0, bitmapWidth, bitmapHeight);
    ctx.imageSmoothingEnabled = false;
    if(drawText){
      ctx.font = `${scaledFontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      const y0 = Math.floor((rowIndex * bitmapHeight) / rowCount);
      const y1 = Math.max(y0 + 1, Math.ceil(((rowIndex + 1) * bitmapHeight) / rowCount));
      for(let columnIndex = 0; columnIndex < columnCount; columnIndex += 1){
        const x0 = Math.floor((columnIndex * bitmapWidth) / columnCount);
        const x1 = Math.max(x0 + 1, Math.ceil(((columnIndex + 1) * bitmapWidth) / columnCount));
        const cell = orderedCells[rowIndex]?.[columnIndex] || {};
        const sourceFill = cell.fill || '#d0d0d0';
        const fill = appearanceAdapter?.resolvePaint(sourceFill, 'quantitative') || sourceFill;
        ctx.fillStyle = fill;
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        if(drawText){
          const text = String(cell.displayText || '').trim();
          if(text){
            const textWidth = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : text.length * scaledFontSize * 0.6;
            if(textWidth <= Math.max(1, (x1 - x0) - 2)){
              ctx.fillStyle = appearanceAdapter?.resolveTextColor(fill) || textColorForBackground(fill);
              ctx.fillText?.(text, (x0 + x1) / 2, (y0 + y1) / 2);
            }
          }
        }
      }
    }
    if(options.matrixAppearance?.cellGrid !== false && cellPixelWidth >= 3 && cellPixelHeight >= 3 && typeof ctx.beginPath === 'function'){
      ctx.beginPath();
      for(let columnIndex = 1; columnIndex < columnCount; columnIndex += 1){
        const x = Math.round((columnIndex * bitmapWidth) / columnCount) + 0.5;
        ctx.moveTo?.(x, 0);
        ctx.lineTo?.(x, bitmapHeight);
      }
      for(let rowIndex = 1; rowIndex < rowCount; rowIndex += 1){
        const y = Math.round((rowIndex * bitmapHeight) / rowCount) + 0.5;
        ctx.moveTo?.(0, y);
        ctx.lineTo?.(bitmapWidth, y);
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke?.();
    }
    return true;
  }

  function appendHeatmapCanvasCellLayer(cellLayer, orderedCells, options = {}){
    const doc = options.doc || global.document;
    if(!cellLayer || !doc || typeof doc.createElement !== 'function'){
      return false;
    }
    const bitmap = resolveHeatmapCanvasBitmapSize(options);
    const canvas = doc.createElement('canvas');
    canvas.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.setAttribute('width', String(bitmap.width));
    canvas.setAttribute('height', String(bitmap.height));
    canvas.setAttribute('data-resolution-scale', String(bitmap.dpr));
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    canvas.style.background = 'transparent';
    if(!paintHeatmapCellCanvas(canvas, orderedCells, options)){
      return false;
    }
    const foreignObject = doc.createElementNS(NS, 'foreignObject');
    foreignObject.setAttribute('x', String(options.dataStartX));
    foreignObject.setAttribute('y', String(options.dataStartY));
    foreignObject.setAttribute('width', String(options.heatmapWidth));
    foreignObject.setAttribute('height', String(options.heatmapHeight));
    foreignObject.setAttribute('data-point-renderer', 'heatmap-canvas');
    foreignObject.setAttribute('data-heatmap-canvas-surface', '1');
    foreignObject.appendChild(canvas);
    cellLayer.appendChild(foreignObject);

    cellLayer.setAttribute('data-render-mode', 'canvas');
    const cellWidth = Number.isFinite(Number(options.cellWidth)) && Number(options.cellWidth) > 0
      ? Number(options.cellWidth)
      : Number(options.cellSize);
    const cellHeight = Number.isFinite(Number(options.cellHeight)) && Number(options.cellHeight) > 0
      ? Number(options.cellHeight)
      : Number(options.cellSize);
    const compatibilityCellSize = Math.min(cellWidth, cellHeight);
    const showCellGrid = options.matrixAppearance?.cellGrid !== false
      && (bitmap.width / Math.max(1, options.columnCount)) >= 3
      && (bitmap.height / Math.max(1, options.rowCount)) >= 3;
    cellLayer.setAttribute('data-heatmap-row-count', String(options.rowCount));
    cellLayer.setAttribute('data-heatmap-column-count', String(options.columnCount));
    cellLayer.setAttribute('data-heatmap-cell-size', String(compatibilityCellSize));
    cellLayer.setAttribute('data-heatmap-cell-width', String(cellWidth));
    cellLayer.setAttribute('data-heatmap-cell-height', String(cellHeight));
    cellLayer.setAttribute('data-heatmap-data-start-x', String(options.dataStartX));
    cellLayer.setAttribute('data-heatmap-data-start-y', String(options.dataStartY));
    cellLayer.setAttribute('data-heatmap-width', String(options.heatmapWidth));
    cellLayer.setAttribute('data-heatmap-height', String(options.heatmapHeight));
    cellLayer.setAttribute('data-heatmap-cell-font-size', String(options.cellValueFontSize));
    cellLayer.setAttribute('data-heatmap-show-cell-text', options.showCellText ? 'true' : 'false');
    cellLayer.setAttribute('data-heatmap-show-cell-grid', showCellGrid ? 'true' : 'false');
    cellLayer.__heatmapCanvasVectorExportState = {
      orderedCells,
      rowCount: options.rowCount,
      columnCount: options.columnCount,
      cellSize: compatibilityCellSize,
      cellWidth,
      cellHeight,
      dataStartX: options.dataStartX,
      dataStartY: options.dataStartY,
      heatmapWidth: options.heatmapWidth,
      heatmapHeight: options.heatmapHeight,
      cellValueFontSize: options.cellValueFontSize,
      showCellText: !!options.showCellText,
      showCellGrid,
      appearance: options.appearance || null
    };
    return true;
  }

  function bindHeatmapCellKeyboardNavigation(hitLayer, options = {}){
    if(!hitLayer){ return false; }
    const rowCount = Math.max(0, Number(options.rowCount) || 0);
    const columnCount = Math.max(0, Number(options.columnCount) || 0);
    const ownerTabId = String(options.ownerTabId || '').trim();
    if(!rowCount || !columnCount || !ownerTabId){ return false; }
    const navigation = hitLayer.__heatmapKeyboardNavigation || {
      rowIndex: 0,
      columnIndex: 0,
      bound: false
    };
    navigation.ownerTabId = ownerTabId;
    navigation.rowCount = rowCount;
    navigation.columnCount = columnCount;
    navigation.rowLabels = Array.isArray(options.rowLabels) ? options.rowLabels : [];
    navigation.columnLabels = Array.isArray(options.columnLabels) ? options.columnLabels : [];
    navigation.orderedCells = Array.isArray(options.orderedCells) ? options.orderedCells : [];
    navigation.maskLower = options.maskLower === true;
    navigation.rowIndex = Math.min(Math.max(0, Number(navigation.rowIndex) || 0), rowCount - 1);
    navigation.columnIndex = Math.min(Math.max(0, Number(navigation.columnIndex) || 0), columnCount - 1);
    hitLayer.__heatmapKeyboardNavigation = navigation;
    hitLayer.setAttribute('role', 'button');
    hitLayer.setAttribute('tabindex', '0');
    const updateAccessibleCell = () => {
      const rowIndex = navigation.rowIndex;
      const columnIndex = navigation.columnIndex;
      const rowLabel = navigation.rowLabels[rowIndex] || `row ${rowIndex + 1}`;
      const columnLabel = navigation.columnLabels[columnIndex] || `column ${columnIndex + 1}`;
      const cell = navigation.orderedCells[rowIndex]?.[columnIndex] || {};
      const value = String(cell.displayText || (Number.isFinite(Number(cell.value)) ? Number(cell.value).toString() : 'not available'));
      hitLayer.setAttribute('aria-rowindex', String(rowIndex + 1));
      hitLayer.setAttribute('aria-colindex', String(columnIndex + 1));
      hitLayer.setAttribute(
        'aria-label',
        `Heatmap cell, ${rowLabel}, ${columnLabel}, value ${value}. Row ${rowIndex + 1} of ${rowCount}, column ${columnIndex + 1} of ${columnCount}. Use arrow keys to move; Enter opens heatmap formatting.`
      );
    };
    navigation.updateAccessibleCell = updateAccessibleCell;
    updateAccessibleCell();
    if(!navigation.bound){
      hitLayer.addEventListener('keydown', event => {
        if(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
          || String(getHeatmapProjectionTabId() || '') !== navigation.ownerTabId){
          return;
        }
        const key = event.key;
        if(!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(key)){
          return;
        }
        if(key === 'Enter' || key === ' '){
          event.preventDefault();
          const MouseEventCtor = hitLayer.ownerDocument?.defaultView?.MouseEvent || global.MouseEvent;
          hitLayer.dispatchEvent(new MouseEventCtor('click', {
            bubbles: true,
            cancelable: true,
            view: hitLayer.ownerDocument?.defaultView || global
          }));
          return;
        }
        let nextColumn = navigation.columnIndex;
        if(key === 'Home'){
          navigation.rowIndex = 0;
          navigation.columnIndex = 0;
        }else if(key === 'End'){
          navigation.rowIndex = navigation.rowCount - 1;
          navigation.columnIndex = navigation.columnCount - 1;
        }else if(key === 'ArrowLeft'){
          nextColumn -= 1;
        }else if(key === 'ArrowRight'){
          nextColumn += 1;
        }else{
          navigation.rowIndex += key === 'ArrowDown' ? 1 : -1;
          navigation.rowIndex = Math.min(Math.max(0, navigation.rowIndex), navigation.rowCount - 1);
        }
        if(!['Home', 'End'].includes(key)){
          navigation.rowIndex = Math.min(Math.max(0, navigation.rowIndex), navigation.rowCount - 1);
          if(key === 'ArrowDown' || key === 'ArrowUp'){
            nextColumn = navigation.columnIndex;
          }
          const minimumColumn = navigation.maskLower ? navigation.rowIndex : 0;
          navigation.columnIndex = Math.min(Math.max(minimumColumn, nextColumn), navigation.columnCount - 1);
        }
        event.preventDefault();
        navigation.updateAccessibleCell?.();
      });
      navigation.bound = true;
    }
    return true;
  }

  function appendHeatmapCellHitLayer(cellLayer, options = {}){
    const doc = options.doc || global.document;
    if(!cellLayer || !doc?.createElementNS){ return null; }
    const hitLayer = doc.createElementNS(NS, 'rect');
    hitLayer.setAttribute('x', String(options.dataStartX));
    hitLayer.setAttribute('y', String(options.dataStartY));
    hitLayer.setAttribute('width', String(options.heatmapWidth));
    hitLayer.setAttribute('height', String(options.heatmapHeight));
    hitLayer.setAttribute('fill', 'transparent');
    hitLayer.setAttribute('pointer-events', options.pointerEvents || 'all');
    hitLayer.setAttribute('data-heatmap-cell-hit-layer', '1');
    hitLayer.setAttribute('data-export-ignore', '1');
    hitLayer.setAttribute('data-heatmap-row-count', String(options.rowCount));
    hitLayer.setAttribute('data-heatmap-column-count', String(options.columnCount));
    hitLayer.classList?.add('chart-point-navigation-root');
    if(hitLayer.dataset){ hitLayer.dataset.chartPointNavigation = 'heatmap'; }
    cellLayer.appendChild(hitLayer);
    bindHeatmapCellKeyboardNavigation(hitLayer, options);
    return hitLayer;
  }

  function isHeatmapCanvasRenderActive(svg = state.svg){
    if(!svg || svg.dataset?.heatmapModelType !== 'values'){
      return false;
    }
    return svg.dataset?.heatmapCellRenderMode === 'canvas'
      || !!svg.querySelector?.(
        '[data-export-layer="heatmap-cells"][data-render-mode="canvas"] canvas, '
        + '[data-export-layer="heatmap-cells"][data-render-mode="canvas"] img[data-graphitix-render-cache-canvas-bitmap="true"]'
      );
  }

  function markHeatmapCanvasResizeReuse(active, svg = state.svg){
    if(!svg?.dataset){
      return;
    }
    if(active){
      svg.dataset.heatmapCanvasResizeReuse = 'true';
      svg.querySelector?.('[data-export-layer="heatmap-cells"][data-render-mode="canvas"]')?.setAttribute?.('data-resize-reused', 'true');
    }else{
      delete svg.dataset.heatmapCanvasResizeReuse;
      svg.querySelector?.('[data-export-layer="heatmap-cells"]')?.removeAttribute?.('data-resize-reused');
    }
  }

  function applyHeatmapCanvasLiveResizeProjection(svg = state.svg, svgBox = state.svgBox){
    if(!svg?.dataset
      || svg.dataset.heatmapSceneMode !== 'normalized-canvas'
      || !isHeatmapCanvasRenderActive(svg)){
      return false;
    }
    const sceneWidth = Number(svg.dataset.heatmapSceneWidth);
    const sceneHeight = Number(svg.dataset.heatmapSceneHeight);
    if(!(sceneWidth > 0) || !(sceneHeight > 0)){
      return false;
    }
    const ownerBox = svgBox || svg.closest?.('.svgbox') || null;
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('viewBox', `0 0 ${sceneWidth} ${sceneHeight}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    if(svg.style){
      svg.style.setProperty?.('width', '100%', 'important');
      svg.style.setProperty?.('height', '100%', 'important');
      svg.style.minWidth = '0';
      svg.style.minHeight = '0';
      svg.style.display = 'block';
    }
    const displayRect = svg.getBoundingClientRect?.() || ownerBox?.getBoundingClientRect?.() || null;
    svg.dataset.heatmapLiveResizeProjection = 'true';
    applyTextAspectCorrection({
      svg,
      svgBox: ownerBox,
      viewBoxWidth: sceneWidth,
      viewBoxHeight: sceneHeight,
      displayWidth: displayRect?.width,
      displayHeight: displayRect?.height,
      debugLabel: 'heatmap-heavy-live-resize',
      aspectLocked: false,
      textScaleMode: HEATMAP_TEXT_SCALE_MODE
    });
    return true;
  }

  function clearHeatmapCanvasLiveResizeProjection(svg = state.svg){
    if(svg?.dataset){
      delete svg.dataset.heatmapLiveResizeProjection;
    }
  }

  const scheduleHeatmapCanvasLiveResizeProjection = (() => {
    const runProjection = (options = {}) => {
      const tabId = String(options?.tabId || getHeatmapProjectionTabId() || '').trim();
      const session = tabId
        ? getHeatmapSession(tabId, { tabId, reason: 'heatmap-heavy-live-resize' }, { create: false })
        : getActiveHeatmapSessionForState();
      if(!session || !isHeatmapSessionActiveForModuleState(session)){
        return false;
      }
      const ownerRoot = session.root || resolveHeatmapRoot(tabId || null) || null;
      const svg = heatmapNodeBelongsToRoot(session.refs?.svg, ownerRoot)
        ? session.refs.svg
        : ownerRoot?.querySelector?.('#heatmapSvg');
      const svgBox = heatmapNodeBelongsToRoot(session.refs?.svgBox, ownerRoot)
        ? session.refs.svgBox
        : svg?.closest?.('.svgbox');
      return applyHeatmapCanvasLiveResizeProjection(svg, svgBox);
    };
    const debounced = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(
          heatmap,
          'heatmap',
          runProjection,
          { reason: 'heatmap-heavy-live-resize' }
        )
      : null;
    const schedule = options => {
      const request = {
        tabId: String(options?.tabId || getHeatmapProjectionTabId() || '').trim() || null,
        reason: 'heatmap-heavy-live-resize'
      };
      if(debounced){
        return debounced(request);
      }
      runProjection(request);
      return null;
    };
    schedule.clear = tabId => debounced?.clear?.(tabId);
    return schedule;
  })();

  function isSvgBoxAspectLocked(svgBox){
    if(!svgBox){ return false; }
    const dataset = svgBox.dataset || {};
    if(dataset.resizerAspectLocked === 'false'){ return false; }
    if(dataset.resizerAspectLocked === 'true'){ return true; }
    if(dataset.lockRatio === '1' || dataset.lock === '1'){ return true; }
    return false;
  }

  function shouldHeatmapRendererPreserveAspect(modelType, svgBox, matrixExtentPt){
    return normalizeHeatmapMatrixExtent(matrixExtentPt) !== null
      || (modelType === 'correlation' && isSvgBoxAspectLocked(svgBox));
  }

  function measureHeatmapLockedGeometry({ container } = {}){
    const svg = container?.querySelector?.('#heatmapSvg') || null;
    if(!svg || svg.dataset?.heatmapModelType !== 'values'){
      return null;
    }
    const svgRect = svg.getBoundingClientRect?.();
    const matrixNode = svg.querySelector?.('[data-heatmap-cell-hit-layer="1"]')
      || svg.querySelector?.('[data-export-layer="heatmap-cells"]')
      || null;
    const matrixRect = matrixNode?.getBoundingClientRect?.();
    if(!svgRect?.width || !svgRect?.height || !matrixRect?.width || !matrixRect?.height){
      return null;
    }
    const width = matrixRect.width;
    const height = matrixRect.height;
    if(!(width > 0) || !(height > 0)){
      return null;
    }
    return {
      width,
      height,
      constraintWidth: svgRect.width,
      constraintHeight: svgRect.height
    };
  }

  function applySvgBoxAspect(svgBox, options){
    if(!svgBox || typeof svgBox.style?.setProperty !== 'function'){ return; }
    const opts = options || {};
    const locked = !!opts.locked;
    try{
      // Keep the rendered heatmap aspect as a display-only CSS variable.
      // Persisting it through the inline `aspectRatio` property causes graphSizing
      // to serialize the rendered viewBox ratio into resizer state, which then
      // mutates the svg box geometry on tab restore.
      svgBox.style.aspectRatio = '';
    }catch(err){
      debugLog('Debug: heatmap aspect ratio reset error', { error: err?.message || String(err) });
    }
    if(locked){
      const width = Number(opts.width);
      const height = Number(opts.height);
      if(Number.isFinite(width) && Number.isFinite(height) && height > 0){
        const ratio = width / height;
        svgBox.style.setProperty('--graph-aspect-ratio', String(ratio));
      }
      return;
    }
    svgBox.style.setProperty('--graph-aspect-ratio', 'auto');
  }

  function resolveEmptyViewportSize(svgBox){
    const toPositiveInt = value => {
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0 ? Math.max(1, Math.round(numeric)) : NaN;
    };
    const dataset = svgBox?.dataset || null;
    let width = NaN;
    let height = NaN;
    let source = 'unset';

    if(dataset?.resizerResized === 'true'){
      width = toPositiveInt(dataset.resizerWidth);
      height = toPositiveInt(dataset.resizerHeight);
      source = 'resizer-manual';
    }
    if((!Number.isFinite(width) || !Number.isFinite(height)) && dataset){
      width = toPositiveInt(dataset.resizerDefaultWidth);
      height = toPositiveInt(dataset.resizerDefaultHeight);
      source = 'resizer-default';
    }
    if(!Number.isFinite(width) || !Number.isFinite(height)){
      try{
        const sizing = (typeof chartStyle.getSquareGraphSizing === 'function')
          ? chartStyle.getSquareGraphSizing({ context: 'heatmap-empty', refresh: false })
          : null;
        width = toPositiveInt(sizing?.width);
        height = toPositiveInt(sizing?.height);
        source = 'chartStyle-square';
      }catch(err){
        console.error('heatmap resolveEmptyViewportSize chartStyle sizing error', err);
      }
    }
    if((!Number.isFinite(width) || !Number.isFinite(height)) && svgBox?.getBoundingClientRect){
      const rect = svgBox.getBoundingClientRect();
      width = toPositiveInt(rect?.width);
      height = toPositiveInt(rect?.height);
      source = 'svgbox-rect';
    }
    if(!Number.isFinite(width) || !Number.isFinite(height)){
      width = 400;
      height = 400;
      source = 'fallback';
    }
    return { width, height, source };
  }

  function computeHeatmapTextScaleLimit(metrics, scaleX, scaleY){
    if(!metrics || !Number.isFinite(scaleX) || !Number.isFinite(scaleY)){
      return { limit: NaN, constraints: null };
    }
    const constraints = {};
    let limit = 1;
    const addConstraint = (key, value) => {
      if(!Number.isFinite(value)){ return; }
      constraints[key] = value;
      limit = Math.min(limit, value);
    };
    const cellSize = Number(metrics.cellSize);
    const rowCount = Number(metrics.rowCount);
    const columnCount = Number(metrics.columnCount);
    const rowFont = Number(metrics.maxRowLabelFontSize);
    const columnFont = Number(metrics.maxColumnLabelFontSize);
    const glyphExtentFactor = 1.15;
    if(Number.isFinite(cellSize) && cellSize > 0){
      if(Number.isFinite(rowCount) && rowCount > 1 && Number.isFinite(rowFont) && rowFont > 0){
        addConstraint('rowSpacing', (cellSize * scaleY) / (rowFont * glyphExtentFactor));
      }
      if(Number.isFinite(columnCount) && columnCount > 1 && Number.isFinite(columnFont) && columnFont > 0){
        addConstraint('columnSpacing', (cellSize * scaleX) / (columnFont * glyphExtentFactor));
      }
    }
    if(!Number.isFinite(limit)){
      return { limit: NaN, constraints };
    }
    return { limit: Math.max(0, limit), constraints };
  }

  function resolveHeatmapRoleTextScales(options){
    const opts = options || {};
    const metrics = opts.metrics || state.textAspectMetrics;
    const scaleX = Number(opts.scaleX);
    const scaleY = Number(opts.scaleY);
    const fallbackScale = Number(opts.fallbackScale);
    const baseScale = Number.isFinite(fallbackScale) && fallbackScale > 0 ? fallbackScale : 1;
    const downsized = Number.isFinite(scaleX) && Number.isFinite(scaleY) && (scaleX < 1 || scaleY < 1);
    const normalizedHeavyScene = metrics?.normalizedHeavyScene === true;
    const cellWidth = Number(metrics?.cellWidth);
    const cellHeight = Number(metrics?.cellHeight);
    const cellSize = Number(metrics?.cellSize);
    const rowFont = Number(metrics?.maxRowLabelFontSize);
    const columnFont = Number(metrics?.maxColumnLabelFontSize);
    const layoutRowLabelScale = Number(metrics?.rowLabelDisplayScale);
    const hasLayoutRowLabelScale = Number.isFinite(layoutRowLabelScale) && layoutRowLabelScale > 0;
    const layoutCorrelationLabelScale = Number(metrics?.correlationLabelDisplayScale);
    const hasLayoutCorrelationLabelScale = Number.isFinite(layoutCorrelationLabelScale)
      && layoutCorrelationLabelScale > 0;
    const rowLabelDisplaySizeOverride = metrics?.rowLabelDisplaySizeOverride === true;
    const columnLabelDisplaySizeOverride = metrics?.columnLabelDisplaySizeOverride === true;
    const glyphExtentFactor = 1.15;
    const fitScale = (value, minimum) => Number.isFinite(value) && value > 0
      ? Math.max(minimum, Math.min(1, value))
      : 1;
    const resolveRowLabelScale = () => {
      if(hasLayoutRowLabelScale){
        return layoutRowLabelScale;
      }
      if(normalizedHeavyScene){
        return fitScale(
          (cellHeight * (Number.isFinite(scaleY) ? scaleY : 1)) / (rowFont * glyphExtentFactor),
          0.0001
        );
      }
      if(!downsized){
        return baseScale;
      }
      return fitScale((cellSize * scaleY) / (rowFont * glyphExtentFactor), 0.02);
    };
    const resolveColumnLabelScale = () => {
      if(normalizedHeavyScene){
        return fitScale(
          (cellWidth * (Number.isFinite(scaleX) ? scaleX : 1)) / (columnFont * glyphExtentFactor),
          0.0001
        );
      }
      if(!downsized){
        return baseScale;
      }
      return fitScale((cellSize * scaleX) / (columnFont * glyphExtentFactor), 0.02);
    };
    const rowLabelScale = resolveRowLabelScale();
    const columnLabelScale = resolveColumnLabelScale();

    // Correlation heatmaps normally keep row and column labels on one automatic
    // projection scale. A manual display-sized override is different: that role
    // must stay at the requested visible size without forcing the opposite role
    // onto the same scale.
    if(!opts.independentLabels && !rowLabelDisplaySizeOverride && !columnLabelDisplaySizeOverride){
      const correlationLabelScale = hasLayoutCorrelationLabelScale
        ? layoutCorrelationLabelScale
        : columnLabelScale;
      return {
        rowLabel: correlationLabelScale,
        columnLabel: correlationLabelScale,
        graphTitle: normalizedHeavyScene || downsized ? 1 : baseScale,
        scaleTick: normalizedHeavyScene || downsized ? 1 : baseScale
      };
    }

    return {
      rowLabel: rowLabelDisplaySizeOverride ? 1 : rowLabelScale,
      columnLabel: columnLabelDisplaySizeOverride ? 1 : columnLabelScale,
      graphTitle: normalizedHeavyScene || downsized ? 1 : baseScale,
      scaleTick: normalizedHeavyScene || downsized ? 1 : baseScale
    };
  }

  function computeHeatmapCellValueScaleLimit(metrics, scaleX, scaleY){
    if(!metrics || !metrics.showValues || !Number.isFinite(scaleX) || !Number.isFinite(scaleY)){
      return { limit: NaN, constraints: null };
    }
    const cellSize = Number(metrics.cellSize);
    const baseFontSize = Number(metrics.cellValueFontSize);
    const maxTextWidth = Number(metrics.cellValueMaxTextWidth);
    const padding = Number.isFinite(Number(metrics.cellValuePadding))
      ? Number(metrics.cellValuePadding)
      : 2;
    const heightFactor = Number.isFinite(Number(metrics.cellValueHeightFactor))
      ? Number(metrics.cellValueHeightFactor)
      : 1.15;
    if(
      !Number.isFinite(cellSize) || cellSize <= 0
      || !Number.isFinite(baseFontSize) || baseFontSize <= 0
      || !Number.isFinite(maxTextWidth) || maxTextWidth <= 0
    ){
      return { limit: NaN, constraints: null };
    }
    const constraints = {};
    const innerSize = Math.max(1, cellSize - (padding * 2));
    const widthLimit = (innerSize * scaleX) / maxTextWidth;
    const heightLimit = (innerSize * scaleY) / (baseFontSize * heightFactor);
    constraints.maxWidth = widthLimit;
    constraints.maxHeight = heightLimit;
    let limit = Math.min(widthLimit, heightLimit);
    if(!Number.isFinite(limit)){
      return { limit: NaN, constraints };
    }
    return { limit: Math.max(0, limit), constraints };
  }

  function resolveHeatmapReadableTextScale(options){
    const opts = options || {};
    const scaleX = Number(opts.scaleX);
    const scaleY = Number(opts.scaleY);
    const fallbackScale = Number(opts.fallbackScale);
    const downsized = Number.isFinite(scaleX) && Number.isFinite(scaleY) && (scaleX < 1 || scaleY < 1);
    if(!downsized){
      return {
        textScale: Number.isFinite(fallbackScale) && fallbackScale > 0 ? fallbackScale : 1,
        downsized: false,
        limit: NaN,
        constraints: null
      };
    }
    const metrics = opts.metrics || state.textAspectMetrics;
    const limitInfo = computeHeatmapTextScaleLimit(metrics, scaleX, scaleY);
    const fitLimit = Number.isFinite(limitInfo?.limit) && limitInfo.limit > 0 ? limitInfo.limit : NaN;
    const resolved = Number.isFinite(fitLimit)
      ? Math.max(0.02, Math.min(1, fitLimit))
      : (Number.isFinite(fallbackScale) && fallbackScale > 0 ? fallbackScale : 1);
    debugLog('Debug: heatmap readable text scale resolved', {
      fallbackScale,
      fitLimit,
      resolved,
      scaleX,
      scaleY,
      hasMetrics: !!metrics,
      constraints: limitInfo?.constraints || null
    });
    return {
      textScale: resolved,
      downsized: true,
      limit: fitLimit,
      constraints: limitInfo?.constraints || null
    };
  }

  function resolveHeatmapCellValueTextScale(options){
    const opts = options || {};
    const scaleX = Number(opts.scaleX);
    const scaleY = Number(opts.scaleY);
    const fallbackScale = Number.isFinite(Number(opts.fallbackScale))
      ? Number(opts.fallbackScale)
      : 1;
    const metrics = state.textAspectMetrics;
    const limitInfo = computeHeatmapCellValueScaleLimit(metrics, scaleX, scaleY);
    const fitLimit = Number.isFinite(limitInfo?.limit) && limitInfo.limit > 0 ? limitInfo.limit : NaN;
    const resolved = Number.isFinite(fitLimit)
      ? Math.max(0.02, Math.min(fallbackScale, fitLimit))
      : fallbackScale;
    debugLog('Debug: heatmap cell value text scale resolved', {
      fallbackScale,
      fitLimit,
      resolved,
      scaleX,
      scaleY,
      hasMetrics: !!metrics,
      constraints: limitInfo?.constraints || null
    });
    return {
      textScale: resolved,
      limit: fitLimit,
      constraints: limitInfo?.constraints || null
    };
  }

  function applyTextAspectCorrection(options){
    const opts = options || {};
    const svg = opts.svg;
    if(!svg || typeof chartStyle.computeViewBoxScale !== 'function'){ return; }
    const svgBox = opts.svgBox || svg.closest?.('.svgbox') || null;
    const viewBoxWidth = Number.isFinite(opts.viewBoxWidth) ? Number(opts.viewBoxWidth) : Number(svg.viewBox?.baseVal?.width);
    const viewBoxHeight = Number.isFinite(opts.viewBoxHeight) ? Number(opts.viewBoxHeight) : Number(svg.viewBox?.baseVal?.height);
    // Physical scenes use CSS pixels as their canonical drawing units.
    // The entire scene, including typography, is fitted only by the SVG
    // viewport. Do not counter-scale text against the display projection.
    const physicalScene = svg.dataset?.graphContentPhysicalUnit === 'css-px';
    const zoomLevel = Number(svgBox?.dataset?.resizerZoomLevel || svgBox?.dataset?.resizerZoom);
    const displayZoom = Number.isFinite(zoomLevel) && zoomLevel > 0 ? zoomLevel : 1;
    const measuredRect = svgBox?.getBoundingClientRect?.();
    const rawDisplayWidth = Number.isFinite(opts.displayWidth)
      ? Number(opts.displayWidth)
      : Number(measuredRect?.width);
    const rawDisplayHeight = Number.isFinite(opts.displayHeight)
      ? Number(opts.displayHeight)
      : Number(measuredRect?.height);
    // Resizer zoom scales the whole image. Remove that display-only factor from
    // text-aspect measurement so a redraw never bakes zoom into SVG text.
    const projectionDisplayWidth = Number.isFinite(rawDisplayWidth) ? rawDisplayWidth / displayZoom : undefined;
    const projectionDisplayHeight = Number.isFinite(rawDisplayHeight) ? rawDisplayHeight / displayZoom : undefined;
    const viewScale = physicalScene ? {scaleX:1,scaleY:1,scale:1} : chartStyle.computeViewBoxScale({
      svg,
      svgBox,
      viewBoxWidth,
      viewBoxHeight,
      displayWidth: projectionDisplayWidth,
      displayHeight: projectionDisplayHeight,
      debugLabel: opts.debugLabel || 'heatmap-text-scale'
    });
    const rawScaleX = Number(viewScale?.scaleX);
    const rawScaleY = Number(viewScale?.scaleY);
    if(!Number.isFinite(rawScaleX) || !Number.isFinite(rawScaleY)){ return; }
    const aspectLocked = physicalScene || (Object.prototype.hasOwnProperty.call(opts, 'aspectLocked')
      ? opts.aspectLocked === true
      : isSvgBoxAspectLocked(svgBox));
    const uniformScale = Math.min(rawScaleX, rawScaleY);
    const scaleX = aspectLocked ? uniformScale : rawScaleX;
    const scaleY = aspectLocked ? uniformScale : rawScaleY;
    if(!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || scaleX <= 0 || scaleY <= 0){ return; }
    const mode = opts.textScaleMode || 'uniform';
    const unlockedStyleScaleBase = Number(svgBox?.dataset?.resizerUnlockedStyleScaleBase);
    const stableUnlockedScale = !aspectLocked && Number.isFinite(unlockedStyleScaleBase) && unlockedStyleScaleBase > 0
      ? unlockedStyleScaleBase
      : NaN;
    const uniform = Number.isFinite(viewScale.scale) && viewScale.scale > 0
      ? viewScale.scale
      : Math.sqrt(Math.max(scaleX * scaleY, 0)) || 1;
    const minScale = Math.min(scaleX, scaleY);
    const defaultScale = (mode === 'min' && Number.isFinite(minScale) && minScale > 0)
      ? minScale
      : (Number.isFinite(stableUnlockedScale) ? stableUnlockedScale : uniform);
    const readableScale = mode === HEATMAP_TEXT_SCALE_MODE
      ? resolveHeatmapReadableTextScale({ scaleX, scaleY, fallbackScale: defaultScale })
      : null;
    const textScale = Number.isFinite(readableScale?.textScale) && readableScale.textScale > 0
      ? readableScale.textScale
      : defaultScale;
    const heatmapRoleTextScales = resolveHeatmapRoleTextScales({
      metrics: state.textAspectMetrics,
      scaleX,
      scaleY,
      fallbackScale: defaultScale,
      independentLabels: svg.dataset?.heatmapModelType === 'values'
    });
    const cellValueScale = resolveHeatmapCellValueTextScale({ scaleX, scaleY, fallbackScale: 1 });
    const cellValueTextScale = Number.isFinite(cellValueScale?.textScale) && cellValueScale.textScale > 0
      ? cellValueScale.textScale
      : 1;
    const adjustX = scaleX > 0 ? textScale / scaleX : 1;
    const adjustY = scaleY > 0 ? textScale / scaleY : 1;
    const projection = svg.__heatmapLabelProjection;
    if(projection){
      projection.collisions=resolveHeatmapLabelCollisions(projection,{
        x:scaleX,y:scaleY,rowLabel:heatmapRoleTextScales.rowLabel,columnLabel:heatmapRoleTextScales.columnLabel
      });
      if(!state.isRendering) projectHeatmapLabelReadability(svg,projection.collisions);
    }
    const texts = svg.querySelectorAll ? svg.querySelectorAll('text') : [];
    texts.forEach(text => {
      const baseTransform = getHeatmapBaseTransform(text);
      const x = Number(text.getAttribute('x'));
      const y = Number(text.getAttribute('y'));
      if(!Number.isFinite(x) || !Number.isFinite(y)){ return; }
      const inheritedRole = text.dataset?.fontRole
        || text.closest?.('[data-font-role]')?.dataset?.fontRole
        || '';
      const isCellValueText = text.dataset?.heatmapCellValue === '1'
        || inheritedRole === 'cellValue'
        || (typeof text.dataset?.fontKey === 'string' && /^cell-\d+-\d+$/.test(text.dataset.fontKey));
      const role = inheritedRole;
      const roleTextScale = role === 'yTitle' ? heatmapRoleTextScales?.graphTitle : role === 'scaleTitle'
        ? heatmapRoleTextScales?.scaleTick
        : heatmapRoleTextScales?.[role];
      const hasManualDisplaySize = text.dataset?.heatmapFontSizeDisplayOverride === 'true';
      const localTextScale = isCellValueText
        ? cellValueTextScale
        : (hasManualDisplaySize
          ? 1
          : (Number.isFinite(roleTextScale) && roleTextScale > 0 ? roleTextScale : textScale));
      if(text.dataset){
        text.dataset.fontSizeDisplayScale = formatHeatmapExportNumber(localTextScale);
      }
      const localAdjustX = scaleX > 0 ? localTextScale / scaleX : 1;
      const localAdjustY = scaleY > 0 ? localTextScale / scaleY : 1;
      const needsMatrix = Math.abs(localAdjustX - 1) > 1e-6 || Math.abs(localAdjustY - 1) > 1e-6;
      const matrix = needsMatrix
        ? `matrix(${formatHeatmapExportNumber(localAdjustX)},0,0,${formatHeatmapExportNumber(localAdjustY)},${formatHeatmapExportNumber(x - localAdjustX * x)},${formatHeatmapExportNumber(y - localAdjustY * y)})`
        : '';
      const nextTransform = matrix && baseTransform ? `${matrix} ${baseTransform}` : (matrix || baseTransform);
      const currentTransform = text.getAttribute('transform') || '';
      if(nextTransform){
        if(currentTransform !== nextTransform){
          text.setAttribute('transform', nextTransform);
        }
      }else if(currentTransform){
        text.removeAttribute('transform');
      }
      text.removeAttribute('data-heatmap-aspect-corrected');
    });
    svg.querySelectorAll?.('text[data-font-size-display-scale-reference]').forEach(text => {
      fontControls?.applySavedStyle?.(text);
    });
    debugLog('Debug: heatmap text aspect correction applied', {
      scaleX,
      scaleY,
      adjustX,
      adjustY,
      uniform,
      defaultScale,
      textScale,
      heatmapRoleTextScales,
      cellValueTextScale,
      textScaleMode: mode,
      aspectLocked,
      stableUnlockedScale: Number.isFinite(stableUnlockedScale) ? stableUnlockedScale : null,
      readableScale: readableScale || null,
      cellValueScale: cellValueScale || null
    });
  }

  function renderEmpty(message, session = null){
    const ownerSession = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    clearCachedRenderState(ownerSession);
    state.lastResolvedValueScale = null;
    updateHeatmapRenderRuntime(ownerSession, runtime => {
      runtime.lastResolvedValueScale = null;
    }, { seedFromActive: true });
    syncHeatmapPaletteInputs(resolveHeatmapRoot(ownerSession?.tabId || null));
    if(Shared.componentLifecycle?.isGraphHidden?.('heatmap', { tabId: ownerSession?.tabId || null }) === true){
      return;
    }
    if(!state.svg) return;
    projectHeatmapLabelReadability(state.svg,null);
    delete state.svg.__heatmapLabelProjection;
    state.svg.removeAttribute?.(HEATMAP_RENDER_COMPLETE_ATTRIBUTE);
    state.svg.setAttribute?.(HEATMAP_RENDER_STATE_ATTRIBUTE, 'empty');
    state.svg.removeAttribute('data-graph-content-physical-unit');
    if(state.emptyPlotNoticeEl && state.emptyPlotNoticeEl.parentNode){
      state.emptyPlotNoticeEl.parentNode.removeChild(state.emptyPlotNoticeEl);
    }
    state.emptyPlotNoticeEl = null;
    while(state.svg.firstChild){
      state.svg.removeChild(state.svg.firstChild);
    }
    const svgBox = state.svgBox || state.svg?.closest('.svgbox') || null;
    const emptyViewport = resolveEmptyViewportSize(svgBox);
    state.svg.setAttribute('viewBox', `0 0 ${emptyViewport.width} ${emptyViewport.height}`);
    const rendererAspectLocked = shouldHeatmapRendererPreserveAspect(state.svg.dataset?.heatmapModelType, svgBox,
      ownerSession?.state?.controls?.matrixExtentPt);
    state.svg.setAttribute('preserveAspectRatio', rendererAspectLocked ? 'xMinYMid meet' : 'none');
    applySvgBoxAspect(svgBox, {
      locked: rendererAspectLocked,
      width: emptyViewport.width,
      height: emptyViewport.height
    });
    debugLog('Debug: heatmap empty viewBox set', {
      width: emptyViewport.width,
      height: emptyViewport.height,
      source: emptyViewport.source,
      rendererAspectLocked,
      preserveAspectRatio: state.svg.getAttribute('preserveAspectRatio')
    });

    const noticeMessage = message || (Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : 'Add data to the input table to generate a plot.');
    const noticeHost = state.svg.parentElement || null;
    if(noticeHost){
      state.svg.style.display = 'none';
      const notice = Shared.createHtmlPlotNotice(global.document, noticeMessage);
      noticeHost.insertBefore(notice, state.svg.nextSibling);
      state.emptyPlotNoticeEl = notice;
    }else{
      state.svg.style.display = '';
      let text = null;
      if(typeof Shared.renderPlotNotice === 'function'){
        text = Shared.renderPlotNotice(state.svg, noticeMessage, {
          clear: false,
          resetAspect: false,
          show: false,
          svgX: 12,
          svgY: 12,
          svgFontSize: 16
        });
      }
      if(!text){
        text = global.document.createElementNS(NS, 'text');
        text.setAttribute('x', '12');
        text.setAttribute('y', '12');
        text.setAttribute('text-anchor', 'start');
        text.setAttribute('dominant-baseline', 'hanging');
        text.setAttribute('font-size', '16');
        text.setAttribute('font-style', 'italic');
        text.setAttribute('fill', '#555');
        text.textContent = noticeMessage;
        state.svg.appendChild(text);
      }
      markFontEditable(text, 'emptyMessage', 'heatmap-empty', ownerSession?.tabId || null);
      ensureGraphViewport(state.svg, {
        padding: 16,
        preserveAspectRatio: rendererAspectLocked ? 'xMinYMid meet' : 'none',
        debugLabel: 'heatmap-empty'
      });
    }
    state.layout?.syncPanels?.({ skipSchedule: true });
  }

  function appendStatRow(labelText, strongValueText, options = {}){
    const { trailing = [] } = options;
    const row = global.document.createElement('div');
    row.className = 'heatmap-stats-summary-row';
    const labelSpan = global.document.createElement('span');
    labelSpan.className = 'heatmap-stats-summary-row__label';
    labelSpan.textContent = String(labelText || '');
    const valueSpan = global.document.createElement('span');
    valueSpan.className = 'heatmap-stats-summary-row__value';
    row.append(labelSpan);
    if(strongValueText !== undefined){
      const strongEl = global.document.createElement('strong');
      strongEl.textContent = strongValueText;
      valueSpan.append(strongEl);
    }
    trailing.forEach(text => {
      if(text !== undefined && text !== null && text !== ''){
        valueSpan.append(global.document.createTextNode(String(text)));
      }
    });
    row.append(valueSpan);
    state.statsEl.append(row);
    debugLog('Debug: heatmap appendStatRow executed', { labelText, hasStrongValue: strongValueText !== undefined, trailingCount: trailing.length });
    return row;
  }

  function setHeatmapPValueFormatVisible(visible){
    const control = state.statsEl?.querySelector?.('.stats-pvalue-format-inline');
    const host = control?.closest?.('.stats-reporting-controls') || control;
    if(host){
      host.hidden = !visible;
    }
  }

  function buildHeatmapCorrelationInferenceDisclosure(stats){
    const pairResults = Array.isArray(stats?.pairResults) ? stats.pairResults.filter(Boolean) : [];
    const computableIndexes = getHeatmapComputablePairResultIndexes(pairResults);
    const computablePairResults = computableIndexes.map(index => pairResults[index]);
    const showInference = stats?.showSignificance === true || stats?.computeInference === true;
    const savedInferencePairCount = Number.isFinite(Number(stats?.inferencePairCount))
      ? Math.max(0, Number(stats.inferencePairCount))
      : 0;
    const inferencePairCount = showInference && stats?.method !== 'uncentered'
      ? (pairResults.length > 0 ? pairResults.length : savedInferencePairCount)
      : 0;
    const unavailablePValueCount = Math.max(0, inferencePairCount - computablePairResults.length);
    const pairwisePMethods = [...new Set(computablePairResults
      .map(pair => String(pair?.pMethod || '').trim())
      .filter(Boolean))];
    const correction = String(stats?.significanceCorrection || 'none').toLowerCase();
    const correctionLookup = { bh:'Benjamini–Hochberg', by:'Benjamini–Yekutieli', holm:'Holm', none:'None' };
    const correctionName = correctionLookup[correction] || correction;
    const isFdr = correction === 'bh' || correction === 'by';
    const criterionLabel = isFdr ? 'target FDR' : (correction === 'none' ? 'α' : 'family-wise α');
    const levelLabel = formatHeatmapInferenceLevelLabel(stats?.inferenceLevel);
    const pairCountLabel = `${computablePairResults.length} computable unique off-diagonal pair${computablePairResults.length === 1 ? '' : 's'}`;
    let methodsText = 'Inference is off; no cell p-values or adjustments are shown.';
    let pValueMethodText = '';

    if(showInference && stats?.method === 'uncentered'){
      methodsText = 'Uncentered correlation does not compute p-values; multiplicity adjustment is not applicable.';
      pValueMethodText = methodsText;
    }else if(showInference && computablePairResults.length === 0){
      const attemptedLabel = `${inferencePairCount} pair${inferencePairCount === 1 ? '' : 's'}`;
      methodsText = `Inference was enabled, but no pairwise p-values were computable for ${attemptedLabel}; no multiplicity adjustment was applied.`;
      pValueMethodText = `No ${stats?.method === 'spearman' ? 'Spearman' : 'Pearson'} pairwise p-values were computable.`;
    }else if(showInference){
      const adjustmentText = correction === 'none'
        ? `No multiplicity adjustment was applied to ${pairCountLabel}; decisions used ${criterionLabel} = ${levelLabel}.`
        : `${correctionName} adjustment was applied across ${pairCountLabel}; decisions used ${criterionLabel} = ${levelLabel}.`;
      const methodLabel = stats?.method === 'spearman' ? 'Spearman' : 'Pearson';
      const calibrationText = `${methodLabel} pairwise p-values used ${pairwisePMethods.join('; ') || 'the selected calibration'}.`;
      const pearsonNullText = stats?.method === 'pearson'
        ? 'The two-sided Pearson test evaluated a zero population correlation.'
        : '';
      const permutationAssumption = pairwisePMethods.some(method => /permutation/i.test(method))
        ? 'Permutation calibration assumes exchangeability under the null.'
        : '';
      const unavailableText = unavailablePValueCount > 0
        ? `${unavailablePValueCount} of ${inferencePairCount} pairs had no computable p-value and were excluded from adjustment.`
        : '';
      methodsText = [adjustmentText, calibrationText, pearsonNullText, permutationAssumption, unavailableText]
        .filter(Boolean)
        .join(' ');
      pValueMethodText = calibrationText;
    }

    return {
      pairResults,
      computablePairResults,
      pairwisePMethods,
      testedPairCount: computablePairResults.length,
      inferencePairCount,
      unavailablePValueCount,
      hasPairwiseInference: showInference && computablePairResults.length > 0,
      methodsText,
      pValueMethodText,
      correction,
      correctionName,
      criterionLabel,
      levelLabel
    };
  }

  // Nominal, non-multiplicity-adjusted confidence intervals. The normal-z
  // variance is method-dependent, and the level is owner state, not a fixed
  // Prism-specific reporting assumption.
  function heatmapCorrelationCI(raw, count, method, confidenceLevel = 95){
    if(method !== 'pearson' && method !== 'spearman') return null;
    const level = [90, 95, 99].includes(confidenceLevel) ? confidenceLevel : 95;
    return Shared.stats?.correlationConfidenceInterval?.(
      raw, count, 1 - level / 100, method) || null;
  }

  function buildHeatmapFigureSummary(stats){
    if(!stats || typeof stats !== 'object'){ return null; }
    if(stats.type === 'values'){
      const rows = [
        { label:'Matrix', value:`${Number(stats.rowCount || 0)} rows × ${Number(stats.columnCount || 0)} columns${Number.isFinite(Number(stats.finiteCount)) ? ` · ${Number(stats.finiteCount)} finite cells` : ''}` }
      ];
      if(Number.isFinite(Number(stats.min)) && Number.isFinite(Number(stats.max))){
        rows.push({ label:'Value range', value:`${Number(stats.min).toFixed(stats.decimals ?? 2)} to ${Number(stats.max).toFixed(stats.decimals ?? 2)}${Number.isFinite(Number(stats.mean)) ? ` · mean = ${Number(stats.mean).toFixed(stats.decimals ?? 2)}` : ''}` });
      }
      rows.push({ label:'Transformation', value:stats.logApplied === true ? 'Log transform applied.' : stats.logApplied === false ? 'No log transform applied.' : 'No explicit log-transform state reported.' });
      if(Number(stats.rowsFiltered || 0) || Number(stats.columnsRemoved || 0)){
        rows.push({ label:'Filtering', value:`${Number(stats.rowsFiltered || 0)} rows filtered; ${Number(stats.columnsRemoved || 0)} columns removed.` });
      }
      if(stats.rowClusterLabel || stats.columnClusterLabel){
        rows.push({ label:'Clustering', value:[stats.rowClusterLabel ? `rows: ${stats.rowClusterLabel}${stats.rowDendrogram ? ' + dendrogram' : ''}` : null, stats.columnClusterLabel ? `columns: ${stats.columnClusterLabel}${stats.columnDendrogram ? ' + dendrogram' : ''}` : null].filter(Boolean).join('; ') });
      }
      return { schemaVersion:1, kind:'analysis', title:'Analysis summary', sections:[{ key:'analysis', label:'', rows }] };
    }
    if(stats.type !== 'correlation'){ return null; }
    const methodLookup = { pearson:'Pearson correlation', spearman:'Spearman rank correlation', uncentered:'Uncentered correlation' };
    const methodLabel = methodLookup[stats.method] || String(stats.method || 'Correlation');
    const symbol = getHeatmapCorrelationSymbol(stats.method);
    const inference = buildHeatmapCorrelationInferenceDisclosure(stats);
    const pairResults = inference.pairResults;
    const hasPairwiseInference = inference.hasPairwiseInference;
    const correction = inference.correction;
    const analysisRows = [{ label:'Analysis', value:`${methodLabel} · ${Number(stats.itemCount || 0)} items · ${Number(stats.pairCount || 0)} evaluable unique pairs` }];
    if(stats.method === 'pearson' && hasPairwiseInference){
      analysisRows.push({ label:'P-value method', value:inference.pValueMethodText });
    }else if(stats.method === 'spearman' && hasPairwiseInference){
      analysisRows.push({ label:'P-value method', value:inference.pValueMethodText });
    }else if(stats.method === 'spearman' && (stats.showSignificance || stats.computeInference)){
      analysisRows.push({ label:'P-value method', value:inference.pValueMethodText });
    }else if(stats.method === 'pearson' && (stats.showSignificance || stats.computeInference)){
      analysisRows.push({ label:'P-value method', value:inference.pValueMethodText });
    }else if(stats.method === 'uncentered' && (stats.showSignificance || stats.computeInference)){
      analysisRows.push({ label:'Inference', value:inference.pValueMethodText });
    }
    if(inference.unavailablePValueCount > 0 && hasPairwiseInference){
      analysisRows.push({ label:'P-value availability', value:`${inference.unavailablePValueCount} of ${inference.inferencePairCount} pairs had no computable p-value and were excluded from the adjustment family.` });
    }
    if(stats.useAbs){ analysisRows.push({ label:'Display', value:'Absolute correlations are displayed; signed coefficients are retained for statistical reporting.' }); }
    if(stats.method === 'pearson' || stats.method === 'spearman'){
      analysisRows.push({ label:'Correlation intervals', value:`${stats.correlationConfidenceLevel || 95}% nominal Fisher-z intervals (${stats.method === 'spearman' ? 'approximation for Spearman ranks' : 'Pearson'}), not multiplicity-adjusted; unavailable for fewer than four paired observations or boundary correlations.` });
    }
    if(hasPairwiseInference){
      analysisRows.push({
        label:'Multiplicity',
        value: inference.correction === 'none'
          ? `${inference.testedPairCount} computable unique pairs; p-values are unadjusted; ${inference.criterionLabel} = ${inference.levelLabel}.`
          : `${inference.correctionName} adjustment across ${inference.testedPairCount} computable unique pairs; ${inference.criterionLabel} = ${inference.levelLabel}.`
      });
    }
    if(stats.rowClusterLabel || stats.columnClusterLabel){
      analysisRows.push({ label:'Clustering', value:[stats.rowClusterLabel ? `rows: ${stats.rowClusterLabel}` : null, stats.columnClusterLabel ? `columns: ${stats.columnClusterLabel}` : null].filter(Boolean).join('; ') });
    }

    const resultRows = [];
    const buildPairRow = pair => {
      const raw = Number(pair.raw);
      const n = Number(pair.n ?? pair.count);
      const rawP = toNumericPValue(pair.rawPValue ?? pair.pValue);
      const adjusted = toNumericPValue(pair.adjustedPValue);
      const parts = [`${symbol} = ${Number.isFinite(raw) ? raw.toFixed(stats.decimals ?? 3) : '—'}`];
      if(Number.isFinite(n)) parts.push(`; n = ${n}`);
      const ci = heatmapCorrelationCI(raw, n, stats.method, stats.correlationConfidenceLevel);
      if(ci){
        parts.push(`; ${stats.correlationConfidenceLevel || 95}% CI [${ci.low.toFixed(3)}, ${ci.high.toFixed(3)}]${stats.method === 'spearman' ? ' (approximate)' : ''}`);
      }
      if((stats.showSignificance || stats.computeInference) && Number.isFinite(rawP) && rawP >= 0 && rawP <= 1){
        parts.push('; raw p = ', Shared.statsReporting?.pValue?.(rawP, { fallback:formatHeatmapPValue(rawP) }) || formatHeatmapPValue(rawP));
        if(correction !== 'none' && Number.isFinite(adjusted)){
          parts.push('; adjusted p = ', Shared.statsReporting?.pValue?.(adjusted, { fallback:formatHeatmapPValue(adjusted) }) || formatHeatmapPValue(adjusted));
        }
        if(pair.hasTies && stats.method === 'spearman'){
          parts.push(' (ties present)');
        }
      }else if(stats.showSignificance || stats.computeInference){
        parts.push('; p-value unavailable');
      }
      return { label:`${pair.left} vs ${pair.right}`, valueParts:parts, figureRole:'comparison', figurePriority:65 };
    };
    if(hasPairwiseInference && pairResults.length){
      const level = Number(stats.inferenceLevel);
      const decisionP = pair => correction === 'none' ? toNumericPValue(pair.rawPValue ?? pair.pValue) : toNumericPValue(pair.adjustedPValue);
      const significant = pairResults.filter(pair => Number.isFinite(decisionP(pair)) && Number.isFinite(level) && decisionP(pair) <= level);
      if(pairResults.length <= 3){
        pairResults.forEach(pair => resultRows.push(buildPairRow(pair)));
      }else{
        // A family-wide finding is useful on a figure; a selected list of
        // significant pairs is not representative of the tested family.
        resultRows.push({
          label:'Pairwise inference',
          value:`${significant.length} of ${inference.testedPairCount} computable pairs met the configured ${inference.correction === 'bh' || inference.correction === 'by' ? 'FDR' : 'significance'} threshold; individual results in the complete statistical report.`,
          figureRole:'comparison-family',
          figureFamilyCount:inference.testedPairCount,
          figurePriority:65
        });
      }
    }else{
      if(stats.strongest){
        const labels = Array.isArray(stats.strongest.labels) ? stats.strongest.labels.join(' vs ') : String(stats.strongest.labels || '');
        resultRows.push({ label:`Strongest |${symbol}|`, value:`${labels}; ${symbol} = ${Number.isFinite(Number(stats.strongest.raw)) ? Number(stats.strongest.raw).toFixed(stats.decimals ?? 3) : '—'}${Number.isFinite(Number(stats.strongest.count)) ? `; n = ${Number(stats.strongest.count)}` : ''}` });
      }
      if(stats.mostNegative && !stats.useAbs){
        const labels = Array.isArray(stats.mostNegative.labels) ? stats.mostNegative.labels.join(' vs ') : String(stats.mostNegative.labels || '');
        resultRows.push({ label:`Most negative ${symbol}`, value:`${labels}; ${symbol} = ${Number.isFinite(Number(stats.mostNegative.value)) ? Number(stats.mostNegative.value).toFixed(stats.decimals ?? 3) : '—'}${Number.isFinite(Number(stats.mostNegative.count)) ? `; n = ${Number(stats.mostNegative.count)}` : ''}` });
      }
    }
    return { schemaVersion:1, kind:hasPairwiseInference ? 'inferential' : 'analysis', title:hasPairwiseInference ? 'Statistical analysis summary' : 'Analysis summary', sections:[{ key:'analysis', label:'', rows:analysisRows }, ...(resultRows.length ? [{ key:'results', label:'Results', rows:resultRows }] : [])] };
  }

  function updateStats(stats, options = {}){
    state.lastStats = stats ? { ...stats } : null;
    updateHeatmapResultsState(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), results => {
      results.stats = cloneSimple(state.lastStats) || null;
      results.statsPanelModel = normalizeHeatmapStatsPanelModel(state.statsPanelModel || {});
    });
    if(!state.statsEl){
      debugLog('Debug: heatmap stats element missing');
      return;
    }
    clearHeatmapStatsReportHost();
    state.statsEl.textContent = '';
    if(!stats){
      state.statsEl.textContent = 'Add numeric data to draw the heatmap.';
      state.statsPanelModel = { resultsModel: null, reportModel: null };
      updateHeatmapResultsState(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), results => {
        results.stats = null;
        results.statsPanelModel = normalizeHeatmapStatsPanelModel(state.statsPanelModel);
      });
      return;
    }
    if(stats.type === 'correlation'){
      const methodLookup = {
        pearson: 'Pearson (linear)',
        spearman: 'Spearman (rank)',
        uncentered: 'Correlation (uncentered)'
      };
      const methodLabel = methodLookup[stats.method] || stats.method || 'Pearson (linear)';
      const correlationSymbol = getHeatmapCorrelationSymbol(stats.method);
      const correctionLookup = {
        bh: 'Benjamini–Hochberg FDR',
        by: 'Benjamini–Yekutieli FDR',
        holm: 'Holm FWER',
        none: 'None (raw p)'
      };
      const significanceCorrection = correctionLookup[stats.significanceCorrection]
        ? stats.significanceCorrection
        : 'none';
      const correctionLabel = correctionLookup[significanceCorrection];
      const isFdrCorrection = ['bh', 'by'].includes(significanceCorrection);
      const inference = buildHeatmapCorrelationInferenceDisclosure(stats);
      const pairResults = inference.pairResults;
      const reportPairCount = inference.testedPairCount;
      const correlationInferenceText = inference.methodsText;
      appendStatRow('Items analyzed', String(stats.itemCount || 0));
      appendStatRow('Pairs evaluated', String(stats.pairCount || 0));
      appendStatRow('Method', methodLabel, { trailing: stats.useAbs ? [' (absolute values shown)'] : [] });
      if((stats.showSignificance || stats.computeInference) && stats.method !== 'uncentered' && reportPairCount > 0){
        appendStatRow(isFdrCorrection ? 'FDR procedure' : 'Multiplicity control', correctionLabel, {
          trailing: [` (${inference.criterionLabel} = ${inference.levelLabel}; ${reportPairCount} computable unique pairs)`]
        });
      }else if(stats.showSignificance || stats.computeInference){
        appendStatRow('Inference', inference.methodsText);
      }
      if(stats.rowClusterLabel){
        appendStatRow('Row clustering', stats.rowClusterLabel + (stats.rowDendrogram ? ' (dendrogram)' : ''));
      }
      if(stats.columnClusterLabel && (!stats.rowClusterLabel || stats.columnClusterLabel !== stats.rowClusterLabel)){
        appendStatRow('Column clustering', stats.columnClusterLabel + (stats.columnDendrogram ? ' (dendrogram)' : ''));
      }else if(stats.columnDendrogram && stats.rowClusterLabel === stats.columnClusterLabel && stats.columnDendrogram !== stats.rowDendrogram){
        appendStatRow('Column dendrogram', 'Shown');
      }
      if(stats.strongest){
        const label = Array.isArray(stats.strongest.labels)
          ? stats.strongest.labels.join(' vs ')
          : String(stats.strongest.labels || '');
        const displayValue = Number.isFinite(stats.strongest.value)
          ? stats.strongest.value
          : Number.isFinite(stats.strongest.abs)
            ? stats.strongest.abs
            : Number.isFinite(stats.strongest.raw)
              ? Math.abs(stats.strongest.raw)
              : NaN;
        const row = appendStatRow(`Strongest |${correlationSymbol}|`, label);
        const formatted = Number.isFinite(displayValue) ? displayValue.toFixed(stats.decimals ?? 2) : 'n/a';
        row.querySelector('.heatmap-stats-summary-row__value')?.append(global.document.createTextNode(` = ${formatted}`));
        const details = [];
        if(Number.isFinite(stats.strongest.raw)){
          details.push(`raw ${correlationSymbol} = ${stats.strongest.raw.toFixed(stats.decimals ?? 2)}`);
        }
        if(Number.isFinite(stats.strongest.count)){
          details.push(`n = ${stats.strongest.count}`);
        }
        const strongestCi = heatmapCorrelationCI(stats.strongest.raw, stats.strongest.count,
          stats.method, stats.correlationConfidenceLevel);
        if(strongestCi){
          details.push(`${stats.correlationConfidenceLevel || 95}% CI [${strongestCi.low.toFixed(3)}, ${strongestCi.high.toFixed(3)}]${stats.method === 'spearman' ? ' (approximate)' : ''}`);
        }
        if(details.length){
          row.querySelector('.heatmap-stats-summary-row__value')?.append(global.document.createTextNode(` (${details.join(', ')})`));
        }
      }
      const strongestLabels = Array.isArray(stats.strongest?.labels) ? stats.strongest.labels.join(' vs ') : String(stats.strongest?.labels || '');
      const mostNegativeLabels = Array.isArray(stats.mostNegative?.labels) ? stats.mostNegative.labels.join(' vs ') : String(stats.mostNegative?.labels || '');
      if(stats.mostNegative && !stats.useAbs && mostNegativeLabels !== strongestLabels){
        const label = Array.isArray(stats.mostNegative.labels)
          ? stats.mostNegative.labels.join(' vs ')
          : String(stats.mostNegative.labels || '');
        const row = appendStatRow(`Most negative ${correlationSymbol}`, label);
        const pieces = [];
        if(Number.isFinite(stats.mostNegative.value)){
          pieces.push(` = ${stats.mostNegative.value.toFixed(stats.decimals ?? 2)}`);
        }
        if(Number.isFinite(stats.mostNegative.count)){
          pieces.push(` (n = ${stats.mostNegative.count})`);
        }
        row.querySelector('.heatmap-stats-summary-row__value')?.append(global.document.createTextNode(pieces.join('')));
      }
      if(Shared.statsReporting && typeof Shared.statsReporting.appendReportPanel === 'function'){
        Shared.statsReporting.appendReportPanel(state.statsEl, {
          methodsText: [
            `Heatmap correlation statistics were generated from the current numeric matrix using the ${methodLabel} method${stats.useAbs ? '; absolute correlations were displayed while raw signed values were retained where available for reporting' : ''}.`,
            stats.excludeIncompleteRows
              ? 'Correlations used only rows with finite observations across every selected item.'
              : 'Pairwise correlations used the available finite observations for each item pair.',
            correlationInferenceText,
            (stats.method === 'pearson' || stats.method === 'spearman')
              ? `Correlation intervals use nominal ${stats.correlationConfidenceLevel || 95}% Fisher-z bounds${stats.method === 'spearman' ? ' (approximate for Spearman)' : ''}; these bounds are not multiplicity-adjusted and are unavailable for n ≤ 3 or |r| = 1.`
              : 'Uncentered correlations have no Fisher-z interval.',
            'The displayed row and column order reflects the active clustering settings.'
          ].join(' '),
          resultsText: [
            `Items analyzed = ${stats.itemCount || 0}; pairs evaluated = ${stats.pairCount || 0}.`,
            stats.strongest ? `The strongest absolute correlation was |${correlationSymbol}| = ${Number(stats.strongest.value).toFixed(stats.decimals ?? 3)} between ${Array.isArray(stats.strongest.labels) ? stats.strongest.labels.join(' and ') : String(stats.strongest.labels || '')}.` : null
          ].filter(Boolean).join(' '),
          figureSummary: buildHeatmapFigureSummary(stats),
          analysisSpec: {
            component: 'heatmap',
            type: stats.type,
            method: stats.method || null,
            useAbs: !!stats.useAbs,
            itemCount: stats.itemCount || 0,
            pairCount: stats.pairCount || 0,
            showSignificance: !!stats.showSignificance,
            computeInference: !!stats.computeInference,
            correlationConfidenceLevel: stats.correlationConfidenceLevel || 95,
            excludeIncompleteRows: !!stats.excludeIncompleteRows,
            significanceCorrection,
            inferenceLevel: Number.isFinite(Number(stats.inferenceLevel)) ? Number(stats.inferenceLevel) : null,
            inferencePairCount: inference.inferencePairCount,
            unavailablePValueCount: inference.unavailablePValueCount,
            inference: (stats.showSignificance || stats.computeInference) && typeof Shared.statsInference?.createSnapshot === 'function'
              ? Shared.statsInference.createSnapshot({
                  tabId:getHeatmapStatsInferenceTabId(),
                  method:significanceCorrection,
                  includeOverall:false,
                  includeComparisons:true
                })
              : null,
            testedPairCount: reportPairCount,
            rowClusterLabel: stats.rowClusterLabel || null,
            columnClusterLabel: stats.columnClusterLabel || null
          }
        }, {
          title: 'Reporting and reproducibility',
          scheduleFigureSummary: options.scheduleFigureSummary !== false
        });
      }
      const hasDisplayedPValues = (stats.showSignificance === true || stats.computeInference === true)
        && stats.method !== 'uncentered'         && pairResults.some(pair => {
          const value = toNumericPValue(pair?.rawPValue ?? pair?.pValue);
          return Number.isFinite(value) && value >= 0 && value <= 1;
        });
      setHeatmapPValueFormatVisible(hasDisplayedPValues);
      const statsSession = getActiveHeatmapSessionForState();
      const panelModel = captureHeatmapStatsPanelModel(null, statsSession);
      updateHeatmapResultsState(statsSession, results => {
        results.stats = cloneSimple(state.lastStats) || null;
        results.statsPanelModel = normalizeHeatmapStatsPanelModel(panelModel);
      });
      return;
    }
    if(stats.type === 'values'){
      appendStatRow('Rows', String(stats.rowCount || 0));
      appendStatRow('Columns', String(stats.columnCount || 0));
      if(Number.isFinite(stats.finiteCount)){
        appendStatRow('Cells with data', String(stats.finiteCount));
      }
      if(Number.isFinite(stats.min)){
        appendStatRow('Minimum', stats.min.toFixed(stats.decimals ?? 2));
      }
      if(Number.isFinite(stats.max)){
        appendStatRow('Maximum', stats.max.toFixed(stats.decimals ?? 2));
      }
      if(Number.isFinite(stats.mean)){
        appendStatRow('Mean', stats.mean.toFixed(stats.decimals ?? 2));
      }
      if(stats.scaleCustomized && Number.isFinite(stats.scaleMin) && Number.isFinite(stats.scaleMax)){
        appendStatRow('Color scale', `${stats.scaleMin.toFixed(stats.decimals ?? 2)} to ${stats.scaleMax.toFixed(stats.decimals ?? 2)} (custom)`);
      }
      if(stats.logApplied !== undefined){
        appendStatRow('Log transform', stats.logApplied ? 'Applied' : 'Not applied');
      }
      if(stats.rowsFiltered){
        appendStatRow('Rows filtered', String(stats.rowsFiltered));
      }
      if(stats.columnsRemoved){
        appendStatRow('Columns removed', String(stats.columnsRemoved));
      }
      if(stats.rowClusterLabel){
        appendStatRow('Row clustering', stats.rowClusterLabel + (stats.rowDendrogram ? ' (dendrogram)' : ''));
      }
      if(stats.columnClusterLabel){
        appendStatRow('Column clustering', stats.columnClusterLabel + (stats.columnDendrogram ? ' (dendrogram)' : ''));
      }
      if(stats.adjustments){
        if(stats.adjustments.centerRows){
          appendStatRow('Rows centered', String(stats.adjustments.centerRows));
        }
        if(stats.adjustments.normalizeRows && stats.adjustments.normalizeRows.normalized !== undefined){
          appendStatRow('Rows normalized', String(stats.adjustments.normalizeRows.normalized));
        }
        if(stats.adjustments.centerColumns){
          appendStatRow('Columns centered', String(stats.adjustments.centerColumns));
        }
        if(stats.adjustments.normalizeColumns && stats.adjustments.normalizeColumns.normalized !== undefined){
          appendStatRow('Columns normalized', String(stats.adjustments.normalizeColumns.normalized));
        }
      }
      if(Shared.statsReporting && typeof Shared.statsReporting.appendReportPanel === 'function'){
        Shared.statsReporting.appendReportPanel(state.statsEl, {
          methodsText: `Heatmap value summaries were generated from the current matrix after applying the active parsing, filtering, and transformation settings. Only finite numeric cells contributed to descriptive summaries; missing or non-numeric cells were ignored. The displayed row and column order reflects the active clustering settings. ${stats.logApplied === true ? 'The reported values reflect the active log-transformed matrix.' : stats.logApplied === false ? 'No log transform was applied to the summarized values.' : ''}`,
          resultsText: [
            `The matrix contained ${stats.rowCount || 0} ${Number(stats.rowCount || 0) === 1 ? 'row' : 'rows'} and ${stats.columnCount || 0} ${Number(stats.columnCount || 0) === 1 ? 'column' : 'columns'}${Number.isFinite(stats.finiteCount) ? `, including ${stats.finiteCount} finite numeric ${stats.finiteCount === 1 ? 'cell' : 'cells'}` : ''}.`,
            Number.isFinite(stats.min) && Number.isFinite(stats.max) ? `Finite cell values ranged from ${stats.min.toFixed(stats.decimals ?? 2)} to ${stats.max.toFixed(stats.decimals ?? 2)}${Number.isFinite(stats.mean) ? `, with a mean of ${stats.mean.toFixed(stats.decimals ?? 2)}` : ''}.` : null
          ].filter(Boolean).join(' '),
          figureSummary: buildHeatmapFigureSummary(stats),
          analysisSpec: {
            component: 'heatmap',
            type: stats.type,
            rowCount: stats.rowCount || 0,
            columnCount: stats.columnCount || 0,
            finiteCount: Number.isFinite(stats.finiteCount) ? stats.finiteCount : null,
            logApplied: stats.logApplied === undefined ? null : !!stats.logApplied,
            rowsFiltered: stats.rowsFiltered || 0,
            columnsRemoved: stats.columnsRemoved || 0
          }
        }, {
          title: 'Reporting and reproducibility',
          scheduleFigureSummary: options.scheduleFigureSummary !== false
        });
      }
      setHeatmapPValueFormatVisible(false);
      const statsSession = getActiveHeatmapSessionForState();
      const panelModel = captureHeatmapStatsPanelModel(null, statsSession);
      updateHeatmapResultsState(statsSession, results => {
        results.stats = cloneSimple(state.lastStats) || null;
        results.statsPanelModel = normalizeHeatmapStatsPanelModel(panelModel);
      });
      return;
    }
    if(stats.type === 'empty'){
      state.statsEl.textContent = stats.message || 'No data available for the current configuration.';
      state.statsPanelModel = { resultsModel: null, reportModel: null };
      updateHeatmapResultsState(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), results => {
        results.stats = cloneSimple(state.lastStats) || null;
        results.statsPanelModel = normalizeHeatmapStatsPanelModel(state.statsPanelModel);
      });
      return;
    }
    state.statsEl.textContent = 'Add numeric data to draw the heatmap.';
    state.statsPanelModel = { resultsModel: null, reportModel: null };
    updateHeatmapResultsState(getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), results => {
      results.stats = cloneSimple(state.lastStats) || null;
      results.statsPanelModel = normalizeHeatmapStatsPanelModel(state.statsPanelModel);
    });
  }

  function getDefaultHeatmapColorScheme(){
    return String(Shared.colorSchemes?.getDefaultSchemeId?.('heatmap') || 'normal').trim().toLowerCase() || 'normal';
  }

  function normalizeHeatmapColorScheme(value){
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return normalized || getDefaultHeatmapColorScheme();
  }

  function getHeatmapColorScheme(session = null){
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const value = normalizeHeatmapColorScheme(owner?.state?.colorScheme ?? state.colorScheme);
    if(owner){
      owner.state.colorScheme = value;
      owner.updatedAt = Date.now();
    }
    if(!owner || isHeatmapSessionActiveForModuleState(owner)){
      state.colorScheme = value;
    }
    return value;
  }

  function setHeatmapColorScheme(value, session = null){
    const normalized = normalizeHeatmapColorScheme(value);
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    if(owner){
      owner.state.colorScheme = normalized;
      owner.updatedAt = Date.now();
    }
    if(!owner || isHeatmapSessionActiveForModuleState(owner)){
      state.colorScheme = normalized;
    }
    return normalized;
  }

  function renderHeatmapFigureSummary(tabId, reason = 'heatmap-stats-update'){
    const ownerTabId = String(tabId || getHeatmapProjectionTabId() || '').trim() || null;
    if(!ownerTabId || typeof Shared.statsFigureSummary?.renderForTab !== 'function'){
      return false;
    }
    return Shared.statsFigureSummary.renderForTab(ownerTabId, {
      componentType: 'heatmap',
      allowDuringResize: true,
      graphRedrawn: true,
      reason
    }) === true;
  }


  function parseHeatmapFontSizePx(value){
    if(value == null){ return NaN; }
    if(typeof value === 'number'){ return value; }
    const raw = String(value).trim();
    if(!raw){ return NaN; }
    const numeric = Number.parseFloat(raw);
    if(!Number.isFinite(numeric)){ return NaN; }
    if(raw.endsWith('pt')){
      return typeof chartStyle.ptToPx === 'function' ? chartStyle.ptToPx(numeric) : numeric * 1.3333;
    }
    return numeric;
  }

  function parseHeatmapStoredFontSizePx(style){
    const rawSize = parseHeatmapFontSizePx(style?.fontSize);
    if(!Number.isFinite(rawSize)){ return NaN; }
    const displayScaleReference = Number(style?.fontSizeDisplayScaleReference);
    return Number.isFinite(displayScaleReference) && displayScaleReference > 0
      ? rawSize * displayScaleReference
      : rawSize;
  }

  function resolveHeatmapLabelMetrics({
    rowLabels,
    columnLabels,
    rowLabelKeys,
    columnLabelKeys,
    baseLabelFontSize,
    scaledFontSize,
    ownerTabId,
    horizontalColumns = false
  } = {}){
    const safeRows = Array.isArray(rowLabels) ? rowLabels : [];
    const safeColumns = Array.isArray(columnLabels) ? columnLabels : [];
    const fallbackFontSize = Math.max(1, Number(baseLabelFontSize) || 1);
    const fontStyles = exportFontStyles('heatmap', { tabId: ownerTabId || null }) || null;
    const graphStyle = fontStyles?.__graph__;
    const graphFontSize = parseHeatmapStoredFontSizePx(graphStyle);
    const rowCollectionToken = fontControls?.getCollectionStyleToken?.('rowLabels') || '__collection__:rowLabels';
    const columnCollectionToken = fontControls?.getCollectionStyleToken?.('columnLabels') || '__collection__:columnLabels';
    const rowCollectionStyle = fontStyles?.[rowCollectionToken];
    const columnCollectionStyle = fontStyles?.[columnCollectionToken];
    const rowCollectionFontSize = parseHeatmapStoredFontSizePx(rowCollectionStyle);
    const columnCollectionFontSize = parseHeatmapStoredFontSizePx(columnCollectionStyle);
    const hasDisplaySizedStyle = style => Number.isFinite(Number(style?.fontSizeDisplayScaleReference))
      && Number(style.fontSizeDisplayScaleReference) > 0;
    const graphDisplaySizeOverride = hasDisplaySizedStyle(graphStyle);
    const rowLabelDisplaySizeOverride = graphDisplaySizeOverride || hasDisplaySizedStyle(rowCollectionStyle);
    const columnLabelDisplaySizeOverride = graphDisplaySizeOverride || hasDisplaySizedStyle(columnCollectionStyle);
    const scaleFontSize = Number(chartStyle.resolveScopedLabelMeasureFont?.({
      styles: fontStyles,
      collection: 'scale',
      fallbackPx: Math.max(8, Math.round((Number(scaledFontSize) || fallbackFontSize) * 0.9))
    })?.fontSizePx) || Math.max(8, Math.round((Number(scaledFontSize) || fallbackFontSize) * 0.9));
    const resolveInheritedLabelFontSize = (fallback, collectionFontSize = NaN) => {
      if(Number.isFinite(collectionFontSize)){
        return collectionFontSize;
      }
      return Number.isFinite(graphFontSize) ? graphFontSize : fallback;
    };
    const resolveLabelFontSize = (key, fallback, collectionFontSize = NaN) => {
      const override = parseHeatmapStoredFontSizePx(fontStyles?.[key]);
      return Number.isFinite(override)
        ? override
        : resolveInheritedLabelFontSize(fallback, collectionFontSize);
    };
    const rowInheritedFontSize = resolveInheritedLabelFontSize(fallbackFontSize, rowCollectionFontSize);
    const columnInheritedFontSize = resolveInheritedLabelFontSize(fallbackFontSize, columnCollectionFontSize);
    const rowLabelDisplaySizeOverrides = safeRows.map((_, index) => (
      rowLabelDisplaySizeOverride || hasDisplaySizedStyle(fontStyles?.[rowLabelKeys?.[index] || `row-label-${index}`])
    ));
    const columnLabelDisplaySizeOverrides = safeColumns.map((_, index) => (
      columnLabelDisplaySizeOverride || hasDisplaySizedStyle(fontStyles?.[columnLabelKeys?.[index] || `column-label-${index}`])
    ));
    const rowFontSizes = safeRows.map((_, index) => resolveLabelFontSize(
      rowLabelKeys?.[index] || `row-label-${index}`,
      fallbackFontSize,
      rowCollectionFontSize
    ));
    const columnFontSizes = safeColumns.map((_, index) => resolveLabelFontSize(
      columnLabelKeys?.[index] || `column-label-${index}`,
      fallbackFontSize,
      columnCollectionFontSize
    ));
    // Per-label display-sized overrides must not participate in the automatic
    // role-wide fit calculation. Otherwise changing one selected label changes
    // the projection scale of every sibling label.
    const rowAutoFontSizes = rowFontSizes.map((value, index) => (
      !rowLabelDisplaySizeOverride && rowLabelDisplaySizeOverrides[index]
        ? rowInheritedFontSize
        : value
    ));
    const columnAutoFontSizes = columnFontSizes.map((value, index) => (
      !columnLabelDisplaySizeOverride && columnLabelDisplaySizeOverrides[index]
        ? columnInheritedFontSize
        : value
    ));
    const titleFontSize = resolveLabelFontSize(
      'graphTitle',
      Number.isFinite(graphFontSize) ? graphFontSize : (Number(scaledFontSize) || fallbackFontSize)
    );
    const maxRowFontSize = rowAutoFontSizes.reduce((maxValue, value) => Math.max(maxValue, value), fallbackFontSize);
    const maxColumnFontSize = columnAutoFontSizes.reduce((maxValue, value) => Math.max(maxValue, value), fallbackFontSize);
    const measureFonts = new Map();
    let measureFailureLogged = false;
    const resolveMeasureFont = (size, collection, role) => {
      const safeSize = Math.max(4, Math.round(size || fallbackFontSize));
      // Most dense labels inherit the same collection font. Only explicitly
      // styled occurrences need their own measurement profile.
      const scopedRole = fontStyles?.[role] ? role : '';
      const key = JSON.stringify([safeSize, collection, scopedRole]);
      if(!measureFonts.has(key)){
        const profile = chartStyle.resolveScopedLabelMeasureFont({
          styles: fontStyles, collection, role: scopedRole, fallbackPx: safeSize
        });
        // The layout already resolves size (including the independent
        // display-size override policy). Reuse that size, but measure in
        // the actual owner's inherited face, weight and slant.
        measureFonts.set(key, `${profile.fontStyle} ${profile.fontWeight} ${safeSize}px ${profile.fontFamily}`);
      }
      return measureFonts.get(key);
    };
    const measureWidth = (label, size, collection, role) => {
      if(typeof chartStyle.measureText === 'function'){
        try{
          return chartStyle.measureText(label || '', resolveMeasureFont(size, collection, role));
        }catch(err){
          if(!measureFailureLogged){
            measureFailureLogged = true;
            debugLog('Debug: heatmap label measurement fallback', {
              message: err?.message || String(err)
            });
          }
        }
      }
      const fallbackSize = Number.isFinite(size) ? size : fallbackFontSize;
      return String(label || '').length * fallbackSize * 0.6;
    };
    const fontBoxes = new Map();
    const measureHeight = (size, collection, role) => {
      const font = resolveMeasureFont(size,collection,role);
      if(!fontBoxes.has(font)){
        const box = chartStyle.measureFontBox?.(font);
        fontBoxes.set(font,box ? box.ascent+box.descent : size*1.15);
      }
      return fontBoxes.get(font);
    };
    const rowLabelHeights = rowFontSizes.map((size,index)=>
      measureHeight(size,'rowLabels',rowLabelKeys?.[index] || `row-label-${index}`));
    const columnLabelSpans = columnFontSizes.map((size,index)=>{
      const role=columnLabelKeys?.[index] || `column-label-${index}`;
      return horizontalColumns ? measureWidth(safeColumns[index],size,'columnLabels',role)
        : measureHeight(size,'columnLabels',role);
    });
    return {
      fontStyles,
      rowLabelHeights,
      columnLabelSpans,
      graphFontSize,
      rowFontSizes,
      columnFontSizes,
      rowLabelDisplaySizeOverrides,
      columnLabelDisplaySizeOverrides,
      titleFontSize,
      scaleFontSize,
      maxRowFontSize,
      maxColumnFontSize,
      rowLabelDisplaySizeOverride,
      columnLabelDisplaySizeOverride,
      maxRowLabelWidth: safeRows.reduce(
        (maxValue, label, index) => Math.max(maxValue, measureWidth(label, rowAutoFontSizes[index], 'rowLabels', rowLabelKeys?.[index] || `row-label-${index}`)),
        0
      ),
      maxColumnLabelWidth: safeColumns.reduce(
        (maxValue, label, index) => Math.max(maxValue, measureWidth(label, columnAutoFontSizes[index], 'columnLabels', columnLabelKeys?.[index] || `column-label-${index}`)),
        0
      )
    };
  }

  // Scene-space interval planning: labels are centered on their cells.
  // Scan the full physical role sequence, including labels omitted from a
  // live dense projection but present in the export. No matrix geometry or
  // authored font preference is modified by this advisory constraint.
  function resolveHeatmapLabelCollisions(projection, scales){
    const scan = (spans, overrides, pitch, scale) => {
      if(!Array.isArray(spans) || !Number.isFinite(pitch) || pitch<=0) return 0;
      let right=-Infinity, conflicts=0;
      spans.forEach((span,index)=>{
        const extent=span*(overrides?.[index] ? 1 : scale);
        if(!Number.isFinite(extent) || extent<=0) return;
        const left=index*pitch-extent/2;
        if(left<right) conflicts++;
        right=Math.max(right,index*pitch+extent/2);
      });
      return conflicts;
    };
    return {
      rows:projection.matrixAppearance?.rowLabels === 'hidden' ? 0 : scan(projection.rowLabelHeights,projection.rowLabelDisplaySizeOverrides,
        projection.cellHeight*scales.y,scales.rowLabel),
      columns:scan(projection.columnLabelSpans,projection.columnLabelDisplaySizeOverrides,
        projection.cellWidth*scales.x,scales.columnLabel)
    };
  }

  function projectHeatmapLabelReadability(svg, collisions){
    const root=svg?.closest('#heatmapPage') || null;
    const notice=root?.querySelector('[data-heatmap-label-readability]');
    if(!notice) return;
    const axes=[];
    if(collisions?.rows) axes.push('row');
    if(collisions?.columns) axes.push('column');
    notice.hidden=!axes.length;
    notice.textContent=axes.length
      ? `Overlapping ${axes.join(' and ')} labels are expected at this size. Increase the matrix extent, reduce label font size, or use vertical column labels. Your dimensions and typography are retained.`
      : '';
  }

  function resolveHeatmapAspectAdjustment({
    rendererAspectLocked,
    drawableFrame,
    viewWidth,
    viewHeight
  } = {}){
    if(rendererAspectLocked){
      return { adjustX: 1, adjustY: 1 };
    }
    const displayWidth = Number(drawableFrame?.width);
    const displayHeight = Number(drawableFrame?.height);
    if(!Number.isFinite(displayWidth) || !Number.isFinite(displayHeight) || displayWidth <= 0 || displayHeight <= 0){
      return { adjustX: 1, adjustY: 1 };
    }
    const scaleX = viewWidth > 0 ? displayWidth / viewWidth : 1;
    const scaleY = viewHeight > 0 ? displayHeight / viewHeight : 1;
    if(!Number.isFinite(scaleX) || !Number.isFinite(scaleY) || scaleX <= 0 || scaleY <= 0){
      return { adjustX: 1, adjustY: 1 };
    }
    const minScale = Math.min(scaleX, scaleY);
    const textScale = Number.isFinite(minScale) && minScale > 0
      ? minScale
      : (Math.sqrt(Math.max(scaleX * scaleY, 0)) || 1);
    return {
      adjustX: Math.max(1, textScale / scaleX),
      adjustY: Math.max(1, textScale / scaleY),
      scaleX,
      scaleY,
      textScale,
      scaleMode: 'min'
    };
  }

  function resolveHeatmapRightRailLayout({
    baseTotalWidth,
    totalHeight,
    drawableFrame,
    rendererAspectLocked = false,
    maxRowLabelWidthPx = 42,
    rowLabelFontSizePx = DEFAULT_HEATMAP_FONT_SIZE_PT,
    rowLabelDisplayScale = 1,
    rowLabelPaddingDisplayPx = 6,
    scaleLabelReservePx = 48,
    matrixAppearance,
    projectionScale = null
  } = {}){
    const contentWidth = Number(baseTotalWidth);
    const contentHeight = Number(totalHeight);
    const displayWidth = Number(drawableFrame?.width);
    const displayHeight = Number(drawableFrame?.height);
    const projectedLabelRail = resolveHeatmapProjectedRowLabelRail({
      maxRowLabelWidthPx,
      rowLabelFontSizePx,
      rowLabelDisplayScale,
      rowLabelPaddingPx: rowLabelPaddingDisplayPx,
      rowLabels: matrixAppearance?.rowLabels
    });
    const displayTargets = {
      labelColumnWidth: projectedLabelRail.labelColumnWidthPx,
      ...resolveHeatmapColorBarTargets(matrixAppearance, projectedLabelRail.legendGapPx),
      scaleTickLabelGap: HEATMAP_COLOR_SCALE_TICK_LABEL_GAP_PX,
      scaleLabelReserve: Math.max(1, Number(scaleLabelReservePx) || 48)
        + HEATMAP_COLOR_SCALE_TRAILING_RESERVE_PX
    };
    const targetWidth = Object.values(displayTargets).reduce((sum, value) => sum + value, 0);
    let logicalPerDisplayPixel = 1;
    if(Number.isFinite(projectionScale) && projectionScale > 0){
      logicalPerDisplayPixel = 1 / projectionScale;
    }else if(
      !Number.isFinite(contentWidth) || contentWidth <= 0
      || !Number.isFinite(displayWidth) || displayWidth <= targetWidth
    ){
      logicalPerDisplayPixel = 1;
    }else{
      const widthLimitedTotal = (targetWidth * contentWidth) / (displayWidth - targetWidth);
      logicalPerDisplayPixel = widthLimitedTotal / targetWidth;
      if(rendererAspectLocked && Number.isFinite(contentHeight) && contentHeight > 0
        && Number.isFinite(displayHeight) && displayHeight > 0){
        const heightScale = displayHeight / contentHeight;
        const heightLimitedTotal = targetWidth / heightScale;
        const widthScale = displayWidth / (contentWidth + heightLimitedTotal);
        if(widthScale >= heightScale){
          logicalPerDisplayPixel = 1 / heightScale;
        }
      }
    }
    const resolved = Object.fromEntries(
      Object.entries(displayTargets).map(([key, value]) => [key, value * logicalPerDisplayPixel])
    );
    return {
      ...resolved,
      labelPaddingX: projectedLabelRail.labelPaddingPx * logicalPerDisplayPixel,
      rowLabelDisplayScale: projectedLabelRail.displayScale,
      scaleGapDisplayPx: displayTargets.scalePadding,
      totalWidth: targetWidth * logicalPerDisplayPixel,
      logicalPerDisplayPixel
    };
  }

  function resolveHeatmapLegendLayout({
    mode,
    dataStartY,
    heatmapHeight,
    totalWidth,
    totalHeight,
    drawableFrame,
    rendererAspectLocked = false
  } = {}){
    const resolvedMode = normalizeHeatmapLegendHeightMode(mode);
    const matrixHeight = Math.max(1, Number(heatmapHeight) || 1);
    const matrixTop = Number(dataStartY) || 0;
    const displayWidth = Number(drawableFrame?.width);
    const displayHeight = Number(drawableFrame?.height);
    const viewWidth = Number(totalWidth);
    const viewHeight = Number(totalHeight);
    const projectedScaleX = Number.isFinite(displayWidth) && displayWidth > 0 && Number.isFinite(viewWidth) && viewWidth > 0
      ? displayWidth / viewWidth
      : NaN;
    const projectedScaleY = Number.isFinite(displayHeight) && displayHeight > 0 && Number.isFinite(viewHeight) && viewHeight > 0
      ? displayHeight / viewHeight
      : NaN;
    const displayScaleY = rendererAspectLocked
      ? Math.min(projectedScaleX, projectedScaleY)
      : projectedScaleY;
    const safeDisplayScaleY = Number.isFinite(displayScaleY) && displayScaleY > 0 ? displayScaleY : 1;
    if(resolvedMode !== 'fixed'){
      return {
        mode: resolvedMode,
        startY: matrixTop,
        height: matrixHeight,
        displayHeight: NaN,
        displayScaleY: safeDisplayScaleY
      };
    }
    const targetDisplayHeight = Math.min(
      HEATMAP_FIXED_LEGEND_HEIGHT_PX,
      matrixHeight * safeDisplayScaleY
    );
    const height = Math.min(matrixHeight, targetDisplayHeight / safeDisplayScaleY);
    return {
      mode: resolvedMode,
      startY: matrixTop,
      height,
      displayHeight: height * safeDisplayScaleY,
      displayScaleY: safeDisplayScaleY
    };
  }

  function resolveLogicalHeatmapSceneLayout(options = {}){
    if(normalizeHeatmapMatrixExtent(options.matrixExtentPt) !== null){
      // Reuse the ordinary scene solver at physical scale, independently
      // of the current window or zoom. Only the viewport fits the scene.
      options = {...options,drawableFrame:null,rendererAspectLocked:true};
    }
    const rowCount = Math.max(1, Number(options.rowCount) || 1);
    const columnCount = Math.max(1, Number(options.columnCount) || 1);
    const cellSize = resolveHeatmapMatrixCellSize({ ...options, rowCount, columnCount });
    const scaledFontSize = Math.max(1, Number(options.scaledFontSize) || 1);
    const titleFontSize = Math.max(1, Number(options.titleFontSize) || scaledFontSize);
    const maxRowLabelFontSize = Math.max(1, Number(options.maxRowLabelFontSize) || scaledFontSize);
    const maxColumnLabelFontSize = Math.max(1, Number(options.maxColumnLabelFontSize) || scaledFontSize);
    const scaleFontSize = Math.max(1, Number(options.scaleFontSize) || scaledFontSize * 0.9);
    const extraLabelRowHeight = Math.max(0, Number(options.extraLabelRowHeight) || 0);
    const titleAdditionalExtent = Math.max(0, Number(options.titleAdditionalExtent) || 0);
    const extent = normalizeHeatmapMatrixExtent(options.matrixExtentPt);
    const appearance = normalizeHeatmapMatrixAppearance(options.matrixAppearance, extent);
    const ratio = extent !== null && appearance.proportions !== 'cells'
      ? heatmapMatrixRatio(appearance, rowCount, columnCount) : null;
    const side = extent * (4 / 3);
    const heatmapWidth = ratio ? side * Math.min(1, ratio) : columnCount * cellSize;
    const heatmapHeight = ratio ? side / Math.max(1, ratio) : rowCount * cellSize;
    const cellWidth = heatmapWidth / columnCount;
    const cellHeight = heatmapHeight / rowCount;
    const outerPadding = Math.max(24, Math.round(scaledFontSize * 1.25));
    const horizontalEdgePadding = chartStyle.resolveGraphHorizontalEdgePadding
      ? chartStyle.resolveGraphHorizontalEdgePadding()
      : 8;
    const titleGap = Math.max(8, Math.round(titleFontSize * 0.6));
    const titleHeight = Math.max(16, Math.round(titleFontSize * 1.1)) + titleAdditionalExtent;
    const matrixLeft = horizontalEdgePadding;
    const matrixTop = outerPadding + titleHeight + titleGap;
    const rowDendroWidth = options.showRowDendrogram
      ? Math.min(320, Math.max(60, Math.round(Math.max(cellSize * 1.6, heatmapWidth * 0.18))))
      : 0;
    const columnDendroHeight = options.showColumnDendrogram
      ? Math.max(60, Math.round(Math.max(cellSize * 1.3, heatmapHeight * 0.18)))
      : 0;
    const dendrogramPadding = (rowDendroWidth || columnDendroHeight)
      ? Math.max(12, Math.round(cellSize * 0.25))
      : Math.max(8, Math.round(cellSize * 0.2));
    const marginRight = horizontalEdgePadding;
    // Bottom labels already occupy their own band in the physical scene.
    let marginBottom = options.matrixExtentPt && options.matrixAppearance?.columnLabels === 'bottom'
      ? horizontalEdgePadding : 120;
    if(columnDendroHeight){
      marginBottom += columnDendroHeight + dendrogramPadding;
    }
    const scaleLabelReservePx = Math.max(48, Math.ceil(scaleFontSize * 3));
    const dataStartX = matrixLeft + rowDendroWidth;
    const columnLabelPadding = Math.max(6, Math.round(maxColumnLabelFontSize * 0.35));
    const columnLabelDescenderPad = Math.max(4, Math.ceil(maxColumnLabelFontSize * 0.25));
    const buildLayout = (adjustX, rowLabelDisplayScale, rowLabelPaddingDisplayPx, projectionScale = null) => {
      const lengthScale = Number.isFinite(adjustX) ? adjustX : 1;
      const layoutMatrixTop = projectionScale > 0 ? matrixTop / projectionScale : matrixTop;
      const paddingY = columnLabelPadding * lengthScale;
      const descenderY = columnLabelDescenderPad * lengthScale;
      const labelRowHeight = Math.max(
        cellSize,
        Math.ceil((options.matrixAppearance?.columnRotation === 'horizontal' ? maxColumnLabelFontSize * 1.15
          : (Number(options.maxColumnLabelWidth) || 0)) * lengthScale + paddingY * 2 + descenderY)
      );
      const baseTotalWidth = dataStartX
        + heatmapWidth
        + marginRight;
      const projectedTotalHeight = layoutMatrixTop
        + labelRowHeight
        + heatmapHeight
        + marginBottom
        + extraLabelRowHeight;
      const rightRail = resolveHeatmapRightRailLayout({
        baseTotalWidth,
        totalHeight: projectedTotalHeight,
        drawableFrame: options.drawableFrame,
        rendererAspectLocked: !!options.rendererAspectLocked,
        maxRowLabelWidthPx: options.maxRowLabelWidth,
        rowLabelFontSizePx: maxRowLabelFontSize,
        rowLabelDisplayScale,
        rowLabelPaddingDisplayPx,
        matrixAppearance: options.matrixAppearance,
        scaleLabelReservePx,
        projectionScale
      });
      return {
        ...rightRail,
        matrixTop: layoutMatrixTop,
        labelRowHeight,
        totalWidth: baseTotalWidth + rightRail.totalWidth,
        totalHeight: layoutMatrixTop + labelRowHeight + heatmapHeight + marginBottom,
        paddingY,
        descenderY
      };
    };
    const solveLayout = (rowLabelDisplayScale, rowLabelPaddingDisplayPx) => {
      let layout = buildLayout(1, rowLabelDisplayScale, rowLabelPaddingDisplayPx);
      let aspectAdjust = resolveHeatmapAspectAdjustment({
        rendererAspectLocked: !!options.rendererAspectLocked,
        drawableFrame: options.drawableFrame,
        viewWidth: layout.totalWidth,
        viewHeight: layout.totalHeight
      });
      if(aspectAdjust.adjustX > 1 || aspectAdjust.adjustY > 1){
        layout = buildLayout(aspectAdjust.adjustX, rowLabelDisplayScale, rowLabelPaddingDisplayPx);
        const refinedAdjust = resolveHeatmapAspectAdjustment({
          rendererAspectLocked: !!options.rendererAspectLocked,
          drawableFrame: options.drawableFrame,
          viewWidth: layout.totalWidth,
          viewHeight: layout.totalHeight
        });
        const finalAdjustX = Math.max(aspectAdjust.adjustX, refinedAdjust.adjustX);
        const finalAdjustY = Math.max(aspectAdjust.adjustY, refinedAdjust.adjustY);
        if(finalAdjustX > aspectAdjust.adjustX + 0.01 || finalAdjustY > aspectAdjust.adjustY + 0.01){
          layout = buildLayout(finalAdjustX, rowLabelDisplayScale, rowLabelPaddingDisplayPx);
        }
        aspectAdjust = { ...aspectAdjust, adjustX: finalAdjustX, adjustY: finalAdjustY };
      }
      return { layout, aspectAdjust };
    };
    const displayWidth = Number(options.drawableFrame?.width);
    const displayHeight = Number(options.drawableFrame?.height);
    const resolveLayoutProjection = candidate => {
      const rawScaleX = Number.isFinite(displayWidth) && displayWidth > 0
        ? displayWidth / candidate.layout.totalWidth
        : 1;
      const rawScaleY = Number.isFinite(displayHeight) && displayHeight > 0
        ? displayHeight / (candidate.layout.totalHeight + extraLabelRowHeight)
        : 1;
      return {
        rawScaleX,
        rawScaleY,
        scaleY: options.rendererAspectLocked ? Math.min(rawScaleX, rawScaleY) : rawScaleY
      };
    };
    // Correlation rows share the column-label projection. Resolve that projection,
    // the row-label rail, and the matrix gap as one stable layout.
    let rowLabelPaddingDisplayPx = columnLabelPadding;
    let rowLabelDisplayScale = 1;
    let solved;
    // Explicit role sizes use independent projections; only automatic correlation
    // labels share the matrix-fit scale solved here.
    const solveLockedProjection = options.rendererAspectLocked
      && !options.rowLabelDisplaySizeOverride
      && !options.columnLabelDisplaySizeOverride
      && displayWidth > 0 && displayHeight > 0;
    if(solveLockedProjection){
      // Text correction preserves readable labels in display pixels. Reserve
      // their corrected extent at the same scale as the matrix, rather than
      // iterating a width-limited rail through its zero-remaining-width boundary.
      const projectAtScale = scale => {
        const roleScales = resolveHeatmapRoleTextScales({
          metrics: {
            rowCount, columnCount, cellSize,
            maxRowLabelFontSize, maxColumnLabelFontSize,
            rowLabelDisplaySizeOverride: options.rowLabelDisplaySizeOverride === true,
            columnLabelDisplaySizeOverride: options.columnLabelDisplaySizeOverride === true
          },
          scaleX: scale,
          scaleY: scale,
          fallbackScale: scale,
          independentLabels: options.independentLabels === true
        });
        const layout = buildLayout(
          roleScales.columnLabel / scale,
          roleScales.rowLabel,
          columnLabelPadding * roleScales.columnLabel,
          scale
        );
        return { layout, roleScales, scale };
      };
      let lower = 0;
      let upper = Math.min(displayWidth / heatmapWidth, displayHeight / heatmapHeight);
      // Occupied display width/height grow monotonically with matrix scale.
      // Solve that fit directly; a failed fixed-point pass is not a valid scene.
      for(let pass = 0; pass < 48; pass += 1){
        const candidate = projectAtScale((lower + upper) / 2);
        if(candidate.layout.totalWidth * candidate.scale <= displayWidth
          && (candidate.layout.totalHeight + extraLabelRowHeight) * candidate.scale <= displayHeight){
          lower = candidate.scale;
        }else{
          upper = candidate.scale;
        }
      }
      const projected = projectAtScale(lower || upper);
      rowLabelDisplayScale = projected.roleScales.rowLabel;
      solved = {
        layout: projected.layout,
        aspectAdjust: { adjustX: 1, adjustY: 1 }
      };
    }else{
      solved = solveLayout(rowLabelDisplayScale, rowLabelPaddingDisplayPx);
    }
    for(let pass = 0; !solveLockedProjection && pass < 8; pass += 1){
      const projection = resolveLayoutProjection(solved);
      const nextScale = resolveHeatmapProjectedRowLabelScale({
        metrics: {
          normalizedHeavyScene: false,
          rowCount,
          columnCount,
          cellSize,
          cellWidth,
          cellHeight,
          maxRowLabelFontSize,
          maxColumnLabelFontSize,
          rowLabelDisplaySizeOverride: options.rowLabelDisplaySizeOverride === true,
          columnLabelDisplaySizeOverride: options.columnLabelDisplaySizeOverride === true,
          matrixAppearance: options.matrixAppearance
        },
        scaleX: projection.rawScaleX,
        scaleY: projection.rawScaleY,
        rendererAspectLocked: !!options.rendererAspectLocked,
        independentLabels: options.independentLabels === true,
        rowLabels: options.matrixAppearance?.rowLabels
      });
      const nextPaddingDisplayPx = solved.layout.paddingY * projection.scaleY;
      if(
        Math.abs(nextScale - rowLabelDisplayScale) < 0.0001
        && Math.abs(nextPaddingDisplayPx - rowLabelPaddingDisplayPx) < 0.05
      ){
        break;
      }
      rowLabelDisplayScale = nextScale;
      rowLabelPaddingDisplayPx = nextPaddingDisplayPx;
      solved = solveLayout(rowLabelDisplayScale, rowLabelPaddingDisplayPx);
    }
    const { layout, aspectAdjust } = solved;
    const finalProjection = resolveLayoutProjection(solved);
    const labelMatrixGapDisplayPx = layout.paddingY * finalProjection.scaleY;
    return placeHeatmapLabelBands({
      normalized: false,
      totalWidth: layout.totalWidth,
      totalHeight: layout.totalHeight + extraLabelRowHeight,
      matrixLeft,
      matrixTop: layout.matrixTop,
      dataStartX,
      dataStartY: layout.matrixTop + layout.labelRowHeight + extraLabelRowHeight,
      heatmapWidth,
      heatmapHeight,
      cellWidth,
      cellHeight,
      labelColumnWidth: layout.labelColumnWidth,
      rowLabelDisplayScale,
      labelMatrixGapDisplayPx,
      scaleGapDisplayPx: layout.scaleGapDisplayPx,
      labelRowHeight: layout.labelRowHeight + extraLabelRowHeight,
      labelPaddingX: layout.labelPaddingX,
      labelPaddingY: layout.paddingY,
      labelDescenderPadY: layout.descenderY,
      rowDendroWidth,
      columnDendroHeight,
      dendrogramPadding,
      scalePadding: layout.scalePadding,
      scaleWidth: layout.scaleWidth,
      scaleTickLength: layout.scaleTickLength,
      scaleTickLabelGap: layout.scaleTickLabelGap,
      scaleLabelReserve: layout.scaleLabelReserve,
      scaleLabelGap: layout.scaleTickLength + layout.scaleTickLabelGap + layout.scaleLabelReserve,
      outerPadding,
      titleGap,
      titleHeight,
      aspectAdjust
    }, options.matrixAppearance);
  }

  function resolveHeatmapCellValueMetrics({
    orderedCells,
    rowCount,
    columnCount,
    maskLower,
    showCellText,
    effectiveCellSize,
    baseGraphFontSize
  } = {}){
    const cellValuePadding = Math.max(1, Math.round(effectiveCellSize * 0.08));
    const cellInnerSize = Math.max(1, effectiveCellSize - (cellValuePadding * 2));
    const heightFactor = 1.15;
    let fontSize = Math.min(
      Math.max(6, Math.round((Number(baseGraphFontSize) || 6) * 0.85)),
      Math.max(6, Math.floor(cellInnerSize))
    );
    const samples = [];
    if(showCellText){
      const seen = new Set();
      let longest = '';
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        for(let columnIndex = 0; columnIndex < columnCount; columnIndex += 1){
          if(maskLower && columnIndex < rowIndex){
            continue;
          }
          const text = String(orderedCells?.[rowIndex]?.[columnIndex]?.displayText || '').trim();
          if(!text){ continue; }
          if(text.length > longest.length){
            longest = text;
          }
          if(seen.size < 256 && !seen.has(text)){
            seen.add(text);
            samples.push(text);
          }
        }
      }
      if(longest && !seen.has(longest)){
        samples.push(longest);
      }
    }
    const measureMaxWidth = fontPx => {
      if(!samples.length){ return 0; }
      const safeFontPx = Math.max(4, Math.round(fontPx));
      const font = chartStyle.makeFont ? chartStyle.makeFont(safeFontPx) : `${safeFontPx}px sans-serif`;
      let maxWidth = 0;
      for(const value of samples){
        let width = NaN;
        if(typeof chartStyle.measureText === 'function'){
          try{
            width = chartStyle.measureText(value, font);
          }catch(_err){
            width = NaN;
          }
        }
        if(!Number.isFinite(width)){
          width = String(value || '').length * Math.max(4, fontPx) * 0.6;
        }
        maxWidth = Math.max(maxWidth, width);
      }
      return maxWidth;
    };
    const fits = (fontPx, widthPx) => Number.isFinite(fontPx)
      && fontPx > 0
      && (Number.isFinite(widthPx) ? widthPx : 0) <= cellInnerSize + 0.01
      && (fontPx * heightFactor) <= cellInnerSize + 0.01;
    let maxTextWidth = measureMaxWidth(fontSize);
    if(showCellText && samples.length && !fits(fontSize, maxTextWidth)){
      const widthRatio = cellInnerSize / Math.max(maxTextWidth, 1);
      const heightRatio = cellInnerSize / Math.max(fontSize * heightFactor, 1);
      fontSize = Math.max(4, Math.floor(fontSize * Math.min(1, widthRatio, heightRatio)));
      maxTextWidth = measureMaxWidth(fontSize);
      while(fontSize > 4 && !fits(fontSize, maxTextWidth)){
        fontSize -= 1;
        maxTextWidth = measureMaxWidth(fontSize);
      }
    }
    return {
      fontSize,
      maxTextWidth,
      padding: cellValuePadding,
      innerSize: cellInnerSize,
      heightFactor,
      sampleCount: samples.length
    };
  }

  function measureHeatmapNodeBounds(nodes, options = {}){
    const useScreenCoordinates = options.screen === true;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for(const node of Array.from(nodes || [])){
      if(!node){ continue; }
      let box = null;
      try{
        box = useScreenCoordinates
          ? node.getBoundingClientRect?.()
          : node.getBBox?.();
      }catch(_err){
        box = null;
      }
      if(!box){ continue; }
      const x = useScreenCoordinates ? Number(box.left) : Number(box.x);
      const y = useScreenCoordinates ? Number(box.top) : Number(box.y);
      const right = useScreenCoordinates ? Number(box.right) : x + Number(box.width);
      const bottom = useScreenCoordinates ? Number(box.bottom) : y + Number(box.height);
      if(!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(right) || !Number.isFinite(bottom)){
        continue;
      }
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, right);
      maxY = Math.max(maxY, bottom);
    }
    return minX === Infinity
      ? null
      : { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
  }

  function selectHeatmapProjectionIndices(count, maxCount){
    const total = Math.max(0, Math.floor(Number(count) || 0));
    const limit = Math.max(0, Math.floor(Number(maxCount) || 0));
    if(total === 0 || limit === 0){
      return [];
    }
    if(total <= limit){
      return Array.from({ length: total }, (_value, index) => index);
    }
    if(limit === 1){
      return [0];
    }
    const selected = [];
    const seen = new Set();
    for(let sampleIndex = 0; sampleIndex < limit; sampleIndex += 1){
      const index = Math.round((sampleIndex * (total - 1)) / (limit - 1));
      if(!seen.has(index)){
        seen.add(index);
        selected.push(index);
      }
    }
    return selected;
  }

  function resolveHeatmapLiveLabelIndices({
    count,
    screenSpan,
    minGapPx,
    hardLimit,
    dense
  } = {}){
    const total = Math.max(0, Math.floor(Number(count) || 0));
    if(!dense || total <= 0){
      return selectHeatmapProjectionIndices(total, total);
    }
    const span = Math.max(1, Number(screenSpan) || 1);
    const gap = Math.max(1, Number(minGapPx) || 1);
    const limit = Math.max(2, Math.min(
      Math.max(2, Math.floor(Number(hardLimit) || total)),
      Math.max(2, Math.floor(span / gap))
    ));
    return selectHeatmapProjectionIndices(total, limit);
  }

  function createHeatmapLabelProjectionMetadata({
    orderedRowLabels,
    orderedColumnLabels,
    rowLabelKeys,
    columnLabelKeys,
    rowLabelFontSizes,
    columnLabelFontSizes,
    rowLabelDisplaySizeOverrides,
    columnLabelDisplaySizeOverrides,
    uniformRowLabelFontSize,
    uniformColumnLabelFontSize,
    matrixLeft,
    matrixTop,
    labelColumnWidth,
    labelRowHeight,
    labelPaddingX,
    labelPaddingY,
    dataStartX,
    dataStartY,
    heatmapWidth,
    cellWidth,
    cellHeight,
    matrixAppearance,
    ownerTabId,
    renderedRowIndices,
    renderedColumnIndices
  } = {}){
    return {
      rowLabels: Array.isArray(orderedRowLabels) ? orderedRowLabels.slice() : [],
      columnLabels: Array.isArray(orderedColumnLabels) ? orderedColumnLabels.slice() : [],
      ...(rowLabelKeys ? {rowLabelKeys:rowLabelKeys.slice()} : {}),
      ...(columnLabelKeys ? {columnLabelKeys:columnLabelKeys.slice()} : {}),
      rowLabelFontSizes: Array.isArray(rowLabelFontSizes) ? rowLabelFontSizes.slice() : [],
      columnLabelFontSizes: Array.isArray(columnLabelFontSizes) ? columnLabelFontSizes.slice() : [],
      rowLabelDisplaySizeOverrides: Array.isArray(rowLabelDisplaySizeOverrides)
        ? rowLabelDisplaySizeOverrides.map(Boolean)
        : [],
      columnLabelDisplaySizeOverrides: Array.isArray(columnLabelDisplaySizeOverrides)
        ? columnLabelDisplaySizeOverrides.map(Boolean)
        : [],
      uniformRowLabelFontSize: Number.isFinite(uniformRowLabelFontSize) ? uniformRowLabelFontSize : null,
      uniformColumnLabelFontSize: Number.isFinite(uniformColumnLabelFontSize) ? uniformColumnLabelFontSize : null,
      matrixLeft: Number(matrixLeft) || 0,
      matrixTop: Number(matrixTop) || 0,
      labelColumnWidth: Number(labelColumnWidth) || 0,
      labelRowHeight: Number(labelRowHeight) || 0,
      labelPaddingX: Number(labelPaddingX) || 0,
      labelPaddingY: Number(labelPaddingY) || 0,
      dataStartX: Number(dataStartX) || 0,
      dataStartY: Number(dataStartY) || 0,
      heatmapWidth: Number(heatmapWidth) || 0,
      cellWidth: Number(cellWidth) || 0,
      cellHeight: Number(cellHeight) || 0,
      ...serializeHeatmapMatrixAppearance(matrixAppearance),
      ownerTabId: ownerTabId ? String(ownerTabId) : null,
      renderedRowIndices: Array.isArray(renderedRowIndices) ? renderedRowIndices.slice() : [],
      renderedColumnIndices: Array.isArray(renderedColumnIndices) ? renderedColumnIndices.slice() : [],
      sampled: (Array.isArray(renderedRowIndices) ? renderedRowIndices.length : 0) < (Array.isArray(orderedRowLabels) ? orderedRowLabels.length : 0)
        || (Array.isArray(renderedColumnIndices) ? renderedColumnIndices.length : 0) < (Array.isArray(orderedColumnLabels) ? orderedColumnLabels.length : 0)
    };
  }

  function resolveHeatmapProjectionTransformScale(group){
    const transform = group?.querySelector?.('text')?.getAttribute?.('transform') || '';
    const match = /^matrix\(\s*([^)]*)\)/i.exec(transform.trim());
    if(!match){
      return null;
    }
    const values = match[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if(values.length < 6 || values.some(value => !Number.isFinite(value))){
      return null;
    }
    const [scaleX, skewY, skewX, scaleY] = values;
    if(Math.abs(skewX) > 1e-9 || Math.abs(skewY) > 1e-9 || scaleX <= 0 || scaleY <= 0){
      return null;
    }
    return { scaleX, scaleY };
  }

  function buildHeatmapProjectionTextTransform({ x, y, baseTransform = '', scale = null } = {}){
    const coordinateX = Number(x);
    const coordinateY = Number(y);
    if(!Number.isFinite(coordinateX) || !Number.isFinite(coordinateY)){
      return String(baseTransform || '').trim();
    }
    const scaleX = Number(scale?.scaleX);
    const scaleY = Number(scale?.scaleY);
    const hasScale = Number.isFinite(scaleX)
      && Number.isFinite(scaleY)
      && scaleX > 0
      && scaleY > 0
      && (Math.abs(scaleX - 1) > 1e-9 || Math.abs(scaleY - 1) > 1e-9);
    const matrix = hasScale
      ? `matrix(${formatHeatmapExportNumber(scaleX)},0,0,${formatHeatmapExportNumber(scaleY)},${formatHeatmapExportNumber(coordinateX - scaleX * coordinateX)},${formatHeatmapExportNumber(coordinateY - scaleY * coordinateY)})`
      : '';
    const base = String(baseTransform || '').trim();
    return matrix && base ? `${matrix} ${base}` : (matrix || base);
  }

  function indexHeatmapProjectedLabels(group){
    const labels = new Map();
    Array.from(group?.querySelectorAll?.('text[data-heatmap-source-index]') || []).forEach(node => {
      const index = Number(node.getAttribute('data-heatmap-source-index'));
      if(Number.isInteger(index) && index >= 0){
        labels.set(index, node);
      }
    });
    return labels;
  }

  function cloneHeatmapProjectionLabel(doc, node){
    if(!node){
      return doc.createElementNS(NS, 'text');
    }
    return typeof doc.importNode === 'function'
      ? doc.importNode(node, true)
      : node.cloneNode(true);
  }

  function resolveHeatmapLabelProjectionForSvg(sourceSvg){
    const direct = sourceSvg?.__heatmapLabelProjection || null;
    if(direct){
      return direct;
    }
    const ownerTabId = String(
      sourceSvg?.dataset?.fontTabId
      || sourceSvg?.dataset?.workspaceTabId
      || sourceSvg?.closest?.('[data-workspace-tab-id]')?.getAttribute?.('data-workspace-tab-id')
      || ''
    ).trim();
    const session = ownerTabId
      ? getHeatmapSession(ownerTabId, { tabId: ownerTabId, reason: 'heatmap-label-projection-owner' }, { create: false })
      : getActiveHeatmapSessionForState();
    if(ownerTabId && !session){
      return null;
    }
    return getHeatmapRenderRuntime(session, { seedFromActive: !ownerTabId && !session })?.labelProjection || null;
  }

  function prepareHeatmapProjectionLabelForExport(text, role, key, ownerTabId){
    if(!text?.dataset){
      return;
    }
    text.dataset.fontEditable = '1';
    text.dataset.fontScope = 'heatmap';
    text.dataset.fontRole = role;
    text.dataset.fontKey = key;
    text.dataset.fontCollection = role === 'rowLabel' ? 'rowLabels' : 'columnLabels';
    text.dataset.fontCollectionLabel = role === 'rowLabel' ? 'Row labels' : 'Column labels';
    if(ownerTabId){
      text.dataset.fontTabId = String(ownerTabId);
    }
  }

  function resolveHeatmapLabelPlacement(scene, axis, index){
    const appearance = normalizeHeatmapMatrixAppearance(scene.matrixAppearance);
    if(axis === 'row'){
      const left = appearance.rowLabels === 'left';
      return {
        x: left ? scene.dataStartX - scene.labelPaddingX : scene.dataStartX + scene.heatmapWidth + scene.labelPaddingX,
        y: scene.dataStartY + (index + 0.5) * scene.cellHeight,
        anchor: left ? 'end' : 'start', rotation: 0
      };
    }
    const bottom = appearance.columnLabels === 'bottom';
    const horizontal = appearance.columnRotation === 'horizontal';
    return {
      x: scene.dataStartX + (index + 0.5) * scene.cellWidth,
      y: bottom ? scene.dataStartY + scene.rowCount * scene.cellHeight + scene.labelPaddingY
        : scene.matrixTop + scene.labelRowHeight - scene.labelPaddingY,
      anchor: horizontal ? 'middle' : 'start',
      rotation: horizontal ? 0 : (bottom ? 90 : -90),
      baseline: horizontal ? (bottom ? 'text-before-edge' : 'text-after-edge') : 'middle'
    };
  }

  function applyHeatmapLabelPlacement(text, placement){
    const {x,y,anchor,rotation,baseline} = placement;
    text.setAttribute('x', String(x));
    text.setAttribute('y', String(y));
    text.setAttribute('text-anchor', anchor);
    if(baseline) text.setAttribute('dominant-baseline', baseline);
    const baseTransform = rotation ? `rotate(${rotation} ${x} ${y})` : '';
    if(baseTransform) text.setAttribute('transform', baseTransform);
    else text.removeAttribute('transform');
    return baseTransform;
  }

  // Decorations remain vector overlays even when the matrix is rasterized.
  // Export and cache restoration retain this same scene, not a second painter.
  function appendHeatmapMatrixDecorations(parent, cells, scene){
    const appearance = normalizeHeatmapMatrixAppearance(scene.matrixAppearance);
    if(!appearance.matrixBorder && appearance.missingMarker === 'none') return;
    const doc = parent.ownerDocument;
    const group = doc.createElementNS(NS, 'g');
    group.setAttribute('data-layer', 'matrix-decorations');
    group.setAttribute('data-heatmap-vector-overlay', '1');
    group.setAttribute('pointer-events', 'none');
    group.setAttribute('fill', 'none');
    const {dataStartX, dataStartY, cellWidth, cellHeight, heatmapWidth, heatmapHeight} = scene;
    if(appearance.missingMarker === 'cross'){
      const buckets = new Map();
      for(let row=0; row<scene.rowCount; row++){
        for(let column=0; column<scene.columnCount; column++){
          if(scene.maskLower && column<row) continue;
          const cell = cells[row]?.[column];
          if(Number.isFinite(cell?.value)) continue;
          const x = dataStartX + column * cellWidth;
          const y = dataStartY + row * cellHeight;
          const color = textColorForBackground(cell?.fill || '#d0d0d0');
          if(!buckets.has(color)) buckets.set(color, []);
          const f = formatHeatmapExportNumber;
          buckets.get(color).push(`M${f(x)} ${f(y)}L${f(x+cellWidth)} ${f(y+cellHeight)}M${f(x+cellWidth)} ${f(y)}L${f(x)} ${f(y+cellHeight)}`);
        }
      }
      for(const [color,segments] of buckets){
        const path = doc.createElementNS(NS, 'path');
        path.setAttribute('d', segments.join(''));
        path.setAttribute('stroke', color);
        path.setAttribute('stroke-width', '1');
        path.setAttribute('data-heatmap-missing-marker', 'cross');
        group.appendChild(path);
      }
    }
    if(appearance.matrixBorder){
      const border = doc.createElementNS(NS, 'rect');
      border.setAttribute('x', String(dataStartX));
      border.setAttribute('y', String(dataStartY));
      border.setAttribute('width', String(heatmapWidth));
      border.setAttribute('height', String(heatmapHeight));
      border.setAttribute('stroke', '#000');
      border.setAttribute('stroke-width', '1');
      border.setAttribute('data-heatmap-matrix-border', '1');
      group.appendChild(border);
    }
    parent.appendChild(group);
  }

  function populateHeatmapExportLabelGroups(sourceSvg, cloneSvg){
    const projection = resolveHeatmapLabelProjectionForSvg(sourceSvg);
    if(!projection?.sampled || !cloneSvg){
      return false;
    }
    const doc = cloneSvg.ownerDocument || global.document;
    const sourceRowGroup = sourceSvg.querySelector?.('[data-layer="row-labels"]') || null;
    const sourceColumnGroup = sourceSvg.querySelector?.('[data-layer="column-labels"]') || null;
    const rowGroup = cloneSvg.querySelector?.('[data-layer="row-labels"]') || null;
    const columnGroup = cloneSvg.querySelector?.('[data-layer="column-labels"]') || null;
    if(!doc || !sourceRowGroup || !sourceColumnGroup || !rowGroup || !columnGroup){
      return false;
    }
    const rowScale = resolveHeatmapProjectionTransformScale(sourceRowGroup);
    const columnScale = resolveHeatmapProjectionTransformScale(sourceColumnGroup);
    const sourceRowsByIndex = indexHeatmapProjectedLabels(sourceRowGroup);
    const sourceColumnsByIndex = indexHeatmapProjectedLabels(sourceColumnGroup);
    while(rowGroup.firstChild){
      rowGroup.removeChild(rowGroup.firstChild);
    }
    while(columnGroup.firstChild){
      columnGroup.removeChild(columnGroup.firstChild);
    }
    rowGroup.setAttribute('text-anchor', 'start');
    const rowFragment = doc.createDocumentFragment();
    const rowLabelsHidden = projection.matrixAppearance?.rowLabels === 'hidden';
    if(!rowLabelsHidden) projection.rowLabels.forEach((label, index) => {
      const sourceText = sourceRowsByIndex.get(index) || null;
      const text = cloneHeatmapProjectionLabel(doc, sourceText);
      const {x,y,anchor} = resolveHeatmapLabelPlacement(projection, 'row', index);
      text.setAttribute('x', formatHeatmapExportNumber(x));
      text.setAttribute('y', formatHeatmapExportNumber(y));
      text.setAttribute('text-anchor', anchor);
      text.setAttribute('data-heatmap-source-index', String(index));
      prepareHeatmapProjectionLabelForExport(
        text,
        'rowLabel',
        projection.rowLabelKeys?.[index] || `row-label-${index}`,
        projection.ownerTabId
      );
      if(projection.rowLabelDisplaySizeOverrides?.[index] && text.dataset){
        text.dataset.heatmapFontSizeDisplayOverride = 'true';
        text.dataset.fontSizeDisplayScale = '1';
      }
      if(!Number.isFinite(projection.uniformRowLabelFontSize)){
        const fontSize = Number(projection.rowLabelFontSizes[index]);
        if(Number.isFinite(fontSize)){
          text.setAttribute('font-size', formatHeatmapExportNumber(fontSize));
        }
      }
      if(!sourceText){
        const transform = buildHeatmapProjectionTextTransform({ x, y, scale: rowScale });
        if(transform){
          text.setAttribute('transform', transform);
        }
      }
      text.textContent = label == null ? '' : String(label);
      fontControls?.applySavedStyle?.(text);
      rowFragment.appendChild(text);
    });
    rowGroup.appendChild(rowFragment);
    const columnFragment = doc.createDocumentFragment();
    projection.columnLabels.forEach((label, index) => {
      const sourceText = sourceColumnsByIndex.get(index) || null;
      const text = cloneHeatmapProjectionLabel(doc, sourceText);
      const {x,y,anchor,rotation,baseline} = resolveHeatmapLabelPlacement({...projection,rowCount:projection.rowLabels.length}, 'column', index);
      text.setAttribute('x', formatHeatmapExportNumber(x));
      text.setAttribute('y', formatHeatmapExportNumber(y));
      text.setAttribute('text-anchor', anchor);
      text.setAttribute('dominant-baseline', baseline);
      text.setAttribute('data-heatmap-source-index', String(index));
      prepareHeatmapProjectionLabelForExport(
        text,
        'columnLabel',
        projection.columnLabelKeys?.[index] || `column-label-${index}`,
        projection.ownerTabId
      );
      if(projection.columnLabelDisplaySizeOverrides?.[index] && text.dataset){
        text.dataset.heatmapFontSizeDisplayOverride = 'true';
        text.dataset.fontSizeDisplayScale = '1';
      }
      if(!Number.isFinite(projection.uniformColumnLabelFontSize)){
        const fontSize = Number(projection.columnLabelFontSizes[index]);
        if(Number.isFinite(fontSize)){
          text.setAttribute('font-size', formatHeatmapExportNumber(fontSize));
        }
      }
      if(!sourceText){
        const baseTransform = rotation ? `rotate(${rotation} ${formatHeatmapExportNumber(x)} ${formatHeatmapExportNumber(y)})` : '';
        const transform = buildHeatmapProjectionTextTransform({
          x,
          y,
          baseTransform,
          scale: columnScale
        });
        if(transform){
          text.setAttribute('transform', transform);
        }
      }
      text.textContent = label == null ? '' : String(label);
      fontControls?.applySavedStyle?.(text);
      columnFragment.appendChild(text);
    });
    columnGroup.appendChild(columnFragment);
    cloneSvg.setAttribute('data-heatmap-export-label-projection', 'full');
    cloneSvg.setAttribute('data-heatmap-export-row-label-count', String(rowLabelsHidden ? 0 : projection.rowLabels.length));
    cloneSvg.setAttribute('data-heatmap-export-column-label-count', String(projection.columnLabels.length));
    return true;
  }


  function markHeatmapRenderStarted(svg){
    if(!svg){
      return;
    }
    svg.removeAttribute?.(HEATMAP_RENDER_COMPLETE_ATTRIBUTE);
    svg.setAttribute?.(HEATMAP_RENDER_STATE_ATTRIBUTE, 'rendering');
  }

  function markHeatmapRenderCompleted(svg, meta = {}){
    if(!svg){
      return;
    }
    svg.setAttribute?.(HEATMAP_RENDER_COMPLETE_ATTRIBUTE, 'true');
    svg.setAttribute?.(HEATMAP_RENDER_STATE_ATTRIBUTE, 'complete');
    if(Number.isFinite(Number(meta.rows))){
      svg.setAttribute?.('data-heatmap-render-row-count', String(Math.max(0, Number(meta.rows))));
    }
    if(Number.isFinite(Number(meta.columns))){
      svg.setAttribute?.('data-heatmap-render-column-count', String(Math.max(0, Number(meta.columns))));
    }
  }

  function markHeatmapRenderIncomplete(svg){
    if(!svg){
      return;
    }
    svg.removeAttribute?.(HEATMAP_RENDER_COMPLETE_ATTRIBUTE);
    svg.setAttribute?.(HEATMAP_RENDER_STATE_ATTRIBUTE, 'incomplete');
  }

  function createHeatmapRenderTransaction(svg){
    let settled = false;
    let handedOff = false;
    markHeatmapRenderStarted(svg);
    return {
      complete(meta = {}){
        markHeatmapRenderCompleted(svg, meta);
        settled = true;
      },
      release(){
        settled = true;
      },
      handOff(renderNext){
        if(typeof renderNext !== 'function'){
          throw new TypeError('Heatmap render hand-off requires a render function.');
        }
        const result = renderNext();
        handedOff = true;
        return result;
      },
      finalize(activeSvg){
        if(!settled && !handedOff && activeSvg === svg){
          markHeatmapRenderIncomplete(svg);
        }
      },
      get status(){
        return settled ? 'settled' : (handedOff ? 'handed-off' : 'active');
      }
    };
  }

  function buildHeatmapScaleGradientId(tabId, svg = null){
    const ownerKey = String(
      tabId
      || svg?.closest?.('[data-workspace-tab-id]')?.getAttribute?.('data-workspace-tab-id')
      || svg?.dataset?.workspaceTabId
      || svg?.id
      || 'active'
    )
      .trim()
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'active';
    return `heatmap-scale-${ownerKey}`;
  }

  function resolveUniformDenseHeatmapScaleStops(stops){
    if(!Array.isArray(stops) || stops.length !== 256) return null;
    const lastIndex=stops.length-1;
    for(let index=0;index<stops.length;index++){
      const stop=stops[index];
      if(typeof stop?.color !== 'string' || !Number.isFinite(Number(stop.offset))
        || Math.abs(Number(stop.offset)-(index*100/lastIndex))>1e-8) return null;
    }
    return stops;
  }

  function buildHeatmapDendrogramClipId(tabId, svg, orientation){
    const ownerKey = buildHeatmapScaleGradientId(tabId, svg).replace(/^heatmap-scale-/, '');
    const axis = orientation === 'horizontal' ? 'columns' : 'rows';
    return `heatmap-dendrogram-clip-${ownerKey}-${axis}`;
  }

  function drawHeatmap({
    orderedRowLabels,
    orderedColumnLabels,
    rowLabelKeys,
    columnLabelKeys,
    orderedCells,
    rowOrder,
    columnOrder,
    rowClustering,
    columnClustering,
    showRowDendrogram,
    showColumnDendrogram,
    maskLower,
    cellSize,
    matrixExtentPt,
    matrixAppearance,
    fontSize,
    showValues,
    decimals,
    colorScale,
    legendHeightMode,
    correlationMethod = null,
    view = null,
    layoutAdjust,
    modelType = null,
    drawSession = null
  }){
    state.isRendering = true;
    const renderTargetSvg = state.svg || null;
    const renderTransaction = createHeatmapRenderTransaction(renderTargetSvg);
    const renderStartedAt = nowMs();
    let previousRenderStageAt = renderStartedAt;
    const renderStages = {};
    const markRenderStage = name => {
      const current = nowMs();
      renderStages[name] = Number((current - previousRenderStageAt).toFixed(1));
      previousRenderStageAt = current;
    };
    try{
    const ownerSession = ensureHeatmapSessionOwnershipShape(drawSession || getActiveHeatmapSessionForState());
    const ownerTabId = ownerSession?.tabId || getHeatmapProjectionTabId() || null;
    const priorRenderRuntime = getHeatmapRenderRuntime(ownerSession, { seedFromActive: false });
    const priorTitleLayout = cloneSimple(
      layoutAdjust?.titleLayoutBaseline
        ? layoutAdjust.titleLayoutBaseline.titleLayout
        : (priorRenderRuntime?.pendingTitleLayout || priorRenderRuntime?.titleLayout || null)
    );
    const priorLabelProjection = cloneSimple(
      layoutAdjust?.titleLayoutBaseline
        ? layoutAdjust.titleLayoutBaseline.labelProjection
        : (priorRenderRuntime?.labelProjection || state.svg?.__heatmapLabelProjection || null)
    );
    const rowCount = orderedRowLabels.length;
    const columnCount = orderedColumnLabels.length;
    const fixedMatrixExtent = normalizeHeatmapMatrixExtent(matrixExtentPt) !== null;
    matrixAppearance = normalizeHeatmapMatrixAppearance(matrixAppearance, matrixExtentPt);
    if(modelType === 'correlation') matrixAppearance.preservedRatio = null;
    if(fixedMatrixExtent){
      cellSize = resolveHeatmapMatrixCellSize({ rowCount, columnCount, cellSize, matrixExtentPt });
    }
    const showCellText = Array.isArray(orderedCells)
      && orderedCells.some(row => Array.isArray(row) && row.some(cell => String(cell?.displayText || '').trim()));
    const useCanvasCellRender = shouldUseHeatmapCellCanvas({
      modelType,
      rowCount,
      columnCount,
      showCellText
    });
    if(rowCount === 0 || columnCount === 0){
      renderEmpty(Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : null, ownerSession);
      renderTransaction.release();
      return;
    }
    const doc = global.document;
    if(fixedMatrixExtent){
      state.svg.setAttribute('data-graph-content-physical-unit', 'css-px');
    }else{
      state.svg.removeAttribute('data-graph-content-physical-unit');
    }
    // A summary is an outward presentation projection, not graph geometry.
    // Restore the prior canonical viewport before this reused SVG root is drawn
    // again; the mounted table remains in place until its replacement commits.
    Shared.statsFigureSummary?.beginGraphRedraw?.(state.svg);
    delete state.svg.__heatmapLabelProjection;
    updateHeatmapRenderRuntime(ownerSession, runtime => {
      runtime.labelProjection = null;
    }, { seedFromActive: true });
    while(state.svg.firstChild){
      state.svg.removeChild(state.svg.firstChild);
    }
    const drawableFrame = resolveHeatmapDrawableFrame(state.svg);
    const svgRect = state.svg?.getBoundingClientRect?.();
    const fontInfo = chartStyle.prepareScaledFontSize({
      rawSize: refs.fontSize?.value ?? fontSize,
      basePt: fontSize,
      width: drawableFrame.width,
      height: drawableFrame.height,
      zoomScale: 1,
      svgBox: state.svgBox,
      input: refs.fontSize,
      ...(fixedMatrixExtent ? {proportionalFontResize:false} : {}),
      scopeId: 'heatmap'
    });
    const scaledFontSize = Number.isFinite(fontInfo?.scaledPx)
      ? fontInfo.scaledPx
      : (Number.isFinite(fontInfo?.px) ? fontInfo.px : fontSize);
    const svgBox = state.svgBox || state.svg?.closest('.svgbox') || null;
    const resizerAspectLocked = isSvgBoxAspectLocked(svgBox);
    const rendererAspectLocked = shouldHeatmapRendererPreserveAspect(modelType, svgBox, matrixExtentPt);
    if(state.svg.dataset){
      state.svg.dataset.heatmapModelType = modelType || '';
      state.svg.dataset.heatmapView = view || '';
    }
    // Data-values heatmaps have no axes. Lock ratio constrains only their outer
    // resize frame; changing SVG projection would mutate the rendered geometry.
    const ignoreAxisViewportLock = modelType === 'values';
    const viewportOptions = { ignoreAxisViewportLock };
    const baseLabelFontSize = Math.max(6, Math.round(scaledFontSize));
    // Historical archives can retain display-slot styles. Preserve that
    // visible behavior until a structural transaction can prove and migrate
    // the slot to its physical role. New occurrences author physical keys.
    if(rowLabelKeys||columnLabelKeys){
      const styles=exportFontStyles('heatmap',{tabId:ownerTabId})||{};
      const preserveLegacy=(keys,axis)=>keys?.map((key,index)=>
        !Object.hasOwn(styles,key)&&Object.hasOwn(styles,`${axis}-label-${index}`)
          ? `${axis}-label-${index}`:key);
      rowLabelKeys=preserveLegacy(rowLabelKeys,'row');
      columnLabelKeys=preserveLegacy(columnLabelKeys,'column');
    }
    if(state.svg.dataset){
      state.svg.dataset.heatmapRowLabelCount = String(rowCount);
      state.svg.dataset.heatmapRenderedRowLabelCount = String(rowCount);
    }
    const labelMetrics = resolveHeatmapLabelMetrics({
      rowLabels: orderedRowLabels,
      columnLabels: orderedColumnLabels,
      rowLabelKeys,
      columnLabelKeys,
      baseLabelFontSize,
      scaledFontSize,
      ownerTabId,
      horizontalColumns: matrixAppearance.columnRotation === 'horizontal'
    });
    const {
      graphFontSize,
      rowFontSizes: rowLabelFontSizes,
      columnFontSizes: columnLabelFontSizes,
      rowLabelDisplaySizeOverrides,
      columnLabelDisplaySizeOverrides,
      titleFontSize,
      scaleFontSize,
      maxRowFontSize: maxRowLabelFontSize,
      maxColumnFontSize: maxColumnLabelFontSize,
      rowLabelDisplaySizeOverride,
      columnLabelDisplaySizeOverride,
      maxRowLabelWidth,
      maxColumnLabelWidth
    } = labelMetrics;
    const graphTitleText = ownerSession?.state?.titleText != null
      ? String(ownerSession.state.titleText)
      : (state.titleText != null ? String(state.titleText) : 'Heatmap');
    const graphTitleLayout = chartStyle.resolveTitleBlockLayout?.({
      text: graphTitleText,
      role: 'graphTitle',
      styles: labelMetrics.fontStyles,
      fallbackPx: titleFontSize
    }) || {
      text: graphTitleText,
      fontSize: titleFontSize,
      lineHeight: titleFontSize
    };
    const rowAxisTitleText = ownerSession?.state?.rowAxisTitleText == null
      ? '' : String(ownerSession.state.rowAxisTitleText);
    const rowAxisTitleLayout = rowAxisTitleText
      ? (chartStyle.resolveTitleBlockLayout?.({
          text: rowAxisTitleText,
          role: 'yTitle',
          styles: labelMetrics.fontStyles,
          fallbackPx: titleFontSize
        }) || {text: rowAxisTitleText, fontSize: titleFontSize, lineHeight: titleFontSize})
      : null;
    const graphTitleLineCount = String(graphTitleText).replace(/\r\n?/g, '\n').split('\n').length;
    const graphTitleLineHeight = Math.max(1, Number(graphTitleLayout.lineHeight) || Number(graphTitleLayout.fontSize) || titleFontSize);
    const resolvedTitleFontSize = Math.max(1, Number(graphTitleLayout.fontSize) || titleFontSize);
    const showRowDendrogramLayout = !!(showRowDendrogram && rowClustering?.tree);
    const showColumnDendrogramLayout = !!(showColumnDendrogram && columnClustering?.tree);
    const layoutKey = buildHeatmapTitleLayoutKey({
      modelType,
      view,
      rowCount,
      columnCount,
      cellSize,
      matrixAppearance,
      matrixExtentPt,
      drawableFrame: fixedMatrixExtent ? null : drawableFrame,
      titleFontSize: resolvedTitleFontSize,
      scaleFontSize,
      maxRowLabelFontSize,
      maxColumnLabelFontSize,
      maxRowLabelWidth,
      maxColumnLabelWidth,
      rowLabelDisplaySizeOverrides,
      columnLabelDisplaySizeOverrides,
      showRowDendrogram: showRowDendrogramLayout,
      showColumnDendrogram: showColumnDendrogramLayout,
      rendererAspectLocked,
      resizerAspectLocked
    });
    const titleLayoutCheck = {
      modelType: modelType || '',
      view: view || '',
      layoutKey,
      rowLabels: orderedRowLabels,
      columnLabels: orderedColumnLabels,
      rowLabelFontSizes,
      columnLabelFontSizes,
      rowLabelDisplaySizeOverrides,
      columnLabelDisplaySizeOverrides
    };
    const canReuseTitleLayout = heatmapTitleLayoutMatchesProjection(
      priorTitleLayout,
      priorLabelProjection,
      titleLayoutCheck
    ) && priorTitleLayout.sceneWidth > 0 && priorTitleLayout.sceneHeight > 0;
    const priorTitleExtent = canReuseTitleLayout
      ? Math.max(0, Number(priorTitleLayout.additionalExtent ?? ((Number(priorTitleLayout.lineCount) - 1) * Number(priorTitleLayout.lineHeight))) || 0)
      : 0;
    const heavySceneLayout = useCanvasCellRender && !fixedMatrixExtent
      ? resolveHeavyHeatmapSceneLayout({
          frameWidth: drawableFrame.width,
          frameHeight: drawableFrame.height,
          rowCount,
          columnCount,
          matrixAppearance,
          maxRowLabelWidth,
          maxColumnLabelWidth,
          maxRowLabelFontSize,
          maxColumnLabelFontSize,
          rowLabelDisplaySizeOverride,
          columnLabelDisplaySizeOverride,
          titleFontSize: resolvedTitleFontSize,
          titleAdditionalExtent: 0,
          scaleFontSize,
          showRowDendrogram: showRowDendrogramLayout,
          showColumnDendrogram: showColumnDendrogramLayout,
          independentLabels: modelType === 'values',
          rendererAspectLocked,
          drawableFrame
        })
      : null;
    const usesNormalizedHeavyScene = !!heavySceneLayout;
    const extraLabelRowHeight = usesNormalizedHeavyScene
      ? 0
      : Math.max(0, Number(layoutAdjust?.extraLabelRowHeight) || 0);
    let baseSceneLayout = heavySceneLayout || resolveLogicalHeatmapSceneLayout({
      rowCount,
      columnCount,
      cellSize,
      matrixExtentPt,
      matrixAppearance,
      scaledFontSize,
      titleFontSize: resolvedTitleFontSize,
      titleAdditionalExtent: 0,
      scaleFontSize,
      maxRowLabelFontSize,
      maxColumnLabelFontSize,
      rowLabelDisplaySizeOverride,
      columnLabelDisplaySizeOverride,
      maxRowLabelWidth,
      maxColumnLabelWidth,
      showRowDendrogram: showRowDendrogramLayout,
      showColumnDendrogram: showColumnDendrogramLayout,
      independentLabels: modelType === 'values',
      rendererAspectLocked,
      drawableFrame,
      extraLabelRowHeight
    });
    const titleLayoutBaseWidth = canReuseTitleLayout
      ? Math.max(1, Number(priorTitleLayout.sceneWidth) || baseSceneLayout.totalWidth)
      : baseSceneLayout.totalWidth;
    const titleLayoutBaseHeight = canReuseTitleLayout
      ? Math.max(1, (Number(priorTitleLayout.sceneHeight) || baseSceneLayout.totalHeight) - priorTitleExtent)
      : baseSceneLayout.totalHeight;
    const titleScaleView = fixedMatrixExtent ? {scaleX:1,scaleY:1,scale:1} : chartStyle.computeViewBoxScale?.({
      svg: state.svg,
      svgBox,
      viewBoxWidth: titleLayoutBaseWidth,
      viewBoxHeight: titleLayoutBaseHeight,
      displayWidth: drawableFrame.width,
      displayHeight: drawableFrame.height,
      debugLabel: 'heatmap-title-layout-scale'
    }) || null;
    const rawTitleScaleX = Number(titleScaleView?.scaleX);
    const rawTitleScaleY = Number(titleScaleView?.scaleY);
    const lockedTitleScale = Math.min(
      Number.isFinite(rawTitleScaleX) && rawTitleScaleX > 0 ? rawTitleScaleX : 1,
      Number.isFinite(rawTitleScaleY) && rawTitleScaleY > 0 ? rawTitleScaleY : 1
    );
    const titleScaleX = rendererAspectLocked
      ? lockedTitleScale
      : (Number.isFinite(rawTitleScaleX) && rawTitleScaleX > 0 ? rawTitleScaleX : 1);
    const titleScaleY = rendererAspectLocked
      ? lockedTitleScale
      : (Number.isFinite(rawTitleScaleY) && rawTitleScaleY > 0 ? rawTitleScaleY : 1);
    const automaticRatio = modelType === 'values' && !fixedMatrixExtent
      ? heatmapMatrixRatio(matrixAppearance, rowCount, columnCount)
      : null;
    if(automaticRatio > 0){
      baseSceneLayout = fitHeatmapMatrix(baseSceneLayout, automaticRatio, titleScaleX, titleScaleY, rowCount, columnCount);
    }
    const titleTextMetrics = {
      ...(state.textAspectMetrics || {}),
      normalizedHeavyScene: usesNormalizedHeavyScene,
      rowCount,
      columnCount,
      cellSize,
      cellWidth: baseSceneLayout.cellWidth,
      cellHeight: baseSceneLayout.cellHeight,
      maxRowLabelFontSize,
      maxColumnLabelFontSize,
      maxRowLabelWidth,
      rowLabelDisplayScale: Number(baseSceneLayout.rowLabelDisplayScale) || 1,
      rowLabelDisplaySizeOverride: !!rowLabelDisplaySizeOverride,
      columnLabelDisplaySizeOverride: !!columnLabelDisplaySizeOverride,
      correlationLabelDisplayScale: modelType === 'correlation'
        && !rowLabelDisplaySizeOverride
        && !columnLabelDisplaySizeOverride
        ? (Number(baseSceneLayout.rowLabelDisplayScale) || 1)
        : null
    };
    const readableTitleScale = resolveHeatmapReadableTextScale({
      metrics: titleTextMetrics,
      scaleX: titleScaleX,
      scaleY: titleScaleY,
      fallbackScale: Number(titleScaleView?.scale) || Math.sqrt(titleScaleX * titleScaleY) || 1
    }).textScale;
    const graphTitleTextScale = resolveHeatmapRoleTextScales({
      metrics: titleTextMetrics,
      scaleX: titleScaleX,
      scaleY: titleScaleY,
      fallbackScale: readableTitleScale,
      independentLabels: modelType === 'values'
    }).graphTitle;
    const sceneTitleLineHeight = graphTitleLineHeight * graphTitleTextScale / Math.max(1e-6, titleScaleY);
    const requestedTitleClearanceExtent = Number(layoutAdjust?.titleClearanceExtraExtent);
    // Reuse the prior correction as a starting estimate for the same owner and
    // title shape. The committed screen measurement below can raise or lower it.
    const canReuseTitleClearanceExtent = canReuseTitleLayout
      && Number(priorTitleLayout.lineCount) === graphTitleLineCount;
    const titleClearanceExtraExtent = Number.isFinite(requestedTitleClearanceExtent)
      ? Math.max(0, requestedTitleClearanceExtent)
      : (canReuseTitleClearanceExtent
        ? Math.max(0, Number(priorTitleLayout.clearanceExtraExtent) || 0)
        : 0);
    const sceneTitleAdditionalExtent = Math.max(0, graphTitleLineCount - 1) * sceneTitleLineHeight
      + titleClearanceExtraExtent;
    let sceneLayout = {
      ...baseSceneLayout,
      matrixTop: baseSceneLayout.matrixTop + sceneTitleAdditionalExtent,
      dataStartY: baseSceneLayout.dataStartY + sceneTitleAdditionalExtent,
      totalHeight: baseSceneLayout.totalHeight + sceneTitleAdditionalExtent
    };
    if(canReuseTitleLayout){
      const priorBaseHeight = Math.max(1, priorTitleLayout.sceneHeight - priorTitleExtent);
      sceneLayout = {
        ...sceneLayout,
        totalWidth: priorTitleLayout.sceneWidth,
        totalHeight: priorBaseHeight + sceneTitleAdditionalExtent,
        matrixLeft: Number(priorLabelProjection.matrixLeft) || sceneLayout.matrixLeft,
        matrixTop: (Number(priorLabelProjection.matrixTop) || 0) - priorTitleExtent + sceneTitleAdditionalExtent,
        dataStartX: Number(priorLabelProjection.dataStartX) || sceneLayout.dataStartX,
        dataStartY: (Number(priorLabelProjection.dataStartY) || 0) - priorTitleExtent + sceneTitleAdditionalExtent,
        heatmapWidth: Number(priorLabelProjection.heatmapWidth) || sceneLayout.heatmapWidth,
        heatmapHeight: (Number(priorLabelProjection.cellHeight) || sceneLayout.cellHeight) * rowCount,
        cellWidth: Number(priorLabelProjection.cellWidth) || sceneLayout.cellWidth,
        cellHeight: Number(priorLabelProjection.cellHeight) || sceneLayout.cellHeight,
        labelColumnWidth: Number(priorLabelProjection.labelColumnWidth) || sceneLayout.labelColumnWidth,
        labelRowHeight: Number(priorLabelProjection.labelRowHeight) || sceneLayout.labelRowHeight
      };
    }
    const {
      heatmapWidth,
      heatmapHeight,
      cellWidth,
      cellHeight,
      outerPadding,
      titleGap,
      matrixLeft,
      matrixTop,
      dataStartX,
      dataStartY,
      rowDendroWidth,
      columnDendroHeight,
      scaleWidth,
      scalePadding,
      scaleTickLength,
      scaleTickLabelGap,
      labelColumnWidth,
      rightMatrixBand,
      rowLabelDisplayScale,
      labelMatrixGapDisplayPx,
      scaleGapDisplayPx,
      labelRowHeight,
      labelPaddingX,
      labelPaddingY,
      labelDescenderPadY,
      totalWidth,
      totalHeight,
      aspectAdjust
    } = sceneLayout;
    // The title's anchor belongs to the original title band. Keep that anchor
    // fixed when an extra line expands the band and moves the matrix downward.
    const titleAnchorMatrixTop = Math.max(0, canReuseTitleLayout
      ? (Number(priorLabelProjection.matrixTop) - priorTitleExtent)
      : matrixTop - sceneTitleAdditionalExtent);
    const baseSceneHeight = Math.max(1, totalHeight - sceneTitleAdditionalExtent);
    // Heavy canvas heatmaps use a display-normalized scene. The raster matrix and
    // every SVG overlay share these explicit bounds, so generic bbox expansion
    // cannot move the legend or dendrogram away from the matrix.
    state.svg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
    // Keep glyphs precise under the independent X/Y transforms used by Data values.
    state.svg.setAttribute('text-rendering', 'geometricPrecision');
    if(state.svg.dataset){
      state.svg.dataset.heatmapSceneMode = usesNormalizedHeavyScene ? 'normalized-canvas' : 'logical-svg';
      state.svg.dataset.heatmapSceneWidth = String(totalWidth);
      state.svg.dataset.heatmapSceneHeight = String(totalHeight);
      state.svg.dataset.heatmapMatrixWidth = String(heatmapWidth);
      state.svg.dataset.heatmapMatrixHeight = String(heatmapHeight);
      state.svg.dataset.heatmapRowLabelDisplayScale = String(rowLabelDisplayScale);
      state.svg.dataset.heatmapLabelMatrixGapPx = String(labelMatrixGapDisplayPx);
      state.svg.dataset.heatmapLegendGapPx = String(scaleGapDisplayPx);
    }
    state.svg.setAttribute(HEATMAP_ROW_LAYOUT_ATTRIBUTE, fixedMatrixExtent
      ? HEATMAP_PHYSICAL_LAYOUT_VERSION : HEATMAP_ROW_LAYOUT_VERSION);

    const preserveAspect = rendererAspectLocked ? 'xMinYMid meet' : 'none';
    state.svg.setAttribute('preserveAspectRatio', preserveAspect);
    applySvgBoxAspect(svgBox, { locked: rendererAspectLocked, width: totalWidth, height: baseSceneHeight });
    debugLog('Debug: heatmap graph viewBox set', {
      resizerAspectLocked,
      rendererAspectLocked,
      preserveAspect,
      totalWidth,
      totalHeight,
      preserveAspectRatio: state.svg.getAttribute('preserveAspectRatio')
    });
    const title = doc.createElementNS(NS, 'text');
    const defaultTitleX = dataStartX + heatmapWidth / 2;
    const priorAutoTitleY = canReuseTitleLayout ? Number(priorTitleLayout.autoTitleY) : NaN;
    const defaultTitleY = Number.isFinite(priorAutoTitleY)
      ? priorAutoTitleY
      : titleAnchorMatrixTop - titleGap;
    const titlePos = state.labelPositions?.title;

    // Convert relative positions to absolute if needed
    let absoluteTitleX = defaultTitleX;
    let absoluteTitleY = defaultTitleY;
    if (titlePos) {
      if (titlePos.relX !== undefined && titlePos.relY !== undefined) {
        // Use relative positioning
        absoluteTitleX = titlePos.relX * totalWidth;
        absoluteTitleY = titlePos.relY * titleAnchorMatrixTop;
      } else if (titlePos.x !== undefined && titlePos.y !== undefined) {
        // Use saved absolute positioning when no relative anchor is present
        absoluteTitleX = titlePos.x;
        absoluteTitleY = titlePos.y;
      }
    }

    title.setAttribute('x', String(absoluteTitleX));
    title.setAttribute('y', String(absoluteTitleY));
    title.setAttribute('text-anchor', 'middle');
    title.setAttribute('font-size', String(resolvedTitleFontSize));
    title.textContent = graphTitleText;
    markFontEditable(title, 'graphTitle', 'graphTitle', ownerTabId);
    bindHeatmapTitleInlineInteraction(title, ownerSession);
    // Enable drag for title
    if(typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(title, state.svg, {
        positionMetrics: {
          xOrigin: 0,
          xScale: totalWidth,
          yOrigin: 0,
          yScale: matrixTop
        },
        onDragEnd: pos => {
          // Store both absolute and relative positions
          const relX = pos.x / totalWidth;
          const relY = pos.y / matrixTop;
          patchHeatmapLabelPosition(ownerSession, 'title', {
            x: pos.x,
            y: pos.y,
            relX: relX,
            relY: relY
          }, { reason: 'heatmap-title-position' });
          debugLog('Debug: heatmap title position saved', { absolute: pos, relative: { relX, relY } });
        }
      });
    }
    state.svg.appendChild(title);
    // Fixed-distance titles keep the original title-band anchor and convert
    // CSS-pixel distance through the scene scale, so correlation clearance
    // reflows cannot move the title with the matrix or grow without a bound.
    Shared.cartesianAxisPresentation?.positionTitle?.(
      title,
      'title',
      titlePos,
      { x: dataStartX, y: titleAnchorMatrixTop, width: heatmapWidth, height: heatmapHeight },
      0,
      { cssPxPerUnit: titleScaleY }
    );

    const defs = doc.createElementNS(NS, 'defs');


    state.svg.appendChild(defs);
    const gradientId = buildHeatmapScaleGradientId(ownerTabId, state.svg);
    const scaleStops=colorScale?.stops || [];
    const denseScaleStops=resolveUniformDenseHeatmapScaleStops(scaleStops);
    const useDiscreteColorBar=!!denseScaleStops;
    if(!useDiscreteColorBar){
      const gradient = doc.createElementNS(NS, 'linearGradient');
      gradient.setAttribute('id', gradientId);
      gradient.setAttribute('x1', '0%');
      gradient.setAttribute('x2', '0%');
      gradient.setAttribute('y1', '100%');
      gradient.setAttribute('y2', '0%');
      scaleStops.forEach(stopInfo => {
        const stop = doc.createElementNS(NS, 'stop');
        stop.setAttribute('offset', `${stopInfo.offset}%`);
        stop.setAttribute('stop-color', stopInfo.color);
        stop.setAttribute('data-quantitative-ramp', '1');
        gradient.appendChild(stop);
      });
      defs.appendChild(gradient);
    }
    const g = doc.createElementNS(NS, 'g');
    state.svg.appendChild(g);
    debugLog('Debug: heatmap label layout', {
      labelRowHeight,
      labelColumnWidth,
      baseLabelFontSize,
      maxRowLabelFontSize,
      maxColumnLabelFontSize,
      rowLabelDisplaySizeOverride,
      columnLabelDisplaySizeOverride,
      labelPaddingX,
      labelPaddingY,
      labelDescenderPadY,
      extraLabelRowHeight,
      aspectAdjust,
      dataStartX,
      dataStartY,
      rowCount,
      columnCount
    });
    const uniformRowLabelFontSize = resolveUniformHeatmapFontSize(rowLabelFontSizes, baseLabelFontSize);
    const uniformColumnLabelFontSize = resolveUniformHeatmapFontSize(columnLabelFontSizes, baseLabelFontSize);
    const rowLabelGroup = doc.createElementNS(NS, 'g');
    rowLabelGroup.setAttribute('data-layer', 'row-labels');
    rowLabelGroup.setAttribute('text-anchor', 'start');
    rowLabelGroup.setAttribute('dominant-baseline', 'middle');
    if(Number.isFinite(uniformRowLabelFontSize)){
      rowLabelGroup.setAttribute('font-size', String(uniformRowLabelFontSize));
    }
    markDenseHeatmapLabelGroup(rowLabelGroup, 'rowLabel', ownerTabId);
    g.appendChild(rowLabelGroup);
    const columnLabelGroup = doc.createElementNS(NS, 'g');
    columnLabelGroup.setAttribute('data-layer', 'column-labels');
    columnLabelGroup.setAttribute('text-anchor', 'start');
    columnLabelGroup.setAttribute('dominant-baseline', 'middle');
    if(Number.isFinite(uniformColumnLabelFontSize)){
      columnLabelGroup.setAttribute('font-size', String(uniformColumnLabelFontSize));
    }
    markDenseHeatmapLabelGroup(columnLabelGroup, 'columnLabel', ownerTabId);
    g.appendChild(columnLabelGroup);
    const renderedRowIndices = matrixAppearance.rowLabels === 'hidden'
      ? []
      : resolveHeatmapLiveLabelIndices({
          count: rowCount,
          screenSpan: drawableFrame.height,
          minGapPx: HEATMAP_LIVE_ROW_LABEL_MIN_GAP_PX,
          hardLimit: HEATMAP_LIVE_MAX_ROW_LABELS,
          dense: useCanvasCellRender
        });
    const renderedColumnIndices = resolveHeatmapLiveLabelIndices({
      count: columnCount,
      screenSpan: drawableFrame.width,
      minGapPx: HEATMAP_LIVE_COLUMN_LABEL_MIN_GAP_PX,
      hardLimit: HEATMAP_LIVE_MAX_COLUMN_LABELS,
      dense: useCanvasCellRender
    });
    if(state.svg.dataset){
      state.svg.dataset.heatmapRenderedRowLabelCount = String(renderedRowIndices.length);
      state.svg.dataset.heatmapRenderedColumnLabelCount = String(renderedColumnIndices.length);
      state.svg.dataset.heatmapLabelProjection = useCanvasCellRender ? 'pixel-sampled' : 'full';
    }
    const rowLabelFragment = doc.createDocumentFragment();
    const labelScene = {...sceneLayout, matrixAppearance, rowCount};
    renderedRowIndices.forEach(index => {
      const label = orderedRowLabels[index];
      const text = doc.createElementNS(NS, 'text');
      const labelFontSize = rowLabelFontSizes[index] || baseLabelFontSize;
      applyHeatmapLabelPlacement(text, resolveHeatmapLabelPlacement(labelScene, 'row', index));
      text.setAttribute('data-heatmap-source-index', String(index));
      if(!Number.isFinite(uniformRowLabelFontSize)){
        text.setAttribute('font-size', String(labelFontSize));
      }
      text.textContent = label;
      if(rowLabelDisplaySizeOverrides[index] && text.dataset){
        text.dataset.heatmapFontSizeDisplayOverride = 'true';
        text.dataset.fontSizeDisplayScale = '1';
      }
      markDenseHeatmapLabel(text, 'rowLabel', rowLabelKeys?.[index] || `row-label-${index}`, ownerTabId);
      rowLabelFragment.appendChild(text);
    });
    rowLabelGroup.appendChild(rowLabelFragment);
    const columnLabelFragment = doc.createDocumentFragment();
    renderedColumnIndices.forEach(index => {
      const label = orderedColumnLabels[index];
      const text = doc.createElementNS(NS, 'text');
      const labelFontSize = columnLabelFontSizes[index] || baseLabelFontSize;
      applyHeatmapLabelPlacement(text, resolveHeatmapLabelPlacement(labelScene, 'column', index));
      text.setAttribute('data-heatmap-source-index', String(index));
      if(!Number.isFinite(uniformColumnLabelFontSize)){
        text.setAttribute('font-size', String(labelFontSize));
      }
      text.textContent = label;
      if(columnLabelDisplaySizeOverrides[index] && text.dataset){
        text.dataset.heatmapFontSizeDisplayOverride = 'true';
        text.dataset.fontSizeDisplayScale = '1';
      }
      markDenseHeatmapLabel(text, 'columnLabel', columnLabelKeys?.[index] || `column-label-${index}`, ownerTabId);
      columnLabelFragment.appendChild(text);
    });
    columnLabelGroup.appendChild(columnLabelFragment);
    const labelProjection = createHeatmapLabelProjectionMetadata({
      orderedRowLabels,
      orderedColumnLabels,
      rowLabelKeys,
      columnLabelKeys,
      rowLabelFontSizes,
      columnLabelFontSizes,
      rowLabelDisplaySizeOverrides,
      columnLabelDisplaySizeOverrides,
      uniformRowLabelFontSize,
      uniformColumnLabelFontSize,
      matrixLeft,
      matrixTop,
      labelColumnWidth,
      labelRowHeight,
      labelPaddingX,
      labelPaddingY,
      dataStartX,
      dataStartY,
      heatmapWidth,
      cellWidth,
      cellHeight,
      matrixAppearance,
      ownerTabId,
      renderedRowIndices,
      renderedColumnIndices
    });
    labelProjection.rowLabelHeights=labelMetrics.rowLabelHeights;
    labelProjection.columnLabelSpans=labelMetrics.columnLabelSpans;
    state.svg.__heatmapLabelProjection = labelProjection;
    updateHeatmapRenderRuntime(ownerSession, runtime => {
      runtime.labelProjection = cloneSimple(labelProjection) || null;
    }, { seedFromActive: true });
    markRenderStage('layoutAndLabelsMs');
    // Create a separate layer for the data matrix cells to support composite export (PNG matrix + SVG labels)
    const cellLayer = doc.createElementNS(NS, 'g');
    cellLayer.setAttribute('data-export-layer', 'heatmap-cells');
    cellLayer.setAttribute('data-layer', 'cells');
    cellLayer.setAttribute('data-heatmap-row-count', String(rowCount));
    cellLayer.setAttribute('data-heatmap-column-count', String(columnCount));
    const effectiveCellSize = Math.max(1, Math.min(cellWidth, cellHeight));
    const baseGraphFontSize = Number.isFinite(graphFontSize) ? graphFontSize : scaledFontSize;
    const cellValueMetrics = resolveHeatmapCellValueMetrics({
      orderedCells,
      rowCount,
      columnCount,
      maskLower,
      showCellText,
      effectiveCellSize,
      baseGraphFontSize
    });
    const {
      fontSize: cellValueFontSize,
      maxTextWidth: cellValueMaxTextWidth,
      padding: cellValuePadding,
      innerSize: cellInnerSize,
      heightFactor: cellValueHeightFactor,
      sampleCount: cellValueSampleCount
    } = cellValueMetrics;
    debugLog('Debug: heatmap cell value font resolved', {
      showValues: !!showValues,
      showCellText: !!showCellText,
      cellSize,
      cellInnerSize,
      cellValuePadding,
      samples: cellValueSampleCount,
      fontSize: cellValueFontSize,
      maxTextWidth: cellValueMaxTextWidth
    });
    const canvasCellLayerRendered = useCanvasCellRender && appendHeatmapCanvasCellLayer(cellLayer, orderedCells, {
      doc,
      rowCount,
      columnCount,
      cellSize: effectiveCellSize,
      cellWidth,
      cellHeight,
      dataStartX,
      dataStartY,
      heatmapWidth,
      heatmapHeight,
      totalWidth,
      totalHeight,
      drawableFrame,
      showCellText,
      cellValueFontSize,
      matrixAppearance,
      appearance: Shared.colorSchemes?.resolveThemeState?.('heatmap', {
        config: { colorScheme: ownerSession?.state?.colorScheme || getDefaultHeatmapColorScheme() }
      }) || null
    });
    if(!canvasCellLayerRendered){
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        for(let columnIndex = 0; columnIndex < columnCount; columnIndex += 1){
          if(maskLower && columnIndex < rowIndex){
            continue;
          }
          const cell = orderedCells[rowIndex]?.[columnIndex] || {};
          const x = dataStartX + columnIndex * cellWidth;
          const y = dataStartY + rowIndex * cellHeight;
          const rect = doc.createElementNS(NS, 'rect');
          rect.setAttribute('x', String(x));
          rect.setAttribute('y', String(y));
          rect.setAttribute('width', String(cellWidth));
          rect.setAttribute('height', String(cellHeight));
          if(matrixAppearance.cellGrid){
            rect.setAttribute('stroke', '#fff');
            rect.setAttribute('stroke-width', '1');
          }else{
            rect.setAttribute('shape-rendering','crispEdges');
          }
          rect.setAttribute('fill', cell.fill || '#d0d0d0');
          rect.setAttribute('data-heatmap-value-cell', '1');
          if(cell.title){
            const title = doc.createElementNS(NS, 'title');
            title.textContent = cell.title;
            rect.appendChild(title);
          }
          cellLayer.appendChild(rect);
          const cellText = String(cell.displayText || '').trim();
          if(showCellText && cellText){
            const text = doc.createElementNS(NS, 'text');
            text.setAttribute('x', String(x + cellWidth / 2));
            text.setAttribute('y', String(y + cellHeight / 2));
            text.setAttribute('text-anchor', 'middle');
            text.setAttribute('dominant-baseline', 'middle');
            text.setAttribute('font-size', String(cellValueFontSize));
            text.setAttribute('fill', textColorForBackground(cell.fill || '#d0d0d0'));
            text.setAttribute('data-heatmap-cell-fill', cell.fill || '#d0d0d0');
            chartStyle.setSvgMathText(text, cellText);
            text.setAttribute('data-heatmap-cell-value', '1');
            if(text.dataset){
              text.dataset.heatmapCellValue = '1';
            }
            markFontEditable(text, 'cellValue', `cell-${rowIndex}-${columnIndex}`, ownerTabId);
            cellLayer.appendChild(text);
          }
        }
      }
      cellLayer.setAttribute('data-render-mode', 'svg');
    }
    appendHeatmapCellHitLayer(cellLayer, {
      doc,
      rowCount,
      columnCount,
      dataStartX,
      dataStartY,
      heatmapWidth,
      heatmapHeight,
      rowLabels: orderedRowLabels,
      columnLabels: orderedColumnLabels,
      orderedCells,
      maskLower,
      ownerTabId,
      pointerEvents: canvasCellLayerRendered ? 'all' : 'none'
    });
    if(state.svg?.dataset){
      state.svg.dataset.heatmapCellRenderMode = canvasCellLayerRendered ? 'canvas' : 'svg';
      if(canvasCellLayerRendered){
        const revision = (Number(state.svg.dataset.heatmapCanvasRevision) || 0) + 1;
        state.svg.dataset.heatmapCanvasRevision = String(revision);
      }
    }
    g.appendChild(cellLayer);
    appendHeatmapMatrixDecorations(g, orderedCells, {...labelScene, columnCount, maskLower});
    markRenderStage('cellsMs');
    const scaleStartX = dataStartX + heatmapWidth + rightMatrixBand + scalePadding;
    const legendLayout = resolveHeatmapLegendLayout({
      mode: legendHeightMode,
      dataStartY,
      heatmapHeight,
      totalWidth,
      totalHeight,
      drawableFrame: fixedMatrixExtent ? null : drawableFrame,
      rendererAspectLocked
    });
    const scaleHeight = legendLayout.height;
    const scaleStartY = legendLayout.startY;
    // Dendrogram paths use non-scaling strokes. Auto mode keeps the existing
    // cell-size-driven screen thickness; fixed mode converts true typographic
    // points to CSS pixels at the shared 96-DPI export boundary.
    const autoScaledThickness = Math.max(1, Math.min(3, Math.round(effectiveCellSize * 0.025 * 10) / 10));
    const dendroSettings = getHeatmapDendrogramSettings(ownerSession);
    state.svg.setAttribute('data-parameter-config-cell-size', String(cellSize));
    state.svg.setAttribute('data-parameter-config-font-size', String(fontSize));
    state.svg.setAttribute('data-parameter-config-dendrogram-mode', dendroSettings.mode);
    state.svg.setAttribute('data-parameter-config-dendrogram-thickness-pt', String(dendroSettings.thicknessPt));
    state.svg.setAttribute('data-parameter-config-dendrogram-color', dendroSettings.color);
    const renderedControls = getHeatmapControlState(ownerSession);
    const renderedPalette = getHeatmapPalette(ownerSession);
    state.svg.setAttribute('data-parameter-config-adjust-center-rows', renderedControls.adjust.centerRowsMode || '');
    state.svg.setAttribute('data-parameter-config-adjust-center-columns', renderedControls.adjust.centerColumnsMode || '');
    state.svg.setAttribute('data-parameter-config-use-absolute', String(renderedControls.useAbsolute));
    state.svg.setAttribute('data-parameter-config-filters-abs-enabled', String(renderedControls.filters.absEnabled));
    state.svg.setAttribute('data-parameter-config-filters-sd-enabled', String(renderedControls.filters.sdEnabled));
    state.svg.setAttribute('data-parameter-config-clustering-rows-enabled', String(renderedControls.clustering.rows.enabled));
    state.svg.setAttribute('data-parameter-config-clustering-columns-metric', renderedControls.clustering.columns.metric);
    for(const key of heatmapScaleModel.LEGACY_COLOR_KEYS){
      const attr = 'data-parameter-config-colors-' + key;
      if(renderedPalette[key]) state.svg.setAttribute(attr, renderedPalette[key]);
      else state.svg.removeAttribute(attr);
    }
    const dendrogramStroke = axis => resolveHeatmapDendrogramStrokeWidthCssPx(heatmapDendrogramStyle(dendroSettings, axis), autoScaledThickness);
    const scaleStroke = 1;
    const scaleGroup = doc.createElementNS(NS, 'g');
    scaleGroup.setAttribute('class', 'heatmap-color-scale');
    scaleGroup.setAttribute('data-layer', 'color-scale');
    scaleGroup.setAttribute('data-heatmap-vector-overlay', '1');
    scaleGroup.setAttribute('data-heatmap-legend-height-mode', legendLayout.mode);
    if(Number.isFinite(legendLayout.displayHeight)){
      scaleGroup.setAttribute('data-heatmap-legend-display-height', String(legendLayout.displayHeight));
    }
    const colorBarTargets = resolveHeatmapColorBarTargets(matrixAppearance, scaleGapDisplayPx);
    scaleGroup.setAttribute('data-heatmap-legend-display-width', String(colorBarTargets.scaleWidth));
    scaleGroup.setAttribute('data-heatmap-legend-display-tick-length', String(colorBarTargets.scaleTickLength));
    const tickFont = scaleFontSize;
    const correlationLegendTitle = modelType === 'correlation'
      ? resolveHeatmapCorrelationLegendTitle(correlationMethod)
      : null;
    if(correlationLegendTitle){
      const displayScaleY = Number.isFinite(legendLayout.displayScaleY) && legendLayout.displayScaleY > 0
        ? legendLayout.displayScaleY
        : 1;
      const titleBottomY = scaleStartY - (HEATMAP_CORRELATION_LEGEND_TITLE_GAP_PX / displayScaleY);
      const titleLineHeight = (tickFont * HEATMAP_CORRELATION_LEGEND_TITLE_LINE_HEIGHT_FACTOR) / displayScaleY;
      scaleGroup.setAttribute('data-heatmap-correlation-method', correlationLegendTitle.method);
      scaleGroup.setAttribute('data-heatmap-correlation-legend-title', correlationLegendTitle.text);
      correlationLegendTitle.lines.forEach((lineText, index) => {
        const titleLine = doc.createElementNS(NS, 'text');
        titleLine.setAttribute('x', String(scaleStartX));
        titleLine.setAttribute('y', String(
          titleBottomY - ((correlationLegendTitle.lines.length - 1 - index) * titleLineHeight)
        ));
        titleLine.setAttribute('dominant-baseline', 'text-after-edge');
        titleLine.setAttribute('font-size', String(tickFont));
        titleLine.setAttribute('data-heatmap-correlation-legend-title-line', String(index));
        titleLine.textContent = lineText;
        markFontEditable(
          titleLine,
          'scaleTitle',
          index === 0 ? 'scale-title-method' : 'scale-title-correlation',
          ownerTabId
        );
        scaleGroup.appendChild(titleLine);
      });
    }
    const scaleRect = doc.createElementNS(NS, 'rect');
    scaleRect.setAttribute('x', String(scaleStartX));
    scaleRect.setAttribute('y', String(scaleStartY));
    scaleRect.setAttribute('width', String(scaleWidth));
    scaleRect.setAttribute('height', String(scaleHeight));
    if(useDiscreteColorBar){
      const bandHeight=scaleHeight/denseScaleStops.length;
      denseScaleStops.forEach((stop,index)=>{
        const band=doc.createElementNS(NS,'rect');
        band.setAttribute('x',String(scaleStartX));
        band.setAttribute('y',String(scaleStartY+scaleHeight-(index+1)*bandHeight));
        band.setAttribute('width',String(scaleWidth));
        band.setAttribute('height',String(bandHeight+(index===0?0:0.02)));
        band.setAttribute('fill',stop.color);
        band.setAttribute('stroke','#333');
        band.setAttribute('stroke-width','0.66');
        band.setAttribute('shape-rendering','crispEdges');
        band.setAttribute('data-heatmap-color-scale-step',String(index));
        scaleGroup.appendChild(band);
      });
    }
    scaleRect.setAttribute('fill', useDiscreteColorBar ? 'none' : 'url(#' + gradientId + ')');
    scaleRect.setAttribute('stroke', '#333');
    scaleRect.setAttribute('stroke-width', String(scaleStroke));
    scaleRect.setAttribute('vector-effect', 'non-scaling-stroke');
    scaleRect.setAttribute('data-heatmap-color-scale-bar', '1');
    scaleGroup.appendChild(scaleRect);
    const tickStartX = scaleStartX + scaleWidth;
    const tickLength = scaleTickLength;
    const tickLabelX = tickStartX + tickLength + scaleTickLabelGap;
    const ticks = colorScale?.ticks || [];
    let previousTickY = null;
    let minTickGap = Infinity;
    ticks.forEach(tick => {
      const ratio = colorScale?.valueToRatio ? Math.min(1, Math.max(0, colorScale.valueToRatio(tick.value))) : 0;
      const y = scaleStartY + (1 - ratio) * scaleHeight;
      if(Number.isFinite(previousTickY)){
        minTickGap = Math.min(minTickGap, Math.abs(y - previousTickY));
      }
      previousTickY = y;
      const line = doc.createElementNS(NS, 'line');
      line.setAttribute('x1', String(tickStartX));
      line.setAttribute('x2', String(tickStartX + tickLength));
      line.setAttribute('y1', String(y));
      line.setAttribute('y2', String(y));
      line.setAttribute('stroke', '#333');
      line.setAttribute('stroke-width', String(scaleStroke));
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      line.setAttribute('data-heatmap-color-scale-tick', '1');
      scaleGroup.appendChild(line);
      const tickLabel = doc.createElementNS(NS, 'text');
      tickLabel.setAttribute('x', String(tickLabelX));
      tickLabel.setAttribute('y', String(y));
      tickLabel.setAttribute('dominant-baseline', 'middle');
      tickLabel.setAttribute('font-size', String(tickFont));
      chartStyle.setSvgMathText(tickLabel, tick.label !== undefined ? String(tick.label) : (colorScale?.tickFormatter ? colorScale.tickFormatter(tick.value) : String(tick.value)));
      markFontEditable(tickLabel, 'scaleTick', `scale-tick-${tick.value}`, ownerTabId);
      if(tickLabel.dataset){
        tickLabel.dataset.heatmapPaletteTrigger = 'legend';
      }
      scaleGroup.appendChild(tickLabel);
    });
    if(scaleGroup.querySelectorAll){
      scaleGroup.querySelectorAll('*').forEach(node => {
        if(node?.dataset){
          node.dataset.heatmapPaletteTrigger = 'legend';
        }
      });
    }
    g.appendChild(scaleGroup);
    state.textAspectMetrics = {
      rowCount,
      columnCount,
      cellSize: effectiveCellSize,
      cellWidth,
      cellHeight,
      maxRowLabelFontSize,
      maxColumnLabelFontSize,
      maxRowLabelWidth,
      maxColumnLabelWidth,
      rowLabelDisplaySizeOverride,
      columnLabelDisplaySizeOverride,
      labelColumnWidth,
      rowLabelDisplayScale,
      correlationLabelDisplayScale: modelType === 'correlation'
        && !rowLabelDisplaySizeOverride
        && !columnLabelDisplaySizeOverride
        ? rowLabelDisplayScale
        : null,
      labelRowHeight,
      labelPaddingX,
      labelPaddingY,
      labelDescenderPadY,
      scaleTickCount: ticks.length,
      scaleTickGap: Number.isFinite(minTickGap) ? minTickGap : NaN,
      scaleTickFontSize: tickFont,
      showValues: !!showCellText,
      cellValueFontSize,
      cellValueMaxTextWidth,
      cellValuePadding,
      cellValueHeightFactor,
      normalizedHeavyScene: usesNormalizedHeavyScene
    };
    updateHeatmapRenderRuntime(ownerSession, runtime => {
      runtime.textAspectMetrics = cloneSimple(state.textAspectMetrics) || null;
    }, { seedFromActive: true });
    if(showRowDendrogram && rowClustering?.tree){
      renderDendrogram({
        doc,
        defs,
        svg: state.svg,
        ownerTabId,
        clipBounds: { x: 0, y: 0, width: totalWidth, height: totalHeight },
        parent: g,
        tree: rowClustering.tree,
        order: rowOrder,
        startX: matrixAppearance.rowLabels === 'left' ? dataStartX + heatmapWidth : dataStartX,
        startY: dataStartY,
        length: rowDendroWidth,
        cellSize: effectiveCellSize,
        cellStep: cellHeight,
        maxDistance: rowClustering.maxDistance,
        orientation: 'vertical',
        direction: matrixAppearance.rowLabels === 'left' ? 1 : -1,
        strokeWidth: dendrogramStroke('row')
      });
    }
    if(showColumnDendrogram && columnClustering?.tree){
      renderDendrogram({
        doc,
        defs,
        svg: state.svg,
        ownerTabId,
        clipBounds: { x: 0, y: 0, width: totalWidth, height: totalHeight },
        parent: g,
        tree: columnClustering.tree,
        order: columnOrder,
        startX: dataStartX,
        startY: matrixAppearance.columnLabels === 'bottom' ? dataStartY : dataStartY + heatmapHeight,
        length: columnDendroHeight,
        cellSize: effectiveCellSize,
        cellStep: cellWidth,
        maxDistance: columnClustering.maxDistance,
        orientation: 'horizontal',
        direction: matrixAppearance.columnLabels === 'bottom' ? -1 : 1,
        strokeWidth: dendrogramStroke('column')
      });
    }
    markRenderStage('legendAndDendrogramMs');
    if(usesNormalizedHeavyScene){
      state.svg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
      state.svg.setAttribute('preserveAspectRatio', preserveAspect);
      const normalizedRect = state.svg?.getBoundingClientRect?.() || svgRect;
      applyTextAspectCorrection({
        svg: state.svg,
        svgBox,
        viewBoxWidth: totalWidth,
        viewBoxHeight: totalHeight,
        displayWidth: normalizedRect?.width,
        displayHeight: normalizedRect?.height,
        debugLabel: 'heatmap-text-correction-normalized-heavy',
        aspectLocked: false,
        textScaleMode: HEATMAP_TEXT_SCALE_MODE
      });
    }else if(!rendererAspectLocked){
      applyTextAspectCorrection({
        svg: state.svg,
        svgBox,
        viewBoxWidth: totalWidth,
        viewBoxHeight: totalHeight,
        displayWidth: svgRect?.width,
        displayHeight: svgRect?.height,
        debugLabel: 'heatmap-text-correction-pre',
        aspectLocked: false,
        textScaleMode: HEATMAP_TEXT_SCALE_MODE
      });
      if(sceneTitleAdditionalExtent <= 0){
        ensureGraphViewport(state.svg, {
          padding: Math.max(fontSize, 16),
          minWidth: totalWidth,
          minHeight: totalHeight,
          preserveAspectRatio: preserveAspect,
          debugLabel: 'heatmap-graph-corrected',
          remeasure: false,
          ...viewportOptions
        });
      }
      applyTextAspectCorrection({
        svg: state.svg,
        svgBox,
        viewBoxWidth: state.svg.viewBox?.baseVal?.width ?? totalWidth,
        viewBoxHeight: state.svg.viewBox?.baseVal?.height ?? totalHeight,
        displayWidth: svgRect?.width,
        displayHeight: svgRect?.height,
        debugLabel: 'heatmap-text-correction',
        aspectLocked: false,
        textScaleMode: HEATMAP_TEXT_SCALE_MODE
      });
    }else{
      if(sceneTitleAdditionalExtent <= 0){
        ensureGraphViewport(state.svg, {
          padding: Math.max(fontSize, 16),
          minWidth: totalWidth,
          minHeight: totalHeight,
          preserveAspectRatio: preserveAspect,
          debugLabel: 'heatmap-graph',
          remeasure: false,
          ...viewportOptions
        });
      }
      applyTextAspectCorrection({
        svg: state.svg,
        svgBox,
        viewBoxWidth: state.svg.viewBox?.baseVal?.width ?? totalWidth,
        viewBoxHeight: state.svg.viewBox?.baseVal?.height ?? totalHeight,
        displayWidth: svgRect?.width,
        displayHeight: svgRect?.height,
        debugLabel: 'heatmap-text-correction-locked',
        aspectLocked: true,
        textScaleMode: HEATMAP_TEXT_SCALE_MODE
      });
    }
    markRenderStage('initialViewportMs');
    const reflowCount = Number.isFinite(layoutAdjust?.reflowed) ? Number(layoutAdjust.reflowed) : 0;
    const maxReflowPasses = HEATMAP_MAX_LAYOUT_REFLOW_PASSES;
    const redrawHeatmapWithLayout = nextLayoutAdjust => renderTransaction.handOff(() => drawHeatmap({
      orderedRowLabels,
      orderedColumnLabels,
      rowLabelKeys,
      columnLabelKeys,
      orderedCells,
      rowOrder,
      columnOrder,
      rowClustering,
      columnClustering,
      showRowDendrogram,
      showColumnDendrogram,
      maskLower,
      cellSize,
      matrixExtentPt,
      matrixAppearance,
      fontSize,
      showValues,
      decimals,
      colorScale,
      legendHeightMode,
      correlationMethod,
      view,
      modelType,
      drawSession: ownerSession,
      layoutAdjust: {
        ...nextLayoutAdjust,
        titleLayoutBaseline: { titleLayout: priorTitleLayout, labelProjection: priorLabelProjection }
      }
    }));
    if(matrixAppearance.columnLabels === 'top' && !usesNormalizedHeavyScene && reflowCount < maxReflowPasses){
      const getLabelBounds = (group) => {
        if(!group){ return null; }
        const previousClip = group.getAttribute('clip-path');
        if(previousClip){
          group.removeAttribute('clip-path');
        }
        const bounds = measureHeatmapNodeBounds(group.querySelectorAll('text'));
        if(previousClip){
          group.setAttribute('clip-path', previousClip);
        }
        return bounds;
      };
      const columnLabelBounds = getLabelBounds(columnLabelGroup);
      const columnLabelScreenBounds = measureHeatmapNodeBounds(columnLabelGroup.querySelectorAll('text'), { screen: true });
      const titleScreenBounds = title && typeof title.getBoundingClientRect === 'function'
        ? (() => {
          try{
            return title.getBoundingClientRect();
          }catch(err){
            return null;
          }
        })()
        : null;
      const safety = Math.max(2, Math.round(baseLabelFontSize * 0.2));
      let needsReflow = false;
      let nextExtraRow = extraLabelRowHeight;
      if(columnLabelBounds && Number.isFinite(columnLabelBounds.minY) && columnLabelBounds.minY < matrixTop - 0.5){
        const overflow = matrixTop - columnLabelBounds.minY;
        nextExtraRow += overflow + safety;
        needsReflow = true;
      }
      const titleClearancePx = Math.max(4, Math.round(baseLabelFontSize * 0.3));
      if(!fixedMatrixExtent && sceneTitleAdditionalExtent <= 0 &&
        titleScreenBounds
        && columnLabelScreenBounds
        && Number.isFinite(titleScreenBounds.bottom)
        && Number.isFinite(columnLabelScreenBounds.minY)
        && (titleScreenBounds.bottom + titleClearancePx) > columnLabelScreenBounds.minY
      ){
        const overlapPx = (titleScreenBounds.bottom + titleClearancePx) - columnLabelScreenBounds.minY;
        const rectNow = state.svg?.getBoundingClientRect ? state.svg.getBoundingClientRect() : svgRect;
        const viewScaleNow = typeof chartStyle.computeViewBoxScale === 'function'
          ? chartStyle.computeViewBoxScale({
            svg: state.svg,
            svgBox,
            viewBoxWidth: state.svg?.viewBox?.baseVal?.width ?? totalWidth,
            viewBoxHeight: state.svg?.viewBox?.baseVal?.height ?? totalHeight,
            displayWidth: rectNow?.width,
            displayHeight: rectNow?.height,
            debugLabel: 'heatmap-title-clearance-reflow'
          })
          : null;
        const rawScaleXNow = Number(viewScaleNow?.scaleX);
        const rawScaleYNow = Number(viewScaleNow?.scaleY);
        const effectiveScaleY = rendererAspectLocked
          ? Math.min(
            Number.isFinite(rawScaleXNow) && rawScaleXNow > 0 ? rawScaleXNow : 1,
            Number.isFinite(rawScaleYNow) && rawScaleYNow > 0 ? rawScaleYNow : 1
          )
          : (Number.isFinite(rawScaleYNow) && rawScaleYNow > 0 ? rawScaleYNow : 1);
        const overlapViewUnits = overlapPx / Math.max(1e-6, effectiveScaleY);
        const currentTitleY = Number(title.getAttribute('y'));
        if(Number.isFinite(currentTitleY)){
          const minTitleY = Math.max(
            Math.ceil(resolvedTitleFontSize + 2),
            Math.round(outerPadding * 0.35)
          );
          const nextTitleY = Math.max(minTitleY, currentTitleY - overlapViewUnits - safety);
          const shiftedTitle = currentTitleY - nextTitleY;
          if(nextTitleY < currentTitleY){
            title.setAttribute('y', String(nextTitleY));
            debugLog('Debug: heatmap title clearance adjusted', {
              overlapPx,
              overlapViewUnits,
              currentTitleY,
              nextTitleY,
              minTitleY
            });
          }
          const remainingOverlap = Math.max(0, overlapViewUnits + safety - shiftedTitle);
          if(remainingOverlap > 0.01){
            nextExtraRow += remainingOverlap;
            needsReflow = true;
          }
        }else{
          nextExtraRow += overlapViewUnits + safety;
          needsReflow = true;
        }
      }
      if(columnLabelBounds && Number.isFinite(columnLabelBounds.minY) && columnLabelBounds.minY < 0.5){
        const overflow = 0.5 - columnLabelBounds.minY;
        nextExtraRow += overflow + safety;
        needsReflow = true;
      }
      if(needsReflow){
        debugLog('Debug: heatmap label bounds reflow', {
          reflowCount,
          columnLabelBounds,
          titleScreenBounds,
          columnLabelScreenBounds,
          nextExtraRow
        });
        return redrawHeatmapWithLayout({
          ...layoutAdjust,
          extraLabelRowHeight: nextExtraRow,
          reflowed: reflowCount + 1
        });
      }
    }
    const isSymmetricCorrelationMatrix = rowCount === columnCount
      && orderedRowLabels.every((label, index) => label === orderedColumnLabels[index]);
    const skipFinalViewportExpansion = usesNormalizedHeavyScene
      || sceneTitleAdditionalExtent > 0
      || (rendererAspectLocked && isSymmetricCorrelationMatrix);
    const finalSvgRect = state.svg?.getBoundingClientRect?.();
    if(!skipFinalViewportExpansion){
      applyTextAspectCorrection({
        svg: state.svg,
        svgBox,
        viewBoxWidth: state.svg?.viewBox?.baseVal?.width ?? totalWidth,
        viewBoxHeight: state.svg?.viewBox?.baseVal?.height ?? totalHeight,
        displayWidth: finalSvgRect?.width,
        displayHeight: finalSvgRect?.height,
        debugLabel: 'heatmap-text-correction-final',
        aspectLocked: rendererAspectLocked,
        textScaleMode: HEATMAP_TEXT_SCALE_MODE
      });
      ensureGraphViewport(state.svg, {
        padding: Math.max(fontSize, 16),
        minWidth: totalWidth,
        minHeight: totalHeight,
        preserveAspectRatio: preserveAspect,
        debugLabel: 'heatmap-graph-final',
        remeasure: false,
        ...viewportOptions
      });
    }
    const ensureTitleColumnLabelClearance = () => {
      if(!title || !columnLabelGroup || typeof title.getBoundingClientRect !== 'function'){
        return false;
      }
      const columnLabelNodes = columnLabelGroup.querySelectorAll ? columnLabelGroup.querySelectorAll('text') : null;
      if(!columnLabelNodes || !columnLabelNodes.length){
        return false;
      }
      const minGapPx = sceneTitleAdditionalExtent > 0
        ? 0.5
        : Math.max(6, Math.round(Math.max(baseLabelFontSize, resolvedTitleFontSize) * 0.35));
      let adjusted = false;
      for(let pass = 0; pass < 2; pass += 1){
        const titleBounds = (() => {
          try{
            return title.getBoundingClientRect();
          }catch(err){
            return null;
          }
        })();
        const columnBounds = measureHeatmapNodeBounds(columnLabelNodes, { screen: true });
        if(!titleBounds || !columnBounds){
          break;
        }
        if(!Number.isFinite(titleBounds.bottom) || !Number.isFinite(columnBounds.minY)){
          break;
        }
        const overlapPx = (titleBounds.bottom + minGapPx) - columnBounds.minY;
        if(!(overlapPx > 0.01)){
          break;
        }
        const rectNow = state.svg?.getBoundingClientRect ? state.svg.getBoundingClientRect() : finalSvgRect;
        const viewScaleNow = typeof chartStyle.computeViewBoxScale === 'function'
          ? chartStyle.computeViewBoxScale({
            svg: state.svg,
            svgBox,
            viewBoxWidth: state.svg?.viewBox?.baseVal?.width ?? totalWidth,
            viewBoxHeight: state.svg?.viewBox?.baseVal?.height ?? totalHeight,
            displayWidth: rectNow?.width,
            displayHeight: rectNow?.height,
            debugLabel: `heatmap-title-clearance-final-${pass}`
          })
          : null;
        const rawScaleXNow = Number(viewScaleNow?.scaleX);
        const rawScaleYNow = Number(viewScaleNow?.scaleY);
        const effectiveScaleY = rendererAspectLocked
          ? Math.min(
            Number.isFinite(rawScaleXNow) && rawScaleXNow > 0 ? rawScaleXNow : 1,
            Number.isFinite(rawScaleYNow) && rawScaleYNow > 0 ? rawScaleYNow : 1
          )
          : (Number.isFinite(rawScaleYNow) && rawScaleYNow > 0 ? rawScaleYNow : 1);
        let remainingShiftView = overlapPx / Math.max(1e-6, effectiveScaleY);
        const currentTitleY = Number(title.getAttribute('y'));
        if(sceneTitleAdditionalExtent <= 0 && Number.isFinite(currentTitleY)){
          const minTitleY = Math.max(
            Math.ceil(resolvedTitleFontSize + 2),
            Math.round(outerPadding * 0.35)
          );
          const nextTitleY = Math.max(minTitleY, currentTitleY - remainingShiftView);
          const shiftedTitle = currentTitleY - nextTitleY;
          if(shiftedTitle > 0.01){
            title.setAttribute('y', String(nextTitleY));
            remainingShiftView = Math.max(0, remainingShiftView - shiftedTitle);
            adjusted = true;
          }
        }
        if(remainingShiftView > 0.01){
          const currentShift = Number(g.dataset?.heatmapTitleClearanceShift || 0);
          const nextShift = currentShift + remainingShiftView;
          g.setAttribute('transform', `translate(0 ${nextShift})`);
          if(g.dataset){
            g.dataset.heatmapTitleClearanceShift = String(nextShift);
          }
          adjusted = true;
        }
        if(!adjusted){
          break;
        }
        const correctedRect = state.svg?.getBoundingClientRect?.();
        applyTextAspectCorrection({
          svg: state.svg,
          svgBox,
          viewBoxWidth: state.svg?.viewBox?.baseVal?.width ?? totalWidth,
          viewBoxHeight: state.svg?.viewBox?.baseVal?.height ?? totalHeight,
          displayWidth: correctedRect?.width,
          displayHeight: correctedRect?.height,
          debugLabel: `heatmap-text-correction-clearance-${pass}`,
          aspectLocked: rendererAspectLocked,
          textScaleMode: HEATMAP_TEXT_SCALE_MODE
        });
        ensureGraphViewport(state.svg, {
          padding: Math.max(fontSize, 16),
          minWidth: totalWidth,
          minHeight: totalHeight,
          preserveAspectRatio: preserveAspect,
          debugLabel: `heatmap-graph-clearance-${pass}`,
          remeasure: false,
          ...viewportOptions
        });
      }
      if(adjusted){
        debugLog('Debug: heatmap title/column clearance enforced', {
          minGapPx,
          titleY: Number(title.getAttribute('y')),
          bodyShift: Number(g.dataset?.heatmapTitleClearanceShift || 0)
        });
      }
      return adjusted;
    };
    if(matrixAppearance.columnLabels === 'top' && !usesNormalizedHeavyScene && sceneTitleAdditionalExtent <= 0 && !fixedMatrixExtent){
      ensureTitleColumnLabelClearance();
    }else{
      // Explicit heatmap scene geometry already reserves title-line extent and
      // shifts the matrix. BBox-driven expansion is in logical heatmap units,
      // while the shared viewport is in rendered pixels; mixing them can turn
      // the SVG into a tall, blank viewport for a square correlation matrix.
      state.svg.setAttribute('viewBox', `0 0 ${totalWidth} ${totalHeight}`);
      state.svg.setAttribute('preserveAspectRatio', preserveAspect);
      if(g.dataset){
        delete g.dataset.heatmapTitleClearanceShift;
      }
      g.removeAttribute('transform');
    }
    if(typeof chartStyle.stageGraphContentViewport === 'function'){
      const sceneViewScale = chartStyle.computeViewBoxScale?.({
        svg: state.svg,
        svgBox,
        viewBoxWidth: totalWidth,
        // The added title lines extend the canonical scene. Calculate the
        // rendered scale from its unchanged base frame so the extension grows
        // at that same scale instead of shrinking the text and plot together.
        viewBoxHeight: baseSceneHeight,
        displayWidth: drawableFrame.width,
        displayHeight: drawableFrame.height,
        debugLabel: 'heatmap-multiline-title-viewport-scale'
      }) || null;
      const rawScaleX = Number(sceneViewScale?.scaleX);
      const rawScaleY = Number(sceneViewScale?.scaleY);
      const lockedScale = Math.min(
        Number.isFinite(rawScaleX) && rawScaleX > 0 ? rawScaleX : 1,
        Number.isFinite(rawScaleY) && rawScaleY > 0 ? rawScaleY : 1
      );
      // Reserve the rotated title outside the base scene at its projected text size.
      const renderedScaleX = rendererAspectLocked
        ? lockedScale
        : (Number.isFinite(rawScaleX) && rawScaleX > 0 ? rawScaleX : 1);
      const rowAxisTitleBandWidth = rowAxisTitleLayout
        ? (Number(rowAxisTitleLayout.lineHeight) || titleFontSize) * graphTitleTextScale * 2 / renderedScaleX
        : 0;
      if(rowAxisTitleLayout){
        const rowAxisTitle = doc.createElementNS(NS, 'text');
        const x = -rowAxisTitleBandWidth / 2;
        const y = dataStartY + heatmapHeight / 2;
        rowAxisTitle.setAttribute('data-layer', 'row-axis-title');
        rowAxisTitle.setAttribute('x', String(x));
        rowAxisTitle.setAttribute('y', String(y));
        rowAxisTitle.setAttribute('text-anchor', 'middle');
        rowAxisTitle.setAttribute('dominant-baseline', 'middle');
        rowAxisTitle.setAttribute('font-size', String(Number(rowAxisTitleLayout.fontSize) || titleFontSize));
        rowAxisTitle.setAttribute('transform', `rotate(-90 ${x} ${y})`);
        rowAxisTitle.textContent = rowAxisTitleText;
        markFontEditable(rowAxisTitle, 'yTitle', 'yTitle', ownerTabId);
        fontControls?.applySavedStyle?.(rowAxisTitle);
        g.appendChild(rowAxisTitle);
      }
      const titleViewportOptions = {
        svg: state.svg,
        plot: state.svg.parentElement,
        svgBox,
        baseWidth: totalWidth,
        baseHeight: baseSceneHeight,
        leftWidth: rowAxisTitleBandWidth,
        bottomHeight: sceneTitleAdditionalExtent,
        contentBounds: {
          minX: 0,
          minY: 0,
          maxX: totalWidth,
          maxY: totalHeight
        },
        renderedScaleX,
        renderedScaleY: rendererAspectLocked
          ? lockedScale
          : (Number.isFinite(rawScaleY) && rawScaleY > 0 ? rawScaleY : 1),
        lockedContentProjection: modelType === 'values' && resizerAspectLocked && !fixedMatrixExtent && !automaticRatio
          ? { sourceRatio: heatmapWidth / heatmapHeight,
              targetRatio: Number(svgBox?.dataset?.resizerLockedGeometryRatio) }
          : null,
        refineContentBounds: fixedMatrixExtent,
        refineLegendReserve: false,
        preserveAspectRatio: preserveAspect,
        refineLegendVerticalReserve: false,
        includeCarriedStatsFigureSummary: true
      };
      const titleViewport = chartStyle.stageGraphContentViewport(titleViewportOptions);
      // Measure glyphs at the scale this viewport will publish. The reused SVG
      // and plot can still carry a fitted or previous title's display width.
      applyTextAspectCorrection({
        svg: state.svg,
        svgBox,
        viewBoxWidth: totalWidth,
        viewBoxHeight: totalHeight,
        displayWidth: totalWidth * titleViewportOptions.renderedScaleX * drawableFrame.zoomScale,
        displayHeight: totalHeight * titleViewportOptions.renderedScaleY * drawableFrame.zoomScale,
        aspectLocked: rendererAspectLocked,
        textScaleMode: HEATMAP_TEXT_SCALE_MODE,
        debugLabel: 'heatmap-text-correction-before-title-measure'
      });
      titleViewport?.commit?.();
      // Recompute text correction after the viewport has grown. Before commit,
      // the SVG still has its base CSS size while its viewBox includes the extra
      // title lines, which gives text a stale vertical scale.
      applyHeatmapTextAspect('heatmap-text-correction-committed');
      let renderedBounds = null;
      try{
        // The multiline reflow also needs final scene bounds. Single-line
        // titles use the shared title-only measurement to preserve scene layout.
        if(graphTitleLineCount > 1){
          const bounds = state.svg.getBBox?.();
          const x = Number(bounds?.x);
          const y = Number(bounds?.y);
          const width = Number(bounds?.width);
          const height = Number(bounds?.height);
          if([x, y, width, height].every(Number.isFinite) && width >= 0 && height >= 0){
            renderedBounds = { minX: x, minY: y, maxX: x + width, maxY: y + height };
          }
        }
      }catch(_err){}
      if(renderedBounds){
        chartStyle.stageGraphContentViewport({
          ...titleViewportOptions,
          contentBounds: renderedBounds
        })?.commit?.();
        applyHeatmapTextAspect('heatmap-text-correction-final');
      }
    }
    // The title, column labels and correlation scale title receive independent
    // text transforms. Resolve their clearance in one scene-layout constraint
    // after text projection, retaining the original scene through each hand-off.
    const multilineTitleReflowed = Math.max(0, Number(layoutAdjust?.titleClearanceReflowed) || 0);
    if(
      !fixedMatrixExtent && (modelType === 'correlation' || (modelType === 'values' && graphTitleLineCount > 1))
      && multilineTitleReflowed < HEATMAP_MAX_MULTILINE_TITLE_REFLOW_PASSES
      && title
      && global.getComputedStyle?.(title)?.visibility !== 'hidden'
    ){
      const titleScreenBounds = title.getBoundingClientRect?.();
      const clearanceBands = [];
      if(modelType === 'values' && columnLabelGroup && matrixAppearance.columnLabels === 'top'){
        const columnBounds = measureHeatmapNodeBounds(columnLabelGroup.querySelectorAll('text'), { screen: true });
        if(columnBounds) clearanceBands.push(columnBounds);
      }
      if(correlationLegendTitle){
        const scaleTitleBounds = measureHeatmapNodeBounds(
          scaleGroup.querySelectorAll('[data-heatmap-correlation-legend-title-line]'), { screen: true }
        );
        // Reserve the scale-title band independently of graph-title width,
        // so a horizontal title edit cannot change matrix placement.
        if(scaleTitleBounds){
          clearanceBands.push(scaleTitleBounds);
        }
      }
      if(Number.isFinite(titleScreenBounds?.bottom)){
        const targetClearancePx = 4;
        const bandTop = clearanceBands.length ? Math.min(...clearanceBands.map(band => band.minY)) : Infinity;
        const currentClearancePx = bandTop - titleScreenBounds.bottom;
        // Use the root SVG scale for the first correction; each bounded redraw
        // measures the transformed labels again and closes any residual error.
        const rootScreenScaleY = Math.abs(Number(state.svg.getScreenCTM?.()?.d));
        if(Number.isFinite(rootScreenScaleY) && rootScreenScaleY > 0){
          const previousCorrection = titleClearanceExtraExtent;
          const correctionDelta = clearanceBands.length
            ? (targetClearancePx - currentClearancePx) / rootScreenScaleY
            : -previousCorrection;
          const nextCorrection = Math.max(0, previousCorrection + correctionDelta);
          if(Math.abs(nextCorrection - previousCorrection) > 0.5){
            debugLog('Debug: heatmap multiline title clearance reflow', {
              modelType,
              multilineTitleReflowed,
              titleBottom: titleScreenBounds.bottom,
              bandTop,
              currentClearancePx,
              targetClearancePx,
              correctionDelta,
              rootScreenScaleY,
              nextCorrection
            });
            return redrawHeatmapWithLayout({
              ...layoutAdjust,
              titleClearanceExtraExtent: nextCorrection,
              titleClearanceReflowed: multilineTitleReflowed + 1
            });
          }
        }
      }
    }
    const titleUsesExplicitPosition = !!(titlePos && (
      Shared.cartesianAxisPresentation?.isTitleDistance?.(titlePos)
      || Number.isFinite(Number(titlePos.x))
      || Number.isFinite(Number(titlePos.relX))
    ));
    updateHeatmapRenderRuntime(ownerSession, runtime => {
      runtime.titleLayout = {
        lineCount: graphTitleLineCount,
        lineHeight: sceneTitleLineHeight,
        additionalExtent: sceneTitleAdditionalExtent,
        clearanceExtraExtent: titleClearanceExtraExtent,
        autoTitleY: titleUsesExplicitPosition
          ? (Number.isFinite(defaultTitleY) ? defaultTitleY : 0)
          : (Number(title.getAttribute('y')) || 0),
        titleX: Number(title.getAttribute('x')) || 0,
        titleY: Number(title.getAttribute('y')) || 0,
        sceneWidth: totalWidth,
        sceneHeight: totalHeight,
        modelType: String(modelType || ''),
        view: String(view || ''),
        layoutKey
      };
      runtime.pendingTitleLayout = null;
    });
    chartStyle.publishPreparedFontSize(fontInfo);
    chartStyle.renderFontSizeLabel({ element: refs.fontSizeVal, pt: fontInfo.pt });
    state.layout?.syncPanels?.({ skipSchedule: true });
    renderHeatmapFigureSummary(ownerTabId, 'heatmap-draw-summary');
    if(modelType === 'values' && resizerAspectLocked && !fixedMatrixExtent){
      svgBox?.__sharedResizableBoxApi?.calibrateLockedGeometryConstraint?.();
    }
    renderTransaction.complete({
      rows: rowCount,
      columns: columnCount
    });
    projectHeatmapLabelReadability(state.svg,labelProjection.collisions);
    updateHeatmapRenderRuntime(ownerSession,runtime=>{
      runtime.labelProjection=cloneSimple(labelProjection) || null;
    },{seedFromActive:true});
    debugLog('Debug: heatmap drawHeatmap complete', {
      rows: rowCount,
      columns: columnCount,
      showRowDendrogram,
      showColumnDendrogram,
      skipFinalViewportExpansion
    });
    markRenderStage('finalLayoutMs');
    recordHeatmapPerformance('renderStages', {
      ...renderStages,
      totalMs: Number((nowMs() - renderStartedAt).toFixed(1)),
      rows: rowCount,
      columns: columnCount
    });
    } finally {
      renderTransaction.finalize(state.svg);
      state.isRendering = false;
    }
  }

  function settleHeatmapRenderCommit(renderResult, onApplied){
    const apply = applied => (applied ? onApplied() : false);
    return renderResult && typeof renderResult.then === 'function'
      ? renderResult.then(apply)
      : apply(renderResult);
  }

  // Prism statistical results are not an importable cache. This hook remains
  // only as an inert compatibility API for legacy .graph archives; their old
  // stored matrices must never be returned or rendered.
  function resolvePrismNativeCorrelationModel(){ return null; }

  function renderCorrelationHeatmap(processed, settings, drawToken, asyncState = null){
    const renderSession = getHeatmapSession(asyncState?.meta?.tabId || getHeatmapProjectionTabId() || null, asyncState?.meta || {}, { create: false }) || getActiveHeatmapSessionForState();
    // Correlation-specific committed view state is published only when the new
    // render model commits. Until then the currently displayed model remains the
    // authoritative visual/cache state, including its resolved value scale.
    const viewContext = resolveHeatmapViewContext();
    const axis = settings.view === 'corr-columns' ? 'columns' : 'rows';
    const labels = axis === 'columns' ? processed.columnLabels : processed.rowLabels;
    const workload = resolveHeatmapPairwiseWorkload(labels.length,
      axis === 'rows' ? 'Row correlation' : 'Column correlation');
    if(!workload.ok){
      return completeHeatmapEmptyAnalysis(settings, drawToken, asyncState, renderSession, {
        context: viewContext, message: workload.message, reason: 'heatmap-correlation-view-clear-workload'
      });
    }
    // Complete-row filtering belongs to the correlation observation
    // projection. Do not change editable raw data or import saved Prism stats.
    const matrixForCorrelation = settings.excludeIncompleteRows
      ? selectHeatmapCompleteObservations(processed.matrix, axis)
      : processed.matrix;
    const items = buildAxisItems(matrixForCorrelation, labels, axis);
    if(items.length < 2){
      return completeHeatmapEmptyAnalysis(settings, drawToken, asyncState, renderSession, {
        context: viewContext,
        message: Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : null,
        reason: 'heatmap-correlation-view-clear-insufficient',
        stats: null
      });
    }
    const matrix = Array.from({ length: items.length }, () => Array(items.length).fill(null));
    const possiblePairCount = items.length * (items.length - 1) / 2;
    let pairCount = 0;
    let strongest = null;
    let mostNegative = null;
    const inferenceEnabled = settings.showSignificance || settings.computeInference;
    const completeSpearmanRanks = createHeatmapSpearmanRankCache(
      items, settings.correlationMethod, inferenceEnabled);
    for(let i = 0; i < items.length; i += 1){
      const selfCount = items[i].vector.filter(value => Number.isFinite(value)).length;
      matrix[i][i] = { raw: 1, count: selfCount, pValue: NaN };
      for(let j = i + 1; j < items.length; j += 1){
        const entry = calculateHeatmapMatrixPair(
          items, i, j, settings.correlationMethod, inferenceEnabled,
          possiblePairCount, completeSpearmanRanks);
        const raw = Number.isFinite(entry.corr) ? entry.corr : NaN;
        matrix[i][j] = { raw, count: entry.count, pValue: entry.pValue, pMethod:entry.pMethod, exactPValue:entry.exactPValue, hasTies:entry.hasTies };
        matrix[j][i] = { raw, count: entry.count, pValue: entry.pValue, pMethod:entry.pMethod, exactPValue:entry.exactPValue, hasTies:entry.hasTies };
        if(Number.isFinite(raw)){
          pairCount += 1;
          const absValue = Math.abs(raw);
          if(!strongest || absValue > strongest.abs){
            strongest = {
              labels: [items[i].label, items[j].label],
              raw,
              abs: absValue,
              value: absValue,
              count: entry.count
            };
          }
          if(!mostNegative || raw < mostNegative.value){
            mostNegative = {
              labels: [items[i].label, items[j].label],
              value: raw,
              count: entry.count
            };
          }
        }
      }
    }
    // Computable pairwise p-values form the adjustment family. A unique
    // off-diagonal pair is included once; unavailable p-values stay unavailable
    // and do not inflate the family. Mirror adjusted values across the matrix.
    const pairCells = [];
    for(let i = 0; i < items.length; i += 1){
      for(let j = i + 1; j < items.length; j += 1){
        const pValue = toNumericPValue(matrix[i]?.[j]?.pValue);
        if(inferenceEnabled && Number.isFinite(matrix[i]?.[j]?.raw)){
          pairCells.push({ i, j, pValue, left:items[i].label, right:items[j].label, raw:matrix[i][j].raw, n:matrix[i][j].count, pMethod:matrix[i][j].pMethod, exactPValue:matrix[i][j].exactPValue, hasTies:matrix[i][j].hasTies });
        }
      }
    }
    const significanceCorrection = ['bh','by','holm','none'].includes(String(settings.significanceCorrection || '').toLowerCase())
      ? String(settings.significanceCorrection).toLowerCase()
      : 'bh';
    const pairResults = pairCells.map(entry => ({
      left:entry.left,
      right:entry.right,
      raw:entry.raw,
      n:entry.n,
      rawPValue:entry.pValue,
      pMethod:entry.pMethod || null,
      exactPValue:entry.exactPValue === true,
      hasTies:entry.hasTies === true
    }));
    const adjustedPairResults = adjustHeatmapPairResults(
      pairResults,
      inferenceEnabled ? significanceCorrection : 'none'
    );
    const adjustedPairValues = adjustedPairResults.map(entry => toNumericPValue(entry.adjustedPValue));
    pairCells.forEach((entry, idx) => {
      const candidate = Number.isFinite(entry.pValue) ? toNumericPValue(adjustedPairValues[idx]) : NaN;
      const adjustedPValue = Number.isFinite(candidate) && candidate >= 0 && candidate <= 1 ? candidate : null;
      matrix[entry.i][entry.j].adjustedPValue = adjustedPValue;
      matrix[entry.j][entry.i].adjustedPValue = adjustedPValue;
    });

    const clusterConfig = axis === 'columns' ? settings.clustering.columns : settings.clustering.rows;
    const positionByIndex = new Map(items.map((item, idx) => [item.index, idx]));
    const clusterState = clusterConfig.enabled && items.length > 1
      ? resolveCluster(items, clusterConfig.metric, settings.clustering.linkage, drawToken, 'correlation', asyncState)
      : { result: null, promise: null };

    const renderWithCluster = (clusterResult) => {
      if(clusterResult?.error){
        return completeHeatmapEmptyAnalysis(settings, drawToken, asyncState, renderSession, {
          context: viewContext, message: clusterResult.error, reason: 'heatmap-correlation-view-clear-invalid-clustering'
        });
      }
      const resolvedCluster = clusterResult || null;
      const orderPositions = resolvedCluster
        ? resolvedCluster.order.map(idx => positionByIndex.get(idx)).filter(idx => idx !== undefined)
        : items.map((_, idx) => idx);
      const orderedRowLabels = orderPositions.map(pos => items[pos].label);
      const axisMeta=axis==='columns'?processed.columnMeta:processed.rowMeta;
      const roleKeys=orderPositions.map(pos=>axisMeta[pos]?.roleFontKey);
      const roleFontKey=Shared.linkedDatasets?.groupedCorrelationFontKey;
      const orderedEntries = orderPositions.map(rowPos => orderPositions.map(colPos => {
        const entry = matrix[rowPos][colPos];
        if(!entry){
          return { raw: NaN, count: 0, pValue: NaN };
        }
        return { raw: entry.raw, count: entry.count, pValue: entry.pValue, adjustedPValue: entry.adjustedPValue, pMethod:entry.pMethod, exactPValue:entry.exactPValue, hasTies:entry.hasTies };
      }));
      const showRowDendrogram = !!(resolvedCluster && clusterConfig.showDendrogram);
      const showColumnDendrogram = showRowDendrogram;
      const model = {
        type: 'correlation',
        significanceCorrection,
        orderedRowLabels,
        orderedColumnLabels: orderedRowLabels,
        ...(roleKeys.every(Boolean) && roleFontKey ? {
          rowLabelKeys:roleKeys.map(key=>roleFontKey(key,'row')),
          columnLabelKeys:roleKeys.map(key=>roleFontKey(key,'column'))
        } : {}),
        cells: orderedEntries,
        rowOrder: orderPositions.map(pos => items[pos].index),
        columnOrder: orderPositions.map(pos => items[pos].index),
        rowClustering: resolvedCluster,
        columnClustering: resolvedCluster,
        showRowDendrogram,
        showColumnDendrogram
      };
      const viewOptions = extractViewOptions(settings);
      const renderResult = renderModelWithView(model, viewOptions, renderSession, asyncState || {});
      return settleHeatmapRenderCommit(renderResult, () => {
        if(!isHeatmapDrawCurrent(drawToken, asyncState)){
          return false;
        }
        syncHeatmapCorrelationMatrixDataView(model, settings, {
          context: viewContext,
          reason: 'heatmap-correlation-view-sync'
        });
        updateStats({
          type: 'correlation',
          itemCount: items.length,
          pairCount,
          method: settings.correlationMethod,
          useAbs: settings.useAbsolute,
          decimals: settings.decimals,
          strongest,
          mostNegative: settings.useAbsolute ? null : mostNegative,
          showSignificance: !!settings.showSignificance,
          computeInference: !!settings.computeInference,
          correlationConfidenceLevel: settings.correlationConfidenceLevel,
          excludeIncompleteRows: !!settings.excludeIncompleteRows,
          significanceCorrection,
          inferenceLevel: settings.inferenceLevel,
          testedPairCount: getHeatmapComputablePairResultIndexes(adjustedPairResults).length,
          inferencePairCount: inferenceEnabled && settings.correlationMethod !== 'uncentered' ? pairCells.length : 0,
          unavailablePValueCount: inferenceEnabled && settings.correlationMethod !== 'uncentered'             ? Math.max(0, pairCells.length - getHeatmapComputablePairResultIndexes(adjustedPairResults).length)
            : 0,
          pairResults: adjustedPairResults,
          rowClusterLabel: resolvedCluster && clusterConfig.enabled
            ? `${clusterConfig.metric} (${settings.clustering.linkage})`
            : null,
          columnClusterLabel: resolvedCluster && clusterConfig.enabled
            ? `${clusterConfig.metric} (${settings.clustering.linkage})`
            : null,
          rowDendrogram: showRowDendrogram,
          columnDendrogram: showColumnDendrogram
        }, { scheduleFigureSummary: false });
        return true;
      });
    };

    if(clusterState.promise){
      return clusterState.promise.then((clusterResult) => {
        if(!clusterResult || !isHeatmapDrawCurrent(drawToken, asyncState)){
          return;
        }
        return renderWithCluster(clusterResult);
      });
    }

    return renderWithCluster(clusterResultOrError(clusterState));
  }

  function renderValuesHeatmap(processed, settings, drawToken, asyncState = null){
    const renderSession = getHeatmapSession(asyncState?.meta?.tabId || getHeatmapProjectionTabId() || null, asyncState?.meta || {}, { create: false }) || getActiveHeatmapSessionForState();
    const viewContext = resolveHeatmapViewContext();
    // A user-selected clustering mode must be validated too. Never construct
    // quadratic distance matrices just because a checkbox was restored.
    for(const [enabled, count, title] of [
      [settings.clustering.rows.enabled, processed.rowLabels.length, 'Row clustering'],
      [settings.clustering.columns.enabled, processed.columnLabels.length, 'Column clustering']
    ]){
      if(!enabled){ continue; }
      const workload = resolveHeatmapPairwiseWorkload(count, title);
      if(!workload.ok){
        return completeHeatmapEmptyAnalysis(settings, drawToken, asyncState, renderSession, {
          context: viewContext, message: workload.message, reason: 'heatmap-correlation-view-clear-workload'
        });
      }
    }
    const rowItems = buildAxisItems(processed.matrix, processed.rowLabels, 'rows');
    const columnItems = buildAxisItems(processed.matrix, processed.columnLabels, 'columns');
    const rowPositionByIndex = new Map(rowItems.map((item, idx) => [item.index, idx]));
    const columnPositionByIndex = new Map(columnItems.map((item, idx) => [item.index, idx]));
    const rowClusterState = settings.clustering.rows.enabled && rowItems.length > 1
      ? resolveCluster(rowItems, settings.clustering.rows.metric, settings.clustering.linkage, drawToken, 'rows', asyncState)
      : { result: null, promise: null };
    const columnClusterState = settings.clustering.columns.enabled && columnItems.length > 1
      ? resolveCluster(columnItems, settings.clustering.columns.metric, settings.clustering.linkage, drawToken, 'columns', asyncState)
      : { result: null, promise: null };

    const renderWithClusters = (rowCluster, columnCluster) => {
      const clusterError = rowCluster?.error || columnCluster?.error;
      if(clusterError){
        return completeHeatmapEmptyAnalysis(settings, drawToken, asyncState, renderSession, {
          context: viewContext, message: clusterError, reason: 'heatmap-correlation-view-clear-invalid-clustering'
        });
      }
      const resolvedRow = rowCluster || null;
      const resolvedColumn = columnCluster || null;
      const rowOrderPositions = resolvedRow
        ? resolvedRow.order.map(idx => rowPositionByIndex.get(idx)).filter(idx => idx !== undefined)
        : rowItems.map((_, idx) => idx);
      const columnOrderPositions = resolvedColumn
        ? resolvedColumn.order.map(idx => columnPositionByIndex.get(idx)).filter(idx => idx !== undefined)
        : columnItems.map((_, idx) => idx);
      const orderedRowLabels = rowOrderPositions.map(pos => processed.rowLabels[pos]);
      const orderedColumnLabels = columnOrderPositions.map(pos => processed.columnLabels[pos]);
      const orderedMatrix = rowOrderPositions.map(rowPos => columnOrderPositions.map(colPos => processed.matrix[rowPos][colPos]));
      const orderedCells = orderedMatrix.map(row => row.map(value => ({ value })));
      const min = processed.stats.min;
      const max = processed.stats.max;
      const resolvedValueScale = resolveHeatmapValueScaleStats(processed.stats, settings.valueScale, settings.palette);
      // `resolvedValueScale` belongs to the candidate model. Publish it only
      // from renderModelWithView() after the owner-visible render has committed;
      // a cancelled draw must leave every model-derived cache field describing
      // the still-displayed model.
      const showRowDendrogram = !!(resolvedRow && settings.clustering.rows.showDendrogram);
      const showColumnDendrogram = !!(resolvedColumn && settings.clustering.columns.showDendrogram);
      const model = {
        type: 'values',
        orderedRowLabels,
        orderedColumnLabels,
        ...(processed.rowMeta.some(meta=>meta.roleFontKey) ? {rowLabelKeys:rowOrderPositions.map(pos=>processed.rowMeta[pos].roleFontKey)} : {}),
        ...(processed.columnMeta.some(meta=>meta.roleFontKey) ? {columnLabelKeys:columnOrderPositions.map(pos=>processed.columnMeta[pos].roleFontKey)} : {}),
        cells: orderedCells,
        rowOrder: rowOrderPositions.map(pos => rowItems[pos].index),
        columnOrder: columnOrderPositions.map(pos => columnItems[pos].index),
        rowClustering: resolvedRow,
        columnClustering: resolvedColumn,
        showRowDendrogram,
        showColumnDendrogram,
        valueStats: { min, max, stats: processed.stats, scale: resolvedValueScale },
        adjustmentSummary: processed.adjustmentSummary
      };
      const viewOptions = extractViewOptions(settings);
      const renderResult = renderModelWithView(model, viewOptions, renderSession, asyncState || {});
      return settleHeatmapRenderCommit(renderResult, () => {
        if(!isHeatmapDrawCurrent(drawToken, asyncState)){
          return false;
        }
        syncHeatmapCorrelationMatrixDataView(null, settings, {
          context: viewContext,
          reason: 'heatmap-correlation-view-clear-values'
        });
        updateStats({
          type: 'values',
          rowCount: orderedRowLabels.length,
          columnCount: orderedColumnLabels.length,
          min,
          max,
          mean: processed.stats.mean,
          decimals: settings.decimals,
          finiteCount: processed.stats.finiteCount,
          scaleMin: resolvedValueScale.min,
          scaleMax: resolvedValueScale.max,
          scaleCustomized: resolvedValueScale.customized,
          rowsFiltered: processed.stats.rowsFiltered,
          columnsRemoved: processed.stats.columnsRemoved,
          logApplied: processed.stats.logApplied,
          rowClusterLabel: resolvedRow && settings.clustering.rows.enabled
            ? `${settings.clustering.rows.metric} (${settings.clustering.linkage})`
            : null,
          columnClusterLabel: resolvedColumn && settings.clustering.columns.enabled
            ? `${settings.clustering.columns.metric} (${settings.clustering.linkage})`
            : null,
          rowDendrogram: showRowDendrogram,
          columnDendrogram: showColumnDendrogram,
          adjustments: processed.adjustmentSummary
        }, { scheduleFigureSummary: false });
        return true;
      });
    };

    if(rowClusterState.promise || columnClusterState.promise){
      const rowPromise = rowClusterState.promise || Promise.resolve(clusterResultOrError(rowClusterState));
      const columnPromise = columnClusterState.promise || Promise.resolve(clusterResultOrError(columnClusterState));
      return Promise.all([rowPromise, columnPromise]).then(([rowCluster, columnCluster]) => {
        if(!isHeatmapDrawCurrent(drawToken, asyncState)){
          debugLog('Debug: heatmap cluster worker results ignored', { reason: 'stale-draw' });
          return;
        }
        return renderWithClusters(rowCluster, columnCluster);
      });
    }

    return renderWithClusters(clusterResultOrError(rowClusterState),clusterResultOrError(columnClusterState));
  }

  function createCorrelationColorScale(viewOptions){
    if(!viewOptions) return null;
    const tickCount=viewOptions.matrixAppearance?.colorBarTickCount;
    const ramp = heatmapScaleModel.createHeatmapCorrelationRamp(viewOptions.palette, viewOptions.useAbsolute,tickCount);
    const values = viewOptions.useAbsolute ? [0, 0.25, 0.5, 0.75, 1] : [-1, -0.5, 0, 0.5, 1];
    const ticks=ramp.legendTicks
      ? ramp.legendTicks().map(tick=>({value:tick.value,label:chartStyle.formatScientific(tick.value,{
        maxDecimals:Math.max(viewOptions.decimals??2,tick.minimumDecimals||0)
      })}))
      : values.map(value=>({value,label:chartStyle.formatScientific(value,{maxDecimals:viewOptions.decimals??2})}));
    return {...ramp,ticks};
  }

  function createValueColorScale(stats, palette, decimals, legendTickCount=null){
    if(!stats) return null;
    const source = palette?.version === 1 && Object.hasOwn(stats, 'autoMin')
      ? { min: stats.autoMin, max: stats.autoMax } : stats;
    const ramp = heatmapScaleModel.createHeatmapValueRamp(source, palette, legendTickCount);
    const { domainMin: min, domainMax: max } = ramp.domain;
    if(ramp.legendTicks){
      const ticks = ramp.legendTicks().map(tick => {
        const {value}=tick;
        const minimumDecimals=Number.isInteger(tick.minimumDecimals)?tick.minimumDecimals:0;
        const maxDecimals=Math.max(decimals??2,minimumDecimals);
        let label=chartStyle.formatScientific(value,{maxDecimals});
        if(minimumDecimals&&value!==0&&Number.isInteger(value)&&!/[.×e]/i.test(label)){
          label+=`.${'0'.repeat(minimumDecimals)}`;
        }
        return {value,label};
      });
      return { ...ramp, ticks };
    }
    const ticks = [];
    if(Number.isFinite(min) && Number.isFinite(max)){
      const count = palette?.valueRamp && min === max ? 1 : 5;
      for(let i = 0; i < count; i += 1){
        const value = count === 1 ? min : min + (max - min) * (i / 4);
        ticks.push({ value, label: chartStyle.formatScientific(value, { maxDecimals: decimals ?? 2 }) });
      }
    }
    return { ...ramp, ticks };
  }

  function getHeatmapDecisionMarker(viewOptions, pValue){
    const method = viewOptions.significanceCorrection || 'none';
    const spec = Shared.statsInference.createDecisionSpec({
      method, level: viewOptions.inferenceLevel,
      valueKind: method === 'none' ? 'raw-p' : 'adjusted-p'
    });
    const mode = viewOptions.significanceDisplay === 'stars' ? 'stars' : 'decision';
    const token = Shared.statsInference.formatSignificanceToken(pValue, spec, mode);
    // Heatmap intentionally annotates only discoveries/significant cells.
    // Keep its compact discovery marker and share the graded-star policy.
    return token === 'Discovery' ? 'D' : token;
  }

  function formatHeatmapCorrelationCellText(cell, viewOptions){
    if(!viewOptions){
      return '';
    }
    const value = cell?.value;
      const pValue = toNumericPValue(cell?.pValue);
      const adjustedPValue = toNumericPValue(cell?.adjustedPValue);
    const effectivePValue = viewOptions.significanceCorrection === 'none' ? pValue : adjustedPValue;
    const showValues = !!viewOptions.showValues;
    const showSignificance = !!viewOptions.showSignificance;
    const inferenceLevel = Number(viewOptions.inferenceLevel);
    const significant = showSignificance
      && Number.isFinite(effectivePValue)
      && effectivePValue >= 0
      && effectivePValue <= 1
      && Number.isFinite(inferenceLevel)
      && effectivePValue <= inferenceLevel;
    if(showValues && Number.isFinite(value)){
      const base = value.toFixed(viewOptions.decimals ?? 2);
      return significant ? `${base} ${getHeatmapDecisionMarker(viewOptions, effectivePValue)}` : base;
    }
    if(!showSignificance || !significant){
      return '';
    }
    if(viewOptions.significanceDisplay === 'pvalue'){
      return formatHeatmapPValue(effectivePValue);
    }
    return getHeatmapDecisionMarker(viewOptions, effectivePValue);
  }

  function buildDrawPayloadFromModel(model, viewOptions){
    if(!model || !viewOptions){
      return null;
    }
    if(model.type === 'correlation'){
      const colorScale = createCorrelationColorScale(viewOptions);
      const orderedCells = model.cells.map((row, rowIndex) => row.map((cell, columnIndex) => {
        const raw = cell?.raw;
        const count = Number(cell?.count);
        const pValue = toNumericPValue(cell?.pValue);
        const adjustedPValue = toNumericPValue(cell?.adjustedPValue);
        const effectivePValue = viewOptions.significanceCorrection === 'none' ? pValue : adjustedPValue;
        const isFdrCorrection = ['bh','by'].includes(viewOptions.significanceCorrection);
        const significanceLabel = viewOptions.significanceCorrection === 'none'
          ? 'p'
          : (isFdrCorrection ? `${String(viewOptions.significanceCorrection).toUpperCase()}-adjusted p` : 'Holm-adjusted p');
        const displayValue = Number.isFinite(raw)
          ? (viewOptions.useAbsolute ? Math.abs(raw) : raw)
          : NaN;
        const fill = colorScale.colorForValue(raw);
        const baseLabel = `${model.orderedRowLabels[rowIndex]} vs ${model.orderedColumnLabels[columnIndex]}`;
        const parts = [`${baseLabel}: ${Number.isFinite(displayValue) ? displayValue.toFixed(viewOptions.decimals ?? 2) : 'n/a'}`];
        if(Number.isFinite(count)){
          parts.push(`(n = ${count})`);
        }
        if(viewOptions.showSignificance && Number.isFinite(pValue) && pValue >= 0 && pValue <= 1){
          const thresholdLabel = formatHeatmapInferenceLevelLabel(viewOptions.inferenceLevel);
          const hasEffectivePValue = Number.isFinite(effectivePValue) && effectivePValue >= 0 && effectivePValue <= 1;
          const effectiveExpression = hasEffectivePValue
            ? formatHeatmapPExpression(effectivePValue, { label: significanceLabel })
            : `${significanceLabel} = n/a`;
          const criterionText = isFdrCorrection ? 'target FDR' : 'α';
          const decisionText = hasEffectivePValue
            ? (isFdrCorrection
              ? (effectivePValue <= viewOptions.inferenceLevel ? 'discovery' : 'no discovery')
              : (effectivePValue <= viewOptions.inferenceLevel ? 'significant' : 'not significant'))
            : null;
          parts.push(`(${formatHeatmapPExpression(pValue, { label: 'raw p' })}, ${effectiveExpression}${decisionText ? `, ${decisionText} at ${criterionText} = ${thresholdLabel}` : ''})`);
        }
        return {
          fill,
          value: displayValue,
          pValue: viewOptions.showSignificance ? pValue : NaN,
          adjustedPValue: viewOptions.showSignificance ? adjustedPValue : NaN,
          displayText: formatHeatmapCorrelationCellText({ value: displayValue, pValue, adjustedPValue }, viewOptions),
          title: parts.join(' ')
        };
      }));
      return {
        modelType: 'correlation',
        orderedRowLabels: model.orderedRowLabels,
        orderedColumnLabels: model.orderedColumnLabels,
        rowLabelKeys: model.rowLabelKeys,
        columnLabelKeys: model.columnLabelKeys,
        orderedCells,
        rowOrder: model.rowOrder,
        columnOrder: model.columnOrder,
        rowClustering: model.rowClustering,
        columnClustering: model.columnClustering,
        showRowDendrogram: model.showRowDendrogram,
        showColumnDendrogram: model.showColumnDendrogram,
        maskLower: !!viewOptions.maskLower,
        cellSize: viewOptions.cellSize,
        matrixExtentPt: viewOptions.matrixExtentPt,
        matrixAppearance: viewOptions.matrixAppearance,
        fontSize: viewOptions.fontSize,
        showValues: viewOptions.showValues,
        decimals: viewOptions.decimals,
        colorScale,
        legendHeightMode: viewOptions.legendHeightMode,
        correlationMethod: viewOptions.correlationMethod,
        view: viewOptions.view
      };
    }
    if(model.type === 'values'){
      const scaleStats = resolveHeatmapModelValueScale(model, viewOptions) || model.valueStats?.scale || model.valueStats?.stats || {};
      const colorScale = createValueColorScale(scaleStats, viewOptions.palette, viewOptions.decimals,
        viewOptions.matrixAppearance?.colorBarTickCount);
      const orderedCells = model.cells.map((row, rowIndex) => row.map((cell, columnIndex) => {
        const value = cell?.value;
        const fill = colorScale.colorForValue(value);
        const title = `${model.orderedRowLabels[rowIndex]} vs ${model.orderedColumnLabels[columnIndex]}: ${Number.isFinite(value) ? value.toFixed(viewOptions.decimals ?? 2) : 'n/a'}`;
        return {
          fill,
          value,
          displayText: viewOptions.showValues && Number.isFinite(value) ? value.toFixed(viewOptions.decimals ?? 2) : '',
          title
        };
      }));
      return {
        modelType: 'values',
        orderedRowLabels: model.orderedRowLabels,
        orderedColumnLabels: model.orderedColumnLabels,
        rowLabelKeys: model.rowLabelKeys,
        columnLabelKeys: model.columnLabelKeys,
        orderedCells,
        rowOrder: model.rowOrder,
        columnOrder: model.columnOrder,
        rowClustering: model.rowClustering,
        columnClustering: model.columnClustering,
        showRowDendrogram: model.showRowDendrogram,
        showColumnDendrogram: model.showColumnDendrogram,
        maskLower: false,
        cellSize: viewOptions.cellSize,
        matrixExtentPt: viewOptions.matrixExtentPt,
        matrixAppearance: viewOptions.matrixAppearance,
        fontSize: viewOptions.fontSize,
        showValues: viewOptions.showValues,
        decimals: viewOptions.decimals,
        colorScale,
        legendHeightMode: viewOptions.legendHeightMode,
        resolvedValueScale: scaleStats,
        view: viewOptions.view
      };
    }
    return null;
  }

  function renderModelWithView(model, viewOptions, session = null, renderContext = {}){
    const renderSession = session || getActiveHeatmapSessionForState();
    const lifecycleMeta = renderContext?.meta && typeof renderContext.meta === 'object'
      ? renderContext.meta
      : (renderContext && typeof renderContext === 'object' ? renderContext : {});
    const execution = renderContext?.execution || null;
    if(!isHeatmapSessionActiveForModuleState(renderSession)) return false;
    const drawToken = lifecycleMeta.drawToken ?? getHeatmapDrawRuntime(renderSession, { seedFromActive: false })?.token;
    const canCommit = () => isHeatmapSessionActiveForModuleState(renderSession)
      && isHeatmapDrawCurrent(drawToken, renderContext);
    if(model?.type === 'correlation'){
      const correctedModel = applyHeatmapCorrelationCorrection(model, viewOptions?.significanceCorrection);
      if(correctedModel !== model){
        model.cells = correctedModel.cells;
        model.significanceCorrection = correctedModel.significanceCorrection;
      }
    }
    const payload = buildDrawPayloadFromModel(model, viewOptions);
    if(!payload){
      debugLog('Debug: heatmap renderModelWithView skipped - missing payload');
      return false;
    }
    const renderTabId = renderSession?.tabId || lifecycleMeta?.tabId || null;
    const isGraphHidden = () => Shared.componentLifecycle?.isGraphHidden?.('heatmap', {
      tabId: renderTabId
    }) === true;
    const commit = () => {
      if(!canCommit()){
        return false;
      }
      if(!isGraphHidden()){
        drawHeatmap({
          ...payload,
          drawSession: renderSession
        });
      }
      if(!canCommit()){
        return false;
      }
      updateHeatmapRenderRuntime(renderSession, runtime => {
        runtime.lastRenderModel = model;
        runtime.lastViewOptions = viewOptions;
        // Publish the scale from this render, not the mirror of the previous owner cache.
        runtime.lastResolvedValueScale = cloneSimple(payload.resolvedValueScale ?? null) || null;
        runtime.lastDataShape = cloneSimple(state.lastDataShape) || { rows: 0, cols: 0 };
        runtime.lastAutoDrawEvaluation = cloneSimple(state.lastAutoDrawEvaluation) || null;
        runtime.textAspectMetrics = cloneSimple(state.textAspectMetrics) || null;
        runtime.dataSignature = typeof lifecycleMeta?.dataSignature === 'string'
          ? lifecycleMeta.dataSignature
          : runtime.dataSignature || null;
        runtime.settingsSignature = typeof lifecycleMeta?.settingsSignature === 'string'
          ? lifecycleMeta.settingsSignature
          : createHeatmapSettingsSignature(viewOptions || {});
      }, { seedFromActive: true });
      syncHeatmapPaletteInputs(resolveHeatmapRoot(renderSession?.tabId || null), renderSession);
      return true;
    };
    if(!execution){
      return commit();
    }
    return Promise.resolve()
      .then(() => execution.checkpoint?.())
      .then(() => commit())
      .catch(err => {
        if(execution.signal?.aborted || !canCommit()){
          debugLog('Debug: heatmap render commit cancelled', {
            tabId: renderSession?.tabId || null,
            message: err?.message || String(err)
          });
          return false;
        }
        throw err;
      });
  }

  function refreshStatsForView(viewOptions, session = null){
    const targetSession = session || getActiveHeatmapSessionForState();
    const results = createDefaultHeatmapResultsState(targetSession?.results || {
      stats: state.lastStats,
      statsPanelModel: state.statsPanelModel
    });
    if(!results.stats){
      return;
    }
    const renderRuntime = getHeatmapRenderRuntime(targetSession, { seedFromActive: !targetSession });
    const stats = { ...results.stats };
    stats.decimals = viewOptions?.decimals ?? stats.decimals;
    if(stats.type === 'correlation'){
      stats.useAbs = !!viewOptions?.useAbsolute;
      stats.showSignificance = !!viewOptions?.showSignificance;
      stats.computeInference = !!viewOptions?.computeInference;
      stats.correlationConfidenceLevel = viewOptions?.correlationConfidenceLevel ?? 95;
      stats.excludeIncompleteRows = !!viewOptions?.excludeIncompleteRows;
      const inferenceEnabled = stats.showSignificance || stats.computeInference;
      if(!inferenceEnabled){
        stats.testedPairCount = 0;
        stats.inferencePairCount = 0;
        stats.unavailablePValueCount = 0;
        stats.pairResults = [];
      }
      stats.significanceCorrection = ['bh', 'by', 'holm', 'none'].includes(String(viewOptions?.significanceCorrection || '').toLowerCase())
        ? String(viewOptions.significanceCorrection).toLowerCase()
        : 'bh';
      stats.inferenceLevel = viewOptions?.inferenceLevel;
      if(inferenceEnabled){
        stats.pairResults = adjustHeatmapPairResults(stats.pairResults, stats.significanceCorrection);
        stats.testedPairCount = getHeatmapComputablePairResultIndexes(stats.pairResults).length;
        stats.inferencePairCount = stats.method === 'uncentered' ? 0 : stats.pairResults.length;
        stats.unavailablePValueCount = Math.max(0, stats.inferencePairCount - stats.testedPairCount);
      }
      state.lastResolvedValueScale = null;
      updateHeatmapRenderRuntime(targetSession, runtime => {
        runtime.lastResolvedValueScale = null;
      }, { seedFromActive: true });
      syncHeatmapPaletteInputs(resolveHeatmapRoot());
    }
    if(stats.type === 'values'){
      const resolvedScale = resolveHeatmapModelValueScale(renderRuntime?.lastRenderModel || getHeatmapActiveRenderModel(targetSession), viewOptions);
      state.lastResolvedValueScale = resolvedScale;
      updateHeatmapRenderRuntime(targetSession, runtime => {
        runtime.lastResolvedValueScale = cloneSimple(resolvedScale) || null;
      }, { seedFromActive: true });
      stats.scaleMin = resolvedScale?.min;
      stats.scaleMax = resolvedScale?.max;
      stats.scaleCustomized = !!resolvedScale?.customized;
      syncHeatmapPaletteInputs(resolveHeatmapRoot());
    }
    updateStats(stats);
  }

  function prepareHeatmapOwnerDrawProjection(tabId, options = {}){
    const ownerTabId = String(tabId || '').trim();
    if(!ownerTabId){
      return null;
    }
    const session = getHeatmapSession(ownerTabId, {
      ...(options || {}),
      tabId: ownerTabId,
      reason: options.reason || 'heatmap-owner-draw-session'
    }, { create: false });
    const root = Shared.workspaceTabs?.getMountedRoot?.(ownerTabId, 'heatmap') || session?.root || null;
    if(!session || !isHeatmapOwnerContextCurrent(session, root, options)){
      debugLog('Debug: heatmap owner draw rejected', {
        tabId: ownerTabId,
        hasSession: !!session,
        hasRoot: !!root,
        reason: options.reason || null
      });
      return null;
    }

    const projectionCurrent = projectedHeatmapSession === session
      && state.root === root
      && String(heatmap.__boundTabId || '') === ownerTabId;
    if(!projectionCurrent){
      bindHeatmapSessionForTab(ownerTabId, {
        ...(options || {}),
        root,
        reason: options.reason || 'heatmap-owner-draw-bind'
      });
      bindHeatmapDomProjectionForSession(session, root, { syncUi: false });
      applyHeatmapSessionStateToActive(session, { syncUi: true, skipExportRefresh: true });
    }

    if(!heatmapHotBelongsToSession(session.managers?.hot, session) && typeof state.ensureHotForActiveTab === 'function'){
      const ownerHot = state.ensureHotForActiveTab();
      if(ownerHot && heatmapHotBelongsToSession(ownerHot, session)){
        session.managers.hot = ownerHot;
      }
    }
    if(heatmapHotBelongsToSession(session.managers?.hot, session)){
      state.hot = session.managers.hot;
    }
    syncHeatmapSessionManagersFromActive(session);
    syncHeatmapSessionRefsFromActive(session);
    debugLog('Debug: heatmap owner draw projection ready', {
      tabId: ownerTabId,
      projectionRebound: !projectionCurrent,
      hasHot: !!session.managers?.hot,
      hasSvg: !!session.refs?.svg,
      reason: options.reason || null
    });
    return { session, root };
  }

  function publishHeatmapDrawResults(owner, receipt, source){
    if(!receipt || receipt.tab.id !== owner.tabId) return false;
    const started=nowMs();
    const api = global.Main.session;
    const report = normalizeHeatmapStatsPanelModel(owner.results.statsPanelModel);
    const stats = owner.results.stats ? { ...owner.results.stats, statsPanelModel: report } : null;
    const renderModelCache=captureHeatmapRenderModelCache(owner);
    const prepared=nowMs();
    const accepted=api.publishDerivedTabPayload(receipt, {
      stats,
      'config.statsPanelModel': report,
      renderModelCache: renderModelCache || undefined
    }, { computedSource: source, reason: 'heatmap-draw-results-published', acceptUnchanged: true });
    recordHeatmapPerformance('publication',{cacheCaptureMs:prepared-started,publicationMs:nowMs()-prepared,accepted});
    return accepted;
  }

  function draw(options = {}){
    const requestedOptions = normalizeDrawOptions(options);
    const explicitTabId = String(requestedOptions.tabId || '').trim();
    const explicitOwnerRequested = !!explicitTabId
      && (requestedOptions.force === true || requestedOptions.forceDraw === true || requestedOptions.reason === 'workspace-draw-fallback');
    const explicitOwnerProjection = explicitOwnerRequested
      ? prepareHeatmapOwnerDrawProjection(explicitTabId, requestedOptions)
      : null;
    const explicitSession = explicitOwnerProjection?.session || null;
    const explicitRoot = explicitOwnerProjection?.root || null;
    const explicitOwnerDraw = !!explicitOwnerProjection;
    const scheduledSession = explicitOwnerDraw ? explicitSession : getActiveHeatmapSessionForState();
    const scheduledRuntime = getHeatmapDrawRuntime(scheduledSession, { seedFromActive: true });
    const deferredOptions = normalizeHeatmapQueuedDrawOptions(scheduledRuntime?.deferredOptions);
    const drawOpts = deferredOptions
      ? { ...deferredOptions, ...requestedOptions }
      : requestedOptions;
    const requestedSession = getHeatmapSessionForDrawOptions(drawOpts, {
      tabId: drawOpts.tabId || null,
      reason: drawOpts.reason || 'heatmap-draw-session',
      fallbackActive: true
    });
    if(requestedSession && !explicitOwnerDraw && !isHeatmapSessionActiveForModuleState(requestedSession)){
      updateHeatmapDrawRuntime(requestedSession, runtime => {
        runtime.deferredOptions = mergeHeatmapDrawOptionState(runtime.deferredOptions, drawOpts, {
          preservePreviousReason: 'view-only'
        });
      }, { mirrorActive: false });
      debugLog('Debug: heatmap draw deferred for inactive session', {
        tabId: requestedSession.tabId || drawOpts.tabId || null,
        reason: drawOpts.reason || null
      });
      return false;
    }
    const drawSession = bindHeatmapSessionForTab(drawOpts.tabId || getHeatmapProjectionTabId() || null, {
      ...(drawOpts || {}),
      reason: drawOpts.reason || 'heatmap-draw-session'
    }) || requestedSession || scheduledSession;
    updateHeatmapDrawRuntime(drawSession, runtime => {
      runtime.deferredOptions = null;
    });
    const perfStart = nowMs();
    let prepareEnd = perfStart;
    let renderStart = perfStart;
    let renderModelCacheReused = false;
    const finalizeDrawPerformance = (meta = {}) => {
      const effectivePrepareEnd = Number.isFinite(prepareEnd) ? prepareEnd : nowMs();
      const effectiveRenderStart = Number.isFinite(renderStart) ? renderStart : effectivePrepareEnd;
      const totalMs = nowMs() - perfStart;
      const prepareMs = Math.max(0, effectivePrepareEnd - perfStart);
      const renderMs = Math.max(0, totalMs - Math.max(0, effectiveRenderStart - perfStart));
      recordHeatmapPerformance('draw', {
        totalMs,
        prepareMs,
        renderMs,
        renderImpact: resolveHeatmapRenderImpact(drawOpts),
        viewOnly: isHeatmapPresentationDraw(drawOpts),
        reason: drawOpts.reason || null,
        status: meta.status || 'complete',
        view: meta.view || null,
        rows: Number.isFinite(meta.rows) ? meta.rows : undefined,
        cols: Number.isFinite(meta.cols) ? meta.cols : undefined,
        renderModelCacheReused,
        error: meta.error || null
      });
    };
    try{
      const ownerRoot = drawSession?.root || explicitRoot || state.root || null;
      const ownerSvg = heatmapNodeBelongsToRoot(drawSession?.refs?.svg, ownerRoot)
        ? drawSession.refs.svg
        : ownerRoot?.querySelector?.('#heatmapSvg') || null;
      const ownerHot = heatmapHotBelongsToSession(drawSession?.managers?.hot, drawSession)
        ? drawSession.managers.hot
        : (heatmapHotBelongsToSession(state.hot, drawSession) ? state.hot : null);
      if(!ownerHot || !ownerSvg){
        debugLog('Debug: heatmap draw skipped - missing owner hot or svg', {
          tabId: drawSession?.tabId || null,
          hasHot: !!ownerHot,
          hasSvg: !!ownerSvg,
          reason: drawOpts.reason || null
        });
        finalizeDrawPerformance({ status: 'skipped', error: 'missing-owner-hot-or-svg' });
        return false;
      }
      state.hot = ownerHot;
      state.svg = ownerSvg;
      if(!explicitOwnerDraw && isHeatmapWorkspaceHidden()){
        const pending = queueHeatmapDeferredDraw(drawOpts);
        debugLog('Debug: heatmap draw skipped while hidden', {
          reason: pending?.reason || drawOpts.reason || null,
          renderImpact: resolveHeatmapRenderImpact(pending || drawOpts),
          viewOnly: isHeatmapPresentationDraw(pending || drawOpts),
          force: !!pending?.force
        });
        finalizeDrawPerformance({ status: 'skipped', error: 'workspace-hidden' });
        return false;
      }
      const drawGraphHidden = Shared.componentLifecycle?.isGraphHidden?.('heatmap', {
        tabId: drawSession?.tabId || drawOpts.tabId || null
      }) === true;
      if(!drawGraphHidden){
        if(state.emptyPlotNoticeEl && state.emptyPlotNoticeEl.parentNode){
          state.emptyPlotNoticeEl.parentNode.removeChild(state.emptyPlotNoticeEl);
        }
        state.emptyPlotNoticeEl = null;
        if(state.svg?.style){
          state.svg.style.display = '';
        }
      }
      const drawRuntime = updateHeatmapDrawRuntime(drawSession, runtime => {
        runtime.token = (Number(runtime.token) || 0) + 1;
      }, { seedFromActive: true });
      const drawToken = Number(drawRuntime?.token) || Number(state.drawToken) || 0;
      let drawAsyncState = null;
      const drawTabId = drawOpts.tabId || drawSession?.tabId || getHeatmapProjectionTabId() || null;
      if(drawTabId && Shared.componentLifecycle?.createAsyncScope){
        try{
          const scope = heatmap.__drawAsyncScope || Shared.componentLifecycle.createAsyncScope('heatmap-draw');
          heatmap.__drawAsyncScope = scope;
          drawAsyncState = {
            scope,
            meta: scope.nextToken({
              componentKey: 'heatmap',
              tabId: drawTabId,
              reason: drawOpts.reason || 'heatmap-draw',
              sessionGeneration: drawSession?.updatedAt || null,
              drawToken
            })
          };
        }catch(err){
          drawAsyncState = null;
          debugLog('Debug: heatmap draw async lifecycle scope unavailable', {
            tabId: drawTabId,
            message: err?.message || String(err)
          });
        }
      }
      const drawExecution = Shared.jobs?.createExecutionContext?.({
        component: 'heatmap',
        tabId: drawTabId,
        kind: 'graph',
        budgetMs: 8
      }) || null;
      if(drawExecution){
        if(!drawAsyncState){
          drawAsyncState = {
            scope: null,
            meta: {
              componentKey: 'heatmap',
              tabId: drawTabId,
              reason: drawOpts.reason || 'heatmap-draw',
              sessionGeneration: drawSession?.updatedAt || null,
              drawToken
            }
          };
        }
        drawAsyncState.execution = drawExecution;
      }
      const settings = resolveHeatmapEffectiveSettings(collectSettings(drawSession));
      const publicationOwner = global.Main?.session?.captureDerivedPublicationOwner?.(drawTabId);
      const sourceContext = resolveHeatmapViewContext(ownerHot);
      const computedSource = { manager: sourceContext.manager, viewId: sourceContext.sourceViewId,
        revision: sourceContext.sourceRevision };
      const publishResults = () => isHeatmapDrawCurrent(drawToken, drawAsyncState)
        && publishHeatmapDrawResults(drawSession, publicationOwner, computedSource);
      const renderRuntime = getHeatmapRenderRuntime(drawSession, { seedFromActive: false });
      const cachedRenderModel = renderRuntime?.lastRenderModel || getHeatmapActiveRenderModel(drawSession);
      const viewMatches = (cachedRenderModel?.type === 'values' && settings.view === 'values')
        || (cachedRenderModel?.type === 'correlation' && settings.view.startsWith('corr'));
      if(isHeatmapPresentationDraw(drawOpts) && cachedRenderModel && viewMatches
        && !ownerHot.__heatmapDataViewsManager?.hasPendingComputedSelection()){
          const viewOptions = extractViewOptions(settings);
          const applied = renderModelWithView(cachedRenderModel, viewOptions, drawSession, {
            settingsSignature: createHeatmapSettingsSignature(settings)
          });
          if(applied){
            syncHeatmapCorrelationMatrixDataView(
              settings.view.startsWith('corr') ? cachedRenderModel : null,
              settings,
              {
                context: resolveHeatmapViewContext(),
                reason: 'heatmap-correlation-view-sync-view-only'
              }
            );
            refreshStatsForView(viewOptions, drawSession);
            publishResults();
            prepareEnd = nowMs();
            debugLog('Debug: heatmap view-only redraw applied', { reason: drawOpts.reason });
            finalizeDrawPerformance({
              status: 'complete',
              view: settings.view,
              rows: state.lastDataShape?.rows,
              cols: state.lastDataShape?.cols
            });
            return true;
        }
      }
      if(isHeatmapPresentationDraw(drawOpts)){
        debugLog('Debug: heatmap view-only redraw fallback triggered', {
          hasCachedRenderModel: !!cachedRenderModel,
          viewMatches
        });
      }
      // Always recompute correlations from the owner's current raw observations
      // and the mapped statistical settings, including after reopening a .graph.
      const processed = prepareProcessedData(settings);
      const dataSignature = createHeatmapDataSignatureFromProcessed(processed);
      const settingsSignature = createHeatmapSettingsSignature(settings);
      const canReuseRenderModel = !!cachedRenderModel
        && renderRuntime?.dataSignature === dataSignature
        && renderRuntime?.settingsSignature === settingsSignature
        && viewMatches;
      if(drawAsyncState?.meta){
        drawAsyncState.meta.dataSignature = dataSignature;
        drawAsyncState.meta.settingsSignature = settingsSignature;
        drawAsyncState.meta.sessionGeneration = drawSession?.updatedAt || null;
      }
      // Keep request identity on the draw token until a render model is actually
      // committed. The render runtime signatures are the identity of
      // `lastRenderModel`; advancing them here would let a cancelled draw make the
      // previous model appear valid for the new dataset on Retry.
      prepareEnd = nowMs();
      if(!processed.ok){
        syncHeatmapCorrelationMatrixDataView(null, settings, {
          context: resolveHeatmapViewContext(),
          reason: 'heatmap-correlation-view-clear-empty'
        });
        clearCachedRenderState();
        const reason = processed.reason;
        if(reason === 'no-data'){
          renderEmpty(Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : null, drawSession);
          updateStats(null);
        }else if(reason === 'filtered-out'){
          renderEmpty('No rows passed the current filters. Adjust your thresholds to view data.', drawSession);
          updateStats({ type: 'empty', message: 'No rows passed the current filters.' });
        }else if(reason === 'adjustment-empty'){
          renderEmpty('All columns were removed after adjustments. Check normalization and centering settings.', drawSession);
          updateStats({ type: 'empty', message: 'All columns were removed after adjustments.' });
        }
        publishResults();
        finalizeDrawPerformance({
          status: 'complete',
          view: settings.view,
          rows: state.lastDataShape?.rows,
          cols: state.lastDataShape?.cols
        });
        return true;
      }
      renderStart = nowMs();
      let renderResult;
      if(canReuseRenderModel){
        renderModelCacheReused = true;
        const viewOptions = extractViewOptions(settings);
        renderResult = settleHeatmapRenderCommit(
          renderModelWithView(cachedRenderModel, viewOptions, drawSession, drawAsyncState || {}),
          () => {
            syncHeatmapCorrelationMatrixDataView(
              settings.view.startsWith('corr') ? cachedRenderModel : null,
              settings,
              {
                context: resolveHeatmapViewContext(),
                reason: 'heatmap-correlation-view-sync-model-cache'
              }
            );
            refreshStatsForView(viewOptions, drawSession);
            return true;
          }
        );
        debugLog('Debug: heatmap render model cache reused', {
          tabId: drawSession?.tabId || null,
          dataSignature,
          settingsSignature,
          reason: drawOpts.reason || null
        });
      }else{
        renderResult = settings.view === 'values'
          ? renderValuesHeatmap(processed, settings, drawToken, drawAsyncState)
          : renderCorrelationHeatmap(processed, settings, drawToken, drawAsyncState);
      }
      if(renderResult && typeof renderResult.then === 'function'){
        return renderResult.then((value) => {
          if(!isHeatmapDrawCurrent(drawToken, drawAsyncState)){
            finalizeDrawPerformance({
              status: 'skipped',
              view: settings.view,
              rows: processed.rowCount,
              cols: processed.columnCount,
              error: 'stale-draw'
            });
            return false;
          }
          if(value === true) publishResults();
          finalizeDrawPerformance({
            status: 'complete',
            view: settings.view,
            rows: processed.rowCount,
            cols: processed.columnCount
          });
          captureHeatmapSessionStateFromActive(drawSession, { reason: drawOpts.reason || 'heatmap-async-draw-complete' });
          return value;
        }).catch((err) => {
          finalizeDrawPerformance({
            status: 'error',
            view: settings.view,
            rows: processed.rowCount,
            cols: processed.columnCount,
            error: err?.message || String(err)
          });
          throw err;
        });
      }
      if(renderResult === true) publishResults();
      finalizeDrawPerformance({
        status: 'complete',
        view: settings.view,
        rows: processed.rowCount,
        cols: processed.columnCount
      });
      captureHeatmapSessionStateFromActive(drawSession, { reason: drawOpts.reason || 'heatmap-draw-complete' });
      return renderResult;
    }catch(err){
      console.error('heatmap draw error', err);
      finalizeDrawPerformance({ status: 'error', error: err?.message || String(err) });
      throw err;
    }
  }
  function getConfig(session = null){
    const targetSession = session || getActiveHeatmapSessionForState();
    const owner=global.Main?.session?.workspaceState?.tabs?.find(tab=>tab.id===targetSession?.tabId);
    const groupedRoleIdentity=owner?.payload?.config?.groupedRoleIdentity;
    const prismDerivedResult = sourceOnlyPrismCorrelationIdentity(targetSession?.state?.prismDerivedResult);
    const controls = getHeatmapControlState(targetSession, { syncFromDom: !targetSession || isHeatmapSessionActiveForModuleState(targetSession) });
    const dendroSettings = getHeatmapDendrogramSettings(targetSession);
    return {
      view: controls.view,
      method: controls.method,
      useAbsolute: !!controls.useAbsolute,
      maskLower: !!controls.maskLower,
      clusterControlsTouched: !!targetSession?.state.clusterControlsTouched,
      clusterDefaultsAutoApplied: !!targetSession?.state.clusterDefaultsAutoApplied,
      showValues: !!controls.showValues,
      showValuesUserOverride: !!controls.showValuesUserOverride,
      showSignificance: !!controls.showSignificance,
      computeInference: !!controls.computeInference,
      correlationConfidenceLevel: controls.correlationConfidenceLevel,
      excludeIncompleteRows: !!controls.excludeIncompleteRows,
      significanceDisplay: controls.significanceDisplay,
      significanceCorrection: controls.significanceCorrection || 'bh',
      decimals: controls.decimals,
      colorScheme: getHeatmapColorScheme(targetSession),
      colors: getHeatmapPalette(targetSession),
      valueScale: targetSession?.state?.palette?.version === 1 ? null : getHeatmapValueScale(targetSession),
      legendHeightMode: getHeatmapLegendHeightMode(targetSession),
      cellSize: controls.cellSize,
      ...serializeHeatmapMatrixSettings(controls),
      yLabel: targetSession?.state?.rowAxisTitleText == null ? '' : String(targetSession.state.rowAxisTitleText),
      fontSize: controls.fontSize,
      ...(groupedRoleIdentity ? {groupedRoleIdentity:cloneSimple(groupedRoleIdentity)} : {}),
      ...(owner?.payload?.config?.matrixInputRoles==='labelled' ? {matrixInputRoles:'labelled'} : {}),
      fontStyles: exportFontStyles('heatmap', {
        tabId: targetSession?.tabId || getHeatmapProjectionTabId() || null
      }) || undefined,
      title: targetSession?.state?.titleText ?? state.titleText,
      ...(prismDerivedResult ? { prismDerivedResult } : {}),
      labelPositions: targetSession?.state?.labelPositions || state.labelPositions || null,
      dendrogram: dendroSettings,
      filters: { ...controls.filters },
      adjust: {
        logTransform: !!controls.adjust.logTransform,
        logPlusOne: !!controls.adjust.logPlusOne,
        centerRows: controls.adjust.centerRowsMode || null,
        centerColumns: controls.adjust.centerColumnsMode || null,
        normalizeRows: !!controls.adjust.normalizeRows,
        normalizeColumns: !!controls.adjust.normalizeColumns
      },
      clustering: {
        rows: { ...controls.clustering.rows },
        columns: { ...controls.clustering.columns },
        linkage: controls.clustering.linkage
      }
    };
  }

  function sourceOnlyPrismCorrelationIdentity(record){
    if(!record || record.mode !== 'analysis-result-linked-source') return null;
    return {
      sourceFormat: String(record.sourceFormat || ''),
      mode: 'analysis-result-linked-source',
      computation: 'graphitix-from-original-observations',
      analysisId: String(record.analysisId || ''),
      sourceSheetId: String(record.sourceSheetId || ''),
      graphId: String(record.graphId || ''),
      method: String(record.method || ''),
      correlationConfidenceLevel: [90, 95, 99].includes(record.correlationConfidenceLevel)
        ? record.correlationConfidenceLevel : 95,
      excludeIncompleteRows: record.excludeIncompleteRows === true
    };
  }

  function applyConfig(config, options = {}){
    if(!config) return;
    const activeSessionForConfig = options.session || getActiveHeatmapSessionForState();
    const requestedScheme = normalizeHeatmapColorScheme(
      config.colorScheme ?? getHeatmapColorScheme(activeSessionForConfig)
    );
    const compiledPayload = Shared.colorSchemes?.applyToPayload?.(
      'heatmap',
      { type: 'heatmap', config: cloneSimple(config) || {} },
      requestedScheme
    );
    const resolvedConfig = compiledPayload?.config && typeof compiledPayload.config === 'object'
      ? compiledPayload.config
      : (cloneSimple(config) || {});
    resolvedConfig.colorScheme = requestedScheme;
    // Theme compilation supplies missing defaults only. Saved colors and
    // dendrogram settings belong to the graph, including imported graphs.
    if(config.colors) resolvedConfig.colors = cloneSimple(config.colors);
    if(config.dendrogram) resolvedConfig.dendrogram = cloneSimple(config.dendrogram);
    runWithHeatmapControlSuspension(() => {
      const canUseLiveProjection = !activeSessionForConfig || isHeatmapSessionActiveForModuleState(activeSessionForConfig);
      const nextTitle = resolvedConfig.title !== undefined
        ? (resolvedConfig.title != null ? String(resolvedConfig.title) : '')
        : (activeSessionForConfig?.state?.titleText ?? state.titleText ?? 'Heatmap');
      const nextRowAxisTitle = resolvedConfig.yLabel !== undefined
        ? (resolvedConfig.yLabel != null ? String(resolvedConfig.yLabel) : '')
        : String(activeSessionForConfig?.state?.rowAxisTitleText ?? '');
      if(activeSessionForConfig){
        activeSessionForConfig.state.prismDerivedResult =
          sourceOnlyPrismCorrelationIdentity(resolvedConfig.prismDerivedResult);
        activeSessionForConfig.state.titleText = nextTitle;
        activeSessionForConfig.state.rowAxisTitleText = nextRowAxisTitle;
        activeSessionForConfig.updatedAt = Date.now();
      }
      if(canUseLiveProjection){
        state.titleText = nextTitle;
        state.rowAxisTitleText = nextRowAxisTitle;
        projectHeatmapRowAxisTitleControl(activeSessionForConfig);
      }
      if(resolvedConfig.labelPositions){
        const nextPositions = { title: resolvedConfig.labelPositions.title || null };
        if(activeSessionForConfig){
          activeSessionForConfig.state.labelPositions = cloneSimple(nextPositions) || { title: null };
          activeSessionForConfig.updatedAt = Date.now();
        }
        if(canUseLiveProjection){
          state.labelPositions = nextPositions;
        }
      }
      if(resolvedConfig.dendrogram && typeof resolvedConfig.dendrogram === 'object'){
        const settings = updateHeatmapDendrogramSettings(resolvedConfig.dendrogram, activeSessionForConfig);
        debugLog('Debug: heatmap dendrogram settings restored', {
          mode: settings.mode,
          thicknessPt: settings.thicknessPt,
          color: settings.color
        });
      }

      const sourceClustering = resolvedConfig.clustering && typeof resolvedConfig.clustering === 'object' ? resolvedConfig.clustering : {};
      const restoredControls = normalizeHeatmapControlState({
        view: resolvedConfig.view || 'corr-columns',
        method: resolvedConfig.method || 'pearson',
        useAbsolute: resolvedConfig.useAbsolute,
        maskLower: resolvedConfig.maskLower,
        showValues: resolvedConfig.showValues,
        showValuesUserOverride: Object.prototype.hasOwnProperty.call(resolvedConfig, 'showValuesUserOverride')
          ? resolvedConfig.showValuesUserOverride === true
          : true,
        showSignificance: resolvedConfig.showSignificance,
        computeInference: resolvedConfig.computeInference,
        correlationConfidenceLevel: resolvedConfig.correlationConfidenceLevel,
        excludeIncompleteRows: resolvedConfig.excludeIncompleteRows,
        significanceDisplay: resolvedConfig.significanceDisplay,
        significanceCorrection: resolvedConfig.significanceCorrection,
        decimals: resolvedConfig.decimals,
        cellSize: resolvedConfig.cellSize,
        matrixExtentPt: resolvedConfig.matrixExtentPt,
        matrixAppearance: resolvedConfig.matrixAppearance,
        fontSize: resolvedConfig.fontSize,
        filters: resolvedConfig.filters || {},
        adjust: resolvedConfig.adjust || {},
        clustering: {
          rows: {
            enabled: !!sourceClustering.rows?.enabled,
            metric: sourceClustering.rows?.metric || 'pearson',
            showDendrogram: !!sourceClustering.rows?.showDendrogram
          },
          columns: {
            enabled: !!sourceClustering.columns?.enabled,
            metric: sourceClustering.columns?.metric || 'pearson',
            showDendrogram: !!sourceClustering.columns?.showDendrogram
          },
          linkage: sourceClustering.linkage || 'average'
        }
      });
      applyHeatmapControlStateToDom(restoredControls, {
        dispatch: true,
        session: activeSessionForConfig
      });

      const nextPalette = normalizeHeatmapPalette(resolvedConfig.colors);
      const nextValueScale = nextPalette.version === 1 ? null : normalizeHeatmapValueScale(resolvedConfig.valueScale);
      const nextLegendHeightMode = normalizeHeatmapLegendHeightMode(resolvedConfig.legendHeightMode);
      setHeatmapColorScheme(resolvedConfig.colorScheme, activeSessionForConfig);
      if(activeSessionForConfig){
        activeSessionForConfig.state.palette = { ...nextPalette };
        activeSessionForConfig.state.valueScale = nextValueScale;
        activeSessionForConfig.state.legendHeightMode = nextLegendHeightMode;
        activeSessionForConfig.updatedAt = Date.now();
      }
      if(canUseLiveProjection){
        state.palette = nextPalette;
        state.valueScale = nextValueScale;
        state.legendHeightMode = nextLegendHeightMode;
      }
      state.lastResolvedValueScale = null;
      updateHeatmapRenderRuntime(activeSessionForConfig, runtime => {
        runtime.lastResolvedValueScale = null;
      }, { seedFromActive: true });
      syncHeatmapPaletteInputs(resolveHeatmapRoot(activeSessionForConfig?.tabId || null), activeSessionForConfig);
      importFontStyles('heatmap', resolvedConfig.fontStyles || null, {
        tabId: activeSessionForConfig?.tabId || null
      });
      syncHeatmapControlStateToSession(activeSessionForConfig, restoredControls);
      const clusterStatePatch = {};
      if(Object.prototype.hasOwnProperty.call(resolvedConfig, 'clusterControlsTouched')){
        clusterStatePatch.clusterControlsTouched = resolvedConfig.clusterControlsTouched === true;
      }
      if(Object.prototype.hasOwnProperty.call(resolvedConfig, 'clusterDefaultsAutoApplied')){
        clusterStatePatch.clusterDefaultsAutoApplied = resolvedConfig.clusterDefaultsAutoApplied === true;
      }
      if(Object.keys(clusterStatePatch).length){
        updateHeatmapClusterState(clusterStatePatch, activeSessionForConfig);
      }
    });
  }
  function getColorSchemePayload(options = {}){
    const tabId = String(options?.tabId || '').trim();
    if(!tabId
      || tabId !== getHeatmapWorkspaceActiveTabId()
      || tabId !== getHeatmapProjectionTabId()){
      return null;
    }
    const owner = heatmapSessionsByTabId.get(tabId) || null;
    if(!owner || !isHeatmapSessionActiveForModuleState(owner)){
      return null;
    }
    const ownerState = owner.state || {};
    const dendrogramSettings = normalizeHeatmapDendrogramSettings(ownerState.dendrogramSettings);
    return {
      type: 'heatmap',
      config: {
        colorScheme: normalizeHeatmapColorScheme(ownerState.colorScheme),
        colors: normalizeHeatmapPalette(ownerState.palette),
        dendrogram: { color: dendrogramSettings.color }
      }
    };
  }

  heatmap.getColorSchemePayload = getColorSchemePayload;

  function getPayload(context = {}){
    const captureContext = Shared.componentLifecycle?.resolvePayloadCaptureContext?.('heatmap', context, {
      component: heatmap,
      projectedSession: projectedHeatmapSession,
      root: state.root || null
    }) || null;
    const requestedTabId = captureContext?.requestedTabId
      || (typeof context?.tabId === 'string' && context.tabId.trim() ? context.tabId.trim() : null);
    if(requestedTabId && captureContext?.canCaptureLive !== true){
      const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
      return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : null;
    }
    const payloadSession = requestedTabId
      ? getHeatmapSession(requestedTabId, { tabId: requestedTabId, reason: 'heatmap-payload-owner-session' }, { create: false })
      : getActiveHeatmapSessionForState();
    syncHeatmapControlStateToSession(payloadSession, captureHeatmapControlStateFromDom());
    let activeHot = payloadSession?.managers?.hot
      || (captureContext?.canCaptureLive === true || !requestedTabId ? state.hot : null);
    if(activeHot && payloadSession && !heatmapHotBelongsToSession(activeHot, payloadSession)){
      activeHot = null;
    }
    if(!activeHot){
      const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
      return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : null;
    }
    const notesSnapshot = getHeatmapNotesState(payloadSession, { syncFromControl: true });
    const notesText = notesSnapshot.text;
    const notesOpen = !!notesSnapshot.open;
    const activeManager = payloadSession?.managers?.dataViews || activeHot.__heatmapDataViewsManager || null;
    const dataViewsPayload = activeManager?.serialize?.({ includeData: true }) || null;
    const includeDataViews = Shared.dataViewPersistence.shouldPersistDataViews(dataViewsPayload);
    const liveTableData = activeHot ? activeHot.getData() : [];
    const payloadSourceData = Shared.dataViews?.resolveRawDataForPersistence?.(dataViewsPayload, liveTableData)
      || liveTableData;
    const statsPanelModel = captureHeatmapStatsPanelModel(null, payloadSession);
    const resultState = updateHeatmapResultsState(payloadSession, results => {
      results.statsPanelModel = normalizeHeatmapStatsPanelModel(statsPanelModel || {});
    });
    const savedStats = resultState?.stats
      ? (cloneSimple(resultState.stats) || resultState.stats)
      : (state.lastStats ? (cloneSimple(state.lastStats) || state.lastStats) : null);
    if(savedStats && typeof savedStats === 'object'){
      savedStats.statsPanelModel = statsPanelModel;
    }
    const payload = {
      type: 'heatmap',
      data: includeDataViews ? payloadSourceData : (Shared.hot.resolveCommittedRawPayloadMatrix(activeHot, payloadSourceData)
        || Shared.hot.trimTrailingEmptyCols(payloadSourceData)),
      exclusions: activeHot?.exportExclusions?.() || (activeHot ? Shared.hot.exportExclusions(activeHot) : Shared.hot.exportExclusions(null)),
      filters: activeHot?.exportFilters?.() || (activeHot ? Shared.hot.exportFilters(activeHot) : Shared.hot.exportFilters(null)),
      dataViews: includeDataViews ? dataViewsPayload : undefined,
      activeDataViewId: includeDataViews ? (dataViewsPayload?.activeViewId || null) : undefined,
      stats: savedStats,
      renderModelCache: captureHeatmapRenderModelCache(payloadSession) || undefined,
      config: getConfig(payloadSession)
    };
    payload.config = payload.config || {};
    payload.config.colorScheme = getHeatmapColorScheme(payloadSession);
    payload.config.notes = {
      text: notesText,
      open: notesOpen
    };
    payload.config.statsPanelModel = statsPanelModel;
    captureHeatmapSessionStateFromActive(payloadSession, { reason: 'heatmap-payload-capture' });
    debugLog('Debug: heatmap.getPayload captured state', {
      hasHot: !!activeHot,
      rows: payload.data?.length || 0,
      cols: payload.data?.[0]?.length || 0,
      method: payload.config?.method,
      hasStats: !!payload.stats
    });
    return payload;
  }
  heatmap.getPayload = getPayload;

  // Verify a generated column-correlation table independently of its
  // saved render cache. Use the same observation parser, pair calculation
  // and result-view builder as ordinary rendering. No active-tab state.
  heatmap.verifySavedRawCorrelationViews = function verifySavedRawCorrelationViews(payload, tableUi){
    const c=payload?.config, views=payload?.dataViews?.views, persistence=Shared.dataViewPersistence;
    const excluded=value=>['rows','cols','cells'].some(key=>value?.[key]?.length);
    if(payload?.type!=='heatmap'||c?.prismDerivedResult?.mode!=='analysis-result-linked-source'
      ||c.prismDerivedResult.sourceFormat!=='prism'||c.view!=='corr-columns'
      ||!['pearson','spearman'].includes(c.method)||c.useAbsolute!==false
      ||c.excludeIncompleteRows!==false||c.computeInference!==true||c.showSignificance!==false
      ||c.significanceCorrection!=='none'||c.clustering?.rows?.enabled||c.clustering?.columns?.enabled
      ||hasHeatmapDataTransformSelection(normalizeHeatmapDataTransformState(c))
      ||!Array.isArray(views)||!persistence?.verifyComputedViewOutput
      ||excluded(payload.exclusions)||Object.keys(payload.filters?.columns||{}).length
      ||tableUi?.sort?.length||(payload.activeDataViewId??'raw')!=='raw'
      ||(payload.dataViews.activeViewId??'raw')!=='raw') return [];
    const raw=views.filter(v=>v?.id==='raw'&&v.kind==='raw');
    const outputs=views.filter(v=>v?.computationKey==='heatmap:correlation-matrix'
      ||v?.transformSpec?.type==='heatmapCorrelationMatrix');
    if(raw.length!==1||outputs.length!==1||raw[0].readOnly===true
      ||excluded(raw[0].exclusions)||Object.keys(raw[0].filters?.columns||{}).length
      ||!areHeatmapViewMatricesEqual(raw[0].data,payload.data)) return [];
    const view=outputs[0];
    const expectedSpec={type:'heatmapCorrelationMatrix',numericalVersion:persistence.HEATMAP_NUMERICAL_VERSION,
      axis:'columns',method:c.method,useAbsolute:false};
    if(!view.transformSpec||Object.keys(view.transformSpec).length!==Object.keys(expectedSpec).length
      ||Object.entries(expectedSpec).some(([k,v])=>view.transformSpec[k]!==v)
      ||Object.keys(view.transformOptions||{}).length||view.shareExclusions!==false
      ||excluded(view.exclusions)||Object.keys(view.filters?.columns||{}).length) return [];
    // The qualified source format has no formulas or row-title column.
    if(!Array.isArray(raw[0].data)||raw[0].data.some(row=>!Array.isArray(row)
      ||row.some(cell=>typeof cell==='string'&&cell.trimStart().startsWith('=')))) return [];
    const parsed=parseHeatmapInputData(raw[0].data,'verifySavedRawCorrelationViews');
    if(!parsed||parsed.columnLabels.length!==5||parsed.columnMeta.some((col,i)=>col.originalIndex!==i)) return [];
    const settings={view:'corr-columns',correlationMethod:c.method,useAbsolute:false};
    const labels=parsed.columnLabels,items=buildAxisItems(parsed.matrix,labels,'columns');
    const ranks=createHeatmapSpearmanRankCache(items,c.method,false);
    const cells=items.map(()=>items.map(()=>null));
    for(let i=0;i<items.length;i++){
      cells[i][i]={raw:1};
      for(let j=i+1;j<items.length;j++){
        const pair=calculateHeatmapMatrixPair(items,i,j,c.method,false,10,ranks);
        cells[i][j]=cells[j][i]={raw:pair.corr};
      }
    }
    const model={type:'correlation',orderedColumnLabels:labels,orderedRowLabels:labels,cells};
    const expected=buildHeatmapCorrelationMatrixViewData(model,settings);
    const summary=buildHeatmapCorrelationMatrixViewSummary(settings,model);
    if(view.title!==buildHeatmapCorrelationMatrixViewTitle(settings)
      ||!view.summary||Object.keys(view.summary).length!==Object.keys(summary).length
      ||Object.entries(summary).some(([k,v])=>view.summary[k]!==v)
      ||!persistence.verifyComputedViewOutput(views,view,{computationKey:'heatmap:correlation-matrix',
        transformType:'heatmapCorrelationMatrix',replayable:false,runtimeOnly:false,data:expected})) return [];
    return [view.id];
  };
  {
    const tableUiHooks = Shared.hot?.makeTableUiStateHooks?.(
      () => (typeof state.ensureHotForActiveTab === 'function' ? state.ensureHotForActiveTab() : null) || state.hot,
      'heatmap'
    );
    heatmap.captureUiState = tableUiHooks ? tableUiHooks.capture : () => null;
    heatmap.applyUiState = tableUiHooks ? tableUiHooks.apply : () => false;
  }
  heatmap.captureEmptyPayloadTemplate = function captureHeatmapEmptyPayloadTemplate(){
    const snapshot = heatmap.createEmptyPayload();
    debugLog('Debug: heatmap empty payload template captured', { hasTemplate: !!snapshot });
    return snapshot;
  };
  heatmap.restoreEmptyPayloadTemplate = function restoreHeatmapEmptyPayloadTemplate(template, options = {}){
    if(!template || typeof template !== 'object'){
      debugLog('Debug: heatmap empty payload template restore skipped', { reason: 'invalid-template', options });
      return false;
    }
    emptyPayloadTemplate = cloneSimple(template);
    debugLog('Debug: heatmap empty payload template restored', { hasTemplate: !!emptyPayloadTemplate, reason: options.reason || 'unspecified' });
    return !!emptyPayloadTemplate;
  };
  heatmap.createEmptyPayload = function createEmptyHeatmapPayload(){
    debugLog('Debug: heatmap.createEmptyPayload pure factory invoked', {
      ready: !!heatmap.ready,
      boundTabId: getHeatmapProjectionTabId() || null
    });
    const payload = { type: 'heatmap', config: {} };
    const createEmpty = Shared.createEmptyData;
    const emptyData = typeof createEmpty === 'function'
      ? createEmpty(DEFAULT_ROWS, DEFAULT_COLS)
      : Array.from({ length: DEFAULT_ROWS }, () => Array(DEFAULT_COLS).fill(''));
    seedHeatmapDefaultHeaderRow(emptyData);
    payload.data = emptyData;
    payload.exclusions = [];
    payload.filters = null;
    payload.config = payload.config && typeof payload.config === 'object' ? payload.config : {};
    if(typeof payload.config.colorScheme !== 'string' || !payload.config.colorScheme.trim()){
      payload.config.colorScheme = Shared.colorSchemes?.getDefaultSchemeId?.('heatmap') || 'normal';
    }
    payload.config.clusterControlsTouched = false;
    payload.config.clusterDefaultsAutoApplied = false;
    payload.config.showValues = true;
    payload.config.showValuesUserOverride = false;
    payload.config.significanceCorrection = 'bh';
    return payload;
  };

  heatmap.save = () => global.Main?.fileActions?.save?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  heatmap.saveAs = () => global.Main?.fileActions?.saveAs?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  heatmap.open = () => global.Main?.fileActions?.open?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  function applyHeatmapPayload(obj, meta = {}){
    if(!obj || typeof obj !== 'object'){
      console.error('heatmap payload missing or invalid', { meta });
      return false;
    }
    if(obj.type && obj.type !== 'heatmap'){
      console.error('Invalid heatmap payload type', { type: obj.type, meta });
      return false;
    }
    const requestedTab = meta?.tab || meta?.tabId || null;
    const targetTabId = normalizeHeatmapSessionTabId(requestedTab, meta) || null;
    const payloadSession = getHeatmapSession(targetTabId, {
      ...(meta || {}),
      tabId: targetTabId,
      reason: 'heatmap-payload-owner'
    }, { create: true }) || (requestedTab ? null : getActiveHeatmapSessionForState());
    if(!payloadSession || !isHeatmapSessionActiveForModuleState(payloadSession)){
      debugLog('Debug: heatmap payload rejected for inactive owner', {
        tabId: payloadSession?.tabId || targetTabId || null,
        activeTabId: getHeatmapActiveTabId() || null,
        source: meta?.source || 'unknown'
      });
      return false;
    }
    if(meta?.flagOverlay){
      const overlayReason = meta?.overlayReason || (typeof meta?.source === 'string' ? `payload-${meta.source}` : 'payload');
      markHeatmapOverlayPending(overlayReason);
    }
    const targetRoot = resolveHeatmapRoot(requestedTab || targetTabId || null) || payloadSession?.root || null;
    if(payloadSession && targetRoot && (
      projectedHeatmapSession !== payloadSession
      || state.root !== targetRoot
      || String(heatmap.__boundTabId || '') !== String(payloadSession.tabId || '')
    )){
      bindHeatmapSessionForTab(targetTabId || payloadSession.tabId || null, {
        ...(meta || {}),
        tabId: targetTabId || payloadSession.tabId || null,
        reason: 'heatmap-payload-owner-bind'
      });
      heatmap.__boundTabId = payloadSession.tabId || null;
      bindHeatmapDomProjectionForSession(payloadSession, targetRoot, { syncUi: false });
    }
    const skipDraw = meta?.skipDraw === true;
    const styleOnly = meta?.styleOnly === true || meta?.colorSchemeOnly === true;
    const skipDataLoad = meta?.skipDataLoad === true || styleOnly;
    let scheduleBackup = null;
    if(skipDraw && typeof state.scheduleDraw === 'function'){
      scheduleBackup = state.scheduleDraw;
      state.scheduleDraw = () => {};
    }
    try{
      invalidateHeatmapTransientRenderState(`payload:${meta?.source || 'unknown'}`);
      const hot = (typeof state.ensureHotForActiveTab === 'function' ? state.ensureHotForActiveTab() : null) || state.hot;
      if(hot){
        state.hot = hot;
      }
      const rawMatrix = cloneMatrix(Array.isArray(obj.data) ? obj.data : []);
      const serializedViews = cloneHeatmapDataViewsPayload(obj.dataViews);
      const requestedActiveViewId = obj.activeDataViewId || serializedViews?.activeViewId || null;
      const dataManager = hot
        ? ensureHeatmapDataViewsForHot(hot, {
            wrapper: getHeatmapNodeById('heatmapHotWrapper') || null,
            container: hot.__heatmapHostContainer || getHeatmapNodeById('heatmapHot') || null
          })
        : null;
      if(!styleOnly && dataManager){
        if(serializedViews){
          dataManager.deserialize(serializedViews, {
            fallbackData: rawMatrix,
            activeViewId: requestedActiveViewId,
            silent: true,
            activate: false
          });
        }else{
          dataManager.initialize(rawMatrix, { rawTitle: 'Raw' });
        }
        const activeView = dataManager.getActiveView?.() || null;
        setHeatmapActiveMaterializedViewId(isHeatmapMaterializedDataView(activeView) ? activeView.id : null, payloadSession);
      }
      const activeViewData = dataManager?.getActiveView?.()?.data;
      const matrix = cloneMatrix(Array.isArray(activeViewData) ? activeViewData : rawMatrix);
      const activeViewExclusions = dataManager?.getActiveView?.()?.exclusions || null;
      const exclusionsToApply = obj.exclusions || activeViewExclusions || null;
      const activeViewFilters = dataManager?.getActiveView?.()?.filters || null;
      const filtersToApply = obj.filters || activeViewFilters || null;
      const config = obj.config || {};
      const restoredNotes = config.notes && typeof config.notes === 'object'
        ? { text: config.notes.text, open: config.notes.open }
        : (typeof config.notes === 'string' ? { text: config.notes, open: notesState.open } : { text: '', open: false });
      syncHeatmapNotesStateToSession(payloadSession, restoredNotes);
      applyHeatmapNotesStateToControl(payloadSession);
      if(!skipDataLoad && state.hot){
        updateHeatmapClusterState({ suspendAutoClusterDefaults: true }, payloadSession);
        try{
          state.hot.loadData(matrix, { structureOperation: 'hydrate' });
        }finally{
          updateHeatmapClusterState({ suspendAutoClusterDefaults: false }, payloadSession);
        }
        if(exclusionsToApply && state.hot.applyExclusions){
          state.hot.applyExclusions(exclusionsToApply);
        }
        if(filtersToApply && state.hot.applyFilters){
          state.hot.applyFilters(filtersToApply, { schedule: false });
        }
      }
      if(!styleOnly){
        // Older populated files have established settings but no policy record.
        updateHeatmapClusterState({
          clusterControlsTouched: config.clusterControlsTouched ?? hasHeatmapBodyData(rawMatrix),
          clusterDefaultsAutoApplied: !!config.clusterDefaultsAutoApplied
        }, payloadSession);
      }
      applyConfig(config, { session: payloadSession });
      applyHeatmapDataTransformControlState(
        resolveHeatmapDataTransformControlStateForView(dataManager?.getActiveView?.() || null, dataManager)
      );
      if(state.hot){
        syncHeatmapActiveDataViewFromHot(state.hot, 'payload-load');
      }
      if(!styleOnly){
        state.lastStats = (obj.stats && typeof obj.stats === 'object')
          ? (cloneSimple(obj.stats) || obj.stats)
          : null;
        state.statsPanelModel = normalizeHeatmapStatsPanelModel(config.statsPanelModel || obj.stats?.statsPanelModel || {});
        updateHeatmapResultsState(payloadSession, results => {
          results.stats = cloneSimple(state.lastStats) || null;
          results.statsPanelModel = normalizeHeatmapStatsPanelModel(state.statsPanelModel || {});
        });
      }
      if(!styleOnly && !skipDataLoad){
        restoreHeatmapRenderModelCache(obj.renderModelCache, payloadSession);
      }
      captureHeatmapSessionStateFromActive(payloadSession, { reason: `heatmap-payload-apply:${meta?.source || 'unknown'}` });
      if(!skipDraw){
        if(state.lastStats){
          updateStats(state.lastStats);
        }else{
          restoreHeatmapStatsPanelModel(state.statsPanelModel, payloadSession);
        }
        scheduleActiveHeatmapDraw({
          renderImpact: styleOnly ? 'layout' : 'structural',
          reason: `heatmap-payload-${meta?.source || 'unknown'}`
        });
      }
      debugLog('Debug: heatmap payload applied', {
        source: meta.source || 'unknown',
        rows: matrix.length,
        cols: matrix[0]?.length || 0
      });
      return true;
    }finally{
      if(scheduleBackup){
        state.scheduleDraw = scheduleBackup;
      }
    }
  }

  heatmap.loadFromPayload = function loadHeatmapFromPayload(payload, options = {}){
    const applied = applyHeatmapPayload(payload, { source: 'payload', ...options });
    if(!applied){
      console.warn('heatmap payload application failed', { source: 'payload' });
    }
    return applied;
  };
  heatmap.applyColorSchemePayload = function applyHeatmapColorSchemePayload(payload, options = {}){
    return applyHeatmapPayload(payload, {
      source: 'color-scheme',
      colorSchemeOnly: true,
      ...options
    });
  };

  heatmap.__internals = Object.assign({}, heatmap.__internals, {
    hierarchicalCluster,
    distanceBetweenVectors:Shared.heatmapClustering.distanceBetweenVectors,
    buildHeatmapDendrogramGeometry,
    mergeHeatmapDendrogramSegments,
    selectHeatmapProjectionIndices
  });

  function runHeatmapDrawCycle(options = {}){
    const drawOptions = normalizeDrawOptions(options);
    const renderImpact = resolveHeatmapRenderImpact(drawOptions);
    const reason = drawOptions.reason || drawOptions.source || 'heatmap-draw';
    const forceOverlay = drawOptions.force === true
      || drawOptions.forceDraw === true
      || drawOptions.forceOverlay === true
      || reason === 'workspace-draw-fallback';
    const tabId = drawOptions.tabId || getHeatmapProjectionTabId() || null;
    const ownerSession = getHeatmapSession(tabId, {
      ...(drawOptions || {}),
      tabId,
      reason: `${reason}-cycle-owner`
    }, { create: false }) || getActiveHeatmapSessionForState();
    const cycleRuntime = updateHeatmapDrawRuntime(ownerSession, runtime => {
      runtime.cycleId = (Number(runtime.cycleId) || 0) + 1;
      runtime.scheduled = false;
      runtime.requestOptions = normalizeHeatmapQueuedDrawOptions(drawOptions) || runtime.requestOptions;
      runtime.inProgress = true;
      runtime.lastStatus = 'running';
      runtime.lastReason = reason;
    }, { seedFromActive: true });
    const cycleId = Number(cycleRuntime?.cycleId) || 0;
    const publication = Shared.componentLifecycle.beginOwnerDrawPublication('heatmap', tabId);
    const finishCycle = (status, error = null) => {
      let current = !ownerSession;
      updateHeatmapDrawRuntime(ownerSession, runtime => {
        current = Number(runtime.cycleId) === cycleId;
        runtime.completedCycleId = Math.max(Number(runtime.completedCycleId) || 0, cycleId);
        if(current){
          runtime.inProgress = false;
          runtime.requestOptions = null;
          runtime.lastStatus = runtime.deferredOptions ? 'deferred' : status;
          runtime.lastReason = reason;
        }
      });
      if(current){
        resolveHeatmapOverlay(error
          ? { reason: 'error', status: 'error', error, tabId }
          : { reason: status, tabId });
      }
      Shared.componentLifecycle.settleOwnerDrawPublication(publication, {
        componentKey: 'heatmap', tabId, action: 'draw-settled', reason,
        phase: status, details: { renderImpact, viewOnly: isHeatmapPresentationDraw(drawOptions), summaryProjectionHandled: true }
      });
      return current;
    };

    if(forceOverlay){
      forceHeatmapOverlay(reason, {
        tabId,
        message: 'Rendering heatmap...'
      });
    }else{
      queueHeatmapOverlay(reason, { tabId });
    }
    try{
      Shared.componentLifecycle?.emitLifecycleEvent?.({
        componentKey: 'heatmap',
        tabId,
        action: 'draw-executed',
        reason,
        details: {
          source: 'heatmap.draw',
          renderImpact,
          viewOnly: isHeatmapPresentationDraw(drawOptions)
        }
      });
      const result = draw(drawOptions);
      if(result && typeof result.then === 'function'){
        return result.then(value => {
          finishCycle(value === true ? 'complete' : 'cancelled');
          return value;
        }, err => {
          finishCycle('error', err);
          throw err;
        });
      }
      finishCycle(result === true ? 'complete' : 'cancelled');
      return result;
    }catch(err){
      finishCycle('error', err);
      throw err;
    }
  }

  heatmap.draw = runHeatmapDrawCycle;
  heatmap.scheduleDraw = function scheduleHeatmapDraw(options = {}){
    return scheduleDrawHeatmap(options);
  };
  heatmap.cancelCurrentDraw = function cancelCurrentDraw(meta = {}){
    const tabId = meta?.tabId || getHeatmapProjectionTabId() || null;
    const session = tabId ? getHeatmapSession(tabId, { ...(meta || {}), tabId, reason: 'heatmap-cancel-current-draw' }, { create: false }) : getActiveHeatmapSessionForState();
    try{ state.scheduleDraw?.clear?.(tabId); }catch(_err){}
    updateHeatmapDrawRuntime(session || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), runtime => {
      runtime.deferredOptions = null;
      runtime.scheduled = false;
      runtime.requestOptions = null;
      runtime.token = (Number(runtime.token) || 0) + 1;
      runtime.cycleId = (Number(runtime.cycleId) || 0) + 1;
      runtime.completedCycleId = runtime.cycleId;
      runtime.inProgress = false;
      runtime.lastStatus = 'cancelled';
      runtime.lastReason = meta?.reason || 'heatmap-draw-cancel';
    }, { seedFromActive: true });
    try{ heatmap.__asyncScope?.cancelAllForTab?.(tabId, meta?.reason || 'heatmap-draw-cancel'); }catch(_err){}
    try{ heatmap.__drawAsyncScope?.cancelAllForTab?.(tabId, meta?.reason || 'heatmap-draw-cancel'); }catch(_err){}
    resolveHeatmapOverlay({ reason: meta?.reason || 'cancelled', tabId });
    Shared.componentLifecycle?.emitLifecycleEvent?.({
      componentKey: 'heatmap',
      tabId,
      action: 'draw-cancelled',
      reason: meta?.reason || 'heatmap-draw-cancel',
      details: { drawToken: state.drawToken }
    });
    return true;
  };

  function initNotes(){
    const stack = queryHeatmapRoot('#heatmapGraphPanel .heatmap-plot-stack')
      || queryHeatmapRoot('#heatmapGraphPanel .diagram-area');
    if(!stack){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        debugLog('Debug: heatmap notes mount skipped (missing stack)');
      }
      return;
    }
    const noteSession = getActiveHeatmapSessionForState();
    const noteState = getHeatmapNotesState(noteSession);
    notesState.control = Shared.componentLifecycle?.ensureOwnedNotesControl?.({
      componentKey: 'heatmap',
      ownerTabId: getHeatmapProjectionTabId() || noteSession?.tabId || null,
      container: stack,
      notesState,
      control: notesState.control,
      id: 'heatmap-notes',
      scopeId: 'heatmap',
      fontKey: 'notes',
      value: noteState.text || '',
      open: !!noteState.open,
      unavailableMessage: 'heatmap notes helper unavailable',
      debugLog,
      applyToControl: control => applyHeatmapNotesStateToControl(noteSession, { control }),
      onChange: value => {
        const session = getActiveHeatmapSessionForState();
        syncHeatmapNotesStateToSession(session, {
          text: value == null ? '' : String(value),
          open: getHeatmapNotesState(session).open
        });
      },
      onToggle: open => {
        const session = getActiveHeatmapSessionForState();
        syncHeatmapNotesStateToSession(session, {
          text: getHeatmapNotesState(session).text,
          open: !!open
        });
      }
    }) || notesState.control || null;
  }

  heatmap.init = function init(options = {}){
    const targetTabId = options?.tabId || options?.tab?.id || resolveHeatmapAsyncTabId(options, state.hot) || null;
    const targetRoot = options?.root || resolveHeatmapRoot(targetTabId || null) || null;
    if(heatmap.ready && (!targetTabId || heatmap.__boundTabId === targetTabId) && (!targetRoot || state.root === targetRoot)){
      debugLog('Debug: heatmap.init skipped - already ready', { tabId: getHeatmapProjectionTabId() || null });
      return;
    }
    if(heatmap.ready){
      debugLog('Debug: heatmap.init rebinding', { previousTabId: getHeatmapProjectionTabId() || null, targetTabId, reason: options?.reason || 'init' });
      heatmap.ready = false;
    }
    heatmap.__boundTabId = targetTabId || null;
    state.root = targetRoot || state.root || null;
    const initSession = bindHeatmapSessionForTab(targetTabId || null, {
      ...(options || {}),
      root: state.root || null,
      reason: options?.reason || 'heatmap-init-bind-session'
    });
    debugLog('Debug: heatmap.init start', { tabId: getHeatmapProjectionTabId() || null });
    state.svg = $('heatmapSvg');
    if(state.svg){
      if(typeof chartStyle.prepareSvg === 'function'){
        chartStyle.prepareSvg(state.svg, { scopeId: 'heatmap' });
      }
      if(state.svg.dataset){
        state.svg.dataset.fontScope = 'heatmap';
        if(targetTabId){
          state.svg.dataset.fontTabId = String(targetTabId);
          state.svg.dataset.workspaceTabId = String(targetTabId);
        }
      }
      if(!state.svg.__heatmapPaletteFormatBound){
        state.svg.addEventListener('click', handleHeatmapSvgFormatClick, false);
        state.svg.__heatmapPaletteFormatBound = true;
      }
      ensureHeatmapFontEventListener();
    }
    const heatmapResizeTarget = state.svg?.closest('.svgbox') || null;
    state.layout = Shared.componentLayout?.createStandardPanels({
      componentName: 'heatmap',
      tabId: targetTabId || undefined,
      root: state.root || undefined,
      reason: options?.reason || 'heatmap-init',
      selectors: {
        tablePanel: '#heatmapTablePanel',
        graphPanel: '#heatmapGraphPanel',
        panelResizer: '#heatmapPanelResizer',
        hotWrapper: '#heatmapHotWrapper',
        hotContainer: '#heatmapHot',
        svgBox: () => heatmapResizeTarget,
        resizeTarget: () => heatmapResizeTarget
      },
      preserveGraphContent: false,
      skipScheduleOnObserver: true,
      skipScheduleOnResizePhases: () => true,
      panelSyncOptions: {
        disableAutoWidthClamp: true,
        lockGraphPanelWidth: false
      },
      syncAspectLockPolicy: policy => syncHeatmapAspectLockPolicy({
        tabId: policy?.tabId || targetTabId || null,
        svgBox: policy?.elements?.svgBox || heatmapResizeTarget || null,
        reason: policy?.reason || 'heatmap-layout-aspect-policy'
      }),
      onMinSvgWidth: value => {
        state.minSvgWidth = value;
        debugLog('Debug: heatmap layout minSvgWidth updated', { value });
      },
      resizableBoxOptions: {
        measureLockedGeometry: measureHeatmapLockedGeometry,
        onResize: phase => {
          const resizePhase = typeof phase === 'string' ? phase : '';
          const resizeSvg = heatmapResizeTarget?.querySelector?.('#heatmapSvg') || state.svg || null;
          const canvasRenderActive = isHeatmapCanvasRenderActive(resizeSvg);
          debugLog('Debug: heatmap layout onResize', {
            tabId: initSession?.tabId || targetTabId || null,
            phase: resizePhase || null,
            canvasRenderActive
          });
          if(resizePhase === 'start' || resizePhase === 'move'){
            if(heatmapResizeTarget?.dataset){
              heatmapResizeTarget.dataset.heatmapResizeActive = 'true';
            }
            if(canvasRenderActive){
              markHeatmapCanvasResizeReuse(true, resizeSvg);
              scheduleHeatmapCanvasLiveResizeProjection({
                tabId: initSession?.tabId || targetTabId || null
              });
              return;
            }
            if(resizePhase === 'move'){
              scheduleHeatmapDrawForSession(initSession, {
                renderImpact: 'layout',
                reason: 'resize',
                resizePhase
              });
            }
            return;
          }
          if(heatmapResizeTarget?.dataset){
            delete heatmapResizeTarget.dataset.heatmapResizeActive;
            heatmapResizeTarget.dataset.heatmapResizeObserveMutedUntil = String(Date.now() + 180);
          }
          scheduleHeatmapCanvasLiveResizeProjection.clear(initSession?.tabId || targetTabId || null);
          markHeatmapCanvasResizeReuse(false, resizeSvg);
          clearHeatmapCanvasLiveResizeProjection(resizeSvg);
          if(resizePhase === 'zoom'){
            return;
          }
          scheduleHeatmapDrawForSession(initSession, {
            renderImpact: 'layout',
            reason: 'resize',
            resizePhase: resizePhase || 'end'
          });
        }
      }
    });
    state.svgBox = state.layout?.elements?.svgBox || state.svg?.closest('.svgbox') || null;
    syncHeatmapSessionRefsFromActive(initSession);
    syncHeatmapSessionManagersFromActive(initSession);
    ensureHeatmapTextResizeObserver();
    initHot();
    syncHeatmapSessionManagersFromActive(initSession);
    initControls();
    syncHeatmapSessionRefsFromActive(initSession);
    bindHeatmapDataToolbar();
    initNotes();

    const scheduleHeatmapBase = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(heatmap, 'heatmap', runHeatmapDrawCycle, {
          reason: 'heatmap-draw-frame',
          retryOnStale: true,
          shouldRetryStale: ({ tabId }) => {
            const ownerSession = getHeatmapSession(tabId, {
              tabId,
              reason: 'heatmap-draw-frame-stale-retry'
            }, { create: false });
            const shouldRetry = !!ownerSession && isHeatmapSessionActiveForModuleState(ownerSession);
            debugLog('Debug: heatmap stale draw frame retry evaluated', {
              tabId: tabId || null,
              shouldRetry
            });
            return shouldRetry;
          },
          onStaleDiscard: ({ tabId, args }) => {
            const ownerSession = getHeatmapSession(tabId, {
              tabId,
              reason: 'heatmap-draw-frame-stale-discard'
            }, { create: false });
            if(!ownerSession){
              return;
            }
            const discardedOptions = sanitizeHeatmapDrawOptions(
              args?.[0] && typeof args[0] === 'object' ? args[0] : {}
            );
            updateHeatmapDrawRuntime(ownerSession, runtime => {
              runtime.scheduled = false;
              runtime.requestOptions = null;
              runtime.inProgress = false;
              runtime.deferredOptions = mergeHeatmapDrawOptionState(
                runtime.deferredOptions,
                discardedOptions,
                { preservePreviousReason: 'view-only' }
              );
              runtime.lastStatus = 'deferred';
              runtime.lastReason = discardedOptions.reason || runtime.lastReason || 'stale-draw-frame';
            }, { mirrorActive: false });
            ownerSession.updatedAt = Date.now();
          }
        })
      : runHeatmapDrawCycle;
    const scheduleHeatmapInstrumented = (opts) => {
      const rawOpts = normalizeDrawOptions(opts || {});
      const resolvedTabId = resolveHeatmapAsyncTabId(rawOpts, state.hot);
      const nextOpts = sanitizeHeatmapDrawOptions(resolvedTabId && !rawOpts.tabId
        ? { ...rawOpts, tabId: resolvedTabId }
        : { ...rawOpts });
      const overlayReason = nextOpts.reason || (nextOpts.force || nextOpts.forceOverlay ? 'manual-render' : 'schedule');
      const ownerSession = getHeatmapSessionForDrawOptions(nextOpts, { reason: overlayReason, fallbackActive: false });
      if(!ownerSession){
        return false;
      }
      updateHeatmapDrawRuntime(ownerSession, runtime => {
        runtime.scheduled = true;
        runtime.requestOptions = sanitizeHeatmapDrawOptions(nextOpts);
        runtime.lastStatus = 'scheduled';
        runtime.lastReason = nextOpts.reason || runtime.lastReason || null;
      }, { mirrorActive: false });
      const handle = scheduleHeatmapBase(nextOpts);
      if(handle == null || handle === false){
        updateHeatmapDrawRuntime(ownerSession, runtime => {
          runtime.scheduled = false;
          runtime.requestOptions = null;
          runtime.lastStatus = runtime.deferredOptions ? 'deferred' : 'idle';
        }, { mirrorActive: false });
        ownerSession.updatedAt = Date.now();
        return false;
      }
      return true;
    };
    scheduleDrawHeatmapRaw = Shared.workspaceTabs?.createTabScopedScheduler
      ? Shared.workspaceTabs.createTabScopedScheduler({
          componentKey: 'heatmap',
          debugLabel: 'heatmap',
          getTabId: () => getHeatmapProjectionTabId() || null,
          scheduleRaw: scheduleHeatmapInstrumented
        })
      : scheduleHeatmapInstrumented;
    debugLog('Debug: heatmap scheduler configured', { scheduler: 'tab-scoped lifecycle frame' });
    state.layout?.setScheduleDraw?.(meta => scheduleActiveHeatmapDraw(meta && typeof meta === 'object' ? meta : undefined));
    state.layout?.syncPanels?.();
    evaluateHeatmapDataShape();
    ensureEmptyPayloadTemplate();
    const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(null, 'heatmap')
      || resolveHeatmapRoot(null)
      || global.document;
    heatmap.__domSentinel = mountedRoot?.querySelector?.('#heatmapLoadExample')
      || getHeatmapNodeById('heatmapLoadExample')
      || null;
    heatmap.ready = true;
    if(initSession && isHeatmapSessionActiveForModuleState(initSession)){
      applyHeatmapSessionStateToActive(initSession, { syncUi: true, skipExportRefresh: true });
    }
    captureHeatmapSessionStateFromActive(initSession || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), { reason: 'heatmap-init-complete' });
    scheduleHeatmapDrawForSession(initSession || getActiveHeatmapSessionForState(), {
      tabId: targetTabId || resolveHeatmapAsyncTabId({}, state.hot),
      reason: 'heatmap-init'
    });
  };

  function ensureHeatmapDomBindings(tabLike, meta = {}){
    if(typeof Shared.workspaceTabs?.ensureActiveDomBindings !== 'function'){
      return false;
    }
    const rebound = Shared.workspaceTabs.ensureActiveDomBindings({
      componentKey: 'heatmap',
      tabLike: tabLike || null,
      meta,
      sentinelSelector: '#heatmapLoadExample',
      getCurrentRoot: () => state.root || null,
      getCurrentSentinel: () => heatmap.__domSentinel || null,
      rebind: info => {
        debugLog('Debug: heatmap DOM bindings rebind requested', { tabId: info?.tab?.id || null });
        const nextRoot = info?.root || resolveHeatmapRoot(info?.tab || null) || state.root || null;
        const nextTabId = info?.tab?.id || info?.tabId || (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || null;
        const reboundSession = bindHeatmapSessionForTab(info?.tab || nextTabId || null, {
          ...(meta || {}),
          tabId: nextTabId || null,
          root: nextRoot,
          reason: meta?.reason || 'workspace-dom-rebind'
        });
        if(meta?.liveDomFastPath === true || meta?.liveDomReuse === true || meta?.passiveControls === true){
          heatmap.__boundTabId = nextTabId || reboundSession?.tabId || null;
          bindHeatmapDomProjectionForSession(reboundSession, nextRoot, { syncUi: false });
          if(typeof state.ensureHotForActiveTab === 'function'){
            const reboundHot = state.ensureHotForActiveTab();
            if(reboundHot){
              state.hot = reboundHot;
              reboundSession.managers.hot = reboundHot;
            }
          }
          syncHeatmapSessionManagersFromActive(reboundSession);
          syncHeatmapSessionRefsFromActive(reboundSession);
          // Project durable controls only after the target root and table manager are bound.
          // This mirrors Scatter's passive-rebind ordering and avoids partial DOM reads.
          applyHeatmapSessionStateToActive(reboundSession, {
            syncUi: true,
            skipExportRefresh: true
          });
          heatmap.__domSentinel = info?.mountedSentinel || getHeatmapNodeById('heatmapLoadExample');
          heatmap.ready = true;
          debugLog('Debug: heatmap passive DOM rebind', {
            tabId: reboundSession?.tabId || null,
            svgOwnerTabId: state.svg?.dataset?.fontTabId || null
          });
          return;
        }
        state.root = nextRoot;
        heatmap.ready = false;
        heatmap.init({ root: nextRoot || undefined, tabId: nextTabId || null, reason: 'workspace-dom-rebind' });
      }
    });
    return !!rebound?.rebound;
  }

  heatmap.ensure = function ensure(options = {}){
    if(ensureHeatmapDomBindings(options.tab || options.tabId || null, options || {})){
      return;
    }
    if(!heatmap.ready){
      heatmap.init({ ...options, tabId: options.tabId || options.tab?.id || getHeatmapProjectionTabId() || undefined, reason: options.reason || 'ensure' });
    }
  };
  function syncHeatmapActivationState(tabLike = null, options = {}){
    const activationSession = bindHeatmapSessionForTab(tabLike || getHeatmapProjectionTabId() || null, { reason: 'heatmap-activation-state-bind' });
    if(activationSession?.timers?.drawRuntime){
      syncHeatmapDrawRuntimeMirror(activationSession.timers.drawRuntime, activationSession);
    }
    if(typeof state.ensureHotForActiveTab === 'function'){
      const hot = state.ensureHotForActiveTab();
      if(hot){
        ensureHeatmapDataViewsForHot(hot, {
          wrapper: getHeatmapNodeById('heatmapHotWrapper') || null,
          container: hot.__heatmapHostContainer || getHeatmapNodeById('heatmapHot') || null
        });
        applyHeatmapDataTransformControlState(
          resolveHeatmapDataTransformControlStateForView(
            hot.__heatmapDataViewsManager?.getActiveView?.() || null,
            hot.__heatmapDataViewsManager || null
          )
        );
        syncHeatmapActiveDataViewFromHot(hot, 'activate-tab');
      }
    }
    if(typeof state.layout?.syncPanels === 'function'){
      state.layout.syncPanels({ skipSchedule: true });
    }
    ensureHeatmapTextResizeObserver();
    if(options.passive !== true){
      scheduleHeatmapDeferredDrawReplay('activate-tab');
    }else{
      const drawRuntime = getHeatmapDrawRuntime(activationSession, { seedFromActive: false });
      const hasPendingDraw = !!drawRuntime?.deferredOptions;
      if(hasPendingDraw){
        scheduleHeatmapDeferredDrawReplay('activate-tab-passive-pending');
      }else{
        applyHeatmapTextAspect('activate-tab-passive-owner-projection');
      }
    }
    const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tabLike || null, 'heatmap')
      || resolveHeatmapRoot(tabLike || null)
      || global.document;
    heatmap.__domSentinel = mountedRoot?.querySelector?.('#heatmapLoadExample')
      || getHeatmapNodeById('heatmapLoadExample')
      || null;
    captureHeatmapSessionStateFromActive(activationSession || getHeatmapProjectionSession({ reason: 'heatmap-projection-mutation' }), { reason: 'heatmap-activation-state-complete' });
  }

  heatmap.activateTab = Shared.componentLifecycle?.bindTabActivation?.({
    component: heatmap,
    componentKey: 'heatmap',
    resolveRoot: tabLike => resolveHeatmapRoot(tabLike || null) || state.root || null,
    setRoot: (root, meta = {}) => {
      const targetTabId = normalizeHeatmapSessionTabId(meta?.tab || meta?.tabId || heatmap.__boundTabId || null, meta);
      const targetSession = targetTabId
        ? getHeatmapSession(targetTabId, {
            ...(meta || {}),
            tabId: targetTabId,
            root: root || null,
            reason: meta?.reason || 'heatmap-activation-root-stage'
          }, { create: true })
        : null;
      if(targetSession && root){
        targetSession.root = root;
        targetSession.refs.root = root;
        targetSession.updatedAt = Date.now();
      }
    },
    ensureBindings: (tabLike, meta) => ensureHeatmapDomBindings(tabLike, meta),
    init: options => heatmap.init(options),
    afterReady: (tabLike, meta = {}) => {
      if(!heatmap.ready){
        return;
      }
      const passive = !!(meta?.suppressDraw || meta?.suppressAutoDraw || meta?.liveDomFastPath || meta?.passiveControls);
      bindHeatmapSessionForTab(tabLike || meta?.tabId || null, { ...(meta || {}), reason: meta?.reason || 'heatmap-activate-bind-session' });
      applyExistingHeatmapOwnedRuntimeRecord(tabLike || meta?.tabId || null, { ...(meta || {}), reason: meta?.reason || 'heatmap-activate-apply-owned-runtime' });
      syncHeatmapActivationState(tabLike || meta?.tabId || null, { passive });
    },
    getSentinel: () => {
      const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(getHeatmapProjectionTabId() || null, 'heatmap')
        || resolveHeatmapRoot(getHeatmapProjectionTabId() || null)
        || global.document;
      return mountedRoot?.querySelector?.('#heatmapLoadExample')
        || getHeatmapNodeById('heatmapLoadExample')
        || null;
    }
  }) || function activateTab(tab, meta = {}){
    const targetTabId = (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
    heatmap.__boundTabId = targetTabId || getHeatmapProjectionTabId() || null;
    state.root = resolveHeatmapRoot(tab || targetTabId || null) || state.root || null;
    bindHeatmapSessionForTab(tab || targetTabId || null, { ...(meta || {}), tabId: targetTabId || null, reason: meta?.reason || 'heatmap-activate-fallback-bind-session' });
    if(ensureHeatmapDomBindings(tab)){
      return;
    }
    if(!heatmap.ready){
      heatmap.init({ root: state.root || undefined, tabId: targetTabId || undefined, reason: meta?.reason || 'activate-tab' });
    }
    syncHeatmapActivationState(tab || targetTabId || null);
  };

  function snapshotHeatmapOwnedRuntime(session){
    const snapshot = cloneSimple(session.state);
    snapshot.lastStats = cloneSimple(session.results.stats);
    snapshot.statsPanelModel = normalizeHeatmapStatsPanelModel(session.results.statsPanelModel);
    snapshot.renderState = cloneSimple(session.cache.renderRuntime);
    return snapshot;
  }

  heatmap.captureRuntimeState = function captureRuntimeState(meta = {}){
    const captureOwner = Shared.componentLifecycle.resolveComponentRuntimeOwner('heatmap', meta);
    if(!captureOwner){ return null; }
    meta = captureOwner;
    const requestedSession = getHeatmapSession(meta.tabId, meta, { create: false, fallbackActive: false });
    if(!requestedSession){ return null; }
    const activeSession = getActiveHeatmapSessionForState();
    const sessionSnapshot = requestedSession === activeSession
      ? captureHeatmapSessionStateFromActive(requestedSession, {
          ...(meta || {}),
          reason: meta.reason || 'heatmap-runtime-capture'
        })
      : ensureHeatmapSessionOwnershipShape(requestedSession);
    const snapshot = snapshotHeatmapOwnedRuntime(sessionSnapshot);
    debugLog('Debug: heatmap runtime snapshot captured', {
      tabId: sessionSnapshot?.tabId || meta?.tabId || getHeatmapProjectionTabId() || null,
      fromActive: requestedSession === activeSession,
      reason: meta.reason || 'heatmap-runtime-capture'
    });
    return Shared.componentLifecycle.rememberComponentRuntimeSnapshot('heatmap', snapshot, {
      ...(meta || {}),
      reason: meta.reason || 'heatmap-runtime-capture'
    });
  };

  heatmap.applyRuntimeState = function applyRuntimeState(snapshot, meta = {}){
    const restore = Shared.componentLifecycle.prepareComponentRuntimeRestore('heatmap', snapshot, meta);
    if(!restore){ return false; }
    ({ snapshot, meta } = restore);
    const resolvedSnapshot = resolveHeatmapOwnedRuntimeSnapshot(snapshot, meta);
    if(!resolvedSnapshot || typeof resolvedSnapshot !== 'object'){
      return false;
    }
    const session = setHeatmapSessionStateFromRuntimeRecord(resolvedSnapshot, {
      ...(meta || {}),
      reason: meta.reason || 'heatmap-runtime-apply-session-state',
      preservePayloadState: meta.preservePayloadState === true
    }) || bindHeatmapSessionForTab(meta?.tab || meta?.tabId || getHeatmapProjectionTabId() || null, meta);
    const isActiveOwner = !!session && isHeatmapSessionActiveForModuleState(session);
    if(isActiveOwner){
      // Durable runtime restore and transient scheduler ownership are separate. Activation may
      // apply the saved owner snapshot immediately before replaying a draw that was deferred
      // while the tab was inactive; clearing that queue here loses legitimate owner work.
      // Scatter follows the same separation between restored state and scheduler runtime.
      applyHeatmapSessionStateToActive(session, { syncUi: true });
    }else if(!session){
      applyHeatmapTabContextSnapshot(resolvedSnapshot, { syncUi: true });
    }else{
      debugLog('Debug: heatmap inactive runtime snapshot stored without active projection', {
        tabId: session.tabId || null,
        activeTabId: getHeatmapActiveTabId() || null,
        reason: meta.reason || 'heatmap-runtime-apply'
      });
    }
    // Payload-preserving hydration reconciles two inputs into a new owner state.
    // Publish that state, not the pre-hydration record that subsequent activation
    // would otherwise replay. An unchanged restore retains its original provenance.
    const committedSnapshot = meta.preservePayloadState === true && session
      ? snapshotHeatmapOwnedRuntime(session)
      : resolvedSnapshot;
    return !!Shared.componentLifecycle.rememberComponentRuntimeSnapshot(heatmap, committedSnapshot, {
      ...(meta || {}),
      reason: meta.reason || 'heatmap-runtime-apply'
    });
  };

  function deactivateHeatmapOwner(tab, meta = {}){
    const tabId = normalizeHeatmapSessionTabId(tab, meta) || getHeatmapProjectionTabId() || null;
    const session = tabId
      ? getHeatmapSession(tabId, {
          ...(meta || {}),
          tabId,
          reason: meta?.reason || 'heatmap-deactivate-session'
        }, { create: false })
      : getActiveHeatmapSessionForState();
    const ownerRoot = session?.root
      || Shared.workspaceTabs?.getMountedRoot?.(tabId || null, 'heatmap')
      || null;
    const ownerSvg = heatmapNodeBelongsToRoot(session?.refs?.svg, ownerRoot)
      ? session.refs.svg
      : ownerRoot?.querySelector?.('#heatmapSvg') || null;
    const ownerSvgBox = heatmapNodeBelongsToRoot(session?.refs?.svgBox, ownerRoot)
      ? session.refs.svgBox
      : ownerSvg?.closest?.('.svgbox') || null;

    const drawRuntimeBeforeDeactivate = session
      ? getHeatmapDrawRuntime(session, { seedFromActive: isHeatmapSessionActiveForModuleState(session) })
      : null;
    const queuedBeforeDeactivate = drawRuntimeBeforeDeactivate
      ? mergeHeatmapDrawOptionState(
          drawRuntimeBeforeDeactivate.deferredOptions,
          drawRuntimeBeforeDeactivate.requestOptions,
          { preservePreviousReason: 'view-only' }
        )
      : null;
    const hasQueuedDraw = !!Object.keys(queuedBeforeDeactivate || {}).length;
    clearHeatmapDeferredDrawReplay(session);
    cancelHeatmapMaterialization(session, meta?.reason || 'heatmap-tab-deactivated');
    scheduleHeatmapFontRefresh.clear(tabId);
    scheduleHeatmapResizeRefresh.clear(tabId);
    scheduleHeatmapCanvasLiveResizeProjection.clear(tabId);
    markHeatmapCanvasResizeReuse(false, ownerSvg);
    clearHeatmapCanvasLiveResizeProjection(ownerSvg);
    if(ownerSvgBox?.dataset){
      delete ownerSvgBox.dataset.heatmapResizeActive;
      delete ownerSvgBox.dataset.heatmapResizeObserveMutedUntil;
    }
    if(session){
      updateHeatmapDrawRuntime(session, runtime => {
        runtime.scheduled = false;
        runtime.requestOptions = null;
        runtime.inProgress = false;
        runtime.deferredOptions = hasQueuedDraw ? normalizeHeatmapQueuedDrawOptions(queuedBeforeDeactivate) : null;
        runtime.deferredDrawReplayHandle = null;
        runtime.lastStatus = hasQueuedDraw ? 'deferred' : 'idle';
        runtime.token = (Number(runtime.token) || 0) + 1;
      }, { seedFromActive: false });
    }
    disconnectHeatmapResizeObserver(ownerRoot);
    debugLog('Debug: heatmap tab deactivated', {
      tabId,
      drawToken: session?.timers?.drawRuntime?.token ?? state.drawToken,
      reason: meta?.reason || 'deactivate-tab'
    });
    return true;
  }

  heatmap.deactivateTab = Shared.componentLifecycle?.createDeactivateHandler?.({
    component: heatmap,
    componentKey: 'heatmap',
    cancel: deactivateHeatmapOwner
  }) || deactivateHeatmapOwner;

  heatmap.disposeTab = function disposeHeatmapTab(tab, meta = {}){
    const tabId = normalizeHeatmapSessionTabId(tab, meta);
    if(!tabId){
      return false;
    }
    const session = getHeatmapSession(tabId, {
      ...(meta || {}),
      tabId,
      reason: meta?.reason || 'heatmap-dispose-session'
    }, { create: false });
    deactivateHeatmapOwner(tabId, {
      ...(meta || {}),
      tabId,
      reason: meta?.reason || 'dispose-tab'
    });
    heatmapDataToolbarLastActivationByTabId.delete(tabId);
    session?.workers?.clear?.();
    session?.listeners?.clear?.();
    if(projectedHeatmapSession?.tabId === tabId){
      projectedHeatmapSession = null;
      heatmap.__boundTabId = null;
      if(!session?.root || state.root === session.root){
        state.root = null;
        state.hot = null;
        state.svg = null;
        state.svgBox = null;
        state.statsEl = null;
        state.layout = null;
        state.emptyPlotNoticeEl = null;
        notesState.control = null;
        replaceHeatmapActiveControlRefs(null);
      }
    }
    heatmapSessionsByTabId.delete(tabId);
    debugLog('Debug: heatmap tab disposed', {
      tabId,
      reason: meta?.reason || 'dispose-tab'
    });
    return true;
  };

  function restoreChildren(node, payload){
    if(!node || !payload || !payload.fragment){ return false; }
    while(node.firstChild){
      node.removeChild(node.firstChild);
    }
    node.appendChild(payload.fragment);
    return true;
  }

  const HEATMAP_SVG_ROOT_ATTRIBUTES = Object.freeze([
    'viewBox',
    'preserveAspectRatio',
    'text-rendering',
    HEATMAP_RENDER_COMPLETE_ATTRIBUTE,
    HEATMAP_RENDER_STATE_ATTRIBUTE,
    HEATMAP_ROW_LAYOUT_ATTRIBUTE,
    'data-heatmap-model-type',
    'data-heatmap-cell-render-mode'
  ]);
  const HEATMAP_SVG_ROOT_STYLES = Object.freeze(['display']);

  function resolveHeatmapRenderCacheForPreview(tab){
    const candidates = [
      tab?.renderCache?.cache,
      tab?.renderCache,
      tab?.archiveRenderCache?.cache,
      tab?.archiveRenderCache
    ];
    return candidates.find(candidate => candidate && typeof candidate === 'object' && (
      candidate.plot?.fragment
      || candidate.svg?.fragment
      || candidate.graph?.fragment
      || candidate.preview?.fragment
    )) || null;
  }

  function reconstructHeatmapPreviewSvgFromCache(tab){
    const cache = resolveHeatmapRenderCacheForPreview(tab);
    if(!cache){
      return null;
    }
    const payload = cache.plot || cache.svg || cache.graph || cache.preview || null;
    const fragment = payload?.fragment || null;
    if(!fragment || typeof fragment.cloneNode !== 'function'){
      return null;
    }
    try{
      const doc = global.document;
      const cachedSvg = fragment.querySelector?.('#heatmapSvg, svg') || null;
      if(cachedSvg && typeof cachedSvg.innerHTML === 'string' && cachedSvg.innerHTML.trim()){
        return cachedSvg;
      }
      if(!doc || typeof doc.createElementNS !== 'function'){
        return null;
      }
      const reconstructed = doc.createElementNS(NS, 'svg');
      reconstructed.setAttribute('id', 'heatmapSvg');
      const svgRootState = cache.svgRootState || tab?.renderCache?.cache?.svgRootState || tab?.archiveRenderCache?.cache?.svgRootState || null;
      Shared.graphViewport.restoreSvgRootState(reconstructed, svgRootState, {
        attributes: HEATMAP_SVG_ROOT_ATTRIBUTES,
        styles: HEATMAP_SVG_ROOT_STYLES
      });
      if(!reconstructed.hasAttribute('preserveAspectRatio')){
        reconstructed.setAttribute('preserveAspectRatio', 'xMinYMid meet');
      }
      const clonedFragment = fragment.cloneNode(true);
      reconstructed.appendChild(clonedFragment);
      if(!reconstructed.getAttribute('viewBox')){
        const scene = reconstructed.querySelector?.('[data-heatmap-scene-width][data-heatmap-scene-height]') || null;
        const sceneWidth = Number(scene?.getAttribute?.('data-heatmap-scene-width'));
        const sceneHeight = Number(scene?.getAttribute?.('data-heatmap-scene-height'));
        const layoutWidth = Number(tab?.layoutState?.graph?.widthPx || tab?.layout?.graphWidthPx || tab?.previewMeta?.width);
        const layoutHeight = Number(tab?.layoutState?.graph?.heightPx || tab?.layout?.graphHeightPx || tab?.previewMeta?.height);
        const width = Number.isFinite(sceneWidth) && sceneWidth > 0
          ? sceneWidth
          : (Number.isFinite(layoutWidth) && layoutWidth > 0 ? layoutWidth : 427);
        const height = Number.isFinite(sceneHeight) && sceneHeight > 0
          ? sceneHeight
          : (Number.isFinite(layoutHeight) && layoutHeight > 0 ? layoutHeight : 427);
        reconstructed.setAttribute('viewBox', `0 0 ${width} ${height}`);
      }
      reconstructed.setAttribute('data-workspace-tab-id', String(tab?.id || ''));
      reconstructed.setAttribute('data-preview-cache-source', 'heatmap');
      return typeof reconstructed.innerHTML === 'string' && reconstructed.innerHTML.trim()
        ? reconstructed
        : null;
    }catch(err){
      debugLog('Debug: heatmap preview cache reconstruct error', {
        tabId: tab?.id || null,
        message: err?.message || String(err)
      });
      return null;
    }
  }

  function resolveHeatmapPreviewSourceSvg(tab){
    // Read-only preview source. Inactive previews use only their mounted owner root or
    // owner-scoped render cache; they never fall back to the currently projected Heatmap DOM.
    const activeTabId = global.Main?.session?.workspaceState?.activeTabId || null;
    const targetTabId = tab?.id || null;
    if(targetTabId && targetTabId !== activeTabId){
      const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(targetTabId, 'heatmap') || null;
      const mountedSvg = mountedRoot?.querySelector?.('#heatmapSvg, .svgbox svg') || null;
      if(mountedSvg && typeof mountedSvg.innerHTML === 'string' && mountedSvg.innerHTML.trim()){
        return mountedSvg;
      }
      return reconstructHeatmapPreviewSvgFromCache(tab);
    }
    if(!targetTabId || targetTabId === activeTabId){
      const session = targetTabId
        ? getHeatmapSession(targetTabId, { tabId: targetTabId, reason: 'heatmap-preview-source' }, { create: false })
        : getActiveHeatmapSessionForState();
      const ownerRoot = session?.root || resolveHeatmapRoot(targetTabId || null) || null;
      const sessionSvg = heatmapNodeBelongsToRoot(session?.refs?.svg, ownerRoot) ? session.refs.svg : null;
      const rootSvg = ownerRoot?.querySelector?.('#heatmapSvg, .svgbox svg') || null;
      const projectedSvg = heatmapNodeBelongsToRoot(state.svg, ownerRoot) ? state.svg : null;
      const liveSvg = sessionSvg || rootSvg || projectedSvg;
      if(liveSvg && typeof liveSvg.innerHTML === 'string' && liveSvg.innerHTML.trim()){
        return liveSvg;
      }
    }
    return null;
  }

  function readHeatmapLayerNumber(layer, name, fallback = NaN){
    const value = Number(layer?.getAttribute?.(name));
    return Number.isFinite(value) ? value : fallback;
  }

  function resolveHeatmapCanvasVectorExportState(sourceLayer){
    if(sourceLayer?.__heatmapCanvasVectorExportState){
      return sourceLayer.__heatmapCanvasVectorExportState;
    }
    const sourceSvg = sourceLayer?.closest?.('svg') || null;
    const ownerTabId = String(
      sourceSvg?.dataset?.fontTabId
      || sourceSvg?.dataset?.workspaceTabId
      || sourceLayer?.closest?.('[data-workspace-tab-id]')?.getAttribute?.('data-workspace-tab-id')
      || ''
    ).trim();
    const session = ownerTabId
      ? getHeatmapSession(ownerTabId, { tabId: ownerTabId, reason: 'heatmap-vector-export-owner' }, { create: false })
      : getActiveHeatmapSessionForState();
    if(ownerTabId && !session){
      return null;
    }
    const runtime = getHeatmapRenderRuntime(session, { seedFromActive: !ownerTabId && !session });
    const model = runtime?.lastRenderModel || getHeatmapActiveRenderModel(session);
    const viewOptions = runtime?.lastViewOptions || state.lastViewOptions;
    const payload = model?.type === 'values' && viewOptions
      ? buildDrawPayloadFromModel(model, viewOptions)
      : null;
    if(!payload || payload.modelType !== 'values'){
      return null;
    }
    const rowCount = payload.orderedRowLabels.length;
    const columnCount = payload.orderedColumnLabels.length;
    const cellSize = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-cell-size', payload.cellSize);
    const cellWidth = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-cell-width', cellSize);
    const cellHeight = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-cell-height', cellSize);
    const dataStartX = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-data-start-x', 0);
    const dataStartY = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-data-start-y', 0);
    const appearance = Shared.colorSchemes?.resolveThemeState?.('heatmap', {
      config: {
        colorScheme: session?.state?.colorScheme || sourceSvg?.dataset?.colorScheme || getDefaultHeatmapColorScheme()
      }
    }) || null;
    return {
      orderedCells: payload.orderedCells,
      rowCount,
      columnCount,
      cellSize,
      cellWidth,
      cellHeight,
      dataStartX,
      dataStartY,
      heatmapWidth: readHeatmapLayerNumber(sourceLayer, 'data-heatmap-width', columnCount * cellWidth),
      heatmapHeight: readHeatmapLayerNumber(sourceLayer, 'data-heatmap-height', rowCount * cellHeight),
      cellValueFontSize: readHeatmapLayerNumber(sourceLayer, 'data-heatmap-cell-font-size', Math.max(4, Math.floor(Math.min(cellWidth, cellHeight) * 0.7))),
      showCellText: sourceLayer?.getAttribute?.('data-heatmap-show-cell-text') === 'true',
      showCellGrid: sourceLayer?.getAttribute?.('data-heatmap-show-cell-grid') === 'true',
      appearance
    };
  }

  function buildHeatmapCellPathSegment(x, y, width, height){
    return `M${formatHeatmapExportNumber(x)} ${formatHeatmapExportNumber(y)}h${formatHeatmapExportNumber(width)}v${formatHeatmapExportNumber(height)}h-${formatHeatmapExportNumber(width)}Z`;
  }

  function populateHeatmapVectorCellLayer(sourceLayer, cloneLayer){
    const vectorState = resolveHeatmapCanvasVectorExportState(sourceLayer);
    const doc = cloneLayer?.ownerDocument || global.document;
    if(!vectorState || !cloneLayer || !doc){
      return false;
    }
    const appearanceAdapter = Shared.themeRuntime?.createAppearanceAdapter?.(vectorState.appearance) || null;
    while(cloneLayer.firstChild){
      cloneLayer.removeChild(cloneLayer.firstChild);
    }
    const fillBuckets = new Map();
    const textFragment = doc.createDocumentFragment();
    let cellCount = 0;
    let textCount = 0;
    for(let rowIndex = 0; rowIndex < vectorState.rowCount; rowIndex += 1){
      for(let columnIndex = 0; columnIndex < vectorState.columnCount; columnIndex += 1){
        const cell = vectorState.orderedCells[rowIndex]?.[columnIndex] || {};
        const x = vectorState.dataStartX + columnIndex * vectorState.cellWidth;
        const y = vectorState.dataStartY + rowIndex * vectorState.cellHeight;
        const sourceFill = cell.fill || '#d0d0d0';
        const fill = appearanceAdapter?.resolvePaint(sourceFill, 'quantitative') || sourceFill;
        let segments = fillBuckets.get(fill);
        if(!segments){
          segments = [];
          fillBuckets.set(fill, segments);
        }
        segments.push(buildHeatmapCellPathSegment(x, y, vectorState.cellWidth, vectorState.cellHeight));
        cellCount += 1;
        const cellText = String(cell.displayText || '').trim();
        if(vectorState.showCellText && cellText){
          const text = doc.createElementNS(NS, 'text');
          text.setAttribute('x', formatHeatmapSvgNumber(x + vectorState.cellWidth / 2));
          text.setAttribute('y', formatHeatmapSvgNumber(y + vectorState.cellHeight / 2));
          text.setAttribute('text-anchor', 'middle');
          text.setAttribute('dominant-baseline', 'middle');
          text.setAttribute('font-size', String(vectorState.cellValueFontSize));
          text.setAttribute('fill', appearanceAdapter?.resolveTextColor(fill) || textColorForBackground(fill));
          text.setAttribute('data-heatmap-cell-fill', sourceFill);
          text.setAttribute('data-heatmap-cell-value', '1');
          text.setAttribute('data-font-role', 'cellValue');
          text.setAttribute('data-font-key', `cell-${rowIndex}-${columnIndex}`);
          chartStyle.setSvgMathText(text, cellText);
          textFragment.appendChild(text);
          textCount += 1;
        }
      }
    }
    const pathFragment = doc.createDocumentFragment();
    fillBuckets.forEach((segments, fill) => {
      if(!segments.length){
        return;
      }
      const path = doc.createElementNS(NS, 'path');
      path.setAttribute('d', segments.join(''));
      path.setAttribute('fill', fill);
      if(vectorState.showCellGrid){
        path.setAttribute('stroke', '#fff');
        path.setAttribute('stroke-width', '1');
        path.setAttribute('vector-effect', 'non-scaling-stroke');
      }
      path.setAttribute('data-heatmap-vector-cell-bucket', '1');
      pathFragment.appendChild(path);
    });
    cloneLayer.appendChild(pathFragment);
    cloneLayer.appendChild(textFragment);
    cloneLayer.setAttribute('data-render-mode', 'vector-export');
    cloneLayer.setAttribute('data-heatmap-vector-cell-count', String(cellCount));
    cloneLayer.setAttribute('data-heatmap-vector-text-count', String(textCount));
    cloneLayer.removeAttribute('data-resize-reused');
    return cellCount > 0;
  }

  function resolveHeatmapRasterExportHref(sourceLayer){
    const canvas = sourceLayer?.querySelector?.('canvas') || null;
    if(canvas && typeof canvas.toDataURL === 'function'){
      try{
        return canvas.toDataURL('image/png');
      }catch(err){
        debugLog('Debug: heatmap raster export canvas serialization failed', {
          message: err?.message || String(err)
        });
      }
    }
    const image = sourceLayer?.querySelector?.(
      'img[data-graphitix-render-cache-canvas-bitmap="true"], img[data-preview-canvas-bitmap="true"], image'
    ) || null;
    return image?.getAttribute?.('src')
      || image?.getAttribute?.('href')
      || image?.getAttributeNS?.('http://www.w3.org/1999/xlink', 'href')
      || null;
  }

  function populateHeatmapRasterImageCellLayer(sourceLayer, cloneLayer){
    const doc = cloneLayer?.ownerDocument || global.document;
    const href = resolveHeatmapRasterExportHref(sourceLayer);
    if(!doc || !cloneLayer || !href){
      return false;
    }
    const dataStartX = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-data-start-x', 0);
    const dataStartY = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-data-start-y', 0);
    const heatmapWidth = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-width', 0);
    const heatmapHeight = readHeatmapLayerNumber(sourceLayer, 'data-heatmap-height', 0);
    if(!(heatmapWidth > 0) || !(heatmapHeight > 0)){
      return false;
    }
    while(cloneLayer.firstChild){
      cloneLayer.removeChild(cloneLayer.firstChild);
    }
    const image = doc.createElementNS(NS, 'image');
    image.setAttribute('x', formatHeatmapSvgNumber(dataStartX));
    image.setAttribute('y', formatHeatmapSvgNumber(dataStartY));
    image.setAttribute('width', formatHeatmapSvgNumber(heatmapWidth));
    image.setAttribute('height', formatHeatmapSvgNumber(heatmapHeight));
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('href', href);
    image.setAttributeNS('http://www.w3.org/1999/xlink', 'href', href);
    image.setAttribute('data-heatmap-raster-export', '1');
    cloneLayer.appendChild(image);
    cloneLayer.setAttribute('data-render-mode', 'raster-export');
    cloneLayer.removeAttribute('data-resize-reused');
    return true;
  }

  function resolveHeatmapPreviewViewBox(svg){
    const raw = String(svg?.getAttribute?.('viewBox') || '').trim();
    const values = raw.split(/[\s,]+/).map(Number);
    if(values.length === 4 && values.every(Number.isFinite) && values[2] > 0 && values[3] > 0){
      return { x: values[0], y: values[1], width: values[2], height: values[3] };
    }
    const width = Number(svg?.getAttribute?.('width')) || Number(svg?.clientWidth) || 427;
    const height = Number(svg?.getAttribute?.('height')) || Number(svg?.clientHeight) || 427;
    return { x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, height) };
  }

  function resolveHeatmapProjectionDimensions(sourceSvg){
    const viewBox = resolveHeatmapPreviewViewBox(sourceSvg);
    const svgBox = sourceSvg?.closest?.('.svgbox') || null;
    const svgRect = sourceSvg?.getBoundingClientRect?.() || null;
    const boxRect = svgBox?.getBoundingClientRect?.() || null;
    const svgDisplayWidth = Number(svgRect?.width);
    const svgDisplayHeight = Number(svgRect?.height);
    const boxDisplayWidth = Number(boxRect?.width);
    const boxDisplayHeight = Number(boxRect?.height);
    const displayWidth = Number.isFinite(svgDisplayWidth) && svgDisplayWidth > 0
      ? svgDisplayWidth
      : boxDisplayWidth;
    const displayHeight = Number.isFinite(svgDisplayHeight) && svgDisplayHeight > 0
      ? svgDisplayHeight
      : boxDisplayHeight;
    const resizerWidth = Number.parseFloat(svgBox?.dataset?.resizerWidth || '');
    const resizerHeight = Number.parseFloat(svgBox?.dataset?.resizerHeight || '');
    const styleWidth = Number.parseFloat(svgBox?.style?.width || '');
    const styleHeight = Number.parseFloat(svgBox?.style?.height || '');
    const panelWidth = (Number.isFinite(displayWidth) && displayWidth > 0 ? displayWidth : null)
      || (Number.isFinite(resizerWidth) && resizerWidth > 0 ? resizerWidth : null)
      || (Number.isFinite(styleWidth) && styleWidth > 0 ? styleWidth : null)
      || (Number(sourceSvg?.clientWidth) > 0 ? Number(sourceSvg.clientWidth) : null)
      || viewBox.width
      || 427;
    const panelHeight = (Number.isFinite(displayHeight) && displayHeight > 0 ? displayHeight : null)
      || (Number.isFinite(resizerHeight) && resizerHeight > 0 ? resizerHeight : null)
      || (Number.isFinite(styleHeight) && styleHeight > 0 ? styleHeight : null)
      || (Number(sourceSvg?.clientHeight) > 0 ? Number(sourceSvg.clientHeight) : null)
      || viewBox.height
      || 427;
    return {
      viewBox,
      panelWidth: Math.max(1, panelWidth),
      panelHeight: Math.max(1, panelHeight)
    };
  }

  function cloneHeatmapSvgBase(sourceSvg, options = {}){
    if(!sourceSvg || typeof sourceSvg.cloneNode !== 'function'){
      return null;
    }
    const clone = sourceSvg.cloneNode(true);
    if(clone.dataset){
      delete clone.dataset.heatmapCanvasResizeReuse;
      delete clone.dataset.heatmapLiveResizeProjection;
    }
    clone.querySelectorAll?.('[data-resize-reused]')?.forEach?.(node => node.removeAttribute('data-resize-reused'));
    if(clone.style){
      clone.style.width = '';
      clone.style.height = '';
    }
    const ownerTabId = String(
      options.ownerTabId
      || sourceSvg.dataset?.fontTabId
      || sourceSvg.dataset?.workspaceTabId
      || ''
    ).trim();
    if(ownerTabId){
      clone.setAttribute('data-workspace-tab-id', ownerTabId);
      if(clone.dataset){
        clone.dataset.fontTabId = ownerTabId;
        clone.dataset.workspaceTabId = ownerTabId;
      }
    }
    return clone;
  }

  function cloneHeatmapPreviewProjection(sourceSvg, options = {}){
    const clone = cloneHeatmapSvgBase(sourceSvg, options);
    if(!clone){
      return null;
    }
    const { viewBox, panelWidth, panelHeight } = resolveHeatmapProjectionDimensions(sourceSvg);
    const preserveAspect = String(sourceSvg.getAttribute?.('preserveAspectRatio') || 'xMinYMid meet').trim().toLowerCase();
    const stretched = preserveAspect === 'none';
    const dimensionsDiffer = Math.abs(panelWidth - viewBox.width) > 0.5
      || Math.abs(panelHeight - viewBox.height) > 0.5;
    if(dimensionsDiffer && viewBox.width > 0 && viewBox.height > 0){
      let scaleX = panelWidth / viewBox.width;
      let scaleY = panelHeight / viewBox.height;
      let offsetX = 0;
      let offsetY = 0;
      if(!stretched){
        const scale = Math.min(scaleX, scaleY);
        scaleX = scale;
        scaleY = scale;
        const alignment = preserveAspect.match(/x(min|mid|max)y(min|mid|max)/i);
        const alignX = alignment?.[1]?.toLowerCase() || 'mid';
        const alignY = alignment?.[2]?.toLowerCase() || 'mid';
        const remainingX = panelWidth - viewBox.width * scale;
        const remainingY = panelHeight - viewBox.height * scale;
        offsetX = alignX === 'min' ? 0 : alignX === 'max' ? remainingX : remainingX / 2;
        offsetY = alignY === 'min' ? 0 : alignY === 'max' ? remainingY : remainingY / 2;
      }
      const doc = sourceSvg.ownerDocument || global.document;
      const wrapper = doc?.createElementNS?.(NS, 'g') || null;
      if(!wrapper){
        return null;
      }
      wrapper.setAttribute(
        'transform',
        `matrix(${formatHeatmapExportNumber(scaleX)},0,0,${formatHeatmapExportNumber(scaleY)},${formatHeatmapExportNumber(offsetX - viewBox.x * scaleX)},${formatHeatmapExportNumber(offsetY - viewBox.y * scaleY)})`
      );
      while(clone.firstChild){
        wrapper.appendChild(clone.firstChild);
      }
      clone.appendChild(wrapper);
      clone.setAttribute('viewBox', `0 0 ${formatHeatmapExportNumber(panelWidth)} ${formatHeatmapExportNumber(panelHeight)}`);
      clone.setAttribute('preserveAspectRatio', 'none');
    }
    clone.setAttribute('width', String(Math.round(panelWidth)));
    clone.setAttribute('height', String(Math.round(panelHeight)));
    return clone;
  }

  function buildHeatmapExportSvgFromSource(sourceSvg, options = {}){
    const clone = cloneHeatmapSvgBase(sourceSvg, {
      ownerTabId: options.ownerTabId
    });
    if(!clone){
      return null;
    }
    Shared.exportProjection?.attachSource?.(clone, sourceSvg);
    populateHeatmapExportLabelGroups(sourceSvg, clone);
    const sourceLayers = Array.from(sourceSvg.querySelectorAll?.(
      '[data-export-layer="heatmap-cells"][data-render-mode="canvas"]'
    ) || []);
    const cloneLayers = Array.from(clone.querySelectorAll?.(
      '[data-export-layer="heatmap-cells"][data-render-mode="canvas"]'
    ) || []);
    const count = Math.min(sourceLayers.length, cloneLayers.length);
    let vectorLayerCount = 0;
    let rasterLayerCount = 0;
    for(let index = 0; index < count; index += 1){
      if(populateHeatmapVectorCellLayer(sourceLayers[index], cloneLayers[index])){
        vectorLayerCount += 1;
      }else if(populateHeatmapRasterImageCellLayer(sourceLayers[index], cloneLayers[index])){
        rasterLayerCount += 1;
      }
    }
    const convertedCount = vectorLayerCount + rasterLayerCount;
    if(sourceLayers.length && convertedCount !== sourceLayers.length){
      debugLog('Debug: heatmap export projection incomplete', {
        sourceLayers: sourceLayers.length,
        cloneLayers: cloneLayers.length,
        vectorLayerCount,
        rasterLayerCount
      });
      return null;
    }
    const projection = !sourceLayers.length
      ? 'svg'
      : (rasterLayerCount ? 'raster-matrix-fallback' : 'vector-matrix');
    clone.setAttribute('data-heatmap-export-projection', projection);
    return clone;
  }

  function buildHeatmapPreviewSvgFromSource(sourceSvg, options = {}){
    const clone = cloneHeatmapPreviewProjection(sourceSvg, {
      ownerTabId: options.ownerTabId
    });
    if(!clone){
      return null;
    }
    const sourceLayers = Array.from(sourceSvg.querySelectorAll?.(
      '[data-export-layer="heatmap-cells"][data-render-mode="canvas"]'
    ) || []);
    const cloneLayers = Array.from(clone.querySelectorAll?.(
      '[data-export-layer="heatmap-cells"][data-render-mode="canvas"]'
    ) || []);
    if(sourceLayers.length !== cloneLayers.length){
      return null;
    }
    for(let index = 0; index < sourceLayers.length; index += 1){
      if(!populateHeatmapRasterImageCellLayer(sourceLayers[index], cloneLayers[index])){
        return null;
      }
      cloneLayers[index].querySelector?.('image[data-heatmap-raster-export="1"]')
        ?.setAttribute?.('data-preview-canvas-bitmap', 'true');
    }
    clone.setAttribute('data-heatmap-preview-projection', 'rendered-panel');
    return clone;
  }

  heatmap.getPreviewSvg = function getPreviewSvg(tab){
    const sourceSvg = resolveHeatmapPreviewSourceSvg(tab);
    if(!sourceSvg){ return null; }
    return buildHeatmapPreviewSvgFromSource(sourceSvg, {
      ownerTabId: tab?.id || getHeatmapProjectionTabId() || sourceSvg.dataset?.fontTabId || null
    }) || sourceSvg;
  };

  heatmap.getExportSvg = function getExportSvg(){
    const sourceSvg = resolveHeatmapPreviewSourceSvg();
    if(!sourceSvg){ return null; }
    return buildHeatmapExportSvgFromSource(sourceSvg, {
      ownerTabId: getHeatmapProjectionTabId() || sourceSvg.dataset?.fontTabId || null
    });
  };


  function resolveHeatmapRenderCacheSession(meta = {}, options = {}){
    const source = meta && typeof meta === 'object' ? meta : {};
    if(source.session){
      return ensureHeatmapSessionOwnershipShape(source.session);
    }
    const tabLike = source.tab || source.tabId || source.workspaceTabId || null;
    if(tabLike){
      return getHeatmapSession(tabLike, {
        ...source,
        reason: source.reason || 'heatmap-render-cache-session'
      }, { create: options.create === true });
    }
    return options.fallbackActive === false ? null : getActiveHeatmapSessionForState();
  }

  function resolveHeatmapRenderCacheTargets(meta = {}, options = {}){
    const session = resolveHeatmapRenderCacheSession(meta, options);
    const tabId = session?.tabId || normalizeHeatmapSessionTabId(meta?.tab || meta?.tabId || null, meta) || null;
    const explicitRoot = meta?.root && typeof meta.root.querySelector === 'function' ? meta.root : null;
    const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tabId, 'heatmap') || null;
    const root = explicitRoot
      || mountedRoot
      || session?.root
      || resolveHeatmapRoot(meta?.tab || tabId || null)
      || null;
    if(session && root){
      session.root = root;
      session.refs.root = root;
    }
    const svg = heatmapNodeBelongsToRoot(session?.refs?.svg, root)
      ? session.refs.svg
      : root?.querySelector?.('#heatmapSvg') || null;
    const stats = heatmapNodeBelongsToRoot(session?.refs?.statsEl, root)
      ? session.refs.statsEl
      : root?.querySelector?.('#heatmapStatsContent') || null;
    if(session){
      if(svg){ session.refs.svg = svg; }
      if(stats){ session.refs.statsEl = stats; }
    }
    return { session, tabId, root, svg, stats };
  }


  function isHeatmapOwnerContextCurrent(session, root, meta = {}){
    const owner = ensureHeatmapSessionOwnershipShape(session);
    const tabId = String(owner?.tabId || meta?.tabId || meta?.tab?.id || '').trim();
    if(!owner || !tabId || !root){
      return false;
    }
    const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tabId, 'heatmap') || null;
    if(mountedRoot && mountedRoot !== root){
      return false;
    }
    const workspaceActiveTabId = getHeatmapWorkspaceActiveTabId();
    if(workspaceActiveTabId && workspaceActiveTabId !== tabId){
      return false;
    }
    if(meta?.sessionGeneration && Shared.workspaceTabs?.isSessionCurrent){
      if(!Shared.workspaceTabs.isSessionCurrent('heatmap', tabId, meta.sessionGeneration)){
        return false;
      }
    }
    return true;
  }

  function isHeatmapExplicitOwnerOperation(meta = {}){
    return !!String(meta?.tabId || meta?.tab?.id || '').trim();
  }
  heatmap.captureRenderCache = function captureRenderCache(meta = {}){
    const { session: requestedSession, svg, stats } = resolveHeatmapRenderCacheTargets(meta, {
      create: false,
      fallbackActive: true
    });
    if(!requestedSession || !svg){
      debugLog('Debug: heatmap render cache capture skipped', {
        reason: !requestedSession ? 'missing-owner-session' : 'missing-owner-svg',
        tabId: meta?.tabId || meta?.tab?.id || null
      });
      return null;
    }
    if(!isHeatmapSessionActiveForModuleState(requestedSession)){
      debugLog('Debug: heatmap render cache capture skipped for inactive session', {
        tabId: requestedSession.tabId || null,
        reason: meta?.reason || 'capture-render-cache'
      });
      return null;
    }
    if(svg?.childElementCount > 0 && !hasCompleteHeatmapRenderFrame(svg)){
      debugLog('Debug: heatmap render cache capture skipped for incomplete frame', {
        tabId: requestedSession?.tabId || null,
        renderState: svg.getAttribute?.(HEATMAP_RENDER_STATE_ATTRIBUTE) || null
      });
      return null;
    }
    captureHeatmapStatsPanelModel(requestedSession.results?.statsPanelModel || requestedSession.state?.statsPanelModel || {}, requestedSession);
    const renderState = captureHeatmapRenderStateSnapshot(requestedSession);
    // Capture the owner state while the live statistics projection is still
    // attached. The render-state snapshot is durable session metadata; taking
    // it after detaching the cacheable children makes the empty live host look
    // authoritative and drops the primary statistics model on rollback.
    const svgCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(svg, {
      copyCanvasBitmaps: true
    }) || null;
    const statsCache = stats
      ? (Shared.componentLifecycle?.snapshotCacheableChildren?.(stats, {
        copyCanvasBitmaps: true
      }) || null)
      : null;
    if(!svgCache || (stats && !statsCache)){
      debugLog('Debug: heatmap render cache capture skipped', {
        reason: 'cache-snapshot-failed',
        tabId: requestedSession?.tabId || null
      });
      return null;
    }
    const svgRootState = Shared.graphViewport.captureSvgRootState(svg, {
      attributes: HEATMAP_SVG_ROOT_ATTRIBUTES,
      styles: HEATMAP_SVG_ROOT_STYLES
    });
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: heatmap render cache captured', {
        svgNodes: svgCache?.count || 0,
        statsNodes: statsCache?.count || 0,
        hasRenderState: !!renderState,
        hasSvgRootState: !!svgRootState,
        tabId: requestedSession?.tabId || null
      });
    }
    const complete = hasCompleteHeatmapRenderCache({ plot: svgCache, stats: statsCache, renderState, svgRootState });
    const extra = { renderModelVersion: HEATMAP_RENDER_MODEL_CACHE_VERSION };
    const cacheMeta = Shared.renderCacheSchema?.createMetadata?.({ component: 'heatmap', tabId: requestedSession.tabId, complete, extra })
      || { version: 2, component: 'heatmap', type: 'heatmap', tabId: requestedSession.tabId || null, complete, ...extra };
    const cache = { plot: svgCache, stats: statsCache, renderState, svgRootState, __graphitixRenderCache: cacheMeta };
    Object.defineProperty(cache, '__graphitixLiveDomPreserved', { value: true });
    return cache;
  };

  heatmap.canRestoreRenderCache = function canRestoreRenderCache(cache, meta = {}){
    const { session, svg } = resolveHeatmapRenderCacheTargets(meta, { create: false, fallbackActive: true });
    const ownerCurrent = isHeatmapOwnerContextCurrent(session, session?.root || svg?.closest?.('#heatmapPage') || meta?.root || null, meta);
    const ownerAvailable = isHeatmapExplicitOwnerOperation(meta)
      ? ownerCurrent
      : !!session && !!svg && isHeatmapSessionActiveForModuleState(session);
    if(!session || !svg || !ownerAvailable){
      if(meta?.validationStage === 'pre-ensure'){
        debugLog('Debug: heatmap render cache validation deferred until owner binding', {
          tabId: session?.tabId || meta?.tabId || meta?.tab?.id || null,
          hasSession: !!session,
          hasSvg: !!svg,
          ownerCurrent,
          reason: meta?.reason || null
        });
        return undefined;
      }
      debugLog('Debug: heatmap render cache restore rejected for unavailable owner', {
        tabId: session?.tabId || meta?.tabId || meta?.tab?.id || null,
        hasSession: !!session,
        hasSvg: !!svg,
        ownerCurrent,
        projectedOwner: !!session && isHeatmapSessionActiveForModuleState(session),
        reason: meta?.reason || null
      });
      return false;
    }
    const sharedValid = Shared.componentLifecycle?.validateRenderCache?.(cache, meta, {
      componentKey: 'heatmap',
      graph: { selectors: ['#heatmapSvg', 'svg', 'canvas'], markupPattern: /(<svg\b|id=["']heatmapSvg["']|<canvas\b)/i },
      graphFallbackSections: ['stats'],
      requiredSections: [],
      requireGraph: true
    }) ?? !!cache;
    const heatmapComplete = sharedValid && cache?.__graphitixRenderCache?.renderModelVersion === HEATMAP_RENDER_MODEL_CACHE_VERSION
      && hasCompleteHeatmapRenderCache(cache);
    if(sharedValid && !heatmapComplete){
      debugLog('Debug: heatmap render cache rejected as incomplete', {
        tabId: meta?.tabId || meta?.tab?.id || null,
        reason: meta?.reason || null
      });
    }
    return heatmapComplete;
  };

  function readHeatmapPositiveDimension(node, name){
    const attributeValue = Number(node?.getAttribute?.(name));
    if(Number.isFinite(attributeValue) && attributeValue > 0){
      return attributeValue;
    }
    const styleValue = Number.parseFloat(String(node?.style?.[name] || '').trim());
    if(Number.isFinite(styleValue) && styleValue > 0){
      return styleValue;
    }
    const rect = node?.getBoundingClientRect?.();
    const rectValue = Number(rect?.[name]);
    return Number.isFinite(rectValue) && rectValue > 0 ? rectValue : NaN;
  }

  function isHeatmapCanvasSurfaceReady(canvas){
    return !!canvas
      && Number(canvas.width) > 1
      && Number(canvas.height) > 1;
  }

  function isHeatmapRestorableBitmapImage(image){
    if(!image){
      return false;
    }
    const src = String(
      image.getAttribute?.('src')
      || image.getAttribute?.('href')
      || image.getAttributeNS?.('http://www.w3.org/1999/xlink', 'href')
      || ''
    ).trim();
    if(!src || !/^data:image\//i.test(src)){
      return false;
    }
    const width = readHeatmapPositiveDimension(image, 'width');
    const height = readHeatmapPositiveDimension(image, 'height');
    return Number.isFinite(width) && width > 1 && Number.isFinite(height) && height > 1;
  }

  function isHeatmapMatrixLayerVisuallyReady(cellLayer){
    if(!cellLayer){
      return false;
    }
    const rowCount = Number(cellLayer.getAttribute?.('data-heatmap-row-count'));
    const columnCount = Number(cellLayer.getAttribute?.('data-heatmap-column-count'));
    if(!(rowCount > 0) || !(columnCount > 0)){
      return false;
    }
    const mode = String(cellLayer.getAttribute?.('data-render-mode') || '').trim().toLowerCase();
    if(mode === 'canvas'){
      const canvases = Array.from(cellLayer.querySelectorAll?.('canvas') || []);
      const bitmapImages = Array.from(cellLayer.querySelectorAll?.(
        'img[data-graphitix-render-cache-canvas-bitmap="true"], '
        + 'img[data-graphitix-render-cache-canvas-restored="true"], '
        + 'image[data-heatmap-raster-export="1"]'
      ) || []);
      return canvases.some(isHeatmapCanvasSurfaceReady)
        || bitmapImages.some(isHeatmapRestorableBitmapImage);
    }
    return !!cellLayer.querySelector?.(
      'rect:not([data-heatmap-cell-hit-layer]), '
      + 'path[data-heatmap-vector-cell-bucket], '
      + '[data-heatmap-cell-value]'
    );
  }

  function resolveHeatmapOwnerSvg(session = null){
    const owner = ensureHeatmapSessionOwnershipShape(session || getActiveHeatmapSessionForState());
    const ownerRoot = owner?.root
      || Shared.workspaceTabs?.getMountedRoot?.(owner?.tabId || null, 'heatmap')
      || resolveHeatmapRoot(owner?.tabId || null)
      || state.root
      || null;
    const svg = heatmapNodeBelongsToRoot(owner?.refs?.svg, ownerRoot)
      ? owner.refs.svg
      : ownerRoot?.querySelector?.('#heatmapSvg') || null;
    return { owner, ownerRoot, svg };
  }

  function hasCommittedHeatmapMatrix(svg){
    if(!svg
      || svg.getAttribute?.(HEATMAP_RENDER_COMPLETE_ATTRIBUTE) !== 'true'
      || svg.getAttribute?.(HEATMAP_RENDER_STATE_ATTRIBUTE) !== 'complete'){
      return false;
    }
    const rowCount = Number(svg.getAttribute?.('data-heatmap-render-row-count'));
    const columnCount = Number(svg.getAttribute?.('data-heatmap-render-column-count'));
    if(!(rowCount > 0) || !(columnCount > 0)){
      return false;
    }
    const cellLayer = svg.querySelector?.('[data-export-layer="heatmap-cells"]') || null;
    if(!cellLayer){
      return false;
    }
    const layerRows = Number(cellLayer.getAttribute?.('data-heatmap-row-count'));
    const layerColumns = Number(cellLayer.getAttribute?.('data-heatmap-column-count'));
    return layerRows === rowCount && layerColumns === columnCount;
  }

  function hasPublishedHeatmapSvg(svg){
    const cellLayer = svg?.querySelector?.('[data-export-layer="heatmap-cells"]') || null;
    return isHeatmapMatrixLayerVisuallyReady(cellLayer);
  }

  function hasCompleteHeatmapRenderFrame(svg){
    return hasCommittedHeatmapMatrix(svg) && hasPublishedHeatmapSvg(svg);
  }

  function hasRenderedHeatmapGraph(session = null){
    const { svg } = resolveHeatmapOwnerSvg(session);
    return hasPublishedHeatmapSvg(svg);
  }

  function resolveHeatmapRenderCachePayload(cache){
    return cache?.[cache?.__graphitixRenderCache?.graphicKey]
      || cache?.svg
      || cache?.plot
      || cache?.preview
      || cache?.graph
      || cache?.stage
      || null;
  }

  function hasCompleteHeatmapRenderCache(cache){
    const graphPayload = resolveHeatmapRenderCachePayload(cache);
    const fragment = graphPayload?.fragment || null;
    const rootAttributes = cache?.svgRootState?.attributes || null;
    const complete = String(rootAttributes?.[HEATMAP_RENDER_COMPLETE_ATTRIBUTE] || '').trim() === 'true';
    const physical = cache?.svgRootState?.dataAttributes?.['data-graph-content-physical-unit'] === 'css-px';
    const expectedLayout = physical ? HEATMAP_PHYSICAL_LAYOUT_VERSION : HEATMAP_ROW_LAYOUT_VERSION;
    const currentRowLayout = String(rootAttributes?.[HEATMAP_ROW_LAYOUT_ATTRIBUTE] || '').trim() === expectedLayout;
    if(!complete || !currentRowLayout || !fragment || typeof fragment.querySelector !== 'function'){
      return false;
    }
    const cellLayer = fragment.querySelector('[data-export-layer="heatmap-cells"]');
    return isHeatmapMatrixLayerVisuallyReady(cellLayer);
  }

  heatmap.isIdleForSnapshot = function isIdleForSnapshot(meta = {}){
    const session = getHeatmapSession(meta?.tab || meta?.tabId || getHeatmapProjectionTabId() || null, {
      ...(meta || {}),
      reason: meta?.reason || 'heatmap-idle-check'
    }, { create: false }) || getActiveHeatmapSessionForState();
    const runtime = getHeatmapDrawRuntime(session, { seedFromActive: !session });
    const hasDeferredOptions = !!runtime?.deferredOptions;
    const hasFlushHandle = !!runtime?.deferredDrawReplayHandle;
    const materialization = session?.timers?.materialization || null;
    const hasMaterialization = materialization?.frameHandle != null || !!materialization?.task;
    const isActiveOwner = !!session && isHeatmapSessionActiveForModuleState(session);
    return !runtime?.scheduled
      && !runtime?.inProgress
      && !(isActiveOwner && state.isRendering)
      && !hasMaterialization
      && !hasFlushHandle
      && !hasDeferredOptions;
  };

  heatmap.awaitReadyForSnapshot = function awaitReadyForSnapshot(meta = {}){
    return Shared.componentLifecycle?.awaitReadyForSnapshot?.(heatmap, {
      ...meta,
      componentKey: 'heatmap'
    }) || Promise.resolve({ ok: true, skipped: true, reason: 'missing-componentLifecycle' });
  };

  function readHeatmapBitmapDimension(node, name, fallback = 1){
    const attributeValue = Number(node?.getAttribute?.(name));
    if(Number.isFinite(attributeValue) && attributeValue > 0){
      return Math.max(1, Math.round(attributeValue));
    }
    const styleValue = Number.parseFloat(String(node?.style?.[name] || '').trim());
    if(Number.isFinite(styleValue) && styleValue > 0){
      return Math.max(1, Math.round(styleValue));
    }
    return Math.max(1, Math.round(Number(fallback) || 1));
  }

  function rehydrateHeatmapCanvasBitmapImages(root){
    if(!root || typeof root.querySelectorAll !== 'function'){
      return 0;
    }
    const images = Array.from(root.querySelectorAll(
      '[data-export-layer="heatmap-cells"][data-render-mode="canvas"] '
      + 'img[data-graphitix-render-cache-canvas-bitmap="true"]'
    ));
    let hydrated = 0;
    images.forEach(image => {
      const parent = image?.parentNode || null;
      const doc = image?.ownerDocument || global.document || null;
      if(!parent || !doc || typeof doc.createElement !== 'function'){
        return;
      }
      const width = readHeatmapBitmapDimension(image, 'width');
      const height = readHeatmapBitmapDimension(image, 'height');
      const replaceFromSource = source => {
        if(image.parentNode !== parent){
          return false;
        }
        const canvas = doc.createElement('canvas');
        canvas.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
        canvas.width = width;
        canvas.height = height;
        canvas.setAttribute('width', String(width));
        canvas.setAttribute('height', String(height));
        canvas.style.display = image.style?.display || 'block';
        canvas.style.width = image.style?.width || '100%';
        canvas.style.height = image.style?.height || '100%';
        canvas.style.background = image.style?.background || 'transparent';
        canvas.style.pointerEvents = 'none';
        const resolutionScale = image.getAttribute?.('data-resolution-scale');
        if(resolutionScale){
          canvas.setAttribute('data-resolution-scale', resolutionScale);
        }
        const ctx = canvas.getContext?.('2d');
        if(!ctx || typeof ctx.drawImage !== 'function'){
          return false;
        }
        try{
          ctx.clearRect?.(0, 0, width, height);
          ctx.drawImage(source, 0, 0, width, height);
          canvas.setAttribute('data-graphitix-render-cache-canvas-restored', 'true');
          parent.replaceChild(canvas, image);
          return true;
        }catch(_err){
          return false;
        }
      };
      const decoded = image.complete !== false
        && (Number(image.naturalWidth) || 0) > 0
        && (Number(image.naturalHeight) || 0) > 0;
      if(decoded && replaceFromSource(image)){
        hydrated += 1;
        return;
      }
      image.setAttribute('data-graphitix-render-cache-canvas-pending-hydration', 'true');
      const src = String(image.getAttribute?.('src') || '').trim();
      const ImageCtor = global.Image;
      if(!src || typeof ImageCtor !== 'function'){
        return;
      }
      try{
        const loader = new ImageCtor();
        loader.onload = () => {
          if(replaceFromSource(loader)){
            hydrated += 1;
          }
        };
        loader.src = src;
      }catch(_err){
        // The serialized bitmap image remains a complete visual fallback.
      }
    });
    return hydrated;
  }

  heatmap.rehydrateGraphInteractions = function rehydrateGraphInteractions(meta = {}){
    const targets = resolveHeatmapRenderCacheTargets(meta, { create: false, fallbackActive: true });
    const svg = targets.svg || meta.svgs?.find?.(node => node?.id === 'heatmapSvg') || null;
    if(!svg || !targets.session){ return false; }
    const textReady = rehydrateHeatmapInlineTextInteractions(svg, targets.session);
    const title = svg.querySelector?.('[data-font-role="graphTitle"]') || null;
    const titleDragReady = !title
      || Shared.rehydrateLabelDrag?.(title, svg, {
        owner: targets.session,
        tabId: targets.session.tabId,
        onPositionChange: position => patchHeatmapLabelPosition(targets.session, 'title', {
          x: position.x,
          y: position.y,
          relX: position.relX,
          relY: position.relY
        }, { reason: 'heatmap-title-position' })
      }) === true;
    const cellLayer = svg.querySelector?.('[data-export-layer="heatmap-cells"]') || null;
    let hitLayer = cellLayer?.querySelector?.('[data-heatmap-cell-hit-layer="1"]') || null;
    if(cellLayer && !hitLayer){
      const rowCount = Number(cellLayer.getAttribute('data-heatmap-row-count')) || 0;
      const columnCount = Number(cellLayer.getAttribute('data-heatmap-column-count')) || 0;
      const firstCell = cellLayer.querySelector?.('rect:not([data-heatmap-cell-hit-layer])') || null;
      const cellWidth = Number(cellLayer.getAttribute('data-heatmap-cell-width')) || Number(firstCell?.getAttribute?.('width')) || 0;
      const cellHeight = Number(cellLayer.getAttribute('data-heatmap-cell-height')) || Number(firstCell?.getAttribute?.('height')) || 0;
      const dataStartX = Number(cellLayer.getAttribute('data-heatmap-data-start-x')) || Number(firstCell?.getAttribute?.('x')) || 0;
      const dataStartY = Number(cellLayer.getAttribute('data-heatmap-data-start-y')) || Number(firstCell?.getAttribute?.('y')) || 0;
      const heatmapWidth = Number(cellLayer.getAttribute('data-heatmap-width')) || cellWidth * columnCount;
      const heatmapHeight = Number(cellLayer.getAttribute('data-heatmap-height')) || cellHeight * rowCount;
      if(rowCount && columnCount && heatmapWidth > 0 && heatmapHeight > 0){
        hitLayer = appendHeatmapCellHitLayer(cellLayer, {
          doc: svg.ownerDocument || global.document,
          rowCount,
          columnCount,
          dataStartX,
          dataStartY,
          heatmapWidth,
          heatmapHeight,
          ownerTabId: targets.session.tabId,
          pointerEvents: cellLayer.getAttribute('data-render-mode') === 'canvas' ? 'all' : 'none'
        });
      }
    }
    if(hitLayer){
      const runtime = getHeatmapRenderRuntime(targets.session, { seedFromActive: false });
      const renderModel = runtime?.lastRenderModel || null;
      const renderPayload = renderModel && runtime?.lastViewOptions
        ? buildDrawPayloadFromModel(renderModel, runtime.lastViewOptions)
        : null;
      const rowCount = Number(hitLayer.getAttribute('data-heatmap-row-count')) || Number(cellLayer.getAttribute('data-heatmap-row-count')) || 0;
      const columnCount = Number(hitLayer.getAttribute('data-heatmap-column-count')) || Number(cellLayer.getAttribute('data-heatmap-column-count')) || 0;
      const readRenderedLabels = (selector, count) => {
        const labels = new Array(count).fill('');
        svg.querySelectorAll(selector).forEach(node => {
          const index = Number(node.getAttribute('data-heatmap-source-index'));
          if(Number.isInteger(index) && index >= 0 && index < count){
            labels[index] = String(node.textContent || '').trim();
          }
        });
        return labels;
      };
      bindHeatmapCellKeyboardNavigation(hitLayer, {
        ownerTabId: targets.session.tabId,
        rowCount,
        columnCount,
        rowLabels: renderPayload?.orderedRowLabels || readRenderedLabels('[data-layer="row-labels"] text[data-heatmap-source-index]', rowCount),
        columnLabels: renderPayload?.orderedColumnLabels || readRenderedLabels('[data-layer="column-labels"] text[data-heatmap-source-index]', columnCount),
        orderedCells: renderPayload?.orderedCells || [],
        maskLower: renderPayload?.maskLower === true
      });
    }
    if(!svg.__heatmapPaletteFormatBound){
      svg.addEventListener('click', handleHeatmapSvgFormatClick, false);
      svg.__heatmapPaletteFormatBound = true;
    }
    return textReady && titleDragReady;
  };

  heatmap.restoreRenderCache = function restoreRenderCache(cache, meta = {}){
    const { session: restoreSession, svg, stats } = resolveHeatmapRenderCacheTargets(meta, {
      create: false,
      fallbackActive: true
    });
    const ownerCurrent = isHeatmapOwnerContextCurrent(restoreSession, restoreSession?.root || meta?.root || null, meta);
    const ownerAvailable = isHeatmapExplicitOwnerOperation(meta)
      ? ownerCurrent
      : !!restoreSession && !!svg && isHeatmapSessionActiveForModuleState(restoreSession);
    if(!cache || !restoreSession || !svg || !ownerAvailable){
      clearCachedRenderState(restoreSession || null);
      debugLog('Debug: heatmap render cache restore skipped', {
        reason: !cache
          ? 'missing-cache'
          : (!restoreSession ? 'missing-owner-session' : (!svg ? 'missing-owner-svg' : 'unavailable-owner-session')),
        tabId: restoreSession?.tabId || meta?.tabId || meta?.tab?.id || null,
        ownerCurrent,
        projectedOwner: !!restoreSession && isHeatmapSessionActiveForModuleState(restoreSession)
      });
      return false;
    }
    if(!heatmap.canRestoreRenderCache(cache, { ...meta, session: restoreSession })){
      debugLog('Debug: heatmap render cache restore skipped', {
        reason: 'cache-validation-failed',
        tabId: restoreSession.tabId || null
      });
      return false;
    }

    const graphCachePayload = resolveHeatmapRenderCachePayload(cache);
    const restoredState = cache.renderState
      ? restoreHeatmapRenderStateSnapshot(cache.renderState, restoreSession)
      : true;
    Shared.graphViewport.restoreSvgRootState(svg, cache.svgRootState, {
      attributes: HEATMAP_SVG_ROOT_ATTRIBUTES,
      styles: HEATMAP_SVG_ROOT_STYLES
    });
    const restoredSvg = restoreChildren(svg, graphCachePayload);
    if(restoredSvg){
      // The cached Summary is part of the restored SVG. Rebuild the canonical
      // graph-content envelope before the workspace publishes the restored
      // viewport, otherwise the graph and its Summary use different origins.
      (chartStyle.rehydrateContentViewports || chartStyle.rehydrateLegendViewports)?.(svg);
    }
    const durableStatsModel = normalizeHeatmapStatsPanelModel(
      restoreSession.results?.statsPanelModel || restoreSession.state?.statsPanelModel || {}
    );
    let restoredStats = true;
    if(heatmapStatsPanelModelHasContent(durableStatsModel)){
      const cachedFigureSummary = !!(
        restoredSvg
        && svg.querySelector?.('g[data-stats-figure-summary="1"]')
      );
      restoredStats = restoreHeatmapStatsPanelModel(durableStatsModel, restoreSession, {
        // The cache already contains the complete summary SVG projection. Rebuild
        // the report panel and registry, but do not schedule a second projection.
        scheduleFigureSummary: !cachedFigureSummary
      });
    }else if(cache.stats){
      restoredStats = restoreChildren(stats, cache.stats);
    }
    const hydratedBitmaps = restoredSvg ? rehydrateHeatmapCanvasBitmapImages(svg) : 0;

    const restoreRuntime = getHeatmapRenderRuntime(restoreSession, { seedFromActive: true });
    const restoredProjection = cloneSimple(restoreRuntime?.labelProjection) || null;
    if(restoredProjection){
      svg.__heatmapLabelProjection = restoredProjection;
    }else{
      delete svg.__heatmapLabelProjection;
    }

    const restored = !!(restoredSvg && restoredStats && restoredState && hasCompleteHeatmapRenderFrame(svg));
    if(!restored){
      while(svg.firstChild){
        svg.removeChild(svg.firstChild);
      }
      markHeatmapRenderIncomplete(svg);
      clearCachedRenderState(restoreSession);
      debugLog('Debug: heatmap render cache rejected after owner visual validation', {
        tabId: restoreSession.tabId || null,
        restoredSvg,
        restoredStats,
        restoredState: !!restoredState,
        hydratedBitmaps
      });
      return false;
    }
    projectHeatmapLabelReadability(svg,restoredProjection?.collisions);

    // The cache was validated against this owner's applied layout. Its frame
    // is the observer baseline, not a resize of the restored projection.
    if(heatmapTextResizeObserverTarget === svg.closest?.('.svgbox')){
      heatmapTextResizeObserverSize = readHeatmapObservedSize(heatmapTextResizeObserverTarget);
      scheduleHeatmapResizeRefresh.clear(restoreSession.tabId);
    }
    debugLog('Debug: heatmap render cache restored', {
      tabId: restoreSession.tabId || null,
      restoredSvg,
      restoredStats,
      restoredState: !!restoredState,
      hydratedBitmaps
    });
    return true;
  };

  heatmap.hasRenderedGraph = function hasRenderedGraph(meta = {}){
    const { svg } = resolveHeatmapRenderCacheTargets(meta, {
      create: false,
      fallbackActive: false
    });
    return hasPublishedHeatmapSvg(svg);
  };

  heatmap.__getState = () => ({
    ...state,
    lastRenderModel: getHeatmapActiveRenderModel(getActiveHeatmapSessionForState())
  });

  function benchmarkHeatmapLoad(config){
    const rows = Math.max(1, Math.floor(Number(config?.rows) || 200));
    const cols = Math.max(1, Math.floor(Number(config?.cols) || 10));
    const generator = typeof config?.generator === 'function'
      ? config.generator
      : ((rowIdx, colIdx) => Math.cos(rowIdx * 0.15 + colIdx * 0.25) * 5 + rowIdx * 0.1);
    const grid = Array.from({ length: rows }, (_, r) => {
      const row = new Array(cols);
      for(let c = 0; c < cols; c++){
        row[c] = Number(generator(r, c)) || 0;
      }
      return row;
    });
    const perf = global.performance;
    const start = perf?.now ? perf.now() : Date.now();
    const rowStats = grid.map(row => {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      for(let c = 0; c < cols; c++){
        const value = row[c];
        if(value < min) min = value;
        if(value > max) max = value;
        sum += value;
      }
      return { min, max, mean: sum / cols };
    });
    const colSums = new Array(cols).fill(0);
    for(let r = 0; r < rows; r++){
      for(let c = 0; c < cols; c++){
        colSums[c] += grid[r][c];
      }
    }
    const end = perf?.now ? perf.now() : Date.now();
    return {
      rows,
      cols,
      durationMs: Number((end - start).toFixed(3)),
      rowExtents: {
        min: Math.min(...rowStats.map(stat => stat.min)),
        max: Math.max(...rowStats.map(stat => stat.max))
      },
      columnMeans: colSums.map(sum => sum / rows)
    };
  }

  heatmap.__testHooks = Object.assign({}, heatmap.__testHooks, {
    buildFigureSummary: stats => buildHeatmapFigureSummary(stats || {}),
    renderModelWithView,
    benchmarkLoad: opts => benchmarkHeatmapLoad(opts),
    resolveRenderImpact: (options, fallback) => resolveHeatmapRenderImpact(options, fallback),
    sanitizeDrawOptions: (options, owner) => sanitizeHeatmapDrawOptions(options, owner),
    resolveDrawableFrame: targetEl => resolveHeatmapDrawableFrame(targetEl),
    resolveRoleTextScales: opts => resolveHeatmapRoleTextScales(opts),
    parseFontSizePx: value => parseHeatmapFontSizePx(value),
    resolveLabelMetrics: options => resolveHeatmapLabelMetrics(options),
    resolveLabelCollisions: (projection, scales) => resolveHeatmapLabelCollisions(projection, scales),
    resolveLogicalSceneLayout: options => resolveLogicalHeatmapSceneLayout(options),
    resolveLegendLayout: options => resolveHeatmapLegendLayout(options),
    resolveCorrelationLegendTitle: method => resolveHeatmapCorrelationLegendTitle(method),
    calculateCorrelationEntry: (left, right, method, calculateInference = false, options = {}) => calculateCorrelationEntry(left, right, method, calculateInference, options),
    selectCompleteObservations: (matrix, axis) => selectHeatmapCompleteObservations(matrix, axis),
    normalizeControls: source => normalizeHeatmapControlState(source),
    resolveLabelPlacement: (scene,axis,index) => resolveHeatmapLabelPlacement(scene,axis,index),
    appendMatrixDecorations: (parent,cells,scene) => appendHeatmapMatrixDecorations(parent,cells,scene),
    resolveHeatmapAutomaticClustering: (rows, columns) => resolveHeatmapAutomaticClustering(rows, columns),
    resolveHeatmapPairwiseWorkload: (items, action) => resolveHeatmapPairwiseWorkload(items, action),
    hierarchicalCluster,
    prepareProcessedDataFromRaw: (raw, settings) => prepareProcessedDataFromRaw(raw, settings),
    parseHeatmapInputData: (data, roles) => parseHeatmapInputData(data, 'test', roles),
    computePairwiseCorrelationMatrix: (vectors, method = 'spearman') => {
      const items = vectors.map((vector, index) => ({ index, label: String(index), vector }));
      const ranks = createHeatmapSpearmanRankCache(items, method, false);
      return items.map((item, i) => items.map((other, j) => i === j ? 1
        : calculateHeatmapMatrixPair(items, i, j, method, false,
          items.length * (items.length - 1) / 2, ranks).corr));
    },
    resolvePrismNativeCorrelationModel: (session, hot, settings) => resolvePrismNativeCorrelationModel(session, hot, settings),
    resolveProjectedRowLabelRail: options => resolveHeatmapProjectedRowLabelRail(options),
    resolveRightRailLayout: options => resolveHeatmapRightRailLayout(options),
    createRenderRuntime: (source, options = {}) => createDefaultHeatmapRenderRuntime(source, options),
    createDataSignature: processed => createHeatmapDataSignatureFromProcessed(processed),
    shouldUseCellCanvas: options => shouldUseHeatmapCellCanvas(options),
    resolveHeavySceneLayout: options => resolveHeavyHeatmapSceneLayout(options),
    resolveCanvasBitmapSize: options => resolveHeatmapCanvasBitmapSize(options),
    resolveValueScaleStats: (stats, overrides, palette) => resolveHeatmapValueScaleStats(stats, overrides, palette),
    resolveValueColorDomain: stats => resolveHeatmapValueColorDomain(stats),
    createValueColorScale: (stats, palette, decimals, legendTickCount) => createValueColorScale(stats, palette, decimals, legendTickCount),
    createValueColorMapper: (stats, palette) => heatmapScaleModel.createHeatmapValueRamp(stats, palette).colorForValue,
    resolveCluster: (...args) => resolveCluster(...args),
    appendCanvasCellLayer: (layer, cells, options) => appendHeatmapCanvasCellLayer(layer, cells, options),
    buildExportSvgFromSource: (svg, options = {}) => buildHeatmapExportSvgFromSource(svg, options),
    buildPreviewSvgFromSource: (svg, options = {}) => buildHeatmapPreviewSvgFromSource(svg, options),
    formatSvgNumber: value => formatHeatmapSvgNumber(value),
    buildScaleGradientId: (tabId, svg = null) => buildHeatmapScaleGradientId(tabId, svg),
    compactDendrogramBranch: (orientation, a, nodeCoord, b) => {
      const segments = [];
      appendHeatmapDendrogramBranch(segments, orientation, a, nodeCoord, b);
      return buildHeatmapDendrogramPath(mergeHeatmapDendrogramSegments(segments), 4);
    },
    buildDendrogramGeometry: options => buildHeatmapDendrogramGeometry(options),
    mergeDendrogramSegments: segments => mergeHeatmapDendrogramSegments(segments),
    parseDendrogramPath: pathData => parseHeatmapDendrogramPath(pathData),
    resolveDendrogramStrokeWidthCssPx: (settings, autoScaledThickness) => resolveHeatmapDendrogramStrokeWidthCssPx(settings, autoScaledThickness),
    selectProjectionIndices: (count, maxCount) => selectHeatmapProjectionIndices(count, maxCount),
    isCanvasRenderActive: svg => isHeatmapCanvasRenderActive(svg),
    markCanvasResizeReuse: (active, svg) => markHeatmapCanvasResizeReuse(active, svg),
    applyCanvasLiveResizeProjection: (svg, svgBox) => applyHeatmapCanvasLiveResizeProjection(svg, svgBox),
    bindDomProjection: (tabId, root, options = {}) => {
      const session = getHeatmapSession(tabId, { tabId, root, reason: 'heatmap-test-bind-dom' }, { create: true });
      projectedHeatmapSession = session;
      heatmap.__boundTabId = String(tabId || '');
      bindHeatmapDomProjectionForSession(session, root, options);
      syncHeatmapSessionRefsFromActive(session);
      return session;
    },
    getSession: tabId => getHeatmapSession(tabId, { tabId, reason: 'heatmap-test-session' }, { create: false }),
    captureStatsPanelForOwner: tabId => {
      const session = getHeatmapSession(tabId, { tabId, reason: 'heatmap-test-stats-capture' }, { create: false });
      return session ? cloneSimple(captureHeatmapStatsPanelModel(null, session)) : null;
    },
    restoreStatsPanelForOwner: tabId => {
      const session = getHeatmapSession(tabId, { tabId, reason: 'heatmap-test-stats-restore' }, { create: false });
      const model = session?.results?.statsPanelModel || session?.state?.statsPanelModel || null;
      return session ? restoreHeatmapStatsPanelModel(model, session) : false;
    },
    createDrawRuntime: source => createDefaultHeatmapDrawRuntime(source),
    getDrawRuntime: tabId => {
      const session = getHeatmapSession(tabId, { tabId, reason: 'heatmap-test-draw-runtime' }, { create: false });
      return cloneSimple(getHeatmapDrawRuntime(session, { seedFromActive: false }));
    },
    getRenderCommitMeta: (tabId = null) => {
      const ownerTabId = String(tabId || getHeatmapProjectionTabId() || '').trim();
      const session = ownerTabId
        ? getHeatmapSession(ownerTabId, { tabId: ownerTabId, reason: 'heatmap-test-render-commit-meta' }, { create: false })
        : getActiveHeatmapSessionForState();
      const runtime = getHeatmapRenderRuntime(session, { seedFromActive: false });
      const model = runtime?.lastRenderModel || null;
      return {
        modelType: model?.type || null,
        rowCount: Array.isArray(model?.orderedRowLabels) ? model.orderedRowLabels.length : 0,
        columnCount: Array.isArray(model?.orderedColumnLabels) ? model.orderedColumnLabels.length : 0,
        dataSignature: typeof runtime?.dataSignature === 'string' ? runtime.dataSignature : null,
        settingsSignature: typeof runtime?.settingsSignature === 'string' ? runtime.settingsSignature : null
      };
    },
    mergeDrawOptionState: (previous, next, options = {}) => mergeHeatmapDrawOptionState(previous, next, options),
    scheduleDrawForSession: (tabId, options = {}) => {
      const session = getHeatmapSession(tabId, { tabId, reason: 'heatmap-test-schedule-owner-draw' }, { create: false });
      return scheduleHeatmapDrawForSession(session, { ...options, tabId: tabId || options.tabId || null });
    },
    createRenderTransaction: svg => createHeatmapRenderTransaction(svg),
    getSessionRefs: tabId => {
      const session = getHeatmapSession(tabId, { tabId, reason: 'heatmap-test-session-refs' }, { create: false });
      return session?.refs || null;
    },
    setTextAspectMetrics: metrics => {
      state.textAspectMetrics = cloneSimple(metrics) || metrics || null;
      return state.textAspectMetrics;
    },
    measureLockedGeometry: options => measureHeatmapLockedGeometry(options),
    rehydrateCanvasBitmapImages: root => rehydrateHeatmapCanvasBitmapImages(root),
    isMatrixLayerVisuallyReady: layer => isHeatmapMatrixLayerVisuallyReady(layer),
    hasRenderedGraph: session => hasRenderedHeatmapGraph(session),
    hasCompleteRenderCache: cache => hasCompleteHeatmapRenderCache(cache),
    getWorkerRecords: (tabId = null) => {
      const ownerTabId = String(tabId || getHeatmapProjectionTabId() || '').trim();
      const session = ownerTabId
        ? getHeatmapSession(ownerTabId, { tabId: ownerTabId, reason: 'heatmap-test-worker-records' }, { create: false })
        : null;
      return Array.from(session?.workers?.values?.() || []).map(record => cloneSimple(record));
    },
    getPerformance: () => ({
      performance: cloneSimple(state.performance),
      lastAutoDrawEvaluation: cloneSimple(state.lastAutoDrawEvaluation),
      lastDataShape: cloneSimple(state.lastDataShape)
    })
  });




  heatmap.executeDesktopCommand = function executeDesktopCommand(command){
    const action = heatmap.__desktopCommandActions?.[command];
    if (typeof action !== 'function') {
      return { status: 'skipped', reason: 'component-command-unavailable' };
    }
    return action() || { status: 'handled' };
  };
  Shared.graphPresentationToolbar?.register?.('heatmap', {
    titlePositions(tabId){
      const owner = heatmapSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      const positions = normalizeHeatmapLabelPositions(owner.state.labelPositions);
      return { positions: { title: positions.title || null }, roles: ['title'] };
    },
    commitTitlePosition(tabId, role, value){
      const owner = heatmapSessionsByTabId.get(tabId);
      if(owner?.state) commitHeatmapLabelPosition(owner, role, value);
    }
  });
})(window);
