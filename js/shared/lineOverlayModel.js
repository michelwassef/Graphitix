(function initLineOverlayModel(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  const namespace = Shared.lineOverlayModel = Shared.lineOverlayModel || {};
  const LINE_OVERLAY_STYLE_DEFAULTS = Object.freeze({
    trend: Object.freeze({ color: 'auto', thickness: 1, transparency: 0, pattern: 'dashed' }),
    confidence: Object.freeze({ color: 'auto', thickness: 0, transparency: 85, pattern: 'solid' }),
    prediction: Object.freeze({ color: 'auto', thickness: 0, transparency: 92, pattern: 'solid' })
  });

  function normalizeLineOverlaySeriesKey(value){
    return String(value == null ? '' : value).trim();
  }

  function cloneLineOverlayStyleDefaults(){
    return {
      trend: { ...LINE_OVERLAY_STYLE_DEFAULTS.trend },
      confidence: { ...LINE_OVERLAY_STYLE_DEFAULTS.confidence },
      prediction: { ...LINE_OVERLAY_STYLE_DEFAULTS.prediction },
      bySeries: {}
    };
  }

  function sanitizeLineOverlayKey(key){
    return Shared.chartStyle.normalizeXYRegressionOverlayKey(key);
  }

  function sanitizeLineOverlayStyleEntry(entry, key){
    const safeKey = sanitizeLineOverlayKey(key);
    if(!safeKey){
      return null;
    }
    const fallback = LINE_OVERLAY_STYLE_DEFAULTS[safeKey] || LINE_OVERLAY_STYLE_DEFAULTS.trend;
    const next = entry && typeof entry === 'object' ? entry : {};
    const rawColor = typeof next.color === 'string' && next.color.trim()
      ? next.color.trim()
      : fallback.color;
    const color = String(rawColor || '').trim().toLowerCase() === 'auto'
      ? 'auto'
      : (String(rawColor || '').trim() || 'auto');
    const stroke = Shared.chartStyle.normalizeXYRegressionStroke(next, fallback);
    return { color, ...stroke,
      ...(safeKey!=='trend'?Shared.chartStyle.normalizeXYRegressionIntervalAppearance(next):{}),
      ...(next.colorIntent === 'explicit' && color !== 'auto'
        ? { colorIntent: 'explicit' } : {}) };
  }

  function resolveLineOverlayStyle(styles, key, seriesKey){
    const safeKey=sanitizeLineOverlayKey(key);
    if(!safeKey) return null;
    const scoped=styles?.bySeries?.[normalizeLineOverlaySeriesKey(seriesKey)]?.[safeKey];
    // Missing scope is inheritance, not an authored default override.
    return sanitizeLineOverlayStyleEntry(scoped && typeof scoped==='object' && !Array.isArray(scoped)
      ? scoped : styles?.[safeKey],safeKey);
  }

  function resolveLineOverlayStrokeColor(styleColor, seriesColor, fallbackColor){
    const raw = String(styleColor == null ? '' : styleColor).trim();
    if(!raw || raw.toLowerCase() === 'auto'){
      const fromSeries = String(seriesColor == null ? '' : seriesColor).trim();
      if(fromSeries){
        return fromSeries;
      }
      const fromFallback = String(fallbackColor == null ? '' : fallbackColor).trim();
      if(fromFallback){
        return fromFallback;
      }
      return '#000000';
    }
    return raw;
  }

  function buildLineRegressionTrendPath(samples, options = {}){
    return Shared.chartStyle.buildXYRegressionTrendPath(samples, options);
  }

  function sanitizeLineOverlayStylesMap(value){
    const defaults = cloneLineOverlayStyleDefaults();
    if(!value || typeof value !== 'object'){
      return defaults;
    }
    Object.keys(defaults).forEach(key => {
      if(key === 'bySeries'){
        return;
      }
      defaults[key] = sanitizeLineOverlayStyleEntry(value[key], key) || defaults[key];
    });
    const sourceBySeries = value.bySeries && typeof value.bySeries === 'object' ? value.bySeries : {};
    const bySeries = {};
    Object.keys(sourceBySeries).forEach(rawSeriesKey => {
      const seriesKey = normalizeLineOverlaySeriesKey(rawSeriesKey);
      if(!seriesKey){
        return;
      }
      const sourceEntry = sourceBySeries[rawSeriesKey];
      if(!sourceEntry || typeof sourceEntry !== 'object'){
        return;
      }
      const nextEntry = {};
      ['trend', 'confidence', 'prediction'].forEach(overlayKey => {
        const authored=sourceEntry[overlayKey];
        if(authored && typeof authored==='object' && !Array.isArray(authored)){
          nextEntry[overlayKey]=sanitizeLineOverlayStyleEntry(authored,overlayKey);
        }
      });
      if(Object.keys(nextEntry).length){
        bySeries[seriesKey] = nextEntry;
      }
    });
    defaults.bySeries = bySeries;
    const support=Shared.chartStyle.normalizeXYRegressionDisplaySupport(value.displaySupport);
    if(support) defaults.displaySupport=support;
    return defaults;
  }

  function parseLineOverlayToolbarScope(value){
    const raw = String(value == null ? '' : value).trim();
    if(!raw || raw.toLowerCase() === 'global'){
      return { mode: 'global', overlayKey: null, seriesKey: '' };
    }
    const tokenIndex = raw.indexOf('::');
    if(tokenIndex > 0){
      const overlayKey = sanitizeLineOverlayKey(raw.slice(0, tokenIndex));
      let decodedSeries = raw.slice(tokenIndex + 2);
      try{
        decodedSeries = decodeURIComponent(decodedSeries);
      }catch(_err){
        // Keep the raw scope value when a legacy archive contains bad escaping.
      }
      const seriesKey = normalizeLineOverlaySeriesKey(decodedSeries);
      if(overlayKey && seriesKey){
        return { mode: 'series', overlayKey, seriesKey };
      }
      if(overlayKey){
        return { mode: 'overlay', overlayKey, seriesKey: '' };
      }
      return { mode: 'global', overlayKey: null, seriesKey: '' };
    }
    const overlayKey = sanitizeLineOverlayKey(raw);
    return overlayKey
      ? { mode: 'overlay', overlayKey, seriesKey: '' }
      : { mode: 'global', overlayKey: null, seriesKey: '' };
  }

  function buildLineOverlaySeriesScopeValue(overlayKey, seriesKey){
    const safeKey = sanitizeLineOverlayKey(overlayKey);
    const safeSeriesKey = normalizeLineOverlaySeriesKey(seriesKey);
    if(!safeKey){
      return 'global';
    }
    if(!safeSeriesKey){
      return safeKey;
    }
    return `${safeKey}::${encodeURIComponent(safeSeriesKey)}`;
  }

  function normalizeLineOverlayToolbarScope(value){
    const parsed = parseLineOverlayToolbarScope(value);
    if(parsed.mode === 'global'){
      return 'global';
    }
    if(parsed.mode === 'series'){
      return buildLineOverlaySeriesScopeValue(parsed.overlayKey, parsed.seriesKey);
    }
    return sanitizeLineOverlayKey(parsed.overlayKey) || 'global';
  }

  function getLineOverlayScopeTargets(scopeKey){
    const parsed = parseLineOverlayToolbarScope(scopeKey);
    if(parsed.mode === 'global'){
      return [
        { key: 'trend', seriesKey: '' },
        { key: 'confidence', seriesKey: '' },
        { key: 'prediction', seriesKey: '' }
      ];
    }
    if(parsed.mode === 'series'){
      return [{ key: parsed.overlayKey, seriesKey: parsed.seriesKey }];
    }
    return [{ key: parsed.overlayKey || 'trend', seriesKey: '' }];
  }

  function getLineOverlayToolbarLabels(scopeKey){
    const parsed = parseLineOverlayToolbarScope(scopeKey);
    if(parsed.mode === 'global' || parsed.overlayKey === 'trend'){
      return {
        colorLabel: 'Style',
        thicknessLabel: 'Thickness',
        patternLabel: 'Pattern',
        transparencyLabel: 'Transparency'
      };
    }
    return {
      interval: true,
      colorLabel: 'Fill',
      thicknessLabel: 'Border thickness',
      patternLabel: 'Pattern',
      transparencyLabel: 'Transparency'
    };
  }

  Object.assign(namespace, {
    LINE_OVERLAY_STYLE_DEFAULTS,
    normalizeLineOverlaySeriesKey,
    cloneLineOverlayStyleDefaults,
    sanitizeLineOverlayKey,
    sanitizeLineOverlayStyleEntry,
    resolveLineOverlayStyle,
    resolveLineOverlayStrokeColor,
    buildLineRegressionTrendPath,
    sanitizeLineOverlayStylesMap,
    parseLineOverlayToolbarScope,
    buildLineOverlaySeriesScopeValue,
    normalizeLineOverlayToolbarScope,
    getLineOverlayScopeTargets,
    getLineOverlayToolbarLabels
  });

  if(typeof module !== 'undefined' && module.exports){
    module.exports = namespace;
  }
})(typeof window !== 'undefined' ? window : globalThis);
