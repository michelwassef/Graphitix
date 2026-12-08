'use strict';
// Reference standard-normal CDF values independently computed by SciPy 1.17
// scipy.stats.norm.cdf. Tests ordinary Graphitix normal and lognormal
// distribution fits; no Prism saved statistic is loaded.
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
require('../js/shared/stats.js');
const stats = Shared.stats;
const normal = stats.fitDistribution([-1, 1], {distribution:'normal'});
const lognormal = stats.fitDistribution([Math.exp(-1),Math.exp(1)], {distribution:'lognormal'});
assert.equal(normal.valid, true);
assert.equal(lognormal.valid, true);
const reference = [
  [-10, 7.61985302416047e-24],
  [-8, 6.22096057427174e-16],
  [-5, 2.866515718791933e-7],
  [-3, 0.0013498980316300933],
  [-2, 0.022750131948179195],
  [-1, 0.15865525393145707],
  [-0.1, 0.460172162722971],
  [0, 0.5],
  [0.1, 0.539827837277029],
  [1, 0.8413447460685429],
  [2, 0.9772498680518208],
  [3, 0.9986501019683699],
  [5, 0.9999997133484281],
  [8, 0.9999999999999993],
  [10, 1]
];
for(const [z, expected] of reference){
  for(const [label,value] of [
    ['normal distribution CDF',normal.cdf(z)],
    ['lognormal distribution CDF',lognormal.cdf(Math.exp(z))]
  ]){
    const tol = Math.max(2e-15, 2e-12 * expected);
    assert.ok(Math.abs(value-expected)<tol,
      `${label} z=${z}: ${value} !== ${expected} tolerance=${tol}`);
  }
}
for(let z=-10;z<=10;z+=0.05){
  assert.ok(Math.abs(normal.cdf(z)+normal.cdf(-z)-1)<2e-14,
    `Normal distribution symmetry z=${z}`);
  const upper=stats.normalUpperTail(z);
  assert.ok(Math.abs(normal.cdf(z)-(1-upper))<2e-14,
    `Standard-normal CDF and tail must agree z=${z}`);
}
assert.ok(Number.isNaN(normal.cdf(NaN)));
assert.equal(normal.cdf(-Infinity),0);
assert.equal(normal.cdf(Infinity),1);
const start=process.hrtime.bigint();
let checksum=0;
for(let i=0;i<10000;i++) checksum+=normal.cdf((i-5000)/500);
const elapsedMs=Number(process.hrtime.bigint()-start)/1e6;
assert.ok(Number.isFinite(checksum));
console.log(`PASS shared normal/lognormal CDF SciPy tail+center oracles, symmetry and extreme cases (${elapsedMs.toFixed(1)}ms/10000 evaluations)`);
