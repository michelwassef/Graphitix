'use strict';
const { runPythonOracle, indexOracleResults, pythonOracleTest } = require('../helpers/pythonOracle');
const { expectClose } = require('../../test-support/oracleComparison');
const testWithOracle = pythonOracleTest(test, '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=python-oracle-provisioning] Independent Python oracle unavailable.');
const offsets = [0, 1e8, 1e12];
const base = [1,2,3,4,5,6,7,9,13,16,19,30];
const relative = {abs: 0, rel: 1e-10};

beforeAll(() => {
  global.Shared = {};
  if(typeof window !== 'undefined') window.Shared = global.Shared;
  require('../../js/shared/numericMoments.js');
  require('../../js/shared/stats.js');
});

testWithOracle('Box and distribution moments and D\'Agostino agree with independent references over conditioning scales', () => {
  const box = require('../../js/shared/boxStatsModel.js');
  const cases = [];
  for(const offset of offsets){
    const values = [1,2,3].map(x => x + offset);
    for(const operation of ['sample_summary', 'distribution_fit']){
      cases.push({id: operation + offset, operation, payload: {values, distribution: 'normal'}});
    }
    cases.push({id: 'lognormal' + offset, operation: 'distribution_fit', payload: {values, distribution: 'lognormal'}});
    cases.push({id: 'normality' + offset, operation: 'dagostino_pearson', payload: {values: base.map(x => x + offset)}});
  }
  for(const scale of [1e-40, 1e40]){
    cases.push({id: 'scale' + scale, operation: 'sample_summary', payload: {values: [1,2,3].map(x => x * scale)}});
    cases.push({id: 'normalityscale' + scale, operation: 'dagostino_pearson', payload: {values: base.map(x => x * scale)}});
  }
  cases.push({id: 'constant', operation: 'dagostino_pearson', payload: {values: Array(12).fill(3)}});
  const references = indexOracleResults(runPythonOracle(cases));
  for(const c of cases){
    const ref = references.get(c.id);
    expect(ref.ok).toBe(true);
    if(c.operation === 'sample_summary'){
      const actual = box.computeTraceSummary(c.payload.values);
      expect(actual.count).toBe(ref.result.count);
      expectClose(actual.sd, ref.result.sd, c.id + '.sd', relative);
      expectClose(actual.variance, ref.result.variance, c.id + '.variance', relative);
    }else if(c.operation === 'distribution_fit'){
      const actual = global.Shared.stats.fitDistribution(c.payload.values, c.payload);
      expect(actual.valid).toBe(ref.result.valid);
      expectClose(actual.params.sigma, ref.result.params.sigma, c.id + '.sigma', relative);
    }else{
      const direct = box.computeDagostino(c.payload.values);
      const cached = box.computeDagostino(c.payload.values, box.computeTraceSummary(c.payload.values));
      for(const actual of [direct, cached]){
        expectClose(actual.statistic, ref.result.statistic, c.id + '.K2', relative);
        expectClose(actual.pValue, ref.result.pValue, c.id + '.p', relative);
      }
    }
  }
});

testWithOracle('LOWESS independent weighted least squares and translation invariance', () => {
  const model = require('../../js/shared/scatterLowessModel.js');
  const y = [3,1,7,5,4,9,6,12,8,11];
  const cases = [[0,1],[1e8,1],[1e12,1],[0,1e-12],[0,1e12],[0,1e-100]].map(([offset,scale]) => {
    const x = y.map((_, i) => i * scale + offset);
    return {id: offset + ':' + scale, operation: 'regression_lowess', payload: {x,y,span:.75,evalXs:x}};
  });
  const refs = indexOracleResults(runPythonOracle(cases));
  let baseline;
  for(const c of cases){
    const {x,y,span} = c.payload;
    const actual = model.fitScatterLowessRegression(x.map((v,i)=>({x:v,y:y[i]})), {fitSpec:{span}});
    const ref = refs.get(c.id);
    expect(ref.ok).toBe(true);
    const predictions = actual.curveSamples.map(p=>p.y);
    predictions.forEach((v,i)=>expectClose(v, ref.result.predictions[i], 'LOWESS ' + c.id + ' / ' + i, relative));
    if(baseline) predictions.forEach((v,i)=>expectClose(v,baseline[i],'LOWESS translation ' + i,relative));
    else baseline = predictions;
    expectClose(actual.metrics.sse,ref.result.metrics.sse,'LOWESS SSE ' + c.id,relative);
  }
});

test('mathematical witnesses reject the known cancellation and small-value faults', () => {
  const values = [100000001,100000002,100000003];
  const sum = values.reduce((a,b)=>a+b,0);
  const sumSquares = values.reduce((a,b)=>a+b*b,0);
  const faulty = Math.sqrt(Math.max(0,(sumSquares-sum*sum/values.length)/(values.length-1)));
  expect(()=>expectClose(faulty,1,'legacy cancellation',relative)).toThrow();
  expect(()=>expectClose(0,4e-12,'lost nonzero result',relative)).toThrow();
  const actual = global.Shared.numericMoments.collect(values);
  expect(global.Shared.numericMoments.variance(actual)).toBe(1);
});

test('exact symmetry has zero skewness statistic, independently of reference-library special cases', () => {
  const box = require('../../js/shared/boxStatsModel.js');
  const values = [-4,-3,-2,-1,1,2,3,4];
  const a = box.computeDagostino(values), b = box.computeDagostino(values.map(v=>v+1e8));
  expectClose(a.z1,0,'symmetry',{abs:1e-12,rel:0});
  expectClose(a.statistic,b.statistic,'symmetry translation',relative);
});


test('linear RESET matches independent statsmodels fixture under translations', () => {
  require('../../js/shared/regression.js');
  const y = [2,4,5,8,7,10,15,12,16,19,21,30];
  // statsmodels OLS + linear_reset(power=3, use_f=True), independent reference.
  for(const offset of offsets){
    const points = y.map((value,i)=>({x:i+offset,y:value+offset}));
    const result = global.Shared.regressionTools.computeLinearReset(points);
    expect(result).not.toBeNull();
    expectClose(result.fStatistic, 6.210071077661412, 'RESET F', relative);
    expectClose(result.pValue, 0.023557266957668303, 'RESET p', relative);
    expect([result.df1,result.df2]).toEqual([2,8]);
  }
});


testWithOracle('Bartlett and Shapiro-Wilk are independently validated across measurement scales', () => {
  const box = require('../../js/shared/boxStatsModel.js');
  const groups = [[1,2,3,4,5],[1,3,5,7,9],[2,4,6,8,10]];
  const cases = [];
  for(const [offset,scale] of [[0,1],[1e12,1],[0,1e-40],[0,1e40]]){
    const key = offset + ':' + scale;
    cases.push({id:'B'+key,operation:'box_bartlett',payload:{groups:groups.map(g=>g.map(v=>v*scale+offset)),labels:['A','B','C']}});
    cases.push({id:'S'+key,operation:'shapiro_wilk',payload:{values:base.map(v=>v*scale+offset)}});
  }
  cases.push({id:'zero-all',operation:'box_bartlett',payload:{groups:[[1,1,1],[2,2,2]]}});
  cases.push({id:'zero-mixed',operation:'box_bartlett',payload:{groups:[[1,1,1],[2,3,4]]}});
  const refs = indexOracleResults(runPythonOracle(cases));
  for(const c of cases){
    const ref=refs.get(c.id);
    expect(ref.ok).toBe(true);
    const actual=c.operation==='box_bartlett'
      ? box.computeBartlettVarianceDiagnostics(c.payload.groups,c.payload.labels)
      : box.computeShapiroWilk(c.payload.values);
    if(c.id==='zero-mixed'){
      expect(actual.statistic).toBe(Infinity);
      expect(actual.pValue).toBe(0);
      expect(actual.passed).toBe(false);
      expect(ref.result.pValue).toBe(0);
    }else if(c.id==='zero-all'){
      expect(actual.statistic).toBeNaN();
      expect(actual.pValue).toBeNaN();
      expect(actual.passed).toBeNull();
      expect(ref.result.pValue).toBeNull();
    }else{
      // Royston's approximation uses finite precision coefficient tables.
      const tolerance=c.operation==='shapiro_wilk'?{abs:2e-6,rel:1e-5}:relative;
      expectClose(actual.statistic,ref.result.statistic,c.id+'.statistic',tolerance);
      expectClose(actual.pValue,ref.result.pValue,c.id+'.p',tolerance);
    }
  }
});

test('LOWESS zero-bandwidth ties are not observation-order dependent', () => {
  const model=require('../../js/shared/scatterLowessModel.js');
  const points=[{x:1,y:2},{x:1,y:4},{x:1,y:6},{x:1,y:8}];
  for(const input of [points,points.slice().reverse()]){
    const fit=model.fitScatterLowessRegression(input,{fitSpec:{span:.75}});
    expect(fit.curveSamples.map(p=>p.y)).toEqual([5,5,5,5]);
  }
});


testWithOracle('Brown-Forsythe matches independent SciPy median Levene across offsets and scales', () => {
  const box = require('../../js/shared/boxStatsModel.js');
  const groups=[[1,2,4,8],[2,4,6,9,13],[1,1,2,4,8,12]];
  const cases=[[0,1],[1e12,1],[0,1e-40],[0,1e40]].map(([offset,scale])=>({
    id:offset+':'+scale,operation:'box_brown_forsythe',
    payload:{groups:groups.map(g=>g.map(v=>v*scale+offset)),labels:['A','B','C'],alpha:.1}
  }));
  const refs=indexOracleResults(runPythonOracle(cases));
  for(const c of cases){
    const ref=refs.get(c.id);
    expect(ref.ok).toBe(true);
    const actual=box.computeVarianceDiagnostics(c.payload.groups,c.payload.labels,c.payload);
    expectClose(actual.statistic,ref.result.statistic,c.id+'.statistic',relative);
    expectClose(actual.pValue,ref.result.pValue,c.id+'.p',relative);
    expect(actual.passed).toBe(ref.result.passed);
    expect(actual.df1).toBe(ref.result.df1);
    expect(actual.df2).toBe(ref.result.df2);
  }
  const empty=box.computeVarianceDiagnostics([groups[0],[]],['A','B']);
  expect(empty.passed).toBeNull();
  expect(empty.pValue).toBeNaN();
});

testWithOracle('missing numeric cells never become zero observations or artificial paired differences', () => {
  const box=require('../../js/shared/boxStatsModel.js');
  const values=[1,null,2,undefined,'',3,' '];
  const summary=box.computeTraceSummary(values);
  expect(summary.count).toBe(3);
  expect(summary.mean).toBe(2);
  expect(summary.sd).toBe(1);
  const a=[2,null,4,6,8],b=[1,10,2,null,7];
  const c={id:'paired-missing',operation:'mean_equivalence',payload:{sampleA:a,sampleB:b,paired:true,lowerBound:-3,upperBound:3,alpha:.05}};
  const ref=indexOracleResults(runPythonOracle([c])).get(c.id);
  const actual=global.Shared.stats.testMeanEquivalence(a,b,c.payload);
  expect(ref.ok).toBe(true);
  expect(actual.available).toBe(true);
  expect(actual.nA).toBe(3);
  expect(actual.nB).toBe(3);
  for(const key of ['estimate','standardError','df','pLower','pUpper','pValue','ciLow','ciHigh']){
    expectClose(actual[key],ref.result[key],key,relative);
  }
});


testWithOracle('vector geometry agrees with SciPy across extreme units and pairwise missing ranks',()=>{
  const baseX=[1,2,3,4,5],baseY=[4,2,1,7,3];
  const cases=[];
  for(const scale of [1e-200,1,1e200]){
    for(const method of ['pearson','uncentered']){
      cases.push({id:method+scale,operation:'vector_geometry',payload:{method,
        x:baseX.map(x=>x*scale),y:baseY.map(y=>y/scale)}});
    }
  }
  cases.push({id:'missing-ranks',operation:'vector_geometry',payload:{method:'spearman',
    x:[1,2,3,4,null],y:[1,null,2,3,4]}});
  const refs=indexOracleResults(runPythonOracle(cases));
  const m=global.Shared.numericMoments;
  for(const c of cases){
    const ref=refs.get(c.id);
    expect(ref.ok).toBe(true);
    const x=[],y=[];
    c.payload.x.forEach((v,i)=>{if(Number.isFinite(v)&&Number.isFinite(c.payload.y[i])){x.push(v);y.push(c.payload.y[i]);}});
    const a=c.payload.method==='spearman'?m.rankValues(x):x;
    const b=c.payload.method==='spearman'?m.rankValues(y):y;
    const actual=m.pairedGeometry(a,b,c.payload.method!=='uncentered');
    expect(actual.count).toBe(ref.result.count);
    expectClose(actual.r,ref.result.r,c.id+'.r',{abs:1e-14,rel:1e-12});
    expectClose(m.standardDeviation(x.length,i=>x[i]),ref.result.sd,c.id+'.sd',{abs:0,rel:1e-12});
    const z=x.slice();
    expect(m.normalize(z.length,i=>z[i],(i,v)=>{z[i]=v;}).skipped).toBe(false);
    z.forEach((v,i)=>expectClose(v,ref.result.z[i],c.id+'.z'+i,{abs:1e-14,rel:1e-12}));
  }
});


testWithOracle('centroid and reducible linkages agree with independent SciPy and exhaustive centroid references',()=>{
  const engine=require('../../js/shared/heatmapClustering.js');
  const vectors=[[0,0],[1,0],[0.48,0.87],[3,4],[-2,1]];
  const cases=[];
  for(const linkage of ['single','complete','average','centroid']){
    for(const scale of [1e-200,1,1e200]){
      cases.push({id:linkage+scale,operation:'heatmap_linkage_reference',payload:{linkage,metric:'euclidean',vectors:vectors.map(row=>row.map(v=>v*scale))}});
    }
  }
  cases.push({id:'missing-centroid',operation:'heatmap_linkage_reference',payload:{linkage:'centroid',metric:'euclidean',vectors:[[0,0],[0.1,null],[0.2,0.3],[10,10]]}});
  for(const metric of ['pearson','spearman','uncentered']){
    cases.push({id:'generalized-'+metric,operation:'heatmap_linkage_reference',payload:{linkage:'centroid',metric,vectors:[[1,3,7,5],[2,4,8,7],[8,1,4,2],[5,7,1,6],[3,5,null,2]]}});
  }
  const refs=indexOracleResults(runPythonOracle(cases));
  for(const c of cases){
    const ref=refs.get(c.id);
    expect(ref.ok).toBe(true);
    const {vectors,metric,linkage}=c.payload;
    const actual=engine.hierarchicalCluster(vectors.map((row,index)=>({index,vector:row.map(v=>v===null?NaN:v)})),metric,linkage);
    expect(actual.steps).toHaveLength(vectors.length-1);
    const heights=actual.steps.map(step=>step.distance);
    const expected=ref.result.distances.slice();
    // Reducible linkage can use a valid nonchronological merge traversal.
    if(linkage!=='centroid'){heights.sort((a,b)=>a-b);expected.sort((a,b)=>a-b);}
    heights.forEach((v,i)=>expectClose(v,expected[i],c.id+'.'+i,{abs:metric==='euclidean'?0:1e-13,rel:1e-10}));
  }
});

testWithOracle('grouped decay is invariant to response units and independently calibrated by variable projection',()=>{
  require('../../js/shared/regression.js');
  const r=global.Shared.regressionTools;
  const groups=[8,12].map((span,g)=>({label:'group '+g,points:Array.from({length:15},(_,i)=>({x:.25*i,y:2+span*Math.exp(-[.5,.9][g]*.25*i)+.015*Math.sin(i+g)}))}));
  const ref=indexOracleResults(runPythonOracle([{id:'decay',operation:'grouped_decay_reference',payload:{plateau:2,groups:groups.map(g=>({x:g.points.map(p=>p.x),y:g.points.map(p=>p.y)}))}}])).get('decay');
  expect(ref.ok).toBe(true);
  for(const scale of [1e-6,1e-3,1,1e3,1e6]){
    const scaled=groups.map(g=>({...g,points:g.points.map(p=>({...p,y:p.y*scale}))}));
    const fit=r.fitGroupedRegression(scaled,{mode:'onePhaseDecay',method:'ols',fitSpec:{parameters:{Plateau:{value:2*scale,fixed:true}},globalFit:{enabled:true,sharedParameters:['K'],maxIterations:80}}});
    expect(fit.sharedFit).toBeTruthy();
    expectClose(fit.sharedFit.fixedValues.K,ref.result.sharedRate,'shared K '+scale,{abs:2e-6,rel:1e-7});
    expectClose(fit.sharedFit.sse/scale/scale,ref.result.sharedSse,'shared SSE '+scale,{abs:1e-9,rel:1e-9});
    expectClose(fit.separate.sse/scale/scale,ref.result.separateSse,'separate SSE '+scale,{abs:1e-10,rel:1e-8});
    for(let i=0;i<scaled.length;i++){
      const model=fit.separate.series[i].model,reference=ref.result.separate[i];
      const k=model.fittedParameterNames.indexOf('K'),y0=model.fittedParameterNames.indexOf('Y0');
      expectClose(model.coefficients[k],reference.rate,'separate rate '+scale,{abs:1e-6,rel:1e-6});
      expectClose(model.coefficients[y0]/scale-2,reference.amplitude,'amplitude '+scale,{abs:1e-6,rel:1e-6});
      expectClose(model.coefficientCovariance[k][k],reference.covariance[1][1],'rate covariance '+scale,{abs:0,rel:1e-4});
      expectClose(model.coefficientCovariance[y0][y0]/scale/scale,reference.covariance[0][0],'response covariance '+scale,{abs:0,rel:1e-4});
    }
  }
});


testWithOracle('nonlinear weighting matches SciPy and descriptive diagnostics retain original response units',()=>{
  require('../../js/shared/regression.js');
  const r=global.Shared.regressionTools;
  const points=Array.from({length:41},(_,i)=>{const x=-4+i*.2;return {x,y:1+5*Math.exp(-.5*((x-.5)/1.2)**2)+.05*Math.sin(i)+(i===13?5:0)};});
  const cases=['wls','huber'].map(method=>({id:method,operation:'nonlinear_weighted_gaussian_reference',payload:{method,x:points.map(p=>p.x),y:points.map(p=>p.y)}}));
  const refs=indexOracleResults(runPythonOracle(cases));
  for(const method of ['wls','huber']){
    const ref=refs.get(method);expect(ref.ok).toBe(true);
    for(const scale of [1e-8,1,1e8]){
      const model=r.fitRegression(points.map(p=>({...p,y:p.y*scale})),{mode:'gaussian',method});
      expect(model.metrics.converged).toBe(true);
      expect(model.metrics.inferenceAvailable).toBe(false);
      expect(model.intervals).toBeNull();
      model.coefficients.forEach((v,i)=>expectClose(i<2?v/scale:v,ref.result.coefficients[i],method+'.coefficient'+i,{abs:1e-6,rel:1e-6}));
      expectClose(model.metrics.sse/scale/scale,ref.result.sse,method+'.sse',{abs:1e-5,rel:1e-6});
      expectClose(model.metrics.r2,ref.result.r2,method+'.r2',{abs:1e-7,rel:1e-6});
    }
  }
  expect(r.fitRegression([{x:-5,y:0},...points],{mode:'gaussian',method:'wls'})).toBeNull();
});

testWithOracle('4PL multi-start fitting is scale invariant and agrees with independent SciPy regression',()=>{
  require('../../js/shared/regression.js');
  const r=global.Shared.regressionTools;
  const points=Array.from({length:30},(_,i)=>{const x=-2+i*.15;return {x,y:1.5+8/(1+10**((.3-x)*1.2))+.03*Math.sin(i)};});
  const ref=indexOracleResults(runPythonOracle([{id:'4pl',operation:'regression_dose_response_4pl',payload:{x:points.map(p=>p.x),y:points.map(p=>p.y),evalXs:points.map(p=>p.x)}}])).get('4pl');
  expect(ref.ok).toBe(true);expect(ref.result.valid).toBe(true);
  for(const scale of [1e-6,1,1e6]){
    const model=r.fitRegression(points.map(p=>({...p,y:p.y*scale})),{mode:'doseResponse4pl',method:'ols'});
    expect(model.metrics.converged).toBe(true);expect(model.metrics.inferenceAvailable).toBe(true);
    model.coefficients.forEach((v,i)=>expectClose(i<2?v/scale:v,ref.result.coefficients[i],'4PL coefficient '+i,{abs:1e-6,rel:1e-6}));
    expectClose(model.metrics.sse/scale/scale,ref.result.metrics.sse,'4PL SSE',{abs:1e-10,rel:1e-8});
    points.forEach((p,i)=>expectClose(model.predict(p.x)/scale,ref.result.predictions[i],'4PL prediction '+i,{abs:1e-6,rel:1e-6}));
  }
});
