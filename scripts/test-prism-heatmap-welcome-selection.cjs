'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Blob}=require('node:buffer');
const pathToFile=process.argv[2];
if(!pathToFile){console.error('Usage: node scripts/test-prism-heatmap-welcome-selection.cjs <correlation-graph-simple.prism>');process.exit(2);}
global.window=global;
global.JSZip=require('../libs/jszip.min.js');
global.pako=require('../libs/pako.min.js');
global.alert=()=>{};
global.FileReader=class{readAsArrayBuffer(file){file.arrayBuffer().then(x=>this.onload({target:{result:x}}),e=>this.onerror(e));}};
require('../js/shared/prismBinary.js');
require('../js/shared/prismDerivedHeatmap.js');
require('../js/shared/prismAnalyses.js');
require('../js/shared/tableImport.js');
const file={...{},name:path.basename(pathToFile)};
const binary=fs.readFileSync(pathToFile);
async function inspect(options={}, data=binary, expectedError=null){
  const input={files:[Object.assign(new Blob([data]),file)],dataset:{}};
  const errors=[];
  const result=await Shared.tableImport.openFile(input,{
    inspectPrismOnly:true,suppressPrismBatch:true,...options,onError:e=>errors.push(e?.message||String(e))
  });
  if(expectedError){
    assert.deepEqual(errors,[expectedError]);
    assert.ok(!result,'An invalid explicit graph identity must not produce a substitute graph.');
    return null;
  }
  assert.deepEqual(errors,[]);
  assert.ok(result);
  return result;
}
(async()=>{
  const preview=await inspect();
  const views=preview.prismImportViews.filter(v=>v?.prismMeta?.supported!==false);
  const nativeHeatmaps=views.filter(v=>v.prismMeta?.component==='heatmap');
  assert.equal(nativeHeatmaps.length,1,'Source graph should have exactly one native Spearman Heatmap view');
  assert.equal(preview.prismMeta?.component,'heatmap','Welcome import must not select Box');
  assert.equal(preview.prismGraphId,nativeHeatmaps[0].graphId);
  assert.equal(preview.prismTableId,nativeHeatmaps[0].tableId);
  assert.equal(preview.prismHeatmapPresentation?.view,'corr-columns');
  assert.equal(preview.prismHeatmapPresentation?.method,'spearman');
  assert.equal(preview.prismImportViews.filter(v=>v.graphId===preview.prismGraphId).length,1);
  const explicit=await inspect({prismTableId:preview.prismTableId,prismGraphId:preview.prismGraphId});
  assert.equal(explicit.prismMeta.component,'heatmap');
  assert.equal(explicit.prismGraphId,preview.prismGraphId);
  await inspect({prismTableId:preview.prismTableId,prismGraphId:'invalid-graph-id'},binary,
    'The selected Prism graph is missing or ambiguous in this project.');
  const invalid=await global.JSZip.loadAsync(binary);
  const analysisId=preview.prismAnalysisProvenance?.analysisId;
  assert.ok(analysisId);
  const result=JSON.parse(await invalid.file(`analyses/${analysisId}/results.json`).async('string'));
  const first=Object.keys(result.content.spearmanTestModel)[0];
  const second=Object.keys(result.content.spearmanTestModel[first].value)[0];
  result.content.spearmanTestModel[first].value[second].value.r=0.998;
  invalid.file(`analyses/${analysisId}/results.json`,JSON.stringify(result));
  const rejected=await inspect({},await invalid.generateAsync({type:'nodebuffer'}));
  assert.equal(rejected.prismMeta.component,'heatmap',
    'Native cached Spearman results must not affect classification or imported parameters');
  assert.equal(rejected.prismGraphId,preview.prismGraphId);
  assert.ok(!Object.hasOwn(rejected.prismAnalysisProvenance,'matrix'));
  assert.ok(!Object.hasOwn(rejected.prismAnalysisProvenance,'observations'));
  console.log('PASS welcome Prism selection: parameter-only native Heatmap, no duplicate Box, stale graph and corrupt-result invariance');
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
