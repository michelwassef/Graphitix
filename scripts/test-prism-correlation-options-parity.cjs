'use strict';
// Native Prism result values are used ONLY as an offline numerical oracle.
// The import path must never inspect or install the saved correlations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Blob} = require('node:buffer');
const root = process.argv[2];
if(!root || !fs.existsSync(root)){
  console.error('Usage: node scripts/test-prism-correlation-options-parity.cjs <extracted-variant-root>');
  process.exit(2);
}
global.window = global;
global.Shared = {};
global.Components = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(file){file.arrayBuffer().then(data => this.onload({target:{result:data}}),error => this.onerror(error));}
};
require('../js/shared/prismBinary.js');
require('../js/shared/prismSourceModel.js');
require('../js/shared/prismDerivedHeatmap.js');
require('../js/shared/prismAnalyses.js');
require('../js/shared/tableImport.js');
require('../js/shared/stats.js');
require('../js/components/heatmap.js');
const hooks = Components.heatmap.__testHooks;
const cases = [
  ['user-correlation-graph-simple--parameter-options-confidencelevel-90-0', 90, false],
  ['user-correlation-graph-simple--parameter-options-confidencelevel-99-0', 99, false],
  ['user-correlation-graph-simple--parameter-options-excludeincompleterows-true', 95, true]
];
const read = async file => {
  const errs=[];
  const result=await Shared.tableImport.openFile({
    files:[Object.assign(new Blob([file]),{name:'correlation.prism'})],dataset:{}
  },{inspectPrismOnly:true,suppressPrismBatch:true,onError:(error,message)=>errs.push(error?.message || message || String(error))});
  assert.deepEqual(errs,[]);
  return result;
};
const numeric = csv => csv.trimEnd().split(/\r?\n/).map(line => line.split(',').map(value =>
  value.trim() === '' ? NaN : Number(value)));
(async()=>{
  const summary=[];
  for(const [name,level,completeRows] of cases){
    const dir=path.join(root,name);
    const archive=fs.readFileSync(path.join(dir,'project.prism'));
    const imported=await read(archive);
    assert.equal(imported.prismMeta?.component,'heatmap');
    const config=imported.prismHeatmapPresentation;
    assert.equal(config?.method,'spearman');
    assert.equal(config?.computeInference,true);
    assert.equal(config?.showSignificance,false,'Statistical inference must not change imported graph decoration');
    assert.equal(config?.significanceCorrection,'none');
    assert.equal(config?.correlationConfidenceLevel,level);
    assert.equal(config?.excludeIncompleteRows,completeRows);
    assert.equal(imported.prismAnalysisProvenance?.correlationConfidenceLevel,level);
    assert.equal(imported.prismAnalysisProvenance?.excludeIncompleteRows,completeRows);
    assert.equal(Object.hasOwn(imported.prismAnalysisProvenance,'matrix'),false);
    const controls=hooks.normalizeControls(config);
    assert.equal(controls.computeInference,true);
    assert.equal(controls.showSignificance,false);
    assert.equal(controls.correlationConfidenceLevel,level);
    assert.equal(controls.excludeIncompleteRows,completeRows);
    // Project complete observations without changing the source's row indices.
    const zip=await JSZip.loadAsync(archive);
    const sheet=JSON.parse(await zip.file(`data/sheets/${imported.prismTableId}/sheet.json`).async('string'));
    const sourceMatrix=numeric(await zip.file(`data/tables/${sheet.table.uid}/data.csv`).async('string'));
    const effective=completeRows ? hooks.selectCompleteObservations(sourceMatrix,'columns') : sourceMatrix;
    const datasets=sheet.table.dataSets.map(String);
    const vectors=datasets.map((_dataset,index)=>effective.map(row=>row[index]));
    const oracleFile=JSON.parse(fs.readFileSync(path.join(dir,'analysis.json'),'utf8'));
    const oracle=oracleFile.results.content.spearmanTestModel;
    let checked=0;
    let maxDifference=0;
    for(let i=0;i<datasets.length;i++){
      const row=Object.values(oracle).find(entry=>entry.id?.col?.uid===datasets[i]);
      assert.ok(row,`Missing native row for ${datasets[i]}`);
      for(let j=i+1;j<datasets.length;j++){
        const cell=Object.values(row.value).find(entry=>entry.id?.col?.uid===datasets[j]);
        assert.ok(cell,`Missing Prism native upper-triangle pair ${i}/${j}`);
        const actual=hooks.calculateCorrelationEntry(vectors[i],vectors[j],'spearman',false);
        const expected=cell.value;
        assert.equal(actual.count,expected.n,`Native sample size ${i}/${j} in ${name}`);
        assert.ok(Math.abs(actual.corr-expected.r)<2e-9,
          `Native coefficient mismatch ${i}/${j} in ${name}`);
        // The only non-underflowed native tail in these large-N specimens
        // independently checks the same ordinary Graphitix p-value engine.
        const nativeP=expected.pValue?.value;
        if(Number.isFinite(nativeP) && nativeP>1e-300){
          const computedP=hooks.calculateCorrelationEntry(vectors[i],vectors[j],'spearman',true).pValue;
          const relative=Math.abs(computedP-nativeP)/nativeP;
          assert.ok(relative<5e-4,`Native Spearman p mismatch ${i}/${j} in ${name}: ${computedP} vs ${nativeP}`);
        }
        const ci=Shared.stats.correlationConfidenceInterval(actual.corr,actual.count,
          1-level/100,'spearman');
        assert.ok(ci,`No confidence interval for ${i}/${j}`);
        const delta=Math.max(Math.abs(ci.low-expected.rCI.lower),Math.abs(ci.high-expected.rCI.upper));
        maxDifference=Math.max(maxDifference,delta);
        assert.ok(delta<3e-9,`Native ${level}% CI mismatch ${i}/${j}: ${JSON.stringify(ci)} vs ${JSON.stringify(expected.rCI)}`);
        checked++;
      }
    }
    assert.equal(checked,datasets.length*(datasets.length-1)/2);
    // Test the component's own inference API with the same canonical source;
    // this must be independent of whether stars are requested on the graph.
    const report=hooks.calculateCorrelationEntry(vectors[0],vectors[1],'spearman',true);
    assert.ok(Number.isFinite(report.pValue) && report.pValue>=0 && report.pValue<=1);
    assert.equal(report.count,completeRows ? effective.length : vectors[0].filter((x,index)=>
      Number.isFinite(x) && Number.isFinite(vectors[1][index])).length);
    const tampered=await JSZip.loadAsync(archive);
    tampered.file(`analyses/${imported.prismAnalysisProvenance.analysisId}/results.json`,
      JSON.stringify({content:{spearmanTestModel:{forged:{r:.99}}}}));
    const inspected=await read(await tampered.generateAsync({type:'uint8array'}));
    assert.deepEqual(inspected.prismHeatmapPresentation,config,
      'Tampered cached native values cannot influence owner settings');
    assert.deepEqual(inspected.prismAnalysisProvenance,imported.prismAnalysisProvenance);
    summary.push({case:name,observations:effective.length,pairs:checked,maximumAbsoluteCIDifference:maxDifference});
  }
  const data=[[1,2,3],[4,NaN,6],[7,8,9]];
  assert.deepEqual(hooks.selectCompleteObservations(data,'columns'),[[1,2,3],[7,8,9]]);
  assert.deepEqual(hooks.selectCompleteObservations(data,'rows'),[[1,3],[4,6],[7,9]]);
  assert.equal(Shared.stats.correlationConfidenceInterval(.5,20,.1).low,
    Shared.stats.correlationConfidenceInterval(.5,20,.1,'pearson').low,
    'Previous Pearson default must remain unchanged');
  console.log(JSON.stringify({passed:true,kind:'native-correlation-options',summary,
    nativeResultsImported:false,ownerOptionsValidated:true}));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
