#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
global.window = global;
global.Shared = {};
for(const name of ['dataTransforms','dataViewPersistence','dataViews','linkedDatasets']) {
  require(path.join(root,'js/shared',`${name}.js`));
}
const {dataViews, dataViewPersistence, linkedDatasets} = Shared;
const checks = [];
function check(name, fn){fn(); checks.push(name);}
const original = [['X','Y'],[10,30],[100,50]];
const a = dataViews.createManager({componentKey:'scatter', initialData:original});
const b = dataViews.createManager({componentKey:'scatter', initialData:[['X','Y'],[50,1000]]});
check('source matrices are snapshots, not aliases of mutable grids',()=>{
  original[1][0]=999;
  assert.equal(a.getView('raw').data[1][0],10);
});
const first=a.applyTransform({type:'log',base:10,pseudoCount:0},{
  title:'log10 X',transformOptions:{headerRows:1,startCol:0,endCol:0}});
check('X-only transform keeps Y observations unchanged',()=>{
  assert.equal(first.ok,true);
  assert.equal(first.view.data[1][0],1);
  assert.equal(first.view.data[1][1],30);
});
const second=a.applyTransform({type:'scale',factor:2},{
  sourceViewId:first.view.id,transformOptions:{headerRows:1,startCol:0,endCol:0},activate:false});
check('chained transformation has distinct source identity',()=>{
  assert.equal(second.ok,true);
  assert.equal(second.view.data[1][0],2);
});
a.createDerivedView({title:'Residuals',data:[['Residual'],[42]],sourceViewId:'raw',
  transformSpec:{type:'residuals',runtimeOnly:true,numericalVersion:dataViewPersistence.REGRESSION_RESIDUAL_VERSION},activate:false});
const residualId=a.getViews().find(view=>view.title==='Residuals').id;
const republishResiduals=()=>a.publishComputedView({viewId:residualId,sourceViewId:'raw',
  expectedSourceRevision:a.getView('raw').revision,computationKey:'scatter:residuals',
  transformSpec:{type:'residuals',runtimeOnly:true,numericalVersion:dataViewPersistence.REGRESSION_RESIDUAL_VERSION},
  data:[['Residual'],[13]]});
check('raw edits recompute multiple levels and invalidate non-replayable results',()=>{
  a.activateView('raw');
  const changed=a.updateActiveData([['X','Y'],[1000,30],[100,50]],{userMutation:true});
  assert.equal(changed,true);
  assert.ok(Math.abs(a.getView(first.view.id).data[1][0]-3)<1e-12);
  assert.ok(Math.abs(a.getView(second.view.id).data[1][0]-6)<1e-12);
  assert.equal(a.getView(first.view.id).data[1][1],30);
  assert.equal(a.getView(residualId).sourceDataStale,true);
  assert.equal(a.activateView(residualId),null);
  assert.equal(a.getView('raw').data[1][0],1000);
});
check('computed views cannot be overwritten by grid mutation API',()=>{
  a.activateView(first.view.id);
  assert.equal(a.updateActiveData([['X','Y'],['CORRUPTED',200]]),false);
  assert.equal(a.updateViewData(second.view.id,[['CORRUPTED']]),false);
  assert.ok(Math.abs(a.getView(first.view.id).data[1][0]-3)<1e-12);
});
check('existing data-view record references follow recalculation',()=>{
  a.activateView('raw');
  a.updateActiveData([['X','Y'],[10,30],[100,50]]);
  assert.equal(first.view.data[1][0],1);
  assert.equal(second.view.data[1][0],2);
});
check('analysis recomputation explicitly publishes a new read-only result',()=>{
  assert.equal(republishResiduals().id,residualId);
  assert.equal(a.getView(residualId).sourceDataStale,false);
  assert.equal(a.activateView(residualId)?.data[1][0],13);
  assert.equal(a.updateActiveData([['Residual'],[999]]),false);
});
check('analysis republishing equal values clears a stale status',()=>{
  a.activateView('raw');
  a.updateActiveData([['X','Y'],[11,30],[100,50]]);
  assert.equal(a.getView(residualId).sourceDataStale,true);
  assert.equal(republishResiduals().id,residualId);
  assert.equal(a.getView(residualId).sourceDataStale,false);
  a.updateActiveData([['X','Y'],[10,30],[100,50]]);
  assert.equal(republishResiduals().id,residualId);
});
check('15 views never cause silent deletion of user results',()=>{
  a.activateView('raw');
  for(let i=0;i<15;i++)a.applyTransform({type:'add',value:i},{title:`Addition ${i}`,activate:false,transformOptions:{headerRows:1,startCol:1}});
  assert.equal(a.getViewCount(),19);
});
check('another session has isolated raw/derived values',()=>{
  const x=b.applyTransform({type:'log',base:10},{transformOptions:{headerRows:1,startCol:0,endCol:0}});
  assert.ok(Math.abs(x.view.data[1][0]-Math.log10(50))<1e-12);
  assert.equal(a.getView('raw').data[1][0],10);
});
check('reopening v4 restores current raw and replayable derived values',()=>{
  const saved=a.serialize({includeData:true});
  assert.equal(saved.version,4);
  const restored=dataViews.createManager({componentKey:'scatter',initialData:[]});
  assert.equal(restored.deserialize(saved,{fallbackData:a.getView('raw').data,silent:true}),true);
  assert.deepEqual(restored.getView(first.view.id).data,first.view.data);
  assert.equal(restored.getView(residualId).data[1][0],13);
  assert.equal(restored.getView(residualId).sourceDataStale,false);
});
check('older archives replay deterministic recipes, preserving materialized outputs',()=>{
  const old = a.serialize({includeData:true});
  old.version=3;
  const transformed=old.views.find(v=>v.id===first.view.id);transformed.data[1][0]=9999;
  const legacy=dataViews.createManager({initialData:[]});
  legacy.deserialize(old,{fallbackData:old.views[0].data,silent:true});
  assert.equal(legacy.getView(first.view.id).data[1][0],1);
  assert.equal(legacy.getView(residualId).data[1][0],13);
});
check('inactive linked tab projection refreshes computed data on source revision',()=>{
  const serialized=b.serialize({includeData:true});
  const payload={data:b.getView('raw').data,dataViews:serialized,activeDataViewId:serialized.activeViewId};
  const changed=linkedDatasets.projectPayload(payload,[['X','Y'],[100,1000]],{stale:true});
  assert.equal(changed.dataViews.views.find(v=>v.kind==='derived').data[1][0],2);
  assert.equal(changed.dataViews.views.find(v=>v.kind==='derived').sourceDataStale,false);
  assert.equal(changed.activeDataViewId,serialized.activeViewId);
});
check('dependent outputs are invalidated when their parent view is removed',()=>{
  a.removeView(first.view.id);
  assert.equal(a.getView(second.view.id).sourceDataStale,true);
  assert.equal(a.activateView(second.view.id),null);
});
check('no mutation leaks through pure recomputation',()=>{
  const baseViews=b.serialize({includeData:true}).views;
  const before=JSON.stringify(baseViews);
  const result=dataViewPersistence.recomputeDependents(baseViews,'raw');
  assert.equal(JSON.stringify(baseViews),before);
  assert.notEqual(result.views,baseViews);
});
console.log(`PASS ${checks.length} read-only derived-data/propagation/restore contracts:\n`+checks.map(x=>`  ✓ ${x}`).join('\n'));
