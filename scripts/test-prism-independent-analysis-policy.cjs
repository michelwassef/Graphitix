'use strict';
// Minimal no-dependency regression for native result independence and plot identity.
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
global.Components = {};
global.jStat = require('../libs/jstat.min.js');
require('../test-support/componentTestBootstrap.js').loadComponentTestBootstrap('roc');
const presentation = global.Shared.datasetPresentation;
const records = presentation.normalize([
  { sourceId: 'same', plotObjectId: 0, connectLines: true },
  { sourceId: 'same', plotObjectId: 29, connectLines: true }
]);
assert.deepEqual(presentation.patch(records, { plotObjectId: 29 }, { connectLines: false })
  .map(item => item.connectLines), [true, false]);
assert.deepEqual(presentation.patch(records, { sourceId: 'same' }, { connectLines: false })
  .map(item => item.connectLines), [true, true]);
assert.deepEqual(presentation.patch(records, { sourceId: 'same', index: null }, { connectLines: false })
  .map(item => item.connectLines), [true, true]);
assert.deepEqual(presentation.patch(records, { plotObjectId: 0 }, { connectLines: false })
  .map(item => item.connectLines), [false, true]);

const hooks = global.Components.roc.__testHooks;
const pairs = hooks.buildCanonicalAnalysisPairs(
  [0, 0, 0, 0, 1, 1, 1, 1], [1, 2, 3, 4, 2, 4, 5, 6],
  { positiveClass: 1, scoreDirection: 'higher' }
);
for(const alpha of [0.05, 0.10]){
  const options = { aucCiMethod: 'normal' };
  const independent = hooks.computeSingleAucInference(pairs, alpha, 'auto', options);
  const injected = hooks.computeSingleAucInference(pairs, alpha, 'auto', {
    ...options, nativeAuc: { area: independent.auc, se: 0.123456,
      ci: { lower: 0.111111, upper: 0.999999 } }
  });
  for(const key of ['auc', 'se', 'ciLow', 'ciHigh']){
    assert.equal(injected[key], independent[key], `Native stored result must not affect ${key}`);
  }
}
console.log('PASS: per-plot patch isolation, null index, native ROC result independence (95%, 90%)');
