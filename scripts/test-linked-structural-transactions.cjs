'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { attachLinkedSourceEditor } = require('../test-support/linkedSourceEditorFixture.cjs');
global.window = global;
global.Main = {};
global.Shared = {};
global.Components = {};
global.addEventListener = () => {};
global.JSZip = require('../libs/jszip.min.js');
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
global.document = { addEventListener() {}, querySelectorAll: () => [], body: {}, documentElement: {} };
require('../js/main/session.js');
require('../js/components/box.js');
require('../js/components/line.js');
const session = Main.session;
const api = Shared.linkedDatasets;
const store = session.linkedDatasetStore;
const undo = Shared.undoManager;
const alerts = [];
global.alert = message => alerts.push(message);
const copy = value => JSON.parse(JSON.stringify(value));
function fixture(data, types = ['box', 'box']) {
  undo.clearAll();
  session.workspaceState.tabs.length = 0;
  store.prune();
  const tabs = [...types, 'box'].map((type, i) => session.createTab({ type, title: `Owner ${i}`,
    payload: { type, data: copy(data), config: { tableFormat: 'single', colors: ['red', 'blue', 'green'], title: `Owner ${i}` },
      exclusions: { rows: [], cols: [], cells: [] } } }));
  session.workspaceState.tabs.push(...tabs);
  store.makeLink(tabs[0], tabs[1]);
  const pools = Shared.hot.__tabTablePools;
  for (const type of Object.keys(pools)) delete pools[type];
  const grids = tabs.map(tab => {
    const grid = attachLinkedSourceEditor({ __workspaceTabId: tab.id, matrix: copy(data), exclusions: copy(tab.payload.exclusions),
      getSourceData() { return this.matrix; }, loadData(next) { this.matrix = copy(next); },
      exportExclusions() { return this.exclusions; }, applyExclusions(next) { this.exclusions = copy(next || {}); } });
    (pools[tab.type] ||= { byTab: {} }).byTab[tab.id] = { instance: grid };
    return grid;
  });
  session.workspaceState.activeTabId = tabs[0].id;
  return { tabs, grids, id: tabs[0].datasetId, activate(i) {
    session.workspaceState.activeTabId = tabs[i].id;
    session.projectLinkedDatasetTab(tabs[i]);
    grids[i].matrix = copy(tabs[i].payload.data);
    grids[i].exclusions = copy(tabs[i].payload.exclusions || {});
  } };
}
const source = [['A', 'B', 'C'], [1, 2, 3], [4, 5, 6]];

test('store rejects a fully validated candidate without consuming revision or identities', () => {
  const { tabs, id } = fixture(source);
  const before = store.get(id);
  const result = store.replace({ datasetId: id, expectedRevision: before.revision, originTabId: tabs[0].id,
    data: [['A', 'B'], [1, 2]], prepare(old, candidate) {
      assert.equal(old, before);
      assert.equal(store.get(id), before);
      assert.ok(Object.isFrozen(candidate.cells[0]));
      assert.deepEqual(candidate.columnIds, [0, 1]);
      assert.deepEqual(candidate.rowIds, [0, 1]);
      return false;
    } });
  assert.equal(result.blocked, true);
  assert.equal(store.get(id), before);
  const append = store.commit({ datasetId: id, expectedRevision: before.revision, originTabId: tabs[0].id,
    changes: [], appendRows: 1, prepare: () => false });
  assert.equal(append.blocked, true);
  assert.equal(store.get(id), before);
  assert.equal(store.restore({ datasetId: id, expectedCells: before.cells, cells: before.cells,
    rowIds: before.rowIds, columnIds: before.columnIds, prepare: () => false }).blocked, true);
  assert.equal(store.get(id), before);
});

test('combined replacement, real Box owner remapping, sibling-local styles and history', () => {
  const { tabs, grids, id, activate } = fixture(source);
  const [a, b, independent] = tabs;
  a.payload.exclusions = { rows: [2], cols: [2], cells: [[2, 2], [1, 2], [2, 1]] };
  b.payload.exclusions = { rows: [2], cols: [2], cells: [[2, 2]] };
  grids[0].exclusions = copy(a.payload.exclusions);
  const old = store.get(id);
  const result = session.commitLinkedSourceMutation(grids[0], { replace: true, source: 'test-replace', matrix: [['A', 'B'], [1, 2]] });
  assert.equal(result.changed, true);
  assert.equal(result.reprojected, true);
  assert.deepEqual(store.get(id).cells, [['A', 'B'], [1, 2]]);
  assert.deepEqual(a.payload.exclusions.cells, []);
  assert.deepEqual(b.payload.exclusions.cells, []);
  activate(1);
  b.payload.config.colors[0] = 'purple';
  assert.equal(undo.undo(), true);
  assert.deepEqual(store.get(id).cells, old.cells);
  assert.deepEqual(store.get(id).rowIds, old.rowIds);
  assert.deepEqual(store.get(id).columnIds, old.columnIds);
  assert.deepEqual(a.payload.exclusions.cells.slice().sort(), [[1, 2], [2, 1], [2, 2]]);
  assert.deepEqual(b.payload.exclusions.cells, [[2, 2]]);
  assert.equal(b.payload.config.colors[0], 'purple');
  assert.equal(a.payload.config.colors[0], 'red');
  assert.equal(undo.redo(), true);
  assert.deepEqual(b.payload.exclusions.cells, []);
  assert.equal(b.payload.config.colors[0], 'purple');
  assert.deepEqual(independent.payload.data, source);
  assert.equal(undo.canUndo({ tabId: independent.id }), false);
});

test('spare capacity expands only edited source extent, in a single undo entry', () => {
  const { grids, id, tabs } = fixture(source);
  grids[0].matrix = Array.from({ length: 10 }, (_, r) => Array.from({ length: 12 }, (_, c) => source[r]?.[c] ?? ''));
  grids[0].matrix[4][3] = 77;
  assert.equal(session.commitLinkedSourceMutation(grids[0], { matrix: grids[0].matrix, changes: [{ row: 4, col: 3 }], source: 'edit' }).changed, true);
  assert.equal(store.get(id).cells.length, 5);
  assert.equal(store.get(id).columnIds.length, 4);
  assert.equal(store.get(id).cells[4][3], 77);
  assert.equal(store.get(id).revision, 1);
  assert.equal(undo.undo(), true);
  assert.deepEqual(store.get(id).cells, source);
  assert.equal(undo.canUndo({ tabId: tabs[0].id }), false);
  const nextRowId = store.get(id).nextRowId;
  grids[0].matrix.push(['', '', '', 99]);
  assert.equal(grids[0].matrix[3][3], 99);
  session.commitLinkedSourceMutation(grids[0], { matrix: grids[0].matrix, changes: [{ row: 3, col: 3 }], source: 'edit' });
  assert.equal(store.get(id).rowIds.at(-1), nextRowId);
  assert.equal(undo.canRedo({ tabId: tabs[1].id }), false);
});

test('unsupported sibling layout rejects structure before canonical publication', () => {
  const { tabs, grids, id } = fixture(source, ['box', 'heatmap']);
  const before = store.get(id);
  const payloads = tabs.map(tab => copy(tab.payload));
  const matrix = copy(grids[0].matrix);
  matrix[1].push(99);
  const blocked = session.commitLinkedSourceMutation(grids[0], { matrix, changes: [{ row: 1, col: 3 }], source: 'paste' });
  assert.equal(blocked.blocked, true);
  assert.equal(store.get(id), before);
  assert.deepEqual(grids[0].matrix, source);
  assert.deepEqual(tabs.map(tab => tab.payload), payloads);
  assert.equal(undo.canUndo({ tabId: tabs[0].id }), false);
  assert.equal(session.canLoadExampleForTab(tabs[0].id), false);
  assert.equal(session.canLoadExampleForTab(tabs[2].id), true);
});

test('mapped append remaps existing block exclusions before advancing row identity, including local generated values', () => {
  const data = [['A', 'A', 'B', 'B'], [1, 2, 10, 20], [3, 4, 30, 40]];
  const { tabs, grids } = fixture(data);
  const blocks = [[null, 0, 2], [null, 1, 3]].map(columns => ({ columns, local: ['', '', ''], rows: [1, 2], generators: { 0: 'Category ' } }));
  const projection = { version: 1, width: 4, cells: [[null, 0, 2], [null, 4, 6], [null, 8, 10], [null, 5, 7], [null, 9, 11]],
    local: [['X', '', ''], ['Category 1', '', ''], ['Category 2', '', ''], ['Category 1', '', ''], ['Category 2', '', '']],
    rowPlan: { headerRows: 1, order: 'blocks', blocks, rows: [{ block: 0, sourceRow: 1 }, { block: 0, sourceRow: 2 }, { block: 1, sourceRow: 1 }, { block: 1, sourceRow: 2 }] } };
  store.importView(tabs[0], { sourceKey: 'mapped-source', data, projection });
  store.importView(tabs[1], { sourceKey: 'mapped-source', data, projection: null });
  tabs[0].payload.data = api.projectData(data, tabs[0].dataBindings[0].projection);
  grids[0].matrix = copy(tabs[0].payload.data);
  tabs[0].payload.exclusions = { rows: [3], cols: [], cells: [[3, 1]] };
  grids[0].exclusions = copy(tabs[0].payload.exclusions);
  grids[0].matrix.push(['Custom', 88, 99]);
  const result = session.commitLinkedSourceMutation(grids[0], { matrix: grids[0].matrix, changes: [0, 1, 2].map(col => ({ row: 5, col })), source: 'paste' });
  assert.equal(result.changed, true);
  const id = tabs[0].datasetId;
  assert.deepEqual(store.get(id).cells.at(-1), ['', 88, '', 99]);
  assert.deepEqual(tabs[0].payload.exclusions.rows, [4]);
  assert.deepEqual(tabs[0].payload.exclusions.cells, [[4, 1]]);
  assert.deepEqual(tabs[0].payload.data.at(-1), ['Custom', 88, 99]);
  assert.equal(undo.undo(), true);
  assert.deepEqual(tabs[0].payload.exclusions.rows, [3]);
  assert.deepEqual(store.get(id).cells, data);
  assert.equal(undo.redo(), true);
  assert.deepEqual(tabs[0].payload.exclusions.rows, [4]);
  assert.deepEqual(tabs[0].payload.data.at(-1), ['Custom', 88, 99]);
  session.projectLinkedDatasetTab(tabs[1]);
  assert.deepEqual(tabs[1].payload.data, store.get(id).cells);
});

test('duplicate Line labels preserve physical appearance through linked deletion and history', () => {
  const data = [['X', 'Response', 'Response'], [1, 2, 3], [2, 4, 6]];
  const { tabs, grids, id, activate } = fixture(data, ['line', 'line']);
  const before = store.get(id);
  const a = tabs[0], b = tabs[1];
  for (const [index, owner] of [a, b].entries()) {
    Object.assign(owner.payload.config, { viewMode: '2d', linePresentationIdentity: 1,
      groupLabels: ['Response', 'Response'], groupShapes: ['circle','square'],
      labelColors: { 'group:0': 'red', 'group:1': index ? 'purple' : 'blue' },
      seriesStyles: { 'group:0': { lineWidth: 2 }, 'group:1': { lineWidth: 4 + index } },
      overlayStyles: { bySeries: { 'group:0': { color: 'orange' }, 'group:1': { color: index ? 'green' : 'black' } } } });
  }
  const styles = owner => ({ colors: owner.payload.config.labelColors,
    series: owner.payload.config.seriesStyles, overlays: owner.payload.config.overlayStyles.bySeries });
  const expected = [a,b].map(owner => copy(styles(owner)));
  const result = session.commitLinkedSourceMutation(grids[0], { replace: true,
    matrix: [['X','Response'],[1,2],[2,4]] });
  assert.equal(result.changed, true);
  assert.deepEqual(store.get(id).columnIds, before.columnIds.slice(0,2));
  for (const [i, owner] of [a,b].entries()) {
    for (const [field, values] of Object.entries(styles(owner))) {
      assert.deepEqual(values, { 'group:0': expected[i][field]['group:0'] });
    }
  }
  activate(1);
  b.payload.config.labelColors['group:0'] = 'cyan';
  expected[1].colors['group:0'] = 'cyan';
  assert.equal(undo.undo(), true);
  assert.deepEqual(store.get(id).cells, before.cells);
  assert.deepEqual([a,b].map(styles), expected);
  assert.equal(undo.redo(), true);
  assert.deepEqual(b.payload.config.labelColors, { 'group:0': 'cyan' });
});

test('full CSV replacement supplies unpadded source and stops callbacks when rejected', () => {
  const { tabs, grids, id } = fixture(source);
  const grid = grids[0];
  grid.countSourceRows = () => 40;
  grid.countSourceCols = () => 20;
  grid.getSettings = () => ({ minRows: 40, minCols: 20 });
  let calls = 0;
  grid.loadData = function(matrix, options) {
    calls++;
    assert.deepEqual(matrix, [['A', 'B'], [7, 8]]);
    assert.equal(options.forceRowCount, 40);
    assert.equal(options.forceColCount, 20);
    // The test double rejects like the shared loadData preflight.
    return false;
  };
  let processed = false, scheduled = false;
  assert.equal(Shared.tableImport.processRows([['A', 'B'], [7, 8]], grid, {
    onProcessed: () => { processed = true; }, scheduleDraw: () => { scheduled = true; }
  }), null);
  assert.equal(calls, 1);
  assert.equal(processed, false);
  assert.equal(scheduled, false);
  assert.deepEqual(store.get(id).cells, source);
  assert.equal(undo.canUndo({ tabId: tabs[0].id }), false);
});

test('edited source geometry and distinct owner state survive real archive roundtrip', async () => {
  const { tabs, grids, id } = fixture(source);
  tabs[1].payload.config.colors[0] = 'purple';
  tabs[1].payload.exclusions = { rows: [2], cols: [2], cells: [[2, 2]] };
  assert.equal(session.commitLinkedSourceMutation(grids[0], { replace: true, matrix: [['A', 'B'], [1, 2]] }).changed, true);
  assert.equal(undo.undo(), true);
  const record = store.get(id);
  const saved = tabs.map(tab => ({ ...tab, ...(tab.datasetId ? {
    linkedSourceData: record.cells, linkedSourceRows: { ids: record.rowIds, nextId: record.nextRowId },
    linkedSourceColumns: { ids: record.columnIds, nextId: record.nextColumnId } } : {}) }));
  const blob = await Shared.graphArchive.buildArchiveBlob({ tabs: saved, scope: 'workspace', activeIndex: 0, useWorker: false });
  const parsed = await Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
  const [a, b, independent] = parsed.session.tabs;
  assert.deepEqual(a.payload.data, record.cells);
  assert.deepEqual(b.payload.data, record.cells);
  assert.deepEqual(b.linkedSourceRows, { ids: record.rowIds, nextId: record.nextRowId });
  assert.deepEqual(b.linkedSourceColumns, { ids: record.columnIds, nextId: record.nextColumnId });
  assert.equal(b.payload.config.colors[0], 'purple');
  assert.equal(a.payload.config.colors[0], 'red');
  assert.deepEqual(b.payload.exclusions.cells, [[2, 2]]);
  assert.equal(independent.datasetId, null);
  const fresh = api.createStore({ tabs: parsed.session.tabs });
  fresh.rebuildFromTabs();
  assert.deepEqual(fresh.get(id).rowIds, record.rowIds);
  assert.deepEqual(fresh.get(id).columnIds, record.columnIds);
});

test('mapped conflicting aliases and unmapped replacement columns leave source and history untouched', () => {
  const data = [['A', 'B'], [1, 2]];
  const { tabs, grids } = fixture(data);
  const projection = { version: 1, width: 2, cells: [[0, 0, 1], [2, 2, 3]],
    local: [['', '', ''], ['', '', '']] };
  store.importView(tabs[0], { sourceKey: 'aliases', data, projection });
  store.importView(tabs[1], { sourceKey: 'aliases', data, projection: null });
  tabs[0].payload.data = api.projectData(data, tabs[0].dataBindings[0].projection);
  grids[0].matrix = copy(tabs[0].payload.data);
  const before = store.get(tabs[0].datasetId);
  assert.equal(session.commitLinkedSourceMutation(grids[0], { replace: true,
    matrix: [['A', 'A', 'B'], [5, 6, 2]] }).blocked, true);
  assert.equal(session.commitLinkedSourceMutation(grids[0], { replace: true,
    matrix: [['A', 'A', 'B'], [1, 1, 2, 7]] }).blocked, true);
  assert.equal(store.get(tabs[0].datasetId), before);
  assert.equal(undo.canUndo({ tabId: tabs[0].id }), false);
});

test('pending linked recovery retains selected replayable descendants against the current source', () => {
  const { tabs, grids, id } = fixture(source);
  const inactive = tabs[1];
  const manager = Shared.dataViews.createManager({ componentKey: 'box', initialData: source });
  const derived = manager.applyTransform({type:'add',value:1}, {transformOptions:{headerRows:1,startCol:0}});
  assert.equal(derived.ok, true);
  inactive.payload.dataViews = manager.serialize({includeData:true});
  inactive.payload.activeDataViewId = derived.view.id;
  grids[0].matrix[1][0] = 50;
  assert.ok(session.commitLinkedSourceMutation(grids[0], { matrix: grids[0].matrix,changes:[{row:1,col:0,value:50}], source:'edit'}));
  assert.equal(inactive.linkedDatasetProjectionPending, true);
  const record = store.get(id);
  const snapshot = session.captureRecoveryTabState(inactive);
  assert.equal(snapshot.payload.data, null);
  assert.equal(snapshot.payload.dataViews.views.find(view=>view.id==='raw').data, null);
  assert.equal(snapshot.payload.activeDataViewId, derived.view.id);
  const restored = api.projectPayload(snapshot.payload, record.cells, {binding:snapshot.dataBindings[0],
    stale:snapshot.linkedDatasetRevision!==record.revision});
  const fresh = Shared.dataViews.createManager({componentKey:'box'});
  fresh.deserialize(restored.dataViews, {fallbackData:restored.data});
  assert.equal(fresh.getActiveViewId(), derived.view.id);
  assert.deepEqual(fresh.getActiveView().data, [['A','B','C'],[51,3,4],[5,6,7]]);
  assert.equal(inactive.payload.dataViews.views.find(view=>view.id===derived.view.id).data[1][0], 2);
  assert.equal(inactive.linkedDatasetProjectionPending, true);
});


test('mixed source and local-coordinate history reports the actual affected owner', () => {
  const data = [['A', 'B'], [1, 2]];
  const { tabs, grids, activate } = fixture(data);
  const projection = {version:1,width:2,cells:[[null,0,1],[null,2,3]],
    local:[['X','',''],[10,'','']]};
  store.importView(tabs[0], {sourceKey:'local-coordinate',data,projection});
  store.importView(tabs[1], {sourceKey:'local-coordinate',data,projection:null});
  tabs[0].payload.data = api.projectData(data,tabs[0].dataBindings[0].projection);
  grids[0].matrix = copy(tabs[0].payload.data);
  const events = [];
  const originalDispatch = global.dispatchEvent;
  global.dispatchEvent = event => {events.push(event.detail); return true;};
  try {
    grids[0].matrix[1][0] = 20;
    grids[0].matrix[1][1] = 50;
    assert.ok(session.commitLinkedSourceMutation(grids[0],{ matrix: grids[0].matrix,changes:[{row:1,col:0},{row:1,col:1}],source:'edit'}));
    assert.equal(tabs[0].dataBindings[0].projection.local[1][0],20);
    activate(1);
    assert.equal(undo.undo(),true);
    assert.equal(tabs[0].dataBindings[0].projection.local[1][0],10);
    assert.deepEqual(store.get(tabs[0].datasetId).cells,data);
    const undone = events.findLast(event=>event.reason==='linked-dataset-undo');
    assert.ok(undone.details.affectedTabIds?.includes(tabs[0].id));
    assert.equal(undo.redo(),true);
    assert.equal(tabs[0].dataBindings[0].projection.local[1][0],20);
    assert.equal(store.get(tabs[0].datasetId).cells[1][0],50);
    const redone = events.findLast(event=>event.reason==='linked-dataset-redo');
    assert.ok(redone.details.affectedTabIds?.includes(tabs[0].id));
  } finally { global.dispatchEvent = originalDispatch; }
});
