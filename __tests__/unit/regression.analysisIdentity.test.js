'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');
require('../../js/shared/chartStyle.js');
require('../../js/shared/dataTransforms.js');
require('../../js/shared/summaryData.js');
require('../../js/shared/workspaceToolbar.js');
require('../../js/components/line.js');
require('../../js/components/scatter.js');
const line = Components.line.__testHooks;
const scatter = Components.scatter.__testHooks;
const tools = Shared.regressionTools;
const fixture = ys => [['X','Response'], ...ys.map((y,x)=>[x,y])];
const options = { controls:{method:'pearson',regressionMode:'quadratic'}, statsOptions:{alpha:.05}, observationUnit:'mean' };
const series = (matrix, replicates=1, unit='mean') => line.projectStatisticalSeries(line.build2dSeriesDataModel(matrix,{replicates}).seriesWithData,unit);
const key = (matrix, extra={}) => line.buildStatsSignature({...options,series:series(matrix),...extra});

test('shared residual matrices keep physical series identities and fitted range',()=>{
  const model={mode:'linear',residualContract:{scale:'original Y',normalQQ:true,range:{minX:0,maxX:2}},
    predictionBasis:{kind:'centered-linear',xOrigin:0,yOrigin:0,xCenter:0,yCenter:0,slope:2}};
  const points=[3,0,2,1].map((x,i)=>({x,y:[99,1,2,2][i],seriesId:'a',series:'Replicate',pointName:`P${x}`,label:`P${x}`}));
  const grouped=[{id:'a',label:'Replicate',points,stats:{regression:model}}];
  assert.deepEqual(tools.buildGroupedResidualsMatrix(points,grouped).slice(1),[
    ['P0',0,1,'Replicate','a'],['P2',2,-2,'Replicate','a'],['P1',1,0,'Replicate','a']
  ]);
  const qq=tools.buildGroupedResidualQqMatrix(grouped).slice(1);
  assert.deepEqual(qq.map(([label,,residual,group,id])=>[label,residual,group,id]),[
    ['P2',-2,'Replicate','a'],['P1',0,'Replicate','a'],['P0',1,'Replicate','a']
  ]);
  assert.ok(qq.every(row=>Number.isFinite(row[1])));
  assert.deepEqual(tools.buildResidualQqMatrix(points,{...model,residualContract:{...model.residualContract,normalQQ:false}}),[]);
});

test('actual Line context distinguishes opposite quadratic fits with identical low-order moments',()=>{
  const a=fixture([2,0,0,2]), b=fixture([0,2,2,0]);
  const moments=matrix=>matrix.slice(1).reduce(([x,y,xx,yy,xy],[u,v])=>[x+u,y+v,xx+u*u,yy+v*v,xy+u*v],[0,0,0,0,0]);
  assert.deepEqual(moments(a),moments(b));
  assert.notEqual(key(a),key(b));
  assert.notEqual(key(a),key(fixture([2+1e-10,0,0,2])));
  assert.notEqual(key(a),key([a[0],a[2],a[1],...a.slice(3)]));
  assert.equal(key(a),key([...a,['',''],['','']]));
  const aFit=tools.fitRegression(series(a)[0].points.filter(Boolean),{mode:'quadratic'});
  const bFit=tools.fitRegression(series(b)[0].points.filter(Boolean),{mode:'quadratic'});
  assert.ok(aFit.coefficients[2]>.99 && bFit.coefficients[2]<-.99);
});

test('signature includes analysis controls and owner alpha but not uncertainty or overlay settings',()=>{
  const m=fixture([2,0,0,2]); const original=key(m);
  assert.notEqual(original,key(m,{controls:{...options.controls,regressionMode:'linear'}}));
  assert.notEqual(original,key(m,{statsOptions:{alpha:.1}}));
  assert.notEqual(original,key(m,{observationUnit:'individual'}));
  assert.notEqual(original,key(m,{statsOptions:{alpha:.05,forecast:{horizon:6}}}));
  assert.equal(original,key(m,{statsOptions:{...options.statsOptions,showIntervals:true,showDiagnostics:true,regressionCache:new Map()}}));
  const previous=Shared.statsInference;
  try{
    Shared.statsInference={getAlpha:({tabId})=>tabId==='other'?.01:.05};
    const payload={...options,series:series(m)};
    assert.notEqual(line.buildStatsSignature(payload,{tabId:'owner'}),line.buildStatsSignature(payload,{tabId:'other'}));
  }finally{Shared.statsInference=previous;}
});

test('grouped observations retain sparse physical slots and distinguish equal means with different residual inputs',()=>{
  const matrix=[['X','A','A','B','B'],[1,2,'',10,11],[2,4,8,12,13],[3,6,10,14,15]];
  const shifted=matrix.map(row=>row.slice());shifted[1][1]='';shifted[1][2]=2;
  const changed=matrix.map(row=>row.slice());changed[2][1]=3;changed[2][2]=9;
  const signature=(m,unit)=>line.buildStatsSignature({...options,observationUnit:unit,series:series(m,2,unit)});
  for(const unit of ['mean','individual']){
    assert.notEqual(signature(matrix,unit),signature(shifted,unit));
    assert.notEqual(signature(matrix,unit),signature(changed,unit));
  }
  const individual=series(matrix,2,'individual');
  assert.deepEqual(individual[0].points.map(p=>[p.sourceRow,p.replicateIndex]),[[1,0],[2,0],[2,1],[3,0],[3,1]]);
});

test('duplicate labels do not identify regression models or residual columns',()=>{
  const matrix=[['X','A','A','A (dataset 1)'],[0,2,0,1],[1,0,2,2],[2,0,2,3],[3,2,0,4]];
  const projected=series(matrix);
  assert.deepEqual(projected.map(s=>s.sourceIndex),[0,1,2]);
  assert.equal(new Set(projected.map(s=>s.name)).size,3);
  const fitted=projected.map(s=>({...s,regression:tools.fitRegression(s.points.filter(Boolean),{mode:'quadratic'})}));
  const residuals=line.buildResidualsMatrix(matrix,fitted,1);
  residuals.slice(1).forEach(r=>r.slice(1).forEach(v=>assert.ok(Math.abs(v)<1e-10)));
  const grouped=[['X','A','A','A','A'],[0,1,3,9,11],[1,'',5,11,13],[2,5,7,13,15]];
  const indiv=series(grouped,2,'individual').map(s=>({...s,regression:{mode:"linear",residualContract:{scale:"original Y",range:{}},predictionBasis:{kind:"scaled-linear",xOrigin:0,yOrigin:s.sourceIndex===0?2:10,xScale:1,yScale:1,xCenter:0,yCenter:0,slope:2}}}));
  assert.deepEqual(line.buildResidualsMatrix(grouped,indiv,2).slice(1),[[0,-1,1,-1,1],[1,'',1,-1,1],[2,-1,1,-1,1]]);
});

test('Scatter preserves exact raw v4 observation identity and distinguishes typed moments',()=>{
  const points=[{x:1,y:2,sourceRow:3,sourceColumn:4,replicateIndex:1,xReplicates:[1,1]}];
  const context={graphType:'scatter',points,controlSignature:'controls'};
  assert.equal(scatter.buildStatsSignature(context),JSON.stringify(['scatter-stats-v4','scatter',[[1,2,3,4,1,[1,1]]],null,null,'controls','individual']));
  const typed={...points[0],moments:{mean:2,n:4,M2:3},sourceRowId:15};
  const typedKey=p=>scatter.buildStatsSignature({...context,points:[p]});
  assert.notEqual(typedKey(typed),typedKey({...typed,moments:{...typed.moments,M2:4}}));
  assert.notEqual(typedKey(typed),typedKey({...typed,moments:{...typed.moments,n:5}}));
  assert.notEqual(typedKey(typed),typedKey({...typed,sourceRowId:16}));
  assert.notEqual(typedKey(typed),scatter.buildStatsSignature(context));
});

test('Line figure report identifies entered summaries and original observation degrees of freedom', () => {
  const inputKind = 'entered-summary-moments-v1';
  const points = [1,2,3,4].map(x => ({ x, y: 2*x+1, moments: { mean: 2*x+1, n: 5, M2: 4 } }));
  const model = tools.fitSummaryRegression(points, { mode: 'linear' });
  assert.ok(model.ok, model.message);
  const summary = line.buildFigureSummary([{ name: 'A', pointCount: 4, stats: { r: NaN, p: NaN, regression: model },
    modelF: model.metrics.modelF, modelFP: model.metrics.modelP, modelDf1: 1, modelDf2: 18 }], {
    inputKind, method: 'none', regressionMode: 'linear', showDiagnostics: true, decisionAlpha: 0.05
  });
  const text = JSON.stringify(summary);
  assert.match(text, /entered independent means/);
  assert.match(text, /N = 20; 4 entered summaries; residual df = 18/);
  assert.match(text, /individual residual diagnostics are unavailable/);
  assert.doesNotMatch(text, /A · association|Two-sided association/);
});

test('Scatter typed input uses physical roles independently of visible markers and refuses incomplete records', () => {
  require('../../js/shared/summaryData.js');
  for(const layout of ['xy','xy-labelled']){
    const schema = {layout,datasets:2,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
    const matrix = [['X','A','','','A','',''],[1,10,2,4,11,3,5],[2,20,4,5,21,1,2],[3,30,2,6,'','','']]
      .map((row,i)=>layout==='xy-labelled'?[i ? `p${i}` : 'Label',...row]:row);
    const snapshot = {schema,matrix,rowIds:[0,11,12,13],columnIds:matrix[0].map((_,i)=>100+i)};
    const build = (source, extra={})=>scatter.buildStatsContextPayload({summarySnapshot:source,tabId:'owner',...extra});
    const context = build(snapshot);
    assert.equal(context.inputKind,'entered-summary-moments-v1');
    assert.equal(context.points.length,5);
    assert.deepEqual(context.groupedSeries.map(s=>[s.id,s.label,s.points.length]),[['group:0','A',3],['group:1','A',2]]);
    assert.equal(context.points[0].moments.mean,10);assert.equal(context.points[0].moments.n,4);assert.ok(Math.abs(context.points[0].moments.M2-12)<1e-12);
    const signature = scatter.buildStatsSignature(context);
    assert.equal(signature,scatter.buildStatsSignature(build(snapshot,{points:[{x:999,y:999}],domain:{minX:2,maxX:3},logY:true})));
    const col = layout==='xy-labelled'?3:2;
    const modified = matrix.map(row=>row.slice());modified[1][col]=3;
    assert.notEqual(signature,scatter.buildStatsSignature(build({...snapshot,matrix:modified})));
    modified[1][col+1]='';
    const incomplete=build({...snapshot,matrix:modified});
    assert.equal(incomplete.points.length,5);
    assert.equal(incomplete.groupedSeries[0].points[0].moments.n,null);
    assert.notEqual(signature,scatter.buildStatsSignature(incomplete));
    modified[1][layout==='xy-labelled'?2:1]='invalid';
    const invalid=build({...snapshot,matrix:modified});
    assert.deepEqual(invalid.groupedSeries[0].invalidRows,[{sourceRowId:11,sourceRow:1}]);
    assert.equal(invalid.groupedSeries[1].points.length,2);
    assert.notEqual(scatter.buildStatsSignature(incomplete),scatter.buildStatsSignature(invalid));
  }
});


test('Scatter archive signature admission rejects obsolete derived-parameter contracts',()=>{
  for(const [mode,obsolete,version] of [
    ['doseResponse5pl','5pl-centered-optimizer-v10','5pl-sigmoid-domain-v11'],
    ['doseResponse3pl','3pl-centered-optimizer-v11','3pl-sigmoid-domain-v12'],
    ['bindingCompetitive','nonlinear-centered-optimizer-v8','nonlinear-admitted-optimizer-v9'],
    ['doseResponse4pl','4pl-centered-optimizer-v10','4pl-active-set-v11'],
    ['logistic','4pl-centered-optimizer-v10','4pl-active-set-v11']
  ]){
    assert.equal(tools.resultContractVersion(mode),version);
    const context={graphType:'scatter',points:[{x:0,y:1}]};
    const raw=(token)=>scatter.buildStatsSignature(context,{controlSignature:JSON.stringify(['auto',mode,...(token?[token]:[]),'ols','model-specific-residual-diagnostics-v2','scaled-association-v2',tools.modelInferenceContractVersion,'none','owner-alpha-report-v1'])});
    const typed=(token,outcomeVersion=tools.summarySeriesContractVersion)=>scatter.buildStatsSignature({...context,inputKind:'entered-summary-moments-v1'},{controlSignature:JSON.stringify(['entered-summary-moments-v1',mode,'ols',...(token?[token]:[]),'','',outcomeVersion])});
    assert.equal(scatter.isCurrentStatsSignature(typed(version,'obsolete-outcomes')),false);
    const previousWorker=JSON.parse(raw(version));
    previousWorker[5]=previousWorker[5].replace(tools.modelInferenceContractVersion,'estimator-owned-model-inference-v2');
    assert.equal(scatter.isCurrentStatsSignature(JSON.stringify(previousWorker)),false);
    for(const signature of [raw,typed]){
      assert.equal(scatter.isCurrentStatsSignature(signature(null)),false);
      assert.equal(scatter.isCurrentStatsSignature(signature('obsolete-contract')),false);
      assert.equal(scatter.isCurrentStatsSignature(signature(obsolete)),false);
      assert.equal(scatter.isCurrentStatsSignature(signature(version)),true);
    }
  }
  assert.equal(scatter.isCurrentStatsSignature(scatter.buildStatsSignature({graphType:'scatter',points:[{x:0,y:1}],controlSignature:JSON.stringify(['auto','linear','linear-centered-authoritative-v3','ols','model-specific-residual-diagnostics-v2','scaled-association-v2',tools.modelInferenceContractVersion,'none','owner-alpha-report-v1'])})),true);
});

test('GTX-014 original-scale observations and fits do not depend on XY display policy', () => {
  const matrix = [['X','Response'],[-2,1],[-1,3],[0,5],[1,7],[2,9]];
  const rows = matrix.slice(1).map(([x,y],i) => ({x,y,sourceRow:i+1,sourceColumn:1}));
  const signature = ctx => scatter.buildStatsSignature({...ctx, controlSignature:'controls'});
  const baseline = scatter.buildStatsContextPayload({statisticalObservations:rows, points:rows});
  for(const display of [
    {logX:true,points:rows.filter(p=>p.x>0)},
    {logX:true,logPlusOneX:true,points:rows.filter(p=>p.x>=0).map(p=>({...p,x:p.x+1}))},
    {points:[],domain:{minX:100,maxX:101}}
  ]){
    const ctx = scatter.buildStatsContextPayload({statisticalObservations:rows,...display});
    assert.equal(ctx.points.length,5);
    assert.deepEqual(ctx.points.map(p=>[p.x,p.y]),matrix.slice(1));
    assert.equal(signature(ctx),signature(baseline));
    const fit = tools.fitRegression(ctx.points,{mode:'linear'});
    assert.ok(Math.abs(fit.coefficients[1]-2)<1e-10);
  }
  for(const display of [{},{logX:true},{logX:true,logPlusOneX:true}]){
    const model = line.build2dSeriesDataModel(matrix,{replicates:1,...display});
    const projected = line.projectStatisticalSeries(model.seriesWithData,'mean');
    assert.deepEqual(projected[0].points.map(p=>[p.x,p.y]),matrix.slice(1));
  }
});

test('GTX-014 shared source projection preserves sparse replicate identities and explicit units', () => {
  const rows=[{x:0,sourceRow:9,replicates:[2,null,6],replicateIndices:[0,1,2],sourceColumns:[4,7,8],series:'A',datasetIndex:0},
    {x:1,sourceRow:3,replicates:[null,8,10],replicateIndices:[0,1,2],sourceColumns:[4,7,8],series:'A',datasetIndex:0}];
  const build=unit=>scatter.buildStatsContextPayload({statisticalObservations:rows,groupedScatterActive:true,observationUnit:unit});
  const individual=build('individual'), means=build('mean');
  assert.deepEqual(individual.points.map(p=>[p.x,p.y,p.sourceRow,p.sourceColumn,p.replicateIndex]),
    [[0,2,9,4,0],[0,6,9,8,2],[1,8,3,7,1],[1,10,3,8,2]]);
  assert.deepEqual(means.points.map(p=>[p.x,p.y,p.sourceRow,p.sourceColumns]),[[0,4,9,[4,8]],[1,9,3,[7,8]]]);
  assert.notEqual(scatter.buildStatsSignature({...individual,controlSignature:'controls'}),
    scatter.buildStatsSignature({...means,controlSignature:'controls'}));
  const lineModel=line.build2dSeriesDataModel([['X','A','A','A'],[0,2,null,6],[1,null,8,10]],
    {replicates:3,rowIds:[0,9,3],columnIds:[0,4,7,8]});
  const lineIndividual=line.projectStatisticalSeries(lineModel.seriesWithData,'individual');
  assert.deepEqual(lineIndividual[0].points.map(p=>[p.x,p.y,p.sourceRow,p.sourceColumn,p.replicateIndex]),
    individual.points.map(p=>[p.x,p.y,p.sourceRow,p.sourceColumn,p.replicateIndex]));
  assert.equal(scatter.isCurrentStatsSignature(JSON.stringify(['scatter-stats-v3','scatter',[],null,null,
    JSON.stringify(['auto','linear','linear-centered-authoritative-v1','ols','centered-residual-diagnostics-v1','scaled-association-v1'])])),false);
});

test('GTX-014 shared trend geometry applies the actual log base and offset once', () => {
  const samples=[{x:-1,y:0},{x:0,y:0},{x:3,y:7},{x:15,y:63}];
  const options={logX:true,logY:true,logBaseX:2,logBaseY:2,logPlusOneX:true,logPlusOneY:true,
    projectX:x=>x,projectY:y=>y};
  assert.equal(Shared.chartStyle.buildXYRegressionTrendPath(samples,options).d,'M0,0 L2,3 L4,6');
});

test.each(['arima','holtWinters'])('GTX-080 %s failed forecasts have no synthetic slope or figure estimate',mode=>{
  const points=[2,4,5,7,8,10,10,14,15,18,18,20].map((y,i)=>({x:1+Math.floor(i/2),y}));
  const stats=line.computeLineStats(points,'pearson',{regressionMode:mode,forecast:{seasonLength:2,horizon:2}});
  assert.equal(stats.regression.ok,false);
  assert.ok(Number.isNaN(stats.slope));
  const figure=line.buildFigureSummary([{name:'Response',pointCount:points.length,stats}],{regressionMode:mode});
  assert.ok(figure.sections.some(section=>section.rows.some(row=>row.valueParts?.some(part=>typeof part==='string' && part.includes('repeated X values')))));
  assert.deepEqual(line.buildPlotStatsLines([{name:'Response',regression:stats.regression}],{regressionMode:mode}),[]);
});


test('saved confidence preferences preserve legacy fit specifications and absence',()=>{
  const read=tools.readSavedParameterConfidencePreference;
  assert.equal(read(undefined,{}),'wald');
  assert.equal(read({fitSpec:{parameterConfidenceMethod:'profile-likelihood'}}),'profile-likelihood');
  assert.equal(read({}, {fitSpec:{parameterConfidenceMethod:'profile-likelihood'}}),'profile-likelihood');
  assert.equal(read({parameterConfidenceMethod:'wald'}, {fitSpec:{parameterConfidenceMethod:'profile-likelihood'}}),'wald');
  assert.equal(read({parameterConfidenceMethod:'auto',fitSpec:{parameterConfidenceMethod:'wald'}}),'auto');
});

test('parameter confidence preference is not the scientific cache identity',()=>{
  const plan=(mode,preference,extra={})=>tools.resolveParameterConfidencePlan({mode,preference,...extra});
  assert.equal(plan('doseResponse4pl',undefined).effectiveMethod,'wald');
  assert.equal(plan('doseResponse4pl','auto').effectiveMethod,'profile-likelihood');
  assert.equal(plan('onePhaseDecay','auto').effectiveMethod,'wald');
  assert.equal(plan('linear','profile-likelihood').effectiveMethod,null);
  assert.equal(plan('onePhaseDecay','profile-likelihood',{method:'wls'}).effectiveMethod,null);
  const owner=(mode,preference,summary)=>({state:{analysisSettings:scatter.normalizeAnalysisSettings({
    regressionMode:mode,parameterConfidenceMethod:preference
  })},managers:{hot:{getSummarySourceSchema:()=>summary?{layout:'xy'}:null}}});
  for(const summary of [false,true]){
    const a=owner('doseResponse4pl','auto',summary);
    const b=owner('doseResponse4pl','profile-likelihood',summary);
    const c=owner('doseResponse4pl','wald',summary);
    assert.deepEqual(scatter.buildFitSpec(a),scatter.buildFitSpec(b));
    assert.equal(scatter.getStatsControlSignature(a),scatter.getStatsControlSignature(b));
    assert.notEqual(scatter.getStatsControlSignature(a),scatter.getStatsControlSignature(c));
    const decay=owner('onePhaseDecay','profile-likelihood',summary);
    assert.equal(scatter.buildFitSpec(decay).parameterConfidenceMethod,'profile-likelihood');
    assert.notEqual(scatter.getStatsControlSignature(decay),scatter.getStatsControlSignature(owner('onePhaseDecay','wald',summary)));
    assert.equal(scatter.getStatsControlSignature(owner('linear','profile-likelihood',summary)),
      scatter.getStatsControlSignature(owner('linear','wald',summary)));
  }
  const m=fixture([1,2,4,8]);
  const lineKey=method=>key(m,{controls:{...options.controls,regressionMode:'onePhaseDecay'},
    statsOptions:{alpha:.05,parameterConfidenceMethod:method}});
  assert.equal(lineKey(null),lineKey('wald'));
  assert.notEqual(lineKey('profile-likelihood'),lineKey('wald'));
});

test('Line raw computation executes the signed profile method',()=>{
  const points=Array.from({length:25},(_,i)=>({x:i/4,y:2+10*Math.exp(-.7*i/4)+.04*Math.sin(i)}));
  const result=line.computeLineStats(points,'none',{regressionMode:'onePhaseDecay',parameterConfidenceMethod:'profile-likelihood'});
  assert.equal(result.regression.profileLikelihood.status,'complete');
  assert.equal(result.regression.coefficientStats[0].confidenceMethod,'profile-likelihood');
  const figure=line.buildFigureSummary([{name:'Response',pointCount:points.length,stats:result}],{regressionMode:'onePhaseDecay',method:'none'});
  assert.match(JSON.stringify(figure),/Profile parameter intervals/);
});
