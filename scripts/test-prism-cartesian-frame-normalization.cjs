#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
global.window = global;
require('../js/shared/cartesianLayout.js');
require('../js/shared/chartStyle.js');
const semantic = require('../js/shared/prismSemanticProjection.js');
const capabilities = require('../js/shared/prismCapabilities.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const layout = global.Shared.cartesianLayout;
const fixtures = path.join(__dirname, '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled');

(async () => {
  for(const file of ['line-graph-mean-reaction-time-line-red.prism',
                      'scatter-graph.prism', 'individual-baseline.prism']){
    const { result, errors } = await inspectFile(path.join(fixtures, file));
    assert.deepEqual(errors, [], `${file}: native import errors`);
    const native = global.Shared.tableImport.resolvePrismAxisStyle(result.prismStyle).graphFrame;
    assert.equal(native.confidence, 'axis-cross-referenced');
    const snapshot = structuredClone(native);
    const frame = layout.resolveEditableFrameLayout(native);
    const legacy = layout.resolveImportedFrameLayout(native);
    assert.ok(frame && frame.version === 1);
    assert.deepEqual(frame.baselineMargins, legacy.baselineMargins);
    assert.deepEqual(frame.axisFrameModel, legacy.axisFrameModel);
    assert.deepEqual(frame.legendOffset, legacy.source.legend);
    assert.equal(Object.hasOwn(frame, 'source'), false,
      'native-only provenance must not become editor layout data');
    assert.equal(Object.hasOwn(frame, 'confidence'), false);
    assert.deepEqual(layout.resolveEditableFrameLayout(frame), frame,
      'canonical record must survive save/reopen normalization unchanged');
    frame.baselineMargins.left += 2;
    assert.deepEqual(native, snapshot, 'editor layout may not mutate source geometry');
    const other = layout.resolveEditableFrameLayout(native);
    assert.notEqual(other.baselineMargins.left, frame.baselineMargins.left,
      'independent owners may not share frame objects');
    const legendFromRaw = layout.resolveImportedLegendPosition(legacy, { x: 5, y: 3, width: 100, height: 60 }, null);
    const legendFromOwner = layout.resolveImportedLegendPosition(other, { x: 5, y: 3, width: 100, height: 60 }, null);
    assert.deepEqual(legendFromOwner, legendFromRaw, 'legend offsets preserve native visual layout');
    if(file.includes('line-') || file.includes('scatter-')){
      const next = semantic.projectXYAxisSettings({
        component: 'scatter', axisStyle: global.Shared.tableImport.resolvePrismAxisStyle(result.prismStyle),
        currentSettings: { x: {}, y: {} },
        normalizeLogBase: global.Shared.chartStyle.normalizeLogBase,
        normalizeAutoRangeHint: global.Shared.chartStyle.axisTicks.normalizeAutoRangeHint
      });
      assert.deepEqual(next.cartesianFrameLayout, other,
        'Prism importer must produce the same ordinary Cartesian owner geometry');
      assert.equal(Object.hasOwn(next, 'prismFrameGeometry'), false);
    }
  }
  assert.equal(layout.resolveEditableFrameLayout({ baselineMargins: { top: -1 } }), null,
    'corrupt frame layouts must not become editor state');
  assert.equal(layout.resolveEditableFrameLayout({ version: 2,
    baselineMargins: { top: 1, right: 1, bottom: 1, left: 1 },
    axisFrameModel: { x: { count: 1, fixed: 1, minimum: 1 },
                      y: { count: 1, fixed: 1, minimum: 1 } } }), null,
    'unknown future layout schemas must not be silently migrated');
  for(const ref of [
    '/payload/config/axis/cartesianFrameLayout/baselineMargins/left',
    '/payload/config/axis/prismFrameGeometry',
    '/payload/layout/boxGeometry/graphGeometry/plot/cartesianFrameLayout/legendOffset/gapX'
  ]){
    assert.equal(capabilities.classifySavePath(ref).kind, 'graphitix-local',
      `${ref} is a local renderer layout, never an independently writable native Prism field`);
  }
  assert.equal(capabilities.classifySavePath('/payload/config/axis/prismAxisTargetPx/x').kind,
    'native-candidate', 'native numeric axis codec routing remains unchanged');
  console.log('PASS native-to-canonical Cartesian frame migration: 3 real fixtures, legend parity, isolation, provenance and writeback');
})().catch(error => { console.error(error); process.exitCode = 1; });
