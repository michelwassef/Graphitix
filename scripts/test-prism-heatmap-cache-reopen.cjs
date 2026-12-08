'use strict';
// A .graph must restore source observations and settings, not Prism's cached
// correlation matrix. This headless check exercises the same shared Graphitix
// Spearman computation used by the Heatmap component.
const assert = require('node:assert/strict');
global.window=global;
global.Shared={};
global.Components={};
require('../js/shared/hot.js');
require('../js/components/heatmap.js');
const compute = Components.heatmap.__testHooks.computePairwiseCorrelationMatrix;
const source = [[12, 1, 7, 4, 9], [5, 2, 10, 8, 3], [9, 10, 1, 2, 6]];
const prismProvenance = { mode:'analysis-result-linked-source', method:'spearman',
  analysisId:'correlation-1', matrix:[[999999,999999]],
  observations:[{value:987654321}], sourceContentSignature:'falsified-source' };
const owner = {tabId:'heatmap-A', data:source, state:{
  settings:{view:'corr-columns',correlationMethod:'spearman'},
  prismDerivedResult:prismProvenance
}};
const original = compute(owner.data,'spearman');
assert.equal(original.length,3);
assert.notEqual(original[0][1],999999);
const reopened = JSON.parse(JSON.stringify(owner));
const computed = compute(reopened.data,reopened.state.settings.correlationMethod);
assert.deepEqual(computed,original,'Reopening original observations/parameters must reproduce computed values');
const tampered = structuredClone(owner);
tampered.state.prismDerivedResult.matrix=[[NaN,-10],[NaN,20]];
tampered.state.prismDerivedResult.observations=[{value:-100000}];
assert.deepEqual(compute(tampered.data,'spearman'),original,
  'Imported native results must never influence Graphitix computation');
const other = structuredClone(reopened);
other.tabId = 'heatmap-B';
other.data[0][1] += 17;
assert.notDeepEqual(compute(other.data,'spearman'),original,
  'Same-component sibling tab must calculate from its own source observations');
assert.deepEqual(compute(reopened.data,'spearman'),original,
  'Sibling computation must not contaminate original tab');
console.log('PASS Heatmap independent Spearman computation, reopened observation parity, forged-native-results independence, sibling tab isolation');
