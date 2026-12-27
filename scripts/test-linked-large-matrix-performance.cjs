'use strict';
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
console.debug=()=>{};
global.window=global;global.Main={};global.Shared={};global.addEventListener=()=>{};
global.document={addEventListener(){},querySelectorAll(){return []},body:{},documentElement:{}};
require('../js/shared/linkedDatasets.js');
require('../js/main/session.js');
require('../js/shared/hot.js');
const { attachLinkedSourceEditor } = require('../test-support/linkedSourceEditorFixture.cjs');
const session=global.Main.session;
const matrix=Array.from({length:43198},(_,i)=>[i,i+1,i+2,i+3,i+4]);
const source=session.createTab({title:'A',type:'box',payload:{data:matrix,config:{color:'red'}}});
const tabs=[source];
for(const type of ['heatmap','pca','line','scatter']) tabs.push(session.createTab({title:type,type,payload:{data:matrix.map(row=>row.slice()),config:{owner:type}}}));
session.workspaceState.tabs.push(...tabs);
for(const member of tabs.slice(1)) session.linkedDatasetStore.makeLink(source,member);
const fake=attachLinkedSourceEditor({__workspaceTabId:source.id,matrix:source.payload.data,getSourceData(){return this.matrix;},loadData(data){this.matrix=data;}});
Shared.hot.__tabTablePools.box={byTab:{[source.id]:{instance:fake}}};
session.workspaceState.activeTabId=source.id;
let start=performance.now();
for(let k=0;k<20;k++){
 const next=fake.matrix.slice();
 next[43197]=next[43197].slice();
 next[43197][4]++;
 assert.equal(session.commitLinkedSourceMutation(fake,{matrix:next,changes:[{row:43197,col:4}],source:'edit'}).changed,true);
}
const ms=(performance.now()-start)/20;
assert.ok(ms<35,`Incremental linked edit too slow: ${ms.toFixed(2)} ms`);
for(const member of tabs.slice(1)){
 assert.equal(member.linkedDatasetProjectionPending,true);
 assert.equal(member.payload.data[43197][4],43201,'lazy sibling remains untouched until activation');
}
const before=performance.now();
assert.equal(session.projectLinkedDatasetTab(tabs[1]),true);
const projectionMs=performance.now()-before;
assert.equal(tabs[1].payload.data[43197][4],43221);
assert.equal(tabs[1].payload.config.owner,'heatmap');
assert.equal(tabs[2].linkedDatasetProjectionPending,true);
console.log(`PASS: 43,198 x 5; five linked tabs; ${ms.toFixed(2)} ms/edit; ${projectionMs.toFixed(2)} ms first projection; no eager inactive copies`);
