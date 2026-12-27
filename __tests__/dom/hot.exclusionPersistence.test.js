describe('Shared.hot exclusion persistence ownership', () => {
  let originalAgGrid;
  let createdTables;
  let session;
  let activeTab;
  let ownerTab;

  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    createdTables = [];
    activeTab = {
      id: 'workspace-active',
      type: 'heatmap',
      payload: { type: 'heatmap', data: [['A'], [1]], exclusions: { rows: [], cols: [], cells: [] } }
    };
    ownerTab = {
      id: 'workspace-owner',
      type: 'heatmap',
      payload: { type: 'heatmap', data: [['B'], [2]], exclusions: { rows: [], cols: [], cells: [] } }
    };
    session = {
      workspaceState: {
        tabs: [activeTab, ownerTab],
        activeTabId: activeTab.id,
        sessionRevision: 10
      },
      getActiveTab: jest.fn(() => activeTab),
      updateTabPayload: jest.fn((tab, mutator, meta) => {
        const draft = JSON.parse(JSON.stringify(tab.payload || {}));
        const next = mutator(draft) || draft;
        tab.payload = next;
        tab.payloadDirty = false;
        tab.userModified = meta?.origin === 'user';
        session.workspaceState.sessionRevision += 1;
        return true;
      }),
      commitTabPayload: jest.fn((tab, payload, meta) => {
        tab.payload = JSON.parse(JSON.stringify(payload || {}));
        tab.payloadDirty = false;
        tab.userModified = meta?.origin === 'user';
        session.workspaceState.sessionRevision += 1;
        return true;
      })
    };
    window.Main = { session, components: { registry: {} } };
    window.Shared = {};

    originalAgGrid = window.agGrid;
    const api = {
      refreshCells: jest.fn(),
      setRowData: jest.fn(),
      setColumnDefs: jest.fn(),
      destroy: jest.fn(),
      getFocusedCell: jest.fn(() => null)
    };
    window.agGrid = {
      createGrid: (_container, gridOptions) => {
        gridOptions?.onGridReady?.({ api, columnApi: {} });
        return api;
      }
    };

    require('../../js/vendor.js');
    require('../../js/shared/undo.js');
    require('../../js/shared/agGridAdapter.js');
    require('../../js/shared/hot.js');
  });

  afterEach(() => {
    createdTables.forEach(table => {
      try { table.destroy?.(); } catch (_err) { /* best effort */ }
    });
    window.agGrid = originalAgGrid;
    document.body.innerHTML = '';
    delete window.Main;
    delete window.Shared;
  });

  function createOwnedTable(tab, scheduleDraw = jest.fn()) {
    const container = document.createElement('div');
    container.dataset.workspaceTabId = tab.id;
    container.dataset.componentType = tab.type;
    container.id = `${tab.id}-hot`;
    document.body.appendChild(container);
    const table = window.Shared.hot.createStandardTable(
      container,
      { rows: 4, cols: 4 },
      scheduleDraw,
      {
        debugLabel: `${tab.id}-table`,
        data: [['A', 'B'], [1, 2], [3, 4], [5, 6]],
        exclusions: tab.payload.exclusions
      }
    );
    createdTables.push(table);
    return { table, scheduleDraw };
  }

  test('cell, row, and column exclusions commit to the exact owning tab, not the active sibling', () => {
    const { table, scheduleDraw } = createOwnedTable(ownerTab);
    const initialRevision = session.workspaceState.sessionRevision;

    table.__hotExclusionController.markCells([{ row: 2, col: 1 }], true);
    table.__hotExclusionController.markRows([3], true);
    table.__hotExclusionController.markColumns([0], true);

    expect(ownerTab.payload.exclusions).toEqual({
      rows: [3],
      cols: [0],
      cells: [[2, 1]]
    });
    expect(activeTab.payload.exclusions).toEqual({ rows: [], cols: [], cells: [] });
    expect(session.updateTabPayload).toHaveBeenCalledTimes(3);
    expect(session.updateTabPayload).toHaveBeenLastCalledWith(
      ownerTab,
      expect.any(Function),
      expect.objectContaining({ origin: 'user', reason: 'table-exclusions-column' })
    );
    expect(session.workspaceState.sessionRevision).toBe(initialRevision + 3);
    expect(scheduleDraw).toHaveBeenCalledTimes(3);
  });

  test('physical source exclusions remain distinct from empty analysis columns and are snapshot-bound',()=>{
    const hot=window.Shared.hot;
    const matrix=[['X','A','B'],[1,2,''],[2,'',''],['',3,'']];
    const projection={visualToPhysicalRow:[0,3,2,1],visualToPhysicalCol:[0,1,2],pinnedRowCount:1,
      exclusions:{rows:[],cols:[],cells:[[2,1]]}};
    const analysis=hot.projectSavedAnalysisData(matrix,projection);
    expect(analysis.isCellExcluded(1,2)).toBe(true);
    expect(analysis.isSourceCellExcluded(1,2)).toBe(false);
    expect(analysis.isSourceCellExcluded(2,1)).toBe(true);
    expect(analysis.isSourceCellExcluded(1,0)).toBe(false);
    projection.exclusions.cells.push([3,1]);
    expect(analysis.isSourceCellExcluded(1,1)).toBe(false);
  });

  test('structural exclusion shifts write through without scheduling a duplicate graph redraw', () => {
    const { table, scheduleDraw } = createOwnedTable(ownerTab);
    table.applyExclusions({ rows: [1], cols: [], cells: [[2, 1]] }, { source: 'archive-restore' });
    session.updateTabPayload.mockClear();
    scheduleDraw.mockClear();
    const initialRevision = session.workspaceState.sessionRevision;

    table.__hotExclusionController.shiftRowsForInsert(1, 1);

    expect(table.exportExclusions()).toEqual({ rows: [2], cols: [], cells: [[3, 1]] });
    expect(ownerTab.payload.exclusions).toEqual({ rows: [2], cols: [], cells: [[3, 1]] });
    expect(session.updateTabPayload).toHaveBeenCalledTimes(1);
    expect(session.workspaceState.sessionRevision).toBe(initialRevision + 1);
    expect(scheduleDraw).not.toHaveBeenCalled();
  });

  test('restore-time exclusion hydration is silent and does not create a user revision', () => {
    const { table, scheduleDraw } = createOwnedTable(ownerTab);
    const initialRevision = session.workspaceState.sessionRevision;

    table.applyExclusions({ rows: [1], cols: [2], cells: [[3, 0]] }, {
      source: 'archive-restore'
    });

    expect(table.exportExclusions()).toEqual({ rows: [1], cols: [2], cells: [[3, 0]] });
    expect(session.updateTabPayload).not.toHaveBeenCalled();
    expect(session.workspaceState.sessionRevision).toBe(initialRevision);
    expect(scheduleDraw).not.toHaveBeenCalled();
  });

  test('column reorder writes the physical matrix to the owner payload and creates a recovery revision', () => {
    const { table, scheduleDraw } = createOwnedTable(ownerTab);
    let displayed = Array.from({ length: table.countCols() }, (_, index) => `c${index}`);
    table.columnApi = {
      getAllDisplayedColumns: () => displayed.map(colId => ({ getColId: () => colId })),
      applyColumnState: ({ state, applyOrder }) => {
        if(applyOrder){
          displayed = state.map(entry => entry.colId);
        }
        return true;
      }
    };
    const permutation = Array.from({ length: table.countCols() }, (_, index) => index);
    permutation.splice(0, 2, 1, 0);
    const initialRevision = session.workspaceState.sessionRevision;

    expect(table.applyColumnOrder(permutation, { reason: 'box-graph-dataset-reorder' })).toBe(true);

    expect(ownerTab.payload.data[0].slice(0, 2)).toEqual(['B', 'A']);
    expect(ownerTab.payload.data[1].slice(0, 2)).toEqual([2, 1]);
    expect(activeTab.payload.data).toEqual([['A'], [1]]);
    expect(session.commitTabPayload).toHaveBeenCalledWith(
      ownerTab,
      expect.objectContaining({ data: expect.any(Array) }),
      expect.objectContaining({ origin: 'user', reason: 'table-column-reorder' })
    );
    expect(session.workspaceState.sessionRevision).toBe(initialRevision + 1);
    expect(scheduleDraw).toHaveBeenCalledWith(expect.objectContaining({
      reason: 'afterColumnMove',
      invalidate: 'data',
      userInitiated: true
    }));
  });

  test('deferred column reorder after a tab switch commits only to the originating table owner', () => {
    let ownerGridOptions = null;
    let frameCallback = null;
    const originalCreateGrid = window.agGrid.createGrid;
    const originalRequestAnimationFrame = window.requestAnimationFrame;
    window.agGrid.createGrid = (container, gridOptions) => {
      if(container.id === `${ownerTab.id}-hot`){
        ownerGridOptions = gridOptions;
      }
      return originalCreateGrid(container, gridOptions);
    };
    window.requestAnimationFrame = callback => {
      frameCallback = callback;
      return 71;
    };

    try{
      const siblingTab = activeTab;
      const { table: ownerTable } = createOwnedTable(ownerTab);
      createOwnedTable(siblingTab);
      let displayed = Array.from({ length: ownerTable.countCols() }, (_, index) => `c${index}`);
      let reportOrderReady = false;
      ownerTable.columnApi = {
        getAllDisplayedColumns: () => (reportOrderReady ? displayed : []).map(colId => ({ getColId: () => colId })),
        moveColumns: jest.fn()
      };
      activeTab = ownerTab;
      session.workspaceState.activeTabId = ownerTab.id;

      ownerGridOptions.onColumnMoved({
        source: 'ui',
        finished: true,
        columns: [{ colId: 'c0' }]
      });

      expect(frameCallback).toEqual(expect.any(Function));
      expect(ownerTab.payload.data[0].slice(0, 2)).toEqual(['B']);
      expect(siblingTab.payload.data).toEqual([['A'], [1]]);

      displayed = displayed.slice();
      displayed.splice(0, 2, 'c1', 'c0');
      reportOrderReady = true;
      activeTab = siblingTab;
      session.workspaceState.activeTabId = siblingTab.id;
      frameCallback();

      expect(ownerTab.payload.data[0].slice(0, 2)).toEqual(['B', 'A']);
      expect(ownerTab.payload.data[1].slice(0, 2)).toEqual([2, 1]);
      expect(siblingTab.payload.data).toEqual([['A'], [1]]);
      expect(session.commitTabPayload).toHaveBeenCalledWith(
        ownerTab,
        expect.objectContaining({ data: expect.any(Array) }),
        expect.objectContaining({ origin: 'user', reason: 'table-column-reorder' })
      );
    } finally {
      window.agGrid.createGrid = originalCreateGrid;
      window.requestAnimationFrame = originalRequestAnimationFrame;
    }
  });
});
