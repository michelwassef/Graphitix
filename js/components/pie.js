// Pie/Proportion Graph component module
// Exposes: window.Components.pie = { init(root), draw(), save(), saveAs(), open() }
(function(global){
  'use strict';
  const NS='http://www.w3.org/2000/svg';
  const Shared = global.Shared = global.Shared || {};
  if((typeof Shared.componentLifecycle?.createSessionShapeGuard !== 'function'
    || typeof Shared.componentLifecycle?.bindOwnerControlHandler !== 'function') && typeof require === 'function'){
    require('../shared/componentLifecycle.js');
  }
  const Components = global.Components = global.Components || {};

  function pieDebug(message, ...rest){
    if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
      return;
    }
    if(typeof console !== 'undefined' && typeof console.debug === 'function'){
      if(rest.length){
        console.debug(message, ...rest);
      }else{
        console.debug(message);
      }
    }
  }
  const pie = Components.pie = Components.pie || {};

  function resolvePieRenderImpact(options = {}, fallback = 'analysis'){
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

  function isPiePresentationDraw(options = {}){
    return Shared.componentLifecycle?.isPresentationOnlyDraw?.({
      renderImpact: resolvePieRenderImpact(options)
    }) === true;
  }

  function sanitizePieDrawOptions(options = {}, owner = {}){
    const source = options && typeof options === 'object' ? options : {};
    const renderImpact = resolvePieRenderImpact(source);
    const sanitized = Shared.componentLifecycle?.sanitizeComponentDrawOptions?.('pie', {
      ...source,
      renderImpact
    }, owner) || {
      ...source,
      renderImpact,
      tabId: owner?.tabId || source.tabId || undefined,
      reason: source.reason || owner?.reason || 'pie-draw'
    };
    sanitized.renderImpact = resolvePieRenderImpact(sanitized, renderImpact);
    if(Object.prototype.hasOwnProperty.call(source, 'viewOnly') || isPiePresentationDraw({ renderImpact })){
      sanitized.viewOnly = isPiePresentationDraw(sanitized);
    }
    return sanitized;
  }

  function getPieRuntimeOwner(){
    return Shared.componentLifecycle?.createRuntimeOwner?.(pie, { componentKey: 'pie' }) || null;
  }

  function resolvePieOwnedRuntimeSnapshot(snapshot = null, meta = {}){
    const owner = getPieRuntimeOwner();
    return owner?.bind(snapshot || null, {
      ...(meta || {}),
      componentKey: 'pie',
      reason: meta?.reason || 'pie-owned-runtime-resolve'
    }) || null;
  }

  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const fontControls = Shared.fontControls = Shared.fontControls || {};
  const notesHelper = Shared.notes = Shared.notes || {};
  if(typeof notesHelper.mountFoldable !== 'function' && typeof require === 'function'){
    try{
      require('../shared/notes.js');
    }catch(err){
      pieDebug('Debug: pie component notes helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataViewsApi = Shared.dataViews = Shared.dataViews || {};
  if(typeof dataViewsApi.createManager !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataViews.js');
    }catch(err){
      pieDebug('Debug: pie component dataViews helper require failed', { message: err?.message || String(err) });
    }
  }
  const notesState = { text: '', open: false, control: null };
  const exportFontStyles = (scopeId, options) => (fontControls && typeof fontControls.exportScopeStyles === 'function')
    ? fontControls.exportScopeStyles(scopeId, options)
    : null;
  const importFontStyles = (scopeId, styles, options) => {
    if(fontControls && typeof fontControls.importScopeStyles === 'function'){
      fontControls.importScopeStyles(scopeId, styles, { prune: true, ...(options || {}) });
    }
  };
  const axisControls = Shared.axisControls = Shared.axisControls || {};
  const formControls = Shared.formControls = Shared.formControls || {};
  pie.__installed = true; // signal to legacy code to skip
  pie.ready = false;
  if(!Shared.tableImport || typeof Shared.tableImport.openFile !== 'function'){
    pieDebug('Debug: pie component awaiting Shared.tableImport helpers'); // Debug: table import helper check
  }

  const ensureGraphViewport = Shared.graphViewport?.createEnsurer
    ? Shared.graphViewport.createEnsurer('pie')
    : (svg, options = {}) => {
      const fn = Shared.ensureGraphViewport || Shared.autoResizeSvg || global.ensureGraphViewport || global.autoResizeSvg;
      if(typeof fn === 'function'){
        fn(svg, { component: 'pie', debugLabel: 'pie-viewport-fallback', ...options });
        return;
      }
      pieDebug('Debug: pie ensureGraphViewport helper missing', {
        hasShared: !!Shared,
        hasAutoResize: typeof Shared?.autoResizeSvg === 'function'
      });
    };
  pieDebug('Debug: pie graph viewport helper configured', {
    hasGraphViewport: typeof Shared.graphViewport?.ensure === 'function',
    usesFactory: typeof Shared.graphViewport?.createEnsurer === 'function'
  });

  const PIE_DEFAULT_ROWS = 100;
  const PIE_DEFAULT_COLS = 6;
  const PIE_DATA_VIEW_MAX = 15;
  const DEFAULT_PIE_FONT_SIZE_PT = 12;
  const PIE_RESIZE_PREVIEW_PHASES = new Set(['start', 'move', 'observe']);
  const PIE_RESIZE_FINALIZE_PHASES = new Set(['end', 'reset', 'undo', 'redo', 'programmatic']);
  const TAU = Math.PI * 2;
  let emptyPayloadTemplate = null;

  function seedPieDefaultHeaderRow(matrix){
    if(!Array.isArray(matrix) || !Array.isArray(matrix[0])){
      return matrix;
    }
    const headerRow = matrix[0];
    if(headerRow.length > 0){
      headerRow[0] = 'Category';
    }
    if(headerRow.length > 1){
      headerRow[1] = 'Value';
    }
    if(headerRow.length > 2){
      headerRow[2] = 'Expected';
    }
    return matrix;
  }

  function ensurePieDefaultHeaderRow(hotInstance){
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
    const desired = ['Category', 'Value', 'Expected'];
    const colCount = Math.max(typeof hot.countCols === 'function' ? hot.countCols() : headerRow.length, desired.length);
    const changes = [];
    for(let col = 0; col < Math.min(desired.length, colCount); col += 1){
      const current = headerRow[col] != null ? String(headerRow[col]).trim() : '';
      if(!current){
        changes.push([0, col, desired[col]]);
      }
    }
    if(!changes.length){
      return false;
    }
    hot.setDataAtCell(changes, 'pie-default-header-seed');
    return true;
  }

  function cloneSimple(value){
    if(!value) return null;
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      console.error('pie cloneSimple error', err);
      return null;
    }
  }

  function ensureEmptyPayloadTemplate(){
    const session = getActivePieSessionForState();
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
    emptyPayloadTemplate = { type: 'pie', config: {} };
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
  }
  const DEFAULT_AXIS_COLOR = '#000000';
  const DEFAULT_MINOR_TICK_SUBDIVISIONS = Number.isFinite(chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS)
    ? chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS
    : 3;
  const PIE_STATS_DEFAULT_CORRECTION = 'holm';
  const PIE_STATS_CORRECTION_KEYS = Object.freeze([
    'none', 'bonferroni', 'holm', 'holm-sidak', 'sidak', 'hochberg', 'bh', 'by'
  ]);
  const PIE_STATS_CORRECTION_KEY_SET = new Set(PIE_STATS_CORRECTION_KEYS);
  const PIE_STATS_DEFAULT_SCOPE = 'gof';
  const PIE_STATS_DEFAULT_TEST = 'chi-square';
  const PIE_STATS_DEFAULT_SPARSE_THRESHOLD = 5;

  function pieDebugEnabled(){
    return typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
  }

  function createDefaultPieStatsConfig(){
    return {
      scope: PIE_STATS_DEFAULT_SCOPE,
      test: PIE_STATS_DEFAULT_TEST,
      correction: PIE_STATS_DEFAULT_CORRECTION,
      sparseThreshold: PIE_STATS_DEFAULT_SPARSE_THRESHOLD,
      yatesCorrection: false,
      referenceColumn: null,
      valueColumn: null,
      expectedColumn: null,
      selectedCols: new Set(),
      requestedSelectedCols: new Set(),
      selectionInitialized: false,
      customPairs: new Set(),
      advancedOpen: false,
      resultsTab: 'overall',
      advisor: {
        open: false,

        answers: {}
      },
      contextSignature: null,
      lastRunSignature: null,
      pending: false,
      controlsSignature: null,
      restorePending: null
    };
  }

  function createImmutablePieDefaultStatsPayload(){
    return {
      scope: PIE_STATS_DEFAULT_SCOPE,
      test: PIE_STATS_DEFAULT_TEST,
      correction: PIE_STATS_DEFAULT_CORRECTION,
      sparseThreshold: PIE_STATS_DEFAULT_SPARSE_THRESHOLD,
      yatesCorrection: false,
      referenceColumn: null,
      valueColumn: null,
      expectedColumn: null,
      selectedColumns: [],
      selectionInitialized: false,
      customPairs: [],
      advancedOpen: false,
      resultsTab: 'overall',
      advisor: {
        open: false,

        answers: {}
      },
      resultsModel: null,
      reportModel: null,
      contextSignature: null,
      lastRunSignature: null
    };
  }

  function createImmutablePieDefaultConfig(){
    return {
      title: 'Proportion graph',
      chartType: 'pie',
      stackOrder: 'bottom-up',
      stackWidthFraction: null,
      showPercents: false,
      showTotal: false,
      showFrame: false,
      showLegend: true,
      showStatsSummary: false,
      startAngle: '0',
      borderColor: '#ffffff',
      borderWidth: 0,
      outerBorderEnabled: false,
      outerBorderColor: '#000000',
      outerBorderWidth: '0',
      fontSize: String(DEFAULT_PIE_FONT_SIZE_PT),
      fontStyles: null,
      valueColumn: '',
      expectedColumn: '',
      stats: createImmutablePieDefaultStatsPayload(),
      colors: {},
      colorScheme: Shared.colorSchemes?.getDefaultSchemeId?.('pie') || 'normal',
      axis: createDefaultAxisSettings(),
      notes: {
        text: '',
        open: false
      },
      labelPositions: {
        title: null,
        legend: null,
        stats: null
      }
    };
  }


  function attachPieSelectAutoSize(select, label){
    if(!select){ return; }
    if(typeof formControls.attachSelectAutoSize === 'function'){
      formControls.attachSelectAutoSize(select, label || 'pie');
      return;
    }
    const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    const watcher = typeof formControls.watchSelectAutoSize === 'function' ? formControls.watchSelectAutoSize : null;
    const autoSizer = typeof formControls.autoSizeSelect === 'function' ? formControls.autoSizeSelect : null;
    const contextLabel = label || 'pie';
    try{
      if(watcher){
        watcher(select);
        if(debugEnabled){
          pieDebug('Debug: pie select auto-size watcher attached', {
            id: select.id || null,
            label: contextLabel
          });
        }
      }else if(autoSizer){
        autoSizer(select);
        if(debugEnabled){
          pieDebug('Debug: pie select auto-size applied without watcher', {
            id: select.id || null,
            label: contextLabel
          });
        }
      }else if(debugEnabled){
        pieDebug('Debug: pie select auto-size helper unavailable', {
          id: select.id || null,
          label: contextLabel
        });
      }
    }catch(err){
      if(debugEnabled){
        pieDebug('Debug: pie select auto-size attach error', {
          id: select.id || null,
          label: contextLabel,
          error: err?.message || String(err)
        });
      }
    }
  }

  function createDefaultAxisSettings(){
    return {
      strokeWidth: 1,
      color: DEFAULT_AXIS_COLOR,
      prismAxisTargetPx: null,
      cartesianFrameLayout: null,
      x: { tickInterval: null, majorTickLength: null, labelAngle: null, minorTicks: false, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, minorTickSpacing: 'auto' },
      y: { tickInterval: null, majorTickLength: null, minorTicks: false, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, minorTickSpacing: 'auto' }
    };
  }

  function normalizePieAxisLengthTarget(value){
    const x=Number(value?.x),y=Number(value?.y);
    return Number.isFinite(x)&&x>0&&Number.isFinite(y)&&y>0?{x,y}:null;
  }

  function normalizeOwnedAxisSettings(settings){
    const source = settings && typeof settings === 'object' ? settings : {};
    const normalizeAxis = (value, options = {}) => {
      const axis = value && typeof value === 'object' ? value : {};
      const tickInterval = Number(axis.tickInterval);
      const normalized = {
        tickInterval: axis.tickInterval === null || axis.tickInterval === undefined || axis.tickInterval === ''
          ? null
          : (Number.isFinite(tickInterval) && tickInterval > 0 ? tickInterval : null),
        majorTickLength: chartStyle.normalizeOptionalMajorTickLength(axis.majorTickLength),
        minorTicks: !!axis.minorTicks,
        minorTickSubdivisions: chartStyle.normalizeMinorTickCount(axis.minorTickSubdivisions),
        minorTickExtent: chartStyle.normalizeMinorTickExtent(axis.minorTickExtent),
        minorTickSpacing: chartStyle.normalizeMinorTickSpacing(axis.minorTickSpacing)
      };
      if(options.includeLabelAngle === true){
        normalized.labelAngle = chartStyle.normalizeOptionalXAxisLabelAngle(axis.labelAngle);
      }
      return normalized;
    };
    const strokeWidth = Number(source.strokeWidth);
    return {
      strokeWidth: Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 1,
      color: typeof source.color === 'string' && source.color.trim() ? source.color : DEFAULT_AXIS_COLOR,
      prismAxisTargetPx: normalizePieAxisLengthTarget(source.prismAxisTargetPx),
      cartesianFrameLayout: Shared.cartesianLayout.resolveEditableFrameLayout(source.cartesianFrameLayout||source.prismFrameGeometry),
      x: normalizeAxis(source.x, { includeLabelAngle: true }),
      y: normalizeAxis(source.y)
    };
  }

  function ensureAxisSettings(){
    state.axisSettings = normalizeOwnedAxisSettings(state.axisSettings);
    return state.axisSettings;
  }

  function resolveAxisSettingsForOwner(session = null){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    if(owner && !isPieSessionActive(owner)){
      return normalizeOwnedAxisSettings(owner.state?.axisSettings);
    }
    return ensureAxisSettings();
  }

  function mutateAxisSettingsForOwner(session, reason, mutation){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    const ownerIsActive = !owner || isPieSessionActive(owner);
    const source = ownerIsActive ? ensureAxisSettings() : owner.state?.axisSettings;
    const next = normalizeOwnedAxisSettings(source);
    mutation(next);
    const normalized = normalizeOwnedAxisSettings(next);
    if(owner?.state){
      owner.state.axisSettings = cloneSimple(normalized);
      owner.updatedAt = Date.now();
    }
    if(ownerIsActive){
      state.axisSettings = normalized;
    }
    pieDebug('Debug: pie axis settings committed', {
      tabId: owner?.tabId || null,
      reason: reason || null,
      axisSettings: normalized
    });
    return { owner, settings: normalized };
  }

  function scheduleAxisSettingsDraw(result, reason, renderImpact = 'layout'){
    return schedulePieDrawForSession(result?.owner || getActivePieSessionForState(), { reason, renderImpact });
  }

  function getAxisTickInterval(axis, session = null){
    if(axis !== 'x' && axis !== 'y'){ return null; }
    const settings = resolveAxisSettingsForOwner(session);
    const raw = settings[axis]?.tickInterval;
    if(raw === null || raw === undefined || raw === ''){
      return null;
    }
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  }

  function updateAxisTickSetting(axis, value, owner, setting = 'interval'){
    if(axis !== 'y' || !owner?.state?.axisSettings?.[axis]) return false;
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner.tabId);
    const reason = 'pie-axis-tick-' + setting;
    return Shared.styleUndo.commitAxisTickSetting({
      tab, axis, value, setting,
      read: () => setting === 'interval'
        ? { interval: owner.state.axisSettings[axis].tickInterval ?? null }
        : { [setting]: owner.state.axisSettings[axis][setting] ?? null },
      isLive: () => pieSessionsByTabId.get(owner.tabId) === owner && owner.state.controls.chartType === 'stacked',
      captureInitialPayload: () => pie.getPayload({ tab, tabId: owner.tabId }),
      project(snapshot){
        const settings = owner.state.axisSettings;
        owner.state.axisSettings = { ...settings, [axis]: { ...settings[axis], ...(setting === 'interval' ? { tickInterval: snapshot.interval } : { [setting]: snapshot[setting] }) } };
        owner.updatedAt = Date.now();
        if(isPieSessionActive(owner)) state.axisSettings = cloneSimple(owner.state.axisSettings);
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('pie', { tabId: owner.tabId, reason });
        if(isPieSessionActive(owner)){
          schedulePieDrawForSession(owner, { reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
        }
      }
    });
  }

  function getAxisMajorTickLength(axis, session = null){
    if(axis !== 'x' && axis !== 'y'){ return null; }
    const settings = resolveAxisSettingsForOwner(session);
    const storedValue = settings[axis]?.majorTickLength;
    if(storedValue === null || storedValue === undefined || storedValue === ''){ return null; }
    const numeric = Number(storedValue);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null;
  }

  function updateAxisMajorTickLength(axis, value, session = null){
    if(axis !== 'x' && axis !== 'y'){ return; }
    const numeric = Number(value);
    const nextValue = value === null || value === undefined || value === ''
      ? null
      : (Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null);
    const current = getAxisMajorTickLength(axis, session);
    if(current === nextValue){ return; }
    const result = mutateAxisSettingsForOwner(session, `pie-${axis}-major-tick-length-change`, settings => {
      settings[axis].majorTickLength = nextValue;
    });
    pieDebug('Debug: pie major tick length updated',{ axis, majorTickLength: nextValue });
    scheduleAxisSettingsDraw(result, `pie-${axis}-major-tick-length-change`);
  }

  function getXAxisTickLabelAngle(session = null){
    return chartStyle.normalizeOptionalXAxisLabelAngle(resolveAxisSettingsForOwner(session).x?.labelAngle);
  }

  function updateXAxisTickLabelAngle(value, session = null){
    const owner = session || getActivePieSessionForState();
    if(owner && !isPieSessionActive(owner)){
      pieDebug('Debug: pie x tick label angle ignored for inactive owner', { tabId: owner.tabId || null });
      return;
    }
    const result = mutateAxisSettingsForOwner(owner, 'pie-axis-x-label-angle', settings => {
      settings.x.labelAngle = chartStyle.normalizeOptionalXAxisLabelAngle(value);
    });
    pieDebug('Debug: pie x tick label angle updated',{ angle: result.settings.x.labelAngle, tabId: result.owner?.tabId || null });
    schedulePieViewRefresh('pie-axis-x-label-angle', { tabId: result.owner?.tabId || null, userInitiated: true, renderImpact: 'layout' });
  }

  function getOwnedMinorTickSettings(axis, owner){
    return owner?.state?.axisSettings?.[axis] || null;
  }

  function getAxisStrokeWidthBase(session = null){
    return resolveAxisSettingsForOwner(session).strokeWidth;
  }

  function updateAxisStrokeWidth(value, session = null){
    const result = mutateAxisSettingsForOwner(session, 'pie-axis-stroke-width-change', settings => {
      const numeric = Number(value);
      settings.strokeWidth = Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
    });
    pieDebug('Debug: pie axis stroke width updated',{ strokeWidth: result.settings.strokeWidth });
    const tabId = result.owner?.tabId || getPieProjectionTabId() || null;
    schedulePieViewRefresh('pie-axis-stroke-width-change', { tabId, renderImpact: 'layout' });
  }

  function getAxisColor(session = null){
    return resolveAxisSettingsForOwner(session).color || DEFAULT_AXIS_COLOR;
  }

  function updateAxisColor(value, session = null){
    const result = mutateAxisSettingsForOwner(session, 'pie-axis-color-change', settings => {
      settings.color = typeof value === 'string' && value.trim() ? value : DEFAULT_AXIS_COLOR;
    });
    pieDebug('Debug: pie axis color updated',{ color: result.settings.color });
    const tabId = result.owner?.tabId || getPieProjectionTabId() || null;
    const svg = getPieNodeById('pieSvg', tabId) || getPieNodeById('pieSvg');
    const projected = Shared.visualProjection?.apply?.(svg, {
      component: 'pie',
      channel: 'axis',
      tabId,
      attributes: { stroke: result.settings.color }
    });
    if(!projected){
      schedulePieViewRefresh('pie-axis-color-change', { tabId, renderImpact: 'paint' });
    }
  }

  function buildPieAxisControlConfig(axis, ownerSession = null, axisMeta = {}){
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    return {
      axis,
      scopeId: 'pie',
      tabId: owner?.tabId || null,
      getTickInterval: () => owner?.state?.axisSettings?.[axis]?.tickInterval ?? null,
      getEffectiveTickInterval: () => axisMeta?.effectiveTickInterval ?? null,
      getMajorTickLength: () => getAxisMajorTickLength(axis, owner),
      onMajorTickLengthChange: value => updateAxisMajorTickLength(axis, value, owner),
      getTickLabelAngle: () => axis === 'x' ? getXAxisTickLabelAngle(owner) : null,
      onTickLabelAngleChange: value => { if(axis === 'x'){ updateXAxisTickLabelAngle(value, owner); } },
      isTickLabelAngleSupported: () => axis === 'x',
      isMajorTickLengthSupported: () => true,
      majorTickLengthPlaceholder: 'Auto',
      getThickness: () => getAxisStrokeWidthBase(owner),
      getColor: () => getAxisColor(owner),
      isTickIntervalEnabled: () => axis === 'y',
      getTickIntervalDisabledMessage: () => 'Tick interval is managed automatically for categorical axes.',
      tickPlaceholder: 'Auto',
      onTickIntervalChange: value => updateAxisTickSetting(axis, value, owner),
      getMinorTicksEnabled: () => getOwnedMinorTickSettings(axis, owner)?.minorTicks === true,
      onMinorTicksChange: value => updateAxisTickSetting(axis, value, owner, 'minorTicks'),
      isMinorTicksSupported: () => axis === 'y',
      getMinorTickSubdivisions: () => chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings(axis, owner)?.minorTickSubdivisions),
      onMinorTickSubdivisionsChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickSubdivisions'),
      getMinorTickExtent: () => chartStyle.normalizeMinorTickExtent(getOwnedMinorTickSettings(axis, owner)?.minorTickExtent),
      onMinorTickExtentChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickExtent'),
      getMinorTickSpacing: () => getOwnedMinorTickSettings(axis, owner)?.minorTickSpacing ?? null,
      onMinorTickSpacingChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickSpacing'),
      onThicknessChange: value => updateAxisStrokeWidth(value, owner),
      onColorChange: value => updateAxisColor(value, owner)
    };
  }

  function applyAxisSettings(settings){
    const base = createDefaultAxisSettings();
    if(settings && typeof settings === 'object'){
      base.prismAxisTargetPx=normalizePieAxisLengthTarget(settings.prismAxisTargetPx);
      base.cartesianFrameLayout=Shared.cartesianLayout.resolveEditableFrameLayout(settings.cartesianFrameLayout||settings.prismFrameGeometry);
      const strokeCandidate = Number(settings.strokeWidth ?? settings.axisThickness);
      if(Number.isFinite(strokeCandidate) && strokeCandidate > 0){
        base.strokeWidth = strokeCandidate;
      }
      if(typeof settings.color === 'string' && settings.color.trim()){
        base.color = settings.color;
      }
      const xInterval = settings.tickIntervalX ?? settings.xTickInterval ?? settings?.x?.tickInterval ?? null;
      const yInterval = settings.tickIntervalY ?? settings.yTickInterval ?? settings?.y?.tickInterval ?? null;
      base.x.tickInterval = xInterval === '' ? null : xInterval;
      base.y.tickInterval = yInterval === '' ? null : yInterval;
      const xMajorTickLength = settings.majorTickLengthX ?? settings.xMajorTickLength ?? settings?.x?.majorTickLength ?? null;
      const yMajorTickLength = settings.majorTickLengthY ?? settings.yMajorTickLength ?? settings?.y?.majorTickLength ?? null;
      base.x.majorTickLength = chartStyle.normalizeOptionalMajorTickLength(xMajorTickLength);
      base.x.labelAngle = chartStyle.normalizeOptionalXAxisLabelAngle(settings.xLabelAngle ?? settings.labelAngleX ?? settings?.x?.labelAngle);
      base.y.majorTickLength = chartStyle.normalizeOptionalMajorTickLength(yMajorTickLength);
      base.x.minorTicks = !!(settings.minorTicksX ?? settings.x?.minorTicks ?? false);
      base.y.minorTicks = !!(settings.minorTicksY ?? settings.y?.minorTicks ?? false);
      const xMinorSubdiv = settings.minorTickSubdivisionsX ?? settings.minorSubdivisionsX ?? settings.x?.minorTickSubdivisions ?? settings.x?.minorSubdivisions ?? null;
      const yMinorSubdiv = settings.minorTickSubdivisionsY ?? settings.minorSubdivisionsY ?? settings.y?.minorTickSubdivisions ?? settings.y?.minorSubdivisions ?? null;
      base.x.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(xMinorSubdiv);
      base.y.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(yMinorSubdiv);
      for(const axis of ['x','y']) base[axis].minorTickExtent=chartStyle.readMinorTickExtent(settings,axis);
      for(const axis of ['x', 'y']){
        const field = 'minorTickSpacing' + axis.toUpperCase();
        base[axis].minorTickSpacing = chartStyle.normalizeMinorTickSpacing(
          Object.prototype.hasOwnProperty.call(settings, field) ? settings[field] : settings[axis]?.minorTickSpacing
        );
      }
    }
    state.axisSettings = normalizeOwnedAxisSettings(base);
    pieDebug('Debug: pie axis settings applied',{ settings: state.axisSettings });
  }

let state = {
    hot: null,
    root: null,
    scheduleDraw: null,
    fileName: 'pie.graph',
    titleText: 'Proportion graph',
    axisTitleOverrides: {},
    legendWidth: 120,
    colors: {},
    colorScheme: Shared.colorSchemes.getDefaultSchemeId('pie'),
    svgBox: null,
    layout: null,
    minSvgWidth: 0,
    axisSettings: createDefaultAxisSettings(),
    labelPositions: { title: null, legend: null, stats: null },
    columnSignature: null,
    statsDataModel: null,
    statsConfig: createDefaultPieStatsConfig(),
    colorSignature: null,
    xTickRotateVertical: false,
    applyingPayload: false,
    lockRatioEnforcePrevious: null,
    resizeState: {
      active: false,
      phase: null,
      dragging: false,
      observeMuteUntil: 0
    },
    controls: null
  };


  const pieSessionsByTabId = new Map();
  // Transient visible-DOM projection bridge. Durable state belongs to the owner session map.
  let projectedPieSession = null;

  // Compatibility bridge: visible-DOM projection tab id. Delete after every projection entrypoint receives explicit owner tab metadata.
  function getPieProjectionTabId(){
    return Shared.componentLifecycle?.resolveProjectionTabId?.(pie, projectedPieSession) || String(pie.__boundTabId || projectedPieSession?.tabId || '').trim();
  }

  function getPieProjectionSession(meta = {}, options = {}){
    const tabId = getPieProjectionTabId();
    if(!tabId){ return null; }
    return getPieSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'pie-projection-session' }, { create: options.create !== false });
  }

  function normalizePieSessionTabId(tabLike = null, meta = {}){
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
      || Shared.workspaceTabs?.getActiveSessionInfo?.('pie')?.tabId
      || getPieProjectionTabId()
      || '';
    return String(resolved || '').trim();
  }

  function clonePieStatsConfigForSession(config){
    if(!config || typeof config !== 'object'){
      return createDefaultPieStatsConfig();
    }
    const cloned = cloneSimple(config) || {};
    if(config.requestedSelectedCols instanceof Set || config.selectedCols instanceof Set){
      const selected = Array.from(config.requestedSelectedCols || config.selectedCols);
      delete cloned.requestedSelectedCols;
      cloned.selectedCols = selected;
      cloned.selectedColumns = selected;
    }else if(Array.isArray(config.selectedColumns) && !Array.isArray(cloned.selectedCols)){
      cloned.selectedCols = config.selectedColumns.slice();
    }
    if(config.customPairs instanceof Set){
      cloned.customPairs = Array.from(config.customPairs);
    }
    return cloned;
  }

  function normalizePieAdvisorState(value = {}){
    const source = value && typeof value === 'object' ? value : {};
    return {
      open: source.open === true,

      answers: source.answers && typeof source.answers === 'object' ? { ...source.answers } : {}
    };
  }

  function normalizePieStatsSettings(value = {}){
    const source = value && typeof value === 'object' ? value : {};
    const requested = source.requestedSelectedCols ?? source.selectedColumns ?? source.selectedCols;
    const selectedSource = requested instanceof Set ? Array.from(requested) : (Array.isArray(requested) ? requested : []);
    const customSource = source.customPairs instanceof Set
      ? Array.from(source.customPairs)
      : (Array.isArray(source.customPairs) ? source.customPairs : []);
    return {
      scope: sanitizePieStatsScope(source.scope),
      test: sanitizePieStatsTest(source.test),
      correction: sanitizePieStatsCorrection(source.correction),
      sparseThreshold: sanitizePieStatsSparseThreshold(source.sparseThreshold),
      yatesCorrection: source.yatesCorrection === true,
      referenceColumn: parsePieColumnIndex(source.referenceColumn),
      valueColumn: parsePieColumnIndex(source.valueColumn),
      expectedColumn: parsePieColumnIndex(source.expectedColumn),
      selectedCols: Array.from(selectedSource).map(Number).filter(value => Number.isInteger(value) && value >= 1).sort((a, b) => a - b),
      selectionInitialized: source.selectionInitialized === true || selectedSource.length > 0,
      customPairs: Array.from(customSource || []).map(String).filter(Boolean).sort(),
      advancedOpen: source.advancedOpen === true,
      resultsTab: sanitizePieStatsResultsTab(source.resultsTab),
      contextSignature: typeof source.contextSignature === 'string' ? source.contextSignature : null,
      lastRunSignature: typeof source.lastRunSignature === 'string' ? source.lastRunSignature : null
    };
  }

  function normalizePieStatsPanelModel(value = {}){
    const source = value && typeof value === 'object' ? value : {};
    return {
      resultsModel: source.resultsModel || null,
      reportModel: source.reportModel || null
    };
  }

  function pieStatsPanelNodeText(node){
    if(!node || typeof node !== 'object'){ return ''; }
    const own = node.type === 'text' ? String(node.text || '') : '';
    const children = Array.isArray(node.children) ? node.children.map(pieStatsPanelNodeText).join(' ') : '';
    return `${own} ${children}`.trim();
  }

  function pieStatsPanelNodeHasStatContent(node){
    if(!node || typeof node !== 'object'){ return false; }
    if(node.kind === 'stats-report' || node.type === 'stats-table'){ return true; }
    const className = typeof node.className === 'string' ? node.className : '';
    if(/(?:^|\s)(?:stats-table-card|stats-report-panel|stats-assumption-container)(?:\s|$)/.test(className)){ return true; }
    if(node.type === 'element' && String(node.tag || '').toLowerCase() === 'table'){ return true; }
    return Array.isArray(node.children) && node.children.some(pieStatsPanelNodeHasStatContent);
  }

  function pieStatsPanelModelHasContent(value = null){
    const model = normalizePieStatsPanelModel(value || {});
    if(pieStatsPanelNodeHasStatContent(model.reportModel)){ return true; }
    if(!pieStatsPanelNodeHasStatContent(model.resultsModel)){ return false; }
    const text = pieStatsPanelNodeText(model.resultsModel);
    return !/^(?:no data|expected values required|unable to compute)/i.test(text);
  }

  function composePieStatsConfig(settings = {}, advisor = {}, panelModel = {}){
    const normalized = normalizePieStatsSettings(settings);
    const panel = normalizePieStatsPanelModel(panelModel);
    return {
      scope: normalized.scope,
      test: normalized.test,
      correction: normalized.correction,
      sparseThreshold: normalized.sparseThreshold,
      yatesCorrection: normalized.yatesCorrection,
      referenceColumn: normalized.referenceColumn,
      valueColumn: normalized.valueColumn,
      expectedColumn: normalized.expectedColumn,
      selectedColumns: normalized.selectedCols.slice(),
      selectionInitialized: normalized.selectionInitialized,
      customPairs: normalized.customPairs.slice(),
      advancedOpen: normalized.advancedOpen,
      resultsTab: normalized.resultsTab,
      advisor: normalizePieAdvisorState(advisor),
      resultsModel: panel.resultsModel,
      reportModel: panel.reportModel,
      contextSignature: normalized.contextSignature,
      lastRunSignature: normalized.lastRunSignature
    };
  }

  function createDefaultPieDurableState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      // Retain legacy slice metadata for existing archive/saveback proofs.
      // No live rendering or editing consumer uses this record.
      prismSlicePresentation: normalizePiePrismSlicePresentation(src.prismSlicePresentation),
      prismRadialDiameterPx: Number.isFinite(Number(src.prismRadialDiameterPx)) && Number(src.prismRadialDiameterPx) > 0
        ? Number(src.prismRadialDiameterPx) : null,
      titleText: typeof src.titleText === 'string' ? src.titleText : 'Proportion graph',
      fileName: typeof src.fileName === 'string' && src.fileName.trim() ? src.fileName.trim() : 'pie.graph',
      axisTitleOverrides: normalizePieAxisTitleOverrides(src.axisTitleOverrides),
      legendWidth: Number.isFinite(Number(src.legendWidth)) ? Number(src.legendWidth) : 120,
      colors: cloneSimple(src.colors) || {},
      colorScheme: src.colorScheme || Shared.colorSchemes.getDefaultSchemeId('pie'),
      minSvgWidth: Number.isFinite(Number(src.minSvgWidth)) ? Number(src.minSvgWidth) : 0,
      axisSettings: cloneSimple(src.axisSettings || src.axis) || createDefaultAxisSettings(),
      labelPositions: normalizePieLabelPositions(src.labelPositions),
      columnSignature: src.columnSignature || null,
      stats: normalizePieStatsSettings(src.stats || {}),
      colorSignature: src.colorSignature || null,
      xTickRotateVertical: src.xTickRotateVertical === true,
      lockRatioEnforcePrevious: (src.lockRatioEnforcePrevious === true || src.lockRatioEnforcePrevious === false)
        ? !!src.lockRatioEnforcePrevious
        : null,
      controls: normalizePieRuntimeControls({
        ...(src.controls || src.runtimeControls || {}),
        showTotal: (src.controls || src.runtimeControls)?.showTotal ?? (src.prismTotalVisible === true)
      }),
      drawPending: src.drawPending === true
    };
  }

  function normalizePiePrismSlicePresentation(value){
    return Shared.datasetPresentation?.normalize?.(value, {
      role: 'slice',
      family: 'pie'
    }) || Shared.tableImport?.normalizePrismDatasetPresentation?.(value) || null;
  }

  function resolvePrismPieStartAngle(style){
    if(!style || typeof style !== 'object'){
      return null;
    }
    if(Object.prototype.hasOwnProperty.call(style, 'startAngle') && style.startAngle != null){
      const explicit = Number(style.startAngle);
      return Number.isFinite(explicit) ? String(explicit) : null;
    }
    // Prism's PCFF/PZFX pie presentation starts at 12 o'clock. The current
    // binary surface exposes slice colors and display flags, but no angle
    // field, so retain this native default only for an identified Pie style.
    return Array.isArray(style.pieSlices) && style.pieSlices.length ? '-90' : null;
  }

  function createDefaultPieResultsState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      statsDataModel: cloneSimple(src.statsDataModel) || null,
      statsPanelModel: normalizePieStatsPanelModel(src.statsPanelModel || {}),
      statsSummaryTabIdCounter: Number(src.statsSummaryTabIdCounter) || 0
    };
  }

  function createDefaultPieRefs(root = null){
    return {
      root: root || null,
      tablePanel: null,
      graphPanel: null,
      panelResizer: null,
      svgBox: null,
      hotWrapper: null,
      hotContainer: null,
      plot: null,
      statsResults: null,
      chartType: null,
      showPercents: null,
      showFrame: null,
      showLegend: null,
      showStatsSummary: null,
      startAngle: null,
      borderColor: null,
      borderWidth: null,
      fontSize: null,
      fontSizeVal: null,
      legendControl: null,
      notesControl: null,
      importButton: null,
      fileInput: null,
    };
  }

  function createPieSession({ tabId, root = null, initialState = null } = {}){
    const normalizedTabId = String(tabId || '').trim();
    const source = initialState && typeof initialState === 'object' ? initialState : {};
    const durableSource = source.state && typeof source.state === 'object' ? source.state : source;
    return {
      componentKey: 'pie',
      tabId: normalizedTabId,
      root: root || null,
      state: createDefaultPieDurableState(durableSource),
      advisor: normalizePieAdvisorState(source.advisor || {}),
      results: createDefaultPieResultsState({
        statsDataModel: source.results?.statsDataModel || source.statsDataModel,
        statsPanelModel: source.results?.statsPanelModel || source.statsPanelModel || {},
        statsSummaryTabIdCounter: source.results?.statsSummaryTabIdCounter || source.statsSummaryTabIdCounter
      }),
      refs: createDefaultPieRefs(root || null),
      cache: {
        emptyPayloadTemplate: cloneSimple(emptyPayloadTemplate) || null
      },
      timers: {
        scheduleDraw: null,
        pendingDrawOptions: null,
        drawGeneration: 0
      },
      managers: {
        hot: null,
        dataViews: null,
        layout: null,
      },
      notes: createDefaultPieNotesState(source.notes || durableSource.notes || {}),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  function createDefaultPieNotesState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      text: src.text == null ? '' : String(src.text),
      open: !!src.open
    };
  }

  const pieSessionShapeGuard = Shared.componentLifecycle.createSessionShapeGuard({
    getOwnerKey: session => session.tabId,
    fields: [
      {
        key: 'state',
        normalize: value => createDefaultPieDurableState(value || {})
      },
      {
        key: 'advisor',
        normalize: value => normalizePieAdvisorState(value || {})
      },
      {
        key: 'results',
        normalize: value => createDefaultPieResultsState(value || {})
      },
      {
        key: 'notes',
        normalize: value => createDefaultPieNotesState(value || {})
      }
    ]
  });

  function ensurePieSessionOwnershipShape(session){
    if(!session || typeof session !== 'object'){
      return null;
    }
    session.componentKey = 'pie';
    session.tabId = String(session.tabId || '').trim();
    session.root = session.root || null;
    session.refs = session.refs && typeof session.refs === 'object' ? session.refs : createDefaultPieRefs(session.root || null);
    session.refs.root = session.refs.root || session.root || null;
    session.cache = session.cache && typeof session.cache === 'object' ? session.cache : {};
    if(!Object.prototype.hasOwnProperty.call(session.cache, 'emptyPayloadTemplate')){ session.cache.emptyPayloadTemplate = null; }
    session.timers = session.timers && typeof session.timers === 'object' ? session.timers : {};
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'scheduleDraw')){ session.timers.scheduleDraw = null; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'pendingDrawOptions')){ session.timers.pendingDrawOptions = null; }
    if(!Number.isFinite(Number(session.timers.drawGeneration))){ session.timers.drawGeneration = 0; }
    session.managers = session.managers && typeof session.managers === 'object' ? session.managers : {};
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'hot')){ session.managers.hot = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'dataViews')){ session.managers.dataViews = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'layout')){ session.managers.layout = null; }
    pieSessionShapeGuard(session);
    return session;
  }

  function getPieSession(tabLike = null, meta = {}, options = {}){
    const tabId = normalizePieSessionTabId(tabLike, meta);
    if(!tabId){
      return null;
    }
    let session = pieSessionsByTabId.get(tabId) || null;
    if(!session && options.create !== false){
      session = createPieSession({
        tabId,
        root: meta?.root || resolvePieRoot(tabLike || tabId || null) || null,
        initialState: options.initialState || null
      });
      pieSessionsByTabId.set(tabId, session);
    }
    return ensurePieSessionOwnershipShape(session);
  }

  function getActivePieSessionForState(){
    return Shared.componentLifecycle?.resolveActiveSessionForComponent?.({
      componentKey: 'pie',
      component: pie,
      projectedSession: projectedPieSession,
      getSession: getPieSession,
      ensureSession: ensurePieSessionOwnershipShape,
      create: true,
      reason: 'active-pie-session'
    }) || null;
  }

  function getPieSessionForEvent(event = null, meta = {}, options = {}){
    const ownerId = Shared.componentLifecycle.resolveControlEventTabId(event, meta);
    if(ownerId === null){ return null; }
    const tabId = normalizePieSessionTabId(ownerId || null, meta);
    return tabId
      ? getPieSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'pie-event-owner' }, { create: options.create !== false })
      : getActivePieSessionForState();
  }

  function runPieControlOwner(event, reason, callback){
    // A delayed event from a detached tab must not recreate its disposed session.
    const session = getPieSessionForEvent(event, { reason }, { create: false });
    if(!session || !isPieSessionActive(session)){
      pieDebug('Debug: pie control callback skipped for inactive owner', {
        tabId: session?.tabId || null,
        activeTabId: getPieProjectionTabId() || null,
        reason: reason || 'pie-control-owner'
      });
      return undefined;
    }
    return typeof callback === 'function' ? callback(session) : undefined;
  }

  function getPieSessionForDrawOptions(options = {}, meta = {}){
    const source = options && typeof options === 'object' ? options : {};
    const tabId = source.tabId || source.tab?.id || meta?.tabId || getPieProjectionTabId() || null;
    return tabId
      ? getPieSession(tabId, {
          ...(meta || {}),
          tabId,
          reason: meta?.reason || source.reason || 'pie-draw-session'
        }, { create: meta?.create !== false })
      : getActivePieSessionForState();
  }

  function getPieHotOwnerTabId(hotInstance = null){
    return String(Shared.componentLifecycle?.resolveOwnedObjectTabId?.(hotInstance, 'pie') || '').trim();
  }

  function getPieSessionForHot(hotInstance = null, meta = {}, options = {}){
    const tabId = getPieHotOwnerTabId(hotInstance);
    if(tabId){
      return getPieSession(tabId, { ...(meta || {}), tabId }, { create: options.create === true });
    }
    return options.fallbackActive === false ? null : getActivePieSessionForState();
  }

  const pieDataViewsManagerBelongsToSession = (manager = null, session = null) => (
    Shared.componentLifecycle?.ownedDataViewsManagerBelongsToSession?.(manager, session, 'pie', {
      ensureSession: ensurePieSessionOwnershipShape
    }) === true
  );

  function isPieSessionActive(session = null){
    if(!session || typeof session !== 'object' || !String(session.tabId || '').trim()){
      return false;
    }
    return Shared.componentLifecycle?.canOwnerUseLiveProjection?.('pie', session, {
      component: pie,
      projectedSession: projectedPieSession,
      session,
      root: state.root || null
    }) === true;
  }

  function isPieSessionActivationTarget(session = null){
    return Shared.componentLifecycle?.isOwnerActivationTarget?.('pie', session, { component: pie }) === true;
  }


  function schedulePieDrawForSession(session = null, options = {}){
    const shaped = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    if(!shaped){
      return false;
    }
    if(Shared.hot?.shouldDeferOwnerProjectionDraw?.(shaped, options)){
      return false;
    }
    const sourceOptions = options && typeof options === 'object' ? options : {};
    const scheduleOptions = sanitizePieDrawOptions(sourceOptions, {
      tabId: shaped.tabId || null,
      reason: sourceOptions.reason || 'pie-session-draw'
    });
    if(shaped.timers){
      shaped.timers.pendingDrawOptions = scheduleOptions;
    }
    if(!isPieSessionActive(shaped)){
      shaped.state.drawPending = true;
      shaped.updatedAt = Date.now();
      return false;
    }
    const scheduler = state.scheduleDraw;
    if(typeof scheduler !== 'function'){
      return false;
    }
    shaped.timers.pendingDrawOptions = null;
    shaped.state.drawPending = false;
    shaped.updatedAt = Date.now();
    scheduler(scheduleOptions);
    return true;
  }

  function scheduleActivePieDraw(options = {}){
    return schedulePieDrawForSession(getActivePieSessionForState(), options);
  }

  function bumpPieDrawGeneration(session = null){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    if(!owner?.timers){ return 0; }
    owner.timers.drawGeneration = (Number(owner.timers.drawGeneration) || 0) + 1;
    owner.updatedAt = Date.now();
    return owner.timers.drawGeneration;
  }

  function isPieDrawGenerationCurrent(session = null, generation = null){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    return !!owner && Number(generation) === Number(owner.timers?.drawGeneration || 0);
  }


  function normalizePieLabelPositions(value){
    const source = value && typeof value === 'object' ? (cloneSimple(value) || {}) : {};
    return { title: null, legend: null, stats: null, ...source };
  }

  function normalizePieAxisTitleOverrides(value){
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return Object.fromEntries(Object.entries(source)
      .filter(([key, text]) => key === 'stacked.y' && typeof text === 'string')
      .map(([key, text]) => [key, String(text).replace(/\r\n?/g, '\n')]));
  }

  function patchPieVisualState(session = null, patch = {}, meta = {}){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    const hasTitle = Object.prototype.hasOwnProperty.call(patch || {}, 'titleText');
    const hasPositions = Object.prototype.hasOwnProperty.call(patch || {}, 'labelPositions');
    const hasAxisTitleOverrides = Object.prototype.hasOwnProperty.call(patch || {}, 'axisTitleOverrides');
    const nextTitle = hasTitle ? String(patch.titleText == null ? '' : patch.titleText) : state.titleText;
    const nextPositions = hasPositions ? normalizePieLabelPositions(patch.labelPositions) : normalizePieLabelPositions(state.labelPositions);
    const nextAxisTitleOverrides = hasAxisTitleOverrides
      ? normalizePieAxisTitleOverrides(patch.axisTitleOverrides)
      : normalizePieAxisTitleOverrides(state.axisTitleOverrides);
    if(owner?.state){
      if(hasTitle){ owner.state.titleText = nextTitle; }
      if(hasPositions){ owner.state.labelPositions = nextPositions; }
      if(hasAxisTitleOverrides){ owner.state.axisTitleOverrides = nextAxisTitleOverrides; }
      owner.updatedAt = Date.now();
      pieDebug('Debug: pie visual state patched to owner session', {
        tabId: owner.tabId || null,
        reason: meta?.reason || null,
        title: hasTitle,
        labelPositions: hasPositions
      });
    }
    if(!owner || isPieSessionActive(owner)){
      if(hasTitle){ state.titleText = nextTitle; }
      if(hasPositions){ state.labelPositions = nextPositions; }
      if(hasAxisTitleOverrides){ state.axisTitleOverrides = nextAxisTitleOverrides; }
    }
    return { titleText: nextTitle, labelPositions: nextPositions, axisTitleOverrides: nextAxisTitleOverrides };
  }

  function patchPieLabelPosition(session = null, key, value, meta = {}){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    const currentPositions = normalizePieLabelPositions(owner?.state?.labelPositions || state.labelPositions);
    const nextPositions = normalizePieLabelPositions({ ...currentPositions, [key]: value || null });
    return patchPieVisualState(owner, { labelPositions: nextPositions }, meta);
  }


  function getPieDeactivationTabId(tab, meta = {}){
    return (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
  }

  function getPieDeactivationSession(tab, meta = {}){
    const tabId = getPieDeactivationTabId(tab, meta);
    const activeSession = getActivePieSessionForState();
    const activeTabId = getPieProjectionTabId() || activeSession?.tabId || null;
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      return getPieSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'pie-deactivate-target-session' }, { create: false });
    }
    return activeSession || (tabId ? getPieSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'pie-deactivate-active-session' }, { create: false }) : null);
  }

  function capturePieSessionForDeactivation(tab, meta = {}){
    const tabId = getPieDeactivationTabId(tab, meta);
    const activeSession = getActivePieSessionForState();
    const activeTabId = getPieProjectionTabId() || activeSession?.tabId || null;
    const targetSession = getPieDeactivationSession(tab, meta);
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      pieDebug('Debug: pie inactive-tab deactivate skipped active mirror capture', {
        tabId,
        activeTabId,
        reason: meta?.reason || 'pie-deactivate'
      });
      return targetSession;
    }
    if(targetSession){
      capturePieSessionStateFromActive(targetSession, {
        reason: meta?.reason || 'pie-deactivate',
        captureStats: true
      });
    }
    return targetSession;
  }

  function syncPieSessionRefsFromActive(session = null){
    const shaped = ensurePieSessionOwnershipShape(session || projectedPieSession || getActivePieSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isPieSessionActive(shaped)){
      return shaped;
    }
    shaped.root = state.root || shaped.root || null;
    shaped.refs = Object.assign(createDefaultPieRefs(shaped.root || null), shaped.refs || {}, {
      root: state.root || shaped.root || null,
      tablePanel: state.layout?.elements?.tablePanel || queryPieRoot('#pieTablePanel'),
      graphPanel: state.layout?.elements?.graphPanel || queryPieRoot('#pieGraphPanel'),
      panelResizer: state.layout?.elements?.panelResizer || queryPieRoot('#piePanelResizer'),
      svgBox: state.svgBox || state.layout?.elements?.svgBox || queryPieRoot('#pieGraphPanel .svgbox'),
      hotWrapper: state.layout?.elements?.hotWrapper || queryPieRoot('#pieHotWrapper'),
      hotContainer: state.layout?.elements?.hotContainer || queryPieRoot('#pieHot'),
      plot: queryPieRoot('#piePlot'),
      statsResults: queryPieRoot('#pieStatsResults'),
      chartType: queryPieRoot('#pieChartType'),
      showPercents: queryPieRoot('#pieShowPercents'),
      showFrame: queryPieRoot('#pieShowFrame'),
      showLegend: queryPieRoot('#pieShowLegend'),
      showStatsSummary: queryPieRoot('#pieShowStatsSummary'),
      startAngle: queryPieRoot('#pieStartAngle'),
      borderColor: queryPieRoot('#pieBorderColor'),
      borderWidth: queryPieRoot('#pieBorderWidth'),
      fontSize: queryPieRoot('#pieFontSize'),
      fontSizeVal: queryPieRoot('#pieFontSizeVal'),
      legendControl: pieLegendControl || null,
      notesControl: canUsePieNotesControl(notesState.control) ? notesState.control : null,
      importButton: queryPieRoot('#pieImport'),
      fileInput: queryPieRoot('#pieFile'),
    });
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function bindPieLayoutManagerForSession(session){
    const shaped = ensurePieSessionOwnershipShape(session);
    if(!shaped){ return null; }
    const ownedLayout = Shared.componentLayout?.getOwnedLayoutFor?.('pie', { tabId: shaped.tabId }) || null;
    shaped.managers.layout = ownedLayout;
    if(!shaped.tabId || isPieSessionActive(shaped)){
      state.layout = ownedLayout;
    }
    return ownedLayout;
  }

  function syncPieSessionManagersFromActive(session = null){
    const shaped = ensurePieSessionOwnershipShape(session || projectedPieSession || getActivePieSessionForState());
    if(!shaped){ return null; }
    const sessionIsActive = !shaped.tabId || isPieSessionActive(shaped);
    const stateHotTabId = String(
      state.hot?.__pieTabId
      || state.hot?.__workspaceTabId
      || state.hot?.__graphitixTabId
      || state.hot?.__hotWorkspaceTabId
      || ''
    ).trim();
    const hotBelongsToSession = !!state.hot && (!shaped.tabId || (stateHotTabId && stateHotTabId === shaped.tabId));
    if(hotBelongsToSession){
      shaped.managers.hot = state.hot;
      const manager = state.hot?.__pieDataViewsManager || null;
      shaped.managers.dataViews = pieDataViewsManagerBelongsToSession(manager, shaped) ? manager : shaped.managers.dataViews || null;
    }
    if(sessionIsActive){
      bindPieLayoutManagerForSession(shaped);
      shaped.timers.scheduleDraw = state.scheduleDraw || shaped.timers.scheduleDraw || null;
    }
    shaped.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || shaped.cache.emptyPayloadTemplate || null;
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function canUsePieNotesControl(noteControl){
    if(!noteControl){ return false; }
    const root = state.root || resolvePieRoot(getPieProjectionTabId() || null);
    const controlRoot = noteControl.root || null;
    if(controlRoot){
      return !!controlRoot.isConnected && (!root || root === controlRoot || root.contains?.(controlRoot));
    }
    return !!root && (!noteControl.element || root.contains?.(noteControl.element));
  }

  function capturePieNotesMirror(){
    const noteControl = canUsePieNotesControl(notesState.control) ? notesState.control : null;
    const text = noteControl && typeof noteControl.getValue === 'function'
      ? noteControl.getValue()
      : (notesState.text || '');
    const open = noteControl && typeof noteControl.isOpen === 'function'
      ? noteControl.isOpen()
      : !!notesState.open;
    notesState.text = text == null ? '' : String(text);
    notesState.open = !!open;
    return createDefaultPieNotesState(notesState);
  }

  function capturePieSessionStateFromActive(session = null, meta = {}){
    const shaped = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isPieSessionActive(shaped)){
      shaped.updatedAt = Date.now();
      return shaped;
    }
    if(meta.syncControls !== false){
      syncPieRuntimeControlsFromDom();
    }
    const capturedStats = meta.captureStats !== false
      ? exportPieStatsConfig(shaped) : getPieStatsConfig();
    shaped.state = createDefaultPieDurableState({
      prismSlicePresentation: shaped.state.prismSlicePresentation,
      prismRadialDiameterPx: shaped.state.prismRadialDiameterPx,
      titleText: state.titleText,
      fileName: shaped.state.fileName,
      axisTitleOverrides: state.axisTitleOverrides,
      legendWidth: state.legendWidth,
      colors: state.colors,
      colorScheme: state.colorScheme,
      minSvgWidth: state.minSvgWidth,
      axisSettings: state.axisSettings,
      labelPositions: state.labelPositions,
      columnSignature: state.columnSignature,
      stats: normalizePieStatsSettings(capturedStats),
      colorSignature: state.colorSignature,
      xTickRotateVertical: state.xTickRotateVertical,
      lockRatioEnforcePrevious: state.lockRatioEnforcePrevious,
      controls: state.controls,
      drawPending: state.drawPending === true
    });
    shaped.results = createDefaultPieResultsState({
      ...shaped.results,
      statsDataModel: state.statsDataModel,
      statsSummaryTabIdCounter: typeof pieStatsSummaryTabIdCounter === 'number' ? pieStatsSummaryTabIdCounter : 0
    });
    shaped.notes = capturePieNotesMirror();
    syncPieSessionRefsFromActive(shaped);
    syncPieSessionManagersFromActive(shaped);
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function applyPieSessionStateToActive(session = null, options = {}){
    const shaped = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    if(!shaped){ return false; }
    const durable = createDefaultPieDurableState(shaped.state || {});
    const savedStatsConfig = composePieStatsConfig(durable.stats, shaped.advisor, shaped.results?.statsPanelModel);
    state.titleText = durable.titleText;
    state.axisTitleOverrides = normalizePieAxisTitleOverrides(durable.axisTitleOverrides);
    state.legendWidth = durable.legendWidth;
    state.colors = cloneSimple(durable.colors) || {};
    state.colorScheme = durable.colorScheme;
    state.minSvgWidth = durable.minSvgWidth;
    state.axisSettings = cloneSimple(durable.axisSettings) || createDefaultAxisSettings();
    state.labelPositions = normalizePieLabelPositions(durable.labelPositions);
    state.columnSignature = durable.columnSignature || null;
    state.statsDataModel = cloneSimple(shaped.results?.statsDataModel) || null;
    state.statsConfig = createDefaultPieStatsConfig();
    state.colorSignature = durable.colorSignature || null;
    state.xTickRotateVertical = durable.xTickRotateVertical === true;
    state.lockRatioEnforcePrevious = durable.lockRatioEnforcePrevious;
    pieLockRatioEnforcePrevious = state.lockRatioEnforcePrevious;
    state.resizeState = { active: false, phase: null, dragging: false, observeMuteUntil: 0 };
    state.controls = normalizePieRuntimeControls(durable.controls || {});
    state.drawPending = durable.drawPending === true;
    state.fileName = durable.fileName || 'pie.graph';
    if(!state.root && shaped.root){
      state.root = shaped.root;
    }
    applyPieStatsConfig(savedStatsConfig, shaped);
    try{
      const dataModel = state.statsDataModel || buildPieStatsDataModel(getPieStatsDataMatrix());
      state.statsDataModel = dataModel;
      ensurePieStatsSelections(dataModel);
      renderPieStatsControls(dataModel, { force: true, reason: 'session-state-apply', session: shaped });
      rehydratePieStatsSummaryTabs(getPieNodeById('pieStatsResults', shaped.tabId), shaped);
    }catch(err){
      pieDebug('Debug: pie stats controls restore after session apply failed', {
        message: err?.message || String(err)
      });
    }
    notesState.text = shaped.notes.text || '';
    notesState.open = !!shaped.notes.open;
    if(canUsePieNotesControl(notesState.control)){
      notesState.control.setValue(notesState.text);
      notesState.control.setOpen(notesState.open);
    }
    if(Number.isFinite(Number(shaped.results?.statsSummaryTabIdCounter))){
      pieStatsSummaryTabIdCounter = Math.max(0, Number(shaped.results.statsSummaryTabIdCounter) || 0);
    }
    syncPieRuntimeControlsFromState(durable.controls || {});
    syncPieSessionRefsFromActive(shaped);
    syncPieSessionManagersFromActive(shaped);
    shaped.updatedAt = Date.now();
    return true;
  }

  function bindPieSessionForTab(tabLike = null, meta = {}, options = {}){
    const tabId = normalizePieSessionTabId(tabLike, meta);
    if(!tabId){ return null; }
    if(projectedPieSession && projectedPieSession.tabId && projectedPieSession.tabId !== tabId){
      capturePieSessionStateFromActive(projectedPieSession, {
        reason: meta?.reason || 'pie-session-switch-capture',
        captureStats: true
      });
    }
    const session = getPieSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'pie-session-bind' }, { create: true });
    if(!session){ return null; }
    const root = meta?.root || resolvePieRoot(tabLike || tabId || null) || session.root || null;
    session.root = root || session.root || null;
    session.refs.root = root || session.refs.root || null;
    projectedPieSession = session;
    pie.__pieSessionTabId = session.tabId;
    // The bound-tab authority must move with every successful session bind.
    // Keeping the first Pie tab here leaves componentLifecycle seeing a stale
    // owner after same-component A -> B activation.
    pie.__boundTabId = session.tabId;
    bindPieLayoutManagerForSession(session);
    if(options.apply === true){
      applyPieSessionStateToActive(session, options);
    }
    syncPieSessionRefsFromActive(session);
    syncPieSessionManagersFromActive(session);
    return session;
  }

  function setPieSessionStateFromRuntimeRecord(record, meta = {}){
    if(!record || typeof record !== 'object'){
      return null;
    }
    const session = getPieSession(meta?.tab || meta?.tabId || getPieProjectionTabId() || null, meta, { create: true });
    if(!session){ return null; }
    const source = record.state && typeof record.state === 'object' ? record.state : record;
    const nextState = createDefaultPieDurableState({
      colorScheme: session.state?.colorScheme,
      ...source
    });
    if(!Object.prototype.hasOwnProperty.call(source, 'fileName') && session.state?.fileName){
      nextState.fileName = session.state.fileName;
    }
    session.state = nextState;
    session.advisor = normalizePieAdvisorState(record.advisor || {});
    session.results = createDefaultPieResultsState({
      ...(record.results || {}),
      statsDataModel: record.results?.statsDataModel,
      statsPanelModel: record.results?.statsPanelModel || {},
      statsSummaryTabIdCounter: record.results?.statsSummaryTabIdCounter
    });
    session.notes = createDefaultPieNotesState(record.notes || source.notes || {});
    if(Object.hasOwn(record, 'emptyPayloadTemplate')){
      session.cache.emptyPayloadTemplate = cloneSimple(record.emptyPayloadTemplate);
    }
    session.updatedAt = Date.now();
    return session;
  }

  function resolvePieRoot(tabLike){
    return Shared.workspaceTabs?.resolveComponentRoot?.({
      tabLike: tabLike || null,
      componentKey: 'pie',
      currentRoot: state.root,
      staticRootId: 'piePage'
    }) || null;
  }

  function queryPieRoot(selector, tabLike){
    const root = resolvePieRoot(tabLike);
    if(!root || !selector){
      return null;
    }
    return root.querySelector?.(selector) || null;
  }

  function getPieNodeById(id, tabLike){
    if(!id){
      return null;
    }
    const root = resolvePieRoot(tabLike);
    if(root?.getElementById){
      const byId = root.getElementById(id);
      if(byId){
        return byId;
      }
    }
    return root?.querySelector?.(`#${id}`) || null;
  }

  function createDefaultPieRuntimeControls(){
    return {
      chartType: 'pie',
      stackOrder: 'bottom-up',
      stackWidthFraction: null,
      showPercents: true,
      showTotal: false,
      showFrame: false,
      showLegend: true,
      legendLayout: null,
      showStatsSummary: false,
      startAngle: '0',
      borderColor: '#ffffff',
      borderWidth: '1',
      outerBorderEnabled: false,
      outerBorderColor: '#000000',
      outerBorderWidth: '0',
      fontSize: String(DEFAULT_PIE_FONT_SIZE_PT)
    };
  }

  function normalizePieStackWidthFraction(value){
    const number=Number(value);
    return Number.isFinite(number)&&number>0&&number<=1?number:null;
  }

  function consumePiePrismAxisLengthTarget(plan,session,frame,svgBox, publishedSvg = null){
    const target=resolveAxisSettingsForOwner(session).prismAxisTargetPx;
    if(!session?.tabId || !isPieSessionActive(session) || !target || !plan?.axisFrameModel) return false;
    const owner = { tabId: session.tabId, component: 'pie', generation: plan.owner.generation };
    const outcome = publishedSvg
      ? (Shared.cartesianLayout.confirmPublishedAxisLengthTarget({ svgBox, svg: publishedSvg, owner, target }) ? 'settled' : 'pending')
      : Shared.cartesianLayout.applyAxisLengthTarget({
          plan, target, frame, svgBox, reason: 'pie-prism-axis-length-import', owner
        });
    if(outcome === 'invalid' || (publishedSvg && outcome === 'settled')){
      mutateAxisSettingsForOwner(session,'pie-prism-axis-length-target-consumed',settings=>{
        settings.prismAxisTargetPx=null;
      });
    }
    if(outcome!=='applied') return false;
    schedulePieDrawForSession(session,{
      tabId:session.tabId,force:true,reason:'pie-prism-axis-length-followup',renderImpact:'layout'
    });
    return true;
  }

  function planPieStackBands(start,width,count,fontScale,fraction){
    // Historical automatic layout retains its exact gap and center positions.
    // Explicit widths occupy a fraction of an equal category band.
    const gap=Math.max(6,Math.round(10*fontScale));
    const bandWidth=count?width/count:0;
    const barWidth=fraction==null
      ? (count?Math.max(0,width-(count+1)*gap)/count:0)
      : bandWidth*fraction;
    return Array.from({length:count},(_,index)=>{
      const left=fraction==null?start+gap+index*(barWidth+gap)
        :start+bandWidth*(index+0.5)-barWidth/2;
      return {left,width:barWidth,center:left+barWidth/2};
    });
  }

  function normalizePieRuntimeControls(source = {}){
    const defaults = createDefaultPieRuntimeControls();
    const src = source && typeof source === 'object' ? source : {};
    const chartType = String(src.chartType || defaults.chartType).trim().toLowerCase();
    return {
      chartType: chartType === 'stacked'
        ? 'stacked'
        : (chartType === 'donut' || chartType === 'doughnut' ? 'donut' : 'pie'),
      stackOrder: src.stackOrder === 'top-down' ? 'top-down' : defaults.stackOrder,
      stackWidthFraction: normalizePieStackWidthFraction(src.stackWidthFraction),
      showPercents: Object.prototype.hasOwnProperty.call(src, 'showPercents') ? !!src.showPercents : defaults.showPercents,
      showTotal: src.showTotal === true,
      showFrame: Object.prototype.hasOwnProperty.call(src, 'showFrame') ? !!src.showFrame : defaults.showFrame,
      axisPresentation2d: Shared.cartesianAxisPresentation.fromControls(src),
      showLegend: Object.prototype.hasOwnProperty.call(src, 'showLegend') ? src.showLegend !== false : defaults.showLegend,
      legendLayout: chartStyle.normalizeLegendLayout(src.legendLayout),
      showStatsSummary: Object.prototype.hasOwnProperty.call(src, 'showStatsSummary') ? !!src.showStatsSummary : defaults.showStatsSummary,
      startAngle: src.startAngle != null ? String(src.startAngle) : defaults.startAngle,
      borderColor: src.borderColor != null ? String(src.borderColor) : defaults.borderColor,
      borderWidth: src.borderWidth != null ? String(src.borderWidth) : defaults.borderWidth,
      outerBorderEnabled: src.outerBorderEnabled === true,
      outerBorderColor: src.outerBorderColor != null ? String(src.outerBorderColor) : defaults.outerBorderColor,
      outerBorderWidth: src.outerBorderWidth != null ? String(src.outerBorderWidth) : defaults.outerBorderWidth,
      fontSize: src.fontSize != null ? String(src.fontSize) : defaults.fontSize
    };
  }

  function syncPieRuntimeControlsFromState(controlSnapshot = {}){
    state.controls = normalizePieRuntimeControls(controlSnapshot || state.controls || {});
    const controls = state.controls;
    const hasControl = key => Object.prototype.hasOwnProperty.call(controls, key);
    refreshPieLegendControlBinding();
    const chartTypeInput = getPieNodeById('pieChartType');
    if(chartTypeInput && hasControl('chartType')){
      const requested = String(controls.chartType || 'pie');
      chartTypeInput.value = requested;
    }
    const stackOrderInput = getPieNodeById('pieStackOrder');
    if(stackOrderInput) stackOrderInput.value = controls.stackOrder;
    const showPercentsInput = getPieNodeById('pieShowPercents');
    if(showPercentsInput && hasControl('showPercents')){
      showPercentsInput.checked = !!controls.showPercents;
    }
    const showTotalInput = getPieNodeById('pieShowTotal');
    if(showTotalInput) showTotalInput.checked = controls.showTotal;
    const showFrameInput = getPieNodeById('pieShowFrame');
    if(showFrameInput && hasControl('showFrame')){
      showFrameInput.checked = !!controls.showFrame;
    }
    if(pieShowLegendInput && hasControl('showLegend')){
      pieShowLegendInput.checked = controls.showLegend !== false;
      ensurePieLegendControlPlacement();
    }
    const showStatsSummaryInput = getPieNodeById('pieShowStatsSummary');
    if(showStatsSummaryInput && hasControl('showStatsSummary')){
      showStatsSummaryInput.checked = !!controls.showStatsSummary;
    }
    const startAngleInput = getPieNodeById('pieStartAngle');
    if(startAngleInput && hasControl('startAngle') && controls.startAngle != null){
      startAngleInput.value = String(controls.startAngle);
    }
    const borderColorInput = getPieNodeById('pieBorderColor');
    if(borderColorInput && hasControl('borderColor') && controls.borderColor){
      borderColorInput.value = String(controls.borderColor);
    }
    const borderWidthInput = getPieNodeById('pieBorderWidth');
    if(borderWidthInput && hasControl('borderWidth') && controls.borderWidth != null){
      borderWidthInput.value = String(controls.borderWidth);
    }
    const fontInput = getPieNodeById('pieFontSize');
    const fontValueLabel = getPieNodeById('pieFontSizeVal');
    if(fontInput && hasControl('fontSize') && controls.fontSize != null){
      fontInput.value = String(controls.fontSize);
      if(fontInput.dataset){
        fontInput.dataset.fontBasePt = String(fontInput.value);
      }
      chartStyle.renderFontSizeLabel({ element: fontValueLabel, pt: Number(fontInput.value), input: fontInput, manual: true });
    }
    refreshPieAppearancePanels(getActivePieSessionForState());
    syncPieAspectControls('runtime-controls');
    syncPieChartTypeControlVisibility();
    Shared.cartesianAxisPresentationControls.project(getPieAxisPresentationHost(), controls.axisPresentation2d, {
      showFrame: controls.showFrame, visible: controls.chartType === 'stacked', numericX: false
    });
  }
  function syncPieRuntimeControlsFromDom(session = null){
    state.controls = normalizePieRuntimeControls({
      ...(state.controls || {}),
      chartType: getPieNodeById('pieChartType')?.value,
      stackOrder: getPieNodeById('pieStackOrder')?.value ?? state.controls?.stackOrder,
      showPercents: getPieNodeById('pieShowPercents') ? !!getPieNodeById('pieShowPercents').checked : state.controls?.showPercents,
      showFrame: getPieNodeById('pieShowFrame') ? !!getPieNodeById('pieShowFrame').checked : state.controls?.showFrame,
      showLegend: pieShowLegendInput ? !!pieShowLegendInput.checked : state.controls?.showLegend,
      showStatsSummary: getPieNodeById('pieShowStatsSummary') ? !!getPieNodeById('pieShowStatsSummary').checked : state.controls?.showStatsSummary,
      startAngle: getPieNodeById('pieStartAngle')?.value,
      borderColor: getPieNodeById('pieBorderColor')?.value,
      borderWidth: getPieNodeById('pieBorderWidth')?.value,
      fontSize: getPieNodeById('pieFontSize')?.value
    });
    const ownerSession = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    if(ownerSession?.state){
      ownerSession.state.controls = cloneSimple(state.controls) || createDefaultPieRuntimeControls();
      ownerSession.updatedAt = Date.now();
    }
    return state.controls;
  }

  function resolvePieDrawableFrame(plotEl){
    const plot = plotEl || getPieNodeById('piePlot');
    const svgBox = state.svgBox
      || state.layout?.elements?.svgBox
      || plot?.closest?.('.svgbox')
      || queryPieRoot('#pieGraphPanel .svgbox')
      || null;
    const frame = Shared.componentLayout?.resolveDrawableFrame?.({
      componentName: 'pie',
      plot,
      svgBox,
      graphPanel: state.graphPanel || state.layout?.elements?.graphPanel || queryPieRoot('#pieGraphPanel')
    });
    if(frame){
      return frame;
    }
    return {
      width: Math.max(0, Number(plot?.clientWidth) || 0),
      height: Math.max(0, Number(plot?.clientHeight) || 0),
      rawWidth: Math.max(0, Number(plot?.clientWidth) || 0),
      rawHeight: Math.max(0, Number(plot?.clientHeight) || 0),
      constrained: false,
      source: 'plot-fallback',
      authority: 'plot-fallback',
      svgBox,
      viewport: null,
      zoomScale: 1
    };
  }
  function ensurePieStatsReportHost(target){
    const reporting = Shared.statsReporting;
    if(!target || !reporting || typeof reporting.ensureReportHost !== 'function'){
      return target?.__statsReportHost || null;
    }
    if(!target.__statsExtraControlFactory){
      target.__statsExtraControlFactory = context => reporting.createResultsHeaderControls?.(context.target, {
        document: context.document
      }) || null;
    }
    return reporting.ensureReportHost(target, {
      id: 'pieStatsReportHost',
      className: 'stats-report-host',
      attachToTarget: true,
      position: 'last'
    });
  }
  function clearPieStatsReportHost(target){
    const reporting = Shared.statsReporting;
    if(reporting && typeof reporting.clearReportHost === 'function'){
      reporting.clearReportHost(target);
    }
  }
  let pieFontEventBound = false;

  function schedulePieViewRefresh(reason, extraOptions){
    const options = (extraOptions && typeof extraOptions === 'object') ? extraOptions : {};
    const nextReason = reason || options.reason || 'pie-view-refresh';
    const normalizedReason = String(nextReason).toLowerCase();
    const ownerTabId = normalizePieSessionTabId(options.tabId || options.workspaceTabId || options.tab?.id || getPieProjectionTabId() || null, {});
    const ownerSession = ownerTabId
      ? getPieSession(ownerTabId, { tabId: ownerTabId, reason: nextReason }, { create: false })
      : getActivePieSessionForState();
    const activeTabId = normalizePieSessionTabId(getPieProjectionTabId() || null, {});
    if(normalizedReason !== 'resize' && (!ownerTabId || ownerTabId === activeTabId)){
      syncPieRuntimeControlsFromDom(ownerSession || getPieProjectionSession({ reason: 'pie-projection-mutation' }));
      capturePieSessionStateFromActive(ownerSession || getPieProjectionSession({ reason: 'pie-projection-mutation' }), {
        reason: nextReason,
        captureStats: false
      });
    }
    // Mirror line.js (scheduleLineViewRefresh) / scatter.js (scheduleScatterViewRefresh):
    // derive interaction intent from the reason and propagate userInitiated/forceDraw so
    // user-driven refreshes (resize, style edits) are never dropped by the
    // post-render-cache-restore draw suppression that guards the tab-scoped scheduler.
    const passiveReason = normalizedReason.includes('restore')
      || normalizedReason.includes('payload')
      || normalizedReason.includes('programmatic')
      || normalizedReason.includes('auto')
      || normalizedReason.includes('init')
      || normalizedReason.includes('observer')
      || normalizedReason.includes('layout')
      || normalizedReason.includes('sync');
    const lifecycleMeta = {
      tabId: ownerTabId || getPieProjectionTabId() || null,
      reason: nextReason,
      source: 'pie-view-refresh',
      forceDraw: options.force === true || options.forceDraw === true,
      userInitiated: options.userInitiated === true || (options.userInitiated !== false && !passiveReason)
    };
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('pie', lifecycleMeta)){
      pieDebug('Debug: pie view refresh suppressed by lifecycle', { reason: nextReason, tabId: lifecycleMeta.tabId || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'pie', tabId: lifecycleMeta.tabId || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'pie-view-refresh' } });
      return;
    }
    const scheduleOptions = sanitizePieDrawOptions(Object.assign({}, options, {
      tabId: ownerTabId || options.tabId || undefined,
      reason: nextReason,
      source: 'pie-view-refresh',
      forceDraw: lifecycleMeta.forceDraw === true,
      userInitiated: lifecycleMeta.userInitiated === true
    }), {
      tabId: ownerTabId || options.tabId || undefined,
      reason: nextReason
    });
    schedulePieDrawForSession(ownerSession || getActivePieSessionForState(), scheduleOptions);
  }

  function projectPieTraceBorderStyle(session = null){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    const tabId = owner?.tabId || getPieProjectionTabId() || null;
    const svg = getPieNodeById('pieSvg', tabId) || getPieNodeById('pieSvg');
    const controls = normalizePieRuntimeControls(owner?.state?.controls || state.controls || {});
    return !!Shared.visualProjection?.apply?.(svg, {
      component: 'pie',
      channel: 'trace-border',
      tabId,
      attributes: {
        stroke: controls.borderColor || '#ffffff',
        strokeWidth: Math.max(0, Number.parseFloat(controls.borderWidth) || 0)
      }
    });
  }

  function isPieFontStyleEvent(detail){
    if(Shared.statsFigureSummary?.isSummaryStyleEvent?.(detail)){
      return false;
    }
    const scopeId = detail?.scopeId || null;
    const storeKey = typeof detail?.storeKey === 'string' ? detail.storeKey : '';
    return scopeId === 'pie' || storeKey.startsWith('pie::');
  }

  function ensurePieFontEventListener(){
    if(pieFontEventBound || !global.document || typeof global.document.addEventListener !== 'function'){
      return;
    }
    global.document.addEventListener('fontControls:styleChanged', event => {
      const detail = event?.detail || {};
      if(!isPieFontStyleEvent(detail)){
        return;
      }
      schedulePieViewRefresh('font-style-change', { tabId: detail.tabId || null, renderImpact: 'layout' });
    });
    pieFontEventBound = true;
  }

  function normalizePieResizeState(){
    if(!state.resizeState || typeof state.resizeState !== 'object'){
      state.resizeState = {
        active: false,
        phase: null,
        dragging: false,
        observeMuteUntil: 0
      };
      return state.resizeState;
    }
    if(typeof state.resizeState.active !== 'boolean'){
      state.resizeState.active = !!state.resizeState.active;
    }
    if(typeof state.resizeState.phase !== 'string'){
      state.resizeState.phase = state.resizeState.phase == null ? null : String(state.resizeState.phase);
    }
    if(typeof state.resizeState.dragging !== 'boolean'){
      state.resizeState.dragging = false;
    }
    if(!Number.isFinite(Number(state.resizeState.observeMuteUntil))){
      state.resizeState.observeMuteUntil = 0;
    }
    return state.resizeState;
  }

  function isPieResizePreviewActive(drawOptions){
    const resizeState = normalizePieResizeState();
    if(resizeState.active){
      return true;
    }
    const drawReason = typeof drawOptions?.reason === 'string' ? drawOptions.reason : '';
    if(!drawReason.startsWith('resize')){
      return false;
    }
    const resizePhase = typeof drawOptions?.resizePhase === 'string'
      ? drawOptions.resizePhase
      : (typeof resizeState.phase === 'string' ? resizeState.phase : '');
    if(!PIE_RESIZE_PREVIEW_PHASES.has(resizePhase)){
      return false;
    }
    if(resizePhase === 'observe'){
      return !!resizeState.dragging;
    }
    return true;
  }

  function updatePieResizeStateForPhase(phase){
    const resizeState = normalizePieResizeState();
    const normalizedPhase = typeof phase === 'string' ? phase : '';
    if(normalizedPhase === 'start'){
      const owner = ensurePieSessionOwnershipShape(getActivePieSessionForState());
      if(owner?.state){
        owner.state.prismRadialDiameterPx=null;
        mutateAxisSettingsForOwner(owner,'pie-resize-axis-target-cleared',settings=>{settings.prismAxisTargetPx=null;});
      }
    }
    resizeState.phase = normalizedPhase || null;
    if(normalizedPhase === 'start' || normalizedPhase === 'move'){
      resizeState.dragging = true;
      resizeState.active = true;
      return resizeState;
    }
    if(normalizedPhase === 'observe'){
      resizeState.active = !!resizeState.dragging;
      return resizeState;
    }
    if(PIE_RESIZE_FINALIZE_PHASES.has(normalizedPhase)){
      resizeState.dragging = false;
      resizeState.active = false;
      resizeState.observeMuteUntil = Date.now() + 180;
      return resizeState;
    }
    resizeState.active = !!resizeState.dragging;
    return resizeState;
  }

  function stampPieRadialResizePreview(svg, drawSession, drawableFrame){
    if(!svg?.dataset || !drawSession?.tabId || !drawableFrame){
      return;
    }
    const width = Number(drawableFrame.width);
    const height = Number(drawableFrame.height);
    if(!Number.isFinite(width) || !Number.isFinite(height)){
      return;
    }
    svg.dataset.pieResizePreview = 'radial';
    svg.dataset.pieResizePreviewOwnerTabId = String(drawSession.tabId);
    svg.dataset.pieResizePreviewWidth = String(width);
    svg.dataset.pieResizePreviewHeight = String(height);
  }

  function finalizePieRadialResizePreview(){
    const owner = ensurePieSessionOwnershipShape(getActivePieSessionForState());
    const tabId = owner?.tabId || getPieProjectionTabId() || null;
    const svg = getPieNodeById('pieSvg', tabId) || null;
    const plot = getPieNodeById('piePlot', tabId) || null;
    if(!owner || !isPieSessionActive(owner) || !svg || !plot || svg.dataset?.pieResizePreview !== 'radial'
      || String(svg.dataset.pieResizePreviewOwnerTabId || '') !== String(owner.tabId || '')){
      return false;
    }
    const previewWidth = Number(svg.dataset.pieResizePreviewWidth);
    const previewHeight = Number(svg.dataset.pieResizePreviewHeight);
    const currentFrame = resolvePieDrawableFrame(plot);
    if(!Number.isFinite(previewWidth) || !Number.isFinite(previewHeight)
      || Math.abs(previewWidth - Number(currentFrame?.width)) > 0.5
      || Math.abs(previewHeight - Number(currentFrame?.height)) > 0.5){
      return false;
    }
    applyPieSvgDefaults(svg);
    if(fontControls && typeof fontControls.enableForSvg === 'function'){
      fontControls.enableForSvg(svg, { scopeId: 'pie', tabId: owner.tabId });
    }
    if(pie.rehydrateGraphInteractions?.({ tabId: owner.tabId, root: state.root || resolvePieRoot(owner.tabId) }) !== true){
      return false;
    }
    delete svg.dataset.pieResizePreview;
    delete svg.dataset.pieResizePreviewOwnerTabId;
    delete svg.dataset.pieResizePreviewWidth;
    delete svg.dataset.pieResizePreviewHeight;
    primePieStatsComputation({ matrix: getPieStatsDataMatrix(), reason: 'resize-radial-finalize' });
    pieDebug('Debug: pie radial resize preview finalized without replacement', { tabId: owner.tabId });
    return true;
  }


  function applyPieSvgDefaults(svg, options = {}){
    if(!svg){
      return;
    }
    svg.setAttribute('font-family', chartStyle.FONT_FAMILY);
    svg.setAttribute('color', chartStyle.TEXT_COLOR || '#000000');
    if(options.isResizePreview){
      return;
    }
    chartStyle.applySvgDefaults(svg);
  }

  const pieUndoManager = Shared.undoManager || null;
  function recordPieChange(label, previous, next, apply){
    if(!pieUndoManager || typeof pieUndoManager.recordStateChange !== 'function'){
      return;
    }
    if(typeof apply !== 'function'){
      return;
    }
    const recorder = Shared.styleUndo?.recordStateChange || (opts => pieUndoManager.recordStateChange(opts));
    recorder({
      manager: pieUndoManager,
      label,
      scope: 'pieGraphPanel',
      from: previous,
      to: next,
      apply(value){
      apply(value);
      return true;
    }
  });
  }

  function bindPieTitleInlineInteraction(node, ownerSession = null){
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    if(!node || !owner || typeof Shared.makeEditable !== 'function'){ return false; }
    let editInitialValue = null;
    Shared.makeEditable(node, txt => {
      const previous = editInitialValue != null ? editInitialValue : (owner.state?.titleText != null ? String(owner.state.titleText) : '');
      const nextValue = txt != null ? String(txt) : '';
      if(previous === nextValue){ return; }
      const apply = value => {
        const normalized = value != null ? String(value) : '';
        patchPieVisualState(owner, { titleText: normalized }, { reason: 'pie-title-edit' });
        if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized){ node.textContent = normalized; }
        schedulePieDrawForSession(owner, { reason: 'pie-title-edit', renderImpact: 'layout' });
      };
      apply(nextValue);
      recordPieChange('pie:title', previous, nextValue, apply);
    }, {
      getInitialValue: () => String(owner.state?.titleText ?? ''),
      onEditCheckpoint: (currentValue, _target, reason) => {
        const nextValue = currentValue != null ? String(currentValue) : '';
        if(reason === 'history-restore'){
          editInitialValue = nextValue;
          return true;
        }
        const previous = editInitialValue != null ? editInitialValue : (owner.state?.titleText != null ? String(owner.state.titleText) : '');
        if(previous === nextValue) return false;
        recordPieChange('pie:title', previous, nextValue, value => {
          const normalized = value != null ? String(value) : '';
          patchPieVisualState(owner, { titleText: normalized }, { reason: 'pie-title-edit' });
          if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized) node.textContent = normalized;
          schedulePieDrawForSession(owner, { reason: 'pie-title-edit', renderImpact: 'layout' });
          return true;
        });
        editInitialValue = nextValue;
        return true;
      },
      onEditStart: () => { editInitialValue = owner.state?.titleText != null ? String(owner.state.titleText) : ''; },
      onInput: value => {
        const nextValue = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
        patchPieVisualState(owner, { titleText: nextValue }, { reason: 'pie-title-draft' });
        Shared.textBlock?.markDraftModified?.(node, owner, 'pie', 'pie-title-draft');
      },
      onEditEnd: (_target, finalValue) => {
        const nextValue = String(finalValue == null ? '' : finalValue).replace(/\r\n?/g, '\n');
        if(String(owner.state?.titleText ?? '') !== nextValue){
          patchPieVisualState(owner, { titleText: nextValue }, { reason: 'pie-title-cancel' });
          Shared.textBlock?.markDraftModified?.(node, owner, 'pie', 'pie-title-cancel');
        }
        editInitialValue = null;
      }
    });
    return true;
  }

  function rehydratePieInlineTextInteractions(svg, ownerSession = null){
    const title = svg?.querySelector?.('[data-font-role="graphTitle"]') || null;
    const axisTitle = svg?.querySelector?.('[data-pie-axis-title-key="stacked.y"]') || null;
    return (title ? bindPieTitleInlineInteraction(title, ownerSession) : true)
      && (axisTitle ? bindPieAxisTitleInlineInteraction(axisTitle, ownerSession, 'stacked.y') : true);
  }

  function bindPieAxisTitleInlineInteraction(node, ownerSession = null, key = ''){
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    if(!node || !owner || key !== 'stacked.y' || typeof Shared.makeEditable !== 'function') return false;
    let editInitialValue = null;
    const writeOverride = (value, reason = 'pie-stacked-axis-title-draft') => {
      const normalized = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
      const overrides = normalizePieAxisTitleOverrides(owner.state?.axisTitleOverrides);
      overrides[key] = normalized;
      patchPieVisualState(owner, { axisTitleOverrides: overrides }, { reason });
      Shared.textBlock?.markDraftModified?.(node, owner, 'pie', reason);
      return normalized;
    };
    Shared.makeEditable(node, value => {
      const current = normalizePieAxisTitleOverrides(owner.state?.axisTitleOverrides || state.axisTitleOverrides);
      const previous = editInitialValue != null ? editInitialValue : (current[key] ?? 'Percentage');
      const nextValue = value == null ? '' : String(value).replace(/\r\n?/g, '\n');
      if(previous === nextValue) return;
      const apply = next => {
        const normalized = String(next == null ? '' : next).replace(/\r\n?/g, '\n');
        writeOverride(normalized, 'pie-stacked-axis-title-edit');
        if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized) node.textContent = normalized;
        schedulePieDrawForSession(owner, { reason: 'pie-stacked-axis-title-edit', renderImpact: 'layout' });
      };
      apply(nextValue);
      recordPieChange(`pie:${key}`, previous, nextValue, apply);
    }, {
      getInitialValue: () => String(normalizePieAxisTitleOverrides(owner.state?.axisTitleOverrides || state.axisTitleOverrides)[key] ?? 'Percentage'),
      onEditCheckpoint: (currentValue, _target, reason) => {
        const nextValue = String(currentValue == null ? '' : currentValue).replace(/\r\n?/g, '\n');
        if(reason === 'history-restore'){
          editInitialValue = nextValue;
          return true;
        }
        const current = normalizePieAxisTitleOverrides(owner.state?.axisTitleOverrides || state.axisTitleOverrides);
        const previous = editInitialValue != null ? editInitialValue : (current[key] ?? 'Percentage');
        if(previous === nextValue) return false;
        recordPieChange(`pie:${key}`, previous, nextValue, value => {
          const normalized = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
          writeOverride(normalized, 'pie-stacked-axis-title-edit');
          if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized) node.textContent = normalized;
          schedulePieDrawForSession(owner, { reason: 'pie-stacked-axis-title-edit', renderImpact: 'layout' });
          return true;
        });
        editInitialValue = nextValue;
        return true;
      },
      onEditStart: () => {
        const current = normalizePieAxisTitleOverrides(owner.state?.axisTitleOverrides || state.axisTitleOverrides);
        editInitialValue = current[key] ?? 'Percentage';
      },
      onInput: value => { writeOverride(value); },
      onEditEnd: (_target, finalValue) => {
        const current = normalizePieAxisTitleOverrides(owner.state?.axisTitleOverrides || state.axisTitleOverrides);
        const nextValue = String(finalValue == null ? '' : finalValue).replace(/\r\n?/g, '\n');
        if((current[key] ?? 'Percentage') !== nextValue) writeOverride(nextValue, 'pie-stacked-axis-title-cancel');
        editInitialValue = null;
      }
    });
    return true;
  }

  function bindPieRadialTitleDragInteraction(title, svg, ownerSession = null){
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    if(!title || !svg || !owner || typeof Shared.enableLabelDrag !== 'function'){
      return false;
    }
    const svgWidth = Number(svg.getAttribute('width')) || Number(svg.viewBox?.baseVal?.width) || 1;
    const svgHeight = Number(svg.getAttribute('height')) || Number(svg.viewBox?.baseVal?.height) || 1;
    Shared.enableLabelDrag(title, svg, {
      positionMetrics: {
        xOrigin: 0,
        xScale: svgWidth,
        yOrigin: 0,
        yScale: svgHeight
      },
      onDragEnd: pos => {
        patchPieLabelPosition(owner, 'title', {
          x: pos.x,
          y: pos.y,
          relX: pos.x / svgWidth,
          relY: pos.y / svgHeight
        }, { reason: 'pie-title-position' });
        pieDebug('Debug: pie title position saved', {
          absolute: pos,
          relative: { relX: pos.x / svgWidth, relY: pos.y / svgHeight }
        });
      }
    });
    return true;
  }

  function rehydratePieRadialTitleInteractions(svg, ownerSession = null){
    const title = svg?.querySelector?.('[data-font-role="graphTitle"]') || null;
    if(!title){
      return true;
    }
    return bindPieTitleInlineInteraction(title, ownerSession)
      && bindPieRadialTitleDragInteraction(title, svg, ownerSession);
  }

  function bindPieStackedTitleDragInteraction(title, svg, ownerSession = null){
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    if(!title || !svg || !owner || typeof Shared.enableLabelDrag !== 'function'){
      return false;
    }
    Shared.enableLabelDrag(title, svg, {
      owner,
      tabId: owner.tabId,
      deferInitialConstraint: true,
      onPositionChange: position => patchPieLabelPosition(owner, 'title', {
        x: position.x,
        y: position.y
      }, { reason: 'pie-stacked-title-position' })
    });
    return title.__graphitixLabelDragBinding?.svg === svg;
  }

  function stampPieLegendDragMetrics(legend, metrics = {}){
    if(!legend?.dataset){
      return;
    }
    const values = {
      legendDragOriginX: metrics.originX ?? metrics.reserveOriginX,
      legendDragOriginY: metrics.originY ?? metrics.reserveOriginY,
      legendDragScaleX: metrics.scaleX ?? metrics.reserveScaleX ?? metrics.svgWidth ?? metrics.width,
      legendDragScaleY: metrics.scaleY ?? metrics.reserveScaleY ?? metrics.svgHeight ?? metrics.height
    };
    Object.entries(values).forEach(([key, value]) => {
      if(Number.isFinite(Number(value))){
        legend.dataset[key] = String(Number(value));
      }
    });
  }

  function applyPieColorValue(label, value){
    const nextValue = value != null ? String(value) : '';
    const previousValue = state.colors[label] || '';
    if(nextValue){
      if(previousValue === nextValue){
        return true;
      }
      state.colors[label] = nextValue;
    }else if(previousValue){
      delete state.colors[label];
    }else{
      return true;
    }
    schedulePieViewRefresh('color-change', { renderImpact: 'paint' });
    return true;
  }

  function collectPieTraceLabels(target){
    const labels = new Set();
    const addLabel = value => {
      const normalized = String(value == null ? '' : value).trim();
      if(normalized){
        labels.add(normalized);
      }
    };
    const root = state.svgBox || state.root || global.document;
    if(root?.querySelectorAll){
      root.querySelectorAll('#pieSvg [data-pie-trace="1"]').forEach(node => {
        addLabel(node.getAttribute?.('data-pie-trace-label'));
      });
    }
    if(target){
      addLabel(target.getAttribute?.('data-pie-trace-label'));
    }
    Object.keys(state.colors || {}).forEach(addLabel);
    return Array.from(labels);
  }

  function resolvePieScopedTraceLabel(context, fallbackLabel){
    const ctx = context && typeof context === 'object' ? context : {};
    const scope = String(ctx.scope || '').trim();
    if(scope === 'global'){
      return '';
    }
    if(String(ctx.scope || '').trim() === 'trace' && String(ctx.scopeDataset || '').trim()){
      return String(ctx.scopeDataset).trim();
    }
    return String(fallbackLabel || '').trim();
  }

  function getPieChartTypeValue(){
    return normalizePieRuntimeControls({
      chartType: getPieNodeById('pieChartType')?.value || state.controls?.chartType || 'pie'
    }).chartType;
  }

  function isPieRadialChartType(){
    return getPieChartTypeValue() !== 'stacked';
  }

  function normalizePieStartAngleValue(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return 0;
    }
    return Math.round(numeric * 1000) / 1000;
  }

  function getPieAxisPresentationHost(){
    return getPieNodeById('pieChartType')?.closest('.config-panel')?.querySelector('[data-cartesian-axis-presentation-host="pie"]') || null;
  }

  function syncPieChartTypeControlVisibility(){
    const hideRadialControls = !isPieRadialChartType();
    const axisPresentationHost = getPieAxisPresentationHost();
    const stackedOptions = axisPresentationHost?.closest('[data-cartesian-stacked-only]');
    if(stackedOptions) stackedOptions.hidden = !hideRadialControls;
    if(axisPresentationHost) axisPresentationHost.hidden = !hideRadialControls;
    const radialFrameLabel = getPieNodeById('pieShowFrame')?.closest('label');
    if(radialFrameLabel) radialFrameLabel.hidden = hideRadialControls;
    const stackOrderLabel = getPieNodeById('pieStackOrder')?.closest('label');
    if(stackOrderLabel) stackOrderLabel.hidden = !hideRadialControls;
    if(pieStartAngleToolbarField){
      pieStartAngleToolbarField.hidden = hideRadialControls;
    }
    refreshPieAppearancePanels(getActivePieSessionForState());
  }

  function setPieStartAngleFromToolbar(value){
    const input = getPieNodeById('pieStartAngle');
    if(!input){
      return;
    }
    input.value = String(normalizePieStartAngleValue(value));
    const session = getActivePieSessionForState();
    syncPieRuntimeControlsFromDom(session);
    schedulePieViewRefresh('trace-start-angle-change', { tabId: session?.tabId || undefined, renderImpact: 'layout' });
  }

  function mountPieStartAngleTraceToolbar(toolbar){
    pieStartAngleToolbarField = null;
    if(!toolbar?.wrap || !isPieRadialChartType()){
      return;
    }
    const doc = toolbar.wrap.ownerDocument || global.document;
    if(!doc){
      return;
    }
    const toolbarApi = Shared.getWorkspaceToolbarApi?.();
    if(!toolbarApi || typeof toolbarApi.createLabeledField !== 'function'){
      return;
    }
    const input = doc.createElement('input');
    input.type = 'number';
    input.step = '1';
    input.value = String(normalizePieStartAngleValue(getPieNodeById('pieStartAngle')?.value));
    input.setAttribute('aria-label', 'Start angle');
    input.setAttribute('data-undo-ignore', '1');
    input.className = 'additional-line-controls-panel__input additional-line-controls-panel__input--small workspace-toolbar__input-control';
    input.addEventListener('input', () => {
      setPieStartAngleFromToolbar(input.value);
    });
    const field = toolbarApi.createLabeledField({
      fieldClass: 'additional-line-controls-panel__field additional-line-controls-panel__field--numeric pie-start-angle-toolbar-field',
      label: 'Start angle',
      labelClass: 'additional-line-controls-panel__field-label',
      control: input
    }).field;
    toolbar.wrap.appendChild(field);
    pieStartAngleToolbarField = field;
    syncPieChartTypeControlVisibility();
  }

  function refreshPieAppearancePanels(owner){
    if(!owner || !isPieSessionActive(owner)) return;
    const host=Shared.workspaceToolbar?.resolveHost('pie');
    const panel=host?.querySelector(':scope > [data-pie-perimeter-panel]');
    if(panel?.dataset.ownerTabId===owner.tabId){
      panel.refreshPerimeter();
      syncPieStackWidthPanel(host,owner);
    }
  }

  function commitPieLabelPosition(owner, key, value){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab || !owner?.state) return false;
    const reason = 'pie-' + key + '-position';
    return Shared.styleUndo.commitLabelPosition({
      tab, key, value,
      read: () => normalizePieLabelPositions(owner.state.labelPositions)[key] ?? null,
      isLive: () => pieSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => pie.getPayload({ tab, tabId: owner.tabId }),
      project(next){
        patchPieLabelPosition(owner, key, next, { reason });
        if(isPieSessionActive(owner)) Shared.graphPresentationToolbar?.refresh?.();
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('pie', { tabId: owner.tabId, reason });
        if(isPieSessionActive(owner)) schedulePieDrawForSession(owner, { reason, tabId: owner.tabId, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
      }
    });
  }

  function commitPieLegendLayout(owner, value){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab || !owner?.state) return false;
    const reason = 'pie-legend-layout';
    return Shared.styleUndo.commitLegendLayout({
      tab, value,
      read: () => normalizePieRuntimeControls(owner.state.controls || {}).legendLayout,
      isLive: () => pieSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => pie.getPayload({ tab, tabId: owner.tabId }),
      project(next){
        owner.state.controls = normalizePieRuntimeControls({ ...(owner.state.controls || {}), legendLayout: next });
        owner.updatedAt = Date.now();
        if(isPieSessionActive(owner)){
          state.controls = normalizePieRuntimeControls(owner.state.controls);
          Shared.graphPresentationToolbar?.refresh?.();
        }
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('pie', { tabId: owner.tabId, reason });
        if(isPieSessionActive(owner)){
          schedulePieDrawForSession(owner, { reason, tabId: owner.tabId, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
        }
      }
    });
  }

  function editPieAppearanceControls(owner,patch,label){
    if(!owner?.tabId || getPieSession(owner.tabId,{}, {create:false})!==owner) return;
    const prior=normalizePieRuntimeControls(owner.state.controls);
    const next=normalizePieRuntimeControls({...prior,...patch});
    const keys=Object.keys(patch).filter(key=>prior[key]!==next[key]);
    if(!keys.length) return;
    const from=Object.fromEntries(keys.map(key=>[key,prior[key]]));
    const to=Object.fromEntries(keys.map(key=>[key,next[key]]));
    const reason=Object.hasOwn(patch,'stackWidthFraction')?'pie-stack-width':'pie-perimeter';
    const apply=fields=>{
      if(getPieSession(owner.tabId,{}, {create:false})!==owner) return false;
      owner.state.controls=normalizePieRuntimeControls({...owner.state.controls,...fields});
      if(isPieSessionActive(owner)){
        state.controls=normalizePieRuntimeControls(owner.state.controls);
        refreshPieAppearancePanels(owner);
      }
      const config={...fields};
      if(Object.hasOwn(config,'outerBorderWidth')) config.outerBorderWidth=Number(config.outerBorderWidth);
      if(!Shared.componentLifecycle.persistOwnedUserState('pie',owner,{reason,payloadPatch:{config}})) return false;
      schedulePieDrawForSession(owner,{reason,tabId:owner.tabId,renderImpact:'layout'});
      return true;
    };
    if(apply(to)) pieUndoManager?.recordStateChange({
      label,scope:'pieGraphPanel',tabId:owner.tabId,from,to,apply
    });
  }

  function syncPiePerimeterPanel(host,owner){
    if(!host || !owner || !isPieSessionActive(owner)) return false;
    let panel=host.querySelector(':scope > [data-pie-perimeter-panel]');
    if(panel && panel.dataset.ownerTabId!==owner.tabId){panel.remove();panel=null;}
    if(!panel){
      const api=Shared.workspaceToolbar,doc=host.ownerDocument;
      const parts=api.createSubPanel({panelClass:'additional-line-controls-panel',
        title:'Outer border',rowClass:'additional-line-controls-panel__row'});
      panel=parts.panel;
      panel.dataset.piePerimeterPanel='1';panel.dataset.ownerTabId=owner.tabId;
      parts.title.classList.add('additional-line-controls-panel__title');
      const enabled=doc.createElement('input');enabled.type='checkbox';
      enabled.setAttribute('aria-label','Show outer border');
      const paint=api.createBorderStyleControl({chipTitle:'Edit outer border color',chipAriaLabel:'Outer border color'});
      paint.value.hidden=true;
      const width=doc.createElement('input');
      Object.assign(width,{type:'number',min:'0',step:'any',
        className:'additional-line-controls-panel__input additional-line-controls-panel__input--small'});
      width.setAttribute('aria-label','Outer border width');
      for(const input of [enabled,paint.colorInput,width]){
        input.dataset.undoIgnore='1';input.dataset.sessionIgnoreDirty='1';
      }
      for(const [label,control] of [['Show',enabled],['Color',paint.control],['Width',width]]){
        parts.row.appendChild(api.createLabeledField({
          fieldClass:'additional-line-controls-panel__field',label,
          labelClass:'additional-line-controls-panel__field-label',control
        }).field);
      }
      const live=()=>panel.isConnected&&isPieSessionActive(owner)
        &&getPieSession(owner.tabId,{}, {create:false})===owner;
      const commit=(patch,label)=>{
        if(live()) editPieAppearanceControls(owner,patch,label);
        panel.refreshPerimeter();
      };
      panel.refreshPerimeter=()=>{
        if(!live()) return;
        const controls=normalizePieRuntimeControls(owner.state.controls);
        enabled.checked=controls.outerBorderEnabled;
        width.value=controls.outerBorderWidth;
        paint.colorInput.value=/^#[0-9a-f]{6}$/i.test(controls.outerBorderColor)?controls.outerBorderColor:'#000000';
        paint.preview.style.background=controls.outerBorderColor;
      };
      enabled.addEventListener('change',()=>{
        const controls=normalizePieRuntimeControls(owner.state.controls);
        commit({outerBorderEnabled:enabled.checked,
          ...(enabled.checked&&!(Number(controls.outerBorderWidth)>0)?{outerBorderWidth:'1'}:{})},'Outer border visibility');
      });
      width.addEventListener('change',()=>{
        if(width.value.trim()&&Number.isFinite(Number(width.value))){
          commit({outerBorderWidth:String(Math.max(0,Number(width.value)))},'Outer border width');
        }else panel.refreshPerimeter();
      });
      paint.colorInput.addEventListener('change',()=>commit({outerBorderColor:paint.colorInput.value},'Outer border color'));
      paint.chip.addEventListener('click',event=>{
        event.preventDefault();event.stopPropagation();
        if(!live()) return;
        Shared.openColorPicker({anchor:paint.chip,color:owner.state.controls.outerBorderColor,
          onChange:value=>commit({outerBorderColor:value},'Outer border color')});
      });
      host.appendChild(panel);
    }
    panel.refreshPerimeter();
    return true;
  }

  function syncPieStackWidthPanel(host,owner){
    if(!host || !owner || !isPieSessionActive(owner)) return;
    let panel=host.querySelector(':scope > [data-pie-stack-width-panel]');
    if(panel && (panel.dataset.ownerTabId!==owner.tabId || owner.state.controls.chartType!=='stacked')){
      panel.remove();panel=null;
    }
    if(owner.state.controls.chartType!=='stacked') return;
    if(!panel){
      const api=Shared.workspaceToolbar,doc=host.ownerDocument;
      const parts=api.createSubPanel({panelClass:'additional-line-controls-panel',
        title:'Stack geometry',rowClass:'additional-line-controls-panel__row'});
      panel=parts.panel;
      panel.dataset.pieStackWidthPanel='1';panel.dataset.ownerTabId=owner.tabId;
      parts.title.classList.add('additional-line-controls-panel__title');
      const width=doc.createElement('input');
      Object.assign(width,{type:'number',min:'0.01',max:'100',step:'any',placeholder:'Auto',
        className:'additional-line-controls-panel__input additional-line-controls-panel__input--small'});
      width.setAttribute('aria-label','Stack width (%)');
      width.title='Percent of the category band. Leave empty for automatic spacing.';
      width.dataset.undoIgnore='1';width.dataset.sessionIgnoreDirty='1';
      parts.row.appendChild(api.createLabeledField({
        fieldClass:'additional-line-controls-panel__field',label:'Width (%)',
        labelClass:'additional-line-controls-panel__field-label',control:width
      }).field);
      const live=()=>panel.isConnected&&isPieSessionActive(owner)
        &&getPieSession(owner.tabId,{}, {create:false})===owner;
      panel.refreshStackWidth=()=>{
        if(!live()) return;
        const fraction=normalizePieStackWidthFraction(owner.state.controls.stackWidthFraction);
        width.value=fraction==null?'':String(Number((fraction*100).toPrecision(12)));
      };
      width.addEventListener('change',()=>{
        if(!live()) return;
        const value=width.value.trim();
        const fraction=value===''?null:normalizePieStackWidthFraction(Number(value)/100);
        if(value===''||fraction!=null){
          editPieAppearanceControls(owner,{stackWidthFraction:fraction},'Stack width');
        }
        panel.refreshStackWidth();
      });
      host.appendChild(panel);
    }
    panel.refreshStackWidth();
  }

  pie.openDefaultFormatToolbar=function openDefaultFormatToolbar(tabId,section){
    const owner=getPieSession(tabId,{}, {create:false});
    const api=Shared.workspaceToolbar,host=api.resolveHost('pie');
    if(!owner || !isPieSessionActive(owner) || !host || !section.contains(host)) return false;
    if(host.dataset.workspaceTabId!==tabId || !host.classList.contains('font-toolbar-host--visible')){
      api.mountPanels(host,[]);
    }
    if(!syncPiePerimeterPanel(host,owner)) return false;
    syncPieStackWidthPanel(host,owner);
    api.showHost(host,{ownerTabId:tabId,hostClass:'font-toolbar-host--line-dual'});
    return true;
  };

  function showPieTraceFormatControls(target){
    const doc = global.document;
    if(!doc){
      return;
    }
    try{
      if(typeof Shared.hideAllFormatControls === 'function'){
        Shared.hideAllFormatControls({ force: true });
      }
    }catch(_err){}
    if(!Shared.symbolToolbar || typeof Shared.symbolToolbar.show !== 'function'){
      pieDebug('Debug: pie trace toolbar unavailable');
      return;
    }
    const targetTraceLabel = String(
      (typeof target?.getAttribute === 'function' ? target.getAttribute('data-pie-trace-label') : '')
      || ''
    ).trim();
    const toolbarOwnerSession = getPieProjectionSession({ reason: 'pie-trace-toolbar-open' });
    const toolbarOwnerTabId = toolbarOwnerSession?.tabId || getPieProjectionTabId() || null;
    const canEditToolbarOwner = () => !toolbarOwnerSession || isPieSessionActive(toolbarOwnerSession);
    const traceLabels = collectPieTraceLabels(target);
    const defaultScopeValue = targetTraceLabel && typeof Shared.encodeScopeValue === 'function'
      ? Shared.encodeScopeValue('trace', targetTraceLabel)
      : 'global';
    const resolveTraceNodes = traceLabel => {
      const root = state.svgBox || state.root || doc;
      const nodes = Array.from(root.querySelectorAll?.('#pieSvg [data-pie-trace="1"]') || []);
      const normalized = String(traceLabel == null ? '' : traceLabel).trim();
      if(!normalized){
        return nodes;
      }
      return nodes.filter(node => String(node?.getAttribute?.('data-pie-trace-label') || '').trim() === normalized);
    };
    const applyTraceFill = (traceLabel, value) => {
      if(!canEditToolbarOwner()){
        return false;
      }
      const nextValue = value || '#888888';
      const targetLabel = String(traceLabel == null ? '' : traceLabel).trim();
      if(targetLabel){
        state.colors[targetLabel] = nextValue;
        resolveTraceNodes(targetLabel).forEach(node => node.setAttribute('fill', nextValue));
        return true;
      }
      traceLabels.forEach(label => {
        state.colors[label] = nextValue;
      });
      resolveTraceNodes('').forEach(node => node.setAttribute('fill', nextValue));
      return true;
    };
    const commitTraceFill = reason => {
      capturePieSessionStateFromActive(toolbarOwnerSession, {
        reason,
        captureStatsPanel: false
      });
    };
    const commitTraceBorder = reason => {
      if(!canEditToolbarOwner()){
        return false;
      }
      syncPieRuntimeControlsFromDom(toolbarOwnerSession);
      capturePieSessionStateFromActive(toolbarOwnerSession, {
        reason,
        captureStatsPanel: false
      });
      if(projectPieTraceBorderStyle(toolbarOwnerSession)){
        return true;
      }
      schedulePieViewRefresh(reason, { tabId: toolbarOwnerTabId || undefined, renderImpact: 'layout' });
      return false;
    };
    const toolbar = Shared.symbolToolbar.show({
      document: doc,
      target,
      anchorId: 'pieFontHost',
      scopeId: 'pie',
      panelTitle: 'Trace',
      ribbonProvider: 'trace',
      formClass: 'workspace-toolbar__form workspace-toolbar__form--single scatter-format-controls pie-trace-controls',
      scope: {
        label: 'Scope',
        options: [{ value: 'global', label: 'Global', disabled: false }].concat(traceLabels.map(label => ({
          value: typeof Shared.encodeScopeValue === 'function' ? Shared.encodeScopeValue('trace', label) : label,
          label,
          datasetLabel: label,
          scopeKind: 'trace',
          scopeDataset: label,
          disabled: false
        }))),
        value: defaultScopeValue
      },
      fillShape: {
        label: 'Fill',
        showShapePicker: false,
        shapeOptions: [{ value: 'square', label: 'Square' }],
        getColor(context){
          const scopedTrace = resolvePieScopedTraceLabel(context, targetTraceLabel);
          if(scopedTrace){
            return state.colors[scopedTrace] || target?.getAttribute?.('fill') || '#888888';
          }
          return target?.getAttribute?.('fill') || '#888888';
        },
        getShape(){
          return 'square';
        },
        onColorInput(value, context){
          const scopedTrace = resolvePieScopedTraceLabel(context, targetTraceLabel);
          if(applyTraceFill(scopedTrace, value)){
            commitTraceFill('pie-trace-fill-input');
          }
        },
        onColorChange(value, context){
          const scopedTrace = resolvePieScopedTraceLabel(context, targetTraceLabel);
          if(!applyTraceFill(scopedTrace, value)){
            return;
          }
          commitTraceFill('pie-trace-fill-change');
          if(!resolveTraceNodes(scopedTrace).length){
            schedulePieViewRefresh('trace-fill-change', { tabId: toolbarOwnerTabId || undefined, renderImpact: 'paint' });
          }
        }
      },
      border: {
        label: 'Border',
        getColor(){
          return getPieNodeById('pieBorderColor')?.value || '#ffffff';
        },
        onColorInput(value){
          if(!canEditToolbarOwner()){
            return;
          }
          const input = getPieNodeById('pieBorderColor');
          if(input){
            input.value = value || '#ffffff';
          }
          commitTraceBorder('pie-trace-border-color-input');
        },
        onColorChange(value){
          if(!canEditToolbarOwner()){
            return;
          }
          const input = getPieNodeById('pieBorderColor');
          if(input){
            input.value = value || '#ffffff';
          }
          commitTraceBorder('pie-trace-border-color-change');
        },
        getWidth(){
          const raw = Number.parseFloat(getPieNodeById('pieBorderWidth')?.value);
          return Number.isFinite(raw) ? Math.max(0, raw) : 0;
        },
        onWidthChange(value){
          if(!canEditToolbarOwner()){
            return;
          }
          const numeric = Number(value);
          const normalized = Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
          const input = getPieNodeById('pieBorderWidth');
          if(input){
            input.value = String(normalized);
          }
          commitTraceBorder('pie-trace-border-width-change');
        }
      },
      size: {
        enabled: false,
        get(){ return 0; },
        onChange(){ return; }
      },
      transparency: {
        enabled: false
      }
    });
    mountPieStartAngleTraceToolbar(toolbar);
    syncPiePerimeterPanel(Shared.workspaceToolbar.resolveHost('pie'),toolbarOwnerSession);
    syncPieStackWidthPanel(Shared.workspaceToolbar.resolveHost('pie'),toolbarOwnerSession);
    pieDebug('Debug: pie trace format controls opened', {
      targetTraceLabel: targetTraceLabel || null,
      startAngleVisible: !!(pieStartAngleToolbarField && !pieStartAngleToolbarField.hidden)
    });
  }

  function handlePieLegendSwatchClick(payload){
    const entry = payload?.entry;
    const swatch = payload?.swatch;
    const event = payload?.event;
    if(!entry || !swatch || typeof Shared.openColorPicker !== 'function'){
      return;
    }
    if(event){ event.stopPropagation(); }
    const labelKey = entry.key || entry.label || entry.name;
    if(!labelKey){ return; }
    const currentColor = state.colors[labelKey] || entry.fill || '#888888';
    let previousColor = currentColor;
    Shared.openColorPicker({
      anchor: swatch,
      color: currentColor,
      onInput(value){
        applyPieColorValue(labelKey, value);
        pieDebug('Debug: pie legend color input', { label: labelKey, color: value });
      },
      onChange(value){
        const nextValue = value != null ? String(value) : '';
        if(nextValue === previousColor){
          return;
        }
        applyPieColorValue(labelKey, nextValue);
        recordPieChange(`pie:legend-color:${labelKey}`, previousColor, nextValue, val => applyPieColorValue(labelKey, val));
        previousColor = nextValue;
      }
    });
  }

  function bindPieLegendInteractions(legend, svg, ownerSession = null, metrics = {}){
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    const metricDatasetKeys = {
      originX: 'legendDragOriginX',
      reserveOriginX: 'legendDragOriginX',
      originY: 'legendDragOriginY',
      reserveOriginY: 'legendDragOriginY',
      scaleX: 'legendDragScaleX',
      reserveScaleX: 'legendDragScaleX',
      svgWidth: 'legendDragScaleX',
      width: 'legendDragScaleX',
      scaleY: 'legendDragScaleY',
      reserveScaleY: 'legendDragScaleY',
      svgHeight: 'legendDragScaleY',
      height: 'legendDragScaleY'
    };
    const metric = (...keys) => {
      for(const key of keys){
        const value = Number(metrics[key]);
        if(Number.isFinite(value)){
          return value;
        }
      }
      for(const key of keys){
        const value = Number(legend?.dataset?.[metricDatasetKeys[key]]);
        if(Number.isFinite(value)){
          return value;
        }
      }
      return undefined;
    };
    return Shared.bindLegendDragInteraction?.(legend, svg, {
      owner,
      originX: metric('originX', 'reserveOriginX') ?? 0,
      originY: metric('originY', 'reserveOriginY') ?? 0,
      scaleX: metric('scaleX', 'reserveScaleX', 'svgWidth', 'width'),
      scaleY: metric('scaleY', 'reserveScaleY', 'svgHeight', 'height'),
      positionAnchor: chartStyle.LEGEND_POSITION_ANCHOR,
      deferInitialConstraint: metrics.deferInitialConstraint,
      undoLabel: 'pie-legend',
      preparedPosition: true,
      onCommit: (value, dragOwner) => Shared.styleUndo.commitLegendPosition({
        owner:dragOwner,value,
        isLive:()=>pieSessionsByTabId.get(dragOwner.tabId) === dragOwner,
        read:()=>normalizePieLabelPositions(dragOwner.state.labelPositions).legend,
        project:position=>patchPieLabelPosition(dragOwner,'legend',position,{reason:'pie-legend-position'}),
        redraw:reason=>schedulePieDrawForSession(dragOwner,{reason,renderImpact:'layout',userInitiated:true,silentOverlay:true})
      })
    }) === true;
  }

  function constrainPieLegendPreview(legend, svg){
    // Resize previews must remain live, but they are not a user legend move and
    // therefore must not persist a position or bind another drag controller.
    return Shared.constrainLegendPositionToViewport?.(legend, svg)?.changed === true;
  }

  function resolvePieRadialLegendDefaultY(contentTop, contentHeight, legendLayout){
    const top = Number.isFinite(Number(contentTop)) ? Number(contentTop) : 0;
    const height = Math.max(0, Number(contentHeight) || 0);
    const legendHeight = Math.max(0, Number(legendLayout?.renderer?.height) || 0);
    return top + Math.max(0, (height - legendHeight) / 2);
  }

  function drawPieLegend(svg, legendLayout, defaults = {}, svgDimensions = {}, ownerSession = null){
    const renderer = legendLayout?.renderer;
    if(!svg || !renderer || !renderer.entries.length){
      return null;
    }
    const stored = state.labelPositions || {};

    // Get SVG dimensions for relative positioning
    const svgWidth = svgDimensions.width || (svg.getAttribute('width') ? parseFloat(svg.getAttribute('width')) : 500);
    const svgHeight = svgDimensions.height || (svg.getAttribute('height') ? parseFloat(svg.getAttribute('height')) : 400);

    const position = chartStyle.resolveLegendPosition(stored?.legend, {
      defaultX: Number.isFinite(defaults.x) ? defaults.x : 0,
      defaultY: Number.isFinite(defaults.y) ? defaults.y : 0,
      reserveOriginX: Number.isFinite(Number(svgDimensions.reserveOriginX)) ? Number(svgDimensions.reserveOriginX) : defaults.x,
      reserveOriginY: Number.isFinite(Number(svgDimensions.reserveOriginY)) ? Number(svgDimensions.reserveOriginY) : defaults.y,
      reserveScaleX: Number.isFinite(Number(svgDimensions.reserveScaleX)) ? Number(svgDimensions.reserveScaleX) : svgWidth,
      reserveScaleY: Number.isFinite(Number(svgDimensions.reserveScaleY)) ? Number(svgDimensions.reserveScaleY) : svgHeight,
      legacyOriginX: Number.isFinite(Number(svgDimensions.legacyOriginX)) ? Number(svgDimensions.legacyOriginX) : 0,
      legacyOriginY: Number.isFinite(Number(svgDimensions.legacyOriginY)) ? Number(svgDimensions.legacyOriginY) : 0,
      legacyScaleX: svgWidth,
      legacyScaleY: svgHeight
    });

    const legendGroup = renderer.draw(svg, {
      x: position.x,
      y: position.y,
      canonicalX: position.canonicalX,
      canonicalY: position.canonicalY
    });
    if(!legendGroup){
      return null;
    }
    const textNodes = legendGroup.querySelectorAll('text');
    textNodes.forEach((node, index) => {
      markFontEditable(node,'legend',`legend-${index}`);
    });
    if(!state.resizeState?.active){
      bindPieLegendInteractions(legendGroup, svg, ownerSession, {
        originX: position.originX,
        originY: position.originY,
        scaleX: position.scaleX,
        scaleY: position.scaleY,
        svgWidth,
        svgHeight
      });
    }
    return legendGroup;
  }

  let pieLegendControl = null;
  let pieShowLegendInput = null;
  let pieStartAngleToolbarField = null;
  let pieLockRatioInput = null;
  let pieLockRatioEnforcePrevious = null;
  let pieLockRatioEnforcing = false;

  function refreshPieLegendControlBinding(){
    const legendInput = getPieNodeById('pieShowLegend');
    if(legendInput){
      pieShowLegendInput = legendInput;
      const legendHost = legendInput.closest('label');
      if(legendHost){
        pieLegendControl = legendHost;
      }
    }
    if(!state.svgBox || !state.svgBox.isConnected){
      const nextSvgBox = queryPieRoot('#pieGraphPanel .svgbox');
      if(nextSvgBox){
        state.svgBox = nextSvgBox;
      }
    }
  }

  function ensurePieLegendControlPlacement(){
    refreshPieLegendControlBinding();
    if(!pieLegendControl || !state.svgBox){
      return;
    }
    if(Shared.resizer && typeof Shared.resizer.ensureLegendControlPlacement === 'function'){
      Shared.resizer.ensureLegendControlPlacement({
        svgBox: state.svgBox,
        control: pieLegendControl,
        debugLabel: 'pie-legend'
      });
    }
  }

  function getPieLockRatioCheckbox(){
    const activeTabId = String(getPieProjectionTabId() || '').trim();
    const isOwnedByActiveTab = node => {
      if(!node || !node.isConnected){
        return false;
      }
      const ownerRoot = node.closest?.('[data-workspace-tab-id], [data-tab-id], [data-graphitix-tab-id]') || null;
      const ownerTabId = String(
        ownerRoot?.getAttribute?.('data-workspace-tab-id')
        || ownerRoot?.getAttribute?.('data-tab-id')
        || ownerRoot?.getAttribute?.('data-graphitix-tab-id')
        || ownerRoot?.dataset?.workspaceTabId
        || ownerRoot?.dataset?.tabId
        || ''
      ).trim();
      return !activeTabId || !ownerTabId || ownerTabId === activeTabId;
    };
    if(pieLockRatioInput && isOwnedByActiveTab(pieLockRatioInput)){
      return pieLockRatioInput;
    }
    pieLockRatioInput = null;
    let svgBox = state.svgBox && isOwnedByActiveTab(state.svgBox) ? state.svgBox : null;
    if(!svgBox){
      svgBox = getPieNodeById('pieGraphPanel', activeTabId || null)?.querySelector?.('.svgbox') || null;
    }
    if(!svgBox || !isOwnedByActiveTab(svgBox)){
      return null;
    }
    const controlsHost = Shared.resizer?.getGraphControlsHost?.({ svgBox }) || svgBox;
    const checkbox = controlsHost.querySelector('.resizer-aspect-checkbox');
    if(checkbox && isOwnedByActiveTab(checkbox)){
      pieLockRatioInput = checkbox;
      return checkbox;
    }
    return null;
  }

  function getPieLockRatioEnforcePrevious(){
    const value = state.lockRatioEnforcePrevious;
    if(value === true || value === false){
      return !!value;
    }
    return (pieLockRatioEnforcePrevious === true || pieLockRatioEnforcePrevious === false)
      ? !!pieLockRatioEnforcePrevious
      : null;
  }

  function setPieLockRatioEnforcePrevious(value){
    const normalized = (value === true || value === false) ? !!value : null;
    pieLockRatioEnforcePrevious = normalized;
    state.lockRatioEnforcePrevious = normalized;
    const session = getActivePieSessionForState?.();
    if(session?.state){
      session.state.lockRatioEnforcePrevious = normalized;
      session.updatedAt = Date.now();
    }
    return normalized;
  }

  function getPieSavedAspectLockPreference(){
    const activeTabId = normalizePieSessionTabId(getPieProjectionTabId() || null, { reason: 'pie-aspect-lock-preference' });
    const tab = activeTabId ? global.Main?.session?.workspaceState?.tabs?.find?.(item => String(item?.id || '') === String(activeTabId)) : null;
    const layoutValue = tab?.layoutState?.svgBox?.dataset?.resizerAspectLocked;
    if(layoutValue === 'true' || layoutValue === 'false'){
      return layoutValue === 'true';
    }
    const payloadValue = tab?.payload?.meta?.graphSizing?.display?.aspectLocked;
    if(payloadValue === true || payloadValue === false){
      return !!payloadValue;
    }
    return null;
  }

  function syncPieAspectControls(reason){
    if(pieLockRatioEnforcing){
      return;
    }
    pieLockRatioEnforcing = true;
    try{
      const chartTypeValue = getPieNodeById('pieChartType')?.value || 'pie';
      const activeTabId = normalizePieSessionTabId(getPieProjectionTabId() || null, { reason: 'pie-aspect-owner' });
      const activeSvgBox = getPieNodeById('pieGraphPanel', activeTabId || null)?.querySelector?.('.svgbox') || null;
      const activeTab = activeTabId
        ? global.Main?.session?.workspaceState?.tabs?.find?.(item => String(item?.id || '') === String(activeTabId))
        : null;
      const payloadChartType = String(activeTab?.payload?.config?.chartType || '').trim().toLowerCase();
      const stateChartType = normalizePieRuntimeControls(state.controls || {}).chartType;
      if(activeTab?.loadedFromArchive === true
        && activeTab.userModified !== true
        && payloadChartType
        && payloadChartType !== stateChartType){
        return;
      }
      const shouldEnforceLockRatio = chartTypeValue === 'pie' || chartTypeValue === 'donut';
      const lockRatioCheckbox = getPieLockRatioCheckbox();
      if(lockRatioCheckbox){
        const lockLabel = lockRatioCheckbox.closest('label');
        const resizerApi = activeSvgBox?.__sharedResizableBoxApi || null;
        if(shouldEnforceLockRatio){
          resizerApi?.setAspectLocked?.(true, { reason: 'pie-forced-lock-ratio' });
          lockRatioCheckbox.disabled = true;
          if(lockLabel){
            if(!lockLabel.__pieOriginalTitle){
              lockLabel.__pieOriginalTitle = lockLabel.title || '';
            }
            lockLabel.title = 'Locked for Pie and Donut charts';
          }
        }else{
          lockRatioCheckbox.disabled = false;
          if(lockLabel && lockLabel.__pieOriginalTitle !== undefined){
            lockLabel.title = lockLabel.__pieOriginalTitle;
            delete lockLabel.__pieOriginalTitle;
          }
          const restoreValue = getPieLockRatioEnforcePrevious();
          const savedAspectLock = getPieSavedAspectLockPreference();
          const targetValue = restoreValue !== null
            ? restoreValue
            : (reason === 'chart-type-change' ? false : savedAspectLock);
          if(targetValue !== null){
            setPieLockRatioEnforcePrevious(null);
            resizerApi?.setAspectLocked?.(targetValue, { reason: 'pie-restore-lock-ratio' });
          }
        }
      }
    }finally{
      pieLockRatioEnforcing = false;
    }
  }

  const bindPieControlHandler = Shared.componentLifecycle.createOwnerControlBinder({
    componentKey: 'pie',
    resolveOwner: (event, meta) => getPieSessionForEvent(event, { reason: meta?.reason }, { create: false }),
    isOwnerActive: session => !!session && isPieSessionActive(session)
  });

  function getPieStatsConfig(){
    if(!state.statsConfig || typeof state.statsConfig !== 'object'){
      state.statsConfig = createDefaultPieStatsConfig();
    }
    if(!(state.statsConfig.selectedCols instanceof Set)){
      const selectedSource = Array.isArray(state.statsConfig.selectedCols)
        ? state.statsConfig.selectedCols
        : (Array.isArray(state.statsConfig.selectedColumns) ? state.statsConfig.selectedColumns : []);
      state.statsConfig.selectedCols = new Set(selectedSource);
    }
    if(!(state.statsConfig.requestedSelectedCols instanceof Set)){
      state.statsConfig.requestedSelectedCols = new Set(state.statsConfig.requestedSelectedCols || state.statsConfig.selectedCols);
    }
    if(!(state.statsConfig.customPairs instanceof Set)){
      state.statsConfig.customPairs = new Set(Array.isArray(state.statsConfig.customPairs) ? state.statsConfig.customPairs : []);
    }
    if(!state.statsConfig.advisor || typeof state.statsConfig.advisor !== 'object'){
      state.statsConfig.advisor = { open: false, answers: {} };
    }
    if(!state.statsConfig.advisor.answers || typeof state.statsConfig.advisor.answers !== 'object'){
      state.statsConfig.advisor.answers = {};
    }
    return state.statsConfig;
  }

  function resolvePieStatsInferenceTabId(){
    return getPieProjectionTabId() || global.Main?.session?.getActiveTab?.()?.id || null;
  }

  function getPieStatsAlpha(){
    const inference = Shared.statsInference;
    return typeof inference?.getAlpha === 'function'
      ? inference.getAlpha({ tabId: resolvePieStatsInferenceTabId() })
      : 0.05;
  }

  function getPieStatsTargetFdr(){
    const inference = Shared.statsInference;
    return typeof inference?.getTargetFdr === 'function'
      ? inference.getTargetFdr({ tabId: resolvePieStatsInferenceTabId() })
      : 0.05;
  }

  function getPieStatsComparisonMethod(){
    const stats = getPieStatsConfig();
    const pairCount = estimatePieStatsComparisonCount();
    return stats.scope === 'gof' || pairCount <= 1 ? 'none' : sanitizePieStatsCorrection(stats.correction);
  }

  function buildPieStatsInferenceSnapshot(){
    const stats = getPieStatsConfig();
    const hasPairwise = stats.scope !== 'gof' && estimatePieStatsComparisonCount() > 0;
    const inference = Shared.statsInference;
    if(typeof inference?.createSnapshot !== 'function'){
      return {
        alpha: getPieStatsAlpha(),
        targetFdr: getPieStatsTargetFdr()
      };
    }
    return inference.createSnapshot({
      tabId: resolvePieStatsInferenceTabId(),
      method: getPieStatsComparisonMethod(),
      includeOverall: true,
      includeComparisons: hasPairwise
    });
  }

  function createPieOverallInferenceSpec(){
    const inference = Shared.statsInference;
    return typeof inference?.createDecisionSpec === 'function'
      ? inference.createDecisionSpec({
          tabId: resolvePieStatsInferenceTabId(),
          criterion: 'alpha',
          method: 'none',
          valueKind: 'raw-p'
        })
      : { criterion: 'alpha', level: getPieStatsAlpha(), method: 'none', valueKind: 'raw-p' };
  }

  function createPiePairwiseInferenceSpec(){
    const method = getPieStatsComparisonMethod();
    const inference = Shared.statsInference;
    return typeof inference?.createDecisionSpec === 'function'
      ? inference.createDecisionSpec({
          tabId: resolvePieStatsInferenceTabId(),
          method,
          valueKind: method === 'none' ? 'raw-p' : 'adjusted-p'
        })
      : {
          criterion: method === 'bh' || method === 'by' ? 'fdr' : 'alpha',
          level: method === 'bh' || method === 'by' ? getPieStatsTargetFdr() : getPieStatsAlpha(),
          method,
          valueKind: method === 'none' ? 'raw-p' : 'adjusted-p'
        };
  }

  function getPieAdvisorState(session = null){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    if(owner){
      if(isPieSessionActive(owner)){
        const stats = getPieStatsConfig();
        stats.advisor = owner.advisor;
      }
      return owner.advisor;
    }
    const stats = getPieStatsConfig();
    return stats.advisor;
  }

  function persistPieStatsTabState(reason, session = null){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    const tabId = String(owner?.tabId || getPieProjectionTabId() || '').trim();
    if(!tabId){
      return false;
    }
    return Shared.componentLifecycle?.persistOwnedUserState?.(
      'pie',
      { tabId, session: owner },
      { reason: reason || 'pie-stats-state-change' }
    ) === true;
  }

  function rememberPieStatsState(reason, options = {}){
    if(state.applyingPayload && options.allowDuringPayload !== true){
      return null;
    }
    const session = ensurePieSessionOwnershipShape(options.session || getActivePieSessionForState());
    if(!session){
      return null;
    }
    const captured = capturePieSessionStateFromActive(session, {
      reason: reason || 'pie-stats-state',
      captureStats: true,
      syncControls: options.syncControls !== false
    });
    if(options.persist !== false){
      persistPieStatsTabState(reason || 'pie-stats-state', session);
    }
    return captured;
  }

  function sanitizePieStatsScope(value){
    const allowed = new Set(['gof', 'all', 'reference', 'custom']);
    return allowed.has(value) ? value : PIE_STATS_DEFAULT_SCOPE;
  }

  function sanitizePieStatsTest(value){
    const allowed = new Set(['chi-square', 'g-test', 'exact', 'auto']);
    return allowed.has(value) ? value : PIE_STATS_DEFAULT_TEST;
  }

  function sanitizePieStatsSparseThreshold(value){
    const numeric = Math.floor(Number(value));
    if(Number.isFinite(numeric) && numeric >= 1 && numeric <= 100){
      return numeric;
    }
    return PIE_STATS_DEFAULT_SPARSE_THRESHOLD;
  }

  const PIE_EXACT_TABLE_LIMIT = 100000;
  const PIE_EXACT_NODE_LIMIT = 1000000;

  function pieLogFactorial(value){
    const numeric = Number(value);
    return Number.isSafeInteger(numeric) && numeric >= 0 && typeof Shared.stats?.logGamma === 'function'
      ? Shared.stats.logGamma(numeric + 1)
      : NaN;
  }

  function addPieLogProbabilities(left, right){
    if(left === -Infinity) return right;
    if(right === -Infinity) return left;
    const high = Math.max(left, right);
    const low = Math.min(left, right);
    return high + Math.log1p(Math.exp(low - high));
  }

  function enumeratePieContingencyTables(rowSums, colSums, visit){
    const rowCount = rowSums.length;
    const colCount = colSums.length;
    const table = Array.from({ length: rowCount }, () => new Array(colCount).fill(0));
    const remainingColumns = colSums.slice();
    const result = { count: 0, exceeded: false, workExceeded: false, nodes: 0 };
    const visitCompleted = () => {
      result.count += 1;
      if(result.count > PIE_EXACT_TABLE_LIMIT){
        result.exceeded = true;
        return;
      }
      visit(table);
    };

    function allocateRow(rowIndex){
      if(result.exceeded || result.workExceeded) return;
      result.nodes += 1;
      if(result.nodes > PIE_EXACT_NODE_LIMIT){ result.workExceeded = true; return; }
      if(rowIndex === rowCount - 1){
        if(remainingColumns.reduce((sum, value) => sum + value, 0) !== rowSums[rowIndex]) return;
        if(remainingColumns.some(value => value < 0)) return;
        table[rowIndex] = remainingColumns.slice();
        visitCompleted();
        return;
      }
      const futureRowsTotal = rowSums.slice(rowIndex + 1).reduce((sum, value) => sum + value, 0);
      function allocateCell(colIndex, rowRemaining){
        if(result.exceeded || result.workExceeded) return;
        result.nodes += 1;
        if(result.nodes > PIE_EXACT_NODE_LIMIT){ result.workExceeded = true; return; }
        if(colIndex === colCount - 1){
          const value = rowRemaining;
          if(value < 0 || value > remainingColumns[colIndex]
            || remainingColumns[colIndex] - value > futureRowsTotal) return;
          table[rowIndex][colIndex] = value;
          remainingColumns[colIndex] -= value;
          allocateRow(rowIndex + 1);
          remainingColumns[colIndex] += value;
          return;
        }
        const laterColumnsTotal = remainingColumns.slice(colIndex + 1).reduce((sum, value) => sum + value, 0);
        const minimum = Math.max(0, rowRemaining - laterColumnsTotal, remainingColumns[colIndex] - futureRowsTotal);
        const maximum = Math.min(rowRemaining, remainingColumns[colIndex]);
        for(let value = minimum; value <= maximum && !result.exceeded && !result.workExceeded; value += 1){
          table[rowIndex][colIndex] = value;
          remainingColumns[colIndex] -= value;
          allocateCell(colIndex + 1, rowRemaining - value);
          remainingColumns[colIndex] += value;
        }
      }
      allocateCell(0, rowSums[rowIndex]);
    }

    allocateRow(0);
    return result;
  }

  function exactPieContingencyPValue(rows, rowSums, colSums, total){
    if(!rows.every(row => row.every(value => Number.isSafeInteger(value) && value >= 0))
      || !rowSums.every(Number.isSafeInteger) || !colSums.every(Number.isSafeInteger)
      || !Number.isSafeInteger(total)){
      return { available: false, message: 'Exact conditional inference requires non-negative integer counts.' };
    }
    const factorialCache = new Map();
    const logFactorial = value => {
      if(!factorialCache.has(value)) factorialCache.set(value, pieLogFactorial(value));
      return factorialCache.get(value);
    };
    const logRowFactorials = rowSums.map(logFactorial);
    const logColumnFactorials = colSums.map(logFactorial);
    const logTotalFactorial = logFactorial(total);
    if([...logRowFactorials, ...logColumnFactorials, logTotalFactorial].some(value => !Number.isFinite(value))){
      return { available: false, message: 'Exact conditional inference is unavailable for these count totals.' };
    }
    const logProbabilityBase = logRowFactorials.reduce((sum, value) => sum + value, 0)
      + logColumnFactorials.reduce((sum, value) => sum + value, 0) - logTotalFactorial;
    let observedLogProbability = logProbabilityBase;
    rows.forEach(row => row.forEach(value => { observedLogProbability -= logFactorial(value); }));
    let tailLogProbability = -Infinity;
    const enumeration = enumeratePieContingencyTables(rowSums, colSums, candidate => {
      let logProbability = logProbabilityBase;
      candidate.forEach(row => row.forEach(value => { logProbability -= logFactorial(value); }));
      if(logProbability <= observedLogProbability + 1e-12){
        tailLogProbability = addPieLogProbabilities(tailLogProbability, logProbability);
      }
    });
    if(enumeration.exceeded){
      return { available: false, message: `Exact conditional inference exceeds the ${PIE_EXACT_TABLE_LIMIT.toLocaleString()}-table calculation limit.` };
    }
    if(enumeration.workExceeded){
      return { available: false, message: `Exact conditional inference exceeds the ${PIE_EXACT_NODE_LIMIT.toLocaleString()}-step calculation limit.` };
    }
    return { available: true, pValue: tailLogProbability === -Infinity ? 0 : Math.min(1, Math.exp(tailLogProbability)), iterations: enumeration.count };
  }

  function exactPieGofPValue(observed, expected, observedStatistic, total){
    if(!observed.every(value => Number.isSafeInteger(value) && value >= 0) || !Number.isSafeInteger(total)){
      return { available: false, message: 'Exact multinomial inference requires non-negative integer observed counts.' };
    }
    const probabilities = expected.map(value => value / total);
    if(probabilities.some(value => !Number.isFinite(value) || value < 0)
      || Math.abs(probabilities.reduce((sum, value) => sum + value, 0) - 1) > 1e-9){
      return { available: false, message: 'Exact multinomial inference requires valid expected proportions.' };
    }
    const factorialCache = new Map();
    const logFactorial = value => {
      if(!factorialCache.has(value)) factorialCache.set(value, pieLogFactorial(value));
      return factorialCache.get(value);
    };
    const observedLogProbabilityBase = logFactorial(total);
    if(!Number.isFinite(observedLogProbabilityBase)){
      return { available: false, message: 'Exact multinomial inference is unavailable for this count total.' };
    }
    const logProbability = counts => {
      let value = observedLogProbabilityBase;
      for(let index = 0; index < counts.length; index += 1){
        value -= logFactorial(counts[index]);
        if(counts[index] > 0){
          if(probabilities[index] === 0) return -Infinity;
          value += counts[index] * Math.log(probabilities[index]);
        }
      }
      return value;
    };
    const observedLogProbability = logProbability(observed);
    if(observedLogProbability === -Infinity){
      return { available: true, pValue: 0, iterations: 0 };
    }
    let tailLogProbability = -Infinity;
    let count = 0;
    let nodes = 0;
    let exceeded = false;
    let workExceeded = false;
    const counts = new Array(observed.length).fill(0);
    function allocateCategory(index, remaining){
      if(exceeded || workExceeded) return;
      nodes += 1;
      if(nodes > PIE_EXACT_NODE_LIMIT){ workExceeded = true; return; }
      if(index === counts.length - 1){
        counts[index] = remaining;
        count += 1;
        if(count > PIE_EXACT_TABLE_LIMIT){ exceeded = true; return; }
        const statistic = counts.reduce((sum, value, category) => {
          const expectedValue = expected[category];
          return expectedValue > 0 ? sum + Math.pow(value - expectedValue, 2) / expectedValue : (value ? Infinity : sum);
        }, 0);
        if(statistic >= observedStatistic - 1e-12){
          tailLogProbability = addPieLogProbabilities(tailLogProbability, logProbability(counts));
        }
        return;
      }
      for(let value = 0; value <= remaining && !exceeded && !workExceeded; value += 1){
        counts[index] = value;
        allocateCategory(index + 1, remaining - value);
      }
    }
    allocateCategory(0, total);
    if(exceeded){
      return { available: false, message: `Exact multinomial inference exceeds the ${PIE_EXACT_TABLE_LIMIT.toLocaleString()}-table calculation limit.` };
    }
    if(workExceeded){
      return { available: false, message: `Exact multinomial inference exceeds the ${PIE_EXACT_NODE_LIMIT.toLocaleString()}-step calculation limit.` };
    }
    return { available: true, pValue: tailLogProbability === -Infinity ? 0 : Math.min(1, Math.exp(tailLogProbability)), iterations: count };
  }

  function parsePieColumnIndex(value){
    if(value === '' || value === null || value === undefined){
      return null;
    }
    const numeric = Number(value);
    if(Number.isInteger(numeric) && numeric >= 1){
      return numeric;
    }
    return null;
  }

  function getPieCorrectionOptions(){
    const resolver = Shared.stats && typeof Shared.stats.getCorrectionMeta === 'function'
      ? Shared.stats.getCorrectionMeta
      : null;
    return PIE_STATS_CORRECTION_KEYS.map(key => {
      if(resolver){
        const meta = resolver(key);
        return { value: key, label: meta?.label || key, shortLabel: meta?.shortLabel || meta?.label || key, footnote: meta?.footnote || null };
      }
      return { value: key, label: key, shortLabel: key, footnote: null };
    });
  }

  function sanitizePieStatsCorrection(value){
    return PIE_STATS_CORRECTION_KEY_SET.has(value) ? value : PIE_STATS_DEFAULT_CORRECTION;
  }

  function formatPieStatNumber(value, digits = 4){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return 'N/A';
    }
    return numeric.toFixed(Math.max(0, digits));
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

  function isValidPValue(value){
    const numeric = toNumericPValue(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1;
  }

  function formatPiePValue(value){
    const scientific = Shared.statsReporting?.getPValueFormatScientific?.({
      target: getPieNodeById('pieStatsResults'),
      tabId: getPieProjectionTabId() || null
    }) === true;
    if(Shared.statsReporting?.formatPValueNumber){
      return Shared.statsReporting.formatPValueNumber(value, { scientific });
    }
    const formatter = Shared.pValueFormatter?.format
      || Shared.formatters?.formatPValue
      || Shared.formatPValue;
    if(typeof formatter === 'function'){
      return formatter(value, { scientific, forceScientific: scientific });
    }
    const numeric = toNumericPValue(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1
      ? String(numeric)
      : 'N/A';
  }

  function formatPiePExpression(value){
    const reporting = Shared.statsReporting;
    if(reporting && typeof reporting.formatPValueExpression === 'function'){
      return reporting.formatPValueExpression(value, {
        label: 'p',
        target: getPieNodeById('pieStatsResults'),
        tabId: getPieProjectionTabId() || null
      });
    }
    const display = String(formatPiePValue(value));
    const match = /^(<=|>=|≤|≥|<|>)\s*(.*)$/.exec(display);
    return match ? `p ${match[1]} ${match[2]}` : `p = ${display}`;
  }

  function pieChiSquareUpperTailPValue(statistic, df){
    const helper = Shared.stats?.chiSquareUpperTail;
    if(typeof helper === 'function'){
      const value = toNumericPValue(helper(statistic, df));
      return isValidPValue(value) ? value : NaN;
    }
    if(statistic === Number.POSITIVE_INFINITY){
      return 0;
    }
    const valueStatistic = toNumericPValue(statistic);
    const valueDf = toNumericPValue(df);
    const cdf = global.jStat?.chisquare?.cdf;
    if(typeof cdf !== 'function' || !Number.isFinite(valueStatistic) || !Number.isFinite(valueDf)) return NaN;
    const value = toNumericPValue(1 - cdf(valueStatistic, valueDf));
    return isValidPValue(value) ? value : NaN;
  }

  function setPieStatsStatus(message){
    const node = getPieNodeById('pieStatsStatus');
    if(!node){
      return;
    }
    node.textContent = message || '';
  }

  function updatePieStatsButtonState(options = {}){
    const stats = getPieStatsConfig();
    Shared.statsReporting.projectCalculationAction(getPieNodeById('pieComputeStats'), {
      ...options,
      component: 'pie', owner: getActivePieSessionForState(),
      phase: options.phase || (stats.contextSignature && stats.lastRunSignature === stats.contextSignature
        ? 'current' : undefined)
    });
  }

  function clearPieStatsOutputs(message, options = {}){
    const out = getPieNodeById('pieStatsResults');
    if(!out){
      return;
    }
    if(options.preservePresentation === true){
      Shared.statsReporting?.markPanelStale?.(out);
      return;
    }
    clearPieStatsReportHost(out);
    out.innerHTML = '';
    const text = message === undefined ? 'Statistics will appear after calculation.' : String(message || '');
    if(text){
      const msg = document.createElement('div');
      msg.className = 'stats-table-message';
      msg.textContent = text;
      out.appendChild(msg);
    }
    Shared.statsReporting?.markPanelCurrent?.(out);
  }

  // Reject unverifiable restored reports in both the owner snapshot and the
  // active projection. Never promote a cached panel by assigning today's
  // data signature to an older or unsigned calculation.
  function discardUnverifiedPieStats(session = null, options = {}){
    const context = resolvePieStatsOwnerContext(session);
    if(context.owner){
      context.owner.results = createDefaultPieResultsState({
        ...context.owner.results,
        statsPanelModel: { resultsModel: null, reportModel: null }
      });
      if(context.owner.state?.stats){
        context.owner.state.stats.lastRunSignature = null;
      }
    }
    if(context.canUseLiveProjection){
      const stats = getPieStatsConfig();
      stats.lastRunSignature = null;
      stats.restorePending = null;
      const target = context.target;
      const invalidated = options.invalidated === true || target?.getAttribute?.('data-stats-stale') === 'true';
      clearPieStatsOutputs(null, { preservePresentation: invalidated });
    }
  }

  function pieStatsPanelHasRenderedResults(session = null){
    const context = resolvePieStatsOwnerContext(session);
    const out = context.target;
    if(!out || typeof out.querySelector !== 'function'){
      return false;
    }
    return out.getAttribute?.('data-stats-stale') !== 'true'
      && !!out.querySelector('.stats-table-card, table, .stats-report-panel, .stats-assumption-container');
  }

  let pieStatsSummaryTabIdCounter = 0;
  function sanitizePieStatsResultsTab(value){
    return value === 'comparisons' ? 'comparisons' : 'overall';
  }

  function readPieStatsCardCaption(node){
    if(!node || node.nodeType !== 1){
      return '';
    }
    const captionNode = node.querySelector?.('.stats-table-caption');
    if(captionNode && captionNode.textContent){
      return String(captionNode.textContent).trim();
    }
    const attrCaption = node.getAttribute?.('data-stats-caption');
    return attrCaption ? String(attrCaption).trim() : '';
  }

  function isPieOverallStatsCard(node){
    return /^Overall test summary$/i.test(readPieStatsCardCaption(node))
      || /^Overall categorical test$/i.test(readPieStatsCardCaption(node));
  }

  function isPieComparisonStatsCard(node){
    return /pairwise comparisons|pairwise condition comparisons|comparisons vs reference|multiple comparisons/i.test(readPieStatsCardCaption(node));
  }

  function setPieStatsSummaryTabSelection(wrapper, tab, ownerSession = null){
    if(!wrapper){
      return;
    }
    const nextTab = Shared.statsSummaryTabs?.select(wrapper, tab, sanitizePieStatsResultsTab);
    if(!nextTab){ return; }
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    if(owner?.tabId && !isPieSessionActive(owner)){
      return;
    }
    const stats = getPieStatsConfig();
    stats.resultsTab = nextTab;
    if(owner){
      rememberPieStatsState('pie-stats-summary-tab-selection', { session: owner, syncControls: false });
    }
    if(pieDebugEnabled()){
      pieDebug('Debug: pie stats summary tab selected', { tab: nextTab });
    }
  }

  function mountPieStatsSummaryTabs(resultsContainer, ownerSession = null){
    if(!resultsContainer || resultsContainer.nodeType !== 1){ return false; }
    const tabIdSuffix = String(pieStatsSummaryTabIdCounter + 1);
    const owner = ensurePieSessionOwnershipShape(ownerSession || getActivePieSessionForState());
    const stats = owner?.state?.stats || getPieStatsConfig();
    const mounted = Shared.statsSummaryTabs?.mount({
      resultsContainer,
      regionLabel: 'Pie statistical summaries',
      idPrefix: 'pieStatsSummaryTab',
      idSuffix: tabIdSuffix,
      activeTab: stats.resultsTab,
      normalizeTab: sanitizePieStatsResultsTab,
      isOverallCard: isPieOverallStatsCard,
      isComparisonsCard: isPieComparisonStatsCard,
      onSelect: (wrapper, tab) => setPieStatsSummaryTabSelection(wrapper, tab, owner)
    });
    if(!mounted){ return false; }
    pieStatsSummaryTabIdCounter += 1;
    if(pieDebugEnabled()){
      pieDebug('Debug: pie stats summary tabs mounted', {
        overallCaption: readPieStatsCardCaption(mounted.overallCard),
        comparisonsCaption: readPieStatsCardCaption(mounted.comparisonsCard),
        activeTab: stats.resultsTab
      });
    }
    return true;
  }

  function rehydratePieStatsSummaryTabs(resultsContainer, ownerSession = null){
    if(!resultsContainer || resultsContainer.nodeType !== 1){ return false; }
    const containers = [resultsContainer, ...Array.from(resultsContainer.querySelectorAll('.stats-results-main'))]
      .filter((node, index, list) => node && list.indexOf(node) === index);
    let rebuilt = false;
    containers.forEach(container => {
      Array.from(container.querySelectorAll(':scope > .stats-summary-tabs')).forEach(wrapper => {
        const cards = Array.from(wrapper.querySelectorAll('.stats-table-card'));
        const overallCard = cards.find(isPieOverallStatsCard);
        const comparisonsCard = cards.find(isPieComparisonStatsCard);
        if(!overallCard || !comparisonsCard || overallCard === comparisonsCard){
          return;
        }
        wrapper.replaceWith(overallCard, comparisonsCard);
        rebuilt = mountPieStatsSummaryTabs(container, ownerSession) || rebuilt;
      });
      if(!container.querySelector(':scope > .stats-summary-tabs')){
        rebuilt = mountPieStatsSummaryTabs(container, ownerSession) || rebuilt;
      }
    });
    return rebuilt;
  }

  function getPieStatsDataMatrix(){
    return typeof state.hot?.getIncludedDataMatrix === 'function'
      ? state.hot.getIncludedDataMatrix()
      : (Shared.hot?.getIncludedDataMatrix ? Shared.hot.getIncludedDataMatrix(state.hot) : []);
  }

  function buildPieStatsDataModel(matrix){
    const rows = Array.isArray(matrix) ? matrix : [];
    const header = Array.isArray(rows[0]) ? rows[0] : [];
    const maxCols = rows.reduce((max, row) => {
      if(!Array.isArray(row)){
        return max;
      }
      return Math.max(max, row.length);
    }, header.length || 0);
    const columns = [];
    for(let col = 1; col < maxCols; col += 1){
      const rawHeader = header[col];
      const hasHeader = rawHeader != null && String(rawHeader).trim() !== '';
      const hasData = rows.some((row, rowIndex) => {
        if(rowIndex === 0 || !Array.isArray(row) || row[0] == null || String(row[0]).trim() === ''){
          return false;
        }
        const cell = row[col];
        return cell != null && String(cell).trim() !== '';
      });
      if(!hasData){
        continue;
      }
      const label = hasHeader ? String(rawHeader).trim() : `Column ${col + 1}`;
      columns.push({ index: col, label });
    }
    const normalizedRows = [];
    for(let rowIndex = 1; rowIndex < rows.length; rowIndex += 1){
      const row = rows[rowIndex];
      if(!Array.isArray(row)){
        continue;
      }
      const categoryRaw = row[0];
      const category = categoryRaw == null ? '' : String(categoryRaw).trim();
      if(!category){
        continue;
      }
      const values = {};
      let hasFinite = false;
      columns.forEach(column => {
        const raw = row[column.index];
        const numeric = raw==null || String(raw).trim()==='' ? NaN : Number(raw);
        const value = Number.isFinite(numeric) ? numeric : NaN;
        values[column.index] = value;
        if(Number.isFinite(value)){
          hasFinite = true;
        }
      });
      if(!hasFinite){
        continue;
      }
      normalizedRows.push({ category, values });
    }
    return { columns, rows: normalizedRows };
  }

  function findPieColumn(dataModel, index){
    return (dataModel?.columns || []).find(column => column.index === index) || null;
  }

  function normalizePiePairKey(a, b){
    const x = Number(a);
    const y = Number(b);
    if(!Number.isInteger(x) || !Number.isInteger(y) || x === y){
      return null;
    }
    const lo = Math.min(x, y);
    const hi = Math.max(x, y);
    return `${lo}|${hi}`;
  }

  function parsePiePairKey(key){
    const parts = String(key || '').split('|');
    if(parts.length !== 2){
      return null;
    }
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    if(!Number.isInteger(a) || !Number.isInteger(b) || a === b){
      return null;
    }
    return { a: Math.min(a, b), b: Math.max(a, b) };
  }

  function ensurePieStatsSelections(dataModel, statsConfig = getPieStatsConfig()){
    const stats = statsConfig && typeof statsConfig === 'object' ? statsConfig : getPieStatsConfig();
    const available = Array.isArray(dataModel?.columns) ? dataModel.columns.slice() : [];
    const availableSet = new Set(available.map(column => column.index));
    const requested = stats.requestedSelectedCols ?? stats.selectedCols ?? [];
    const initialized = stats.selectionInitialized === true || (stats.selectionInitialized == null && Array.from(requested).length > 0);
    const resolved = Shared.statsInference.resolveDatasetSelection(availableSet, requested, initialized);
    stats.requestedSelectedCols = resolved.requested;
    stats.selectionInitialized = initialized || available.length > 0;
    stats.selectedCols = resolved.effective;
    const selectedList = Array.from(stats.selectedCols).sort((a, b) => a - b);
    if(stats.referenceColumn == null && selectedList.length){
      stats.referenceColumn = selectedList[0];
    }
    const expectedNamed = available.find(column => column.label.trim().toLowerCase() === 'expected') || null;
    if(stats.valueColumn == null){
      stats.valueColumn = selectedList[0] ?? available[0]?.index ?? null;
    }
    if(stats.expectedColumn == null && available.length > 1){
      stats.expectedColumn = expectedNamed?.index !== stats.valueColumn && expectedNamed
        ? expectedNamed.index : (available.find(column => column.index !== stats.valueColumn)?.index ?? null);
    }
    stats.customPairs = new Set(Array.from(stats.customPairs || []).map(key => {
      const parsed = parsePiePairKey(key);
      return parsed ? normalizePiePairKey(parsed.a, parsed.b) : null;
    }).filter(Boolean));
    stats.scope = sanitizePieStatsScope(stats.scope);
    stats.test = sanitizePieStatsTest(stats.test);
    stats.correction = sanitizePieStatsCorrection(stats.correction);
    stats.sparseThreshold = sanitizePieStatsSparseThreshold(stats.sparseThreshold);
    stats.yatesCorrection = stats.yatesCorrection === true;
    stats.resultsTab = sanitizePieStatsResultsTab(stats.resultsTab);
  }

  function derivePieScopePairs(stats){
    const selected = Array.from(stats.selectedCols || []).sort((a, b) => a - b);
    if(selected.length < 2){
      return [];
    }
    if(stats.scope === 'reference'){
      if(!selected.includes(stats.referenceColumn)){
        return [];
      }
      return selected
        .filter(index => index !== stats.referenceColumn)
        .map(index => {
          const key = normalizePiePairKey(stats.referenceColumn, index);
          return key ? { key, a: Math.min(stats.referenceColumn, index), b: Math.max(stats.referenceColumn, index) } : null;
        })
        .filter(Boolean);
    }
    if(stats.scope === 'custom'){
      const pairs = [];
      if(Array.from(stats.customPairs || []).some(key => {
        const pair = parsePiePairKey(key);
        return !pair || !selected.includes(pair.a) || !selected.includes(pair.b);
      })) return [];
      stats.customPairs.forEach(key => {
        const parsed = parsePiePairKey(key);
        if(!parsed){
          return;
        }
        if(!selected.includes(parsed.a) || !selected.includes(parsed.b)){
          return;
        }
        const normalized = normalizePiePairKey(parsed.a, parsed.b);
        if(normalized){
          pairs.push({ key: normalized, a: parsed.a, b: parsed.b });
        }
      });
      return pairs.sort((left, right) => left.a - right.a || left.b - right.b);
    }
    const pairs = [];
    for(let i = 0; i < selected.length; i += 1){
      for(let j = i + 1; j < selected.length; j += 1){
        const a = selected[i];
        const b = selected[j];
        const key = normalizePiePairKey(a, b);
        if(key){
          pairs.push({ key, a, b });
        }
      }
    }
    return pairs;
  }

  function estimatePieStatsComparisonCount(){
    const stats = getPieStatsConfig();
    if(stats.scope === 'gof'){
      return 1;
    }
    return derivePieScopePairs(stats).length;
  }

  function updatePieStatsCorrectionSummary(testCount, correctionOverride = null){
    const note = getPieNodeById('pieStatsCorrectionNote');
    if(!note){
      return;
    }
    const stats = getPieStatsConfig();
    if(stats.scope === 'gof'){
      note.textContent = 'Goodness-of-fit uses one comparison; the saved preference applies to pairwise analyses.';
      return;
    }
    if(testCount <= 0){
      note.textContent = 'Select at least two conditions to enable comparisons.';
      return;
    }
    if(testCount === 1){
      note.textContent = 'The saved preference applies when multiple pairwise comparisons are selected.';
      return;
    }
    const correctionMethod = correctionOverride || stats.correction;
    const correctionMeta = Shared.stats && typeof Shared.stats.getCorrectionMeta === 'function'
      ? Shared.stats.getCorrectionMeta(correctionMethod)
      : { label: correctionMethod };
    note.textContent = `Multiple-testing correction: ${correctionMeta?.label || correctionMethod} (${testCount} tests).`;
  }

  function ensurePieStatsInferenceControls(){
    const host = getPieNodeById('pieStatsInferenceControls');
    const inference = Shared.statsInference;
    if(!host || typeof inference?.mountControls !== 'function'){
      return null;
    }
    return inference.mountControls(host, {
      tabId: () => resolvePieStatsInferenceTabId(),
      method: () => getPieStatsComparisonMethod(),
      includeOverall: true,
      includeComparisons: () => {
        const stats = getPieStatsConfig();
        return stats.scope !== 'gof' && estimatePieStatsComparisonCount() > 0;
      },
      source: 'pie-stats-inference',
      commit: ({next,tabId,reason}) => {
        const owner=getActivePieSessionForState();
        if(owner?.tabId!==tabId || !isPieSessionActive(owner)) return false;
        return commitPieScientificSettings(owner,{},reason,{inference:next});
      }
    });
  }

  function buildPieStatsDataSignature(dataModel){
    const columns = Array.isArray(dataModel?.columns) ? dataModel.columns : [];
    const rows = Array.isArray(dataModel?.rows) ? dataModel.rows : [];
    const columnPart = columns.map(column => `${column.index}:${column.label}`).join(';');
    const rowPart = rows.map(row => {
      const valuePart = columns.map(column => {
        const value = row.values?.[column.index];
        return Number.isFinite(value) ? String(value) : 'NaN';
      }).join(',');
      return `${row.category}|${valuePart}`;
    }).join(';');
    return `${columnPart}::${rowPart}`;
  }

  function buildPieStatsContextSignature(dataModel, { legacy = false } = {}){
    const stats = getPieStatsConfig();
    const selectedCols = Array.from(stats.selectedCols || []).sort((a, b) => a - b).join(',');
    const customPairs = Array.from(stats.customPairs || []).sort().join(',');
    const configPart = [
      sanitizePieStatsScope(stats.scope),
      sanitizePieStatsTest(stats.test),
      sanitizePieStatsCorrection(stats.correction),
      String(getPieStatsAlpha()),
      String(getPieStatsTargetFdr()),
      String(sanitizePieStatsSparseThreshold(stats.sparseThreshold)),
      stats.yatesCorrection ? 'yates' : 'no-yates',
      String(stats.referenceColumn ?? ''),
      String(stats.valueColumn ?? ''),
      String(stats.expectedColumn ?? ''),
      selectedCols,
      customPairs
    ].join('|');
    // Pairwise report models created before typed p-values were supplied to
    // the table renderer may contain rounded values in their numerical metadata.
    const version = !legacy && stats.scope !== 'gof' ? 'typed-pairwise-v2:' : '';
    return `${version}${configPart}::${buildPieStatsDataSignature(dataModel)}`;
  }

  function refreshLegacyPieReport(dataModel, saved, owner){
    if(getPieStatsConfig().scope === 'gof' || !pieStatsPanelModelHasContent(saved)) return false;
    const legacySignature = buildPieStatsContextSignature(dataModel, { legacy: true });
    const matches = Shared.componentLifecycle.matchesComputedResultSignature;
    if(!matches(saved.contextSignature, legacySignature) || !matches(saved.lastRunSignature, legacySignature)) return false;
    // Rebuild only a previously completed, exactly matching analysis through
    // its ordinary engine. Do not recover numerical values from display text.
    getPieStatsConfig().restorePending = null;
    computePieStatsForOwner(owner, { restoring: true });
    return true;
  }

  function requestPieStatsContextRefresh(reason, options = {}){
    if(state.applyingPayload){
      if(pieDebugEnabled()){
        pieDebug('Debug: pie stats context refresh suppressed during payload apply', { reason: reason || 'unspecified' });
      }
      return;
    }
    if(reason !== 'table-edit' && options.settingsPrepared !== true){
      Shared.componentLifecycle?.statsCalculation?.settingsChanged('pie', options.session || getActivePieSessionForState());
    }
    const stats = getPieStatsConfig();
    const hadResults = options.hadResults ?? (!!stats.lastRunSignature || pieStatsPanelHasRenderedResults(options.session));
    stats.contextSignature = null;
    stats.pending = false;
    stats.restorePending = null;
    discardUnverifiedPieStats(options.session, { invalidated: hadResults });
    setPieStatsStatus(Shared.componentLifecycle.statsCalculation.invalidationMessage('pie', options.session || getActivePieSessionForState()));
    updatePieStatsButtonState({ disabled: false, phase: hadResults ? 'invalidated' : undefined });
    updatePieStatsCorrectionSummary(estimatePieStatsComparisonCount());
    rememberPieStatsState(reason || 'pie-stats-context-refresh', {
      syncControls: false, session: options.session || null, persist: options.persist !== false
    });
    if(pieDebugEnabled()){
      pieDebug('Debug: pie stats context refresh requested', { reason: reason || 'unspecified' });
    }
  }

  function selectPieScientificRecipe(source){
    const config=composePieStatsConfig(source);
    const keys=['scope','test','correction','sparseThreshold','yatesCorrection','referenceColumn',
      'valueColumn','expectedColumn','selectedColumns','selectionInitialized','customPairs'];
    return Object.fromEntries(keys.map(key=>[key,config[key]]));
  }

  function commitPieScientificSettings(owner,patch,reason,{inference,applyingAdvice=false}={}){
    if(!isPieSessionActive(owner)) return false;
    const dataModel=state.statsDataModel || buildPieStatsDataModel(getPieStatsDataMatrix());
    const changingInference=inference!==undefined;
    const read=()=>({recipe:selectPieScientificRecipe(owner.state.stats),
      ...(changingInference?{inference:Shared.statsInference.captureTabState(owner.tabId)}:{})});
    const draft=normalizePieStatsSettings({...read().recipe,...patch});
    ensurePieStatsSelections(dataModel,draft);
    if(applyingAdvice && draft.scope==='reference' && !draft.selectedCols.has(draft.referenceColumn)){
      draft.referenceColumn=Array.from(draft.selectedCols).sort((a,b)=>a-b)[0]??null;
    }
    const recipe=selectPieScientificRecipe(draft);
    const legacyColumns=source=>({valueColumn:source.valueColumn==null?'':String(source.valueColumn),
      expectedColumn:source.expectedColumn==null?'':String(source.expectedColumn)});
    const accepted=Shared.componentLifecycle.statsCalculation.commitSettings('pie',owner,{
      read,next:{recipe,...(changingInference?{inference}:{})},
      isLive:()=>getPieSession(owner.tabId,{reason},{create:false})===owner,
      selectConfig:config=>({stats:selectPieScientificRecipe(config.stats),
        ...Object.fromEntries(['valueColumn','expectedColumn'].filter(key=>Object.hasOwn(config,key)).map(key=>[key,config[key]]))}),
      configChange:{stats:recipe,...legacyColumns(recipe)},
      ...(changingInference?Shared.statsInference.ownedFields(inference):{}),
      label:'pie:analysis-setting',scope:'pieStats',reason,outputKeys:[],
      preparePayload(payload){
        return {...payload,config:{...payload.config,stats:{...payload.config.stats,
          contextSignature:null,lastRunSignature:null,resultsModel:null,reportModel:null}}};
      },
      project(_value,_phase,prepared){
        const hadResults=!!getPieStatsConfig().lastRunSignature || pieStatsPanelHasRenderedResults(owner);
        applyPieStatsConfig(prepared.payload.config.stats,owner);
        ensurePieStatsSelections(dataModel);
        renderPieStatsControls(dataModel,{force:true,reason,session:owner});
        requestPieStatsContextRefresh(reason,{session:owner,settingsPrepared:true,hadResults,persist:false});
      },
      afterCommit(){
        if(owner.state.controls?.showStatsSummary) schedulePieDrawForSession(owner,{reason,renderImpact:'analysis'});
      }
    });
    if(!accepted) renderPieStatsControls(dataModel,{force:true,reason,session:owner});
    return accepted;
  }

  function primePieStatsComputation(options = {}){
    const statsContext = resolvePieStatsOwnerContext(getActivePieSessionForState());
    const matrix = options.matrix || getPieStatsDataMatrix();
    if(Array.isArray(matrix)){
      state.columnSignature = matrix.map(row => Array.isArray(row)
        ? row.map(value => value == null ? '' : String(value)).join('\u0002')
        : '').join('\u0001');
    }
    const dataModel = buildPieStatsDataModel(matrix);
    state.statsDataModel = dataModel;
    ensurePieStatsSelections(dataModel);
    renderPieStatsControls(dataModel, { reason: options.reason || 'prime' });
    const signature = buildPieStatsContextSignature(dataModel);
    const stats = getPieStatsConfig();
    const hasRows = Array.isArray(dataModel.rows) && dataModel.rows.length > 0;
    if(!hasRows){
      stats.contextSignature = signature;
      discardUnverifiedPieStats(statsContext.owner);
      clearPieStatsOutputs('Add data to enable statistics.');
      setPieStatsStatus('Statistics unavailable until data is loaded.');
      updatePieStatsButtonState({ disabled: true });
      updatePieStatsCorrectionSummary(0);
      return;
    }
    if(stats.restorePending){
      const restored = stats.restorePending;
      stats.restorePending = null;
      const signatureMatches = Shared.componentLifecycle.matchesComputedResultSignature;
      const validRestore = signatureMatches(restored.contextSignature, signature)
        && signatureMatches(restored.lastRunSignature, signature);
      if(validRestore && !pieStatsPanelHasRenderedResults() && (restored.resultsModel != null || restored.reportModel != null)){
        const out = statsContext.target;
        if(out){
          if(Shared.statsReporting && typeof Shared.statsReporting.restorePanelModel === 'function'){
            Shared.statsReporting.restorePanelModel(out, restored, {
              ensureReportHost: () => ensurePieStatsReportHost(out)
            });
          }else{
            out.textContent = '';
          }
        }
      }
      if(validRestore && restored.hasResults && pieStatsPanelHasRenderedResults()){
        stats.contextSignature = signature;
        stats.lastRunSignature = signature;
        setPieStatsStatus('Statistics up to date.');
        updatePieStatsButtonState({ disabled: false, phase: 'current' });
        updatePieStatsCorrectionSummary(estimatePieStatsComparisonCount());
        if(pieDebugEnabled()){
          pieDebug('Debug: pie stats restored context adopted', {
            savedSignature: restored.lastRunSignature || null,
            currentSignature: signature
          });
        }
        return;
      }
      if(!validRestore){
        if(refreshLegacyPieReport(dataModel, restored, statsContext.owner)) return;
        discardUnverifiedPieStats(statsContext.owner);
      }
    }
    if(stats.contextSignature !== signature){
      stats.contextSignature = signature;
      discardUnverifiedPieStats(statsContext.owner);
      setPieStatsStatus('Statistics ready to calculate.');
      updatePieStatsButtonState({ disabled: false });
      updatePieStatsCorrectionSummary(estimatePieStatsComparisonCount());
      return;
    }
    if(stats.lastRunSignature === signature){
      setPieStatsStatus('Statistics up to date.');
      updatePieStatsButtonState({ disabled: false, phase: 'current' });
    }else{
      setPieStatsStatus('Statistics ready to calculate.');
      updatePieStatsButtonState({ disabled: false });
    }
    updatePieStatsCorrectionSummary(estimatePieStatsComparisonCount());
  }

  function buildPieContingencyDataset(dataModel, columnIndices){
    const indices = Array.isArray(columnIndices) ? columnIndices.slice() : [];
    const rows = [];
    const labels = [];
    let skipped = 0;
    (dataModel?.rows || []).forEach(row => {
      const values = indices.map(index => Number(row.values?.[index]));
      const valid = values.every(value => Number.isFinite(value) && value >= 0);
      if(!valid){
        skipped += 1;
        return;
      }
      rows.push(values);
      labels.push(row.category);
    });
    return { rows, labels, skipped };
  }

  function buildPieAdvisorContext(dataModel, sourceMatrix){
    const stats = getPieStatsConfig();
    const selected = Array.from(stats.selectedCols || []).sort((a,b) => a-b);
    const sparseThreshold = sanitizePieStatsSparseThreshold(stats.sparseThreshold);
    const rows = dataModel?.rows || [];
    const sourceRows=sourceMatrix.slice(1).filter(row=>row[0]!=null && String(row[0]).trim()).length;
    const completeRows=sourceRows===rows.length;
    const validCounts = completeRows && rows.length>=2 && rows.every(row => selected.every(index => Number.isInteger(row.values[index]) && row.values[index]>=0));
    const dataset = buildPieContingencyDataset(dataModel, selected);
    const contingency = computePieContingencyTest(dataset.rows, { diagnosticsOnly:true, sparseThreshold });
    const pairResults=new Map();
    const comparisonValidity={};
    const comparisonCounts={};
    for(const scope of ['all','reference','custom']){
      const pairs=derivePieScopePairs({...stats,scope});
      comparisonCounts[scope]=pairs.length;
      const results=pairs.map(pair=>{
        if(!pairResults.has(pair.key)){
          const counts=buildPieContingencyDataset(dataModel,[pair.a,pair.b]);
          pairResults.set(pair.key,computePieContingencyTest(counts.rows,{diagnosticsOnly:true,sparseThreshold}));
        }
        return pairResults.get(pair.key);
      });
      comparisonValidity[scope]={ok:results.length>0 && results.every(result=>result.ok && result.minExpected>0),sparse:results.some(result=>result.sparseCellCount>0)};
    }
    const observed = selected.includes(stats.valueColumn) ? stats.valueColumn : selected[0];
    const expected = selected.includes(stats.expectedColumn) && stats.expectedColumn!==observed
      ? stats.expectedColumn : selected.find(index => index!==observed);
    const gofData = buildPieGofDataset(dataModel, observed, expected);
    const gof = computePieGofStats(gofData.observed, gofData.expected, { diagnosticsOnly:true, sparseThreshold });
    const validGof = completeRows && gofData.observed.length>=2 && !gofData.skipped && gofData.observed.every(Number.isInteger);
    return {
      selectedCount:selected.length,
      selectedLabels:selected.map(index => findPieColumn(dataModel,index)?.label || `Column ${index}`),
      comparisonCount:estimatePieStatsComparisonCount(),
      comparisonCounts, comparisonValidity,
      validCounts, contingency,
      sparseConcern:contingency.ok && contingency.sparseCellCount>0,
      sparseCellCount:contingency.sparseCellCount || 0, sparseThreshold,
      gof:{ ...gof, ok:gof.ok && validGof, message:!validGof?'Use at least two complete categories of non-negative integer observed counts.':gof.message,
        sparse:gofData.expected.some(value => value<sparseThreshold), valueColumn:observed, expectedColumn:expected,
        observedLabel:findPieColumn(dataModel,observed)?.label, expectedLabel:findPieColumn(dataModel,expected)?.label,
        equalProportions:gofData.expectedSource==='equal-proportions' }
    };
  }

  function ensurePieAdvisorDefaults(context, session = null){
    const advisor = getPieAdvisorState(session);
    const answers = advisor.answers;
    if(answers.objective !== 'gof' && answers.objective !== 'compare'){
      answers.objective = context.selectedCount >= 2 ? 'compare' : 'gof';
    }
    if(answers.scope !== 'all' && answers.scope !== 'reference' && answers.scope !== 'custom'){
      answers.scope = 'all';
    }
    if(answers.sparse !== 'yes' && answers.sparse !== 'no' && answers.sparse !== 'unsure'){
      answers.sparse = context.sparseConcern ? 'yes' : 'no';
    }
    return answers;
  }

  function buildPieAdvisorQuestions(context, answers){
    const questions = [
      {
        id: 'objective',
        prompt: 'What analysis do you want to run?',
        help: `Detected ${context.selectedCount} selected condition${context.selectedCount === 1 ? '' : 's'}.`,
        options: [
          { value: 'gof', label: 'Observed vs expected (goodness-of-fit)' },
          { value: 'compare', label: 'Compare multiple conditions (homogeneity + pairwise)' }
        ]
      }
    ];
    if(answers.objective === 'compare'){
      questions.push({
        id: 'scope',
        prompt: 'How should pairwise comparisons be configured?',
        help: `Current multiplicity family size: ${context.comparisonCount} comparison${context.comparisonCount === 1 ? '' : 's'}.`,
        options: [
          { value: 'all', label: 'All pairwise' },
          { value: 'reference', label: 'Versus one reference condition' },
          { value: 'custom', label: 'Manually selected custom pairs' }
        ]
      });
      questions.push({
        id: 'sparse',
        prompt: 'Are sparse expected counts a concern?',
        help: `Estimated sparse cells in the overall table (< ${context.sparseThreshold} expected): ${context.sparseCellCount}.`
          + (context.comparisonValidity[answers.scope]?.sparse?' At least one requested pair also has sparse expected counts.':''),
        options: [
          { value: 'yes', label: 'Yes, sparse counts are likely' },
          { value: 'no', label: 'No, expected counts look adequate' },
          { value: 'unsure', label: 'Not sure' }
        ]
      });
    }else{
      questions.push({
        id: 'sparse',
        prompt: 'For GOF, do you expect sparse categories?',
        help: 'Auto selects exact multinomial inference for sparse expected counts; exact calculations stop if the search exceeds the supported limit.',
        options: [
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
          { value: 'unsure', label: 'Not sure' }
        ]
      });
    }
    return questions;
  }

  function computePieAdvisorRecommendation(rawAnswers, context){
    const answers = rawAnswers || {};
    const blocked = message => ({ ready:false, message });
    if(!['gof','compare'].includes(answers.objective)){
      return blocked('Choose observed-vs-expected or multi-condition comparisons.');
    }
    if(!['yes','no','unsure'].includes(answers.sparse)){
      return blocked('Review whether sparse expected counts are a concern.');
    }
    if(answers.objective==='gof'){
      const gof = context.gof || {};
      if(!gof.ok){ return blocked(gof.message || 'Choose valid observed and expected counts with matching totals, or use a single observed column for equal expected proportions.'); }
      const test = answers.sparse !== 'no' || gof.sparse ? 'exact' : 'auto';
      return { ready:true,
        summary:`Use ${test === 'exact' ? 'exact multinomial' : 'automatic'} goodness-of-fit for ${gof.observedLabel} against ${gof.equalProportions?'equal expected proportions':gof.expectedLabel}.`,
        rationale:['Observed counts are tested against explicitly identified expected counts with matching totals.'],
        warnings:['Observations must be independent counts of mutually exclusive categories. Expected values must be specified independently of the observed sample, or fitted-parameter degrees of freedom need a suitable analysis. Exact enumeration is limited to 100,000 possible count vectors and 1,000,000 search steps.'],
        apply:{ scope:'gof', test, valueColumn:gof.valueColumn, expectedColumn:gof.expectedColumn } };
    }
    if(context.selectedCount<2 || !context.validCounts || !context.contingency?.ok){
      return blocked('Select at least two conditions with complete, non-negative integer counts and at least two categories. Empty margins and skipped cells cannot support this recommendation.');
    }
    const scope = ['all','reference','custom'].includes(answers.scope) ? answers.scope : null;
    if(!scope){ return blocked('Choose the comparison family.'); }
    const count = context.comparisonCounts[scope];
    if(!count){ return blocked('Select at least one valid custom pair before applying this comparison family.'); }
    const family=context.comparisonValidity[scope];
    if(!family.ok){ return blocked('Each requested pair needs complete categories and non-empty margins. Review the comparison family.'); }
    const correction = count>1 ? 'holm' : 'none';
    const test = answers.sparse !== 'no' || context.sparseConcern || family.sparse ? 'exact' : 'auto';
    return { ready:true,
      summary:`Use ${test === 'exact' ? 'exact conditional' : 'automatic'} homogeneity tests with ${scope==='reference'?'reference':scope==='custom'?'custom':'all pairwise'} comparisons and ${count>1?'Holm correction':'one unadjusted comparison'}.`,
      rationale:['The overall homogeneity test and the selected pairwise family answer distinct questions.'],
      warnings:['Observations must be independent counts of mutually exclusive categories. Report effect sizes alongside p-values. Exact enumeration is limited to 100,000 possible tables and 1,000,000 search steps per test.'],
      apply:{ scope, test, correction, yatesCorrection:false } };
  }

  function renderPieStatsAdvisor(controls, session = null){
    let dataModel;
    const advisorSession = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    const host = getPieNodeById('pieStatsAdvisor', advisorSession?.tabId || null) || controls;
    if(!host){
      return;
    }
    if(advisorSession?.tabId && !isPieSessionActive(advisorSession)){
      return;
    }
    const advisorState = getPieAdvisorState(advisorSession);
    const settingsTitle = host.querySelector('#pieStatsSettingsTitle');
    const view = Shared.statsAdvisor.begin({ host, component: 'pie', tabId: advisorSession.tabId, advisor: advisorState, getAdvisor: () => getPieAdvisorState(advisorSession), isActive: () => isPieSessionActive(advisorSession) });
    const isAdvisorOwnerCurrent = view.isCurrent;
    const readCurrentContext = () => {
      const matrix=getPieStatsDataMatrix();
      dataModel=buildPieStatsDataModel(matrix);
      ensurePieStatsSelections(dataModel);
      return buildPieAdvisorContext(dataModel,matrix);
    };
    const context = readCurrentContext();
    const answers = ensurePieAdvisorDefaults(context, advisorSession);
    const recommendation = computePieAdvisorRecommendation(answers, context);
    const container = document.createElement('div');
    container.className = 'stats-advisor';
    container.dataset.open = advisorState.open ? '1' : '0';

    const header = document.createElement('div');
    header.className = 'stats-advisor__header';
    if(settingsTitle){ header.appendChild(settingsTitle); }
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'stats-advisor__toggle';
    toggle.dataset.advisorFocus = 'toggle';
    toggle.setAttribute('aria-expanded', String(!!advisorState.open));
    toggle.textContent = 'Help me choose';
    toggle.addEventListener('click', () => {
      if(!isAdvisorOwnerCurrent()){ return; }
      advisorState.open = !advisorState.open;

      if(pieDebugEnabled()){
        pieDebug('Debug: pie statsAdvisor toggled', { open: advisorState.open });
      }
      rememberPieStatsState('pie-advisor-toggle', { syncControls: false, session: advisorSession });
      renderPieStatsControls(dataModel, { force: true, reason: 'advisor-toggle', session: advisorSession });
    });
    header.appendChild(toggle);
    container.appendChild(header);

    const summary = document.createElement('div');
    summary.className = 'stats-advisor__summary';
    summary.hidden = !advisorState.open;
    const activeStats = getPieStatsConfig();
    const activeScopeLabels = {
      gof: 'Goodness-of-fit',
      all: 'All pairwise comparisons',
      reference: 'Comparisons versus the reference',
      custom: 'Custom pairwise comparisons'
    };
    const activeTestLabel = activeStats.test === 'g-test'
      ? 'G-test'
      : activeStats.test === 'exact'
        ? 'Exact test'
        : activeStats.test === 'auto'
          ? 'Automatic test selection'
          : 'Chi-square';
    const activeComparisonCount = estimatePieStatsComparisonCount();
    const activeCorrectionLabel = activeStats.scope === 'gof' || activeComparisonCount <= 1
      ? 'multiplicity correction not required'
      : (getPieCorrectionOptions().find(option => option.value === activeStats.correction)?.label || 'selected multiplicity correction');
    const activeAnalysis = activeStats.scope === 'gof'
      ? `${activeTestLabel} goodness-of-fit`
      : `${activeTestLabel} homogeneity · ${activeScopeLabels[activeStats.scope] || 'pairwise comparisons'} · ${activeCorrectionLabel}`;
    const currentAnalysis = document.createElement('div');
    currentAnalysis.className = 'stats-advisor__current-analysis';
    currentAnalysis.textContent = `Active analysis: ${activeAnalysis}. Advisor suggestions take effect only when applied.`;
    summary.appendChild(currentAnalysis);
    if(recommendation.ready){
      const summaryLine = document.createElement('div');
      summaryLine.className = 'stats-advisor__summary-line';
      summaryLine.textContent = `Recommendation: ${recommendation.summary}`;
      summary.appendChild(summaryLine);
      if(Array.isArray(recommendation.rationale) && recommendation.rationale.length){
        const rationaleList = document.createElement('ul');
        rationaleList.className = 'stats-advisor__rationale';
        recommendation.rationale.forEach(item => {
          const li = document.createElement('li');
          li.textContent = item;
          rationaleList.appendChild(li);
        });
        summary.appendChild(rationaleList);
      }
      if(Array.isArray(recommendation.warnings) && recommendation.warnings.length){
        const warnTitle = document.createElement('div');
        warnTitle.className = 'stats-advisor__warnings-title';
        warnTitle.textContent = 'Cautions:';
        summary.appendChild(warnTitle);
        const warnList = document.createElement('ul');
        warnList.className = 'stats-advisor__warnings';
        recommendation.warnings.forEach(item => {
          const li = document.createElement('li');
          li.textContent = item;
          warnList.appendChild(li);
        });
        summary.appendChild(warnList);
      }
    }else{
      const msg = document.createElement('div');
        msg.className = 'stats-advisor__unavailable';
        const scopeLabel = answers.objective === 'gof'
          ? 'Goodness-of-fit recommendation unavailable'
          : 'Recommendation unavailable';
        msg.textContent = `${scopeLabel}: ${recommendation.message || 'Answer the advisor questions to receive a recommendation.'}`;
      summary.appendChild(msg);
    }
    container.appendChild(summary);

    if(advisorState.open){
      const questions = buildPieAdvisorQuestions(context, answers);
      const questionsWrap = document.createElement('div');
      questionsWrap.className = 'stats-advisor__questions';
      questions.forEach(question => {
        const fieldset = document.createElement('fieldset');
        fieldset.className = 'stats-advisor__question';
        const legend = document.createElement('legend');
        legend.textContent = question.prompt;
        fieldset.appendChild(legend);
        if(question.help){
          const hint = document.createElement('p');
          hint.className = 'stats-advisor__hint';
          hint.textContent = question.help;
          fieldset.appendChild(hint);
        }
        (question.options || []).forEach(opt => {
          const optionWrap = document.createElement('label');
          optionWrap.className = 'stats-advisor__option';
          const input = document.createElement('input');
          input.type = 'radio';
          input.name = `pie-advisor-${question.id}`;
          input.value = opt.value;
          input.checked = answers[question.id] === opt.value;
          input.addEventListener('change', () => {
            if(!isAdvisorOwnerCurrent()){ return; }
            answers[question.id] = opt.value;
            if(pieDebugEnabled()){
              pieDebug('Debug: pie statsAdvisor answer change', { question: question.id, value: opt.value });
            }
            rememberPieStatsState('pie-advisor-answer-change', { syncControls: false, session: advisorSession });
            renderPieStatsControls(dataModel, { force: true, reason: 'advisor-answer-change', session: advisorSession });
          });
          const span = document.createElement('span');
          span.textContent = opt.label;
          optionWrap.appendChild(input);
          optionWrap.appendChild(span);
          fieldset.appendChild(optionWrap);
        });
        questionsWrap.appendChild(fieldset);
      });
      container.appendChild(questionsWrap);

      const actions = document.createElement('div');
      actions.className = 'stats-advisor__actions';
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.dataset.undoIgnore = '1';
      applyBtn.dataset.sessionIgnoreDirty = '1';
      applyBtn.textContent = 'Apply recommendation';
      applyBtn.disabled = !recommendation.ready || !recommendation.apply;
      applyBtn.addEventListener('click', () => {
        view.apply({
          readContext:readCurrentContext, decide:computePieAdvisorRecommendation,
          refresh:() => renderPieStatsControls(dataModel, { force:true, session:advisorSession }),
          commit:recommendation=>commitPieScientificSettings(advisorSession,recommendation.apply,'pie-advisor-apply',{applyingAdvice:true})
        });
      });
      actions.appendChild(applyBtn);

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.textContent = 'Reset answers';
      resetBtn.addEventListener('click', () => {
        if(!isAdvisorOwnerCurrent()){ return; }
        advisorState.answers = {};
        if(pieDebugEnabled()){
          pieDebug('Debug: pie statsAdvisor reset');
        }
        rememberPieStatsState('pie-advisor-reset', { syncControls: false, session: advisorSession });
        renderPieStatsControls(dataModel, { force: true, reason: 'advisor-reset', session: advisorSession });
      });
      actions.appendChild(resetBtn);
      container.appendChild(actions);
    }

    host.replaceChildren(container);
    view.finish(container);
  }

  function buildPieGofDataset(dataModel, observedIndex, expectedIndex){
    const observed = [];
    const expected = [];
    const labels = [];
    let skipped = 0;
    const columns = Array.isArray(dataModel?.columns) ? dataModel.columns : [];
    const equalProportions = expectedIndex == null && columns.length === 1 && columns[0]?.index === observedIndex;
    (dataModel?.rows || []).forEach(row => {
      const observedValue = toNumericPValue(row.values?.[observedIndex]);
      const expectedValue = equalProportions ? null : toNumericPValue(row.values?.[expectedIndex]);
      if(!Number.isFinite(observedValue) || observedValue < 0 || (!equalProportions && (!Number.isFinite(expectedValue) || expectedValue < 0))){
        skipped += 1;
        return;
      }
      observed.push(observedValue);
      if(!equalProportions){
        expected.push(expectedValue);
      }
      labels.push(row.category);
    });
    if(equalProportions && observed.length){
      const expectedPerCategory = observed.reduce((sum, value) => sum + value, 0) / observed.length;
      observed.forEach(() => expected.push(expectedPerCategory));
    }
    return {
      observed,
      expected,
      labels,
      skipped,
      expectedSource: equalProportions ? 'equal-proportions' : 'column'
    };
  }

  function computePieContingencyTest(table, options = {}){
    const sourceRows = Array.isArray(table) ? table : [];
    const rowCount = sourceRows.length;
    const colCount = rowCount && Array.isArray(sourceRows[0]) ? sourceRows[0].length : 0;
    if(rowCount < 2 || colCount < 2){
      return { ok: false, message: 'At least two categories and two conditions are required.' };
    }
    if(sourceRows.some(row => !Array.isArray(row) || row.length !== colCount)){
      return { ok: false, message: 'Every category must have a count for each selected condition.' };
    }
    const rows = sourceRows.map(row => row.map(toNumericPValue));
    const rowSums = new Array(rowCount).fill(0);
    const colSums = new Array(colCount).fill(0);
    let total = 0;
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      for(let colIndex = 0; colIndex < colCount; colIndex += 1){
        const value = rows[rowIndex][colIndex];
        if(!Number.isFinite(value) || value < 0){
          return { ok: false, message: 'Counts must be finite and non-negative.' };
        }
        rowSums[rowIndex] += value;
        colSums[colIndex] += value;
        total += value;
      }
    }
    if(!(total > 0)){
      return { ok: false, message: 'Total count must be greater than zero.' };
    }
    const expected = Array.from({ length: rowCount }, () => new Array(colCount).fill(0));
    let sparseCellCount = 0;
    let minExpected = Infinity;
    const sparseThreshold = sanitizePieStatsSparseThreshold(options.sparseThreshold);
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      for(let colIndex = 0; colIndex < colCount; colIndex += 1){
        const exp = (rowSums[rowIndex] * colSums[colIndex]) / total;
        expected[rowIndex][colIndex] = exp;
        if(Number.isFinite(exp)){
          minExpected = Math.min(minExpected, exp);
          if(exp < sparseThreshold){
            sparseCellCount += 1;
          }
        }
      }
    }
    const method = sanitizePieStatsTest(options.method);
    if(options.diagnosticsOnly === true){
      return {
        ok: true,
        method: 'diagnostics',
        total,
        rowCount,
        colCount,
        sparseCellCount,
        sparseThreshold,
        minExpected: Number.isFinite(minExpected) ? minExpected : NaN
      };
    }
    const testMethod = method === 'auto'
      ? (sparseCellCount > 0 ? 'exact' : 'chi-square')
      : method;
    const useYates = !!options.yatesCorrection && testMethod === 'chi-square' && rowCount === 2 && colCount === 2;
    let statistic = 0;
    let pearsonStatistic = 0;
    for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
      for(let colIndex = 0; colIndex < colCount; colIndex += 1){
        const obs = rows[rowIndex][colIndex];
        const exp = expected[rowIndex][colIndex];
        if(exp > 0) pearsonStatistic += Math.pow(obs-exp,2)/exp;
        else if(obs > 0) pearsonStatistic = Infinity;
      }
    }
    let exactResult = null;
    if(testMethod === 'exact'){
      exactResult = exactPieContingencyPValue(rows, rowSums, colSums, total);
      if(!exactResult.available){ return { ok: false, message: exactResult.message }; }
      statistic = pearsonStatistic;
    }else if(testMethod === 'g-test'){
      if(sparseCellCount > 0){
        return { ok: false, message: 'Expected counts are sparse for the configured threshold. Select Exact or Auto for exact conditional inference.' };
      }
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        for(let colIndex = 0; colIndex < colCount; colIndex += 1){
          const obs = rows[rowIndex][colIndex];
          const exp = expected[rowIndex][colIndex];
          if(!(exp > 0)){
            if(obs > 0){
              return { ok: false, message: 'Unable to compute G-test because expected counts contain zeros.' };
            }
            continue;
          }
          if(obs > 0){
            statistic += 2 * obs * Math.log(obs / exp);
          }
        }
      }
    }else{
      if(sparseCellCount > 0){
        return { ok: false, message: 'Expected counts are sparse for the configured threshold. Select Exact or Auto for exact conditional inference.' };
      }
      for(let rowIndex = 0; rowIndex < rowCount; rowIndex += 1){
        for(let colIndex = 0; colIndex < colCount; colIndex += 1){
          const obs = rows[rowIndex][colIndex];
          const exp = expected[rowIndex][colIndex];
          if(!(exp > 0)){
            if(obs > 0){
              return { ok: false, message: 'Unable to compute chi-square because expected counts contain zeros.' };
            }
            continue;
          }
          let delta = obs - exp;
          if(useYates){
            const corrected = Math.max(0, Math.abs(delta) - 0.5);
            delta = delta >= 0 ? corrected : -corrected;
          }
          statistic += (delta * delta) / exp;
        }
      }
    }
    const df = testMethod === 'exact' ? null : Math.max(1, (rowCount - 1) * (colCount - 1));
    const pValue = testMethod === 'exact'
      ? exactResult.pValue
      : pieChiSquareUpperTailPValue(statistic, df);
    const minDim = Math.min(rowCount - 1, colCount - 1);
    const cramersV = minDim > 0 && total > 0 ? Math.sqrt(pearsonStatistic / (total * minDim)) : NaN;
    return {
      ok: true,
      method: testMethod,
      statistic,
      pearsonStatistic,
      df,
      pValue,
      total,
      rowCount,
      colCount,
      sparseCellCount,
      sparseThreshold,
      minExpected: Number.isFinite(minExpected) ? minExpected : NaN,
      cramersV,
      yatesApplied: useYates,
      calibration: testMethod === 'exact' ? 'Fisher–Freeman–Halton exact conditional' : 'chi-square asymptotic',
      iterations: exactResult?.iterations ?? null
    };
  }

  function computePieGofStats(observed, expected, options = {}){
    const obs = Array.isArray(observed) ? observed.map(toNumericPValue) : [];
    const exp = Array.isArray(expected) ? expected.map(toNumericPValue) : [];
    if(!obs.length){
      return { ok: false, message: 'No observed values supplied.' };
    }
    if(obs.length !== exp.length){
      return { ok: false, message: 'Observed and expected vectors must have the same length.' };
    }
    if(exp.some(value => !Number.isFinite(value) || value < 0) || obs.some(value => !Number.isFinite(value) || value < 0)){
      return { ok: false, message: 'Observed values must be non-negative and expected counts must be non-negative with a positive total.' };
    }
    const observedTotal = obs.reduce((sum, value) => sum + value, 0);
    const expectedTotal = exp.reduce((sum, value) => sum + value, 0);
    if(!(observedTotal > 0)){
      return { ok: false, message: 'Observed total must be greater than zero.' };
    }
    if(!(expectedTotal > 0)){
      return { ok: false, message: 'Observed values must be non-negative and expected counts must be non-negative with a positive total.' };
    }
    const totalTolerance = Math.max(1e-9, observedTotal * 1e-9);
    if(Math.abs(observedTotal - expectedTotal) > totalTolerance){
      return { ok: false, message: `Expected counts must sum to the observed total (${observedTotal}). Enter expected counts, not unscaled proportions.` };
    }
    const sparseThreshold = sanitizePieStatsSparseThreshold(options.sparseThreshold);
    const sparse = exp.some(value => value < sparseThreshold);
    if(options.diagnosticsOnly === true){
      return { ok: true, method: 'diagnostics', categories: obs.length, total: observedTotal, sparse };
    }
    const method = sanitizePieStatsTest(options.method);
    const testMethod = method === 'auto' ? (sparse ? 'exact' : 'chi-square') : method;
    const pearsonStatistic = obs.reduce((sum, value, index) => {
      if(exp[index] === 0) return value > 0 ? Infinity : sum;
      return sum + Math.pow(value - exp[index], 2) / exp[index];
    }, 0);
    const gStatistic = obs.reduce((sum, value, index) => {
      if(value === 0) return sum;
      return exp[index] > 0 ? sum + 2 * value * Math.log(value / exp[index]) : Infinity;
    }, 0);
    const statistic = testMethod === 'g-test' ? gStatistic : pearsonStatistic;
    let exactResult = null;
    if(testMethod === 'exact'){
      exactResult = exactPieGofPValue(obs, exp, pearsonStatistic, observedTotal);
      if(!exactResult.available){ return { ok: false, message: exactResult.message }; }
    }else if(sparse){
      return { ok: false, message: 'Expected counts are sparse for the configured threshold. Select Exact or Auto for exact multinomial inference.' };
    }
    const df = testMethod === 'exact' ? null : Math.max(1, obs.length - 1);
    const pValue = testMethod === 'exact'
      ? exactResult.pValue
      : pieChiSquareUpperTailPValue(statistic, df);
    const total = observedTotal;
    const cohensW = total > 0 ? Math.sqrt(pearsonStatistic / total) : NaN;
    return {
      ok: true,
      method: testMethod,
      statistic,
      pearsonStatistic,
      gStatistic,
      df,
      pValue,
      cohensW,
      categories: obs.length,
      total,
      calibration: testMethod === 'exact' ? 'exact multinomial Pearson-tail' : 'chi-square asymptotic',
      iterations: exactResult?.iterations ?? null
    };
  }

  function buildPiePlotStatsLines(dataModel, statsConfig = getPieStatsConfig()){
    const stats = statsConfig && typeof statsConfig === 'object' ? statsConfig : getPieStatsConfig();
    const scope = sanitizePieStatsScope(stats.scope);
    if(scope === 'gof'){
      const observedIndex = Number(stats.valueColumn);
      if(!Number.isInteger(observedIndex)){
        return [];
      }
      if(!findPieColumn(dataModel, observedIndex) || (stats.expectedColumn != null && (!findPieColumn(dataModel, stats.expectedColumn) || stats.expectedColumn === observedIndex))) return [];
      const dataset = buildPieGofDataset(dataModel, observedIndex, stats.expectedColumn);
      const result = computePieGofStats(dataset.observed, dataset.expected, { method: stats.test });
      if(!result.ok){ return []; }
      const test = result.method === 'g-test' ? 'G' : 'χ²';
      const statistic = result.method === 'exact'
        ? `Pearson χ² = ${formatPieStatNumber(result.statistic, 2)}`
        : `${test}(${result.df}) = ${formatPieStatNumber(result.statistic, 2)}`;
      return [`${statistic}; ${formatPiePExpression(result.pValue)} (${result.calibration}); Cohen's w (Pearson χ²) = ${formatPieStatNumber(result.cohensW, 3)}`];
    }
    const selected = Array.from(stats.selectedCols || []).map(Number).filter(Number.isInteger).sort((a, b) => a - b);
    if(selected.length < 2 || !derivePieScopePairs(stats).length){
      return [];
    }
    const dataset = buildPieContingencyDataset(dataModel, selected);
    const result = computePieContingencyTest(dataset.rows, {
      method: stats.test,
      sparseThreshold: stats.sparseThreshold,
      yatesCorrection: stats.yatesCorrection
    });
    if(!result.ok){ return []; }
    const test = result.method === 'g-test' ? 'G' : 'χ²';
    const statistic = result.method === 'exact'
      ? `Pearson χ² = ${formatPieStatNumber(result.statistic, 2)}`
      : `${test}(${result.df}) = ${formatPieStatNumber(result.statistic, 2)}`;
    return [`${statistic}; ${formatPiePExpression(result.pValue)} (${result.calibration}); Cramér's V (Pearson χ²) = ${formatPieStatNumber(result.cramersV, 3)}`];
  }

  function renderPiePlotStatsAnnotation(svg, data, controls, geometry = {}, drawSession = null){
    if(!controls?.showStatsSummary || !svg){
      return null;
    }
    const dataModel = buildPieStatsDataModel(data);
    const ownerStatsConfig = clonePieStatsConfigForSession(
      drawSession
        ? composePieStatsConfig(drawSession.state?.stats || {}, drawSession.advisor || {}, drawSession.results?.statsPanelModel || {})
        : getPieStatsConfig()
    );
    ensurePieStatsSelections(dataModel, ownerStatsConfig);
    const lines = buildPiePlotStatsLines(dataModel, ownerStatsConfig);
    if(!lines.length){
      return null;
    }
    const statsFontStyles = exportFontStyles('pie', { tabId: drawSession?.tabId || getPieProjectionTabId() || null });
    const fontSize = chartStyle.resolveStatsAnnotationFontMetrics(Number(geometry.fontSize) || 12, { styles: statsFontStyles }).fontSizePx;
    const left = Number(geometry.left) || 0;
    const top = Number(geometry.top) || 0;
    const width = Math.max(20, Number(geometry.width) || Number(svg.getAttribute('width')) || 100);
    const height = Math.max(20, Number(geometry.height) || Number(svg.getAttribute('height')) || 100);
    const statsFrame = { originX: left, originY: top, width, height };
    const position = chartStyle.resolveStatsAnnotationPosition(
      normalizePieLabelPositions(drawSession?.state?.labelPositions || state.labelPositions).stats,
      { x: left + width - 4, y: top + fontSize },
      statsFrame
    );
    return chartStyle.renderStatsAnnotation(svg, {
      lines,
      x: position.x,
      y: position.y,
      fontSize,
      textAnchor: 'end',
      dataAttributes: { 'pie-plot-stats': '1' },
      fontScopeId: 'pie',
      tabId: drawSession?.tabId || null,
      onDragEnd: pos => {
        patchPieLabelPosition(
          drawSession,
          'stats',
          chartStyle.captureStatsAnnotationPosition(pos, statsFrame),
          { reason: 'pie-stats-position' }
        );
      }
    }) || null;
  }

  function buildPieFigureSummary(model, statsConfig = {}, options = {}){
    if(!model?.summary){ return null; }
    const summary = model.summary;
    const scope = sanitizePieStatsScope(statsConfig?.scope);
    const isGTest = /g-test/i.test(String(summary.testLabel || ''));
    const isExactTest = summary.method === 'exact';
    const statisticSymbol = isGTest ? 'G' : 'χ²';
    const overallStatistic = isExactTest
      ? `Pearson χ² = ${summary.statistic}`
      : `${statisticSymbol}(${summary.df}) = ${summary.statistic}`;
    const overallP = toNumericPValue(summary.pValueRaw);
    const overallN = Number(summary.total);
    const alpha = Number(options.alpha);
    const targetFdr = Number(options.targetFdr);
    const analysisRows = [{
      label: 'Analysis',
      value: scope === 'gof'
      ? `${summary.testLabel}${isExactTest ? '' : ` · ${summary.df} df`} · ${String(model.expectedSource || 'specified expectations') === 'equal-proportions' ? 'equal expected proportions' : 'specified expected counts'}`
      : `${summary.testLabel}${isExactTest ? '' : ` · ${summary.df} df`} · ${Array.isArray(model.pairs) ? model.pairs.length : 0} configured pairwise comparison${Array.isArray(model.pairs) && model.pairs.length === 1 ? '' : 's'}`
    }];
    if(Number.isFinite(alpha)){
      analysisRows.push({ label:'Decision threshold', value:`α = ${formatPieStatNumber(alpha, 3)}` });
    }

    const resultRows = [{
      label: scope === 'gof' ? 'Overall fit' : 'Overall association',
      figureRole:'test',
      valueParts: [
        overallStatistic,
        ...(Number.isFinite(overallN) ? [`; N = ${summary.total}`] : []),
        ...(isValidPValue(overallP) ? ['; p = ', Shared.statsReporting?.pValue?.(overallP, {
          fallback:String(summary.pValue || formatPiePValue(overallP)),
          inference:summary.inferenceSpec || null
        }) || String(summary.pValue || formatPiePValue(overallP))] : []),
        summary.effectValue && summary.effectValue !== 'N/A'
          ? `; ${scope === 'gof' ? "Cohen's w" : "Cramér's V"} = ${summary.effectValue}`
          : ''
      ]
    }];

    const pairs = Array.isArray(model.pairs) ? model.pairs : [];
    if(scope !== 'gof' && pairs.length){
      const inference = model.pairInferenceSpec || {};
      const method = String(inference.method || 'none').toLowerCase();
      const correctionMeta = Shared.stats?.getCorrectionMeta?.(method) || null;
      const correctionName = correctionMeta?.label || correctionMeta?.shortLabel || method;
      if(pairs.length === 1){
        analysisRows.push({ label:'Multiplicity', value:'One pairwise comparison; no multiplicity adjustment required.' });
      }else if(method === 'none'){
        analysisRows.push({ label:'Multiplicity', value:`${pairs.length} pairwise comparisons; pairwise p-values are unadjusted.` });
      }else if(inference.criterion === 'fdr'){
        analysisRows.push({
          label:'Multiplicity',
          value:`${correctionName} across ${pairs.length} pairwise comparisons; target FDR = ${Number.isFinite(targetFdr) ? formatPieStatNumber(targetFdr, 3) : 'configured value'}.`
        });
      }else{
        analysisRows.push({
          label:'Multiplicity',
          value:`${correctionName} across ${pairs.length} pairwise comparisons${Number.isFinite(alpha) ? `; family-wise α = ${formatPieStatNumber(alpha, 3)}` : ''}.`
        });
      }

      pairs.forEach((row, index) => {
        const label = `${row.left || `Condition ${index + 1}`} vs ${row.right || `Condition ${index + 2}`}`;
        if(!isValidPValue(row.pValueRaw)){
          resultRows.push({ label, value: row.note || 'Pairwise test unavailable.', figureRole:'comparison' });
          return;
        }
        const pairStatistic = row.method === 'exact'
          ? `Pearson χ² = ${row.statistic}`
          : `${row.method === 'g-test' ? 'G' : 'χ²'}(${row.df}) = ${row.statistic}`;
        const parts = [
          `${row.testLabel || ''}: ${pairStatistic}`,
          '; raw p = ',
          Shared.statsReporting?.pValue?.(row.pValueRaw, { fallback:String(row.pValue || formatPiePValue(row.pValueRaw)) }) || String(row.pValue || formatPiePValue(row.pValueRaw))
        ];
        const adjustedP = toNumericPValue(row.pAdjustedRaw);
        const rawP = toNumericPValue(row.pValueRaw);
        if(isValidPValue(adjustedP) && (pairs.length > 1 || adjustedP !== rawP)){
          parts.push(
            method === 'none' ? '; decision p = ' : `; ${correctionMeta?.shortLabel || correctionName || 'adjusted'} p = `,
            Shared.statsReporting?.pValue?.(adjustedP, {
              fallback:String(row.pAdjusted || formatPiePValue(adjustedP)),
              inference:model.pairInferenceSpec || null
            }) || String(row.pAdjusted || formatPiePValue(adjustedP))
          );
        }
        if(row.cramersV && row.cramersV !== 'N/A') parts.push(`; Cramér's V = ${row.cramersV}`);
        if(Number.isFinite(Number(row.total))) parts.push(`; N = ${row.total}`);
        resultRows.push({ label, valueParts:parts, figureRole:'comparison' });
      });
    }

    const diagnosticRows = [];
    const footnotes = Array.isArray(summary.footnotes) ? summary.footnotes : [];
    const sparseNote = footnotes.find(note => /expected count/i.test(String(note || '')));
    if(sparseNote){ diagnosticRows.push({ label:'Expected counts', value:String(sparseNote) }); }
    const overallYates = footnotes.find(note => /Yates/i.test(String(note || '')));
    const pairYates = Array.isArray(model.pairFootnotes)
      ? model.pairFootnotes.find(note => /Yates/i.test(String(note || '')))
      : null;
    if(overallYates || pairYates){
      diagnosticRows.push({ label:'Continuity correction', value:String(overallYates || pairYates) });
    }

    return {
      schemaVersion:1,
      kind:'inferential',
      title:'Statistical analysis summary',
      sections:[
        { key:'analysis', label:'', rows:analysisRows },
        { key:'results', label:'Results', rows:resultRows },
        ...(diagnosticRows.length ? [{ key:'diagnostics', label:'Diagnostics', rows:diagnosticRows }] : [])
      ]
    };
  }

  function renderPieStatsModel(model, ownerSession = null){
    const out = getPieNodeById('pieStatsResults');
    if(!out){
      return;
    }
    clearPieStatsReportHost(out);
    out.innerHTML = '';
    const hasRenderer = Shared.statsTable && typeof Shared.statsTable.render === 'function';
    const renderTable = (tableModel, append = false) => {
      if(hasRenderer){
        Shared.statsTable.render({
          target: out,
          append,
          ...tableModel
        });
        return;
      }
      const wrap = document.createElement('div');
      wrap.className = 'stats-table-card';
      if(tableModel.section){
        wrap.setAttribute('data-stats-section', tableModel.section);
      }
      const caption = document.createElement('div');
      caption.className = 'stats-table-caption';
      caption.textContent = tableModel.caption || 'Statistics';
      wrap.appendChild(caption);
      const table = document.createElement('table');
      const head = document.createElement('thead');
      const headRow = document.createElement('tr');
      tableModel.columns.forEach(column => {
        const cell = document.createElement('th');
        cell.textContent = column.label;
        headRow.appendChild(cell);
      });
      head.appendChild(headRow);
      table.appendChild(head);
      const body = document.createElement('tbody');
      (tableModel.rows || []).forEach(row => {
        const tr = document.createElement('tr');
        tableModel.columns.forEach(column => {
          const td = document.createElement('td');
          const cellValue = row[column.key];
          chartStyle.setHtmlMathText(td, String(cellValue && typeof cellValue === 'object'
            ? (cellValue.fallback ?? cellValue.value ?? '')
            : (cellValue ?? '')));
          tr.appendChild(td);
        });
        body.appendChild(tr);
      });
      table.appendChild(body);
      wrap.appendChild(table);
      out.appendChild(wrap);
    };
    const summaryRows = [
      { metric: 'Test', value: model.summary.testLabel },
      ...(model.summary.comparisonLabel ? [{ metric: 'Conditions', value: model.summary.comparisonLabel }] : []),
      { metric: 'Statistic', value: model.summary.method === 'exact' ? `Pearson χ² = ${model.summary.statistic}` : model.summary.statistic },
      { metric: 'df', value: model.summary.df },
      ...(Number.isFinite(Number(model.summary.total)) ? [{ metric: 'N', value: model.summary.total }] : []),
      {
        metric: 'p-value',
        value: {
          type: 'pValue',
          value: model.summary.pValueRaw,
          fallback: model.summary.pValue,
          __statsInference: model.summary.inferenceSpec || null
        }
      },
      { metric: model.summary.effectLabel || "Cramér's V (Pearson χ²)", value: model.summary.effectValue ?? model.summary.cramersV }
    ];
    renderTable({
      caption: model.summary.caption,
      section: 'summary',
      columns: [
        { key: 'metric', label: 'Metric', align: 'left' },
        { key: 'value', label: 'Value', align: 'right' }
      ],
      rows: summaryRows,
      footnotes: model.summary.footnotes || [],
      options: {
        fileName: 'pie-overall-statistics',
        contextLabel: 'pie-overall-statistics'
      }
    }, false);
    if(Array.isArray(model.pairs) && model.pairs.length && !model.summary.comparisonLabel){
      const hasMultiplicityAdjustment = model.pairInferenceSpec?.method !== 'none';
      renderTable({
        caption: model.pairsCaption || 'Pairwise comparisons',
        section: 'comparisons',
        columns: [
          { key: 'left', label: 'Condition A', align: 'left' },
          { key: 'right', label: 'Condition B', align: 'left' },
          { key: 'categories', label: 'Categories', align: 'right' },
          { key: 'total', label: 'Total count', align: 'right' },
          { key: 'testLabel', label: 'Test', align: 'left' },
          { key: 'statistic', label: 'Statistic', align: 'right' },
          { key: 'df', label: 'df', align: 'right' },
          {
            key: 'pValue',
            label: 'p-value',
            align: 'right',
            inference: hasMultiplicityAdjustment ? null : (model.pairInferenceSpec || null)
          },
          ...(hasMultiplicityAdjustment ? [{
            key: 'pAdjusted',
            label: model.adjustedPLabel || 'p (adj)',
            align: 'right',
            inference: model.pairInferenceSpec || null
          }] : []),
          { key: 'cramersV', label: "Effect size (Cramér's V, Pearson χ²)", align: 'right' }
        ],
        rows: model.pairs.map(row => ({
          ...row,
          pValue: { type: 'pValue', value: row.pValueRaw, fallback: row.pValue },
          pAdjusted: { type: 'pValue', value: row.pAdjustedRaw, fallback: row.pAdjusted }
        })),
        footnotes: model.pairFootnotes || [],
        options: {
          fileName: 'pie-pairwise-comparisons',
          contextLabel: 'pie-pairwise-comparisons'
        }
      }, true);
    }
    mountPieStatsSummaryTabs(out, ownerSession);
    Shared.statsReporting?.markPanelCurrent?.(out);
  }

  function handlePieStatsComputeClick(event){
    return runPieControlOwner(event, 'pie-stats-compute-event', computePieStatsForOwner);
  }

  Shared.componentLifecycle?.statsCalculation?.register('pie', {
    buttonId: 'pieComputeStats',
    run(tabId){
      const owner = getActivePieSessionForState();
      if(owner?.tabId !== tabId) return false;
      return computePieStatsForOwner(owner);
    }
  });

  function computePieStatsForOwner(statsSession, options = {}){
    const rememberOptions = {
      syncControls: false, session: statsSession,
      allowDuringPayload: options.restoring === true,
      persist: options.restoring !== true
    };
    const stats = getPieStatsConfig();
    const dataModel = buildPieStatsDataModel(getPieStatsDataMatrix());
    state.statsDataModel = dataModel;
    ensurePieStatsSelections(dataModel);
    const signature = buildPieStatsContextSignature(dataModel);
    const alpha = getPieStatsAlpha();
    const targetFdr = getPieStatsTargetFdr();
    const inferenceSnapshot = buildPieStatsInferenceSnapshot();
    const overallInferenceSpec = createPieOverallInferenceSpec();
    const rejectComputation = (message, status = 'ready') => {
      discardUnverifiedPieStats(statsSession);
      // The attempted context is known even when it cannot produce a result.
      // A render of those same inputs must not erase the rejection message.
      stats.contextSignature = signature;
      stats.pending = false;
      clearPieStatsOutputs(message);
      setPieStatsStatus(status === 'failed' ? 'Failed to compute statistics.'
        : status === 'unavailable' ? 'Statistics unavailable until data is loaded.' : 'Statistics ready to calculate.');
      updatePieStatsButtonState({
        disabled: status === 'unavailable'
      });
      rememberPieStatsState('pie-stats-compute-rejected', rememberOptions);
    };
    if(!Array.isArray(dataModel.rows) || !dataModel.rows.length){
      rejectComputation('Add data to enable statistics.', 'unavailable');
      return;
    }
    updatePieStatsButtonState({ disabled: true, phase: 'calculating' });
    setPieStatsStatus('Calculating statistics…');
    let renderedModel = null;
    let primaryPValue = NaN;
    try{
      if(stats.scope === 'gof'){
        const observedColumn = Number(stats.valueColumn);
        const observedMeta = findPieColumn(dataModel, observedColumn);
        const expectedMeta = findPieColumn(dataModel, stats.expectedColumn);
        const usesEqualProportions = stats.expectedColumn == null && Array.isArray(dataModel.columns) && dataModel.columns.length === 1;
        if(!observedMeta || (!usesEqualProportions && (!expectedMeta || stats.expectedColumn === observedColumn))){
          rejectComputation('Select observed and expected columns.');
          return;
        }
        const dataset = buildPieGofDataset(dataModel, observedColumn, stats.expectedColumn);
        const gof = computePieGofStats(dataset.observed, dataset.expected, { method: stats.test });
        if(!gof.ok){
          rejectComputation(gof.message || 'Unable to compute goodness-of-fit statistics.');
          return;
        }
        primaryPValue = isValidPValue(gof.pValue) ? toNumericPValue(gof.pValue) : NaN;
        renderedModel = {
          summary: {
            caption: 'Goodness-of-fit test',
            testLabel: gof.method === 'g-test'
              ? 'G-test (likelihood ratio)'
              : gof.method === 'exact' ? 'Exact multinomial goodness-of-fit (Pearson-tail)' : 'Chi-square goodness-of-fit',
            method: gof.method,
            statistic: formatPieStatNumber(gof.statistic, 4),
            df: gof.df == null ? 'Not applicable (exact calibration)' : String(gof.df),
            total: formatPieStatNumber(gof.total, 0),
            pValue: formatPiePValue(gof.pValue),
            pValueRaw: gof.pValue,
            inferenceSpec: overallInferenceSpec,
            effectValue: formatPieStatNumber(gof.cohensW, 4),
            effectLabel: "Cohen's w (Pearson χ²)",
            footnotes: [
              dataset.expectedSource === 'equal-proportions'
                ? `Compared ${observedMeta.label} with equal expected proportions across ${gof.categories} categories.`
                : `Compared ${observedMeta.label} to ${expectedMeta.label} across ${gof.categories} categories.`,
              `Significance level: α = ${formatPieStatNumber(alpha, 3)}.`,
              gof.iterations != null ? `${gof.calibration} evaluated ${gof.iterations.toLocaleString()} possible count vectors.` : null,
              dataset.skipped ? `${dataset.skipped} row${dataset.skipped === 1 ? '' : 's'} were excluded due to missing or invalid values.` : null
            ].filter(Boolean)
          },
          pairs: [],
          expectedSource: dataset.expectedSource
        };
        updatePieStatsCorrectionSummary(1);
      }else{
        const selected = Array.from(stats.selectedCols || []).sort((a, b) => a - b);
        if(selected.length < 2){
          rejectComputation('Select at least two conditions for multiple comparisons.');
          return;
        }
        const pairs = derivePieScopePairs(stats);
        if(!pairs.length){
          rejectComputation(stats.scope === 'reference'
            ? 'Select an available reference among the chosen conditions.'
            : 'No valid pairwise comparisons are configured for the current scope.');
          return;
        }
        const overallDataset = buildPieContingencyDataset(dataModel, selected);
        const overall = computePieContingencyTest(overallDataset.rows, {
          method: stats.test,
          sparseThreshold: stats.sparseThreshold,
          yatesCorrection: stats.yatesCorrection
        });
        if(!overall.ok){
          rejectComputation(overall.message || 'Unable to compute overall categorical test.');
          return;
        }
        primaryPValue = isValidPValue(overall.pValue) ? toNumericPValue(overall.pValue) : NaN;
        const pairResults = [];
        pairs.forEach(pair => {
          const dataset = buildPieContingencyDataset(dataModel, [pair.a, pair.b]);
          const result = computePieContingencyTest(dataset.rows, {
            method: stats.test,
            sparseThreshold: stats.sparseThreshold,
            yatesCorrection: stats.yatesCorrection
          });
          const leftLabel = findPieColumn(dataModel, pair.a)?.label || `Column ${pair.a + 1}`;
          const rightLabel = findPieColumn(dataModel, pair.b)?.label || `Column ${pair.b + 1}`;
          if(!result.ok){
            pairResults.push({
              left: leftLabel,
              right: rightLabel,
              categories: String(dataset.rows.length),
              total: 'N/A',
              statistic: 'N/A',
            df: 'N/A',
              testLabel: 'Not available',
              pValue: 'N/A',
              pRaw: NaN,
              cramersV: 'N/A',
              note: result.message || 'Unavailable'
            });
            return;
          }
          pairResults.push({
            left: leftLabel,
            right: rightLabel,
            categories: String(dataset.rows.length),
            total: formatPieStatNumber(result.total, 0),
            statistic: formatPieStatNumber(result.statistic, 4),
            df: result.df == null ? 'Not applicable (exact calibration)' : String(result.df),
            pValue: formatPiePValue(result.pValue),
            pRaw: isValidPValue(result.pValue) ? toNumericPValue(result.pValue) : NaN,
            cramersV: formatPieStatNumber(result.cramersV, 3),
            sparseCellCount: result.sparseCellCount,
            yatesApplied: result.yatesApplied,
            iterations: result.iterations,
            method: result.method,
            testLabel: result.method === 'exact'
              ? 'Fisher–Freeman–Halton exact'
              : result.method === 'g-test' ? 'G-test (likelihood ratio)' : 'Pearson chi-square'
          });
        });
        const rawPValues = pairResults.map(row => row.pRaw);
        const effectiveCorrection = pairResults.length > 1 ? sanitizePieStatsCorrection(stats.correction) : 'none';
        const adjustmentInputs = rawPValues.map(value => isValidPValue(value) ? value : 1);
        let adjusted = [];
        if(pairResults.length > 1 && Shared.stats && typeof Shared.stats.adjustPValues === 'function'){
          adjusted = Shared.stats.adjustPValues(adjustmentInputs, { method: effectiveCorrection });
        }else{
          adjusted = adjustmentInputs.slice();
        }
        pairResults.forEach((row, index) => {
          row.pValueRaw = row.pRaw;
          const adjustedValue = adjusted[index];
          row.pAdjustedRaw = isValidPValue(row.pValueRaw)
            ? (isValidPValue(adjustedValue) ? toNumericPValue(adjustedValue) : row.pValueRaw)
            : (effectiveCorrection !== 'none' ? 1 : NaN);
          row.pAdjusted = isValidPValue(row.pAdjustedRaw) ? formatPiePValue(row.pAdjustedRaw) : 'N/A';
          delete row.pRaw;
        });
        const correctionMeta = Shared.stats && typeof Shared.stats.getCorrectionMeta === 'function'
          ? Shared.stats.getCorrectionMeta(effectiveCorrection)
          : { shortLabel: effectiveCorrection, label: effectiveCorrection, footnote: null };
        const onlyPair = pairResults.length === 1 ? pairResults[0] : null;
        const pairMatchesOverall = selected.length === 2
          && effectiveCorrection === 'none'
          && isValidPValue(onlyPair?.pValueRaw)
          && isValidPValue(overall.pValue)
          && onlyPair.pValueRaw === overall.pValue;
        const pairInferenceSpec = typeof Shared.statsInference?.createDecisionSpec === 'function'
          ? Shared.statsInference.createDecisionSpec({
              tabId: resolvePieStatsInferenceTabId(),
              method: effectiveCorrection,
              valueKind: effectiveCorrection === 'none' ? 'raw-p' : 'adjusted-p'
            })
          : createPiePairwiseInferenceSpec();
        renderedModel = {
          summary: {
            caption: 'Overall test summary',
            testLabel: overall.method === 'g-test'
              ? 'G-test (likelihood ratio)'
              : overall.method === 'exact' ? 'Fisher–Freeman–Halton exact conditional test' : 'Chi-square test of homogeneity',
            method: overall.method,
            yatesApplied: overall.yatesApplied,
            comparisonLabel: pairMatchesOverall ? `${onlyPair.left} vs ${onlyPair.right}` : null,
            statistic: formatPieStatNumber(overall.statistic, 4),
            df: overall.df == null ? 'Not applicable (exact calibration)' : String(overall.df),
            total: formatPieStatNumber(overall.total, 0),
            pValue: formatPiePValue(overall.pValue),
            pValueRaw: overall.pValue,
            inferenceSpec: overallInferenceSpec,
            effectValue: formatPieStatNumber(overall.cramersV, 3),
            effectLabel: "Cramér's V (Pearson χ²)",
            footnotes: [
              `${selected.length} condition${selected.length === 1 ? '' : 's'} and ${overallDataset.rows.length} category row${overallDataset.rows.length === 1 ? '' : 's'} were included.`,
              `Overall-test significance level: α = ${formatPieStatNumber(alpha, 3)}.`,
              overallDataset.skipped ? `${overallDataset.skipped} row${overallDataset.skipped === 1 ? '' : 's'} were excluded due to missing or invalid values.` : null,
              `Cells with expected count < ${overall.sparseThreshold}: ${overall.sparseCellCount}.`,
              'Cramér’s V (and Cohen’s w) are computed from the Pearson χ² statistic even when the reported test is the G-test or an exact test, so effect magnitudes stay comparable across tests.',
              overall.yatesApplied ? 'Yates continuity correction was applied (2×2 chi-square).' : null,
              overall.iterations != null ? `${overall.calibration} evaluated ${overall.iterations.toLocaleString()} possible tables.` : null
            ].filter(Boolean)
          },
          pairs: pairResults,
          pairsCaption: 'Pairwise comparisons',
          adjustedPLabel: effectiveCorrection === 'none'
            ? 'Decision p-value'
            : (typeof Shared.stats?.getAdjustedPLabel === 'function'
              ? Shared.stats.getAdjustedPLabel(effectiveCorrection)
              : `${correctionMeta?.shortLabel || correctionMeta?.label || 'Adjusted'}-adjusted p`),
          pairInferenceSpec,
          pairFootnotes: [
            pairResults.some(row => row.yatesApplied) ? 'Yates continuity correction was applied for eligible 2×2 pairwise tables.' : null,
            correctionMeta?.footnote && pairResults.length > 1 ? correctionMeta.footnote(pairResults.length) : null,
            pairInferenceSpec.criterion === 'fdr'
              ? `Discoveries use target FDR = ${formatPieStatNumber(targetFdr, 3)} and ${String(effectiveCorrection).toUpperCase()}-adjusted p-values.`
              : `Pairwise decisions use ${pairInferenceSpec.errorControl === 'fwer' ? 'family-wise ' : ''}α = ${formatPieStatNumber(alpha, 3)}.`
          ].filter(Boolean)
        };
        updatePieStatsCorrectionSummary(pairResults.length, effectiveCorrection);
      }
      renderPieStatsModel(renderedModel, statsSession);
      ensurePieStatsReportHost(getPieNodeById('pieStatsResults'));
      if(Shared.statsReporting && typeof Shared.statsReporting.appendReportPanel === 'function'){
        const reportCorrectionMethod = renderedModel.pairInferenceSpec?.method || 'none';
        const reportCorrectionMeta = Shared.stats && typeof Shared.stats.getCorrectionMeta === 'function'
          ? Shared.stats.getCorrectionMeta(reportCorrectionMethod)
          : { shortLabel: reportCorrectionMethod, label: reportCorrectionMethod };
        const completedInferenceSnapshot = {
          schemaVersion: inferenceSnapshot?.schemaVersion || 1,
          alpha,
          targetFdr,
          overall: renderedModel.summary.inferenceSpec || overallInferenceSpec
        };
        if(renderedModel.pairInferenceSpec){
          completedInferenceSnapshot.comparisons = renderedModel.pairInferenceSpec;
        }
        const reportMethods = [
          `Categorical count data were analyzed with ${renderedModel.summary.testLabel}${renderedModel.summary.method === 'exact' ? ` (${stats.scope === 'gof' ? 'exact multinomial Pearson-tail calibration' : 'conditional probability-ordered calibration'})` : ''}.`,
          stats.test === 'auto' ? 'Auto selects exact inference when any expected cell count is below the configured sparse threshold; otherwise it uses Pearson chi-square.' : null,
          renderedModel.pairs?.some(row => row.method === 'exact')
            ? 'Sparse pairwise tables used conditional exact calibration; the two-sided conditional p-value sums tables no more likely than the observed table. Exact enumeration is bounded by 100,000 tables and 1,000,000 search steps.'
            : null,
          stats.scope === 'gof'
            ? (renderedModel.expectedSource === 'equal-proportions'
              ? 'Observed counts were compared with equal expected proportions across retained categories.'
              : 'Observed counts were compared with the selected expected-count column across retained categories.')
            : 'A contingency table was built from selected condition columns and category rows to test whether category proportions differed between conditions.',
          'Counts were parsed as numeric non-negative values; rows with missing, invalid, or incompatible expected values were excluded before analysis.',
          stats.scope !== 'gof' ? `Expected-count diagnostics used the sparse-cell threshold ${formatPieStatNumber(stats.sparseThreshold, 3)}.` : null,
          stats.scope !== 'gof' && (renderedModel.summary.yatesApplied || renderedModel.pairs?.some(row => row.yatesApplied)) ? 'Yates continuity correction was applied for eligible 2×2 chi-square tables.' : null,
          stats.scope !== 'gof' && Array.isArray(renderedModel.pairs) && renderedModel.pairs.length
            ? (renderedModel.pairInferenceSpec?.method === 'none'
              ? 'One pairwise comparison was reported without a multiplicity adjustment.'
              : `Configured pairwise condition comparisons used ${stats.test === 'auto' ? 'automatic method selection' : 'the selected test'}, with ${reportCorrectionMeta?.label || reportCorrectionMeta?.shortLabel || reportCorrectionMethod} multiplicity control across all ${renderedModel.pairs.length} configured comparisons${renderedModel.pairs.some(row => !isValidPValue(row.pValueRaw)) ? '; comparisons unavailable for exact enumeration were assigned p = 1 for adjustment' : ''}.`)
            : null,
          `The overall-test significance level was α = ${formatPieStatNumber(alpha, 3)}.`,
          stats.scope !== 'gof' && renderedModel.pairInferenceSpec?.criterion === 'fdr'
            ? `Pairwise discoveries used target FDR = ${formatPieStatNumber(targetFdr, 3)}.`
            : null
        ].filter(Boolean).join(' ');
        Shared.statsReporting.appendReportPanel(getPieNodeById('pieStatsResults'), {
          methodsText: reportMethods,
          resultsText: `${renderedModel.summary.caption}: ${renderedModel.summary.method === 'exact' ? `Pearson χ² = ${renderedModel.summary.statistic}` : `statistic = ${renderedModel.summary.statistic}${renderedModel.summary.df ? `, df = ${renderedModel.summary.df}` : ''}`}, ${formatPiePExpression(primaryPValue)}.`,
          figureSummary: buildPieFigureSummary(renderedModel, stats, { alpha, targetFdr }),
          resultsParts: [
            `${renderedModel.summary.caption}: ${renderedModel.summary.method === 'exact' ? `Pearson χ² = ${renderedModel.summary.statistic}` : `statistic = ${renderedModel.summary.statistic}${renderedModel.summary.df ? `, df = ${renderedModel.summary.df}` : ''}`}, p = `,
            {
              type: 'pValue',
              value: primaryPValue,
              fallback: String(renderedModel.summary.pValue),
              __statsInference: renderedModel.summary.inferenceSpec || overallInferenceSpec
            },
            '.'
          ],
          analysisSpec: {
            component: 'pie',
            scope: stats.scope,
            expectedModel: stats.scope === 'gof' ? renderedModel.expectedSource : null,
            test: stats.test,
            correction: reportCorrectionMethod,
            inference: completedInferenceSnapshot,
            alpha,
            targetFdr,
            selectedColumns: Array.from(stats.selectedCols || []).sort((a, b) => a - b),
            referenceColumn: stats.referenceColumn,
            valueColumn: stats.valueColumn,
            expectedColumn: stats.expectedColumn
          }
        }, { title: 'Reporting and reproducibility' });
      }
      stats.contextSignature = signature;
      stats.lastRunSignature = signature;
      stats.pending = false;
      setPieStatsStatus('Statistics up to date.');
      updatePieStatsButtonState({ disabled: false, phase: 'current' });
      rememberPieStatsState('pie-stats-compute-success', rememberOptions);
    }catch(err){
      console.error('pie stats computation failed', err);
      rejectComputation('Unable to compute statistics. See console for details.', 'failed');
    }
  }

  function renderPieStatsControls(dataModel, options = {}){
    const ownerSession = ensurePieSessionOwnershipShape(options.session || getActivePieSessionForState());
    if(ownerSession?.tabId && !isPieSessionActive(ownerSession)){
      return;
    }
    const controls = getPieNodeById('pieStatsControls', ownerSession?.tabId || null);
    if(!controls){
      return;
    }
    const stats = getPieStatsConfig();
    ensurePieStatsSelections(dataModel);
    const signature = JSON.stringify({
      scope: stats.scope,
      test: stats.test,
      correction: stats.correction,
      inferenceAlpha: getPieStatsAlpha(),
      inferenceTargetFdr: getPieStatsTargetFdr(),
      sparseThreshold: stats.sparseThreshold,
      yatesCorrection: stats.yatesCorrection,
      referenceColumn: stats.referenceColumn,
      valueColumn: stats.valueColumn,
      expectedColumn: stats.expectedColumn,
      selected: Array.from(stats.selectedCols).sort((a, b) => a - b),
      customPairs: Array.from(stats.customPairs).sort(),
      advancedOpen: !!stats.advancedOpen,
      advisorOpen: !!stats.advisor?.open,

      advisorAnswers: stats.advisor?.answers || {},
      columns: (dataModel?.columns || []).map(column => `${column.index}:${column.label}`)
    });
    if(!options.force && signature === stats.controlsSignature){
      return;
    }
    stats.controlsSignature = signature;
    const advisorHost = getPieNodeById('pieStatsAdvisor', ownerSession?.tabId || null);
    Shared.statsAdvisor.captureFocus(advisorHost || controls);
    controls.innerHTML = '';
    stampPieStatsParameterObservables(controls, stats);
    renderPieStatsAdvisor(advisorHost, ownerSession);

    const conditionsWrap = document.createElement('div');
    conditionsWrap.className = 'stats-conditions-section';
    const conditionsTitle = document.createElement('div');
    conditionsTitle.className = 'stats-conditions-title';
    conditionsTitle.textContent = 'Conditions to compare';
    conditionsWrap.appendChild(conditionsTitle);
    const conditionsBox = document.createElement('div');
    conditionsBox.className = 'stats-conditions-checkboxes';
    (dataModel?.columns || []).forEach(column => {
      const item = document.createElement('div');
      item.className = 'stats-conditions-item';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = `pieStatCol${column.index}`;
      input.checked = stats.selectedCols.has(column.index);
      input.dataset.undoIgnore='1';
      input.dataset.sessionIgnoreDirty='1';
      input.addEventListener('change', event => {
        runPieControlOwner(event, 'pie-stats-selection-change', session => {
          const selected=new Set(normalizePieStatsSettings(session.state.stats).selectedCols);
          if(input.checked){
            selected.add(column.index);
          }else{
            selected.delete(column.index);
          }
          commitPieScientificSettings(session,{selectedColumns:Array.from(selected),selectionInitialized:true},'pie-stats-selection-change');
        });
      });
      const label = document.createElement('label');
      label.setAttribute('for', input.id);
      label.textContent = column.label;
      item.appendChild(input);
      item.appendChild(label);
      conditionsBox.appendChild(item);
    });
    conditionsWrap.appendChild(conditionsBox);
    controls.appendChild(conditionsWrap);

    const optionWrap = document.createElement('div');
    optionWrap.className = 'box-stats-options pie-stats-options';
    const leftColumn = document.createElement('div');
    leftColumn.className = 'box-stats-options__column box-stats-options__column--primary';
    const rightColumn = document.createElement('div');
    rightColumn.className = 'box-stats-options__column box-stats-options__column--secondary';
    optionWrap.appendChild(leftColumn);
    optionWrap.appendChild(rightColumn);
    let controlLabelSequence = 0;

    const appendRow = (host, labelText, control) => {
      const row = document.createElement('div');
      row.className = 'box-stats-options__row';
      const label = document.createElement('label');
      label.className = 'stats-analysis-field-label';
      label.textContent = labelText;
      if(!control.id){
        controlLabelSequence += 1;
        control.id = `pieStatsControl-${controlLabelSequence}`;
      }
      label.htmlFor = control.id;
      control.dataset.undoIgnore='1';
      control.dataset.sessionIgnoreDirty='1';
      row.appendChild(label);
      row.appendChild(control);
      host.appendChild(row);
    };

    const scopeSelect = document.createElement('select');
    [
      { value: 'gof', label: 'Observed vs expected' },
      { value: 'all', label: 'All pairwise' },
      { value: 'reference', label: 'Versus reference' },
      { value: 'custom', label: 'Custom pairs' }
    ].forEach(entry => {
      const option = document.createElement('option');
      option.value = entry.value;
      option.textContent = entry.label;
      option.selected = stats.scope === entry.value;
      scopeSelect.appendChild(option);
    });
    scopeSelect.addEventListener('change', event => {
      runPieControlOwner(event, 'pie-stats-scope-change', session => {
        commitPieScientificSettings(session,{scope:scopeSelect.value},'pie-stats-scope-change');
      });
    });
    appendRow(leftColumn, 'Comparison scope', scopeSelect);

    const testSelect = document.createElement('select');
    [
      { value: 'chi-square', label: 'Chi-square' },
      { value: 'g-test', label: 'G-test (likelihood ratio)' },
      { value: 'exact', label: 'Exact conditional / multinomial' },
      { value: 'auto', label: 'Auto' }
    ].forEach(entry => {
      const option = document.createElement('option');
      option.value = entry.value;
      option.textContent = entry.label;
      option.selected = stats.test === entry.value;
      testSelect.appendChild(option);
    });
    testSelect.addEventListener('change', event => {
      runPieControlOwner(event, 'pie-stats-test-change', session => {
        commitPieScientificSettings(session,{test:testSelect.value},'pie-stats-test-change');
      });
    });
    appendRow(leftColumn, 'Choose test', testSelect);

    if(stats.scope === 'gof'){
      const observedSelect = document.createElement('select');
      if(!findPieColumn(dataModel, stats.valueColumn)){
        const option = new Option('Select an available observed column', '', true, true);
        option.disabled = true;
        observedSelect.appendChild(option);
      }
      observedSelect.id = 'pieValueColumn';
      (dataModel?.columns || []).forEach(column => {
        const option = document.createElement('option');
        option.value = String(column.index);
        option.textContent = column.label;
        option.selected = column.index === stats.valueColumn;
        observedSelect.appendChild(option);
      });
      observedSelect.addEventListener('change', event => {
        runPieControlOwner(event, 'pie-stats-gof-observed-change', session => {
          commitPieScientificSettings(session,{valueColumn:Number.parseInt(observedSelect.value,10)},'pie-stats-gof-observed-change');
        });
      });
      appendRow(leftColumn, 'Observed column', observedSelect);

      const expectedSelect = document.createElement('select');
      expectedSelect.id = 'pieExpectedColumn';
      const availableColumns = dataModel?.columns || [];
      if(availableColumns.length === 1 && stats.expectedColumn == null){
        const option = document.createElement('option');
        option.value = 'equal-proportions';
        option.textContent = 'Equal proportions';
        expectedSelect.appendChild(option);
        expectedSelect.disabled = true;
        appendRow(leftColumn, 'Expected distribution', expectedSelect);
      }else{
        if(!findPieColumn(dataModel, stats.expectedColumn) || stats.expectedColumn === stats.valueColumn){
          const option = new Option('Select an available expected column', '', true, true);
          option.disabled = true;
          expectedSelect.appendChild(option);
        }
        if(availableColumns.length === 1){
          expectedSelect.appendChild(new Option('Equal proportions', 'equal-proportions'));
        }
        availableColumns
          .filter(column => column.index !== stats.valueColumn)
          .forEach(column => {
            const option = document.createElement('option');
            option.value = String(column.index);
            option.textContent = column.label;
            option.selected = column.index === stats.expectedColumn;
            expectedSelect.appendChild(option);
          });
        expectedSelect.addEventListener('change', event => {
          runPieControlOwner(event, 'pie-stats-gof-expected-change', session => {
            commitPieScientificSettings(session,{expectedColumn:expectedSelect.value==='equal-proportions'?null:Number.parseInt(expectedSelect.value,10)},'pie-stats-gof-expected-change');
          });
        });
        appendRow(leftColumn, 'Expected column', expectedSelect);
      }
    }else if(stats.scope === 'reference'){
      const referenceSelect = document.createElement('select');
      if(!stats.selectedCols.has(stats.referenceColumn)){
        const option = new Option('Select an available reference', '', true, true);
        option.disabled = true;
        referenceSelect.appendChild(option);
      }
      (dataModel?.columns || []).forEach(column => {
        if(!stats.selectedCols.has(column.index)){
          return;
        }
        const option = document.createElement('option');
        option.value = String(column.index);
        option.textContent = column.label;
        option.selected = column.index === stats.referenceColumn;
        referenceSelect.appendChild(option);
      });
      referenceSelect.addEventListener('change', event => {
        runPieControlOwner(event, 'pie-stats-reference-change', session => {
          commitPieScientificSettings(session,{referenceColumn:Number.parseInt(referenceSelect.value,10)},'pie-stats-reference-change');
        });
      });
      appendRow(leftColumn, 'Reference condition', referenceSelect);
    }else if(stats.scope === 'custom'){
      const customWrap = document.createElement('div');
      customWrap.className = 'stats-conditions-section';
      const title = document.createElement('div');
      title.className = 'stats-conditions-title';
      title.textContent = 'Custom pairs';
      customWrap.appendChild(title);
      const pairList = document.createElement('div');
      pairList.className = 'stats-conditions-checkboxes';
      const selected = Array.from(stats.selectedCols).sort((a, b) => a - b);
      Array.from(stats.customPairs).forEach(key => {
        const pair = parsePiePairKey(key);
        if(!pair || (stats.selectedCols.has(pair.a) && stats.selectedCols.has(pair.b))) return;
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = true;
        input.dataset.undoIgnore='1';
        input.dataset.sessionIgnoreDirty='1';
        input.addEventListener('change', event => {
          runPieControlOwner(event, 'pie-stats-custom-pair-remove', session => {
            commitPieScientificSettings(session,{customPairs:session.state.stats.customPairs.filter(pair=>pair!==key)},'pie-stats-custom-pair-remove');
          });
        });
        label.append(input, `Unavailable comparison (columns ${pair.a + 1} and ${pair.b + 1})`);
        pairList.appendChild(label);
      });
      for(let i = 0; i < selected.length; i += 1){
        for(let j = i + 1; j < selected.length; j += 1){
          const a = selected[i];
          const b = selected[j];
          const key = normalizePiePairKey(a, b);
          if(!key){
            continue;
          }
          const aLabel = findPieColumn(dataModel, a)?.label || `Column ${a + 1}`;
          const bLabel = findPieColumn(dataModel, b)?.label || `Column ${b + 1}`;
          const item = document.createElement('div');
          item.className = 'stats-conditions-item';
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.id = `pieCustomPair${a}_${b}`;
          input.checked = stats.customPairs.has(key);
          input.dataset.undoIgnore='1';
          input.dataset.sessionIgnoreDirty='1';
          input.addEventListener('change', event => {
            runPieControlOwner(event, 'pie-stats-custom-pair-toggle', session => {
              const pairs=new Set(session.state.stats.customPairs);
              if(input.checked){
                pairs.add(key);
              }else{
                pairs.delete(key);
              }
              commitPieScientificSettings(session,{customPairs:Array.from(pairs)},'pie-stats-custom-pair-toggle');
            });
          });
          const label = document.createElement('label');
          label.setAttribute('for', input.id);
          label.textContent = `${aLabel} vs ${bLabel}`;
          item.appendChild(input);
          item.appendChild(label);
          pairList.appendChild(item);
        }
      }
      if(!pairList.childNodes.length){
        const empty = document.createElement('div');
        empty.className = 'stats-table-message';
        empty.textContent = 'Select at least two conditions to define custom pairs.';
        pairList.appendChild(empty);
      }
      customWrap.appendChild(pairList);
      leftColumn.appendChild(customWrap);
    }

    const correctionSelect = document.createElement('select');
    correctionSelect.id = 'pieStatsCorrection';
    const correctionOptions = getPieCorrectionOptions();
    correctionOptions.forEach(optionMeta => {
      const option = document.createElement('option');
      option.value = optionMeta.value;
      option.textContent = optionMeta.label;
      option.selected = optionMeta.value === stats.correction;
      correctionSelect.appendChild(option);
    });
    correctionSelect.disabled = stats.scope === 'gof' || estimatePieStatsComparisonCount() <= 1;
    correctionSelect.title = correctionSelect.disabled
      ? (stats.scope === 'gof' ? 'Multiplicity correction applies to pairwise comparisons.' : 'One comparison does not require multiplicity correction.')
      : '';
    correctionSelect.addEventListener('change', event => {
      runPieControlOwner(event, 'pie-stats-correction-change', session => {
        commitPieScientificSettings(session,{correction:correctionSelect.value},'pie-stats-correction-change');
      });
    });
    appendRow(rightColumn, correctionSelect.disabled ? 'Saved multiplicity preference' : 'Multiplicity control', correctionSelect);

    const advanced = document.createElement('details');
    advanced.className = 'box-stats-advanced';
    advanced.open = !!stats.advancedOpen;
    const summary = document.createElement('summary');
    summary.textContent = 'Advanced parameters';
    advanced.addEventListener('toggle', event => {
      if(ownerSession?.tabId && !isPieSessionActive(ownerSession)){
        return;
      }
      // Ignore a queued toggle from a control tree that has since been rebuilt.
      const currentAdvanced = getPieNodeById('pieStatsControls', ownerSession?.tabId || null)
        ?.querySelector?.('details.box-stats-advanced') || null;
      if(currentAdvanced !== event.currentTarget){
        return;
      }
      if(getPieStatsConfig().advancedOpen === event.currentTarget.open) return;
      getPieStatsConfig().advancedOpen = event.currentTarget.open;
      rememberPieStatsState('advanced-toggle', { syncControls: false, session: ownerSession });
    });
    advanced.appendChild(summary);
    const advancedBody = document.createElement('div');
    advancedBody.className = 'box-stats-advanced__body';

    const sparseRow = document.createElement('div');
    sparseRow.className = 'box-stats-options__row';
    const sparseLabel = document.createElement('label');
    sparseLabel.className = 'stats-analysis-field-label';
    sparseLabel.textContent = 'Sparse threshold';
    sparseLabel.style.minWidth = '140px';
    const sparseInput = document.createElement('input');
    sparseInput.type = 'number';
    sparseInput.min = '1';
    sparseInput.max = '100';
    sparseInput.step = '1';
    sparseInput.dataset.undoIgnore='1';
    sparseInput.dataset.sessionIgnoreDirty='1';
    sparseInput.value = String(stats.sparseThreshold);
    sparseInput.style.width = '180px';
    sparseInput.addEventListener('change', event => {
      runPieControlOwner(event, 'pie-stats-sparse-threshold-change', session => {
        commitPieScientificSettings(session,{sparseThreshold:sparseInput.value},'pie-stats-sparse-threshold-change');
      });
    });
    sparseRow.appendChild(sparseLabel);
    sparseRow.appendChild(sparseInput);
    advancedBody.appendChild(sparseRow);

    const yatesRow = document.createElement('div');
    yatesRow.className = 'box-stats-options__row';
    const yatesLabel = document.createElement('label');
    yatesLabel.className = 'stats-analysis-field-label';
    yatesLabel.textContent = 'Use Yates (2x2)';
    const yatesInput = document.createElement('input');
    yatesInput.type = 'checkbox';
    yatesInput.dataset.undoIgnore='1';
    yatesInput.dataset.sessionIgnoreDirty='1';
    yatesInput.checked = !!stats.yatesCorrection;
    yatesInput.addEventListener('change', event => {
      runPieControlOwner(event, 'pie-stats-yates-change', session => {
        commitPieScientificSettings(session,{yatesCorrection:!!yatesInput.checked},'pie-stats-yates-change');
      });
    });
    yatesRow.appendChild(yatesLabel);
    yatesRow.appendChild(yatesInput);
    advancedBody.appendChild(yatesRow);
    advanced.appendChild(advancedBody);
    optionWrap.appendChild(advanced);

    controls.appendChild(optionWrap);
    updatePieStatsCorrectionSummary(estimatePieStatsComparisonCount());
    ensurePieStatsInferenceControls();
  }

  function resolvePieStatsOwnerContext(session = null){
    const owner = ensurePieSessionOwnershipShape(session || getActivePieSessionForState());
    const canUseLiveProjection = !owner || isPieSessionActive(owner);
    const root = owner?.root || null;
    const belongsToOwner = node => !!node && (!root || node === root || root.contains?.(node));
    let target = null;
    if(canUseLiveProjection){
      const ownedRef = owner?.refs?.statsResults || null;
      if(belongsToOwner(ownedRef)){
        target = ownedRef;
      }else{
        const resolved = getPieNodeById('pieStatsResults', owner?.tabId || null);
        target = belongsToOwner(resolved) ? resolved : null;
      }
    }
    return { owner, canUseLiveProjection, target };
  }

  function exportPieStatsConfig(session = null){
    const context = resolvePieStatsOwnerContext(session);
    const ownerSettings = normalizePieStatsSettings(context.owner?.state?.stats || {});
    const stats = context.canUseLiveProjection ? getPieStatsConfig() : ownerSettings;
    const previousPanel = normalizePieStatsPanelModel(context.owner?.results?.statsPanelModel || {});
    let panelModel = stats.lastRunSignature ? previousPanel : normalizePieStatsPanelModel({});
    // A diagnostic message is not a computed statistics result. Only a
    // completed calculation may publish a result model into owner state.
    if(stats.lastRunSignature && context.target && Shared.statsReporting && typeof Shared.statsReporting.capturePanelModel === 'function'){
      const captured = normalizePieStatsPanelModel(Shared.statsReporting.capturePanelModel(context.target) || {});
      if(pieStatsPanelModelHasContent(captured)){
        panelModel = captured;
      }
    }
    const settings = normalizePieStatsSettings(stats);
    // Export clones the canonical advisor into the archive, never back into
    // the live owner: rendered controls still hold that owner's objects.
    const advisor = context.owner ? context.owner.advisor : stats.advisor;
    const exported = composePieStatsConfig(settings, advisor, panelModel);
    if(context.owner){
      context.owner.state.stats = settings;
      context.owner.results = createDefaultPieResultsState({
        ...context.owner.results,
        statsDataModel: context.owner.results?.statsDataModel || null,
        statsPanelModel: panelModel,
        statsSummaryTabIdCounter: context.owner.results?.statsSummaryTabIdCounter || 0
      });
      context.owner.updatedAt = Date.now();
      if(context.canUseLiveProjection){
        const liveStats = getPieStatsConfig();
        liveStats.advisor = context.owner.advisor;
      }
    }
    return exported;
  }

  function applyPieStatsConfig(config, session = null){
    const context = resolvePieStatsOwnerContext(session);
    const input = config && typeof config === 'object' ? config : {};
    const settings = normalizePieStatsSettings(input);
    const advisor = normalizePieAdvisorState(input.advisor || {});
    const panelModel = normalizePieStatsPanelModel(input);
    if(context.owner){
      context.owner.state.stats = settings;
      context.owner.advisor = advisor;
      context.owner.results = createDefaultPieResultsState({
        ...context.owner.results,
        statsPanelModel: panelModel
      });
      context.owner.updatedAt = Date.now();
    }
    if(context.owner && !context.canUseLiveProjection){
      return false;
    }
    const stats = getPieStatsConfig();
    stats.scope = settings.scope;
    stats.test = settings.test;
    stats.correction = settings.correction;
    stats.sparseThreshold = settings.sparseThreshold;
    stats.yatesCorrection = settings.yatesCorrection;
    stats.referenceColumn = settings.referenceColumn;
    stats.valueColumn = settings.valueColumn;
    stats.expectedColumn = settings.expectedColumn;
    stats.advancedOpen = settings.advancedOpen;
    stats.resultsTab = settings.resultsTab;
    stats.requestedSelectedCols = new Set(settings.selectedCols);
    stats.selectionInitialized = settings.selectionInitialized;
    stats.selectedCols = new Set(settings.selectedCols);
    stats.customPairs = new Set(settings.customPairs);
    stats.advisor = context.owner ? context.owner.advisor : advisor;
    stats.contextSignature = settings.contextSignature;
    stats.lastRunSignature = settings.lastRunSignature;
    stats.controlsSignature = null;
    let restoredResults = false;
    const out = context.target;
    if(out){
      if(pieStatsPanelModelHasContent(panelModel)){
        if(Shared.statsReporting && typeof Shared.statsReporting.restorePanelModel === 'function'){
          Shared.statsReporting.restorePanelModel(out, panelModel, {
            ensureReportHost: () => ensurePieStatsReportHost(out)
          });
        }else{
          out.textContent = '';
        }
        restoredResults = pieStatsPanelHasRenderedResults(context.owner);
      }else{
        clearPieStatsReportHost(out);
        out.innerHTML = '';
      }
    }
    stats.restorePending = (restoredResults || pieStatsPanelModelHasContent(panelModel)) && !!settings.lastRunSignature
      ? {
          contextSignature: settings.contextSignature,
          lastRunSignature: settings.lastRunSignature,
          hasResults: true,
          resultsModel: panelModel.resultsModel,
          reportModel: panelModel.reportModel
        }
      : null;
    return restoredResults;
  }

  function getDefaultPalette(){
    const owner = getPieProjectionSession({ reason: 'pie-palette' });
    return Shared.colorSchemes.resolveCategoricalPaletteForType('pie', {
      schemeId: owner?.state?.colorScheme || state.colorScheme
    });
  }

  const markFontEditable = (node, role, key) => {
    if (!node) { return; }
    if(state.resizeState?.active){
      return;
    }
    const payload = { role: role || null, key: key || role || null, text: node?.textContent || null };
    if (fontControls && typeof fontControls.markText === 'function') {
      fontControls.markText(node, { scopeId: 'pie', role, key });
    } else if (node.dataset) {
      node.dataset.fontEditable = '1';
      node.dataset.fontScope = 'pie';
      if (role) node.dataset.fontRole = role;
      if (key || role) node.dataset.fontKey = key || role;
    }
    if (!role || role.indexOf('Tick') === -1) {
      pieDebug('Debug: pie markFontEditable', payload); // Debug: font target tagging summary
    }
  };

  function normalizePositiveAngle(angle){
    let normalized = Number(angle);
    if(!Number.isFinite(normalized)){
      normalized = 0;
    }
    while(normalized < 0){
      normalized += TAU;
    }
    while(normalized >= TAU){
      normalized -= TAU;
    }
    return normalized;
  }

  function isPointInsideRadialSlice(pointX, pointY, slice){
    if(!slice){
      return false;
    }
    const dx = pointX - (Number(slice.cx) || 0);
    const dy = pointY - (Number(slice.cy) || 0);
    const radius = Math.sqrt(dx * dx + dy * dy);
    const innerRadius = Math.max(0, Number(slice.innerRadius) || 0);
    const outerRadius = Math.max(innerRadius, Number(slice.outerRadius) || 0);
    if(radius < innerRadius - 1e-6 || radius > outerRadius + 1e-6){
      return false;
    }
    const startAngle = Number(slice.startAngle) || 0;
    const endAngle = Number(slice.endAngle) || startAngle;
    const span = Math.max(0, endAngle - startAngle);
    if(span >= TAU - 1e-6){
      return true;
    }
    const pointAngle = normalizePositiveAngle(Math.atan2(dy, dx));
    const normalizedStart = normalizePositiveAngle(startAngle);
    const delta = normalizePositiveAngle(pointAngle - normalizedStart);
    return delta <= span + 1e-6;
  }

  function doesRadialPercentRectFit(slice, centerX, centerY, halfWidth, halfHeight){
    if(!slice){
      return false;
    }
    const points = [
      [centerX - halfWidth, centerY - halfHeight],
      [centerX + halfWidth, centerY - halfHeight],
      [centerX - halfWidth, centerY + halfHeight],
      [centerX + halfWidth, centerY + halfHeight],
      [centerX, centerY - halfHeight],
      [centerX, centerY + halfHeight],
      [centerX - halfWidth, centerY],
      [centerX + halfWidth, centerY],
      [centerX, centerY]
    ];
    return points.every(([pointX, pointY]) => isPointInsideRadialSlice(pointX, pointY, slice));
  }

  function findRadialPercentPlacementForScale(slice, labelMetrics, scale, options = {}){
    if(!slice || !labelMetrics || !(scale > 0)){
      return null;
    }
    const candidateCount = Math.max(5, Math.round(Number(options.candidateCount) || 25));
    const preferredRadius = Number.isFinite(slice.preferredRadius)
      ? slice.preferredRadius
      : ((Number(slice.innerRadius) || 0) + (Number(slice.outerRadius) || 0)) / 2;
    const placementPadding = Math.max(0.5, Number(labelMetrics.padding) || 0.5);
    const minRadius = Math.max((Number(slice.innerRadius) || 0) + placementPadding, 0);
    const maxRadius = Math.max(minRadius, (Number(slice.outerRadius) || 0) - placementPadding);
    const halfWidth = Math.max(0.5, ((Number(labelMetrics.baseWidth) || 0) * scale) / 2 + placementPadding);
    const halfHeight = Math.max(0.5, ((Number(labelMetrics.baseHeight) || 0) * scale) / 2 + placementPadding);
    const midAngle = (Number(slice.startAngle) + Number(slice.endAngle)) / 2;
    const radii = [];
    const pushRadius = value => {
      const numeric = Number(value);
      if(!Number.isFinite(numeric)){
        return;
      }
      const clamped = Math.max(minRadius, Math.min(maxRadius, numeric));
      if(!radii.some(candidate => Math.abs(candidate - clamped) < 0.25)){
        radii.push(clamped);
      }
    };
    pushRadius(preferredRadius);
    for(let index = 0; index < candidateCount; index += 1){
      const ratio = candidateCount === 1 ? 0.5 : (index / (candidateCount - 1));
      pushRadius(minRadius + (maxRadius - minRadius) * ratio);
    }
    radii.sort((a, b) => Math.abs(a - preferredRadius) - Math.abs(b - preferredRadius));
    for(let index = 0; index < radii.length; index += 1){
      const radius = radii[index];
      const centerX = (Number(slice.cx) || 0) + radius * Math.cos(midAngle);
      const centerY = (Number(slice.cy) || 0) + radius * Math.sin(midAngle);
      if(doesRadialPercentRectFit(slice, centerX, centerY, halfWidth, halfHeight)){
        return { x: centerX, y: centerY, radius };
      }
    }
    return null;
  }

  function computeRadialPercentLabelLayout(options = {}){
    const slices = Array.isArray(options.slices) ? options.slices : [];
    const baseFontSize = Math.max(1, Number(options.baseFontSize) || DEFAULT_PIE_FONT_SIZE_PT);
    const fontScale = Math.max(0.1, Number(options.fontScale) || 1);
    const labelPadding = Math.max(0.75, fontScale);
    const fontSpec = chartStyle.makeFont(baseFontSize);
    const measuredSlices = slices.map(slice => {
      const text = slice?.text != null ? String(slice.text) : '';
      const labelMetrics = {
        baseWidth: chartStyle.measureText(text, fontSpec),
        baseHeight: baseFontSize * 0.9,
        padding: labelPadding
      };
      let low = 0;
      let high = 1;
      let bestScale = 0;
      let bestPlacement = null;
      for(let iteration = 0; iteration < 16; iteration += 1){
        const midScale = (low + high) / 2;
        const placement = findRadialPercentPlacementForScale(slice, labelMetrics, midScale);
        if(placement){
          bestScale = midScale;
          bestPlacement = placement;
          low = midScale;
        }else{
          high = midScale;
        }
      }
      return {
        ...slice,
        text,
        labelMetrics,
        maxScale: bestScale,
        bestPlacement
      };
    });
    const commonScale = measuredSlices.length
      ? Math.max(0.01, Math.min(1, ...measuredSlices.map(slice => slice.maxScale)))
      : 1;
    const fontSize = Math.max(1, baseFontSize * commonScale);
    const placements = measuredSlices.map(slice => {
      const placement = findRadialPercentPlacementForScale(slice, slice.labelMetrics, commonScale, {
        candidateCount: 31
      }) || slice.bestPlacement;
      if(!placement){
        return null;
      }
      return {
        ...slice,
        x: placement.x,
        y: placement.y,
        radius: placement.radius
      };
    }).filter(Boolean);
    if(pieDebugEnabled()){
      pieDebug('Debug: pie radial percentage font auto-fit', {
        baseFontSize,
        appliedFontSize: fontSize,
        commonScale,
        sliceCount: measuredSlices.length,
        minSliceScale: measuredSlices.length ? Math.min(...measuredSlices.map(slice => slice.maxScale)) : 1
      });
    }
    return {
      fontSize,
      scale: commonScale,
      placements
    };
  }

  function initHot(){
    pieDebug('Debug: pie initHot using shared factory', { hasFactory: typeof Shared.hot?.createStandardTable === 'function' });
    if(typeof Shared.hot?.createStandardTable !== 'function'){
      console.error('pie initHot missing Shared.hot.createStandardTable');
      return;
    }
    const data = seedPieDefaultHeaderRow(Shared.createEmptyData(PIE_DEFAULT_ROWS, PIE_DEFAULT_COLS));
    let pieScheduleProxyCount = 0;
    const schedulePieDrawProxy = () => {
      pieScheduleProxyCount += 1;
      if(pieScheduleProxyCount <= 5){
        pieDebug('Debug: pie scheduleDraw proxy invoked', { count: pieScheduleProxyCount }); // Debug: table change trigger
        if(pieScheduleProxyCount === 5){
          pieDebug('Debug: pie scheduleDraw proxy suppressing further logs'); // Debug: proxy log suppression notice
        }
      }
      if(!state.applyingPayload){
        requestPieStatsContextRefresh('table-edit');
      }else if(pieDebugEnabled()){
        pieDebug('Debug: pie table-edit stats refresh skipped during payload apply');
      }
      scheduleActivePieDraw({ reason: 'pie-table-edit', renderImpact: 'analysis' });
      capturePieSessionStateFromActive(getPieProjectionSession({ reason: 'pie-projection-mutation' }), {
        reason: 'table-edit',
        captureStats: false
      });
    };

    const createPieTable = (container) => Shared.hot.createStandardTable(container, { rows: PIE_DEFAULT_ROWS, cols: PIE_DEFAULT_COLS }, schedulePieDrawProxy, {
      debugLabel: 'pie',
      ariaLabel: 'Pie chart input data table',
      data,
      firstRowClassName: 'hot-header-row htCenter',
      pinFirstRow: true,
      scheduleOnLoadData: true,
      hotOptions: {
        stretchH: 'all',
        minSpareRows: 10,
        afterChange(changes, source){
          if(changes){
            pieDebug('pie afterChange', { count: changes.length, source });
          }
        },
        afterUndo(){
          pieDebug('pie undo');
        },
        afterRedo(){
          pieDebug('pie redo');
        }
      }
    });
    const ensurePieHotForActiveTab = () => {
      const wrapper = getPieNodeById('pieHotWrapper');
      const baseContainer = getPieNodeById('pieHot');
      const tableTabId = Shared.hot?.resolveTableTabId?.({
        type: 'pie',
        component: pie,
        wrapper,
        container: baseContainer,
        reason: 'pie-ensure-hot'
      }) || null;
      if(typeof Shared.hot?.ensureTableForTab !== 'function' || !wrapper || !baseContainer){
        if(!state.hot){
          state.hot = createPieTable(baseContainer);
        }
        if(state.hot){
          state.hot.__pieHostContainer = baseContainer;
          state.hot.__pieTabId = tableTabId;
        }
        ensurePieDefaultHeaderRow(state.hot);
        return state.hot;
      }
      const entry = Shared.hot.ensureTableForTab({
        type: 'pie',
        tabId: tableTabId,
        wrapper,
        container: baseContainer,
        createInstance: createPieTable
      });
      if(entry?.instance){
        state.hot = entry.instance;
      }
      if(state.hot){
        state.hot.__pieHostContainer = entry?.container || baseContainer;
        state.hot.__pieTabId = entry?.tabId || tableTabId;
      }
      ensurePieDataViewsForHot(state.hot, {
        wrapper,
        container: entry?.container || baseContainer
      });
      syncPieActiveDataViewFromHot(state.hot, 'ensure-active-tab');
      ensurePieDefaultHeaderRow(state.hot);
      return state.hot;
    };
    state.hot = ensurePieHotForActiveTab();
    state.ensureHotForActiveTab = ensurePieHotForActiveTab;
    ensurePieDataViewsForHot(state.hot, {
      wrapper: getPieNodeById('pieHotWrapper'),
      container: state.hot?.__pieHostContainer || getPieNodeById('pieHot')
    });
    syncPieSessionManagersFromActive();
    syncPieSessionRefsFromActive();
  }

  function ensurePieDataViewsForHot(hotInstance, options = {}){
    const ownerSession = getPieSessionForHot(hotInstance, { reason: 'pie-dataviews-owner' }, { create: true })
      || getActivePieSessionForState();
    const ownerTabId = ownerSession?.tabId || getPieHotOwnerTabId(hotInstance) || getPieProjectionTabId() || null;
    const hostWrapper = options.wrapper || getPieNodeById('pieHotWrapper');
    const hostContainer = options.container || hotInstance?.__pieHostContainer || getPieNodeById('pieHot');
    const manager = Shared.componentLifecycle?.ensureOwnedDataViewsManager?.({
      hotInstance,
      componentKey: 'pie',
      managerField: '__pieDataViewsManager',
      ownerTabId,
      hostContainerField: '__pieHostContainer',
      wrapper: hostWrapper,
      container: hostContainer,
      createOptions: {
        componentKey: 'pie',
        maxViews: PIE_DATA_VIEW_MAX,
        initialData: Shared.hot.readDataViewsInputMatrix(hotInstance),
        onActiveViewChanged(view, meta){
          if(!view || !hotInstance || typeof hotInstance.loadData !== 'function'){
            return;
          }
          Shared.dataViews.applyViewToTable(hotInstance, view, {
            loadOptions: { source: 'pie-data-view-switch' },
            exclusionSource: 'pie-data-view-switch',
            filterReason: 'pie-data-view-switch'
          });
          const session = getPieSessionForHot(hotInstance, { reason: 'pie-dataview-switch' }, { create: false })
            || ownerSession
            || getActivePieSessionForState();
          if(session){
            session.managers.hot = hotInstance;
            const currentManager = hotInstance.__pieDataViewsManager || null;
            session.managers.dataViews = pieDataViewsManagerBelongsToSession(currentManager, session) ? currentManager : session.managers.dataViews || null;
            session.updatedAt = Date.now();
          }
          if(isPieSessionActive(session)){
            requestPieStatsContextRefresh('data-view-switch');
            schedulePieDrawForSession(session, {
              reason: 'data-view-switch',
              renderImpact: 'structural',
              userInitiated: String(meta?.reason || '').trim().toLowerCase() === 'tab-click'
            });
            capturePieSessionStateFromActive(session, {
              reason: 'data-view-switch',
              captureStats: false
            });
          }
        },
        onInteraction(){
          if(isPieSessionActive(getPieSessionForHot(hotInstance, { reason: 'pie-dataview-interaction' }, { create: false }))){
            Shared.workspaceToolbar?.activateSection?.('pie', 'Data');
          }
        }
      },
      onCreated(){
        pieDebug('Debug: pie data views manager created');
      }
    });
    if(!manager){
      return null;
    }
    const currentOwnerSession = getPieSessionForHot(hotInstance, { reason: 'pie-dataviews-owner-refresh' }, { create: true })
      || ownerSession;
    if(currentOwnerSession){
      currentOwnerSession.managers.hot = hotInstance;
      currentOwnerSession.managers.dataViews = pieDataViewsManagerBelongsToSession(manager, currentOwnerSession) ? manager : currentOwnerSession.managers.dataViews || null;
      currentOwnerSession.updatedAt = Date.now();
    }
    if(isPieSessionActive(currentOwnerSession)){
      syncPieSessionManagersFromActive(currentOwnerSession);
    }
    return manager;
  }

  function syncPieActiveDataViewFromHot(hotInstance, reason){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function'){
      return;
    }
    const ownerSession = getPieSessionForHot(hot, { reason: 'pie-active-dataview-sync' }, { create: false, fallbackActive: false });
    if(ownerSession && !isPieSessionActive(ownerSession)){
      pieDebug('Debug: pie active DataView sync skipped for inactive HOT owner', {
        ownerTabId: ownerSession.tabId || null,
        activeTabId: getPieProjectionTabId() || null,
        reason: reason || null
      });
      return;
    }
    Shared.componentLifecycle?.refreshOwnedDataViewsManagerFromHot?.({
      hotInstance: hot,
      componentKey: 'pie',
      managerField: '__pieDataViewsManager',
      session: ownerSession,
      belongsToSession: pieDataViewsManagerBelongsToSession,
      reason
    });
  }

  function appendPiePerimeter(parent,shape,geometry,paint){
    if(!paint.enabled || !(paint.width>0)) return;
    const perimeter=parent.ownerDocument.createElementNS(NS,shape);
    for(const [key,value] of Object.entries(geometry)) perimeter.setAttribute(key,String(value));
    perimeter.setAttribute('fill','none');
    perimeter.setAttribute('stroke',paint.color);
    perimeter.setAttribute('stroke-width',String(paint.width));
    perimeter.setAttribute('data-pie-outer-border','true');
    perimeter.setAttribute('pointer-events','none');
    parent.appendChild(perimeter);
  }

  function formatPieTotalLabel(total){
    return 'Total='+total;
  }

  function editPieTotalVisibility(owner, visible){
    if(!owner?.tabId || getPieSession(owner.tabId, {}, {create:false}) !== owner) return;
    const previous = owner.state.controls.showTotal === true;
    if(previous === visible) return;
    const reason = 'pie-total-visibility';
    const apply = value => {
      if(getPieSession(owner.tabId, {}, {create:false}) !== owner) return false;
      owner.state.controls = normalizePieRuntimeControls({...owner.state.controls, showTotal:value});
      if(isPieSessionActive(owner)){
        state.controls = normalizePieRuntimeControls(owner.state.controls);
        const input = getPieNodeById('pieShowTotal', owner.tabId);
        if(input) input.checked = value;
      }
      if(!Shared.componentLifecycle.persistOwnedUserState('pie',owner,{reason,payloadPatch:{config:{showTotal:value}}})) return false;
      schedulePieDrawForSession(owner,{reason,tabId:owner.tabId,renderImpact:'layout'});
      return true;
    };
    if(apply(visible)) pieUndoManager?.recordStateChange({
      label:'Show total',scope:'pieGraphPanel',tabId:owner.tabId,from:previous,to:visible,apply
    });
  }

  function initControls(){
    const pieShowPercents=getPieNodeById('pieShowPercents');
    getPieNodeById('pieShowTotal')?.addEventListener('change',event=>{
      runPieControlOwner(event,'pie-total-visibility',owner=>editPieTotalVisibility(owner,event.target.checked));
    });
    const pieStartAngle=getPieNodeById('pieStartAngle');
    const pieFontSize=getPieNodeById('pieFontSize');
    const pieFontSizeVal=getPieNodeById('pieFontSizeVal');
    const pieChartType=getPieNodeById('pieChartType');
    const pieStackOrder=getPieNodeById('pieStackOrder');
    pieShowLegendInput = getPieNodeById('pieShowLegend');
    const pieShowStatsSummary = getPieNodeById('pieShowStatsSummary');
    const pieBorderColor=getPieNodeById('pieBorderColor');
    const pieBorderWidth=getPieNodeById('pieBorderWidth');
    const pieShowFrame = getPieNodeById('pieShowFrame');
    const pieAutoSizeTargets=[pieChartType];
    pieAutoSizeTargets.filter(Boolean).forEach(select=>{
      attachPieSelectAutoSize(select, 'pie');
    });
    if(pieFontSize && !Number.isFinite(Number(pieFontSize.value))){
      pieFontSize.value = String(DEFAULT_PIE_FONT_SIZE_PT);
    }
    if(pieFontSize?.dataset){
      pieFontSize.dataset.fontBasePt = String(pieFontSize.value);
      pieDebug('Debug: pie font size base initialized',{ value: pieFontSize.value }); // Debug: initial base size
    }
    chartStyle.renderFontSizeLabel({ element: pieFontSizeVal, pt: Number(pieFontSize.value), input: pieFontSize, manual: true });

    [pieShowPercents, pieStartAngle, pieFontSize, pieChartType, pieStackOrder].filter(Boolean).forEach(el => {
      el.addEventListener('input', event => {
        const reason = el?.id ? `${el.id}-change` : 'pie-config-change';
        runPieControlOwner(event, reason, session => {
          pieDebug('pie config changed', el.id, el.value);
          if(el === pieFontSize){
            if(pieFontSize.dataset){
              pieFontSize.dataset.fontBasePt = String(pieFontSize.value);
              pieDebug('Debug: pie font size input manual set',{ value: pieFontSize.value }); // Debug: manual slider update
            }
            chartStyle.renderFontSizeLabel({ element: pieFontSizeVal, pt: Number(pieFontSize.value), input: pieFontSize, manual: true });
          }
          if(el === pieChartType){
            const previousChartType = normalizePieRuntimeControls({
              chartType: state.controls?.chartType || 'pie'
            }).chartType;
            const nextChartType = normalizePieRuntimeControls({
              chartType: pieChartType.value
            }).chartType;
            if(previousChartType === 'stacked' && nextChartType !== 'stacked'){
              const lockRatioCheckbox = getPieLockRatioCheckbox();
              if(lockRatioCheckbox && !lockRatioCheckbox.disabled){
                setPieLockRatioEnforcePrevious(!!lockRatioCheckbox.checked);
              }
            }
            syncPieAspectControls('chart-type-change');
            syncPieChartTypeControlVisibility();
          }
          syncPieRuntimeControlsFromDom(session);
          capturePieSessionStateFromActive(session, { reason, captureStats: false });
          Shared.componentLifecycle?.persistOwnedUserState?.('pie', session, { reason });
          const drawOptions = el === pieChartType
            ? Shared.componentLifecycle.createStructuralDrawOptions('pie-chart-type-change', { tabId: session?.tabId || undefined })
            : { tabId: session?.tabId || undefined, renderImpact: 'layout' };
          schedulePieViewRefresh(reason, drawOptions);
        });
      });
    });

    if(pieShowLegendInput){
      const legendHost=pieShowLegendInput.closest('label');
      if(legendHost){
        pieLegendControl=legendHost;
        ensurePieLegendControlPlacement();
      }
      pieShowLegendInput.addEventListener('change', event => {
        runPieControlOwner(event, 'legend-toggle', session => {
          pieDebug('Debug: pie showLegend change',{checked:pieShowLegendInput.checked});
          ensurePieLegendControlPlacement();
          syncPieRuntimeControlsFromDom(session);
          capturePieSessionStateFromActive(session, { reason: 'pie-legend-toggle', captureStats: false });
          Shared.componentLifecycle?.persistOwnedUserState?.('pie', session, { reason: 'pie-legend-toggle' });
          schedulePieViewRefresh('legend-toggle', { tabId: session?.tabId || undefined, userInitiated: true, renderImpact: 'layout' });
        });
      });
    }

    if(pieShowStatsSummary){
      pieShowStatsSummary.addEventListener('change', event => {
        runPieControlOwner(event, 'stats-summary-toggle', session => {
          syncPieRuntimeControlsFromDom(session);
          schedulePieViewRefresh('stats-summary-toggle', { tabId: session?.tabId || undefined, renderImpact: 'layout' });
        });
      });
    }

    const pieAxisPresentationHost = getPieAxisPresentationHost();
    Shared.cartesianAxisPresentationControls.mount(pieAxisPresentationHost);
    Shared.cartesianAxisPresentationControls.getInputs(pieAxisPresentationHost).forEach(input => {
      input.dataset.undoIgnore = '1';
      input.dataset.sessionIgnoreDirty = '1';
      input.addEventListener('change', event => {
        runPieControlOwner(event, 'cartesian-axis-presentation', session => {
          if(!session?.state) return;
          Shared.styleUndo.commitOwnerCartesianAxisPresentation({
            owner: session, host: pieAxisPresentationHost,
            readControls: () => session.state.controls,
            isLive: () => pieSessionsByTabId.get(session.tabId) === session,
            isActive: () => isPieSessionActive(session),
            writeControls(axisPresentation2d, showFrame){
              session.state.controls = normalizePieRuntimeControls({ ...session.state.controls, axisPresentation2d, showFrame });
              session.updatedAt = Date.now();
              if(isPieSessionActive(session)) state.controls = session.state.controls;
            },
            frameControl: () => getPieNodeById('pieShowFrame'),
            projectOptions: () => ({visible: session.state.controls.chartType === 'stacked', numericX: false}),
            redraw: options => schedulePieDrawForSession(session, options)
          });
        });
      });
    });
    if(pieShowFrame){
      pieShowFrame.addEventListener('change', event => {
        runPieControlOwner(event, 'frame-toggle', session => {
          pieDebug('Debug: pie showFrame change',{checked:pieShowFrame.checked});
          syncPieRuntimeControlsFromDom(session);
          schedulePieViewRefresh('frame-toggle', { tabId: session?.tabId || undefined, renderImpact: 'paint' });
        });
      });
    }

    if(pieBorderColor){
      pieBorderColor.addEventListener('input', event => {
        runPieControlOwner(event, 'border-color-change', session => {
          pieDebug('Debug: pie border color change',{value: pieBorderColor.value});
          syncPieRuntimeControlsFromDom(session);
          capturePieSessionStateFromActive(session, { reason: 'border-color-change', captureStatsPanel: false });
          if(!projectPieTraceBorderStyle(session)){
            schedulePieViewRefresh('border-color-change', { tabId: session?.tabId || undefined, renderImpact: 'paint' });
          }
        });
      });
    }

    if(pieBorderWidth){
      pieBorderWidth.addEventListener('input', event => {
        runPieControlOwner(event, 'border-width-change', session => {
          pieDebug('Debug: pie border width change',{value: pieBorderWidth.value});
          syncPieRuntimeControlsFromDom(session);
          capturePieSessionStateFromActive(session, { reason: 'border-width-change', captureStatsPanel: false });
          if(!projectPieTraceBorderStyle(session)){
            schedulePieViewRefresh('border-width-change', { tabId: session?.tabId || undefined, renderImpact: 'layout' });
          }
        });
      });
    }
    syncPieChartTypeControlVisibility();

    const pieComputeStatsButton = getPieNodeById('pieComputeStats');
    if(pieComputeStatsButton){
      pieComputeStatsButton.addEventListener('click',handlePieStatsComputeClick);
    }
    clearPieStatsOutputs('Statistics will appear after calculation.');
    setPieStatsStatus('');
    updatePieStatsButtonState({ disabled: true });

    const loadExampleData = event => {
      runPieControlOwner(event, 'pie-example-load', session => {
        const activeHot = session?.managers?.hot || state.ensureHotForActiveTab?.() || state.hot;
        const exampleRecord = Shared.exampleDatasets?.get?.('pie');
        const example = exampleRecord?.data;
        if(!Array.isArray(example)){
          console.warn('pie example load skipped: biomedical example registry unavailable');
          return;
        }
        state.statsConfig = createDefaultPieStatsConfig();
        state.statsConfig.scope = sanitizePieStatsScope(exampleRecord?.meta?.preferredStatsScope);
        activeHot?.loadData?.(example, {
          source: 'example-load',
          recordUndo: true,
          undoLabel: 'table:pie:example-load'
        });
        Shared.exampleDatasets?.applyNotesState?.(notesState, exampleRecord);
        pieDebug('biomedical pie comparison example loaded', { categories: example.length - 1 });
        capturePieSessionStateFromActive(session, { reason: 'pie-example-load', captureStats: false });
        Shared.colorSchemes?.applyToActiveTab?.('pie', Shared.colorSchemes?.getDefaultSchemeId?.('pie') || 'normal');
        schedulePieDrawForSession(session, { reason: 'pie-example-load', renderImpact: 'structural', tabId: session?.tabId || undefined });
      });
    };
    getPieNodeById('pieLoadExample').addEventListener('click', loadExampleData);
    const pieImportBtn=getPieNodeById('pieImport');
    const pieFileInput=getPieNodeById('pieFile');
    const openImportPicker = () => {
      if(!pieFileInput || typeof pieFileInput.click !== 'function'){
        return false;
      }
      pieFileInput.value = '';
      pieFileInput.click();
      return true;
    };
    pie.__desktopCommandActions = {
      loadExampleData: () => {
        loadExampleData(null);
        return { status: 'handled' };
      },
      importData: () => openImportPicker()
        ? { status: 'sent' }
        : { status: 'skipped', reason: 'component-command-unavailable' }
    };
    bindPieControlHandler(pieImportBtn, 'click', 'import-table', openImportPicker);
    bindPieControlHandler(pieFileInput, 'change', 'import-file', async (_event, ownerSession)=>{
      const tableImport = Shared.tableImport;
      if(!tableImport || typeof tableImport.openFile !== 'function'){
        console.warn('pie import skipped: Shared.tableImport.openFile unavailable');
        return;
      }
      const fileName = pieFileInput.files?.[0]?.name || '';
      pieDebug('Debug: pie import start',{fileName}); // Debug: import start trace
      try{
        const applyPiePrismStyle = (style, meta = {}) => {
          if(!style || typeof style !== 'object'){
            return;
          }
          const styleOwner = (meta.tabId
            ? getPieSession(meta.tabId, { tabId: meta.tabId, reason: 'pie-prism-style-owner' }, { create: false })
            : null) || ownerSession || getPieProjectionSession({ reason: 'pie-projection-mutation' });
          const ownerActive = isPieSessionActive(styleOwner);
          const prismAxisStyle = tableImport.resolvePrismAxisStyle(style);
          if(style.graphType === 'stacked'){
            mutateAxisSettingsForOwner(styleOwner, 'pie-prism-minor-ticks', settings => {
              Shared.prismSemanticProjection.projectMinorTickSettings(settings.y, prismAxisStyle.minorTicks?.y);
              if(prismAxisStyle.tickIntervals?.y != null) settings.y.tickInterval = prismAxisStyle.tickIntervals.y;
            });
          }
          if(['pie', 'donut', 'stacked'].includes(style.graphType) && styleOwner?.state){
            styleOwner.state.controls = normalizePieRuntimeControls({
              ...styleOwner.state.controls,
              chartType: style.graphType,
              ...(style.graphType === 'stacked' ? { ...prismAxisStyle.presentationControls, stackOrder: style.stackOrder,
                stackWidthFraction:style.pieStackWidthFraction } : {})
            });
            if(ownerActive){
              syncPieRuntimeControlsFromState(styleOwner.state.controls);
              syncPieAspectControls('prism-import');
              syncPieChartTypeControlVisibility();
            }
          }
          const prismStartAngle = resolvePrismPieStartAngle(style);
          const isPiePresentation = style.graphType === 'pie'
            || style.graphType === 'donut'
            || (style.graphType == null && prismStartAngle != null);
          if(isPiePresentation && prismStartAngle != null && styleOwner?.state){
            styleOwner.state.controls = normalizePieRuntimeControls({
              ...(styleOwner.state.controls || {}), startAngle: prismStartAngle
            });
            styleOwner.updatedAt = Date.now();
            if(ownerActive){
              syncPieRuntimeControlsFromState(styleOwner.state.controls);
            }
          }
          if(styleOwner?.state){
            // Slice fills are projected below into the ordinary category colors.
            // New imports do not manufacture unused presentation records.
            styleOwner.state.prismSlicePresentation = null;
            styleOwner.state.controls = normalizePieRuntimeControls({...styleOwner.state.controls,showTotal:style.pieTotalVisible === true});
            if(ownerActive) syncPieRuntimeControlsFromState(styleOwner.state.controls);
          }
          const title = style.title != null ? String(style.title).trim() : '';
          const fontFamily = style.fontFamily != null ? String(style.fontFamily).trim() : '';
          const fontColor = style.fontColor != null ? String(style.fontColor).trim() : '';
          const axisColor = style.axisColor != null ? String(style.axisColor).trim() : '';
          const fontSizeValue = Number(style.fontSize);
          if(Object.hasOwn(style, 'title')){
            patchPieVisualState(styleOwner, { titleText: title }, { reason: 'pie-prism-style-title' });
          }
          const pieFontInput = getPieNodeById('pieFontSize');
          const pieFontSizeVal = getPieNodeById('pieFontSizeVal');
          if(Number.isFinite(fontSizeValue) && fontSizeValue > 0 && styleOwner?.state){
            styleOwner.state.controls = normalizePieRuntimeControls({
              ...(styleOwner.state.controls || {}),
              fontSize: String(fontSizeValue)
            });
            styleOwner.updatedAt = Date.now();
            if(ownerActive && pieFontInput){
              pieFontInput.value = String(fontSizeValue);
              if(pieFontInput.dataset){
                pieFontInput.dataset.fontBasePt = String(fontSizeValue);
              }
              chartStyle.renderFontSizeLabel({ element: pieFontSizeVal, pt: fontSizeValue, input: pieFontInput, manual: true });
            }
          }
          if(axisColor){
            mutateAxisSettingsForOwner(styleOwner, 'pie-prism-axis-color', settings => { settings.color = axisColor; });
          }
          if(prismAxisStyle?.axisTargetPx && styleOwner?.state){
            const target=prismAxisStyle.axisTargetPx;
            if(style.graphType==='stacked'){
              const layout=Shared.cartesianLayout.resolveEditableFrameLayout(prismAxisStyle.graphFrame);
              mutateAxisSettingsForOwner(styleOwner,'pie-prism-axis-length-target',settings=>{
                settings.cartesianFrameLayout=layout;
                settings.prismAxisTargetPx=layout?normalizePieAxisLengthTarget(target):null;
              });
              styleOwner.state.prismRadialDiameterPx=null;
            }else{
              const diameter=Math.min(Number(target.x),Number(target.y));
              if(Number.isFinite(diameter)&&diameter>0) styleOwner.state.prismRadialDiameterPx=diameter;
            }
          }
          if(prismAxisStyle?.strokeWidth != null){
            mutateAxisSettingsForOwner(styleOwner, 'pie-prism-axis-thickness', settings => { settings.strokeWidth = prismAxisStyle.strokeWidth; });
          }
          Object.entries(prismAxisStyle?.tickLengths || {}).forEach(([axis, length]) => {
            if(axis === 'x' || axis === 'y'){
              mutateAxisSettingsForOwner(styleOwner, `pie-prism-${axis}-tick-length`, settings => { settings[axis].majorTickLength = length; });
            }
          });
          if(style.pieBorder?.outer && styleOwner?.state){
            const nextControls = { ...(styleOwner.state.controls || {}) };
            const colorValue = color => color?.opacity >= 1
              ? String(color.hex || '#000000')
              : `rgba(${(color?.rgba || [0, 0, 0, 255]).slice(0, 3).join(', ')}, ${Number(color?.opacity) || 0})`;
            const outer = style.pieBorder.outer;
            if(outer){
              nextControls.outerBorderEnabled = outer.enabled === true;
              nextControls.outerBorderColor = colorValue(outer.color);
              nextControls.outerBorderWidth = String(outer.thickness?.cssPixels ?? 0);
            }
            const normalizedControls = normalizePieRuntimeControls(nextControls);
            styleOwner.state.controls = normalizedControls;
            styleOwner.updatedAt = Date.now();
            if(isPieSessionActive(styleOwner)){
              syncPieRuntimeControlsFromState(normalizedControls);
            }
          }
          if(Array.isArray(style.pieSlices) && style.pieSlices.length){
            const hot = styleOwner?.managers?.hot || state.hot;
            const matrix = typeof hot?.getData === 'function' ? hot.getData() : [];
            const nextColors = { ...(styleOwner?.state?.colors || state.colors || {}) };
            style.pieSlices.forEach(slice => {
              const index = Number(slice?.index);
              const color = slice?.fillColor;
              const label = Array.isArray(matrix?.[index + 1])
                ? String(matrix[index + 1][0] ?? '').trim() : '';
              if(!Number.isInteger(index) || index < 0 || !label
                || !Array.isArray(color?.rgba) || color.rgba.length !== 4){
                return;
              }
              const [red, green, blue] = color.rgba.map(value => Math.max(0, Math.min(255, Number(value) || 0)));
              const opacity = Number(color.opacity);
              if(!Number.isFinite(opacity)){
                return;
              }
              nextColors[label] = opacity >= 1
                ? String(color.hex || '')
                : `rgba(${red}, ${green}, ${blue}, ${Math.max(0, Math.min(1, opacity))})`;
            });
            if(styleOwner?.state){
              styleOwner.state.colors = nextColors;
              styleOwner.updatedAt = Date.now();
            }
            if(!styleOwner || isPieSessionActive(styleOwner)){
              state.colors = nextColors;
            }
          }
          if(fontFamily || fontColor){
            const graphStyle = {};
            if(fontFamily){
              graphStyle.fontFamily = fontFamily;
            }
            if(fontColor){
              graphStyle.fill = fontColor;
            }
            importFontStyles('pie', { __graph__: graphStyle }, { tabId: styleOwner?.tabId || getPieProjectionTabId() || null });
          }
          const fontStyles = tableImport.resolvePrismFontStyles?.(style) || {};
          if(Object.keys(fontStyles).length){
            importFontStyles('pie', fontStyles, { tabId: styleOwner?.tabId || getPieProjectionTabId() || null, prune: false });
          }
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            pieDebug('Debug: pie prism style applied', { title, fontFamily, fontSize: fontSizeValue, fontColor, axisColor });
          }
          capturePieSessionStateFromActive(styleOwner, { reason: 'import-prism-style', captureStats: false });
          schedulePieDrawForSession(styleOwner || getActivePieSessionForState(), { force: true, reason: 'import-prism-style', renderImpact: 'layout', tabId: styleOwner?.tabId || undefined });
          const applied = [];
          const unsupported = [];
          const sameValue = (left, right) => {
            if(left === right) return true;
            const a = Number(left); const b = Number(right);
            return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9;
          };
          const recordField = (sourcePath, targetPath, expected, actual) => {
            if(sameValue(expected, actual)){
              applied.push({ sourcePath, targetPath, value: actual, evidence: { kind: 'owner-state-readback' } });
            }else{
              unsupported.push({ sourcePath, targetPath, reason: 'owner-state-readback-mismatch' });
            }
          };
          if(Object.hasOwn(style, 'title')){
            recordField('graph.title', 'config.title', title, styleOwner.state.titleText);
          }
          if(style.stackOrder) recordField('graph.stackOrder', 'config.stackOrder', style.stackOrder,
            styleOwner.state.controls?.stackOrder);
          if(style.pieStackWidthFraction!=null) recordField('graph.pieStackWidthFraction','config.stackWidthFraction',
            style.pieStackWidthFraction,styleOwner.state.controls?.stackWidthFraction);
          if(Number.isFinite(fontSizeValue) && fontSizeValue > 0){
            recordField('graph.text.objects.fontSize', 'config.fontSize', fontSizeValue,
              Number(styleOwner.state.controls?.fontSize));
          }
          if(axisColor || prismAxisStyle?.color){
            recordField('graph.axes.thickness.color', 'config.axis.color', prismAxisStyle?.color || axisColor,
              styleOwner.state.axisSettings?.color);
          }
          if(prismAxisStyle?.strokeWidth != null){
            recordField('graph.axes.thickness.strokeWidth', 'config.axis.strokeWidth', prismAxisStyle.strokeWidth,
              styleOwner.state.axisSettings?.strokeWidth);
          }
          Object.entries(prismAxisStyle?.tickLengths || {}).forEach(([axis, value]) => {
            if(axis === 'x' || axis === 'y'){
              recordField(`graph.axes.tickLengths.${axis}.lengthPx`, `config.axis.${axis}.majorTickLength`, value,
                styleOwner.state.axisSettings?.[axis]?.majorTickLength);
            }
          });
          if(style.pieBorder?.outer){
            const outer = style.pieBorder.outer;
            recordField('graph.pieBorder.outer.enabled', 'config.outerBorderEnabled', outer.enabled === true,
              styleOwner.state.controls?.outerBorderEnabled === true);
            if(outer.thickness?.cssPixels != null){
              recordField('graph.pieBorder.outer.thickness.cssPixels', 'config.outerBorderWidth', outer.thickness.cssPixels,
                Number(styleOwner.state.controls?.outerBorderWidth));
            }
            if(outer.color?.hex){
              const expected = outer.color.opacity >= 1 ? String(outer.color.hex) : null;
              if(expected){
                recordField('graph.pieBorder.outer.color.hex', 'config.outerBorderColor', expected,
                  styleOwner.state.controls?.outerBorderColor);
              }else{
                unsupported.push({ sourcePath: 'graph.pieBorder.outer.color', reason: 'rgba-border-readback-not-normalized' });
              }
            }
          }
          if(style.pieBorder?.inner){
            unsupported.push({ sourcePath: 'graph.pieBorder.inner', reason: 'independent-native-divider-not-representable-by-combined-border' });
          }
          if(Array.isArray(style.pieSlices)){
            const matrix = styleOwner.managers?.hot?.getData?.() || [];
            style.pieSlices.forEach(slice => {
              const index = Number(slice?.index);
              const label = Array.isArray(matrix[index + 1]) ? String(matrix[index + 1][0] ?? '').trim() : '';
              const expected = slice?.fillColor?.hex;
              if(!Number.isInteger(index) || !label || !expected) return;
              recordField(`graph.pieSlices[${index}].fillColor.hex`, `config.colors.${label}`, expected,
                styleOwner.state.colors?.[label]);
            });
          }
          const receipt = tableImport.createPrismImportReceipt({ ownerTabId: styleOwner.tabId, applied, unsupported });
          if(styleOwner?.state){
            // Always expose the same owner payload projection, independent of
            // whether the visible Pie controls were mounted during import.
            const axisSettings = normalizeOwnedAxisSettings(styleOwner.state.axisSettings);
            const controls = normalizePieRuntimeControls(styleOwner.state.controls || {});
            return tableImport.createPrismImportReceipt({ ...receipt, payloadPatch: { config: {
              prismSlicePresentation: normalizePiePrismSlicePresentation(styleOwner.state.prismSlicePresentation),
              showTotal: controls.showTotal,
              chartType: controls.chartType,
              ...(controls.chartType === 'stacked' ? {
                stackOrder: controls.stackOrder, stackWidthFraction:controls.stackWidthFraction,
                showFrame: controls.showFrame, axisPresentation2d: controls.axisPresentation2d
              } : {}),
              ...(Object.hasOwn(style, 'title') ? { title } : {}),
              ...(Number.isFinite(fontSizeValue) && fontSizeValue > 0 ? { fontSize: String(fontSizeValue) } : {}),
              colors: cloneSimple(styleOwner.state.colors) || {},
              borderColor: controls.borderColor,
              borderWidth: Math.max(0, Number.parseFloat(controls.borderWidth) || 0),
              outerBorderEnabled: controls.outerBorderEnabled === true,
              outerBorderColor: controls.outerBorderColor || '#000000',
              outerBorderWidth: Math.max(0, Number.parseFloat(controls.outerBorderWidth) || 0),
              fontStyles: exportFontStyles('pie', { tabId: styleOwner.tabId }) || {},
              axis: {
                strokeWidth: axisSettings.strokeWidth,
                color: axisSettings.color,
                prismAxisTargetPx: axisSettings.prismAxisTargetPx,
                cartesianFrameLayout: axisSettings.cartesianFrameLayout,
                tickIntervalX: axisSettings.x?.tickInterval ?? null,
                tickIntervalY: axisSettings.y?.tickInterval ?? null,
                majorTickLengthX: axisSettings.x?.majorTickLength ?? null,
                majorTickLengthY: axisSettings.y?.majorTickLength ?? null,
                xLabelAngle: axisSettings.x?.labelAngle ?? null,
                minorTicksX: axisSettings.x?.minorTicks ?? false,
                minorTicksY: axisSettings.y?.minorTicks ?? false,
                ...chartStyle.serializeMinorTickExtent(axisSettings),
                minorTickSubdivisionsX: chartStyle.normalizeMinorTickCount(axisSettings.x?.minorTickSubdivisions),
                minorTickSubdivisionsY: chartStyle.normalizeMinorTickCount(axisSettings.y?.minorTickSubdivisions),
                minorTickSpacingX: chartStyle.normalizeMinorTickSpacing(axisSettings.x?.minorTickSpacing),
                minorTickSpacingY: chartStyle.normalizeMinorTickSpacing(axisSettings.y?.minorTickSpacing)
              }
            } } });
          }
          return receipt;
        };
        const result = await tableImport.openFile(pieFileInput,{
          componentKey: 'pie',
          hot: ownerSession?.managers?.hot || state.ensureHotForActiveTab?.() || state.hot,
          minCols: PIE_DEFAULT_COLS,
          minRows: PIE_DEFAULT_ROWS,
          scheduleDraw: options => schedulePieDrawForSession(ownerSession || getActivePieSessionForState(), { ...(options || {}), reason: options?.reason || 'pie-import-load', renderImpact: 'structural', tabId: ownerSession?.tabId || undefined }),
          debugLabel: 'pie',
          onPrismStyle: applyPiePrismStyle,
          onProcessed: info => {
            pieDebug('Debug: pie tableImport processed', info || {}); // Debug: processed callback
          }
        });
        pieDebug('Debug: pie import finished',{rows: result?.rows || 0, cols: result?.cols || 0}); // Debug: import finish trace
      }catch(err){
        console.error('pie import failed',err);
      }
    });

    // Export buttons
    if (Shared.exporter && typeof Shared.exporter.mountSvgControls === 'function') {
      Shared.exporter.mountSvgControls({
        container: getPieNodeById('pieExportControls'),
        getSvg: () => getPieNodeById('pieSvg'),
        fileName: 'pie',
        contextLabel: 'pie-export',
        componentName: 'pie'
      });
      pieDebug('Debug: pie export controls mounted', { hasExporter: true }); // Debug: pie export mount
    } else {
      pieDebug('Debug: pie export controls unavailable', { hasExporter: !!Shared.exporter }); // Debug: pie export fallback
    }

    // Save/Open
    function getPayload(context = {}){
      const captureContext = Shared.componentLifecycle?.resolvePayloadCaptureContext?.('pie', context, {
        component: pie,
        projectedSession: projectedPieSession,
        root: state.root || null
      }) || null;
      const requestedTabId = captureContext?.requestedTabId
        || (typeof context?.tabId === 'string' && context.tabId.trim() ? context.tabId.trim() : null);
      if(requestedTabId && captureContext?.canCaptureLive !== true){
        const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
        return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : null;
      }
      const payloadSession = requestedTabId
        ? getPieSession(requestedTabId, { tabId: requestedTabId, reason: 'pie-payload-owner-session' }, { create: false })
        : getPieProjectionSession({ reason: 'pie-payload-owner-session' }) || getActivePieSessionForState();
      syncPieRuntimeControlsFromDom();
      const notesSnapshot = capturePieNotesMirror();
      const notesText = notesSnapshot.text || '';
      const notesOpen = !!notesSnapshot.open;
      let activeHot = payloadSession?.managers?.hot
        || (captureContext?.canCaptureLive === true || !requestedTabId ? state.hot : null);
      const activeHotOwnerId = getPieHotOwnerTabId(activeHot);
      if(activeHot && payloadSession?.tabId
        && ((activeHotOwnerId && activeHotOwnerId !== String(payloadSession.tabId))
          || (!payloadSession.managers?.hot && !activeHotOwnerId))){
        activeHot = null;
      }
      if(!activeHot){
        const canonicalPayload = cloneSimple(captureContext?.requestedTab?.payload || context?.tab?.payload);
        return canonicalPayload && typeof canonicalPayload === 'object' ? canonicalPayload : null;
      }
      const activeManager = payloadSession?.managers?.dataViews || activeHot.__pieDataViewsManager || null;
      const dataViewsPayload = activeManager?.serialize?.({ includeData: true }) || null;
      const includeDataViews = Shared.dataViewPersistence.shouldPersistDataViews(dataViewsPayload);
      const liveTableData = activeHot?.getData?.() || [];
      const payloadSourceData = Shared.dataViews?.resolveRawDataForPersistence?.(dataViewsPayload, liveTableData)
        || liveTableData;
      const payload = {
        type:'pie',
        data: includeDataViews ? payloadSourceData : (Shared.hot.resolveCommittedRawPayloadMatrix(activeHot, payloadSourceData)
          || Shared.hot.trimTrailingEmptyCols(payloadSourceData)),
        exclusions: activeHot?.exportExclusions?.() || Shared.hot.exportExclusions(activeHot),
        filters: activeHot?.exportFilters?.() || Shared.hot.exportFilters(activeHot),
        dataViews: includeDataViews ? dataViewsPayload : undefined,
        activeDataViewId: includeDataViews ? (dataViewsPayload?.activeViewId || null) : undefined,
        config: collectConfig(payloadSession)
      };
      payload.config = payload.config || {};
      payload.config.notes = {
        text: notesText,
        open: notesOpen
      };
      capturePieSessionStateFromActive(payloadSession, {
        reason: 'payload-capture',
        captureStats: true
      });
      pieDebug('Debug: pie.getPayload captured state', {
        rows: payload.data?.length || 0,
        cols: payload.data?.[0]?.length || 0,
        chartType: payload.config?.chartType
      });
      return payload;
    }
    pie.getPayload = getPayload;
    {
      const tableUiHooks = Shared.hot?.makeTableUiStateHooks?.(
        () => (typeof state.ensureHotForActiveTab === 'function' ? state.ensureHotForActiveTab() : null) || state.hot,
        'pie'
      );
      pie.captureUiState = tableUiHooks ? tableUiHooks.capture : () => null;
      pie.applyUiState = tableUiHooks ? tableUiHooks.apply : () => false;
    }

    pie.captureEmptyPayloadTemplate = function capturePieEmptyPayloadTemplate(){
    const snapshot = pie.createEmptyPayload();
    emptyPayloadTemplate = cloneSimple(snapshot) || snapshot;
    const session = getActivePieSessionForState();
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
    pieDebug('Debug: pie empty payload template captured', { hasTemplate: !!snapshot });
    return snapshot;
  };
  pie.restoreEmptyPayloadTemplate = function restorePieEmptyPayloadTemplate(template, options = {}){
    if(!template || typeof template !== 'object'){
      pieDebug('Debug: pie empty payload template restore skipped', { reason: 'invalid-template', options });
      return false;
    }
    emptyPayloadTemplate = cloneSimple(template);
    const session = getActivePieSessionForState();
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
    pieDebug('Debug: pie empty payload template restored', { hasTemplate: !!emptyPayloadTemplate, reason: options.reason || 'unspecified' });
    return !!emptyPayloadTemplate;
  };
  pie.createEmptyPayload = function createEmptyPiePayload(){
      pieDebug('Debug: pie.createEmptyPayload pure factory invoked', {
        ready: !!pie.ready,
        boundTabId: getPieProjectionTabId() || null
      });
      const payload = { type: 'pie', config: createImmutablePieDefaultConfig() };
      payload.type = 'pie';
      const createEmpty = Shared.createEmptyData;
      const emptyData = typeof createEmpty === 'function'
        ? createEmpty(PIE_DEFAULT_ROWS, PIE_DEFAULT_COLS)
        : Array.from({ length: PIE_DEFAULT_ROWS }, () => Array(PIE_DEFAULT_COLS).fill(''));
      seedPieDefaultHeaderRow(emptyData);
      payload.data = emptyData;
      payload.exclusions = [];
      payload.filters = null;
      return payload;
    };
    function applyPiePayload(payload, meta){
      const source = meta?.source || 'unknown';
      if(!payload || payload.type !== 'pie'){
        console.warn('pie payload rejected', { source, hasType: !!payload?.type });
        return false;
      }
      const payloadTabId = normalizePieSessionTabId(meta?.tab || meta?.tabId || getPieProjectionTabId() || null, meta || {});
      let payloadSession = payloadTabId
        ? getPieSession(payloadTabId, { ...(meta || {}), tabId: payloadTabId, reason: `payload-${source}-owner` }, { create: true })
        : getActivePieSessionForState();
      if(payloadSession && !isPieSessionActivationTarget(payloadSession)){
        pieDebug('Debug: pie payload rejected for inactive owner', {
          tabId: payloadSession.tabId || payloadTabId || null,
          source
        });
        return false;
      }
      if(payloadTabId){
        payloadSession = bindPieSessionForTab(payloadTabId, {
          ...(meta || {}),
          tabId: payloadTabId,
          root: resolvePieRoot(payloadTabId) || state.root || null,
          reason: `payload-${source}-bind`
        }, { apply: true });
      }
      const previousApplyingPayload = state.applyingPayload === true;
      state.applyingPayload = true;
      try{
      const skipDraw = meta?.skipDraw === true;
      const styleOnly = meta?.styleOnly === true || meta?.colorSchemeOnly === true;
      const skipDataLoad = meta?.skipDataLoad === true || styleOnly;
      const scheduleTargetTab = meta?.tab || meta?.tabId || getPieProjectionTabId() || null;
      const hasExplicitScheduleTarget = !!(meta?.tab || meta?.tabId);
      const scheduleTargetSession = scheduleTargetTab
        ? getPieSession(scheduleTargetTab, { ...(meta || {}), reason: 'pie-payload-scheduler-owner' }, { create: false, fallbackActive: false })
        : getActivePieSessionForState();
      const canMuteActiveScheduler = hasExplicitScheduleTarget
        ? !!(scheduleTargetSession && isPieSessionActivationTarget(scheduleTargetSession))
        : (!scheduleTargetSession || isPieSessionActivationTarget(scheduleTargetSession));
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
      const dataMatrix = Array.isArray(payload.data) ? payload.data : [];
      const serializedViews = (payload.dataViews && typeof payload.dataViews === 'object') ? payload.dataViews : null;
      const requestedActiveViewId = payload.activeDataViewId || serializedViews?.activeViewId || null;
      const dataManager = state.hot
        ? ensurePieDataViewsForHot(state.hot, {
            wrapper: getPieNodeById('pieHotWrapper'),
            container: state.hot.__pieHostContainer || getPieNodeById('pieHot')
          })
        : null;
      if(!styleOnly && dataManager){
        if(serializedViews){
          dataManager.deserialize(serializedViews, {
            fallbackData: dataMatrix,
            activeViewId: requestedActiveViewId,
            silent: true,
            activate: false
          });
        }else{
          dataManager.initialize(dataMatrix, { rawTitle: 'Raw' });
        }
      }
      const matrixData = dataManager?.getActiveView?.()?.data;
      const dataToLoad = Array.isArray(matrixData) ? matrixData : dataMatrix;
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
        syncPieActiveDataViewFromHot(state.hot, 'payload-load');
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
      if(canUsePieNotesControl(notesState.control)){
        notesState.control.setValue(notesState.text);
        notesState.control.setOpen(notesState.open);
      }
      importFontStyles('pie', config.fontStyles || null, { tabId: payloadSession?.tabId || payloadTabId || null });
      state.titleText = typeof config.title === 'string' ? config.title : 'Proportion graph';
      state.axisTitleOverrides = normalizePieAxisTitleOverrides(config.axisTitleOverrides);
      // A replacement payload is authoritative. Inheriting the previous active
      // tab's control mirror leaks settings when older payloads omit a field.
      // Style-only updates are partial by design, so retain this owner's state.
      const nextControls = styleOnly
        ? { ...normalizePieRuntimeControls(payloadSession?.state?.controls || {}) }
        : { ...createDefaultPieRuntimeControls() };
      ['chartType', 'stackOrder', 'startAngle', 'borderColor', 'borderWidth', 'outerBorderEnabled', 'outerBorderColor', 'outerBorderWidth', 'fontSize', 'legendLayout'].forEach(key => {
        if(config[key] != null){
          nextControls[key] = config[key];
        }
      });
      ['showPercents', 'showFrame', 'showLegend', 'axisPresentation2d'].forEach(key => {
        if(Object.prototype.hasOwnProperty.call(config, key)){
          nextControls[key] = config[key];
        }
      });
      const totalConfig = meta?.unmergedConfig ?? config;
      if(Object.hasOwn(totalConfig,'stackWidthFraction')) nextControls.stackWidthFraction=totalConfig.stackWidthFraction;
      if(typeof totalConfig.showTotal === 'boolean') nextControls.showTotal = totalConfig.showTotal;
      else if(typeof totalConfig.prismTotalVisible === 'boolean') nextControls.showTotal = totalConfig.prismTotalVisible;
      nextControls.showStatsSummary = Object.prototype.hasOwnProperty.call(config, 'showStatsSummary')
        ? !!config.showStatsSummary
        : false;
      state.controls = normalizePieRuntimeControls(nextControls);
      state.lockRatioEnforcePrevious = (config.stackedAspectLocked === true || config.stackedAspectLocked === false)
        ? !!config.stackedAspectLocked
        : null;
      pieLockRatioEnforcePrevious = state.lockRatioEnforcePrevious;
      if(payloadSession?.state){
        payloadSession.state.lockRatioEnforcePrevious = state.lockRatioEnforcePrevious;
      }
      syncPieRuntimeControlsFromState(state.controls);
      state.colorScheme = config.colorScheme || Shared.colorSchemes.getDefaultSchemeId('pie');
      if(payloadSession?.state){
        payloadSession.state.prismSlicePresentation = normalizePiePrismSlicePresentation(config.prismSlicePresentation);
        payloadSession.state.prismRadialDiameterPx = Number.isFinite(Number(config.prismRadialDiameterPx)) && Number(config.prismRadialDiameterPx) > 0
          ? Number(config.prismRadialDiameterPx) : null;
      }
      state.colors = (config.colors && typeof config.colors === 'object') ? { ...config.colors } : {};
      const axisConfig = config.axis || config.axisSettings;
      if(axisConfig){
        const sourceAxis = (meta?.unmergedConfig ?? config).axis || (meta?.unmergedConfig ?? config).axisSettings || {};
      const nextAxis = { ...axisConfig };
      for(const axis of ['x', 'y']){
        nextAxis['minorTickExtent'+axis.toUpperCase()]=chartStyle.readMinorTickExtent(sourceAxis,axis);
        const field = 'minorTickSpacing' + axis.toUpperCase();
        nextAxis[field] = Object.prototype.hasOwnProperty.call(sourceAxis, field) ? sourceAxis[field]
          : sourceAxis[axis]?.minorTickSpacing ?? (styleOnly ? state.axisSettings?.[axis]?.minorTickSpacing : null);
      }
      applyAxisSettings(nextAxis);
      }
      if(!styleOnly){
        applyPieStatsConfig({
          ...(config.stats && typeof config.stats === 'object' ? config.stats : {}),
          valueColumn: config.valueColumn ?? config.stats?.valueColumn,
          expectedColumn: config.expectedColumn ?? config.stats?.expectedColumn
        });
        const hasStatsPayload = config.stats && typeof config.stats === 'object';
        if(hasStatsPayload){
          const statsMatrix = getPieStatsDataMatrix();
          if(Array.isArray(statsMatrix)){
            state.columnSignature = statsMatrix.map(row => Array.isArray(row)
              ? row.map(value => value == null ? '' : String(value)).join('\u0002')
              : '').join('\u0001');
          }
          const dataModel = buildPieStatsDataModel(statsMatrix);
          state.statsDataModel = dataModel;
          ensurePieStatsSelections(dataModel);
          renderPieStatsControls(dataModel, { force: true, reason: `payload-${source}-stats-restore` });
          const signature = buildPieStatsContextSignature(dataModel);
          const statsState = getPieStatsConfig();
          const savedLastRunSignature = config.stats.lastRunSignature;
          const matches = Shared.componentLifecycle.matchesComputedResultSignature;
          const verifiedResults = matches(config.stats.contextSignature, signature)
            && matches(savedLastRunSignature, signature);
          const statsResults = getPieNodeById('pieStatsResults');
          if(verifiedResults && statsResults && (config.stats.resultsModel || config.stats.reportModel)){
            if(Shared.statsReporting && typeof Shared.statsReporting.restorePanelModel === 'function'){
              Shared.statsReporting.restorePanelModel(statsResults, config.stats, {
                ensureReportHost: () => ensurePieStatsReportHost(statsResults)
              });
            }else{
              statsResults.textContent = '';
            }
          }
          const restoredStatsResults = verifiedResults && pieStatsPanelHasRenderedResults();
          if(restoredStatsResults){
            statsState.contextSignature = signature;
            statsState.lastRunSignature = signature;
            statsState.restorePending = null;
            setPieStatsStatus('Statistics up to date.');
            updatePieStatsButtonState({ disabled: false, phase: 'current' });
            updatePieStatsCorrectionSummary(estimatePieStatsComparisonCount());
          }else if(!verifiedResults){
            const owner = payloadSession || getActivePieSessionForState();
            if(!refreshLegacyPieReport(dataModel, config.stats, owner)){
              statsState.contextSignature = signature;
              discardUnverifiedPieStats(owner);
            }
          }
        }
      }
      // A payload is authoritative for label placement. Missing legacy positions
      // reset to defaults rather than inheriting the previously projected tab.
      state.labelPositions = normalizePieLabelPositions(config.labelPositions);
      if(!skipDraw){
        scheduleActivePieDraw({ reason: `pie-payload-${source}`, renderImpact: styleOnly ? 'layout' : 'structural' });
      }
      if(scheduleBackup && state.scheduleDraw === mutedScheduleDraw){
        state.scheduleDraw = scheduleBackup;
      }
      capturePieSessionStateFromActive(payloadSession || getPieProjectionSession({ reason: 'pie-projection-mutation' }), {
        reason: `payload-${source}`,
        captureStats: false
      });
      pieDebug('Debug: pie payload applied', { source, rows: dataToLoad.length });
      return true;
      }finally{
        state.applyingPayload = previousApplyingPayload;
      }
    }
    function collectConfig(ownerSession = null){
      const axisSettings = ensureAxisSettings();
      const controls = normalizePieRuntimeControls(ownerSession?.state?.controls || state.controls || {});
      const stackedAspectLocked = controls.chartType === 'stacked'
        ? null
        : getPieLockRatioEnforcePrevious();
      const borderWidthVal = Number(controls.borderWidth);
      const statsConfig = exportPieStatsConfig(ownerSession);
      return {
        prismSlicePresentation: normalizePiePrismSlicePresentation(ownerSession?.state?.prismSlicePresentation),
        // Preserve the historical zero sentinel in persisted payloads/proofs.
        prismRadialDiameterPx: ownerSession?.state?.prismRadialDiameterPx ?? 0,
        showTotal: controls.showTotal,
        title: state.titleText,
        axisTitleOverrides: normalizePieAxisTitleOverrides(state.axisTitleOverrides),
        chartType: controls.chartType,
        stackOrder: controls.stackOrder,
        stackWidthFraction: controls.stackWidthFraction,
        stackedAspectLocked: (stackedAspectLocked === true || stackedAspectLocked === false)
          ? stackedAspectLocked
          : undefined,
        showPercents: !!controls.showPercents,
        showFrame: !!controls.showFrame,
        axisPresentation2d: controls.axisPresentation2d,
        showLegend: controls.showLegend !== false,
        ...(controls.legendLayout ? { legendLayout: controls.legendLayout } : {}),
        showStatsSummary: !!controls.showStatsSummary,
        startAngle: controls.startAngle,
        borderColor: controls.borderColor || '#ffffff',
        borderWidth: Number.isFinite(borderWidthVal) ? borderWidthVal : 0,
        outerBorderEnabled: controls.outerBorderEnabled === true,
        outerBorderColor: controls.outerBorderColor || '#000000',
        outerBorderWidth: Math.max(0, Number.parseFloat(controls.outerBorderWidth) || 0),
        fontSize: controls.fontSize || String(DEFAULT_PIE_FONT_SIZE_PT),
        fontStyles: (exportFontStyles('pie', { tabId: ownerSession?.tabId || getPieProjectionTabId() || null }) || undefined),
        valueColumn: statsConfig.valueColumn != null ? String(statsConfig.valueColumn) : '',
        expectedColumn: statsConfig.expectedColumn != null ? String(statsConfig.expectedColumn) : '',
        stats: statsConfig,
        colors: state.colors,
        colorScheme: ownerSession?.state?.colorScheme || state.colorScheme,
        axis: {
          strokeWidth: axisSettings.strokeWidth,
          color: axisSettings.color,
          prismAxisTargetPx: axisSettings.prismAxisTargetPx,
          cartesianFrameLayout: axisSettings.cartesianFrameLayout,
          tickIntervalX: axisSettings.x?.tickInterval ?? null,
          tickIntervalY: axisSettings.y?.tickInterval ?? null,
          majorTickLengthX: axisSettings.x?.majorTickLength ?? null,
          majorTickLengthY: axisSettings.y?.majorTickLength ?? null,
          xLabelAngle: axisSettings.x?.labelAngle ?? null,
          minorTicksX: axisSettings.x?.minorTicks ?? false,
          minorTicksY: axisSettings.y?.minorTicks ?? false,
          ...chartStyle.serializeMinorTickExtent(axisSettings),
          minorTickSubdivisionsX: chartStyle.normalizeMinorTickCount(axisSettings.x?.minorTickSubdivisions),
          minorTickSubdivisionsY: chartStyle.normalizeMinorTickCount(axisSettings.y?.minorTickSubdivisions),
          minorTickSpacingX: chartStyle.normalizeMinorTickSpacing(axisSettings.x?.minorTickSpacing),
          minorTickSpacingY: chartStyle.normalizeMinorTickSpacing(axisSettings.y?.minorTickSpacing)
        },
        notes: {
          text: notesState.text || '',
          open: !!notesState.open
        },
        labelPositions: state.labelPositions || null
      };
    }
    pie.loadFromPayload = function loadFromPayload(payload, options = {}){
      if(!applyPiePayload(payload, { source: 'payload', ...options })){
        console.warn('pie payload application failed', { source: 'payload' });
        return false;
      }
      return true;
    };
  }

  function ensurePieColors(labels){
    const palette = getDefaultPalette();
    const labelSet = new Set(labels);
    pieDebug('Debug: pie color palette in use', { palette }); // Debug: palette source and values
    labels.forEach((lab,i)=>{
      if(!state.colors[lab]){
        state.colors[lab]= palette[i % palette.length];
        pieDebug('Debug: pie default color applied',{label:lab,color:state.colors[lab]});
      }
    });
    Object.keys(state.colors).forEach(existing=>{
      if(!labelSet.has(existing)){
        pieDebug('Debug: pie color pruned',{label:existing});
        delete state.colors[existing];
      }
    });
    pieDebug('ensurePieColors sync',state.colors); // Debug: resulting color map
  }

  function ensurePieColorsIfNeeded(labels){
    const signature = Array.isArray(labels)
      ? labels.map(value => value == null ? '' : String(value)).join('\u0001')
      : '';
    if(signature === state.colorSignature){
      return;
    }
    state.colorSignature = signature;
    ensurePieColors(Array.isArray(labels) ? labels : []);
  }

  function computePieChiSquare(observed, expected){
    const values = (Array.isArray(observed) ? observed : []).map(toNumericPValue);
    const expectedValues = (Array.isArray(expected) ? expected : []).map(toNumericPValue);
    if(!values.length){
      return { available: false, message: 'No observed values supplied.' };
    }
    if(expectedValues.length !== values.length
      || values.some(v => !Number.isFinite(v) || v < 0)
      || expectedValues.some(v => !Number.isFinite(v) || v <= 0)){
      return { available: false, message: 'Expected values are required and must be positive.' };
    }
    const chi2 = values.reduce((sum, obs, idx) => sum + Math.pow(obs - expectedValues[idx], 2) / expectedValues[idx], 0);
    const df = Math.max(1, values.length - 1);
    const p = pieChiSquareUpperTailPValue(chi2, df);
    return { available: true, chi2, df, p };
  }

  // Compute and render Chi-square statistics for proportion graphs
  function updatePieStats(labels, observed, expected){
    try{
      const out=getPieNodeById('pieStatsResults');
      if(!out){ console.warn('Debug: pieStatsResults element not found'); return; }
      ensurePieStatsReportHost(out);
      clearPieStatsReportHost(out);
      pieDebug('Debug: updatePieStats start',{labelCount:labels.length,observedCount:observed.length,expectedCount:expected.length});
      if(!observed || !observed.length){ out.textContent='No data'; return; }
      if(!expected || expected.length!==observed.length || expected.some(e=>isNaN(e))){ out.textContent='Expected values required'; return; }
      const result = computePieChiSquare(observed, expected);
      if(!result.available){
        out.textContent = result.message || 'Unable to compute chi-square statistics.';
        return;
      }
      const { chi2, df, p } = result;
      const finiteExpected = expected.map(Number).filter(Number.isFinite);
      const minExpected = finiteExpected.length ? Math.min(...finiteExpected) : NaN;
      const lowExpectedCount = finiteExpected.filter(value => value < 5).length;
      const expectedCountDiagnostic = lowExpectedCount > 0
        ? `${lowExpectedCount} of ${finiteExpected.length} expected counts are < 5 (minimum ${Number.isFinite(minExpected) ? minExpected.toFixed(2) : 'n/a'}); the Pearson χ² asymptotic approximation may be unreliable.`
        : `All ${finiteExpected.length} expected counts are ≥ 5 (minimum ${Number.isFinite(minExpected) ? minExpected.toFixed(2) : 'n/a'}).`;
      const formatP = formatPiePValue;
      const hasRenderer=Shared.statsTable && typeof Shared.statsTable.render==='function';
      const rows=[
        {metric:'Chi²',value:chi2.toFixed(4)},
        {metric:'df',value:String(df)},
        {metric:'p-value',value:isValidPValue(p) ? (Shared.statsReporting?.pValue?.(p, { fallback:String(formatP(p)), inference:createPieOverallInferenceSpec() }) || formatP(p)) : 'N/A'}
      ];
      if(hasRenderer){
        Shared.statsTable.render({
          target:out,
          columns:[
            {key:'metric',label:'Metric',align:'left'},
            {key:'value',label:'Value',align:'right'}
          ],
          rows,
          caption:'Goodness-of-fit test',
          options:{
            fileName:'pie-chi-square',
            contextLabel:'pie-chi-square'
          }
        });
      }else{
        out.innerHTML=`<table><tr><th>Chi²</th><td>${chi2.toFixed(4)}</td></tr><tr><th>df</th><td>${df}</td></tr><tr><th>p-value</th><td>${isValidPValue(p)?formatP(p):'N/A'}</td></tr></table>`;
      }
      if(Shared.statsReporting && typeof Shared.statsReporting.appendReportPanel === 'function'){
        Shared.statsReporting.appendReportPanel(out, {
          methodsText: `A chi-square goodness-of-fit test compared observed counts across ${observed.length} categories against the supplied expected counts. Observed counts were required to be non-negative and expected counts positive; categories with invalid values were not analyzed. The test used ${df} degrees of freedom and inferential decisions used α = ${Shared.statsInference?.formatLevel?.(getPieStatsAlpha()) || getPieStatsAlpha()}.`,
          resultsText: `χ² = ${chi2.toFixed(4)}, df = ${df}, ${isValidPValue(p) ? formatPiePExpression(p) : 'p = N/A'}.`,
          figureSummary: {
            schemaVersion:1,
            kind:'inferential',
            title:'Statistical analysis summary',
            sections:[
              { key:'analysis', label:'', rows:[
                { label:'Analysis', value:`Pearson chi-square goodness-of-fit · ${df} df · ${observed.length} categories · total observed n = ${observed.reduce((sum, value) => sum + (Number(value) || 0), 0)}` },
                { label:'Expected counts', value:'User-supplied expected counts' }
              ] },
              { key:'results', label:'Results', rows:[{
                label:'Overall fit',
                valueParts:[`χ²(${df}) = ${chi2.toFixed(4)}`, ...(isValidPValue(p) ? ['; p = ', Shared.statsReporting?.pValue?.(p, { fallback:String(formatP(p)), inference:createPieOverallInferenceSpec() }) || String(formatP(p))] : [])]
              }] },
              { key:'diagnostics', label:'Diagnostics', rows:[{ label:'Expected-count check', value:expectedCountDiagnostic }] }
            ]
          },
          resultsParts: [`χ² = ${chi2.toFixed(4)}, df = ${df}, p = `, { type:'pValue', value:p, fallback:isValidPValue(p)?String(formatP(p)):'N/A', __statsInference:createPieOverallInferenceSpec() }, '.'],
          analysisSpec: {
            component: 'pie',
            categoryCount: observed.length,
            labels: Array.isArray(labels) ? labels.slice() : [],
            chiSquare: Number.isFinite(chi2) ? chi2 : null,
            df,
            p: isValidPValue(p) ? p : null,
            inference: buildPieStatsInferenceSnapshot()
          }
        }, { title: 'Reporting and reproducibility' });
      }
      pieDebug('Debug: updatePieStats result',{chi2,df,p});
    }catch(err){ console.error('updatePieStats error',err); }
  }

  const pieOverlayController = Shared.loadingOverlay?.createPendingController?.({
    component: 'pie',
    message: 'Rendering proportion graph...',
    isHeavy: Shared.loadingOverlay?.createTableHeavyPredicate?.({
      getHot: () => state.hot,
      startRow: 1,
      startCol: 0,
      rowThreshold: 1000,
      cellThreshold: 5000
    }),
    getTabId: () => getPieProjectionTabId() || null,
    getHost: () => getPieNodeById('pieGraphPanel')?.querySelector?.('.svgbox') || getPieNodeById('pieGraphPanel')
  });

  function pieParameterSlug(value){
    return String(value == null ? '' : value).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function stampPieParameterObservables(svg, session = null){
    if(!svg?.setAttribute){ return; }
    const axis = resolveAxisSettingsForOwner(session);
    const set = (name, value) => svg.setAttribute(`data-parameter-${name}`, value == null ? '' : String(value));
    set('axis-color', axis.color);
    set('axis-stroke-width', axis.strokeWidth);
    set('axis-minor-tick-subdivisions-x', axis.x?.minorTickSubdivisions);
    set('axis-minor-tick-subdivisions-y', axis.y?.minorTickSubdivisions);
    set('axis-minor-ticks-x', !!axis.x?.minorTicks);
    set('axis-minor-ticks-y', !!axis.y?.minorTicks);
    Object.entries(state.colors || {}).forEach(([label, color]) => {
      const slug = pieParameterSlug(label);
      if(slug){ set(`colors-${slug}`, color); }
    });
  }

  function stampPieStatsParameterObservables(controls, stats = getPieStatsConfig()){
    if(!controls?.setAttribute || !stats){ return; }
    controls.setAttribute('data-parameter-observable', 'pie-stats');
    const set = (name, value) => controls.setAttribute(`data-parameter-${name}`, value == null ? '' : String(value));
    set('stats-scope', stats.scope);
    set('stats-test', stats.test);
    set('stats-correction', stats.correction);
    set('stats-alpha', getPieStatsAlpha());
    set('stats-target-fdr', getPieStatsTargetFdr());
    set('stats-advanced-open', !!stats.advancedOpen);
    set('stats-results-tab', stats.resultsTab);
    controls.setAttribute('data-parameter-stats-selected-columns', JSON.stringify(Array.from(stats.selectedCols || []).sort((a, b) => a - b)));
    set('stats-advisor-open', !!stats.advisor?.open);
  }

  async function runPieOwnedDraw(options, owner){
    const tabId = owner?.tabId || options?.tabId || null;
    const reason = options?.reason || 'pie-draw';
    const preview = isPieResizePreviewActive(options);
    const publication = preview ? null : Shared.componentLifecycle.beginOwnerDrawPublication('pie', tabId);
    let status = 'cancelled';
    try{
      const result = await draw(options);
      if(result === true && (!owner || isPieSessionActive(owner))){
        if(!preview) capturePieSessionStateFromActive(owner, { reason, captureStats: false });
        status = 'complete';
      }
      return result;
    }catch(error){
      status = 'error';
      throw error;
    }finally{
      pieOverlayController?.resolve({ reason: status, status, tabId });
      if(!preview) Shared.componentLifecycle.settleOwnerDrawPublication(publication, {
        componentKey: 'pie', tabId, action: 'draw-settled', reason, phase: status,
        details: { source: 'pie.draw', renderImpact: resolvePieRenderImpact(options), viewOnly: isPiePresentationDraw(options) }
      });
    }
  }

  async function draw(drawOptions = {}){
    const drawSession = ensurePieSessionOwnershipShape(getPieSessionForDrawOptions(drawOptions, { reason: drawOptions?.reason || 'pie-draw-session' }));
    drawOptions = sanitizePieDrawOptions(drawOptions, {
      tabId: drawSession?.tabId || drawOptions?.tabId || getPieProjectionTabId() || null,
      reason: drawOptions?.reason || 'pie-draw-session'
    });
    if(drawSession && !isPieSessionActive(drawSession)){
      drawSession.state.drawPending = true;
      drawSession.updatedAt = Date.now();
      return false;
    }
    bindPieSessionForTab(drawSession?.tabId || drawOptions?.tab || drawOptions?.tabId || getPieProjectionTabId() || null, {
      ...(drawOptions || {}),
      reason: drawOptions?.reason || 'pie-draw-bind'
    }, { apply: false });
    const drawGeneration = bumpPieDrawGeneration(drawSession);
    const drawTabId = drawSession?.tabId || drawOptions?.tabId || getPieProjectionTabId() || null;
    const pieGraphHidden = Shared.componentLifecycle?.isGraphHidden?.('pie', {
      tabId: drawTabId
    }) === true;
    const execution = Shared.jobs?.createExecutionContext?.({
      component: 'pie',
      tabId: drawTabId || '',
      kind: 'graph',
      budgetMs: 10,
      drawOptions
    }) || null;
    const checkpoint = async () => {
      try{ await execution?.checkpoint?.(); }
      catch(err){
        if(execution?.signal?.aborted || execution?.isCurrent?.() === false){ return false; }
        throw err;
      }
      return execution?.isCurrent?.() !== false
        && isPieDrawGenerationCurrent(drawSession, drawGeneration);
    };
    const plotEl = getPieNodeById('piePlot', drawTabId) || getPieNodeById('piePlot');
    if(!plotEl){
      if(drawSession){
        drawSession.state.drawPending = true;
        drawSession.updatedAt = Date.now();
      }
      return false;
    }
    let framePublication = null;
    try{
    const controls = normalizePieRuntimeControls(state.controls || {});
    state.controls = controls;
    const type=controls.chartType;
    syncPieAspectControls('draw');
    const drawableFrame = resolvePieDrawableFrame(plotEl);
    const isResizePreview = isPieResizePreviewActive(drawOptions);
    const pieFontInput=getPieNodeById('pieFontSize', drawTabId);
    const pieFontSizeVal=getPieNodeById('pieFontSizeVal', drawTabId);
    const rawPieFontSize = controls.fontSize || String(DEFAULT_PIE_FONT_SIZE_PT);
    const fontInfo=chartStyle.prepareScaledFontSize({
      rawSize: rawPieFontSize,
      width: drawableFrame.width,
      height: drawableFrame.height,
      zoomScale: 1,
      svgBox: state.svgBox,
      input: pieFontInput
    });
    const fs=fontInfo.scaledPx || DEFAULT_PIE_FONT_SIZE_PT;
    pieDebug('Debug: pie font scaling applied',{
      input:controls.fontSize,
      fontSizePt:fontInfo.pt,
      baseFontPx:fontInfo.px,
      scaledFontPx:fs,
      scale:fontInfo.scaleInfo?.scale,
      containerWidth:drawableFrame.width,
      containerHeight:drawableFrame.height
    });
    const styleScaleInfo=fontInfo.scaleInfo;
    const fontScale=styleScaleInfo?.styleScale || styleScaleInfo?.scale || 1;
    const pieFontStyles = exportFontStyles('pie', { tabId: drawTabId });
    const pieGraphTitleText = String(state.titleText ?? '');
    const pieGraphTitleLayout = chartStyle.resolveTitleBlockLayout({
      text: pieGraphTitleText,
      role: 'graphTitle',
      styles: pieFontStyles,
      fallbackPx: fs
    });
    const pieGraphTitleAdditionalExtent = Math.max(0, Number(pieGraphTitleLayout.lineHeight) || fs)
      * Math.max(0, pieGraphTitleText.replace(/\r\n?/g, '\n').split('\n').length - 1);
    const borderColor = controls.borderColor || '#ffffff';
    const borderWidthBase = Number.parseFloat(controls.borderWidth) || 0;
    const borderWidth = chartStyle.scaleStrokeWidth(borderWidthBase, styleScaleInfo, { context: 'pie-border', min: 0 });
    const outerBorderEnabled = controls.outerBorderEnabled === true;
    const outerBorderColor = controls.outerBorderColor || '#000000';
    const outerBorderWidthBase = Math.max(0, Number.parseFloat(controls.outerBorderWidth) || 0);
    const outerBorderWidth = chartStyle.scaleStrokeWidth(outerBorderWidthBase, styleScaleInfo, { context: 'pie-outer-border', min: 0 });
    const perimeterPaint={enabled:outerBorderEnabled,color:outerBorderColor,width:outerBorderWidth};
    pieDebug('Debug: pie border settings',{ borderColor, borderWidthBase, borderWidth });
    const showPerc=!!controls.showPercents;
    const showFrame=!!controls.showFrame;
    pieDebug('Debug: pie showFrame state',{showFrame, chartType:type});
    ensurePieLegendControlPlacement();
    const showLegend=controls.showLegend !== false;
    pieDebug('Debug: pie showLegend state',{showLegend, chartType:type});
    const startDeg=parseFloat(controls.startAngle)||0;
    const data = typeof state.hot?.getIncludedDataMatrix === 'function'
      ? state.hot.getIncludedDataMatrix()
      : (Shared.hot?.getIncludedDataMatrix ? Shared.hot.getIncludedDataMatrix(state.hot) : []);
    if(!isResizePreview){
      // Admit statistics against the included observations and analysis
      // settings, not against a previous rendering's table signature.
      primePieStatsComputation({ matrix: data, reason: 'draw-data' });
    }


    // Pie and Donut are explicit exclusions from the Cartesian transaction.
    // Clear only this owner's derived stacked publication before rendering an
    // excluded mode so stale Lock metadata cannot survive a mode transition.
    if(type!=='stacked' && !pieGraphHidden){
      Shared.cartesianLayout?.clearPublishedLayout?.(state.svgBox, {
        tabId: execution?.tabId || drawSession?.tabId || drawTabId || drawOptions?.tabId || null,
        component: 'pie'
      });
    }

    if(type==='stacked'){
      const header=data[0]||[];
      const barColumns=header.slice(1).map((label,index)=>({ label, index: index+1 }))
        .filter(column=>column.label!=null && String(column.label).trim()!=='');
      const barHeaders=barColumns.map(column=>column.label);
      const segmentLabels=[];
      const segmentValues=[];
      for(let r=1;r<data.length;r++){
        if((r & 255) === 0 && !(await checkpoint())){
          return false;
        }
        const row=data[r];
        const seg=row?.[0];
        if(seg==null || seg==='') continue;
        const vals=barColumns.map(column=>{
          const value=Shared.dataTransforms.toFiniteNumber(row[column.index]);
          return Number.isFinite(value)?value:0;
        });
        // As with radial proportions, zero-only categories are retained in
        // the source table but have no drawable segment or legend entry.
        if(!vals.some(value=>value!==0)) continue;
        segmentLabels.push(String(seg));
        segmentValues.push(vals);
      }
      if(!barHeaders.length||!segmentLabels.length){
        if(typeof Shared.renderPlotNotice === 'function'){
          Shared.renderPlotNotice(plotEl, Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : null, { resetAspect: true, show: true });
        }else if(!pieGraphHidden){
          plotEl.innerHTML='<i>Add data to the input table to generate a plot.</i>';
        }
        chartStyle.publishPreparedFontSize(fontInfo, pieFontSizeVal);
        return true;
      }
      const barTotals=barHeaders.map((_,barIndex)=>segmentValues.reduce((sum,row)=>sum+(row[barIndex]||0),0));
      const totalLabels = controls.showTotal ? barTotals.map(formatPieTotalLabel) : [];
      ensurePieColorsIfNeeded(segmentLabels);
      const palette = getDefaultPalette();
      const stackedLegendEntries = showLegend ? segmentLabels.map((lab,i)=>({
        label: lab,
        fill: state.colors[lab] || palette[i % palette.length],
        key: lab,
        editable: true
      })) : [];
      const stackedLegendLayout = chartStyle.computeLegendLayout({
        entries: stackedLegendEntries,
        legendLayout: controls.legendLayout,
        fontStyles: pieFontStyles,
        svgBox: state.svgBox,
        fontSize: fs,
        viewportHeight: drawableFrame.height,
        scaleInfo: styleScaleInfo,
        onSwatchClick: handlePieLegendSwatchClick
      });
      const stackedLegendVisible = showLegend && stackedLegendLayout.renderer.entries.length > 0;
      state.legendWidth = stackedLegendVisible ? Math.ceil(stackedLegendLayout.renderer.width) : 0;

      const stackedLegendGap = stackedLegendVisible ? stackedLegendLayout.legendGapPx : 0;
      const stackedLegendMarkerSize = stackedLegendVisible ? stackedLegendLayout.renderer.swatchSize : 0;
      pieDebug('Debug: pie stacked legend metrics',{
        legendWidth: state.legendWidth,
        legendGap: stackedLegendGap,
        legendMarkerSize: stackedLegendMarkerSize,
        entryCount: stackedLegendLayout.renderer.entries.length,
        legendVisible: stackedLegendVisible
      });
      if(!pieGraphHidden){
        plotEl.style.display='flex';
        plotEl.style.alignItems='flex-start';
      }
      const baseSvgWidth=Math.max(50,drawableFrame.width||50);
      const svgHeight=Math.max(50,drawableFrame.height||50);
      const stackedLegendWidthForMargin = stackedLegendVisible ? stackedLegendLayout.legendWidthForMargin : 0;
      // Stacked mode is Cartesian. The canonical SVG/user frame is never
      // widened for a legend; legend visibility is a derived envelope concern.
      const svgWidth=baseSvgWidth;
      const svg=document.createElementNS(NS,'svg');
      svg.setAttribute('width',String(svgWidth));
      svg.setAttribute('height',String(svgHeight));
      svg.setAttribute('viewBox',`0 0 ${svgWidth} ${svgHeight}`);
      svg.setAttribute('data-pie-base-width', String(baseSvgWidth));
      svg.setAttribute('data-pie-base-height', String(svgHeight));
      applyPieSvgDefaults(svg, { isResizePreview });
      stampPieParameterObservables(svg, drawSession);
      framePublication = Shared.framePublication.stage({
        container: plotEl,
        frame: svg,
        publishedId: 'pieSvg',
        component: 'pie',
        tabId: drawTabId,
        canCommit: () => execution?.isCurrent?.() !== false
          && (!drawSession || isPieSessionActive(drawSession))
          && isPieDrawGenerationCurrent(drawSession, drawGeneration)
      });
      const doc = svg.ownerDocument || global.document;
      const barLayer = doc?.createElementNS ? doc.createElementNS(NS,'g') : null;
      const axisLayer = doc?.createElementNS ? doc.createElementNS(NS,'g') : null;
      const labelLayer = doc?.createElementNS ? doc.createElementNS(NS,'g') : null;
      if(barLayer){
        barLayer.dataset.layer = 'pie-data';
        svg.appendChild(barLayer);
      }
      if(axisLayer){
        axisLayer.dataset.layer = 'pie-axis';
        svg.appendChild(axisLayer);
      }
      if(labelLayer){
        labelLayer.dataset.layer = 'pie-labels';
        // Append after bars and axes so text stays on top
        svg.appendChild(labelLayer);
      }
      if(!isResizePreview && fontControls && typeof fontControls.enableForSvg === 'function'){
        fontControls.enableForSvg(svg,{ scopeId: 'pie', tabId: drawTabId });
        pieDebug('Debug: pie fontControls enableForSvg invoked',{ width: svgWidth, height: svgHeight });
      } else if(!isResizePreview) {
        pieDebug('Debug: pie fontControls enableForSvg missing',{ hasFontControls: !!fontControls });
      }
      const axisSettings = ensureAxisSettings();
      const axisStrokeWidthBase = axisSettings.strokeWidth;
      const axisStrokeWidth = chartStyle.scaleStrokeWidth(axisStrokeWidthBase, styleScaleInfo, { context: 'pie-axis', min: 0, exact: true});
      const axisMetrics = chartStyle.createAxisMetrics(fontInfo.px, styleScaleInfo, axisStrokeWidth);
      const axisStroke = axisSettings.color || '#000';
      const manualIntervalY = getAxisTickInterval('y');
      const axisTickTools = chartStyle.axisTicks || null;
      const buildAxisScale = opts => {
        if(axisTickTools && typeof axisTickTools.buildScale === 'function'){
          return axisTickTools.buildScale(opts);
        }
        const min = Number.isFinite(opts?.manualMin) ? opts.manualMin : Number(opts?.dataMin) || 0;
        const max = Number.isFinite(opts?.manualMax) ? opts.manualMax : Number(opts?.dataMax) || min + 1;
        return { min, max, ticks: [min, max], step: Math.max((max - min) || 1, 1) };
      };
      const yTickTarget = chartStyle.estimateTickCount(svgHeight, { axis: 'y', fallback: 6 });
      const percentScale = buildAxisScale({
        dataMin: 0,
        dataMax: 100,
        manualMin: 0,
        manualMax: 100,
        targetTickCount: yTickTarget,
        fixedStep: Number.isFinite(manualIntervalY) && manualIntervalY > 0 ? manualIntervalY : undefined
      });
      const percentTicks = percentScale.ticks.map(t => Math.max(0, Math.min(100, t)));
      pieDebug('Debug: pie stacked axis stroke',{ axisStrokeWidthBase, axisStrokeWidth, axisStroke, manualIntervalY });
      const yTickLabels=percentTicks.map(v=>`${Number.isInteger(v) ? v : Number(v).toFixed(1)}%`);
      const fallbackTickFont = chartStyle.makeFont(fs);
      const fallbackTickFontSize = Number.isFinite(Number(fs)) ? Number(fs) : 12;
      const xTickMeasureProfile = (chartStyle && typeof chartStyle.resolveScopedLabelMeasureFont === 'function')
        ? chartStyle.resolveScopedLabelMeasureFont({ styles: pieFontStyles, role: 'xTick', fallbackPx: fs })
        : { fontSpec: fallbackTickFont, fontSizePx: fallbackTickFontSize };
      const yTickMeasureProfile = (chartStyle && typeof chartStyle.resolveScopedLabelMeasureFont === 'function')
        ? chartStyle.resolveScopedLabelMeasureFont({ styles: pieFontStyles, role: 'yTick', fallbackPx: fs })
        : { fontSpec: fallbackTickFont, fontSizePx: fallbackTickFontSize };
      const axisPresentation = Shared.cartesianAxisPresentation.fromControls(controls);
      const categoryLabelsVisible = Shared.cartesianAxisPresentation.visibleAxes(axisPresentation).x;
      const xMajorTickLength = getAxisMajorTickLength('x') ?? axisMetrics.tickLength;
      const tickFont=yTickMeasureProfile.fontSpec;
      const yLabelWidths=yTickLabels.map(lbl=>chartStyle.measureText(lbl,tickFont));
      const maxYLabelWidth=Math.max(...yLabelWidths,0);
      const yTitleText=String(state.axisTitleOverrides?.['stacked.y'] ?? 'Percentage');
      const hasYTitle = yTitleText.trim().length > 0;
      const yMarginRequirements = chartStyle.computeCartesianMarginRequirements({
        fontSize: fs,
        legendWidth: 0,
        maxYLabelWidth,
        hasYTitle,
        axisMetrics,
        xTickLabels: []
      });
      const stackedAxisTitleReserve = Math.max(0, (Number(axisMetrics.axisTitleGap) || 0) + fs);
      const stackedBaseBottom = Math.max(0, Number(yMarginRequirements.baselineMargins.bottom || 0) - stackedAxisTitleReserve);
      let margin = {
        ...yMarginRequirements.baselineMargins,
        bottom: stackedBaseBottom
      };
      let chartWidth=Math.max(20,baseSvgWidth-margin.left-margin.right);
      let chartHeight=Math.max(20,svgHeight-margin.top-margin.bottom);
      const categoryEndpointInset = barHeaders.length ? chartWidth / (barHeaders.length * 2) : 0;
      const categoryMarginRequirements = chartStyle.computeCartesianMarginRequirements({
        fontSize:fs,
        legendWidth:0,
        maxYLabelWidth,
        hasYTitle,
        axisMetrics,
        xTickLabels:barHeaders,
        xTickMeasureFont:xTickMeasureProfile.fontSpec,
        xTickStartInset:categoryEndpointInset,
        xTickEndInset:categoryEndpointInset
      });
      let requiredMargins = {
        ...yMarginRequirements.requiredMargins,
        bottom: stackedBaseBottom
      };
      const manualXAxisLabelAngle = getXAxisTickLabelAngle(drawSession);
      const previousRotate = manualXAxisLabelAngle === null && state.xTickRotateVertical === true;
      const bottomLayout=chartStyle.computeBottomLayout({
        labels:barHeaders,
        fontSize:fs,
        labelMeasureFont:xTickMeasureProfile.fontSpec,
        labelFontSizePx:xTickMeasureProfile.fontSizePx,
        plotWidth:chartWidth,
        baseBottom:stackedBaseBottom,
        axisMetrics,
        preservePlotRail:true,
        manualLabelRotationAngleDeg:manualXAxisLabelAngle,
        bottomReserveMode:'projected-tick-label',
        includeAxisTitleReserve:false,
        labelRotationAngleDeg:45,
        rotationHysteresis:{
          previousRotate,
          enterRatio:1.01,
          exitRatio:0.96
        }
      });
      if(manualXAxisLabelAngle === null){
        state.xTickRotateVertical = bottomLayout.shouldRotate === true;
      }
      requiredMargins.bottom = Math.max(stackedBaseBottom, Number(bottomLayout.requiredBottom) || stackedBaseBottom);
      const requiredBottomViewportExtension = Math.max(0, Math.ceil(requiredMargins.bottom - stackedBaseBottom));
      const categoryEndpointLeftReserve = Math.max(
        0,
        Number(categoryMarginRequirements.requiredMargins.left || 0) - Number(yMarginRequirements.requiredMargins.left || 0)
      );
      const categoryEndpointRightReserve = Math.max(
        0,
        Number(categoryMarginRequirements.requiredMargins.right || 0) - Number(yMarginRequirements.requiredMargins.right || 0)
      );
      const rotatedXLabelEndpointInsets = chartStyle.resolveRotatedXAxisEndpointInsets(bottomLayout, {
        left: margin.left,
        right: margin.right
      });
      // A total is a series label, not a categorical axis tick. Measure and
      // reserve its own rail before the Cartesian transaction; it remains
      // visible when the axes are hidden and does not change the plot rails.
      const totalFontSize = Math.max(8,fs*0.9);
      const totalMeasureFont = chartStyle.resolveScopedLabelMeasureFont({
        styles: pieFontStyles, role: 'seriesLabel', fallbackPx: totalFontSize
      });
      const totalLayout = totalLabels.length ? chartStyle.computeBottomLayout({
        labels: totalLabels, fontSize: totalFontSize,
        labelMeasureFont: totalMeasureFont.fontSpec, labelFontSizePx: totalMeasureFont.fontSizePx,
        plotWidth: chartWidth, baseBottom: totalMeasureFont.fontSizePx + axisMetrics.outerPadding,
        axisMetrics: {...axisMetrics, tickLength:0, tickLabelGap:0},
        preservePlotRail:true, includeAxisTitleReserve:false,
        manualLabelRotationAngleDeg:0
      }) : null;
      const categoryLabelOffset = xMajorTickLength + axisMetrics.tickLabelGap
        + (Shared.computeAxisLabelYOffset ? Shared.computeAxisLabelYOffset(fs,xMajorTickLength,axisMetrics.tickLabelGap) : 0);
      // Reserve a complete label rail below the painted perimeter or the
      // projected category labels. The rail starts at the text top; the
      // alphabetic baseline is one measured font size farther down. The
      // legacy tick-label hanging approximation is not a top anchor.
      // Ordinary padding is independent of perimeter visibility. Reserve
      // additional clearance only for an authored stroke wider than that
      // rail, retaining it while the stroke is dormant as well.
      const categoryExtent=categoryLabelsVisible
        ? categoryLabelOffset+bottomLayout.tickLabelFontSize+bottomLayout.activeExtra : 0;
      const totalTopOffset=Math.max(categoryExtent+axisMetrics.outerPadding,
        perimeterPaint.width/2+axisMetrics.tickLabelGap);
      const totalLabelBaseline=totalTopOffset+totalMeasureFont.fontSizePx;
      const totalReserveOffset = totalTopOffset + (categoryLabelsVisible
        ? Math.max(0,bottomLayout.reservedExtra-bottomLayout.activeExtra) : 0);
      const pieLayoutOwner = {
        tabId: execution?.tabId || drawSession?.tabId || drawTabId || drawOptions?.tabId || null,
        component: 'pie',
        generation: Number(execution?.owner?.sessionGeneration) || null
      };
      const pieAspectData = state.svgBox?.dataset || {};
      const pieTitleBlocks = {
        graphTitle: pieGraphTitleLayout,
        xTitle: chartStyle.resolveTitleBlockLayout({ text: '', role: 'xTitle', styles: pieFontStyles, fallbackPx: fs }),
        yTitle: chartStyle.resolveTitleBlockLayout({ text: yTitleText, role: 'yTitle', styles: pieFontStyles, fallbackPx: fs })
      };
      const pieCartesianTransaction = pieAspectData.resizerAspectLocked === 'true'
        ? state.svgBox?.__sharedResizableBoxApi?.getCartesianLayoutTransaction?.({ resizePhase: drawOptions?.resizePhase })
        : null;
      const lockedPieGeometry = pieAspectData.resizerAspectLocked === 'true'
        ? Shared.cartesianLayout?.resolveLockedRenderGeometry?.({
            userFrame: { width: baseSvgWidth, height: svgHeight },
            transaction: pieCartesianTransaction
          })
        : null;
      if(lockedPieGeometry?.valid === true){
        margin = { ...lockedPieGeometry.margins };
        chartWidth = lockedPieGeometry.plotRect.width;
        chartHeight = lockedPieGeometry.plotRect.height;
      }
      // Cartesian planning translates the plot down for each added title line.
      // Keep the title attached to its original top rail while the plot moves.
      const stackedTitleAnchorY = margin.top / 2;
      const stackedAuxiliaryReserves = [
        {
          name: 'category-leading-flat',
          side: 'left',
          amount: categoryEndpointLeftReserve,
          behavior: 'max',
          group: 'category-leading'
        },
        {
          name: 'category-leading-rotated',
          side: 'left',
          amount: bottomLayout.shouldRotate ? rotatedXLabelEndpointInsets.left : 0,
          behavior: 'max',
          group: 'category-leading'
        },
        {
          name: 'category-trailing',
          side: 'right',
          amount: Math.max(categoryEndpointRightReserve, rotatedXLabelEndpointInsets.right),
          behavior: 'external'
        }
      ];
      if(totalLayout){
        const halfBand = chartWidth / (2 * totalLabels.length);
        const firstWidth = totalLayout.widths[0] || 0;
        const lastWidth = totalLayout.widths[totalLayout.widths.length-1] || 0;
        const leftInset = Math.max(firstWidth/2+axisMetrics.outerPadding-margin.left-halfBand,0);
        const rightInset = Math.max(lastWidth/2+axisMetrics.outerPadding-margin.right-halfBand,0);
        stackedAuxiliaryReserves.push(
          {name:'stacked-total-labels',side:'bottom',amount:Math.max(0,totalReserveOffset+totalLayout.requiredBottom-requiredMargins.bottom),behavior:'stack'},
          {name:'stacked-total-leading',side:'left',amount:leftInset,behavior:'max',group:'category-leading'},
          {name:'stacked-total-trailing',side:'right',amount:Math.max(0,rightInset-Math.max(categoryEndpointRightReserve,rotatedXLabelEndpointInsets.right)),behavior:'external'}
        );
      }
      const importedFrameLayout=resolveAxisSettingsForOwner(drawSession).cartesianFrameLayout;
      let pieCartesianPlan = Shared.cartesianLayout?.planCartesianLayout?.({
        owner: pieLayoutOwner,
        userFrame: { width: baseSvgWidth, height: svgHeight },
        baselineMargins: importedFrameLayout?.baselineMargins||margin,
        requiredMargins,
        axisFrameModel: importedFrameLayout?.axisFrameModel,
        titleBlocks: pieTitleBlocks,
        auxiliaryReserves: stackedAuxiliaryReserves,
        externalExtensions: { right: stackedLegendWidthForMargin },
        orientation: 'normal',
        lock: {
          enabled: pieAspectData.resizerAspectLocked === 'true',
          targetRatio: Number(pieAspectData.resizerCartesianPlotRatio) || null,
          drive: pieAspectData.resizerLastAxis === 'x' ? 'width' : (pieAspectData.resizerLastAxis === 'y' ? 'height' : 'both')
        },
        minimumPlot: { width: 20, height: 20 },
        rounding: { mode: 'none', precision: 6 }
      }) || null;
      if(pieCartesianPlan&&consumePiePrismAxisLengthTarget(pieCartesianPlan,drawSession,
        {width:baseSvgWidth,height:svgHeight},state.svgBox)) return false;
      if(pieCartesianPlan){
        margin = {
          left: pieCartesianPlan.plotRect.x,
          top: pieCartesianPlan.plotRect.y,
          right: baseSvgWidth - pieCartesianPlan.plotRect.x - pieCartesianPlan.plotRect.width,
          bottom: svgHeight - pieCartesianPlan.plotRect.y - pieCartesianPlan.plotRect.height
        };
        chartWidth = pieCartesianPlan.plotRect.width;
        chartHeight = pieCartesianPlan.plotRect.height;
      }
      const pieTitleShiftX = pieCartesianPlan?.plotTranslation?.x || 0;
      // Rotated category labels grow outward from the first category rail. They
      // no longer shift or shrink the stacked data rectangle.
      const categoricalPlotStart = margin.left;
      const categoricalChartWidth = chartWidth;
      const yAxisX = categoricalPlotStart;
      const plotRightX = margin.left + chartWidth;
      const stackedContentViewport = chartStyle.stageGraphContentViewport({
        svgBox: state.svgBox,
        plot: plotEl,
        svg,
        baseWidth: baseSvgWidth,
        baseHeight: svgHeight,
        rightWidth: pieCartesianPlan?.contentEnvelope?.extensionRight || stackedLegendWidthForMargin,
        leftWidth: pieCartesianPlan?.contentEnvelope?.extensionLeft || 0,
        topHeight: pieCartesianPlan?.contentEnvelope?.extensionTop || 0,
        bottomHeight: pieCartesianPlan?.contentEnvelope?.extensionBottom || requiredBottomViewportExtension,
        legendWidth: stackedLegendWidthForMargin
      });
      pieDebug('Debug: pie stacked Cartesian layout', {
        owner: pieLayoutOwner,
        margin,
        requiredMargins,
        chartWidth,
        chartHeight,
        rotated: state.xTickRotateVertical === true,
        categoryEndpointLeftReserve,
        categoryEndpointRightReserve,
        requiredBottomViewportExtension,
        envelope: pieCartesianPlan?.contentEnvelope || null
      });
      const tickLen=axisMetrics.tickLength;
      const yMajorTickLength = getAxisMajorTickLength('y') ?? tickLen;
      const tickGap=axisMetrics.tickLabelGap;
      const axis=document.createElementNS(NS,'g');
      const axisHost = axisLayer || svg;
      axisHost.appendChild(axis);
      const minorTickStyle = chartStyle.resolveMinorTickStyle({ tickLength: tickLen, strokeWidth: axisStrokeWidth });
      const minorSubdivisionsY = chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings('y', drawSession)?.minorTickSubdivisions);
      const minorTicksY = (getOwnedMinorTickSettings('y', drawSession)?.minorTicks === true)
        ? chartStyle.computeMinorTickPositions({
            axisLengthPx: chartHeight,
            majorTicks: percentScale.ticks,
            min: Number.isFinite(percentScale.min) ? percentScale.min : 0,
            max: Number.isFinite(percentScale.max) ? percentScale.max : 100,
            scale: 'linear',
            majorStep: percentScale.step,
            extent: getOwnedMinorTickSettings('y', drawSession)?.minorTickExtent,
            subdivisions: minorSubdivisionsY,
            spacing: getOwnedMinorTickSettings('y', drawSession)?.minorTickSpacing,
            notation: getOwnedMinorTickSettings('y', drawSession)?.notation
          }).filter(value => value >= 0 && value <= 100)
        : [];
      const stackBands=planPieStackBands(categoricalPlotStart,categoricalChartWidth,barHeaders.length,fontScale,controls.stackWidthFraction);
      const barWidth=stackBands[0]?.width||0;
      const axisPlan = Shared.cartesianAxisPresentation.plan(axisPresentation, {
        plotRect: { x: yAxisX, y: margin.top, width: categoricalChartWidth, height: chartHeight },
        xTicks: stackBands.map(band=>band.center),
        yTicks: percentTicks.map(value => margin.top + chartHeight - chartHeight * value / 100),
        yUnitPx: chartHeight / 100,
        yMinorTicks: minorTicksY.map(value => margin.top + chartHeight - chartHeight * value / 100),
        yMinorTickLength: minorTickStyle.length,
        xTickLength: xMajorTickLength, yTickLength: yMajorTickLength,
        numericX: false
      });
      const axisRoles = Shared.cartesianAxisPresentation.createRoleGroups(axis, axisPresentation, { gap: axisPlan?.offsets.x });
      const yAxis=document.createElementNS(NS,'line'); yAxis.setAttribute('x1',yAxisX); yAxis.setAttribute('y1',margin.top); yAxis.setAttribute('x2',yAxisX); yAxis.setAttribute('y2',margin.top+chartHeight); yAxis.setAttribute('stroke',axisStroke); yAxis.setAttribute('stroke-width',axisStrokeWidth); axisRoles.y.appendChild(yAxis);
      const xAxis=document.createElementNS(NS,'line'); xAxis.setAttribute('x1',yAxisX); xAxis.setAttribute('y1',margin.top+chartHeight); xAxis.setAttribute('x2',plotRightX); xAxis.setAttribute('y2',margin.top+chartHeight); xAxis.setAttribute('stroke',axisStroke); xAxis.setAttribute('stroke-width',axisStrokeWidth); axisRoles.x.appendChild(xAxis);
      Shared.cartesianAxisPresentation.paint(axisPlan, { parent: axis, stroke: axisStroke, strokeWidth: axisStrokeWidth });
      const axisControlConfig = axisName => buildPieAxisControlConfig(axisName, drawSession, {
        effectiveTickInterval: axisName === 'y' ? percentScale.step : null
      });
      if(axisControls && typeof axisControls.registerAxisElement === 'function'){
        if(axisRoles.visible.x) axisControls.registerAxisElement(xAxis, axisControlConfig('x'));
        if(axisRoles.visible.y) axisControls.registerAxisElement(yAxis, axisControlConfig('y'));
      }
      let stackedYTickCount = 0;
      if(minorTicksY.length){
        minorTicksY.forEach(value => {
          const y=margin.top+chartHeight-(chartHeight*value/100);
          const tick=document.createElementNS(NS,'line');
          tick.setAttribute('x1',yAxisX + (axisPresentation.frameStyle === 'inward' ? minorTickStyle.length : -minorTickStyle.length));
          tick.setAttribute('y1',y);
          tick.setAttribute('x2',yAxisX);
          tick.setAttribute('y2',y);
          tick.setAttribute('stroke',axisStroke);
          tick.setAttribute('stroke-width',minorTickStyle.strokeWidth);
          tick.setAttribute('stroke-linecap',minorTickStyle.strokeLinecap);
          tick.setAttribute('opacity',String(minorTickStyle.opacity));
          tick.setAttribute('data-pie-axis-minor-target','1');
          tick.setAttribute('data-axis-minor-tick','y');
          axisRoles.y.appendChild(tick);
        });
      }
      percentTicks.forEach(t=>{
        const y=margin.top+chartHeight-(chartHeight*t/100);
        const tick=document.createElementNS(NS,'line');
        tick.setAttribute('x1',yAxisX+(axisPresentation.frameStyle === 'inward' ? yMajorTickLength : -yMajorTickLength));
        tick.setAttribute('y1',y);
        tick.setAttribute('x2',yAxisX);
        tick.setAttribute('y2',y);
        tick.setAttribute('stroke',axisStroke);
        tick.setAttribute('stroke-width',axisStrokeWidth);
        tick.setAttribute('data-pie-axis-style-target','1');
        axisRoles.y.appendChild(tick);
        const txt=document.createElementNS(NS,'text');
        txt.setAttribute('x',yAxisX-(yMajorTickLength+tickGap));
        txt.setAttribute('y',y);
        txt.setAttribute('text-anchor','end');
        txt.setAttribute('dominant-baseline','middle');
        txt.setAttribute('font-size',fs);
        txt.textContent=`${Number.isInteger(t)?t:t.toFixed(1)}%`;
        markFontEditable(txt,'yTick');
        stackedYTickCount+=1;
        axisRoles.y.appendChild(txt);
      });
      const yTitleX=yAxisX-(maxYLabelWidth+yMajorTickLength+tickGap+axisMetrics.axisTitleGap+fs*0.5)-pieTitleShiftX;
      const yTitle=document.createElementNS(NS,'text');
      yTitle.setAttribute('x',yTitleX);
      yTitle.setAttribute('y',margin.top+chartHeight/2);
      yTitle.setAttribute('text-anchor','middle');
      yTitle.setAttribute('transform',`rotate(-90 ${yTitleX} ${margin.top+chartHeight/2})`);
      yTitle.setAttribute('font-size',fs);
      yTitle.textContent=yTitleText;
      yTitle.dataset.pieAxisTitleKey = 'stacked.y';
      markFontEditable(yTitle,'yTitle','yTitle');
      bindPieAxisTitleInlineInteraction(yTitle, drawSession, 'stacked.y');
      axisRoles.yTitle.appendChild(yTitle);
      let stackedPercentFontSize=fs;
      if(showPerc){
        const percentFont=chartStyle.makeFont(fs);
        const horizontalPadding=Math.max(1,Math.round(2*fontScale));
        const labelMaxWidth=Math.max(0,barWidth-horizontalPadding*2);
        let widestLabelWidth=0;
        let widestLabelText='';
        barTotals.forEach((total,barIndex)=>{
          if(!(total>0)){ return; }
          segmentValues.forEach(row=>{
            const value=row[barIndex]||0;
            const frac=value/total;
            if(!(frac>0)){ return; }
            const labelText=(frac*100).toFixed(1)+'%';
            const measuredWidth=chartStyle.measureText(labelText,percentFont);
            if(measuredWidth>widestLabelWidth){
              widestLabelWidth=measuredWidth;
              widestLabelText=labelText;
            }
          });
        });
        if(widestLabelWidth>0 && labelMaxWidth>0){
          const widthScale=Math.min(1,labelMaxWidth/widestLabelWidth);
          stackedPercentFontSize=Math.max(1,fs*widthScale);
        }
        if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
          pieDebug('Debug: pie stacked percentage font auto-fit',{
            baseFontSize: fs,
            appliedFontSize: stackedPercentFontSize,
            barWidth,
            labelMaxWidth,
            widestLabelText,
            widestLabelWidth
          });
        }
      }
      const xLabels=[];
      pieDebug('Debug: pie stacked layout metrics',{svgWidth,svgHeight,chartWidth,chartHeight,barCount:barHeaders.length,barWidth,fontScale,stackWidthFraction:controls.stackWidthFraction});
      let stackedXTickCount = 0;
      for(let j = 0; j < barHeaders.length; j += 1){
        if((j & 15) === 0 && !(await checkpoint())){
          return false;
        }
        const bh = barHeaders[j];
        const topDown=controls.stackOrder==='top-down';
        let edge=topDown?margin.top:margin.top+chartHeight;
        const total=barTotals[j]||0;
        segmentLabels.forEach((lab,i)=>{
          const val=segmentValues[i][j]||0;
          const frac=total?val/total:0;
          const h=chartHeight*frac;
          if(h===0) return;
          const y=topDown?edge:edge-h;
          edge+=topDown?h:-h;
          const rect=document.createElementNS(NS,'rect');
          rect.setAttribute('x',stackBands[j].left);
          rect.setAttribute('y',y);
          rect.setAttribute('width',barWidth);
          rect.setAttribute('height',h);
          const fillColor = state.colors[lab] || palette[i % palette.length];
          rect.setAttribute('fill', fillColor);
          rect.setAttribute('data-pie-trace', '1');
          rect.setAttribute('data-pie-trace-label', String(lab));
          rect.setAttribute('data-pie-trace-mode', 'stacked');
          if(borderWidth > 0){
            rect.setAttribute('stroke', borderColor);
            rect.setAttribute('stroke-width', borderWidth);
            rect.setAttribute('stroke-linejoin', 'round');
          }
          if(!isResizePreview){
            rect.style.cursor = 'pointer';
            rect.addEventListener('click', evt => {
              try{ evt.stopPropagation(); }catch(_err){}
              showPieTraceFormatControls(evt.currentTarget);
            });
          }
          (barLayer||svg).appendChild(rect);
          if(showPerc && frac>0 && labelLayer){
            const txt=document.createElementNS(NS,'text');
            txt.setAttribute('x',stackBands[j].center);
            txt.setAttribute('y',y+h/2);
            txt.setAttribute('text-anchor','middle');
            txt.setAttribute('dominant-baseline','middle');
            txt.setAttribute('font-size',stackedPercentFontSize);
            txt.textContent=(frac*100).toFixed(1)+'%';
            markFontEditable(txt,'annotation',`stacked-annotation-${j}-${i}`);
            labelLayer.appendChild(txt);
          }
        });
        if(total>0&&barWidth>0){
          appendPiePerimeter(barLayer||svg,'rect',{
            x:stackBands[j].left,y:margin.top,width:barWidth,height:chartHeight
          },perimeterPaint);
        }
        const lbl=document.createElementNS(NS,'text');
        const lx=stackBands[j].center;
        const xTick=document.createElementNS(NS,'line');
        xTick.setAttribute('x1',lx);
        xTick.setAttribute('y1',margin.top+chartHeight);
        xTick.setAttribute('x2',lx);
        xTick.setAttribute('y2',margin.top+chartHeight+(axisPresentation.frameStyle === 'inward' ? -xMajorTickLength : xMajorTickLength));
        xTick.setAttribute('stroke',axisStroke);
        xTick.setAttribute('stroke-width',axisStrokeWidth);
        xTick.setAttribute('data-pie-axis-style-target','1');
        axisRoles.x.appendChild(xTick);
        const ly=margin.top+chartHeight+categoryLabelOffset;
        lbl.setAttribute('x',lx);
        lbl.setAttribute('y',ly);
        lbl.setAttribute('text-anchor','middle');
        lbl.setAttribute('font-size',fs);
        Shared.applyTextBaseline && Shared.applyTextBaseline(lbl,'hanging',fs);
        lbl.textContent=bh;
        markFontEditable(lbl,'xTick');
        stackedXTickCount+=1;
        axisRoles.x.appendChild(lbl);
        xLabels.push(lbl);
        if(totalLayout){
          const totalLabel=document.createElementNS(NS,'text');
          totalLabel.setAttribute('x',lx);
          totalLabel.setAttribute('y',margin.top+chartHeight+totalLabelBaseline);
          totalLabel.setAttribute('text-anchor','middle');
          totalLabel.setAttribute('font-size',totalFontSize);
          totalLabel.setAttribute('data-pie-total-label','1');
          totalLabel.textContent=totalLabels[j];
          markFontEditable(totalLabel,'seriesLabel','series-'+j);
          (labelLayer||svg).appendChild(totalLabel);
        }
      }
      pieDebug('Debug: pie stacked font tick binding',{ stackedXTickCount, stackedYTickCount });
      chartStyle.applyLabelOrientation(xLabels, chartStyle.resolveXAxisLabelOrientation(bottomLayout, manualXAxisLabelAngle));
      // Legend now rendered inside the SVG so it can be repositioned.
      let stackedLegendGroup = null;
      let stackedLegendMetrics = null;
      if(stackedLegendVisible){
        const legendRenderer = stackedLegendLayout.renderer;
        const defaultLegendX = baseSvgWidth + stackedLegendLayout.legendGapPx;
        const defaultLegendY = margin.top + (legendRenderer.baselineOffset || 0);
        stackedLegendMetrics = {
          width: svgWidth,
          height: svgHeight,
          reserveOriginX: baseSvgWidth,
          reserveOriginY: margin.top,
          reserveScaleX: stackedLegendLayout.legendGapPx,
          reserveScaleY: chartHeight,
          legacyOriginX: plotRightX,
          legacyOriginY: margin.top
        };
        stackedLegendGroup = drawPieLegend(svg, stackedLegendLayout, { x: defaultLegendX, y: defaultLegendY }, stackedLegendMetrics, drawSession);
        if(!stackedLegendGroup){
          pieDebug('Debug: pie legend skipped',{ legendVisible: stackedLegendVisible, segmentCount: segmentLabels.length, reason: 'draw-failed' });
        }
      }else{
        pieDebug('Debug: pie legend skipped',{ legendVisible: stackedLegendVisible, segmentCount: segmentLabels.length });
      }
      if(axis.parentNode !== (axisLayer || svg)){
        (axisLayer || svg).appendChild(axis);
      }
      const pieAxisOwnerTabId = drawSession?.tabId || drawTabId || getPieProjectionTabId() || null;
      Shared.visualProjection?.bind?.(
        axis.querySelectorAll('[data-axis-control="1"], [data-frame-edge], [data-pie-axis-style-target="1"]'),
        {
          component: 'pie',
          channel: 'axis',
          tabId: pieAxisOwnerTabId,
          strokeWidthBase: axisStrokeWidthBase,
          renderedStrokeWidth: axisStrokeWidth
        }
      );
      Shared.visualProjection?.bind?.(axis.querySelectorAll('[data-pie-axis-minor-target="1"]'), {
        component: 'pie',
        channel: 'axis',
        tabId: pieAxisOwnerTabId,
        strokeWidthBase: axisStrokeWidthBase,
        renderedStrokeWidth: minorTickStyle.strokeWidth
      });
      const defaultTitleX = yAxisX+categoricalChartWidth/2;
      const defaultTitleY = stackedTitleAnchorY;
      const titlePos = state.labelPositions?.title;
      const title=document.createElementNS(NS,'text');
      title.setAttribute('x', titlePos?.x ?? defaultTitleX);
      title.setAttribute('y', titlePos?.y ?? defaultTitleY);
      title.setAttribute('text-anchor','middle');
      title.setAttribute('font-size',fs);
      title.textContent=state.titleText;
      markFontEditable(title,'graphTitle','graphTitle');
      if(!isResizePreview){ bindPieTitleInlineInteraction(title, drawSession); }
      // Enable drag for title
      if(!isResizePreview && typeof Shared.enableLabelDrag === 'function'){
        Shared.enableLabelDrag(title, svg, {
          onDragEnd: pos => {
            patchPieLabelPosition(drawSession, 'title', { x: pos.x, y: pos.y }, { reason: 'pie-stacked-title-position' });
            pieDebug('Debug: pie title position saved', pos);
          }
        });
      }
      svg.appendChild(title);
      Shared.cartesianAxisPresentation?.positionTitle?.(title, 'title', titlePos, { x: yAxisX, y: margin.top, width: categoricalChartWidth, height: chartHeight }, axisStrokeWidth);
      renderPiePlotStatsAnnotation(svg, data, controls, {
        left: yAxisX,
        top: margin.top,
        width: categoricalChartWidth,
        height: chartHeight,
        fontSize: fs
      }, drawSession);
      Shared.visualProjection?.bind?.(svg.querySelectorAll('[data-pie-trace="1"]'), {
        component: 'pie',
        channel: 'trace-border',
        tabId: execution?.tabId || drawSession?.tabId || drawTabId || drawOptions?.tabId || null,
        strokeWidthBase: borderWidthBase,
        renderedStrokeWidth: borderWidth,
        properties: ['stroke', 'strokeWidth']
      });
      const stackedRenderWidth = Math.max(baseSvgWidth, pieCartesianPlan?.contentEnvelope?.maxX || baseSvgWidth);
      const stackedRenderHeight = Math.max(svgHeight, pieCartesianPlan?.contentEnvelope?.maxY || svgHeight);
      ensureGraphViewport(svg, {
        padding: Math.max(fs, 14),
        debugLabel: 'pie-stacked-graph',
        baseViewport: { width: stackedRenderWidth, height: stackedRenderHeight },
        fitContent: false,
        remeasure: false
      });
      if(!(await checkpoint())){
        return false;
      }
      const measuredStackedViewport = stackedContentViewport.measure?.() || stackedContentViewport.getViewport?.() || null;
      if(pieCartesianPlan && measuredStackedViewport){
        pieCartesianPlan = Shared.cartesianLayout.planCartesianLayout({
          owner: pieLayoutOwner,
          userFrame: pieCartesianPlan.userFrame,
          baselineMargins: pieCartesianPlan.baselineMargins,
          requiredMargins: pieCartesianPlan.requiredMargins,
          axisFrameModel: pieCartesianPlan.axisFrameModel,
          titleBlocks: pieTitleBlocks,
          auxiliaryReserves: stackedAuxiliaryReserves,
          externalExtensions: { right: stackedLegendWidthForMargin },
          orientation: 'normal',
          lock: pieCartesianPlan.lock,
          minimumPlot: pieCartesianPlan.minimumPlot,
          contentBounds: measuredStackedViewport.renderedContentBounds || {
            minX: measuredStackedViewport.minX,
            minY: measuredStackedViewport.minY,
            maxX: measuredStackedViewport.maxX,
            maxY: measuredStackedViewport.maxY
          },
          rounding: { mode: 'none', precision: 6 }
        });
      }
      const pieLayoutPublished = pieCartesianPlan
        ? Shared.cartesianLayout?.publishCartesianLayout?.(state.svgBox, pieCartesianPlan, {
            tabId: pieLayoutOwner.tabId,
            component: 'pie',
            generation: pieLayoutOwner.generation,
            resizePhase: drawOptions?.resizePhase || null,
            canCommit: () => execution?.isCurrent?.() !== false
              && (!drawSession || isPieSessionActive(drawSession))
              && isPieDrawGenerationCurrent(drawSession, drawGeneration),
            projectionTarget: svg,
            commitFrame: () => framePublication.commit(),
            presentation: stackedContentViewport
          })
        : false;
      if(pieCartesianPlan && !pieLayoutPublished){
        return false;
      }
      if(pieLayoutPublished && !pieGraphHidden){
        consumePiePrismAxisLengthTarget(pieCartesianPlan, drawSession, null, state.svgBox, svg);
      }
      if(!pieCartesianPlan){
        if(!framePublication.commit()) return false;
        if(!pieGraphHidden){
          stackedContentViewport.commit();
        }
      }
      chartStyle.publishPreparedFontSize(fontInfo, pieFontSizeVal);
      if(!isResizePreview && !pieGraphHidden){
        registerPieTraceKeyboardPoints(plotEl, svg, drawSession?.tabId || drawTabId || null);
      }
      if(stackedLegendGroup){
        if(isResizePreview){
          constrainPieLegendPreview(stackedLegendGroup, svg);
        }else{
          bindPieLegendInteractions(stackedLegendGroup, svg, drawSession, {
            ...stackedLegendMetrics,
            deferInitialConstraint: false
          });
        }
      }
      return true;
    }

    const header=data[0]||[];
    const allLabels=[];
    const seriesColumnsRaw=[];
    for(let c=1;c<header.length;c+=1){
      const colLabel=header[c] || `Column ${c+1}`;
      if(colLabel==null || String(colLabel).trim()===''){
        continue;
      }
      seriesColumnsRaw.push({ index: c, label: String(colLabel), values: [] });
    }
    for(let r=1;r<data.length;r+=1){
      const row=data[r];
      if(!row || row[0]==null || row[0]===''){
        continue;
      }
      allLabels.push(String(row[0]));
      seriesColumnsRaw.forEach(series=>{
        const rawVal=row[series.index];
        const numVal=Shared.dataTransforms.toFiniteNumber(rawVal);
        series.values.push(isNaN(numVal)?0:numVal);
      });
    }
    // Prism does not create a slice or legend entry for a category whose
    // values are zero in every rendered pie. Keep the raw table unchanged for
    // statistics, but build the radial projection from non-zero categories.
    const categoryIndices=allLabels.map((_label,index)=>index).filter(index => seriesColumnsRaw.some(series => {
      const value=series.values[index];
      return typeof value === 'number' && isFinite(value) && value !== 0;
    }));
    const labels=categoryIndices.map(index=>allLabels[index]);
    const seriesColumns=seriesColumnsRaw
      .filter(series=>series.values.some(v=>typeof v==='number' && isFinite(v) && v!==0))
      .map(series=>({ ...series, values: categoryIndices.map(index=>series.values[index]) }));
    if(!seriesColumns.length || !labels.length){
      if(typeof Shared.renderPlotNotice === 'function'){
        Shared.renderPlotNotice(plotEl, Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : null, { resetAspect: true, show: true });
      }else if(!pieGraphHidden){
        plotEl.innerHTML='<i>Add data to the input table to generate a plot.</i>';
      }
      chartStyle.publishPreparedFontSize(fontInfo, pieFontSizeVal);
      return true;
    }
    ensurePieColorsIfNeeded(labels);
    const palette2 = getDefaultPalette();
    const radialLegendEntries = showLegend ? labels.map((lab,i)=>({
      label: lab,
      fill: state.colors[lab] || palette2[i % palette2.length],
      key: lab,
      editable: true
    })) : [];
    const radialLegendLayout = chartStyle.computeLegendLayout({
      entries: radialLegendEntries,
      legendLayout: controls.legendLayout,
      fontStyles: pieFontStyles,
      svgBox: state.svgBox,
      fontSize: fs,
      viewportHeight: drawableFrame.height,
      scaleInfo: styleScaleInfo,
      onSwatchClick: handlePieLegendSwatchClick
    });
    const radialLegendVisible = showLegend && radialLegendLayout.renderer.entries.length > 0;
    const chartCount = seriesColumns.length;
    let rows = 1;
    let cols = chartCount;
    if(chartCount === 3 || chartCount === 4){
      rows = 2;
      cols = 2;
    }else if(chartCount > 4){
      rows = Math.ceil(Math.sqrt(chartCount));
      cols = Math.ceil(chartCount / rows);
    }
    const seriesLabelOffset = fs * 1.05;
    const seriesLabelDescender = Math.max(2, fs * 0.35);
    const seriesLabelBottomPadding = Math.max(2, fs * 0.3);
    const radialTopClearance = fs * 0.2;
    const radialBottomClearance = seriesLabelOffset + seriesLabelDescender + seriesLabelBottomPadding;
    state.legendWidth = radialLegendVisible ? Math.ceil(radialLegendLayout.renderer.width) : 0;
    const radialLegendMargin = radialLegendVisible ? Math.max(radialLegendLayout.legendGapPx, Math.round(8 * fontScale)) : 0;
    const radialLegendGap = radialLegendVisible ? radialLegendLayout.legendGapPx : 0;
    const radialLegendMarkerSize = radialLegendVisible ? radialLegendLayout.renderer.swatchSize : 0;
    pieDebug('Debug: pie radial legend metrics',{
      legendWidth: state.legendWidth,
      legendGap: radialLegendGap,
      legendMarkerSize: radialLegendMarkerSize,
      entryCount: radialLegendLayout.renderer.entries.length,
      legendVisible: radialLegendVisible
    });
    if(!pieGraphHidden){
      plotEl.style.display='flex';
      plotEl.style.alignItems='flex-start';
    }
    const plotWidth=Math.max(50,drawableFrame.width||50);
    const plotHeight=Math.max(50,drawableFrame.height||50);
    const horizontalEdgePadding = chartStyle.resolveGraphHorizontalEdgePadding
      ? chartStyle.resolveGraphHorizontalEdgePadding()
      : 8;
    const legendReservedWidth = radialLegendVisible
      ? radialLegendLayout.legendWidthForMargin + horizontalEdgePadding
      : 0;
    const importedRadialDiameter = Number(drawSession?.state?.prismRadialDiameterPx);
    const hasImportedRadialDiameter = Number.isFinite(importedRadialDiameter) && importedRadialDiameter > 0;
    const importedRadialSizeFloor = hasImportedRadialDiameter
      ? importedRadialDiameter + horizontalEdgePadding * 2 : 0;
    let svgWidth=chartStyle.computeLegendViewport({
      baseWidth:plotWidth,
      baseHeight:plotHeight,
      legendWidth:legendReservedWidth
    }).width;
    const importedRadialWidthFloor = hasImportedRadialDiameter
      ? importedRadialSizeFloor * cols + legendReservedWidth
      : importedRadialSizeFloor;
    svgWidth = Math.max(svgWidth, importedRadialWidthFloor);
    // Reserve the circle and its actual label clearance for each grid row.
    // The former font multiplier added empty space above imported pies.
    const importedRadialHeightFloor = hasImportedRadialDiameter
      ? fs * 4.2 + rows * (importedRadialDiameter + radialTopClearance + radialBottomClearance)
      : 0;
    const baseSvgHeight=Math.max(
      50,
      plotHeight,
      importedRadialHeightFloor
    );
    const svgHeight=baseSvgHeight + pieGraphTitleAdditionalExtent;
    pieDebug('Debug: pie radial layout metrics', {
      plotWidth,
      plotHeight,
      svgWidth,
      svgHeight,
      legendWidth: state.legendWidth,
      legendMargin: radialLegendMargin,
      chartType: type,
      legendVisible: radialLegendVisible
    });
    const svg=document.createElementNS(NS,'svg');
    svg.setAttribute('width',String(svgWidth));
    svg.setAttribute('height',String(svgHeight));
    svg.setAttribute('viewBox',`0 0 ${svgWidth} ${svgHeight}`);
    svg.setAttribute('data-pie-base-width', String(plotWidth));
    svg.setAttribute('data-pie-base-height', String(baseSvgHeight));
    applyPieSvgDefaults(svg, { isResizePreview });
    stampPieParameterObservables(svg, drawSession);
    const svgWrapper=document.createElement('div');
    svgWrapper.style.flex='1 1 auto';
    svgWrapper.style.width='100%';
    svgWrapper.style.minWidth='0';
    svgWrapper.style.display='flex';
    svgWrapper.style.alignItems='flex-start';
    svgWrapper.style.justifyContent='center';
    svg.style.display='block';
    svg.style.minWidth='0';
    svgWrapper.appendChild(svg);
    framePublication = Shared.framePublication.stage({
      container: plotEl,
      frame: svgWrapper,
      publishedNode: svg,
      publishedId: 'pieSvg',
      component: 'pie',
      tabId: drawTabId,
      canCommit: () => execution?.isCurrent?.() !== false
        && (!drawSession || isPieSessionActive(drawSession))
        && isPieDrawGenerationCurrent(drawSession, drawGeneration)
    });
    const doc = svg.ownerDocument || global.document;
    const radialDataLayer = doc?.createElementNS ? doc.createElementNS(NS,'g') : null;
    const radialLabelLayer = doc?.createElementNS ? doc.createElementNS(NS,'g') : null;
    if(radialDataLayer){
      radialDataLayer.dataset.layer = 'pie-data';
      svg.appendChild(radialDataLayer);
    }
    if(radialLabelLayer){
      radialLabelLayer.dataset.layer = 'pie-labels';
      svg.appendChild(radialLabelLayer);
    }
    if(!isResizePreview && fontControls && typeof fontControls.enableForSvg === 'function'){
      fontControls.enableForSvg(svg,{ scopeId: 'pie', tabId: drawTabId });
      pieDebug('Debug: pie fontControls enableForSvg invoked',{ width: svgWidth, height: svgHeight });
    } else if(!isResizePreview) {
      pieDebug('Debug: pie fontControls enableForSvg missing',{ hasFontControls: !!fontControls });
    }
    const axisStrokeWidthBase = getAxisStrokeWidthBase();
    const axisStrokeWidth = chartStyle.scaleStrokeWidth(axisStrokeWidthBase, styleScaleInfo, { context: 'pie-axis', min: 0, exact: true });
    const frameStroke = '#000';

    const contentLeft = 0;
    const contentRight = Math.max(contentLeft + 50, svgWidth - legendReservedWidth);
    const contentWidth = Math.max(50, contentRight - contentLeft);
    const contentTop=fs*2 + pieGraphTitleAdditionalExtent;
    const contentBottom=svgHeight-fs*2.2;
    const contentHeight=Math.max(10,contentBottom-contentTop);
    const colWidth=contentWidth/Math.max(1,cols);
    const rowHeight=contentHeight/Math.max(1,rows);
    const rHoriz=colWidth*0.35;
    const rVert=rowHeight*0.35;
    const minReadableRadius = 10;
    const minSafeRadius = 2;
    let r=Math.max(minReadableRadius,Math.min(rHoriz,rVert));
    const centers=[];
    seriesColumns.forEach((_series,idx)=>{
      const row=Math.floor(idx/cols);
      const col=idx%cols;
      const cx=contentLeft + colWidth*(col+0.5);
      const cy=contentTop+rowHeight*(row+0.5)
        + (hasImportedRadialDiameter ? (radialTopClearance - radialBottomClearance) / 2 : 0);
      centers.push({ cx, cy });
    });
    // Compute a safe common radius so all pies and labels stay
    // fully inside the SVG bounds.
    const requestedRadialRadius = hasImportedRadialDiameter
      ? importedRadialDiameter / 2
      : r;
    let maxSafeRadialRadius = requestedRadialRadius;
    if(centers.length){
      const leftLimit=contentLeft + horizontalEdgePadding;
      const rightLimit=contentRight - horizontalEdgePadding; // keep charts clear of the legend lane
      const topLimit=contentTop + fs*0.2;
      const bottomLimit=contentBottom; // respect bottom chart padding
      let maxAllowedR=requestedRadialRadius;
      centers.forEach(center=>{
        if(!center){ return; }
        let localMax=requestedRadialRadius;
        // Keep circle inside left/right bounds
        localMax=Math.min(localMax, center.cx-leftLimit);
        localMax=Math.min(localMax, rightLimit-center.cx);
        // Keep circle and label inside top/bottom bounds
        localMax=Math.min(localMax, center.cy-topLimit);
        localMax=Math.min(localMax, bottomLimit-center.cy-seriesLabelOffset-seriesLabelDescender-seriesLabelBottomPadding);
        if(localMax<maxAllowedR){
          maxAllowedR=localMax;
        }
      });
      if(Number.isFinite(maxAllowedR)){
        maxSafeRadialRadius = Math.max(minSafeRadius, maxAllowedR);
        r=Math.max(minSafeRadius,Math.min(requestedRadialRadius,maxAllowedR));
      }
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        pieDebug('Debug: pie radial radius constraints',{
          requestedRadius: Math.max(minReadableRadius,Math.min(rHoriz,rVert)),
          maxAllowedR,
          appliedRadius: r,
          chartCount,
          rows,
          cols
        });
      }
    }
    if(hasImportedRadialDiameter){
      r = Math.min(importedRadialDiameter / 2, maxSafeRadialRadius);
    }
    if(type==='donut' && !hasImportedRadialDiameter){
      r=r*0.9;
    }
    const effectiveR=r;
    const effectiveInnerR=type==='donut' ? effectiveR*0.5 : 0;
    const radialPercentSlices = [];
    seriesColumns.forEach((series,seriesIndex)=>{
      const center=centers[seriesIndex] || { cx: svgWidth/2, cy: contentTop+contentHeight/2 };
      const cx=center.cx;
      const cy=center.cy;
      const sum=series.values.reduce((a,b)=>a+b,0) || 1;
      let startAngle=startDeg*Math.PI/180;
      labels.forEach((lab,i)=>{
        const v=series.values[i] || 0;
        const frac=v/sum;
        const endAngle=startAngle+2*Math.PI*frac;
        const x1=cx + effectiveR*Math.cos(startAngle);
        const y1=cy + effectiveR*Math.sin(startAngle);
        const x2=cx + effectiveR*Math.cos(endAngle);
        const y2=cy + effectiveR*Math.sin(endAngle);
        const largeArc = (endAngle-startAngle) > Math.PI ? 1 : 0;
        const path=document.createElementNS(NS,'path');
        if(effectiveInnerR>0){
          const x1i=cx + effectiveInnerR*Math.cos(startAngle);
          const y1i=cy + effectiveInnerR*Math.sin(startAngle);
          const x2i=cx + effectiveInnerR*Math.cos(endAngle);
          const y2i=cy + effectiveInnerR*Math.sin(endAngle);
          const d=`M ${x1} ${y1} A ${effectiveR} ${effectiveR} 0 ${largeArc} 1 ${x2} ${y2} L ${x2i} ${y2i} A ${effectiveInnerR} ${effectiveInnerR} 0 ${largeArc} 0 ${x1i} ${y1i} Z`;
          path.setAttribute('d',d);
        } else {
          const d=`M ${cx} ${cy} L ${x1} ${y1} A ${effectiveR} ${effectiveR} 0 ${largeArc} 1 ${x2} ${y2} Z`;
          path.setAttribute('d',d);
        }
        const fillColor = state.colors[lab] || palette2[i % palette2.length];
        path.setAttribute('fill', fillColor);
        path.setAttribute('data-pie-trace', '1');
        path.setAttribute('data-pie-trace-label', String(lab));
        path.setAttribute('data-pie-trace-mode', type === 'donut' ? 'donut' : 'pie');
        if(borderWidth > 0){
          path.setAttribute('stroke', borderColor);
          path.setAttribute('stroke-width', borderWidth);
          path.setAttribute('stroke-linejoin', 'round');
        }
        if(!isResizePreview){
          path.style.cursor = 'pointer';
          path.addEventListener('click', evt => {
            try{ evt.stopPropagation(); }catch(_err){}
            showPieTraceFormatControls(evt.currentTarget);
          });
        }
        (radialDataLayer || svg).appendChild(path);
        if(showPerc && frac>0){
          radialPercentSlices.push({
            seriesIndex,
            sliceIndex: i,
            text: (frac*100).toFixed(1)+'%',
            cx,
            cy,
            startAngle,
            endAngle,
            innerRadius: effectiveInnerR,
            outerRadius: effectiveR,
            preferredRadius: effectiveInnerR>0 ? (effectiveR+effectiveInnerR)/2 : effectiveR*0.58
          });
        }
        startAngle=endAngle;
      });
      appendPiePerimeter(radialDataLayer||svg,'circle',{cx,cy,r:effectiveR},perimeterPaint);
      const seriesLabel=document.createElementNS(NS,'text');
      seriesLabel.setAttribute('x',cx);
      const seriesLabelY = cy + effectiveR + seriesLabelOffset;
      seriesLabel.setAttribute('y',seriesLabelY);
      seriesLabel.setAttribute('text-anchor','middle');
      seriesLabel.setAttribute('font-size',Math.max(8,fs*0.9));
      const totalVisible = controls.showTotal;
      seriesLabel.textContent = totalVisible === true
        ? formatPieTotalLabel(series.values.reduce((sum, value) => sum + (Number(value) || 0), 0))
        : series.label;
      markFontEditable(seriesLabel,'seriesLabel',`series-${seriesIndex}`);
      (radialLabelLayer || svg).appendChild(seriesLabel);
    });
    const percentLayout = showPerc
      ? computeRadialPercentLabelLayout({
          slices: radialPercentSlices,
          baseFontSize: fs,
          fontScale
        })
      : null;
    if(showPerc && percentLayout){
      percentLayout.placements.forEach(placement => {
        const txt=document.createElementNS(NS,'text');
        txt.setAttribute('x',placement.x);
        txt.setAttribute('y',placement.y);
        txt.setAttribute('text-anchor','middle');
        txt.setAttribute('dominant-baseline','middle');
        txt.setAttribute('font-size',percentLayout.fontSize);
        txt.textContent=placement.text;
        markFontEditable(txt,'annotation',`pie-annotation-${placement.seriesIndex}-${placement.sliceIndex}`);
        (radialLabelLayer || svg).appendChild(txt);
      });
    }
    if(showFrame){
      chartStyle.drawPlotFrame({ svg, margin: { top: 0, right: 0, bottom: 0, left: 0 }, plotW: plotWidth, plotH: svgHeight, stroke: frameStroke, strokeWidth: axisStrokeWidth, sides: ['top','right','bottom','left'] });
    }
    const defaultTitleX = contentLeft + contentWidth/2;
    const defaultTitleY = fs*1.2;
    const titlePos = state.labelPositions?.title;

    // Convert relative positions to absolute if needed
    let absoluteTitleX = defaultTitleX;
    let absoluteTitleY = defaultTitleY;
    if (titlePos) {
      if (titlePos.relX !== undefined && titlePos.relY !== undefined) {
        // Use relative positioning
        absoluteTitleX = titlePos.relX * svgWidth;
        absoluteTitleY = titlePos.relY * svgHeight;
      } else if (titlePos.x !== undefined && titlePos.y !== undefined) {
        // Use absolute positioning (backward compatibility)
        absoluteTitleX = titlePos.x;
        absoluteTitleY = titlePos.y;
      }
    }

    const title=document.createElementNS(NS,'text');
    title.setAttribute('x', absoluteTitleX);
    title.setAttribute('y', absoluteTitleY);
    title.setAttribute('text-anchor','middle');
    title.setAttribute('font-size',fs);
    title.textContent=state.titleText;
    markFontEditable(title,'graphTitle','graphTitle');
    if(!isResizePreview){
      bindPieTitleInlineInteraction(title, drawSession);
      bindPieRadialTitleDragInteraction(title, svg, drawSession);
    }
    svg.appendChild(title);
    Shared.cartesianAxisPresentation?.positionTitle?.(title, 'title', titlePos, { x: contentLeft, y: contentTop, width: contentWidth, height: contentHeight }, axisStrokeWidth);
    renderPiePlotStatsAnnotation(svg, data, controls, {
      left: contentLeft,
      top: contentTop,
      width: contentWidth,
      height: contentHeight,
      fontSize: fs
    }, drawSession);
    let radialLegendGroup = null;
    let radialLegendMetrics = null;
    if(radialLegendVisible){

      let defaultLegendX = contentRight + radialLegendLayout.legendGapPx;
      if(!Number.isFinite(defaultLegendX) || defaultLegendX < 0){
        defaultLegendX = 0;
      }
      const defaultLegendY = resolvePieRadialLegendDefaultY(contentTop, contentHeight, radialLegendLayout);
      radialLegendMetrics = {
        width: svgWidth,
        height: svgHeight,
        reserveOriginX: contentRight,
        reserveOriginY: contentTop,
        reserveScaleX: radialLegendLayout.legendGapPx,
        reserveScaleY: contentHeight,
        legacyOriginX: 0,
        legacyOriginY: 0
      };
      radialLegendGroup = drawPieLegend(svg, radialLegendLayout, { x: defaultLegendX, y: defaultLegendY }, radialLegendMetrics, drawSession);
      if(!radialLegendGroup){
        pieDebug('Debug: pie legend skipped',{ legendVisible: radialLegendVisible, chartType: type, itemCount: labels.length, reason: 'draw-failed' });
      }
    }else{
      pieDebug('Debug: pie legend skipped',{ legendVisible: radialLegendVisible, chartType: type, itemCount: labels.length });
    }
    Shared.visualProjection?.bind?.(svg.querySelectorAll('[data-pie-trace="1"]'), {
      component: 'pie',
      channel: 'trace-border',
      tabId: execution?.tabId || drawSession?.tabId || drawTabId || drawOptions?.tabId || null,
      strokeWidthBase: borderWidthBase,
      renderedStrokeWidth: borderWidth,
      properties: ['stroke', 'strokeWidth']
    });
    ensureGraphViewport(svg, {
      padding: Math.max(fs, 14),
      debugLabel: 'pie-graph',
      baseViewport: { width: svgWidth, height: svgHeight },
      fitContent: false,
      remeasure: false
    });
    const legendViewport = chartStyle.stageGraphContentViewport({
      svgBox:state.svgBox,
      plot:plotEl,
      svg,
      baseWidth:plotWidth,
      baseHeight:plotHeight,
      legendWidth:legendReservedWidth,
      bottomHeight:pieGraphTitleAdditionalExtent,
      contentBounds: {
        minX: 0,
        minY: 0,
        maxX: svgWidth,
        maxY: svgHeight
      },
      refineLegendVerticalReserve: false
    });
    if(!(await checkpoint()) || !framePublication.commit()){
      return false;
    }
    if(!pieGraphHidden){
      legendViewport.commit();
    }
    chartStyle.publishPreparedFontSize(fontInfo, pieFontSizeVal);
    if(isResizePreview){
      stampPieRadialResizePreview(svg, drawSession, drawableFrame);
      stampPieLegendDragMetrics(radialLegendGroup, radialLegendMetrics || {});
    }
    if(radialLegendGroup){
      if(isResizePreview){
        constrainPieLegendPreview(radialLegendGroup, svg);
      }else{
        bindPieLegendInteractions(radialLegendGroup, svg, drawSession, {
          ...radialLegendMetrics,
          deferInitialConstraint: false
        });
      }
    }
    if(!isResizePreview && !pieGraphHidden){
      registerPieTraceKeyboardPoints(plotEl, svg, drawSession?.tabId || drawTabId || null);
    }
    return true;
    }finally{
      framePublication?.cleanup();
    }
  }
  pie.draw = async function drawPiePublic(options = {}){
    const drawSession = ensurePieSessionOwnershipShape(getPieSessionForDrawOptions(options, { reason: options?.reason || 'pie-draw' }));
    const normalizedOptions = sanitizePieDrawOptions(options, {
      tabId: drawSession?.tabId || options?.tabId || getPieProjectionTabId() || null,
      reason: options?.reason || 'pie-draw'
    });
    const nextReason = normalizedOptions.reason || 'pie-draw';
    if(drawSession && !isPieSessionActive(drawSession)){
      drawSession.state.drawPending = true;
      drawSession.updatedAt = Date.now();
      return;
    }
    const drawTabId = normalizedOptions.tabId || drawSession?.tabId || getPieProjectionTabId() || null;
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('pie', { ...normalizedOptions, tabId: drawTabId, reason: nextReason })){
      pieDebug('Debug: pie draw suppressed by lifecycle', { reason: nextReason, tabId: drawTabId });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'pie', tabId: drawTabId, action: 'draw-suppressed', reason: nextReason, details: { source: 'pie.draw', renderImpact: resolvePieRenderImpact(normalizedOptions), viewOnly: isPiePresentationDraw(normalizedOptions) } });
      return;
    }
    Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'pie', tabId: drawTabId, action: 'draw-executed', reason: nextReason, details: { source: 'pie.draw', renderImpact: resolvePieRenderImpact(normalizedOptions), viewOnly: isPiePresentationDraw(normalizedOptions) } });
    const overlayTabId = drawSession?.tabId || drawTabId || null;
    const overlayRequested = (normalizedOptions.force === true || normalizedOptions.forceOverlay === true) && normalizedOptions.silentOverlay !== true;
    const overlayForced = overlayRequested && !pieOverlayController?.isActive?.({ tabId: overlayTabId })
      ? pieOverlayController?.force(nextReason, { tabId: overlayTabId })
      : false;
    if(overlayForced){
      await Shared.jobs?.nextFrame?.();
      await Shared.jobs?.nextFrame?.();
    }
    return runPieOwnedDraw(normalizedOptions, drawSession);
  };
  pie.cancelCurrentDraw = function cancelCurrentDraw(meta = {}){
    const tabId = meta?.tabId || getPieProjectionTabId() || null;
    const owner = getPieSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'pie-draw-cancel' }, { create: false })
      || getActivePieSessionForState();
    const drawGeneration = bumpPieDrawGeneration(owner);
    try{ pie.__asyncScope?.cancelAllForTab?.(tabId, meta?.reason || 'pie-draw-cancel'); }catch(_err){}
    pieOverlayController?.resolve({ reason: meta?.reason || 'cancelled', tabId });
    pieDebug('Debug: pie draw cancelled', { tabId, drawGeneration });
    return true;
  };
  function ensurePieDomBindings(tabLike, meta = {}){
    if(typeof Shared.workspaceTabs?.ensureActiveDomBindings !== 'function'){
      return false;
    }
    const result = Shared.workspaceTabs.ensureActiveDomBindings({
      componentKey: 'pie',
      tabLike: tabLike || null,
      meta,
      sentinelSelector: '#pieHot',
      getCurrentRoot: () => state.root || null,
      getCurrentSentinel: () => pie.__domSentinel || null,
      rebind: info => {
        const nextTabId = info?.tab?.id || info?.tabId || (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || null;
        state.root = info?.root || resolvePieRoot(info?.tab || tabLike || null);
        bindPieSessionForTab(info?.tab || nextTabId || tabLike || null, {
          tab: info?.tab || null,
          tabId: nextTabId || null,
          root: state.root || null,
          reason: meta?.reason || 'workspace-dom-rebind'
        }, { apply: false });
        if(meta?.liveDomFastPath === true || meta?.liveDomReuse === true || meta?.passiveControls === true){
          pie.__boundTabId = nextTabId || getPieProjectionTabId() || null;
          state.svgBox = state.root?.querySelector?.('#pieGraphPanel .svgbox') || state.svgBox || null;
          syncPieSessionRefsFromActive();
          syncPieSessionManagersFromActive();
          pie.__domSentinel = info?.mountedSentinel || getPieNodeById('pieHot');
          pie.ready = true;
          pieDebug('Debug: pie passive DOM rebind', { tabId: getPieProjectionTabId() || null });
          return;
        }
        pie.ready = false;
        pie.init({ root: state.root || undefined, tabId: nextTabId || null, reason: 'workspace-dom-rebind' });
      }
    });
    return !!result?.rebound;
  }

  function initNotes(){
    const diagramArea = queryPieRoot('#pieGraphPanel .diagram-area');
    const graphPanel = getPieNodeById('pieGraphPanel');
    let stack = queryPieRoot('#pieGraphPanel .pie-plot-stack');
    if(!stack && diagramArea){
      const svgBox = diagramArea.querySelector('.svgbox');
      if(svgBox){
        stack = document.createElement('div');
        stack.className = 'pie-plot-stack graph-plot-stack';
        const configOptions = diagramArea.querySelector('.config-panel');
        if(configOptions){
          diagramArea.insertBefore(stack, configOptions);
        }else{
          diagramArea.appendChild(stack);
        }
        stack.appendChild(svgBox);
      }
    }
    if(!stack){
      stack = diagramArea || graphPanel;
    }
    if(!stack){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        pieDebug('Debug: pie notes mount skipped (missing stack)');
      }
      return;
    }
    const misplaced = graphPanel?.querySelector?.('[data-notes-id="pie-notes"]');
    if(misplaced && misplaced.parentElement !== stack){
      misplaced.remove();
    }
    notesState.control = Shared.componentLifecycle?.ensureOwnedNotesControl?.({
      componentKey: 'pie',
      ownerTabId: getPieProjectionTabId() || null,
      container: stack,
      notesState,
      control: notesState.control,
      id: 'pie-notes',
      scopeId: 'pie',
      fontKey: 'notes',
      canUseControl: canUsePieNotesControl,
      unavailableMessage: 'pie notes helper unavailable',
      applyToControl: control => {
        control.setValue(notesState.text || '');
        control.setOpen(!!notesState.open);
      },
      onChange: value => {
        notesState.text = value == null ? '' : String(value);
        capturePieSessionStateFromActive(getPieProjectionSession({ reason: 'pie-projection-mutation' }), {
          reason: 'notes-change',
          captureStats: false,
          syncControls: false
        });
      },
      onToggle: open => {
        notesState.open = !!open;
        capturePieSessionStateFromActive(getPieProjectionSession({ reason: 'pie-projection-mutation' }), {
          reason: 'notes-toggle',
          captureStats: false,
          syncControls: false
        });
      }
    }) || notesState.control || null;
    syncPieSessionRefsFromActive();
  }
  pie.save = () => global.Main?.fileActions?.save?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };
  pie.saveAs = () => global.Main?.fileActions?.saveAs?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };
  pie.open = () => global.Main?.fileActions?.open?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };

  pie.init = function init(options = {}){
    const targetTabId = options?.tabId || getPieProjectionTabId() || null;
    const targetRoot = options?.root || resolvePieRoot(targetTabId || null) || state.root || null;
    bindPieSessionForTab(targetTabId || options?.tab || null, {
      ...(options || {}),
      tabId: targetTabId || null,
      root: targetRoot || null,
      reason: options?.reason || 'pie-init'
    }, { apply: false });
    if(pie.ready && (!targetTabId || pie.__boundTabId === targetTabId) && (!targetRoot || state.root === targetRoot)){
      pieDebug('Debug: Components.pie.init skipped (already ready)', { tabId: getPieProjectionTabId() || null });
      return;
    }
    if(pie.ready){
      pieDebug('Debug: Components.pie.init rebinding', { previousTabId: getPieProjectionTabId() || null, targetTabId, reason: options?.reason || 'init' });
      pie.ready = false;
    }
    pie.__boundTabId = targetTabId || null;
    pieDebug('Debug: Components.pie.init', { tabId: getPieProjectionTabId() || null });
    state.root = targetRoot || resolvePieRoot();
    if(projectedPieSession){
      projectedPieSession.root = state.root || projectedPieSession.root || null;
      projectedPieSession.refs.root = state.root || projectedPieSession.refs.root || null;
    }
    // Placeholder to avoid early resizer callbacks failing
    state.scheduleDraw = ()=>{};
    const schedulePieLayoutDraw = (meta) => {
      const resizeState = normalizePieResizeState();
      const phase = resizeState.phase;
      const muteUntil = Number(resizeState.observeMuteUntil) || 0;
      if(phase === 'move' || (phase === 'observe' && resizeState.dragging)){
        return;
      }
      if(Date.now() <= muteUntil){
        pieDebug('Debug: pie layout draw muted during resize finalize window', {
          phase: phase || null,
          muteUntil
        });
        return;
      }
      // Forward the componentLayout scheduleMeta so panel-drag user resizes keep
      // their userInitiated flag through the tab-scoped scheduler's suppression gate.
      const layoutOptions = meta && typeof meta === 'object' ? meta : {};
      scheduleActivePieDraw({
        ...layoutOptions,
        renderImpact: layoutOptions.renderImpact || 'layout'
      });
    };
    const schedulePieResizeDraw = phase => {
      const resizeState = updatePieResizeStateForPhase(phase);
      const currentPhase = typeof phase === 'string' ? phase : '';
      if(
        currentPhase === 'observe'
        && (resizeState.dragging || Date.now() <= (Number(resizeState.observeMuteUntil) || 0))
      ){
        return;
      }
      if(PIE_RESIZE_FINALIZE_PHASES.has(currentPhase) && finalizePieRadialResizePreview()){
        return;
      }
      // Route through the shared view-refresh contract so resize redraws carry
      // userInitiated/forceDraw and survive the post-restore suppression after reopen.
      schedulePieViewRefresh('resize', {
        resizePhase: currentPhase || null,
        renderImpact: 'layout',
        force: PIE_RESIZE_FINALIZE_PHASES.has(currentPhase),
        silentOverlay: true
      });
    };
    state.layout = Shared.componentLayout?.createStandardPanels({
      componentName: 'pie',
        tabId: targetTabId || undefined,
        root: state.root || undefined,
        reason: options?.reason || 'pie-init',
        selectors: {
          tablePanel: '#pieTablePanel',
          graphPanel: '#pieGraphPanel',
          panelResizer: '#piePanelResizer',
          hotWrapper: '#pieHotWrapper',
          hotContainer: '#pieHot',
          svgBox: () => queryPieRoot('#pieGraphPanel .svgbox'),
          resizeTarget: () => queryPieRoot('#pieGraphPanel .svgbox')
        },
        scheduleDraw: schedulePieLayoutDraw,
        preserveGraphContent: false,
        panelSyncOptions: {
          disableAutoWidthClamp: true,
          lockGraphPanelWidth: false
        },
        resizableBoxOptions: {
          // Only stacked Pie is Cartesian. Resolve capability from the explicit
          // owner session so a sibling Pie/Donut tab cannot affect this resizer.
          cartesianLayoutTransactionEnabled: context => {
            const ownerTabId = String(context?.tabId || '').trim();
            if(!ownerTabId){
              return false;
            }
            const ownerSession = getPieSession(ownerTabId, {
              tabId: ownerTabId,
              reason: 'pie-resizer-cartesian-capability'
            }, { create: false });
            return ownerSession?.state?.controls?.chartType === 'stacked';
          },
          // Pie publishes exact geometry for every live horizontal frame.
          liveViewportLockAxes: ['y'],
          onResize: phase => {
            pieDebug('Debug: pie layout onResize schedule trigger', { phase });
            schedulePieResizeDraw(phase);
          }
        },
        onMinSvgWidth: value => {
        state.minSvgWidth = Math.max(0, Number(value) || 0);
        pieDebug('Debug: pie layout min width update', { value: state.minSvgWidth });
      }
    });
    state.svgBox = state.layout?.elements?.svgBox || state.svgBox;
    state.layout?.setScheduleDraw?.(schedulePieLayoutDraw);
    state.layout?.syncPanels?.();
    ensurePieLegendControlPlacement();
    Shared.componentLifecycle?.scheduleComponentFrame?.(pie, 'pie', {
      tabId: getPieProjectionTabId() || null,
      reason: 'pie-legend-placement'
    }, () => ensurePieLegendControlPlacement());
    initHot();
    initControls();
    initNotes();
    primePieStatsComputation({ matrix: getPieStatsDataMatrix(), reason: 'init' });
    const runPieDrawCycle = async (drawOptions = {}) => {
      const drawTabId = drawOptions?.tabId || getPieProjectionTabId() || null;
      const ownerSession = drawTabId
        ? getPieSession(drawTabId, { tabId: drawTabId, reason: 'pie-draw-owner' }, { create: false })
        : getActivePieSessionForState();
      const normalizedOptions = sanitizePieDrawOptions(drawOptions, {
        tabId: ownerSession?.tabId || drawTabId || null,
        reason: drawOptions?.reason || 'pie-draw'
      });
      return runPieOwnedDraw(normalizedOptions, ownerSession);
    };
    const schedulePieBase = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(pie, 'pie', runPieDrawCycle, { reason: 'pie-draw-frame' })
      : runPieDrawCycle;
    const schedulePieInstrumented = drawOptions => {
      const ownerTabId = drawOptions?.tabId || getPieProjectionTabId() || null;
      const ownerSession = ownerTabId
        ? getPieSession(ownerTabId, { tabId: ownerTabId, reason: 'pie-scheduled-draw-owner' }, { create: false })
        : getActivePieSessionForState();
      const nextOptions = sanitizePieDrawOptions(drawOptions || {}, {
        tabId: ownerSession?.tabId || ownerTabId || null,
        reason: drawOptions?.reason || 'pie-scheduled-draw'
      });
      if(
        nextOptions.silentOverlay !== true
        && (nextOptions.force === true || nextOptions.forceOverlay === true || nextOptions.importTransactionFinal === true)
      ){
        pieOverlayController?.force(nextOptions.reason || 'render', {
          tabId: nextOptions.tabId || getPieProjectionTabId() || null,
          message: 'Rendering proportion graph...'
        });
      }
      const runSchedule = () => schedulePieBase(nextOptions);
      if(Shared.componentLifecycle?.runDrawWithOverlayPaintGate?.({
        component: pie,
        componentKey: 'pie',
        options: nextOptions,
        tabId: nextOptions.tabId || getPieProjectionTabId() || null,
        reason: nextOptions.reason || 'render',
        overlayController: pieOverlayController,
        delayForOverlay: nextOptions.silentOverlay !== true,
        debugLog: pieDebug,
        run: runSchedule
      })){
        return true;
      }
      return runSchedule();
    };
    state.scheduleDraw = Shared.workspaceTabs?.createTabScopedScheduler
      ? Shared.workspaceTabs.createTabScopedScheduler({
          componentKey: 'pie',
          debugLabel: 'pie',
          getTabId: () => getPieProjectionTabId() || null,
          scheduleRaw: schedulePieInstrumented
        })
      : schedulePieInstrumented;
    ensurePieFontEventListener();
    pieDebug('Debug: pie scheduleDraw configured via tab-scoped lifecycle frame'); // Debug: scheduler setup
    state.layout?.setScheduleDraw?.(schedulePieLayoutDraw);
      scheduleActivePieDraw({ reason: 'pie-init-complete', renderImpact: 'structural' });
    ensureEmptyPayloadTemplate();
    syncPieSessionRefsFromActive();
    syncPieSessionManagersFromActive();
    capturePieSessionStateFromActive(getPieProjectionSession({ reason: 'pie-projection-mutation' }), {
      reason: 'pie-init-complete',
      captureStats: false
    });
    pie.__domSentinel = getPieNodeById('pieHot');
    pie.ready = true;
  };

  pie.hasRenderedGraph = function hasRenderedGraph(meta = {}){
    const root = meta.root
      || Shared.workspaceTabs?.getMountedRoot?.(meta.tab || meta.tabId || null, 'pie')
      || null;
    return Shared.componentLifecycle?.hasRenderableGraphContent?.(root, {
      selectors: ['#piePlot'],
      contentSelectors: ['#pieSvg [data-pie-trace="1"]'],
      allowText: false
    }) === true;
  };

  pie.ensure = function ensure(options = {}){
    if(ensurePieDomBindings(options.tab || options.tabId || null, options || {})){
      return;
    }
    if (!pie.ready) pie.init({ ...options, tabId: options.tabId || options.tab?.id || getPieProjectionTabId() || undefined, reason: options.reason || 'ensure' });
  };
  pie.activateTab = Shared.componentLifecycle?.bindTabActivation?.({
    component: pie,
    componentKey: 'pie',
    resolveRoot: tabLike => resolvePieRoot(tabLike || null),
    setRoot: root => { state.root = root; },
    ensureBindings: (tabLike, meta) => ensurePieDomBindings(tabLike, meta),
    init: options => pie.init(options),
    afterReady: (tabLike, meta = {}) => {
      bindPieSessionForTab(tabLike || meta?.tabId || null, {
        ...(meta || {}),
        reason: meta?.reason || 'pie-activate-session-bind'
      }, { apply: true });
      if(typeof state.ensureHotForActiveTab === 'function'){
        state.ensureHotForActiveTab();
      }
      ensurePieLegendControlPlacement();
      syncPieSessionRefsFromActive();
      syncPieSessionManagersFromActive();
    },
    getSentinel: () => getPieNodeById('pieHot')
  }) || function activateTab(tab, meta = {}){
    const targetTabId = (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
    pie.__boundTabId = targetTabId || getPieProjectionTabId() || null;
    state.root = resolvePieRoot(tab || targetTabId || null);
    bindPieSessionForTab(tab || targetTabId || null, {
      ...(meta || {}),
      tabId: targetTabId || null,
      root: state.root || null,
      reason: meta?.reason || 'pie-activate-session-bind'
    }, { apply: true });
    if(ensurePieDomBindings(tab)){ return; }
    if(!pie.ready){ pie.init({ root: state.root || undefined, tabId: targetTabId || undefined, reason: meta?.reason || 'activate-tab' }); return; }
    if(typeof state.ensureHotForActiveTab === 'function'){ state.ensureHotForActiveTab(); }
    ensurePieLegendControlPlacement();
    syncPieSessionRefsFromActive();
    syncPieSessionManagersFromActive();
    pie.__domSentinel = getPieNodeById('pieHot');
  };

  function restoreChildren(node, payload){
    if(!node || !payload || !payload.fragment){ return false; }
    const count = Number(payload.count);
    const hasChildNodes = !!(payload.fragment && payload.fragment.childNodes && payload.fragment.childNodes.length);
    if(Number.isFinite(count) && count <= 0 && !hasChildNodes){ return false; }
    while(node.firstChild){
      node.removeChild(node.firstChild);
    }
    node.appendChild(payload.fragment);
    return true;
  }

  function pieSvgHasMeaningfulContent(svg){
    if(!svg){ return false; }
    const meaningful = Array.from(svg.children || []).some(child => {
      const name = String(child?.tagName || '').toLowerCase();
      return name && name !== 'defs' && name !== 'style' && name !== 'title' && name !== 'desc';
    });
    return meaningful || String(svg.textContent || '').trim().length > 0;
  }

  function piePlotHasMeaningfulGraph(plot){
    if(!plot || typeof plot.querySelector !== 'function'){ return false; }
    const svg = plot.querySelector('#pieSvg') || plot.querySelector('svg');
    if(svg && pieSvgHasMeaningfulContent(svg)){ return true; }
    const canvas = plot.querySelector('canvas');
    return !!(canvas && (Number(canvas.width) > 0 || Number(canvas.height) > 0));
  }

  function pieFragmentPayloadHasGraph(payload){
    if(!payload || typeof payload !== 'object'){ return false; }
    const fragment = payload.fragment || null;
    if(fragment && typeof fragment.querySelector === 'function'){
      const svg = fragment.querySelector('#pieSvg') || fragment.querySelector('svg');
      if(svg && pieSvgHasMeaningfulContent(svg)){
        return true;
      }
      const canvas = fragment.querySelector('canvas');
      if(canvas && (Number(canvas.width) > 0 || Number(canvas.height) > 0)){
        return true;
      }
    }
    if(payload.__graphitixKind === 'fragment-payload' && Array.isArray(payload.nodes)){
      return payload.nodes.some(node => {
        const markup = String(node?.markup || '');
        return /<svg\b/i.test(markup) || /id=["']pieSvg["']/i.test(markup) || /<canvas\b/i.test(markup);
      });
    }
    return false;
  }

  function getPieRenderCacheOwner(meta = {}, reason = 'pie-render-cache'){
    const source = meta && typeof meta === 'object' ? meta : {};
    const session = ensurePieSessionOwnershipShape(source.session)
      || getPieSession(source.tab || source.tabId || source.workspaceTabId || null, {
        ...source,
        reason
      }, { create: true })
      || getActivePieSessionForState();
    if(session && !isPieSessionActive(session)){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        pieDebug('Debug: pie render cache skipped for inactive owner', {
          reason,
          ownerTabId: session.tabId || null,
          activeTabId: getPieProjectionTabId() || null
        });
      }
      return null;
    }
    return session;
  }

  pie.captureRenderCache = function captureRenderCache(meta = {}){
    const owner = getPieRenderCacheOwner(meta, 'pie-render-cache-capture');
    if(!owner){ return null; }
    const plot = getPieNodeById('piePlot');
    if(!plot || !piePlotHasMeaningfulGraph(plot)){
      pieDebug('Debug: pie render cache capture skipped', {
        reason: !plot ? 'missing-plot-host' : 'empty-graph',
        tabId: getPieProjectionTabId() || null
      });
      return null;
    }
    const plotCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(plot) || null;
    if(!pieFragmentPayloadHasGraph(plotCache)){
      pieDebug('Debug: pie render cache capture skipped', {
        reason: 'empty-runtime-cache',
        tabId: getPieProjectionTabId() || null
      });
      return null;
    }
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      pieDebug('Debug: pie render cache captured', {
        plotNodes: plotCache?.count || 0
      });
    }
    // Render cache carries the graph only. Capturing it never changes the live frame.
    const extra = { radialLegendPaint: 'category-fill', stackedPerimeter:'outer-v1', stackedWidthGeometry:'band-fraction-v1' };
    if(plot.querySelector('[data-pie-total-label="1"]')) extra.stackedTotalLabels = 'series-label-v4';
    const cacheMeta = Shared.renderCacheSchema?.createMetadata?.({ component: 'pie', tabId: owner.tabId, complete: true, extra })
      || { version: 2, component: 'pie', type: 'pie', tabId: owner.tabId || null, complete: true, ...extra };
    const cache = { plot: plotCache, __graphitixRenderCache: cacheMeta };
    Object.defineProperty(cache, '__graphitixLiveDomPreserved', { value: true });
    return cache;
  };

  pie.canRestoreRenderCache = function canRestoreRenderCache(cache, meta = {}){
    // Old radial caches could paint every legend entry with the perimeter
    // color. Rebuild only affected caches, without changing saved owner state.
    const config = meta.payload?.config || meta.tab?.payload?.config;
    // Rebuild stacked total caches predating the independent label rail,
    // including older scenes with centered totals but overlapping perimeters.
    if(config?.chartType === 'stacked' && config.showTotal === true
      && cache?.__graphitixRenderCache?.stackedTotalLabels !== 'series-label-v4') return false;
    if(config?.chartType==='stacked' && normalizePieStackWidthFraction(config.stackWidthFraction)!=null
      && cache?.__graphitixRenderCache?.stackedWidthGeometry!=='band-fraction-v1') return false;
    if(config?.chartType==='stacked' && config.outerBorderEnabled===true && Number(config.outerBorderWidth)>0
      && cache?.__graphitixRenderCache?.stackedPerimeter!=='outer-v1') return false;
    if(config?.outerBorderEnabled === true && config.chartType !== 'stacked'
      && config.showLegend !== false
      && cache?.__graphitixRenderCache?.radialLegendPaint !== 'category-fill') return false;
    return Shared.componentLifecycle?.validateRenderCache?.(cache, meta, {
      componentKey: 'pie',
      graph: { selectors: ['#pieSvg', 'svg', 'canvas'], markupPattern: /(<svg\b|id=["']pieSvg["']|<canvas\b)/i },
      requireGraph: true
    }) ?? !!cache;
  };

  pie.isIdleForSnapshot = function isIdleForSnapshot(meta = {}){
    const owner = getPieSession(meta?.session || meta?.tab || meta?.tabId || null, {
      ...(meta || {}),
      reason: meta?.reason || 'pie-idle-snapshot'
    }, { create: false }) || getActivePieSessionForState();
    if(owner && !isPieSessionActive(owner)){
      return true;
    }
    return !(state.resizeState && state.resizeState.active);
  };

  function inspectPieInteractionBindings(owner, root){
    const svg = root?.querySelector?.('#pieSvg') || null;
    if(!owner || !svg){
      // The completed empty-plot publication has no SVG interactions to bind.
      const noticeReady = !!owner && Shared.componentLifecycle?.hasRenderableGraphContent?.(root, {
        selectors: ['#piePlot [data-plot-notice="1"]'], allowText: false
      }) === true;
      return {
        ok: noticeReady,
        reason: noticeReady ? 'published-notice' : (!owner ? 'missing-owner' : 'missing-svg'),
        axes: { total: 0, bound: 0 },
        hitTargets: { total: 0, bound: 0 },
        inline: { total: 0, bound: 0 },
        traces: { total: 0, bound: 0 },
        legends: { total: 0, bound: 0 }
      };
    }
    const isBound = node => Shared.axisControls?.isAxisElementBound?.(node) === true
      || !!node?.__graphitixAxisControlBinding?.handler;
    const axes = Array.from(svg.querySelectorAll('[data-axis-control="1"]'));
    const axisNodes = axes.filter(node => node?.dataset?.axisHitTarget !== '1');
    const hitNodes = axes.filter(node => node?.dataset?.axisHitTarget === '1');
    const inlineNodes = Array.from(svg.querySelectorAll('[data-inline-editable="1"]'));
    const traceNodes = Array.from(svg.querySelectorAll('[data-pie-trace="1"]'));
    const legendNodes = Array.from(svg.querySelectorAll('[data-legend-viewport-content="true"]'));
    const boundCount = (nodes, predicate = isBound) => nodes.filter(predicate).length;
    const result = {
      axes: { total: axisNodes.length, bound: boundCount(axisNodes) },
      hitTargets: { total: hitNodes.length, bound: boundCount(hitNodes) },
      inline: { total: inlineNodes.length, bound: boundCount(inlineNodes, node => !!node?.__graphitixInlineEditBinding?.dblclick) },
      traces: { total: traceNodes.length, bound: boundCount(traceNodes, node => node?.__graphitixPieTraceFormatBound === true) },
      legends: { total: legendNodes.length, bound: boundCount(legendNodes, node => typeof node?.__graphitixLegendDragBinding?.onCommit === 'function') }
    };
    return {
      ...result,
      ok: result.axes.total === result.axes.bound
        && result.hitTargets.total === result.hitTargets.bound
        && result.inline.total === result.inline.bound
        && result.traces.total === result.traces.bound
        && result.legends.total === result.legends.bound
    };
  }

  pie.awaitReadyForSnapshot = async function awaitReadyForSnapshot(meta = {}){
    const baseReadiness = await (Shared.componentLifecycle?.awaitReadyForSnapshot?.(pie, {
      ...meta,
      componentKey: 'pie'
    }) || { ok: true, skipped: true, reason: 'missing-componentLifecycle' });
    if(!baseReadiness?.ok){
      return baseReadiness;
    }
    const owner = getPieRenderCacheOwner(meta, 'pie-snapshot-interaction-readiness');
    const root = meta.root || resolvePieRoot(owner?.tabId || meta.tab || meta.tabId || null);
    const interactionTimeoutMs = Number.isFinite(Number(meta.interactionTimeoutMs))
      ? Math.max(100, Number(meta.interactionTimeoutMs))
      : 1000;
    const deadline = Date.now() + interactionTimeoutMs;
    let interaction = inspectPieInteractionBindings(owner, root);
    while(!interaction.ok && Date.now() < deadline){
      pie.rehydrateGraphInteractions({
        ...meta,
        componentKey: 'pie',
        type: 'pie',
        tabId: owner?.tabId || meta.tabId || meta.tab?.id || null,
        root,
        svgs: root?.querySelectorAll ? Array.from(root.querySelectorAll('#pieSvg')) : []
      });
      interaction = inspectPieInteractionBindings(owner, root);
      if(interaction.ok){
        break;
      }
      await Shared.componentLifecycle?.waitForAnimationFrames?.(1);
    }
    if(!interaction.ok){
      return {
        ...baseReadiness,
        ok: false,
        reason: 'interaction-rebind-pending',
        interaction
      };
    }
    return { ...baseReadiness, interactionReady: true, interaction };
  };

  function configurePieChartPointKeyboard(plotRoot, ownerTabId = null){
    const resolvedOwnerTabId = String(
      plotRoot?.dataset?.pieRenderedTabId
        || plotRoot?.dataset?.workspaceTabId
        || ownerTabId
        || getPieProjectionTabId()
        || ''
    ).trim();
    return Shared.chartPointKeyboard?.attach(plotRoot, {
      componentKey: 'pie',
      componentLabel: 'Pie',
      instructions: 'Arrow keys move between slices. Enter opens slice formatting.',
      pointSelector: '[data-pie-trace="1"]',
      ownerTabId: resolvedOwnerTabId,
      getCurrentOwnerTabId: getPieProjectionTabId,
      describePoint: data => {
        const parts = [data?.mode, data?.label]
          .map(value => String(value || '').trim())
          .filter(Boolean);
        if(data?.index != null){
          parts.push(`Slice ${Number(data.index) + 1}`);
        }
        return parts.join(', ') || 'Pie chart slice';
      }
    }) || null;
  }

  function registerPieTraceKeyboardPoints(plotRoot, svg, ownerTabId = null){
    if(!plotRoot || !svg){ return false; }
    configurePieChartPointKeyboard(plotRoot, ownerTabId);
    const traces = Array.from(svg.querySelectorAll?.('[data-pie-trace="1"]') || []);
    traces.forEach((trace, index) => {
      const data = {
        mode: trace.getAttribute('data-pie-trace-mode') || '',
        label: trace.getAttribute('data-pie-trace-label') || '',
        index
      };
      Shared.chartPointKeyboard?.registerPoint(plotRoot, trace, data);
    });
    return traces.length > 0;
  }

  function bindPieTraceFormatInteraction(node){
    if(!node || node.__graphitixPieTraceFormatBound === true){ return false; }
    node.style.cursor = 'pointer';
    node.addEventListener('click', event => {
      try{ event.stopPropagation(); }catch(_err){}
      showPieTraceFormatControls(event.currentTarget);
    });
    node.__graphitixPieTraceFormatBound = true;
    return true;
  }

  pie.rehydrateGraphInteractions = function rehydrateGraphInteractions(meta = {}){
    const owner = getPieRenderCacheOwner(meta, 'pie-render-cache-interaction-rehydrate');
    const root = meta.root || resolvePieRoot(owner?.tabId || meta.tab || meta.tabId || null);
    const svg = root?.querySelector?.('#pieSvg') || meta.svgs?.find?.(node => node?.id === 'pieSvg') || null;
    if(!owner || !svg){ return false; }
    const axesReady = axisControls?.rehydrateAxisElements?.(svg, (axis, _element, metadata) =>
      buildPieAxisControlConfig(axis, owner, metadata)
    ) !== false;
    const traceMode = svg.querySelector?.('[data-pie-trace="1"]')?.dataset?.pieTraceMode || null;
    const textReady = traceMode === 'stacked'
      ? rehydratePieInlineTextInteractions(svg, owner)
      : rehydratePieRadialTitleInteractions(svg, owner);
    const stackedTitle = traceMode === 'stacked'
      ? svg.querySelector?.('[data-font-role="graphTitle"]') || null
      : null;
    const titleDragReady = traceMode !== 'stacked'
      || !stackedTitle
      || bindPieStackedTitleDragInteraction(stackedTitle, svg, owner);
    svg.querySelectorAll?.('[data-pie-trace="1"]').forEach(bindPieTraceFormatInteraction);
    registerPieTraceKeyboardPoints(root.querySelector?.('#piePlot') || null, svg, owner.tabId);
    bindPieLegendInteractions(
      svg.querySelector?.('[data-legend-viewport-content="true"]') || null,
      svg,
      owner
    );
    return axesReady && textReady && titleDragReady;
  };

  pie.restoreRenderCache = function restoreRenderCache(cache, meta = {}){
    if(!cache){ return false; }
    const owner = getPieRenderCacheOwner(meta, 'pie-render-cache-restore');
    if(!owner){ return false; }
    const graphCachePayload = cache?.[cache?.__graphitixRenderCache?.graphicKey] || cache?.plot || cache?.preview || cache?.graph || cache?.svg || cache?.stage;
    const plot = getPieNodeById('piePlot');
    const restoredPlot = restoreChildren(plot, graphCachePayload);
    const hasGraph = piePlotHasMeaningfulGraph(plot);
    if(!restoredPlot || !hasGraph){
      pieDebug('Debug: pie render cache restore rejected after restore', {
        reason: !restoredPlot ? 'plot-not-restored' : 'empty-restored-graph',
        plot: restoredPlot,
        hasGraph
      });
      return false;
    }
    chartStyle.rehydrateLegendViewports?.(plot);
    const svg = plot?.querySelector?.('#pieSvg') || null;
    bindPieLegendInteractions(
      svg?.querySelector?.('[data-legend-viewport-content="true"]') || null,
      svg,
      owner
    );
    const restored = true;
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      pieDebug('Debug: pie render cache restored', {
        restored,
        plot: restoredPlot,
        hasGraph
      });
    }
    const skipStateProjection = meta?.skipStateMutation === true
      || meta?.temporaryRestore === true;
    if(!skipStateProjection){
      try{
        const matrix = getPieStatsDataMatrix();
        const dataModel = buildPieStatsDataModel(matrix);
        state.statsDataModel = dataModel;
        ensurePieStatsSelections(dataModel);
        renderPieStatsControls(dataModel, { reason: 'render-cache-restore' });
        const statsState = getPieStatsConfig();
        const signature = buildPieStatsContextSignature(dataModel);
        const matches = Shared.componentLifecycle.matchesComputedResultSignature;
        if(pieStatsPanelHasRenderedResults()
          && matches(statsState.contextSignature, signature)
          && matches(statsState.lastRunSignature, signature)){
          statsState.restorePending = null;
          setPieStatsStatus('Statistics up to date.');
          updatePieStatsButtonState({ disabled: false, phase: 'current' });
          updatePieStatsCorrectionSummary(estimatePieStatsComparisonCount());
        }else{
          if(!statsState.restorePending){ discardUnverifiedPieStats(owner); }
          primePieStatsComputation({ matrix, reason: 'render-cache-restore' });
        }
      }catch(err){
        console.error('pie render cache stats reconcile error', err);
      }
    }
    return restored;
  };
  function resolvePiePreviewSourceSvg(tab){
    // Read-only preview source: this may reuse an inactive tab's cache DOM,
    // but restore policy and cache invalidation remain owned by domControls/session.
    const tabId = normalizePieSessionTabId(tab || null, {
      reason: 'pie-preview-source'
    }) || null;
    const activeTabId = getPieProjectionTabId() || Shared.workspaceTabs?.getActiveSessionInfo?.('pie')?.tabId || null;
    const renderCache = tab?.renderCache?.cache || tab?.archiveRenderCache?.cache || null;
    const cachePayload = renderCache?.[renderCache?.__graphitixRenderCache?.graphicKey]
      || renderCache?.plot
      || renderCache?.preview
      || renderCache?.graph
      || renderCache?.svg
      || renderCache?.stage
      || null;
    const cachedFragment = cachePayload?.fragment || null;
    if(tabId && activeTabId && String(tabId) !== String(activeTabId) && cachedFragment && typeof cachedFragment.querySelector === 'function'){
      const cachedSvg = cachedFragment.querySelector('#piePlot svg#pieSvg')
        || cachedFragment.querySelector('svg#pieSvg')
        || cachedFragment.querySelector('svg')
        || null;
      if(cachedSvg){
        return cachedSvg;
      }
    }
    const mountedRoot = Shared.workspaceTabs?.getMountedRoot?.(tabId || tab || null, 'pie') || null;
    if(!mountedRoot || typeof mountedRoot.querySelector !== 'function'){
      if(!tabId || !activeTabId || String(tabId) === String(activeTabId)){
        const activeRoot = state.root || getPieNodeById('piePage') || global.document;
        if(activeRoot && typeof activeRoot.querySelector === 'function'){
          return activeRoot.querySelector('#piePlot svg#pieSvg')
            || activeRoot.querySelector('#piePlot svg')
            || activeRoot.querySelector('.svgbox svg')
            || null;
        }
      }
      return null;
    }
    return mountedRoot.querySelector('#piePlot svg#pieSvg')
      || mountedRoot.querySelector('#piePlot svg')
      || mountedRoot.querySelector('.svgbox svg')
      || null;
  }

  pie.getThumbnailSvg = function getThumbnailSvg(tab){
    return resolvePiePreviewSourceSvg(tab);
  };

  pie.getPreviewSvg = function getPreviewSvg(tab){
    return resolvePiePreviewSourceSvg(tab);
  };

  pie.__testHooks = Object.assign({}, pie.__testHooks, {
    getAdvisorRecommendation:computePieAdvisorRecommendation,
    resolveRenderImpact: (options, fallback) => resolvePieRenderImpact(options, fallback),
    sanitizeDrawOptions: (options, owner) => sanitizePieDrawOptions(options, owner),
    getSession: tabLike => getPieSession(tabLike || getPieProjectionTabId() || null, { reason: 'pie-test-session' }, { create: false }),
    computeChiSquare: (observed, expected) => computePieChiSquare(observed, expected),
    computeGofStats: (observed, expected, options) => computePieGofStats(observed, expected, options || {}),
    computeContingencyTest: (table, options) => computePieContingencyTest(table, options || {}),
    updatePieStats: (labels, observed, expected) => updatePieStats(labels, observed, expected),
    resolvePrismPieStartAngle,
    computeRadialPercentLabelLayout: options => computeRadialPercentLabelLayout(options || {}),
    buildPlotStatsLines: (dataModel, statsConfig) => buildPiePlotStatsLines(dataModel, statsConfig),
    buildFigureSummary: (model, statsConfig, options) => buildPieFigureSummary(model, statsConfig || {}, options || {}),
    resolveDrawableFrame: plot => resolvePieDrawableFrame(plot)
  });



  pie.captureRuntimeState = function capturePieRuntimeState(meta = {}){
    const captureOwner = Shared.componentLifecycle.resolveComponentRuntimeOwner('pie', meta);
    if(!captureOwner){ return null; }
    meta = captureOwner;
    const targetTabId = normalizePieSessionTabId(meta?.tab || meta?.tabId || getPieProjectionTabId() || null, meta);
    const owner = targetTabId
      ? getPieSession(targetTabId, { ...(meta || {}), tabId: targetTabId, reason: 'pie-runtime-capture-stats' }, { create: false })
      : getActivePieSessionForState();
    if(!owner){ return null; }
    if(isPieSessionActive(owner)){
      syncPieRuntimeControlsFromDom(owner);
      exportPieStatsConfig(owner);
      capturePieSessionStateFromActive(owner, { reason: meta?.reason || 'pie-runtime-capture', captureStats: false, syncControls: false });
    }
    const durable = createDefaultPieDurableState(owner.state);
    const results = createDefaultPieResultsState(owner.results);
    const snapshot = {
      state: {
        prismSlicePresentation: normalizePiePrismSlicePresentation(durable.prismSlicePresentation),
        prismRadialDiameterPx: durable.prismRadialDiameterPx,
        titleText: durable.titleText,
        fileName: durable.fileName,
        axisTitleOverrides: normalizePieAxisTitleOverrides(durable.axisTitleOverrides),
        legendWidth: durable.legendWidth,
        colors: cloneSimple(durable.colors) || {},
        colorScheme: durable.colorScheme,
        minSvgWidth: durable.minSvgWidth,
        axisSettings: cloneSimple(durable.axisSettings) || null,
        labelPositions: cloneSimple(durable.labelPositions) || {},
        columnSignature: durable.columnSignature || null,
        stats: normalizePieStatsSettings(durable.stats),
        colorSignature: durable.colorSignature || null,
        xTickRotateVertical: durable.xTickRotateVertical === true,
        lockRatioEnforcePrevious: durable.lockRatioEnforcePrevious,
        controls: cloneSimple(durable.controls) || createDefaultPieRuntimeControls()
      },
      advisor: normalizePieAdvisorState(owner?.advisor),
      results: {
        statsDataModel: cloneSimple(results.statsDataModel) || null,
        statsPanelModel: normalizePieStatsPanelModel(results.statsPanelModel),
        statsSummaryTabIdCounter: Number(results.statsSummaryTabIdCounter) || 0
      },
      notes: createDefaultPieNotesState(owner.notes),
      emptyPayloadTemplate: cloneSimple(owner.cache.emptyPayloadTemplate),
      reason: meta?.reason || 'pie-runtime-capture'
    };
    // Capture exports the owning session; hydration is reserved for applyRuntimeState.
    return Shared.componentLifecycle.rememberComponentRuntimeSnapshot('pie', snapshot, { ...meta, tabId: owner.tabId, reason: snapshot.reason });
  };

  pie.applyRuntimeState = function applyPieRuntimeState(snapshot, meta = {}){
    const restore = Shared.componentLifecycle.prepareComponentRuntimeRestore('pie', snapshot, meta);
    if(!restore){ return false; }
    ({ snapshot, meta } = restore);
    const requestedTabId = normalizePieSessionTabId(meta?.tab || meta?.tabId || getPieProjectionTabId() || null, meta);
    snapshot = resolvePieOwnedRuntimeSnapshot(snapshot, { ...meta, tabId: requestedTabId });
    if(!snapshot || typeof snapshot !== 'object'){
      pieDebug('Debug: pie runtime snapshot apply skipped', { tabId: meta?.tabId || null, reason: 'missing-snapshot' });
      return false;
    }

    // Runtime state belongs to the requested owner even when that tab is detached. Store
    // it first, then project only for the active owner or the tab currently being activated.
    const applySession = setPieSessionStateFromRuntimeRecord(snapshot, {
      ...(meta || {}),
      tabId: requestedTabId,
      reason: meta?.reason || 'pie-runtime-apply-session'
    });
    if(!applySession){ return false; }
    if(!isPieSessionActive(applySession)){
      Shared.componentLifecycle?.rememberComponentRuntimeSnapshot?.(pie, snapshot, {
        ...(meta || {}),
        tabId: applySession.tabId,
        reason: meta?.reason || 'pie-runtime-apply-inactive'
      });
      pieDebug('Debug: pie inactive runtime snapshot stored without active projection', {
        tabId: applySession.tabId || null,
        activeTabId: getPieProjectionTabId() || null,
        reason: meta?.reason || 'pie-runtime-apply'
      });
      return true;
    }

    if(applySession?.tabId){
      bindPieSessionForTab(applySession.tabId, {
        ...(meta || {}),
        tabId: applySession.tabId,
        reason: meta?.reason || 'pie-runtime-apply-bind'
      }, { apply: false });
    }
    if(snapshot.state && typeof snapshot.state === 'object'){
      const nextState = snapshot.state;
      state.titleText = typeof nextState.titleText === 'string' ? nextState.titleText : state.titleText;
      state.axisTitleOverrides = normalizePieAxisTitleOverrides(nextState.axisTitleOverrides ?? state.axisTitleOverrides);
      state.legendWidth = Number.isFinite(Number(nextState.legendWidth)) ? Number(nextState.legendWidth) : state.legendWidth;
      state.colors = cloneSimple(nextState.colors) || state.colors || {};
      state.colorScheme = applySession?.state?.colorScheme || state.colorScheme;
      state.minSvgWidth = Number.isFinite(Number(nextState.minSvgWidth)) ? Number(nextState.minSvgWidth) : state.minSvgWidth;
      state.axisSettings = cloneSimple(nextState.axisSettings) || state.axisSettings;
      state.labelPositions = normalizePieLabelPositions(nextState.labelPositions);
      state.columnSignature = Object.prototype.hasOwnProperty.call(nextState, 'columnSignature') ? (nextState.columnSignature || null) : (state.columnSignature || null);
      if(Object.prototype.hasOwnProperty.call(snapshot.results || {}, 'statsDataModel')){
        state.statsDataModel = cloneSimple(snapshot.results.statsDataModel);
      }
      if(Object.prototype.hasOwnProperty.call(nextState, 'stats')){
        const combined = composePieStatsConfig(nextState.stats || {}, snapshot.advisor || {}, snapshot.results?.statsPanelModel || {});
        applyPieStatsConfig(combined, applySession);
        try{
          const dataModel = state.statsDataModel || buildPieStatsDataModel(getPieStatsDataMatrix());
          state.statsDataModel = dataModel;
          ensurePieStatsSelections(dataModel);
          renderPieStatsControls(dataModel, { force: true, reason: 'runtime-state-apply', session: applySession });
          rehydratePieStatsSummaryTabs(getPieNodeById('pieStatsResults', applySession?.tabId), applySession);
        }catch(err){
          pieDebug('Debug: pie stats controls restore after runtime apply failed', { message: err?.message || String(err) });
        }
      }
      state.colorSignature = Object.prototype.hasOwnProperty.call(nextState, 'colorSignature') ? (nextState.colorSignature || null) : (state.colorSignature || null);
      if(Object.prototype.hasOwnProperty.call(nextState, 'xTickRotateVertical')){
        state.xTickRotateVertical = nextState.xTickRotateVertical === true;
      }
      if(Object.prototype.hasOwnProperty.call(nextState, 'lockRatioEnforcePrevious')){
        state.lockRatioEnforcePrevious = (nextState.lockRatioEnforcePrevious === true || nextState.lockRatioEnforcePrevious === false)
          ? !!nextState.lockRatioEnforcePrevious
          : null;
        pieLockRatioEnforcePrevious = state.lockRatioEnforcePrevious;
      }
      syncPieRuntimeControlsFromState(applySession.state.controls);
    }
    if(snapshot.notes && typeof snapshot.notes === 'object'){
      notesState.text = snapshot.notes.text == null ? '' : String(snapshot.notes.text);
      notesState.open = !!snapshot.notes.open;
      if(canUsePieNotesControl(notesState.control)){
        notesState.control.setValue(notesState.text);
        notesState.control.setOpen(notesState.open);
      }
    }
    pieStatsSummaryTabIdCounter = Number(snapshot.results?.statsSummaryTabIdCounter) || pieStatsSummaryTabIdCounter || 0;
    syncPieSessionRefsFromActive(applySession);
    syncPieSessionManagersFromActive(applySession);
    Shared.componentLifecycle?.rememberComponentRuntimeSnapshot?.(pie, snapshot, {
      ...(meta || {}),
      tabId: applySession?.tabId || requestedTabId || meta?.tabId || null,
      reason: meta?.reason || 'pie-runtime-apply'
    });
    pieDebug('Debug: pie runtime snapshot applied', { tabId: applySession?.tabId || requestedTabId || null, title: state.titleText, reason: meta?.reason || 'pie-runtime-apply' });
    return true;
  };

  pie.deactivateTab = Shared.componentLifecycle?.createDeactivateHandler?.({
    component: pie,
    componentKey: 'pie',
    cancel: (tab, meta = {}) => {
      capturePieSessionForDeactivation(tab, meta);
      const resizeState = normalizePieResizeState();
      resizeState.active = false;
      resizeState.phase = null;
      resizeState.dragging = false;
    }
  }) || function deactivatePieTab(tab, meta = {}){
    capturePieSessionForDeactivation(tab, meta);
    const resizeState = normalizePieResizeState();
    resizeState.active = false;
    resizeState.phase = null;
    resizeState.dragging = false;
    pie.__runtimeGeneration = (Number(pie.__runtimeGeneration) || 0) + 1;
    pieDebug('Debug: pie tab deactivated', {
      tabId: (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null,
      generation: pie.__runtimeGeneration,
      reason: meta?.reason || 'deactivate-tab'
    });
    return true;
  };

  pie.disposeTab = function disposePieTab(tab, meta = {}){
    const tabId = String((typeof tab === 'string' ? tab : tab?.id) || meta?.tabId || '').trim();
    if(!tabId){ return false; }
    const session = getPieSession(tabId, { ...(meta || {}), tabId, reason: meta.reason || 'pie-dispose-session' }, { create: false });
    if(session){
      bumpPieDrawGeneration(session);
      session.timers.scheduleDraw = null;
      session.timers.pendingDrawOptions = null;
    }
    pieSessionsByTabId.delete(tabId);
    if(String(projectedPieSession?.tabId || '') === tabId){
      projectedPieSession = null;
      if(String(pie.__boundTabId || '') === tabId){ pie.__boundTabId = null; }
    }
    return true;
  };

  pie.executeDesktopCommand = function executeDesktopCommand(command){
    const action = pie.__desktopCommandActions?.[command];
    if (typeof action !== 'function') {
      return { status: 'skipped', reason: 'component-command-unavailable' };
    }
    return action() || { status: 'handled' };
  };
  Shared.graphPresentationToolbar?.register?.('pie', {
    titlePositions(tabId){
      const owner = pieSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      const positions = normalizePieLabelPositions(owner.state.labelPositions);
      return { positions: { title: positions.title || null }, roles: ['title'] };
    },
    commitTitlePosition(tabId, role, value){
      const owner = pieSessionsByTabId.get(tabId);
      if(owner?.state) commitPieLabelPosition(owner, role, value);
    },
    legendLayout(tabId){
      const owner = pieSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      return { value: normalizePieRuntimeControls(owner.state.controls || {}).legendLayout, available: true };
    },
    commitLegendLayout(tabId, value){
      const owner = pieSessionsByTabId.get(tabId);
      if(owner?.state) commitPieLegendLayout(owner, value);
    }
  });
})(window);
