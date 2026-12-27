'use strict';
const assert=require('node:assert/strict');
global.window=global;global.Main={};global.Shared={};
global.addEventListener=()=>{};
global.document={addEventListener:()=>{},querySelectorAll:()=>[],body:{},documentElement:{}};
require('../js/shared/linkedDatasets.js');
require('../js/main/session.js');
require('../js/shared/hot.js');
const { attachLinkedSourceEditor } = require('../test-support/linkedSourceEditorFixture.cjs');
const sess=global.Main.session;
const a=sess.createTab({title:'A',type:'box',payload:{type:'box',data:[['a','b'],[1,2]],config:{a:1}}});
const b=sess.createTab({title:'B',type:'heatmap',payload:{type:'heatmap',data:[['a','b'],[1,2]],config:{b:2},
  dataViews:{activeViewId:'raw',views:[{id:'raw',kind:'raw',data:[['a','b'],[1,2]]},
    {id:'derived',kind:'derived',data:[['local'],[4.5]]}]}}});
sess.workspaceState.tabs.push(a,b);
sess.linkedDatasetStore.makeLink(a,b);
const fakeGrid=attachLinkedSourceEditor({__workspaceTabId:a.id,matrix:a.payload.data,getSourceData(){return this.matrix;},loadData(data){this.matrix=data;}});
Shared.hot.__tabTablePools.box={byTab:{[a.id]:{instance:fakeGrid}}};
sess.workspaceState.activeTabId=a.id;
assert.equal(sess.commitLinkedSourceMutation(fakeGrid,{matrix:[['a','b'],[1,99]],changes:[{row:1,col:1}],source:'edit'}).changed,true);
assert.equal(sess.linkedDatasetStore.get(a.datasetId).cells[1][1],99);
assert.equal(b.linkedDatasetProjectionPending,true);
assert.equal(b.payload.data[1][1],2,'inactive tabs are not eagerly copied');
assert.equal(sess.projectLinkedDatasetTab(b),true);
assert.equal(b.linkedDatasetProjectionPending,false);
assert.equal(b.payload.data[1][1],99);
assert.equal(b.payload.config.b,2);
assert.equal(b.payload.dataViews.views[0].data[1][1],99);
assert.equal(b.payload.dataViews.views[1].data[1][0],4.5);
// This is a projection into Heatmap's computed internal view. It must never
// overwrite the canonical shared source (even if dimensions coincide).
const derivedGrid={__workspaceTabId:b.id,__testDataViewsManager:{serialize:()=>null,getAnalysisViewId:()=> 'derived'},
  getSourceData:()=>[['a','b'],[1,200]],toPhysicalRow:r=>r,toPhysicalColumn:c=>c};
assert.equal(sess.commitLinkedSourceMutation(derivedGrid,{changes:[{row:1,col:1}],source:'edit'}),false);
assert.equal(sess.linkedDatasetStore.get(a.datasetId).cells[1][1],99);
console.log('PASS: session integration: shared user edit, independent settings, local derived AG Grid view isolation');
