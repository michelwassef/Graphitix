'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.jStat = require('../../libs/jstat.min.js').jStat;
require('../../js/shared/stats.js');
require('../../js/shared/regression.js');
require('../../js/shared/dataViewPersistence.js');
require('../../js/shared/chartStyle.js');
require('../../js/shared/cartesianAxisPresentation.js');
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

test('Scatter and Line prediction preferences survive normalization and JSON payload round trips without aliasing',()=>{
  const normalizers=[scatter.normalizeAnalysisSettings,line.normalizeRuntimeControls];
  for(const normalize of normalizers){
    const defaults=normalize({});
    assert.equal(defaults.predictionSettings.enabled,false);
    assert.deepEqual(tools.serializeXYPredictionPreferences(defaults),{});
    const input={predictionExpanded:true,predictionSettings:{enabled:false,includeUnknowns:true,
      targets:[{id:'p1',direction:'inverse',target:5}],confidenceLevel:90,
      datasetIds:['d1'],inverseInterval:'prediction',allowExtrapolation:true}};
    const first=normalize(input);
    const second=normalize(JSON.parse(JSON.stringify(tools.serializeXYPredictionPreferences(first))));
    assert.deepEqual(second.predictionSettings,first.predictionSettings);
    assert.equal(second.predictionExpanded,true);
    first.predictionSettings.targets[0].target=10;
    first.predictionSettings.datasetIds.push('d2');
    assert.equal(second.predictionSettings.targets[0].target,5);
    assert.deepEqual(second.predictionSettings.datasetIds,['d1']);
    assert.equal(input.predictionSettings.targets[0].target,5);
    assert.deepEqual(input.predictionSettings.datasetIds,['d1']);
    assert.equal(normalize({}).predictionSettings.targets.length,0);
    assert.throws(()=>normalize({predictionSettings:{version:999}}),/Unsupported XY prediction settings/);
    const expanded=normalize({predictionExpanded:true});
    assert.deepEqual(tools.serializeXYPredictionPreferences(expanded),{predictionExpanded:true});
  }
});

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

test('shared raw role projection preserves real replicate slots and never turns exclusions into unknowns',()=>{
  const matrix=[['X','A','A','B','B'],[1,2,3,7,8],[2,4,5,9,10],['',6,7,11,12],[3,'','',13,14],[4,'','',15,16]];
  const sourceExclusions={rows:[],cols:[],cells:[[5,1],[5,2]]};
  const lineModel=line.build2dSeriesDataModel(matrix,{replicates:2,sourceExclusions,
    predictionOptions:{includeUnknowns:true,observationUnit:'individual'}});
  const targets=lineModel.series[0].predictionTargets;
  assert.deepEqual(targets.map(({sourceRow,direction,target,sourceColumns})=>[sourceRow,direction,target,sourceColumns]),
    [[3,'inverse',6,[1]],[3,'inverse',7,[2]],[4,'forward',3,[1,2]]]);
  assert.equal(lineModel.series[1].predictionTargets.length,2);
  assert.equal(lineModel.series[0].points.filter(Boolean).length,2);
  const scatterMatrix=matrix.map((row,i)=>[i?'Sample '+i:'Label',...row]);
  const analysis={data:scatterMatrix,toPhysicalRow:r=>r,toPhysicalColumn:c=>c,
    isSourceCellExcluded:(r,c)=>r===5&&[2,3].includes(c)};
  const layout={grouped:true,labelCol:0,xCol:1};
  const columns={x:[1],groups:[{index:0,startCol:2,columns:[2,3],label:'A'},{index:1,startCol:4,columns:[4,5],label:'B'}]};
  const series={plotObjectIdAt:()=>null,nativeDatasetIdAt:()=>null};
  const rows=matrix.slice(1).map((_,i)=>scatter.readXYSourceRow(analysis,layout,columns,series,i+1,{includeUnknowns:true,observationUnit:'individual'}));
  const scatterTargets=rows.flatMap(r=>r.predictionTargets).filter(r=>r.datasetIndex===0);
  assert.deepEqual(scatterTargets.map(({sourceRow,direction,target,sourceColumns})=>[sourceRow,direction,target,sourceColumns.map(c=>c-1)]),
    targets.map(({sourceRow,direction,target,sourceColumns})=>[sourceRow,direction,target,sourceColumns]));
  assert.equal(rows[3].observations.length,1);
  assert.throws(()=>scatter.readXYSourceRow({...analysis,isSourceCellExcluded:undefined},layout,columns,series,3,{includeUnknowns:true,observationUnit:'individual'}),/physical source exclusions/);
  const implicit=line.build2dSeriesDataModel([['X','A'],['',1],['',2],['',3]],{replicates:1,sourceExclusions:{},
    predictionOptions:{includeUnknowns:true,observationUnit:'individual'}});
  assert.equal(implicit.series[0].points.filter(Boolean).length,3);
  assert.equal(implicit.series[0].predictionTargets,undefined);
});

test('committed XY response blocks and observation slots bind identically in all eight input configurations',()=>{
  const summary=Shared.summaryData;
  const evidence=(matrix,identity='source')=>({sourceIdentity:identity,sourceRevision:7,
    rowIds:matrix.map((_,i)=>100+i),columnIds:matrix[0].map((_,i)=>200+i)});
  for(const grouped of [false,true]){
    const replicates=grouped?2:1, count=grouped?2:1;
    const matrix=[['X',...Array(count*replicates).fill('Same')],
      [1,...Array.from({length:count*replicates},(_,i)=>i+2)],
      [2,...Array.from({length:count*replicates},(_,i)=>i+4)]];
    const ev=evidence(matrix);
    const raw=line.build2dSeriesDataModel(matrix,{replicates,sourceEvidence:ev,
      rowIds:matrix.map((_,i)=>i),columnIds:matrix[0].map((_,i)=>i)});
    assert.equal(raw.series.length,count);
    assert.ok(raw.series.every(s=>s.sourceDataset));
    const individual=line.projectStatisticalSeries(raw.series,'individual');
    assert.deepEqual(individual[0].points.map(p=>p.sourceBinding.columnIds),
      Array.from({length:2*replicates},(_,i)=>[201+i%replicates]));
    assert.equal(individual[0].points[0].sourceBinding.rowId,101);
    const scatterMatrix=matrix.map((row,i)=>[i?'p'+i:'Label',...row]);
    const scatterEvidence={...ev,columnIds:[999,...ev.columnIds]};
    const analysis={data:scatterMatrix,colCount:scatterMatrix[0].length,sourceEvidence:scatterEvidence,
      toPhysicalRow:r=>r,toPhysicalColumn:c=>c,isSourceCellExcluded:()=>false};
    const layout={grouped,labelCol:0,xCol:1,yCol:2,xCols:[1],
      yCols:Array.from({length:count*replicates},(_,i)=>2+i),
      groups:Array.from({length:count},(_,i)=>({index:i,startCol:2+i*replicates,endCol:1+(i+1)*replicates,label:'Same'}))};
    const columns=scatter.resolveSourceColumns(analysis,layout);
    const sourceSeries={plotObjectIdAt:()=>null,nativeDatasetIdAt:()=>null};
    const observations=matrix.slice(1).flatMap((_,i)=>scatter.readXYSourceRow(analysis,layout,columns,sourceSeries,i+1).observations);
    const ctx=scatter.buildStatsContextPayload({statisticalObservations:observations,groupedScatterActive:grouped});
    const datasets=grouped?ctx.groupedSeries.map(s=>s.sourceDataset):[ctx.sourceDataset];
    assert.deepEqual(datasets.map(s=>s.datasetId),raw.series.map(s=>s.sourceDataset.datasetId));
    assert.deepEqual(ctx.points.map(p=>p.sourceBinding).filter(Boolean).map(b=>b.rowId),
      Array.from({length:2*replicates*count},(_,i)=>101+Math.floor(i/(replicates*count))));
    for(const type of ['scatter','line']){
      const schema={layout:type==='scatter'?'xy-labelled':'xy',datasets:count,
        format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
      const base=[['X',...Array.from({length:count},()=>['Same','','']).flat()],
        [1,...Array.from({length:count},(_,i)=>[2+i,1,3]).flat()],
        [2,...Array.from({length:count},(_,i)=>[4+i,1,3]).flat()]];
      const typed=type==='scatter'?base.map((r,i)=>[i?'p'+i:'Label',...r]):base;
      const sourceEvidence={...evidence(base),columnIds:type==='scatter'?[null,...evidence(base).columnIds]:evidence(base).columnIds};
      const snapshot={schema,matrix:typed,sourceEvidence};
      const input=summary.xyMeanInput(snapshot,type);
      assert.equal(input.series.length,count);
      assert.ok(input.series.every(s=>s.sourceDataset));
      assert.equal(new Set(input.series.map(s=>s.sourceDataset.datasetId)).size,count);
      assert.deepEqual(input.series[0].points[0].sourceBinding,{rowId:101,columnIds:[201,202,203],xColumnIds:[200]});
      if(type==='scatter')assert.equal(scatter.buildStatsContextPayload({summarySnapshot:snapshot}).groupedSeries[0].sourceDataset.datasetId,
        input.series[0].sourceDataset.datasetId);
    }
  }
});

test('XY identity follows whole response blocks, refuses aliased and stale mappings, and does not invent spare capacity',()=>{
  const {bindXYSourceDatasets:bind,bindXYSourceRecord:record}=Shared.summaryData;
  const evidence={sourceIdentity:'source',sourceRevision:4,rowIds:[9,17,22],columnIds:[100,101,102,103,104]};
  const plan={kind:'raw',xColumns:[0],responseBlocks:[[1,2],[3,4]]};
  const first=bind(evidence,plan);
  const moved={...evidence,sourceRevision:5,columnIds:[100,103,104,102,101]};
  const after=bind(moved,plan);
  assert.deepEqual(after.map(s=>s.datasetId),[first[1].datasetId,first[0].datasetId]);
  assert.deepEqual(record(evidence,first[0],1,[2],[0]).sourceBinding,{rowId:17,columnIds:[102],xColumnIds:[100]});
  assert.deepEqual(record(moved,first[0],1,[2],[0]),{});
  assert.deepEqual(record({...evidence,rowIds:[9,null,22]},first[0],1,[2],[0]),{});
  assert.deepEqual(bind(evidence,{...plan,responseBlocks:[[1,2],[2,3]]}),[null,null]);
  assert.deepEqual(bind({...evidence,columnIds:[100,null,102,103,104]},plan)[0],null);
  assert.equal(bind(evidence,{...plan,responseBlocks:[[1,2,5]]})[0].datasetId,first[0].datasetId);
  assert.notEqual(bind({...evidence,sourceIdentity:'replacement'},plan)[0].datasetId,first[0].datasetId);
  assert.notEqual(bind(evidence,{...plan,responseBlocks:[[1,3],[2,4]]})[0].datasetId,first[0].datasetId);
  assert.deepEqual(bind(null,plan),[null,null]);
});

test('linear prediction fit identity signs physical observations, effective units and inference separately from source revision',()=>{
  const matrix=[['X','A','A'],[1,2,4],[2,5,7],[3,8,11],['',12,13]];
  const evidence={sourceIdentity:'owner-source',sourceRevision:2,rowIds:[40,41,42,43,44],columnIds:[100,101,102]};
  const build=(data=matrix,ev=evidence,unit='individual')=>{
    const model=line.build2dSeriesDataModel(data,{replicates:2,sourceEvidence:ev,
      rowIds:data.map((_,i)=>i),columnIds:data[0].map((_,i)=>i)});
    return line.projectStatisticalSeries(model.series,unit)[0];
  };
  const sign=(entry,extra={})=>tools.buildXYFitIdentity({dataset:entry.sourceDataset,
    points:entry.points,observationUnit:'individual',mode:'linear',method:'ols',alpha:.05,curveAlpha:.05,...extra});
  const before=build(),first=sign(before);
  assert.ok(first?.fitSignature);
  const targetEdit=matrix.map(row=>row.slice());targetEdit[4][1]=100;
  const after=sign(build(targetEdit,{...evidence,sourceRevision:3}));
  assert.equal(after.fitSignature,first.fitSignature);
  assert.equal(after.sourceRevision,3);
  assert.notEqual(sign(before,{alpha:.1}).fitSignature,first.fitSignature);
  assert.notEqual(sign(before,{curveAlpha:.1}).fitSignature,first.fitSignature);
  assert.equal(sign(before,{method:'huber'}),null);
  const renamed=matrix.map(row=>row.slice());renamed[0][1]='Renamed';
  assert.equal(sign(build(renamed)).fitSignature,first.fitSignature);
  const changed=matrix.map(row=>row.slice());changed[1][1]=3;
  assert.notEqual(sign(build(changed)).fitSignature,first.fitSignature);
  assert.notEqual(sign(build(matrix,{...evidence,rowIds:[40,45,42,43,44]})).fitSignature,first.fitSignature);
  assert.notEqual(sign(build(matrix,{...evidence,columnIds:[100,103,102]})).fitSignature,first.fitSignature);
  assert.notEqual(sign(build(matrix,{...evidence,sourceIdentity:'copy'})).fitSignature,first.fitSignature);
  const means=build(matrix,evidence,'mean');
  assert.notEqual(sign(means,{observationUnit:'mean'}).fitSignature,first.fitSignature);
  assert.equal(sign({...before,points:[...before.points,before.points[0]]}),null);
  assert.equal(sign({...before,points:before.points.map(p=>({...p,sourceBinding:undefined}))}),null);
  const schema={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const typed=[['X','A','',''],[1,3,1,3],[2,6,2,4],[3,9,1,5]];
  const ev={...evidence,rowIds:[40,41,42,43],columnIds:[100,101,102,103]};
  const entry=data=>Shared.summaryData.xyMeanInput({schema,matrix:data,sourceEvidence:ev},'line').series[0];
  const summarySign=(data,unit)=>sign(entry(data),{inputKind:'entered-summary-moments-v1',observationUnit:unit});
  const revised=typed.map(row=>row.slice());revised[1][2]=2;revised[1][3]=6;
  assert.notEqual(summarySign(typed,'individual').fitSignature,summarySign(revised,'individual').fitSignature);
  assert.equal(summarySign(typed,'mean').fitSignature,summarySign(revised,'mean').fitSignature);
});

test('estimator-owned linear cache reuses only the exact admitted raw fit and owns independent models',()=>{
  const matrix=[['X','A'],[1,2],[2,5],[3,7],[4,12],['',20]];
  const evidence={sourceIdentity:'fit-cache-raw',sourceRevision:7,rowIds:[40,41,42,43,44,45],columnIds:[100,101]};
  const build=(data,ev)=>line.projectStatisticalSeries(line.build2dSeriesDataModel(data,{sourceEvidence:ev,
    rowIds:data.map((_,i)=>i),columnIds:[0,1]}).seriesWithData,'individual')[0];
  const owner={tabId:'a',cache:{}}, sibling={tabId:'b',cache:{}};
  const cache=tools.ownerXYFitCache(owner);
  assert.notStrictEqual(cache,tools.ownerXYFitCache(sibling));
  const options={mode:'linear',method:'ols',observationUnit:'individual',xyFitCache:cache,fitSpec:{range:{minX:2}}};
  const first=tools.fitRegression(build(matrix,evidence).points,options);
  assert.ok(first?.xyFitIdentity?.fitSignature);
  assert.equal(first.xyFitIdentity.sourceRevision,7);
  assert.equal(first.metrics.sampleSize,3);
  assert.deepEqual(cache.stats(),{hits:0,misses:1,size:1});
  const firstSlope=first.coefficients[1], firstPrediction=first.predict(3);
  first.coefficients[1]=999;
  first.predictionBasis.slope=999;
  const targetEdit=matrix.map(row=>row.slice());targetEdit[5][1]=100;
  const second=tools.fitRegression(build(targetEdit,{...evidence,sourceRevision:8}).points,options);
  assert.deepEqual(cache.stats(),{hits:1,misses:1,size:1});
  assert.equal(second.coefficients[1],firstSlope);
  assert.equal(second.predict(3),firstPrediction);
  assert.deepEqual(second.predictions,[2,3,4].map(x=>second.predict(x)));
  const admission=tools.planRawXYFit(build(targetEdit,{...evidence,sourceRevision:8}).points,options);
  assert.equal(admission.identity.fitSignature,second.xyFitIdentity.fitSignature);
  assert.equal(admission.identity.sourceRevision,8);
  assert.equal(tools.planRawXYFit(build(targetEdit,evidence).points,{...options,fitSpec:{parameters:{Slope:{fixed:true,value:1}}}}),null);
  assert.equal(second.xyFitIdentity.fitSignature,first.xyFitIdentity.fitSignature);
  assert.equal(second.xyFitIdentity.sourceRevision,8);
  assert.equal(tools.createSummary(second).xyFitIdentity.sourceRevision,8);
  assert.equal(tools.createSummary(second,{runtime:true}).xyFitIdentity.fitSignature,first.xyFitIdentity.fitSignature);
  const changed=targetEdit.map(row=>row.slice());changed[3][1]=8;
  const third=tools.fitRegression(build(changed,{...evidence,sourceRevision:9}).points,options);
  assert.notEqual(third.xyFitIdentity.fitSignature,second.xyFitIdentity.fitSignature);
  assert.deepEqual(cache.stats(),{hits:1,misses:2,size:1});
  tools.fitRegression(build(changed,{...evidence,sourceRevision:9}).points,{...options,fitSpec:{range:{minX:1}}});
  assert.equal(cache.stats().misses,3);
  const unsupported=tools.fitRegression(build(changed,evidence).points,{...options,observationUnit:undefined});
  assert.equal(unsupported.xyFitIdentity,undefined);
  assert.equal(cache.stats().misses,3);
});

test('prepared estimator publications admit memoized fits only to their current owner',()=>{
  const matrix=[['X','A'],[1,2],[2,5],[3,7],[4,12]];
  const evidence={sourceIdentity:'fit-cache-staging',sourceRevision:7,rowIds:[40,41,42,43,44],columnIds:[100,101]};
  const series=line.projectStatisticalSeries(line.build2dSeriesDataModel(matrix,{
    sourceEvidence:evidence,rowIds:matrix.map((_,i)=>i),columnIds:[0,1]}).seriesWithData,'individual')[0];
  const owner={tabId:'a',cache:{}},sibling={tabId:'b',cache:{}};
  const base=tools.ownerXYFitCache(owner),peer=tools.ownerXYFitCache(sibling);
  const prepare=()=>tools.prepareOwnerXYFitPublication(owner);
  const fit=publication=>tools.fitRegression(series.points,{mode:'linear',method:'ols',
    observationUnit:'individual',xyFitCache:publication.cache});
  const rejected=prepare(),accepted=prepare();
  assert.ok(fit(rejected).xyFitIdentity);
  assert.equal(base.stats().size,0);
  assert.equal(peer.stats().size,0);
  assert.equal(tools.getOwnerXYFitPublicationCache(sibling,rejected),null);
  const model=fit(accepted);
  assert.equal(base.revision(),0);
  assert.equal(accepted.install(),true);
  assert.equal(accepted.install(),false);
  assert.equal(base.stats().size,1);
  assert.equal(peer.stats().size,0);
  const live=prepare();
  assert.equal(fit(live).predict(2.5),model.predict(2.5));
  assert.equal(live.cache.stats().hits,1);
  owner.cache.xyFit=tools.createXYFitCache();
  assert.equal(rejected.isCurrent(),false);
  assert.equal(rejected.install(),false);
  assert.equal(live.install(),false);
  assert.equal(owner.cache.xyFit.stats().size,0);
});

test('entered-summary estimator signs effective moments and reuses a mean-unit fit across uncertainty edits',()=>{
  const schema={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const matrix=[['X','A','',''],[1,3,1,3],[2,6,2,4],[3,8,1,5],[4,12,2,6]];
  const evidence={sourceIdentity:'fit-cache-summary',sourceRevision:2,rowIds:[40,41,42,43,44],columnIds:[100,101,102,103]};
  const build=(data,ev)=>Shared.summaryData.xyMeanInput({schema,matrix:data,sourceEvidence:ev},'line').series[0];
  const cache=tools.createXYFitCache();
  const fit=(data,ev,observationUnit,extra={})=>tools.fitSummaryRegression(build(data,ev).points,
    {mode:'linear',xyFitCache:cache,fitSpec:{observationUnit},...extra});
  const first=fit(matrix,evidence,'mean');
  assert.equal(first.ok,true);
  assert.equal(first.xyFitIdentity.sourceRevision,2);
  const changed=matrix.map(row=>row.slice());changed[2][2]=4;changed[2][3]=7;
  const second=fit(changed,{...evidence,sourceRevision:3},'mean');
  assert.equal(second.ok,true);
  assert.equal(second.xyFitIdentity.fitSignature,first.xyFitIdentity.fitSignature);
  assert.equal(second.xyFitIdentity.sourceRevision,3);
  assert.deepEqual(cache.stats(),{hits:1,misses:1,size:1});
  const individual=fit(changed,{...evidence,sourceRevision:3},'individual');
  assert.equal(individual.ok,true);
  assert.notEqual(individual.xyFitIdentity.fitSignature,first.xyFitIdentity.fitSignature);
  assert.deepEqual(cache.stats(),{hits:1,misses:2,size:1});
  const invalid=fit(changed,evidence,'mean',{invalidRows:[{sourceRow:2}]});
  assert.equal(invalid.ok,false);
  assert.equal(cache.stats().hits,1);
});

test.each(['doseResponse4pl','doseResponse5pl'])('%s ordinary raw and summary fits share exact owner-local cache and prediction archive authority',mode=>{
  const sourceIdentity='nonlinear-'+mode;
  const make=(kind,revision)=>{
    const columnIds=kind==='raw'?[101]:[101,102,103],xColumnIds=[100];
    const dataset={sourceIdentity,sourceRevision:revision,columnIds,xColumnIds,
      datasetId:JSON.stringify(['xy-source-dataset-v1',sourceIdentity,kind,columnIds])};
    return Array.from({length:13},(_,i)=>{
      const x=3-i*.5;
      const mean=2+8/(1+10**((.15-x)*1.25))**(mode==='doseResponse5pl'?.72:1);
      const y=mean+.012*Math.sin(i*1.7);
      const sourceBinding=rowId=>({rowId,columnIds,xColumnIds});
      return kind==='raw'?[{x,y:y-.06,sourceDataset:dataset,sourceBinding:sourceBinding(2*i+1)},
        {x,y:y+.06,sourceDataset:dataset,sourceBinding:sourceBinding(2*i+2)}]
        :[{x,moments:{n:2,mean:y,M2:2*.06**2},sourceDataset:dataset,sourceBinding:sourceBinding(i+1)}];
    }).flat();
  };
  for(const kind of ['raw','summary']){
    const cache=tools.ownerXYFitCache({tabId:kind,cache:{}});
    const options={mode,method:'ols',observationUnit:'individual',xyFitCache:cache,
      fitSpec:{observationUnit:'individual'}};
    const fit=kind==='raw'?tools.fitRegression:tools.fitSummaryRegression;
    const plan=kind==='raw'?tools.planRawXYFit:tools.planSummaryXYFit;
    const first=fit(make(kind,7),options);
    assert.ok(first&&first.ok!==false,first?.message);
    assert.ok(first.xyFitIdentity?.fitSignature);
    assert.equal(first.xyFitIdentity.sourceRevision,7);
    assert.deepEqual(cache.stats(),{hits:0,misses:1,size:1});
    const next=make(kind,8),second=fit(next,options);
    assert.equal(second.xyFitIdentity.fitSignature,first.xyFitIdentity.fitSignature);
    assert.equal(second.xyFitIdentity.sourceRevision,8);
    assert.deepEqual(second.coefficients,first.coefficients);
    assert.deepEqual(second.predictions,first.predictions);
    assert.deepEqual(second.coefficientCovariance,first.coefficientCovariance);
    assert.equal(second.predict(.37),first.predict(.37));
    assert.deepEqual(cache.stats(),{hits:1,misses:1,size:1});
    const admission=plan(next,options);
    assert.equal(admission.identity.fitSignature,first.xyFitIdentity.fitSignature);
    assert.notEqual(plan(next,{...options,alpha:.1}).identity.fitSignature,first.xyFitIdentity.fitSignature);
    assert.equal(plan(next,{...options,tolerance:1e-8}),null);
    const changed=make(kind,8);
    if(kind==='raw') changed[0].y+=.02;else changed[0].moments.mean+=.02;
    assert.notEqual(plan(changed,options).identity.fitSignature,first.xyFitIdentity.fitSignature);
    const receiver=tools.createXYFitCache(),transfer=cache.exportLiveTransfer(admission);
    assert.ok(transfer);
    assert.equal(receiver.acceptLiveTransfer(admission,transfer),kind==='raw');
    if(kind==='raw'){
      const received=receiver.lookup(admission);
      assert.deepEqual(received.predictions,first.predictions);
      assert.equal(received.predict(.37),first.predict(.37));
      assert.equal(receiver.acceptLiveTransfer(admission,{...transfer,model:{...transfer.model,mode:'linear'}}),false);
      assert.equal(receiver.acceptLiveTransfer(plan(make(kind,9),options),transfer),false);
    }
    second.coefficients[0]=999;
    assert.notEqual(cache.lookup(admission).coefficients[0],999);
    assert.equal(tools.supportsLiveXYPredictionFit({mode}),true);
    assert.equal(tools.supportsLiveXYPredictionFit({mode,method:'huber'}),false);
    assert.equal(tools.supportsLiveXYPredictionFit({mode,fitSpec:{globalFit:{enabled:true}}}),false);
    assert.equal(tools.supportsLiveXYPredictionFit({mode,tolerance:1e-8}),false);
    const inputKind=kind==='raw'?'raw':'entered-summary-moments-v1';
    const series=[{sourceDataset:next[0].sourceDataset,points:next,model:cache.lookup(admission)}];
    const settings={enabled:true,forwardInterval:'mean',inverseInterval:'prediction',
      targets:[{id:'one',direction:'forward',target:.37},{id:'two',direction:'inverse',target:6}]};
    const args={settings,series,sourceEvidence:{sourceIdentity,sourceRevision:8},
      inputKind,observationUnit:'individual',fitOptions:options};
    const input=tools.prepareLiveXYPredictionInput(args);
    const report=tools.buildXYPredictionReport(input);
    assert.equal(report.modelMode,mode);
    assert.equal(report.status,'ok');
    assert.ok(report.outcomes.every(row=>row.intervalStatus==='available'));
    assert.deepEqual(report.outcomes.map(row=>row.intervalMethod),['local-jacobian-t','local-jacobian-t-inversion']);
    const matrix=tools.projectXYPredictionMatrix(report);
    assert.deepEqual(matrix[0].slice(0,6),['Dataset','Direction','Known value','Estimate','Estimate status','Reason']);
    assert.deepEqual(matrix[0].slice(-2),['Dataset identity','Target identity']);
    assert.equal(matrix[1][matrix[0].indexOf('Interval method')],'Local Jacobian / t approximation');
    const historical=tools.projectXYPredictionMatrix(report,[],{legacyOrder:true});
    assert.deepEqual(historical[0].slice(-2),['Interval method','Estimate qualification']);
    assert.equal(historical[1].at(-2),'Local Jacobian / t approximation');
    assert.deepEqual(matrix.map(row=>historical[0].map(name=>row[matrix[0].indexOf(name)])),historical);
    const archiveFits=tools.captureXYPredictionArchiveFits({...args,cache});
    const cold=tools.createXYFitCache();
    const restored=tools.prepareXYPredictionArchiveRestore({...args,archiveFits:JSON.parse(JSON.stringify(archiveFits)),
      report:JSON.parse(JSON.stringify(report)),series:series.map(({model:_model,...entry})=>entry)});
    assert.ok(restored);
    assert.equal(restored.adopt(cold),true);
    assert.deepEqual(tools.buildXYPredictionReport(restored.input),report);
    assert.equal(cold.stats().misses,0);
    const descriptive={...series[0].model,metrics:{...series[0].model.metrics,converged:false}};
    const failedArgs={...args,series:[{...series[0],model:descriptive}]};
    const unavailable=tools.buildXYPredictionReport(tools.prepareLiveXYPredictionInput(failedArgs));
    assert.equal(unavailable.status,'unavailable');
    const failedArchive=tools.captureXYPredictionArchiveFits({...failedArgs,cache});
    assert.equal(failedArchive.entries[0].model,null);
    assert.ok(tools.prepareXYPredictionArchiveRestore({...failedArgs,archiveFits:failedArchive,report:unavailable}));
    assert.throws(()=>tools.prepareLiveXYPredictionInput({...args,series:[{...series[0],
      model:{...series[0].model,xyFitIdentity:undefined}}]}),/Unverified or stale/);
    const representative={...series[0].model,diagnostics:{...series[0].model.diagnostics,parameterIdentification:'ill-conditioned'}};
    const partial=tools.buildXYPredictionReport(tools.prepareLiveXYPredictionInput({...args,
      series:[{...series[0],model:representative}]}));
    assert.equal(partial.status,'partial');
    const row=tools.projectXYPredictionRows(partial)[0];
    assert.equal(row.status,'representative');
    assert.equal(row.estimateReason,'ill-conditioned');
    assert.equal(row.intervalStatus,'unavailable');
  }
});

test('ordinary linear prediction input uses live estimator proofs in all eight XY source configurations',()=>{
  const settings={enabled:true,includeUnknowns:true,forwardInterval:'mean',inverseInterval:'prediction',
    targets:[{id:'one',direction:'forward',target:2.5}]};
  const source=(matrix,revision=1)=>({sourceIdentity:'owner',sourceRevision:revision,
    rowIds:matrix.map((_,i)=>10+i),columnIds:matrix[0].map((_,i)=>100+i)});
  for(const grouped of [false,true]) for(const type of ['line','scatter']) for(const typed of [false,true]){
    const count=grouped?2:1,replicates=grouped?2:1,width=typed?3:replicates;
    const rows=[['X',...Array.from({length:count},(_,i)=>typed?['A','','']:Array(width).fill('A')).flat()],
      ...[1,2,3,4].map(x=>[x,...Array.from({length:count},(_,i)=>typed?[2*x+i+(x===3?.5:0),1,3]
        :Array.from({length:width},(_,j)=>2*x+i+j+(x===3?.5:0))).flat()]),
      ['',...Array.from({length:count},(_,i)=>typed?[5+i,1,3]:Array(width).fill(5+i)).flat()],
      [2.5,...Array(count*width).fill('')]];
    const matrix=type==='scatter'?rows.map((row,i)=>[i?'p'+i:'Label',...row]):rows;
    const ev=source(matrix);
    const unit='individual',kind=typed?'entered-summary-moments-v1':'raw';
    let context;
    if(typed){
      const snapshot={schema:{layout:type==='scatter'?'xy-labelled':'xy',datasets:count,
        format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}},matrix,sourceEvidence:ev};
      context=type==='line'?line.buildSummaryStatsInput(snapshot,'linear',unit,settings)
        :scatter.buildStatsContextPayload({summarySnapshot:snapshot,summaryObservationUnit:unit,predictionSettings:settings});
    }else if(type==='line'){
      const model=line.build2dSeriesDataModel(matrix,{replicates,sourceEvidence:ev,sourceExclusions:{},
        rowIds:matrix.map((_,i)=>i),columnIds:matrix[0].map((_,i)=>i),
        predictionOptions:{includeUnknowns:true,observationUnit:unit}});
      context=line.buildRawStatsInput(model,unit,settings);
    }else{
      const analysis={data:matrix,rowCount:matrix.length,colCount:matrix[0].length,sourceEvidence:ev,
        toPhysicalRow:r=>r,toPhysicalColumn:c=>c,isSourceCellExcluded:()=>false};
      const layout={grouped,labelCol:0,xCol:1,yCol:2,xCols:[1],
        yCols:Array.from({length:count*replicates},(_,i)=>2+i),
        groups:Array.from({length:count},(_,i)=>({index:i,startCol:2+i*replicates,endCol:1+(i+1)*replicates,label:'A'}))};
      const columns=scatter.resolveSourceColumns(analysis,layout);
      const series={plotObjectIdAt:()=>null,nativeDatasetIdAt:()=>null};
      const records=matrix.slice(1).map((_,i)=>scatter.readXYSourceRow(analysis,layout,columns,series,i+1,
        {includeUnknowns:true,observationUnit:unit}));
      context=scatter.buildStatsContextPayload({statisticalObservations:records.flatMap(r=>r.observations),
        groupedScatterActive:grouped,observationUnit:unit,predictionSettings:settings,
        predictionDatasets:columns.sourceDatasets.map(sourceDataset=>({sourceDataset,label:'A'})),
        predictionTargets:records.flatMap(r=>r.predictionTargets)});
    }
    const fitOptions={mode:'linear',method:'ols',observationUnit:unit,fitSpec:typed?{observationUnit:unit}:{}};
    // Use the ordinary component's scientific context and estimator path,
    // not the prediction target collection, to establish every fit.
    const ordinary=type==='line'?context.series:context.groupedSeries.length?context.groupedSeries
      :[{sourceDataset:context.sourceDataset,points:context.points}];
    const xyFitCache=tools.ownerXYFitCache({tabId:type,cache:{}});
    const fitted=typed?tools.fitSummarySeries(ordinary.map((entry,i)=>({...entry,sourceIndex:i})),{...fitOptions,xyFitCache}):null;
    const modeled=ordinary.map((entry,i)=>({...entry,regression:typed?fitted.results.get(i)
      :type==='line'?line.computeLineStats(entry.points,'none',{regressionMode:'linear',observationUnit:unit,xyFitCache}).regression
        :scatter.computeScatterStats(entry.points,'none',{regressionMode:'linear',fitMethod:'ols',observationUnit:unit,xyFitCache}).regression}));
    const ordinaryOutcomes=type==='line'?line.predictionFitOutcomes({series:modeled})
      :scatter.predictionFitOutcomes(context,typed||grouped?{groupedSeriesStats:modeled.map(entry=>({
        sourceDataset:entry.sourceDataset,stats:{regression:entry.regression}
      }))}:{regression:modeled[0].regression});
    const series=tools.bindXYPredictionFitOutcomes(context.predictionSeries,ordinaryOutcomes,kind);
    assert.equal(series.length,count);
    assert.ok(series.every(entry=>entry.model?.xyFitIdentity),`${type}: grouped=${grouped}, typed=${typed}`);
    assert.ok(series.every(entry=>entry.predictionTargets.length===(typed?2:replicates+1)));
    const build=(entries,sourceEvidence=ev,extra={})=>tools.prepareLiveXYPredictionInput({
      settings,series:entries,sourceEvidence,inputKind:kind,observationUnit:unit,fitOptions,...extra});
    const outcomes=series.map(({sourceDataset,model})=>({sourceDataset,model})).reverse();
    const bound=tools.bindXYPredictionFitOutcomes(context.predictionSeries,outcomes,kind);
    assert.deepEqual(bound.map(entry=>entry.model),series.map(entry=>entry.model));
    assert.throws(()=>tools.bindXYPredictionFitOutcomes(context.predictionSeries,outcomes.slice(1),kind),/Missing ordinary fit outcome/);
    assert.throws(()=>tools.bindXYPredictionFitOutcomes(context.predictionSeries,[...outcomes,outcomes[0]],kind),/ambiguous ordinary fit/);
    assert.throws(()=>tools.bindXYPredictionFitOutcomes(context.predictionSeries,[{...outcomes[0],
      sourceDataset:{...outcomes[0].sourceDataset,sourceRevision:999}},...outcomes.slice(1)],kind),/ordinary fit outcome identity/);
    const input=build(bound),report=tools.buildXYPredictionReport(input);
    assert.equal(report.status,'ok',type+' '+kind+' '+grouped);
    assert.equal(report.outcomes.length,count*(typed?3:replicates+2));
    assert.ok(report.outcomes.every(row=>Number.isFinite(row.estimate)));
    assert.ok(tools.verifyXYPredictionReport(report,input));
    const overrides={...settings,unknownForwardInterval:'none',unknownInverseInterval:'none'};
    const mixed=build(bound,ev,{settings:overrides});
    const mixedReport=tools.buildXYPredictionReport(mixed);
    assert.equal(mixed.fitSignature,input.fitSignature);
    assert.notEqual(mixedReport.signature,report.signature);
    assert.ok(mixedReport.outcomes.some(row=>row.identity.kind==='explicit'));
    assert.ok(mixedReport.outcomes.some(row=>row.identity.kind==='table'));
    assert.ok(mixedReport.outcomes.every(row=>row.interval===(row.identity.kind==='table'?'none':'mean')));
    assert.deepEqual(tools.normalizeXYPredictionSettings({...settings,unknownForwardInterval:null,unknownInverseInterval:null}),
      tools.normalizeXYPredictionSettings(settings));
    assert.equal(tools.classifyXYPredictionPreferenceChange({predictionSettings:settings},{predictionSettings:overrides}),'report');
    assert.throws(()=>tools.normalizeXYPredictionSettings({...settings,unknownForwardInterval:'invalid'}),/Invalid prediction interval/);
    const archiveFits=tools.captureXYPredictionArchiveFits({series:bound,inputKind:kind,
      observationUnit:unit,fitOptions,cache:xyFitCache});
    assert.ok(archiveFits);
    const summaries=JSON.parse(JSON.stringify(bound.map(entry=>tools.createSummary(entry.model))));
    const ordinaryArgs={series:context.predictionSeries,summaries,fitContextSignature:'current ordinary context',
      inputKind:kind,observationUnit:unit,fitOptions};
    const receipt=tools.captureOrdinaryXYFitArchive({...ordinaryArgs,cache:xyFitCache});
    assert.ok(receipt,type+' '+kind+' '+grouped+' ordinary archive');
    const restoredOrdinary=tools.createXYFitCache(),siblingCache=tools.createXYFitCache();
    const staged=tools.prepareOrdinaryXYFitArchiveRestore({...ordinaryArgs,receipt:JSON.parse(JSON.stringify(receipt))});
    assert.ok(staged);
    assert.equal(restoredOrdinary.stats().size,0);
    assert.ok(staged.adopt(restoredOrdinary));
    assert.deepEqual(restoredOrdinary.stats(),{hits:0,misses:0,size:count});
    const reusedOrdinary=tools.readCachedXYPredictionFitOutcomes({...ordinaryArgs,cache:restoredOrdinary});
    assert.deepEqual(reusedOrdinary.map(entry=>tools.createSummary(entry.model)),bound.map(entry=>tools.createSummary(entry.model)));
    assert.equal(restoredOrdinary.stats().misses,0);
    assert.equal(siblingCache.stats().size,0);
    // Receipt reuse must not skip re-admission after a different fit has
    // replaced the same physical dataset in the owner cache.
    const reuseArgs={...ordinaryArgs,receipt,cache:restoredOrdinary};
    assert.equal(tools.admitOrdinaryXYFitArchive(reuseArgs),true);
    const admittedRevision=restoredOrdinary.revision();
    assert.equal(tools.admitOrdinaryXYFitArchive(reuseArgs),true);
    assert.equal(restoredOrdinary.revision(),admittedRevision);
    const entry=ordinary[0],differentOptions={...fitOptions,alpha:.1,xyFitCache:restoredOrdinary};
    const changedFit=typed?tools.fitSummaryRegression(entry.points,{...differentOptions,invalidRows:entry.invalidRows})
      :tools.fitRegression(entry.points,differentOptions);
    assert.ok(changedFit.xyFitIdentity);
    assert.notEqual(changedFit.xyFitIdentity.fitSignature,bound[0].model.xyFitIdentity.fitSignature);
    assert.ok(restoredOrdinary.revision()>admittedRevision);
    const missesBefore=restoredOrdinary.stats().misses;
    assert.equal(tools.admitOrdinaryXYFitArchive(reuseArgs),true);
    const afterReplacement=tools.readCachedXYPredictionFitOutcomes({...ordinaryArgs,cache:restoredOrdinary});
    assert.deepEqual(afterReplacement.map(entry=>tools.createSummary(entry.model)),bound.map(entry=>tools.createSummary(entry.model)));
    assert.equal(restoredOrdinary.stats().misses,missesBefore);
    assert.equal(tools.admitOrdinaryXYFitArchive({...reuseArgs,cache:siblingCache}),true);
    assert.equal(siblingCache.stats().size,count);
    assert.equal(tools.prepareOrdinaryXYFitArchiveRestore({...ordinaryArgs,receipt,fitContextSignature:'stale'}),null);
    const bad=JSON.parse(JSON.stringify(receipt));
    bad.archiveFits.entries[0].model+=' ';
    assert.equal(tools.prepareOrdinaryXYFitArchiveRestore({...ordinaryArgs,receipt:bad}),null);
    const wrong=JSON.parse(JSON.stringify(summaries));
    wrong[0].summary.slope+=1;
    const forged=Shared.dataViewPersistence.createOrdinaryXYFitArchiveReceipt({
      archiveFits:receipt.archiveFits,fitContextSignature:ordinaryArgs.fitContextSignature,summaries:wrong});
    assert.equal(tools.prepareOrdinaryXYFitArchiveRestore({...ordinaryArgs,summaries:wrong,receipt:forged}),null);
    const cold=tools.createXYFitCache();
    const restoreArgs={archiveFits:JSON.parse(JSON.stringify(archiveFits)),report:JSON.parse(JSON.stringify(report)),
      settings,series:context.predictionSeries,sourceEvidence:ev,inputKind:kind,observationUnit:unit,fitOptions};
    // Produce the previous linear report with its original quantile while
    // leaving fitted models, settings and physical source identities intact.
    const quantile=Shared.stats.studentTQuantile;
    let legacyReport;
    try{
      Shared.stats.studentTQuantile=(p,df)=>global.jStat.studentt.inv(p,df);
      legacyReport=tools.buildXYPredictionReport(input);
    }finally{Shared.stats.studentTQuantile=quantile;}
    assert.ok(tools.prepareXYPredictionArchiveRestore({...restoreArgs,report:legacyReport}));
    const forgedLegacy=JSON.parse(JSON.stringify(legacyReport));
    forgedLegacy.outcomes[0].estimate+=1e-5;
    assert.equal(tools.prepareXYPredictionArchiveRestore({...restoreArgs,report:forgedLegacy}),null);
    const restored=tools.prepareXYPredictionArchiveRestore(restoreArgs);
    assert.ok(restored,type+' '+kind+' '+grouped);
    assert.ok(tools.prepareXYPredictionArchiveRestore({...restoreArgs,settings:overrides,
      report:JSON.parse(JSON.stringify(mixedReport))}));
    assert.equal(tools.prepareXYPredictionArchiveRestore({...restoreArgs,settings:overrides}),null);
    assert.equal(cold.stats().size,0);
    assert.ok(restored.adopt(cold));
    const coldOutcomes=tools.readCachedXYPredictionFitOutcomes({series:context.predictionSeries,
      inputKind:kind,observationUnit:unit,fitOptions,cache:cold});
    assert.deepEqual(tools.buildXYPredictionReport(build(tools.bindXYPredictionFitOutcomes(
      context.predictionSeries,coldOutcomes,kind))),report);
    const modifiedReport=JSON.parse(JSON.stringify(report));
    modifiedReport.outcomes[0].estimate+=1;
    assert.equal(tools.prepareXYPredictionArchiveRestore({...restoreArgs,report:modifiedReport}),null);
    assert.equal(tools.prepareXYPredictionArchiveRestore({...restoreArgs,
      sourceEvidence:{...ev,sourceRevision:ev.sourceRevision+1}}),null);
    const wrongIdentity=JSON.parse(JSON.stringify(archiveFits));
    wrongIdentity.entries[0].identity.fitSignature+='invalid';
    assert.equal(tools.prepareXYPredictionArchiveRestore({...restoreArgs,archiveFits:wrongIdentity}),null);
    const hits=xyFitCache.stats().hits;
    const cached=tools.readCachedXYPredictionFitOutcomes({series:context.predictionSeries,
      inputKind:kind,observationUnit:unit,fitOptions,cache:xyFitCache});
    assert.ok(cached,type+' '+kind+' '+grouped);
    assert.equal(xyFitCache.stats().hits,hits+count);
    const reused=tools.bindXYPredictionFitOutcomes(context.predictionSeries,cached,kind);
    assert.deepEqual(tools.buildXYPredictionReport(build(reused)),report);
    const updated=series.map(entry=>{
      const sourceDataset={...entry.sourceDataset,sourceRevision:2};
      return {...entry,sourceDataset,points:entry.points.map(p=>({...p,sourceDataset})),
        predictionTargets:entry.predictionTargets.map(p=>({...p,sourceDataset,target:p.target+0.01}))};
    });
    const after=tools.buildXYPredictionReport(build(updated,{...ev,sourceRevision:2}));
    assert.equal(after.fitSignature,report.fitSignature);
    assert.notEqual(after.signature,report.signature);
    assert.equal(after.sourceRevision,2);
    const stale=updated.map((entry,i)=>i===0?{...entry,points:entry.points.map((p,j)=>j===0?
      {...p,y:p.y+1,...(p.moments?{moments:{...p.moments,mean:p.y+1}}:{})}:p)}:entry);
    assert.throws(()=>build(stale,{...ev,sourceRevision:2}),/stale ordinary/);
    if(grouped){
      assert.throws(()=>build([{...series[0],model:series[1].model},series[1]]),/stale ordinary/);
      const partial=tools.buildXYPredictionReport(build([series[0],{...series[1],model:null}]));
      assert.equal(partial.status,'partial');
    }
    assert.throws(()=>build(series,{...ev,sourceIdentity:'foreign'}),/current physical datasets/);
  }
});

test('raw grouped prediction detects committed blank roles even when the ordinary analysis columns are inactive',()=>{
  const matrix=[['Label','X','A','A','B','B'],['a',1,2,3,'',''],['b',2,5,6,'',''],['c',3,6,8,'','']];
  const evidence={sourceIdentity:'owner',sourceRevision:1,rowIds:[0,1,2,3],columnIds:[0,1,2,3,4,5]};
  const analysis={data:matrix,rowCount:matrix.length,colCount:6,sourceEvidence:evidence,
    toPhysicalRow:r=>r,toPhysicalColumn:c=>c,isColumnExcluded:c=>c>=4,
    isSourceCellExcluded:(r,c)=>r===3&&c===4};
  const layout={grouped:true,labelCol:0,xCol:1,yCol:2,xCols:[1],yCols:[2,3,4,5],
    groups:[{index:0,startCol:2,endCol:3,label:'A'},{index:1,startCol:4,endCol:5,label:'B'}]};
  const columns=scatter.resolveSourceColumns(analysis,layout);
  assert.equal(columns.groups.length,1);
  const series={plotObjectIdAt:()=>null,nativeDatasetIdAt:()=>null};
  const targets=matrix.slice(1).flatMap((_,i)=>scatter.readXYSourceRow(analysis,layout,columns,series,i+1,
    {includeUnknowns:true,observationUnit:'individual'}).predictionTargets);
  assert.deepEqual(targets.map(p=>[p.datasetIndex,p.direction,p.target,p.sourceBinding.columnIds]),
    [[1,'forward',1,[4,5]],[1,'forward',2,[4,5]]]);
});

test('raw XY role admission retains named empty and excluded blocks but not materialized spare groups',()=>{
  const summary=Shared.summaryData;
  // Both real response blocks have two physical slots. A seeded Series 5
  // heading and allocated trailing IDs do not commit another dataset.
  const source=[['X title','A','','B','','','','','Series 5','','',''],
    [1,2,3,'','','','','','','','',''],[2,4,5,'','','','','','','','','']];
  const makeEvidence=matrix=>({sourceIdentity:'role-owner',sourceRevision:3,
    rowIds:matrix.map((_,i)=>10+i),columnIds:matrix[0].map((_,i)=>100+i)});
  const masked=source.map(row=>row.map((cell,col)=>col>=3?null:cell));
  for(const included of [false,true]){
    const evidence=makeEvidence(source);
    const columnIds=source[0].map((_,i)=>i);
    const roles=summary.describeRawXYSourceColumns(source,evidence,columnIds);
    assert.equal(summary.rawXYSourceResponseExtent(roles,1),3);
    const model=line.build2dSeriesDataModel(masked,{replicates:2,sourceEvidence:evidence,
      sourceRoleColumns:roles,rowIds:[0,1,2],columnIds,sourceExclusions:{},
      predictionOptions:{includeUnknowns:included,observationUnit:'mean'}});
    assert.equal(model.series.length,2);
    assert.deepEqual(model.series.map(entry=>entry.sourceDataset.columnIds),[[101,102],[103,104]]);
    assert.equal(model.seriesWithData.length,1);
    assert.equal(model.series[1].predictionTargets?.length??0,included?2:0);
    const scatterSource=source.map((r,i)=>[i?'p'+i:'Label',...r]);
    const scatterMatrix=masked.map((r,i)=>[i?'p'+i:'Label',...r]);
    const scatterEvidence={...evidence,columnIds:[999,...evidence.columnIds]};
    const scatterRoles=summary.describeRawXYSourceColumns(scatterSource,scatterEvidence,scatterSource[0].map((_,i)=>i));
    const layout=scatter.buildColumnLayout(scatterMatrix,{graphType:'scatter',tableFormat:'grouped',
      replicates:2,groupedXReplicates:false},scatterRoles);
    assert.equal(layout.seriesCount,2);
    const columns=scatter.resolveSourceColumns({data:scatterMatrix,colCount:scatterMatrix[0].length,
      sourceEvidence:scatterEvidence,toPhysicalColumn:c=>c,isColumnExcluded:c=>c>=4},layout);
    assert.deepEqual(columns.sourceDatasets.map(entry=>entry.datasetId),model.series.map(entry=>entry.sourceDataset.datasetId));
    assert.equal(columns.groups.length,1);
    const rows=scatterMatrix.slice(1).map((_,i)=>scatter.readXYSourceRow({
      data:scatterMatrix,sourceEvidence:scatterEvidence,toPhysicalColumn:c=>c,toPhysicalRow:r=>r,
      isSourceCellExcluded:()=>false
    },layout,columns,{plotObjectIdAt:()=>null,nativeDatasetIdAt:()=>null},i+1,
    {includeUnknowns:included,observationUnit:'mean'}));
    assert.equal(rows.flatMap(r=>r.predictionTargets||[]).length,included?2:0);
    // A real source response in an otherwise unnamed block still commits
    // that block even when the ordinary analysis excludes every value.
    const excluded=source.map(row=>row.slice());
    excluded[0][3]='';excluded[1][4]=0;
    const excludedRoles=summary.describeRawXYSourceColumns(excluded,evidence,columnIds);
    assert.equal(summary.rawXYSourceResponseExtent(excludedRoles,1),4);
    const blank=source.map(row=>row.slice());blank[0][3]='';
    assert.equal(summary.rawXYSourceResponseExtent(summary.describeRawXYSourceColumns(blank,evidence,columnIds),1),2);
    const aliases=summary.describeRawXYSourceColumns(source,{...evidence,columnIds:evidence.columnIds.map((id,i)=>i===3?null:id)},columnIds);
    assert.equal(summary.rawXYSourceResponseExtent(aliases,1),2);
  }
});

test('live prediction role policy is common to raw and summary owner projections',()=>{
  const settings=tools.normalizeXYPredictionSettings({enabled:true,includeUnknowns:true,
    targets:[{id:'p',direction:'forward',target:3}]});
  const options={settings,mode:'linear',method:'ols',rawSource:true,eligible:true};
  const admitted=tools.resolveLiveXYPredictionSettings(options);
  assert.deepEqual(admitted,settings);
  assert.notStrictEqual(admitted.targets,settings.targets);
  for(const mode of ['doseResponse4pl','doseResponse5pl']){
    assert.deepEqual(tools.resolveLiveXYPredictionSettings({...options,mode}),tools.normalizeXYPredictionSettings(settings));
  }
  for(const override of [{mode:'doseResponse3pl'},{method:'wls'},{rawSource:false},{eligible:false},
    {fitSpec:{globalFit:{enabled:true}}},{settings:{...settings,enabled:false}}]){
    assert.equal(tools.resolveLiveXYPredictionSettings({...options,...override}),undefined);
  }
  const schema={layout:'xy',datasets:1,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const matrix=[['X','A','',''],[1,2,1,3],[2,4,1,3],[3,7,1,3],['',5,1,4],[2.5,'','','']];
  const snapshot={schema,matrix,sourceEvidence:{sourceIdentity:'shared-role-policy',sourceRevision:1,
    rowIds:matrix.map((_,i)=>10+i),columnIds:matrix[0].map((_,i)=>20+i)}};
  for(const observationUnit of ['individual','mean']){
    const scatterContext=scatter.buildStatsContextPayload({summarySnapshot:snapshot,summaryObservationUnit:observationUnit,
      predictionSettings:admitted});
    const lineContext=line.buildSummaryStatsInput(snapshot,'linear',observationUnit,admitted);
    assert.deepEqual(scatterContext.groupedSeries[0].points,lineContext.series[0].points);
    assert.deepEqual(scatterContext.groupedSeries[0].invalidRows,lineContext.series[0].invalidRows);
    assert.deepEqual(scatterContext.predictionSeries[0].predictionTargets,lineContext.predictionSeries[0].predictionTargets);
    assert.equal(scatterContext.predictionSeries[0].predictionTargets.length,2);
    const inactive=tools.resolveLiveXYPredictionSettings({...options,rawSource:false});
    assert.equal(scatter.buildStatsContextPayload({summarySnapshot:snapshot,predictionSettings:inactive})
      .groupedSeries[0].invalidRows.length,1);
    assert.equal(line.buildSummaryStatsInput(snapshot,'linear',observationUnit,inactive)
      .series[0].invalidRows.length,1);
  }
});

test('summary unknowns are partitioned before validation without treating invalid or excluded cells as requests',()=>{
  const schema={layout:'xy',datasets:2,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const matrix=[['X','A','','','B','',''],[1,2,1,3,4,1,3],[2,4,1,3,8,1,3],['',5,1,4,10,1,4],[3,'','','',12,1,3],[4,'','','',16,1,3],['bad',9,1,4,'','','']];
  const snapshot={schema,matrix,rowIds:[0,11,12,13,14,15,16],columnIds:[0,21,22,23,24,25,26],
    isExcluded:(r,c)=>r===5&&c===1};
  for(const type of ['scatter','line']){
    const original=Shared.summaryData.xyMeanInput(snapshot,type);
    assert.deepEqual(original.series[0].invalidRows.map(r=>r.sourceRowId),[13,16]);
    const result=Shared.summaryData.xyMeanInput(snapshot,type,{includeUnknowns:true,observationUnit:'individual'});
    assert.deepEqual(result.series[0].points.map(r=>r.sourceRowId),[11,12]);
    assert.deepEqual(result.series[0].invalidRows.map(r=>r.sourceRowId),[16]);
    assert.deepEqual(result.series[0].predictionTargets.map(r=>[r.sourceRowId,r.direction,r.target,r.newObservationCount,r.sourceColumns]),
      [[13,'inverse',5,4,[21]],[14,'forward',3,1,[21]]]);
    assert.deepEqual(result.series[1].predictionTargets.map(r=>[r.sourceRowId,r.direction,r.target]),[[13,'inverse',10]]);
    const mean=Shared.summaryData.xyMeanInput(snapshot,type,{includeUnknowns:true,observationUnit:'mean'});
    assert.equal(mean.series[0].predictionTargets[0].newObservationCount,1);
  }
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
    ['doseResponse5pl','5pl-sigmoid-domain-v11','5pl-sigmoid-domain-v12'],
    ['doseResponse3pl','3pl-centered-optimizer-v11','3pl-sigmoid-domain-v12'],
    ['bindingCompetitive','nonlinear-centered-optimizer-v8','nonlinear-admitted-optimizer-v9'],
    ['doseResponse4pl','4pl-active-set-v11','4pl-active-set-v12'],
    ['logistic','4pl-active-set-v11','4pl-active-set-v12']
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
