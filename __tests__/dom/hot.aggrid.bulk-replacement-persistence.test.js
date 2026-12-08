'use strict';

const { setupHotAggridBindingFixture } = require('../../test-support/hotAggridBindingSuite');

describe('AG Grid owner-scoped full-table history', () => {
  setupHotAggridBindingFixture();

  const makeTable = () => {
    require('../../js/main/session.js');
    const session = global.window.Main.session;
    const initial = [['Label', 'Value'], ['A', 1], ['B', 2]];
    const tab = session.createTab({
      title: 'Bulk data history', type: 'box',
      payload: { type: 'box', data: initial.map(row => row.slice()), config: {} }
    });
    session.workspaceState.tabs.push(tab);
    session.workspaceState.activeTabId = tab.id;
    const container = document.createElement('div');
    container.dataset.workspaceTabId = tab.id;
    document.body.appendChild(container);
    const hot = global.window.Shared.hot.createStandardTable(container, { rows: 3, cols: 2 },
      () => {}, { debugLabel: 'bulk-replacement-history', data: initial });
    return { session, tab, hot };
  };

  test('recorded replacement and undo/redo publish to the canonical owner immediately', () => {
    const { tab, hot } = makeTable();
    const matrix = hot.getData().map(row => row.slice());
    matrix[2][1] = 73.5;
    hot.loadData(matrix, { source: 'user-replace', recordUndo: true });
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([73.5, 73.5]);

    expect(hot.undo()).toBe(true);
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([2, 2]);
    expect(hot.redo()).toBe(true);
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([73.5, 73.5]);
    expect(hot.undo()).toBe(true);
    expect([hot.getDataAtCell(2, 1), tab.payload.data[2][1]]).toEqual([2, 2]);
  });

  test('internal hydration does not publish or append user history', () => {
    const { tab, hot } = makeTable();
    const history = global.window.Shared.undoManager;
    const before = history.getTabHistoryInfo({ tabId: tab.id });
    const original = tab.payload.data[2][1];
    hot.loadData([['X', 'Y'], ['C', 41], ['D', 99]], {
      source: 'payload-load', structureOperation: 'hydrate', skipUndo: true
    });
    expect(hot.getDataAtCell(2, 1)).toBe(99);
    expect(tab.payload.data[2][1]).toBe(original);
    expect(history.getTabHistoryInfo({ tabId: tab.id })).toMatchObject({
      stackLength: before.stackLength, pointer: before.pointer
    });
  });
});
