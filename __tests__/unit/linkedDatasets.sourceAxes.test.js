'use strict';
const assert = require('node:assert/strict');
const api = require('../../js/shared/linkedDatasets.js');
const legend = require('../../js/shared/datasetPresentation.js').legendOccurrences;

function fixture(data = [['A', 'B'], [1, 2]]) {
  const left = { id: 'left', type: 'box', payload: { type: 'box', data, config: {} } };
  const right = { id: 'right', type: 'box', payload: { type: 'box', data: api.copyMatrix(data), config: {} } };
  const store = api.createStore({ tabs: [left, right] });
  store.makeLink(left, right);
  const get = () => store.get(left.datasetId);
  const replace = (data, structure) => store.replace({ datasetId: left.datasetId,
    expectedRevision: get().revision, originTabId: left.id, data, structure });
  const restore = (transaction, direction) => {
    const expected = direction === 'undo' ? transaction.after : transaction.before;
    const target = direction === 'undo' ? transaction.before : transaction.after;
    return store.restore({ datasetId: left.datasetId, expectedCells: expected.cells,
      cells: target.cells, rowIds: target.rowIds, columnIds: target.columnIds });
  };
  return { left, right, store, get, replace, restore };
}
const splice = (axis, beforeSize, index, remove, insert) => ({ axis, kind: 'splice', beforeSize, index, remove, insert });
const permute = oldByNew => ({ axis: 'column', kind: 'permutation', beforeSize: oldByNew.length, oldByNew });

test('shared source axes support independent owner history without a linked dataset', () => {
  const { normalize, plan, restore } = api.sourceAxes;
  const data = [['X', 'A', 'B'], [1, 2, 3]];
  const first = normalize(data);
  const sibling = normalize(data);
  const moved = plan(first, [['X', 'B', 'A'], [1, 3, 2]], permute([0, 2, 1]));
  assert.deepEqual(moved.columnIds, [0, 2, 1]);
  assert.strictEqual(moved.rowIds, first.rowIds);
  assert.deepEqual(sibling.columnIds, [0, 1, 2]);
  const deleted = plan(moved, [['X', 'A'], [1, 2]], splice('column', 3, 1, 1, 0));
  const undone = restore(deleted, data, moved);
  assert.deepEqual(undone.columnIds, [0, 2, 1]);
  const inserted = plan(deleted, [['X', 'C', 'A'], [1, 4, 2]], splice('column', 2, 1, 0, 1));
  assert.deepEqual(inserted.columnIds, [0, 3, 1]);
  const branch = restore(inserted, [['X', 'A'], [1, 2]], deleted);
  assert.equal(branch.nextColumnId, 4);
  const fresh = plan(branch, data, splice('column', 2, 1, 0, 1));
  assert.deepEqual(fresh.columnIds, [0, 4, 1]);
  const rowInserted = plan(first, [['X', 'A', 'B'], ['', '', ''], [1, 2, 3]], splice('row', 2, 1, 0, 1));
  assert.deepEqual(rowInserted.rowIds, [0, 2, 1]);
  assert.deepEqual(restore(rowInserted, data, first).rowIds, [0, 1]);
  assert.equal(restore(rowInserted, data, first).nextRowId, 3);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.rowIds) && Object.isFrozen(first.columnIds));
  assert.deepEqual(normalize(data, JSON.parse(JSON.stringify(first))), first);
});

test('explicit source row evidence cannot rewind the identity allocator', () => {
  const f = fixture();
  f.replace([['A', 'B'], ['', ''], [1, 2]], splice('row', 2, 1, 0, 1));
  const record = f.get();
  assert.throws(() => f.store.replace({ datasetId: f.left.datasetId,
    expectedRevision: record.revision, originTabId: f.left.id, data: [['A', 'B'], [1, 2]],
    rowIds: [0, 1], nextRowId: 2 }), /sequence cannot move backwards/);
  assert.strictEqual(f.get(), record);
  assert.throws(() => api.sourceAxes.plan(record, record.cells, {axis: 'unknown'}), /structural mutation/);
});

test('ordinary owner payload axes survive equal-value structure, capture, replacement and history', () => {
  const apiAxes = api.sourceAxes;
  const initial = {type:'line',data:[['X','A','A'],[1,2,2]],config:{}};
  const moved = apiAxes.withIndependent(initial, initial, {kind:'edit',structure:permute([0,2,1])});
  assert.deepEqual(moved.sourceAxes.columnIds,[0,2,1]);
  assert.equal(initial.sourceAxes,undefined);
  const captured = apiAxes.withIndependent(moved,{...initial,config:{title:'new'}});
  assert.deepEqual(captured.sourceAxes,moved.sourceAxes);
  const fresh = apiAxes.withIndependent(captured,initial,{kind:'replace'});
  assert.deepEqual(fresh.sourceAxes.columnIds,[3,4,5]);
  const restored = apiAxes.withIndependent(fresh,initial,{kind:'restore',axes:moved.sourceAxes});
  assert.deepEqual(restored.sourceAxes.columnIds,[0,2,1]);
  assert.equal(restored.sourceAxes.nextColumnId,6);
  const later = apiAxes.withIndependent(restored,initial,{kind:'replace'});
  assert.deepEqual(later.sourceAxes.columnIds,[6,7,8]);
  assert.throws(()=>apiAxes.readIndependent({...initial,sourceAxes:{...moved.sourceAxes,columnIds:[0,0,1]}}),/identities/);
  assert.throws(()=>apiAxes.readIndependent({...initial,sourceAxes:{...moved.sourceAxes,version:2}}),/axes/);
  assert.equal(apiAxes.withIndependent(initial,initial),initial);
});

test('ordinary source creation and duplication allocate distinct lifetimes without retiring copied axes', () => {
  const {withIndependent,resolveOwner} = api.sourceAxes;
  const original = {type:'line',data:[['X','Same','Same'],[1,2,2]],config:{}};
  const admitted = withIndependent(null,original,{kind:'edit'});
  assert.equal(admitted.sourceAxes.revision,0);
  const moved = withIndependent(admitted,admitted,{kind:'edit',structure:permute([0,2,1])});
  const fork = withIndependent(null,JSON.parse(JSON.stringify(moved)),{kind:'fork'});
  assert.notEqual(fork.sourceAxes.sourceId,moved.sourceAxes.sourceId);
  assert.equal(fork.sourceAxes.revision,0);
  assert.deepEqual(fork.sourceAxes.columnIds,moved.sourceAxes.columnIds);
  assert.deepEqual(fork.sourceAxes.rowIds,moved.sourceAxes.rowIds);
  assert.equal(fork.sourceAxes.nextColumnId,moved.sourceAxes.nextColumnId);
  assert.deepEqual(fork.data,moved.data);
  const edit = withIndependent(fork,{...fork,data:[['X','Same','Same'],[1,8,2]]},{kind:'edit'});
  assert.equal(edit.sourceAxes.sourceId,fork.sourceAxes.sourceId);
  assert.equal(edit.sourceAxes.revision,1);
  assert.equal(moved.data[1][1],2);
  assert.notEqual(resolveOwner(edit).sourceIdentity,resolveOwner(moved).sourceIdentity);
  const legacyFork=withIndependent(null,original,{kind:'fork'});
  assert.ok(legacyFork.sourceAxes.sourceId);
  assert.equal(original.sourceAxes,undefined);
});

test('ROC comparison preferences follow a proved source fork without aliasing the original roles',()=>{
  const {withIndependent,supportsIndependent}=api.sourceAxes;
  const data=[['Label','Same','Same'],[0,.2,.3],[1,.8,.7]];
  const admitted=withIndependent(null,{type:'roc',data,config:{}},{kind:'edit'});
  const axes=admitted.sourceAxes;
  const roles={sourceIdentity:axes.sourceId,outcomeColumnId:axes.columnIds[0],
    comparisonColumnIds:[axes.columnIds[2],axes.columnIds[1]]};
  const original={...admitted,config:{rocAnalysisRoles:roles}};
  const fork=withIndependent(null,original,{kind:'fork'});
  assert.equal(supportsIndependent('roc'),true);
  assert.notEqual(fork.sourceAxes.sourceId,axes.sourceId);
  assert.deepEqual(fork.config.rocAnalysisRoles,{...roles,sourceIdentity:fork.sourceAxes.sourceId});
  assert.notStrictEqual(fork.config.rocAnalysisRoles.comparisonColumnIds,roles.comparisonColumnIds);
  assert.equal(original.config.rocAnalysisRoles.sourceIdentity,axes.sourceId);
  const foreign={...original,config:{rocAnalysisRoles:{...roles,sourceIdentity:'foreign'}}};
  const foreignFork=withIndependent(null,foreign,{kind:'fork'});
  assert.equal(foreignFork.config.rocAnalysisRoles.sourceIdentity,'foreign');
});

test('XY ownership transfer rehomes only verified selected dataset roles and retires copied result authority',()=>{
  const {withIndependent}=api.sourceAxes;
  const token=(source,kind,roles)=>JSON.stringify(['xy-source-dataset-v1',source,kind,roles]);
  for(const type of ['scatter','line']){
    const field=type==='scatter'?'stats':'regression';
    const data=[['X','Same','Same'],[1,2,3]];
    const base=withIndependent(null,{type,data,config:{}},{kind:'edit'});
    const source=base.sourceAxes.sourceId;
    const selected=[token(source,'raw',[2]),token(source,'summary',[2,1]),token(source,'raw',[99]),token('foreign','raw',[2])];
    const membership = ids => Object.fromEntries(ids.map((datasetId,index)=>[
      legend.key({datasetId}), ['hidden','absent','unresolved','visible'][index]]));
    const text = ids => Object.fromEntries(ids.map((datasetId,index)=>[
      legend.key({datasetId}),index%2 ? {mode:'source'} : {mode:'custom',text:'Same'}]));
    const fonts = ids => Object.fromEntries([['__legend__',{fontFamily:'Arial'}],...ids.map((datasetId,index)=>[
      legend.fontKey(legend.key({datasetId})),{fontSize:(12+index)+'px'}])]);
    const payload={...base,config:{[field]:{predictionSettings:{enabled:true,datasetIds:selected}},
      legendMembership:membership(selected),legendText:text(selected),fontStyles:fonts(selected)},
      activeDataViewId:'prediction',dataViews:{activeViewId:'prediction',views:[
        {id:'raw',kind:'raw',data},
        {id:'prediction',kind:'derived',computationKey:type+':predictions',
          transformSpec:{type:'xy-predictions',presentationOnly:true,runtimeOnly:true},
          data:[['Prediction'],[42]],sourceDataStale:false}]}};
    const original=JSON.stringify(payload);
    const fork=withIndependent(null,payload,{kind:'fork'});
    const next=fork.sourceAxes.sourceId;
    assert.deepEqual(fork.config[field].predictionSettings.datasetIds,[
      token(next,'raw',[2]),token(next,'summary',[2,1]),token(next,'raw',[99]),selected[3]]);
    assert.deepEqual(fork.config.legendMembership,membership(fork.config[field].predictionSettings.datasetIds));
    assert.deepEqual(fork.config.legendText,text(fork.config[field].predictionSettings.datasetIds));
    assert.deepEqual(fork.config.fontStyles,fonts(fork.config[field].predictionSettings.datasetIds));
    assert.equal(fork.activeDataViewId,'raw');
    assert.equal(fork.dataViews.views[1].sourceDataStale,true);
    assert.equal(JSON.stringify(payload),original);
    const existing=[{type,payload}];
    const appended=api.namespaceArchiveSources(existing,[{type,payload}])[0].payload;
    assert.deepEqual(appended.config[field].predictionSettings.datasetIds,[
      token(appended.sourceAxes.sourceId,'raw',[2]),token(appended.sourceAxes.sourceId,'summary',[2,1]),
      token(appended.sourceAxes.sourceId,'raw',[99]),selected[3]]);
    assert.deepEqual(appended.config.legendMembership,membership(appended.config[field].predictionSettings.datasetIds));
    assert.deepEqual(appended.config.legendText,text(appended.config[field].predictionSettings.datasetIds));
    assert.deepEqual(appended.config.fontStyles,fonts(appended.config[field].predictionSettings.datasetIds));
    assert.equal(appended.dataViews.views[1].sourceDataStale,true);
    const sourceTab={id:'a',type,payload:base},targetTab={id:'b',type,payload:{type,data,config:{}}};
    const store=api.createStore({tabs:[sourceTab,targetTab]});
    store.makeLink(sourceTab,targetTab);
    const record=store.get(sourceTab.datasetId);
    // Store promotion supplies topology; the session transaction removes the
    // independent descriptor when publishing a linked owner payload.
    const linkedPayload=api.sourceAxes.withoutIndependent({...sourceTab.payload,config:payload.config});
    const independent=api.sourceAxes.fromLinked(linkedPayload,sourceTab.dataBindings[0],record,{fork:true});
    const independentId=independent.sourceAxes.sourceId;
    assert.deepEqual(independent.config[field].predictionSettings.datasetIds,[
      token(independentId,'raw',[2]),token(independentId,'summary',[2,1]),selected[2],selected[3]]);
    assert.deepEqual(independent.config.legendMembership,membership(independent.config[field].predictionSettings.datasetIds));
    assert.deepEqual(independent.config.legendText,text(independent.config[field].predictionSettings.datasetIds));
    assert.deepEqual(independent.config.fontStyles,fonts(independent.config[field].predictionSettings.datasetIds));
    const linkedArchive={type,datasetId:record.id,dataBindings:sourceTab.dataBindings,payload:linkedPayload};
    const namespaced=api.namespaceArchiveSources([linkedArchive],[linkedArchive])[0];
    assert.deepEqual(namespaced.payload.config[field].predictionSettings.datasetIds,[
      token(namespaced.datasetId,'raw',[2]),token(namespaced.datasetId,'summary',[2,1]),
      token(namespaced.datasetId,'raw',[99]),selected[3]]);
    assert.deepEqual(namespaced.payload.config.legendMembership,membership(namespaced.payload.config[field].predictionSettings.datasetIds));
    assert.deepEqual(namespaced.payload.config.legendText,text(namespaced.payload.config[field].predictionSettings.datasetIds));
    assert.equal(JSON.stringify(payload),original);
  }
});

test('ordinary source structure excludes spare editor capacity and history restores exact canonical shape', () => {
  const {withIndependent,projectCapture} = api.sourceAxes;
  const initial = {type:'line',data:[['X','A','B'],[1,2,3],[]],config:{}};
  const admitted = withIndependent(initial,initial,{kind:'edit'});
  const padded = { ...initial, data:[['X','A','','B','',''],[1,2,'',3,'',''],['','','','','',''],['','','','','','']] };
  const inserted = withIndependent(admitted,padded,{kind:'edit',structure:splice('column',5,2,0,1)});
  assert.deepEqual(inserted.data,[['X','A','','B'],[1,2,'',3],['','','','']]);
  assert.deepEqual(inserted.sourceAxes.columnIds,[0,1,3,2]);
  assert.equal(inserted.sourceAxes.nextColumnId,4);
  const oldEditor = {...initial,data:[['X','A','B','',''],[1,2,3,'',''],['','','','',''],['','','','','']]};
  const restored = withIndependent(inserted,oldEditor,{kind:'restore',axes:admitted.sourceAxes,rowLengths:[3,3,0]});
  assert.deepEqual(restored.data,initial.data);
  assert.deepEqual(restored.sourceAxes.columnIds,[0,1,2]);
  assert.equal(restored.sourceAxes.nextColumnId,4);
  assert.strictEqual(projectCapture(restored,oldEditor.data),restored.data);
  assert.deepEqual(withIndependent(restored,oldEditor).sourceAxes,restored.sourceAxes);
  const moved = withIndependent(admitted,{...initial,data:[['X','','A','B',''],[1,'',2,3,''],[]]},
    {kind:'edit',structure:permute([0,4,1,2,3])});
  assert.deepEqual(moved.sourceAxes.columnIds,[0,3,1,2]);
  assert.deepEqual(moved.data[0],['X','','A','B']);
  assert.throws(()=>withIndependent(inserted,{...oldEditor,data:[['X','A','B',7],...oldEditor.data.slice(1)]},
    {kind:'restore',axes:admitted.sourceAxes,rowLengths:[3,3,0]}),/discard/);
});

test('ordinary raw geometry applies physical row splices without persisting editor capacity', () => {
  const {projectStructure} = api.sourceGeometry;
  const source = [['Guide','A','B'],['one',0,null],['two',false],[],['three','',7]];
  const pad = rows=>[...rows.map(row=>[...row,...Array(12-row.length).fill('')]),Array(12).fill('')];
  const removed = source.filter((_,index)=>index!==1);
  assert.deepEqual(projectStructure(source,pad(removed),splice('row',6,1,1,0)),removed);
  const inserted = [...source.slice(0,2),['','',''],...source.slice(2)];
  assert.deepEqual(projectStructure(source,pad(inserted),splice('row',6,2,0,1)),inserted);
  assert.deepEqual(projectStructure(source,pad(source),splice('row',6,5,1,0)),source);
  assert.throws(()=>projectStructure(source,pad(removed).map((row,i)=>i===0?[...row,9]:row),splice('row',6,1,1,0)),/discard/);
  assert.deepEqual(source,[['Guide','A','B'],['one',0,null],['two',false],[],['three','',7]]);
});

test('ordinary raw geometry preserves ragged slots through column splices and permutation', () => {
  const {projectStructure} = api.sourceGeometry;
  const source = [['X','A','B'],[1,null,3],[2,false],[]];
  const pad = rows=>rows.map(row=>[...row,...Array(7-row.length).fill('')]);
  const inserted = [['X','','A','B'],[1,'',null,3],[2,'',false],[]];
  assert.deepEqual(projectStructure(source,pad(inserted),splice('column',6,1,0,1)),inserted);
  const removed = [['X','B'],[1,3],[2],[]];
  assert.deepEqual(projectStructure(source,pad(removed),splice('column',6,1,1,0)),removed);
  const moved = [['X','','B','A'],[1,'',3,null],[2,'','',false],[]];
  assert.deepEqual(projectStructure(source,pad(moved),permute([0,5,2,1,3,4])),moved);
  const extended = [['X','A','B','','',''],[1,null,3,'','',''],[2,false],[]];
  assert.deepEqual(projectStructure(source,pad(extended),splice('column',6,5,0,1)),extended);
  assert.deepEqual(projectStructure(source,pad(source),splice('column',6,5,1,0)),source);
});

test('ordinary scientific source identity and revision change only with canonical input', () => {
  const {withIndependent,resolveOwner} = api.sourceAxes;
  const base = {type:'line',data:[['X','A'],[1,2]],config:{}};
  const admitted = withIndependent(base,base,{kind:'edit'});
  const evidence = resolveOwner(admitted);
  assert.ok(evidence.sourceIdentity);
  assert.equal(evidence.sourceRevision,0);
  const style = withIndependent(admitted,{...base,config:{title:'Different'}});
  assert.deepEqual(resolveOwner(style),evidence);
  const edited = withIndependent(style,{...base,data:[['X','A'],[1,3]]},{kind:'edit'});
  assert.equal(edited.sourceAxes.sourceId,admitted.sourceAxes.sourceId);
  assert.equal(edited.sourceAxes.revision,1);
  const same = withIndependent(edited,{...edited,data:api.copyMatrix(edited.data)},{kind:'edit'});
  assert.deepEqual(same.sourceAxes,edited.sourceAxes);
  const replaced = withIndependent(edited,edited,{kind:'replace'});
  assert.notEqual(replaced.sourceAxes.sourceId,edited.sourceAxes.sourceId);
  const restored = withIndependent(replaced,base,{kind:'restore',axes:admitted.sourceAxes});
  assert.equal(restored.sourceAxes.sourceId,admitted.sourceAxes.sourceId);
  assert.equal(restored.sourceAxes.revision,3);
  assert.deepEqual(restored.sourceAxes.columnIds,admitted.sourceAxes.columnIds);
  assert.equal(resolveOwner(base),null);
  assert.throws(()=>resolveOwner({...admitted,sourceAxes:{...admitted.sourceAxes,revision:-1}}),/revision/);
});

test('owner projection evidence is exact, excluding uncommitted cells and spare capacity', () => {
  const {withIndependent,resolveProjection} = api.sourceAxes;
  const legacy = {type:'line',data:[['X','A'],[1,2],['',null]],config:{}};
  const admitted = withIndependent(legacy,legacy,{kind:'edit'});
  const expected = api.sourceAxes.resolveOwner(admitted);
  assert.deepEqual(resolveProjection(admitted,[['X','A',''],[1,2,null],[],['']]),expected);
  assert.deepEqual(resolveProjection(admitted,[['X','A'],[1,2]]),expected);
  assert.equal(resolveProjection(admitted,[['X','A'],[1,3]]),null);
  assert.equal(resolveProjection(admitted,[['X','A'],[1]]),null);
  assert.equal(resolveProjection(admitted,[['X','A'],[1,2,0]]),null);
  assert.equal(resolveProjection(admitted,[['X','A'],[1,2],[],[9]]),null);
  assert.equal(resolveProjection(legacy,legacy.data),null);
  const replaced = withIndependent(admitted,admitted,{kind:'replace'});
  assert.notEqual(resolveProjection(replaced,replaced.data).sourceIdentity,expected.sourceIdentity);
});

test('linked owner axes are derived from canonical projection, not view ordinals or local labels', () => {
  const cells = [['X','A','B'],[1,2,3],[2,4,5]];
  const record = {id:'native-source',revision:7,cells,rowIds:[8,3,9],columnIds:[4,12,6]};
  const projection = {version:1,width:3,
    cells:[[null,0,2,1],[null,3,5,4],[null,6,8,7]],
    local:[['Label','','',''],['p','','',''],['q','','','']]};
  const binding = {role:'primary',datasetId:record.id,projection};
  const payload = {type:'scatter',data:api.projectData(cells,projection),config:{}};
  const evidence = api.sourceAxes.resolveOwner(payload,binding,record);
  assert.deepEqual(evidence,{sourceIdentity:'native-source',sourceRevision:7,
    rowIds:[8,3,9],columnIds:[null,4,6,12]});
  assert.deepEqual(api.sourceAxes.resolveProjection(payload,
    payload.data.map(row=>[...row,'']),binding,record),evidence);
  // Linked native captures with a terminal report can expose spare
  // editor columns. Both XY owners must admit their identical physical
  // observations without granting the spare columns identities.
  for(const type of ['scatter','line']){
    const padded={...payload,type,data:payload.data.map((row,i)=>[...row,i?'':null,null])};
    const admitted=api.sourceAxes.resolveOwner(padded,binding,record);
    assert.deepEqual(admitted,{...evidence,columnIds:[...evidence.columnIds,null,null]});
    assert.deepEqual(api.sourceAxes.resolveProjection(padded,payload.data,binding,record),admitted);
    const extraRow={...padded,data:[...padded.data,Array(6).fill(null)]};
    assert.deepEqual(api.sourceAxes.resolveOwner(extraRow,binding,record),{...admitted,rowIds:[...admitted.rowIds,null]});
    for(const entered of [0,false,' ']){
      const changed={...padded,data:padded.data.map(row=>row.slice())};
      changed.data[1][4]=entered;
      assert.equal(api.sourceAxes.resolveOwner(changed,binding,record),null);
    }
    const missingRow={...padded,data:padded.data.slice(0,-1)};
    assert.equal(api.sourceAxes.resolveOwner(missingRow,binding,record),null);
    assert.equal(api.sourceAxes.resolveOwner(padded,{...binding,projection:{...projection,sourceColumnIds:[4,6,12]}},record),null);
  }
  const staleEditor = api.copyMatrix(payload.data);
  staleEditor[1][2] = 100;
  assert.equal(api.sourceAxes.resolveProjection(payload,staleEditor,binding,record),null);
  const stale = {...payload,data:api.copyMatrix(payload.data)};
  stale.data[1][2]=100;
  assert.equal(api.sourceAxes.resolveOwner(stale,binding,record),null);
  assert.equal(api.sourceAxes.resolveOwner(payload,{...binding,datasetId:'another'},record),null);
  const ambiguous = {...projection,cells:projection.cells.map(row=>row.slice())};
  ambiguous.cells[2][2]=7;
  const ambiguousPayload = {...payload,data:api.projectData(cells,ambiguous)};
  assert.deepEqual(api.sourceAxes.resolveOwner(ambiguousPayload,{...binding,projection:ambiguous},record).columnIds,
    [null,4,null,12]);
  const direct = {type:'line',data:cells,config:{}};
  assert.deepEqual(api.sourceAxes.resolveOwner(direct,{role:'primary',datasetId:record.id},record),
    {sourceIdentity:'native-source',sourceRevision:7,rowIds:[8,3,9],columnIds:[4,12,6]});
});

test('linked ROC projection keeps graph roles when physical columns are mixed', () => {
  const sourceData = [['Source A','Source B'],['dead',0.1],[0.8,'alive']];
  const projectedData = [['Class','Score'],['dead',0.1],['alive',0.8]];
  const sourceAxes = {version:1,sourceId:'roc-owner-source',revision:4,
    rowIds:[5,6,7],nextRowId:8,columnIds:[31,44,52],nextColumnId:53};
  const roles = {sourceIdentity:sourceAxes.sourceId,outcomeColumnId:31,comparisonColumnIds:null};
  const ownerData = projectedData.map(row => [...row, '']);
  const owner = {id:'roc-owner',type:'roc',payload:{type:'roc',data:ownerData,sourceAxes,
    config:{rocAnalysisRoles:roles}}};
  const store = api.createStore({tabs:[owner]});
  const projection = {version:1,width:2,cells:[[null,null],[2,3],[5,4]],
    local:[['Class','Score'],['',''],['','']]};
  const prepared = store.prepareImportView(owner,{sourceKey:'roc-source',data:sourceData,projection});
  assert.deepEqual(prepared.primary,projectedData);
  prepared.publish();
  owner.payload = api.sourceAxes.withoutIndependent({...owner.payload,data:prepared.primary});

  const record = store.get(owner.datasetId);
  const evidence = api.sourceAxes.resolveProjection(owner.payload,owner.payload.data,owner.dataBindings[0],record);
  assert.deepEqual(evidence.columnIds,[null,null]);
  assert.equal(evidence.sourceIdentity,record.id);
  assert.equal(evidence.sourceRevision,record.revision);
  assert.equal(evidence.roleIdentity,sourceAxes.sourceId);
  assert.deepEqual(evidence.roleColumnIds,[31,44]);

  const fork = api.sourceAxes.fromLinked(owner.payload,owner.dataBindings[0],record,{fork:true});
  assert.notEqual(fork.sourceAxes.sourceId,sourceAxes.sourceId);
  assert.deepEqual(fork.sourceAxes.columnIds,[31,44]);
  assert.deepEqual(fork.config.rocAnalysisRoles,{...roles,sourceIdentity:fork.sourceAxes.sourceId});
  assert.deepEqual(api.sourceAxes.resolveOwner(fork).columnIds,[31,44]);
});

test('linked ROC preserves explicit role axes for equal-valued projected columns', () => {
  const sourceData = [['value'],[1],[2]];
  const owner = {id:'ambiguous-roc',type:'roc',payload:{type:'roc',
    data:[['Class','Score'],[1,1],[2,2]],
    sourceAxes:{version:1,sourceId:'ambiguous-source',revision:0,rowIds:[0,1,2],nextRowId:3,
      columnIds:[31,44],nextColumnId:45},
    config:{rocAnalysisRoles:{sourceIdentity:'ambiguous-source',outcomeColumnId:31,comparisonColumnIds:null}}}};
  const store = api.createStore({tabs:[owner]});
  const projection = {version:1,width:1,cells:[[null,null],[1,1],[2,2]],
    local:[['Class','Score'],['',''],['','']]};

  const prepared=store.prepareImportView(owner,{sourceKey:'ambiguous-source',data:sourceData,projection});
  assert.deepEqual(prepared.primary,owner.payload.data);
  prepared.publish();
  owner.payload=api.sourceAxes.withoutIndependent({...owner.payload,data:prepared.primary});
  const record=store.get(owner.datasetId);
  const evidence=api.sourceAxes.resolveProjection(owner.payload,owner.payload.data,owner.dataBindings[0],record);
  assert.deepEqual(evidence.columnIds,[null,null]);
  assert.equal(evidence.roleIdentity,'ambiguous-source');
  assert.deepEqual(evidence.roleColumnIds,[31,44]);
});

test('ordinary axes round-trip in full and lite archives and become canonical on direct link', async () => {
  global.JSZip = require('../../libs/jszip.min.js');
  require('../../js/shared/graphArchive.js');
  const data = [['X','A','B'],[1,2,3]];
  const base = {type:'line',data,config:{}};
  const payload = api.sourceAxes.withIndependent(base,base,{kind:'edit',structure:permute([0,2,1])});
  const archive = global.Shared.graphArchive;
  for (const payloadMode of ['full','lite']) {
    const blob = await archive.buildArchiveBlob({tabs:[{title:'Ordinary',type:'line',payload}],useWorker:false,payloadMode});
    const parsed = await archive.parseArchiveBuffer(await blob.arrayBuffer());
    assert.deepEqual(parsed.session.tabs[0].payload.sourceAxes,payload.sourceAxes);
  }
  const left = {id:'left',type:'line',payload};
  const right = {id:'right',type:'line',payload:base};
  const store = api.createStore({tabs:[left,right]});
  store.makeLink(left,right);
  assert.deepEqual(store.get(left.datasetId).columnIds,[0,2,1]);
  assert.equal(left.datasetId,payload.sourceAxes.sourceId);
  assert.equal(store.get(left.datasetId).revision,payload.sourceAxes.revision);
  const projected = api.projectPayload(left.payload,store.get(left.datasetId).cells,{binding:left.dataBindings[0]});
  assert.equal(projected.sourceAxes,undefined);
});

test('independent source admission binds the Raw DataView geometry without discarding observations',async()=>{
  require('../../js/shared/dataViewPersistence.js');
  require('../../js/shared/dataTransforms.js');
  global.JSZip=require('../../libs/jszip.min.js');
  require('../../js/shared/graphArchive.js');
  const data=[['X','A',''],[1,2,''],[]];
  const base={type:'scatter',data,config:{}};
  const admitted=api.sourceAxes.withIndependent(base,base,{kind:'edit'});
  const trimmed=[['X','A'],[1,2]];
  const graph={version:4,activeViewId:'raw',views:[{id:'raw',kind:'raw',revision:4,data:trimmed}]};
  const captured=api.sourceAxes.withIndependent(admitted,{...base,data:trimmed,dataViews:graph});
  assert.deepEqual(captured.data,data);
  assert.deepEqual(captured.dataViews.views[0].data,data);
  assert.equal(captured.dataViews.views[0].revision,5);
  assert.deepEqual(captured.sourceAxes,admitted.sourceAxes);
  assert.deepEqual(graph.views[0].data,trimmed);
  assert.equal(graph.views[0].revision,4);
  const untouched=api.sourceAxes.withIndependent(captured,captured);
  assert.equal(untouched.dataViews,captured.dataViews);
  assert.throws(()=>api.sourceAxes.withIndependent(admitted,{...base,dataViews:{...graph,views:[{...graph.views[0],data:[['X','A'],[1,99]]}]}}),/observations disagree/);
  const archive=global.Shared.graphArchive;
  for(const payloadMode of ['full','lite']){
    const blob=await archive.buildArchiveBlob({tabs:[{title:'Canonical',type:'scatter',payload:captured}],useWorker:false,payloadMode});
    const result=(await archive.parseArchiveBuffer(await blob.arrayBuffer())).session.tabs[0].payload;
    assert.deepEqual(result.data,data);
    assert.deepEqual(result.dataViews.views[0].data,data);
    assert.deepEqual(result.sourceAxes,admitted.sourceAxes);
    await assert.rejects(archive.buildArchiveBlob({tabs:[{title:'Invalid',type:'scatter',payload:{...captured,dataViews:graph}}],useWorker:false,payloadMode}),/geometry disagrees/);
  }
});

test('promotion, demotion, re-promotion and fork use the same physical source contract', () => {
  const data = [['X','A','B'],[1,2,3]];
  const base = {type:'line',data,config:{}};
  const payload = {...base,sourceAxes:{version:1,sourceId:'physical-xy',revision:7,
    rowIds:[9,3],columnIds:[4,8,2],nextRowId:12,nextColumnId:15}};
  const left = {id:'left',type:'line',payload};
  const right = {id:'right',type:'line',payload:base};
  const store = api.createStore({tabs:[left,right]});
  store.makeLink(left,right);
  const record = store.get('physical-xy');
  assert.equal(record.revision,7);
  assert.deepEqual(record.columnIds,[4,8,2]);
  const binding = left.dataBindings[0];
  const independent = api.sourceAxes.fromLinked(left.payload,binding,record);
  assert.deepEqual(independent.sourceAxes,payload.sourceAxes);
  const fork = api.sourceAxes.fromLinked(right.payload,right.dataBindings[0],record,{fork:true});
  assert.notEqual(fork.sourceAxes.sourceId,record.id);
  assert.equal(fork.sourceAxes.revision,0);
  assert.deepEqual(fork.sourceAxes.columnIds,record.columnIds);
  store.unlink(left); store.unlink(right); store.prune();
  assert.equal(store.restoreDetachedRecord(record,{...independent,data:[['X','A','B'],[2,2,3]]}),null);
  assert.equal(store.restoreDetachedRecord(record,{...independent,sourceAxes:{...independent.sourceAxes,sourceId:'other'}}),null);
  assert.equal(store.get(record.id),null);
  const current = {...independent,sourceAxes:{...independent.sourceAxes,revision:12,nextColumnId:20}};
  const restored = store.restoreDetachedRecord(record,current);
  assert.strictEqual(restored.cells,record.cells);
  assert.equal(restored.revision,12);
  assert.equal(restored.nextColumnId,20);
});

test('ordinary summary promotion retains its independent identity and links by explicit source owner',()=>{
  require('../../js/shared/summaryData.js');
  require('../../js/shared/dataTransforms.js');
  const schema = {layout:'xy', datasets:1, format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true}};
  const data = [['X','Response','',''],[.01,2,.1,4],[1,3,.2,5],[10,5,.3,6],[0,6,.4,7],[-2,7,.5,8]];
  const payload = matrix => ({type:'scatter',data:matrix,config:{inputData:schema}});
  const computation = api.summaryXComputation();
  const base = payload(data);
  const source = {id:'a',type:'scatter',payload:{...base,sourceAxes:{version:1,sourceId:'typed-source',revision:8,
    rowIds:[9,4,3,7,5,6],nextRowId:10,columnIds:[4,8,9,10],nextColumnId:12}}};
  const target = {id:'b',type:'scatter',payload:payload(api.computePrimaryData(data,computation,schema))};
  const other = {id:'c',type:'scatter',payload:payload(data)};
  const second = {id:'d',type:'scatter',payload:payload(api.computePrimaryData(data,computation,schema))};
  const store = api.createStore({tabs:[source,target,other,second]},{admitProjectedSummarySource:true});
  store.makeSummaryLink(source,target,computation);
  const record=store.get(source.datasetId);
  expect(record.id).toBe('typed-source');
  expect(record.revision).toBe(8);
  expect(record.rowIds).toEqual(source.payload.sourceAxes.rowIds);
  expect(record.columnIds).toEqual(source.payload.sourceAxes.columnIds);
  const detached=api.sourceAxes.fromLinked(source.payload,source.dataBindings[0],record);
  expect(detached.sourceAxes).toEqual(source.payload.sourceAxes);
  // A legacy or appended projection can carry an identical import key.
  // Ordinary linking must use the chosen owner, not the first key match.
  store.importView(other,{sourceKey:source.dataBindings[0].sourceKey+'-other',data,
    projection:api.summaryIdentityProjection(other.payload)});
  other.dataBindings=[{...other.dataBindings[0],sourceKey:source.dataBindings[0].sourceKey}];
  store.makeSummaryLink(other,second,computation);
  expect(second.datasetId).toBe(other.datasetId);
  expect(second.datasetId).not.toBe(source.datasetId);
});

test('archive source namespaces isolate independent copies and whole linked groups', () => {
  const data = [['X','A'],[1,2]];
  const independent = (sourceId, title) => ({title,type:'line',payload:{type:'line',data,config:{},
    sourceAxes:{version:1,rowIds:[8,3],columnIds:[4,9],nextRowId:15,nextColumnId:20,sourceId,revision:7}}});
  const linked = (datasetId, title) => ({title,type:'line',datasetId,linkGroupId:'group-'+datasetId,
    dataBindings:[{role:'primary',datasetId}],payload:{type:'line',data,config:{}}});
  const existing = [independent('independent','Existing XY'), linked('linked','Existing linked')];
  const incoming = [independent('independent','Copy'), linked('independent','Linked A'),
    linked('independent','Linked B'), independent('linked','Cross-representation copy'),
    linked('linked','Linked copy'), independent('new','Unique'), independent('new','Duplicate')];
  const original = JSON.stringify({existing,incoming});
  const next = api.namespaceArchiveSources(existing,incoming);
  const identity = tab => tab.datasetId || tab.payload.sourceAxes.sourceId;
  assert.equal(identity(next[1]),identity(next[2]));
  assert.notEqual(identity(next[1]),'independent');
  assert.equal(next[1].dataBindings[0].datasetId,identity(next[1]));
  assert.equal(next[2].dataBindings[0].datasetId,identity(next[2]));
  assert.equal(new Set([...existing,...next.filter((_t,i)=>i!==2)].map(identity)).size,8);
  assert.equal(next[5],incoming[5]);
  for(const i of [0,3,6]){
    assert.equal(next[i].payload.sourceAxes.revision,0);
    assert.deepEqual(next[i].payload.sourceAxes.rowIds,[8,3]);
    assert.deepEqual(next[i].payload.sourceAxes.columnIds,[4,9]);
    assert.equal(next[i].payload.sourceAxes.nextColumnId,20);
    assert.strictEqual(next[i].payload.data,data);
  }
  assert.equal(JSON.stringify({existing,incoming}),original);
  const legacy = api.namespaceArchiveSources([], [independent('shared','A'), linked('shared','B'),
    independent('shared','C'), linked('shared','D')]);
  assert.equal(identity(legacy[1]),'shared');
  assert.equal(identity(legacy[3]),'shared');
  assert.equal(new Set(legacy.map(identity)).size,3);
  assert.deepEqual(api.namespaceArchiveSources([],legacy),legacy);
});

test('identical columns still have a real structural revision and reversible identities', () => {
  const f = fixture([['A', 'A'], [1, 1]]);
  const tx = f.replace([['A', 'A'], [1, 1]], permute([1, 0]));
  assert.equal(tx.changed, true);
  assert.deepEqual(f.get().columnIds, [1, 0]);
  assert.deepEqual(f.get().rowIds, [0, 1]);
  assert.ok(Object.isFrozen(f.get().columnIds));
  f.restore(tx, 'undo');
  assert.deepEqual(f.get().columnIds, [0, 1]);
  f.restore(tx, 'redo');
  assert.deepEqual(f.get().columnIds, [1, 0]);
  assert.equal(f.get().revision, 3);
});

test('interior row and column splices preserve surviving identities and retire deleted IDs', () => {
  const f = fixture();
  f.replace([['A', 'B'], ['', ''], [1, 2]], splice('row', 2, 1, 0, 1));
  assert.deepEqual(f.get().rowIds, [0, 2, 1]);
  const tx = f.replace([['A', '', 'B'], ['', '', ''], [1, '', 2]], splice('column', 2, 1, 0, 1));
  assert.deepEqual(f.get().columnIds, [0, 2, 1]);
  f.restore(tx, 'undo');
  assert.deepEqual(f.get().columnIds, [0, 1]);
  assert.equal(f.get().nextColumnId, 3);
  f.replace([['A', 'C', 'B'], ['', '', ''], [1, '', 2]], splice('column', 2, 1, 0, 1));
  assert.deepEqual(f.get().columnIds, [0, 3, 1]);
  f.replace([['A', 'B'], [1, 2]], splice('row', 3, 1, 1, 0));
  // Width shrink without an explicit column operation is positional, not a reorder.
  assert.deepEqual(f.get().rowIds, [0, 1]);
});

test('physical grid padding gains identities and never aliases moved source columns', () => {
  const f = fixture();
  f.replace([['B', '', '', 'A'], [2, '', '', 1]], permute([1, 2, 3, 0]));
  assert.deepEqual(f.get().columnIds, [1, 2, 3, 0]);
  f.replace([['B', 'A', '', ''], [2, 1, '', '']], splice('column', 4, 1, 2, 0));
  assert.deepEqual(f.get().columnIds, [1, 0, 4, 5]);
  f.replace([['B', 'A', '', ''], ['', '', '', '']], splice('row', 2, 1, 1, 0));
  assert.deepEqual(f.get().rowIds, [0, 2]);
});

test('malformed mutation and stale revision leave source record untouched', () => {
  const f = fixture(); const original = f.get();
  for (const operation of [permute([0, 0]), permute([0]), permute([1].concat(Array(1))),
    splice('row', 2, 3, 0, 1), splice('column', 2, 0, 3, 0), { axis: 'unknown' }]) {
    assert.throws(() => f.replace(original.cells, operation));
    assert.equal(f.get(), original);
  }
  assert.throws(() => f.store.replace({ datasetId: f.left.datasetId, expectedRevision: 99,
    originTabId: f.left.id, data: original.cells, structure: permute([1, 0]) }), /Stale/);
  assert.equal(f.get(), original);
});

test('ordinary cell edits preserve axis identity objects and independent sources', () => {
  const f = fixture(); const other = fixture(); const before = f.get(); const otherBefore = other.get();
  f.store.commit({ datasetId: f.left.datasetId, expectedRevision: 0,
    originTabId: f.left.id, changes: [{ row: 1, col: 0, value: 7 }] });
  assert.equal(f.get().columnIds, before.columnIds);
  assert.equal(f.get().rowIds, before.rowIds);
  assert.equal(other.get(), otherBefore);
  assert.deepEqual(f.get().cells, [['A', 'B'], [7, 2]]);
});

test('legacy siblings and partial metadata merge, conflicts reject atomically', () => {
  const f = fixture();
  f.left.linkedSourceColumns = { nextId: 30 };
  f.right.linkedSourceColumns = { ids: [8, 3] };
  f.store.rebuildFromTabs();
  assert.deepEqual(f.get().columnIds, [8, 3]);
  assert.equal(f.get().nextColumnId, 30);
  assert.equal(f.left.linkedSourceColumns, undefined);
  const checkpoint = f.store.captureState();
  f.left.linkedSourceColumns = { ids: [3, 8] };
  f.right.linkedSourceColumns = { ids: [8, 3] };
  assert.throws(() => f.store.rebuildFromTabs(), /conflicting source column identities/);
  assert.deepEqual(f.store.captureState(), checkpoint);
  f.store.restoreState(checkpoint);
  assert.deepEqual(f.get().columnIds, [8, 3]);
});

test('full and lite archives preserve canonical column identities and source revision and reject contradictory siblings', async () => {
  global.JSZip = require('../../libs/jszip.min.js');
  require('../../js/shared/graphArchive.js');
  const data = [['B', 'A'], [2, 1]];
  const makeTab = (title, metadata, revision) => ({ title, type: 'box', datasetId: 'dataset-a', linkGroupId: 'group-a',
    dataBindings: [{ role: 'primary', datasetId: 'dataset-a' }], linkedSourceData: data,
    linkedSourceColumns: metadata, linkedSourceRevision: revision, payload: { type: 'box', data, config: {} } });
  const metadata = { ids: [9, 3], nextId: 15 };
  const archive = global.Shared.graphArchive;
  for (const payloadMode of ['full', 'lite']) {
    const blob = await archive.buildArchiveBlob({ tabs: [makeTab('First'), makeTab('Second', metadata, 19)],
      useWorker: false, payloadMode });
    const parsed = await archive.parseArchiveBuffer(await blob.arrayBuffer());
    assert.deepEqual(parsed.manifest.datasets[0].columns, metadata);
    assert.equal(parsed.manifest.datasets.length, 1);
    assert.equal(parsed.manifest.datasets[0].revision, 19);
    for (const tab of parsed.session.tabs) {
      assert.deepEqual(tab.linkedSourceColumns, metadata);
      assert.equal(tab.linkedSourceRevision, 19);
    }
    const store = api.createStore({ tabs: parsed.session.tabs });
    store.rebuildFromTabs();
    assert.deepEqual(store.get('dataset-a').columnIds, metadata.ids);
    assert.equal(store.get('dataset-a').revision, 19);
    for (const tab of parsed.session.tabs) {
      assert.equal(tab.linkedDatasetRevision, 19);
      assert.equal(tab.savedDatasetRevision, 19);
      assert.equal(tab.linkedSourceRevision, undefined);
    }
    // Rebuilding contradictory hydration metadata must leave the live store unchanged.
    parsed.session.tabs[0].linkedSourceRevision = 19;
    parsed.session.tabs[1].linkedSourceRevision = 20;
    const checkpoint = store.captureState();
    assert.throws(() => store.rebuildFromTabs(), /conflicting source revisions/);
    assert.deepEqual(store.captureState(), checkpoint);
  }
  await assert.rejects(archive.buildArchiveBlob({ tabs: [makeTab('First', metadata),
    makeTab('Second', { ids: [3, 9], nextId: 15 })], useWorker: false }), /conflicting source column identities/);
  await assert.rejects(archive.buildArchiveBlob({ tabs: [makeTab('First', metadata, 19),
    makeTab('Second', metadata, 20)], useWorker: false }), /conflicting source revisions/);
  for (const invalid of [-1, 1.5, '19', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(archive.buildArchiveBlob({ tabs: [makeTab('Invalid', metadata, invalid)], useWorker: false }), /Invalid linked source revision/);
  }
  const legacy = await archive.buildArchiveBlob({ tabs: [makeTab('Legacy')], useWorker: false });
  const parsed = await archive.parseArchiveBuffer(await legacy.arrayBuffer());
  assert.deepEqual(parsed.session.tabs[0].linkedSourceColumns, { ids: [0, 1], nextId: 2 });
  assert.equal(parsed.session.tabs[0].linkedSourceRevision, 0);
  const zip = await global.JSZip.loadAsync(await legacy.arrayBuffer());
  const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
  for (const invalid of [null, -1, 1.5, '19', Number.MAX_SAFE_INTEGER + 1]) {
    manifest.datasets[0].revision = invalid;
    zip.file('manifest.json', JSON.stringify(manifest));
    await assert.rejects(archive.parseArchiveBuffer(await zip.generateAsync({ type: 'arraybuffer' })), /Invalid linked source revision/);
  }
});
