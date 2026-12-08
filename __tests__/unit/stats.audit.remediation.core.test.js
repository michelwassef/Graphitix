function expectClose(actual, expected, tolerance = 1e-8) {
  expect(Number.isFinite(actual)).toBe(true);
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance * Math.max(1, Math.abs(expected)));
}

describe('Statistical audit remediation — shared engines', () => {
  let regressionTools;
  let stats;
  let boxStatsModel;

  beforeAll(() => {
    jest.resetModules();
    const jStatModule = require('jstat');
    const jStat = jStatModule?.jStat || jStatModule;
    global.Shared = {};
    global.jStat = jStat;
    if (typeof window !== 'undefined') {
      window.Shared = global.Shared;
      window.jStat = jStat;
    }
    require('../../js/shared/stats.js');
    require('../../js/shared/regression.js');
    boxStatsModel = require('../../js/shared/boxStatsModel.js');
    regressionTools = global.Shared.regressionTools;
    stats = global.Shared.stats;
  });

  afterAll(() => {
    delete global.Shared;
    delete global.jStat;
  });

  test('admits explicit fixed 4PL values but rejects unsupported logistic and linear constraints', () => {
    const points = Array.from({length:27}, (_,i) => {
      const x = -3 + i * 0.25;
      return {x,y:2+8/(1+Math.pow(10,(0.2-x)*1.3))+0.02*Math.sin(i)};
    });
    const spec = {parameters:{Bottom:{value:0,fixed:true}}};
    for(const mode of ['logistic','linear']){
      expect(regressionTools.validateFitSpec(mode,spec).ok).toBe(false);
      expect(regressionTools.fitRegression(points,{mode,preferDoseResponse:true,fitSpec:spec})).toBeNull();
    }
    expect(regressionTools.fitRegression(points,{mode:'doseResponse4pl'}).coefficients).toHaveLength(4);
    expect(regressionTools.fitRegression(points,{mode:'doseResponse4pl',fitSpec:spec}).coefficients[0]).toBe(0);
    expect(regressionTools.fitRegression(points,{mode:'doseResponse5pl',fitSpec:spec}).coefficients[0]).toBe(0);
    expect(regressionTools.validateFitSpec('doseResponse4pl',{initialValues:{Bottom:0}}).ok).toBe(false);
    expect(regressionTools.validateFitSpec('doseResponse4pl',{initialValues:[0,10,0.2,1.3]}).ok).toBe(true);
    expect(regressionTools.validateFitSpec('doseResponse4pl',{globalFit:{enabled:true,sharedParameters:['Bottom']}}).ok).toBe(false);
  });

  test('bounded nonlinear admission rejects unknown, malformed and impossible constraints', () => {
    const points=Array.from({length:15},(_,i)=>({x:i/3,y:2+8*Math.exp(-0.7*i/3)}));
    for(const fitSpec of [
      {parameters:{Typo:{value:0.7,fixed:true}}},
      {parameters:{K:{fixed:'true',value:0.7}}},
      {initialValues:{Missing:1}},
      {parameters:{K:{fixed:true,value:-1}}},
      {parameters:{K:{fixed:true,value:0.7,lower:1}}},
      {bounds:{lower:[null,null,2],upper:[null,null,1]}}
    ]){
      expect(regressionTools.fitRegression(points,{mode:'onePhaseDecay',fitSpec})).toBeNull();
    }
    expect(regressionTools.validateFitSpec('onePhaseDecay',{parameters:{Typo:{value:1}}}).ok).toBe(false);
    expect(regressionTools.validateFitSpec('doseResponse5pl',{parameters:{Typo:{value:1}}}).ok).toBe(false);
    const result=regressionTools.fitRegression(points,{mode:'onePhaseDecay',fitSpec:{
      bounds:{lower:[null,null,0.3],upper:[null,null,1.2]},
      parameters:{K:{fixed:true,value:0.7}}
    }});
    expect(result.summary.parameters.K).toBe(0.7);
    expect(result.metrics.parameterCount).toBe(2);
  });

  test('constrained 5PL reports four estimated parameters, including persisted metadata', () => {
    const points = Array.from({length:27}, (_,i) => {
      const x = -3 + i * 0.25;
      return {x,y:2+8/Math.pow(1+Math.pow(10,(0.2-x)*1.3),1.4)+0.02*Math.sin(i)};
    });
    const model = regressionTools.fitRegression(points, {
      mode:'doseResponse5pl',method:'ols',
      fitSpec:{parameters:{LogLocation:{value:0.2,fixed:true}}}
    });
    expect(model.coefficients).toHaveLength(5);
    expect(model.metrics.parameterCount).toBe(4);
    expect(model.metrics.residualDf).toBe(23);
    expect(model.intervals.degreesOfFreedom).toBe(23);
    expect(model.freeParameterNames).toEqual(['Bottom','Top','HillSlope','Asymmetry']);
    const restored = JSON.parse(JSON.stringify(regressionTools.createSummary(model)));
    expect(restored.metrics.parameterCount).toBe(4);
    expect(restored.metrics.residualDf).toBe(23);
    expect(restored.freeParameterNames).toEqual(model.freeParameterNames);
  });

  test('grouped constrained nonlinear fits count estimated shared parameters once and never refit fixed ones', () => {
    const groups = [8,12].map((span,index)=>({
      label:'Series '+index,
      points:Array.from({length:15},(_,i)=>({x:i*0.25,y:2+span*Math.exp(-0.7*i*0.25)+0.015*Math.sin(i+index)}))
    }));
    const result = regressionTools.fitGroupedRegression(groups,{
      mode:'onePhaseDecay',method:'ols',
      fitSpec:{parameters:{Plateau:{value:2,fixed:true}},
        globalFit:{enabled:true,sharedParameters:['K','Plateau'],maxIterations:80}}
    });
    expect(result.separate.parameterCount).toBe(4);
    expect(result.separate.df).toBe(26);
    expect(result.commonCurve.parameterCount).toBe(2);
    expect(result.commonCurve.df).toBe(28);
    expect(result.sharedFit.sharedParameters).toEqual(['K']);
    for(const {model} of result.sharedFit.series){
      expect(model.residualContract.normalQQ).toBe(false);
      expect(model.diagnostics.lackOfFit).toBeNull();
      expect(model.diagnostics.jarqueBeraP).toBeNaN();
    }
    expect(result.sharedFit.parameterCount).toBe(3);
    expect(result.sharedFit.df).toBe(27);
    expect(result.sharedFit.series.map(entry=>entry.model.metrics.parameterCount)).toEqual([1,1]);
    expect(result.sharedFit.series.map(entry=>entry.model.summary.parameters.Plateau)).toEqual([2,2]);
    for (const entry of [result.separate,result.commonCurve,result.sharedFit]) {
      const k=entry.parameterCount+1, n=30;
      const base=n*(Math.log(2*Math.PI)+1+Math.log(entry.sse/n));
      expect(entry.infoCriteria.likelihood.parameterCount).toBe(k);
      expectClose(entry.infoCriteria.aic,base+2*k);
      expectClose(entry.infoCriteria.aicc,base+2*k+2*k*(k+1)/(n-k-1));
      expectClose(entry.infoCriteria.bic,base+k*Math.log(n));
    }
    expect(result.sharedFit.versusSeparate).toMatchObject({df1:1,df2:26});
  });

  test('all-fixed nonlinear fits have zero estimated parameters', () => {
    const points=Array.from({length:12},(_,i)=>({x:i/3,y:2+8*Math.exp(-0.7*i/3)+0.01*Math.sin(i)}));
    const model=regressionTools.fitRegression(points,{mode:'onePhaseDecay',fitSpec:{
      parameters:{Y0:{value:10,fixed:true},Plateau:{value:2,fixed:true},K:{value:0.7,fixed:true}}
    }});
    expect(model.metrics.parameterCount).toBe(0);
    expect(model.metrics.residualDf).toBe(12);
    expect(model.freeParameterNames).toEqual([]);
    expect(model.metrics.inferenceAvailable).toBe(false);
    expect(regressionTools.resolveModelParameterCount(model)).toBe(0);
  });

  test('ARIMA reconstructs levels for d=0 and recursively integrates d=2', () => {
    const nearLinear = Array.from({ length: 30 }, (_, index) => ({
      x: index,
      y: 5 + (0.7 * index) + (0.02 * Math.sin(index))
    }));
    const levelModel = regressionTools.fitRegression(nearLinear, {
      mode: 'arima',
      forecast: { autoTune: false, p: 1, d: 0, horizon: 4, maxP: 5, maxD: 2 }
    });
    expect(levelModel.metrics.r2).toBeGreaterThan(0.99);
    expect(levelModel.forecast.points[0].y).toBeGreaterThan(24);
    expect(levelModel.forecast.points[0].y).toBeLessThan(28);

    const quadratic = Array.from({ length: 20 }, (_, index) => ({ x: index, y: index * index }));
    const integratedModel = regressionTools.fitRegression(quadratic, {
      mode: 'arima',
      forecast: { autoTune: false, p: 0, d: 2, horizon: 3, maxP: 5, maxD: 2 }
    });
    expect(integratedModel.forecast.points.map(point => point.y)).toEqual([400, 441, 484]);
  });

  test('integrated ARIMA prediction uncertainty accumulates with horizon', () => {
    const points = Array.from({ length: 30 }, (_, index) => ({
      x: index,
      y: index * index + (0.05 * Math.sin(index * 1.7))
    }));
    const model = regressionTools.fitRegression(points, {
      mode: 'arima',
      forecast: { autoTune: false, p: 0, d: 2, horizon: 5, maxP: 5, maxD: 2 }
    });
    const standardErrors = model.forecast.points.map(point => point.stdErr);
    standardErrors.slice(1).forEach((value, index) => {
      expect(value).toBeGreaterThan(standardErrors[index]);
    });
  });

  test('pivoted QR polynomial fitting remains stable for large-offset x values', () => {
    const points = Array.from({ length: 30 }, (_, index) => {
      const x = 1_000_000 + index;
      const centered = x - 1_000_000;
      return { x, y: 2 - (3 * centered) + (0.5 * centered ** 2) - (0.01 * centered ** 3) };
    });
    const model = regressionTools.fitRegression(points, { mode: 'cubic' });
    expect(model.metrics.r2).toBeGreaterThan(0.999999999999);
    expect(model.metrics.sse).toBeLessThan(1e-12);
    points.forEach(point => expectClose(model.predict(point.x), point.y, 1e-10));
    expect(model.summary.numericalBasis?.kind).toBe('centered-scaled-polynomial');
    expect((model.warnings || []).join(' ')).not.toMatch(/numerically unstable/i);
  });

  test.each(['ols', 'wls', 'huber'])('nonlinear %s reports only validated parameter uncertainty', method => {
    const points = Array.from({ length: 41 }, (_, index) => {
      const x = -4 + (index * 0.2);
      return { x, y: 1 + (5 * Math.exp(-0.5 * ((x - 0.5) / 1.2) ** 2)) + (0.05 * Math.sin(index)) };
    });
    const model = regressionTools.fitRegression(points, { mode: 'gaussian', method, confidenceLevel: 95 });
    expect(model.metrics.converged).toBe(true);
    expect(model.metrics.inferenceAvailable).toBe(method==='ols');
    expect(model.diagnostics.inferenceAvailable).toBe(method==='ols');
    expect(model.coefficients).toHaveLength(4);
    expect(model.coefficients.every(Number.isFinite)).toBe(true);
    if(method==='ols'){
      expect(model.coefficientStats).toHaveLength(4);
      expect(model.coefficientCovariance).toHaveLength(4);
      model.coefficientCovariance.flat().forEach(value=>expect(Number.isFinite(value)).toBe(true));
    }else{
      expect(model.coefficientCovariance).toBeNull();
      expect(model.intervals).toBeNull();
      expect(model.coefficientStats).toEqual([]);
      expect(model.diagnostics.inferenceReason).toMatch(/not validated/);
    }
  });

  test('complete logistic separation is diagnostic-only and suppresses ordinary MLE reporting', () => {
    const separated = [
      { x: -3, y: 0 }, { x: -2, y: 0 }, { x: -1, y: 0 },
      { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }
    ];
    const model = regressionTools.fitRegression(separated, { mode: 'logistic' });
    expect(model.available).toBe(false);
    expect(model.diagnosticOnly).toBe(true);
    expect(model.metrics.inferenceAvailable).toBe(false);
    expect(model.coefficientStats).toEqual([]);
    expect(model.coefficientCovariance).toBeNull();
    expect(model.intervals).toBeNull();
    expect(model.summary.primaryParameter.value).toBeNaN();
    expect(model.metrics.r2).toBeNaN();
    expect(model.metrics.aic).toBeNaN();
    expect(Number.isFinite(model.diagnosticMetrics.r2)).toBe(true);
    expect(model.diagnosticMetrics.aic).toBeNaN();
    expect(model.diagnosticMetrics.likelihood.available).toBe(false);
    expect(model.diagnosticCoefficients.every(Number.isFinite)).toBe(true);
  });

  test('through-origin R² keeps its uncentered definition through serialization', () => {
    const model = regressionTools.fitRegression([
      { x: 1, y: 1 }, { x: 2, y: 2.2 }, { x: 3, y: 2.8 }, { x: 4, y: 4.1 }
    ], { mode: 'linearThroughOrigin' });
    const summary = regressionTools.createSummary(model);
    expect(model.metrics.r2Kind).toBe('uncentered');
    expect(summary.metrics.r2Kind).toBe('uncentered');
    expect(summary.summary.r2Kind).toBe('uncentered');
  });

  test('hypergeometric inputs are validated and extreme tails retain log probability', () => {
    const missingInput = stats.computeHypergeometricRightTailDetails({
      populationSize: 10,
      successPopulation: 3,
      draws: 4,
      observedSuccesses: null
    });
    expect(missingInput.valid).toBe(false);
    expect(missingInput.pValue).toBeNaN();

    const invalid = stats.computeHypergeometricRightTailDetails({
      populationSize: 10,
      successPopulation: 3,
      draws: 4,
      observedSuccesses: 4
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.pValue).toBeNaN();

    const extreme = stats.computeHypergeometricRightTailDetails({
      populationSize: 1_000_000,
      successPopulation: 10_000,
      draws: 10_000,
      observedSuccesses: 2_000
    });
    expect(extreme.valid).toBe(true);
    expect(Number.isFinite(extreme.logPValue)).toBe(true);
    expect(extreme.logPValue).toBeLessThan(0);
    if (extreme.underflow) expect(extreme.pValue).toBe(0);

    const centralLower = stats.computeHypergeometricRightTailDetails({
      populationSize: 10_000,
      successPopulation: 5_000,
      draws: 5_000,
      observedSuccesses: 2_490
    });
    const centralUpper = stats.computeHypergeometricRightTailDetails({
      populationSize: 10_000,
      successPopulation: 5_000,
      draws: 5_000,
      observedSuccesses: 2_510
    });
    expectClose(centralLower.pValue, 0.6627562192919202, 1e-9);
    expectClose(centralUpper.pValue, 0.35197371405638456, 1e-9);
  });

  test('Holm adjustment is stable in log probability space', () => {
    const adjusted = stats.adjustHolmLogPValues([Math.log(0.001), Math.log(0.01), Math.log(0.04)]);
    expectClose(Math.exp(adjusted[0]), 0.003, 1e-12);
    expectClose(Math.exp(adjusted[1]), 0.02, 1e-12);
    expectClose(Math.exp(adjusted[2]), 0.04, 1e-12);
  });

  test('constant samples are unassessable by Shapiro-Wilk', () => {
    const result = boxStatsModel.computeShapiroWilk([4, 4, 4, 4, 4]);
    expect(result.available).toBe(false);
    expect(result.degenerate).toBe(true);
    expect(result.passed).toBeNull();
    expect(result.pValue).toBeNaN();
  });

  test('Holt-Winters auto-tuning reports SSE tuning rather than formal AIC/BIC', () => {
    const points = Array.from({ length: 32 }, (_, index) => ({
      x: index,
      y: 20 + (0.25 * index) + [2, -1, 1, -2][index % 4]
    }));
    const model = regressionTools.fitRegression(points, {
      mode: 'holtWinters',
      forecast: { horizon: 4, seasonLength: 4, autoTune: true }
    });
    expect(model.metrics.selectionCriterion).toBe('one-step-sse');
    expect(Number.isFinite(model.metrics.selectionScore)).toBe(true);
    expect(model.metrics.aic).toBeNaN();
    expect(model.metrics.bic).toBeNaN();
    expect(model.warnings.join(' ')).toMatch(/one-step-ahead SSE/i);
  });
  test('linear methods reproduce independent statsmodels WLS and Huber estimates', () => {
    const points=[2.4,3.8,6.1,7.6,10.5,11.8,14.4,50].map((y,i)=>({x:i+1,y}));
    // statsmodels WLS (inverse variance weights) and RLM(HuberT, MAD).
    const references={
      ols:[-8.43571428571428,4.835714285714284,8.230497976354494,1.629881469752379],
      wls_x:[-3.2781764457577003,3.6895947657239327,4.240913126695837,1.1652562433964397],
      wls_x2:[-1.1177778370821687,2.9556379169730036,2.0241424896912297,0.8844547448947531],
      wls_y:[-1.3375000668528105,2.690758362501487],
      wls_y2:[0.14657583057568135,2.042155387120549],
      huber:[-0.29496111983522255,2.122129897087932]
    };
    for(const [method,ref] of Object.entries(references)){
      const model=regressionTools.fitRegression(points,{mode:'linear',method});
      expect(model.fitMethod).toBe(method);
      model.coefficients.forEach((value,i)=>expectClose(value,ref[i],1e-7));
      if(ref.length===4) model.coefficientStats.forEach((row,i)=>expectClose(row.standardError,ref[i+2],1e-8));
      else expect(model.metrics.inferenceAvailable).toBe(false);
    }
    expect(regressionTools.fitRegression([{x:0,y:1},...points],{mode:'linear',method:'wls_x'})).toBeNull();
  });

  test('scaled correlation preserves nonzero near-perfect tails and complete pairs', () => {
    const x=[1,2,3,4,5,6,7,8],y=[1,2,3,4,5,6,7,8.00001];
    const ref=8.376467701501333e-37; // SciPy pearsonr
    const result=stats.pearsonAssociation(x,y);
    expect(result.p).toBeGreaterThan(0);
    expect(Math.abs(result.p/ref-1)).toBeLessThan(.003);
    const scaled=stats.pearsonAssociation(x.map(v=>v*1e-160),y.map(v=>v*1e160));
    expect(Math.abs(scaled.p/result.p-1)).toBeLessThan(1e-7);
    expect(stats.pearsonAssociation([1,2,3],[2,4,6]).p).toBe(0);
    expect(stats.pearsonAssociation([1,1,1],[2,4,6]).p).toBeNaN();
    expect(stats.pearsonAssociation([1,2,3,null,' ',true],[2,4,6,7,8,9]).n).toBe(3);
    expect(stats.computeAssociation('none',x,y).p).toBeNaN();
  });

  test('prediction basis round trips exactly for conditioned fits and LOWESS', () => {
    const points=[2,4,7,9,13,16,19,25].map((y,i)=>({x:1e12+i,y}));
    for(const mode of ['linear','linearThroughOrigin','quadratic','cubic','deming','orthogonal','lowess']){
      const fit=regressionTools.fitRegression(points,{mode});
      expect(fit).not.toBeNull();
      const serialized=JSON.parse(JSON.stringify(regressionTools.createSummary(fit)));
      expect(serialized.predictionBasis).toBeDefined();
      for(const x of [1e12,1e12+2.25,1e12+7]){
        expect(regressionTools.predictFromBasis(serialized.predictionBasis,x)).toBe(fit.predict(x));
      }
    }
    expect(regressionTools.validateFitSpec('deming',{initialValues:{errorRatio:2}}).value.errorRatio).toBe(2);
    expect(regressionTools.validateFitSpec('lowess',{parameters:{span:.5}}).value.span).toBe(.5);
    expect(regressionTools.validateFitSpec('deming',{errorRatio:1,parameters:{errorRatio:2}}).ok).toBe(false);
    expect(regressionTools.validateFitSpec('deming',{parameters:{Slope:1}}).ok).toBe(false);
  });


  test('likelihood parameter counting changes an AICc ranking and excludes undersized candidates',()=>{
    const old=(rss,k)=>8*Math.log(rss/8)+2*k+2*k*(k+1)/(8-k-1);
    const rss1=1,rss2=Math.exp(-7/8);
    expect(old(rss2,3)).toBeLessThan(old(rss1,2));
    const a=regressionTools.computeInformationCriteria(rss1,8,2);
    const b=regressionTools.computeInformationCriteria(rss2,8,3);
    expect(a.aicc).toBeLessThan(b.aicc);
    expect(stats.preferredAicc([['simpler',a.aicc],['larger',b.aicc]]).bestLabels).toEqual(['simpler']);
    const small=regressionTools.computeInformationCriteria(1,4,2);
    expect(small.aicc).toBeNaN();
    expect(small.likelihood.aiccAvailable).toBe(false);
    expect(stats.preferredAicc([['one',a.aicc],['unavailable',small.aicc]])).toBeNull();
    expect(stats.preferredAicc([['A',a.aicc],['B',a.aicc]]).bestLabels).toEqual(['A','B']);
    const bernoulli=stats.informationCriteria({family:'bernoulli',sampleSize:8,meanParameterCount:2,
      nuisanceParameterCount:0,logLikelihood:-3,aiccSupported:false});
    expect(bernoulli.aic).toBe(10);
    expect(bernoulli.likelihood.parameterCount).toBe(2);
    expect(bernoulli.aicc).toBeNaN();
  });

  test('grouped exponential likelihood is calibrated against an independent statsmodels log-Y design',()=>{
    const groups=[[0,2.1,3.9,7.5,10.8,22.4],[2.1,3.9,7.6,11.3,18.6,34.5]]
      .map((ys,i)=>({label:'group '+i,points:ys.map((y,j)=>({x:j+1,y}))}));
    const original=JSON.stringify(groups);
    const fit=regressionTools.fitGroupedRegression(groups,{mode:'exponential',method:'ols',fitSpec:{range:{minX:2,maxX:6}}});
    // statsmodels OLS on log Y, common or group-specific design, minus sum(log Y)
    // for the original-scale density; one common estimated error variance.
    for(const [model,k,rss,ll,aicc] of [
      [fit.commonCurve,3,0.7680478462013834,-23.241416069209414,56.48283213841883],
      [fit.separate,5,0.0418980118844079,-8.698347798181235,42.39669559636247]
    ]){
      expect(model.infoCriteria.likelihood).toMatchObject({family:'lognormal-regression',
        sampleSize:10,parameterCount:k,nuisanceParameterCount:1,residualScale:'log Y'});
      expectClose(model.sse,rss,1e-10);
      expectClose(model.infoCriteria.likelihood.logLikelihood,ll,1e-10);
      expectClose(model.infoCriteria.aicc,aicc,1e-10);
    }
    expect(JSON.stringify(groups)).toBe(original);
    expect(regressionTools.fitGroupedRegression(groups,{mode:'exponential',method:'huber'})).toBeNull();
  });

  test.each([[1,2,3],[-1,2,3,4,5],[2,2,2,2,2],[null,'',true,1,2,3]].map(values=>[values]))(
    'does not select a distribution from unavailable likelihoods: %j', (values)=>{
      const result=stats.compareNormalLognormal(values);
      expect(result.available).toBe(false);
      expect(result.preferred).toBeNull();
      expect(result.deltaAicc).toBeNaN();
    });


  test('a perfect individual mean fit can participate in an estimable pooled variance',()=>{
    const groups=[[1,1,1,1,1],[1,2,4,3,7]].map((ys,i)=>({
      label:'group '+i,points:ys.map((y,j)=>({x:j+1,y}))}));
    const single=regressionTools.fitRegression(groups[0].points,{mode:'linear'});
    expect(single.metrics.sse).toBe(0);
    expect(single.metrics.aicc).toBeNaN();
    expect(single.metrics.likelihood).toMatchObject({available:false,meanFitAvailable:true});
    const fit=regressionTools.fitGroupedRegression(groups,{mode:'linear',method:'ols'});
    expect(fit.separate.infoCriteria.likelihood).toMatchObject({available:true,sampleSize:10,parameterCount:5});
    expect(fit.separate.sse).toBeGreaterThan(0);
    expect(Number.isFinite(fit.separate.infoCriteria.aicc)).toBe(true);
    const allPerfect=regressionTools.fitGroupedRegression([groups[0],groups[0]],{mode:'linear',method:'ols'});
    expect(allPerfect.separate.infoCriteria.aicc).toBeNaN();
    expect(allPerfect.separate.infoCriteria.likelihood.available).toBe(false);
  });

  test('non-Gaussian fits never expose ordinary Gaussian tests',()=>{
    const points=[0,1,0,1,0,0,1,1,0,1,1,0].map((y,i)=>({x:Math.floor(i/2),y}));
    const model=regressionTools.fitRegression(points,{mode:'logistic'});
    expect(model.residualContract.family).toBe('bernoulli');
    expect(model.residualContract.normalQQ).toBe(false);
    expect(model.diagnostics.jarqueBeraP).toBeNaN();
    for(const key of ['runsTest','lackOfFit','heteroscedasticity','reset','influence']) expect(model.diagnostics[key]).toBeNull();
    expect(regressionTools.projectResidualObservation(model,points[0]).residual).toBeCloseTo(points[0].y-model.predict(points[0].x),12);
  });

});
