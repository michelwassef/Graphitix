'use strict';
// Exercise the production context builder, not a parallel implementation.
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
require('../js/shared/componentLifecycle.js');
require('../js/shared/chartStyle.js');
require('../js/shared/regression.js');
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
const build = Components.scatter.__testHooks.buildStatsContextPayload;
const mixed = [
  { x: 1, y: 12, label: 'Mean', series: 'Mean', replicates: [10, 14], isGroupedReplicatePoint: false },
  { x: 2, y: 20, label: 'Mean', series: 'Mean', replicates: [18, 22], isGroupedReplicatePoint: false },
  { x: 1, y: 3, label: 'Individual', series: 'Individual', isGroupedReplicatePoint: true },
  { x: 1, y: 5, label: 'Individual', series: 'Individual', isGroupedReplicatePoint: true },
  { x: 2, y: 7, label: 'Individual', series: 'Individual', isGroupedReplicatePoint: true }
];
const grouped = build({ points: mixed, groupedScatterActive: true, tabId: 'tab-A' });
assert.equal(grouped.tabId, 'tab-A');
assert.equal(grouped.points.length, 7);
assert.deepEqual(JSON.parse(JSON.stringify(Array.from(grouped.groupedSeries, group => [group.label, group.points.map(p => p.y)]))), [
  ['Mean', [10, 14, 18, 22]],
  ['Individual', [3, 5, 7]]
]);
const allIndividual = build({ points: mixed.slice(2), groupedScatterActive: true });
assert.equal(allIndividual.points.length, 3);
const allSummary = build({ points: mixed.slice(0, 2), groupedScatterActive: true });
assert.deepEqual(Array.from(allSummary.points, point => point.y), [10, 14, 18, 22]);
const ungrouped = build({ points: mixed, groupedScatterActive: false });
assert.equal(ungrouped.points.length, mixed.length);
assert.equal(ungrouped.groupedSeries.length, 0);
console.log('PASS: grouped summary markers expand to raw replicates; mixed series, tab id and ungrouped data preserved');
