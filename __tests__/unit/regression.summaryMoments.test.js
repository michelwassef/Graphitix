const assert = require('node:assert/strict');
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');
const summary = require('../../js/shared/summaryData.js');
const regression = global.Shared.regressionTools;
const fixture = require('../fixtures/summary-regression-oracle.json');
const close = (actual, expected, tolerance=2e-7) => assert.ok(Number.isFinite(actual) && Math.abs(actual-expected)<=tolerance*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);
const schema = { layout:'xy',datasets:2,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true} };
const points = fixture.points;

for(const [mode, oracle] of Object.entries(fixture.models)){
  test(`summary ${mode}: SciPy oracle, original-scale SSE, covariance and CI/PI`,()=>{
    const result=regression.fitSummaryRegression(points,{mode});
    assert.equal(result.ok,true,result.message);
    assert.equal(result.inputKind,'entered-summary-moments-v1');
    assert.equal(result.metrics.sampleSize,fixture.groups.reduce((sum,group)=>sum+group[1].length,0));
    assert.equal(result.metrics.summaryPointCount,points.length);
    assert.equal(result.metrics.distinctXCount,6);
    assert.equal(result.metrics.degreesOfFreedom,oracle.df);
    for(const k of ['sse','sst','r2','modelF','modelP'])close(result.metrics[k],oracle[k]);
    result.coefficients.forEach((v,i)=>close(v,oracle.coefficients[i],1e-9));
    result.coefficientCovariance.forEach((row,i)=>row.forEach((v,j)=>close(v,oracle.covariance[i][j],1e-9)));
    result.coefficientStats.forEach((c,i)=>{close(c.standardError,oracle.se[i]);close(c.pValue,oracle.p[i]);close(c.ciLow,oracle.ciLow[i]);close(c.ciHigh,oracle.ciHigh[i]);});
    const l=result.diagnostics.lackOfFit;assert.ok(l.available);close(l.ssPureError,oracle.lof.pure);close(l.ssLackOfFit,oracle.lof.ss);close(l.fStatistic,oracle.lof.f);close(l.pValue,oracle.lof.p);assert.equal(l.dfPureError,oracle.lof.dfPure);assert.equal(l.dfLackOfFit,oracle.lof.dfLof);
    [result.intervals.samples[0],result.intervals.samples.at(-1)].forEach((row,i)=>Object.keys(oracle.bounds[i]).forEach(k=>close(row[k],oracle.bounds[i][k])));
    assert.equal(result.predictions.length,points.length);assert.ok(Number.isNaN(result.metrics.mae));assert.equal(result.diagnostics.runsTest.available,false);assert.ok(Number.isNaN(result.residuals.min));
    const saved=JSON.parse(JSON.stringify(regression.createSummary(result)));assert.equal(saved.inputKind,result.inputKind);assert.equal(saved.metrics.degreesOfFreedom,oracle.df);close(saved.metrics.modelP,oracle.modelP);
    // Independent observations appear only in this test oracle, never in the production summary path.
    const raw=fixture.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
    const rawFit=regression.fitRegression(raw,{mode});
    rawFit.coefficients.forEach((v,i)=>close(result.coefficients[i],v,1e-8));
    close(result.metrics.sse,rawFit.metrics.sse,1e-9);
    rawFit.coefficientStats.forEach((c,i)=>close(c.standardError,result.coefficientStats[i].standardError,1e-8));
  });
}

test('arbitrary-target linear inference is identical for raw, entered moments and serialized fit geometry',()=>{
  const raw=fixture.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const x=0.37;
  const n=raw.length, mx=raw.reduce((sum,p)=>sum+p.x,0)/n, my=raw.reduce((sum,p)=>sum+p.y,0)/n;
  const sxx=raw.reduce((sum,p)=>sum+(p.x-mx)**2,0);
  const slope=raw.reduce((sum,p)=>sum+(p.x-mx)*(p.y-my),0)/sxx;
  const estimate=my+slope*(x-mx);
  const variance=raw.reduce((sum,p)=>sum+(p.y-my-slope*(p.x-mx))**2,0)/(n-2);
  const critical=global.jStat.studentt.inv(.975,n-2);
  const half=critical*Math.sqrt(variance*(1/n+(x-mx)**2/sxx+1/3));
  for(const fit of [regression.fitRegression(raw,{fitSpec:{curveConfidenceLevel:90}}),
    regression.fitSummaryRegression(points,{fitSpec:{curveConfidenceLevel:90}})]){
    for(const model of [fit,JSON.parse(JSON.stringify(regression.createSummary(fit))),
      JSON.parse(JSON.stringify(regression.createSummary(fit,{runtime:true})))]){
      const forward=regression.evaluateLinearPrediction(model,{direction:'forward',target:x,interval:'prediction',newObservationCount:3});
      assert.equal(forward.status,'ok');assert.equal(forward.intervalStatus,'available');
      close(forward.estimate,estimate,1e-10);
      close(forward.confidenceSet.intervals[0].lower,estimate-half,1e-8);
      close(forward.confidenceSet.intervals[0].upper,estimate+half,1e-8);
      close(forward.confidenceLevel,95);
      const inverse=regression.evaluateLinearPrediction(model,{direction:'inverse',target:estimate,interval:'prediction',newObservationCount:3});
      close(inverse.estimate,x,1e-9);
      assert.equal(inverse.confidenceSet.kind,'bounded');
      for(const bound of Object.values(inverse.confidenceSet.intervals[0])){
        const residual=estimate-my-slope*(bound-mx);
        close(residual**2,critical**2*variance*(1/n+(bound-mx)**2/sxx+1/3),1e-8);
      }
      const mean=regression.evaluateLinearPrediction(model,{direction:'forward',target:x,interval:'mean'});
      assert.ok(mean.confidenceSet.intervals[0].lower>forward.confidenceSet.intervals[0].lower);
      assert.ok(mean.confidenceSet.intervals[0].upper<forward.confidenceSet.intervals[0].upper);
      assert.equal(regression.evaluateLinearPrediction(model,{direction:'forward',target:x,interval:'prediction',newObservationCount:0}).reason,'invalid-observation-count');
    }
  }
});

test('shared prediction reports retain explicit identity, unknown roles, independent fit and exact output witnesses',()=>{
  const raw=fixture.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const fitA=regression.fitRegression(raw);
  const fitB=regression.fitSummaryRegression(points);
  const dataset=(kind,columnIds)=>({datasetId:JSON.stringify(['xy-source-dataset-v1','raw',kind,columnIds]),
    sourceIdentity:'raw',sourceRevision:7,xColumnIds:[0],columnIds});
  const a=dataset('raw',[1]),b=dataset('summary',[2,3,4]),failed=dataset('raw',[5]);
  const series=[
    {datasetId:a.datasetId,sourceDataset:a,label:'duplicate label',model:fitA,predictionTargets:[{
      direction:'inverse',target:fitA.predict(0.37),sourceRow:9,sourceColumns:[1],newObservationCount:null,
      sourceDataset:a,sourceBinding:{rowId:42,xColumnIds:[],columnIds:[1]}}]},
    {datasetId:b.datasetId,sourceDataset:b,label:'duplicate label',model:fitB,predictionTargets:[]},
    {datasetId:failed.datasetId,sourceDataset:failed,model:null,predictionTargets:[]}
  ];
  const settings={enabled:true,includeUnknowns:true,forwardInterval:'mean',inverseInterval:'prediction',
    targets:[{id:'one',direction:'forward',target:0.37},{id:'two',direction:'forward',target:0.37}],
    datasetIds:[a.datasetId,b.datasetId,failed.datasetId]};
  const input={settings,series,fitSignature:'signed fit',sourceIdentity:'raw',sourceRevision:7};
  const report=regression.buildXYPredictionReport(input);
  assert.equal(report.status,'partial');assert.equal(report.outcomes.length,7);
  assert.deepEqual(report.outcomes.map(row=>[row.datasetId,row.identity.kind]),
    [[a.datasetId,'explicit'],[a.datasetId,'explicit'],[a.datasetId,'table'],[b.datasetId,'explicit'],[b.datasetId,'explicit'],[failed.datasetId,'explicit'],[failed.datasetId,'explicit']]);
  assert.equal(report.outcomes[0].identity.id,'one');assert.equal(report.outcomes[1].identity.id,'two');
  assert.equal(report.outcomes[2].intervalReason,'unknown-observation-count');
  close(report.outcomes[2].estimate,0.37,1e-8);
  close(report.outcomes[0].estimate,report.outcomes[3].estimate,1e-9);
  assert.equal(report.outcomes[5].reason,'unsupported-or-unverified-fit');
  assert.ok(regression.verifyXYPredictionReport(JSON.parse(JSON.stringify(report)),input));
  const tampered=JSON.parse(JSON.stringify(report));tampered.outcomes[0].estimate+=1;
  assert.equal(regression.verifyXYPredictionReport(tampered,input),false);
  assert.equal(regression.verifyXYPredictionReport(report,{...input,sourceRevision:8}),false);
  assert.equal(regression.verifyXYPredictionReport(report,{...input,sourceIdentity:'other'}),false);
  assert.throws(()=>regression.buildXYPredictionReport({...input,sourceRevision:8}),/current physical dataset/);
  assert.throws(()=>regression.buildXYPredictionReport({...input,sourceIdentity:'other'}),/current physical dataset/);
  assert.deepEqual(report.outcomes[2].identity,{kind:'table',rowId:42,xColumnIds:[0],columnIds:[1],direction:'inverse'});
  const relocated={...input,series:[{...series[0],predictionTargets:[{...series[0].predictionTargets[0],sourceRow:99,sourceColumns:[99]}]},...series.slice(1)]};
  assert.deepEqual(regression.buildXYPredictionReport(relocated),report);
  const unbound={...series[0],predictionTargets:[{...series[0].predictionTargets[0],sourceBinding:undefined}]};
  assert.throws(()=>regression.buildXYPredictionReport({...input,series:[unbound,...series.slice(1)]}),/target binding/);
  const foreign={...series[0],predictionTargets:[{...series[0].predictionTargets[0],sourceDataset:b}]};
  assert.throws(()=>regression.buildXYPredictionReport({...input,series:[foreign,...series.slice(1)]}),/target source/);
  assert.equal(regression.verifyXYPredictionReport(report,{...input,fitSignature:'other fit'}),false);
  const renamed={...input,series:series.map(entry=>({...entry,label:'renamed'}))};
  assert.ok(regression.verifyXYPredictionReport(report,renamed));
  const revised=regression.buildXYPredictionReport({...input,settings:{...settings,targets:[{...settings.targets[0],target:0.5}]}});
  assert.equal(revised.fitSignature,report.fitSignature);assert.notEqual(revised.signature,report.signature);
  assert.notEqual(revised.outcomes[0].estimate,report.outcomes[0].estimate);
  const moved=regression.buildXYPredictionReport({...input,series:[series[1],series[0],series[2]]});
  assert.deepEqual(moved,report);
  const deleted=regression.buildXYPredictionReport({...input,series:series.slice(1)});
  assert.deepEqual(deleted.missingDatasetIds,[a.datasetId]);
  assert.equal(deleted.outcomes[0].reason,'dataset-unavailable');
  assert.equal(deleted.outcomes[0].datasetId,a.datasetId);
  const projected=regression.projectXYPredictionRows(report);
  close(projected[0].lower,report.outcomes[0].confidenceSet.intervals[0].lower);
  assert.equal(projected[2].lower,null);
  assert.equal(projected[2].intervalStatus,'unavailable');
  assert.equal(projected[2].status,'ok');
  const matrix=regression.projectXYPredictionMatrix(report,series);
  const records=matrix.slice(1).map(row=>Object.fromEntries(matrix[0].map((key,i)=>[key,row[i]])));
  assert.equal(matrix.length,8);
  assert.ok(matrix.every(row=>row.length===matrix[0].length));
  assert.equal(records[0].Dataset,records[3].Dataset);
  assert.notEqual(records[0]['Dataset identity'],records[3]['Dataset identity']);
  assert.notEqual(records[0]['Target identity'],records[1]['Target identity']);
  assert.equal(records[2]['Estimate status'],'ok');
  assert.equal(records[2]['Interval status'],'unavailable');
  assert.equal(records[2]['Lower bound'],null);
  assert.equal(records[2].Reason,'unknown-observation-count');
  assert.equal(records[5].Estimate,null);
  assert.equal(records[5]['Estimate status'],'unavailable');
  assert.equal(records[5]['Dataset identity'],failed.datasetId);
  assert.equal(regression.projectXYPredictionMatrix(null).length,1);
  assert.equal(regression.buildXYPredictionReport({...input,settings:{...settings,enabled:false}}),null);
  const empty=regression.buildXYPredictionReport({...input,settings:{enabled:true}});
  assert.equal(empty.status,'empty');
  assert.throws(()=>regression.buildXYPredictionReport({...input,series:[series[0],series[0]]}),/ambiguous/);
  assert.throws(()=>regression.buildXYPredictionReport({...input,settings:{...settings,targets:[settings.targets[0],settings.targets[0]]}}),/duplicate/);
  assert.throws(()=>regression.buildXYPredictionReport({...input,series:[{...series[0],predictionTargets:undefined},...series.slice(1)]}),/Missing opted-in/);
  assert.throws(()=>regression.buildXYPredictionReport({...input,sourceRevision:null}),/source revision/);
  assert.throws(()=>regression.normalizeXYPredictionSettings({...settings,version:2}),/Unsupported/);
  assert.throws(()=>regression.normalizeXYPredictionSettings({...settings,confidenceLevel:'95'}),/confidence level/);
});

test('missing new-response sample count never implies a single observation',()=>{
  const raw=fixture.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const model=regression.fitRegression(raw);
  const request={direction:'forward',target:0.37,interval:'prediction'};
  const unknown=regression.evaluateLinearPrediction(model,{...request,newObservationCount:null});
  assert.equal(unknown.status,'ok');
  assert.equal(unknown.intervalStatus,'unavailable');
  assert.equal(unknown.intervalReason,'unknown-observation-count');
  assert.equal(unknown.confidenceSet,null);
  assert.equal(regression.evaluateLinearPrediction(model,request).newObservationCount,1);
  assert.equal(regression.evaluateLinearPrediction(model,{...request,newObservationCount:0}).reason,'invalid-observation-count');
  assert.equal(regression.evaluateLinearPrediction({...model,linearPredictionGeometry:{...model.linearPredictionGeometry,alpha:'0.05'}},request).reason,'unsupported-or-unverified-fit');
});

test('linear prediction uses admitted support and refuses unsupported or missing geometry',()=>{
  const raw=fixture.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const fit=regression.fitRegression(raw,{fitSpec:{range:{minX:0,maxX:2}}});
  assert.deepEqual(fit.linearPredictionGeometry.support,{minX:0,maxX:2});
  const request={direction:'forward',target:3,interval:'mean'};
  assert.equal(regression.evaluateLinearPrediction(fit,request).reason,'outside-fit-support');
  assert.equal(regression.evaluateLinearPrediction(fit,{...request,allowExtrapolation:true}).extrapolated,true);
  const old=regression.createSummary(fit);delete old.linearPredictionGeometry;
  assert.equal(regression.evaluateLinearPrediction(old,request).reason,'unsupported-or-unverified-fit');
  assert.equal(regression.evaluateLinearPrediction(regression.fitRegression(raw,{mode:'quadratic'}),request).reason,'unsupported-or-unverified-fit');
});

test('explicit linear display support samples admitted fit, axis or custom domain without changing inference',()=>{
  const raw=fixture.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const opts={mode:'linear',method:'ols',alpha:.05,fitSpec:{range:{minX:0,maxX:2},curveConfidenceLevel:90}};
  for(const live of [regression.fitRegression(raw,opts),regression.fitSummaryRegression(points,opts)]){
    for(const model of [live,JSON.parse(JSON.stringify(regression.createSummary(live)))]){
      const before=JSON.stringify(regression.createSummary(model));
      const axisDomain={minX:-3,maxX:5};
      const customDomain={minX:.25,maxX:1.75};
      for(const [mode,domain] of [['fitted',{minX:0,maxX:2}],['axis',axisDomain],['custom',customDomain]]){
        const display=regression.sampleLinearDisplaySupport(model,{mode,axisDomain,customDomain,sampleCount:5});
        assert.deepEqual(display.domain,domain);
        assert.equal(display.samples.length,5);
        assert.equal(display.samples[0].x,domain.minX);
        assert.equal(display.samples.at(-1).x,domain.maxX);
        for(const sample of display.samples){
          const request={direction:'forward',target:sample.x,confidenceLevel:90,allowExtrapolation:mode!=='fitted'};
          const ci=regression.evaluateLinearPrediction(model,{...request,interval:'mean'});
          const pi=regression.evaluateLinearPrediction(model,{...request,interval:'prediction',newObservationCount:1});
          close(sample.y,ci.estimate,1e-12);
          close(sample.ciLow,ci.confidenceSet.intervals[0].lower,1e-12);
          close(sample.ciHigh,ci.confidenceSet.intervals[0].upper,1e-12);
          close(sample.piLow,pi.confidenceSet.intervals[0].lower,1e-12);
          close(sample.piHigh,pi.confidenceSet.intervals[0].upper,1e-12);
        }
      }
      assert.equal(JSON.stringify(regression.createSummary(model)),before);
      assert.equal(regression.sampleLinearDisplaySupport(model,{mode:'legacy'}),null);
      assert.equal(regression.sampleLinearDisplaySupport(model,{mode:'custom',customDomain:{minX:2,maxX:1}}),null);
      assert.equal(regression.sampleLinearDisplaySupport(model,{mode:'fitted',sampleCount:0}),null);
      const withoutIntervals={...model,intervals:null};
      assert.ok(regression.sampleLinearDisplaySupport(withoutIntervals,{mode:'fitted',sampleCount:2}).samples
        .every(sample=>Number.isFinite(sample.y)&&!Object.hasOwn(sample,'ciLow')));
    }
  }
  assert.equal(regression.sampleLinearDisplaySupport(regression.fitRegression(raw,{mode:'quadratic'}),{mode:'fitted'}),null);
});

test('weak linear inverse confidence sets are unbounded rather than clipped or sorted into false intervals',()=>{
  const raw=[{x:-2,y:2},{x:-1,y:-2},{x:0,y:1},{x:1,y:-2},{x:2,y:3}];
  const fit=regression.fitRegression(raw,{mode:'linear'});
  const request={direction:'inverse',target:fit.predict(0),interval:'mean'};
  const result=regression.evaluateLinearPrediction(fit,request);
  assert.equal(result.status,'ok');
  assert.equal(result.confidenceSet.kind,'all-real');
  assert.deepEqual(result.confidenceSet.intervals,[{lower:'-infinity',upper:'+infinity'}]);
  assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
  const outside=regression.evaluateLinearPrediction(fit,{...request,target:20,allowExtrapolation:true});
  assert.equal(outside.confidenceSet.kind,'disjoint');
  assert.equal(outside.confidenceSet.intervals[0].lower,'-infinity');
  assert.equal(outside.confidenceSet.intervals[1].upper,'+infinity');
  assert.ok(outside.confidenceSet.intervals[0].upper<outside.confidenceSet.intervals[1].lower);
  const flat=regression.fitRegression([{x:-1,y:2},{x:0,y:1},{x:1,y:2}],{mode:'linear'});
  assert.equal(regression.evaluateLinearPrediction(flat,{...request,target:2}).reason,'no-unique-inverse');
});

test('independent OLS curve confidence preserves coefficient and derived parameter uncertainty in raw and summary fits',()=>{
  const raw=fixture.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  for(const mode of ['linear','linearThroughOrigin','quadratic','cubic']){
    for(const fit of [opts=>regression.fitRegression(raw,opts),opts=>regression.fitSummaryRegression(points,opts)]){
      const base=fit({mode,fitSpec:{confidenceLevel:95}});
      const curve=fit({mode,fitSpec:{confidenceLevel:95,curveConfidenceLevel:90}});
      const coupled=fit({mode,fitSpec:{confidenceLevel:90}});
      assert.ok(base&&curve&&coupled);
      assert.deepEqual(curve.coefficients,base.coefficients);
      assert.deepEqual(curve.coefficientStats,base.coefficientStats);
      assert.deepEqual(curve.coefficientCovariance,base.coefficientCovariance);
      assert.deepEqual(curve.intervals.samples,coupled.intervals.samples);
      close(curve.intervals.alpha,.1);
      assert.deepEqual(regression.computeDerivedLinearStats(curve),regression.computeDerivedLinearStats(base));
      const saved=JSON.parse(JSON.stringify(regression.createSummary(curve)));
      assert.equal(saved.fitSpec.curveConfidenceLevel,90);close(saved.fitSpec.alpha,.05);
      close(saved.intervals.alpha,.1);
      assert.deepEqual(regression.computeDerivedLinearStats(saved),regression.computeDerivedLinearStats(regression.createSummary(base)));
    }
  }
  assert.equal(regression.fitRegression(raw,{mode:'linear',method:'huber',fitSpec:{curveConfidenceLevel:90}}),null);
  for(const value of [0,100,'90',NaN]){
    assert.equal(regression.fitRegression(raw,{mode:'linear',fitSpec:{curveConfidenceLevel:value}}),null);
    assert.equal(regression.fitSummaryRegression(points,{mode:'linear',fitSpec:{curveConfidenceLevel:value}}).ok,false);
  }
  assert.equal(regression.fitSummaryRegression(points,{mode:'onePhaseDecay',fitSpec:{curveConfidenceLevel:90}}).ok,false);
  assert.deepEqual(regression.curveConfidenceFitSpec('onePhaseDecay','ols',90),{});
  assert.deepEqual(regression.curveConfidenceFitSpec('linear','ols',null),{});
  assert.deepEqual(regression.curveConfidenceFitSpec('linear','ols','90'),{curveConfidenceLevel:90});
});

test('summary regression fails closed on unsupported estimators, invalid moments, rank and range',()=>{
  for(const opts of [{mode:'exponential'},{mode:'logistic'},{mode:'linear',method:'wls'},{mode:'linear',method:'huber'},{mode:'linear',fitSpec:{parameterConfidenceMethod:'profile-likelihood'}},{mode:'linear',fitSpec:{parameters:{Slope:{fixed:true}}}},{mode:'linear',fitSpec:{globalFit:{enabled:true}}},{mode:'linear',fitSpec:{range:{minX:2,maxX:1}}},{mode:'linear',fitSpec:{range:{minX:50}}},{mode:'cubic',fitSpec:{range:{minX:-2,maxX:0}}}])assert.equal(regression.fitSummaryRegression(points,opts).ok,false,JSON.stringify(opts));
  for(const bad of [{n:1,mean:1,M2:1},{n:0,mean:1,M2:0},{n:2.5,mean:1,M2:0},{n:2,mean:NaN,M2:0},{n:2,mean:1,M2:-1},null])assert.equal(regression.fitSummaryRegression([...points,{x:5,moments:bad}]).ok,false);
  assert.equal(regression.fitSummaryRegression(points.map(p=>({...p,x:1}))).ok,false);
  assert.equal(regression.fitSummaryRegression([{x:1,moments:{mean:2,n:3,M2:0}},{x:2,moments:{mean:4,n:3,M2:0}}]).ok,false);
  const range=regression.fitSummaryRegression(points,{fitSpec:{range:{minX:0,maxX:2},confidenceLevel:90}});assert.ok(range.ok,range.message);assert.equal(range.domain.minX,0);assert.equal(range.domain.maxX,2);assert.equal(range.metrics.summaryPointCount,4);close(range.intervals.alpha,.1);
});

test('source projection uses entered roles, owner identities and excludes incomplete records explicitly',()=>{
  const matrix=[['X','A','','','A','',''],[1,10,2,4,11,3,5],[2,20,4,5,21,1,2],[3,30,2,6,'','',''],['','','','','','','']];
  const snap={schema,matrix,rowIds:[0,11,12,13,14],columnIds:[0,21,22,23,24,25,26]};
  assert.ok(summary.supportsXYMeanRegression('line',schema));assert.ok(summary.supportsXYMeanRegression('scatter',schema));assert.equal(summary.supportsXYMeanRegression('box',schema),false);
  const a=summary.xyMeanInput(snap,'line');assert.deepEqual(a.series.map(s=>[s.id,s.name,s.points.length]),[[21,'A',3],[24,'A',2]]);assert.equal(a.series[0].points[0].moments.mean,10);assert.equal(a.series[0].points[0].moments.n,4);close(a.series[0].points[0].moments.M2,12,1e-12);assert.equal(a.series[0].points[0].sourceRowId,11);
  const broken={...snap,isExcluded:(r,c)=>r===1&&c===2};const b=summary.xyMeanInput(broken,'scatter');
  assert.equal(b.series[0].points[0].moments.M2,null);
  assert.deepEqual(b.series[0].invalidRows,[]);
  const failed=regression.fitSummarySeries(b.series.map(s=>({...s,sourceIndex:s.datasetIndex})));
  assert.equal(failed.results.get(0).ok,false);
  assert.equal(failed.results.get(1).ok,true);
  const filtered=summary.xyMeanInput({...broken,rowOrder:[3,2]},'scatter');assert.deepEqual(filtered.series[0].points.map(p=>p.sourceRow),[2,3]);
  const excluded=summary.xyMeanInput({...snap,isExcluded:(r,c)=>r===1&&c===1},'line');assert.deepEqual(excluded.series[0].points.map(p=>p.sourceRow),[2,3]);
  const semMatrix=matrix.map((row,i)=>i===0?row:row.map((v,j)=>[2,5].includes(j)&&typeof v==='number'?v/Math.sqrt(row[j+1]):v));
  const sem=summary.xyMeanInput({...snap,matrix:semMatrix,schema:{...schema,format:{...schema.format,uncertainty:'sem'}}},'line');sem.series.forEach((entry,i)=>entry.points.forEach((p,j)=>close(p.moments.M2,a.series[i].points[j].moments.M2,1e-12)));
  const labelled={schema:{...schema,layout:'xy-labelled'},matrix:matrix.map((row,i)=>['Label',...row].map((v,j)=>j===0&&i>0?'P'+i:v))};
  const c=summary.xyMeanInput(labelled,'scatter');assert.deepEqual(c.series.map(s=>s.points.length),[3,2]);
});

test('singleton XY summaries contribute exactly one observed response',()=>{
  const matrix=[['X','A','',''],[0,1,.25,1],[1,3,1,3],[2,4,'',1],[3,7,0,2]];
  const schema={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const input=summary.xyMeanInput({schema,matrix},'scatter');
  const moments=input.series[0].points.map(p=>p.moments);
  assert.deepEqual(moments.map(({mean,n})=>({mean,n})),[{mean:1,n:1},{mean:3,n:3},{mean:4,n:1},{mean:7,n:2}]);
  assert.equal(moments[0].M2,0);
  close(moments[1].M2,2,1e-12);
  assert.equal(moments[2].M2,0);
  assert.equal(moments[3].M2,0);
  const fitted=regression.fitSummaryRegression(input.series[0].points);
  const raw=regression.fitRegression([{x:0,y:1},{x:1,y:2},{x:1,y:3},{x:1,y:4},{x:2,y:4},{x:3,y:7},{x:3,y:7}],{mode:'linear'});
  assert.ok(fitted.ok,fitted.message);
  fitted.coefficients.forEach((value,i)=>close(value,raw.coefficients[i],1e-10));
  close(fitted.metrics.sse,raw.metrics.sse,1e-10);
  assert.equal(fitted.metrics.degreesOfFreedom,5);
});

for(const [mode,oracle] of Object.entries(fixture.nonlinear)){
  test(`summary ${mode}: nonlinear OLS and local Jacobian covariance match SciPy raw-data oracle`,()=>{
    const defaultFit=regression.fitSummaryRegression(oracle.points,{mode});
    assert.ok(defaultFit.ok,defaultFit.message);
    defaultFit.coefficients.forEach((v,i)=>close(v,oracle.coefficients[i],2e-4));
    const fit=regression.fitSummaryRegression(oracle.points,{mode,tolerance:1e-11});
    assert.ok(fit.ok,fit.message);assert.equal(fit.metrics.degreesOfFreedom,oracle.df);
    assert.equal(fit.metrics.sampleSize,oracle.df+oracle.coefficients.length);
    for(const k of ['sse','sst','r2'])close(fit.metrics[k],oracle[k],1e-7);
    fit.coefficients.forEach((v,i)=>close(v,oracle.coefficients[i],2e-5));
    fit.coefficientCovariance.forEach((row,i)=>row.forEach((v,j)=>close(v,oracle.covariance[i][j],2e-5)));
    fit.coefficientStats.slice(0,oracle.coefficients.length).forEach((row,i)=>{close(row.standardError,oracle.se[i],2e-5);close(row.ciLow,oracle.ciLow[i],2e-5);close(row.ciHigh,oracle.ciHigh[i],2e-5);});
    [fit.intervals.samples[0],fit.intervals.samples.at(-1)].forEach((row,i)=>Object.keys(oracle.bounds[i]).forEach(k=>close(row[k],oracle.bounds[i][k],2e-5)));
    assert.equal(fit.diagnostics.jarqueBera,undefined);assert.ok(Number.isNaN(fit.metrics.mae));assert.ok(Number.isNaN(fit.metrics.adjR2));
    // Within-cell variance cannot change the optimizer's solution or its
    // convergence criterion, but it must increase inferential variance.
    const larger=oracle.points.map(p=>({...p,moments:{...p.moments,M2:4*p.moments.M2}}));
    const fit2=regression.fitSummaryRegression(larger,{mode,tolerance:1e-11});assert.ok(fit2.ok,fit2.message);
    assert.deepEqual(fit2.coefficients,fit.coefficients);close(fit2.metrics.sse-fit.metrics.sse,3*oracle.points.reduce((s,p)=>s+p.moments.M2,0));assert.ok(fit2.coefficientStats[0].standardError>fit.coefficientStats[0].standardError);
    assert.equal(regression.fitSummaryRegression(oracle.points.slice(0,3),{mode}).ok,false);
  });
}

test('entered summary fit outcomes are independent and keyed by physical dataset index', () => {
  const series = [
    { sourceIndex: 0, name: 'Same', points },
    { sourceIndex: 3, name: 'Same', points: points.map(p => ({ ...p, moments: { ...p.moments, mean: -p.moments.mean } })) }
  ];
  const fit = regression.fitSummarySeries(series, { mode: 'quadratic' });
  assert.equal(fit.ok, true, fit.message);
  assert.deepEqual([...fit.results.keys()], [0, 3]);
  fit.results.get(0).coefficients.forEach((value, i) => close(value, -fit.results.get(3).coefficients[i]));
  assert.equal(fit.results.get(0).metrics.parameterCount, 3);
  assert.equal(fit.results.get(0).metrics.inferenceAvailable, true);
  const rejected = regression.fitSummarySeries([series[0], { ...series[1], points: points.slice(0, 1) }], { mode: 'quadratic' });
  assert.equal(rejected.ok, true);
  assert.deepEqual(rejected.results.get(0).coefficients,fit.results.get(0).coefficients);
  assert.equal(rejected.results.get(3).ok,false);
  assert.equal(rejected.results.get(3).fitOutcome.estimation,"failed");
  assert.equal(regression.fitSummarySeries([series[0], series[0]], { mode: 'linear' }).ok, false);
});

test('reciprocal slope confidence interval is only bounded when slope CI excludes zero', () => {
  const derived = (estimate, ciLow, ciHigh) => regression.computeDerivedLinearStats({ mode: 'linear',
    coefficientStats: [{ term: 'Slope', estimate, ciLow, ciHigh }], summary: { intercept: 1 } });
  assert.equal(derived(1, -1, 3).reciprocalSlopeCi, null);
  assert.equal(derived(1, 0, 3).reciprocalSlopeCi, null);
  assert.deepEqual(derived(2, 1, 4).reciprocalSlopeCi, { low: 0.25, high: 1 });
  assert.deepEqual(derived(-2, -4, -1).reciprocalSlopeCi, { low: -1, high: -0.25 });
});

test('dose-response admission enforces its input domain and actual parameter count', () => {
  for(const mode of ['doseResponse3pl','doseResponse4pl']){
    const oracle=fixture.nonlinear[mode];
    assert.equal(regression.summaryRegressionUsesLogConcentration(mode),true);
    assert.equal(regression.fitSummaryRegression(oracle.points,{mode,fitSpec:{xScale:'raw-concentration'}}).ok,false);
    assert.equal(regression.fitSummaryRegression(oracle.points.slice(0,oracle.coefficients.length),{mode}).ok,false);
    const increasing=oracle.points.map(p=>({...p,x:-p.x}));
    const fit=regression.fitSummaryRegression(increasing,{mode});
    assert.ok(fit.ok,fit.message);
    close(fit.coefficients.at(-1),-oracle.coefficients.at(-1),2e-5);
    close(fit.coefficients.at(-2),-oracle.coefficients.at(-2),2e-5);
    close(fit.metrics.sse,oracle.sse,1e-7);
  }
  for(const mode of ['bindingSaturation','bindingCompetitive','enzymeKineticsSubstrate','enzymeKineticsInhibition']){
    const oracle=fixture.nonlinear[mode];
    const invalid=[{...oracle.points[0],x:-1},...oracle.points.slice(1)];
    assert.match(regression.fitSummaryRegression(invalid,{mode}).message,/nonnegative/);
  }
  assert.equal(regression.supportsSummaryRegression('doseResponse5pl'),true);
});

test('4PL preserves sample-count alignment, input-order predictions and the variance-independent optimum', () => {
  const {points}=fixture.nonlinear.doseResponse4pl;
  const opts={mode:'doseResponse4pl'};
  const baseline=regression.fitSummaryRegression(points,opts);
  assert.ok(baseline.ok,baseline.message);
  const shuffled=[3,0,6,2,5,1,4].map(i=>points[i]);
  const permuted=regression.fitSummaryRegression(shuffled,opts);
  assert.ok(permuted.ok,permuted.message);
  assert.deepEqual(permuted.coefficients,baseline.coefficients);
  shuffled.forEach((p,i)=>close(permuted.predictions[i],baseline.predict(p.x),1e-12));
  const inflated=regression.fitSummaryRegression(points.map(p=>({...p,moments:{...p.moments,M2:1e12*p.moments.M2}})),opts);
  assert.ok(inflated.ok,inflated.message);
  assert.deepEqual(inflated.coefficients,baseline.coefficients);
  assert.ok(inflated.metrics.syx>baseline.metrics.syx);
  const extreme=inflated.coefficientStats.find(row=>row.term==='IC50');
  assert.ok(Number.isNaN(extreme.ciHigh) && Number.isNaN(extreme.ciLow));
  assert.ok(inflated.warnings.some(message=>message.includes('outside the representable numeric range')));
  const invalid=points.map(p=>({...p,moments:{...p.moments,mean:3}}));
  assert.equal(regression.fitSummaryRegression(invalid,opts).ok,false);
});

test('derived IC50 is a monotone transformed interval, not a duplicated LogIC50 null test', () => {
  const {points,groups}=fixture.nonlinear.doseResponse4pl;
  for(const model of [regression.fitSummaryRegression(points,{mode:'doseResponse4pl'}),
    regression.fitRegression(groups.flatMap(([x,ys])=>ys.map(y=>({x,y}))),{mode:'doseResponse4pl'})]){
    const log=model.coefficientStats.find(row=>row.term==='LogIC50');
    const ic=model.coefficientStats.find(row=>row.term==='IC50');
    close(ic.estimate,10**log.estimate,1e-12);
    close(ic.ciLow,10**log.ciLow,1e-12);close(ic.ciHigh,10**log.ciHigh,1e-12);
    assert.ok(Number.isNaN(ic.tStatistic));assert.ok(Number.isNaN(ic.pValue));
    assert.ok(Number.isNaN(log.pValue));assert.ok(Number.isNaN(log.tStatistic));
  }
});

test('5PL half response is a joint transformation, with covariance-based log limits', () => {
  const {points,groups,halfResponse:o}=fixture.nonlinear.doseResponse5pl;
  const raw=groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const labels=['Bottom','Top','LogLocation','HillSlope','Asymmetry'];
  for(const fit of [regression.fitSummaryRegression(points,{mode:'doseResponse5pl',tolerance:1e-11}),
    regression.fitRegression(raw,{mode:'doseResponse5pl',tolerance:1e-11})]){
    assert.ok(fit?.metrics?.inferenceAvailable,fit?.warnings?.join('; '));
    assert.deepEqual(fit.fittedParameterNames,labels);
    assert.deepEqual(fit.coefficientStats.slice(0,5).map(row=>row.term),labels);
    const log=fit.coefficientStats.find(row=>row.term==='LogIC50');
    const ic=fit.coefficientStats.find(row=>row.term==='IC50');
    for(const [row,expected] of [[log,[o.log,o.logSE,o.logLow,o.logHigh]],[ic,[o.value,o.se,o.low,o.high]]]){
      ['estimate','standardError','ciLow','ciHigh'].forEach((k,i)=>close(row[k],expected[i],2e-5));
      assert.equal(row.derived,true);assert.ok(Number.isNaN(row.tStatistic));assert.ok(Number.isNaN(row.pValue));
    }
    const [bottom,top,location]=fit.coefficients;
    assert.ok(Math.abs(log.estimate-location)>0.1);
    close(fit.predict(log.estimate),(bottom+top)/2,1e-12);
    assert.equal(fit.summary.parameters.LogLocation,location);
    assert.equal(fit.summary.primaryParameter.value,ic.estimate);
    assert.equal(fit.metrics.parameterCount,5);
    const saved=JSON.parse(JSON.stringify(regression.createSummary(fit)));
    assert.deepEqual(saved.fittedParameterNames,labels);assert.equal(saved.coefficientStats.at(-1).derived,true);
  }
  const ascending=regression.fitSummaryRegression(points.map(p=>({...p,x:-p.x})),{mode:'doseResponse5pl',tolerance:1e-11});
  assert.ok(ascending.ok,ascending.message);
  close(ascending.summary.parameters.LogIC50,-o.log,2e-5);
  close(ascending.summary.parameters.IC50,1/o.value,2e-5);
  close(ascending.predict(ascending.summary.parameters.LogIC50),(ascending.coefficients[0]+ascending.coefficients[1])/2,1e-12);
  const inflated=regression.fitSummaryRegression(points.map(p=>({...p,moments:{...p.moments,M2:1e8*p.moments.M2}})),{mode:'doseResponse5pl'});
  assert.ok(inflated.ok,inflated.message);
  assert.ok(Number.isFinite(inflated.summary.parameters.IC50));
  assert.ok(Number.isNaN(inflated.coefficientStats.at(-1).ciLow));
  assert.ok(Number.isNaN(inflated.coefficientStats.at(-1).ciHigh));
  assert.equal(regression.fitSummaryRegression(points,{mode:'doseResponse5pl',fitSpec:{xScale:'raw-concentration'}}).ok,false);
  assert.equal(regression.fitSummaryRegression(points,{mode:'doseResponse5pl',fitSpec:{fixedParameters:{Asymmetry:true}}}).ok,false);
  assert.equal(regression.fitSummaryRegression(points,{mode:'doseResponse5pl',fitSpec:{bounds:{lower:[0,0,0,0,0]}}}).ok,false);
});

test('5PL legacy named settings preserve the location coordinate; new derived constraints fail closed',()=>{
  const {groups,coefficients}=fixture.nonlinear.doseResponse5pl;
  const raw=groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const location=coefficients[2];
  const old={initialValues:{LogIC50:location},parameters:{LogIC50:{value:location,fixed:true}}};
  const oldCopy=JSON.parse(JSON.stringify(old));
  const prepared=regression.prepare5PLFitSpec(old);
  assert.ok(prepared.ok,prepared.message);assert.ok(prepared.migrated);assert.deepEqual(old,oldCopy);
  assert.deepEqual(prepared.value.initialValues,{LogLocation:location});
  assert.deepEqual(prepared.value.parameters,{LogLocation:{value:location,fixed:true}});
  assert.deepEqual(regression.prepare5PLFitSpec(prepared.value).value,prepared.value);
  const legacy=regression.fitRegression(raw,{mode:'doseResponse5pl',fitSpec:old});
  const canonical=regression.fitRegression(raw,{mode:'doseResponse5pl',fitSpec:prepared.value});
  assert.equal(legacy.coefficients[2],location);assert.deepEqual(legacy.coefficients,canonical.coefficients);
  assert.deepEqual(legacy.predictions,canonical.predictions);assert.notEqual(legacy.summary.parameters.LogIC50,location);
  assert.ok(legacy.warnings.some(w=>w.includes('migrated')));
  const shared=regression.prepare5PLFitSpec({globalFit:{enabled:true,sharedParameters:['IC50','HillSlope']}});
  assert.deepEqual(shared.value.globalFit.sharedParameters,['LogLocation','HillSlope']);
  const flags=regression.prepare5PLFitSpec({fixedParameters:{LogIC50:true}});
  assert.deepEqual(flags.value.fixedParameters,{LogLocation:true});
  for(const spec of [{initialValues:{LogLocation:1,LogIC50:2}},{initialValues:{LogIC50:1,2:2}},
    {parameterSemantics:regression.fivePLParameterSemantics,parameters:{LogIC50:{fixed:true,value:1}}},
    {parameterSemantics:regression.fivePLParameterSemantics,globalFit:{sharedParameters:['IC50']}},
    {initialValues:{IC50:1}}]){
    assert.equal(regression.prepare5PLFitSpec(spec).ok,false);
    assert.equal(regression.fitRegression(raw,{mode:'doseResponse5pl',fitSpec:spec}),null);
  }
  const profile=regression.fitRegression(raw,{mode:'doseResponse5pl',fitSpec:{parameterConfidenceMethod:'profile-likelihood'}});
  assert.ok(profile);assert.ok(Number.isNaN(profile.coefficientStats.at(-1).ciLow));
  assert.ok(Number.isNaN(profile.coefficientStats.at(-1).ciHigh));
  assert.match(profile.warnings.join('; '),/joint constrained profiling/);
  assert.equal(regression.resultContractVersion('doseResponse5pl'),'5pl-sigmoid-domain-v12');
});

test('5PL shared raw location constraints count fitted coordinates, never derived rows',()=>{
  const raw=fixture.nonlinear.doseResponse5pl.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
  const series=[{label:'A',points:raw},{label:'B',points:raw.map(p=>({...p,y:p.y+10}))}];
  const fit=regression.fitGroupedRegression(series,{mode:'doseResponse5pl',fitSpec:{globalFit:{sharedParameters:['IC50'],maxIterations:30}}});
  assert.deepEqual(fit.globalSpec.sharedParameters,['LogLocation']);
  assert.equal(fit.separate.parameterCount,10);assert.equal(fit.commonCurve.parameterCount,5);assert.equal(fit.sharedFit.parameterCount,9);
  assert.equal(fit.sharedFit.series[0].model.coefficients[2],fit.sharedFit.series[1].model.coefficients[2]);
  assert.equal(regression.fitGroupedRegression(series,{mode:'doseResponse5pl',fitSpec:{parameterSemantics:regression.fivePLParameterSemantics,globalFit:{sharedParameters:['IC50']}}}),null);
});

// The independent reference uses individual observations only in the test.
// The production summary fit receives nothing but the three sufficient moments.
for(const [direction, oracle] of Object.entries(require('../fixtures/summary-4pl-profile-oracle.json').cases)){
  test(`concentration 4PL ${direction}: exact zero, independent SciPy profile limits and raw/summary parity`,()=>{
    const raw=oracle.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})));
    const moments=oracle.groups.map(([x,ys])=>{
      const mean=ys.reduce((s,y)=>s+y,0)/ys.length;
      return {x,moments:{n:ys.length,mean,M2:ys.reduce((s,y)=>s+(y-mean)**2,0)}};
    });
    const opts={mode:'doseResponse4pl',fitSpec:{xScale:'raw-concentration',parameterConfidenceMethod:'profile-likelihood'}};
    const fit=regression.fitSummaryRegression(moments,opts);
    assert.ok(fit.ok,fit.message);
    const individual=regression.fitRegression(raw,opts);
    for(const model of [fit,individual]){
      assert.equal(model.profileLikelihood.status,'complete');
      assert.equal(model.metrics.sampleSize-4,oracle.df);
      close(model.metrics.sse,oracle.sse,2e-6);
      model.coefficients.forEach((v,i)=>close(v,oracle.coefficients[i],2e-5));
      model.coefficientStats.slice(0,4).forEach((row,i)=>{
        close(row.standardError,oracle.se[i],3e-4);
        close(row.ciLow,oracle.profile[i][0],5e-4);
        close(row.ciHigh,oracle.profile[i][1],5e-4);
      });
      assert.equal(model.predict(0),model.coefficients[direction==='increasing'?0:1]);
      assert.equal(model.intervals.samples[0].x,0);
      assert.ok(model.intervals.samples.every(p=>Number.isFinite(p.y)&&Number.isFinite(p.ciLow)&&Number.isFinite(p.ciHigh)));
    }
    const inflated=regression.fitSummaryRegression(moments.map(p=>({...p,moments:{...p.moments,M2:4*p.moments.M2}})),opts);
    assert.ok(inflated.ok,inflated.message);
    assert.deepEqual(inflated.coefficients,fit.coefficients);
    for(let i=0;i<4;i++){
      assert.ok(inflated.coefficientStats[i].ciLow<fit.coefficientStats[i].ciLow);
      assert.ok(inflated.coefficientStats[i].ciHigh>fit.coefficientStats[i].ciHigh);
    }
    assert.equal(regression.fitSummaryRegression([{...moments[0],x:-1},...moments.slice(1)],opts).ok,false);
    assert.equal(regression.summaryRegressionUsesLogConcentration('doseResponse4pl','raw-concentration'),false);
    assert.equal(regression.summaryRegressionUsesLogConcentration('doseResponse4pl','log10'),true);
  });
}


test('rank-deficient nonlinear curve is descriptive, not an inferential parameter fit',()=>{
  const rankDeficient=[{"x":1.4996870826184039,"moments":{"mean":2.255,"n":3,"M2":0.8166420000000001}},{"x":1,"moments":{"mean":2.066,"n":3,"M2":0.7564500000000002}},{"x":0.49968708261840383,"moments":{"mean":3.22,"n":3,"M2":1.9286480000000001}},{"x":0,"moments":{"mean":3.289,"n":3,"M2":1.1100500000000002}},{"x":-0.5003129173815961,"moments":{"mean":2.814,"n":3,"M2":1.158242}},{"x":-9,"moments":{"mean":0,"n":4,"M2":0}}];
  const boundaryLimited=[{"x":1.4996870826184039,"moments":{"mean":-0.363,"n":3,"M2":2.2812480000000006}},{"x":1,"moments":{"mean":0.476,"n":3,"M2":5.725728000000001}},{"x":0.49968708261840383,"moments":{"mean":-0.351,"n":3,"M2":0.9275220000000002}},{"x":0,"moments":{"mean":-1.735,"n":3,"M2":5.4912980000000005}},{"x":-0.5003129173815961,"moments":{"mean":1.425,"n":3,"M2":0.7442000000000001}},{"x":-9,"moments":{"mean":0,"n":4,"M2":0}}];
  const opts={mode:'doseResponse4pl',fitSpec:{xScale:'log10',observationUnit:'individual',parameters:{Bottom:{fixed:true,value:0}}}};
  const result=regression.fitSummaryRegression(rankDeficient,opts);
  assert.ok(result.ok,result.message);
  assert.equal(result.fitOutcome.estimation,'estimated');
  assert.equal(result.fitOutcome.parameterIdentification,'rank-deficient');
  assert.equal(result.fitOutcome.covariance,'unavailable');
  assert.equal(result.fitOutcome.curveIntervals,'unavailable');
  assert.equal(result.coefficientCovariance,null);
  assert.equal(result.intervals,null);
  assert.equal(result.metrics.inferenceAvailable,false);
  assert.equal(result.summary.primaryParameter,null);
  assert.equal(result.summary.equation,null);
  assert.deepEqual(result.coefficientStats.map(row=>[row.term,row.fixed,row.estimate]),[['Bottom',true,0]]);
  assert.ok(result.curveSamples.length>2);
  assert.ok(result.curveSamples.every(row=>Number.isFinite(row.x)&&Number.isFinite(row.y)));
  close(result.metrics.sse,9.448484400000002,1e-10);
  const persisted=JSON.parse(JSON.stringify(regression.createSummary(result)));
  assert.deepEqual(persisted.fitOutcome,result.fitOutcome);
  assert.equal(persisted.coefficientStats[0].fixed,true);
  assert.equal(persisted.coefficientStats[0].ciLow,null);
  assert.equal(persisted.coefficientCovariance,null);
  const rejected=regression.fitSummaryRegression(boundaryLimited,opts);
  assert.equal(rejected.ok,false);
  assert.equal(rejected.fitOutcome.parameterIdentification,'boundary-limited');
  assert.equal(rejected.coefficients,undefined);
  assert.match(rejected.message,/internal optimizer bound/);
  const batch=regression.fitSummarySeries([{sourceIndex:4,name:'A',points:boundaryLimited},{sourceIndex:9,name:'A',points:rankDeficient}],opts);
  assert.ok(batch.ok);
  assert.equal(batch.results.get(4).ok,false);
  assert.deepEqual(batch.results.get(9).coefficients,result.coefficients);
});


test('mean-unit summary fits ignore absent uncertainty and N without inventing individual moments',()=>{
  const matrix=[['X','A','','','B','',''],[0,2,'','',4,1,3],[1,4.2,-1,'bad',6,1,3],[2,5.7,2,4,8.2,1,3],[3,8.1,'','',10.1,1,3]];
  const input=summary.xyMeanInput({schema,matrix},'line');
  const series=input.series.map(s=>({...s,sourceIndex:s.datasetIndex}));
  const opts={mode:'linear',fitSpec:{observationUnit:'mean'}};
  const mean=regression.fitSummarySeries(series,opts);
  const individual=regression.fitSummarySeries(series,{mode:'linear'});
  assert.equal(mean.results.get(0).ok,true);
  assert.equal(individual.results.get(0).ok,false);
  assert.equal(individual.results.get(1).ok,true);
  const raw=regression.fitRegression(matrix.slice(1).map(row=>({x:row[0],y:row[1]})),{mode:'linear'});
  const model=mean.results.get(0);
  model.coefficients.forEach((value,i)=>close(value,raw.coefficients[i],1e-10));
  close(model.metrics.sse,raw.metrics.sse,1e-10);
  assert.equal(model.metrics.sampleSize,4);
  assert.equal(model.metrics.degreesOfFreedom,2);
  matrix[2][1]='bad mean';
  const invalid=summary.xyMeanInput({schema,matrix},'scatter');
  const failed=regression.fitSummarySeries(invalid.series.map(s=>({...s,sourceIndex:s.datasetIndex})),opts);
  assert.equal(failed.results.get(0).ok,false);
  assert.match(failed.results.get(0).message,/row/);
  assert.deepEqual(failed.results.get(1).coefficients,mean.results.get(1).coefficients);
});
