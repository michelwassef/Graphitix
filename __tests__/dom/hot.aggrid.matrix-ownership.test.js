'use strict';

const { setupHotAggridBindingFixture, createOwnedTableContainer } = require('../../test-support/hotAggridBindingSuite');

describe('HOT editor matrix ownership and revisions (GTX-049)', () => {
  const fixture = setupHotAggridBindingFixture();
  const active = [];
  const create = (label, overrides = {}) => {
    const container = createOwnedTableContainer();
    document.body.appendChild(container);
    const hot = window.Shared.hot.createStandardTable(container, { rows: 2, cols: 3 }, () => {}, {
      debugLabel: label,
      ...overrides
    });
    active.push({ hot, container });
    return hot;
  };
  afterEach(() => {
    active.splice(0).forEach(({ hot, container }) => {
      hot.destroy();
      container.remove();
    });
  });
  const revision = hot => hot.getSourceData().__graphitixMatrixRevision;

  test('every public whole-matrix read shares one immutable snapshot, not editor storage', () => {
    const hot = create('ownership-read');
    hot.loadData([['id', 'value'], ['row', 7]]);
    const read = hot.getSourceData();
    expect(hot.getData()).toBe(read);
    expect(hot._data).toBe(read);
    expect(Object.isFrozen(read)).toBe(true);
    expect(Object.isFrozen(read[1])).toBe(true);
    expect(Reflect.set(read[1], 1, 70)).toBe(false);
    expect(Reflect.set(read, 1, ['tampered'])).toBe(false);
    expect(hot.getDataAtCell(1, 1)).toBe(7);

    const before = revision(hot);
    hot.setDataAtCell(1, 1, 8, 'edit');
    const next = hot.getSourceData();
    expect(next).not.toBe(read);
    expect(read[1][1]).toBe(7); // retained snapshots never follow live edits
    expect(next[1][1]).toBe(8);
    expect(revision(hot)).toBeGreaterThan(before);
  });

  test('input adoption detaches mutable matrices, while known-immutable sources remain unchanged', () => {
    const source = [['id', 'value'], ['row', 4]];
    const a = create('ownership-a');
    const b = create('ownership-b');
    a.loadData(source);
    b.loadData(source);
    source[1][1] = 41;
    expect(a.getDataAtCell(1, 1)).toBe(4);
    expect(b.getDataAtCell(1, 1)).toBe(4);
    a.setDataAtCell(1, 1, 13, 'edit');
    expect(b.getDataAtCell(1, 1)).toBe(4);

    const settings = [['id', 'value'], ['row', 5]];
    a.updateSettings({ data: settings });
    settings[1][1] = 55;
    expect(a.getDataAtCell(1, 1)).toBe(5);

    const initial = [['id', 'value'], ['row', 6]];
    const seeded = create('ownership-seeded', { data: initial });
    initial[1][1] = 66;
    expect(seeded.getDataAtCell(1, 1)).toBe(6);

    const immutable = Object.freeze([
      Object.freeze(['id', 'value']), Object.freeze(['row', 9])
    ]);
    b.loadData(immutable);
    b.alter('insert_col_left', 1, 1, 'header-menu');
    expect(immutable[1]).toEqual(['row', 9]);
    expect(b.getDataAtCell(1, 2)).toBe(9);
  });

  test('nested values are detached in inputs, authorized writes and all public cell reads', () => {
    const source = [['id', 'meta'], ['row', { nested: { value: 2 }, tags: ['x'] }]];
    const hot = create('ownership-nested');
    hot.loadData(source);
    source[1][1].nested.value = 19;
    expect(hot.getDataAtCell(1, 1).nested.value).toBe(2);
    const read = hot.getSourceData();
    expect(Object.isFrozen(read[1][1])).toBe(true);
    expect(Object.isFrozen(read[1][1].nested)).toBe(true);
    expect(Reflect.set(read[1][1].nested, 'value', 99)).toBe(false);
    expect(hot.getDataAtRow(1)[1].nested.value).toBe(2);
    expect(hot.getData(1, 1, 1, 1)[0][0].nested.value).toBe(2);

    const replacement = { nested: { value: 5 } };
    hot.setDataAtCell(1, 1, replacement, 'edit');
    replacement.nested.value = 50;
    expect(hot.getDataAtCell(1, 1).nested.value).toBe(5);
    expect(read[1][1].nested.value).toBe(2);
  });


  test('frozen cells with hidden mutable properties or accessors are not borrowed', () => {
    const hidden = { count: 2 };
    const external = { count: 3 };
    const cell = {};
    Object.defineProperty(cell, 'hidden', { value: hidden, enumerable: false });
    Object.defineProperty(cell, 'dynamic', { enumerable: true, get: () => external.count });
    Object.freeze(cell);
    const row = Object.freeze(['row', cell]);
    const hot = create('ownership-hidden');
    hot.loadData(Object.freeze([Object.freeze(['id', 'meta']), row]));
    hidden.count = 20;
    external.count = 30;

    const read = hot.getDataAtCell(1, 1);
    expect(read.hidden.count).toBe(2);
    expect(read.dynamic).toBe(3);
    expect(Object.isFrozen(read)).toBe(true);
    expect(Object.isFrozen(read.hidden)).toBe(true);
    expect(Reflect.set(read.hidden, 'count', 100)).toBe(false);
  });

  test('AG Grid column value access and editing use the same guarded cell contract', () => {
    const hot = create('ownership-column-def');
    hot.loadData([['id', 'meta'], ['row', { n: 2 }]]);
    const column = fixture.capturedGridOptions.columnDefs.find(def => def.colId === 'c1');
    expect(column).toBeTruthy();
    const params = { data: { __rowIndex: 1 }, node: { rowIndex: 1 } };
    const inspected = column.valueGetter(params);
    expect(inspected).toEqual({ n: 2 });
    expect(Reflect.set(inspected, 'n', 99)).toBe(false);
    expect(hot.getDataAtCell(1, 1)).toEqual({ n: 2 });

    const incoming = { n: 5 };
    const before = revision(hot);
    expect(column.valueSetter({ ...params, newValue: incoming })).toBe(true);
    incoming.n = 50;
    expect(hot.getDataAtCell(1, 1)).toEqual({ n: 5 });
    expect(revision(hot)).toBeGreaterThan(before);
  });

  test('automatic column capacity does not materialize ragged source rows', () => {
    const hot = create('ownership-spare-capacity');
    const source = [['Label', 'Value'], ['A', 1], [], ['', null]];
    hot.loadData(source, { structureOperation: 'hydrate' });
    const before = hot.getSourceData();
    const beforeCols = hot.countCols();
    const beforeRevision = revision(hot);
    hot.alter('insert_col_end', beforeCols - 1, 7, 'autoGrow');
    expect(hot.countCols()).toBe(beforeCols + 7);
    expect(hot.getSourceData()).toEqual(before);
    expect(hot.getSourceData()).toEqual(source);
    expect(revision(hot)).toBe(beforeRevision);
    // Capacity is still usable: an explicit edit materializes a real value.
    hot.setDataAtCell(2, beforeCols, 42, 'edit');
    expect(hot.getDataAtCell(2, beforeCols)).toBe(42);
    expect(revision(hot)).toBeGreaterThan(beforeRevision);
  });

  test.each(['single', 'batch', 'populate', 'ag-grid'])('ordinary %s write materializes only the addressed source cells', mode => {
    const hot = create('ownership-row-local-write');
    const source = [['Label', 'Value'], ['A', 1], [], ['', null]];
    hot.loadData(source, { structureOperation: 'hydrate' });
    hot.alter('insert_col_end', hot.countCols() - 1, 7, 'autoGrow');
    const before = hot.getSourceData();
    const beforeRevision = revision(hot);
    const capacity = [hot.countRows(), hot.countCols()];
    expect(before).toEqual(source);
    if (mode === 'single') hot.setDataAtCell(2, 4, 42, 'edit');
    else if (mode === 'batch') hot.setDataAtCell([[2, 4, 42], [3, 5, 43]], 'edit');
    else if (mode === 'populate') hot.populateFromArray(2, 4, [[42], [43]], undefined, undefined, undefined, 'edit');
    else {
      const column = fixture.capturedGridOptions.columnDefs.find(def => def.colId === 'c4');
      expect(column.valueSetter({ data: { __rowIndex: 2 }, newValue: 42 })).toBe(true);
    }
    const expected = source.map(row => row.slice());
    expected[2] = ['', '', '', '', 42];
    if (mode === 'batch') expected[3] = ['', null, '', '', '', 43];
    if (mode === 'populate') expected[3] = ['', null, '', '', 43];
    expect(hot.getSourceData()).toEqual(expected);
    expect(before).toEqual(source);
    expect([hot.countRows(), hot.countCols()]).toEqual(capacity);
    expect(revision(hot)).toBe(beforeRevision + 1);
  });

  test.each(['single', 'batch', 'populate'])('ordinary %s history preserves exact ragged source geometry independently of capacity', mode => {
    const hot = create('ownership-ragged-history');
    const source = [['Label', 'Value'], ['A', 1], [], ['', null]];
    hot.loadData(source, { structureOperation: 'hydrate' });
    hot.alter('insert_col_end', hot.countCols() - 1, 7, 'autoGrow');
    const capacity = [hot.countRows(), hot.countCols()];
    const before = hot.getSourceData();
    expect(before).toEqual(source);
    expect(hot.isUndoAvailable()).toBe(false);
    if (mode === 'single') hot.setDataAtCell(2, 4, 42, 'edit');
    else if (mode === 'batch') hot.setDataAtCell([[2, 4, 42], [3, 5, 43]], 'edit');
    else hot.populateFromArray(2, 4, [[42], [43]], undefined, undefined, undefined, 'edit');
    const expected = source.map(row => row.slice());
    expected[2] = ['', '', '', '', 42];
    if (mode === 'batch') expected[3] = ['', null, '', '', '', 43];
    if (mode === 'populate') expected[3] = ['', null, '', '', 43];
    const edited = hot.getSourceData();
    expect(hot.undo()).toBe(true);
    const undone = hot.getSourceData();
    expect(hot.redo()).toBe(true);
    const redone = hot.getSourceData();
    expect({ edited, undone, redone, capacity: [hot.countRows(), hot.countCols()] }).toEqual({
      edited: expected, undone: source, redone: expected, capacity
    });
  });

  test('reapplying unchanged cells never rectangularizes a hydrated ragged matrix', () => {
    const hot = create('ownership-idempotent-header');
    const source = [['Ascorbic acid', '', 'Orange juice', ''], ['Low', 'High', 'Low', 'High'], [4, 16, 15, 20], [], ['', null]];
    hot.loadData(source, { structureOperation: 'hydrate' });
    const before = hot.getSourceData();
    const beforeRevision = revision(hot);
    const dimensions = [hot.countRows(), hot.countCols()];
    expect(before).toEqual(source);
    expect(hot.isUndoAvailable()).toBe(false);

    hot.setDataAtCell(0, 0, 'Ascorbic acid', 'header-restore');
    hot.setDataAtCell([[0, 0, 'Ascorbic acid'], [0, 1, ''], [0, 2, 'Orange juice'], [0, 3, '']], 'header-restore');
    hot.setDataAtCell([[1, 0, 'Low', 'Low'], [1, 1, 'High', 'High']], 'header-restore');

    expect(hot.getSourceData()).toBe(before);
    expect(hot.getSourceData()).toEqual(source);
    expect(revision(hot)).toBe(beforeRevision);
    expect([hot.countRows(), hot.countCols()]).toEqual(dimensions);
    expect(hot.isUndoAvailable()).toBe(false);

    hot.setDataAtCell([[0, 0, 'Ascorbic acid'], [1, 0, 'Updated']], 'edit');
    expect(hot.getDataAtCell(1, 0)).toBe('Updated');
    expect(revision(hot)).toBeGreaterThan(beforeRevision);
  });

  test.each(['payload', 'render-cache'])('%s restoration preserves the owner editor capacity without padding source rows', (restorePath) => {
    jest.useFakeTimers();
    const source = [['Label', 'Value'], ['A', 1], [], ['', null]];
    const first = create('capacity-source');
    const second = create('capacity-restored');
    first.loadData(source, { structureOperation: 'hydrate' });
    second.loadData(source, { structureOperation: 'hydrate' });
    first.alter('insert_col_end', first.countCols() - 1, 7, 'autoGrow');
    const saved = window.Shared.hot.captureHotUiState(first);
    expect(saved.editorColumnCapacity).toBe(first.countCols());
    const firstId = window.Shared.hot.resolveTableTabId({ hotInstance: first });
    const secondId = window.Shared.hot.resolveTableTabId({ hotInstance: second });
    expect(firstId).not.toBe(secondId);
    const firstOwner = { id: firstId, type: 'box', uiState: { component: { table: saved } } };
    const secondOwner = { id: secondId, type: 'box', uiState: { component: { table: { ...saved, tabId: secondId } } } };
    const originalMain = window.Main;
    const originalLifecycle = window.Shared.componentLifecycle;
    try {
      window.Main = { session: { getActiveTab: () => firstOwner, workspaceState: { tabs: [firstOwner, secondOwner] } } };
      let restoring = true;
      const ownsRestore = (type, meta) => restoring && type === 'box' && meta.tabId === secondId;
      window.Shared.componentLifecycle = {
        ...originalLifecycle,
        isRestoreTransactionActive: (type, meta) => restorePath === 'payload' && ownsRestore(type, meta),
        getRenderCacheRestoreTransaction: (type, meta) => restorePath === 'render-cache' && ownsRestore(type, meta) ? { tabId: secondId } : null
      };
      second.loadData(source, { structureOperation: 'hydrate' });
      expect(second.countCols()).toBe(saved.editorColumnCapacity);
      expect(second.getSourceData()).toEqual(source);
      expect(first.getSourceData()).toEqual(source);
      expect(first.countCols()).toBe(saved.editorColumnCapacity);

      // Real grid callbacks may arrive after the restore transaction ends.
      // Neither a queued layout check nor a direct selection callback should
      // request extra capacity for the restored owner.
      const container = active.find(entry => entry.hot === second).container;
      const viewport = document.createElement('div');
      viewport.className = 'ag-body-horizontal-scroll-viewport';
      Object.defineProperties(viewport, {
        clientWidth: { get: () => 400 },
        scrollWidth: { get: () => second.countCols() * 100 }
      });
      viewport.scrollLeft = second.countCols() * 100 - 400;
      container.appendChild(viewport);
      window.Main.session.getActiveTab = () => secondOwner;
      restoring = false;
      fixture.capturedGridOptions.onFirstDataRendered();
      fixture.capturedGridOptions.onGridSizeChanged();
      fixture.capturedGridOptions.onBodyScroll({ direction: 'horizontal', left: viewport.scrollLeft, top: 0 });
      fixture.capturedGridOptions.onSelectionChanged({ api: fixture.capturedApi });
      jest.advanceTimersByTime(100);
      expect(second.countCols()).toBe(saved.editorColumnCapacity);
      expect(second.getSourceData()).toEqual(source);
      expect(first.countCols()).toBe(saved.editorColumnCapacity);

      // A metadata record for the other tab cannot resize this owner.
      restoring = true;
      secondOwner.uiState.component.table = { ...saved, editorColumnCapacity: saved.editorColumnCapacity + 10 };
      second.loadData(source, { structureOperation: 'hydrate' });
      expect(second.countCols()).not.toBe(saved.editorColumnCapacity + 10);
      expect(second.getSourceData()).toEqual(source);
    } finally {
      window.Main = originalMain;
      window.Shared.componentLifecycle = originalLifecycle;
      jest.useRealTimers();
    }
  });

  test('table history actions target their own owner even with a different active tab', () => {
    const first = create('history-owner-a');
    const second = create('history-owner-b');
    first.loadData([['id', 'value'], ['a', 1]]);
    second.loadData([['id', 'value'], ['b', 10]]);
    first.setDataAtCell(1, 1, 2, 'edit');
    second.setDataAtCell(1, 1, 20, 'edit');
    const secondOwner = window.Shared.hot.resolveTableTabId({ hotInstance: second });
    window.Main = { session: { getActiveTab: () => ({ id: secondOwner }) } };

    expect(first.isUndoAvailable()).toBe(true);
    expect(first.undo()).toBe(true);
    expect(first.getDataAtCell(1, 1)).toBe(1);
    expect(second.getDataAtCell(1, 1)).toBe(20);
    expect(first.isUndoAvailable()).toBe(false);
    expect(second.isUndoAvailable()).toBe(true);
    expect(first.isRedoAvailable()).toBe(true);
    expect(first.redo()).toBe(true);
    expect(first.getDataAtCell(1, 1)).toBe(2);
    expect(second.getDataAtCell(1, 1)).toBe(20);
  });

  test('row/column edits, paste, undo/redo and legacy replacement advance coherent revisions', () => {
    const hot = create('ownership-structural');
    hot.loadData([['id', 'value'], ['row', 3]]);
    const expectAdvance = mutation => {
      const before = revision(hot);
      mutation();
      expect(revision(hot)).toBeGreaterThan(before);
      expect(hot.getSourceData().__graphitixMatrixSignature).toContain(`cols${hot.countCols()}`);
    };
    expectAdvance(() => hot.alter('insert_col_left', 1, 1, 'header-menu'));
    expectAdvance(() => hot.alter('remove_col', 1, 1, 'header-menu'));
    expectAdvance(() => hot.alter('insert_row_below', 1, 1, 'header-menu'));
    expectAdvance(() => hot.alter('remove_row', 2, 1, 'header-menu'));
    expectAdvance(() => hot.populateFromArray(1, 1, [[8]], undefined, undefined, undefined, 'edit'));
    expectAdvance(() => hot.setDataAtCell(1, 1, 9, 'edit'));
    expectAdvance(() => expect(hot.undo()).toBe(true));
    expect(hot.getDataAtCell(1, 1)).toBe(8);
    expectAdvance(() => expect(hot.redo()).toBe(true));
    expect(hot.getDataAtCell(1, 1)).toBe(9);

    const replacement = [['id', 'value'], ['row', 12]];
    expectAdvance(() => { hot._data = replacement; });
    replacement[1][1] = 120;
    expect(hot.getDataAtCell(1, 1)).toBe(12);
  });
});
