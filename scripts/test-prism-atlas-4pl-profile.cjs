'use strict';
// Independently Prism-authored nonlinear reference. Graphitix receives only
// source observations and native analysis parameters. Saved Prism estimates
// and confidence intervals are TEST ORACLES, never production inputs.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const Zip = require('../libs/jszip.min.js');
const pako = require('../libs/pako.min.js');
const binary = require('../js/shared/prismBinary.js');
const sourceModel = require('../js/shared/prismSourceModel.js');
const prismAnalyses = require('../js/shared/prismAnalyses.js');
global.window = global;
global.jStat = require('../libs/jstat.min.js');
require('../js/shared/regression.js');
const fit = global.Shared.regressionTools.fitRegression;
const testMethod = 'profile-likelihood';
const near = (a,b,tolerance,detail) => {
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<=tolerance,
    `${detail}: computed ${a}; reference ${b}; tolerance ${tolerance}`);
};
async function runFixture(file){
  const archive = await Zip.loadAsync(await fs.readFile(file),{checkCRC32:true});
  const readJson = async member => JSON.parse(await archive.file(member).async('string'));
  const document = await readJson('document.json');
  const index = await sourceModel.buildModernIndex({document,
    additionalDataSheetIds:Object.keys(archive.files)
      .filter(name=>/^data\/sheets\/[^/]+\/sheet\.json$/.test(name))
      .map(name=>name.split('/')[2]),
    readJson,
    readBinaryInfo:async (_graph,id)=>{
      const entry=archive.file(`graphs/${id}/data.bin`);
      return entry ? binary.inspect(await entry.async('uint8array'),bytes=>pako.inflate(bytes)):null;
    }
  });
  assert.deepEqual(index.errors,[]);
  const graphId=document.sheets.graphs.find(id=>prismAnalyses.planNativeXTransformGraph(index,id)?.fitRecipe);
  assert.ok(graphId,`Native 4PL graph not found in ${file}`);
  const plan=prismAnalyses.planNativeXTransformGraph(index,graphId);
  const recipe=plan.fitRecipe;
  assert.equal(recipe.modelId,'doseResponse4pl');
  assert.equal(recipe.parameterConfidenceMethod,testMethod);
  assert.equal(recipe.datasetIds.length,2);
  const source=index.tablesByUid.get(plan.sourceTableUid);
  assert.equal(source.raw.format,'xy');
  assert.equal(source.raw.dataFormat,'y_replicates');
  const originalRows=(await archive.file(`data/tables/${source.raw.uid}/data.csv`).async('string'))
    .trim().split(/\r?\n/).map(row=>row.split(','));
  assert.equal(originalRows.length,11);
  const saved=await readJson(`analyses/${recipe.analysisId}/results.json`);
  const savedModels=Object.values(saved.content.models).map(entry=>entry.value);
  assert.equal(savedModels.length,2);
  const outcomes=[];
  for(let index=0;index<2;index++){
    const nativeId=recipe.datasetIds[index];
    const seeds=recipe.initialValuesByDataset[nativeId];
    assert.ok(Object.values(seeds).every(Number.isFinite));
    // Each Prism Y-replicate group has three columns; blank replicates are
    // absent (not zero). Keep exact source measurements and group ordering.
    const points=originalRows.flatMap(row=>row.slice(1+3*index,4+3*index)
      .filter(value=>value.trim()!=='').map(value=>({x:Math.log10(Number(row[0])),y:Number(value)})));
    assert.equal(points.length,index===0?27:29);
    const model=fit(points,{modelId:recipe.modelId,method:recipe.method,fitSpec:{
      xScale:'log10',initialValues:seeds,confidenceLevel:recipe.confidenceLevel,
      parameterConfidenceMethod:testMethod
    }});
    assert.equal(model.profileLikelihood?.available,true,JSON.stringify(model.profileLikelihood));
    assert.equal(model.profileLikelihood.denominatorDof,points.length-4);
    assert.ok(model.coefficientStats.every(row=>row.confidenceMethod===testMethod));
    const savedModel=savedModels[index];
    const referenceParams=Object.fromEntries(Object.entries(savedModel.parameters)
      .map(([name,record])=>[name,Object.values(record)[0].value]));
    const names=[['Bottom','Bottom'],['Top','Top'],['LogIC50','LogEC50'],['HillSlope','HillSlope']];
    for(const [graphitixName,prismName] of names){
      const oracle=referenceParams[prismName];
      const p=model.profileLikelihood.parameters.find(entry=>entry.term===graphitixName);
      near(p.estimate,oracle.estimate,0.015,`${index} ${prismName} estimate`);
      near(p.lower,oracle.ci.lower,0.02,`${index} ${prismName} lower`);
      near(p.upper,oracle.ci.upper,0.02,`${index} ${prismName} upper`);
      assert.equal(p.lowerStatus,'ok');
      assert.equal(p.upperStatus,'ok');
    }
    const transformed=model.profileLikelihood.derived.find(item=>item.term==='IC50');
    assert.ok(transformed);
    near(transformed.estimate,referenceParams.EC50.estimate,2e-10,'EC50 estimate');
    near(transformed.lower,referenceParams.EC50.ci.lower,2e-10,'EC50 lower');
    near(transformed.upper,referenceParams.EC50.ci.upper,2e-10,'EC50 upper');
    assert.ok(!model.profileLikelihood.derived.some(entry=>entry.term==='Span'));
    const sse=Object.values(savedModel.goodnessOfFit.ss)[0].value;
    near(model.metrics.sse,sse,0.02,`${index} SSE`);
    const portable=global.Shared.regressionTools.createSummary(model);
    assert.equal(portable.profileLikelihood?.available,true);
    assert.equal(portable.fitSpec?.parameterConfidenceMethod,testMethod);
    assert.equal(portable.coefficientStats[0].ciLow,model.coefficientStats[0].ciLow);
    const changed=points.map((point,j)=>j===1?{...point,y:point.y+18}:point);
    const changedResult=fit(changed,{modelId:recipe.modelId,method:recipe.method,
      fitSpec:{xScale:'log10',initialValues:seeds,
        confidenceLevel:95,parameterConfidenceMethod:testMethod}});
    assert.equal(changedResult.profileLikelihood?.available,true);
    assert.ok(Math.abs(changedResult.metrics.sse-model.metrics.sse)>0.5);
    assert.notEqual(changedResult.profileLikelihood.parameters[0].lower,
      model.profileLikelihood.parameters[0].lower);
    outcomes.push({points:points.length,sse:model.metrics.sse,
      profileRefits:model.profileLikelihood.totalEvaluations});
  }
  return {file:path.basename(file),outcomes};
}
(async()=>{
  if(!process.argv[2])throw Error('Usage: node scripts/test-prism-atlas-4pl-profile.cjs PRISM_ATLAS');
  const outcomes=[];
  for(const name of ['drug-response','multiple-graph-types-merged']){
    outcomes.push(await runFixture(path.join(path.resolve(process.argv[2]),name,`${name}.prism`)));
  }
  console.log(JSON.stringify({status:'PASS',derivedPrismResultsUsedAsOraclesOnly:true,outcomes},null,2));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
