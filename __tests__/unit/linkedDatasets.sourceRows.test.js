'use strict';

const { createStore } = require('../../js/shared/linkedDatasets.js');

function fixture() {
  const data = [['Gene', 'Value'], ['A', 1], ['B', 2]];
  const a = { id: 'a', type: 'box', isWelcome: false, payload: { data } };
  const b = { id: 'b', type: 'heatmap', isWelcome: false,
    payload: { data: data.map(row => row.slice()) } };
  const store = createStore({ tabs: [a, b] });
  store.makeLink(a, b);
  return { a, b, store };
}

describe('shared source observation identity', () => {
  test('rebuild adopts identities from a later sibling if the first lacks metadata', () => {
    const { a, b, store } = fixture();
    b.linkedSourceRows = { ids: [0, 15, 20], nextId: 27 };
    store.rebuildFromTabs();
    expect(store.get(a.datasetId).rowIds).toEqual([0, 15, 20]);
    expect(store.get(a.datasetId).nextRowId).toBe(27);
  });

  test('conflicting row IDs or next row IDs cause atomic restore rejection', () => {
    const { a, b, store } = fixture();
    const checkpoint = store.captureState();
    a.linkedSourceRows = { ids: [0, 5, 8], nextId: 12 };
    b.linkedSourceRows = { ids: [0, 8, 5], nextId: 12 };
    expect(() => store.rebuildFromTabs()).toThrow(/conflicting source row identities/);
    expect(store.captureState()).toEqual(checkpoint);
    b.linkedSourceRows = { ids: [0, 5, 8], nextId: 15 };
    expect(() => store.validateTabs([a, b])).toThrow(/conflicting source row identities/);
    expect(store.captureState()).toEqual(checkpoint);
  });

  test('partial metadata is merged without substituting inferred indices', () => {
    const { a, b, store } = fixture();
    a.linkedSourceRows = { nextId: 20 };
    b.linkedSourceRows = { ids: [0, 4, 11] };
    store.rebuildFromTabs();
    expect(store.get(a.datasetId).rowIds).toEqual([0, 4, 11]);
    expect(store.get(a.datasetId).nextRowId).toBe(20);
  });
});
