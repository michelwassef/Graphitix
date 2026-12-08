'use strict';
// Independent quantile reference values from scipy.stats.norm.ppf (not from
// Graphitix's approximate normalCdf). Regression for all Fisher-z callers.
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
require('../js/shared/stats.js');
const quantile = Shared.stats.normalQuantile;
const expected = [
  [1e-12,-7.034483825301131],
  [1e-9,-5.9978070150076865],
  [1e-6,-4.753424308822899],
  [0.001,-3.090232306167813],
  [0.01,-2.3263478740408408],
  [0.025,-1.9599639845400545],
  [0.05,-1.6448536269514729],
  [0.5,0],
  [0.95,1.6448536269514722],
  [0.975,1.959963984540054],
  [0.99,2.3263478740408408],
  [0.999,3.090232306167813],
  [1-1e-9,5.997807019601637],
  [1-1e-12,7.0344869100478356]
];
for(const [p,reference] of expected){
  const value=quantile(p);
  assert.ok(Math.abs(value-reference)<2e-8,`Normal quantile p=${p}: ${value} != ${reference}`);
}
assert.equal(quantile(0),-Infinity);
assert.equal(quantile(1),Infinity);
assert.ok(Number.isNaN(quantile(-0.1)));
assert.ok(Number.isNaN(quantile(1.1)));
for(let k=1;k<1000;k++){
  const p=k/1000;
  assert.ok(quantile(p)<quantile(p+0.0005),`Quantile must increase at p=${p}`);
}
// Fisher-z intervals are symmetric on the z scale, not in raw r.
const ci=Shared.stats.correlationConfidenceInterval(0.04877887784173731,43095,0.05);
assert.ok(Math.abs(ci.low-0.03935559265635999)<2e-10);
assert.ok(Math.abs(ci.high-0.05819348739692011)<2e-10);
console.log('PASS independent normal-quantile oracles, monotonicity and Prism Fisher-z confidence bounds');
