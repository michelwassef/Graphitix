'use strict';
// Independent Prism-authored native evidence. Saved Prism numerical results
// are read strictly by the assertion oracle, never supplied to the app.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const Zip=require('../libs/jszip.min.js');
const pako=require('../libs/pako.min.js');
const binary=require('../js/shared/prismBinary.js');
const sourceModel=require('../js/shared/prismSourceModel.js');
const analyses=require('../js/shared/prismAnalyses.js');
global.jStat=require('../libs/jstat.min.js');
const {inspectFile}=require('./prism-semantic-projection-fixtures.cjs');
const clone=value=>JSON.parse(JSON.stringify(value));
(async()=>{
  const atlas=process.argv[2];
  if(!atlas) throw Error('Usage: node scripts/test-prism-atlas-one-phase-decay.cjs ATLAS');
  const z=await Zip.loadAsync(await fs.readFile(path.resolve(atlas,'confidence-bands','confidence-bands.prism')),{checkCRC32:true});
  const readJson=async n=>JSON.parse(await z.file(n).async('string'));
  const document=await readJson('document.json');
  const index=await sourceModel.buildModernIndex({document,
    additionalDataSheetIds:Object.keys(z.files).filter(n=>/^data\/sheets\/[^/]+\/sheet.json$/.test(n)).map(n=>n.split('/')[2]),
    readJson,
    readBinaryInfo:async(_g,id)=>{
      const entry=z.file(`graphs/${id}/data.bin`);
      return entry ? binary.inspect(await entry.async('uint8array'),data=>pako.inflate(data)):null;
    }
  });
  assert.deepEqual(index.errors,[]);
  assert.equal(document.sheets.graphs.length,1);
  const graphId=document.sheets.graphs[0];
  const recipe=analyses.planNativeOnePhaseDecayGraph(index,graphId);
  assert.equal(recipe?.modelId,'onePhaseDecay');
  assert.equal(recipe?.confidenceBand,'confidence');
  assert.equal(recipe?.parameterConfidenceMethod,'profile-likelihood');
  assert.deepEqual(recipe?.observedPlotIds,['0']);
  assert.deepEqual(recipe?.fittedPlotIds,['1']);
  const source=[...index.tablesByUid.values()].find(t=>t.kind==='source');
  const csv=await z.file(`data/tables/${source.uid}/data.csv`).async('string');
  const points=csv.trim().split(/\r?\n/).flatMap(line=>{
    const [x,...ys]=line.split(',');
    return ys.filter(s=>s!=='').map(y=>({x:+x,y:+y}));
  });
  assert.equal(points.length,37);
  const fit=global.Shared.regressionTools.fitRegression(points,{
    modelId:recipe.modelId,method:recipe.method,
    fitSpec:{initialValues:recipe.initialValuesByDataset[recipe.datasetIds[0]],confidenceLevel:95,
      parameterConfidenceMethod:recipe.parameterConfidenceMethod}
  });
  assert.equal(fit.metrics.sampleSize,37);
  assert.equal(fit.intervals.samples.length,180);
  assert.ok(fit.intervals.samples.every(s=>Number.isFinite(s.y)&&s.ciLow<=s.y&&s.y<=s.ciHigh));
  const result=await readJson(`analyses/${recipe.analysisId}/results.json`);
  const reference=Object.values(result.content.models)[0].value;
  for(const [name,tol] of [['Y0',0.1],['Plateau',0.1],['K',1e-4]]){
    const expected=Object.values(reference.parameters[name])[0].value.estimate;
    assert.ok(Math.abs(fit.summary.parameters[name]-expected)<tol,{name,expected,actual:fit.summary.parameters[name]});
  }
  const profile = fit.profileLikelihood;
  assert.equal(profile?.method,'extra-sum-of-squares-F');
  assert.equal(profile?.available,true);
  assert.equal(profile?.denominatorDof,34);
  assert.equal(profile?.parameters?.length,3);
  assert.equal(profile?.derived?.length,2);
  for(const term of ['Y0','Plateau','K']){
    const native = Object.values(reference.parameters[term])[0].value.ci;
    const computed = profile.parameters.find(p => p.term === term);
    assert.equal(computed.lowerStatus,'ok');
    assert.equal(computed.upperStatus,'ok');
    const tolerance = term==='K'?2e-5:0.02;
    assert.ok(Math.abs(computed.lower-native.lower)<tolerance,{term,limit:'lower',computed,native});
    assert.ok(Math.abs(computed.upper-native.upper)<tolerance,{term,limit:'upper',computed,native});
    const shown=fit.coefficientStats.find(row=>row.term===term);
    assert.equal(shown.confidenceMethod,'profile-likelihood');
    assert.equal(shown.ciLow,computed.lower);
    assert.equal(shown.ciHigh,computed.upper);
  }
  for(const term of ['Half Life','Tau']){
    const native=Object.values(reference.parameters[term])[0].value.ci;
    const computed=profile.derived.find(row=>row.term===term);
    assert.ok(Math.abs(computed.lower-native.lower)<0.002,{term,limit:'lower',computed,native});
    assert.ok(Math.abs(computed.upper-native.upper)<0.002,{term,limit:'upper',computed,native});
  }
  // The Span confidence interval is not obtainable from either marginal
  // Y0 or Plateau interval. Prism likewise records it as undefined.
  assert.equal(profile.derived.some(row=>row.term==='Span'),false);
  const refSse=Object.values(reference.goodnessOfFit.ss)[0].value;
  assert.ok(Math.abs(fit.metrics.sse-refSse)<0.05);
  const bandTable=[...index.tablesByUid.values()].find(t=>t.kind==='derived'&&t.raw?.dataFormat==='y_plus_minus'&&t.raw?.xDataSetFormat==='y_single');
  assert.ok(bandTable,'Native confidence band reference table must exist');
  const [first]= (await z.file(`data/tables/${bandTable.uid}/data.csv`).async('string')).trim().split(/\r?\n/);
  const [x,y,upper]=first.split(',').map(Number);
  const point=fit.intervals.samples[0];
  assert.ok(Math.abs(point.x-x)<1e-6);
  assert.ok(Math.abs(point.y-y)<0.1);
  assert.ok(Math.abs((point.ciHigh-point.y)-upper)<0.1);
  const makeIndex=mutate=>{
    const analysesByUid=new Map(index.analysesByUid);
    const old=analysesByUid.get(recipe.analysisId);
    const edited={...old,raw:clone(old.raw),parameters:clone(old.parameters)};
    mutate(edited);
    analysesByUid.set(recipe.analysisId,edited);
    return {...index,analysesByUid};
  };
  const invalid=[
    a=>{a.parameters.content.model.equation.name='Other';},
    a=>{a.parameters.content.model.equation.definition='Y=Y0*X';},
    a=>{a.parameters.content.model.constraints.K.type='CONSTANT';},
    a=>{a.parameters.content.data.handleReplicatesAs='AVERAGE';},
    a=>{a.parameters.content.method.fittingMethod='ROBUST';},
    a=>{a.parameters.content.method.weighting.type='WEIGHT_BY_Y';},
    a=>{a.parameters.content.method.outliers.method='ROUT';},
    a=>{a.parameters.content.graph.curveBands.type='PREDICTION';},
    a=>{a.parameters.content.confidence.ciMethod='OTHER';},
    a=>{a.parameters.content.model.initialValues.K[0].dataSet.col.uid='foreign';},
    a=>{a.raw.inputDataSets[0].uid='foreign';}
  ];
  for(const mutate of invalid){
    assert.equal(analyses.planNativeOnePhaseDecayGraph(makeIndex(mutate),graphId),null);
  }
  const inspected=await inspectFile(path.resolve(atlas,'confidence-bands','confidence-bands.prism'));
  assert.deepEqual(inspected.errors,[]);
  assert.equal(inspected.result.prismMeta?.prismDatasetPresentation?.[0]?.xyPresentation,'individual');
  assert.equal(inspected.result.prismNativeFitRecipe?.analysisId,recipe.analysisId);
  assert.ok(!Object.keys(inspected.result).some(key=>/nativeFitValues|nativeResultData/.test(key)));
  console.log(JSON.stringify({status:'PASS',observations:points.length,
    parameters:fit.summary.parameters,sse:fit.metrics.sse,nativeReferenceSse:refSse,
    profileLikelihood:profile,
    confidenceBandComparison:{computed:{y:point.y,halfwidth:point.ciHigh-point.y},
    savedNative:{y,halfwidth:upper}},unsupportedNativeVariantsRejected:invalid.length},null,2));
})().catch(err=>{console.error(err.stack||err);process.exitCode=1;});
