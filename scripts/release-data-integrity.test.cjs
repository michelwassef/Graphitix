'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
global.Shared = {};
const persistence = require('../js/shared/dataViewPersistence.js');
require('../js/shared/dataTransforms.js');
require('../js/shared/dataViews.js');
const dataViews = global.Shared.dataViews;
const linked = require('../js/shared/linkedDatasets.js');

const opts = { reuseCurrent: true, preserveMaterialized: true };
const raw = () => ({ id: 'raw', kind: 'raw', revision: 4, data: [[12]] });
const derived = (id, sourceViewId, extra = {}) => ({
  id, kind: 'derived', sourceViewId, revision: 3,
  sourceDatasetRevision: 4, sourceDataStale: false,
  replayable: false, transformSpec: { type: 'external-analysis' },
  data: [[99]], ...extra
});

test('missing source invalidates orphan and descendant on reopen without discarding saved matrices', () => {
  const records = [raw(), derived('orphan', 'removed'), derived('descendant', 'orphan', {
    sourceDatasetRevision: 3, data: [[199]]
  })];
  const before = structuredClone(records);
  const result = persistence.recomputeDependents(records, 'raw', opts);
  assert.deepEqual(new Set(result.unavailable), new Set(['orphan', 'descendant']));
  assert.deepEqual(result.views.map(view => view.data), before.map(view => view.data));
  assert.equal(result.views[1].sourceDataStale, true);
  assert.equal(result.views[2].sourceDataStale, true);
  assert.deepEqual(records, before, 'never mutate the original owner records');
  const manager = dataViews.createManager({ componentKey: 'heatmap', initialData: [] });
  assert.equal(manager.deserialize({ version: 4, activeViewId: 'descendant', views: records }, {
    silent: true, activate: false
  }), true);
  assert.equal(manager.getActiveViewId(), 'raw');
  assert.equal(manager.activateView('orphan'), null);
  assert.deepEqual(manager.getView('descendant').data, [[199]]);
  manager.destroy();
});

test('cycles fail closed without aborting restoration or contaminating unrelated owner views', () => {
  const records = [raw(), derived('a', 'b'), derived('b', 'a'),
    derived('downstream', 'a'), derived('good', 'raw')];
  const result = persistence.recomputeDependents(records, 'raw', opts);
  assert.deepEqual(new Set(result.unavailable), new Set(['a', 'b', 'downstream']));
  assert.equal(result.views[4].sourceDataStale, false);
  const manager = dataViews.createManager({ componentKey: 'line', initialData: [] });
  assert.equal(manager.deserialize({ version: 4, activeViewId: 'b', views: records }, {
    silent: true, activate: false
  }), true);
  assert.equal(manager.getActiveViewId(), 'raw');
  assert.equal(manager.getView('good').sourceDataStale, false);
  manager.destroy();
});

test('legacy archives with positional or kindless Raw records keep valid results accessible', () => {
  const records = [{ id: 'old-base', revision: 2, data: [[5]] }, derived('analysis', 'raw', {
    sourceDatasetRevision: 2, data: [[10]]
  })];
  const result = persistence.recomputeDependents(records, 'raw', opts);
  assert.deepEqual(result.unavailable, []);
  assert.equal(result.views[0].sourceDataStale, undefined);
  assert.equal(result.views[1].sourceDataStale, false);
});

test('an invalid branch must not alter a separate manager or an independent valid branch', () => {
  const one = dataViews.createManager({ componentKey: 'box', initialData: [[7]] });
  const two = dataViews.createManager({ componentKey: 'box', initialData: [[8]] });
  one.deserialize({ version: 4, activeViewId: 'orphan', views: [raw(), derived('orphan', 'missing')] }, {
    silent: true, activate: false
  });
  const valid = two.publishComputedView({ sourceViewId: 'raw', expectedSourceRevision: two.getView('raw').revision, computationKey: 'box:stats',
    transformSpec: { type: 'custom-analysis', runtimeOnly: true }, data: [[42]], activate: false });
  assert.ok(valid);
  assert.equal(two.getView(valid.id).sourceDataStale, false);
  assert.deepEqual(two.getView(valid.id).data, [[42]]);
  one.destroy();
  two.destroy();
});

function linkedFixture() {
  const matrix = [['Gene', 'Value'], ['A', 1], ['B', 2]];
  const a = { id: 'a', type: 'box', payload: { data: matrix }, isWelcome: false };
  const b = { id: 'b', type: 'heatmap', payload: { data: matrix.map(row => row.slice()) }, isWelcome: false };
  const state = { tabs: [a, b] };
  const store = linked.createStore(state);
  store.makeLink(a, b);
  return { a, b, store, state, matrix };
}

test('conflicting source row IDs are rejected atomically even if matrices match', () => {
  const { a, b, store, state } = linkedFixture();
  const before = store.captureState();
  a.linkedSourceRows = { ids: [0, 5, 6], nextId: 9 };
  b.linkedSourceRows = { ids: [0, 6, 5], nextId: 9 };
  assert.throws(() => store.validateTabs(state.tabs), /conflicting source row identities/);
  assert.throws(() => store.rebuildFromTabs(), /conflicting source row identities/);
  assert.deepEqual(store.captureState(), before, 'failed hydration must not change the live dataset');
});

test('conflicting next-row counters are rejected to prevent reusing observation identities', () => {
  const { a, b, store } = linkedFixture();
  a.linkedSourceRows = { ids: [0, 3, 8], nextId: 12 };
  b.linkedSourceRows = { ids: [0, 3, 8], nextId: 11 };
  assert.throws(() => store.rebuildFromTabs(), /conflicting source row identities/);
});

test('authoritative row metadata on a later linked tab survives hydration when the first omits it', () => {
  const { b, store, a } = linkedFixture();
  b.linkedSourceRows = { ids: [0, 15, 20], nextId: 30 };
  store.rebuildFromTabs();
  assert.deepEqual(store.get(a.datasetId).rowIds, [0, 15, 20]);
  assert.equal(store.get(a.datasetId).nextRowId, 30);
  assert.equal(a.linkedSourceRows, undefined);
  assert.equal(b.linkedSourceRows, undefined);
});

test('mixed full/partial metadata and identical explicit identities are accepted', () => {
  const { a, b, store } = linkedFixture();
  a.linkedSourceRows = { ids: [0, 5, 8] };
  b.linkedSourceRows = { ids: [0, 5, 8], nextId: 12 };
  store.rebuildFromTabs();
  assert.deepEqual(store.get(a.datasetId).rowIds, [0, 5, 8]);
  assert.equal(store.get(a.datasetId).nextRowId, 12);
});

test('malformed or out-of-range row metadata is rejected before publishing any new source', () => {
  const { a, b, store } = linkedFixture();
  a.linkedSourceRows = { ids: [0, 1, 1], nextId: 4 };
  assert.throws(() => store.rebuildFromTabs(), /Invalid source row identities/);
  a.linkedSourceRows = { ids: [0, 1, 2], nextId: 2 };
  assert.throws(() => store.rebuildFromTabs(), /Invalid source row sequence/);
  a.linkedSourceRows = { ids: '0,1,2' };
  assert.throws(() => store.rebuildFromTabs(), /Invalid linked source row identities/);
  assert.equal(store.datasetCount(), 1);
  assert.equal(store.get(b.datasetId).rowIds.length, 3);
});

test('the .graph writer retains identities supplied by a later member of a linked group', async () => {
  global.JSZip = require('../libs/jszip.min.js');
  require('../js/shared/graphArchiveSchema.js');
  require('../js/shared/graphArchive.js');
  const { a, b, store, matrix } = linkedFixture();
  b.linkedSourceRows = { ids: [0, 10, 20], nextId: 25 };
  // Saved linked views include the canonical shared source snapshot, not only
  // the currently displayed matrix in a source projection.
  a.linkedSourceData = matrix;
  b.linkedSourceData = matrix.map(row => row.slice());
  const blob = await global.Shared.graphArchive.buildArchiveBlob({
    tabs: [a, b], activeIndex: 1, scope: 'workspace', useWorker: false
  });
  const zipped = await global.JSZip.loadAsync(await blob.arrayBuffer());
  const manifest = JSON.parse(await zipped.file('manifest.json').async('string'));
  assert.deepEqual(manifest.datasets[0].rows, { ids: [0, 10, 20], nextId: 25 });
  const restored = await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer());
  assert.deepEqual(restored.session.tabs[0].linkedSourceRows, { ids: [0, 10, 20], nextId: 25 });
  assert.deepEqual(restored.session.tabs[1].linkedSourceRows, { ids: [0, 10, 20], nextId: 25 });
  assert.equal(store.datasetCount(), 1);
});

test('the .graph writer rejects contradictory explicit identities instead of choosing the first tab', async () => {
  global.JSZip = require('../libs/jszip.min.js');
  require('../js/shared/graphArchiveSchema.js');
  require('../js/shared/graphArchive.js');
  const { a, b, matrix } = linkedFixture();
  a.linkedSourceData = matrix;
  b.linkedSourceData = matrix.map(row => row.slice());
  a.linkedSourceRows = { ids: [0, 1, 2], nextId: 3 };
  b.linkedSourceRows = { ids: [0, 2, 1], nextId: 3 };
  await assert.rejects(global.Shared.graphArchive.buildArchiveBlob({
    tabs: [a, b], activeIndex: 1, scope: 'workspace', useWorker: false
  }), /conflicting source row identities/);
});
