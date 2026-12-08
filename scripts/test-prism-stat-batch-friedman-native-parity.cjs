'use strict';
// Real native Prism results are independent *offline* numerical oracles.
// Imported analysis definitions contain parameters and source UUIDs only.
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
for(const name of ['hot','stats','boxStatsModel','dataViewPersistence','dataTransforms',
  'dataViews','prismSourceModel','prismBinary','linkedDatasets','prismAnalyses','tableImport']){
  require(`../js/shared/${name}.js`);
}
const atlas=process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!atlas) throw new Error('Usage: node scripts/test-prism-stat-batch-friedman-native-parity.cjs ATLAS_ROOT');
const file=path.join(atlas,'variants','recipe-one-way-friedman-test-none','project.prism');
const close=(actual,expected,label,tolerance=1e-11)=>{
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected),`${label}: not finite`);
  assert.ok(Math.abs(actual-expected)<=tolerance+Math.abs(expected)*1e-10,
    `${label}: Graphitix=${actual} Prism=${expected}`);
};
function selectedObservations(definition,rows){
  return definition.sourceColumnIndexes.map(index=>{
    const values=[],rowIndices=[];
    for(let row=1;row<rows.length;row++){
      const value=rows[row]?.[index];
      if(value==null || String(value).trim()==='') continue;
      values.push(Number(value));rowIndices.push(row);
    }
    return {index,label:rows[0][index],values,rowIndices};
  });
}
function calculate(definition,rows){
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(definition,rows),true);
  const result=Shared.boxStatsModel.computeBoxStatsModel({
    mode:'single',selection:selectedObservations(definition,rows),
    ...definition.settings,statsAlpha:0.05
  });
  assert.equal(result.ok,true,result.message);
  assert.equal(result.overall?.method,'friedman');
  assert.equal(result.overall?.calibrationMethod,'exact');
  assert.equal(result.omnibusAnalysis?.id,'friedman');
  assert.equal(result.pairs.length,3);
  assert.equal(result.effectivePostHoc,'friedmanDunn');
  assert.equal(result.effectiveComparisonMethod,'bonferroni');
  return result;
}
function independentExactFriedman(groups){
  const k=groups.length,n=groups[0].length;
  // Independent enumerator: rank each subject, enumerate all k!^n assignments
  // for small inputs; do not reuse the production DP or its rank routine.
  function ranks(row){
    const order=row.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v);
    const result=new Array(k);
    for(let a=0;a<k;){
      let b=a+1;
      while(b<k && order[b].v===order[a].v) b++;
      for(let c=a;c<b;c++) result[order[c].i]=(a+1+b)/2;
      a=b;
    }
    return result;
  }
  function perms(indices){
    if(indices.length===0)return [[]];
    return indices.flatMap((id,i)=>perms(indices.filter((_,j)=>i!==j)).map(rest=>[id,...rest]));
  }
  const ranksBySubject=Array.from({length:n},(_,subject)=>ranks(groups.map(group=>group[subject])));
  let tieTerm=0;
  for(let subject=0;subject<n;subject++){
    const frequencies=new Map();
    for(const rank of ranksBySubject[subject]) frequencies.set(rank,(frequencies.get(rank)||0)+1);
    for(const count of frequencies.values()) tieTerm+=count**3-count;
  }
  const correction=1-tieTerm/(n*k*(k*k-1));
  function statistic(sums){
    const q=12/(n*k*(k+1))*sums.reduce((acc,r)=>acc+r*r,0)-3*n*(k+1);
    return correction>0?q/correction:0;
  }
  const observedSums=Array.from({length:k},(_,column)=>ranksBySubject.reduce((sum,row)=>sum+row[column],0));
  const observed=statistic(observedSums);
  const permutations=perms(Array.from({length:k},(_,i)=>i));
  let total=0,extreme=0;
  function recurse(subject,sums){
    if(subject===n){
      total++;
      if(statistic(sums)>=observed-1e-12) extreme++;
      return;
    }
    for(const permutation of permutations){
      const next=sums.map((v,i)=>v+ranksBySubject[subject][permutation[i]]);
      recurse(subject+1,next);
    }
  }
  recurse(0,new Array(k).fill(0));
  return {q:observed,p:extreme/total};
}
async function main(){
  const bytes=fs.readFileSync(file);
  const archive=await JSZip.loadAsync(bytes);
  const json=name=>archive.file(name).async('string').then(JSON.parse);
  const match=[];
  for(const name of Object.keys(archive.files).filter(key=>/^analyses\/[^/]+\/parameters.json$/.test(key))){
    const params=await json(name);
    if(params.content?.experimentalDesign==='FRIEDMAN_TEST') match.push(name.split('/')[1]);
  }
  assert.equal(match.length,1);
  const uid=match[0],sheet=await json(`analyses/${uid}/sheet.json`);
  assert.equal(sheet.isCalculated,true);
  const oracle=(await json(`analyses/${uid}/results.json`)).content.friedmanTestModel;
  assert.equal(oracle.status,'VALID');
  assert.equal(oracle.multipleComparisons.method,'Dunn');
  const imported=await Shared.tableImport.openFile({
    files:[Object.assign(new Blob([bytes]),{name:'friedman.prism'})],dataset:{}
  },{
    prismTableId:sheet.inputSheets[0].uid,prismAnalysisId:uid,
    suppressPrismBatch:true,onRows:rows=>({rows}),onError:err=>{throw err;}
  });
  assert.equal(imported.prismMeta.adapter,'box-single');
  const definition=imported.prismPreferredAnalysis;
  assert.equal(definition?.status,'supported');
  assert.equal(definition.settings.statsPaired,true);
  assert.equal(definition.settings.statsResamplingMode,'exact');
  assert.equal(definition.settings.statsPostHoc,'friedmanDunn');
  assert.equal(definition.settings.referenceDatasetUid,definition.datasetIds[0]);
  assert.equal(Object.hasOwn(definition.nativeDescriptor,'results'),false);
  const result=calculate(definition,imported.rows);
  const expected=oracle.friedmanTest;
  close(result.overall.Q,expected.statistic,'Friedman Q');
  close(result.overall.p,expected.pValueExact.value,'Friedman exact p',1e-16);
  close(result.overall.kendallsW,1,'Kendall W');
  const nativePairs=[];
  for(const first of Object.values(oracle.multipleComparisons.tests)){
    for(const second of Object.values(first.value)) nativePairs.push(second.value);
  }
  assert.equal(nativePairs.length,3);
  for(let i=0;i<3;i++){
    const native=nativePairs[i],actual=result.pairs[i];
    close(actual.stat,native.statistic,`Dunn ${i} z`);
    close(actual.diff,native.rankSumsDifference,`Dunn ${i} rank difference`);
    close(actual.adjP,native.pValueAdjusted.value,`Dunn ${i} adjusted p`,1e-12);
  }
  // A persisted descriptor is re-translated; physical columns are not reused.
  const reconstructed=Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:structuredClone(definition.nativeDescriptor)});
  const rebound=Shared.prismAnalyses.forTable([reconstructed],sheet.inputSheets[0].uid,
    definition.nativeDescriptor.sourceTable.datasetIds,uid).preferred;
  close(calculate(rebound,imported.rows).overall.p,result.overall.p,'descriptor replay');
  const reversedIds=definition.nativeDescriptor.sourceTable.datasetIds.slice().reverse();
  const reversed=Shared.prismAnalyses.forTable([reconstructed],sheet.inputSheets[0].uid,reversedIds,uid).preferred;
  const reversedRows=imported.rows.map(row=>row.slice().reverse());
  close(calculate(reversed,reversedRows).overall.p,result.overall.p,'UUID rebinding');
  for(const [i,pair] of calculate(reversed,reversedRows).pairs.entries()){
    close(pair.adjP,result.pairs[i].adjP,`reordered Friedman–Dunn rank ${i}`,1e-12);
  }
  const changed=structuredClone(imported.rows);
  const control=definition.sourceColumnIndexes[0];
  changed[1][control]=Number(changed[1][control])+14;
  const updated=calculate(definition,changed);
  assert.notEqual(updated.overall.Q,result.overall.Q,'Owner data edits must recompute Q');
  const broken=structuredClone(imported.rows);
  broken[1][control]='not-a-number';
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(definition,broken),false);
  broken[1][control]='';
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(definition,broken),false,'Paired row cannot be incomplete');
  const tied=structuredClone(imported.rows);
  tied[1][control]=tied[1][definition.sourceColumnIndexes[1]];
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(definition,tied),false,
    'Unverified Prism tie policy must not be silently certified');
  for(const update of [
    params=>{params.content.postTests.pairwiseTests.multipleComparisons.statistical.test='TUKEY';},
    params=>{params.content.repeatedMeasures.method='REML';},
    params=>{params.content.postTests.pairwiseTests.pairwiseDesign.type='ALL_VS_ALL';},
    params=>{params.content.postTests.pairwiseTests.multipleComparisons.statistical.options.significanceLevel=0.01;}
  ]){
    const bad=structuredClone(definition.nativeDescriptor);
    update(bad.parameters);
    assert.equal(Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:bad}).status,'unsupported');
  }
  // Exact enumeration of deliberately tied small inputs validates the shared
  // engine independently of Prism's untied native reference.
  for(const groups of [
    [[1,3,4],[2,2,3],[3,1,1]],
    [[4,2],[4,3],[1,3]],
    [[1,2,1],[3,2,4],[2,2,3],[4,4,2]]
  ]){
    const brute=independentExactFriedman(groups);
    const actual=Shared.boxStatsModel.computeFriedmanTest(groups,{resamplingMode:'exact'});
    assert.equal(actual.calibrationMethod,'exact');
    close(actual.Q,brute.q,'brute-force tied Friedman Q');
    close(actual.p,brute.p,'brute-force tied Friedman exact p');
  }
  // Owners and procedures stay distinct: independent-sample Dunn must remain
  // unavailable on a paired rank-test plan.
  assert.equal(Shared.boxStatsModel.resolvePostHocProcedure({
    requestedProcedure:'dunn',test:'nonparametric',design:'paired',scope:'reference',groupCount:4
  }).supported,false);
  assert.equal(Shared.boxStatsModel.resolvePostHocProcedure({
    requestedProcedure:'friedmanDunn',test:'nonparametric',design:'independent',scope:'reference',groupCount:4
  }).supported,false);
  // A giant permutation space must never be enumerated or masquerade as exact.
  assert.equal(Shared.boxStatsModel.canComputeExactFriedman(100,6),false);
  const fallback=Shared.boxStatsModel.computeFriedmanTest([
    ...Array.from({length:6},(_,j)=>Array.from({length:15},(_,i)=>i+j*3))
  ],{resamplingMode:'exact',iterations:300,seed:123});
  assert.equal(fallback.calibrationMethod,'monte-carlo');
  console.log('PASS genuine Prism Friedman/Dunn exact oracle, paired ranks, UUID rebind, edits, failed options, tied brute-force, bounded fallback');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
