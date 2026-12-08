const fs = require('fs');
const path = require('path');

function createJStatStub(){
  const mean = arr => {
    const clean = (arr || []).map(Number).filter(Number.isFinite);
    if(!clean.length) return 0;
    return clean.reduce((sum,val)=>sum+val,0)/clean.length;
  };
  const variance = (arr, sample = true) => {
    const clean = (arr || []).map(Number).filter(Number.isFinite);
    if(clean.length <= 1) return 0;
    const m = mean(clean);
    const denom = sample ? (clean.length - 1) : clean.length;
    return clean.reduce((sum,val)=>sum+Math.pow(val - m,2),0)/Math.max(denom,1);
  };
  const transpose = (matrix = []) => matrix[0].map((_, colIdx) => matrix.map(row => row[colIdx] ?? 0));
  const multiply = (a = [], b = []) => {
    const rows = a.length;
    const cols = b[0]?.length || 0;
    const shared = b.length;
    const result = Array.from({ length: rows }, () => Array(cols).fill(0));
    for(let i=0;i<rows;i++){
      for(let k=0;k<shared;k++){
        const aVal = a[i]?.[k] ?? 0;
        if(!aVal) continue;
        for(let j=0;j<cols;j++){
          result[i][j] += aVal * (b[k]?.[j] ?? 0);
        }
      }
    }
    return result;
  };
  const invert = (matrix = []) => {
    const n = matrix.length;
    const aug = matrix.map((row,i) => {
      const identityRow = Array.from({ length: n }, (_, j) => (i === j ? 1 : 0));
      return [...row.map(val => Number(val) || 0), ...identityRow];
    });
    for(let i=0;i<n;i++){
      let pivot = aug[i][i];
      if(!pivot){
        for(let r=i+1;r<n;r++){
          if(aug[r][i]){
            const temp = aug[i];
            aug[i] = aug[r];
            aug[r] = temp;
            pivot = aug[i][i];
            break;
          }
        }
      }
      if(!pivot) return null;
      const scale = pivot;
      for(let c=0;c<2*n;c++){
        aug[i][c] = aug[i][c] / scale;
      }
      for(let r=0;r<n;r++){
        if(r === i) continue;
        const factor = aug[r][i];
        if(!factor) continue;
        for(let c=0;c<2*n;c++){
          aug[r][c] -= factor * aug[i][c];
        }
      }
    }
    return aug.map(row => row.slice(n));
  };
  const corrcoeff = (x = [], y = []) => {
    const mx = mean(x);
    const my = mean(y);
    let num = 0;
    let dx2 = 0;
    let dy2 = 0;
    for(let i=0;i<x.length;i++){
      const xv = Number(x[i]);
      const yv = Number(y[i]);
      if(!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
      const dx = xv - mx;
      const dy = yv - my;
      num += dx * dy;
      dx2 += dx * dx;
      dy2 += dy * dy;
    }
    const denom = Math.sqrt(dx2 * dy2);
    return denom === 0 ? 0 : num / denom;
  };
  const rank = arr => {
    const pairs = arr.map((value,index)=>({ value:Number(value), index })).sort((a,b)=>a.value-b.value);
    const ranks = new Array(arr.length).fill(0);
    let i=0;
    while(i<pairs.length){
      let j=i;
      while(j<pairs.length && pairs[j].value === pairs[i].value){ j++; }
      const rankValue = (i + j + 1) / 2;
      for(let k=i;k<j;k++){ ranks[pairs[k].index] = rankValue; }
      i=j;
    }
    return ranks;
  };
  return {
    mean,
    variance,
    transpose,
    multiply,
    inv: invert,
    pinv: invert,
    corrcoeff,
    spearmancoeff: (x,y) => corrcoeff(rank(x), rank(y)),
    studentt: {
      cdf: () => 0.5,
      inv: () => 2
    },
    chisquare: {
      cdf: () => 0.5
    },
    normal: {
      inv: () => 1.96
    }
  };
}

describe('Forecast regression tools', () => {
  let regressionTools;
  let dataset;

  beforeAll(() => {
    jest.resetModules();
    const fixturePath = path.resolve(__dirname, '../fixtures/line.forecast.dataset.json');
    dataset = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    global.Shared = {};
    global.jStat = createJStatStub();
    require('../../js/shared/regression.js');
    regressionTools = global.Shared.regressionTools;
    expect(regressionTools).toBeTruthy();
  });

  afterAll(() => {
    delete global.Shared;
    delete global.jStat;
  });

  test('Differenced autoregression retains its persisted identifier and reports AR orders', () => {
    const points = dataset.arimaSeries.map(pt => ({ x: pt.x, y: pt.y }));
    const model = regressionTools.fitRegression(points, {
      mode: 'arima',
      alpha: 0.05,
      forecast: {
        horizon: 4,
        autoTune: true,
        maxP: 3,
        maxD: 1,
        criterion: 'bic'
      }
    });
    expect(model).toBeTruthy();
    expect(model.mode).toBe('arima');
    expect(regressionTools.getModelInfo(model.mode).label).toBe('Differenced autoregression AR(p)');
    expect(model.warnings.join(' ')).toMatch(/Auto-selected conditional AR order \(p\) = \d+, differencing \(d\) = \d+/);
    expect(model.warnings.join(' ')).not.toMatch(/ARIMA order/);
    expect(model.forecast).toBeTruthy();
    expect(Array.isArray(model.forecast.points)).toBe(true);
    expect(model.forecast.points.length).toBe(4);
    expect(model.metrics).toEqual(expect.objectContaining({ horizon: expect.any(Number) }));
    expect(model.metrics.likelihood.holdBack).toBe(4);
    expect(model.metrics.likelihood.sampleSize).toBe(points.length-4);
    expect(model.metrics.selectionScore).toBeCloseTo(model.metrics.bic,9);
    expect(model.summary.parameters).toEqual(expect.objectContaining({ 'AR order (p)': expect.any(Number) }));
    const firstForecast = model.forecast.points[0];
    expect(firstForecast).toEqual(expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }));
  });

  test('Holt-Winters forecast exposes seasonal structure', () => {
    const points = dataset.holtWintersSeries.map(pt => ({ x: pt.x, y: pt.y }));
    const model = regressionTools.fitRegression(points, {
      mode: 'holtWinters',
      alpha: 0.05,
      forecast: {
        horizon: 4,
        seasonLength: 4,
        autoTune: false,
        level: 0.4,
        trend: 0.2,
        seasonal: 0.3
      }
    });
    expect(model).toBeTruthy();
    expect(model.mode).toBe('holtWinters');
    expect(model.forecast).toBeTruthy();
    expect(Array.isArray(model.forecast.points)).toBe(true);
    expect(model.forecast.points.length).toBe(4);
    expect(model.summary.parameters).toEqual(expect.objectContaining({ 'Season length': expect.any(Number) }));
    expect(model.summary.parameters).toEqual(expect.objectContaining({ 'Seasonal 1': expect.any(Number) }));
    expect(model.metrics).toEqual(expect.objectContaining({ mae: expect.any(Number) }));
  });
  test.each(['arima','holtWinters'])('%s rejects duplicates, gaps and insufficient data without another estimator', mode => {
    const duplicate = [2,4,5,7,8,10,10,14,15,18,18,20].map((y,i)=>({x:1+Math.floor(i/2),y}));
    const regular = duplicate.filter((_,i)=>i%2===0);
    const cases = [
      [duplicate,/repeated X values/],
      [regular.filter(p=>p.x!==3),/regularly spaced/],
      [regular.slice(0,3),/at least four/]
    ];
    for(const [points,message] of cases){
      const model=regressionTools.fitRegression(points,{mode,forecast:{seasonLength:2,horizon:2}});
      expect(model).toMatchObject({ok:false,mode,failureReason:expect.stringMatching(message),coefficients:[]});
      expect(model.predict).toBeUndefined();
      expect(model.forecast).toBeUndefined();
      expect(regressionTools.sampleCurve(model)).toEqual([]);
      expect(regressionTools.createSummary(model)).toMatchObject({ok:false,failureReason:model.failureReason,forecast:null});
    }
    const model=regressionTools.fitRegression(regular.slice().reverse(),{mode,forecast:{seasonLength:2,horizon:2}});
    expect(model.forecast.points.map(p=>p.x)).toEqual([7,8]);
    expect(model.forecast.step).toBe(1);
    expect(regular.map(p=>p.x)).toEqual([1,2,3,4,5,6]);
    expect(regressionTools.resultContractVersion(mode)).toBe(mode==='arima'?'conditional-ar-common-holdback-v2':'forecast-time-axis-admission-v2');
    const range=regressionTools.fitRegression(regular,{mode,fitSpec:{range:{minX:100,maxX:101}}});
    expect(range).toMatchObject({ok:false,metrics:{sampleSize:0}});
  });

  test('failed autoregressive solver never silently substitutes a linear fit', () => {
    const points=[1,2,3,4].map(x=>({x,y:x*x}));
    const model=regressionTools.fitRegression(points,{mode:'arima',forecast:{p:5,d:2}});
    expect(model).toMatchObject({ok:false,mode:'arima',failureReason:expect.stringMatching(/could not be estimated/),coefficients:[]});
    expect(model.predict).toBeUndefined();
  });

  test('regularity tolerates floating-point representation but rejects missing steps at large offsets', () => {
    const points=xs=>xs.map((x,i)=>({x,y:i}));
    expect(regressionTools.inspectForecastTimeAxis(points([0,0.1,0.2,0.3])).ok).toBe(true);
    expect(regressionTools.inspectForecastTimeAxis(points([0,1e-8,2e-8,3e-8])).ok).toBe(true);
    expect(regressionTools.inspectForecastTimeAxis(points([1e15,1e15+1,1e15+3,1e15+4])).ok).toBe(false);
    expect(regressionTools.inspectForecastTimeAxis(points([0,1,1,2])).ok).toBe(false);
    expect(regressionTools.inspectForecastTimeAxis([{x:0,y:1},{x:1,y:NaN},{x:2,y:1}]).ok).toBe(false);
  });

  test('Holt-Winters does not shorten a requested seasonal period to fit the sample', () => {
    const points = [1,2,3,4,5,6].map(x => ({x,y:x*x}));
    const model = regressionTools.fitRegression(points, {mode:'holtWinters',forecast:{seasonLength:4}});
    expect(model).toMatchObject({ok:false,mode:'holtWinters',failureReason:expect.stringMatching(/two complete cycles/),coefficients:[]});
    expect(model.forecast).toBeUndefined();
  });

  test.each([['arima',2,{autoTune:false,p:1,d:1,maxP:2,maxD:2}],['holtWinters',4,{autoTune:false,seasonLength:4,level:0.4,trend:0.2,seasonal:0.3}]])('%s residuals include only scored in-sample predictions',(mode,warmup,options)=>{
    const points=[3,5,4,9,7,10,8,13,12,15,14,18].map((y,i)=>({x:i+1,y}));
    const model=regressionTools.fitRegression(points,{mode,forecast:{...options,horizon:2}});
    expect(model.residualContract.sampleSize).toBe(points.length-warmup);
    expect(model.residualContract.normalQQ).toBe(false);
    expect(model.diagnostics.jarqueBeraP).toBeNaN();
    const restored=JSON.parse(JSON.stringify(regressionTools.createSummary(model)));
    const rows=points.map(point=>regressionTools.projectResidualObservation(restored,point));
    expect(rows.slice(0,warmup)).toEqual(Array(warmup).fill(null));
    expect(rows.slice(warmup).every(Boolean)).toBe(true);
    expect(rows.filter(Boolean).reduce((sum,r)=>sum+r.residual*r.residual,0)).toBeCloseTo(model.metrics.sse,9);
    expect(regressionTools.projectResidualObservation(restored,{x:13,y:22})).toBeNull();
  });

});
