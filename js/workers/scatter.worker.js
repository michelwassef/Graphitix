/* Scatter stats worker */
(function(){
  'use strict';

  const ctx = typeof self !== 'undefined' ? self : this;
  const JSTAT_URL = '../../libs/jstat.min.js';
  const STATS_URL = '../shared/stats.js';
  const REGRESSION_URL = '../shared/regression.js';
  const CHART_STYLE_URL = '../shared/chartStyle.js';
  const SCATTER_DENSITY_MODEL_URL = '../shared/scatterDensityModel.js';
  const debugState = { enabled: false };

  function ensureScatterDensityModel(){
    const existing = ctx.Shared?.scatterDensityModel;
    if(typeof existing?.computeScatterDensityValuesFromGeometry === 'function'){
      return existing;
    }
    if(typeof ctx.importScripts === 'function'){
      ctx.importScripts(SCATTER_DENSITY_MODEL_URL);
    }
    const loaded = ctx.Shared?.scatterDensityModel;
    if(typeof loaded?.computeScatterDensityValuesFromGeometry !== 'function'){
      throw new Error('Scatter density model unavailable in worker');
    }
    return loaded;
  }

  function logDebug(message, payload){
    if(!debugState.enabled){
      return;
    }
    if(typeof payload === 'undefined'){
      console.debug(message);
    }else{
      console.debug(message, payload);
    }
  }

  function ensureJStat(){
    if(ctx.jStat){
      return ctx.jStat;
    }
    if(typeof ctx.importScripts === 'function'){
      ctx.importScripts(JSTAT_URL);
    }
    if(ctx.jStat){
      return ctx.jStat;
    }
    throw new Error('jStat unavailable in worker');
  }

  function ensureStats(){
    if(ctx.Shared?.stats?.studentTTwoSidedPValue){
      return ctx.Shared.stats;
    }
    if(typeof ctx.importScripts === 'function'){
      ctx.importScripts(STATS_URL);
    }
    return ctx.Shared?.stats || null;
  }

  function ensureRegressionTools(){
    if(ctx.Shared && ctx.Shared.regressionTools && typeof ctx.Shared.regressionTools.fitRegression === 'function'){
      return ctx.Shared.regressionTools;
    }
    if(typeof ctx.importScripts === 'function'){
      ctx.importScripts(REGRESSION_URL);
    }
    if(ctx.Shared && ctx.Shared.regressionTools && typeof ctx.Shared.regressionTools.fitRegression === 'function'){
      return ctx.Shared.regressionTools;
    }
    throw new Error('Regression tools unavailable in worker');
  }

  function computeScatterStats(payload){
    debugState.enabled = !!payload?.debug;
    ensureJStat();
    ensureStats();
    ensureRegressionTools();
    const rawPoints = Array.isArray(payload.points) ? payload.points : [];
    const points = [];
    const x = [];
    const y = [];
    for(let i = 0; i < rawPoints.length; i += 1){
      const pt = rawPoints[i] || {};
      const xVal = ctx.Shared.numericMoments.observation(pt.x);
      const yVal = ctx.Shared.numericMoments.observation(pt.y);
      if(!Number.isFinite(xVal) || !Number.isFinite(yVal)){
        continue;
      }
      points.push({ ...pt, x: xVal, y: yVal });
      x.push(xVal);
      y.push(yVal);
    }
    const method = payload.method === 'spearman' ? 'spearman' : payload.method === 'none' ? 'none' : 'pearson';
    const regressionMode = payload.regressionMode || 'linear';
    const fitMethod = payload.fitMethod || 'ols';
    const fitSpec = payload.fitSpec && typeof payload.fitSpec === 'object' ? payload.fitSpec : {};
    const domainOption = payload.domain || null;
    const sampleCount = Number(payload.sampleCount) || (regressionMode === 'linear' ? 60 : 160);
    const n = points.length;
    const confidence=Number.isFinite(fitSpec.associationConfidenceLevel)?fitSpec.associationConfidenceLevel:fitSpec.confidenceLevel;
    const alpha=1-Math.max(1,Math.min(99.9,Number.isFinite(confidence)?confidence:95))/100;
    const association=ensureStats().computeAssociation(method,x,y,{alpha,inference:fitSpec.correlationInference});
    const {methodLabel:label,r,p,pMethod}=association;
    if(n<3){
      return {method:label,r:NaN,p:NaN,r2:NaN,m:NaN,b:NaN,regression:null,curveSamples:[],pointCount:n};
    }
    if(String(regressionMode).trim().toLowerCase() === 'none'){
      return {
        method: label, r, p, pMethod,
        correlationCI: association.ci,
        correlationCiApproximate: association.ciApproximate,
        r2: NaN, m: NaN, b: NaN, pointCount: n,
        regression: null, curveSamples: []
      };
    }
    let regression = null;
    let regressionTools = null;
    let xyFitCache=null,fitAdmission=null;
    try{
      regressionTools = ensureRegressionTools();
      if(regressionTools && typeof regressionTools.fitRegression === 'function'){
        const options={mode:regressionMode,method:fitMethod,fitSpec,
          observationUnit:payload.observationUnit,preferDoseResponse:regressionMode==='logistic'};
        if(payload.requestXYFitTransfer===true){
          fitAdmission=regressionTools.planRawXYFit(points,options);
          if(fitAdmission){
            // A private, per-job cache, never a worker-global owner store.
            xyFitCache=regressionTools.createXYFitCache();
            if(payload.xyFitTransfer) xyFitCache.acceptLiveTransfer(fitAdmission,payload.xyFitTransfer);
          }
        }
        regression=regressionTools.fitRegression(points,{...options,xyFitCache});
        if(regression && domainOption){
          const minCandidate = Number.isFinite(domainOption.minX)
            ? domainOption.minX
            : (Number.isFinite(domainOption.min) ? domainOption.min : undefined);
          const maxCandidate = Number.isFinite(domainOption.maxX)
            ? domainOption.maxX
            : (Number.isFinite(domainOption.max) ? domainOption.max : undefined);
          if(Number.isFinite(minCandidate) && Number.isFinite(maxCandidate)){
            regression.domain = { minX: minCandidate, maxX: maxCandidate };
          }
        }
      }
    }catch(err){
      logDebug('Debug: scatter worker regression failed', { message: err?.message || String(err) });
      regression = null;
    }
    if(!regressionTools?.modelMatchesRequest(regression,regressionMode)) regression=null;
    const projected=regressionTools?.projectRegressionMetrics(regression)||{r2:NaN,m:NaN,b:NaN};
    let curveSamples = [];
    if(regression && regressionTools && typeof regressionTools.sampleCurve === 'function'){
      const domain = domainOption || regression.domain || null;
      const minX = Number.isFinite(domain?.minX) ? domain.minX : (Number.isFinite(domain?.min) ? domain.min : null);
      const maxX = Number.isFinite(domain?.maxX) ? domain.maxX : (Number.isFinite(domain?.max) ? domain.max : null);
      if(Number.isFinite(minX) && Number.isFinite(maxX) && minX !== maxX){
        curveSamples = regressionTools.sampleCurve(regression, { minX, maxX, sampleCount });
      }
    }
    const serializedRegression = regressionTools?.createSummary(regression,{runtime:true}) || null;
    if(serializedRegression && curveSamples.length){
      serializedRegression.curveSamples = curveSamples;
    }
    const stats = {
      method: label,
      r,
      p,
      pMethod,
      correlationCI: association.ci,
        correlationCiApproximate: association.ciApproximate,
      ...projected,
      pointCount: n,
      regression: serializedRegression,
      ...(xyFitCache?{xyFitTransfer:xyFitCache.exportLiveTransfer(fitAdmission),
        xyFitCacheStats:xyFitCache.stats()}:{}),
      curveSamples
    };
    logDebug('Debug: scatter worker stats computed', { count: n, method: label, regressionMode });
    return stats;
  }

  function computeScatterRender(payload){
    if(typeof ctx.Shared?.chartStyle?.transformLogValue !== 'function'){
      ctx.importScripts(CHART_STYLE_URL);
    }
    const chartStyle = ctx.Shared.chartStyle;
    debugState.enabled = !!payload?.debug;
    const points = Array.isArray(payload?.points) ? payload.points : [];
    const count = points.length;
    const logX = !!payload?.logX;
    const logY = !!payload?.logY;
    const xScale = payload?.xScale || {};
    const yScale = payload?.yScale || {};
    const minX = Number.isFinite(xScale.min) ? xScale.min : 0;
    const maxX = Number.isFinite(xScale.max) ? xScale.max : 1;
    const minY = Number.isFinite(yScale.min) ? yScale.min : 0;
    const maxY = Number.isFinite(yScale.max) ? yScale.max : 1;
    const margin = payload?.margin || {};
    const plotW = Math.max(1, Number(payload?.plotW) || 1);
    const plotH = Math.max(1, Number(payload?.plotH) || 1);
    const left = Number(margin.left) || 0;
    const top = Number(margin.top) || 0;
    const denomX = maxX - minX || 1;
    const denomY = maxY - minY || 1;
    const xv = new Float64Array(count);
    const yv = new Float64Array(count);
    const cx = new Float64Array(count);
    const cy = new Float64Array(count);
    for(let i = 0; i < count; i += 1){
      const pt = points[i] || {};
      const rawX = Number(pt.x);
      const rawY = Number(pt.y);
      const tx = logX ? chartStyle.transformLogValue(rawX, payload.logBaseX, payload.logPolicyX === 'offset') : rawX;
      const ty = logY ? chartStyle.transformLogValue(rawY, payload.logBaseY, payload.logPolicyY === 'offset') : rawY;
      xv[i] = tx;
      yv[i] = ty;
      if(!Number.isFinite(tx) || !Number.isFinite(ty)){
        cx[i] = NaN;
        cy[i] = NaN;
        continue;
      }
      const safeX = Math.min(Math.max(tx, minX), maxX);
      const safeY = Math.min(Math.max(ty, minY), maxY);
      cx[i] = left + plotW * (safeX - minX) / denomX;
      cy[i] = top + plotH * (1 - (safeY - minY) / denomY);
    }
    const densityEnabled = !!payload?.densityEnabled;
    const densityInfo = densityEnabled
      ? ensureScatterDensityModel().computeScatterDensityValuesFromGeometry(cx, cy, {
          width: plotW,
          height: plotH,
          offsetX: left,
          offsetY: top
        })
      : null;
    return {
      geometry: {
        xv: Array.from(xv),
        yv: Array.from(yv),
        cx: Array.from(cx),
        cy: Array.from(cy)
      },
      density: densityInfo
        ? { values: Array.from(densityInfo.values), max: densityInfo.max }
        : null
    };
  }

  function handleMessage(event){
    const data = event?.data || {};
    const id = data.id;
    const action = data.action;
    try{
      if(action === 'scatter-stats'){
        const result = computeScatterStats(data.payload || {});
        ctx.postMessage({ id, ok: true, result });
        return;
      }
      if(action === 'scatter-render'){
        const result = computeScatterRender(data.payload || {});
        ctx.postMessage({ id, ok: true, result });
        return;
      }
      ctx.postMessage({ id, ok: false, error: 'Unknown action' });
    }catch(err){
      ctx.postMessage({ id, ok: false, error: err?.message || String(err) });
    }
  }

  ctx.onmessage = handleMessage;
})();
