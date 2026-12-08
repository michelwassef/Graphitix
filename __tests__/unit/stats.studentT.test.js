'use strict';
const assert = require('node:assert/strict');
require('../../js/shared/stats.js');
const stats = globalThis.Shared.stats;
const relative = (a,b,tol=1e-10) => assert.ok(Number.isFinite(a) && Math.abs(a-b) <= tol*Math.abs(b), `${a} != ${b}`);

test('Student-t quantiles and tails agree with SciPy 1.17 reference across the algorithm boundary', () => {
  const references = [
    [0.5,164.55767348048818,0.20267735277133117], [1,12.706204736174694,0.06345103486110713],
    [2,4.302652729749462,0.00985245702332569], [4,2.7764451051977934,0.000562003622715991],
    [100,1.9839715185235518,9.90168898459413e-17], [1023,1.962285619647268,1.5848778204856216e-22],
    [1024,1.9622833497895968,1.5814742753556951e-22], [1025,1.9622810843660596,1.578084265759116e-22],
    [1e6,1.959966356814107,1.527861076817818e-23], [1e9,1.959963986912325,1.5239744906091104e-23],
    [1e12,1.9599639845424262,1.5239706087178874e-23], [Number.MAX_SAFE_INTEGER-1,1.9599639845400545,1.523970604832119e-23]
  ];
  for(const [df,q,p] of references){
    relative(stats.studentTQuantile(.975,df),q);
    relative(stats.studentTQuantile(.025,df),-q);
    relative(stats.studentTTwoSidedPValue(10,df),p);
    relative(stats.studentTTwoSidedPValue(-10,df),p);
  }
});

test('Cauchy tails and quantiles preserve tiny probabilities without complement cancellation or a fixed cutoff', () => {
  for(const p of [1e-12,1e-30,1e-100,1e-290]){
    const q = -1 / Math.tan(Math.PI*p);
    relative(stats.studentTQuantile(p,1),q);
    relative(stats.studentTUpperTail(-q,1),p);
  }
  for(const t of [1e-9,1e-5,0.5,1,10,1e100,1e300]){
    relative(stats.studentTTwoSidedPValue(t,1),2/Math.PI*Math.atan(1/t));
  }
});

test('Student-t distribution boundary behavior remains defined', () => {
  for(const df of [.5,5,1024,Number.MAX_SAFE_INTEGER-1]){
    assert.equal(stats.studentTTwoSidedPValue(0,df),1);
    assert.equal(stats.studentTUpperTail(0,df),.5);
    assert.equal(stats.studentTQuantile(.5,df),0);
    assert.equal(stats.studentTUpperTail(Infinity,df),0);
    assert.equal(stats.studentTUpperTail(-Infinity,df),1);
    assert.ok(stats.studentTQuantile(.5000000001,df)>0);
    assert.ok(stats.studentTQuantile(.4999999999,df)<0);
  }
  assert.ok(Number.isNaN(stats.studentTQuantile(0,1)));
  assert.ok(Number.isNaN(stats.studentTQuantile(.5,-1)));
  assert.ok(Number.isNaN(stats.studentTTwoSidedPValue(1,0)));
  assert.ok(Number.isNaN(stats.studentTTwoSidedPValue(NaN,1)));
});
