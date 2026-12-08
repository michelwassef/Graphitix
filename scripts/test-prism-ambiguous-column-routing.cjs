#!/usr/bin/env node
'use strict';
// E1 native graph-family contract. Real Prism files, shipping importer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const atlas = process.argv[2];
if(!atlas) throw Error('Usage: node scripts/test-prism-ambiguous-column-routing.cjs <extracted-atlas-root>');
let checks=0;
async function inspect(seed, source='baseline.prism'){
  const filename = path.join(atlas,'seeds',seed,source);
  assert.ok(fs.existsSync(filename),filename);
  const {result,errors}=await inspectFile(filename);
  assert.deepEqual(errors,[],seed+' import errors');
  assert.ok(result?.prismImportViews,seed+' missing inventory');
  return result;
}
(async()=>{
  for(const source of ['baseline.prism','control-resaved.prism']){
    const result=await inspect('user-frequency-distribution',source);
    const native=result.prismImportViews.filter(view=>view.graphId);
    assert.equal(native.length,1);
    assert.equal(native[0].prismMeta.supported,false,'A raw-count Column graph must not be rendered as Box summary');
    assert.match(native[0].prismMeta.unsupportedReason,/unresolved one-series presentation/);
    assert.equal(result.prismMeta.supported,false,'Selected graph and navigator must agree');
    assert.ok(result.prismImportViews.some(view=>!view.graphId && view.prismMeta.supported),
      'Original source table must remain importable without a false graph');
    checks++;
  }
  for(const [seed,expectedComponent] of [
    ['portfolio-before-after','box'],
    ['portfolio-population-pyramid','box'],
    ['portfolio-pie-chart','pie']
  ]){
    const result=await inspect(seed);
    assert.equal(result.prismMeta.supported,true);
    assert.equal(result.prismMeta.component,expectedComponent);
    checks++;
  }
  const roc=await inspect('user-orc6-roc-analysis');
  assert.ok(roc.prismImportViews.some(view=>view.graphId && view.prismMeta.supported
    && view.prismMeta.component==='roc'),'ROC must not be blocked on its generic PCFF signature');
  checks++;
  const dots=await inspect('portfolio-frequency-dot-plot');
  assert.ok(dots.prismImportViews.some(view=>view.graphId && view.prismMeta.component==='scatter'),
    'Existing XY source projection remains unchanged until dot-stacking is visually certified');
  checks++;
  const derived=await inspect('portfolio-xy-frequency-distribution');
  assert.ok(derived.prismImportViews.some(view=>view.graphId && view.prismMeta.supported===false
    && /analysis-derived/.test(view.prismMeta.unsupportedReason)));
  checks++;
  console.log(JSON.stringify({status:'PASS',checks,tier:'E1-only',
    note:'no native histogram renderer or visual/statistical parity asserted'}));
})().catch(error=>{console.error(error);process.exitCode=1;});
