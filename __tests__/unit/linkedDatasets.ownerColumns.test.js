'use strict';
const assert = require('node:assert/strict');
const api = require('../../js/shared/linkedDatasets.js');

const fixture = () => {
  const data = [['X', 'A', 'B'], [1, null, 3], [2, '', 4]];
  const a = { id: 'a', type: 'line', payload: { type: 'line', data, config: {} } };
  const b = { id: 'b', type: 'line', payload: { type: 'line', data: api.copyMatrix(data), config: {} } };
  const store = api.createStore({ tabs: [a, b] });
  store.makeLink(a, b);
  return { a, store, record: store.get(a.datasetId) };
};

test('direct column splices preserve surviving source and row identities, including null cells', () => {
  const { a, store, record } = fixture();
  const plan = api.planDirectColumnSplice(record, { index: 1, remove: 0, insert: 2 });
  assert.deepEqual(plan.data, [['X', '', '', 'A', 'B'], [1, '', '', null, 3], [2, '', '', '', 4]]);
  assert.deepEqual(plan.columnIds, [0, 3, 4, 1, 2]);
  const tx = store.replace({ datasetId: record.id, expectedRevision: record.revision, originTabId: a.id,
    data: plan.data, structure: plan.structure, rowIds: record.rowIds, nextRowId: record.nextRowId });
  assert.deepEqual(tx.after.columnIds, plan.columnIds);
  assert.deepEqual(tx.after.rowIds, record.rowIds);
  const deleted = api.planDirectColumnSplice(tx.after, { index: 1, remove: 3, insert: 0 });
  assert.deepEqual(deleted.data, [['X', 'B'], [1, 3], [2, 4]]);
  assert.deepEqual(deleted.columnIds, [0, 2]);
  assert.throws(() => api.planDirectColumnSplice(record, { index: 3, remove: 1, insert: 0 }), TypeError);
  assert.throws(() => api.planDirectColumnSplice(record, { index: 0, remove: 3, insert: 0 }), TypeError);
});

test('detached indexed and reference metadata belongs to its own owner and rejoins by identity', () => {
  const before = [12, 14, 16], after = [12, 16];
  const a = api.columnIdentityTransform(before, after);
  const b = api.columnIdentityTransform(before, after);
  const styleA = ['red', 'blue', 'green'], styleB = ['orange', 'pink', 'black'];
  assert.deepEqual(a.indexed(styleA, 'styles'), ['red', 'green']);
  assert.deepEqual(b.indexed(styleB, 'styles'), ['orange', 'black']);
  const ex = { rows: [1], cols: [1], cells: [[2, 1], [3, 2]] };
  const exA = a.exclusions(ex);
  assert.deepEqual(exA, { rows: [1], cols: [], cells: [[3, 1]] });
  const originalFilters = { version: 1, columns: { c1: { mode: 'numeric' }, c2: { mode: 'text' } } };
  const filtered = a.filters(originalFilters);
  assert.deepEqual(filtered.columns, { c1: { mode: 'text' } });
  const pairs = [{ ai: 0, bi: 1 }, { ai: 0, bi: 2 }];
  const references = (transform, values) => transform.references(values, 'pairs', pair => [pair.ai, pair.bi], (_pair, [ai, bi]) => ({ ai, bi }));
  const kept = references(a, pairs);
  assert.deepEqual(kept, [{ ai: 0, bi: 1 }]);
  const restoredA = api.columnIdentityTransform(after, before, a.detached);
  const restoredB = api.columnIdentityTransform(after, before, b.detached);
  // Independently edited surviving fields are not replaced by a snapshot.
  assert.deepEqual(restoredA.indexed(['cyan', 'green'], 'styles'), ['cyan', 'blue', 'green']);
  assert.deepEqual(restoredB.indexed(['orange', 'purple'], 'styles'), ['orange', 'pink', 'purple']);
  assert.deepEqual(restoredA.exclusions({ ...exA, rows: [4], cells: [] }), { rows: [4], cols: [1], cells: [[2, 1]] });
  assert.deepEqual(restoredA.filters(filtered), originalFilters);
  assert.deepEqual(references(restoredA, kept), pairs);
  assert.deepEqual(styleA, ['red', 'blue', 'green']);
  assert.ok(a.detached.has('styles'), 'planning undo must not consume the original history');
});

test('reference fallback is reversed only when it has not been independently changed', () => {
  const before = [10, 20, 30], after = [10, 30];
  const selection = (transform, values, single = false) => transform.references(values, single ? 'ref' : 'selection',
    col => [col], (_col, [mapped]) => mapped, { single, fallback: () => single ? [0] : [0, 1] });
  const removed = api.columnIdentityTransform(before, after);
  assert.deepEqual(selection(removed, [1]), [0, 1]);
  assert.deepEqual(selection(removed, [1], true), [0]);
  const undo = api.columnIdentityTransform(after, before, removed.detached);
  assert.deepEqual(selection(undo, [0, 1]), [1]);
  assert.deepEqual(selection(undo, [0], true), [1]);
  const edited = api.columnIdentityTransform(after, before, removed.detached);
  assert.deepEqual(selection(edited, [1]), [1, 2]);
  assert.deepEqual(selection(edited, [1], true), [2]);
});

test('editor spare slots are positional capacity, not movable dataset identities', () => {
  const widths = { c0: 100, c1: 200, c2: 80, c3: 90 };
  const added = api.columnIdentityTransform([1, 2], [3, 1, 2]);
  assert.deepEqual(added.table({ columnWidths: widths }).columnWidths, { c1: 100, c2: 200, c3: 90 });
  const deleted = api.columnIdentityTransform([3, 1, 2], [1, 2], added.detached);
  assert.deepEqual(deleted.table({ columnWidths: { c0: 70, c1: 100, c2: 200, c3: 90 } }).columnWidths,
    { c0: 100, c1: 200, c3: 90 });
  assert.throws(() => api.columnIdentityTransform([1, 1], [1]), TypeError);
  assert.throws(() => api.columnIdentityTransform([1], [1, -2]), TypeError);
});

test.each([0,2])('transposed grouped conditions remap physical columns and retain detached occurrence metadata (spare rows %i)', spare => {
  const record={id:'source',revision:0,cells:[['Category','A','A','A','B','B','B'],
    ['same',1,2,3,11,12,13],['same',4,5,6,14,15,16],['',7,8,9,17,18,19]],
    rowIds:[0,10,20,30],columnIds:[0,1,2,3,4,5,6],nextRowId:31,nextColumnId:7};
  for(let i=0;i<spare;i++){
    record.cells.push(Array(7).fill(''));
    record.rowIds.push(record.nextRowId++);
  }
  const cells=[[1,null,null,4,null,null],[7,14,21,7,14,21],
    [8,15,22,11,18,25],[9,16,23,12,19,26],[10,17,24,13,20,27]];
  const projection={version:1,width:7,cells,local:cells.map(row=>row.map(()=>'')),
    hasRepeatedCells:true,sourceRowIds:record.rowIds};
  const binding={projection};
  const payload={type:'box',data:api.projectData(record.cells,projection),
    config:{tableFormat:'grouped',grouped:{replicatesPerGroup:3,groups:['A','B'],conditions:['same','same','']}}};
  const layout=api.describeProjectedGroupedConditions(payload,binding,record);
  assert.deepEqual(layout.conditionIds,[10,20,30]);
  assert.deepEqual(layout.spareRowIds,record.rowIds.slice(4));
  const splice=api.planConditionSplice(record,layout.sourceRows,0,'after');
  const inserted={...record,cells:splice.data,rowIds:splice.rowIds,nextRowId:splice.nextRowId};
  const next=api.projectGroupedConditions(payload,binding,record,inserted);
  assert.deepEqual(next.transform.oldByNew,[0,null,1,2,3,null,4,5]);
  assert.deepEqual(next.groups.oldByNew,[0,1]);
  assert.deepEqual(inserted.rowIds.slice(5),layout.spareRowIds);
  assert.deepEqual(next.payload.data,[
    ['A','','','','B','','',''],
    ['same','Condition 2','same','','same','Condition 2','same',''],
    [1,'',4,7,11,'',14,17],[2,'',5,8,12,'',15,18],[3,'',6,9,13,'',16,19]]);
  next.payload.config={...payload.config,grouped:{...payload.config.grouped,replicatesPerGroup:4,
    conditions:['same','Condition 2','same','']}};
  const ex=next.transform.exclusions({rows:[3],cols:[1],cells:[[2,1],[4,5]]});
  assert.deepEqual(ex,{rows:[3],cols:[2],cells:[[2,2],[4,7]]});
  const removed=api.projectGroupedConditions(next.payload,next.binding,inserted,record,next.transform.detached);
  assert.deepEqual(removed.payload.data,payload.data);
  assert.deepEqual(removed.transform.exclusions({...ex,cells:[...ex.cells,[3,1]]}),
    {rows:[3],cols:[1],cells:[[2,1],[4,5]]});
  const restored=api.projectGroupedConditions(payload,binding,record,inserted,removed.transform.detached);
  assert.deepEqual(restored.transform.exclusions({rows:[3],cols:[1],cells:[[2,1],[4,5]]}).cells,
    [[2,2],[4,7],[3,1]]);
  const malformed={...projection,cells:cells.map(row=>row.slice())};
  malformed.cells[3][2]=malformed.cells[3][1];
  assert.equal(api.describeProjectedGroupedConditions(payload,{projection:malformed},record),null);
  const changed={...inserted,cells:inserted.cells.map(row=>row.slice())};
  changed.cells[3][1]=100;
  assert.equal(api.projectGroupedConditions(payload,binding,record,changed),null);
  if(spare){
    const occupied={...record,cells:record.cells.map(row=>row.slice())};
    occupied.cells.at(-1)[1]=0;
    assert.equal(api.describeProjectedGroupedConditions(payload,binding,occupied),null);
    const retired={...record,cells:record.cells.slice(0,-1),rowIds:record.rowIds.slice(0,-1)};
    assert.equal(api.projectGroupedConditions(payload,binding,record,retired),null);
    const reordered={...record,rowIds:[...record.rowIds.slice(0,4),...layout.spareRowIds.slice().reverse()]};
    assert.equal(api.projectGroupedConditions(payload,binding,record,reordered),null);
    const append=api.planConditionSplice(record,layout.sourceRows,2,'after');
    const appended={...record,cells:append.data,rowIds:append.rowIds,nextRowId:append.nextRowId};
    const projected=api.projectGroupedConditions(payload,binding,record,appended);
    assert.equal(projected.groupedDimensions.span,4);
    assert.deepEqual(appended.rowIds.slice(5),layout.spareRowIds);
    assert.equal(projected.payload.data[1][3],'Condition 4');
  }
});
