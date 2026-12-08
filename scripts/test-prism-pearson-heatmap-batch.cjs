'use strict';
// Genuine Prism Pearson correlation result is used solely as an OFFLINE oracle.
// Runtime import and Heatmap calculation must use original raw source observations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Blob} = require('node:buffer');
const {performance} = require('node:perf_hooks');
const fixture = process.argv[2];
if(!fixture || !fs.existsSync(fixture)){
  console.error('Usage: node scripts/test-prism-pearson-heatmap-batch.cjs <native-pearson.prism>');
  process.exit(2);
}
global.window = global;
global.Shared = {};
global.Components = {};
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.alert = () => {};
global.FileReader = class FileReader {
  readAsArrayBuffer(file){file.arrayBuffer().then(data => this.onload({target:{result:data}}), error=>this.onerror(error));}
};
require('../js/shared/prismBinary.js');
require('../js/shared/prismSourceModel.js');
require('../js/shared/prismDerivedHeatmap.js');
require('../js/shared/prismAnalyses.js');
require('../js/shared/tableImport.js');
require('../js/shared/stats.js');
require('../js/components/heatmap.js');
const compute = Components.heatmap.__testHooks.computePairwiseCorrelationMatrix;
const rawBytes = fs.readFileSync(fixture);
const load = async bytes => {
  const errors=[];
  const result=await Shared.tableImport.openFile({ files:[Object.assign(new Blob([bytes]),{name:path.basename(fixture)})],dataset:{}},
    {inspectPrismOnly:true,suppressPrismBatch:true,onError:(error,message)=>{errors.push(error?.message||message||String(error));}});
  assert.deepEqual(errors,[]);
  return result;
};
const asMatrix = csv => {
  const rows=csv.trimEnd().split(/\r?\n/);
  return rows.map(row=>row.split(',').map(value=>value.trim()===''?NaN:Number(value)));
};
(async()=>{
  const imported=await load(rawBytes);
  assert.equal(imported.prismMeta?.component,'heatmap');
  assert.equal(imported.prismHeatmapPresentation?.view,'corr-columns');
  assert.equal(imported.prismHeatmapPresentation?.method,'pearson');
  assert.equal(imported.prismAnalysisProvenance?.method,'pearson');
  assert.equal(imported.prismMeta?.adapter,'prism-pearson-source');
  assert.ok(!Object.hasOwn(imported.prismAnalysisProvenance,'matrix'));
  assert.ok(!Object.hasOwn(imported.prismAnalysisProvenance,'observations'));
  assert.equal(imported.prismImportViews.filter(view=>view.graphId===imported.prismGraphId).length,1);
  const zip=await JSZip.loadAsync(rawBytes);
  const source=JSON.parse(await zip.file(`data/sheets/${imported.prismTableId}/sheet.json`).async('string'));
  const data=asMatrix(await zip.file(`data/tables/${source.table.uid}/data.csv`).async('string'));
  const datasetIds=source.table.dataSets;
  const vectors=datasetIds.map((id,index)=>data.map(row=>row[index]));
  const started=performance.now();
  const actual=compute(vectors,'pearson');
  const elapsed=performance.now()-started;
  // The offline oracle is intentionally read *after* the Graphitix result is computed.
  const resultFile=`analyses/${imported.prismAnalysisProvenance.analysisId}/results.json`;
  const oracle=JSON.parse(await zip.file(resultFile).async('string')).content.pearsonTestModel;
  const comparisons=[];
  for(let i=0;i<datasetIds.length;i++){
    const row=Object.values(oracle).find(entry=>entry.id?.col?.uid===datasetIds[i]);
    assert.ok(row,`Missing offline Prism row ${datasetIds[i]}`);
    for(let j=0;j<datasetIds.length;j++){
      const cell=Object.values(row.value).find(entry=>entry.id?.col?.uid===datasetIds[j]);
      // Prism stores the symmetric matrix in an upper triangle; do not
      // synthesize a numerical oracle from absent cells.
      if(!cell) continue;
      const expected=cell.value.r;
      const inference=Components.heatmap.__testHooks.calculateCorrelationEntry(
        vectors[i],vectors[j],'pearson',true);
      assert.equal(inference.count,cell.value.n,`Sample size differs at ${i}/${j}`);
      if(i!==j){
        const oracleP=cell.value.pValue.value;
        const relative=Math.abs(inference.pValue-oracleP)/Math.max(1e-300,oracleP);
        assert.ok(relative < 5e-7,`Pearson p differs at ${i}/${j}: ${inference.pValue} vs ${oracleP}`);
        const ci=Shared.stats.correlationConfidenceInterval(inference.corr,inference.count,.05);
        assert.ok(Math.abs(ci.low-cell.value.rCI.lower)<2e-10,`Pearson CI low at ${i}/${j}: ${ci.low} vs ${cell.value.rCI.lower}`);
        assert.ok(Math.abs(ci.high-cell.value.rCI.upper)<2e-10,`Pearson CI high at ${i}/${j}: ${ci.high} vs ${cell.value.rCI.upper}`);
      }
      assert.ok(Math.abs(actual[i][j]-expected) < 2e-10,
        `Graphitix Pearson differs from Prism at ${i}/${j}: ${actual[i][j]} vs ${expected}`);
      comparisons.push(Math.abs(actual[i][j]-expected));
    }
  }
  assert.equal(comparisons.length,datasetIds.length*(datasetIds.length+1)/2,
    'Every unique Prism correlation pair must have an independent oracle');
  const changed=vectors.map(values=>values.slice());
  changed[0][1] += 5000;
  const altered=compute(changed,'pearson');
  assert.notDeepEqual(altered,actual,'Editing source data must invalidate computed correlation');
  assert.deepEqual(compute(vectors,'pearson'),actual,'Other owner source edits must not contaminate the original owner');
  // A native result cache is untrusted and must be ignored, including after a reopen.
  zip.file(resultFile,JSON.stringify({content:{pearsonTestModel:{fake:{value:{r:0.999}}}}}));
  const tampered=await load(await zip.generateAsync({type:'uint8array'}));
  const projection=x=>JSON.stringify({table:x.prismTableId,graph:x.prismGraphId,
    meta:x.prismMeta,presentation:x.prismHeatmapPresentation,provenance:x.prismAnalysisProvenance});
  assert.equal(projection(tampered),projection(imported));
  console.log(JSON.stringify({passed:true,method:'pearson',sourceRows:data.length,
    sourceColumns:datasetIds.length,pairs:comparisons.length,
    maximumAbsolutePearsonDifference:Math.max(...comparisons),computedMs:+elapsed.toFixed(2),
    nativeResultsImported:false,recomputeAfterSourceEdit:true,sourceOwnerIsolation:true}));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
