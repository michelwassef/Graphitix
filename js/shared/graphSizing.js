(function(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const chartStyle = Shared.chartStyle = Shared.chartStyle || {};
  const graphSizing = Shared.graphSizing = Shared.graphSizing || {};
  const GRAPH_SIZING_SCHEMA_VERSION = 3;

  const TYPE_TO_PAGE = Object.freeze({
    venn: { pageId: 'vennPage' },
    box: { pageId: 'boxPage' },
    scatter: { pageId: 'scatterPage' },
    pca: { pageId: 'pcaPage' },
    line: { pageId: 'linePage' },
    heatmap: { pageId: 'heatmapPage' },
    surface: { pageId: 'surfacePage' },
    roc: { pageId: 'rocPage' },
    survival: { pageId: 'survivalPage' },
    hist: { pageId: 'histPage' },
    pie: { pageId: 'piePage' }
  });

  let cssApplied = false;
  const sizingApplyOwnerTokens = new Map();
  const sizingApplyElementTokens = new WeakMap();
  let sizingApplySequence = 0;

  function normalizeTabId(value){
    const id = String(value || '').trim();
    return id || null;
  }

  function resolveSizingOwnerTabId(options = {}){
    return normalizeTabId(options.tabId || options.workspaceTabId || options.ownerTabId);
  }

  function resolveOwnerSvgBox(type, ownerTabId){
    const tabId = normalizeTabId(ownerTabId);
    if(!tabId){
      return null;
    }
    const helper = Shared.workspaceTabs || null;
    let root = null;
    try{
      root = typeof helper?.getMountedRoot === 'function'
        ? helper.getMountedRoot(tabId, type)
        : null;
      if(!root && typeof helper?.resolveTabScopedRoot === 'function'){
        root = helper.resolveTabScopedRoot(type, tabId, { allowPageFallback: false }) || null;
      }
    }catch(err){
      console.error('Shared.graphSizing.resolveOwnerSvgBox error', { type, ownerTabId: tabId, err });
      return null;
    }
    return root?.querySelector?.('.svgbox') || null;
  }

  function resolveSizingSessionGeneration(type, ownerTabId, options = {}){
    const explicit = Number(options.sessionGeneration || options.ownerSessionGeneration || 0);
    if(Number.isFinite(explicit) && explicit > 0){
      return explicit;
    }
    if(!ownerTabId){
      return 0;
    }
    try{
      const record = Shared.workspaceTabs?.getSessionRecord?.(ownerTabId, type) || null;
      const generation = Number(record?.generation) || 0;
      return generation > 0 ? generation : 0;
    }catch(_err){
      return 0;
    }
  }

  function debug(message, payload) {
    if (typeof Shared.debug === 'function') {
      Shared.debug(message, payload);
      return;
    }
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      if (typeof payload === 'undefined') {
        console.debug(message);
      } else {
        console.debug(message, payload);
      }
    }
  }

  function cloneValue(value){
    if(value == null){ return value; }
    try{
      return JSON.parse(JSON.stringify(value));
    }catch(err){
      return value;
    }
  }

  function ensureObject(value){
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  function toPositiveNumber(value){
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  }

  function isUnlimitedValue(value){
    if(value === null){ return true; }
    if(typeof value === 'number'){
      return value === Infinity;
    }
    return typeof value === 'string' && /^(?:infinity|none)$/i.test(value.trim());
  }

  function parsePxLike(value){
    if(typeof value === 'number'){
      return toPositiveNumber(value);
    }
    if(typeof value !== 'string'){
      return null;
    }
    const trimmed = value.trim();
    if(!trimmed){ return null; }
    if(/^infinity$/i.test(trimmed) || /^none$/i.test(trimmed)){
      return null;
    }
    const match = trimmed.match(/-?\d+(?:\.\d+)?/);
    return match ? toPositiveNumber(match[0]) : null;
  }

  function parseAspectRatioLike(value){
    if(typeof value === 'number'){
      return toPositiveNumber(value);
    }
    if(typeof value !== 'string'){
      return null;
    }
    const trimmed = value.trim();
    if(!trimmed || /^auto$/i.test(trimmed)){
      return null;
    }
    const ratioMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
    if(ratioMatch){
      const numerator = Number(ratioMatch[1]);
      const denominator = Number(ratioMatch[2]);
      return Number.isFinite(numerator) && numerator > 0 && Number.isFinite(denominator) && denominator > 0
        ? numerator / denominator
        : null;
    }
    return toPositiveNumber(trimmed);
  }

  function computeFallbackSizing(context){
    const baseWidth = Number(chartStyle?.DEFAULT_WIDTH) || 640;
    const baseHeight = Number(chartStyle?.DEFAULT_HEIGHT) || baseWidth;
    const minScale = Number(chartStyle?.RESIZE_MIN_SCALE) || 0.3;
    const maxScale = Number(chartStyle?.RESIZE_MAX_SCALE) || 3;
    const effectiveMaxScale = Math.max(maxScale, minScale);
    const sizing = {
      width: baseWidth,
      height: baseHeight,
      minWidth: Math.max(1, Math.round(baseWidth * minScale)),
      minHeight: Math.max(1, Math.round(baseHeight * minScale)),
      maxWidth: Math.max(baseWidth, Math.round(baseWidth * effectiveMaxScale)),
      maxHeight: Math.max(baseHeight, Math.round(baseHeight * effectiveMaxScale)),
      aspectRatio: chartStyle?.DEFAULT_ASPECT_RATIO || 1,
      aspectLocked: chartStyle?.DEFAULT_ASPECT_LOCKED === true
    };
    debug('Debug: graphSizing.computeFallbackSizing', { context, sizing });
    return sizing;
  }

  function cloneSizing(source){
    if(!source || typeof source !== 'object'){ return null; }
    return {
      width: Number(source.width),
      height: Number(source.height),
      minWidth: Number(source.minWidth),
      minHeight: Number(source.minHeight),
      maxWidth: Number(source.maxWidth),
      maxHeight: Number(source.maxHeight),
      aspectRatio: Number(source.aspectRatio),
      aspectLocked: source.aspectLocked === true
    };
  }

  function getSizingInternal(options){
    const context = options?.context || 'graph-sizing';
    let sizing = null;
    if(typeof chartStyle?.getSquareGraphSizing === 'function'){
      try {
        const resolved = chartStyle.getSquareGraphSizing({ context });
        if(resolved && typeof resolved === 'object'){
          sizing = cloneSizing(resolved);
        }
      } catch(err){
        console.error('Shared.graphSizing.getSizing chartStyle error', err);
      }
    }
    if(!sizing){
      sizing = computeFallbackSizing(context);
    }
    debug('Debug: graphSizing.getSizing resolved', { context, sizing });
    return sizing;
  }

  function setCssVariables(target, sizing){
    const style = target?.style;
    if(!style || !sizing){
      debug('Debug: graphSizing.setCssVariables skipped', { hasStyle: !!style, hasSizing: !!sizing });
      return;
    }
    const toPx = value => Number.isFinite(value) ? `${Math.round(value)}px` : null;
    const assignments = {
      '--graph-default-width': toPx(sizing.width),
      '--graph-default-height': toPx(sizing.height),
      '--graph-min-width': toPx(sizing.minWidth),
      '--graph-min-height': toPx(sizing.minHeight),
      '--graph-max-width': toPx(sizing.maxWidth),
      '--graph-max-height': toPx(sizing.maxHeight),
      '--graph-aspect-ratio': Number.isFinite(sizing.aspectRatio) && sizing.aspectRatio > 0
        ? String(sizing.aspectRatio)
        : '1'
    };
    Object.entries(assignments).forEach(([prop, value]) => {
      if(typeof value === 'string'){
        style.setProperty(prop, value);
      }
    });
    debug('Debug: graphSizing.setCssVariables applied', { sizing });
  }

  function buildNormalizedSizingRecord(raw, options = {}){
    const context = options.context || 'payload-graph-sizing';
    const fallback = getSizingInternal({ context });
    const source = ensureObject(raw);
    const rawDisplay = source.display && typeof source.display === 'object' ? source.display : source;

    const widthPx = toPositiveNumber(rawDisplay.widthPx)
      || toPositiveNumber(rawDisplay.width)
      || fallback.width;
    const heightPx = toPositiveNumber(rawDisplay.heightPx)
      || toPositiveNumber(rawDisplay.height)
      || fallback.height;
    const defaultWidthPx = toPositiveNumber(rawDisplay.defaultWidthPx)
      || toPositiveNumber(rawDisplay.defaultWidth)
      || widthPx;
    const defaultHeightPx = toPositiveNumber(rawDisplay.defaultHeightPx)
      || toPositiveNumber(rawDisplay.defaultHeight)
      || heightPx;
    const minWidthPx = toPositiveNumber(rawDisplay.minWidthPx)
      || toPositiveNumber(rawDisplay.minWidth)
      || Math.max(1, Math.round(widthPx * ((Number(chartStyle?.RESIZE_MIN_SCALE) || 0.3))));
    const minHeightPx = toPositiveNumber(rawDisplay.minHeightPx)
      || toPositiveNumber(rawDisplay.minHeight)
      || Math.max(1, Math.round(heightPx * ((Number(chartStyle?.RESIZE_MIN_SCALE) || 0.3))));
    const maxWidthPx = toPositiveNumber(rawDisplay.maxWidthPx)
      || toPositiveNumber(rawDisplay.maxWidth)
      || Math.max(widthPx, fallback.maxWidth);
    const maxHeightPx = toPositiveNumber(rawDisplay.maxHeightPx)
      || toPositiveNumber(rawDisplay.maxHeight)
      || Math.max(heightPx, fallback.maxHeight);
    const aspectRatio = toPositiveNumber(rawDisplay.aspectRatio) || (widthPx > 0 && heightPx > 0 ? widthPx / heightPx : fallback.aspectRatio || 1);
    const aspectLocked = rawDisplay.aspectLocked === true;
    const proportionalFontResize = rawDisplay.proportionalFontResize === true;
    const allowUnlimitedWidth = rawDisplay.allowUnlimitedWidth === true
      || isUnlimitedValue(rawDisplay.maxWidthPx)
      || isUnlimitedValue(rawDisplay.maxWidth);
    const allowUnlimitedHeight = rawDisplay.allowUnlimitedHeight === true
      || isUnlimitedValue(rawDisplay.maxHeightPx)
      || isUnlimitedValue(rawDisplay.maxHeight);

    const record = {
      version: GRAPH_SIZING_SCHEMA_VERSION,
      display: {
        widthPx,
        heightPx,
        defaultWidthPx,
        defaultHeightPx,
        minWidthPx,
        minHeightPx,
        maxWidthPx,
        maxHeightPx,
        aspectRatio,
        aspectLocked,
        proportionalFontResize,
        allowUnlimitedWidth,
        allowUnlimitedHeight
      }
    };
    debug('Debug: graphSizing.buildNormalizedSizingRecord', { context, record });
    return record;
  }

  function applySizingRecordToElement(element, record, options = {}){
    if(!element || !record || !record.display){
      debug('Debug: graphSizing.applySizingRecordToElement skipped', {
        hasElement: !!element,
        hasRecord: !!record
      });
      return null;
    }
    const display = record.display;
    const style = element.style || null;
    const data = element.dataset || null;
    const toPx = value => Number.isFinite(value) ? `${value}px` : '';
    const updateDefaults = options.updateDefaults === true;
    const existingDefaultWidthPx = data
      ? (parsePxLike(data.graphDefaultWidth) || parsePxLike(data.resizerDefaultWidth))
      : null;
    const existingDefaultHeightPx = data
      ? (parsePxLike(data.graphDefaultHeight) || parsePxLike(data.resizerDefaultHeight))
      : null;
    const defaultWidthPx = toPositiveNumber(display.defaultWidthPx)
      || toPositiveNumber(display.defaultWidth)
      || (updateDefaults ? display.widthPx : (existingDefaultWidthPx || display.widthPx));
    const defaultHeightPx = toPositiveNumber(display.defaultHeightPx)
      || toPositiveNumber(display.defaultHeight)
      || (updateDefaults ? display.heightPx : (existingDefaultHeightPx || display.heightPx));

    if(style){
      style.width = toPx(display.widthPx);
      style.height = toPx(display.heightPx);
      style.minWidth = toPx(display.minWidthPx);
      style.minHeight = toPx(display.minHeightPx);
      style.maxWidth = display.allowUnlimitedWidth === true ? 'none' : toPx(display.maxWidthPx);
      style.maxHeight = display.allowUnlimitedHeight === true ? 'none' : toPx(display.maxHeightPx);
      style.aspectRatio = Number.isFinite(display.widthPx) && display.widthPx > 0
        && Number.isFinite(display.heightPx) && display.heightPx > 0
        ? `${display.widthPx} / ${display.heightPx}`
        : Number.isFinite(display.aspectRatio) && display.aspectRatio > 0
        ? String(display.aspectRatio)
        : '';
    }

    if(data){
      data.graphWidthPx = String(display.widthPx);
      data.graphHeightPx = String(display.heightPx);
      data.graphMinWidthPx = String(display.minWidthPx);
      data.graphMinHeightPx = String(display.minHeightPx);
      data.graphMaxWidthPx = display.allowUnlimitedWidth === true ? 'Infinity' : String(display.maxWidthPx);
      data.graphMaxHeightPx = display.allowUnlimitedHeight === true ? 'Infinity' : String(display.maxHeightPx);
      data.graphAspectRatio = String(display.aspectRatio);
      data.graphAspectLocked = display.aspectLocked === true ? 'true' : 'false';
      data.resizerProportionalFontResize = display.proportionalFontResize === true ? 'true' : 'false';
      data.graphSizingVersion = String(record.version || GRAPH_SIZING_SCHEMA_VERSION);

      data.resizerDefaultWidth = String(defaultWidthPx);
      data.resizerDefaultHeight = String(defaultHeightPx);
      data.resizerMinWidth = String(display.minWidthPx);
      data.resizerMinHeight = String(display.minHeightPx);
      data.resizerMaxWidth = display.allowUnlimitedWidth === true ? 'Infinity' : String(display.maxWidthPx);
      data.resizerMaxHeight = display.allowUnlimitedHeight === true ? 'Infinity' : String(display.maxHeightPx);
      data.resizerAspectRatio = String(display.aspectRatio);
      data.resizerAspectLocked = display.aspectLocked === true ? 'true' : 'false';
      data.resizerUnlimitedWidth = display.allowUnlimitedWidth === true ? 'true' : 'false';
      data.resizerUnlimitedHeight = display.allowUnlimitedHeight === true ? 'true' : 'false';
      data.graphDefaultWidth = String(defaultWidthPx);
      data.graphDefaultHeight = String(defaultHeightPx);
      data.graphMinWidth = String(display.minWidthPx);
      data.graphMinHeight = String(display.minHeightPx);
      data.graphMaxWidth = display.allowUnlimitedWidth === true ? 'Infinity' : String(display.maxWidthPx);
      data.graphMaxHeight = display.allowUnlimitedHeight === true ? 'Infinity' : String(display.maxHeightPx);
      data.graphAspectLocked = display.aspectLocked === true ? 'true' : 'false';
    }

    debug('Debug: graphSizing.applySizingRecordToElement applied', {
      context: options.context || null,
      widthPx: display.widthPx,
      heightPx: display.heightPx,
      allowUnlimitedWidth: display.allowUnlimitedWidth === true,
      allowUnlimitedHeight: display.allowUnlimitedHeight === true
    });
    return record;
  }

  function captureSizingRecordFromSources(source, options = {}){
    const context = options.context || 'capture-sources';
    const fallback = getSizingInternal({ context });
    const style = ensureObject(source?.style);
    const data = ensureObject(source?.dataset);
    const rect = ensureObject(source?.rect);

    const zoomCandidate = Number(data.resizerZoomLevel || data.resizerZoom);
    const zoomScale = Number.isFinite(zoomCandidate) && zoomCandidate > 0 ? zoomCandidate : 1;
    const styleWidthPx = parsePxLike(style.width);
    const styleHeightPx = parsePxLike(style.height);
    const rectWidthPx = toPositiveNumber(rect.width);
    const rectHeightPx = toPositiveNumber(rect.height);
    const explicitWidth = parsePxLike(data.graphWidthPx)
      || parsePxLike(data.svgWidth)
      || parsePxLike(data.resizerBaseWidth)
      || (styleWidthPx ? styleWidthPx / zoomScale : null)
      || (rectWidthPx ? rectWidthPx / zoomScale : null);
    const explicitHeight = parsePxLike(data.graphHeightPx)
      || parsePxLike(data.svgHeight)
      || parsePxLike(data.resizerBaseHeight)
      || (styleHeightPx ? styleHeightPx / zoomScale : null)
      || (rectHeightPx ? rectHeightPx / zoomScale : null);
    if(options.strictSnapshot && (!explicitWidth || !explicitHeight)) return null;
    const widthPx = explicitWidth || parsePxLike(data.resizerDefaultWidth) || fallback.width;
    const heightPx = explicitHeight || parsePxLike(data.resizerDefaultHeight) || fallback.height;
    const defaultWidthPx = parsePxLike(data.graphDefaultWidth)
      || parsePxLike(data.resizerDefaultWidth)
      || widthPx;
    const defaultHeightPx = parsePxLike(data.graphDefaultHeight)
      || parsePxLike(data.resizerDefaultHeight)
      || heightPx;
    const styleMinWidthPx = parsePxLike(style.minWidth);
    const styleMinHeightPx = parsePxLike(style.minHeight);
    const styleMaxWidthPx = parsePxLike(style.maxWidth);
    const styleMaxHeightPx = parsePxLike(style.maxHeight);
    const minWidthPx = parsePxLike(data.graphMinWidthPx)
      || parsePxLike(data.resizerMinWidth)
      || (styleMinWidthPx ? styleMinWidthPx / zoomScale : null)
      || fallback.minWidth;
    const minHeightPx = parsePxLike(data.graphMinHeightPx)
      || parsePxLike(data.resizerMinHeight)
      || (styleMinHeightPx ? styleMinHeightPx / zoomScale : null)
      || fallback.minHeight;

    const rawMaxWidth = parsePxLike(data.graphMaxWidthPx)
      || parsePxLike(data.resizerMaxWidth)
      || (styleMaxWidthPx ? styleMaxWidthPx / zoomScale : null);
    const allowUnlimitedWidth = (typeof data.resizerUnlimitedWidth === 'string' && data.resizerUnlimitedWidth === 'true')
      || (typeof data.resizerMaxWidth === 'string' && /^infinity$/i.test(data.resizerMaxWidth));
    const maxWidthPx = allowUnlimitedWidth ? Math.max(widthPx, fallback.maxWidth) : (rawMaxWidth || fallback.maxWidth);
    const rawMaxHeight = parsePxLike(data.graphMaxHeightPx)
      || parsePxLike(data.resizerMaxHeight)
      || (styleMaxHeightPx ? styleMaxHeightPx / zoomScale : null);
    const allowUnlimitedHeight = data.resizerUnlimitedHeight === 'true'
      || isUnlimitedValue(data.graphMaxHeightPx)
      || isUnlimitedValue(data.resizerMaxHeight)
      || isUnlimitedValue(style.maxHeight);
    const maxHeightPx = allowUnlimitedHeight ? Math.max(heightPx, fallback.maxHeight) : (rawMaxHeight || fallback.maxHeight);
    const aspectRatio = (widthPx > 0 && heightPx > 0 ? widthPx / heightPx : null)
      || parseAspectRatioLike(data.graphAspectRatio)
      || parseAspectRatioLike(data.resizerAspectRatio)
      || parseAspectRatioLike(style.aspectRatio)
      || fallback.aspectRatio
      || 1;
    const aspectLocked = Shared.aspectLock?.resolveLocked
      ? Shared.aspectLock.resolveLocked(data, { fallback: fallback.aspectLocked === true })
      : (data.graphAspectLocked === 'true'
        ? true
        : (data.resizerAspectLocked === 'true' ? true : fallback.aspectLocked === true));
    const proportionalFontResize = data.resizerProportionalFontResize === 'true'
      || (!options.strictSnapshot && data.resizerProportionalFontResize !== 'false' && chartStyle?.isProportionalFontResizeEnabled?.({
        scopeId: data.resizerProportionalFontResizeScope || null
      }) === true);

    return buildNormalizedSizingRecord({
      display: {
        widthPx,
        heightPx,
        defaultWidthPx,
        defaultHeightPx,
        minWidthPx,
        minHeightPx,
        maxWidthPx,
        maxHeightPx,
        aspectRatio,
        aspectLocked,
        proportionalFontResize,
        allowUnlimitedWidth,
        allowUnlimitedHeight
      }
    }, { context });
  }

  function resolveSvgBoxForType(type, options = {}){
    if(options.element){
      return options.element;
    }
    const ownerTabId = resolveSizingOwnerTabId(options);
    if(ownerTabId){
      return resolveOwnerSvgBox(type, ownerTabId);
    }
    const descriptor = TYPE_TO_PAGE[type] || null;
    if(descriptor && global.document?.getElementById){
      const page = global.document.getElementById(descriptor.pageId);
      if(page){
        const box = page.querySelector('.svgbox');
        if(box){
          return box;
        }
      }
    }
    return global.document?.querySelector?.('.page.active .svgbox')
      || global.document?.querySelector?.('.svgbox')
      || null;
  }

  function createSizingApplyTarget(type, options = {}){
    const ownerTabId = resolveSizingOwnerTabId(options);
    const explicitElement = options.element || null;
    return {
      ownerTabId,
      sessionGeneration: resolveSizingSessionGeneration(type, ownerTabId, options),
      element: explicitElement || (!ownerTabId ? resolveSvgBoxForType(type, options) : null),
      ownerKey: ownerTabId ? `${String(type || 'graph')}::${ownerTabId}` : null
    };
  }

  function claimSizingApply(target){
    const token = Object.freeze({ id: ++sizingApplySequence });
    if(target.ownerKey){
      sizingApplyOwnerTokens.set(target.ownerKey, token);
    }else if(target.element && typeof target.element === 'object'){
      sizingApplyElementTokens.set(target.element, token);
    }
    return token;
  }

  function isSizingApplyClaimCurrent(target, token){
    if(target.ownerKey){
      return sizingApplyOwnerTokens.get(target.ownerKey) === token;
    }
    return !!target.element && sizingApplyElementTokens.get(target.element) === token;
  }

  function releaseSizingApplyClaim(target, token){
    if(target.ownerKey){
      if(sizingApplyOwnerTokens.get(target.ownerKey) === token){
        sizingApplyOwnerTokens.delete(target.ownerKey);
      }
      return;
    }
    if(target.element && sizingApplyElementTokens.get(target.element) === token){
      sizingApplyElementTokens.delete(target.element);
    }
  }

  function isSizingApplyFresh(type, target, token, options = {}){
    if(!isSizingApplyClaimCurrent(target, token)){
      return false;
    }
    if(typeof options.isCurrent === 'function'){
      try{
        if(options.isCurrent({
          type,
          tabId: target.ownerTabId,
          sessionGeneration: target.sessionGeneration
        }) !== true){
          return false;
        }
      }catch(err){
        console.error('Shared.graphSizing.applyPayloadSizingForType freshness error', err);
        return false;
      }
    }
    if(target.ownerTabId && target.sessionGeneration > 0){
      try{
        const record = Shared.workspaceTabs?.getSessionRecord?.(target.ownerTabId, type) || null;
        return !!record && Number(record.generation) === Number(target.sessionGeneration);
      }catch(err){
        console.error('Shared.graphSizing.applyPayloadSizingForType owner generation error', {
          type,
          tabId: target.ownerTabId,
          sessionGeneration: target.sessionGeneration,
          err
        });
        return false;
      }
    }
    return true;
  }

  function resolveSizingApplyElement(type, target){
    if(target.element){
      if(target.ownerTabId){
        const currentOwnerElement = resolveOwnerSvgBox(type, target.ownerTabId);
        if(currentOwnerElement && currentOwnerElement !== target.element){
          return null;
        }
      }
      return target.element;
    }
    return target.ownerTabId ? resolveOwnerSvgBox(type, target.ownerTabId) : null;
  }

  function shouldSuppressSizingResizeCallback(type, target, element, options = {}){
    if(options.suppressOnResize === true){
      return true;
    }
    // Inactive same-component workspace roots are detached while another sibling is
    // projected. Updating the owner box is still correct, but its component-local
    // resize callback can read module mirrors belonging to the visible sibling.
    if(element?.isConnected === false){
      return true;
    }
    if(!target.ownerTabId){
      return false;
    }
    try{
      const activeTabId = normalizeTabId(Shared.workspaceTabs?.getActiveSessionInfo?.(type)?.tabId || '');
      return !activeTabId || activeTabId !== target.ownerTabId;
    }catch(_err){
      return true;
    }
  }

  graphSizing.getSizing = function getSizing(options){
    return getSizingInternal(options || {});
  };

  graphSizing.ensureCssVariables = function ensureCssVariables(options = {}){
    if(cssApplied && options.refresh !== true){
      return;
    }
    const doc = options.document || global.document || null;
    const sizing = getSizingInternal({ context: options.context || 'css-vars' });
    if(doc?.documentElement){
      setCssVariables(doc.documentElement, sizing);
      cssApplied = true;
      debug('Debug: graphSizing.ensureCssVariables success', { context: options.context || null, width: sizing.width, height: sizing.height });
    } else {
      debug('Debug: graphSizing.ensureCssVariables skipped', { hasDocument: !!doc });
    }
  };

  graphSizing.applySizingToElement = function applySizingToElement(element, options = {}){
    if(!element){
      debug('Debug: graphSizing.applySizingToElement skipped', { reason: 'missing-element' });
      return null;
    }
    const sizing = getSizingInternal({ context: options.context || element.id || 'element' });
    const record = buildNormalizedSizingRecord({
      display: {
        widthPx: sizing.width,
        heightPx: sizing.height,
        minWidthPx: sizing.minWidth,
        minHeightPx: sizing.minHeight,
        maxWidthPx: sizing.maxWidth,
        maxHeightPx: sizing.maxHeight,
        aspectRatio: sizing.aspectRatio,
        aspectLocked: sizing.aspectLocked
      }
    }, { context: options.context || element.id || 'element' });
    return applySizingRecordToElement(element, record, options);
  };

  graphSizing.normalizeSizingRecord = function normalizeSizingRecord(raw, options = {}){
    return buildNormalizedSizingRecord(raw, options);
  };

  graphSizing.getPayloadSizing = function getPayloadSizing(payload, options = {}){
    const record = payload?.meta?.graphSizing;
    if(!record || typeof record !== 'object'){
      debug('Debug: graphSizing.getPayloadSizing skipped', { hasPayload: !!payload, hasRecord: false, context: options.context || null });
      return null;
    }
    return buildNormalizedSizingRecord(record, { context: options.context || 'payload-read' });
  };

  graphSizing.setPayloadSizing = function setPayloadSizing(payload, sizing, options = {}){
    const nextPayload = cloneValue(payload) || {};
    nextPayload.meta = ensureObject(nextPayload.meta);
    nextPayload.meta.graphSizing = buildNormalizedSizingRecord(sizing, { context: options.context || 'payload-write' });
    debug('Debug: graphSizing.setPayloadSizing', {
      type: options.type || nextPayload.type || null,
      context: options.context || null,
      widthPx: nextPayload.meta.graphSizing.display.widthPx,
      heightPx: nextPayload.meta.graphSizing.display.heightPx
    });
    return nextPayload;
  };

  graphSizing.captureElementSizing = function captureElementSizing(element, options = {}){
    if(!element){
      debug('Debug: graphSizing.captureElementSizing skipped', { reason: 'missing-element', context: options.context || null });
      return null;
    }
    let rect = null;
    try{
      rect = typeof element.getBoundingClientRect === 'function' ? element.getBoundingClientRect() : null;
    }catch(err){
      console.error('Shared.graphSizing.captureElementSizing rect error', err);
    }
    const record = captureSizingRecordFromSources({
      style: element.style || null,
      dataset: element.dataset || null,
      rect: rect || null
    }, { context: options.context || element.id || 'capture-element' });
    debug('Debug: graphSizing.captureElementSizing', {
      context: options.context || null,
      widthPx: record?.display?.widthPx || null,
      heightPx: record?.display?.heightPx || null,
      zoomScale: (element?.dataset && Number.isFinite(Number(element.dataset.resizerZoomLevel || element.dataset.resizerZoom)))
        ? Number(element.dataset.resizerZoomLevel || element.dataset.resizerZoom)
        : 1
    });
    return record;
  };

  graphSizing.captureLayoutSizing = function captureLayoutSizing(layoutState, options = {}){
    if(!layoutState || typeof layoutState !== 'object'){
      debug('Debug: graphSizing.captureLayoutSizing skipped', { reason: 'missing-layout', context: options.context || null });
      return null;
    }
    const record = captureSizingRecordFromSources({
      style: layoutState?.svgBox?.style || null,
      dataset: layoutState?.svgBox?.dataset || null,
      rect: null
    }, { context: options.context || 'capture-layout', strictSnapshot: options.strictSnapshot === true });
    debug('Debug: graphSizing.captureLayoutSizing', {
      context: options.context || null,
      widthPx: record?.display?.widthPx || null,
      heightPx: record?.display?.heightPx || null,
      zoomScale: (layoutState?.svgBox?.dataset && Number.isFinite(Number(layoutState.svgBox.dataset.resizerZoomLevel || layoutState.svgBox.dataset.resizerZoom)))
        ? Number(layoutState.svgBox.dataset.resizerZoomLevel || layoutState.svgBox.dataset.resizerZoom)
        : 1
    });
    return record;
  };

  graphSizing.mergePayloadSizingIntoLayout = function mergePayloadSizingIntoLayout(layoutState, payload, options = {}){
    const context = options.context || 'merge-payload-into-layout';
    const record = graphSizing.getPayloadSizing(payload, { context });
    return graphSizing.mergeSizingIntoLayout(layoutState, record, options);
  };

  // Pure sizing projection shared by payload restore and prepared layout edits.
  graphSizing.mergeSizingIntoLayout = function mergeSizingIntoLayout(layoutState, record, options = {}){
    const context = options.context || 'merge-sizing-into-layout';
    if(!record) return cloneValue(layoutState) || null;
    const nextLayout = cloneValue(layoutState) || { version: 1, svgBox: {}, tablePanel: {}, graphPanel: {}, configPanel: {} };
    nextLayout.svgBox = ensureObject(nextLayout.svgBox);
    nextLayout.svgBox.style = ensureObject(nextLayout.svgBox.style);
    nextLayout.svgBox.dataset = ensureObject(nextLayout.svgBox.dataset);

    const mergedRecord = buildNormalizedSizingRecord(record, {context});
    const existingRecord = graphSizing.captureLayoutSizing(nextLayout, { context: context + '-existing-layout' });
    const existingStyle = nextLayout?.svgBox?.style || null;
    const existingDataset = nextLayout?.svgBox?.dataset || null;
    const hasExplicitLayoutSizing = !!(
      parsePxLike(existingStyle?.width)
      || parsePxLike(existingStyle?.height)
      || parsePxLike(existingDataset?.graphWidthPx)
      || parsePxLike(existingDataset?.graphHeightPx)
      || parsePxLike(existingDataset?.resizerWidth)
      || parsePxLike(existingDataset?.resizerHeight)
      || parsePxLike(existingDataset?.resizerDefaultWidth)
      || parsePxLike(existingDataset?.resizerDefaultHeight)
    );
    const preferExistingLayout = options.preferPayload !== true && hasExplicitLayoutSizing && existingRecord && existingRecord.display;
    if(preferExistingLayout){
      mergedRecord.display = ensureObject(mergedRecord.display);
      mergedRecord.export = ensureObject(mergedRecord.export);
      const src = existingRecord.display;
      mergedRecord.display.widthPx = toPositiveNumber(src.widthPx) || mergedRecord.display.widthPx;
      mergedRecord.display.heightPx = toPositiveNumber(src.heightPx) || mergedRecord.display.heightPx;
      mergedRecord.display.defaultWidthPx = toPositiveNumber(src.defaultWidthPx) || mergedRecord.display.defaultWidthPx || mergedRecord.display.widthPx;
      mergedRecord.display.defaultHeightPx = toPositiveNumber(src.defaultHeightPx) || mergedRecord.display.defaultHeightPx || mergedRecord.display.heightPx;
      mergedRecord.display.minWidthPx = toPositiveNumber(src.minWidthPx) || mergedRecord.display.minWidthPx;
      mergedRecord.display.minHeightPx = toPositiveNumber(src.minHeightPx) || mergedRecord.display.minHeightPx;
      mergedRecord.display.maxWidthPx = toPositiveNumber(src.maxWidthPx) || mergedRecord.display.maxWidthPx;
      mergedRecord.display.maxHeightPx = toPositiveNumber(src.maxHeightPx) || mergedRecord.display.maxHeightPx;
      mergedRecord.display.aspectRatio = toPositiveNumber(src.aspectRatio) || mergedRecord.display.aspectRatio;
      if(src.aspectLocked === false){
        mergedRecord.display.aspectLocked = false;
      }
      if(src.allowUnlimitedWidth === true){
        mergedRecord.display.allowUnlimitedWidth = true;
      }
      if(src.allowUnlimitedHeight === true){
        mergedRecord.display.allowUnlimitedHeight = true;
      }
    }

    applySizingRecordToElement({
      style: nextLayout.svgBox.style,
      dataset: nextLayout.svgBox.dataset
    }, mergedRecord, {
      context,
      updateDefaults: options.updateDefaults === true
    });

    // Payload dimensions are unzoomed figure geometry. The layout snapshot
    // also carries its owner's viewing intent and the resizer's frame aliases.
    // Project them together, just as a live layout capture does. Fit's locally
    // measured zoom must not become persistent figure geometry.
    const {style, dataset} = nextLayout.svgBox;
    const view = nextLayout.graphView;
    const scale = view?.mode === 'fit' ? 1
      : toPositiveNumber(view?.zoomLevel) || toPositiveNumber(dataset.resizerZoomLevel)
        || toPositiveNumber(dataset.resizerZoom) || 1;
    dataset.resizerZoom = dataset.resizerZoomLevel = String(scale);
    for(const dimension of ['Width', 'Height']){
      const key = dimension.toLowerCase();
      const base = mergedRecord.display[`${key}Px`];
      dataset[`svg${dimension}`] = dataset[`resizerBase${dimension}`] = String(base);
      style[key] = dataset[`resizer${dimension}`] = `${Number((base * scale).toFixed(6))}px`;
      for(const bound of ['min', 'max']){
        const property = `${bound}${dimension}`;
        const value = parsePxLike(style[property]);
        if(value) style[property] = `${Number((value * scale).toFixed(6))}px`;
      }
    }

    debug('Debug: graphSizing.mergePayloadSizingIntoLayout', {
      context: options.context || null,
      widthPx: mergedRecord.display.widthPx,
      heightPx: mergedRecord.display.heightPx,
      preferExistingLayout
    });
    return nextLayout;
  };

  graphSizing.enrichPayloadWithLayout = function enrichPayloadWithLayout(type, payload, layoutState, options = {}){
    let record = graphSizing.captureLayoutSizing(layoutState, {
      context: options.context || `${type || 'graph'}-layout-capture`
    });
    if(!record){
      const element = resolveSvgBoxForType(type, options);
      if(element){
        record = graphSizing.captureElementSizing(element, {
          context: options.context || `${type || 'graph'}-element-capture`
        });
      }
    }
    if(!record){
      record = buildNormalizedSizingRecord({}, { context: options.context || `${type || 'graph'}-fallback-capture` });
    }
    return graphSizing.setPayloadSizing(payload, record, {
      context: options.context || `${type || 'graph'}-payload-enrich`,
      type
    });
  };

  graphSizing.enrichPayloadForType = function enrichPayloadForType(type, payload, options = {}){
    let layoutState = options.layoutState || null;
    if(!layoutState){
      try{
        const workspace = options.workspace || global.Main?.components?.get?.(type) || null;
        if(workspace && typeof workspace.getLayoutState === 'function'){
          layoutState = workspace.getLayoutState({ tabId: options.tabId || options.workspaceTabId || null });
        }
      }catch(err){
        console.error('Shared.graphSizing.enrichPayloadForType workspace layout error', err);
      }
    }
    return graphSizing.enrichPayloadWithLayout(type, payload, layoutState, options);
  };

  graphSizing.applyPayloadSizingToElement = function applyPayloadSizingToElement(element, payload, options = {}){
    const record = graphSizing.getPayloadSizing(payload, { context: options.context || 'apply-payload-to-element' });
    if(!record || !element){
      debug('Debug: graphSizing.applyPayloadSizingToElement skipped', {
        hasElement: !!element,
        hasRecord: !!record,
        context: options.context || null
      });
      return null;
    }
    return applySizingRecordToElement(element, record, options);
  };

  graphSizing.applyPayloadSizingForType = function applyPayloadSizingForType(type, payload, options = {}){
    const context = options.context || `${type || 'graph'}-apply`;
    const authoritativeLayoutState = options.authoritativeLayoutState === true
      || options.hasAuthoritativeLayoutState === true
      || options.layoutStatePresent === true;
    if(authoritativeLayoutState){
      debug('Debug: graphSizing.applyPayloadSizingForType skipped', {
        type,
        context,
        reason: 'authoritative-layout-state'
      });
      return false;
    }
    const record = graphSizing.getPayloadSizing(payload, { context });
    if(!record){
      return false;
    }

    const target = createSizingApplyTarget(type, options);
    if(!target.ownerTabId && !target.element){
      debug('Debug: graphSizing.applyPayloadSizingForType skipped', {
        type,
        context,
        reason: 'missing-pinned-target'
      });
      return false;
    }

    const updateDefaults = options.updateDefaults === true;
    const attempts = Array.isArray(options.retryDelaysMs) && options.retryDelaysMs.length
      ? options.retryDelaysMs
      : [0, 40, 120, 260];
    const token = claimSizingApply(target);
    let applied = false;
    let remainingAttempts = attempts.length;

    attempts.forEach(delay => {
      global.setTimeout(() => {
        remainingAttempts = Math.max(0, remainingAttempts - 1);
        const finalAttempt = remainingAttempts === 0;
        if(applied || !isSizingApplyFresh(type, target, token, options)){
          if(finalAttempt){
            releaseSizingApplyClaim(target, token);
          }
          return;
        }

        const element = resolveSizingApplyElement(type, target);
        if(!element){
          if(finalAttempt){
            releaseSizingApplyClaim(target, token);
          }
          return;
        }

        let result = null;
        if(typeof element.__sharedResizableBoxApi?.setAspectLocked === 'function'){
          element.__sharedResizableBoxApi.setAspectLocked(record.display.aspectLocked === true, {
            reason: `${context}-restore-aspect-lock`,
            preserveGeometry: true,
            recordUndo: false
          });
        }
        if(typeof chartStyle?.setProportionalFontResize === 'function'){
          chartStyle.setProportionalFontResize(record.display.proportionalFontResize === true, {
            origin: `${context}-restore-proportional-font-resize`,
            scopeId: element.dataset?.resizerProportionalFontResizeScope || null,
            svgBox: element,
            force: true
          });
        }
        if(typeof Shared.applyResizableBoxSize === 'function'){
          result = Shared.applyResizableBoxSize(element, {
            width: record.display.widthPx,
            height: record.display.heightPx,
            axis: typeof options.axis === 'string' && options.axis ? options.axis : 'both',
            reason: context,
            simulateAspectLock: record.display.aspectLocked === true,
            updateDefaults,
            updateAspectRatio: options.updateAspectRatio !== false,
            preserveAspectLock: options.preserveAspectLock !== false,
            forceExact: options.forceExact !== false,
            suppressOnResize: shouldSuppressSizingResizeCallback(type, target, element, options)
          });
          if(result){
            debug('Debug: graphSizing.applyPayloadSizingForType used resizer helper', {
              type,
              delay,
              ownerTabId: target.ownerTabId,
              sessionGeneration: target.sessionGeneration,
              widthPx: record.display.widthPx,
              heightPx: record.display.heightPx
            });
          }
        }

        const appliedRecord = applySizingRecordToElement(element, record, {
          context,
          delay,
          updateDefaults
        });
        if(result || appliedRecord){
          applied = true;
          releaseSizingApplyClaim(target, token);
          debug('Debug: graphSizing.applyPayloadSizingForType success', {
            type,
            delay,
            ownerTabId: target.ownerTabId,
            sessionGeneration: target.sessionGeneration,
            widthPx: record.display.widthPx,
            heightPx: record.display.heightPx
          });
        }else if(finalAttempt){
          releaseSizingApplyClaim(target, token);
        }
      }, Math.max(0, Number(delay) || 0));
    });
    return true;
  };

  graphSizing.captureSvgBoxForType = function captureSvgBoxForType(type, options = {}){
    const element = resolveSvgBoxForType(type, options);
    return graphSizing.captureElementSizing(element, {
      context: options.context || `${type || 'graph'}-capture-svgbox`
    });
  };
})(window);
