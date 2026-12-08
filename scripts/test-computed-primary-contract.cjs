'use strict';
// Computed primary workspaces are source-bound, read-only graph owners, not
// ordinary editable Raw workspaces plus another AG Grid transformation view.
const assert = require('node:assert/strict');
global.window = global;
require('../js/shared/dataTransforms.js');
require('../js/shared/dataViewPersistence.js');
const linked = require('../js/shared/linkedDatasets.js');
require('../js/shared/dataViews.js');
const dataViews = global.Shared.dataViews;
const computed = Object.freeze({
  version: 1, kind: 'transform', source: 'canonical', analysisId: 'prism-native-analysis-42',
  title: 'log10(X)', transformSpec: {type:'log',base:10,pseudoCount:0},
  transformOptions: {headerRows:1,startCol:1,endCol:1}
});
const source = [['Label','X','A:1','A:2'],['',1e-10,4,8],['',1e-8,5,9]];
const payload = data => ({data, dataViews:{activeViewId:'raw',views:[
  {id:'raw',kind:'raw',title:'log10(X)',readOnly:true,data}
]}});
const tabs = [
  {id:'raw-owner',type:'scatter',payload:{data:source.map(row=>row.slice())}},
  {id:'derived-owner',type:'scatter',payload:payload([['Label','X','A:1','A:2'],['',-10,4,8],['',-8,5,9]])}
];
const store = linked.createStore({tabs});
const a = store.importView(tabs[0],{sourceKey:'project:table',data:source});
store.importView(tabs[1],{sourceKey:'project:table',data:source});
tabs[1].dataBindings[0].computed=JSON.parse(JSON.stringify(computed));
assert.equal(store.datasetCount(),1);
const project = stale => linked.projectPayload(tabs[1].payload,store.get(tabs[1].datasetId).cells,
  {binding:tabs[1].dataBindings[0],stale});
let result=project(false);
assert.equal(result.data[1][1],-10);
assert.equal(result.dataViews.views[0].readOnly,true);
assert.equal(result.dataViews.views[0].title,'log10(X)');
assert.deepEqual(result.data[1].slice(2),[4,8]);
assert.throws(()=>store.commit({datasetId:a.id,expectedRevision:0,originTabId:'derived-owner',
  changes:[{row:1,col:1,value:1e-9}]}),/computed primary/);
assert.throws(()=>store.replace({datasetId:a.id,expectedRevision:0,originTabId:'derived-owner',data:source}),/read-only/);
const edited=store.commit({datasetId:a.id,expectedRevision:0,originTabId:'raw-owner',
  changes:[{row:1,col:1,value:1e-9}]});
assert.equal(edited.changed,true);
result=project(true);
assert.equal(result.data[1][1],-9);
assert.deepEqual(result.data[1].slice(2),[4,8]);
assert.equal(tabs[0].payload.data[1][1],1e-10);
const manager=dataViews.createManager({componentKey:'scatter',initialData:result.data});
manager.initialize(result.data,{rawTitle:'log10(X)',readOnly:true});
assert.equal(manager.getViews().length,1);
assert.equal(manager.getActiveView().readOnly,true);
assert.equal(manager.updateActiveData(result.data.map(row=>row.slice())),false);
const residuals=[['Label','X','Residual'],['P1',-9,2]];
const publish=(sourceViewId,expectedSourceRevision)=>manager.publishComputedView({
  computationKey:'scatter:residuals',sourceViewId,
  transformSpec:{type:'residuals',runtimeOnly:true},
  title:'Residuals',data:residuals, expectedSourceRevision,activate:false
});
const first=publish('raw',manager.getView('raw').revision);
assert.ok(first);
const qq=manager.createDerivedView({title:'Other',data:result.data,sourceViewId:'raw',
  transformSpec:{type:'custom',expression:'x'},activate:false});
// A result has one identity per owner even when the publisher's input view
// differs from the previous execution. Legacy source/type matching alone
// created two identically named Residuals tabs.
const again=publish(qq.id,qq.revision);
assert.equal(again.id,first.id);
assert.equal(manager.getViews().filter(v=>v.computationKey==='scatter:residuals').length,1);
assert.equal(again.sourceViewId,qq.id);
const saved=manager.serialize({includeData:true});
const other=dataViews.createManager({componentKey:'scatter',initialData:source});
other.deserialize(saved,{fallbackData:result.data,silent:true,activate:false});
assert.equal(other.getView('raw').readOnly,true);
assert.equal(other.getViews().filter(v=>v.computationKey==='scatter:residuals').length,1);
for (const mutation of [
  b=>{b.transformSpec.base=2},
  b=>{b.transformOptions.endCol=2},
  b=>{b.transformSpec.evil=true},
  b=>{b.analysisId=''},
  b=>{b.source='snapshot'}
]){
  const candidate=JSON.parse(JSON.stringify(computed)); mutation(candidate);
  assert.throws(()=>linked.computePrimaryData(source,candidate),/Unsupported computed primary/);
}
const bogus=[{...tabs[0]},{...tabs[1],dataBindings:[{...tabs[1].dataBindings[0],computed:{...computed,transformSpec:{type:'log',base:2,pseudoCount:0}}}]}];
assert.throws(()=>linked.createStore({tabs:bogus}).validateTabs(bogus),/Unsupported computed primary/);
console.log('PASS: source-bound computed primary, editable-source isolation, stable diagnostics, replay and fail-closed contracts');
