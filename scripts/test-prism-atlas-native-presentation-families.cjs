#!/usr/bin/env node
'use strict';
// Checks the production importer against original native Atlas archives.
// This is an E1/parameter-identity regression, NOT numerical or pixel parity.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

const atlas = process.argv[2];
if(!atlas) throw Error('Usage: node scripts/test-prism-atlas-native-presentation-families.cjs <extracted-atlas-root>');

async function inspect(name, file = 'baseline.prism'){
  const source = path.join(atlas, 'seeds', name, file);
  assert.ok(fs.existsSync(source), `Missing authentic source: ${source}`);
  const { result, errors } = await inspectFile(source);
  assert.deepEqual(errors, [], `${name}/${file} import errors`);
  assert.ok(result, `${name}/${file} produced no import`);
  const graphViews = result.prismImportViews.filter(view => view.graphId);
  assert.ok(graphViews.length, `${name}/${file} has no graph views`);
  return { result, graphViews };
}

(async () => {
  let cases = 0;
  for(const file of ['baseline.prism','control-resaved.prism']){
    const {result, graphViews} = await inspect('portfolio-before-after', file);
    assert.equal(result.prismMeta.supported, true);
    assert.equal(result.prismMeta.component, 'box');
    assert.equal(result.prismMeta.graphType, 'strip');
    assert.equal(result.prismGraphBinary.nativeGraphPresentation, 'matched-column-pairs');
    assert.deepEqual(result.prismGraphBinary.columnConnectionGroups, [[0,1],[2,3],[4,5]]);
    assert.deepEqual(result.prismStyle.connectionGroups, [[0,1],[2,3],[4,5]]);
    assert.equal(graphViews.length,1);
    assert.equal(graphViews[0].prismMeta.supported,true);
    cases++;
  }
  for(const file of ['baseline.prism','control-resaved.prism']){
    const {result,graphViews} = await inspect('portfolio-population-pyramid', file);
    assert.equal(result.prismMeta.supported,true);
    assert.equal(result.prismMeta.component,'box');
    assert.equal(result.prismMeta.adapter,'box-column-row-bars');
    assert.equal(result.prismMeta.graphType,'bar');
    assert.equal(result.prismMeta.flipAxes,true);
    assert.equal(result.prismGraphBinary.nativeGraphPresentation,'diverging-row-bars');
    assert.equal(graphViews.length,1);
    assert.equal(graphViews[0].prismMeta.supported,true);
    cases++;
  }
  for(const name of ['portfolio-percentage-dot-plot','portfolio-before-after-with-error']){
    const {result,graphViews} = await inspect(name);
    assert.equal(result.prismMeta.supported,false, `${name} cannot be represented as a false native graph`);
    assert.ok(result.prismMeta.unsupportedReason);
    assert.equal(graphViews.length,1);
    assert.equal(graphViews[0].prismMeta.supported,false);
    const tableId = graphViews[0].tableId;
    assert.equal(result.prismImportViews.some(view => view.tableId === tableId && !view.graphId && view.prismMeta.supported),false,
      name + ' must not invent an editable graph for an unsupported native template');
    const nativeTables = result.prismNativeTableViews.filter(view => view.sheetId === tableId);
    assert.equal(nativeTables.length,1, name + ' must retain exactly one original source table');
    const nativeTable = nativeTables[0];
    assert.equal(nativeTable.readOnly,true);
    assert.ok(nativeTable.rowCount > 0 && nativeTable.columnCount > 0);
    assert.ok(nativeTable.canonicalModel);
    assert.ok(nativeTable.unsupportedReason);
    cases++;
  }
  for(const name of ['portfolio-pie-chart','portfolio-overlay-graphs-in-a-layout']){
    const {result,graphViews} = await inspect(name);
    assert.equal(result.prismMeta.supported,true, `${name} unrelated native type regressed`);
    assert.ok(graphViews.some(view => view.prismMeta.supported), `${name} should retain supported graphs`);
    cases++;
  }
  console.log(JSON.stringify({status:'PASS',cases,
    tier:'E1-native-profile-classification-only',source:'authentic Prism Atlas'}));
})().catch(error => {console.error(error);process.exitCode=1;});
