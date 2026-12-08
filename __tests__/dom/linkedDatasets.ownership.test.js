'use strict';

describe('workspace dataset ownership', () => {
  let session, store, left, right, independent, grids;
  beforeEach(() => {
    jest.resetModules();
    window.Shared = { isDebugEnabled: () => false };
    window.Main = {};
    require('../../js/shared/linkedDatasets.js');
    require('../../js/shared/undo.js');
    require('../../js/main/session.js');
    session = window.Main.session;
    store = session.linkedDatasetStore;
    const create = title => session.createTab({ type: 'box', title,
      payload: { type: 'box', data: [['A', 'B'], [1, 2]], config: { title } } });
    left = create('Left'); right = create('Right'); independent = create('Independent');
    session.workspaceState.tabs.push(left, right, independent);
    store.makeLink(left, right);
    left.linkedDatasetRevision = right.linkedDatasetRevision = store.get(left.datasetId).revision;
    session.workspaceState.activeTabId = left.id;
    grids = new Map([left, right, independent].map(tab => [tab.id, {
      __workspaceTabId: tab.id,
      matrix: tab.payload.data.map(row => row.slice()),
      getSourceData() { return this.matrix; },
      loadData(data) { this.matrix = data; }
    }]));
    // Exercise production owner resolution and DataViews discovery, rather
    // than maintaining a second implementation of their shared contract.
    require('../../js/shared/hot.js');
    window.Shared.hot.__tabTablePools.box = {
      byTab: Object.fromEntries(Array.from(grids, ([id, instance]) => [id, { instance }]))
    };
    session.clearSessionDirty('fixture');
  });
  afterEach(() => {
    window.Shared.undoManager.clearAll();
    delete window.Main;
    delete window.Shared;
  });
  function edit(tab, value) {
    const grid = grids.get(tab.id);
    grid.matrix[1][0] = value;
    session.commitLinkedSourceMutation(grid, { changes: [{ row: 1, col: 0 }], source: 'edit' });
  }
  function projectedPair() {
    const data = [['A', 'B'], [1, 2], [3, 4]];
    for (const [tab, columns, header] of [[left, [null, 0, 1], ['X', 'A', 'B']], [right, [0, 1], ['A', 'B']]]) {
      const local = columns.map(() => '');
      const projection = { version: 1, width: 2,
        cells: [columns.map(column => column), ...[1, 2].map(row => columns.map(column => column === null ? null : row * 2 + column))],
        local: [header.map((value, index) => columns[index] === null ? value : ''), local.slice(), local.slice()],
        rowPlan: { headerRows: 1, order: 'blocks', blocks: [{ columns, local, rows: [1, 2] }],
          rows: [{ block: 0, sourceRow: 1 }, { block: 0, sourceRow: 2 }] } };
      store.importView(tab, { sourceKey: 'projected:source', data, projection });
      tab.payload.data = window.Shared.linkedDatasets.projectData(data, tab.dataBindings[0].projection);
      grids.get(tab.id).matrix = tab.payload.data.map(row => row.slice());
    }
  }
  test('source projection preserves the component view shape during capture', () => {
    const api = window.Shared.linkedDatasets;
    const source = [['Group', 'Time', 'Event', 'Helper'], ['A', '1', '1', ''], ['B', '2', '0', '']];
    const projection = { version: 1, width: 4,
      cells: [[0, 1, 2], [4, 5, 6], [8, 9, 10]],
      local: [['', '', ''], ['', '', ''], ['', '', '']] };
    const payload = { type: 'survival', data: [['Group', 'Time', 'Event'], ['A', '1', '1'], ['B', '2', '0'], ['', '', '']] };
    const projected = api.projectPayload(payload, source, { binding: { projection }, preserveShape: true });
    expect(projected.data).toEqual([
      ['Group', 'Time', 'Event'], ['A', '1', '1'], ['B', '2', '0'], ['', '', '']
    ]);
  });
  test('typing another observation grows the shared source and every projected layout atomically', () => {
    projectedPair();
    const before = session.captureLinkedDatasetReadView([left, right]).get(left.datasetId);
    grids.get(left.id).matrix.push(['', 7, 8]);
    session.commitLinkedSourceMutation(grids.get(left.id), { changes: [{ row: 3, col: 1 }, { row: 3, col: 2 }], source: 'paste' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data).toEqual([['A', 'B'], [1, 2], [3, 4], [7, 8]]);
    expect(left.payload.data[3]).toEqual(['', 7, 8]);
    expect(before.cells).toHaveLength(3);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2]);
    expect(window.Shared.undoManager.redo()).toBe(true);
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2, 3]);
    expect(left.payload.config.title).toBe('Left');
    expect(right.payload.config.title).toBe('Right');
  });
  test('row insertion and deletion move local X and exclusions with their source observation', () => {
    projectedPair();
    grids.get(left.id).matrix[2][0] = 22;
    session.commitLinkedSourceMutation(grids.get(left.id), { changes: [{ row: 2, col: 0 }], source: 'edit' });
    left.payload.exclusions = { rows: [2], cols: [], cells: [[2, 2]] };
    session.workspaceState.activeTabId = right.id;
    session.alterLinkedSourceRows(grids.get(right.id), 'insert_row_above', 1, 1, 'insert');
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data[3]).toEqual([22, 3, 4]);
    expect(left.payload.exclusions).toMatchObject({ rows: [3], cells: [[3, 2]] });
    session.alterLinkedSourceRows(grids.get(right.id), 'remove_row', 3, 1, 'delete');
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data).toHaveLength(3);
    expect(left.payload.exclusions.rows).toEqual([]);
    expect(window.Shared.undoManager.undo()).toBe(true);
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data[3]).toEqual([22, 3, 4]);
    expect(left.payload.exclusions).toMatchObject({ rows: [3], cells: [[3, 2]] });
  });
  test('local X history resolves stable row identities after another owner undoes an earlier insertion', () => {
    projectedPair();
    session.workspaceState.activeTabId = right.id;
    session.alterLinkedSourceRows(grids.get(right.id), 'insert_row_above', 1, 1, 'insert');
    session.workspaceState.activeTabId = left.id;
    session.projectLinkedDatasetTab(left);
    grids.get(left.id).matrix = left.payload.data.map(row => row.slice());
    grids.get(left.id).matrix[3][0] = 33;
    session.commitLinkedSourceMutation(grids.get(left.id), { changes: [{ row: 3, col: 0 }], source: 'edit' });
    session.workspaceState.activeTabId = right.id;
    expect(window.Shared.undoManager.undo()).toBe(true);
    session.projectLinkedDatasetTab(left);
    expect(left.payload.data[2]).toEqual([33, 3, 4]);
    session.workspaceState.activeTabId = left.id;
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(left.payload.data[2]).toEqual(['', 3, 4]);
    expect(store.get(left.datasetId).cells).toEqual([['A', 'B'], [1, 2], [3, 4]]);
  });
  test('flattened replicate rows append to their own source block and expand sibling layouts', () => {
    const data = [['A', 'A', 'B', 'B'], [1, 2, 10, 20], [3, 4, 30, 40]];
    const projection = { version: 1, width: 4, cells: [[0, 2], [4, 6], [8, 10], [5, 7], [9, 11]],
      local: Array.from({ length: 5 }, () => ['', '']), rowPlan: { headerRows: 1, order: 'blocks',
        blocks: [{ columns: [0, 2], local: ['', ''], rows: [1, 2] }, { columns: [1, 3], local: ['', ''], rows: [1, 2] }],
        rows: [{ block: 0, sourceRow: 1 }, { block: 0, sourceRow: 2 }, { block: 1, sourceRow: 1 }, { block: 1, sourceRow: 2 }] } };
    store.importView(left, { sourceKey: 'replicates:source', data, projection });
    store.importView(right, { sourceKey: 'replicates:source', data, projection });
    grids.get(left.id).matrix = [['A', 'B'], [1, 10], [3, 30], [2, 20], [4, 40], [6, 60]];
    session.commitLinkedSourceMutation(grids.get(left.id), { changes: [{ row: 5, col: 0 }, { row: 5, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(store.get(left.datasetId).cells.at(-1)).toEqual(['', 6, '', 60]);
    expect(right.payload.data).toEqual([['A', 'B'], [1, 10], [3, 30], ['', ''], [2, 20], [4, 40], [6, 60]]);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(left.payload.data).toEqual([['A', 'B'], [1, 10], [3, 30], [2, 20], [4, 40]]);
  });
  test('abandoning a source redo branch cannot reuse a removed observation identity or its local X', () => {
    projectedPair();
    grids.get(left.id).matrix.push([33, 7, 8]);
    session.commitLinkedSourceMutation(grids.get(left.id), { changes: [{ row: 3, col: 0 }, { row: 3, col: 1 }, { row: 3, col: 2 }], source: 'edit' });
    session.workspaceState.activeTabId = right.id;
    expect(window.Shared.undoManager.undo()).toBe(true);
    grids.get(right.id).matrix.push([9, 10]);
    session.commitLinkedSourceMutation(grids.get(right.id), { changes: [{ row: 3, col: 0 }, { row: 3, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(left);
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2, 4]);
    expect(left.payload.data[3]).toEqual(['', 9, 10]);
    expect(window.Shared.undoManager.redo()).toBe(false);
  });
  test('materializing a formerly blank source row moves only that view’s existing exclusions', () => {
    const api = window.Shared.linkedDatasets;
    const data = [['A', 'B'], [1, 2], ['', ''], [3, 4]];
    const line = api.describeRows({ version: 1, width: 2,
      cells: [[null, 0, 1], [null, 2, 3], [null, 4, 5], [null, 6, 7]],
      local: [['X', '', ''], ['', '', ''], ['', '', ''], ['', '', '']] }, { tableType: 'column', adapter: 'xy-series' });
    const box = api.describeRows({ version: 1, width: 2, cells: [[0, 1], [2, 3], [6, 7]],
      local: [['', ''], ['', ''], ['', '']] }, { tableType: 'column', adapter: 'box-single' });
    store.importView(left, { sourceKey: 'blank:source', data, projection: line });
    store.importView(right, { sourceKey: 'blank:source', data, projection: box });
    right.payload.data = [['A', 'B'], [1, 2], [3, 4]];
    right.payload.exclusions = { rows: [2], cols: [], cells: [[2, 1]] };
    grids.get(left.id).matrix = [['X', 'A', 'B'], ['', 1, 2], ['', 5, ''], ['', 3, 4]];
    session.commitLinkedSourceMutation(grids.get(left.id), { changes: [{ row: 2, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data).toEqual([['A', 'B'], [1, 2], [5, ''], [3, 4]]);
    expect(right.payload.exclusions).toMatchObject({ rows: [3], cells: [[3, 1]] });
    expect(store.get(left.datasetId).rowIds).toEqual([0, 1, 2, 3]);
  });
  test('earlier native fixed-coordinate archives gain observation plans during hydration', () => {
    projectedPair();
    const data = store.get(left.datasetId).cells;
    for (const tab of [left, right]) {
      delete tab.dataBindings[0].projection.rowPlan;
      tab.linkedSourceData = data;
      tab.prismBinding = { tableType: 'column', component: tab === left ? 'line' : 'box' };
    }
    store.rebuildFromTabs();
    expect(left.linkedSourceData).toBeUndefined();
    expect(left.dataBindings[0].projection.rowPlan.keys).toEqual(['0:1', '0:2']);
    grids.get(left.id).matrix.push(['', 7, 8]);
    session.commitLinkedSourceMutation(grids.get(left.id), { changes: [{ row: 3, col: 1 }, { row: 3, col: 2 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data.at(-1)).toEqual([7, 8]);
  });
  test('imported projections share source coordinates only within one document table', () => {
    const data = [['A', 'B'], [1, 2]];
    const projection = { version: 1, width: 2, cells: [[null, 0, 1], [null, 2, 3]],
      local: [['X', '', ''], ['', '', '']] };
    store.importView(left, { sourceKey: 'document-one:table-one', data, projection });
    store.importView(right, { sourceKey: 'document-one:table-one', data, projection: null });
    store.importView(independent, { sourceKey: 'document-two:table-one', data, projection: null });
    expect(left.datasetId).toBe(right.datasetId);
    expect(independent.datasetId).not.toBe(left.datasetId);
    projection.cells[1][1] = 3;
    expect(left.dataBindings[0].projection.cells[1][1]).toBe(2);
    const grid = grids.get(left.id);
    grid.matrix = [['X', 'A', 'B'], ['', 7, 2]];
    session.commitLinkedSourceMutation(grid, { changes: [{ row: 1, col: 1 }], source: 'edit' });
    session.projectLinkedDatasetTab(right);
    expect(right.payload.data).toEqual([['A', 'B'], [7, 2]]);
    grid.matrix[1][0] = 10;
    session.commitLinkedSourceMutation(grid, { changes: [{ row: 1, col: 0 }], source: 'edit' });
    expect(store.get(left.datasetId).cells).toEqual([['A', 'B'], [7, 2]]);
    expect(left.dataBindings[0].projection.local[1][0]).toBe(10);
    expect(independent.payload.data).toEqual(data);
  });
  test('single-tab coverage saves only that owner of the shared revision', () => {
    edit(left, 8);
    const saved = session.captureTabSaveCoverage(left);
    session.markTabCoverageSaved([saved], session.workspaceState.sessionRevision);
    expect(session.isTabUserModified(left)).toBe(false);
    expect(session.isTabUserModified(right)).toBe(true);
    expect(session.workspaceState.sessionUserDirty).toBe(true);
    session.markTabCoverageSaved([session.captureTabSaveCoverage(right)], session.workspaceState.sessionRevision);
    expect(session.workspaceState.sessionUserDirty).toBe(false);
    expect(independent.userModified).toBe(false);
  });
  test('edits during a save invalidate dataset coverage even when that tab has no local edits', () => {
    const captured = session.captureTabSaveCoverage(right);
    edit(left, 8);
    const result = session.markTabCoverageSaved([captured], session.workspaceState.sessionRevision);
    expect(result.savedTabIds).toEqual([]);
    expect(session.isTabUserModified(right)).toBe(true);
  });
  test('shared history follows the dataset across owners, while graph history remains local', () => {
    session.workspaceState.activeTabId = right.id;
    window.Shared.undoManager.record({ tabId: right.id, label: 'right-title',
      undo: () => { right.payload.config.title = 'Before'; },
      redo: () => { right.payload.config.title = 'Right'; } });
    edit(left, 8);
    expect(window.Shared.undoManager.canUndo({ tabId: independent.id })).toBe(false);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    expect(grids.get(right.id).matrix[1][0]).toBe(1);
    expect(right.payload.config.title).toBe('Right');
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(right.payload.config.title).toBe('Before');
    expect(left.payload.config.title).toBe('Left');
    window.Shared.undoManager.redo();
    window.Shared.undoManager.redo();
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
    expect(grids.get(right.id).matrix[1][0]).toBe(8);
  });
  test('shared undo survives closing its originating tab without touching the active independent tab', () => {
    edit(left, 8);
    session.workspaceState.tabs.splice(session.workspaceState.tabs.indexOf(left), 1);
    session.disposeWorkspaceTabResources(left);
    session.pruneLinkedDatasets();
    session.workspaceState.activeTabId = independent.id;
    expect(window.Shared.undoManager.undo({ tabId: right.id })).toBe(true);
    expect(store.get(right.datasetId).cells[1][0]).toBe(1);
    expect(independent.payload.data).toEqual([['A', 'B'], [1, 2]]);
    expect(session.workspaceState.unscopedUserDirty).toBe(false);
  });
  test('structural history restores exact matrices without restoring another tab settings', () => {
    const grid = grids.get(left.id);
    grid.matrix = [['A', 'B'], [1, 2], [4, 5]];
    session.commitLinkedSourceMutation(grid, { replace: true, source: 'row-replacement' });
    right.payload.config.title = 'Own title';
    session.workspaceState.activeTabId = right.id;
    window.Shared.undoManager.undo();
    expect(store.get(left.datasetId).cells).toEqual([['A', 'B'], [1, 2]]);
    window.Shared.undoManager.redo();
    expect(grids.get(right.id).matrix).toEqual(grid.matrix);
    expect(right.payload.config.title).toBe('Own title');
  });
  test('a new source branch discards shared redo in every owner', () => {
    edit(left, 8);
    session.workspaceState.activeTabId = right.id;
    window.Shared.undoManager.undo();
    edit(right, 9);
    expect(window.Shared.undoManager.canRedo({ tabId: left.id })).toBe(false);
    expect(store.get(left.datasetId).cells[1][0]).toBe(9);
  });
  test('a stale inactive table cannot publish over a newer source', () => {
    edit(left, 8);
    expect(() => edit(right, 9)).toThrow('stale table');
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
  });
  test('restoring a failed-load checkpoint preserves shared history identities', () => {
    edit(left, 8);
    const checkpoint = store.captureState();
    store.restoreState(checkpoint);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    expect(window.Shared.undoManager.redo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
  });
  test('failed workspace activation retains the original dataset and its undo scope', async () => {
    edit(left, 8);
    await expect(session.applySessionData({ activeIndex: 0, tabs: [
      { type: 'box', title: 'Replacement', payload: { type: 'box', data: [['New'], [99]], config: {} } }
    ] }, { activateTab: jest.fn().mockReturnValueOnce(false).mockReturnValue(true) })).rejects.toThrow();
    expect(store.get(left.datasetId).cells[1][0]).toBe(8);
    expect(window.Shared.undoManager.undo()).toBe(true);
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
  });
  test('mutable cell objects cannot alias the canonical source', () => {
    const grid = grids.get(left.id);
    grid.matrix[1][0] = { value: 8 };
    expect(() => session.commitLinkedSourceMutation(grid, { replace: true })).toThrow('scalar values');
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    projectedPair();
    const projected = grids.get(left.id);
    projected.matrix[1] = [{ value: 9 }, 7, 2];
    expect(() => session.commitLinkedSourceMutation(projected, {
      changes: [{ row: 1, col: 0 }, { row: 1, col: 1 }], source: 'edit'
    })).toThrow('scalar values');
    expect(store.get(left.datasetId).cells[1][0]).toBe(1);
    expect(store.get(left.datasetId).revision).toBe(0);
    expect(left.dataBindings[0].projection.local[1][0]).toBe('');
  });
  test('recovery separates canonical source snapshots from lazy owner projections', () => {
    right.payload.dataViews = { activeViewId: 'derived', views: [
      { id: 'raw', kind: 'raw', data: right.payload.data },
      { id: 'derived', kind: 'derived', replayable: true, data: [[42]] }
    ] };
    edit(left, 8);
    expect(right.payload.data[1][0]).toBe(1);
    const snapshot = session.captureRecoveryTabState(right);
    expect(snapshot.datasetId).toBe(left.datasetId);
    expect(snapshot.payload.data).toBeNull();
    expect(snapshot.payload.dataViews.views[0].data).toBeNull();
    expect(snapshot.linkedDatasetProjectionPending).toBe(true);
    expect(snapshot.linkedDatasetRevision).toBe(0);
    expect(store.get(left.datasetId).revision).toBe(1);
    // The journal is a deferred owner projection, not a restored payload.
    // Preserve the saved result and recipe until the canonical matrix is
    // available to the recovery reader; never compute against omitted Raw.
    expect(snapshot.payload.dataViews.views[1]).toEqual(right.payload.dataViews.views[1]);
    expect(snapshot.payload.dataViews.activeViewId).toBe('derived');
    const readView = session.captureLinkedDatasetReadView([left, right]);
    edit(left, 9);
    expect(readView.get(left.datasetId).cells[1][0]).toBe(8);
  });
});
