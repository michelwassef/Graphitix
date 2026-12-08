'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

global.Shared = {};
require('../js/shared/pValueFormatter.js');
require('../js/shared/statsFigureSummary.js');
const formatter = global.Shared.statsFigureSummary.formatCompactSummaryValue;
const pValueFormatter = global.Shared.pValueFormatter;

test('floating-point residue is rounded only at the compact presentation boundary', () => {
  assert.equal(formatter('p = 0.00210000123'), 'p = 0.002');
  assert.equal(formatter('slope = 1.230000000004'), 'slope = 1.23');
  assert.equal(formatter('r = 0.82100000000001'), 'r = 0.821');
  const exact = pValueFormatter.format(0.00210000123, { decimals:6 });
  assert.equal(exact.__statsPValueRaw, 0.00210000123);
  assert.notEqual(String(exact), '0.002');
});

test('compact p-values never invent exact 0, exact 1 or equality across common decision boundaries', () => {
  assert.equal(formatter('p = 0'), 'p < 0.001');
  assert.equal(formatter('p = 0.00042'), 'p < 0.001');
  assert.equal(formatter('p = 0.99996'), 'p > 0.999');
  assert.equal(formatter('p = 1'), 'p = 1');
  assert.equal(formatter('p = 0.04996'), 'p < 0.05');
  assert.equal(formatter('p = 0.05004'), 'p > 0.05');
  assert.equal(formatter('p = 0.05'), 'p = 0.05');
  assert.equal(formatter('p = 0.00996'), 'p < 0.01');
  assert.equal(formatter('p = 0.01004'), 'p > 0.01');
});

test('display bounds are rounded outwards and must not claim a false tail bound', () => {
  const cases = [
    ['<',0.001234567],['<=',0.001234567],['≤',0.001234567],
    ['>',0.001234567],['>=',0.001234567],['≥',0.001234567],
    ['>',0.0000002],['<',0.0021000001]
  ];
  for(const [operator, raw] of cases){
    const projected = pValueFormatter.formatCompact(raw, { operator });
    const shown = Number(projected.value);
    assert.ok(Number.isFinite(shown), `${operator} ${raw}`);
    if(['<','<=','≤'].includes(operator)) assert.ok(shown >= raw, `${operator} ${raw} => ${shown}`);
    else assert.ok(shown <= raw, `${operator} ${raw} => ${shown}`);
  }
  assert.equal(formatter('p < 0.0012'), 'p < 0.0012');
  assert.equal(formatter('p > 0.0002'), 'p > 0.0002');
  assert.equal(formatter('Q = 15.814; q = 0.00210000123'), 'Q = 15.81; q = 0.002');
});

test('tiny effects and confidence limits are not rounded to false zero or collapsed', () => {
  assert.equal(formatter('r = 0.00000000021'), 'r = 2.1e-10');
  assert.equal(formatter('effect = 0.000000015; 95% CI [0.00000001, 0.00000002]'),
    'effect = 1.5e-8; 95% CI [1e-8, 2e-8]');
  const narrow = formatter('95% CI [0.00000001234001, 0.00000001234002]');
  const matches = narrow.match(/\[([^,]+),\s*([^\]]+)\]/);
  assert.ok(matches, narrow);
  assert.notEqual(matches[1], matches[2]);
  assert.notEqual(matches[1], '0');
  assert.notEqual(matches[2], '0');
});

test('metadata numbers, identifiers and quantities do not get rewritten as inference', () => {
  assert.equal(formatter('Assay 0.00210000123 mg; α = 0.05', { section:'analysis', figureRole:'analysis' }),
    'Assay 0.00210000123 mg; α = 0.05');
  assert.equal(formatter('VC 0.5 mg, VC 1.0 mg; α = 0.05', { section:'analysis' }),
    'VC 0.5 mg, VC 1.0 mg; α = 0.05');
  assert.equal(formatter('df = 14.000; n = 25.000'), 'df = 14; n = 25');
});

test('an estimate and its CI retain a common precision, rather than printing an impossible estimate', () => {
  const cases = [
    ['r', 0.123456, 0.123451, 0.123459],
    ['slope', 1.2345, 1.2343, 1.2347],
    ['HR', 1.00000112, 1.00000110, 1.00000114],
    ['effect', 1.5e-8, 1e-8, 2e-8],
    ['difference', -0.004501, -0.004509, -0.004499],
    ['AUC', 0.88123456, 0.88123451, 0.88123460]
  ];
  for(const [metric, estimate, low, high] of cases){
    const raw = `${metric} = ${estimate}; 95% CI [${low}, ${high}]`;
    const value = formatter(raw);
    const match = value.match(/=\s*([-\d.e+]+); 95% CI \[([-\d.e+]+),\s*([-\d.e+]+)\]/i);
    assert.ok(match, `${metric}: ${value}`);
    const [reportedEstimate, reportedLow, reportedHigh] = match.slice(1).map(Number);
    assert.ok(reportedLow <= reportedEstimate && reportedEstimate <= reportedHigh,
      `${metric}: estimate ${reportedEstimate} outside [${reportedLow}, ${reportedHigh}]`);
    assert.ok(reportedLow < reportedHigh, `${metric}: collapsed interval ${value}`);
    // The displayed bounds must remain accurate relative to the interval
    // width, not merely differ by a single coarse rounding unit.
    assert.ok(Math.abs(reportedLow - low) <= (high - low) / 4, `${metric}: low bound distorted: ${value}`);
    assert.ok(Math.abs(reportedHigh - high) <= (high - low) / 4, `${metric}: high bound distorted: ${value}`);
    assert.equal(formatter(value), value, `${metric}: repeated projection must be stable`);
  }
});

test('unpaired CI ranges retain their width, while ordinary data ranges remain compact', () => {
  const raw = '95% CI 0.123451 to 0.123459';
  const formatted = formatter(raw);
  assert.match(formatted, /95% CI 0\.123451 to 0\.123459/);
  assert.equal(formatter(formatted), formatted);
  assert.equal(formatter('Z range 1.123456 to 2.123456'), 'Z range 1.12 to 2.12');
});

test('2000 independently generated narrow intervals preserve inclusion and bound accuracy', () => {
  let seed = 390251;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000);
  for(let i = 0; i < 2000; i++){
    const magnitude = 10 ** (random() * 10 - 7);
    const center = (random() * 2 - 1) * magnitude;
    const radius = magnitude * (10 ** (random() * 7 - 10));
    const low = center - radius;
    const high = center + radius;
    if(!(high > low)) continue;
    const projected = formatter(`slope = ${center}; 95% CI [${low}, ${high}]`);
    const match = /slope\s*=\s*([-\d.e+]+); 95% CI \[([-\d.e+]+),\s*([-\d.e+]+)\]/i.exec(projected);
    assert.ok(match, `${i}: ${projected}`);
    const [estimate, lower, upper] = match.slice(1).map(Number);
    assert.ok(lower <= estimate && estimate <= upper && lower < upper, `${i}: ${projected}`);
    assert.ok(Math.abs(lower - low) <= (high - low) / 4 * 1.000001, `${i}: lower bound ${projected}`);
    assert.ok(Math.abs(upper - high) <= (high - low) / 4 * 1.000001, `${i}: upper bound ${projected}`);
  }
});
