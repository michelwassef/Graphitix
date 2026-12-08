'use strict';
// Regression guard: a derived plot must decode its own native graph presentation,
// while observations and analysis results retain their separate source lineage.
const assert = require('node:assert/strict');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');

async function inspect(file, family){
  const { result, errors } = await inspectFile(file);
  assert.deepEqual(errors, [], `${family}: native inspection failed`);
  // Inspection mode deliberately does not materialize editable source rows.
  assert.ok(result?.prismTableId, `${family}: source table UUID missing`);
  assert.ok(result.prismStyle, `${family}: native graph presentation not decoded`);
  const style = result.prismStyle;
  assert.ok(style.axisGeometry, `${family}: axis geometry omitted`);
  assert.ok(style.axisTextStyles, `${family}: typography omitted`);
  assert.ok(Array.isArray(style.nativePlotStyles) && style.nativePlotStyles.length,
    `${family}: native plot provenance omitted`);
  if(family === 'frequency'){
    const plan = result.prismFrequencyGraphPlan;
    assert.ok(plan);
    assert.equal(result.prismMeta.component, 'hist');
    assert.equal(plan.graphId, result.prismGraphId);
    assert.equal(style.title, 'Frequency distribution');
    assert.equal(style.xLabel, 'Bin Center');
    assert.equal(style.yLabel, 'Number of values');
    assert.deepEqual(style.seriesStyles, [], 'Derived frequency counts must not be rebound as original series');
    assert.equal(style.nativePlotStyles[0].graphDataSetId, plan.resultDatasetId);
    assert.equal(style.nativePlotStyles[0].style.filledBody.activation, 'unverified',
      'Unknown native fill activation must remain unverified');
  }else{
    const plan = result.prismDerivedGraphPlan;
    assert.ok(plan);
    assert.equal(result.prismMeta.component, 'scatter');
    assert.equal(plan.graphId, result.prismGraphId);
    assert.equal(style.nativePlotStyles.length, 4);
    assert.equal(style.seriesStyles.length, 2);
    assert.deepEqual(style.seriesStyles.map(s => s.dataSetId), plan.observedSourceDatasetIds);
    assert.deepEqual(style.seriesStyles.map(s => s.shape), ['circle', 'square']);
    assert.deepEqual(style.seriesStyles.map(s => s.symbolColor?.hex), ['#7da1d5', '#bdde85']);
  }
  assert.ok(!Object.keys(result).some(key => /nativeFitValues|nativeResultData/.test(key)),
    'Prism saved statistical results must not become active Graphitix results');
  return {family, graphId:result.prismGraphId, title:style.title,
    nativePlotCount:style.nativePlotStyles.length, projectedSeriesCount:style.seriesStyles.length};
}

(async()=>{
  if(process.argv.length !== 4) throw Error('Usage: node scripts/test-prism-derived-presentation-contract.cjs HISTOGRAM.prism DRUG-RESPONSE.prism');
  const outcomes = [await inspect(process.argv[2], 'frequency'), await inspect(process.argv[3], 'transformed-xy')];
  console.log(JSON.stringify({status:'PASS', outcomes},null,2));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
