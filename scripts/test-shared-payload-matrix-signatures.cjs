'use strict';
const assert = require('node:assert/strict');
global.window = global;
global.Shared = {};
global.Main = {};
require('../js/shared/hot.js');
require('../js/main/session.js');
const {computeSourceContentSignature,computeExactMatrixContentSignature} = Shared.hot;
const {serializePayloadSignature} = Main.session;
const data = Array.from({length:1024},(_,r)=>Array.from({length:8},(_,c)=>r*8+c));
const original={type:'heatmap',data};
const originalSignature=serializePayloadSignature(original);
function different(mutator){
  const clone=JSON.parse(JSON.stringify(original));
  mutator(clone.data);
  assert.notEqual(serializePayloadSignature(clone),originalSignature);
  assert.notEqual(computeExactMatrixContentSignature(clone.data),computeExactMatrixContentSignature(data));
}
different(rows=>{rows[1][7]=912345;}); // Not in prior 20-row/5-column sample.
different(rows=>{rows[3][0]=-rows[3][0];}); // Prior signature discarded sign.
different(rows=>{rows[8][2]+=0.000001;}); // Prior signature rounded 4 decimals.
different(rows=>{rows[20].push(25);}); // Nonfirst-row column expansion.
different(rows=>{rows.push(Array(8).fill(0));});
different(rows=>{rows[10][0]='';});
assert.equal(serializePayloadSignature(JSON.parse(JSON.stringify(original))),originalSignature);
const a=JSON.parse(JSON.stringify(original));
const b=JSON.parse(JSON.stringify(original));
a.data[550][7]=12345;
assert.notEqual(serializePayloadSignature(a),serializePayloadSignature(b));
assert.equal(serializePayloadSignature(b),originalSignature,'One tab must not mutate another');
const withEmptyPadding=data.map(row=>row.concat('',null)).concat([Array(10).fill('')]);
assert.equal(computeSourceContentSignature(withEmptyPadding),computeSourceContentSignature(data),
  'Statistical source signature ignores only blank grid padding');
assert.notEqual(computeExactMatrixContentSignature(withEmptyPadding),computeExactMatrixContentSignature(data),
  'Persisted tab payload signature keeps physical dimensions');
// Do not silently use an inexact signature when the shared identity service
// is not initialized (isolated JS tests or unusual bootstrap sequencing).
const originalFn=Shared.hot.computeExactMatrixContentSignature;
Shared.hot.computeExactMatrixContentSignature=undefined;
try{
  assert.notEqual(serializePayloadSignature(a),serializePayloadSignature(b));
}finally{Shared.hot.computeExactMatrixContentSignature=originalFn;}
console.log('PASS shared payload identity: all cells/dimensions covered, clone/reopen stable, independent tabs, full-content fallback');
