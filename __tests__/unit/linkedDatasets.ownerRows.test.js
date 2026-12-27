'use strict';
const assert = require('node:assert/strict');
const api = require('../../js/shared/linkedDatasets.js');

const fixture = () => {
  const data = [['A', 'B'], [1, 2], [3, 4]];
  const a = { id: 'a', type: 'box', payload: { type: 'box', data, config: {} } };
  const b = { id: 'b', type: 'box', payload: { type: 'box', data: api.copyMatrix(data), config: {} } };
  const store = api.createStore({ tabs: [a, b] });
  store.makeLink(a, b);
  return { a, store, record: store.get(a.datasetId) };
};

test('direct row splice preserves the canonical columns and surviving observation identities', () => {
  const { a, store, record } = fixture();
  const next = api.planDirectRowSplice(record, { index: 1, remove: 0, insert: 1, physicalRows: 5 });
  assert.deepEqual(next.data, [['A', 'B'], ['', ''], [1, 2], [3, 4]]);
  assert.deepEqual(next.rowIds, [0, 3, 1, 2]);
  assert.deepEqual(record.rowIds, [0, 1, 2]);
  const tx = store.replace({ datasetId: a.datasetId, originTabId: a.id, expectedRevision: record.revision, ...next });
  assert.equal(tx.after.columnIds, record.columnIds);
  const removed = api.planDirectRowSplice(tx.after, { index: 2, remove: 1, insert: 0, physicalRows: 4 });
  assert.deepEqual(removed.rowIds, [0, 3, 2]);
  assert.deepEqual(removed.data[2], [3, 4]);
  assert.throws(() => api.planDirectRowSplice(record, { index: 3, remove: 1, insert: 0 }), /Invalid direct row splice/);
});

test('owner row exclusions follow identities and detached observations recover their own metadata', () => {
  const before = [0, 7, 9, 11], after = [0, 9, 11, 12];
  const left = { rows: [1], cols: [0], cells: [[2, 1], { row: 1, col: 0 }] };
  const right = { rows: [2], cols: [], cells: [[1, 1]] };
  const a = api.remapRowExclusions(left, before, after);
  const b = api.remapRowExclusions(right, before, after);
  assert.deepEqual(a.exclusions, { rows: [], cols: [0], cells: [[1, 1]] });
  assert.deepEqual(b.exclusions, { rows: [1], cols: [], cells: [] });
  assert.deepEqual(a.detached, { 7: { excluded: true, cells: [0] } });
  assert.deepEqual(b.detached, { 7: { excluded: false, cells: [1] } });
  // Undo must retain subsequent independent changes to surviving observations.
  const edited = { ...a.exclusions, rows: [2], cells: [] };
  assert.deepEqual(api.remapRowExclusions(edited, after, before, a.detached).exclusions,
    { rows: [1, 3], cols: [0], cells: [[1, 0]] });
  assert.deepEqual(api.remapRowExclusions(b.exclusions, after, before, b.detached).exclusions, right);
  assert.deepEqual(left.rows, [1]);
});

test('metadata publication updates the authoritative shared-exclusion state and only sharing views', () => {
  const old = { rows: [1], cols: [], cells: [] }, next = { rows: [2], cols: [], cells: [[3, 1]] };
  const filters = { version: 1, columns: {} };
  const privateView = { id: 'private', kind: 'derived', shareExclusions: false, exclusions: old };
  const payload = { exclusions: old, dataViews: { sharedExclusions: old,
    views: [{ id: 'raw', kind: 'raw', exclusions: old }, { id: 'linked', kind: 'derived', shareExclusions: true, exclusions: old }, privateView] } };
  const result = api.withOwnerSourceMetadata(payload, next, filters);
  assert.equal(result.exclusions, next);
  assert.equal(result.dataViews.sharedExclusions, next);
  assert.equal(result.dataViews.views[0].exclusions, next);
  assert.equal(result.dataViews.views[0].filters, filters);
  assert.equal(result.dataViews.views[1].exclusions, next);
  assert.equal(result.dataViews.views[2], privateView);
  assert.equal(payload.dataViews.sharedExclusions, old);
});

test('native mapped row exclusions use the same observation identity remapping', () => {
  const previous = { cells: [[null], [2], [4]], rowPlan: { headerRows: 1, keys: ['0:7', '0:9'] } };
  const next = { cells: [[null], [4]], rowPlan: { headerRows: 1, keys: ['0:9'] } };
  const state = { rows: [1], cols: [], cells: [[2, 0]] };
  const removed = api.projectRowExclusions(state, previous, next);
  assert.deepEqual(removed.exclusions, { rows: [], cols: [], cells: [[1, 0]] });
  assert.deepEqual(removed.projection.detachedExclusions, { '0:7': { excluded: true, cells: [] } });
  const restored = api.projectRowExclusions(removed.exclusions, removed.projection, previous);
  assert.deepEqual(restored.exclusions, state);
  assert.deepEqual(restored.projection.detachedExclusions, {});
});

test('sparse observation metadata restores deleted labels without overwriting surviving edits', () => {
  const values = { 1: ['A'], 2: ['B'] };
  const moved = api.remapRowValues(values, [0, 5, 6, 7], [0, 6, 7, 8]);
  assert.deepEqual(moved, { values: { 1: ['B'] }, detached: { 5: ['A'] } });
  assert.deepEqual(api.remapRowValues({ 1: ['edited B'], 2: ['C'] }, [0, 6, 7, 8], [0, 5, 6, 7], moved.detached),
    { values: { 1: ['A'], 2: ['edited B'], 3: ['C'] }, detached: {} });
  assert.deepEqual(api.remapRowValues({}, [0, 6, 7, 8], [0, 5, 6, 7], moved.detached).values, { 1: ['A'] });
  assert.deepEqual(values, { 1: ['A'], 2: ['B'] });
});


test('spare rows are not canonical observations unless explicitly inserted', () => {
  const { record } = fixture();
  const removed = api.planDirectRowSplice(record, { index: 4, remove: 2, insert: 0, physicalRows: 10 });
  assert.deepEqual(removed.data, record.cells);
  assert.deepEqual(removed.rowIds, record.rowIds);
  const inserted = api.planDirectRowSplice(record, { index: 5, remove: 0, insert: 1, physicalRows: 10 });
  assert.equal(inserted.data.length, 4);
  assert.deepEqual(inserted.rowIds, [0, 1, 2, 3]);
  assert.deepEqual(inserted.data.slice(3), [['', '']]);
  assert.equal(inserted.nextRowId, record.nextRowId + 1);
  const crossing = api.planDirectRowSplice(record, { index: 2, remove: 5, insert: 2, physicalRows: 10 });
  assert.deepEqual(crossing.data, [record.cells[0], record.cells[1], ['', ''], ['', '']]);
  assert.deepEqual(crossing.rowIds, [0, 1, 3, 4]);
});

test('direct value edits do not materialize unused row or column capacity', () => {
  const { record } = fixture();
  const padded = [['A','B','',''], [7,2,'',''], [3,4,'',''], ['','','',''], ['','','','']];
  assert.deepEqual(api.planDirectCellEdits(record, padded, [{row:1,col:0}, {row:4,col:3}]),
    {cells:[{row:1,col:0,value:7}],appendRows:0});
  padded[4][1] = 0;
  assert.deepEqual(api.planDirectCellEdits(record, padded, [{row:4,col:1}]),
    {cells:[{row:4,col:1,value:0}],appendRows:2});
  padded[4][3] = 2;
  assert.equal(api.planDirectCellEdits(record,padded,[{row:4,col:3}]),null);
  assert.throws(() => api.planDirectCellEdits(record,padded,[{row:-1,col:0}]),RangeError);
});


test('editing a short canonical row does not create source columns or other observations', () => {
  const { a, store, record } = fixture();
  const shortened = store.replace({ datasetId: record.id, originTabId: a.id,
    expectedRevision: record.revision, data: [...record.cells, []] }).after;
  const padded = [...record.cells, ['', 0, ''], ['', '', '']];
  const plan = api.planDirectCellEdits(shortened, padded, [{row:3,col:1}]);
  assert.deepEqual(plan, {cells:[{row:3,col:1,value:0}],appendRows:0});
  const tx = store.commit({datasetId:record.id,originTabId:a.id,expectedRevision:shortened.revision,
    changes:plan.cells,appendRows:plan.appendRows});
  assert.equal(tx.after.columnIds,shortened.columnIds);
  assert.equal(tx.after.rowIds,shortened.rowIds);
  assert.deepEqual(tx.after.cells[3],['',0]);
});
