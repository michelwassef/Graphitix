/* Isolated real-AG-Grid probe. Uses the production table and history services. */
(() => {
  'use strict';
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const equal = (actual, expected, message) => assert(JSON.stringify(actual) === JSON.stringify(expected),
    `${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  const tables = new Map();
  const roles = ['Mean', 'SD', 'N'];
  const data = [['Label', 'X', 'Control', '', '', 'Treatment', '', ''],
    ['A', 0, 10, 2, 6, 14, 3, 8], ['B', 1, 12, 3, 6, 16, 4, 8]];
  const groups = [{ startCol: 2, span: 3 }, { startCol: 5, span: 3 }];
  const projectTitles = row => [['', '', ...groups.map(group => ({
    label: row[group.startCol], colspan: group.span
  }))]];
  function mount(id, atomic) {
    const host = document.createElement('div');
    host.id = id;
    host.dataset.workspaceTabId = id;
    host.style.cssText = 'width:1150px;height:230px';
    document.body.appendChild(host);
    const moves = [];
    let structureRevision = 0;
    const hot = Shared.hot.createStandardTable(host, { rows: 3, cols: 10 }, () => {}, {
      data, autoGrowth: { enabled: false }, enableFormulaEvaluation: false,
      hotOptions: {
        atomicColumnMoves: atomic, columnGroups: groups,
        captureSourceStructureState: () => structureRevision,
        restoreSourceStructureState: revision => { structureRevision = revision; },
        colHeaders: ['Label', 'X', ...roles, ...roles],
        nestedHeaders: projectTitles(data[0]),
        afterColumnMove(...args) {
          if (args[4] !== true) return;
          moves.push(args[5]);
          structureRevision++;
          // Stand-in for the future owner projection, using only the actual source title row.
          if (atomic) hot.updateSettings({ nestedHeaders: projectTitles(hot.getSourceData()[0]), suppressSchedule: true });
        }
      }
    });
    tables.set(id, { hot, moves, getStructureRevision: () => structureRevision });
    return hot;
  }
  function order(hot, edits) {
    const result = Array.from({ length: hot.countCols() }, (_, i) => i);
    for (const [index, value] of edits) result[index] = value;
    return result;
  }
  const swap = hot => order(hot, [[2, 5], [3, 6], [4, 7], [5, 2], [6, 3], [7, 4]]);
  const row = hot => hot.getSourceData()[1].slice(0, 8);
  const ids = hot => hot.gridApi.getColumnState().filter(c => /^c\d+$/.test(c.colId)).map(c => c.colId);
  const history = id => Shared.undoManager.getTabHistoryInfo({ tabId: id });
  const model = { kind: 'condition', operator: 'greaterThan', value: '11' };
  function snapshot(hot) {
    return { row: row(hot), titles: hot.gridApi.getColumnDefs().filter(def => def.children).map(def => def.headerName),
      filters: hot.exportFilters(), exclusions: hot.exportExclusions(),
      widths: [hot.getColumnWidths().c2, hot.getColumnWidths().c5],
      sort: hot.gridApi.getColumnState().filter(c => c.sort).map(c => c.colId), ids: ids(hot) };
  }
  function exercise() {
    const a = mount('atomic-a', true), b = mount('atomic-b', true), raw = mount('raw', false);
    const allowed = Shared.hot.isColumnPermutationAllowed;
    const identity = Array.from({ length: 10 }, (_, i) => i);
    assert(allowed([0,1,5,6,7,2,3,4,8,9], 10, groups), 'valid whole group swap');
    assert(!allowed([0,1,3,2,4,5,6,7,8,9], 10, groups), 'reject within-role swap');
    assert(!allowed([0,1,2,6,4,5,3,7,8,9], 10, groups), 'reject inter-group split');
    assert(!allowed([2,1,0,3,4,5,6,7,8,9], 10, groups), 'reject prefix move');
    assert(!allowed([0,1,2,3,4,5,6,8,7,9], 10, groups), 'reject spare column move');
    assert(!allowed([0,1,5,6,7,2,3,4,8,9], 10, []), 'empty group list locks all columns');
    assert(!allowed(identity, 10, [{startCol: 2,span: 4},{startCol: 5,span: 3}]), 'reject overlapping group definitions');
    assert(!allowed(identity, 10, [{startCol: 8,span: 3}]), 'reject out-of-range group');
    assert(!allowed([0].concat(Array(1), [2]), 3), 'reject sparse permutation');
    assert(!allowed([0,0,2], 3), 'reject duplicate index');
    assert(allowed([0,1,5,6,7,2,3,4], 10, groups), 'historical permutation retains spare slots');
    assert(!allowed([0,1,2,3,4,6,5], 10, groups), 'reject historical partial group reorder');
    // Exhaustively test 8! permutations with two 3-role groups and a protected prefix.
    let total = 0, accepted = 0;
    function enumerate(prefix, rest) {
      if (!rest.length) { total++; if (allowed(prefix, 8, groups)) accepted++; return; }
      rest.forEach((v, i) => enumerate([...prefix, v], rest.filter((_, j) => j !== i)));
    }
    enumerate([], Array.from({length: 8}, (_, i) => i));
    equal([total, accepted], [40320, 2], 'only identity and complete group swap are admissible');
    const beforeB = row(b);
    a.applyExclusions({ rows: [], cols: [3], cells: [[1, 4]] }, { source: 'test' });
    a.applyFilters({ version: 1, columns: { c2: model } });
    a.applyColumnWidths({ c2: 150, c5: 95 });
    a.gridApi.applyColumnState({state:[{colId:'c2',sort:'asc'}]});
    const before = snapshot(a);
    const split = order(a, [[3, 6], [6, 3]]);
    assert(!a.applyColumnOrder(split), 'grid rejects partial move');
    equal(snapshot(a), before, 'rejected move leaves matrix and metadata unchanged');
    equal(history('atomic-a').stackLength, 0, 'rejected move does not enter history');
    assert(a.applyColumnOrder(swap(a)), 'grid accepts group swap');
    const after = snapshot(a);
    equal(after.row, ['A',0,14,3,8,10,2,6], 'whole data block moves');
    equal(after.titles, ['Treatment','Control'], 'owner projection follows source title row');
    equal(after.filters.columns, { c5: model }, 'filter follows moved block');
    equal(after.exclusions.cols, [6], 'column exclusion follows block');
    equal(after.exclusions.cells, [[1,7]], 'cell exclusion follows block');
    equal(after.widths, [95,150], 'widths follow moved block');
    equal(after.sort, ['c5'], 'sort follows moved block');
    equal(after.ids, before.ids, 'vendor projection reset to physical identity');
    equal(row(b), beforeB, 'second owner unchanged');
    equal(history('atomic-a').stackLength, 1, 'one logical move, one history entry');
    equal(tables.get('atomic-a').moves.length, 1, 'one committed move hook');
    equal(history('atomic-b').stackLength, 0, 'no history leakage');
    assert(Shared.undoManager.undo({tabId:'atomic-a'}), 'undo group swap');
    equal(snapshot(a), before, 'undo restores data and metadata');
    assert(Shared.undoManager.redo({tabId:'atomic-a'}), 'redo group swap');
    equal(snapshot(a), after, 'redo restores data and metadata');
    equal(row(b), beforeB, 'undo/redo isolated from second owner');
    raw.applyFilters({version:1,columns:{c3:model}});
    raw.applyColumnWidths({c3:120,c6:90});
    raw.gridApi.applyColumnState({state:[{colId:'c3',sort:'desc'}]});
    assert(raw.applyColumnOrder(order(raw, [[3, 6], [6, 3]])), 'raw groups retain physical-column behavior');
    equal(row(raw), ['A',0,10,3,6,14,2,8], 'raw column permutation retained');
    equal(raw.exportFilters().columns, {c6:model}, 'raw filter follows moved physical column');
    equal([raw.getColumnWidths().c3,raw.getColumnWidths().c6], [90,120], 'raw widths follow moved columns');
    equal(raw.gridApi.getColumnState().filter(c=>c.sort).map(c=>[c.colId,c.sort]), [['c6','desc']], 'raw sort follows moved column');
    return { permutations: total, admitted: accepted, mountedOwners: 3, historyEntries: history('atomic-a').stackLength };
  }
  function exerciseOwnerPublication() {
    const a = mount('owner-a', true), b = mount('owner-b', true);
    const tabs = [a, b].map((hot, i) => ({ id: i ? 'owner-b' : 'owner-a', type: 'box',
      payload: { data: hot.getSourceData().map(row => row.slice()) } }));
    const trace = [];
    // A small session-boundary spy: production grid, adapter and undo; not the
    // production workspace/session implementation.
    window.Main = { session: {
      workspaceState: { tabs, activeTabId: 'owner-b' }, getActiveTab: () => tabs[1],
      markTabUserModified(tab, reason) { trace.push({ id: tab.id, reason, sort: tab.uiState.component.table.sort }); return true; },
      commitTabPayload(tab, payload) {
        tab.payload = payload;
        trace.push({ id: tab.id, sort: tab.uiState.component.table.sort,
          row: payload.data[1].slice(0, 8), revision: tables.get(tab.id).getStructureRevision() });
        return true;
      }
    } };
    const state = { tabId: 'owner-a', sort: [{ colId: 'c7', sort: 'desc' }, { colId: 'c2', sort: 'asc' }] };
    assert(Shared.hot.applyHotUiState(a, state), 'restore multisort');
    assert(!Shared.hot.applyHotUiState(b, state, { tabId: 'owner-a' }), 'reject conflicting stamped owner');
    equal(Shared.hot.captureHotUiState(b).sort, [], 'other owner remains unsorted');
    equal(trace, [], 'hydration does not mark user dirty');
    assert(a.applyColumnOrder(swap(a)), 'move sorted owner');
    const moved = [{ colId: 'c4', sort: 'desc' }, { colId: 'c5', sort: 'asc' }];
    equal(trace[0], { id: 'owner-a', sort: moved, row: ['A',0,14,3,8,10,2,6], revision: 1 }, 'publication sees moved UI and structure');
    assert(Shared.undoManager.undo({ tabId: 'owner-a' }), 'undo owner move');
    equal(trace[1], { id: 'owner-a', sort: state.sort, row: ['A',0,10,2,6,14,3,8], revision: 0 }, 'undo publishes restored source structure');
    assert(Shared.undoManager.redo({ tabId: 'owner-a' }), 'redo owner move');
    equal(trace[2], trace[0], 'redo publication matches original');
    const saved = JSON.parse(JSON.stringify(tabs[0].uiState.component.table));
    const reopened = mount('owner-reopened', true);
    reopened.loadData(tabs[0].payload.data, { source: 'payload-load', skipUndo: true });
    assert(Shared.hot.applyHotUiState(reopened, { ...saved, tabId: 'owner-reopened' }), 'fresh grid restore');
    equal(Shared.hot.captureHotUiState(reopened).sort, moved, 'fresh grid retains sort priority');
    equal(row(reopened), trace[0].row, 'fresh grid retains source row');
    assert(Shared.hot.applyHotUiState(reopened, { tabId: 'owner-reopened', firstDisplayedRow: 0 }), 'legacy restore');
    equal(Shared.hot.captureHotUiState(reopened).sort, [], 'legacy unsorted restore clears sort');
    assert(!tabs[1].uiState, 'other workspace owner not written');
    window.ownerPublicationTrace = trace;
    return trace.length;
  }
  function exerciseLinkedSourceAxes() {
    const session = Main.session;
    const store = session.linkedDatasetStore;
    const matrix = [['A', 'B'], [1, 2], [3, 4]];
    const tabs = ['Left', 'Right', 'Independent'].map(title => session.createTab({
      type: 'box', title, payload: { type: 'box', data: matrix.map(row => row.slice()), config: { title } }
    }));
    session.workspaceState.tabs.push(...tabs);
    const [left, right] = tabs;
    store.makeLink(left, right);
    session.workspaceState.activeTabId = left.id;
    const grids = tabs.map(tab => {
      const host = document.createElement('div');
      host.id = tab.id;
      host.dataset.workspaceTabId = tab.id;
      host.style.cssText = 'width:1150px;height:220px';
      document.body.append(host);
      const hot = Shared.hot.createStandardTable(host, { rows: 3, cols: 4 }, () => {}, {
        data: matrix, autoGrowth: { enabled: false }, enableFormulaEvaluation: false
      });
      hot.__workspaceTabId = tab.id;
      return hot;
    });
    const [hot, other, untouched] = grids;
    Shared.hot.__tabTablePools = { box: { byTab: Object.fromEntries(tabs.map((tab, i) => [tab.id, { instance: grids[i] }])) } };
    const record = () => store.get(left.datasetId);
    const start = record();
    assert(hot.applyColumnOrder(order(hot, [[0, 1], [1, 0]])), 'reorder accepted');
    equal(record().columnIds.slice(0, 2), [1, 0], 'canonical order');
    equal(record().cells[1].slice(0, 2), [2, 1], 'canonical cells');
    session.workspaceState.activeTabId = right.id;
    assert(Shared.undoManager.undo({ tabId: right.id }), 'sibling undo accepted');
    equal(record().columnIds, start.columnIds, 'undo source IDs');
    equal(other.getSourceData()[1].slice(0, 2), [1, 2], 'sibling reprojected');
    assert(Shared.undoManager.redo({ tabId: right.id }), 'sibling redo accepted');
    equal(record().columnIds.slice(0, 2), [1, 0], 'redo source IDs');
    equal(other.getSourceData()[1].slice(0, 2), [2, 1], 'redo projection');
    const beforeRows = record().rowIds;
    const nextRowId = record().nextRowId;
    other.alter('insert_row_above', 1, 1, 'ContextMenu.rowAbove');
    equal(record().rowIds.slice(0, 3), [beforeRows[0], nextRowId, beforeRows[1]], 'interior row insertion');
    other.alter('remove_row', 1, 1, 'ContextMenu.removeRow');
    equal(record().rowIds.slice(0, 3), beforeRows.slice(0, 3), 'interior row removal');
    const beforeCols = record().columnIds;
    const nextColumnId = record().nextColumnId;
    other.alter('insert_col_left', 1, 1, 'ContextMenu.columnLeft');
    equal(record().columnIds.slice(0, 3), [beforeCols[0], nextColumnId, beforeCols[1]], 'interior column insertion');
    other.alter('remove_col', 1, 1, 'ContextMenu.removeColumn');
    equal(record().columnIds.slice(0, 2), beforeCols.slice(0, 2), 'interior column removal');
    equal(untouched.getSourceData()[1].slice(0, 2), [1, 2], 'independent grid');
    equal(right.payload.config.title, 'Right', 'independent settings');
    return { sourceRevision: record().revision, sourceColumns: record().columnIds.slice(0, 4),
      sourceRows: record().rowIds.slice(0, 4), independentGrid: true };
  }
  window.atomicColumnGroupsProbe = { exercise, exerciseOwnerPublication, exerciseLinkedSourceAxes, tables, snapshot, swap };
})();
