'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
global.window = global;
global.Shared = {};
global.Main = {};
global.Components = {};
require('../js/shared/hot.js');
require('../js/main/session.js');
require('../js/shared/tableImport.js');
const session = Main.session;
const hotApi = Shared.hot;
const importer = Shared.tableImport;

// Only the platform file reader and grid projection are test doubles. The
// importer, owner transaction gate and canonical session publication are real.
const reads = new Map();
global.FileReader = class {
  readAsText(file) { reads.set(file, this); }
};
function finishRead(file, text) {
  const reader = reads.get(file);
  assert.ok(reader, 'reader started');
  reads.delete(file);
  reader.onload({ target: { result: text } });
}
function failRead(file) {
  const reader = reads.get(file);
  assert.ok(reader, 'reader started');
  reads.delete(file);
  reader.onerror(new Error('read failed'));
}
function createOwner(title, type = 'box') {
  const tab = session.createTab({ type, title, payload: { type, data: [['X'], ['old']], config: {} } });
  session.workspaceState.tabs.push(tab);
  const grid = {
    __workspaceTabId: tab.id,
    __hotInstanceId: `grid-${tab.id}`,
    data: structuredClone(tab.payload.data),
    loads: 0,
    getData() { return this.data; },
    getSourceData() { return this.data; },
    countRows() { return this.data.length; },
    countCols() { return Math.max(...this.data.map(row => row.length)); },
    getSettings() { return { minRows: 1, minCols: 1 }; },
    loadData(matrix, options) {
      this.loads++;
      this.data = structuredClone(matrix);
      hotApi.syncOwnerTabPayloadFullData(this.data, 'load-data', { hotInstance: this, source: options.source });
      return true;
    }
  };
  return { tab, grid };
}
function makeFixture() {
  session.workspaceState.tabs.length = 0;
  const a = createOwner('A');
  const b = createOwner('B');
  session.workspaceState.activeTabId = a.tab.id;
  return { a, b };
}
function start(owner, name, extra = {}) {
  const file = { name };
  const input = { files: [file], dataset: {} };
  const draws = [];
  const errors = [];
  const promise = importer.openFile(input, {
    hot: owner.grid, minRows: 1, minCols: 1, renameTab: false,
    importOptionsConfirmed: true, scheduleDraw: meta => draws.push(meta),
    onError: error => errors.push(error), ...extra
  });
  return { file, promise, draws, errors };
}

test('a delayed CSV still commits only to its original owner after a sibling switch', async () => {
  const { a, b } = makeFixture();
  const operation = start(a, 'owner.csv');
  assert.equal(hotApi.shouldDeferOwnerProjectionDraw(a.tab), false, 'reading must not block unrelated draws');
  session.workspaceState.activeTabId = b.tab.id;
  finishRead(operation.file, 'X\n7');
  assert.ok(await operation.promise);
  assert.deepEqual(a.tab.payload.data, [['X'], ['7']]);
  assert.deepEqual(b.tab.payload.data, [['X'], ['old']]);
  assert.equal(b.grid.loads, 0);
  assert.deepEqual(operation.draws, []);
  assert.deepEqual(operation.errors, []);
});

test('a real owner write supersedes a pending file read without touching the edited grid', async () => {
  const { a } = makeFixture();
  const operation = start(a, 'stale.csv');
  a.grid.data[1][0] = 'new edit';
  assert.equal(hotApi.syncOwnerTabPayloadDataChanges([{ row: 1, col: 0, value: 'new edit' }], 'table-cell-edit', {
    hotInstance: a.grid, source: 'edit'
  }), true);
  finishRead(operation.file, 'X\nstale');
  assert.equal(await operation.promise, null);
  assert.equal(a.grid.loads, 0);
  assert.deepEqual(a.tab.payload.data, [['X'], ['new edit']]);
  assert.equal(hotApi.getLastOwnerProjectionTransaction(a.tab).interruptedByUserMutation, true);
  assert.equal(hotApi.shouldDeferOwnerProjectionDraw(a.tab), false);
  assert.deepEqual(operation.errors, []);
});

test('two reads for one owner are latest-start-wins, even when the older finishes last', async () => {
  const { a } = makeFixture();
  const older = start(a, 'older.csv');
  const newer = start(a, 'newer.csv');
  finishRead(newer.file, 'X\nnew');
  assert.ok(await newer.promise);
  finishRead(older.file, 'X\nold');
  assert.equal(await older.promise, null);
  assert.equal(a.grid.loads, 1);
  assert.deepEqual(a.tab.payload.data, [['X'], ['new']]);
  assert.equal(newer.draws.length, 1);
  assert.deepEqual(older.draws, []);
});

test('a closed owner cannot publish into another tab or its former editor', async () => {
  const { a, b } = makeFixture();
  const operation = start(a, 'closed.csv');
  session.workspaceState.tabs.splice(session.workspaceState.tabs.indexOf(a.tab), 1);
  session.workspaceState.activeTabId = b.tab.id;
  finishRead(operation.file, 'X\nclosed');
  assert.equal(await operation.promise, null);
  assert.equal(a.grid.loads, 0);
  assert.deepEqual(b.tab.payload.data, [['X'], ['old']]);
});

test('a read error releases its own transaction and never reports a superseded error', async () => {
  const { a } = makeFixture();
  const older = start(a, 'older.csv');
  const newer = start(a, 'newer.csv');
  failRead(older.file);
  assert.equal(await older.promise, null);
  assert.deepEqual(older.errors, []);
  failRead(newer.file);
  assert.equal(await newer.promise, null);
  assert.equal(newer.errors.length, 1);
  assert.equal(hotApi.shouldDeferOwnerProjectionDraw(a.tab), false);
  assert.equal(hotApi.getLastOwnerProjectionTransaction(a.tab).projected, false);
  assert.equal(a.grid.loads, 0);
});

test('a cancelled options dialog never starts a reader or parsing progress', async () => {
  const { a } = makeFixture();
  const calls = [];
  Shared.loadingOverlay = { beginTableImportProgress() { calls.push('start'); } };
  importer.setImportOptionsPrompt(async () => null);
  try {
    const operation = start(a, 'cancel.csv', { importOptionsConfirmed: false });
    assert.equal(await operation.promise, null);
    assert.equal(reads.has(operation.file), false);
    assert.deepEqual(calls, []);
    assert.equal(a.grid.loads, 0);
  } finally {
    importer.setImportOptionsPrompt(null);
    delete Shared.loadingOverlay;
  }
});

test('closing an owner during projection paint prevents completion and releases its generation', async () => {
  const { a, b } = makeFixture();
  const original = hotApi.awaitOwnerProjectionPaint;
  hotApi.awaitOwnerProjectionPaint = async () => {
    session.workspaceState.tabs.splice(session.workspaceState.tabs.indexOf(a.tab), 1);
    session.workspaceState.activeTabId = b.tab.id;
  };
  try {
    const operation = start(a, 'closed-during-paint.csv');
    finishRead(operation.file, 'X\n7');
    assert.equal(await operation.promise, null);
    assert.deepEqual(operation.draws, []);
    assert.equal(hotApi.shouldDeferOwnerProjectionDraw(a.tab), false);
    assert.deepEqual(b.tab.payload.data, [['X'], ['old']]);
  } finally {
    hotApi.awaitOwnerProjectionPaint = original;
  }
});

test('each import releases exactly its own parsing progress handle on success or error', async () => {
  const { a, b } = makeFixture();
  const handles = [];
  const released = [];
  Shared.loadingOverlay = {
    beginTableImportProgress(grid, tabId) {
      const handle = { grid, tabId };
      handles.push(handle);
      return handle;
    },
    hide(handle) { released.push(handle); }
  };
  try {
    const first = start(a, 'a.csv');
    const second = start(b, 'b.csv');
    assert.deepEqual(handles.map(handle => handle.tabId), [a.tab.id, b.tab.id]);
    assert.equal(handles[0].grid, a.grid);
    assert.equal(handles[1].grid, b.grid);
    session.workspaceState.activeTabId = b.tab.id;
    failRead(second.file);
    assert.equal(await second.promise, null);
    assert.deepEqual(released, [handles[1]]);
    finishRead(first.file, 'X\n7');
    assert.ok(await first.promise);
    assert.deepEqual(released, [handles[1], handles[0]]);
  } finally {
    delete Shared.loadingOverlay;
  }
});


test('an older options dialog cannot supersede a newer accepted import', async () => {
  const { a } = makeFixture();
  let confirm;
  importer.setImportOptionsPrompt(() => new Promise(resolve => { confirm = resolve; }));
  try {
    const older = start(a, 'older-options.csv', { importOptionsConfirmed: false });
    assert.equal(typeof confirm, 'function');
    const newer = start(a, 'newer.csv');
    finishRead(newer.file, 'X\nnew');
    assert.ok(await newer.promise);
    confirm({ firstRowIsTitles: true });
    await Promise.resolve();
    // Complete the obsolete reader if the regression let it start.
    const olderReadStarted = reads.has(older.file);
    if (olderReadStarted) finishRead(older.file, 'X\nold');
    assert.equal(await older.promise, null);
    assert.equal(olderReadStarted, false);
    assert.deepEqual(a.tab.payload.data, [['X'], ['new']]);
    assert.equal(a.grid.loads, 1);
  } finally { importer.setImportOptionsPrompt(null); }
});

test('a replaced table cannot import after its options dialog resolves', async () => {
  const { a } = makeFixture();
  const pool = hotApi.__tabTablePools.box = { byTab: { [a.tab.id]: { instance: a.grid } } };
  let confirm;
  importer.setImportOptionsPrompt(() => new Promise(resolve => { confirm = resolve; }));
  try {
    const operation = start(a, 'disposed.csv', { importOptionsConfirmed: false });
    assert.equal(typeof confirm, 'function');
    hotApi.disposeTableForTab('box', a.tab.id);
    const replacement = { ...a.grid, __hotInstanceId: 'replacement-grid' };
    pool.byTab[a.tab.id] = { instance: replacement };
    confirm({ firstRowIsTitles: true });
    await Promise.resolve();
    const readStarted = reads.has(operation.file);
    if (readStarted) finishRead(operation.file, 'X\nobsolete');
    assert.equal(await operation.promise, null);
    assert.equal(readStarted, false);
    assert.equal(a.grid.loads, 0);
    assert.equal(replacement.loads, 0);
    assert.deepEqual(a.tab.payload.data, [['X'], ['old']]);
  } finally {
    importer.setImportOptionsPrompt(null);
    delete hotApi.__tabTablePools.box;
  }
});


test('programmatic input dispatch resolves its own owner import even when the input is reused', async () => {
  const { a, b } = makeFixture();
  const input = new EventTarget();
  input.dataset = {};
  let selected = a;
  input.addEventListener('change', () => {
    void importer.openFile(input, { hot: selected.grid, minRows:1, minCols:1,
      renameTab:false, importOptionsConfirmed:true });
  });
  const first = { name:'first.csv' };
  input.files = [first];
  const pending = importer.dispatchSelectedFile(input, a.tab.id);
  selected = b;
  session.workspaceState.activeTabId = b.tab.id;
  const second = { name:'second.csv' };
  input.files = [second];
  const latest = importer.dispatchSelectedFile(input, b.tab.id);
  finishRead(second, 'X\n99');
  assert.ok(await latest);
  finishRead(first, 'X\n11');
  assert.ok(await pending);
  assert.deepEqual(a.tab.payload.data, [['X'], ['11']]);
  assert.deepEqual(b.tab.payload.data, [['X'], ['99']]);
});

test('programmatic dispatch rejects a wrong owner or missing component handler', async () => {
  const { a, b } = makeFixture();
  const input = new EventTarget();
  input.dataset = {};
  input.files = [{ name:'wrong.csv' }];
  await assert.rejects(importer.dispatchSelectedFile(input, a.tab.id), /did not accept/);
  input.addEventListener('change', () => {
    void importer.openFile(input, { hot: b.grid }).catch(() => {});
  });
  await assert.rejects(importer.dispatchSelectedFile(input, a.tab.id), /no longer belongs/);
  assert.equal(reads.has(input.files[0]), false);
  assert.equal(a.grid.loads, 0);
  assert.equal(b.grid.loads, 0);
});
