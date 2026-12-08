'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('../libs/jszip.min.js');

global.window = global;
global.Shared = {};
global.JSZip = JSZip;
require('../js/shared/dataTransforms.js');
require('../js/shared/dataViewPersistence.js');
require('../js/shared/dataViews.js');
require('../js/shared/graphArchiveSchema.js');
require('../js/shared/graphArchive.js');

const create = (options = {}) => global.Shared.dataViews.createManager({
  componentKey: 'heatmap', initialData: [['Value'], [1]], ...options
});
const ordered = () => ({
  version: 4, activeViewId: 'view-4', sharedExclusions: { '1': true },
  views: [
    { id: 'view-4', kind: 'derived', title: 'Computed', sourceViewId: 'raw',
      revision: 5, sourceDatasetRevision: 2, data: [['Value'], [6]],
      transformSpec: { type: 'runtime', nested: { methods: ['one'] } },
      summary: { description: ['original'] }, transformOptions: { thresholds: [0.1] },
      filters: { visible: [true] }, shareExclusions: true },
    { id: 'raw', kind: 'raw', title: 'Raw', data: [['Value'], [2]], revision: 2,
      exclusions: { '1': true } }
  ]
});

test('restore uses explicitly identified Raw regardless of serialized record order', () => {
  const a = create();
  const original = ordered();
  assert.equal(a.deserialize(original, { silent: true, activate: false }), true);
  assert.deepEqual(a.getViews().map(view => view.id), ['raw', 'view-4']);
  assert.deepEqual(a.getView('raw').data, [['Value'], [2]]);
  assert.deepEqual(a.getView('view-4').data, [['Value'], [6]]);
  assert.equal(a.getView('view-4').sourceDataStale, false);
  assert.equal(a.getActiveViewId(), 'view-4');
  assert.deepEqual(a.getSharedExclusions(), { '1': true });
  assert.equal(original.views[0].kind, 'derived');
  a.destroy();
});

test('restoring a shuffled Raw without matrix uses the provided Raw fallback', () => {
  const a = create();
  const saved = ordered();
  delete saved.views[1].data;
  assert.equal(a.deserialize(saved, { fallbackData: [['Value'], [8]], silent: true }), true);
  assert.deepEqual(a.getView('raw').data, [['Value'], [8]]);
  assert.deepEqual(a.getView('view-4').data, [['Value'], [6]]);
  a.destroy();
});

test('legacy positional Raw still restores, and generated ids cannot collide with later explicit ids', () => {
  const a = create();
  const older = { version: 3, views: [
    { id: 'old-raw', data: [[1]] },
    { kind: 'derived', sourceViewId: 'raw', data: [[2]] },
    { id: 'view-3', kind: 'derived', sourceViewId: 'raw', data: [[3]] },
    { id: 'view-5', kind: 'derived', sourceViewId: 'raw', data: [[5]] }
  ] };
  assert.equal(a.deserialize(older, { silent: true }), true);
  assert.deepEqual(a.getViews().map(view => view.id), ['raw', 'view-4', 'view-3', 'view-5']);
  assert.equal(a.createDerivedView({ data: [[7]], sourceViewId: 'raw', activate: false }).id, 'view-6');
  a.destroy();
});

test('duplicate identity and invalid record rejection is atomic and owner-local', () => {
  const a = create();
  const b = create();
  a.deserialize(ordered(), { silent: true });
  b.deserialize(ordered(), { silent: true });
  const originalA = JSON.stringify(a.serialize({ includeData: true }));
  const originalB = JSON.stringify(b.serialize({ includeData: true }));
  const bads = [
    { version: 4, views: [{ kind: 'raw', data: [[1]] }, { id: 'raw', data: [[2]] }] },
    { version: 4, views: [{ id: 'raw', kind: 'raw', data: [[1]] },
      { id: 'same', data: [[2]] }, { id: 'same', data: [[3]] }] },
    { version: 4, views: [{ id: 'raw', kind: 'raw', data: [[1]] }, null] },
    { version: 4, views: [{ id: 'raw', kind: 'raw', data: [[1]] }, ['invalid']] }
  ];
  for(const bad of bads){
    assert.throws(() => a.deserialize(bad, { silent: true }), /data view/i);
    assert.equal(JSON.stringify(a.serialize({ includeData: true })), originalA);
    assert.equal(JSON.stringify(b.serialize({ includeData: true })), originalB);
  }
  a.destroy(); b.destroy();
});

test('restored transform metadata, summaries and source archive are not shared between owners', () => {
  const source = ordered();
  const a = create();
  const b = create();
  a.deserialize(source, { silent: true });
  b.deserialize(source, { silent: true });
  assert.throws(() => { a.getView('view-4').transformSpec.nested.methods[0] = 'mutated'; }, /read-only/);
  assert.throws(() => { a.getView('view-4').summary.description[0] = 'mutated'; }, /read-only/);
  assert.throws(() => { a.getView('view-4').transformOptions.thresholds[0] = 9; }, /read-only/);
  assert.throws(() => { a.getView('view-4').filters.visible[0] = false; }, /read-only/);
  assert.throws(() => { a.getView('raw').data[1][0] = 99; }, TypeError);
  assert.equal(b.getView('view-4').transformSpec.nested.methods[0], 'one');
  assert.equal(b.getView('view-4').summary.description[0], 'original');
  assert.equal(b.getView('view-4').transformOptions.thresholds[0], 0.1);
  assert.equal(b.getView('view-4').filters.visible[0], true);
  assert.equal(b.getView('raw').data[1][0], 2);
  assert.equal(source.views[0].transformSpec.nested.methods[0], 'one');
  assert.equal(source.views[0].summary.description[0], 'original');
  assert.equal(source.views[1].data[1][0], 2);
  a.destroy(); b.destroy();
});

test('view creation and metadata snapshots own their descriptors', () => {
  const emitted = [];
  const a = create({ onActiveViewChanged: view => emitted.push(view) });
  const spec = { type: 'analysis', label: { value: 'original' } };
  const summary = { notes: ['original'] };
  const view = a.createDerivedView({ sourceViewId: 'raw', data: [[2]],
    transformSpec: spec, summary, activate: false });
  spec.label.value = 'outside';
  summary.notes[0] = 'outside';
  assert.equal(view.transformSpec.label.value, 'original');
  assert.equal(view.summary.notes[0], 'original');
  const list = a.getViews();
  const saved = a.serialize({ includeData: false });
  list[1].transformSpec.label.value = 'getViews mutation';
  list[1].summary.notes[0] = 'getViews mutation';
  saved.views[1].transformSpec.label.value = 'serialize mutation';
  saved.views[1].summary.notes[0] = 'serialize mutation';
  a.activateView(view.id);
  assert.equal(emitted.at(-1),view);
  assert.throws(() => { emitted.at(-1).summary.notes[0] = 'callback mutation'; }, /read-only/);
  assert.equal(view.transformSpec.label.value, 'original');
  assert.equal(view.summary.notes[0], 'original');
  a.destroy();
});

test('Raw cannot stop owning the shared exclusion policy', () => {
  const a = create();
  assert.equal(a.updateSharedExclusions({ '1': true }), true);
  const before = JSON.stringify(a.serialize({ includeData: false }));
  assert.equal(a.setViewExclusionSharing('raw', false), false);
  assert.equal(JSON.stringify(a.serialize({ includeData: false })), before);
  a.destroy();
});

test('failure during dependency validation cannot partially commit owner state or emit changes', () => {
  const changes = [];
  const manager = create({ onViewsChanged: change => changes.push(change) });
  const before = JSON.stringify(manager.serialize());
  const beforeEvents = changes.length;
  const persistence = global.Shared.dataViewPersistence;
  const original = persistence.recomputeDependents;
  try{
    persistence.recomputeDependents = () => { throw Error('Invalid dependency graph'); };
    assert.throws(() => manager.deserialize(ordered(), { silent: true }), /Invalid dependency graph/);
  }finally{
    persistence.recomputeDependents = original;
  }
  assert.equal(JSON.stringify(manager.serialize()), before);
  assert.equal(changes.length, beforeEvents);
  manager.destroy();
});

test('a shuffled five-step dependency graph restores every valid parent and active owner', () => {
  const records = [
    { id: 'raw', kind: 'raw', data: [[3]], revision: 1 },
    ...Array.from({ length: 5 }, (_, index) => ({
      id: `chain-${index + 1}`, kind: 'derived',
      sourceViewId: index ? `chain-${index}` : 'raw',
      data: [[index + 4]], revision: 1, sourceDatasetRevision: 1,
      transformSpec: { type: 'external' }
    }))
  ];
  for(let seed = 1; seed <= 120; seed += 1){
    // Seeded Fisher-Yates: exercise explicit Raw at all positions, including
    // after its dependents, without introducing nondeterministic CI failures.
    const shuffled = records.slice();
    let state = seed;
    for(let i = shuffled.length - 1; i > 0; i -= 1){
      state = (state * 1664525 + 1013904223) >>> 0;
      const j = state % (i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const manager = create();
    assert.equal(manager.deserialize({ version: 4, activeViewId: 'chain-5', views: shuffled },
      { silent: true }), true);
    assert.equal(manager.getActiveViewId(), 'chain-5');
    assert.deepEqual(manager.getViews().map(view => view.id), [
      'raw', ...shuffled.filter(view => view.id !== 'raw').map(view => view.id)
    ]);
    for(let n = 1; n <= 5; n += 1){
      const view = manager.getView(`chain-${n}`);
      assert.equal(view.sourceDataStale, false);
      assert.equal(view.data[0][0], n + 3);
    }
    manager.destroy();
  }
});

test('a full .graph archive keeps a shuffled saved Raw source and its derived view reopenable', async () => {
  const saved = ordered();
  const blob = await global.Shared.graphArchive.buildArchiveBlob({
    useWorker: false, payloadMode: 'full', scope: 'tab',
    tabs: [{ title: 'Owner', type: 'heatmap', payload: {
      type: 'heatmap', data: saved.views[1].data, dataViews: saved
    } }]
  });
  const reopened = await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer(), {
    fileName: 'owner.graph'
  });
  const owner = create();
  const payload = reopened.session.tabs[0].payload;
  assert.equal(owner.deserialize(payload.dataViews, {
    fallbackData: payload.data, silent: true
  }), true);
  assert.equal(owner.getView('raw').data[1][0], 2);
  assert.equal(owner.getView('view-4').data[1][0], 6);
  owner.destroy();
});

test('DataView notifications distinguish source synchronization from user commands', () => {
  const events = [];
  const table = {};
  const oldHot = Shared.hot;
  Shared.hot = { markOwnedDataViewsMutation(ownerTable, manager, reason) {
    assert.equal(ownerTable, table);
    events.push({ reason, snapshot: manager.serialize({ includeData:true }) });
  } };
  const manager = create({ownerTable:table});
  try {
    assert.equal(events.length,0);
    assert.equal(manager.updateActiveExclusions({rows:[],cols:[],cells:[]}),true);
    assert.equal(manager.updateActiveData([[10]]),true);
    assert.equal(events.length,0);
    assert.equal(manager.updateActiveData([[11]],{userMutation:true}),true);
    assert.equal(events.length,1);
    assert.equal(events[0].reason,'source-recomputed');
    const view=manager.createDerivedView({data:[[22]],transformSpec:{type:'external'},activate:false});
    assert.equal(events.length,2);
    assert.equal(events[1].reason,'create-derived');
    manager.activateView(view.id,{reason:'tab-click'});
    assert.equal(events.length,3);
    assert.equal(events[2].snapshot.activeViewId,view.id);
    manager.activateView(view.id,{reason:'tab-click'});
    assert.equal(events.length,3);
    manager.removeView(view.id,{reason:'tab-close'});
    assert.equal(events.length,4);
    assert.equal(events[3].reason,'tab-close');
    assert.equal(events[3].snapshot.activeViewId,'raw');
  } finally {
    manager.destroy();
    Shared.hot=oldHot;
  }
});
