'use strict';
// Owner-isolated, dependency-free regression for Prism/Box source exclusions.
// This script exercises the real shared HOT and Box statistics-data boundaries.
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
global.Components = {};
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
require('../js/components/box.js');
const getMatrix = Components.box.__testHooks.getStatsMatrixForTab;
const data = [
  ['A', 'B', 'C'],
  [1, 10, 100],
  [2, 20, 200],
  [3, 30, 300]
];
const first = { id: 'box-owner-A', payload: { data, exclusions: {
  rows: [2], cols: [2], cells: [{ row: 3, col: 1 }]
}, config: { tableFormat: 'single' } } };
const second = { id: 'box-owner-B', payload: { data, exclusions: {
  rows: [], cols: [], cells: [[1, 0]]
}, config: { tableFormat: 'single' } } };
const expectedFirst = [
  ['A', 'B', null], [1, 10, null], [null, null, null], [3, null, null]
];
assert.deepEqual(getMatrix(first, { tabId: first.id }), expectedFirst,
  'Restored Box statistical data must exclude entire rows, columns and cells');
assert.deepEqual(getMatrix(second, { tabId: second.id }), [
  ['A', 'B', 'C'], [null, 10, 100], [2, 20, 200], [3, 30, 300]
], 'The second owner must have independent inclusion data');
const tracesA = Components.box.__testHooks.getStatsTracesFromMatrix(getMatrix(first, { tabId: first.id }), { startRow: 1 });
assert.deepEqual(tracesA.map(trace => ({ name: trace.name, values: trace.rawY, rows: trace.rowIndices })), [
  { name: 'A', values: [1, 3], rows: [1, 3] },
  { name: 'B', values: [10], rows: [1] }
], 'The Box statistics trace builder must receive only included observations');
assert.deepEqual(getMatrix(JSON.parse(JSON.stringify(first)), { tabId: first.id }), expectedFirst,
  'The same inclusion snapshot must be restored from .graph JSON');
assert.deepEqual(data[2], [2, 20, 200], 'The original data must not be modified');
assert.deepEqual(getMatrix(null, { matrix: data, exclusions: first.payload.exclusions }), expectedFirst,
  'An explicitly supplied source matrix must respect its exclusions');

// A physical row/column mapping test for the HOT path, proving that source-cell
// masks are already applied before Box requests the included data.
const mappedPhysicalRows = [0, 2, 1, 3];
const source = [ ['A', 'B'], [11, 12], [21, 22], [31, 32] ];
const hot = {
  countRows: () => source.length,
  countCols: () => 2,
  getSettings: () => ({ fixedRowsTop: 1 }),
  getSourceData: () => source,
  toPhysicalRow: row => mappedPhysicalRows[row],
  toPhysicalColumn: col => col,
  getDataAtCell: (row, col) => source[mappedPhysicalRows[row]]?.[col],
  __hotExclusionController: {
    isRowExcluded: physicalRow => physicalRow === 1,
    isColumnExcluded: physicalCol => physicalCol === 1,
    isCellExcluded: (row, col) => row === 1 || col === 1 || (row === 3 && col === 0),
    exportState: () => ({ rows: [1], cols: [1], cells: [[3, 0]] })
  }
};
const included = Shared.hot.getAnalysisData(hot);
assert.deepEqual(included.data, [['A', null], [21, null], [null, null], [null, null]],
  "HOT's inclusion snapshot already honors physical row/column exclusions");
assert.deepEqual(hot.getDataAtCell(2, 0), 11, 'The underlying observations are not mutated');
hot.__boxTabId = 'box-live-owner';
hot.getData = () => source;
const liveTab={id:'box-live-owner',type:'box',payload:{data:source,config:{tableFormat:'single'}}};
global.Main={session:{workspaceState:{activeTabId:liveTab.id,tabs:[liveTab]},getActiveTab:()=>liveTab}};
const liveOwner=Components.box.__testHooks.getSession(liveTab,{create:true});
assert.ok(liveOwner);
liveOwner.managers.hot=hot;
assert.deepEqual(getMatrix(null, { tabId: 'box-live-owner' }), included.data,
  'An owner-bound live HOT statistics fallback must use the included-data snapshot');
assert.equal(getMatrix(null, { tabId: 'different-owner' }), null,
  "An inactive owner must never read a different tab's live HOT");
liveOwner.managers.hot=null;
global.Main.session.workspaceState.activeTabId=null;

// Source-authored XY replicate means are calculated only from included cells.
const categorical = { id: 'box-xy-owner', payload: {
  data: [['X', 'A1', 'A2', 'B1', 'B2'], [1, 2, 4, 10, 20], [2, 8, 12, 30, 40]],
  exclusions: { rows: [2], cols: [], cells: [[1, 2]] },
  config: { prismGraphPresentation: { version: 1, kind: 'xy-row-means',
    xColumn: 0, seriesColumns: [[1, 2], [3, 4]] } }
} };
assert.deepEqual(getMatrix(categorical, { tabId: categorical.id }),
  [['A1', 'B1'], [2, 15], [null, null]],
  'Prism categorical projected means must skip excluded source observations');

const categoricalWithObjectCells = JSON.parse(JSON.stringify(categorical));
categoricalWithObjectCells.payload.exclusions.cells = [{ row: 1, col: 2 }];
assert.deepEqual(getMatrix(categoricalWithObjectCells, { tabId: categoricalWithObjectCells.id }),
  [['A1', 'B1'], [2, 15], [null, null]],
  'Object and array cell exclusion forms must produce identical Prism means');

console.log('PASS C09 Box included-data contract: row/column/cell masks, independent owners, JSON recovery, HOT physical coordinates');
