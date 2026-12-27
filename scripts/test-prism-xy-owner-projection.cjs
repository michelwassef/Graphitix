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
require('../js/shared/lineOverlayModel.js');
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
    for(const component of ['line', 'scatter']){
      const a = createAxisState(component);
      const b = createAxisState(component);
      const originalA = structuredClone(a);
      const originalB = structuredClone(b);
      // A graph without a native break must clear the former owner's break.
      assert.equal(resolved.brokenAxis?.x?.enabled === true, false);
      const unbroken = project(component, a, resolved);
      assert.deepEqual(unbroken.x.brokenAxis, { enabled: false, segments: [] });
      // Exercise an authored, decoded-axis input separately from the
      // unbroken native fixture, so the clone test never relies on stale state.
      const withBreak = { ...resolved, brokenAxis: {
        ...resolved.brokenAxis,
        x: { enabled: true, segments: [{ start: 2, end: 4 }] }
      } };
      const originalDecoded = structuredClone(withBreak);
      const importedA = project(component, a, withBreak);
      const importedB = project(component, b, withBreak);
      importedA.x.brokenAxis.segments[0].start = 999;
      importedA.x.autoRangeHint.min = -999;
      if(importedA.cartesianFrameLayout) importedA.cartesianFrameLayout.baselineMargins.left = -999;
      assert.deepEqual(a, originalA);
      assert.deepEqual(b, originalB);
      assert.equal(importedB.x.brokenAxis.segments[0].start, 2);
      assert.notEqual(importedB.x.autoRangeHint.min, -999);
      assert.notEqual(importedB.cartesianFrameLayout?.baselineMargins.left, -999);
      assert.deepEqual(withBreak, originalDecoded);
    }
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

  await test('regression overlay receipts acknowledge exact owner leaves without default or unknown claims', () => {
    const style = {
      regressionTrendAppearance: { color: '#000000', thickness: 2.8744, transparency: 0, colorIntent: 'explicit', pattern: 'solid' },
      regressionConfidenceAppearance: { boundaryMode: 'curves', boundaryColor: '#000000',
        boundaryTransparency: 0, boundaryVisible: true, fillVisible: false, thickness: 1.9168, pattern: 'dotted' },
      regressionDisplaySupport: { mode: 'fitted' }
    };
    for(const component of ['line', 'scatter']){
      const overlayStyles = {
        trend: { ...style.regressionTrendAppearance },
        confidence: { ...style.regressionConfidenceAppearance, color: component === 'line' ? 'auto' : '#4daf4a', transparency: 85 },
        displaySupport: { ...style.regressionDisplaySupport },
        ...(component === 'line' ? { bySeries: {} } : {})
      };
      const before = structuredClone(overlayStyles);
      const receipt = projection.readXYRegressionOverlayOwner({ style, overlayStyles });
      assert.equal(receipt.applied.length, 13);
      assert.deepEqual(receipt.ambiguous, []);
      const rows = tableImport.buildPrismFieldFidelity(style, {
        receipt: tableImport.createPrismImportReceipt({ ownerTabId: component, ...receipt }),
        targetOwnerTabId: component
      });
      assert.equal(rows.length, 13);
      for(const row of rows){
        assert.equal(row.status, 'applied');
        assert.equal(row.appliedValue, row.decodedValue);
        assert.equal(row.targetOwnerTabId, component);
        assert.match(row.GraphitixConfigPath, /^config[.]overlayStyles[.]/);
      }
      assert.deepEqual(overlayStyles, before);
      const wrong = structuredClone(overlayStyles);
      wrong.confidence.fillVisible = true;
      delete wrong.trend.transparency;
      wrong.displaySupport.mode = 'axis';
      const rejected = projection.readXYRegressionOverlayOwner({ style, overlayStyles: wrong });
      assert.equal(rejected.applied.length, 10);
      assert.equal(rejected.ambiguous.length, 3);
      assert(rejected.ambiguous.every(field => field.reason === 'owner-state-mismatch'));
      const unknown = { ...style, regressionTrendAppearance: { ...style.regressionTrendAppearance, unknownField: 1 } };
      const unknownRows = tableImport.buildPrismFieldFidelity(unknown, {
        receipt: projection.readXYRegressionOverlayOwner({ style: unknown, overlayStyles })
      });
      assert.equal(unknownRows.find(row => row.nativePath.endsWith('.unknownField')).status, 'unsupported');
      const absent = projection.readXYRegressionOverlayOwner({ style, overlayStyles: {} });
      assert.equal(absent.applied.length, 0);
      assert.equal(absent.ambiguous.length, 13);
      assert.deepEqual(projection.readXYRegressionOverlayOwner({ style: {}, overlayStyles }), { applied: [], ambiguous: [] });
    }
  });

  await test('shared regression overlay projection preserves ordinary owner defaults and decoded precedence', () => {
    const model = global.Shared.lineOverlayModel;
    const currentStyles = {
      trend: { color: '#112233', thickness: 3, colorIntent: 'explicit' },
      confidence: { boundaryColor: '#225588', boundaryVisible: false },
      bySeries: { A: { trend: { color: '#445566', thickness: 4 } } },
      displaySupport: { mode: 'axis' }
    };
    const before = structuredClone(currentStyles);
    const projectOverlays = (style, options = {}) => projection.projectXYRegressionOverlayStyles({
      style, currentStyles,
      normalizeStyles: model.sanitizeLineOverlayStylesMap,
      normalizeEntry: model.sanitizeLineOverlayStyleEntry,
      ...options
    });
    assert.equal(projectOverlays({}), null);
    assert.equal(projectOverlays({ regressionDisplaySupport: { mode: 'custom', minX: 4, maxX: 1 } }), null);
    const projected = projectOverlays({
      regressionTrendAppearance: { thickness: 2, pattern: 'solid' },
      regressionConfidenceAppearance: { boundaryVisible: true, pattern: 'dotted' },
      regressionDisplaySupport: { mode: 'fitted' }
    }, { commonFitThickness: 6, legacyTrendAppearance: { color: '#abcdef' } });
    assert.equal(projected.trend.color, '#112233');
    assert.equal(projected.trend.thickness, 2);
    assert.equal(projected.trend.pattern, 'solid');
    assert.equal(projected.confidence.boundaryColor, '#225588');
    assert.equal(projected.confidence.boundaryVisible, true);
    assert.equal(projected.confidence.pattern, 'dotted');
    assert.deepEqual(projected.bySeries, model.sanitizeLineOverlayStylesMap(currentStyles).bySeries);
    assert.deepEqual(projected.displaySupport, { mode: 'fitted' });
    const legacy = projectOverlays({}, {
      commonFitThickness: 6, legacyTrendAppearance: { color: '#abcdef' }
    });
    assert.equal(legacy.trend.color, '#abcdef');
    assert.equal(legacy.trend.thickness, 3);
    assert.deepEqual(legacy.displaySupport, { mode: 'axis' });
    assert.equal(projectOverlays({}, { commonFitThickness: 6 }).trend.thickness, 6);
    assert.deepEqual(currentStyles, before);
  });

  console.log('SG04 XY owner projection: 9 tests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
