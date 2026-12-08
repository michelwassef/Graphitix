'use strict';
// Independent native Prism data are an external oracle, never imported into
// a Graphitix computation. This validates the source-bound recipe and X-only
// transformation using the same engine as the production AG Grid DataViews.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const Zip = require('../libs/jszip.min.js');
const pako = require('../libs/pako.min.js');
const binary = require('../js/shared/prismBinary.js');
const sourceModel = require('../js/shared/prismSourceModel.js');
const analyses = require('../js/shared/prismAnalyses.js');
const { inspectFile } = require('./prism-semantic-projection-fixtures.cjs');
require('../js/shared/dataTransforms.js');

const clone = value => JSON.parse(JSON.stringify(value));
const lines = text => text.trimEnd().split(/\r?\n/).map(row => row.split(','));

async function inspectProject(filename){
  const zip = await Zip.loadAsync(await fs.readFile(filename), {checkCRC32:true});
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const sheets = Object.keys(zip.files).filter(name => /^data\/sheets\/[^/]+\/sheet\.json$/.test(name));
  const index = await sourceModel.buildModernIndex({
    document, additionalDataSheetIds:sheets.map(name => name.split('/')[2]),
    readJson: async name => JSON.parse(await zip.file(name).async('string')),
    readBinaryInfo: async (_graph, id) => {
      const entry = zip.file(`graphs/${id}/data.bin`);
      return entry ? binary.inspect(await entry.async('uint8array'), bytes => pako.inflate(bytes)) : null;
    }
  });
  assert.deepEqual(index.errors, []);
  const graphId = document.sheets.graphs.find(id => !!analyses.planNativeXTransformGraph(index, id));
  assert.ok(graphId, `Expected independently authored transform graph: ${filename}`);
  const plan = analyses.planNativeXTransformGraph(index, graphId);
  assert.deepEqual(plan.transform.transformSpec, {type:'log',base:10,pseudoCount:0});
  const source = index.tablesByUid.get(plan.sourceTableUid);
  const result = [...index.tablesByUid.values()].find(table => table.kind === 'derived'
    && table.originAnalysisUid === plan.transformAnalysisId && table.raw?.format === 'view');
  const sourceRows = lines(await zip.file(`data/tables/${source.raw.uid}/data.csv`).async('string'));
  const nativeResultRows = lines(await zip.file(`data/tables/${result.raw.uid}/data.csv`).async('string'));
  assert.equal(sourceRows.length,nativeResultRows.length);
  const original = [['label','X','Y1','Y2','Y3','Y4','Y5','Y6'],
    ...sourceRows.map(row=>['',...row])];
  const output = global.Shared.dataTransforms.applyTransform(original,plan.transform.transformSpec,
    {headerRows:1,startCol:1,endCol:1});
  assert.equal(output.ok,true,output.error);
  assert.equal(output.data.length,original.length);
  for(let i=0;i<sourceRows.length;i++){
    assert.ok(Math.abs(Number(output.data[i+1][1])-Number(nativeResultRows[i][1])) < 1e-12,
      `Prism native transformed X mismatch row ${i}`);
    assert.deepEqual(output.data[i+1].slice(2),original[i+1].slice(2),
      'Y measurements and replicate gaps must not change');
    assert.deepEqual(nativeResultRows[i].slice(2),sourceRows[i].slice(1),
      'Prism native Y values must match original Y values');
  }
  const nativeDescriptor = {
    sheet:index.analysesByUid.get(plan.transformAnalysisId).raw,
    parameters:index.analysesByUid.get(plan.transformAnalysisId).parameters,
    inputSheets:[source.sheetUid],
    inputDatasets:plan.observedSourceDatasetIds.slice(),
    sourceTable:{sheetId:source.sheetUid,format:source.raw.format,
      dataFormat:source.raw.dataFormat,xDataSet:source.raw.xDataSet,
      datasetIds:source.raw.dataSets.slice()}
  };
  assert.equal(analyses.parameterOnlyDefinition({nativeDescriptor}).engine,'dataTransforms');
  for(const mutation of [
    d=>{ d.parameters.content.calc.standardFunction.xTransform.function='LOG10(Y)'; },
    d=>{ d.parameters.content.calc.standardFunction.yTransform.enabled=true; },
    d=>{ d.parameters.content.calc.standardFunction.interchangeXY=true; },
    d=>{ d.inputDatasets.reverse(); },
    d=>{ d.sourceTable.format='grouped'; }
  ]){
    const invalid=clone(nativeDescriptor);mutation(invalid);
    assert.equal(analyses.parameterOnlyDefinition({nativeDescriptor:invalid}).engine,null,
      'Unverified native operation must fail closed');
  }
  // Unlike saved fitted coordinates, this bounded native recipe consists
  // exclusively of Prism's statistical *parameters*. Perturbing any unsupported
  // statistical choice must disable only fit execution, not the valid X transform.
  assert.equal(plan.fitRecipe?.modelId, 'doseResponse4pl');
  assert.equal(plan.fitRecipe?.parameterConfidenceMethod, 'profile-likelihood');
  assert.equal(plan.fitRecipe.datasetIds.length, 2);
  assert.deepEqual(Object.keys(plan.fitRecipe.initialValuesByDataset),plan.fitRecipe.datasetIds);
  const fitting = index.analysesByUid.get(plan.fitRecipe.analysisId);
  const originalFitParameters = fitting.parameters;
  const fitMutations = [
    p=>{ p.content.model.equation.definition = 'Y=Bottom+Top*X'; },
    p=>{ p.content.method.weighting.type = 'WEIGHT_BY_Y'; },
    p=>{ p.content.method.outliers.method = 'ROUT'; },
    p=>{ p.content.data.handleReplicatesAs = 'MEAN'; },
    p=>{ p.content.graph.curveBands.type = 'CONFIDENCE_BAND'; },
    p=>{ p.content.confidence.ciMethod = 'WALD'; },
    p=>{ p.content.model.constraints.Bottom = {type:'constant',value:0}; },
    p=>{ p.content.model.initialValues.Bottom[0].isAuto = false; }
  ];
  const nativeFirstSeedId=originalFitParameters.content.model.initialValues.Bottom[0].dataSet.col.uid;
  if(!plan.fitRecipe.datasetIds.includes(nativeFirstSeedId)){
    // Copied Prism project: stale seed UUIDs may be remapped only by exact
    // ordered column index and title; deliberately corrupt each independently.
    fitMutations.push(
      p=>{ p.content.model.initialValues.Top[0].dataSet.col.title='Wrong title'; },
      p=>{ p.content.model.initialValues.Bottom[0].dataSet.col.idx=99; }
    );
  }
  for(const mutate of fitMutations){
    const parameters=clone(originalFitParameters);
    mutate(parameters);
    const alteredIndex={...index,analysesByUid:new Map(index.analysesByUid)};
    alteredIndex.analysesByUid.set(fitting.uid,{...fitting,parameters});
    const fallback=analyses.planNativeXTransformGraph(alteredIndex,graphId);
    assert.ok(fallback && !fallback.fitRecipe,
      'Unsupported Prism statistics must retain observed transform but reject native fit');
  }
  const inspected=await inspectFile(filename,{prismGraphId:graphId});
  assert.deepEqual(inspected.errors,[]);
  assert.equal(inspected.result.prismGraphId,graphId);
  assert.equal(inspected.result.prismMeta.component,'scatter');
  assert.equal(inspected.result.prismMeta.partialNativePresentation,true);
  assert.deepEqual(inspected.result.prismDerivedGraphPlan.observedPlotIds,plan.observedPlotIds);
  assert.deepEqual(inspected.result.prismDerivedGraphPlan.omittedPlotIds,plan.omittedPlotIds);
  assert.ok(!Object.keys(inspected.result).some(key=>/nativeFitValues|nativeResultData/.test(key)),
    'Saved Prism fit values must not be installed as Graphitix outputs');
  return {graphId,sourceRowCount:sourceRows.length,observedPlots:plan.observedPlotIds.length,
    rejectedFitProfiles:fitMutations.length,
    recomputedFitCurvePlots:plan.fitRecipe.datasetIds.length,
    nativeProfileLikelihoodIntervalsSupported:false};
}
(async()=>{
  const atlas=path.resolve(process.argv[2]||'');
  if(!process.argv[2])throw Error('Usage: node scripts/test-prism-atlas-derived-xy.cjs ATLAS_DIRECTORY');
  const outcomes=[];
  for(const folder of ['drug-response','multiple-graph-types-merged']){
    outcomes.push(await inspectProject(path.join(atlas,folder,`${folder}.prism`)));
  }
  console.log(JSON.stringify({status:'PASS',independentPrismProjects:outcomes.length,
    originalObservationsOnly:true, readOnlyTransformParameterMapping:true,
    unverifiedTransformOperationsRejected:5,
    unsupportedNativeFitProfilesRejected:outcomes.reduce((total,item)=>total+item.rejectedFitProfiles,0),
    nativeSavedFitResultsImported:false, ownerComputed4plRecipes:outcomes.length, outcomes},null,2));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
