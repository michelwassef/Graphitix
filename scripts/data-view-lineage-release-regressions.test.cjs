'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('../libs/jszip.min.js');
global.window = global;
global.Shared = {};
global.JSZip = JSZip;
const persistence = require('../js/shared/dataViewPersistence.js');
require('../js/shared/dataTransforms.js');
require('../js/shared/dataViews.js');
require('../js/shared/graphArchiveSchema.js');
require('../js/shared/graphArchive.js');

const matrix = values => values.map(value => [value]);
function corruptedLineage(){
  return { version: 4, activeViewId: 'child', views: [
    { id: 'raw', kind: 'raw', revision: 6, data: matrix([5]) },
    { id: 'analysis', kind: 'derived', sourceViewId: 'raw', revision: 4,
      sourceDatasetRevision: 5, sourceDataStale: true, replayable: false,
      transformSpec: { type: 'third-party-analysis' }, data: matrix([10]) },
    { id: 'child', kind: 'derived', sourceViewId: 'analysis', revision: 2,
      sourceDatasetRevision: 4, sourceDataStale: false, replayable: true,
      transformSpec: { type: 'add', value: 3 }, transformOptions: { headerRows: 0, startCol: 0 },
      data: matrix([13]) }
  ] };
}

test('lite archive retains results whose upstream source is stale or mismatched', () => {
  const archive = corruptedLineage();
  const lite = persistence.prepareDataViewsForLiteArchive(archive);
  assert.deepEqual(lite.views[1].data, matrix([10]));
  assert.deepEqual(lite.views[2].data, matrix([13]));
  assert.deepEqual(archive.views[2].data, matrix([13]));
  const misleading = corruptedLineage();
  misleading.views[1].sourceDataStale = false; // Revision 5 versus Raw revision 6
  assert.deepEqual(persistence.prepareDataViewsForLiteArchive(misleading).views[2].data, matrix([13]));
});

test('unproved replayable descendants retain data without impacting another owner', () => {
  const one = { version: 4, views: [
    { id: 'raw', kind: 'raw', revision: 1, data: matrix([4]) },
    { id: 'view-2', kind: 'derived', sourceViewId: 'raw', revision: 2,
      sourceDatasetRevision: 1, sourceDataStale: false, replayable: true,
      transformSpec: { type: 'add', value: 2 }, transformOptions: {}, data: matrix([6]) }
  ] };
  const another = corruptedLineage();
  assert.deepEqual(persistence.prepareDataViewsForLiteArchive(one).views[1].data, matrix([6]));
  assert.deepEqual(persistence.prepareDataViewsForLiteArchive(another).views[2].data, matrix([13]));
});

test('actual .graph lite archive round-trip preserves matrices from stale lineages', async () => {
  const record = corruptedLineage();
  const blob = await global.Shared.graphArchive.buildArchiveBlob({
    useWorker: false, payloadMode: 'lite', scope: 'tab',
    tabs: [{ title: 'Source', type: 'heatmap', payload: { type: 'heatmap', data: matrix([5]), dataViews: record } }]
  });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
  const stored = JSON.parse(await zip.file(manifest.tabs[0].files.payload).async('string'));
  assert.deepEqual(stored.dataViews.views[2].data, matrix([13]));
  const reopened = await global.Shared.graphArchive.parseArchiveBuffer(await blob.arrayBuffer(), { fileName: 'stale.graph' });
  const dataViews = reopened.session.tabs[0].payload.dataViews;
  assert.deepEqual(dataViews.views.find(view => view.id === 'child').data, matrix([13]));
  assert.equal(dataViews.views.find(view => view.id === 'child').sourceDataStale, true);
});

test('cannot publish a new derived view from an orphan or stale ancestor', () => {
  const manager = global.Shared.dataViews.createManager({ componentKey: 'heatmap', initialData: matrix([5]) });
  assert.equal(manager.createDerivedView({ sourceViewId: 'missing', data: matrix([1]), activate: false }), null);
  manager.deserialize(corruptedLineage(), { silent: true, activate: false });
  const count = manager.getViewCount();
  assert.equal(manager.createDerivedView({ sourceViewId: 'child', data: matrix([99]), activate: false }), null);
  assert.equal(manager.publishComputedView({ sourceViewId: 'child', expectedSourceRevision: manager.getView('child').revision, data: matrix([99]),
    computationKey: 'new', transformSpec: { type: 'runtime' } }), null);
  assert.equal(manager.applyTransform({ type: 'add', value: 1 }, { sourceViewId: 'child' }).ok, false);
  assert.equal(manager.applyPipeline([{ type: 'add', value: 1 }], { sourceViewId: 'child' }).ok, false);
  assert.equal(manager.getViewCount(), count);
  manager.destroy();
});

test('changing exclusion ownership advances parent revision and recomputes replayable descendants', () => {
  const manager = global.Shared.dataViews.createManager({ componentKey: 'line', initialData: matrix([4]) });
  const parent = manager.createDerivedView({ data: matrix([6]), sourceViewId: 'raw', activate: false });
  const child = manager.createDerivedView({ data: matrix([8]), sourceViewId: parent.id,
    transformSpec: { type: 'add', value: 2 }, transformOptions: {}, replayable: true, activate: false });
  const revision = parent.revision;
  const childRevision = child.revision;
  assert.equal(manager.setViewExclusionSharing(parent.id, false, { exclusions: { '0': true } }), true);
  assert.equal(parent.revision, revision + 1);
  assert.equal(child.revision, childRevision + 1);
  assert.deepEqual(child.data, matrix([8]));
  assert.equal(child.sourceDatasetRevision, parent.revision);
  const stableRevision = parent.revision;
  manager.setViewExclusionSharing(parent.id, false, { exclusions: { '0': true } });
  assert.equal(parent.revision, stableRevision);
  manager.destroy();
});

test('changing exclusion ownership invalidates materialized descendants without touching another owner', () => {
  const a = global.Shared.dataViews.createManager({ componentKey: 'hist', initialData: matrix([4]) });
  const b = global.Shared.dataViews.createManager({ componentKey: 'hist', initialData: matrix([4]) });
  const build = manager => {
    const parent = manager.createDerivedView({ data: matrix([6]), activate: false });
    const child = manager.createDerivedView({ data: matrix([7]), sourceViewId: parent.id, activate: false });
    return { parent, child };
  };
  const aViews = build(a);
  const bViews = build(b);
  a.setViewExclusionSharing(aViews.parent.id, false, { exclusions: { '0': true } });
  assert.equal(aViews.child.sourceDataStale, true);
  assert.equal(bViews.child.sourceDataStale, false);
  assert.deepEqual(aViews.child.data, matrix([7]));
  a.destroy(); b.destroy();
});

test('unnamed derived legacy records cannot be certified for matrix stripping', () => {
  const serial = { version: 1, views: [
    { id: 'raw', kind: 'raw', revision: 2, data: matrix([1]) },
    { kind: 'derived', sourceViewId: 'raw', replayable: true,
      transformSpec: { type: 'add', value: 1 }, transformOptions: {}, data: matrix([2]) }
  ] };
  assert.deepEqual(persistence.prepareDataViewsForLiteArchive(serial).views[1].data, matrix([2]));
});

test('healthy source computations still publish normally and remain revision-bound', () => {
  const manager = global.Shared.dataViews.createManager({ componentKey: 'scatter', initialData: matrix([4]) });
  const source = manager.getView('raw');
  const first = manager.publishComputedView({ sourceViewId: 'raw', data: matrix([8]),
    expectedSourceRevision: source.revision, transformSpec: { type: 'runtime-analysis' },
    computationKey: 'analysis-1', activate: false });
  assert.ok(first);
  const originalRevision = source.revision;
  manager.updateViewData('raw', matrix([5]));
  const rejected = manager.publishComputedView({ sourceViewId: 'raw', data: matrix([9]),
    expectedSourceRevision: originalRevision, transformSpec: { type: 'runtime-analysis' },
    computationKey: 'analysis-1', activate: false });
  assert.equal(rejected, null);
  assert.equal(manager.getView(first.id).sourceDataStale, true);
  manager.destroy();
});


test('computed source selection publishes lineage only with fresh results and respects later selection', () => {
  const manager = Shared.dataViews.createManager({ initialData: matrix([2]) });
  const source = manager.createDerivedView({ sourceViewId: 'raw', data: matrix([4]), activate: false });
  const publish = (parent, values, revision) => manager.publishComputedView({
    sourceViewId: parent.id, expectedSourceRevision: revision, data: matrix(values),
    computationKey: 'correlation', transformSpec: { type: 'external-analysis' }
  });
  const raw = manager.getView('raw');
  const output = publish(raw, [7], raw.revision);
  manager.activateView(output.id);
  assert.equal(manager.selectComputedSource(output.id, source.id), true);
  assert.equal(manager.getActiveViewId(), source.id);
  assert.equal(manager.getView(output.id).sourceViewId, 'raw');
  assert.deepEqual(manager.getView(output.id).data, matrix([7]));
  assert.equal(publish(source, [9], source.revision + 1), null);
  assert.equal(publish(source, [8], source.revision).id, output.id);
  assert.equal(manager.getActiveViewId(), output.id);
  assert.equal(manager.getView(output.id).sourceViewId, source.id);
  assert.deepEqual(manager.getView(output.id).data, matrix([8]));
  assert.equal(manager.selectComputedSource(output.id, 'raw'), true);
  manager.activateView('raw'); // An explicit choice supersedes restoration.
  publish(raw, [7], raw.revision);
  assert.equal(manager.getActiveViewId(), 'raw');
  manager.activateView(output.id);
  const dependent = manager.createDerivedView({ sourceViewId: output.id, data: matrix([11]), activate: false });
  assert.equal(manager.selectComputedSource(output.id, dependent.id), false);
  assert.equal(manager.getActiveViewId(), output.id);
  manager.destroy();
});
