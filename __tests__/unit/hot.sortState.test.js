'use strict';

const assert = require('node:assert/strict');
require('../../js/shared/hotUiStateAdapter.js');
const adapter = global.Shared.hotUiStateAdapter.createHotUiStateAdapter();
const sort = [{ colId: 'c2', sort: 'desc' }, { colId: 'c0', sort: 'asc' }];
function fixture() {
  const calls = [];
  const instance = { gridApi: {
    getColumnState: () => [
      { colId: 'c0', sort: 'asc', sortIndex: 1 }, { colId: 'c1', sort: null },
      { colId: 'c2', sort: 'desc', sortIndex: 0 }, { colId: 'rowHeader', sort: 'asc' }
    ],
    applyColumnState: state => { calls.push(['sort', state]); return true; },
    ensureIndexVisible: row => calls.push(['scroll', row])
  }, selectCell: (...args) => calls.push(['selection', args]) };
  return { instance, calls };
}

test('capture serializes sort priority rather than display column order', () => {
  assert.deepEqual(adapter.capture(fixture().instance).sort, sort);
});

test('restore applies sort before the saved visual row coordinates', () => {
  const { instance, calls } = fixture();
  assert.equal(adapter.apply(instance, { sort, firstDisplayedRow: 4,
    selection: { from: { row: 4, col: 0 }, to: { row: 4, col: 1 } } }), true);
  assert.deepEqual(calls, [ ['sort', { state: sort.map((entry, sortIndex) => ({ ...entry, sortIndex })),
    defaultState: { sort: null, sortIndex: null }, applyOrder: false }], ['scroll', 4], ['selection', [4, 0, 4, 1]] ]);
});

test('empty and legacy table snapshots clear existing sort', () => {
  for (const state of [{ sort: [] }, { firstDisplayedRow: 0 }]) {
    const { instance, calls } = fixture();
    assert.equal(adapter.apply(instance, state), true);
    assert.deepEqual(calls[0][1], { state: [], defaultState: { sort: null, sortIndex: null }, applyOrder: false });
  }
});

test('invalid sort or foreign owner is rejected before any restore mutation', () => {
  for (const state of [{ sort: null }, { sort: [{ colId: 'c7', sort: 'asc' }] },
    { sort: [{ colId: 'c0', sort: 'bad' }] }, { sort: [sort[0], sort[0]] }, { tabId: 'b', sort }]) {
    const { instance, calls } = fixture();
    assert.equal(adapter.apply(instance, { ...state, firstDisplayedRow: 4 }, { ownerTabId: 'a' }), false);
    assert.deepEqual(calls, []);
  }
});

test('real ZIP full and lite archives preserve sort separately from matrix cells', async () => {
  global.JSZip = require('../../libs/jszip.min.js');
  require('../../js/shared/graphArchive.js');
  const data = [['A', 'B', 'C'], [1, 2, 3], [3, 4, 5]];
  for (const payloadMode of ['full', 'lite']) {
    const tab = { type: 'box', title: 'Sort test', runtimeTabId: 'workspace-2',
      payload: { type: 'box', data, config: {} }, uiState: { component: { table: { tabId: 'workspace-2', sort } } } };
    const blob = await global.Shared.graphArchive.buildArchiveBlob({ tabs: [tab], useWorker: false, payloadMode });
    const reopened = await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
    assert.equal(reopened.manifest.tabs[0].payloadMode, payloadMode);
    assert.deepEqual(reopened.session.tabs[0].uiState.component.table.sort, sort);
    assert.deepEqual(reopened.session.tabs[0].payload.data, data);
  }
});
