'use strict';
const assert = require('node:assert/strict');
const {createStore} = require('../js/shared/linkedDatasets.js');
const oldCells=[['g','a'],['X',1],['Y',2]];
const a={id:'A',type:'box',isWelcome:false,payload:{data:oldCells}};
const b={id:'B',type:'heatmap',isWelcome:false,payload:{data:oldCells.map(r=>r.slice())}};
const workspace={tabs:[a,b]};
const store=createStore(workspace);
store.makeLink(a,b);
const checkpoint=store.captureState();
assert.equal(Object.isFrozen(store.get(a.datasetId)),true);
assert.equal(Object.isFrozen(store.get(a.datasetId).cells),true);
assert.equal(Object.isFrozen(store.get(a.datasetId).cells[1]),true);
assert.throws(()=>{store.get(a.datasetId).cells[1][1]=99;},TypeError);

const id=a.datasetId;
assert.equal(store.validateTabs(workspace.tabs),true);
assert.throws(()=>store.validateTabs([a,{id:'independent',type:'box',payload:{data:oldCells}},b]),
  /contiguous group/);

const invalid={...b,payload:{data:[['g','a'],['X',999],['Y',2]]}};
assert.throws(()=>store.rebuildFromTabs([a,invalid]),/conflicting source/);
assert.deepEqual(store.captureState(),checkpoint,'Rejected restore must not alter canonical store');
assert.throws(()=>store.validateTabs([a,{...b,linkGroupId:'different',dataBindings:[]}]),/Invalid linked tab/);
assert.throws(()=>store.restoreState([{id:'not_valid/id',revision:0,cells:[]}]),/checkpoint/);
assert.deepEqual(store.captureState(),checkpoint);
store.commit({datasetId:id,expectedRevision:0,originTabId:a.id,
  changes:[{row:1,col:1,previous:1,value:17}]});
assert.equal(store.snapshot(id).data[1][1],17);
store.restoreState(checkpoint);
assert.equal(store.snapshot(id).data[1][1],1);
assert.equal(store.snapshot(id).revision,0);

// The real session's source-aware history callback must update the dataset
// atomically, rather than relying on grid afterChange, which Undo bypasses.
global.window=global;global.Main={};global.Shared={linkedDatasets:require('../js/shared/linkedDatasets.js')};global.addEventListener=()=>{};
global.document={addEventListener(){},querySelectorAll(){return []},body:{},documentElement:{}};
require('../js/main/session.js');
require('../js/shared/undo.js');
require('../js/shared/hot.js');
const { attachLinkedSourceEditor } = require('../test-support/linkedSourceEditorFixture.cjs');
const session=global.Main.session;
const src=session.createTab({type:'box',payload:{data:[['x','y'],[4,7]]}});
const tgt=session.createTab({type:'heatmap',payload:{data:[['x','y'],[4,7]]}});
session.workspaceState.tabs.push(src,tgt);
session.linkedDatasetStore.makeLink(src,tgt);
const grids=[src,tgt].map(tab=>attachLinkedSourceEditor({__workspaceTabId:tab.id,matrix:tab.payload.data,
  getSourceData(){return this.matrix;},loadData(data){this.matrix=data;}}));
for(const [index,tab] of [src,tgt].entries()) (Shared.hot.__tabTablePools[tab.type] ||= {byTab:{}}).byTab[tab.id]={instance:grids[index]};
const d=src.datasetId;
const model=session.linkedDatasetStore;
session.workspaceState.activeTabId=src.id;
session.commitLinkedSourceMutation(grids[0],{matrix:[['x','y'],[30,7]],changes:[{row:1,col:0}],source:'edit'});
session.workspaceState.activeTabId=tgt.id;
assert.equal(global.Shared.undoManager.undo(),true);
assert.equal(model.snapshot(d).data[1][0],4);
assert.equal(src.linkedDatasetProjectionPending,true);
assert.equal(global.Shared.undoManager.redo(),true);
assert.equal(model.snapshot(d).data[1][0],30);
assert.equal(global.Shared.undoManager.redo(),false);
assert.equal(model.snapshot(d).data[1][0],30);

// A computed matrix becomes ineligible on source edit. This survives session
// serialization and will not become the active AG Grid view after reopening.
require('../js/shared/dataViews.js');
const dv=global.Shared.dataViews;
const manager=dv.createManager({componentKey:'heatmap',initialViews:[
  {id:'raw',kind:'raw',title:'Raw',data:[['x','y'],[4,7]]},
  {id:'matrix',kind:'derived',title:'Correlation Matrix',sourceViewId:'raw',
    data:[[1,0.5],[0.5,1]],sourceDataStale:true,sourceDatasetRevision:2}
],initialActiveViewId:'matrix'});
assert.equal(manager.getActiveViewId(),'raw');
assert.equal(manager.activateView('matrix'),null);
const state=manager.serialize();
assert.equal(state.views[1].sourceDataStale,true);
const next=dv.createManager({componentKey:'heatmap',initialData:[]});
next.deserialize(state,{fallbackData:state.views[0].data,activate:false});
assert.equal(next.getActiveViewId(),'raw');
assert.equal(next.activateView('matrix'),null);
next.updateViewData('matrix',[[1,0.2],[0.2,1]],{sourceRecomputed:true,sourceDatasetRevision:3});
assert.equal(next.activateView('matrix').id,'matrix');
(async () => {
  const beforeTabs=session.workspaceState.tabs.slice();
  const beforeStore=model.captureState();
  const corrupted={tabs:[{type:'box',title:'Loaded linked tab',datasetId:'D1',linkGroupId:'G1',
    dataBindings:[{role:'primary',datasetId:'D1'}],payload:{data:[['a'],[1]]}},
    {type:'heatmap',title:'Conflicting',datasetId:'D1',linkGroupId:'G1',
    dataBindings:[{role:'primary',datasetId:'D1'}],payload:{data:[['a'],[2]]}}]};
  await assert.rejects(session.applySessionData(corrupted,{}),/conflicting source/);
  assert.deepEqual(session.workspaceState.tabs,beforeTabs,'Invalid load did not replace old tabs');
  assert.deepEqual(model.captureState(),beforeStore,'Invalid load did not replace old dataset');
  console.log('PASS: invalid workspace load is atomic; history, stale grids and independent owner state preserved');
})().catch(err=>{console.error(err.stack);process.exitCode=1;});
