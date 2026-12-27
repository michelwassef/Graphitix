'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome}=require('../helpers/workspaceDriver');
const fixture=require('../../__tests__/fixtures/summary-regression-oracle.json');
const {getComponentByType}=require('../../test-support/componentCatalog');

test('real Scatter worker preserves nonlinear inference through structured clone and archive projection',async({page})=>{
  test.setTimeout(120000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('scatter'),{first:true,loadExample:true});
  const cases=[
    {mode:'doseResponse3pl',points:fixture.nonlinear.doseResponse3pl.groups.flatMap(([x,ys])=>ys.map(y=>({x,y})))},
    {mode:'doseResponse4pl',points:Array.from({length:13},(_,i)=>({x:(i-6)*.5,y:(i<=6?100:0)+Math.sin(i*2)}))}
  ];
  const results=await page.evaluate(async cases=>{
    const tools=Shared.regressionTools;
    const owner=Main.session.getActiveTab();
    const context=Shared.jobs.createExecutionContext({component:'scatter',tabId:owner.id});
    const options=context.workerOptions('regression-profile-witness');
    const result=[];
    try{
      for(const {mode,points} of cases){
        const fitSpec={parameterConfidenceMethod:'profile-likelihood'};
        const expected=tools.fitRegression(points,{mode,fitSpec});
        const worker=await Shared.Workers.runTask({...options,url:'js/workers/scatter.worker.js',
          action:'scatter-stats',payload:{points,regressionMode:mode,fitSpec},timeoutMs:20000});
        context.assertCurrent();
        const actual=worker.regression;
        const portable=model=>JSON.parse(JSON.stringify(tools.createSummary(model)));
        result.push({mode,profile:actual.profileLikelihood?.status,
          expected:portable(expected),actual:portable(actual),
          hasCurve:worker.curveSamples.length>1,hasIntervals:!!actual.intervals});
      }
    }finally{Shared.Workers.terminate(options.name);}
    return result;
  },cases);
  expect(results.map(r=>r.profile)).toEqual(['complete','partial']);
  for(const row of results){
    expect(row.actual).toEqual(row.expected);
    expect(row.hasCurve).toBe(true);
    expect(row.hasIntervals).toBe(row.profile==='complete');
    expect(row.actual.coefficientStats.some(r=>r.term==='IC50'&&r.derived)).toBe(true);
  }
  expect(results[1].actual.coefficientStats.some(r=>r.estimateStatus==='representative')).toBe(true);
});

test('real Scatter worker preserves independent OLS curve coverage and coefficient inference',async({page})=>{
  test.setTimeout(90000);await installLocalCdnOverrides(page);await page.goto('/index.html');
  await openComponentFromWelcome(page,getComponentByType('scatter'),{first:true,loadExample:true});
  const result=await page.evaluate(async()=>{
    const tools=Shared.regressionTools,points=Array.from({length:12},(_,x)=>({x,y:2+3*x+Math.sin(x)}));
    const mode='linear',fitSpec={confidenceLevel:95,curveConfidenceLevel:90};
    const owner=Main.session.getActiveTab(),context=Shared.jobs.createExecutionContext({component:'scatter',tabId:owner.id});
    const options=context.workerOptions('regression-curve-confidence-witness');
    const portable=model=>JSON.parse(JSON.stringify(tools.createSummary(model)));
    try{
      const expected=tools.fitRegression(points,{mode,fitSpec});
      const baseline=tools.fitRegression(points,{mode,fitSpec:{confidenceLevel:95}});
      const worker=await Shared.Workers.runTask({...options,url:'js/workers/scatter.worker.js',action:'scatter-stats',
        payload:{points,regressionMode:mode,fitSpec},timeoutMs:20000});
      context.assertCurrent();
      return {expected:portable(expected),actual:portable(worker.regression),baseline:portable(baseline),
        curveSamples:worker.regression.intervals.samples};
    }finally{Shared.Workers.terminate(options.name);}
  });
  expect(result.actual).toEqual(result.expected);
  expect(result.actual.coefficientStats).toEqual(result.baseline.coefficientStats);
  expect(result.actual.intervals.alpha).toBeCloseTo(.1,10);
  expect(result.actual.fitSpec.curveConfidenceLevel).toBe(90);
  expect(result.curveSamples.length).toBeGreaterThan(1);
});
