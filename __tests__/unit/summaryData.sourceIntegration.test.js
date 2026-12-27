'use strict';
const assert = require('node:assert/strict');
const summary = require('../../js/shared/summaryData.js');
const linked = require('../../js/shared/linkedDatasets.js');
require('../../js/shared/stats.js');
const format = (center = 'mean', uncertainty = 'sd', sampleSize = true) => ({ version: 1, kind: 'summary', center, uncertainty, sampleSize });
const schema = (layout = 'column', datasets = 2) => ({ layout, datasets, format: format(), ...(layout === 'grouped' ? { conditionsPerGroup: 2 } : {}) });
const values = [['A','','','B','',''],[10,2,6,14,3,8]];
const axes = matrix => ({ rowIds: matrix.map((_,i)=>100+i), columnIds: matrix[0].map((_,i)=>200+i) });
const copy = linked.copyMatrix;

test('editor geometry derives all four layouts and rejects non-role edits', () => {
  for(const layout of ['column','grouped','xy','xy-labelled']) {
    const source = schema(layout, layout === 'grouped' ? 4 : 2);
    const matrix = summary.emptySource(source);
    const reader = summary.createSourceReader(source);
    const model = summary.createEditorModel(source, matrix);
    const first = reader.prefixColumns;
    assert.deepEqual(model.colHeaders.slice(first,first+3),['Mean','SD','N']);
    assert.equal(model.nestedHeaders.length,reader.headerRows);
    assert.equal(model.roleAt(reader.headerRows,first+2),'n');
    assert.equal(model.validateCell(reader.headerRows,first+2,'9007199254740991.1').status,'invalid');
    assert.equal(model.validateCell(reader.headerRows,first+1,-1).status,'invalid');
    assert.equal(model.validateCell(0,first+1,'Title').status,'invalid');
    assert.equal(model.validateCell(reader.headerRows,reader.width,1).status,'invalid');
    assert.equal(model.validateCell(reader.headerRows,first+1,0).status,'valid');
    assert.equal(model.validateCell(reader.headerRows,first+1,'').status,'missing');
    assert.equal(model.roleAt(reader.headerRows+1,first),reader.categorical ? null : 'center');
  }
});

test('typed XY owners admit only exact canonical input and terminal report matrices',async()=>{
  require('../../js/shared/dataViewPersistence.js');
  const source=schema('xy',1),data=[['X','A','',''],[1,2,1,3],[2,4,1,3]];
  const graph={version:4,activeViewId:'report',views:[
    {id:'raw',kind:'raw',data,revision:0},
    {id:'report',kind:'derived',sourceViewId:'raw',sourceDatasetRevision:0,revision:0,
      transformSpec:{type:'test-report',runtimeOnly:true,presentationOnly:true},
      computationKey:'test:report',replayable:false,data:[['Estimate'],[6]]}
  ]};
  const base={type:'line',config:{inputData:source},data,dataViews:graph,activeDataViewId:'report'};
  assert.deepEqual(summary.withSourcePayload(base,source,data).dataViews,graph);
  const updated=summary.withEditorSourcePayload(base,source,[data[0],data[1],[2,5,1,3]]);
  assert.equal(updated.dataViews.views[1].sourceDataStale,true);
  assert.equal(updated.activeDataViewId,'raw');
  assert.equal(graph.views[1].sourceDataStale,undefined);
  assert.throws(()=>summary.withSourcePayload({...base,dataViews:{...graph,views:[graph.views[0],
    {...graph.views[1],transformSpec:{type:'log'}}]}},source,data),/derived data views/);
  assert.throws(()=>summary.withSourcePayload({...base,dataViews:{...graph,views:[{...graph.views[0],data:[['X'],[8]]},graph.views[1]]}},source,data),/derived data views/);
  global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
  const archive=global.Shared.graphArchive;
  for(const payloadMode of ['full','lite']){
    const blob=await archive.buildArchiveBlob({tabs:[{title:'Typed result',type:'line',payload:base}],useWorker:false,payloadMode});
    const result=(await archive.parseArchiveBuffer(await blob.arrayBuffer())).session.tabs[0].payload;
    assert.deepEqual(result.data,data);
    assert.deepEqual(result.config.inputData,source);
    assert.equal(result.activeDataViewId,'report');
    assert.deepEqual(result.dataViews.views[1].data,graph.views[1].data);
  }
});

test.each(['scatter','line'])('%s projected summary archive admits terminal results only after hydrating the actual primary',async type=>{
  require('../../js/shared/dataViewPersistence.js');
  global.JSZip=require('../../libs/jszip.min.js');
  require('../../js/shared/graphArchive.js');
  const archive=global.Shared.graphArchive;
  require('../../js/shared/dataTransforms.js');
  const inputData=schema('xy',1),data=[['X','A','',''],[1,2,1,3],[10,4,1,3]];
  const computation=linked.summaryXComputation();
  const computed=linked.computePrimaryData(data,computation,inputData);
  const makePayload=(matrix,label)=>({type,data:matrix,config:{inputData},
    activeDataViewId:'report',dataViews:{version:4,activeViewId:'report',views:[
      {id:'raw',kind:'raw',data:matrix,revision:0,...(label==='computed'?{readOnly:true,title:'Computed data'}:{})},
      {id:'report',kind:'derived',sourceViewId:'raw',sourceDatasetRevision:0,revision:0,
        transformSpec:{type:'test-report',runtimeOnly:true,presentationOnly:true},
        computationKey:type+':test-report',replayable:false,data:[['Estimate'],[label]]}
    ]}});
  const source={id:'a',title:'Source',type,payload:makePayload(data,'source')};
  const sibling={id:'b',title:'Editable',type,payload:makePayload(data,'editable')};
  const transformed={id:'c',title:'Computed',type,payload:makePayload(computed,'computed')};
  const workspace={tabs:[source,sibling,transformed]};
  const store=linked.createStore(workspace,{admitProjectedSummarySource:true});
  const projection=linked.summaryIdentityProjection(source.payload);
  const record=store.importView(source,{sourceKey:'summary:test',data,projection});
  store.importView(sibling,{sourceKey:'summary:test',data,projection});
  store.importView(transformed,{sourceKey:'summary:test',data,projection,computed:computation});
  const tabs=workspace.tabs.map(tab=>({...tab,linkedSourceData:record.cells,linkedSourceRevision:record.revision,
    linkedSourceRows:{ids:record.rowIds,nextId:record.nextRowId},
    linkedSourceColumns:{ids:record.columnIds,nextId:record.nextColumnId}}));
  for(const payloadMode of ['full','lite','adaptive']){
    const blob=await archive.buildArchiveBlob({tabs,useWorker:false,payloadMode});
    const parsed=(await archive.parseArchiveBuffer(await blob.arrayBuffer())).session.tabs;
    assert.equal(parsed.length,3);
    for(let i=0;i<tabs.length;i++){
      const expected=tabs[i].payload,restored=parsed[i].payload;
      assert.deepEqual(restored.data,expected.data);
      assert.deepEqual(restored.dataViews.views[0].data,expected.data);
      assert.deepEqual(restored.dataViews.views[1].data,expected.dataViews.views[1].data);
      assert.equal(restored.activeDataViewId,'report');
      assert.notEqual(restored.dataViews.views[1].sourceDataStale,true);
      assert.equal(parsed[i].datasetId,record.id);
    }
    assert.equal(store.validateTabs(parsed),true);
  }
  // Finalized owner admission must still reject a Raw matrix from the
  // canonical source instead of the computed primary, or a derived input.
  const bad={...transformed.payload,dataViews:{...transformed.payload.dataViews,views:[
    {...transformed.payload.dataViews.views[0],data},transformed.payload.dataViews.views[1]]}};
  assert.throws(()=>linked.sourceSchemaOf({...tabs[2],payload:bad}),/derived data views/);
  const invalid={...source.payload,dataViews:{...source.payload.dataViews,views:[
    source.payload.dataViews.views[0],{...source.payload.dataViews.views[1],transformSpec:{type:'log'}}]}};
  assert.throws(()=>linked.sourceSchemaOf({...tabs[0],payload:invalid}),/derived data views/);
});

test('grid padding is not logical data and typed scalar values round-trip exactly', () => {
  const matrix = copy(values); matrix[1][1] = null; matrix[1][2] = '6';
  const padded = matrix.map(row=>[...row,'','']); padded.push(Array(8).fill(''));
  assert.deepEqual(summary.sourceMatrix(schema(),padded),matrix);
  padded[2][0] = 4;
  assert.throws(()=>summary.sourceMatrix(schema(),padded),/outside/);
  padded[2][0] = ''; padded[1][7] = 3;
  assert.throws(()=>summary.sourceMatrix(schema(),padded),/outside/);
});

test('nonempty format change cannot reinterpret measurements; complete group commands are pure', () => {
  const old = schema(); const next = {...old,format:format('median','limits',false)};
  assert.equal(summary.planSourceEdit(old,values,{kind:'format',source:next}).status,'requires-owner-transaction');
  assert.equal(summary.planSourceEdit(old,values,{kind:'format',source:old}).status,'unchanged');
  const empty = summary.emptySource(old);
  const change = summary.planSourceEdit(old,empty,{kind:'format',source:next});
  assert.equal(change.status,'requires-owner-transaction');
  assert.deepEqual(change.source,next);
  const before=copy(values);
  const insert=summary.planSourceEdit(old,values,{kind:'insert-group',index:1});
  assert.equal(insert.source.datasets,3);
  assert.deepEqual(insert.structure,{axis:'column',kind:'splice',beforeSize:6,index:3,remove:0,insert:3});
  assert.deepEqual(summary.planSourceEdit(insert.source,insert.matrix,{kind:'remove-group',index:1}).matrix,values);
  assert.deepEqual(values,before);
  assert.throws(()=>summary.planSourceEdit(schema('column',1),summary.emptySource(schema('column',1)),{kind:'remove-group',index:0}));
});

test('group insertion preserves existing condition labels and data', () => {
  const s=schema('grouped',2), m=summary.emptySource(s);
  m[1][0]='Control';m[1][3]='Treatment';m[2]=[10,1,4,20,2,8];
  const next=summary.planSourceEdit(s,m,{kind:'insert-group',index:1});
  assert.deepEqual(next.matrix[1],['Control','','','Treatment','','','Control','','','Treatment','','']);
  assert.deepEqual(next.matrix[2],[10,1,4,20,2,8,'','','','','','']);
});

test('display projection uses stable identities, explicit intervals, missing points and no reconstructed samples', () => {
  const s=schema('xy-labelled');
  const m=[['Label','X','A','','','B','',''],['a',1,10,2,4,14,3,9],['b',2,'',2,4,15,'',9],['c',3,12,0,Number.MAX_SAFE_INTEGER,16,2,9]];
  const p=summary.projectDisplay(s,m,{...axes(m),display:'sem'});
  assert.equal(p.series[0].id,202); assert.deepEqual(p.series[0].roleIds,{center:202,error:203,n:204});
  assert.deepEqual(p.series[0].points.map(x=>x?.y ?? null),[10,null,12]);
  assert.equal(p.series[0].points[0].lower,9); assert.equal(p.series[0].points[2].upper,12);
  assert.equal(p.series[1].points[1].uncertaintyStatus,'unavailable'); assert.equal(p.omittedIntervals,1);
  assert.deepEqual(p.range,{xMin:1,xMax:3,yMin:9,yMax:16+2/3});
  assert.equal(p.series[0].points[0].label,'a');
  assert.ok(!('replicates' in p.series[0].points[0]));
  const excluded=summary.projectDisplay(s,m,{...axes(m),isExcluded:(r,c)=>r===1&&c===1});
  assert.equal(excluded.series[0].points[0],null); assert.equal(excluded.series[1].points[0],null);
  assert.throws(()=>summary.bindSource(s,m,{rowIds:[1,1,2,3],columnIds:axes(m).columnIds}));
});

test('display projection resolves uncertainty independently for each XY dataset',()=>{
  const s=schema('xy'),m=[['X','A','','','B','',''],[1,10,2,4,20,3,4],[2,14,2,4,26,3,4]];
  const projected=summary.projectDisplay(s,m,{...axes(m),display:'entered',
    displayForDataset:index=>index===0?'ci':'none',
    confidenceLevelForDataset:index=>index===0 ? .90 : .99});
  const ci=projected.series[0].points[0],hidden=projected.series[1].points[0];
  const expected=summary.resolveUncertainty(summary.createReader(s.format).readRecord(m,1,1),'ci',.90);
  assert.equal(ci.metric,'ci');
  assert.equal(ci.lower,expected.lower);
  assert.equal(ci.upper,expected.upper);
  assert.notEqual(ci.lower,summary.resolveUncertainty(summary.createReader(s.format).readRecord(m,1,1),'ci',.95).lower);
  assert.equal(hidden.uncertaintyStatus,'hidden');
  assert.equal(hidden.lower,null);
});

test('source identities follow an explicit logical reorder, even for identical titles', () => {
  const m=[['Same','','','Same','',''],[10,2,6,10,2,6]];
  const identity=axes(m);const before=summary.bindSource(schema(),m,identity);
  const after=summary.bindSource(schema(),m,{...identity,columnIds:[203,204,205,200,201,202]});
  assert.deepEqual(before.datasets.map(x=>x.id),[200,203]);
  assert.deepEqual(after.datasets.map(x=>x.id),[203,200]);
});

function typedFixture({admit=true,type='box',source=schema(),matrix=values}={}) {
  const make = id=>({id,type,payload:{type,data:copy(matrix),config:{inputData:source}}});
  const left=make('left'),right=make('right');
  const store=linked.createStore({tabs:[left,right]},admit?{admitSummarySource:()=>true}:undefined);
  const link=()=>store.makeLink(left,right);
  const get=()=>store.get(left.datasetId);
  return {left,right,store,link,get};
}

test('default workspace remains raw-only, incompatible owners fail before linking', () => {
  for(const f of [typedFixture({admit:false}),typedFixture({type:'heatmap'}),typedFixture({type:'line'})]) {
    assert.throws(f.link,/certified/);assert.equal(f.store.datasetCount(),0);
  }
  const f=typedFixture();f.right.payload.config.inputData={...schema(),format:format('mean','sem')};
  assert.throws(f.link,/schemas differ/);assert.equal(f.store.datasetCount(),0);
});

test('typed store commits valid role edits atomically, rejects invalid cells and structure changes', () => {
  const f=typedFixture(); f.link();const before=f.get();
  const commit=changes=>f.store.commit({datasetId:f.left.datasetId,originTabId:'left',expectedRevision:f.get().revision,changes});
  assert.ok(Object.isFrozen(before.schema));
  assert.throws(()=>commit([{row:1,col:0,value:12},{row:1,col:2,value:3.5}]),/summary source role/);
  assert.equal(f.get(),before);
  assert.throws(()=>commit([{row:0,col:1,value:'independent title'}]),/summary source role/);
  const tx=commit([{row:1,col:1,value:0},{row:1,col:2,value:'7'}]);
  assert.deepEqual(f.get().cells[1],[10,0,'7',14,3,8]);
  assert.deepEqual(f.get().schema,before.schema);
  assert.throws(()=>f.store.replace({datasetId:f.left.datasetId,expectedRevision:1,originTabId:'left',data:values}),/certified structural/);
  f.store.restore({datasetId:f.left.datasetId,expectedCells:tx.after.cells,cells:tx.before.cells,rowIds:tx.before.rowIds,columnIds:tx.before.columnIds});
  assert.deepEqual(f.get().cells,values);
  assert.deepEqual(f.get().schema,before.schema);
  f.left.payload.config.inputData={...schema(),format:format('mean','sem')};
  assert.throws(()=>commit([{row:1,col:0,value:12}]),/conflicts/);
});

test('canonical schema is projected to each owner without copying owner-local styles', () => {
  const f=typedFixture();f.link();const owner={type:'box',config:{color:'red'}};
  const projected=linked.projectBinding(owner,f.left.dataBindings[0],f.get());
  assert.deepEqual(projected.payload.config,{color:'red',inputData:f.get().schema});
  assert.deepEqual(owner.config,{color:'red'});
  assert.throws(()=>linked.projectBinding({config:{inputData:{...schema(),format:format('mean','sem')}}},f.left.dataBindings[0],f.get()),/conflicts/);
});

test('full and lite ZIP archives persist the source schema once and restore certified direct projections', async () => {
  global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
  const archive=global.Shared.graphArchive;
  const make=(title,s= schema())=>({ title,type:'box',datasetId:'dataset-a',linkGroupId:'group-a',dataBindings:[{role:'primary',datasetId:'dataset-a'}],linkedSourceData:values,
    linkedSourceSchema:s,linkedSourceColumns:{ids:[9,8,7,6,5,4],nextId:10},payload:{type:'box',data:values,config:{inputData:s,color:title}} });
  for(const payloadMode of ['full','lite']) {
    const blob=await archive.buildArchiveBlob({tabs:[make('red'),make('blue')],useWorker:false,payloadMode});
    const buffer=await blob.arrayBuffer(); const parsed=await archive.parseArchiveBuffer(buffer);
    assert.equal(parsed.manifest.datasets.length,1);assert.deepEqual(parsed.manifest.datasets[0].schema,schema());
    const zip=await global.JSZip.loadAsync(buffer);
    for(const entry of parsed.manifest.tabs){const payload=JSON.parse(await zip.file(entry.files.payload).async('string'));assert.deepEqual(payload.config.inputData,{kind:'linked-summary',version:1});}
    for(const tab of parsed.session.tabs){assert.deepEqual(tab.payload.config.inputData,schema());assert.deepEqual(tab.linkedSourceSchema,schema());}
    const raw=linked.createStore({tabs:parsed.session.tabs});assert.throws(()=>raw.rebuildFromTabs(),/certified/);
    const store=linked.createStore({tabs:parsed.session.tabs},{admitSummarySource:()=>true});store.rebuildFromTabs();
    assert.deepEqual(store.get('dataset-a').schema,schema());assert.deepEqual(store.get('dataset-a').columnIds,[9,8,7,6,5,4]);
    assert.deepEqual(store.get('dataset-a').cells,values);
    for(const tab of parsed.session.tabs)assert.equal(tab.linkedSourceSchema,undefined);
  }
  await assert.rejects(archive.buildArchiveBlob({tabs:[make('red'),make('blue',{...schema(),format:format('mean','sem')})],useWorker:false}),/contradictory source schemas/);
});

test('typed display follows sorted/filtered physical rows and preserves gaps', () => {
  const s = schema('xy',1);
  const m = [['X','A','',''],[1,10,2,6],[2,'',3,7],[3,14,0,8],[4,16,'',8]];
  const projected = summary.projectDisplay(s,m,{...axes(m),rowOrder:[4,2,3]});
  assert.deepEqual(projected.series[0].points.map(p=>p?.sourceRow ?? null),[4,null,3]);
  assert.equal(projected.range.yMin,14);
  assert.equal(projected.range.xMin,3);
  assert.equal(projected.omittedIntervals,1);
  assert.equal(summary.projectDisplay(s,m,{...axes(m),rowOrder:[]}).range,null);
  for(const rowOrder of [[1,1],[0],[5]]) assert.throws(()=>summary.projectDisplay(s,m,{...axes(m),rowOrder}),/row order/);
});

test('interval eligibility uses typed status and preserves legacy replicate geometry', () => {
  const cases = [
    [{lower:2,upper:2,uncertaintyStatus:'valid'},true],
    [{lower:2,upper:3,uncertaintyStatus:'unavailable',replicateCount:3},false],
    [{lower:null,upper:null,uncertaintyStatus:'valid'},false],
    [{lower:3,upper:2,uncertaintyStatus:'valid'},false],
    [{lower:2,upper:3,replicateCount:2},true],
    [{lower:2,upper:3,replicates:[1,2]},true],
    [{lower:2,upper:3,replicateCount:1},false],
    [null,false]
  ];
  for(const [point,expected] of cases) assert.equal(summary.hasDisplayInterval(point),expected);
});

// A title edit or whole-block move must project the current source labels,
// not the editor's construction-time title snapshot.
test('editor projects current title rows independently of initial headers', () => {
  const s = schema('grouped',4), matrix = summary.emptySource(s);
  const model = summary.createEditorModel(s,matrix);
  const edited = copy(matrix);
  edited[0][0] = 'Renamed group'; edited[1][0] = 'Renamed condition';
  const projected = model.projectHeaders(edited);
  assert.equal(projected[0][0].label,'Renamed group');
  assert.equal(projected[1][0].label,'Renamed condition');
  assert.equal(model.nestedHeaders[0][0].label,'Group 1');
  const swap = [6,7,8,9,10,11,0,1,2,3,4,5];
  const reordered = model.projectHeaders(edited.map(row => swap.map(col => row[col])));
  assert.deepEqual(reordered[0].map(group => group.label),['Group 2','Renamed group']);
  assert.equal(reordered[1][2].label,'Renamed condition');
  assert.deepEqual(reordered[0].map(group => group.colspan),[6,6]);
});

test('typed payload capture retains blank role columns and never mutates its owner', () => {
  const s=schema('column',2), matrix=[['A','','','B','','','',''],[10,2,6,14,'','','',''],['','','','','','','','']];
  const owner={type:'box',config:{inputData:s,color:'red'},data:values,exclusions:{cells:[]}};
  const captured=summary.withSourcePayload(owner,s,matrix);
  assert.deepEqual(captured.data,[['A','','','B','',''],[10,2,6,14,'','']]);
  assert.equal(captured.config.color,'red');assert.deepEqual(owner.data,values);
  assert.notEqual(captured.config,owner.config);assert.notEqual(captured.data,matrix);
  assert.throws(()=>summary.withSourcePayload(owner,{...s,format:format('mean','sem')},matrix),/schemas disagree/);
  assert.throws(()=>summary.withSourcePayload({...owner,dataViews:{views:[]}},s,matrix),/derived data views/);
  const invalid=copy(matrix);invalid[2][0]=8;
  assert.throws(()=>summary.withSourcePayload(owner,s,invalid),/outside/);
});

test('independent typed archive round-trips preserve blank roles; raw archives keep their format', async () => {
  global.JSZip=require('../../libs/jszip.min.js');require('../../js/shared/graphArchive.js');
  const archive=global.Shared.graphArchive;
  const fixtures=[['box',{...schema(),orientation:'rows'},[['A','B'],[10,14],[2,''],[6,'']]],
    ['line',schema('xy',1),[['X','A','',''],[1,10,2,6],[2,14,'','']]],
    ['scatter',schema('xy-labelled',1),[['Label','X','A','',''],['a',1,10,2,6],['b',2,14,'','']]]];
  const tabs=fixtures.map(([type,s,data])=>({type,title:type,payload:{type,data,config:{inputData:s,title:type,summaryDisplay:{metric:type==='line'?'ci':'sem',confidenceLevel:0.99}}}}));
  for(const payloadMode of ['full','lite']){
    const blob=await archive.buildArchiveBlob({tabs,useWorker:false,payloadMode});
    const parsed=await archive.parseArchiveBuffer(await blob.arrayBuffer());
    assert.equal(parsed.manifest.version,6);assert.deepEqual(parsed.manifest.datasets,[]);
    for(const [index,[type,s,data]] of fixtures.entries()){
      const tab=parsed.session.tabs[index];assert.equal(tab.type,type);assert.deepEqual(tab.payload.config.inputData,s);
      assert.deepEqual(tab.payload.data,data);assert.equal(tab.payload.config.title,type);
      assert.deepEqual(tab.payload.config.summaryDisplay,tabs[index].payload.config.summaryDisplay);
    }
  }
  const raw={type:'box',title:'raw',payload:{type:'box',data:[['A'],[1]],config:{}}};
  const rawBlob=await archive.buildArchiveBlob({tabs:[raw],useWorker:false});
  assert.equal((await archive.parseArchiveBuffer(await rawBlob.arrayBuffer())).manifest.version,4);
  await assert.rejects(archive.buildArchiveBlob({tabs:[{...tabs[0],type:'heatmap'}],useWorker:false}),/owner layout/);
  await assert.rejects(archive.buildArchiveBlob({tabs:[{...tabs[0],payload:{...tabs[0].payload,dataViews:{views:[]}}}],useWorker:false}),/derived data views/);
});

test('independent summary creation is bounded, non-destructive and layout-checked', () => {
  const defaults = {type:'box', config:{graphType:'box', pointMode:'overlay', color:'red'}, data:values};
  const snapshot = JSON.stringify(defaults);
  const payload = summary.createIndependentPayload(defaults, schema(), {graphType:'strip'});
  assert.equal(JSON.stringify(defaults), snapshot);
  assert.deepEqual(payload.data, summary.emptySource({...schema(),orientation:'rows'}));
  assert.equal(payload.config.graphType, 'point');
  assert.equal(summary.createIndependentPayload(defaults, schema(), {graphType:'point'}).config.graphType, 'point');
  assert.equal(payload.config.pointMode, 'none');
  assert.equal(payload.config.color, 'red');
  assert.throws(()=>summary.createIndependentPayload(defaults,schema(),{graphType:'violin'}), /Unsupported/);
  assert.throws(()=>summary.createIndependentPayload(defaults,schema(),{rows:2}), /Unsupported/);
  assert.throws(()=>summary.createIndependentPayload(defaults,schema('xy')), /Unsupported/);
  assert.throws(()=>summary.createIndependentPayload(defaults,schema('column',101)), /1–100 datasets/);
  const line = {type:'line',config:{viewMode:'3d'},data:[]};
  const xy = summary.createIndependentPayload(line,schema('xy',2),{rows:20});
  assert.equal(xy.data.length,21); assert.equal(xy.config.viewMode,'2d');
  assert.throws(()=>summary.createIndependentPayload(line,schema('xy',100),{rows:100000}), /one million cells/);
});

test('display interval projection preserves zero bounds and rejects an invalid coordinate domain', () => {
  const point={lower:-0.5,upper:2.5,uncertaintyStatus:'valid'};
  assert.deepEqual(summary.projectDisplayInterval(point),{lower:-0.5,upper:2.5});
  assert.equal(summary.projectDisplayInterval(point,v=>v>0?Math.log10(v):null),null);
  assert.deepEqual(summary.projectDisplayInterval(point,v=>Math.log10(v+1)),{lower:Math.log10(0.5),upper:Math.log10(3.5)});
  assert.deepEqual(summary.projectDisplayInterval({lower:0,upper:0,uncertaintyStatus:'valid'}),{lower:0,upper:0});
  assert.equal(summary.projectDisplayInterval({...point,uncertaintyStatus:'missing'}),null);
  assert.equal(summary.projectDisplayInterval({lower:1,upper:2,replicateCount:1}),null);
  assert.deepEqual(summary.projectDisplayInterval({lower:1,upper:2,replicateCount:2}),{lower:1,upper:2});
});

test('XY default titles follow spreadsheet letters without materializing spare datasets', () => {
  for(const layout of ['xy','xy-labelled']){
    const s = schema(layout), original = summary.emptySource(s);
    const reader = summary.createSourceReader(s);
    const first = reader.prefixColumns;
    assert.equal(original[0][first], 'Dataset A');
    assert.equal(original[0][first+3], 'Dataset B');
    const expanded = summary.editorCapacity(s, original, first+28*3);
    const editor = summary.createEditorModel(expanded.schema, expanded.matrix);
    const spare = first+26*3;
    assert.equal(expanded.matrix[0][spare], '');
    assert.equal(editor.displayTitle(0,spare,''), 'Dataset AA');
    assert.equal(editor.displayTitle(0,spare+1,''), '');
    assert.equal(editor.displayTitle(1,spare,''), '');
    assert.equal(editor.nestedHeaders[0][first+27].label,'Dataset AB');
    assert.deepEqual(summary.projectEditorSource(s,expanded.matrix).matrix,original);
    expanded.matrix[1][spare]=10;
    const admitted=summary.projectEditorSource(s,expanded.matrix);
    assert.equal(admitted.schema.datasets,27);
    assert.equal(admitted.matrix[0][spare],'');
    assert.equal(editor.displayTitle(0,spare,'Response'),'Response');
    assert.equal(summary.projectDisplay(admitted.schema,admitted.matrix,axes(admitted.matrix)).series[26].name,'Dataset AA');
  }
});
