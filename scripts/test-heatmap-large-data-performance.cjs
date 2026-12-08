'use strict';
// Source-neutral Heatmap regression: this uses an in-memory CSV-like matrix,
// not Prism-specific metadata or the Prism correlation cache.
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
global.window = global;
global.Shared = {dataTransforms:{toFiniteNumber: value => Number(value)}};
global.Components = {};
require('../js/components/heatmap.js');
const h = global.Components.heatmap.__testHooks;
const ROWS = 43197;
const COLUMNS = 5;
const source = [['A','B','C','D','E']];
for(let row=0;row<ROWS;row++){
  source.push([
    (row % 300)/11,
    ((row*17)%997)/97,
    ((row*37)%907)/17,
    (row%111)/31,
    ((row*53)%1009)/223
  ]);
}
let start = performance.now();
const raw = h.parseHeatmapInputData(source);
const parseMs = performance.now()-start;
assert.equal(raw.matrix.length, ROWS);
assert.equal(raw.matrix[0].length, COLUMNS);
assert.deepEqual(h.resolveHeatmapAutomaticClustering(ROWS, COLUMNS),{rows:false,columns:true});
assert.deepEqual(h.resolveHeatmapAutomaticClustering(50,6),{rows:true,columns:true});
assert.deepEqual(h.resolveHeatmapAutomaticClustering(100,1000),{rows:true,columns:false});
assert.equal(h.resolveHeatmapPairwiseWorkload(ROWS,'Row correlation').ok,false);
assert.match(h.resolveHeatmapPairwiseWorkload(ROWS,'Row correlation').message,/932,968,806 pairs/);
assert.equal(h.resolveHeatmapPairwiseWorkload(5,'Column correlation').ok,true);
const settings = {view:'corr-columns', correlationMethod:'spearman',
  adjust:{logTransform:false,centerRowsMode:null,normalizeRows:false,
    centerColumnsMode:null,normalizeColumns:false},filters:{},
  clustering:{rows:{enabled:false},columns:{enabled:true}},showSignificance:false};
start = performance.now();
const processed = h.prepareProcessedDataFromRaw(raw,settings);
const processedMs = performance.now()-start;
assert.equal(processed.matrix,raw.matrix,'No numerical transforms means no full matrix clone');
assert.deepEqual(processed.stats.initialRows,ROWS);
// Existing per-pair algorithm is the numerical reference; the new implementation
// ranks full columns only once when there are no missing values.
const columns = Array.from({length:COLUMNS},(_,col)=>raw.matrix.map(row=>row[col]));
start = performance.now();
const baseline = columns.map((a,i)=>columns.map((b,j)=>i===j?1:h.calculateCorrelationEntry(a,b,'spearman').corr));
const baselineMs = performance.now()-start;
start = performance.now();
const optimized = h.computePairwiseCorrelationMatrix(columns,'spearman');
const optimizedMs = performance.now()-start;
for(let row=0;row<COLUMNS;row++)for(let col=0;col<COLUMNS;col++){
  assert.ok(Math.abs(baseline[row][col]-optimized[row][col])<1e-12,`Spearman parity at ${row},${col}`);
}
const mixed=[[1,1,2,3,5,NaN],[1,3,3,4,NaN,6],[2,4,NaN,4,7,8]];
for(const method of ['spearman','pearson']){
  const expected = mixed.map((a,i)=>mixed.map((b,j)=>i===j?1:h.calculateCorrelationEntry(a,b,method).corr));
  const actual=h.computePairwiseCorrelationMatrix(mixed,method);
  for(let i=0;i<mixed.length;i++)for(let j=0;j<mixed.length;j++){
    if(Number.isNaN(expected[i][j]))assert.ok(Number.isNaN(actual[i][j]));
    else assert.ok(Math.abs(expected[i][j]-actual[i][j])<1e-12,
      `Pairwise deletion and ties must be respected: ${method} ${i},${j}`);
  }
}
const transformed=h.prepareProcessedDataFromRaw(raw,{...settings,adjust:{...settings.adjust, normalizeColumns:true}});
assert.notEqual(transformed.matrix,raw.matrix,'Numerical transforms require an isolated copy');
assert.ok(Math.abs(raw.matrix[0][0])<1e-15,'Original observations remain untouched');
const otherSource=[['X','Y'],[1,2],[2,3],[3,7]];
const otherRaw=h.parseHeatmapInputData(otherSource);
assert.equal(h.prepareProcessedDataFromRaw(otherRaw,settings).matrix,otherRaw.matrix);
assert.equal(raw.matrix.length,ROWS,'Other source/tab cannot mutate this source');
console.log(JSON.stringify({passed:true,source:'generic matrix (not Prism)',
  rows:ROWS,columns:COLUMNS,pairs:COLUMNS*(COLUMNS-1)/2,
  parseMs:+parseMs.toFixed(1),processedMs:+processedMs.toFixed(1),
  legacySpearmanMs:+baselineMs.toFixed(1),optimizedSpearmanMs:+optimizedMs.toFixed(1),
  actualSpeedup:+(baselineMs/optimizedMs).toFixed(2),
  tested:'oversized row correlation blocked before allocation; auto clustering safe; exact Spearman parity; missing ties; transform immutability; distinct dataset isolation'}));
