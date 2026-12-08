'use strict';
const assert=require('node:assert/strict');
global.window=global;global.Main={};global.Shared={};require('../js/main/tabDrag.js');
const mk=(id,group)=>({id,linkGroupId:group||null,isWelcome:id==='welcome'});
let s={tabs:[mk('welcome'),mk('A','g1'),mk('B','g1'),mk('C'),mk('D','g2'),mk('E','g2'),mk('F')]};
let ctx={workspaceState:s};
assert.equal(Main.tabDrag.moveWorkspaceTab(ctx,'B',s.tabs.length).moved,true);
assert.deepEqual(s.tabs.map(t=>t.id),['welcome','C','D','E','F','A','B']);
assert.equal(Main.tabDrag.moveWorkspaceTab(ctx,'A',s.tabs.indexOf(s.tabs.find(t=>t.id==='B'))).moved,false);
assert.equal(Main.tabDrag.moveWorkspaceTab(ctx,'C',3).moved,true); // snap after D/E group
assert.deepEqual(s.tabs.map(t=>t.id),['welcome','D','E','C','F','A','B']);
assert.equal(Main.tabDrag.moveWorkspaceTab(ctx,'welcome',5).moved,false);
assert.deepEqual(s.tabs.map(t=>t.id).slice(0,3),['welcome','D','E']);
console.log('PASS: group drag atomicity, drop boundary snapping, self-group no-op, welcome protection');
