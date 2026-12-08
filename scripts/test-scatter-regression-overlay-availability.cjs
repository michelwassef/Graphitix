'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Execute the production availability logic, not a rewritten implementation.
const source = fs.readFileSync(path.resolve(__dirname, '../js/components/scatter.js'), 'utf8');
const start = source.indexOf('    function setScatterOverlayInputDisabled(input, disabled, message, options = {}){');
const end = source.indexOf('    function scatterStatsPanelHasRenderedResults(', start);
assert.ok(start > 0 && end > start, 'production overlay controls are present');

const controls = Object.fromEntries([
  'scatterShowLine', 'scatterShowPlotStats', 'scatterShowCI', 'scatterShowPI'
].map(id => {
  const label = { title: '', classList: { toggle() {} } };
  return [id, { id, disabled: false, checked: false, title: '',
    closest(selector) { return selector === 'label' ? label : null; } }];
}));
let graphType = 'scatter';
let viewMode = '2d';
let points = [];
let statsReady = false;
let computationPending = false;
let completedStats = null;
let restorePending = null;
let activeContextVersion = 1;
let ownerContextVersion = 1;
let controlSignature = 'current-controls';
let savedControlSignature = 'current-controls';
const scope = {
  getScatterNodeById(id) { return id === 'scatterGraphType' ? { value: graphType } : id === 'scatterViewMode' ? {value: viewMode} : controls[id] || null; },
  scatterGraphTypeSelect: null,
  scatterViewMode: null,
  scatterCurrentGraphType: 'scatter',
  scatterShowLine: null,
  scatterShowPlotStats: null,
  scatterShowCI: null,
  scatterShowPI: null,
  scatterState: { preserveOverlayToggleState: false, viewMode: '2d' },
  getActiveScatterSessionForState() { return { state: { stats: { precomputedStats: completedStats, restorePending, contextVersion: ownerContextVersion, precomputedSignature: savedControlSignature } } }; },
  normalizeScatterOwnedStatsState(value) { return value; },
  getScatterStatsRuntime() { return { context: { points, version: activeContextVersion }, computationPending }; },
  scatterHasComputedStats() { return statsReady; },
  getScatterStatsControlSignature() { return controlSignature; },
  buildScatterStatsSignature() { throw new Error('overlay controls must not serialize statistical observations'); },
  Shared: { checkboxDropdown: { sync() {} } },
  console: { debug() {} }
};
vm.createContext(scope);
const helperStart = source.indexOf('    function scatterHasDrawableRegression(stats){');
assert.ok(helperStart > 0 && helperStart < start);
vm.runInContext(`${source.slice(helperStart, end)}\nthis.sync = syncScatterOverlayControlAvailability;`, scope);

function state(name) { return controls[name].disabled; }
function reset() { for (const value of Object.values(controls)) { value.checked = false; } }

// Empty scatter plots cannot request a regression from absent data.
scope.sync();
assert.equal(state('scatterShowLine'), true);
assert.equal(state('scatterShowPlotStats'), true);

// Two points cannot satisfy the statistics engine's three-pair requirement.
points = [{ x: 1, y: 3 }, { x: 2, y: 5 }];
scope.sync();
assert.equal(state('scatterShowLine'), true);

// Even with enough points, the trend line requires an existing calculated regression.
points = [{ x: 1, y: 3 }, { x: 2, y: 5 }, { x: 3, y: 6 }];
scope.sync();
assert.equal(state('scatterShowLine'), true);
assert.equal(state('scatterShowPlotStats'), true);
assert.match(controls.scatterShowLine.title, /Calculate a regression model/);
assert.equal(controls.scatterShowLine.checked, false);
assert.equal(state('scatterShowCI'), true);

// Once the ordinary engine has computed statistics, results-dependent controls unlock.
statsReady = true;
completedStats = { groupedSeriesStats: [
  { id:'group:0', stats:{ regression:null } },
  { id:'group:1', stats:{ regression:null } }
] };
scope.sync();
assert.equal(state('scatterShowLine'), true, 'a completed analysis without fitted models cannot draw a trend line');
assert.equal(state('scatterShowPlotStats'), false, 'completed association-only statistics can still be reported');
restorePending = { precomputedStats: completedStats };
scope.sync();
assert.equal(state('scatterShowPlotStats'), true, 'unvalidated restore must not enable statistics overlays');
restorePending = null;
savedControlSignature = 'obsolete-controls';
scope.sync();
assert.equal(state('scatterShowPlotStats'), true, 'old analysis controls invalidate overlay availability');
savedControlSignature = controlSignature;
activeContextVersion = 0;
scope.sync();
assert.equal(state('scatterShowPlotStats'), true, 'an obsolete owner context cannot enable overlays');
activeContextVersion = ownerContextVersion;
completedStats.groupedSeriesStats[1].stats.regression = { mode:'linear' };
scope.sync();
assert.equal(state('scatterShowLine'), false);
assert.equal(state('scatterShowPlotStats'), false);
assert.equal(state('scatterShowCI'), true, 'intervals require the trend line to be selected');
assert.equal(state('scatterShowPI'), true);
controls.scatterShowLine.checked = true;
scope.sync();
assert.equal(state('scatterShowCI'), false);
assert.equal(state('scatterShowPI'), false);

// A running computation temporarily prevents a second request without discarding
// the requested trend or interval selections.
controls.scatterShowCI.checked = true;
computationPending = true;
scope.sync();
assert.equal(state('scatterShowLine'), true);
assert.equal(controls.scatterShowLine.checked, true);
assert.equal(controls.scatterShowCI.checked, true);
computationPending = false;
scope.sync();
assert.equal(state('scatterShowLine'), false);
assert.equal(controls.scatterShowCI.checked, true);

// 3D plots cannot show two-dimensional regression overlays.
viewMode = '3d';
scope.sync();
assert.equal(state('scatterShowLine'), false, 'a requested but disallowed 3D view still uses the effective 2D graph');
scope.scatterState.viewMode = '3d';
scope.sync();
assert.equal(state('scatterShowLine'), true);
assert.equal(state('scatterShowPlotStats'), true);
viewMode = '2d';
scope.scatterState.viewMode = '2d';
scope.sync();
assert.equal(state('scatterShowLine'), false);

// Non-scatter plot types retain the existing disabled/cleared behavior.
graphType = 'volcano';
scope.sync();
assert.equal(state('scatterShowLine'), true);
assert.equal(controls.scatterShowLine.checked, false);
assert.equal(controls.scatterShowCI.checked, false);
reset();

// Exercise the real registered checkbox handler. Only the explicit Calculate
// statistics button may start regression computation.
const eventStart = source.indexOf("bindScatterControlListener(scatterShowLine, 'change', 'showLine', ()=>{");
assert.ok(eventStart > 0, 'production trend-line change listener exists');
const callbackStart = source.indexOf('()=>{', eventStart);
let level = 0;
let callbackEnd = -1;
for(let i = callbackStart + 3; i < source.length; i += 1){
  if(source[i] === '{') level += 1;
  else if(source[i] === '}'){
    level -= 1;
    if(level === 0){ callbackEnd = i + 1; break; }
  }
}
assert.ok(callbackEnd > callbackStart);
const interaction = { checked: true };
const calls = { sync: 0, compute: 0, redraw: 0 };
const eventScope = {
  scatterShowLine: interaction,
  updateCIEnabled(){ calls.sync += 1; },
  scatterHasComputedStats(){ return false; },
  handleScatterStatsComputeClick(){ calls.compute += 1; },
  scheduleActiveScatterDraw(){ calls.redraw += 1; },
  additionalLineControls: null,
  resolveScatterToolbarHost(){ return null; },
  resetScatterDualHostLayout(){},
  global: { document: null }
};
vm.createContext(eventScope);
const callback = vm.runInContext(`(${source.slice(callbackStart, callbackEnd)})`, eventScope);
callback();
assert.equal(calls.sync, 1);
assert.equal(calls.compute, 0, 'trend checkbox must never run statistics');
assert.equal(calls.redraw, 1, 'trend checkbox redraws using existing results');
interaction.checked = false;
callback();
assert.equal(calls.compute, 0, 'disabling the trend does not calculate');
assert.equal(calls.redraw, 2, 'disabling a trend redraws the chart');

console.log('PASS: trend-line gating requires a renderable fit, analysis-only reports remain available; toggling never computes; 3D projection');
