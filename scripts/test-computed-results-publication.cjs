#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
global.window=global;global.Shared={};
for(const name of ['dataTransforms','dataViewPersistence','dataViews']) {
  require(path.join(__dirname,'../js/shared',`${name}.js`));
}
const tests=[];
const check=(label,fn)=>{fn();tests.push(label);};
const init=()=>Shared.dataViews.createManager({componentKey:'heatmap', initialData:[['X','Y'],[1,2],[2,3]]});
const a=init(),b=init();
const key='heatmap:correlation-matrix';
const spec={type:'heatmapCorrelationMatrix',axis:'columns',method:'pearson',numericalVersion:Shared.dataViewPersistence.HEATMAP_NUMERICAL_VERSION};
const publish=(owner,data,options={})=>owner.publishComputedView({
  title:'Correlation matrix',data,sourceViewId:'raw',expectedSourceRevision:owner.getView('raw').revision,computationKey:key,
  transformSpec:spec,summary:{transform:'correlation',method:'pearson'},activate:false,...options
});
const original=[['Name','X','Y'],['X',1,1],['Y',1,1]];
const first=publish(a,original);
check('publishing analysis output makes a read-only view with stable provenance',()=>{
  assert.ok(first);
  assert.equal(first.kind,'derived');
  assert.equal(first.replayable,false);
  assert.equal(first.sourceViewId,'raw');
  assert.equal(first.computationKey,key);
  assert.equal(first.sourceDatasetRevision,a.getView('raw').revision);
  assert.equal(a.getViewCount(),2);
  assert.equal(a.updateViewData(first.id,[['OVERWRITTEN']]),false);
});
check('republishing an equal computation does not duplicate a view',()=>{
  const next=publish(a,original);
  assert.equal(next,first);
  assert.equal(a.getViewCount(),2);
});
check('source mutation invalidates only its own dependent result',()=>{
  publish(b,original);
  a.updateViewData('raw',[['X','Y'],[1,4],[2,9]]);
  assert.equal(a.getView(first.id).sourceDataStale,true);
  assert.equal(b.getViews().find(v=>v.kind==='derived').sourceDataStale,false);
  assert.equal(a.activateView(first.id),null);
});
check('recomputed result republishes into original identity and revision',()=>{
  const revised=[['Name','X','Y'],['X',1,0.9],['Y',0.9,1]];
  const previousRevision=first.revision;
  const republished=publish(a,revised);
  assert.equal(republished,first);
  assert.equal(first.id,republished.id);
  assert.equal(republished.sourceDataStale,false);
  assert.ok(first.revision>previousRevision);
  assert.equal(republished.sourceDatasetRevision,a.getView('raw').revision);
  assert.equal(republished.data[1][2],0.9);
  assert.equal(a.activateView(first.id),first);
  assert.equal(a.getViewCount(),2);
});
check('computed output is defensively snapshotted at publication',()=>{
  const input=[['Label','X'],['A',5]];
  publish(a,input);
  input[1][1]=12345;
  assert.equal(first.data[1][1],5);
});
check('downstream transformations recompute when an analysis republishes',()=>{
  const derived=a.applyTransform({type:'add',value:2},{
    title:'Correlation +2',sourceViewId:first.id,activate:false,
    transformOptions:{headerRows:1,startCol:1,endCol:1}
  });
  assert.equal(derived.ok,true);
  const next=[['Label','X'],['A',12]];
  publish(a,next);
  assert.equal(a.getView(derived.view.id).data[1][1],14);
  assert.equal(a.getView(derived.view.id).sourceDataStale,false);
});
check('orphan, stale, invalid, or cyclic source publications are rejected',()=>{
  assert.equal(publish(a,original,{sourceViewId:'missing'}),null);
  assert.equal(publish(a,original,{sourceViewId:first.id,viewId:first.id}),null);
  assert.equal(publish(a,original,{sourceViewId: 'raw',viewId:'raw'}),null);
  assert.equal(publish(a,original,{transformSpec:{type:'add',value:3}}),null);
  a.updateViewData('raw',[['X','Y'],[8,9]]);
  assert.equal(a.publishComputedView({sourceViewId:first.id,expectedSourceRevision:first.revision,computationKey:'other',
    transformSpec:{type:'customResult',runtimeOnly:true},data:[['X'],[1]]}),null);
});
check('owner cannot publish obsolete results or hijack another computation identity',()=>{
  const owner=init();
  const current=publish(owner,original);
  const unrelated=owner.publishComputedView({sourceViewId:'raw',expectedSourceRevision:owner.getView('raw').revision,computationKey:'hist:frequency-table',
    transformSpec:{type:'histFrequencyTable'},data:[['Bin','N'],[1,3]]});
  assert.ok(unrelated);
  const originalData=unrelated.data.map(row=>row.slice());
  const parentRevision=owner.getView('raw').revision;
  owner.updateViewData('raw',[['X','Y'],[7,8],[8,9]]);
  assert.equal(publish(owner,original,{expectedSourceRevision:parentRevision}),null);
  assert.equal(publish(owner,original,{expectedSourceRevision:undefined}),null);
  assert.equal(publish(owner,original,{expectedSourceRevision:null}),null);
  assert.equal(publish(owner,original,{viewId:unrelated.id}),null);
  assert.equal(owner.publishComputedView({sourceViewId:'raw',expectedSourceRevision:owner.getView('raw').revision,viewId:current.id,
    computationKey:key,transformSpec:{type:'histFrequencyTable'},data:[['Bin'],[8]]}),null);
  assert.deepEqual(unrelated.data,originalData);
  const orphan=owner.createDerivedView({title:'Orphan result',data:[[12]],
    sourceViewId:'missing-upstream',transformSpec:{type:'external'},activate:false});
  // Orphans are now rejected at creation; do not try to publish downstream
  // from a view whose creation correctly failed.
  assert.equal(orphan,null);
  assert.equal(owner.getView(current.id).sourceDataStale,true);
  assert.equal(owner.getView(unrelated.id).sourceDataStale,true);
});
check('persisting restores computation identity without importing saved stats as calculations',()=>{
  publish(a,original);
  const saved=a.serialize({includeData:true});
  const restored=Shared.dataViews.createManager({componentKey:'heatmap',initialData:[]});
  assert.ok(restored.deserialize(saved,{fallbackData:a.getView('raw').data,silent:true}));
  const old=restored.getView(first.id);
  assert.equal(old.computationKey,key);
  assert.equal(old.data[1][1],1);
  // A newly calculated result is republished; a saved matrix is not executed
  // by Graphitix's calculation engine, nor trusted as a new computation.
  const newMatrix=[['Name','X','Y'],['X',1,-1],['Y',-1,1]];
  restored.updateViewData('raw',[['X','Y'],[99,100]]);
  assert.equal(restored.getView(first.id).sourceDataStale,true);
  assert.equal(publish(restored,newMatrix).data[1][2],-1);
});
check('owner-only invalidation callback receives source and computed result identities',()=>{
  const calls=[];
  const manager=Shared.dataViews.createManager({componentKey:'hist',
    initialData:[['A'],[3]],onComputedInvalidated:event=>calls.push(event)});
  const v=manager.publishComputedView({sourceViewId:'raw',expectedSourceRevision:manager.getView('raw').revision,computationKey:'hist:frequency-table',
    transformSpec:{type:'histFrequencyTable',runtimeOnly:true},data:[['Bin','N'],[1,1]]});
  assert.ok(v);
  manager.updateViewData('raw',[['A'],[4]]);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0],{sourceViewId:'raw',componentKey:'hist',
    affected:[{id:v.id,computationKey:'hist:frequency-table',type:'histFrequencyTable',sourceViewId:'raw'}]});
});
check('failed owner scheduling never aborts the authoritative Raw edit',()=>{
  const manager=Shared.dataViews.createManager({componentKey:'hist',
    initialData:[['A'],[3]],onComputedInvalidated:()=>{throw Error('renderer unavailable');}});
  const v=manager.publishComputedView({sourceViewId:'raw',expectedSourceRevision:manager.getView('raw').revision,computationKey:'hist:frequency-table',
    transformSpec:{type:'histFrequencyTable',runtimeOnly:true},data:[['Bin','N'],[1,1]]});
  assert.ok(v);
  assert.equal(manager.updateViewData('raw',[['A'],[4]]),true);
  assert.equal(manager.getView('raw').data[1][0],4);
  assert.equal(manager.getView(v.id).sourceDataStale,true);
});
console.log(`PASS ${tests.length} source-bound computed-result publication contracts:\n`+tests.map(x=>'  ✓ '+x).join('\n'));
