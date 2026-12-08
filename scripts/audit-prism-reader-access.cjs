'use strict';
// Trace production DataView reads against their enclosing native records.
// Access is not semantic knowledge: this maps unexplained spans and detects
// cross-record reads without declaring an artificial compatibility percentage.
const fs=require('node:fs/promises'),path=require('node:path'),vm=require('node:vm'),zlib=require('node:zlib'),crypto=require('node:crypto');
const Zip=require('../libs/jszip.min.js'),production=require('../js/shared/prismBinary.js');
const {selected}=require('./decode-prism-parameters.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const OUT=process.env.PRISM_DECODE_OUT||path.join(ROOT,'decoding-production');
const profiles=new Map(),crossRecordReads=[],failures=[];let active=null,graphs=0;
function recordAt(records,offset){
  let low=0,high=records.length-1;
  while(low<=high){const middle=(low+high)>>>1;if(records[middle].offset<=offset)low=middle+1;else high=middle-1;}
  return records[high];
}
function observe(data,relative,width,method){
  if(!active||data.buffer!==active.raw.buffer)return;
  const offset=data.byteOffset+relative-active.raw.byteOffset,record=recordAt(active.outer.records,offset);
  if(!record||offset<record.start||offset>=record.start+record.size)return; // framing, not payload
  const fieldOffset=offset-record.start,key='0x'+record.type.toString(16).padStart(4,'0')+'/'+record.size;
  const profile=profiles.get(key);if(!profile)return;
  if(fieldOffset+width>record.size){
    if(crossRecordReads.length<100)crossRecordReads.push({project:active.id,graph:active.member,profile:key,recordOffset:record.offset,fieldOffset,width,method,
      caller:new Error().stack.split('\n').slice(2,5)});
    return;
  }
  const fieldKey=[fieldOffset,width,method].join(':');let field=profile.fields.get(fieldKey);
  if(!field){field={offset:fieldOffset,width,method,reads:0,caller:new Error().stack.split('\n').slice(2,5)};profile.fields.set(fieldKey,field);}
  field.reads++;profile.mask.fill(1,fieldOffset,fieldOffset+width);
}
class TracedDataView extends DataView {}
for(const [name,width]of Object.entries({getUint8:1,getInt8:1,getUint16:2,getInt16:2,getUint32:4,getInt32:4,getFloat32:4,getFloat64:8,getBigInt64:8,getBigUint64:8})){
  TracedDataView.prototype[name]=function(offset,...args){const value=DataView.prototype[name].call(this,offset,...args);observe(this,offset,width,name);return value;};
}
async function trace(raw,id,member,tables=[]){
  const outer=production.parseOuter(raw);if(!outer)return;
  for(const record of outer.records.filter(record=>record.size)){
    const key='0x'+record.type.toString(16).padStart(4,'0')+'/'+record.size;
    let profile=profiles.get(key);
    if(!profile){profile={recordType:key.split('/')[0],recordSize:record.size,occurrences:0,fields:new Map(),mask:new Uint8Array(record.size),examples:[]};profiles.set(key,profile);}
    profile.occurrences++;if(profile.examples.length<2)profile.examples.push({project:id,member,recordOffset:record.offset});
  }
  active={raw,outer,id,member};
  try{await traced.inspect(raw,bytes=>zlib.inflateSync(bytes),tables);graphs++;}
  catch(error){failures.push({id,member,message:error.message});}
  finally{active=null;}
}
let traced;
async function main(){
  const recordFlag=process.argv.indexOf('--record');
  if(recordFlag>=0){
    const record=String(process.argv[recordFlag+1]||'').toLowerCase();
    const report=JSON.parse(await fs.readFile(path.join(OUT,'reader-access-map.json'),'utf8'));
    console.log(JSON.stringify(report.profiles.filter(profile=>profile.recordType===record)));return;
  }
  const source=await fs.readFile(path.join(__dirname,'../js/shared/prismBinary.js'),'utf8');
  const context={module:{exports:{}},DataView:TracedDataView,Uint8Array,ArrayBuffer,Map,Set,TextDecoder,TextEncoder};
  vm.runInNewContext(source,context,{filename:'js/shared/prismBinary.js'});traced=context.module.exports;
  const {items}=await selected();
  for(const item of items){
    const zip=await Zip.loadAsync(await fs.readFile(item.prism));
    for(const member of Object.keys(zip.files).filter(member=>/^graphs\/[^/]+\/data.bin$/.test(member)))await trace(await zip.file(member).async('uint8array'),item.id,member);
    const bytes=await fs.readFile(item.pzfx),text=bytes[0]===255&&bytes[1]===254?bytes.subarray(2).toString('utf16le'):
      bytes[0]===254&&bytes[1]===255?Buffer.from(bytes.subarray(2)).swap16().toString('utf16le'):bytes.toString('utf8');
    let templateIndex=0;
    for(const match of text.matchAll(/<Template(?:\s[^>]*)?>([\s\S]*?)<\/Template>/gi)){
      const raw=zlib.inflateSync(Buffer.from(match[1].replace(/\s/g,''),'base64'),{maxOutputLength:32*1024*1024});
      const tables=production.tableDirectory(production.parseOuter(raw));let graphIndex=0;
      for(const graph of production.extractTemplateGraphs(raw))await trace(graph.bytes,item.id,`template:${templateIndex}/graph:${graphIndex++}`,tables);
      templateIndex++;
    }
  }
  const rows=[...profiles.values()].map(({mask,fields,...profile})=>{
    const unread=[];let start=null;
    for(let i=0;i<=mask.length;i++){
      if(i<mask.length&&!mask[i]){if(start===null)start=i;}
      else if(start!==null){unread.push({offset:start,length:i-start});start=null;}
    }
    return {...profile,dataViewReads:[...fields.values()].sort((a,b)=>a.offset-b.offset),payloadSpansWithoutDataViewReads:unread};
  }).sort((a,b)=>b.occurrences-a.occurrences||a.recordSize-b.recordSize);
  const report={scope:'Actual production DataView accesses, not semantic coverage or an audit of direct Uint8Array indexing. Strings, compressed data and opaque preservation are separate. No source writes.',
    productionReaderSha256:crypto.createHash('sha256').update(source).digest('hex'),
    graphStreams:graphs,profiles:rows,crossRecordReads,failures};
  await fs.mkdir(OUT,{recursive:true});await fs.writeFile(path.join(OUT,'reader-access-map.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({graphStreams:graphs,recordProfiles:rows.length,crossRecordReads:crossRecordReads.length,failures:failures.length,output:path.join(OUT,'reader-access-map.json')}));
  if(crossRecordReads.length||failures.length)process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={recordAt};
