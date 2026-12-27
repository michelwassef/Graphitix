#!/usr/bin/env node
'use strict';
// Pure shared-layout contract: a Prism axis-length hint is one-shot geometry,
// never license to resize another owner or overwrite a native source record.
const assert = require('node:assert/strict');
global.window = global;
require('../js/shared/cartesianLayout.js');
const cartesian = global.Shared.cartesianLayout;
const ownerA = { tabId: 'xy-a', component: 'scatter' };
const ownerB = { tabId: 'xy-b', component: 'scatter' };
const frame = { width: 500, height: 360 };
const plan = cartesian.planCartesianLayout({
  owner: ownerA, userFrame: frame,
  baselineMargins: { top: 40, right: 30, bottom: 60, left: 70 },
  minimumPlot: { width: 20, height: 20 }
});
assert.deepEqual(plan.axisLengths, { x: 400, y: 260 });
const svgBox = {
  dataset: { graphWidthPx: '500', graphHeightPx: '360' },
  style: { width: '500px', height: '360px' },
  getBoundingClientRect: () => ({ width: 500, height: 360 })
};
const calls = [];
global.Shared.applyResizableBoxSize = (_svg, props) => {
  assert.equal(_svg, svgBox);
  calls.push(props);
  return { baseWidth: props.width, baseHeight: props.height };
};
const fit = (target, options = {}) => cartesian.applyAxisLengthTarget({
  owner: ownerA, plan, target, frame, svgBox, reason: 'test-native-axis-target',
  ...options
});
assert.equal(fit({ x: 440, y: 280 }, { owner: ownerB }), 'pending',
  'another tab cannot resize an active owner');
assert.equal(fit({ x: 440, y: 280 }, { owner: {tabId:'xy-a',component:'line'} }), 'pending',
  'another component cannot reuse the plan');
assert.equal(calls.length, 0);
assert.equal(fit({ x: 0, y: 280 }), 'invalid');
assert.equal(fit({ x: Number.NaN, y: 280 }), 'invalid');
assert.equal(fit({ x: 19, y: 280 }), 'invalid',
  'geometry below the renderer minimum cannot be satisfied by another redraw');
assert.equal(fit({ x: 440, y: 280 }, { svgBox: null }), 'pending',
  'missing DOM measurement must not consume valid pending geometry');
assert.equal(calls.length, 0);
assert.equal(fit({ x: 400, y: 260 }), 'settled');
assert.equal(calls.length, 0);
assert.equal(fit({ x: 440, y: 280 }), 'applied');
assert.equal(calls.length, 1);
assert.deepEqual(calls[0], {
  axis: 'both', width: 540, height: 380, forceExact: true, requireExactFrame: true,
  preserveAspectLock: true, updateAspectRatio: true,
  updateDefaults: false, authorityMode: 'transient',
  suppressOnResize: true, reason: 'test-native-axis-target'
});
global.Shared.applyResizableBoxSize = () => false;
assert.equal(fit({ x: 440, y: 280 }), 'pending',
  'failed resizer write cannot consume pending geometry');
assert.equal(calls.length, 1);
console.log('PASS Prism axis target: owner isolation, invalid/pending/settled/applied states, resizer settings');
