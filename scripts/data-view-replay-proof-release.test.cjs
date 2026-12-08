'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const JSZip = require('../libs/jszip.min.js');
global.window = global;
global.Shared = {};
global.JSZip = JSZip;
require('../js/shared/dataTransforms.js');
const persistence = require('../js/shared/dataViewPersistence.js');
require('../js/shared/dataViews.js');
require('../js/shared/graphArchiveSchema.js');
require('../js/shared/graphArchive.js');

const owner = data => global.Shared.dataViews.createManager({ componentKey: 'heatmap', initialData: data });
const makeArchive = async dataViews => {
  const blob = await global.Shared.graphArchive.buildArchiveBlob({ useWorker: false,
    payloadMode: 'lite', scope: 'tab', tabs: [{ title: 'Results', type: 'heatmap',
      payload: { type: 'heatmap', data: dataViews.views[0].data, dataViews } }] });
  const buffer = await blob.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
  const payload = JSON.parse(await zip.file(manifest.tabs[0].files.payload).async('string'));
  const restored = await global.Shared.graphArchive.parseArchiveBuffer(buffer, { fileName: 'results.graph' });
  return { payload, restored: restored.session.tabs[0].payload };
};

test('unproved replay flags cannot discard authoritatively materialized data', async () => {
  const m = owner([[10]]);
  const derived = m.createDerivedView({ sourceViewId: 'raw', data: [[999]],
    transformSpec: { type: 'add', value: 1 }, transformOptions: {}, replayable: true, activate: false });
  const saved = m.serialize({ includeData: true });
  assert.equal(saved.views[1].replayProof, null);
  assert.deepEqual(persistence.prepareDataViewsForLiteArchive(saved).views[1].data, [[999]]);
  const archive = await makeArchive(saved);
  assert.deepEqual(archive.payload.dataViews.views[1].data, [[999]]);
  const reopened = owner([]);
  assert.equal(reopened.deserialize(archive.restored.dataViews, { silent: true }), true);
  assert.deepEqual(reopened.getView(derived.id).data, [[999]]);
  assert.equal(reopened.getView(derived.id).sourceDataStale, false);
  m.destroy(); reopened.destroy();
});

test('actual generic transform and pipeline are provably compacted and replayed', async () => {
  const m = owner([['Value'], [10], [20]]);
  const a = m.applyTransform({ type: 'add', value: 2 }, {
    sourceViewId: 'raw', transformOptions: { headerRows: 1, startCol: 0 }, activate: false
  });
  const b = m.applyPipeline([{ type: 'scale', factor: 2 }, { type: 'subtract', value: 4 }], {
    sourceViewId: a.view.id, transformOptions: { headerRows: 1, startCol: 0 }, activate: false
  });
  assert.equal(a.ok && b.ok, true);
  const saved = m.serialize({ includeData: true });
  assert.equal(persistence.verifyReplayProof(saved.views[0].data, saved.views[1]), true);
  assert.equal(persistence.verifyReplayProof(saved.views[1].data, saved.views[2]), true);
  const lite = persistence.prepareDataViewsForLiteArchive(saved);
  assert.equal(Object.hasOwn(lite.views[1], 'data'), false);
  assert.equal(Object.hasOwn(lite.views[2], 'data'), false);
  const archive = await makeArchive(saved);
  assert.equal(Object.hasOwn(archive.payload.dataViews.views[1], 'data'), false);
  const reopened = owner([]);
  assert.equal(reopened.deserialize(archive.restored.dataViews, { silent: true }), true);
  const result = reopened.getView(b.view.id);
  assert.equal(result.sourceDataStale, false);
  assert.deepEqual(result.data, b.view.data);
  assert.equal(reopened.getView(a.view.id).sourceDataStale, false);
  m.destroy(); reopened.destroy();
});

test('a tampered output, recipe or source retains data instead of trusting stale proof', () => {
  const m = owner([[2]]);
  const a = m.applyTransform({ type: 'add', value: 2 }, { transformOptions: {}, activate: false });
  const saved = m.serialize({ includeData: true });
  const mutations = [
    value => { value.views[1].data[0][0] = 98; },
    value => { value.views[1].transformSpec.value = 17; },
    value => { value.views[0].data[0][0] = 40; },
    value => { value.views[1].transformOptions.headerRows = 1; }
  ];
  for(const mutate of mutations){
    const altered = structuredClone(saved);
    mutate(altered);
    assert.ok(Object.hasOwn(persistence.prepareDataViewsForLiteArchive(altered).views[1], 'data'));
  }
  assert.ok(a.view);
  m.destroy();
});

test('missing derived data is never confused with a valid empty cached matrix', () => {
  const m = owner([[4]]);
  const a = m.applyTransform({ type: 'add', value: 1 }, { transformOptions: {}, activate: false });
  const saved = m.serialize({ includeData: true });
  const lite = persistence.prepareDataViewsForLiteArchive(saved);
  assert.equal(Object.hasOwn(lite.views[1], 'data'), false);
  const reopened = owner([]);
  reopened.deserialize({ ...lite, views: lite.views.map((v, i) => i === 0 ? { ...v, data: [[4]] } : v) }, { silent: true });
  assert.deepEqual(reopened.getView(a.view.id).data, [[5]]);
  assert.equal(reopened.getView(a.view.id).sourceDataStale, false);
  assert.ok(Object.hasOwn(persistence.prepareDataViewsForLiteArchive(reopened.serialize()).views[1], 'data') === false);
  m.destroy(); reopened.destroy();
});

test('a signed cache with mismatched source content is recomputed despite matching revisions', () => {
  const m = owner([[3]]);
  const result = m.applyTransform({ type: 'add', value: 5 }, { transformOptions: {}, activate: false });
  const original = m.serialize({ includeData: true });
  assert.equal(original.views[0].revision, 0);
  assert.equal(original.views[1].sourceDatasetRevision, 0);
  // Simulate a structurally valid archive modified outside the revisioned API.
  original.views[0].data[0][0] = 20;
  const reopened = owner([]);
  assert.equal(reopened.deserialize(original, { silent: true }), true);
  assert.deepEqual(reopened.getView(result.view.id).data, [[25]]);
  assert.equal(reopened.getView(result.view.id).sourceDataStale, false);
  assert.equal(persistence.verifyReplayProof(
    reopened.getView('raw').data, reopened.serialize({ includeData: true }).views[1]), true);
  m.destroy(); reopened.destroy();
});

test('empty computed matrices and missing computed matrices are distinct states', () => {
  const m = owner([]);
  const validEmpty = m.applyTransform({ type: 'add', value: 1 }, { transformOptions: {}, activate: false });
  assert.equal(validEmpty.ok, true);
  const saved = m.serialize({ includeData: true });
  assert.deepEqual(saved.views[1].data, []);
  const restored = owner([]);
  restored.deserialize(saved, { silent: true });
  assert.deepEqual(restored.getView(validEmpty.view.id).data, []);
  assert.equal(restored.getView(validEmpty.view.id).sourceDataStale, false);
  m.destroy(); restored.destroy();
});

test('typed scalar data, including NaN, negative zero, null and undefined, round-trips through proof-backed lite archives', async () => {
  const data = [['value', 'note'], [NaN, null], [-0, undefined], [Infinity, 'Inf text'],
    [-Infinity, false], [12.5, true]];
  const m = owner(data);
  const result = m.applyTransform({ type: 'add', value: 1 }, {
    transformOptions: { headerRows: 1, startCol: 0, endCol: 0 }, activate: false
  });
  assert.equal(result.ok, true);
  const saved = m.serialize({ includeData: true });
  assert.equal(persistence.verifyReplayProof(saved.views[0].data, saved.views[1]), true);
  const archive = await makeArchive(saved);
  assert.equal(Object.hasOwn(archive.payload.dataViews.views[1], 'data'), false);
  const reopened = owner([]);
  assert.equal(reopened.deserialize(archive.restored.dataViews, { silent: true }), true);
  assert.deepEqual(reopened.getView('raw').data, data);
  assert.deepEqual(reopened.getView(result.view.id).data, result.view.data);
  m.destroy(); reopened.destroy();
});

test('an authorized source edit refreshes the replay proof and keeps the owner independent', () => {
  const a = owner([[1], [2]]);
  const b = owner([[10], [20]]);
  const aResult = a.applyTransform({ type: 'scale', factor: 3 }, { activate: false, transformOptions: {} });
  const bResult = b.applyTransform({ type: 'scale', factor: 3 }, { activate: false, transformOptions: {} });
  const oldProof = a.serialize().views[1].replayProof.source;
  assert.equal(a.updateViewData('raw', [[5], [6]]), true);
  const saved = a.serialize();
  assert.notEqual(saved.views[1].replayProof.source, oldProof);
  assert.equal(persistence.verifyReplayProof(saved.views[0].data, saved.views[1]), true);
  assert.equal(Object.hasOwn(persistence.prepareDataViewsForLiteArchive(saved).views[1], 'data'), false);
  assert.deepEqual(a.getView(aResult.view.id).data, [[15], [18]]);
  assert.deepEqual(b.getView(bResult.view.id).data, [[30], [60]]);
  a.destroy(); b.destroy();
});

test('no proof, missing matrix and unknown recipe fail closed while unrelated owners survive', () => {
  const a = owner([[4]]);
  const b = owner([[8]]);
  a.deserialize({ version: 4, activeViewId: 'broken', views: [
    { id: 'raw', kind: 'raw', revision: 0, data: [[4]] },
    { id: 'broken', kind: 'derived', sourceViewId: 'raw', sourceDatasetRevision: 0,
      replayable: true, transformSpec: { type: 'missing-engine' }, transformOptions: {} }
  ] }, { silent: true });
  assert.equal(a.getView('broken').sourceDataStale, true);
  assert.equal(a.getActiveViewId(), 'raw');
  assert.equal(b.getView('raw').data[0][0], 8);
  a.destroy(); b.destroy();
});

// Run the actual archive worker; do not replace its compaction logic with a
// test double. The ZIP container only captures the files it would write.
test('archive worker and main-thread writer enforce the same replay proof contract', async () => {
  class CapturingZip {
    constructor(){ this.files = Object.create(null); }
    file(name, value){ this.files[name] = value; return this; }
    async generateAsync(){ CapturingZip.latest = this.files; return new ArrayBuffer(2); }
  }
  const workerPath = path.resolve(__dirname, '../js/workers/graphArchive.worker.js');
  const workerDirectory = path.dirname(workerPath);
  const messages = [];
  let context;
  const self = {
    JSZip: CapturingZip,
    crypto: webcrypto,
    postMessage: message => messages.push(message),
    importScripts: location => {
      const filePath = path.resolve(workerDirectory, location);
      vm.runInContext(fs.readFileSync(filePath, 'utf8'), context, { filename: filePath });
    }
  };
  context = vm.createContext({ self, console, Object, String, Number, Array, ArrayBuffer,
    Date, JSON, RegExp, Math, Set, Map, WeakSet, WeakMap, DataView });
  vm.runInContext(fs.readFileSync(workerPath, 'utf8'), context, { filename: workerPath });
  const m = owner([[7]]);
  const trusted = m.applyTransform({ type: 'add', value: 2 }, { transformOptions: {}, activate: false });
  m.createDerivedView({ sourceViewId: 'raw', data: [[111]], replayable: true,
    transformSpec: { type: 'add', value: 1 }, transformOptions: {}, activate: false });
  assert.equal(trusted.ok, true);
  const saved = m.serialize({ includeData: true });
  const tabs = [{ title: 'Replay', type: 'heatmap',
    payload: { type: 'heatmap', data: saved.views[0].data, dataViews: saved } }];
  const input = { tabs, scope: 'tab', payloadMode: 'lite', activeIndex: 0, fileName: 'proof.graph' };
  await self.onmessage({ data: { id: 'replay', action: 'build-archive', payload: input } });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].ok, true, messages[0].error);
  const main = await global.Shared.graphArchive.buildArchiveBlob({ ...input, useWorker: false });
  const mainZip = await JSZip.loadAsync(await main.arrayBuffer());
  const workerManifest = JSON.parse(CapturingZip.latest['manifest.json']);
  const mainManifest = JSON.parse(await mainZip.file('manifest.json').async('string'));
  const fromWorker = JSON.parse(CapturingZip.latest[workerManifest.tabs[0].files.payload]);
  const fromMain = JSON.parse(await mainZip.file(mainManifest.tabs[0].files.payload).async('string'));
  assert.deepEqual(fromWorker.dataViews, fromMain.dataViews);
  assert.equal(Object.hasOwn(fromWorker.dataViews.views[1], 'data'), false);
  assert.deepEqual(fromWorker.dataViews.views[2].data, [[111]]);
  m.destroy();
});
