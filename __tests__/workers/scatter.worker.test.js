// Tests for js/workers/scatter.worker.js
// Load the production numerical engine, then drive the worker through onmessage.

const jStat = require('jstat');
global.jStat=jStat.jStat||jStat;
require('../../js/shared/stats.js');
require('../../js/shared/scatterLowessModel.js');
require('../../js/shared/regression.js');
const regressionTools=global.Shared.regressionTools;
const numericMoments=global.Shared.numericMoments;
const scatterLowessModel=global.Shared.scatterLowessModel;
const sharedStats = global.Shared.stats;
require('../../js/shared/chartStyle.js');
const chartStyle = global.Shared.chartStyle;
const scatterDensityModel = require('../../js/shared/scatterDensityModel.js');

function loadWorker() {
  const ctx = {
    onmessage: null,
    postMessage: jest.fn(),
    // suppress importScripts — jStat is injected directly below
    importScripts: jest.fn()
  };
  const savedSelf = global.self;
  global.self = ctx;
  // Pre-inject jStat so ensureJStat() finds it without importScripts
  ctx.jStat = jStat;
  ctx.Shared={stats:sharedStats,chartStyle,scatterDensityModel,regressionTools,numericMoments,scatterLowessModel};

  jest.resetModules();
  require('../../js/workers/scatter.worker.js');
  global.self = savedSelf;
  return ctx;
}

function send(ctx, id, action, payload) {
  return new Promise(resolve => {
    const original = ctx.postMessage;
    ctx.postMessage = jest.fn(msg => {
      ctx.postMessage = original;
      resolve(msg);
    });
    ctx.onmessage({ data: { id, action, payload } });
  });
}

describe('scatter.worker — scatter-stats', () => {
  let ctx;

  beforeEach(() => { ctx = loadWorker(); });

  test('worker preserves the estimator-owned physical fit proof',async()=>{
    const sourceDataset={sourceIdentity:'worker-source',sourceRevision:7,columnIds:[4],xColumnIds:[2],
      datasetId:JSON.stringify(['xy-source-dataset-v1','worker-source','raw',[4]])};
    const points=[3,6,8,12].map((y,i)=>({x:i+1,y,sourceDataset,
      sourceBinding:{rowId:i+10,columnIds:[4],xColumnIds:[2]}}));
    const fitSpec={range:{minX:2}};
    const expected=regressionTools.fitRegression(points,{mode:'linear',observationUnit:'individual',fitSpec});
    const result=await send(ctx,'physical-linear','scatter-stats',{points,regressionMode:'linear',
      observationUnit:'individual',fitSpec});
    expect(result.ok).toBe(true);
    expect(result.result.regression.xyFitIdentity).toEqual(expected.xyFitIdentity);
    expect(expected.xyFitIdentity.sourceRevision).toBe(7);
    expect(result.result.regression.metrics.sampleSize).toBe(3);
  });

  test('live worker reuse requires exact admitted standards and the current source witness',async()=>{
    const dataset=revision=>({sourceIdentity:'worker-owner',sourceRevision:revision,columnIds:[4],xColumnIds:[2],
      datasetId:JSON.stringify(['xy-source-dataset-v1','worker-owner','raw',[4]])});
    const makePoints=(revision,ys=[3,6,8,12])=>ys.map((y,i)=>({x:i+1,y,sourceDataset:dataset(revision),
      sourceBinding:{rowId:i+10,columnIds:[4],xColumnIds:[2]}}));
    const fitSpec={range:{minX:2}};
    const options={mode:'linear',method:'ols',observationUnit:'individual',fitSpec};
    const payload={regressionMode:'linear',observationUnit:'individual',fitSpec,requestXYFitTransfer:true};
    const owner=regressionTools.createXYFitCache(),sibling=regressionTools.createXYFitCache();
    const firstPoints=makePoints(7);
    const firstAdmission=regressionTools.planRawXYFit(firstPoints,options);
    const first=(await send(ctx,'cold-fit','scatter-stats',{...payload,points:firstPoints})).result;
    expect(first.xyFitCacheStats).toEqual({hits:0,misses:1,size:1});
    expect(owner.acceptLiveTransfer(firstAdmission,first.xyFitTransfer)).toBe(true);
    expect(sibling.exportLiveTransfer(firstAdmission)).toBeNull();
    expect(first.xyFitTransfer.model.predictions).toBeUndefined();
    const currentPoints=makePoints(8);
    const currentAdmission=regressionTools.planRawXYFit(currentPoints,options);
    expect(owner.acceptLiveTransfer(currentAdmission,first.xyFitTransfer)).toBe(false);
    const transfer=owner.exportLiveTransfer(currentAdmission);
    expect(transfer.identity.sourceRevision).toBe(8);
    const hit=(await send(ctx,'current-fit','scatter-stats',{...payload,points:currentPoints,xyFitTransfer:transfer})).result;
    expect(hit.xyFitCacheStats).toEqual({hits:1,misses:0,size:1});
    expect(hit.regression.xyFitIdentity.sourceRevision).toBe(8);
    expect(hit.regression.metrics).toEqual(first.regression.metrics);
    expect(hit.regression.coefficients).toEqual(first.regression.coefficients);
    expect(hit.curveSamples).toEqual(first.curveSamples);
    const changed=makePoints(9,[3,6,10,12]);
    expect(owner.exportLiveTransfer(regressionTools.planRawXYFit(changed,options))).toBeNull();
    const miss=(await send(ctx,'changed-fit','scatter-stats',{...payload,points:changed,xyFitTransfer:transfer})).result;
    expect(miss.xyFitCacheStats).toEqual({hits:0,misses:1,size:1});
    expect(miss.regression.xyFitIdentity.fitSignature).not.toBe(first.regression.xyFitIdentity.fitSignature);
    expect(miss.regression.coefficients).not.toEqual(first.regression.coefficients);
  });

  test.each(['linear','linearThroughOrigin','deming','orthogonal','lowess'])(
    'production worker uses the same authoritative %s estimator',async mode=>{
      const points=[9,2,12,4,15,7,11,19].map((y,i)=>({x:(i+1)*1e-12,y:y*1e-12}));
      const fitSpec=mode==='deming'?{errorRatio:2.5}:mode==='lowess'?{span:.75}:{};
      const expected=regressionTools.fitRegression(points,{mode,fitSpec});
      const result=await send(ctx,'parity-'+mode,'scatter-stats',{points,regressionMode:mode,fitSpec});
      expect(result.ok).toBe(true);
      const actual=result.result;
      expect(actual.regression.mode).toBe(mode);
      expect(actual.regression.coefficients).toEqual(expected.coefficients||[]);
      expect(actual.regression.metrics).toEqual(expected.metrics);
      expect(actual.r2).toBe(expected.metrics.r2);
    });

  test('log-response residual contract survives worker serialization',async()=>{
    const points=[2.1,3.9,7.5,10.8,22.4,3.9,7.6,11.3,18.6,34.5].map((y,i)=>({x:2+i%5,y}));
    points.push({x:1,y:100},{x:3,y:0});
    const fitSpec={range:{minX:2,maxX:6}};
    const expected=regressionTools.fitRegression(points,{mode:'exponential',fitSpec});
    const message=await send(ctx,'residual-contract','scatter-stats',{points,regressionMode:'exponential',fitSpec});
    expect(message.ok).toBe(true);
    const actual=message.result.regression;
    expect(actual.residualContract).toEqual(expected.residualContract);
    expect(actual.diagnostics).toEqual(expected.diagnostics);
    expect(actual.intervals.kind).toBe('conditional-median-confidence');
    const restored=JSON.parse(JSON.stringify(actual));
    points.forEach(point=>expect(regressionTools.projectResidualObservation(restored,point)).toEqual(regressionTools.projectResidualObservation(expected,point)));
  });

  test.each(['doseResponse3pl','doseResponse4pl','doseResponse5pl','onePhaseDecay'])(
    '%s worker transports the full computed profile and derived parameter status',async mode=>{
      const fixture=require('../fixtures/summary-regression-oracle.json');
      const points=fixture.nonlinear[mode].groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
      const fitSpec={parameterConfidenceMethod:'profile-likelihood',
        ...(mode==='doseResponse4pl'?{parameters:{Bottom:{fixed:true,value:0}}}:{})};
      const expected=regressionTools.fitRegression(points,{mode,fitSpec});
      const message=await send(ctx,'profile-'+mode,'scatter-stats',{points,regressionMode:mode,fitSpec});
      expect(message.ok).toBe(true);
      const actual=message.result.regression;
      expect(actual.profileLikelihood).toEqual(expected.profileLikelihood);
      expect(actual.coefficientStats).toEqual(expected.coefficientStats);
      expect(actual.fittedParameterNames).toEqual(expected.fittedParameterNames);
      expect(actual.freeParameterNames).toEqual(expected.freeParameterNames);
      expect(actual.intervals).toEqual(expected.intervals);
      expect(actual.summary).toEqual(expected.summary);
      expect(actual.metrics).toEqual(expected.metrics);
      expect(message.result.m).toEqual(regressionTools.projectRegressionMetrics(expected).m);
      // The exact same compact persisted scientific records must be produced
      // after worker execution as after execution on the main thread.
      const persisted=model=>JSON.parse(JSON.stringify(regressionTools.createSummary(model)));
      expect(persisted(actual)).toEqual(persisted(expected));
    });

  test('worker preserves a partially identified curve without inventing parameter estimates',async()=>{
    const points=Array.from({length:13},(_,i)=>({x:(i-6)*.5,y:(i<=6?100:0)+Math.sin(i*2)}));
    const fitSpec={parameterConfidenceMethod:'profile-likelihood'};
    const expected=regressionTools.fitRegression(points,{mode:'doseResponse4pl',fitSpec});
    const message=await send(ctx,'partial','scatter-stats',{points,regressionMode:'doseResponse4pl',fitSpec});
    expect(message.ok).toBe(true);
    const model=message.result.regression;
    expect(model.profileLikelihood.status).toBe('partial');
    expect(model.coefficientStats).toEqual(expected.coefficientStats);
    expect(model.coefficientStats.some(row=>row.estimateStatus==='representative')).toBe(true);
    expect(model.intervals).toBeNull();
    expect(message.result.curveSamples.length).toBeGreaterThan(1);
    expect(regressionTools.projectRegressionMetrics(model)).toEqual(regressionTools.projectRegressionMetrics(expected));
  });

  test('worker uses the corrected sigmoid domain and representative fit outcome',async()=>{
    const {cases}=require('../fixtures/regression-sigmoid-domain-oracle.json');
    for(const name of ['3PL steep rising','5PL rising','competitive binding','enzyme inhibition']){
      const oracle=cases.find(row=>row.name===name);
      const points=oracle.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
      const expected=regressionTools.fitRegression(points,{mode:oracle.mode});
      const message=await send(ctx,name,'scatter-stats',{points,regressionMode:oracle.mode});
      expect(message.ok).toBe(true);
      expect(message.result.regression.coefficients).toEqual(expected.coefficients);
      expect(Math.abs(message.result.regression.metrics.sse-oracle.sse)).toBeLessThan(1e-8);
      expect(message.result.regression.coefficientStats).toEqual(expected.coefficientStats);
    }
    const x=[.2,.4,.8,1.5,2.5,4,6,9,13,18],y=[4.3,8.8,16.8,28.1,42.3,58.5,73.3,86.2,94.1,98.2];
    const points=x.map((x,i)=>({x,y:y[i]}));
    const message=await send(ctx,'descriptive','scatter-stats',{points,regressionMode:'doseResponse5pl'});
    expect(message.ok).toBe(true);
    expect(message.result.regression.fitOutcome.covariance).toBe('unavailable');
    expect(message.result.regression.summary.primaryParameter).toBeNull();
    expect(message.result.regression.coefficientStats.every(row=>row.estimateStatus==='representative')).toBe(true);
    expect(message.result.curveSamples.length).toBeGreaterThan(1);
  });

  test('unknown action returns ok:false', async () => {
    const msg = await send(ctx, '0', 'unknown', {});
    expect(msg.ok).toBe(false);
  });

  test('fewer than 3 points returns NaN stats', async () => {
    const msg = await send(ctx, '1', 'scatter-stats', {
      points: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
      method: 'pearson'
    });
    expect(msg.ok).toBe(true);
    expect(Number.isNaN(msg.result.r)).toBe(true);
    expect(msg.result.pointCount).toBe(2);
  });

  test('collinear points (r=1) produce p≈0', async () => {
    const points = Array.from({ length: 10 }, (_, i) => ({ x: i + 1, y: 2 * (i + 1) + 1 }));
    const msg = await send(ctx, '2', 'scatter-stats', { points, method: 'pearson' });
    expect(msg.ok).toBe(true);
    expect(msg.result.r).toBeCloseTo(1, 5);
    expect(msg.result.p).toBeLessThan(0.001);
  });

  test('anticorrelated points yield r≈-1', async () => {
    const points = Array.from({ length: 10 }, (_, i) => ({ x: i + 1, y: -(i + 1) }));
    const msg = await send(ctx, '3', 'scatter-stats', { points, method: 'pearson' });
    expect(msg.ok).toBe(true);
    expect(msg.result.r).toBeCloseTo(-1, 5);
  });

  test('spearman method is used when specified', async () => {
    const points = Array.from({ length: 8 }, (_, i) => ({ x: i + 1, y: i * i }));
    const msg = await send(ctx, '4', 'scatter-stats', { points, method: 'spearman' });
    expect(msg.ok).toBe(true);
    expect(msg.result.method).toBe('Spearman');
  });

  test('pearson is the default method', async () => {
    const points = Array.from({ length: 5 }, (_, i) => ({ x: i, y: i * 2 }));
    const msg = await send(ctx, '5', 'scatter-stats', { points });
    expect(msg.result.method).toBe('Pearson');
  });

  test('filters non-finite points before computing', async () => {
    const points = [
      { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 },
      { x: NaN, y: 4 }, { x: 5, y: Infinity }
    ];
    const msg = await send(ctx, '6', 'scatter-stats', { points, method: 'pearson' });
    expect(msg.ok).toBe(true);
    expect(msg.result.pointCount).toBe(3);
  });

  test('r2 is between 0 and 1 for typical data', async () => {
    const points = [
      { x: 1, y: 2.1 }, { x: 2, y: 3.9 }, { x: 3, y: 6.2 },
      { x: 4, y: 7.8 }, { x: 5, y: 10.1 }
    ];
    const msg = await send(ctx, '7', 'scatter-stats', { points });
    expect(msg.result.r2).toBeGreaterThanOrEqual(0);
    expect(msg.result.r2).toBeLessThanOrEqual(1);
  });

  test('correlationCI is returned for valid data', async () => {
    const points = Array.from({ length: 10 }, (_, i) => ({ x: i, y: i * 1.5 + Math.random() * 0.01 }));
    const msg = await send(ctx, '8', 'scatter-stats', { points });
    expect(msg.result.correlationCI).not.toBeNull();
    expect(typeof msg.result.correlationCI.low).toBe('number');
    expect(typeof msg.result.correlationCI.high).toBe('number');
    expect(msg.result.correlationCI.low).toBeLessThan(msg.result.correlationCI.high);
  });

  test('arbitrary-target linear prediction geometry survives real worker summary transport',async()=>{
  const points=[{x:0,y:2},{x:1,y:4},{x:2,y:5},{x:3,y:9},{x:4,y:10}];
  const fitSpec={confidenceLevel:95,curveConfidenceLevel:90};
  const expected=regressionTools.fitRegression(points,{mode:'linear',fitSpec});
  const message=await send(ctx,'linear-prediction-geometry','scatter-stats',{points,regressionMode:'linear',fitSpec});
  const actual=message.result.regression;
  expect(actual.linearPredictionGeometry).toEqual(expected.linearPredictionGeometry);
  const request={direction:'inverse',target:5,interval:'prediction',newObservationCount:2};
  expect(regressionTools.evaluateLinearPrediction(actual,request)).toEqual(regressionTools.evaluateLinearPrediction(expected,request));
});

test('regression result is included when fitRegression succeeds', async () => {
    const points = Array.from({ length: 6 }, (_, i) => ({ x: i + 1, y: 2 * (i + 1) }));
    const msg = await send(ctx, '9', 'scatter-stats', { points });
    expect(msg.result.regression).not.toBeNull();
    expect(typeof msg.result.m).toBe('number');
    expect(typeof msg.result.b).toBe('number');
  });
});

describe('scatter.worker — scatter-render', () => {
  let ctx;

  beforeEach(() => { ctx = loadWorker(); });

  test('returns geometry arrays matching input point count', async () => {
    const points = [{ x: 0.5, y: 0.5 }, { x: 1.5, y: 1.5 }, { x: 2.5, y: 2.5 }];
    const msg = await send(ctx, '10', 'scatter-render', {
      points,
      xScale: { min: 0, max: 3 },
      yScale: { min: 0, max: 3 },
      plotW: 300,
      plotH: 300,
      margin: { left: 50, top: 30 }
    });
    expect(msg.ok).toBe(true);
    expect(msg.result.geometry.xv).toHaveLength(3);
    expect(msg.result.geometry.cx).toHaveLength(3);
    expect(msg.result.geometry.cy).toHaveLength(3);
  });

  test('log scale transforms x/y values', async () => {
    const points = [{ x: 10, y: 100 }];
    const msg = await send(ctx, '11', 'scatter-render', {
      points,
      logX: true,
      logY: true,
      xScale: { min: 0, max: 2 },
      yScale: { min: 0, max: 3 },
      plotW: 200,
      plotH: 200
    });
    expect(msg.ok).toBe(true);
    expect(msg.result.geometry.xv[0]).toBeCloseTo(1, 5);  // log10(10) = 1
    expect(msg.result.geometry.yv[0]).toBeCloseTo(2, 5);  // log10(100) = 2
  });

  test('non-finite points produce NaN canvas coords', async () => {
    const points = [{ x: -1, y: 0 }];   // log10(-1) = NaN
    const msg = await send(ctx, '12', 'scatter-render', {
      points,
      logX: true,
      xScale: { min: 0, max: 1 },
      yScale: { min: 0, max: 1 },
      plotW: 100,
      plotH: 100
    });
    expect(msg.ok).toBe(true);
    expect(Number.isNaN(msg.result.geometry.cx[0])).toBe(true);
  });

  test('density is computed when densityEnabled is true', async () => {
    const points = Array.from({ length: 20 }, (_, i) => ({ x: i * 5, y: i * 5 }));
    const msg = await send(ctx, '13', 'scatter-render', {
      points,
      xScale: { min: 0, max: 100 },
      yScale: { min: 0, max: 100 },
      plotW: 200,
      plotH: 200,
      densityEnabled: true
    });
    expect(msg.ok).toBe(true);
    expect(msg.result.density).not.toBeNull();
    expect(msg.result.density.values).toHaveLength(points.length);
    expect(msg.result.density.max).toBeGreaterThan(0);
  });

  test('worker density includes nearby points with Gaussian weights', async () => {
    const points = [
      { x: 10, y: 10 },
      { x: 10.6, y: 10.6 },
      { x: 60, y: 60 }
    ];
    const msg = await send(ctx, '16', 'scatter-render', {
      points,
      xScale: { min: 0, max: 100 },
      yScale: { min: 0, max: 100 },
      plotW: 1000,
      plotH: 1000,
      densityEnabled: true
    });
    expect(msg.ok).toBe(true);
    const ratio = msg.result.density.values[0] / msg.result.density.values[2];
    expect(ratio).toBeCloseTo(1 + Math.exp(-0.5 * (2 * (0.6 / 1.5) ** 2)), 2);
  });

  test('density agrees with a direct Gaussian estimate across resolutions and resizing', () => {
    const x = [0, 0.4, 1, 30, 30.8, 31.2, 32, 50, 70, 70.5, 71, 99, 100];
    const y = [0, 0.3, 0.8, 30, 30.1, 31, 31.5, 50, 70, 70.6, 71, 99, 100];
    const direct = x.map((px, i) => x.reduce((sum, qx, j) => sum
      + Math.exp(-0.5 * (((px - qx) / 1.5) ** 2 + ((y[i] - y[j]) / 1.5) ** 2)), 0));
    const peak = Math.max(...direct);
    for(const [width, height, cellSize] of [[600, 400, 1.5], [600, 400, 3], [1200, 500, 1.5]]){
      const result = scatterDensityModel.computeScatterDensityValuesFromGeometry(
        x.map(v => v / 100 * width + 23), y.map(v => v / 100 * height + 41),
        { width, height, offsetX: 23, offsetY: 41, cellSize }
      );
      direct.forEach((v, i) => {
        expect(Math.abs(result.values[i] / result.max - v / peak)).toBeLessThan(0.025);
      });
      // Separated clusters retain a low-density valley.
      expect(result.values[7] / result.max).toBeLessThan(0.4);
    }
  });

  test('invalid and distant off-plot points do not pile up at the edge', () => {
    const compute = scatterDensityModel.computeScatterDensityValuesFromGeometry;
    const size = { width: 300, height: 300 };
    const single = compute([0], [0], size);
    const result = compute([0, NaN, -1000], [0, 0, 0], size);
    expect(result.values[0]).toBe(single.values[0]);
    expect(Array.from(result.values).slice(1)).toEqual([0, 0]);
  });

  test('density colors transition smoothly across sampling-cell boundaries', () => {
    const clusterCount = 90;
    const cx = new Float64Array(clusterCount + 2);
    const cy = new Float64Array(clusterCount + 2).fill(100.5);
    for(let i = 0; i < clusterCount; i += 1){
      cx[i] = 16.5;
    }
    cx[clusterCount] = 14.999;
    cx[clusterCount + 1] = 15.001;

    const result = scatterDensityModel.computeScatterDensityValuesFromGeometry(cx, cy, {
      width: 300,
      height: 300
    });
    expect(result.values[clusterCount]).toBeCloseTo(result.values[clusterCount + 1], 1);
  });

  test('density is null when densityEnabled is false', async () => {
    const points = [{ x: 1, y: 1 }, { x: 2, y: 2 }];
    const msg = await send(ctx, '14', 'scatter-render', {
      points,
      xScale: { min: 0, max: 3 },
      yScale: { min: 0, max: 3 },
      plotW: 100,
      plotH: 100
    });
    expect(msg.result.density).toBeNull();
  });

  test('empty points produce empty geometry arrays', async () => {
    const msg = await send(ctx, '15', 'scatter-render', {
      points: [],
      xScale: { min: 0, max: 1 },
      yScale: { min: 0, max: 1 },
      plotW: 100,
      plotH: 100
    });
    expect(msg.ok).toBe(true);
    expect(msg.result.geometry.cx).toHaveLength(0);
  });
});
