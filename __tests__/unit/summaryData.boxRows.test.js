'use strict';
const assert = require('node:assert/strict');
const summary = require('../../js/shared/summaryData.js');
require('../../js/shared/stats.js');
const format = (center='mean',uncertainty='sd',sampleSize=true)=>({version:1,kind:'summary',center,uncertainty,sampleSize});
const schema = (layout='column', f=format(), rows=true)=>({layout,datasets:layout==='grouped'?4:2,format:f,...(layout==='grouped'?{conditionsPerGroup:2}:{}),...(rows?{orientation:'rows'}:{})});
const axes = matrix=>({rowIds:matrix.map((_,i)=>100+i),columnIds:matrix[0].map((_,i)=>200+i)});
const cloneFixture = value => Array.isArray(value) ? value.map(cloneFixture)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key,item])=>[key,cloneFixture(item)])) : value;
const options = (s,m,extras={})=>({type:'box',payload:{type:'box',config:{inputData:s,...extras.config},data:m,exclusions:extras.exclusions,filters:extras.filters},uiState:extras.uiState,...extras.tab});

test('every existing categorical format has exactly its declared fixed role rows',()=>{
  for(const [center,uncertainties] of Object.entries(summary.formats)) for(const uncertainty of uncertainties) for(const sampleSize of [false,true]) for(const layout of ['column','grouped']){
    const s=schema(layout,format(center,uncertainty,sampleSize));
    const matrix=summary.emptySource(s), reader=summary.createSourceReader(s),editor=summary.createEditorModel(s,matrix);
    assert.equal(reader.width,s.datasets);
    assert.equal(matrix.length,reader.headerRows+reader.roles.length);
    assert.equal(editor.nestedHeaders,false);
    assert.deepEqual(editor.rowLabels,reader.roles.map(role=>role.label));
    for(const block of reader.blocks) for(const [i,role] of reader.roles.entries()){
      const {row,column}=reader.roleCoordinate(reader.headerRows,block.firstColumn,i);
      assert.equal(column,block.dataset);
      assert.equal(editor.roleAt(row,column),role.key);
      matrix[row][column]=role.key==='n'?8:role.key==='lower'?0:role.key==='upper'?20:role.key==='center'?10+block.dataset:2;
    }
    assert.equal(editor.roleAt(matrix.length,0),null);assert.equal(editor.roleAt(reader.headerRows,s.datasets),null);
    assert.equal([...reader.records(matrix)].length,s.datasets);
    const p=summary.projectDisplay(s,matrix,axes(matrix));assert.equal(p.series.length,s.datasets);
    assert.ok(p.series.every((entry,i)=>entry.points.length===1&&entry.points[0].y===10+i&&entry.roleAxis==='row'));
    assert.equal(p.series[1].roleIds.center,100+reader.headerRows);
  }
  assert.throws(()=>summary.createSourceReader({...schema(),layout:'xy'}),/orientation/);
  assert.throws(()=>summary.createSourceReader({...schema(),orientation:'unknown'}),/orientation/);
});

test('row roles retain validation and exclusion semantics independently of data type and coordinates',()=>{
 const s=schema(),matrix=[['A','B'],[10,'14'],[0,3],[6,'8']];
 const editor=summary.createEditorModel(s,matrix);
 assert.equal(editor.validateCell(2,0,-1).status,'invalid');assert.equal(editor.validateCell(3,0,1.5).status,'invalid');
 assert.equal(editor.validateCell(3,0,'9007199254740991.1').status,'invalid');
 assert.equal(editor.validateCell(1,0,-1).status,'valid');
 const p=summary.projectDisplay(s,matrix,{...axes(matrix),isExcluded:(r,c)=>r===2&&c===1});
 assert.equal(p.series[0].points[0].lower,10);assert.equal(p.series[1].points[0].y,14);assert.equal(p.series[1].points[0].lower,null);
 assert.equal(summary.meanMoments([...summary.createSourceReader(s).records(matrix)][1].record).n,8);
 const padded=matrix.map(row=>[...row,'']);padded.push(['','','']);assert.deepEqual(summary.sourceMatrix(s,padded),matrix);
 padded[4][0]=1;assert.throws(()=>summary.sourceMatrix(s,padded),/outside/);
});

test('legacy categorical migration preserves values, roles, exclusions and owner-local styles',()=>{
 const s=schema('grouped',format(),false),m=[['Control','','','','','','Treatment','','','','',''],['D1','','','D2','','','D1','','','D2','',''],[10,2,6,11,null,'7','20',0,8,25,3,9]];
 const original=options(s,m,{config:{colorMode:'individual',colors:['red','blue'],borderColors:['black','white'],shapeStyles:{0:{fill:'red'},6:{fill:'orange'}},pointStyles:{9:{size:4}},summaryStyles:{3:{thickness:2}},summaryStylesByType:{bar:{9:{thickness:4}}},stats:{selectedColumns:[0,6],referenceIndex:3,customPairs:[{ai:0,bi:9}]},summaryDisplay:{metric:'ci',confidenceLevel:0.99}},exclusions:{rows:[],cols:[4],cells:[[2,8],{row:2,col:10}]},uiState:{toolbarActiveSection:'data',component:{table:{columnWidths:{c0:120,c3:90,c6:150,c9:100},selection:{from:{row:2,col:3},to:{row:2,col:5}},sort:[{colId:'c2',sort:'desc'}]}}},tab:{archiveRenderCache:{old:true},previewMarkup:'old'}});
 const before=cloneFixture(original),next=summary.migrateBoxOwner(original);
 assert.deepEqual(original,before);assert.deepEqual(next.payload.data,[['Control','','Treatment',''],['D1','D2','D1','D2'],[10,11,'20',25],[2,null,0,3],[6,'7',8,9]]);
 assert.deepEqual(next.payload.exclusions,{rows:[],cols:[],cells:[[3,1],[3,3],[4,2]]});
 assert.deepEqual(next.payload.config.colors,['red','blue']);assert.deepEqual(next.payload.config.shapeStyles,{0:{fill:'red'},2:{fill:'orange'}});
 assert.deepEqual(next.payload.config.summaryStylesByType,{bar:{3:{thickness:4}}});assert.deepEqual(next.payload.config.stats.selectedColumns,[0,2]);
 assert.deepEqual(next.uiState.component.table.columnWidths,{c0:120,c1:90,c2:150,c3:100});
 assert.deepEqual(next.uiState.component.table.selection,{from:{row:2,col:1},to:{row:4,col:1}});
 assert.equal(next.previewMarkup,null);assert.equal(next.archiveRenderCache,null);
 const project=(o)=>{const e=o.payload.exclusions||{}, cells=new Set((e.cells||[]).map(c=>`${c.row??c[0]}:${c.col??c[1]}`));return summary.projectDisplay(o.payload.config.inputData,o.payload.data,{...axes(o.payload.data),isExcluded:(r,c)=>(e.rows||[]).includes(r)||(e.cols||[]).includes(c)||cells.has(`${r}:${c}`)}).series.map(v=>v.points.map(p=>p&&[p.y,p.lower,p.upper,p.n]));};
 assert.deepEqual(project(original),project(next));assert.equal(summary.migrateBoxOwner(next),next);
});

test('legacy filters retain their original record layout instead of silently changing their meaning',()=>{
 const old=options(schema('column',format(),false),[['A','','','B','',''],[1,2,3,4,5,6]],{filters:{version:1,columns:{c0:{kind:'set',selected:['1']}}}});
 assert.equal(summary.migrateBoxOwner(old),old);
 assert.throws(()=>summary.withSourcePayload({filters:old.payload.filters},schema(),summary.emptySource(schema())),/cannot be filtered/);
});

test('pure grouped edit planner uses dataset columns, not role-width splices',()=>{
 const s=schema('grouped'),m=summary.emptySource(s);m[2]=[1,2,3,4];m[3]=[0.2,0.3,0.4,0.5];m[4]=[6,7,8,9];
 const add=summary.planSourceEdit(s,m,{kind:'insert-group',index:1});
 assert.deepEqual(add.structure,{axis:'column',kind:'splice',beforeSize:4,index:2,remove:0,insert:2});
 assert.deepEqual(add.matrix[2],[1,2,'','',3,4]);assert.deepEqual(add.matrix[3],[0.2,0.3,'','',0.4,0.5]);
 assert.deepEqual(summary.planSourceEdit(add.source,add.matrix,{kind:'remove-group',index:1}).matrix,m);
});

test('legacy and row-oriented summary archives decode into the same new independent layout',async()=>{
 global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
 const archive=global.Shared.graphArchive;
 const legacy=options(schema('column',format(),false),[['A','','','B','',''],[10,2,6,14,'','']],{exclusions:{rows:[],cols:[],cells:[[1,1]]}});
 for(const payloadMode of ['full','lite']){
   const blob=await archive.buildArchiveBlob({tabs:[{...legacy,title:'Old'}],useWorker:false,payloadMode});
   const parsed=await archive.parseArchiveBuffer(await blob.arrayBuffer());const next=parsed.session.tabs[0];
   assert.equal(next.payload.config.inputData.orientation,'rows');assert.deepEqual(next.payload.data,[['A','B'],[10,14],[2,''],[6,'']]);assert.deepEqual(next.payload.exclusions.cells,[[2,0]]);
   const resaved=await archive.buildArchiveBlob({tabs:[next],useWorker:false,payloadMode});const reopened=(await archive.parseArchiveBuffer(await resaved.arrayBuffer())).session.tabs[0];
   assert.deepEqual(reopened.payload.data,next.payload.data);assert.deepEqual(reopened.payload.config.inputData,next.payload.config.inputData);
 }
});

test('legacy typed Strip becomes Point plot without changing observations, styles or input roles',()=>{
 const source=schema(), data=[['A','B'],[10,14],[2,3],[6,8]];
 const original=options(source,data,{config:{graphType:'strip',individualSummary:'mean-sem',summaryCenter:'both',stripObservations:true,borderWidths:{strip:'2'},summaryStylesByType:{strip:{0:{thickness:3}}}},tab:{archiveRenderCache:{old:true},previewMarkup:'old'}});
 const before=cloneFixture(original);
 const next=summary.migrateBoxOwner(original);
 assert.deepEqual(original,before);
 assert.equal(next.payload.config.graphType,'point');
 assert.deepEqual(next.payload.config.pointPlot,{summary:'mean-sem',center:'both',observations:false,errorMode:'both'});
 assert.deepEqual(next.payload.data,data);
 assert.deepEqual(next.payload.config.inputData,source);
 assert.deepEqual(next.payload.config.borderWidths,{strip:'2',point:'2'});
 assert.deepEqual(next.payload.config.summaryStylesByType.point,{0:{thickness:3}});
 assert.equal(next.archiveRenderCache,null);
 assert.equal(next.previewMarkup,null);
 assert.equal(summary.migrateBoxOwner(next),next);
});
