(function initHeatmapScaleModel(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.quantitativeRamp && typeof require === 'function'){
    require('./quantitativeRamp.js');
  }
  const { hexToRgb, compileRgbRamp, getPresetRamp } = Shared.quantitativeRamp;
  const namespace = Shared.heatmapScaleModel = Shared.heatmapScaleModel || {};
  const DEFAULT_HEATMAP_PALETTE = Object.freeze({
    negative: '#0000ff',
    zero: '#ffffff',
    positive: '#ff0000'
  });
  const LEGACY_COLOR_KEYS = Object.freeze(Object.keys(DEFAULT_HEATMAP_PALETTE));
  const DEFAULT_HEATMAP_LEGEND_HEIGHT_MODE = 'match-heatmap';

  function normalizeHeatmapPalette(palette){
    if(palette?.version !== undefined){
      const style=Shared.quantitativeRamp.normalizeStyle(palette);
      if(!palette.correlation) return style;
      const {mode, palette: selection}=palette.correlation;
      if(!['signed','linear'].includes(mode)) throw new TypeError('Invalid correlation color policy.');
      return Object.freeze({...style,correlation:Object.freeze({mode,
        ...(selection==null?{}:{palette:Shared.quantitativeRamp.normalizePalette(selection)})})});
    }
    const next = palette && typeof palette === 'object' ? palette : {};
    const normalize = (value, fallback) => {
      const text = typeof value === 'string' ? value.trim() : '';
      return text || fallback;
    };
    return {
      negative: normalize(next.negative, DEFAULT_HEATMAP_PALETTE.negative),
      zero: normalize(next.zero, DEFAULT_HEATMAP_PALETTE.zero),
      positive: normalize(next.positive, DEFAULT_HEATMAP_PALETTE.positive),
      ...(getPresetRamp(next.valueRamp) ? { valueRamp: next.valueRamp } : {}),
      ...Shared.quantitativeRamp.normalizeMissingColor(next.missingColor)
    };
  }

  function normalizeHeatmapScaleNumber(value){
    if(value == null){
      return null;
    }
    if(typeof value === 'string' && value.trim() === ''){
      return null;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  function normalizeHeatmapValueScale(scale){
    if(scale?.mode) return Shared.quantitativeRamp.normalizeScale(scale);
    const next = scale && typeof scale === 'object' ? scale : {};
    return {
      min: normalizeHeatmapScaleNumber(next.min),
      max: normalizeHeatmapScaleNumber(next.max)
    };
  }

  // The selected scientific view is a projection, never the authority for
  // value-domain settings. Legacy preset palettes have two distinct color
  // selections; migrate that distinction rather than replacing either one.
  function readQuantitativeStyle(colors, valueScale, correlation, stats){
    const legacy=colors.version!==1;
    const triple=LEGACY_COLOR_KEYS.map(key=>colors[key]);
    const palette=legacy ? colors.valueRamp || triple : colors.palette;
    const scale=legacy ? Shared.quantitativeRamp.normalizeScale({
      mode:colors.valueRamp?'linear':'signed',...normalizeHeatmapValueScale(valueScale)
    }) : colors.scale;
    const policy=legacy ? {mode:'signed',...(colors.valueRamp?{palette:triple}:{})}
      : colors.correlation || {mode:scale.mode==='signed'?'signed':'linear'};
    return {palette:correlation?(policy.palette||palette):palette,scale,
      missingColor:colors.missingColor??null,legacy,correlation,stats,
      independentCorrelationPalette:!!policy.palette};
  }

  function editQuantitativeStyle(colors,valueScale,correlation,stats,patch){
    const current=readQuantitativeStyle(colors,valueScale,correlation,stats);
    if(correlation && patch.scale && Object.keys(patch.scale).some(key=>key!=='interpolation')){
      throw new RangeError('Correlation uses a fixed scientific domain.');
    }
    const next=Shared.quantitativeRamp.editStyle(current,patch);
    const legacy=current.legacy;
    // Keep the historical representation for edits it already represents
    // exactly, including its independent preset and signed triple.
    if(legacy&&!patch.palette&&!patch.scale?.interpolation&&!patch.scale?.outOfRange
      &&(colors.valueRamp||(!patch.scale?.mode&&!valueScale?.mode))){
      const result={...colors};
      let scale=normalizeHeatmapValueScale(valueScale);
      if(Object.hasOwn(patch,'missingColor')){
        delete result.missingColor;
        Object.assign(result,Shared.quantitativeRamp.normalizeMissingColor(patch.missingColor));
      }else if(patch.stop){
        result[LEGACY_COLOR_KEYS[patch.stop.index]]=patch.stop.color;
      }else{
        const {min,max}=next.scale;
        scale=patch.scale?.mode||scale.mode?next.scale:{min,max};
      }
      return {colors:result,valueScale:scale};
    }
    const base=readQuantitativeStyle(colors,valueScale,false,stats);
    const policy=legacy?{mode:'signed',...(colors.valueRamp?{palette:current.correlation?current.palette:
      LEGACY_COLOR_KEYS.map(key=>colors[key])}:{})}
      : colors.correlation||{mode:base.scale.mode==='signed'?'signed':'linear'};
    const palette=correlation&&policy.palette?base.palette:next.palette;
    const correlationPolicy={...policy,...(correlation&&policy.palette?{palette:next.palette}:{})};
    // Store an override only where needed; existing versioned archives keep
    // their previous correlation mapping even after a value-scale mode edit.
    const inferred=next.scale.mode==='signed'?'signed':'linear';
    const stored=normalizeHeatmapPalette({...next,palette,
      ...(correlationPolicy.palette||correlationPolicy.mode!==inferred?{correlation:correlationPolicy}:{})});
    return {colors:stored,valueScale:null};
  }

  function normalizeHeatmapLegendHeightMode(value){
    return value === 'fixed' ? 'fixed' : DEFAULT_HEATMAP_LEGEND_HEIGHT_MODE;
  }

  function isHeatmapValueView(view){
    const normalized = typeof view === 'string' ? view.trim() : '';
    return normalized ? !normalized.startsWith('corr') : false;
  }

  function normalizeHeatmapMetric(value, fallback = 'pearson'){
    const normalized = typeof value === 'string' ? value.trim() : '';
    return normalized || fallback;
  }

  function resolveHeatmapCorrelationLegendTitle(method){
    const normalized = normalizeHeatmapMetric(method, 'pearson').toLowerCase();
    const methodLabels = {
      pearson: 'Pearson',
      spearman: 'Spearman',
      uncentered: 'Uncentered'
    };
    const methodLabel = methodLabels[normalized]
      || `${normalized.charAt(0).toUpperCase()}${normalized.slice(1)}`;
    return {
      method: normalized,
      text: `${methodLabel} correlation`,
      lines: [methodLabel, 'correlation']
    };
  }

  function resolveHeatmapValueColorDomain(stats, palette){
    if(palette?.version === 1){
      return Shared.quantitativeRamp.resolveDomain(stats, palette.scale, { persisted: true })
        || { domainMin: NaN, domainMax: NaN, domainMode: 'invalid' };
    }
    const min = Number(stats?.min);
    const max = Number(stats?.max);
    if(!Number.isFinite(min) || !Number.isFinite(max)){
      return { domainMin: NaN, domainMax: NaN, domainMode: 'invalid' };
    }
    if(min === max){
      return { domainMin: min, domainMax: max, domainMode: 'constant' };
    }
    if(getPresetRamp(palette?.valueRamp)){
      return { domainMin: min, domainMax: max, domainMode: 'linear' };
    }
    if(min < 0 && max > 0){
      const extent = Math.max(Math.abs(min), Math.abs(max));
      return { domainMin: -extent, domainMax: extent, domainMode: 'diverging' };
    }
    return {
      domainMin: min,
      domainMax: max,
      domainMode: max <= 0 ? 'negative' : 'positive'
    };
  }

  function heatmapValueDomainRatio(domain, value){
    const numeric = Number(value);
    const domainMin = Number(domain?.domainMin);
    const domainMax = Number(domain?.domainMax);
    if(!Number.isFinite(numeric) || !Number.isFinite(domainMin) || !Number.isFinite(domainMax) || domainMin === domainMax){
      return 0;
    }
    return Math.min(1, Math.max(0, (numeric - domainMin) / (domainMax - domainMin)));
  }

  function compileLegacyRamp(palette, mode){
    const colors = normalizeHeatmapPalette(palette);
    const signed = mode === 'diverging';
    const keys = signed ? ['negative', 'zero', 'positive']
      : mode === 'negative' ? ['negative', 'zero'] : ['zero', 'positive'];
    const ramp = compileRgbRamp(keys.map(key => colors[key]));
    const stops = ramp.stops.map(({offset,cssColor}) => ({offset,color:cssColor}));
    const colorAt = value => {
      if(!Number.isFinite(value)) return '#d0d0d0';
      // Preserve the established neutral-outward interpolation in signed scales.
      if(signed) return value < 0
        ? ramp.colorAtSegment(0, -value, true)
        : ramp.colorAtSegment(1, value);
      return ramp.colorAtSegment(0, value);
    };
    return { stops, colorAt };
  }

  function withMissingColor(ramp, palette){
    if(!palette?.missingColor) return ramp;
    return { ...ramp, colorForValue: value => Number.isFinite(value)
      ? ramp.colorForValue(value) : palette.missingColor };
  }

  function decimalPlaces(value){
    const [mantissa,exponentText='0']=Number(value).toString().toLowerCase().split('e');
    return Math.max(0,Math.min(15,(mantissa.split('.')[1]?.length||0)-Number(exponentText)));
  }

  function linearLegendValues(min,max,step){
    const first=Math.ceil(min/step),last=Math.floor(max/step);
    if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||last-first>8) return null;
    const tolerance=Number.EPSILON*Math.max(1,Math.abs(min),Math.abs(max))*2;
    const values=[];
    for(let index=first;index<=last;index+=1){
      const rawValue=index*step,value=Object.is(rawValue,-0)?0:rawValue;
      if(value>=min-tolerance&&value<=max+tolerance) values.push(value);
    }
    return values;
  }

  function niceLinearLegendSteps(span){
    const baseExponent=Math.floor(Math.log10(span));
    const steps=[];
    for(let exponent=baseExponent-8;exponent<=baseExponent+2;exponent+=1){
      const power=Math.pow(10,exponent);
      for(const multiplier of [1,2,5]){
        const step=multiplier*power;
        if(Number.isFinite(step)&&step>0) steps.push(step);
      }
    }
    return steps;
  }

  function buildLinearValueLegendTicks(ramp,requestedCount=null){
    const min=Number(ramp.domain?.domainMin),max=Number(ramp.domain?.domainMax);
    if(!Number.isFinite(min)||!Number.isFinite(max)||max<min||typeof ramp.valueToRatio!=='function') return [];
    if(min===max) return [{value:min,ratio:ramp.valueToRatio(min)}];
    const span=max-min;
    const precisionFloor=Number.EPSILON*Math.max(Math.abs(min),Math.abs(max))*8;
    let values,minimumDecimals=0,tickStep=null;
    const count=Number.isInteger(requestedCount)&&requestedCount>=2&&requestedCount<=10?requestedCount:null;
    if(span<=precisionFloor||span/5===0){
      const tickCount=count||5;
      values=Array.from({length:tickCount},(_,index)=>min+span*index/(tickCount-1));
      minimumDecimals=9;
    }else{
      const roughStep=span/5;
      const power=Math.pow(10,Math.floor(Math.log10(roughStep)));
      const step=[1,2,5,10].map(multiplier=>multiplier*power)
        .find(candidate=>Number.isFinite(candidate)&&candidate>=roughStep*(1-1e-12));
      if(!Number.isFinite(step)) return [];
      tickStep=step;
      values=linearLegendValues(min,max,step);
      if(!values) return [];
      if(count&&values.length!==count){
        const candidates=niceLinearLegendSteps(span).filter(candidate=>candidate!==step)
          .map(candidate=>({step:candidate,values:linearLegendValues(min,max,candidate)}))
          .filter(candidate=>candidate.values?.length===count)
          .sort((a,b)=>Math.abs(Math.log(a.step/step))-Math.abs(Math.log(b.step/step)));
        if(candidates.length){
          values=candidates[0].values;
          tickStep=candidates[0].step;
        }else{
          const evenStep=span/(count-1);
          values=Array.from({length:count},(_,index)=>min+evenStep*index);
          minimumDecimals=decimalPlaces(evenStep);
          tickStep=null;
        }
      }
      if(!values.length) values=[min+span/2];
      if(tickStep!==null) minimumDecimals=tickStep<1?decimalPlaces(tickStep):0;
    }
    return values.map(value=>({value,ratio:ramp.valueToRatio(value),minimumDecimals}));
  }

  function hasHeatmapLegendTickCount(value){
    return Number.isInteger(value)&&value>=2&&value<=10;
  }

  function createHeatmapValueRamp(stats, palette, legendTickCount=null){
    const ramp=withMissingColor(compileHeatmapValueRamp(stats, palette), palette);
    if((palette?.version===1&&palette.scale?.mode==='linear')||hasHeatmapLegendTickCount(legendTickCount)){
      return {...ramp,legendTicks:()=>buildLinearValueLegendTicks(ramp,legendTickCount)};
    }
    return ramp;
  }

  function compileHeatmapValueRamp(stats, palette){
    if(palette?.version === 1){
      const scale = Shared.quantitativeRamp.compileStyle(stats, palette);
      if(scale) return scale;
      return { domain: { domainMode: 'invalid' }, stops: [], colorForValue: () => '#d0d0d0', valueToRatio: () => NaN };
    }
    const domain = resolveHeatmapValueColorDomain(stats, palette);
    const preset = getPresetRamp(palette?.valueRamp);
    if(preset){
      const valueToRatio = value => domain.domainMode === 'constant' && Number.isFinite(value)
        ? 0.5 : heatmapValueDomainRatio(domain, value);
      const degenerate = domain.domainMode === 'constant' || domain.domainMode === 'invalid';
      const color = preset.colorAtRatio(0.5);
      const stops = degenerate
        ? [{ offset: 0, color }, { offset: 100, color }]
        : preset.stops.map(({offset,cssColor}) => ({offset,color:cssColor}));
      return {
        domain, stops, valueToRatio,
        colorForValue: value => Number.isFinite(value)
          ? (degenerate ? color : preset.colorAtRatio(valueToRatio(value)))
          : '#d0d0d0'
      };
    }
    const { domainMode } = domain;
    const ramp = compileLegacyRamp(palette, domainMode);
    const valueToRatio = value => heatmapValueDomainRatio(domain, value);
    // Retain historical appearance of constant/invalid domains.
    const degenerate = domainMode === 'invalid' || domainMode === 'constant';
    const colorForValue = degenerate ? () => ramp.stops[0].color : value => {
      if(!Number.isFinite(value)) return '#d0d0d0';
      const ratio = valueToRatio(value);
      return ramp.colorAt(domainMode === 'diverging' ? ratio * 2 - 1 : ratio);
    };
    return { domain, stops: ramp.stops, valueToRatio, colorForValue };
  }

  function createHeatmapCorrelationRamp(palette, useAbsolute, legendTickCount=null){
    const ramp=withMissingColor(compileHeatmapCorrelationRamp(palette, useAbsolute), palette);
    return hasHeatmapLegendTickCount(legendTickCount)
      ? {...ramp,legendTicks:()=>buildLinearValueLegendTicks(ramp,legendTickCount)} : ramp;
  }

  function compileHeatmapCorrelationRamp(palette, useAbsolute){
    if(palette?.version === 1){
      const policy=palette.correlation||{mode:palette.scale?.mode==='signed'?'signed':'linear'};
      const scale = Shared.quantitativeRamp.compileScale({ min: useAbsolute ? 0 : -1, max: 1 }, policy.palette||palette.palette,
        { mode: policy.mode, interpolation: palette.scale?.interpolation });
      if(!useAbsolute) return scale;
      return { ...scale, colorForValue: value => scale.colorForValue(Number.isFinite(value) ? Math.abs(value) : value) };
    }
    const ramp = compileLegacyRamp(palette, useAbsolute ? 'positive' : 'diverging');
    return {
      domain: { domainMin: useAbsolute ? 0 : -1, domainMax: 1 },
      stops: ramp.stops,
      valueToRatio: useAbsolute
        ? value => Math.min(1, Math.max(0, value))
        : value => (Math.min(1, Math.max(-1, value)) + 1) / 2,
      colorForValue: value => ramp.colorAt(useAbsolute && Number.isFinite(value) ? Math.abs(value) : value)
    };
  }

  function normalizeCorrelationSettings(config = {}){
    const view = (typeof config?.view === 'string' && config.view.trim()) || 'corr-columns';
    return {
      view,
      method: normalizeHeatmapMetric(config?.method ?? config?.correlationMethod, 'pearson'),
      useAbsolute: view.startsWith('corr') && !!(config?.useAbsolute ?? config?.absValues)
    };
  }

  Object.assign(namespace, {
    normalizeCorrelationSettings,
    DEFAULT_HEATMAP_PALETTE,
    DEFAULT_HEATMAP_LEGEND_HEIGHT_MODE,
    normalizeHeatmapPalette,
    normalizeHeatmapScaleNumber,
    normalizeHeatmapValueScale,
    LEGACY_COLOR_KEYS,
    readQuantitativeStyle,
    editQuantitativeStyle,
    normalizeHeatmapLegendHeightMode,
    isHeatmapValueView,
    normalizeHeatmapMetric,
    resolveHeatmapCorrelationLegendTitle,
    hexToRgb,
    resolveHeatmapValueColorDomain,
    createHeatmapValueRamp,
    createHeatmapCorrelationRamp
  });

  if(typeof module !== 'undefined' && module.exports){
    module.exports = namespace;
  }
})(typeof window !== 'undefined' ? window : globalThis);
