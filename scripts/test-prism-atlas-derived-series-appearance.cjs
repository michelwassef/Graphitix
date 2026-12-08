'use strict';

// Prism-authored projects are independent evidence. This test uses only
// native plot presentation and the verified source lineage; saved Prism
// numerical fit results are not read by the application or this test.
const assert = require('node:assert/strict');
const path = require('node:path');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
const importApi = global.Shared.tableImport;

async function inspectProject(file){
  const { result, errors } = await inspectFile(file);
  assert.deepEqual(errors, []);
  const plan = result.prismDerivedGraphPlan;
  const native = result.prismStyle.nativePlotStyles;
  const observed = result.prismStyle.seriesStyles;
  const presentation = result.prismMeta.prismDatasetPresentation;
  assert.equal(plan.observedSourceDatasetIds.length, 2);
  assert.equal(native.length, 4, 'Two observed plots and two fitted-curve plots');
  assert.equal(observed.length, 2, 'Only independently recomputed observations become point styles');
  assert.equal(presentation.length, 2);
  assert.deepEqual(observed.map(item => item.dataSetId), plan.observedSourceDatasetIds);
  assert.deepEqual(observed.map(item => item.plotObjectId).sort((a,b) => a-b),
    plan.observedPlotIds.map(Number).sort((a,b) => a-b));
  assert.deepEqual(observed.map(item => item.shape), ['circle','square']);
  assert.deepEqual(observed.map(item => item.symbolColor?.hex), ['#7da1d5','#bdde85']);
  assert.deepEqual(observed.map(item => item.symbolBorderColor?.hex), ['#285291','#579125']);
  assert.deepEqual(observed.map(item => item.nativeFitLineColor?.hex), ['#285291','#579125']);
  assert.deepEqual(presentation.map(item => item.sourceId), plan.observedSourceDatasetIds);
  assert.deepEqual(presentation.map(item => item.plotObjectId),
    observed.map(item => String(item.plotObjectId)));
  assert.ok(presentation.every(item => item.xyPresentation === 'individual'
    && item.connectLines === false && item.symbolsVisible === true));
  assert.equal(result.prismMeta.component, 'scatter');
  assert.ok(!Object.keys(result).some(key => /nativeFitValues|nativeResultData/.test(key)));

  const sourceIds = plan.observedSourceDatasetIds;
  const nativeInfo = { seriesStyles: native.map(item => item.style),
    seriesPlotModes: result.prismGraphBinary.seriesPlotTypes.map(item => ({ ...item })),
    seriesConnections: result.prismGraphBinary.seriesConnections.map(item => ({ ...item })),
    seriesLegendLabels: result.prismGraphBinary.seriesLegendLabels || [] };
  // The expected native signatures remain independently anchored to the
  // original graph. Mutations below are synthetic negative tests only.
  const graph = { inputDataSets: native.map(item => item.graphDataSetId),
    inputDataSetTitles: native.map(item => item.graphDataSetTitle) };
  // Native plot records are not ordered by their dataset index.
  graph.inputDataSets = [...native].sort((a,b) => a.graphDataSetIndex - b.graphDataSetIndex)
    .map(item => item.graphDataSetId);
  graph.inputDataSetTitles = [...native].sort((a,b) => a.graphDataSetIndex - b.graphDataSetIndex)
    .map(item => item.graphDataSetTitle);
  const titles = observed.map(item => item.dataSetTitle);
  const project = (testPlan = plan, testInfo = nativeInfo) =>
    importApi.projectPrismDerivedXYSeries(testInfo, graph, testPlan, sourceIds, titles);
  assert.equal(project()?.seriesStyles?.length, 2);
  const clone = value => structuredClone(value);
  const corruptions = [
    p => { p.observedResultDatasetIds[0] = 'stale-native-uuid'; },
    p => { p.observedSourceDatasetIds.reverse(); },
    p => { p.observedPlotIds = ['nonexistent', p.observedPlotIds[1]]; },
    p => { p.observedPlotIds[1] = p.observedPlotIds[0]; },
  ];
  for(const mutate of corruptions){
    const damaged = clone(plan);
    mutate(damaged);
    assert.equal(project(damaged), null, 'Ambiguous source/plot binding must fail closed');
  }
  const badStyle = clone(nativeInfo);
  badStyle.seriesStyles = badStyle.seriesStyles.filter(item => item.dataSetIndex !== 1);
  assert.equal(project(plan, badStyle), null);
  return { graphId: plan.graphId, sourceIds, plotIds:observed.map(item=>item.plotObjectId),
    shapes:observed.map(item=>item.shape), fills:observed.map(item=>item.symbolColor?.hex),
    curveColors:observed.map(item=>item.nativeFitLineColor?.hex) };
}

(async()=>{
  const atlas = process.argv[2];
  if(!atlas) throw Error('Usage: node scripts/test-prism-atlas-derived-series-appearance.cjs ATLAS_DIRECTORY');
  const outcomes=[];
  for(const project of ['drug-response','multiple-graph-types-merged']){
    outcomes.push(await inspectProject(path.join(path.resolve(atlas), project, `${project}.prism`)));
  }
  console.log(JSON.stringify({status:'PASS', independentPrismProjects:outcomes.length,
    sourceBoundPlotStyles:true, copiedNativePlotIdsSupported:true,
    savedPrismFitValuesImported:false, failClosedMutations:10, outcomes}, null, 2));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
