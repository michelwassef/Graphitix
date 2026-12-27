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


test.each([
  ['repeated native', ['Response', 'Response']],
  ['ordinary blank', ['', '']],
  ['mixed', ['Response', ' ']]
])(
  'logical summary dataset rename preserves %s role headers and physical identities', (_profile, followers) => {
    const schema2={...schema,datasets:2};
    const editorData=[['X','Response','','','Response','',''],[1,2,.1,4,8,.2,5],[2,3,.2,5,9,.3,6]];
    const physical = [['X', 'Response', ...followers, 'Response', ...followers], ...editorData.slice(1)];
    const source={id:'a',type:'scatter',payload:payload(editorData,schema2)};
    const peer={id:'b',type:'line',payload:{...payload(editorData,schema2),type:'line'}};
    const computed={id:'c',type:'scatter',payload:payload(api.computePrimaryData(editorData,computation,schema2),schema2)};
    const workspace={tabs:[source,peer,computed]};
    const store=api.createStore(workspace,{admitProjectedSummarySource:true});
    const projection=api.summaryIdentityProjection(source.payload);
    const record=store.importView(source,{sourceKey:'title-role-test',data:physical,projection});
    store.importView(peer,{sourceKey:'title-role-test',data:physical,projection});
    store.importView(computed,{sourceKey:'title-role-test',data:physical,projection,computed:computation});
    const rename={datasetId:record.id,expectedRevision:record.revision,originTabId:'a',
      changes:[{row:0,col:1,value:'Renamed'}]};
    // Refuse an arbitrary write to a noneditable role header, and do not
    // publish a partial logical rename when the owner transaction rejects.
    expect(()=>store.commit({...rename,changes:[{row:0,col:2,value:'Unrelated'}]})).toThrow();
    expect(store.commit({...rename,prepare:()=>false}).blocked).toBe(true);
    expect(store.get(record.id)).toBe(record);
    const next=store.commit(rename);
    expect(next.changed).toBe(true);
    const renamedFollowers = followers.map(value => value === 'Response' ? 'Renamed' : value);
    expect(next.after.cells[0]).toEqual(['X', 'Renamed', ...renamedFollowers, 'Response', ...followers]);
    expect(next.after.cells.slice(1)).toEqual(physical.slice(1));
    expect(next.after.columnIds).toEqual(record.columnIds);
    expect(next.after.rowIds).toEqual(record.rowIds);
    expect(next.after.id).toBe(record.id);
    expect(next.revision).toBe(record.revision+1);
    expect(()=>store.commit(rename)).toThrow();
    for(const owner of workspace.tabs){
      const projected=api.projectPayload(owner.payload,next.after.cells,{binding:owner.dataBindings[0],stale:true});
      expect(projected.data[0]).toEqual(['X','Renamed','','','Response','','']);
    }
    const restored=store.restore({datasetId:record.id,expectedCells:next.after.cells,cells:record.cells,
      rowIds:record.rowIds,columnIds:record.columnIds});
    expect(restored.after.cells).toEqual(physical);
    expect(restored.after.columnIds).toEqual(record.columnIds);
    expect(restored.after.rowIds).toEqual(record.rowIds);
    const redo = store.restore({ datasetId: record.id, expectedCells: restored.after.cells,
      cells: next.after.cells, rowIds: record.rowIds, columnIds: record.columnIds });
    expect(redo.after.cells).toEqual(next.after.cells);
    const renamedAgain = store.commit({ ...rename, expectedRevision: redo.revision,
      changes: [{ row: 0, col: 1, value: 'Final' }] });
    expect(renamedAgain.after.cells[0]).toEqual(['X', 'Final',
      ...followers.map(value => value === 'Response' ? 'Final' : value), 'Response', ...followers]);
  }
);

test('conflicting physical summary titles refuse the whole source transaction', () => {
  const editorData = [['X', 'Response', '', ''], [1, 2, .1, 4]];
  const physical = [['X', 'Response', 'Response', 'Different'], editorData[1]];
  const source = { id: 'a', type: 'scatter', payload: payload(editorData) };
  const store = api.createStore({ tabs: [source] }, { admitProjectedSummarySource: true });
  const record = store.importView(source, { sourceKey: 'conflicting-title', data: physical,
    projection: api.summaryIdentityProjection(source.payload) });
  const prepare = jest.fn();
  const edit = { datasetId: record.id, expectedRevision: record.revision, originTabId: 'a', prepare,
    changes: [{ row: 1, col: 1, value: 9 }, { row: 0, col: 1, value: 'Renamed' }] };
  expect(() => store.commit(edit)).toThrow('Conflicting native summary dataset role titles.');
  expect(prepare).not.toHaveBeenCalled();
  expect(store.get(record.id)).toBe(record);
  expect(record.cells).toEqual(physical);
});
