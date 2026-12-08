'use strict';
// Genuine calculated Prism results serve exclusively as independent OFFLINE
// oracles. Only parameters and the native source matrix enter Graphitix.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.window = global;
global.Shared = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.jStat = require('../libs/jstat.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file){
    file.arrayBuffer().then(result => this.onload({ target:{ result } }),
      error => this.onerror({ target:{ error } }));
  }
};
for(const moduleName of ['hot','stats','boxStatsModel','dataViewPersistence',
  'dataTransforms','dataViews','prismSourceModel','prismBinary','linkedDatasets',
  'prismAnalyses','tableImport']) require(`../js/shared/${moduleName}.js`);

const atlas = process.argv[2] || process.env.PRISM_ATLAS_ROOT;
if(!atlas) throw new Error('Pass the extracted Prism atlas root.');
const cases = [
  ['recipe-one-tailed-mann-whitney-test','MANN_WHITNEY_TEST','mannWhitneyTestModel','mannWhitneyTest','greater'],
  ['recipe-two-sample-wilcoxon-test','WILCOXON_TEST','wilcoxonTestModel','wilcoxonTest','two-sided'],
  ['recipe-one-tailed-wilcoxon-test','WILCOXON_TEST','wilcoxonTestModel','wilcoxonTest','greater'],
  ['recipe-two-sample-kolmogorov-smirnov-test','KOLMOGOROV_SMIRNOV_TEST','kolmogorovSmirnovTestModel','kolmogorovSmirnovTest','two-sided'],
  ['recipe-two-sample-ratio-paired-t-test','RATIO_PAIRED_T_TEST','ratioPairedTTestModel','ratioPairedTTest','two-sided']
];
function close(actual, expected, label, tolerance = 2e-11){
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected), `${label}: non-finite`);
  assert.ok(Math.abs(actual - expected) <= tolerance + Math.abs(expected)*2e-12,
    `${label}: Graphitix=${actual}, Prism=${expected}`);
}
function selectionFor(def, rows){
  return Shared.prismAnalyses.orderedNativeTwoSampleColumns(def).map(index => {
    const values=[],rowIndices=[];
    for(let row=1;row<rows.length;row++){
      const cell=rows[row]?.[index];
      if(cell == null || String(cell).trim()==='') continue;
      assert.ok(Number.isFinite(Number(cell)));
      values.push(Number(cell));
      rowIndices.push(row);
    }
    return { index, label:rows[0][index], values, rowIndices };
  });
}
function calculate(def,rows){
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,rows),true,
    'The importer must certify the actual observations, not just parameter names');
  const result=Shared.boxStatsModel.computeBoxStatsModel({
    mode:'single',selection:selectionFor(def,rows),...def.settings,
    statsParametricVariant:def.settings.statsPairwiseParametricVariant,
    statsAlpha:0.05
  });
  assert.equal(result.ok,true,result.message);
  assert.equal(result.pairs.length,1);
  return result.pairs[0];
}
async function verifyFixture([folder, design, modelName, testName, alternative]){
  const file=path.join(atlas,'variants',folder,'project.prism');
  const bytes=fs.readFileSync(file);
  const zip=await JSZip.loadAsync(bytes);
  const json=name=>zip.file(name).async('string').then(JSON.parse);
  const matches=[];
  for(const name of Object.keys(zip.files).filter(name=>/^analyses\/[^/]+\/parameters.json$/.test(name))){
    const params=await json(name);
    if(params.content?.experimentalDesign===design
      && (design!=='MANN_WHITNEY_TEST' || params.content?.options?.pValueTailType==='P_VALUE_ONE_TAILED'))
      matches.push({uid:name.split('/')[1],params});
  }
  assert.equal(matches.length,1,`${folder}: exactly one newly calculated analysis expected`);
  const {uid,params}=matches[0];
  const sheet=await json(`analyses/${uid}/sheet.json`);
  const nativeResults=(await json(`analyses/${uid}/results.json`)).content;
  assert.equal(sheet.isCalculated,true);
  assert.equal(nativeResults.status.error,'VALID');
  const oracle=nativeResults[modelName][testName];
  assert.equal(oracle.status,'VALID');
  const imported=await Shared.tableImport.openFile({
    files:[Object.assign(new Blob([bytes]),{name:`${folder}.prism`})],dataset:{}
  },{
    prismTableId:sheet.inputSheets[0].uid,prismAnalysisId:uid,
    suppressPrismBatch:true,onRows:rows=>({rows}),onError:error=>{throw error;}
  });
  assert.equal(imported.prismMeta.adapter,'box-single');
  const def=imported.prismPreferredAnalysis;
  assert.equal(def?.status,'supported');
  assert.equal(def.experimentalDesign,design);
  assert.deepEqual(def.nativeDescriptor.parameters,params);
  assert.equal(def.nativeDescriptor.results,undefined,
    'Never import Prism result numbers as Graphitix computation state');
  assert.equal(def.settings.statsAlternative,alternative);
  const pair=calculate(def,imported.rows);
  if(design==='MANN_WHITNEY_TEST'){
    assert.equal(pair.computationMethod,'exact','Mann–Whitney must use the exact null');
    close(pair.rawP,oracle.pValueExact.value,`${folder}.exact-p`);
    close(pair.rawP,oracle.pValue.value,`${folder}.p`);
    // Complementary U conventions are equivalent under the reversed
    // one-sided contrast; the active group identities/direction are checked
    // separately, not inferred from the smaller-U Prism display convention.
    close(Math.min(pair.stat,36-pair.stat),oracle.U,`${folder}.smaller-U`);
  }else if(design==='WILCOXON_TEST'){
    assert.equal(pair.computationMethod,'exact','Wilcoxon must be exact, not Monte Carlo');
    close(pair.rawP,oracle.pValueExact.value,`${folder}.exact-p`);
    close(pair.rawP,oracle.pValue.value,`${folder}.p`);
    close(pair.stat,alternative==='two-sided'
      ? Math.min(oracle.positiveRanksSum,Math.abs(oracle.negativeRanksSum))
      : oracle.positiveRanksSum,`${folder}.signed-rank-stat`);
  }else if(design==='KOLMOGOROV_SMIRNOV_TEST'){
    assert.match(pair.computationMethod,/^exact/, 'KS must use exact enumeration');
    close(pair.stat,oracle.D,`${folder}.D`);
    close(pair.rawP,oracle.pValueExact.value,`${folder}.exact-p`);
  }else{
    close(pair.stat,oracle.t,`${folder}.ratio-t`);
    close(pair.df,oracle.df,`${folder}.df`);
    close(pair.rawP,oracle.pValue.value,`${folder}.p`);
    const ratio=nativeResults.ratioPairedTTestModel.ratioOfPairs;
    close(pair.diff,ratio.geometricMeanOfRatios,`${folder}.effect`);
    close(pair.ciLow,ratio.confidenceIntervalOfGeometricMean.lower,`${folder}.ci-low`);
    close(pair.ciHigh,ratio.confidenceIntervalOfGeometricMean.upper,`${folder}.ci-high`);
  }
  const descriptor=structuredClone(def.nativeDescriptor);
  const reconstructed=Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:descriptor});
  assert.equal(reconstructed.status,'supported');
  const rebound=Shared.prismAnalyses.forTable([reconstructed],sheet.inputSheets[0].uid,
    descriptor.sourceTable.datasetIds,uid).preferred;
  assert.equal(rebound.status,'supported');
  assert.deepEqual(rebound.settings,def.settings);
  const reordered=Shared.prismAnalyses.forTable([reconstructed],sheet.inputSheets[0].uid,
    descriptor.sourceTable.datasetIds.slice().reverse(),uid).preferred;
  assert.equal(reordered.status,'supported');
  const reorderedPair=calculate(reordered,imported.rows.map(row=>row.slice().reverse()));
  close(reorderedPair.rawP,pair.rawP,`${folder}.physical-order-invariant`);
  const changed=structuredClone(imported.rows);
  const first=Shared.prismAnalyses.orderedNativeTwoSampleColumns(def)[0];
  if(design==='RATIO_PAIRED_T_TEST') changed[1][first]=Number(changed[1][first])*1.2;
  else if(design==='WILCOXON_TEST'){
    const counterpart=Shared.prismAnalyses.orderedNativeTwoSampleColumns(def)[1];
    changed[1][first]=Number(changed[1][counterpart])-1000;
  }else{
    for(let row=1;row<changed.length;row++){
      if(changed[row]?.[first]!=null && String(changed[row][first]).trim()!=='')
        changed[row][first]=Number(changed[row][first])+1000;
    }
  }
  const editedPair=calculate(def,changed);
  assert.ok(editedPair.rawP!==pair.rawP || editedPair.stat!==pair.stat,
    'Native source edits must recompute results, never reuse Prism numbers');
  const malformed=structuredClone(imported.rows);
  malformed[1][first]='not-a-number';
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,malformed),false);
  for(const mutator of [
    options=>{options.significanceLevel=0.01;},
    options=>{options.pValueTailType='UNKNOWN';},
    options=>{options.swapDirection='yes';}
  ]){
    const forged=structuredClone(descriptor);
    mutator(forged.parameters.content.options);
    assert.equal(Shared.prismAnalyses.parameterOnlyDefinition({nativeDescriptor:forged}).status,
      'unsupported','Unsupported Prism parameters cannot authorize execution');
  }
  if(def.settings.statsPaired){
    const incomplete=structuredClone(imported.rows);
    incomplete[1][first]='';
    assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,incomplete),false);
  }
  if(design==='KOLMOGOROV_SMIRNOV_TEST'){
    const ties=structuredClone(imported.rows);
    ties[1][first]=ties[1][Shared.prismAnalyses.orderedNativeTwoSampleColumns(def)[1]];
    assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,ties),false,
      'Unverified exact-KS tie policy must fail closed');
  }
  if(design==='RATIO_PAIRED_T_TEST'){
    const zero=structuredClone(imported.rows);
    zero[1][first]=0;
    assert.equal(Shared.prismAnalyses.validateImportedBoxInput(def,zero),false,
      'Log ratios require strictly positive observations');
  }
  console.log(`PASS ${folder}: native source import, independent Prism parity, owner rebind, edit and fail-closed options`);
}
// Independent combinatorial oracle: rank absolute differences with midranks,
// enumerate ALL random sign assignments, and compare all three tails. This
// deliberately does not call Graphitix's internal signed-rank implementation.
function bruteSignRankP(differences,alternative){
  const nz=differences.filter(value=>value!==0);
  const ranked=nz.map(value=>Math.abs(value)).map((abs,index)=>({abs,index}));
  ranked.sort((a,b)=>a.abs-b.abs);
  const ranks=new Array(nz.length);
  for(let start=0;start<ranked.length;){
    let end=start+1;
    while(end<ranked.length && ranked[end].abs===ranked[start].abs) end++;
    const midrank=(start+end+1)/2;
    for(let j=start;j<end;j++) ranks[ranked[j].index]=midrank;
    start=end;
  }
  const observed=ranks.reduce((sum,rank,index)=>sum+(nz[index]>0?rank:0),0);
  const center=ranks.reduce((a,b)=>a+b,0)/2;
  const distance=Math.abs(observed-center);
  let extreme=0;
  for(let mask=0;mask<(1<<ranks.length);mask++){
    const positive=ranks.reduce((sum,rank,index)=>sum+((mask&(1<<index))?rank:0),0);
    if((alternative==='greater' && positive>=observed)
      || (alternative==='less' && positive<=observed)
      || (alternative==='two-sided' && Math.abs(positive-center)>=distance)) extreme++;
  }
  return extreme/(1<<ranks.length);
}
function verifyTiedSignedRanks(){
  const variations=[ [1,-1,2,-2,4,-4], [1,1,-1,2,-2,0,4], [0,0,2,-2,2,3,-3,5] ];
  for(const differences of variations){
    const left=differences.map(value=>50+value);
    const right=differences.map(()=>50);
    for(const alternative of ['two-sided','greater','less']){
      const result=Shared.boxStatsModel.wilcoxonSignedRank(left,right,
        {alternative,resamplingMode:'exact'});
      assert.equal(result.method,'exact',`Midrank ties should have deterministic exact inference`);
      close(result.p,bruteSignRankP(differences,alternative),
        `tied-signed-rank.${alternative}`,1e-12);
    }
  }
  const ordinaryNative=Shared.boxStatsModel.wilcoxonSignedRank([11,12,14,19,20],[10,10,10,10,10],
    {alternative:'two-sided',resamplingMode:'auto'});
  assert.equal(ordinaryNative.method,'exact',
    'The numerical improvement applies to ordinary Graphitix analyses too');
  assert.equal(Shared.boxStatsModel.canComputeExactSignedRank(1000),false,
    'Exact inference must be computationally bounded');
}
(async()=>{
  verifyTiedSignedRanks();
  for(const spec of cases) await verifyFixture(spec);
  console.log(`PASS ${cases.length} additional executable two-sample Prism profiles; independent tied-rank exact oracle`);
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
