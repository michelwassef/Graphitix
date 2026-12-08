const api = require('../../js/shared/linkedDatasets.js');
require('../../js/shared/dataTransforms.js');
const schema = {layout:'xy', datasets:1, format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
const data = [['X','Response','',''],[.01,2,.1,4],[1,3,.2,5],[10,5,.3,6],[0,6,.4,7],[-2,7,.5,8]];
const payload = (matrix, inputData=schema) => ({type:'scatter', data:matrix, config:{inputData}});
const computation = api.summaryXComputation();

test('X-only summary computation preserves roles, source data and label coordinates',()=>{
  const original=JSON.stringify(data);
  const primary=api.computePrimaryData(data,computation,schema);
  expect(primary.map(row=>row[0])).toEqual(['X',-2,0,1,'','']);
  expect(primary.map(row=>row.slice(1))).toEqual(data.map(row=>row.slice(1)));
  expect(JSON.stringify(data)).toBe(original);
  const labelled=data.map((row,i)=>[i?'p'+i:'Label',...row]);
  const labelledSchema={...schema,layout:'xy-labelled'};
  expect(api.computePrimaryData(labelled,computation,labelledSchema)).toEqual(primary.map((row,i)=>[labelled[i][0],...row]));
  expect(()=>api.computePrimaryData(data,{...computation,target:'y'},schema)).toThrow();
  expect(()=>api.computePrimaryData(data,computation)).toThrow();
  expect(()=>api.computePrimaryData(data,{...computation,transformSpec:{...computation.transformSpec,base:2}},schema)).toThrow();
});

test('computed summary owner retains canonical identity and checks hydrated projection',()=>{
  const source={id:'a',payload:payload(data)};
  const target={id:'b',payload:payload(api.computePrimaryData(data,computation,schema))};
  const workspace={tabs:[source,target]};
  const store=api.createStore(workspace,{admitProjectedSummarySource:true});
  const projection=api.summaryIdentityProjection(source.payload);
  const record=store.importView(source,{sourceKey:'summary:a',data,projection});
  store.importView(target,{sourceKey:'summary:a',data,projection,computed:computation});
  expect(target.datasetId).toBe(record.id);
  expect(target.dataBindings[0].projection.sourceRowIds).toEqual(source.dataBindings[0].projection.sourceRowIds);
  const next=store.commit({datasetId:record.id,expectedRevision:0,originTabId:'a',changes:[{row:1,col:0,value:100}]});
  expect(next.changed).toBe(true);
  target.payload=api.projectPayload(target.payload,next.after.cells,{binding:target.dataBindings[0],stale:true});
  expect(target.payload.data[1]).toEqual([2,2,.1,4]);
  expect(()=>store.commit({datasetId:record.id,expectedRevision:1,originTabId:'b',changes:[{row:1,col:0,value:9}]})).toThrow();
  const tabs=workspace.tabs.map(tab=>({...tab,linkedSourceData:next.after.cells, payload:api.projectPayload(tab.payload,next.after.cells,{binding:tab.dataBindings[0]})}));
  expect(store.validateTabs(tabs)).toBe(true);
  const bad={...tabs[1],payload:payload(data)};
  expect(()=>store.validateTabs([tabs[0],bad])).toThrow();
});


test.each([
  [{...schema,layout:'column',datasets:2},[['A','','','B','',''],[2,.1,4,3,.2,5]], [['A','','','B','',''],[-4,.2,4,-6,.4,5]]],
  [{...schema,layout:'grouped',datasets:2,conditionsPerGroup:2,orientation:'rows'},[['A',''],['T1','T2'],[2,3],[.1,.2],[4,5]], [['A',''],['T1','T2'],[-4,-6],[.2,.4],[4,5]]]
])('typed affine computation respects canonical roles and orientation', (layout, source, expected) => {
  const c=api.createSummaryTransformComputation([{target:'y',transformSpec:{type:'scale',factor:-2}}],'Multiply Y');
  expect(api.computePrimaryData(source,c,layout)).toEqual(expected);
  expect(c.version).toBe(4);
  expect(()=>api.computePrimaryData(source,c)).toThrow();
});
test('typed non-log10 X and affine Y compose without synthesizing observations', () => {
  const c=api.createSummaryTransformComputation([
    {target:'x',transformSpec:{type:'log',base:2,pseudoCount:0}},
    {target:'y',transformSpec:{type:'add',value:3}}
  ],'Combined');
  const source=[['X','Y','',''],[4,2,.1,4],[0,3,.2,5]];
  expect(api.computePrimaryData(source,c,schema)).toEqual([source[0],[2,5,.1,4],['',6,.2,5]]);
  expect(()=>api.createSummaryTransformComputation([{target:'y',transformSpec:{type:'log',base:10}}],'Invalid')).toThrow();
});
