'use strict';
const assert=require('node:assert/strict');
global.window=global;
global.jStat=require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');
const regression=Shared.regressionTools;
const {cases}=require('../fixtures/regression-sigmoid-domain-oracle.json');
const raw=oracle=>oracle.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
const moments=oracle=>oracle.groups.map(([x,ys])=>{
  const mean=ys.reduce((sum,y)=>sum+y,0)/ys.length;
  return {x,moments:{n:ys.length,mean,M2:ys.reduce((sum,y)=>sum+(y-mean)**2,0)}};
});
const close=(actual,expected,tol,what)=>{
  assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tol,what+': '+actual+' != '+expected);
};
const byName=name=>cases.find(row=>row.name===name);

for(const oracle of cases){
  test(oracle.name+' raw, reversed and summary objective and prediction agree with independent SciPy',()=>{
    const options={mode:oracle.mode};
    const points=raw(oracle);
    const fits=[regression.fitRegression(points,options),
      regression.fitRegression(points.slice().reverse(),options),
      regression.fitSummaryRegression(moments(oracle),options)];
    for(const fit of fits){
      assert.ok(fit&&fit.ok!==false,fit?.message);
      assert.equal(fit.metrics.converged,true);
      assert.equal(fit.diagnostics.parameterIdentification,'locally-identified');
      assert.equal(fit.metrics.residualDf,oracle.df);
      close(fit.metrics.sse,oracle.sse,1e-8,'SSE');
      oracle.groups.forEach(([x],i)=>close(fit.predict(x),oracle.predictions[i],1e-4,'prediction'));
      // Weakly conditioned steep 5PL coordinates are more sensitive than the
      // predictions; the objective and curve tolerances are unchanged.
      const weak=oracle.name.startsWith('5PL steep');
      fit.coefficients.forEach((v,i)=>close(v,oracle.coefficients[i],weak?3e-4:5e-5,'coefficient '+i));
      if(oracle.name==='5PL small asymmetry') assert.ok(fit.coefficients[4]<.1);
      if(oracle.name==='5PL large asymmetry') assert.ok(fit.coefficients[4]>10);
      if(oracle.mode==='doseResponse5pl'){
        const basis=JSON.parse(JSON.stringify(regression.createSummary(fit))).predictionBasis;
        assert.deepEqual(basis,{kind:'dose-response-5pl',xScale:'log10',coefficients:fit.coefficients});
        assert.deepEqual(regression.createSummary(fit,{runtime:true}).predictionBasis,basis);
        assert.equal(basis.coefficients[2],fit.summary.parameters.LogLocation);
        oracle.groups.forEach(([x],i)=>{
          close(regression.predictFromBasis(basis,x),oracle.predictions[i],1e-4,'serialized prediction');
        });
        // Off-grid independent equation, not interpolation of curve samples.
        const x=(oracle.groups[2][0]+oracle.groups[3][0])/2;
        const [bottom,top,location,hill,asymmetry]=fit.coefficients;
        const expected=bottom+(top-bottom)/(1+10**((location-x)*hill))**asymmetry;
        close(regression.predictFromBasis(basis,x),expected,1e-10,'arbitrary X');
        assert.equal(regression.predictFromBasis(basis,x),fit.predict(x));
        const archived=JSON.parse(JSON.stringify(regression.createSummary(fit)));
        assert.deepEqual(archived.predictionGeometry,fit.predictionGeometry);
        assert.deepEqual(archived.predictionGeometry.support,{
          minX:Math.min(...oracle.groups.map(row=>row[0])),maxX:Math.max(...oracle.groups.map(row=>row[0]))
        });
        // The fit coordinates are independently validated above. Use the
        // analytic half-response equation as an independent inverse oracle.
        const half=bottom+(top-bottom)/2;
        const expectedX=location-Math.log10(Math.expm1(Math.LN2/asymmetry))/hill;
        for(const candidate of [fit,archived]){
          const solved=regression.evaluateXYPrediction(candidate,{
            direction:'inverse',target:half,allowExtrapolation:true
          });
          assert.equal(solved.status,'ok');
          close(solved.estimate,expectedX,1e-10,'5PL inverse half-response');
          const forward=regression.evaluateXYPrediction(candidate,{
            direction:'forward',target:expectedX,allowExtrapolation:true
          });
          assert.equal(forward.status,'ok');
          close(forward.estimate,half,1e-9,'5PL forward half-response');
        }
      }
    }
  });
  if(oracle.slopeProfile){
    test(oracle.name+' slope profile is not clipped and matches independent nuisance refits',()=>{
      const options={mode:oracle.mode,fitSpec:{parameterConfidenceMethod:'profile-likelihood'}};
      for(const fit of [regression.fitRegression(raw(oracle),options),regression.fitSummaryRegression(moments(oracle),options)]){
        assert.ok(fit&&fit.ok!==false,fit?.message);
        const row=fit.profileLikelihood.parameters.find(p=>p.term==='HillSlope');
        assert.equal(row.lowerStatus,'ok');
        assert.equal(row.upperStatus,'ok');
        close(row.lower,oracle.slopeProfile[0],3e-5,'profile lower');
        close(row.upper,oracle.slopeProfile[1],3e-5,'profile upper');
      }
    });
  }
}

test('explicit 3PL bounds solve the feasible nuisance directions without ordinary Wald inference',()=>{
  const oracle=byName('3PL steep rising');
  for(const [side,limit] of [['upper',10],['lower',17]]){
    const fit=regression.fitRegression(raw(oracle),{mode:oracle.mode,fitSpec:{parameters:{HillSlope:{[side]:limit}}}});
    assert.ok(fit);
    assert.equal(fit.coefficients[2],limit);
    close(fit.metrics.sse,oracle.constrained[limit].sse,1e-7,'constrained SSE');
    assert.equal(fit.diagnostics.parameterIdentification,'boundary-limited');
    assert.equal(fit.fitOutcome.covariance,'unavailable');
    assert.equal(fit.intervals,null);
    assert.equal(fit.summary.primaryParameter,null);
    assert.ok(fit.coefficientStats.filter(row=>!row.fixed).every(row=>row.estimateStatus==='representative'));
  }
  const fixed=regression.fitRegression(raw(oracle),{mode:oracle.mode,fitSpec:{parameters:{HillSlope:{fixed:true,value:16}}}});
  assert.equal(fixed.coefficients[2],16);
  assert.equal(fixed.freeParameterNames.includes('HillSlope'),false);
  assert.equal(fixed.coefficientStats.find(row=>row.term==='HillSlope').fixed,true);
});

test('serialized 5PL basis distinguishes the location from half-response and rejects invalid records',()=>{
  const basis={kind:'dose-response-5pl',xScale:'log10',coefficients:[2,10,.25,-1.1,2]};
  assert.equal(regression.predictFromBasis(basis,.25),4);
  const mid=regression.predictFromBasis(basis,.25-Math.log10(Math.sqrt(2)-1)/(-1.1));
  close(mid,6,1e-12,'half response');
  assert.equal(regression.predictFromBasis(basis,-1e6),10);
  assert.equal(regression.predictFromBasis(basis,1e6),2);
  assert.ok(Number.isNaN(regression.predictFromBasis({...basis,xScale:'raw-concentration'},1)));
  assert.ok(Number.isNaN(regression.predictFromBasis({...basis,coefficients:[2,10,.25,-1.1,0]},.25)));
  assert.ok(Number.isNaN(regression.predictFromBasis({...basis,coefficients:[2,10,.25,-1.1,null]},.25)));
});

test('5PL constraints use the strictly positive asymmetry domain, not the old search caps',()=>{
  for(const value of [.05,12]){
    const oracle=byName(value<1?'5PL small asymmetry':'5PL large asymmetry');
    const fitSpec={parameters:{Asymmetry:{fixed:true,value},HillSlope:{fixed:true,value:2}},
      initialValues:{Bottom:5,Top:90,LogLocation:.13}};
    const fit=regression.fitRegression(raw(oracle),{mode:oracle.mode,fitSpec});
    assert.ok(fit);
    assert.equal(fit.coefficients[4],value);
    assert.equal(fit.coefficients[3],2);
    assert.equal(fit.coefficientStats.find(row=>row.term==='Asymmetry').fixed,true);
    assert.ok(fit.metrics.sse<2);
  }
  for(const value of [0,-1]) assert.equal(regression.prepare5PLFitSpec({parameters:{Asymmetry:{fixed:true,value}}}).ok,false);
});

test('raw and summary concentration model domains agree',()=>{
  for(const mode of ['bindingCompetitive','enzymeKineticsInhibition']){
    const oracle=cases.find(row=>row.mode===mode);
    const points=raw(oracle);
    assert.equal(regression.fitRegression([{...points[0],x:-1},...points.slice(1)],{mode}),null);
    const summary=moments(oracle);
    assert.equal(regression.fitSummaryRegression([{...summary[0],x:-1},...summary.slice(1)],{mode}).ok,false);
  }
  for(const mode of ['doseResponse3pl','doseResponse5pl']){
    const oracle=cases.find(row=>row.mode===mode);
    const options={mode,fitSpec:{xScale:'raw-concentration'}};
    assert.equal(regression.fitRegression(raw(oracle),options),null);
    assert.equal(regression.fitSummaryRegression(moments(oracle),options).ok,false);
  }
});

test('grouped steep 3PL estimates the same physical shared slope above the old cap',()=>{
  const oracle=byName('3PL steep rising');
  const points=raw(oracle);
  const groups=[{label:'A',points},{label:'B',points:points.map(p=>({...p,y:2*p.y}))}];
  const fit=regression.fitGroupedRegression(groups,{mode:oracle.mode,
    fitSpec:{globalFit:{sharedParameters:['HillSlope'],compareCommonCurve:false,maxIterations:60}}});
  assert.ok(fit?.sharedFit,fit?.warnings?.join('; '));
  assert.equal(fit.separate.parameterCount,6);
  assert.equal(fit.sharedFit.parameterCount,5);
  close(fit.sharedFit.fixedValues.HillSlope,oracle.coefficients[2],1e-4,'shared slope');
  close(fit.sharedFit.sse,5*oracle.sse,1e-7,'shared objective');
  assert.ok(fit.sharedFit.series.every(entry=>entry.model.coefficients[2]===fit.sharedFit.fixedValues.HillSlope));
});

test('ill-conditioned 5PL returns a descriptive curve, not an unqualified primary estimate',()=>{
  const x=[.2,.4,.8,1.5,2.5,4,6,9,13,18],y=[4.3,8.8,16.8,28.1,42.3,58.5,73.3,86.2,94.1,98.2];
  const points=x.map((x,i)=>({x,y:y[i]}));
  const options={mode:'doseResponse5pl'};
  const fit=regression.fitRegression(points,options);
  assert.ok(fit);
  assert.ok(fit.metrics.sse<.368);
  assert.equal(fit.diagnostics.parameterIdentification,'ill-conditioned');
  assert.equal(fit.fitOutcome.covariance,'unavailable');
  assert.equal(fit.summary.primaryParameter,null);
  assert.ok(Number.isNaN(regression.projectRegressionMetrics(fit).m));
  assert.ok(fit.curveSamples.length>1);
  assert.ok(fit.coefficientStats.every(row=>row.estimateStatus==='representative'));
  const saved=JSON.parse(JSON.stringify(regression.createSummary(fit)));
  assert.equal(saved.summary.primaryParameter,null);
  assert.ok(saved.coefficientStats.every(row=>row.estimateStatus==='representative'));
});

