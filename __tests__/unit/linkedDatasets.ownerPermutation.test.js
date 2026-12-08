'use strict';
const assert = require('node:assert/strict');
const { columnPermutation } = require('../../js/shared/linkedDatasets.js');

test('a direct column permutation is immutable and remaps owner metadata without mutating it', () => {
  const input = [2, 0, 1];
  const move = columnPermutation(input);
  input[0] = 0;
  const exclusions = { rows: [2], cols: [0], cells: [[1, 2], { row: 3, col: 1 }] };
  const filters = { version: 1, columns: { c0: { type: 'numeric' }, c2: { type: 'text' } } };
  const ui = { tabId: 'a', columnWidths: { c0: 100, c2: 200 }, sort: [{ colId: 'c2', sort: 'desc' }],
    selection: { from: { row: 1, col: 0 }, to: { row: 2, col: 1 } } };
  assert.deepEqual(move.matrix([['A', 'B', 'C'], [null, 2, 3]]), [['C', 'A', 'B'], [3, null, 2]]);
  assert.deepEqual(move.exclusions(exclusions), { rows: [2], cols: [1], cells: [[1, 0], { row: 3, col: 2 }] });
  assert.deepEqual(move.filters(filters).columns, { c1: { type: 'numeric' }, c0: { type: 'text' } });
  assert.deepEqual(move.table(ui).columnWidths, { c1: 100, c0: 200 });
  assert.deepEqual(move.table(ui).sort, [{ colId: 'c0', sort: 'desc' }]);
  assert.deepEqual(move.table(ui).selection, { from: { row: 1, col: 1 }, to: { row: 2, col: 2 } });
  const inverse = columnPermutation(move.inverse);
  assert.deepEqual(inverse.exclusions(move.exclusions(exclusions)), exclusions);
  assert.deepEqual(inverse.filters(move.filters(filters)), filters);
  assert.deepEqual(inverse.table(move.table(ui)), ui);
});

test('reject invalid permutations and clear a range that cannot be represented after a move', () => {
  for (const invalid of [[], [1, 1], [1, 2], [0, -1], [0, 1.5], Array(2)]) {
    assert.throws(() => columnPermutation(invalid), TypeError);
  }
  const move = columnPermutation([1, 2, 0]);
  assert.equal(move.table({ selection: { from: { row: 1, col: 0 }, to: { row: 2, col: 1 } } }).selection, null);
});

test('canonical permutations ignore spare capacity and reject moves across its boundary', () => {
  const { canonicalColumnPermutation } = require('../../js/shared/linkedDatasets.js');
  const move = canonicalColumnPermutation([2, 3, 0, 1, 5, 4], 4);
  assert.deepEqual(move.oldByNew, [2, 3, 0, 1]);
  assert.deepEqual(move.matrix([[1, 2, 3, 4], [5, 6, 7, 8]]), [[3, 4, 1, 2], [7, 8, 5, 6]]);
  for (const order of [[4, 1, 2, 3, 0], [0, 1, 2, 3, 5, 4], [0, 0, 2, 3], [0].concat(Array(1), [2, 3]), [0, 1]]) {
    assert.equal(canonicalColumnPermutation(order, 4), null);
  }
});

test('logical blocks admit complete moves and splices only, including protected leading columns', () => {
  const { columnIdentityTransform } = require('../../js/shared/linkedDatasets.js');
  const move = columnPermutation([2, 3, 0, 1, 4, 5]).blocks(2);
  assert.deepEqual(move.oldByNew, [1, 0, 2]);
  assert.deepEqual(move.indexed(['red', 'blue'], 'palette'), ['blue', 'red']);
  for (const invalid of [[1, 0, 2, 3], [0, 2, 1, 3], [2, 0, 3, 1]]) {
    assert.equal(columnPermutation(invalid).blocks(2), null);
  }
  assert.equal(columnPermutation([2, 0, 1]).blocks(2), null);
  const before = [0, 11, 12, 13, 14, 15, 16];
  const after = [0, 15, 16, 11, 12, 20, 21];
  const change = columnIdentityTransform(before, after);
  const groups = change.blocks(2, 1);
  assert.deepEqual(groups.oldByNew, [2, 0, null]);
  assert.deepEqual(groups.indexed(['red', 'blue', 'green'], 'palette'), ['green', 'red']);
  const undo = columnIdentityTransform(after, before, change.detached).blocks(2, 1);
  assert.deepEqual(undo.indexed(['cyan', 'red', 'black'], 'palette'), ['red', 'blue', 'cyan']);
  assert.equal(columnIdentityTransform(before, [0, 11, 13, 14, 15]).blocks(2, 1), null);
  assert.equal(columnIdentityTransform(before, [11, 0, 12, 13, 14, 15, 16]).blocks(2, 1), null);
  assert.equal(columnIdentityTransform(before, [0, 13, 14, 20, 12]).blocks(2, 1), null);
});


test('inserted group headers are unique and initialized before source publication', () => {
  const { planDirectColumnSplice, initializeInsertedBlockHeaders } = require('../../js/shared/linkedDatasets.js');
  const record = { columnIds: [0, 1, 2, 3], nextColumnId: 4,
    cells: [['Group 2', '', 'Group 3', ''], ['A', 'B', 'A', 'B'], [1, 2, 3, 4]] };
  const original = { ...record, columnIds: record.columnIds.slice(), cells: record.cells.map(row => row.slice()) };
  const plan = planDirectColumnSplice(record, { index: 2, remove: 0, insert: 4 });
  assert.equal(initializeInsertedBlockHeaders(plan, { span: 2, labels: ['Group 2', 'Group 3'], conditions: ['A', 'B'] }), plan);
  assert.deepEqual(plan.data, [['Group 2', '', 'Group 4', '', 'Group 5', '', 'Group 3', ''], ['A', 'B', 'A', 'B', 'A', 'B', 'A', 'B'], [1, 2, '', '', '', '', 3, 4]]);
  assert.deepEqual(record, original);
  const partial = planDirectColumnSplice(record, { index: 1, remove: 0, insert: 2 });
  assert.equal(initializeInsertedBlockHeaders(partial, { span: 2, labels: ['Group 2', 'Group 3'], conditions: ['A', 'B'] }), null);
});
