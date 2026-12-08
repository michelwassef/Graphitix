'use strict';

const { setupHotAggridBindingFixture, createOwnedTableContainer } = require('../../test-support/hotAggridBindingSuite');

describe('Shared.hot borrowed DataViews rows — editor ownership contract', () => {
  const tables = [];
  afterEach(() => {
    for(const { table, container } of tables.splice(0)){
      table.destroy?.();
      container.remove();
    }
  });
  setupHotAggridBindingFixture();

  const createTable = label => {
    const container = createOwnedTableContainer();
    document.body.appendChild(container);
    const table = window.Shared.hot.createStandardTable(
      container,
      { rows: 2, cols: 3 },
      () => {},
      { debugLabel: label, pinFirstRow: true }
    );
    tables.push({ table, container });
    return table;
  };

  const borrowedMatrix = () => Object.freeze([
    Object.freeze(['Name', 'A', 'B']),
    Object.freeze(['sample', 4, 8])
  ]);

  test('automatic growth preserves borrowed source rows until a real cell edit', () => {
    const source = borrowedMatrix();
    const table = createTable('borrowed-auto-growth');
    table.loadData(source);
    expect(table.getSourceData()[0]).toBe(source[0]);
    const beforeCols = table.countCols();

    expect(() => table.alter('insert_col_end', beforeCols - 1, 2, 'autoGrow')).not.toThrow();
    expect(table.countCols()).toBe(beforeCols + 2);
    expect(table.getSourceData()[0]).toBe(source[0]);
    expect(table.getSourceData()[1]).toBe(source[1]);
    expect(table.getSourceData()).toEqual(source);
    expect(source).toEqual([['Name', 'A', 'B'], ['sample', 4, 8]]);
    expect(table.getDataAtCell(1, 1)).toBe(4);
    expect(table.getDataAtCell(1, beforeCols)).toBeUndefined();

    table.setDataAtCell(1, beforeCols, 99, 'edit');
    expect(table.getDataAtCell(1, beforeCols)).toBe(99);
    expect(table.getSourceData()[1]).not.toBe(source[1]);
    expect(source[1]).toEqual(['sample', 4, 8]);
  });

  test('every supported column insertion/removal honors the same borrowed-row boundary', () => {
    const actions = [
      ['insert_col_left', 1],
      ['insert_col_right', 1],
      ['insert_col_start', 0],
      ['insert_col_end', 2],
      ['insert_col', 1]
    ];
    for(const [action, index] of actions){
      const source = borrowedMatrix();
      const table = createTable(`borrowed-${action}`);
      table.loadData(source);
      const countBefore = table.countCols();
      expect(() => table.alter(action, index, 1, 'header-menu')).not.toThrow();
      expect(table.countCols()).toBe(countBefore + 1);
      expect(source[1]).toEqual(['sample', 4, 8]);
      expect(() => table.alter('remove_col', 1, 1, 'header-menu')).not.toThrow();
      expect(table.countCols()).toBe(countBefore);
      expect(source[1]).toEqual(['sample', 4, 8]);
    }
  });

  test('deleting columns directly from a freshly restored borrowed matrix is safe', () => {
    const source = borrowedMatrix();
    const table = createTable('borrowed-remove-column');
    table.loadData(source);
    expect(() => table.alter('remove_col', 1, 1, 'header-menu')).not.toThrow();
    expect(table.getDataAtCell(1, 0)).toBe('sample');
    expect(table.getDataAtCell(1, 1)).toBe(8);
    expect(source[1]).toEqual(['sample', 4, 8]);
  });

  test('repeated references to one borrowed row never become writable by alias', () => {
    const shared = Object.freeze(['shared', 4, 8]);
    const source = Object.freeze([shared, shared]);
    const first = createTable('borrowed-repeated-first');
    const second = createTable('borrowed-repeated-second');
    first.loadData(source);
    second.loadData(source);

    expect(() => first.alter('insert_col_left', 1, 1, 'header-menu')).not.toThrow();
    first.setDataAtCell(0, 2, 17, 'edit');
    expect(first.getDataAtCell(0, 2)).toBe(17);
    expect(first.getDataAtCell(1, 2)).toBe(4);
    expect(first.getSourceData()[0]).not.toBe(first.getSourceData()[1]);
    expect(second.getSourceData()[0]).toBe(shared);
    expect(second.getSourceData()[1]).toBe(shared);
    expect(source[0]).toEqual(['shared', 4, 8]);
  });

  test('a mutable source row shared by multiple positions is detached during adoption', () => {
    // Mutable inputs are never borrowed, even when multiple positions share
    // one source row. Later grid edits must not affect either external alias.
    const shared = ['shared', 4, 8];
    const source = [shared, shared];
    const table = createTable('borrowed-mutable-alias');
    table.loadData(source);
    table.alter('insert_col_start', 0, 1, 'header-menu');
    expect(source[0]).toEqual(['shared', 4, 8]);
    expect(source[1]).toBe(shared);
    expect(table.getSourceData()[0]).not.toBe(shared);
    expect(table.getSourceData()[1]).not.toBe(shared);
    expect(table.getSourceData()[0]).not.toBe(table.getSourceData()[1]);
  });

  test('two tables never mutate shared or frozen column-header options', () => {
    const headers = ['A', 'B', 'C'];
    const createWithHeaders = (label, values) => {
      const container = createOwnedTableContainer();
      document.body.appendChild(container);
      const table = window.Shared.hot.createStandardTable(
        container, { rows: 2, cols: 3 }, () => {},
        { debugLabel: label, hotOptions: { colHeaders: values } }
      );
      tables.push({ table, container });
      return table;
    };
    const first = createWithHeaders('borrowed-headers-a', headers);
    const second = createWithHeaders('borrowed-headers-b', headers);
    first.alter('insert_col_left', 1, 1, 'header-menu');
    expect(headers).toEqual(['A', 'B', 'C']);
    expect(second.countCols()).toBe(12);

    const frozen = Object.freeze(['X', 'Y', 'Z']);
    second.updateSettings({ colHeaders: frozen });
    expect(() => second.alter('remove_col', 1, 1, 'header-menu')).not.toThrow();
    expect(frozen).toEqual(['X', 'Y', 'Z']);
  });

  test('pasting and replacing the compatibility matrix never edit borrowed input', () => {
    const source = borrowedMatrix();
    const table = createTable('borrowed-paste-and-replace');
    table.loadData(source);
    table.populateFromArray(1, 1, [[29, 30]], undefined, undefined, undefined, 'paste');
    expect(table.getDataAtCell(1, 1)).toBe(29);
    expect(table.getDataAtCell(1, 2)).toBe(30);
    expect(source[1]).toEqual(['sample', 4, 8]);

    table._data = source;
    expect(table.getDataAtCell(1, 1)).toBe(4);
    expect(table.getSourceData()).not.toBe(source);
    expect(() => table.alter('remove_col', 0, 1, 'header-menu')).not.toThrow();
    expect(source[1]).toEqual(['sample', 4, 8]);
  });
});
