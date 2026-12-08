'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
global.window = global; // Legacy browser module bootstrap; no DOM is required.
const persistence = require('../js/shared/dataViewPersistence.js');
require('../js/shared/dataViews.js');
require('../js/shared/dataTransforms.js');

function hierarchy() {
  return [
    { id: 'raw', kind: 'raw', revision: 3, data: [['value'], [12]] },
    {
      id: 'analysis', kind: 'derived', sourceViewId: 'raw', revision: 5,
      sourceDatasetRevision: 2, sourceDataStale: true,
      transformSpec: { type: 'external-analysis' }, replayable: false,
      data: [['result'], [7]]
    },
    {
      id: 'child', kind: 'derived', sourceViewId: 'analysis', revision: 8,
      sourceDatasetRevision: 5, sourceDataStale: false,
      transformSpec: { type: 'add', value: 7 }, transformOptions: {}, replayable: true,
      data: [['result'], [14]]
    }
  ];
}

const reuse = { reuseCurrent: true, preserveMaterialized: true };

test('replays a healthy two-step transform from the changed source before checking descendant revisions', () => {
  const records = [
    { id: 'raw', kind: 'raw', revision: 2, data: [[2]] },
    {
      id: 'parent', kind: 'derived', sourceViewId: 'raw',
      revision: 3, sourceDatasetRevision: 1, sourceDataStale: false,
      replayable: true, transformSpec: { type: 'add', value: 2 },
      transformOptions: { headerRows: 0, startCol: 0 }, data: [[3]]
    },
    {
      id: 'child', kind: 'derived', sourceViewId: 'parent',
      revision: 4, sourceDatasetRevision: 3, sourceDataStale: false,
      replayable: true, transformSpec: { type: 'multiply', factor: 3 },
      transformOptions: { headerRows: 0, startCol: 0 }, data: [[9]]
    }
  ];
  const result = persistence.recomputeDependents(records, 'raw', reuse);
  assert.deepEqual(result.unavailable, []);
  assert.deepEqual(result.refreshed, ['parent', 'child']);
  assert.deepEqual(result.views[1].data, [[4]]);
  assert.deepEqual(result.views[2].data, [[12]]);
  assert.equal(result.views[2].sourceDatasetRevision, result.views[1].revision);
});

test('invalidates a cached descendant even when its revision matches a stale parent', () => {
  const original = hierarchy();
  const result = persistence.recomputeDependents(original, 'raw', reuse);
  assert.deepEqual(result.unavailable, ['analysis', 'child']);
  assert.equal(result.views[1].sourceDataStale, true);
  assert.equal(result.views[2].sourceDataStale, true);
  assert.equal(original[2].sourceDataStale, false, 'must not mutate incoming owner records');
});

test('invalidates a materialized descendant when its parent is stale', () => {
  const records = hierarchy();
  records[2].replayable = false;
  records[2].transformSpec = { type: 'runtime-only' };
  const result = persistence.recomputeDependents(records, 'raw', reuse);
  assert.deepEqual(result.unavailable, ['analysis', 'child']);
  assert.equal(result.views[2].sourceDataStale, true);
});

test('preserves valid cached descendants and materialized results whose sources remain current', () => {
  const records = hierarchy();
  records[1].sourceDataStale = false;
  records[1].sourceDatasetRevision = 3;
  const result = persistence.recomputeDependents(records, 'raw', reuse);
  assert.deepEqual(result.unavailable, []);
  assert.deepEqual(result.refreshed, []);
  assert.deepEqual(result.views[2].data, [['result'], [14]]);
  assert.equal(result.views[2].sourceDataStale, false);
});

test('does not preserve materialized results with a known source-revision mismatch', () => {
  const records = hierarchy();
  records[1].sourceDataStale = false;
  records[1].sourceDatasetRevision = 1;
  const result = persistence.recomputeDependents(records, 'raw', reuse);
  assert.deepEqual(result.unavailable, ['analysis', 'child']);
  assert.equal(result.views[1].sourceDataStale, true);
  assert.equal(result.views[2].sourceDataStale, true);
});

test('fails closed for descendants of missing sources instead of trusting materialized bytes', () => {
  const records = hierarchy();
  records.splice(1, 1);
  records[1].replayable = false;
  const result = persistence.recomputeDependents(records, 'analysis', reuse);
  assert.deepEqual(result.unavailable, ['child']);
  assert.equal(result.views[1].sourceDataStale, true);
});

test('reopen falls back to raw if a formerly current child depends on a stale analysis', () => {
  const manager = global.Shared.dataViews.createManager({ componentKey: 'heatmap', initialData: [['value'], [1]] });
  const records = hierarchy();
  manager.deserialize({ version: 4, activeViewId: 'child', views: records }, {
    silent: true, activate: false
  });
  assert.equal(manager.getActiveViewId(), 'raw');
  assert.equal(manager.getView('child').sourceDataStale, true);
  assert.equal(manager.getView('analysis').sourceDataStale, true);
  const saved = manager.serialize({ includeData: true });
  assert.equal(saved.views.find(view => view.id === 'child').sourceDataStale, true);
  manager.destroy();
});

test('v4 reopen validates source revisions even when archived stale flags are false', () => {
  const manager = global.Shared.dataViews.createManager({ componentKey: 'line', initialData: [[2]] });
  const records = [
    { id: 'raw', kind: 'raw', revision: 4, data: [[2]] },
    {
      id: 'computed', kind: 'derived', sourceViewId: 'raw',
      revision: 8, sourceDatasetRevision: 3, sourceDataStale: false,
      transformSpec: { type: 'external-analysis' }, replayable: false, data: [[20]]
    }
  ];
  manager.deserialize({ version: 4, activeViewId: 'computed', views: records }, {
    silent: true, activate: false
  });
  assert.equal(manager.getActiveViewId(), 'raw');
  assert.equal(manager.getView('computed').sourceDataStale, true);
  manager.destroy();
});

test('a stale parent from one owner cannot invalidate an independent owner', () => {
  const ownerA = hierarchy();
  const ownerB = hierarchy();
  ownerB[1].sourceDataStale = false;
  ownerB[1].sourceDatasetRevision = 3;
  const afterA = persistence.recomputeDependents(ownerA, 'raw', reuse);
  const afterB = persistence.recomputeDependents(ownerB, 'raw', reuse);
  assert.equal(afterA.views[2].sourceDataStale, true);
  assert.equal(afterB.views[2].sourceDataStale, false);
  assert.equal(ownerB[2].sourceDataStale, false);
});


test('analysis source metadata never materializes a mounted matrix', () => {
  const api = Shared.dataViews;
  const raw = { id: 'raw', data: [['stored'], [1]] };
  const live = [['live'], [2]];
  const manager = { getActiveView: () => raw, getView: () => raw };
  let reads = 0;
  const hot = { getIncludedDataMatrix() { reads++; return live; } };
  const context = api.resolveAnalysisSourceContext(hot, manager, () => false);
  assert.equal(context.sourceView, raw);
  assert.equal(context.sourceViewId, 'raw');
  assert.equal(reads, 0);
  assert.equal(api.readAnalysisSourceMatrix(context), live);
  assert.equal(reads, 1);
});

test('analysis source resolution follows computed parents and reads the source exclusions, not the computed grid', () => {
  const api = Shared.dataViews;
  const source = { id: 'derived', data: [['value'], [4]], exclusions: { rows: [1] } };
  const computed = { id: 'computed', sourceViewId: source.id };
  const manager = { getActiveView: () => computed, getView: id => id === source.id ? source : null };
  const hot = { getIncludedDataMatrix() { throw new Error('Must not analyze the computed grid'); } };
  const previous = Shared.hot;
  let reads = 0;
  Shared.hot = { applyExclusionsToMatrix(matrix, exclusions) {
    reads++;
    assert.equal(matrix, source.data);
    assert.equal(exclusions, source.exclusions);
    return [['value'], [null]];
  } };
  try {
    const context = api.resolveAnalysisSourceContext(hot, manager, view => view === computed);
    assert.equal(context.activeView, computed);
    assert.equal(context.sourceView, source);
    assert.equal(context.sourceViewId, source.id);
    assert.equal(reads, 0);
    assert.deepEqual(api.readAnalysisSourceMatrix(context), [['value'], [null]]);
    assert.equal(reads, 1);
  } finally {
    if(previous === undefined) delete Shared.hot;
    else Shared.hot = previous;
  }
});
