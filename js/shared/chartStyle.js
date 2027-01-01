(function(global){
  'use strict';
  const Shared = global.Shared = global.Shared || {};
  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const symbolGeometry = Shared.symbolGeometry = Shared.symbolGeometry || {};
  if(typeof symbolGeometry.resolveEqualAreaHalfExtent !== 'function' && typeof require === 'function'){
    require('./symbolGeometry.js');
  }
  const NS = 'http://www.w3.org/2000/svg';
  const FONT_FAMILY = 'Arial, Helvetica, sans-serif';
  const TEXT_COLOR = '#000000';
  const BASE_BOTTOM_FACTOR = 2.4;
  const PT_TO_PX = 96 / 72;
  const BASE_FONT_SIZE_PX = 16;
  const X_AXIS_ROTATION_OPTICAL_PADDING_EM = 1 / 3;
  const BASE_FONT_SIZE_PT = Number((BASE_FONT_SIZE_PX / PT_TO_PX).toFixed(2));
  // Figure dimensions are independent of the viewing window.
  const DEFAULT_WIDTH = 300;
  const DEFAULT_HEIGHT = 300;
  const COLOR_SWATCH_SIZE = 20;
  function debugLog(message, payload){
    try{
      if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
        return;
      }
    }catch(_err){
      return;
    }
    if(typeof global.console?.debug === 'function'){
      global.console.debug(message, payload);
    }
  }
  // Canonical horizontal whitespace between the SVG viewport edge and the
  // nearest rendered graph content. Axis-specific reserves are added inward
  // from this edge so every component can share the same outer gutter.
  const GRAPH_HORIZONTAL_EDGE_PADDING_PX = 8;
  const LEGEND_LAYOUT_CONSTANTS = Object.freeze({
    gapScale: 0.55,
    minGapPx: 12,
    guardPaddingPx: 24,
    basePlotMinWidth: 320,
    columnGapScale: 1.5,
    minColumnGapPx: 12,
    verticalReserveScale: 5.5,
    minVerticalReservePx: 64
  });
  chartStyle.LEGEND_LAYOUT_CONSTANTS = LEGEND_LAYOUT_CONSTANTS;
  chartStyle.GRAPH_HORIZONTAL_EDGE_PADDING_PX = GRAPH_HORIZONTAL_EDGE_PADDING_PX;
  chartStyle.resolveGraphHorizontalEdgePadding = function resolveGraphHorizontalEdgePadding(value){
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : GRAPH_HORIZONTAL_EDGE_PADDING_PX;
  };

  function normalizeSwatchSize(candidate){
    const parsed = Number(candidate);
    if(Number.isFinite(parsed) && parsed > 2){
      return Math.round(parsed);
    }
    return COLOR_SWATCH_SIZE;
  }

  function normalizeColorInput(input, options){
    if(!input || typeof input !== 'object'){ return null; }
    const el = input;
    const opts = options || {};
    const requestedSize = normalizeSwatchSize(opts.size);
    // Let the control's stylesheet choose its size; explicit caller sizes still win.
    const px = opts.size == null ? `var(--color-input-size, ${requestedSize}px)` : `${requestedSize}px`;
    const dataset = el.dataset || null;
    const payload = {
      id: el.id || null,
      className: typeof el.className === 'string' ? el.className : undefined,
      size: requestedSize,
      reason: opts.reason || 'normalize',
      alreadyNormalized: dataset?.colorSwatchNormalized === '1'
    };
    try {
      el.style.width = px;
      el.style.height = px;
      el.style.minWidth = px;
      el.style.minHeight = px;
      el.style.flex = `0 0 ${px}`;
      el.style.boxSizing = el.style.boxSizing || 'border-box';
      if(dataset){
        dataset.colorSwatchSize = String(requestedSize);
        dataset.colorSwatchNormalized = '1';
      }
      if(!payload.alreadyNormalized){
        debugLog('Debug: chartStyle.normalizeColorInput applied', payload); // Debug: color swatch normalization
      }
      return requestedSize;
    }catch(err){
      console.error('chartStyle.normalizeColorInput error', err);
      return null;
    }
  }
  chartStyle.normalizeColorInput = normalizeColorInput;
  chartStyle.COLOR_SWATCH_SIZE = COLOR_SWATCH_SIZE;

  function buildOpenRectPath(rect, openSide){
    const left = Number(rect?.left ?? rect?.x);
    const top = Number(rect?.top ?? rect?.y);
    const right = Number(rect?.right ?? (left + Number(rect?.width)));
    const bottom = Number(rect?.bottom ?? (top + Number(rect?.height)));
    if(!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(right) || !Number.isFinite(bottom)){
      return '';
    }
    const safeLeft = Math.min(left, right);
    const safeRight = Math.max(left, right);
    const safeTop = Math.min(top, bottom);
    const safeBottom = Math.max(top, bottom);
    const side = String(openSide || 'bottom').toLowerCase();
    switch(side){
      case 'top':
        return `M ${safeLeft} ${safeTop} L ${safeLeft} ${safeBottom} L ${safeRight} ${safeBottom} L ${safeRight} ${safeTop}`;
      case 'right':
        return `M ${safeRight} ${safeTop} L ${safeLeft} ${safeTop} L ${safeLeft} ${safeBottom} L ${safeRight} ${safeBottom}`;
      case 'left':
        return `M ${safeLeft} ${safeTop} L ${safeRight} ${safeTop} L ${safeRight} ${safeBottom} L ${safeLeft} ${safeBottom}`;
      case 'bottom':
      default:
        return `M ${safeLeft} ${safeBottom} L ${safeLeft} ${safeTop} L ${safeRight} ${safeTop} L ${safeRight} ${safeBottom}`;
    }
  }
  chartStyle.buildOpenRectPath = buildOpenRectPath;

  const RESIZE_MIN_SCALE = 0.3;
  const RESIZE_MAX_SCALE = 3;
  const DEFAULT_ASPECT_RATIO = 1;
  const DEFAULT_ASPECT_LOCKED = false;
  const TAB_SCOPE_TOKEN_PREFIX = '@tab:';
  const GLOBAL_TEXT_SCOPE = '__chartstyle_global__';
  let proportionalFontResizeEnabled = false;
  // DOM/runtime registries for the proportional-font-resize option. Durable graph text style state is not stored here.
  const proportionalFontResizeState = new Map();
  const proportionalFontResizeInputs = new Map();
  const proportionalFontResizeListeners = new Map();

  function normalizeScopeId(raw){
    if(typeof raw === 'string'){
      const trimmed = raw.trim();
      if(trimmed){
        return trimmed;
      }
    }
    return null;
  }

  function normalizeTabId(raw){
    if(raw == null){ return null; }
    const trimmed = String(raw).trim();
    return trimmed ? trimmed : null;
  }

  function stripTabScopeSuffix(scopeId){
    const normalized = normalizeScopeId(scopeId);
    if(!normalized){ return null; }
    const token = `::${TAB_SCOPE_TOKEN_PREFIX}`;
    const idx = normalized.indexOf(token);
    if(idx < 0){
      return normalized;
    }
    const base = normalized.slice(0, idx);
    return normalizeScopeId(base);
  }

  function resolveActiveWorkspaceTabId(){
    try{
      const hot = Shared.hot || global.Shared?.hot;
      if(hot && typeof hot.resolveActiveTabId === 'function'){
        const fromHot = normalizeTabId(hot.resolveActiveTabId());
        if(fromHot){ return fromHot; }
      }
    }catch(err){
      debugLog('Debug: chartStyle active tab resolve via hot failed', { error: err?.message || String(err) });
    }
    try{
      const session = global.Main?.session || null;
      if(session && typeof session.getActiveTab === 'function'){
        const active = session.getActiveTab();
        const fromSession = normalizeTabId(active?.id);
        if(fromSession){ return fromSession; }
      }
    }catch(err){
      debugLog('Debug: chartStyle active tab resolve via session failed', { error: err?.message || String(err) });
    }
    try{
      const doc = global.document;
      if(doc && typeof doc.querySelector === 'function'){
        const activeBtn = doc.querySelector('.workspace-tab[data-tab-id][aria-selected="true"], .workspace-tab.workspace-tab--active[data-tab-id], .workspace-tab.is-active[data-tab-id]');
        const fromDom = normalizeTabId(activeBtn?.dataset?.tabId);
        if(fromDom){ return fromDom; }
      }
    }catch(err){
      debugLog('Debug: chartStyle active tab resolve via dom failed', { error: err?.message || String(err) });
    }
    return null;
  }

  function resolveNearestWorkspaceTabId(node){
    if(!node || typeof node.closest !== 'function'){
      return null;
    }
    const owner = node.closest('[data-workspace-tab-id], [data-tab-id]');
    return normalizeTabId(owner?.dataset?.workspaceTabId || owner?.dataset?.tabId || null);
  }

  function resolveScopeTabToken(options){
    const opts = options || {};
    const svgBox = opts.svgBox || opts.container || opts.element || null;
    const input = opts.input || opts.control || null;
    const explicit = normalizeTabId(opts.tabId || opts.workspaceTabId || null);
    const fromInputOwner = resolveNearestWorkspaceTabId(input);
    const fromSvgOwner = resolveNearestWorkspaceTabId(svgBox);
    const fromInput = normalizeTabId(input?.dataset?.workspaceTabId || input?.dataset?.fontTabId || input?.dataset?.tabId || null);
    const fromSvg = normalizeTabId(svgBox?.dataset?.workspaceTabId || svgBox?.dataset?.fontTabId || svgBox?.dataset?.tabId || null);
    const active = resolveActiveWorkspaceTabId();
    return normalizeScopeId(explicit || fromInputOwner || fromSvgOwner || fromInput || fromSvg || active || null);
  }

  function applyTabScope(scopeId, options){
    const baseScope = stripTabScopeSuffix(scopeId);
    if(!baseScope){ return null; }
    const tabToken = resolveScopeTabToken(options);
    if(!tabToken){
      return baseScope;
    }
    return `${baseScope}::${TAB_SCOPE_TOKEN_PREFIX}${tabToken}`;
  }

  function resolveScopeKey(options){
    if(typeof options === 'string'){
      return applyTabScope(options, {});
    }
    const opts = options || {};
    const directScope = normalizeScopeId(opts.scopeId || opts.scope);
    if(directScope){
      return applyTabScope(directScope, opts);
    }
    const svgBox = opts.svgBox || opts.container || opts.element || null;
    if(svgBox && svgBox.dataset){
      const datasetScope = normalizeScopeId(svgBox.dataset.resizerProportionalFontResizeScope);
      if(datasetScope){
        return applyTabScope(datasetScope, opts);
      }
    }
    const input = opts.input || opts.control || null;
    if(input && input.dataset){
      const inputScope = normalizeScopeId(input.dataset.proportionalFontResizeScope);
      if(inputScope){
        return applyTabScope(inputScope, opts);
      }
    }
    if(svgBox && svgBox.id){
      return applyTabScope(svgBox.id, opts);
    }
    if(typeof opts.origin === 'string'){
      return applyTabScope(opts.origin, opts);
    }
    return null;
  }

  function getScopedProportionalFontResize(scopeId){
    if(scopeId && proportionalFontResizeState.has(scopeId)){
      return !!proportionalFontResizeState.get(scopeId);
    }
    return !!proportionalFontResizeEnabled;
  }

  function setScopedProportionalFontResize(scopeId, value){
    const normalized = !!value;
    if(scopeId){
      proportionalFontResizeState.set(scopeId, normalized);
    }else{
      proportionalFontResizeEnabled = normalized;
    }
    return normalized;
  }

  function snapshotProportionalFontResizeSummary(){
    const summary = { global: !!proportionalFontResizeEnabled, scoped: {} };
    proportionalFontResizeState.forEach((val, key) => {
      summary.scoped[key] = !!val;
    });
    return summary;
  }

  function syncProportionalFontResizeInputs(origin, scopeFilter){
    const stale = [];
    proportionalFontResizeInputs.forEach((scopeId, input) => {
      if(!input || typeof input !== 'object' || typeof input.addEventListener !== 'function'){
        stale.push(input);
        return;
      }
      const effectiveScope = scopeId || GLOBAL_TEXT_SCOPE;
      if(scopeFilter && effectiveScope !== scopeFilter){
        return;
      }
      const enabled = getScopedProportionalFontResize(scopeId);
      if('checked' in input && input.checked !== enabled){
        try {
          input.checked = enabled;
        } catch(syncErr){
          console.error('chartStyle.syncProportionalFontResizeInputs assignment error', syncErr);
        }
      }
    });
    if(stale.length){
      stale.forEach(item => proportionalFontResizeInputs.delete(item));
    }
    debugLog('Debug: chartStyle.syncProportionalFontResizeInputs', {
      origin: origin || 'unknown',
      scope: scopeFilter || 'all',
      controlCount: proportionalFontResizeInputs.size,
      staleCount: stale.length,
      stateSummary: snapshotProportionalFontResizeSummary()
    }); // Debug: proportional font resize control sync trace
  }

  function emitProportionalFontResizeChange(origin, scopeId, enabledValue){
    const effectiveScope = scopeId || GLOBAL_TEXT_SCOPE;
    debugLog('Debug: chartStyle.emitProportionalFontResizeChange start', {
      origin: origin || 'unknown',
      enabled: enabledValue,
      scope: effectiveScope,
      listenerCount: proportionalFontResizeListeners.size
    }); // Debug: proportional font resize listener broadcast start
    proportionalFontResizeListeners.forEach((info, listener) => {
      if(!info || typeof listener !== 'function'){
        return;
      }
      if(info.scope && info.scope !== effectiveScope){
        debugLog('Debug: chartStyle.emitProportionalFontResizeChange skip listener', {
          listenerScope: info.scope,
          eventScope: effectiveScope,
          listenerOrigin: info.origin || listener.name || 'anonymous'
        }); // Debug: listener scope filter
        return;
      }
      try {
        listener(enabledValue, origin || 'unknown', { scopeId: scopeId || null, enabled: enabledValue });
      } catch(err){
        console.error('chartStyle proportional font resize listener error', err);
      }
    });
  }

  function clampScale(value){
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return 1;
    }
    return Math.min(RESIZE_MAX_SCALE, Math.max(RESIZE_MIN_SCALE, numeric));
  }

  function resolveStyleScale(scaleInfo){
    if(scaleInfo && typeof scaleInfo === 'object'){
      if(Number.isFinite(scaleInfo.styleScale)){
        return scaleInfo.styleScale;
      }
      if(Number.isFinite(scaleInfo.scale)){
        return scaleInfo.scale;
      }
    }
    return 1;
  }

  chartStyle.FONT_FAMILY = FONT_FAMILY;
  chartStyle.TEXT_COLOR = TEXT_COLOR;
  chartStyle.PT_TO_PX = PT_TO_PX;
  chartStyle.BASE_FONT_SIZE_PT = BASE_FONT_SIZE_PT;
  chartStyle.BASE_FONT_SIZE_PX = BASE_FONT_SIZE_PX;
  chartStyle.DEFAULT_WIDTH = DEFAULT_WIDTH;
  chartStyle.DEFAULT_HEIGHT = DEFAULT_HEIGHT;
  chartStyle.RESIZE_MIN_SCALE = RESIZE_MIN_SCALE;
  chartStyle.RESIZE_MAX_SCALE = RESIZE_MAX_SCALE;
  chartStyle.DEFAULT_ASPECT_RATIO = DEFAULT_ASPECT_RATIO;
  chartStyle.DEFAULT_ASPECT_LOCKED = DEFAULT_ASPECT_LOCKED;

  chartStyle.getDefaultGraphSize = function getDefaultGraphSize(){
    return { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  };

  // Reserve a common third of the browser width for the figure, with breathing
  // room. Component panels and content envelopes must not change default zoom.
  chartStyle.getDefaultGraphViewScale = function getDefaultGraphViewScale(){
    return Math.min(1, global.innerWidth * 0.8 / 3 / DEFAULT_WIDTH,
      global.innerHeight * 0.8 / DEFAULT_HEIGHT);
  };

  chartStyle.getSquareGraphSizing = function getSquareGraphSizing(options){
    const context = options?.context || 'default';
    const width = DEFAULT_WIDTH;
    const height = DEFAULT_HEIGHT;
    const rawMinScale = Number(options?.minScale);
    const rawMaxScale = Number(options?.maxScale);
    const minScale = clampScale(Number.isFinite(rawMinScale) ? rawMinScale : RESIZE_MIN_SCALE);
    const maxScale = clampScale(Number.isFinite(rawMaxScale) ? rawMaxScale : RESIZE_MAX_SCALE);
    const effectiveMaxScale = Math.max(maxScale, minScale);
    const minWidth = Math.max(1, Math.round(width * minScale));
    const minHeight = Math.max(1, Math.round(height * minScale));
    const maxWidth = Math.max(width, Math.round(width * effectiveMaxScale));
    const maxHeight = Math.max(height, Math.round(height * effectiveMaxScale));
    const sizing = {
      width,
      height,
      minWidth,
      minHeight,
      maxWidth,
      maxHeight,
      aspectRatio: DEFAULT_ASPECT_RATIO,
      aspectLocked: DEFAULT_ASPECT_LOCKED
    };
    debugLog('Debug: chartStyle.getSquareGraphSizing', {
      context,
      minScale,
      maxScale: effectiveMaxScale,
      sizing
    }); // Debug: square sizing helper
    return sizing;
  };

  chartStyle.ptToPx = function ptToPx(pt){
    const numeric = Number(pt);
    const px = Number.isFinite(numeric) ? numeric * PT_TO_PX : BASE_FONT_SIZE_PX;
    debugLog('Debug: chartStyle.ptToPx',{input:pt, numeric, px}); // Debug: pt to px conversion trace
    return px;
  };

  chartStyle.pxToPt = function pxToPt(px){
    const numeric = Number(px);
    const pt = Number.isFinite(numeric) ? numeric / PT_TO_PX : BASE_FONT_SIZE_PT;
    debugLog('Debug: chartStyle.pxToPt',{input:px, numeric, pt}); // Debug: px to pt conversion trace
    return pt;
  };

  chartStyle.normalizeFontSize = function normalizeFontSize(raw){
    const numeric = Number(raw);
    const pt = Number.isFinite(numeric) ? numeric : BASE_FONT_SIZE_PT;
    const px = chartStyle.ptToPx(pt);
    debugLog('Debug: chartStyle.normalizeFontSize',{raw, pt, px}); // Debug: font normalization trace
    return {pt, px};
  };

  function getCanvas(){
    const doc = global.document;
    if(!doc){
      console.warn('chartStyle.getCanvas missing document context');
      return null;
    }
    if(!chartStyle._canvas){
      chartStyle._canvas = doc.createElement('canvas');
      debugLog('Debug: chartStyle created measurement canvas'); // Debug helper creation
    }
    return chartStyle._canvas;
  }

  chartStyle.makeFont = function makeFont(size){
    const font = `${size}px ${FONT_FAMILY}`;
    return font;
  };

  function parsePositiveNumber(value){
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : NaN;
  }

  function readElementSizePx(element, axis){
    if(!element || typeof element !== 'object'){
      return NaN;
    }
    const dataset = element.dataset || {};
    const keys = axis === 'width'
      ? ['resizerBaseWidth', 'graphWidthPx', 'svgWidth', 'resizerDefaultWidth', 'graphDefaultWidth']
      : ['resizerBaseHeight', 'graphHeightPx', 'svgHeight', 'resizerDefaultHeight', 'graphDefaultHeight'];
    for(let i = 0; i < keys.length; i += 1){
      const value = parsePositiveNumber(dataset[keys[i]]);
      if(Number.isFinite(value)){
        return value;
      }
    }
    if(typeof element.getBoundingClientRect === 'function'){
      const rect = element.getBoundingClientRect();
      const rectValue = parsePositiveNumber(axis === 'width' ? rect?.width : rect?.height);
      if(Number.isFinite(rectValue)){
        return rectValue;
      }
    }
    const styleValue = parsePositiveNumber(axis === 'width' ? element.style?.width : element.style?.height);
    return Number.isFinite(styleValue) ? styleValue : NaN;
  }

  function resolveFontResizeReferenceSize(svgBox, width, height, zoomScale){
    const scale = Number.isFinite(zoomScale) && zoomScale > 0 ? zoomScale : 1;
    const rawWidth = parsePositiveNumber(width);
    const rawHeight = parsePositiveNumber(height);
    const widthFromBox = readElementSizePx(svgBox, 'width');
    const heightFromBox = readElementSizePx(svgBox, 'height');
    return {
      width: Number.isFinite(rawWidth) ? rawWidth / scale : widthFromBox,
      height: Number.isFinite(rawHeight) ? rawHeight / scale : heightFromBox
    };
  }

  function resolveCurrentDisplayFontPt(options){
    const opts = options || {};
    const inputEl = opts.input || opts.control || null;
    const svgBox = opts.svgBox || null;
    const inputDataset = inputEl?.dataset || null;
    const svgDataset = svgBox?.dataset || null;
    const candidates = [
      opts.displayPt,
      opts.fontPt,
      opts.pt,
      opts.scaledPt,
      inputDataset?.fontDisplayPt,
      svgDataset?.fontDisplayPt,
      svgDataset?.fontBasePt,
      inputDataset?.fontBasePt,
      inputEl?.value,
      opts.rawSize,
      opts.basePt
    ];
    for(let i = 0; i < candidates.length; i += 1){
      const value = Number(candidates[i]);
      if(Number.isFinite(value) && value > 0){
        return value;
      }
    }
    return NaN;
  }

  function syncFontInputBaseline(inputEl, pt, options = {}){
    if(!inputEl || !inputEl.dataset || !Number.isFinite(pt) || pt <= 0){
      return false;
    }
    inputEl.dataset.fontBasePt = String(pt);
    inputEl.dataset.fontDisplayPt = String(pt);
    delete inputEl.dataset.fontResizeBaselinePending;
    if(options.syncValue === true && 'value' in inputEl){
      const min = Number(inputEl.min);
      const max = Number(inputEl.max);
      const bounded = Math.min(
        Number.isFinite(max) ? max : pt,
        Math.max(Number.isFinite(min) ? min : pt, pt)
      );
      try{
        inputEl.value = String(Math.round(bounded * 10) / 10);
      }catch(err){
        console.error('chartStyle.syncFontInputBaseline value sync error', err);
      }
    }
    return true;
  }

  function projectFontResizeBaselineDataset(size, displayPt){
    const dataset = {};
    if(Number.isFinite(size.width) && size.width > 0) dataset.resizerFontResizeBaseWidth = String(size.width);
    if(Number.isFinite(size.height) && size.height > 0) dataset.resizerFontResizeBaseHeight = String(size.height);
    if(Number.isFinite(displayPt) && displayPt > 0){
      dataset.fontBasePt = String(displayPt);
      dataset.fontDisplayPt = String(displayPt);
    }
    return dataset;
  }

  function commitFontResizeBaseline(options){
    const opts = options || {};
    const svgBox = opts.svgBox || null;
    const dataset = svgBox?.dataset || null;
    const inputEl = opts.input || opts.control || null;
    const displayPt = resolveCurrentDisplayFontPt(opts);
    const size = resolveFontResizeReferenceSize(svgBox, opts.width, opts.height, opts.zoomScale);
    if(dataset) Object.assign(dataset, projectFontResizeBaselineDataset(size, displayPt));
    syncFontInputBaseline(inputEl, displayPt, { syncValue: opts.syncInputValue === true });
    debugLog('Debug: chartStyle.commitFontResizeBaseline', {
      origin: opts.origin || 'unknown',
      scope: opts.scopeId || dataset?.resizerProportionalFontResizeScope || 'global',
      width: Number.isFinite(size.width) ? size.width : null,
      height: Number.isFinite(size.height) ? size.height : null,
      displayPt: Number.isFinite(displayPt) ? displayPt : null,
      hasSvgBox: !!svgBox,
      inputId: inputEl?.id || null
    }); // Debug: font resize baseline commit
    return {
      width: Number.isFinite(size.width) ? size.width : null,
      height: Number.isFinite(size.height) ? size.height : null,
      displayPt: Number.isFinite(displayPt) ? displayPt : null
    };
  }

  chartStyle.commitFontResizeBaseline = commitFontResizeBaseline;

  function computeResizeScale(options, fontBaseline = null){
    const svgBox = options?.svgBox || null;
    const dataset = svgBox?.dataset || null;
    const resizerState = typeof svgBox?.__sharedResizableBoxApi?.getState === 'function'
      ? svgBox.__sharedResizableBoxApi.getState()
      : null;
    const explicitDefaultWidth = parsePositiveNumber(options?.defaultWidth);
    const explicitDefaultHeight = parsePositiveNumber(options?.defaultHeight);
    const apiDefaultWidth = parsePositiveNumber(resizerState?.defaultWidth);
    const apiDefaultHeight = parsePositiveNumber(resizerState?.defaultHeight);
    const storedDefaultWidth = parsePositiveNumber(dataset?.resizerDefaultWidth);
    const storedDefaultHeight = parsePositiveNumber(dataset?.resizerDefaultHeight);
    const defaultWidth = explicitDefaultWidth || apiDefaultWidth || storedDefaultWidth || DEFAULT_WIDTH;
    const defaultHeight = explicitDefaultHeight || apiDefaultHeight || storedDefaultHeight || DEFAULT_HEIGHT;
    const rawWidth = Number(options?.width);
    const rawHeight = Number(options?.height);
    const safeWidth = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : defaultWidth;
    const safeHeight = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : defaultHeight;
    const scaleX = safeWidth / (defaultWidth || 1);
    const scaleY = safeHeight / (defaultHeight || 1);
    const fontBaseWidth = parsePositiveNumber(fontBaseline?.resizerFontResizeBaseWidth ?? dataset?.resizerFontResizeBaseWidth);
    const fontBaseHeight = parsePositiveNumber(fontBaseline?.resizerFontResizeBaseHeight ?? dataset?.resizerFontResizeBaseHeight);
    const fontReferenceWidth = Number.isFinite(fontBaseWidth) ? fontBaseWidth : defaultWidth;
    const fontReferenceHeight = Number.isFinite(fontBaseHeight) ? fontBaseHeight : defaultHeight;
    const fontScaleX = safeWidth / (fontReferenceWidth || 1);
    const fontScaleY = safeHeight / (fontReferenceHeight || 1);
    const aspectLocked = dataset
      ? (Shared.aspectLock?.resolveLocked
        ? Shared.aspectLock.resolveLocked(dataset, { fallback: false })
        : dataset.resizerAspectLocked === 'true')
      : false;
    const resizeAxis = dataset && (dataset.resizerLastAxis === 'x' || dataset.resizerLastAxis === 'y') ? dataset.resizerLastAxis : 'both';
    const unlockedStyleScaleBase = dataset ? Number(dataset.resizerUnlockedStyleScaleBase) : NaN;
    const lockedStyleScaleBase = dataset ? Number(dataset.resizerLockedStyleScaleBase) : NaN;
    const rawStyleScale = Math.sqrt(Math.max(scaleX * scaleY, 0));
    const rawFontScale = Math.sqrt(Math.max(fontScaleX * fontScaleY, 0));
    let fontResizeUnclamped = rawFontScale;
    if(!aspectLocked && resizeAxis === 'x' && Number.isFinite(fontScaleX) && fontScaleX > 0){
      fontResizeUnclamped = fontScaleX;
    }else if(!aspectLocked && resizeAxis === 'y' && Number.isFinite(fontScaleY) && fontScaleY > 0){
      fontResizeUnclamped = fontScaleY;
    }
    let styleUnclamped = rawStyleScale;
    // Keep non-text style metrics stable in unlocked manual resize flows so
    // one-axis drags change only axis length unless text explicitly opts into
    // proportional font resizing.
    if(!aspectLocked && Number.isFinite(unlockedStyleScaleBase) && unlockedStyleScaleBase > 0){
      styleUnclamped = unlockedStyleScaleBase;
    }else if(aspectLocked && Number.isFinite(lockedStyleScaleBase) && lockedStyleScaleBase > 0){
      styleUnclamped = styleUnclamped / lockedStyleScaleBase;
    }
    const styleScale = clampScale(styleUnclamped);
    const fontResizeScale = clampScale(fontResizeUnclamped);
    const radiusScale = Math.sqrt(styleScale);
    const payload = {
      width: safeWidth,
      height: safeHeight,
      defaultWidth,
      defaultHeight,
      scaleX,
      scaleY,
      fontScaleX,
      fontScaleY,
      fontReferenceWidth,
      fontReferenceHeight,
      scaleW: scaleX,
      scaleH: scaleY,
      rawStyleScale,
      styleUnclamped,
      styleScale,
      fontResizeUnclamped,
      fontResizeScale,
      radiusScale,
      strokeScale: radiusScale,
      aspectLocked,
      resizeAxis,
      unlockedStyleScaleBase: Number.isFinite(unlockedStyleScaleBase) ? unlockedStyleScaleBase : null,
      lockedStyleScaleBase: Number.isFinite(lockedStyleScaleBase) ? lockedStyleScaleBase : null,
      legacyMinScale: Math.min(scaleX, scaleY),
      scale: styleScale
    };
    debugLog('Debug: chartStyle.computeResizeScale', payload); // Debug: resize scaling payload
    return payload;
  }
  chartStyle.computeResizeScale = computeResizeScale;

  const preparedFontSizes = new WeakMap();

  chartStyle.prepareScaledFontSize = function prepareScaledFontSize(options){
    const opts = options || {};
    const inputEl = opts.input || opts.control || null;
    const svgBox = opts.svgBox || null;
    const dataset = svgBox && svgBox.dataset ? svgBox.dataset : null;
    const rawSizeNumeric = Number(opts.rawSize);
    const manualBaselinePending = inputEl?.dataset?.fontResizeBaselinePending === 'true';
    let basePt = Number(opts.basePt);
    if(manualBaselinePending){
      const pendingBase = Number(inputEl.dataset.fontBasePt);
      basePt = Number.isFinite(pendingBase) && pendingBase > 0
        ? pendingBase
        : (Number.isFinite(rawSizeNumeric) ? rawSizeNumeric : basePt);
    }
    if(!manualBaselinePending && !Number.isFinite(basePt)){
      const storedGraphBase = Number(dataset?.fontBasePt);
      if(Number.isFinite(storedGraphBase) && storedGraphBase > 0){
        basePt = storedGraphBase;
      }
    }
    if(!Number.isFinite(basePt)){
      const storedControlBase = Number(inputEl?.dataset?.fontBasePt);
      if(Number.isFinite(storedControlBase) && storedControlBase > 0){
        basePt = storedControlBase;
      }
    }
    if(!Number.isFinite(basePt)){
      basePt = Number.isFinite(rawSizeNumeric) ? rawSizeNumeric : undefined;
    }
    const normalized = chartStyle.normalizeFontSize(basePt);
    const initializeControlBase = !!inputEl?.dataset && !Number.isFinite(Number(inputEl.dataset.fontBasePt));
    // Dimensions normally describe the displayed frame. Callers supplying an
    // already-unzoomed drawable frame pass zoomScale: 1 to avoid scaling twice.
    const explicitZoomScale = Number(opts.zoomScale);
    const datasetZoomScale = Number(dataset?.resizerZoomLevel || dataset?.resizerZoom);
    const zoomScale = Number.isFinite(explicitZoomScale) && explicitZoomScale > 0
      ? explicitZoomScale
      : (Number.isFinite(datasetZoomScale) && datasetZoomScale > 0 ? datasetZoomScale : 1);
    const rawWidth = Number(opts.width);
    const rawHeight = Number(opts.height);
    const effectiveWidth = Number.isFinite(rawWidth) ? (rawWidth / zoomScale) : opts.width;
    const effectiveHeight = Number.isFinite(rawHeight) ? (rawHeight / zoomScale) : opts.height;
    const baseline = manualBaselinePending && dataset
      ? projectFontResizeBaselineDataset(resolveFontResizeReferenceSize(svgBox, effectiveWidth, effectiveHeight, 1), normalized.pt)
      : null;
    const resizeInfo = computeResizeScale({
      width: effectiveWidth,
      height: effectiveHeight,
      defaultWidth: opts.defaultWidth,
      defaultHeight: opts.defaultHeight,
      svgBox
    }, baseline);
    const scopeId = resolveScopeKey({ scopeId: opts.scopeId, svgBox, input: inputEl });
    const isManualResize = dataset ? dataset.resizerResized === 'true' : null;
    let proportionalResizeEnabled;
    if(typeof opts.proportionalFontResize === 'boolean'){
      proportionalResizeEnabled = !!opts.proportionalFontResize;
    }else if(dataset && typeof dataset.resizerProportionalFontResize === 'string'){
      proportionalResizeEnabled = dataset.resizerProportionalFontResize === 'true';
    }else if(scopeId){
      proportionalResizeEnabled = getScopedProportionalFontResize(scopeId);
    }else{
      proportionalResizeEnabled = proportionalFontResizeEnabled;
    }
    const textScale = proportionalResizeEnabled
      ? (Number.isFinite(resizeInfo.fontResizeScale) && resizeInfo.fontResizeScale > 0
        ? resizeInfo.fontResizeScale
        : resizeInfo.styleScale)
      : 1;
    const scaledPxRaw = normalized.px * textScale;
    // Preserve exact pt values when proportional resizing is disabled: rounding
    // 7pt (9.333px) down to 9px causes visible drift in toolbar readback.
    const scaledPx = proportionalResizeEnabled
      ? Math.max(4, Math.round(scaledPxRaw))
      : Math.max(4, scaledPxRaw);
    const scaledPt = chartStyle.pxToPt(scaledPx);
    const scaleInfo = {
      ...resizeInfo,
      zoomScale: 1,
      displayZoomScale: zoomScale,
      textScale,
      proportionalFontResize: proportionalResizeEnabled,
      manualResize: !!isManualResize,
      scopeId
    };
    const result = {
      ...normalized,
      scaledPx,
      scaledPt,
      displayPt: scaledPt,
      basePt: normalized.pt,
      scaleInfo,
      proportionalFontResize: proportionalResizeEnabled,
      scopeId
    };
    debugLog('Debug: chartStyle.prepareScaledFontSize', {
      raw: opts.rawSize,
      normalizedPt: normalized.pt,
      basePx: normalized.px,
      scaledPx,
      scaledPt,
      styleScale: resizeInfo.styleScale,
      textScale,
      zoomScale,
      rawWidth,
      rawHeight,
      effectiveWidth: Number.isFinite(effectiveWidth) ? effectiveWidth : null,
      effectiveHeight: Number.isFinite(effectiveHeight) ? effectiveHeight : null,
      proportionalFontResize: proportionalResizeEnabled,
      manualResize: isManualResize,
      width: resizeInfo.width,
      height: resizeInfo.height,
      scope: scopeId || 'global'
    }); // Debug: scaled font resolution
    const graphPatch = Object.freeze({ ...baseline,
      resizerRenderedRawStyleScale: String(resizeInfo.rawStyleScale),
      resizerRenderedStyleScale: String(resizeInfo.styleScale),
      fontDisplayPt: String(scaledPt) });
    const controlPatch = Object.freeze({
      ...(manualBaselinePending || initializeControlBase ? { fontBasePt: String(normalized.pt) } : {}),
      fontDisplayPt: String(scaledPt) });
    preparedFontSizes.set(result, { svgBox, inputEl, graphPatch, controlPatch, manualBaselinePending });
    return result;
  };

  // Project exactly the same font metadata into a prepared canonical layout
  // or its accepted DOM. No measurement or baseline mutation occurs here.
  chartStyle.projectPreparedFontSizeDataset = function projectPreparedFontSizeDataset(fontInfo, svgBox, dataset){
    const entry = preparedFontSizes.get(fontInfo);
    if(!entry || entry.svgBox !== svgBox || !dataset) return null;
    return { ...dataset, ...entry.graphPatch };
  };

  chartStyle.publishPreparedFontSize = function publishPreparedFontSize(fontInfo, label = null){
    const entry = preparedFontSizes.get(fontInfo);
    if(!entry) return false;
    preparedFontSizes.delete(fontInfo);
    if(entry.svgBox?.dataset) Object.assign(entry.svgBox.dataset, entry.graphPatch);
    if(entry.inputEl?.dataset){
      Object.assign(entry.inputEl.dataset, entry.controlPatch);
      if(entry.manualBaselinePending) delete entry.inputEl.dataset.fontResizeBaselinePending;
    }
    if(label) chartStyle.renderFontSizeLabel({ element: label, fontInfo, input: entry.inputEl });
    return true;
  };

  chartStyle.computeViewBoxScale = function computeViewBoxScale(options){
    const opts = options || {};
    const svg = opts.svg || null;
    const svgBox = opts.svgBox || (svg && typeof svg.closest === 'function' ? svg.closest('.svgbox') : null);
    const rawViewWidth = Number(opts.viewBoxWidth);
    const rawViewHeight = Number(opts.viewBoxHeight);
    let displayWidth = Number.isFinite(opts.displayWidth) ? opts.displayWidth : NaN;
    let displayHeight = Number.isFinite(opts.displayHeight) ? opts.displayHeight : NaN;
    if((!Number.isFinite(displayWidth) || !Number.isFinite(displayHeight)) && svgBox && typeof svgBox.getBoundingClientRect === 'function'){
      try{
        const rect = svgBox.getBoundingClientRect();
        if(!Number.isFinite(displayWidth)) displayWidth = rect?.width;
        if(!Number.isFinite(displayHeight)) displayHeight = rect?.height;
      }catch(rectErr){
        console.error('chartStyle.computeViewBoxScale rect error', rectErr);
      }
    }
    if((!Number.isFinite(displayWidth) || !Number.isFinite(displayHeight)) && svg && typeof svg.getBoundingClientRect === 'function'){
      try{
        const rect = svg.getBoundingClientRect();
        if(!Number.isFinite(displayWidth)) displayWidth = rect?.width;
        if(!Number.isFinite(displayHeight)) displayHeight = rect?.height;
      }catch(svgErr){
        console.error('chartStyle.computeViewBoxScale svg rect error', svgErr);
      }
    }
    if(!Number.isFinite(displayWidth) && svg && svg.viewBox && svg.viewBox.baseVal){
      const base = svg.viewBox.baseVal;
      if(Number.isFinite(base?.width)) displayWidth = base.width;
      if(Number.isFinite(base?.height)) displayHeight = base.height;
    }
    const safeViewWidth = Number.isFinite(rawViewWidth) && rawViewWidth > 0 ? rawViewWidth : (Number.isFinite(displayWidth) && displayWidth > 0 ? displayWidth : 1);
    const safeViewHeight = Number.isFinite(rawViewHeight) && rawViewHeight > 0 ? rawViewHeight : (Number.isFinite(displayHeight) && displayHeight > 0 ? displayHeight : safeViewWidth);
    const safeDisplayWidth = Number.isFinite(displayWidth) && displayWidth > 0 ? displayWidth : safeViewWidth;
    const safeDisplayHeight = Number.isFinite(displayHeight) && displayHeight > 0 ? displayHeight : safeViewHeight;
    const scaleX = safeViewWidth > 0 ? safeDisplayWidth / safeViewWidth : 1;
    const scaleY = safeViewHeight > 0 ? safeDisplayHeight / safeViewHeight : 1;
    let scale = Math.sqrt(Math.max(scaleX * scaleY, 0));
    if(!Number.isFinite(scale) || scale <= 0){
      scale = 1;
    }
    const payload = {
      scaleX,
      scaleY,
      scale,
      displayWidth: safeDisplayWidth,
      displayHeight: safeDisplayHeight,
      viewBoxWidth: safeViewWidth,
      viewBoxHeight: safeViewHeight,
      debugLabel: opts.debugLabel || 'chartStyle.computeViewBoxScale'
    };
    debugLog('Debug: chartStyle.computeViewBoxScale', payload); // Debug: viewBox scale computation
    return payload;
  };

  chartStyle.adjustFontSizeForViewBox = function adjustFontSizeForViewBox(fontInfo, viewScale, options){
    const info = fontInfo || {};
    const opts = options || {};
    const base = Number.isFinite(info.scaledPx) ? info.scaledPx : Number.isFinite(opts.basePx) ? opts.basePx : Number(info);
    const scale = Number.isFinite(viewScale?.scale) && viewScale.scale > 0 ? viewScale.scale : 1;
    const inverse = scale > 0 ? 1 / scale : 1;
    const min = Number.isFinite(opts.min) ? opts.min : 0;
    let adjusted = Number.isFinite(base) ? base * inverse : base;
    if(Number.isFinite(adjusted) && adjusted < min){
      adjusted = min;
    }
    debugLog('Debug: chartStyle.adjustFontSizeForViewBox', {
      debugLabel: opts.debugLabel || 'chartStyle.adjustFontSizeForViewBox',
      base,
      scale,
      inverse,
      adjusted,
      min
    }); // Debug: font adjustment for viewBox
    return {
      fontSizePx: Number.isFinite(adjusted) ? adjusted : base,
      basePx: base,
      scaleApplied: scale,
      inverseScale: inverse
    };
  };

  function projectFontResizePolicy(svgBox, scopeId, enabled, origin){
    setScopedProportionalFontResize(scopeId, enabled);
    if(svgBox?.dataset){
      if(scopeId) svgBox.dataset.resizerProportionalFontResizeScope = scopeId;
      svgBox.dataset.resizerProportionalFontResize = enabled ? 'true' : 'false';
    }
    syncProportionalFontResizeInputs(origin, scopeId || GLOBAL_TEXT_SCOPE);
  }

  // Layout restoration projects an already authored policy. Do not recompute
  // its saved font baseline or broadcast a new user edit/redraw.
  chartStyle.restoreProportionalFontResize = function restoreProportionalFontResize(svgBox, options = {}){
    const saved = svgBox?.dataset?.resizerProportionalFontResize;
    if(saved !== 'true' && saved !== 'false') return false;
    const scopeId = resolveScopeKey({ ...options, svgBox });
    if(!scopeId) return false;
    projectFontResizePolicy(svgBox, scopeId, saved === 'true', options.origin || 'layout-font-resize-restore');
    return true;
  };

  chartStyle.setProportionalFontResize = function setProportionalFontResize(enabled, options){
    const nextValue = !!enabled;
    const opts = options || {};
    const origin = opts.origin || 'setProportionalFontResize';
    const svgBox = opts.svgBox || null;
    const scopeId = resolveScopeKey({ ...opts, svgBox });
    const effectiveScope = scopeId || GLOBAL_TEXT_SCOPE;
    const force = opts.force === true;
    const previous = getScopedProportionalFontResize(scopeId);
    if(previous === nextValue && !force){
      debugLog('Debug: chartStyle.setProportionalFontResize noop', { enabled: previous, origin, scope: effectiveScope });
      return previous;
    }
    commitFontResizeBaseline({
      svgBox,
      displayPt: opts.displayPt,
      width: opts.width,
      height: opts.height,
      zoomScale: opts.zoomScale,
      scopeId,
      origin,
      syncInputValue: true
    });
    projectFontResizePolicy(svgBox, scopeId, nextValue, origin);
    debugLog('Debug: chartStyle.setProportionalFontResize', {
      enabled: nextValue,
      origin,
      force,
      scope: effectiveScope,
      stateSummary: snapshotProportionalFontResizeSummary()
    });
    emitProportionalFontResizeChange(origin, scopeId, nextValue);
    return nextValue;
  };

  chartStyle.isProportionalFontResizeEnabled = function isProportionalFontResizeEnabled(scopeOptions){
    const scopeId = resolveScopeKey(scopeOptions);
    const result = getScopedProportionalFontResize(scopeId);
    debugLog('Debug: chartStyle.isProportionalFontResizeEnabled query', {
      enabled: result,
      scope: scopeId || 'global'
    });
    return result;
  };

  chartStyle.registerProportionalFontResizeControl = function registerProportionalFontResizeControl(input, options){
    const el = input;
    const opts = options || {};
    const origin = opts.origin || el?.id || 'proportional-font-resize-control';
    if(!el || typeof el.addEventListener !== 'function'){
      debugLog('Debug: chartStyle.registerProportionalFontResizeControl skipped', { origin, reason: 'invalid element' });
      return function noopUnregister(){
        debugLog('Debug: chartStyle.unregisterProportionalFontResizeControl noop', { origin });
      };
    }
    const scopeId = resolveScopeKey({ ...opts, input: el });
    const effectiveScope = scopeId || GLOBAL_TEXT_SCOPE;
    const svgBox = opts.svgBox || null;
    if(svgBox && svgBox.dataset){
      if(scopeId){
        svgBox.dataset.resizerProportionalFontResizeScope = scopeId;
      }
      if(typeof svgBox.dataset.resizerProportionalFontResize !== 'string'){
        svgBox.dataset.resizerProportionalFontResize = getScopedProportionalFontResize(scopeId) ? 'true' : 'false';
      }
      chartStyle.restoreProportionalFontResize(svgBox, { ...opts, scopeId });
    }
    if(el.dataset){
      el.dataset.proportionalFontResizeScope = scopeId || '';
    }
    if(el.__chartStyleProportionalFontResizeHandler){
      el.removeEventListener('change', el.__chartStyleProportionalFontResizeHandler);
      delete el.__chartStyleProportionalFontResizeHandler;
      debugLog('Debug: chartStyle.registerProportionalFontResizeControl removed existing handler', { origin });
    }
    if('checked' in el){
      try {
        el.checked = getScopedProportionalFontResize(scopeId);
      } catch(assignErr){
        console.error('chartStyle.registerProportionalFontResizeControl assign error', assignErr);
      }
    }
    const handler = () => {
      const enabled = !!el.checked;
      if(svgBox && svgBox.dataset){
        svgBox.dataset.resizerProportionalFontResize = enabled ? 'true' : 'false';
      }
      debugLog('Debug: chartStyle.proportionalFontResizeControl change', { origin, enabled, scope: effectiveScope });
      chartStyle.setProportionalFontResize(enabled, { origin: `control-${origin}`, scopeId, svgBox });
    };
    el.addEventListener('change', handler);
    el.__chartStyleProportionalFontResizeHandler = handler;
    proportionalFontResizeInputs.set(el, scopeId);
    debugLog('Debug: chartStyle.registerProportionalFontResizeControl', {
      origin,
      enabled: getScopedProportionalFontResize(scopeId),
      controlCount: proportionalFontResizeInputs.size,
      scope: effectiveScope
    });
    const cleanup = () => {
      if(el.__chartStyleProportionalFontResizeHandler){
        el.removeEventListener('change', el.__chartStyleProportionalFontResizeHandler);
        delete el.__chartStyleProportionalFontResizeHandler;
      }
      proportionalFontResizeInputs.delete(el);
      debugLog('Debug: chartStyle.unregisterProportionalFontResizeControl', {
        origin,
        remaining: proportionalFontResizeInputs.size,
        scope: effectiveScope
      });
    };
    if(opts.signal && typeof opts.signal.addEventListener === 'function'){
      opts.signal.addEventListener('abort', cleanup, { once: true });
    }
    return cleanup;
  };

  chartStyle.onProportionalFontResizeChange = function onProportionalFontResizeChange(callback, options){
    if(typeof callback !== 'function'){
      debugLog('Debug: chartStyle.onProportionalFontResizeChange skipped', { reason: 'invalid callback' });
      return function noopRemove(){
        debugLog('Debug: chartStyle.onProportionalFontResizeChange noop remove');
      };
    }
    const opts = options || {};
    const origin = opts.origin || callback.name || 'anonymous';
    const scopeId = resolveScopeKey(opts);
    const effectiveScope = scopeId || null;
    proportionalFontResizeListeners.set(callback, { origin, scope: effectiveScope ? effectiveScope : null });
    debugLog('Debug: chartStyle.onProportionalFontResizeChange registered', {
      origin,
      listenerCount: proportionalFontResizeListeners.size,
      scope: effectiveScope || 'all'
    });
    if(opts.immediate){
      try {
        const initial = getScopedProportionalFontResize(scopeId);
        callback(initial, 'immediate', { scopeId: scopeId || null, enabled: initial });
      } catch(err){
        console.error('chartStyle proportional font resize immediate callback error', err);
      }
    }
    const cleanup = () => {
      proportionalFontResizeListeners.delete(callback);
      debugLog('Debug: chartStyle.onProportionalFontResizeChange removed', {
        origin,
        remaining: proportionalFontResizeListeners.size,
        scope: effectiveScope || 'all'
      });
    };
    if(opts.signal && typeof opts.signal.addEventListener === 'function'){
      opts.signal.addEventListener('abort', cleanup, { once: true });
    }
    return cleanup;
  };

  chartStyle.scaleLength = function scaleLength(base, scaleInfo, options){
    const opts = options || {};
    const numeric = Number(base);
    if(!Number.isFinite(numeric)){
      return 0;
    }
    const styleScale = clampScale(resolveStyleScale(scaleInfo));
    const zoomScaleRaw = Number(scaleInfo?.zoomScale);
    const zoomScale = Number.isFinite(zoomScaleRaw) && zoomScaleRaw > 0 ? zoomScaleRaw : 1;
    const zoomActive = Math.abs(zoomScale - 1) > 1e-4;
    const rawStyleScale = Number(scaleInfo?.styleUnclamped);
    const styleScaleForZoom = Number.isFinite(rawStyleScale) && rawStyleScale > 0 ? rawStyleScale : styleScale;
    const resizeOnlyScale = zoomActive
      ? clampScale(styleScaleForZoom / zoomScale)
      : styleScale;
    const lengthScale = zoomActive
      ? (Math.sqrt(resizeOnlyScale) * zoomScale)
      : Math.sqrt(styleScale);
    const scaled = numeric * lengthScale;
    const min = Number.isFinite(opts.min) ? opts.min : 0;
    const max = Number.isFinite(opts.max) ? opts.max : Infinity;
    const clamped = Math.min(max, Math.max(min, scaled));
    return clamped;
  };

  chartStyle.scaleRadius = function scaleRadius(base, scaleInfo, options){
    const opts = options || {};
    return chartStyle.scaleLength(base, scaleInfo, { ...opts, context: opts.context || 'radius' });
  };

  chartStyle.scaleStrokeWidth = function scaleStrokeWidth(base, scaleInfo, options){
    const opts = options || {};
    const min = Number.isFinite(opts.min) ? opts.min : 0;
    const max = Number.isFinite(opts.max) ? opts.max : Infinity;
    const numeric = Number(base);
    if(opts.exact === true){
      const exactValue = Number.isFinite(numeric) ? numeric : 0;
      const clampedExact = Math.min(max, Math.max(min, exactValue));
      return clampedExact;
    }
    const result = chartStyle.scaleLength(base, scaleInfo, { ...opts, min, max, context: opts.context || 'stroke' });
    return result;
  };

  // Empirical XY uncertainty uses ordinary series overrides; absent fields
  // preserve historical inherited paint. Width uses unscaled CSS pixels.
  chartStyle.resolveXYUncertaintyPaint = function resolveXYUncertaintyPaint(style, role, fallback){
    const band = role === 'band';
    const color = style?.[band ? 'uncertaintyBandColor' : 'errorBarColor'];
    const opacity = style?.[band ? 'uncertaintyBandOpacity' : 'errorBarOpacity'];
    const paint = {
      color: typeof color === 'string' && color.trim() ? color : fallback.color,
      opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : fallback.opacity
    };
    if(!band){
      const width = style?.errorBarWidth;
      paint.width = Number.isFinite(width) && width >= 0 ? width : fallback.width;
    }
    return paint;
  };

  chartStyle.estimateTickCount = function estimateTickCount(spanPx, options){
    const px = Number(spanPx);
    const fallback = Number.isFinite(options?.fallback) ? options.fallback : 6;
    if(!Number.isFinite(px) || px <= 0){
      const fallbackCount = Math.max(2, fallback);
      debugLog('Debug: chartStyle.estimateTickCount fallback', {
        spanPx: spanPx,
        fallback: fallbackCount,
        reason: 'invalid span',
        axis: options?.axis || 'generic'
      });
      return fallbackCount;
    }
    const baseSpacing = Number.isFinite(options?.baseSpacing) ? options.baseSpacing : 80;
    const minTicks = Number.isFinite(options?.min) ? options.min : 3;
    const maxTicks = Number.isFinite(options?.max) ? options.max : 12;
    const rawEstimate = px / Math.max(baseSpacing, 1);
    const rounded = Math.round(rawEstimate);
    const clamped = Math.min(maxTicks, Math.max(minTicks, rounded));
    const final = Math.max(2, Number.isFinite(clamped) ? clamped : fallback);
    debugLog('Debug: chartStyle.estimateTickCount', {
      spanPx: px,
      baseSpacing,
      rawEstimate,
      rounded,
      minTicks,
      maxTicks,
      final,
      axis: options?.axis || 'generic'
    }); // Debug: tick estimation trace
    return final;
  };

  chartStyle.measureText = function measureText(text, font){
    const value = String(text == null ? '' : text);
    const runs = splitPower10Runs(value);
    const hasSuperscript = runs.some(run => run.superscript);
    const fallbackWidth = () => {
      const fallback = hasSuperscript
        ? runs.reduce((total, run) => total + run.text.length * (run.superscript ? 6 : 8), 0)
        : value.length * 8;
      debugLog('chartStyle.measureText fallback width', {text: value, fallback});
      return fallback;
    };
    const canvas = getCanvas();
    let ctx = null;
    if(canvas && typeof canvas.getContext === 'function'){
      try{
        ctx = canvas.getContext('2d');
      }catch(_err){
        ctx = null;
      }
    }
    if(!ctx || typeof ctx.measureText !== 'function'){
      return fallbackWidth();
    }
    const resolvedFont = font || chartStyle.makeFont(12);
    ctx.font = resolvedFont;
    if(!hasSuperscript){
      return ctx.measureText(value).width;
    }
    const baseFontSize = extractFontSizePxFromFontSpec(resolvedFont, 12);
    const superscriptFont = resizeFontSpec(resolvedFont, baseFontSize * SUPERSCRIPT_SCALE);
    return runs.reduce((total, run) => {
      ctx.font = run.superscript ? superscriptFont : resolvedFont;
      return total + ctx.measureText(run.text).width;
    }, 0);
  };

  function resizeFontSpec(fontSpec, fontSizePx){
    const source = String(fontSpec || '').trim();
    const rounded = `${Number(fontSizePx.toFixed(4))}px`;
    if(!source){
      return rounded;
    }
    if(/(\d*\.?\d+)\s*(?:px|pt)\b/i.test(source)){
      return source.replace(/(\d*\.?\d+)\s*(?:px|pt)\b/i, rounded);
    }
    return `${source.replace(/^\s+/, '')} ${rounded}`;
  }

  // The SVG line box can include extra leading. Physical text placement
  // instead uses the actual face's typographic ascent and descent.
  chartStyle.measureFontBox = function measureFontBox(font){
    const ctx = getCanvas()?.getContext('2d');
    if(!ctx) return null;
    ctx.font = font || chartStyle.makeFont(12);
    const metrics = ctx.measureText('Mg');
    const ascent = metrics.fontBoundingBoxAscent;
    const descent = metrics.fontBoundingBoxDescent;
    return Number.isFinite(ascent) && Number.isFinite(descent) && ascent + descent > 0
      ? { ascent, descent } : null;
  };

  function parseFontSizePx(value, fallbackPx){
    const fallback = Number.isFinite(fallbackPx) && fallbackPx > 0 ? fallbackPx : 12;
    if(value === null || value === undefined || value === ''){
      return fallback;
    }
    if(typeof value === 'number'){
      return Number.isFinite(value) && value > 0 ? value : fallback;
    }
    const raw = String(value).trim();
    if(!raw){
      return fallback;
    }
    const match = raw.match(/^(-?\d*\.?\d+)\s*(px|pt)?$/i);
    if(!match){
      return fallback;
    }
    const numeric = Number(match[1]);
    if(!Number.isFinite(numeric) || numeric <= 0){
      return fallback;
    }
    const unit = (match[2] || 'px').toLowerCase();
    if(unit === 'pt'){
      return numeric * PT_TO_PX;
    }
    return numeric;
  }

  function extractFontSizePxFromFontSpec(fontSpec, fallbackPx){
    const fallback = Number.isFinite(fallbackPx) && fallbackPx > 0 ? fallbackPx : 12;
    if(typeof fontSpec !== 'string'){
      return fallback;
    }
    const raw = fontSpec.trim();
    if(!raw){
      return fallback;
    }
    const matches = raw.match(/(-?\d*\.?\d+)\s*(px|pt)\b/ig);
    if(!matches || !matches.length){
      return fallback;
    }
    const token = String(matches[matches.length - 1] || '').trim();
    if(!token){
      return fallback;
    }
    return parseFontSizePx(token, fallback);
  }

  chartStyle.resolveScopedLabelMeasureFont = function resolveScopedLabelMeasureFont(options){
    const opts = options || {};
    const styles = opts.styles && typeof opts.styles === 'object' ? opts.styles : null;
    const role = typeof opts.role === 'string' ? opts.role.trim() : '';
    const collection = typeof opts.collection === 'string' ? opts.collection.trim() : '';
    const fallbackPxRaw = Number(opts.fallbackPx);
    const fallbackPx = Number.isFinite(fallbackPxRaw) && fallbackPxRaw > 0 ? fallbackPxRaw : 12;
    const defaultFamily = typeof chartStyle.FONT_FAMILY === 'string' && chartStyle.FONT_FAMILY.trim()
      ? chartStyle.FONT_FAMILY.trim()
      : 'Arial, Helvetica, sans-serif';
    let fontSizePx = fallbackPx;
    let fontFamily = defaultFamily;
    let fontStyle = 'normal';
    let fontWeight = 'normal';
    const applyStyle = style => {
      if(!style || typeof style !== 'object'){
        return;
      }
      fontSizePx = parseFontSizePx(style.fontSize, fontSizePx);
      const family = typeof style.fontFamily === 'string' ? style.fontFamily.trim() : '';
      if(family){
        fontFamily = family;
      }
      const nextStyle = typeof style.fontStyle === 'string' ? style.fontStyle.trim() : '';
      if(nextStyle){
        fontStyle = nextStyle;
      }
      if(style.fontWeight !== null && style.fontWeight !== undefined){
        const nextWeight = String(style.fontWeight).trim();
        if(nextWeight){
          fontWeight = nextWeight;
        }
      }
    };
    let resolvedStyle = null;
    if(styles && typeof Shared.fontControls?.resolveMeasureStyle === 'function'){
      resolvedStyle = Shared.fontControls.resolveMeasureStyle(styles, { role, collection,
        svgBox: opts.svgBox, displayScale: opts.displayScale });
      applyStyle(resolvedStyle);
    }else if(styles){
      applyStyle(styles.__graph__);
      if(collection){
        applyStyle(styles[`__${collection}__`]);
      }
      if(role){
        applyStyle(styles[role]);
      }
    }
    const safeSize = Number.isFinite(fontSizePx) && fontSizePx > 0 ? fontSizePx : fallbackPx;
    const safeFamily = fontFamily || defaultFamily;
    const safeStyle = fontStyle || 'normal';
    const safeWeight = fontWeight || 'normal';
    const fontSpec = `${safeStyle} ${safeWeight} ${safeSize}px ${safeFamily}`;
    return {
      fontSpec,
      fontSizePx: safeSize,
      fontFamily: safeFamily,
      fontStyle: safeStyle,
      fontWeight: safeWeight,
      inlineSegments: resolvedStyle?.inlineSegments
    };
  };

  chartStyle.resolveTitleBlockLayout = function resolveTitleBlockLayout(options = {}){
    const text = String(options.text == null ? '' : options.text).replace(/\r\n?/g, '\n');
    const role = typeof options.role === 'string' ? options.role : '';
    const styles = options.styles && typeof options.styles === 'object' ? options.styles : null;
    const fallbackPx = Number.isFinite(Number(options.fallbackPx)) && Number(options.fallbackPx) > 0
      ? Number(options.fallbackPx)
      : 12;
    const profile = chartStyle.resolveScopedLabelMeasureFont({ styles, role, fallbackPx });
    let fontSize = Number(profile.fontSizePx) || fallbackPx;
    const relevantStyles = [styles?.__graph__, styles?.[role]];
    relevantStyles.forEach(style => {
      (Array.isArray(style?.inlineSegments) ? style.inlineSegments : []).forEach(segment => {
        const px = parseFontSizePx(segment?.style?.fontSize, fontSize);
        if(Number.isFinite(px) && px > fontSize) fontSize = px;
      });
    });
    const lineHeight = Number.isFinite(Number(options.lineHeight)) && Number(options.lineHeight) > 0
      ? Number(options.lineHeight)
      : fontSize * (Number(Shared.textBlock?.DEFAULT_LINE_HEIGHT_EM) || 1);
    return {
      text,
      fontSize,
      lineHeight,
      ...(['top', 'right', 'bottom', 'left'].includes(options.side) ? { side: options.side } : {})
    };
  };

  /**
   * Unicode superscript digits for rendering exponents.
   * @type {Object<string, string>}
   */
  const SUPERSCRIPT_MAP = {
    '-': '⁻',
    '+': '⁺',
    '0': '⁰',
    '1': '¹',
    '2': '²',
    '3': '³',
    '4': '⁴',
    '5': '⁵',
    '6': '⁶',
    '7': '⁷',
    '8': '⁸',
    '9': '⁹'
  };

  const SUPERSCRIPT_TO_ASCII = {
    '⁻': '-',
    '⁺': '+',
    '⁰': '0',
    '¹': '1',
    '²': '2',
    '³': '3',
    '⁴': '4',
    '⁵': '5',
    '⁶': '6',
    '⁷': '7',
    '⁸': '8',
    '⁹': '9'
  };
  const SUPERSCRIPT_SCALE = 0.75;
  const SUPERSCRIPT_RAISE_EM = 0.35;
  const MATH_LINE_HEIGHT_EM = 1.2;

  /**
   * Tolerance for floating point comparison when determining integer mantissa.
   * @type {number}
   */
  const MANTISSA_INTEGER_TOLERANCE = 1e-9;

  /**
   * Default maximum decimal places for mantissas on compact chart axes.
   * Reporting contexts may opt into a higher limit without changing axis defaults.
   * @type {number}
   */
  const MANTISSA_MAX_DECIMALS = 2;

  /**
   * Convert a number string to Unicode superscript characters.
   * Only processes digits 0-9 and the minus sign; other characters pass through unchanged.
   * @param {string|number} num - The number to convert (e.g., "-3", "10")
   * @returns {string} - The superscript version (e.g., "⁻³", "¹⁰")
   */
  function toSuperscript(num){
    const str = String(num);
    let result = '';
    for(let i = 0; i < str.length; i++){
      const char = str[i];
      // Only map known characters; others pass through (shouldn't happen for valid exponents)
      result += SUPERSCRIPT_MAP[char] || char;
    }
    return result;
  }

  const POWER10_NOTATION_PATTERN = /10(?:\^\(([^()]*)\)|\^([0-9A-Za-z.+−-]+)|([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+))/g;

  function unicodeSuperscriptToDisplay(value){
    let result = '';
    for(const char of String(value || '')){
      if(char === '⁻'){
        result += '−';
      }else if(char === '⁺'){
        result += '+';
      }else{
        result += SUPERSCRIPT_TO_ASCII[char] || char;
      }
    }
    return result;
  }

  function normalizeDisplayExponent(value){
    const text = String(value == null ? '' : value).trim();
    if(!text){
      return '';
    }
    return text.replace(/-/g, '−');
  }

  /**
   * Split plain text into base and superscript runs for power-of-ten notation.
   * Integer exponents in Unicode superscripts and caret exponents are both
   * recognized. Text outside a power-of-ten segment remains untouched.
   * @param {*} value
   * @returns {Array<{text: string, superscript: boolean}>}
   */
  function splitPower10Runs(value){
    const source = String(value == null ? '' : value);
    const runs = [];
    const push = (text, superscript) => {
      if(!text){ return; }
      const previous = runs[runs.length - 1];
      if(previous && previous.superscript === superscript){
        previous.text += text;
      }else{
        runs.push({ text, superscript });
      }
    };
    const pattern = POWER10_NOTATION_PATTERN;
    pattern.lastIndex = 0;
    let cursor = 0;
    let match = pattern.exec(source);
    while(match){
      const start = match.index;
      const previousChar = start > 0 ? source[start - 1] : '';
      const insideLargerNumber = previousChar && /[0-9A-Za-z._]/.test(previousChar);
      const exponent = match[1] !== undefined
        ? normalizeDisplayExponent(match[1])
        : (match[2] !== undefined
          ? normalizeDisplayExponent(match[2])
          : unicodeSuperscriptToDisplay(match[3]));
      if(!insideLargerNumber && exponent){
        if(start > cursor){
          push(source.slice(cursor, start), false);
        }
        push('10', false);
        push(exponent, true);
        cursor = start + match[0].length;
      }
      match = pattern.exec(source);
    }
    if(cursor < source.length){
      push(source.slice(cursor), false);
    }
    return runs.length ? runs : [{ text: source, superscript: false }];
  }

  function canonicalExponentFromDisplay(displayText){
    const ascii = String(displayText == null ? '' : displayText)
      .replace(/−/g, '-')
      .trim();
    if(!ascii){
      return '';
    }
    if(/^[+-]?\d+$/.test(ascii)){
      return toSuperscript(ascii);
    }
    return `^(${ascii})`;
  }

  /**
   * Reconstruct canonical plain text from rendered math DOM (HTML <sup> or SVG
   * superscript runs). Integer exponents return to Unicode superscripts and
   * fractional exponents return to caret notation.
   * @param {Node} node
   * @returns {string}
   */
  function isRaisedTspan(node, tagName){
    if(tagName !== 'tspan'){
      return false;
    }
    const dy = node.getAttribute?.('dy');
    if(!dy){
      return false;
    }
    const offset = Number.parseFloat(String(dy).trim().split(/[\s,]+/)[0]);
    return Number.isFinite(offset) && offset < 0;
  }

  function readMathText(node){
    if(!node){
      return '';
    }
    if(node.nodeType === 3){
      return node.nodeValue || '';
    }
    if(node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11){
      return '';
    }
    const tagName = String(node.tagName || node.nodeName || '').toLowerCase();
    const isSuperscript = tagName === 'sup'
      || node.getAttribute?.('data-math-script') === 'super'
      || isRaisedTspan(node, tagName);
    const inner = Array.from(node.childNodes || [])
      .map(child => readMathText(child))
      .join('');
    if(isSuperscript){
      return canonicalExponentFromDisplay(inner);
    }
    return inner;
  }

  function getAccessibleMathText(value){
    const source = String(value == null ? '' : value);
    return splitPower10Runs(source).map(run => (
      run.superscript ? `^(${run.text.replace(/−/g, '-')})` : run.text
    )).join('');
  }

  function formatEmOffset(value){
    if(!Number.isFinite(value) || Math.abs(value) < 1e-6){
      return '0';
    }
    return `${Number(value.toFixed(4))}em`;
  }

  function escapeMathXml(value){
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Write plain text into an SVG <text> node and render power-of-ten exponents
   * as true raised <tspan> runs with relative dy offsets. The structure is
   * compatible with fontControls' child-preserving edit contract.
   * @param {SVGTextElement} node
   * @param {*} value
   * @param {Object} [options]
   * @returns {SVGTextElement}
   */
  chartStyle.setSvgMathText = function setSvgMathText(node, value, options = {}){
    if(!node){
      return node;
    }
    const text = String(value == null ? '' : value);
    const runs = splitPower10Runs(text);
    const hasSuperscript = runs.some(run => run.superscript);
    const ownedMathStructure = node.__mathStructureOwned === true
      || (node.getAttribute?.('data-font-preserve-structure') === 'children'
        && Array.from(node.children || []).some(child => (
          child.getAttribute?.('data-math-script') === 'super'
          || child.hasAttribute?.('data-font-structure-part')
        )));
    const previousOwnedAriaLabel = node.__mathAriaLabel;
    if(!hasSuperscript){
      node.textContent = text;
      if(ownedMathStructure || (previousOwnedAriaLabel && node.getAttribute?.('aria-label') === previousOwnedAriaLabel)){
        node.removeAttribute?.('aria-label');
      }
      if(ownedMathStructure){
        node.removeAttribute?.('data-font-preserve-structure');
      }
      delete node.__mathAriaLabel;
      delete node.__mathStructureOwned;
      return node;
    }
    const doc = node.ownerDocument || global.document;
    if(!doc){
      return node;
    }
    node.textContent = '';
    node.setAttribute('data-font-preserve-structure', 'children');
    node.__mathStructureOwned = true;
    let currentOffsetEm = 0;
    runs.forEach((run, runIndex) => {
      const span = doc.createElementNS(NS, 'tspan');
      const targetOffsetEm = run.superscript ? -SUPERSCRIPT_RAISE_EM : 0;
      const scale = run.superscript ? SUPERSCRIPT_SCALE : 1;
      const offsetEm = (targetOffsetEm - currentOffsetEm) / scale;
      if(runIndex > 0 || Math.abs(offsetEm) >= 1e-6){
        span.setAttribute('dy', formatEmOffset(offsetEm));
      }
      if(run.superscript){
        span.setAttribute('font-size', `${SUPERSCRIPT_SCALE}em`);
        span.setAttribute('data-math-script', 'super');
      }
      span.setAttribute('data-font-structure-part', options.structurePart || 'math-run');
      span.setAttribute('data-font-structure-text', run.text);
      span.textContent = run.text;
      node.appendChild(span);
      currentOffsetEm = targetOffsetEm;
    });
    const ariaLabel = options.ariaLabel || getAccessibleMathText(text);
    node.setAttribute('aria-label', ariaLabel);
    node.__mathAriaLabel = ariaLabel;
    return node;
  };

  /**
   * Append multiline math text runs to an SVG <text> node. Each entry in
   * `lines` is either plain text or an array of { text, scriptDepth } fragments.
   * Cumulative relative dy offsets keep lines on the same baseline rhythm even
   * when a line ends in a raised script.
   * @param {SVGTextElement} textNode
   * @param {Array<*>} lines
   * @param {Object} [options]
   * @returns {SVGTextPerElement[]}
   */
  chartStyle.appendMathTextLines = function appendMathTextLines(textNode, lines, options = {}){
    const doc = textNode?.ownerDocument || textNode;
    if(!doc || !textNode){
      return [];
    }
    const xValue = options.x != null && Number.isFinite(Number(options.x)) ? Number(options.x) : null;
    const lineHeightEm = Number.isFinite(Number(options.lineHeightEm)) && Number(options.lineHeightEm) > 0
      ? Number(options.lineHeightEm)
      : MATH_LINE_HEIGHT_EM;
    const partName = options.partName || 'math-run';
    const scriptScale = Number.isFinite(Number(options.scriptScale)) && Number(options.scriptScale) > 0
      ? Number(options.scriptScale)
      : SUPERSCRIPT_SCALE;
    const raisePerDepthEm = Number.isFinite(Number(options.raisePerDepthEm))
      ? Math.max(0, Number(options.raisePerDepthEm))
      : SUPERSCRIPT_RAISE_EM;
    const created = [];
    let currentOffsetEm = 0;
    (Array.isArray(lines) ? lines : []).forEach((line, lineIndex) => {
      const fragments = Array.isArray(line)
        ? line.filter(fragment => fragment && fragment.text != null && String(fragment.text) !== '')
            .map(fragment => ({
              text: String(fragment.text),
              scriptDepth: Math.max(0, Number(fragment.scriptDepth) || 0)
            }))
        : splitPower10Runs(line).map(run => ({
          text: run.text,
          scriptDepth: run.superscript ? 1 : 0
        }));
      fragments.forEach((fragment, fragmentIndex) => {
        const span = doc.createElementNS(NS, 'tspan');
        const depth = fragment.scriptDepth;
        const scale = Math.pow(scriptScale, depth);
        const targetOffsetEm = lineIndex * lineHeightEm - depth * raisePerDepthEm;
        const offsetEm = (targetOffsetEm - currentOffsetEm) / scale;
        if(fragmentIndex === 0 && xValue !== null){
          span.setAttribute('x', String(xValue));
        }
        if(options.markLineStart && fragmentIndex === 0){
          span.setAttribute('data-stats-line-start', '1');
        }
        span.setAttribute('dy', formatEmOffset(offsetEm));
        if(depth > 0){
          span.setAttribute('font-size', `${Number(scale.toFixed(4))}em`);
          span.setAttribute('data-math-script', 'super');
          if(options.scriptDepthAttr){
            span.setAttribute('data-stats-math-script-depth', String(depth));
          }
        }
        span.setAttribute('data-font-structure-part', partName);
        span.setAttribute('data-font-structure-text', fragment.text);
        span.textContent = fragment.text;
        textNode.appendChild(span);
        created.push(span);
        currentOffsetEm = targetOffsetEm;
      });
    });
    const ariaLabel = options.ariaLabel;
    if(ariaLabel){
      textNode.setAttribute('aria-label', ariaLabel);
      textNode.__mathAriaLabel = ariaLabel;
    }
    return created;
  };

  /**
   * Write plain text into an HTML element, emitting semantic <sup> elements for
   * power-of-ten exponents. Plain text without exponents stays a single text node.
   * @param {Element} element
   * @param {*} value
   * @param {Object} [options]
   * @returns {Element}
   */
  chartStyle.setHtmlMathText = function setHtmlMathText(element, value, options = {}){
    if(!element || element.nodeType !== 1){
      return element;
    }
    const doc = element.ownerDocument || global.document;
    const text = String(value == null ? '' : value);
    if(!doc){
      element.textContent = text;
      return element;
    }
    const runs = splitPower10Runs(text);
    const hasSuperscript = runs.some(run => run.superscript);
    while(element.firstChild){
      element.removeChild(element.firstChild);
    }
    if(!hasSuperscript){
      element.textContent = text;
      return element;
    }
    const supClassName = options.supClassName || 'stats-math-sup';
    runs.forEach(run => {
      if(run.superscript){
        const sup = doc.createElement('sup');
        if(supClassName){
          sup.className = supClassName;
        }
        sup.setAttribute('data-math-script', 'super');
        sup.textContent = run.text;
        element.appendChild(sup);
      }else if(run.text){
        element.appendChild(doc.createTextNode(run.text));
      }
    });
    return element;
  };

  chartStyle.readMathText = readMathText;
  chartStyle.getAccessibleMathText = getAccessibleMathText;
  chartStyle.splitPower10Runs = splitPower10Runs;

  /**
   * Build SVG inner markup for plain text with true superscript runs. Used by
   * standalone SVG export strings that bypass DOM rendering.
   * @param {*} value
   * @returns {string}
   */
  chartStyle.getSvgMathTextMarkup = function getSvgMathTextMarkup(value){
    const runs = splitPower10Runs(value);
    if(!runs.some(run => run.superscript)){
      return escapeMathXml(value);
    }
    return runs.map(run => (
      run.superscript
        ? `<tspan font-size="${SUPERSCRIPT_SCALE}em" dy="${formatEmOffset(-SUPERSCRIPT_RAISE_EM / SUPERSCRIPT_SCALE)}" data-math-script="super">${escapeMathXml(run.text)}</tspan>`
        : escapeMathXml(run.text)
    )).join('');
  };

  /**
   * Threshold for using scientific notation (absolute value >= this uses scientific notation)
   * @type {number}
   */
  const SCIENTIFIC_THRESHOLD_HIGH = 10000;

  /**
   * Threshold for small numbers (absolute value > 0 and <= this uses scientific notation).
   * Zero is handled separately and always formatted as "0".
   * @type {number}
   */
  const SCIENTIFIC_THRESHOLD_LOW = 0.001;

  /**
   * Format a number for axis tick labels, using scientific notation for
   * very large (>=10000) or very small (<=0.001 and >0) numbers unless
   * forceScientific is provided, which bypasses the thresholds.
   * Uses Unicode superscript for the exponent (e.g., 10³ instead of 10^3).
   *
   * Note: Zero is always formatted as "0", not in scientific notation.
   * The low threshold check excludes zero to avoid "0×10⁰" formatting.
   *
   * @param {number} value - The numeric value to format
   * @param {Object} [options] - Formatting options
   * @param {number} [options.maxDecimals=2] - Maximum decimal places for non-scientific notation.
   * @param {number} [options.mantissaMaxDecimals=2] - Maximum decimal places for the scientific mantissa.
   * @param {number} [options.thresholdHigh=10000] - Threshold above which to use scientific notation
   * @param {number} [options.thresholdLow=0.001] - Threshold at or below which to use scientific notation (for non-zero values)
   * @param {boolean} [options.forceScientific=false] - Always use scientific notation when true
   * @param {boolean} [options.spaceAroundMultiplication=false] - Render spaces around the multiplication sign.
   * @param {boolean} [options.omitUnitMantissa=true] - Omit a mantissa of ±1 (compact axis style).
   * @returns {string} - The formatted string representation
   */
  chartStyle.formatScientific = function formatScientific(value, options){
    const opts = options || {};
    const maxDecimals = Number.isFinite(opts.maxDecimals) ? Math.max(0, Math.min(15, opts.maxDecimals)) : 2;
    const mantissaMaxDecimals = Number.isFinite(opts.mantissaMaxDecimals)
      ? Math.max(0, Math.min(15, opts.mantissaMaxDecimals))
      : MANTISSA_MAX_DECIMALS;
    const thresholdHigh = Number.isFinite(opts.thresholdHigh) ? opts.thresholdHigh : SCIENTIFIC_THRESHOLD_HIGH;
    const thresholdLow = Number.isFinite(opts.thresholdLow) ? opts.thresholdLow : SCIENTIFIC_THRESHOLD_LOW;
    const forceScientific = opts.forceScientific === true;
    const multiplication = opts.spaceAroundMultiplication === true ? ' × ' : '×';
    const omitUnitMantissa = opts.omitUnitMantissa !== false;

    // Handle non-finite values
    if(!Number.isFinite(value)){
      return String(value);
    }

    // Handle zero specially - never use scientific notation for zero
    if(value === 0){
      return '0';
    }

    const absValue = Math.abs(value);

    // Check if scientific notation is needed.
    // For small values, we check absValue > 0 to exclude zero (already handled above).
    const needsScientific = forceScientific || absValue >= thresholdHigh || (absValue > 0 && absValue <= thresholdLow);

    if(needsScientific){
      // An axis may need more precision to distinguish nearby ticks. Round the
      // original value directly: normalizing by division can lose the last digit.
      const axisParts = Number.isInteger(opts.axisMantissaDigits)
        ? value.toExponential(Math.max(0, Math.min(16, opts.axisMantissaDigits))).split('e')
        : null;
      // For subnormal decimal powers, the divisor is rounded (or zero).
      // Obtain the normalized decimal significand directly instead.
      const subnormal = !axisParts && absValue < 2 ** -1022 ? value.toExponential(16).split('e') : null;
      const parts = axisParts || subnormal;
      let exponent = parts ? Number(parts[1]) : Math.floor(Math.log10(absValue));
      const mantissa = parts ? Number(parts[0]) : value / Math.pow(10, exponent);

      // Format mantissa with appropriate precision
      // Mantissa decimals capped at MANTISSA_MAX_DECIMALS for axis readability
      let mantissaStr;
      if(axisParts){
        mantissaStr = axisParts[0].includes('.') ? axisParts[0].replace(/\.?0+$/, '') : axisParts[0];
      }else if(Math.abs(mantissa - Math.round(mantissa)) < MANTISSA_INTEGER_TOLERANCE){
        // Integer mantissa
        mantissaStr = String(Math.round(mantissa));
      }else{
        // Decimal mantissa - compact axes keep the default cap; reporting may request more precision.
        mantissaStr = mantissa.toFixed(Math.min(mantissaMaxDecimals, maxDecimals));
        // Remove trailing zeros after decimal point
        mantissaStr = mantissaStr.replace(/\.?0+$/, '');
      }

      // Decimal rounding may carry the subnormal significand into the
      // next decade. Keep the existing ordinary-number display contract.
      if(subnormal && Math.abs(Number(mantissaStr)) === 10){
        mantissaStr = mantissa < 0 ? '-1' : '1';
        exponent += 1;
      }
      // Format: mantissa × 10ⁿ. Compact axes may omit a unit mantissa; reports retain it.
      const superExp = toSuperscript(exponent);
      if(omitUnitMantissa && mantissaStr === '1'){
        return `10${superExp}`;
      }else if(omitUnitMantissa && mantissaStr === '-1'){
        return `−10${superExp}`;
      }
      const normalizedMantissa = mantissaStr.startsWith('-') ? `−${mantissaStr.slice(1)}` : mantissaStr;
      return `${normalizedMantissa}${multiplication}10${superExp}`;
    }

    // Standard formatting for regular numbers
    // Use toLocaleString for nice formatting without excessive decimals
    const formatted = value.toLocaleString('en-US', {
      maximumFractionDigits: maxDecimals,
      useGrouping: false
    });

    return formatted;
  };

  function formatDecimal(value, options){
    if(!Number.isFinite(value)){
      return String(value);
    }
    const opts = options || {};
    const maxDigits = Number.isFinite(opts.maxDecimals) ? Math.min(12, Math.max(0, opts.maxDecimals)) : 6;
    const minDigits = Number.isFinite(opts.minDecimals) ? Math.max(0, Math.min(maxDigits, opts.minDecimals)) : 0;
    const digits = Math.max(minDigits, maxDigits);
    let text;
    try{
      text = value.toFixed(digits);
    }catch(err){
      text = String(value);
    }
    if(text && text.indexOf('e') !== -1){
      // Fallback when toFixed resorts to exponential form
      text = Number(value).toLocaleString('en-US', {
        useGrouping: false,
        maximumFractionDigits: digits,
        minimumFractionDigits: minDigits
      });
    }
    if(opts.trimTrailingZeros !== false){
      text = text.replace(/\.0+$/,'').replace(/(\.\d*?[1-9])0+$/,'$1');
    }
    if(text === '-0'){
      return '0';
    }
    return text;
  }

  chartStyle.formatDecimal = formatDecimal;

  chartStyle.normalizeLogBase = function normalizeLogBase(value){
    return Number(value) === 2 ? 2 : 10;
  };

  chartStyle.transformLogValue = function transformLogValue(value, base = 10, plusOne = false){
    const numeric = Number(value) + (plusOne ? 1 : 0);
    return numeric > 0 ? Math.log(numeric) / Math.log(chartStyle.normalizeLogBase(base)) : NaN;
  };

  const LOG_DISPLAY_POLICIES = Object.freeze({ HIDE: 'hide', OFFSET: 'offset' });
  chartStyle.logDisplayPolicies = LOG_DISPLAY_POLICIES;
  chartStyle.normalizeLogDisplayPolicy = function normalizeLogDisplayPolicy(value, legacyPlusOne = false, fallback = LOG_DISPLAY_POLICIES.HIDE){
    if(value === LOG_DISPLAY_POLICIES.HIDE || value === LOG_DISPLAY_POLICIES.OFFSET){ return value; }
    if(legacyPlusOne === true){ return LOG_DISPLAY_POLICIES.OFFSET; }
    if(fallback === null){ return null; }
    return fallback === LOG_DISPLAY_POLICIES.OFFSET ? LOG_DISPLAY_POLICIES.OFFSET : LOG_DISPLAY_POLICIES.HIDE;
  };
  chartStyle.projectLogCoordinate = function projectLogCoordinate(value, base = 10, policy = LOG_DISPLAY_POLICIES.HIDE){
    if(value == null || (typeof value === 'string' && value.trim() === '')){ return null; }
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){ return null; }
    const normalizedPolicy = chartStyle.normalizeLogDisplayPolicy(policy);
    const shifted = normalizedPolicy === LOG_DISPLAY_POLICIES.OFFSET ? numeric + 1 : numeric;
    if(!(shifted > 0) || !Number.isFinite(shifted)){ return null; }
    const coordinate = Math.log(shifted) / Math.log(chartStyle.normalizeLogBase(base));
    return Number.isFinite(coordinate) ? coordinate : null;
  };
  // Legacy/native baseline colors remain authoritative until an ordinary
  // trend-color command explicitly overrides them.
  chartStyle.resolveXYRegressionTrendColor = function resolveXYRegressionTrendColor(style, baselineColor){
    return style?.colorIntent === 'explicit' ? style.color : baselineColor;
  };

  // Geometry cache admission is shared by both XY renderers. Only saved
  // graphics with affected overlay marks need regeneration.
  chartStyle.XY_REGRESSION_GEOMETRY_VERSION = 2;
  chartStyle.isXYRegressionGeometryCacheCurrent = function isXYRegressionGeometryCacheCurrent(metadata, graphPayload){
    if(metadata?.xyRegressionGeometryVersion === chartStyle.XY_REGRESSION_GEOMETRY_VERSION) return true;
    const selector = '[data-line-overlay],[data-line-overlay-role="interval"],[data-line-forecast="true"],'
      + '[data-scatter-overlay="trend"],[data-scatter-overlay="confidence"],[data-scatter-overlay="prediction"]';
    if(graphPayload?.fragment?.querySelector?.(selector)) return false;
    const affectedMarkup = /\bdata-line-overlay\s*=|\bdata-line-overlay-role\s*=\s*["']interval["']|\bdata-line-forecast\s*=\s*["']true["']|\bdata-scatter-overlay\s*=\s*["'](?:trend|confidence|prediction)["']/;
    return !graphPayload?.nodes?.some(node => affectedMarkup.test(String(node?.markup || '')));
  };

  // Only previously rendered 2D legends can contain obsolete selection
  // tokens. Graphs with no legend and 3D scenes keep their valid cache.
  chartStyle.LEGEND_TYPOGRAPHY_IDENTITY_VERSION = 1;
  chartStyle.isLegendTypographyCacheCurrent = function(metadata, graphPayload){
    if(metadata?.legendTypographyIdentityVersion === chartStyle.LEGEND_TYPOGRAPHY_IDENTITY_VERSION
      || metadata?.viewMode === '3d') return true;
    if(graphPayload?.fragment?.querySelector?.('[data-legend-font-index]')) return false;
    return !graphPayload?.nodes?.some(node=>/\bdata-legend-font-index\s*=/.test(String(node?.markup || '')));
  };

  chartStyle.normalizeXYRegressionDisplaySupport=function(value){
    const mode=value?.mode;
    if(mode==='fitted'||mode==='axis') return {mode};
    if(mode==='custom'&&Number.isFinite(value.minX)&&Number.isFinite(value.maxX)
      &&value.minX<value.maxX&&Number.isFinite(value.maxX-value.minX)){
      return {mode,minX:value.minX,maxX:value.maxX};
    }
    return null;
  };

  chartStyle.resolveXYRegressionDisplaySamples=function(model,preference,axisDomain){
    const support=chartStyle.normalizeXYRegressionDisplaySupport(preference);
    if(!support) return null;
    const sampled=Shared.regressionTools.sampleLinearDisplaySupport(model,{
      mode:support.mode,axisDomain,customDomain:support
    });
    return sampled?chartStyle.projectXYRegressionSamplesToView(sampled.samples,axisDomain.minX,axisDomain.maxX):null;
  };

  chartStyle.collectXYRegressionDisplayYBounds=function(samples,options={}){
    const keys=[];
    if(options.includeTrend) keys.push('y');
    if(options.includeConfidence) keys.push('ciLow','ciHigh');
    if(options.includePrediction) keys.push('piLow','piHigh');
    let minY=Infinity,maxY=-Infinity;
    for(const sample of samples){
      if(options.logX&&chartStyle.projectLogCoordinate(sample.x,options.logBaseX||10,options.logPlusOneX?'offset':'hide')==null) continue;
      for(const key of keys){
        const y=sample[key];
        if(!Number.isFinite(y)||(options.logY&&chartStyle.projectLogCoordinate(y,options.logBaseY||10,options.logPlusOneY?'offset':'hide')==null)) continue;
        minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      }
    }
    return Number.isFinite(minY)?{minY,maxY}:null;
  };

  // An explicit fitted display can intersect the viewport even when every
  // observed mark is outside it. Require a drawable pair for a visible role,
  // not merely a model, a single sample, or an enabled checkbox.
  chartStyle.hasXYRegressionDisplayInView=function(samples,options={}){
    if(!Array.isArray(samples)||samples.length<2) return false;
    const minY=Number.isFinite(options.yMin)?options.yMin:-Infinity;
    const maxY=Number.isFinite(options.yMax)?options.yMax:Infinity;
    const valid=(value,axis)=>Number.isFinite(value)&&(!options['log'+axis]
      ||chartStyle.projectLogCoordinate(value,options['logBase'+axis]||10,
        options['logPlusOne'+axis]?'offset':'hide')!=null);
    const roles=[];
    if(options.includeTrend) roles.push(['y','y']);
    if(options.includeConfidence) roles.push(['ciLow','ciHigh']);
    if(options.includePrediction) roles.push(['piLow','piHigh']);
    for(let i=1;i<samples.length;i++){
      const left=samples[i-1],right=samples[i];
      if(!valid(left.x,'X')||!valid(right.x,'X')||left.x>=right.x) continue;
      for(const [low,high] of roles){
        if(![left[low],left[high],right[low],right[high]].every(value=>valid(value,'Y'))) continue;
        if(left[low]>left[high]||right[low]>right[high]) continue;
        if(Math.max(left[high],right[high])>=minY&&Math.min(left[low],right[low])<=maxY) return true;
      }
    }
    return false;
  };

  // Shared viewport projection of sampled curves and interval bounds.
  // This is a display operation, never a statistical fit or report edit.
  chartStyle.projectXYRegressionSamplesToView = function projectXYRegressionSamplesToView(samples, minX, maxX){
    const ordered = (Array.isArray(samples) ? samples : [])
      .filter(sample => Number.isFinite(sample?.x))
      .slice().sort((a, b) => a.x - b.x);
    if(!Number.isFinite(minX) || !Number.isFinite(maxX) || !(minX < maxX)){
      return ordered;
    }
    const interpolate = (left, right, x) => {
      if(x === left.x){ return left; }
      if(x === right.x){ return right; }
      const weight = (x - left.x) / (right.x - left.x);
      const sample = { x };
      for(const key of ['y', 'ciLow', 'ciHigh', 'piLow', 'piHigh']){
        if(Number.isFinite(left[key]) && Number.isFinite(right[key])){
          sample[key] = left[key] + (right[key] - left[key]) * weight;
        }
      }
      return sample;
    };
    const visible = [];
    const push = sample => {
      if(visible.length && visible[visible.length - 1].x === sample.x){
        visible[visible.length - 1] = sample;
      }else{
        visible.push(sample);
      }
    };
    for(let i = 1; i < ordered.length; i += 1){
      const left = ordered[i - 1];
      const right = ordered[i];
      if(right.x <= left.x){ continue; }
      const start = Math.max(left.x, minX);
      const end = Math.min(right.x, maxX);
      if(start > end){ continue; }
      push(interpolate(left, right, start));
      push(interpolate(left, right, end));
    }
    return visible;
  };

  // Point visibility alone cannot detect an unsampled break between two visible points.
  function regressionAxisSegmentResolver(options, axis){
    const explicit = axis === 'x' ? options.segmentForX : options.segmentForY;
    if(typeof explicit === 'function') return explicit;
    const scale = axis === 'x' ? options.brokenXScale : options.brokenYScale;
    return scale?.isBroken
      ? value => scale.segments.findIndex(segment => value >= segment.start && value <= segment.end)
      : () => 0;
  }
  chartStyle.buildXYRegressionTrendPath = function buildXYRegressionTrendPath(samples, options = {}){
    const source = Array.isArray(samples) ? samples.slice().sort((a, b) => (a?.x ?? 0) - (b?.x ?? 0)) : [];
    const projectX = typeof options.projectX === 'function' ? options.projectX : null;
    const projectY = typeof options.projectY === 'function' ? options.projectY : null;
    if(!source.length || !projectX || !projectY){
      return null;
    }
    const logX = !!options.logX;
    const logY = !!options.logY;
    const logBaseX = chartStyle.normalizeLogBase(options.logBaseX);
    const logBaseY = chartStyle.normalizeLogBase(options.logBaseY);
    const xMin = Number.isFinite(options.xMin) ? options.xMin : -Infinity;
    const xMax = Number.isFinite(options.xMax) ? options.xMax : Infinity;
    const yMin = Number.isFinite(options.yMin) ? options.yMin : -Infinity;
    const yMax = Number.isFinite(options.yMax) ? options.yMax : Infinity;
    const isXVisible = typeof options.isXVisible === 'function' ? options.isXVisible : (() => true);
    const isYVisible = typeof options.isYVisible === 'function' ? options.isYVisible : (() => true);
    const segmentForX = regressionAxisSegmentResolver(options, 'x');
    const segmentForY = regressionAxisSegmentResolver(options, 'y');
    const segments = [];
    let current = [];
    let currentXSegment = null;
    let currentYSegment = null;
    const flush = () => {
      if(current.length >= 2){
        segments.push(current);
      }
      current = [];
      currentXSegment = null;
      currentYSegment = null;
    };
    source.forEach(sample => {
      const xRaw = sample?.x;
      const yRaw = sample?.y;
      if(!Number.isFinite(xRaw) || !Number.isFinite(yRaw)){
        flush();
        return;
      }
      const xValue = logX ? chartStyle.projectLogCoordinate(xRaw, logBaseX, options.logPlusOneX ? 'offset' : 'hide') : xRaw;
      const yValue = logY ? chartStyle.projectLogCoordinate(yRaw, logBaseY, options.logPlusOneY ? 'offset' : 'hide') : yRaw;
      if(!Number.isFinite(xValue) || !Number.isFinite(yValue)
        || xValue < xMin || xValue > xMax || yValue < yMin || yValue > yMax
        || !isXVisible(xValue) || !isYVisible(yValue)){
        flush();
        return;
      }
      const xSegment = segmentForX(xValue);
      const ySegment = segmentForY(yValue);
      if(xSegment == null || xSegment === -1 || ySegment == null || ySegment === -1){
        flush();
        return;
      }
      if(current.length && (xSegment !== currentXSegment || ySegment !== currentYSegment)) flush();
      const x = Number(projectX(xValue));
      const y = Number(projectY(yValue));
      if(!Number.isFinite(x) || !Number.isFinite(y)){
        flush();
        return;
      }
      currentXSegment = xSegment;
      currentYSegment = ySegment;
      current.push({ x, y });
    });
    flush();
    if(!segments.length){
      return null;
    }
    const commands = [];
    segments.forEach(segment => {
      segment.forEach((point, index) => {
        commands.push(`${index ? 'L' : 'M'}${point.x},${point.y}`);
      });
    });
    return { d: commands.join(' '), commandCount: commands.length, segmentCount: segments.length };
  };

  // A filled confidence/prediction interval and its two boundary curves
  // are different geometry. Keep both in the same ordinary XY projection;
  // never infer an open boundary by stroking a closed ribbon polygon.
  chartStyle.buildXYRegressionIntervalPaths = function buildXYRegressionIntervalPaths(samples, options = {}){
    const {lowerKey,upperKey,projectX,projectY}=options;
    if(typeof projectX!=='function'||typeof projectY!=='function'
      ||typeof lowerKey!=='string'||typeof upperKey!=='string') return null;
    const minX=Number.isFinite(options.minX)?options.minX:-Infinity;
    const maxX=Number.isFinite(options.maxX)?options.maxX:Infinity;
    const segmentForX=regressionAxisSegmentResolver(options, 'x');
    const projectValue=(value,axis)=>{
      if(!Number.isFinite(value)) return null;
      const isX=axis==='x';
      return (isX?options.logX:options.logY)
        ?chartStyle.projectLogCoordinate(value,isX?options.logBaseX:options.logBaseY,
          (isX?options.logPlusOneX:options.logPlusOneY)?'offset':'hide'):value;
    };
    const source=(Array.isArray(samples)?samples:[]).slice().sort((a,b)=>(a?.x??0)-(b?.x??0));
    const segments=[];
    let current=[],currentSegment=null;
    const flush=()=>{
      if(current.length>=2) segments.push(current);
      current=[];currentSegment=null;
    };
    for(const sample of source){
      const xRaw=sample?.x,lo=sample?.[lowerKey],hi=sample?.[upperKey];
      if(!Number.isFinite(xRaw)||xRaw<minX||xRaw>maxX
        ||!Number.isFinite(lo)||!Number.isFinite(hi)||lo>hi){flush();continue;}
      const xValue=projectValue(xRaw,'x'),lowerValue=projectValue(lo,'y'),upperValue=projectValue(hi,'y');
      if(!Number.isFinite(xValue)||!Number.isFinite(lowerValue)||!Number.isFinite(upperValue)){flush();continue;}
      const segment=segmentForX(xValue);
      if(segment==null||segment===-1){flush();continue;}
      const x=projectX(xValue),lower=projectY(lowerValue),upper=projectY(upperValue);
      if(!Number.isFinite(x)||!Number.isFinite(lower)||!Number.isFinite(upper)){flush();continue;}
      if(current.length&&segment!==currentSegment) flush();
      currentSegment=segment;
      current.push({x,lower,upper});
    }
    flush();
    if(!segments.length) return null;
    const open=(points,key)=>points.map((point,index)=>
      (index?'L':'M')+point.x+','+point[key]).join(' ');
    return {
      fill:segments.map(points=>open(points,'upper')+' '+points.slice().reverse()
        .map(point=>'L'+point.x+','+point.lower).join(' ')+' Z').join(' '),
      lower:segments.map(points=>open(points,'lower')).join(' '),
      upper:segments.map(points=>open(points,'upper')).join(' '),
      segmentCount:segments.length
    };
  };

  chartStyle.normalizeXYRegressionOverlayKey = function(key){
    const normalized = String(key || '').trim().toLowerCase();
    if(normalized === 'trend' || normalized === 'confidence' || normalized === 'prediction'){
      return normalized;
    }
    return null;
  };

  chartStyle.normalizeXYRegressionStroke = function(next, fallback){
    const thicknessRaw = Number(next.thickness);
    const thickness = Number.isFinite(thicknessRaw)
      ? Math.max(0, thicknessRaw)
      : fallback.thickness;
    const transparencyRaw = Number(next.transparency);
    const transparency = Number.isFinite(transparencyRaw)
      ? Math.min(100, Math.max(0, transparencyRaw))
      : fallback.transparency;
    const patternRaw = String(next.pattern || next.linePattern || fallback.pattern || 'solid').toLowerCase();
    const pattern = (patternRaw === 'dashed' || patternRaw === 'dotted' || patternRaw === 'solid' || patternRaw === 'continuous')
      ? (patternRaw === 'continuous' ? 'solid' : patternRaw)
      : 'solid';
    return { thickness, transparency, pattern };
  };

  chartStyle.xyRegressionPatternToDasharray = function(pattern, width){
    const normalized = String(pattern || 'solid').toLowerCase();
    const thickness = Number.isFinite(Number(width)) ? Math.max(0.5, Number(width)) : 1;
    if(normalized === 'dashed'){
      return `${Math.max(2, Math.round(thickness * 4))} ${Math.max(2, Math.round(thickness * 2.4))}`;
    }
    if(normalized === 'dotted'){
      return `${Math.max(1, Math.round(thickness))} ${Math.max(2, Math.round(thickness * 2.2))}`;
    }
    return '';
  };

  // Preserve the historical closed polygon when no boundary mode is authored.
  chartStyle.normalizeXYRegressionIntervalAppearance = function(value){
    const out={};
    if(value?.boundaryMode==='perimeter'||value?.boundaryMode==='curves') out.boundaryMode=value.boundaryMode;
    if(typeof value?.boundaryColor==='string'&&value.boundaryColor.trim()) out.boundaryColor=value.boundaryColor.trim();
    if(value?.boundaryTransparency===null) out.boundaryTransparency=null;
    else if(Number.isFinite(value?.boundaryTransparency)) out.boundaryTransparency=Math.max(0,Math.min(100,value.boundaryTransparency));
    if(typeof value?.fillVisible==='boolean') out.fillVisible=value.fillVisible;
    if(typeof value?.boundaryVisible==='boolean') out.boundaryVisible=value.boundaryVisible;
    return out;
  };

  chartStyle.appendXYRegressionIntervalPaths = function(layer, geometry, style, { color, defaultTransparency, register }){
    if(!layer||!geometry?.fill) return [];
    const alpha=1-((style?.transparency??defaultTransparency)/100);
    const boundaryAlpha=style?.boundaryTransparency==null?alpha:1-style.boundaryTransparency/100;
    const thickness=Number(style?.thickness);
    const strokeWidth=style?.boundaryVisible!==false&&Number.isFinite(thickness)&&thickness>0?thickness:0;
    const strokeColor=style?.boundaryColor&&style.boundaryColor!=='inherit'?style.boundaryColor:color;
    const fillColor=style?.fillVisible===false?'none':color;
    const curves=style?.boundaryMode==='curves',paths=[];
    const append=(d,part,fill,stroke)=>{
      const el=layer.ownerDocument.createElementNS(NS,'path');
      el.setAttribute('d',d);
      el.setAttribute('fill',fill);
      el.setAttribute('stroke',stroke?strokeColor:'none');
      if(stroke){
        el.setAttribute('stroke-width',String(strokeWidth));
        el.setAttribute('stroke-opacity',String(boundaryAlpha));
        const dash = chartStyle.xyRegressionPatternToDasharray(style?.pattern, strokeWidth);
        if(dash) el.setAttribute('stroke-dasharray',dash);
      }
      if(part==='ribbon') el.setAttribute('fill-opacity',String(alpha));
      else el.dataset.regressionIntervalBoundary='1';
      layer.appendChild(el);
      register(el,part);
      paths.push(el);
    };
    append(geometry.fill,'ribbon',fillColor,!curves&&strokeWidth>0);
    if(curves&&strokeWidth>0&&geometry.lower&&geometry.upper){
      append(geometry.lower+' '+geometry.upper,'boundary','none',true);
    }
    return paths;
  };

  chartStyle.summarizeNonpositiveValues = function summarizeNonpositiveValues(values){
    const summary = { count: 0, zeros: 0, negatives: 0, offsetInvalid: 0 };
    for(const value of (Array.isArray(values) ? values : [])){
      if(value == null || (typeof value === 'string' && value.trim() === '')){ continue; }
      const numeric = Number(value);
      if(!Number.isFinite(numeric)){ continue; }
      if(numeric <= 0){
        summary.count += 1;
        if(numeric === 0){ summary.zeros += 1; } else { summary.negatives += 1; }
      }
      if(numeric <= -1){ summary.offsetInvalid += 1; }
    }
    return summary;
  };
  chartStyle.updateLogDisplayWarning = function updateLogDisplayWarning(options = {}){
    const element = options.element || null;
    const axis = options.axis === 'x' ? 'X' : 'Y';
    const policy = chartStyle.normalizeLogDisplayPolicy(options.policy, false, LOG_DISPLAY_POLICIES.HIDE);
    const summary = chartStyle.summarizeNonpositiveValues(options.values);
    const logMessage = policy === LOG_DISPLAY_POLICIES.HIDE && summary.count > 0
      ? `${summary.count} nonpositive observation${summary.count === 1 ? ' is' : 's are'} hidden on the log ${axis} axis.`
      : '';
    const messages = [String(options.otherMessage || '').trim(), logMessage].filter(Boolean);
    const message = messages.join(' ');
    if(element){
      if(element.textContent !== message){ element.textContent = message; }
      element.hidden = !message;
    }
    return { summary, logMessage, message, hidden: !message };
  };
  chartStyle.syncLogDisplayControl = function syncLogDisplayControl(control, options = {}){
    if(!control) return;
    control.value = chartStyle.normalizeLogDisplayPolicy(options.policy);
    const row = control.closest('[data-log-display-policy-row]');
    if(row) row.hidden = !options.enabled;
    const offset = control.querySelector('option[value="offset"]');
    if(offset) offset.disabled = chartStyle.summarizeNonpositiveValues(options.values).offsetInvalid > 0;
  };
  // Validation feedback belongs to the control action; hidden-observation
  // feedback belongs to rendering. Neither may overwrite the other.
  chartStyle.setLogValidationWarning = function setLogValidationWarning(host, message = ''){
    if(!host) return;
    let element = host.querySelector('[data-log-validation-warning]');
    if(!element && message){
      element = host.ownerDocument.createElement('div');
      element.className = 'config-panel__warning';
      element.dataset.logValidationWarning = '1';
      element.setAttribute('role', 'alert');
      element.setAttribute('aria-live', 'polite');
      host.appendChild(element);
    }
    if(element){
      element.textContent = message;
      element.hidden = !message;
    }
  };
  chartStyle.updateLogDomainWarning = function updateLogDomainWarning(host, points, axes){
    if(!host) return;
    let element = host.querySelector('[data-log-domain-warning]');
    if(!element){
      element = host.ownerDocument.createElement('div');
      element.className = 'config-panel__warning';
      element.hidden = true;
      host.appendChild(element);
      element.dataset.logDomainWarning = '1';
      element.setAttribute('role', 'alert');
      element.setAttribute('aria-live', 'polite');
    }
    let hidden = 0;
    const counts = axes.map(() => 0);
    for(const point of points){
      let invisible = false;
      axes.forEach((axis, index) => {
        if(!axis.enabled) return;
        const value = point?.[axis.field];
        if(value == null || !Number.isFinite(Number(value))) return;
        if(chartStyle.projectLogCoordinate(value, axis.base, axis.policy) == null){
          counts[index] += 1;
          invisible = true;
        }
      });
      if(invisible) hidden += 1;
    }
    const reasons = axes.flatMap((axis, index) => counts[index]
      ? [`${axis.label}: ${counts[index]} ${axis.policy === 'offset' ? 'at or below −1' : 'nonpositive'}`] : []);
    chartStyle.updateLogDisplayWarning({ element, values: [], otherMessage: hidden
      ? `${hidden} observation${hidden === 1 ? ' is' : 's are'} hidden on logarithmic axes (${reasons.join('; ')}). Table data and statistical inputs are unchanged.` : '' });
  };
  let logDisplayRequest = null;
  chartStyle.requestLogDisplayPolicy = function requestLogDisplayPolicy(options = {}){
    const doc = options.document || global.document;
    const tabId = String(options.tabId || '').trim();
    const axis = options.axis === 'x' ? 'X' : 'Y';
    let currentPolicy = chartStyle.normalizeLogDisplayPolicy(options.currentPolicy, options.legacyPlusOne);
    const values = Array.isArray(options.values) ? options.values : [];
    const summary = chartStyle.summarizeNonpositiveValues(values);
    if(summary.offsetInvalid > 0){ currentPolicy = LOG_DISPLAY_POLICIES.HIDE; }
    if(!doc?.body || !tabId || !Shared.modalLifecycle){ return Promise.resolve(null); }
    if(logDisplayRequest){ return Promise.resolve(null); }
    const activeTabId = () => String(global.Main?.session?.getActiveTab?.()?.id || '');
    if(activeTabId() !== tabId){ return Promise.resolve(null); }
    let dialog = doc.getElementById('logDisplayPolicyDialog');
    if(!dialog){
      dialog = doc.createElement('div');
      dialog.id = 'logDisplayPolicyDialog';
      dialog.className = 'workspace-modal';
      dialog.hidden = true;
      dialog.tabIndex = -1;
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'logDisplayPolicyTitle');
      dialog.setAttribute('aria-describedby', 'logDisplayPolicyMessage');
      dialog.dataset.sessionIgnoreDirty = '1';
      const panel = doc.createElement('div');
      panel.className = 'workspace-modal__panel';
      const title = doc.createElement('h3');
      title.id = 'logDisplayPolicyTitle';
      title.className = 'workspace-modal__title';
      title.textContent = 'Logarithmic scale';
      const message = doc.createElement('p');
      message.id = 'logDisplayPolicyMessage';
      message.className = 'workspace-modal__message';
      const choices = doc.createElement('fieldset');
      choices.className = 'log-display-policy__choices';
      choices.setAttribute('aria-label', 'Choose how nonpositive values appear on the graph');
      const choiceList = doc.createElement('div');
      choiceList.dataset.policyChoices = '1';
      choices.append(choiceList);
      const actions = doc.createElement('div');
      actions.className = 'workspace-modal__actions';
      const apply = doc.createElement('button');
      apply.type = 'button';
      apply.className = 'btn';
      apply.dataset.policyAction = 'apply';
      apply.textContent = 'Apply';
      const cancel = doc.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn btn-secondary';
      cancel.dataset.policyAction = 'cancel';
      cancel.textContent = 'Cancel';
      actions.append(apply, cancel);
      panel.append(title, message, choices, actions);
      dialog.append(panel);
      doc.body.append(dialog);
      dialog.__logDisplayPolicy = { message, choiceList, choices };
    }
    const controls = dialog.__logDisplayPolicy;
    controls.message.textContent = summary.count
      ? `${summary.count} ${summary.count === 1 ? 'value is' : 'values are'} nonpositive on the ${axis} axis. This changes graph display only; table data and statistical inputs stay unchanged.`
      : `Choose how nonpositive values should appear on the ${axis} axis. This changes graph display only; table data and statistical inputs stay unchanged.`;
    controls.choiceList.replaceChildren();
    const choiceSpecs = [
      [LOG_DISPLAY_POLICIES.HIDE, 'Hide nonpositive values', 'Leave gaps; keep the table and statistical inputs unchanged.'],
      [LOG_DISPLAY_POLICIES.OFFSET, 'Display log(x + 1)', summary.offsetInvalid
        ? `${summary.offsetInvalid} value${summary.offsetInvalid === 1 ? ' is' : 's are'} at or below −1, so this choice cannot display them.`
        : 'Shift plotted values by +1; raw data stays unchanged.']
    ];
    choiceSpecs.forEach(([value, labelText, detailText]) => {
      const label = doc.createElement('label');
      label.className = 'log-display-policy__choice';
      const input = doc.createElement('input');
      input.type = 'radio';
      input.name = 'logDisplayPolicy';
      input.value = value;
      input.checked = value === currentPolicy;
      input.disabled = value === LOG_DISPLAY_POLICIES.OFFSET && summary.offsetInvalid > 0;
      const copy = doc.createElement('span');
      const title = doc.createElement('strong');
      title.textContent = labelText;
      const detail = doc.createElement('small');
      detail.textContent = detailText;
      copy.append(title, detail);
      label.append(input, copy);
      controls.choiceList.append(label);
    });
    let settled = false;
    return new Promise(resolve => {
      let tabObserver = null;
      const finish = policy => {
        if(settled){ return; }
        settled = true;
        dialog.removeEventListener('click', onClick);
        dialog.removeEventListener('change', onChange);
        tabObserver?.disconnect();
        tabObserver = null;
        Shared.modalLifecycle.close(dialog, { restoreFocus: true });
        logDisplayRequest = null;
        resolve(activeTabId() === tabId ? policy : null);
      };
      const onClick = event => {
        if(event.target === dialog){ finish(null); return; }
        const action = event.target?.closest?.('[data-policy-action]')?.dataset?.policyAction;
        if(action === 'cancel'){ finish(null); }
        if(action === 'apply'){
          finish(dialog.querySelector('input[name="logDisplayPolicy"]:checked')?.value || null);
        }
      };
      const onChange = event => {
        if(event.target?.name === 'logDisplayPolicy'){ dialog.querySelector('[data-policy-action="apply"]').disabled = false; }
      };
      dialog.addEventListener('click', onClick);
      dialog.addEventListener('change', onChange);
      logDisplayRequest = { tabId, dialog };
      const tabsList = doc.getElementById('workspaceTabsList');
      const MutationObserverCtor = doc.defaultView?.MutationObserver || global.MutationObserver;
      if(tabsList && MutationObserverCtor){
        tabObserver = new MutationObserverCtor(() => {
          if(activeTabId() !== tabId){ finish(null); }
        });
        tabObserver.observe(tabsList, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected'] });
      }
      Shared.modalLifecycle.open(dialog, {
        initialFocus: 'input[name="logDisplayPolicy"]:checked',
        onEscape: () => finish(null)
      });
    });
  };

  chartStyle.invertLogValue = function invertLogValue(exponent, base = 10){
    const value = Math.pow(chartStyle.normalizeLogBase(base), Number(exponent));
    return Number.isFinite(value) && value > 0 ? value : NaN;
  };


  function expandExponentialDecimal(value){
    const source = String(value);
    const match = source.match(/^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
    if(!match){
      return source;
    }
    const sign = match[1] || '';
    const integerPart = match[2] || '';
    const fractionalPart = match[3] || '';
    const digits = `${integerPart}${fractionalPart}`;
    const decimalPosition = integerPart.length + Number(match[4]);
    if(decimalPosition <= 0){
      return `${sign}0.${'0'.repeat(-decimalPosition)}${digits}`;
    }
    if(decimalPosition >= digits.length){
      return `${sign}${digits}${'0'.repeat(decimalPosition - digits.length)}`;
    }
    return `${sign}${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`;
  }

  const AXIS_NOTATION_ALLOWED = new Set(['auto','decimal','scientific','logarithm','power10']);
  const AXIS_NOTATION_DEFAULT = 'auto';

  function normalizeAxisNotation(value){
    if(typeof value !== 'string'){ return AXIS_NOTATION_DEFAULT; }
    const trimmed = value.trim().toLowerCase();
    return AXIS_NOTATION_ALLOWED.has(trimmed) ? trimmed : AXIS_NOTATION_DEFAULT;
  }

  function hasAutomaticScientificTick(values, options){
    const opts = options || {};
    const thresholdHigh = Number.isFinite(opts.thresholdHigh) ? opts.thresholdHigh : SCIENTIFIC_THRESHOLD_HIGH;
    const thresholdLow = Number.isFinite(opts.thresholdLow) ? opts.thresholdLow : SCIENTIFIC_THRESHOLD_LOW;
    return values.some(value => {
      if(!Number.isFinite(value) || value === 0){
        return false;
      }
      const absValue = Math.abs(value);
      return absValue >= thresholdHigh || absValue <= thresholdLow;
    });
  }

  chartStyle.AXIS_NOTATION_DEFAULT = AXIS_NOTATION_DEFAULT;
  chartStyle.normalizeAxisNotation = normalizeAxisNotation;

  function formatPower10AxisValue(value, options){
    if(!Number.isFinite(value)){
      return '';
    }
    const exponent = Number(value.toPrecision(12));
    if(!Number.isFinite(exponent)){
      return '';
    }
    const compactInteger = Number.isInteger(exponent) && Math.abs(exponent) < 1e12;
    if(compactInteger){
      return `10${toSuperscript(exponent)}`;
    }
    if(Number.isInteger(exponent)){
      return `10^(${compactExponentNotation(exponent)})`;
    }
    const requestedDecimals = Number.isFinite(options?.maxDecimals)
      ? Math.max(0, Math.min(15, options.maxDecimals))
      : 2;
    const minimumDecimals = Math.abs(exponent) > 0
      ? Math.max(0, Math.ceil(-Math.log10(Math.abs(exponent)) - 1e-12))
      : 0;
    const decimals = Math.min(12, Math.max(requestedDecimals, minimumDecimals));
    let decimalText = '';
    if(Number.isFinite(exponent) && Math.abs(exponent) >= 1e-6){
      decimalText = exponent.toFixed(decimals).replace(/\.?0+$/, '');
      if(decimalText === '-0'){
        decimalText = '0';
      }
    }else{
      const expanded = expandExponentialDecimal(exponent);
      if(expanded.length <= 16 && !/[eE]/.test(expanded)){
        decimalText = expanded.replace(/\.?0+$/, '');
      }
    }
    if(!decimalText || decimalText.length > 16){
      decimalText = compactExponentNotation(exponent);
    }
    const roundedExponent = Number(decimalText);
    if(Number.isInteger(roundedExponent) && Math.abs(roundedExponent) < 1e12
      && !/[eE]/.test(decimalText) && decimalText.length <= 13){
      return `10${toSuperscript(roundedExponent)}`;
    }
    return `10^(${decimalText})`;
  }

  function compactExponentNotation(value){
    return String(value).replace(/e\+/, 'e');
  }

  chartStyle.resolveAxisNotation = function resolveAxisNotation(options){
    const opts = options || {};
    const requested = normalizeAxisNotation(opts.notation);
    // Automatic logarithmic axes use one consistent power-of-ten format.
    return opts.logScale === true && requested === 'auto' ? 'scientific' : requested;
  };

  /**
   * Resolve one notation mode for a complete axis tick set.
   * Automatic mode is deliberately axis-scoped: if any visible non-zero tick
   * crosses the scientific thresholds, every tick on that axis uses the same
   * scientific formatter. This prevents a single axis from mixing notation.
   *
   * @param {Array<number>} values - Major tick values in display units
   * @param {Object} [options] - Formatting options
   * @returns {'auto'|'decimal'|'scientific'|'logarithm'|'power10'}
   */
  chartStyle.resolveAxisNotationForTicks = function resolveAxisNotationForTicks(values, options){
    const opts = options || {};
    const requested = chartStyle.resolveAxisNotation(opts);
    if(requested !== 'auto'){
      return requested;
    }
    if(opts.forceScientific === true){
      return 'scientific';
    }
    const finiteValues = Array.isArray(values) ? values.filter(Number.isFinite) : [];
    return hasAutomaticScientificTick(finiteValues, opts) ? 'scientific' : 'decimal';
  };

  /**
   * Format axis ticks using the requested notation mode.
   * @param {number} value
   * @param {Object} [options]
   * @param {'auto'|'decimal'|'scientific'|'logarithm'|'power10'} [options.notation='auto']
   * @param {number} [options.maxDecimals=2]
   * @param {number} [options.decimalDigits]
   * @param {boolean} [options.logScale=false] - Use logarithmic-axis numbering rules.
   * @param {number} [options.logBase=10] - Base for logarithm-coordinate labels.
   * @param {number} [options.logOffset=0] - Display-only offset before the logarithm.
   * @returns {string}
   */
  chartStyle.formatAxisValue = function formatAxisValue(value, options){
    const opts = options || {};
    const notation = Array.isArray(opts.axisValues)
      ? chartStyle.resolveAxisNotationForTicks(opts.axisValues, opts)
      : chartStyle.resolveAxisNotation(opts);
    if(notation === 'power10'){
      // An exponent-coordinate axis (for example log10 concentration) can
      // display the original units without transforming data a second time.
      // Plain strings keep integer exponents in Unicode superscripts and use
      // caret notation for fractional exponents. Presentation helpers convert
      // the power-of-ten segment into a true raised SVG/HTML run.
      return formatPower10AxisValue(value, opts);
    }
    if(notation === 'logarithm'){
      const coordinate = opts.logScale === true
        ? chartStyle.transformLogValue(value, opts.logBase, opts.logOffset === 1) : value;
      return Number.isFinite(coordinate)
        ? formatDecimal(coordinate, { maxDecimals: 8 }) : '';
    }
    if(notation === 'scientific'){
      return chartStyle.formatScientific(value, {
        ...opts,
        forceScientific: true
      });
    }
    if(notation === 'decimal'){
      let decimalDigits = Number.isFinite(opts.decimalDigits)
        ? Math.max(0, Math.min(12, opts.decimalDigits))
        : Math.max(4, Math.min(8, (Number.isFinite(opts.maxDecimals) ? opts.maxDecimals + 4 : 6)));
      if(opts.logScale === true && Number.isFinite(value) && value > 0 && value < 1){
        // Explicit Decimal remains decimal; add only the precision needed to
        // keep this positive logarithmic tick from becoming zero.
        const requiredDigits = Math.max(0, Math.ceil(-Math.log10(value) - 1e-12));
        decimalDigits = Math.max(decimalDigits, Math.min(12, requiredDigits));
      }
      const formatted = formatDecimal(value, {
        maxDecimals: decimalDigits,
        trimTrailingZeros: opts.trimTrailingZeros !== false
      });
      if(opts.logScale === true && Number.isFinite(value) && value > 0 && Number(formatted) === 0){
        return expandExponentialDecimal(value);
      }
      return formatted;
    }
    return chartStyle.formatScientific(value, opts);
  };

  /**
   * Create a formatter whose notation is fixed for one complete axis.
   * Layout measurement, rendering, and export should share this formatter.
   *
   * @param {Array<number>} values - Major tick values in display units
   * @param {Object} [options] - Formatting options
   * @returns {function(number): string}
   */
  chartStyle.createAxisTickFormatter = function createAxisTickFormatter(values, options){
    const opts = options || {};
    const notation = chartStyle.resolveAxisNotationForTicks(values, opts);
    const formatOptions = { ...opts, notation };
    const compactLogPowers = notation === 'decimal' && opts.logScale === true
      && Number(opts.logBase ?? 10) === 10
      && Array.isArray(values) && values.some(value => Number.isFinite(value) && value > 0
        && Math.abs(Math.log10(value)) >= 5);
    const format = value => compactLogPowers && Number.isFinite(value) && value > 0
      ? formatPower10AxisValue(Math.log10(value), formatOptions)
      : chartStyle.formatAxisValue(value, formatOptions);
    if(notation === 'scientific' && Array.isArray(values)){
      const ticks = Array.from(new Set(values.filter(Number.isFinite)));
      const distinguish = formatter => new Set(ticks.map(formatter)).size === ticks.length;
      if(!distinguish(format)){
        const baseDigits = Math.min(
          Number.isFinite(opts.maxDecimals) ? Math.max(0, opts.maxDecimals) : 2,
          Number.isFinite(opts.mantissaMaxDecimals) ? Math.max(0, opts.mantissaMaxDecimals) : MANTISSA_MAX_DECIMALS,
          15
        );
        for(let digits = Math.floor(baseDigits); digits <= 16; digits += 1){
          const preciseOptions = { ...formatOptions, axisMantissaDigits: digits };
          const precise = value => chartStyle.formatAxisValue(value, preciseOptions);
          if(digits === 16 || (distinguish(precise) && ticks.every(value =>
            Math.abs(Number(value.toExponential(digits)) - value) <= Math.abs(value) * Number.EPSILON
          ))) return precise;
        }
      }
    }
    if(notation !== 'decimal' || opts.logScale === true || opts.trimTrailingZeros != null){
      return format;
    }

    // Derive the minimum display precision from the entire linear tick set,
    // using the existing decimal formatter to respect its rounding policy.
    const fractionLength = label => {
      const decimalPoint = label.indexOf('.');
      return decimalPoint < 0 ? 0 : label.length - decimalPoint - 1;
    };
    const precision = (Array.isArray(values) ? values : []).reduce((max, value) =>
      Number.isFinite(value) ? Math.max(max, fractionLength(format(value))) : max, 0);
    if(precision === 0) return format;

    return function formatAxisTick(value){
      const label = format(value);
      if(!Number.isFinite(value)) return label;
      const decimalPoint = label.indexOf('.');
      const decimal = decimalPoint < 0 ? label + '.' : label;
      return decimal.padEnd(decimal.indexOf('.') + 1 + precision, '0');
    };
  };

  /**
   * Create a tick formatter function that uses scientific notation
   * for very large or very small values.
   *
   * @param {Object} [options] - Options to pass to formatScientific
   * @returns {function(number): string} - A formatter function
   */
  chartStyle.createTickFormatter = function createTickFormatter(options){
    const opts = options || {};
    return function formatTick(value){
      return chartStyle.formatScientific(value, opts);
    };
  };

  const DEFAULT_MAJOR_TICK_LENGTH = 6;
  chartStyle.DEFAULT_MAJOR_TICK_LENGTH = DEFAULT_MAJOR_TICK_LENGTH;

  chartStyle.normalizeOptionalMajorTickLength = function normalizeOptionalMajorTickLength(value){
    if(value === null || value === undefined || value === ''){
      return null;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : null;
  };

  chartStyle.normalizeOptionalXAxisLabelAngle = function normalizeOptionalXAxisLabelAngle(value){
    if(value === null || value === undefined || value === ''){
      return null;
    }
    const numeric = Number(value);
    if(!Number.isFinite(numeric)){
      return null;
    }
    return Math.max(-90, Math.min(90, numeric));
  };

  chartStyle.resolveXAxisRotationOpticalPadding = function resolveXAxisRotationOpticalPadding(options = {}){
    const angleRaw = Number(options.angleDeg);
    if(!Number.isFinite(angleRaw) || Math.abs(angleRaw) <= 1e-9){
      return 0;
    }
    const safeAngle = Math.min(90, Math.abs(angleRaw));
    const fontSizeRaw = Number(options.fontSize);
    const safeFontSize = Number.isFinite(fontSizeRaw) && fontSizeRaw > 0
      ? fontSizeRaw
      : BASE_FONT_SIZE_PX;
    const tickLabelGapRaw = Number(options.tickLabelGap);
    const safeTickLabelGap = Number.isFinite(tickLabelGapRaw) && tickLabelGapRaw >= 0
      ? tickLabelGapRaw
      : chartStyle.resolveTickLabelGap(safeFontSize);
    // A rotated label presents its side-bearing/cap edge to the tick rather than
    // the same horizontal glyph edge. Equal bounding-box clearance therefore
    // looks cramped as the label approaches vertical. Add a smooth optical
    // allowance that reaches one third of the label font at 90 degrees, never
    // less than the canonical tick-label gap. sin(angle) keeps the transition
    // continuous from horizontal through fully vertical labels.
    const fullVerticalPadding = Math.max(
      safeTickLabelGap,
      safeFontSize * X_AXIS_ROTATION_OPTICAL_PADDING_EM
    );
    return fullVerticalPadding * Math.sin(safeAngle * Math.PI / 180);
  };

  chartStyle.resolveXAxisLabelOrientation = function resolveXAxisLabelOrientation(bottomLayout, manualAngle){
    const normalized = chartStyle.normalizeOptionalXAxisLabelAngle(manualAngle);
    const opticalPaddingPx = Math.max(0, Number(bottomLayout?.rotationOpticalPaddingPx) || 0);
    if(normalized !== null){
      return {
        angle: normalized,
        anchor: normalized < 0 ? 'end' : (normalized > 0 ? 'start' : 'middle'),
        dy: '0.35em',
        opticalPaddingPx,
        force: Math.abs(normalized) > 1e-9,
        disableAuto: true
      };
    }
    return {
      angle: -45,
      anchor: 'end',
      dy: '0.35em',
      opticalPaddingPx,
      force: bottomLayout?.shouldRotate === true,
      disableAuto: false
    };
  };

  chartStyle.resolveTickLabelGap = function resolveTickLabelGap(fontSize, strokeWidth){
    const safeFont = Number(fontSize) || BASE_FONT_SIZE_PX;
    return Math.max(2, Math.round(safeFont * 0.2)) + tickCapAllowance(strokeWidth);
  };

  // The standard gap already accommodates a 1 px stroke. Square caps grow
  // by half the extra rendered width, in plot coordinates after scaling.
  function tickCapAllowance(strokeWidth = 1){
    return Math.max(0, strokeWidth - 1) / 2;
  }

  chartStyle.createAxisMetrics = function createAxisMetrics(fontSize, scaleInfo, strokeWidth){
    const safeFont = Number(fontSize) || BASE_FONT_SIZE_PX;
    const hasScaleInfo = !!(scaleInfo && (Number.isFinite(scaleInfo.styleScale) || Number.isFinite(scaleInfo.scale)));
    const resizeScale = hasScaleInfo ? clampScale(resolveStyleScale(scaleInfo)) : 1;
    const baseMetrics = {
      tickLength: DEFAULT_MAJOR_TICK_LENGTH,
      tickLabelGap: chartStyle.resolveTickLabelGap(safeFont),
      axisTitleGap: Math.max(2, Math.round(safeFont * 0.175)),
      outerPadding: Math.max(6, Math.round(safeFont * 0.6)),
      yTitleGap: Math.max(4, Math.round(safeFont * 0.5))
    };
    const scaleMetric = (base, min) => Math.max(min, base * resizeScale);
    const tickLengthRaw = scaleMetric(baseMetrics.tickLength, 1);
    const tickLengthPx = Math.max(1, Math.floor(tickLengthRaw));
    const metrics = hasScaleInfo
      ? {
          tickLength: tickLengthPx,
          tickLabelGap: scaleMetric(baseMetrics.tickLabelGap, 1.5),
          axisTitleGap: scaleMetric(baseMetrics.axisTitleGap, 1.5),
          outerPadding: scaleMetric(baseMetrics.outerPadding, 2),
          yTitleGap: scaleMetric(baseMetrics.yTitleGap, 1.5)
        }
      : baseMetrics;
    metrics.baselineTickLabelGap = metrics.tickLabelGap;
    metrics.tickLabelGap += tickCapAllowance(strokeWidth);
    debugLog('Debug: chartStyle.createAxisMetrics',{
      fontSize:safeFont,
      hasScaleInfo,
      scale: scaleInfo?.styleScale ?? scaleInfo?.scale ?? null,
      resizeScale,
      baseMetrics,
      tickLengthRaw,
      tickLengthPx,
      metrics
    }); // Debug: axis metric computation
    return metrics;
  };

  chartStyle.computeBottomLayout = function computeBottomLayout(options){
    const labels = options?.labels || [];
    const fontSize = options?.fontSize || 12;
    const plotWidth = options?.plotWidth || 0;
    const axisMetrics = options?.axisMetrics || chartStyle.createAxisMetrics(fontSize);
    const tickLength = axisMetrics.tickLength ?? DEFAULT_MAJOR_TICK_LENGTH;
    const tickLabelGap = axisMetrics.tickLabelGap ?? chartStyle.resolveTickLabelGap(fontSize);
    const axisTitleGap = axisMetrics.axisTitleGap ?? Math.max(2, Math.round(fontSize * 0.175));
    const outerPadding = axisMetrics.outerPadding ?? Math.max(6, Math.round(fontSize * 0.6));
    const baseLabelOffset = tickLength + tickLabelGap;
    const customMeasureFontRaw = typeof options?.labelMeasureFont === 'string' ? options.labelMeasureFont.trim() : '';
    const labelMeasureFont = customMeasureFontRaw || chartStyle.makeFont(fontSize);
    const explicitLabelFontSize = Number(options?.labelFontSizePx);
    const tickLabelFontSize = (Number.isFinite(explicitLabelFontSize) && explicitLabelFontSize > 0)
      ? explicitLabelFontSize
      : extractFontSizePxFromFontSpec(labelMeasureFont, fontSize);
    const adjustedLabelOffset = baseLabelOffset + tickLabelFontSize;
    const includeAxisTitleReserve = options?.includeAxisTitleReserve !== false;
    const axisTitleReserve = includeAxisTitleReserve ? axisTitleGap + fontSize : 0;
    const nominalTitleOffset = adjustedLabelOffset + axisTitleReserve;
    const labelReserveMarginRaw = Number(options?.labelReserveMarginPx);
    const labelReserveMarginPx = Number.isFinite(labelReserveMarginRaw) && labelReserveMarginRaw >= 0
      ? labelReserveMarginRaw
      : outerPadding;
    const baseBottom = options?.baseBottom || Math.max(
      nominalTitleOffset + labelReserveMarginPx,
      Math.round(fontSize * BASE_BOTTOM_FACTOR) + tickLabelFontSize + 8
    );
    const widths = labels.map(label => chartStyle.measureText(label || '', labelMeasureFont));
    const maxLabelWidth = widths.length ? Math.max(...widths) : 0;
    const explicitBandWidth = Number(options?.bandWidth);
    const bandWidth = labels.length
      ? (
          Number.isFinite(explicitBandWidth) && explicitBandWidth > 0
            ? explicitBandWidth
            : plotWidth / labels.length
        )
      : plotWidth;
    const maxLabelWidthRatio = labels.length > 1 && Number.isFinite(bandWidth) && bandWidth > 0
      ? (maxLabelWidth / bandWidth)
      : 0;
    let maxAdjacentOverlapRatio = 0;
    if(labels.length > 1 && Number.isFinite(bandWidth) && bandWidth > 0){
      for(let i = 1; i < widths.length; i += 1){
        const leftWidth = Number(widths[i - 1]) || 0;
        const rightWidth = Number(widths[i]) || 0;
        const pairHalfSpan = (leftWidth + rightWidth) / 2;
        const overlapRatio = pairHalfSpan / bandWidth;
        if(overlapRatio > maxAdjacentOverlapRatio){
          maxAdjacentOverlapRatio = overlapRatio;
        }
      }
    }
    const rotationHysteresis = options?.rotationHysteresis && typeof options.rotationHysteresis === 'object'
      ? options.rotationHysteresis
      : null;
    const previousRotate = rotationHysteresis ? (rotationHysteresis.previousRotate === true) : null;
    const baseRotateRatioRaw = Number(options?.rotateRatioThreshold);
    const baseRotateRatio = Number.isFinite(baseRotateRatioRaw) && baseRotateRatioRaw > 0
      ? baseRotateRatioRaw
      : 1.0;
    const enterRatioRaw = Number(rotationHysteresis?.enterRatio);
    const enterRatio = Number.isFinite(enterRatioRaw) && enterRatioRaw > 0
      ? enterRatioRaw
      : baseRotateRatio;
    const exitRatioRaw = Number(rotationHysteresis?.exitRatio);
    const fallbackExitRatio = Math.max(0.1, enterRatio - 0.08);
    let exitRatio = Number.isFinite(exitRatioRaw) && exitRatioRaw > 0
      ? exitRatioRaw
      : fallbackExitRatio;
    if(exitRatio >= enterRatio){
      exitRatio = Math.max(0.1, enterRatio - 0.01);
    }
    // Cartesian transaction users reserve the possible rotated projection from
    // the first render. Rotation may still switch later, but that switch must
    // not make the SVG envelope jump. Legacy callers keep their opt-in policy.
    const preservePlotRail = options?.preservePlotRail === true;
    const reserveRotatedLabelSpace = typeof options?.reserveRotatedLabelSpace === 'boolean'
      ? options.reserveRotatedLabelSpace
      : preservePlotRail;
    const projectedTickLabelReserve = options?.bottomReserveMode === 'projected-tick-label'
      || preservePlotRail;
    const manualLabelRotationAngleDeg = chartStyle.normalizeOptionalXAxisLabelAngle(options?.manualLabelRotationAngleDeg);
    const hasManualLabelRotation = manualLabelRotationAngleDeg !== null;
    const automaticShouldRotateRaw = labels.length > 1 && maxAdjacentOverlapRatio > baseRotateRatio;
    const automaticShouldRotate = labels.length > 1
      ? (
          previousRotate === true
            ? (maxAdjacentOverlapRatio > exitRatio)
            : (maxAdjacentOverlapRatio > enterRatio)
        )
      : false;
    const shouldRotateRaw = hasManualLabelRotation
      ? Math.abs(manualLabelRotationAngleDeg) > 1e-9
      : automaticShouldRotateRaw;
    const shouldRotate = hasManualLabelRotation
      ? Math.abs(manualLabelRotationAngleDeg) > 1e-9
      : automaticShouldRotate;
    const rotationAngleDegRaw = hasManualLabelRotation
      ? manualLabelRotationAngleDeg
      : Number(options?.labelRotationAngleDeg);
    const rotationAngleDeg = Number.isFinite(rotationAngleDegRaw) ? Math.abs(rotationAngleDegRaw) : 45;
    const rotationAngleRad = rotationAngleDeg * Math.PI / 180;
    const projectedRotatedLabelHeight = Math.ceil(
      Math.abs(Math.sin(rotationAngleRad)) * maxLabelWidth
      + Math.abs(Math.cos(rotationAngleRad)) * tickLabelFontSize
    );
    const rotatedLabelHorizontalProjections = widths.map(width => Math.ceil(
      Math.abs(Math.cos(rotationAngleRad)) * width
      + Math.abs(Math.sin(rotationAngleRad)) * tickLabelFontSize
    ));
    const rotatedExtra = projectedTickLabelReserve
      ? Math.max(0, projectedRotatedLabelHeight - tickLabelFontSize)
      : Math.min(220, Math.max(tickLabelFontSize * 1.8, Math.ceil(Math.SQRT1_2 * maxLabelWidth) + tickLabelFontSize));
    const rotationOpticalPaddingPx = chartStyle.resolveXAxisRotationOpticalPadding({
      angleDeg: rotationAngleDeg,
      fontSize: tickLabelFontSize,
      tickLabelGap
    });
    const rotatedReserveExtra = rotatedExtra + rotationOpticalPaddingPx;
    const activeExtra = shouldRotate ? rotatedReserveExtra : 0;
    // A manual angle disables collision-based rotation, so reserve exactly the
    // selected projection (including zero). Automatic mode keeps its proactive
    // 45-degree reserve to avoid a viewport jump when labels start colliding.
    const reservedExtra = hasManualLabelRotation
      ? activeExtra
      : ((shouldRotate || reserveRotatedLabelSpace) ? rotatedReserveExtra : 0);
    const requiredBottom = preservePlotRail
      // baseBottom is the complete nominal tick/title rail. Keep the entire
      // possible rotation displacement outside that rail so pre-existing slack
      // cannot consume the proactive reserve and make the envelope jump later.
      ? baseBottom + reservedExtra
      : (
          projectedTickLabelReserve
            ? Math.max(baseBottom, adjustedLabelOffset + axisTitleReserve + labelReserveMarginPx + reservedExtra)
            : Math.max(baseBottom, nominalTitleOffset + outerPadding + reservedExtra)
        );
    // Cartesian transaction users keep the nominal plot rail fixed and render
    // the measured excess outside the canonical user frame. Legacy/excluded
    // layouts retain the historical content-dependent bottom margin.
    const bottom = preservePlotRail ? baseBottom : requiredBottom;
    // Keep the title at its normal position until labels actually rotate. The
    // proactive reserve is an outward envelope allowance, not an active gap.
    // Place the text baseline after the full title rail. Subtracting a font
    // inset here made the visible gap smaller than axisTitleGap, so a title
    // moved closer to its ticks when the axis changed orientation.
    const titleOffset = preservePlotRail
      ? adjustedLabelOffset + activeExtra + axisTitleReserve
      : nominalTitleOffset;
    debugLog('Debug: chartStyle.computeBottomLayout', {
      labelCount: labels.length,
      fontSize,
      plotWidth,
      shouldRotate,
      shouldRotateRaw,
      hasManualLabelRotation,
      manualLabelRotationAngleDeg,
      maxLabelWidthRatio,
      maxAdjacentOverlapRatio,
      previousRotate,
      enterRatio,
      exitRatio,
      reserveRotatedLabelSpace,
      projectedTickLabelReserve,
      includeAxisTitleReserve,
      labelMeasureFont,
      tickLabelFontSize,
      labelReserveMarginPx,
      activeExtra,
      reservedExtra,
      rotatedExtra,
      rotationOpticalPaddingPx,
      projectedRotatedLabelHeight,
      rotatedLabelHorizontalProjections,
      bottom,
      requiredBottom,
      preservePlotRail,
      labelOffset: adjustedLabelOffset,
      titleOffset,
      tickLength
    }); // Debug: bottom layout computation
    return {bottom, requiredBottom, contentReserveBottom: Math.max(0, requiredBottom - baseBottom), shouldRotate, shouldRotateRaw, hasManualLabelRotation, manualLabelRotationAngleDeg, labelRotationAngleDeg: hasManualLabelRotation ? manualLabelRotationAngleDeg : -rotationAngleDeg, widths, bandWidth, maxLabelWidth, maxLabelWidthRatio, maxAdjacentOverlapRatio, projectedRotatedLabelHeight, rotatedExtra, rotationOpticalPaddingPx, activeExtra, reservedExtra, rotatedLabelHorizontalProjections, labelOffset: adjustedLabelOffset, titleOffset, nominalTitleOffset, tickLength, tickLabelGap, axisTitleGap, outerPadding, labelMeasureFont, tickLabelFontSize};
  };

  chartStyle.resolveRotatedXAxisEndpointInsets = function resolveRotatedXAxisEndpointInsets(bottomLayout, margins = {}){
    if(bottomLayout?.shouldRotate !== true){
      return { left: 0, right: 0 };
    }
    const angle = Number(bottomLayout?.labelRotationAngleDeg);
    if(!Number.isFinite(angle) || Math.abs(angle) <= 1e-9){
      return { left: 0, right: 0 };
    }
    const projections = Array.isArray(bottomLayout?.rotatedLabelHorizontalProjections)
      ? bottomLayout.rotatedLabelHorizontalProjections
      : [];
    const outerPadding = Math.max(0, Number(bottomLayout?.outerPadding) || 0);
    const endpointOffset = Math.max(0, (Number(bottomLayout?.bandWidth) || 0) / 2);
    const computeInset = (projection, margin) => {
      const safeProjection = Number(projection);
      if(!Number.isFinite(safeProjection) || safeProjection <= 0){
        return 0;
      }
      const safeMargin = Math.max(0, Number(margin) || 0);
      const requiredInset = safeProjection + outerPadding - safeMargin - endpointOffset;
      return requiredInset > 0 ? Math.ceil(requiredInset) + 4 : 0;
    };
    return angle < 0
      ? { left: computeInset(projections[0], margins.left), right: 0 }
      : { left: 0, right: computeInset(projections[projections.length - 1], margins.right) };
  };

  chartStyle.resolveRotatedXAxisLeadingInset = function resolveRotatedXAxisLeadingInset(bottomLayout, marginLeft){
    return chartStyle.resolveRotatedXAxisEndpointInsets(bottomLayout, { left: marginLeft }).left;
  };
  function computeRotatedBBoxTop(box, pivotX, pivotY, angleDeg){
    if(!box || !Number.isFinite(box.x) || !Number.isFinite(box.y)
      || !Number.isFinite(box.width) || !Number.isFinite(box.height)
      || !Number.isFinite(pivotX) || !Number.isFinite(pivotY)){
      return null;
    }
    const radians = Number(angleDeg) * Math.PI / 180;
    const sine = Math.sin(radians);
    const cosine = Math.cos(radians);
    const xs = [box.x, box.x + box.width];
    const ys = [box.y, box.y + box.height];
    let rotatedTop = Infinity;
    xs.forEach(boxX => {
      ys.forEach(boxY => {
        const transformedY = pivotY
          + ((boxX - pivotX) * sine)
          + ((boxY - pivotY) * cosine);
        rotatedTop = Math.min(rotatedTop, transformedY);
      });
    });
    return Number.isFinite(rotatedTop) ? rotatedTop : null;
  }

  chartStyle.applyLabelOrientation = function applyLabelOrientation(nodes, options){
    const list = Array.from(nodes || []);
    if(!list.length){
      debugLog('Debug: chartStyle.applyLabelOrientation skipped (no labels)');
      return false;
    }
    const angle = options?.angle ?? -45;
    const anchor = options?.anchor ?? 'end';
    const dy = options?.dy ?? '0.35em';
    const preserveOpticalGap = options?.preserveOpticalGap !== false;
    const opticalPaddingPx = Math.max(0, Number(options?.opticalPaddingPx) || 0);
    const force = options?.force ?? false;
    const disableAuto = options?.disableAuto === true;
    let rotate = !!force;
    if(!rotate && !disableAuto){
      for(let i=1;i<list.length;i+=1){
        const prev = list[i-1];
        const curr = list[i];
        if(prev?.getBBox && curr?.getBBox){
          const prevBox = prev.getBBox();
          const currBox = curr.getBBox();
          if(prevBox.x + prevBox.width > currBox.x){
            rotate = true;
            break;
          }
        }
      }
    }
    if(rotate){
      list.forEach(node => {
        if(!node) return;
        const x = node.getAttribute('x');
        const y = node.getAttribute('y');
        if(x==null || y==null) return;
        const pivotX = Number(x);
        const pivotY = Number(y);
        node.setAttribute('text-anchor', anchor);
        if(dy !== null){
          node.setAttribute('dy', dy);
        }
        let verticalShift = 0;
        if(preserveOpticalGap && Number.isFinite(pivotX) && Number.isFinite(pivotY)
          && typeof node.getBBox === 'function'){
          try{
            // Measure the canonical unrotated label *after* applying the desired
            // anchor/baseline. Rotation is then corrected relative to that exact
            // geometry, so callers do not depend on whatever transient text
            // attributes happened to exist before this helper ran.
            const unrotatedBox = node.getBBox();
            const targetTop = unrotatedBox && Number.isFinite(unrotatedBox.y)
              && Number.isFinite(unrotatedBox.height) && unrotatedBox.height > 0
              ? unrotatedBox.y
              : null;
            const rotatedTop = targetTop !== null
              ? computeRotatedBBoxTop(unrotatedBox, pivotX, pivotY, angle)
              : null;
            if(rotatedTop !== null){
              // First neutralize the geometric displacement introduced by the
              // rotation, then add the shared angle-aware optical clearance.
              // This keeps the label visually separated from the tick without
              // restoring the excessive baseline-driven gap of the old logic.
              verticalShift = (targetTop + opticalPaddingPx) - rotatedTop;
            }
          }catch(_err){
            verticalShift = 0;
          }
        }
        const roundedShift = Number.isFinite(verticalShift)
          ? Number(verticalShift.toFixed(4))
          : 0;
        const rotation = `rotate(${angle} ${x} ${y})`;
        node.setAttribute(
          'transform',
          Math.abs(roundedShift) > 1e-4
            ? `translate(0 ${roundedShift}) ${rotation}`
            : rotation
        );
      });
    }else if(disableAuto){
      // An explicit zero-degree setting is a real manual orientation, not Auto.
      // Normalize reused tick nodes as well as newly rendered ones so a previous
      // rotation cannot survive merely because the renderer retained the node.
      list.forEach(node => {
        if(!node) return;
        node.setAttribute('text-anchor', anchor);
        if(dy !== null){
          node.setAttribute('dy', dy);
        }
        node.removeAttribute('transform');
      });
    }
    debugLog('Debug: chartStyle.applyLabelOrientation result', {count: list.length, rotated: rotate, angle, disableAuto, opticalPaddingPx}); // Debug: label orientation summary
    return rotate;
  };

  function axisTicksDebug(label, payload){
    try{
      if(typeof Shared.isDebugEnabled === 'function' && !Shared.isDebugEnabled()){
        return;
      }
    }catch(err){
      // Ignore debug toggle lookup failures and log by default
    }
    debugLog(label, payload);
  }

  function normalizePrecision(value){
    if(!Number.isFinite(value)){
      return value;
    }
    return Number.parseFloat(value.toPrecision(12));
  }

  function clampTickTarget(value){
    if(!Number.isFinite(value)){
      return 6;
    }
    const rounded = Math.round(value);
    return Math.max(5, Math.min(8, rounded));
  }

  function selectTickStep(span, targetCount, manualSpan){
    const safeSpan = Number.isFinite(span) && span > 0 ? span : 1;
    const safeTarget = Number.isFinite(targetCount) && targetCount > 1 ? targetCount : 6;
    const approxStep = safeSpan / Math.max(safeTarget - 1, 1);
    let baseExp = Math.floor(Math.log10(Math.abs(approxStep)));
    if(!Number.isFinite(baseExp)){
      baseExp = 0;
    }
    const multipliers = [1, 2, 2.5, 5, 10];
    let best = null;
    const manualSpanFinite = Number.isFinite(manualSpan) && manualSpan > 0;
    for(let exp = baseExp - 1; exp <= baseExp + 1; exp += 1){
      const pow = Math.pow(10, exp);
      for(let i = 0; i < multipliers.length; i += 1){
        const step = multipliers[i] * pow;
        if(!Number.isFinite(step) || step <= 0){
          continue;
        }
        const tickEstimate = Math.ceil(safeSpan / step) + 1;
        const tickCount = Math.max(2, tickEstimate);
        const diffScore = Math.abs(tickCount - safeTarget);
        const rangePenalty = (tickCount < 5 || tickCount > 8) ? 2 : 0;
        let manualPenalty = 0;
        if(manualSpanFinite){
          const multiples = manualSpan / step;
          const nearest = Math.round(multiples);
          manualPenalty = Math.min(Math.abs(multiples - nearest), 0.5);
        }
        const score = diffScore + rangePenalty + manualPenalty;
        if(!best || score < best.score - 1e-9 || (Math.abs(score - best.score) <= 1e-9 && step < best.step)){
          best = { step, score };
        }
      }
    }
    if(best){
      return best.step;
    }
    const fallbackStep = multipliers[0] * Math.pow(10, baseExp);
    return Number.isFinite(fallbackStep) && fallbackStep > 0 ? fallbackStep : 1;
  }

  function buildAnchoredMajorTicks(min, max, step, origin){
    if(![min, max, step, origin].every(Number.isFinite) || step <= 0 || min > max) return [];
    // Work in lattice indices. An absolute data-space tolerance can be
    // larger than the interval itself on small scientific scales.
    const first = Math.ceil((min - origin) / step - 1e-9);
    const last = Math.floor((max - origin) / step + 1e-9);
    if(!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return [];
    const ticks = [];
    for(let index = first; index <= last && ticks.length < 8192; index += 1){
      ticks.push(normalizePrecision(origin + index * step));
    }
    return ticks;
  }

  // Resolve alignment after the frame and spacing have been selected.
  // An explicit numeric anchor takes precedence over the dormant automatic
  // preference. Absence preserves the historical component alignment.
  chartStyle.normalizeTickOriginPolicy = value => ['zero','frame'].includes(value) ? value : null;
  chartStyle.readTickOriginPolicy = function(settings,axis,nested=false){
    const key='tickOriginPolicy'+axis.toUpperCase();
    return chartStyle.normalizeTickOriginPolicy(nested ? settings?.tickOriginPolicy?.[axis]
      : Object.hasOwn(settings||{},key) ? settings[key] : settings?.[axis]?.tickOriginPolicy);
  };
  chartStyle.serializeTickOriginPolicy = function(settings,nested=false){
    const entries=['x','y'].flatMap(axis=>{
      const value=chartStyle.normalizeTickOriginPolicy(settings?.[axis]?.tickOriginPolicy);
      return value===null ? [] : [[nested?axis:'tickOriginPolicy'+axis.toUpperCase(),value]];
    });
    return nested&&entries.length ? {tickOriginPolicy:Object.fromEntries(entries)} : Object.fromEntries(entries);
  };
  function resolveMajorTickOrigin(scale,settings,logarithmic=false){
    if(logarithmic) return null;
    if(Number.isFinite(settings?.tickStart)) return settings.tickStart;
    const policy=chartStyle.normalizeTickOriginPolicy(settings?.tickOriginPolicy);
    return policy==='zero' ? 0 : policy==='frame' ? scale.min : null;
  }
  function applyMajorTickOrigin(scale,settings,logarithmic=false){
    const origin=resolveMajorTickOrigin(scale,settings,logarithmic);
    if(!logarithmic && !Number.isFinite(settings?.tickStart) && origin!==null){
      scale.ticks=buildAnchoredMajorTicks(scale.min,scale.max,scale.step,origin);
      scale.majorOrigin=origin;
    }
    return scale;
  }

  function resolveAutoRangeScale(normalizedAutoRangeHint, extentMin, extentMax,
    { manualMin, manualMax, fixedStep, tickStart, targetTickCount, getAutomaticScale } = {}){
    const lowerManual = Number.isFinite(manualMin);
    const upperManual = Number.isFinite(manualMax);
    const lowerHinted = !lowerManual && Number.isFinite(normalizedAutoRangeHint?.min);
    const upperHinted = !upperManual && Number.isFinite(normalizedAutoRangeHint?.max);
    const spacingOnly = isSpacingOnlyAutoRangeHint(normalizedAutoRangeHint);
    // A saved spacing-only hint is valid only for a fully manual frame.
    // Neither data coverage nor automatic rounding may move that frame.
    if((spacingOnly && lowerManual && upperManual)
      || ((lowerHinted || upperHinted)
        && Number.isFinite(extentMin) && Number.isFinite(extentMax))){
      // A cleared endpoint has no saved geometry. Resolve that side using
      // the ordinary automatic scale; never resurrect its previous hint.
      const needsAutomatic = (!lowerManual && !lowerHinted) || (!upperManual && !upperHinted);
      const automatic = needsAutomatic ? getAutomaticScale?.() : null;
      const preferredMin = lowerManual ? manualMin : lowerHinted ? normalizedAutoRangeHint.min : automatic?.min;
      const preferredMax = upperManual ? manualMax : upperHinted ? normalizedAutoRangeHint.max : automatic?.max;
      // Only automatic endpoints are constrained by the observed extent.
      // The opposite manual endpoint may deliberately crop observations.
      const rangeSpan = preferredMax - preferredMin;
      const rangeTolerance = Math.max(Math.abs(rangeSpan) * 1e-10, 1e-10);
      const coversData = Number.isFinite(preferredMin) && Number.isFinite(preferredMax) && rangeSpan > 0
        && (lowerManual || preferredMin <= extentMin + rangeTolerance)
        && (upperManual || preferredMax >= extentMax - rangeTolerance);
      if(coversData){
        const preferredStep = Number.isFinite(fixedStep) && fixedStep > 0
          ? fixedStep
          : (Number.isFinite(normalizedAutoRangeHint.tickInterval) && normalizedAutoRangeHint.tickInterval > 0
            ? normalizedAutoRangeHint.tickInterval
            : selectTickStep(rangeSpan, clampTickTarget(targetTickCount), NaN));
        const preferredTickStart = Number.isFinite(tickStart)
          ? tickStart
          : (Number.isFinite(normalizedAutoRangeHint.tickStart) ? normalizedAutoRangeHint.tickStart : preferredMin);
        const preferredTicks = buildAnchoredMajorTicks(preferredMin, preferredMax, preferredStep, preferredTickStart);
        const explicitOrigin = Number.isFinite(tickStart);
        if(preferredTicks.length < 8192 && (!spacingOnly || explicitOrigin || preferredTicks.length > 0)){
          if(!preferredTicks.length && !explicitOrigin){
            preferredTicks.push(normalizePrecision(preferredMin));
          }
          axisTicksDebug('Debug: chartStyle.axisTicks imported automatic range applied', {
            min: preferredMin,
            max: preferredMax,
            step: preferredStep,
            tickCount: preferredTicks.length
          });
          return {
            min: preferredMin,
            max: preferredMax,
            ticks: preferredTicks,
            step: preferredStep,
            ...(spacingOnly ? { savedSpacingApplied: true } : {})
          };
        }
      }
    }
    return null;
  }

  function buildAxisScale(options){
    const {
      dataMin,
      dataMax,
      autoRangeDataMin,
      autoRangeDataMax,
      manualMin,
      manualMax,
      targetTickCount,
      fixedStep,
      tickStart,
      autoRangeHint
    } = options || {};
    const manualMinFinite = Number.isFinite(manualMin);
    const manualMaxFinite = Number.isFinite(manualMax);
    let normalizedManualMin = manualMinFinite ? manualMin : NaN;
    let normalizedManualMax = manualMaxFinite ? manualMax : NaN;
    if(manualMinFinite && manualMaxFinite && normalizedManualMax < normalizedManualMin){
      const swap = normalizedManualMin;
      normalizedManualMin = normalizedManualMax;
      normalizedManualMax = swap;
    }
    const dataMinFinite = Number.isFinite(dataMin);
    const dataMaxFinite = Number.isFinite(dataMax);
    let normalizedDataMin = dataMinFinite ? dataMin : NaN;
    let normalizedDataMax = dataMaxFinite ? dataMax : NaN;
    if(dataMinFinite && dataMaxFinite && normalizedDataMax < normalizedDataMin){
      const swap = normalizedDataMin;
      normalizedDataMin = normalizedDataMax;
      normalizedDataMax = swap;
    }
    const normalizedAutoRangeHint = normalizeAxisAutoRangeHint(autoRangeHint);
    const extentMinValue = Number.isFinite(autoRangeDataMin) ? autoRangeDataMin : normalizedDataMin;
    const extentMaxValue = Number.isFinite(autoRangeDataMax) ? autoRangeDataMax : normalizedDataMax;
    const extentMin = Number.isFinite(extentMinValue) && Number.isFinite(extentMaxValue)
      ? Math.min(extentMinValue, extentMaxValue)
      : NaN;
    const extentMax = Number.isFinite(extentMinValue) && Number.isFinite(extentMaxValue)
      ? Math.max(extentMinValue, extentMaxValue)
      : NaN;
    const preferredScale = resolveAutoRangeScale(normalizedAutoRangeHint, extentMin, extentMax, {
      manualMin: normalizedManualMin, manualMax: normalizedManualMax, fixedStep, tickStart, targetTickCount,
      getAutomaticScale: () => buildAxisScale({ ...options, autoRangeHint: null })
    });
    if(preferredScale) return preferredScale;
    const baseLowerCandidates = [];
    const baseUpperCandidates = [];
    if(Number.isFinite(normalizedDataMin)){ baseLowerCandidates.push(normalizedDataMin); }
    if(Number.isFinite(normalizedDataMax)){ baseUpperCandidates.push(normalizedDataMax); }
    if(manualMinFinite){ baseLowerCandidates.push(normalizedManualMin); }
    if(manualMaxFinite){ baseUpperCandidates.push(normalizedManualMax); }
    let baseLower = baseLowerCandidates.length ? Math.min(...baseLowerCandidates) : 0;
    let baseUpper = baseUpperCandidates.length ? Math.max(...baseUpperCandidates) : (baseLower + 1);
    if(!Number.isFinite(baseUpper) || baseUpper <= baseLower){
      const offset = Math.max(Math.abs(baseLower), 1);
      baseUpper = baseLower + offset;
    }
    const requiredLower = manualMinFinite ? normalizedManualMin : baseLower;
    const requiredUpper = manualMaxFinite ? normalizedManualMax : baseUpper;
    const spanCandidates = [];
    if(Number.isFinite(normalizedDataMin) && Number.isFinite(normalizedDataMax)){
      spanCandidates.push(Math.abs(normalizedDataMax - normalizedDataMin));
    }
    spanCandidates.push(Math.abs(requiredUpper - requiredLower));
    const spanValues = spanCandidates.filter(v => Number.isFinite(v) && v > 0);
    const manualSpan = manualMinFinite && manualMaxFinite
      ? Math.abs(normalizedManualMax - normalizedManualMin)
      : NaN;
    // Both endpoints own the entire drawn frame. Observations clipped by
    // those endpoints must not determine its automatic tick density.
    const span = Number.isFinite(manualSpan) && manualSpan > 0
      ? manualSpan
      : spanValues.length ? Math.max(...spanValues) : 1;
    if(!spanValues.length){
      axisTicksDebug('Debug: chartStyle.axisTicks span fallback',{
        dataMin,
        dataMax,
        manualMin: manualMinFinite ? normalizedManualMin : null,
        manualMax: manualMaxFinite ? normalizedManualMax : null,
        requiredLower,
        requiredUpper
      });
    }
    const step = Number.isFinite(fixedStep) && fixedStep > 0
      ? fixedStep
      : selectTickStep(span, clampTickTarget(targetTickCount), manualSpan);
    const tolerance = Math.abs(step) * 1e-9;
    const ticks = [];
    const maxGuard = 8192;
    if(manualMinFinite){
      let current = normalizedManualMin;
      let guard = 0;
      while(current <= requiredUpper + tolerance && guard < maxGuard){
        ticks.push(normalizePrecision(current));
        current += step;
        guard += 1;
      }
      if(ticks.length && !manualMaxFinite){
        const last = ticks[ticks.length - 1];
        if(last < requiredUpper - tolerance){
          ticks.push(normalizePrecision(last + step));
        }
      }
      if(manualMaxFinite && ticks.length){
        const lastIdx = ticks.length - 1;
        if(Math.abs(ticks[lastIdx] - normalizedManualMax) <= tolerance){
          ticks[lastIdx] = normalizePrecision(normalizedManualMax);
        }
      }
    }else if(manualMaxFinite){
      let current = normalizedManualMax;
      let guard = 0;
      while(current >= requiredLower - tolerance && guard < maxGuard){
        ticks.unshift(normalizePrecision(current));
        current -= step;
        guard += 1;
      }
      if(ticks.length){
        if(ticks[0] > requiredLower + tolerance){
          ticks.unshift(normalizePrecision(ticks[0] - step));
        }
        const lastIdx = ticks.length - 1;
        ticks[lastIdx] = normalizePrecision(normalizedManualMax);
      }
    }else{
      const baseStartReference = Number.isFinite(normalizedDataMin) ? normalizedDataMin : requiredLower;
      let start = Math.floor(baseStartReference / step) * step;
      if(!Number.isFinite(start)){
        start = baseStartReference;
      }
      let current = start;
      let guard = 0;
      while(current <= requiredUpper + tolerance && guard < maxGuard){
        ticks.push(normalizePrecision(current));
        current += step;
        guard += 1;
      }
      if(ticks.length){
        const last = ticks[ticks.length - 1];
        if(last < requiredUpper - tolerance){
          ticks.push(normalizePrecision(last + step));
        }
        if(ticks[0] > requiredLower + tolerance){
          ticks.unshift(normalizePrecision(ticks[0] - step));
        }
      }
    }
    if(!ticks.length){
      ticks.push(normalizePrecision(requiredLower));
    }
    ticks.sort((a, b) => a - b);
    if(manualMinFinite){
      ticks[0] = normalizePrecision(normalizedManualMin);
    }else if(ticks[0] > requiredLower + tolerance){
      ticks.unshift(normalizePrecision(ticks[0] - step));
    }
    const lastTick = ticks[ticks.length - 1];
    if(manualMaxFinite){
      if(Math.abs(lastTick - normalizedManualMax) <= tolerance){
        ticks[ticks.length - 1] = normalizePrecision(normalizedManualMax);
      }
    }else if(lastTick < requiredUpper - tolerance){
      ticks.push(normalizePrecision(lastTick + step));
    }
    ticks.sort((a, b) => a - b);
    const generatedTicks = ticks.filter(Number.isFinite);
    // A manual bound is the axis frame and ticks are decoration drawn inside it.
    // Ends left on automatic keep their tick-aligned rounding, so only those fall
    // back to the outermost generated tick.
    const finalMin = manualMinFinite
      ? normalizePrecision(normalizedManualMin)
      : (generatedTicks.length ? normalizePrecision(generatedTicks[0]) : requiredLower);
    const finalMax = manualMaxFinite
      ? normalizePrecision(normalizedManualMax)
      : (generatedTicks.length ? normalizePrecision(generatedTicks[generatedTicks.length - 1]) : requiredUpper);
    // An explicit origin also anchors an entirely automatic frame. Keep
    // the previously computed extent and interval; origin is decoration,
    // not another bound or spacing setting.
    const cleanTicks = (Number.isFinite(tickStart)
      ? buildAnchoredMajorTicks(finalMin, finalMax, step, tickStart) : generatedTicks)
      .filter(v => v >= finalMin - tolerance && v <= finalMax + tolerance)
      .map(normalizePrecision);
    if(!cleanTicks.length && !Number.isFinite(tickStart)){
      cleanTicks.push(finalMin);
    }else if(cleanTicks.length === 1 && !Number.isFinite(tickStart)){
      // Keep a two-tick scale when the frame has room, but never pad a manual
      // frame that is narrower than one tick interval.
      const paddedTick = normalizePrecision(cleanTicks[0] + step);
      if(paddedTick <= finalMax + tolerance){
        cleanTicks.push(paddedTick);
      }
    }
    axisTicksDebug('Debug: chartStyle.axisTicks scale computed',{
      dataMin,
      dataMax,
      manualMin: manualMinFinite ? normalizedManualMin : null,
      manualMax: manualMaxFinite ? normalizedManualMax : null,
      step,
      tickCount: cleanTicks.length,
      min: finalMin,
      max: finalMax
    });
    return {
      min: finalMin,
      max: finalMax,
      ticks: cleanTicks,
      step
    };
  }

  // A Cartesian axis spine spans the scale frame, never the outermost generated
  // tick: a manual bound can sit beyond the last tick and must still be drawn to
  // the requested value. Ticks stay decoration inside the frame.
  function resolveAxisFrameSpan(scale, project){
    const min = Number(scale?.min);
    const max = Number(scale?.max);
    if(typeof project !== 'function' || !Number.isFinite(min) || !Number.isFinite(max)){
      return null;
    }
    const start = project(min);
    const end = project(max);
    if(!Number.isFinite(start) || !Number.isFinite(end)){
      return null;
    }
    return { start: Math.min(start, end), end: Math.max(start, end) };
  }

  function normalizeAxisAutoRangeHint(value){
    if(!value || typeof value !== 'object'){
      return null;
    }
    // Explicit null retires one endpoint. Missing/malformed bounds are not
    // valid evidence, and null must never be coerced to numeric zero.
    const min = value.min === null ? null : value.min === '' ? NaN : Number(value.min);
    const max = value.max === null ? null : value.max === '' ? NaN : Number(value.max);
    if((min !== null && !Number.isFinite(min)) || (max !== null && !Number.isFinite(max))
      || (min !== null && max !== null && min >= max)){
      return null;
    }
    const tickInterval = value.tickInterval == null || value.tickInterval === ''
      ? NaN : Number(value.tickInterval);
    const tickStart = value.tickStart == null || value.tickStart === ''
      ? NaN : Number(value.tickStart);
    const normalized = {
      min,
      max,
      ...([0, 2, 10].includes(value.logBase) ? { logBase: value.logBase } : {}),
      tickInterval: Number.isFinite(tickInterval) && tickInterval > 0 ? tickInterval : null,
      tickStart: Number.isFinite(tickStart) ? tickStart : null
    };
    if(min === null && max === null && !isSpacingOnlyAutoRangeHint(normalized)){
      return null;
    }
    return normalized;
  }

  // The explicitly linear spacing-only profile is distinct from historical
  // range hints. A boundless malformed legacy or logarithmic hint is rejected.
  function isSpacingOnlyAutoRangeHint(hint){
    return hint?.min === null && hint.max === null && hint.logBase === 0
      && Number.isFinite(hint.tickInterval) && hint.tickInterval > 0;
  }

  // Source edits own the retirement of observed automatic ranges. A complete
  // numeric Y-only edit in ordinary independent-X XY data cannot change the
  // X support; changes in cell presence, X, or coupled domains can. Keep the
  // retirement in the existing source-policy history, never in afterChange.
  function planXYSourceRangeDefaults(payload, previousData, independentX){
    const config = payload?.config;
    const axis = config?.axis;
    if(!axis || config.inputData || (!axis.autoRangeHintX && !axis.autoRangeHintY)
      || !Array.isArray(previousData) || !Array.isArray(payload.data)) return null;
    const next = payload.data;
    const numeric = value => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '')
      && Number.isFinite(Number(value));
    let changed = false;
    let stableX = independentX && !config.logX && !config.logY && !config.xColumnFormat
      && !config.equalScaleAxes && !config.axesVarianceScaled && previousData.length === next.length;
    for(let r=1;r<Math.max(previousData.length,next.length);r++){
      const before = previousData[r] || [], after = next[r] || [];
      if(before.length !== after.length) stableX = false;
      for(let c=0;c<Math.max(before.length,after.length);c++){
        const a = before[c], b = after[c];
        if(Object.is(a,b)) continue;
        changed = true;
        if(c === 0 || !numeric(a) || !numeric(b)) stableX = false;
      }
    }
    if(!changed) return null;
    const before = { axis:{} }, after = { axis:{} };
    for(const key of stableX ? ['autoRangeHintY'] : ['autoRangeHintX','autoRangeHintY']){
      if(axis[key]){
        before.axis[key] = axis[key];
        after.axis[key] = null;
      }
    }
    return Object.keys(before.axis).length ? {before,after} : null;
  }

  function matchesXYSourceRangeDefaults(config, expected){
    const current = config?.axis || {};
    return Object.keys(expected.axis || {}).every(key =>
      JSON.stringify(current[key]) === JSON.stringify(expected.axis[key]));
  }

  function projectXYSourceRangeDefaults(settings, config){
    return { ...settings, x:{...settings.x,autoRangeHint:normalizeAxisAutoRangeHint(config.axis.autoRangeHintX)},
      y:{...settings.y,autoRangeHint:normalizeAxisAutoRangeHint(config.axis.autoRangeHintY)} };
  }

  function invalidateAutoRangeHintEndpoint(hint, endpoint){
    if(endpoint !== 'min' && endpoint !== 'max') throw new TypeError('Invalid axis endpoint');
    const normalized = normalizeAxisAutoRangeHint(hint);
    if(!normalized) return null;
    const next = { ...normalized, [endpoint]: null };
    // Editing the last saved bound, or either bound of a spacing-only
    // frame, invalidates the old frame's automatic spacing observation.
    return next.min === null && next.max === null ? null : normalizeAxisAutoRangeHint(next);
  }

  function applyLogTicks(scale, options){
    if(!scale || typeof scale !== 'object'){
      return false;
    }
    const manualMin = Number.isFinite(options?.manualMin) ? options.manualMin : null;
    const manualMax = Number.isFinite(options?.manualMax) ? options.manualMax : null;
    const fallbackMin = Number.isFinite(options?.fallbackMin) ? options.fallbackMin : null;
    const fallbackMax = Number.isFinite(options?.fallbackMax) ? options.fallbackMax : null;
    // Saved automatic endpoints are hints, not fallback data extrema.
    const rawHint = normalizeAxisAutoRangeHint(options?.autoRangeHint);
    const transform = options?.transformAutoRangeValue;
    if(rawHint && !isSpacingOnlyAutoRangeHint(rawHint)
      && typeof transform === 'function' && (manualMin === null || manualMax === null)
      && Number.isFinite(fallbackMin) && Number.isFinite(fallbackMax)){
      const min = rawHint.min === null ? null : transform(rawHint.min);
      const max = rawHint.max === null ? null : transform(rawHint.max);
      if((rawHint.min === null || Number.isFinite(min)) && (rawHint.max === null || Number.isFinite(max))){
        const hint = normalizeAxisAutoRangeHint({
          min, max, tickInterval: rawHint.tickInterval ?? 1,
          tickStart: rawHint.tickStart == null ? null : transform(rawHint.tickStart)
        });
        const preferredScale = resolveAutoRangeScale(hint,
          Math.min(fallbackMin, fallbackMax), Math.max(fallbackMin, fallbackMax), {
            manualMin, manualMax,
            // Preserve the established fully automatic log-hint tick contract.
            // In a mixed range the explicitly supplied tick controls win.
            ...((manualMin !== null || manualMax !== null || min === null || max === null) ? {
              fixedStep: options.tickInterval, tickStart: options.tickStart
            } : {}),
            getAutomaticScale: () => {
              const automatic = { ...scale };
              return applyLogTicks(automatic, { ...options, autoRangeHint: null }) ? automatic : null;
            }
          });
        if(preferredScale){
          Object.assign(scale, preferredScale);
          return true;
        }
      }
    }
    const intervalCandidate = Number(options?.tickInterval);
    const tickInterval = Number.isFinite(intervalCandidate) && intervalCandidate > 0 ? intervalCandidate : 1;
    const tickStartCandidate = Number(options?.tickStart);
    const tickStart = Number.isFinite(tickStartCandidate) ? tickStartCandidate : 0;
    let resolvedMin = Number.isFinite(scale.min) ? scale.min : fallbackMin;
    let resolvedMax = Number.isFinite(scale.max) ? scale.max : fallbackMax;
    const autoRangeSource = { min: 'scale', max: 'scale' };
    if(manualMin === null && Number.isFinite(fallbackMin)){
      resolvedMin = fallbackMin;
      autoRangeSource.min = 'fallback';
    }
    if(manualMax === null && Number.isFinite(fallbackMax)){
      resolvedMax = fallbackMax;
      autoRangeSource.max = 'fallback';
    }
    if((autoRangeSource.min !== 'scale' || autoRangeSource.max !== 'scale') && (fallbackMin !== null || fallbackMax !== null)){
      axisTicksDebug('Debug: chartStyle.axisTicks log range source',{
        resolvedMin,
        resolvedMax,
        fallbackMin,
        fallbackMax,
        scaleMin: Number.isFinite(scale.min) ? scale.min : null,
        scaleMax: Number.isFinite(scale.max) ? scale.max : null,
        manualMinApplied: manualMin !== null,
        manualMaxApplied: manualMax !== null,
        source: autoRangeSource
      });
    }
    if(!Number.isFinite(resolvedMin) || !Number.isFinite(resolvedMax) || resolvedMin >= resolvedMax){
      return false;
    }
    const epsilon = Math.max(1e-9, Math.abs(resolvedMax - resolvedMin) * 1e-6);
    if(manualMin === null){
      const alignedMin = tickStart + Math.floor((resolvedMin - tickStart - epsilon) / tickInterval) * tickInterval;
      if(Number.isFinite(alignedMin)){
        scale.min = alignedMin;
        resolvedMin = alignedMin;
      }
    }else{
      scale.min = manualMin;
      resolvedMin = manualMin;
    }
    if(Object.is(scale.min, -0)){
      scale.min = 0;
      resolvedMin = 0;
    }
    if(manualMax === null){
      const alignedMax = tickStart + Math.ceil((resolvedMax - tickStart + epsilon) / tickInterval) * tickInterval;
      if(Number.isFinite(alignedMax)){
        scale.max = alignedMax;
        resolvedMax = alignedMax;
      }
    }else{
      scale.max = manualMax;
      resolvedMax = manualMax;
    }
    if(Object.is(scale.max, -0)){
      scale.max = 0;
      resolvedMax = 0;
    }
    if(!Number.isFinite(resolvedMin) || !Number.isFinite(resolvedMax) || resolvedMin >= resolvedMax){
      return false;
    }
    const firstTick = tickStart + Math.ceil((resolvedMin - tickStart - epsilon) / tickInterval) * tickInterval;
    const lastTick = tickStart + Math.floor((resolvedMax - tickStart + epsilon) / tickInterval) * tickInterval;
    if(firstTick > lastTick){
      return false;
    }
    const tickCount = Math.floor((lastTick - firstTick) / tickInterval + 1e-9) + 1;
    if(!Number.isFinite(tickCount) || tickCount < 1 || tickCount > 5000){
      return false;
    }
    const ticks = Array.from({ length: tickCount }, (_value, index) => firstTick + index * tickInterval);
    if(!ticks.length){
      return false;
    }
    const normalizedTicks = ticks.map(value => (Object.is(value, -0) ? 0 : value));
    scale.ticks = normalizedTicks;
    scale.step = tickInterval;
    axisTicksDebug('Debug: chartStyle.axisTicks log override',{
      min: resolvedMin,
      max: resolvedMax,
      tickCount: normalizedTicks.length,
      manualMinApplied: manualMin !== null,
      manualMaxApplied: manualMax !== null
    });
    return true;
  }

  chartStyle.axisTicks = Object.freeze({
    clampTickTarget,
    selectStep: selectTickStep,
    normalizeAutoRangeHint: normalizeAxisAutoRangeHint,
    isSpacingOnlyAutoRangeHint,
    invalidateAutoRangeHintEndpoint,
    planXYSourceRangeDefaults,
    matchesXYSourceRangeDefaults,
    projectXYSourceRangeDefaults,
    buildScale: buildAxisScale,
    buildAnchoredMajorTicks,
    resolveMajorTickOrigin,
    applyMajorTickOrigin,
    resolveFrameSpan: resolveAxisFrameSpan,
    applyLogTicks
  });

  const DEFAULT_MINOR_TICK_SUBDIVISIONS = 3;
  chartStyle.DEFAULT_MINOR_TICK_SUBDIVISIONS = DEFAULT_MINOR_TICK_SUBDIVISIONS;

  // Shared linear, piecewise axis geometry. Optional segment overrides
  // are stored in the graph owner's axis settings, never in the renderer.
  const BROKEN_AXIS_DEFAULT_GAP = 20;
  chartStyle.normalizeBrokenAxisSegments = function normalizeBrokenAxisSegments(segments){
    if(!Array.isArray(segments)) return [];
    return segments.filter(seg=>seg && Number.isFinite(seg.start) && Number.isFinite(seg.end)
      && seg.start<seg.end).map(seg=>{
      const next={start:seg.start,end:seg.end};
      if(Number.isFinite(seg.lengthWeight)&&seg.lengthWeight>0) next.lengthWeight=seg.lengthWeight;
      if(Number.isFinite(seg.tickInterval)&&seg.tickInterval>0) next.tickInterval=seg.tickInterval;
      if(Number.isFinite(seg.tickStart)) next.tickStart=seg.tickStart;
      if(Number.isFinite(seg.gapAfterPx)&&seg.gapAfterPx>=0) next.gapAfterPx=seg.gapAfterPx;
      if(seg.showRegularTicks===false) next.showRegularTicks=false;
      return next;
    });
  };

  chartStyle.normalizeBrokenAxis = function normalizeBrokenAxis(value){
    return {enabled:value?.enabled===true,segments:chartStyle.normalizeBrokenAxisSegments(value?.segments)};
  };

  chartStyle.resolveBrokenAxisSegmentsForBounds = function resolveBrokenAxisSegmentsForBounds(segments,bounds){
    const normalized=chartStyle.normalizeBrokenAxisSegments(segments);
    if(!normalized.length || !Number.isFinite(bounds?.min) || !Number.isFinite(bounds?.max)
      || bounds.min>=bounds.max) return normalized;
    normalized[0].start=bounds.min;
    normalized[normalized.length-1].end=bounds.max;
    // In a narrowed viewport, retain only the visible intersection. No
    // implicit edits to stored segment endpoints or tick overrides.
    return normalized.map(seg=>({...seg,start:Math.max(seg.start,bounds.min),end:Math.min(seg.end,bounds.max)}))
      .filter(seg=>seg.start<seg.end);
  };

  function resolveBrokenSegments(segments,bounds){
    const sorted=chartStyle.resolveBrokenAxisSegmentsForBounds(segments,bounds).sort((a,b)=>a.start-b.start);
    const merged=[];
    for(const seg of sorted){
      const last=merged[merged.length-1];
      if(last && seg.start<=last.end){
        // The legacy union remains the default for overlapping ranges.
        // Overlapping ranges have no independent length or tick semantics.
        merged[merged.length-1]={start:last.start,end:Math.max(last.end,seg.end)};
      }else merged.push(seg);
    }
    return merged;
  }

  chartStyle.computeBrokenAxisScale = function computeBrokenAxisScale({dataMin,dataMax,segments,plotLength,orientation}){
    const horizontal=orientation==='horizontal';
    const map=(pixel,base,length)=>horizontal?base+pixel:base+length-pixel;
    const merged=resolveBrokenSegments(segments,{min:dataMin,max:dataMax});
    if(!merged.length) return {isBroken:false,min:dataMin,max:dataMax,segments:[],
      valueToPixel:(value,base,length)=>map(length*(value-dataMin)/(dataMax-dataMin||1),base,length)};
    const length=Math.max(0,plotLength);
    const gaps=merged.slice(0,-1).map(seg=>seg.gapAfterPx??BROKEN_AXIS_DEFAULT_GAP);
    const totalGap=gaps.reduce((sum,gap)=>sum+gap,0);
    const gapFactor=totalGap>0?Math.min(1,Math.max(0,length-1)/totalGap):1;
    const available=length-totalGap*gapFactor;
    const weights=merged.map(seg=>seg.lengthWeight??(seg.end-seg.start));
    const maxWeight=Math.max(...weights);
    const normalized=weights.map(weight=>weight/maxWeight);
    const totalWeight=normalized.reduce((sum,weight)=>sum+weight,0);
    let offset=0;
    const meta=merged.map((seg,i)=>{
      const lengthPx=available*normalized[i]/totalWeight;
      const next={...seg,dataRange:seg.end-seg.start,lengthPx,pixelStart:offset,pixelEnd:offset+lengthPx};
      offset=next.pixelEnd+(gaps[i]??0)*gapFactor;
      return next;
    });
    const valueToPixel=(value,base,plotLen)=>{
      for(let i=0;i<meta.length;i++){
        const seg=meta[i];
        if(value<seg.start) return map(i===0?seg.pixelStart:meta[i-1].pixelEnd,base,plotLen);
        if(value<=seg.end) return map(seg.pixelStart+(value-seg.start)/seg.dataRange*seg.lengthPx,base,plotLen);
      }
      return map(meta[meta.length-1].pixelEnd,base,plotLen);
    };
    return {isBroken:true,min:meta[0].start,max:meta[meta.length-1].end,segments:meta,
      gapSizePx:gaps.length?gaps[0]*gapFactor:BROKEN_AXIS_DEFAULT_GAP,valueToPixel};
  };

  // Generate the same lattice before label measurement and rendering.
  // Segments without overrides retain the existing axis-wide ticks.
  chartStyle.resolveBrokenAxisMajorTicks = function resolveBrokenAxisMajorTicks(scale,segments){
    const merged=resolveBrokenSegments(segments,scale);
    if(!merged.some(seg=>seg.tickInterval!=null||seg.tickStart!=null||seg.showRegularTicks===false)) return scale.ticks;
    return merged.flatMap(seg=>{
      if(seg.showRegularTicks===false) return [];
      const inherited=()=>scale.ticks.filter(t=>t>=seg.start&&t<=seg.end);
      if(seg.tickInterval==null&&seg.tickStart==null) return inherited();
      const step=seg.tickInterval??scale.step;
      const origin=seg.tickStart??scale.majorOrigin??scale.ticks[0]??seg.start;
      if(!Number.isFinite(step)||step<=0||!Number.isFinite(origin)) return inherited();
      const tolerance=Math.min(step*1e-8,Math.max(1,Math.abs(seg.start),Math.abs(seg.end))*Number.EPSILON*16);
      const first=Math.ceil((seg.start-origin-tolerance)/step);
      const last=Math.floor((seg.end-origin+tolerance)/step);
      const count=last-first+1;
      if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||count>1000) return inherited();
      return Array.from({length:Math.max(0,count)},(_,i)=>origin+(first+i)*step)
        .filter(t=>t>=seg.start-tolerance&&t<=seg.end+tolerance)
        .map(t=>Math.abs(t)<tolerance?0:Math.min(seg.end,Math.max(seg.start,t)));
    });
  };

  // Layout measures the same visible custom labels as the axis renderer,
  // without admitting custom marks to the regular tick/minor-tick lattice.
  chartStyle.resolveBrokenAxisTickLabels = function(scale,segments,entries,format,toScaleValue){
    const visible=resolveBrokenSegments(segments,scale);
    const labels=scale.ticks.filter(t=>visible.some(seg=>t>=seg.start&&t<=seg.end))
      .map(value=>({value,label:format(value)}));
    Shared.axisExtras?.renderLinearExtras?.({
      entries,axisMin:scale.min,axisMax:scale.max,majorTicks:scale.ticks,
      toScaleValue,toPixel:value=>value,
      isValueVisible:value=>visible.some(seg=>value>=seg.start&&value<=seg.end),
      onLabel:({scaleValue,label,nearMajor,tolerance})=>{
        const current=nearMajor?labels.find(item=>Math.abs(item.value-scaleValue)<=tolerance):null;
        if(current) current.label=label;
        else labels.push({value:scaleValue,label});
      }
    });
    return labels.sort((a,b)=>a.value-b.value).map(item=>item.label);
  };

  chartStyle.computeBrokenAxisMinorTicks = function computeBrokenAxisMinorTicks(options,broken){
    const segments=broken?.segments||[];
    if((options.extent==='full'||options.subdivisions==='auto') && segments.length){
      return segments.filter(seg=>seg.showRegularTicks!==false).flatMap(seg=>{
        const ticks=options.majorTicks.filter(t=>t>=seg.start&&t<=seg.end);
        return chartStyle.computeMinorTickPositions({...options,majorTicks:ticks,min:seg.start,max:seg.end,
          majorStep:seg.tickInterval??options.majorStep,
          majorOrigin:seg.tickStart ?? ticks[0] ?? options.majorOrigin,
          axisLengthPx:seg.lengthPx});
      });
    }
    if(!segments.some(seg=>seg.tickInterval!=null||seg.tickStart!=null||seg.showRegularTicks===false)) return chartStyle.computeMinorTickPositions(options);
    return segments.filter(seg=>seg.showRegularTicks!==false).flatMap(seg=>chartStyle.computeMinorTickPositions({...options,
      majorTicks:options.majorTicks.filter(t=>t>=seg.start&&t<=seg.end),min:seg.start,max:seg.end,
      majorStep:seg.tickInterval??options.majorStep}));
  };

  // Persist the user's preference, never a resolved automatic count.
  // Numeric/null/undefined legacy coercion matches the former component
  // normalizers; only the explicit sentinel opts into automatic density.
  chartStyle.normalizeMinorTickCount = function normalizeMinorTickCount(value){
    if(value==='auto') return value;
    const numeric=Number(value);
    return Number.isFinite(numeric)?Math.max(1,Math.min(9,Math.round(numeric))):DEFAULT_MINOR_TICK_SUBDIVISIONS;
  };
  chartStyle.normalizeMinorTickExtent = value=>value==='full'?'full':null;
  chartStyle.readMinorTickExtent = function(settings,axis,nested=false){
    const key='minorTickExtent'+axis.toUpperCase();
    const value=nested?settings?.minorTickExtent?.[axis]:
      Object.hasOwn(settings||{},key)?settings[key]:settings?.[axis]?.minorTickExtent;
    return chartStyle.normalizeMinorTickExtent(value);
  };
  // Absence is the historic interior-only policy. Keep old payloads and
  // native comparison baselines byte-compatible when no extension is chosen.
  chartStyle.serializeMinorTickExtent = function(settings,nested=false){
    const entries=['x','y'].filter(axis=>settings?.[axis]?.minorTickExtent==='full')
      .map(axis=>[nested?axis:'minorTickExtent'+axis.toUpperCase(),'full']);
    return nested&&entries.length?{minorTickExtent:Object.fromEntries(entries)}:Object.fromEntries(entries);
  };

  // Optional ordinary appearance preferences. Absence preserves the historic
  // default-length, reduced-width and translucent minor marks.
  chartStyle.normalizeMinorTickLengthPercent = function(value){
    if(value == null || value === '') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric > 0 && numeric <= 100 ? numeric : null;
  };
  chartStyle.normalizeMinorTickStroke = value => value === 'axis' ? 'axis' : null;
  chartStyle.normalizeTickLengthReference = value => value === 'edge' ? 'edge' : null;
  chartStyle.resolveTickReach = function(length, strokeWidth, reference){
    return length + (reference === 'edge' ? strokeWidth / 2 : 0);
  };
  chartStyle.resolveMajorTickLayoutLength = function(length, strokeWidth, reference){
    // Edge-relative values already include the cap in their resolved reach.
    return reference === 'edge'
      ? chartStyle.resolveTickReach(length, strokeWidth, reference) - tickCapAllowance(strokeWidth)
      : length;
  };
  chartStyle.readAxisTickAppearance = function(settings, axis){
    const read = field => {
      const key = field + axis.toUpperCase();
      return Object.hasOwn(settings || {}, key) ? settings[key] : settings?.[axis]?.[field];
    };
    return {
      minorTickLengthPercent: chartStyle.normalizeMinorTickLengthPercent(read('minorTickLengthPercent')),
      minorTickStroke: chartStyle.normalizeMinorTickStroke(read('minorTickStroke')),
      tickLengthReference: chartStyle.normalizeTickLengthReference(read('tickLengthReference'))
    };
  };
  chartStyle.serializeAxisTickAppearance = function(settings){
    return Object.fromEntries(['x', 'y'].flatMap(axis => Object.entries(chartStyle.readAxisTickAppearance(settings, axis))
      .filter(([, value]) => value !== null).map(([field, value]) => [field + axis.toUpperCase(), value])));
  };

  function sortedMajorTicks(options){
    return Array.isArray(options.majorTicks)
      ? [...new Set(options.majorTicks.filter(Number.isFinite))].sort((a,b)=>a-b):[];
  }

  function regularMinorLattice(options,ticks){
    const step=options.majorStep??(ticks.length>=2?ticks[1]-ticks[0]:null);
    const origin=options.majorOrigin??ticks[0];
    if(!Number.isFinite(step)||step<=0||!Number.isFinite(origin)) return null;
    // Major ticks are normalized to 12 significant digits by the scale
    // compiler. Allow that representation's precision, but never confuse
    // distinct lattice points on a narrow frame at a large offset.
    const tolerance=Math.min(step*1e-8,Math.max(Math.abs(origin),Math.abs(options.min||0),
      Math.abs(options.max||0),step)*1e-11);
    if(ticks.some(t=>{
      const index=Math.round((t-origin)/step);
      return !Number.isSafeInteger(index)||Math.abs(t-(origin+index*step))>tolerance;
    })) return null;
    if(Number.isFinite(options.min)&&Number.isFinite(options.max)){
      const first=Math.ceil((options.min-origin)/step-tolerance/step);
      const last=Math.floor((options.max-origin)/step+tolerance/step);
      if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)
        ||Math.max(0,last-first+1)!==ticks.filter(t=>t>=options.min-tolerance&&t<=options.max+tolerance).length) return null;
    }
    return {step,origin,tolerance};
  }

  chartStyle.resolveMinorTickCount = function resolveMinorTickCount(options){
    const opts=options||{};
    if(opts.subdivisions!=='auto'){
      const raw=Number.isFinite(opts.subdivisions)?opts.subdivisions:DEFAULT_MINOR_TICK_SUBDIVISIONS;
      return chartStyle.normalizeMinorTickCount(raw);
    }
    // On exponent axes, conventional integer-base subdivisions are the
    // ordinary automatic count. Spacing remains an independent preference.
    if(opts.scale==='log'||opts.notation==='power10'){
      const base=opts.scale==='log'&&Number.isFinite(opts.logBase)&&opts.logBase>1?opts.logBase:10;
      return Math.max(0,Math.min(9,Math.round(base)-2));
    }
    const ticks=sortedMajorTicks(opts).filter(t=>(!Number.isFinite(opts.min)||t>=opts.min)
      &&(!Number.isFinite(opts.max)||t<=opts.max));
    const lattice=regularMinorLattice(opts,ticks);
    // The automatic density budget uses the committed, unzoomed figure
    // length, not the current viewport or the distance between cropped marks.
    // Reserve one physical inch (96 SVG/CSS units) per visible major interval.
    // Fixed counts and logarithmic conventions are independent of this budget.
    if(!lattice || ticks.length < 2 || !Number.isFinite(opts.axisLengthPx)
      || opts.axisLengthPx < 96 * (ticks.length - 1)) return 0;
    const multiplier=Number.isFinite(opts.displayMultiplier)&&opts.displayMultiplier>0?opts.displayMultiplier:1;
    const displayedStep=multiplier===1?lattice.step:normalizePrecision(lattice.step*multiplier);
    if(!Number.isFinite(displayedStep)) return 0;
    const whole=Math.floor(displayedStep);
    return whole%10===0?9:whole%5===0?4:0;
  };

  // Spacing is a presentation preference, independent of data transforms.
  // An absent preference is the historical contract for existing owners.
  // Explicit Auto follows the scale/notation; explicit Equal and Logarithmic
  // override that choice. A linear exponent axis uses base 10.
  chartStyle.normalizeMinorTickSpacing = function normalizeMinorTickSpacing(value){
    return ['auto','equal','logarithmic'].includes(value)?value:null;
  };

  chartStyle.resolveMinorTickSpacing = function resolveMinorTickSpacing(options){
    const opts=options||{};
    const spacing=chartStyle.normalizeMinorTickSpacing(opts.spacing);
    if(spacing==='equal'||spacing==='logarithmic') return spacing;
    if(spacing==='auto') return opts.scale==='log'||opts.notation==='power10'?'logarithmic':'equal';
    return opts.scale==='log'&&Number.isFinite(opts.domainMin)&&opts.domainMin>0
      &&Number.isFinite(opts.domainMax)&&opts.domainMax>0?'legacy-logarithmic':'equal';
  };

  // Interpolate equally in the original positive units, returning only
  // exponent coordinates. Stable forms avoid both overflow and cancellation
  // without exponentiating the absolute axis bounds.
  function logarithmicMinorPosition(start,end,fraction,logBase){
    const span=(end-start)*logBase;
    return span<=1
      ? start+Math.log1p(fraction*Math.expm1(span))/logBase
      : end+Math.log(fraction+(1-fraction)*Math.exp(-span))/logBase;
  }

  chartStyle.computeMinorTickPositions = function computeMinorTickPositions(options){
    const opts=options||{};
    const majorTicks=sortedMajorTicks(opts);
    const min=Number.isFinite(opts.min)?opts.min:majorTicks[0];
    const max=Number.isFinite(opts.max)?opts.max:majorTicks[majorTicks.length-1];
    if(min>=max||!Number.isFinite(max-min)) return [];
    const scale=opts.scale==='log'?'log':'linear';
    const subdivisions=chartStyle.resolveMinorTickCount(opts);
    if(!subdivisions) return [];
    const spacing=chartStyle.resolveMinorTickSpacing(opts);
    const base=scale==='log'&&Number.isFinite(opts.logBase)&&opts.logBase>1?opts.logBase:10;
    const logBase=Math.log(base);
    // Full extent extends only a proven regular lattice. It never uses the
    // frame endpoints as substitute majors or invents a gap across segments.
    // Irregular major lists retain their ordinary interior-only geometry.
    const lattice=opts.extent==='full'?regularMinorLattice({...opts,min,max},majorTicks):null;
    if(lattice){
      const {step,origin,tolerance}=lattice;
      const first=Math.floor((min-origin)/step);
      const last=Math.ceil((max-origin)/step);
      if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||last-first>1000) return [];
      const positions=[];
      for(let i=first;i<last;i++){
        const start=origin+i*step,end=origin+(i+1)*step;
        if(end<=start) continue;
        const append=value=>{
          if(Number.isFinite(value)&&value>min+tolerance&&value<=max+tolerance
            &&value>start+tolerance&&value<end-tolerance){
            const clipped=Math.min(value,max);
            if(!positions.length||clipped>positions[positions.length-1]+tolerance/2) positions.push(clipped);
          }
        };
        if(spacing==='legacy-logarithmic'){
          for(let m=2;m<base;m++){
            const value=start+Math.log(m)/logBase;
            if(value>=end-tolerance) break;
            append(value);
          }
        }else for(let sub=1;sub<=subdivisions;sub++){
          const fraction=sub/(subdivisions+1);
          append(spacing==='logarithmic'?logarithmicMinorPosition(start,end,fraction,logBase):start+(end-start)*fraction);
        }
      }
      return positions;
    }
    if(majorTicks.length<2) return [];
    // All comparisons use axis coordinates, including logarithmic candidates.
    const tolerance=Math.max(Math.abs(max-min)*1e-9,1e-9);
    const minors=[];
    for(let i=0;i<majorTicks.length-1;i+=1){
      const start=majorTicks[i],end=majorTicks[i+1];
      if(end-start<=tolerance) continue;
      if(spacing==='legacy-logarithmic'){
        // Retain the historical integer-multiplier lattice for old owners.
        // Do not compare its raw concentrations with exponent tolerances.
        for(let m=2;m<base;m+=1){
          const value=start+Math.log(m)/logBase;
          if(value>=end-tolerance) break;
          if(value>start+tolerance) minors.push(value);
        }
      }else{
        for(let sub=1;sub<=subdivisions;sub+=1){
          const fraction=sub/(subdivisions+1);
          const value=spacing==='logarithmic'
            ? logarithmicMinorPosition(start,end,fraction,logBase)
            : start+(end-start)*fraction;
          if(value>min+tolerance&&value<max-tolerance) minors.push(value);
        }
      }
    }
    const unique=[];
    for(const value of minors){
      if(!Number.isFinite(value)||value<min-tolerance||value>max+tolerance) continue;
      if(majorTicks.some(major=>Math.abs(major-value)<=tolerance*1.5)) continue;
      if(!unique.some(existing=>Math.abs(existing-value)<=tolerance*0.5)) unique.push(value);
    }
    return unique.sort((a,b)=>a-b);
  };

  chartStyle.resolveMinorTickStyle = function resolveMinorTickStyle(options){
    const tickLength = Number.isFinite(options?.tickLength) ? options.tickLength : 6;
    const axisStrokeWidth = Number.isFinite(options?.strokeWidth) ? options.strokeWidth : 1;
    const percentage = chartStyle.normalizeMinorTickLengthPercent(options?.minorTickLengthPercent);
    const majorLength = Number.isFinite(options?.majorTickLength) ? options.majorTickLength : tickLength;
    const matchAxis = chartStyle.normalizeMinorTickStroke(options?.minorTickStroke) === 'axis';
    const extension = percentage === null ? Math.max(2, Math.round(tickLength * 0.55)) : majorLength * percentage / 100;
    const length = chartStyle.resolveTickReach(extension, axisStrokeWidth, options?.tickLengthReference);
    const strokeWidth = matchAxis ? axisStrokeWidth : Math.max(0.5, Math.max(axisStrokeWidth * 0.75, axisStrokeWidth - 0.25));
    const opacity = matchAxis ? 1 : Number.isFinite(options?.opacity) ? options.opacity : 0.85;
    return { length, strokeWidth, opacity, strokeLinecap: 'butt' };
  };

  chartStyle.computeLabelPadding = function computeLabelPadding(options){
    const opts = options || {};
    const labels = Array.isArray(opts.labels) ? opts.labels.map(label => label == null ? '' : String(label)) : [];
    const angleDeg = Math.abs(Number(opts.angle) || 0);
    const rad = angleDeg * (Math.PI / 180);
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const units = typeof opts.units === 'string' ? opts.units.toLowerCase() : 'pt';
    let fontPx;
    let fontPt;
    const rawSize = Number(opts.fontSize);
    if(units === 'px'){
      fontPx = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : BASE_FONT_SIZE_PX;
      fontPt = fontPx / PT_TO_PX;
    }else{
      const normalized = chartStyle.normalizeFontSize(rawSize);
      fontPt = normalized.pt;
      fontPx = normalized.px;
    }
    const basePadding = Number.isFinite(opts.basePadding) ? opts.basePadding : Math.max(fontPx * 0.4, 8);
    const fontForMeasure = chartStyle.makeFont(Math.max(4, Math.round(fontPx)));
    let maxLabelWidth = 0;
    labels.forEach(label => {
      const width = chartStyle.measureText(label, fontForMeasure);
      if(Number.isFinite(width) && width > maxLabelWidth){
        maxLabelWidth = width;
      }
    });
    const verticalSpan = angleDeg === 0 ? fontPx : Math.abs(sin) * maxLabelWidth + Math.abs(cos) * fontPx;
    const horizontalSpan = angleDeg === 0 ? maxLabelWidth : Math.abs(cos) * maxLabelWidth + Math.abs(sin) * fontPx;
    const vertical = Math.ceil(verticalSpan + basePadding);
    const horizontal = Math.ceil(horizontalSpan + basePadding);
    const summary = {
      debugLabel: opts.debugLabel || 'chartStyle.computeLabelPadding',
      labelCount: labels.length,
      angle: angleDeg,
      basePadding,
      maxLabelWidth,
      fontPx,
      fontPt,
      vertical,
      horizontal
    };
    debugLog('Debug: chartStyle.computeLabelPadding', summary); // Debug: label padding computation
    return { ...summary, sin, cos };
  };

  chartStyle.ensureLabelPadding = function ensureLabelPadding(currentMargin, options){
    const info = chartStyle.computeLabelPadding(options);
    const directionRaw = options?.direction || 'vertical';
    const direction = typeof directionRaw === 'string' ? directionRaw.toLowerCase() : 'vertical';
    const applied = Number.isFinite(currentMargin) ? currentMargin : 0;
    const required = direction === 'horizontal' ? info.horizontal : info.vertical;
    const margin = Math.max(applied, required);
    debugLog('Debug: chartStyle.ensureLabelPadding', {
      debugLabel: options?.debugLabel || 'chartStyle.ensureLabelPadding',
      direction,
      applied,
      required,
      margin
    }); // Debug: label padding safeguard summary
    return { margin, required, applied, info };
  };

  chartStyle.computeXAxisEndpointLabelMargins = function computeXAxisEndpointLabelMargins(options){
    const labels = Array.isArray(options?.labels) ? options.labels.map(value => String(value ?? '')) : [];
    const edgePadding = chartStyle.resolveGraphHorizontalEdgePadding(options?.horizontalEdgePadding);
    if(!labels.length){
      return { left: edgePadding, right: edgePadding, firstLabelWidth: 0, lastLabelWidth: 0 };
    }
    const fallbackSize = Number(options?.fontSize) || 12;
    const font = options?.labelMeasureFont || chartStyle.makeFont(fallbackSize);
    const firstLabelWidth = chartStyle.measureText(labels[0], font);
    const lastLabelWidth = chartStyle.measureText(labels[labels.length - 1], font);
    const startInset = Math.max(0, Number(options?.startInset) || 0);
    const endInset = Math.max(0, Number(options?.endInset) || 0);
    return {
      left: edgePadding + Math.max(0, firstLabelWidth / 2 - startInset),
      right: edgePadding + Math.max(0, lastLabelWidth / 2 - endInset),
      firstLabelWidth,
      lastLabelWidth
    };
  };

  chartStyle.computeBaseMargins = function computeBaseMargins(options){
    const fontSize = options?.fontSize || 12;
    const legendWidth = options?.legendWidth || 0;
    const maxYLabelWidth = options?.maxYLabelWidth || 0;
    const legacyYTitleWidthRaw = Number(options?.yTitleWidth);
    const legacyYTitleWidth = Number.isFinite(legacyYTitleWidthRaw) && legacyYTitleWidthRaw > 0 ? legacyYTitleWidthRaw : 0;
    const explicitHasYTitle = typeof options?.hasYTitle === 'boolean' ? options.hasYTitle : null;
    const yTickFontSizeRaw = Number(options?.yTickFontSize);
    const yTickFontSize = Number.isFinite(yTickFontSizeRaw) && yTickFontSizeRaw > 0 ? yTickFontSizeRaw : fontSize;
    const xTickFontSizeRaw = Number(options?.xTickFontSize);
    const xTickFontSize = Number.isFinite(xTickFontSizeRaw) && xTickFontSizeRaw > 0 ? xTickFontSizeRaw : fontSize;
    const axisMetrics = options?.axisMetrics || chartStyle.createAxisMetrics(fontSize);
    const tickLength = axisMetrics.tickLength ?? DEFAULT_MAJOR_TICK_LENGTH;
    const tickLabelGap = axisMetrics.tickLabelGap ?? chartStyle.resolveTickLabelGap(fontSize);
    const axisTitleGap = axisMetrics.axisTitleGap ?? Math.max(2, Math.round(fontSize * 0.175));
    const outerPadding = axisMetrics.outerPadding ?? Math.max(6, Math.round(fontSize * 0.6));
    const horizontalEdgePadding = chartStyle.resolveGraphHorizontalEdgePadding(
      options?.horizontalEdgePadding ?? axisMetrics.horizontalEdgePadding
    );
    const xEndpointMargins = chartStyle.computeXAxisEndpointLabelMargins({
      labels: options?.xTickLabels,
      labelMeasureFont: options?.xTickMeasureFont,
      fontSize: xTickFontSize,
      horizontalEdgePadding,
      startInset: options?.xTickStartInset,
      endInset: options?.xTickEndInset
    });
    const yTitleThicknessRaw = Number(options?.yTitleThickness ?? options?.yTitleFontSize);
    const yTitleThickness = Number.isFinite(yTitleThicknessRaw) && yTitleThicknessRaw > 0 ? yTitleThicknessRaw : fontSize;
    const hasYTitle = explicitHasYTitle !== null ? explicitHasYTitle : legacyYTitleWidth > 0;
    const top = Math.max(36, Math.round(fontSize * BASE_BOTTOM_FACTOR));
    const leftTickReserve = maxYLabelWidth + tickLength + tickLabelGap;
    const leftTickLabelReserve = leftTickReserve + horizontalEdgePadding;
    const leftTitleReserve = hasYTitle
      ? leftTickReserve + axisTitleGap + yTitleThickness + horizontalEdgePadding
      : 0;
    const left = Math.max(leftTickLabelReserve, leftTitleReserve, xEndpointMargins.left);
    const right = xEndpointMargins.right + legendWidth;
    const bottomSpacing = tickLength + tickLabelGap + xTickFontSize + axisTitleGap + fontSize + outerPadding;
    const bottom = Math.max(bottomSpacing, Math.max(36, Math.round(fontSize * BASE_BOTTOM_FACTOR)) + fontSize * 0.5);
    debugLog('Debug: chartStyle.computeBaseMargins', {
      fontSize,
      legendWidth,
      maxYLabelWidth,
      legacyYTitleWidth,
      hasYTitle,
      yTitleThickness,
      horizontalEdgePadding,
      xEndpointMargins,
      xTickFontSize,
      yTickFontSize,
      axisMetrics,
      top,
      left,
      right,
      bottom
    }); // Debug: margin base computation
    return chartStyle.stabilizeAxisResizeMargins({top, right, bottom, left}, options);
  };

  // Only measured margins include the extra reach of square caps. The
  // baseline determines the data rectangle before outward extensions.
  chartStyle.computeBaselineMargins = function computeBaselineMargins(options){
    const metrics = options.axisMetrics;
    return chartStyle.computeBaseMargins({
      ...options,
      maxYLabelWidth: 0,
      xTickLabels: [],
      axisMetrics: metrics?.baselineTickLabelGap == null ? metrics
        : { ...metrics, tickLabelGap: metrics.baselineTickLabelGap }
    });
  };

  chartStyle.computeCartesianMarginRequirements = function computeCartesianMarginRequirements(options){
    const opts = options && typeof options === 'object' ? options : {};
    const measurementOptions = {
      ...opts,
      legendWidth: 0,
      svgBox: null,
      container: null,
      resizeTarget: null
    };
    const baselineMargins = chartStyle.computeBaselineMargins(measurementOptions);
    const requiredMargins = chartStyle.computeBaseMargins(measurementOptions);
    return {
      baselineMargins: { ...baselineMargins },
      requiredMargins: {
        top: Math.max(baselineMargins.top, requiredMargins.top),
        right: Math.max(baselineMargins.right, requiredMargins.right),
        bottom: Math.max(baselineMargins.bottom, requiredMargins.bottom),
        left: Math.max(baselineMargins.left, requiredMargins.left)
      }
    };
  };

  const axisResizeMarginLocks = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function normalizeMarginLock(margin){
    if(!margin || typeof margin !== 'object'){
      return null;
    }
    return {
      top: Number(margin.top) || 0,
      right: Number(margin.right) || 0,
      bottom: Number(margin.bottom) || 0,
      left: Number(margin.left) || 0
    };
  }

  chartStyle.stabilizeAxisResizeMargins = function stabilizeAxisResizeMargins(margin, options){
    const locked = normalizeMarginLock(margin);
    if(!locked){
      return margin;
    }
    const svgBox = options?.svgBox || options?.container || options?.resizeTarget || null;
    const dataset = svgBox?.dataset || null;
    if(!dataset){
      return locked;
    }
    const axis = dataset.resizerLastAxis === 'x' || dataset.resizerLastAxis === 'y'
      ? dataset.resizerLastAxis
      : 'both';
    const aspectLocked = dataset.resizerAspectLocked === 'true';
    const markedAxis = dataset.resizerAxisViewportLockAxis;
    const lockUntil = Number(dataset.resizerAxisViewportLockUntil);
    const lockActive = !aspectLocked
      && (axis === 'x' || axis === 'y')
      && markedAxis === axis
      && Number.isFinite(lockUntil)
      && Date.now() <= lockUntil;
    const previous = axisResizeMarginLocks ? axisResizeMarginLocks.get(svgBox) : svgBox.__chartStyleAxisResizeMarginLock;
    const commitBaseline = options?.commitBaseline !== false;
    if(lockActive && previous){
      locked.top = previous.top;
      locked.right = previous.right;
      locked.bottom = previous.bottom;
      locked.left = previous.left;
    }
    // Multi-pass renderers may need a provisional margin to calculate ticks before
    // their final measured margin exists. A provisional pass may consume an
    // existing baseline, but it must not publish a new one: after render-cache
    // restore the WeakMap is empty, and publishing an estimate there would make
    // the first one-axis resize freeze the estimate instead of the final margin.
    if(commitBaseline){
      if(axisResizeMarginLocks){
        axisResizeMarginLocks.set(svgBox, { ...locked });
      }else{
        svgBox.__chartStyleAxisResizeMarginLock = { ...locked };
      }
    }
    if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
      debugLog('Debug: chartStyle.stabilizeAxisResizeMargins', {
        scope: options?.scopeId || options?.scope || svgBox.id || null,
        axis,
        aspectLocked,
        lockActive,
        commitBaseline,
        previous: previous || null,
        margin: locked
      });
    }
    return locked;
  };

  chartStyle.fitPlotAspectPreservingHeight = function fitPlotAspectPreservingHeight(totalWidth, totalHeight, margin, aspectValue){
    const baseMargin = {
      top: Number(margin?.top) || 0,
      right: Number(margin?.right) || 0,
      bottom: Number(margin?.bottom) || 0,
      left: Number(margin?.left) || 0
    };
    const width = Number(totalWidth);
    const height = Number(totalHeight);
    const innerW = Math.max(20, width - baseMargin.left - baseMargin.right);
    const innerH = Math.max(20, height - baseMargin.top - baseMargin.bottom);
    const aspect = Number(aspectValue);
    if(!Number.isFinite(aspect) || aspect <= 0){
      return {
        margin: baseMargin,
        plotW: innerW,
        plotH: innerH,
        rightExtension: 0,
        renderWidth: width
      };
    }

    // The Y span is the cross-component visual baseline. Aspect constraints vary
    // the X span and, only when needed, extend the shared envelope to the right.
    // They must never make the graph taller than its canonical frame.
    const targetH = innerH;
    const targetW = targetH * aspect;
    if(!Number.isFinite(targetW) || targetW <= 0){
      return {
        margin: baseMargin,
        plotW: innerW,
        plotH: innerH,
        rightExtension: 0,
        renderWidth: width
      };
    }
    const adjusted = { ...baseMargin };
    let rightExtension = 0;
    if(targetW < innerW){
      adjusted.right += innerW - targetW;
    }else if(targetW > innerW){
      rightExtension = targetW - innerW;
    }
    const renderWidth = Math.max(1, width + rightExtension);
    debugLog('Debug: chartStyle.fitPlotAspectPreservingHeight', {
      totalWidth: width,
      totalHeight: height,
      aspect,
      originalMargin: baseMargin,
      adjustedMargin: adjusted,
      plotW: targetW,
      plotH: targetH,
      rightExtension,
      renderWidth
    });
    return {
      margin: adjusted,
      plotW: Math.max(20, targetW),
      plotH: Math.max(20, targetH),
      rightExtension,
      renderWidth
    };
  };

  chartStyle.applySvgDefaults = function applySvgDefaults(svg){
    if(!svg){
      return false;
    }
    svg.setAttribute('font-family', FONT_FAMILY);
    svg.setAttribute('color', TEXT_COLOR);
    debugLog('Debug: chartStyle.applySvgDefaults', { hasSvg: true }); // Debug: svg defaults applied
    return true;
  };

  chartStyle.bindSvgInteractions = function bindSvgInteractions(svg, options = {}){
    if(!svg){
      return false;
    }
    const fontControls = global.Shared?.fontControls || null;
    if(typeof fontControls?.enableForSvg !== 'function'){
      return false;
    }
    const scopeId = options.scopeId || svg.id || svg.dataset?.fontScope || svg.closest?.('.svgbox')?.id || null;
    try{
      fontControls.enableForSvg(svg, { scopeId, tabId: options.tabId || null });
      debugLog('Debug: chartStyle.bindSvgInteractions fontControls attached', { scope: scopeId }); // Debug: font panel binding
      return true;
    }catch(err){
      console.error('chartStyle.bindSvgInteractions fontControls error', err);
      return false;
    }
  };

  chartStyle.prepareSvg = function prepareSvg(svg, options = {}){
    const styled = chartStyle.applySvgDefaults(svg);
    if(!styled){
      return false;
    }
    const scopeId = options.scopeId || svg.id || svg.dataset?.fontScope || svg.closest?.('.svgbox')?.id || null;
    if(options.applyTheme !== false && scopeId && typeof global.Shared?.colorSchemes?.applyToSvg === 'function'){
      global.Shared.colorSchemes.applyToSvg(scopeId, svg, { schemeId: options.colorScheme });
    }
    if(options.bindInteractions !== false){
      chartStyle.bindSvgInteractions(svg, options);
    }
    return true;
  };

  chartStyle.renderFontSizeLabel = function renderFontSizeLabel(options){
    const opts = options || {};
    const el = opts.element;
    if(!el){
      debugLog('Debug: chartStyle.renderFontSizeLabel skipped', { reason: 'missing element', options: opts }); // Debug: font label skip
      return '';
    }
    const info = opts.fontInfo || {};
    const inputEl = opts.input || opts.control || null;
    const manualUpdate = opts.manual === true;
    const dataset = inputEl && inputEl.dataset ? inputEl.dataset : null;
    let basePt = Number.isFinite(info.basePt) ? info.basePt : Number(opts.basePt);
    if(!Number.isFinite(basePt)){
      basePt = Number.isFinite(info.pt) ? info.pt : Number(opts.pt);
    }
    let displayPt = Number.isFinite(info.displayPt) ? info.displayPt : Number(opts.displayPt);
    if(!Number.isFinite(displayPt)){
      displayPt = Number.isFinite(info.scaledPt) ? info.scaledPt : Number(opts.pt);
    }
    let pxSource = Number.isFinite(info.scaledPx) ? info.scaledPx : Number(opts.scaledPx);
    if(!Number.isFinite(pxSource)){
      if(Number.isFinite(displayPt)){
        pxSource = chartStyle.ptToPx(displayPt);
      }else if(Number.isFinite(basePt)){
        pxSource = chartStyle.ptToPx(basePt);
      }
    }
    if(dataset){
      if(manualUpdate){
        if(Number.isFinite(displayPt)){
          dataset.fontBasePt = String(displayPt);
          dataset.fontDisplayPt = String(displayPt);
          dataset.fontResizeBaselinePending = 'true';
        }else if(Number.isFinite(basePt)){
          dataset.fontBasePt = String(basePt);
          dataset.fontDisplayPt = String(basePt);
          dataset.fontResizeBaselinePending = 'true';
        }
        debugLog('Debug: chartStyle.renderFontSizeLabel manual control sync', {
          inputId: inputEl?.id || null,
          basePt: Number(dataset.fontBasePt),
          displayPt: Number(dataset.fontDisplayPt)
        }); // Debug: manual slider sync
      }else{
        if(Number.isFinite(basePt) && !Number.isFinite(Number(dataset.fontBasePt))){
          dataset.fontBasePt = String(basePt);
          debugLog('Debug: chartStyle.renderFontSizeLabel base cached', {
            inputId: inputEl?.id || null,
            basePt
          }); // Debug: cache base for control
        }
        if(Number.isFinite(displayPt)){
          dataset.fontDisplayPt = String(displayPt);
          if(inputEl){
            const min = Number(inputEl.min);
            const max = Number(inputEl.max);
            const payload = {
              inputId: inputEl.id || null,
              displayPt,
              min,
              max
            };
            debugLog('Debug: chartStyle.renderFontSizeLabel control observed', payload); // Debug: control state observation
          }
        }
      }
    }
    const effectivePt = Number.isFinite(displayPt) ? displayPt : basePt;
    const roundedPt = Number.isFinite(effectivePt) ? Math.round(effectivePt * 10) / 10 : null;
    const roundedPx = Number.isFinite(pxSource) ? Math.round(pxSource) : null;
    let label = '';
    if(roundedPt !== null && roundedPx !== null){
      label = roundedPt + ' pt (' + roundedPx + 'px)';
    } else if(roundedPt !== null){
      label = roundedPt + ' pt';
    } else if(roundedPx !== null){
      label = roundedPx + 'px';
    }
    el.textContent = label;
    debugLog('Debug: chartStyle.renderFontSizeLabel applied', {
      pt: roundedPt,
      px: roundedPx,
      label,
      inputId: inputEl?.id || null,
      manualUpdate
    }); // Debug: font label render
    return label;
  };

  function markLegendViewportContent(node){
    if(node && typeof node.setAttribute === 'function'){
      node.setAttribute('data-legend-viewport-content', 'true');
    }
    return node || null;
  }

  // Shared numeric editor contract for authored figure geometry. The unit
  // belongs to the field, not the current screen zoom. Models retain their
  // existing canonical values and native representability limits.
  const dimensionUnits = Object.freeze({
    px: 'Figure pixels at 100% (96 px per inch)',
    pt: 'Physical points (72 pt per inch)',
    axis: 'Units of the selected data axis',
    bodyPercent: 'Percent of nominal dataset width',
    markerScale: 'Nominal marker half-size (scaled with the graph)'
  });
  const dimensionSchemas = new WeakMap();
  const dimensionProjections = new WeakMap();
  const finiteDimension = value => {
    if(!['number','string'].includes(typeof value) || (typeof value === 'string' && !value.trim())) return null;
    const number=Number(value);
    return Number.isFinite(number)?number:null;
  };
  const optionalDimension = value => {
    const number=finiteDimension(value);
    return number!==null&&number>=0?number:null;
  };
  chartStyle.dimensionField = Object.freeze({
    optionalValue:optionalDimension,
    formatEffective(value){
      return Number.isFinite(value)?String(Number(value.toPrecision(12))):'';
    },
    configure(input, schema){
      const {unit, min, max, positive = false, step = 'any', blank = 'Automatic', placeholder = 'Auto', help = '', transportRange = false, typical = '', increment, allowBlank = true} = schema;
      dimensionSchemas.set(input,{...schema});
      input.type = 'number';
      input.dataset.figureDimension = unit;
      input.dataset.dimensionPositive = String(positive);
      input.classList.add('figure-dimension-input');
      input.min = min == null ? '' : String(min);
      input.max = max == null ? '' : String(max);
      input.step = String(step);
      if(Number.isFinite(increment) && increment > 0) input.dataset.wheelStep=String(increment);
      else delete input.dataset.wheelStep;
      input.required = !allowBlank;
      input.placeholder = placeholder;
      const range = min != null || max != null ? `${transportRange ? 'Representable range (including imported values)' : 'Accepted range'}: ${min ?? 'unbounded'} to ${max ?? 'unbounded'}` : '';
      input.title = [dimensionUnits[unit], blank && `Blank: ${blank}`, range, typical && `Typical editing: ${typical}`, help].filter(Boolean).join('. ');
      return input;
    },
    mirror(input, source){
      const schema=dimensionSchemas.get(source);
      if(!schema) return false;
      this.configure(input,schema);
      const projection=dimensionProjections.get(source);
      if(projection) this.project(input,projection);
      return true;
    },
    project(input,{authored=null,effective=null,mode='Automatic'}={}){
      const schema=dimensionSchemas.get(input);
      if(!schema) return false;
      this.configure(input,schema);
      dimensionProjections.set(input,{authored,effective,mode});
      input.value=authored==null?'':String(authored);
      const detail=authored==null
        ? Number.isFinite(effective)?`${mode} — effective: ${this.formatEffective(effective)}`:mode
        : Number.isFinite(effective)&&effective!==authored?`Effective: ${this.formatEffective(effective)}`:'';
      if(authored==null && Number.isFinite(effective)){
        const label=mode==='Automatic'?'Auto':mode==='Inherited'?'Inherit':mode;
        input.placeholder=`${label} · ${Number(effective.toPrecision(4))}`;
      }
      if(detail) input.title += '. '+detail;
      input.setAttribute('aria-description',input.title);
      return true;
    },
    stepBase(input){
      return finiteDimension(input.value) ?? finiteDimension(dimensionProjections.get(input)?.effective);
    },
    restore(input){
      const projection=dimensionProjections.get(input);
      return projection?this.project(input,projection):false;
    },
    refreshEffective(input,effective,mode){
      const current=dimensionProjections.get(input);
      if(!current) return false;
      const draft=input.value;
      this.project(input,{...current,effective,mode:mode??current.mode});
      if(input.ownerDocument.activeElement===input) input.value=draft;
      return true;
    },
    read(input){
      if(!input.validity.valid) return {valid:false, value:null};
      if(input.value === '') return {valid:true, value:null};
      const value = input.valueAsNumber;
      const valid = Number.isFinite(value)
        && (input.dataset.figureDimension !== 'pt' || Number.isFinite(value * PT_TO_PX))
        && (input.dataset.dimensionPositive !== 'true' || value > 0);
      return {valid, value:valid ? value : null};
    }
  });

  // Absent preferences retain the historical compact, font-scaled legend.
  // Physical values refer to the untransformed SVG coordinate system.
  chartStyle.normalizeLegendLayout = function normalizeLegendLayout(value){
    const result = {};
    if(value?.matchMarkers === true) result.matchMarkers = true;
    for(const [key, minimum] of [['sampleWidthPx', 1], ['sampleGapPx', 0], ['rowGapPx', 0],
      ['rowPitchPx', 1], ['labelWidthPx', 1], ['lineSpacingPx', 1]]){
      const raw = value?.[key];
      if(raw == null || raw === '') continue;
      const n = Number(raw);
      if(Number.isFinite(n) && n >= minimum) result[key] = n;
    }
    if(result.rowPitchPx != null) delete result.rowGapPx;
    return Object.keys(result).length ? result : null;
  };

  // Wrap only at word boundaries. Preserve the underlying label and explicit
  // line breaks; an indivisible word may exceed the requested width rather
  // than being clipped or silently shortened.
  function legendLabelRanges(label, width, measure){
    const lines = [];
    let start = 0;
    const append = end => {
      const line = label.slice(start, end);
      const words = width != null && measure(line,start) > width
        ? Array.from(line.matchAll(/\S+/g)) : [];
      if(words.length < 2){ lines.push({text:line,start}); return; }
      let first = 0;
      let last = words[0].index + words[0][0].length;
      for(const word of words.slice(1)){
        const next = word.index + word[0].length;
        if(measure(line.slice(first,next),start+first) > width){
          lines.push({text:line.slice(first,last),start:start+first});
          first = word.index;
        }
        last = next;
      }
      lines.push({text:line.slice(first),start:start+first});
    };
    for(const separator of label.matchAll(/\r\n|\n|\r/g)){
      append(separator.index);
      start = separator.index + separator[0].length;
    }
    append(label.length);
    return lines;
  }

  chartStyle.createLegendRenderer = function createLegendRenderer(options){
    const opts = options || {};
    const layout = chartStyle.normalizeLegendLayout(opts.legendLayout);
    const rawEntries = Array.isArray(opts.entries) ? opts.entries : [];
    const defaultFill = typeof opts.defaultFill === 'string' ? opts.defaultFill : chartStyle.TEXT_COLOR;
    const defaultStroke = typeof opts.defaultStroke === 'string' ? opts.defaultStroke : 'none';
    const textColor = (typeof opts.textColor === 'string' && opts.textColor.trim())
      ? opts.textColor
      : chartStyle.TEXT_COLOR;
    const defaultStrokeWidth = Number.isFinite(opts.strokeWidth) ? Number(opts.strokeWidth) : 0;
    const normalizedEntries = [];
    rawEntries.forEach((entry, index) => {
      if(!entry || entry.membership === 'absent'){ return; }
      const labelRaw = entry.label ?? entry.name ?? entry.title ?? '';
      const label = labelRaw == null ? '' : String(labelRaw);
      const fill = typeof entry.fill === 'string' ? entry.fill : (typeof entry.color === 'string' ? entry.color : defaultFill);
      const stroke = typeof entry.stroke === 'string' ? entry.stroke : (typeof entry.border === 'string' ? entry.border : defaultStroke);
      const strokeWidth = Number.isFinite(entry.strokeWidth) ? Number(entry.strokeWidth) : defaultStrokeWidth;
      const keyRaw = entry.key ?? entry.id ?? label;
      const key = keyRaw == null ? '' : String(keyRaw);
      const editable = entry.editable === true;
      const seriesIndex = Number.isInteger(entry.seriesIndex) ? entry.seriesIndex : null;
      const plotObjectIdRaw = entry.plotObjectId ?? entry.plotId ?? entry.objectId;
      const plotObjectId = plotObjectIdRaw == null ? null : String(plotObjectIdRaw).trim() || null;
      const swatch = entry.swatch && typeof entry.swatch === 'object'
        ? entry.swatch
        : null;
      const fontKey = Shared.datasetPresentation?.legendOccurrences.resolveFontKey(entry, index, opts.fontStyles)
        || `legend-${index}`;
      normalizedEntries.push({ label, fill, stroke, strokeWidth, sourceIndex: index, key, editable, seriesIndex, plotObjectId, swatch, raw: entry, fontKey });
    });
    const baseFontSize = Math.max(4, Number(opts.fontSize) || 12);
    // Occurrence-authored typography must also reserve its measured space
    // in the ordinary automatic layout. Unproven historical slot styles
    // retain their previous rendering until their identity is qualified.
    const textGeometry = layout?.labelWidthPx != null || layout?.lineSpacingPx != null
      || normalizedEntries.some(entry=>Object.hasOwn(opts.fontStyles || {},entry.fontKey)
        && Shared.datasetPresentation?.legendOccurrences.parseFontKey(entry.fontKey));
    const legendFont = textGeometry ? chartStyle.resolveScopedLabelMeasureFont({
      styles:opts.fontStyles,collection:'legend',fallbackPx:baseFontSize,svgBox:opts.svgBox
    }) : null;
    const fontSize = legendFont?.fontSizePx ?? baseFontSize;
    const rowGap = layout?.rowGapPx ?? (Number.isFinite(opts.rowGap) ? Number(opts.rowGap) : Math.max(4, Math.round(fontSize * 0.3)));
    // Keep legend symbols compact by default while scaling with legend font size.
    const swatchSize = Number.isFinite(opts.swatchSize) ? Number(opts.swatchSize) : Math.max(4, Math.round(fontSize * 0.6));
    const rectangularSwatch = opts.swatchShape === 'rectangle';
    const hasLineMarkerSwatch = normalizedEntries.some(entry => entry.swatch?.type === 'line-marker');
    const defaultSwatchWidth = rectangularSwatch
      ? Math.max(12, Math.round(fontSize * 1.15))
      : hasLineMarkerSwatch
      ? Math.max(swatchSize, Math.round(fontSize * 1.6))
      : swatchSize;
    const defaultSwatchHeight = rectangularSwatch ? Math.max(6, Math.round(fontSize * 0.55)) : swatchSize;
    const sampleWidth = layout?.sampleWidthPx ?? (Number.isFinite(opts.swatchWidth) ? Math.max(1, Number(opts.swatchWidth)) : defaultSwatchWidth);
    const sampleHeight = Number.isFinite(opts.swatchHeight) ? Math.max(1, Number(opts.swatchHeight)) : defaultSwatchHeight;
    // Sample length and the allocated slot are separate quantities. A large
    // plotted marker may extend past its connection sample without obscuring
    // either the label or the neighboring row.
    const matchedMarkerRadius = entry => {
      if(!layout?.matchMarkers) return null;
      const marker = entry.swatch?.type === 'line-marker' ? entry.swatch.marker : entry.raw;
      const radius = entry.swatch?.type === 'line-marker' ? marker?.radius : marker?.markerRadius;
      return marker?.visible !== false && Number.isFinite(radius) && radius >= 0 ? radius : null;
    };
    const maxMarkerExtent = normalizedEntries.reduce((extent, entry) => {
      const radius = matchedMarkerRadius(entry);
      if(radius == null || radius === 0) return extent;
      const marker = entry.swatch?.type === 'line-marker' ? entry.swatch.marker : entry.raw;
      const stroke = Number.isFinite(marker?.strokeWidth) ? Math.max(0, marker.strokeWidth) : entry.strokeWidth;
      const half = marker?.fixedSize === true
        ? symbolGeometry.fixedMarkerHalfExtent(marker.shape,radius)
        : symbolGeometry.resolveEqualAreaHalfExtent(marker?.shape,radius);
      return Math.max(extent, 2 * half + stroke);
    }, 0);
    const swatchWidth = Math.max(sampleWidth, maxMarkerExtent);
    const swatchHeight = Math.max(sampleHeight, maxMarkerExtent);
    const swatchGap = layout?.sampleGapPx ?? (Number.isFinite(opts.swatchGap) ? Number(opts.swatchGap) : Math.max(8, Math.round(fontSize * 0.4)));
    const minWidth = Number.isFinite(opts.minWidth) ? Number(opts.minWidth) : Math.max(60, Math.round(fontSize * 5.5));
    const columnGap = Number.isFinite(opts.columnGap)
      ? Math.max(0, Number(opts.columnGap))
      : Math.max(LEGEND_LAYOUT_CONSTANTS.minColumnGapPx, Math.round(fontSize * LEGEND_LAYOUT_CONSTANTS.columnGapScale));
    const fontForMeasure = legendFont?.fontSpec || chartStyle.makeFont(fontSize);
    const labelLineSpacing = layout?.lineSpacingPx ?? fontSize * 1.2;
    let maxLabelWidth = 0;
    normalizedEntries.forEach(entry => {
      // The rendered legend text is registered under this same per-entry
      // font key by Line and Scatter. Selection scope overrides collection
      // scope, including for wrapping and vertical allocation.
      const entryFont = textGeometry ? chartStyle.resolveScopedLabelMeasureFont({
        styles: opts.fontStyles, collection: 'legend', role: entry.fontKey, fallbackPx: baseFontSize,
        svgBox: opts.svgBox
      }) : null;
      const measureFont = entryFont?.fontSpec ?? fontForMeasure;
      entry.labelFontSize = entryFont?.fontSizePx ?? fontSize;
      const fontControls = Shared.fontControls;
      const runs = entryFont?.inlineSegments?.length && fontControls?.resolveInlineTextRuns
        ? (text,start)=>fontControls.resolveInlineTextRuns(text,entryFont.inlineSegments,start) : null;
      const runSize = style=>fontControls.resolveInlineRunFontSize(style,entryFont.fontSizePx);
      const measure = runs ? (text,start)=>runs(text,start).reduce((sum,run)=>{
        const style = run.style;
        const font = style ? `${style.fontStyle || entryFont.fontStyle} ${style.fontWeight || entryFont.fontWeight} ${runSize(style)}px ${style.fontFamily || entryFont.fontFamily}` : measureFont;
        return sum + chartStyle.measureText(run.text,font);
      },0) : text=>chartStyle.measureText(text,measureFont);
      if(runs){
        // A larger authored inline run must reserve its real row height,
        // even when the parent entry's ordinary font size is smaller.
        entry.labelFontSize = runs(entry.label,0).reduce((size,run)=>Math.max(size,runSize(run.style)),entry.labelFontSize);
      }
      entry.labelLineSpacing = layout?.lineSpacingPx ?? entry.labelFontSize * 1.2;
      entry.labelRanges = legendLabelRanges(entry.label, layout?.labelWidthPx, measure);
      entry.labelLines = entry.labelRanges.map(line => line.text);
      entry.labelContentHeight = entry.labelFontSize + (entry.labelLines.length - 1) * entry.labelLineSpacing;
      entry.labelFirstLineOffset = -(entry.labelLines.length - 1) * entry.labelLineSpacing / 2;
      if(runs && entryFont.inlineSegments.some(segment=>['sub','super'].includes(segment.style?.baselineShift))){
        const bounds = fontControls.measureInlineLineBounds(entry.labelRanges, entryFont);
        if(bounds?.length){
          if(layout?.lineSpacingPx == null){
            // Maintain normal leading, but allow for opposite script shifts
            // on adjacent lines. An authored explicit pitch remains exact.
            const leading = entry.labelFontSize * 0.2;
            for(let i=1;i<bounds.length;i++){
              entry.labelLineSpacing = Math.max(entry.labelLineSpacing, bounds[i-1].bottom - bounds[i].top + leading);
            }
          }
          const top = Math.min(...bounds.map((box,i)=>box.top + i * entry.labelLineSpacing));
          const bottom = Math.max(...bounds.map((box,i)=>box.bottom + i * entry.labelLineSpacing));
          entry.labelContentHeight = Math.max(entry.labelFontSize + (bounds.length - 1) * entry.labelLineSpacing, bottom - top);
          entry.labelFirstLineOffset = -(top + bottom) / 2;
        }
      }
      const lineWidths = entry.labelRanges
        .map(line => measure(line.text,line.start))
        .filter(Number.isFinite);
      const width = Math.max(0, ...lineWidths);
      entry.labelWidth = Number.isFinite(width) ? width : 0;
      if(Number.isFinite(width) && width > maxLabelWidth){
        maxLabelWidth = width;
      }
    });
    // Keep row spacing large enough for either text or swatch content to avoid overlap at small fonts.
    const rowContentHeight = normalizedEntries.reduce((height, entry) => Math.max(height,
      entry.labelContentHeight
    ), Math.max(fontSize, swatchHeight));
    const rowHeight = layout?.rowPitchPx != null
      ? Math.max(rowContentHeight, layout.rowPitchPx) : rowContentHeight + rowGap;
    const baselineOffset = Number.isFinite(opts.baselineOffset) ? Number(opts.baselineOffset) : 0;
    const textCenterOffset = rowContentHeight / 2;
    const swatchOffsetY = opts.swatchAlign === 'first-line'
      ? (fontSize - swatchHeight) / 2
      : (rowContentHeight - swatchHeight) / 2;
    const requestedMaxHeight = Number(opts.maxHeight);
    const maxHeight = Number.isFinite(requestedMaxHeight) && requestedMaxHeight > 0
      ? requestedMaxHeight
      : Infinity;
    const requestedMaximumRows = Number.isFinite(maxHeight)
      ? Math.max(1, Math.floor(Math.max(0, maxHeight - baselineOffset - rowContentHeight) / rowHeight) + 1)
      : Math.max(1, normalizedEntries.length);
    // A graph can be resized below the height of one complete legend row. In
    // that state, turning every entry into a separate column makes the legend
    // wider than the graph and feeds that width back into the SVG envelope.
    // Let the legend extend vertically instead; the content-envelope pass will
    // reserve that height without changing the user's graph frame.
    const maximumRows = Number.isFinite(maxHeight) && normalizedEntries.length > 1 && requestedMaximumRows < 2
      ? normalizedEntries.length
      : requestedMaximumRows;
    const columnCount = normalizedEntries.length ? Math.ceil(normalizedEntries.length / maximumRows) : 0;
    const rowsPerColumn = columnCount ? Math.ceil(normalizedEntries.length / columnCount) : 0;
    const columnWidths = Array.from({ length: columnCount }, () => minWidth);
    normalizedEntries.forEach((entry, index) => {
      const columnIndex = Math.floor(index / rowsPerColumn);
      columnWidths[columnIndex] = Math.max(columnWidths[columnIndex], swatchWidth + swatchGap + entry.labelWidth);
    });
    const columnOffsets = [];
    let width = 0;
    columnWidths.forEach((columnWidth, index) => {
      columnOffsets.push(width);
      width += columnWidth;
      if(index < columnWidths.length - 1){
        width += columnGap;
      }
    });
    const renderedRows = normalizedEntries.length ? Math.min(rowsPerColumn, normalizedEntries.length) : 0;
    const height = renderedRows ? baselineOffset + (renderedRows - 1) * rowHeight + rowContentHeight : 0;
    const visibleEntryCount = normalizedEntries.filter(entry => entry.raw.membership !== 'hidden').length;
    const applyLegendIdentity = (node, entry, idx, role) => {
      if(entry.key){
        node.dataset.legendKey = entry.key;
      }
      if(entry.plotObjectId){
        node.dataset.plotObjectId = String(entry.plotObjectId);
      }
      if(role){
        node.dataset[role] = '1';
      }
      node.dataset.legendIndex = String(idx);
      return node;
    };
    const createLegendMarker = (doc, entry, idx, options) => {
      const markerOptions = options || {};
      const rawShape = markerOptions.shape ?? entry?.raw?.shape;
      const shape = typeof rawShape === 'string' ? rawShape : 'square';
      const centerX = Number.isFinite(markerOptions.centerX) ? markerOptions.centerX : swatchWidth / 2;
      const centerY = Number.isFinite(markerOptions.centerY) ? markerOptions.centerY : 0;
      const radius = Number.isFinite(markerOptions.radius)
        ? Math.max(markerOptions.physicalSizing ? 0 : 1, markerOptions.radius)
        : Math.max(1, Math.min(swatchWidth, swatchHeight) * 0.42);
      const markerFill = typeof markerOptions.fill === 'string' ? markerOptions.fill : entry.fill;
      const markerStroke = typeof markerOptions.stroke === 'string' ? markerOptions.stroke : entry.stroke;
      const markerStrokeWidth = Number.isFinite(markerOptions.strokeWidth)
        ? Math.max(0, Number(markerOptions.strokeWidth))
        : Math.max(0, entry.strokeWidth);
      const markerOpacity = Number.isFinite(markerOptions.opacity)
        ? Math.max(0, Math.min(1, Number(markerOptions.opacity)))
        : 1;
      let node = null;
      if(markerOptions.fixedSize === true){
        node = symbolGeometry.createXYMarkerNode(doc,shape,centerX,centerY,radius,{fixed:true});
      }else if(shape === 'circle'){
        node = doc.createElementNS(NS, 'circle');
        node.setAttribute('cx', String(centerX));
        node.setAttribute('cy', String(centerY));
        node.setAttribute('r', String(radius));
      }else if(shape === 'triangle' || shape === 'triangle-up' || shape === 'triangle-down'){
        node = doc.createElementNS(NS, 'path');
        const direction = shape === 'triangle-down' ? -1 : 1;
        const d = `M ${centerX} ${centerY - direction * radius} L ${centerX + radius} ${centerY + direction * radius} L ${centerX - radius} ${centerY + direction * radius} Z`;
        node.setAttribute('d', d);
      }else if(shape === 'diamond'){
        node = doc.createElementNS(NS, 'path');
        const halfExtent = symbolGeometry.resolveEqualAreaHalfExtent(shape, radius);
        const d = `M ${centerX} ${centerY - halfExtent} L ${centerX + halfExtent} ${centerY} L ${centerX} ${centerY + halfExtent} L ${centerX - halfExtent} ${centerY} Z`;
        node.setAttribute('d', d);
      }else if(shape === 'cross'){
        node = doc.createElementNS(NS, 'path');
        const half = radius;
        const bar = Math.max((radius * 2) / 3, 2);
        const hb = bar / 2;
        const top = centerY - half;
        const bottom = centerY + half;
        const left = centerX - half;
        const right = centerX + half;
        const d = [
          `M ${left} ${top + hb}`,
          `L ${left + hb} ${top}`,
          `L ${centerX} ${centerY - hb}`,
          `L ${right - hb} ${top}`,
          `L ${right} ${top + hb}`,
          `L ${centerX + hb} ${centerY}`,
          `L ${right} ${bottom - hb}`,
          `L ${right - hb} ${bottom}`,
          `L ${centerX} ${centerY + hb}`,
          `L ${left + hb} ${bottom}`,
          `L ${left} ${bottom - hb}`,
          `L ${centerX - hb} ${centerY}`,
          'Z'
        ].join(' ');
        node.setAttribute('d', d);
      }else if(shape === 'plus'){
        node = doc.createElementNS(NS, 'path');
        const half = radius;
        const bar = Math.max((radius * 2) / 3, 2);
        const halfBar = bar / 2;
        const d = `M ${centerX - halfBar} ${centerY - half} H ${centerX + halfBar} V ${centerY - halfBar} H ${centerX + half} V ${centerY + halfBar} H ${centerX + halfBar} V ${centerY + half} H ${centerX - halfBar} V ${centerY + halfBar} H ${centerX - half} V ${centerY - halfBar} H ${centerX - halfBar} Z`;
        node.setAttribute('d', d);
      }else if(symbolGeometry.isCenteredShape(shape)){
        node = doc.createElementNS(NS,'path');
        node.setAttribute('d',symbolGeometry.centeredPath(shape,centerX,centerY,radius));
      }else if(shape === 'asterisk'){
        node = doc.createElementNS(NS,'path');
        node.setAttribute('d',symbolGeometry.asteriskPath(centerX,centerY,radius));
      }else if(shape === 'star'){
        node = doc.createElementNS(NS, 'path');
        const outer = Math.max(radius, 1);
        const inner = Math.max(outer * 0.45, 1);
        const points = [];
        for(let i = 0; i < 5; i += 1){
          const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
          points.push({ x: centerX + Math.cos(a) * outer, y: centerY + Math.sin(a) * outer });
          const b = a + Math.PI / 5;
          points.push({ x: centerX + Math.cos(b) * inner, y: centerY + Math.sin(b) * inner });
        }
        const d = points.map((pt, pointIdx) => `${pointIdx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ') + ' Z';
        node.setAttribute('d', d);
      }else if(shape === 'rect' || shape === 'rectangle'){
        node = doc.createElementNS(NS, 'rect');
        if(markerOptions.legacySizing === true){
          node.setAttribute('x', '0');
          node.setAttribute('y', String(centerY - (swatchHeight / 2)));
          node.setAttribute('width', String(swatchWidth));
          node.setAttribute('height', String(swatchHeight));
        }else{
          node.setAttribute('x', String(centerX - radius));
          node.setAttribute('y', String(centerY - radius));
          node.setAttribute('width', String(radius * 2));
          node.setAttribute('height', String(radius * 2));
        }
      }else{
        node = doc.createElementNS(NS, 'rect');
        if(markerOptions.legacySizing === true){
          node.setAttribute('x', '0');
          node.setAttribute('y', String(centerY - (swatchSize / 2)));
          node.setAttribute('width', String(swatchSize));
          node.setAttribute('height', String(swatchSize));
        }else{
          node.setAttribute('x', String(centerX - radius));
          node.setAttribute('y', String(centerY - radius));
          node.setAttribute('width', String(radius * 2));
          node.setAttribute('height', String(radius * 2));
        }
      }
      node.setAttribute('fill', markerFill);
      if(Number.isFinite(markerOptions.fillOpacity) || Number.isFinite(markerOptions.strokeOpacity)){
        node.setAttribute('fill-opacity', String(Math.max(0,Math.min(1,markerOptions.fillOpacity ?? markerOpacity))));
        node.setAttribute('stroke-opacity', String(Math.max(0,Math.min(1,markerOptions.strokeOpacity ?? markerOpacity))));
      }else node.setAttribute('opacity', String(markerOpacity));
      const effectiveStrokeWidth = markerStrokeWidth > 0 ? markerStrokeWidth : 0;
      if(effectiveStrokeWidth > 0){
        node.setAttribute('stroke', markerStroke || markerFill);
        node.setAttribute('stroke-width', effectiveStrokeWidth);
      }else if(markerStroke){
        node.setAttribute('stroke', markerStroke);
        node.setAttribute('stroke-width', '0');
      }
      return node;
    };
    const createLegendSwatch = (doc, entry, idx, swatchCenterY) => {
      if(entry.swatch?.type === 'line-marker'){
        const swatch = doc.createElementNS(NS, 'g');
        applyLegendIdentity(swatch, entry, idx, 'legendSwatch');
        const lineOptions = entry.swatch.line && typeof entry.swatch.line === 'object'
          ? entry.swatch.line
          : {};
        const markerOptions = entry.swatch.marker && typeof entry.swatch.marker === 'object'
          ? entry.swatch.marker
          : {};
        const areaOptions=entry.swatch.area;
        if(areaOptions?.visible===true){
          const area=doc.createElementNS(NS,'rect');
          area.setAttribute('x',String((swatchWidth - sampleWidth) / 2));
          area.setAttribute('y',String(swatchCenterY-sampleHeight/2));
          area.setAttribute('width',String(sampleWidth));
          area.setAttribute('height',String(sampleHeight));
          area.setAttribute('fill',areaOptions.color || entry.fill);
          area.setAttribute('fill-opacity',String(Math.max(0,Math.min(1,areaOptions.opacity))));
          area.setAttribute('stroke','none');
          applyLegendIdentity(area,entry,idx,'legendArea');
          swatch.appendChild(area);
        }
        if(lineOptions.visible !== false){
          const line = doc.createElementNS(NS, 'line');
          line.setAttribute('x1', String((swatchWidth - sampleWidth) / 2));
          line.setAttribute('x2', String((swatchWidth + sampleWidth) / 2));
          line.setAttribute('y1', String(swatchCenterY));
          line.setAttribute('y2', String(swatchCenterY));
          line.setAttribute('stroke', typeof lineOptions.stroke === 'string' ? lineOptions.stroke : entry.fill);
          line.setAttribute('stroke-width', String(
            Number.isFinite(lineOptions.strokeWidth) ? Math.max(0, Number(lineOptions.strokeWidth)) : Math.max(1, entry.strokeWidth)
          ));
          line.setAttribute('stroke-opacity', String(
            Number.isFinite(lineOptions.opacity) ? Math.max(0, Math.min(1, Number(lineOptions.opacity))) : 1
          ));
          if(typeof lineOptions.dasharray === 'string' && lineOptions.dasharray.trim()){
            line.setAttribute('stroke-dasharray', lineOptions.dasharray.trim());
          }
          applyLegendIdentity(line, entry, idx, 'legendLine');
          swatch.appendChild(line);
        }
        const physicalRadius = matchedMarkerRadius(entry);
        if(markerOptions.visible !== false && physicalRadius !== 0){
          const marker = createLegendMarker(doc, entry, idx, {
            ...markerOptions,
            centerX: swatchWidth / 2,
            centerY: swatchCenterY,
            radius: physicalRadius ?? Math.max(1, Math.min(sampleHeight, swatchSize) * 0.42),
            physicalSizing: physicalRadius !== null,
            fixedSize: physicalRadius !== null && markerOptions.fixedSize === true
          });
          applyLegendIdentity(marker, entry, idx, 'legendMarker');
          swatch.appendChild(marker);
        }
        return swatch;
      }
      const physicalRadius = matchedMarkerRadius(entry);
      const marker = physicalRadius === 0 ? doc.createElementNS(NS, 'g') : createLegendMarker(doc, entry, idx, {
        shape: entry.raw.shape ?? opts.swatchShape,
        fillOpacity: entry.raw.fillOpacity,
        strokeOpacity: entry.raw.strokeOpacity,
        centerX: swatchWidth / 2,
        centerY: swatchCenterY,
        radius: physicalRadius,
        physicalSizing: physicalRadius !== null,
        fixedSize: physicalRadius !== null && entry.raw.fixedSize === true,
        legacySizing: physicalRadius === null
      });
      applyLegendIdentity(marker, entry, idx, 'legendSwatch');
      return marker;
    };
    const renderer = {
      entries: normalizedEntries,
      visibleEntryCount,
      width: visibleEntryCount ? width : 0,
      height: visibleEntryCount ? height : 0,
      fontSize,
      rowGap,
      rowHeight,
      rowContentHeight,
      labelLineSpacing,
      swatchSize,
      swatchWidth,
      swatchHeight,
      sampleWidth,
      swatchGap,
      baselineOffset,
      sampleAnchor: {x:(swatchWidth-sampleWidth)/2,y:baselineOffset+swatchOffsetY+swatchHeight/2},
      minWidth,
      maxLabelWidth,
      maxHeight: Number.isFinite(maxHeight) ? maxHeight : null,
      columnGap,
      columnCount,
      rowsPerColumn,
      columnWidths,
      draw(svg, position){
        if(!svg || typeof svg.appendChild !== 'function'){
          console.warn('chartStyle.createLegendRenderer.draw skipped: invalid svg target');
          return null;
        }
        if(!visibleEntryCount){
          return null;
        }
        const doc = svg.ownerDocument || global.document;
        const group = doc.createElementNS(NS, 'g');
        const posX = Number.isFinite(position?.x) ? Number(position.x) : 0;
        const posY = Number.isFinite(position?.y) ? Number(position.y) : 0;
        const canonicalX = Number.isFinite(position?.canonicalX) ? Number(position.canonicalX) : posX;
        const canonicalY = Number.isFinite(position?.canonicalY) ? Number(position.canonicalY) : posY;
        group.setAttribute('transform', `translate(${posX},${posY})`);
        // Preserve the renderer-owned origin separately from the transform. Legend
        // dragging may later replace the transform, while viewport finalization
        // still needs a reliable fallback when SVG transform APIs are unavailable.
        group.dataset.legendOriginX = String(posX);
        group.dataset.legendOriginY = String(posY);
        group.dataset.legendCanonicalOriginX = String(canonicalX);
        group.dataset.legendCanonicalOriginY = String(canonicalY);
        group.dataset.legendSampleAnchorX = String(renderer.sampleAnchor.x);
        group.dataset.legendSampleAnchorY = String(renderer.sampleAnchor.y);
        group.dataset.legendColumnCount = String(columnCount);
        group.dataset.legendRowsPerColumn = String(rowsPerColumn);
        const pitches=normalizedEntries.map(entry=>entry.labelLineSpacing);
        const effectiveDimensions={sampleWidthPx:sampleWidth,sampleGapPx:swatchGap,
          rowGapPx:rowHeight-rowContentHeight,rowPitchPx:rowHeight,labelWidthPx:layout?.labelWidthPx??null,
          lineSpacingPx:pitches.length&&pitches.every(pitch=>pitch===pitches[0])?pitches[0]:null};
        for(const [key,value] of Object.entries(effectiveDimensions)){
          if(Number.isFinite(value)) group.dataset['legendEffective'+key[0].toUpperCase()+key.slice(1)]=String(value);
        }
        // Persist renderer-owned local bounds so shared legend decoration can be
        // reconstructed deterministically in DOM environments where getBBox() is
        // unavailable (tests, cached/reopened SVG before layout is ready).
        group.dataset.legendContentX = '0';
        group.dataset.legendContentY = '0';
        group.dataset.legendContentWidth = String(width);
        group.dataset.legendContentHeight = String(height);
        group.dataset.legendContentFontSize = String(fontSize);
        markLegendViewportContent(group);
        normalizedEntries.forEach((entry, idx) => {
          if(entry.raw.membership === 'hidden') return;
          const columnIndex = Math.floor(idx / rowsPerColumn);
          const rowIndex = idx % rowsPerColumn;
          const columnX = columnOffsets[columnIndex] || 0;
          const rowStartY = rowIndex * rowHeight + baselineOffset;
          const textCenterY = rowStartY + textCenterOffset;
          const swatchCenterY = rowStartY + swatchOffsetY + (swatchHeight / 2);
          const swatch = createLegendSwatch(doc, entry, entry.sourceIndex, swatchCenterY);
          if(columnX){
            swatch.setAttribute('transform', `translate(${columnX},0)`);
          }
          if(entry.editable && typeof opts.onSwatchClick === 'function'){
            swatch.style.cursor = 'pointer';
            swatch.addEventListener('click', (evt) => {
              opts.onSwatchClick({
                event: evt,
                entry,
                index: entry.sourceIndex,
                swatch,
                textNode: null,
                renderer,
                svg
              });
            });
          }
          group.appendChild(swatch);
          if(entry.raw.fillPattern && swatch.localName === 'rect'){
            Shared.fillPatterns?.apply(svg, swatch, entry.raw.fillPattern, { color: entry.raw.fillPatternColor });
          }
          const text = doc.createElementNS(NS, 'text');
          text.dataset.legendFontIndex = String(entry.sourceIndex);
          text.dataset.legendFontKey = entry.fontKey;
          text.setAttribute('x', columnX + swatchWidth + swatchGap);
          text.setAttribute('y', textCenterY + entry.labelFirstLineOffset);
          text.setAttribute('font-size', fontSize);
          text.setAttribute('fill', textColor);
          text.setAttribute('dominant-baseline', 'middle');
          if(entry.labelLines.length > 1){
            text.setAttribute('aria-label', entry.label.replace(/\r\n|\n|\r/g, ' '));
            text.dataset.fontPreserveStructure = 'children';
            text.dataset.fontStructureSource = entry.label;
            entry.labelRanges.forEach((line, lineIndex) => {
              const tspan = doc.createElementNS(NS, 'tspan');
              tspan.setAttribute('x', columnX + swatchWidth + swatchGap);
              tspan.setAttribute('dy', lineIndex === 0 ? '0' : String(entry.labelLineSpacing));
              tspan.dataset.fontStructurePart = 'line';
              tspan.dataset.fontStructureText = line.text;
              tspan.dataset.fontStructureStart = String(line.start);
              tspan.textContent = line.text;
              text.appendChild(tspan);
            });
          }else{
            text.textContent = entry.labelLines[0] || '';
          }
          if(entry.editable && typeof opts.onSwatchClick === 'function'){
            text.dataset.legendIndex = String(entry.sourceIndex);
            if(entry.key){ text.dataset.legendKey = entry.key; }
          }
          group.appendChild(text);
        });
        svg.appendChild(group);
        return group;
      }
    };
    return renderer;
  };

  chartStyle.computeLegendLayout = function computeLegendLayout(options){
    const opts = options || {};
    const requestedViewportHeight = Number(opts.viewportHeight);
    const requestedMaxHeight = Number(opts.maxHeight);
    const requestedFontSize = Math.max(4, Number(opts.fontSize) || 12);
    const defaultVerticalReserve = Math.max(
      LEGEND_LAYOUT_CONSTANTS.minVerticalReservePx,
      Math.round(requestedFontSize * LEGEND_LAYOUT_CONSTANTS.verticalReserveScale)
    );
    const verticalReserve = Number.isFinite(Number(opts.verticalReserve))
      ? Math.max(0, Number(opts.verticalReserve))
      : defaultVerticalReserve;
    const maxHeight = opts.orderedScale === true ? undefined
      : Number.isFinite(requestedMaxHeight) && requestedMaxHeight > 0
      ? requestedMaxHeight
      : (Number.isFinite(requestedViewportHeight) && requestedViewportHeight > 0
        ? Math.max(requestedFontSize, requestedViewportHeight - verticalReserve)
        : undefined);
    const renderer = chartStyle.createLegendRenderer({
      entries: opts.entries,
      fontSize: opts.fontSize,
      strokeWidth: opts.strokeWidth,
      swatchShape: opts.swatchShape,
      swatchSize: opts.swatchSize,
      swatchWidth: opts.swatchWidth,
      swatchHeight: opts.swatchHeight,
      swatchGap: opts.swatchGap,
      swatchAlign: opts.swatchAlign,
      rowGap: opts.rowGap,
      legendLayout: opts.legendLayout,
      fontStyles: opts.fontStyles,
      svgBox: opts.svgBox,
      minWidth: opts.minWidth,
      maxHeight,
      columnGap: opts.columnGap,
      baselineOffset: opts.baselineOffset,
      textColor: opts.textColor,
      onSwatchClick: opts.onSwatchClick
    });
    const entryCount = renderer.visibleEntryCount;
    const fontSize = renderer.fontSize;
    const gapScale = Number.isFinite(opts.gapScale) ? opts.gapScale : LEGEND_LAYOUT_CONSTANTS.gapScale;
    const minGapPx = Number.isFinite(opts.minGapPx) ? opts.minGapPx : LEGEND_LAYOUT_CONSTANTS.minGapPx;
    const legendGapPx = entryCount ? Math.max(minGapPx, Math.round(fontSize * gapScale)) : 0;
    const legendWidthForMargin = entryCount ? renderer.width + legendGapPx : 0;
    const guardPaddingPx = Number.isFinite(opts.guardPaddingPx)
      ? Math.max(0, opts.guardPaddingPx)
      : LEGEND_LAYOUT_CONSTANTS.guardPaddingPx;
    const basePlotWidth = Number.isFinite(opts.basePlotWidth)
      ? Math.max(0, opts.basePlotWidth)
      : LEGEND_LAYOUT_CONSTANTS.basePlotMinWidth;
    const minSvgWidth = entryCount ? basePlotWidth + legendWidthForMargin + guardPaddingPx : basePlotWidth;
    return {
      renderer,
      legendGapPx,
      legendWidthForMargin,
      minSvgWidth,
      basePlotWidth,
      guardPaddingPx
    };
  };

  chartStyle.computeGraphContentViewport = function computeGraphContentViewport(options){
    const opts = options || {};
    const rawBaseWidth = Number(opts.baseWidth);
    const rawBaseHeight = Number(opts.baseHeight);
    const rawRightWidth = Number(opts.rightWidth ?? opts.legendWidth);
    const rawBottomHeight = Number(opts.bottomHeight);
    const rawLeftWidth = Number(opts.leftWidth);
    const rawTopHeight = Number(opts.topHeight);
    const rawMinimumWidth = Number(opts.minimumWidth);
    const baseWidth = Number.isFinite(rawBaseWidth) && rawBaseWidth > 0 ? rawBaseWidth : 1;
    const baseHeight = Number.isFinite(rawBaseHeight) && rawBaseHeight > 0 ? rawBaseHeight : 1;
    const requestedRightWidth = Number.isFinite(rawRightWidth) && rawRightWidth > 0 ? rawRightWidth : 0;
    const requestedBottomHeight = Number.isFinite(rawBottomHeight) && rawBottomHeight > 0 ? rawBottomHeight : 0;
    const requestedLeftWidth = Number.isFinite(rawLeftWidth) && rawLeftWidth > 0 ? rawLeftWidth : 0;
    const requestedTopHeight = Number.isFinite(rawTopHeight) && rawTopHeight > 0 ? rawTopHeight : 0;
    const minimumWidth = Number.isFinite(rawMinimumWidth) && rawMinimumWidth > 0 ? rawMinimumWidth : 0;
    const contentBounds = opts.contentBounds && typeof opts.contentBounds === 'object' ? opts.contentBounds : {};
    const suppliedMinX = Number(contentBounds.minX);
    const suppliedMinY = Number(contentBounds.minY);
    const suppliedMaxX = Number(contentBounds.maxX);
    const suppliedMaxY = Number(contentBounds.maxY);
    const minX = Math.min(0, -requestedLeftWidth, Number.isFinite(suppliedMinX) ? suppliedMinX : 0);
    const minY = Math.min(0, -requestedTopHeight, Number.isFinite(suppliedMinY) ? suppliedMinY : 0);
    const maxX = Math.max(baseWidth + requestedRightWidth, minimumWidth, Number.isFinite(suppliedMaxX) ? suppliedMaxX : baseWidth);
    const maxY = Math.max(baseHeight + requestedBottomHeight, Number.isFinite(suppliedMaxY) ? suppliedMaxY : baseHeight);
    const width = maxX - minX;
    const height = maxY - minY;
    const leftWidth = Math.max(0, -minX);
    const topHeight = Math.max(0, -minY);
    const rightWidth = Math.max(0, maxX - baseWidth);
    const bottomHeight = Math.max(0, maxY - baseHeight);
    return {
      baseWidth,
      baseHeight,
      minX,
      minY,
      maxX,
      maxY,
      rightWidth,
      bottomHeight,
      leftWidth,
      topHeight,
      legendWidth: requestedRightWidth,
      extensionWidth: leftWidth + rightWidth,
      extensionHeight: topHeight + bottomHeight,
      width,
      height,
      baseOffsetX: leftWidth,
      baseOffsetY: topHeight
    };
  };

  chartStyle.computeLegendViewport = function computeLegendViewport(options){
    return chartStyle.computeGraphContentViewport(options);
  };

  // Browser glyph bounds depend on display magnification, even when getBBox
  // returns user coordinates. Measure the staged graph at one CSS pixel per
  // user unit so the logical content envelope is independent of Fit mode and
  // the previous frame. Only synchronous measurements run inside this scope;
  // the original inline presentation (including its priorities) is restored
  // exactly before publishing anything to the owning graph.
  function measureAtCanonicalSvgScale(svg, measure){
    const viewBox = svg?.viewBox?.baseVal;
    if(!viewBox || !(viewBox.width > 0) || !(viewBox.height > 0)
      || !svg.style || typeof svg.getScreenCTM !== 'function') return measure();
    const before = svg.getScreenCTM();
    // Ordinary graph roots are axis aligned. Hidden/unmounted roots and other
    // coordinate systems retain the existing measurement behavior.
    const hasAxisAlignedScale = matrix => matrix && matrix.a > 0 && matrix.d > 0
      && Math.abs(matrix.b) < 1e-8 && Math.abs(matrix.c) < 1e-8;
    if(!hasAxisAlignedScale(before)) return measure();
    const style = svg.style;
    const measurementStyle = {
      width: `${viewBox.width}px`, height: `${viewBox.height}px`,
      'max-width': 'none', 'max-height': 'none', flex: 'none',
      transform: 'none', 'transform-origin': '0 0'
    };
    const original = Object.keys(measurementStyle).map(key => ({
      key, value: style.getPropertyValue(key), priority: style.getPropertyPriority(key)
    }));
    const hadStyle = svg.hasAttribute('style');
    try{
      Object.entries(measurementStyle).forEach(([key, value]) => style.setProperty(key, value, 'important'));
      const matrix = svg.getScreenCTM();
      if(hasAxisAlignedScale(matrix)){
        style.setProperty('transform', `scale(${1 / matrix.a},${1 / matrix.d})`, 'important');
      }
      return measure();
    }finally{
      original.forEach(({ key, value, priority }) => {
        if(value) style.setProperty(key, value, priority);
        else style.removeProperty(key);
      });
      if(!hadStyle && !style.length) svg.removeAttribute('style');
    }
  }

  // Prefer live SVG user-unit bounds; use renderer metadata only when live bounds are unavailable.
  function measureRenderedLegendBounds(legendNode){
    if(!legendNode){ return null; }
    try{
      if(typeof legendNode.getBBox === 'function'){
        const bounds = legendNode.getBBox();
        const x = Number(bounds?.x);
        const y = Number(bounds?.y);
        const width = Number(bounds?.width);
        const height = Number(bounds?.height);
        if([x, y, width, height].every(Number.isFinite) && width >= 0 && height >= 0
          && (width > 0 || height > 0)){
          return { x, y, width, height };
        }
      }
    }catch(err){
      debugLog('Debug: chartStyle.measureRenderedLegendBounds fallback', {
        error: err?.message || String(err)
      });
    }
    const bounds = {
      x: Number(legendNode.dataset?.legendContentX),
      y: Number(legendNode.dataset?.legendContentY),
      width: Number(legendNode.dataset?.legendContentWidth),
      height: Number(legendNode.dataset?.legendContentHeight)
    };
    return [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)
      && bounds.width >= 0 && bounds.height >= 0 && (bounds.width > 0 || bounds.height > 0)
      ? bounds
      : null;
  }

  function resolveMeasuredLegendReserve(svg, requestedWidth){
    const reserve = Number(requestedWidth);
    if(!Number.isFinite(reserve) || reserve <= 0 || !svg?.querySelector){ return Math.max(0, reserve || 0); }
    const legendNode = svg.querySelector('[data-legend-viewport-content="true"]');
    const measured = measureRenderedLegendBounds(legendNode);
    if(!measured){ return reserve; }
    const declaredRight = Number(legendNode.dataset?.legendContentX) + Number(legendNode.dataset?.legendContentWidth);
    if(!Number.isFinite(declaredRight)){ return reserve; }
    return Math.max(0, reserve + measured.x + measured.width - declaredRight);
  }

  function measureGraphTitleBounds(svg){
    if(!svg?.querySelectorAll){ return null; }
    const titleNodes = Array.from(svg.querySelectorAll('text[data-font-role="graphTitle"], text[data-graph-title]'));
    if(!titleNodes.length){ return null; }
    let rootInverse = null;
    try{ rootInverse = svg.getScreenCTM?.()?.inverse?.() || null; }catch(_err){}
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    titleNodes.forEach(node => {
      let ancestor = node;
      while(ancestor && ancestor !== svg){
        const style = global.getComputedStyle?.(ancestor);
        if(style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse'){
          return;
        }
        ancestor = ancestor.parentElement;
      }
      let box = null;
      try{ box = node.getBBox?.(); }catch(_err){ return; }
      const x = Number(box?.x);
      const y = Number(box?.y);
      const width = Number(box?.width);
      const height = Number(box?.height);
      if(![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0){ return; }
      let relativeTransform = null;
      if(rootInverse){
        try{ relativeTransform = rootInverse.multiply?.(node.getScreenCTM?.()) || null; }catch(_err){}
      }
      const corners = [
        [x, y], [x + width, y], [x, y + height], [x + width, y + height]
      ].map(([pointX, pointY]) => {
        if(!relativeTransform){ return { x: pointX, y: pointY }; }
        return {
          x: relativeTransform.a * pointX + relativeTransform.c * pointY + relativeTransform.e,
          y: relativeTransform.b * pointX + relativeTransform.d * pointY + relativeTransform.f
        };
      }).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
      if(corners.length !== 4){ return; }
      minX = Math.min(minX, ...corners.map(point => point.x));
      minY = Math.min(minY, ...corners.map(point => point.y));
      maxX = Math.max(maxX, ...corners.map(point => point.x));
      maxY = Math.max(maxY, ...corners.map(point => point.y));
    });
    return [minX, minY, maxX, maxY].every(Number.isFinite)
      ? { minX, minY, maxX, maxY }
      : null;
  }

  function mergeGraphContentBounds(current, next){
    if(!next){ return current; }
    if(!current){ return { ...next }; }
    return {
      minX: Math.min(current.minX, next.minX),
      minY: Math.min(current.minY, next.minY),
      maxX: Math.max(current.maxX, next.maxX),
      maxY: Math.max(current.maxY, next.maxY)
    };
  }

  // SVG getBBox() excludes strokes in both supported browser engines.
  // Presentation extras are straight, solid butt/square-capped segments;
  // include their exact painted rectangle in root user coordinates.
  function measurePresentationInkBounds(svg){
    const segments = svg.querySelectorAll('g[data-presentation-part="frame-extras"] > line');
    if(!segments.length) return null;
    const inverse = svg.getScreenCTM?.()?.inverse?.();
    if(!inverse) return null;
    let bounds = null;
    for(const node of segments){
      const style = global.getComputedStyle(node);
      // The candidate root is intentionally hidden until publication. Its
      // inherited visibility is not the eventual visibility of these marks.
      if(style.display === 'none' || style.stroke === 'none') continue;
      const half = parseFloat(style.strokeWidth) / 2;
      const [x1, y1, x2, y2] = ['x1','y1','x2','y2'].map(key => Number(node.getAttribute(key)));
      const length = Math.hypot(x2-x1, y2-y1);
      if(![x1,y1,x2,y2,half,length].every(Number.isFinite) || half <= 0 || length <= 0) continue;
      const transform = inverse.multiply(node.getScreenCTM());
      const ux = (x2-x1)/length;
      const uy = (y2-y1)/length;
      const cap = style.strokeLinecap === 'square' ? half : 0;
      const corners = [[x1-cap*ux-half*uy,y1-cap*uy+half*ux],
        [x1-cap*ux+half*uy,y1-cap*uy-half*ux],
        [x2+cap*ux-half*uy,y2+cap*uy+half*ux],
        [x2+cap*ux+half*uy,y2+cap*uy-half*ux]].map(([x,y]) => ({
        x: transform.a*x+transform.c*y+transform.e,
        y: transform.b*x+transform.d*y+transform.f
      }));
      bounds = mergeGraphContentBounds(bounds, {
        minX: Math.min(...corners.map(p=>p.x)), minY: Math.min(...corners.map(p=>p.y)),
        maxX: Math.max(...corners.map(p=>p.x)), maxY: Math.max(...corners.map(p=>p.y))
      });
    }
    return bounds;
  }

  chartStyle.stageGraphContentViewport = function stageGraphContentViewport(options){
    const opts = options || {};
    const requestedContentReserves = {
      right: Math.max(0, Number(opts.rightWidth ?? opts.legendWidth) || 0),
      bottom: Math.max(0, Number(opts.bottomHeight) || 0),
      left: Math.max(0, Number(opts.leftWidth) || 0),
      top: Math.max(0, Number(opts.topHeight) || 0)
    };
    const carriedSummaryReserve = opts.includeCarriedStatsFigureSummary === false
      ? 0
      : (opts.svg?.dataset?.statsFigureSummaryCarried === '1'
        ? Math.max(0, Number(opts.svg.dataset.statsFigureSummaryCarryReserveBottom) || 0)
        : 0);
    let viewport = chartStyle.computeGraphContentViewport(opts);
    const getPublishedViewport = () => carriedSummaryReserve > 0
      ? chartStyle.computeGraphContentViewport({
          baseWidth: viewport.baseWidth,
          baseHeight: viewport.baseHeight,
          rightWidth: viewport.rightWidth,
          bottomHeight: viewport.bottomHeight + carriedSummaryReserve,
          leftWidth: viewport.leftWidth,
          topHeight: viewport.topHeight,
          contentBounds: {
            minX: viewport.minX,
            minY: viewport.minY,
            maxX: viewport.maxX,
            maxY: viewport.maxY + carriedSummaryReserve
          }
        })
      : viewport;
    const svg = opts.svg || null;
    const renderedScaleCandidate = Number(opts.renderedScale);
    const renderedScaleXCandidate = Number(opts.renderedScaleX);
    const renderedScaleYCandidate = Number(opts.renderedScaleY);
    let renderedScaleX = Number.isFinite(renderedScaleXCandidate) && renderedScaleXCandidate > 0
      ? renderedScaleXCandidate
      : (Number.isFinite(renderedScaleCandidate) && renderedScaleCandidate > 0 ? renderedScaleCandidate : 1);
    let renderedScaleY = Number.isFinite(renderedScaleYCandidate) && renderedScaleYCandidate > 0
      ? renderedScaleYCandidate
      : (Number.isFinite(renderedScaleCandidate) && renderedScaleCandidate > 0 ? renderedScaleCandidate : 1);
    const applyRenderedScaleToSvgDimensions = opts.applyRenderedScaleToSvgDimensions === true;
    const plot = opts.plot || svg?.parentElement || null;
    const svgBox = opts.svgBox || plot?.closest?.('.svgbox') || svg?.closest?.('.svgbox') || null;
    const format = value => String(Math.round(value * 1000) / 1000);
    const requestedLegendWidth = Number(opts.legendWidth);
    const hasExplicitLegendWidth = Object.prototype.hasOwnProperty.call(opts, 'legendWidth');
    let legendReserveWidth = hasExplicitLegendWidth && Number.isFinite(requestedLegendWidth) && requestedLegendWidth >= 0
      ? requestedLegendWidth
      : 0;
    let exactContentProjection = opts.exactContentProjection === true;
    const applyViewportSlot = target => {
      if(!target?.dataset || !target?.style) return;
      const publishedViewport = getPublishedViewport();
      const hasHorizontalExtension = publishedViewport.extensionWidth > 0;
      const hasVerticalExtension = publishedViewport.extensionHeight > 0;
      const exact = target === svg && exactContentProjection;
      const hasExtension = hasHorizontalExtension || hasVerticalExtension;
      if(target === svg){
        if(exact) target.dataset.graphContentExactProjection = 'true';
        else delete target.dataset.graphContentExactProjection;
      }
      if(hasExtension || exact){
        target.dataset.graphContentViewport = 'true';
        const zoomCandidate = Number(svgBox?.dataset?.resizerZoomLevel || svgBox?.dataset?.resizerZoom);
        const zoomScale = Number.isFinite(zoomCandidate) && zoomCandidate > 0 ? zoomCandidate : 1;
        const zoomContent = target.closest?.('.resizer-zoom-content') || null;
        const usesDisplayZoomTransform = !!zoomContent;
        const targetZoomScale = usesDisplayZoomTransform ? 1 : zoomScale;
        // The SVG itself spans the complete logical envelope. Its containing plot
        // only needs the canonical frame plus right/bottom outward growth because
        // left/top growth is translated outward and must not move the base frame.
        const slotWidth = target === svg ? publishedViewport.width : (publishedViewport.baseWidth + publishedViewport.rightWidth);
        const slotHeight = target === svg ? publishedViewport.height : (publishedViewport.baseHeight + publishedViewport.bottomHeight);
        const renderedSlotWidth = slotWidth * renderedScaleX;
        const renderedSlotHeight = slotHeight * renderedScaleY;
        if(hasHorizontalExtension || exact){
          target.style.setProperty('--graph-content-viewport-width', `${format(renderedSlotWidth)}px`);
          target.style.setProperty('--graph-content-rendered-width', `${format(renderedSlotWidth * targetZoomScale)}px`);
        }else{
          target.style.removeProperty('--graph-content-viewport-width');
          target.style.removeProperty('--graph-content-rendered-width');
        }
        if(hasVerticalExtension || exact){
          target.style.setProperty('--graph-content-viewport-height', `${format(renderedSlotHeight)}px`);
          target.style.setProperty('--graph-content-rendered-height', `${format(renderedSlotHeight * targetZoomScale)}px`);
        }else{
          target.style.removeProperty('--graph-content-viewport-height');
          target.style.removeProperty('--graph-content-rendered-height');
        }
      }else{
        delete target.dataset.graphContentViewport;
        target.style.removeProperty('--graph-content-viewport-width');
        target.style.removeProperty('--graph-content-rendered-width');
        target.style.removeProperty('--graph-content-viewport-height');
        target.style.removeProperty('--graph-content-rendered-height');
      }
      if(target === svg){
        if(publishedViewport.leftWidth > 0){
          target.style.setProperty('--graph-content-origin-left', `${format(publishedViewport.leftWidth * renderedScaleX)}px`);
        }else{
          target.style.removeProperty('--graph-content-origin-left');
        }
        if(publishedViewport.topHeight > 0){
          target.style.setProperty('--graph-content-origin-top', `${format(publishedViewport.topHeight * renderedScaleY)}px`);
        }else{
          target.style.removeProperty('--graph-content-origin-top');
        }
      }
    };
    const syncSvgViewportDatasets = () => {
      if(!svg?.dataset) return;
      const publishedViewport = getPublishedViewport();
      // These fields are the settled cache receipt, not display strings.
      // Rounding the individual edges/scales loses the original slot extent
      // when rehydration recombines them. Round only the CSS/SVG projection.
      svg.dataset.legendBaseWidth = String(publishedViewport.baseWidth);
      svg.dataset.legendBaseHeight = String(publishedViewport.baseHeight);
      svg.dataset.legendReserveWidth = String(legendReserveWidth);
      svg.dataset.graphContentBaseWidth = String(publishedViewport.baseWidth);
      svg.dataset.graphContentBaseHeight = String(publishedViewport.baseHeight);
      svg.dataset.graphContentEnvelopeMinX = String(publishedViewport.minX);
      svg.dataset.graphContentEnvelopeMinY = String(publishedViewport.minY);
      svg.dataset.graphContentEnvelopeMaxX = String(publishedViewport.maxX);
      svg.dataset.graphContentEnvelopeMaxY = String(publishedViewport.maxY);
      svg.dataset.graphContentReserveRight = String(publishedViewport.rightWidth);
      svg.dataset.graphContentReserveBottom = String(publishedViewport.bottomHeight);
      svg.dataset.graphContentReserveLeft = String(publishedViewport.leftWidth);
      svg.dataset.graphContentReserveTop = String(publishedViewport.topHeight);
      svg.dataset.graphContentRenderedScaleX = String(renderedScaleX);
      svg.dataset.graphContentRenderedScaleY = String(renderedScaleY);
    };
    const readLegendTranslate = (legendNode, axis = 'x') => {
      try{
        const consolidated = legendNode?.transform?.baseVal?.consolidate?.();
        const matrixValue = Number(axis === 'y' ? consolidated?.matrix?.f : consolidated?.matrix?.e);
        if(Number.isFinite(matrixValue)) return matrixValue;
      }catch(err){}
      const transform = String(legendNode?.getAttribute?.('transform') || '');
      const match = transform.match(/translate\(\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)(?:[\s,]+([-+]?\d*\.?\d+(?:e[-+]?\d+)?))?/i);
      if(match){
        const parsed = Number(axis === 'y' ? (match[2] ?? 0) : match[1]);
        if(Number.isFinite(parsed)) return parsed;
      }
      const fallback = Number(axis === 'y'
        ? legendNode?.dataset?.legendOriginY
        : legendNode?.dataset?.legendOriginX);
      return Number.isFinite(fallback) ? fallback : 0;
    };
    const readLegendTranslateX = legendNode => readLegendTranslate(legendNode, 'x');
    const readLegendTranslateY = legendNode => readLegendTranslate(legendNode, 'y');
    const readLegendContentBounds = legendNode => {
      // The renderer estimate is useful before fonts are projected. Once the
      // legend exists, its own SVG bounds reflect the active font and label
      // styles in stable user units, independent of display zoom.
      return measureAtCanonicalSvgScale(svg, () => measureRenderedLegendBounds(legendNode));
    };
    const readLegendCanonicalOrigin = (legendNode, axis = 'x') => {
      const stored = Number(axis === 'y'
        ? legendNode?.dataset?.legendCanonicalOriginY
        : legendNode?.dataset?.legendCanonicalOriginX);
      return Number.isFinite(stored)
        ? stored
        : (axis === 'y' ? readLegendTranslateY(legendNode) : readLegendTranslateX(legendNode));
    };
    let measuredLegendExtension = null;
    const refineLegendReserveFromRenderedContent = () => {
      if(opts.refineLegendReserve === false || !svg || legendReserveWidth <= 0){
        return false;
      }
      const legendNode = svg.querySelector?.('[data-legend-viewport-content="true"]') || null;
      if(!legendNode){
        return false;
      }
      const bbox = readLegendContentBounds(legendNode);
      if(!bbox){
        return false;
      }
      const rightEdge = readLegendCanonicalOrigin(legendNode, 'x')
        + Number(bbox.x) + Number(bbox.width);
      if(!Number.isFinite(rightEdge)){
        return false;
      }
      const nonLegendRightReserve = Math.max(0, viewport.rightWidth - legendReserveWidth);
      const horizontalEdgePadding = chartStyle.resolveGraphHorizontalEdgePadding(opts.horizontalEdgePadding);
      let desiredLegendReserve = Math.max(0,
        rightEdge + horizontalEdgePadding - viewport.baseWidth - nonLegendRightReserve
      );
      if(opts.allowLegendReserveShrink === false){
        desiredLegendReserve = Math.max(legendReserveWidth, desiredLegendReserve);
      }
      const desiredTotalExtension = nonLegendRightReserve + desiredLegendReserve;
      measuredLegendExtension = desiredTotalExtension;
      const deltaLegendReserve = desiredLegendReserve - legendReserveWidth;
      if(Math.abs(deltaLegendReserve) <= 0.25){
        return false;
      }

      const viewBox = String(svg.getAttribute?.('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const canAdjustViewBox = viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0;
      if(canAdjustViewBox){
        // autoResizeSvg appends legend width after fitting the non-legend viewport.
        // Apply the same scale when replacing the pre-draw estimate with the
        // measured legend width so the base plot keeps exactly the same scale.
        const contentHeight = Math.max(1, viewport.height);
        const legendScale = viewBox[3] / contentHeight;
        const nextViewWidth = Math.max(1, viewBox[2] + deltaLegendReserve * legendScale);
        svg.setAttribute('viewBox', `${format(viewBox[0])} ${format(viewBox[1])} ${format(nextViewWidth)} ${format(viewBox[3])}`);
      }

      const previousViewportWidth = viewport.width;
      legendReserveWidth = desiredLegendReserve;
      viewport = chartStyle.computeGraphContentViewport({
        baseWidth: viewport.baseWidth,
        baseHeight: viewport.baseHeight,
        rightWidth: desiredTotalExtension,
        bottomHeight: viewport.bottomHeight,
        leftWidth: viewport.leftWidth,
        topHeight: viewport.topHeight,
        contentBounds: {
          minX: viewport.minX,
          minY: viewport.minY,
          maxX: viewport.baseWidth + desiredTotalExtension,
          maxY: viewport.maxY
        }
      });
      const numericSvgWidth = Number(svg.getAttribute?.('width'));
      if(Number.isFinite(numericSvgWidth) && Math.abs(numericSvgWidth - previousViewportWidth) <= 0.5){
        svg.setAttribute('width', format(viewport.width));
      }
      syncSvgViewportDatasets();
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        debugLog('Debug: chartStyle legend viewport refined from rendered content', {
          baseWidth: viewport.baseWidth,
          rightEdge,
          horizontalEdgePadding,
          nonLegendRightReserve,
          desiredLegendReserve,
          desiredTotalExtension,
          viewportWidth: viewport.width
        });
      }
      return true;
    };
    const refineLegendVerticalReserveFromRenderedContent = () => {
      if(opts.refineLegendVerticalReserve !== true || !svg){
        return false;
      }
      const legendNode = svg.querySelector?.('[data-legend-viewport-content="true"]') || null;
      const bbox = readLegendContentBounds(legendNode);
      if(!bbox){
        return false;
      }
      // The canonical legend origin describes the renderer-owned placement.
      // A user drag is constrained after publication; it must not inflate the
      // graph frame on every redraw.
      const topEdge = readLegendCanonicalOrigin(legendNode, 'y') + bbox.y;
      const bottomEdge = topEdge + bbox.height;
      const nextTopHeight = Math.max(viewport.topHeight, Math.max(0, -topEdge));
      const nextBottomHeight = Math.max(viewport.bottomHeight, Math.max(0, bottomEdge - viewport.baseHeight));
      if(Math.abs(nextTopHeight - viewport.topHeight) <= 0.25
        && Math.abs(nextBottomHeight - viewport.bottomHeight) <= 0.25){
        return false;
      }
      viewport = chartStyle.computeGraphContentViewport({
        baseWidth: viewport.baseWidth,
        baseHeight: viewport.baseHeight,
        rightWidth: viewport.rightWidth,
        bottomHeight: nextBottomHeight,
        leftWidth: viewport.leftWidth,
        topHeight: nextTopHeight,
        contentBounds: {
          minX: viewport.minX,
          minY: Math.min(viewport.minY, -nextTopHeight),
          maxX: viewport.maxX,
          maxY: Math.max(viewport.maxY, viewport.baseHeight + nextBottomHeight)
        }
      });
      syncSvgViewportDatasets();
      if(typeof Shared.isDebugEnabled === 'function' && Shared.isDebugEnabled()){
        debugLog('Debug: chartStyle legend viewport refined for vertical content', {
          baseHeight: viewport.baseHeight,
          topEdge,
          bottomEdge,
          topHeight: viewport.topHeight,
          bottomHeight: viewport.bottomHeight,
          viewportHeight: viewport.height
        });
      }
      return true;
    };
    if(svg){
      if(opts.applySvgViewport !== false){
        const publishedViewport = getPublishedViewport();
        svg.setAttribute('width', format(publishedViewport.width * (applyRenderedScaleToSvgDimensions ? renderedScaleX : 1)));
        svg.setAttribute('height', format(publishedViewport.height * (applyRenderedScaleToSvgDimensions ? renderedScaleY : 1)));
        svg.setAttribute('viewBox', `${format(publishedViewport.minX)} ${format(publishedViewport.minY)} ${format(publishedViewport.width)} ${format(publishedViewport.height)}`);
        syncSvgViewportDatasets();
      }
      const publishedViewport = getPublishedViewport();
      if(svg.style && (publishedViewport.extensionWidth > 0 || publishedViewport.extensionHeight > 0)){
        svg.style.overflow = 'visible';
      }else if(svg.style){
        svg.style.removeProperty('overflow');
      }
      applyViewportSlot(svg);
    }
    let renderedContentBounds = null;
    let renderedTitleBounds = null;
    const refineContentBoundsFromRenderedSvg = () => {
      // Canonical layout plans opt out so display-only glyph bounds cannot resize the saved frame.
      if(opts.refineContentBounds === false || !svg || typeof svg.getBBox !== 'function') return false;
      let bounds = null;
      // A layer that is clipped to the plot rail can never paint outside it, so it
      // must not define the content envelope either. Measuring it would let a
      // single far out-of-range value stretch the figure.
      const excludedNodes = Array.from(svg.querySelectorAll?.('g[data-stats-figure-summary="1"], [data-graph-viewport-exclude="1"]') || [])
        .map(node => ({
          node,
          parent: node.parentNode,
          nextSibling: node.nextSibling
        }))
        .filter(entry => entry.parent);
      try{
        // The statistical summary is an outward report extension, not graph
        // content. Remove it only for the synchronous bounds measurement so a
        // replacement frame cannot feed the table's height back into the
        // canonical graph frame.
        excludedNodes.forEach(entry => entry.parent.removeChild(entry.node));
        bounds = measureAtCanonicalSvgScale(svg, () => {
          const box = svg.getBBox();
          const ink = measurePresentationInkBounds(svg);
          if(!ink) return box;
          const merged = mergeGraphContentBounds({minX:box.x,minY:box.y,maxX:box.x+box.width,maxY:box.y+box.height},ink);
          return {x:merged.minX,y:merged.minY,width:merged.maxX-merged.minX,height:merged.maxY-merged.minY};
        });
      }catch(_err){ return false; }
      finally{
        excludedNodes.forEach(entry => {
          if(entry.nextSibling?.parentNode === entry.parent){
            entry.parent.insertBefore(entry.node, entry.nextSibling);
          }else if(entry.node.parentNode !== entry.parent){
            entry.parent.appendChild(entry.node);
          }
        });
      }
      const x = Number(bounds?.x);
      const y = Number(bounds?.y);
      const width = Number(bounds?.width);
      const height = Number(bounds?.height);
      if(!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) return false;
      renderedContentBounds = { minX: x, minY: y, maxX: x + width, maxY: y + height };
      const settleToRenderedContent = opts.settleContentBounds === true;
      const requestedSettleSides = Array.isArray(opts.settleContentBoundsSides)
        ? opts.settleContentBoundsSides.filter(side => ['left', 'right', 'top', 'bottom'].includes(side))
        : ['left', 'right', 'top', 'bottom'];
      const settlesSide = side => !settleToRenderedContent || requestedSettleSides.includes(side);
      const settledReserve = side => {
        if(side !== 'right') return requestedContentReserves[side];
        // The measured extension is an absolute right edge, already including
        // the legend gap and any other rail present during its measurement.
        return Math.max(requestedContentReserves.right, measuredLegendExtension ?? 0);
      };
      const next = chartStyle.computeGraphContentViewport({
        baseWidth: viewport.baseWidth,
        baseHeight: viewport.baseHeight,
        rightWidth: settleToRenderedContent && settlesSide('right') ? settledReserve('right') : viewport.rightWidth,
        bottomHeight: settleToRenderedContent && settlesSide('bottom') ? settledReserve('bottom') : viewport.bottomHeight,
        leftWidth: settleToRenderedContent && settlesSide('left') ? settledReserve('left') : viewport.leftWidth,
        topHeight: settleToRenderedContent && settlesSide('top') ? settledReserve('top') : viewport.topHeight,
        contentBounds: {
          minX: settleToRenderedContent && settlesSide('left') ? x : Math.min(viewport.minX, x),
          minY: settleToRenderedContent && settlesSide('top') ? y : Math.min(viewport.minY, y),
          maxX: settleToRenderedContent && settlesSide('right') ? x + width : Math.max(viewport.maxX, x + width),
          maxY: settleToRenderedContent && settlesSide('bottom') ? y + height : Math.max(viewport.maxY, y + height)
        }
      });
      const contentTolerance = settleToRenderedContent ? 0.01 : 0.25;
      if(Math.abs(next.minX - viewport.minX) <= contentTolerance
        && Math.abs(next.minY - viewport.minY) <= contentTolerance
        && Math.abs(next.maxX - viewport.maxX) <= contentTolerance
        && Math.abs(next.maxY - viewport.maxY) <= contentTolerance){
        return false;
      }
      viewport = next;
      syncSvgViewportDatasets();
      return true;
    };
    const refineGraphTitleBounds = () => {
      if(opts.refineTitleBounds === false || !svg){ return false; }
      const bounds = measureAtCanonicalSvgScale(svg, () => measureGraphTitleBounds(svg));
      if(!bounds){ return false; }
      renderedTitleBounds = bounds;
      renderedContentBounds = mergeGraphContentBounds(renderedContentBounds, bounds);
      const next = chartStyle.computeGraphContentViewport({
        baseWidth: viewport.baseWidth,
        baseHeight: viewport.baseHeight,
        rightWidth: viewport.rightWidth,
        bottomHeight: viewport.bottomHeight,
        leftWidth: viewport.leftWidth,
        topHeight: viewport.topHeight,
        contentBounds: {
          minX: Math.min(viewport.minX, bounds.minX),
          minY: Math.min(viewport.minY, bounds.minY),
          maxX: Math.max(viewport.maxX, bounds.maxX),
          maxY: Math.max(viewport.maxY, bounds.maxY)
        }
      });
      if(Math.abs(next.minX - viewport.minX) <= 0.01
        && Math.abs(next.minY - viewport.minY) <= 0.01
        && Math.abs(next.maxX - viewport.maxX) <= 0.01
        && Math.abs(next.maxY - viewport.maxY) <= 0.01){
        return false;
      }
      viewport = next;
      syncSvgViewportDatasets();
      return true;
    };
    const applySvgViewport = () => {
      if(!svg) return;
      if(opts.applySvgViewport !== false){
        const publishedViewport = getPublishedViewport();
        svg.setAttribute('width', format(publishedViewport.width * (applyRenderedScaleToSvgDimensions ? renderedScaleX : 1)));
        svg.setAttribute('height', format(publishedViewport.height * (applyRenderedScaleToSvgDimensions ? renderedScaleY : 1)));
        svg.setAttribute('viewBox', `${format(publishedViewport.minX)} ${format(publishedViewport.minY)} ${format(publishedViewport.width)} ${format(publishedViewport.height)}`);
      }
      syncSvgViewportDatasets();
    };
    const settleContentBoundsToRenderedSvg = () => {
      if(opts.settleContentBounds !== true || opts.refineContentBounds === false) return false;
      const settlementSides = Array.isArray(opts.settleContentBoundsSides)
        ? opts.settleContentBoundsSides.filter(side => ['left', 'right', 'top', 'bottom'].includes(side))
        : ['left', 'right', 'top', 'bottom'];
      if(!settlementSides.length) return false;
      let settled = false;
      for(let pass = 0; pass < 3; pass += 1){
        if(!refineContentBoundsFromRenderedSvg()) break;
        settled = true;
        applySvgViewport();
        applyViewportSlot(svg);
      }
      return settled;
    };
    // A nonuniform SVG projection can lock a content geometry ratio without
    // locking the whole graph. Resolve its padding and display scale together
    // before publishing the final envelope, not in a separate renderer pass.
    const resolveLockedContentProjection = () => {
      const target = Number(opts.lockedContentProjection?.targetRatio);
      const source = Number(opts.lockedContentProjection?.sourceRatio);
      if(!Number.isFinite(target) || target <= 0 || !Number.isFinite(source) || source <= 0 || !svg) return;
      const rect = svg.getBoundingClientRect?.();
      if(!(rect?.width > 0) || !(rect?.height > 0)) return;
      const published = getPublishedViewport();
      const ratio = source * (rect.width / published.width) / (rect.height / published.height);
      if(!Number.isFinite(ratio) || ratio <= 0) return;
      const extraWidth = published.width * Math.max(0, ratio / target - 1);
      const extraHeight = published.height * Math.max(0, target / ratio - 1);
      viewport = chartStyle.computeGraphContentViewport({
        baseWidth: viewport.baseWidth,
        baseHeight: viewport.baseHeight,
        contentBounds: {
          minX: viewport.minX - extraWidth / 2,
          minY: viewport.minY - extraHeight / 2,
          maxX: viewport.maxX + extraWidth / 2,
          maxY: viewport.maxY + extraHeight / 2
        }
      });
      const corrected = getPublishedViewport();
      const zoomCandidate = Number(svgBox?.dataset?.resizerZoomLevel || svgBox?.dataset?.resizerZoom);
      const zoom = Number.isFinite(zoomCandidate) && zoomCandidate > 0 ? zoomCandidate : 1;
      renderedScaleX = rect.width / (corrected.width * zoom);
      renderedScaleY = rect.height / (corrected.height * zoom);
      // The ratio was solved for this exact viewport, not a minimum slot.
      // Flex growth in either direction would change the content scale.
      exactContentProjection = true;
      applySvgViewport();
      applyViewportSlot(svg);
    };
    let measured = false;
    let committed = false;
    let prepared = null;
    const measure = () => {
      if(!measured){
        refineLegendReserveFromRenderedContent();
        refineLegendVerticalReserveFromRenderedContent();
        refineContentBoundsFromRenderedSvg();
        if(opts.settleContentBounds === true && opts.refineContentBounds !== false){
          applySvgViewport();
          applyViewportSlot(svg);
          settleContentBoundsToRenderedSvg();
        }
        measured = true;
      }
      // Some renderers append the graph title after their first layout measure.
      // Read title bounds on every publication pass so the final commit includes it.
      if(!prepared) refineGraphTitleBounds();
      return {
        ...viewport,
        legendWidth: legendReserveWidth,
        renderedContentBounds: renderedContentBounds ? { ...renderedContentBounds } : null,
        renderedTitleBounds: renderedTitleBounds ? { ...renderedTitleBounds } : null
      };
    };
    // Finalize the candidate SVG before admission. Only publication may touch
    // the shared plot slot and outer frame; measurement cannot change them.
    const prepare = (cartesianPlan = null) => {
      if(prepared) return prepared.plan === cartesianPlan ? prepared : null;
      measure();
      const plannedEnvelope = cartesianPlan?.contentEnvelope;
      if(plannedEnvelope && cartesianPlan?.userFrame){
        const plannedReserves = {
          left: Math.max(0, Number(plannedEnvelope.extensionLeft) || 0),
          top: Math.max(0, Number(plannedEnvelope.extensionTop) || 0),
          right: Math.max(0, Number(plannedEnvelope.extensionRight) || 0),
          bottom: Math.max(0, Number(plannedEnvelope.extensionBottom) || 0)
        };
        const requestedLegendRail = hasExplicitLegendWidth ? requestedLegendWidth : 0;
        const nonLegendRightRail = Math.max(0, plannedReserves.right - requestedLegendRail);
        // A replanned envelope can already include the measured legend edge.
        // Union absolute extents instead of adding the measured legend to
        // the difference between that envelope and the initial estimate.
        // Independent rendered content is included below.
        if(measuredLegendExtension != null){
          plannedReserves.right = Math.max(nonLegendRightRail, measuredLegendExtension);
        }
        Object.assign(requestedContentReserves, plannedReserves);
        const baseWidth = Number(cartesianPlan.userFrame.width) || viewport.baseWidth;
        const baseHeight = Number(cartesianPlan.userFrame.height) || viewport.baseHeight;
        const measuredBounds = mergeGraphContentBounds(renderedContentBounds, renderedTitleBounds);
        viewport = chartStyle.computeGraphContentViewport({
          baseWidth,
          baseHeight,
          ...{
            leftWidth: plannedReserves.left,
            topHeight: plannedReserves.top,
            rightWidth: plannedReserves.right,
            bottomHeight: plannedReserves.bottom
          },
          contentBounds: {
            minX: Math.min(Number(plannedEnvelope.minX) || 0, measuredBounds?.minX ?? 0),
            minY: Math.min(Number(plannedEnvelope.minY) || 0, measuredBounds?.minY ?? 0),
            maxX: Math.max(baseWidth + plannedReserves.right, measuredBounds?.maxX ?? 0),
            maxY: Math.max(Number(plannedEnvelope.maxY) || baseHeight, measuredBounds?.maxY ?? 0)
          }
        });
        syncSvgViewportDatasets();
      }
      applySvgViewport();
      applyViewportSlot(svg);
      // Some renderers use viewport-relative SVG text. Publishing the first
      // measured envelope can change those rendered bounds slightly, so
      // settle the candidate again before issuing its final receipt.
      settleContentBoundsToRenderedSvg();
      resolveLockedContentProjection();
      const finalViewport = getPublishedViewport();
      prepared = Object.freeze({ plan: cartesianPlan, viewport: Object.freeze({ ...finalViewport }) });
      return prepared;
    };
    const publish = receipt => {
      if(!receipt || receipt !== prepared) return false;
      if(committed) return true;
      committed = true;
      applyViewportSlot(plot);
      if(svgBox?.dataset && svgBox?.style){
        const clearSvgBoxEnvelope = () => {
          delete svgBox.dataset.graphContentEnvelope;
          svgBox.style.removeProperty('--graph-content-extra-left');
          svgBox.style.removeProperty('--graph-content-extra-top');
          svgBox.style.removeProperty('--graph-content-extra-right');
          svgBox.style.removeProperty('--graph-content-extra-bottom');
        };
        // Content publication and its visible container reserve are one contract.
        const publishedViewport = getPublishedViewport();
        const hasExtension = publishedViewport.extensionWidth > 0 || publishedViewport.extensionHeight > 0;
        if(hasExtension){
          const zoomCandidate = Number(svgBox?.dataset?.resizerZoomLevel || svgBox?.dataset?.resizerZoom);
          const zoomScale = Number.isFinite(zoomCandidate) && zoomCandidate > 0 ? zoomCandidate : 1;
          svgBox.style.setProperty('--graph-content-extra-left', `${format(publishedViewport.leftWidth * renderedScaleX * zoomScale)}px`);
          svgBox.style.setProperty('--graph-content-extra-top', `${format(publishedViewport.topHeight * renderedScaleY * zoomScale)}px`);
          svgBox.style.setProperty('--graph-content-extra-right', `${format(publishedViewport.rightWidth * renderedScaleX * zoomScale)}px`);
          svgBox.style.setProperty('--graph-content-extra-bottom', `${format(publishedViewport.bottomHeight * renderedScaleY * zoomScale)}px`);
          svgBox.dataset.graphContentEnvelope = 'true';
        }else{
          clearSvgBoxEnvelope();
        }
        Shared.resizer?.syncGraphFramePresentation?.(svgBox);
      }
      return true;
    };
    return Object.assign({}, viewport, {
      getViewport(){
        return {
          ...viewport,
          legendWidth: legendReserveWidth,
          renderedContentBounds: renderedContentBounds ? { ...renderedContentBounds } : null,
          renderedTitleBounds: renderedTitleBounds ? { ...renderedTitleBounds } : null
        };
      },
      measure,
      prepare,
      publish,
      commit(cartesianPlan = null){
        if(committed) return true;
        return publish(prepare(cartesianPlan));
      }
    });
  };

  chartStyle.stageLegendViewport = function stageLegendViewport(options){
    const opts = options && typeof options === 'object' ? options : {};
    // The legend compatibility path already has an explicit right-side
    // reserve.  Do not fit the whole SVG here: rotated axis labels and other
    // graph content can legitimately have negative local bounds, and that
    // would turn into a left margin on the canonical frame.
    return chartStyle.stageGraphContentViewport({
      ...opts,
      refineContentBounds: false,
      refineLegendVerticalReserve: opts.refineLegendVerticalReserve !== false
    });
  };

  chartStyle.stagePlot3dViewport = function stagePlot3dViewport(options){
    const opts = options && typeof options === 'object' ? options : {};
    const safe = opts.safeViewport || opts.viewport || {};
    const resolveDimension = (value, fallback = 1) => {
      const numeric = Number(value);
      if(Number.isFinite(numeric) && numeric > 0){
        return numeric;
      }
      const fallbackNumeric = Number(fallback);
      return Number.isFinite(fallbackNumeric) && fallbackNumeric > 0 ? fallbackNumeric : 1;
    };
    const baseWidth = resolveDimension(opts.baseWidth ?? safe.baseWidth);
    const baseHeight = resolveDimension(opts.baseHeight ?? safe.baseHeight);
    const canonicalWidth = resolveDimension(opts.canonicalWidth ?? safe.baseWidth, baseWidth);
    const canonicalHeight = resolveDimension(opts.canonicalHeight ?? safe.baseHeight, baseHeight);
    // Restored reserves already incorporate the original glyph measurement.
    // Apply that correction only to a fresh renderer estimate.
    const legendWidth = opts.refineLegendReserve === false
      ? Math.max(0, Number(opts.legendWidth) || 0)
      : resolveMeasuredLegendReserve(opts.svg, opts.legendWidth);
    const titleExtensions = opts.titleExtensions || safe.titleExtensions || {};
    const titleReserveRight = Math.max(0, Number(titleExtensions.right) || 0);
    const titleReserveBottom = Math.max(0, Number(titleExtensions.bottom) || 0);
    const leftWidth = Math.max(0, Number(safe.left) || 0);
    const topHeight = Math.max(0, Number(safe.top) || 0);
    const bottomHeight = Math.max(0, Number(safe.bottom) || 0);
    const minX = Number.isFinite(Number(safe.minX)) ? Number(safe.minX) : -leftWidth;
    const minY = Number.isFinite(Number(safe.minY)) ? Number(safe.minY) : -topHeight;
    const maxX = Number.isFinite(Number(safe.maxX)) ? Number(safe.maxX) : canonicalWidth + Math.max(0, Number(safe.right) || 0);
    const maxY = Number.isFinite(Number(safe.maxY)) ? Number(safe.maxY) : canonicalHeight + bottomHeight;
    // Plot3D safety space belongs to the SVG coordinate system. It must not
    // become a CSS margin or a plot aspect-ratio input, otherwise every axis
    // label reserve enlarges the outer graph layout.
    const projection = chartStyle.stageGraphContentViewport({
      ...opts,
      baseWidth,
      baseHeight,
      rightWidth: legendWidth + titleReserveRight,
      legendWidth,
      leftWidth: 0,
      topHeight: 0,
      bottomHeight: titleReserveBottom,
      contentBounds: {
        minX: 0,
        minY: 0,
        maxX: baseWidth + legendWidth + titleReserveRight,
        maxY: baseHeight + titleReserveBottom
      },
      refineContentBounds: false,
      refineLegendReserve: false,
      includeCarriedStatsFigureSummary: false
    });
    const svg = opts.svg;
    const safeWidth = Math.max(1, maxX - minX);
    const safeHeight = Math.max(1, maxY - minY);
    const formatViewportValue = value => Math.round(Number(value) * 1000) / 1000;
    const resolveOuterViewport = () => {
      const graphViewport = projection.getViewport();
      const viewportMinX = Math.min(0, Number(graphViewport.minX) || 0);
      const viewportMinY = Math.min(0, Number(graphViewport.minY) || 0);
      const viewportMaxX = Math.max(
        canonicalWidth,
        baseWidth + legendWidth + titleReserveRight,
        Number(graphViewport.maxX) || 0
      );
      const viewportMaxY = Math.max(
        canonicalHeight,
        baseHeight + titleReserveBottom,
        Number(graphViewport.maxY) || 0
      );
      return {
        viewportMinX: formatViewportValue(viewportMinX),
        viewportMinY: formatViewportValue(viewportMinY),
        viewportMaxX: formatViewportValue(viewportMaxX),
        viewportMaxY: formatViewportValue(viewportMaxY),
        viewportWidth: Math.max(1, formatViewportValue(viewportMaxX - viewportMinX)),
        viewportHeight: Math.max(1, formatViewportValue(viewportMaxY - viewportMinY)),
        graphTitleReserveLeft: Math.max(0, -viewportMinX),
        graphTitleReserveTop: Math.max(0, -viewportMinY),
        graphTitleReserveRight: Math.max(0, viewportMaxX - Math.max(canonicalWidth, baseWidth + legendWidth + titleReserveRight)),
        graphTitleReserveBottom: Math.max(0, viewportMaxY - Math.max(canonicalHeight, baseHeight + titleReserveBottom))
      };
    };
    const syncPlot3dViewportMetadata = () => {
      if(!svg?.dataset){ return resolveOuterViewport(); }
      const outer = resolveOuterViewport();
      svg.dataset.plot3dViewport = 'true';
      svg.dataset.plot3dBaseWidth = String(baseWidth);
      svg.dataset.plot3dBaseHeight = String(baseHeight);
      svg.dataset.plot3dCanonicalWidth = String(canonicalWidth);
      svg.dataset.plot3dCanonicalHeight = String(canonicalHeight);
      svg.dataset.plot3dViewportMinX = String(outer.viewportMinX);
      svg.dataset.plot3dViewportMinY = String(outer.viewportMinY);
      svg.dataset.plot3dViewportMaxX = String(outer.viewportMaxX);
      svg.dataset.plot3dViewportMaxY = String(outer.viewportMaxY);
      svg.dataset.plot3dViewportWidth = String(outer.viewportWidth);
      svg.dataset.plot3dViewportHeight = String(outer.viewportHeight);
      svg.dataset.plot3dSafeViewportMinX = String(minX);
      svg.dataset.plot3dSafeViewportMinY = String(minY);
      svg.dataset.plot3dSafeViewportMaxX = String(maxX);
      svg.dataset.plot3dSafeViewportMaxY = String(maxY);
      svg.dataset.plot3dSafeViewportWidth = String(safeWidth);
      svg.dataset.plot3dSafeViewportHeight = String(safeHeight);
      svg.dataset.plot3dReserveLeft = String(leftWidth);
      svg.dataset.plot3dReserveTop = String(topHeight);
      svg.dataset.plot3dReserveRight = String(Math.max(0, Number(safe.right) || 0));
      svg.dataset.plot3dReserveBottom = String(bottomHeight);
      svg.dataset.plot3dLegendReserveWidth = String(legendWidth);
      svg.dataset.plot3dTitleReserveRight = String(titleReserveRight);
      svg.dataset.plot3dTitleReserveBottom = String(titleReserveBottom);
      svg.dataset.plot3dGraphTitleReserveLeft = String(formatViewportValue(outer.graphTitleReserveLeft));
      svg.dataset.plot3dGraphTitleReserveTop = String(formatViewportValue(outer.graphTitleReserveTop));
      svg.dataset.plot3dGraphTitleReserveRight = String(formatViewportValue(outer.graphTitleReserveRight));
      svg.dataset.plot3dGraphTitleReserveBottom = String(formatViewportValue(outer.graphTitleReserveBottom));
      if(safe.rotationLimits){
        try{ svg.dataset.plot3dRotationLimits = JSON.stringify(safe.rotationLimits); }catch(_err){ /* metadata is optional */ }
      }
      return outer;
    };
    const applySafeSvgViewport = () => {
      if(!svg){
        return;
      }
      const outer = syncPlot3dViewportMetadata();
      svg.setAttribute('width', String(outer.viewportWidth));
      svg.setAttribute('height', String(outer.viewportHeight));
      svg.setAttribute('viewBox', `${outer.viewportMinX} ${outer.viewportMinY} ${outer.viewportWidth} ${outer.viewportHeight}`);
      svg.setAttribute('preserveAspectRatio', opts.preserveAspectRatio || 'xMidYMid meet');
      if(svg.style){
        svg.style.width = '100%';
        svg.style.height = '100%';
        svg.style.minWidth = '0';
        svg.style.minHeight = '0';
        svg.style.display = 'block';
        svg.style.overflow = 'visible';
      }
    };
    syncPlot3dViewportMetadata();
    return Object.assign({}, projection, {
      getViewport(){
        const outer = resolveOuterViewport();
        return {
          ...projection.getViewport(),
          plot3dMinX: outer.viewportMinX,
          plot3dMinY: outer.viewportMinY,
          plot3dMaxX: outer.viewportMaxX,
          plot3dMaxY: outer.viewportMaxY,
          plot3dWidth: outer.viewportWidth,
          plot3dHeight: outer.viewportHeight,
          plot3dSafeMinX: minX,
          plot3dSafeMinY: minY,
          plot3dSafeMaxX: maxX,
          plot3dSafeMaxY: maxY,
          plot3dSafeWidth: safeWidth,
          plot3dSafeHeight: safeHeight,
          plot3dTitleReserveRight: titleReserveRight,
          plot3dTitleReserveBottom: titleReserveBottom,
          plot3dGraphTitleReserveLeft: outer.graphTitleReserveLeft,
          plot3dGraphTitleReserveTop: outer.graphTitleReserveTop,
          plot3dGraphTitleReserveRight: outer.graphTitleReserveRight,
          plot3dGraphTitleReserveBottom: outer.graphTitleReserveBottom
        };
      },
      commit(){
        projection.measure?.();
        const committed = projection.commit();
        applySafeSvgViewport();
        return committed;
      }
    });
  };

  chartStyle.rehydrateGraphContentViewports = function rehydrateGraphContentViewports(root){
    if(!root){
      return 0;
    }
    const svgs = [];
    if(root.matches?.('svg[data-graph-content-base-width], svg[data-legend-base-width][data-legend-reserve-width]')){
      svgs.push(root);
    }
    root.querySelectorAll?.('svg[data-graph-content-base-width], svg[data-legend-base-width][data-legend-reserve-width]').forEach(svg => svgs.push(svg));
    let restored = 0;
    svgs.forEach(svg => {
      if(svg.dataset?.plot3dViewport === 'true'){
        return;
      }
      const baseWidth = Number(svg.dataset?.graphContentBaseWidth ?? svg.dataset?.legendBaseWidth);
      const reserveWidth = Number(svg.dataset?.legendReserveWidth);
      const contentReserveWidth = Number(svg.dataset?.graphContentReserveRight);
      if(!Number.isFinite(baseWidth) || baseWidth <= 0){
        return;
      }
      const viewBoxValues = String(svg.getAttribute?.('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const fallbackHeight = Number.isFinite(viewBoxValues[3]) && viewBoxValues[3] > 0 ? viewBoxValues[3] : 1;
      const baseHeight = Number(svg.dataset?.graphContentBaseHeight ?? svg.dataset?.legendBaseHeight);
      const bottomHeight = Number(svg.dataset?.graphContentReserveBottom);
      const leftWidth = Number(svg.dataset?.graphContentReserveLeft);
      const topHeight = Number(svg.dataset?.graphContentReserveTop);
      const minX = Number(svg.dataset?.graphContentEnvelopeMinX);
      const minY = Number(svg.dataset?.graphContentEnvelopeMinY);
      const maxX = Number(svg.dataset?.graphContentEnvelopeMaxX);
      const maxY = Number(svg.dataset?.graphContentEnvelopeMaxY);
      const renderedScaleX = Number(svg.dataset?.graphContentRenderedScaleX);
      const renderedScaleY = Number(svg.dataset?.graphContentRenderedScaleY);
      const hasRenderedScale = (Number.isFinite(renderedScaleX) && renderedScaleX > 0)
        || (Number.isFinite(renderedScaleY) && renderedScaleY > 0);
      const plot = root !== svg && root.contains?.(svg)
        ? root
        : (svg.parentElement || null);
      chartStyle.stageGraphContentViewport({
        svg,
        plot,
        svgBox: svg.closest?.('.svgbox') || null,
        baseWidth,
        baseHeight: Number.isFinite(baseHeight) && baseHeight > 0 ? baseHeight : fallbackHeight,
        rightWidth: Number.isFinite(contentReserveWidth) && contentReserveWidth >= 0 ? contentReserveWidth : (Number.isFinite(reserveWidth) ? reserveWidth : 0),
        legendWidth: Number.isFinite(reserveWidth) && reserveWidth >= 0 ? reserveWidth : 0,
        bottomHeight: Number.isFinite(bottomHeight) && bottomHeight > 0 ? bottomHeight : 0,
        leftWidth: Number.isFinite(leftWidth) && leftWidth > 0 ? leftWidth : 0,
        topHeight: Number.isFinite(topHeight) && topHeight > 0 ? topHeight : 0,
        contentBounds: {
          minX: Number.isFinite(minX) ? minX : 0,
          minY: Number.isFinite(minY) ? minY : 0,
          maxX: Number.isFinite(maxX) ? maxX : baseWidth,
          maxY: Number.isFinite(maxY) ? maxY : (Number.isFinite(baseHeight) && baseHeight > 0 ? baseHeight : fallbackHeight)
        },
        // A cache contains the settled envelope, not provisional renderer estimates.
        // Rehydration projects it into the mounted frame without measuring glyphs.
        applySvgViewport: false,
        exactContentProjection: svg.dataset.graphContentExactProjection === 'true',
        refineLegendReserve: false,
        refineContentBounds: false,
        refineTitleBounds: false,
        includeCarriedStatsFigureSummary: false,
        renderedScaleX: Number.isFinite(renderedScaleX) && renderedScaleX > 0 ? renderedScaleX : 1,
        renderedScaleY: Number.isFinite(renderedScaleY) && renderedScaleY > 0 ? renderedScaleY : 1,
        applyRenderedScaleToSvgDimensions: hasRenderedScale
      }).commit();
      restored += 1;
    });
    return restored;
  };

  chartStyle.rehydratePlot3dViewports = function rehydratePlot3dViewports(root){
    if(!root){
      return 0;
    }
    const svgs = [];
    if(root.matches?.('svg[data-plot3d-viewport="true"]')){
      svgs.push(root);
    }
    root.querySelectorAll?.('svg[data-plot3d-viewport="true"]').forEach(svg => svgs.push(svg));
    let restored = 0;
    svgs.forEach(svg => {
      const mountedSummary = svg.querySelector?.('g[data-stats-figure-summary="1"]') || null;
      const summaryReserve = mountedSummary
        ? Math.max(
            0,
            Number(mountedSummary.dataset?.statsSummaryReserveBottom) || 0,
            Number(svg.dataset?.statsFigureSummaryReserveBottom) || 0
          )
        : 0;
      const summaryViewport = summaryReserve > 0 ? {
        baseWidth: Number(svg.dataset?.statsFigureSummaryBaseWidth),
        baseHeight: Number(svg.dataset?.statsFigureSummaryBaseHeight),
        rightWidth: Number(svg.dataset?.statsFigureSummaryBaseReserveRight),
        bottomHeight: Number(svg.dataset?.statsFigureSummaryBaseReserveBottom),
        leftWidth: Number(svg.dataset?.statsFigureSummaryBaseReserveLeft),
        topHeight: Number(svg.dataset?.statsFigureSummaryBaseReserveTop),
        minX: Number(svg.dataset?.statsFigureSummaryBaseEnvelopeMinX),
        minY: Number(svg.dataset?.statsFigureSummaryBaseEnvelopeMinY),
        maxX: Number(svg.dataset?.statsFigureSummaryBaseEnvelopeMaxX),
        maxY: Number(svg.dataset?.statsFigureSummaryBaseEnvelopeMaxY),
        renderedScaleX: Number(svg.dataset?.statsFigureSummaryRenderedScaleX),
        renderedScaleY: Number(svg.dataset?.statsFigureSummaryRenderedScaleY)
      } : null;
      const baseWidth = Number(svg.dataset?.plot3dBaseWidth);
      const baseHeight = Number(svg.dataset?.plot3dBaseHeight);
      const canonicalWidth = Number(svg.dataset?.plot3dCanonicalWidth);
      const canonicalHeight = Number(svg.dataset?.plot3dCanonicalHeight);
      const minX = Number(svg.dataset?.plot3dViewportMinX);
      const minY = Number(svg.dataset?.plot3dViewportMinY);
      const maxX = Number(svg.dataset?.plot3dViewportMaxX);
      const maxY = Number(svg.dataset?.plot3dViewportMaxY);
      const safeMinX = Number(svg.dataset?.plot3dSafeViewportMinX);
      const safeMinY = Number(svg.dataset?.plot3dSafeViewportMinY);
      const safeMaxX = Number(svg.dataset?.plot3dSafeViewportMaxX);
      const safeMaxY = Number(svg.dataset?.plot3dSafeViewportMaxY);
      const left = Number(svg.dataset?.plot3dReserveLeft);
      const top = Number(svg.dataset?.plot3dReserveTop);
      const right = Number(svg.dataset?.plot3dReserveRight);
      const bottom = Number(svg.dataset?.plot3dReserveBottom);
      const legendWidth = Number(svg.dataset?.plot3dLegendReserveWidth);
      const titleReserveRight = Number(svg.dataset?.plot3dTitleReserveRight);
      const titleReserveBottom = Number(svg.dataset?.plot3dTitleReserveBottom);
      if(!Number.isFinite(baseWidth) || baseWidth <= 0
        || !Number.isFinite(baseHeight) || baseHeight <= 0
        || !Number.isFinite(canonicalWidth) || canonicalWidth <= 0
        || !Number.isFinite(canonicalHeight) || canonicalHeight <= 0
        || !Number.isFinite(minX) || !Number.isFinite(minY)
        || !Number.isFinite(maxX) || !Number.isFinite(maxY)){
        return;
      }
      let rotationLimits = null;
      try{ rotationLimits = JSON.parse(svg.dataset?.plot3dRotationLimits || 'null'); }catch(_err){ rotationLimits = null; }
      const plot = root !== svg && root.contains?.(svg) ? root : (svg.parentElement || null);
      chartStyle.stagePlot3dViewport({
        svg,
        plot,
        svgBox: svg.closest?.('.svgbox') || null,
        baseWidth,
        baseHeight,
        canonicalWidth,
        canonicalHeight,
        legendWidth: Number.isFinite(legendWidth) && legendWidth >= 0 ? legendWidth : 0,
        refineLegendReserve: false,
        safeViewport: {
          // New caches store the physical viewport separately from the
          // rotation-safe diagnostic envelope. Older caches used the latter
          // as the viewBox, so fall back to those values for migration.
          minX: Number.isFinite(safeMinX) ? safeMinX : minX,
          minY: Number.isFinite(safeMinY) ? safeMinY : minY,
          maxX: Number.isFinite(safeMaxX) ? safeMaxX : maxX,
          maxY: Number.isFinite(safeMaxY) ? safeMaxY : maxY,
          titleExtensions: {
            right: Number.isFinite(titleReserveRight) && titleReserveRight >= 0 ? titleReserveRight : 0,
            bottom: Number.isFinite(titleReserveBottom) && titleReserveBottom >= 0 ? titleReserveBottom : 0
          },
          left: Number.isFinite(left) ? Math.max(0, left) : Math.max(0, -minX),
          top: Number.isFinite(top) ? Math.max(0, top) : Math.max(0, -minY),
          right: Number.isFinite(right) ? Math.max(0, right) : Math.max(0, maxX - canonicalWidth),
          bottom: Number.isFinite(bottom) ? Math.max(0, bottom) : Math.max(0, maxY - canonicalHeight),
          rotationLimits
        }
      }).commit();
      if(summaryViewport){
        const summaryBaseWidth = Number.isFinite(summaryViewport.baseWidth) && summaryViewport.baseWidth > 0
          ? summaryViewport.baseWidth
          : baseWidth;
        const summaryBaseHeight = Number.isFinite(summaryViewport.baseHeight) && summaryViewport.baseHeight > 0
          ? summaryViewport.baseHeight
          : baseHeight;
        const summaryRightWidth = Number.isFinite(summaryViewport.rightWidth) && summaryViewport.rightWidth >= 0
          ? summaryViewport.rightWidth
          : (Number.isFinite(legendWidth) && legendWidth >= 0 ? legendWidth : Math.max(0, canonicalWidth - baseWidth));
        const summaryBaseBottom = Number.isFinite(summaryViewport.bottomHeight) && summaryViewport.bottomHeight >= 0
          ? summaryViewport.bottomHeight
          : 0;
        const summaryLeftWidth = Number.isFinite(summaryViewport.leftWidth) && summaryViewport.leftWidth >= 0
          ? summaryViewport.leftWidth
          : 0;
        const summaryTopHeight = Number.isFinite(summaryViewport.topHeight) && summaryViewport.topHeight >= 0
          ? summaryViewport.topHeight
          : 0;
        chartStyle.stageGraphContentViewport({
          svg,
          plot,
          svgBox: svg.closest?.('.svgbox') || null,
          baseWidth: summaryBaseWidth,
          baseHeight: summaryBaseHeight,
          rightWidth: summaryRightWidth,
          legendWidth: Number.isFinite(legendWidth) && legendWidth >= 0 ? legendWidth : summaryRightWidth,
          bottomHeight: summaryBaseBottom + summaryReserve,
          leftWidth: summaryLeftWidth,
          topHeight: summaryTopHeight,
          contentBounds: {
            minX: Number.isFinite(summaryViewport.minX) ? summaryViewport.minX : -summaryLeftWidth,
            minY: Number.isFinite(summaryViewport.minY) ? summaryViewport.minY : -summaryTopHeight,
            maxX: Number.isFinite(summaryViewport.maxX)
              ? summaryViewport.maxX
              : summaryBaseWidth + summaryRightWidth,
            maxY: Math.max(
              Number.isFinite(summaryViewport.maxY) ? summaryViewport.maxY : summaryBaseHeight + summaryBaseBottom,
              summaryBaseHeight + summaryBaseBottom + summaryReserve
            )
          },
          refineContentBounds: false,
          refineLegendReserve: false,
          allowLegendReserveShrink: false,
          includeCarriedStatsFigureSummary: false,
          renderedScaleX: Number.isFinite(summaryViewport.renderedScaleX) && summaryViewport.renderedScaleX > 0
            ? summaryViewport.renderedScaleX
            : 1,
          renderedScaleY: Number.isFinite(summaryViewport.renderedScaleY) && summaryViewport.renderedScaleY > 0
            ? summaryViewport.renderedScaleY
            : 1,
          applyRenderedScaleToSvgDimensions: true
        }).commit();
      }
      restored += 1;
    });
    return restored;
  };

  chartStyle.rehydrateContentViewports = function rehydrateContentViewports(root){
    return chartStyle.rehydratePlot3dViewports(root) + chartStyle.rehydrateGraphContentViewports(root);
  };

  // Compatibility name retained because component restore hooks predate the
  // generalized content-envelope contract.
  chartStyle.rehydrateLegendViewports = chartStyle.rehydrateGraphContentViewports;

  chartStyle.hasCurrentLegendViewportContract = function hasCurrentLegendViewportContract(root){
    if(!root){
      return true;
    }
    const legends = [];
    if(root.matches?.('[data-legend-viewport-content="true"]')){
      legends.push(root);
    }
    root.querySelectorAll?.('[data-legend-viewport-content="true"]').forEach(node => legends.push(node));
    return legends.every(legend => Number.isFinite(Number(legend.dataset?.legendCanonicalOriginX)));
  };

  chartStyle.drawPlotFrame = function drawPlotFrame(options){
    const opts = options || {};
    const svg = opts.svg;
    const margin = opts.margin;
    const plotW = Number(opts.plotW);
    const plotH = Number(opts.plotH);
    const doc = svg && (svg.ownerDocument || global.document);
    const stroke = opts.stroke || "#000";
    const strokeWidth = Number.isFinite(opts.strokeWidth) && opts.strokeWidth > 0 ? Number(opts.strokeWidth) : null;
    let sides = Array.isArray(opts.sides) ? opts.sides.slice() : (opts.sides === "all" ? ["top","right","bottom","left"] : []);
    if(!sides.length){ sides = ["top","right"]; }
    if(!svg || !margin || !Number.isFinite(plotW) || !Number.isFinite(plotH) || plotW <= 0 || plotH <= 0 || !doc){
      debugLog("Debug: chartStyle.drawPlotFrame skipped", { hasSvg: !!svg, hasMargin: !!margin, plotW, plotH, sides }); // Debug: frame skip reasoning
      return [];
    }
    const group = opts.group && typeof opts.group.appendChild === 'function' ? opts.group : svg;
    const coords = {
      top: { x1: margin.left, y1: margin.top, x2: margin.left + plotW, y2: margin.top },
      right: { x1: margin.left + plotW, y1: margin.top, x2: margin.left + plotW, y2: margin.top + plotH },
      bottom: { x1: margin.left, y1: margin.top + plotH, x2: margin.left + plotW, y2: margin.top + plotH },
      left: { x1: margin.left, y1: margin.top, x2: margin.left, y2: margin.top + plotH }
    };
    const drawn = [];
    sides.forEach(side => {
      const pos = coords[side];
      if(!pos) return;
      const line = doc && doc.createElementNS ? doc.createElementNS(NS, 'line') : null;
      if(!line) return;
      line.setAttribute('x1', pos.x1);
      line.setAttribute('y1', pos.y1);
      line.setAttribute('x2', pos.x2);
      line.setAttribute('y2', pos.y2);
      line.setAttribute('stroke', stroke);
      line.setAttribute('stroke-linecap', 'square');
      line.setAttribute('data-frame-edge', side);
      if(strokeWidth !== null){
        line.setAttribute('stroke-width', strokeWidth);
      }
      group.appendChild(line);
      drawn.push(side);
    });
    debugLog("Debug: chartStyle.drawPlotFrame applied", { sides: drawn, stroke, plotW, plotH, strokeWidth: strokeWidth ?? 'auto' }); // Debug: frame draw summary with stroke scaling
    return drawn;
  };

  const labelLayout = Shared.labelLayout = Shared.labelLayout || {};
  const POINT_LABEL_DEFAULT_FONT_SIZE_PT = 10;
  const POINT_LABEL_DEFAULT_FONT_SIZE_PX = POINT_LABEL_DEFAULT_FONT_SIZE_PT * PT_TO_PX;
  const POINT_LABEL_MIN_FONT_SIZE_PT = 7;
  const POINT_LABEL_MIN_FONT_SIZE_PX = POINT_LABEL_MIN_FONT_SIZE_PT * PT_TO_PX;

  labelLayout.POINT_LABEL_DEFAULT_FONT_SIZE_PT = POINT_LABEL_DEFAULT_FONT_SIZE_PT;
  labelLayout.POINT_LABEL_DEFAULT_FONT_SIZE_PX = POINT_LABEL_DEFAULT_FONT_SIZE_PX;
  labelLayout.POINT_LABEL_MIN_FONT_SIZE_PT = POINT_LABEL_MIN_FONT_SIZE_PT;
  labelLayout.POINT_LABEL_MIN_FONT_SIZE_PX = POINT_LABEL_MIN_FONT_SIZE_PX;

  labelLayout.resolvePointLabelBaseFontSize = function resolvePointLabelBaseFontSize(){
    return POINT_LABEL_DEFAULT_FONT_SIZE_PX;
  };

  labelLayout.resolvePointLabelLeaderGeometry = function resolvePointLabelLeaderGeometry(bbox, point, options){
    const minX = Number(bbox?.minX) || 0;
    const maxX = Number(bbox?.maxX) || 0;
    const minY = Number(bbox?.minY) || 0;
    const maxY = Number(bbox?.maxY) || 0;
    const cx = Number(point?.cx) || 0;
    const cy = Number(point?.cy) || 0;
    const textY = Number(options?.textY) || 0;
    const leaderGap = Math.max(2, Number(options?.leaderGap) || 2);
    const sourceRadius = Math.max(0, Number(options?.sourceRadius) || 0);
    const startX = minX - leaderGap;
    const endX = maxX + leaderGap;
    const topY = minY - leaderGap;
    const bottomY = maxY + leaderGap;
    const trimSource = points => {
      if(sourceRadius <= 0 || points.length < 2){
        return points;
      }
      const dx = points[1].x - cx;
      const dy = points[1].y - cy;
      const length = Math.hypot(dx, dy);
      if(length <= sourceRadius + 0.5){
        return points;
      }
      const inset = Math.min(length * 0.45, sourceRadius);
      return [
        { x: cx + dx * inset / length, y: cy + dy * inset / length },
        ...points.slice(1)
      ];
    };
    if(cx <= startX + 1e-6){
      return {
        style: 'straight',
        side: 'start',
        points: trimSource([{ x: cx, y: cy }, { x: minX, y: textY }]),
        outsidePenalty: 0
      };
    }
    if(cx >= endX - 1e-6){
      return {
        style: 'straight',
        side: 'end',
        points: trimSource([{ x: cx, y: cy }, { x: maxX, y: textY }]),
        outsidePenalty: 0
      };
    }
    if(cy <= topY + 1e-6 && cx >= minX && cx <= maxX){
      return {
        style: 'straight',
        side: 'top',
        points: trimSource([{ x: cx, y: cy }, { x: cx, y: minY }]),
        outsidePenalty: 0
      };
    }
    if(cy >= bottomY - 1e-6 && cx >= minX && cx <= maxX){
      return {
        style: 'straight',
        side: 'bottom',
        points: trimSource([{ x: cx, y: cy }, { x: cx, y: maxY }]),
        outsidePenalty: 0
      };
    }
    return null;
  };

  labelLayout.resolvePinnedPointLabelPlacement = function resolvePinnedPointLabelPlacement(entry, position, options){
    const cx = Number(entry?.cx) || 0;
    const cy = Number(entry?.cy) || 0;
    const textWidth = Math.max(1, Number(options?.textWidth) || 1);
    const labelHeight = Math.max(1, Number(options?.labelHeight) || 1);
    const leaderGap = Math.max(2, Number(options?.leaderGap) || 2);
    const containerLeft = Number.isFinite(Number(options?.containerLeft)) ? Number(options.containerLeft) : 0;
    const containerRight = Number.isFinite(Number(options?.containerRight)) ? Number(options.containerRight) : containerLeft + textWidth + 4;
    const containerTop = Number.isFinite(Number(options?.containerTop)) ? Number(options.containerTop) : 0;
    const containerBottom = Number.isFinite(Number(options?.containerBottom)) ? Number(options.containerBottom) : containerTop + labelHeight + 4;
    const padding = Math.max(0, Number(options?.containerPadding) || 2);
    const anchor = position?.anchor === 'end' || position?.anchor === 'middle' ? position.anchor : 'start';
    const proposedX = Number(position?.x);
    const proposedY = Number(position?.y);
    if(!Number.isFinite(proposedX) || !Number.isFinite(proposedY)){
      return null;
    }
    const boxFromText = (textX, textY) => ({
      minX: anchor === 'start' ? textX : (anchor === 'end' ? textX - textWidth : textX - textWidth * 0.5),
      maxX: anchor === 'start' ? textX + textWidth : (anchor === 'end' ? textX : textX + textWidth * 0.5),
      minY: textY - labelHeight * 0.5,
      maxY: textY + labelHeight * 0.5
    });
    const textFromBox = box => ({
      x: anchor === 'start' ? box.minX : (anchor === 'end' ? box.maxX : (box.minX + box.maxX) * 0.5),
      y: (box.minY + box.maxY) * 0.5
    });
    const clampBox = source => {
      const box = { ...source };
      let shiftX = 0;
      let shiftY = 0;
      if(box.minX < containerLeft + padding){ shiftX = containerLeft + padding - box.minX; }
      else if(box.maxX > containerRight - padding){ shiftX = containerRight - padding - box.maxX; }
      if(box.minY < containerTop + padding){ shiftY = containerTop + padding - box.minY; }
      else if(box.maxY > containerBottom - padding){ shiftY = containerBottom - padding - box.maxY; }
      box.minX += shiftX;
      box.maxX += shiftX;
      box.minY += shiftY;
      box.maxY += shiftY;
      return box;
    };
    const fitsContainer = box => box.minX >= containerLeft + padding - 1e-6
      && box.maxX <= containerRight - padding + 1e-6
      && box.minY >= containerTop + padding - 1e-6
      && box.maxY <= containerBottom - padding + 1e-6;
    const makePlacement = box => {
      const clamped = clampBox(box);
      if(!fitsContainer(clamped)){ return null; }
      const text = textFromBox(clamped);
      const geometry = labelLayout.resolvePointLabelLeaderGeometry(clamped, { cx, cy }, {
        textY: text.y,
        leaderGap,
        sourceRadius: Math.max(0, Number(entry?.radius) || 0)
      });
      if(!geometry){ return null; }
      const leaderSegments = geometry.points.slice(1).map((point, index) => ({
        x1: geometry.points[index].x,
        y1: geometry.points[index].y,
        x2: point.x,
        y2: point.y
      }));
      return {
        textX: text.x,
        textY: text.y,
        anchor,
        leaderStyle: geometry.style,
        leaderSide: geometry.side,
        leaderPoints: geometry.points,
        leaderSegments,
        bbox: clamped,
        envelope: leaderSegments.reduce((envelope, segment) => ({
          minX: Math.min(envelope.minX, segment.x1, segment.x2),
          maxX: Math.max(envelope.maxX, segment.x1, segment.x2),
          minY: Math.min(envelope.minY, segment.y1, segment.y2),
          maxY: Math.max(envelope.maxY, segment.y1, segment.y2)
        }), { ...clamped }),
        outsidePenalty: 0,
        aesthetic: 0,
        pinned: true
      };
    };
    const proposedBox = clampBox(boxFromText(proposedX, proposedY));
    const direct = makePlacement(proposedBox);
    if(direct){ return direct; }
    const width = proposedBox.maxX - proposedBox.minX;
    const height = proposedBox.maxY - proposedBox.minY;
    const candidates = [];
    const addCandidate = box => {
      const placement = makePlacement(box);
      if(!placement){ return; }
      const dx = placement.textX - proposedX;
      const dy = placement.textY - proposedY;
      candidates.push({ placement, distance: dx * dx + dy * dy });
    };
    addCandidate({ ...proposedBox, minX: cx + leaderGap, maxX: cx + leaderGap + width });
    addCandidate({ ...proposedBox, minX: cx - leaderGap - width, maxX: cx - leaderGap });
    const verticalMinX = Math.min(Math.max(cx - width * 0.5, containerLeft + padding), containerRight - padding - width);
    addCandidate({ minX: verticalMinX, maxX: verticalMinX + width, minY: cy + leaderGap, maxY: cy + leaderGap + height });
    addCandidate({ minX: verticalMinX, maxX: verticalMinX + width, minY: cy - leaderGap - height, maxY: cy - leaderGap });
    candidates.sort((a, b) => a.distance - b.distance);
    return candidates[0]?.placement || null;
  };

  labelLayout.enablePointLabelDrag = function enablePointLabelDrag(options = {}){
    const textNode = options.textNode;
    const leaderNode = options.leaderNode;
    const svg = options.svg;
    const entry = options.entry;
    const initialPlacement = options.placement;
    if(!textNode || !leaderNode || !svg || !entry || !initialPlacement || typeof Shared.enableLabelDrag !== 'function'){
      return false;
    }
    const containerLeft = Number.isFinite(Number(options.containerLeft)) ? Number(options.containerLeft) : 0;
    const containerRight = Number(options.containerRight);
    const containerTop = Number.isFinite(Number(options.containerTop)) ? Number(options.containerTop) : 0;
    const containerBottom = Number(options.containerBottom);
    if(!Number.isFinite(containerRight) || !Number.isFinite(containerBottom)){
      return false;
    }
    const textWidth = Math.max(1, initialPlacement.bbox.maxX - initialPlacement.bbox.minX);
    const labelHeight = Math.max(1, initialPlacement.bbox.maxY - initialPlacement.bbox.minY);
    const anchor = initialPlacement.anchor || 'start';
    const labelKey = String(entry.labelKey || '').trim();
    const leaderGap = Math.max(2, Number(options.leaderGap) || 2);
    const positionMetrics = {
      labelKey,
      cx: Number(entry.cx),
      cy: Number(entry.cy),
      radius: Math.max(0, Number(entry.radius) || 0),
      leaderGap,
      textWidth,
      labelHeight,
      anchor,
      containerLeft,
      containerRight,
      containerTop,
      containerBottom
    };
    if(!labelKey || !Object.values(positionMetrics).every(value => typeof value === 'string' || Number.isFinite(value))){
      return false;
    }
    if(textNode.dataset){
      textNode.dataset.pointLabelKey = labelKey;
      textNode.dataset.pointLabelDragMetrics = JSON.stringify(positionMetrics);
    }
    if(leaderNode.dataset){
      leaderNode.dataset.pointLabelLeaderKey = labelKey;
    }else{
      leaderNode.setAttribute('data-point-label-leader-key', labelKey);
    }
    let currentPlacement = initialPlacement;
    const applyLeader = placement => {
      const start = placement?.leaderPoints?.[0];
      const end = placement?.leaderPoints?.[1];
      if(!start || !end){ return; }
      leaderNode.setAttribute('x1', String(start.x));
      leaderNode.setAttribute('y1', String(start.y));
      leaderNode.setAttribute('x2', String(end.x));
      leaderNode.setAttribute('y2', String(end.y));
    };
    const resolve = position => {
      const placement = labelLayout.resolvePinnedPointLabelPlacement(entry, {
        x: position.x,
        y: position.y,
        anchor
      }, {
        textWidth,
        labelHeight,
        leaderGap: options.leaderGap,
        containerLeft,
        containerRight,
        containerTop,
        containerBottom
      });
      if(placement){ currentPlacement = placement; }
      return placement || currentPlacement;
    };
    textNode.setAttribute('pointer-events', 'all');
    textNode.setAttribute('data-point-label-key', String(entry.labelKey || ''));
    if(textNode.dataset){
      textNode.dataset.pointLabelContainerLeft = String(containerLeft);
      textNode.dataset.pointLabelContainerRight = String(containerRight);
      textNode.dataset.pointLabelContainerTop = String(containerTop);
      textNode.dataset.pointLabelContainerBottom = String(containerBottom);
    }
    applyLeader(initialPlacement);
    Shared.enableLabelDrag(textNode, svg, {
      owner: options.owner || options.session || null,
      tabId: options.tabId || options.session?.tabId || null,
      normalizeDuringDrag: true,
      recordUndo: true,
      normalizePosition(position){
        const placement = resolve(position);
        return { x: placement.textX, y: placement.textY };
      },
      onDragMove(position){
        const placement = resolve(position);
        applyLeader(placement);
      },
      onPositionChange(position){
        const placement = resolve(position);
        applyLeader(placement);
        if(typeof options.onPositionChange === 'function'){
          const width = Math.max(1, containerRight - containerLeft);
          const height = Math.max(1, containerBottom - containerTop);
          options.onPositionChange({
            x: placement.textX,
            y: placement.textY,
            relX: (placement.textX - containerLeft) / width,
            relY: (placement.textY - containerTop) / height,
            anchor: placement.anchor
          });
        }
      }
    });
    return true;
  };

  labelLayout.rehydratePointLabelDrags = function rehydratePointLabelDrags(svg, options = {}){
    if(!svg){ return false; }
    const labels = Array.from(svg.querySelectorAll?.("g[data-layer='point-labels'] text[data-point-label-key]") || []);
    if(!labels.length){ return true; }
    if(typeof options.onPositionChange !== 'function'){
      return false;
    }
    const leadersByKey = new Map(Array.from(
      svg.querySelectorAll?.("g[data-layer='point-labels'] line[data-point-label-leader-key]") || []
    ).map(leader => [String(leader.dataset?.pointLabelLeaderKey || ''), leader]));
    return labels.every(textNode => {
      let metrics;
      try{
        metrics = JSON.parse(textNode.dataset?.pointLabelDragMetrics || 'null');
      }catch(_err){
        metrics = null;
      }
      const labelKey = String(textNode.dataset?.pointLabelKey || '').trim();
      const leaderNode = leadersByKey.get(labelKey);
      const x = Number(textNode.getAttribute('x'));
      const y = Number(textNode.getAttribute('y'));
      const leaderPoints = leaderNode ? [
        { x: Number(leaderNode.getAttribute('x1')), y: Number(leaderNode.getAttribute('y1')) },
        { x: Number(leaderNode.getAttribute('x2')), y: Number(leaderNode.getAttribute('y2')) }
      ] : [];
      if(!labelKey || metrics?.labelKey !== labelKey || !leaderNode
        || !Number.isFinite(x) || !Number.isFinite(y)
        || leaderPoints.length !== 2
        || !leaderPoints.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))
        || ![
          metrics.cx, metrics.cy, metrics.radius, metrics.leaderGap,
          metrics.textWidth, metrics.labelHeight, metrics.containerLeft,
          metrics.containerRight, metrics.containerTop, metrics.containerBottom
        ].every(value => Number.isFinite(Number(value)))
        || Number(metrics.containerRight) <= Number(metrics.containerLeft)
        || Number(metrics.containerBottom) <= Number(metrics.containerTop)){
        return false;
      }
      const anchor = metrics.anchor === 'end' || metrics.anchor === 'middle'
        ? metrics.anchor
        : 'start';
      const textWidth = Math.max(1, Number(metrics.textWidth));
      const labelHeight = Math.max(1, Number(metrics.labelHeight));
      const minX = anchor === 'start' ? x : (anchor === 'end' ? x - textWidth : x - textWidth * 0.5);
      const bbox = {
        minX,
        maxX: minX + textWidth,
        minY: y - labelHeight * 0.5,
        maxY: y + labelHeight * 0.5
      };
      return labelLayout.enablePointLabelDrag({
        textNode,
        leaderNode,
        svg,
        owner: options.owner || null,
        tabId: options.tabId || options.owner?.tabId || null,
        entry: {
          labelKey,
          cx: Number(metrics.cx),
          cy: Number(metrics.cy),
          radius: Math.max(0, Number(metrics.radius))
        },
        placement: {
          textX: x,
          textY: y,
          anchor,
          bbox,
          leaderPoints
        },
        leaderGap: Number(metrics.leaderGap),
        containerLeft: Number(metrics.containerLeft),
        containerRight: Number(metrics.containerRight),
        containerTop: Number(metrics.containerTop),
        containerBottom: Number(metrics.containerBottom),
        onPositionChange: position => options.onPositionChange(labelKey, position, textNode)
      });
    });
  };

  labelLayout.computeConvexHull2d = function computeConvexHull2d(points){
    if(!Array.isArray(points) || points.length === 0){
      return [];
    }
    const cleaned = [];
    for(let i = 0; i < points.length; i += 1){
      const pt = points[i];
      const x = Number(pt?.x);
      const y = Number(pt?.y);
      if(Number.isFinite(x) && Number.isFinite(y)){
        cleaned.push({ x, y });
      }
    }
    if(cleaned.length <= 2){
      return cleaned;
    }
    const sorted = cleaned.slice().sort((a, b) => {
      if(a.x === b.x){
        return a.y - b.y;
      }
      return a.x - b.x;
    });
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower = [];
    for(let i = 0; i < sorted.length; i += 1){
      const p = sorted[i];
      while(lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0){
        lower.pop();
      }
      lower.push(p);
    }
    const upper = [];
    for(let i = sorted.length - 1; i >= 0; i -= 1){
      const p = sorted[i];
      while(upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0){
        upper.pop();
      }
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  };

  labelLayout.readFontSizeFromNodes = function readFontSizeFromNodes(nodes){
    if(!nodes || typeof nodes.length !== 'number'){
      return null;
    }
    let minSize = Infinity;
    let found = false;
    for(let i = 0; i < nodes.length; i += 1){
      const node = nodes[i];
      const attr = node && typeof node.getAttribute === 'function' ? node.getAttribute('font-size') : null;
      const size = Number.parseFloat(attr);
      if(Number.isFinite(size) && size > 0){
        found = true;
        if(size < minSize){
          minSize = size;
        }
      }
    }
    if(!found){
      return null;
    }
    return minSize;
  };

  labelLayout.computePointLabelLayout = function computePointLabelLayout(entries, options){
    if(!Array.isArray(entries) || !entries.length){
      return [];
    }
    const plotLeft = Number(options?.plotLeft) || 0;
    const plotRight = Number(options?.plotRight) || 0;
    const plotTop = Number(options?.plotTop) || 0;
    const plotBottom = Number(options?.plotBottom) || 0;
    const resolveContainerEdge = (value, fallback) => {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : fallback;
    };
    const containerLeft = resolveContainerEdge(options?.containerLeft, plotLeft);
    const containerRight = resolveContainerEdge(options?.containerRight, plotRight);
    const containerTop = resolveContainerEdge(options?.containerTop, plotTop);
    const containerBottom = resolveContainerEdge(options?.containerBottom, plotBottom);
    const labelFontSize = Math.max(6, Number(options?.labelFontSize) || 10);
    const leaderGap = Math.max(2, Number(options?.leaderGap) || 2);
    const leaderScale = Math.max(0.45, Math.min(1, Number(options?.leaderScale) || 1));
    const directLabels = options?.placementMode === 'direct';
    const angleSteps = Math.max(8, Math.min(36, Number(options?.angleSteps) || 16));
    const maxLeaderScale = Math.max(1, Math.min(5, Number(options?.maxLeaderScale) || 5));
    const labelClearance = Math.max(1.5, labelFontSize * 0.12);
    const leaderClearance = Math.max(1, labelFontSize * 0.08);
    const pointClearance = Math.max(1, labelFontSize * 0.1);
    const measureText = typeof options?.measureText === 'function' ? options.measureText : null;
    const font = options?.font || null;
    const fontStyles = options?.fontStyles && typeof options.fontStyles === 'object'
      ? options.fontStyles
      : null;
    const enforceHull = options?.enforceHull === true;
    const hullPenalty = Math.max(1, Number(options?.hullPenalty) || 14);
    const pointObstacleMap = new Map();
    (Array.isArray(options?.pointBounds) ? options.pointBounds : []).forEach((point, index) => {
      const normalized = {
        cx: Number(point?.cx) || 0,
        cy: Number(point?.cy) || 0,
        r: Math.max(0, Number(point?.r) || 0),
        pointId: point?.pointId ?? index,
        count: 1
      };
      const key = `${Math.round(normalized.cx * 100)}:${Math.round(normalized.cy * 100)}:${Math.round(normalized.r * 100)}`;
      const existing = pointObstacleMap.get(key);
      if(existing){
        existing.count += 1;
        existing.pointId = null;
      }else{
        pointObstacleMap.set(key, normalized);
      }
    });
    const pointBounds = Array.from(pointObstacleMap.values());
    const obstacleBoxes = Array.isArray(options?.obstacleBoxes) ? options.obstacleBoxes : [];
    const obstacleSegments = Array.isArray(options?.obstacleSegments) ? options.obstacleSegments : [];
    const normalizedHull = (Array.isArray(options?.plotHull) ? options.plotHull : [])
      .map(point => ({ x: Number(point?.x), y: Number(point?.y) }))
      .filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
    if(normalizedHull.length < 3){
      normalizedHull.length = 0;
    }

    const makeScore = (collisions = 0, severity = 0, aesthetic = 0) => ({ collisions, severity, aesthetic });
    const addScore = (target, source) => {
      target.collisions += source.collisions;
      target.severity += source.severity;
      target.aesthetic += source.aesthetic;
      return target;
    };
    const compareScores = (a, b) => {
      if(a.collisions !== b.collisions){ return a.collisions - b.collisions; }
      if(a.severity !== b.severity){ return a.severity - b.severity; }
      const aestheticDelta = a.aesthetic - b.aesthetic;
      return Math.abs(aestheticDelta) > 1e-9 ? aestheticDelta : 0;
    };
    const pointOnSegment = (px, py, ax, ay, bx, by) => {
      const cross = (px - ax) * (by - ay) - (py - ay) * (bx - ax);
      if(Math.abs(cross) > 1e-6){ return false; }
      const dot = (px - ax) * (bx - ax) + (py - ay) * (by - ay);
      const lengthSq = (bx - ax) ** 2 + (by - ay) ** 2;
      return dot >= -1e-6 && dot <= lengthSq + 1e-6;
    };
    const pointInPolygon = (x, y, polygon) => {
      if(polygon.length < 3){ return true; }
      let inside = false;
      for(let i = 0, j = polygon.length - 1; i < polygon.length; j = i++){
        const a = polygon[i];
        const b = polygon[j];
        if(pointOnSegment(x, y, a.x, a.y, b.x, b.y)){ return true; }
        if(((a.y > y) !== (b.y > y)) && (x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x)){
          inside = !inside;
        }
      }
      return inside;
    };
    const boxInsideHull = box => !normalizedHull.length || (
      pointInPolygon(box.minX, box.minY, normalizedHull)
      && pointInPolygon(box.maxX, box.minY, normalizedHull)
      && pointInPolygon(box.maxX, box.maxY, normalizedHull)
      && pointInPolygon(box.minX, box.maxY, normalizedHull)
    );
    const nudgeBoxInsideHull = (box, sourceX, sourceY) => {
      if(!normalizedHull.length || boxInsideHull(box)){
        return { shiftX: 0, shiftY: 0, inside: true };
      }
      const dx = sourceX - (box.minX + box.maxX) / 2;
      const dy = sourceY - (box.minY + box.maxY) / 2;
      for(let step = 1; step <= 12; step += 1){
        const factor = step / 12;
        const shifted = {
          minX: box.minX + dx * factor,
          maxX: box.maxX + dx * factor,
          minY: box.minY + dy * factor,
          maxY: box.maxY + dy * factor
        };
        if(boxInsideHull(shifted)){
          return { shiftX: dx * factor, shiftY: dy * factor, inside: true };
        }
      }
      return { shiftX: 0, shiftY: 0, inside: false };
    };
    const boxesIntersect = (a, b, clearance = 0) => a.minX < b.maxX + clearance
      && a.maxX > b.minX - clearance
      && a.minY < b.maxY + clearance
      && a.maxY > b.minY - clearance;
    const circleIntersectsBox = (point, box, clearance = 0) => {
      const nearestX = Math.max(box.minX, Math.min(point.cx, box.maxX));
      const nearestY = Math.max(box.minY, Math.min(point.cy, box.maxY));
      return Math.hypot(point.cx - nearestX, point.cy - nearestY) < point.r + clearance;
    };
    const distancePointToSegment = (px, py, segment) => {
      const dx = segment.x2 - segment.x1;
      const dy = segment.y2 - segment.y1;
      if(dx === 0 && dy === 0){ return Math.hypot(px - segment.x1, py - segment.y1); }
      const raw = ((px - segment.x1) * dx + (py - segment.y1) * dy) / (dx * dx + dy * dy);
      const t = Math.max(0, Math.min(1, raw));
      return Math.hypot(px - (segment.x1 + t * dx), py - (segment.y1 + t * dy));
    };
    const segmentsIntersect = (a, b) => {
      const orient = (p, q, r) => (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
      const p1 = { x: a.x1, y: a.y1 };
      const q1 = { x: a.x2, y: a.y2 };
      const p2 = { x: b.x1, y: b.y1 };
      const q2 = { x: b.x2, y: b.y2 };
      const o1 = orient(p1, q1, p2);
      const o2 = orient(p1, q1, q2);
      const o3 = orient(p2, q2, p1);
      const o4 = orient(p2, q2, q1);
      if(Math.abs(o1) < 1e-6 && pointOnSegment(p2.x, p2.y, p1.x, p1.y, q1.x, q1.y)){ return true; }
      if(Math.abs(o2) < 1e-6 && pointOnSegment(q2.x, q2.y, p1.x, p1.y, q1.x, q1.y)){ return true; }
      if(Math.abs(o3) < 1e-6 && pointOnSegment(p1.x, p1.y, p2.x, p2.y, q2.x, q2.y)){ return true; }
      if(Math.abs(o4) < 1e-6 && pointOnSegment(q1.x, q1.y, p2.x, p2.y, q2.x, q2.y)){ return true; }
      return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
    };
    const segmentDistance = (a, b) => {
      if(segmentsIntersect(a, b)){ return 0; }
      return Math.min(
        distancePointToSegment(a.x1, a.y1, b),
        distancePointToSegment(a.x2, a.y2, b),
        distancePointToSegment(b.x1, b.y1, a),
        distancePointToSegment(b.x2, b.y2, a)
      );
    };
    const segmentIntersectsBox = (segment, box, clearance = 0) => {
      const expanded = {
        minX: box.minX - clearance,
        maxX: box.maxX + clearance,
        minY: box.minY - clearance,
        maxY: box.maxY + clearance
      };
      const inside = (x, y) => x >= expanded.minX && x <= expanded.maxX && y >= expanded.minY && y <= expanded.maxY;
      if(inside(segment.x1, segment.y1) || inside(segment.x2, segment.y2)){ return true; }
      const edges = [
        { x1: expanded.minX, y1: expanded.minY, x2: expanded.maxX, y2: expanded.minY },
        { x1: expanded.maxX, y1: expanded.minY, x2: expanded.maxX, y2: expanded.maxY },
        { x1: expanded.maxX, y1: expanded.maxY, x2: expanded.minX, y2: expanded.maxY },
        { x1: expanded.minX, y1: expanded.maxY, x2: expanded.minX, y2: expanded.minY }
      ];
      return edges.some(edge => segmentsIntersect(segment, edge));
    };
    const pathIntersectsBox = (segments, box, clearance = 0) => segments.some(segment => segmentIntersectsBox(segment, box, clearance));
    const pathsConflict = (a, b, clearance = 0) => a.some(first => b.some(second => segmentDistance(first, second) < clearance));
    const leaderSegmentsFromPoints = points => points.slice(1).map((point, index) => ({
      x1: points[index].x,
      y1: points[index].y,
      x2: point.x,
      y2: point.y
    }));
    const leaderLength = segments => segments.reduce((total, segment) => total + Math.hypot(
      segment.x2 - segment.x1,
      segment.y2 - segment.y1
    ), 0);
    const envelopeFor = (box, segments) => segments.reduce((envelope, segment) => ({
      minX: Math.min(envelope.minX, segment.x1, segment.x2),
      maxX: Math.max(envelope.maxX, segment.x1, segment.x2),
      minY: Math.min(envelope.minY, segment.y1, segment.y2),
      maxY: Math.max(envelope.maxY, segment.y1, segment.y2)
    }), { ...box });

    const maxPointRadius = pointBounds.reduce((maximum, point) => Math.max(maximum, point.r), 0);
    const pointCellSize = Math.max(16, labelFontSize * 2, maxPointRadius * 2 + pointClearance);
    const pointGrid = new Map();
    if(pointBounds.length > 128){
      pointBounds.forEach(point => {
        const cellX = Math.floor(point.cx / pointCellSize);
        const cellY = Math.floor(point.cy / pointCellSize);
        const key = `${cellX}:${cellY}`;
        const bucket = pointGrid.get(key) || [];
        bucket.push(point);
        pointGrid.set(key, bucket);
      });
    }
    const queryPoints = envelope => {
      if(!pointGrid.size){ return pointBounds; }
      const minCellX = Math.floor((envelope.minX - maxPointRadius - pointClearance) / pointCellSize);
      const maxCellX = Math.floor((envelope.maxX + maxPointRadius + pointClearance) / pointCellSize);
      const minCellY = Math.floor((envelope.minY - maxPointRadius - pointClearance) / pointCellSize);
      const maxCellY = Math.floor((envelope.maxY + maxPointRadius + pointClearance) / pointCellSize);
      if((maxCellX - minCellX + 1) * (maxCellY - minCellY + 1) > 256){ return pointBounds; }
      const points = [];
      for(let cellX = minCellX; cellX <= maxCellX; cellX += 1){
        for(let cellY = minCellY; cellY <= maxCellY; cellY += 1){
          const bucket = pointGrid.get(`${cellX}:${cellY}`);
          if(bucket){ points.push(...bucket); }
        }
      }
      return points;
    };
    const isOwnPoint = (entry, point) => {
      if(entry?.pointId !== null && entry?.pointId !== undefined){
        return point.count === 1 && entry.pointId === point.pointId;
      }
      return point.count === 1
        && Math.abs((Number(entry?.cx) || 0) - point.cx) < 1e-6
        && Math.abs((Number(entry?.cy) || 0) - point.cy) < 1e-6;
    };
    const estimateWidth = (text, fontSpec, fontSize) => {
      if(measureText && fontSpec){
        const measured = measureText(text, fontSpec);
        const width = Number.isFinite(measured) ? measured : Number(measured?.width);
        if(Number.isFinite(width) && width > 0){ return width; }
      }
      return Math.max(fontSize * 0.6, text.length * fontSize * 0.6);
    };
    const staticCollisionScore = (entry, candidate, insideHull) => {
      const score = makeScore(0, 0, candidate.aesthetic);
      queryPoints(candidate.envelope).forEach(point => {
        if(circleIntersectsBox(point, candidate.bbox, pointClearance)){
          score.collisions += 1;
          score.severity += 12;
        }
        if(!isOwnPoint(entry, point) && candidate.leaderSegments.some(segment =>
          distancePointToSegment(point.cx, point.cy, segment) < point.r + pointClearance)){
          score.collisions += 1;
          score.severity += 7;
        }
      });
      obstacleBoxes.forEach(box => {
        if(boxesIntersect(candidate.bbox, box, labelClearance)){
          score.collisions += 1;
          score.severity += 12;
        }
        if(pathIntersectsBox(candidate.leaderSegments, box, leaderClearance)){
          score.collisions += 1;
          score.severity += 9;
        }
      });
      obstacleSegments.forEach(segment => {
        if(segmentIntersectsBox(segment, candidate.bbox, labelClearance)){
          score.collisions += 1;
          score.severity += 10;
        }
        if(candidate.leaderSegments.some(leader => segmentDistance(leader, segment) < leaderClearance)){
          score.collisions += 1;
          score.severity += 6;
        }
      });
      const overflow = Math.max(0, containerLeft - candidate.bbox.minX)
        + Math.max(0, candidate.bbox.maxX - containerRight)
        + Math.max(0, containerTop - candidate.bbox.minY)
        + Math.max(0, candidate.bbox.maxY - containerBottom);
      if(overflow > 0){
        score.collisions += 1;
        score.severity += 15 + overflow;
      }
      if(candidate.outsidePenalty > 0){
        score.collisions += 1;
        score.severity += 12 + candidate.outsidePenalty;
      }
      if(normalizedHull.length && (!insideHull || (enforceHull && candidate.leaderPoints.some(point =>
        !pointInPolygon(point.x, point.y, normalizedHull))))){
        score.collisions += 1;
        score.severity += hullPenalty;
      }
      return score;
    };

    const tau = Math.PI * 2;
    const angles = Array.from({ length: angleSteps }, (_, index) => index * tau / angleSteps);
    const ringStep = entries.length <= 80 ? 0.5 : 1;
    const scaleSteps = [];
    for(let scale = 1; scale <= maxLeaderScale + 1e-6; scale += ringStep){
      scaleSteps.push(scale);
    }
    const candidateBudget = Math.max(24, Math.min(160, Number(options?.maxCandidatesPerLabel) || (
      entries.length <= 24 ? 160 : entries.length <= 80 ? 96 : entries.length <= 200 ? 64 : 40
    )));
    let candidateId = 0;
    const buildCandidates = model => {
      const { entry, cx, cy, textWidth, baseOffset, fontSize, fontSpec, labelHeight: modelLabelHeight, leaderGap: modelLeaderGap } = model;
      const pinned = entry?.pinnedPosition && typeof entry.pinnedPosition === 'object'
        ? entry.pinnedPosition
        : null;
      if(pinned){
        const width = Math.max(1, containerRight - containerLeft);
        const height = Math.max(1, containerBottom - containerTop);
        const pinnedX = Number.isFinite(Number(pinned.relX))
          ? containerLeft + Number(pinned.relX) * width
          : Number(pinned.x);
        const pinnedY = Number.isFinite(Number(pinned.relY))
          ? containerTop + Number(pinned.relY) * height
          : Number(pinned.y);
        const placement = labelLayout.resolvePinnedPointLabelPlacement(entry, {
          x: pinnedX,
          y: pinnedY,
          anchor: pinned.anchor
        }, {
          textWidth,
          labelHeight: modelLabelHeight,
          leaderGap: modelLeaderGap,
          containerLeft,
          containerRight,
          containerTop,
          containerBottom
        });
        if(!placement){ return []; }
        const candidate = {
          id: candidateId++,
          ...placement,
          fontSize,
          fontSpec,
          leaderGap: modelLeaderGap
        };
        candidate.staticScore = staticCollisionScore(entry, candidate, boxInsideHull(candidate.bbox));
        return [candidate];
      }
      const candidates = [];
      const seen = new Set();
      const direction = directLabels && Number.isFinite(entry.preferredAngle) ? entry.preferredAngle : null;
      angles.forEach(offsetAngle => {
        const angle = offsetAngle + (direction ?? 0);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        if(direction !== null && Math.cos(offsetAngle) < -1e-6){ return; }
        scaleSteps.forEach(scale => {
          let textX = cx + cos * baseOffset * scale;
          let textY = cy + sin * baseOffset * scale;
          const anchor = directLabels && Math.abs(cos) < 0.38 ? 'middle' : (cos >= 0 ? 'start' : 'end');
          if(directLabels){ textY += sin * modelLabelHeight * 0.5; }
          const leftOffset = anchor === 'middle' ? textWidth / 2 : (anchor === 'end' ? textWidth : 0);
          let bbox = {
            minX: textX - leftOffset,
            maxX: textX - leftOffset + textWidth,
            minY: textY - modelLabelHeight * 0.5,
            maxY: textY + modelLabelHeight * 0.5
          };
          let shiftX = 0;
          let shiftY = 0;
          if(bbox.minX < containerLeft + 2){ shiftX = containerLeft + 2 - bbox.minX; }
          else if(bbox.maxX > containerRight - 2){ shiftX = containerRight - 2 - bbox.maxX; }
          if(bbox.minY < containerTop + 2){ shiftY = containerTop + 2 - bbox.minY; }
          else if(bbox.maxY > containerBottom - 2){ shiftY = containerBottom - 2 - bbox.maxY; }
          if(shiftX || shiftY){
            textX += shiftX;
            textY += shiftY;
            bbox = {
              minX: bbox.minX + shiftX,
              maxX: bbox.maxX + shiftX,
              minY: bbox.minY + shiftY,
              maxY: bbox.maxY + shiftY
            };
          }
          if(bbox.minX < containerLeft + 2 - 1e-6
            || bbox.maxX > containerRight - 2 + 1e-6
            || bbox.minY < containerTop + 2 - 1e-6
            || bbox.maxY > containerBottom - 2 + 1e-6){
            return;
          }
          let insideHull = boxInsideHull(bbox);
          if(directLabels){
            const dx = Math.max(bbox.minX - cx, 0, cx - bbox.maxX);
            const dy = Math.max(bbox.minY - cy, 0, cy - bbox.maxY);
            const distance = Math.hypot(dx, dy);
            const nearestX = Math.max(bbox.minX, Math.min(cx, bbox.maxX));
            const nearestY = Math.max(bbox.minY, Math.min(cy, bbox.maxY));
            if(distance < (Number(entry.radius) || 0) + pointClearance
              || distance > baseOffset * maxLeaderScale + modelLabelHeight / 2
              || (direction !== null && (nearestX - cx) * Math.cos(direction) + (nearestY - cy) * Math.sin(direction) < -1e-6)){
              return;
            }
            const key = [Math.round(textX * 10), Math.round(textY * 10), anchor].join(':');
            if(seen.has(key)){ return; }
            seen.add(key);
            const candidate = {
              id: candidateId++, textX, textY, anchor, bbox, fontSize, fontSpec,
              leaderPoints: [], leaderSegments: [], envelope: bbox, outsidePenalty: 0,
              aesthetic: distance / baseOffset + (direction === null ? 0 : (1 - Math.cos(offsetAngle)) * 0.8)
            };
            candidate.staticScore = staticCollisionScore(entry, candidate, insideHull);
            candidates.push(candidate);
            return;
          }
          if(normalizedHull.length && enforceHull && !insideHull){
            const nudge = nudgeBoxInsideHull(bbox, cx, cy);
            const nudgedBox = {
              minX: bbox.minX + nudge.shiftX,
              maxX: bbox.maxX + nudge.shiftX,
              minY: bbox.minY + nudge.shiftY,
              maxY: bbox.maxY + nudge.shiftY
            };
            const nudgedGeometry = labelLayout.resolvePointLabelLeaderGeometry(nudgedBox, { cx, cy }, {
              textY: textY + nudge.shiftY,
              leaderGap: modelLeaderGap,
              sourceRadius: Math.max(0, Number(entry?.radius) || 0)
            });
            if(nudge.inside && nudgedGeometry && (nudge.shiftX || nudge.shiftY)){
              textX += nudge.shiftX;
              textY += nudge.shiftY;
              bbox = nudgedBox;
            }
            insideHull = nudge.inside && !!nudgedGeometry;
          }
          if(bbox.minX < containerLeft + 2 - 1e-6
            || bbox.maxX > containerRight - 2 + 1e-6
            || bbox.minY < containerTop + 2 - 1e-6
            || bbox.maxY > containerBottom - 2 + 1e-6){
            return;
          }
          const geometry = labelLayout.resolvePointLabelLeaderGeometry(bbox, { cx, cy }, {
            textY,
            leaderGap: modelLeaderGap,
            sourceRadius: Math.max(0, Number(entry?.radius) || 0)
          });
          if(geometry){
            const key = [
              Math.round(textX * 10), Math.round(textY * 10), anchor,
              geometry.side
            ].join(':');
            if(seen.has(key)){ return; }
            seen.add(key);
            const leaderSegments = leaderSegmentsFromPoints(geometry.points);
            const verticalPreference = (sin + 1) * 0.06;
            const verticalAttachmentCost = geometry.side === 'top' || geometry.side === 'bottom' ? 0.4 : 0;
            const shiftCost = Math.hypot(shiftX, shiftY) / Math.max(1, fontSize) * 0.04;
            const candidate = {
              id: candidateId++,
              textX,
              textY,
              anchor,
              leaderStyle: geometry.style,
              leaderSide: geometry.side,
              leaderPoints: geometry.points,
              leaderSegments,
              bbox,
              fontSize,
              fontSpec,
              leaderGap: modelLeaderGap,
              outsidePenalty: geometry.outsidePenalty || 0,
              aesthetic: (scale - 1) * 0.14
                + leaderLength(leaderSegments) / Math.max(1, baseOffset) * 0.035
                + verticalPreference + verticalAttachmentCost + shiftCost
            };
            candidate.envelope = envelopeFor(bbox, leaderSegments);
            candidate.staticScore = staticCollisionScore(entry, candidate, insideHull);
            candidates.push(candidate);
          }
        });
      });
      candidates.sort((a, b) => compareScores(a.staticScore, b.staticScore) || a.id - b.id);
      return candidates.slice(0, candidateBudget);
    };

    let models = entries.map(entry => {
      const text = entry?.text ? String(entry.text).trim() : '';
      if(!text){ return null; }
      const cx = Number(entry?.cx) || 0;
      const cy = Number(entry?.cy) || 0;
      const fontKey = typeof entry?.fontKey === 'string' && entry.fontKey.trim()
        ? entry.fontKey.trim()
        : (entry?.labelKey ? `pointLabel:${entry.labelKey}` : '');
      const fontMetrics = chartStyle.resolveScopedLabelMeasureFont({
        styles: fontStyles,
        collection: 'labels',
        role: fontKey,
        fallbackPx: Number(entry?.fontSizePx) > 0 ? entry.fontSizePx : labelFontSize
      });
      const fontSize = Math.max(6, Number(fontMetrics?.fontSizePx) || labelFontSize);
      const fontSpec = fontMetrics?.fontSpec || font || chartStyle.makeFont(fontSize);
      const modelLabelHeight = Math.max(6, fontSize * 1.05);
      const modelLeaderGap = Math.max(2, Number(entry?.leaderGap) || Math.max(leaderGap, fontSize * 0.2));
      const baseOffset = directLabels
        ? Math.max(3, (Number(entry?.radius) || 0) + 2)
        : Math.max(fontSize * 0.85, 8, (Number(entry?.radius) || 0) * 1.6) * 2 * leaderScale;
      return {
        entry,
        cx,
        cy,
        text,
        stableKey: `${entry?.pointId ?? ''}|${cx.toFixed(6)}|${cy.toFixed(6)}|${text}`,
        // Keep a layout candidate available when a compact exported/test SVG is
        // narrower than the label itself. The rendered text may extend beyond
        // this planning box, but the point-label leader still has valid geometry.
        textWidth: Math.min(
          estimateWidth(text, fontSpec, fontSize),
          Math.max(1, containerRight - containerLeft - 4)
        ),
        fontSize,
        fontSpec,
        labelHeight: modelLabelHeight,
        leaderGap: modelLeaderGap,
        baseOffset,
        candidates: []
      };
    }).filter(Boolean);
    models.forEach(model => {
      model.candidates = buildCandidates(model);
      model.zeroStaticCandidates = model.candidates.reduce((count, candidate) =>
        count + (candidate.staticScore.collisions === 0 ? 1 : 0), 0);
      model.crowding = pointBounds.reduce((count, point) => count + (
        Math.hypot(point.cx - model.cx, point.cy - model.cy) < labelFontSize * 6 ? 1 : 0
      ), 0);
    });
    models = models.filter(model => model.candidates.length > 0);
    if(!models.length){
      return [];
    }

    const pairScore = (first, second) => {
      const score = makeScore();
      if(!boxesIntersect(first.envelope, second.envelope, labelClearance)){ return score; }
      if(boxesIntersect(first.bbox, second.bbox, labelClearance)){
        score.collisions += 1;
        score.severity += 14;
      }
      if(pathIntersectsBox(first.leaderSegments, second.bbox, leaderClearance)){
        score.collisions += 1;
        score.severity += 11;
      }
      if(pathIntersectsBox(second.leaderSegments, first.bbox, leaderClearance)){
        score.collisions += 1;
        score.severity += 11;
      }
      if(pathsConflict(first.leaderSegments, second.leaderSegments, leaderClearance)){
        score.collisions += 1;
        score.severity += 8;
      }
      return score;
    };
    const candidateContribution = (modelIndex, candidateIndex, selected) => {
      const candidate = models[modelIndex].candidates[candidateIndex];
      const score = makeScore();
      addScore(score, candidate.staticScore);
      selected.forEach((selectedIndex, otherIndex) => {
        if(otherIndex === modelIndex || selectedIndex < 0){ return; }
        addScore(score, pairScore(candidate, models[otherIndex].candidates[selectedIndex]));
      });
      return score;
    };
    const chooseCandidate = (modelIndex, selected) => {
      let bestIndex = 0;
      let bestScore = null;
      models[modelIndex].candidates.forEach((candidate, index) => {
        const score = candidateContribution(modelIndex, index, selected);
        if(bestScore === null || compareScores(score, bestScore) < 0
          || (compareScores(score, bestScore) === 0 && candidate.id < models[modelIndex].candidates[bestIndex].id)){
          bestIndex = index;
          bestScore = score;
        }
      });
      return bestIndex;
    };
    const selectionScore = selected => {
      const score = makeScore();
      selected.forEach((candidateIndex, modelIndex) => {
        addScore(score, models[modelIndex].candidates[candidateIndex].staticScore);
        for(let otherIndex = modelIndex + 1; otherIndex < selected.length; otherIndex += 1){
          addScore(score, pairScore(
            models[modelIndex].candidates[candidateIndex],
            models[otherIndex].candidates[selected[otherIndex]]
          ));
        }
      });
      return score;
    };
    const constrainedOrder = models.map((model, index) => index).sort((a, b) => {
      const first = models[a];
      const second = models[b];
      return first.zeroStaticCandidates - second.zeroStaticCandidates
        || second.crowding - first.crowding
        || second.textWidth - first.textWidth
        || first.stableKey.localeCompare(second.stableKey);
    });
    const stableOrder = models.map((model, index) => index).sort((a, b) =>
      models[a].stableKey.localeCompare(models[b].stableKey));
    const startOrders = [constrainedOrder];
    if(models.length <= 80){ startOrders.push(stableOrder); }
    if(models.length <= 8){ startOrders.push(constrainedOrder.slice().reverse()); }
    const uniqueOrders = startOrders.filter((order, index, all) =>
      all.findIndex(candidate => candidate.join(',') === order.join(',')) === index);
    const maxPasses = models.length <= 8 ? 5 : models.length <= 60 ? 3 : models.length <= 150 ? 2 : 1;
    const constrainedRank = new Map(constrainedOrder.map((modelIndex, rank) => [modelIndex, rank]));
    const refineSelection = (selected, passLimit = maxPasses) => {
      for(let pass = 0; pass < passLimit; pass += 1){
        const conflictLoad = selected.map((candidateIndex, modelIndex) => {
          const score = models[modelIndex].candidates[candidateIndex].staticScore;
          let collisions = score.collisions;
          selected.forEach((otherCandidateIndex, otherIndex) => {
            if(otherIndex === modelIndex){ return; }
            collisions += pairScore(
              models[modelIndex].candidates[candidateIndex],
              models[otherIndex].candidates[otherCandidateIndex]
            ).collisions;
          });
          return collisions;
        });
        const order = constrainedOrder.slice().sort((a, b) => conflictLoad[b] - conflictLoad[a]
          || constrainedRank.get(a) - constrainedRank.get(b));
        let changed = false;
        order.forEach(modelIndex => {
          const next = chooseCandidate(modelIndex, selected);
          if(next !== selected[modelIndex]){
            selected[modelIndex] = next;
            changed = true;
          }
        });
        if(!changed){ break; }
      }
      return selected;
    };

    let bestSelection = null;
    let bestScore = null;
    uniqueOrders.forEach(order => {
      const selected = new Array(models.length).fill(-1);
      order.forEach(modelIndex => {
        selected[modelIndex] = chooseCandidate(modelIndex, selected);
      });
      refineSelection(selected);
      const score = selectionScore(selected);
      if(bestScore === null || compareScores(score, bestScore) < 0){
        bestSelection = selected.slice();
        bestScore = score;
      }
    });

    if(bestSelection && bestScore.collisions > 0 && models.length <= 40){
      const conflictingPairs = [];
      for(let first = 0; first < models.length; first += 1){
        for(let second = first + 1; second < models.length; second += 1){
          const score = pairScore(
            models[first].candidates[bestSelection[first]],
            models[second].candidates[bestSelection[second]]
          );
          if(score.collisions > 0){ conflictingPairs.push({ first, second, score }); }
        }
      }
      conflictingPairs.sort((a, b) => b.score.severity - a.score.severity
        || `${models[a.first].stableKey}|${models[a.second].stableKey}`
          .localeCompare(`${models[b.first].stableKey}|${models[b.second].stableKey}`));
      conflictingPairs.slice(0, 6).forEach(({ first, second }) => {
        const firstLimit = Math.min(24, models[first].candidates.length);
        const secondLimit = Math.min(24, models[second].candidates.length);
        let bestFirst = bestSelection[first];
        let bestSecond = bestSelection[second];
        let bestPairScore = null;
        const scorePairChoice = (firstCandidateIndex, secondCandidateIndex) => {
          const firstCandidate = models[first].candidates[firstCandidateIndex];
          const secondCandidate = models[second].candidates[secondCandidateIndex];
          const score = makeScore();
          addScore(score, firstCandidate.staticScore);
          addScore(score, secondCandidate.staticScore);
          addScore(score, pairScore(firstCandidate, secondCandidate));
          bestSelection.forEach((candidateIndex, otherIndex) => {
            if(otherIndex === first || otherIndex === second){ return; }
            const other = models[otherIndex].candidates[candidateIndex];
            addScore(score, pairScore(firstCandidate, other));
            addScore(score, pairScore(secondCandidate, other));
          });
          return score;
        };
        for(let firstCandidate = 0; firstCandidate < firstLimit; firstCandidate += 1){
          for(let secondCandidate = 0; secondCandidate < secondLimit; secondCandidate += 1){
            const score = scorePairChoice(firstCandidate, secondCandidate);
            if(bestPairScore === null || compareScores(score, bestPairScore) < 0){
              bestPairScore = score;
              bestFirst = firstCandidate;
              bestSecond = secondCandidate;
            }
          }
        }
        const currentPairScore = scorePairChoice(bestSelection[first], bestSelection[second]);
        if(compareScores(bestPairScore, currentPairScore) < 0){
          bestSelection[first] = bestFirst;
          bestSelection[second] = bestSecond;
        }
      });
      refineSelection(bestSelection, 2);
      bestScore = selectionScore(bestSelection);
    }

    return models.map((model, index) => {
      const candidate = models[index].candidates[bestSelection[index]];
      const localScore = candidateContribution(index, bestSelection[index], bestSelection);
      return {
        entry: model.entry,
        placement: {
          ...candidate,
          collisionCount: localScore.collisions,
          layoutCollisionCount: bestScore.collisions,
          score: candidate.staticScore.aesthetic
        }
      };
    });
  };

  labelLayout.computePointLabelFontSize = function computePointLabelFontSize(baseFontSize, labelCount, plotWidth, plotHeight, options){
    const requestedMinimum = Number(options?.minFontSize);
    const minimum = Math.max(
      POINT_LABEL_MIN_FONT_SIZE_PX,
      Number.isFinite(requestedMinimum) && requestedMinimum > 0 ? requestedMinimum : 0
    );
    const maximum = Number(options?.maxFontSize);
    const applyBounds = value => {
      const capped = Number.isFinite(maximum) && maximum > 0 ? Math.min(value, maximum) : value;
      return Math.max(minimum, capped);
    };
    const safeBase = Math.max(minimum, Number(baseFontSize) || 10);
    const count = Math.max(0, Number(labelCount) || 0);
    const width = Math.max(1, Number(plotWidth) || 0);
    const height = Math.max(1, Number(plotHeight) || 0);
    if(count <= 0){
      return applyBounds(safeBase);
    }
    const area = width * height;
    const density = count / Math.max(1, area);
    const axisReference = 520;
    const axisScale = Math.max(0.25, Math.min(2.2, width / axisReference));
    const targetCount = 12;
    const countRatio = (targetCount + 2) / (count + 2);
    const countScale = Math.max(0.25, Math.min(3, countRatio * countRatio));
    const targetDensity = 0.0008;
    const densityRatio = density / targetDensity;
    const densityScale = 1 / Math.sqrt(1 + densityRatio * densityRatio);
    const combinedScale = axisScale * countScale * densityScale;
    const scale = Math.max(0.12, Math.min(2.6, combinedScale));
    return applyBounds(safeBase * scale);
  };

  /**
   * Render a compact SVG-native statistical annotation.
   * The helper is deliberately stateless: components own visibility, position,
   * persistence, and owner/session writes. This keeps the shared layer safe for
   * same-component tab isolation while normalizing presentation and dragging.
   */
  chartStyle.STATS_ANNOTATION_FONT_SCALE = 0.75;
  chartStyle.STATS_ANNOTATION_MIN_FONT_SIZE = 8;
  chartStyle.STATS_ANNOTATION_FONT_ROLE = 'statsSummary';
  chartStyle.STATS_ANNOTATION_FONT_KEY = 'statsSummary';

  function toFiniteChartNumber(value){
    if(value === null || value === undefined || value === ''){ return null; }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  chartStyle.resolveStatsAnnotationFontSize = function resolveStatsAnnotationFontSize(baseFontSize, options = {}){
    const base = Math.max(1, Number(baseFontSize) || 12);
    const scale = Number.isFinite(Number(options.scale))
      ? Math.max(0.1, Number(options.scale))
      : chartStyle.STATS_ANNOTATION_FONT_SCALE;
    const min = Number.isFinite(Number(options.min))
      ? Math.max(1, Number(options.min))
      : chartStyle.STATS_ANNOTATION_MIN_FONT_SIZE;
    return Math.max(min, base * scale);
  };

  chartStyle.resolveStatsAnnotationFontMetrics = function resolveStatsAnnotationFontMetrics(baseFontSize, options = {}){
    const fallbackPx = chartStyle.resolveStatsAnnotationFontSize(baseFontSize, options);
    if(typeof chartStyle.resolveScopedLabelMeasureFont !== 'function'){
      return {
        fontSizePx: fallbackPx,
        fontSpec: chartStyle.makeFont(fallbackPx),
        fontFamily: chartStyle.FONT_FAMILY,
        fontStyle: 'normal',
        fontWeight: 'normal'
      };
    }
    return chartStyle.resolveScopedLabelMeasureFont({
      styles: options.styles,
      role: options.role || chartStyle.STATS_ANNOTATION_FONT_ROLE,
      fallbackPx
    });
  };

  /**
   * Resolve a persisted statistical-annotation position against the current plot
   * frame. Relative coordinates are authoritative when present so annotations
   * preserve their visual position after graph resizing and archive reopen.
   */
  chartStyle.resolveStatsAnnotationPosition = function resolveStatsAnnotationPosition(stored, fallback, frame = {}){
    const originX = toFiniteChartNumber(frame.originX) ?? 0;
    const originY = toFiniteChartNumber(frame.originY) ?? 0;
    const width = Math.max(1, toFiniteChartNumber(frame.width) ?? 1);
    const height = Math.max(1, toFiniteChartNumber(frame.height) ?? 1);
    const fallbackX = toFiniteChartNumber(fallback?.x);
    const fallbackY = toFiniteChartNumber(fallback?.y);
    const relX = toFiniteChartNumber(stored?.relX);
    const relY = toFiniteChartNumber(stored?.relY);
    if(relX !== null && relY !== null){
      return { x: originX + relX * width, y: originY + relY * height };
    }
    const x = toFiniteChartNumber(stored?.x);
    const y = toFiniteChartNumber(stored?.y);
    if(x !== null && y !== null){
      return { x, y };
    }
    return {
      x: fallbackX ?? (originX + width),
      y: fallbackY ?? originY
    };
  };

  /**
   * Persist both absolute and frame-relative annotation coordinates. Components
   * remain the sole owners of the returned state and decide how it is committed
   * to their tab/session payload.
   */
  chartStyle.captureStatsAnnotationPosition = function captureStatsAnnotationPosition(position, frame = {}){
    const x = toFiniteChartNumber(position?.x);
    const y = toFiniteChartNumber(position?.y);
    if(x === null || y === null){
      return null;
    }
    const originX = toFiniteChartNumber(frame.originX) ?? 0;
    const originY = toFiniteChartNumber(frame.originY) ?? 0;
    const width = Math.max(1, toFiniteChartNumber(frame.width) ?? 1);
    const height = Math.max(1, toFiniteChartNumber(frame.height) ?? 1);
    return {
      x,
      y,
      relX: (x - originX) / width,
      relY: (y - originY) / height
    };
  };

  // Legends live in the outward right reserve, not on the plot's right rail.
  // New positions are relative to that stable reserve origin. Positions without
  // the anchor marker remain on the old plot-relative contract for compatibility.
  chartStyle.LEGEND_POSITION_ANCHOR = 'right-reserve';
  chartStyle.resolveLegendPosition = function resolveLegendPosition(stored, options = {}){
    const defaultX = toFiniteChartNumber(options.defaultX) ?? 0;
    const defaultY = toFiniteChartNumber(options.defaultY) ?? 0;
    const reserveOriginX = toFiniteChartNumber(options.reserveOriginX) ?? defaultX;
    const reserveOriginY = toFiniteChartNumber(options.reserveOriginY) ?? defaultY;
    const reserveScaleX = Math.max(1, toFiniteChartNumber(options.reserveScaleX) ?? 1);
    const reserveScaleY = Math.max(1, toFiniteChartNumber(options.reserveScaleY) ?? 1);
    const legacyOriginX = toFiniteChartNumber(options.legacyOriginX) ?? reserveOriginX;
    const legacyOriginY = toFiniteChartNumber(options.legacyOriginY) ?? reserveOriginY;
    const legacyScaleX = Math.max(1, toFiniteChartNumber(options.legacyScaleX) ?? reserveScaleX);
    const legacyScaleY = Math.max(1, toFiniteChartNumber(options.legacyScaleY) ?? reserveScaleY);
    const useReserveAnchor = String(stored?.anchor || '') === chartStyle.LEGEND_POSITION_ANCHOR;
    const relX = toFiniteChartNumber(stored?.relX);
    const relY = toFiniteChartNumber(stored?.relY);
    const absoluteX = toFiniteChartNumber(stored?.x);
    const absoluteY = toFiniteChartNumber(stored?.y);
    const x = useReserveAnchor && relX !== null
      ? reserveOriginX + relX * reserveScaleX
      : (!useReserveAnchor && relX !== null
        ? legacyOriginX + relX * legacyScaleX
        : (absoluteX ?? defaultX));
    const y = useReserveAnchor && relY !== null
      ? reserveOriginY + relY * reserveScaleY
      : (!useReserveAnchor && relY !== null
        ? legacyOriginY + relY * legacyScaleY
        : (absoluteY ?? defaultY));
    return {
      x,
      y,
      canonicalX: defaultX,
      canonicalY: defaultY,
      originX: reserveOriginX,
      originY: reserveOriginY,
      scaleX: reserveScaleX,
      scaleY: reserveScaleY,
      positionAnchor: chartStyle.LEGEND_POSITION_ANCHOR
    };
  };

  function readStatsAnnotationViewport(svg){
    const base = svg?.viewBox?.baseVal;
    if(base && Number.isFinite(base.x) && Number.isFinite(base.y)
      && Number.isFinite(base.width) && base.width > 0
      && Number.isFinite(base.height) && base.height > 0){
      return { left: base.x, top: base.y, right: base.x + base.width, bottom: base.y + base.height };
    }
    const viewBox = String(svg?.getAttribute?.('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if(viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0){
      return {
        left: viewBox[0],
        top: viewBox[1],
        right: viewBox[0] + viewBox[2],
        bottom: viewBox[1] + viewBox[3]
      };
    }
    const width = toFiniteChartNumber(svg?.getAttribute?.('width'));
    const height = toFiniteChartNumber(svg?.getAttribute?.('height'));
    return width !== null && width > 0 && height !== null && height > 0
      ? { left: 0, top: 0, right: width, bottom: height }
      : null;
  }

  function measureStatsAnnotationOffsets(text, lines, options = {}){
    const x = Number(text?.getAttribute?.('x')) || 0;
    const y = Number(text?.getAttribute?.('y')) || 0;
    try{
      const box = text?.getBBox?.();
      if(box && Number.isFinite(box.x) && Number.isFinite(box.y)
        && Number.isFinite(box.width) && box.width >= 0
        && Number.isFinite(box.height) && box.height >= 0){
        return {
          minX: box.x - x,
          maxX: box.x + box.width - x,
          minY: box.y - y,
          maxY: box.y + box.height - y
        };
      }
    }catch(_err){}
    const fontSize = Math.max(1, Number(options.fontSize) || 10);
    const lineHeight = Math.max(fontSize, Number(options.lineHeight) || fontSize * 1.2);
    const fontSpec = options.fontSpec || chartStyle.makeFont(fontSize);
    const width = Math.max(1, ...lines.map(line => chartStyle.measureText(line, fontSpec)));
    const anchor = options.textAnchor === 'start' || options.textAnchor === 'middle' ? options.textAnchor : 'end';
    const minX = anchor === 'start' ? 0 : (anchor === 'middle' ? -width / 2 : -width);
    return {
      minX,
      maxX: minX + width,
      minY: -fontSize * 0.82,
      maxY: Math.max(fontSize * 0.22, (lines.length - 1) * lineHeight + fontSize * 0.22)
    };
  }

  function constrainStatsAnnotationPosition(position, offsets, viewport, padding){
    const x = Number(position?.x);
    const y = Number(position?.y);
    if(!Number.isFinite(x) || !Number.isFinite(y) || !viewport || !offsets){
      return { x, y };
    }
    const minX = viewport.left + padding - offsets.minX;
    const maxX = viewport.right - padding - offsets.maxX;
    const minY = viewport.top + padding - offsets.minY;
    const maxY = viewport.bottom - padding - offsets.maxY;
    return {
      x: maxX >= minX ? Math.min(Math.max(x, minX), maxX) : minX,
      y: maxY >= minY ? Math.min(Math.max(y, minY), maxY) : minY
    };
  }

  function wrapStatsAnnotationLine(line, maxWidth, fontSpec){
    if(!(maxWidth > 0) || chartStyle.measureText(line, fontSpec) <= maxWidth){
      return [line];
    }
    const chunks = [];
    const splitLongToken = token => {
      let chunk = '';
      Array.from(token).forEach(character => {
        const candidate = chunk + character;
        if(chunk && chartStyle.measureText(candidate, fontSpec) > maxWidth){
          chunks.push(chunk);
          chunk = character;
        }else{
          chunk = candidate;
        }
      });
      return chunk;
    };
    let current = '';
    String(line).split(/\s+/).filter(Boolean).forEach(word => {
      const candidate = current ? `${current} ${word}` : word;
      if(chartStyle.measureText(candidate, fontSpec) <= maxWidth){
        current = candidate;
        return;
      }
      if(current){ chunks.push(current); }
      current = chartStyle.measureText(word, fontSpec) <= maxWidth ? word : splitLongToken(word);
    });
    if(current){ chunks.push(current); }
    return chunks.length ? chunks : [line];
  }

  function parseStatsAnnotationMathFragments(source){
    const rawText = String(source == null ? '' : source);
    const powerRuns = splitPower10Runs(rawText);
    const text = powerRuns.some(run => run.superscript)
      ? powerRuns.map(run => (run.superscript ? `^(${run.text})` : run.text)).join('')
      : rawText;
    const fragments = [];
    const push = (value, scriptDepth = 0) => {
      if(!value){ return; }
      const previous = fragments[fragments.length - 1];
      if(previous && previous.scriptDepth === scriptDepth){
        previous.text += value;
      }else{
        fragments.push({ text: value, scriptDepth });
      }
    };
    const findBalancedEnd = (start, open, close) => {
      let depth = 1;
      for(let index = start; index < text.length; index += 1){
        const char = text[index];
        if(char === open){ depth += 1; }
        else if(char === close){
          depth -= 1;
          if(depth === 0){ return index; }
        }
      }
      return -1;
    };
    const parseRange = (start, end, scriptDepth = 0) => {
      let cursor = start;
      let plainStart = start;
      const flushPlain = until => {
        if(until > plainStart){ push(text.slice(plainStart, until), scriptDepth); }
      };
      while(cursor < end){
        const expMatch = text.slice(cursor, end).match(/^exp\s*([\[(])/);
        if(expMatch){
          const open = expMatch[1];
          const close = open === '(' ? ')' : ']';
          const openIndex = cursor + expMatch[0].lastIndexOf(open);
          const closeIndex = findBalancedEnd(openIndex + 1, open, close);
          if(closeIndex >= 0 && closeIndex < end){
            flushPlain(cursor);
            push('e', scriptDepth);
            parseRange(openIndex + 1, closeIndex, scriptDepth + 1);
            cursor = closeIndex + 1;
            plainStart = cursor;
            continue;
          }
        }
        if(text[cursor] === '^'){
          let exponentStart = cursor + 1;
          let exponentEnd = exponentStart;
          let wrapped = false;
          const open = text[exponentStart];
          if(open === '(' || open === '['){
            const close = open === '(' ? ')' : ']';
            const closeIndex = findBalancedEnd(exponentStart + 1, open, close);
            if(closeIndex >= 0 && closeIndex < end){
              exponentStart += 1;
              exponentEnd = closeIndex;
              wrapped = true;
            }
          }else{
            while(exponentEnd < end && /[0-9A-Za-z.+−-]/.test(text[exponentEnd])){
              exponentEnd += 1;
            }
          }
          if(exponentEnd > exponentStart){
            flushPlain(cursor);
            parseRange(exponentStart, exponentEnd, scriptDepth + 1);
            cursor = wrapped ? exponentEnd + 1 : exponentEnd;
            plainStart = cursor;
            continue;
          }
        }
        cursor += 1;
      }
      flushPlain(end);
    };
    parseRange(0, text.length, 0);
    return fragments.length ? fragments : [{ text, scriptDepth: 0 }];
  }

  chartStyle.parseStatsAnnotationMathFragments = parseStatsAnnotationMathFragments;

  chartStyle.renderStatsAnnotation = function renderStatsAnnotation(svg, options = {}){
    if(!svg || !svg.ownerDocument){
      return null;
    }
    const notationNormalizer = Shared.statsReporting && typeof Shared.statsReporting.normalizeNotationText === 'function'
      ? Shared.statsReporting.normalizeNotationText
      : null;
    const sourceLines = Array.isArray(options.lines)
      ? options.lines
          .map(value => String(value ?? '').trim())
          .filter(Boolean)
          .map(line => notationNormalizer ? notationNormalizer(line, { context: 'plot-annotation' }) : line)
      : [];
    if(!sourceLines.length){
      return null;
    }
    const x = Number(options.x);
    const y = Number(options.y);
    const fontSize = Math.max(1, Number(options.fontSize) || 10);
    if(!Number.isFinite(x) || !Number.isFinite(y)){
      return null;
    }
    const padding = Math.max(0, Number(options.containerPadding) || Math.max(2, fontSize * 0.25));
    const viewport = readStatsAnnotationViewport(svg);
    const availableWidth = viewport ? Math.max(1, viewport.right - viewport.left - padding * 2) : Infinity;
    const fontSpec = options.fontSpec || chartStyle.makeFont(fontSize);
    const lines = sourceLines.flatMap(line => wrapStatsAnnotationLine(line, availableWidth, fontSpec));
    const text = svg.ownerDocument.createElementNS(NS, 'text');
    text.setAttribute('x', String(x));
    text.setAttribute('y', String(y));
    text.setAttribute('font-size', String(fontSize));
    text.setAttribute('text-anchor', options.textAnchor || 'end');
    text.setAttribute('fill', options.fill || TEXT_COLOR);
    text.setAttribute('data-plot-stats-annotation', '1');
    if(options.className){
      text.setAttribute('class', String(options.className));
    }
    if(options.dataAttributes && typeof options.dataAttributes === 'object'){
      Object.entries(options.dataAttributes).forEach(([key, value]) => {
        if(value == null){ return; }
        const attr = String(key).startsWith('data-') ? String(key) : `data-${String(key)}`;
        text.setAttribute(attr, String(value));
      });
    }
    const lineHeight = Math.max(fontSize, Number(options.lineHeight) || fontSize * 1.2);
    const lineHeightEm = lineHeight / fontSize;
    chartStyle.appendMathTextLines(
      text,
      lines.map(line => parseStatsAnnotationMathFragments(line)),
      {
        x,
        lineHeightEm,
        partName: 'line-fragment',
        markLineStart: true,
        scriptDepthAttr: true,
        ariaLabel: lines.map(line => getAccessibleMathText(line)).join(' ')
      }
    );
    text.setAttribute('data-font-preserve-structure', 'children');
    svg.appendChild(text);
    const fontScopeId = options.fontScopeId || options.scopeId || svg.dataset?.fontScope || null;
    const fontKey = options.fontKey || chartStyle.STATS_ANNOTATION_FONT_KEY;
    const fontRole = options.fontRole || chartStyle.STATS_ANNOTATION_FONT_ROLE;
    if(global.Shared?.fontControls && typeof global.Shared.fontControls.markText === 'function'){
      global.Shared.fontControls.markText(text, {
        scopeId: fontScopeId,
        role: fontRole,
        key: fontKey,
        tabId: options.tabId || null
      });
    }else if(text.dataset){
      text.dataset.fontEditable = '1';
      if(fontScopeId){ text.dataset.fontScope = fontScopeId; }
      if(options.tabId){ text.dataset.fontTabId = String(options.tabId); }
      text.dataset.fontRole = fontRole;
      text.dataset.fontKey = fontKey;
    }
    const constrain = position => {
      const viewport = readStatsAnnotationViewport(svg);
      const offsets = measureStatsAnnotationOffsets(text, lines, {
        fontSize,
        lineHeight,
        fontSpec: options.fontSpec,
        textAnchor: options.textAnchor
      });
      return constrainStatsAnnotationPosition(position, offsets, viewport, padding);
    };
    const applyPosition = position => {
      const next = constrain(position);
      text.setAttribute('x', String(next.x));
      text.setAttribute('y', String(next.y));
      Array.from(text.children || []).forEach(child => {
        if(child.dataset?.statsLineStart === '1'){
          child.setAttribute('x', String(next.x));
        }else{
          child.removeAttribute('x');
        }
      });
      return next;
    };
    applyPosition({ x, y });
    if(options.draggable !== false && typeof Shared.enableLabelDrag === 'function'){
      Shared.enableLabelDrag(text, svg, {
        tabId: options.tabId || null,
        syncChildX: true,
        normalizeDuringDrag: true,
        normalizePosition: constrain,
        onDragEnd: typeof options.onDragEnd === 'function'
          ? position => options.onDragEnd(constrain(position))
          : undefined
      });
    }
    return text;
  };

})(typeof window !== 'undefined' ? window : globalThis);
