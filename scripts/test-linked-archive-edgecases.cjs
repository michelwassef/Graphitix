'use strict';
const assert=require('node:assert/strict');
const JSZip=require('../libs/jszip.min.js');
global.window=global;
global.JSZip=JSZip;
global.Shared={};
require('../js/shared/graphArchiveSchema.js');
require('../js/shared/dataViewPersistence.js');
require('../js/shared/graphArchive.js');
const archive=global.Shared.graphArchive;
const linked=(title,type,value,ds='dataset-A',group='group-A')=>({title,type,datasetId:ds,linkGroupId:group,
  payload:{type,data:[['Compound','Concentration'],['αβ',value],['\"quoted\"','comma,inside']],config:{plot:title}}});
const open=async buffer=>archive.parseArchiveBuffer(buffer,{fileName:'linked.graph'});
const mutate=async (bytes,cb)=>{
  const z=await JSZip.loadAsync(bytes);
  const manifest=JSON.parse(await z.file('manifest.json').async('string'));
  await cb(z,manifest);
  z.file('manifest.json',JSON.stringify(manifest));
  return z.generateAsync({type:'arraybuffer'});
};
(async()=>{
 const two=[linked('Box','box',1),linked('Heatmap','heatmap',1)];
 const blob=await archive.buildArchiveBlob({scope:'workspace',tabs:two,activeIndex:1,useWorker:false});
 const bytes=await blob.arrayBuffer();
 const zip=await JSZip.loadAsync(bytes);
 assert.deepEqual(Object.keys(zip.files).filter(n=>/^datasets\/[^/]+\/data\.csv$/.test(n)),['datasets/dataset-A/data.csv']);
 const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
 assert.equal(manifest.datasets.length,1);
 assert.equal(manifest.version,5);
 for(const tab of manifest.tabs){
   const payload=JSON.parse(await zip.file(tab.files.payload).async('string'));
   assert.ok(!Object.hasOwn(payload,'data'),'Raw observations must be absent from tab JSON');
   assert.equal(tab.files.rawCsv,null);
 }
 const parsed=await open(bytes);
 assert.deepEqual(parsed.session.tabs[0].payload.data,parsed.session.tabs[1].payload.data);
 assert.equal(parsed.session.tabs[0].payload.data[1][0],'αβ');
 const duplicate=await mutate(bytes,async (_z,m)=>{m.datasets.push({...m.datasets[0]});});
 await assert.rejects(open(duplicate),/Invalid linked dataset descriptor/);
 const missing=await mutate(bytes,async (z,m)=>{z.remove(m.datasets[0].dataFile);});
 await assert.rejects(open(missing),/Missing linked dataset CSV/);
 const forged=await mutate(bytes,async (_z,m)=>{m.tabs[1].datasetId='dataset-X';});
 await assert.rejects(open(forged),/missing shared dataset|Invalid or missing shared dataset/i);
 const unsafe=await mutate(bytes,async (_z,m)=>{m.datasets[0].id='../escape';});
 await assert.rejects(open(unsafe),/Invalid linked dataset descriptor/);
 await assert.rejects(archive.buildArchiveBlob({scope:'workspace',tabs:[two[0],linked('Different','box',999)],useWorker:false}),/contradictory/);
 const independent=await archive.buildArchiveBlob({scope:'workspace',tabs:[{title:'A',type:'box',payload:{data:[['a'],[1]]}},
   {title:'B',type:'box',payload:{data:[['a'],[1]]}}],useWorker:false});
 assert.equal((await open(await independent.arrayBuffer())).manifest.version,4);
 const separate=await archive.buildArchiveBlob({scope:'workspace',tabs:[linked('A','box',2,'dataset-1','group-1'),
   linked('B','box',3,'dataset-2','group-2')],useWorker:false});
 const contents=await JSZip.loadAsync(await separate.arrayBuffer());
 assert.equal(Object.keys(contents.files).filter(n=>/^datasets\/[^/]+\/data\.csv$/.test(n)).length,2);
 console.log('PASS: unicode/quoted source, no raw JSON duplication, duplicate/missing/unsafe dataset IDs, v4 independence, two datasets');
})().catch(e=>{console.error(e.stack);process.exitCode=1});
