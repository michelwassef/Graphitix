'use strict';
// Entirely synthetic independent numerical tests of the shared nonlinear
// confidence-interval algorithm. These are NOT Prism-authored evidence.
const assert = require('node:assert/strict');
global.window = global;
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/regression.js');
const fit = global.Shared.regressionTools.fitRegression;
const points = [0, 0.25, 0.6, 1, 1.5, 2.2, 3, 4, 6, 8, 10, 13].flatMap((x, i) =>
  [-1, 0, 1].map((_, j) => ({
    x,
    y: 11 + 86 * Math.exp(-0.55*x) + [2,-3,1, -1,4,-2][(i+j*2)%6]
  })));
const initialValues = {Y0:98,Plateau:11,K:0.55};
const options = overrides => ({modelId:'onePhaseDecay',method:'ols',
  fitSpec:{confidenceLevel:95, initialValues, ...overrides}});
const fast=fit(points,options({}));
assert.equal(fast.profileLikelihood,undefined);
assert.ok(fast.coefficientStats.every(item=>Number.isFinite(item.ciLow)&&Number.isFinite(item.ciHigh)));
const prof=fit(points,options({parameterConfidenceMethod:'profile-likelihood'}));
assert.equal(prof.profileLikelihood.method,'extra-sum-of-squares-F');
assert.equal(prof.profileLikelihood.available,true);
assert.equal(prof.profileLikelihood.denominatorDof,points.length-3);
assert.equal(prof.profileLikelihood.parameters.length,3);
assert.ok(prof.profileLikelihood.totalEvaluations>12);
assert.ok(prof.profileLikelihood.totalEvaluations<300);
for(const row of prof.coefficientStats){
  const p=prof.profileLikelihood.parameters.find(entry=>entry.term===row.term);
  assert.equal(p.lowerStatus,'ok');assert.equal(p.upperStatus,'ok');
  assert.ok(p.lower<row.estimate && row.estimate<p.upper);
  assert.equal(row.ciLow,p.lower);assert.equal(row.ciHigh,p.upper);
  assert.equal(row.confidenceMethod,'profile-likelihood');
}
// Profile threshold is computed with the correct ONE numerator degree of
// freedom: Delta SSE = SSE_best * t(1-alpha/2,df)^2 / df.
const df=points.length-3;
const t=global.jStat.studentt.inv(0.975,df);
assert.ok(Math.abs(prof.profileLikelihood.criticalSse-(prof.metrics.sse*(1+t*t/df)))<1e-8);
const k=prof.profileLikelihood.parameters.find(p=>p.term==='K');
assert.ok(Math.abs(prof.profileLikelihood.derived.find(p=>p.term==='Half Life').lower-Math.LN2/k.upper)<1e-10);
assert.ok(Math.abs(prof.profileLikelihood.derived.find(p=>p.term==='Tau').upper-1/k.lower)<1e-10);
assert.ok(!prof.profileLikelihood.derived.some(p=>p.term==='Span'));
// Correct invariance: scaling every observation and all Y seeds by 10
// scales level parameters and their intervals but not the rate and its CI.
const scaled=fit(points.map(pt=>({...pt,y:pt.y*10})),{
  modelId:'onePhaseDecay',method:'ols',fitSpec:{confidenceLevel:95,
    initialValues:{Y0:980,Plateau:110,K:0.55},parameterConfidenceMethod:'profile-likelihood'}
});
assert.equal(scaled.profileLikelihood.available,true);
for(let i=0;i<3;i++){
  const factor=i===2?1:10;
  assert.ok(Math.abs(scaled.profileLikelihood.parameters[i].lower-factor*prof.profileLikelihood.parameters[i].lower)<0.002*factor);
  assert.ok(Math.abs(scaled.profileLikelihood.parameters[i].upper-factor*prof.profileLikelihood.parameters[i].upper)<0.002*factor);
}
// A truly perfect deterministic fit cannot provide an estimated residual
// variance; never return misleading finite profile bounds.
const perfect=[0,1,2,3,4,5,6,8].map(x=>({x,y:20+60*Math.exp(-0.4*x)}));
const exact=fit(perfect,{modelId:'onePhaseDecay',fitSpec:{
  initialValues:{Y0:80,Plateau:20,K:0.4},parameterConfidenceMethod:'profile-likelihood'
}});
assert.equal(exact.profileLikelihood?.available,false);
assert.ok(exact.coefficientStats.every(row=>!Number.isFinite(row.ciLow)&&!Number.isFinite(row.ciHigh)));
// Weighted/robust objective must not quietly use the ordinary-SS F test.
const robust=fit(points,{modelId:'onePhaseDecay',method:'huber',
  fitSpec:{initialValues,parameterConfidenceMethod:'profile-likelihood'}});
assert.equal(robust.profileLikelihood.available,false);
assert.match(robust.profileLikelihood.reason,/ordinary least squares/);
assert.ok(robust.coefficientStats.every(row=>!Number.isFinite(row.ciLow)));
// The same engine must work outside the Prism-specific decay model.
const association=points.map(pt=>({...pt,y:102-pt.y}));
const assoc=fit(association,{modelId:'onePhaseAssociation',method:'ols',
  fitSpec:{parameterConfidenceMethod:'profile-likelihood'}});
assert.equal(assoc.profileLikelihood.available,true);
assert.deepEqual(assoc.profileLikelihood.parameters.map(p=>p.term),['Y0','Plateau','K']);
// The result is explicitly opt-in: changing the confidence level adjusts
// the tested F threshold, without changing fitted estimates.
const p99=fit(points,options({parameterConfidenceMethod:'profile-likelihood',confidenceLevel:99}));
assert.equal(p99.profileLikelihood.available,true);
assert.ok(p99.profileLikelihood.criticalSse>prof.profileLikelihood.criticalSse);
for(let i=0;i<3;i++){
  assert.ok(p99.profileLikelihood.parameters[i].lower<prof.profileLikelihood.parameters[i].lower);
  assert.ok(p99.profileLikelihood.parameters[i].upper>prof.profileLikelihood.parameters[i].upper);
}
// The serializable regression summary must preserve the selected method and
// the exact profile limits; .graph owners must not restore fallback Wald CIs.
const portable=global.Shared.regressionTools.createSummary(prof);
assert.equal(portable.profileLikelihood?.available,true);
assert.equal(portable.fitSpec?.parameterConfidenceMethod,'profile-likelihood');
for(const row of portable.coefficientStats){
  const target=prof.profileLikelihood.parameters.find(item=>item.term===row.term);
  assert.equal(row.ciLow,target.lower);
  assert.equal(row.ciHigh,target.upper);
  assert.equal(row.confidenceMethod,'profile-likelihood');
}
// Both 4PL and exponential models now use the same extra-SS profile driver.
// The 4PL adapter enforces Top > Bottom even when Top itself is fixed.
const fourPL=[-10,-9,-8.5,-8,-7.5,-7,-6.5,-6,-5].flatMap((x,i)=>[-1,0,1].map((_,j)=>({
  x, y:8+350/(1+Math.pow(10,(-7.1-x)*1.1))+[2,-5,3,8,-2,1][(i+j*2)%6]
})));
const fourPLSpec={modelId:'doseResponse4pl',method:'ols',fitSpec:{
  xScale:'log10', initialValues:{Bottom:8,Top:355,LogIC50:-7.1,HillSlope:1.1},
  parameterConfidenceMethod:'profile-likelihood'
}};
const prof4pl=fit(fourPL,fourPLSpec);
assert.equal(prof4pl.profileLikelihood?.available,true,JSON.stringify(prof4pl.profileLikelihood));
assert.deepEqual(prof4pl.profileLikelihood.parameters.map(p=>p.term),
  ['Bottom','Top','LogIC50','HillSlope']);
for(const parameter of prof4pl.profileLikelihood.parameters){
  assert.equal(parameter.lowerStatus,'ok');
  assert.equal(parameter.upperStatus,'ok');
  assert.ok(parameter.lower < parameter.estimate && parameter.upper > parameter.estimate);
}
const logEC50=prof4pl.profileLikelihood.parameters.find(p=>p.term==='LogIC50');
const ec50=prof4pl.profileLikelihood.derived.find(p=>p.term==='IC50');
assert.ok(Math.abs(ec50.lower-Math.pow(10,logEC50.lower))<1e-12);
assert.ok(Math.abs(ec50.upper-Math.pow(10,logEC50.upper))<1e-12);
assert.equal(prof4pl.profileLikelihood.denominatorDof,fourPL.length-4);
assert.ok(!prof4pl.profileLikelihood.derived.some(p=>p.term==='Span'));
// Explicit rejection: a robust fit cannot be assigned ordinary LS profiles.
const robust4pl=fit(fourPL,{...fourPLSpec,method:'huber'});
assert.equal(robust4pl,null,'Unsupported robust 4PL must be rejected before inference');
// Opt-in profiling must not alter the fast default 4PL path.
const fast4pl=fit(fourPL,{...fourPLSpec,fitSpec:{...fourPLSpec.fitSpec,parameterConfidenceMethod:'wald'}});
assert.equal(fast4pl.profileLikelihood,undefined);
assert.ok(fast4pl.coefficientStats.every(row=>Number.isFinite(row.ciLow)));
// The extra-SS F rule is invariant to response scaling, including its
// nuisance-parameter refits and independently constrained Top/Bottom.
const scaled4pl=fit(fourPL.map(p=>({...p,y:p.y*10})),{
  ...fourPLSpec,fitSpec:{...fourPLSpec.fitSpec,
    initialValues:{Bottom:80,Top:3550,LogIC50:-7.1,HillSlope:1.1}}
});
assert.equal(scaled4pl.profileLikelihood?.status,'complete');
for(let i=0;i<4;i++){
  const scale=i<2?10:1;
  const unscaled=prof4pl.profileLikelihood.parameters[i];
  const scaled=scaled4pl.profileLikelihood.parameters[i];
  assert.ok(Math.abs(unscaled.lower*scale-scaled.lower)<0.0002*scale);
  assert.ok(Math.abs(unscaled.upper*scale-scaled.upper)<0.0002*scale);
}
// Expanding the confidence level must widen each profiled marginal interval.
const wider4pl=fit(fourPL,{...fourPLSpec,
  fitSpec:{...fourPLSpec.fitSpec,confidenceLevel:99}});
assert.equal(wider4pl.profileLikelihood?.status,'complete');
for(let i=0;i<4;i++){
  assert.ok(wider4pl.profileLikelihood.parameters[i].lower<prof4pl.profileLikelihood.parameters[i].lower);
  assert.ok(wider4pl.profileLikelihood.parameters[i].upper>prof4pl.profileLikelihood.parameters[i].upper);
}
// A perfect (or floating-point near-perfect) 4PL fit does not have an
// estimable residual variance. It must never report vanishing fake CIs.
const noiseless4pl=fourPL.map(p=>({x:p.x,
  y:8+350/(1+Math.pow(10,(-7.1-p.x)*1.1))}));
const perfect4pl=fit(noiseless4pl,fourPLSpec);
assert.equal(perfect4pl.profileLikelihood?.status,'unavailable');
assert.ok(perfect4pl.coefficientStats.every(row=>!Number.isFinite(row.ciLow)));
// Valid descending logistic curves have a negative Hill slope but still
// require a positive response span. This is a distinct fixed-param branch.
const descending4pl=fit(fourPL.map(p=>({...p,y:370-p.y})),{
  ...fourPLSpec,fitSpec:{...fourPLSpec.fitSpec,
    initialValues:{Bottom:0,Top:360,LogIC50:-7.1,HillSlope:-1.1}}
});
assert.equal(descending4pl.profileLikelihood?.status,'complete');
assert.ok(descending4pl.coefficientStats.find(row=>row.term==='HillSlope').ciHigh<0);
const portable4pl=global.Shared.regressionTools.createSummary(prof4pl);
assert.equal(portable4pl.profileLikelihood?.available,true);
assert.equal(portable4pl.fitSpec?.parameterConfidenceMethod,'profile-likelihood');
assert.equal(portable4pl.profileLikelihood.derived[0].term,'IC50');
console.log('PASS: shared profile F thresholds, 95%/99%, scale/derived intervals, robust/perfect rejection, default speed, 4PL fixed Top/Bottom, serializable model');
