'use strict';
// First run the pure native source/parameter association regression. If a real
// Prism Spearman fixture was supplied, also exercise full ZIP import and
// corrupt cached result files to verify they cannot influence the import.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {Blob}=require('node:buffer');
const script=path.join(__dirname,'test-prism-derived-heatmap-parameters-only.cjs');
const initial=spawnSync(process.execPath,[script],{stdio:'inherit'});
if(initial.error)throw initial.error;
if(initial.signal||initial.status!==0){process.exitCode=initial.status||1;return;}
const fixture=process.argv[2];
if(!fixture){
  console.log('Additional native-fixture check NOT RUN (provide a Prism correlation-graph file).');
}else{
  assert.ok(fs.existsSync(fixture),`Native Spearman fixture not found: ${fixture}`);
  global.window=global;
  global.Shared={};
  global.JSZip=require('../libs/jszip.min.js');
  global.pako=require('../libs/pako.min.js');
  global.alert=()=>{};
  global.FileReader=class FileReader{
    readAsArrayBuffer(file){file.arrayBuffer().then(data=>this.onload({target:{result:data}}),e=>this.onerror(e));}
  };
  require('../js/shared/prismBinary.js');
  require('../js/shared/prismSourceModel.js');
  require('../js/shared/prismDerivedHeatmap.js');
  require('../js/shared/prismAnalyses.js');
  require('../js/shared/tableImport.js');
  const data=fs.readFileSync(fixture);
  const inspect=async bytes=>Shared.tableImport.openFile({
    files:[Object.assign(new Blob([bytes]),{name:path.basename(fixture)})],dataset:{}
  },{inspectPrismOnly:true,suppressPrismBatch:true,onError:(e,message)=>{throw e||Error(message)}});
  (async()=>{
    const source=await inspect(data);
    assert.equal(source.prismMeta?.component,'heatmap','Fixture must have a supported native Spearman graph/parameter combination');
    assert.equal(source.prismHeatmapPresentation?.view,'corr-columns');
    assert.equal(source.prismHeatmapPresentation?.method,'spearman');
    assert.ok(source.prismAnalysisProvenance?.analysisId);
    assert.ok(!Object.hasOwn(source.prismAnalysisProvenance,'matrix'));
    assert.ok(!Object.hasOwn(source.prismAnalysisProvenance,'observations'));
    const zip=await global.JSZip.loadAsync(data);
    const analysisId=source.prismAnalysisProvenance.analysisId;
    const resultMember=`analyses/${analysisId}/results.json`;
    if(zip.file(resultMember))zip.file(resultMember,JSON.stringify({content:{cachedSpearmanMatrix:[[9999]]}}));
    const derivedTables=new Set();
    for(const member of Object.keys(zip.files).filter(x=>/^data\/sheets\/[^/]+\/sheet\.json$/.test(x))){
      const sheet=JSON.parse(await zip.file(member).async('string'));
      if(sheet.table?.format==='view'&&sheet.table?.uid)derivedTables.add(sheet.table.uid);
    }
    for(const tableId of derivedTables){
      const member=`data/tables/${tableId}/data.csv`;
      if(zip.file(member))zip.file(member,'99999,-99999\n');
    }
    const tampered=await inspect(await zip.generateAsync({type:'uint8array'}));
    const summary=x=>JSON.stringify({tableId:x.prismTableId,graphId:x.prismGraphId,
      prismMeta:x.prismMeta,analysisProvenance:x.prismAnalysisProvenance,
      presentation:x.prismHeatmapPresentation});
    assert.equal(summary(tampered),summary(source),'Changing native computed results must not affect imported graph/analysis state');
    console.log('PASS native Spearman fixture: source association, no cached matrix, forged result JSON/CSV isolation');
  })().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
}
