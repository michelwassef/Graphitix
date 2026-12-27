'use strict';
const assert=require('node:assert/strict');
global.jStat=require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');
const regression=global.Shared.regressionTools;
const {cases}=require('../fixtures/dose-response-prediction-oracle.json');
const close=(actual,expected,tol,what)=>{
  assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tol,what+': '+actual+' != '+expected);
};
const request=target=>({direction:'forward',target:target.x,interval:target.interval,
  confidenceLevel:target.level,...(target.count===null?{}:{newObservationCount:target.count})});
test.each(cases)('$name independently qualifies raw and entered-summary forward intervals',oracle=>{
  const summary=oracle.groups.map(([x,ys])=>{
    const mean=ys.reduce((sum,y)=>sum+y,0)/ys.length;
    return {x,moments:{n:ys.length,mean,M2:ys.reduce((sum,y)=>sum+(y-mean)**2,0)}};
  });
  for(const unit of ['individual','mean']){
    const expected=oracle.references[unit];
    const raw=unit==='individual'?oracle.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})))
      :summary.map(p=>({x:p.x,y:p.moments.mean}));
    const options={mode:oracle.mode,observationUnit:unit,fitSpec:{...oracle.fitSpec,observationUnit:unit}};
    const fits=[regression.fitRegression(raw,options),regression.fitSummaryRegression(summary,options)];
    for(const fit of fits){
      assert.ok(fit&&fit.ok!==false,fit?.message);
      assert.equal(fit.metrics.converged,true);
      assert.equal(fit.metrics.inferenceAvailable,true);
      assert.equal(fit.diagnostics.parameterIdentification,'locally-identified');
      assert.equal(fit.metrics.residualDf??fit.metrics.degreesOfFreedom,expected.df);
      close(fit.metrics.sse,expected.sse,2e-7,'SSE');
      const archived=JSON.parse(JSON.stringify(regression.createSummary(fit)));
      for(const target of expected.targets){
        const outcome=regression.evaluateXYPrediction(fit,request(target));
        assert.equal(outcome.status,'ok');
        assert.equal(outcome.intervalStatus,'available',JSON.stringify({name:oracle.name,unit,target,outcome,metrics:fit.metrics}));
        assert.equal(outcome.intervalMethod,'local-jacobian-t');
        assert.equal(outcome.confidenceLevel,target.level);
        assert.equal(outcome.confidenceSet.kind,'bounded');
        const {lower,upper}=outcome.confidenceSet.intervals[0];
        close(outcome.estimate,target.estimate,2e-4,'estimate');
        close(lower,target.lower,2e-4,'lower');
        close(upper,target.upper,2e-4,'upper');
        assert.deepEqual(regression.evaluateXYPrediction(archived,request(target)),outcome);
      }
      const forward={direction:'forward',target:expected.targets[6].x,interval:'prediction'};
      assert.equal(regression.evaluateXYPrediction(fit,{...forward,newObservationCount:null}).intervalReason,'unknown-observation-count');
      assert.equal(regression.evaluateXYPrediction({...fit,coefficientCovariance:null},forward).intervalReason,'inference-unavailable');
      assert.equal(regression.evaluateXYPrediction({...fit,metrics:{...fit.metrics,sse:0}},forward).intervalReason,'inference-unavailable');
      assert.equal(regression.evaluateXYPrediction({...fit,diagnostics:{...fit.diagnostics,parameterIdentification:'ill-conditioned'}},forward).intervalReason,'inference-unavailable');
      const corrupt=fit.coefficientCovariance.map(row=>row.slice());
      const index=corrupt.findIndex((row,i)=>row[i]>0);
      assert.ok(index>=0);
      corrupt[index][index]=-1;
      assert.equal(regression.evaluateXYPrediction({...fit,coefficientCovariance:corrupt},forward).intervalReason,'inference-unavailable');
      for(const target of expected.inverseTargets){
        const request={direction:'inverse',target:target.y,interval:target.interval,confidenceLevel:target.level,
          allowExtrapolation:true,...(target.count===null?{}:{newObservationCount:target.count})};
        const outcome=regression.evaluateXYPrediction(fit,request);
        assert.equal(outcome.status,'ok',JSON.stringify({name:oracle.name,unit,target,outcome}));
        assert.equal(outcome.intervalStatus,'available',JSON.stringify({name:oracle.name,unit,target,outcome}));
        assert.equal(outcome.intervalMethod,'local-jacobian-t-inversion');
        assert.equal(outcome.confidenceSet.kind,target.kind);
        assert.equal(outcome.confidenceSet.intervals.length,target.intervals.length);
        for(let i=0;i<target.intervals.length;i++){
          for(const bound of ['lower','upper']){
            const value=target.intervals[i][bound],actual=outcome.confidenceSet.intervals[i][bound];
            if(typeof value==='string') assert.equal(actual,value);
            else close(actual,value,3e-4*Math.max(1,Math.abs(value)),bound+' inverse');
          }
        }
        assert.deepEqual(regression.evaluateXYPrediction(archived,request),outcome);
      }
    }
  }
},90000);

// Exact independent quadratic reduction when only plateaus are uncertain.
// The physical gradient then has only (1-q,q); the full interval condition
// is a quadratic in q. Strong negative covariance gives two disjoint rays.
test.each([['doseResponse4pl',1,'log10'],['doseResponse4pl',-1,'raw-concentration'],['doseResponse5pl',1,'log10']])(
  '%s %s %s preserves disconnected calibration sets and the physical tail', (mode,hill,xScale)=>{
    const coefficients=[2,10,.25,hill,...(mode==='doseResponse5pl'?[1.7]:[])];
    const covariance=coefficients.map((_,i)=>coefficients.map((__,j)=>i<2&&j<2?i===j?16:-15.99:0));
    const model={mode,fitMethod:'ols',coefficients,
      predictionBasis:{kind:mode==='doseResponse4pl'?'dose-response-4pl':'dose-response-5pl',xScale,coefficients},
      predictionGeometry:{kind:'dose-response',version:1,alpha:.05,support:xScale==='log10'?{minX:-10,maxX:10}:{minX:0,maxX:1e10}},
      metrics:{converged:true,inferenceAvailable:true,sampleSize:32,parameterCount:2,sse:30,residualDf:30},
      diagnostics:{parameterIdentification:'locally-identified',jacobianRank:2},
      coefficientCovariance:covariance};
    const target=2.8,request={direction:'inverse',target,interval:'mean',allowExtrapolation:true};
    const result=regression.evaluateXYPrediction(model,request);
    assert.equal(result.intervalStatus,'available',JSON.stringify(result));
    assert.equal(result.confidenceSet.kind,'disjoint');
    const t=2.0422724563012373; // independently evaluated SciPy t(30) quantile
    const a=64-t*t*(32+31.98),b=-12.8+t*t*(32+31.98),c=.64-t*t*16;
    const roots=[(-b+Math.sqrt(b*b-4*a*c))/(2*a),(-b-Math.sqrt(b*b-4*a*c))/(2*a)].sort((a,b)=>a-b);
    const toX=q=>{
      const logX=.25-Math.log10(Math.expm1(-Math.log(q)/(coefficients[4]??1)))/hill;
      return xScale==='log10'?logX:10**logX;
    };
    const bounds=roots.map(toX).sort((a,b)=>a-b);
    assert.equal(result.confidenceSet.intervals[0].lower,xScale==='log10'?'-infinity':0);
    close(result.confidenceSet.intervals[0].upper,bounds[0],1e-7*Math.max(1,Math.abs(bounds[0])),'first root');
    close(result.confidenceSet.intervals[1].lower,bounds[1],1e-7*Math.max(1,Math.abs(bounds[1])),'second root');
    assert.equal(result.confidenceSet.intervals[1].upper,'+infinity');
    // Make the actual band meet the target at a limiting plateau. The
    // conservative solver must not invent a finite tail boundary.
    const critical=global.jStat.studentt.inv(.975,30);
    const plateauTarget=2+critical*.5;
    const uncertain={...model,coefficientCovariance:covariance.map((row,i)=>row.map((v,j)=>i<2&&j<2&&i===j?.25:0))};
    const result2=regression.evaluateXYPrediction(uncertain,{...request,target:plateauTarget});
    assert.equal(result2.status,'ok');
    assert.equal(result2.intervalStatus,'unavailable');
    assert.equal(result2.intervalReason,'nonlinear-confidence-set-unresolved');
    assert.equal(result2.confidenceSet,null);
    // Wide independent plateau uncertainty covers the entire physical domain.
    const wide={...model,coefficientCovariance:covariance.map((row,i)=>row.map((v,j)=>i<2&&j<2&&i===j?100:0))};
    const full=regression.evaluateXYPrediction(wide,request);
    assert.equal(full.intervalStatus,'available');
    assert.equal(full.confidenceSet.kind,xScale==='log10'?'all-real':'all-domain');
    assert.deepEqual(full.confidenceSet.intervals,[{lower:xScale==='log10'?'-infinity':0,upper:'+infinity'}]);
  });
