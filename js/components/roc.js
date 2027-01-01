(function(global){
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const Shared = global.Shared = global.Shared || {};
  if((typeof Shared.componentLifecycle?.createSessionShapeGuard !== 'function'
    || typeof Shared.componentLifecycle?.bindOwnerControlHandler !== 'function') && typeof require === 'function'){
    require('../shared/componentLifecycle.js');
  }
  const Components = global.Components = global.Components || {};
  const roc = Components.roc = Components.roc || {};

  function getRocRuntimeOwner(){
    return Shared.componentLifecycle?.createRuntimeOwner?.(roc, { componentKey: 'roc' }) || null;
  }

  function resolveRocOwnedRuntimeSnapshot(snapshot = null, meta = {}){
    const resolved = getRocRuntimeOwner()?.bind(snapshot || null, {
      ...(meta || {}),
      componentKey: 'roc',
      reason: meta?.reason || 'roc-owned-runtime-resolve'
    }) || null;
    return resolved;
  }

  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const svgGeometry = Shared.svgGeometry = Shared.svgGeometry || {};
  if(typeof svgGeometry.buildCompoundLinePath !== 'function' && typeof require === 'function'){
    try{
      require('../shared/svgGeometry.js');
    }catch(err){
      console.debug('Debug: roc component svgGeometry helper require failed', { message: err?.message || String(err) });
    }
  }
  const fontControls = Shared.fontControls = Shared.fontControls || {};
  const notesHelper = Shared.notes = Shared.notes || {};
  if(typeof notesHelper.mountFoldable !== 'function' && typeof require === 'function'){
    try{
      require('../shared/notes.js');
    }catch(err){
      console.debug('Debug: roc component notes helper require failed', { message: err?.message || String(err) });
    }
  }
  const dataViewsApi = Shared.dataViews = Shared.dataViews || {};
  if(typeof dataViewsApi.createManager !== 'function' && typeof require === 'function'){
    try{
      require('../shared/dataViews.js');
    }catch(err){
      console.debug('Debug: roc component dataViews helper require failed', { message: err?.message || String(err) });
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
  const additionalLineControls = Shared.additionalLineControls = Shared.additionalLineControls || {};
  if((typeof additionalLineControls.show !== 'function' || typeof additionalLineControls.registerAdditionalLineElement !== 'function') && typeof require === 'function'){
    try{
      require('../shared/additionalLineControls.js');
    }catch(err){
      console.debug('Debug: roc component additionalLineControls helper require failed', { message: err?.message || String(err) });
    }
  }

  // PART: UTILS
  function sanitizeRocLinePattern(value){
    const patternRaw = String(value || 'solid').toLowerCase();
    return (patternRaw === 'dashed' || patternRaw === 'dotted' || patternRaw === 'solid') ? patternRaw : 'solid';
  }

  function rocPatternToDasharray(pattern){
    const normalized = sanitizeRocLinePattern(pattern);
    if(normalized === 'dashed'){ return '6 3'; }
    if(normalized === 'dotted'){ return '2 3'; }
    return '';
  }

  function inferRocPatternFromElement(el){
    const dash = String(el?.getAttribute?.('stroke-dasharray') || '').trim();
    if(!dash){ return 'solid'; }
    const compact = dash.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if(compact === '6 3' || compact === '4 4'){ return 'dashed'; }
    return 'dotted';
  }

  function applyRocPatternToElement(el, pattern){
    if(!el || !el.setAttribute){ return; }
    const dash = rocPatternToDasharray(pattern);
    if(dash){
      el.setAttribute('stroke-dasharray', dash);
    }else{
      el.removeAttribute('stroke-dasharray');
    }
  }

  function showRocStrokeFormatControls(target){
    if(target && additionalLineControls && typeof additionalLineControls.show === 'function'){
      const ownerSession = getRocSessionForEvent(null, {
        target,
        reason: 'roc-curve-format-owner'
      }, { create: false });
      if(!ownerSession || !isRocSessionActive(ownerSession)){ return; }
      const ownerTabId = ownerSession.tabId;
      const canEditOwner = () => isRocSessionActive(ownerSession);
      let seriesKey = target.getAttribute('data-series') || null;
      const knownSeriesKeys = () => {
        const keys = new Set();
        const addKey = value => {
          const normalized = String(value == null ? '' : value).trim();
          if(normalized){
            keys.add(normalized);
          }
        };
        addKey(seriesKey);
        Object.keys(state.labelColors || {}).forEach(addKey);
        Object.keys(state.labelStrokeWidth || {}).forEach(addKey);
        Object.keys(state.labelOpacity || {}).forEach(addKey);
        Object.keys(state.labelLinePattern || {}).forEach(addKey);
        const svg = getRocNodeById('rocSvg', ownerTabId);
        if(svg && svg.querySelectorAll){
          svg.querySelectorAll('path[data-series]').forEach(node => addKey(node.getAttribute('data-series')));
        }
        return Array.from(keys);
      };
      const orderedSeriesKeys = () => {
        const keys = knownSeriesKeys();
        if(!seriesKey){
          return keys;
        }
        return [seriesKey].concat(keys.filter(key => key !== seriesKey));
      };
      const scopeOptions = (() => {
        const options = [{ value: 'global', label: 'Global', disabled: false }];
        const keys = orderedSeriesKeys();
        if(keys.length){
          keys.forEach(name => {
            options.push({
              value: 'series',
              label: name,
              datasetLabel: name,
              scopeDataset: name,
              scopeKind: 'series',
              disabled: false
            });
          });
        }else{
          options.push({
            value: 'series',
            label: seriesKey || 'Series',
            datasetLabel: seriesKey || 'Series',
            scopeDataset: seriesKey || '',
            scopeKind: 'series',
            disabled: !seriesKey
          });
        }
        return options;
      })();
      const resolveTargets = scopeValue => {
        const svg = getRocNodeById('rocSvg', ownerTabId);
        if(!svg){ return target ? [target] : []; }
        if(scopeValue === 'series' && seriesKey){
          return Array.from(svg.querySelectorAll('path[data-series]'))
            .filter(node => node.getAttribute('data-series') === seriesKey);
        }
        return Array.from(svg.querySelectorAll('path[data-series]'));
      };
      const resolveLegendTargets = scopeValue => {
        const svg = getRocNodeById('rocSvg', ownerTabId);
        if(!svg){ return []; }
        return Array.from(svg.querySelectorAll('[data-legend-key]')).filter(node => {
          if(String(node.tagName || '').toLowerCase() === 'text'){ return false; }
          return scopeValue !== 'series' || !seriesKey || String(node.dataset?.legendKey || '').trim() === seriesKey;
        });
      };
      additionalLineControls.show({
        scopeId: 'roc',
        target,
        panelTitle: 'Curve',
        ribbonProvider: 'roc-curve',
        controls: {
          showSummary: false,
          showScope: true,
          showPattern: true,





          thicknessMin: 0.2,
          thicknessStep: 0.1,
          thicknessMax: 20
        },
        scope: {
          label: 'Scope',
          options: scopeOptions,
          value: seriesKey ? 'series' : 'global',
          onChange(nextScope, ctx){
            if(nextScope === 'series'){
              const scopedSeriesKey = String(ctx?.scopeDataset || '').trim();
              if(scopedSeriesKey){
                seriesKey = scopedSeriesKey;
              }
            }
          }
        },
        getSummary: ctx => (ctx?.scope === 'series' && seriesKey) ? seriesKey : 'Global',
        getColor: ctx => {
          if(ctx?.scope === 'series' && seriesKey){
            return state.labelColors[seriesKey] || target.getAttribute('stroke') || '#0000ff';
          }
          const keys = Object.keys(state.labelColors || {});
          return (keys.length ? state.labelColors[keys[0]] : null) || target.getAttribute('stroke') || '#0000ff';
        },
        getThickness: ctx => {
          if(ctx?.scope === 'series' && seriesKey){
            const byState = Number(state.labelStrokeWidth?.[seriesKey]);
            if(Number.isFinite(byState)){ return byState; }
          }
          const byAttr = Number(target.getAttribute('stroke-width'));
          if(Number.isFinite(byAttr)){ return byAttr; }
          return Number(state.borderWidth) || DEFAULT_ROC_BORDER_WIDTH;
        },
        getPattern: ctx => {
          if(ctx?.scope === 'series' && seriesKey){
            const persisted = state.labelLinePattern?.[seriesKey];
            if(persisted){ return sanitizeRocLinePattern(persisted); }
          }
          return inferRocPatternFromElement(target);
        },
        getTransparency: ctx => {
          let opacity = null;
          if(ctx?.scope === 'series' && seriesKey && state.labelOpacity && typeof state.labelOpacity[seriesKey] !== 'undefined'){
            opacity = Number(state.labelOpacity[seriesKey]);
          }else{
            const attrOpacity = Number(target.getAttribute('stroke-opacity'));
            opacity = Number.isFinite(attrOpacity) ? attrOpacity : 1;
          }
          const bounded = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
          return Math.round((1 - bounded) * 100);
        },
        onColorInput: (value, ctx) => {
          if(!canEditOwner()){ return; }
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => node.setAttribute('stroke', value));
          resolveLegendTargets(scopeValue).forEach(node => node.setAttribute('fill', value));
          if(scopeValue === 'series' && seriesKey){
            state.labelColors[seriesKey] = value;
          }else{
            nodes.forEach(node => {
              const key = node.getAttribute('data-series');
              if(key){ state.labelColors[key] = value; }
            });
          }
          captureRocSessionStateFromActive(ownerSession, {
            reason: 'roc-line-color-input',
            captureStatsPanel: false
          });
          if(!nodes.length){ scheduleRocViewRefresh('roc-line-color-input', { tabId: ownerTabId }); }
        },
        onColorChange: (value, ctx) => {
          if(!canEditOwner()){ return; }
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => node.setAttribute('stroke', value));
          resolveLegendTargets(scopeValue).forEach(node => node.setAttribute('fill', value));
          if(scopeValue === 'series' && seriesKey){
            state.labelColors[seriesKey] = value;
          }else{
            nodes.forEach(node => {
              const key = node.getAttribute('data-series');
              if(key){ state.labelColors[key] = value; }
            });
          }
          captureRocSessionStateFromActive(ownerSession, {
            reason: 'roc-line-color-change',
            captureStatsPanel: false
          });
          if(!nodes.length){ scheduleRocViewRefresh('roc-line-color-change', { tabId: ownerTabId }); }
        },
        onThicknessChange: (value, ctx) => {
          if(!canEditOwner()){ return; }
          const next = Number(value);
          if(!Number.isFinite(next)){ return; }
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => node.setAttribute('stroke-width', String(next)));
          if(scopeValue === 'series' && seriesKey){
            state.labelStrokeWidth[seriesKey] = next;
          }else{
            nodes.forEach(node => {
              const key = node.getAttribute('data-series');
              if(key){ state.labelStrokeWidth[key] = next; }
            });
          }
          captureRocSessionStateFromActive(ownerSession, {
            reason: 'roc-line-thickness-change',
            captureStatsPanel: false
          });
          if(!nodes.length){ scheduleRocViewRefresh('roc-line-thickness-change', { tabId: ownerTabId }); }
        },
        onPatternChange: (value, ctx) => {
          if(!canEditOwner()){ return; }
          const pattern = sanitizeRocLinePattern(value);
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => applyRocPatternToElement(node, pattern));
          if(scopeValue === 'series' && seriesKey){
            state.labelLinePattern[seriesKey] = pattern;
          }else{
            nodes.forEach(node => {
              const key = node.getAttribute('data-series');
              if(key){ state.labelLinePattern[key] = pattern; }
            });
          }
          captureRocSessionStateFromActive(ownerSession, {
            reason: 'roc-line-pattern-change',
            captureStatsPanel: false
          });
          if(!nodes.length){ scheduleRocViewRefresh('roc-line-pattern-change', { tabId: ownerTabId }); }
        },
        onTransparencyChange: (value, ctx) => {
          if(!canEditOwner()){ return; }
          const pct = Number(value);
          const bounded = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
          const opacity = 1 - (bounded / 100);
          const scopeValue = ctx?.scope === 'series' ? 'series' : 'global';
          const nodes = resolveTargets(scopeValue);
          nodes.forEach(node => node.setAttribute('stroke-opacity', String(opacity)));
          if(scopeValue === 'series' && seriesKey){
            state.labelOpacity[seriesKey] = opacity;
          }else{
            nodes.forEach(node => {
              const key = node.getAttribute('data-series');
              if(key){ state.labelOpacity[key] = opacity; }
            });
          }
          captureRocSessionStateFromActive(ownerSession, {
            reason: 'roc-line-transparency-change',
            captureStatsPanel: false
          });
          if(!nodes.length){ scheduleRocViewRefresh('roc-line-transparency-change', { tabId: ownerTabId }); }
        }
      });
      return;
    }
    console.debug('Debug: roc additional line controls unavailable');
  }
  const axisControls = Shared.axisControls = Shared.axisControls || {};
  const gridControls = Shared.gridControls = Shared.gridControls || {};
  if((typeof gridControls.show !== 'function' || typeof gridControls.registerGraphElement !== 'function') && typeof require === 'function'){
    try{
      require('../shared/gridControls.js');
    }catch(err){
      console.debug('Debug: roc component gridControls helper require failed', { message: err?.message || String(err) });
    }
  }
  const formControls = Shared.formControls = Shared.formControls || {};
  roc.__installed = true;
  roc.ready = false;
  if(!Shared.tableImport || typeof Shared.tableImport.openFile !== 'function'){
    console.debug('Debug: roc component awaiting Shared.tableImport helpers'); // Debug: table import helper check
  }

  const ensureGraphViewport = Shared.graphViewport?.createEnsurer
    ? Shared.graphViewport.createEnsurer('roc')
    : (svg, options = {}) => {
      const fn = Shared.ensureGraphViewport || Shared.autoResizeSvg || global.ensureGraphViewport || global.autoResizeSvg;
      if(typeof fn === 'function'){
        fn(svg, { component: 'roc', debugLabel: 'roc-viewport-fallback', ...options });
        return;
      }
      console.debug('Debug: roc ensureGraphViewport helper missing', {
        hasShared: !!Shared,
        hasAutoResize: typeof Shared?.autoResizeSvg === 'function'
      });
    };
  console.debug('Debug: roc graph viewport helper configured', {
    hasGraphViewport: typeof Shared.graphViewport?.ensure === 'function',
    usesFactory: typeof Shared.graphViewport?.createEnsurer === 'function'
  });

  const makeEditable = (el, onChange, options) => {
    const fn = Shared.makeEditable || global.makeEditable;
    if(typeof fn === 'function'){
      return fn(el, onChange, options);
    }
    console.warn('roc component makeEditable fallback missing');
    return undefined;
  };

  const DEFAULT_ROWS = 100;
  const ROC_DEFAULT_COLS = 3;
  let emptyPayloadTemplate = null;

  // PART: TABLE
  function seedRocDefaultHeaderRow(matrix){
    if(!Array.isArray(matrix) || !Array.isArray(matrix[0])){
      return matrix;
    }
    const headerRow = matrix[0];
    if(headerRow.length > 0){
      headerRow[0] = 'Label';
    }
    const scoreCount = Math.min(Math.max(0, headerRow.length - 1), Math.max(0, ROC_DEFAULT_COLS - 1));
    for(let idx = 0; idx < scoreCount; idx += 1){
      headerRow[idx + 1] = `Score ${idx + 1}`;
    }
    return matrix;
  }

  function activeTabHasSavedRocData(){
    try{
      const tab = global.Main?.session?.getActiveTab?.();
      if(!tab || tab.type !== 'roc'){
        return false;
      }
      const data = tab.payload && Array.isArray(tab.payload.data) ? tab.payload.data : null;
      if(!data || !data.length){
        return false;
      }
      return data.some(row => Array.isArray(row) && row.some(value => value != null && String(value).trim() !== ''));
    }catch(err){
      console.error('roc active tab payload check error', err);
      return false;
    }
  }

  function ensureRocDefaultHeaderRow(hotInstance){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function' || typeof hot.setDataAtCell !== 'function'){
      return false;
    }
    if(activeTabHasSavedRocData()){
      console.debug('Debug: roc default header seed skipped for tab with saved data', {
        tabId: resolveActiveTabId() || null
      });
      return false;
    }
    const data = hot.getData() || [];
    const headerRow = Array.isArray(data[0]) ? data[0] : [];
    const hasBodyData = data.slice(1).some(row => Array.isArray(row) && row.some(value => value != null && String(value).trim() !== ''));
    if(hasBodyData){
      return false;
    }
    const colCount = Math.max(0, typeof hot.countCols === 'function' ? hot.countCols() : headerRow.length);
    if(colCount <= 0){
      return false;
    }
    const changes = [];
    if(!(headerRow[0] != null && String(headerRow[0]).trim())){
      changes.push([0, 0, 'Label']);
    }
    const defaultScoreCols = Math.min(Math.max(0, ROC_DEFAULT_COLS - 1), Math.max(0, colCount - 1));
    for(let col = 1; col <= defaultScoreCols; col += 1){
      const current = headerRow[col] != null ? String(headerRow[col]).trim() : '';
      if(!current){
        changes.push([0, col, `Score ${col}`]);
      }
    }
    if(!changes.length){
      return false;
    }
    hot.setDataAtCell(changes, 'roc-default-header-seed');
    return true;
  }
  function resolveActiveTabId(){
    try{
      const tab = global.Main?.session?.getActiveTab?.();
      return tab?.id || null;
    }catch(err){
      console.error('roc resolveActiveTabId error', err);
      return null;
    }
  }

  function cloneSimple(value){
    if(!value) return null;
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      console.error('roc cloneSimple error', err);
      return null;
    }
  }

  const sanitizeRocDrawOptions = (options = {}, owner = {}) => (
    Shared.componentLifecycle?.sanitizeComponentDrawOptions?.('roc', options, owner) || {}
  );

  const normalizeRocQueuedDrawOptions = (options, owner = {}) => (
    Shared.componentLifecycle?.sanitizeOptionalComponentDrawOptions?.('roc', options, owner) || null
  );

  function mergeRocDrawOptions(previousOptions, nextOptions){
    const previous = normalizeRocQueuedDrawOptions(previousOptions);
    const next = normalizeRocQueuedDrawOptions(nextOptions);
    if(!next){ return previous; }
    if(!previous){ return next; }
    const merged = { ...previous, ...next };
    if(previous.force === true || next.force === true){
      merged.force = true;
    }
    if(next.force === true){
      merged.viewOnly = false;
    }else if(Object.prototype.hasOwnProperty.call(next, 'viewOnly')){
      merged.viewOnly = next.viewOnly === true && previous.viewOnly === false ? false : next.viewOnly === true;
    }else{
      merged.viewOnly = false;
    }
    if(Object.prototype.hasOwnProperty.call(previous, 'renderImpact')
      || Object.prototype.hasOwnProperty.call(next, 'renderImpact')){
      merged.renderImpact = Shared.componentLifecycle?.mergeRenderImpact?.(
        Object.prototype.hasOwnProperty.call(previous, 'renderImpact') ? previous.renderImpact : null,
        Object.prototype.hasOwnProperty.call(next, 'renderImpact') ? next.renderImpact : 'analysis'
      ) || next.renderImpact || previous.renderImpact;
    }
    return normalizeRocQueuedDrawOptions(merged);
  }

  function isRocDrawRuntimeSnapshotIdle(runtime){
    const source = runtime && typeof runtime === 'object' ? runtime : {};
    // Deferred work belongs to an inactive owner and is not executing. It is safe to
    // persist canonical state while that replay remains queued; cache currentness is
    // deliberately stricter and rejects a frame until the deferred redraw publishes.
    return source.scheduled !== true && source.inProgress !== true;
  }

  function isRocDrawRuntimeCacheCurrent(runtime){
    const source = runtime && typeof runtime === 'object' ? runtime : {};
    return isRocDrawRuntimeSnapshotIdle(source) && !source.deferredOptions;
  }

  function ensureEmptyPayloadTemplate(){
    const session = getActiveRocSessionForState();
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
    emptyPayloadTemplate = { type: 'roc', config: {} };
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
  }
  const palette = Shared.palette = Shared.palette || {};
  if(typeof palette.ensureDefaultScatterColors !== 'function' && typeof require === 'function'){
    try{
      require('../shared/palette.js');
    }catch(err){
      // ignore palette preload failures
    }
  }
  const DEFAULT_SCATTER_COLORS = typeof palette.ensureDefaultScatterColors === 'function'
    ? palette.ensureDefaultScatterColors()
    : (Array.isArray(palette.DEFAULT_SCATTER_COLORS) && palette.DEFAULT_SCATTER_COLORS.length
      ? palette.DEFAULT_SCATTER_COLORS
      : global.DEFAULT_SCATTER_COLORS);
  if(Array.isArray(DEFAULT_SCATTER_COLORS) && DEFAULT_SCATTER_COLORS.length){
    palette.DEFAULT_SCATTER_COLORS = DEFAULT_SCATTER_COLORS;
    global.DEFAULT_SCATTER_COLORS = DEFAULT_SCATTER_COLORS;
  }

  const DEFAULT_AXIS_COLOR = '#000000';
  const DEFAULT_GRID_COLOR = '#dddddd';
  const DEFAULT_MINOR_TICK_SUBDIVISIONS = Number.isFinite(chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS)
    ? chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS
    : 3;

  const ROC_AUTO_DRAW_ROW_THRESHOLD = 5000;
  const ROC_AUTO_DRAW_COL_THRESHOLD = 5000;
  const ROC_AUTO_DRAW_CELL_THRESHOLD = 50000;
  const ROC_DATA_VIEW_MAX = 15;
  const ROC_RESAMPLING_DEFAULT_SEED = 1337;
  const ROC_RESAMPLING_DEFAULT_ITERATIONS = 2000;
  // Report projections can change independently of the numerical inference signatures.
  const ROC_REPORT_VERSION = 7;
  const ROC_COMPARISON_CONTRACT_VERSION = 3;

  function normalizeRocResamplingSeed(value, fallback = ROC_RESAMPLING_DEFAULT_SEED){
    if(typeof Shared.resampling?.normalizeSeed === 'function'){
      return Shared.resampling.normalizeSeed(value, fallback);
    }
    const numeric = Number(value);
    return (Math.trunc(Number.isFinite(numeric) ? numeric : fallback) >>> 0) || ROC_RESAMPLING_DEFAULT_SEED;
  }

  function normalizeRocResamplingIterations(value, fallback = ROC_RESAMPLING_DEFAULT_ITERATIONS){
    if(typeof Shared.resampling?.normalizeIterations === 'function'){
      return Shared.resampling.normalizeIterations(value, fallback, { min: 1, max: 1000000 });
    }
    const numeric = Number(value);
    const normalized = Math.trunc(Number.isFinite(numeric) ? numeric : fallback);
    return Math.max(1, Math.min(1000000, normalized));
  }

  function createFallbackRocRandom(seed, scopeParts){
    const text = JSON.stringify([normalizeRocResamplingSeed(seed), ...(scopeParts || [])]);
    let state = 2166136261;
    for(let index = 0; index < text.length; index += 1){
      state ^= text.charCodeAt(index);
      state = Math.imul(state, 16777619);
    }
    state = state >>> 0 || ROC_RESAMPLING_DEFAULT_SEED;
    return function nextRandom(){
      state = (state + 0x6D2B79F5) >>> 0;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createRocScopedRandom(seed, ...scopeParts){
    if(typeof Shared.resampling?.createScopedRandom === 'function'){
      return Shared.resampling.createScopedRandom(seed, ...scopeParts);
    }
    return createFallbackRocRandom(seed, scopeParts);
  }

  function normalizeRocResamplingOptions(options, scopeParts = []){
    const source = typeof options === 'number' ? { iterations: options } : (options || {});
    const seed = normalizeRocResamplingSeed(source.seed, ROC_RESAMPLING_DEFAULT_SEED);
    const iterations = normalizeRocResamplingIterations(source.iterations, ROC_RESAMPLING_DEFAULT_ITERATIONS);
    return {
      seed,
      iterations,
      random: typeof source.random === 'function' ? source.random : createRocScopedRandom(seed, ...scopeParts)
    };
  }

  function createDefaultAxisSettings(){
    return {
      strokeWidth: 1,
      color: DEFAULT_AXIS_COLOR,
      prismAxisTargetPx: null,
      referenceLine: null,
      x: { tickInterval: null, tickLabelMultiplier: 1, majorTickLength: null, labelAngle: null, minorTicks: false, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, minorTickSpacing: 'auto' },
      y: { tickInterval: null, tickLabelMultiplier: 1, majorTickLength: null, minorTicks: false, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS, minorTickSpacing: 'auto' }
    };
  }

  const DEFAULT_ROC_BORDER_WIDTH = 2;
  const ROC_SCORE_DIRECTIONS = new Set(['higher', 'lower']);
  const SINGLE_ROC_P_METHODS = new Set(['off', 'auto', 'exact', 'asymptotic', 'normal-null']);
  const ROC_EXACT_MANN_WHITNEY_MAX_TOTAL = 50;
  const ROC_RATE_CI_LABELS = Object.freeze({
    wilson: 'Wilson score',
    'wilson-brown': 'Wilson/Brown hybrid',
    'clopper-pearson': 'Clopper-Pearson exact'
  });

  function normalizeSingleRocPMethod(value){
    const normalized = String(value || 'off').trim().toLowerCase();
    return SINGLE_ROC_P_METHODS.has(normalized) ? normalized : 'auto';
  }

  function normalizeRocScoreDirection(value){
    return ROC_SCORE_DIRECTIONS.has(String(value || '').toLowerCase()) ? String(value).toLowerCase() : 'higher';
  }

  function isValidRocClassValue(value){
    return value !== null && value !== undefined && !(typeof value === 'string' && value.trim() === '') && !(typeof value === 'number' && Number.isNaN(value));
  }

  function rocClassKey(value){
    return `${typeof value}:${JSON.stringify(value)}`;
  }

  function formatRocClassValue(value){
    return typeof value === 'string' ? value : String(value);
  }

  function getDistinctRocClasses(rawLabels){
    const seen = new Set();
    const classes = [];
    (Array.isArray(rawLabels) ? rawLabels : []).forEach(value => {
      if(!isValidRocClassValue(value)){ return; }
      const key = rocClassKey(value);
      if(seen.has(key)){ return; }
      seen.add(key);
      classes.push(value);
    });
    return classes;
  }

  function parseRocScore(value){
    if(value === null || value === undefined || (typeof value === 'string' && value.trim() === '')){
      return NaN;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : NaN;
  }

  function resolveRocClassificationSetup(rawLabels, source = {}){
    const classes = getDistinctRocClasses(rawLabels);
    const requested = source?.positiveClass;
    let positiveClass = classes.find(value => rocClassKey(value) === rocClassKey(requested));
    if(positiveClass === undefined){
      positiveClass = classes.find(value => value === 1)
        ?? classes.find(value => value === '1')
        ?? classes[1]
        ?? classes[0];
    }
    const negativeClass = classes.find(value => rocClassKey(value) !== rocClassKey(positiveClass));
    return {
      classes,
      positiveClass,
      negativeClass,
      scoreDirection: normalizeRocScoreDirection(source?.scoreDirection),
      valid: classes.length === 2
    };
  }

  function buildCanonicalAnalysisPairs(rawLabels, originalScores, setup = {}){
    const resolved = resolveRocClassificationSetup(rawLabels, setup);
    if(!resolved.valid){ return []; }
    const lowerPositive = resolved.scoreDirection === 'lower';
    const pairs = [];
    const count = Math.min(rawLabels?.length || 0, originalScores?.length || 0);
    for(let observationIndex = 0; observationIndex < count; observationIndex += 1){
      const rawLabel = rawLabels[observationIndex];
      const originalScore = parseRocScore(originalScores[observationIndex]);
      if(!isValidRocClassValue(rawLabel) || !Number.isFinite(originalScore)){ continue; }
      const classKey = rocClassKey(rawLabel);
      if(!resolved.classes.some(value => rocClassKey(value) === classKey)){ continue; }
      const analysisLabel = rawLabel === resolved.positiveClass ? 1 : 0;
      const analysisScore = lowerPositive ? -originalScore : originalScore;
      pairs.push({
        rawLabel,
        originalScore,
        analysisLabel,
        analysisScore,
        label: analysisLabel,
        score: analysisScore,
        observationIndex
      });
    }
    return pairs;
  }

  function rocOriginalThreshold(analysisThreshold, scoreDirection){
    return normalizeRocScoreDirection(scoreDirection) === 'lower' ? -analysisThreshold : analysisThreshold;
  }

  function rocCutoffOperator(scoreDirection){
    return normalizeRocScoreDirection(scoreDirection) === 'lower' ? '≤' : '≥';
  }

  function getRocAucDirectionWarning(stats, graphType = 'roc'){
    return graphType === 'roc' && (Array.isArray(stats) ? stats : []).some(stat => Number.isFinite(stat?.auc) && stat.auc < 0.5)
      ? 'AUC is below 0.5. Verify the positive class and score direction. The curve was not automatically reversed.'
      : '';
  }

  function getRocAucCiWarning(stat){
    if(stat?.auc !== 1 && stat?.auc !== 0){ return ''; }
    if(stat.aucSe === 0){
      return rocAucVarianceLabel(stat) + ' CI unavailable: complete separation gives zero estimated variance, not zero population uncertainty.';
    }
    return rocAucVarianceLabel(stat) + ' CI unavailable at the AUC boundary; complete separation does not eliminate population uncertainty.';
  }

  function getRocAucCiWarnings(stats, graphType){
    if(graphType !== 'roc' || !Array.isArray(stats)){ return []; }
    return stats.flatMap((stat, index) => {
      const warning = getRocAucCiWarning(stat);
      return warning ? [stats.length > 1 ? `${stat.name || `Curve ${index + 1}`}: ${warning}` : warning] : [];
    });
  }

  const state = {
    hot: null,
    root: null,
    scheduleDraw: null,
    borderWidth: DEFAULT_ROC_BORDER_WIDTH,
    labelColors: {},
    labelStrokeWidth: {},
    labelOpacity: {},
    labelLinePattern: {},
    diffMethod: 'delong',
    singleRocPMethod: 'off',
    resamplingSeed: ROC_RESAMPLING_DEFAULT_SEED,
    resamplingIterations: ROC_RESAMPLING_DEFAULT_ITERATIONS,
    compareSel: null,
    compareLabel: null,
    compareResultModel: null,
    compareSelection: null,
    minSvgWidth: 0,
    layout: null,
    fileName: 'roc.graph',
    titleText: 'ROC curve',
    axisTitleOverrides: {},
    axisSettings: createDefaultAxisSettings(),
    gridStyle: null,
    autoDrawEnabled: true,
    autoDrawReason: null,
    autoDrawLockedByThreshold: false,
    drawPending: false,
    lastDataShape: { rows: 0, cols: 0 },
    lastAutoDrawEvaluation: null,
    labelPositions: { title: null, xLabel: null, yLabel: null, legend: null, stats: null },
    statsPanelModel: { resultsModel: null, reportModel: null },
    analysisSignature: '',
    statsPanelSignature: '',
    positiveClass: undefined,
    negativeClass: undefined,
    scoreDirection: 'higher',
    controls: null
  };
  let rocAutoDrawManager = null;
  let scheduleDrawRocRaw = () => {};
  let rocFontEventBound = false;
  let rocStatsPValueFormatEventBound = false;
  const rocStatsActionButtonsBound = new WeakSet();

  const rocSessionsByTabId = new Map();
  // Transient visible-DOM projection bridge. Durable state belongs to the owner session map.
  let projectedRocSession = null;

  function invalidateRocRenderCacheForTab(tabLike, reason){
    try{
      const tabId = typeof tabLike === 'string' ? tabLike.trim() : String(tabLike?.id || '').trim();
      if(!tabId){ return false; }
      const sessionApi = global.Main?.session || null;
      const tabs = Array.isArray(sessionApi?.workspaceState?.tabs) ? sessionApi.workspaceState.tabs : [];
      const tab = tabLike && typeof tabLike === 'object' && tabLike.id
        ? tabLike
        : tabs.find(item => item && String(item.id || '') === tabId) || null;
      if(!tab || tab.type !== 'roc'){ return false; }
      let cleared = false;
      if(typeof sessionApi?.clearTabRenderCache === 'function'){
        cleared = sessionApi.clearTabRenderCache(tab, { tabId, reason: reason || 'roc-payload-change' }) || cleared;
      }
      if(typeof sessionApi?.clearTabArchiveRenderCache === 'function'){
        cleared = sessionApi.clearTabArchiveRenderCache(tab, { tabId, reason: reason || 'roc-payload-change' }) || cleared;
      }
      return cleared;
    }catch(err){
      console.debug('Debug: roc render cache invalidation failed', { reason: reason || null, message: err?.message || String(err) });
      return false;
    }
  }

  // Compatibility bridge: visible-DOM projection tab id. Delete after every projection entrypoint receives explicit owner tab metadata.
  function getRocProjectionTabId(){
    return Shared.componentLifecycle?.resolveProjectionTabId?.(roc, projectedRocSession) || String(roc.__boundTabId || projectedRocSession?.tabId || '').trim();
  }

  function getRocProjectionSession(meta = {}, options = {}){
    const tabId = getRocProjectionTabId();
    if(!tabId){ return null; }
    return getRocSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'roc-projection-session' }, { create: options.create !== false });
  }

  function normalizeRocSessionTabId(tabLike = null, meta = {}){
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
      || Shared.workspaceTabs?.getActiveSessionInfo?.('roc')?.tabId
      || getRocProjectionTabId()
      || '';
    return String(resolved || '').trim();
  }

  function createDefaultRocStatsPanelModel(source = {}){
    return normalizeRocStatsPanelModel(source || {});
  }

  function getDefaultRocTitle(graphType = 'roc'){
    return String(graphType || '').toLowerCase() === 'pr' ? 'Precision-Recall curve' : 'ROC curve';
  }

  function isDefaultRocTitle(title){
    const normalized = String(title == null ? '' : title).trim();
    return normalized === getDefaultRocTitle('roc') || normalized === getDefaultRocTitle('pr');
  }

  function createDefaultRocDurableState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    const controls = normalizeRocRuntimeControls(src.controls || src.config || {});
    const bridges = normalizeRocPrismAnalysisBridges(src.prismAnalysisBridges);
    return {
      borderWidth: Number.isFinite(Number(src.borderWidth)) ? Number(src.borderWidth) : DEFAULT_ROC_BORDER_WIDTH,
      labelColors: cloneSimple(src.labelColors) || {},
      labelStrokeWidth: cloneSimple(src.labelStrokeWidth) || {},
      labelOpacity: cloneSimple(src.labelOpacity) || {},
      labelLinePattern: cloneSimple(src.labelLinePattern) || {},
      diffMethod: typeof src.diffMethod === 'string' && src.diffMethod.trim() ? src.diffMethod : 'delong',
      singleRocPMethod: normalizeSingleRocPMethod(src.singleRocPMethod),
      resamplingSeed: normalizeRocResamplingSeed(src.resamplingSeed, ROC_RESAMPLING_DEFAULT_SEED),
      resamplingIterations: normalizeRocResamplingIterations(src.resamplingIterations, ROC_RESAMPLING_DEFAULT_ITERATIONS),
      compareSelection: Object.prototype.hasOwnProperty.call(src, 'compareSelection') ? (src.compareSelection || null) : null,
      rocAnalysisRoles: normalizeRocAnalysisRoles(src.rocAnalysisRoles),
      minSvgWidth: Number.isFinite(Number(src.minSvgWidth)) ? Number(src.minSvgWidth) : 0,
      fileName: typeof src.fileName === 'string' && src.fileName.trim() ? src.fileName : 'roc.graph',
      titleText: src.titleText != null ? String(src.titleText) : getDefaultRocTitle(controls.graphType),
      axisTitleOverrides: normalizeRocAxisTitleOverrides(src.axisTitleOverrides),
      axisSettings: cloneSimple(src.axisSettings || src.axis) || createDefaultAxisSettings(),
      gridStyle: cloneSimple(src.gridStyle) || null,
      autoDrawEnabled: Object.prototype.hasOwnProperty.call(src, 'autoDrawEnabled') ? !!src.autoDrawEnabled : true,
      autoDrawReason: src.autoDrawReason || null,
      autoDrawLockedByThreshold: !!src.autoDrawLockedByThreshold,
      lastDataShape: cloneSimple(src.lastDataShape) || { rows: 0, cols: 0 },
      lastAutoDrawEvaluation: cloneSimple(src.lastAutoDrawEvaluation) || null,
      labelPositions: normalizeRocLabelPositions(src.labelPositions),
      statsPanelModel: createDefaultRocStatsPanelModel(src.statsPanelModel || src.statsPanel || src.stats || {}),
      prismAnalysisBridges: bridges,
      intervalSettings: restoreRocIntervalSettings(src, bridges),
      analysisSignature: src.analysisSignature == null ? '' : String(src.analysisSignature),
      statsPanelSignature: src.statsPanelSignature == null ? '' : String(src.statsPanelSignature),
      positiveClass: Object.prototype.hasOwnProperty.call(src, 'positiveClass') ? src.positiveClass : undefined,
      negativeClass: Object.prototype.hasOwnProperty.call(src, 'negativeClass') ? src.negativeClass : undefined,
      scoreDirection: normalizeRocScoreDirection(src.scoreDirection),
      controls
    };
  }

  function createDefaultRocResultsState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      statsPanelModel: createDefaultRocStatsPanelModel(src.statsPanelModel || src.statsPanel || src.stats || {}),
      compareSelection: Object.prototype.hasOwnProperty.call(src, 'compareSelection') ? (src.compareSelection || null) : null,
      diffMethod: typeof src.diffMethod === 'string' && src.diffMethod.trim() ? src.diffMethod : 'delong',
      compareResult: normalizeRocCompareResultModel(src.compareResult || null),
      singleCurveInference: normalizeRocSingleCurveInference(src.singleCurveInference || src.stats?.singleCurveInference),
      curveEstimates: normalizeRocCurveEstimates(src.curveEstimates)
    };
  }

  // The numerical report is the ordinary engine's accepted result, not a
  // second calculation cache. Infinity is a valid likelihood-ratio outcome;
  // JSON null denotes an unavailable estimate, not infinity or zero.
  function normalizeRocCutoffResults(source, positiveCount, negativeCount){
    if(!source || !['≥','≤'].includes(source.operator)
      || !['Youden index','maximum F1 score'].includes(source.method)
      || !Array.isArray(source.rows)){
      return null;
    }
    const ratio = value => value === Infinity || value === 'Infinity'
      ? 'Infinity' : typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    const probability = value => typeof value === 'number' && Number.isFinite(value)
      && value >= 0 && value <= 1 ? value : null;
    const rows = [];
    let previous = null;
    for(const row of source.rows){
      if(!row || !Number.isFinite(row.threshold) || !Number.isFinite(row.analysisThreshold)
        || row.threshold !== (source.operator === '≤' ? -row.analysisThreshold : row.analysisThreshold)
        || row.cutoffOperator !== source.operator
        || !Object.hasOwn(ROC_RATE_CI_LABELS, row.rateCiMethod)
        || !['tp','fp','tn','fn'].every(key => Number.isSafeInteger(row[key]) && row[key] >= 0)
        || row.tp + row.fn !== positiveCount || row.fp + row.tn !== negativeCount
        || (previous && (row.analysisThreshold >= previous.analysisThreshold
          || row.tp < previous.tp || row.fp < previous.fp
          || row.tp + row.fp <= previous.tp + previous.fp))
        || row.tp + row.fp === 0){
        return null;
      }
      const result = {
        threshold:row.threshold, analysisThreshold:row.analysisThreshold, cutoffOperator:source.operator,
        tp:row.tp, fp:row.fp, tn:row.tn, fn:row.fn, rateCiMethod:row.rateCiMethod
      };
      for(const field of ['sensitivity','specificity','ppv','npv','accuracy','f1']){
        const value = probability(row[field]);
        if(value === null && !(field === 'npv' && row.tn + row.fn === 0)){
          return null;
        }
        result[field] = value;
      }
      if(!Number.isFinite(row.youden) || row.youden < -1 || row.youden > 1
        || !Number.isFinite(row.distanceToTopLeft) || row.distanceToTopLeft < 0){
        return null;
      }
      result.youden = row.youden;
      result.distanceToTopLeft = row.distanceToTopLeft;
      for(const field of ['lrPositive','lrNegative']){
        result[field] = ratio(row[field]);
        if(result[field] === null){ return null; }
      }
      for(const field of ['sensitivityCi','specificityCi','ppvCi','npvCi','accuracyCi','lrPositiveCi','lrNegativeCi']){
        const interval = row[field];
        if(interval == null){
          result[field] = null;
          continue;
        }
        const convert = field.startsWith('lr') ? ratio : probability;
        const low = convert(interval.low), high = convert(interval.high);
        if(low === null || high === null || Number(low) > Number(high)){
          return null;
        }
        result[field] = {low,high};
      }
      rows.push(result);
      previous = result;
    }
    if(rows.length){
      if(!positiveCount || !negativeCount || previous.tp !== positiveCount || previous.fp !== negativeCount
        || !Number.isSafeInteger(source.selectedIndex) || source.selectedIndex < 0 || source.selectedIndex >= rows.length){
        return null;
      }
    }else if((positiveCount && negativeCount) || source.selectedIndex !== null){
      return null;
    }
    return {operator:source.operator, method:source.method, selectedIndex:source.selectedIndex, rows};
  }

  // Version 1 held only scalar curve estimates. Old archives use the ordinary
  // redraw to reconstruct the missing cutoff report instead of guessing it.
  function normalizeRocCurveEstimates(source){
    if(!source || source.version !== 2 || typeof source.signature !== 'string'
      || !source.signature || !Array.isArray(source.curves) || !source.curves.length){
      return null;
    }
    const numberOrNull = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
    const probability = value => {
      const n = numberOrNull(value);
      return n !== null && n >= 0 && n <= 1 ? n : null;
    };
    const textOrNull = value => typeof value === 'string' ? value : null;
    const curves = [];
    for(const [index, curve] of source.curves.entries()){
      if(!curve || curve.index !== index || typeof curve.name !== 'string'
        || !Number.isSafeInteger(curve.positiveCount) || curve.positiveCount < 0
        || !Number.isSafeInteger(curve.negativeCount) || curve.negativeCount < 0
        || !(typeof curve.ciLevel === 'number' && curve.ciLevel > 0 && curve.ciLevel < 1)){
        return null;
      }
      const aucSe = numberOrNull(curve.aucSe);
      const aucCiLow = probability(curve.aucCiLow), aucCiHigh = probability(curve.aucCiHigh);
      if(aucSe !== null && aucSe < 0
        || (aucCiLow === null) !== (aucCiHigh === null)
        || (aucCiLow !== null && aucCiLow > aucCiHigh)){
        return null;
      }
      const cutoff = normalizeRocCutoffResults(curve.cutoff, curve.positiveCount, curve.negativeCount);
      if(!cutoff){ return null; }
      curves.push({
        index, name:curve.name, cutoff,
        aucZ:numberOrNull(curve.aucZ), mannWhitneyU:numberOrNull(curve.mannWhitneyU),
        auc:probability(curve.auc), avgPrecision:probability(curve.avgPrecision),
        aucSe, aucCiLow, aucCiHigh, ciLevel:curve.ciLevel,
        aucCiMethod:textOrNull(curve.aucCiMethod), aucVarianceMethod:textOrNull(curve.aucVarianceMethod),
        rateCiMethod:textOrNull(curve.rateCiMethod),
        positiveCount:curve.positiveCount, negativeCount:curve.negativeCount,
        pVal:probability(curve.pVal), pRequestedMethod:textOrNull(curve.pRequestedMethod),
        pMethod:textOrNull(curve.pMethod), pFallbackReason:textOrNull(curve.pFallbackReason)
      });
    }
    return {version:2, signature:source.signature, curves};
  }

  function captureRocCurveEstimates(stats, signature){
    return normalizeRocCurveEstimates({
      version:2, signature,
      curves:(Array.isArray(stats) ? stats : []).map((stat,index)=>{
        const rows = stat.thresholdRows;
        return {...stat,index,cutoff:{
          operator:stat.cutoffOperator, method:stat.thresholdMethod, rows,
          selectedIndex:Array.isArray(rows) && rows.length ? rows.findIndex(row=>row.threshold === stat.thr) : null
        }};
      })
    });
  }

  function currentRocCurveEstimates(owner){
    const estimates = normalizeRocCurveEstimates(owner?.results?.curveEstimates);
    return estimates && estimates.signature === owner?.state?.analysisSignature ? estimates : null;
  }

  function normalizeRocSingleCurveInference(source){
    const src = source && typeof source === 'object' ? source : null;
    if(!src || typeof src.signature !== 'string' || !src.signature || !Array.isArray(src.curves)){
      return null;
    }
    const curves = src.curves.map((curve, index) => {
      const value = curve && typeof curve === 'object' ? curve : {};
      const uncertainty = value.aucUncertainty && typeof value.aucUncertainty === 'object' ? value.aucUncertainty : {};
      const pValue = toNumericPValue(uncertainty.pValue);
      if(!Number.isFinite(pValue) || pValue < 0 || pValue > 1){ return null; }
      const numberOrNull = candidate => candidate == null || (typeof candidate === 'string' && candidate.trim() === '')
        ? null
        : (Number.isFinite(Number(candidate)) ? Number(candidate) : null);
      return {
        index: Number.isInteger(Number(value.index)) ? Number(value.index) : index,
        name: String(value.name || ''),
        aucUncertainty: {
          pValue,
          pMethod: uncertainty.pMethod == null ? null : String(uncertainty.pMethod),
          pRequestedMethod: uncertainty.pRequestedMethod == null ? null : String(uncertainty.pRequestedMethod),
          pFallbackReason: uncertainty.pFallbackReason == null ? null : String(uncertainty.pFallbackReason),
          mannWhitneyU: numberOrNull(uncertainty.mannWhitneyU),
          mannWhitneyZ: numberOrNull(uncertainty.mannWhitneyZ),
          exactPValue: uncertainty.exactPValue === true
        }
      };
    }).filter(Boolean);
    return curves.length ? { signature: migrateRocSingleCurveSignature(src.signature), curves } : null;
  }

  function normalizeRocPrismAnalysisBridges(value){
    return (Array.isArray(value) ? value : [])
      .map(entry => Shared.prismAnalyses?.parameterOnlyBridge?.(entry))
      .filter(Boolean);
  }

  function attachRocPrismAnalyses(result, ownerSession){
    if(!ownerSession?.state || !result){ return null; }
    const bridges = Shared.prismAnalyses?.createNativeAnalysisBridges?.(result.prismAnalyses, {
      analysisClasses: ['ROC_CURVE'],
      sourceSheetId: result?.prismTableId,
      sourceDatasetIds: [
        ...(result?.prismSourceBinding?.viewDatasetIds || result?.prismSourceBinding?.datasetIds || []),
        ...(result?.prismSourceBinding?.graphDatasetIds || [])
      ]
    }) || [];
    const verified = result.prismMeta?.graphTypeSource === 'verified-native-roc-recomputed';
    const selectedIds = verified ? result.prismMeta.nativeAnalysisUids : [];
    if(verified && selectedIds?.length !== 1) throw new Error('Verified ROC graph must select one analysis.');
    const normalized = normalizeRocPrismAnalysisBridges(bridges);
    const imported = resolveRocImportedIntervalSettings(normalized, selectedIds?.[0]);
    ownerSession.state.prismAnalysisBridges = normalized;
    const calculated = Shared.prismAnalyses.selectCalculatedNativeImportBridge(result, normalized, 'roc');
    if(calculated){
      ownerSession.state.singleRocPMethod = normalizeSingleRocPMethod(calculated.settings.aucHypothesisMethod);
      if(isRocSessionActive(ownerSession)) state.singleRocPMethod = ownerSession.state.singleRocPMethod;
    }
    if(normalized.length || ownerSession.state.intervalSettings === null){
      ownerSession.state.intervalSettings = imported;
    }
    ownerSession.updatedAt = Date.now();
    return rocAnalysisImportPayloadPatch(ownerSession);
  }

  function rocAnalysisImportPayloadPatch(owner){
    return {
      config: { prismAnalysisBridges: cloneSimple(owner.state.prismAnalysisBridges) },
      stats: { intervalSettings: cloneSimple(owner.state.intervalSettings),
        singleRocPMethod: owner.state.singleRocPMethod }
    };
  }

  function createDefaultRocNotesState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      text: src.text == null ? '' : String(src.text),
      open: !!src.open
    };
  }

  // The comparison result is an owner-local numerical record, not a
  // presentation string. In particular a missing p-value is never zero.
  function normalizeRocComparisonResult(result){
    if(!result||!Number.isFinite(result.diff)) return null;
    const finite=value=>Number.isFinite(value)?value:null;
    const ci=Array.isArray(result.ci)&&result.ci.length===2&&result.ci.every(Number.isFinite)
      ? result.ci.slice():null;
    const available=result.inferenceAvailable!==false&&isValidPValue(result.p);
    return {
      diff:result.diff,p:available?toNumericPValue(result.p):null,ci:available?ci:null,
      inferenceAvailable:available,
      warning:typeof result.warning==='string'?result.warning:null,
      method:typeof result.method==='string'?result.method:null,
      ciLevel:finite(result.ciLevel),se:finite(result.se),z:finite(result.z),
      pairedCount:finite(result.pairedCount),positiveCount:finite(result.positiveCount),
      negativeCount:finite(result.negativeCount),seed:finite(result.seed),iterations:finite(result.iterations)
    };
  }

  function normalizeRocCompareResultModel(source = null){
    const src=source&&typeof source==='object'?source:null;
    if(!src) return null;
    const result=normalizeRocComparisonResult(src.result||src);
    if(!result) return null;
    return {
      graphType: String(src.graphType || '').toLowerCase() === 'pr' ? 'pr' : 'roc',
      diffMethod: typeof src.diffMethod === 'string' && src.diffMethod.trim() ? src.diffMethod : 'delong',
      resamplingSeed: normalizeRocResamplingSeed(src.resamplingSeed, ROC_RESAMPLING_DEFAULT_SEED),
      resamplingIterations: normalizeRocResamplingIterations(src.resamplingIterations, ROC_RESAMPLING_DEFAULT_ITERATIONS),
      compareSelection: src.compareSelection == null ? null : String(src.compareSelection),
      signature: src.signature == null ? '' : String(src.signature),
      displayText: src.displayText == null ? '' : String(src.displayText),
      result
    };
  }

  function buildRocCompareResultSignature({ graphType, diffMethod, compareSelection, pairsA, pairsB, resamplingSeed, resamplingIterations, positiveClass, negativeClass, scoreDirection, roleContext = null, alpha = 0.05 } = {}){
    // Use the identical admitted, ordered subject set as the estimator.
    const aligned=alignPairedCurveObservations(pairsA,pairsB);
    return JSON.stringify({
      rocReportVersion:ROC_COMPARISON_CONTRACT_VERSION,
      graphType: String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc',
      diffMethod: String(diffMethod || 'delong'),
      compareSelection: compareSelection == null ? null : String(compareSelection),
      ...(roleContext ? { roleContext } : {}),
      resamplingSeed: normalizeRocResamplingSeed(resamplingSeed, ROC_RESAMPLING_DEFAULT_SEED),
      resamplingIterations: normalizeRocResamplingIterations(resamplingIterations, ROC_RESAMPLING_DEFAULT_ITERATIONS),
      positiveClass,
      negativeClass,
      scoreDirection: normalizeRocScoreDirection(scoreDirection),
      alpha: Number.isFinite(Number(alpha)) && Number(alpha) > 0 && Number(alpha) < 1 ? Number(alpha) : 0.05,
      aligned:aligned.map(row=>[row.observationIndex,row.label,row.score1,row.score2])
    });
  }

  function normalizeRocAnalysisSignatureData(data, columns = null){
    const matrix = Array.isArray(data) ? data : [];
    const header = Array.isArray(matrix[0]) ? matrix[0] : [];
    const usedColumns = columns || header
      .map((value, index) => ({ value, index }))
      .filter(entry => entry.value != null && String(entry.value).trim() !== '')
      .map(entry => entry.index);
    if(!usedColumns.length){
      return [];
    }
    const normalized = matrix.map(row => usedColumns.map(index => row?.[index] ?? null));
    while(normalized.length > 1){
      const row = normalized[normalized.length - 1];
      const hasValue = row.some(value => value != null && (typeof value === 'number' ? !Number.isNaN(value) : String(value).trim() !== ''));
      if(hasValue){ break; }
      normalized.pop();
    }
    return normalized;
  }

  function buildRocAnalysisSignature({ data, graphType, positiveClass, negativeClass, scoreDirection, singleRocPMethod, diffMethod, compareSelection, resamplingSeed, resamplingIterations, roleContext = null, alpha = 0.05, intervalPlan = null } = {}){
    return JSON.stringify({
      rocReportVersion: ROC_REPORT_VERSION,
      data: roleContext ? data : normalizeRocAnalysisSignatureData(data),
      ...(roleContext ? { roleContext } : {}),
      graphType: String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc',
      positiveClass,
      negativeClass,
      scoreDirection: normalizeRocScoreDirection(scoreDirection),
      alpha: Number.isFinite(Number(alpha)) && Number(alpha) > 0 && Number(alpha) < 1 ? Number(alpha) : 0.05,
      singleRocPMethod: normalizeSingleRocPMethod(singleRocPMethod),
      diffMethod: String(diffMethod || 'delong'),
      compareSelection: compareSelection == null ? null : String(compareSelection),
      resamplingSeed: normalizeRocResamplingSeed(resamplingSeed, ROC_RESAMPLING_DEFAULT_SEED),
      resamplingIterations: normalizeRocResamplingIterations(resamplingIterations, ROC_RESAMPLING_DEFAULT_ITERATIONS),
      intervalPlan: intervalPlan ? cloneSimple(intervalPlan) : null
    });
  }

  function buildRocSingleCurveSignature({ data, graphType, positiveClass, negativeClass, scoreDirection, singleRocPMethod, roleContext = null } = {}){
    return JSON.stringify({
      singleCurveContract: 1,
      data: roleContext ? data : normalizeRocAnalysisSignatureData(data),
      ...(roleContext ? { roleContext } : {}),
      graphType: String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc',
      positiveClass,
      negativeClass,
      scoreDirection: normalizeRocScoreDirection(scoreDirection),
      singleRocPMethod: normalizeSingleRocPMethod(singleRocPMethod)
    });
  }

  function migrateRocSingleCurveSignature(signature){
    let source;
    try{ source = JSON.parse(signature); }catch(_err){ return signature; }
    if(source && !Object.hasOwn(source, 'singleCurveContract')
      && Array.isArray(source.data) && Object.hasOwn(source, 'nativeAnalysisSettings')
      && Object.hasOwn(source, 'alpha') && Object.hasOwn(source, 'singleRocPMethod')){
      // The legacy Mann-Whitney p-value did not depend on either CI method or alpha.
      return buildRocSingleCurveSignature(source);
    }
    return signature;
  }

  function captureRocSingleCurveInference(seriesAnalyses, signature){
    const curves = (Array.isArray(seriesAnalyses) ? seriesAnalyses : []).map((analysis, index) => ({
      index,
      name: String(analysis?.serie?.name || ''),
      aucUncertainty: analysis?.aucUncertainty || null
    }));
    return normalizeRocSingleCurveInference({ signature, curves });
  }

  function applyRocSingleCurveInference(seriesAnalyses, savedModel, signature){
    const stored = normalizeRocSingleCurveInference(savedModel);
    if(!Shared.componentLifecycle.matchesComputedResultSignature(stored?.signature, signature) || !Array.isArray(seriesAnalyses)){
      return seriesAnalyses;
    }
    const updated = seriesAnalyses.slice();
    stored.curves.forEach(curve => {
      const index = curve.index;
      const analysis = updated[index];
      if(!analysis || (curve.name && String(analysis.serie?.name || '') !== curve.name)){
        return;
      }
      updated[index] = {
        ...analysis,
        aucUncertainty: {
          ...(analysis.aucUncertainty || {}),
          ...curve.aucUncertainty
        }
      };
    });
    return updated;
  }

  function normalizeRocAnalysisRoles(source){
    if(!source || typeof source.sourceIdentity !== 'string' || !source.sourceIdentity) return null;
    const valid = id => Number.isSafeInteger(id) && id >= 0;
    const outcome = source.outcomeColumnId;
    const comparison = source.comparisonColumnIds ?? null;
    if(!valid(outcome) || (comparison !== null && (!Array.isArray(comparison) || comparison.length !== 2
      || !comparison.every(valid) || new Set([outcome, ...comparison]).size !== 3))) return null;
    return { sourceIdentity:source.sourceIdentity, outcomeColumnId:outcome,
      comparisonColumnIds:comparison ? comparison.slice() : null };
  }

  const rocRoleIdentity = evidence => evidence?.roleIdentity || evidence?.sourceIdentity || null;
  const rocRoleColumnIds = evidence => evidence?.roleColumnIds || evidence?.columnIds || null;

  function resolveRocAnalysisColumns(data, roles = null, evidence = null, physicalColumns = null){
    const header = Array.isArray(data?.[0]) ? data[0] : [];
    const sourceColumns = rocRoleColumnIds(evidence);
    const columnIds = evidence && Array.isArray(sourceColumns)
      ? header.map((_, index) => sourceColumns[physicalColumns ? physicalColumns[index] : index] ?? null) : null;
    const roleIdentity = rocRoleIdentity(evidence);
    const labelIndex = roles
      ? (roles.sourceIdentity === roleIdentity ? columnIds?.indexOf(roles.outcomeColumnId) ?? -1 : -1)
      : Math.max(0, header.findIndex(value => String(value).trim().toLowerCase() === 'label'));
    const scoreColumns = header.map((_, index) => index)
      .filter(index => labelIndex >= 0 && index !== labelIndex && header[index] != null && String(header[index]).trim() !== ''
        && (!roles || columnIds[index] !== null));
    const scores = columnIds ? scoreColumns.map(index => columnIds[index]) : null;
    const pair = roles?.comparisonColumnIds && scores && labelIndex >= 0
      ? roles.comparisonColumnIds.map(id => scores.indexOf(id)) : null;
    return { header, labelIndex, scoreColumns, columnIds, scores,
      compareSelection:pair?.every(index => index >= 0) ? pair.join(',') : null };
  }

  function getRocAnalysisInput(owner = getActiveRocSessionForState(), hotInstance = owner?.managers?.hot){
    const ownedHot = hotInstance && owner && rocHotBelongsToSession(hotInstance, owner) ? hotInstance : null;
    const snapshot = ownedHot && (ownedHot.getIncludedDataSnapshot?.() || Shared.hot?.getIncludedDataSnapshot?.(ownedHot));
    const data = snapshot?.matrix || (ownedHot ? getRocAnalysisData(ownedHot) : []);
    const roles = owner?.state?.rocAnalysisRoles || null;
    const columns = resolveRocAnalysisColumns(data,roles,snapshot?.sourceEvidence,snapshot?.columnIds);
    return { data, ...columns, evidence:snapshot?.sourceEvidence || null, roles,
      physicalRows:snapshot?.rowIds || null,
      compareSelection:roles ? columns.compareSelection : owner?.state?.compareSelection || null };
  }

  // The signature matrix follows the numerical role order, not the title
  // "Label" or an editor ordinal. Equal values and duplicate titles cannot
  // make another physical curve or source lifetime a valid cached result.
  function rocSignatureSource(input){
    const {data,roles,evidence,labelIndex,scoreColumns,scores,physicalRows}=input;
    if(!roles || roles.sourceIdentity!==rocRoleIdentity(evidence) || labelIndex<0) return {data};
    const matrix=normalizeRocAnalysisSignatureData(data,[labelIndex,...scoreColumns]);
    return {data:matrix,roleContext:{sourceIdentity:evidence.sourceIdentity,
      ...(Number.isSafeInteger(evidence.sourceRevision) ? {sourceRevision:evidence.sourceRevision} : {}),
      roleIdentity:roles.sourceIdentity,
      outcomeColumnId:roles.outcomeColumnId,scoreColumnIds:scores,
      rowIds:physicalRows?.slice(0,matrix.length).map(index=>evidence.rowIds[index] ?? null) || null}};
  }

  function inferRocAnalysisRoles(data,evidence,legacySelection = null){
    const roleIdentity=rocRoleIdentity(evidence), columnIds=rocRoleColumnIds(evidence);
    if(!roleIdentity || !Array.isArray(columnIds)) return null;
    const {labelIndex,scoreColumns} = resolveRocAnalysisColumns(data);
    const outcome = columnIds[labelIndex];
    const pair = typeof legacySelection === 'string' && /^\d+,\d+$/.test(legacySelection)
      ? legacySelection.split(',').map(index => columnIds[scoreColumns[Number(index)]]) : null;
    return normalizeRocAnalysisRoles({sourceIdentity:roleIdentity,outcomeColumnId:outcome,
      comparisonColumnIds:pair?.every(Number.isSafeInteger) && new Set([outcome,...pair]).size === 3 ? pair : null});
  }

  // Source-policy history owns changes to the outcome/score role record,
  // not a remapped dropdown ordinal. Removal of a column leaves its role
  // dormant in the same lifetime; replacement creates a new role context.
  roc.resolveTableSourceDefaults = function(payload,{tab,sourceEvidence,previousEvidence,sourceMutation}){
    const axes = Shared.linkedDatasets.sourceAxes;
    const evidence = sourceEvidence || axes.resolveOwner(payload);
    if(!evidence) return null;
    const before = {rocAnalysisRoles:payload.config?.rocAnalysisRoles};
    const roles = normalizeRocAnalysisRoles(before.rocAnalysisRoles);
    const roleIdentity=rocRoleIdentity(evidence);
    if(roles?.sourceIdentity === roleIdentity) return null;
    const previous = tab.payload;
    const priorEvidence = previousEvidence || axes.resolveOwner(previous);
    const continuing = rocRoleIdentity(priorEvidence) === roleIdentity;
    // Legacy selection migration is bounded to an unfiltered, unmasked raw
    // matrix. A positional selection in any other projection lacks proof.
    const legacy = continuing && !roles && !previous?.dataViews
      && !Object.keys(previous?.filters?.columns || {}).length
      && !['rows','cols','cells'].some(key => (previous?.exclusions?.[key]?.length || 0) > 0)
      && !(Array.isArray(previous?.exclusions) && previous.exclusions.length)
      ? previous.stats?.compareSelection : null;
    const next = continuing && !roles
      ? inferRocAnalysisRoles(previous.data,priorEvidence,legacy)
      : inferRocAnalysisRoles(payload.data,evidence);
    if(!next) return null;
    if(sourceMutation?.kind === 'restore' && roles) return null;
    return {before,after:{rocAnalysisRoles:next}};
  };

  roc.matchesTableSourceDefaults = function(config,expected,other){
    const current={rocAnalysisRoles:config?.rocAnalysisRoles};
    return JSON.stringify(Shared.undoManager.presentation.replayFields(current,other,expected))===JSON.stringify(current);
  };

  roc.projectTableSourceDefaults = function(tab){
    const owner=getRocSession(tab.id,{reason:'roc-source-roles-committed'},{create:false});
    if(!owner) return;
    owner.state.rocAnalysisRoles=normalizeRocAnalysisRoles(tab.payload.config?.rocAnalysisRoles);
    if(isRocSessionActive(owner)){
      const input=getRocAnalysisInput(owner);
      populateRocCompareOptions(input.scoreColumns.map((column,index)=>String(input.header[column] || `Model ${index+1}`)),owner,input);
    }
  };

  function getRocAnalysisData(hotInstance = state.hot){
    if(typeof hotInstance?.getIncludedDataMatrix === 'function'){
      return hotInstance.getIncludedDataMatrix() || [];
    }
    return Shared.hot?.getIncludedDataMatrix?.(hotInstance) || [];
  }

  function formatRocCompareResultText(graphType, diffMethod, diffResult, options = {}){
    const result = diffResult && typeof diffResult === 'object' ? diffResult : {};
    const diff = result.diff;
    const p = toNumericPValue(result.p);
    const ci = Array.isArray(result.ci) ? result.ci : null;
    const ciPercent = resolveRocComparisonCiPercent(result, options);
    const ciText = ci && Number.isFinite(Number(ci[0])) && Number.isFinite(Number(ci[1]))
      ? `; ${ciPercent}% CI [${Number(ci[0]).toFixed(3)}, ${Number(ci[1]).toFixed(3)}]`
      : '';
    const method = String(result.method || diffMethod || '').toLowerCase();
    if(!Number.isFinite(diff)) return '';
    const metric = graphType === 'roc' ? 'ΔAUC' : 'ΔAP';
    if(result.inferenceAvailable===false){
      return metric+' = '+diff.toFixed(3)+'; inference unavailable. '+(result.warning||'');
    }
    if(!isValidPValue(p)) return '';
    if(graphType === 'roc' && method === 'delong'){
      return `${metric} = ${diff.toFixed(3)}${ciText}; ${formatRocPExpression(p)}`;
    }
    if(method.includes('bootstrap')){
      return `${metric} = ${diff.toFixed(3)}${ciText}; ${formatRocPExpression(p)}`;
    }
    if(method.includes('permutation')){
      return `${metric} = ${diff.toFixed(3)}; ${formatRocPExpression(p)}`;
    }
    return '';
  }

  function createDefaultRocAdvisorState(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    return {
      open: !!src.open,

      answers: cloneSimple(src.answers) || {},
      lastApplied: cloneSimple(src.lastApplied) || null
    };
  }

  function getRocAdvisorState(session = null){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(shaped){
      return shaped.advisor;
    }
    return rocAdvisorState;
  }

  function setRocAdvisorState(value, session = null){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const next = value === shaped?.advisor ? value : createDefaultRocAdvisorState(value || {});
    if(shaped){
      shaped.advisor = next;
      shaped.updatedAt = Date.now();
    }
    if(!shaped || isRocSessionActive(shaped)){
      Object.assign(rocAdvisorState, next);
    }
    return next;
  }

  function createDefaultRocRefs(root = null){
    return {
      root: root || null,
      tablePanel: null,
      graphPanel: null,
      panelResizer: null,
      svgBox: null,
      configPanel: null,
      hotWrapper: null,
      hotContainer: null,
      plotDiv: null,
      statsResults: null,
      statsControls: null,
      statsAdvisor: null,
      renderRow: null,
      renderButton: null,
      autoDrawNotice: null,
      showGrid: null,
      showFrame: null,
      fontSize: null,
      fontSizeVal: null,
      showLegend: null,
      showComparisonOnPlot: null,
      showComparisonOnPlotLabel: null,
      graphType: null,
      positiveClass: null,
      scoreDirection: null,
      loadExampleBtn: null,
      importBtn: null,
      fileInput: null,
      notesControl: null,
      legendControl: null
    };
  }

  function createDefaultRocDrawRuntime(source = {}){
    const src = source && typeof source === 'object' ? source : {};
    const generation = Number(src.generation ?? src.drawGeneration);
    const normalizeGraphType = value => String(value || '').toLowerCase() === 'pr' ? 'pr' : (value ? 'roc' : null);
    return {
      generation: Number.isFinite(generation) && generation >= 0 ? generation : 0,
      scheduled: src.scheduled === true,
      inProgress: src.inProgress === true,
      lastStatus: typeof src.lastStatus === 'string' ? src.lastStatus : 'idle',
      lastReason: typeof src.lastReason === 'string' ? src.lastReason : null,
      requestedGraphType: normalizeGraphType(src.requestedGraphType),
      publishedGraphType: normalizeGraphType(src.publishedGraphType),
      // requestOptions belongs only to accepted scheduled/running work. deferredOptions is
      // owner-scoped replay work retained when a tab becomes inactive before publication.
      // Neither belongs in the durable payload/runtime snapshot.
      requestOptions: normalizeRocQueuedDrawOptions(src.requestOptions || src.scheduledOptions),
      deferredOptions: normalizeRocQueuedDrawOptions(src.deferredOptions),
      updatedAt: Number.isFinite(Number(src.updatedAt)) ? Number(src.updatedAt) : Date.now()
    };
  }

  function getRocDrawRuntime(session = null){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    return shaped?.timers?.drawRuntime || createDefaultRocDrawRuntime();
  }

  function updateRocDrawRuntime(session = null, mutator = null){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!shaped){
      return createDefaultRocDrawRuntime();
    }
    const runtime = createDefaultRocDrawRuntime(shaped.timers?.drawRuntime || {});
    if(typeof mutator === 'function'){
      mutator(runtime);
    }
    runtime.updatedAt = Date.now();
    shaped.timers.drawRuntime = runtime;
    shaped.updatedAt = Date.now();
    return runtime;
  }

  function cleanupRocFramePublication(session = null){
    const shaped = ensureRocSessionOwnershipShape(session);
    const publication = shaped?.timers?.framePublication || null;
    if(!publication){ return false; }
    shaped.timers.framePublication = null;
    publication.cleanup?.();
    return true;
  }

  function deactivateRocDrawOwner(tabLike = null, reason = 'roc-tab-deactivated'){
    const tabId = normalizeRocSessionTabId(tabLike, { tabId: typeof tabLike === 'string' ? tabLike : tabLike?.id || null });
    const session = tabId ? getRocSession(tabId, { tabId, reason }, { create: false }) : null;
    if(!session){ return false; }
    const current = getRocDrawRuntime(session);
    const deferredOptions = mergeRocDrawOptions(current.deferredOptions, current.requestOptions);
    cleanupRocFramePublication(session);
    updateRocDrawRuntime(session, runtime => {
      runtime.generation = Number(runtime.generation || 0) + 1;
      runtime.scheduled = false;
      runtime.inProgress = false;
      runtime.requestOptions = null;
      runtime.deferredOptions = deferredOptions;
      runtime.lastStatus = deferredOptions ? 'deferred' : 'idle';
      runtime.lastReason = reason;
    });
    return true;
  }

  function createRocSession({ tabId, root = null, initialState = null } = {}){
    const normalizedTabId = String(tabId || '').trim();
    const source = initialState && typeof initialState === 'object' ? initialState : {};
    const durableSource = source.state && typeof source.state === 'object' ? source.state : source;
    return {
      componentKey: 'roc',
      tabId: normalizedTabId,
      root: root || null,
      state: createDefaultRocDurableState(durableSource),
      results: createDefaultRocResultsState({
        statsPanelModel: durableSource.statsPanelModel || durableSource.statsPanel || source.statsPanel || source.stats,
        compareSelection: durableSource.compareSelection || source.compareSelection || source.stats?.compareSelection,
        diffMethod: durableSource.diffMethod || source.diffMethod || source.stats?.diffMethod,
        compareResult: durableSource.compareResult || source.compareResult || source.stats?.compareResult,
        singleCurveInference: source.results?.singleCurveInference || source.stats?.singleCurveInference,
        curveEstimates: source.results?.curveEstimates || source.stats?.curveEstimates || durableSource.curveEstimates
      }),
      refs: createDefaultRocRefs(root || null),
      cache: {
        render: null,
        analysisModel: null,
        emptyPayloadTemplate: cloneSimple(emptyPayloadTemplate) || null
      },
      timers: {
        scheduleDraw: null,
        drawRuntime: createDefaultRocDrawRuntime(),
        framePublication: null
      },
      managers: {
        hot: null,
        autoDraw: null,
        dataViews: null,
        layout: null,
      },
      notes: createDefaultRocNotesState(source.notes || durableSource.notes || {}),
      advisor: createDefaultRocAdvisorState(source.advisor || source.stats?.advisor || {}),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  const rocSessionShapeGuard = Shared.componentLifecycle.createSessionShapeGuard({
    getOwnerKey: session => session.tabId,
    fields: [
      {
        key: 'state',
        normalize: value => createDefaultRocDurableState(value || {})
      },
      {
        key: 'results',
        normalize: (value, session) => createDefaultRocResultsState(value || {
          statsPanelModel: session.state?.statsPanelModel,
          compareSelection: session.state?.compareSelection,
          diffMethod: session.state?.diffMethod,
          compareResult: session.state?.compareResult
        })
      },
      {
        key: 'drawRuntime',
        get: session => session.timers?.drawRuntime,
        set: (session, value) => { session.timers.drawRuntime = value; },
        normalize: (value, session) => createDefaultRocDrawRuntime(value || {
          drawGeneration: session.timers?.drawGeneration
        })
      },
      {
        key: 'notes',
        normalize: value => createDefaultRocNotesState(value || {})
      },
      {
        key: 'advisor',
        normalize: value => createDefaultRocAdvisorState(value || {})
      }
    ]
  });

  function ensureRocSessionOwnershipShape(session){
    if(!session || typeof session !== 'object'){
      return null;
    }
    session.componentKey = 'roc';
    session.tabId = String(session.tabId || '').trim();
    session.root = normalizeRocRefValue(session.root) || null;
    session.refs = createRocRefsSnapshot(session.refs && typeof session.refs === 'object' ? session.refs : createDefaultRocRefs(session.root || null));
    session.refs.root = normalizeRocRefValue(session.refs.root) || session.root || null;
    session.cache = session.cache && typeof session.cache === 'object' ? session.cache : {};
    if(!Object.prototype.hasOwnProperty.call(session.cache, 'render')){ session.cache.render = null; }
    if(!Object.prototype.hasOwnProperty.call(session.cache, 'analysisModel')){ session.cache.analysisModel = null; }
    if(!Object.prototype.hasOwnProperty.call(session.cache, 'emptyPayloadTemplate')){ session.cache.emptyPayloadTemplate = null; }
    session.timers = session.timers && typeof session.timers === 'object' ? session.timers : {};
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'scheduleDraw')){ session.timers.scheduleDraw = null; }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'framePublication')){ session.timers.framePublication = null; }
    if(!session.timers.drawRuntime
      && Object.prototype.hasOwnProperty.call(session.timers, 'drawGeneration')){
      session.timers.drawRuntime = createDefaultRocDrawRuntime({
        drawGeneration: session.timers.drawGeneration
      });
    }
    if(!Object.prototype.hasOwnProperty.call(session.timers, 'drawRuntime')){ session.timers.drawRuntime = null; }
    delete session.timers.pendingDrawOptions;
    delete session.timers.drawGeneration;
    session.managers = session.managers && typeof session.managers === 'object' ? session.managers : {};
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'hot')){ session.managers.hot = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'autoDraw')){ session.managers.autoDraw = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'dataViews')){ session.managers.dataViews = null; }
    if(!Object.prototype.hasOwnProperty.call(session.managers, 'layout')){ session.managers.layout = null; }
    rocSessionShapeGuard(session);
    session.updatedAt = Number.isFinite(Number(session.updatedAt)) ? Number(session.updatedAt) : Date.now();
    return session;
  }

  function getRocSession(tabLike = null, meta = {}, options = {}){
    const tabId = normalizeRocSessionTabId(tabLike, meta);
    if(!tabId){
      return options.fallbackActive === true ? ensureRocSessionOwnershipShape(projectedRocSession) : null;
    }
    let session = rocSessionsByTabId.get(tabId) || null;
    if(!session && options.create !== false){
      const projectedTabId = String(getRocProjectionTabId() || '').trim();
      session = createRocSession({
        tabId,
        root: projectedTabId === tabId ? (normalizeRocRefValue(refs.root) || resolveRocRoot(tabId) || null) : null
      });
      rocSessionsByTabId.set(tabId, session);
    }
    return ensureRocSessionOwnershipShape(session);
  }

  function getRocWorkspaceActiveTabId(){
    return String(Shared.componentLifecycle?.resolveWorkspaceActiveTabId?.('roc') || '').trim();
  }

  function getActiveRocSessionForState(){
    return Shared.componentLifecycle?.resolveActiveSessionForComponent?.({
      componentKey: 'roc',
      component: roc,
      projectedSession: projectedRocSession,
      getSession: getRocSession,
      ensureSession: ensureRocSessionOwnershipShape,
      create: true,
      reason: 'active-roc-session'
    }) || null;
  }

  function getRocTabIdFromTarget(target = null){
    return String(Shared.componentLifecycle?.resolveTabIdFromTarget?.(target) || '').trim();
  }

  function getRocSessionForEvent(event = null, meta = {}, options = {}){
    const ownerId = Shared.componentLifecycle.resolveControlEventTabId(event, meta);
    if(ownerId === null){ return null; }
    const tabId = normalizeRocSessionTabId(ownerId || null, meta);
    return tabId
      ? getRocSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'roc-event-owner' }, { create: options.create !== false })
      : getActiveRocSessionForState();
  }

  function runRocControlOwner(event, reason, callback){
    const session = getRocSessionForEvent(event, { reason }, { create: false });
    if(!session || !isRocSessionActive(session)){
      console.debug('Debug: roc control callback skipped for inactive owner', {
        tabId: session?.tabId || null,
        activeTabId: getRocProjectionTabId() || null,
        reason: reason || 'roc-control-owner'
      });
      return undefined;
    }
    return typeof callback === 'function' ? callback(session) : undefined;
  }


  function getRocDeactivationTabId(tab, meta = {}){
    return (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
  }

  function getRocDeactivationSession(tab, meta = {}){
    const tabId = getRocDeactivationTabId(tab, meta);
    const activeSession = getActiveRocSessionForState();
    const activeTabId = getRocProjectionTabId() || activeSession?.tabId || null;
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      return getRocSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'roc-deactivate-target-session' }, { create: false });
    }
    return activeSession || (tabId ? getRocSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'roc-deactivate-active-session' }, { create: false }) : null);
  }

  function captureRocSessionForDeactivation(tab, meta = {}){
    const tabId = getRocDeactivationTabId(tab, meta);
    const activeSession = getActiveRocSessionForState();
    const activeTabId = getRocProjectionTabId() || activeSession?.tabId || null;
    const targetSession = getRocDeactivationSession(tab, meta);
    if(tabId && activeTabId && String(tabId) !== String(activeTabId)){
      if(targetSession){
        targetSession.updatedAt = Date.now();
      }
      console.debug('Debug: roc inactive-tab deactivate skipped active mirror capture', {
        tabId,
        activeTabId,
        reason: meta?.reason || 'deactivate-tab'
      });
      return targetSession;
    }
    if(targetSession){
      captureRocSessionStateFromActive(targetSession, {
        ...(meta || {}),
        reason: meta?.reason || 'deactivate-tab',
        captureStatsPanel: true
      });
    }
    return targetSession;
  }

  function syncRocSessionRefsFromActive(session = null){
    const shaped = ensureRocSessionOwnershipShape(session || projectedRocSession || getActiveRocSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isRocSessionActive(shaped)){
      return shaped;
    }
    const snapshot = createRocRefsSnapshot({
      ...shaped.refs,
      ...refs,
      root: normalizeRocRefValue(refs.root) || shaped.root || state.root || null,
      notesControl: canUseRocNotesControl(notesState.control) ? notesState.control : null,
      legendControl: rocLegendControl || shaped.refs?.legendControl || null
    });
    setRocSessionRefs(shaped, snapshot, { applyActive: false });
    return shaped;
  }

  function refreshRocActiveDomRefsForSession(session = null, meta = {}) {
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!shaped || (shaped.tabId && !isRocSessionActive(shaped))){
      return shaped;
    }
    const root = resolveRocRoot(shaped.tabId || null) || shaped.root || state.root || refs.root || null;
    if(root){
      state.root = root;
      refs.root = root;
      shaped.root = root;
      shaped.refs.root = root;
    }
    if(typeof ensureElements === 'function'){
      ensureElements();
    }
    const snapshot = createRocRefsSnapshot({
      ...shaped.refs,
      ...refs,
      root: normalizeRocRefValue(refs.root) || state.root || shaped.root || null
    });
    setRocSessionRefs(shaped, snapshot, { applyActive: false });
    console.debug('Debug: roc active DOM refs refreshed for owner session', {
      tabId: shaped.tabId || null,
      reason: meta?.reason || null,
      hasRoot: !!shaped.root,
      hasHotWrapper: !!refs.hotWrapper
    });
    return shaped;
  }

  function getRocHotOwnerTabId(hotInstance){
    return String(Shared.componentLifecycle?.resolveOwnedObjectTabId?.(hotInstance, 'roc') || '').trim();
  }

  const rocHotBelongsToSession = (hotInstance, session) => (
    Shared.componentLifecycle?.ownedHotBelongsToSession?.(hotInstance, session, 'roc', {
      allowMissingSessionTabId: true
    }) === true
  );

  function getRocSessionForHot(hotInstance = null, meta = {}, options = {}){
    const tabId = getRocHotOwnerTabId(hotInstance);
    if(tabId){
      return getRocSession(tabId, { ...(meta || {}), tabId }, { create: options.create === true });
    }
    return options.fallbackActive === false ? null : getActiveRocSessionForState();
  }

  const rocDataViewsManagerBelongsToSession = (manager = null, session = null) => (
    Shared.componentLifecycle?.ownedDataViewsManagerBelongsToSession?.(manager, session, 'roc', {
      ensureSession: ensureRocSessionOwnershipShape
    }) === true
  );

  function isRocSessionActive(session = null){
    if(!session || typeof session !== 'object' || !String(session.tabId || '').trim()){
      return false;
    }
    return Shared.componentLifecycle?.canOwnerUseLiveProjection?.('roc', session, {
      component: roc,
      projectedSession: projectedRocSession,
      session,
      root: state.root || null
    }) === true;
  }

  function isRocSessionActivationTarget(session = null){
    return Shared.componentLifecycle?.isOwnerActivationTarget?.('roc', session, { component: roc }) === true;
  }

  function settleRocScheduledDrawOwner(tabLike = null, drawGeneration = null, reason = 'roc-scheduled-draw-settled'){
    const tabId = normalizeRocSessionTabId(tabLike, { tabId: typeof tabLike === 'string' ? tabLike : tabLike?.id || null });
    const session = tabId
      ? getRocSession(tabId, { tabId, reason }, { create: false })
      : null;
    if(!session){
      return false;
    }
    const expectedGeneration = Number(drawGeneration);
    const runtime = getRocDrawRuntime(session);
    const currentGeneration = Number(runtime.generation || 0);
    if(Number.isFinite(expectedGeneration) && expectedGeneration > 0 && currentGeneration > 0 && expectedGeneration !== currentGeneration){
      return false;
    }
    updateRocDrawRuntime(session, nextRuntime => {
      nextRuntime.scheduled = false;
      nextRuntime.inProgress = false;
      nextRuntime.requestOptions = null;
      nextRuntime.lastStatus = nextRuntime.deferredOptions ? 'deferred' : 'idle';
      nextRuntime.lastReason = reason || nextRuntime.lastReason || null;
    });
    console.debug('Debug: roc scheduled draw owner settled', {
      tabId: session.tabId || null,
      drawGeneration: currentGeneration || null,
      reason
    });
    return true;
  }

  function deferRocScheduledDrawOwner(tabLike = null, options = {}, reason = 'roc-scheduled-draw-deferred'){
    const tabId = normalizeRocSessionTabId(tabLike, { tabId: typeof tabLike === 'string' ? tabLike : tabLike?.id || null });
    const session = tabId
      ? getRocSession(tabId, { tabId, reason }, { create: false })
      : null;
    if(!session){ return false; }
    const currentRuntime = getRocDrawRuntime(session);
    const requested = normalizeRocQueuedDrawOptions(options) || currentRuntime?.requestOptions || null;
    const requestedGeneration = Number(requested?.drawGeneration);
    const currentGeneration = Number(currentRuntime?.generation || 0);
    if(Number.isFinite(requestedGeneration) && requestedGeneration > 0
      && currentGeneration > 0 && requestedGeneration !== currentGeneration){
      return false;
    }
    updateRocDrawRuntime(session, runtime => {
      runtime.deferredOptions = mergeRocDrawOptions(runtime.deferredOptions, requested);
      runtime.scheduled = false;
      runtime.inProgress = false;
      runtime.requestOptions = null;
      runtime.lastStatus = runtime.deferredOptions ? 'deferred' : 'idle';
      runtime.lastReason = reason || runtime.lastReason || null;
    });
    return true;
  }

  function consumeRocDeferredDraw(session = null){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!shaped){ return null; }
    let deferred = null;
    updateRocDrawRuntime(shaped, runtime => {
      deferred = normalizeRocQueuedDrawOptions(runtime.deferredOptions);
      runtime.deferredOptions = null;
      if(!runtime.scheduled && !runtime.inProgress){
        runtime.lastStatus = 'idle';
      }
    });
    return deferred;
  }

  function settleRocScheduledDrawFromOptions(options = {}, reason = 'roc-scheduled-draw-settled', meta = {}){
    const source = options && typeof options === 'object' ? options : {};
    return settleRocScheduledDrawOwner(
      source.tabId || source.workspaceTabId || source.tab?.id || source.__workspaceSessionMeta?.tabId || meta?.tabId || null,
      source.drawGeneration,
      reason
    );
  }

  function scheduleRocDrawForSession(session = null, options = {}){
    const shaped = ensureRocSessionOwnershipShape(session);
    if(!shaped){
      return false;
    }
    if(Shared.hot?.shouldDeferOwnerProjectionDraw?.(shaped, options)){
      return false;
    }
    const sourceOptions = options && typeof options === 'object' ? options : {};
    const {
      __workspaceSessionMeta: _staleWorkspaceSessionMeta,
      sessionGeneration: _staleSessionGeneration,
      drawGeneration: _staleDrawGeneration,
      ...semanticOptions
    } = sourceOptions;
    const scheduleOptions = {
      ...semanticOptions,
      tabId: shaped.tabId || undefined,
      reason: semanticOptions.reason || 'roc-session-draw'
    };
    const lifecycleMeta = {
      ...scheduleOptions,
      tabId: shaped.tabId || scheduleOptions.tabId || null,
      componentKey: 'roc',
      source: scheduleOptions.source || 'roc-session-scheduler',
      forceDraw: scheduleOptions.forceDraw === true,
      userInitiated: scheduleOptions.userInitiated === true
    };
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('roc', lifecycleMeta)){
      Shared.componentLifecycle?.emitLifecycleEvent?.({
        componentKey: 'roc',
        tabId: lifecycleMeta.tabId,
        action: 'draw-suppressed',
        reason: lifecycleMeta.reason,
        details: { source: lifecycleMeta.source }
      });
      return false;
    }
    if(!isRocSessionActive(shaped)){
      updateRocDrawRuntime(shaped, runtime => {
        runtime.deferredOptions = mergeRocDrawOptions(runtime.deferredOptions, scheduleOptions);
        runtime.lastStatus = 'deferred';
        runtime.lastReason = scheduleOptions.reason || runtime.lastReason || 'inactive-owner';
      });
      console.debug('Debug: roc draw schedule deferred for inactive owner', {
        tabId: shaped.tabId || null,
        reason: scheduleOptions.reason || null
      });
      return false;
    }
    const scheduler = state.scheduleDraw;
    if(typeof scheduler !== 'function'){
      return false;
    }
    const drawRuntime = updateRocDrawRuntime(shaped, runtime => {
      runtime.generation = Number(runtime.generation || 0) + 1;
      runtime.requestedGraphType = String(semanticOptions.graphType || shaped.state?.controls?.graphType || state.controls?.graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
      runtime.lastReason = scheduleOptions.reason || runtime.lastReason || null;
    });
    scheduleOptions.drawGeneration = drawRuntime.generation;
    shaped.updatedAt = Date.now();
    const scheduled = scheduler(sanitizeRocDrawOptions(scheduleOptions));
    return scheduled !== false;
  }

  function scheduleActiveRocDraw(options = {}){
    return scheduleRocDrawForSession(getActiveRocSessionForState(), options);
  }

  function normalizeRocLabelPositions(value){
    const source = value && typeof value === 'object' ? (cloneSimple(value) || {}) : {};
    return { title: null, xLabel: null, yLabel: null, legend: null, stats: null, ...source };
  }

  function normalizeRocAxisTitleOverrides(value){
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return Object.fromEntries(Object.entries(source)
      .filter(([key, text]) => /^(?:roc|pr)\.[xy]$/.test(String(key)) && typeof text === 'string')
      .map(([key, text]) => [key, String(text).replace(/\r\n?/g, '\n')]));
  }

  function patchRocVisualState(session = null, patch = {}, meta = {}){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const hasTitle = Object.prototype.hasOwnProperty.call(patch || {}, 'titleText');
    const hasPositions = Object.prototype.hasOwnProperty.call(patch || {}, 'labelPositions');
    const hasAxisTitleOverrides = Object.prototype.hasOwnProperty.call(patch || {}, 'axisTitleOverrides');
    const nextTitle = hasTitle ? String(patch.titleText == null ? '' : patch.titleText) : state.titleText;
    const nextPositions = hasPositions ? normalizeRocLabelPositions(patch.labelPositions) : normalizeRocLabelPositions(state.labelPositions);
    const nextAxisTitleOverrides = hasAxisTitleOverrides
      ? normalizeRocAxisTitleOverrides(patch.axisTitleOverrides)
      : normalizeRocAxisTitleOverrides(owner?.state?.axisTitleOverrides || state.axisTitleOverrides);
    if(owner?.state){
      if(hasTitle){
        owner.state.titleText = nextTitle;
      }
      if(hasPositions){
        owner.state.labelPositions = nextPositions;
      }
      if(hasAxisTitleOverrides){ owner.state.axisTitleOverrides = nextAxisTitleOverrides; }
      owner.updatedAt = Date.now();
      console.debug('Debug: roc visual state patched to owner session', {
        tabId: owner.tabId || null,
        reason: meta?.reason || null,
        title: hasTitle,
        labelPositions: hasPositions
      });
    }
    if(!owner || isRocSessionActive(owner)){
      if(hasTitle){ state.titleText = nextTitle; }
      if(hasPositions){ state.labelPositions = nextPositions; }
      if(hasAxisTitleOverrides){ state.axisTitleOverrides = nextAxisTitleOverrides; }
    }
    return { titleText: nextTitle, labelPositions: nextPositions, axisTitleOverrides: nextAxisTitleOverrides };
  }

  function patchRocLabelPosition(session = null, key, value, meta = {}){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const currentPositions = normalizeRocLabelPositions(owner?.state?.labelPositions || state.labelPositions);
    const nextPositions = normalizeRocLabelPositions({ ...currentPositions, [key]: value || null });
    return patchRocVisualState(owner, { labelPositions: nextPositions }, meta);
  }

  function bindRocTitleInlineInteraction(node, ownerSession = null){
    const owner = ensureRocSessionOwnershipShape(ownerSession || getActiveRocSessionForState());
    if(!node || !owner || typeof makeEditable !== 'function'){ return false; }
    let editInitialValue = null;
    makeEditable(node, txt => {
      const previous = editInitialValue != null ? editInitialValue : (owner.state?.titleText != null ? String(owner.state.titleText) : '');
      const nextValue = txt != null ? String(txt) : '';
      if(previous === nextValue){ return; }
      const applyRocTitle = value => {
        const normalized = value != null ? String(value) : '';
        patchRocVisualState(owner, { titleText: normalized }, { reason: 'roc-title-edit' });
        if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized){ node.textContent = normalized; }
        scheduleRocDrawForSession(owner, { reason: 'roc-title-edit' });
      };
      applyRocTitle(nextValue);
      recordRocChange('roc:title', previous, nextValue, applyRocTitle);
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
        recordRocChange('roc:title', previous, nextValue, value => {
          const normalized = value != null ? String(value) : '';
          patchRocVisualState(owner, { titleText: normalized }, { reason: 'roc-title-edit' });
          if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized) node.textContent = normalized;
          scheduleRocDrawForSession(owner, { reason: 'roc-title-edit' });
          return true;
        });
        editInitialValue = nextValue;
        return true;
      },
      onEditStart: () => { editInitialValue = owner.state?.titleText != null ? String(owner.state.titleText) : ''; },
      onInput: value => {
        const nextValue = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
        patchRocVisualState(owner, { titleText: nextValue }, { reason: 'roc-title-draft' });
        Shared.textBlock?.markDraftModified?.(node, owner, 'roc', 'roc-title-draft');
      },
      onEditEnd: (_target, finalValue) => {
        const nextValue = String(finalValue == null ? '' : finalValue).replace(/\r\n?/g, '\n');
        if(String(owner.state?.titleText ?? '') !== nextValue){
          patchRocVisualState(owner, { titleText: nextValue }, { reason: 'roc-title-cancel' });
          Shared.textBlock?.markDraftModified?.(node, owner, 'roc', 'roc-title-cancel');
        }
        editInitialValue = null;
      }
    });
    return true;
  }

  function bindRocAxisTitleInlineInteraction(node, ownerSession = null){
    const owner = ensureRocSessionOwnershipShape(ownerSession || getActiveRocSessionForState());
    const key = String(node?.dataset?.rocAxisTitleKey || '');
    if(!node || !owner || !/^(?:roc|pr)\.[xy]$/.test(key) || typeof makeEditable !== 'function') return false;
    const generatedLabel = String(node.dataset.rocAxisGeneratedLabel ?? '');
    let editInitialValue = null;
    const writeOverride = (value, reason = 'roc-axis-title-draft') => {
      const normalized = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
      const overrides = normalizeRocAxisTitleOverrides(owner.state?.axisTitleOverrides);
      if(normalized === generatedLabel) delete overrides[key];
      else overrides[key] = normalized;
      patchRocVisualState(owner, { axisTitleOverrides: overrides }, { reason });
      Shared.textBlock?.markDraftModified?.(node, owner, 'roc', reason);
      return normalized;
    };
    makeEditable(node, value => {
      const current = normalizeRocAxisTitleOverrides(owner.state?.axisTitleOverrides);
      const previous = editInitialValue != null ? editInitialValue : String(current[key] ?? generatedLabel);
      const nextValue = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
      if(!nextValue.trim() || previous === nextValue) return;
      const apply = next => {
        const normalized = String(next == null ? '' : next).replace(/\r\n?/g, '\n');
        writeOverride(normalized, 'roc-axis-title-edit');
        if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized) node.textContent = normalized;
        scheduleRocDrawForSession(owner, { reason: 'roc-axis-title-edit', renderImpact: 'layout' });
        return true;
      };
      apply(nextValue);
      recordRocChange(`roc:${key}`, previous, nextValue, apply);
    }, {
      getInitialValue: () => String(normalizeRocAxisTitleOverrides(owner.state?.axisTitleOverrides)[key] ?? generatedLabel),
      onEditCheckpoint: (currentValue, _target, reason) => {
        const nextValue = String(currentValue == null ? '' : currentValue).replace(/\r\n?/g, '\n');
        if(reason === 'history-restore'){
          editInitialValue = nextValue;
          return true;
        }
        const overrides = normalizeRocAxisTitleOverrides(owner.state?.axisTitleOverrides);
        const previous = editInitialValue != null ? editInitialValue : String(overrides[key] ?? generatedLabel);
        if(!nextValue.trim() || previous === nextValue) return false;
        recordRocChange(`roc:${key}`, previous, nextValue, value => {
          const normalized = String(value == null ? '' : value).replace(/\r\n?/g, '\n');
          writeOverride(normalized, 'roc-axis-title-edit');
          if(!Shared.fontControls?.setTitleText?.(node, normalized) && node.textContent !== normalized) node.textContent = normalized;
          scheduleRocDrawForSession(owner, { reason: 'roc-axis-title-edit', renderImpact: 'layout' });
          return true;
        });
        editInitialValue = nextValue;
        return true;
      },
      onEditStart: () => {
        const overrides = normalizeRocAxisTitleOverrides(owner.state?.axisTitleOverrides);
        editInitialValue = String(overrides[key] ?? generatedLabel);
      },
      onInput: value => { writeOverride(value); },
      onEditEnd: (_target, finalValue) => {
        const overrides = normalizeRocAxisTitleOverrides(owner.state?.axisTitleOverrides);
        const current = String(overrides[key] ?? generatedLabel);
        const nextValue = String(finalValue == null ? '' : finalValue).replace(/\r\n?/g, '\n');
        if(current !== nextValue) writeOverride(nextValue, 'roc-axis-title-cancel');
        editInitialValue = null;
      }
    });
    return true;
  }

  function rehydrateRocInlineTextInteractions(svg, ownerSession = null){
    const title = svg?.querySelector?.('[data-font-role="graphTitle"]') || null;
    const axes = Array.from(svg?.querySelectorAll?.('[data-roc-axis-title-key]') || []);
    return (title ? bindRocTitleInlineInteraction(title, ownerSession) : true)
      && axes.every(node => bindRocAxisTitleInlineInteraction(node, ownerSession));
  }

  function bindRocLegendInteractions(legend, svg, ownerSession = null, metrics = {}){
    const owner = ensureRocSessionOwnershipShape(ownerSession || getActiveRocSessionForState());
    return Shared.bindLegendDragInteraction?.(legend, svg, {
      owner,
      originX: metrics.plotRight,
      originY: metrics.marginTop,
      scaleX: metrics.legendGapPx,
      scaleY: metrics.plotHeight,
      positionAnchor: chartStyle.LEGEND_POSITION_ANCHOR,
      undoLabel: 'roc-legend-position',
      preparedPosition: true,
      onCommit: (value, dragOwner) => Shared.styleUndo.commitLegendPosition({
        owner:dragOwner,value,
        isLive:()=>rocSessionsByTabId.get(dragOwner.tabId) === dragOwner,
        read:()=>normalizeRocLabelPositions(dragOwner.state.labelPositions).legend,
        project:position=>patchRocLabelPosition(dragOwner,'legend',position,{reason:'roc-legend-position'}),
        redraw:reason=>scheduleRocDrawForSession(dragOwner,{reason,renderImpact:'layout',userInitiated:true,silentOverlay:true})
      })
    }) === true;
  }

  function bindRocLayoutManagerForSession(session){
    const shaped = ensureRocSessionOwnershipShape(session);
    if(!shaped){ return null; }
    const ownedLayout = Shared.componentLayout?.getOwnedLayoutFor?.('roc', { tabId: shaped.tabId }) || null;
    shaped.managers.layout = ownedLayout;
    if(!shaped.tabId || isRocSessionActive(shaped)){
      state.layout = ownedLayout;
    }
    return ownedLayout;
  }

  function syncRocSessionManagersFromActive(session = null){
    const shaped = ensureRocSessionOwnershipShape(session || projectedRocSession || getActiveRocSessionForState());
    if(!shaped){ return null; }
    const sessionIsActive = !shaped.tabId || isRocSessionActive(shaped);
    const hotBelongsToSession = rocHotBelongsToSession(state.hot, shaped);
    if(hotBelongsToSession){
      shaped.managers.hot = state.hot;
    }
    if(sessionIsActive){
      shaped.managers.autoDraw = rocAutoDrawManager || null;
    }
    if(hotBelongsToSession){
      const manager = state.hot?.__rocDataViewsManager || null;
      shaped.managers.dataViews = rocDataViewsManagerBelongsToSession(manager, shaped) ? manager : shaped.managers.dataViews || null;
    }
    if(sessionIsActive){
      bindRocLayoutManagerForSession(shaped);
      shaped.timers.scheduleDraw = state.scheduleDraw || shaped.timers.scheduleDraw || null;
    }
    shaped.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || shaped.cache.emptyPayloadTemplate || null;
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function canUseRocNotesControl(noteControl){
    if(!noteControl){ return false; }
    const root = state.root || refs.root || resolveRocRoot(getRocProjectionTabId() || null);
    const controlRoot = noteControl.root || null;
    if(controlRoot){
      return !!controlRoot.isConnected && (!root || root === controlRoot || root.contains?.(controlRoot));
    }
    return !!root && (!noteControl.element || root.contains?.(noteControl.element));
  }

  function captureRocNotesMirror(){
    const noteControl = canUseRocNotesControl(notesState.control) ? notesState.control : null;
    const text = noteControl && typeof noteControl.getValue === 'function'
      ? noteControl.getValue()
      : (notesState.text || '');
    const open = noteControl && typeof noteControl.isOpen === 'function'
      ? noteControl.isOpen()
      : !!notesState.open;
    notesState.text = text == null ? '' : String(text);
    notesState.open = !!open;
    return createDefaultRocNotesState(notesState);
  }

  function captureRocSessionStateFromActive(session = null, meta = {}){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!shaped){ return null; }
    if(shaped.tabId && !isRocSessionActive(shaped)){
      shaped.updatedAt = Date.now();
      return shaped;
    }
    if(meta.syncControls !== false){
      syncRocRuntimeControlsFromDom();
    }
    const storedStatsPanelModel = selectRocStatsPanelModel(
      shaped.results?.statsPanelModel,
      shaped.state?.statsPanelModel,
      state.statsPanelModel
    );
    const statsPanelModel = meta.captureStatsPanel === true
      ? captureRocStatsPanelModel(storedStatsPanelModel, { session: shaped })
      : createDefaultRocStatsPanelModel(storedStatsPanelModel);
    shaped.state = createDefaultRocDurableState({
      borderWidth: state.borderWidth,
      labelColors: state.labelColors,
      labelStrokeWidth: state.labelStrokeWidth,
      labelOpacity: state.labelOpacity,
      labelLinePattern: state.labelLinePattern,
      diffMethod: state.diffMethod,
      singleRocPMethod: state.singleRocPMethod,
      resamplingSeed: state.resamplingSeed,
      resamplingIterations: state.resamplingIterations,
      compareSelection: state.compareSelection || state.compareSel?.value || null,
      rocAnalysisRoles: shaped.state.rocAnalysisRoles,
      minSvgWidth: state.minSvgWidth,
      fileName: shaped.state?.fileName || 'roc.graph',
      titleText: state.titleText,
      axisTitleOverrides: state.axisTitleOverrides,
      axisSettings: state.axisSettings,
      gridStyle: state.gridStyle,
      autoDrawEnabled: state.autoDrawEnabled,
      autoDrawReason: state.autoDrawReason,
      autoDrawLockedByThreshold: state.autoDrawLockedByThreshold,
      lastDataShape: state.lastDataShape,
      lastAutoDrawEvaluation: state.lastAutoDrawEvaluation,
      labelPositions: state.labelPositions,
      statsPanelModel,
      prismAnalysisBridges: shaped.state?.prismAnalysisBridges,
      intervalSettings: shaped.state?.intervalSettings,
      analysisSignature: state.analysisSignature,
      statsPanelSignature: state.statsPanelSignature,
      positiveClass: state.positiveClass,
      negativeClass: state.negativeClass,
      scoreDirection: state.scoreDirection,
      controls: state.controls
    });
    shaped.results = createDefaultRocResultsState({
      statsPanelModel,
      compareSelection: shaped.state.compareSelection,
      diffMethod: shaped.state.diffMethod,
      compareResult: state.compareResultModel,
      singleCurveInference: shaped.results?.singleCurveInference,
      curveEstimates: shaped.results?.curveEstimates
    });
    shaped.notes = captureRocNotesMirror();
    syncRocSessionRefsFromActive(shaped);
    syncRocSessionManagersFromActive(shaped);
    shaped.updatedAt = Date.now();
    return shaped;
  }

  function applyRocSessionStateToActive(session = null, options = {}){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!shaped){ return false; }
    state.borderWidth = Number.isFinite(Number(shaped.state.borderWidth)) ? Number(shaped.state.borderWidth) : DEFAULT_ROC_BORDER_WIDTH;
    state.labelColors = cloneSimple(shaped.state.labelColors) || {};
    state.labelStrokeWidth = cloneSimple(shaped.state.labelStrokeWidth) || {};
    state.labelOpacity = cloneSimple(shaped.state.labelOpacity) || {};
    state.labelLinePattern = cloneSimple(shaped.state.labelLinePattern) || {};
    state.diffMethod = shaped.state.diffMethod || 'delong';
    state.singleRocPMethod = normalizeSingleRocPMethod(shaped.state.singleRocPMethod);
    state.resamplingSeed = normalizeRocResamplingSeed(shaped.state.resamplingSeed, ROC_RESAMPLING_DEFAULT_SEED);
    state.resamplingIterations = normalizeRocResamplingIterations(shaped.state.resamplingIterations, ROC_RESAMPLING_DEFAULT_ITERATIONS);
    state.compareSelection = shaped.results.compareSelection || shaped.state.compareSelection || null;
    state.minSvgWidth = Number.isFinite(Number(shaped.state.minSvgWidth)) ? Number(shaped.state.minSvgWidth) : 0;
    state.fileName = shaped.state.fileName || 'roc.graph';
    state.titleText = shaped.state.titleText != null ? String(shaped.state.titleText) : 'ROC curve';
    state.axisTitleOverrides = normalizeRocAxisTitleOverrides(shaped.state.axisTitleOverrides);
    state.axisSettings = cloneSimple(shaped.state.axisSettings) || createDefaultAxisSettings();
    state.gridStyle = cloneSimple(shaped.state.gridStyle) || null;
    state.autoDrawEnabled = !!shaped.state.autoDrawEnabled;
    state.autoDrawReason = shaped.state.autoDrawReason || null;
    state.autoDrawLockedByThreshold = !!shaped.state.autoDrawLockedByThreshold;
    state.drawPending = false;
    state.lastDataShape = cloneSimple(shaped.state.lastDataShape) || { rows: 0, cols: 0 };
    state.lastAutoDrawEvaluation = cloneSimple(shaped.state.lastAutoDrawEvaluation) || null;
    state.labelPositions = normalizeRocLabelPositions(shaped.state.labelPositions);
    state.statsPanelModel = createDefaultRocStatsPanelModel(shaped.results.statsPanelModel || shaped.state.statsPanelModel || {});
    state.analysisSignature = shaped.state.analysisSignature || '';
    state.statsPanelSignature = shaped.state.statsPanelSignature || '';
    state.positiveClass = shaped.state.positiveClass;
    state.negativeClass = shaped.state.negativeClass;
    state.scoreDirection = normalizeRocScoreDirection(shaped.state.scoreDirection);
    state.compareResultModel = normalizeRocCompareResultModel(shaped.results.compareResult || null);
    state.controls = normalizeRocRuntimeControls(shaped.state.controls || {});
    if(options.restoreEmptyPayload !== false && shaped.cache?.emptyPayloadTemplate){
      emptyPayloadTemplate = cloneSimple(shaped.cache.emptyPayloadTemplate) || emptyPayloadTemplate;
    }
    if(!state.root && shaped.root){
      state.root = shaped.root;
    }
    if(!refs.root && shaped.refs?.root){
      refs.root = shaped.refs.root;
    }
    notesState.text = shaped.notes.text || '';
    notesState.open = !!shaped.notes.open;
    if(canUseRocNotesControl(notesState.control)){
      notesState.control.setValue(notesState.text);
      notesState.control.setOpen(notesState.open);
    }
    setRocAdvisorState(shaped.advisor || {}, shaped);
    if(options.syncUi !== false){
      syncRocRuntimeControlsFromState(state.controls);
      renderStatsControls({ session: shaped });
      populateRocCompareOptions(getRocSeriesNamesFromHot(), shaped);
      restoreRocStatsPanelModel(state.statsPanelModel, { session: shaped });
    }
    if(rocAutoDrawManager && options.syncUi !== false){
      rocAutoDrawManager.setElements?.({
        renderRow: refs.renderRow,
        renderButton: refs.renderButton,
        notice: refs.autoDrawNotice
      });
      // Session application is a projection step. Persisted AutoDraw state is
      // authoritative during activation/reopen and must not be recomputed from
      // whichever table DOM happens to be mounted at that moment.
      rocAutoDrawManager.updateUi?.();
    }
    shaped.updatedAt = Date.now();
    return true;
  }

  function bindRocSessionForTab(tabLike = null, meta = {}, options = {}){
    const tabId = normalizeRocSessionTabId(tabLike, meta);
    if(!tabId){ return null; }
    if(projectedRocSession && projectedRocSession.tabId && projectedRocSession.tabId !== tabId){
      captureRocSessionStateFromActive(projectedRocSession, {
        reason: meta?.reason || 'roc-session-switch-capture',
        captureStatsPanel: true
      });
    }
    const session = getRocSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'roc-session-bind' }, { create: true });
    if(!session){ return null; }
    const root = meta?.root || resolveRocRoot(tabLike || tabId || null) || session.root || null;
    session.root = root || session.root || null;
    session.refs.root = root || session.refs.root || null;
    projectedRocSession = session;
    roc.__rocSessionTabId = session.tabId;
    if(options.passiveBound !== false){
      roc.__boundTabId = session.tabId;
    }
    bindRocLayoutManagerForSession(session);
    refreshRocActiveDomRefsForSession(session, meta);
    if(options.apply !== false){
      applyRocSessionStateToActive(session, { syncUi: options.syncUi !== false });
    }
    return session;
  }

  function setRocSessionStateFromRuntimeRecord(record, meta = {}){
    if(!record || typeof record !== 'object'){
      return null;
    }
    const tabId = normalizeRocSessionTabId(meta?.tab || meta?.tabId || record.tabId || null, meta);
    if(!tabId){ return null; }
    const session = getRocSession(tabId, { ...(meta || {}), tabId, reason: meta?.reason || 'roc-session-state-from-runtime' }, { create: true });
    if(!session){ return null; }
    const runtimeState = record.state && typeof record.state === 'object' ? record.state : record;
    session.state = createDefaultRocDurableState(runtimeState);
    session.results = createDefaultRocResultsState({
      statsPanelModel: runtimeState.statsPanelModel || runtimeState.statsPanel || record.statsPanel || record.stats,
      compareSelection: runtimeState.compareSelection,
      diffMethod: runtimeState.diffMethod,
      compareResult: runtimeState.compareResult || record.compareResult || record.stats?.compareResult,
      singleCurveInference: record.singleCurveInference || runtimeState.singleCurveInference || record.stats?.singleCurveInference,
      curveEstimates: runtimeState.curveEstimates || record.stats?.curveEstimates
    });
    session.notes = createDefaultRocNotesState(record.notes || runtimeState.notes || {});
    session.advisor = createDefaultRocAdvisorState(record.advisor || record.stats?.advisor || {});
    session.updatedAt = Date.now();
    return session;
  }

  function hydrateRocSessionFromPayload(payload, meta = {}){
    const session = getRocSession(meta?.tab || meta?.tabId || null, meta, {
      create: true,
      fallbackActive: true
    });
    if(!session || !payload || payload.type !== 'roc'){
      return session || null;
    }
    const config = payload.config && typeof payload.config === 'object' ? payload.config : {};
    const stats = payload.stats && typeof payload.stats === 'object' ? payload.stats : {};
    session.state = createDefaultRocDurableState({
      ...session.state,
      ...config,
      titleText: Object.prototype.hasOwnProperty.call(config, 'title') ? config.title : session.state.titleText,
      axisTitleOverrides: config.axisTitleOverrides || session.state.axisTitleOverrides,
      axisSettings: config.axis || config.axisSettings || session.state.axisSettings,
      diffMethod: stats.diffMethod,
      singleRocPMethod: stats.singleRocPMethod,
      prismAnalysisBridges: meta.styleOnly || meta.colorSchemeOnly ? session.state.prismAnalysisBridges : config.prismAnalysisBridges,
      intervalSettings: meta.styleOnly || meta.colorSchemeOnly ? session.state.intervalSettings : stats.intervalSettings,
      resamplingSeed: stats.resamplingSeed,
      resamplingIterations: stats.resamplingIterations,
      compareSelection: stats.compareSelection,
      rocAnalysisRoles: config.rocAnalysisRoles ?? null,
      statsPanelModel: normalizeRocStatsPanelModel(stats),
      analysisSignature: stats.analysisSignature,
      statsPanelSignature: stats.statsPanelSignature,
      controls: config
    });
    session.results = createDefaultRocResultsState({
      statsPanelModel: normalizeRocStatsPanelModel(stats),
      compareSelection: stats.compareSelection,
      diffMethod: stats.diffMethod,
      compareResult: stats.compareResult,
      singleCurveInference: stats.singleCurveInference,
      curveEstimates: stats.curveEstimates
    });
    session.notes = createDefaultRocNotesState(config.notes || {});
    session.advisor = createDefaultRocAdvisorState(stats.advisor || {});
    session.__payloadHydrated = true;
    session.updatedAt = Date.now();
    if(isRocSessionActivationTarget(session)){
      projectedRocSession = session;
      roc.__rocSessionTabId = session.tabId;
      roc.__boundTabId = session.tabId;
      applyRocSessionStateToActive(session, { syncUi: false });
    }
    return session;
  }

  // PART: STATE
  function resolveRocRoot(tabLike){
    return Shared.workspaceTabs?.resolveComponentRoot?.({
      tabLike: tabLike || null,
      componentKey: 'roc',
      currentRoot: state.root,
      staticRootId: 'rocPage'
    }) || null;
  }

  function resolveRocOwnedRoot(tabLike = null, options = {}){
    const tabId = normalizeRocSessionTabId(tabLike || options.tabId || null, { tabId: options.tabId || null });
    if(tabId){
      const mountedRoot = normalizeRocRefValue(Shared.workspaceTabs?.getMountedRoot?.(tabId, 'roc') || null);
      if(mountedRoot){
        return mountedRoot;
      }
      const session = rocSessionsByTabId.get(tabId) || null;
      const sessionRoot = normalizeRocRefValue(session?.refs?.root || session?.root || null);
      if(sessionRoot){
        const rootTabId = String(getRocTabIdFromTarget(sessionRoot) || '').trim();
        if(rootTabId === tabId || (!rootTabId && String(getRocProjectionTabId() || '') === tabId)){
          return sessionRoot;
        }
      }
      return null;
    }
    if(options.allowProjected === false){
      return null;
    }
    return normalizeRocRefValue(refs.root || state.root || null) || resolveRocRoot(null) || null;
  }

  function getRocOwnedNodeById(id, tabLike = null, options = {}){
    if(!id){
      return null;
    }
    const root = resolveRocOwnedRoot(tabLike, options);
    if(root?.getElementById){
      const byId = root.getElementById(id);
      if(byId){
        return byId;
      }
    }
    return root?.querySelector?.(`#${id}`) || null;
  }

  function resolveRocStatsRefsForSession(session = null, options = {}){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const baseRefs = resolveRocRefsContext(shaped, { ...options, allowFallback: !shaped });
    if(!shaped){
      return baseRefs;
    }
    const ownerRoot = normalizeRocRefValue(options.root)
      || resolveRocOwnedRoot(shaped.tabId || null, { allowProjected: isRocSessionActive(shaped) })
      || null;
    const statsResults = ownerRoot?.querySelector?.('#rocStatsResults') || null;
    const statsControls = ownerRoot?.querySelector?.('#rocStatsControls') || null;
    const statsAdvisor = ownerRoot?.querySelector?.('#rocStatsAdvisor') || null;
    const snapshot = createRocRefsSnapshot({
      ...baseRefs,
      root: ownerRoot,
      statsResults,
      statsControls,
      statsAdvisor
    });
    // Resolving an owner's stats surface must never mutate the projected refs.
    // Keep the owner session's snapshot current, but leave active projection
    // replacement to the normal activation/DOM-binding path.
    shaped.refs = snapshot;
    shaped.root = ownerRoot || shaped.root || null;
    shaped.updatedAt = Date.now();
    return snapshot;
  }

  function queryRocRoot(selector, tabLike){
    const root = resolveRocRoot(tabLike);
    if(!root || !selector){
      return null;
    }
    return root.querySelector?.(selector) || null;
  }

  function getRocNodeById(id, tabLike){
    if(!id){
      return null;
    }
    const root = resolveRocRoot(tabLike);
    if(root?.getElementById){
      const byId = root.getElementById(id);
      if(byId){
        return byId;
      }
    }
    return root?.querySelector?.(`#${id}`) || null;
  }

  function resolveRocDrawableFrame(plotEl){
    const plot = plotEl || refs.plotDiv || getRocNodeById('rocPlot');
    const svgBox = refs.svgBox
      || state.layout?.elements?.svgBox
      || plot?.closest?.('.svgbox')
      || queryRocRoot('#rocGraphPanel .svgbox')
      || null;
    const frame = Shared.componentLayout?.resolveDrawableFrame?.({
      componentName: 'roc',
      plot,
      svgBox,
      graphPanel: refs.graphPanel || queryRocRoot('#rocGraphPanel')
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

  function scheduleRocViewRefresh(reason, extraOptions){
    const options = (extraOptions && typeof extraOptions === 'object') ? extraOptions : {};
    const nextReason = reason || options.reason || 'roc-view-refresh';
    const ownerTabId = normalizeRocSessionTabId(options.tabId || options.workspaceTabId || options.tab?.id || getRocProjectionTabId() || null, {});
    const ownerSession = ownerTabId
      ? getRocSession(ownerTabId, { tabId: ownerTabId, reason: nextReason }, { create: false })
      : getActiveRocSessionForState();
    const activeTabId = normalizeRocSessionTabId(getRocProjectionTabId() || null, {});
    if(!ownerTabId || ownerTabId === activeTabId){
      syncRocRuntimeControlsFromDom();
    }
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
      tabId: ownerTabId || getRocProjectionTabId() || null,
      reason: nextReason,
      source: 'roc-view-refresh',
      forceDraw: options.force === true,
      userInitiated: options.userInitiated === true || (options.userInitiated !== false && !passiveReason)
    };
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('roc', lifecycleMeta)){
      console.debug('Debug: roc view refresh suppressed by lifecycle', { reason: nextReason, tabId: lifecycleMeta.tabId || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'roc', tabId: lifecycleMeta.tabId || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'roc-view-refresh' } });
      return;
    }
    const scheduleOptions = Object.assign({}, options, {
      tabId: ownerTabId || options.tabId || undefined,
      viewOnly: true,
      reason: nextReason,
      source: 'roc-view-refresh',
      forceDraw: lifecycleMeta.forceDraw === true,
      userInitiated: lifecycleMeta.userInitiated === true
    });
    scheduleRocDrawForSession(ownerSession || getActiveRocSessionForState(), scheduleOptions);
  }

  function releaseRocPostRestoreSuppression(reason, options = {}){
    const tabId = options?.tabId || options?.session?.tabId || getRocProjectionTabId() || getActiveRocSessionForState()?.tabId || null;
    if(!tabId){
      return;
    }
    const meta = { tabId, reason: reason || 'roc-user-control' };
    Shared.componentLifecycle?.clearPostRestoreDrawSuppression?.('roc', meta);
    Shared.componentLayout?.releaseSuppressedSchedulesFor?.('roc', meta);
  }

  function scheduleRocControlDraw(reason, options = {}){
    if(options?.event && Shared.componentLifecycle.resolveControlEventTabId(options.event, {
      tabId: options.session?.tabId || options.tabId || null
    }) === null){ return; }
    const ownerSession = ensureRocSessionOwnershipShape(options?.session || getRocSessionForEvent(options?.event || null, { tabId: options?.tabId || null, reason: reason || 'roc-control' }, { create: false }) || getActiveRocSessionForState());
    releaseRocPostRestoreSuppression(reason, { tabId: ownerSession?.tabId || options?.tabId || null, session: ownerSession });
    scheduleRocDrawForSession(ownerSession, {
      ...(options || {}),
      tabId: ownerSession?.tabId || options?.tabId || undefined,
      reason: reason || 'roc-control',
      userInitiated: true
    });
  }

  function isRocFontStyleEvent(detail){
    if(Shared.statsFigureSummary?.isSummaryStyleEvent?.(detail)){
      return false;
    }
    const scopeId = detail?.scopeId || null;
    const storeKey = typeof detail?.storeKey === 'string' ? detail.storeKey : '';
    return scopeId === 'roc' || storeKey.startsWith('roc::');
  }

  function ensureRocFontEventListener(){
    if(rocFontEventBound || !global.document || typeof global.document.addEventListener !== 'function'){
      return;
    }
    global.document.addEventListener('fontControls:styleChanged', event => {
      const detail = event?.detail || {};
      if(!isRocFontStyleEvent(detail)){
        return;
      }
      scheduleRocViewRefresh('font-style-change', { tabId: detail.tabId || null });
    });
    rocFontEventBound = true;
  }

  const rocUndoManager = Shared.undoManager || null;
  function persistRocTabState(reason, session = null){
    const ownerSession = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const tabId = String(ownerSession?.tabId || getRocProjectionTabId() || '').trim();
    if(!tabId){
      return false;
    }
    return Shared.componentLifecycle?.persistOwnedUserState?.(
      'roc',
      { tabId, session: ownerSession },
      { reason: reason || 'roc-user-state-change' }
    ) === true;
  }
  function recordRocChange(label, previous, next, apply){
    if(!rocUndoManager || typeof rocUndoManager.recordStateChange !== 'function'){
      return;
    }
    if(typeof apply !== 'function'){
      return;
    }
    const recorder = Shared.styleUndo?.recordStateChange || (opts => rocUndoManager.recordStateChange(opts));
    recorder({
      manager: rocUndoManager,
      label,
      scope: 'rocGraphPanel',
      from: previous,
      to: next,
      apply(value){
        apply(value);
        return true;
      }
    });
  }

  function applyRocLabelColor(label, value){
    const nextValue = value != null ? String(value) : '';
    const previousValue = state.labelColors[label] || '';
    if(nextValue){
      if(previousValue === nextValue){
        return true;
      }
      state.labelColors[label] = nextValue;
    }else if(previousValue){
      delete state.labelColors[label];
    }else{
      return true;
    }
    scheduleActiveRocDraw({ reason: 'roc-label-color-change' });
    return true;
  }
  const rocAdvisorState={
    open:false,

    answers:{},
    lastApplied:null
  };

  const refs = {};

  function normalizeRocRefValue(value){
    if(!value){
      return null;
    }
    if(value && typeof value === 'object' && value.nodeType && value.isConnected === false){
      return null;
    }
    return value;
  }

  function createRocRefsSnapshot(source = {}){
    const defaults = createDefaultRocRefs();
    const src = source && typeof source === 'object' ? source : {};
    Object.keys(defaults).forEach(key => {
      defaults[key] = normalizeRocRefValue(src[key]) || null;
    });
    return defaults;
  }

  function replaceActiveRocRefs(source = {}){
    const snapshot = createRocRefsSnapshot(source);
    Object.keys(snapshot).forEach(key => {
      refs[key] = snapshot[key] || null;
    });
    return snapshot;
  }

  function getRocSessionRefs(session = null, options = {}){
    const shaped = ensureRocSessionOwnershipShape(session);
    if(shaped){
      return createRocRefsSnapshot(shaped.refs);
    }
    return options.allowFallback === false ? null : createRocRefsSnapshot(refs);
  }

  function resolveRocRefsContext(session = null, options = {}){
    if(options.refs && typeof options.refs === 'object'){
      return createRocRefsSnapshot(options.refs);
    }
    return getRocSessionRefs(session || getActiveRocSessionForState(), options) || createRocRefsSnapshot({});
  }

  function setRocSessionRefs(session = null, source = {}, options = {}){
    const shaped = ensureRocSessionOwnershipShape(session);
    const snapshot = createRocRefsSnapshot(source);
    if(shaped){
      shaped.refs = snapshot;
      shaped.root = snapshot.root || null;
      shaped.updatedAt = Date.now();
    }
    if(!shaped || isRocSessionActive(shaped) || options.applyActive === true){
      replaceActiveRocRefs(snapshot);
    }
    return snapshot;
  }

  function createDefaultRocRuntimeControls(){
    return { graphType: 'roc', showGrid: false, showFrame: true, showLegend: true, legendShowMetrics: true, showComparisonOnPlot: false, fontSize: '12', legendLayout: null };
  }

  function getRocAxisPresentationHost(){
    return refs.showFrame?.closest?.('fieldset')?.querySelector?.('[data-cartesian-axis-presentation-host="roc"]') || null;
  }

  function normalizeRocRuntimeControls(source = {}){
    const defaults = createDefaultRocRuntimeControls();
    const src = source && typeof source === 'object' ? source : {};
    return {
      graphType: String(src.graphType || defaults.graphType).toLowerCase() === 'pr' ? 'pr' : 'roc',
      showGrid: Object.prototype.hasOwnProperty.call(src, 'showGrid') ? !!src.showGrid : !!defaults.showGrid,
      showFrame: Object.prototype.hasOwnProperty.call(src, 'showFrame') ? !!src.showFrame : !!defaults.showFrame,
      axisPresentation2d: Shared.cartesianAxisPresentation.fromControls({
        axisPresentation2d: src.axisPresentation2d,
        showFrame: Object.prototype.hasOwnProperty.call(src, 'showFrame') ? !!src.showFrame : defaults.showFrame
      }),
      showLegend: Object.prototype.hasOwnProperty.call(src, 'showLegend') ? src.showLegend !== false : defaults.showLegend !== false,
      legendShowMetrics: src.legendShowMetrics !== false,
      showComparisonOnPlot: Object.prototype.hasOwnProperty.call(src, 'showComparisonOnPlot') ? !!src.showComparisonOnPlot : !!defaults.showComparisonOnPlot,
      fontSize: src.fontSize != null ? String(src.fontSize) : defaults.fontSize,
      legendLayout: chartStyle.normalizeLegendLayout(src.legendLayout)
    };
  }

  function syncRocRuntimeControlsFromDom(session = null, eventTarget = null){
    const readTargetValue = (id, fallback) => eventTarget?.id === id
      ? eventTarget.value
      : fallback;
    const readTargetChecked = (id, fallback) => eventTarget?.id === id
      ? !!eventTarget.checked
      : fallback;
    state.controls = normalizeRocRuntimeControls({
      ...(state.controls || {}),
      graphType: readTargetValue('rocGraphType', refs.graphType?.value),
      showGrid: readTargetChecked('rocShowGrid', refs.showGrid ? !!refs.showGrid.checked : state.controls?.showGrid),
      showFrame: readTargetChecked('rocShowFrame', refs.showFrame ? !!refs.showFrame.checked : state.controls?.showFrame),
      axisPresentation2d: eventTarget?.dataset?.axisPresentationField
        ? Shared.cartesianAxisPresentationControls.read(getRocAxisPresentationHost(), state.controls?.axisPresentation2d, { showFrame: state.controls?.showFrame })
        : state.controls?.axisPresentation2d,
      showLegend: readTargetChecked('rocShowLegend', refs.showLegend ? !!refs.showLegend.checked : state.controls?.showLegend),
      legendShowMetrics: state.controls?.legendShowMetrics !== false,
      showComparisonOnPlot: readTargetChecked('rocShowComparisonOnPlot', refs.showComparisonOnPlot ? !!refs.showComparisonOnPlot.checked : state.controls?.showComparisonOnPlot),
      fontSize: readTargetValue('rocFontSize', refs.fontSize?.value)
    });
    const ownerSession = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(ownerSession?.state){
      ownerSession.state.controls = cloneSimple(state.controls) || createDefaultRocRuntimeControls();
      ownerSession.updatedAt = Date.now();
    }
    return state.controls;
  }

  function commitRocLabelPosition(owner, key, value){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab || !owner?.state) return false;
    const reason = 'roc-' + key + '-position';
    return Shared.styleUndo.commitLabelPosition({
      tab, key, value,
      read: () => normalizeRocLabelPositions(owner.state.labelPositions)[key] ?? null,
      isLive: () => rocSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => getPayload({ tab, tabId: owner.tabId }),
      project(next){
        patchRocLabelPosition(owner, key, next, { reason });
        if(isRocSessionActive(owner)) Shared.graphPresentationToolbar?.refresh?.();
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('roc', { tabId: owner.tabId, reason });
        if(isRocSessionActive(owner)) scheduleRocDrawForSession(owner, { reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
      }
    });
  }

  function commitRocLegendLayout(owner, value){
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner?.tabId);
    if(!tab || !owner?.state) return false;
    const reason = 'roc-legend-layout';
    return Shared.styleUndo.commitLegendLayout({
      tab, value,
      read: () => normalizeRocRuntimeControls(owner.state.controls || {}).legendLayout,
      isLive: () => rocSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => getPayload({ tab, tabId: owner.tabId }),
      project(next){
        owner.state.controls = normalizeRocRuntimeControls({ ...(owner.state.controls || {}), legendLayout: next });
        owner.updatedAt = Date.now();
        if(isRocSessionActive(owner)) state.controls = cloneSimple(owner.state.controls);
        if(isRocSessionActive(owner)) Shared.graphPresentationToolbar?.refresh?.();
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('roc', { tabId: owner.tabId, reason });
        if(isRocSessionActive(owner)){
          scheduleRocDrawForSession(owner, { reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
        }
      }
    });
  }

  function syncRocRuntimeControlsFromEvent(options = {}){
    if(options?.event && Shared.componentLifecycle.resolveControlEventTabId(options.event, {
      tabId: options.session?.tabId || options.tabId || null
    }) === null){ return null; }
    const ownerSession = ensureRocSessionOwnershipShape(options?.session || getRocSessionForEvent(options?.event || null, { tabId: options?.tabId || null, reason: options?.reason || 'roc-control-event' }, { create: false }) || getActiveRocSessionForState());
    const previousControls = normalizeRocRuntimeControls(state.controls || {});
    const eventTarget = options?.event?.currentTarget || options?.event?.target || null;
    const nextControls = syncRocRuntimeControlsFromDom(ownerSession, eventTarget);
    if(options.updateDefaultTitleOnGraphTypeChange === true && previousControls.graphType !== nextControls.graphType){
      const previousDefaultTitle = getDefaultRocTitle(previousControls.graphType);
      if(state.titleText == null || state.titleText === '' || state.titleText === previousDefaultTitle || isDefaultRocTitle(state.titleText)){
        state.titleText = getDefaultRocTitle(nextControls.graphType);
      }
    }
    if(ownerSession?.state){
      ownerSession.state.controls = cloneSimple(nextControls) || createDefaultRocRuntimeControls();
      ownerSession.state.titleText = state.titleText;
      ownerSession.updatedAt = Date.now();
    }
    return nextControls;
  }

  function normalizeRocIntervalSettings(source = {}){
    const level = Number(source?.confidenceLevel);
    return {
      confidenceLevel: Number.isFinite(level) && level > 0 && level < 1 ? level : null,
      aucCiMethod: source?.aucCiMethod === 'normal' ? 'normal' : 'logit',
      aucVarianceMethod: source?.aucVarianceMethod === 'hanley-mcneil-empirical' ? 'hanley-mcneil-empirical' : 'delong',
      rateCiMethod: Object.hasOwn(ROC_RATE_CI_LABELS, source?.rateCiMethod) ? source.rateCiMethod : 'wilson'
    };
  }

  function rocIntervalProfileFromNative(settings, legacy = false){
    if(settings?.test !== 'roc') return null;
    return normalizeRocIntervalSettings({
      confidenceLevel: settings.confidenceLevel,
      aucCiMethod: settings.aucConfidenceMethod,
      aucVarianceMethod: legacy ? 'delong' : settings.aucVarianceMethod,
      rateCiMethod: settings.confidenceMethod?.toLowerCase().replaceAll('_', '-')
    });
  }

  function resolveRocImportedIntervalSettings(bridges, selectedAnalysisId = null, legacy = false){
    const candidates = (Array.isArray(bridges) ? bridges : []).filter(entry =>
      entry?.analysisClass === 'ROC_CURVE' && entry?.settings?.test === 'roc');
    if(selectedAnalysisId){
      const selected = candidates.filter(entry => entry.analysisId === selectedAnalysisId);
      if(selected.length !== 1) throw new Error('Verified ROC analysis identity could not be resolved.');
      return rocIntervalProfileFromNative(selected[0].settings, legacy);
    }
    const profiles = candidates.map(entry => rocIntervalProfileFromNative(entry.settings, legacy));
    if(!profiles.length) return normalizeRocIntervalSettings();
    return profiles.every(profile => JSON.stringify(profile) === JSON.stringify(profiles[0])) ? profiles[0] : null;
  }

  function restoreRocIntervalSettings(source, bridges){
    // Explicit ordinary settings always win over retained source metadata.
    if(source.intervalSettings !== undefined){
      return source.intervalSettings === null ? null : normalizeRocIntervalSettings(source.intervalSettings);
    }
    // Older archives lacking explicit variance settings used DeLong. Preserve
    // their computation policy rather than silently changing saved results.
    return resolveRocImportedIntervalSettings(bridges, null, true);
  }

  function resolveRocLegacyMixedIntervalProfile(bridges, seriesName){
    // Compatibility only: the old archive format did not retain a distinct
    // graph-selected analysis identity. Do not assign new analyses by title.
    const normalizeName = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
    const candidates = (Array.isArray(bridges) ? bridges : []).filter(entry =>
      entry?.analysisClass === 'ROC_CURVE' && entry?.settings?.test === 'roc');
    const matches = candidates.filter(entry => normalizeName(entry.nativeDescriptor?.parameters?.content?.data?.patientID?.col?.title) === normalizeName(seriesName));
    return rocIntervalProfileFromNative(matches.length === 1 ? matches[0].settings : null, true);
  }

  function resolveRocIntervalPlan(session, seriesNames, decisionAlpha){
    const names = Array.isArray(seriesNames) ? seriesNames : [];
    const ordinary = session?.state?.intervalSettings;
    const fallback = normalizeRocIntervalSettings(ordinary);
    const profiles = names.map(name => ordinary === null
      ? resolveRocLegacyMixedIntervalProfile(session.state.prismAnalysisBridges, name) : fallback);
    const primary = profiles[0] || fallback;
    const alpha = primary.confidenceLevel === null ? decisionAlpha : 1 - primary.confidenceLevel;
    return { alpha, profiles: profiles.map(profile => ({
      aucCiMethod: profile?.aucCiMethod || 'logit',
      aucVarianceMethod: profile?.aucVarianceMethod || 'delong',
      rateCiMethod: profile?.rateCiMethod || primary.rateCiMethod
    })) };
  }

  function getRocConfidencePercent(stats, options = {}){
    const level = stats?.[0]?.ciLevel;
    const effectiveLevel = Number.isFinite(level) ? level
      : options.session?.state?.intervalSettings?.confidenceLevel ?? (1 - getRocStatsAlpha(options));
    return Number((effectiveLevel * 100).toPrecision(12));
  }

  function buildRocSeriesAnalysis(serie, graphType, pMethod = state.singleRocPMethod, calculateHypothesisTest = false, alpha = 0.05, intervalProfile = null){
    const pairs = Array.isArray(serie?.pairs) ? serie.pairs : [];
    const rankedCurve = buildRankedCurve(pairs, graphType);
    const normalizedGraphType = String(graphType || 'roc').toLowerCase();
    const aucOptions = {
      aucCiMethod: intervalProfile?.aucCiMethod || 'logit',
      aucVarianceMethod: intervalProfile?.aucVarianceMethod || 'delong'
    };
    const aucUncertainty = normalizedGraphType === 'roc'
      ? (calculateHypothesisTest && normalizeSingleRocPMethod(pMethod) !== 'off'
        ? computeSingleAucInference(rankedCurve.sorted, alpha, pMethod, aucOptions)
        : computeRocAucEstimate(rankedCurve.sorted, alpha, aucOptions))
      : null;
    return {
      serie,
      pairs,
      rankedCurve,
      aucUncertainty
    };
  }

  function getReusableRocAnalysisModel(session = null, signature = ''){
    const model = session?.cache?.analysisModel || null;
    return model && model.signature === signature ? model : null;
  }

  function publishRocAnalysisModel(session = null, model = null){
    if(session?.cache && model && typeof model === 'object'){
      session.cache.analysisModel = model;
      session.updatedAt = Date.now();
    }
    return model;
  }

  function formatRocLegendMetricLabel(analysis, graphType){
    const name = String(analysis?.serie?.name || 'Series');
    const rankedCurve = analysis?.rankedCurve || { metric: NaN };
    if(String(graphType || 'roc').toLowerCase() === 'pr'){
      return `${name}\nAP = ${formatRocDecimal(rankedCurve.metric, 3)}`;
    }
    return `${name}\nAUC = ${formatRocDecimal(rankedCurve.metric, 2)}`;
  }

  function readRocGraphGeometryValue(value){
    const numeric = Number.parseFloat(value);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  }

  function applyRocDefaultXAxisGutter(margin, naturalPlotWidth, naturalPlotHeight, svgBox = null){
    const resolved = {
      top: Number(margin?.top) || 0,
      right: Number(margin?.right) || 0,
      bottom: Number(margin?.bottom) || 0,
      left: Number(margin?.left) || 0
    };
    const dataset = svgBox?.dataset || null;
    if(!dataset){
      return resolved;
    }

    const defaultWidth = readRocGraphGeometryValue(dataset.resizerDefaultWidth);
    const defaultHeight = readRocGraphGeometryValue(dataset.resizerDefaultHeight);
    const currentWidth = readRocGraphGeometryValue(dataset.resizerBaseWidth)
      ?? readRocGraphGeometryValue(dataset.graphWidthPx)
      ?? readRocGraphGeometryValue(dataset.svgWidth);
    const currentHeight = readRocGraphGeometryValue(dataset.resizerBaseHeight)
      ?? readRocGraphGeometryValue(dataset.graphHeightPx)
      ?? readRocGraphGeometryValue(dataset.svgHeight);
    const width = Number(naturalPlotWidth);
    const height = Number(naturalPlotHeight);

    if(
      defaultWidth == null
      || defaultHeight == null
      || currentWidth == null
      || currentHeight == null
      || !Number.isFinite(width)
      || !Number.isFinite(height)
    ){
      return resolved;
    }

    // Make only the canonical ROC plot square. Express that default as a fixed
    // right-side layout gutter so the ordinary renderer/resizer remains the
    // sole geometry path afterwards: every horizontal resize changes the X span
    // by the same delta, with no first-drag switch between layout modes.
    const defaultNaturalWidth = width - (currentWidth - defaultWidth);
    const defaultNaturalHeight = height - (currentHeight - defaultHeight);
    const gutter = defaultNaturalWidth - defaultNaturalHeight;
    if(!Number.isFinite(gutter) || gutter <= 0){
      return resolved;
    }

    resolved.right += gutter;
    return resolved;
  }

  function buildRocLegendMetricLabel(serie, graphType, pMethod = state.singleRocPMethod){
    return formatRocLegendMetricLabel(buildRocSeriesAnalysis(serie, graphType, pMethod), graphType);
  }

  function syncRocClassificationControls(rawLabels = null){
    const labels = Array.isArray(rawLabels)
      ? rawLabels
      : ((state.hot?.getIncludedDataMatrix?.() || state.hot?.getData?.() || []).slice(1).map(row => row?.[0]));
    const setup = resolveRocClassificationSetup(labels, state);
    state.positiveClass = setup.positiveClass;
    state.negativeClass = setup.negativeClass;
    state.scoreDirection = setup.scoreDirection;
    if(refs.positiveClass){
      refs.positiveClass.innerHTML = '';
      setup.classes.forEach((value, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.dataset.rocClassKey = rocClassKey(value);
        option.textContent = formatRocClassValue(value);
        option.selected = value === setup.positiveClass;
        refs.positiveClass.appendChild(option);
      });
      refs.positiveClass.disabled = !setup.valid;
    }
    if(refs.scoreDirection){
      refs.scoreDirection.value = setup.scoreDirection;
    }
    const session = getActiveRocSessionForState();
    if(session?.state){
      session.state.positiveClass = setup.positiveClass;
      session.state.negativeClass = setup.negativeClass;
      session.state.scoreDirection = setup.scoreDirection;
      session.updatedAt = Date.now();
    }
    return setup;
  }

  function projectRocClassificationControlsFromState(){
    const classes = [state.positiveClass, state.negativeClass].filter(value => value !== undefined);
    if(refs.positiveClass){
      refs.positiveClass.innerHTML = '';
      classes.forEach((value, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.dataset.rocClassKey = rocClassKey(value);
        option.textContent = formatRocClassValue(value);
        option.selected = index === 0;
        refs.positiveClass.appendChild(option);
      });
      refs.positiveClass.disabled = classes.length !== 2;
    }
    if(refs.scoreDirection){
      refs.scoreDirection.value = normalizeRocScoreDirection(state.scoreDirection);
    }
  }

  function invalidateRocAnalysisResults(session,{settingsPrepared=false}={}){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!settingsPrepared) Shared.componentLifecycle?.statsCalculation?.settingsChanged('roc', owner);
    const ownerIsActive = !owner?.tabId || isRocSessionActive(owner);
    const nextCompareSelection = owner?.state?.compareSelection || null;
    const nextDiffMethod = owner?.state?.diffMethod || 'delong';
    const emptyStatsPanelModel = createDefaultRocStatsPanelModel({ resultsModel: null, reportModel: null });
    if(ownerIsActive){
      state.compareResultModel = null;
      state.statsPanelModel = emptyStatsPanelModel;
      state.analysisSignature = '';
      state.statsPanelSignature = '';
    }
    if(owner){
      owner.cache.render = null;
      owner.state.statsPanelModel = createDefaultRocStatsPanelModel(emptyStatsPanelModel);
      owner.state.analysisSignature = '';
      owner.state.statsPanelSignature = '';
      owner.results = createDefaultRocResultsState({
        compareSelection: nextCompareSelection,
        diffMethod: nextDiffMethod,
        compareResult: null,
        statsPanelModel: emptyStatsPanelModel
      });
      owner.updatedAt = Date.now();
    }
    if(owner && isRocSessionActive(owner)){
      const rocRefs = resolveRocStatsRefsForSession(owner, { tabId: owner.tabId || null });
      if(rocRefs.statsResults){
        Shared.statsReporting?.markPanelStale?.(rocRefs.statsResults);
      }
    }
    commitRocCompareStateToSession(owner, {
      compareSelection: nextCompareSelection,
      diffMethod: nextDiffMethod,
      compareResult: null
    });
  }

  function projectRocScientificControls(owner){
    if(!isRocSessionActive(owner)) return;
    for(const key of ['diffMethod','singleRocPMethod','resamplingIterations','resamplingSeed','compareSelection']){
      state[key]=owner.state[key];
    }
    state.positiveClass=owner.state.positiveClass;
    state.negativeClass=owner.state.negativeClass;
    state.scoreDirection=owner.state.scoreDirection;
    projectRocClassificationControlsFromState();
    renderStatsControls({session:owner});
    populateRocCompareOptions(getRocSeriesNamesFromHot(),owner);
  }

  const ROC_REPORT_ONLY_SETTINGS = new Set([
    'singleRocPMethod', 'diffMethod', 'compareSelection', 'resamplingIterations', 'resamplingSeed'
  ]);
  const ROC_REPORT_ONLY_CONFIG_KEYS = new Set(['rocAnalysisRoles']);

  function rocSettingsChangeRequiresDraw({patch = {}, configPatch = {}, inference} = {}){
    if(inference !== undefined) return true;
    // New scientific settings redraw unless they are explicitly report-only.
    if(Object.keys(patch || {}).some(key => !ROC_REPORT_ONLY_SETTINGS.has(key))) return true;
    return Object.keys(configPatch || {}).some(key => !ROC_REPORT_ONLY_CONFIG_KEYS.has(key));
  }

  function commitRocScientificSettings(owner,patch,reason,{recommendation,inference,configPatch={}}={}){
    if(!owner?.state || !isRocSessionActive(owner)) return false;
    const applyingAdvice=recommendation!==undefined;
    const changingInference=inference!==undefined;
    const keys=Object.keys(patch);
    const configKeys=Object.keys(configPatch);
    const read=()=>({
      ...Object.fromEntries([...keys,...configKeys].map(key=>[key,owner.state[key]])),
      ...(applyingAdvice?{lastApplied:getRocAdvisorState(owner).lastApplied}:{}),
      ...(changingInference?{inference:Shared.statsInference.captureTabState(owner.tabId)}:{})
    });
    const next={...patch,...configPatch,...(applyingAdvice?{lastApplied:recommendation}:{}),
      ...(changingInference?{inference}:{})};
    const accepted=Shared.componentLifecycle.statsCalculation.commitSettings('roc',owner,{
      read,next,selectConfig:config=>Object.fromEntries(configKeys
        .filter(key=>Object.hasOwn(config,key)).map(key=>[key,config[key]])),
      configChange:configPatch,
      ...(keys.length||applyingAdvice?{
        selectStats:stats=>({
          ...Object.fromEntries(keys.filter(key=>Object.hasOwn(stats,key)).map(key=>[key,stats[key]])),
          ...(applyingAdvice?{advisor:{lastApplied:stats.advisor?.lastApplied??null}}:{})
        }),
        statsChange:{...patch,...(applyingAdvice?{advisor:{lastApplied:recommendation}}:{})}
      }:{}),
      ...(changingInference?Shared.statsInference.ownedFields(inference):{}),
      isLive:()=>getRocSession(owner.tabId,{reason},{create:false})===owner,
      label:'roc:analysis-setting',scope:'rocStatsPanel',reason,outputKeys:[],
      preparePayload(payload){
        return {...payload,stats:{...payload.stats,compareResult:null,
          analysisSignature:'',statsPanelSignature:'',singleCurveInference:null,
          curveEstimates:null,resultsModel:null,reportModel:null}};
      },
      project(value){
        const {lastApplied,inference:_inference,...settings}=value;
        Object.assign(owner.state,settings);
        if(applyingAdvice) setRocAdvisorState({...getRocAdvisorState(owner),lastApplied},owner);
        invalidateRocAnalysisResults(owner,{settingsPrepared:true});
        projectRocScientificControls(owner);
      },
      afterCommit(){
        if(rocSettingsChangeRequiresDraw({patch, configPatch, inference})){
          scheduleRocDrawForSession(owner,{reason,force:true,renderImpact:'analysis'});
        }
      }
    });
    if(!accepted) projectRocScientificControls(owner);
    return accepted;
  }

  function applyRocClassificationSetting(key, value, session, reason){
    const {data,labelIndex}=getRocAnalysisInput(session);
    const setup=resolveRocClassificationSetup(data.slice(1).map(row=>row?.[labelIndex]),
      {...session.state,[key]:value});
    if(!setup.valid){
      projectRocScientificControls(session);
      return false;
    }
    const configPatch=key==='scoreDirection'?{scoreDirection:setup.scoreDirection}
      :{positiveClass:setup.positiveClass,negativeClass:setup.negativeClass};
    return commitRocScientificSettings(session,{},reason,{configPatch});
  }

  function ensureRocStatsReportHost(options = {}){
    const reporting = Shared.statsReporting;
    const rocRefs = resolveRocStatsRefsForSession(options.session || null, options);
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults || !reporting || typeof reporting.ensureReportHost !== 'function'){
      return statsResults?.__statsReportHost || null;
    }
    if(!statsResults.__statsExtraControlFactory){
      statsResults.__statsExtraControlFactory = context => reporting.createResultsHeaderControls?.(context.target, {
        document: context.document,
        title: 'Results'
      }) || null;
    }
    return reporting.ensureReportHost(statsResults, {
      id: 'rocStatsReportHost',
      className: 'stats-report-host',
      attachToTarget: true,
      position: 'last'
    });
  }

  function clearRocStatsReportHost(options = {}){
    const reporting = Shared.statsReporting;
    const rocRefs = resolveRocStatsRefsForSession(options.session || null, options);
    if(reporting && typeof reporting.clearReportHost === 'function'){
      reporting.clearReportHost(rocRefs.statsResults || null);
    }
  }

  function pinRocStatsReportAfterMetrics(target = null, options = {}){
    const rocRefs = target ? null : resolveRocStatsRefsForSession(options.session || null, options);
    const root = target || rocRefs?.statsResults || null;
    if(!root || typeof root.appendChild !== 'function'){
      return false;
    }
    const containers = [root, ...Array.from(root.querySelectorAll?.('.stats-results-main') || [])];
    let moved = false;
    containers.forEach(container => {
      const reportNodes = Array.from(container.querySelectorAll?.('.stats-report-host, .stats-report-panel') || [])
        .map(node => {
          let top = node;
          while(top?.parentNode && top.parentNode !== container){
            top = top.parentNode;
          }
          return top && top.parentNode === container ? top : null;
        })
        .filter((node, index, list) => node && list.indexOf(node) === index);
      reportNodes.forEach(node => {
        if(node.parentNode === container && container.lastElementChild !== node){
          container.appendChild(node);
          moved = true;
        }
      });
    });
    return moved;
  }

  function scheduleRocStatsReportOrderPin(options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults){
      return false;
    }
    const ownerTabId = session?.tabId || normalizeRocSessionTabId(options.tabId || null, { tabId: options.tabId || null }) || null;
    const run = () => pinRocStatsReportAfterMetrics(statsResults, { ...options, session, refs: rocRefs });
    run();
    if(!ownerTabId || !Shared.componentLifecycle?.scheduleComponentFrame || !Shared.componentLifecycle?.scheduleComponentTimeout){
      run();
      return true;
    }
    Shared.componentLifecycle.scheduleComponentFrame(roc, 'roc', {
      tabId: ownerTabId,
      reason: 'roc-stats-report-pin-frame'
    }, run);
    [80, 250].forEach(delay => {
      Shared.componentLifecycle.scheduleComponentTimeout(roc, 'roc', {
        tabId: ownerTabId,
        reason: 'roc-stats-report-pin-timeout'
      }, run, delay);
    });
    return true;
  }

  function normalizeRocStatsPanelModel(source = {}){
    if(Shared.statsReporting && typeof Shared.statsReporting.normalizeSavedPanelModel === 'function'){
      return Shared.statsReporting.normalizeSavedPanelModel(source);
    }
    const src = source && typeof source === 'object' ? source : {};
    return { resultsModel: cloneSimple(src.resultsModel) || null, reportModel: cloneSimple(src.reportModel) || null };
  }

  function captureRocStatsPanelModel(fallback = null, options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const previous = selectRocStatsPanelModel(
      fallback,
      session?.results?.statsPanelModel,
      session?.state?.statsPanelModel,
      session && isRocSessionActive(session) ? state.statsPanelModel : null
    );
    let captured = null;
    if(rocStatsPanelHasRenderedResults({ session, refs: rocRefs })
      && Shared.statsReporting && typeof Shared.statsReporting.capturePanelModel === 'function'){
      try{
        captured = Shared.statsReporting.capturePanelModel(rocRefs.statsResults);
      }catch(err){
        console.debug('Debug: roc stats panel capture failed', {
          tabId: session?.tabId || null,
          err: err?.message || String(err)
        });
      }
    }
    const normalizedCaptured = normalizeRocStatsPanelModel(captured);
    const normalized = rocStatsPanelModelHasContent(normalizedCaptured)
      ? normalizedCaptured
      : previous;
    if(session){
      session.state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
      session.results = createDefaultRocResultsState({
        statsPanelModel: session.state.statsPanelModel,
        compareSelection: session.results?.compareSelection || session.state.compareSelection || state.compareSelection || state.compareSel?.value || null,
        diffMethod: session.results?.diffMethod || session.state.diffMethod || state.diffMethod,
        compareResult: session.results?.compareResult || session.state.compareResult || state.compareResultModel,
        singleCurveInference: session.results?.singleCurveInference,
        curveEstimates: session.results?.curveEstimates
      });
      session.updatedAt = Date.now();
      if(isRocSessionActive(session)){
        state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
      }
    }else{
      state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
    }
    return normalized;
  }

  function rocStatsPanelModelHasContent(model){
    const normalized = normalizeRocStatsPanelModel(model);
    // Shared capturePanelModel() always returns an object, including for an
    // empty/transient panel. The durable ROC contract only needs to reject
    // that empty { resultsModel:null, reportModel:null } capture. Do not
    // reinterpret the nested stats model here: ROC may persist valid shared
    // or fallback node shapes that are not limited to Line's table/card forms.
    return !!(normalized.resultsModel || normalized.reportModel);
  }

  function selectRocStatsPanelModel(...sources){
    let fallback = null;
    for(const source of sources){
      if(!source || typeof source !== 'object'){
        continue;
      }
      const normalized = normalizeRocStatsPanelModel(source);
      fallback = fallback || normalized;
      if(rocStatsPanelModelHasContent(normalized)){
        return normalized;
      }
    }
    return fallback || createDefaultRocStatsPanelModel();
  }

  function rocStatsPanelHasRenderedResults(options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults || typeof statsResults.querySelector !== 'function'){
      return false;
    }
    return !!statsResults.querySelector('.stats-table-card, table, .stats-report-panel, .stats-assumption-container');
  }

  function setRocStatsPanelPValueScientific(model, scientific){
    const normalized = normalizeRocStatsPanelModel(model);
    const next = scientific === true;
    const patchNode = node => {
      if(!node || typeof node !== 'object'){
        return;
      }
      if(node.type === 'stats-table' && node.model && typeof node.model === 'object'){
        node.model.pValueScientific = next;
      }
      if(Array.isArray(node.children)){
        node.children.forEach(patchNode);
      }
    };
    ['resultsModel', 'reportModel'].forEach(key => {
      const panelModel = normalized[key];
      if(panelModel && typeof panelModel === 'object'){
        panelModel.pValueScientific = next;
        patchNode(panelModel);
      }
    });
    return normalized;
  }

  function commitRocStatsPValueFormat(scientific, tabId = null){
    const normalizedTabId = normalizeRocSessionTabId(tabId || getRocProjectionTabId() || null, {});
    const session = normalizedTabId
      ? getRocSession(normalizedTabId, { tabId: normalizedTabId, reason: 'roc-stats-pvalue-format' }, { create: false })
      : getActiveRocSessionForState();
    if(!session){
      return false;
    }
    const rocRefs = resolveRocStatsRefsForSession(session, { tabId: normalizedTabId || session.tabId || null });
    let captured = null;
    if(rocRefs.statsResults && Shared.statsReporting?.capturePanelModel){
      try{
        captured = Shared.statsReporting.capturePanelModel(rocRefs.statsResults);
      }catch(err){
        console.debug('Debug: roc stats p-value format capture failed', {
          tabId: session.tabId || null,
          err: err?.message || String(err)
        });
      }
    }
    const sourceModel = selectRocStatsPanelModel(
      captured,
      session.results?.statsPanelModel,
      session.state?.statsPanelModel,
      isRocSessionActive(session) ? state.statsPanelModel : null
    );
    const normalized = setRocStatsPanelPValueScientific(sourceModel, scientific);
    session.state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
    session.results = createDefaultRocResultsState({
      statsPanelModel: session.state.statsPanelModel,
      compareSelection: session.results?.compareSelection || session.state.compareSelection || null,
      diffMethod: session.results?.diffMethod || session.state.diffMethod || 'delong',
      compareResult: session.results?.compareResult || null,
      singleCurveInference: session.results?.singleCurveInference,
      curveEstimates: session.results?.curveEstimates
    });
    session.updatedAt = Date.now();
    if(isRocSessionActive(session)){
      state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
    }
    return true;
  }

  function ensureRocStatsPValueFormatListener(){
    if(rocStatsPValueFormatEventBound || typeof global.addEventListener !== 'function'){
      return;
    }
    global.addEventListener('stats:pvalue-format-change', event => {
      const detail = event?.detail || {};
      if(detail.targetId && detail.targetId !== 'rocStatsResults'){
        return;
      }
      const activeTabId = getRocProjectionTabId() || getActiveRocSessionForState()?.tabId || null;
      if(detail.tabId && activeTabId && String(detail.tabId) !== String(activeTabId)){
        return;
      }
      commitRocStatsPValueFormat(detail.scientific === true, detail.tabId || activeTabId);
    });
    rocStatsPValueFormatEventBound = true;
  }

  function restoreRocStatsPanelModel(model, options = {}){
    const normalized = normalizeRocStatsPanelModel(model);
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults || !rocStatsPanelModelHasContent(normalized) || !Shared.statsReporting || typeof Shared.statsReporting.restorePanelModel !== 'function'){
      return false;
    }
    let restoreOutcome = null;
    try{
      restoreOutcome = Shared.statsReporting.restorePanelModel(statsResults, normalized, {
        ensureReportHost: () => ensureRocStatsReportHost({ ...options, session, refs: rocRefs }),
        clearMainWhenMissing: false
      });
      ensureRocStatsReportHost({ ...options, session, refs: rocRefs });
      if(typeof Shared.statsReporting.pinReportHostLast === 'function'){
        Shared.statsReporting.pinReportHostLast(statsResults);
      }
      scheduleRocStatsReportOrderPin({ ...options, session, refs: rocRefs });
    }catch(err){
      console.debug('Debug: roc stats panel restore failed', {
        tabId: session?.tabId || null,
        err: err?.message || String(err)
      });
      return false;
    }
    if(session){
      session.state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
      session.results = createDefaultRocResultsState({
        statsPanelModel: session.state.statsPanelModel,
        compareSelection: session.results?.compareSelection || session.state.compareSelection || null,
        diffMethod: session.results?.diffMethod || session.state.diffMethod || 'delong',
        compareResult: session.results?.compareResult || session.state.compareResult || null,
        singleCurveInference: session.results?.singleCurveInference,
        curveEstimates: session.results?.curveEstimates
      });
      session.updatedAt = Date.now();
      if(isRocSessionActive(session)){
        state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
      }
    }else{
      state.statsPanelModel = createDefaultRocStatsPanelModel(normalized);
    }
    const restoredBySharedModel = restoreOutcome?.restoredMain === true || restoreOutcome?.restoredReport === true;
    return restoredBySharedModel || rocStatsPanelHasRenderedResults({ ...options, session, refs: rocRefs });
  }

  function commitRocCompareStateToSession(session = null, patch = {}){
    const shaped = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!shaped){
      return null;
    }
    const compareSelection = Object.prototype.hasOwnProperty.call(patch, 'compareSelection')
      ? patch.compareSelection
      : (state.compareSelection || state.compareSel?.value || null);
    const diffMethod = Object.prototype.hasOwnProperty.call(patch, 'diffMethod')
      ? patch.diffMethod
      : state.diffMethod;
    const compareResult = Object.prototype.hasOwnProperty.call(patch, 'compareResult')
      ? patch.compareResult
      : state.compareResultModel;
    shaped.state.compareSelection = compareSelection || null;
    shaped.state.diffMethod = diffMethod || 'delong';
    shaped.state.compareResult = normalizeRocCompareResultModel(compareResult || null);
    shaped.results = createDefaultRocResultsState({
      ...(shaped.results || {}),
      statsPanelModel: shaped.state.statsPanelModel || state.statsPanelModel,
      compareSelection: shaped.state.compareSelection,
      diffMethod: shaped.state.diffMethod,
      compareResult: shaped.state.compareResult
    });
    shaped.updatedAt = Date.now();
    return shaped.results;
  }

  function commitRocSingleCurveInference(session = null, result = null){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!owner){ return null; }
    owner.results = createDefaultRocResultsState({
      ...(owner.results || {}),
      singleCurveInference: normalizeRocSingleCurveInference(result)
    });
    owner.updatedAt = Date.now();
    return owner.results.singleCurveInference;
  }
  function persistRocDerivedResultsToOwnerPayload(session, receipt, reason = 'roc-draw-results-published'){
    const owner = ensureRocSessionOwnershipShape(session);
    const sessionApi = global.Main?.session;
    if(!owner || !receipt || receipt.tab.id !== owner.tabId) return false;
    const panelModel = selectRocStatsPanelModel(owner.results?.statsPanelModel, owner.state?.statsPanelModel);
    return sessionApi.publishDerivedTabPayload(receipt, {
      'stats.compareResult': normalizeRocCompareResultModel(owner.results?.compareResult || owner.state?.compareResult || null),
      'stats.analysisSignature': owner.state?.analysisSignature || '',
      'stats.statsPanelSignature': owner.state?.statsPanelSignature || '',
      'stats.resultsModel': panelModel.resultsModel || null,
      'stats.reportModel': panelModel.reportModel || null,
      'stats.singleCurveInference': normalizeRocSingleCurveInference(owner.results?.singleCurveInference),
      'stats.curveEstimates': currentRocCurveEstimates(owner)
    }, { reason, renderEquivalent: true });
  }

  let rocLegendControl = null;
  const rocOverlayController = Shared.loadingOverlay?.createPendingController?.({
    component: 'roc',
    message: 'Rendering ROC/PR plot...',
    isHeavy: Shared.loadingOverlay?.createTableHeavyPredicate?.({
      getHot: () => state.hot,
      startRow: 1,
      startCol: 0,
      rowThreshold: 1000,
      cellThreshold: 5000
    }),
    getTabId: () => getRocProjectionTabId() || null,
    getHost: () => (
      refs.svgBox
      || refs.graphPanel?.querySelector?.('.svgbox')
      || getRocNodeById('rocGraphPanel')?.querySelector?.('.svgbox')
      || getRocNodeById('rocGraphPanel')
    )
  });

  function markRocOverlayPending(reason){
    rocOverlayController?.markPending(reason);
    console.debug('Debug: roc overlay pending flagged', { reason: reason || 'data-change' });
  }

  function queueRocOverlay(reason, options = {}){
    return rocOverlayController?.queue(reason, options) || false;
  }

  function resolveRocOverlay(reason){
    rocOverlayController?.resolve(reason);
  }

  function forceRocOverlay(reason, options = {}){
    return rocOverlayController?.force(reason, options) || false;
  }
  let rocNoticeBoundWidth = null;

  const syncRocAutoDrawNoticeWidth = (reason) => {
    const svgBox = refs.svgBox || refs.graphPanel?.querySelector?.('.svgbox');
    const renderRow = refs.renderRow || getRocNodeById('rocRenderRow');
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
    if(refs.autoDrawNotice && refs.autoDrawNotice.style.maxWidth !== widthPx){
      refs.autoDrawNotice.style.maxWidth = widthPx;
    }
    if(rocNoticeBoundWidth !== width){
      rocNoticeBoundWidth = width;
      console.debug('Debug: roc auto draw notice width synced', { width, reason: reason || null });
    }
  };
  const scheduleRocNoticeWidth = (() => {
    let lastReason = 'frame';
    const debounced = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(roc, 'roc', () => syncRocAutoDrawNoticeWidth(lastReason), { reason: 'roc-notice-width' })
      : null;
    return reason => {
      lastReason = reason || 'frame';
      if(debounced){
        debounced({ tabId: getRocProjectionTabId() || null, reason: 'roc-notice-width' });
        return;
      }
      syncRocAutoDrawNoticeWidth(lastReason);
    };
  })();

  // PART: LEGEND
  function ensureRocLegendControlPlacement(){
    if(!rocLegendControl || !refs.svgBox){
      return;
    }
    if(Shared.resizer && typeof Shared.resizer.ensureLegendControlPlacement === 'function'){
      Shared.resizer.ensureLegendControlPlacement({
        svgBox: refs.svgBox,
        control: rocLegendControl,
        debugLabel: 'roc-legend'
      });
    }
  }

  function attachRocSelectAutoSize(select, label){
    if(!select){ return; }
    if(typeof formControls.attachSelectAutoSize === 'function'){
      formControls.attachSelectAutoSize(select, label || 'roc');
      return;
    }
    const debugEnabled = typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled();
    const watcher = typeof formControls.watchSelectAutoSize === 'function' ? formControls.watchSelectAutoSize : null;
    const autoSizer = typeof formControls.autoSizeSelect === 'function' ? formControls.autoSizeSelect : null;
    const contextLabel = label || 'roc';
    try{
      if(watcher){
        watcher(select);
        if(debugEnabled){
          console.debug('Debug: roc select auto-size watcher attached', {
            id: select.id || null,
            label: contextLabel
          });
        }
      }else if(autoSizer){
        autoSizer(select);
        if(debugEnabled){
          console.debug('Debug: roc select auto-size applied without watcher', {
            id: select.id || null,
            label: contextLabel
          });
        }
      }else if(debugEnabled){
        console.debug('Debug: roc select auto-size helper unavailable', {
          id: select.id || null,
          label: contextLabel
        });
      }
    }catch(err){
      if(debugEnabled){
        console.debug('Debug: roc select auto-size attach error', {
          id: select.id || null,
          label: contextLabel,
          error: err?.message || String(err)
        });
      }
    }
  }

  function ensureAxisSettings(session = null){
    const owner = session ? ensureRocSessionOwnershipShape(session) : null;
    const settings = owner?.state?.axisSettings || state.axisSettings;
    if(!settings || typeof settings !== 'object'){
      if(owner?.state){
        owner.state.axisSettings = createDefaultAxisSettings();
      }else{
        state.axisSettings = createDefaultAxisSettings();
      }
    }
    const target = owner?.state?.axisSettings || state.axisSettings;
    if(!target.x || typeof target.x !== 'object'){
      target.x = { tickInterval: null, tickLabelMultiplier: 1, majorTickLength: null, labelAngle: null, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS };
    }
    if(!target.y || typeof target.y !== 'object'){
      target.y = { tickInterval: null, tickLabelMultiplier: 1, majorTickLength: null, minorTickSubdivisions: DEFAULT_MINOR_TICK_SUBDIVISIONS };
    }
    ['x', 'y'].forEach(axis => {
      const multiplier = Number(target[axis].tickLabelMultiplier);
      target[axis].tickLabelMultiplier = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
    });
    if(typeof target.x.minorTicks !== 'boolean'){
      target.x.minorTicks = false;
    }
    if(typeof target.y.minorTicks !== 'boolean'){
      target.y.minorTicks = false;
    }
    target.x.labelAngle = chartStyle.normalizeOptionalXAxisLabelAngle(target.x.labelAngle);
    target.x.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(target.x.minorTickSubdivisions);
    target.y.minorTickSubdivisions = chartStyle.normalizeMinorTickCount(target.y.minorTickSubdivisions);
    for(const axis of ['x', 'y']) target[axis].minorTickSpacing = chartStyle.normalizeMinorTickSpacing(target[axis].minorTickSpacing);
    const numericStroke = Number(target.strokeWidth);
    target.strokeWidth = Number.isFinite(numericStroke) && numericStroke > 0 ? numericStroke : 1;
    if(typeof target.color !== 'string' || !target.color.trim()){
      target.color = DEFAULT_AXIS_COLOR;
    }
    return target;
  }

  function createDefaultGridStyle(fallbackThickness){
    const thickness = Number.isFinite(Number(fallbackThickness)) && Number(fallbackThickness) >= 0
      ? Number(fallbackThickness)
      : 1;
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

  function getAxisTickInterval(axis){
    if(axis !== 'x' && axis !== 'y'){ return null; }
    const settings = ensureAxisSettings();
    const raw = settings[axis]?.tickInterval;
    if(raw === null || raw === undefined || raw === ''){
      return null;
    }
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  }

  function updateAxisTickSetting(axis, value, owner, setting = 'interval'){
    if(!['x','y'].includes(axis) || !owner?.state?.axisSettings?.[axis]) return false;
    const tab = global.Main.session.workspaceState.tabs.find(item => item.id === owner.tabId);
    const reason = 'roc-axis-tick-' + setting;
    return Shared.styleUndo.commitAxisTickSetting({
      tab, axis, value, setting,
      read: () => setting === 'interval'
        ? { interval: owner.state.axisSettings[axis].tickInterval ?? null }
        : { [setting]: owner.state.axisSettings[axis][setting] ?? null },
      isLive: () => rocSessionsByTabId.get(owner.tabId) === owner,
      captureInitialPayload: () => getPayload({ tab, tabId: owner.tabId }),
      project(snapshot){
        const settings = owner.state.axisSettings;
        owner.state.axisSettings = { ...settings, [axis]: { ...settings[axis], ...(setting === 'interval' ? { tickInterval: snapshot.interval } : { [setting]: snapshot[setting] }) } };
        owner.updatedAt = Date.now();
        if(isRocSessionActive(owner)) state.axisSettings = cloneSimple(owner.state.axisSettings);
      },
      afterCommit(){
        Shared.componentLifecycle.clearPostRestoreDrawSuppression('roc', { tabId: owner.tabId, reason });
        if(isRocSessionActive(owner)){
          scheduleRocDrawForSession(owner, { reason, renderImpact: 'layout', userInitiated: true, silentOverlay: true });
        }
      }
    });
  }

  function getAxisMajorTickLength(axis){
    if(axis !== 'x' && axis !== 'y'){ return null; }
    const settings = ensureAxisSettings();
    const storedValue = settings[axis]?.majorTickLength;
    if(storedValue === null || storedValue === undefined || storedValue === ''){ return null; }
    const numeric = Number(storedValue);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null;
  }

  function updateAxisMajorTickLength(axis, value){
    if(axis !== 'x' && axis !== 'y'){ return; }
    const settings = ensureAxisSettings();
    const numeric = Number(value);
    const nextValue = value === null || value === undefined || value === ''
      ? null
      : (Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null);
    if(settings[axis].majorTickLength === nextValue){ return; }
    settings[axis].majorTickLength = nextValue;
    console.debug('Debug: roc major tick length updated',{ axis, majorTickLength: nextValue });
    scheduleActiveRocDraw({ reason: `roc-${axis}-major-tick-length-change` });
  }

  function getXAxisTickLabelAngle(ownerSession = null){
    const owner = ownerSession || getActiveRocSessionForState();
    if(owner && !isRocSessionActive(owner)){
      return chartStyle.normalizeOptionalXAxisLabelAngle(owner.state?.axisSettings?.x?.labelAngle);
    }
    return chartStyle.normalizeOptionalXAxisLabelAngle(ensureAxisSettings().x?.labelAngle);
  }

  function updateXAxisTickLabelAngle(value, ownerSession = null){
    const owner = ownerSession || getActiveRocSessionForState();
    if(owner && !isRocSessionActive(owner)){
      console.debug('Debug: roc x tick label angle ignored for inactive owner', { tabId: owner.tabId || null });
      return;
    }
    const settings = ensureAxisSettings();
    const nextValue = chartStyle.normalizeOptionalXAxisLabelAngle(value);
    if(settings.x.labelAngle === nextValue){ return; }
    settings.x.labelAngle = nextValue;
    if(owner?.state){
      owner.state.axisSettings = cloneSimple(settings);
      owner.updatedAt = Date.now();
    }
    console.debug('Debug: roc x tick label angle updated',{ angle: nextValue, tabId: owner?.tabId || null });
    scheduleRocViewRefresh('roc-axis-x-label-angle', { tabId: owner?.tabId || null, userInitiated: true });
  }

  function getOwnedMinorTickSettings(axis, owner){
    return owner?.state?.axisSettings?.[axis] || null;
  }

  // PART: AXIS
  function getAxisStrokeWidthBase(){
    return ensureAxisSettings().strokeWidth;
  }

  function syncRocAxisSettingsToOwner(reason){
    captureRocSessionStateFromActive(
      getRocProjectionSession({ reason: reason || 'roc-axis-style-change' }),
      { reason: reason || 'roc-axis-style-change', captureStatsPanel: false }
    );
  }

  function projectRocAxisStyle(attributes){
    const tabId = normalizeRocSessionTabId(getRocProjectionTabId() || null, {});
    const svg = getRocNodeById('rocSvg', tabId) || getRocNodeById('rocSvg');
    return !!Shared.visualProjection?.apply?.(svg, {
      component: 'roc',
      channel: 'axis',
      tabId,
      attributes
    });
  }

  function updateAxisStrokeWidth(value){
    const settings = ensureAxisSettings();
    if(value === null || value === undefined || value === ''){
      settings.strokeWidth = 1;
    } else {
      const numeric = Number(value);
      settings.strokeWidth = Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
    }
    console.debug('Debug: roc axis stroke width updated', { strokeWidth: settings.strokeWidth });
    syncRocAxisSettingsToOwner('roc-axis-stroke-width-change');
    scheduleRocViewRefresh('roc-axis-stroke-width-change', { renderImpact: 'layout' });
  }

  function getAxisColor(){
    return ensureAxisSettings().color || DEFAULT_AXIS_COLOR;
  }

  function updateAxisColor(value){
    const settings = ensureAxisSettings();
    settings.color = typeof value === 'string' && value.trim() ? value : DEFAULT_AXIS_COLOR;
    console.debug('Debug: roc axis color updated', { color: settings.color });
    syncRocAxisSettingsToOwner('roc-axis-color-change');
    if(!projectRocAxisStyle({ stroke: settings.color })){
      scheduleRocViewRefresh('roc-axis-color-change');
    }
  }

  function buildRocAxisControlConfig(axis, ownerSession = null, axisMeta = {}){
    const owner = ensureRocSessionOwnershipShape(ownerSession || getActiveRocSessionForState());
    return {
      axis,
      scopeId: 'roc',
      tabId: owner?.tabId || null,
      getTickInterval: () => owner?.state?.axisSettings?.[axis]?.tickInterval ?? null,
      getEffectiveTickInterval: () => axisMeta?.effectiveTickInterval ?? null,
      getMajorTickLength: () => getAxisMajorTickLength(axis),
      onMajorTickLengthChange: value => updateAxisMajorTickLength(axis, value),
      getTickLabelAngle: () => axis === 'x' ? getXAxisTickLabelAngle(owner) : null,
      onTickLabelAngleChange: value => { if(axis === 'x'){ updateXAxisTickLabelAngle(value, owner); } },
      isTickLabelAngleSupported: () => axis === 'x',
      isMajorTickLengthSupported: () => true,
      majorTickLengthPlaceholder: 'Auto',
      getThickness: () => getAxisStrokeWidthBase(),
      getColor: () => getAxisColor(),
      isTickIntervalEnabled: () => true,
      getTickIntervalDisabledMessage: () => 'Tick interval available for probability axes.',
      tickPlaceholder: 'Auto',
      onTickIntervalChange: value => updateAxisTickSetting(axis, value, owner),
      getMinorTicksEnabled: () => getOwnedMinorTickSettings(axis, owner)?.minorTicks === true,
      onMinorTicksChange: value => updateAxisTickSetting(axis, value, owner, 'minorTicks'),
      isMinorTicksSupported: () => true,
      getMinorTickSubdivisions: () => chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings(axis, owner)?.minorTickSubdivisions),
      onMinorTickSubdivisionsChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickSubdivisions'),
      getMinorTickExtent: () => chartStyle.normalizeMinorTickExtent(getOwnedMinorTickSettings(axis, owner)?.minorTickExtent),
      onMinorTickExtentChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickExtent'),
      getMinorTickSpacing: () => getOwnedMinorTickSettings(axis, owner)?.minorTickSpacing ?? null,
      onMinorTickSpacingChange: value => updateAxisTickSetting(axis, value, owner, 'minorTickSpacing'),
      onThicknessChange: value => updateAxisStrokeWidth(value),
      onColorChange: value => updateAxisColor(value)
    };
  }

  function registerRocGridControlTarget(target, options){
    if(!target || !gridControls || typeof gridControls.registerGraphElement !== 'function'){
      return;
    }
    const opts = options && typeof options === 'object' ? options : {};
    const fallbackThickness = Number.isFinite(Number(opts.fallbackThickness)) ? Number(opts.fallbackThickness) : getAxisStrokeWidthBase();
    gridControls.registerGraphElement(target, {
      scopeId: 'roc',
      getVisible: () => !!refs.showGrid?.checked,
      onVisibleChange: value => {
        if(refs.showGrid){
          refs.showGrid.checked = !!value;
        }
        captureRocSessionStateFromActive(
          getRocProjectionSession({ reason: 'roc-grid-visibility-change' }),
          { reason: 'roc-grid-visibility-change', captureStatsPanel: false }
        );
        scheduleActiveRocDraw({ reason: 'roc-grid-visibility-change' });
      },
      getStyle: () => getGridStyle(fallbackThickness),
      onStyleChange: style => {
        setGridStyle(style, fallbackThickness);
        captureRocSessionStateFromActive(
          getRocProjectionSession({ reason: 'roc-grid-style-change' }),
          { reason: 'roc-grid-style-change', captureStatsPanel: false }
        );
        if(!gridControls.applyStyleToTarget?.(target, getGridStyle(fallbackThickness), {
          defaults: createDefaultGridStyle(fallbackThickness)
        })){
          scheduleRocViewRefresh('roc-grid-style-change');
        }
      },
      defaults: createDefaultGridStyle(fallbackThickness)
    });
  }

  function applyAxisSettings(settings){
    const base = createDefaultAxisSettings();
    if(settings && typeof settings === 'object'){
      const strokeCandidate = Number(settings.strokeWidth ?? settings.axisThickness);
      if(Number.isFinite(strokeCandidate) && strokeCandidate > 0){
        base.strokeWidth = strokeCandidate;
      }
      if(typeof settings.color === 'string' && settings.color.trim()){
        base.color = settings.color;
      }
      const targetX = Number(settings.prismAxisTargetPx?.x);
      const targetY = Number(settings.prismAxisTargetPx?.y);
      if(Number.isFinite(targetX) && targetX > 0 && Number.isFinite(targetY) && targetY > 0){
        base.prismAxisTargetPx = { x: targetX, y: targetY };
      }
      base.referenceLine = cloneSimple(settings.referenceLine) || null;
      const xInterval = settings.tickIntervalX ?? settings.xTickInterval ?? settings?.x?.tickInterval ?? null;
      const yInterval = settings.tickIntervalY ?? settings.yTickInterval ?? settings?.y?.tickInterval ?? null;
      base.x.tickInterval = xInterval === '' ? null : xInterval;
      base.y.tickInterval = yInterval === '' ? null : yInterval;
      const xMultiplier = Number(settings.tickLabelMultiplierX ?? settings?.x?.tickLabelMultiplier);
      const yMultiplier = Number(settings.tickLabelMultiplierY ?? settings?.y?.tickLabelMultiplier);
      base.x.tickLabelMultiplier = Number.isFinite(xMultiplier) && xMultiplier > 0 ? xMultiplier : 1;
      base.y.tickLabelMultiplier = Number.isFinite(yMultiplier) && yMultiplier > 0 ? yMultiplier : 1;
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
    state.axisSettings = base;
    ensureAxisSettings();
    projectRocReferenceLineControls(state.axisSettings.referenceLine,state.controls?.graphType);
    console.debug('Debug: roc axis settings applied', { settings: state.axisSettings });
  }

  function buildManualTicksNormalized(interval){
    if(!Number.isFinite(interval) || interval <= 0){ return null; }
    const ticks = [];
    let value = 0;
    let guard = 0;
    const epsilon = interval * 1e-4;
    while(value <= 1 + epsilon && guard < 1000){
      const clamped = Math.min(Math.max(value, 0), 1);
      if(ticks.length === 0 || Math.abs(ticks[ticks.length - 1] - clamped) > 1e-6){
        ticks.push(Number.parseFloat(clamped.toFixed(6)));
      }
      value += interval;
      guard += 1;
    }
    if(Math.abs((ticks[ticks.length - 1] ?? 0) - 1) > 1e-6){
      ticks.push(1);
    } else {
      ticks[ticks.length - 1] = 1;
    }
    if(ticks[0] !== 0){
      ticks.unshift(0);
    }
    console.debug('Debug: roc manual ticks built', { interval, tickCount: ticks.length });
    return { min: 0, max: 1, ticks };
  }

  const markFontEditable = (node, role, key) => {
    if(!node){ return; }
    const payload = {
      role: role || null,
      key: key || role || null,
      text: node?.textContent || null
    };
    if(fontControls && typeof fontControls.markText === 'function'){
      fontControls.markText(node, { scopeId: 'roc', role, key });
    }else if(node.dataset){
      node.dataset.fontEditable = '1';
      node.dataset.fontScope = 'roc';
      if(role){ node.dataset.fontRole = role; }
      if(key || role){ node.dataset.fontKey = key || role; }
    }
    if(!role || role.indexOf('Tick') === -1){
      console.debug('Debug: roc markFontEditable', payload); // Debug: font target tagging summary
    }
  };



  function ensureElements(){
    refs.root = state.root || resolveRocRoot(getRocProjectionTabId() || null) || refs.root || null;
    refs.tablePanel = getRocNodeById('rocTablePanel');
    refs.graphPanel = getRocNodeById('rocGraphPanel');
    refs.panelResizer = getRocNodeById('rocPanelResizer');
    refs.svgBox = refs.graphPanel?.querySelector('.svgbox');
    refs.configPanel = refs.graphPanel?.querySelector('.config-panel');
    refs.hotContainer = getRocNodeById('rocHot');
    refs.hotWrapper = getRocNodeById('rocHotWrapper');
    refs.plotDiv = getRocNodeById('rocPlot');
    refs.statsResults = getRocNodeById('rocStatsResults');
    ensureRocStatsReportHost();
    refs.statsControls = getRocNodeById('rocStatsControls');
    refs.statsAdvisor = getRocNodeById('rocStatsAdvisor');
    ensureRocStatsInferenceControls();
    refs.renderRow = getRocNodeById('rocRenderRow');
    refs.renderButton = getRocNodeById('rocRenderButton');
    refs.autoDrawNotice = getRocNodeById('rocAutoDrawNotice');
    refs.showGrid = getRocNodeById('rocShowGrid');
    refs.showFrame = getRocNodeById('rocShowFrame');
    refs.fontSize = getRocNodeById('rocFontSize');
    refs.fontSizeVal = getRocNodeById('rocFontSizeVal');
    refs.showLegend = getRocNodeById('rocShowLegend');
    refs.showComparisonOnPlot = getRocNodeById('rocShowComparisonOnPlot');
    refs.showComparisonOnPlotLabel = getRocNodeById('rocShowComparisonOnPlotLabel');
    if(refs.showLegend){
      const legendHost = refs.showLegend.closest('label');
      if(legendHost){
        rocLegendControl = legendHost;
        ensureRocLegendControlPlacement();
      }
    }
    refs.graphType = getRocNodeById('rocGraphType');
    refs.positiveClass = getRocNodeById('rocPositiveClass');
    refs.scoreDirection = getRocNodeById('rocScoreDirection');
    attachRocSelectAutoSize(refs.graphType, 'roc');
    attachRocSelectAutoSize(refs.positiveClass, '');
    attachRocSelectAutoSize(refs.scoreDirection, 'higher');
    refs.loadExampleBtn = getRocNodeById('rocLoadExample');
    refs.importBtn = getRocNodeById('rocImport');
    refs.fileInput = getRocNodeById('rocFile');
    syncRocSessionRefsFromActive();
    return !!(refs.tablePanel && refs.graphPanel && refs.hotContainer && refs.plotDiv);
  }

  // PART: TABLE_SETUP
  function createRocTableInstance(container){
    if(!container || typeof Shared?.hot?.createStandardTable !== 'function'){
      console.warn('ROC hot container or table factory missing');
      return null;
    }
    if(typeof Shared.hot?.createStandardTable !== 'function'){
      console.error('roc initHot missing Shared.hot.createStandardTable');
      return null;
    }
    const data = seedRocDefaultHeaderRow(Shared.createEmptyData(DEFAULT_ROWS, ROC_DEFAULT_COLS));
    const scheduleRocDrawProxy = () => {
      scheduleActiveRocDraw({ reason: 'roc-title-edit' });
    };

    const instance = Shared.hot.createStandardTable(container, { rows: DEFAULT_ROWS, cols: ROC_DEFAULT_COLS }, scheduleRocDrawProxy, {
      debugLabel: 'roc',
      ariaLabel: 'ROC input data table',
      data,
      pinFirstRow: true,
      scheduleOnLoadData: true,
      hotOptions: {
        stretchH: 'all'
      }
    });
    return instance;
  }

  function ensureHotForActiveTab(){
    const wrapper = refs.hotWrapper || getRocNodeById('rocHotWrapper');
    const baseContainer = refs.hotContainer || getRocNodeById('rocHot');
    const tabId = Shared.hot?.resolveTableTabId?.({
      type: 'roc',
      component: roc,
      wrapper,
      container: baseContainer,
      reason: 'roc-ensure-hot'
    }) || null;
    if(!Shared.hot?.ensureTableForTab || !wrapper){
      if(!state.hot && baseContainer){
        state.hot = createRocTableInstance(baseContainer);
      }
      if(state.hot){
        const fallbackTabId = tabId || getRocProjectionTabId() || null;
        state.hot.__rocTabId = fallbackTabId || state.hot.__rocTabId || null;
        state.hot.__workspaceTabId = fallbackTabId || state.hot.__workspaceTabId || null;
      }
      const fallbackSession = getRocSession(tabId || getRocProjectionTabId() || null, { tabId: tabId || getRocProjectionTabId() || null, reason: 'roc-ensure-hot-fallback' }, { create: true }) || getActiveRocSessionForState();
      if(fallbackSession){
        fallbackSession.managers.hot = state.hot || fallbackSession.managers.hot || null;
        fallbackSession.updatedAt = Date.now();
      }
      ensureRocDataViewsForHot(state.hot, {
        wrapper,
        container: state.hot?.__rocHostContainer || baseContainer
      });
      ensureRocDefaultHeaderRow(state.hot);
      return state.hot;
    }
    const entry = Shared.hot.ensureTableForTab({
      type: 'roc',
      tabId,
      wrapper,
      container: baseContainer,
      createInstance: container => createRocTableInstance(container)
    });
    if(entry){
      refs.hotContainer = entry.container;
      state.hot = entry.instance;
    }
    if(state.hot){
      state.hot.__rocTabId = tabId || getRocProjectionTabId() || state.hot.__rocTabId || null;
      state.hot.__workspaceTabId = tabId || getRocProjectionTabId() || state.hot.__workspaceTabId || null;
    }
    const session = getRocSession(tabId || getRocProjectionTabId() || null, { tabId: tabId || getRocProjectionTabId() || null, reason: 'roc-ensure-hot' }, { create: true }) || getActiveRocSessionForState();
    if(session){
      session.managers.hot = state.hot || session.managers.hot || null;
      session.updatedAt = Date.now();
    }
    ensureRocDataViewsForHot(state.hot, {
      wrapper,
      container: state.hot?.__rocHostContainer || refs.hotContainer || baseContainer
    });
    ensureRocDefaultHeaderRow(state.hot);
    return state.hot;
  }

  function ensureRocDataViewsForHot(hotInstance, options = {}){
    const ownerSession = getRocSessionForHot(hotInstance, { reason: 'roc-dataviews-owner' }, { create: true })
      || getActiveRocSessionForState();
    const ownerTabId = ownerSession?.tabId || getRocHotOwnerTabId(hotInstance) || getRocProjectionTabId() || null;
    const ownerRoot = resolveRocRoot(ownerTabId || null) || null;
    const hostWrapper = options.wrapper
      || ownerRoot?.querySelector?.('#rocHotWrapper')
      || refs.hotWrapper
      || getRocNodeById('rocHotWrapper', ownerTabId);
    const hostContainer = options.container
      || hotInstance?.__rocHostContainer
      || ownerRoot?.querySelector?.('#rocHot')
      || refs.hotContainer
      || getRocNodeById('rocHot', ownerTabId);
    const manager = Shared.componentLifecycle?.ensureOwnedDataViewsManager?.({
      hotInstance,
      componentKey: 'roc',
      managerField: '__rocDataViewsManager',
      ownerTabId,
      hostContainerField: '__rocHostContainer',
      wrapper: hostWrapper,
      container: hostContainer,
      createOptions: {
        componentKey: 'roc',
        maxViews: ROC_DATA_VIEW_MAX,
        initialData: Shared.hot.readDataViewsInputMatrix(hotInstance),
        onActiveViewChanged(view, meta){
          if(!view || !hotInstance || typeof hotInstance.loadData !== 'function'){
            return;
          }
          Shared.dataViews.applyViewToTable(hotInstance, view, {
            loadOptions: { source: 'roc-data-view-switch' },
            exclusionSource: 'roc-data-view-switch',
            filterReason: 'roc-data-view-switch'
          });
          const session = getRocSessionForHot(hotInstance, { reason: 'roc-data-view-switch' }, { create: false })
            || ownerSession
            || getActiveRocSessionForState();
          if(session){
            session.managers.hot = hotInstance;
            const currentManager = hotInstance.__rocDataViewsManager || null;
            session.managers.dataViews = rocDataViewsManagerBelongsToSession(currentManager, session) ? currentManager : session.managers.dataViews || null;
            session.updatedAt = Date.now();
          }
          if(!isRocSessionActive(session)){
            return;
          }
          scheduleRocDrawForSession(session, {
            reason: 'data-view-switch',
            userInitiated: String(meta?.reason || '').trim().toLowerCase() === 'tab-click'
          });
        },
        onInteraction(){
          if(isRocSessionActive(getRocSessionForHot(hotInstance, { reason: 'roc-dataview-interaction' }, { create: false }))){
            Shared.workspaceToolbar?.activateSection?.('roc', 'Data');
          }
        }
      },
      onCreated(){
        console.debug('Debug: roc data views manager created');
      }
    });
    if(!manager){
      return null;
    }
    const managerSession = getRocSessionForHot(hotInstance, { reason: 'roc-data-views-manager' }, { create: true })
      || ownerSession;
    if(managerSession){
      managerSession.managers.hot = hotInstance;
      managerSession.managers.dataViews = rocDataViewsManagerBelongsToSession(manager, managerSession) ? manager : managerSession.managers.dataViews || null;
      managerSession.updatedAt = Date.now();
    }
    return manager;
  }

  function syncRocActiveDataViewFromHot(hotInstance, reason){
    const hot = hotInstance || state.hot;
    if(!hot || typeof hot.getData !== 'function'){
      return;
    }
    const ownerSession = getRocSessionForHot(hot, { reason: 'roc-active-dataview-sync' }, { create: false, fallbackActive: false });
    if(ownerSession && !isRocSessionActive(ownerSession)){
      console.debug('Debug: roc active DataView sync skipped for inactive HOT owner', {
        ownerTabId: ownerSession.tabId || null,
        activeTabId: getRocProjectionTabId() || null,
        reason: reason || null
      });
      return;
    }
    Shared.componentLifecycle?.refreshOwnedDataViewsManagerFromHot?.({
      hotInstance: hot,
      componentKey: 'roc',
      managerField: '__rocDataViewsManager',
      session: ownerSession,
      belongsToSession: rocDataViewsManagerBelongsToSession,
      reason
    });
  }

  function clearPlotArea(reason, options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const plotDiv = rocRefs.plotDiv || null;
    const statsResults = rocRefs.statsResults || null;
    const noticeMessage = Object.prototype.hasOwnProperty.call(options, 'message')
      ? options.message
      : (Shared.getEmptyPlotNoticeMessage ? Shared.getEmptyPlotNoticeMessage() : 'Add data to the input table to generate a plot.');
    const graphHidden = Shared.componentLifecycle?.isGraphHidden?.('roc', {
      tabId: session?.tabId || null
    }) === true;
    if(plotDiv && !graphHidden){
      if(typeof Shared.renderPlotNotice === 'function'){
        Shared.renderPlotNotice(plotDiv, noticeMessage, { resetAspect: true, show: true });
      }else{
        while(plotDiv.firstChild){
          plotDiv.removeChild(plotDiv.firstChild);
        }
        plotDiv.style.display = 'block';
        const notice = document.createElement('i');
        notice.textContent = noticeMessage;
        plotDiv.appendChild(notice);
      }
    }
    if(statsResults){
      clearRocStatsReportHost({ ...options, session, refs: rocRefs });
      statsResults.textContent = '';
    }
    if(state.compareSel){
      state.compareSel.innerHTML = '';
      state.compareSel.value = '';
      state.compareSel.hidden = true;
    }
    if(state.compareLabel){
      state.compareLabel.hidden = true;
      if(state.compareLabel.parentElement){
        state.compareLabel.parentElement.hidden = true;
      }
    }
    state.compareResultModel = null;
    state.statsPanelModel = createDefaultRocStatsPanelModel({ resultsModel: null, reportModel: null });
    state.statsPanelSignature = '';
    if(session?.state){
      session.cache.render = null;
      session.state.statsPanelModel = createDefaultRocStatsPanelModel(state.statsPanelModel);
      session.state.statsPanelSignature = '';
      session.results = createDefaultRocResultsState({
        statsPanelModel: session.state.statsPanelModel,
        compareSelection: session.results?.compareSelection || session.state.compareSelection || state.compareSelection || null,
        diffMethod: session.results?.diffMethod || session.state.diffMethod || state.diffMethod,
        compareResult: null,
        singleCurveInference: session.results?.singleCurveInference
      });
      session.updatedAt = Date.now();
    }
    commitRocCompareStateToSession(session, { compareResult: null });
    console.debug('Debug: roc clearPlotArea invoked', { reason }); // Debug: cleared plot state summary
  }

  function updateFontSizeLabel(){
    if(refs.fontSizeVal && refs.fontSize){
      if(refs.fontSize.dataset){
        refs.fontSize.dataset.fontBasePt = String(refs.fontSize.value);
        console.debug('Debug: roc font size base synced',{ value: refs.fontSize.value }); // Debug: base sync update
      }
      chartStyle.renderFontSizeLabel({ element: refs.fontSizeVal, pt: Number(refs.fontSize.value), input: refs.fontSize, manual: true });
    }
  }

  // PART: ADVISOR
  function readRocAdvisorContext(session){
    const {data, labelIndex, scoreColumns, compareSelection}=getRocAnalysisInput(session);
    const rows = data.slice(1);
    const labels = rows.map(row => row[labelIndex]);
    const setup = resolveRocClassificationSetup(labels, session.state);
    const pairs = scoreColumns.map(column => buildCanonicalAnalysisPairs(labels, rows.map(row => parseRocScore(row[column])), setup));
    const requested=String(compareSelection || '').split(',').map(Number);
    const indices=requested.length===2 && requested[0]!==requested[1] && requested.every(index=>Number.isInteger(index) && index>=0 && index<pairs.length)
      ? requested : [0,1];
    const secondRows=new Set((pairs[indices[1]] || []).map(pair=>pair.observationIndex));
    const matched=(pairs[indices[0]] || []).filter(pair=>secondRows.has(pair.observationIndex));
    return buildRocAdvisorContext({
      seriesCount: pairs.length,
      positives: matched.filter(pair=>pair.analysisLabel===1).length,
      negatives: matched.filter(pair=>pair.analysisLabel===0).length,
      pairCounts: [matched.length]
    }, { session });
  }

  function buildRocAdvisorContext(raw, options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocRefsContext(session, options);
    const graphType=(session?.state?.controls?.graphType || raw?.graphType || rocRefs.graphType?.value || 'roc').toLowerCase();
    const positives=Number.isFinite(raw?.positives)?raw.positives:0;
    const negatives=Number.isFinite(raw?.negatives)?raw.negatives:0;
    const pairCounts=Array.isArray(raw?.pairCounts)?raw.pairCounts:[];
    const minPairs=pairCounts.length?Math.min(...pairCounts):0;
    return {
      graphType,
      positives,
      negatives,
      totalCases: positives+negatives,
      seriesCount: Number.isFinite(raw?.seriesCount)?raw.seriesCount:0,
      minPairs,
      pairCounts,
      diffMethod: session?.results?.diffMethod || session?.state?.diffMethod || state.diffMethod
    };
  }

  function ensureRocAdvisorDefaults(context, advisorState = rocAdvisorState){
    const answers=advisorState.answers || {};
    if(!answers.methodChoice){
      const allowed=context.graphType==='roc'?['delong','bootstrap']:['bootstrap','permutation'];
      answers.methodChoice=allowed.includes(context.diffMethod)?context.diffMethod:(context.graphType==='roc'?'delong':'bootstrap');
    }
    advisorState.answers=answers;
    return answers;
  }

  function buildRocAdvisorQuestions(context){
    const graphType=context.graphType || 'roc';
    const options=graphType==='roc'
      ? [
        { value:'delong', label:'DeLong analytic ROC AUC comparison' },
        { value:'bootstrap', label:'Stratified paired bootstrap (resampling-based comparison)' }
      ]
      : [
        { value:'bootstrap', label:'Stratified paired bootstrap (resampling-based comparison)' },
        { value:'permutation', label:'Paired permutation test (swap model scores within observations)' }
      ];
    const help=graphType==='roc'
      ? 'DeLong estimates ROC AUC-difference variance analytically; bootstrap estimates uncertainty by paired resampling. Neither method compensates for inadequate outcome-class samples.'
      : 'Precision–recall comparisons rely on paired resampling here; permutation swaps the two model scores within each matched observation under the null of exchangeable models.';
    return [{
      id:'methodChoice',
      prompt:'How should curve differences be estimated?',
      help,
      options
    }];
  }

  function computeRocAdvisorRecommendation(answers, context){
    const recommendation={
      ready:false,
      message:'',
      summary:'',
      rationale:[],
      warnings:[],
      diffMethod:context?.diffMethod || 'delong'
    };
    if(context.seriesCount < 2 || context.positives < 1 || context.negatives < 1 || context.minPairs < 2){
      recommendation.message='Add at least two score columns with matched observations from both outcome classes before comparing curves.';
      return recommendation;
    }
    const allowed = context.graphType==='pr' ? ['bootstrap','permutation'] : ['delong','bootstrap'];
    if(answers.methodChoice && !allowed.includes(answers.methodChoice)){
      recommendation.message='The previous method is unavailable for this curve type. Choose a supported comparison method below.';
      return recommendation;
    }
    if(!answers.methodChoice){
      recommendation.message='Answer the advisor question to receive a recommendation.';
      return recommendation;
    }
    recommendation.diffMethod=answers.methodChoice;
    if(answers.methodChoice==='delong'){
      if(Math.min(context.positives,context.negatives)<2){
        recommendation.message='DeLong variance estimation needs at least two matched observations in each outcome class.';
        return recommendation;
      }
      recommendation.rationale.push('DeLong provides a fast analytic variance estimate for ROC AUC differences.');
      if(Math.min(context.positives, context.negatives) < 40){
        recommendation.warnings.push('Small outcome classes can make DeLong variance estimates unreliable. Bootstrap is an alternative calibration, not a remedy for too few independent observations.');
      }
    }else if(answers.methodChoice==='bootstrap'){
      if(Math.min(context.positives,context.negatives)<2){
        recommendation.message='Stratified bootstrap comparison needs at least two matched observations in each outcome class. A single observation cannot supply within-class resampling variation.';
        return recommendation;
      }
      recommendation.rationale.push('The stratified paired bootstrap preserves case/control counts while resampling matched observations within each class.');
      if(Math.min(context.positives,context.negatives)<20){
        recommendation.warnings.push('Small class counts limit information. More resampling iterations reduce Monte Carlo error but do not add independent observations.');
      }
    }else if(answers.methodChoice==='permutation'){
      recommendation.rationale.push('The paired permutation test constructs a null distribution by independently swapping the two model scores within matched observations.');
      recommendation.warnings.push('Permutation tests can be computationally intensive; ensure enough shuffles for stable p-values.');
    }
    const labels={
      delong:'DeLong analytic comparison',
      bootstrap:'Bootstrap resampling comparison',
      permutation:'Permutation-based comparison'
    };
    recommendation.warnings.push('Matched subjects must be independent. These comparisons do not correct training-set optimism or clustering of repeated observations.');
    recommendation.summary=`Use ${labels[recommendation.diffMethod] || recommendation.diffMethod}.`;
    recommendation.ready=true;
    return recommendation;
  }

  function renderRocStatsAdvisor(options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const container = rocRefs.statsAdvisor || null;
    if(!container){
      return;
    }
    const settingsTitle = container.querySelector('#rocStatsSettingsTitle');
    const advisorState = getRocAdvisorState(session);
    const view = Shared.statsAdvisor.begin({ host: container, component: 'roc', tabId: session.tabId, advisor: advisorState, getAdvisor: () => getRocAdvisorState(session), isActive: () => isRocSessionActive(session) });
    const isAdvisorOwnerCurrent = view.isCurrent;
    const readCurrentContext = () => readRocAdvisorContext(session);
    const context=readCurrentContext();
    const answers=ensureRocAdvisorDefaults(context, advisorState);
    setRocAdvisorState(advisorState, session);
    container.setAttribute('data-parameter-observable', 'roc-advisor');

    container.setAttribute('data-parameter-advisor-open', String(advisorState.open === true));
    container.setAttribute('data-parameter-advisor-method-choice', String(answers.methodChoice || ''));
    const recommendation=computeRocAdvisorRecommendation(answers, context);
    container.innerHTML='';
    const wrapper=document.createElement('div');
    wrapper.className='stats-advisor';
    wrapper.dataset.open=advisorState.open?'1':'0';
    const header=document.createElement('div');
    header.className='stats-advisor__header';
    if(settingsTitle){ header.appendChild(settingsTitle); }
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.className='stats-advisor__toggle';
    toggle.dataset.advisorFocus='toggle';
    toggle.setAttribute('aria-expanded', String(!!advisorState.open));
    toggle.textContent='Help me choose';
    toggle.addEventListener('click', event => {
      runRocControlOwner(event, 'roc-stats-advisor-toggle', ownerSession => {
        if(ownerSession !== session || !isAdvisorOwnerCurrent()){ return; }
        advisorState.open=!advisorState.open;


        setRocAdvisorState(advisorState, ownerSession || session);
        persistRocTabState('roc-stats-advisor-toggle', ownerSession || session);
        renderRocStatsAdvisor({ ...options, session: ownerSession || session, refs: rocRefs });
      });
    });
    header.appendChild(toggle);
    wrapper.appendChild(header);
    const summary=document.createElement('div');
    summary.className='stats-advisor__summary';
    summary.hidden = !advisorState.open;
    if(recommendation.ready){
      const summaryLine=document.createElement('div');
      summaryLine.className='stats-advisor__summary-line';
      summaryLine.textContent=`Recommendation: ${recommendation.summary}`;
      summary.appendChild(summaryLine);
      if(Array.isArray(recommendation.rationale) && recommendation.rationale.length){
        const list=document.createElement('ul');
        list.className='stats-advisor__rationale';
        recommendation.rationale.forEach(item=>{
          const li=document.createElement('li');
          li.textContent=item;
          list.appendChild(li);
        });
        summary.appendChild(list);
      }
      if(Array.isArray(recommendation.warnings) && recommendation.warnings.length){
        const warnTitle=document.createElement('div');
        warnTitle.className='stats-advisor__warnings-title';
        warnTitle.textContent='Cautions:';
        summary.appendChild(warnTitle);
        const warnList=document.createElement('ul');
        warnList.className='stats-advisor__warnings';
        recommendation.warnings.forEach(item=>{
          const li=document.createElement('li');
          li.textContent=item;
          warnList.appendChild(li);
        });
        summary.appendChild(warnList);
      }
    }else{
      const message=document.createElement('div');
      message.textContent=recommendation.message || 'Answer the advisor question to receive a recommendation.';
      summary.appendChild(message);
    }
    wrapper.appendChild(summary);
    if(advisorState.open){
      const questionsWrap=document.createElement('div');
      questionsWrap.className='stats-advisor__questions';
      const questions=buildRocAdvisorQuestions(context);
      questions.forEach(question=>{
        const fieldset=document.createElement('fieldset');
        fieldset.className='stats-advisor__question';
        const legend=document.createElement('legend');
        legend.textContent=question.prompt;
        fieldset.appendChild(legend);
        if(question.help){
          const hint=document.createElement('p');
          hint.className='stats-advisor__hint';
          hint.textContent=question.help;
          fieldset.appendChild(hint);
        }
        (question.options||[]).forEach(option=>{
          const label=document.createElement('label');
          label.className='stats-advisor__option';
          const input=document.createElement('input');
          input.type='radio';
          input.name=`roc-advisor-${question.id}`;
          input.value=option.value;
          input.checked=answers[question.id]===option.value;
          input.addEventListener('change', event => {
            runRocControlOwner(event, 'roc-stats-advisor-answer', ownerSession => {
        if(ownerSession !== session || !isAdvisorOwnerCurrent()){ return; }
              answers[question.id]=option.value;
              advisorState.answers=answers;

              setRocAdvisorState(advisorState, ownerSession || session);
              persistRocTabState('roc-stats-advisor-answer', ownerSession || session);
              renderRocStatsAdvisor({ ...options, session: ownerSession || session, refs: rocRefs });
            });
          });
          const span=document.createElement('span');
          span.textContent=option.label;
          label.appendChild(input);
          label.appendChild(span);
          fieldset.appendChild(label);
        });
        questionsWrap.appendChild(fieldset);
      });
      wrapper.appendChild(questionsWrap);
      const actions=document.createElement('div');
      actions.className='stats-advisor__actions';
      const applyBtn=document.createElement('button');
      applyBtn.type='button';
      applyBtn.textContent='Apply recommendation';
      applyBtn.disabled=!recommendation.ready;
      applyBtn.dataset.undoIgnore='1';
      applyBtn.dataset.sessionIgnoreDirty='1';
      applyBtn.addEventListener('click', () => {
        view.apply({
          readContext:readCurrentContext, decide:computeRocAdvisorRecommendation,
          refresh:() => renderRocStatsAdvisor({ ...options, session, refs: rocRefs }),
          commit:recommendation=>commitRocScientificSettings(session,
            {diffMethod:recommendation.diffMethod},'roc-stats-advisor-apply',{recommendation})
        });
      });
      actions.appendChild(applyBtn);
      const resetBtn=document.createElement('button');
      resetBtn.type='button';
      resetBtn.className='stats-advisor__reset';
      resetBtn.textContent='Reset answers';
      resetBtn.addEventListener('click', event => {
        runRocControlOwner(event, 'roc-stats-advisor-reset', ownerSession => {
        if(ownerSession !== session || !isAdvisorOwnerCurrent()){ return; }
          advisorState.answers={};

          setRocAdvisorState(advisorState, ownerSession || session);
          persistRocTabState('roc-stats-advisor-reset', ownerSession || session);
          renderRocStatsAdvisor({ ...options, session: ownerSession || session, refs: rocRefs });
        });
      });
      actions.appendChild(resetBtn);
      wrapper.appendChild(actions);
    }
    container.appendChild(wrapper);
    view.finish(wrapper);
  }

  function renderRocIntervalControls(host, session, graphType){
    const stored = session?.state?.intervalSettings;
    const current = normalizeRocIntervalSettings(stored);
    const update = (event, patch) => runRocControlOwner(event, 'roc-interval-settings-change', owner => {
      const next = normalizeRocIntervalSettings({ ...normalizeRocIntervalSettings(owner.state.intervalSettings), ...patch });
      return commitRocScientificSettings(owner,{intervalSettings:next},'roc-interval-settings-change');
    });
    const field = (id, label, input) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'roc-stats-field';
      const caption = document.createElement('label');
      caption.className = 'stats-analysis-field-label';
      caption.textContent = label;
      caption.htmlFor = id;
      input.id = id;
      input.dataset.undoIgnore='1';
      input.dataset.sessionIgnoreDirty='1';
      wrapper.append(caption, input);
      host.appendChild(wrapper);
    };
    const level = document.createElement('input');
    level.type = 'number';
    level.min = '0.0001';
    level.max = '99.9999';
    level.step = 'any';
    level.placeholder = '1 - alpha';
    level.value = current.confidenceLevel === null ? '' : String(Number((100 * current.confidenceLevel).toPrecision(12)));
    level.title = 'Leave blank to use 1 minus the significance alpha. Otherwise enter a confidence percentage.';
    level.addEventListener('change', event => {
      if(!level.checkValidity()){
        level.reportValidity();
        level.value = current.confidenceLevel === null ? '' : String(100 * current.confidenceLevel);
        return;
      }
      update(event, { confidenceLevel: level.value === '' ? null : Number(level.value) / 100 });
    });
    field('rocConfidenceLevel', 'Confidence level (%)', level);
    if(graphType === 'roc'){
      const select = (id, label, key, choices) => {
        const control = document.createElement('select');
        for(const [value, text] of choices){
          const option = document.createElement('option');
          option.value = value;
          option.textContent = text;
          control.appendChild(option);
        }
        control.value = current[key];
        control.addEventListener('change', event => update(event, { [key]: control.value }));
        field(id, label, control);
      };
      select('rocAucVarianceMethod', 'AUC variance estimator', 'aucVarianceMethod', [
        ['delong', 'DeLong'], ['hanley-mcneil-empirical', 'Hanley–McNeil (empirical Q)']
      ]);
      select('rocAucCiMethod', 'AUC interval method', 'aucCiMethod', [['logit', 'Logit-transformed'], ['normal', 'Normal approximation']]);
      select('rocRateCiMethod', 'Diagnostic rate intervals', 'rateCiMethod', Object.entries(ROC_RATE_CI_LABELS));
    }
    if(stored === null){
      const notice = document.createElement('p');
      notice.className = 'stats-help-text';
      notice.setAttribute('role', 'status');
      notice.textContent = 'This older file has differing curve interval settings. Changing an interval control applies one common profile to all curves.';
      host.appendChild(notice);
    }
  }

  function renderStatsControls(options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    if(!refs.statsControls){
      return;
    }
    renderRocStatsAdvisor({ ...options, session });
    refs.statsControls.innerHTML = '';

    const graphType = normalizeRocRuntimeControls({
      graphType: options.graphType || refs.graphType?.value || state.controls?.graphType
    }).graphType;
    const methodOptions = graphType === 'roc'
      ? [['delong', 'DeLong'], ['bootstrap', 'Bootstrap']]
      : [['bootstrap', 'Bootstrap'], ['permutation', 'Permutation']];
    if(!methodOptions.some(opt => opt[0] === state.diffMethod)){
      state.diffMethod = methodOptions[0][0];
    }
    if(graphType === 'roc'){
      const singlePLabel = document.createElement('label');
      singlePLabel.className = 'stats-analysis-field-label';
      singlePLabel.textContent = 'Single-curve test';
      singlePLabel.htmlFor = 'rocSinglePMethod';
      singlePLabel.title = 'Optional two-sided test of AUC = 0.5. Automatic Mann–Whitney uses exact inference for eligible untied samples and tie/continuity-corrected asymptotic inference otherwise. The normal null approximation uses the untied null variance without continuity or tie corrections.';
      const singlePField = document.createElement('div');
      singlePField.className = 'roc-stats-field';
      singlePField.appendChild(singlePLabel);

      const singlePSelect = document.createElement('select');
      singlePSelect.id = 'rocSinglePMethod';
      singlePSelect.dataset.undoIgnore='1';
      singlePSelect.dataset.sessionIgnoreDirty='1';
      [
        ['off', 'Off'],
        ['auto', 'Mann–Whitney (automatic)'],
        ['exact', 'Mann–Whitney exact when eligible'],
        ['asymptotic', 'Mann–Whitney asymptotic'],
        ['normal-null', 'AUC normal null (uncorrected)']
      ].forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        option.selected = value === normalizeSingleRocPMethod(state.singleRocPMethod);
        singlePSelect.appendChild(option);
      });
      singlePSelect.addEventListener('change', event => {
        runRocControlOwner(event, 'roc-single-p-method-change', session => {
          return commitRocScientificSettings(session,
            {singleRocPMethod:normalizeSingleRocPMethod(singlePSelect.value)},'roc-single-p-method-change');
        });
      });
      singlePField.appendChild(singlePSelect);
      refs.statsControls.appendChild(singlePField);
    }

    renderRocIntervalControls(refs.statsControls, session, graphType);

    const comparisonControls = document.createElement('div');
    comparisonControls.className = 'roc-curve-comparison-controls';
    refs.statsControls.appendChild(comparisonControls);

    const curvesToCompare = document.createElement('div');
    curvesToCompare.className = 'roc-stats-field roc-curves-to-compare';
    curvesToCompare.hidden = true;
    comparisonControls.appendChild(curvesToCompare);

    state.compareLabel = document.createElement('label');
    state.compareLabel.className = 'stats-analysis-field-label';
    state.compareLabel.textContent = 'Curves to compare';
    state.compareLabel.htmlFor = 'rocCompareSelection';
    state.compareLabel.hidden = true;
    curvesToCompare.appendChild(state.compareLabel);

    state.compareSel = document.createElement('select');
    state.compareSel.id = 'rocCompareSelection';
    state.compareSel.hidden = true;
    state.compareSel.dataset.undoIgnore = '1';
    state.compareSel.dataset.sessionIgnoreDirty = '1';
    state.compareSel.addEventListener('change', event => {
      runRocControlOwner(event, 'roc-compare-change', session => {
        const input = getRocAnalysisInput(session);
        const selection = state.compareSel.value || null;
        const pair = selection ? selection.split(',').map(index => input.scores?.[Number(index)]) : null;
        const roles = normalizeRocAnalysisRoles({sourceIdentity:rocRoleIdentity(input.evidence),
          outcomeColumnId:input.columnIds?.[input.labelIndex],comparisonColumnIds:pair});
        if(!roles){ projectRocScientificControls(session); return; }
        commitRocScientificSettings(session,{compareSelection:selection},'roc-compare-change',
          {configPatch:{rocAnalysisRoles:roles}});
      });
    });
    curvesToCompare.appendChild(state.compareSel);

    const comparisonMethod = document.createElement('div');
    comparisonMethod.className = 'roc-stats-field roc-comparison-method';
    comparisonControls.appendChild(comparisonMethod);

    const diffLabel = document.createElement('label');
    diffLabel.className = 'stats-analysis-field-label';
    diffLabel.textContent = 'Comparison method';
    diffLabel.htmlFor = 'rocDiffMethod';
    comparisonMethod.appendChild(diffLabel);

    const select = document.createElement('select');
    select.id = 'rocDiffMethod';
    select.dataset.undoIgnore='1';
    select.dataset.sessionIgnoreDirty='1';
    methodOptions.forEach(([value, label]) => {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      if(value === state.diffMethod){
        opt.selected = true;
      }
      select.appendChild(opt);
    });
    select.addEventListener('change', event => {
      runRocControlOwner(event, 'roc-diff-method-change', session => {
        return commitRocScientificSettings(session,{diffMethod:select.value},'roc-diff-method-change');
      });
    });
    comparisonMethod.appendChild(select);
    if(graphType === 'roc' && state.diffMethod === 'delong'){
      const comparisonCaution = document.createElement('p');
      comparisonCaution.className = 'stats-help-text';
      comparisonCaution.textContent = 'For nested models developed and evaluated on the same sample, the DeLong significance test is not valid.';
      comparisonControls.appendChild(comparisonCaution);
    }

    if(state.diffMethod === 'bootstrap' || state.diffMethod === 'permutation'){
      const resamplingControls = document.createElement('div');
      resamplingControls.className = 'roc-resampling-controls';

      const iterationsField = document.createElement('div');
      iterationsField.className = 'roc-stats-field';
      const iterationsLabel = document.createElement('label');
      iterationsLabel.className = 'stats-analysis-field-label';
      iterationsLabel.textContent = 'Iterations';
      iterationsLabel.htmlFor = 'rocResamplingIterations';
      iterationsField.appendChild(iterationsLabel);

      const iterationsInput = document.createElement('input');
      iterationsInput.id = 'rocResamplingIterations';
      iterationsInput.dataset.undoIgnore='1';
      iterationsInput.dataset.sessionIgnoreDirty='1';
      iterationsInput.type = 'number';
      iterationsInput.min = '100';
      iterationsInput.max = '1000000';
      iterationsInput.step = '100';
      iterationsInput.value = String(state.resamplingIterations);
      iterationsInput.title = 'More iterations improve Monte Carlo resolution but increase computation time.';
      iterationsInput.addEventListener('change', event => {
        runRocControlOwner(event, 'roc-resampling-iterations-change', session => {
          return commitRocScientificSettings(session,
            {resamplingIterations:normalizeRocResamplingIterations(iterationsInput.value,ROC_RESAMPLING_DEFAULT_ITERATIONS)},
            'roc-resampling-iterations-change');
        });
      });
      iterationsField.appendChild(iterationsInput);
      resamplingControls.appendChild(iterationsField);

      const seedField = document.createElement('div');
      seedField.className = 'roc-stats-field';
      const seedLabel = document.createElement('label');
      seedLabel.className = 'stats-analysis-field-label';
      seedLabel.textContent = 'Seed';
      seedLabel.htmlFor = 'rocResamplingSeed';
      seedField.appendChild(seedLabel);

      const seedInput = document.createElement('input');
      seedInput.id = 'rocResamplingSeed';
      seedInput.dataset.undoIgnore='1';
      seedInput.dataset.sessionIgnoreDirty='1';
      seedInput.type = 'number';
      seedInput.step = '1';
      seedInput.value = String(state.resamplingSeed);
      seedInput.title = 'Fixed seed for reproducible resampling results.';
      seedInput.addEventListener('change', event => {
        runRocControlOwner(event, 'roc-resampling-seed-change', session => {
          return commitRocScientificSettings(session,
            {resamplingSeed:normalizeRocResamplingSeed(seedInput.value,ROC_RESAMPLING_DEFAULT_SEED)},'roc-resampling-seed-change');
        });
      });
      seedField.appendChild(seedInput);
      resamplingControls.appendChild(seedField);
      refs.statsControls.appendChild(resamplingControls);
    }

    bindRocStatsActionButton(session);
    syncRocStatsActionState(session, graphType);
    console.debug('Debug: ROC stats controls rendered', {graphType, diff: state.diffMethod, singleRocPMethod: state.singleRocPMethod});
  }

  function setRocStatsStatus(session, message){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!owner || !isRocSessionActive(owner)){ return false; }
    const status = getRocNodeById('rocStatsStatus', owner.tabId);
    if(!status){ return false; }
    status.textContent = String(message || '');
    return true;
  }

  function hasCurrentRocHypothesisResults(owner, { selectedSingleTest, selectedPair }){
    const signature = owner?.state?.analysisSignature;
    const matches = Shared.componentLifecycle.matchesComputedResultSignature;
    if(!matches(owner?.state?.statsPanelSignature, signature)
      || !(selectedSingleTest || selectedPair)) return false;
    let source;
    try{ source = JSON.parse(signature); }catch(_err){ return false; }
    if(!source || !Array.isArray(source.data)) return false;
    // Independent hypothesis results can survive a report-schema migration or
    // a presentation redraw. Their existence alone says nothing about whether
    // they describe the current scores and test method.
    if(selectedSingleTest){
      const inference = normalizeRocSingleCurveInference(owner.results?.singleCurveInference);
      if(!matches(inference?.signature, buildRocSingleCurveSignature(source))) return false;
    }
    if(selectedPair){
      const comparison = normalizeRocCompareResultModel(owner.results?.compareResult);
      if(!comparison || !source.compareSelection) return false;
      const { labelIndex, scoreColumns } = source.roleContext
        ? {labelIndex:0,scoreColumns:source.roleContext.scoreColumnIds.map((_,index)=>index+1)}
        : resolveRocAnalysisColumns(source.data);
      const rows = source.data.slice(1);
      const [a, b] = source.compareSelection.split(',').map(Number);
      if(!Number.isInteger(a) || !Number.isInteger(b) || a === b
        || scoreColumns[a] == null || scoreColumns[b] == null) return false;
      const labels = rows.map(row => row[labelIndex]);
      const pairs = index => buildCanonicalAnalysisPairs(labels, rows.map(row => row[scoreColumns[index]]), source);
      const expected = buildRocCompareResultSignature({ ...source,
        alpha: source.intervalPlan?.alpha ?? source.alpha, pairsA: pairs(a), pairsB: pairs(b) });
      if(!matches(comparison.signature, expected)) return false;
    }
    return true;
  }

  function syncRocStatsActionState(session = null, graphType = null){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(!owner || !isRocSessionActive(owner)){ return false; }
    const button = getRocNodeById('rocComputeStats', owner.tabId);
    if(!button){ return false; }
    const currentGraphType = normalizeRocRuntimeControls({
      graphType: graphType || refs.graphType?.value || state.controls?.graphType
    }).graphType;
    const seriesCount = getRocSeriesNamesFromHot().length;
    const selectedSingleTest = currentGraphType === 'roc' && normalizeSingleRocPMethod(state.singleRocPMethod) !== 'off';
    const selectedPair = !!String(state.compareSel?.value || state.compareSelection || '').trim();
    const hasData = seriesCount > 0;
    const pairValid = !selectedPair || seriesCount > 1;
    const current = hasCurrentRocHypothesisResults(owner, { selectedSingleTest, selectedPair });
    Shared.statsReporting.projectCalculationAction(button, {
      disabled: !hasData || !(selectedSingleTest || selectedPair) || !pairValid,
      component: 'roc', owner,
      phase: current ? 'current' : undefined
    });
    button.title = !hasData
      ? 'Add labeled score data before calculating statistics.'
      : (!(selectedSingleTest || selectedPair)
        ? 'Select a single-curve test or a curve pair to compare.'
        : (pairValid ? '' : 'Select two valid curves for comparison.'));
    if(!hasData){
      setRocStatsStatus(owner, 'Load labeled score data before calculating statistics.');
    }else if(!pairValid){
      setRocStatsStatus(owner, 'Select two valid curves to run a curve comparison.');
    }else if(!selectedSingleTest && !selectedPair){
      setRocStatsStatus(owner, 'AUC metrics are available; select a test or curve pair to enable calculation.');
    }else{
      setRocStatsStatus(owner, current
        ? 'Calculated results are current for this data and these settings.'
        : Shared.componentLifecycle.statsCalculation.invalidationMessage('roc', owner));
    }
    return true;
  }

  Shared.componentLifecycle?.statsCalculation?.register('roc', {
    buttonId: 'rocComputeStats',
    run(tabId){
      const owner = getActiveRocSessionForState();
      if(owner?.tabId !== tabId) return false;
      return requestRocStatistics(owner, false);
    }
  });

  function requestRocStatistics(current, userInitiated){
    if(!current || !isRocSessionActive(current)) return false;
    const button = getRocNodeById('rocComputeStats', current.tabId);
    Shared.statsReporting.projectCalculationAction(button, { component: 'roc', owner: current, disabled: true, phase: 'calculating' });
    setRocStatsStatus(current, 'Calculating statistics…');
    const scheduled = scheduleRocDrawForSession(current, {
      reason: 'roc-calculate-statistics',
      tabId: current.tabId || undefined,
      calculateStatistics: true,
      userInitiated,
      force: true,
      renderImpact: 'analysis'
    });
    if(!scheduled){
      setRocStatsStatus(current, 'Statistics could not be scheduled. Try again.');
      syncRocStatsActionState(current);
    }
    return !!scheduled;
  }

  function bindRocStatsActionButton(session = null){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const button = getRocNodeById('rocComputeStats', owner?.tabId || null);
    if(!button || rocStatsActionButtonsBound.has(button)){ return false; }
    button.addEventListener('click', event => {
      runRocControlOwner(event, 'roc-calculate-statistics', actionOwner => {
        if(button.disabled){ return; }
        const current = ensureRocSessionOwnershipShape(actionOwner || owner);
        if(!current || !isRocSessionActive(current)){ return; }
        requestRocStatistics(current, true);
      });
    });
    rocStatsActionButtonsBound.add(button);
    return true;
  }

  function getRocSeriesNamesFromHot(){
    const {header,scoreColumns}=getRocAnalysisInput();
    return scoreColumns.map((column, index) => String(header[column] || `Model ${index + 1}`));
  }

  function populateRocCompareOptions(seriesNames, ownerSession = null, analysisInput = null){
    if(!state.compareSel){
      return false;
    }
    const session = ensureRocSessionOwnershipShape(ownerSession || getActiveRocSessionForState());
    const names = Array.isArray(seriesNames) ? seriesNames : [];
    const previous = (analysisInput || getRocAnalysisInput(session)).compareSelection || '';
    const existingCompareResult = normalizeRocCompareResultModel(
      state.compareResultModel
      || session?.results?.compareResult
      || session?.state?.compareResult
      || null
    );
    state.compareSel.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select curves to compare';
    state.compareSel.appendChild(placeholder);
    const options = [];
    for(let i = 0; i < names.length; i += 1){
      for(let j = i + 1; j < names.length; j += 1){
        const value = `${i},${j}`;
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = `${names[i]} vs ${names[j]}`;
        state.compareSel.appendChild(opt);
        options.push(value);
      }
    }
    // A physical pair remains ordered even if its columns exchange positions.
    if(previous && !options.includes(previous)){
      const [i,j]=previous.split(',').map(Number);
      if(i!==j && names[i]!==undefined && names[j]!==undefined){
        const opt=document.createElement('option');
        opt.value=previous; opt.textContent=`${names[i]} vs ${names[j]}`;
        state.compareSel.appendChild(opt); options.push(previous);
      }
    }
    if(previous && options.includes(previous)){
      state.compareSel.value = previous;
    }else{
      state.compareSel.value = '';
    }
    const hidden = options.length === 0;
    state.compareSel.hidden = hidden;
    if(state.compareLabel){
      state.compareLabel.hidden = hidden;
      if(state.compareLabel.parentElement){
        state.compareLabel.parentElement.hidden = hidden;
      }
    }
    const hasLoadedSeries = names.length > 0;
    const nextSelection = state.compareSel.value || (hasLoadedSeries ? null : (previous || null));
    const selectionChanged = hasLoadedSeries && String(previous || '') !== String(nextSelection || '');
    state.compareSelection = nextSelection;
    const compareResult = !hasLoadedSeries
      ? existingCompareResult
      : (options.length
        && !selectionChanged
        && existingCompareResult?.compareSelection === nextSelection
        ? existingCompareResult
        : null);
    state.compareResultModel = compareResult;
    commitRocCompareStateToSession(session, {
      compareSelection: state.compareSelection,
      compareResult
    });
    updateRocOnPlotControlPresentation(names.length, refs.graphType?.value || state.controls?.graphType || 'roc');
    syncRocStatsActionState(session);
    return options.length > 0;
  }

  function ensureLabelColors(labels, session = null){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    if(owner && !isRocSessionActive(owner)){
      return;
    }
    const tabId = String(owner?.tabId || '').trim();
    const ownerTab = tabId
      ? (Shared.workspaceTabs?.resolveTab?.(tabId) || global.Main?.session?.getTabById?.(tabId) || null)
      : null;
    const schemeId = ownerTab?.type === 'roc'
      ? (ownerTab.payload?.config?.colorScheme || Shared.colorSchemes?.getDefaultSchemeId?.('roc') || 'normal')
      : (Shared.colorSchemes?.getDefaultSchemeId?.('roc') || 'normal');
    const schemePalette = Shared.colorSchemes?.resolveCategoricalPaletteForType?.('roc', {
      schemeId,
      payload: { config: { colorScheme: schemeId } }
    });
    const fallbackPalette = Array.isArray(schemePalette) && schemePalette.length
      ? schemePalette
      : DEFAULT_SCATTER_COLORS;
    const nextColors = cloneSimple(owner?.state?.labelColors || state.labelColors) || {};
    const labelSet = new Set(labels);
    labels.forEach((label, index) => {
      if(!nextColors[label]){
        nextColors[label] = fallbackPalette[index % fallbackPalette.length];
        console.debug('Debug: ROC default label color applied', { label, color: nextColors[label], schemeId });
      }
    });
    Object.keys(nextColors).forEach(key => {
      if(!labelSet.has(key)){
        console.debug('Debug: ROC label color pruned', { label: key });
        delete nextColors[key];
      }
    });
    state.labelColors = nextColors;
    if(owner?.state){
      owner.state.labelColors = cloneSimple(nextColors) || {};
      owner.updatedAt = Date.now();
    }
    console.debug('Debug: ensureLabelColors sync complete', { count: Object.keys(nextColors).length, tabId: tabId || null, schemeId });
  }

  const bindRocControlHandler = Shared.componentLifecycle.createOwnerControlBinder({
    componentKey: 'roc',
    resolveOwner: (event, meta) => getRocSessionForEvent(event, { reason: meta?.reason }, { create: false }),
    isOwnerActive: session => !!session && isRocSessionActive(session)
  });

  function applyRocExampleDefaultScheme(session, reason){
    const tabId = String(session?.tabId || '').trim();
    const activeTab = global.Main?.session?.getActiveTab?.() || null;
    if(!tabId || !isRocSessionActive(session) || String(activeTab?.id || '') !== tabId){
      return false;
    }
    const ownerTab = global.Main?.session?.getTabById?.(tabId)
      || global.Main?.session?.workspaceState?.tabs?.find(tab => String(tab?.id || '') === tabId)
      || null;
    const sourcePayload = roc.getPayload?.({ tab: ownerTab, tabId });
    const defaultPayload = sourcePayload
      ? Shared.colorSchemes?.applyDefaultToPayload?.('roc', sourcePayload)
      : null;
    if(!ownerTab || ownerTab.type !== 'roc' || !defaultPayload){
      return false;
    }
    if(!applyRocPayload(defaultPayload, {
      source: 'example-default-scheme',
      tab: ownerTab,
      tabId,
      colorSchemeOnly: true,
      skipDataLoad: true,
      skipDraw: true
    })){
      return false;
    }
    global.Main.session.commitTabPayload?.(ownerTab, defaultPayload, {
      reason: `${reason}-default-scheme`,
      origin: 'user'
    });
    Shared.colorSchemes?.refreshActiveTabVisuals?.(`${reason}-default-scheme`);
    return true;
  }

  function initExampleAndImport(){
    const loadExampleData = event => {
      runRocControlOwner(event, 'roc-example-load', session => {
      const ownerHot = session?.managers?.hot || state.hot;
      const exampleRecord = Shared.exampleDatasets?.get?.('roc');
      const example = exampleRecord?.data;
      if(!ownerHot || !Array.isArray(example)){
        console.warn('ROC example load skipped: biomedical example registry unavailable');
        return;
      }
      const overlayReason = 'example-data';
      markRocOverlayPending(overlayReason);
      ownerHot.loadData(example, {
        source: 'example-load',
        suppressSchedule: true,
        recordUndo: true,
        undoLabel: 'table:roc:example-load'
      });
      syncRocActiveDataViewFromHot(ownerHot, 'roc-example-load');
      Shared.exampleDatasets?.applyNotesState?.(notesState, exampleRecord);
      captureRocSessionStateFromActive(session, { reason: 'roc-example-load', captureStatsPanel: false });
      console.debug('Debug: ROC biomedical example loaded', { rows: example.length - 1, curves: example[0].length - 1 });
      if(!applyRocExampleDefaultScheme(session, 'roc-example-load')){
        return;
      }
      scheduleRocDrawForSession(session, { reason: 'roc-example-load', tabId: session?.tabId || undefined });
      });
    };
    refs.loadExampleBtn?.addEventListener('click', loadExampleData);

    const openImportPicker = () => {
      if(!refs.fileInput || typeof refs.fileInput.click !== 'function'){
        return false;
      }
      refs.fileInput.value = '';
      refs.fileInput.click();
      return true;
    };
    roc.__desktopCommandActions = {
      loadExampleData: () => {
        loadExampleData(null);
        return { status: 'handled' };
      },
      importData: () => openImportPicker()
        ? { status: 'sent' }
        : { status: 'skipped', reason: 'component-command-unavailable' }
    };
    bindRocControlHandler(refs.importBtn, 'click', 'import-table', openImportPicker);
    if(refs.renderButton){
      refs.renderButton.addEventListener('click', event => {
        runRocControlOwner(event, 'manual-render', session => {
        console.debug('Debug: roc manual render button');
        const overlayReason = 'manual-render';
        markRocOverlayPending(overlayReason);
        forceRocOverlay(overlayReason, { message: 'Rendering ROC/PR plot...' });
        scheduleRocDrawForSession(session, { force: true, reason: overlayReason, tabId: session?.tabId || undefined });
        });
      });
    }

    bindRocControlHandler(refs.fileInput, 'change', 'import-file', async (_event, ownerSession) => {
      const tableImport = Shared.tableImport;
      if(!tableImport || typeof tableImport.openFile !== 'function'){
        console.warn('roc import skipped: Shared.tableImport.openFile unavailable');
        return;
      }
      const importHot = state.hot || null;
      const importSession = ownerSession
        || getRocSessionForHot(importHot, { reason: 'roc-import-file' }, { create: false })
        || getActiveRocSessionForState();
      const fileName = refs.fileInput?.files?.[0]?.name || '';
      console.debug('Debug: ROC import start', {fileName}); // Debug: import start trace
      try{
        const applyRocPrismStyle = (style, meta = {}) => {
          if(!style || typeof style !== 'object') return false;
          const tabId = String(meta.tabId || importSession?.tabId || '').trim();
          const styleOwner = tabId
            ? getRocSession(tabId, { tabId, reason: 'roc-prism-style-owner' }, { create: false })
            : importSession || getActiveRocSessionForState();
          if(!styleOwner?.state) return false;
          const ownerActive = isRocSessionActive(styleOwner);
          const verifiedRoc = meta.prismMeta?.graphTypeSource === 'verified-native-roc-recomputed';
          styleOwner.state.controls = normalizeRocRuntimeControls({ ...styleOwner.state.controls,
            ...(verifiedRoc ? { graphType: 'roc' } : {}),
            ...(typeof style.legendVisible === 'boolean' ? { showLegend: style.legendVisible } : {}),
            legendShowMetrics: false });
          if(verifiedRoc){
            // The verified source projection orders the native control and patient
            // roles explicitly. Never inherit a previous ROC/PR owner's class choice.
            const [negativeClass, positiveClass] = meta.prismMeta.classLabels;
            Object.assign(styleOwner.state, { negativeClass, positiveClass, scoreDirection: 'higher' });
          }
          const prismAxisStyle = tableImport.resolvePrismAxisStyle(style);
          const axis = cloneSimple(styleOwner.state.axisSettings) || createDefaultAxisSettings();
          axis.x = { ...createDefaultAxisSettings().x, ...(axis.x || {}) };
          axis.y = { ...createDefaultAxisSettings().y, ...(axis.y || {}) };
          const percentScale = axisName => {
            const range = prismAxisStyle.ranges?.[axisName] || prismAxisStyle.autoRanges?.[axisName];
            const max = Number(range?.max);
            if(Number.isFinite(max) && max > 1.5) return 100;
            const text = `${style.xLabel || ''} ${style.yLabel || ''} ${(style.textObjects || []).map(item => item?.value || '').join(' ')}`;
            return /%/.test(text) ? 100 : 1;
          };
          const xScale = percentScale('x');
          const yScale = percentScale('y');
          axis.x.tickLabelMultiplier = xScale;
          axis.y.tickLabelMultiplier = yScale;
          if(prismAxisStyle.strokeWidth != null) axis.strokeWidth = prismAxisStyle.strokeWidth;
          if(prismAxisStyle.color) axis.color = prismAxisStyle.color;
          if(prismAxisStyle.axisTargetPx) axis.prismAxisTargetPx = prismAxisStyle.axisTargetPx;
          if(prismAxisStyle.tickLengths.x != null) axis.x.majorTickLength = prismAxisStyle.tickLengths.x;
          if(prismAxisStyle.tickLengths.y != null) axis.y.majorTickLength = prismAxisStyle.tickLengths.y;
          if(prismAxisStyle.tickIntervals.x != null) axis.x.tickInterval = prismAxisStyle.tickIntervals.x / xScale;
          if(prismAxisStyle.tickIntervals.y != null) axis.y.tickInterval = prismAxisStyle.tickIntervals.y / yScale;
          if(prismAxisStyle.showGrid != null) styleOwner.state.controls = normalizeRocRuntimeControls({ ...styleOwner.state.controls, showGrid: prismAxisStyle.showGrid });
          styleOwner.state.controls = normalizeRocRuntimeControls({
            ...styleOwner.state.controls, ...prismAxisStyle.presentationControls
          });
          for(const key of ['x', 'y']) Shared.prismSemanticProjection.projectMinorTickSettings(axis[key], prismAxisStyle.minorTicks?.[key]);
          styleOwner.state.axisSettings = axis;
          if(Object.prototype.hasOwnProperty.call(style, 'title')) styleOwner.state.titleText = String(style.title || '');
          if(Object.prototype.hasOwnProperty.call(style, 'xLabel') || Object.prototype.hasOwnProperty.call(style, 'yLabel')){
            const graphType = styleOwner.state.controls?.graphType || 'roc';
            styleOwner.state.axisTitleOverrides = normalizeRocAxisTitleOverrides({
              ...(styleOwner.state.axisTitleOverrides || {}),
              [`${graphType}.x`]: String(style.xLabel || ''),
              [`${graphType}.y`]: String(style.yLabel || '')
            });
          }
          const fontStyles = tableImport.resolvePrismFontStyles?.(style) || {};
          if(Object.keys(fontStyles).length){
            importFontStyles('roc', fontStyles, { tabId: styleOwner.tabId, prune: false, broadcast: ownerActive });
          }
          const matrix = styleOwner.managers?.hot?.getData?.() || [];
          const scoreNames = meta.prismMeta?.scoreTitles
            || (Array.isArray(matrix[0]) ? matrix[0].slice(1).filter(value => String(value || '').trim()) : []);
          const legendByIndex = new Map((Array.isArray(style.seriesLegendLabels) ? style.seriesLegendLabels : [])
            .filter(item => Number.isInteger(item?.dataSetIndex) && String(item?.label || '').trim())
            .map(item => [item.dataSetIndex, String(item.label).trim()]));
          const sourceStyles = (Array.isArray(style.seriesStyles) ? style.seriesStyles : []).map(series => ({
            ...series,
            legendLabel: series?.legendLabel || legendByIndex.get(series?.dataSetIndex) || ''
          }));
          const referenceStyles = sourceStyles.filter(series => series.role === 'reference');
          if(verifiedRoc && meta.prismMeta.referenceLineVisible === false){
            axis.referenceLine = { visible: false };
          }else if(verifiedRoc && prismAxisStyle.equationLines?.length === 1){
            const reference = prismAxisStyle.equationLines[0];
            axis.referenceLine = {
              visible: true, color: reference.lineColor, width: reference.lineWidth,
              pattern: reference.linePattern, opacity: 1 - reference.lineTransparency / 100
            };
          }else if(referenceStyles.length === 1){
            const reference = referenceStyles[0];
            axis.referenceLine = {
              color: reference.lineColor?.hex,
              width: reference.lineThickness?.cssPixels,
              opacity: reference.lineColor?.opacity
            };
          }
          const curveStyles = sourceStyles
            .filter(series => series.role !== 'reference')
            .sort((left, right) => Number(right?.dataSetIndex || 0) - Number(left?.dataSetIndex || 0));
          const normalizeLabel = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
          const nextColors = { ...(styleOwner.state.labelColors || {}) };
          const nextWidths = { ...(styleOwner.state.labelStrokeWidth || {}) };
          const nextOpacities = { ...(styleOwner.state.labelOpacity || {}) };
          scoreNames.forEach((name, index) => {
            const series = curveStyles.find(item => normalizeLabel(item?.legendLabel) === normalizeLabel(name))
              || curveStyles[index] || curveStyles[0] || sourceStyles[index] || null;
            const color = series?.lineColor?.hex || series?.symbolColor?.hex || '';
            if(color) nextColors[String(name)] = color;
            const width = Number(series?.lineThickness?.cssPixels);
            if(Number.isFinite(width) && width > 0) nextWidths[String(name)] = width;
            const opacity = Number(series?.lineColor?.opacity);
            if(Number.isFinite(opacity)) nextOpacities[String(name)] = Math.max(0, Math.min(1, opacity));
          });
          styleOwner.state.labelColors = nextColors;
          styleOwner.state.labelStrokeWidth = nextWidths;
          styleOwner.state.labelOpacity = nextOpacities;
          styleOwner.state.controls = normalizeRocRuntimeControls(styleOwner.state.controls || {});
          styleOwner.updatedAt = Date.now();
          if(ownerActive){
            applyRocSessionStateToActive(styleOwner, { syncUi: true });
            scheduleRocDrawForSession(styleOwner, { force: true, reason: 'import-prism-style', renderImpact: 'layout', tabId: styleOwner.tabId });
          }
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
          const graphType = styleOwner.state.controls?.graphType || 'roc';
          if(Object.hasOwn(style, 'title')){
            recordField('graph.title', 'config.title', String(style.title || ''), styleOwner.state.titleText);
          }
          if(Object.hasOwn(style, 'xLabel')){
            recordField('graph.axes.xLabel', `config.axisTitleOverrides.${graphType}.x`, String(style.xLabel || ''),
              styleOwner.state.axisTitleOverrides?.[`${graphType}.x`]);
          }
          if(Object.hasOwn(style, 'yLabel')){
            recordField('graph.axes.yLabel', `config.axisTitleOverrides.${graphType}.y`, String(style.yLabel || ''),
              styleOwner.state.axisTitleOverrides?.[`${graphType}.y`]);
          }
          if(prismAxisStyle.strokeWidth != null){
            recordField('graph.axes.thickness.strokeWidth', 'config.axis.strokeWidth', prismAxisStyle.strokeWidth,
              styleOwner.state.axisSettings?.strokeWidth);
          }
          if(prismAxisStyle.color){
            recordField('graph.axes.thickness.color', 'config.axis.color', prismAxisStyle.color,
              styleOwner.state.axisSettings?.color);
          }
          Object.entries(prismAxisStyle.tickLengths || {}).forEach(([axisName, value]) => {
            if(axisName === 'x' || axisName === 'y'){
              recordField(`graph.axes.tickLengths.${axisName}.lengthPx`, `config.axis.${axisName}.majorTickLength`, value,
                styleOwner.state.axisSettings?.[axisName]?.majorTickLength);
            }
          });
          if(prismAxisStyle.showGrid != null){
            recordField('graph.axes.frameGrid.gridAxes', 'config.showGrid', prismAxisStyle.showGrid,
              styleOwner.state.controls?.showGrid);
          }
          if(prismAxisStyle.showFrame != null){
            recordField('graph.axes.frameGrid.showFrame', 'config.showFrame', prismAxisStyle.showFrame,
              styleOwner.state.controls?.showFrame);
          }
          if(typeof style.legendVisible === 'boolean'){
            recordField('graph.legendVisible', 'config.showLegend', style.legendVisible,
              styleOwner.state.controls?.showLegend);
          }
          const analysisPatch = rocAnalysisImportPayloadPatch(styleOwner);
          return tableImport.createPrismImportReceipt({ ownerTabId: styleOwner.tabId, applied, unsupported, payloadPatch: { stats: analysisPatch.stats, config: {
            ...analysisPatch.config,
            title: styleOwner.state.titleText,
            axisTitleOverrides: cloneSimple(styleOwner.state.axisTitleOverrides) || {},
            labelColors: cloneSimple(nextColors) || {},
            labelStrokeWidth: cloneSimple(nextWidths) || {},
            labelOpacity: cloneSimple(nextOpacities) || {},
            fontStyles: exportFontStyles('roc', { tabId: styleOwner.tabId }) || {},
            showGrid: !!styleOwner.state.controls.showGrid,
            showFrame: !!styleOwner.state.controls.showFrame,
            showLegend: styleOwner.state.controls.showLegend !== false,
            axisPresentation2d: styleOwner.state.controls.axisPresentation2d,
            legendShowMetrics: false,
            ...(verifiedRoc ? {
              graphType: 'roc', positiveClass: styleOwner.state.positiveClass,
              negativeClass: styleOwner.state.negativeClass, scoreDirection: styleOwner.state.scoreDirection
            } : {}),
            axis: {
              strokeWidth: axis.strokeWidth,
              color: axis.color,
              prismAxisTargetPx: axis.prismAxisTargetPx,
              referenceLine: cloneSimple(axis.referenceLine),
              tickIntervalX: axis.x.tickInterval,
              tickIntervalY: axis.y.tickInterval,
              tickLabelMultiplierX: axis.x.tickLabelMultiplier,
              tickLabelMultiplierY: axis.y.tickLabelMultiplier,
              majorTickLengthX: axis.x.majorTickLength,
              majorTickLengthY: axis.y.majorTickLength,
                minorTicksX: axis.x?.minorTicks === true,
                minorTicksY: axis.y?.minorTicks === true,
                ...chartStyle.serializeMinorTickExtent(axis),
                minorTickSubdivisionsX: chartStyle.normalizeMinorTickCount(axis.x?.minorTickSubdivisions),
                minorTickSubdivisionsY: chartStyle.normalizeMinorTickCount(axis.y?.minorTickSubdivisions),
                minorTickSpacingX: chartStyle.normalizeMinorTickSpacing(axis.x?.minorTickSpacing),
                minorTickSpacingY: chartStyle.normalizeMinorTickSpacing(axis.y?.minorTickSpacing)
            }
          } } });
        };
        const result = await tableImport.openFile(refs.fileInput, {
          componentKey: 'roc',
          hot: importSession?.managers?.hot || importHot,
          minCols: ROC_DEFAULT_COLS,
          minRows: DEFAULT_ROWS,
          scheduleDraw: () => {
            if(importSession && !isRocSessionActive(importSession)){
              importSession.updatedAt = Date.now();
              return;
            }
            markRocOverlayPending('file-import');
            scheduleRocDrawForSession(importSession || getActiveRocSessionForState(), { force: true, reason: 'import-load', skipThresholdEvaluation: true, tabId: importSession?.tabId || undefined });
          },
          debugLabel: 'roc',
          onPrismStyle: applyRocPrismStyle,
          onBeforeCompleted: (importResult, meta = {}) => {
            const owner = getRocSession(meta.tabId, { tabId: meta.tabId, reason: 'roc-analysis-import' }, { create: false });
            const patch = attachRocPrismAnalyses(importResult, owner);
            if(patch && !importResult.prismStyle){
              Shared.componentLifecycle.persistOwnedUserState('roc', { tabId: owner.tabId }, {
                origin: 'import', reason: 'roc-analysis-import', payloadPatch: patch
              });
              if(isRocSessionActive(owner)) renderStatsControls({ session: owner });
            }
          },
          onOwnerInactive: (inactiveResult, meta = {}) => {
            const owner = getRocSession(meta.tabId, { tabId: meta.tabId, reason: 'roc-analysis-import' }, { create: false });
            const patch = attachRocPrismAnalyses(inactiveResult, owner);
            return patch ? { payloadPatch: patch } : null;
          },
          preparePrismSource: ({ tabId, result: importResult }) => {
            const owner = getRocSession(tabId, { tabId, reason: 'roc-analysis-source-bound' }, { create: false });
            if(!owner || !isRocSessionActive(owner)) return;
            // Rebind after canonical source registration, which changes the
            // owner's revision and may reproject its ordinary controls.
            attachRocPrismAnalyses(importResult, owner);
            const bridge = Shared.prismAnalyses.selectCalculatedNativeImportBridge(importResult, owner.state.prismAnalysisBridges, 'roc');
            if(!bridge) return;
            renderStatsControls({ session: owner });
            global.Main?.session?.persistActiveTabState?.(global.Main.session.getActiveTab(), {
              reason: 'roc-analysis-source-bound', origin: 'lifecycle',
              snapshotIntent: { captureLivePayload: true, allowSkipLivePayloadCapture: false }
            });
            if(Shared.prismAnalyses.queueNativeStatsImport(owner, bridge)){
              scheduleRocDrawForSession(owner, { reason: 'roc-native-analysis-source-bound', force: true, renderImpact: 'analysis' });
            }
          },
          onProcessed: info => {
            console.debug('Debug: ROC tableImport processed', info || {}); // Debug: processed callback
          },
          onCompleted: () => {
            if(importSession && !isRocSessionActive(importSession)){
              importSession.updatedAt = Date.now();
              return;
            }
            const renderReason = 'import-load';
            markRocOverlayPending(renderReason);
            forceRocOverlay(renderReason, { message: 'Rendering ROC/PR plot...' });
          }
        });
        console.debug('Debug: ROC import finished', {rows: result?.rows || 0, cols: result?.cols || 0}); // Debug: import finish trace
      }catch(err){
        console.error('roc import failed', err);
      }
    });
  }

  // PART: STATS
  function normalizeRocPairs(pairs){
    return (Array.isArray(pairs) ? pairs : [])
      .map((pair, index) => ({
        label: pair?.label === 1 ? 1 : (pair?.label === 0 ? 0 : null),
        score: Shared.numericMoments.observation(pair?.score),
        analysisLabel: pair?.analysisLabel === 1 ? 1 : (pair?.analysisLabel === 0 ? 0 : undefined),
        analysisScore: Number.isFinite(Number(pair?.analysisScore)) ? Number(pair.analysisScore) : Number(pair?.score),
        rawLabel: pair?.rawLabel,
        originalScore: Number.isFinite(Number(pair?.originalScore)) ? Number(pair.originalScore) : Number(pair?.score),
        observationIndex: Number.isInteger(pair?.observationIndex) ? pair.observationIndex : index
      }))
      .filter(pair => pair.label !== null && Number.isFinite(pair.score));
  }

  function buildRankedCurve(pairs, graphType = 'roc'){
    const clean = normalizeRocPairs(pairs);
    const sorted = clean.slice().sort((a, b) => (b.score - a.score) || (a.observationIndex - b.observationIndex));
    const positives = sorted.reduce((sum, pair) => sum + pair.label, 0);
    const negatives = sorted.length - positives;
    if(positives < 1 || negatives < 1){
      return { points: [], metric: NaN, positives, negatives, sorted };
    }

    let tp = 0;
    let fp = 0;
    let metric = 0;
    const points = graphType === 'roc' ? [{ x: 0, y: 0 }] : [{ x: 0, y: 1 }];
    let previous = points[0];

    for(let index = 0; index < sorted.length; ){
      const threshold = sorted[index].score;
      while(index < sorted.length && sorted[index].score === threshold){
        if(sorted[index].label === 1){ tp += 1; } else { fp += 1; }
        index += 1;
      }
      const current = graphType === 'roc'
        ? { x: fp / negatives, y: tp / positives, threshold }
        : { x: tp / positives, y: tp / (tp + fp), threshold };
      if(graphType === 'roc'){
        metric += (current.x - previous.x) * (current.y + previous.y) / 2;
      }else{
        // Average precision: step-wise precision weighted by the increase in recall.
        metric += (current.x - previous.x) * current.y;
      }
      points.push(current);
      previous = current;
    }

    return { points, metric, positives, negatives, sorted };
  }

  function computeCurveMetric(pairs, graphType){
    return buildRankedCurve(pairs, graphType).metric;
  }

  function computeSampleVariance(values){
    const clean = Array.isArray(values) ? values.map(Number).filter(Number.isFinite) : [];
    if(clean.length < 2){ return 0; }
    const mean = clean.reduce((sum, value) => sum + value, 0) / clean.length;
    return clean.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / (clean.length - 1);
  }

  function resolveRocZCritical(alpha = 0.05){
    const safeAlpha = Number.isFinite(alpha) && alpha > 0 && alpha < 1 ? alpha : 0.05;
    if(global.jStat?.normal && typeof global.jStat.normal.inv === 'function'){
      const quantile = global.jStat.normal.inv(1 - (safeAlpha / 2), 0, 1);
      if(Number.isFinite(quantile)){ return quantile; }
    }
    return 1.959963984540054;
  }

  function computeWilsonInterval(successes, total, alpha = 0.05){
    const n = Number(total);
    const x = Number(successes);
    if(!Number.isFinite(n) || !Number.isFinite(x) || n <= 0 || x < 0 || x > n){ return null; }
    const p = x / n;
    const z = resolveRocZCritical(alpha);
    const z2 = z * z;
    const denom = 1 + (z2 / n);
    const centre = (p + (z2 / (2 * n))) / denom;
    const spread = (z / denom) * Math.sqrt(((p * (1 - p)) / n) + (z2 / (4 * n * n)));
    return { low: Math.max(0, centre - spread), high: Math.min(1, centre + spread) };
  }

  // Brown, Cai & DasGupta's modified Wilson interval uses a one-sided
  // Poisson lower limit for rare successes (and its reflected upper limit
  // for rare failures). Prism uses this hybrid without continuity correction.
  function computeWilsonBrownInterval(successes, total, alpha = 0.05){
    const safeAlpha = Number.isFinite(alpha) && alpha > 0 && alpha < 1 ? alpha : 0.05;
    const interval = computeWilsonInterval(successes, total, safeAlpha);
    if(!interval) return null;
    // At either endpoint the published hybrid is the unmodified Wilson
    // interval, including for denominators of one or two observations.
    if(successes === 0 || successes === total) return interval;
    const rare = count => count === 1 || count === 2 || (count === 3 && total > 50);
    const chiSquareInv = global.jStat?.chisquare?.inv;
    if((rare(successes) || rare(total - successes)) && typeof chiSquareInv !== 'function') return null;
    const poissonLower = count => chiSquareInv(safeAlpha, 2 * count) / (2 * total);
    const low = rare(successes) ? poissonLower(successes) : interval.low;
    const high = rare(total - successes) ? 1 - poissonLower(total - successes) : interval.high;
    // Very low confidence levels can produce an empty hybrid interval.
    // Do not display inverted bounds or silently switch methods.
    return Number.isFinite(low) && Number.isFinite(high) && low >= 0 && high <= 1 && low <= high
      ? { low, high } : null;
  }

  function computeClopperPearsonInterval(successes, total, alpha = 0.05){
    const n = Number(total);
    const x = Number(successes);
    if(!Number.isFinite(n) || !Number.isFinite(x) || n <= 0 || x < 0 || x > n){ return null; }
    const z = Number.isFinite(alpha) && alpha > 0 && alpha < 1 ? alpha : 0.05;
    const betaInv = global.jStat?.beta?.inv;
    if(typeof betaInv !== 'function'){ return null; }
    const low = x === 0 ? 0 : betaInv(z / 2, x, n - x + 1);
    const high = x === n ? 1 : betaInv(1 - (z / 2), x + 1, n - x);
    if(!Number.isFinite(low) || !Number.isFinite(high)){ return null; }
    return { low: Math.max(0, low), high: Math.min(1, high) };
  }

  function computeRocAucEstimate(pairs, alpha = 0.05, options = {}){
    const clean = normalizeRocPairs(pairs);
    const positives = clean.filter(pair => pair.label === 1).map(pair => pair.score);
    const negatives = clean.filter(pair => pair.label === 0).map(pair => pair.score);
    const m = positives.length;
    const n = negatives.length;
    if(m < 1 || n < 1){ return null; }
    const positivePlacements = Array(m).fill(0), negativePlacements = Array(n).fill(0);
    const positiveTies = Array(m).fill(0), negativeTies = Array(n).fill(0);
    for(let i = 0; i < m; i++){
      for(let j = 0; j < n; j++){
        const tied = positives[i] === negatives[j];
        const placement = tied ? 0.5 : positives[i] > negatives[j] ? 1 : 0;
        positivePlacements[i] += placement;
        negativePlacements[j] += placement;
        if(tied){ positiveTies[i]++; negativeTies[j]++; }
      }
    }
    const v10 = positivePlacements.map(value => value / n);
    const v01 = negativePlacements.map(value => value / m);
    const auc = v10.reduce((sum, value) => sum + value, 0) / m;
    const varianceMethod = options?.aucVarianceMethod === 'hanley-mcneil-empirical'
      ? 'hanley-mcneil-empirical' : 'delong';
    const deLongVariance = m > 1 && n > 1
      ? Math.max(0, (computeSampleVariance(v10) / m) + (computeSampleVariance(v01) / n))
      : NaN;
    // Empirical Hanley–McNeil Q terms describe joint rankings. If all
    // three scores tie, the probability of one score ranking first is 1/3,
    // not the product of two independent half-tie placements (1/4).
    // Add this joint-tie correction to the centered placement variance.
    const squaredSum = counts => counts.reduce((sum, count) => sum + count * count, 0);
    const q1TieCorrection = squaredSum(negativeTies) / (12 * n * m * m);
    const q2TieCorrection = squaredSum(positiveTies) / (12 * m * n * n);
    const variance = varianceMethod === 'hanley-mcneil-empirical'
      ? ((m - 1) * (n - 1) * deLongVariance + auc * (1 - auc)
        + (m - 1) * q1TieCorrection + (n - 1) * q2TieCorrection) / (m * n)
      : deLongVariance;
    const se = Math.sqrt(variance);
    const zCritical = resolveRocZCritical(alpha);
    let ciLow = null;
    let ciHigh = null;
    // Scientific results must be independently computed from the observations.
    // Never substitute Prism's stored AUC uncertainty into the estimator.
    if(auc > 0 && auc < 1 && Number.isFinite(se) && se > 0 && Number.isFinite(zCritical)){
      if(options?.aucCiMethod === 'normal'){
        ciLow = Math.max(0, auc - (zCritical * se));
        ciHigh = Math.min(1, auc + (zCritical * se));
      }else{
        const logit = Math.log(auc) - Math.log1p(-auc);
        const logitSe = se / (auc * (1 - auc));
        const inverseLogit = value => value >= 0 ? 1 / (1 + Math.exp(-value)) : Math.exp(value) / (1 + Math.exp(value));
        ciLow = inverseLogit(logit - zCritical * logitSe);
        ciHigh = inverseLogit(logit + zCritical * logitSe);
      }
    }
    return {
      auc,
      variance,
      se,
      ciLow,
      ciHigh,
      ciLevel: 1 - alpha,
      method: varianceMethod === 'hanley-mcneil-empirical' ? 'Hanley–McNeil (empirical Q)' : 'DeLong',
      varianceMethod,
      ciMethod: options?.aucCiMethod === 'normal' ? 'normal' : 'logit'
    };
  }

  function rankRocScores(clean){
    const ordered = clean.slice().sort((a, b) => (a.score - b.score) || (a.observationIndex - b.observationIndex));
    const ranked = [];
    const tieSizes = [];
    for(let index = 0; index < ordered.length; ){
      let end = index + 1;
      while(end < ordered.length && ordered[end].score === ordered[index].score){ end += 1; }
      const averageRank = ((index + 1) + end) / 2;
      const tieSize = end - index;
      tieSizes.push(tieSize);
      for(let cursor = index; cursor < end; cursor += 1){ ranked.push({ ...ordered[cursor], rank: averageRank }); }
      index = end;
    }
    return { ranked, tieSizes, hasTies: tieSizes.some(size => size > 1) };
  }

  function exactMannWhitneyTwoSidedPValue(m, n, observedU){
    const total = m + n;
    const minRankSum = (m * (m + 1)) / 2;
    const maxRankSum = (m * ((2 * total) - m + 1)) / 2;
    const dp = Array.from({ length: m + 1 }, () => Array(maxRankSum + 1).fill(0n));
    dp[0][0] = 1n;
    for(let rank = 1; rank <= total; rank += 1){
      for(let chosen = Math.min(m, rank); chosen >= 1; chosen -= 1){
        for(let sum = maxRankSum; sum >= rank; sum -= 1){
          dp[chosen][sum] += dp[chosen - 1][sum - rank];
        }
      }
    }
    const observedDistance = Math.abs(observedU - ((m * n) / 2));
    let extreme = 0n;
    let combinations = 0n;
    for(let rankSum = minRankSum; rankSum <= maxRankSum; rankSum += 1){
      const count = dp[m][rankSum];
      if(count === 0n){ continue; }
      combinations += count;
      const u = rankSum - minRankSum;
      if(Math.abs(u - ((m * n) / 2)) >= observedDistance - 1e-12){ extreme += count; }
    }
    if(combinations === 0n){ return NaN; }
    return Math.min(1, Number(extreme) / Number(combinations));
  }

  function computeMannWhitneyInference(pairs, requestedMethod = 'auto'){
    const clean = normalizeRocPairs(pairs);
    const positives = clean.filter(pair => pair.label === 1);
    const negatives = clean.filter(pair => pair.label === 0);
    const m = positives.length;
    const n = negatives.length;
    if(m < 1 || n < 1){ return null; }
    const { ranked, tieSizes, hasTies } = rankRocScores(clean);
    const positiveRankSum = ranked.reduce((sum, row) => sum + (row.label === 1 ? row.rank : 0), 0);
    const u = positiveRankSum - ((m * (m + 1)) / 2);
    const auc = u / (m * n);
    const normalizedRequested = normalizeSingleRocPMethod(requestedMethod);
    if(normalizedRequested === 'normal-null'){
      // Under AUC = 1/2, Var(U) = mn(m+n+1)/12 for an untied null.
      // This ordinary option intentionally applies neither correction;
      // the result metadata and control disclose that assumption.
      const z = (u - m * n / 2) / Math.sqrt(m * n * (m + n + 1) / 12);
      return {
        auc, u, z, pValue: rocNormalTwoSidedPValue(z),
        requestedMethod: normalizedRequested, method: 'normal AUC null, no tie or continuity correction',
        exact: false, fallbackReason: null, positives: m, negatives: n, hasTies
      };
    }
    const exactEligible = !hasTies && clean.length <= ROC_EXACT_MANN_WHITNEY_MAX_TOTAL;
    const useExact = normalizedRequested === 'exact' ? exactEligible : (normalizedRequested === 'auto' && exactEligible);
    if(useExact){
      return {
        auc, u, pValue: exactMannWhitneyTwoSidedPValue(m, n, u),
        requestedMethod: normalizedRequested, method: 'exact Mann–Whitney', exact: true,
        fallbackReason: null, positives: m, negatives: n, hasTies
      };
    }
    const total = m + n;
    const tieCorrection = tieSizes.reduce((sum, size) => sum + ((size ** 3) - size), 0);
    const variance = (m * n / 12) * ((total + 1) - (tieCorrection / (total * (total - 1))));
    const mean = (m * n) / 2;
    const signedDifference = u - mean;
    const continuityAdjusted = signedDifference === 0 ? 0 : Math.sign(signedDifference) * Math.max(0, Math.abs(signedDifference) - 0.5);
    const z = variance > 0 ? continuityAdjusted / Math.sqrt(variance) : 0;
    const fallbackReason = normalizedRequested === 'exact'
      ? (hasTies ? 'Exact rank inference is unavailable with tied scores.' : `Exact rank inference is limited to at most ${ROC_EXACT_MANN_WHITNEY_MAX_TOTAL} observations.`)
      : null;
    return {
      auc, u, z, pValue: rocNormalTwoSidedPValue(z),
      requestedMethod: normalizedRequested, method: 'asymptotic Mann–Whitney with tie correction and continuity correction',
      exact: false, fallbackReason, positives: m, negatives: n, hasTies
    };
  }

  function computeSingleAucInference(pairs, alpha = 0.05, pMethod = 'auto', options = {}){
    const estimate = computeRocAucEstimate(pairs, alpha, options);
    const significance = computeMannWhitneyInference(pairs, pMethod);
    if(!estimate || !significance){ return null; }
    return {
      ...estimate,
      pValue: significance.pValue,
      pMethod: significance.method,
      pRequestedMethod: significance.requestedMethod,
      pFallbackReason: significance.fallbackReason,
      mannWhitneyU: significance.u,
      mannWhitneyZ: significance.z,
      exactPValue: significance.exact
    };
  }

  function buildRocThresholdMetricsTable(pairs, alpha = 0.05, intervalMethod = 'wilson'){
    const ranked = buildRankedCurve(pairs, 'roc');
    const sorted = ranked.sorted;
    const positives = ranked.positives;
    const negatives = ranked.negatives;
    if(!sorted.length || positives < 1 || negatives < 1){ return []; }
    const rateCiMethod = Object.hasOwn(ROC_RATE_CI_LABELS, intervalMethod) ? intervalMethod : 'wilson';
    const interval = rateCiMethod === 'clopper-pearson' ? computeClopperPearsonInterval
      : rateCiMethod === 'wilson-brown' ? computeWilsonBrownInterval : computeWilsonInterval;
    let tp = 0;
    let fp = 0;
    let tn = negatives;
    let fn = positives;
    const rows = [];
    for(let index = 0; index < sorted.length; ){
      const threshold = sorted[index].score;
      while(index < sorted.length && sorted[index].score === threshold){
        if(sorted[index].label === 1){ tp += 1; fn -= 1; } else { fp += 1; tn -= 1; }
        index += 1;
      }
      const sensitivity = tp / positives;
      const specificity = tn / negatives;
      const ppv = (tp + fp) > 0 ? tp / (tp + fp) : NaN;
      const npv = (tn + fn) > 0 ? tn / (tn + fn) : NaN;
      const accuracy = (tp + tn) / sorted.length;
      const f1 = (2 * tp + fp + fn) > 0 ? (2 * tp) / (2 * tp + fp + fn) : NaN;
      const youden = sensitivity + specificity - 1;
      const distanceToTopLeft = Math.hypot(1 - sensitivity, 1 - specificity);
      const lrPositive = specificity < 1 ? sensitivity / (1 - specificity) : Infinity;
      const lrNegative = specificity > 0 ? (1 - sensitivity) / specificity : Infinity;
      // Likelihood-ratio intervals use the log method; the Wilson interval does
      // not apply to a ratio of proportions.
      const zCritical = resolveRocZCritical(alpha);
      const logRatioInterval = (estimate, varianceTerms) => {
        if(!Number.isFinite(estimate) || !(estimate > 0) || !varianceTerms.every(term => Number.isFinite(term))){
          return null;
        }
        const variance = varianceTerms.reduce((sum, term) => sum + term, 0);
        if(!Number.isFinite(variance) || variance <= 0 || !Number.isFinite(zCritical)){
          return null;
        }
        const se = Math.sqrt(variance);
        return { low: estimate * Math.exp(-zCritical * se), high: estimate * Math.exp(zCritical * se) };
      };
      rows.push({
        threshold, tp, fp, tn, fn, sensitivity, specificity, ppv, npv, accuracy, f1, youden,
        rateCiMethod,
        distanceToTopLeft, lrPositive, lrNegative,
        sensitivityCi: interval(tp, positives, alpha),
        specificityCi: interval(tn, negatives, alpha),
        ppvCi: interval(tp, tp + fp, alpha),
        npvCi: interval(tn, tn + fn, alpha),
        accuracyCi: computeWilsonInterval(tp + tn, sorted.length, alpha),
        lrPositiveCi: logRatioInterval(lrPositive, [
          tp > 0 ? 1 / tp : NaN,
          positives > 0 ? -1 / positives : NaN,
          fp > 0 ? 1 / fp : NaN,
          negatives > 0 ? -1 / negatives : NaN
        ]),
        lrNegativeCi: logRatioInterval(lrNegative, [
          fn > 0 ? 1 / fn : NaN,
          positives > 0 ? -1 / positives : NaN,
          tn > 0 ? 1 / tn : NaN,
          negatives > 0 ? -1 / negatives : NaN
        ])
      });
    }
    return rows;
  }

  function selectYoudenThreshold(rows){
    const candidates = (Array.isArray(rows) ? rows : []).filter(row => Number.isFinite(row?.youden));
    if(!candidates.length){ return null; }
    return candidates.reduce((best, row) => {
      if(!best || row.youden > best.youden + 1e-12){ return row; }
      if(Math.abs(row.youden - best.youden) <= 1e-12){
        if(row.distanceToTopLeft < best.distanceToTopLeft - 1e-12){ return row; }
        if(Math.abs(row.distanceToTopLeft - best.distanceToTopLeft) <= 1e-12 && row.threshold > best.threshold){ return row; }
      }
      return best;
    }, null);
  }

  function selectMaximumF1Threshold(rows){
    const candidates = (Array.isArray(rows) ? rows : []).filter(row => Number.isFinite(row?.f1));
    if(!candidates.length){ return null; }
    return candidates.reduce((best, row) => {
      if(!best || row.f1 > best.f1 + 1e-12){ return row; }
      if(Math.abs(row.f1 - best.f1) <= 1e-12){
        if(row.distanceToTopLeft < best.distanceToTopLeft - 1e-12){ return row; }
        if(Math.abs(row.distanceToTopLeft - best.distanceToTopLeft) <= 1e-12 && row.threshold > best.threshold){ return row; }
      }
      return best;
    }, null);
  }

  function alignPairedCurveObservations(pairs1, pairs2){
    const left=normalizeRocPairs(pairs1),right=normalizeRocPairs(pairs2);
    const first=new Map(left.map(pair=>[pair.observationIndex,pair]));
    const second=new Map(right.map(pair=>[pair.observationIndex,pair]));
    // Repeated subject keys are ambiguous, not additional paired subjects.
    if(first.size!==left.length||second.size!==right.length) return [];
    const aligned = [];
    first.forEach((a, observationIndex) => {
      const b = second.get(observationIndex);
      if(b && a.label === b.label){ aligned.push({ observationIndex, label: a.label, score1: a.score, score2: b.score }); }
    });
    return aligned.sort((a, b) => a.observationIndex - b.observationIndex);
  }

  function percentile(sorted, probability){
    if(!sorted.length){ return NaN; }
    const index = Math.max(0, Math.min(sorted.length - 1, probability * (sorted.length - 1)));
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    if(lower === upper){ return sorted[lower]; }
    const weight = index - lower;
    return sorted[lower] * (1 - weight) + sorted[upper] * weight;
  }

  function sampleAlignedRowsWithinClasses(aligned, random){
    const positives = aligned.filter(row => row.label === 1);
    const negatives = aligned.filter(row => row.label === 0);
    if(!positives.length || !negatives.length){ return []; }
    const sampleClass = rows => Array.from({ length: rows.length }, () => rows[Math.min(rows.length - 1, Math.floor(random() * rows.length))]);
    return sampleClass(positives).concat(sampleClass(negatives));
  }

  function getRocResamplingCheckpointInterval(aligned){
    const observationCount = Math.max(1, Array.isArray(aligned) ? aligned.length : 0);
    return Math.max(1, Math.min(64, Math.floor(4096 / observationCount)));
  }

  function summarizePairedBootstrap(diffs,baseDiff,aligned,config,options){
    if(!diffs.length||!Number.isFinite(baseDiff)) return null;
    const ciLevel=Number.isFinite(Number(options?.ciLevel))&&Number(options.ciLevel)>0.5&&Number(options.ciLevel)<1?Number(options.ciLevel):0.95;
    const result={diff:baseDiff,ciLevel,seed:config.seed,iterations:config.iterations,pairedCount:aligned.length,
      positiveCount:aligned.filter(row=>row.label===1).length,negativeCount:aligned.filter(row=>row.label===0).length,method:'paired-bootstrap'};
    // Identical replicate statistics do not identify uncertainty, including
    // when both empirical classifiers separate the observed classes perfectly.
    if(diffs.every(value=>value===diffs[0])){
      return {...result,p:null,ci:null,inferenceAvailable:false,warning:'Bootstrap replicates have zero variation; comparison uncertainty is not estimable.'};
    }
    const centeredExtreme=diffs.filter(diff=>Math.abs(diff-baseDiff)>=Math.abs(baseDiff)).length;
    diffs.sort((a,b)=>a-b);
    const tail=(1-ciLevel)/2;
    return {...result,p:(centeredExtreme+1)/(diffs.length+1),ci:[percentile(diffs,tail),percentile(diffs,1-tail)],inferenceAvailable:true};
  }

  function bootstrapCurveDiff(pairs1, pairs2, graphType, options = {}){
    const aligned = alignPairedCurveObservations(pairs1, pairs2);
    const config = normalizeRocResamplingOptions(options, ['roc-bootstrap-diff', graphType, aligned]);
    if(aligned.length < 2){ return null; }
    const asPairs = (rows, key) => rows.map(row => ({ label: row.label, score: row[key], observationIndex: row.observationIndex }));
    const baseDiff = computeCurveMetric(asPairs(aligned, 'score1'), graphType) - computeCurveMetric(asPairs(aligned, 'score2'), graphType);
    const diffs = [];
    for(let iteration = 0; iteration < config.iterations; iteration += 1){
      const sample = sampleAlignedRowsWithinClasses(aligned, config.random);
      const diff = computeCurveMetric(asPairs(sample, 'score1'), graphType) - computeCurveMetric(asPairs(sample, 'score2'), graphType);
      if(Number.isFinite(diff)){ diffs.push(diff); }
    }
    return summarizePairedBootstrap(diffs,baseDiff,aligned,config,options);
  }

  async function bootstrapCurveDiffCooperative(pairs1, pairs2, graphType, options, checkpoint){
    const aligned = alignPairedCurveObservations(pairs1, pairs2);
    const config = normalizeRocResamplingOptions(options, ['roc-bootstrap-diff', graphType, aligned]);
    if(aligned.length < 2){ return null; }
    const asPairs = (rows, key) => rows.map(row => ({ label: row.label, score: row[key], observationIndex: row.observationIndex }));
    const baseDiff = computeCurveMetric(asPairs(aligned, 'score1'), graphType) - computeCurveMetric(asPairs(aligned, 'score2'), graphType);
    const diffs = [];
    const checkpointInterval = getRocResamplingCheckpointInterval(aligned);
    for(let iteration = 0; iteration < config.iterations; iteration += 1){
      const sample = sampleAlignedRowsWithinClasses(aligned, config.random);
      const diff = computeCurveMetric(asPairs(sample, 'score1'), graphType) - computeCurveMetric(asPairs(sample, 'score2'), graphType);
      if(Number.isFinite(diff)){ diffs.push(diff); }
      if((iteration + 1) % checkpointInterval === 0 || iteration === config.iterations - 1){
        if(!(await checkpoint())){ return null; }
      }
    }
    return summarizePairedBootstrap(diffs,baseDiff,aligned,config,options);
  }

  function permutationCurveDiff(pairs1, pairs2, graphType, options = {}){
    const aligned = alignPairedCurveObservations(pairs1, pairs2);
    const config = normalizeRocResamplingOptions(options, ['roc-permutation-diff', graphType, aligned]);
    if(aligned.length < 2){ return null; }
    const asPairs = (rows, key) => rows.map(row => ({ label:row.label, score:row[key], observationIndex:row.observationIndex }));
    const baseDiff = computeCurveMetric(asPairs(aligned,'score1'),graphType)-computeCurveMetric(asPairs(aligned,'score2'),graphType);
    let count=0;
    for(let iteration=0; iteration<config.iterations; iteration+=1){
      const permuted=aligned.map(row => config.random()<0.5 ? row : { ...row, score1:row.score2, score2:row.score1 });
      const diff=computeCurveMetric(asPairs(permuted,'score1'),graphType)-computeCurveMetric(asPairs(permuted,'score2'),graphType);
      if(Math.abs(diff)>=Math.abs(baseDiff)-1e-15){ count+=1; }
    }
    return { p:(count+1)/(config.iterations+1), diff:baseDiff, seed:config.seed, iterations:config.iterations, pairedCount:aligned.length, method:'paired-permutation' };
  }

  async function permutationCurveDiffCooperative(pairs1, pairs2, graphType, options, checkpoint){
    const aligned = alignPairedCurveObservations(pairs1, pairs2);
    const config = normalizeRocResamplingOptions(options, ['roc-permutation-diff', graphType, aligned]);
    if(aligned.length < 2){ return null; }
    const asPairs = (rows, key) => rows.map(row => ({ label:row.label, score:row[key], observationIndex:row.observationIndex }));
    const baseDiff=computeCurveMetric(asPairs(aligned,'score1'),graphType)-computeCurveMetric(asPairs(aligned,'score2'),graphType);
    const checkpointInterval = getRocResamplingCheckpointInterval(aligned);
    let count=0;
    for(let iteration=0; iteration<config.iterations; iteration+=1){
      const permuted=aligned.map(row => config.random()<0.5 ? row : { ...row, score1:row.score2, score2:row.score1 });
      const diff=computeCurveMetric(asPairs(permuted,'score1'),graphType)-computeCurveMetric(asPairs(permuted,'score2'),graphType);
      if(Math.abs(diff)>=Math.abs(baseDiff)-1e-15){ count+=1; }
      if((iteration + 1) % checkpointInterval === 0 || iteration === config.iterations - 1){
        if(!(await checkpoint())){ return null; }
      }
    }
    return { p:(count+1)/(config.iterations+1), diff:baseDiff, seed:config.seed, iterations:config.iterations, pairedCount:aligned.length, method:'paired-permutation' };
  }

  function delongCurveDiff(pairs1, pairs2, alpha = 0.05){
    const aligned = alignPairedCurveObservations(pairs1, pairs2);
    const positives = aligned.filter(row => row.label === 1);
    const negatives = aligned.filter(row => row.label === 0);
    const m = positives.length;
    const n = negatives.length;
    if(m < 2 || n < 2){ return null; }
    const kernel = (positive, negative) => positive > negative ? 1 : (positive === negative ? 0.5 : 0);
    const calcPlacements = scoreKey => {
      const v10 = positives.map(pos => negatives.reduce((sum, neg) => sum + kernel(pos[scoreKey], neg[scoreKey]), 0) / n);
      const v01 = negatives.map(neg => positives.reduce((sum, pos) => sum + kernel(pos[scoreKey], neg[scoreKey]), 0) / m);
      return { v10, v01, auc:v10.reduce((sum,value)=>sum+value,0)/m };
    };
    const first=calcPlacements('score1');
    const second=calcPlacements('score2');
    // Variance of the paired placement DIFFERENCES, rather than subtracting
    // nearly equal variances/covariances. This is the same DeLong contrast.
    const placementVariance=(a,b)=>{
      const differences=a.map((value,i)=>value-b[i]);
      return Shared.numericMoments.variance(Shared.numericMoments.collect(differences));
    };
    const variance=placementVariance(first.v10,second.v10)/m+
      placementVariance(first.v01,second.v01)/n;
    const se=Math.sqrt(variance),diff=first.auc-second.auc;
    const base={diff,se,ciLevel:1-alpha,pairedCount:aligned.length,
      positiveCount:m,negativeCount:n,method:'DeLong'};
    if(!(se>0)||!Number.isFinite(se)){
      return {...base,inferenceAvailable:false,p:null,z:null,ci:null,
        warning:'Estimated DeLong contrast variance is zero or undefined; the normal approximation cannot establish uncertainty.'};
    }
    const z=diff/se,p=rocNormalTwoSidedPValue(z),critical=resolveRocZCritical(alpha);
    return {...base,inferenceAvailable:true,p,z,ci:[diff-critical*se,diff+critical*se]};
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

  function formatPValue(value, options = {}){
    const formatter = Shared.pValueFormatter?.format
      || Shared.formatters?.formatPValue
      || Shared.formatPValue;
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const scientific = Shared.statsReporting?.getPValueFormatScientific?.({
      target: rocRefs.statsResults || null,
      tabId: session?.tabId || normalizeRocSessionTabId(options.tabId || null, { tabId: options.tabId || null }) || null
    }) === true;
    if(Shared.statsReporting?.formatPValueNumber){
      return Shared.statsReporting.formatPValueNumber(value, { scientific });
    }
    if(typeof formatter === 'function'){
      return formatter(value, {
        scientific,
        forceScientific: scientific,
        displayFloor: options.displayFloor === true
      });
    }
    const numeric = toNumericPValue(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 1
      ? String(numeric)
      : 'n/a';
  }

  function getRocStatsInferenceTabId(options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || null);
    return session?.tabId
      || normalizeRocSessionTabId(options.tabId || null, { tabId: options.tabId || null })
      || getRocProjectionTabId()
      || getActiveRocSessionForState()?.tabId
      || null;
  }

  function getRocStatsAlpha(options = {}){
    const alpha = Number(Shared.statsInference?.getAlpha?.({ tabId:getRocStatsInferenceTabId(options) }));
    return Number.isFinite(alpha) && alpha > 0 && alpha < 1
      ? alpha
      : (Shared.statsInference?.DEFAULT_ALPHA || 0.05);
  }

  function createRocInferenceSpec(options = {}){
    if(typeof Shared.statsInference?.createDecisionSpec === 'function'){
      return Shared.statsInference.createDecisionSpec({
        tabId:getRocStatsInferenceTabId(options), criterion:'alpha', method:'none', valueKind:'raw-p'
      });
    }
    return { criterion:'alpha', level:getRocStatsAlpha(options), method:'none', valueKind:'raw-p' };
  }

  function rocInferencePValue(value, options = {}){
    const numeric = toNumericPValue(value);
    const fallback = isValidPValue(numeric) ? String(formatPValue(numeric, options)) : '—';
    const spec = createRocInferenceSpec(options);
    if(typeof Shared.statsReporting?.pValue === 'function'){
      return Shared.statsReporting.pValue(numeric, { fallback, inference:spec });
    }
    return { type:'pValue', value:numeric, fallback, __statsInference:spec };
  }

  function ensureRocStatsInferenceControls(){
    const host = getRocNodeById('rocStatsInferenceControls');
    if(!host || typeof Shared.statsInference?.mountControls !== 'function'){
      return null;
    }
    return Shared.statsInference.mountControls(host, {
      tabId: () => getRocStatsInferenceTabId(),
      includeOverall: true,
      includeComparisons: false,
      method: 'none',
      source: 'roc-stats-inference',
      commit: ({next,tabId,reason}) => {
        const session = getActiveRocSessionForState();
        if(session?.tabId!==tabId || !isRocSessionActive(session)) return false;
        return commitRocScientificSettings(session,{},reason,{inference:next});
      }
    });
  }

  function formatRocPExpression(value, options = {}){
    const reporting = Shared.statsReporting;
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    if(reporting && typeof reporting.formatPValueExpression === 'function'){
      return reporting.formatPValueExpression(value, {
        label: 'p',
        displayFloor: options.displayFloor === true,
        target: rocRefs.statsResults || null,
        tabId: getRocStatsInferenceTabId({ ...options, session })
      });
    }
    const display = String(formatPValue(value, { ...options, session, displayFloor: options.displayFloor === true }));
    const match = /^(<=|>=|≤|≥|<|>)\s*(.*)$/.exec(display);
    return match ? `p ${match[1]} ${match[2]}` : `p = ${display}`;
  }

  function buildRocOnPlotPresentation({ seriesCount = 0, graphType = 'roc', stats = [], compareResultModel = null, session = null, refs: ownerRefs = null } = {}){
    const count = Math.max(0, Math.trunc(Number(seriesCount) || 0));
    const normalizedGraphType = String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
    const singleCurve = count === 1;
    const presentation = {
      mode: singleCurve ? 'stats' : 'comparison',
      label: 'Stats on plot',
      lines: []
    };
    if(singleCurve){
      const stat = Array.isArray(stats) ? stats[0] : stats;
      if(!stat || typeof stat !== 'object'){
        return presentation;
      }
      if(normalizedGraphType === 'roc'){
        const auc = stat.auc;
        if(auc !== null && auc !== undefined && Number.isFinite(Number(auc))){
          const parts = [`AUC = ${formatRocDecimal(Number(auc), 3)}`];
          const pValue = toNumericPValue(stat.pVal);
          if(isValidPValue(pValue)){
            parts.push(formatRocPExpression(pValue, { session, refs: ownerRefs, displayFloor: true }));
          }
          presentation.lines.push(parts.join('; '));
        }
      }else{
        const averagePrecision = stat.avgPrecision ?? stat.auc;
        if(averagePrecision !== null && averagePrecision !== undefined && Number.isFinite(Number(averagePrecision))){
          presentation.lines.push(`AP = ${formatRocDecimal(Number(averagePrecision), 3)}`);
        }
      }
      return presentation;
    }
    if(count >= 2 && compareResultModel?.displayText){
      presentation.lines.push(String(compareResultModel.displayText));
    }
    return presentation;
  }

  function updateRocOnPlotControlPresentation(seriesCount, graphType = refs.graphType?.value || state.controls?.graphType || 'roc'){
    const presentation = buildRocOnPlotPresentation({ seriesCount, graphType });
    if(refs.showComparisonOnPlotLabel){
      refs.showComparisonOnPlotLabel.textContent = presentation.label;
    }
    return presentation;
  }

  function rocNormalTwoSidedPValue(z){
    const numericZ = Number(z);
    if(Number.isNaN(numericZ)){ return NaN; }
    if(!Number.isFinite(numericZ)){ return 0; }
    const helper = Shared.stats?.normalTwoSidedPValue;
    if(typeof helper === 'function'){
      const value = toNumericPValue(helper(numericZ));
      if(isValidPValue(value)){ return value; }
    }
    const cdf = global.jStat?.normal?.cdf;
    if(typeof cdf === 'function'){
      const value = toNumericPValue(2 * (1 - cdf(Math.abs(numericZ), 0, 1)));
      return isValidPValue(value) ? value : NaN;
    }
    // Abramowitz-Stegun approximation of the standard-normal survival function.
    const x = Math.abs(numericZ);
    const t = 1 / (1 + (0.2316419 * x));
    const density = Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);
    const upperTail = density * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return Math.max(0, Math.min(1, 2 * upperTail));
  }

  // PART: DRAW
  function formatRocDecimal(value, digits){
    if(value === Infinity){
      return 'Inf';
    }
    if(value === -Infinity){
      return '-Inf';
    }
    if(!Number.isFinite(value)){
      return '—';
    }
    const places=Number.isFinite(digits)?digits:3;
    return Number(value).toFixed(places);
  }

  function formatRocPercent(value, digits){
    if(!Number.isFinite(value)){
      return '—';
    }
    const places=Number.isFinite(digits)?digits:1;
    return `${(value*100).toFixed(places)}%`;
  }

  function formatRocInterval(interval, formatter){
    if(!interval || !Number.isFinite(interval.low) || !Number.isFinite(interval.high)){
      return '—';
    }
    const formatValue = typeof formatter === 'function'
      ? formatter
      : (value => formatRocDecimal(value, 3));
    return `${formatValue(interval.low)} to ${formatValue(interval.high)}`;
  }

  function formatRocAucInterval(stat){
    if(getRocAucCiWarning(stat)){
      return 'Unavailable (complete separation; uncertainty remains)';
    }
    const interval = Number.isFinite(stat.aucCiLow) && Number.isFinite(stat.aucCiHigh)
      ? { low: stat.aucCiLow, high: stat.aucCiHigh }
      : null;
    return formatRocInterval(interval, value => formatRocDecimal(value, 3));
  }

  function formatRocRatioWithInterval(value, interval){
    if(!Number.isFinite(value)){
      return value === Infinity ? '∞' : '—';
    }
    const point = formatRocDecimal(value, 3);
    return interval ? `${point} (${formatRocInterval(interval)})` : point;
  }

  function renderRocAucWarnings(stats, graphType, options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults){ return; }
    const warnings = [
      { title: 'Check classification setup', className: 'roc-auc-direction-warning', messages: [getRocAucDirectionWarning(stats, graphType)].filter(Boolean) },
      { title: 'AUC confidence interval limitation', className: 'roc-auc-ci-warning', messages: getRocAucCiWarnings(stats, graphType) }
    ];
    const fragment = document.createDocumentFragment();
    for(const warning of warnings){
      if(!warning.messages.length){ continue; }
      const banner = document.createElement('div');
      banner.className = warning.className;
      banner.setAttribute('role', 'alert');
      banner.setAttribute('aria-live', 'polite');
      const title = document.createElement('strong');
      title.textContent = warning.title;
      banner.appendChild(title);
      for(const text of warning.messages){
        const message = document.createElement('span');
        message.textContent = text;
        banner.appendChild(message);
      }
      fragment.appendChild(banner);
    }
    statsResults.insertBefore(fragment, statsResults.firstChild || null);
  }

  function isRocStatsPublicationCurrent(session, graphType, options = {}){
    const normalizedGraphType = String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
    const ownerGraphType = normalizeRocRuntimeControls(session?.state?.controls || state.controls || {}).graphType;
    const requestedGeneration = Number(options.drawGeneration);
    const currentGeneration = Number(getRocDrawRuntime(session).generation || 0);
    return !((session?.tabId && ownerGraphType !== normalizedGraphType)
      || (Number.isFinite(requestedGeneration) && requestedGeneration > 0 && requestedGeneration !== currentGeneration));
  }

  function renderRocStatsSummary(stats, graphType, options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const normalizedGraphType = String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
    if(!isRocStatsPublicationCurrent(session, normalizedGraphType, options)){
      return false;
    }
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const ciPercent = getRocConfidencePercent(stats, { session });
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults){
      return false;
    }
    const publishPanel = () => {
      Shared.statsReporting?.markPanelCurrent?.(statsResults);
      Shared.statsReporting?.enhancePanelNow?.(statsResults, 'roc-stats-summary-publication');
    };
    clearRocStatsReportHost({ ...options, session, refs: rocRefs });
    statsResults.innerHTML='';
    if(!Array.isArray(stats) || !stats.length){
      const message=document.createElement('div');
      message.className='stats-table-lead';
      message.textContent='Add at least one labeled score column to view summary statistics.';
      statsResults.appendChild(message);
      const emptyModel = createDefaultRocStatsPanelModel({ resultsModel: null, reportModel: null });
      if(session){
        session.state.statsPanelModel = emptyModel;
        session.results = createDefaultRocResultsState({
          statsPanelModel: emptyModel,
          compareSelection: session.results?.compareSelection || session.state.compareSelection || null,
          diffMethod: session.results?.diffMethod || session.state.diffMethod || 'delong',
          compareResult: session.results?.compareResult || session.state.compareResult || null,
          singleCurveInference: session.results?.singleCurveInference
        });
        session.updatedAt = Date.now();
        if(isRocSessionActive(session)){
          state.statsPanelModel = emptyModel;
        }
      }else{
        state.statsPanelModel = emptyModel;
      }
      publishPanel();
      return true;
    }
    const hasStatsTable=Shared.statsTable && typeof Shared.statsTable.render==='function';
    const summaryColumns=[
      { key:'series', label:'Series', align:'left' },
      { key:'auc', label:graphType==='roc'?'AUC':'Average precision', align:'right' }
    ];
    if(graphType==='pr'){
      summaryColumns.push(
        { key:'threshold', label:'Maximum-F1 threshold', align:'right' },
        { key:'cutoffRule', label:'Cutoff rule', align:'left' },
        { key:'accuracy', label:'Accuracy', align:'right' },
        { key:'precision', label:'Precision', align:'right' },
        { key:'recall', label:'Recall', align:'right' },
        { key:'f1', label:'F1 score', align:'right' }
      );
    }
    const rows=stats.map(stat=>({
      series:stat.name,
      auc:formatRocDecimal(stat.auc,3),
      aucSe:graphType==='roc' ? formatRocDecimal(stat.aucSe,4) : undefined,
      aucCi:graphType==='roc' ? formatRocAucInterval(stat) : undefined,
      p:graphType==='roc' && isValidPValue(stat.pVal) ? formatPValue(stat.pVal, { ...options, session, refs: rocRefs }) : undefined,
      pCell:graphType==='roc' ? (isValidPValue(stat.pVal) ? rocInferencePValue(stat.pVal, { ...options, session, refs: rocRefs }) : 'Not calculated') : undefined,
      pMethod:graphType==='roc' ? (stat.pMethod || 'Not calculated') : undefined,
      threshold:Number.isFinite(stat.thr)?stat.thr.toFixed(3):'—',
      cutoffRule:stat.cutoffRule || '—',
      sensitivity:graphType==='roc' ? formatRocPercent(stat.recall) : undefined,
      specificity:graphType==='roc' ? formatRocPercent(stat.specificity) : undefined,
      ppv:graphType==='roc' ? formatRocPercent(stat.precision) : undefined,
      npv:graphType==='roc' ? formatRocPercent(stat.npv) : undefined,
      lrPositive:graphType==='roc' ? formatRocRatioWithInterval(stat.lrPositive, stat.lrPositiveCi) : undefined,
      lrNegative:graphType==='roc' ? formatRocRatioWithInterval(stat.lrNegative, stat.lrNegativeCi) : undefined,
      accuracy:`${formatRocPercent(stat.accuracy)} (${formatRocInterval(stat.accuracyCi, value => formatRocPercent(value))})`,
      accuracyCiText:formatRocInterval(stat.accuracyCi, value => formatRocPercent(value)),
      precision:graphType==='pr' ? formatRocPercent(stat.precision) : undefined,
      recall:graphType==='pr' ? formatRocPercent(stat.recall) : undefined,
      f1:formatRocPercent(stat.f1)
    }));
    const footnotes=[
      graphType==='roc'
        ? 'AUC is tie-aware.'
        : 'Average precision is computed as step-wise precision weighted by each increase in recall.',
      graphType==='roc'
        ? `The reported cutoff maximizes the Youden index (sensitivity + specificity − 1); ties are resolved by proximity to the top-left ROC corner, then by the ${stats[0]?.scoreDirection === 'lower' ? 'lower' : 'higher'} original-score threshold.`
        : 'The reported cutoff maximizes the F1 score; this criterion depends on class prevalence and does not use true negatives.'
    ];
    const setup = stats[0] || {};
    footnotes.push(
      `Positive class: ${formatRocClassValue(setup.positiveClass)}. Negative class: ${formatRocClassValue(setup.negativeClass)}. Score direction: ${setup.scoreDirection === 'lower' ? 'Lower values indicate positive' : 'Higher values indicate positive'}.`
    );
    const directionWarning = getRocAucDirectionWarning(stats, graphType);
    if(directionWarning){
      footnotes.push(directionWarning);
    }
    const hasSingleCurveInference = graphType === 'roc' && stats.some(stat => isValidPValue(stat.pVal));
    const pMethods = Array.from(new Set(stats.map(stat => stat.pMethod).filter(Boolean)));
    const fallbacks = Array.from(new Set(stats.map(stat => stat.pFallbackReason).filter(Boolean)));
    const summaryModels = graphType === 'roc'
      ? [
          {
            caption:'ROC discrimination',
            section:'summary',
            columns:[
              { key:'series', label:'Series', align:'left' },
              { key:'auc', label:'AUC', align:'right' },
              { key:'aucSe', label:'AUC SE', align:'right' },
              { key:'aucCi', label:`AUC ${ciPercent}% CI`, align:'right' },
              ...(hasSingleCurveInference ? [
                { key:'pCell', label:'p (AUC = 0.5)', align:'right' },
                { key:'pMethod', label:'Test method', align:'left' }
              ] : [])
            ],
            rows,
            footnotes:[
              `AUC is tie-aware; ${describeRocAucIntervals(stats, ciPercent)}.`,
              ...(hasSingleCurveInference ? [`Single-curve p-values test AUC = 0.5${pMethods.length ? `; method(s): ${pMethods.join('; ')}` : ''}.`] : []),
              ...fallbacks.map(reason => `Exact-test fallback: ${reason}`),
              ...getRocAucCiWarnings(stats, graphType)
            ],
            options:{ fileName:'roc-discrimination', contextLabel:'roc-discrimination' }
          },
          {
            caption:'Selected operating point (Youden cutoff)',
            section:'estimates',
            columns:[
              { key:'series', label:'Series', align:'left' },
              { key:'cutoffRule', label:'Selected cutoff', align:'left' },
              { key:'sensitivity', label:'Sensitivity', align:'right' },
              { key:'specificity', label:'Specificity', align:'right' }
            ],
            rows,
            footnotes:[
              'Cutoffs maximize Youden’s J; ties are resolved by proximity to the top-left ROC corner, then by the original score threshold.',
              `Positive class: ${formatRocClassValue(setup.positiveClass)}; negative class: ${formatRocClassValue(setup.negativeClass)}. ${setup.scoreDirection === 'lower' ? 'Lower' : 'Higher'} scores indicate positive.`,
              `Full cutoff tables include ${describeRocRateIntervals(stats, ciPercent)}, and log-method intervals for LR+ and LR−. The cutoff and its metrics are apparent estimates selected and evaluated on this same sample; their intervals are therefore optimistic.`
            ],
            options:{ fileName:'roc-operating-point', contextLabel:'roc-operating-point' }
          },
          {
            caption:'Classification metrics at the selected cutoff',
            section:'estimates',
            columns:[
              { key:'series', label:'Series', align:'left' },
              { key:'ppv', label:'PPV', align:'right' },
              { key:'npv', label:'NPV', align:'right' },      { key:'lrPositive', label:`LR+ (${ciPercent}% CI)`, align:'right' },
      { key:'lrNegative', label:`LR− (${ciPercent}% CI)`, align:'right' },
      { key:'accuracy', label:`Accuracy (${ciPercent}% CI)`, align:'right' },
      { key:'f1', label:'F1 score', align:'right' }
            ],
            rows,
            footnotes:['Values use the selected Youden cutoff shown above.', `${describeRocRateIntervals(stats, ciPercent)}; likelihood-ratio intervals use the log method and are unavailable when a cell of the 2×2 table is empty.`],
            options:{ fileName:'roc-classification-metrics', contextLabel:'roc-classification-metrics' }
          }
        ]
      : [{
          caption:'Precision–Recall metrics',
          section:'summary',
          columns:summaryColumns,
          rows,
          footnotes,
          options:{ fileName:'pr-statistics', contextLabel:'pr-stats-summary' }
        }];
    const thresholdTableColumns = [
      { key:'threshold', label:'Threshold', align:'right' },
      { key:'sensitivity', label:`Sensitivity (${ciPercent}% CI)`, align:'right' },
      { key:'specificity', label:`Specificity (${ciPercent}% CI)`, align:'right' },
      { key:'ppv', label:`PPV (${ciPercent}% CI)`, align:'right' },
      { key:'npv', label:`NPV (${ciPercent}% CI)`, align:'right' },
      { key:'lrPositive', label:`LR+ (${ciPercent}% CI)`, align:'right' },
      { key:'lrNegative', label:`LR− (${ciPercent}% CI)`, align:'right' },
      { key:'accuracy', label:`Accuracy (${ciPercent}% CI)`, align:'right' }
    ];
    const buildThresholdRows = thresholdRows => thresholdRows.map(row => ({
      threshold: formatRocDecimal(row.threshold, 3),
      sensitivity: `${formatRocPercent(row.sensitivity)} (${formatRocInterval(row.sensitivityCi, value => formatRocPercent(value))})`,
      specificity: `${formatRocPercent(row.specificity)} (${formatRocInterval(row.specificityCi, value => formatRocPercent(value))})`,
      ppv: `${formatRocPercent(row.ppv)} (${formatRocInterval(row.ppvCi, value => formatRocPercent(value))})`,
      npv: `${formatRocPercent(row.npv)} (${formatRocInterval(row.npvCi, value => formatRocPercent(value))})`,
      lrPositive: formatRocRatioWithInterval(row.lrPositive, row.lrPositiveCi),
      lrNegative: formatRocRatioWithInterval(row.lrNegative, row.lrNegativeCi),
      accuracy: `${formatRocPercent(row.accuracy)} (${formatRocInterval(row.accuracyCi, value => formatRocPercent(value))})`
    }));
    const appendThresholdTables = useSharedTable => {
      if(graphType !== 'roc'){
        return;
      }
      stats.forEach(stat => {
        const thresholdRows = Array.isArray(stat.thresholdRows) ? stat.thresholdRows : [];
        if(!thresholdRows.length){
          return;
        }
        const thresholdModel = {
          caption: `${stat.name}: cutoff-by-cutoff metrics`,
          section: 'supplementary',
          columns: thresholdTableColumns,
          rows: buildThresholdRows(thresholdRows),
          footnotes: [`Rows reflect score cutoffs applied as Score ${stat.cutoffOperator || '≥'} threshold.`],
          options: {
            fileName: `${String(stat.name || 'roc').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase()}-threshold-metrics`,
            contextLabel: 'roc-threshold-metrics'
          }
        };
        const disclosure = document.createElement('details');
        disclosure.className = 'roc-threshold-disclosure';
        const summary = document.createElement('summary');
        summary.textContent = `${stat.name}: all ${thresholdRows.length} cutoff rows`;
        disclosure.appendChild(summary);
        const content = document.createElement('div');
        content.className = 'roc-threshold-disclosure__content';
        disclosure.appendChild(content);
        statsResults.appendChild(disclosure);
        if(useSharedTable){
          Shared.statsTable.render({ target: content, ...thresholdModel });
          return;
        }
        const table=document.createElement('table');
        table.className='stats-table stats-table--fallback';
        const head = table.createTHead().insertRow();
        thresholdModel.columns.forEach(column => {
          const cell = document.createElement('th');
          cell.textContent = column.label;
          head.appendChild(cell);
        });
        const body = table.createTBody();
        thresholdModel.rows.forEach(row => {
          const tableRow = body.insertRow();
          thresholdModel.columns.forEach(column => {
            const cell = tableRow.insertCell();
            chartStyle.setHtmlMathText(cell, String(row[column.key] ?? ''));
          });
        });
        const note = document.createElement('p');
        note.className = 'stats-table-footnotes';
        chartStyle.setHtmlMathText(note, thresholdModel.footnotes[0]);
        content.append(table, note);
      });
    };
    if(hasStatsTable){
      summaryModels.forEach((model, index) => {
        Shared.statsTable.render({
          target:statsResults,
          ...model,
          append:index > 0,
          options:{ ...model.options, append:index > 0 }
        });
      });
      appendThresholdTables(true);
      renderRocAucWarnings(stats, graphType, { ...options, session, refs: rocRefs });
      publishPanel();
      console.debug('Debug: roc stats rendered via Shared.statsTable',{ graphType, rowCount:rows.length });
      return true;
    }
    summaryModels.forEach(model => {
      const card=document.createElement('section');
      card.className='stats-table-card';
      card.dataset.statsSection=model.section || 'summary';
      const caption=document.createElement('h3');
      caption.className='stats-table-caption';
      caption.textContent=model.caption;
      card.appendChild(caption);
      const viewport=document.createElement('div');
      viewport.className='stats-table-viewport';
      const table=document.createElement('table');
      table.className='stats-table stats-table--fallback';
      const head=table.createTHead().insertRow();
      model.columns.forEach(column=>{
        const cell=document.createElement('th');
        cell.textContent=column.label;
        head.appendChild(cell);
      });
      const body=table.createTBody();
      model.rows.forEach(row=>{
        const tableRow=body.insertRow();
        model.columns.forEach(column=>{
          const cell=tableRow.insertCell();
          const value=row[column.key];
          chartStyle.setHtmlMathText(cell, value && typeof value==='object' && value.type==='pValue'
            ? String(value.fallback || row.p || '—')
            : String(value ?? '—'));
        });
      });
      viewport.appendChild(table);
      card.appendChild(viewport);
      if(Array.isArray(model.footnotes) && model.footnotes.length){
        const footnoteBlock=document.createElement('div');
        footnoteBlock.className='stats-table-footnotes';
        model.footnotes.forEach(note=>{
          const item=document.createElement('div');
          item.className='stats-table-footnote';
          chartStyle.setHtmlMathText(item, note);
          footnoteBlock.appendChild(item);
        });
        card.appendChild(footnoteBlock);
      }
      statsResults.appendChild(card);
    });
    appendThresholdTables(false);
    renderRocAucWarnings(stats, graphType, { ...options, session, refs: rocRefs });
    publishPanel();
    console.debug('Debug: roc stats fallback rendered',{ graphType, rowCount:rows.length });
    return true;
  }

  function resolveRocComparisonMethodKind(diffResult, diffMethod){
    // The computed comparison result is canonical for the method that actually
    // produced its p-value/CI. Session/configuration state is only a fallback
    // for legacy results that predate explicit method provenance.
    const method = String(diffResult?.method || diffMethod || '').trim().toLowerCase();
    if(method === 'delong' || method === 'de long'){
      return 'delong';
    }
    if(method === 'bootstrap' || method === 'paired-bootstrap'){
      return 'bootstrap';
    }
    if(method === 'permutation' || method === 'paired-permutation'){
      return 'permutation';
    }
    return 'other';
  }

  function formatRocComparisonMethodLabel(diffResult, diffMethod){
    const kind = resolveRocComparisonMethodKind(diffResult, diffMethod);
    if(kind === 'delong'){
      return 'DeLong';
    }
    if(kind === 'bootstrap'){
      return 'paired bootstrap';
    }
    if(kind === 'permutation'){
      return 'paired permutation';
    }
    return String(diffResult?.method || diffMethod || '').trim() || '—';
  }

  function resolveRocComparisonCiPercent(diffResult, options = {}){
    // The interval level that produced a stored result stays canonical across
    // reopen. Results saved without a level fall back to the owner's alpha,
    // because both the DeLong and the resampling paths build their comparison
    // interval at 1 - alpha (see delongCurveDiff/bootstrapCurveDiff).
    const level = Number(diffResult?.ciLevel);
    if(Number.isFinite(level) && level > 0 && level < 1){
      return Number((level * 100).toPrecision(12));
    }
    return getRocConfidencePercent([], options);
  }

  function renderRocComparisonStatsPanel(stats, graphType, diffResult, options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const normalizedGraphType = String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
    if(!isRocStatsPublicationCurrent(session, normalizedGraphType, options)){
      return false;
    }
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults || !Array.isArray(stats) || stats.length < 2){
      return false;
    }
    const compareSelection = String(
      options.compareSelection
      || session?.results?.compareSelection
      || session?.state?.compareSelection
      || state.compareSelection
      || ''
    );
    const [firstIndex, secondIndex] = compareSelection.split(',').map(value => Number(value));
    if(!Number.isInteger(firstIndex)
      || !Number.isInteger(secondIndex)
      || firstIndex < 0
      || secondIndex <= firstIndex
      || secondIndex >= stats.length
      || !Number.isFinite(diffResult?.diff)){
      return false;
    }
    const firstName = String(stats[firstIndex]?.name || `Curve ${firstIndex + 1}`);
    const secondName = String(stats[secondIndex]?.name || `Curve ${secondIndex + 1}`);
    const metricLabel = normalizedGraphType === 'roc' ? 'ΔAUC' : 'ΔAP';
    const comparisonTitle = normalizedGraphType === 'roc'
      ? 'Difference between two ROC AUCs'
      : 'Difference between two average precision values';
    const diffMethod = options.diffMethod
      || session?.results?.diffMethod
      || session?.state?.diffMethod
      || state.diffMethod;
    const methodLabel = formatRocComparisonMethodLabel(diffResult, diffMethod);
    const methodKind = resolveRocComparisonMethodKind(diffResult, diffMethod);
    const ciPercent = resolveRocComparisonCiPercent(diffResult, { ...options, session, refs: rocRefs });
    const ci = Array.isArray(diffResult.ci)
      && diffResult.ci.length >= 2
      && Number.isFinite(Number(diffResult.ci[0]))
      && Number.isFinite(Number(diffResult.ci[1]))
      ? `[${formatRocDecimal(diffResult.ci[0], 3)}, ${formatRocDecimal(diffResult.ci[1], 3)}]`
      : '—';
    const footnotes = [
      `The reported difference is ${firstName} minus ${secondName}; positive values favor ${firstName}.`,
      methodKind === 'bootstrap' || methodKind === 'permutation'
        ? `${methodLabel} resampling used ${Number(diffResult.iterations) || Number(session?.state?.resamplingIterations) || ROC_RESAMPLING_DEFAULT_ITERATIONS} iterations with seed ${Number(diffResult.seed) || Number(session?.state?.resamplingSeed) || ROC_RESAMPLING_DEFAULT_SEED}.`
        : `The paired ${methodLabel} comparison uses the same labeled observations for both curves.`
    ].concat(Number.isFinite(diffResult.pairedCount)?["Paired N = "+diffResult.pairedCount+"."]:[],diffResult.warning?[diffResult.warning]:[]);
    const modelConfig = {
      target: statsResults,
      caption: comparisonTitle,
      section: 'comparisons',
      className: 'roc-curve-comparison-card',
      columns: [
        { key: 'comparison', label: 'Comparison', align: 'left' },
        { key: 'difference', label: metricLabel, align: 'right' },
        { key: 'ci', label: `${ciPercent}% CI`, align: 'right' },
        { key: 'p', label: 'p-value', align: 'right' },
        { key: 'method', label: 'Method', align: 'left' }
      ],
      rows: [{
        comparison: `${firstName} vs ${secondName}`,
        difference: formatRocDecimal(diffResult.diff, 3),
        ci,
        p: rocInferencePValue(diffResult.p, { ...options, session, refs: rocRefs }),
        method: methodLabel
      }],
      footnotes,
      options: {
        fileName: `${normalizedGraphType}-curve-comparison`,
        contextLabel: `${normalizedGraphType}-curve-comparison`
      },
      append: true
    };
    if(Shared.statsTable && typeof Shared.statsTable.render === 'function'){
      const rendered = Shared.statsTable.render(modelConfig);
      if(rendered?.wrapper?.parentNode === statsResults){
        statsResults.insertBefore(rendered.wrapper, statsResults.firstChild || null);
      }
      return !!rendered?.wrapper;
    }
    const wrapper = document.createElement('div');
    wrapper.className = 'stats-table-card roc-curve-comparison-card';
    wrapper.dataset.statsSection = 'comparisons';
    const caption = document.createElement('div');
    caption.className = 'stats-table-caption';
    caption.textContent = comparisonTitle;
    wrapper.appendChild(caption);
    const table = document.createElement('table');
    table.className = 'stats-table stats-table--fallback';
    const head = document.createElement('tr');
    modelConfig.columns.forEach(column => {
      const cell = document.createElement('th');
      cell.textContent = column.label;
      head.appendChild(cell);
    });
    const body = document.createElement('tr');
    [
      `${firstName} vs ${secondName}`,
      formatRocDecimal(diffResult.diff, 3),
      ci,
      formatPValue(diffResult.p, { ...options, session, refs: rocRefs }),
      methodLabel
    ].forEach(value => {
      const cell = document.createElement('td');
      cell.textContent = value;
      body.appendChild(cell);
    });
    const thead = document.createElement('thead');
    thead.appendChild(head);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    tbody.appendChild(body);
    table.appendChild(tbody);
    wrapper.appendChild(table);
    const footnoteList = document.createElement('div');
    footnoteList.className = 'stats-table-footnotes';
    footnotes.forEach(note => {
      const item = document.createElement('div');
      item.className = 'stats-table-footnote';
      chartStyle.setHtmlMathText(item, note);
      footnoteList.appendChild(item);
    });
    wrapper.appendChild(footnoteList);
    statsResults.insertBefore(wrapper, statsResults.firstChild || null);
    return true;
  }


  // Report computed method metadata, never infer it from current controls.
  function describeRocIntervalMethods(stats, key, labels){
    const groups = new Map();
    for(const [index, stat] of stats.entries()){
      const method = labels[stat?.[key]] || 'method not recorded';
      if(!groups.has(method)) groups.set(method, []);
      groups.get(method).push(stat?.name || 'Curve ' + (index + 1));
    }
    if(groups.size === 1) return groups.keys().next().value;
    return Array.from(groups, ([method, names]) => names.join(', ') + ': ' + method).join('; ');
  }

  function rocAucVarianceLabel(stat){
    return stat?.aucVarianceMethod === 'hanley-mcneil-empirical' ? 'Hanley–McNeil (empirical Q)' : 'DeLong';
  }

  function describeRocAucIntervals(stats, ciPercent){
    const methods = describeRocIntervalMethods(stats.map(stat => ({
      ...stat,
      aucIntervalDescription: stat?.aucCiMethod === 'normal' ? 'normal-approximation ' + rocAucVarianceLabel(stat)
        : stat?.aucCiMethod === 'logit' ? 'logit-transformed ' + rocAucVarianceLabel(stat) : null
    })), 'aucIntervalDescription', Object.fromEntries([
      'normal-approximation DeLong', 'logit-transformed DeLong',
      'normal-approximation Hanley–McNeil (empirical Q)', 'logit-transformed Hanley–McNeil (empirical Q)'
    ].map(label => [label, label])));
    return ciPercent + '% AUC confidence intervals (' + methods + ')';
  }

  function describeRocRateIntervals(stats, ciPercent){
    const methods = describeRocIntervalMethods(stats, 'rateCiMethod', ROC_RATE_CI_LABELS);
    return ciPercent + '% intervals for sensitivity, specificity, PPV and NPV: ' + methods + '; accuracy: Wilson score';
  }

  function buildRocFigureSummary(stats, graphType, diffResult, options = {}){
    const list = Array.isArray(stats) ? stats.filter(Boolean) : [];
    if(!list.length){ return null; }
    const normalizedGraphType = String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const formatOptions = { ...options, session, refs: rocRefs };
    const alpha = getRocStatsAlpha(formatOptions);
    const ciPercent = getRocConfidencePercent(list, formatOptions);
    const setup = list[0] || {};
    const singleCurvePMethods = Array.from(new Set(list
      .filter(stat => isValidPValue(stat?.pVal) && stat?.pMethod)
      .map(stat => stat.pRequestedMethod === 'normal-null'
        ? stat.pMethod
        : String(stat.pMethod).startsWith('exact')
          ? 'exact Mann–Whitney'
          : 'asymptotic Mann–Whitney, tie/continuity corrected')));
    const singleCurveMethodText = singleCurvePMethods.length
      ? `; single-curve p-values use ${singleCurvePMethods.join('; ')}`
      : '';
    const analysisRows = [{
      label: 'Analysis',
      value: normalizedGraphType === 'roc'
        ? `ROC analysis · ${list.length} curve${list.length === 1 ? '' : 's'} · two-sided tests of AUC against 0.5`
        : `Precision–recall analysis · ${list.length} curve${list.length === 1 ? '' : 's'}`,
      figureRole:'analysis',
      figurePriority:80
    }, {
      label: 'Classification',
      value: `Positive: ${formatRocClassValue(setup.positiveClass)}; negative: ${formatRocClassValue(setup.negativeClass)}; ${setup.scoreDirection === 'lower' ? 'lower' : 'higher'} scores indicate positive`,
      figureRole: 'classification'
    }];
    if(normalizedGraphType === 'roc'){
      analysisRows.push({
      label: 'Inference',
        value: `${describeRocAucIntervals(list, ciPercent)}${singleCurveMethodText}; α = ${Shared.statsInference?.formatLevel?.(alpha) || alpha}${list.length > 1 ? '; per-curve AUC p-values are unadjusted across curves' : ''}`,
        figureRole:'inference',
        figurePriority:70
      });
    }

    const resultRows = [];
    list.forEach((stat, index) => {
      const curveName = String(stat?.name || `Curve ${index + 1}`);
      const nPositive = Number(stat?.positiveCount);
      const nNegative = Number(stat?.negativeCount);
      const sampleText = Number.isFinite(nPositive) && Number.isFinite(nNegative)
        ? `n+ = ${nPositive}; n− = ${nNegative}; `
        : '';
      if(normalizedGraphType === 'roc'){
        const parts = [
          `${sampleText}AUC = ${formatRocDecimal(stat?.auc, 3)}`
        ];
        if(Number.isFinite(stat?.aucCiLow) && Number.isFinite(stat?.aucCiHigh)){
          parts.push(`; ${ciPercent}% CI [${formatRocDecimal(stat.aucCiLow, 3)}, ${formatRocDecimal(stat.aucCiHigh, 3)}]`);
        }else if(getRocAucCiWarning(stat)){
          parts.push('; CI unavailable (complete separation; population uncertainty remains)');
        }
        if(Number.isFinite(stat?.mannWhitneyU)){
          parts.push(`; U = ${formatRocDecimal(stat.mannWhitneyU, 2)}`);
        }
        if(isValidPValue(stat?.pVal)){
          parts.push('; p = ', rocInferencePValue(stat.pVal, formatOptions));
        }
        resultRows.push({ label: curveName, valueParts: parts, figureRole:'effect', figurePriority:65 });
        if(Number.isFinite(Number(stat?.thr))){
          const cutoffParts = [
            `${stat.thresholdMethod || 'Youden index'}: ${stat.cutoffRule || `threshold ${formatRocDecimal(stat.thr, 3)}`}`
          ];
          if(Number.isFinite(Number(stat?.recall))) cutoffParts.push(`; sensitivity = ${formatRocPercent(stat.recall)}`);
          if(Number.isFinite(Number(stat?.specificity))) cutoffParts.push(`; specificity = ${formatRocPercent(stat.specificity)}`);
          resultRows.push({ label: `${curveName} cutoff`, valueParts: cutoffParts, figureRole:'threshold', figurePriority:55 });
        }
      }else{
        const parts = [`${sampleText}average precision = ${formatRocDecimal(stat?.avgPrecision ?? stat?.auc, 3)}`];
        resultRows.push({ label: curveName, valueParts: parts, figureRole:'effect', figurePriority:65 });
        if(Number.isFinite(Number(stat?.thr))){
          const cutoffParts = [
            `${stat.thresholdMethod || 'Maximum F1'}: ${stat.cutoffRule || `threshold ${formatRocDecimal(stat.thr, 3)}`}`
          ];
          if(Number.isFinite(Number(stat?.precision))) cutoffParts.push(`; precision = ${formatRocPercent(stat.precision)}`);
          if(Number.isFinite(Number(stat?.recall))) cutoffParts.push(`; recall = ${formatRocPercent(stat.recall)}`);
          if(Number.isFinite(Number(stat?.f1))) cutoffParts.push(`; F1 = ${formatRocPercent(stat.f1)}`);
          resultRows.push({ label: `${curveName} cutoff`, valueParts: cutoffParts, figureRole:'threshold', figurePriority:55 });
        }
      }
    });

    const compareSelection = String(
      options.compareSelection
      || session?.results?.compareSelection
      || session?.state?.compareSelection
      || state.compareSelection
      || (isRocSessionActive(session) ? state.compareSel?.value : '')
      || ''
    );
    const [firstIndex, secondIndex] = compareSelection.split(',').map(value => Number(value));
    const hasValidComparison = Number.isInteger(firstIndex) && Number.isInteger(secondIndex)
      && firstIndex >= 0 && secondIndex > firstIndex && secondIndex < list.length
      && Number.isFinite(diffResult?.diff);
    const activeDiffMethod = session?.results?.diffMethod || session?.state?.diffMethod || state.diffMethod || 'delong';
    if(normalizedGraphType === 'roc' && activeDiffMethod === 'delong' && compareSelection){
      analysisRows.push({
        label:'DeLong comparison caution',
        value:'The DeLong significance test is not valid when comparing nested models developed and evaluated on the same sample.'
      });
    }
    if(hasValidComparison){
      const firstName = String(list[firstIndex]?.name || `Curve ${firstIndex + 1}`);
      const secondName = String(list[secondIndex]?.name || `Curve ${secondIndex + 1}`);
      const metric = normalizedGraphType === 'roc' ? 'ΔAUC' : 'ΔAP';
      const comparisonMethod = formatRocComparisonMethodLabel(diffResult, session?.results?.diffMethod || session?.state?.diffMethod || state.diffMethod);
      if(isValidPValue(diffResult?.p)){
        analysisRows.push({
          label:'Curve-comparison inference',
          value:`One prespecified paired comparison (${firstName} vs ${secondName}); ${comparisonMethod || 'configured paired method'}; two-sided p-value; ${resolveRocComparisonCiPercent(diffResult, formatOptions)}% confidence interval; α = ${Shared.statsInference?.formatLevel?.(alpha) || alpha}; no multiplicity adjustment required.`
        });
      }
      const parts = [`${firstName} − ${secondName}: ${metric} = ${formatRocDecimal(diffResult.diff, 3)}`];
      if(Array.isArray(diffResult?.ci) && Number.isFinite(Number(diffResult.ci[0])) && Number.isFinite(Number(diffResult.ci[1]))){
        parts.push(`; ${resolveRocComparisonCiPercent(diffResult, formatOptions)}% CI [${formatRocDecimal(diffResult.ci[0], 3)}, ${formatRocDecimal(diffResult.ci[1], 3)}]`);
      }
      if(Number.isFinite(diffResult?.z)){
        parts.push(`; z = ${formatRocDecimal(diffResult.z, 3)}`);
      }
      if(isValidPValue(diffResult?.p)){
        parts.push('; p = ', rocInferencePValue(diffResult.p, formatOptions));
      }
      if(comparisonMethod){ parts.push(` (${comparisonMethod}`); }
      if(Number.isFinite(diffResult?.pairedCount)){ parts.push(`${comparisonMethod ? '; ' : ' ('}paired n = ${Number(diffResult.pairedCount)}`); }
      if(comparisonMethod || Number.isFinite(diffResult?.pairedCount)){ parts.push(')'); }
      if(diffResult.warning) parts.push('; '+diffResult.warning);
      resultRows.push({ label: 'Curve comparison', valueParts: parts, figureRole:'comparison', figurePriority:75 });
    }

    const warning = getRocAucDirectionWarning(list, normalizedGraphType);
    const diagnosticRows = [
      ...(warning ? [{ label:'Direction check', value:warning }] : []),
      ...getRocAucCiWarnings(list, normalizedGraphType).map(value => ({ label:'AUC CI limitation', value }))
    ];
    const hasCurveComparisonInference = isValidPValue(diffResult?.p);
    const hasInferentialTest = normalizedGraphType === 'roc' || hasCurveComparisonInference;
    return {
      schemaVersion: 1,
      kind: hasInferentialTest ? 'inferential' : 'analysis',
      title: hasInferentialTest ? 'Statistical analysis summary' : 'Analysis summary',
      sections: [
        { key:'analysis', label:'', rows:analysisRows },
        { key:'results', label:'Results', rows:resultRows },
        ...(diagnosticRows.length ? [{ key:'diagnostics', label:'Diagnostics', rows:diagnosticRows }] : [])
      ]
    };
  }


  function appendRocReportPanel(stats, graphType, diffResult, options = {}){
    const session = ensureRocSessionOwnershipShape(options.session || getActiveRocSessionForState());
    const rocRefs = resolveRocStatsRefsForSession(session, options);
    const statsResults = rocRefs.statsResults || null;
    if(!statsResults || !Array.isArray(stats) || !stats.length || !(Shared.statsReporting && typeof Shared.statsReporting.appendReportPanel==='function')){
      return false;
    }
    const primary = stats[0] || null;
    const positiveClassText = formatRocClassValue(primary?.positiveClass);
    const negativeClassText = formatRocClassValue(primary?.negativeClass);
    const scoreDirectionText = primary?.scoreDirection === 'lower' ? 'Lower values indicate positive' : 'Higher values indicate positive';
    const cutoffRuleText = primary?.cutoffRule || `Score ${rocCutoffOperator(primary?.scoreDirection)} threshold`;
    const directionWarning = getRocAucDirectionWarning(stats, graphType);
    const hasSingleCurveInference = graphType === 'roc' && stats.some(stat => isValidPValue(stat?.pVal));
    const sessionCompareResult = normalizeRocCompareResultModel(session?.results?.compareResult || session?.state?.compareResult || state.compareResultModel || null);
    const compareText = String(sessionCompareResult?.displayText || '').trim();
    const diffMethod = session?.results?.diffMethod || session?.state?.diffMethod || state.diffMethod || 'delong';
    const resamplingSeed = session?.state?.resamplingSeed ?? state.resamplingSeed;
    const resamplingIterations = session?.state?.resamplingIterations ?? state.resamplingIterations;
    const compareSelection = session?.results?.compareSelection || session?.state?.compareSelection || state.compareSelection || (isRocSessionActive(session) ? state.compareSel?.value : null) || null;
    const formatOptions = { ...options, session, refs: rocRefs };
    const ciPercent = getRocConfidencePercent(stats, formatOptions);
    const primaryCiText = graphType === 'roc' && Number.isFinite(primary?.aucCiLow) && Number.isFinite(primary?.aucCiHigh)
      ? `; ${ciPercent}% CI [${formatRocDecimal(primary.aucCiLow,3)}, ${formatRocDecimal(primary.aucCiHigh,3)}]`
      : '';
    const primaryTextPrefix = primary
      ? `${primary.name} yielded ${graphType === 'roc' ? 'AUC' : 'average precision'} = ${formatRocDecimal(primary.auc,3)}${primaryCiText}${graphType === 'roc' && isValidPValue(primary.pVal) ? '; two-sided p (AUC = 0.5) = ' : '.'}`
      : '';
    const primaryCutoffCount = Array.isArray(primary?.thresholdRows) ? primary.thresholdRows.length : 0;
    const primaryCutoffText = `${primaryCutoffCount} cutoff ${primaryCutoffCount === 1 ? 'row was' : 'rows were'} tabulated for ${primary?.name || 'the primary series'}.`;
    const compareParts = compareText && diffResult && isValidPValue(diffResult.p)
      ? [
          `${graphType === 'roc' ? 'ΔAUC' : 'ΔAP'} = ${diffResult.diff.toFixed(3)} (${diffResult.method || diffMethod})`,
          Array.isArray(diffResult.ci) ? `; ${resolveRocComparisonCiPercent(diffResult, formatOptions)}% CI [${diffResult.ci[0].toFixed(3)}, ${diffResult.ci[1].toFixed(3)}]` : '',
          '; p = ',
          { type:'pValue', value:diffResult.p, fallback:String(formatPValue(diffResult.p, formatOptions)), __statsInference:createRocInferenceSpec(formatOptions) }
        ]
      : (compareText || null);
    Shared.statsReporting.appendReportPanel(statsResults, {
      methodsText: `${graphType === 'roc' ? 'ROC' : 'Precision–recall'} summary statistics were computed for ${stats.length} series after excluding rows with missing labels or non-numeric scores. Positive class: ${positiveClassText}. Negative class: ${negativeClassText}. Score direction: ${scoreDirectionText}. ${graphType === 'roc' ? `Tied scores were processed as one threshold. ${describeRocAucIntervals(stats, ciPercent)}. ${hasSingleCurveInference ? 'Single-curve significance tests AUC = 0.5; methods: ' + [...new Set(stats.filter(stat => isValidPValue(stat.pVal) && stat.pMethod).map(stat => stat.pMethod))].join('; ') + '.' : 'Single-curve hypothesis tests were not calculated.'} The default cutoff maximized the Youden index. Cutoff and diagnostic-rate estimates are apparent because they were selected and evaluated on the same data; validate thresholds on independent data. ${describeRocRateIntervals(stats, ciPercent)}.` : 'Tied scores were processed as one threshold. Average precision used step-wise precision weighted by increases in recall. The displayed cutoff maximized F1 on the same sample and is an apparent estimate.'} ${graphType === 'roc' && compareSelection && diffMethod === 'delong' ? 'The DeLong significance test is not valid for nested models developed and evaluated on the same sample.' : ''} ${diffResult && diffMethod !== 'delong' ? `Monte Carlo curve-comparison p-values used ${resamplingIterations} iterations with seed ${resamplingSeed}.` : ''} ${hasSingleCurveInference || (diffResult && isValidPValue(diffResult.p)) ? `Inferential decisions used α = ${Shared.statsInference?.formatLevel?.(getRocStatsAlpha(formatOptions)) || getRocStatsAlpha(formatOptions)}.` : ''} Cutoff rule: ${cutoffRuleText}.`,
      resultsText: [
        `${stats.length} series were analyzed.`,
        primary ? (graphType === 'roc' && isValidPValue(primary.pVal) ? `${primaryTextPrefix}${formatPValue(primary.pVal, formatOptions)}.` : primaryTextPrefix) : null,
        graphType === 'roc' && primary && Array.isArray(primary.thresholdRows) ? primaryCutoffText : null,
        directionWarning || null,
        ...getRocAucCiWarnings(stats, graphType),
        compareText || null
      ].filter(Boolean).join(' '),
      resultsParts: [
        `${stats.length} series were analyzed.`,
        primary ? (graphType === 'roc' && isValidPValue(primary.pVal) ? [' ', primaryTextPrefix, { type:'pValue', value:primary.pVal, fallback:String(formatPValue(primary.pVal, formatOptions)), __statsInference:createRocInferenceSpec(formatOptions) }, '.'] : [' ', primaryTextPrefix]) : null,
        graphType === 'roc' && primary && Array.isArray(primary.thresholdRows) ? ` ${primaryCutoffText}` : null,
        directionWarning ? ` ${directionWarning}` : null,
        ...getRocAucCiWarnings(stats, graphType).map(warning => ` ${warning}`),
        compareParts ? [' ', compareParts] : null
      ].filter(Boolean),
      figureSummary: buildRocFigureSummary(stats, graphType, diffResult, { ...formatOptions, compareSelection }),
      analysisSpec: {
        component: 'roc',
        graphType,
        seriesCount: stats.length,
        cutoffRows: stats.reduce((sum, stat) => sum + (Array.isArray(stat.thresholdRows) ? stat.thresholdRows.length : 0), 0),
        diffMethod,
        resamplingSeed,
        resamplingIterations,
        compareSelection,
        positiveClass: primary?.positiveClass,
        negativeClass: primary?.negativeClass,
        scoreDirection: primary?.scoreDirection,
        cutoffRule: cutoffRuleText,
        compared: !!compareText,
        inference: hasSingleCurveInference || (diffResult && isValidPValue(diffResult.p))
          ? (typeof Shared.statsInference?.createSnapshot === 'function'
          ? Shared.statsInference.createSnapshot({
              tabId:getRocStatsInferenceTabId(formatOptions),
              includeOverall:hasSingleCurveInference,
              includeComparisons:!!(diffResult && isValidPValue(diffResult.p))
            })
          : { alpha:getRocStatsAlpha(formatOptions) })
          : null,
        differenceSummary: normalizeRocComparisonResult(diffResult)
      }
    }, { title: 'Reporting and reproducibility' });
    pinRocStatsReportAfterMetrics(statsResults, formatOptions);
    return true;
  }


  function getRocSessionForDrawMeta(meta = {}, options = {}){
    const source = meta && typeof meta === 'object' ? meta : {};
    const tabId = source.tabId || source.tab?.id || getRocProjectionTabId() || null;
    return tabId
      ? getRocSession(tabId, {
          ...(source || {}),
          tabId,
          reason: source.reason || options.reason || 'roc-draw-session'
        }, { create: options.create !== false })
      : getActiveRocSessionForState();
  }

  async function runRocDrawCycle(meta = {}){
    const scheduleMeta = meta?.__workspaceSessionMeta || null;
    if(scheduleMeta && !Shared.workspaceTabs?.isSessionMetaCurrent?.('roc', scheduleMeta)){
      deferRocScheduledDrawOwner(meta?.tabId || scheduleMeta?.tabId || null, meta, 'roc-draw-cycle-stale-session-deferred');
      console.debug('Debug: roc scheduled draw skipped for stale session', {
        tabId: scheduleMeta.tabId || meta?.tabId || null,
        reason: meta?.reason || 'roc-draw'
      });
      return;
    }
    const drawSession = getRocSessionForDrawMeta(meta, { reason: meta?.reason || 'roc-draw-cycle-session' });
    if(drawSession && !isRocSessionActive(drawSession)){
      deferRocScheduledDrawOwner(
        drawSession.tabId || meta?.tabId || null,
        meta,
        'roc-draw-cycle-inactive-owner-deferred'
      );
      return;
    }
    const requestedGeneration = Number(meta?.drawGeneration);
    let runtime = getRocDrawRuntime(drawSession);
    if(Number.isFinite(requestedGeneration) && requestedGeneration > 0){
      if(requestedGeneration !== Number(runtime.generation || 0)){
        settleRocScheduledDrawOwner(drawSession?.tabId || meta?.tabId || null, requestedGeneration, 'roc-draw-cycle-stale-generation');
        return;
      }
    }else if(drawSession){
      runtime = updateRocDrawRuntime(drawSession, nextRuntime => {
        nextRuntime.generation = Number(nextRuntime.generation || 0) + 1;
      });
      meta = { ...(meta || {}), drawGeneration: runtime.generation };
    }
    const drawGeneration = Number(meta?.drawGeneration || runtime.generation || 0);
    updateRocDrawRuntime(drawSession, nextRuntime => {
      nextRuntime.scheduled = false;
      nextRuntime.inProgress = true;
      nextRuntime.requestOptions = normalizeRocQueuedDrawOptions(meta) || nextRuntime.requestOptions;
      nextRuntime.requestedGraphType = String(nextRuntime.requestedGraphType || drawSession?.state?.controls?.graphType || state.controls?.graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
      nextRuntime.lastStatus = 'running';
      nextRuntime.lastReason = meta?.reason || nextRuntime.lastReason || 'roc-draw';
    });
    bindRocSessionForTab(drawSession?.tabId || meta?.tab || meta?.tabId || getRocProjectionTabId() || null, {
      ...(meta || {}),
      reason: meta?.reason || 'roc-draw-bind'
    }, { apply: false });
    const publication = Shared.componentLifecycle.beginOwnerDrawPublication('roc', drawSession?.tabId || meta?.tabId || null);
    let status = 'complete';
    try{
      const result = await drawRoc({ ...(meta || {}), tabId: drawSession?.tabId || meta?.tabId || undefined }, drawSession);
      if(result === false){
        status = 'cancelled';
      }
    }catch(err){
      status = 'error';
      throw err;
    }finally{
      const latestRuntime = getRocDrawRuntime(drawSession);
      if(drawSession && drawGeneration === Number(latestRuntime.generation || 0)){
        updateRocDrawRuntime(drawSession, nextRuntime => {
          nextRuntime.scheduled = false;
          nextRuntime.inProgress = false;
          nextRuntime.requestOptions = null;
          nextRuntime.lastStatus = nextRuntime.deferredOptions ? 'deferred' : status;
          nextRuntime.lastReason = meta?.reason || nextRuntime.lastReason || 'roc-draw';
        });
      }
      resolveRocOverlay({ reason: status, status, tabId: drawSession?.tabId || meta?.tabId || null });
      Shared.componentLifecycle.settleOwnerDrawPublication(publication, {
        componentKey: 'roc',
        tabId: drawSession?.tabId || meta?.tabId || null,
        action: 'draw-settled',
        reason: meta?.reason || 'roc-draw',
        phase: status
      });
    }
  }

  function rocParameterSlug(value){
    return String(value == null ? '' : value).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function stampRocParameterObservables(svg, session = null){
    if(!svg?.setAttribute){ return; }
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const ownerState = owner?.state || state;
    const axis = ensureAxisSettings(session);
    const grid = sanitizeGridStyle(ownerState.gridStyle || state.gridStyle, axis.strokeWidth);
    svg.setAttribute('data-parameter-observable', 'roc');
    const set = (name, value) => svg.setAttribute(`data-parameter-${name}`, value == null ? '' : String(value));
    set('title', ownerState.titleText ?? state.titleText);
    set('axis-color', axis.color);
    set('axis-stroke-width', axis.strokeWidth);
    set('axis-minor-tick-subdivisions-x', axis.x?.minorTickSubdivisions);
    set('axis-minor-tick-subdivisions-y', axis.y?.minorTickSubdivisions);
    set('axis-minor-ticks-x', !!axis.x?.minorTicks);
    set('axis-minor-ticks-y', !!axis.y?.minorTicks);
    set('border-width', ownerState.borderWidth ?? state.borderWidth);
    set('grid-style-color', grid.color);
    set('grid-style-pattern', grid.pattern);
    set('grid-style-thickness', grid.thickness);
    set('grid-style-transparency', grid.transparency);
    set('positive-class', ownerState.positiveClass ?? state.positiveClass);
    Object.entries(ownerState.labelColors || state.labelColors || {}).forEach(([label, color]) => {
      const slug = rocParameterSlug(label);
      if(slug){ set(`label-colors-${slug}`, color); }
    });
  }

  function projectRocParameterObservables(session = null){
    const owner = ensureRocSessionOwnershipShape(session || getActiveRocSessionForState());
    const plot = owner?.tabId
      ? getRocOwnedNodeById('rocPlot', owner.tabId, { allowProjected: false })
      : null;
    if(!plot){ return false; }
    stampRocParameterObservables(plot, owner);
    const svg = plot.querySelector?.('#rocSvg, svg') || null;
    if(svg){
      stampRocParameterObservables(svg, owner);
    }
    return true;
  }

  async function drawRoc(meta = {}, session = null){
    const drawSession = ensureRocSessionOwnershipShape(session || getRocSessionForDrawMeta(meta, { reason: meta?.reason || 'roc-draw-session' }));
    if(drawSession && !isRocSessionActive(drawSession)){
      deferRocScheduledDrawOwner(drawSession.tabId || meta?.tabId || null, meta, 'roc-draw-inactive-owner-deferred');
      return false;
    }
    const nativeStatsRequest = Shared.prismAnalyses.currentNativeStatsImport(drawSession);
    if(nativeStatsRequest){
      meta = { ...meta, calculateStatistics: true, viewOnly: false, renderImpact: 'analysis' };
    }
    bindRocSessionForTab(drawSession?.tabId || meta?.tab || meta?.tabId || getRocProjectionTabId() || null, {
      ...(meta || {}),
      reason: meta?.reason || 'roc-draw'
    }, { apply: false });
    const drawTabId = drawSession?.tabId || meta?.tabId || getRocProjectionTabId() || null;
    const rocGraphHidden = Shared.componentLifecycle?.isGraphHidden?.('roc', {
      tabId: drawTabId
    }) === true;
    const publicationApi = global.Main?.session;
    const publicationOwner = publicationApi?.captureDerivedPublicationOwner?.(drawTabId);
    const execution = Shared.jobs?.createExecutionContext?.({
      component: 'roc',
      tabId: drawTabId || '',
      kind: 'graph',
      budgetMs: 10,
      drawOptions: meta
    }) || null;
    const checkpoint = async () => {
      try{
        await execution?.checkpoint?.();
      }catch(err){
        if(execution?.signal?.aborted || execution?.isCurrent?.() === false){
          return false;
        }
        throw err;
      }
      return execution?.isCurrent?.() !== false
        && Number(getRocDrawRuntime(drawSession).generation || 0) === Number(meta?.drawGeneration || 0);
    };
    let framePublication = null;
    try{
    refreshRocActiveDomRefsForSession(drawSession, { reason: meta?.reason || 'roc-draw-owner-refs' });
    const drawRefs = resolveRocRefsContext(drawSession, { allowFallback: false });
    const drawRoot = resolveRocOwnedRoot(drawTabId, { allowProjected: isRocSessionActive(drawSession) }) || drawRefs.root || null;
    drawRefs.root = drawRoot;
    drawRefs.plotDiv = getRocOwnedNodeById('rocPlot', drawTabId, { allowProjected: false }) || drawRefs.plotDiv || null;
    drawRefs.statsResults = getRocOwnedNodeById('rocStatsResults', drawTabId, { allowProjected: false }) || drawRefs.statsResults || null;
    drawRefs.svgBox = drawRefs.plotDiv?.closest?.('.svgbox') || drawRoot?.querySelector?.('#rocGraphPanel .svgbox') || drawRefs.svgBox || null;
    drawRefs.fontSize = getRocOwnedNodeById('rocFontSize', drawTabId, { allowProjected: false }) || drawRefs.fontSize || null;
    drawRefs.fontSizeVal = getRocOwnedNodeById('rocFontSizeVal', drawTabId, { allowProjected: false }) || drawRefs.fontSizeVal || null;
    setRocSessionRefs(drawSession, drawRefs, { applyActive: false });
    if(!state.hot || !drawRefs.plotDiv){
      return false;
    }
    const debugStamp = Date.now();
    const controls = syncRocRuntimeControlsFromDom(drawSession);
    console.debug('Debug: drawRoc start', { debugStamp, graphType: controls.graphType || 'roc' }); // Debug: draw entry
    const graphType = controls.graphType || 'roc';
    if(state.titleText == null || state.titleText === ''){
      state.titleText = getDefaultRocTitle(graphType);
    }
    const drawableFrame = resolveRocDrawableFrame(drawRefs.plotDiv);
    const borderWidthRaw = Number(state.borderWidth) || DEFAULT_ROC_BORDER_WIDTH;
    const showGrid = !!controls.showGrid;
    const axisPresentation2d = Shared.cartesianAxisPresentation.fromControls(controls);
    const showFrame = Shared.cartesianAxisPresentation.toLegacyShowFrame(axisPresentation2d);
    console.debug('Debug: roc showFrame state',{showFrame});
    const fontInfo=chartStyle.prepareScaledFontSize({
      rawSize: controls.fontSize,
      width: drawableFrame.width,
      height: drawableFrame.height,
      zoomScale: 1,
      svgBox: drawRefs.svgBox,
      input: drawRefs.fontSize
    });
    const fontSize=fontInfo.scaledPx;
    const styleScaleInfo=fontInfo.scaleInfo;
    const axisStrokeWidthBase = getAxisStrokeWidthBase();
    const axisStrokeWidth = chartStyle.scaleStrokeWidth(axisStrokeWidthBase, styleScaleInfo, { context: 'roc-axis', min: 0, exact: true });
    const axisStroke = getAxisColor();
    const gridStyleBase = getGridStyle(axisStrokeWidthBase);
    const gridStrokeStyle = Object.assign({}, gridStyleBase, {
      thickness: chartStyle.scaleStrokeWidth(gridStyleBase.thickness, styleScaleInfo, { context: 'roc-grid', min: 0 })
    });
    const gridStrokeAttrs = (gridControls && typeof gridControls.getStrokeAttributes === 'function')
      ? gridControls.getStrokeAttributes(gridStrokeStyle, { fallbackColor: DEFAULT_GRID_COLOR, fallbackThickness: axisStrokeWidth })
      : { stroke: DEFAULT_GRID_COLOR, 'stroke-width': axisStrokeWidth };
    const borderWidthPx=chartStyle.scaleStrokeWidth(borderWidthRaw, styleScaleInfo, { context: 'roc-curve', min: 0 });
    console.debug('Debug: roc style scaling applied',{
      borderWidthRaw,
      borderWidthPx,
      axisStrokeWidth,
      axisStrokeWidthBase,
      axisStroke,
      styleScale: styleScaleInfo?.styleScale
    }); // Debug: ROC style scaling summary
    console.debug('Debug: roc font scaling applied',{
      input:controls.fontSize,
      fontSizePt:fontInfo.pt,
      baseFontPx:fontInfo.px,
      scaledFontPx:fontSize,
      scale:styleScaleInfo?.styleScale || styleScaleInfo?.scale,
      containerWidth:drawableFrame.width,
      containerHeight:drawableFrame.height
    });
    const axisMetrics = chartStyle.createAxisMetrics(fontInfo.px, styleScaleInfo, axisStrokeWidth);
    console.debug('Debug: roc axis metrics',axisMetrics);

    const input = getRocAnalysisInput(drawSession,state.hot);
    const {data}=input;
    if(!(await checkpoint())){
      return false;
    }
    if(!data || !data.length){
      clearPlotArea('no-table', { session: drawSession, refs: drawRefs });
      chartStyle.publishPreparedFontSize(fontInfo, drawRefs.fontSizeVal);
      return true;
    }
    const bodyRows = data.slice(1);
    const hasRowContent = bodyRows.some(row => Array.isArray(row) && row.some(cell => {
      if(cell === null || typeof cell === 'undefined'){ return false; }
      if(typeof cell === 'number'){ return !Number.isNaN(cell); }
      const text = String(cell);
      return text.trim().length > 0;
    }));
    if(!hasRowContent){
      clearPlotArea('empty-rows', { session: drawSession, refs: drawRefs });
      chartStyle.publishPreparedFontSize(fontInfo, drawRefs.fontSizeVal);
      return true;
    }
    const {header,labelIndex,scoreColumns}=input;
    const rawLabels = bodyRows.map(row => row[labelIndex]);
    const classification = syncRocClassificationControls(rawLabels);
    if(!classification.valid){
      clearPlotArea('invalid-outcome-classes', { session: drawSession, refs: drawRefs, message: 'Exactly two valid Label classes are required.' });
      chartStyle.publishPreparedFontSize(fontInfo, drawRefs.fontSizeVal);
      return true;
    }
    const series = scoreColumns.map((colIdx, index) => ({
      name: header[colIdx] || `Model ${index + 1}`,
      scores: bodyRows.map(row => parseRocScore(row[colIdx]))
    }));
    if(!(await checkpoint())){
      return false;
    }
    if(!series.length){
      clearPlotArea('no-series', { session: drawSession, refs: drawRefs });
      chartStyle.publishPreparedFontSize(fontInfo, drawRefs.fontSizeVal);
      return true;
    }
    const hasValidScores = series.some(serie => serie.scores.some(score => !Number.isNaN(score)));
    if(!hasValidScores){
      clearPlotArea('no-scores', { session: drawSession, refs: drawRefs });
      chartStyle.publishPreparedFontSize(fontInfo, drawRefs.fontSizeVal);
      return true;
    }

    // Establish the effective comparison selection before building the cache
    // signature. A fresh session keeps the empty selection; an explicit saved
    // or user-selected pair is included so presentation redraws reuse the
    // matching analysis model.
    if(!Shared.componentLifecycle?.isPresentationOnlyDraw?.(meta)){
      populateRocCompareOptions(series.map(s => s.name), drawSession,input);
    }

    const decisionAlpha = getRocStatsAlpha({ session:drawSession, tabId:drawTabId });
    const intervalPlan = resolveRocIntervalPlan(drawSession, series.map(serie => serie.name), decisionAlpha);
    const analysisAlpha = intervalPlan.alpha;
    const signatureSource = rocSignatureSource(input);
    const analysisSignature = buildRocAnalysisSignature({
      ...signatureSource,
      graphType,
      positiveClass: classification.positiveClass,
      negativeClass: classification.negativeClass,
      scoreDirection: classification.scoreDirection,
      singleRocPMethod: state.singleRocPMethod,
      diffMethod: state.diffMethod,
      compareSelection: input.compareSelection,
      resamplingSeed: state.resamplingSeed,
      resamplingIterations: state.resamplingIterations,
      alpha: decisionAlpha,
      intervalPlan
    });
    const singleCurveSignature = buildRocSingleCurveSignature({
      ...signatureSource,
      graphType,
      positiveClass: classification.positiveClass,
      negativeClass: classification.negativeClass,
      scoreDirection: classification.scoreDirection,
      singleRocPMethod: state.singleRocPMethod
    });
    const statsSettingsNeedConfirmation = Shared.componentLifecycle?.statsCalculation?.read?.('roc', drawSession)?.confirmationRequired === true;
    // A settings-change redraw may cache the curve estimates before the user
    // requests hypothesis tests. Rebuild on the explicit action so the test is
    // computed and attached to this owner’s analysis model. A draw for settings
    // that still require confirmation updates plot estimates only and must not
    // republish calculated results as current.
    const deferStatsPublication = meta.calculateStatistics !== true && statsSettingsNeedConfirmation;
    const reusableAnalysis = meta.calculateStatistics === true || deferStatsPublication
      ? null
      : getReusableRocAnalysisModel(drawSession, analysisSignature);
    let canonicalSeries;
    let seriesAnalyses;
    let referencePairs;
    let positives;
    let negatives;
    let legendLabels;
    let legendMetricLabels;
    if(reusableAnalysis){
      canonicalSeries = reusableAnalysis.canonicalSeries;
      seriesAnalyses = reusableAnalysis.seriesAnalyses;
      referencePairs = reusableAnalysis.referencePairs || [];
      positives = reusableAnalysis.positives;
      negatives = reusableAnalysis.negatives;
      legendLabels = reusableAnalysis.legendLabels || canonicalSeries.map(s => s.name);
      legendMetricLabels = seriesAnalyses.map(analysis => formatRocLegendMetricLabel(analysis, graphType));
    }else{
      canonicalSeries = series.map(serie => ({
        ...serie,
        pairs: buildCanonicalAnalysisPairs(rawLabels, serie.scores, classification)
      }));
      seriesAnalyses = canonicalSeries.map((serie, index) => buildRocSeriesAnalysis(
        serie,
        graphType,
        state.singleRocPMethod,
        meta.calculateStatistics === true,
        analysisAlpha,
        intervalPlan.profiles[index]
      ));
      if(meta.calculateStatistics !== true && graphType === 'roc' && state.singleRocPMethod !== 'off'
        && !statsSettingsNeedConfirmation){
        seriesAnalyses = applyRocSingleCurveInference(
          seriesAnalyses,
          drawSession?.results?.singleCurveInference,
          singleCurveSignature
        );
      }
      referencePairs = canonicalSeries[0]?.pairs || [];
      positives = referencePairs.filter(pair => pair.analysisLabel === 1).length;
      negatives = referencePairs.filter(pair => pair.analysisLabel === 0).length;
      legendLabels = canonicalSeries.map(s => s.name);
      legendMetricLabels = seriesAnalyses.map(analysis => formatRocLegendMetricLabel(analysis, graphType));
    }
    if(!reusableAnalysis){
      renderRocStatsAdvisor({ session: drawSession, refs: drawRefs, tabId: drawTabId });
    }
    ensureLabelColors(legendLabels, drawSession);
    // Keep curve-performance estimates attached to their series in the legend.
    // This is derived presentation state only; the underlying statistics remain
    // canonical in the tab-owned analysis/session state.
    state.analysisSignature = analysisSignature;

    const plotEl = drawRefs.plotDiv;
    plotEl.style.display = 'block';
    const baseWidth = Math.max(50, drawableFrame.width || 50);
    const height = Math.max(40, drawableFrame.height || 40);
    plotEl.style.position = 'relative';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(baseWidth));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', `0 0 ${baseWidth} ${height}`);
    svg.setAttribute('font-family', chartStyle.FONT_FAMILY);
    svg.dataset.fontScope = 'roc';
    svg.dataset.rocGraphType = graphType;
    console.debug('Debug: roc svg dataset scope assigned', { scope: svg.dataset.fontScope }); // Debug: svg font scope tagging
    chartStyle.prepareSvg(svg, { scopeId: 'roc' });
    stampRocParameterObservables(svg, drawSession);
    framePublication = Shared.framePublication.stage({
      container: plotEl,
      frame: svg,
      publishedId: 'rocSvg',
      component: 'roc',
      tabId: drawTabId,
      canCommit: () => execution?.isCurrent?.() !== false
        && Number(getRocDrawRuntime(drawSession).generation || 0) === Number(meta?.drawGeneration || 0)
        && (!drawSession || isRocSessionActive(drawSession))
    });
    if(drawSession?.timers){
      cleanupRocFramePublication(drawSession);
      drawSession.timers.framePublication = framePublication;
    }
    const commitRocFrame = () => {
      if(framePublication?.state === 'committed'){
        return true;
      }
      return framePublication?.commit?.() === true;
    };

    ensureRocLegendControlPlacement();
    const showLegend = controls.showLegend !== false;
    console.debug('Debug: roc showLegend state',{ showLegend });
    const rocFontStyles = exportFontStyles('roc', { tabId: drawTabId });
    const legendEntries = showLegend ? legendLabels.map((label, index) => {
      const color = state.labelColors[label] || DEFAULT_SCATTER_COLORS[index % DEFAULT_SCATTER_COLORS.length];
      return {
        label: controls.legendShowMetrics === false ? label : (legendMetricLabels[index] || label),
        fill: color, key: label, editable: true,
        swatch: {
          type: 'line-marker', marker: { visible: false },
          line: {
            stroke: color,
            strokeWidth: Number.isFinite(Number(state.labelStrokeWidth[label])) ? Number(state.labelStrokeWidth[label]) : borderWidthPx,
            opacity: state.labelOpacity[label] ?? 1,
            dasharray: rocPatternToDasharray(sanitizeRocLinePattern(state.labelLinePattern[label] || 'solid'))
          }
        }
      };
    }) : [];
    const legendLayout = chartStyle.computeLegendLayout({
      entries: legendEntries,
      legendLayout: controls.legendLayout,
      fontStyles: rocFontStyles,
      svgBox: drawRefs.svgBox,
      fontSize,
      viewportHeight: height,
      scaleInfo: styleScaleInfo,
      strokeWidth: borderWidthPx,
      swatchAlign: 'first-line',
      rowGap: Math.max(10, Math.round(fontSize * 0.6)),
      onSwatchClick: ({ entry, swatch, event }) => {
        const labelKey = entry?.key || entry?.label;
        if(!labelKey || !swatch){ return; }
        if(event){ event.stopPropagation(); }
        const currentColor = state.labelColors[labelKey] || entry.fill;
        let previousColor = currentColor;
        Shared.openColorPicker({
          anchor: swatch,
          color: currentColor,
          onInput(value){
            previousColor = typeof value === 'string' && value ? value : previousColor;
            applyRocLabelColor(labelKey, value);
            console.debug('Debug: ROC legend color input',{ label: labelKey, color: value });
          },
          onChange(value){
            const nextValue = typeof value === 'string' && value ? value : previousColor;
            if(nextValue === previousColor){
              return;
            }
            applyRocLabelColor(labelKey, nextValue);
            recordRocChange(`roc:legend-color:${labelKey}`, previousColor, nextValue, val => applyRocLabelColor(labelKey, val));
            previousColor = nextValue;
          }
        });
      }
    });
    const legendRenderer = legendLayout.renderer || { entries: [], rowGap: 0, swatchSize: 0, swatchGap: 0, baselineOffset: 0 };
    const legendVisible = showLegend && legendRenderer.entries.length > 0;
    const legendWidth = legendVisible ? legendLayout.legendWidthForMargin : 0;
    const width = baseWidth;
    console.debug('Debug: roc legend layout metrics',{
      legendWidth,
      legendGap: legendLayout.legendGapPx,
      legendCount: legendRenderer.entries.length,
      legendVisible
    });
    const buildTicks = (count) => {
      const steps = Math.max(count - 1, 1);
      const list = Array.from({ length: steps + 1 }, (_, idx) => {
        if(steps === 0) return 0;
        const value = idx / steps;
        return Number(value.toFixed(4));
      });
      if(list[list.length - 1] !== 1){
        list[list.length - 1] = 1;
      }
      return list;
    };
    let tickCount = chartStyle.estimateTickCount(Math.min(baseWidth, height), { axis: graphType, fallback: 6, min: 3, max: 11 });
    const rocAxisFormatOptions = { notation: 'auto', maxDecimals: 2 };
    const drawAxisSettings = ensureAxisSettings(drawSession);
    const xTickMultiplier = Number(drawAxisSettings.x?.tickLabelMultiplier) || 1;
    const yTickMultiplier = Number(drawAxisSettings.y?.tickLabelMultiplier) || 1;
    let formatTickX = chartStyle.createAxisTickFormatter([], rocAxisFormatOptions);
    let formatTickY = chartStyle.createAxisTickFormatter([], rocAxisFormatOptions);
    const xTickMeasureFont = (chartStyle && typeof chartStyle.resolveScopedLabelMeasureFont === 'function')
      ? chartStyle.resolveScopedLabelMeasureFont({ styles: rocFontStyles, role: 'xTick', fallbackPx: fontSize }).fontSpec
      : chartStyle.makeFont(fontSize);
    const yTickMeasureFont = (chartStyle && typeof chartStyle.resolveScopedLabelMeasureFont === 'function')
      ? chartStyle.resolveScopedLabelMeasureFont({ styles: rocFontStyles, role: 'yTick', fallbackPx: fontSize }).fontSpec
      : chartStyle.makeFont(fontSize);
    const tickFont = yTickMeasureFont;
    const generatedXAxisLabel = graphType === 'roc' ? 'False Positive Rate' : 'Recall';
    const generatedYAxisLabel = graphType === 'roc' ? 'True Positive Rate' : 'Precision';
    const xAxisTitleKey = `${graphType}.x`;
    const yAxisTitleKey = `${graphType}.y`;
    const axisTitleOverrides = normalizeRocAxisTitleOverrides(drawSession?.state?.axisTitleOverrides || state.axisTitleOverrides);
    const xAxisLabel = Object.prototype.hasOwnProperty.call(axisTitleOverrides, xAxisTitleKey)
      ? axisTitleOverrides[xAxisTitleKey]
      : generatedXAxisLabel;
    const yAxisLabel = Object.prototype.hasOwnProperty.call(axisTitleOverrides, yAxisTitleKey)
      ? axisTitleOverrides[yAxisTitleKey]
      : generatedYAxisLabel;
    const hasYTitle = yAxisLabel.trim().length > 0;
    const manualIntervalX = getAxisTickInterval('x');
    const manualIntervalY = getAxisTickInterval('y');
    const manualXTicks = buildManualTicksNormalized(manualIntervalX)?.ticks || null;
    const manualYTicks = buildManualTicksNormalized(manualIntervalY)?.ticks || null;
    let xTicks = manualXTicks || buildTicks(tickCount);
    let yTicks = manualYTicks || buildTicks(tickCount);
    const refreshRocAxisTickFormatters = () => {
      const xFormatter = chartStyle.createAxisTickFormatter(xTicks.map(value => value * xTickMultiplier), rocAxisFormatOptions);
      const yFormatter = chartStyle.createAxisTickFormatter(yTicks.map(value => value * yTickMultiplier), rocAxisFormatOptions);
      formatTickX = value => xFormatter(value * xTickMultiplier);
      formatTickY = value => yFormatter(value * yTickMultiplier);
    };
    refreshRocAxisTickFormatters();
    let yTickLabels = yTicks.map(formatTickY);
    let xTickLabels = xTicks.map(formatTickX);
    let yLabelWidths = yTickLabels.map(lbl => chartStyle.measureText(lbl, tickFont));
    let maxYLabelWidth = Math.max(...yLabelWidths, 0);
    let cartesianMarginRequirements = chartStyle.computeCartesianMarginRequirements({
      fontSize, maxYLabelWidth, hasYTitle, axisMetrics, xTickLabels, xTickMeasureFont
    });
    let margin = { ...cartesianMarginRequirements.baselineMargins };
    let plotWidth = Math.max(20, width - margin.left - margin.right);
    let plotHeight = Math.max(20, height - margin.top - margin.bottom);
    let bottomLayout = chartStyle.computeBottomLayout({
      labels: xTickLabels, fontSize, labelMeasureFont: xTickMeasureFont, plotWidth,
      baseBottom: margin.bottom, axisMetrics, preservePlotRail: true,
      manualLabelRotationAngleDeg: getXAxisTickLabelAngle(drawSession)
    });
    const ungutteredRight = margin.right;
    margin = applyRocDefaultXAxisGutter(margin, plotWidth, plotHeight, drawRefs.svgBox);
    const defaultGutterDelta = Math.max(0, margin.right - ungutteredRight);
    let requiredMargins = {
      ...cartesianMarginRequirements.requiredMargins,
      right: cartesianMarginRequirements.requiredMargins.right + defaultGutterDelta,
      bottom: Math.max(cartesianMarginRequirements.requiredMargins.bottom, bottomLayout.requiredBottom || margin.bottom)
    };
    const rocTitleBlocks = {
      graphTitle: chartStyle.resolveTitleBlockLayout({ text: state.titleText, role: 'graphTitle', styles: rocFontStyles, fallbackPx: fontSize }),
      xTitle: chartStyle.resolveTitleBlockLayout({ text: xAxisLabel, role: 'xTitle', styles: rocFontStyles, fallbackPx: fontSize }),
      yTitle: chartStyle.resolveTitleBlockLayout({ text: yAxisLabel, role: 'yTitle', styles: rocFontStyles, fallbackPx: fontSize })
    };
    plotWidth = Math.max(20, width - margin.left - margin.right);
    plotHeight = Math.max(20, height - margin.top - margin.bottom);
    for(let pass=0; pass<2; pass++){
      const refinedCount = chartStyle.estimateTickCount(Math.min(plotWidth, plotHeight), { axis: graphType, fallback: tickCount, min: 3, max: 11 });
      console.debug('Debug: roc tick target evaluation',{pass,tickCount,refinedCount,plotWidth,plotHeight, manualIntervalX, manualIntervalY});
      if((manualXTicks || manualYTicks) || refinedCount === tickCount){
        break;
      }
      tickCount = refinedCount;
      xTicks = manualXTicks || buildTicks(tickCount);
      yTicks = manualYTicks || buildTicks(tickCount);
      refreshRocAxisTickFormatters();
      yTickLabels = yTicks.map(formatTickY);
      xTickLabels = xTicks.map(formatTickX);
      yLabelWidths = yTickLabels.map(lbl => chartStyle.measureText(lbl, tickFont));
      maxYLabelWidth = Math.max(...yLabelWidths, 0);
      cartesianMarginRequirements = chartStyle.computeCartesianMarginRequirements({
        fontSize, maxYLabelWidth, hasYTitle, axisMetrics, xTickLabels, xTickMeasureFont
      });
      margin = { ...cartesianMarginRequirements.baselineMargins };
      plotWidth = Math.max(20, width - margin.left - margin.right);
      plotHeight = Math.max(20, height - margin.top - margin.bottom);
      bottomLayout = chartStyle.computeBottomLayout({
        labels: xTickLabels, fontSize, labelMeasureFont: xTickMeasureFont, plotWidth,
        baseBottom: margin.bottom, axisMetrics, preservePlotRail: true,
        manualLabelRotationAngleDeg: getXAxisTickLabelAngle(drawSession)
      });
      const loopUngutteredRight = margin.right;
      margin = applyRocDefaultXAxisGutter(margin, plotWidth, plotHeight, drawRefs.svgBox);
      const loopGutterDelta = Math.max(0, margin.right - loopUngutteredRight);
      requiredMargins = {
        ...cartesianMarginRequirements.requiredMargins,
        right: cartesianMarginRequirements.requiredMargins.right + loopGutterDelta,
        bottom: Math.max(cartesianMarginRequirements.requiredMargins.bottom, bottomLayout.requiredBottom || margin.bottom)
      };
      plotWidth = Math.max(20, width - margin.left - margin.right);
      plotHeight = Math.max(20, height - margin.top - margin.bottom);
    }
    console.debug('Debug: roc tick targets',{tickCount, tickSteps: Math.max(tickCount - 1, 1), xTickCount: xTicks.length, yTickCount: yTicks.length}); // Debug: ROC tick density summary
    const rocLayoutOwner = {
      tabId: drawTabId,
      component: 'roc',
      generation: Number(execution?.owner?.sessionGeneration) || null
    };
    const rocAspectData = drawRefs.svgBox?.dataset || {};
    const rocCartesianTransaction = rocAspectData.resizerAspectLocked === 'true'
      ? drawRefs.svgBox?.__sharedResizableBoxApi?.getCartesianLayoutTransaction?.({ resizePhase: meta?.resizePhase })
      : null;
    const lockedRocGeometry = rocAspectData.resizerAspectLocked === 'true'
      ? Shared.cartesianLayout?.resolveLockedRenderGeometry?.({
          userFrame: { width, height },
          transaction: rocCartesianTransaction
        })
      : null;
    if(lockedRocGeometry?.valid === true){
      margin = { ...lockedRocGeometry.margins };
      plotWidth = lockedRocGeometry.plotRect.width;
      plotHeight = lockedRocGeometry.plotRect.height;
    }
    let rocCartesianPlan = Shared.cartesianLayout?.planCartesianLayout?.({
      owner: rocLayoutOwner,
      userFrame: { width, height },
      baselineMargins: margin,
      requiredMargins,
      titleBlocks: rocTitleBlocks,
      auxiliaryReserves: [],
      externalExtensions: { right: legendWidth },
      orientation: 'normal',
      lock: {
        enabled: rocAspectData.resizerAspectLocked === 'true',
        targetRatio: Number(rocAspectData.resizerCartesianPlotRatio) || null,
        drive: rocAspectData.resizerLastAxis === 'x' ? 'width' : (rocAspectData.resizerLastAxis === 'y' ? 'height' : 'both')
      },
      minimumPlot: { width: 20, height: 20 },
      rounding: { mode: 'none', precision: 6 }
    }) || null;
    if(rocCartesianPlan && drawAxisSettings.prismAxisTargetPx){
      const outcome = Shared.cartesianLayout.applyAxisLengthTarget({
        plan: rocCartesianPlan, target: drawAxisSettings.prismAxisTargetPx,
        frame: { width, height }, svgBox: drawRefs.svgBox, reason: 'roc-prism-axis-length-import',
        owner: rocLayoutOwner
      });
      if(outcome === 'invalid'){
        drawSession.state.axisSettings.prismAxisTargetPx = null;
        state.axisSettings.prismAxisTargetPx = null;
      }
      if(outcome === 'applied'){
        scheduleRocDrawForSession(drawSession, { force: true, reason: 'roc-prism-axis-length-followup',
          renderImpact: 'layout', tabId: drawSession.tabId });
        return false;
      }
    }
    if(rocCartesianPlan){
      margin = {
        left: rocCartesianPlan.plotRect.x,
        top: rocCartesianPlan.plotRect.y,
        right: width - rocCartesianPlan.plotRect.x - rocCartesianPlan.plotRect.width,
        bottom: height - rocCartesianPlan.plotRect.y - rocCartesianPlan.plotRect.height
      };
      plotWidth = rocCartesianPlan.plotRect.width;
      plotHeight = rocCartesianPlan.plotRect.height;
    }
    const rocTitleShiftX = rocCartesianPlan?.plotTranslation?.x || 0;
    const rocTitleShiftY = rocCartesianPlan?.plotTranslation?.y || 0;
    const rocMultilineSettleSides = Shared.cartesianLayout?.resolveMultilineTitleOverflowSides?.(rocTitleBlocks, 'normal') || [];
    // Match Survival: a Cartesian plot keeps its canonical plot rail, then
    // publishes labels and legends through the full outward content envelope.
    // ROC's legacy legend-only viewport deliberately ignored negative label
    // bounds, clipping its baseline-positioned Y title at the left edge.
    const legendViewport = chartStyle.stageGraphContentViewport({
      svgBox: drawRefs.svgBox,
      plot: plotEl,
      svg,
      baseWidth: width,
      baseHeight: height,
      rightWidth: rocCartesianPlan?.contentEnvelope?.extensionRight || legendWidth,
      leftWidth: rocCartesianPlan?.contentEnvelope?.extensionLeft || 0,
      topHeight: rocCartesianPlan?.contentEnvelope?.extensionTop || 0,
      bottomHeight: rocCartesianPlan?.contentEnvelope?.extensionBottom || 0,
      legendWidth,
      settleContentBounds: rocMultilineSettleSides.length > 0,
      settleContentBoundsSides: rocMultilineSettleSides
    });
    console.debug('Debug: roc layout',{margin,plotWidth,plotHeight,rotate:bottomLayout.shouldRotate,cartesianPlan:!!rocCartesianPlan});

    const xToPx = value => margin.left + plotWidth * value;
    const yToPx = value => margin.top + plotHeight * (1 - value);

    let axisPresentationGroups = null;
    function add(tag, attrs, text, options){
      const element = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([key, val]) => {
        element.setAttribute(key, String(val));
      });
      if(text != null){
        if(tag === 'text'){
          chartStyle.setSvgMathText(element, text);
        }else{
          element.textContent = text;
        }
      }
      const role = options?.axisRole
        || (typeof options?.role === 'string' && /^[xy](?:Tick|Title)$/.test(options.role) ? options.role[0] : null);
      const layer = options?.axisRole ? role
        : (typeof options?.role === 'string' && /^[xy]Title$/.test(options.role) ? `${role}Title` : role);
      (layer && axisPresentationGroups?.[layer] ? axisPresentationGroups[layer] : svg).appendChild(element);
      if(tag === 'text' && element){
        const role = options?.role || null;
        const key = options?.key || role || null;
        if(role || key){
          markFontEditable(element, role, key);
        }
      }
      return element;
    }

    if(showGrid){
      const gridSegments = [];
      xTicks.forEach(tick => {
        const x = xToPx(tick);
        gridSegments.push({ x1: x, y1: margin.top, x2: x, y2: margin.top + plotHeight });
      });
      yTicks.forEach(tick => {
        const y = yToPx(tick);
        gridSegments.push({ x1: margin.left, y1: y, x2: margin.left + plotWidth, y2: y });
      });
      const gridPathData = svgGeometry.buildCompoundLinePath?.(gridSegments) || '';
      if(gridPathData){
        add('path', Object.assign({ d: gridPathData, fill: 'none', 'data-grid-control': '1' }, gridStrokeAttrs));
      }
      console.debug('Debug: roc grid stroke scaled',{xTickCount: xTicks.length, yTickCount: yTicks.length, gridStrokeStyle});
    }

    const xTickNodes = [];
    const tickLen = axisMetrics.tickLength;
    const xMajorTickLength = getAxisMajorTickLength('x') ?? tickLen;
    const yMajorTickLength = getAxisMajorTickLength('y') ?? tickLen;
    const tickGap = axisMetrics.tickLabelGap;
    const minorTickStyle = chartStyle.resolveMinorTickStyle({ tickLength: tickLen, strokeWidth: axisStrokeWidth });
    const xDomainMin = xTicks.length ? Math.min(...xTicks, 0) : 0;
    const xDomainMax = xTicks.length ? Math.max(...xTicks, 1) : 1;
    const yDomainMin = yTicks.length ? Math.min(...yTicks, 0) : 0;
    const yDomainMax = yTicks.length ? Math.max(...yTicks, 1) : 1;
    const minorSubdivisionsX = chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings('x', drawSession)?.minorTickSubdivisions);
    const minorSubdivisionsY = chartStyle.normalizeMinorTickCount(getOwnedMinorTickSettings('y', drawSession)?.minorTickSubdivisions);
    const minorTicksX = (getOwnedMinorTickSettings('x', drawSession)?.minorTicks === true)
      ? chartStyle.computeMinorTickPositions({
          axisLengthPx: plotWidth,
          majorTicks: xTicks,
          min: xDomainMin,
          max: xDomainMax,
          scale: 'linear',
          displayMultiplier: xTickMultiplier,
          extent: getOwnedMinorTickSettings('x', drawSession)?.minorTickExtent,
          subdivisions: minorSubdivisionsX,
          spacing: getOwnedMinorTickSettings('x', drawSession)?.minorTickSpacing,
          notation: getOwnedMinorTickSettings('x', drawSession)?.notation
        })
      : [];
    const minorTicksY = (getOwnedMinorTickSettings('y', drawSession)?.minorTicks === true)
      ? chartStyle.computeMinorTickPositions({
          axisLengthPx: plotHeight,
          majorTicks: yTicks,
          min: yDomainMin,
          max: yDomainMax,
          scale: 'linear',
          displayMultiplier: yTickMultiplier,
          extent: getOwnedMinorTickSettings('y', drawSession)?.minorTickExtent,
          subdivisions: minorSubdivisionsY,
          spacing: getOwnedMinorTickSettings('y', drawSession)?.minorTickSpacing,
          notation: getOwnedMinorTickSettings('y', drawSession)?.notation
        })
      : [];

    const axisPresentationPlan = Shared.cartesianAxisPresentation.plan(axisPresentation2d, {
      plotRect: { x: margin.left, y: margin.top, width: plotWidth, height: plotHeight },
      xTicks: xTicks.map(xToPx), yTicks: yTicks.map(yToPx),
      xUnitPx: plotWidth, yUnitPx: plotHeight,
      xMinorTicks: minorTicksX.map(xToPx), yMinorTicks: minorTicksY.map(yToPx),
      xTickLength: xMajorTickLength, yTickLength: yMajorTickLength,
      xMinorTickLength: minorTickStyle.length, yMinorTickLength: minorTickStyle.length
    });
    axisPresentationGroups = Shared.cartesianAxisPresentation.createRoleGroups(svg, axisPresentation2d, {
      gap: axisPresentationPlan?.offsets.x || 0
    });
    Shared.cartesianAxisPresentation.paint(axisPresentationPlan, {
      parent: axisPresentationGroups?.scope || svg, stroke: axisStroke, strokeWidth: axisStrokeWidth
    });

    // ROC axes are normalized units, so the spine is the plot rail itself: a
    // major tick may stop short of 0/1 and must never shorten the axis.
    let axisXStart = xToPx(0);
    let axisXEnd = xToPx(1);
    let axisYStart = yToPx(1);
    let axisYEnd = yToPx(0);
    if(axisXStart === axisXEnd){ axisXStart = margin.left; axisXEnd = margin.left + plotWidth; }
    if(axisYStart === axisYEnd){ axisYStart = margin.top; axisYEnd = margin.top + plotHeight; }
    console.debug('Debug: roc axis span', { axisXStart, axisXEnd, axisYStart, axisYEnd });
    const axisControlConfig = axis => buildRocAxisControlConfig(axis, drawSession, {
      effectiveTickInterval: (() => {
        const ticks = axis === 'x' ? xTicks : yTicks;
        return ticks.length > 1 ? Math.abs(Number(ticks[1]) - Number(ticks[0])) : null;
      })()
    });
    const xAxisLine = add('line', {x1: axisXStart, y1: margin.top + plotHeight, x2: axisXEnd, y2: margin.top + plotHeight, stroke: axisStroke, 'stroke-linecap': 'square', 'stroke-width': axisStrokeWidth}, null, { axisRole: 'x' });
    if(axisControls && typeof axisControls.registerAxisElement === 'function'){
      if(axisPresentationPlan.visible.x) axisControls.registerAxisElement(xAxisLine, axisControlConfig('x'));
    }
    const yAxisLine = add('line', {x1: margin.left, y1: axisYStart, x2: margin.left, y2: axisYEnd, stroke: axisStroke, 'stroke-linecap': 'square', 'stroke-width': axisStrokeWidth}, null, { axisRole: 'y' });
    if(axisControls && typeof axisControls.registerAxisElement === 'function'){
      if(axisPresentationPlan.visible.y) axisControls.registerAxisElement(yAxisLine, axisControlConfig('y'));
    }
    console.debug('Debug: roc axes stroke scaled',{axisStrokeWidthBase, axisStrokeWidth, axisStroke});
    // Additional frame edges and secondary ticks are painted by the common
    // 2D presentation plan above. Data curves remain in their existing layer.

    if(graphType === 'roc'){
      const reference = drawAxisSettings.referenceLine;
      if(reference?.visible !== false){
        const values = rocReferenceControlValues(reference);
        const style = Shared.axisExtras.getLineStyle({linePattern: values.pattern, lineWidth: values.width});
        // Preserve the established ROC chance-diagonal dash cadence for both
        // old archives and an explicitly selected dashed line.
        const dasharray = style.linePattern === 'dashed' ? '4,4' : style.strokeDasharray;
        add('line', {x1: margin.left, y1: margin.top + plotHeight, x2: margin.left + plotWidth, y2: margin.top,
          stroke: values.color, 'stroke-width': values.width, 'stroke-opacity': values.opacity,
          'stroke-dasharray': dasharray || 'none', 'stroke-linecap': style.strokeLinecap,
          'data-roc-reference-line': '1'});
      }
    }else{
      const base = positives / Math.max(1, positives + negatives);
      add('line', {x1: margin.left, y1: yToPx(base), x2: margin.left + plotWidth, y2: yToPx(base), stroke: '#888', 'stroke-dasharray': '4,4'});
      console.debug('Debug: ROC PR baseline',{base});
    }

    if(minorTicksX.length){
      minorTicksX.forEach(value => {
        const x = xToPx(value);
        add('line',{
          x1: x,
          y1: margin.top + plotHeight,
          x2: x,
          y2: margin.top + plotHeight + (axisPresentation2d.frameStyle === 'inward' ? -minorTickStyle.length : minorTickStyle.length),
          stroke: axisStroke,
          'stroke-width': minorTickStyle.strokeWidth,
          'stroke-linecap': minorTickStyle.strokeLinecap,
          opacity: minorTickStyle.opacity,
          'data-axis-minor-tick': 'x',
          'data-roc-axis-minor-target': '1'
        }, null, { axisRole: 'x' });
      });
    }
    xTicks.forEach(tick => {
      const x = xToPx(tick);
      add('line', {x1: x, y1: margin.top + plotHeight, x2: x, y2: margin.top + plotHeight + (axisPresentation2d.frameStyle === 'inward' ? -xMajorTickLength : xMajorTickLength), stroke: axisStroke, 'stroke-width': axisStrokeWidth, 'data-roc-axis-style-target': '1'}, null, { axisRole: 'x' });
      const extra = Shared.computeAxisLabelYOffset ? Shared.computeAxisLabelYOffset(fontSize, xMajorTickLength, tickGap) : 0;
      const txt = add('text', {x, y: margin.top + plotHeight + xMajorTickLength + tickGap + extra, 'text-anchor': 'middle', 'font-size': fontSize, fill: chartStyle.TEXT_COLOR}, formatTickX(tick), { role: 'xTick' });
      Shared.applyTextBaseline && Shared.applyTextBaseline(txt, 'hanging', fontSize);
      xTickNodes.push(txt);
    });
    chartStyle.applyLabelOrientation(xTickNodes, chartStyle.resolveXAxisLabelOrientation(bottomLayout, getXAxisTickLabelAngle(drawSession)));
    if(minorTicksY.length){
      minorTicksY.forEach(value => {
        const y = yToPx(value);
        add('line',{
          x1: margin.left + (axisPresentation2d.frameStyle === 'inward' ? minorTickStyle.length : -minorTickStyle.length),
          y1: y,
          x2: margin.left,
          y2: y,
          stroke: axisStroke,
          'stroke-width': minorTickStyle.strokeWidth,
          'stroke-linecap': minorTickStyle.strokeLinecap,
          opacity: minorTickStyle.opacity,
          'data-axis-minor-tick': 'y',
          'data-roc-axis-minor-target': '1'
        }, null, { axisRole: 'y' });
      });
    }
    yTicks.forEach(tick => {
      const y = yToPx(tick);
      add('line', {x1: margin.left + (axisPresentation2d.frameStyle === 'inward' ? yMajorTickLength : -yMajorTickLength), y1: y, x2: margin.left, y2: y, stroke: axisStroke, 'stroke-width': axisStrokeWidth, 'data-roc-axis-style-target': '1'}, null, { axisRole: 'y' });
      add('text', {x: margin.left - (yMajorTickLength + tickGap), y, 'text-anchor': 'end', 'font-size': fontSize, 'dominant-baseline': 'middle', fill: chartStyle.TEXT_COLOR}, formatTickY(tick), { role: 'yTick' });
    });
    console.debug('Debug: roc ticks stroke scaled',{xTickCount: xTicks.length, yTickCount: yTicks.length, axisStrokeWidth});

    const defaultXLabelX = margin.left + plotWidth / 2;
    const defaultXLabelY = margin.top + plotHeight + bottomLayout.titleOffset;
    const xLabelPos = state.labelPositions?.xLabel;

    // Convert relative positions to absolute if needed for xLabel
    let absoluteXLabelX = defaultXLabelX;
    let absoluteXLabelY = defaultXLabelY;
    if (xLabelPos) {
      if (xLabelPos.relX !== undefined && xLabelPos.relY !== undefined) {
        // Use relative positioning
        absoluteXLabelX = margin.left + xLabelPos.relX * plotWidth;
        absoluteXLabelY = margin.top + plotHeight + xLabelPos.relY * bottomLayout.titleOffset;
      } else if (xLabelPos.x !== undefined && xLabelPos.y !== undefined) {
        // Use saved absolute positioning when no relative anchor is present
        absoluteXLabelX = xLabelPos.x;
        absoluteXLabelY = xLabelPos.y;
      }
    }

    const xText = add('text', {
      x: absoluteXLabelX,
      y: absoluteXLabelY,
      'text-anchor': 'middle',
      'font-size': fontSize,
      fill: chartStyle.TEXT_COLOR
    }, xAxisLabel, { role: 'xTitle', key: 'xTitle' });
    xText.dataset.rocAxisTitleKey = xAxisTitleKey;
    xText.dataset.rocAxisGeneratedLabel = generatedXAxisLabel;
    Shared.cartesianAxisPresentation?.positionTitle?.(xText, 'xLabel', xLabelPos, { x: margin.left, y: margin.top, width: plotWidth, height: plotHeight }, axisStrokeWidth);
    bindRocAxisTitleInlineInteraction(xText, drawSession);
    // Enable drag for x-axis label
    if(typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(xText, svg, {
        positionKey: 'xLabel',
        positionMetrics: {
          xOrigin: margin.left,
          xScale: Math.max(plotWidth, 1),
          yOrigin: margin.top + plotHeight,
          yScale: Math.max(bottomLayout.titleOffset, 1)
        },
        onDragEnd: pos => {
          // Store both absolute and relative positions for xLabel
          const relX = (pos.x - margin.left) / plotWidth;
          const relY = (pos.y - (margin.top + plotHeight)) / bottomLayout.titleOffset;
          patchRocLabelPosition(drawSession, 'xLabel', {
            x: pos.x,
            y: pos.y,
            relX: relX,
            relY: relY
          }, { reason: 'roc-x-label-position' });
          console.debug('Debug: roc x-label position saved', { absolute: pos, relative: { relX, relY } });
        }
      });
    }

    const yLabelOffsetSpan = (maxYLabelWidth + yMajorTickLength + tickGap + axisMetrics.axisTitleGap + fontSize * 0.5);
    const defaultYLabelX = margin.left - yLabelOffsetSpan - rocTitleShiftX;
    const defaultYLabelY = margin.top + plotHeight / 2;
    const yLabelPos = state.labelPositions?.yLabel;

    // Convert relative positions to absolute if needed for yLabel
    let absoluteYTextX = defaultYLabelX;
    let absoluteYTextY = defaultYLabelY;
    if (yLabelPos) {
      if (yLabelPos.relX !== undefined && yLabelPos.relY !== undefined) {
        // Use relative positioning
        absoluteYTextX = margin.left + yLabelPos.relX * yLabelOffsetSpan - rocTitleShiftX;
        absoluteYTextY = margin.top + yLabelPos.relY * plotHeight;
      } else if (yLabelPos.x !== undefined && yLabelPos.y !== undefined) {
        // Use saved absolute positioning when no relative anchor is present
        absoluteYTextX = yLabelPos.x;
        absoluteYTextY = yLabelPos.y;
      }
    }

    const yText = add('text', {
      x: absoluteYTextX,
      y: absoluteYTextY,
      'text-anchor': 'middle',
      'font-size': fontSize,
      transform: `rotate(-90 ${absoluteYTextX} ${absoluteYTextY})`,
      fill: chartStyle.TEXT_COLOR
    }, yAxisLabel, { role: 'yTitle', key: 'yTitle' });
    yText.dataset.rocAxisTitleKey = yAxisTitleKey;
    yText.dataset.rocAxisGeneratedLabel = generatedYAxisLabel;
    Shared.cartesianAxisPresentation?.positionTitle?.(yText, 'yLabel', yLabelPos, { x: margin.left, y: margin.top, width: plotWidth, height: plotHeight }, axisStrokeWidth);
    bindRocAxisTitleInlineInteraction(yText, drawSession);
    // Enable drag for y-axis label
    if(typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(yText, svg, {
        positionKey: 'yLabel',
        positionMetrics: {
          xOrigin: margin.left - rocTitleShiftX,
          xScale: Math.max(yLabelOffsetSpan, 1),
          yOrigin: margin.top,
          yScale: Math.max(plotHeight, 1)
        },
        onDragEnd: pos => {
          // Store both absolute and relative positions for yLabel
          const relX = (pos.x - margin.left + rocTitleShiftX) / yLabelOffsetSpan;
          const relY = (pos.y - margin.top) / plotHeight;
          patchRocLabelPosition(drawSession, 'yLabel', {
            x: pos.x,
            y: pos.y,
            relX: relX,
            relY: relY
          }, { reason: 'roc-y-label-position' });
          console.debug('Debug: roc y-label position saved', { absolute: pos, relative: { relX, relY } });
        }
      });
    }

    const titleY = Math.max(fontSize * 1.6, (margin.top - rocTitleShiftY) * 0.5);
    const defaultTitle = getDefaultRocTitle(graphType);
    const titleValue = state.titleText != null ? String(state.titleText) : defaultTitle;
    const defaultTitleX = margin.left + plotWidth / 2;
    const defaultTitleY = titleY;
    const titlePos = state.labelPositions?.title;

    // Convert relative positions to absolute if needed
    let absoluteTitleX = defaultTitleX;
    let absoluteTitleY = defaultTitleY;
    if (titlePos) {
      if (titlePos.relX !== undefined && titlePos.relY !== undefined) {
        // Use relative positioning
        absoluteTitleX = margin.left + titlePos.relX * plotWidth;
        absoluteTitleY = titlePos.relY * plotHeight;
      } else if (titlePos.x !== undefined && titlePos.y !== undefined) {
        // Use saved absolute positioning when no relative anchor is present
        absoluteTitleX = titlePos.x;
        absoluteTitleY = titlePos.y;
      }
    }

    const titleNode = add('text', {
      x: absoluteTitleX,
      y: absoluteTitleY,
      'text-anchor': 'middle',
      'font-size': fontSize,
      fill: chartStyle.TEXT_COLOR
    }, titleValue, { role: 'graphTitle', key: 'graphTitle' });
    Shared.cartesianAxisPresentation?.positionTitle?.(titleNode, 'title', titlePos, { x: margin.left, y: margin.top, width: plotWidth, height: plotHeight }, axisStrokeWidth);
    bindRocTitleInlineInteraction(titleNode, drawSession);
    // Enable drag for title
    if(typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(titleNode, svg, {
        positionMetrics: {
          xOrigin: margin.left,
          xScale: plotWidth,
          yOrigin: 0,
          yScale: plotHeight
        },
        onDragEnd: pos => {
          // Store both absolute and relative positions
          const relX = (pos.x - margin.left) / plotWidth;
          const relY = pos.y / plotHeight;
          patchRocLabelPosition(drawSession, 'title', {
            x: pos.x,
            y: pos.y,
            relX: relX,
            relY: relY
          }, { reason: 'roc-title-position' });
          console.debug('Debug: roc title position saved', { absolute: pos, relative: { relX, relY } });
        }
      });
    }

    let stats = reusableAnalysis?.stats || [];
    let allPairs = reusableAnalysis?.allPairs || [];

    if(!reusableAnalysis){
      stats = [];
      allPairs = [];
    }
    for(let seriesIndex = 0; seriesIndex < seriesAnalyses.length; seriesIndex += 1){
      const analysis = seriesAnalyses[seriesIndex];
      const serie = analysis.serie;
      const rankedCurve = analysis.rankedCurve;
      const rankedPairs = rankedCurve.sorted;
      const points = rankedCurve.points;
      if(!reusableAnalysis){
        allPairs.push(rankedPairs);
        const auc = rankedCurve.metric;
        const avgPrecision = graphType === 'pr' ? rankedCurve.metric : undefined;
        const analysisThresholdRows = buildRocThresholdMetricsTable(
          rankedPairs,
          analysisAlpha,
          intervalPlan.profiles[seriesIndex].rateCiMethod
        );
        const selectedCutoff = graphType === 'roc' ? selectYoudenThreshold(analysisThresholdRows) : selectMaximumF1Threshold(analysisThresholdRows);
        const thresholdRows = analysisThresholdRows.map(row => ({
          ...row,
          analysisThreshold: row.threshold,
          threshold: rocOriginalThreshold(row.threshold, classification.scoreDirection),
          cutoffOperator: rocCutoffOperator(classification.scoreDirection)
        }));
        const aucUncertainty = analysis.aucUncertainty;

        stats.push({
          name: serie.name,
          auc,
          avgPrecision,
          aucSe: aucUncertainty?.se,
          aucCiLow: aucUncertainty?.ciLow,
          aucCiHigh: aucUncertainty?.ciHigh,
          ciLevel: 1 - analysisAlpha,
          aucCiMethod: aucUncertainty?.ciMethod,
          aucVarianceMethod: aucUncertainty?.varianceMethod,
          rateCiMethod: analysisThresholdRows[0]?.rateCiMethod,
          aucZ: aucUncertainty?.mannWhitneyZ,
          positiveCount: Number(rankedCurve.positives) || 0,
          negativeCount: Number(rankedCurve.negatives) || 0,
          thr: Number.isFinite(selectedCutoff?.threshold)
            ? rocOriginalThreshold(selectedCutoff.threshold, classification.scoreDirection)
            : NaN,
          cutoffOperator: rocCutoffOperator(classification.scoreDirection),
          cutoffRule: Number.isFinite(selectedCutoff?.threshold)
            ? `Score ${rocCutoffOperator(classification.scoreDirection)} ${formatRocDecimal(rocOriginalThreshold(selectedCutoff.threshold, classification.scoreDirection), 3)}`
            : null,
          positiveClass: classification.positiveClass,
          negativeClass: classification.negativeClass,
          scoreDirection: classification.scoreDirection,
          thresholdMethod: graphType === 'roc' ? 'Youden index' : 'maximum F1 score',
          youden: selectedCutoff?.youden,
          accuracy: selectedCutoff?.accuracy,
          accuracyCi: selectedCutoff?.accuracyCi,
          lrPositiveCi: selectedCutoff?.lrPositiveCi,
          lrNegativeCi: selectedCutoff?.lrNegativeCi,
          precision: selectedCutoff?.ppv,
          recall: selectedCutoff?.sensitivity,
          specificity: selectedCutoff?.specificity,
          npv: selectedCutoff?.npv,
          lrPositive: selectedCutoff?.lrPositive,
          lrNegative: selectedCutoff?.lrNegative,
          f1: selectedCutoff?.f1,
          pVal: graphType === 'roc' ? aucUncertainty?.pValue : NaN,
          pMethod: graphType === 'roc' ? aucUncertainty?.pMethod : null,
          pRequestedMethod: graphType === 'roc' ? aucUncertainty?.pRequestedMethod : null,
          pFallbackReason: graphType === 'roc' ? aucUncertainty?.pFallbackReason : null,
          mannWhitneyU: graphType === 'roc' ? aucUncertainty?.mannWhitneyU : null,
          thresholdRows
        });
      }

      const color = state.labelColors[serie.name] || DEFAULT_SCATTER_COLORS[seriesIndex % DEFAULT_SCATTER_COLORS.length];
      // per-series stroke width and opacity (fall back to global borderWidthPx / full opacity)
      const seriesStrokeWidth = Number.isFinite(Number(state.labelStrokeWidth[serie.name])) ? Number(state.labelStrokeWidth[serie.name]) : borderWidthPx;
      const seriesOpacity = (state.labelOpacity && typeof state.labelOpacity[serie.name] !== 'undefined') ? Number(state.labelOpacity[serie.name]) : 1;
      let path = '';
      points.forEach((point, idx) => {
        const x = xToPx(point.x);
        const y = yToPx(point.y);
        path += `${idx ? 'L' : 'M'}${x} ${y}`;
      });
      const seriesPattern = sanitizeRocLinePattern(state.labelLinePattern?.[serie.name] || 'solid');
      const curveAttrs = {d: path, fill: 'none', stroke: color, 'stroke-width': seriesStrokeWidth, 'stroke-opacity': seriesOpacity, 'data-series': serie.name};
      const seriesDash = rocPatternToDasharray(seriesPattern);
      if(seriesDash){
        curveAttrs['stroke-dasharray'] = seriesDash;
      }
      const curveEl = add('path', curveAttrs);
      bindRocCurveFormatInteraction(curveEl, drawTabId);
      if(!(await checkpoint())){
        return false;
      }
    }
    if(meta.calculateStatistics === true && graphType === 'roc' && state.singleRocPMethod !== 'off'){
      commitRocSingleCurveInference(
        drawSession,
        captureRocSingleCurveInference(seriesAnalyses, singleCurveSignature)
      );
    }

    if(legendVisible){
      const defaultLegendY = margin.top + (legendRenderer.baselineOffset || 0);
      const legendPos = state.labelPositions?.legend;
      const plotRight = margin.left + plotWidth;
      const legendPosition = chartStyle.resolveLegendPosition(legendPos, {
        defaultX: width + legendLayout.legendGapPx,
        defaultY: defaultLegendY,
        reserveOriginX: width,
        reserveOriginY: margin.top,
        reserveScaleX: legendLayout.legendGapPx,
        reserveScaleY: plotHeight,
        legacyOriginX: plotRight,
        legacyOriginY: margin.top,
        legacyScaleX: legendLayout.legendGapPx,
        legacyScaleY: plotHeight
      });

      const legendGroup = legendRenderer.draw(svg,{
        x: legendPosition.x,
        y: legendPosition.y,
        canonicalX: legendPosition.canonicalX,
        canonicalY: legendPosition.canonicalY
      });
      if(legendGroup){
        bindRocLegendInteractions(legendGroup, svg, drawSession, {
          plotRight: legendPosition.originX,
          marginTop: legendPosition.originY,
          legendGapPx: legendPosition.scaleX,
          plotHeight: legendPosition.scaleY
        });
        const textNodes = legendGroup.querySelectorAll('text');
        legendRenderer.entries.forEach((entry, index) => {
          const textNode = textNodes[index];
          if(!textNode){ return; }
          markFontEditable(textNode,'legend',`legend-${index}`);
        });
      }
    }else{
      console.debug('Debug: roc legend skipped',{ legendVisible, entryCount: legendRenderer.entries.length });
    }

    const rocAxisOwnerTabId = drawSession?.tabId || drawTabId || getRocProjectionTabId() || null;
    Shared.visualProjection?.bind?.(
      svg.querySelectorAll('[data-axis-control="1"], [data-frame-edge], [data-roc-axis-style-target="1"]'),
      {
        component: 'roc',
        channel: 'axis',
        tabId: rocAxisOwnerTabId,
        strokeWidthBase: axisStrokeWidthBase,
        renderedStrokeWidth: axisStrokeWidth
      }
    );
    Shared.visualProjection?.bind?.(svg.querySelectorAll('[data-roc-axis-minor-target="1"]'), {
      component: 'roc',
      channel: 'axis',
      tabId: rocAxisOwnerTabId,
      strokeWidthBase: axisStrokeWidthBase,
      renderedStrokeWidth: minorTickStyle.strokeWidth
    });
    registerRocGridControlTarget(svg, { fallbackThickness: axisStrokeWidthBase });
    ensureGraphViewport(svg, {
      padding: Math.max(fontSize, 16),
      debugLabel: 'roc-graph',
      baseViewport: { width, height },
      fitContent: false
    });
    if(!(await checkpoint())){
      return false;
    }
    const measuredRocViewport = legendViewport.measure?.() || legendViewport.getViewport?.() || null;
    if(rocCartesianPlan && measuredRocViewport){
      rocCartesianPlan = Shared.cartesianLayout.planCartesianLayout({
        owner: rocLayoutOwner,
        userFrame: rocCartesianPlan.userFrame,
        baselineMargins: rocCartesianPlan.baselineMargins,
        requiredMargins: rocCartesianPlan.requiredMargins,
        titleBlocks: rocTitleBlocks,
        auxiliaryReserves: [],
        externalExtensions: { right: legendWidth },
        orientation: 'normal',
        lock: rocCartesianPlan.lock,
        minimumPlot: rocCartesianPlan.minimumPlot,
        contentBounds: measuredRocViewport.renderedContentBounds || {
          minX: measuredRocViewport.minX, minY: measuredRocViewport.minY,
          maxX: measuredRocViewport.maxX, maxY: measuredRocViewport.maxY
        },
        rounding: { mode: 'none', precision: 6 }
      });
    }
    const rocLayoutPublished = rocCartesianPlan
      ? Shared.cartesianLayout?.publishCartesianLayout?.(drawRefs.svgBox, rocCartesianPlan, {
          tabId: rocLayoutOwner.tabId, component: 'roc', generation: rocLayoutOwner.generation,
          resizePhase: meta?.resizePhase || null,
          canCommit: () => execution?.isCurrent?.() !== false
            && Number(getRocDrawRuntime(drawSession).generation || 0) === Number(meta?.drawGeneration || 0),
          projectionTarget: svg,
          commitFrame: () => commitRocFrame(),
          presentation: legendViewport
        })
      : false;
    if(rocCartesianPlan && !rocLayoutPublished){
      return false;
    }
    if(rocLayoutPublished && !rocGraphHidden && drawAxisSettings.prismAxisTargetPx
      && Shared.cartesianLayout.confirmPublishedAxisLengthTarget({
        svgBox: drawRefs.svgBox, svg, owner: rocLayoutOwner, target: drawAxisSettings.prismAxisTargetPx
      })){
      drawSession.state.axisSettings.prismAxisTargetPx = null;
      state.axisSettings.prismAxisTargetPx = null;
    }
    if(!rocCartesianPlan){
      if(!commitRocFrame()) return false;
      if(!rocGraphHidden){
        legendViewport.commit();
      }
    }
    chartStyle.publishPreparedFontSize(fontInfo, drawRefs.fontSizeVal);
    updateRocDrawRuntime(drawSession, runtime => {
      runtime.publishedGraphType = graphType;
      runtime.requestedGraphType = null;
    });

    if(!(await checkpoint())){
      return false;
    }
    const storedStatsPanelModel = selectRocStatsPanelModel(
      drawSession?.results?.statsPanelModel,
      drawSession?.state?.statsPanelModel,
      state.statsPanelModel
    );
    const preserveStatsPanel = !deferStatsPublication
      && meta.calculateStatistics !== true
      && !reusableAnalysis
      && state.statsPanelSignature === state.analysisSignature
      && rocStatsPanelModelHasContent(storedStatsPanelModel);
    if(!reusableAnalysis && !deferStatsPublication){
      if(preserveStatsPanel){
        restoreRocStatsPanelModel(storedStatsPanelModel, { session: drawSession, refs: drawRefs, tabId: drawTabId });
      }else{
        if(!renderRocStatsSummary(stats, graphType, {
          session: drawSession,
          refs: drawRefs,
          tabId: drawTabId,
          drawGeneration: meta?.drawGeneration
        })){
          return false;
        }

        // Publish the base panel before cooperative comparison work.
        state.statsPanelSignature = state.analysisSignature;
        if(drawSession?.state){
          drawSession.state.statsPanelSignature = state.statsPanelSignature;
        }
        captureRocStatsPanelModel(null, { session: drawSession, refs: drawRefs, tabId: drawTabId });
      }
    }

    // PR bootstrap/permutation comparison is cooperative and continues after
    // the base frame and its matching summary are visible.

    let diffResult = reusableAnalysis?.compareResultModel?.result || null;
    if(reusableAnalysis){
      state.compareResultModel = normalizeRocCompareResultModel(reusableAnalysis.compareResultModel || null);
      commitRocCompareStateToSession(drawSession, {
        compareSelection: input.compareSelection,
        diffMethod: state.compareResultModel?.diffMethod || state.diffMethod,
        compareResult: state.compareResultModel
      });
    }else if(series.length >= 2 && input.compareSelection){
      const compareSelection = input.compareSelection;
      const [i, j] = compareSelection.split(',').map(Number);
      const pairsA = allPairs[i];
      const pairsB = allPairs[j];
      const signature = buildRocCompareResultSignature({
        graphType,
        diffMethod: state.diffMethod,
        compareSelection,
        roleContext: signatureSource.roleContext,
        pairsA,
        pairsB,
        resamplingSeed: state.resamplingSeed,
        resamplingIterations: state.resamplingIterations,
        positiveClass: classification.positiveClass,
        negativeClass: classification.negativeClass,
        scoreDirection: classification.scoreDirection,
        alpha: analysisAlpha
      });
      const savedCompareResult = normalizeRocCompareResultModel(state.compareResultModel);
      if(savedCompareResult
        && savedCompareResult.signature === signature
        && savedCompareResult.graphType === graphType
        && savedCompareResult.diffMethod === state.diffMethod
        && savedCompareResult.compareSelection === compareSelection
        && savedCompareResult.resamplingSeed === state.resamplingSeed
        && savedCompareResult.resamplingIterations === state.resamplingIterations
        && savedCompareResult.displayText){
        diffResult = cloneSimple(savedCompareResult.result) || null;
      }else if(meta.calculateStatistics === true){
        if(graphType === 'roc' && state.diffMethod === 'delong'){
          diffResult = delongCurveDiff(pairsA, pairsB, analysisAlpha);
        }else if(state.diffMethod === 'bootstrap'){
          diffResult = await bootstrapCurveDiffCooperative(pairsA, pairsB, graphType, { seed: state.resamplingSeed, iterations: state.resamplingIterations, ciLevel:1-analysisAlpha }, checkpoint);
        }else if(state.diffMethod === 'permutation'){
          diffResult = await permutationCurveDiffCooperative(pairsA, pairsB, graphType, { seed: state.resamplingSeed, iterations: state.resamplingIterations }, checkpoint);
        }
        if(diffResult == null && state.diffMethod !== 'delong'){
          return false;
        }
      }
      if(diffResult){
        const compareDisplayText = formatRocCompareResultText(graphType, state.diffMethod, diffResult, { session: drawSession, tabId: drawTabId });
        state.compareResultModel = normalizeRocCompareResultModel({
          graphType,
          diffMethod: state.diffMethod,
          resamplingSeed: state.resamplingSeed,
          resamplingIterations: state.resamplingIterations,
          compareSelection,
          signature,
          displayText: compareDisplayText,
          result: diffResult
        });
        commitRocCompareStateToSession(drawSession, { compareSelection, diffMethod: state.diffMethod, compareResult: state.compareResultModel });
      }else{
        state.compareResultModel = null;
        commitRocCompareStateToSession(drawSession, { compareSelection, diffMethod: state.diffMethod, compareResult: null });
      }
      if(global.DEBUG_ROC){
        console.debug('Debug: ROC pair diff', {pair: [series[i].name, series[j].name], diffResult});
      }
    }else{
      state.compareResultModel = null;
      commitRocCompareStateToSession(drawSession, { compareSelection: input.compareSelection, compareResult: null });
    }
    if(!(await checkpoint())){
      return false;
    }
    const onPlotPresentation = buildRocOnPlotPresentation({
      seriesCount: series.length,
      graphType,
      stats,
      compareResultModel: state.compareResultModel,
      session: drawSession,
      refs: drawRefs
    });
    if(refs.showComparisonOnPlotLabel){
      refs.showComparisonOnPlotLabel.textContent = onPlotPresentation.label;
    }
    if(controls.showComparisonOnPlot && onPlotPresentation.lines.length){
      const statsFontSize = chartStyle.resolveStatsAnnotationFontMetrics(fontSize, { styles: rocFontStyles }).fontSizePx;
      const statsFrame = { originX: margin.left, originY: margin.top, width: plotWidth, height: plotHeight };
      const statsPosition = chartStyle.resolveStatsAnnotationPosition(
        normalizeRocLabelPositions(drawSession?.state?.labelPositions || state.labelPositions).stats,
        {
          x: margin.left + plotWidth - Math.max(6, fontSize * 0.6),
          y: margin.top + Math.max(fontSize * 1.2, 14)
        },
        statsFrame
      );
      chartStyle.renderStatsAnnotation(svg, {
        lines: onPlotPresentation.lines,
        x: statsPosition.x,
        y: statsPosition.y,
        textAnchor: 'end',
        fontSize: statsFontSize,
        fontScopeId: 'roc',
        tabId: drawSession?.tabId || null,
        className: 'roc-plot-stats',
        onDragEnd: pos => patchRocLabelPosition(
          drawSession,
          'stats',
          chartStyle.captureStatsAnnotationPosition(pos, statsFrame),
          { reason: 'roc-stats-position' }
        )
      });
    }
    if(!reusableAnalysis){
      if(!deferStatsPublication && !preserveStatsPanel){
        renderRocComparisonStatsPanel(stats, graphType, diffResult, {
          session: drawSession,
          refs: drawRefs,
          tabId: drawTabId,
          compareSelection: state.compareSelection,
          diffMethod: state.diffMethod,
          drawGeneration: meta?.drawGeneration
        });
        appendRocReportPanel(stats, graphType, diffResult, { session: drawSession, refs: drawRefs, tabId: drawTabId });
        state.statsPanelSignature = state.analysisSignature;
        captureRocStatsPanelModel(null, { session: drawSession, refs: drawRefs, tabId: drawTabId });
      }
      publishRocAnalysisModel(drawSession, {
        signature: state.analysisSignature,
        canonicalSeries,
        seriesAnalyses,
        referencePairs,
        positives,
        negatives,
        legendLabels,
        stats,
        allPairs,
        compareResultModel: state.compareResultModel
      });
    }
    captureRocSessionStateFromActive(drawSession, {
      reason: 'roc-draw-complete',
      captureStatsPanel: false
    });
    if(drawSession?.results){
      drawSession.results.curveEstimates = captureRocCurveEstimates(stats, analysisSignature);
    }
    persistRocDerivedResultsToOwnerPayload(drawSession, publicationOwner);
    state.layout?.syncPanels?.({ skipSchedule: true });
    if(!rocGraphHidden){
      syncRocAutoDrawNoticeWidth('draw');
    }
    syncRocStatsActionState(drawSession, graphType);
    Shared.prismAnalyses.completeNativeStatsImport(nativeStatsRequest);
    return true;
    }finally{
      framePublication?.cleanup();
      if(drawSession?.timers?.framePublication === framePublication){
        drawSession.timers.framePublication = null;
      }
    }
  }

  // PART: PERSISTENCE
  function getPayload(context = {}){
    const captureContext = Shared.componentLifecycle?.resolvePayloadCaptureContext?.('roc', context, {
      component: roc,
      projectedSession: projectedRocSession,
      root: state.root
    }) || null;
    const requestedTabId = captureContext?.requestedTabId
      || (typeof context?.tabId === 'string' && context.tabId.trim() ? context.tabId.trim() : null);
    const projectionTabId = captureContext?.projectionTabId || String(getRocProjectionTabId() || '').trim() || null;
    const requestedTab = captureContext?.requestedTab || context?.tab || null;
    const canCaptureLive = captureContext?.canCaptureLive === true || !requestedTabId;
    if(!canCaptureLive){
      // Inactive owners can accept canonical edits without mounting their
      // cached session. Only the admitted live projection may be captured.
      return cloneSimple(requestedTab?.payload) || null;
    }
    const ownerTabId = requestedTabId || getRocWorkspaceActiveTabId() || projectionTabId || null;
    // Payload capture is a read boundary. The active owner is already projected;
    // applying it here rebuilds controls and statistics cards during ordinary save
    // or recovery capture.
    const payloadSession = bindRocSessionForTab(ownerTabId, {
      reason: 'roc-get-payload-bind-active-owner'
    }, { apply: false, syncUi: false });
    if(!payloadSession){ return cloneSimple(requestedTab?.payload) || null; }
    refreshRocActiveDomRefsForSession(payloadSession, { reason: 'roc-get-payload' });
    syncRocRuntimeControlsFromDom(payloadSession);
    captureRocSessionStateFromActive(payloadSession, {
      reason: 'roc-get-payload-canonicalize',
      captureStatsPanel: true,
      syncControls: false
    });
    const ownerState = payloadSession.state;
    const previousPayload = requestedTab?.payload || {};
    const ownerHot = payloadSession.managers?.hot;
    const ownedHot = ownerHot && rocHotBelongsToSession(ownerHot, payloadSession) ? ownerHot : null;
    const ownerManager = payloadSession.managers?.dataViews || ownedHot?.__rocDataViewsManager || null;
    const dataViewsPayload = ownerManager?.serialize?.({ includeData: true }) || previousPayload.dataViews || null;
    const includeDataViews = Shared.dataViewPersistence.shouldPersistDataViews(dataViewsPayload);
    const liveTableData = ownedHot ? Shared.hot.readDataViewsInputMatrix(ownedHot,Shared.hot.trimTrailingEmptyCols)
      : previousPayload.data || [];
    const payloadSourceData = Shared.dataViews?.resolveRawDataForPersistence?.(dataViewsPayload, liveTableData)
      || liveTableData;
    const notesSnapshot = payloadSession.notes || {};
    const notesText = notesSnapshot.text || '';
    const notesOpen = !!notesSnapshot.open;
    const controls = normalizeRocRuntimeControls(ownerState.controls || {});
    const axisSettings = ownerState.axisSettings || createDefaultAxisSettings();
    const payload = {
      type: 'roc',
      data: includeDataViews ? payloadSourceData : (Shared.hot.resolveCommittedRawPayloadMatrix(ownedHot, payloadSourceData)
        || Shared.hot.trimTrailingEmptyCols(payloadSourceData)),
      exclusions: ownedHot ? Shared.hot.exportExclusions(ownedHot) : previousPayload.exclusions,
      filters: ownedHot ? Shared.hot.exportFilters(ownedHot) : previousPayload.filters,
      dataViews: includeDataViews ? dataViewsPayload : undefined,
      activeDataViewId: includeDataViews ? (dataViewsPayload?.activeViewId || null) : undefined,
      config: {
        colorScheme: Shared.colorSchemes?.getSelectedSchemeId?.('roc') || 'normal',
        borderWidth: ownerState.borderWidth,
        showGrid: !!controls.showGrid,
        gridStyle: sanitizeGridStyle(ownerState.gridStyle, axisSettings.strokeWidth),
        showFrame: !!controls.showFrame,
        axisPresentation2d: controls.axisPresentation2d,
        showLegend: controls.showLegend !== false,
        ...(controls.legendLayout ? { legendLayout: controls.legendLayout } : {}),
        legendShowMetrics: controls.legendShowMetrics !== false,
        showComparisonOnPlot: !!controls.showComparisonOnPlot,
        fontSize: controls.fontSize,
        fontStyles: exportFontStyles('roc', { tabId: payloadSession?.tabId || requestedTabId || projectionTabId || null }) || undefined,
        labelColors: cloneSimple(ownerState.labelColors),
        labelStrokeWidth: cloneSimple(ownerState.labelStrokeWidth),
        labelOpacity: cloneSimple(ownerState.labelOpacity),
        labelLinePattern: cloneSimple(ownerState.labelLinePattern),
        title: ownerState.titleText,
        axisTitleOverrides: normalizeRocAxisTitleOverrides(ownerState.axisTitleOverrides),
        graphType: controls.graphType,
        positiveClass: ownerState.positiveClass,
        negativeClass: ownerState.negativeClass,
        scoreDirection: normalizeRocScoreDirection(ownerState.scoreDirection),
        ...(ownerState.rocAnalysisRoles ? {rocAnalysisRoles:cloneSimple(ownerState.rocAnalysisRoles)} : {}),
        notes: {
          text: notesText,
          open: notesOpen
        },
        prismAnalysisBridges: normalizeRocPrismAnalysisBridges(ownerState.prismAnalysisBridges)
      }
    };
    payload.config.axis = {
      strokeWidth: axisSettings.strokeWidth,
      color: axisSettings.color,
      prismAxisTargetPx: axisSettings.prismAxisTargetPx || null,
      referenceLine: cloneSimple(axisSettings.referenceLine) || null,
      tickIntervalX: axisSettings.x?.tickInterval ?? null,
      tickIntervalY: axisSettings.y?.tickInterval ?? null,
      tickLabelMultiplierX: axisSettings.x?.tickLabelMultiplier ?? 1,
      tickLabelMultiplierY: axisSettings.y?.tickLabelMultiplier ?? 1,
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
    };
    const statsPanelModel = selectRocStatsPanelModel(
      payloadSession?.results?.statsPanelModel,
      ownerState.statsPanelModel
    );
    payload.stats = {
      diffMethod: ownerState.diffMethod,
      singleRocPMethod: ownerState.singleRocPMethod,
      intervalSettings: cloneSimple(ownerState.intervalSettings),
      resamplingSeed: ownerState.resamplingSeed,
      resamplingIterations: ownerState.resamplingIterations,
      compareSelection: payloadSession.results?.compareSelection || ownerState.compareSelection || null,
      compareResult: normalizeRocCompareResultModel(payloadSession.results?.compareResult || null),
      analysisSignature: ownerState.analysisSignature || '',
      statsPanelSignature: ownerState.statsPanelSignature || '',
      advisor: createDefaultRocAdvisorState(getRocAdvisorState(payloadSession)),
      singleCurveInference: normalizeRocSingleCurveInference(payloadSession?.results?.singleCurveInference),
      curveEstimates: currentRocCurveEstimates(payloadSession),
      resultsModel: statsPanelModel.resultsModel || null,
      reportModel: statsPanelModel.reportModel || null
    };
    payload.config.labelPositions = cloneSimple(ownerState.labelPositions) || null;
    console.debug('Debug: roc.getPayload captured state', {
      rows: payload.data?.length || 0,
      cols: payload.data?.[0]?.length || 0,
      graphType: payload.config?.graphType
    });
    return payload;
  }
  roc.getPayload = getPayload;
  roc.getColorSchemePayload = function getRocColorSchemePayload(options = {}){
    const tabId = String(options?.tabId || '').trim();
    if(!tabId){
      return null;
    }
    const activeTab = global.Main?.session?.getActiveTab?.() || null;
    const ownerTab = activeTab && String(activeTab.id || '') === tabId ? activeTab : null;
    if(!ownerTab || ownerTab.type !== 'roc' || String(ownerTab.id || '') !== tabId){
      return null;
    }
    const payload = ownerTab.payload && typeof ownerTab.payload === 'object' ? ownerTab.payload : {};
    const config = payload.config && typeof payload.config === 'object' ? payload.config : {};
    const owner = getRocSession(tabId, { tabId, reason: 'roc-color-scheme-payload' }, { create: false });
    const currentColors = owner?.state?.labelColors && typeof owner.state.labelColors === 'object'
      ? owner.state.labelColors
      : {};
    const persistedColors = config.labelColors && typeof config.labelColors === 'object'
      ? config.labelColors
      : {};
    const labelColors = Object.fromEntries(Object.keys(persistedColors).map(label => [
      label,
      Object.prototype.hasOwnProperty.call(currentColors, label) ? currentColors[label] : persistedColors[label]
    ]));
    const header = Array.isArray(payload.data?.[0]) ? payload.data[0].slice() : null;
    return {
      type: 'roc',
      data: header ? [header] : [],
      config: {
        colorScheme: config.colorScheme || Shared.colorSchemes?.getDefaultSchemeId?.('roc') || 'normal',
        labelColors,
        axis: { color: owner?.state?.axisSettings?.color ?? config.axis?.color },
        gridStyle: { color: owner?.state?.gridStyle?.color ?? config.gridStyle?.color },
        textColor: config.textColor,
        backgroundColor: config.backgroundColor
      }
    };
  };
  {
    const tableUiHooks = Shared.hot?.makeTableUiStateHooks?.(
      () => (typeof state.ensureHotForActiveTab === 'function' ? state.ensureHotForActiveTab() : null) || state.hot,
      'roc'
    );
    roc.captureUiState = tableUiHooks ? tableUiHooks.capture : () => null;
    roc.applyUiState = tableUiHooks ? tableUiHooks.apply : () => false;
  }
  function rocReferenceControlValues(reference){
    const color = reference?.color || '#888';
    return {
      visible: reference?.visible !== false,
      color: /^#[0-9a-f]{3}$/i.test(color) ? '#'+color.slice(1).split('').map(c=>c+c).join('').toLowerCase() : color.toLowerCase(),
      width: reference?.width ?? 1,
      pattern: sanitizeRocLinePattern(reference?.pattern || 'dashed'),
      opacity: reference?.opacity ?? 1
    };
  }

  function projectRocReferenceLineControls(reference,graphType,tabId){
    const host = getRocNodeById('rocReferenceLineControls',tabId);
    if(!host) return;
    host.hidden = graphType === 'pr';
    const values = rocReferenceControlValues(reference);
    for(const [suffix,field] of [['Visible','visible'],['Color','color'],['Width','width'],['Pattern','pattern'],['Opacity','opacity']]){
      const input = getRocNodeById('rocReference'+suffix,tabId);
      if(!input) continue;
      if(field === 'visible') input.checked = values.visible;
      else input.value = String(values[field]);
    }
  }

  function editRocReferenceLine(owner,field,value){
    if(!owner?.tabId || getRocSession(owner.tabId,{}, {create:false}) !== owner) return;
    if(owner.state.controls.graphType !== 'roc') return;
    const previous = cloneSimple(owner.state.axisSettings?.referenceLine) || null;
    if(rocReferenceControlValues(previous)[field] === value) return;
    const next = {...(previous || {}),[field]:value};
    const reason = 'roc-reference-line';
    const apply = reference => {
      if(getRocSession(owner.tabId,{}, {create:false}) !== owner) return false;
      const tab = global.Main?.session?.workspaceState?.tabs?.find(item=>item.id === owner.tabId && item.type === 'roc');
      if(!tab) return false;
      owner.state.axisSettings.referenceLine = cloneSimple(reference);
      if(isRocSessionActive(owner)){
        state.axisSettings = cloneSimple(owner.state.axisSettings);
        projectRocReferenceLineControls(reference,state.controls.graphType,owner.tabId);
      }
      const axis = {...tab.payload?.config?.axis, referenceLine:cloneSimple(reference)};
      if(!Shared.componentLifecycle.persistOwnedUserState('roc',owner,{
        reason,payloadPatch:{config:{axis}},replaceConfigFields:['axis']
      })) return false;
      scheduleRocDrawForSession(owner,{reason,tabId:owner.tabId,renderImpact:'layout'});
      return true;
    };
    if(apply(next)) rocUndoManager?.recordStateChange({
      label:'Chance diagonal '+field,scope:'rocGraphPanel',tabId:owner.tabId,sessionCommit:false,from:previous,to:next,apply
    });
  }

  function syncRocRuntimeControlsFromState(controlSnapshot = {}){
    state.controls = normalizeRocRuntimeControls(controlSnapshot || state.controls || {});
    const controls = state.controls;
    const hasControl = key => Object.prototype.hasOwnProperty.call(controls, key);
    if(refs.graphType && hasControl('graphType')){
      refs.graphType.value = String(controls.graphType).toLowerCase() === 'pr' ? 'pr' : 'roc';
    }
    if(refs.showGrid && hasControl('showGrid')){
      refs.showGrid.checked = !!controls.showGrid;
    }
    if(refs.showFrame && hasControl('showFrame')){
      refs.showFrame.checked = !!controls.showFrame;
    }
    Shared.cartesianAxisPresentationControls.project(getRocAxisPresentationHost(), controls.axisPresentation2d, {
      showFrame: controls.showFrame
    });
    if(refs.showLegend && hasControl('showLegend')){
      refs.showLegend.checked = controls.showLegend !== false;
      ensureRocLegendControlPlacement();
    }
    if(refs.showComparisonOnPlot && hasControl('showComparisonOnPlot')){
      refs.showComparisonOnPlot.checked = !!controls.showComparisonOnPlot;
    }
    if(refs.fontSize && hasControl('fontSize') && controls.fontSize != null){
      refs.fontSize.value = String(controls.fontSize);
      updateFontSizeLabel();
    }
    projectRocClassificationControlsFromState();
    projectRocReferenceLineControls(state.axisSettings?.referenceLine,controls.graphType);
    renderStatsControls();
    if(state.compareSel && state.compareSelection){
      const wanted = String(state.compareSelection);
      if(Array.from(state.compareSel.options || []).some(option => option.value === wanted)){
        state.compareSel.value = wanted;
      }
    }
  }

  roc.captureRuntimeState = function captureRocRuntimeState(meta = {}){
    const captureOwner = Shared.componentLifecycle.resolveComponentRuntimeOwner('roc', meta);
    if(!captureOwner){ return null; }
    meta = captureOwner;
    const requestedSession = getRocSession(meta.tabId, meta, { create: false, fallbackActive: false });
    if(!requestedSession){ return null; }
    const activeSession = getActiveRocSessionForState();
    const session = requestedSession === activeSession
      ? captureRocSessionStateFromActive(requestedSession, {
          ...(meta || {}),
          reason: meta?.reason || 'roc-runtime-capture',
          captureStatsPanel: true
        })
      : ensureRocSessionOwnershipShape(requestedSession);
    const sessionState = createDefaultRocDurableState(session?.state || state);
    const sessionResults = createDefaultRocResultsState(session?.results || {
      statsPanelModel: sessionState.statsPanelModel,
      compareSelection: sessionState.compareSelection,
      diffMethod: sessionState.diffMethod,
      compareResult: sessionState.compareResult
    });
    const sessionNotes = createDefaultRocNotesState(session?.notes || notesState);
    const snapshot = {
      state: {
        borderWidth: sessionState.borderWidth,
        labelColors: cloneSimple(sessionState.labelColors) || {},
        labelStrokeWidth: cloneSimple(sessionState.labelStrokeWidth) || {},
        labelOpacity: cloneSimple(sessionState.labelOpacity) || {},
        labelLinePattern: cloneSimple(sessionState.labelLinePattern) || {},
        diffMethod: sessionResults.diffMethod || sessionState.diffMethod,
        resamplingSeed: sessionState.resamplingSeed,
        resamplingIterations: sessionState.resamplingIterations,
        compareSelection: sessionResults.compareSelection || sessionState.compareSelection || null,
        compareResult: normalizeRocCompareResultModel(sessionResults.compareResult || sessionState.compareResult || null),
        minSvgWidth: sessionState.minSvgWidth,
        fileName: sessionState.fileName,
        titleText: sessionState.titleText,
        axisSettings: cloneSimple(sessionState.axisSettings) || null,
        gridStyle: cloneSimple(sessionState.gridStyle) || null,
        autoDrawEnabled: !!sessionState.autoDrawEnabled,
        autoDrawReason: sessionState.autoDrawReason || null,
        autoDrawLockedByThreshold: !!sessionState.autoDrawLockedByThreshold,
        drawPending: false,
        lastDataShape: cloneSimple(sessionState.lastDataShape) || { rows: 0, cols: 0 },
        lastAutoDrawEvaluation: cloneSimple(sessionState.lastAutoDrawEvaluation) || null,
        labelPositions: cloneSimple(sessionState.labelPositions) || {},
        analysisSignature: sessionState.analysisSignature || '',
        statsPanelSignature: sessionState.statsPanelSignature || '',
        positiveClass: sessionState.positiveClass,
        negativeClass: sessionState.negativeClass,
        scoreDirection: normalizeRocScoreDirection(sessionState.scoreDirection),
        statsPanel: createDefaultRocStatsPanelModel(sessionResults.statsPanelModel || sessionState.statsPanelModel),
        statsPanelModel: createDefaultRocStatsPanelModel(sessionResults.statsPanelModel || sessionState.statsPanelModel),
        prismAnalysisBridges: normalizeRocPrismAnalysisBridges(sessionState.prismAnalysisBridges),
        intervalSettings: cloneSimple(sessionState.intervalSettings),
        singleCurveInference: normalizeRocSingleCurveInference(sessionResults.singleCurveInference),
        curveEstimates: currentRocCurveEstimates(session),
        controls: cloneSimple(sessionState.controls) || createDefaultRocRuntimeControls()
      },
      advisor: createDefaultRocAdvisorState(getRocAdvisorState(session)),
      notes: sessionNotes,
      reason: meta?.reason || 'roc-runtime-capture'
    };
    console.debug('Debug: roc runtime snapshot captured', {
      tabId: meta?.tabId || getRocProjectionTabId() || null,
      graphType: refs.graphType?.value || null,
      notesOpen: sessionNotes.open,
      reason: snapshot.reason
    });
    return Shared.componentLifecycle.rememberComponentRuntimeSnapshot('roc', snapshot, {
      ...(meta || {}),
      reason: snapshot.reason || meta?.reason || 'roc-runtime-capture'
    });
  };

  roc.applyRuntimeState = function applyRocRuntimeState(snapshot, meta = {}){
    const restore = Shared.componentLifecycle.prepareComponentRuntimeRestore('roc', snapshot, meta);
    if(!restore){ return false; }
    ({ snapshot, meta } = restore);
    snapshot = resolveRocOwnedRuntimeSnapshot(snapshot, meta);
    if(!snapshot || typeof snapshot !== 'object'){
      console.debug('Debug: roc runtime snapshot apply skipped', { tabId: meta?.tabId || null, reason: 'missing-snapshot' });
      return false;
    }
    const runtimeTabId = normalizeRocSessionTabId(meta?.tab || meta?.tabId || snapshot?.tabId || null, meta);
    const payloadSession = runtimeTabId
      ? getRocSession(runtimeTabId, meta, { create: false, fallbackActive: false })
      : null;
    const runtimeSession = payloadSession?.__payloadHydrated
      ? payloadSession
      : setRocSessionStateFromRuntimeRecord(snapshot, {
          ...(meta || {}),
          reason: meta?.reason || 'roc-runtime-apply-session'
        });
    if(!runtimeSession){
      console.debug('Debug: roc runtime snapshot apply skipped', {
        tabId: meta?.tabId || getRocProjectionTabId() || null,
        reason: 'missing-session'
      });
      return false;
    }
    const isActiveOwner = isRocSessionActive(runtimeSession);
    if(isActiveOwner){
      applyRocSessionStateToActive(runtimeSession, { syncUi: true });
      syncRocSessionManagersFromActive(runtimeSession);
    }
    Shared.componentLifecycle?.rememberComponentRuntimeSnapshot?.(roc, snapshot, {
      ...(meta || {}),
      reason: meta?.reason || 'roc-runtime-apply'
    });
    console.debug(isActiveOwner
      ? 'Debug: roc runtime snapshot applied through session pipeline'
      : 'Debug: roc inactive runtime snapshot stored without active projection', {
      tabId: runtimeSession.tabId || meta?.tabId || getRocProjectionTabId() || null,
      activeTabId: getRocWorkspaceActiveTabId() || getRocProjectionTabId() || null,
      compareSelection: runtimeSession.state?.compareSelection || runtimeSession.results?.compareSelection || null,
      reason: meta?.reason || 'roc-runtime-apply'
    });
    return true;
  };

  roc.deactivateTab = Shared.componentLifecycle?.createDeactivateHandler?.({
    component: roc,
    componentKey: 'roc',
    cancel: (tab, meta = {}) => {
      const tabId = (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || getRocProjectionTabId() || null;
      captureRocSessionForDeactivation(tab, meta);
      deactivateRocDrawOwner(tabId, meta?.reason || 'roc-tab-deactivated');
      state.drawPending = false;
    }
  }) || function deactivateRocTab(tab, meta = {}){
    const tabId = (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || getRocProjectionTabId() || null;
    captureRocSessionForDeactivation(tab, meta);
    deactivateRocDrawOwner(tabId, meta?.reason || 'roc-tab-deactivated');
    state.drawPending = false;
    roc.__runtimeGeneration = (Number(roc.__runtimeGeneration) || 0) + 1;
    console.debug('Debug: roc tab deactivated', {
      tabId: (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null,
      generation: roc.__runtimeGeneration,
      reason: meta?.reason || 'deactivate-tab'
    });
    return true;
  };

  roc.disposeTab = function disposeRocTab(tab, meta = {}){
    const tabId = String((typeof tab === 'string' ? tab : tab?.id) || meta?.tabId || '').trim();
    if(!tabId){ return false; }
    const session = getRocSession(tabId, { ...(meta || {}), tabId, reason: meta.reason || 'roc-dispose-session' }, { create: false });
    if(session){
      deactivateRocDrawOwner(tabId, meta.reason || 'roc-dispose-tab');
      session.timers.scheduleDraw = null;
      session.timers.drawRuntime = createDefaultRocDrawRuntime();
      cleanupRocFramePublication(session);
      try{ session.managers?.autoDraw?.dispose?.(); }catch(error){ console.debug('Debug: roc tab auto-draw cleanup failed', { tabId, message: error?.message || String(error) }); }
      if(session.managers){ session.managers.autoDraw = null; }
    }
    rocSessionsByTabId.delete(tabId);
    if(String(projectedRocSession?.tabId || '') === tabId){
      projectedRocSession = null;
      if(String(roc.__boundTabId || '') === tabId){ roc.__boundTabId = null; }
    }
    return true;
  };

  roc.captureEmptyPayloadTemplate = function captureRocEmptyPayloadTemplate(){
    const snapshot = roc.createEmptyPayload();
    emptyPayloadTemplate = cloneSimple(snapshot) || snapshot;
    const session = getActiveRocSessionForState();
    if(session?.cache){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || emptyPayloadTemplate;
      session.updatedAt = Date.now();
    }
    console.debug('Debug: roc empty payload template captured', { hasTemplate: !!snapshot });
    return snapshot;
  };
  roc.restoreEmptyPayloadTemplate = function restoreRocEmptyPayloadTemplate(template, options = {}){
    if(!template || typeof template !== 'object'){
      console.debug('Debug: roc empty payload template restore skipped', { reason: 'invalid-template', options });
      return false;
    }
    emptyPayloadTemplate = cloneSimple(template);
    const session = getActiveRocSessionForState();
    if(session){
      session.cache.emptyPayloadTemplate = cloneSimple(emptyPayloadTemplate) || null;
      session.updatedAt = Date.now();
    }
    console.debug('Debug: roc empty payload template restored', { hasTemplate: !!emptyPayloadTemplate, reason: options.reason || 'unspecified' });
    return !!emptyPayloadTemplate;
  };
  roc.createEmptyPayload = function createEmptyRocPayload(){
    console.debug('Debug: roc.createEmptyPayload pure factory invoked', {
      ready: !!roc.ready,
      boundTabId: getRocProjectionTabId() || null
    });
    const payload = { type: 'roc', config: { axis: createDefaultAxisSettings() } };
    payload.type = 'roc';
    const createEmpty = Shared.createEmptyData;
    const emptyData = typeof createEmpty === 'function'
      ? createEmpty(DEFAULT_ROWS, ROC_DEFAULT_COLS)
      : Array.from({ length: DEFAULT_ROWS }, () => Array(ROC_DEFAULT_COLS).fill(''));
    seedRocDefaultHeaderRow(emptyData);
    payload.data = emptyData;
    payload.exclusions = [];
    payload.filters = null;
    payload.stats = {
      diffMethod: 'delong',
      singleRocPMethod: 'off',
      intervalSettings: normalizeRocIntervalSettings(),
      resamplingSeed: ROC_RESAMPLING_DEFAULT_SEED,
      resamplingIterations: ROC_RESAMPLING_DEFAULT_ITERATIONS,
      compareSelection: null,
      compareResult: null,
      analysisSignature: '',
      statsPanelSignature: '',
      resultsModel: null,
      reportModel: null
    };
    payload.config = payload.config && typeof payload.config === 'object' ? payload.config : {};
    if(typeof payload.config.colorScheme !== 'string' || !payload.config.colorScheme.trim()){
      payload.config.colorScheme = Shared.colorSchemes?.getDefaultSchemeId?.('roc') || 'normal';
    }
    payload.config.prismAnalysisBridges = [];
    payload.config.graphType = payload.config.graphType || 'roc';
    payload.config.showGrid = payload.config.showGrid !== undefined ? !!payload.config.showGrid : false;
    payload.config.showFrame = payload.config.showFrame !== undefined ? !!payload.config.showFrame : true;
    payload.config.showLegend = payload.config.showLegend !== undefined ? payload.config.showLegend !== false : true;
    payload.config.showComparisonOnPlot = false;
    payload.config.labelPositions = { title: null, xLabel: null, yLabel: null, legend: null, stats: null };
    payload.config.axisTitleOverrides = {};
    return payload;
  };

  function applyRocPayload(payload, meta){
    const source = meta?.source || 'unknown';
    if(!payload || payload.type !== 'roc'){
      console.warn('roc payload rejected', { source, hasType: !!payload?.type });
      return false;
    }
    const payloadSession = hydrateRocSessionFromPayload(payload, meta || {});
    const skipDraw = meta?.skipDraw === true;
    const styleOnly = meta?.styleOnly === true || meta?.colorSchemeOnly === true;
    const skipDataLoad = meta?.skipDataLoad === true || styleOnly;
    const scheduleTargetTab = meta?.tab || meta?.tabId || getRocProjectionTabId() || null;
    const hasExplicitScheduleTarget = !!(meta?.tab || meta?.tabId);
    const scheduleTargetSession = payloadSession || (scheduleTargetTab
      ? getRocSession(scheduleTargetTab, { ...(meta || {}), reason: 'roc-payload-scheduler-owner' }, { create: false, fallbackActive: false })
      : getActiveRocSessionForState());
    const canMuteActiveScheduler = hasExplicitScheduleTarget
      ? !!(scheduleTargetSession && isRocSessionActivationTarget(scheduleTargetSession))
      : (!scheduleTargetSession || isRocSessionActivationTarget(scheduleTargetSession));
    let scheduleBackup = null;
    let sessionScheduleBackup = null;
    let mutedScheduleDraw = null;
    if(skipDraw && canMuteActiveScheduler && typeof state.scheduleDraw === 'function'){
      mutedScheduleDraw = () => {};
      scheduleBackup = state.scheduleDraw;
      state.scheduleDraw = mutedScheduleDraw;
      if(scheduleTargetSession?.timers && typeof scheduleTargetSession.timers.scheduleDraw === 'function'){
        sessionScheduleBackup = scheduleTargetSession.timers.scheduleDraw;
        scheduleTargetSession.timers.scheduleDraw = mutedScheduleDraw;
      }
    }
    ensureHotForActiveTab();
    const dataMatrix = Array.isArray(payload.data) ? payload.data : [];
    const serializedViews = (payload.dataViews && typeof payload.dataViews === 'object') ? payload.dataViews : null;
    const requestedActiveViewId = payload.activeDataViewId || serializedViews?.activeViewId || null;
    const dataManager = state.hot
      ? ensureRocDataViewsForHot(state.hot, {
          wrapper: refs.hotWrapper || getRocNodeById('rocHotWrapper'),
          container: state.hot.__rocHostContainer || refs.hotContainer || getRocNodeById('rocHot')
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
      syncRocActiveDataViewFromHot(state.hot, 'payload-load');
    }
    const passivePayloadHydration = skipDraw
      || meta?.passive === true
      || meta?.passiveControls === true
      || meta?.restoreRenderCache === true
      || meta?.restoreTransaction === true;
    if(!passivePayloadHydration && rocAutoDrawManager && isRocSessionActive(getActiveRocSessionForState())){
      rocAutoDrawManager.evaluateThresholds({
        shape: {
          rows: Array.isArray(dataToLoad) ? dataToLoad.length : 0,
          cols: Array.isArray(dataToLoad?.[0]) ? dataToLoad[0].length : 0
        },
        reason: `roc-payload-${source}`
      });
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
    if(canUseRocNotesControl(notesState.control)){
      notesState.control.setValue(notesState.text);
      notesState.control.setOpen(notesState.open);
    }
    importFontStyles('roc', config.fontStyles || null, { tabId: scheduleTargetSession?.tabId || scheduleTargetTab || null });
    const loadedBorderWidth = Number(config.borderWidth);
    if(Number.isFinite(loadedBorderWidth) && loadedBorderWidth >= 0){
      state.borderWidth = loadedBorderWidth;
    }else{
      state.borderWidth = DEFAULT_ROC_BORDER_WIDTH;
    }
    if(refs.showGrid) refs.showGrid.checked = !!config.showGrid;
    setGridStyle(config.gridStyle, config.axis?.strokeWidth);
    if(refs.showFrame) refs.showFrame.checked = !!config.showFrame;
    Shared.cartesianAxisPresentationControls.project(getRocAxisPresentationHost(), config.axisPresentation2d, { showFrame: !!config.showFrame });
    if(refs.showLegend){
      refs.showLegend.checked = config.showLegend !== false;
      ensureRocLegendControlPlacement();
    }
    if(refs.showComparisonOnPlot){
      refs.showComparisonOnPlot.checked = !!config.showComparisonOnPlot;
    }
    if(refs.fontSize) refs.fontSize.value = config.fontSize || refs.fontSize.value;
    updateFontSizeLabel();
    if(config.title !== undefined){
      state.titleText = config.title != null ? String(config.title) : '';
    }else if(state.titleText == null || isDefaultRocTitle(state.titleText)){
      const inferredType = config.graphType || refs.graphType?.value || 'roc';
      state.titleText = getDefaultRocTitle(inferredType);
    }
    state.axisTitleOverrides = normalizeRocAxisTitleOverrides(config.axisTitleOverrides);
    state.labelColors = config.labelColors || {};
    state.labelStrokeWidth = config.labelStrokeWidth || {};
    state.labelOpacity = config.labelOpacity || {};
    state.labelLinePattern = config.labelLinePattern || {};
    if(refs.graphType) refs.graphType.value = String(config.graphType || refs.graphType.value || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
    state.positiveClass = Object.prototype.hasOwnProperty.call(config, 'positiveClass') ? config.positiveClass : undefined;
    state.negativeClass = Object.prototype.hasOwnProperty.call(config, 'negativeClass') ? config.negativeClass : undefined;
    state.scoreDirection = normalizeRocScoreDirection(config.scoreDirection);
    const loadedHeader = dataToLoad[0] || [];
    const loadedLabelIndex = Math.max(0, loadedHeader.findIndex(cell => String(cell).trim().toLowerCase() === 'label'));
    syncRocClassificationControls(dataToLoad.slice(1).map(row => row?.[loadedLabelIndex]));
    state.controls = normalizeRocRuntimeControls({ ...(state.controls || {}), legendLayout: config.legendLayout });
    syncRocRuntimeControlsFromDom();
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
      const statsConfig = payload.stats || null;
      if(statsConfig){
        if(typeof statsConfig.diffMethod === 'string'){
          state.diffMethod = statsConfig.diffMethod;
        }else{
          state.diffMethod = 'delong';
        }
        state.singleRocPMethod = Object.prototype.hasOwnProperty.call(statsConfig, 'singleRocPMethod')
          ? normalizeSingleRocPMethod(statsConfig.singleRocPMethod)
          : 'auto';
        state.resamplingSeed = normalizeRocResamplingSeed(statsConfig.resamplingSeed, ROC_RESAMPLING_DEFAULT_SEED);
        state.resamplingIterations = normalizeRocResamplingIterations(statsConfig.resamplingIterations, ROC_RESAMPLING_DEFAULT_ITERATIONS);
        state.compareSelection = typeof statsConfig.compareSelection === 'string'
          ? statsConfig.compareSelection
          : null;
        state.compareResultModel = normalizeRocCompareResultModel(statsConfig.compareResult || null);
        state.analysisSignature = statsConfig.analysisSignature == null ? '' : String(statsConfig.analysisSignature);
        state.statsPanelSignature = statsConfig.statsPanelSignature == null ? '' : String(statsConfig.statsPanelSignature);
        setRocAdvisorState(statsConfig.advisor || {}, payloadSession || scheduleTargetSession || getRocProjectionSession({ reason: 'roc-projection-mutation' }));
        state.statsPanelModel = normalizeRocStatsPanelModel(statsConfig);
      }else{
        state.diffMethod = 'delong';
        state.singleRocPMethod = 'auto';
        state.resamplingSeed = ROC_RESAMPLING_DEFAULT_SEED;
        state.resamplingIterations = ROC_RESAMPLING_DEFAULT_ITERATIONS;
        state.compareSelection = null;
        state.compareResultModel = null;
        state.analysisSignature = '';
        state.statsPanelSignature = '';
        setRocAdvisorState({}, payloadSession || scheduleTargetSession || getRocProjectionSession({ reason: 'roc-projection-mutation' }));
        state.statsPanelModel = { resultsModel: null, reportModel: null };
      }
      // A payload is authoritative for label placement. Missing legacy positions
      // reset to defaults rather than inheriting the previously projected tab.
      state.labelPositions = normalizeRocLabelPositions(config.labelPositions);
      const statsOwnerSession = payloadSession || scheduleTargetSession || getActiveRocSessionForState();
      // Reopening a saved stale result must not present the old panel as current
      // or let control projection complete the calculation. Keep the stale
      // marker until recalculation and clear the owner model copies.
      const statsResultsStale = !!statsConfig
        && Shared.componentLifecycle?.statsCalculation?.read?.('roc', statsOwnerSession || scheduleTargetTab || null)?.confirmationRequired === true;
      if(statsResultsStale){
        const emptyStatsPanel = { resultsModel: null, reportModel: null };
        state.statsPanelModel = emptyStatsPanel;
        state.statsPanelSignature = '';
        state.compareResultModel = null;
        if(statsOwnerSession?.state){
          statsOwnerSession.state.statsPanelModel = { ...emptyStatsPanel };
          statsOwnerSession.state.statsPanelSignature = '';
        }
        if(statsOwnerSession?.results){
          statsOwnerSession.results.statsPanelModel = createDefaultRocStatsPanelModel(emptyStatsPanel);
          statsOwnerSession.results.compareResult = null;
          statsOwnerSession.results.singleCurveInference = null;
          statsOwnerSession.results.curveEstimates = null;
        }
      }
      renderStatsControls();
      populateRocCompareOptions(getRocSeriesNamesFromHot(), statsOwnerSession);
      const decisionAlpha = getRocStatsAlpha({ session: statsOwnerSession, tabId: scheduleTargetTab || null });
      const intervalPlan = resolveRocIntervalPlan(statsOwnerSession, getRocSeriesNamesFromHot(), decisionAlpha);
      const signatureInput=getRocAnalysisInput(statsOwnerSession,state.hot);
      const expectedAnalysisSignature = buildRocAnalysisSignature({
        ...rocSignatureSource(signatureInput),
        graphType: refs.graphType?.value || 'roc',
        positiveClass: state.positiveClass,
        negativeClass: state.negativeClass,
        scoreDirection: state.scoreDirection,
        singleRocPMethod: state.singleRocPMethod,
        diffMethod: state.diffMethod,
        compareSelection: signatureInput.compareSelection,
        resamplingSeed: state.resamplingSeed,
        resamplingIterations: state.resamplingIterations,
        alpha: decisionAlpha,
        intervalPlan
      });
      if(statsOwnerSession?.results?.curveEstimates?.signature !== expectedAnalysisSignature && statsOwnerSession?.results){
        statsOwnerSession.results.curveEstimates = null;
      }
      const statsSignatureMatches = Shared.componentLifecycle.matchesComputedResultSignature(
        state.statsPanelSignature, expectedAnalysisSignature
      );
      if(!statsSignatureMatches){
        // Invalidate owner state even when no report DOM is mounted yet.
        state.statsPanelModel = { resultsModel: null, reportModel: null };
        state.statsPanelSignature = '';
      }
      const statsOwnerRefs = resolveRocStatsRefsForSession(statsOwnerSession, { tabId: statsOwnerSession?.tabId || scheduleTargetTab || null });
      if(statsResultsStale){
        if(statsOwnerRefs.statsResults){
          Shared.statsReporting?.markPanelStale?.(statsOwnerRefs.statsResults);
        }
      }else if(statsConfig && statsSignatureMatches && rocStatsPanelModelHasContent(state.statsPanelModel)){
        restoreRocStatsPanelModel(state.statsPanelModel, { session: statsOwnerSession, refs: statsOwnerRefs });
      }else if(statsOwnerRefs.statsResults){
        renderRocStatsSummary([], refs.graphType?.value || 'roc', { session: statsOwnerSession, refs: statsOwnerRefs });
      }
    }
    if(!skipDraw){
      scheduleActiveRocDraw({ reason: `roc-payload-${source}`, renderImpact: styleOnly ? 'layout' : 'analysis' });
    }
    if(scheduleBackup && state.scheduleDraw === mutedScheduleDraw){
      state.scheduleDraw = scheduleBackup;
    }
    if(sessionScheduleBackup && scheduleTargetSession?.timers?.scheduleDraw === mutedScheduleDraw){
      scheduleTargetSession.timers.scheduleDraw = sessionScheduleBackup;
    }
    captureRocSessionStateFromActive(getRocProjectionSession({ reason: 'roc-projection-mutation' }), {
      reason: `roc-payload-${source}`,
      captureStatsPanel: false
    });
    projectRocParameterObservables(payloadSession);
    console.debug('Debug: roc payload applied', { source, rows: dataToLoad.length, graphType: refs.graphType?.value });
    return true;
  }



  function initExportsAndFiles(){
    if (Shared.exporter && typeof Shared.exporter.mountSvgControls === 'function') {
      Shared.exporter.mountSvgControls({
        container: getRocNodeById('rocExportControls'),
        getSvg: () => getRocNodeById('rocSvg'),
        fileName: 'roc',
        contextLabel: 'roc-export',
        componentName: 'roc'
      });
      console.debug('Debug: roc export controls mounted', { hasExporter: true }); // Debug: roc export mount
    } else {
      console.debug('Debug: roc export controls unavailable', { hasExporter: !!Shared.exporter }); // Debug: roc export fallback
    }

  }

  function initControls(){
    ensureRocStatsPValueFormatListener();
    for(const [suffix,field] of [['Visible','visible'],['Color','color'],['Width','width'],['Pattern','pattern'],['Opacity','opacity']]){
      const input = getRocNodeById('rocReference'+suffix);
      if(!input) continue;
      bindRocControlHandler(input,'change','reference-line-'+field,(_event,owner)=>{
        if(!input.validity.valid || (field !== 'visible' && !input.value)) return;
        const value = field === 'visible' ? input.checked : ['color','pattern'].includes(field) ? input.value : Number(input.value);
        editRocReferenceLine(owner,field,value);
      });
    }
    if(refs.fontSize){
      bindRocControlHandler(refs.fontSize, 'input', 'font-size', (event, session) => {
        syncRocRuntimeControlsFromEvent({ event, session, reason: 'font-size-control' });
        updateFontSizeLabel();
        scheduleRocControlDraw('font-size-control', { event, session });
      });
      updateFontSizeLabel();
    }
    bindRocControlHandler(refs.showGrid, 'change', 'show-grid', (event, session) => {
      syncRocRuntimeControlsFromEvent({ event, session, reason: 'grid-control' });
      scheduleRocControlDraw('grid-control', { event, session });
    });
    bindRocControlHandler(refs.showFrame, 'change', 'show-frame', (event, session) => {
      console.debug('Debug: roc showFrame change',{checked:refs.showFrame.checked});
      syncRocRuntimeControlsFromEvent({ event, session, reason: 'frame-control' });
      scheduleRocControlDraw('frame-control', { event, session });
    });
    const axisPresentationHost = getRocAxisPresentationHost();
    Shared.cartesianAxisPresentationControls.mount(axisPresentationHost);
    Shared.cartesianAxisPresentationControls.getInputs(axisPresentationHost).forEach(input => {
      input.dataset.undoIgnore = '1';
      input.dataset.sessionIgnoreDirty = '1';
      bindRocControlHandler(input, 'change', 'axis-presentation-2d', (event, session) => {
        Shared.styleUndo.commitOwnerCartesianAxisPresentation({
          owner: session, host: axisPresentationHost,
          readControls: () => session.state.controls,
          isLive: () => rocSessionsByTabId.get(session.tabId) === session,
          isActive: () => isRocSessionActive(session),
          writeControls(axisPresentation2d, showFrame){
            session.state.controls = normalizeRocRuntimeControls({ ...session.state.controls, axisPresentation2d, showFrame });
            session.updatedAt = Date.now();
            if(isRocSessionActive(session)) state.controls = cloneSimple(session.state.controls);
          },
          frameControl: () => refs.showFrame,
          redraw: options => scheduleRocDrawForSession(session, options)
        });
      });
    });
    if(refs.showLegend){
      bindRocControlHandler(refs.showLegend, 'change', 'show-legend', (event, session) => {
        console.debug('Debug: roc showLegend change',{checked:refs.showLegend.checked});
        syncRocRuntimeControlsFromEvent({ event, session, reason: 'legend-control' });
        ensureRocLegendControlPlacement();
        persistRocTabState('roc-legend-toggle', session);
        scheduleRocControlDraw('legend-control', { event, session, renderImpact: 'layout' });
      });
    }
    bindRocControlHandler(refs.showComparisonOnPlot, 'change', 'comparison-overlay', (event, session) => {
      syncRocRuntimeControlsFromEvent({ event, session, reason: 'roc-comparison-overlay-control' });
      scheduleRocControlDraw('roc-comparison-overlay-control', { event, session });
    });
    bindRocControlHandler(refs.graphType, 'change', 'graph-type', (event, session) => {
      state.compareResultModel = null;
      const controls = syncRocRuntimeControlsFromEvent({ event, session, reason: 'graph-type-control', updateDefaultTitleOnGraphTypeChange: true });
      projectRocReferenceLineControls(session.state.axisSettings?.referenceLine,controls.graphType,session.tabId);
      invalidateRocAnalysisResults(session);
      commitRocCompareStateToSession(session, { diffMethod: state.diffMethod, compareResult: null });
      persistRocTabState('roc-graph-type-change', session);
      renderStatsControls({ graphType: controls.graphType || 'roc', session });
      scheduleRocControlDraw('graph-type-control', { event, session, force: true, silentOverlay: true });
    });
    const handlePositiveClassSelection = (event, session) => {
      const data = state.hot?.getIncludedDataMatrix?.() || state.hot?.getData?.() || [];
      const header = data[0] || [];
      const labelIndex = Math.max(0, header.findIndex(cell => String(cell).trim().toLowerCase() === 'label'));
      const classes = getDistinctRocClasses(data.slice(1).map(row => row?.[labelIndex]));
      const selectedClassKey = refs.positiveClass.selectedOptions?.[0]?.dataset?.rocClassKey || '';
      const next = classes.find(value => rocClassKey(value) === selectedClassKey);
      const previous = state.positiveClass;
      if(next === undefined || next === previous){ return; }
      applyRocClassificationSetting('positiveClass', next, session, 'roc-positive-class-change');
    };
    for(const control of [refs.positiveClass,refs.scoreDirection]){
      if(control){control.dataset.undoIgnore='1';control.dataset.sessionIgnoreDirty='1';}
    }
    bindRocControlHandler(refs.positiveClass, 'change', 'positive-class', handlePositiveClassSelection);
    const handleScoreDirectionSelection = (event, session) => {
      const previous = normalizeRocScoreDirection(state.scoreDirection);
      const next = normalizeRocScoreDirection(refs.scoreDirection.value);
      if(next === previous){ return; }
      applyRocClassificationSetting('scoreDirection', next, session, 'roc-score-direction-change');
    };
    bindRocControlHandler(refs.scoreDirection, 'change', 'score-direction', handleScoreDirectionSelection);
    syncRocClassificationControls();
    renderStatsControls();
  }

  function initNotes(){
    const stack = queryRocRoot('#rocGraphPanel .roc-plot-stack')
      || queryRocRoot('#rocGraphPanel .diagram-area');
    if(!stack){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        console.debug('Debug: roc notes mount skipped (missing stack)');
      }
      return;
    }
    notesState.control = Shared.componentLifecycle?.ensureOwnedNotesControl?.({
      componentKey: 'roc',
      ownerTabId: getRocProjectionTabId() || null,
      container: stack,
      notesState,
      control: notesState.control,
      id: 'roc-notes',
      scopeId: 'roc',
      fontKey: 'notes',
      canUseControl: canUseRocNotesControl,
      unavailableMessage: 'roc notes helper unavailable',
      applyToControl: control => {
        control.setValue(notesState.text || '');
        control.setOpen(!!notesState.open);
      },
      onChange: value => {
        notesState.text = value == null ? '' : String(value);
        const session = getActiveRocSessionForState();
        if(session){
          session.notes = createDefaultRocNotesState(notesState);
          session.updatedAt = Date.now();
        }
      },
      onToggle: open => {
        notesState.open = !!open;
        const session = getActiveRocSessionForState();
        if(session){
          session.notes = createDefaultRocNotesState(notesState);
          session.updatedAt = Date.now();
        }
      }
    }) || notesState.control || null;
  }

  function init(options = {}){
    const targetTabId = options?.tabId || getRocProjectionTabId() || null;
    const targetRoot = options?.root || resolveRocRoot(targetTabId || null) || state.root || null;
    if(roc.ready && (!targetTabId || roc.__boundTabId === targetTabId) && (!targetRoot || state.root === targetRoot)){
      console.debug('Debug: roc init skipped', { tabId: getRocProjectionTabId() || null });
      return;
    }
    if(roc.ready){
      console.debug('Debug: roc init rebinding', { previousTabId: getRocProjectionTabId() || null, targetTabId, reason: options?.reason || 'init' });
      roc.ready = false;
    }
    roc.__boundTabId = targetTabId || null;
    state.root = targetRoot || resolveRocRoot(targetTabId || null);
    bindRocSessionForTab(targetTabId || null, {
      root: state.root || null,
      reason: options?.reason || 'roc-init-bind'
    }, { apply: true, syncUi: false });
    if(!ensureElements()){
      console.warn('ROC component init skipped: required elements missing');
      return;
    }
    const scheduleRocDrawBase = Shared.componentLifecycle?.createTabScopedFrameDebouncer
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(roc, 'roc', runRocDrawCycle, {
          reason: 'roc-draw-frame',
          onStaleDiscard: ({ args, meta }) => {
            const discardedOptions = args?.[0] && typeof args[0] === 'object' ? args[0] : {};
            const tabId = discardedOptions.tabId || meta?.tabId || null;
            deferRocScheduledDrawOwner(tabId, discardedOptions, 'roc-stale-frame-deferred');
          }
        })
      : runRocDrawCycle;
    const scheduleRocDrawInstrumented = (opts) => {
      const nextOpts = sanitizeRocDrawOptions(opts || {});
      const overlayReason = nextOpts.reason || (nextOpts.force ? 'manual-render' : 'schedule');
      const ownerSession = getRocSessionForDrawMeta(nextOpts, { reason: overlayReason, create: false });
      if(ownerSession){
        updateRocDrawRuntime(ownerSession, runtime => {
          runtime.scheduled = true;
          runtime.requestOptions = normalizeRocQueuedDrawOptions(nextOpts);
          runtime.lastStatus = 'scheduled';
          runtime.lastReason = nextOpts.reason || runtime.lastReason || null;
        });
      }
      const suppressOverlay = nextOpts.viewOnly === true || nextOpts.silentOverlay === true;
      if(nextOpts.force && !suppressOverlay){
        markRocOverlayPending(overlayReason);
        forceRocOverlay(overlayReason, { message: 'Rendering ROC/PR plot...' });
      }else if(!suppressOverlay){
        queueRocOverlay(overlayReason);
      }
      const runSchedule = () => {
        const handle = scheduleRocDrawBase(nextOpts);
        if(handle == null || handle === false){
          settleRocScheduledDrawFromOptions(nextOpts, 'roc-frame-schedule-rejected');
        }
        return handle;
      };
      if(Shared.componentLifecycle?.runDrawWithOverlayPaintGate?.({
        component: roc,
        componentKey: 'roc',
        options: nextOpts,
        tabId: nextOpts.tabId || getRocProjectionTabId() || null,
        reason: overlayReason,
        overlayController: rocOverlayController,
        delayForOverlay: !suppressOverlay,
        debugLog: console.debug,
        onFrameStale: scoped => {
          deferRocScheduledDrawOwner(nextOpts.tabId || scoped?.tabId || null, nextOpts, 'roc-overlay-frame-deferred');
        },
        run: runSchedule
      })){
        return;
      }
      runSchedule();
    };
    scheduleDrawRocRaw = Shared.workspaceTabs?.createTabScopedScheduler
      ? Shared.workspaceTabs.createTabScopedScheduler({
          componentKey: 'roc',
          debugLabel: 'roc',
          getTabId: () => getRocProjectionTabId() || null,
          scheduleRaw: scheduleRocDrawInstrumented
        })
      : scheduleRocDrawInstrumented;
    const managerSession = getActiveRocSessionForState();
    rocAutoDrawManager = null;
    if(Shared.hot?.createAutoDrawManager){
      rocAutoDrawManager = Shared.hot.createAutoDrawManager({
        component: 'roc',
        state,
        thresholds: {
          rows: ROC_AUTO_DRAW_ROW_THRESHOLD,
          cols: ROC_AUTO_DRAW_COL_THRESHOLD,
          cells: ROC_AUTO_DRAW_CELL_THRESHOLD
        },
        getHot: () => state.hot,
        elements: {
          renderRow: () => refs.renderRow,
          renderButton: () => refs.renderButton,
          notice: () => refs.autoDrawNotice
        },
        debugLog: console.debug
      });
      if(managerSession){
        managerSession.managers.autoDraw = rocAutoDrawManager;
        managerSession.updatedAt = Date.now();
      }
    }
    if(rocAutoDrawManager){
      rocAutoDrawManager.setScheduleRaw(scheduleDrawRocRaw);
      rocAutoDrawManager.setElements({
        renderRow: refs.renderRow,
        renderButton: refs.renderButton,
        notice: refs.autoDrawNotice
      });
      state.scheduleDraw = (opts) => rocAutoDrawManager.schedule(opts);
      const activeSession = getActiveRocSessionForState();
      if(activeSession){
        activeSession.managers.autoDraw = rocAutoDrawManager;
        activeSession.timers.scheduleDraw = state.scheduleDraw;
        activeSession.updatedAt = Date.now();
      }
      rocAutoDrawManager.updateUi();
      const passiveInit = options?.suppressDraw === true
        || options?.suppressAutoDraw === true
        || options?.liveDomFastPath === true
        || options?.liveDomReuse === true
        || options?.passiveControls === true
        || options?.restoreRenderCache === true
        || options?.restoreTransaction === true;
      // Passive activation/reopen projects the owner-canonical AutoDraw state. Re-evaluating
      // thresholds from whichever DOM table happens to be mounted can mutate another owner's
      // scheduling state before its payload/cache is bound.
      if(!passiveInit){
        rocAutoDrawManager.evaluateThresholds();
      }
      syncRocAutoDrawNoticeWidth('auto-draw-init');
    }else{
      state.scheduleDraw = scheduleDrawRocRaw;
      const activeSession = getActiveRocSessionForState();
      if(activeSession){
        activeSession.timers.scheduleDraw = state.scheduleDraw;
        activeSession.updatedAt = Date.now();
      }
    }
    console.debug('Debug: roc scheduleDraw configured via tab-scoped lifecycle frame', { guarded: !!rocAutoDrawManager }); // Debug: scheduler setup
    state.layout = Shared.componentLayout?.createStandardPanels({
      componentName: 'roc',
      tabId: targetTabId || undefined,
      root: state.root || undefined,
      reason: options?.reason || 'roc-init',
      selectors: {
        tablePanel: '#rocTablePanel',
        graphPanel: '#rocGraphPanel',
        panelResizer: '#rocPanelResizer',
        hotWrapper: '#rocHotWrapper',
        hotContainer: '#rocHot',
        svgBox: () => queryRocRoot('#rocGraphPanel .svgbox'),
        resizeTarget: () => queryRocRoot('#rocGraphPanel .svgbox')
      },
        scheduleDraw: options => scheduleActiveRocDraw(options && typeof options === 'object' ? options : {}),
        preserveGraphContent: false,
        skipScheduleOnObserver: true,
        panelSyncOptions: {
          disableAutoWidthClamp: true,
          lockGraphPanelWidth: false
        },
        onAfterSync: () => {
        syncRocAutoDrawNoticeWidth('panel-sync');
        ensureRocLegendControlPlacement();
      },
      onMinSvgWidth: value => {
        state.minSvgWidth = Math.max(0, Number(value) || 0);
        console.debug('Debug: roc layout min width update', { value: state.minSvgWidth });
      },
      resizableBoxOptions: {
        cartesianLayoutTransactionEnabled: true,
        onResize: phase => {
          const resizePhase = typeof phase === 'string' ? phase : '';
          if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
            console.debug('Debug: roc layout onResize schedule trigger', { phase: resizePhase || null });
          }
          ensureRocLegendControlPlacement();
          scheduleRocNoticeWidth('resize');
          scheduleRocViewRefresh('resize', {
            force: true,
            silentOverlay: true,
            resizePhase: resizePhase || null
          });
        }
      }
    });
    if(state.layout?.elements?.svgBox){
      refs.svgBox = state.layout.elements.svgBox;
      ensureRocLegendControlPlacement();
    }
    syncRocSessionManagersFromActive();
    syncRocSessionRefsFromActive();
    const scheduleLegendPlacement = typeof Shared.componentLifecycle?.createTabScopedFrameDebouncer === 'function'
      ? Shared.componentLifecycle.createTabScopedFrameDebouncer(roc, 'roc', () => ensureRocLegendControlPlacement(), { reason: 'roc-legend-placement' })
      : null;
    if(scheduleLegendPlacement){
      scheduleLegendPlacement({ tabId: getRocProjectionTabId() || null, reason: 'roc-legend-placement' });
    }else{
      ensureRocLegendControlPlacement();
    }
    state.layout?.setScheduleDraw?.(options => scheduleActiveRocDraw(options && typeof options === 'object' ? options : {}));
    ensureRocFontEventListener();
    state.layout?.syncPanels?.();
    scheduleRocNoticeWidth('init');
    ensureHotForActiveTab();
    initControls();
    initNotes();
    initExampleAndImport();
    initExportsAndFiles();
    if(options.skipInitialDraw !== true && options.suppressDraw !== true && options.suppressAutoDraw !== true){
      scheduleActiveRocDraw({ reason: 'roc-init-complete' });
    }
    ensureEmptyPayloadTemplate();
    captureRocSessionStateFromActive(getRocProjectionSession({ reason: 'roc-projection-mutation' }), { reason: 'roc-init-complete', captureStatsPanel: false });
    roc.__domSentinel = getRocNodeById('rocHot');
    roc.ready = true;
    console.debug('Debug: ROC component initialized');
    global.scheduleDrawRoc = () => scheduleActiveRocDraw({ reason: 'roc-public-schedule' });
  }

  roc.init = init;
  roc.ensure = function ensure(options = {}){
    if(typeof Shared.workspaceTabs?.ensureActiveDomBindings === 'function'){
      const rebound = Shared.workspaceTabs.ensureActiveDomBindings({
        componentKey: 'roc',
        tabLike: options.tab || options.tabId || null,
        meta: options,
        sentinelSelector: '#rocHot',
        getCurrentRoot: () => state.root || null,
        getCurrentSentinel: () => roc.__domSentinel || null,
        rebind: (info) => {
          const nextTabId = info?.tab?.id || info?.tabId || options.tabId || (options.tab && typeof options.tab === 'object' ? options.tab.id : options.tab) || null;
          state.root = info?.root || resolveRocRoot(info?.tab || nextTabId || null) || state.root || null;
          bindRocSessionForTab(info?.tab || nextTabId || null, { ...(options || {}), root: state.root || null, reason: options.reason || 'workspace-dom-rebind' }, { apply: true, syncUi: false });
          if(options?.liveDomFastPath === true || options?.liveDomReuse === true || options?.passiveControls === true){
            roc.__boundTabId = nextTabId || getRocProjectionTabId() || null;
            syncRocSessionRefsFromActive();
            syncRocSessionManagersFromActive();
            roc.__domSentinel = info?.mountedSentinel || getRocNodeById('rocHot');
            roc.ready = true;
            console.debug('Debug: roc passive DOM rebind', { tabId: getRocProjectionTabId() || null });
            return;
          }
          roc.ready = false;
          init({ root: state.root || undefined, tabId: nextTabId || null, reason: 'workspace-dom-rebind' });
        }
      });
      if(rebound?.rebound){
        return;
      }
    }
    if(!roc.ready){
      init({ ...options, tabId: options.tabId || options.tab?.id || getRocProjectionTabId() || undefined, reason: options.reason || 'ensure' });
    }
  };
  roc.activateTab = Shared.componentLifecycle?.bindTabActivation?.({
    component: roc,
    componentKey: 'roc',
    resolveRoot: tabLike => resolveRocRoot(tabLike || null),
    setRoot: root => { state.root = root; },
    ensureBindings: (tabLike, meta) => {
      if(typeof Shared.workspaceTabs?.ensureActiveDomBindings !== 'function'){
        return false;
      }
      const targetTabId = (tabLike && typeof tabLike === 'object' ? tabLike.id : tabLike) || meta?.tabId || null;
      const rebound = Shared.workspaceTabs.ensureActiveDomBindings({
        componentKey: 'roc',
        tabLike: tabLike || null,
        meta,
        sentinelSelector: '#rocHot',
        getCurrentRoot: () => state.root || null,
        getCurrentSentinel: () => roc.__domSentinel || null,
        rebind: info => {
          const nextTabId = info?.tab?.id || info?.tabId || targetTabId || null;
          state.root = info?.root || resolveRocRoot(tabLike || nextTabId || null) || state.root || null;
          bindRocSessionForTab(info?.tab || nextTabId || null, { ...(meta || {}), root: state.root || null, reason: meta?.reason || 'activate-tab-rebind' }, { apply: true, syncUi: false });
          if(meta?.liveDomFastPath === true || meta?.liveDomReuse === true || meta?.passiveControls === true){
            roc.__boundTabId = nextTabId || getRocProjectionTabId() || null;
            syncRocSessionRefsFromActive();
            syncRocSessionManagersFromActive();
            roc.__domSentinel = info?.mountedSentinel || getRocNodeById('rocHot');
            roc.ready = true;
            console.debug('Debug: roc passive DOM rebind', { tabId: getRocProjectionTabId() || null });
            return;
          }
          roc.ready = false;
          init({ root: state.root || undefined, tabId: nextTabId || null, reason: 'activate-tab-rebind' });
        }
      });
      return !!rebound?.rebound;
    },
    init: options => init(options),
    afterReady: (tabLike, meta = {}) => {
      bindRocSessionForTab(tabLike || meta?.tabId || null, { ...(meta || {}), reason: meta?.reason || 'roc-activate-bind-session' }, { apply: true, syncUi: true });
      scheduleRocStatsReportOrderPin();
      ensureHotForActiveTab();
      syncRocClassificationControls();
      syncRocSessionManagersFromActive();
      const ownerSession = getActiveRocSessionForState();
      rocAutoDrawManager?.evaluateThresholds?.();
      captureRocSessionStateFromActive(ownerSession, {
        reason: 'roc-activation-auto-draw-thresholds',
        syncControls: false
      });
      projectRocParameterObservables(ownerSession);
      const deferredDraw = consumeRocDeferredDraw(ownerSession);
      const expectedGraphType = state.controls?.graphType || 'roc';
      const frameMatchesOwner = hasRocPublishedGraphType(resolveRocRenderCacheRoot(ownerSession?.tabId || null), expectedGraphType);
      if(deferredDraw || !frameMatchesOwner || Shared.prismAnalyses.currentNativeStatsImport(ownerSession)){
        scheduleRocDrawForSession(ownerSession, {
          ...(deferredDraw || {}),
          tabId: ownerSession?.tabId || deferredDraw?.tabId || null,
          force: !frameMatchesOwner || deferredDraw?.force === true,
          viewOnly: !frameMatchesOwner || deferredDraw?.viewOnly === true,
          silentOverlay: !frameMatchesOwner || deferredDraw?.silentOverlay === true,
          reason: !frameMatchesOwner ? 'roc-activation-frame-sync' : (deferredDraw?.reason || 'roc-activation-deferred-draw')
        });
      }
    },
    getSentinel: () => getRocNodeById('rocHot')
  }) || function activateTab(tab, meta = {}){
    const targetTabId = (tab && typeof tab === 'object' ? tab.id : tab) || meta?.tabId || null;
    roc.__boundTabId = targetTabId || getRocProjectionTabId() || null;
    state.root = resolveRocRoot(tab || targetTabId || null);
    bindRocSessionForTab(targetTabId || null, { root: state.root || null, reason: meta?.reason || 'activate-tab' }, { apply: true, syncUi: true });
    pinRocStatsReportAfterMetrics();
    if(!roc.ready){ init({ root: state.root || undefined, tabId: targetTabId || undefined, reason: meta?.reason || 'activate-tab' }); return; }
    ensureHotForActiveTab();
    const ownerSession = getActiveRocSessionForState();
    rocAutoDrawManager?.evaluateThresholds?.();
    captureRocSessionStateFromActive(ownerSession, {
      reason: 'roc-activation-auto-draw-thresholds',
      syncControls: false
    });
    const deferredDraw = consumeRocDeferredDraw(ownerSession);
    const expectedGraphType = state.controls?.graphType || 'roc';
    const frameMatchesOwner = hasRocPublishedGraphType(resolveRocRenderCacheRoot(ownerSession?.tabId || null), expectedGraphType);
    if(deferredDraw || !frameMatchesOwner || Shared.prismAnalyses.currentNativeStatsImport(ownerSession)){
      scheduleRocDrawForSession(ownerSession, {
        ...(deferredDraw || {}),
        tabId: ownerSession?.tabId || deferredDraw?.tabId || null,
        force: !frameMatchesOwner || deferredDraw?.force === true,
        viewOnly: !frameMatchesOwner || deferredDraw?.viewOnly === true,
        silentOverlay: !frameMatchesOwner || deferredDraw?.silentOverlay === true,
        reason: !frameMatchesOwner ? 'roc-activation-frame-sync' : (deferredDraw?.reason || 'roc-activation-deferred-draw')
      });
    }
    roc.__domSentinel = getRocNodeById('rocHot');
  };
  roc.draw = function drawRoc(meta = {}){
    const nextReason = meta?.reason || 'roc-draw';
    if(Shared.componentLifecycle?.shouldSuppressDraw?.('roc', { ...(meta || {}), tabId: meta?.tabId || getRocProjectionTabId() || null, reason: nextReason })){
      console.debug('Debug: roc draw suppressed by lifecycle', { reason: nextReason, tabId: meta?.tabId || getRocProjectionTabId() || null });
      Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'roc', tabId: meta?.tabId || getRocProjectionTabId() || null, action: 'draw-suppressed', reason: nextReason, details: { source: 'roc.draw' } });
      return;
    }
    Shared.componentLifecycle?.emitLifecycleEvent?.({ componentKey: 'roc', tabId: meta?.tabId || getRocProjectionTabId() || null, action: 'draw-executed', reason: nextReason, details: { source: 'roc.draw' } });
    console.debug('Debug: roc draw requested', {
      tabId: meta?.tabId || getRocProjectionTabId() || null,
      sessionGeneration: meta?.sessionGeneration || null,
      reason: meta?.reason || 'roc-draw'
    });
    const drawSession = getRocSessionForDrawMeta(meta || {}, { reason: nextReason });
    if(drawSession && !isRocSessionActive(drawSession)){
      return false;
    }
    return runRocDrawCycle({ ...(meta || {}), tabId: drawSession?.tabId || meta?.tabId || undefined, reason: nextReason });
  };
  roc.cancelCurrentDraw = function cancelCurrentDraw(meta = {}){
    const tabId = meta?.tabId || getRocProjectionTabId() || null;
    try{ roc.__asyncScope?.cancelAllForTab?.(tabId, meta?.reason || 'roc-draw-cancel'); }catch(_err){}
    settleRocScheduledDrawOwner(tabId, null, meta?.reason || 'roc-draw-cancel');
    const owner = tabId ? getRocSession(tabId, { tabId, reason: 'roc-draw-cancel-runtime' }, { create: false }) : null;
    if(owner){
      cleanupRocFramePublication(owner);
      updateRocDrawRuntime(owner, runtime => {
        runtime.generation = Number(runtime.generation || 0) + 1;
        runtime.scheduled = false;
        runtime.inProgress = false;
        runtime.deferredOptions = null;
        runtime.requestOptions = null;
        runtime.lastStatus = 'cancelled';
      });
    }
    resolveRocOverlay({ reason: meta?.reason || 'cancelled', tabId });
    Shared.componentLifecycle?.emitLifecycleEvent?.({
      componentKey: 'roc',
      tabId,
      action: 'draw-cancelled',
      reason: meta?.reason || 'roc-draw-cancel'
    });
    return true;
  };
  roc.scheduleDraw = () => scheduleActiveRocDraw({ reason: 'roc-public-schedule' });
  roc.save = () => global.Main?.fileActions?.save?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };
  roc.saveAs = () => global.Main?.fileActions?.saveAs?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };
  roc.open = () => global.Main?.fileActions?.open?.() || { status: 'error', reason: 'workspace-file-action-unavailable' };
  roc.loadFromPayload = function loadFromPayload(payload, options = {}){
    if(options.restoreRenderCache !== true && options.restoreTransaction !== true){
      invalidateRocRenderCacheForTab(
        options.tabId || options.workspaceTabId || getRocProjectionTabId() || null,
        options.source || options.reason || 'roc-payload-load'
      );
    }
    if(!applyRocPayload(payload, { source: 'payload', ...options })){
      console.warn('roc payload application failed', { source: 'payload' });
      return false;
    }
    return true;
  };

  function restoreChildren(node, payload){
    if(!node || !payload || !payload.fragment){ return false; }
    const count = Number(payload.count);
    const hasChildren = Number(payload.fragment?.childNodes?.length || 0) > 0;
    if(Number.isFinite(count) && count <= 0 && !hasChildren){ return false; }
    while(node.firstChild){
      node.removeChild(node.firstChild);
    }
    node.appendChild(payload.fragment);
    return true;
  }

  function getRocRenderCacheMetadata(cache){
    return cache?.__graphitixRenderCache && typeof cache.__graphitixRenderCache === 'object'
      ? cache.__graphitixRenderCache
      : null;
  }

  function isPublishedRocSeriesPath(node){
    if(!node || String(node.tagName || '').toLowerCase() !== 'path'){
      return false;
    }
    const series = String(node.getAttribute?.('data-series') || '').trim();
    const pathData = String(node.getAttribute?.('d') || '').trim();
    return !!series && pathData.length > 1;
  }

  function findPublishedRocSeriesPath(container){
    if(!container?.querySelectorAll){
      return null;
    }
    const candidates = container.querySelectorAll('#rocSvg path[data-series], svg path[data-series], path[data-series]');
    for(let index = 0; index < candidates.length; index += 1){
      if(isPublishedRocSeriesPath(candidates[index])){
        return candidates[index];
      }
    }
    return null;
  }

  function rocFragmentPayloadHasGraph(payload){
    if(!payload || typeof payload !== 'object'){
      return false;
    }
    const fragment = payload.fragment || null;
    if(fragment && typeof fragment.querySelectorAll === 'function'){
      return !!findPublishedRocSeriesPath(fragment);
    }
    if(payload.__graphitixKind === 'fragment-payload' && Array.isArray(payload.nodes)){
      return payload.nodes.some(node => {
        const markup = String(node?.markup || '');
        return /<path\b/i.test(markup)
          && /\bdata-series\s*=\s*["'][^"']+["']/i.test(markup)
          && /\bd\s*=\s*["'][^"']{2,}["']/i.test(markup);
      });
    }
    return false;
  }

  function resolveRocRenderCacheRoot(tabLike = null){
    const targetTabId = normalizeRocSessionTabId(tabLike || getRocProjectionTabId() || null, {});
    if(targetTabId){
      return resolveRocOwnedRoot(targetTabId, { allowProjected: false })
        || (String(getRocProjectionTabId() || '') === String(targetTabId) ? (normalizeRocRefValue(refs.root) || normalizeRocRefValue(state.root) || null) : null);
    }
    return normalizeRocRefValue(refs.root) || normalizeRocRefValue(state.root) || null;
  }

  function hasRocPublishedGraph(root = null){
    const ownerRoot = root || resolveRocRenderCacheRoot();
    const plot = ownerRoot?.querySelector?.('#rocPlot') || refs.plotDiv || null;
    // A completed ROC/PR graph is identified by the renderer-owned series path,
    // independent of transient layout geometry. This remains valid during tab
    // deactivation and in JSDOM where bounding boxes are intentionally zero.
    return !!findPublishedRocSeriesPath(plot);
  }

  function hasRocPublishedGraphType(root = null, graphType = 'roc'){
    const ownerRoot = root || resolveRocRenderCacheRoot();
    const svg = ownerRoot?.querySelector?.('#rocSvg') || null;
    if(!svg){ return false; }
    const expected = String(graphType || 'roc').toLowerCase() === 'pr' ? 'pr' : 'roc';
    const stamped = String(svg.dataset?.rocGraphType || '').toLowerCase();
    if(stamped){ return stamped === expected; }
    const text = String(svg.textContent || '');
    return expected === 'pr'
      ? /Precision-Recall|Average Precision|\bAP\b/i.test(text)
      : /ROC curve|False Positive Rate|\bAUC\b/i.test(text);
  }

  function captureRocRenderCacheMetadata(meta = {}, sourceSvg = null){
    const requestedTabId = normalizeRocSessionTabId(meta?.tab || meta?.tabId || meta?.workspaceTabId || null, meta);
    const ownerTabId = getRocProjectionTabId() || requestedTabId || null;
    const extra = {
      rocReportVersion: ROC_REPORT_VERSION,
      width: sourceSvg?.getAttribute?.('width') || '',
      height: sourceSvg?.getAttribute?.('height') || '',
      viewBox: sourceSvg?.getAttribute?.('viewBox') || ''
    };
    return Shared.renderCacheSchema?.createMetadata?.({ component: 'roc', tabId: ownerTabId, complete: false, extra })
      || { version: 2, component: 'roc', type: 'roc', tabId: ownerTabId, complete: false, ...extra };
  }

  function isCompleteRocRenderCache(cache){
    if(!cache || typeof cache !== 'object' || !rocFragmentPayloadHasGraph(cache.plot)){
      return false;
    }
    const cacheMeta = getRocRenderCacheMetadata(cache);
    return cacheMeta?.complete === true && cacheMeta?.type === 'roc';
  }

  function getRocRenderCacheOwner(meta = {}, reason = 'roc-render-cache'){
    const source = meta && typeof meta === 'object' ? meta : {};
    const explicitSession = ensureRocSessionOwnershipShape(source.session);
    if(explicitSession){
      return explicitSession;
    }
    const requestedTabId = normalizeRocSessionTabId(
      source.tab || source.tabId || source.workspaceTabId || null,
      source
    );
    if(requestedTabId){
      return getRocSession(requestedTabId, {
        ...source,
        tabId: requestedTabId,
        reason
      }, { create: false });
    }
    return getActiveRocSessionForState();
  }

  function registerRocCurveKeyboard(curveEl, ownerTabId = null){
    const plotRoot = curveEl?.closest?.('#rocPlot')
      || getRocNodeById('rocPlot', ownerTabId)
      || refs.plotDiv
      || null;
    if(!curveEl || !plotRoot){ return false; }
    const resolvedOwnerTabId = ownerTabId
      || plotRoot.dataset?.rocRenderedTabId
      || plotRoot.dataset?.workspaceTabId
      || getRocProjectionTabId();
    Shared.chartPointKeyboard?.attach(plotRoot, {
      componentKey: 'roc',
      componentLabel: 'ROC',
      instructions: 'Arrow keys move between curves. Enter opens curve formatting.',
      pointSelector: 'path[data-series]',
      ownerTabId: resolvedOwnerTabId,
      getCurrentOwnerTabId: getRocProjectionTabId,
      describePoint: data => data?.seriesName
        ? 'ROC curve, ' + data.seriesName
        : 'ROC curve'
    });
    return Shared.chartPointKeyboard?.registerPoint(plotRoot, curveEl, {
      seriesName: String(curveEl.getAttribute('data-series') || '').trim()
    }) === true;
  }

  function bindRocCurveFormatInteraction(curveEl, ownerTabId = null){
    if(!curveEl){ return false; }
    registerRocCurveKeyboard(curveEl, ownerTabId);
    if(curveEl.__graphitixRocStrokeFormatBound === true){
      return false;
    }
    try{
      curveEl.style.cursor = 'pointer';
      curveEl.addEventListener('click', event => {
        try{ event.stopPropagation(); }catch(_err){}
        showRocStrokeFormatControls(event.currentTarget);
      });
      Object.defineProperty(curveEl, '__graphitixRocStrokeFormatBound', {
        value: true,
        configurable: true
      });
      return true;
    }catch(_err){
      return false;
    }
  }

  function rehydrateRocCurveInteractions(root = null, ownerTabId = null){
    const ownerRoot = root || resolveRocRenderCacheRoot();
    const svg = ownerRoot?.querySelector?.('#rocSvg') || refs.plotDiv?.querySelector?.('#rocSvg') || null;
    if(!svg?.querySelectorAll){
      return 0;
    }
    let rebound = 0;
    svg.querySelectorAll('path[data-series]').forEach(curve => {
      if(bindRocCurveFormatInteraction(curve, ownerTabId)){
        rebound += 1;
      }
    });
    return rebound;
  }

  function restoreRocStatsSurfaceFromOwner(owner = null){
    const shaped = ensureRocSessionOwnershipShape(owner || getActiveRocSessionForState());
    if(!shaped){
      return false;
    }
    const model = selectRocStatsPanelModel(
      shaped.results?.statsPanelModel,
      shaped.state?.statsPanelModel,
      isRocSessionActive(shaped) ? state.statsPanelModel : null
    );
    if(!rocStatsPanelModelHasContent(model)){
      return false;
    }
    const ownerRoot = resolveRocOwnedRoot(shaped.tabId || null, { allowProjected: isRocSessionActive(shaped) });
    const ownerRefs = resolveRocStatsRefsForSession(shaped, { root: ownerRoot, tabId: shaped.tabId || null });
    return restoreRocStatsPanelModel(model, {
      session: shaped,
      refs: ownerRefs,
      root: ownerRoot,
      tabId: shaped.tabId || null
    });
  }

  roc.captureRenderCache = function captureRenderCache(meta = {}){
    const owner = getRocRenderCacheOwner(meta, 'roc-render-cache-capture');
    if(!owner || !isRocSessionActive(owner)){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        console.debug('Debug: roc render cache capture skipped for inactive owner', {
          tabId: owner?.tabId || meta?.tabId || null,
          activeTabId: getRocProjectionTabId() || null
        });
      }
      return null;
    }
    const targetTabId = owner.tabId || normalizeRocSessionTabId(meta?.tab || meta?.tabId || null, meta) || null;
    const ownerRoot = resolveRocRenderCacheRoot(targetTabId);
    const plot = ownerRoot?.querySelector?.('#rocPlot') || getRocNodeById('rocPlot', targetTabId) || refs.plotDiv || null;
    const svg = plot?.querySelector?.('#rocSvg') || plot?.querySelector?.('svg') || null;
    if(!plot || !svg || !hasRocPublishedGraph(ownerRoot)){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        console.debug('Debug: roc render cache capture skipped', {
          reason: !plot ? 'missing-plot-host' : (!svg ? 'missing-svg' : 'graph-not-published'),
          tabId: targetTabId
        });
      }
      return null;
    }
    const plotCache = Shared.componentLifecycle?.snapshotCacheableChildren?.(plot) || null;
    if(!rocFragmentPayloadHasGraph(plotCache)){
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        console.debug('Debug: roc render cache capture skipped', {
          reason: 'empty-graph-fragment',
          tabId: targetTabId
        });
      }
      return null;
    }
    const cacheMeta = captureRocRenderCacheMetadata({ ...meta, tabId: targetTabId }, svg);
    cacheMeta.complete = true;
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      console.debug('Debug: roc render cache captured', {
        plotNodes: plotCache?.count || 0,
        tabId: targetTabId
      });
    }
    // Cache only the published graph. Statistics are durable session state and are
    // rebuilt on restore; serializing their DOM would preserve dead event handlers.
    const cache = { plot: plotCache, graphOnly: true, __graphitixRenderCache: cacheMeta };
    Object.defineProperty(cache, '__graphitixLiveDomPreserved', { value: true });
    return cache;
  };

  roc.canRestoreRenderCache = function canRestoreRenderCache(cache, meta = {}){
    if(!isCompleteRocRenderCache(cache)){
      return false;
    }
    const cacheMeta = getRocRenderCacheMetadata(cache);
    // Legacy graph caches can bypass the report redraw during archive activation.
    if(cacheMeta?.rocReportVersion !== ROC_REPORT_VERSION){ return false; }
    if(cacheMeta?.tabId && meta?.tabId && String(cacheMeta.tabId) !== String(meta.tabId)){
      return false;
    }
    return Shared.componentLifecycle?.validateRenderCache?.(cache, meta, {
      componentKey: 'roc',
      graph: {
        selectors: ['#rocSvg path[data-series][d]', 'svg path[data-series][d]'],
        markupPattern: /<path\b(?=[^>]*\bdata-series\s*=)(?=[^>]*\bd\s*=)/i
      },
      requiredSections: [],
      requireGraph: true
    }) ?? true;
  };

  roc.hasRenderedGraph = function hasRenderedGraph(meta = {}){
    const root = meta?.root
      || Shared.workspaceTabs?.getMountedRoot?.(meta?.tab || meta?.tabId || null, 'roc')
      || resolveRocRenderCacheRoot(meta?.tab || meta?.tabId || null)
      || null;
    return hasRocPublishedGraph(root);
  };

  roc.isIdleForSnapshot = function isIdleForSnapshot(meta = {}){
    const owner = getRocSession(meta?.session || meta?.tab || meta?.tabId || null, {
      ...(meta || {}),
      reason: meta?.reason || 'roc-idle-snapshot'
    }, { create: false }) || getActiveRocSessionForState();
    const runtime = getRocDrawRuntime(owner);
    // Auto-draw's drawPending flag means "edits are waiting for a manual Update Plot";
    // it is not an in-flight publication. Snapshot readiness follows the same contract as
    // Box/Scatter and blocks only on accepted/running draw work. Render-cache provenance
    // separately prevents an older published frame from being certified for newer payload.
    return !Shared.prismAnalyses.currentNativeStatsImport(owner) && isRocDrawRuntimeSnapshotIdle(runtime);
  };

  roc.isRenderCacheCurrent = function isRenderCacheCurrent(meta = {}){
    const owner = getRocSession(meta?.session || meta?.tab || meta?.tabId || null, {
      ...(meta || {}),
      reason: meta?.reason || 'roc-render-cache-currentness'
    }, { create: false }) || getActiveRocSessionForState();
    if(!owner || !isRocSessionActive(owner)){
      return false;
    }
    const runtime = getRocDrawRuntime(owner);
    if(!isRocDrawRuntimeCacheCurrent(runtime)){
      return false;
    }
    // Shared AutoDraw uses drawPending to mean that canonical data/controls are newer than
    // the published graph because the user is in manual-render mode. That state is safe to
    // save, but the current DOM must not be stamped as a cache for the newer payload.
    const expectedGraphType = owner.state?.controls?.graphType || state.controls?.graphType || 'roc';
    const ownerRoot = resolveRocRenderCacheRoot(owner.tabId || meta?.tabId || null);
    return state.drawPending !== true && hasRocPublishedGraphType(ownerRoot, expectedGraphType);
  };

  roc.awaitReadyForSnapshot = async function awaitReadyForSnapshot(meta = {}){
    const explicitOwner = meta?.session || meta?.tab || meta?.tabId || meta?.workspaceTabId
      || meta?.__workspaceSessionMeta?.tabId || null;
    const requestedTabId = String(
      (typeof explicitOwner === 'string' || typeof explicitOwner === 'number')
        ? explicitOwner
        : (explicitOwner?.tabId || explicitOwner?.id || explicitOwner?.workspaceTabId
          || meta?.tabId || meta?.workspaceTabId || meta?.__workspaceSessionMeta?.tabId || '')
    ).trim();
    const owner = explicitOwner
      ? (requestedTabId ? getRocSession(requestedTabId, {
          ...(meta || {}),
          tabId: requestedTabId,
          reason: meta?.reason || 'roc-snapshot-ready-owner'
        }, { create: false }) : null)
      : getActiveRocSessionForState();
    if(explicitOwner && !owner){
      return {
        ok: false,
        componentKey: 'roc',
        tabId: requestedTabId || null,
        reason: 'roc-snapshot-owner-unresolved'
      };
    }
    if(owner && isRocSessionActive(owner)){
      const controls = syncRocRuntimeControlsFromDom(owner);
      const expectedGraphType = controls.graphType || owner.state?.controls?.graphType || 'roc';
      const ownerRoot = resolveRocRenderCacheRoot(owner.tabId || meta?.tabId || null);
      const runtime = getRocDrawRuntime(owner);
      const drawInFlight = runtime.scheduled === true || runtime.inProgress === true;
      if(!hasRocPublishedGraphType(ownerRoot, expectedGraphType) && !drawInFlight){
        scheduleRocDrawForSession(owner, {
          tabId: owner.tabId || meta?.tabId || null,
          force: true,
          viewOnly: true,
          silentOverlay: true,
          reason: 'roc-snapshot-frame-sync'
        });
      }
    }
    const readiness = await (Shared.componentLifecycle?.awaitReadyForSnapshot?.(roc, { ...meta, componentKey: 'roc' })
      || { ok: true, skipped: true, reason: 'missing-componentLifecycle' });
    if(readiness?.ok && owner && isRocSessionActive(owner)){
      const expectedGraphType = owner.state?.controls?.graphType || state.controls?.graphType || 'roc';
      if(!hasRocPublishedGraphType(resolveRocRenderCacheRoot(owner.tabId || meta?.tabId || null), expectedGraphType)){
        return { ...readiness, ok: false, reason: 'roc-frame-mode-not-published', graphType: expectedGraphType };
      }
    }
    return readiness;
  };

  roc.rehydrateGraphInteractions = function rehydrateGraphInteractions(meta = {}){
    const owner = getRocRenderCacheOwner(meta, 'roc-render-cache-interaction-rehydrate');
    const root = meta.root || resolveRocRenderCacheRoot(owner?.tabId || meta.tabId || null);
    const svg = root?.querySelector?.('#rocSvg') || meta.svgs?.find?.(node => node?.id === 'rocSvg') || null;
    if(!owner || !svg){ return false; }
    const axesReady = axisControls?.rehydrateAxisElements?.(svg, (axis, _element, metadata) =>
      buildRocAxisControlConfig(axis, owner, metadata)
    ) !== false;
    const textReady = rehydrateRocInlineTextInteractions(svg, owner);
    const title = svg.querySelector?.('[data-font-role="graphTitle"]') || null;
    const titleDragReady = !title
      || Shared.rehydrateLabelDrag?.(title, svg, {
        owner,
        tabId: owner.tabId,
        onPositionChange: position => patchRocLabelPosition(owner, 'title', {
          x: position.x,
          y: position.y,
          relX: position.relX,
          relY: position.relY
        }, { reason: 'roc-title-position' })
      }) === true;
    const axisLabelDragsReady = Shared.rehydrateLabelDrags?.(svg, {
      owner,
      tabId: owner.tabId,
      onPositionChange: (key, _label, position) => patchRocLabelPosition(owner, key, {
        x: position.x,
        y: position.y,
        relX: position.relX,
        relY: position.relY
      }, { reason: `roc-${key}-position` })
    }) !== false;
    rehydrateRocCurveInteractions(root, owner.tabId);
    bindRocLegendInteractions(
      svg.querySelector?.('[data-legend-viewport-content="true"]') || null,
      svg,
      owner
    );
    return axesReady && textReady && titleDragReady && axisLabelDragsReady;
  };

  roc.restoreRenderCache = function restoreRenderCache(cache, meta = {}){
    if(!isCompleteRocRenderCache(cache)){ return false; }
    const owner = getRocRenderCacheOwner(meta, 'roc-render-cache-restore');
    if(!owner || !isRocSessionActive(owner)){
      return false;
    }
    if(!roc.canRestoreRenderCache(cache, meta)){
      return false;
    }
    // Older archives can contain a formatted report but no durable numerical
    // summary. Run the existing owner redraw rather than certify a graph-only
    // restoration as a complete statistical result.
    if(owner.state?.analysisSignature && owner.state.statsPanelSignature === owner.state.analysisSignature
      && rocStatsPanelModelHasContent(owner.results?.statsPanelModel) && !currentRocCurveEstimates(owner)){
      return false;
    }
    const targetTabId = owner.tabId || normalizeRocSessionTabId(meta?.tab || meta?.tabId || null, meta) || null;
    const ownerRoot = resolveRocRenderCacheRoot(targetTabId);
    const plot = ownerRoot?.querySelector?.('#rocPlot') || getRocNodeById('rocPlot', targetTabId) || refs.plotDiv || null;
    const graphCachePayload = cache?.[cache?.__graphitixRenderCache?.graphicKey]
      || cache?.plot
      || cache?.preview
      || cache?.graph
      || cache?.svg
      || cache?.stage;
    const restoredPlot = restoreChildren(plot, graphCachePayload);
    if(!restoredPlot){
      return false;
    }
    const curveBindings = rehydrateRocCurveInteractions(ownerRoot, targetTabId);
    const requiresStatsRestore = rocStatsPanelModelHasContent(owner.results?.statsPanelModel || owner.state?.statsPanelModel || null);
    const statsRestored = requiresStatsRestore ? restoreRocStatsSurfaceFromOwner(owner) : true;
    const visuallyReady = hasRocPublishedGraph(ownerRoot);
    if(visuallyReady){
      chartStyle.rehydrateLegendViewports?.(plot);
      const svg = plot?.querySelector?.('#rocSvg') || null;
      bindRocLegendInteractions(
        svg?.querySelector?.('[data-legend-viewport-content="true"]') || null,
        svg,
        owner
      );
    }
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      console.debug('Debug: roc render cache restored', {
        visuallyReady,
        plot: restoredPlot,
        statsRestored,
        requiresStatsRestore,
        curveBindings,
        tabId: targetTabId
      });
    }
    return visuallyReady && (!requiresStatsRestore || statsRestored);
  };

  roc.__testHooks = Object.assign({}, roc.__testHooks, {
    getAdvisorRecommendation:computeRocAdvisorRecommendation,
    getSession: tabId => getRocSession(tabId, { tabId, reason: 'roc-test-session' }, { create: false }),
    restoreStatsSurfaceForOwner: tabId => {
      const session = getRocSession(tabId, { tabId, reason: 'roc-test-stats-surface-restore' }, { create: false });
      return restoreRocStatsSurfaceFromOwner(session);
    },
    resolveClassificationSetup: (labels, source = {}) => resolveRocClassificationSetup(labels, source),
    resolveAnalysisColumns:resolveRocAnalysisColumns,
    normalizeAnalysisRoles:normalizeRocAnalysisRoles,
    signatureSource:rocSignatureSource,
    buildCanonicalAnalysisPairs: (labels, scores, source = {}) => buildCanonicalAnalysisPairs(labels, scores, source),
    originalThreshold: (threshold, scoreDirection) => rocOriginalThreshold(threshold, scoreDirection),
    cutoffOperator: scoreDirection => rocCutoffOperator(scoreDirection),
    getAucDirectionWarning: (stats, graphType = 'roc') => getRocAucDirectionWarning(stats, graphType),
    getAucCiWarnings: (stats, graphType = 'roc') => getRocAucCiWarnings(stats, graphType),
    createDurableState: source => createDefaultRocDurableState(source),
    resolveImportedIntervalSettings: resolveRocImportedIntervalSettings,
    resolveIntervalPlan: resolveRocIntervalPlan,
    buildSeriesAnalysis: buildRocSeriesAnalysis,
    getConfidencePercent: getRocConfidencePercent,
    buildCompareSignature: source => buildRocCompareResultSignature(source),
    normalizeCompareResult:normalizeRocCompareResultModel,
    formatCompareResult:formatRocCompareResultText,
    buildAnalysisSignature: source => buildRocAnalysisSignature(source),
    buildSingleCurveSignature: source => buildRocSingleCurveSignature(source),
    captureSingleCurveInference: (seriesAnalyses, signature) => captureRocSingleCurveInference(seriesAnalyses, signature),
    captureCurveEstimates: captureRocCurveEstimates,
    currentCurveEstimates: currentRocCurveEstimates,
    hasCurrentHypothesisResults: hasCurrentRocHypothesisResults,
    applySingleCurveInference: (seriesAnalyses, savedModel, signature) => applyRocSingleCurveInference(seriesAnalyses, savedModel, signature),
    normalizeSingleCurveInference: source => normalizeRocSingleCurveInference(source),
    normalizeAnalysisSignatureData: data => normalizeRocAnalysisSignatureData(data),
    computeCurveMetric: (pairs, graphType = 'roc') => computeCurveMetric(Array.isArray(pairs) ? pairs : [], graphType),
    computeSingleAucInference: (pairs, alpha = 0.05, method = 'auto', options = {}) => computeSingleAucInference(Array.isArray(pairs) ? pairs : [], alpha, method, options),
    computeMannWhitneyInference: (pairs, method = 'auto') => computeMannWhitneyInference(Array.isArray(pairs) ? pairs : [], method),
    buildRankedCurve: (pairs, graphType = 'roc') => buildRankedCurve(Array.isArray(pairs) ? pairs : [], graphType),
    buildThresholdMetricsTable: (pairs, alpha = 0.05, intervalMethod = 'wilson') => buildRocThresholdMetricsTable(Array.isArray(pairs) ? pairs : [], alpha, intervalMethod),
    selectYoudenThreshold: rows => selectYoudenThreshold(Array.isArray(rows) ? rows : []),
    delongCurveDiff: (pairs1,pairs2,alpha=0.05) => delongCurveDiff(pairs1,pairs2,alpha),
    bootstrapCurveDiff: (pairs1, pairs2, graphType = 'roc', iterations = ROC_RESAMPLING_DEFAULT_ITERATIONS, seed = ROC_RESAMPLING_DEFAULT_SEED) => bootstrapCurveDiff(
      Array.isArray(pairs1) ? pairs1 : [],
      Array.isArray(pairs2) ? pairs2 : [],
      graphType,
      { iterations, seed }
    ),
    permutationCurveDiff: (pairs1, pairs2, graphType = 'roc', iterations = ROC_RESAMPLING_DEFAULT_ITERATIONS, seed = ROC_RESAMPLING_DEFAULT_SEED) => permutationCurveDiff(
      Array.isArray(pairs1) ? pairs1 : [],
      Array.isArray(pairs2) ? pairs2 : [],
      graphType,
      { iterations, seed }
    ),
    buildLegendMetricLabel: (serie, graphType = 'roc', pMethod = 'auto') => buildRocLegendMetricLabel(serie, graphType, pMethod),
    buildOnPlotPresentation: options => buildRocOnPlotPresentation(options || {}),
    describeAucIntervals: describeRocAucIntervals,
    describeRateIntervals: describeRocRateIntervals,
    buildFigureSummary: (stats, graphType = 'roc', diffResult = null, options = {}) => buildRocFigureSummary(stats, graphType, diffResult, options),
    applyDefaultXAxisGutter: (margin, plotWidth, plotHeight, svgBox = null) => applyRocDefaultXAxisGutter(margin, plotWidth, plotHeight, svgBox),
    resolveDrawableFrame: plot => resolveRocDrawableFrame(plot),
    createDrawRuntime: source => createDefaultRocDrawRuntime(source),
    mergeDrawOptions: (previous, next) => mergeRocDrawOptions(previous, next),
    isDrawRuntimeSnapshotIdle: runtime => isRocDrawRuntimeSnapshotIdle(runtime),
    isDrawRuntimeCacheCurrent: runtime => isRocDrawRuntimeCacheCurrent(runtime),
    getDrawRuntime: tabId => {
      const session = getRocSession(tabId, { tabId, reason: 'roc-test-draw-runtime' }, { create: false });
      return cloneSimple(getRocDrawRuntime(session)) || null;
    },
    settleScheduledDraw: (tabId, generation = null, reason = 'roc-test-settle') => settleRocScheduledDrawOwner(tabId, generation, reason),
    setStatsPanelPValueScientific: (model, scientific) => setRocStatsPanelPValueScientific(model, scientific)
  });



  roc.executeDesktopCommand = function executeDesktopCommand(command){
    const action = roc.__desktopCommandActions?.[command];
    if (typeof action !== 'function') {
      return { status: 'skipped', reason: 'component-command-unavailable' };
    }
    return action() || { status: 'handled' };
  };
  Shared.graphPresentationToolbar?.register?.('roc', {
    titlePositions(tabId){
      const owner = rocSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      const positions = normalizeRocLabelPositions(owner.state.labelPositions);
      return { positions: { title: positions.title || null, xLabel: positions.xLabel || null, yLabel: positions.yLabel || null }, roles: ['title', 'xLabel', 'yLabel'] };
    },
    commitTitlePosition(tabId, role, value){
      const owner = rocSessionsByTabId.get(tabId);
      if(owner?.state) commitRocLabelPosition(owner, role, value);
    },
    legendLayout(tabId){
      const owner = rocSessionsByTabId.get(tabId);
      if(!owner?.state) return null;
      return { value: normalizeRocRuntimeControls(owner.state.controls || {}).legendLayout, available: true };
    },
    commitLegendLayout(tabId, value){
      const owner = rocSessionsByTabId.get(tabId);
      if(owner?.state) commitRocLegendLayout(owner, value);
    }
  });
})(window);
