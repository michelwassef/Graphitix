'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Blob} = require('node:buffer');
global.window = global;
global.JSZip = require('../libs/jszip.min.js');
global.pako = require('../libs/pako.min.js');
global.alert = () => {};
global.FileReader = class {
  readAsArrayBuffer(f){f.arrayBuffer().then(x=>this.onload({target:{result:x}}),e=>this.onerror(e));}
};
require('../test-support/componentTestBootstrap.js').loadSharedProductionModules();
const analyses = require('../js/shared/prismAnalyses.js');
const get = async (file, options = {}) => {
  const input = {files: [Object.assign(new Blob([fs.readFileSync(file)]),{name:path.basename(file)})],dataset:{}};
  const errors=[];
  const result = await global.Shared.tableImport.openFile(input,{
    suppressPrismBatch:true, inspectPrismOnly:true, ...options,
    onError:(error,message)=>errors.push(error?.message || message)
  });
  assert.deepEqual(errors,[]);
  assert.ok(result);
  return result;
};
(async()=>{
  const native=process.argv[2];
  assert.ok(native && fs.existsSync(native),'First argument: density-vs-upregulation-day5.prism');
  const zip = await global.JSZip.loadAsync(fs.readFileSync(native));
  const doc=JSON.parse(await zip.file('document.json').async('string'));
  const sheets = new Map(await Promise.all(doc.sheets.data.map(async id =>
    [id,JSON.parse(await zip.file(`data/sheets/${id}/sheet.json`).async('string'))])));
  const readJson=async key=>zip.file(key)?JSON.parse(await zip.file(key).async('string')):null;
  const defs=await analyses.discover({document:doc,sourceSheets:sheets,readJson});
  assert.equal(defs.length,2);
  assert.ok(defs.every(x=>x.status==='supported'));
  assert.notEqual(defs[0].sourceSheetIds[0],defs[1].sourceSheetIds[0]);
  for(const def of defs){
    const view=await get(native,{prismTableId:def.sourceSheetIds[0]});
    assert.equal(view.prismAnalyses.length,1);
    assert.equal(view.prismPreferredAnalysis?.id,def.id,
      'exact test must bind to its own source sheet and dataset IDs');
    assert.deepEqual(view.prismPreferredAnalysis.sourceColumnIndexes,[0,1]);
    assert.equal(view.prismPreferredAnalysis.settings.statsResamplingMode,'exact');
    const full = await get(native,{prismTableId:def.sourceSheetIds[0],inspectPrismOnly:false,
      onRows:rows=>({rows:rows.length,cols:rows[0]?.length,importedRows:rows})});
    assert.equal(full.prismPreferredAnalysis?.id,def.id);
    assert.ok(full.importedRows?.length>1);
    assert.deepEqual(full.prismPreferredAnalysis.sourceColumnIndexes,[0,1]);
  }
  const first=defs[0];
  const mismatched=analyses.forTable(defs,first.sourceSheetIds[0],['UNKNOWN','OTHER']);
  assert.equal(mismatched.preferred,null);
  assert.equal(mismatched.analyses[0].status,'unsupported');
  const unsupported = await analyses.discover({document:doc,sourceSheets:sheets,
    readJson:async key => {
      const value=await readJson(key);
      if(key.endsWith('/parameters.json') && value?.content?.options){
        value.content.options.unknownPrismParameter = true;
      }
      return value;
    }});
  assert.ok(unsupported.every(def=>def.status==='unsupported'),
    'unrecognized native statistical options must block automatic application');
  const ambiguous=analyses.forTable([first,{...first,id:'ANOTHER'}],first.sourceSheetIds[0],first.datasetIds);
  assert.equal(ambiguous.preferred,null);
  assert.equal(analyses.forTable([first,{...first,id:'ANOTHER'}],first.sourceSheetIds[0],first.datasetIds,'ANOTHER').preferred?.id,'ANOTHER');
  assert.equal(analyses.validateExactBoxInput({...first,sourceColumnIndexes:[0,1]},[['A','B'],[1,2],[3,1]]),false,
    'cross-group tied ranks must suppress exact automatic configuration');
  assert.equal(analyses.validateExactBoxInput({...first,sourceColumnIndexes:[0,1]},[['A','B'],[1,2],[3,4]]),true);
  assert.equal(analyses.validateExactBoxInput({...first,sourceColumnIndexes:[0,1]},[['A','B'],[1,2],[3,4]], [{row:2,col:1}]),true);
  assert.equal(analyses.validateExactBoxInput({...first,sourceColumnIndexes:[0,1]},[['A','B'],[1,2],[3,'bad']]),false);
  const anova=process.argv[3];
  if(anova && fs.existsSync(anova)){
    const a=await get(anova);
    assert.ok(a.prismAnalyses.some(x=>x.analysisClass==='TWO_WAY_ANOVA'));
    assert.equal(a.prismPreferredAnalysis,null,'unsupported ANOVA must never be auto-executed');
  }
  console.log('PASS Prism source-bound analysis definitions, auto-selection, ambiguous/invalid inputs and no-ties guard');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
