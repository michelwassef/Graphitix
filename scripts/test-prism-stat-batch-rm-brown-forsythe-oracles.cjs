'use strict';
/*
 * Genuine Prism numerical oracles for two different omnibus tests.
 * The native archive supplies independent reference numbers only. Neither
 * native results nor these expected numbers enter the Graphitix calculation.
 * Full native analysis import and post-hoc numerical auditing is covered by
 * test-prism-stat-batch-paired-dunnett-t3.cjs. This script isolates the
 * omnibus mathematical reference independently of multiple comparisons.
 */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const JSZip=require('../libs/jszip.min.js');
global.window=global;
global.Shared={};
global.jStat=require('../libs/jstat.min.js');
global.JSZip=JSZip;
global.pako=require('../libs/pako.min.js');
global.FileReader=class{
  readAsArrayBuffer(file){
    file.arrayBuffer().then(result=>this.onload({target:{result}}),
      error=>this.onerror({target:{error}}));
  }
};
global.alert=()=>{};
for(const module of ['hot','stats','boxStatsModel','dataViewPersistence','dataTransforms',
  'dataViews','prismSourceModel','prismBinary','linkedDatasets','prismAnalyses','tableImport']){
  require(`../js/shared/${module}.js`);
}
const root=process.argv[2]||process.env.PRISM_ATLAS_ROOT;
if(!root) throw new Error('Usage: node scripts/test-prism-stat-batch-rm-brown-forsythe-oracles.cjs ATLAS_ROOT');
const close=(actual,expected,label,relative=2e-10,absolute=1e-21)=>{
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected),`${label}: nonfinite`);
  assert.ok(Math.abs(actual-expected)<=Math.max(absolute,relative*Math.abs(expected)),
    `${label}: Graphitix ${actual} != native Prism ${expected}`);
};
const settings={mode:'single',statsTest:'parametric',statsMode:'all',
  statsRunOmnibus:true,statsRunPairwise:false,statsCiLevel:0.95,statsAlpha:0.05};
function calculate(selection,overrides){
  const model=Shared.boxStatsModel.computeBoxStatsModel({...settings,selection,...overrides});
  assert.equal(model.ok,true,model.message);
  assert.equal(model.pairs.length,0);
  assert.equal(model.effectiveAnalysisSpec.pairwiseTest,null);
  assert.equal(model.effectiveComparisonMethod,'none');
  assert.equal(model.effectiveAnalysisSpec.comparisonScope,'none');
  assert.equal(model.report.analysisSpec.pairwiseAnalysisId,null);
  return model;
}
async function fixture(name,design){
  const bytes=fs.readFileSync(path.join(root,'variants',name,'project.prism'));
  const archive=await JSZip.loadAsync(bytes);
  const json=file=>archive.file(file).async('string').then(JSON.parse);
  const matches=[];
  for(const file of Object.keys(archive.files).filter(file=>/^analyses\/[^/]+\/parameters.json$/.test(file))){
    const native=await json(file);
    if(native.content?.experimentalDesign===design) matches.push({uid:file.split('/')[1],native});
  }
  assert.equal(matches.length,1,`${name}: unique native analysis`);
  const {uid,native}=matches[0];
  const sheet=await json(`analyses/${uid}/sheet.json`);
  const oracle=(await json(`analyses/${uid}/results.json`)).content;
  assert.equal(sheet.isCalculated,true);
  const sourceId=sheet.inputSheets[0].uid;
  const source=(await json(`data/sheets/${sourceId}/sheet.json`)).table;
  assert.equal(source.format,'column');
  assert.equal(source.dataFormat,'y_single');
  const imported=await Shared.tableImport.openFile({
    files:[Object.assign(new Blob([bytes]),{name:`${name}.prism`})],dataset:{}
  },{
    prismTableId:sourceId,prismAnalysisId:uid,suppressPrismBatch:true,
    onRows:rows=>({rows}),onError:error=>{throw error;}
  });
  assert.equal(imported.prismMeta.adapter,'box-single');
  assert.equal(imported.prismPreferredAnalysis?.status,'supported',
    'The native paired/control post-hoc is now supported by the dedicated contracts');
  const datasetIds=sheet.inputDataSets.map(dataset=>dataset.uid);
  assert.equal(new Set(datasetIds).size,datasetIds.length);
  const selection=datasetIds.map((id,i)=>{
    const index=source.dataSets.indexOf(id);
    assert.ok(index>=0,`missing native data UUID ${id}`);
    assert.equal(imported.rows[0][index].trim(),sheet.inputDataSets[i].title.trim(),
      'Native UUID must bind to the same imported physical column');
    const values=[],rowIndices=[];
    for(let row=1;row<imported.rows.length;row++){
      const raw=imported.rows[row][index];
      if(raw===null || raw===undefined || String(raw).trim()==='') continue;
      const value=Number(raw);
      assert.ok(Number.isFinite(value),`${id}: invalid numeric source`);
      values.push(value);rowIndices.push(row);
    }
    return {index,label:sheet.inputDataSets[i].title,values,rowIndices};
  });
  assert.equal(selection.length,4);
  assert.ok(selection.every(group=>group.values.length===6));
  return {selection,native,oracle,imported,uid};
}
function checkOwnerState(setting){
  const source=fs.readFileSync(path.join(__dirname,'../js/components/box.js'),'utf8');
  // Source-level wiring guard; not a substitute for mounted UI or fresh-page
  // .graph acceptance. Prevents adding an engine setting that disappears at
  // payload capture or owner-switch boundaries.
  for(const fragment of [
    `'statsOmnibusParametricVariant', 'statsSphericityCorrection'`,
    `statsSphericityCorrection: state.statsSphericityCorrection`,
    `state.statsSphericityCorrection = sanitizeBoxSphericityCorrection`,
    `statsSphericityCorrection: state.statsSphericityCorrection,`,
    `sphericityCorrection: sanitizeBoxSphericityCorrection(state.statsSphericityCorrection)`,
    `state.statsSphericityCorrection=sanitizeBoxSphericityCorrection(statsConfig.sphericityCorrection)`,
    `'greenhouse-geisser'`, `'huynh-feldt'`
  ]){
    if(Array.isArray(fragment)){
      for(const item of fragment) assert.ok(source.includes(item),`${setting}: missing ${item}`);
    }else{
      assert.ok(source.includes(fragment),`${setting}: missing ${fragment}`);
    }
  }
}
async function main(){
  const rm=await fixture('recipe-one-way-repeated-measures-anova-glm','REPEATED_MEASURES_ANOVA');
  assert.equal(rm.native.content.repeatedMeasures.method,'GLM');
  assert.equal(rm.native.content.repeatedMeasures.assumeSphericity,false);
  assert.equal(rm.native.content.postTests.pairwiseTests.multipleComparisons.statistical.test,'DUNNET');
  const reference=rm.oracle.repeatedMeasuresGlmAnovaModel.anovaTable.colFactor;
  const expected=reference.fTest;
  const base={statsPaired:true,statsParametricVariant:'classic',statsOmnibusParametricVariant:'classic'};
  const corrected=calculate(rm.selection,{...base,statsSphericityCorrection:'greenhouse-geisser'});
  assert.equal(corrected.overall.method,'rmAnova');
  assert.equal(corrected.overall.primaryCorrection,'greenhouse-geisser');
  close(corrected.overall.F,expected.f,'RM GLM F');
  close(corrected.overall.ggEpsilon,reference.ggEpsilon,'RM GG epsilon');
  close(corrected.overall.df1,expected.dfNumerator,'RM corrected df1');
  close(corrected.overall.df2,expected.dfDenominator,'RM corrected df2');
  close(corrected.overall.p,expected.pValue.value,'RM corrected p');
  close(corrected.overall.ggP,corrected.overall.p,'RM reported GG p');
  assert.equal(corrected.overall.dfUncorrected1,3);
  assert.equal(corrected.overall.dfUncorrected2,15);
  assert.ok(corrected.report.methodsText.includes('Greenhouse'),
    'RM report must state which inference drives the primary result');
  const legacy=calculate(rm.selection,{...base});
  const explicitUncorrected=calculate(rm.selection,{...base,statsSphericityCorrection:'uncorrected'});
  close(legacy.overall.p,explicitUncorrected.overall.p,'Legacy RM inference remains uncorrected');
  assert.notEqual(legacy.overall.p,corrected.overall.p);
  assert.equal(legacy.overall.df1,3);
  assert.equal(legacy.overall.df2,15);
  const hf=calculate(rm.selection,{...base,statsSphericityCorrection:'huynh-feldt'});
  assert.equal(hf.overall.primaryCorrection,'huynh-feldt');
  close(hf.overall.p,hf.overall.hfP,'Huynh–Feldt p');
  close(hf.overall.df1,3*hf.overall.hfEpsilon,'Huynh–Feldt df1');
  close(hf.overall.df2,15*hf.overall.hfEpsilon,'Huynh–Feldt df2');
  const reversed=calculate(rm.selection.slice().reverse(),{...base,statsSphericityCorrection:'greenhouse-geisser'});
  close(reversed.overall.F,corrected.overall.F,'RM group order invariance');
  close(reversed.overall.p,corrected.overall.p,'RM inference group order invariance');
  const edited=structuredClone(rm.selection);
  edited[0].values[0]+=2;
  assert.notEqual(calculate(edited,{...base,statsSphericityCorrection:'greenhouse-geisser'}).overall.p,
    corrected.overall.p,"RM source edit must recompute the owner's primary p");
  checkOwnerState('RM');
  console.log('PASS authentic Prism RM GLM F, GG corrected df/p, HF, legacy default, group permutation and live edit');

  const bf=await fixture('recipe-one-way-brown-forsythe-anova-none','BROWN_FORSYTHE_ANOVA');
  assert.equal(bf.native.content.postTests.pairwiseTests.multipleComparisons.statistical.test,'DUNNET_T3');
  const native=bf.oracle.brownForsytheAnovaModel;
  const referenceBf=native.anovaBrownForsytheTest;
  const brown=calculate(bf.selection,{statsPaired:false,statsParametricVariant:'brownForsythe',
    statsOmnibusParametricVariant:'brownForsythe'});
  assert.equal(brown.overall.method,'brownForsytheAnova');
  assert.equal(brown.omnibusAnalysis?.id,'brownForsytheAnova');
  close(brown.overall.F,referenceBf.F,'Brown–Forsythe F');
  close(brown.overall.df1,referenceBf.dfNumerator,'Brown–Forsythe df1');
  close(brown.overall.df2,referenceBf.dfDenominator,'Brown–Forsythe Satterthwaite df2');
  close(brown.overall.p,referenceBf.pValue.value,'Brown–Forsythe p');
  assert.ok(brown.report.methodsText.includes('Brown–Forsythe'));
  const welch=Shared.boxStatsModel.computeWelchAnova(bf.selection.map(group=>group.values));
  close(welch.F,native.anovaWelchTest.W,'separate Welch F');
  close(welch.df2,native.anovaWelchTest.dfDenominator,'separate Welch df');
  assert.notEqual(brown.overall.F,welch.F,'Brown–Forsythe cannot alias Welch');
  const shuffled=calculate(bf.selection.slice().reverse(),{
    statsPaired:false,statsParametricVariant:'brownForsythe',
    statsOmnibusParametricVariant:'brownForsythe'});
  close(shuffled.overall.F,brown.overall.F,'Brown–Forsythe group-order invariant F');
  close(shuffled.overall.df2,brown.overall.df2,'Brown–Forsythe group-order invariant df');
  const shifted=bf.selection.map(group=>({...group,values:group.values.map(value=>10+value*1e4)}));
  const scaleInvariant=calculate(shifted,{statsPaired:false,statsParametricVariant:'brownForsythe',
    statsOmnibusParametricVariant:'brownForsythe'});
  close(scaleInvariant.overall.F,brown.overall.F,'Brown–Forsythe affine scale invariance');
  close(scaleInvariant.overall.df2,brown.overall.df2,'Brown–Forsythe affine df invariance');
  const changed=structuredClone(bf.selection);
  changed[0].values[0]+=5;
  assert.notEqual(calculate(changed,{statsPaired:false,statsParametricVariant:'brownForsythe',
    statsOmnibusParametricVariant:'brownForsythe'}).overall.F,brown.overall.F,
    'Brown–Forsythe must recompute after source edit');
  const twoGroups=[ [1,3,5,8], [2,4,6,9,10] ];
  const twoBf=Shared.boxStatsModel.computeBrownForsytheAnova(twoGroups);
  const twoWelch=Shared.boxStatsModel.tTest(twoGroups[0],twoGroups[1],{welch:true});
  assert.equal(twoBf.ok,true);
  close(twoBf.F,twoWelch.t*twoWelch.t,'2-group BF equals Welch t²');
  close(twoBf.df2,twoWelch.df,'2-group BF Satterthwaite df');
  for(const invalid of [[],[[1,2]],[[1],[2,3]],[[1,1,1],[1,1]],[[3,3],[3,3]]]){
    assert.equal(Shared.boxStatsModel.computeBrownForsytheAnova(invalid).ok,false,
      `BF invalid data must be rejected: ${JSON.stringify(invalid)}`);
  }
  console.log('PASS authentic Brown–Forsythe F, Satterthwaite df/p, Welch distinction, scale invariance, edits and degenerate rejection');
  console.log('Full native recipe and comparison-domain audits run separately in test-prism-stat-batch-paired-dunnett-t3.cjs');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
