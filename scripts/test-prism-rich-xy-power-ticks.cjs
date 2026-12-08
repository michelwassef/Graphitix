'use strict';
// Authentic Prism source/graph binary is the oracle; the production binary
// reader, axis projector, and shared tick formatter are the code under test.
const assert = require('node:assert/strict');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
require('../js/shared/chartStyle.js');
const chartStyle = global.Shared.chartStyle;
const projection = require('../js/shared/prismSemanticProjection.js');
const tableImport = global.Shared.tableImport;

(async () => {
  const file = process.argv[2];
  if (!file) throw new Error('Supply original atlas/seeds/user-example-prism-file-rich/baseline.prism');
  const derivedId = '999221ED-A41B-4FAC-9DD3-E4B7D8D9920E';
  const originalId = '40F5908D-0D04-42F5-A257-3C00BCB526D5';
  const [derived, original] = await Promise.all([
    inspectFile(file, { prismGraphId: derivedId }),
    inspectFile(file, { prismGraphId: originalId })
  ]);
  assert.deepEqual(derived.errors, []);
  assert.deepEqual(original.errors, []);
  assert.equal(derived.result?.prismGraphId, derivedId);
  assert.equal(original.result?.prismGraphId, originalId);
  assert.deepEqual(derived.result?.prismStyle?.axisNumberFormats?.x,
    { notation: 'power10', code: 2 });
  assert.equal(derived.result?.prismStyle?.axisScales?.x?.type, 'linear');
  assert.equal(original.result?.prismStyle?.axisNumberFormats?.x?.notation, 'decimal');
  const style = tableImport.resolvePrismAxisStyle(derived.result.prismStyle);
  const previous = {
    x: { notation: 'auto', logEnabled: false, logBase: 10 },
    y: { notation: 'auto', logEnabled: false, logBase: 10 }
  };
  for (const component of ['scatter', 'line']) {
    const settings = projection.projectXYAxisSettings({ component, currentSettings: previous,
      axisStyle: style, normalizeLogBase: chartStyle.normalizeLogBase,
      normalizeAutoRangeHint: chartStyle.axisTicks.normalizeAutoRangeHint });
    assert.equal(settings.x.notation, 'power10');
    assert.equal(settings.x.logEnabled, false);
    assert.equal(settings.y.notation, 'decimal');
    assert.equal(previous.x.notation, 'auto');
  }
  const format = chartStyle.createAxisTickFormatter([-10,-9,-8,-7,-6,-5,-4,-3], { notation: 'power10' });
  assert.deepEqual([-10,-9,-8,-7,-6,-5,-4,-3].map(format),
    ['10⁻¹⁰','10⁻⁹','10⁻⁸','10⁻⁷','10⁻⁶','10⁻⁵','10⁻⁴','10⁻³']);
  assert.equal(chartStyle.createAxisTickFormatter([-8], { notation: 'decimal' })(-8), '-8');
  assert.equal(format(-8.5), '10^(-8.5)');
  console.log('PASS native rich-XY number format: decoded, owner-scoped, original source unaffected');
})().catch(error => { console.error(error); process.exitCode = 1; });
