(function initScatterLowessModel(global){
  'use strict';

  const Shared = global.Shared = global.Shared || {};
  if(!Shared.numericMoments){
    if(typeof require === 'function') Shared.numericMoments = require('./numericMoments.js');
    else if(typeof global.importScripts === 'function') global.importScripts('../shared/numericMoments.js');
  }
  const namespace = Shared.scatterLowessModel = Shared.scatterLowessModel || {};

  function computeMedian(values){
    const data = Array.isArray(values) ? values.filter(Number.isFinite).slice().sort((a, b) => a - b) : [];
    if(!data.length){
      return NaN;
    }
    const mid = Math.floor(data.length / 2);
    return (data.length % 2)
      ? data[mid]
      : ((data[mid - 1] + data[mid]) / 2);
  }

  function predictFromSamples(curveSamples,xValue){
      const x = Number(xValue);
      if(!Number.isFinite(x) || !curveSamples.length){
        return NaN;
      }
      if(x <= curveSamples[0].x){
        return curveSamples[0].y;
      }
      if(x >= curveSamples[curveSamples.length - 1].x){
        return curveSamples[curveSamples.length - 1].y;
      }
      for(let index = 1; index < curveSamples.length; index += 1){
        const previous = curveSamples[index - 1];
        const next = curveSamples[index];
        if(x <= next.x){
          const xSpan = next.x - previous.x || 1;
          const fraction = (x - previous.x) / xSpan;
          return previous.y + (fraction * (next.y - previous.y));
        }
      }
      return NaN;
  }

  function fitScatterLowessRegression(inputPoints, options = {}){
    const safeOptions = options && typeof options === 'object' ? options : {};
    const fitSpec = safeOptions.fitSpec && typeof safeOptions.fitSpec === 'object' ? safeOptions.fitSpec : {};
    const requestedSpan = Number(
      fitSpec?.span
      ?? fitSpec?.parameters?.span
      ?? fitSpec?.initialValues?.span
      ?? 0.75
    );
    const span = Math.min(0.95, Math.max(0.2, Number.isNaN(requestedSpan) ? 0.75 : requestedSpan));
    const points = (Array.isArray(inputPoints) ? inputPoints : [])
      .filter(point => Number.isFinite(point?.x) && Number.isFinite(point?.y))
      .map(point => ({ ...point, x: Number(point.x), y: Number(point.y) }))
      .sort((a, b) => a.x - b.x);
    const n = points.length;
    if(n < 3){
      return null;
    }

    const neighborCount = Math.max(2, Math.ceil(span * n));
    const tricube = value => {
      const t = Math.min(1, Math.abs(value));
      const base = 1 - Math.pow(t, 3);
      return Math.pow(Math.max(0, base), 3);
    };
    const smoothAt = (targetIndex, robustWeights) => {
      const x0 = points[targetIndex].x;
      const distances = points
        .map((point, index) => ({ index, distance: Math.abs(point.x - x0) }))
        .sort((a, b) => a.distance - b.distance);
      const bandwidth = distances[Math.min(distances.length - 1, neighborCount - 1)].distance;
      if(!Number.isFinite(bandwidth)) return NaN;
      const moments = Shared.numericMoments.createPair();
      points.forEach((point, index) => {
        const offset = point.x - x0;
        // A zero-radius neighborhood consists only of tied X values.
        const localX = bandwidth > 0 ? offset / bandwidth : 0;
        const distanceWeight = bandwidth > 0 ? tricube(localX) : (offset === 0 ? 1 : 0);
        const weight = distanceWeight * (robustWeights ? robustWeights[index] : 1);
        Shared.numericMoments.addPair(moments, localX, point.y, weight);
      });
      if(!moments.count) return points[targetIndex].y;
      // A rank-one local design estimates the weighted mean, not a
      // particular observation (which would depend on tie ordering).
      if(moments.M2X === 0) return moments.originY + moments.centerY;
      return Shared.numericMoments.predictLinear(moments, 0);
    };

    let robustWeights = new Array(n).fill(1);
    let smoothed = points.map((_, index) => smoothAt(index, robustWeights));
    for(let iteration = 0; iteration < 2; iteration += 1){
      const residuals = points.map((point, index) => point.y - smoothed[index]);
      const medianAbsoluteResidual = computeMedian(residuals.map(value => Math.abs(value)));
      robustWeights = residuals.map(value => {
        if(medianAbsoluteResidual === 0) return value === 0 ? 1 : 0;
        const ratio = Math.abs(value) / medianAbsoluteResidual / 6;
        if(ratio >= 1){
          return 0;
        }
        const base = 1 - (ratio * ratio);
        return base * base;
      });
      smoothed = points.map((_, index) => smoothAt(index, robustWeights));
    }

    if(smoothed.some(value => !Number.isFinite(value))) return null;
    const curveSamples = points.map((point, index) => ({ x: point.x, y: smoothed[index] }));
    const predictionBasis={kind:"lowess",samples:curveSamples};
    const predict=x=>predictFromSamples(curveSamples,x);

    const residuals = points.map((point, index) => point.y - smoothed[index]);
    const sse = residuals.reduce((sum, value) => sum + (value * value), 0);
    const tss = Shared.numericMoments.collect(points, point => point.y).M2;
    const spanLabel = typeof safeOptions.formatSpanLabel === 'function'
      ? safeOptions.formatSpanLabel(span)
      : span.toFixed(3);
    return {
      mode: 'lowess',
      fitMethod: 'ols',
      fitSpec,
      domain: {
        minX: points[0].x,
        maxX: points[points.length - 1].x
      },
      predict,predictionBasis,
      summary: {
        parameters: { Span: span },
        equation: `LOWESS smoother (span = ${spanLabel})`
      },
      metrics: {
        sampleSize: n,
        inferenceAvailable: false,
        parameterCount: NaN,
        residualDf: NaN,
        sse,
        r2: tss > 0 ? (1 - (sse / tss)) : NaN,
        adjR2: NaN,
        rmse: Math.sqrt(sse / n),
        mae: residuals.reduce((sum, value) => sum + Math.abs(value), 0) / n,
        aic: NaN, aicc: NaN, bic: NaN
      },
      residuals: {
        mean: residuals.reduce((sum, value) => sum + value, 0) / n,
        sd: NaN,
        min: Math.min(...residuals),
        max: Math.max(...residuals)
      },
      warnings: ['LOWESS is descriptive smoothing. Effective degrees of freedom, model-based residual standard error, information criteria and parametric inference are not estimated.'],
      curveSamples,
      intervals: { samples: [], summary: {} }
    };
  }

  namespace.predictFromSamples=predictFromSamples;
  namespace.fitScatterLowessRegression = fitScatterLowessRegression;
  if(typeof module !== 'undefined' && module.exports){
    module.exports = namespace;
  }
})(typeof window !== 'undefined' ? window : globalThis);
