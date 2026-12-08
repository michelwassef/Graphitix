'use strict';
// Benchmarks ordinary Graphitix Spearman computation from ORIGINAL 43k-row
// observations, not the obsolete Prism stored-matrix fast path.
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
global.window=global;
global.Shared={};
global.Components={};
require('../js/components/heatmap.js');
const compute=Components.heatmap.__testHooks.computePairwiseCorrelationMatrix;
const rows=43197;
const cols=5;
const vectors=Array.from({length:cols},(_,c)=>Array.from({length:rows},(_,i)=>
  Math.sin((i+1) * (c+1) * .005) + Math.cos((i+13) * (c+3) * .001)));
const t0=performance.now();
const matrix=compute(vectors,'spearman');
const elapsed=performance.now()-t0;
assert.equal(matrix.length,cols);
assert.ok(matrix.every((row,i)=>row.length===cols&&row[i]===1));
assert.ok(matrix.every(row=>row.every(Number.isFinite)));
const changed=vectors.map(vector=>vector.slice());
changed[0][0]+=500;
const modified=compute(changed,'spearman');
assert.notDeepEqual(matrix,modified,'Modified source must independently alter the correlation matrix');
assert.deepEqual(matrix,compute(vectors,'spearman'),'Recompute is deterministic on unchanged observations');
console.log(JSON.stringify({status:'PASS',sourceRows:rows,columns:cols,
  correlationMs:Math.round(elapsed*100)/100,method:'graphitix-independent-spearman',
  nativeResultsImported:false}));
