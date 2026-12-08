'use strict';
// Read-only parameter and graph decode of the selected 2026-11-13 atlas.
// Meaning, observed retention, and writer authority are kept as separate claims.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const JSZip = require('../libs/jszip.min.js');
const binary = require('../js/shared/prismBinary.js');
const sourceModel = require('../js/shared/prismSourceModel.js');
const analyses = require('../js/shared/prismAnalyses.js');
const semantics = require('../js/shared/prismGraphSemantics.js');
require('../js/shared/prismCapabilities.js');
const { SaxesParser } = require('saxes');

const ROOT = process.env.PRISM_ATLAS_ROOT || 'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const OUT = process.env.PRISM_DECODE_OUT || path.join(ROOT, 'decoding-production');
const inflate = (bytes, size) => zlib.inflateSync(bytes, { maxOutputLength: size });
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const plain = x => x instanceof Map ? Object.fromEntries([...x].map(([k,v]) => [k, plain(v)]))
  : Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' && x.bytes instanceof Uint8Array
    ? { nativeType: x.type, rawHex: Buffer.from(x.bytes).toString('hex') }
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k,v]) => [k,plain(v)])) : x;
const pointer = key => String(key).replace(/~/g,'~0').replace(/\//g,'~1');
class NativeNumber { constructor(value,literal){this.value=value;this.literal=literal;} }
function parameterValues(text){
  const parsed=JSON.parse(text,(_key,value,context)=>{
    if(typeof value!=='number')return value;
    if(!context?.source)throw Error('Exact JSON-number decoding requires Node with JSON source context');
    return new NativeNumber(value,context.source);
  });
  return parameterLeaves(parsed);
}
function parameterLeaves(value, path='', out=[]){
  if(value instanceof NativeNumber){
    const unsafe=/^-?\d+$/.test(value.literal)&&!Number.isSafeInteger(value.value);
    out.push({path,type:unsafe?'integer64-literal':'number',value:unsafe?value.literal:value.value,
      rawLiteral:value.literal,exactLiteralPreserved:true});
  }else if(Array.isArray(value)) value.forEach((child,index)=>parameterLeaves(child,`${path}/${index}`,out));
  else if(value && typeof value==='object') for(const [key,child] of Object.entries(value)) parameterLeaves(child,`${path}/${pointer(key)}`,out);
  else out.push({path,value,type:value===null?'null':typeof value});
  return out;
}
const sameValue = (a,b) => typeof a==='number' && typeof b==='number'
  ? a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)/Math.max(Math.abs(a),Math.abs(b))<=1e-12)
  : JSON.stringify(a)===JSON.stringify(b);
function propertySnapshot(raw){
  const outer=binary.parseOuter(raw),frame=outer&&binary.extractZvalFrame(outer);
  if(!frame)return [];
  const expanded=inflate(frame.payload,frame.expanded),tree=binary.parsePropertyTree(expanded);
  const encoded=binary.serializePropertyTree(tree);
  if(!Buffer.from(expanded).equals(Buffer.from(encoded)))throw Error('Property-tree inverse changed native bytes');
  return [{recordType:'0852',expandedSha256:sha(expanded),byteIdenticalInverse:true,
    fields:binary.propertyTreeFields(tree),tree:plain(tree)}];
}
function recordInverse(raw){
  const outer=binary.parseOuter(raw),encoded=binary.serializeOuter(outer);
  if(!Buffer.from(raw).equals(Buffer.from(encoded)))throw Error('Record-stream inverse changed native bytes');
  const textStyles=[];
  for(const record of outer.records.filter(record=>[0x002d,0x102d].includes(record.type))){
    const parsed=binary.parseTextStyle(outer.bytes,record);
    if(!parsed){textStyles.push({recordOffset:record.offset,status:'opaque-unrecognized-grammar'});continue;}
    if(!Buffer.from(binary.serializeTextStyle(parsed)).equals(Buffer.from(outer.bytes.subarray(record.start,record.start+record.size))))throw Error('Text-style inverse changed native bytes');
    const owner=outer.nodes.get(record.offset)?.parent;
    const ownerRunCount=owner&&[0x802b,0x902b].includes(owner.type)&&owner.size===18
      ?new DataView(outer.bytes.buffer,outer.bytes.byteOffset,outer.bytes.byteLength).getUint16(owner.start+2,true):null;
    textStyles.push({recordOffset:record.offset,recordType:'0x'+record.type.toString(16).padStart(4,'0'),
      byteIdenticalInverse:true,ownerType:owner?'0x'+owner.type.toString(16).padStart(4,'0'):null,
      ownerSize:owner?.size??null,ownerRunCount,ownerRunCountMatches:ownerRunCount===parsed.runs.length,
      paragraphStyleRecords:owner?(outer.nodes.get(owner.offset)?.children||[]).filter(child=>child.type===0x002e).length:null,
      runs:parsed.runs.map(run=>({start:run.start,properties:Object.fromEntries(run.properties)}))});
  }
  return {byteIdenticalInverse:true,recordCount:outer.records.length,textStyles};
}
function auxiliarySnapshot(raw){
  const bytes=Buffer.from(raw);
  const opaque={sha256:sha(bytes),role:'native binary defaults; effective settings are described separately in JSON',byteLength:bytes.length};
  if(bytes.length<10||bytes.readUInt32LE(0)!==0||bytes.readUInt16LE(4)!==0x80ee)return {...opaque,status:'opaque'};
  const wrapped=Buffer.concat([Buffer.from('PCFFGRA4'),bytes.subarray(4)]),outer=binary.parseOuter(wrapped);
  const inverse=Buffer.concat([Buffer.alloc(4),Buffer.from(binary.serializeOuter(outer)).subarray(8)]);
  if(!bytes.equals(inverse))throw Error('Auxiliary-default inverse changed native bytes');
  return {...opaque,status:'record-framing-decoded',byteIdenticalInverse:true,
    records:outer.records.map(record=>({type:'0x'+record.type.toString(16).padStart(4,'0'),depth:record.depth,
      offset:record.offset-4,byteLength:record.size,payloadHex:Buffer.from(outer.bytes.subarray(record.start,record.start+record.size)).toString('hex')}))};
}
function xmlParameterFields(text){
  const fields=[],stack=[];
  const parser=new SaxesParser({xmlns:true});
  parser.on('opentag',tag=>{
    const parent=stack[stack.length-1];
    const index=parent?.counts.get(tag.local)||0;
    if(parent){parent.counts.set(tag.local,index+1);parent.children++;}
    const entry={path:parent?`${parent.path}/${tag.local}/${index}`:'/'+tag.local,
      local:tag.local,children:0,counts:new Map(),text:'',skip:parent?.skip||tag.local==='Template'||tag.local==='d'};
    stack.push(entry);
    if(!entry.skip)for(const attribute of Object.values(tag.attributes)){
      fields.push({path:entry.path+'/@'+attribute.name,value:attribute.value,type:'xml-attribute'});
    }
  });
  parser.on('text',value=>{const entry=stack[stack.length-1];if(entry&&!entry.skip)entry.text+=value;});
  parser.on('cdata',value=>{const entry=stack[stack.length-1];if(entry&&!entry.skip)entry.text+=value;});
  parser.on('closetag',()=>{const entry=stack.pop();if(!entry.skip&&!entry.children&&entry.text.trim())fields.push({path:entry.path,value:entry.text,type:'xml-text'});});
  parser.write(text).close();return fields;
}
async function selected(){
  const items=[];
  for(const d of (await fs.readdir(path.join(ROOT,'seeds'),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
    const p=path.join(ROOT,'seeds',d.name); if(d.isDirectory()&&await exists(path.join(p,'baseline.prism'))&&await exists(path.join(p,'baseline.pzfx')))
      items.push({id:`seed:${d.name}`,kind:'seed',prism:path.join(p,'baseline.prism'),pzfx:path.join(p,'baseline.pzfx')});
  }
  const excluded={};
  for(const r of await findReceipts(path.join(ROOT,'variants'))){
    const d=JSON.parse(await fs.readFile(r,'utf8')); const dir=path.dirname(r);
    if(/input-candidate|native-resaved|identity-map|attempt-prefix-serialization/i.test(dir)){excluded.named_exclusion=(excluded.named_exclusion||0)+1;continue;}
    if(d.status==='native-rejected'){excluded.native_rejected=(excluded.native_rejected||0)+1;continue;}
    const prism=path.join(dir,'project.prism'),pzfx=path.join(dir,'project.pzfx');
    if(!(await exists(prism))||!(await exists(pzfx))){excluded.missing_pair=(excluded.missing_pair||0)+1;continue;}
    items.push({id:`variant:${d.id||path.basename(dir)}`,kind:'variant',prism,pzfx,receipt:d,receiptPath:r});
  }
  return {items,excluded};
}
async function exists(p){try{await fs.access(p);return true;}catch{return false;}}
async function findReceipts(dir){const out=[]; for(const d of await fs.readdir(dir,{withFileTypes:true})){const p=path.join(dir,d.name);if(d.isDirectory())out.push(...await findReceipts(p));else if(d.name==='receipt.json')out.push(p);}return out.sort();}
function getPath(value, parts){return parts.reduce((v,k)=>v==null?undefined:v[k],value);}
async function savedAnalysisParameter(file, analysisId, parameterPath){
  const archive=await JSZip.loadAsync(await fs.readFile(file));
  const names=Object.keys(archive.files).filter(n=>/^analyses\/[^/]+\/sheet\.json$/.test(n));
  for(const sheetName of names){const sheet=JSON.parse(await archive.file(sheetName).async('string'));
    if(sheet.uid!==analysisId&&sheetName.split('/')[1]!==analysisId)continue;
    const member=sheetName.replace('/sheet.json','/parameters.json');const entry=archive.file(member);
    if(!entry)return {member,value:undefined};
    const params=JSON.parse(await entry.async('string'));
    return {member,path:parameterPath.join('.'),value:getPath(params,parameterPath)};
  }
  return {member:null,path:parameterPath.join('.'),value:undefined};
}
async function safeProvenance(item, decoded){
  const r=item.receipt||{};
  const controlChecks=[];
  const requested=[];
  if(Array.isArray(r.parameterPath))requested.push({path:r.parameterPath,value:r.after,before:r.before});
  for(const check of Array.isArray(r.parameterChecks)?r.parameterChecks:[]){
    requested.push({path:String(check.path).split('/').filter(Boolean),value:check.requested});
  }
  const source=r.source&&(path.isAbsolute(r.source)?r.source:path.resolve(path.dirname(item.receiptPath),r.source));
  for(const request of requested){
    if(!r.analysisId)continue;
    const after=await savedAnalysisParameter(item.prism,r.analysisId,request.path);
    const before=source?await savedAnalysisParameter(source,r.analysisId,request.path):{};
    controlChecks.push({analysisId:r.analysisId,analysisClass:r.analysisClass,member:after.member,path:after.path,
      before:before.value,requested:request.value,saved:after.value,receiptSaysRetained:r.parameterRetained===true||r.parametersRetained===true,
      savedMatchesRequested:after.member!==null&&after.value!==undefined&&sameValue(after.value,request.value),
      ...(request.before===undefined?{}:{sourceMatchesBefore:sameValue(before.value,request.before)}),
      validation:after.member?'independently-read-from-saved-analysis-parameters.json':'analysis-id-not-found'});
  }
  const fieldChecks=[];
  if(r.expected?.graphId&&r.expected?.axis&&r.expected?.setting){
    const graph=decoded.graphs.find(g=>g.uid===r.expected.graphId);
    const axis=graph?.fields?.axisRanges?.[r.expected.axis]; const key={bottom:'min',top:'max',min:'min',max:'max',interval:'majorTickInterval'}[r.expected.setting];
    fieldChecks.push({graphId:r.expected.graphId,axis:r.expected.axis,setting:r.expected.setting,requested:r.expected.value,
      saved:key?axis?.[key]:undefined,matched:key?sameValue(axis?.[key],r.expected.value):false,
      verification:graph?'exact graph uid and production axisRanges':'expected graph uid not present'});
  }
  // Native title commands carry an exact graph UID in images when resolved.
  const uid=r.expected?.graphId||[...new Set((r.images||[]).map(image=>image.nativeId).filter(Boolean))].filter(id=>decoded.graphs.some(g=>g.uid===id));
  const graphId=typeof uid==='string'?uid:Array.isArray(uid)&&uid.length===1?uid[0]:null;
  for(const key of ['title','xLabel','yLabel']){
    const check=r.fieldChecks?.[key];if(!check)continue;
    const graph=decoded.graphs.find(g=>g.uid===graphId);
    const saved=graph?.fields?.labels?.[key];
    fieldChecks.push({graphId,setting:key,requested:check.expected,saved,
      matched:graphId!==null&&saved!==undefined&&sameValue(saved,check.expected),
      verification:graph?'exact graph uid and production labels':'native graph identity unresolved'});
  }
  return {source:r.source||null,afterHash:decoded.fileSha256,receiptStatus:r.status||null,receiptParameterRetained:r.parameterRetained===true,
    receiptNativeRunStatus:r.nativeRun?.status||null,analysisParameterChecks:controlChecks,fieldChecks,
    evidenceClass:'saved native archive observation; semantic UI meaning requires independent evidence'};
}
async function decodePrism(item){
  const bytes=await fs.readFile(item.prism); const archive=await JSZip.loadAsync(bytes,{checkCRC32:true});
  const readJson=async name=>{const f=archive.file(name);return f?JSON.parse(await f.async('string')):null;};
  const document=await readJson('document.json')||{}; const graphs=[]; const infos=new Map();
  const fontMember=archive.file('misc/used_fonts.bin');
  let fontTable=null,fonts=[];
  if(fontMember){
    const raw=await fontMember.async('uint8array'),parsed=binary.parseFontTable(raw);
    if(parsed){
      if(!Buffer.from(raw).equals(Buffer.from(binary.serializeFontTable(parsed))))throw Error('Font-table inverse changed native bytes');
      fonts=parsed.fonts;
      fontTable={profile:parsed.profile,sha256:sha(raw),byteIdenticalInverse:true,
        fonts:fonts.map(font=>({id:font.id,name:font.name,nativeCode:font.nativeCode,usableFamilyName:font.usableFamilyName,
          nameOffset:font.nameOffset,nameLength:font.nameLength}))};
    }else fontTable={status:'unsupported-font-profile',sha256:sha(raw)};
  }
  const graphIds=[...new Set([...(document.sheets?.graphs||[]),...Object.keys(archive.files).map(n=>/^graphs\/([^/]+)\/(?:data\.bin|sheet\.json)$/.exec(n)?.[1]).filter(Boolean)])].sort();
  for(const uid of graphIds){const sheet=await readJson(`graphs/${uid}/sheet.json`);
    const f=archive.file(`graphs/${uid}/data.bin`);
    if(sheet?.graph?.['@class']==='MVGraph'){
      const native=sheet.graph;
      const labels={title:native.title?.text?.string||'',xLabel:native.axisX?.title?.text?.string||'',yLabel:native.axisY?.title?.text?.string||''};
      const axisRanges={};
      for(const [role,axis] of [['x',native.axisX],['primaryY',native.axisY]]){
        if(axis?.segments?.length!==1)continue;
        const segment=axis.segments[0];
        axisRanges[role]={min:segment.lowerLimit,max:segment.upperLimit,majorTickInterval:segment.interval,tickStart:segment.startTicksValue,
          provenance:'named MVGraph axis segment; automatic/manual mode is retained separately in native JSON'};
      }
      graphs.push({uid,status:'decoded-json-graph',serializer:'MVGraph',
        sheetTitle:sourceModel.sheetTitle(document,sheet,uid),native,
        fields:{labels,axisRanges,graphTitleVisible:native.title?.isVisible},
        parameters:parameterLeaves(native),auxiliaryBinary:f?auxiliarySnapshot(await f.async('uint8array')):null});
      continue;
    }
    if(!f){graphs.push({uid,status:'missing'});continue;}
    const raw=await f.async('uint8array'); let info;
    try{info=await binary.inspect(raw,inflate);}catch(e){graphs.push({uid,status:'decoder-error',error:String(e.message||e)});continue;}
    if(!info){graphs.push({uid,status:'unsupported-binary-format',sha256:sha(raw),byteLength:raw.length,rawPrefixHex:Buffer.from(raw.subarray(0,32)).toString('hex')});continue;} infos.set(uid,info);
    graphs.push({uid,status:'decoded',serializer:'PCFFGRA4',sha256:sha(raw),family:info.graphFamilyEvidence,
      sheetTitle:sourceModel.sheetTitle(document,sheet,uid),
      fields:plain(info),fontReferences:binary.resolveTextFontReferences(info.textObjects,fonts),
      axisFontReferences:binary.extractAxisFontReferences(binary.parseOuter(raw),fonts),
      recordStream:recordInverse(raw),propertyTrees:propertySnapshot(raw),confirmedColors:info.colors?.rawNamedColors||[]});
  }
  const index=await sourceModel.buildModernIndex({sourceHash:sha(bytes),document,readJson,readBinaryInfo:async(_s,loc)=>infos.get(loc)||null});
  for(const graph of graphs){
    if(graph.serializer!=='PCFFGRA4'||!(document.sheets?.graphs||[]).includes(graph.uid))continue;
    const view=semantics.build({source:{transport:'prism',sourceSha256:sha(bytes),serializer:'pcffgra4',
      formatVersion:document.formatVersion,prismVersion:document.createdBy?.version,platform:document.createdBy?.platform},
      graph:{uid:graph.uid,locator:graph.uid,sourceBinarySha256:graph.sha256},sourceIndex:index,binaryInfo:infos.get(graph.uid)});
    graph.semanticFields=plain(view.fields);graph.semanticDiagnostics=plain(view.diagnostics);
  }
  const sources=new Map(await Promise.all((document.sheets?.data||[]).map(async id=>[id,await readJson(`data/sheets/${id}/sheet.json`)])));
  const discovered=await analyses.discover({document,sourceSheets:sources,readJson,index});
  const members=[]; for(const name of Object.keys(archive.files).sort()){
    if(!name.endsWith('.json')||/^analyses\/[^/]+\/(?:results\.json|result_sheets\/)/.test(name))continue;
    const obj=await readJson(name); if(!obj)continue;
    members.push({member:name,role:/^analyses\/[^/]+\/parameters\.json$/.test(name)?'analysis-parameters':
      /^analyses\/[^/]+\/constants\.json$/.test(name)?'analysis-constants':
      name.startsWith('graphs/')?'graph-json-metadata':name.startsWith('layouts/')?'layout-metadata':'document-or-table-metadata',
      schema:obj.$id||null,nativeClass:obj['@class']||null,
      uid:obj.uid||null,analysisClass:obj.analysisClass||null,values:parameterValues(await archive.file(name).async('string'))});
  }
  return {transport:'prism',fileSha256:sha(bytes),formatVersion:document.formatVersion||null,
    documentMetadata:document,sourceIndex:{errors:index.errors.length,unresolvedReferences:index.unresolvedReferences.length},
    graphs,fontTable,analysisDiscovery:discovered.map(a=>({uid:a.id,title:a.title,analysisClass:a.analysisClass,parameterSchema:a.parameterSchema,
      nativeDescriptor:a.nativeDescriptor,engineMapping:analyses.summarizeNativeAnalysis(a)})),members};
}
function decodePzfx(item){
  // Production binary reader extracts graph blobs from native Template blocks.
  return fs.readFile(item.pzfx).then(async bytes=>{
    const text=bytes[0]===0xff&&bytes[1]===0xfe?bytes.subarray(2).toString('utf16le'):
      bytes[0]===0xfe&&bytes[1]===0xff?Buffer.from(bytes.subarray(2)).swap16().toString('utf16le'):bytes.toString('utf8');
    const xmlFields=xmlParameterFields(text);
    const templates=[...text.matchAll(/<Template(?:\s[^>]*)?>([\s\S]*?)<\/Template>/gi)];const graphs=[];
    for(let ti=0;ti<templates.length;ti++){const compressed=Buffer.from(templates[ti][1].replace(/\s/g,''),'base64');const inflated=zlib.inflateSync(compressed,{maxOutputLength:32*1024*1024});
      const outer=binary.parseOuter(inflated),directory=binary.tableDirectory(outer),fonts=binary.templateFontDirectory(outer);
      for(const [gi,g] of binary.extractTemplateGraphs(inflated).entries()){const info=await binary.inspect(g.bytes,inflate,directory);if(info)graphs.push({templateIndex:ti,graphIndex:gi,sha256:sha(g.bytes),fields:plain(info),
        fontReferences:binary.resolveTextFontReferences(info.textObjects,fonts),
        axisFontReferences:binary.extractAxisFontReferences(binary.parseOuter(g.bytes),fonts),
        recordStream:recordInverse(g.bytes),propertyTrees:propertySnapshot(g.bytes)});}}
    return {transport:'pzfx',fileSha256:sha(bytes),templateCount:templates.length,xmlFields,graphs};
  });
}
async function main(){
  const {items,excluded}=await selected();await fs.mkdir(OUT,{recursive:true});const summary={schemaVersion:1,readOnly:true,sourceRoot:ROOT,
    selection:{seedPairs:items.filter(x=>x.kind==='seed').length,eligibleVariantPairs:items.filter(x=>x.kind==='variant').length,excluded},
    claimBoundaries:{namedParameterValues:'decoded as stored; does not prove effective UI semantics',nativeRetention:'saved archive and receipts cross-checked where a value/path anchor exists',writeAuthority:'unchanged; no new native writer capability is inferred',unknownZval:'raw typed bytes preserved; only type-1 RGBA is decoded'},counts:{},failures:[]};
  const originalHashes=new Map();
  for(const item of items)for(const fmt of ['prism','pzfx'])originalHashes.set(item[fmt],sha(await fs.readFile(item[fmt])));
  for(const item of items){const row={id:item.id,kind:item.kind};try{
      const p=await decodePrism(item);const z=await decodePzfx(item);row.prism=p;row.pzfx=z;
      row.intervention=await safeProvenance(item,p);
      // Pair members solely by explicit source path or same exact graph UID;
      // no ordinal graph matching is attempted.
      summary.counts.graphSections=(summary.counts.graphSections||0)+p.graphs.length;
      summary.counts.decodedGraphSections=(summary.counts.decodedGraphSections||0)+p.graphs.filter(g=>g.status==='decoded').length;
      summary.counts.namedJsonMembers=(summary.counts.namedJsonMembers||0)+p.members.length;
      summary.counts.analysisParameterMembers=(summary.counts.analysisParameterMembers||0)+p.members.filter(m=>m.role==='analysis-parameters').length;
      summary.counts.analysisParameterValues=(summary.counts.analysisParameterValues||0)+p.members.filter(m=>m.role==='analysis-parameters').reduce((n,m)=>n+m.values.length,0);
      summary.counts.graphJsonMembers=(summary.counts.graphJsonMembers||0)+p.members.filter(m=>m.role==='graph-json-metadata').length;
      summary.counts.documentAndTableMetadataMembers=(summary.counts.documentAndTableMetadataMembers||0)+p.members.filter(m=>m.role==='document-or-table-metadata').length;
      summary.counts.decodedPzfxGraphs=(summary.counts.decodedPzfxGraphs||0)+z.graphs.length;
      if(item.receipt?.parameterRetained===true)summary.counts.singularParameterRetainedReceipts=(summary.counts.singularParameterRetainedReceipts||0)+1;
      summary.counts.savedAnalysisParametersVerified=(summary.counts.savedAnalysisParametersVerified||0)+row.intervention.analysisParameterChecks.filter(check=>check.savedMatchesRequested).length;
      summary.counts.savedAnalysisParameterMismatches=(summary.counts.savedAnalysisParameterMismatches||0)+row.intervention.analysisParameterChecks.filter(check=>!check.savedMatchesRequested).length;
      summary.counts.decodedJsonGraphs=(summary.counts.decodedJsonGraphs||0)+p.graphs.filter(g=>g.serializer==='MVGraph').length;
      summary.counts.propertyTreesInverseVerified=(summary.counts.propertyTreesInverseVerified||0)+[...p.graphs,...z.graphs].reduce((n,g)=>n+(g.propertyTrees||[]).filter(t=>t.byteIdenticalInverse).length,0);
      summary.counts.recordStreamsInverseVerified=(summary.counts.recordStreamsInverseVerified||0)+[...p.graphs,...z.graphs].filter(g=>g.recordStream?.byteIdenticalInverse).length;
      summary.counts.textStylesInverseVerified=(summary.counts.textStylesInverseVerified||0)+[...p.graphs,...z.graphs].reduce((count,g)=>count+(g.recordStream?.textStyles||[]).filter(style=>style.byteIdenticalInverse).length,0);
      summary.counts.auxiliaryDefaultStreamsInverseVerified=(summary.counts.auxiliaryDefaultStreamsInverseVerified||0)+p.graphs.filter(g=>g.auxiliaryBinary?.byteIdenticalInverse).length;
      summary.counts.fontTablesInverseVerified=(summary.counts.fontTablesInverseVerified||0)+Number(p.fontTable?.byteIdenticalInverse===true);
      summary.counts.exactUidFieldChecks=(summary.counts.exactUidFieldChecks||0)+row.intervention.fieldChecks.length;
      summary.counts.exactUidFieldMatches=(summary.counts.exactUidFieldMatches||0)+row.intervention.fieldChecks.filter(x=>x.matched).length;
    }catch(e){row.error=String(e.stack||e);summary.failures.push({id:item.id,error:String(e.message||e)});}
    await fs.writeFile(path.join(OUT,item.id.replace(/[^a-zA-Z0-9_-]/g,'_')+'.json'),JSON.stringify(row));
  }
  summary.sourceFilesUnchanged=true;
  for(const [file,digest] of originalHashes)if(sha(await fs.readFile(file))!==digest)summary.sourceFilesUnchanged=false;
  summary.sourceFileCountHashed=originalHashes.size;summary.outputDirectory=OUT;
  if(!summary.sourceFilesUnchanged||summary.failures.length)process.exitCode=1;
  await fs.writeFile(path.join(OUT,'summary.json'),JSON.stringify(summary,null,2));
  console.log(JSON.stringify({selected:items.length,...summary.counts,failures:summary.failures.length,output:OUT}));
}
if(require.main===module)main().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
module.exports={decodePrism,decodePzfx,selected,parameterLeaves,parameterValues,safeProvenance,sameValue,propertySnapshot,xmlParameterFields,recordInverse,auxiliarySnapshot};
