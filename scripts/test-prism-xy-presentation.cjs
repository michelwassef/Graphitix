'use strict';

// SG04: shared native XY visibility + plot-style interpretation. The native
// codec is exercised through the real Prism table importer, not mocked.
const assert = require('node:assert/strict');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const projection = require('../js/shared/prismSemanticProjection.js');
const tableImport = global.Shared.tableImport;
const FIXTURES = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled');
let passed = 0;
async function test(title, fn){
  await fn(); passed++;
  console.log(`PASS ${title}`);
}
async function inspect(filename){
  const { result, errors } = await inspectFile(path.join(FIXTURES, filename));
  assert.deepEqual(errors, []);
  assert.ok(result?.prismStyle, `No native Prism style: ${filename}`);
  return result.prismStyle;
}
const visibility = (style, resolved = tableImport.resolvePrismAxisStyle(style)) =>
  projection.projectXYGraphVisibility({ style, axisStyle: resolved });
const readVisibility = (style, resolved, actual, axisSettings = { gridAxes: actual?.gridAxes || null }) =>
  projection.readXYGraphVisibilityOwner({
    style, axisStyle: resolved, ownerControls: actual, axisSettings
  });
const appearance = series => projection.projectXYSeriesAppearance({
  series, normalizeMarkerShape: tableImport.normalizePrismMarkerShape
});

(async () => {
  await test('reports native divergent marker opacity only for visible outlined markers in ordinary marker components', () => {
    const style = { symbolVisible: true, symbolOutlined: true,
      symbolColor: { opacity: 1 }, symbolBorderColor: { opacity: 0.25 } };
    const limitations = projection.markerOpacityLimitations;
    for(const component of ['box', 'line', 'scatter']){
      assert.equal(limitations([{ style }], component).length, 1);
      assert.deepEqual(limitations([{ style: { ...style, symbolVisible: false } }], component), []);
      assert.deepEqual(limitations([{ style: { ...style, symbolOutlined: false } }], component), []);
      assert.deepEqual(limitations([{ style: { ...style, symbolBorderColor: { opacity: 1 } } }], component), []);
    }
    assert.deepEqual(limitations([{ style }], 'pie'), []);
  });
  await test('reports native violin summary fidelity without misclassifying ordinary box plots', () => {
    assert.equal(projection.graphPresentationLimitations([], 'box', 'violin').length, 1);
    assert.deepEqual(projection.graphPresentationLimitations([], 'box', 'box'), []);
    assert.deepEqual(projection.graphPresentationLimitations([], 'scatter', 'violin'), []);
  });
  const [line, scatter, noLegend] = await Promise.all([
    inspect('line-graph.prism'),
    inspect('scatter-graph.prism'),
    inspect('linear-replicates-individual-1715.prism')
  ]);
  await test('Line/Scatter native visibility uses one partial, frozen contract', () => {
    for(const style of [line, scatter, noLegend]){
      const resolved = tableImport.resolvePrismAxisStyle(style);
      const patch = visibility(style, resolved);
      assert.equal(patch.showGrid, false);
      assert.equal(patch.showFrame, false);
      assert.equal(patch.showLegend, style.legendVisible);
      assert.ok(Object.isFrozen(patch));
      const readback = readVisibility(style, resolved, patch);
      assert.equal(readback.applied.length, 5);
      assert.deepEqual(readback.ambiguous, []);
      assert.ok(readback.applied.every(row => row.evidence.kind === 'owner-state-readback'));
      assert.ok(Object.isFrozen(readback));
    }
    assert.equal(visibility(noLegend).showLegend, false);
    assert.equal(visibility(line).showLegend, true);
  });

  await test('asymmetric Prism grid retains X/Y independently without changing the combined control', () => {
    const style = structuredClone(line);
    style.legendVisible = null;
    style.axisFrameGrid = { showFrame: true, gridAxes: { x: true, y: false } };
    style.cartesianAxisPresentation = { frameStyle: 'plain', axisVisibility: 'both' };
    const resolved = tableImport.resolvePrismAxisStyle(style);
    assert.equal(resolved.showGrid, null);
    const patch = visibility(style, resolved);
    assert.deepEqual(patch, { showGrid: true, gridAxes: { x: true, y: false }, showFrame: true });
    const readback = readVisibility(style, resolved, patch);
    assert.equal(readback.applied.length, 4);
    assert.deepEqual(readback.ambiguous, []);
    const wrongAxis = readVisibility(style, resolved, patch, { gridAxes: { x: false, y: true } });
    assert.equal(wrongAxis.ambiguous.length, 2);
    assert.ok(Object.isFrozen(patch.gridAxes));
    assert.deepEqual(projection.resolveXYGridAxes({ showGrid: true, gridAxes: patch.gridAxes }),
      { x: true, y: false });
    assert.deepEqual(projection.resolveXYGridAxes({ showGrid: false, gridAxes: patch.gridAxes }),
      { x: false, y: false });
    assert.deepEqual(projection.resolveXYGridAxes({ showGrid: true }), { x: true, y: true });
  });

  await test('missing or corrupted actual owner visibility cannot earn applied receipt', () => {
    const resolved = tableImport.resolvePrismAxisStyle(noLegend);
    const receipt = readVisibility(noLegend, resolved, {
      showGrid: true, showFrame: false, showLegend: true
    });
    assert.deepEqual(receipt.applied.map(item => item.targetPath), ['config.showFrame']);
    assert.deepEqual(receipt.ambiguous.map(item => item.targetPath).sort(),
      ['config.showGrid', 'config.showLegend',
        'session.state.axisSettings.gridAxes.x', 'session.state.axisSettings.gridAxes.y']);
    assert.ok(receipt.ambiguous.every(item => item.reason === 'owner-state-mismatch'));
    const missing = readVisibility(noLegend, resolved, {});
    assert.equal(missing.applied.length, 0);
    assert.equal(missing.ambiguous.length, 5);
  });

  await test('absence of optional Prism visibility is not an instruction to reset controls', () => {
    const style = structuredClone(line);
    delete style.legendVisible;
    delete style.cartesianAxisPresentation;
    style.axisFrameGrid = { gridAxes: { x: null, y: null } };
    const patch = visibility(style);
    assert.deepEqual(patch, {});
    assert.deepEqual(readVisibility(style, tableImport.resolvePrismAxisStyle(style),
      { showGrid: false, showFrame: true, showLegend: true }),
      { applied: [], ambiguous: [] });
  });

  await test('native legend and symmetric grid/frame owner receipts reach the fidelity ledger', () => {
    const resolved = tableImport.resolvePrismAxisStyle(noLegend);
    const projected = visibility(noLegend, resolved);
    const readback = readVisibility(noLegend, resolved, projected);
    const receipt = tableImport.createPrismImportReceipt({ applied: readback.applied });
    const ledger = tableImport.buildPrismFieldFidelity(noLegend, { receipt });
    for(const nativePath of ['graph.legendVisible', 'graph.axes.frameGrid.showFrame',
      'graph.axes.frameGrid.gridAxes.x', 'graph.axes.frameGrid.gridAxes.y']){
      const item = ledger.find(row => row.nativePath === nativePath);
      assert.ok(item, `Missing native field ${nativePath}`);
      assert.equal(item.status, 'applied');
      assert.equal(item.appliedValue, false);
      assert.equal(item.rendererEvidence?.kind, 'owner-state-readback');
    }
  });

  await test('plot appearance shares marker, outline, line and transparency conversion', () => {
    for(const style of [line, scatter, noLegend]){
      for(const record of style.seriesStyles){
        const before = structuredClone(record);
        const result = appearance(record);
        assert.equal(result.shape, tableImport.normalizePrismMarkerShape(record.shape));
        assert.equal(result.symbolSize, record.symbolVisible === false ? 0 : Number(record.symbolSize));
        assert.equal(result.markerFill, record.symbolColor?.hex || null);
        assert.equal(result.markerStroke, record.symbolBorderColor?.hex || record.symbolColor?.hex || null);
        assert.equal(result.lineStroke, record.lineColor?.hex || null);
        assert.ok(Object.isFrozen(result));
        assert.deepEqual(record, before);
      }
    }
  });

  await test('present but hidden markers retain zero size, and width zero is distinct from absent', () => {
    const source = { plotObjectId: 18, dataSetId: 'ds', dataSetTitle: 'Same',
      symbolSize: 5, symbolVisible: false, shape: 'triangle-up',
      symbolColor: { hex: '#112233', opacity: 0.25 },
      symbolBorderThickness: { cssPixels: 0 },
      lineColor: { hex: '#334455', opacity: 0.75 },
      lineThickness: { cssPixels: 1.75 } };
    const result = appearance(source);
    assert.equal(result.symbolSize, 0);
    assert.equal(result.shape, 'triangle');
    assert.equal(result.markerAlpha, .75);
    assert.equal(result.lineAlpha, .25);
    assert.equal(result.markerStrokeWidth, 0);
    assert.equal(result.lineStrokeWidth, 1.75);
    assert.equal(appearance({ symbolSize: -1, symbolColor: {}, lineThickness: {} }).symbolSize, null);
  });

  await test('repeated dataset labels never define native plot appearance identity', () => {
    const shared = { dataSetTitle: 'Duplicate label', dataSetId: 'ds:1', shape: 'circle', symbolSize: 4 };
    const first = appearance({ ...shared, plotObjectId: 19, symbolColor: { hex: '#112233' } });
    const second = appearance({ ...shared, plotObjectId: 23, symbolColor: { hex: '#445566' } });
    assert.notEqual(first.markerFill, second.markerFill);
    assert.equal(Object.hasOwn(first, 'plotObjectId'), false);
    assert.equal(Object.hasOwn(second, 'dataSetId'), false);
    // The caller's existing datasetPresentation identity, not a new style
    // record's display label, must decide which plot receives each style.
  });

  await test('bad contracts fail before creating an owner-state patch', () => {
    assert.throws(() => visibility(null), /Decoded Prism/);
    assert.throws(() => visibility({}, null), /Decoded Prism/);
    assert.throws(() => readVisibility(line, {}, null), /owner controls/);
    assert.throws(() => appearance(null), /Decoded Prism series/);
    assert.throws(() => projection.projectXYSeriesAppearance({ series: {}, normalizeMarkerShape: null }),
      /normalizer required/);
  });
  console.log(`SG04 XY graph presentation: ${passed} tests passed.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
