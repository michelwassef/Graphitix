'use strict';
/*
 * Genuine Prism source, source UUID, statistical model and comparison
 * contract for the two remaining reference-scope one-way analyses.
 * Native saved outputs are oracles only; no numerical result enters Graphitix.
 * Significant numerical differences from the native approximation are
 * reported as such, never hidden behind an overly loose parity assertion.
 */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ATLAS=process.argv[2]||process.env.PRISM_ATLAS_ROOT;
if(!ATLAS) throw new Error('Usage: node scripts/test-prism-stat-batch-paired-dunnett-t3.cjs ATLAS_ROOT');
global.window=global;
global.Shared={};
global.jStat=require('../libs/jstat.min.js');
global.JSZip=require('../libs/jszip.min.js');
global.pako=require('../libs/pako.min.js');
global.FileReader=class{
  readAsArrayBuffer(file){file.arrayBuffer().then(result=>this.onload({target:{result}}),
    error=>this.onerror({target:{error}}));}
};
for(const module of ['hot','stats','boxStatsModel','dataViewPersistence','dataTransforms',
  'dataViews','prismSourceModel','prismBinary','linkedDatasets','prismAnalyses','tableImport']){
  require(`../js/shared/${module}.js`);
}
const close=(a,b,label,relative=1e-9,absolute=1e-15)=>{
  assert.ok(Number.isFinite(a)&&Number.isFinite(b),`${label}: nonfinite`);
  assert.ok(Math.abs(a-b)<=Math.max(absolute,relative*Math.abs(b)),
    `${label}: Graphitix=${a}; Prism=${b}`);
};
const fileFor=name=>path.join(ATLAS,'variants',name,'project.prism');
const getJson=(zip,name)=>zip.file(name).async('string').then(JSON.parse);
async function fixture(name,design){
  const bytes=fs.readFileSync(fileFor(name));
  const zip=await global.JSZip.loadAsync(bytes);
  const entries=[];
  for(const name of Object.keys(zip.files).filter(n=>/^analyses\/[^/]+\/parameters.json$/.test(n))){
    const parameters=await getJson(zip,name);
    if(parameters.content?.experimentalDesign===design) entries.push({uid:name.split('/')[1],parameters});
  }
  assert.equal(entries.length,1,`${design} should have a single native analysis`);
  const {uid,parameters}=entries[0];
  const sheet=await getJson(zip,`analyses/${uid}/sheet.json`);
  assert.equal(sheet.isCalculated,true);
  const dataId=sheet.inputSheets[0].uid;
  const table=(await getJson(zip,`data/sheets/${dataId}/sheet.json`)).table;
  assert.equal(table.format,'column');
  const imported=await Shared.tableImport.openFile({files:[Object.assign(new Blob([bytes]),{name:`${name}.prism`})],dataset:{}},{
    prismTableId:dataId,prismAnalysisId:uid,suppressPrismBatch:true,
    onRows:rows=>({rows}),onError:error=>{throw error;}
  });
  const definition=imported.prismPreferredAnalysis;
  assert.equal(definition?.status,'supported',`native ${design} must import through the Box owner`);
  assert.ok(!Object.hasOwn(definition.nativeDescriptor,'results'),'native numerical outputs must stay test-only');
  const ids=sheet.inputDataSets.map(item=>item.uid);
  assert.deepEqual(definition.datasetIds,ids,'native order is preserved at the definition boundary');
  const source=definition.sourceColumnIndexes;
  assert.deepEqual(source,ids.map(id=>table.dataSets.indexOf(id)));
  const selection=sheet.inputDataSets.map((item,i)=>{
    const index=source[i],values=[],rowIndices=[];
    for(let r=1;r<imported.rows.length;r++){
      const raw=imported.rows[r][index];
      if(raw==null||String(raw).trim()==='') continue;
      const value=Number(raw);
      assert.ok(Number.isFinite(value));
      values.push(value);rowIndices.push(r);
    }
    return {index,label:item.title,values,rowIndices};
  });
  const compute=(selected=selection,settings=definition.settings)=>Shared.boxStatsModel.computeBoxStatsModel({
    mode:'single',selection:selected,...settings
  });
  const expected=(await getJson(zip,`analyses/${uid}/results.json`)).content;
  return {bytes,uid,parameters,imported,definition,selection,compute,expected,design};
}
function comparePairStructure(result,native,paired){
  assert.equal(result.ok,true,result.message);
  assert.equal(result.pairs.length,3);
  assert.equal(result.effectiveAnalysisSpec.correctionFamilySize,3);
  assert.equal(result.effectiveAnalysisSpec.ciType,'simultaneous');
  assert.equal(result.effectiveAnalysisSpec.design,paired?'paired':'independent');
  assert.equal(result.effectiveAnalysisSpec.varianceEstimator,
    paired?'pairedSubjectDifferenceVariance':'groupSampleVariances');
  assert.ok(result.report?.methodsText?.includes(paired?'Dunnett':'Dunnett T3'));
  const tests=Object.values(native.multipleComparisons.tests).flatMap(row=>Object.values(row.value).map(child=>child.value));
  assert.equal(tests.length,3);
  tests.forEach((expected,i)=>{
    const actual=result.pairs[i];
    close(actual.diff,expected.meansDifference,`pair ${i} mean difference`);
    close(Math.abs(actual.stat),expected.statistic,`pair ${i} |t|`);
    close(actual.df,expected.df,`pair ${i} df`);
    // Exact Prism versus Graphitix adjusted p and CI precision is audited
    // separately; genuine numerical differences must not be treated as zero.
    assert.ok(Number.isFinite(actual.adjP)&&actual.adjP>=0&&actual.adjP<=1);
    assert.ok(actual.ciLow<actual.diff && actual.diff<actual.ciHigh);
    assert.ok(actual.ciLow<=expected.meansDifferenceCI.upper);
  });
  return tests;
}
async function main(){
  const rm=await fixture('recipe-one-way-repeated-measures-anova-glm','REPEATED_MEASURES_ANOVA');
  const rr=rm.compute();
  const nativeRm=rm.expected.repeatedMeasuresGlmAnovaModel;
  assert.equal(rm.definition.settings.statsPostHoc,'pairedDunnett');
  assert.equal(rm.definition.settings.statsSphericityCorrection,'greenhouse-geisser');
  assert.equal(rr.overall.primaryCorrection,'greenhouse-geisser');
  assert.ok(rr.report?.methodsText?.includes('contrast correlation of 0.5'),
    'ordinary Graphitix report must disclose the matched-Dunnett covariance approximation');
  assert.ok(rr.report?.methodsText?.includes('intrinsic Dunnett (matched subjects) adjustment'),
    'matched Dunnett must not be misreported as Bonferroni-adjusted');
  assert.ok(rr.tables.some(table=>table.columns?.some(col=>col.label==='p (matched Dunnett)')),
    'native and ordinary Box comparisons must display the actual post-hoc p-value method');
  close(rr.overall.F,nativeRm.anovaTable.colFactor.fTest.f,'RM overall F');
  close(rr.overall.p,nativeRm.anovaTable.colFactor.fTest.pValue.value,'RM primary GG p',1e-9,1e-21);
  const rmTests=comparePairStructure(rr,nativeRm,true);
  for(const [index,native] of rmTests.entries()){
    const pair=rr.pairs[index];
    // The core paired-SE critical-value rule matches Prism closely; its
    // own multivariate-tail approximation is not used as Graphitix input.
    close(pair.ciLow,native.meansDifferenceCI.lower,`paired Dunnett CI ${index}`,0,4e-5);
    close(pair.ciHigh,native.meansDifferenceCI.upper,`paired Dunnett CI ${index}`,0,4e-5);
    close(pair.adjP,native.pValueAdjusted.value,`paired Dunnett adjusted p ${index}`,0,8e-11);
  }
  assert.equal(Shared.boxStatsModel.computePairedDunnettComparisons(
    rm.selection.map(x=>x.values),null,0).pairs.length,3,'direct native and import paths share one engine');
  const reorderedPaired=[...rm.selection.slice(1),rm.selection[0]];
  const movedRef=Shared.boxStatsModel.computePairedDunnettComparisons(
    reorderedPaired.map(item=>item.values),null,reorderedPaired.length-1);
  assert.equal(movedRef.ok,true,'paired Dunnett must support a nonfirst reference group');
  assert.deepEqual(movedRef.pairs.map(item=>item.i),[3,3,3],
    'all moved paired-Dunnett comparisons must retain the chosen control');
  for(let i=0;i<rr.pairs.length;i++){
    close(movedRef.pairs[i].pAdj,rr.pairs[i].adjP,
      `paired Dunnett reindexed control adjusted p ${i}`,0,5e-14);
  }

  for(const invalid of [
    [[1,2,3],[2,4,6],[3,5]],[[1,2,3],[2,4,6],[3,NaN,7]],[[1,2],[2,4],[3,5]]]){
    assert.equal(Shared.boxStatsModel.computePairedDunnettComparisons(invalid,null,0).ok,false);
  }
  const reverse=rm.selection.slice().reverse();
  const reordered=rm.compute(reverse,{...rm.definition.settings,statsRef:reverse.find(x=>x.label==='Control ').index});
  close(reordered.overall.F,rr.overall.F,'RM order invariant F');
  close(reordered.overall.p,rr.overall.p,'RM order invariant corrected p');
  for(const original of rr.pairs){
    const again=reordered.pairs.find(p=>p.ai===original.ai&&p.bi===original.bi);
    assert.ok(again,`missing matched comparison ${original.ai}/${original.bi}`);
    close(again.adjP,original.adjP,'RM UUID-bound reordering');
  }
  const edited=structuredClone(rm.selection);edited[1].values[0]+=0.2;
  const reanalysed=rm.compute(edited);
  assert.ok(reanalysed.ok);
  assert.notEqual(reanalysed.pairs[0].stat,rr.pairs[0].stat,'Source change must recompute paired differences');
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(rm.definition,rm.imported.rows),true);
  const missing=structuredClone(rm.imported.rows);
  missing[1][rm.definition.sourceColumnIndexes[1]]='';
  assert.equal(Shared.prismAnalyses.validateImportedBoxInput(rm.definition,missing),false,
    'An incomplete Prism subject must fail closed rather than change pairing');
  // The same header/source data but a REML or sphered analysis is a different
  // statistical contract and must remain inert until implemented separately.
  for(const [field,value] of [['method','REML'],['assumeSphericity',true]]){
    const tampered=structuredClone(rm.definition.nativeDescriptor.parameters);
    tampered.content.repeatedMeasures[field]=value;
    const modified=await global.JSZip.loadAsync(rm.bytes);
    modified.file(`analyses/${rm.uid}/parameters.json`,JSON.stringify(tampered));
    const patched=await modified.generateAsync({type:'nodebuffer'});
    const imported=await Shared.tableImport.openFile({
      files:[Object.assign(new Blob([patched]),{name:'modified.prism'})],dataset:{}
    },{prismTableId:rm.definition.sourceSheetIds[0],prismAnalysisId:rm.uid,
      suppressPrismBatch:true,onRows:rows=>({rows}),onError:error=>{throw error;}});
    assert.notEqual(imported.prismPreferredAnalysis?.status,'supported',
      `unsupported ${field}=${value} cannot execute`);
  }
  console.log('PASS paired Dunnett: genuine Prism F/GG, 3 paired t/df/SE/simultaneous CI and adjusted p; source edits/order/missing rows');

  const bf=await fixture('recipe-one-way-brown-forsythe-anova-none','BROWN_FORSYTHE_ANOVA');
  const br=bf.compute(),nativeBf=bf.expected.brownForsytheAnovaModel;
  assert.equal(bf.definition.settings.statsPostHoc,'dunnettT3Reference');
  assert.ok(br.report?.methodsText?.includes('intrinsic Dunnett T3 (versus control) adjustment'),
    'reference Dunnett T3 must not be misreported as Bonferroni-adjusted');
  assert.ok(br.report?.methodsText?.includes('approximate studentized-maximum-modulus calibration'),
    'reference Dunnett T3 report must disclose approximate calibration');
  assert.ok(br.tables.some(table=>table.columns?.some(col=>col.label==='p (control Dunnett T3)')),
    'reference Dunnett T3 comparison table must label its actual correction');
  close(br.overall.F,nativeBf.anovaBrownForsytheTest.F,'BF F');
  close(br.overall.df2,nativeBf.anovaBrownForsytheTest.dfDenominator,'BF Satterthwaite df');
  close(br.overall.p,nativeBf.anovaBrownForsytheTest.pValue.value,'BF p');
  const bfTests=comparePairStructure(br,nativeBf,false);
  const audit=bfTests.map((native,index)=>{
    const actual=br.pairs[index];
    return {comparison:index+1,prismAdjustedP:native.pValueAdjusted.value,
      graphitixAdjustedP:actual.adjP,
      absolutePDelta:Math.abs(native.pValueAdjusted.value-actual.adjP),
      prismCiLow:native.meansDifferenceCI.lower,graphitixCiLow:actual.ciLow,
      absoluteCiLowDelta:Math.abs(native.meansDifferenceCI.lower-actual.ciLow)};
  });
  assert.ok(audit.some(row=>row.absolutePDelta>1e-7),
    'SMM versus native Prism precision gap must remain visible, not disguised as exact parity');
  assert.ok(audit.every(row=>row.absolutePDelta<2e-6 && row.absoluteCiLowDelta<0.03));
  assert.equal(Shared.boxStatsModel.computeDunnettT3Comparisons(bf.selection.map(x=>x.values),null,
    {referenceIndex:0}).pairs.length,3,'reference family counts only selected contrasts');
  assert.equal(Shared.boxStatsModel.computeDunnettT3Comparisons(bf.selection.map(x=>x.values),null).pairs.length,6,
    'all-pairs native Graphitix path remains unchanged');
  const reorderedT3=[...bf.selection.slice(1),bf.selection[0]];
  const movedT3=Shared.boxStatsModel.computeDunnettT3Comparisons(
    reorderedT3.map(item=>item.values),null,{referenceIndex:3});
  assert.equal(movedT3.ok,true,'Dunnett T3 must support a nonfirst reference group');
  assert.deepEqual(movedT3.pairs.map(item=>item.i),[3,3,3],
    'T3 contrasts must use the selected control even when it is last');
  for(let i=0;i<br.pairs.length;i++){
    close(movedT3.pairs[i].pAdj,br.pairs[i].adjP,
      `Dunnett T3 reordered reference adjusted p ${i}`,0,3e-14);
  }

  assert.notEqual(br.pairs[0].adjP,
    Shared.boxStatsModel.computeDunnettT3Comparisons(bf.selection.map(x=>x.values),null).pairs[0].pAdj,
    'reference-only correction cannot silently use all-pairs family');
  const bfEdited=structuredClone(bf.selection);bfEdited[1].values[0]+=2;
  assert.notEqual(bf.compute(bfEdited).pairs[0].adjP,br.pairs[0].adjP,
    'BF/T3 comparisons recompute after source modification');
  console.log('PASS reference T3: 3 selected contrasts, genuine Prism Welch t/df, F/df/p and explicit nonzero numerical discrepancy:',JSON.stringify(audit));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
