'use strict';
// A single strict Prism ANOVA translator for six correction profiles. Native
// numerical results are read solely as AFTER-THE-FACT test oracles.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
global.window=global;global.Shared={};
global.JSZip=require('../libs/jszip.min.js');
global.pako=require('../libs/pako.min.js');
global.jStat=require('../libs/jstat.min.js');
global.alert=()=>{};
global.FileReader=class{
  readAsArrayBuffer(file){
    file.arrayBuffer().then(result=>this.onload({target:{result}}),
      error=>this.onerror({target:{error}}));
  }
};
for(const name of ['hot','stats','boxStatsModel','dataViewPersistence',
  'dataTransforms','dataViews','prismSourceModel','prismBinary','linkedDatasets',
  'prismAnalyses','tableImport']) require(`../js/shared/${name}.js`);
const atlas=process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!atlas) throw new Error('Pass the extracted Prism atlas root.');
const cases=[
  ['recipe-posttest-bonferroni-dunn','bonferroni','STATISTICAL'],
  ['recipe-posttest-bonferroni-sidak','sidak','STATISTICAL'],
  ['recipe-posttest-holm-sidak','holm-sidak','STATISTICAL'],
  ['recipe-posttest-no-correction','none','NO_CORRECTION'],
  ['recipe-fdr-benjamini-hochberg','bh','FDR'],
  ['recipe-fdr-benjamini-yekutieli','by','FDR']
];
function close(actual,expected,label,tolerance=1e-10){
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected),`${label}: non-finite`);
  assert.ok(Math.abs(actual-expected)<=tolerance+Math.abs(expected)*1e-9,
    `${label}: Graphitix ${actual}, Prism ${expected}`);
}
function compute(def,rows){
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,rows),true);
  const selection=def.sourceColumnIndexes.map(index=>{
    const values=[],rowIndices=[];
    for(let row=1;row<rows.length;row++){
      const cell=rows[row]?.[index];
      if(cell == null || String(cell).trim()==='') continue;
      values.push(Number(cell));rowIndices.push(row);
    }
    return {index,label:rows[0][index],values,rowIndices};
  });
  const result=Shared.boxStatsModel.computeBoxStatsModel({
    mode:'single',selection,...def.settings,
    statsParametricVariant:def.settings.statsPairwiseParametricVariant,
    statsAlpha:0.05
  });
  assert.equal(result.ok,true,result.message);
  assert.equal(result.report.analysisSpec.analysisId,'oneWayAnova',
    'The omnibus test, not its pairwise t-test, must own the report identity');
  assert.equal(result.effectiveAnalysisSpec.primaryAnalysisId,'oneWayAnova');
  assert.equal(result.effectiveAnalysisSpec.pairwiseAnalysisId,'studentT');
  assert.equal(result.pairs.length,3,'Family consists of three control comparisons');
  assert.equal(result.correctionCount,3,'No phantom all-pairs correction family');
  assert.ok(result.overall && result.overall.F);
  return result;
}
function nativeComparisons(content){
  const native=content.ordinaryAnovaModel.multipleComparisons;
  assert.equal(native.status,'VALID');
  assert.equal(native.comparisonCount,3);
  const oracles=new Map();
  for(const group of Object.values(native.tests||{})){
    for(const entry of Object.values(group.value||{})){
      const item=entry.value;
      if(item?.status!=='VALID') continue;
      const ids=[item.sample1.id.col.uid,item.sample2.id.col.uid].sort();
      oracles.set(ids.join('::'),item);
    }
  }
  assert.equal(oracles.size,3);
  return {native,oracles};
}
async function checkFixture([fixture,correction,selector]){
  const filename=path.join(atlas,'variants',fixture,'project.prism');
  const bytes=fs.readFileSync(filename);
  const zip=await JSZip.loadAsync(bytes);
  const json=name=>zip.file(name).async('string').then(JSON.parse);
  const analyses=[];
  for(const file of Object.keys(zip.files).filter(file=>/^analyses\/[^/]+\/parameters.json$/.test(file))){
    const params=await json(file);
    if(params.content?.experimentalDesign==='ORDINARY_ANOVA')
      analyses.push({uid:file.split('/')[1],params});
  }
  assert.equal(analyses.length,1);
  const {uid,params}=analyses[0];
  const sheet=await json(`analyses/${uid}/sheet.json`);
  assert.equal(sheet.isCalculated,true);
  const imported=await Shared.tableImport.openFile({
    files:[Object.assign(new Blob([bytes]),{name:`${fixture}.prism`})],dataset:{}
  },{
    prismTableId:sheet.inputSheets[0].uid,prismAnalysisId:uid,
    suppressPrismBatch:true,onRows:rows=>({rows}),onError:error=>{throw error;}
  });
  assert.equal(imported.prismMeta.adapter,'box-single');
  const def=imported.prismPreferredAnalysis;
  assert.equal(def?.status,'supported',`native recipe unavailable: ${fixture}`);
  assert.deepEqual(def.nativeDescriptor.parameters,params);
  assert.equal(def.nativeDescriptor.results,undefined);
  assert.equal(def.settings.statsMode,'reference');
  assert.equal(def.settings.statsRunOmnibus,true);
  assert.equal(def.settings.statsPostHoc,'anovaPooled');
  assert.equal(def.settings.statsCorrection,correction);
  assert.equal(params.content.postTests.pairwiseTests.multipleComparisons.type,selector);
  const result=compute(def,imported.rows);
  if(correction==='bonferroni'||correction==='sidak'){
    assert.equal(result.effectiveAnalysisSpec.ciType,
      `${correction}-adjusted-marginal`);
    assert.ok(result.report.methodsText.includes('family-wise confidence intervals'),
      'The report must identify the calibrated comparison-family interval');
  }else if(selector==='FDR'){
    assert.ok(result.report.methodsText.includes('false-discovery-rate procedure'));
    assert.ok(!result.report.methodsText.includes('family-wise α = 0.05).'),
      'FDR control cannot be misreported as family-wise error control');
  }
  const nativeResult=(await json(`analyses/${uid}/results.json`)).content;
  const overall=nativeResult.ordinaryAnovaModel.anovaTable.colFactor.fTest;
  assert.equal(overall.status,'VALID');
  close(result.overall.F,overall.f,`${fixture}.F`);
  close(result.overall.p,overall.pValue.value,`${fixture}.omnibus-p`);
  close(result.overall.df1,overall.dfNumerator,`${fixture}.df1`);
  close(result.overall.df2,overall.dfDenominator,`${fixture}.df2`);
  const {native,oracles}=nativeComparisons(nativeResult);
  const mapped=def.datasetIds;
  for(const pair of result.pairs){
    const key=[mapped[pair.a],mapped[pair.b]].sort().join('::');
    const oracle=oracles.get(key);
    assert.ok(oracle,`${fixture}: incorrect reference or comparison UUID`);
    close(Math.abs(pair.stat),Math.abs(oracle.statistic),`${fixture}.t`);
    close(pair.df,oracle.df,`${fixture}.df`);
    close(Math.abs(pair.diff),Math.abs(oracle.meansDifference),`${fixture}.mean-difference`);
    const nativeIndividualP=oracle.pValueIndividual?.value
      ?? oracle.pValueAdjusted?.value;
    if(correction==='none'||selector==='FDR')
      close(pair.rawP,nativeIndividualP,`${fixture}.unadjusted-p`);
    const expectedCorrected=oracle.pValueAdjusted?.value ?? oracle.qValue?.value
      ?? oracle.pValueIndividual?.value;
    close(pair.adjP,expectedCorrected,`${fixture}.corrected-p`);
    if(oracle.meansDifferenceCI){
      close(pair.ciLow,oracle.meansDifferenceCI.lower,`${fixture}.adjusted-ci-low`,2e-8);
      close(pair.ciHigh,oracle.meansDifferenceCI.upper,`${fixture}.adjusted-ci-high`,2e-8);
    }
    if(oracle.qValue) assert.equal(pair.adjP<=0.05,oracle.qValue.isDiscovery,
      `${fixture}.FDR-decision`);
  }
  if(selector==='FDR') assert.equal(result.pairs.filter(pair=>pair.adjP<=0.05).length,
    native.discoveryCount);
  if(selector==='STATISTICAL') assert.equal(result.pairs.filter(pair=>pair.adjP<=0.05).length,
    native.significantCount);
  const descriptor=structuredClone(def.nativeDescriptor);
  const revived=Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:descriptor});
  assert.equal(revived.status,'supported');
  const originalIds=descriptor.sourceTable.datasetIds;
  const rebound=Shared.prismAnalyses.forTable([revived],sheet.inputSheets[0].uid,
    originalIds,uid).preferred;
  assert.deepEqual(rebound.settings,def.settings);
  const reversed=Shared.prismAnalyses.forTable([revived],sheet.inputSheets[0].uid,
    originalIds.slice().reverse(),uid).preferred;
  assert.equal(reversed.status,'supported');
  assert.notEqual(reversed.settings.statsRef,def.settings.statsRef,
    'Reference physical index must be recalculated from source UUID');
  const reverseResult=compute(reversed,imported.rows.map(row=>row.slice().reverse()));
  close(reverseResult.overall.p,result.overall.p,`${fixture}.reorder-omnibus`);
  for(const pair of result.pairs){
    const ids=[mapped[pair.a],mapped[pair.b]].sort().join('::');
    const physical=reverseResult.pairs.find(other=>
      [reversed.datasetIds[other.a],reversed.datasetIds[other.b]].sort().join('::')===ids);
    assert.ok(physical);
    close(physical.adjP,pair.adjP,`${fixture}.reorder-corrected-p`);
  }
  const edited=structuredClone(imported.rows);
  edited[1][def.sourceColumnIndexes[0]]=Number(edited[1][def.sourceColumnIndexes[0]])+4;
  assert.notEqual(compute(def,edited).overall.F,result.overall.F,
    'An observation change must force a fresh ANOVA calculation');
  const malformed=structuredClone(imported.rows);
  malformed[1][def.sourceColumnIndexes[0]]='bad-value';
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,malformed),false);
  for(const tamper of [
    p=>{p.postTests.pairwiseTests.options.swapDirection=true;},
    p=>{p.postTests.pairwiseTests.multipleComparisons.type='UNKNOWN';},
    p=>{p.postTests.pairwiseTests.pairwiseDesign.controlID.col.uid='MISSING_UUID';},
    p=>{p.calc.modelComparisonAIC=true;}
  ]){
    const forbidden=structuredClone(descriptor);
    tamper(forbidden.parameters.content);
    assert.equal(Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:forbidden}).status,
      'unsupported',`${fixture}: invalid native settings must fail closed`);
  }
  console.log(`PASS ${fixture}: ANOVA + ${correction}, 3 contrasts, numeric parity, UUIDs, source edits`);
}
(async()=>{
  for(const item of cases) await checkFixture(item);
  console.log(`PASS ${cases.length} new corrected ANOVA Prism profiles (18 genuine post-hoc oracle comparisons)`);
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
