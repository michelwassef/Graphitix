const assert=require('node:assert/strict');
global.jStat=require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');
const regression=global.Shared.regressionTools;

test('partially identified 4PL retains finite plateau limits and an explicitly unbounded slope tail',()=>{
  const points=Array.from({length:13},(_,i)=>{
    const x=(i-6)*0.5;
    const y=(x<=0?100:0)+Math.sin(i*2);
    return {x,y,moments:{mean:y,n:4,M2:20}};
  });
  const result=regression.fitSummaryRegression(points,{mode:'doseResponse4pl',fitSpec:{parameterConfidenceMethod:'profile-likelihood'}});
  assert.equal(result.ok,true,result.message);
  assert.equal(result.fitOutcome.estimation,'estimated');
  assert.equal(result.fitOutcome.parameterIntervals,'partial');
  assert.equal(result.intervals,null);
  assert.equal(result.metrics.sampleSize,52);
  assert.equal(result.metrics.degreesOfFreedom,48);
  assert.ok(Math.abs(result.metrics.syx**2*48-result.metrics.sse)<1e-8);
  assert.ok(Math.abs(result.metrics.rmse**2*52-result.metrics.sse)<1e-8);
  const rows=Object.fromEntries(result.coefficientStats.map(row=>[row.term,row]));
  for(const name of ['Bottom','Top']){
    assert.ok(Number.isFinite(rows[name].ciLow)&&Number.isFinite(rows[name].ciHigh));
    assert.ok(rows[name].ciLow<rows[name].estimate&&rows[name].estimate<rows[name].ciHigh);
  }
  assert.equal(rows.HillSlope.confidenceStatus,'unbounded/ok');
  assert.equal(rows.HillSlope.estimateStatus,'representative');
  assert.ok(Number.isNaN(rows.HillSlope.ciLow));
  assert.ok(rows.HillSlope.ciHigh<0);
  assert.equal(rows.IC50.estimateStatus,'representative');
  assert.ok(Number.isNaN(rows.IC50.ciLow)&&Number.isNaN(rows.IC50.ciHigh));
  assert.ok(result.coefficientStats.every(row=>Number.isNaN(row.pValue)));
  // Independent sufficient condition: the fixed plateau step at X=0.25
  // has an objective strictly within the profile confidence set.
  const [bottom,top]=result.coefficients;
  const limitingSSE=points.reduce((ss,p)=>ss+p.moments.M2+4*(p.y-(p.x<0.25?top:bottom))**2,0);
  assert.ok(limitingSSE<result.profileLikelihood.criticalSse);
  assert.ok(Math.abs(result.profileLikelihood.criticalSse-result.metrics.sse*(1+global.jStat.centralF.inv(.95,1,48)/48))<1e-4);
  const saved=JSON.parse(JSON.stringify(regression.createSummary(result)));
  const slope=saved.coefficientStats.find(row=>row.term==='HillSlope');
  assert.equal(slope.confidenceStatus,'unbounded/ok');
  assert.equal(slope.estimateStatus,'representative');
  assert.equal(slope.ciLow,null);
  assert.equal(regression.formatParameterLimit(slope,'lower',String),'Unbounded');
  assert.match(regression.formatParameterEstimate(slope,String),/representative/);
  assert.equal(regression.formatProfileEndpoint(null,'crossing-unresolved',String),'Unresolved (crossing)');
  assert.equal(regression.parameterTestNotRequested(slope),true);
});


test('ordinary nonlinear profiling is invariant to a large additive response offset',()=>{
  const points=Array.from({length:25},(_,i)=>({
    x:i/4,y:2+10*Math.exp(-.7*i/4)+.04*Math.sin(i)
  }));
  const options={mode:'onePhaseDecay',fitSpec:{parameterConfidenceMethod:'profile-likelihood'}};
  const reference=regression.fitRegression(points,options);
  const offset=1e6;
  const shifted=regression.fitRegression(points.map(p=>({...p,y:p.y+offset})),options);
  assert.equal(reference.profileLikelihood.status,'complete');
  assert.equal(shifted.profileLikelihood.status,'complete');
  assert.ok(Math.abs(shifted.metrics.sse-reference.metrics.sse)<1e-8);
  reference.profileLikelihood.parameters.forEach((row,i)=>{
    const actual=shifted.profileLikelihood.parameters[i];
    const translation=i<2?offset:0;
    for(const field of ['estimate','lower','upper']){
      assert.ok(Math.abs(actual[field]-translation-row[field])<2e-6,
        row.term+' '+field+' changed after translation');
    }
  });
});

// Independent SciPy least_squares nuisance fits and brentq roots,
// F(1, N-p) threshold at 95%. Source data are the existing synthetic
// raw observations; no production Graphitix numerical result is used.
const profileOracles={
  doseResponse3pl:[[89.60256546937157,90.39294382139164],[-1.1098933773083108,-1.0892721806397563],[-1.2442740835744508,-1.1763279950472796]],
  doseResponse5pl:[[7.562072510909907,8.348284041743504],[91.50727158522359,92.40742337060983],[-1.776081594524295,-1.5017123528690837],[-1.2289202606797924,-1.0480434160383778],[1.3047023546181005,2.1420307716488605]],
  bindingCompetitive:[[19.454173611980792,20.60164400798037],[1.2887929336415735,2.7067149441867815],[1.074238063489452,1.3336437086593873],[1.1730369951667445,1.4805262937030808]],
  enzymeKineticsInhibition:[[19.004084061844736,21.028206045813388],[1.0858278604092395,1.319611022176478],[1.1851232979308366,1.460983171238132],[1.2919593204933753,2.7111155230025252]],
  onePhaseDecay:[[11.48111321108208,12.571502946330027],[1.4522760864953428,2.3345538460072537],[0.5798637515406494,0.7929492838357115]],
  onePhaseAssociation:[[1.4593827478819135,2.56859942473414],[11.501099869110858,12.35691959713595],[0.6113423063177263,0.8422210507702436]],
  gaussian:[[2.592550225009938,3.577874162272858],[14.36537913543193,15.578021645304247],[0.3457793986968647,0.4327539164488394],[1.3163657785325034,1.458695380925476]],
  gompertz:[[1.6228829369069757,2.3676498538935227],[19.47751248872936,20.79819531817974],[0.6817128173959965,0.8778599181310217],[0.39326995271267345,0.6154999699124568]],
  bindingSaturation:[[19.803988300370275,23.591059268737613],[1.3949448831830775,1.926376748575063],[0.15772893198685606,0.3824978358386343]],
  enzymeKineticsSubstrate:[[23.20100115798034,24.650780827417268],[1.8740471034997725,2.380825075578662],[0.5315141275669436,1.600842392489943]]
};
const fixture=require('../fixtures/summary-regression-oracle.json');
for(const [mode,limits] of Object.entries(profileOracles)){
  test(mode+' raw profile endpoints agree with independent SciPy constrained fits',()=>{
    const raw=fixture.nonlinear[mode].groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
    const fit=regression.fitRegression(raw,{mode,fitSpec:{parameterConfidenceMethod:'profile-likelihood'}});
    assert.equal(fit.profileLikelihood.status,'complete',fit.profileLikelihood.reason);
    assert.equal(fit.profileLikelihood.denominatorDof,raw.length-limits.length);
    limits.forEach(([low,high],i)=>{
      const row=fit.profileLikelihood.parameters[i];
      assert.equal(row.lowerStatus,'ok');
      assert.equal(row.upperStatus,'ok');
      assert.ok(Math.abs(row.lower-low)<3e-5,row.term+' lower');
      assert.ok(Math.abs(row.upper-high)<3e-5,row.term+' upper');
    });
    const summary=regression.fitSummaryRegression(fixture.nonlinear[mode].points,{
      mode,fitSpec:{parameterConfidenceMethod:'profile-likelihood'}});
    assert.equal(summary.ok,true,summary.message);
    assert.equal(summary.profileLikelihood.status,'complete');
    assert.equal(summary.profileLikelihood.denominatorDof,raw.length-limits.length);
    limits.forEach(([low,high],i)=>{
      const row=summary.profileLikelihood.parameters[i];
      assert.equal(row.lowerStatus,'ok');
      assert.equal(row.upperStatus,'ok');
      assert.ok(Math.abs(row.lower-low)<3e-5,row.term+' summary lower');
      assert.ok(Math.abs(row.upper-high)<3e-5,row.term+' summary upper');
    });
  });
}

test('failed summary fits retain only known admitted input counts',()=>{
  const points=[{x:0,moments:{mean:1,n:5,M2:2}},{x:1,moments:{mean:3,n:6,M2:3}}];
  const result=regression.fitSummaryRegression(points,{mode:'doseResponse4pl'});
  assert.equal(result.ok,false);
  assert.deepEqual(result.metrics,{sampleSize:11,summaryPointCount:2,distinctXCount:2});
  const mean=regression.fitSummaryRegression(points,{mode:'doseResponse4pl',fitSpec:{observationUnit:'mean'}});
  assert.deepEqual(mean.metrics,{sampleSize:2,summaryPointCount:2,distinctXCount:2});
  const invalid=regression.fitSummaryRegression([points[0],{...points[1],moments:{...points[1].moments,n:0}}],{mode:'doseResponse4pl'});
  assert.equal(invalid.ok,false);
  assert.equal(invalid.metrics,undefined);
});

test('suppressed primary parameter never falls back to another fitted coordinate',()=>{
  const model={summary:{primaryParameter:null,slope:-24,intercept:0},coefficientStats:[
    {term:'HillSlope',estimate:-24,estimateStatus:'representative'},
    {term:'IC50',estimate:2.8,estimateStatus:'representative'}]};
  assert.ok(Number.isNaN(regression.projectRegressionMetrics(model).m));
  assert.equal(regression.projectRegressionMetrics({summary:{slope:2}}).m,2);
});


test.each(['doseResponse3pl','doseResponse4pl'])('%s derived concentration retains its log-coordinate limits and JSON identity',mode=>{
  const data=fixture.nonlinear[mode];
  const options={mode,fitSpec:{parameterConfidenceMethod:'profile-likelihood'}};
  const fit=regression.fitSummaryRegression(data.points,options);
  assert.ok(fit.ok,fit.message);
  const saved=JSON.parse(JSON.stringify(regression.createSummary(fit)));
  for(const result of [fit,saved]){
    const log=result.coefficientStats.find(row=>row.term==='LogIC50');
    const ic=result.coefficientStats.find(row=>row.term==='IC50');
    assert.equal(ic.derived,true);
    assert.equal(ic.estimate,10**log.estimate);
    assert.equal(ic.ciLow,10**log.ciLow);
    assert.equal(ic.ciHigh,10**log.ciHigh);
    assert.equal(ic.confidenceStatus,'ok/ok');
    assert.equal(result.profileLikelihood.derived[0].term,'IC50');
    assert.equal(regression.parameterTestNotRequested(ic),true);
  }
});

test('5PL profile limits are marginal fitted-coordinate intervals, not a joint half-response profile',()=>{
  const data=fixture.nonlinear.doseResponse5pl;
  const result=regression.fitSummaryRegression(data.points,{mode:'doseResponse5pl',fitSpec:{parameterConfidenceMethod:'profile-likelihood'}});
  assert.ok(result.ok,result.message);
  assert.equal(result.profileLikelihood.status,'complete');
  assert.equal(result.profileLikelihood.parameters.length,5);
  for(const name of ['LogIC50','IC50']){
    const row=result.coefficientStats.find(r=>r.term===name);
    assert.equal(row.derived,true);
    assert.ok(Number.isNaN(row.ciLow)&&Number.isNaN(row.ciHigh));
    assert.equal(row.confidenceStatus,'joint-profile-unavailable');
    for(const side of ['lower','upper']) assert.equal(regression.formatParameterLimit(row,side,String),'Unavailable (joint profile required)');
  }
});
