'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { Blob } = require('node:buffer');
const { makeNativeXYGridFixture } = require('./prism-xy-grid-fixture.cjs');
const projection = require('../js/shared/prismSemanticProjection.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const tableImport = global.Shared.tableImport;
const FILES = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled');

async function inspectBytes(bytes, filename){
  const errors = [];
  const file = Object.assign(new Blob([bytes]), { name: filename });
  const result = await tableImport.openFile({ files: [file], dataset: {} }, {
    inspectPrismOnly: true, suppressPrismBatch: true, onError: (_error, message) => errors.push(message)
  });
  assert.deepEqual(errors, []);
  assert.ok(result?.prismStyle);
  return result.prismStyle;
}

(async()=>{
  let passes = 0;
  for(const fixture of ['line-graph.prism', 'scatter-graph.prism']){
    const base = path.join(FILES, fixture);
    const original = (await inspectFile(base)).result.prismStyle;
    assert.deepEqual(original.axisFrameGrid.gridAxes, { x: false, y: false });
    for(const axes of [{ x: true, y: false }, { x: false, y: true },
      { x: true, y: true }, { x: false, y: false }]){
      const { bytes, before, after } = await makeNativeXYGridFixture(base, axes);
      assert.deepEqual(before, { x: false, y: false });
      assert.deepEqual(after, axes);
      const imported = await inspectBytes(bytes, fixture);
      assert.deepEqual(imported.axisFrameGrid.gridAxes, axes);
      const resolved = tableImport.resolvePrismAxisStyle(imported);
      const visibility = projection.projectXYGraphVisibility({ style: imported, axisStyle: resolved });
      assert.deepEqual(visibility.gridAxes, axes);
      assert.equal(visibility.showGrid, axes.x || axes.y);
      for(const component of ['scatter', 'line']){
        const initial = { strokeWidth: 1, gridAxes: null, x: {}, y: {} };
        const projected = projection.projectXYAxisSettings({ component,
          currentSettings: initial, axisStyle: resolved,
          normalizeLogBase: value => value || 10,
          normalizeAutoRangeHint: value => value || null });
        assert.deepEqual(projected.gridAxes, axes);
        const receipt = projection.readXYGraphVisibilityOwner({ style: imported,
          axisStyle: resolved,
          ownerControls: { showGrid: visibility.showGrid, showFrame: visibility.showFrame, showLegend: visibility.showLegend },
          axisSettings: projected });
        assert.deepEqual(receipt.ambiguous, []);
        assert.ok(receipt.applied.some(row => row.targetPath === 'session.state.axisSettings.gridAxes.x'));
        assert.ok(receipt.applied.some(row => row.targetPath === 'session.state.axisSettings.gridAxes.y'));
      }
      passes++;
    }
  }
  assert.deepEqual(projection.resolveXYGridAxes({ showGrid: true, gridAxes: { x: true, y: false } }),
    { x: true, y: false });
  assert.deepEqual(projection.resolveXYGridAxes({ showGrid: false, gridAxes: { x: true, y: false } }),
    { x: false, y: false });
  assert.deepEqual(projection.resolveXYGridAxes({ showGrid: true, gridAxes: null }),
    { x: true, y: true });
  const replaced = projection.projectXYAxisSettings({
    component: 'line', currentSettings: { gridAxes: { x: true, y: false }, x: {}, y: {} },
    axisStyle: {}, normalizeLogBase: base => base || 10,
    normalizeAutoRangeHint: hint => hint || null
  });
  assert.equal(replaced.gridAxes, null, 'a replacement import cannot retain the prior native grid override');
  assert.equal(projection.normalizeXYGridAxes({ x: true }), null);
  await assert.rejects(() => makeNativeXYGridFixture(path.join(FILES, 'line-graph.prism'),
    { x: 'true', y: false }), TypeError);
  console.log(`PASS ${passes} native XY-grid synthetic fixtures, full import and independent E1/E2 contracts`);
})().catch(error=>{ console.error(error); process.exitCode = 1; });
