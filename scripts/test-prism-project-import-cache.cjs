'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Blob } = require('node:buffer');
const { test } = require('node:test');

// Real native Prism archives: this exercises the production import entrypoint
// without component DOM or saveback machinery.
const root = path.resolve(__dirname, '..');
global.window = global;
global.JSZip = require(path.join(root, 'libs/jszip.min.js'));
global.pako = require(path.join(root, 'libs/pako.min.js'));
global.FileReader = class FileReader {
  readAsArrayBuffer(file) {
    file.arrayBuffer().then(
      buffer => this.onload({ target: { result: buffer } }),
      error => this.onerror(error)
    );
  }
};
global.alert = () => {};
require(path.join(root, 'js/shared/tableImport.js'));

const originalLoadAsync = global.JSZip.loadAsync;
let zipLoads = 0;
global.JSZip.loadAsync = function countedLoad(...args) {
  zipLoads += 1;
  return originalLoadAsync.apply(this, args);
};

function fixture(relative) {
  const bytes = fs.readFileSync(path.join(root, '__tests__/fixtures/prism-binary', relative));
  const file = new Blob([bytes], { type: 'application/octet-stream' });
  Object.defineProperty(file, 'name', { value: path.basename(relative) });
  return file;
}

async function importProject(file, overrides = {}) {
  const failures = [];
  const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
    inspectPrismOnly: true,
    suppressPrismBatch: true,
    renameTab: false,
    onRows: rows => ({ importedRows: rows }),
    onError: error => failures.push(error?.message || String(error)),
    ...overrides
  });
  assert.deepEqual(failures, [], `Unexpected Prism import failure in ${file.name}`);
  return result;
}

test('one immutable File is decoded once for inspection and all of its graph selections', async () => {
  const file = fixture('v10/controlled/testfile-multigraph.prism');
  const initialLoads = zipLoads;
  const inspection = await importProject(file);
  const views = inspection.prismImportViews.filter(view => view?.prismMeta?.supported !== false);
  assert.equal(views.length, 6);
  const summaries = [];
  for (const view of views) {
    const imported = await importProject(file, {
      inspectPrismOnly: false,
      prismTableId: view.tableId,
      prismGraphId: view.graphId,
      prismTableOnly: !view.graphId
    });
    assert.equal(imported.prismGraphId, view.graphId);
    assert.ok(imported.importedRows.length);
    summaries.push(imported);
  }
  assert.equal(zipLoads - initialLoads, 1);
  // A per-tab result may be changed by its owner without modifying any other
  // owner or the project-wide cached inventory.
  const first = summaries[0];
  first.prismProjectNotes.push({ kind: 'test-owner-0' });
  first.prismNativeGraphInventory[0].title = 'modified by first owner';
  first.prismNativeAnalysisDescriptors.push({ analysisId: 'modified by first owner' });
  const second = summaries[1];
  assert.ok(!second.prismProjectNotes.some(note => note.kind === 'test-owner-0'));
  assert.notEqual(second.prismNativeGraphInventory[0].title, 'modified by first owner');
  assert.ok(!second.prismNativeAnalysisDescriptors.some(item => item.analysisId === 'modified by first owner'));
  const again = await importProject(file);
  assert.ok(!again.prismProjectNotes.some(note => note.kind === 'test-owner-0'));
  assert.notEqual(again.prismNativeGraphInventory[0].title, 'modified by first owner');
  assert.equal(zipLoads - initialLoads, 1);
});

test('concurrent inspections of the same File share decoding but not result objects', async () => {
  const file = fixture('v10/matched-pzfx/testnew.prism');
  const start = zipLoads;
  const [left, right] = await Promise.all([importProject(file), importProject(file)]);
  assert.equal(zipLoads - start, 1);
  assert.notStrictEqual(left, right);
  assert.notStrictEqual(left.prismNativeGraphInventory, right.prismNativeGraphInventory);
  assert.notStrictEqual(left.prismProjectNotes, right.prismProjectNotes);
  assert.deepEqual(left.prismImportViews, right.prismImportViews);
});

test('File identity, not filename, defines cache identity', async () => {
  const left = fixture('v10/matched-pzfx/testnew.prism');
  const right = fixture('v10/matched-pzfx/testnew.prism');
  const start = zipLoads;
  await importProject(left);
  await importProject(right);
  assert.equal(zipLoads - start, 2);
});

test('failed decoding cannot poison a File cache entry', async () => {
  const file = new Blob([Buffer.from('not a Prism archive')]);
  Object.defineProperty(file, 'name', { value: 'invalid.prism' });
  const start = zipLoads;
  for (let attempt = 0; attempt < 2; attempt++) {
    const errors = [];
    const result = await global.Shared.tableImport.openFile({ files: [file], dataset: {} }, {
      inspectPrismOnly: true,
      onError: error => errors.push(error?.message || String(error))
    });
    assert.equal(result, null);
    assert.ok(errors.length);
  }
  assert.equal(zipLoads - start, 2);
});
