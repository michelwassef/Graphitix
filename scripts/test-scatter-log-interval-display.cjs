'use strict';
const assert = require('node:assert/strict');

global.window = global;
global.Shared = {};
global.Components = {};
global.Main = {};
require('../js/shared/componentLifecycle.js');
require('../js/shared/chartStyle.js');
require('../js/shared/summaryData.js');
require('../js/shared/workspaceToolbar.js');
require('../js/components/scatter.js');
const { projectErrorIntervals, resolveLogDisplayBounds } = Components.scatter.__testHooks;
const axes = (x, y, base = 10) => [
  { field: 'x', enabled: !!x, policy: x, base },
  { field: 'y', enabled: !!y, policy: y, base }
];
const raw = Object.freeze({ x: 2, y: 8, xLower: 0, xUpper: 8, lower: 2, upper: 32,
  xReplicateCount: 3, replicateCount: 3 });
const rawBounds = { xMin: 0, xMax: 8, yMin: 2, yMax: 32 };
const centerBounds = { xMin: 2, xMax: 2, yMin: 8, yMax: 8 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

// A zero bound is valid for log+1, not for unshifted log; the midpoint
// and both interval endpoints must use exactly the same coordinate system.
for (const base of [2, 10]) {
  const displayAxes = axes('offset', 'offset', base);
  const projected = projectErrorIntervals(raw, displayAxes, true);
  near(projected.x.lower, 0);
  near(projected.x.upper, Math.log(9) / Math.log(base));
  near(projected.y.lower, Math.log(3) / Math.log(base));
  near(projected.y.upper, Math.log(33) / Math.log(base));
  assert.deepEqual(resolveLogDisplayBounds([raw], displayAxes, true).bounds, rawBounds);
}
assert.deepEqual(projectErrorIntervals(raw, axes('hide', null), true), { x: null, y: { lower: 2, upper: 32 } });
assert.deepEqual(resolveLogDisplayBounds([raw], axes('hide', null), true).bounds,
  { xMin: 2, xMax: 2, yMin: 2, yMax: 32 });
assert.deepEqual(resolveLogDisplayBounds([raw], axes(null, 'hide'), true).bounds, rawBounds);
assert.deepEqual(resolveLogDisplayBounds([raw], axes('offset', 'hide'), false).bounds, centerBounds);
for (const flags of [{ isGroupedReplicatePoint: true }, { prismErrorBars: false }]) {
  const point = { ...raw, ...flags };
  assert.deepEqual(projectErrorIntervals(point, axes('offset', 'hide'), true), { x: null, y: null });
  assert.deepEqual(resolveLogDisplayBounds([point], axes('offset', 'hide'), true).bounds, centerBounds);
}
const invalid = { ...raw, xLower: -1, lower: -2 };
assert.deepEqual(projectErrorIntervals(invalid, axes('offset', 'offset'), true), { x: null, y: null });
assert.deepEqual(resolveLogDisplayBounds([invalid], axes('offset', 'offset'), true).bounds, centerBounds);
const hidden = { ...raw, x: -2, lower: 1, upper: 10000 };
assert.deepEqual(resolveLogDisplayBounds([raw, hidden], axes('offset', 'offset'), true),
  { points: [raw], bounds: rawBounds });
assert.deepEqual(resolveLogDisplayBounds([hidden], axes('offset', null), true),
  { points: [], bounds: { xMin: 1, xMax: 10, yMin: 1, yMax: 10 } });
// Entered summary bounds do not need a raw replicate count.
const summary = { x: 2, y: 8, lower: 2, upper: 32, uncertaintyStatus: 'valid' };
assert.deepEqual(resolveLogDisplayBounds([summary], axes(null, 'hide'), true).bounds,
  { xMin: 2, xMax: 2, yMin: 2, yMax: 32 });
assert.deepEqual(projectErrorIntervals({ ...summary, uncertaintyStatus: 'missing' }, axes(null, 'hide'), true),
  { x: null, y: null });
assert.deepEqual(projectErrorIntervals({ ...raw, xReplicateCount: 1, replicateCount: 1 }, axes(null, 'hide'), true),
  { x: null, y: null });
// The result retains original points and never rewrites data or intervals.
assert.equal(resolveLogDisplayBounds([raw], axes('offset', 'offset'), true).points[0], raw);
console.log('Scatter log interval display: projection, visibility, raw extents and domain checks passed.');

// Exercise the real render worker in a separate worker-like realm with the
// actual importScripts dependency; the worker must share the same transform.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const workerDir = path.resolve(__dirname, '../js/workers');
const worker = vm.createContext({ console });
worker.self = worker;
worker.importScripts = url => vm.runInContext(fs.readFileSync(path.resolve(workerDir, url), 'utf8'), worker);
let response;
worker.postMessage = value => { response = value; };
worker.importScripts('scatter.worker.js');
for (const base of [2, 10]) {
  for (const policy of ['offset', 'hide']) {
    const point = { x: policy === 'offset' ? 0 : 1, y: 7 };
    worker.onmessage({ data: { id: 1, action: 'scatter-render', payload: {
      points: [point], logX: true, logY: true,
      logBaseX: base, logBaseY: base, logPolicyX: policy, logPolicyY: policy,
      xScale: { min: 0, max: 4 }, yScale: { min: 0, max: 4 }, plotW: 100, plotH: 100
    } } });
    assert.equal(response.ok, true, response.error);
    const expectedX = Shared.chartStyle.projectLogCoordinate(point.x, base, policy);
    const expectedY = Shared.chartStyle.projectLogCoordinate(point.y, base, policy);
    near(response.result.geometry.xv[0], expectedX);
    near(response.result.geometry.yv[0], expectedY);
    near(response.result.geometry.cx[0], 25 * expectedX);
    near(response.result.geometry.cy[0], 100 - 25 * expectedY);
  }
}
console.log('Scatter render worker: shared log projection and pixel geometry passed.');
