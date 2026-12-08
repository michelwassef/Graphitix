'use strict';

// SG04 E2: source-decoded XY axis settings -> independent component owner
// settings -> readback receipts. Rendering/reopen (E3/E4) must be tested
// separately in Chromium. These tests never construct a mock Prism decoder.
const assert = require('node:assert/strict');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
global.window = global;
require('../js/shared/cartesianLayout.js');
require('../js/shared/chartStyle.js');
const projection = require('../js/shared/prismSemanticProjection.js');
const tableImport = global.Shared.tableImport;
const chartStyle = global.Shared.chartStyle;
const fixtures = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary');
const test = async (name, fn) => {
  await fn();
  console.log(`PASS ${name}`);
};

const createAxisState = component => ({
  color: '#777777', strokeWidth: 1, prismAxisTargetPx: null,
  cartesianFrameLayout: null,
  x: { logBase: 10, tickInterval: null, tickStart: null, autoRangeHint: null,
    majorTickLength: null, notation: 'auto',
    ...(component === 'scatter' ? { logEnabled: false, manualMin: null, manualMax: null } : {}),
    brokenAxis: { enabled: true, segments: [{ start: 1, end: 3 }] } },
  y: { logBase: 10, tickInterval: null, tickStart: null, autoRangeHint: null,
    majorTickLength: null, notation: 'auto',
    ...(component === 'scatter' ? { logEnabled: false, manualMin: null, manualMax: null } : {}),
    brokenAxis: { enabled: false, segments: [] } }
});
const project = (component, currentSettings, axisStyle) => projection.projectXYAxisSettings({
  component, currentSettings, axisStyle,
  normalizeLogBase: chartStyle.normalizeLogBase,
  normalizeAutoRangeHint: chartStyle.axisTicks.normalizeAutoRangeHint
});
const ownerControls = (axisStyle) => ({
  xMin: axisStyle.ranges.x ? String(axisStyle.ranges.x.min) : '',
  xMax: axisStyle.ranges.x ? String(axisStyle.ranges.x.max) : '',
  yMin: axisStyle.ranges.y ? String(axisStyle.ranges.y.min) : '',
  yMax: axisStyle.ranges.y ? String(axisStyle.ranges.y.max) : '',
  logX: axisStyle.scales?.x?.type === 'log',
  logY: axisStyle.scales?.primaryY?.type === 'log'
});
const realStyle = async file => {
  const { result, errors } = await inspectFile(path.join(fixtures, file));
  assert.deepEqual(errors, []);
  assert.ok(result?.prismStyle && result?.prismMeta);
  return result.prismStyle;
};

(async () => {
  const styles = await Promise.all([
    realStyle('v10/controlled/line-graph-mean-reaction-time-line-red.prism'),
    realStyle('v10/controlled/scatter-graph.prism')
  ]);
  await test('existing independent Line/Scatter Prism files share canonical axis projection', () => {
    for(const style of styles.slice(0, 2)){
      const resolved = tableImport.resolvePrismAxisStyle(style);
      for(const component of ['line', 'scatter']){
        const original = createAxisState(component);
        const snapshot = structuredClone(original);
        const state = project(component, original, resolved);
        assert.deepEqual(original, snapshot, 'source owner state must never be mutated');
        assert.equal(state.x.tickInterval, resolved.tickIntervals.x);
        assert.equal(state.y.tickInterval, resolved.tickIntervals.y);
        assert.equal(state.x.tickStart, resolved.autoRanges.x.tickStart);
        assert.equal(state.y.tickStart, resolved.autoRanges.y.tickStart);
        assert.deepEqual(state.x.autoRangeHint,
          chartStyle.axisTicks.normalizeAutoRangeHint(resolved.autoRanges.x));
        assert.deepEqual(state.y.autoRangeHint,
          chartStyle.axisTicks.normalizeAutoRangeHint(resolved.autoRanges.y));
        assert.ok(state.cartesianFrameLayout, 'native geometry must become canonical frame layout');
        assert.equal(Object.hasOwn(state, 'prismFrameGeometry'), false);
        const readback = projection.readXYAxisOwner({
          component, style, axisStyle: resolved, axisSettings: state,
          ...(component === 'line' ? { controls: ownerControls(resolved) } : {})
        });
        assert.equal(readback.ambiguous.length, 0);
        assert.ok(readback.applied.length >= 10);
        assert.ok(readback.applied.every(item => item.evidence.kind === 'owner-state-readback'));
        assert.ok(Object.isFrozen(readback));
      }
    }
  });

  await test('manual bounds remain explicit in Scatter and in Line owner controls', () => {
    const source = structuredClone(styles[0]);
    source.axisRanges.primaryY = { manual: true, min: 1, max: 21,
      majorTickInterval: 5, tickStart: 5 };
    const resolved = tableImport.resolvePrismAxisStyle(source);
    assert.equal(resolved.ranges.y.min, 1);
    assert.equal(resolved.ranges.y.max, 21);
    for(const component of ['line', 'scatter']){
      const state = project(component, createAxisState(component), resolved);
      const controls = ownerControls(resolved);
      assert.equal(state.y.tickInterval, 5);
      assert.equal(state.y.tickStart, 5);
      if(component === 'scatter'){
        assert.equal(state.y.manualMin, 1);
        assert.equal(state.y.manualMax, 21);
      }else{
        assert.equal(controls.yMin, '1');
        assert.equal(controls.yMax, '21');
      }
      const receipt = projection.readXYAxisOwner({ component, style: source,
        axisStyle: resolved, axisSettings: state, controls });
      assert.deepEqual(receipt.ambiguous, []);
      assert.ok(receipt.applied.some(item => item.sourcePath === 'graph.axes.ranges.primaryY.min'));
    }
  });

  await test('automatic Prism bounds are hints, not Scatter manual observation filters', () => {
    const resolved = tableImport.resolvePrismAxisStyle(styles[1]);
    const previous = createAxisState('scatter');
    previous.x.manualMin = 12;
    previous.y.manualMax = 17;
    const next = project('scatter', previous, resolved);
    assert.equal(next.x.manualMin, null);
    assert.equal(next.y.manualMax, null);
    assert.ok(next.x.autoRangeHint);
    assert.ok(next.y.autoRangeHint);
    assert.equal(previous.x.manualMin, 12);
    assert.equal(previous.y.manualMax, 17);
  });

  await test('one owner can never mutate another owner or the decoded native style', () => {
    const resolved = tableImport.resolvePrismAxisStyle(styles[0]);
    const pristine = structuredClone(resolved);
    const a = createAxisState('scatter');
    const b = createAxisState('scatter');
    const importedA = project('scatter', a, resolved);
    const importedB = project('scatter', b, resolved);
    importedA.x.brokenAxis.segments[0].start = 999;
    importedA.x.autoRangeHint.min = -999;
    if(importedA.cartesianFrameLayout) importedA.cartesianFrameLayout.baselineMargins.left = -999;
    assert.equal(a.x.brokenAxis.segments[0].start, 1);
    assert.equal(b.x.brokenAxis.segments[0].start, 1);
    assert.equal(importedB.x.brokenAxis.segments[0].start, 1);
    assert.notEqual(importedB.x.autoRangeHint.min, -999);
    assert.notEqual(importedB.cartesianFrameLayout?.baselineMargins.left, -999);
    assert.deepEqual(resolved, pristine);
  });

  await test('missing/mismatched owner fields never get E2 applied receipts', () => {
    const style = styles[0];
    const resolved = tableImport.resolvePrismAxisStyle(style);
    const settings = project('scatter', createAxisState('scatter'), resolved);
    settings.y.tickInterval += 1;
    settings.prismAxisTargetPx = { ...settings.prismAxisTargetPx, x: -5 };
    const result = projection.readXYAxisOwner({ component: 'scatter', style,
      axisStyle: resolved, axisSettings: settings });
    assert.ok(result.ambiguous.some(item => item.sourcePath === 'graph.axes.ranges.primaryY.majorTickInterval'));
    assert.ok(result.ambiguous.some(item => item.sourcePath === 'graph.axes.geometry.x.cssPixelsAt96Dpi'));
    assert.ok(!result.applied.some(item => item.sourcePath === 'graph.axes.ranges.primaryY.majorTickInterval'));
    assert.ok(result.ambiguous.every(item => item.reason === 'owner-state-mismatch'));
  });

  await test('different log bases and notation use existing canonical normalizers', () => {
    const style = structuredClone(styles[0]);
    style.axisScales.primaryY = { code: 1, type: 'log', base: 2 };
    style.axisRanges.primaryY = { manual: true, min: 1, max: 4,
      majorTickInterval: 1, tickStart: 2 };
    style.axisNumberFormats = { ...(style.axisNumberFormats || {}),
      primaryY: { notation: 'scientific' } };
    const resolved = tableImport.resolvePrismAxisStyle(style);
    assert.deepEqual([resolved.ranges.y.min, resolved.ranges.y.max], [2, 16]);
    for(const component of ['scatter', 'line']){
      const projected = project(component, createAxisState(component), resolved);
      assert.equal(projected.y.logBase, 2);
      assert.equal(projected.y.tickStart, 4);
      assert.equal(projected.y.notation, 'scientific');
      if(component === 'scatter'){
        assert.equal(projected.y.logEnabled, true);
        assert.equal(projected.y.manualMin, 2);
        assert.equal(projected.y.manualMax, 16);
      }
      const receipt = projection.readXYAxisOwner({ component, style, axisStyle: resolved,
        axisSettings: projected, controls: ownerControls(resolved) });
      assert.deepEqual(receipt.ambiguous, []);
    }
  });

  await test('unsupported families and bad owner contracts fail before modifying state', () => {
    const source = createAxisState('scatter');
    const original = structuredClone(source);
    assert.throws(() => project('pie', source, {}), /Line or Scatter/);
    assert.throws(() => project('scatter', null, {}), /Owning XY/);
    assert.throws(() => projection.projectXYAxisSettings({ component: 'scatter',
      currentSettings: source, axisStyle: {}, normalizeLogBase: null,
      normalizeAutoRangeHint: () => null }), /normalizer required/);
    assert.throws(() => projection.readXYAxisOwner({ component: 'line', style: {},
      axisStyle: {}, axisSettings: source }), /Line owner controls/);
    assert.deepEqual(source, original);
  });

  console.log('SG04 XY owner projection: 7 tests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
