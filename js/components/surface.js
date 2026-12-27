(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  if(typeof Shared.componentLifecycle?.bindOwnerControlHandler !== 'function' && typeof require === 'function'){
    require('../shared/componentLifecycle.js');
  }
  if(!Shared.quantitativeRamp && typeof require === 'function'){
    require('../shared/quantitativeRamp.js');
  }
  const Components = global.Components = global.Components || {};
  const surface = Components.surface = Components.surface || {};

  function resolveSurfaceRenderImpact(options = {}, fallback = 'analysis'){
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

  function isSurfacePresentationDraw(options = {}){
    return Shared.componentLifecycle?.isPresentationOnlyDraw?.({
      renderImpact: resolveSurfaceRenderImpact(options)
    }) === true;
  }

  function sanitizeSurfaceDrawOptions(options = {}, owner = {}){
    const source = options && typeof options === 'object' ? options : {};
    const renderImpact = resolveSurfaceRenderImpact(source);
    const sanitized = Shared.componentLifecycle?.sanitizeComponentDrawOptions?.('surface', {
      ...source,
      renderImpact
    }, owner) || {
      ...source,
      renderImpact,
      tabId: owner?.tabId || source.tabId || undefined,
      reason: source.reason || owner?.reason || 'surface-draw'
    };
    sanitized.renderImpact = resolveSurfaceRenderImpact(sanitized, renderImpact);
    if(Object.prototype.hasOwnProperty.call(source, 'viewOnly') || isSurfacePresentationDraw({ renderImpact })){
      sanitized.viewOnly = isSurfacePresentationDraw(sanitized);
    }
    return sanitized;
  }

  function getSurfaceRuntimeOwner(){
    return Shared.componentLifecycle?.createRuntimeOwner?.(surface, { componentKey: 'surface' }) || null;
  }

  function resolveSurfaceOwnedRuntimeSnapshot(snapshot = null, meta = {}){
    return getSurfaceRuntimeOwner()?.bind(snapshot || null, {
      ...(meta || {}),
      componentKey: 'surface',
      reason: meta?.reason || 'surface-owned-runtime-resolve'
    }) || null;
  }

  function applyExistingSurfaceOwnedRuntimeRecord(tabLike = null, meta = {}){
    const snapshot = getSurfaceRuntimeOwner()?.bind(null, {
      ...(meta || {}),
      tab: tabLike || meta?.tab || null,
      componentKey: 'surface',
      reason: meta?.reason || 'surface-owned-runtime-activate-apply'
    });
    if(!snapshot || typeof surface.applyRuntimeState !== 'function'){
      return false;
    }
    return surface.applyRuntimeState(snapshot, {
      ...(meta || {}),
      reason: meta?.reason || 'surface-owned-runtime-activate-apply'
    });
  }


  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const plot3d = Shared.plot3d = Shared.plot3d || {};
  const hotNS = Shared.hot = Shared.hot || {};
  const componentLayout = Shared.componentLayout = Shared.componentLayout || {};
  const tableImport = Shared.tableImport = Shared.tableImport || {};
  const exporter = Shared.exporter = Shared.exporter || {};
  const fontControls = Shared.fontControls = Shared.fontControls || {};
  const gridControls = Shared.gridControls = Shared.gridControls || {};
  if((typeof gridControls.show !== 'function' || typeof gridControls.registerGraphElement !== 'function') && typeof require === 'function'){
    try{
      require('../shared/gridControls.js');
    }catch(err){
      console.debug('Debug: surface component gridControls helper require failed', { message: err?.message || String(err) });
    }
  }
  const notesHelper = Shared.notes = Shared.notes || {};
  if(typeof notesHelper.mountFoldable !== 'function' && typeof require === 'function'){
    try{
      require('../shared/notes.js');
    }catch(err){
      console.debug('Debug: surface component notes helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataTransformsApi = Shared.dataTransforms = Shared.dataTransforms || {};
  if(typeof dataTransformsApi.applyTransform !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataTransforms.js');
    }catch(err){
      console.debug('Debug: surface component dataTransforms helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataViewsApi = Shared.dataViews = Shared.dataViews || {};
  if(typeof dataViewsApi.createManager !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataViews.js');
    }catch(err){
      console.debug('Debug: surface component dataViews helper require failed', { message: err?.message || String(err) });
    }
  }
  const notesState = { text: '', open: false, control: null };
  const exportFontStyles = (scope, options) => (fontControls && typeof fontControls.exportScopeStyles === 'function')
    ? fontControls.exportScopeStyles(scope, options)
    : null;
  const importFontStyles = (scope, styles, options) => {
    if(fontControls && typeof fontControls.importScopeStyles === 'function'){
      fontControls.importScopeStyles(scope, styles, { prune: true, ...(options || {}) });
    }
  };

  surface.__installed = true;
  surface.ready = false;

  const NS = 'http://www.w3.org/2000/svg';
  const DEFAULT_ROWS = 80;
  const DEFAULT_COLS = 3;
  const DEFAULT_GRID_COLOR = '#dddddd';
  let emptyPayloadTemplate = null;

  function cloneSimple(value){
    if(!value) return null;
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      console.error('surface cloneSimple error', err);
      return null;
    }
  }

  function ensureEmptyPayloadTemplate(){
    const session = getActiveSurfaceSessionForState();
    if(emptyPayloadTemplate){
      if(session?.cache && !session.cache.emptyPayloadTemplate){
        session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
        session.updatedAt = Date.now();
      }
      return;
    }
    if(session?.cache?.emptyPayloadTemplate){
      emptyPayloadTemplate = cloneSimple(session.cache.emptyPayloadTemplate) || session.cache.emptyPayloadTemplate;
      return;
    }
    emptyPayloadTemplate = { type: 'surface', config: {} };
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
  }
  const DEFAULT_FILE_NAME = 'surface.graph';
  const DEFAULT_ROTATION = { x: -0.55, y: 0.75 };
  // Cached mesh geometry and its report must use the same point-admission rules.
  const SURFACE_POINT_MODEL_VERSION = 2;
  const DEFAULT_AXIS_LABELS = Object.freeze({ x: 'X', y: 'Y', z: 'Z' });
  const SURFACE_LEGEND_TEXT_ROLE = 'scaleTick';
  const SURFACE_LEGEND_HEIGHT_PX = 80;
  const SURFACE_LEGEND_WIDTH_PX = 15;
  const SURFACE_LEGEND_TICK_LENGTH_PX = 4.2;
  const SURFACE_LEGEND_PLOT_GAP_PX = 20;
  const SURFACE_LEGEND_TICK_COUNT = 5;
  const DEFAULT_SURFACE_SETTINGS = Object.freeze({
    colorRamp: 'viridis',
    interpolation: 'grid',
    fontSize: 12,
    axisStroke: 1,
    axisColor: '#3b3b3b',
    textColor: '#000000',
    backgroundColor: '#ffffff',
    colorScheme: 'surface-viridis',
    showGrid: false,
    showFrame: true,
    showPoints: false,
    showLegend: true
  });
  const DEFAULT_SURFACE_LABELS = Object.freeze({
    title: 'Surface Plot',
    x: DEFAULT_AXIS_LABELS.x,
    y: DEFAULT_AXIS_LABELS.y,
    z: DEFAULT_AXIS_LABELS.z
  });

  const INTERPOLATION_OPTIONS = Object.freeze({
    grid: { label: 'Grid (rectangular)' },
    scatter: { label: 'Points only' }
  });

  const SURFACE_AUTO_DRAW_ROW_THRESHOLD = 5000;
  const SURFACE_AUTO_DRAW_COL_THRESHOLD = 5000;
  const SURFACE_AUTO_DRAW_CELL_THRESHOLD = 50000;
  const SURFACE_DATA_VIEW_MAX = 12;
  const SURFACE_TRANSFORM_SCOPE_DEFAULT = Object.freeze({
    headerRows: 1,
    startCol: 0
  });
  // Filter rows before applying the retained-geometry cap so invalid leading rows cannot starve the fit.
  const SURFACE_MAX_PARSE_POINTS = 100000;

  const state = {
    hot: null,
    root: null,
    layout: null,
    svg: null,
    svgBox: null,
    statsEl: null,
    messageEl: null,
    exportContainer: null,
    renderRow: null,
    renderButton: null,
    autoDrawNotice: null,
    autoDrawEnabled: true,
    autoDrawReason: null,
    autoDrawLockedByThreshold: false,
    drawPending: false,
    lastDataShape: { rows: 0, cols: 0 },
    lastAutoDrawEvaluation: null,
    lastStats: null,
    statsPanelModel: { resultsModel: null, reportModel: null },
    axisSelects: { x: null, y: null, z: null },
    controls: {},
    axisMap: { x: 0, y: 1, z: 2 },
    labelPositions: { title: null, legend: null },
    _listeners: [],
    _hotHooks: [],
    _facePool: [],
    _pointPool: [],
    _facePoolUsed: 0,
    _pointPoolUsed: 0,
    settings: createDefaultSurfaceSettings(),
    gridStyle: null,
    labels: createDefaultSurfaceLabels(),
    rotation: createDefaultSurfaceRotation(),
    scheduleDraw: () => {},
    fileName: DEFAULT_FILE_NAME,
  };
  const SURFACE_RUNTIME_KEY = `surface-runtime-${Math.random().toString(36).slice(2, 10)}`;
  let surfaceDataToolbarBound = false;
  const surfaceDataToolbarLastActivationByTabId = new Map();
  let surfaceFontEventBound = false;
  let surfaceLockRatioInput = null;
  let surfaceAspectSyncing = false;
  let surfaceLegendControl = null;


  const surfaceSessionsByTabId = new Map();
  // Transient visible-DOM projection bridge. Durable state belongs to the owner session map.
  let projectedSurfaceSession = null;

  // Compatibility bridge: visible-DOM projection tab id. Delete after every projection entrypoint receives explicit owner tab metadata.
  function getSurfaceProjectionTabId(){
    return Shared.componentLifecycle?.resolveProjectionTabId?.(surface, projectedSurfaceSession) || String(surface.__boundTabId || projectedSurfaceSession?.tabId || '').trim();
  }

  function getSurfaceProjectionSession(meta = {}, options = {}){
    const tabId = getSurfaceProjectionTabId();
    if(!tabId){ return null; }
    return getSurfaceSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'surface-projection-session' }, { create: options.create !== false });
  }

  function normalizeSurfaceSessionTabId(tabLike = null, meta = {}){
    const direct = typeof tabLike === 'string' || typeof tabLike === 'number' ? tabLike : null;
    const objectTabId = tabLike && typeof tabLike === 'object'
      ? (tabLike.id || tabLike.tabId || tabLike.workspaceTabId || null)
      : null;
    const resolved = direct
      || objectTabId
      || meta?.tabId
      || meta?.workspaceTabId
      || meta?.tab?.id
      || meta?.__workspaceSessionMeta?.tabId
      || Shared.workspaceTabs?.getActiveSessionInfo?.('surface')?.tabId
      || getSurfaceProjectionTabId()
      || '';
    return String(resolved || '').trim();
  }

  function createDefaultSurfaceNotesState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      text: src.text == null ? '' : String(src.text),
      open: !!src.open
    };
  }

  function createDefaultSurfaceDurableState(source = {}){
    const defaults = createDefaultSurfaceTabContext();
    const src = source && typeof source === 'object' ? source : {};
    return {
      autoDrawEnabled: src.autoDrawEnabled == null ? defaults.autoDrawEnabled : !!src.autoDrawEnabled,
      autoDrawReason: cloneSimple(src.autoDrawReason) || null,
      autoDrawLockedByThreshold: !!src.autoDrawLockedByThreshold,
      drawPending: false,
      lastDataShape: cloneSimple(src.lastDataShape) || cloneSimple(defaults.lastDataShape),
      lastAutoDrawEvaluation: cloneSimple(src.lastAutoDrawEvaluation) || null,
      lastStats: cloneSimple(src.lastStats) || null,
      statsPanelModel: normalizeSurfaceStatsPanelModel(src.statsPanelModel || {}),
      axisMap: Object.assign({}, defaults.axisMap, cloneSimple(src.axisMap) || {}),
      labelPositions: normalizeSurfaceLabelPositions(src.labelPositions, src.legendPosition),
      settings: Object.assign(createDefaultSurfaceSettings(), cloneSimple(src.settings) || {}),
      gridStyle: sanitizeGridStyle(src.gridStyle, src.settings?.axisStroke ?? defaults.settings.axisStroke),
      labels: Object.assign(createDefaultSurfaceLabels(), cloneSimple(src.labels) || {}),
      rotation: normalizeSurfaceRotationSnapshot(src.rotation || defaults.rotation),
      fileName: (typeof src.fileName === 'string' && src.fileName.trim()) ? src.fileName.trim() : DEFAULT_FILE_NAME,
      notes: createDefaultSurfaceNotesState(src.notes || {})
    };
  }

  function createDefaultSurfaceResultsState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      lastStats: cloneSimple(src.lastStats) || null,
      statsPanelModel: normalizeSurfaceStatsPanelModel(src.statsPanelModel || {})
    };
  }

  function createDefaultSurfaceRefs(root = null){
    return {
      root: root || null,
      tablePanel: null,
      graphPanel: null,
      panelResizer: null,
      hotWrapper: null,
      hotContainer: null,
      svg: null,
      svgBox: null,
      rotationRenderer: null,
      facePool: [],
      pointPool: [],
      facePoolUsed: 0,
      pointPoolUsed: 0,
      geometryPoolSvg: null,
      statsEl: null,
      messageEl: null,
      exportContainer: null,
      renderRow: null,
      renderButton: null,
      autoDrawNotice: null,
      xAxis: null,
      yAxis: null,
      zAxis: null,
      interpolation: null,
      fontSize: null,
      fontSizeVal: null,
      axisStroke: null,
      axisStrokeVal: null,
      axisColor: null,
      showGrid: null,
      showFrame: null,
      showPoints: null,
      showLegend: null,
      legendControl: null,
      loadExample: null,
      importButton: null,
      fileInput: null,
      notesControl: null
    };
  }

  function createSurfaceSession({ tabId, root = null, initialState = null } = {}){
    const normalizedTabId = String(tabId || '').trim();
    const source = initialState && typeof initialState === 'object' ? initialState : {};
    const durableSource = source.state && typeof source.state === 'object' ? source.state : source;
    return {
      componentKey: 'surface',
      tabId: normalizedTabId,
      root: root || null,
      state: createDefaultSurfaceDurableState(durableSource),
      results: createDefaultSurfaceResultsState({
        lastStats: durableSource.lastStats || source.lastStats,
        statsPanelModel: durableSource.statsPanelModel || source.statsPanelModel
      }),
      refs: createDefaultSurfaceRefs(root || null),
      cache: {
        emptyPayloadTemplate: cloneSimple(emptyPayloadTemplate) || null,
        rotationModel: null
      },
      timers: {
        scheduleDraw: null,
        pendingDrawOptions: null,
        drawInFlight: 0,
        rotationActive: false,
        rotationPending: false,
        rotationFrameId: null,
        rotationViewport: null
      },
      managers: {
        hot: null,
        dataViews: null,
        layout: null,
        autoDraw: null
      },
      notes: createDefaultSurfaceNotesState(source.notes || durableSource.notes || {}),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  function ensureSurfaceSessionOwnershipShape(session){
    if(!session || typeof session !== 'object'){
      return null;
    }
    session.componentKey = 'surface';
    session.tabId = String(session.tabId || '').trim();
    session.root = session.root || null;
    session.state = createDefaultSurfaceDurableState(session.state || {});
    session.results = createDefaultSurfaceResultsState(session.results || {
      lastStats: session.state.lastStats,
      statsPanelModel: session.state.statsPanelModel
    });
    session.refs = session.refs && typeof session.refs === 'object' ? session.refs : createDefaultSurfaceRefs(session.root || null);
    session.refs.root = session.refs.root || session.root || null;
    if(!Object.prototype.hasOwnProperty.call(session.refs, 'legendControl')){ session.refs.legendControl = null; }
    session.cache = session.cache && typeof session.cache === 'object' ? session.cache : {};
    if(!Object.prototype.hasOwnProperty.call(session.cache, 'emptyPayloadTemplate')){ session.cache.emptyPayloadTemplate = null; }
    if(!Object.prototype.hasOwnProperty.call(session.cache, 'rotationModel')){ session.cache.rotationModel = null; }
    // DOM pools are transient projections and belong in refs, never in the
    // serializable/cache state. Migrate any in-memory record created by an older
    // runtime once, then remove the duplicate source of truth.
    const legacyFacePool = Array.isArray(session.cache.facePool) ? session.cache.facePool : [];
    const legacyPointPool = Array.isArray(session.cache.pointPool) ? session.cache.pointPool : [];
    const legacyFacePoolUsed = Number(session.cache.facePoolUsed) || 0;
    const legacyPointPoolUsed = Number(session.cache.pointPoolUsed) || 0;
    const hasLegacyGeometryPool = ['facePool', 'pointPool', 'facePoolUsed', 'pointPoolUsed', 'geometryPoolSvg']
      .some(key => Object.prototype.hasOwnProperty.call(session.cache, key));
    if(!Array.isArray(session.refs.facePool) || (hasLegacyGeometryPool && !session.refs.facePool.length && legacyFacePool.length)){
      session.refs.facePool = legacyFacePool;
    }
    if(!Array.isArray(session.refs.pointPool) || (hasLegacyGeometryPool && !session.refs.pointPool.length && legacyPointPool.length)){
      session.refs.pointPool = legacyPointPool;
    }
    const currentFacePoolUsed = Number(session.refs.facePoolUsed) || 0;
    const currentPointPoolUsed = Number(session.refs.pointPoolUsed) || 0;
    session.refs.facePoolUsed = currentFacePoolUsed || legacyFacePoolUsed;
    session.refs.pointPoolUsed = currentPointPoolUsed || legacyPointPoolUsed;
    if(!Object.prototype.hasOwnProperty.call(session.refs, 'geometryPoolSvg') || !session.refs.geometryPoolSvg){
      session.refs.geometryPoolSvg = session.cache.geometryPoolSvg || null;
    }
    if(hasLegacyGeometryPool){
      delete session.cache.facePool;
      delete session.cache.pointPool;
      delete session.cache.facePoolUsed;
      delete session.cache.pointPoolUsed;
      delete session.cache.geometryPoolSvg;
    }
    session.timers = session.timers && typeof session.timers === 'object' ? session.timers : {};
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'scheduleDraw')){ session.timers.scheduleDraw = null; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'pendingDrawOptions')){ session.timers.pendingDrawOptions = null; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'drawInFlight')){ session.timers.drawInFlight = 0; }
    session.timers.drawInFlight = Math.max(0, Number(session.timers.drawInFlight) || 0);
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'rotationActive')){ session.timers.rotationActive = false; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'rotationPending')){ session.timers.rotationPending = false; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'rotationFrameId')){ session.timers.rotationFrameId = null; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'rotationViewport')){ session.timers.rotationViewport = null; }
    session.managers = session.managers && typeof session.managers === 'object' ? session.managers : {};
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'hot')){ session.managers.hot = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'dataViews')){ session.managers.dataViews = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'layout')){ session.managers.layout = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'autoDraw')){ session.managers.autoDraw = null; }
    session.notes = createDefaultSurfaceNotesState(session.notes || session.state?.notes || {});
    return session;
  }

  function getSurfaceSession(tabLike = null, meta = {}, options = {}){
    const tabId = normalizeSurfaceSessionTabId(tabLike, meta);
    if(!tabId){
      return null;
    }
    let session = surfaceSessionsByTabId.get(tabId) || null;
    if(!session && options.create !== false){
      session = createSurfaceSession({
        tabId,
        root: meta?.root || resolveSurfaceRoot(tabLike || tabId || null) || null,
        initialState: options.initialState || null
      });
      surfaceSessionsByTabId.set(tabId, session);
    }
    return ensureSurfaceSessionOwnershipShape(session);
  }

  function getActiveSurfaceSessionForState(){
    return Shared.componentLifecycle?.resolveActiveSessionForComponent?.({
      componentKey: 'surface',
      component: surface,
      projectedSession: projectedSurfaceSession,
      getSession: getSurfaceSession,
      ensureSession: ensureSurfaceSessionOwnershipShape,
      create: true,
      reason: 'active-surface-session'
    }) || null;
  }

  function getSurfaceHotOwnerTabId(hotInstance = null){
    return String(Shared.componentLifecycle?.resolveOwnedObjectTabId?.(hotInstance, 'surface') || '').trim();
  }

  function getSurfaceTabIdFromTarget(target = null){
    return String(Shared.componentLifecycle?.resolveTabIdFromTarget?.(target) || '').trim();
  }

  function getSurfaceActiveTabId(){
    return String(Shared.componentLifecycle?.resolveActiveComponentTabId?.('surface', surface, projectedSurfaceSession) || '').trim();
  }

  function getSurfaceCallbackOwner(meta = {}){
    const target = meta?.target || meta?.event?.currentTarget || meta?.event?.target || null;
    const tabId = String(meta?.tabId || getSurfaceHotOwnerTabId(meta?.hot) || getSurfaceTabIdFromTarget(target) || getSurfaceActiveTabId() || '').trim();
    return {
      tabId,
      session: tabId
        ? getSurfaceSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'surface-callback-owner' }, { create: true })
        : getActiveSurfaceSessionForState(),
      hot: meta?.hot || null
    };
  }

  function isSurfaceCallbackOwnerActive(owner = null){
    const ownerTabId = String(owner?.tabId || owner?.session?.tabId || '').trim();
    if(!ownerTabId){ return false; }
    return !!owner?.session && isSurfaceSessionActive(owner.session);
  }

  function runSurfaceOwnedCallback(owner, callback, meta = {}){
    if(typeof callback !== 'function'){
      return undefined;
    }
    const resolvedOwner = owner?.session || owner?.tabId
      ? owner
      : getSurfaceCallbackOwner(meta);
    if(!isSurfaceCallbackOwnerActive(resolvedOwner)){
      debugLog('Debug: surface callback skipped for inactive owner', {
        ownerTabId: resolvedOwner?.tabId || resolvedOwner?.session?.tabId || null,
        activeTabId: getSurfaceActiveTabId() || null,
        reason: meta?.reason || 'surface-owned-callback'
      });
      return undefined;
    }
    return callback(resolvedOwner);
  }

  function getSurfaceSessionForHot(hotInstance = null, meta = {}, options = {}){
    const tabId = getSurfaceHotOwnerTabId(hotInstance);
    if(tabId){
      return getSurfaceSession(tabId, { ...(meta || {}), tabId }, { create: options.create === true });
    }
    return options.fallbackActive === false ? null : getActiveSurfaceSessionForState();
  }

  const surfaceDataViewsManagerBelongsToSession = (manager = null, session = null) => (
    Shared.componentLifecycle?.ownedDataViewsManagerBelongsToSession?.(manager, session, 'surface', {
      ensureSession: ensureSurfaceSessionOwnershipShape
    }) === true
  );

  function isSurfaceSessionActive(session = null){
    if(!session || typeof session !== 'object' || !String(session.tabId || '').trim()){
      return false;
    }
    return Shared.componentLifecycle?.canOwnerUseLiveProjection?.('surface', session, {
      component: surface,
      projectedSession: projectedSurfaceSession,
      session,
      root: state.root || null
    }) === true;
  }

  function isSurfaceSessionActivationTarget(session = null){
    return Shared.componentLifecycle?.isOwnerActivationTarget?.('surface', session, { component: surface }) === true;
  }

  function scheduleSurfaceDrawForSession(session = null, options = {}){
    const shaped = ensureSurfaceSessionOwnershipShape(session);
    if(!shaped){
      return false;
    }
    if(Shared.hot?.shouldDeferOwnerProjectionDraw?.(shaped, options)){
      return false;
    }
    const sourceOptions = options && typeof options === 'object' ? options : {};
    const scheduleOptions = sanitizeSurfaceDrawOptions(sourceOptions, {
      tabId: shaped.tabId || null,
      reason: sourceOptions.reason || 'surface-session-draw'
    });
    shaped.timers.pendingDrawOptions = scheduleOptions;
    shaped.updatedAt = Date.now();
    if(!isSurfaceSessionActive(shaped)){
      shaped.state.drawPending = true;
      debugLog('Debug: surface draw scheduled for inactive owner', {
        tabId: shaped.tabId || null,
        reason: scheduleOptions.reason || null
      });
      return false;
    }
    const scheduler = state.scheduleDraw;
    if(typeof scheduler !== 'function'){
      return false;
    }
    scheduler(scheduleOptions);
    return true;
  }

  function scheduleSurfaceDrawForHot(hotInstance = null, options = {}){
    const session = getSurfaceSessionForHot(hotInstance, {
      ...(options || {}),
      reason: options.reason || 'surface-hot-draw'
    }, { create: false });
    if(session && !isSurfaceSessionActive(session)){
      session.state.drawPending = true;
      session.updatedAt = Date.now();
      return false;
    }
    return scheduleSurfaceDrawForSession(session || getActiveSurfaceSessionForState(), options);
  }

  function scheduleActiveSurfaceDraw(options = {}){
    return scheduleSurfaceDrawForSession(getActiveSurfaceSessionForState(), options);
  }


  function normalizeSurfacePosition(value){
    const source = value && typeof value === 'object' ? value : null;
    if(!source){
      return null;
    }
    if(source.mode === 'distance' && ['center', 'outer-edge'].includes(source.reference)
      && Number.isFinite(Number(source.distancePx))){
      return { mode: 'distance', reference: source.reference, distancePx: Number(source.distancePx) };
    }
    const x = Number(source.x);
    const y = Number(source.y);
    if(!Number.isFinite(x) || !Number.isFinite(y)){
      return null;
    }
    const out = { x, y };
    const relX = Number(source.relX);
    const relY = Number(source.relY);
    if(Number.isFinite(relX)){ out.relX = relX; }
    if(Number.isFinite(relY)){ out.relY = relY; }
    if(source.anchor === chartStyle.LEGEND_POSITION_ANCHOR){
      out.anchor = source.anchor;
    }
    return out;
  }

  function normalizeSurfaceLabelPositions(value, migratedLegend = null){
    const source = value && typeof value === 'object' ? value : {};
    return {
      title: normalizeSurfacePosition(source.title),
      legend: normalizeSurfacePosition(source.legend) || normalizeSurfacePosition(migratedLegend)
    };
  }

  function patchSurfaceVisualState(session = null, patch = {}, meta = {}){
    const owner = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    const ownerState = owner?.state || state;
    const hasLabels = Object.prototype.hasOwnProperty.call(patch || {}, 'labels');
    const hasPositions = Object.prototype.hasOwnProperty.call(patch || {}, 'labelPositions');
    const nextLabels = hasLabels
      ? Object.assign(createDefaultSurfaceLabels(), cloneSimple(patch.labels) || {})
      : Object.assign(createDefaultSurfaceLabels(), cloneSimple(ownerState.labels) || {});
    const nextPositions = hasPositions ? normalizeSurfaceLabelPositions(patch.labelPositions) : normalizeSurfaceLabelPositions(ownerState.labelPositions);
    if(owner?.state){
      if(hasLabels){ owner.state.labels = nextLabels; }
      if(hasPositions){
        owner.state.labelPositions = nextPositions;
      }
      owner.updatedAt = Date.now();
      debugLog('Debug: surface visual state patched to owner session', {
        tabId: owner.tabId || null,
        reason: meta?.reason || null,
        labels: hasLabels,
        labelPositions: hasPositions
      });
    }
    if(!owner || isSurfaceSessionActive(owner)){
      if(hasLabels){ state.labels = nextLabels; }
      if(hasPositions){
        state.labelPositions = nextPositions;
      }
    }
    return { labels: nextLabels, labelPositions: nextPositions };
  }

  function commitSurfaceLabelPosition(owner, key, value){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab || !owner?.state) return false;
    const reason = 'surface-' + key + '-position';
    return Shared.styleUndo.commitLabelPosition({
      tab, key, value,
      read: () => normalizeSurfaceLabelPositions(owner.state.labelPositions)[key] ?? null,
      isLive: () => surfaceSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => getPayload({ tab, tabId: owner.tabId }),
      project(next){
        patchSurfaceLabelPosition(owner, key, next, { reason });
        if(isSurfaceSessionActive(owner)) Shared.graphPresentationToolbar?.refresh?.();
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('surface', { tabId: owner.tabId, reason });
        if(isSurfaceSessionActive(owner)) scheduleSurfaceDrawForSession(owner, { reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
      }
    });
  }

  function patchSurfaceLabelPosition(session = null, key, value, meta = {}){
    const owner = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    const nextPositions = normalizeSurfaceLabelPositions({
      ...normalizeSurfaceLabelPositions(owner?.state?.labelPositions || state.labelPositions),
      [key]: value || null
    });
    return patchSurfaceVisualState(owner, { labelPositions: nextPositions }, meta);
  }


  function getSurfaceDeactivationTabId(tab, meta = {}){
    return (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
  }

  function getSurfaceDeactivationSession(tab, meta = {}){
    const tabId = getSurfaceDeactivationTabId(tab, meta);
    const activeSession = getActiveSurfaceSessionForState();
    const activeTabId = getSurfaceProjectionTabId() || activeSession?.tabId || null;
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      return getSurfaceSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'surface-deactivate-target-session' }, { create: false });
    }
    return activeSession || (tabId ? getSurfaceSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'surface-deactivate-active-session' }, { create: false }) : null);
  }

  function markSurfaceSessionDrawIdle(session = null){
    if(!session){ return; }
    session.state.drawPending = false;
    session.updatedAt = Date.now();
  }

  function captureSurfaceSessionForDeactivation(tab, meta = {}){
    const tabId = getSurfaceDeactivationTabId(tab, meta);
    const activeSession = getActiveSurfaceSessionForState();
    const activeTabId = getSurfaceProjectionTabId() || activeSession?.tabId || null;
    const targetSession = getSurfaceDeactivationSession(tab, meta);
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      markSurfaceSessionDrawIdle(targetSession);
      debugLog('Debug: surface inactive-tab deactivate skipped active mirror capture', {
        tabId,
        activeTabId,
        reason: meta?.reason || 'surface-deactivate-capture'
      });
      return targetSession;
    }
    if(targetSession){
      captureSurfaceSessionStateFromActive(targetSession, { ...(meta || {}), reason: meta?.reason || 'surface-deactivate-capture' });
      markSurfaceSessionDrawIdle(targetSession);
    }
    return targetSession;
  }

  function syncSurfaceSessionRefsFromActive(session = null){
    const shaped = ensureSurfaceSessionOwnershipShape(session || projectedSurfaceSession || getActiveSurfaceSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isSurfaceSessionActive(shaped)){
      return shaped;
    }
    shaped.root = state.root || shaped.root || null;
    shaped.refs = Object.assign(createDefaultSurfaceRefs(shaped.root || null), shaped.refs || {}, {
      root: state.root || shaped.root || null,
      tablePanel: state.layout?.elements?.tablePanel || querySurfaceRoot('#surfaceTablePanel'),
      graphPanel: state.layout?.elements?.graphPanel || querySurfaceRoot('#surfaceGraphPanel'),
      panelResizer: state.layout?.elements?.panelResizer || querySurfaceRoot('#surfacePanelResizer'),
      hotWrapper: state.layout?.elements?.hotWrapper || querySurfaceRoot('#surfaceHotWrapper'),
      hotContainer: state.layout?.elements?.hotContainer || querySurfaceRoot('#surfaceHot'),
      svg: state.svg || getSurfaceNodeById('surfaceSvg'),
      svgBox: state.svgBox || state.layout?.elements?.svgBox || querySurfaceRoot('#surfaceGraphPanel .svgbox'),
      statsEl: state.statsEl || getSurfaceNodeById('surfaceStatsSummary'),
      messageEl: state.messageEl || getSurfaceNodeById('surfaceMessage'),
      exportContainer: state.exportContainer || getSurfaceNodeById('surfaceExportControls'),
      renderRow: state.renderRow || getSurfaceNodeById('surfaceRenderRow'),
      renderButton: state.renderButton || getSurfaceNodeById('surfaceRenderButton'),
      autoDrawNotice: state.autoDrawNotice || getSurfaceNodeById('surfaceAutoDrawNotice'),
      xAxis: state.axisSelects?.x || getSurfaceNodeById('surfaceXAxis'),
      yAxis: state.axisSelects?.y || getSurfaceNodeById('surfaceYAxis'),
      zAxis: state.axisSelects?.z || getSurfaceNodeById('surfaceZAxis'),
      interpolation: state.controls?.interpolation || getSurfaceNodeById('surfaceInterpolation'),
      fontSize: state.controls?.fontSize || getSurfaceNodeById('surfaceFontSize'),
      fontSizeVal: state.controls?.fontSizeVal || getSurfaceNodeById('surfaceFontSizeVal'),
      axisStroke: state.controls?.axisStroke || getSurfaceNodeById('surfaceAxisStroke'),
      axisStrokeVal: state.controls?.axisStrokeVal || getSurfaceNodeById('surfaceAxisStrokeVal'),
      axisColor: state.controls?.axisColor || getSurfaceNodeById('surfaceAxisColor'),
      showGrid: state.controls?.showGrid || getSurfaceNodeById('surfaceShowGrid'),
      showFrame: state.controls?.showFrame || getSurfaceNodeById('surfaceShowFrame'),
      showPoints: state.controls?.showPoints || getSurfaceNodeById('surfaceShowPoints'),
      showLegend: state.controls?.showLegend || getSurfaceNodeById('surfaceShowLegend'),
      loadExample: state.controls?.loadExample || getSurfaceNodeById('surfaceLoadExample'),
      importButton: state.controls?.importBtn || getSurfaceNodeById('surfaceImport'),
      fileInput: state.controls?.importFile || getSurfaceNodeById('surfaceFile'),
      notesControl: canUseSurfaceNotesControl(notesState.control) ? notesState.control : null,
      legendControl: surfaceLegendControl || null
    });
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function bindSurfaceLayoutManagerForSession(session){
    const shaped = ensureSurfaceSessionOwnershipShape(session);
    if(!shaped){ return null; }
    const ownedLayout = Shared.componentLayout?.getOwnedLayoutFor?.('surface', { tabId: shaped.tabId }) || null;
    shaped.managers.layout = ownedLayout;
    if(!shaped.tabId || isSurfaceSessionActive(shaped)){
      state.layout = ownedLayout;
    }
    return ownedLayout;
  }

  function syncSurfaceSessionManagersFromActive(session = null){
    const shaped = ensureSurfaceSessionOwnershipShape(session || projectedSurfaceSession || getActiveSurfaceSessionForState());
    if(!shaped){ return null; }
    const sessionIsActive = !shaped.tabId || isSurfaceSessionActive(shaped);
    const stateHotTabId = String(
      state.hot?.__surfaceTabId
      || state.hot?.__workspaceTabId
      || state.hot?.__graphitixTabId
      || state.hot?.__hotWorkspaceTabId
      || ''
    ).trim();
    const hotBelongsToSession = !!state.hot && (!shaped.tabId || (stateHotTabId && stateHotTabId === shaped.tabId));
    if(hotBelongsToSession){
      shaped.managers.hot = state.hot;
      const manager = state.hot?.__surfaceDataViewsManager || null;
      shaped.managers.dataViews = surfaceDataViewsManagerBelongsToSession(manager, shaped) ? manager : shaped.managers.dataViews || null;
    }
    if(sessionIsActive){
      bindSurfaceLayoutManagerForSession(shaped);
      shaped.managers.autoDraw = surfaceAutoDrawManager || shaped.managers.autoDraw || null;
      shaped.timers.scheduleDraw = state.scheduleDraw || shaped.timers.scheduleDraw || null;
      shaped.refs.facePool = Array.isArray(state._facePool) ? state._facePool.slice() : [];
      shaped.refs.pointPool = Array.isArray(state._pointPool) ? state._pointPool.slice() : [];
      shaped.refs.facePoolUsed = Number(state._facePoolUsed) || 0;
      shaped.refs.pointPoolUsed = Number(state._pointPoolUsed) || 0;
      shaped.refs.geometryPoolSvg = shaped.refs.svg || state.svg || null;
    }
    shaped.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || shaped.cache.emptyPayloadTemplate || null;
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function resolveSurfaceOverlaySession(options = {}){
    const opts = options && typeof options === 'object' ? options : {};
    if(opts.session){
      return ensureSurfaceSessionOwnershipShape(opts.session);
    }
    const tabLike = opts.tab || opts.tabId || null;
    if(tabLike){
      return getSurfaceSession(tabLike, { ...(opts || {}), reason: opts.reason || 'surface-overlay-session' }, { create: opts.create === true });
    }
    return getActiveSurfaceSessionForState();
  }

  function captureSurfaceNotesMirror(){
    const snapshot = captureSurfaceNotesSnapshot();
    return createDefaultSurfaceNotesState(snapshot);
  }

  function captureSurfaceSessionStateFromActive(session = null, meta = {}){
    const shaped = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isSurfaceSessionActive(shaped)){
      shaped.updatedAt = Date.now();
      return shaped;
    }
    const context = buildSurfaceTabContextSnapshotFromState(shaped);
    shaped.state = createDefaultSurfaceDurableState(context);
    shaped.results = createDefaultSurfaceResultsState({
      lastStats: context.lastStats,
      statsPanelModel: context.statsPanelModel
    });
    shaped.notes = createDefaultSurfaceNotesState(context.notes || captureSurfaceNotesMirror());
    syncSurfaceSessionRefsFromActive(shaped);
    syncSurfaceSessionManagersFromActive(shaped);
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function applySurfaceSessionStateToActive(session = null, options = {}){
    const shaped = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    if(!shaped){ return false; }
    const durable = createDefaultSurfaceDurableState(shaped.state || {});
    const context = Object.assign({}, durable, {
      lastStats: cloneSimple(shaped.results?.lastStats || durable.lastStats) || null,
      statsPanelModel: normalizeSurfaceStatsPanelModel(shaped.results?.statsPanelModel || durable.statsPanelModel || {}),
      notes: createDefaultSurfaceNotesState(shaped.notes || durable.notes || {})
    });
    applySurfaceTabContextSnapshot(context, { syncUi: options.syncUi !== false, session: shaped });
    state._facePool = Array.isArray(shaped.refs?.facePool) ? shaped.refs.facePool.slice() : [];
    state._pointPool = Array.isArray(shaped.refs?.pointPool) ? shaped.refs.pointPool.slice() : [];
    state._facePoolUsed = Number(shaped.refs?.facePoolUsed) || 0;
    state._pointPoolUsed = Number(shaped.refs?.pointPoolUsed) || 0;
    if(options.restoreEmptyPayload !== false && shaped.cache?.emptyPayloadTemplate){
      emptyPayloadTemplate = cloneSimple(shaped.cache.emptyPayloadTemplate) || emptyPayloadTemplate;
    }
    if(!state.root && shaped.root){
      state.root = shaped.root;
    }
    shaped.updatedAt = Date.now();
    return true;
  }

  function bindSurfaceSessionForTab(tabLike = null, meta = {}, options = {}){
    const tabId = normalizeSurfaceSessionTabId(tabLike, meta);
    if(!tabId){ return null; }
    if(projectedSurfaceSession && projectedSurfaceSession.tabId && projectedSurfaceSession.tabId !== tabId){
      captureSurfaceSessionStateFromActive(projectedSurfaceSession, {
        reason: meta?.reason || 'surface-session-switch-capture'
      });
    }
    const session = getSurfaceSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'surface-session-bind' }, { create: true });
    if(!session){ return null; }
    const root = meta?.root || resolveSurfaceRoot(tabLike || tabId || null) || session.root || null;
    session.root = root || session.root || null;
    session.refs.root = root || session.refs.root || null;
    projectedSurfaceSession = session;
    surface.__surfaceSessionTabId = session.tabId;
    surface.__boundTabId = session.tabId;
    bindSurfaceLayoutManagerForSession(session);
    if(options.apply === true){
      applySurfaceSessionStateToActive(session, options);
    }
    syncSurfaceSessionRefsFromActive(session);
    syncSurfaceSessionManagersFromActive(session);
    return session;
  }

  function setSurfaceSessionStateFromRuntimeRecord(record, meta = {}){
    if(!record || typeof record !== 'object'){
      return null;
    }
    const session = getSurfaceSession(meta?.tab || meta?.tabId || getSurfaceProjectionTabId() || null, meta, { create: true });
    if(!session){
      return null;
    }
    const source = record.state && typeof record.state === 'object' ? record.state : record;
    session.state = createDefaultSurfaceDurableState(source);
    session.results = createDefaultSurfaceResultsState({
      lastStats: source.lastStats || record.lastStats,
      statsPanelModel: source.statsPanelModel || record.statsPanelModel
    });
    session.notes = createDefaultSurfaceNotesState(record.notes || source.notes || {});
    if(record.emptyPayloadTemplate){
      session.cache.emptyPayloadTemplate = cloneSimple(record.emptyPayloadTemplate) || session.cache.emptyPayloadTemplate || null;
    }
    session.updatedAt = Date.now();
    return session;
  }

  function resolveSurfaceRoot(tabLike){
    const explicitTabId = normalizeSurfaceSessionTabId(tabLike || null, {});
    const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tabLike || null, 'surface') || null;
    if(mountedRoot){
      return mountedRoot;
    }
    if(explicitTabId){
      const sessionRoot = getSurfaceSession(explicitTabId, {
        tabId: explicitTabId,
        reason: 'surface-resolve-root'
      }, { create: false })?.root || null;
      const sessionRootOwner = String(sessionRoot?.dataset?.workspaceTabId || sessionRoot?.dataset?.tabId || '').trim();
      if(sessionRoot && sessionRootOwner === explicitTabId){
        return sessionRoot;
      }
      const currentRootOwner = String(state.root?.dataset?.workspaceTabId || state.root?.dataset?.tabId || '').trim();
      return state.root && currentRootOwner === explicitTabId ? state.root : null;
    }
    return state.root || null;
  }

  function querySurfaceRoot(selector, tabLike){
    const root = resolveSurfaceRoot(tabLike);
    if(!root || !selector){
      return null;
    }
    return root.querySelector?.(selector) || null;
  }

  function getSurfaceNodeById(id, tabLike){
    if(!id){
      return null;
    }
    const root = resolveSurfaceRoot(tabLike);
    if(root?.getElementById){
      const byId = root.getElementById(id);
      if(byId){
        return byId;
      }
    }
    return root?.querySelector?.(`#${id}`) || null;
  }

  function resolveSurfaceDrawableFrame(targetEl){
    const target = targetEl || state.svg || getSurfaceNodeById('surfaceSvg');
    const svgBox = state.svgBox
      || state.layout?.elements?.svgBox
      || target?.closest?.('.svgbox')
      || querySurfaceRoot('#surfaceGraphPanel .svgbox')
      || null;
    const frame = componentLayout?.resolveDrawableFrame?.({
      componentName: 'surface',
      plot: target,
      svgBox,
      graphPanel: state.graphPanel || state.layout?.elements?.graphPanel || querySurfaceRoot('#surfaceGraphPanel')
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

  function ensureSurfaceGraphViewport(svg, options = {}){
    const helper = Shared.graphViewport?.ensure
      || Shared.ensureGraphViewport
      || Shared.autoResizeSvg
      || global.ensureGraphViewport
      || global.autoResizeSvg;
    if(typeof helper !== 'function' || !svg){
      debugLog('Debug: surface graph viewport helper missing', {
        hasSvg: !!svg,
        reason: options?.debugLabel || options?.reason || null
      });
      return;
    }
    helper(svg, {
      padding: 16,
      debugLabel: 'surface-3d-graph',
      preserveAspectRatio: 'xMidYMid meet',
      ...options
    });
  }

  function parseSurfacePositiveNumber(value){
    const numeric = Number.parseFloat(value);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : NaN;
  }

  function resolveSurface3dFrame(drawableFrame){
    const availableWidth = parseSurfacePositiveNumber(drawableFrame?.width);
    const availableHeight = parseSurfacePositiveNumber(drawableFrame?.height);
    const dataset = state.svgBox?.dataset || {};
    const graphWidth = parseSurfacePositiveNumber(dataset.graphWidthPx || dataset.svgWidth || dataset.resizerBaseWidth);
    const graphHeight = parseSurfacePositiveNumber(dataset.graphHeightPx || dataset.svgHeight || dataset.resizerBaseHeight);
    const datasetAspect = parseSurfacePositiveNumber(dataset.resizerAspectRatio);
    const graphAspect = Number.isFinite(graphWidth) && Number.isFinite(graphHeight) && graphHeight > 0
      ? graphWidth / graphHeight
      : NaN;
    const targetAspect = Number.isFinite(datasetAspect) && datasetAspect > 0
      ? datasetAspect
      : (Number.isFinite(graphAspect) && graphAspect > 0 ? graphAspect : 1);
    const fallbackWidth = Number.isFinite(graphWidth) ? graphWidth : 640;
    const fallbackHeight = Number.isFinite(graphHeight) ? graphHeight : Math.round(fallbackWidth / targetAspect);
    let width = Number.isFinite(availableWidth) ? availableWidth : fallbackWidth;
    let height = Math.round(width / targetAspect);
    if(Number.isFinite(availableHeight) && height > availableHeight){
      height = availableHeight;
      width = Math.round(height * targetAspect);
      if(Number.isFinite(availableWidth) && width > availableWidth){
        width = availableWidth;
        height = Math.round(width / targetAspect);
      }
    }else if(!Number.isFinite(availableHeight)){
      height = fallbackHeight;
    }
    if(!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0){
      width = 640;
      height = 640;
    }
    const resolved = {
      width: Math.max(1, Math.floor(width)),
      height: Math.max(1, Math.floor(height)),
      targetAspect
    };
    debugLog('Debug: surface 3d frame resolved', {
      availableWidth: Number.isFinite(availableWidth) ? availableWidth : null,
      availableHeight: Number.isFinite(availableHeight) ? availableHeight : null,
      graphWidth: Number.isFinite(graphWidth) ? graphWidth : null,
      graphHeight: Number.isFinite(graphHeight) ? graphHeight : null,
      targetAspect,
      width: resolved.width,
      height: resolved.height
    });
    return resolved;
  }

  function getSurfaceLockRatioCheckbox(){
    if(surfaceLockRatioInput && surfaceLockRatioInput.isConnected){
      return surfaceLockRatioInput;
    }
    const svgBox = state.svgBox || querySurfaceRoot('#surfaceGraphPanel .svgbox');
    if(!svgBox){
      return null;
    }
    const controlsHost = Shared.resizer?.getGraphControlsHost?.({ svgBox }) || svgBox;
    const checkbox = controlsHost.querySelector('.resizer-aspect-checkbox');
    if(checkbox){
      surfaceLockRatioInput = checkbox;
    }
    return checkbox;
  }

  function syncSurfaceAspectControls(reason){
    if(surfaceAspectSyncing){
      return;
    }
    surfaceAspectSyncing = true;
    try{
      const lockRatioCheckbox = getSurfaceLockRatioCheckbox();
      if(!lockRatioCheckbox){
        return;
      }
      const lockLabel = lockRatioCheckbox.closest('label');
      const svgBox = state.svgBox || lockRatioCheckbox.closest('.svgbox');
      svgBox?.__sharedResizableBoxApi?.setAspectLocked?.(true, { reason: 'surface-forced-lock-ratio' });
      lockRatioCheckbox.disabled = true;
      if(lockLabel){
        if(!lockLabel.__surfaceOriginalTitle){
          lockLabel.__surfaceOriginalTitle = lockLabel.title || '';
        }
        lockLabel.title = 'Locked for 3D surface plots';
      }
      debugLog('Debug: surface aspect controls synced', {
        checked: !!lockRatioCheckbox.checked,
        disabled: !!lockRatioCheckbox.disabled,
        reason: reason || null
      });
    }finally{
      surfaceAspectSyncing = false;
    }
  }

  function refreshSurfaceLegendControlBinding(session = null){
    const owner = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    if(owner?.tabId && !isSurfaceSessionActive(owner)){
      return { owner, input: null, control: null };
    }
    const tabId = owner?.tabId || getSurfaceProjectionTabId() || null;
    const input = getSurfaceNodeById('surfaceShowLegend', tabId)
      || (state.controls.showLegend?.isConnected && (!state.root || state.root.contains?.(state.controls.showLegend))
        ? state.controls.showLegend
        : null);
    const control = input?.closest?.('label') || null;
    surfaceLegendControl = control;
    if(input){
      state.controls.showLegend = input;
    }
    return { owner, input, control };
  }

  function ensureSurfaceLegendControlPlacement(session = null){
    const binding = refreshSurfaceLegendControlBinding(session);
    const owner = binding.owner;
    if(owner?.tabId && !isSurfaceSessionActive(owner)){
      return null;
    }
    const svgBox = state.svgBox
      || state.layout?.elements?.svgBox
      || binding.control?.closest?.('.svgbox')
      || querySurfaceRoot('#surfaceGraphPanel .svgbox', owner?.tabId || null);
    if(!svgBox || !binding.control || typeof Shared.resizer?.ensureLegendControlPlacement !== 'function'){
      return null;
    }
    const menu = Shared.resizer.ensureLegendControlPlacement({
      svgBox,
      control: binding.control,
      debugLabel: 'surface-legend'
    });
    if(owner?.refs){
      owner.refs.showLegend = binding.input;
      owner.refs.legendControl = binding.control;
    }
    return menu;
  }

  function createDefaultSurfaceSettings(){
    return { ...DEFAULT_SURFACE_SETTINGS };
  }

  function createDefaultSurfaceLabels(){
    return { ...DEFAULT_SURFACE_LABELS, axisOverrides: {} };
  }

  function createDefaultSurfaceRotation(){
    if(typeof plot3d.createRotationState === 'function'){
      return plot3d.createRotationState(DEFAULT_ROTATION);
    }
    return { x: DEFAULT_ROTATION.x, y: DEFAULT_ROTATION.y };
  }

  function createDefaultSurfaceTabContext(){
    return {
      autoDrawEnabled: true,
      autoDrawReason: null,
      autoDrawLockedByThreshold: false,
      drawPending: false,
      lastDataShape: { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: null,
      lastStats: null,
      statsPanelModel: { resultsModel: null, reportModel: null },
      axisMap: { x: 0, y: 1, z: 2 },
      labelPositions: { title: null, legend: null },
      settings: createDefaultSurfaceSettings(),
      gridStyle: createDefaultGridStyle(DEFAULT_SURFACE_SETTINGS.axisStroke),
      labels: createDefaultSurfaceLabels(),
      rotation: cloneSimple(createDefaultSurfaceRotation()) || createDefaultSurfaceRotation(),
      fileName: DEFAULT_FILE_NAME,
      notes: {
        text: '',
        open: false
      }
    };
  }

  function canUseSurfaceNotesControl(noteControl){
    if(!noteControl){ return false; }
    const root = state.root || resolveSurfaceRoot(getSurfaceProjectionTabId() || null);
    const controlRoot = noteControl.root || null;
    if(controlRoot){
      return !!controlRoot.isConnected && (!root || root === controlRoot || root.contains?.(controlRoot));
    }
    return !!root && (!noteControl.element || root.contains?.(noteControl.element));
  }

  function captureSurfaceNotesSnapshot(){
    const noteControl = canUseSurfaceNotesControl(notesState.control) ? notesState.control : null;
    const text = noteControl && typeof noteControl.getValue === 'function'
      ? noteControl.getValue()
      : (notesState.text || '');
    const open = noteControl && typeof noteControl.isOpen === 'function'
      ? noteControl.isOpen()
      : !!notesState.open;
    notesState.text = text;
    notesState.open = open;
    const session = getActiveSurfaceSessionForState();
    if(session){
      session.notes = createDefaultSurfaceNotesState({ text, open });
      session.state.notes = createDefaultSurfaceNotesState({ text, open });
      session.updatedAt = Date.now();
    }
    return { text, open };
  }

  function normalizeSurfaceRotationSnapshot(rotation){
    const restored = typeof plot3d.createRotationState === 'function'
      ? plot3d.createRotationState(rotation || DEFAULT_ROTATION)
      : {
        x: Number(rotation?.x) || DEFAULT_ROTATION.x,
        y: Number(rotation?.y) || DEFAULT_ROTATION.y,
        z: Number(rotation?.z) || 0,
        quaternion: rotation?.quaternion
          ? {
            w: Number(rotation.quaternion.w) || 0,
            x: Number(rotation.quaternion.x) || 0,
            y: Number(rotation.quaternion.y) || 0,
            z: Number(rotation.quaternion.z) || 0
          }
          : null
      };
    return cloneSimple(restored) || createDefaultSurfaceRotation();
  }


  function commitSurfaceRotationState(rotation, reason = 'surface-rotation-state', ownerSession = null){
    const session = ensureSurfaceSessionOwnershipShape(ownerSession || getActiveSurfaceSessionForState());
    const current = session?.state?.rotation || state.rotation;
    const nextRotation = rotation && typeof rotation === 'object'
      ? rotation
      : (current && typeof current === 'object' ? current : createDefaultSurfaceRotation());
    if(typeof plot3d.normalizeRotation === 'function'){
      try{ plot3d.normalizeRotation(nextRotation); }catch(_err){}
    }
    if(session?.state){
      session.state.rotation = nextRotation;
      session.updatedAt = Date.now();
    }
    const shouldMirror = !session || (typeof plot3d.isRotationOwnerTabActive === 'function'
      ? plot3d.isRotationOwnerTabActive(session, 'surface')
      : isSurfaceSessionActive(session));
    if(shouldMirror){
      state.rotation = nextRotation;
    }
    debugLog('Debug: surface rotation state committed', {
      reason,
      tabId: session?.tabId || getSurfaceProjectionTabId() || null,
      rotation: {
        x: nextRotation?.x,
        y: nextRotation?.y,
        z: nextRotation?.z
      }
    });
    return nextRotation;
  }

  function setSurfaceFileName(name, session = null){
    const normalized = (typeof name === 'string' && name.trim()) ? name.trim() : DEFAULT_FILE_NAME;
    const owner = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    if(owner?.state){
      owner.state.fileName = normalized;
      owner.updatedAt = Date.now();
    }
    if(!owner || isSurfaceSessionActive(owner)){
      state.fileName = normalized;
    }
    return normalized;
  }

  function buildSurfaceTabContextSnapshotFromState(session = null){
    const defaults = createDefaultSurfaceTabContext();
    return {
      autoDrawEnabled: !!state.autoDrawEnabled,
      autoDrawReason: cloneSimple(state.autoDrawReason),
      autoDrawLockedByThreshold: !!state.autoDrawLockedByThreshold,
      drawPending: false,
      lastDataShape: cloneSimple(state.lastDataShape) || { ...defaults.lastDataShape },
      lastAutoDrawEvaluation: cloneSimple(state.lastAutoDrawEvaluation),
      lastStats: cloneSimple(state.lastStats),
      statsPanelModel: captureSurfaceStatsPanelModel(null, session),
      axisMap: cloneSimple(state.axisMap) || { ...defaults.axisMap },
      labelPositions: normalizeSurfaceLabelPositions(state.labelPositions),
      settings: Object.assign(createDefaultSurfaceSettings(), cloneSimple(state.settings) || {}),
      gridStyle: sanitizeGridStyle(state.gridStyle, state.settings?.axisStroke ?? defaults.settings.axisStroke),
      labels: Object.assign(createDefaultSurfaceLabels(), cloneSimple(state.labels) || {}),
      rotation: normalizeSurfaceRotationSnapshot(state.rotation),
      fileName: setSurfaceFileName(session?.state?.fileName || DEFAULT_FILE_NAME, session),
      notes: captureSurfaceNotesSnapshot()
    };
  }

  function applySurfaceTabContextSnapshot(context, options = {}){
    const defaults = createDefaultSurfaceTabContext();
    const source = context && typeof context === 'object' ? context : defaults;
    state.autoDrawEnabled = !!source.autoDrawEnabled;
    state.autoDrawReason = cloneSimple(source.autoDrawReason) || null;
    state.autoDrawLockedByThreshold = !!source.autoDrawLockedByThreshold;
    state.drawPending = false;
    state.lastDataShape = cloneSimple(source.lastDataShape) || { ...defaults.lastDataShape };
    state.lastAutoDrawEvaluation = cloneSimple(source.lastAutoDrawEvaluation) || null;
    state.lastStats = cloneSimple(source.lastStats) || null;
    state.statsPanelModel = normalizeSurfaceStatsPanelModel(source.statsPanelModel || {});
    state.axisMap = Object.assign({}, defaults.axisMap, cloneSimple(source.axisMap) || {});
    state.labelPositions = normalizeSurfaceLabelPositions(source.labelPositions, source.legendPosition);
    state.settings = Object.assign(createDefaultSurfaceSettings(), cloneSimple(source.settings) || {});
    setGridStyle(source.gridStyle, state.settings?.axisStroke ?? defaults.settings.axisStroke);
    state.labels = Object.assign(createDefaultSurfaceLabels(), cloneSimple(source.labels) || {});
    state.rotation = normalizeSurfaceRotationSnapshot(source.rotation);
    commitSurfaceRotationState(state.rotation, 'surface-context-apply');
    const ownerSession = options.session || null;
    setSurfaceFileName(source.fileName, ownerSession);
    notesState.text = source.notes?.text == null ? '' : String(source.notes.text);
    notesState.open = !!source.notes?.open;
    if(options.syncUi !== false){
      cacheDom();
      applySettingsToControls();
      updateAxisOptions();
      if(state.lastStats){
        updateStats(state.lastStats);
      }else{
        restoreSurfaceStatsPanelModel(state.statsPanelModel, ownerSession);
      }
      if(canUseSurfaceNotesControl(notesState.control)){
        notesState.control.setValue(notesState.text);
        notesState.control.setOpen(notesState.open);
      }
      surfaceAutoDrawManager?.updateUi?.();
      syncSurfaceAutoDrawNoticeWidth('tab-context-activate');
    }
  }

  function scheduleSurfaceViewRefresh(reason, extraOptions){
    const options = (extraOptions && typeof extraOptions === 'object') ? extraOptions : {};
    const nextReason = reason || options.reason || 'surface-view-refresh';
    const ownerTabId = normalizeSurfaceSessionTabId(options.tabId || options.workspaceTabId || options.tab?.id || getSurfaceProjectionTabId() || null, {});
    const ownerSession = ownerTabId
      ? getSurfaceSession(ownerTabId, { tabId: ownerTabId, reason: nextReason }, { create: false })
      : getActiveSurfaceSessionForState();
    const normalizedReason = String(nextReason || '').toLowerCase();
    const passiveReason = normalizedReason.includes('restore')
      || normalizedReason.includes('payload')
      || normalizedReason.includes('programmatic')
      || normalizedReason.includes('auto')
      || normalizedReason.includes('init')
      || normalizedReason.includes('observer')
      || normalizedReason.includes('layout')
      || normalizedReason.includes('sync');
    const lifecycleMeta = {
      tabId: ownerTabId || getSurfaceProjectionTabId() || null,
      reason: nextReason,
      source: 'surface-view-refresh',
      forceDraw: options.force === true,
      userInitiated: options.userInitiated === true || (options.userInitiated !== false && !passiveReason)
    };
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('surface', lifecycleMeta)){
      debugLog('Debug: surface view refresh suppressed by lifecycle', { reason: nextReason, tabId: lifecycleMeta.tabId || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'surface', tabId: lifecycleMeta.tabId || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'surface-view-refresh' } });
      return;
    }
    const scheduleOptions = sanitizeSurfaceDrawOptions(Object.assign({}, options, {
      tabId: ownerTabId || options.tabId || undefined,
      renderImpact: options.renderImpact || 'layout',
      reason: nextReason,
      source: 'surface-view-refresh',
      forceDraw: lifecycleMeta.forceDraw === true,
      userInitiated: lifecycleMeta.userInitiated === true
    }), {
      tabId: ownerTabId || null,
      reason: nextReason
    });
    scheduleSurfaceDrawForSession(ownerSession || getActiveSurfaceSessionForState(), scheduleOptions);
  }

  function markSurfaceRotationUserModified(ownerSession = null){
    const sessionApi = global.Main?.session || null;
    if(!sessionApi){
      return false;
    }
    const session = ensureSurfaceSessionOwnershipShape(ownerSession || getActiveSurfaceSessionForState());
    const tabId = normalizeSurfaceSessionTabId(session?.tabId || getSurfaceProjectionTabId() || sessionApi.workspaceState?.activeTabId || null, {});
    const reason = 'surface-rotation-change';
    const meta = {
      origin: 'user',
      source: 'surface-rotation',
      affectsPayload: true
    };
    if(!tabId || typeof sessionApi.markTabUserModified !== 'function'){
      return false;
    }
    return !!sessionApi.markTabUserModified(tabId, reason, meta);
  }

  function captureSurfaceRotationViewport(svg){
    const viewBox = svg?.viewBox?.baseVal;
    if(!viewBox || !Number.isFinite(viewBox.x) || !Number.isFinite(viewBox.y)
      || !Number.isFinite(viewBox.width) || viewBox.width <= 0
      || !Number.isFinite(viewBox.height) || viewBox.height <= 0){
      return null;
    }
    return {
      x: viewBox.x,
      y: viewBox.y,
      width: viewBox.width,
      height: viewBox.height
    };
  }

  function applySurfaceRotationViewport(svg, viewport){
    if(!svg || !viewport){
      return false;
    }
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.minWidth = '0';
    svg.style.minHeight = '0';
    svg.style.display = 'block';
    const format = value => Math.round(Number(value) * 1000) / 1000;
    svg.setAttribute('viewBox', `${format(viewport.x)} ${format(viewport.y)} ${format(viewport.width)} ${format(viewport.height)}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    return true;
  }

  function isFiniteSurfacePoint(point){
    return !!point
      && Number.isFinite(Number(point.x))
      && Number.isFinite(Number(point.y))
      && Number.isFinite(Number(point.z));
  }

  function normalizeSurfaceFaceIndices(sourceIndices, pointCount){
    if(!Array.isArray(sourceIndices) || sourceIndices.length < 3){
      return null;
    }
    const indices = sourceIndices.map(value => {
      if(typeof value === 'number' && Number.isInteger(value)){
        return value;
      }
      if(typeof value === 'string' && /^\d+$/.test(value.trim())){
        return Number(value);
      }
      return null;
    });
    return indices.every(index => (
      Number.isInteger(index) && index >= 0 && index < pointCount
    )) ? indices : null;
  }

  function normalizeSurfaceRotationModel(model){
    if(!model || typeof model !== 'object' || ![1, 2].includes(Number(model.version))){
      return null;
    }
    const points = Array.isArray(model.points) ? model.points : [];
    const faces = Array.isArray(model.faces) ? model.faces : [];
    const corners = Array.isArray(model.corners) ? model.corners : [];
    const ranges = model.ranges && typeof model.ranges === 'object' ? model.ranges : null;
    const hasFiniteRange = axis => !!ranges?.[axis]
      && Number.isFinite(Number(ranges[axis].min))
      && Number.isFinite(Number(ranges[axis].max))
      && Number(ranges[axis].max) >= Number(ranges[axis].min);
    const width = Number(model.width);
    const height = Number(model.height);
    const margin = model.margin && typeof model.margin === 'object' ? model.margin : null;
    const marginValid = !!margin && ['top', 'right', 'bottom', 'left'].every(key => (
      Number.isFinite(Number(margin[key])) && Number(margin[key]) >= 0
    ));
    const zMin = Number(model.zMin);
    const zMax = Number(model.zMax);
    const shouldRenderFaces = model.shouldRenderFaces === true;
    const shouldRenderPoints = model.shouldRenderPoints === true;
    if(!points.length || !points.every(isFiniteSurfacePoint)){
      return null;
    }
    const pointIndexByReference = new Map(points.map((point, index) => [point, index]));
    const pointIndexByCoordinate = new Map(points.map((point, index) => [
      `${Number(point.x)}\u0000${Number(point.y)}\u0000${Number(point.z)}`,
      index
    ]));
    const resolveLegacyPointIndex = point => {
      const referenceIndex = pointIndexByReference.get(point);
      if(Number.isInteger(referenceIndex)){
        return referenceIndex;
      }
      return pointIndexByCoordinate.get(`${Number(point?.x)}\u0000${Number(point?.y)}\u0000${Number(point?.z)}`);
    };
    const normalizedFaces = faces.map(face => {
      const sourceIndices = Array.isArray(face?.indices)
        ? face.indices
        : (Array.isArray(face?.vertices) ? face.vertices.map(resolveLegacyPointIndex) : null);
      const indices = normalizeSurfaceFaceIndices(sourceIndices, points.length);
      if(!indices){
        return null;
      }
      return {
        indices,
        value: Number(face.value)
      };
    });
    const facesValid = normalizedFaces.length === faces.length && normalizedFaces.every(face => (
      !!face
      && face.indices.length >= 3
      && Number.isFinite(face.value)
    )) && (!shouldRenderFaces || faces.length > 0);
    if(!corners.length
      || corners.length !== 8
      || !corners.every(isFiniteSurfacePoint)
      || !Number.isFinite(width)
      || width <= 0
      || !Number.isFinite(height)
      || height <= 0
      || !marginValid
      || !Number.isFinite(zMin)
      || !Number.isFinite(zMax)
      || zMax < zMin
      || !hasFiniteRange('x')
      || !hasFiniteRange('y')
      || !hasFiniteRange('z')
      || (!shouldRenderFaces && !shouldRenderPoints)
      || !facesValid){
      return null;
    }
    const clone = cloneSimple({
      ...model,
      version: 2,
      faces: normalizedFaces
    });
    return clone && typeof clone === 'object' ? clone : null;
  }

  function setSurfaceRotationModel(session = null, model = null){
    const ownerSession = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    if(!ownerSession){
      return null;
    }
    ownerSession.cache.rotationModel = normalizeSurfaceRotationModel(model);
    ownerSession.updatedAt = Date.now();
    return ownerSession.cache.rotationModel;
  }

  function buildSurfaceRotationModel(options = {}){
    const points = Array.isArray(options.points) ? options.points : [];
    const validPoints = points.length > 0 && points.every(isFiniteSurfacePoint);
    const pointIndexByReference = validPoints
      ? new Map(points.map((point, index) => [point, index]))
      : new Map();
    const pointIndexByCoordinate = validPoints
      ? new Map(points.map((point, index) => [
        `${Number(point.x)}\u0000${Number(point.y)}\u0000${Number(point.z)}`,
        index
      ]))
      : new Map();
    const resolvePointIndex = point => {
      const referenceIndex = pointIndexByReference.get(point);
      if(Number.isInteger(referenceIndex)){
        return referenceIndex;
      }
      return pointIndexByCoordinate.get(`${Number(point?.x)}\u0000${Number(point?.y)}\u0000${Number(point?.z)}`);
    };
    const faces = (Array.isArray(options.faces) ? options.faces : [])
      .map(face => {
        const sourceIndices = Array.isArray(face?.indices)
          ? face.indices
          : (Array.isArray(face?.vertices) ? face.vertices.map(resolvePointIndex) : null);
        const indices = normalizeSurfaceFaceIndices(sourceIndices, points.length);
        const value = Number(face.value);
        if(!indices || !Number.isFinite(value)){
          return null;
        }
        return {
          indices,
          value
        };
      })
      .filter(Boolean);
    return {
      version: 2,
      points,
      faces,
      meshKey: options.meshKey,
      meshStats: options.meshStats,
      corners: options.corners || [],
      ranges: options.ranges || null,
      width: Number(options.width) || 0,
      height: Number(options.height) || 0,
      margin: options.margin || null,
      legendShiftX: Number(options.legendShiftX) || 0,
      axisTicks: options.axisTicks || null,
      labels: options.labels || null,
      fontSize: Number(options.fontSize) || 12,
      tickFontSize: Number(options.tickFontSize) || Number(options.fontSize) || 12,
      axisStrokeWidth: Number(options.axisStrokeWidth) || 1,
      showGrid: !!options.showGrid,
      showFrame: !!options.showFrame,
      axisColor: options.axisColor || '#3b3b3b',
      textColor: options.textColor || '#000000',
      themeDark: !!options.themeDark,
      gridColor: options.gridColor || DEFAULT_GRID_COLOR,
      gridDash: options.gridDash || null,
      gridOpacity: Number.isFinite(Number(options.gridOpacity)) ? Number(options.gridOpacity) : 1,
      gridStrokeWidth: Number(options.gridStrokeWidth) || 1,
      zMin: Number(options.zMin),
      zMax: Number(options.zMax),
      colorRamp: options.colorRamp || 'viridis',
      shouldRenderFaces: !!options.shouldRenderFaces,
      shouldRenderPoints: !!options.shouldRenderPoints
    };
  }

  function bindSurfaceRotationRenderer(session = null, svg = null, modelOverride = null, colorForValue = null){
    const ownerSession = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    const targetSvg = svg || ownerSession?.refs?.svg || null;
    const cachedModel = ownerSession?.cache?.rotationModel || null;
    const model = (!modelOverride || modelOverride === cachedModel)
      ? cachedModel
      : normalizeSurfaceRotationModel(modelOverride);
    if(!ownerSession || !targetSvg || !model || typeof plot3d.rotatePoint !== 'function' || typeof plot3d.createProjector !== 'function'){
      if(ownerSession?.refs){
        ownerSession.refs.rotationRenderer = null;
      }
      return false;
    }
    ownerSession.cache.rotationModel = model;
    ownerSession.refs.svg = targetSvg;
    const colorFor = colorForValue || colorScaleFactory(model.zMin, model.zMax, model.colorRamp);
    ownerSession.refs.rotationRenderer = rotation => {
      if(ownerSession.refs?.svg !== targetSvg
        || (typeof plot3d.isRotationOwnerActive === 'function'
          && !plot3d.isRotationOwnerActive(ownerSession, 'surface', targetSvg))){
        return false;
      }
      const axisLayer = targetSvg.querySelector('g.surface-layer-axes');
      const backgroundLayer = targetSvg.querySelector('g.surface-layer-background');
      const frontLayer = targetSvg.querySelector('g.surface-layer-foreground');
      const geometryLayer = targetSvg.querySelector('g.surface-layer-geometry');
      if(!axisLayer || !backgroundLayer || !frontLayer || !geometryLayer){
        return false;
      }
      ensureSurfaceGeometryPoolsSynced('surface-rotation-renderer', ownerSession, targetSvg);
      const fastRotate = point => plot3d.rotatePoint(point, rotation);
      const fastRotatedCorners = model.corners.map(fastRotate);
      const fastRotatedPoints = model.points.map(fastRotate);
      const fastProjector = plot3d.createProjector({
        rotatedPoints: fastRotatedPoints.concat(fastRotatedCorners),
        rotatedCorners: fastRotatedCorners,
        width: model.width,
        height: model.height,
        margin: model.margin,
        shiftX: model.legendShiftX
      });
      const fastProject = point => fastProjector.project(point);
      axisLayer.replaceChildren();
      backgroundLayer.replaceChildren();
      frontLayer.replaceChildren();
      plot3d.renderAxesAndGrid({
        svg: axisLayer,
        project: fastProject,
        rotatePoint: fastRotate,
        axisRanges: model.ranges,
        axisTicks: model.axisTicks,
        axisLabels: model.labels,
        fontSize: model.fontSize,
        tickFontSize: model.tickFontSize,
        axisStrokeWidth: model.axisStrokeWidth,
        chartStyle,
        showGrid: model.showGrid,
        showFrame: model.showFrame,
        showPanes: model.showFrame,
        axisColor: model.axisColor,
        frameColor: model.axisColor,
        tickTextColor: model.textColor,
        axisLabelColor: model.textColor,
        paneFill: model.themeDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.03)',
        paneOpacityRange: model.themeDark ? { min: 0.10, max: 0.22 } : { min: 0.01, max: 0.05 },
        gridColor: model.gridColor,
        gridDash: model.gridDash || undefined,
        gridOpacity: model.gridOpacity,
        gridStrokeWidth: model.gridStrokeWidth,
        gridOutlineColors: { primary: model.gridColor, secondary: model.gridColor },
        paneTarget: backgroundLayer,
        gridTarget: backgroundLayer,
        backFrameTarget: backgroundLayer,
        backAxisTarget: backgroundLayer,
        frontFrameTarget: frontLayer,
        axisTarget: axisLayer,
        labelTarget: axisLayer,
        onAxisTickLabel: markSurface3dAxisTickLabel,
        onAxisLabel: (node, axisKey) => bindSurface3dAxisLabelEditor(node, axisKey, ownerSession)
      });
      const faceGroup = geometryLayer.querySelector('g.surface-faces');
      const facePool = ownerSession.refs.facePool;
      if(model.shouldRenderFaces && (!faceGroup || !Array.isArray(facePool) || facePool.length < model.faces.length)){
        return false;
      }
      if(faceGroup && Array.isArray(facePool)){
        if(model.shouldRenderFaces){
          const orderedFaces = model.faces.map(face => {
            const rotated = face.indices.map(index => fastRotatedPoints[index]);
            return {
              depth: rotated.reduce((sum, value) => sum + value.z, 0) / rotated.length,
              points: rotated.map(fastProject),
              value: face.value
            };
          }).sort((a, b) => a.depth - b.depth);
          orderedFaces.forEach((face, order) => {
            const polygon = facePool[order];
            if(!polygon){ return; }
            polygon.setAttribute('points', face.points.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' '));
            polygon.setAttribute('fill', colorFor(face.value));
            polygon.style.display = '';
            if(faceGroup.children[order] !== polygon){
              faceGroup.appendChild(polygon);
            }
          });
          for(let index = orderedFaces.length; index < facePool.length; index += 1){
            const unused = facePool[index];
            if(unused?.style){ unused.style.display = 'none'; }
          }
          ownerSession.refs.facePoolUsed = orderedFaces.length;
          faceGroup.style.display = '';
        }else{
          facePool.forEach(node => {
            if(node?.style){ node.style.display = 'none'; }
          });
          ownerSession.refs.facePoolUsed = 0;
          faceGroup.style.display = 'none';
        }
      }
      const pointGroup = geometryLayer.querySelector('g.surface-points');
      const pointPool = ownerSession.refs.pointPool;
      if(model.shouldRenderPoints && (!pointGroup || !Array.isArray(pointPool) || pointPool.length < model.points.length)){
        return false;
      }
      if(pointGroup && Array.isArray(pointPool)){
        if(model.shouldRenderPoints){
          const orderedPoints = fastRotatedPoints.map((point, index) => ({
            depth: point.z,
            projected: fastProject(point),
            value: model.points[index]?.z
          })).sort((a, b) => a.depth - b.depth);
          orderedPoints.forEach((entry, order) => {
            const circle = pointPool[order];
            if(!circle){ return; }
            circle.setAttribute('cx', entry.projected.x);
            circle.setAttribute('cy', entry.projected.y);
            circle.setAttribute('fill', colorFor(entry.value));
            circle.style.display = '';
            if(pointGroup.children[order] !== circle){
              pointGroup.appendChild(circle);
            }
          });
          for(let index = orderedPoints.length; index < pointPool.length; index += 1){
            const unused = pointPool[index];
            if(unused?.style){ unused.style.display = 'none'; }
          }
          ownerSession.refs.pointPoolUsed = orderedPoints.length;
          pointGroup.style.display = '';
        }else{
          pointPool.forEach(node => {
            if(node?.style){ node.style.display = 'none'; }
          });
          ownerSession.refs.pointPoolUsed = 0;
          pointGroup.style.display = 'none';
        }
      }
      applySurfaceRotationViewport(targetSvg, ownerSession.timers.rotationViewport);
      return true;
    };
    return true;
  }

  function resetSurfaceRotationFrameState(ownerSession = null){
    const session = ensureSurfaceSessionOwnershipShape(ownerSession);
    if(!session){
      return false;
    }
    const frameId = session.timers.rotationFrameId;
    if(frameId != null){
      try{ Shared.componentLifecycle?.cancelComponentFrame?.(surface, frameId); }catch(_err){}
    }
    session.timers.rotationActive = false;
    session.timers.rotationPending = false;
    session.timers.rotationFrameId = null;
    session.timers.rotationViewport = null;
    return true;
  }

  function scheduleSurfaceRotationRedraw(rotation = null, ownerSession = null){
    const session = ensureSurfaceSessionOwnershipShape(ownerSession || getActiveSurfaceSessionForState());
    const ownerSvg = session?.refs?.svg || null;
    if(!session || (typeof plot3d.isRotationOwnerActive === 'function'
      && !plot3d.isRotationOwnerActive(session, 'surface', ownerSvg))){
      return false;
    }
    commitSurfaceRotationState(rotation || state.rotation, 'surface-rotation-change', session);
    if(session.timers.rotationPending){
      return true;
    }
    session.timers.rotationPending = true;
    const scheduleFrame = typeof global.requestAnimationFrame === 'function'
      ? global.requestAnimationFrame.bind(global)
      : callback => global.setTimeout(callback, 16);
    const runFrame = () => {
      session.timers.rotationFrameId = null;
      session.timers.rotationPending = false;
      if(typeof plot3d.isRotationOwnerActive === 'function'
        && !plot3d.isRotationOwnerActive(session, 'surface', ownerSvg)){
        if(!session.timers.rotationActive){
          session.timers.rotationViewport = null;
        }
        return;
      }
      const renderer = session.refs?.rotationRenderer;
      if(typeof renderer === 'function' && renderer(session.state.rotation) === true){
        if(!session.timers.rotationActive){
          // Release the transient owner lock without fitting again. The invisible
          // rotation hit surface spans the frame and is never viewport authority.
          session.timers.rotationViewport = null;
        }
        return;
      }
      const fallbackScheduled = scheduleSurfaceDrawForSession(session, {
        renderImpact: 'layout',
        silentOverlay: true,
        force: true,
        userInitiated: true,
        reason: 'rotation'
      });
      if(fallbackScheduled !== true && !session.timers.rotationActive){
        session.timers.rotationViewport = null;
      }
    };
    const rejectStaleFrame = () => {
      session.timers.rotationFrameId = null;
      session.timers.rotationPending = false;
      if(!session.timers.rotationActive){
        session.timers.rotationViewport = null;
      }
    };
    const scopedFrame = Shared.componentLifecycle?.scheduleComponentFrame?.(
      surface,
      'surface',
      { tabId: session.tabId, reason: 'surface-rotation-frame' },
      runFrame,
      rejectStaleFrame
    );
    if(scopedFrame != null){
      session.timers.rotationFrameId = scopedFrame;
    }else{
      session.timers.rotationFrameId = scheduleFrame(runFrame);
    }
    return true;
  }

  function bindSurface3dRotationControls(svg, debugLabel, ownerSession = null){
    if(!svg || typeof plot3d.attachRotationControls !== 'function'){
      return false;
    }
    const rotationSession = ensureSurfaceSessionOwnershipShape(ownerSession || getActiveSurfaceSessionForState());
    if(!rotationSession){
      return false;
    }
    rotationSession.refs.svg = svg;
    const rotationState = commitSurfaceRotationState(rotationSession?.state?.rotation || null, 'surface-rotation-bind', rotationSession);
    if(typeof plot3d.ensureRotationHitSurface === 'function'){
      plot3d.ensureRotationHitSurface(svg, {
        debugLabel: debugLabel || 'surface-plot'
      });
    }
    plot3d.attachRotationControls(svg, {
      state: rotationState,
      managesGraphEditGesture: true,
      ownerSession: rotationSession,
      componentKey: 'surface',
      keyboardFocusTarget: true,
      keyboardLabel: 'Surface graph',
      onStart: (_event, state) => {
        if(rotationSession?.timers){
          rotationSession.timers.rotationActive = true;
          rotationSession.timers.rotationViewport = captureSurfaceRotationViewport(svg);
        }
        commitSurfaceRotationState(state, 'surface-rotation-start', rotationSession);
      },
      onChange: (_event, state) => scheduleSurfaceRotationRedraw(state, rotationSession),
      onEnd: (_event, state, gesture) => {
        commitSurfaceRotationState(state, 'surface-rotation-end', rotationSession);
        if(rotationSession?.timers){
          rotationSession.timers.rotationActive = false;
        }
        if(gesture?.didMove && gesture?.canceled !== true){
          markSurfaceRotationUserModified(rotationSession);
        }
        if(rotationSession?.timers && !rotationSession.timers.rotationPending){
          // The renderer already reapplied the captured viewport to the SVG.
          rotationSession.timers.rotationViewport = null;
        }
      },
      debugLabel: debugLabel || 'surface-plot',
      shouldIgnorePointer: (event) => {
        if(typeof plot3d.isInteractivePointerTarget === 'function'){
          return plot3d.isInteractivePointerTarget(event?.target);
        }
        return typeof plot3d.isLegendPointerTarget === 'function' && plot3d.isLegendPointerTarget(event?.target);
      }
    });
    debugLog('Debug: surface 3d rotation handlers bound', {
      label: debugLabel || 'surface-plot'
    });
    return true;
  }

  function rehydrateActiveSurface3dInteraction(ownerSession = null, debugLabel = 'surface-3d-rehydrate'){
    const session = ensureSurfaceSessionOwnershipShape(ownerSession || getActiveSurfaceSessionForState());
    const root = session?.refs?.root || session?.root || state.root || null;
    const referencedSvg = session?.refs?.svg || null;
    const svg = referencedSvg && root?.contains?.(referencedSvg)
      ? referencedSvg
      : root?.querySelector?.('#surfaceSvg');
    if(!session || !svg){
      return false;
    }
    session.refs.svg = svg;
    syncSurfaceGeometryPoolsFromDom(debugLabel, session, svg);
    const rendererBound = bindSurfaceRotationRenderer(session, svg);
    const controlsBound = bindSurface3dRotationControls(svg, debugLabel, session);
    return rendererBound || controlsBound;
  }

  function isSurfaceFontStyleEvent(detail){
    if(Shared.statsFigureSummary?.isSummaryStyleEvent?.(detail)){
      return false;
    }
    const scopeId = detail?.scopeId || null;
    const storeKey = typeof detail?.storeKey === 'string' ? detail.storeKey : '';
    return scopeId === 'surface' || storeKey.startsWith('surface::');
  }

  function ensureSurfaceFontEventListener(){
    if(surfaceFontEventBound || !global.document || typeof global.document.addEventListener !== 'function'){
      return;
    }
    global.document.addEventListener('fontControls:styleChanged', event => {
      const detail = event?.detail || {};
      if(!isSurfaceFontStyleEvent(detail)){
        return;
      }
      scheduleSurfaceViewRefresh('font-style-change', { tabId: detail.tabId || null });
    });
    surfaceFontEventBound = true;
  }

  function getAxisStrokeWidthBase(){
    const numeric = Number(state.settings?.axisStroke);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : DEFAULT_SURFACE_SETTINGS.axisStroke;
  }

  function normalizeSurfaceThemeColor(value, fallback){
    return (typeof value === 'string' && value.trim()) ? value.trim() : fallback;
  }

  function isSurfaceDarkTheme(settings = state.settings){
    const resolved = Shared.colorSchemes?.resolveThemeState?.('surface', { config: settings || {} });
    return resolved ? resolved.isDark === true : (String(settings?.colorScheme || '').toLowerCase() === 'dark');
  }

  function createDefaultGridStyle(fallbackThickness){
    const thickness = Number.isFinite(Number(fallbackThickness)) && Number(fallbackThickness) >= 0
      ? Number(fallbackThickness)
      : DEFAULT_SURFACE_SETTINGS.axisStroke;
    return {
      color: DEFAULT_GRID_COLOR,
      thickness,
      pattern: 'solid',
      transparency: 0
    };
  }

  function sanitizeGridStyle(style, fallbackThickness){
    const fallback = createDefaultGridStyle(fallbackThickness);
    if(gridControls && typeof gridControls.sanitizeStyle === 'function'){
      return gridControls.sanitizeStyle(style, fallback);
    }
    const source = style && typeof style === 'object' ? style : {};
    const color = typeof source.color === 'string' && source.color.trim() ? source.color : fallback.color;
    const thicknessRaw = Number(source.thickness);
    const thickness = Number.isFinite(thicknessRaw) && thicknessRaw >= 0 ? thicknessRaw : fallback.thickness;
    const patternRaw = String(source.pattern || fallback.pattern || 'solid').toLowerCase();
    const pattern = (patternRaw === 'dashed' || patternRaw === 'dotted' || patternRaw === 'solid') ? patternRaw : 'solid';
    const transparencyRaw = Number(source.transparency);
    const transparency = Number.isFinite(transparencyRaw) ? Math.max(0, Math.min(100, transparencyRaw)) : fallback.transparency;
    return { color, thickness, pattern, transparency };
  }

  function ensureGridStyle(fallbackThickness){
    state.gridStyle = sanitizeGridStyle(state.gridStyle, fallbackThickness);
    return state.gridStyle;
  }

  function getGridStyle(fallbackThickness){
    return sanitizeGridStyle(ensureGridStyle(fallbackThickness), fallbackThickness);
  }

  function setGridStyle(style, fallbackThickness){
    state.gridStyle = sanitizeGridStyle(style, fallbackThickness);
  }

  function activateSurfaceDataToolbar(reason){
    const now = Date.now();
    const tabId = String(getSurfaceProjectionTabId() || Shared.workspaceTabs?.getActiveSessionInfo?.('surface')?.tabId || 'global');
    const lastActivation = Number(surfaceDataToolbarLastActivationByTabId.get(tabId)) || 0;
    if(now - lastActivation < 80){
      return false;
    }
    surfaceDataToolbarLastActivationByTabId.set(tabId, now);
    const activated = !!Shared.workspaceToolbar?.activateSection?.('surface', 'Data');
    if(activated){
      debugLog('Debug: surface data toolbar activated', { reason: reason || 'unknown' });
    }
    return activated;
  }

  function ensureSurfaceDataViewsForHot(hotInstance, options = {}){
    const ownerSession = getSurfaceSessionForHot(hotInstance, { reason: 'surface-dataviews-owner' }, { create: true })
      || getActiveSurfaceSessionForState();
    const ownerTabId = ownerSession?.tabId || getSurfaceHotOwnerTabId(hotInstance) || getSurfaceProjectionTabId() || null;
    const hostWrapper = options.wrapper || getSurfaceNodeById('surfaceHotWrapper');
    const hostContainer = options.container || hotInstance?.__surfaceHostContainer || getSurfaceNodeById('surfaceHot');
    const manager = Shared.componentLifecycle?.ensureOwnedDataViewsManager?.({
      hotInstance,
      componentKey: 'surface',
      managerField: '__surfaceDataViewsManager',
      ownerTabId,
      runtimeKey: SURFACE_RUNTIME_KEY,
      runtimeKeyField: '__surfaceRuntimeKey',
      hostContainerField: '__surfaceHostContainer',
      wrapper: hostWrapper,
      container: hostContainer,
      createOptions: {
        componentKey: 'surface',
        maxViews: SURFACE_DATA_VIEW_MAX,
        initialData: hotInstance?.getData?.() || [],
        onActiveViewChanged(view, meta){
          if(!view || !hotInstance || typeof hotInstance.loadData !== 'function'){
            return;
          }
          Shared.dataViews.applyViewToTable(hotInstance, view, {
            exclusionSource: 'surface-data-view-switch',
            filterReason: 'surface-data-view-switch'
          });
          const session = getSurfaceSessionForHot(hotInstance, { reason: 'surface-data-view-switch' }, { create: false })
            || ownerSession
            || getActiveSurfaceSessionForState();
          if(session){
            session.managers.hot = hotInstance;
            const currentManager = hotInstance.__surfaceDataViewsManager || null;
            session.managers.dataViews = surfaceDataViewsManagerBelongsToSession(currentManager, session) ? currentManager : session.managers.dataViews || null;
            session.state.drawPending = true;
            session.updatedAt = Date.now();
          }
          if(!isSurfaceSessionActive(session)){
            return;
          }
          updateAxisOptions();
          markSurfaceOverlayPending('data-view-switch');
          scheduleSurfaceDrawForSession(session, {
            renderImpact: 'structural',
            reason: 'data-view-switch',
            userInitiated: String(meta?.reason || '').trim().toLowerCase() === 'tab-click'
          });
        },
        onInteraction(){
          if(isSurfaceSessionActive(getSurfaceSessionForHot(hotInstance, { reason: 'surface-dataview-interaction' }, { create: false }))){
            activateSurfaceDataToolbar('data-tab-interaction');
          }
        }
      },
      onCreated(){
        debugLog('Debug: surface data views manager created', {
          tabId: getSurfaceHotOwnerTabId(hotInstance) || null
        });
      }
    });
    if(!manager){
      return null;
    }
    const currentOwnerSession = getSurfaceSessionForHot(hotInstance, { reason: 'surface-dataviews-owner-refresh' }, { create: true })
      || ownerSession;
    if(currentOwnerSession){
      currentOwnerSession.managers.hot = hotInstance;
      currentOwnerSession.managers.dataViews = surfaceDataViewsManagerBelongsToSession(manager, currentOwnerSession) ? manager : currentOwnerSession.managers.dataViews || null;
      currentOwnerSession.updatedAt = Date.now();
    }
    if(isSurfaceSessionActive(currentOwnerSession)){
      syncSurfaceSessionManagersFromActive(currentOwnerSession);
    }
    return manager;
  }

  function syncSurfaceActiveDataViewFromHot(hotInstance, reason){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function'){
      return;
    }
    const ownerSession = getSurfaceSessionForHot(hot, { reason: 'surface-active-dataview-sync' }, { create: false, fallbackActive: false });
    if(ownerSession && !isSurfaceSessionActive(ownerSession)){
      debugLog('Debug: surface active DataView sync skipped for inactive HOT owner', {
        ownerTabId: ownerSession.tabId || null,
        activeTabId: getSurfaceProjectionTabId() || null,
        reason: reason || null
      });
      return;
    }
    Shared.componentLifecycle?.refreshOwnedDataViewsManagerFromHot?.({
      hotInstance: hot,
      componentKey: 'surface',
      managerField: '__surfaceDataViewsManager',
      session: ownerSession,
      belongsToSession: surfaceDataViewsManagerBelongsToSession,
      reason
    });
    syncSurfaceSessionManagersFromActive();
  }

  function applySurfaceTransformToNewView(transformSpec, options = {}){
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(!hot){
      return false;
    }
    const manager = ensureSurfaceDataViewsForHot(hot, {
      wrapper: getSurfaceNodeById('surfaceHotWrapper'),
      container: hot.__surfaceHostContainer || getSurfaceNodeById('surfaceHot')
    });
    if(!manager || typeof manager.applyTransform !== 'function'){
      console.warn('surface data transform skipped: Shared.dataViews unavailable');
      return false;
    }
    syncSurfaceActiveDataViewFromHot(hot, 'transform-before');
    const transformRequest = {
      title: options.title,
      reason: options.reason || 'toolbar-transform',
      transformOptions: Object.assign({}, SURFACE_TRANSFORM_SCOPE_DEFAULT, { headerRows: surfaceHeaderRows(manager.getActiveView()?.data) }, options.transformOptions || {})
    };
    const linked = Shared.workspaceToolbar.submitLinkedTransform('surface', hot, manager, transformSpec, transformRequest);
    if(linked) return linked;
    const result = manager.applyTransform(transformSpec, transformRequest);
    if(!result?.ok){
      const message = result?.error || 'Transformation failed.';
      if(typeof global.alert === 'function'){
        global.alert(`Unable to transform data: ${message}`);
      }
      debugLog('Debug: surface transform failed', {
        message,
        transform: transformSpec?.type || null
      });
      return false;
    }
    activateSurfaceDataToolbar('transform-applied');
    debugLog('Debug: surface transform created view', {
      title: result?.view?.title || null,
      summary: result?.result?.summary || null
    });
    return true;
  }

  function promptSurfaceCustomExpression(){
    const toolbarApi = Shared.workspaceToolbar || null;
    const expression = String(toolbarApi?.getCustomTransformExpression?.('surface') || '').trim();
    if(expression){
      return expression;
    }
    toolbarApi?.openCustomTransformEditor?.('surface');
    if(typeof global.alert === 'function'){
      global.alert('Enter a custom transformation formula using x, then click "Apply custom".');
    }
    return null;
  }

  function applySurfaceTransformPipelineToNewView(transformSpecs, options = {}){
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(!hot){
      return false;
    }
    const manager = ensureSurfaceDataViewsForHot(hot, {
      wrapper: getSurfaceNodeById('surfaceHotWrapper'),
      container: hot.__surfaceHostContainer || getSurfaceNodeById('surfaceHot')
    });
    if(!manager || typeof manager.applyPipeline !== 'function'){
      console.warn('surface data transform pipeline skipped: Shared.dataViews unavailable');
      return false;
    }
    const specs = Array.isArray(transformSpecs) ? transformSpecs.filter(Boolean) : [];
    if(!specs.length){
      return false;
    }
    syncSurfaceActiveDataViewFromHot(hot, 'transform-before');
    const transformRequest = {
      title: options.title,
      reason: options.reason || 'toolbar-transform-pipeline',
      transformOptions: Object.assign({}, SURFACE_TRANSFORM_SCOPE_DEFAULT, { headerRows: surfaceHeaderRows(manager.getActiveView()?.data) }, options.transformOptions || {})
    };
    const linked = Shared.workspaceToolbar.submitLinkedTransform('surface', hot, manager, specs, transformRequest);
    if(linked) return linked;
    const result = manager.applyPipeline(specs, transformRequest);
    if(!result?.ok){
      const message = result?.error || 'Transformation failed.';
      if(typeof global.alert === 'function'){
        global.alert(`Unable to transform data: ${message}`);
      }
      debugLog('Debug: surface transform pipeline failed', {
        message,
        stepCount: specs.length
      });
      return false;
    }
    activateSurfaceDataToolbar('transform-pipeline-applied');
    debugLog('Debug: surface transform pipeline created view', {
      title: result?.view?.title || null,
      stepCount: Array.isArray(result?.result?.steps) ? result.result.steps.length : specs.length
    });
    return true;
  }

  function applySurfaceSelectedTransforms(){
    const toolbarApi = Shared.workspaceToolbar || null;
    const selected = toolbarApi?.getSelectedTransforms?.('surface') || [];
    if(!Array.isArray(selected) || !selected.length){
      return false;
    }
    const resolved = [];
    for(let i = 0; i < selected.length; i += 1){
      const optionKey = selected[i];
      if(optionKey === 'custom'){
        const customExpression = promptSurfaceCustomExpression();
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
      ? applySurfaceTransformToNewView(resolved[0].spec, {
        title: resolved[0].title,
        reason: 'toolbar-transform-multi-single'
      })
      : applySurfaceTransformPipelineToNewView(
        resolved.map(item => item.spec),
        { reason: 'toolbar-transform-multi' }
      );
    return Shared.workspaceToolbar.finishTransformSelection('surface', ok);
  }

  function bindSurfaceDataToolbar(){
    if(surfaceDataToolbarBound || !global.document){
      return;
    }
    global.document.addEventListener('click', event => {
      const button = Shared.workspaceToolbar.getTransformActionButton(event, 'surface');
      if(!button){
        return;
      }
      const transformSection = button.closest?.('.workspace-toolbar__section[data-transform-section="1"]');
      if(button.id === 'surfaceTransformApplySelected'){
        applySurfaceSelectedTransforms();
        return;
      }
      if(button.id === 'surfaceTransformCustomApply'){
        const customExpression = promptSurfaceCustomExpression();
        if(!customExpression){
          return;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption('custom', customExpression);
        if(!customTransform){
          return;
        }
        if(transformSection?.dataset?.transformMultiMode === '1'){
          const selected = Shared.workspaceToolbar?.getSelectedTransforms?.('surface') || [];
          if(Array.isArray(selected) && selected.includes('custom')){
            applySurfaceSelectedTransforms();
          }else{
            applySurfaceTransformToNewView(customTransform.spec, { title: customTransform.title });
          }
          return;
        }
        applySurfaceTransformToNewView(customTransform.spec, { title: customTransform.title });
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
        const customExpression = promptSurfaceCustomExpression();
        if(!customExpression){
          return;
        }
        const customTransform = Shared.workspaceToolbar.resolveTransformOption(optionKey, customExpression);
        if(customTransform){
          applySurfaceTransformToNewView(customTransform.spec, { title: customTransform.title });
        }
        return;
      }
      const resolved = Shared.workspaceToolbar.resolveTransformOption(optionKey);
      if(resolved){
        applySurfaceTransformToNewView(resolved.spec, { title: resolved.title });
      }
    }, true);
    const wrapper = getSurfaceNodeById('surfaceHotWrapper');
    if(wrapper && !wrapper.__surfaceDataToolbarFocusBound){
      wrapper.addEventListener('mousedown', () => {
        activateSurfaceDataToolbar('table-mousedown');
      }, true);
      wrapper.__surfaceDataToolbarFocusBound = true;
    }
    surfaceDataToolbarBound = true;
  }

  function registerSurfaceGridControlTarget(target, options){
    if(!target || !gridControls || typeof gridControls.registerGraphElement !== 'function'){
      return;
    }
    const opts = options && typeof options === 'object' ? options : {};
    const fallbackThickness = Number.isFinite(Number(opts.fallbackThickness)) ? Number(opts.fallbackThickness) : getAxisStrokeWidthBase();
    const owner = getSurfaceCallbackOwner({ target, reason: 'surface-grid-control-register' });
    const runOwnerChange = (reason, callback, renderImpact = 'paint') => runSurfaceOwnedCallback(owner, resolvedOwner => {
      const result = callback(resolvedOwner);
      captureSurfaceSessionStateFromActive(resolvedOwner.session || getSurfaceProjectionSession({ reason: 'surface-projection-mutation' }), { reason });
      scheduleSurfaceDrawForSession(resolvedOwner.session || getActiveSurfaceSessionForState(), { renderImpact, reason });
      return result;
    }, { reason });
    gridControls.registerGraphElement(target, {
      scopeId: 'surface',
      getVisible: () => !!state.settings.showGrid,
      onVisibleChange: value => {
        runOwnerChange('surface-grid-visible-control', () => {
          state.settings.showGrid = !!value;
          if(state.controls.showGrid){
            state.controls.showGrid.checked = !!value;
          }
        }, 'paint');
      },
      getStyle: () => getGridStyle(fallbackThickness),
      onStyleChange: style => {
        runOwnerChange('surface-grid-style-control', () => {
          setGridStyle(style, fallbackThickness);
        }, 'paint');
      },
      defaults: createDefaultGridStyle(fallbackThickness)
    });
  }

  function attachListener(node, type, handler, options){
    if(!node || typeof node.addEventListener !== 'function'){ return; }
    node.addEventListener(type, handler, options);
    try{ state._listeners.push({ node, type, handler, options }); }catch(e){ /* ignore */ }
  }

  const bindSurfaceControlHandler = Shared.componentLifecycle.createOwnerControlBinder({
    componentKey: 'surface',
    resolveOwner: (event, meta) => getSurfaceCallbackOwner({
      event,
      target: meta?.target,
      reason: meta?.reason
    }),
    isOwnerActive: isSurfaceCallbackOwnerActive,
    onUnbind: record => {
      if(Array.isArray(state._listeners)){
        state._listeners = state._listeners.filter(item => !(item && item.node === record.node && item.type === record.eventName && item.handler === record.handler));
      }
    },
    onBind: record => {
      if(Array.isArray(state._listeners)){
        state._listeners.push({ node: record.node, type: record.eventName, handler: record.handler, options: record.options });
      }
    }
  });
  const surfaceOverlayController = Shared.loadingOverlay?.createPendingController?.({
    component: 'surface',
    message: 'Rendering surface plot...',
    isHeavy: Shared.loadingOverlay?.createTableHeavyPredicate?.({
      getHot: () => state.hot,
      startRow: 1,
      startCol: 1,
      rowThreshold: 500,
      cellThreshold: 5000
    }),
    getTabId: () => getSurfaceProjectionTabId() || null,
    getHost: () => (
      state.svgBox
      || state.layout?.elements?.svgBox
      || querySurfaceRoot('#surfaceGraphPanel .svgbox')
      || getSurfaceNodeById('surfaceGraphPanel')
    )
  });

  function markSurfaceOverlayPending(reason, options = {}){
    const session = resolveSurfaceOverlaySession(options);
    surfaceOverlayController?.markPending({ reason, tabId: session?.tabId || options?.tabId || null });
    debugLog('Debug: surface overlay pending flagged', { reason: reason || 'data-change' });
  }

  function queueSurfaceOverlay(reason, options = {}){
    return surfaceOverlayController?.queue(reason, options) || false;
  }

  function resolveSurfaceOverlay(reason, options = {}){
    const opts = options && typeof options === 'object' ? options : {};
    const session = resolveSurfaceOverlaySession(opts);
    if(opts.allowInactive === true || !session || isSurfaceSessionActive(session)){
      surfaceOverlayController?.resolve({
        reason: typeof reason === 'object' ? (reason.reason || reason.source) : reason,
        status: typeof reason === 'object' ? reason.status : undefined,
        error: typeof reason === 'object' ? reason.error : undefined,
        tabId: session?.tabId || opts.tabId || (typeof reason === 'object' ? reason.tabId : null) || null
      });
    }
  }

  function forceSurfaceOverlay(reason, options = {}){
    return surfaceOverlayController?.force(reason, options) || false;
  }
  let surfaceAutoDrawManager = null;
  let surfaceNoticeBoundWidth = null;
  const syncSurfaceAutoDrawNoticeWidth = (reason) => {
    const svgBox = state.svgBox || state.layout?.elements?.svgBox || querySurfaceRoot('#surfaceGraphPanel .svgbox');
    const renderRow = state.renderRow || getSurfaceNodeById('surfaceRenderRow');
    if(!svgBox || !renderRow){
      return;
    }
    const rect = svgBox.getBoundingClientRect?.();
    const width = Math.round(rect?.width || svgBox.clientWidth || svgBox.offsetWidth || 0);
    if(!width){
      return;
    }
    const widthPx = `${width}px`;
    if(renderRow.style.maxWidth !== widthPx){
      renderRow.style.maxWidth = widthPx;
      renderRow.style.width = '100%';
    }
    if(state.autoDrawNotice && state.autoDrawNotice.style.maxWidth !== widthPx){
      state.autoDrawNotice.style.maxWidth = widthPx;
    }
    if(surfaceNoticeBoundWidth !== width){
      surfaceNoticeBoundWidth = width;
      debugLog('Debug: surface auto draw notice width synced', { width, reason: reason || null });
    }
  };
  const scheduleSurfaceNoticeWidth = (() => {
    let lastReason = 'frame';
    const debounced = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(surface, 'surface', () => syncSurfaceAutoDrawNoticeWidth(lastReason), { reason: 'surface-notice-width' })
      : null;
    return reason => {
      lastReason = reason || 'frame';
      if(debounced){
        debounced({ tabId: getSurfaceProjectionTabId() || null, reason: 'surface-notice-width' });
        return;
      }
      syncSurfaceAutoDrawNoticeWidth(lastReason);
    };
  })();
  let scheduleDrawSurfaceRaw = () => {};
  const surfaceUndoManager = Shared.undoManager || null;
  function recordSurfaceChange(label, previous, next, apply){
    if(!surfaceUndoManager || typeof surfaceUndoManager.recordStateChange !== 'function'){
      return;
    }
    if(typeof apply !== 'function'){
      return;
    }
    const recorder = Shared.styleUndo?.recordStateChange || (opts => surfaceUndoManager.recordStateChange(opts));
    recorder({
      manager: surfaceUndoManager,
      label,
      scope: 'surfaceGraphPanel',
      from: previous,
      to: next,
      apply(value){
        apply(value);
        return true;
      }
    });
  }

  const makeEditableHelper = (node, onChange, options) => {
    const fn = Shared.makeEditable || global.makeEditable;
    if(typeof fn === 'function'){
      return fn(node, onChange, options);
    }
    console.warn('surface component makeEditable fallback missing');
    return undefined;
  };

  const markFontEditable = (node, role, key) => {
    if(!node){ return; }
    const payload = { role: role || null, key: key || role || null, text: node?.textContent || null };
    if(fontControls && typeof fontControls.markText === 'function'){
      fontControls.markText(node, { scopeId: 'surface', role, key });
    }
    if(node.dataset){
      node.dataset.fontEditable = '1';
      node.dataset.fontScope = 'surface';
      if(role){ node.dataset.fontRole = role; }
      if(key || role){ node.dataset.fontKey = key || role; }
    }
    debugLog('Debug: surface markFontEditable', payload);
  };

  function markSurface3dAxisTickLabel(node, axisKey){
    if(!node){ return; }
    const role = axisKey === 'z' ? 'zTick' : (axisKey === 'y' ? 'yTick' : 'xTick');
    markFontEditable(node, role, role);
  }

  function isSurfaceAxisLabelOwnerCurrent(ownerSession, node){
    const session = ensureSurfaceSessionOwnershipShape(ownerSession);
    if(!session){
      return false;
    }
    const svg = node?.ownerSVGElement || node?.closest?.('svg') || session.refs?.svg || null;
    if(typeof plot3d.isRotationOwnerActive === 'function'){
      return plot3d.isRotationOwnerActive(session, 'surface', svg);
    }
    return isSurfaceSessionActive(session);
  }

  function resolveSurfaceAxisColumnForSession(ownerSession, axisKey, hot){
    const columnCount = typeof hot?.countCols === 'function' ? hot.countCols() : DEFAULT_COLS;
    const maxColumn = Math.max(0, columnCount - 1);
    const fallback = axisKey === 'z' ? 2 : (axisKey === 'y' ? 1 : 0);
    const raw = Number(ownerSession?.state?.axisMap?.[axisKey]);
    const resolved = Number.isFinite(raw) ? raw : fallback;
    return Math.min(Math.max(0, resolved), maxColumn);
  }

  function bindSurface3dAxisLabelEditor(node, axisKey, ownerSession){
    if(!node){ return; }
    const session = ensureSurfaceSessionOwnershipShape(ownerSession);
    const role = axisKey ? axisKey + 'Title' : 'axisTitle';
    markFontEditable(node, role, role);
    if(String(node.dataset?.titleBlockText || node.textContent || '').includes('\n')){
      Shared.fontControls?.setTitleText?.(node, node.dataset?.titleBlockText || node.textContent || '');
    }
    if(!session || !axisKey){ return; }
    const fallbackLabel = () => {
      const hot = session.managers?.hot;
      const col = resolveSurfaceAxisColumnForSession(session, axisKey, hot);
      return surfaceHeaderLabel(hot?.getData?.(), col) || DEFAULT_AXIS_LABELS[axisKey];
    };
    const getOverride = () => session.state?.labels?.axisOverrides?.[axisKey] ?? null;
    const getLabel = () => getOverride() || fallbackLabel();
    const normalizeOverride = value => {
      const text = String(value ?? '').replace(/\r\n?/g, '\n');
      return !text.trim() || text === fallbackLabel() ? null : text;
    };
    const applyOverride = value => {
      const current = getSurfaceSession(session.tabId, { reason: 'surface-axis-label-history' }, { create: false, fallbackActive: false });
      if(current !== session || !isSurfaceSessionActive(session)) return false;
      const axisOverrides = { ...session.state.labels.axisOverrides };
      if(value == null) delete axisOverrides[axisKey]; else axisOverrides[axisKey] = value;
      patchSurfaceVisualState(session, {
        labels: { ...session.state.labels, [axisKey]: value || fallbackLabel(), axisOverrides }
      }, { reason: 'surface-axis-label' });
      return true;
    };
    const applyHistory = value => {
      if(!applyOverride(value)) return surfaceUndoManager.BLOCKED;
      scheduleSurfaceDrawForSession(session, {
        tabId: session.tabId, renderImpact: 'layout', reason: 'surface-axis-label-history'
      });
      return true;
    };
    const record = (from, to) => {
      if(from === to) return false;
      return surfaceUndoManager?.recordStateChange?.({
        tabId: session.tabId, label: 'surface:' + axisKey + '-label',
        scope: 'surfaceGraphPanel', from, to, apply: applyHistory
      }) === true;
    };
    let initialOverride;
    const writeDraft = value => {
      if(isSurfaceAxisLabelOwnerCurrent(session, node)) applyOverride(normalizeOverride(value));
      return getLabel();
    };
    makeEditableHelper(node, text => {
      if(!isSurfaceAxisLabelOwnerCurrent(session, node)) return;
      const previous = initialOverride === undefined ? getOverride() : initialOverride;
      const next = normalizeOverride(text);
      if(applyHistory(next) !== true) return;
      record(previous, next);
      const resolved = getLabel();
      if(!Shared.fontControls?.setTitleText?.(node, resolved) && node.textContent !== resolved){
        node.textContent = resolved;
      }
    }, {
      getInitialValue: getLabel,
      scopeId: 'surface', key: role,
      onEditCheckpoint: (value, _target, reason) => {
        if(!isSurfaceAxisLabelOwnerCurrent(session, node)) return false;
        const next = normalizeOverride(value);
        if(reason === 'history-restore'){
          initialOverride = next;
          return true;
        }
        const previous = initialOverride === undefined ? getOverride() : initialOverride;
        const changed = record(previous, next);
        initialOverride = next;
        return changed;
      },
      onEditStart: () => { initialOverride = getOverride(); },
      onInput: value => {
        const normalized = writeDraft(value);
        Shared.textBlock?.markDraftModified?.(node, session, 'surface', 'surface-axis-label-draft');
        return normalized;
      },
      onEditEnd: (_target, finalValue) => {
        if(isSurfaceAxisLabelOwnerCurrent(session, node) && normalizeOverride(finalValue) !== getOverride()){
          writeDraft(finalValue);
          Shared.textBlock?.markDraftModified?.(node, session, 'surface', 'surface-axis-label-cancel');
        }
        initialOverride = undefined;
      }
    });
  }

  function bindSurfaceTitleInlineInteraction(node, ownerSession = null){
    const owner = ensureSurfaceSessionOwnershipShape(ownerSession || getActiveSurfaceSessionForState());
    if(!node || !owner || typeof makeEditableHelper !== 'function'){ return false; }
    let editInitialValue = null;
    const normalizeTitle = value => {
      const rawValue = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
      return rawValue.trim() ? rawValue : 'Surface Plot';
    };
    makeEditableHelper(node, text => {
      const previous = editInitialValue != null ? editInitialValue : (owner.state?.labels?.title || 'Surface Plot');
      const normalized = normalizeTitle(text);
      if(previous === normalized){ return; }
      const apply = value => {
        const rawValue = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
        const nextValue = rawValue.trim() ? rawValue : 'Surface Plot';
        patchSurfaceVisualState(owner, {
          labels: { ...(owner.state?.labels || {}), title: nextValue }
        }, { reason: 'surface-title-edit' });
        if(!Shared.fontControls?.setTitleText?.(node, nextValue) && node.textContent !== nextValue){ node.textContent = nextValue; }
        scheduleSurfaceDrawForSession(owner, {
          tabId: owner.tabId,
          renderImpact: 'layout',
          reason: 'surface-title-edit'
        });
        return nextValue;
      };
      apply(normalized);
      recordSurfaceChange('surface:title', previous, normalized, value => { apply(value); return true; });
    }, {
      getInitialValue: () => String(owner.state?.labels?.title || 'Surface Plot'),
      scopeId: 'surface', key: 'graphTitle',
      onEditCheckpoint: (currentValue, _target, reason) => {
        const nextValue = normalizeTitle(currentValue);
        if(reason === 'history-restore'){
          editInitialValue = nextValue;
          return true;
        }
        const previous = editInitialValue != null ? editInitialValue : (owner.state?.labels?.title || 'Surface Plot');
        if(previous === nextValue) return false;
        const applyCheckpoint = value => {
          const next = normalizeTitle(value);
          patchSurfaceVisualState(owner, {
            labels: { ...(owner.state?.labels || {}), title: next }
          }, { reason: 'surface-title-edit' });
          if(!Shared.fontControls?.setTitleText?.(node, next) && node.textContent !== next){ node.textContent = next; }
          scheduleSurfaceDrawForSession(owner, { tabId: owner.tabId, renderImpact: 'layout', reason: 'surface-title-edit' });
          return true;
        };
        recordSurfaceChange('surface:title', previous, nextValue, applyCheckpoint);
        editInitialValue = nextValue;
        return true;
      },
      onEditStart: () => { editInitialValue = owner.state?.labels?.title || 'Surface Plot'; },
      onInput: value => {
        const normalized = normalizeTitle(value);
        patchSurfaceVisualState(owner, { labels: { ...(owner.state?.labels || {}), title: normalized } }, { reason: 'surface-title-draft' });
        Shared.textBlock?.markDraftModified?.(node, owner, 'surface', 'surface-title-draft');
      },
      onEditEnd: (_target, finalValue) => {
        const normalized = normalizeTitle(finalValue);
        if((owner.state?.labels?.title || 'Surface Plot') !== normalized){
          patchSurfaceVisualState(owner, { labels: { ...(owner.state?.labels || {}), title: normalized } }, { reason: 'surface-title-cancel' });
          Shared.textBlock?.markDraftModified?.(node, owner, 'surface', 'surface-title-cancel');
        }
        editInitialValue = null;
      }
    });
    return true;
  }

  function rehydrateSurfaceInlineTextInteractions(svg, ownerSession = null){
    const title = svg?.querySelector?.('[data-font-role="graphTitle"]') || null;
    const titleReady = title ? bindSurfaceTitleInlineInteraction(title, ownerSession) : true;
    const axisReady = ['x', 'y', 'z'].every(axis => {
      const node = svg?.querySelector?.(`[data-font-role="${axis}Title"]`) || null;
      if(!node){ return true; }
      bindSurface3dAxisLabelEditor(node, axis, ownerSession);
      return !!node.__graphitixInlineEditBinding;
    });
    return titleReady && axisReady;
  }

  const applySavedFontStyle = node => {
    if(!node || !fontControls || typeof fontControls.applySavedStyle !== 'function'){
      return false;
    }
    return fontControls.applySavedStyle(node);
  };

  function markSurfaceLegendTextLabel(node, index){
    if(!node){ return; }
    const key = index === 0
      ? 'surfaceLegendScaleMin'
      : (index === SURFACE_LEGEND_TICK_COUNT - 1 ? 'surfaceLegendScaleMax' : `surfaceLegendScaleTick${index}`);
    markFontEditable(node, SURFACE_LEGEND_TEXT_ROLE, key);
    if(node.dataset){
      node.dataset.surfaceLegendLabel = String(index);
    }
    applySavedFontStyle(node);
  }

  function debugLog(message, payload){
    if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
      return;
    }
    if(typeof console !== 'undefined' && typeof console.debug === 'function'){
      console.debug(message, payload || {});
    }
  }

  surface.getQuantitativeStyle = function getQuantitativeStyle(tabId){
    const owner = surfaceSessionsByTabId.get(tabId);
    if(!owner) return null;
    const ramp = owner.state.settings.colorRamp;
    const stats = owner.results?.lastStats;
    return {
      palette: ramp?.palette ?? ramp,
      scale: ramp?.scale ?? Shared.quantitativeRamp.normalizeScale(),
      stats: { min: stats?.zMin, max: stats?.zMax }
    };
  };

  surface.changeQuantitativeStyle = function changeQuantitativeStyle(tabId, patch){
    const owner = surfaceSessionsByTabId.get(tabId);
    if(!isSurfaceSessionActive(owner)) return false;
    const current = surface.getQuantitativeStyle(tabId);
    const after = Shared.quantitativeRamp.editStyle(current, patch);
    return commitSurfaceControlSetting(owner, 'colorRamp', after, {
      reason: 'surface-palette-change', renderImpact: 'layout'
    });
  };

  function resolveSurfaceRamp(rampKey){
    return Shared.quantitativeRamp.getPresetRamp(rampKey)
      || Shared.quantitativeRamp.getPresetRamp('viridis');
  }

  function colorScaleFactory(min, max, rampKey){
    if(rampKey?.version === 1){
      return Shared.quantitativeRamp.compileStyle({ min, max }, rampKey).colorForValue;
    }
    const ramp = resolveSurfaceRamp(rampKey);
    const span = max - min;
    return value => {
      if(!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || span === 0){
        return ramp.middleColor;
      }
      return ramp.colorAtRatio((value - min) / span);
    };
  }

  function niceNum(range, round){
    if(range === 0){ return 0; }
    const exponent = Math.floor(Math.log10(Math.abs(range)));
    const fraction = range / Math.pow(10, exponent);
    let niceFraction;
    if(round){
      if(fraction < 1.5){ niceFraction = 1; }
      else if(fraction < 3){ niceFraction = 2; }
      else if(fraction < 7){ niceFraction = 5; }
      else { niceFraction = 10; }
    } else {
      if(fraction <= 1){ niceFraction = 1; }
      else if(fraction <= 2){ niceFraction = 2; }
      else if(fraction <= 5){ niceFraction = 5; }
      else { niceFraction = 10; }
    }
    return niceFraction * Math.pow(10, exponent);
  }

  function niceScale(min, max, maxTicks){
    if(!Number.isFinite(min) || !Number.isFinite(max) || min === max){
      const base = Number.isFinite(min) ? Math.abs(min) : 1;
      const pad = Math.max(base * 0.5, 1);
      return {
        min: min - pad,
        max: max + pad,
        step: pad,
        ticks: [min - pad, min, max + pad]
      };
    }
    const range = niceNum(max - min, false);
    const step = niceNum(range / Math.max(maxTicks - 1, 1), true);
    const graphMin = Math.floor(min / step) * step;
    const graphMax = Math.ceil(max / step) * step;
    const ticks = [];
    for(let tick = graphMin; tick <= graphMax + step * 0.5; tick += step){
      ticks.push(Number(tick.toFixed(6)));
    }
    return { min: graphMin, max: graphMax, step, ticks };
  }

  function formatNumber(value){
    if(!Number.isFinite(value)){
      return 'n/a';
    }
    return chartStyle.formatScientific(value, { maxDecimals: 2 });
  }

  function cacheDom(session = null){
    const owner = ensureSurfaceSessionOwnershipShape(session || projectedSurfaceSession || getActiveSurfaceSessionForState());
    const tabId = owner?.tabId || getSurfaceProjectionTabId() || null;
    state.svg = getSurfaceNodeById('surfaceSvg', tabId) || owner?.refs?.svg || state.svg;
    state.svgBox = querySurfaceRoot('#surfaceGraphPanel .svgbox', tabId) || owner?.refs?.svgBox || state.layout?.elements?.svgBox || state.svgBox;
    state.statsEl = getSurfaceNodeById('surfaceStatsSummary', tabId) || owner?.refs?.statsEl || state.statsEl;
    state.messageEl = getSurfaceNodeById('surfaceMessage', tabId) || owner?.refs?.messageEl || state.messageEl;
    state.exportContainer = getSurfaceNodeById('surfaceExportControls', tabId) || owner?.refs?.exportContainer || state.exportContainer;
    state.renderRow = getSurfaceNodeById('surfaceRenderRow', tabId) || owner?.refs?.renderRow || state.renderRow;
    state.renderButton = getSurfaceNodeById('surfaceRenderButton', tabId) || owner?.refs?.renderButton || state.renderButton;
    state.autoDrawNotice = getSurfaceNodeById('surfaceAutoDrawNotice', tabId) || owner?.refs?.autoDrawNotice || state.autoDrawNotice;
    state.axisSelects.x = getSurfaceNodeById('surfaceXAxis', tabId) || owner?.refs?.xAxis || state.axisSelects.x;
    state.axisSelects.y = getSurfaceNodeById('surfaceYAxis', tabId) || owner?.refs?.yAxis || state.axisSelects.y;
    state.axisSelects.z = getSurfaceNodeById('surfaceZAxis', tabId) || owner?.refs?.zAxis || state.axisSelects.z;
    state.controls.interpolation = getSurfaceNodeById('surfaceInterpolation', tabId) || owner?.refs?.interpolation || state.controls.interpolation;
    state.controls.fontSize = getSurfaceNodeById('surfaceFontSize', tabId) || owner?.refs?.fontSize || state.controls.fontSize;
    state.controls.fontSizeVal = getSurfaceNodeById('surfaceFontSizeVal', tabId) || owner?.refs?.fontSizeVal || state.controls.fontSizeVal;
    state.controls.axisStroke = getSurfaceNodeById('surfaceAxisStroke', tabId) || owner?.refs?.axisStroke || state.controls.axisStroke;
    state.controls.axisStrokeVal = getSurfaceNodeById('surfaceAxisStrokeVal', tabId) || owner?.refs?.axisStrokeVal || state.controls.axisStrokeVal;
    state.controls.axisColor = getSurfaceNodeById('surfaceAxisColor', tabId) || owner?.refs?.axisColor || state.controls.axisColor;
    state.controls.showGrid = getSurfaceNodeById('surfaceShowGrid', tabId) || owner?.refs?.showGrid || state.controls.showGrid;
    state.controls.showFrame = getSurfaceNodeById('surfaceShowFrame', tabId) || owner?.refs?.showFrame || state.controls.showFrame;
    state.controls.showPoints = getSurfaceNodeById('surfaceShowPoints', tabId) || owner?.refs?.showPoints || state.controls.showPoints;
    state.controls.showLegend = getSurfaceNodeById('surfaceShowLegend', tabId) || owner?.refs?.showLegend || state.controls.showLegend;
    state.controls.loadExample = getSurfaceNodeById('surfaceLoadExample', tabId) || owner?.refs?.loadExample || state.controls.loadExample;
    state.controls.importBtn = getSurfaceNodeById('surfaceImport', tabId) || owner?.refs?.importButton || state.controls.importBtn;
    state.controls.importFile = getSurfaceNodeById('surfaceFile', tabId) || owner?.refs?.fileInput || state.controls.importFile;
    syncSurfaceAspectControls('cache-dom');
    if(owner){
      syncSurfaceSessionRefsFromActive(owner);
    }
  }

  function updateAxisOptions(){
    const hot = state.hot;
    if(!hot){ return; }
    const columns = typeof hot.countCols === 'function' ? hot.countCols() : (hot.getData?.()[0]?.length || DEFAULT_COLS);
    const headers = [];
    const data = typeof hot.getData === 'function' ? hot.getData() : [];
    for(let col = 0; col < columns; col += 1){
      const normalized = surfaceHeaderLabel(data, col);
      headers.push(normalized || `Column ${col + 1}`);
    }
    ['x', 'y', 'z'].forEach((axis, idx) => {
      const select = state.axisSelects[axis];
      if(!select){ return; }
      const previous = state.axisMap[axis];
      while(select.firstChild){ select.removeChild(select.firstChild); }
      headers.forEach((label, colIndex) => {
        const option = global.document.createElement('option');
        option.value = String(colIndex);
        option.textContent = label;
        if(previous === colIndex || (previous === undefined && colIndex === idx)){
          option.selected = true;
          state.axisMap[axis] = colIndex;
        }
        select.appendChild(option);
      });
      if(headers.length === 0){
        state.axisMap[axis] = 0;
      } else if(state.axisMap[axis] >= headers.length){
        state.axisMap[axis] = headers.length - 1;
        select.value = String(state.axisMap[axis]);
      }
    });
    updateAxisLabelsFromHeaders();
    debugLog('Debug: surface axis options refreshed', {
      columns,
      axisMap: Object.assign({}, state.axisMap)
    });
  }

  // The reader and transformation adapter share the same interpretation of
  // imported headerless matrices. Hydration must never rewrite their cells.
  function surfaceHeaderRows(data){
    const row = Array.isArray(data?.[0]) ? data[0] : [];
    return row.some(cell => {
      const value = cell == null ? '' : String(cell).trim();
      return value !== '' && Number.isNaN(Number(value));
    }) ? 1 : 0;
  }

  function surfaceHeaderLabel(data, column){
    if(surfaceHeaderRows(data) !== 1) return '';
    const value = data[0][column];
    return value == null ? '' : String(value).trim();
  }

  function updateAxisLabelsFromHeaders(){
    const data = state.hot?.getData?.();
    const selected = getSelectedColumns();
    for(const axis of ['x', 'y', 'z']){
      state.labels[axis] = state.labels.axisOverrides?.[axis]
        || surfaceHeaderLabel(data, selected[axis]) || DEFAULT_AXIS_LABELS[axis];
    }
  }

  function getSelectedColumns(){
    const maxCol = state.hot && typeof state.hot.countCols === 'function' ? state.hot.countCols() - 1 : DEFAULT_COLS - 1;
    const resolveIndex = (value, fallback) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    return {
      x: Math.min(Math.max(0, resolveIndex(state.axisMap.x, 0)), maxCol),
      y: Math.min(Math.max(0, resolveIndex(state.axisMap.y, 1)), maxCol),
      z: Math.min(Math.max(0, resolveIndex(state.axisMap.z, 2)), maxCol)
    };
  }

  function initHot(){
    if(typeof state.ensureHotForActiveTab === 'function'){
      return state.ensureHotForActiveTab();
    }
    const baseData = typeof Shared.createEmptyData === 'function'
      ? Shared.createEmptyData(DEFAULT_ROWS, DEFAULT_COLS)
      : null;
    if(baseData && baseData[0]){
      baseData[0][0] = DEFAULT_AXIS_LABELS.x;
      baseData[0][1] = DEFAULT_AXIS_LABELS.y;
      baseData[0][2] = DEFAULT_AXIS_LABELS.z;
    }
    const overrides = {
      ariaLabel: 'Surface input data table',
      data: baseData,
      pinFirstRow: true,
      columns: [
        { type: 'numeric', numericFormat: { pattern: '0[.]0000' } },
        { type: 'numeric', numericFormat: { pattern: '0[.]0000' } },
        { type: 'numeric', numericFormat: { pattern: '0[.]0000' } }
      ],
      minRows: DEFAULT_ROWS,
      minCols: DEFAULT_COLS,
      maxCols: 6,
      afterChange: (changes, source) => {
        if(source === 'loadData'){ return; }
        const ownerSession = getSurfaceSessionForHot(state.hot, { reason: 'surface-table-change' }, { create: false });
        if(ownerSession && !isSurfaceSessionActive(ownerSession)){
          ownerSession.state.drawPending = true;
          ownerSession.updatedAt = Date.now();
          return;
        }
        updateAxisOptions();
        if(Array.isArray(changes) && changes.length){
          syncSurfaceActiveDataViewFromHot(state.hot, 'afterChange');
        }
        scheduleSurfaceDrawForHot(state.hot, { renderImpact: 'analysis', reason: 'surface-table-change' });
      },
      afterLoadData: () => {
        const ownerSession = getSurfaceSessionForHot(state.hot, { reason: 'surface-table-load' }, { create: false });
        if(ownerSession && !isSurfaceSessionActive(ownerSession)){
          ownerSession.state.drawPending = true;
          ownerSession.updatedAt = Date.now();
          return;
        }
        updateAxisOptions();
        syncSurfaceActiveDataViewFromHot(state.hot, 'afterLoadData');
        scheduleSurfaceDrawForHot(state.hot, { renderImpact: 'analysis', reason: 'surface-table-load' });
      },
      afterSelectionEnd: () => {
        activateSurfaceDataToolbar('table-selection');
      }
    };
    const createSurfaceTable = (container) => {
      if(typeof hotNS.createStandardTable !== 'function'){
        return null;
      }
      let instance = null;
      instance = hotNS.createStandardTable(container, { rows: DEFAULT_ROWS, cols: DEFAULT_COLS }, meta => {
        scheduleSurfaceDrawForHot(instance, {
          ...(meta && typeof meta === 'object' ? meta : {}),
          renderImpact: meta?.renderImpact || 'analysis',
          reason: meta?.reason || meta?.source || 'surface-table-schedule'
        });
      }, overrides);
      if(instance){
        instance.__surfaceHostContainer = container || null;
      }
      return instance;
    };
    const ensureSurfaceHotForActiveTab = () => {
      const wrapper = getSurfaceNodeById('surfaceHotWrapper');
      const baseContainer = getSurfaceNodeById('surfaceHot');
      const activeTabId = Shared.hot?.resolveTableTabId?.({
        type: 'surface',
        component: surface,
        wrapper,
        container: baseContainer,
        reason: 'surface-ensure-hot'
      }) || null;
      if(typeof Shared.hot?.ensureTableForTab !== 'function' || !wrapper || !baseContainer){
        if(!state.hot){
          state.hot = createSurfaceTable(baseContainer);
        }
        if(state.hot){
          state.hot.__surfaceHostContainer = baseContainer;
          state.hot.__surfaceTabId = activeTabId;
          ensureSurfaceDataViewsForHot(state.hot, {
            wrapper,
            container: baseContainer
          });
          syncSurfaceActiveDataViewFromHot(state.hot, 'ensure-active-tab');
        }
        return state.hot;
      }
      const entry = Shared.hot.ensureTableForTab({
        type: 'surface',
        tabId: activeTabId || null,
        wrapper,
        container: baseContainer,
        createInstance: createSurfaceTable
      });
      if(entry?.instance){
        state.hot = entry.instance;
      }
      if(state.hot){
        state.hot.__surfaceHostContainer = entry?.container || baseContainer;
        state.hot.__surfaceTabId = entry?.tabId || activeTabId;
        ensureSurfaceDataViewsForHot(state.hot, {
          wrapper,
          container: entry?.container || baseContainer
        });
        syncSurfaceActiveDataViewFromHot(state.hot, 'ensure-active-tab');
      }
      return state.hot;
    };
    state.hot = ensureSurfaceHotForActiveTab();
    state.ensureHotForActiveTab = ensureSurfaceHotForActiveTab;
    bindSurfaceDataToolbar();
    if(state.hot && typeof state.hot.addHook === 'function'){
      state.hot.addHook('afterCreateCol', updateAxisOptions);
      state._hotHooks.push({ name: 'afterCreateCol', fn: updateAxisOptions });
      state.hot.addHook('afterRemoveCol', updateAxisOptions);
      state._hotHooks.push({ name: 'afterRemoveCol', fn: updateAxisOptions });
      state.hot.addHook('afterColumnMove', updateAxisOptions);
      state._hotHooks.push({ name: 'afterColumnMove', fn: updateAxisOptions });
    }
    syncSurfaceSessionManagersFromActive();
    debugLog('Debug: surface grid initialized', { hasHot: !!state.hot });
    return state.hot;
  }

  // A 2D surface requires two independent spatial coordinates. Testing
  // column IDs alone misses perfectly collinear data in different columns.
  // Normalize to each axis range before the cross-product comparison so
  // legitimately small or large coordinate units do not affect the result.
  function hasIndependentSurfaceCoordinates(points, xArray, yArray){
    if(points.length < 3 || xArray.length < 2 || yArray.length < 2){
      return false;
    }
    const xRange = xArray[xArray.length - 1] - xArray[0];
    const yRange = yArray[yArray.length - 1] - yArray[0];
    if(!(xRange > 0) || !(yRange > 0)){
      return false;
    }
    const origin = points[0];
    let anchorX = 0;
    let anchorY = 0;
    let longest = 0;
    for(const point of points){
      const dx = (point.x - origin.x) / xRange;
      const dy = (point.y - origin.y) / yRange;
      const length = dx * dx + dy * dy;
      if(length > longest){
        longest = length;
        anchorX = dx;
        anchorY = dy;
      }
    }
    if(longest === 0){ return false; }
    const tolerance = 1e-10 * Math.sqrt(longest);
    return points.some(point => {
      const dx = (point.x - origin.x) / xRange;
      const dy = (point.y - origin.y) / yRange;
      return Math.abs(anchorX * dy - anchorY * dx) > tolerance;
    });
  }

  async function parseSurfaceTable(options = {}){
    const checkpoint = typeof options.checkpoint === 'function' ? options.checkpoint : null;
    const hot = state.hot;
    if(!hot){
      return { points: [], faces: [], ranges: null, stats: { skipped: 0 } };
    }
    const data = typeof hot.getIncludedDataMatrix === 'function'
      ? hot.getIncludedDataMatrix()
      : (Shared.hot?.getIncludedDataMatrix ? Shared.hot.getIncludedDataMatrix(hot) : []);
    if(!Array.isArray(data) || !data.length){
      return { points: [], faces: [], ranges: null, stats: { skipped: 0 } };
    }
    const cols = getSelectedColumns();
    if(cols.x === cols.y){
      const invalidReason = 'X and Y refer to the same data column. Select two independent coordinate columns.';
      return { points: [], faces: [], ranges: null, invalidReason,
        stats: { skipped: 0, invalidReason } };
    }
    // The included matrix already incorporates the active view, formulas and
    // exclusions. Only an exact match may reuse this owner's indexed mesh.
    const signature = Shared.hot.computeExactMatrixContentSignature(data);
    const meshKey = signature && [signature, cols.x, cols.y, cols.z].join(':');
    const cached = options.rotationModel;
    if(meshKey && cached?.meshKey === meshKey && cached.meshStats){
      return { meshKey, points: cached.points, faces: cached.faces, ranges: cached.ranges, stats: cached.meshStats };
    }
    const xValues = new Set();
    const yValues = new Set();
    const pointMap = new Map();
    const points = [];
    let skipped = 0;
    let zMin = Infinity;
    let zMax = -Infinity;
    const startRow = surfaceHeaderRows(data);
    const rawRowCount = Math.max(0, data.length - startRow);
    let scannedRows = 0;
    let pointLimitReached = false;
    for(let rowIndex = startRow; rowIndex < data.length; rowIndex += 1){
      scannedRows += 1;
      if(checkpoint && rowIndex > startRow && (rowIndex - startRow) % 1024 === 0 && !(await checkpoint('parse-rows'))){
        return { points: [], faces: [], ranges: null, stats: { skipped, cancelled: true }, cancelled: true };
      }
      const row = data[rowIndex];
      if(!row){ continue; }
      // Treat empty/whitespace cells as missing (skip) instead of coercing to 0
      const rawX = row[cols.x];
      const rawY = row[cols.y];
      const rawZ = row[cols.z];
      const sx = rawX == null ? '' : String(rawX).trim();
      const sy = rawY == null ? '' : String(rawY).trim();
      const sz = rawZ == null ? '' : String(rawZ).trim();
      // Blank coordinate rows are unused grid capacity, not failed measurements.
      if(sx === '' && sy === '' && sz === ''){ continue; }
      if(sx === '' || sy === '' || sz === ''){
        skipped += 1;
        continue;
      }
      const x = Number(sx);
      const y = Number(sy);
      const z = Number(sz);
      if(!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)){
        skipped += 1;
        continue;
      }
      const key = `${x}|${y}`;
      if(pointMap.has(key)){
        pointMap.get(key).z = z;
        continue;
      }
      if(points.length >= SURFACE_MAX_PARSE_POINTS){
        pointLimitReached = true;
        break;
      }
      const point = { x, y, z };
      pointMap.set(key, point);
      points.push(point);
      xValues.add(x);
      yValues.add(y);
    }
    const xArray = Array.from(xValues).sort((a, b) => a - b);
    const yArray = Array.from(yValues).sort((a, b) => a - b);
    const xIndex = new Map();
    const yIndex = new Map();
    xArray.forEach((value, idx) => xIndex.set(value, idx));
    yArray.forEach((value, idx) => yIndex.set(value, idx));
    const matrix = new Array(yArray.length);
    for(let yi = 0; yi < yArray.length; yi += 1){
      matrix[yi] = new Array(xArray.length).fill(null);
    }
    pointMap.forEach(point => {
      // A repeated coordinate replaces its preceding value. Extrema must be
      // derived from the same retained vertices that define the mesh.
      zMin = Math.min(zMin, point.z);
      zMax = Math.max(zMax, point.z);
      const xi = xIndex.get(point.x);
      const yi = yIndex.get(point.y);
      if(xi === undefined || yi === undefined){ return; }
      matrix[yi][xi] = point;
    });
    const faces = [];
    if(xArray.length >= 2 && yArray.length >= 2){
      for(let yi = 0; yi < yArray.length - 1; yi += 1){
        for(let xi = 0; xi < xArray.length - 1; xi += 1){
          const v00 = matrix[yi][xi];
          const v10 = matrix[yi][xi + 1];
          const v01 = matrix[yi + 1][xi];
          const v11 = matrix[yi + 1][xi + 1];
          if(!v00 || !v10 || !v01 || !v11){
            continue;
          }
          faces.push({ vertices: [v00, v10, v01], value: (v00.z + v10.z + v01.z) / 3 });
          faces.push({ vertices: [v11, v01, v10], value: (v11.z + v01.z + v10.z) / 3 });
        }
        if(checkpoint && yi > 0 && yi % 64 === 0 && !(await checkpoint('build-faces'))){
          return { points: [], faces: [], ranges: null, stats: { skipped, cancelled: true }, cancelled: true };
        }
      }
    }
    const ranges = {
      x: { min: xArray.length ? xArray[0] : 0, max: xArray.length ? xArray[xArray.length - 1] : 0 },
      y: { min: yArray.length ? yArray[0] : 0, max: yArray.length ? yArray[yArray.length - 1] : 0 },
      z: { min: points.length ? zMin : 0, max: points.length ? zMax : 0 }
    };
    const expectedCells = Math.max(0, (xArray.length - 1) * (yArray.length - 1));
    const actualCells = Math.max(0, Math.round(faces.length / 2));
    const stats = {
      vertexCount: points.length,
      faceCount: faces.length,
      gridColumns: xArray.length,
      gridRows: yArray.length,
      gridCells: actualCells,
      gridExpected: expectedCells,
      gridComplete: actualCells > 0 && actualCells === expectedCells,
      skipped,
      rawRowCount,
      scannedRows,
      unscannedRows: Math.max(0, rawRowCount - scannedRows),
      scanTruncated: pointLimitReached && scannedRows < rawRowCount,
      pointLimitReached,
      resourceLimited: pointLimitReached,
      zMin: points.length ? zMin : null,
      zMax: points.length ? zMax : null
    };
    for(let yi = 0; yi < matrix.length; yi += 1){
      matrix[yi] = null;
    }
    if(points.length && !hasIndependentSurfaceCoordinates(points, xArray, yArray)){
      const invalidReason = 'The selected X/Y coordinates are collinear or insufficient for a 2D surface. Choose independent coordinates.';
      stats.invalidReason = invalidReason;
      debugLog('Debug: surface coordinate geometry rejected', stats);
      return { points: [], faces: [], ranges: null, stats, invalidReason };
    }
    debugLog('Debug: surface parsed data', stats);
    return { meshKey, points, faces, xArray, yArray, ranges, stats };
  }

  function displayMessage(text){
    if(!state.messageEl){ return; }
    if(text){
      state.messageEl.textContent = text;
      state.messageEl.hidden = false;
    } else {
      state.messageEl.textContent = '';
      state.messageEl.hidden = true;
    }
  }

  function renderSurfaceEmptyPlotNotice(message){
    if(!state.messageEl){
      return;
    }
    const noticeMessage = (Shared.getEmptyPlotNoticeMessage
      ? Shared.getEmptyPlotNoticeMessage(message)
      : (String(message || '').trim() || 'Add data to the input table to generate a plot.'));
    state.messageEl.hidden = false;
    if(typeof Shared.renderPlotNotice === 'function'){
      Shared.renderPlotNotice(state.messageEl, noticeMessage, { resetAspect: false, show: true });
    }else{
      while(state.messageEl.firstChild){
        state.messageEl.removeChild(state.messageEl.firstChild);
      }
      const notice = (state.messageEl.ownerDocument || global.document).createElement('i');
      notice.textContent = noticeMessage;
      state.messageEl.appendChild(notice);
    }
  }

  function buildSurfaceFigureSummary(info){
    if(!info || typeof info !== 'object'){ return null; }
    const rows = [];
    const structured = Number(info.gridColumns) > 0 && Number(info.gridRows) > 0 && Number(info.gridExpected) > 0;
    rows.push({
      label:'Geometry',
      value:structured
        ? `${Number(info.gridColumns)} × ${Number(info.gridRows)} coordinate grid · ${info.gridComplete ? 'complete' : 'partial'} cell coverage`
        : 'Unstructured X/Y/Z point cloud'
    });
    rows.push({
      label:'Rendered mesh',
      value:`${Number(info.vertexCount || 0)} vertices · ${Number(info.faceCount || 0)} triangular faces${Number.isFinite(Number(info.gridCells)) ? ` · ${Number(info.gridCells)} complete grid cells` : ''}`
    });
    if(Number.isFinite(Number(info.zMin)) && Number.isFinite(Number(info.zMax))){
      rows.push({ label:'Z range', value:`${formatNumber(info.zMin)} to ${formatNumber(info.zMax)}` });
    }
    if(Number(info.skipped || 0) > 0){
      rows.push({ label:'Excluded rows', value:`${Number(info.skipped)} ${Number(info.skipped) === 1 ? 'row' : 'rows'} with missing or non-numeric X/Y/Z values` });
    }
    if(info.resourceLimited){
      rows.push({
        label:'Resource limit',
        value:info.pointLimitReached
          ? `Point parsing limit reached; retained ${Number(info.vertexCount || 0)} finite coordinate points${Number(info.unscannedRows || 0) ? ` and did not scan ${Number(info.unscannedRows)} trailing rows` : ''}.`
          : `Resource limit reached after scanning ${Number(info.scannedRows || 0)} of ${Number(info.rawRowCount || 0)} rows.`
      });
    }
    return { schemaVersion:1, kind:'analysis', title:'Analysis summary', sections:[{ key:'analysis', label:'', rows }] };
  }

  function updateStats(info, options = {}){
    state.lastStats = (info && typeof info === 'object')
      ? (cloneSimple(info) || info)
      : null;
    const container = state.statsEl;
    if(!container){ return; }
    const previousPanelModel = captureSurfaceStatsPanelModel(null, getActiveSurfaceSessionForState());
    const previousReportModel = previousPanelModel?.reportModel || null;
    while(container.firstChild){ container.removeChild(container.firstChild); }
    const entries = [];
    if(info?.invalidReason){
      entries.push({ label: 'Coordinate geometry', value: info.invalidReason });
    }
    if(info && info.vertexCount){
      entries.push({ label: 'Generated vertices', value: String(info.vertexCount) });
    }
    if(info && info.faceCount){
      entries.push({ label: 'Generated faces', value: String(info.faceCount) });
    }
    if(info && Number.isFinite(info.zMin) && Number.isFinite(info.zMax)){
      entries.push({ label: 'Z range', value: `${formatNumber(info.zMin)} – ${formatNumber(info.zMax)}` });
    }
    if(info && info.gridColumns && info.gridRows){
      const status = info.gridExpected ? (info.gridComplete ? 'complete' : 'partial') : 'insufficient';
      entries.push({ label: 'Input grid', value: `${info.gridColumns} × ${info.gridRows} (${status})` });
    }
    if(info && info.skipped){
      entries.push({ label: 'Skipped invalid rows', value: String(info.skipped) });
    }
    if(info && info.resourceLimited){
      entries.push({
        label: 'Resource limit',
        value: info.pointLimitReached
          ? `retained first ${info.vertexCount} finite points`
          : `scanned ${info.scannedRows} of ${info.rawRowCount} rows`
      });
    }
    if(!entries.length){
      entries.push({ label: 'Status', value: 'Enter numeric X, Y, Z columns to generate the surface.' });
    }
    if(Shared.statsTable && typeof Shared.statsTable.render === 'function'){
      Shared.statsTable.render({
        target: container,
        caption: 'Surface summary',
        section: 'descriptive',
        columns: [
          { key: 'label', label: 'Measure', align: 'left' },
          { key: 'value', label: 'Value', align: 'left' }
        ],
        rows: entries.map(entry => ({ label: entry.label, value: entry.value })),
        options: {
          fileName: 'surface-summary',
          contextLabel: 'surface-summary'
        }
      });
    }else{
      entries.forEach(entry => {
        const row = global.document.createElement('span');
        const label = global.document.createElement('strong');
        label.textContent = `${entry.label}:`;
        const value = global.document.createElement('span');
        value.textContent = entry.value;
        row.appendChild(label);
        row.appendChild(value);
        container.appendChild(row);
      });
    }
    if(info && Shared.statsReporting && typeof Shared.statsReporting.appendReportPanel === 'function'){
      Shared.statsReporting.appendReportPanel(container, {
        methodsText: `Surface summary statistics were generated from parsed numeric X/Y/Z data after excluding rows with missing or non-numeric coordinates. ${info.gridExpected ? `Input points were interpreted as a ${info.gridColumns || 0} × ${info.gridRows || 0} grid${info.gridComplete ? '' : ' with incomplete grid coverage'}.` : 'Input points were treated as an unstructured point cloud.'} Reported ranges and mesh counts describe the rendered surface geometry, not the raw table before filtering.`,
        resultsText: [
          Number.isFinite(info.vertexCount) ? `Vertices = ${info.vertexCount}.` : null,
          Number.isFinite(info.faceCount) ? `Faces = ${info.faceCount}.` : null,
          Number.isFinite(info.zMin) && Number.isFinite(info.zMax) ? `Z range = ${formatNumber(info.zMin)} to ${formatNumber(info.zMax)}.` : null
        ].filter(Boolean).join(' '),
        figureSummary: buildSurfaceFigureSummary(info),
        analysisSpec: {
          component: 'surface',
          vertexCount: Number.isFinite(info.vertexCount) ? info.vertexCount : 0,
          faceCount: Number.isFinite(info.faceCount) ? info.faceCount : 0,
          zMin: Number.isFinite(info.zMin) ? info.zMin : null,
          zMax: Number.isFinite(info.zMax) ? info.zMax : null,
          gridColumns: info.gridColumns || 0,
          gridRows: info.gridRows || 0,
          gridComplete: !!info.gridComplete,
          skipped: info.skipped || 0
        },
        open: previousReportModel?.open === true
      }, {
        title: 'Reporting and reproducibility',
        scheduleFigureSummary: options.scheduleFigureSummary !== false
      });
    }
    const session = getActiveSurfaceSessionForState();
    captureSurfaceStatsPanelModel(null, session);
    if(session){
      session.state.lastStats = cloneSimple(state.lastStats) || null;
      session.results.lastStats = cloneSimple(state.lastStats) || null;
      session.results.statsPanelModel = normalizeSurfaceStatsPanelModel(state.statsPanelModel || {});
      session.state.statsPanelModel = normalizeSurfaceStatsPanelModel(state.statsPanelModel || {});
      session.updatedAt = Date.now();
    }
  }

  function renderSurfaceFigureSummary(tabId, reason = 'surface-stats-update'){
    const ownerTabId = String(tabId || getSurfaceProjectionTabId() || '').trim() || null;
    if(!ownerTabId || typeof Shared.statsFigureSummary?.renderForTab !== 'function'){
      return false;
    }
    return Shared.statsFigureSummary.renderForTab(ownerTabId, {
      componentType: 'surface',
      allowDuringResize: true,
      reason
    }) === true;
  }

  function normalizeSurfaceStatsPanelModel(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return Shared.statsReporting && typeof Shared.statsReporting.normalizeSavedPanelModel === 'function'
      ? Shared.statsReporting.normalizeSavedPanelModel(src)
      : {
        resultsModel: cloneSimple(src.resultsModel) || null,
        reportModel: cloneSimple(src.reportModel) || null
      };
  }

  function resolveSurfaceStatsPanelContext(session = null){
    const owner = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    const canUseLiveProjection = !owner || isSurfaceSessionActive(owner);
    const root = owner?.root || null;
    const belongsToOwner = node => !!node && (!root || node === root || root.contains?.(node));
    let target = null;
    if(canUseLiveProjection){
      const ownedRef = owner?.refs?.statsEl || null;
      if(belongsToOwner(ownedRef)){
        target = ownedRef;
      }else{
        const resolved = getSurfaceNodeById('surfaceStatsSummary', owner?.tabId || null) || state.statsEl;
        target = belongsToOwner(resolved) ? resolved : null;
      }
    }
    return { owner, canUseLiveProjection, target };
  }

  function captureSurfaceStatsPanelModel(fallback = null, session = null){
    const context = resolveSurfaceStatsPanelContext(session);
    const previous = normalizeSurfaceStatsPanelModel(
      fallback
      || context.owner?.results?.statsPanelModel
      || context.owner?.state?.statsPanelModel
      || (context.canUseLiveProjection ? state.statsPanelModel : null)
      || {}
    );
    let normalized = previous;
    if(context.target && Shared.statsReporting && typeof Shared.statsReporting.capturePanelModel === 'function'){
      const captured = normalizeSurfaceStatsPanelModel(Shared.statsReporting.capturePanelModel(context.target) || {});
      normalized = surfaceStatsPanelModelHasContent(captured) ? captured : previous;
    }
    if(context.owner){
      context.owner.results = context.owner.results && typeof context.owner.results === 'object'
        ? context.owner.results
        : createDefaultSurfaceResultsState({});
      context.owner.state.statsPanelModel = normalizeSurfaceStatsPanelModel(normalized);
      context.owner.results.statsPanelModel = normalizeSurfaceStatsPanelModel(normalized);
      context.owner.updatedAt = Date.now();
    }
    if(context.canUseLiveProjection){
      state.statsPanelModel = normalizeSurfaceStatsPanelModel(normalized);
    }
    return normalized;
  }

  function surfaceStatsPanelNodeText(node){
    if(!node || typeof node !== 'object'){ return ''; }
    const own = node.type === 'text' ? String(node.text || '') : '';
    const children = Array.isArray(node.children) ? node.children.map(surfaceStatsPanelNodeText).join(' ') : '';
    return `${own} ${children}`.trim();
  }

  function surfaceStatsPanelNodeHasStatContent(node){
    if(!node || typeof node !== 'object'){ return false; }
    if(node.kind === 'stats-report' || node.type === 'stats-table'){ return true; }
    const className = typeof node.className === 'string' ? node.className : '';
    if(/(?:^|\s)(?:stats-table-card|stats-report-panel|stats-assumption-container)(?:\s|$)/.test(className)){ return true; }
    if(node.type === 'element' && String(node.tag || '').toLowerCase() === 'strong'){ return true; }
    return Array.isArray(node.children) && node.children.some(surfaceStatsPanelNodeHasStatContent);
  }

  function surfaceStatsPanelModelHasContent(model){
    const normalized = normalizeSurfaceStatsPanelModel(model);
    if(surfaceStatsPanelNodeHasStatContent(normalized.reportModel)){ return true; }
    const resultsText = surfaceStatsPanelNodeText(normalized.resultsModel);
    if(/enter numeric x,? y,? z columns to generate the surface/i.test(resultsText)){ return false; }
    return surfaceStatsPanelNodeHasStatContent(normalized.resultsModel);
  }

  function restoreSurfaceStatsPanelModel(model, session = null, options = {}){
    const context = resolveSurfaceStatsPanelContext(session);
    const normalized = normalizeSurfaceStatsPanelModel(model);
    if(context.owner){
      context.owner.results = context.owner.results && typeof context.owner.results === 'object'
        ? context.owner.results
        : createDefaultSurfaceResultsState({});
      context.owner.state.statsPanelModel = normalizeSurfaceStatsPanelModel(normalized);
      context.owner.results.statsPanelModel = normalizeSurfaceStatsPanelModel(normalized);
      context.owner.updatedAt = Date.now();
    }
    if(!context.canUseLiveProjection){
      return false;
    }
    if(!context.target || !surfaceStatsPanelModelHasContent(normalized) || !Shared.statsReporting || typeof Shared.statsReporting.restorePanelModel !== 'function'){
      return false;
    }
    const restored = Shared.statsReporting.restorePanelModel(context.target, normalized, {
      clearMainWhenMissing: false,
      scheduleFigureSummary: options.scheduleFigureSummary !== false
    });
    state.statsPanelModel = normalizeSurfaceStatsPanelModel(normalized);
    return !!(restored?.restoredMain || restored?.restoredReport || context.target.querySelector?.('.stats-table-card, .stats-report-panel, table, span'));
  }

  function ensureAxisRange(range){
    if(!range){ return { min: -1, max: 1 }; }
    let min = Number(range.min);
    let max = Number(range.max);
    if(!Number.isFinite(min) || !Number.isFinite(max)){
      return { min: -1, max: 1 };
    }
    if(min === max){
      const pad = Math.max(Math.abs(min) || 1, 1);
      min -= pad;
      max += pad;
    }
    return { min, max };
  }

  function resolveSurfaceLegendMetrics(options){
    const opts = options || {};
    const width = Number.isFinite(Number(opts.width)) && Number(opts.width) > 0 ? Number(opts.width) : 640;
    const height = Number.isFinite(Number(opts.height)) && Number(opts.height) > 0 ? Number(opts.height) : width;
    const margin = opts.margin || {};
    const marginTop = Number.isFinite(Number(margin.top)) ? Number(margin.top) : 0;
    const marginRight = Number.isFinite(Number(margin.right)) ? Number(margin.right) : 0;
    const marginBottom = Number.isFinite(Number(margin.bottom)) ? Number(margin.bottom) : 0;
    const availableHeight = Math.max(1, height - marginTop - marginBottom);
    const fontSize = Math.max(4, Number(opts.fontSize) || 12);
    const legendFontSize = Math.max(4, Number.isFinite(Number(opts.legendFontSize)) && Number(opts.legendFontSize) > 0
      ? Number(opts.legendFontSize)
      : fontSize * 0.75);
    const frameWidth = Number(opts.drawableFrame?.width);
    const frameHeight = Number(opts.drawableFrame?.height);
    const displayScaleX = Number.isFinite(frameWidth) && frameWidth > 0 ? frameWidth / width : 1;
    const displayScaleY = Number.isFinite(frameHeight) && frameHeight > 0 ? frameHeight / height : 1;
    const displayScale = Math.max(1e-9, Math.min(displayScaleX, displayScaleY));
    const barWidth = SURFACE_LEGEND_WIDTH_PX / displayScale;
    const barHeight = Math.min(availableHeight, SURFACE_LEGEND_HEIGHT_PX / displayScale);
    const tickLength = SURFACE_LEGEND_TICK_LENGTH_PX / displayScale;
    const tickLabelGapDisplayPx = typeof chartStyle.resolveTickLabelGap === 'function'
      ? chartStyle.resolveTickLabelGap(legendFontSize)
      : Math.max(2, Math.round(legendFontSize * 0.2));
    const tickLabelGap = tickLabelGapDisplayPx / displayScale;
    const strokeWidth = 1;
    const legendRightPad = SURFACE_LEGEND_PLOT_GAP_PX / displayScale;
    return {
      width,
      height,
      reserveOriginX: Number(opts.graphWidth) > 0 ? Number(opts.graphWidth) : width,
      marginTop,
      marginRight,
      marginBottom,
      availableHeight,
      fontSize,
      legendFontSize,
      barWidth,
      barHeight,
      tickLength,
      tickLabelGap,
      strokeWidth,
      displayScale,
      legendRightPad
    };
  }

  function resolveSurfaceLegendTicks(min, max, scale){
    if(scale) return scale.legendTicks().map(tick => ({ ...tick, label: formatNumber(tick.value) }));
    const domainMin = Number(min);
    const domainMax = Number(max);
    if(!Number.isFinite(domainMin) || !Number.isFinite(domainMax) || domainMin === domainMax){
      return [];
    }
    return Array.from({ length: SURFACE_LEGEND_TICK_COUNT }, (_entry, index) => {
      const ratio = index / (SURFACE_LEGEND_TICK_COUNT - 1);
      const value = domainMin + ((domainMax - domainMin) * ratio);
      return { ratio, value, label: formatNumber(value) };
    });
  }

  function resolveSurfaceLegendInteractionMetrics(legend, svg, ownerSession = null, metrics = null){
    if(metrics && Number.isFinite(Number(metrics.width)) && Number(metrics.width) > 0){
      return metrics;
    }
    const owner = ensureSurfaceSessionOwnershipShape(ownerSession || getActiveSurfaceSessionForState());
    const model = normalizeSurfaceRotationModel(owner?.cache?.rotationModel || null);
    const viewBox = svg?.viewBox?.baseVal || null;
    // The rotation model includes title reserves; scale interactions use
    // the canonical frame published by the shared viewport transaction.
    const width = Number(svg?.dataset?.plot3dBaseWidth) || Number(model?.width) || Number(svg?.dataset?.surfaceBaseWidth) || Number(viewBox?.width) || 640;
    const height = Number(svg?.dataset?.plot3dBaseHeight) || Number(model?.height) || Number(svg?.dataset?.surfaceBaseHeight) || Number(viewBox?.height) || width;
    const fontSize = Number(model?.fontSize) || Number(state.settings?.fontSize) || 12;
    const legendFontSize = Number(legend?.querySelector?.('text')?.getAttribute?.('font-size')) || fontSize * 0.75;
    const margin = model?.margin || resolveSurfacePlotMargins({ width, height, fontSize, showLegend: false });
    return resolveSurfaceLegendMetrics({
      width,
      height,
      graphWidth: Number(svg?.dataset?.plot3dCanonicalWidth) || Number(model?.width) || width,
      margin,
      fontSize,
      legendFontSize,
      drawableFrame: resolveSurfaceDrawableFrame(svg)
    });
  }

  function bindSurfaceLegendInteractions(legend, svg, options = {}){
    if(!legend || !svg){
      return false;
    }
    const owner = ensureSurfaceSessionOwnershipShape(options.ownerSession || getActiveSurfaceSessionForState());
    const metrics = resolveSurfaceLegendInteractionMetrics(
      legend,
      svg,
      owner,
      options.metrics || null
    );
    // Serialized DOM attributes cannot prove that listeners survived recovery.
    legend.removeAttribute?.('data-pointer-guard-bound');
    legend.removeAttribute?.('data-drag-bound');
    if(legend.__surfaceLegendPointerGuardBound !== true && typeof plot3d.applyLegendPointerGuards === 'function'){
      plot3d.applyLegendPointerGuards(legend, { label: 'surface-scale' });
      legend.__surfaceLegendPointerGuardBound = true;
    }
    return Shared.bindLegendDragInteraction?.(legend, svg, {
      owner,
      originX: metrics.reserveOriginX,
      originY: metrics.marginTop,
      scaleX: metrics.legendRightPad,
      scaleY: metrics.availableHeight,
      positionAnchor: chartStyle.LEGEND_POSITION_ANCHOR,
      undoLabel: 'surface-legend-position',
      onCommit: (position, boundOwner) => {
        const dragOwner = ensureSurfaceSessionOwnershipShape(boundOwner || getActiveSurfaceSessionForState());
        if(dragOwner){
          patchSurfaceLabelPosition(dragOwner, 'legend', position, { reason: 'surface-legend-position' });
        }
      }
    }) === true;
  }

  function resolveSurfacePlotMargins(options){
    const opts = options || {};
    const width = Number.isFinite(Number(opts.width)) && Number(opts.width) > 0 ? Number(opts.width) : 640;
    const height = Number.isFinite(Number(opts.height)) && Number(opts.height) > 0 ? Number(opts.height) : width;
    const fontSize = Math.max(4, Number(opts.fontSize) || 12);
    const showLegend = opts.showLegend === true;
    const capReserve = (preferred, span, ratio, floor) => {
      const safeSpan = Math.max(1, Number(span) || 1);
      const safeFloor = Math.max(1, Number(floor) || 1);
      const cap = Math.max(safeFloor, safeSpan * ratio);
      return Math.max(safeFloor, Math.min(preferred, cap));
    };
    let top = capReserve(Math.max(fontSize * 3.2, 42), height, 0.24, fontSize * 1.7);
    let bottom = capReserve(Math.max(fontSize * 3.4, 44), height, 0.26, fontSize * 1.8);
    let left = capReserve(Math.max(fontSize * 3.6, 58), width, 0.25, fontSize * 2.1);
    const rightPreferred = showLegend
      ? Math.max(fontSize * 5.8, width * 0.22)
      : Math.max(fontSize * 3.2, width * 0.10);
    let right = capReserve(rightPreferred, width, showLegend ? 0.34 : 0.20, fontSize * (showLegend ? 3.0 : 2.0));
    const maxHorizontalReserve = Math.max(40, width - 40);
    const horizontalReserve = left + right;
    if(horizontalReserve > maxHorizontalReserve){
      const scale = maxHorizontalReserve / horizontalReserve;
      left *= scale;
      right *= scale;
    }
    const maxVerticalReserve = Math.max(40, height - 40);
    const verticalReserve = top + bottom;
    if(verticalReserve > maxVerticalReserve){
      const scale = maxVerticalReserve / verticalReserve;
      top *= scale;
      bottom *= scale;
    }
    return { top, right, bottom, left };
  }

  function buildSurfaceScaleGradientId(tabId, svg){
    const ownerKey = String(tabId || svg.closest('[data-workspace-tab-id]')?.getAttribute('data-workspace-tab-id')
      || svg.dataset.workspaceTabId || svg.id || 'active').trim()
      .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'active';
    return `surface-scale-${ownerKey}`;
  }

  // Older archived SVGs used a document-instance ID. Transfer the legend's
  // referenced definition to its owner identity, preserving the cached stops.
  // Earlier redraws could also leave unreferenced definitions in that namespace.
  function migrateLegacySurfaceLegendGradient(svg, gradientId){
    const legacy = Array.from(svg.querySelectorAll('defs linearGradient[id^="surfaceGradientScale-"]'));
    if(!legacy.length) return;
    const legend = svg.querySelector('g.surface-legend');
    const referenced = legacy.find(node => node.id === legend?.getAttribute('data-gradient-id'));
    if(referenced){
      referenced.id = gradientId;
      legend.setAttribute('data-gradient-id', gradientId);
      legend.querySelector('[data-surface-color-scale-bar="1"]')?.setAttribute('fill', `url(#${gradientId})`);
    }
    legacy.forEach(node => { if(node !== referenced) node.remove(); });
  }

  function renderLegend(svg, options){
    if(!svg || !options){ return; }
    const legendTextColor = normalizeSurfaceThemeColor(
      options.textColor,
      options.themeState?.isDark === true ? '#f2f2f2' : (chartStyle.TEXT_COLOR || '#1f2a3d')
    );
    const legendStrokeColor = options.themeState?.isDark === true ? '#d1d5db' : '#333';
    const doc = svg.ownerDocument || global.document;
    const targetLayer = options.layer && options.layer.ownerDocument === doc && options.layer.nodeType === 1 ? options.layer : svg;
    const gradientId = buildSurfaceScaleGradientId(options.ownerSession?.tabId, svg);
    migrateLegacySurfaceLegendGradient(svg, gradientId);
    let defs = svg.querySelector('defs');
    if(!defs){
      defs = doc.createElementNS(NS, 'defs');
      svg.insertBefore(defs, svg.firstChild || null);
    }
    let gradient = svg.querySelector(`defs linearGradient#${gradientId}`);
    if(!gradient){
      gradient = doc.createElementNS(NS, 'linearGradient');
      gradient.id = gradientId;
      defs.appendChild(gradient);
    }
    gradient.setAttribute('x1', '0%');
    gradient.setAttribute('y1', '100%');
    gradient.setAttribute('x2', '0%');
    gradient.setAttribute('y2', '0%');
    
    const { stops } = options.scale || resolveSurfaceRamp(options.colorRamp);
    while(gradient.firstChild){ 
      gradient.removeChild(gradient.firstChild); 
    }
    stops.forEach(({offset,color}) => {
      const stop = doc.createElementNS(NS, 'stop');
      stop.setAttribute('offset', `${offset}%`);
      stop.setAttribute('stop-color', color);
      stop.setAttribute('data-quantitative-ramp', '1');
      gradient.appendChild(stop);
    });
    let legend = svg.querySelector('g.surface-legend');
    if(!legend){
      legend = doc.createElementNS(NS, 'g');
      legend.setAttribute('class', 'surface-legend');
      legend.setAttribute('data-legend-key', 'surface-scale');
    } else if(legend.parentNode !== targetLayer){
      legend.parentNode.removeChild(legend);
    }
    targetLayer.appendChild(legend);
    if(!legend.getAttribute('data-legend-key')){
      legend.setAttribute('data-legend-key', 'surface-scale');
    }
    while(legend.firstChild){ legend.removeChild(legend.firstChild); }
    legend.setAttribute('data-gradient-id', gradientId);
    legend.setAttribute('data-surface-legend-height-mode', 'fixed');
    const metrics = resolveSurfaceLegendMetrics(options);
    const {
      legendFontSize,
      barWidth,
      barHeight: finalLegendHeight,
      tickLength,
      tickLabelGap,
      strokeWidth,
      legendRightPad
    } = metrics;
    legend.setAttribute('data-surface-legend-display-height', String(finalLegendHeight * metrics.displayScale));
    legend.setAttribute('data-surface-legend-display-width', String(barWidth * metrics.displayScale));

    const defaultLegendX = metrics.reserveOriginX + legendRightPad;
    const defaultLegendY = metrics.marginTop;
    const position = options.position || state.labelPositions?.legend || null;
    const legendPosition = chartStyle.resolveLegendPosition(position, {
      defaultX: defaultLegendX,
      defaultY: defaultLegendY,
      reserveOriginX: metrics.reserveOriginX,
      reserveOriginY: metrics.marginTop,
      reserveScaleX: legendRightPad,
      reserveScaleY: metrics.availableHeight,
      legacyOriginX: metrics.width - metrics.marginRight,
      legacyOriginY: metrics.marginTop,
      legacyScaleX: legendRightPad,
      legacyScaleY: metrics.availableHeight
    });
    const absoluteLegendX = legendPosition.x;
    const absoluteLegendY = legendPosition.y;

    debugLog('Debug: surface legend positioning', {
      absoluteLegendX,
      absoluteLegendY,
      defaultLegendX,
      defaultLegendY,
      barWidth,
      barHeight: finalLegendHeight,
      legendFontSize,
      legendRightPad,
      availableHeight: metrics.availableHeight,
      position
    });

    legend.setAttribute('transform', `translate(${absoluteLegendX},${absoluteLegendY})`);
    const rect = doc.createElementNS(NS, 'rect');
    rect.setAttribute('width', barWidth);
    rect.setAttribute('height', finalLegendHeight);
    rect.setAttribute('fill', `url(#${gradientId})`);
    rect.setAttribute('stroke', legendStrokeColor);
    rect.setAttribute('stroke-width', String(strokeWidth));
    rect.setAttribute('vector-effect', 'non-scaling-stroke');
    rect.setAttribute('data-legend-key', 'surface-scale');
    rect.setAttribute('data-surface-color-scale-bar', '1');
    legend.appendChild(rect);
    const tickStartX = barWidth;
    const tickLabelX = tickStartX + tickLength + tickLabelGap;
    resolveSurfaceLegendTicks(options.min, options.max, options.scale).forEach((tick, index) => {
      const y = (1 - tick.ratio) * finalLegendHeight;
      const line = doc.createElementNS(NS, 'line');
      line.setAttribute('x1', String(tickStartX));
      line.setAttribute('x2', String(tickStartX + tickLength));
      line.setAttribute('y1', String(y));
      line.setAttribute('y2', String(y));
      line.setAttribute('stroke', legendStrokeColor);
      line.setAttribute('stroke-width', String(strokeWidth));
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      line.setAttribute('data-legend-key', 'surface-scale');
      line.setAttribute('data-surface-color-scale-tick', '1');
      legend.appendChild(line);

      const label = doc.createElementNS(NS, 'text');
      label.setAttribute('x', String(tickLabelX));
      label.setAttribute('y', String(y));
      label.setAttribute('font-size', String(legendFontSize));
      label.setAttribute('fill', legendTextColor);
      label.setAttribute('dominant-baseline', 'middle');
      label.setAttribute('text-anchor', 'start');
      label.setAttribute('data-legend-key', 'surface-scale');
      chartStyle.setSvgMathText(label, tick.label);
      legend.appendChild(label);
      markSurfaceLegendTextLabel(label, index);
    });

    bindSurfaceLegendInteractions(legend, svg, {
      ownerSession: options.ownerSession || null,
      metrics
    });
    
    return {
      width: barWidth + tickLength + tickLabelGap,
      height: finalLegendHeight
    };
  }

  function removeLegend(svg){
    if(!svg){ return; }
    const legend = svg.querySelector('g.surface-legend');
    if(legend && legend.parentNode){
      const gradId = legend.getAttribute('data-gradient-id');
      const gradient = gradId ? svg.querySelector(`defs #${gradId}`) : null;
      gradient?.remove();
      legend.parentNode.removeChild(legend);
    }
  }

  function applySettingsToControls(){
    if(state.controls.interpolation){ state.controls.interpolation.value = state.settings.interpolation; }
    if(state.controls.fontSize){ state.controls.fontSize.value = String(state.settings.fontSize); }
    if(state.controls.fontSize && chartStyle.renderFontSizeLabel){
      chartStyle.renderFontSizeLabel({ element: state.controls.fontSizeVal, pt: Number(state.settings.fontSize), input: state.controls.fontSize });
    }
    if(state.controls.axisStroke){
      state.controls.axisStroke.value = String(state.settings.axisStroke);
      if(state.controls.axisStrokeVal){ state.controls.axisStrokeVal.textContent = Number(state.settings.axisStroke).toFixed(2); }
    }
    if(state.controls.axisColor){ state.controls.axisColor.value = state.settings.axisColor; }
    if(state.controls.showGrid){ state.controls.showGrid.checked = !!state.settings.showGrid; }
    if(state.controls.showFrame){ state.controls.showFrame.checked = !!state.settings.showFrame; }
    if(state.controls.showPoints){ state.controls.showPoints.checked = !!state.settings.showPoints; }
    if(state.controls.showLegend){ state.controls.showLegend.checked = state.settings.showLegend !== false; }
    projectSurfaceSvgParameterAttributes();
  }

  function projectSurfaceSvgParameterAttributes(svg = state.svg){
    if(!svg?.setAttribute) return;
    const gridStyle = getGridStyle(state.settings?.axisStroke);
    svg.setAttribute('data-parameter-grid-pattern', String(gridStyle.pattern));
    svg.setAttribute('data-parameter-grid-thickness', String(gridStyle.thickness));
    svg.setAttribute('data-parameter-grid-transparency', String(gridStyle.transparency));
    svg.setAttribute('data-parameter-axis-label-x', String(state.labels?.x || ''));
    svg.setAttribute('data-parameter-axis-label-y', String(state.labels?.y || ''));
    svg.setAttribute('data-parameter-axis-label-z', String(state.labels?.z || ''));
    svg.setAttribute('data-parameter-background-color', String(state.settings?.backgroundColor || ''));
    svg.setAttribute('data-parameter-color-ramp', String(state.settings.colorRamp?.palette ?? state.settings.colorRamp));
  }

  // Commit one ordinary control field through the same canonical session
  // transaction used by other graph owners. History owns the field, not a
  // mounted input element or a copy of the source matrix.
  function commitSurfaceControlSetting(session, field, value, options){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === session.tabId);
    const isLive = () => surfaceSessionsByTabId.get(session.tabId) === session;
    const selectConfig = config => {
      const settings = config.settings;
      return settings && typeof settings === 'object'
        ? {settings: Object.hasOwn(settings,field) ? {[field]:settings[field]} : {}}
        : {};
    };
    return Shared.undoManager.presentation.commitOwnedConfigFields({
      tab,isLive,scope:'surfaceGraphPanel',
      label: field === 'colorRamp' ? 'surface:palette' : 'surface:' + field,
      reason:options.reason,
      read:() => session.state.settings[field],next:value,selectConfig,
      configChange:{settings:{[field]:value}},
      captureInitialPayload:() => getPayload({tabId:session.tabId,tab}),
      project(next){
        if(field === 'colorRamp' && typeof next !== 'string'){
          next = Shared.quantitativeRamp.normalizeStyle(next);
        }
        session.state.settings[field] = next;
        session.updatedAt = Date.now();
        if(isSurfaceSessionActive(session)){
          state.settings[field] = next;
          applySettingsToControls();
          if(field === 'fontSize' && chartStyle.renderFontSizeLabel){
            chartStyle.renderFontSizeLabel({element:state.controls.fontSizeVal,
              pt:next,input:state.controls.fontSize,manual:true});
          }
        }
      },
      afterCommit(){
        if(field === 'colorRamp' && isSurfaceSessionActive(session)){
          Shared.colorSchemes.refreshActiveTabVisuals(options.reason);
        }
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('surface',{
          tabId:session.tabId,reason:options.reason
        });
        scheduleSurfaceDrawForSession(session,options);
      }
    });
  }

  function initControls(){
    cacheDom();
    applySettingsToControls();
    const bindSetting = (field, eventName, read, options) => {
      const control = state.controls[field];
      if(!control) return;
      // Explicit owner commits already publish recovery state and history.
      // Do not run generic live-payload capture on these same control events.
      control.dataset.undoIgnore = '1';
      control.dataset.sessionIgnoreDirty = '1';
      bindSurfaceControlHandler(control, eventName, field, (_event, owner) => {
        if(!commitSurfaceControlSetting(owner.session, field, read(control), options)
          && isSurfaceSessionActive(owner.session)) applySettingsToControls();
      });
    };
    bindSetting('interpolation', 'change', control => INTERPOLATION_OPTIONS[control.value] ? control.value : 'grid',
      Shared.componentLifecycle.createStructuralDrawOptions('surface-interpolation-change'));
    bindSetting('fontSize', 'input', control => Number(control.value) || 12,
      { renderImpact: 'layout', reason: 'surface-font-size-change' });
    bindSetting('axisStroke', 'input', control => Number(control.value) || DEFAULT_SURFACE_SETTINGS.axisStroke,
      { renderImpact: 'layout', reason: 'surface-axis-stroke-change' });
    if(state.controls.axisColor && typeof Shared.attachColorPickerNear === 'function'){
      Shared.attachColorPickerNear(state.controls.axisColor);
    }
    bindSetting('axisColor', 'input', control => control.value || '#3b3b3b',
      { renderImpact: 'paint', reason: 'surface-axis-color-change' });
    ['showGrid', 'showFrame', 'showPoints', 'showLegend'].forEach(key => {
      bindSetting(key, 'change', control => !!control.checked, {
        renderImpact: key === 'showLegend' ? 'layout' : 'paint',
        reason: `surface-${key}-change`
      });
    });
    ['x', 'y', 'z'].forEach(axis => {
      const select = state.axisSelects[axis];
      if(!select){ return; }
      bindSurfaceControlHandler(select, 'change', `axis-${axis}`, (_event, owner) => {
        const next = Number(select.value);
        if(!Number.isInteger(next) || next < 0 || state.axisMap[axis] === next) return;
        const reason = `surface-${axis}-axis-change`;
        state.axisMap[axis] = next;
        updateAxisLabelsFromHeaders();
        captureSurfaceSessionStateFromActive(owner.session, { reason });
        Shared.componentLifecycle.persistOwnedUserState('surface', owner, { reason });
        scheduleSurfaceDrawForSession(owner.session, { renderImpact: 'analysis', reason });
      });
    });
    let loadExampleData = null;
    const openImportPicker = () => {
      if(!state.controls.importFile || typeof state.controls.importFile.click !== 'function'){
        return false;
      }
      state.controls.importFile.value = '';
      state.controls.importFile.click();
      return true;
    };
    if(state.controls.loadExample){
      loadExampleData = () => {
        const exampleRecord = Shared.exampleDatasets?.get?.('surface');
        const example = exampleRecord?.data;
        if(!Array.isArray(example)){
          console.warn('surface example load skipped: biomedical example registry unavailable');
          return;
        }
        if(state.hot && typeof state.hot.loadData === 'function'){
          markSurfaceOverlayPending('example-data');
          state.hot.loadData(example, {
            source: 'example-load',
            recordUndo: true,
            undoLabel: 'table:surface:example-load'
          });
          Shared.hot?.syncOwnerTabPayloadFullData?.(state.hot.getData(), 'surface-example-load', {
            hotInstance: state.hot,
            source: 'example-load'
          });
          Shared.exampleDatasets?.applyNotesState?.(notesState, exampleRecord);
          captureSurfaceSessionStateFromActive(getSurfaceSessionForHot(state.hot, { reason: 'surface-example-load' }, { create: false }) || projectedSurfaceSession, {
            reason: 'surface-example-load'
          });
          Shared.colorSchemes?.applyToActiveTab?.('surface', Shared.colorSchemes?.getDefaultSchemeId?.('surface') || 'surface-viridis', { resetQuantitative: true });
          debugLog('Debug: surface example dataset loaded', { rows: example.length });
          updateAxisOptions();
          scheduleSurfaceDrawForHot(state.hot, {
            force: true,
            renderImpact: 'structural',
            userInitiated: true,
            reason: 'surface-example-load'
          });
        }
      };
      bindSurfaceControlHandler(state.controls.loadExample, 'click', 'load-example', loadExampleData);
    }
    if(state.controls.importBtn && state.controls.importFile){
      bindSurfaceControlHandler(state.controls.importBtn, 'click', 'import-table', openImportPicker);
      bindSurfaceControlHandler(state.controls.importFile, 'change', 'import-file', () => {
        if(!tableImport || typeof tableImport.openFile !== 'function'){
          console.warn('surface import skipped: tableImport unavailable');
          return;
        }
        const importHot = state.hot || null;
        const importSession = getSurfaceSessionForHot(importHot, { reason: 'surface-import-file' }, { create: false })
          || getActiveSurfaceSessionForState();
        tableImport.openFile(state.controls.importFile, {
          hot: importHot,
          minCols: 3,
          minRows: 5,
          scheduleDraw: () => {
            if(importSession && !isSurfaceSessionActive(importSession)){
              importSession.state.drawPending = true;
              importSession.updatedAt = Date.now();
              return;
            }
            markSurfaceOverlayPending('file-import');
            scheduleSurfaceDrawForSession(importSession || getActiveSurfaceSessionForState(), {
              force: true,
              renderImpact: 'structural',
              reason: 'import-load',
              skipThresholdEvaluation: true
            });
          },
          debugLabel: 'surface',
          onProcessed: info => {
            debugLog('Debug: surface data imported', info);
            updateAxisOptions();
          },
          onCompleted: () => {
            if(importSession && !isSurfaceSessionActive(importSession)){
              importSession.state.drawPending = true;
              importSession.updatedAt = Date.now();
              return;
            }
            const renderReason = 'import-load';
            markSurfaceOverlayPending(renderReason);
            forceSurfaceOverlay(renderReason, { message: 'Rendering surface plot...' });
          }
        }).catch(err => {
          console.error('surface import failed', err);
        });
      });
    }
    surface.__desktopCommandActions = {
      loadExampleData: () => {
        if(typeof loadExampleData !== 'function'){
          return { status: 'skipped', reason: 'component-command-unavailable' };
        }
        loadExampleData();
        return { status: 'handled' };
      },
      importData: () => openImportPicker()
        ? { status: 'sent' }
        : { status: 'skipped', reason: 'component-command-unavailable' }
    };
    if(exporter && typeof exporter.mountSvgControls === 'function'){
      exporter.mountSvgControls({
        container: getSurfaceNodeById('surfaceExportControls'),
        getSvg: () => getSurfaceNodeById('surfaceSvg'),
        fileName: 'surface-plot',
        contextLabel: 'surface-export',
        componentName: 'surface'
      });
    }
  }
  function getSurfaceSessionForDrawOptions(options = {}, meta = {}){
    const source = options && typeof options === 'object' ? options : {};
    const tabId = source.tabId || source.tab?.id || meta?.tabId || getSurfaceProjectionTabId() || null;
    return tabId
      ? getSurfaceSession(tabId, {
          ...(meta || {}),
          tabId,
          reason: meta?.reason || source.reason || 'surface-draw-session'
        }, { create: meta?.create !== false })
      : getActiveSurfaceSessionForState();
  }

  function draw(options = {}, session = null){
    return drawSurface(session || getSurfaceSessionForDrawOptions(options), options);
  }

  async function runSurfaceDrawCycle(options = {}){
    const drawOptions = sanitizeSurfaceDrawOptions(options, {
      tabId: options?.tabId || null,
      reason: options?.reason || 'surface-draw-cycle-session'
    });
    const drawSession = getSurfaceSessionForDrawOptions(drawOptions, { reason: drawOptions?.reason || 'surface-draw-cycle-session' });
    const drawTabId = drawSession?.tabId || drawOptions?.tabId || getSurfaceProjectionTabId() || null;
    if(drawSession?.timers){
      drawSession.timers.drawInFlight = Math.max(0, Number(drawSession.timers.drawInFlight) || 0) + 1;
      drawSession.updatedAt = Date.now();
    }
    const publication = Shared.componentLifecycle.beginOwnerDrawPublication('surface', drawTabId);
    let status = 'complete';
    let summaryProjectionHandled = false;
    try{
      const result = await draw(drawOptions, drawSession);
      if(result === false){
        status = 'cancelled';
      }else{
        summaryProjectionHandled = result?.summaryProjectionHandled === true;
      }
    }catch(err){
      status = 'error';
      throw err;
    }finally{
      if(drawSession?.timers){
        drawSession.timers.drawInFlight = Math.max(0, (Number(drawSession.timers.drawInFlight) || 1) - 1);
        if(drawOptions?.reason === 'rotation'){
          drawSession.timers.rotationPending = false;
          if(!drawSession.timers.rotationActive){
            drawSession.timers.rotationViewport = null;
          }
        }
        drawSession.updatedAt = Date.now();
      }
      resolveSurfaceOverlay(status, { session: drawSession, allowInactive: true });
      Shared.componentLifecycle.settleOwnerDrawPublication(publication, {
        componentKey: 'surface',
        tabId: drawTabId,
        action: 'draw-settled',
        reason: drawOptions?.reason || 'surface-draw',
        phase: status,
        details: {
          summaryProjectionHandled,
          renderImpact: resolveSurfaceRenderImpact(drawOptions),
          viewOnly: isSurfacePresentationDraw(drawOptions)
        }
      });
    }
  }

  async function drawSurface(session = null, options = {}){
    const drawSession = ensureSurfaceSessionOwnershipShape(session || getSurfaceSessionForDrawOptions(options));
    if(drawSession && !isSurfaceSessionActive(drawSession)){
      drawSession.state.drawPending = true;
      drawSession.updatedAt = Date.now();
      debugLog('Debug: surface draw skipped for inactive session', {
        tabId: drawSession.tabId || null,
        reason: options?.reason || null
      });
      return false;
    }
    bindSurfaceSessionForTab(drawSession?.tabId || getSurfaceProjectionTabId() || null, { reason: 'surface-draw-bind', root: state.root || null }, { apply: false });
    cacheDom(drawSession);
    const svg = state.svg;
    const svgBox = state.svgBox;
    if(!svg || !svgBox){
      debugLog('Debug: surface draw skipped', { reason: 'missing-svg' });
      return false;
    }
    const execution = Shared.jobs?.createExecutionContext?.({
      component: 'surface',
      tabId: drawSession?.tabId || getSurfaceProjectionTabId() || null,
      kind: 'graph',
      budgetMs: 10
    }) || null;
    const checkpoint = async () => {
      try{
        await execution?.checkpoint?.();
        return !execution?.signal?.aborted && execution?.isCurrent?.() !== false
          && (!drawSession || isSurfaceSessionActive(drawSession));
      }catch(err){
        if(execution?.signal?.aborted || execution?.isCurrent?.() === false){ return false; }
        throw err;
      }
    };
    const parsed = await parseSurfaceTable({
      checkpoint, rotationModel: isSurfacePresentationDraw(options) ? drawSession?.cache.rotationModel : null
    });
    if(parsed.cancelled || execution?.isCurrent?.() === false || (drawSession && !isSurfaceSessionActive(drawSession))){
      return false;
    }
    const surfaceTabId = drawSession?.tabId || options?.tabId || getSurfaceProjectionTabId() || null;
    const surfaceGraphHidden = Shared.componentLifecycle?.isGraphHidden?.('surface', { tabId: surfaceTabId }) === true;
    if(!parsed.points.length){
      if(!surfaceGraphHidden){
        while(svg.firstChild){ svg.removeChild(svg.firstChild); }
        renderSurfaceEmptyPlotNotice(parsed.invalidReason);
        removeLegend(svg);
      }
      updateStats(parsed.stats);
      captureSurfaceSessionStateFromActive(projectedSurfaceSession, { reason: surfaceGraphHidden ? 'surface-hidden-graph-empty' : 'surface-draw-empty' });
      return { completed:true, summaryProjectionHandled:false };
    }
    if(surfaceGraphHidden){
      updateStats(parsed.stats, { scheduleFigureSummary: false });
      const summaryProjectionHandled = renderSurfaceFigureSummary(
        surfaceTabId,
        options?.reason || 'surface-hidden-graph-summary'
      ) === true;
      captureSurfaceSessionStateFromActive(projectedSurfaceSession, { reason: 'surface-hidden-graph-complete' });
      debugLog('Debug: surface hidden graph analysis complete', {
        mode: parsed.mode || null,
        points: parsed.points.length
      });
      return { completed:true, summaryProjectionHandled };
    }
    updateAxisLabelsFromHeaders();
    displayMessage('');
    const drawableFrame = resolveSurfaceDrawableFrame(svg);
    const surfaceFrame = resolveSurface3dFrame(drawableFrame);
    const width = surfaceFrame.width;
    const height = surfaceFrame.height;
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('data-surface-base-width', String(width));
    svg.setAttribute('data-surface-base-height', String(height));
    projectSurfaceSvgParameterAttributes(svg);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('font-family', chartStyle.FONT_FAMILY || 'Segoe UI, sans-serif');
    if(typeof chartStyle.prepareSvg === 'function'){
      chartStyle.prepareSvg(svg, { scopeId: 'surface' });
    }
    const doc = svg.ownerDocument || global.document;
    // Ensure <defs> exists for gradients/etc
    let defs = svg.querySelector('defs');
    if(!defs){
      defs = doc.createElementNS(NS, 'defs');
      svg.insertBefore(defs, svg.firstChild || null);
    }
    // Reuse or create stable layer groups to avoid removing/recreating every draw
    let backgroundLayer = svg.querySelector('g.surface-layer-background');
    if(!backgroundLayer){
      backgroundLayer = doc.createElementNS(NS, 'g');
      backgroundLayer.setAttribute('class', 'surface-layer surface-layer-background');
      svg.appendChild(backgroundLayer);
    }
    let geometryLayer = svg.querySelector('g.surface-layer-geometry');
    if(!geometryLayer){
      geometryLayer = doc.createElementNS(NS, 'g');
      geometryLayer.setAttribute('class', 'surface-layer surface-layer-geometry');
      svg.appendChild(geometryLayer);
    }
    let frontLayer = svg.querySelector('g.surface-layer-foreground');
    if(!frontLayer){
      frontLayer = doc.createElementNS(NS, 'g');
      frontLayer.setAttribute('class', 'surface-layer surface-layer-foreground');
      svg.appendChild(frontLayer);
    }
    let axisLayer = svg.querySelector('g.surface-layer-axes');
    if(!axisLayer){
      axisLayer = doc.createElementNS(NS, 'g');
      axisLayer.setAttribute('class', 'surface-layer surface-layer-axes');
      svg.appendChild(axisLayer);
    }
    let legendLayer = svg.querySelector('g.surface-layer-legend');
    if(!legendLayer){
      legendLayer = doc.createElementNS(NS, 'g');
      legendLayer.setAttribute('class', 'surface-layer surface-layer-legend');
      svg.appendChild(legendLayer);
    }else if(legendLayer !== svg.lastElementChild){
      // Keep the legend above the rotating geometry and axes without coupling
      // its lifecycle to the axis layer rebuilt by the lightweight renderer.
      svg.appendChild(legendLayer);
    }
    ensureSurfaceGeometryPoolsSynced('draw-start', drawSession, svg);
    const fontSizeLabel = state.controls.fontSizeVal;
    const fontInfo = chartStyle.prepareScaledFontSize({ rawSize: state.settings.fontSize, width, height, zoomScale: 1, svgBox, input: state.controls.fontSize });
    const fs = fontInfo.scaledPx || state.settings.fontSize;
    const surfaceFontStyles = exportFontStyles('surface');
    const resolveSurfaceScopedFontSize = (role, fallbackPx, collection = null) => {
      const fallback = Number.isFinite(Number(fallbackPx)) && Number(fallbackPx) > 0 ? Number(fallbackPx) : fs;
      if(!chartStyle || typeof chartStyle.resolveScopedLabelMeasureFont !== 'function'){
        return fallback;
      }
      const profile = chartStyle.resolveScopedLabelMeasureFont({
        styles: surfaceFontStyles,
        collection,
        role,
        fallbackPx: fallback
      });
      const size = Number(profile?.fontSizePx);
      return Number.isFinite(size) && size > 0 ? size : fallback;
    };
    const surface3dTickFontSize = Math.max(
      resolveSurfaceScopedFontSize('xTick', fs),
      resolveSurfaceScopedFontSize('yTick', fs),
      resolveSurfaceScopedFontSize('zTick', fs)
    );
    const surfaceLegendTickFontSize = resolveSurfaceScopedFontSize(null, fs * 0.75, 'scale');
    const axisStrokeWidthBase = getAxisStrokeWidthBase();
    const axisStrokeWidth = typeof chartStyle.scaleStrokeWidth === 'function'
      ? chartStyle.scaleStrokeWidth(axisStrokeWidthBase, fontInfo.scaleInfo, { context: 'surface-axis', min: 0, exact: true })
      : axisStrokeWidthBase;
    const gridStyleBase = getGridStyle(axisStrokeWidthBase);
    const gridStrokeStyle = Object.assign({}, gridStyleBase, {
      thickness: typeof chartStyle.scaleStrokeWidth === 'function'
        ? chartStyle.scaleStrokeWidth(gridStyleBase.thickness, fontInfo.scaleInfo, { context: 'surface-grid', min: 0 })
        : gridStyleBase.thickness
    });
    const gridDash = (gridControls && typeof gridControls.patternToDasharray === 'function')
      ? gridControls.patternToDasharray(gridStrokeStyle.pattern, gridStrokeStyle.thickness)
      : null;
    const gridOpacity = (gridControls && typeof gridControls.transparencyToOpacity === 'function')
      ? gridControls.transparencyToOpacity(gridStrokeStyle.transparency)
      : Math.max(0, Math.min(1, 1 - (Number(gridStrokeStyle.transparency || 0) / 100)));
    const surfaceSettings = drawSession
      ? (drawSession.state?.settings || {})
      : (state.settings || {});
    const surfaceThemeState = Shared.colorSchemes?.resolveThemeState?.('surface', {
      config: surfaceSettings
    }) || null;
    const surfaceThemeDark = surfaceThemeState
      ? surfaceThemeState.isDark === true
      : isSurfaceDarkTheme(surfaceSettings);
    const surfaceTextColor = normalizeSurfaceThemeColor(
      surfaceSettings.textColor,
      surfaceThemeState?.textColor || (surfaceThemeDark ? '#f2f2f2' : (chartStyle.TEXT_COLOR || '#1f2a3d'))
    );
    const surfaceBackgroundColor = normalizeSurfaceThemeColor(
      surfaceSettings.backgroundColor,
      surfaceThemeState?.background || (surfaceThemeDark ? '#000000' : '#ffffff')
    );
    const surfaceGeometryStroke = surfaceThemeDark
      ? normalizeSurfaceThemeColor(surfaceSettings.axisColor, '#d1d5db')
      : 'rgba(0,0,0,0.25)';
    const surfaceGeometryStrokeOpacity = surfaceThemeDark ? 0.65 : 1;
    const ramp = surfaceSettings.colorRamp;
    const scale = ramp?.version === 1
      ? Shared.quantitativeRamp.compileStyle({ min: parsed.stats.zMin, max: parsed.stats.zMax }, ramp)
      : null;
    const canShowLegend = Number.isFinite(parsed.stats.zMin)
      && Number.isFinite(parsed.stats.zMax)
      && (scale || parsed.stats.zMin !== parsed.stats.zMax);
    const legendVisible = canShowLegend && state.settings.showLegend !== false;
    // Keep the plotted surface geometry independent of legend visibility. The
    // legend sits outside the canonical plot and only extends the SVG viewport.
    const margin = resolveSurfacePlotMargins({
      width,
      height,
      fontSize: fs,
      showLegend: false
    });
    const legendShiftX = 0;
    let plotWidth = Math.max(40, width - margin.left - margin.right);
    let plotHeight = Math.max(40, height - margin.top - margin.bottom);
    const ranges = {
      x: ensureAxisRange(parsed.ranges?.x),
      y: ensureAxisRange(parsed.ranges?.y),
      z: ensureAxisRange(parsed.ranges?.z)
    };
    const rotatePoint = typeof plot3d.rotatePoint === 'function'
      ? (pt) => plot3d.rotatePoint(pt, state.rotation)
      : (pt) => ({ x: pt.x, y: pt.y, z: pt.z });
    const corners = [
      { x: ranges.x.min, y: ranges.y.min, z: ranges.z.min },
      { x: ranges.x.max, y: ranges.y.min, z: ranges.z.min },
      { x: ranges.x.min, y: ranges.y.max, z: ranges.z.min },
      { x: ranges.x.max, y: ranges.y.max, z: ranges.z.min },
      { x: ranges.x.min, y: ranges.y.min, z: ranges.z.max },
      { x: ranges.x.max, y: ranges.y.min, z: ranges.z.max },
      { x: ranges.x.min, y: ranges.y.max, z: ranges.z.max },
      { x: ranges.x.max, y: ranges.y.max, z: ranges.z.max }
    ];
    const rotatedCorners = corners.map(rotatePoint);
    const rotatedPoints = parsed.points.map(rotatePoint);
    let projector = null;
    if(typeof plot3d.createProjector === 'function'){
      projector = plot3d.createProjector({
        rotatedPoints: rotatedPoints.concat(rotatedCorners),
        rotatedCorners,
        width,
        height,
        margin,
        shiftX: legendShiftX
      });
    } else {
      projector = {
        project(pt){
          return {
            x: margin.left + ((pt.x - ranges.x.min) / (ranges.x.max - ranges.x.min || 1)) * plotWidth,
            y: margin.top + plotHeight - ((pt.y - ranges.y.min) / (ranges.y.max - ranges.y.min || 1)) * plotHeight,
            depth: pt.z
          };
        }
      };
    }
    let projectRotated = (rot) => projector.project(rot);
    bindSurface3dRotationControls(svg, 'surface-plot', drawSession);
    const tickTargetX = Math.max(3, typeof chartStyle.estimateTickCount === 'function'
      ? chartStyle.estimateTickCount(plotWidth, { axis: 'x', fallback: 6 })
      : 6);
    const tickTargetY = Math.max(3, typeof chartStyle.estimateTickCount === 'function'
      ? chartStyle.estimateTickCount(plotHeight, { axis: 'y', fallback: 6 })
      : 6);
    const tickTargetZ = Math.max(3, typeof chartStyle.estimateTickCount === 'function'
      ? chartStyle.estimateTickCount(Math.max(plotWidth, plotHeight), { axis: 'z', fallback: 6 })
      : 6);
    const scaleX = niceScale(ranges.x.min, ranges.x.max, tickTargetX);
    const scaleY = niceScale(ranges.y.min, ranges.y.max, tickTargetY);
    const scaleZ = niceScale(ranges.z.min, ranges.z.max, tickTargetZ);
    const clampTicks = (ticks, range) => ticks.filter(value => value >= range.min - 1e-9 && value <= range.max + 1e-9);
    const ensureMinTicks = (ticks, range, count = 3) => {
      if(ticks.length >= count){
        return ticks;
      }
      const span = range.max - range.min;
      if(!Number.isFinite(span) || span === 0){
        return ticks;
      }
      const step = span / (count - 1);
      const fallback = [];
      for(let i = 0; i < count; i += 1){
        fallback.push(Number((range.min + step * i).toFixed(6)));
      }
      return fallback;
    };
    const axisTicks = {
      x: ensureMinTicks(clampTicks(scaleX.ticks, ranges.x), ranges.x),
      y: ensureMinTicks(clampTicks(scaleY.ticks, ranges.y), ranges.y),
      z: ensureMinTicks(clampTicks(scaleZ.ticks, ranges.z), ranges.z)
    };
    const surfaceAxisLabels = { x: state.labels.x, y: state.labels.y, z: state.labels.z };
    const surface3dTitleBlocks = {
      graphTitle: chartStyle.resolveTitleBlockLayout({ text: state.labels.title, role: 'graphTitle', styles: surfaceFontStyles, fallbackPx: fs }),
      xTitle: chartStyle.resolveTitleBlockLayout({ text: state.labels.x, role: 'xTitle', styles: surfaceFontStyles, fallbackPx: fs }),
      yTitle: chartStyle.resolveTitleBlockLayout({ text: state.labels.y, role: 'yTitle', styles: surfaceFontStyles, fallbackPx: fs }),
      zTitle: chartStyle.resolveTitleBlockLayout({ text: state.labels.z, role: 'zTitle', styles: surfaceFontStyles, fallbackPx: fs })
    };
    const surface3dSafeViewport = typeof plot3d.resolveRotationSafeViewport === 'function'
      ? plot3d.resolveRotationSafeViewport({
          width,
          height,
          margin,
          axisLabels: surfaceAxisLabels,
          axisTicks,
          fontSize: fs,
          tickFontSize: surface3dTickFontSize,
          axisStrokeWidth,
          titleBlocks: surface3dTitleBlocks,
          chartStyle,
          rotationLimits: plot3d.DEFAULT_ROTATION_LIMITS
        })
      : { minX: 0, minY: 0, maxX: width, maxY: height, left: 0, top: 0, right: 0, bottom: 0, width, height };
    if(typeof plot3d.resolveRotationSafeMargin === 'function'){
      Object.assign(margin, plot3d.resolveRotationSafeMargin({ margin, safeViewport: surface3dSafeViewport }));
    }
    const surface3dTitleFrame = typeof plot3d.resolveTitleFrame === 'function'
      ? plot3d.resolveTitleFrame({ width, height, margin, titleBlocks: surface3dTitleBlocks, fontSize: fs })
      : { width, height, margin: { ...margin }, plotWidth: width - margin.left - margin.right, plotHeight: height - margin.top - margin.bottom, titleExtensions: { graphTitle: 0, axisTitles: { x: 0, y: 0, z: 0 }, right: 0, bottom: 0 } };
    const surface3dTitleExtensions = surface3dTitleFrame.titleExtensions;
    Object.assign(margin, surface3dTitleFrame.margin);
    const surface3dFrameWidth = surface3dTitleFrame.width;
    const surface3dFrameHeight = surface3dTitleFrame.height;
    plotWidth = Math.max(40, surface3dTitleFrame.plotWidth);
    plotHeight = Math.max(40, surface3dTitleFrame.plotHeight);
    projector = typeof plot3d.createProjector === 'function'
      ? plot3d.createProjector({
          rotatedPoints: rotatedPoints.concat(rotatedCorners),
          rotatedCorners,
          width: surface3dFrameWidth,
          height: surface3dFrameHeight,
          margin,
          shiftX: legendShiftX
        })
      : projector;
    projectRotated = rot => projector.project(rot);
    // Reserve and render the scale against the same canonical graph frame;
    // multiline title extensions are separate viewport space.
    const surfaceLegendOptions = {
      width,
      height,
      graphWidth: surface3dFrameWidth,
      margin,
      fontSize: fs,
      legendFontSize: surfaceLegendTickFontSize,
      drawableFrame
    };
    const surfaceLegendViewportExtension = (() => {
      if(!legendVisible){
        return 0;
      }
      const metrics = resolveSurfaceLegendMetrics(surfaceLegendOptions);
      const labels = resolveSurfaceLegendTicks(parsed.stats.zMin, parsed.stats.zMax, scale)
        .map(tick => tick.label);
      const font = typeof chartStyle.makeFont === 'function'
        ? chartStyle.makeFont(surfaceLegendTickFontSize)
        : `${surfaceLegendTickFontSize}px Arial, Helvetica, sans-serif`;
      const maxLabelWidth = labels.reduce((max, label) => {
        const measured = typeof chartStyle.measureText === 'function'
          ? Number(chartStyle.measureText(label, font))
          : String(label).length * surfaceLegendTickFontSize * 0.6;
        return Number.isFinite(measured) ? Math.max(max, measured) : max;
      }, 0);
      const legendContentWidth = metrics.barWidth
        + metrics.tickLength
        + metrics.tickLabelGap
        + maxLabelWidth
        + metrics.strokeWidth
        + 2;
      return metrics.legendRightPad + legendContentWidth + 2;
    })();
    const surfaceViewportWidth = surface3dFrameWidth + surfaceLegendViewportExtension;
    const surface3dViewportProjection = typeof chartStyle.stagePlot3dViewport === 'function'
      ? chartStyle.stagePlot3dViewport({
          svgBox,
          plot: svg.parentElement,
          svg,
          baseWidth: width,
          baseHeight: height,
          canonicalWidth: surface3dFrameWidth,
          canonicalHeight: surface3dFrameHeight,
          legendWidth: surfaceLegendViewportExtension,
          safeViewport: surface3dSafeViewport
        })
      : null;
    const surface3dViewport = { minX: 0, minY: 0, width: surfaceViewportWidth, height: surface3dFrameHeight };
    const colorFor = scale?.colorForValue || colorScaleFactory(parsed.stats.zMin, parsed.stats.zMax, ramp);
    const effectiveMode = (state.settings.interpolation === 'grid' && parsed.faces.length)
      ? 'grid'
      : (parsed.faces.length ? state.settings.interpolation : 'scatter');
    svg.setAttribute('data-surface-render-mode', effectiveMode);
    const shouldRenderFaces = parsed.faces.length && effectiveMode === 'grid';
    const shouldRenderPoints = state.settings.showPoints || effectiveMode !== 'grid';
    const rotationSession = drawSession;
    const rotationModel = buildSurfaceRotationModel({
      meshKey: parsed.meshKey,
      meshStats: parsed.stats,
      points: parsed.points,
      faces: parsed.faces,
      corners,
      ranges,
      width: surface3dFrameWidth,
      height: surface3dFrameHeight,
      margin,
      legendShiftX,
      axisTicks,
      labels: { x: state.labels.x, y: state.labels.y, z: state.labels.z },
      fontSize: fs,
      tickFontSize: surface3dTickFontSize,
      axisStrokeWidth,
      showGrid: state.settings.showGrid,
      showFrame: state.settings.showFrame,
      axisColor: state.settings.axisColor,
      textColor: surfaceTextColor,
      themeDark: surfaceThemeDark,
      gridColor: gridStrokeStyle.color,
      gridDash: gridDash || null,
      gridOpacity,
      gridStrokeWidth: gridStrokeStyle.thickness,
      zMin: parsed.stats.zMin,
      zMax: parsed.stats.zMax,
      colorRamp: ramp,
      shouldRenderFaces,
      shouldRenderPoints
    });
    const ownedRotationModel = setSurfaceRotationModel(rotationSession, rotationModel);
    bindSurfaceRotationRenderer(rotationSession, svg, ownedRotationModel, colorFor);
    if(typeof plot3d.renderAxesAndGrid === 'function'){
      // Clear previous render output from axis and background layers to avoid
      // accumulation when renderers append new nodes each draw (e.g., on rotate).
      try{ while(axisLayer.firstChild){ axisLayer.removeChild(axisLayer.firstChild); } }catch(e){}
      try{ while(backgroundLayer.firstChild){ backgroundLayer.removeChild(backgroundLayer.firstChild); } }catch(e){}
      try{ while(frontLayer.firstChild){ frontLayer.removeChild(frontLayer.firstChild); } }catch(e){}
      if(svg.style){
        if(surfaceThemeDark){
          svg.style.backgroundColor = surfaceBackgroundColor;
        }else{
          svg.style.removeProperty('background-color');
        }
      }
      if(surfaceThemeDark){
        svg.setAttribute('data-color-scheme-bg-color', surfaceBackgroundColor);
      }else{
        svg.removeAttribute('data-color-scheme-bg-color');
      }
      plot3d.renderAxesAndGrid({
        svg: axisLayer,
        project: projectRotated,
        rotatePoint,
        axisRanges: ranges,
        axisTicks,
        axisLabels: { x: state.labels.x, y: state.labels.y, z: state.labels.z },
        fontSize: fs,
        tickFontSize: surface3dTickFontSize,
        axisStrokeWidth,
        chartStyle,
        showGrid: state.settings.showGrid,
        showFrame: state.settings.showFrame,
        showPanes: state.settings.showFrame,
        axisColor: state.settings.axisColor,
        frameColor: state.settings.axisColor,
        tickTextColor: surfaceTextColor,
        axisLabelColor: surfaceTextColor,
        paneFill: surfaceThemeDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.03)',
        paneOpacityRange: surfaceThemeDark ? { min: 0.10, max: 0.22 } : { min: 0.01, max: 0.05 },
        gridColor: gridStrokeStyle.color,
        gridDash: gridDash || undefined,
        gridOpacity,
        gridStrokeWidth: gridStrokeStyle.thickness,
        gridOutlineColors: { primary: gridStrokeStyle.color, secondary: gridStrokeStyle.color },
        debugLabel: 'surface-axes',
        paneTarget: backgroundLayer,
        gridTarget: backgroundLayer,
        backFrameTarget: backgroundLayer,
        backAxisTarget: backgroundLayer,
        frontFrameTarget: frontLayer,
        axisTarget: axisLayer,
        labelTarget: axisLayer,
        onAxisTickLabel: markSurface3dAxisTickLabel,
        onAxisLabel: (node, axisKey) => bindSurface3dAxisLabelEditor(node, axisKey, drawSession)
      });
    }
    const axisLabelBounds = [];
    if(axisLayer && typeof axisLayer.querySelectorAll === 'function'){
      const axisNodes = axisLayer.querySelectorAll('[data-axis-label]');
      for(let idx = 0; idx < axisNodes.length; idx += 1){
        const node = axisNodes[idx];
        if(!node || typeof node.getBBox !== 'function'){ continue; }
        try {
          const bbox = node.getBBox();
          const valid = Number.isFinite(bbox?.x) && Number.isFinite(bbox?.y)
            && Number.isFinite(bbox?.width) && Number.isFinite(bbox?.height);
          if(!valid){ continue; }
          axisLabelBounds.push({
            x: bbox.x,
            y: bbox.y,
            width: bbox.width,
            height: bbox.height
          });
        } catch(err){
          debugLog('Debug: surface axis label bbox error', {
            message: err?.message || String(err)
          });
        }
      }
    }
    if(shouldRenderFaces){
      let faceGroup = geometryLayer.querySelector('g.surface-faces');
      if(!faceGroup){
        faceGroup = doc.createElementNS(NS, 'g');
        faceGroup.setAttribute('class', 'surface-faces');
        geometryLayer.appendChild(faceGroup);
      }
      const projectedFaces = parsed.faces.map(face => {
        const rotated = face.indices
          ? face.indices.map(index => rotatedPoints[index])
          : face.vertices.map(rotatePoint);
        const projected = rotated.map(projectRotated);
        const depth = rotated.reduce((sum, value) => sum + value.z, 0) / rotated.length;
        return { projected, depth, value: face.value };
      }).sort((a, b) => a.depth - b.depth);
      state._facePoolUsed = 0;
      for(let faceIndex = 0; faceIndex < projectedFaces.length; faceIndex += 1){
        const face = projectedFaces[faceIndex];
        let polygon = state._facePool[state._facePoolUsed];
        if(!polygon){
          polygon = doc.createElementNS(NS, 'polygon');
          polygon.setAttribute('class', 'surface-face');
          state._facePool.push(polygon);
        }
        polygon.setAttribute('points', face.projected.map(pt => `${pt.x.toFixed(2)},${pt.y.toFixed(2)}`).join(' '));
        polygon.setAttribute('fill', colorFor(face.value));
        polygon.setAttribute('fill-opacity', 0.95);
        polygon.setAttribute('stroke', surfaceGeometryStroke);
        polygon.setAttribute('stroke-opacity', String(surfaceGeometryStrokeOpacity));
        polygon.setAttribute('stroke-width', Math.max(axisStrokeWidth * 0.6, 0.6));
        faceGroup.appendChild(polygon);
        polygon.style.display = '';
        state._facePoolUsed += 1;
        if(options?.reason !== 'resize' && faceIndex > 0 && faceIndex % 512 === 0 && !(await checkpoint('render-faces'))){
          return false;
        }
      }
      // hide any unused polygons but keep in pool
      for(let i = state._facePoolUsed; i < state._facePool.length; i += 1){
        const extra = state._facePool[i];
        try{ if(extra && extra.style){ extra.style.display = 'none'; } }catch(e){}
      }
      if(faceGroup.style.display !== ''){
        faceGroup.style.display = '';
      }
    } else {
      const faceGroup = geometryLayer.querySelector('g.surface-faces');
      if(faceGroup){
        faceGroup.style.display = 'none';
      }
    }
    if(shouldRenderPoints){
      let pointGroup = geometryLayer.querySelector('g.surface-points');
      if(!pointGroup){
        pointGroup = doc.createElementNS(NS, 'g');
        pointGroup.setAttribute('class', 'surface-points');
        geometryLayer.appendChild(pointGroup);
      }
      const projectedPoints = parsed.points.map(point => {
        const rotated = rotatePoint(point);
        const projected = projectRotated(rotated);
        return { x: projected.x, y: projected.y, depth: rotated.z, value: point.z };
      }).sort((a, b) => a.depth - b.depth);
      const radius = Math.max(2.5, Math.min(6, Math.sqrt(Math.max(plotWidth * plotHeight / Math.max(projectedPoints.length * 45, 1), 4))));
      state._pointPoolUsed = 0;
      for(let pointIndex = 0; pointIndex < projectedPoints.length; pointIndex += 1){
        const entry = projectedPoints[pointIndex];
        let circle = state._pointPool[state._pointPoolUsed];
        if(!circle){
          circle = doc.createElementNS(NS, 'circle');
          circle.setAttribute('class', 'surface-point');
          state._pointPool.push(circle);
        }
        circle.setAttribute('cx', entry.x);
        circle.setAttribute('cy', entry.y);
        circle.setAttribute('r', radius);
        circle.setAttribute('fill', colorFor(entry.value));
        circle.setAttribute('stroke', surfaceGeometryStroke);
        circle.setAttribute('stroke-opacity', String(surfaceGeometryStrokeOpacity));
        circle.setAttribute('stroke-width', Math.max(axisStrokeWidth * 0.4, 0.4));
        circle.setAttribute('opacity', effectiveMode === 'grid' ? 0.78 : 0.95);
        pointGroup.appendChild(circle);
        circle.style.display = '';
        state._pointPoolUsed += 1;
        if(options?.reason !== 'resize' && pointIndex > 0 && pointIndex % 512 === 0 && !(await checkpoint('render-points'))){
          return false;
        }
      }
      for(let i = state._pointPoolUsed; i < state._pointPool.length; i += 1){
        const extra = state._pointPool[i];
        try{ if(extra && extra.style){ extra.style.display = 'none'; } }catch(e){}
      }
      if(pointGroup.style.display !== ''){
        pointGroup.style.display = '';
      }
    } else {
      const pointGroup = geometryLayer.querySelector('g.surface-points');
      if(pointGroup){
        pointGroup.style.display = 'none';
      }
    }
    let title = svg.querySelector('text[data-graph-title]');
    const titleBaselineTop = margin.top - surface3dTitleExtensions.graphTitle;
    const titleBaseY = Math.max(fs, titleBaselineTop * 0.55);
    const titleBaseX = margin.left + plotWidth / 2;
    const titlePos = state.labelPositions?.title;
    const titleIsDistance = Shared.cartesianAxisPresentation?.isTitleDistance?.(titlePos) === true;
    const hasTitlePos = (Number.isFinite(titlePos?.x) && Number.isFinite(titlePos?.y)) || titleIsDistance;
    if(!title){
      title = doc.createElementNS(NS, 'text');
      
      // Convert relative positions to absolute if needed
      let absoluteTitleX = titleBaseX;
      let absoluteTitleY = titleBaseY;
      if (titlePos) {
        if (titlePos.relX !== undefined && titlePos.relY !== undefined) {
          // Use relative positioning
          absoluteTitleX = margin.left + titlePos.relX * plotWidth;
          absoluteTitleY = titleBaselineTop + titlePos.relY * plotHeight;
        } else if (titlePos.x !== undefined && titlePos.y !== undefined) {
          // Use absolute positioning (backward compatibility)
          absoluteTitleX = titlePos.x;
          absoluteTitleY = titlePos.y;
        }
      }
      
      title.setAttribute('x', absoluteTitleX);
      title.setAttribute('y', absoluteTitleY);
      title.setAttribute('text-anchor', 'middle');
      title.setAttribute('font-size', fs);
      title.setAttribute('fill', surfaceTextColor);
      title.textContent = state.labels.title;
      markFontEditable(title, 'graphTitle', 'graphTitle');
      if(String(state.labels.title || '').includes('\n')){
        Shared.fontControls?.setTitleText?.(title, state.labels.title);
      }
      bindSurfaceTitleInlineInteraction(title, drawSession);
      if(typeof plot3d.applyLegendPointerGuards === 'function'){
        plot3d.applyLegendPointerGuards(title, { label: 'surface-title' });
      }
      title.setAttribute('data-graph-title', '1');
      svg.appendChild(title);
      if(titleIsDistance) Shared.cartesianAxisPresentation?.positionTitle?.(title, 'title', titlePos, { x: margin.left, y: titleBaselineTop, width: plotWidth, height: plotHeight }, 0);
      if(typeof Shared.enableLabelDrag === 'function'){
        Shared.enableLabelDrag(title, svg, {
          positionMetrics: {
            xOrigin: margin.left,
            xScale: plotWidth,
            yOrigin: titleBaselineTop,
            yScale: plotHeight
          },
          onDragEnd: pos => {
            // Store both absolute and relative positions
            const relX = (pos.x - margin.left) / plotWidth;
            const relY = (pos.y - titleBaselineTop) / plotHeight;
            patchSurfaceLabelPosition(drawSession, 'title', { 
              x: pos.x, 
              y: pos.y,
              relX: relX, 
              relY: relY 
            }, { reason: 'surface-title-position' });
            debugLog('Debug: surface title position saved', { absolute: pos, relative: { relX, relY } });
          }
        });
      }
    } else {
      // update position/size and text only
      
      // Convert relative positions to absolute if needed for update
      let absoluteTitleX = titleBaseX;
      let absoluteTitleY = titleBaseY;
      if (titlePos) {
        if (titlePos.relX !== undefined && titlePos.relY !== undefined) {
          // Use relative positioning
          absoluteTitleX = margin.left + titlePos.relX * plotWidth;
          absoluteTitleY = titleBaselineTop + titlePos.relY * plotHeight;
        } else if (titlePos.x !== undefined && titlePos.y !== undefined) {
          // Use absolute positioning (backward compatibility)
          absoluteTitleX = titlePos.x;
          absoluteTitleY = titlePos.y;
        }
      }
      
      try{ title.setAttribute('x', absoluteTitleX); }catch(e){}
      try{ title.setAttribute('y', absoluteTitleY); }catch(e){}
      try{ title.setAttribute('font-size', fs); }catch(e){}
      try{ title.setAttribute('fill', surfaceTextColor); }catch(e){}
      if(title.textContent !== state.labels.title){ title.textContent = state.labels.title; }
      applySavedFontStyle(title);
      if(titleIsDistance) Shared.cartesianAxisPresentation?.positionTitle?.(title, 'title', titlePos, { x: margin.left, y: titleBaselineTop, width: plotWidth, height: plotHeight }, 0);
      if(String(state.labels.title || '').includes('\n')){
        Shared.fontControls?.setTitleText?.(title, state.labels.title);
      }
    }
    if(!hasTitlePos && !String(state.labels.title || '').includes('\n') && axisLabelBounds.length && typeof title.getBBox === 'function'){
      try {
        const padding = Math.max(fs * 0.45, 10);
        const minAxisTop = axisLabelBounds.reduce((min, bounds) => (
          Number.isFinite(bounds?.y) ? Math.min(min, bounds.y) : min
        ), Number.POSITIVE_INFINITY);
        if(Number.isFinite(minAxisTop)){
          let titleBox = title.getBBox();
          const desiredBottom = minAxisTop - padding;
          if(Number.isFinite(desiredBottom)){
            const currentBottom = titleBox.y + titleBox.height;
            if(currentBottom > desiredBottom){
              const baseY = Number(title.getAttribute('y')) || titleBaseY;
              const shift = desiredBottom - currentBottom;
              const minTitleY = Math.max(fs * 0.5, 0);
              const nextY = Math.max(minTitleY, baseY + shift);
              title.setAttribute('y', nextY);
              titleBox = title.getBBox();
              const adjustedBottom = titleBox.y + titleBox.height;
              if(adjustedBottom > desiredBottom){
                const correction = desiredBottom - adjustedBottom;
                const correctedY = Math.max(minTitleY, nextY + correction);
                if(correctedY !== nextY){
                  title.setAttribute('y', correctedY);
                  titleBox = title.getBBox();
                }
              }
              debugLog('Debug: surface title vertical adjusted', {
                previousY: baseY,
                adjustedY: Number(title.getAttribute('y')) || baseY,
                desiredBottom,
                padding,
                minAxisTop
              });
            }
          }
        }
      } catch(err){
        debugLog('Debug: surface title bbox adjust error', {
          message: err?.message || String(err)
        });
      }
    }
    if(legendVisible){
      const legendPosition = state.labelPositions.legend || null;
      renderLegend(svg, {
        ...surfaceLegendOptions,
        min: parsed.stats.zMin,
        max: parsed.stats.zMax,
        colorRamp: ramp, scale,
        layer: legendLayer,
        textColor: surfaceTextColor,
        themeState: surfaceThemeState,
        position: legendPosition,
        ownerSession: drawSession
      });
    }else{
      removeLegend(svg);
    }
    registerSurfaceGridControlTarget(svg, { fallbackThickness: axisStrokeWidthBase });
    const rotationViewport = options?.reason === 'rotation'
      ? drawSession?.timers?.rotationViewport || null
      : null;
    if(!applySurfaceRotationViewport(svg, rotationViewport)){
      ensureSurfaceGraphViewport(svg, {
        padding: Math.max(fs, 18),
        debugLabel: 'surface-3d-graph',
      baseViewport: surface3dViewport,
        fitContent: false
      });
    }
    surface3dViewportProjection?.commit?.();
    chartStyle.publishPreparedFontSize(fontInfo, fontSizeLabel);
    updateStats(parsed.stats, { scheduleFigureSummary: false });
    state.layout?.syncPanels?.({ skipSchedule: true });
    const summaryProjectionHandled = renderSurfaceFigureSummary(
      drawSession?.tabId || getSurfaceProjectionTabId() || null,
      options?.reason || 'surface-draw-summary'
    ) === true;
    syncSurfaceAutoDrawNoticeWidth('draw');
    captureSurfaceSessionStateFromActive(projectedSurfaceSession, { reason: 'surface-draw-complete' });
    debugLog('Debug: surface draw complete', {
      mode: effectiveMode,
      points: parsed.points.length,
      faces: parsed.faces.length
    });
    return { completed:true, summaryProjectionHandled };
  }

  surface.draw = function drawSurfacePublic(options = {}){
    const normalizedOptions = sanitizeSurfaceDrawOptions(options, {
      tabId: options?.tabId || getSurfaceProjectionTabId() || null,
      reason: options?.reason || 'surface-draw'
    });
    const nextReason = normalizedOptions.reason || 'surface-draw';
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('surface', { ...(normalizedOptions || {}), tabId: normalizedOptions?.tabId || getSurfaceProjectionTabId() || null, reason: nextReason })){
      debugLog('Debug: surface draw suppressed by lifecycle', { reason: nextReason, tabId: options?.tabId || getSurfaceProjectionTabId() || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'surface', tabId: options?.tabId || getSurfaceProjectionTabId() || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'surface.draw' } });
      return;
    }
    Shared.componentLifecycle?.emitLifecycleEvent?.({
      componentKey: 'surface',
      tabId: normalizedOptions?.tabId || getSurfaceProjectionTabId() || null,
      action: 'draw-executed',
      reason: nextReason,
      details: {
        source: 'surface.draw',
        renderImpact: resolveSurfaceRenderImpact(normalizedOptions),
        viewOnly: isSurfacePresentationDraw(normalizedOptions)
      }
    });
    const drawSession = getSurfaceSessionForDrawOptions(normalizedOptions, { reason: nextReason });
    if(drawSession && !isSurfaceSessionActive(drawSession)){
      drawSession.state.drawPending = true;
      drawSession.updatedAt = Date.now();
      return;
    }
    void runSurfaceDrawCycle({
      ...normalizedOptions,
      tabId: drawSession?.tabId || normalizedOptions?.tabId || undefined,
      reason: nextReason
    });
  };
  surface.cancelCurrentDraw = function cancelCurrentDraw(meta = {}){
    const tabId = meta?.tabId || getSurfaceProjectionTabId() || null;
    const session = getSurfaceSession(tabId, { ...(meta || {}), tabId, reason: 'surface-draw-cancel-session' }, { create: false });
    resetSurfaceRotationFrameState(session);
    try{ surface.__asyncScope?.cancelAllForTab?.(tabId, meta?.reason || 'surface-draw-cancel'); }catch(_err){}
    resolveSurfaceOverlay(meta?.reason || 'cancelled', { tabId });
    Shared.componentLifecycle?.emitLifecycleEvent?.({
      componentKey: 'surface',
      tabId,
      action: 'draw-cancelled',
      reason: meta?.reason || 'surface-draw-cancel'
    });
    return true;
  };

  function initNotes(){
    const stack = querySurfaceRoot('#surfaceGraphPanel .surface-plot-stack')
      || querySurfaceRoot('#surfaceGraphPanel .diagram-area');
    if(!stack){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        console.debug('Debug: surface notes mount skipped (missing stack)');
      }
      return;
    }
    notesState.control = Shared.componentLifecycle?.ensureOwnedNotesControl?.({
      componentKey: 'surface',
      ownerTabId: getSurfaceProjectionTabId() || null,
      container: stack,
      notesState,
      control: notesState.control,
      id: 'surface-notes',
      scopeId: 'surface',
      fontKey: 'notes',
      canUseControl: canUseSurfaceNotesControl,
      unavailableMessage: 'surface notes helper unavailable',
      applyToControl: control => {
        control.setValue(notesState.text || '');
        control.setOpen(!!notesState.open);
      },
      onChange: value => {
        notesState.text = value == null ? '' : String(value);
        const session = getActiveSurfaceSessionForState();
        if(session){
          session.notes.text = notesState.text;
          session.state.notes = createDefaultSurfaceNotesState(notesState);
          session.updatedAt = Date.now();
        }
      },
      onToggle: open => {
        notesState.open = !!open;
        const session = getActiveSurfaceSessionForState();
        if(session){
          session.notes.open = notesState.open;
          session.state.notes = createDefaultSurfaceNotesState(notesState);
          session.updatedAt = Date.now();
        }
      }
    }) || notesState.control || null;
  }

  surface.init = function init(options = {}){
    const targetTabId = options?.tabId || getSurfaceProjectionTabId() || null;
    const targetRoot = options?.root || resolveSurfaceRoot(targetTabId || null) || null;
    const passiveInit = options?.skipInitialDraw === true
      || options?.suppressDraw === true
      || options?.suppressAutoDraw === true
      || options?.passiveControls === true
      || options?.restoreRenderCache === true
      || options?.restoreTransaction === true;
    if(surface.ready && (!targetTabId || surface.__boundTabId === targetTabId) && (!targetRoot || state.root === targetRoot)){
      bindSurfaceSessionForTab(targetTabId || null, { root: targetRoot || state.root || null, reason: options?.reason || 'surface-init-same-tab' }, { apply: false });
      syncSurfaceSessionRefsFromActive();
      syncSurfaceSessionManagersFromActive();
      debugLog('Debug: surface.init skipped', { reason: 'ready', tabId: getSurfaceProjectionTabId() || null });
      return;
    }
    if(surface.ready){
      debugLog('Debug: surface.init rebinding', { previousTabId: getSurfaceProjectionTabId() || null, targetTabId, reason: options?.reason || 'init' });
      surface.ready = false;
    }
    surface.__boundTabId = targetTabId || null;
    state.root = targetRoot || resolveSurfaceRoot(targetTabId || null);
    bindSurfaceSessionForTab(targetTabId || null, { root: state.root || null, reason: options?.reason || 'surface-init' }, { apply: true, syncUi: false });
    cacheDom();
    state.scheduleDraw = () => {};
    if(state.renderButton){
      attachListener(state.renderButton, 'click', () => {
        debugLog('Debug: surface manual render button');
        const overlayReason = 'manual-render';
        markSurfaceOverlayPending(overlayReason);
        forceSurfaceOverlay(overlayReason, { message: 'Rendering surface plot...' });
        scheduleActiveSurfaceDraw({ force: true, renderImpact: 'analysis', reason: overlayReason });
      });
    }
    state.layout = componentLayout && typeof componentLayout.createStandardPanels === 'function'
      ? componentLayout.createStandardPanels({
        componentName: 'surface',
        tabId: targetTabId || undefined,
        root: state.root || undefined,
        reason: options?.reason || 'surface-init',
        selectors: {
          tablePanel: '#surfaceTablePanel',
          graphPanel: '#surfaceGraphPanel',
        panelResizer: '#surfacePanelResizer',
        hotWrapper: '#surfaceHotWrapper',
        hotContainer: '#surfaceHot',
        svgBox: () => querySurfaceRoot('#surfaceGraphPanel .svgbox'),
        resizeTarget: () => querySurfaceRoot('#surfaceGraphPanel .svgbox')
      },
        scheduleDraw: options => scheduleActiveSurfaceDraw(options && typeof options === 'object' ? options : {}),
        preserveGraphContent: false,
        panelSyncOptions: {
          disableAutoWidthClamp: true,
          lockGraphPanelWidth: false
        },
        onAfterSync: () => {
          syncSurfaceAutoDrawNoticeWidth('panel-sync');
          syncSurfaceAspectControls('panel-sync');
        },
        resizableBoxOptions: {
          onResize: phase => {
            const resizePhase = typeof phase === 'string' ? phase : '';
            debugLog('Debug: surface layout onResize schedule trigger', { phase: resizePhase || null });
            scheduleSurfaceNoticeWidth('resize');
            scheduleSurfaceViewRefresh('resize', {
              force: true,
              silentOverlay: true,
              resizePhase: resizePhase || null
            });
          }
        }
      })
      : null;
    if(state.layout && typeof state.layout.setScheduleDraw === 'function'){
      state.layout.setScheduleDraw(options => scheduleActiveSurfaceDraw(options && typeof options === 'object' ? options : {}));
    }
    if(state.layout && state.layout.elements && state.layout.elements.svgBox){
      state.svgBox = state.layout.elements.svgBox;
    }
    if(state.layout && typeof state.layout.syncPanels === 'function'){
      state.layout.syncPanels();
    }
    syncSurfaceAspectControls('init-layout');
    cacheDom();
    scheduleSurfaceNoticeWidth('init');
    initHot();
    initControls();
    ensureSurfaceLegendControlPlacement(projectedSurfaceSession);
    initNotes();
    applySurfaceSessionStateToActive(projectedSurfaceSession, { syncUi: true, restoreEmptyPayload: false });
    if(!surfaceAutoDrawManager && Shared.hot?.createAutoDrawManager){
      surfaceAutoDrawManager = Shared.hot.createAutoDrawManager({
        component: 'surface',
        state,
        thresholds: {
          rows: SURFACE_AUTO_DRAW_ROW_THRESHOLD,
          cols: SURFACE_AUTO_DRAW_COL_THRESHOLD,
          cells: SURFACE_AUTO_DRAW_CELL_THRESHOLD
        },
        getHot: () => state.hot,
        elements: {
          renderRow: () => state.renderRow,
          renderButton: () => state.renderButton,
          notice: () => state.autoDrawNotice
        },
        debugLog
      });
    }
    const scheduleSurfaceDrawBase = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(surface, 'surface', runSurfaceDrawCycle, { reason: 'surface-draw-frame' })
      : runSurfaceDrawCycle;
    const scheduleSurfaceDrawInstrumented = (opts) => {
      const sourceOpts = opts && typeof opts === 'object' ? opts : {};
      const overlayReason = sourceOpts.reason || (sourceOpts.force ? 'manual-render' : 'schedule');
      const ownerSession = getSurfaceSessionForDrawOptions(sourceOpts, { reason: overlayReason, create: false });
      const nextOpts = sanitizeSurfaceDrawOptions(sourceOpts, {
        tabId: ownerSession?.tabId || sourceOpts.tabId || getSurfaceProjectionTabId() || null,
        reason: overlayReason
      });
      if(ownerSession?.timers){
        ownerSession.timers.pendingDrawOptions = nextOpts;
        ownerSession.updatedAt = Date.now();
      }
      const suppressOverlay = nextOpts.silentOverlay === true
        || (isSurfacePresentationDraw(nextOpts) && nextOpts.forceOverlay !== true);
      if((nextOpts.force || nextOpts.forceOverlay) && !suppressOverlay){
        markSurfaceOverlayPending(overlayReason, { tabId: ownerSession?.tabId || nextOpts.tabId || null });
        forceSurfaceOverlay(overlayReason, { tabId: ownerSession?.tabId || nextOpts.tabId || null, message: 'Rendering surface plot...' });
      }else if(!suppressOverlay){
        queueSurfaceOverlay(overlayReason);
      }
      const runSchedule = () => scheduleSurfaceDrawBase(nextOpts);
      if(Shared.componentLifecycle?.runDrawWithOverlayPaintGate?.({
        component: surface,
        componentKey: 'surface',
        options: nextOpts,
        tabId: nextOpts.tabId || getSurfaceProjectionTabId() || null,
        reason: overlayReason,
        overlayController: surfaceOverlayController,
        delayForOverlay: !suppressOverlay,
        debugLog,
        run: runSchedule
      })){
        return;
      }
      runSchedule();
    };
    scheduleDrawSurfaceRaw = Shared.workspaceTabs?.createTabScopedScheduler
      ? Shared.workspaceTabs.createTabScopedScheduler({
          componentKey: 'surface',
          debugLabel: 'surface',
          getTabId: () => getSurfaceProjectionTabId() || null,
          scheduleRaw: scheduleSurfaceDrawInstrumented
        })
      : scheduleSurfaceDrawInstrumented;
    if(surfaceAutoDrawManager){
      surfaceAutoDrawManager.setScheduleRaw(scheduleDrawSurfaceRaw);
      surfaceAutoDrawManager.setElements({
        renderRow: state.renderRow,
        renderButton: state.renderButton,
        notice: state.autoDrawNotice
      });
      state.scheduleDraw = (opts) => surfaceAutoDrawManager.schedule(opts);
      surfaceAutoDrawManager.updateUi();
      // Recovery and passive activation already have owner-canonical data and
      // may restore a cached graph before the normal draw path runs. Threshold
      // evaluation must not turn that projection into an initialization draw.
      if(!passiveInit){
        surfaceAutoDrawManager.evaluateThresholds();
      }
      syncSurfaceAutoDrawNoticeWidth('auto-draw-init');
    }else{
      state.scheduleDraw = scheduleDrawSurfaceRaw;
    }
    if(state.layout && typeof state.layout.setScheduleDraw === 'function'){
      state.layout.setScheduleDraw(options => scheduleActiveSurfaceDraw(options && typeof options === 'object' ? options : {}));
    }
    ensureSurfaceFontEventListener();
    if(state.layout && typeof state.layout.syncPanels === 'function'){
      state.layout.syncPanels({ skipSchedule: passiveInit });
    }
    syncSurfaceAutoDrawNoticeWidth('panel-resync');
    updateAxisOptions();
    ensureEmptyPayloadTemplate();
    syncSurfaceSessionRefsFromActive();
    syncSurfaceSessionManagersFromActive();
    surface.__domSentinel = getSurfaceNodeById('surfaceHot');
    surface.ready = true;
    if(!passiveInit){
      scheduleActiveSurfaceDraw({
        renderImpact: 'structural',
        reason: options?.reason || 'surface-init-complete'
      });
    }else{
      debugLog('Debug: surface init initial draw skipped', {
        reason: options?.reason || 'surface-init-complete',
        tabId: targetTabId || null,
        restoreRenderCache: options?.restoreRenderCache === true
      });
    }
  };

  surface.ensure = function ensure(options = {}){
    if(typeof Shared.workspaceTabs?.ensureActiveDomBindings === 'function'){
      const rebound = Shared.workspaceTabs.ensureActiveDomBindings({
        componentKey: 'surface',
        tabLike: options.tab || options.tabId || null,
        meta: options,
        sentinelSelector: '#surfaceHot',
        getCurrentRoot: () => state.root || null,
        getCurrentSentinel: () => surface.__domSentinel || null,
        rebind: (info) => {
          const nextTabId = info?.tab?.id || info?.tabId || options.tabId || (options.tab && typeof options.tab === 'object' ? options.tab.id : options.tab) || null;
          state.root = info?.root || resolveSurfaceRoot(info?.tab || nextTabId || null) || state.root || null;
          if(options?.liveDomFastPath === true || options?.liveDomReuse === true || options?.passiveControls === true){
            surface.__boundTabId = nextTabId || getSurfaceProjectionTabId() || null;
            bindSurfaceSessionForTab(info?.tab || nextTabId || null, { ...(options || {}), root: state.root || null, reason: options.reason || 'surface-passive-dom-rebind' }, { apply: true, syncUi: false });
            syncSurfaceSessionRefsFromActive();
            syncSurfaceSessionManagersFromActive();
            surface.__domSentinel = info?.mountedSentinel || getSurfaceNodeById('surfaceHot');
            surface.ready = true;
            debugLog('Debug: surface passive DOM rebind', { tabId: getSurfaceProjectionTabId() || null });
            return;
          }
          surface.ready = false;
          surface.init({ root: state.root || undefined, tabId: nextTabId || null, reason: 'workspace-dom-rebind' });
        }
      });
      if(rebound?.rebound){
        return;
      }
    }
    if(!surface.ready){ surface.init({ ...options, tabId: options.tabId || options.tab?.id || getSurfaceProjectionTabId() || undefined, reason: options.reason || 'ensure' }); }
  };
  function resetSurfaceHotViewportToTop(hotInstance){
    const hot = hotInstance || null;
    if(!hot){
      return;
    }
    try{
      if(typeof hot.gridApi?.ensureIndexVisible === 'function'){
        hot.gridApi.ensureIndexVisible(0, 'top');
      }
    }catch(err){
      debugLog('Debug: surface viewport reset ensureIndexVisible failed', { message: err?.message || String(err) });
    }
    try{
      const host = hot.__surfaceHostContainer || getSurfaceNodeById('surfaceHot');
      const viewport = host?.querySelector?.('.ag-body-vertical-scroll-viewport') || null;
      if(viewport && typeof viewport.scrollTop === 'number'){
        viewport.scrollTop = 0;
      }
    }catch(err){
      debugLog('Debug: surface viewport reset scrollTop failed', { message: err?.message || String(err) });
    }
  }
  function isSurfaceRuntimeFreshForTab(tabLike){
    const record = Shared.workspaceTabs?.getSessionRecord?.(tabLike || getSurfaceProjectionTabId() || null, 'surface') || null;
    const runtime = record?.runtime;
    if(!runtime || typeof runtime !== 'object'){
      return true;
    }
    return Object.keys(runtime).length === 0;
  }
  function syncSurfaceActivationState(tabLike = null, meta = {}){
    bindSurfaceSessionForTab(tabLike || getSurfaceProjectionTabId() || null, { reason: 'surface-activate-sync', root: resolveSurfaceRoot(tabLike || getSurfaceProjectionTabId() || null) || state.root || null }, { apply: true, syncUi: true });
    if(state.layout && typeof state.layout.syncPanels === 'function'){
      state.layout.syncPanels({ skipSchedule: true });
      syncSurfaceAutoDrawNoticeWidth('activate-tab');
    }
    if(typeof state.ensureHotForActiveTab === 'function'){
      const hot = state.ensureHotForActiveTab();
      if(hot){
        ensureSurfaceDataViewsForHot(hot, {
          wrapper: getSurfaceNodeById('surfaceHotWrapper'),
          container: hot.__surfaceHostContainer || getSurfaceNodeById('surfaceHot')
        });
        syncSurfaceActiveDataViewFromHot(hot, 'activate-tab');
        if(isSurfaceRuntimeFreshForTab(tabLike) && tabLike?.loadedFromArchive !== true){
          resetSurfaceHotViewportToTop(hot);
        }
      }
    }
    if(tabLike?.uiState?.component && typeof surface.applyUiState === 'function'){
      try{
        surface.applyUiState(tabLike.uiState.component, {
          ...(meta || {}),
          tabId: (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || meta?.tabId || getSurfaceProjectionTabId() || null,
          componentKey: 'surface',
          reason: 'activate-tab-final-ui-state'
        });
      }catch(err){
        debugLog('Debug: surface activateTab final uiState apply failed', { message: err?.message || String(err) });
      }
    }
    cacheDom();
    ensureSurfaceLegendControlPlacement(getActiveSurfaceSessionForState());
    rehydrateActiveSurface3dInteraction(getActiveSurfaceSessionForState(), 'surface-activate');
    syncSurfaceSessionRefsFromActive();
    syncSurfaceSessionManagersFromActive();
    surface.__domSentinel = getSurfaceNodeById('surfaceHot');
  }

  surface.activateTab = Shared.componentLifecycle?.bindTabActivation?.({
    component: surface,
    componentKey: 'surface',
    resolveRoot: tabLike => resolveSurfaceRoot(tabLike || null) || state.root || null,
    setRoot: root => { state.root = root || state.root || null; },
    ensureBindings: (tabLike, meta = {}) => {
      if(typeof Shared.workspaceTabs?.ensureActiveDomBindings !== 'function'){
        return false;
      }
      const targetTabId = (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || meta?.tabId || null;
      const rebound = Shared.workspaceTabs.ensureActiveDomBindings({
        componentKey: 'surface',
        tabLike: tabLike || null,
        meta,
        sentinelSelector: '#surfaceHot',
        getCurrentRoot: () => state.root || null,
        getCurrentSentinel: () => surface.__domSentinel || null,
        rebind: (info) => {
          const nextTabId = info?.tab?.id || info?.tabId || targetTabId || getSurfaceProjectionTabId() || null;
          state.root = info?.root || resolveSurfaceRoot(tabLike || nextTabId || null) || state.root || null;
          if(meta?.liveDomFastPath === true || meta?.liveDomReuse === true || meta?.passiveControls === true){
            surface.__boundTabId = nextTabId || getSurfaceProjectionTabId() || null;
            bindSurfaceSessionForTab(tabLike || nextTabId || null, { ...(meta || {}), root: state.root || null, reason: meta?.reason || 'surface-passive-dom-rebind' }, { apply: true, syncUi: false });
            syncSurfaceSessionRefsFromActive();
            syncSurfaceSessionManagersFromActive();
            surface.__domSentinel = info?.mountedSentinel || getSurfaceNodeById('surfaceHot');
            surface.ready = true;
            debugLog('Debug: surface passive DOM rebind', { tabId: getSurfaceProjectionTabId() || null });
            return;
          }
          surface.ready = false;
          surface.init({ root: state.root || undefined, tabId: nextTabId, reason: 'activate-tab-rebind' });
        }
      });
      return !!rebound?.rebound;
    },
    init: options => surface.init(options),
    afterReady: (tabLike, meta = {}) => {
      if(!surface.ready){
        return;
      }
      bindSurfaceSessionForTab(tabLike || meta?.tabId || null, { ...(meta || {}), root: resolveSurfaceRoot(tabLike || meta?.tabId || null) || state.root || null, reason: meta?.reason || 'surface-activate-session-bind' }, { apply: true, syncUi: true });
      applyExistingSurfaceOwnedRuntimeRecord(tabLike || meta?.tabId || null, { ...(meta || {}), reason: meta?.reason || 'surface-activate-apply-owned-runtime' });
      syncSurfaceActivationState(tabLike || meta?.tabId || null, meta);
    },
    getSentinel: () => getSurfaceNodeById('surfaceHot')
  }) || function activateTab(tab, meta = {}){
    const targetTabId = (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
    surface.__boundTabId = targetTabId || getSurfaceProjectionTabId() || null;
    state.root = resolveSurfaceRoot(tab || targetTabId || null);
    bindSurfaceSessionForTab(tab || targetTabId || null, { ...(meta || {}), root: state.root || null, reason: meta?.reason || 'surface-activate-tab' }, { apply: true, syncUi: true });
    if(typeof Shared.workspaceTabs?.ensureActiveDomBindings === 'function'){
      const rebound = Shared.workspaceTabs.ensureActiveDomBindings({
        componentKey: 'surface',
        tabLike: tab || null,
        meta,
        sentinelSelector: '#surfaceHot',
        getCurrentRoot: () => state.root || null,
        getCurrentSentinel: () => surface.__domSentinel || null,
        rebind: (info) => {
          const nextTabId = info?.tab?.id || info?.tabId || targetTabId || getSurfaceProjectionTabId() || null;
          state.root = info?.root || resolveSurfaceRoot(tab || nextTabId || null) || state.root || null;
          if(meta?.liveDomFastPath === true || meta?.liveDomReuse === true || meta?.passiveControls === true){
            surface.__boundTabId = nextTabId || getSurfaceProjectionTabId() || null;
            bindSurfaceSessionForTab(tab || nextTabId || null, { ...(meta || {}), root: state.root || null, reason: meta?.reason || 'surface-passive-dom-rebind' }, { apply: true, syncUi: false });
            syncSurfaceSessionRefsFromActive();
            syncSurfaceSessionManagersFromActive();
            surface.__domSentinel = info?.mountedSentinel || getSurfaceNodeById('surfaceHot');
            surface.ready = true;
            debugLog('Debug: surface passive DOM rebind', { tabId: getSurfaceProjectionTabId() || null });
            return;
          }
          surface.ready = false;
          surface.init({ root: state.root || undefined, tabId: nextTabId, reason: 'activate-tab-rebind' });
        }
      });
      if(rebound?.rebound){
        return;
      }
    }
    if(!surface.ready){
      surface.init({ root: state.root || undefined, tabId: targetTabId || getSurfaceProjectionTabId() || undefined, reason: meta?.reason || 'activate-tab' });
    }
    syncSurfaceActivationState(tab || targetTabId || null, meta);
  };
  surface.__getActiveHot = function __getActiveHot(){
    return (typeof state.ensureHotForActiveTab === 'function' ? state.ensureHotForActiveTab() : null) || state.hot || null;
  };

  surface.captureRuntimeState = function captureRuntimeState(meta = {}){
    const captureOwner = Shared.componentLifecycle.resolveComponentRuntimeOwner('surface', meta);
    if(!captureOwner){ return null; }
    meta = captureOwner;
    const session = getSurfaceSession(meta.tabId, meta, { create: false });
    if(!session){ return null; }
    const capturedSession = isSurfaceSessionActive(session)
      ? captureSurfaceSessionStateFromActive(session, meta)
      : ensureSurfaceSessionOwnershipShape(session);
    const snapshot = capturedSession
      ? Object.assign({}, capturedSession.state, {
        lastStats: cloneSimple(capturedSession.results?.lastStats) || null,
        statsPanelModel: normalizeSurfaceStatsPanelModel(capturedSession.results?.statsPanelModel || capturedSession.state?.statsPanelModel || {}),
        notes: createDefaultSurfaceNotesState(capturedSession.notes || capturedSession.state?.notes || {})
      })
      : buildSurfaceTabContextSnapshotFromState();
    return Shared.componentLifecycle.rememberComponentRuntimeSnapshot('surface', snapshot, {
      ...(meta || {}),
      reason: meta.reason || 'surface-runtime-capture'
    });
  };

  surface.applyRuntimeState = function applyRuntimeState(snapshot, meta = {}){
    const restore = Shared.componentLifecycle.prepareComponentRuntimeRestore('surface', snapshot, meta);
    if(!restore){ return false; }
    ({ snapshot, meta } = restore);
    const resolvedSnapshot = resolveSurfaceOwnedRuntimeSnapshot(snapshot, meta);
    if(!resolvedSnapshot || typeof resolvedSnapshot !== 'object'){
      return false;
    }
    const requestedTabId = normalizeSurfaceSessionTabId(meta?.tab || meta?.tabId || null, meta || {});
    const session = setSurfaceSessionStateFromRuntimeRecord(resolvedSnapshot, {
      ...(meta || {}),
      tabId: requestedTabId || meta?.tabId || undefined
    });
    Shared.componentLifecycle?.rememberComponentRuntimeSnapshot?.(surface, resolvedSnapshot, {
      ...(meta || {}),
      tabId: requestedTabId || meta?.tabId || undefined,
      reason: meta.reason || 'surface-runtime-apply'
    });

    const activeTabId = String(global.Main?.session?.workspaceState?.activeTabId || getSurfaceProjectionTabId() || '').trim() || null;
    if(requestedTabId && activeTabId && requestedTabId !== activeTabId){
      // Store inactive-owner runtime only. Normal activation binds that owner
      // before projecting the session into DOM.
      return true;
    }
    if(session){
      projectedSurfaceSession = session;
      surface.__surfaceSessionTabId = session.tabId;
      surface.__boundTabId = session.tabId;
      applySurfaceSessionStateToActive(session, { syncUi: true });
    }else{
      applySurfaceTabContextSnapshot(resolvedSnapshot, { syncUi: true });
    }
    if(session?.refs){
      session.refs.rotationRenderer = null;
    }
    rehydrateActiveSurface3dInteraction(session, 'surface-runtime-apply');
    return true;
  };

  surface.deactivateTab = Shared.componentLifecycle?.createDeactivateHandler?.({
    component: surface,
    componentKey: 'surface',
    cancel: (tab, meta = {}) => {
      const session = captureSurfaceSessionForDeactivation(tab, meta);
      resetSurfaceRotationFrameState(session);
      state.drawPending = false;
    }
  }) || function deactivateSurfaceTab(tab, meta = {}){
    const session = captureSurfaceSessionForDeactivation(tab, meta);
    resetSurfaceRotationFrameState(session);
    state.drawPending = false;
    surface.__runtimeGeneration = (Number(surface.__runtimeGeneration) || 0) + 1;
    debugLog('Debug: surface tab deactivated', {
      tabId: (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null,
      generation: surface.__runtimeGeneration,
      reason: meta?.reason || 'deactivate-tab'
    });
    return true;
  };

  surface.disposeTab = function disposeSurfaceTab(tab, meta = {}){
    const tabId = String((typeof tab === 'string' ? tab : tab?.id) || meta?.tabId || '').trim();
    if(!tabId){ return false; }
    const session = getSurfaceSession(tabId, { ...(meta || {}), tabId, reason: meta.reason || 'surface-dispose-session' }, { create: false });
    if(session){
      resetSurfaceRotationFrameState(session);
      session.timers.scheduleDraw = null;
      session.timers.pendingDrawOptions = null;
      try{ session.managers?.autoDraw?.dispose?.(); }catch(error){ debugLog('Debug: surface tab auto-draw cleanup failed', { tabId, message: error?.message || String(error) }); }
      if(session.managers){ session.managers.autoDraw = null; }
    }
    surfaceDataToolbarLastActivationByTabId.delete(tabId);
    surfaceSessionsByTabId.delete(tabId);
    if(String(projectedSurfaceSession?.tabId || '') === tabId){
      projectedSurfaceSession = null;
      if(String(surface.__boundTabId || '') === tabId){ surface.__boundTabId = null; }
    }
    return true;
  };

  function applySurfacePayload(payload, meta){
    const source = meta?.source || 'unknown';
    if(!payload || payload.type !== 'surface'){
      debugLog('Debug: surface payload rejected', { source, hasType: !!payload?.type });
      return false;
    }
    const skipDraw = meta?.skipDraw === true;
    const styleOnly = meta?.styleOnly === true || meta?.colorSchemeOnly === true;
    const skipDataLoad = meta?.skipDataLoad === true || styleOnly;
    const scheduleTargetTab = meta?.tab || meta?.tabId || getSurfaceProjectionTabId() || null;
    const hasExplicitScheduleTarget = !!(meta?.tab || meta?.tabId);
    const scheduleTargetSession = scheduleTargetTab
      ? getSurfaceSession(scheduleTargetTab, { ...(meta || {}), reason: 'surface-payload-scheduler-owner' }, { create: false, fallbackActive: false })
      : getActiveSurfaceSessionForState();
    const canMuteActiveScheduler = hasExplicitScheduleTarget
      ? !!(scheduleTargetSession && isSurfaceSessionActivationTarget(scheduleTargetSession))
      : (!scheduleTargetSession || isSurfaceSessionActivationTarget(scheduleTargetSession));
    let scheduleBackup = null;
    let mutedScheduleDraw = null;
    if(skipDraw && canMuteActiveScheduler && typeof state.scheduleDraw === 'function'){
      mutedScheduleDraw = () => {};
      scheduleBackup = state.scheduleDraw;
      state.scheduleDraw = mutedScheduleDraw;
    }
    const hot = state.ensureHotForActiveTab?.() || state.hot;
    if(hot){
      state.hot = hot;
    }
    const rawDataMatrix = Array.isArray(payload.data) ? payload.data : [];
    const serializedViews = (payload.dataViews && typeof payload.dataViews === 'object') ? payload.dataViews : null;
    const requestedActiveViewId = payload.activeDataViewId || serializedViews?.activeViewId || null;
    const dataManager = state.hot
      ? ensureSurfaceDataViewsForHot(state.hot, {
          wrapper: getSurfaceNodeById('surfaceHotWrapper'),
          container: state.hot.__surfaceHostContainer || getSurfaceNodeById('surfaceHot')
        })
      : null;
    if(!styleOnly && dataManager){
      if(serializedViews){
        dataManager.deserialize(serializedViews, {
          fallbackData: rawDataMatrix,
          activeViewId: requestedActiveViewId,
          silent: true,
          activate: false
        });
      }else{
        dataManager.initialize(rawDataMatrix, { rawTitle: 'Raw' });
      }
    }
    const matrixData = dataManager?.getActiveView?.()?.data;
    const dataToLoad = Array.isArray(matrixData) ? matrixData : rawDataMatrix;
    const exclusionsToApply = payload.exclusions || dataManager?.getActiveView?.()?.exclusions || null;
    const filtersToApply = payload.filters || dataManager?.getActiveView?.()?.filters || null;
    if(!skipDataLoad && state.hot && typeof state.hot.loadData === 'function'){
      state.hot.loadData(dataToLoad, { structureOperation: 'hydrate' });
      if(exclusionsToApply && typeof state.hot.applyExclusions === 'function'){
        state.hot.applyExclusions(exclusionsToApply);
      }
      if(filtersToApply && typeof state.hot.applyFilters === 'function'){
        state.hot.applyFilters(filtersToApply, { schedule: false });
      }
      syncSurfaceActiveDataViewFromHot(state.hot, 'payload-load');
    }
    const config = payload.config || {};
    if(config.notes && typeof config.notes === 'object'){
      notesState.text = config.notes.text == null ? '' : String(config.notes.text);
      notesState.open = !!config.notes.open;
    }else if(typeof config.notes === 'string'){
      notesState.text = config.notes;
      notesState.open = !!notesState.open;
    }else{
      notesState.text = '';
      notesState.open = false;
    }
    if(canUseSurfaceNotesControl(notesState.control)){
      notesState.control.setValue(notesState.text);
      notesState.control.setOpen(notesState.open);
    }
    if(config.axisMap && typeof config.axisMap === 'object'){
      state.axisMap = Object.assign({}, state.axisMap, config.axisMap);
    }
    if(config.settings && typeof config.settings === 'object'){
      state.settings = Object.assign(createDefaultSurfaceSettings(), config.settings);
      if(typeof state.settings.colorRamp === 'object'){
        state.settings.colorRamp = Shared.quantitativeRamp.normalizeStyle(state.settings.colorRamp);
      }
    }
    if(typeof config.colorScheme === 'string' && config.colorScheme.trim()){
      state.settings.colorScheme = config.colorScheme.trim().toLowerCase();
    }
    if(typeof config.textColor === 'string' && config.textColor.trim()){
      state.settings.textColor = config.textColor.trim();
    }
    if(typeof config.backgroundColor === 'string' && config.backgroundColor.trim()){
      state.settings.backgroundColor = config.backgroundColor.trim();
    }
    setGridStyle(config.gridStyle, config.settings?.axisStroke ?? state.settings?.axisStroke);
    if(config.labels && typeof config.labels === 'object'){
      const labels = config.labels;
      const overrides = {};
      const explicit = labels.axisOverrides && typeof labels.axisOverrides === 'object';
      const columns = getSelectedColumns();
      for(const axis of ['x', 'y', 'z']){
        const value = explicit ? labels.axisOverrides[axis] : labels[axis];
        const fallback = surfaceHeaderLabel(dataToLoad, columns[axis]) || DEFAULT_AXIS_LABELS[axis];
        if(typeof value === 'string' && value.trim()
          && (explicit || (value !== fallback && value !== DEFAULT_AXIS_LABELS[axis]))){
          overrides[axis] = value;
        }
      }
      state.labels = { ...createDefaultSurfaceLabels(), ...labels, axisOverrides: overrides };
    }else if(!styleOnly){
      state.labels = createDefaultSurfaceLabels();
    }
    state.labelPositions = normalizeSurfaceLabelPositions(config.labelPositions, config.legendPosition);
    if(config.rotation && typeof plot3d.createRotationState === 'function'){
      const restored = plot3d.createRotationState(config.rotation);
      state.rotation.x = restored.x;
      state.rotation.y = restored.y;
      state.rotation.z = restored.z;
      state.rotation.quaternion = restored.quaternion ? {
        w: restored.quaternion.w,
        x: restored.quaternion.x,
        y: restored.quaternion.y,
        z: restored.quaternion.z
      } : state.rotation.quaternion;
      commitSurfaceRotationState(state.rotation, 'surface-payload-apply');
    }
    if(config.fontStyles){
      importFontStyles('surface', config.fontStyles, {
        tabId: scheduleTargetSession?.tabId || normalizeSurfaceSessionTabId(scheduleTargetTab, meta) || null
      });
    }
    applySettingsToControls();
    updateAxisOptions();
    if(!styleOnly){
      state.lastStats = (payload.stats && typeof payload.stats === 'object')
        ? (cloneSimple(payload.stats) || payload.stats)
        : null;
      state.statsPanelModel = normalizeSurfaceStatsPanelModel(config.statsPanelModel || payload.stats?.statsPanelModel || {});
      if(scheduleTargetSession){
        scheduleTargetSession.state.lastStats = cloneSimple(state.lastStats) || null;
        scheduleTargetSession.results.lastStats = cloneSimple(state.lastStats) || null;
        scheduleTargetSession.state.statsPanelModel = normalizeSurfaceStatsPanelModel(state.statsPanelModel);
        scheduleTargetSession.results.statsPanelModel = normalizeSurfaceStatsPanelModel(state.statsPanelModel);
        scheduleTargetSession.updatedAt = Date.now();
      }
    }
    if(!skipDraw){
      if(state.lastStats){
        updateStats(state.lastStats);
      }else{
        restoreSurfaceStatsPanelModel(state.statsPanelModel, scheduleTargetSession || projectedSurfaceSession);
      }
      scheduleActiveSurfaceDraw({ renderImpact: styleOnly ? 'layout' : 'structural', reason: 'surface-payload-applied' });
    }
    if(scheduleBackup && state.scheduleDraw === mutedScheduleDraw){
      state.scheduleDraw = scheduleBackup;
    }
    const rowCount = Array.isArray(dataToLoad) ? dataToLoad.length : 0;
    captureSurfaceSessionStateFromActive(projectedSurfaceSession, { reason: 'surface-payload-apply', source });
    debugLog('Debug: surface payload applied', { source, rows: rowCount });
    return true;
  }

  function getPayload(context = {}){
    const captureContext = Shared.componentLifecycle?.resolvePayloadCaptureContext?.('surface', context, {
      component: surface,
      projectedSession: projectedSurfaceSession,
      root: state.root || null
    }) || null;
    const requestedTabId = captureContext?.requestedTabId
      || (typeof context?.tabId === 'string' && context.tabId.trim() ? context.tabId.trim() : null);
    if(requestedTabId && captureContext?.canCaptureLive !== true){
      const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
      return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : null;
    }
    const payloadSession = requestedTabId
      ? getSurfaceSession(requestedTabId, { tabId: requestedTabId, reason: 'surface-payload-owner-session' }, { create: false })
      : getActiveSurfaceSessionForState();
    let activeHot = payloadSession?.managers?.hot
      || (captureContext?.canCaptureLive === true || !requestedTabId ? state.hot : null);
    const activeHotOwnerId = getSurfaceHotOwnerTabId(activeHot);
    if(activeHot && payloadSession?.tabId
      && ((activeHotOwnerId && activeHotOwnerId !== String(payloadSession.tabId))
        || (!payloadSession.managers?.hot && !activeHotOwnerId))){
      activeHot = null;
    }
    if(!activeHot || typeof activeHot.getData !== 'function'){
      const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
      return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : { type: 'surface', data: [] };
    }
    const notesSnapshot = captureSurfaceNotesSnapshot();
    const notesText = notesSnapshot.text || '';
    const notesOpen = !!notesSnapshot.open;
    const statsPanelModel = captureSurfaceStatsPanelModel(null, payloadSession);
    const savedStats = state.lastStats ? (cloneSimple(state.lastStats) || state.lastStats) : null;
    if(savedStats && typeof savedStats === 'object'){
      savedStats.statsPanelModel = statsPanelModel;
    }
    const activeManager = payloadSession?.managers?.dataViews || activeHot.__surfaceDataViewsManager || null;
    const dataViewsPayload = activeManager?.serialize?.({ includeData: true }) || null;
    const includeDataViews = Shared.dataViewPersistence.shouldPersistDataViews(dataViewsPayload);
    const payloadSourceData = Shared.dataViews?.resolveRawDataForPersistence?.(dataViewsPayload, activeHot.getData())
      || activeHot.getData();
    const payload = {
      type: 'surface',
      data: includeDataViews ? payloadSourceData : (Shared.hot.resolveCommittedRawPayloadMatrix(activeHot, payloadSourceData)
        || Shared.hot.trimTrailingEmptyCols(payloadSourceData)),
      exclusions: activeHot.exportExclusions ? activeHot.exportExclusions() : (Shared.hot && typeof Shared.hot.exportExclusions === 'function' ? Shared.hot.exportExclusions(activeHot) : undefined),
      filters: activeHot.exportFilters ? activeHot.exportFilters() : (Shared.hot && typeof Shared.hot.exportFilters === 'function' ? Shared.hot.exportFilters(activeHot) : undefined),
      stats: savedStats,
      config: {
        axisMap: Object.assign({}, state.axisMap),
        colorScheme: state.settings?.colorScheme || 'surface-viridis',
        textColor: state.settings?.textColor || (chartStyle.TEXT_COLOR || '#1f2a3d'),
        backgroundColor: state.settings?.backgroundColor || '#ffffff',
        settings: Object.assign({}, state.settings),
        gridStyle: getGridStyle(state.settings?.axisStroke),
        labels: Object.assign({}, state.labels),
        labelPositions: {
          title: state.labelPositions?.title
            ? (Shared.cartesianAxisPresentation?.isTitleDistance?.(state.labelPositions.title)
              ? { mode: 'distance', reference: state.labelPositions.title.reference, distancePx: state.labelPositions.title.distancePx }
              : { x: state.labelPositions.title.x, y: state.labelPositions.title.y })
            : null,
          legend: state.labelPositions?.legend ? {
            x: state.labelPositions.legend.x,
            y: state.labelPositions.legend.y,
            relX: state.labelPositions.legend.relX,
            relY: state.labelPositions.legend.relY
          } : null
        },
        rotation: {
          x: state.rotation.x,
          y: state.rotation.y,
          z: state.rotation.z,
          quaternion: state.rotation.quaternion ? {
            w: state.rotation.quaternion.w,
            x: state.rotation.quaternion.x,
            y: state.rotation.quaternion.y,
            z: state.rotation.quaternion.z
          } : null
        },
        fontStyles: exportFontStyles('surface', {
          tabId: projectedSurfaceSession?.tabId || getSurfaceProjectionTabId() || getActiveSurfaceSessionForState()?.tabId || null
        }) || undefined,
        notes: {
          text: notesText,
          open: notesOpen
        },
        statsPanelModel
      }
    };
    if(includeDataViews){
      payload.dataViews = dataViewsPayload;
      payload.activeDataViewId = dataViewsPayload?.activeViewId || null;
    }
    captureSurfaceSessionStateFromActive(projectedSurfaceSession, { reason: 'surface-payload-capture' });
    debugLog('Debug: surface payload captured', { rows: payload.data.length });
    return payload;
  }

  surface.getPayload = getPayload;
  {
    const tableUiHooks = Shared.hot?.makeTableUiStateHooks?.(
      () => state.hot || null,
      'surface'
    );
    surface.captureUiState = tableUiHooks ? tableUiHooks.capture : () => null;
    surface.applyUiState = tableUiHooks ? tableUiHooks.apply : () => false;
  }
  surface.captureEmptyPayloadTemplate = function captureSurfaceEmptyPayloadTemplate(){
    const snapshot = surface.createEmptyPayload();
    emptyPayloadTemplate = cloneSimple(snapshot) || snapshot;
    const session = getActiveSurfaceSessionForState();
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
    console.debug('Debug: surface empty payload template captured', { hasTemplate: !!snapshot });
    return snapshot;
  };
  surface.restoreEmptyPayloadTemplate = function restoreSurfaceEmptyPayloadTemplate(template, options = {}){
    if(!template || typeof template !== 'object'){
      console.debug('Debug: surface empty payload template restore skipped', { reason: 'invalid-template', options });
      return false;
    }
    emptyPayloadTemplate = cloneSimple(template);
    const session = getActiveSurfaceSessionForState();
    if(session){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || null;
      session.updatedAt = Date.now();
    }
    console.debug('Debug: surface empty payload template restored', { hasTemplate: !!emptyPayloadTemplate, reason: options.reason || 'unspecified' });
    return !!emptyPayloadTemplate;
  };
  surface.createEmptyPayload = function createEmptySurfacePayload(){
    console.debug('Debug: surface.createEmptyPayload pure factory invoked', {
      ready: !!surface.ready,
      boundTabId: getSurfaceProjectionTabId() || null
    });
    const payload = { type: 'surface', config: {} };
    payload.type = 'surface';
    const createEmpty = Shared.createEmptyData;
    const emptyData = typeof createEmpty === 'function'
      ? createEmpty(DEFAULT_ROWS, DEFAULT_COLS)
      : Array.from({ length: DEFAULT_ROWS }, () => Array(DEFAULT_COLS).fill(''));
    payload.data = emptyData;
    if(payload.data[0]){
      ['x', 'y', 'z'].forEach((axis, col) => { payload.data[0][col] = DEFAULT_AXIS_LABELS[axis]; });
    }
    payload.exclusions = [];
    payload.filters = null;
    payload.config = payload.config && typeof payload.config === 'object' ? payload.config : {};
    if(typeof payload.config.colorScheme !== 'string' || !payload.config.colorScheme.trim()){
      payload.config.colorScheme = Shared.colorSchemes?.getDefaultSchemeId?.('surface') || 'surface-viridis';
    }
    return payload;
  };

  surface.save = () => global.Main?.fileActions?.save?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  surface.saveAs = () => global.Main?.fileActions?.saveAs?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  surface.open = () => global.Main?.fileActions?.open?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  surface.loadFromPayload = function loadFromPayload(payload, options = {}){
    if(!applySurfacePayload(payload, { source: 'payload', ...options })){
      console.warn('surface payload application failed', { source: 'payload' });
      return false;
    }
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

  const SURFACE_SVG_ROOT_ATTRIBUTES = Object.freeze([
    'width',
    'height',
    'viewBox',
    'preserveAspectRatio',
    'font-family',
    'data-surface-base-width',
    'data-surface-base-height',
    'data-plot3d-viewport',
    'data-plot3d-base-width',
    'data-plot3d-base-height',
    'data-plot3d-canonical-width',
    'data-plot3d-canonical-height',
    'data-plot3d-viewport-min-x',
    'data-plot3d-viewport-min-y',
    'data-plot3d-viewport-max-x',
    'data-plot3d-viewport-max-y',
    'data-plot3d-viewport-width',
    'data-plot3d-viewport-height',
    'data-plot3d-safe-viewport-min-x',
    'data-plot3d-safe-viewport-min-y',
    'data-plot3d-safe-viewport-max-x',
    'data-plot3d-safe-viewport-max-y',
    'data-plot3d-safe-viewport-width',
    'data-plot3d-safe-viewport-height',
    'data-plot3d-reserve-left',
    'data-plot3d-reserve-top',
    'data-plot3d-reserve-right',
    'data-plot3d-reserve-bottom',
    'data-plot3d-legend-reserve-width',
    'data-plot3d-rotation-limits'
  ]);

  function syncSurfaceGeometryPoolsFromDom(reason, session = null, svgOverride = null){
    const ownerSession = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    const svg = svgOverride || ownerSession?.refs?.svg || state.svg;
    const nextFacePool = [];
    const nextPointPool = [];
    if(svg && typeof svg.querySelector === 'function'){
      const geometryLayer = svg.querySelector('g.surface-layer-geometry');
      const faceGroup = geometryLayer?.querySelector?.('g.surface-faces') || null;
      const pointGroup = geometryLayer?.querySelector?.('g.surface-points') || null;
      if(faceGroup && typeof faceGroup.querySelectorAll === 'function'){
        nextFacePool.push(...faceGroup.querySelectorAll('polygon'));
      }
      if(pointGroup && typeof pointGroup.querySelectorAll === 'function'){
        nextPointPool.push(...pointGroup.querySelectorAll('circle'));
      }
    }
    if(ownerSession?.refs){
      ownerSession.refs.facePool = nextFacePool;
      ownerSession.refs.pointPool = nextPointPool;
      ownerSession.refs.facePoolUsed = nextFacePool.length;
      ownerSession.refs.pointPoolUsed = nextPointPool.length;
      ownerSession.refs.geometryPoolSvg = svg || null;
      ownerSession.updatedAt = Date.now();
    }
    const shouldMirror = !ownerSession || (typeof plot3d.isRotationOwnerTabActive === 'function'
      ? plot3d.isRotationOwnerTabActive(ownerSession, 'surface')
      : isSurfaceSessionActive(ownerSession));
    if(shouldMirror){
      state._facePool = nextFacePool.slice();
      state._pointPool = nextPointPool.slice();
      state._facePoolUsed = nextFacePool.length;
      state._pointPoolUsed = nextPointPool.length;
    }
    debugLog('Debug: surface geometry pools synced from DOM', {
      reason: reason || null,
      tabId: ownerSession?.tabId || null,
      faces: nextFacePool.length,
      points: nextPointPool.length
    });
    return { facePool: nextFacePool, pointPool: nextPointPool };
  }

  function ensureSurfaceGeometryPoolsSynced(reason, session = null, svgOverride = null){
    const ownerSession = ensureSurfaceSessionOwnershipShape(session || getActiveSurfaceSessionForState());
    const svg = svgOverride || ownerSession?.refs?.svg || state.svg;
    if(!svg || typeof svg.querySelector !== 'function'){
      return;
    }
    const geometryLayer = svg.querySelector('g.surface-layer-geometry');
    if(!geometryLayer){
      return;
    }
    const faceGroup = geometryLayer.querySelector?.('g.surface-faces') || null;
    const pointGroup = geometryLayer.querySelector?.('g.surface-points') || null;
    const faceDomCount = faceGroup?.children?.length || 0;
    const pointDomCount = pointGroup?.children?.length || 0;
    const facePool = ownerSession?.refs?.facePool || state._facePool;
    const pointPool = ownerSession?.refs?.pointPool || state._pointPool;
    const poolSvg = ownerSession?.refs?.geometryPoolSvg || null;
    if(poolSvg !== svg || faceDomCount !== facePool.length || pointDomCount !== pointPool.length){
      syncSurfaceGeometryPoolsFromDom(reason || 'pool-mismatch', ownerSession, svg);
    }
  }

  function resolveSurfaceRenderCacheSession(meta = {}, options = {}){
    const source = meta && typeof meta === 'object' ? meta : {};
    if(source.session){
      return ensureSurfaceSessionOwnershipShape(source.session);
    }
    const tabLike = source.tab || source.tabId || getSurfaceProjectionTabId() || null;
    return tabLike
      ? getSurfaceSession(tabLike, { ...(source || {}), reason: source.reason || 'surface-render-cache-session' }, { create: options.create === true })
      : getActiveSurfaceSessionForState();
  }

  surface.captureRenderCache = function captureRenderCache(meta = {}){
    const cacheSession = resolveSurfaceRenderCacheSession(meta, { create: false });
    if(cacheSession && !isSurfaceSessionActive(cacheSession)){
      debugLog('Debug: surface render cache capture skipped for inactive session', {
        tabId: cacheSession.tabId || null,
        reason: meta?.reason || 'capture-render-cache'
      });
      return null;
    }
    cacheDom();
    const svgCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(state.svg) || null;
    const statsCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(state.statsEl) || null;
    const messageCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(state.messageEl) || null;
    const svgRootState = Shared.graphViewport.captureSvgRootState(state.svg, {
      attributes: SURFACE_SVG_ROOT_ATTRIBUTES,
      styles: ['display']
    });
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: surface render cache captured', {
        svgNodes: svgCache?.count || 0,
        statsNodes: statsCache?.count || 0,
        messageNodes: messageCache?.count || 0,
        hasSvgRootState: !!svgRootState
      });
    }
    const complete = Shared.componentLifecycle?.payloadHasRenderableContent?.(svgCache, {
      selectors: ['#surfaceSvg', 'svg', 'canvas'],
      markupPattern: /(<svg\b|id=["']surfaceSvg["']|<canvas\b)/i
    }) ?? (Number(svgCache?.count || 0) > 0);
    const cacheMeta = Shared.renderCacheSchema?.createMetadata?.({
      component: 'surface',
      tabId: cacheSession?.tabId,
      complete,
      extra: { frameLayoutVersion: plot3d.FRAME_LAYOUT_VERSION, pointModelVersion: SURFACE_POINT_MODEL_VERSION }
    })
      || { version: 2, component: 'surface', type: 'surface', tabId: cacheSession?.tabId || null, complete, frameLayoutVersion: plot3d.FRAME_LAYOUT_VERSION, pointModelVersion: SURFACE_POINT_MODEL_VERSION };
    const cache = {
      plot: svgCache,
      stats: statsCache,
      message: messageCache,
      svgRootState,
      rotationModel: cloneSimple(cacheSession?.cache?.rotationModel) || null,
      __graphitixRenderCache: cacheMeta
    };
    Object.defineProperty(cache, '__graphitixLiveDomPreserved', { value: true });
    return cache;
  };

  surface.canRestoreRenderCache = function canRestoreRenderCache(cache, meta = {}){
    if(cache?.__graphitixRenderCache?.frameLayoutVersion !== plot3d.FRAME_LAYOUT_VERSION
      || cache?.__graphitixRenderCache?.pointModelVersion !== SURFACE_POINT_MODEL_VERSION){ return false; }
    const cacheSession = resolveSurfaceRenderCacheSession(meta, { create: false });
    if(cacheSession && !isSurfaceSessionActive(cacheSession) && !isSurfaceSessionActivationTarget(cacheSession)){
      debugLog('Debug: surface render cache restore rejected for inactive session', {
        tabId: cacheSession.tabId || null,
        reason: meta?.reason || null
      });
      return false;
    }
    return Shared.componentLifecycle?.validateRenderCache?.(cache, meta, {
      componentKey: 'surface',
      graph: { selectors: ['#surfaceSvg', 'svg', 'canvas'], markupPattern: /(<svg\b|id=["']surfaceSvg["']|<canvas\b)/i },
      graphFallbackSections: ['stats', 'message'],
      requiredSections: [],
      requireGraph: true
    }) ?? !!cache;
  };

  surface.isIdleForSnapshot = function isIdleForSnapshot(meta = {}){
    const owner = resolveSurfaceRenderCacheSession(meta, { create: false }) || getActiveSurfaceSessionForState();
    const rotationActive = !!(owner?.tabId && plot3d.isRotationGestureActiveForTab?.(owner.tabId, 'surface'));
    const drawInFlight = Math.max(0, Number(owner?.timers?.drawInFlight) || 0);
    if(owner && !isSurfaceSessionActive(owner)){
      return drawInFlight === 0
        && !owner.state?.drawPending
        && !owner.timers?.rotationPending
        && !owner.timers?.rotationActive
        && !rotationActive;
    }
    return drawInFlight === 0
      && !state.drawPending
      && !owner?.timers?.rotationPending
      && !owner?.timers?.rotationActive
      && !rotationActive;
  };

  surface.awaitReadyForSnapshot = function awaitReadyForSnapshot(meta = {}){
    return Shared.componentLifecycle?.awaitReadyForSnapshot?.(surface, { ...meta, componentKey: 'surface' })
      || Promise.resolve({ ok: true, skipped: true, reason: 'missing-componentLifecycle' });
  };

  surface.rehydrateGraphInteractions = function rehydrateGraphInteractions(meta = {}){
    const session = resolveSurfaceRenderCacheSession(meta, { create: false });
    const root = meta.root || resolveSurfaceRoot(session?.tabId || meta.tab || meta.tabId || null);
    const svg = root?.querySelector?.('#surfaceSvg') || state.svg || meta.svgs?.find?.(node => node?.id === 'surfaceSvg') || null;
    if(!svg || !session){ return false; }
    const textReady = rehydrateSurfaceInlineTextInteractions(svg, session);
    const title = svg.querySelector?.('[data-font-role="graphTitle"]') || null;
    const titleDragReady = !title
      || Shared.rehydrateLabelDrag?.(title, svg, {
        owner: session,
        tabId: session.tabId,
        onPositionChange: position => patchSurfaceLabelPosition(session, 'title', {
          x: position.x,
          y: position.y,
          relX: position.relX,
          relY: position.relY
        }, { reason: 'surface-title-position' })
      }) === true;
    if(session.refs?.svg !== svg || typeof session.refs?.rotationRenderer !== 'function'){
      syncSurfaceGeometryPoolsFromDom('render-cache-interaction-rehydrate', session, svg);
      if(!bindSurfaceRotationRenderer(session, svg)){ return false; }
    }
    if(!bindSurface3dRotationControls(svg, 'surface-cache-rehydrate', session)){ return false; }
    bindSurfaceLegendInteractions(svg.querySelector?.('g.surface-legend'), svg, { ownerSession: session });
    return textReady && titleDragReady;
  };

  surface.restoreRenderCache = function restoreRenderCache(cache, _meta = {}){
    if(!cache){ return false; }
    if(cache.__graphitixRenderCache?.frameLayoutVersion !== plot3d.FRAME_LAYOUT_VERSION
      || cache.__graphitixRenderCache?.pointModelVersion !== SURFACE_POINT_MODEL_VERSION){ return false; }
    const cacheSession = resolveSurfaceRenderCacheSession(_meta, { create: false });
    if(cacheSession && !isSurfaceSessionActive(cacheSession) && !isSurfaceSessionActivationTarget(cacheSession)){
      debugLog('Debug: surface render cache restore skipped for inactive session', {
        tabId: cacheSession.tabId || null,
        reason: _meta?.reason || null
      });
      return false;
    }
    const graphCachePayload = cache?.[cache?.__graphitixRenderCache?.graphicKey] || cache?.svg || cache?.plot || cache?.preview || cache?.graph || cache?.stage;
    cacheDom();
    Shared.graphViewport.restoreSvgRootState(state.svg, cache.svgRootState, {
      attributes: SURFACE_SVG_ROOT_ATTRIBUTES,
      styles: ['display']
    });
    const restoredSvg = restoreChildren(state.svg, graphCachePayload);
    if(restoredSvg){
      migrateLegacySurfaceLegendGradient(state.svg, buildSurfaceScaleGradientId(cacheSession?.tabId, state.svg));
      (chartStyle.rehydrateContentViewports || chartStyle.rehydrateLegendViewports)?.(state.svg);
    }
    const payloadStatsModel = normalizeSurfaceStatsPanelModel(
      _meta?.payload?.config?.statsPanelModel
        || _meta?.payload?.stats?.statsPanelModel
        || {}
    );
    const sessionStatsModel = normalizeSurfaceStatsPanelModel(
      cacheSession?.results?.statsPanelModel
        || cacheSession?.state?.statsPanelModel
        || {}
    );
    const durableStatsModel = surfaceStatsPanelModelHasContent(payloadStatsModel)
      ? payloadStatsModel
      : sessionStatsModel;
    let restoredStats = true;
    if(surfaceStatsPanelModelHasContent(durableStatsModel)){
      const cachedFigureSummary = !!(
        restoredSvg
        && state.svg?.querySelector?.('g[data-stats-figure-summary="1"]')
      );
      restoredStats = restoreSurfaceStatsPanelModel(durableStatsModel, cacheSession, {
        // The cache already contains the complete summary SVG projection. Rebuild
        // the report panel and registry, but do not schedule a second projection.
        scheduleFigureSummary: !cachedFigureSummary
      });
    }else if(cacheSession?.results?.lastStats || cacheSession?.state?.lastStats || state.lastStats){
      updateStats(cacheSession?.results?.lastStats || cacheSession?.state?.lastStats || state.lastStats);
      restoredStats = true;
    }else if(cache.stats){
      restoredStats = restoreChildren(state.statsEl, cache.stats);
      if(restoredStats){
        Shared.statsTable?.rehydrateExportControls?.(state.statsEl);
      }
    }
    const restoredMessage = restoreChildren(state.messageEl, cache.message);
    if(restoredSvg){
      if(cacheSession?.refs){
        cacheSession.refs.svg = state.svg;
        cacheSession.refs.rotationRenderer = null;
      }
      setSurfaceRotationModel(cacheSession, cache.rotationModel || null);
      syncSurfaceGeometryPoolsFromDom('render-cache-restore', cacheSession, state.svg);
      bindSurfaceRotationRenderer(cacheSession, state.svg);
      bindSurface3dRotationControls(state.svg, 'surface-restore', cacheSession);
      bindSurfaceLegendInteractions(state.svg.querySelector?.('g.surface-legend'), state.svg, {
        ownerSession: cacheSession
      });
    }
    const restored = restoredSvg || restoredStats || restoredMessage;
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: surface render cache restored', {
        restored,
        svg: restoredSvg,
        stats: restoredStats,
        message: restoredMessage,
        svgRootState: !!cache.svgRootState
      });
    }
    return restored;
  };

  surface.__getState = () => state;
  surface.__testHooks = Object.assign({}, surface.__testHooks, {
    buildFigureSummary: info => buildSurfaceFigureSummary(info || {}),
    resolveRenderImpact: (options, fallback) => resolveSurfaceRenderImpact(options, fallback),
    sanitizeDrawOptions: (options, owner) => sanitizeSurfaceDrawOptions(options, owner),
    resolveDrawableFrame: targetEl => resolveSurfaceDrawableFrame(targetEl),
    resolve3dFrame: drawableFrame => resolveSurface3dFrame(drawableFrame),
    resolveLegendMetrics: options => resolveSurfaceLegendMetrics(options),
    resolvePlotMargins: options => resolveSurfacePlotMargins(options),
    parseSurfaceTable: options => parseSurfaceTable(options || {}),
    parseLimits: Object.freeze({ maxPoints: SURFACE_MAX_PARSE_POINTS }),
    renderLegend: (svg, options) => renderLegend(svg, options),
    createColorScale: colorScaleFactory,
    applySavedFontStyle: node => applySavedFontStyle(node),
    normalizeRotationModel: model => normalizeSurfaceRotationModel(model),
    bindRotationRenderer: (session, svg, model) => bindSurfaceRotationRenderer(session, svg, model),
    syncGeometryPoolsFromDom: (reason, session, svg) => syncSurfaceGeometryPoolsFromDom(reason, session, svg),
    getSession: tabLike => getSurfaceSession(tabLike || getSurfaceProjectionTabId() || null, { reason: 'surface-test-session' }, { create: false }),
    captureStatsPanelForOwner: tabLike => {
      const session = getSurfaceSession(tabLike || getSurfaceProjectionTabId() || null, { reason: 'surface-test-stats-capture' }, { create: false });
      return session ? cloneSimple(captureSurfaceStatsPanelModel(null, session)) : null;
    },
    restoreStatsPanelForOwner: tabLike => {
      const session = getSurfaceSession(tabLike || getSurfaceProjectionTabId() || null, { reason: 'surface-test-stats-restore' }, { create: false });
      const model = session?.results?.statsPanelModel || session?.state?.statsPanelModel || null;
      return session ? restoreSurfaceStatsPanelModel(model, session) : false;
    }
  });

  surface.destroy = function destroy(){
    try{
      if(state.layout && typeof state.layout.destroy === 'function'){
        try{ state.layout.destroy(); }catch(e){ debugLog('Debug: surface layout.destroy failed', { message: e?.message || String(e) }); }
      }
      // remove any DOM listeners we attached
      try{
        if(Array.isArray(state._listeners)){
          for(let i = 0; i < state._listeners.length; i += 1){
            const rec = state._listeners[i];
            try{ if(rec && rec.node && typeof rec.node.removeEventListener === 'function'){ rec.node.removeEventListener(rec.type, rec.handler, rec.options); } }catch(e){ /* ignore */ }
          }
        }
      }catch(e){ /* ignore */ }

      // remove registered hot hooks
      try{
        if(Array.isArray(state._hotHooks) && state.hot){
          for(let i = 0; i < state._hotHooks.length; i += 1){
            const h = state._hotHooks[i];
            try{ if(h && typeof state.hot.removeHook === 'function'){ state.hot.removeHook(h.name, h.fn); } }catch(e){ /* ignore */ }
          }
        }
      }catch(e){ /* ignore */ }
      if(surfaceAutoDrawManager){
        try{
          if(typeof surfaceAutoDrawManager.dispose === 'function'){
            surfaceAutoDrawManager.dispose();
          } else if(typeof surfaceAutoDrawManager.destroy === 'function'){
            surfaceAutoDrawManager.destroy();
          }
        }catch(e){ debugLog('Debug: surface autoDrawManager cleanup failed', { message: e?.message || String(e) }); }
        surfaceAutoDrawManager = null;
      }
      if(state.svg){
        try{ while(state.svg.firstChild){ state.svg.removeChild(state.svg.firstChild); } }catch(e){ /* noop */ }
      }
      // clear pooled elements arrays
      try{ if(Array.isArray(state._facePool)){ state._facePool.length = 0; state._facePoolUsed = 0; } }catch(e){}
      try{ if(Array.isArray(state._pointPool)){ state._pointPool.length = 0; state._pointPoolUsed = 0; } }catch(e){}
      try{ resolveSurfaceOverlay('destroy'); }catch(e){}
      if(fontControls && typeof fontControls.disableForSvg === 'function'){
        try{ fontControls.disableForSvg(state.svg, { scopeId: 'surface' }); }catch(e){}
      }
      // clear heavy references to allow GC
      state.hot = null;
      state.layout = null;
      state.svg = null;
      state.svgBox = null;
      state.statsEl = null;
      state.messageEl = null;
      state.exportContainer = null;
      state.renderRow = null;
      state.renderButton = null;
      state.autoDrawNotice = null;
      state.scheduleDraw = () => {};
      state.controls = {};
      state.axisSelects = { x: null, y: null, z: null };
      state.axisMap = { x: 0, y: 1, z: 2 };
      // clear cached color factories
      surface.ready = false;
      debugLog('Debug: surface destroyed');
    }catch(err){
      console.error('surface.destroy error', err);
    }
  };

  if(typeof module !== 'undefined' && module.exports){
    module.exports = surface;
  }




  Shared.graphPresentationToolbar?.register?.('surface', {
    titlePositions(tabId){
      const owner = surfaceSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      const positions = normalizeSurfaceLabelPositions(owner.state.labelPositions);
      return { positions: { title: positions.title || null }, roles: ['title'] };
    },
    commitTitlePosition(tabId, role, value){
      const owner = surfaceSessionsByTabId.get(tabId);
      if(owner?.state) commitSurfaceLabelPosition(owner, role, value);
    }
  });

  surface.executeDesktopCommand = function executeDesktopCommand(command){
    const action = surface.__desktopCommandActions?.[command];
    if (typeof action !== 'function') {
      return { status: 'skipped', reason: 'component-command-unavailable' };
    }
    return action() || { status: 'handled' };
  };
})(window);
