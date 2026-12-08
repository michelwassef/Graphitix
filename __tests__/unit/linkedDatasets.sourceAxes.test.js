'use strict';
const assert = require('node:assert/strict');
const api = require('../../js/shared/linkedDatasets.js');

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

test('full and lite archives preserve canonical column identities and reject contradictory siblings', async () => {
  global.JSZip = require('../../libs/jszip.min.js');
  require('../../js/shared/graphArchive.js');
  const data = [['B', 'A'], [2, 1]];
  const makeTab = (title, metadata) => ({ title, type: 'box', datasetId: 'dataset-a', linkGroupId: 'group-a',
    dataBindings: [{ role: 'primary', datasetId: 'dataset-a' }], linkedSourceData: data,
    linkedSourceColumns: metadata, payload: { type: 'box', data, config: {} } });
  const metadata = { ids: [9, 3], nextId: 15 };
  const archive = global.Shared.graphArchive;
  for (const payloadMode of ['full', 'lite']) {
    const blob = await archive.buildArchiveBlob({ tabs: [makeTab('First'), makeTab('Second', metadata)],
      useWorker: false, payloadMode });
    const parsed = await archive.parseArchiveBuffer(await blob.arrayBuffer());
    assert.deepEqual(parsed.manifest.datasets[0].columns, metadata);
    assert.equal(parsed.manifest.datasets.length, 1);
    for (const tab of parsed.session.tabs) assert.deepEqual(tab.linkedSourceColumns, metadata);
    const store = api.createStore({ tabs: parsed.session.tabs });
    store.rebuildFromTabs();
    assert.deepEqual(store.get('dataset-a').columnIds, metadata.ids);
  }
  await assert.rejects(archive.buildArchiveBlob({ tabs: [makeTab('First', metadata),
    makeTab('Second', { ids: [3, 9], nextId: 15 })], useWorker: false }), /conflicting source column identities/);
  const legacy = await archive.buildArchiveBlob({ tabs: [makeTab('Legacy')], useWorker: false });
  const parsed = await archive.parseArchiveBuffer(await legacy.arrayBuffer());
  assert.deepEqual(parsed.session.tabs[0].linkedSourceColumns, { ids: [0, 1], nextId: 2 });
});
