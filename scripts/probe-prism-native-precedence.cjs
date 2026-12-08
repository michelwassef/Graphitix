'use strict';
// Native paired-conflict experiments. Raw field precedence is measured apart
// from rendering and automatic normalization; no public writer flag changes.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const Zip=require('../libs/jszip.min.js'),binary=require('../js/shared/prismBinary.js');
const {runNative}=require('./certify-prism-native.cjs'),{pixels}=require('./verify-prism-parameter-probes.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const rolesFlag=process.argv.indexOf('--roles');
const roles=rolesFlag<0?['frame','plot','x-axis','title','legend','title-visibility','axis-lower-limit']:String(process.argv[rolesFlag+1]||'').split(',');
if(roles.some(role=>!['frame','plot','x-axis','title','legend','title-visibility','axis-lower-limit'].includes(role)))throw Error('Unknown native object role');
const OUT=path.join(ROOT,'decoding-production','native-precedence'+(rolesFlag<0?'':'-'+roles.join('-')));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const quote=value=>{if(/["\r\n%]/.test(value))throw Error('Unsupported native path');return `"${value}"`;};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function load(file){
  const bytes=await fs.readFile(file),zip=await Zip.loadAsync(bytes,{checkCRC32:true});
  const document=JSON.parse(await zip.file('document.json').async('string'));
  if(document.sheets.graphs.length!==1)throw Error('A single explicit native graph is required');
  const uid=document.sheets.graphs[0],member=`graphs/${uid}/data.bin`,raw=await zip.file(member).async('uint8array');
  const outer=binary.parseOuter(raw),info=await binary.inspect(raw,x=>zlib.inflateSync(x));
  return {file,bytes,zip,uid,member,raw,outer,info};
}
function key(source,object){
  const clean=value=>Array.isArray(value)?value.map(clean):value&&typeof value==='object'
    ?Object.fromEntries(Object.entries(value).filter(([name])=>!/offset/i.test(name)).map(([name,item])=>[name,clean(item)])):value;
  return JSON.stringify({kind:object.kindCode,refs:clean(object.nativeReferences),
    plots:object.embeddedPlots.map(plot=>plot.nativePlotObjectId),
    text:source.info.textObjects.filter(text=>text.ownerDrawingRecordOffset===object.recordOffset).map(text=>text.objectId),
    axes:object.kindCode===8?(source.outer.nodes.get(object.recordOffset)?.children||[])
      .filter(record=>record.type===0x002a&&record.size===2).map(record=>new DataView(source.raw.buffer,source.raw.byteOffset,source.raw.byteLength).getUint16(record.start,true)):[]});
}
function objectPair(source,role){
  const objects=binary.extractGraphObjectTree(source.outer).objects;
  let object;
  if(role==='title'||role==='title-visibility'){
    const title=source.info.textObjects.filter(text=>text.role==='title');
    if(title.length!==1)return null;object=objects.find(object=>object.recordOffset===title[0].ownerDrawingRecordOffset);
  }else if(role==='x-axis'){
    const segment=binary.axisSegmentsByRole(source.outer)?.get(0);
    if(!segment)return null;
    const view=new DataView(source.raw.buffer,source.raw.byteOffset,source.raw.byteLength),id=view.getUint16(segment.start,true);
    object=objects.find(object=>object.kindCode===8&&(source.outer.nodes.get(object.recordOffset)?.children||[])
      .some(record=>record.type===0x002a&&record.size===2&&view.getUint16(record.start,true)===id));
  }else object=objects.find(object=>object.kindCode===({frame:10,plot:9,legend:12}[role])&&object.mirror);
  // Deliberate mirror conflicts suppress the parser's effective geometry.
  // Native readback must still address the unchanged raw object identity.
  if(!object?.mirror||!object.child||![210,286].includes(object.child.size))return null;
  const identity=key(source,object);
  if(objects.filter(object=>key(source,object)===identity).length!==1)return null;
  const parent=source.outer.records.find(record=>record.offset===object.recordOffset);
  const child=source.outer.records.find(record=>record.offset===object.child.recordOffset);
  const flags=role==='title-visibility';
  return {identity,kind:object.kindCode,profile:object.profile,primary:flags?[{offset:parent.start+28,type:'u16'}]:
    Array.from({length:6},(_,i)=>({offset:parent.start+2+Math.floor(i/2)*8+(i%2)*4,type:'i16'})),
    mirror:flags?[{offset:child.start+36,type:'u16'}]:Array.from({length:6},(_,i)=>({offset:child.start+162+Math.floor(i/2)*16+(i%2)*8,type:'i32'}))};
}
function rangePair(source){
  const summaries=source.outer.records.filter(record=>record.type===0x0017&&record.size===60);
  const segment=binary.axisSegmentsByRole(source.outer)?.get(3);
  if(summaries.length!==3||!segment)return null;
  return {identity:'primaryY.lowerLimit',profile:`summary-60/segment-${segment.size}`,
    primary:[{offset:summaries[1].start+16,type:'f64'}],mirror:[{offset:segment.start+2,type:'f64'}]};
}
const get=(bytes,site)=>{const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return view[({u16:'getUint16',i16:'getInt16',i32:'getInt32',f64:'getFloat64'})[site.type]](site.offset,true);};
function set(bytes,site,value){
  if(site.type==='i16'&&(value<-32768||value>32767))throw Error('Coordinate intervention exceeds the profile');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  view[({u16:'setUint16',i16:'setInt16',i32:'setInt32',f64:'setFloat64'})[site.type]](site.offset,value,true);
}
const values=(raw,sites)=>sites.map(site=>get(raw,site));
async function sourceCandidates(){
  const files=await fs.readdir(path.join(ROOT,'decoding-production'));
  for(const file of files.filter(file=>file.startsWith('seed_')&&file.endsWith('.json')).sort()){
    const row=JSON.parse(await fs.readFile(path.join(ROOT,'decoding-production',file),'utf8'));
    if(row.prism?.graphs?.length===1&&row.prism.graphs[0].fields?.graphObjectTree?.some(object=>object.kindCode===12&&object.geometry)){
      return path.join(ROOT,'seeds',row.id.slice(5),'baseline.prism');
    }
  }
  return null;
}
async function dataUnchanged(before,after){
  for(const name of Object.keys(before.files).filter(name=>/^data\/.+\.(csv|dt)$/.test(name))){
    if(!after.file(name)||!Buffer.from(await before.file(name).async('uint8array')).equals(Buffer.from(await after.file(name).async('uint8array'))))return false;
  }
  return true;
}
async function main(){
  const analyzeOnly=process.argv.includes('--analyze-only');
  await fs.mkdir(OUT,{recursive:true});
  const inputs=[{name:'main',file:path.join(ROOT,'seeds/portfolio-before-after/baseline.prism')}];
  const legend=roles.includes('legend')?await sourceCandidates():null;if(legend)inputs.push({name:'legend',file:legend});
  const commands=[];
  for(const input of inputs){
    const original=await load(input.file),range=original.info.axisRanges.primaryY;
    input.originalHash=hash(original.bytes);input.control=path.join(OUT,input.name+'-control.prism');
    commands.push('Open '+quote(input.file),'GoTo G, 1','SetGraphTitle "Authority baseline"',
      `SetAxisLimits Y bottom ${range.min}`,`SetAxisLimits Y top ${range.max}`,
      'Save '+quote(input.control),'Close');
  }
  if(!analyzeOnly){
    await fs.writeFile(path.join(OUT,'inputs.json'),JSON.stringify(inputs,null,2));
    await runNative(commands,'precedence-controls',OUT);
  }else{
    for(const input of inputs){
      const seed=path.basename(path.dirname(input.file));
      const receipt=JSON.parse(await fs.readFile(path.join(ROOT,'decoding-production','seed_'+seed+'.json'),'utf8'));
      input.originalHash=receipt.prism.fileSha256;
    }
  }
  const controls=new Map();for(const input of inputs)controls.set(input.name,await load(input.control));
  const probes=[];
  for(const role of roles){
    const control=controls.get(role==='legend'?'legend':'main');if(!control)continue;
    const pair=role==='axis-lower-limit'?rangePair(control):objectPair(control,role);if(!pair)continue;
    const before=values(control.raw,pair.primary);
    if(!same(before,values(control.raw,pair.mirror)))throw Error('Baseline mirror disagreement');
    const delta=role==='axis-lower-limit'?(control.info.axisRanges.primaryY.max-before[0])*0.08:40;
    const target=before.map(value=>role==='title-visibility'?value^0x0200:value+delta);
    for(const side of ['primary','mirror','both']){
      const raw=Uint8Array.from(control.raw);
      for(const name of side==='both'?['primary','mirror']:[side])pair[name].forEach((site,index)=>set(raw,site,target[index]));
      const zip=await Zip.loadAsync(control.bytes);zip.file(control.member,raw);
      const name=role+'-'+side,file=path.join(OUT,name+'.prism');
      if(!analyzeOnly)await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
      probes.push({name,role,side,control:role==='legend'?'legend':'main',file,pair,before,target});
    }
  }
  if(!analyzeOnly)await fs.writeFile(path.join(OUT,'probes.json'),JSON.stringify(probes,null,2));
  const run=[],images=[];
  for(const [name,control] of controls){const image=path.join(OUT,name+'-control.png');images.push(image);run.push('Open '+quote(control.file),'GoTo G, 1','ExportPNG '+quote(image)+' 100','Close');}
  for(const probe of probes){
    const saved=path.join(OUT,probe.name+'-resaved.prism');
    run.push('Open '+quote(probe.file),'GoTo G, 1');
    for(const stage of ['opened','reopened']){
      const image=path.join(OUT,probe.name+'-'+stage+'.png');images.push(image);
      if(stage==='reopened')run.push('Open '+quote(saved),'GoTo G, 1');
      run.push('ExportPNG '+quote(image)+' 100');
      if(stage==='opened')run.push('Save '+quote(saved));run.push('Close');
    }
  }
  let native;
  if(analyzeOnly){
    const files=(await fs.readdir(OUT)).filter(file=>/^precedence-mutants-\d+\.pzc$/.test(file)).sort();
    const script=path.join(OUT,files.at(-1)),body=await fs.readFile(script,'utf8');
    const marker=[...body.matchAll(/OpenOutput "([^"]+)", Clear/g)].at(-1)?.[1];
    if(!marker)throw Error('Native completion marker is absent');await fs.access(marker);
    native={script,marker,analysisOnly:true};
  }else{
    native=await runNative(run,'precedence-mutants',OUT);
    await fs.writeFile(path.join(OUT,'native-run.json'),JSON.stringify(native,null,2));
  }
  const paint=await pixels(images);
  const paintKey=file=>JSON.stringify([paint[file].size,paint[file].pixelHash]);
  const observations=[];
  for(const probe of probes){
    const saved=await load(path.join(OUT,probe.name+'-resaved.prism'));
    const pair=probe.role==='axis-lower-limit'?rangePair(saved):objectPair(saved,probe.role);
    if(!pair||pair.identity!==probe.pair.identity)throw Error('Native object identity changed during the precedence experiment');
    const primary=values(saved.raw,pair.primary),mirror=values(saved.raw,pair.mirror);
    observations.push({...probe,readback:{primary,mirror,consistent:same(primary,mirror),
      primaryResult:same(primary,probe.before)?'baseline':same(primary,probe.target)?'intervention':'other',
      mirrorResult:same(mirror,probe.before)?'baseline':same(mirror,probe.target)?'intervention':'other'},
      rawDataUnchanged:await dataUnchanged(controls.get(probe.control).zip,saved.zip),
      pixelHash:paintKey(path.join(OUT,probe.name+'-opened.png')),
      renderedReopen:paintKey(path.join(OUT,probe.name+'-opened.png'))===paintKey(path.join(OUT,probe.name+'-reopened.png'))});
  }
  const rules=[];
  for(const role of [...new Set(probes.map(probe=>probe.role))]){
    const members=observations.filter(probe=>probe.role===role),at=side=>members.find(probe=>probe.side===side);
    const base=paintKey(path.join(OUT,at('both').control+'-control.png')),both=at('both').pixelHash;
    const winner=both===base?'no-visible-effect':at('primary').pixelHash===both&&at('mirror').pixelHash===base?'primary':
      at('mirror').pixelHash===both&&at('primary').pixelHash===base?'mirror':
      at('primary').pixelHash===both&&at('mirror').pixelHash===both?'either-input':'coupled-or-unresolved';
    rules.push({role,profile:at('both').pair.profile,visibleAuthority:winner,
      allRenderedReopensMatch:members.every(probe=>probe.renderedReopen),
      normalization:members.map(probe=>({side:probe.side,...probe.readback})),
      scope:'This source object, native profile and activation state only; no public write permission'});
  }
  const originalsUnchanged=(await Promise.all(inputs.map(async input=>hash(await fs.readFile(input.file))===input.originalHash))).every(Boolean);
  const report={native,originalsUnchanged,rawDataUnchanged:observations.every(probe=>probe.rawDataUnchanged),rules,observations,
    omittedRoles:roles.filter(role=>!rules.some(rule=>rule.role===role))};
  await fs.writeFile(path.join(OUT,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({probes:probes.length,originalsUnchanged,rawDataUnchanged:report.rawDataUnchanged,
    rules:rules.map(({role,visibleAuthority,allRenderedReopensMatch})=>({role,visibleAuthority,allRenderedReopensMatch})),output:OUT}));
  if(!originalsUnchanged||!report.rawDataUnchanged||rules.some(rule=>!rule.allRenderedReopensMatch))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={load,dataUnchanged,quote};
