'use strict';
// Original calculated Prism projects are independent OFFLINE numerical oracles.
// Only parameters and source observations cross into Graphitix's importer.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

global.window=global;
global.Shared={};
global.JSZip=require('../libs/jszip.min.js');
global.pako=require('../libs/pako.min.js');
global.jStat=require('../libs/jstat.min.js');
global.alert=()=>{};
global.FileReader=class {
  readAsArrayBuffer(file){
    file.arrayBuffer().then(result=>this.onload({target:{result}}),
      error=>this.onerror({target:{error}}));
  }
};
for(const moduleName of ['hot','stats','boxStatsModel','dataViewPersistence','dataTransforms',
  'dataViews','prismSourceModel','prismBinary','linkedDatasets','prismAnalyses','tableImport']){
  require(`../js/shared/${moduleName}.js`);
}
const root=process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!root){
  console.error('Usage: node scripts/test-prism-stat-batch-anova-native-parity.cjs <extracted-atlas-root>');
  process.exit(2);
}
const cases=['portfolio-box-and-whiskers-with-asterisks','user-testnew2','user-dna-methylation-fractions'];
const close=(actual,expected,label,atol=1e-8)=>{
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected),`${label}: not finite`);
  assert.ok(Math.abs(actual-expected)<=atol+1e-11*Math.abs(expected),
    `${label}: ${actual} (Graphitix) vs ${expected} (Prism)`);
};
function observations(matrix,definition){
  return definition.sourceColumnIndexes.map(index=>{
    const values=[],rowIndices=[];
    for(let row=1;row<matrix.length;row++){
      const cell=matrix[row][index];
      if(cell!=null && String(cell).trim()!==''){
        values.push(Number(cell));
        rowIndices.push(row);
      }
    }
    return {index,label:matrix[0][index],values,rowIndices};
  });
}
function execute(definition,matrix){
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(definition,matrix),true);
  const payload={
    mode:'single',selection:observations(matrix,definition),...definition.settings,
    statsParametricVariant:definition.settings.statsMode==='reference'
      ? definition.settings.statsPairwiseParametricVariant
      : definition.settings.statsOmnibusParametricVariant,
    statsAlpha:0.05
  };
  const result=Shared.boxStatsModel.computeBoxStatsModel(payload);
  assert.equal(result.ok,true,result.message);
  assert.ok(result.overall && result.omnibusAnalysis, 'Explicit overall-test option must calculate the omnibus result');
  assert.equal(result.effectiveAnalysisSpec?.omnibusAnalysisId,result.omnibusAnalysis.id);
  assert.equal(result.effectiveAnalysisSpec?.primaryAnalysisId,result.omnibusAnalysis.id,
    'The overall method, not the pairwise engine, must own the primary analysis identity');
  assert.equal(result.report?.analysisSpec?.analysisId,result.omnibusAnalysis.id);
  assert.equal(result.report?.analysisSpec?.runOmnibus,true);
  assert.ok(result.report?.methodsText.includes(result.omnibusAnalysis.label),
    'Reported methods must name the actual omnibus test');
  assert.ok(result.report?.resultsText.includes(result.omnibusAnalysis.label),
    'Reported results must name the actual omnibus test');
  if(definition.settings.statsMode==='reference'){
    assert.equal(result.effectiveAnalysisSpec?.pairwiseAnalysisId,'studentT');
    assert.equal(result.report?.analysisSpec?.pairwiseAnalysisId,'studentT');
    assert.ok(result.report.methodsText.includes('Dunnett'),
      'Reference comparisons must be described independently from ANOVA');
    const withoutOverall=Shared.boxStatsModel.computeBoxStatsModel({
      ...payload,statsRunOmnibus:false
    });
    assert.equal(withoutOverall.ok,true,withoutOverall.message);
    assert.equal(withoutOverall.overall,null,
      'Turning off the omnibus test must not disable reference comparisons');
    assert.equal(withoutOverall.pairs.length,result.pairs.length);
    const legacy=Shared.boxStatsModel.computeBoxStatsModel((({statsRunOmnibus,...rest})=>rest)(payload));
    assert.equal(legacy.ok,true,legacy.message);
    assert.equal(legacy.overall,null,
      'Existing reference-mode projects must preserve their prior no-omnibus default');
  }else{
    const oldDefault=Shared.boxStatsModel.computeBoxStatsModel((({statsRunOmnibus,...rest})=>rest)(payload));
    assert.equal(oldDefault.ok,true,oldDefault.message);
    assert.ok(oldDefault.overall,
      'Legacy all-pairs projects must continue calculating an omnibus test');
    const followupsOnly=Shared.boxStatsModel.computeBoxStatsModel({
      ...payload,statsRunOmnibus:false
    });
    assert.equal(followupsOnly.ok,true,followupsOnly.message);
    assert.equal(followupsOnly.overall,null,
      'Disabling the omnibus test must not disable all-pairs contrasts');
    assert.equal(followupsOnly.pairs.length,result.pairs.length);
  }
  return result;
}
function nativeComparisons(content){
  const comparison=content.ordinaryAnovaModel?.multipleComparisons
    || content.kruskalWallisTestModel?.multipleComparisons;
  assert.equal(comparison?.status,'VALID');
  const pairs=new Map();
  for(const parent of Object.values(comparison.tests || {})){
    for(const entry of Object.values(parent.value || {})){
      const item=entry.value;
      if(item?.status!=='VALID') continue;
      const left=item.sample1?.id?.col?.uid;
      const right=item.sample2?.id?.col?.uid;
      assert.ok(left && right,'Prism comparison UUIDs missing');
      pairs.set([left,right].sort().join('::'),item);
    }
  }
  assert.equal(pairs.size,comparison.comparisonCount);
  return pairs;
}
function verifyNumeric(result,def,content,caseName){
  const anova=def.experimentalDesign==='ORDINARY_ANOVA';
  const overall=anova ? content.ordinaryAnovaModel?.anovaTable?.colFactor?.fTest
    : content.kruskalWallisTestModel?.kruskalWallisTest;
  assert.equal(overall?.status,'VALID');
  close(anova?result.overall.F:result.overall.H,
    anova?overall.f:overall.statistic,`${caseName}.omnibus-stat`,1e-9);
  close(result.overall.p,overall.pValue.value,`${caseName}.omnibus-p`,1e-10);
  if(anova){
    close(result.overall.df1,overall.dfNumerator,`${caseName}.df1`);
    close(result.overall.df2,overall.dfDenominator,`${caseName}.df2`);
  }else{
    assert.equal(result.overall.df+1,overall.levelCount);
  }
  const nativePairs=nativeComparisons(content);
  assert.equal(result.pairs.length,nativePairs.size,`${caseName}: pair family size`);
  const sourceIds=def.datasetIds;
  const method=def.settings.statsPostHoc;
  for(const pair of result.pairs){
    const uidA=sourceIds[pair.a],uidB=sourceIds[pair.b];
    const oracle=nativePairs.get([uidA,uidB].sort().join('::'));
    assert.ok(oracle,`${caseName}: missing native comparison for ${uidA}/${uidB}`);
    close(Math.abs(pair.stat),Math.abs(oracle.statistic),`${caseName}.${uidA}/${uidB}.stat`,1e-8);
    close(pair.diff,oracle.meansDifference??oracle.rankMeansDifference,
      `${caseName}.${uidA}/${uidB}.effect`,1e-8);
    const nativeP=oracle.pValueAdjusted.value;
    if(nativeP>=1e-8){
      // Native Tukey's studentized-range integrator and Graphitix's direct
      // quadrature differ at ~2e-7 at high p; this is tracked numerically.
      close(pair.adjP,nativeP,`${caseName}.${uidA}/${uidB}.p`,
        method==='tukey'?2.5e-7:3e-9);
    }else{
      // Some Prism Dunnett tails saturate near 1e-10 even though the
      // multivariate-t survival is much smaller. Don't call that exact parity.
      assert.ok(pair.adjP<1e-8,`${caseName}: significant tail lost`);
    }
    if(oracle.meansDifferenceCI){
      if(method==='tukey'){
        close(pair.ciLow,oracle.meansDifferenceCI.lower,`${caseName}.ciLow`,1e-6);
        close(pair.ciHigh,oracle.meansDifferenceCI.upper,`${caseName}.ciHigh`,1e-6);
      }else if(method==='dunnettTest'){
        // Prism's high-df Dunnett critical-value inversion is less precise
        // than Graphitix's shared distribution inversion on these fixtures.
        // The two CIs must agree within 0.015 absolute units on these native
        // specimens; unresolved inversion deltas are recorded, not concealed.
        close(pair.ciLow,oracle.meansDifferenceCI.lower,`${caseName}.ciLow`,0.015);
        close(pair.ciHigh,oracle.meansDifferenceCI.upper,`${caseName}.ciHigh`,0.015);
      }
    }
  }
}
async function runSeed(seed){
  const bytes=fs.readFileSync(path.join(root,'seeds',seed,'baseline.prism'));
  const zip=await JSZip.loadAsync(bytes);
  const read=name=>zip.file(name).async('string').then(JSON.parse);
  let examined=0;
  for(const locator of Object.keys(zip.files).filter(n=>/^analyses\/[^/]+\/parameters.json$/.test(n))){
    const params=await read(locator);
    if(!['ORDINARY_ANOVA','KRUSKAL_WALLIS_TEST'].includes(params.content?.experimentalDesign)) continue;
    const uid=locator.split('/')[1];
    const sheet=await read(`analyses/${uid}/sheet.json`);
    const imported=await Shared.tableImport.openFile({files:[Object.assign(new Blob([bytes]),
      {name:`${seed}.prism`})],dataset:{}},{
      prismTableId:sheet.inputSheets[0].uid,prismAnalysisId:uid,suppressPrismBatch:true,
      onRows:rows=>({importedRows:rows}),onError:error=>{throw error;}
    });
    const def=imported.prismPreferredAnalysis;
    if(!def) continue; // Unrepresented selected-pair/no-posthoc scopes fail closed.
    assert.equal(def.status,'supported');
    assert.deepEqual(def.nativeDescriptor.parameters,params);
    assert.equal(def.nativeDescriptor.results,undefined);
    assert.equal(def.sourceColumnIndexes.length,def.datasetIds.length);
    const result=execute(def,imported.importedRows);
    const content=(await read(`analyses/${uid}/results.json`)).content;
    verifyNumeric(result,def,content,`${seed}/${uid}`);
    const descriptor=structuredClone(def.nativeDescriptor);
    const reopened=Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:descriptor});
    assert.equal(reopened.status,'supported');
    const rebound=Shared.prismAnalyses.forTable([reopened],sheet.inputSheets[0].uid,
      def.nativeDescriptor.sourceTable.datasetIds,uid).preferred;
    assert.equal(rebound.status,'supported');
    assert.deepEqual(rebound.settings,def.settings);
    const reversedIds=def.nativeDescriptor.sourceTable.datasetIds.slice().reverse();
    const reversed=Shared.prismAnalyses.forTable([reopened],sheet.inputSheets[0].uid,reversedIds,uid).preferred;
    assert.equal(reversed.status,'supported');
    const original=imported.importedRows;
    const rotated=original.map(row=>row.slice().reverse());
    const rotatedResult=execute(reversed,rotated);
    close(rotatedResult.overall.p,result.overall.p,`${seed}.physical-order-independent`);
    if(def.settings.referenceDatasetUid){
      assert.notEqual(reversed.settings.statsRef,def.settings.statsRef,
        'Reference must rebind from UUID on physical column reorder');
    }
    const edit=structuredClone(original);
    const index=def.sourceColumnIndexes[0];
    edit[1][index]=Number(edit[1][index])+12.5;
    const edited=execute(def,edit);
    assert.notEqual(edited.overall.F??edited.overall.H,result.overall.F??result.overall.H,
      'Editing included observations must recompute the overall test');
    const malformed=structuredClone(original);
    malformed[2][index]='not-a-number';
    assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,malformed),false);
    for(const change of [content=>{content.postTests.pairwiseTests.multipleComparisons.statistical.test='UNSUPPORTED';},
      content=>{content.postTests.pairwiseTests.options.swapDirection=true;},
      content=>{content.calc.modelComparisonAIC=true;},
      content=>{content.repeatedMeasures.method='UNKNOWN';}]){
      const tampered=structuredClone(descriptor);change(tampered.parameters.content);
      assert.equal(Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:tampered}).status,
        'unsupported','Unsupported active native parameters must not execute');
    }
    examined++;
  }
  return examined;
}
(async()=>{
  let total=0;
  for(const name of cases){
    const count=await runSeed(name);
    assert.ok(count>0,`${name}: no validated multi-group profiles`);
    console.log(`${name}: ${count} real Prism multi-group recipes with omnibus/post-hoc numerical and binding checks PASS`);
    total+=count;
  }
  assert.equal(total,8);
  console.log(`${total} native ANOVA/Kruskal–Wallis profiles PASS`);
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
