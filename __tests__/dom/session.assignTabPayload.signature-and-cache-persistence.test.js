'use strict';

const { createPayloadTabForSession, registerSessionAssignTabPayloadFixture } = require('../../test-support/sessionAssignTabPayloadTestSetup');

describe('session.assignTabPayload: signature and cache persistence', () => {

  let session;

  registerSessionAssignTabPayloadFixture(value => {
    require('../../js/shared/hot.js');
    session = value;
  });

  const createTabWithPayload = () => createPayloadTabForSession(session);

  test('serializePayloadSignature compacts large untagged data matrices to a short signature', () => {
    const sig = session.serializePayloadSignature;
    expect(typeof sig).toBe('function');
    // Build a 600-row × 5-col matrix (no __graphitixMatrixSignature property).
    const matrix = Array.from({ length: 600 }, (_, r) => [r, r * 2, r * 3, r + 0.5, `label${r}`]);
    const payload = { type: 'scatter', data: matrix, config: {} };
    const serialized = sig(payload);
    // Must not be a raw JSON dump of 600 rows — keep it well under 1 KB.
    expect(typeof serialized).toBe('string');
    expect(serialized.length).toBeLessThan(500);
    // Must contain the compact matrix placeholder, not raw array values.
    const parsed = JSON.parse(serialized);
    expect(parsed.data.__graphitixMatrixSignature).toMatch(/^matrix-exact-v1:\d+x\d+:[0-9a-f]{32}$/);
    expect(parsed.data.rows).toBe(600);
  });

  test('serializePayloadSignature compact signatures differ for distinct datasets', () => {
    const sig = session.serializePayloadSignature;
    const makeMatrix = (offset) =>
      Array.from({ length: 600 }, (_, r) => [r + offset, (r + offset) * 2]);
    const p1 = JSON.parse(sig({ data: makeMatrix(0) }));
    const p2 = JSON.parse(sig({ data: makeMatrix(1000) }));
    expect(p1.data.__graphitixMatrixSignature).not.toBe(p2.data.__graphitixMatrixSignature);
  });

  test('large unstamped tables detect changes in previously unsampled rows and later columns', () => {
    const sig = session.serializePayloadSignature;
    const matrix = Array.from({ length: 1024 }, (_, r) =>
      Array.from({ length: 8 }, (_, c) => r * 8 + c));
    const initial = sig({ data: matrix });
    const change = (mutator) => {
      const cloned = JSON.parse(JSON.stringify(matrix));
      mutator(cloned);
      expect(sig({ data: cloned })).not.toBe(initial);
    };
    change(rows => { rows[1][7] = 999999; });
    change(rows => { rows[3][0] = -rows[3][0]; });
    change(rows => { rows[8][2] += 0.000001; });
    change(rows => { rows[20].push(1); });
    expect(sig({ data: JSON.parse(JSON.stringify(matrix)) })).toBe(initial);
  });

  test('legacy sampled and HOT revision stamps cannot hide edits in unsampled rows or columns', () => {
    const matrix = Array.from({ length: 1024 }, (_, row) =>
      Array.from({ length: 8 }, (_, col) => row * 8 + col));
    // Both kinds of legacy stamps are preserved across some archive routes;
    // neither is proof that the matrix content stayed unchanged.
    for (const stamp of ['1024x8:sampled', 'hot-matrix:old-owner:r1:rows1024:cols8']) {
      const data = matrix.map(row => row.slice());
      Object.defineProperty(data, '__graphitixMatrixSignature', {
        value: stamp, configurable: true, writable: true, enumerable: false
      });
      const before = session.serializePayloadSignature({ data });
      expect(JSON.parse(before).data.__graphitixMatrixSignature)
        .toMatch(/^matrix-exact-v1:1024x8:[0-9a-f]{32}$/);
      data[1][7] += 1234; // row 1 and column 7 are absent from the legacy sample
      const after = session.serializePayloadSignature({ data });
      expect(after).not.toBe(before);
      // The stale stamp was not changed by the direct data mutation.
      expect(data.__graphitixMatrixSignature).toBe(stamp);
      // Equal data with a completely different legacy stamp remain equivalent.
      const equalData = data.map(row => row.slice());
      Object.defineProperty(equalData, '__graphitixMatrixSignature', {
        value: 'stale-different-revision', enumerable: false
      });
      expect(session.serializePayloadSignature({ data: equalData })).toBe(after);
    }
  });

  test('stale stamps on small matrices and nested DataViews cannot mask owner payload changes', () => {
    const initial = [['row', 'A'], ['first', 1], ['second', 2]];
    Object.defineProperty(initial, '__graphitixMatrixSignature', {
      value: '3x2:sampled', enumerable: false, configurable: true
    });
    const payload = { data: initial, dataViews: { views: [{ id: 'view-a', data: initial }] } };
    const before = session.serializePayloadSignature(payload);
    initial[1][1] = 41;
    const after = session.serializePayloadSignature(payload);
    expect(after).not.toBe(before);
    const parsed = JSON.parse(after);
    expect(parsed.data).toEqual(initial.map(row => row.slice()));
    // The same matrix appears both as raw data and as a DataView. Both must
    // reflect its exact current contents, including after a direct mutation.
    expect(parsed.dataViews.views[0].data).toEqual(parsed.data);
  });

  test('serializePayloadSignature passes small arrays through without compaction', () => {
    const sig = session.serializePayloadSignature;
    const matrix = [['A', 'B'], [1, 2], [3, 4]]; // only 3 rows, well under threshold
    const serialized = sig({ data: matrix });
    const parsed = JSON.parse(serialized);
    // Small matrix should be serialized as-is, not compacted.
    expect(Array.isArray(parsed.data)).toBe(true);
    expect(parsed.data).toEqual(matrix);
  });

  test.each([3, 500, 501])('matrix identity is invariant under runtime stamps and cloning (%i rows)', rows => {
    const data = Array.from({ length: rows }, (_, r) => [r, r + 0.125]);
    const payload = { data, dataViews: { views: [{ id: 'raw', data }] } };
    const before = session.serializePayloadSignature(payload);
    Object.defineProperty(data, '__graphitixMatrixSignature', {
      value: 'hot-matrix:runtime-owner:r1', configurable: true, writable: true
    });
    expect(session.serializePayloadSignature(payload)).toBe(before);
    expect(session.serializePayloadSignature(session.clonePayload(payload))).toBe(before);
    expect(session.serializePayloadSignature(JSON.parse(JSON.stringify(payload)))).toBe(before);
    data[rows - 1][1] += 0.000001;
    expect(session.serializePayloadSignature(payload)).not.toBe(before);
  });

  test('stamp-only owner capture preserves the exact render cache and revision', () => {
    const tab = createTabWithPayload();
    const data = [['A'], [1]];
    const payload = { type: 'box', data, config: {} };
    session.assignTabPayload(tab, payload);
    const signature = tab.payloadSignature;
    const version = tab.payloadVersion;
    const cache = { cache: { plot: { count: 1 } }, payloadSignature: signature };
    tab.renderCache = cache;
    tab.renderCacheSignature = signature;
    const archiveCache = { plot: { count: 1 } };
    tab.archiveRenderCache = archiveCache;
    tab.archiveRenderCacheSignature = signature;
    const stamped = session.clonePayload(payload);
    Object.defineProperty(stamped.data, '__graphitixMatrixSignature', { value: 'runtime-revision' });
    expect(session.assignTabPayload(tab, stamped)).toBe(false);
    expect(tab.payloadSignature).toBe(signature);
    expect(tab.payloadVersion).toBe(version);
    expect(tab.renderCache).toBe(cache);
    expect(tab.archiveRenderCache).toBe(archiveCache);
    expect(tab.userModified).toBe(false);
    stamped.data[1][0] = 2;
    expect(session.assignTabPayload(tab, stamped)).toBe(true);
    expect(tab.renderCache).toBeNull();
    expect(tab.archiveRenderCache).toBeNull();
  });

  test('archive matrix-signature metadata survives a payload clone', () => {
    const matrix = [['', 'X'], ['p1', 1]];
    Object.defineProperty(matrix, '__graphitixMatrixSignature', {
      value: 'hot-matrix:session-test:r3:rows2:cols2',
      configurable: true,
      enumerable: false,
      writable: true
    });
    const payload = {
      type: 'scatter',
      data: matrix,
      dataViews: { views: [{ id: 'raw', data: matrix }] },
      config: {}
    };
    const cloned = session.clonePayload(payload);
    expect(cloned.data.__graphitixMatrixSignature).toBeUndefined();
    expect(cloned.dataViews.views[0].data.__graphitixMatrixSignature).toBeUndefined();

    const signatures = session.capturePayloadMatrixSignatures(payload);
    expect(signatures).toEqual(expect.arrayContaining([
      { path: ['data'], signature: 'hot-matrix:session-test:r3:rows2:cols2' },
      { path: ['dataViews', 'views', 0, 'data'], signature: 'hot-matrix:session-test:r3:rows2:cols2' }
    ]));
    session.restorePayloadMatrixSignatures(cloned, signatures);
    expect(cloned.data.__graphitixMatrixSignature).toBe(matrix.__graphitixMatrixSignature);
    expect(cloned.dataViews.views[0].data.__graphitixMatrixSignature).toBe(matrix.__graphitixMatrixSignature);
    expect(session.serializePayloadSignature(cloned)).toBe(session.serializePayloadSignature(payload));
  });

  test('assignTabPayload invalidates an owner render cache after an unsampled edit with a stale stamp', () => {
    const tab = createTabWithPayload();
    const data = Array.from({ length: 1024 }, (_, row) =>
      Array.from({ length: 8 }, (_, col) => row * 8 + col));
    Object.defineProperty(data, '__graphitixMatrixSignature', {
      value: '1024x8:sampled', writable: true, configurable: true
    });
    session.assignTabPayload(tab, { type: 'box', data, config: {} }, { reason: 'first-owner-capture' });
    const originalSignature = tab.payloadSignature;
    tab.renderCache = { cache: { plot: { count: 1024 } }, payloadSignature: originalSignature };
    tab.renderCacheSignature = originalSignature;
    tab.archiveRenderCache = {
      __graphitixRenderCache: { tabId: tab.id, component: tab.type },
      plot: { count: 1024 }
    };
    tab.archiveRenderCacheSignature = originalSignature;

    data[1][7] = 55000; // untouched by the component's ~20-row / 5-column sample
    session.assignTabPayload(tab, { type: 'box', data, config: {} }, { reason: 'second-owner-capture' });
    expect(tab.payloadSignature).not.toBe(originalSignature);
    expect(tab.renderCache).toBeNull();
    expect(tab.archiveRenderCache).toBeNull();
  });

  test('assignTabPayload invalidates render cache when payload provenance changes', () => {
    const tab = createTabWithPayload();
    tab.renderCache = {
      cache: { plot: { count: 5, fragment: null } },
      payloadSignature: 'sig-A',
      captureSequence: 42
    };
    tab.renderCacheSignature = 'sig-A';
    tab.archiveRenderCache = {
      __graphitixRenderCache: { tabId: tab.id, component: tab.type },
      plot: { count: 5 }
    };
    tab.archiveRenderCacheSignature = 'sig-A';
    tab.archiveRenderCacheLayoutSignature = 'layout-A';
    tab.payloadSignature = 'sig-A';

    const changed = session.assignTabPayload(
      tab,
      { type: 'box', data: [['updated']], config: {} },
      { reason: 'stats-computed' }
    );

    expect(changed).toBe(true);
    expect(tab.renderCache).toBeNull();
    expect(tab.renderCacheSignature).toBeNull();
    expect(tab.renderCacheLayoutSignature).toBeNull();
    expect(tab.renderCacheTabId).toBeNull();
    expect(tab.archiveRenderCache).toBeNull();
    expect(tab.archiveRenderCacheSignature).toBeNull();
    expect(tab.archiveRenderCacheLayoutSignature).toBeNull();
  });

  test('render-equivalent payload updates keep Cartesian cache provenance aligned', () => {
    const tab = createTabWithPayload();
    tab.layoutSignature = 'layout-A';
    const cartesian = {
      complete: true,
      owner: { tabId: tab.id, component: tab.type, generation: 4 },
      payloadSignature: 'sig-A',
      layoutSignature: 'layout-A'
    };
    tab.renderCache = {
      cache: {
        __graphitixRenderCache: { tabId: tab.id, component: tab.type, cartesianLayout: cartesian }
      },
      payloadSignature: 'sig-A',
      layoutSignature: 'layout-A'
    };
    tab.archiveRenderCache = {
      __graphitixRenderCache: { tabId: tab.id, component: tab.type, cartesianLayout: cartesian },
      payloadSignature: 'sig-A',
      layoutSignature: 'layout-A'
    };
    tab.payloadSignature = 'sig-A';
    tab.archiveRenderCacheSignature = 'sig-A';
    tab.archiveRenderCacheLayoutSignature = 'layout-A';

    session.assignTabPayload(
      tab,
      { type: 'box', data: [['updated']], config: {} },
      { reason: 'stats-computed', renderEquivalent: true }
    );

    expect(tab.renderCache.cache.__graphitixRenderCache.cartesianLayout.payloadSignature)
      .toBe(tab.payloadSignature);
    expect(tab.archiveRenderCache.__graphitixRenderCache.cartesianLayout.payloadSignature)
      .toBe(tab.payloadSignature);
    expect(tab.renderCache.cache.__graphitixRenderCache.cartesianLayout.layoutSignature)
      .toBe('layout-A');
  });

  test('completed render caches keep an archive-ready checkpoint after warm runtime pruning', () => {
    const tabs = Array.from({ length: 4 }, (_, index) => {
      const tab = createTabWithPayload();
      tab.layoutState = {
        version: 1,
        component: 'box',
        tabIndex: index
      };
      tab.layoutSignature = session.serializePayloadSignature(tab.layoutState);
      return tab;
    });
    const captureRenderCache = jest.fn(meta => ({
      plot: { count: 1, owner: meta.tabId },
      __graphitixRenderCache: {
        version: window.Shared.renderCacheSchema.SCHEMA_VERSION,
        component: 'box',
        type: 'box',
        tabId: meta.tabId,
        complete: true
      }
    }));
    const restoreRenderCache = jest.fn(() => true);
    window.Main.components = {
      registry: {
        box: {
          getPayload: jest.fn(() => null),
          captureRenderCache,
          restoreRenderCache
        }
      }
    };

    tabs.forEach(tab => {
      session.workspaceState.activeTabId = tab.id;
      session.persistActiveTabState(tab, {
        reason: 'activate-switch',
        origin: 'lifecycle',
        snapshotKind: 'lifecycle-checkpoint',
        captureRenderCache: true
      });
    });

    const oldest = tabs[0];
    expect(captureRenderCache).toHaveBeenCalledTimes(4);
    expect(restoreRenderCache).toHaveBeenCalledTimes(4);
    expect(oldest.renderCache).toBeNull();
    expect(oldest.archiveRenderCache).toEqual(expect.objectContaining({
      __graphitixRenderCache: expect.objectContaining({ tabId: oldest.id, component: 'box' }),
      plot: expect.objectContaining({ owner: oldest.id })
    }));
    expect(oldest.archiveRenderCacheSignature).toBe(oldest.payloadSignature);
    expect(oldest.archiveRenderCacheLayoutSignature).toBe(oldest.layoutSignature);

    const restored = session.peekArchiveRenderCache(oldest, { reason: 'warm-prune-regression' });
    expect(restored).toEqual(expect.objectContaining({
      tabId: oldest.id,
      payloadSignature: oldest.payloadSignature,
      layoutSignature: oldest.layoutSignature,
      archiveBacked: true
    }));
    expect(restored.cache.plot.owner).toBe(oldest.id);
  });

  test('persistUserModifiedTabState marks user dirty and flushes mounted payload state', () => {
    const tab = createTabWithPayload();
    session.workspaceState.activeTabId = tab.id;
    session.workspaceState.loadedWorkspaces[tab.id] = {
      tabId: tab.id,
      type: tab.type,
      payloadSignature: tab.payloadSignature,
      layoutSignature: tab.layoutSignature
    };
    window.Main.components = {
      registry: {
        box: {
          getPayload: jest.fn(() => ({ type: 'box', data: [['flushed']], config: {} }))
        }
      }
    };

    const changed = session.persistUserModifiedTabState(tab, { reason: 'stats-controls-change' });

    expect(changed).toBe(true);
    expect(window.Main.components.registry.box.getPayload).toHaveBeenCalledTimes(1);
    expect(tab.payload.data).toEqual([['flushed']]);
    expect(tab.userModified).toBe(true);
    expect(tab.payloadDirty).toBe(false);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
  });

});
