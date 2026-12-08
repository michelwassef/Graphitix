'use strict';
// Decode the user's controlled pattern collection, then use native PDF/PNG
// exports to measure field authority, colors and cross-format retention.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {execFileSync}=require('node:child_process');
const Zip=require('../libs/jszip.min.js'),binary=require('../js/shared/prismBinary.js');
require('../js/shared/prismCapabilities.js');globalThis.Shared.prismBinary=binary;globalThis.pako=require('../libs/pako.min.js');
const codec=require('../js/shared/prismCodec.js'),{runNative}=require('./certify-prism-native.cjs');
const {quote,dataUnchanged}=require('./probe-prism-native-precedence.cjs'),{pixels}=require('./verify-prism-parameter-probes.cjs');
const {decodePzfx}=require('./decode-prism-parameters.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const INPUT=process.env.PRISM_PATTERN_ROOT||'C:/Users/Michel/Documents/patterns',OUT=path.join(ROOT,'decoding-production/native-fill-patterns');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
module.exports = { read, fields };
async function read(file){
  const bytes=await fs.readFile(file),zip=await Zip.loadAsync(bytes,{checkCRC32:true}),document=JSON.parse(await zip.file('document.json').async('string'));
  if(document.sheets.graphs.length!==1)throw Error('Pattern experiments require a single explicit native graph');
  const graphId=document.sheets.graphs[0],member=`graphs/${graphId}/data.bin`,raw=await zip.file(member).async('uint8array');
  return {file,bytes,zip,graphId,member,raw,outer:binary.parseOuter(raw)};
}
function fields(raw){return binary.locateSeriesFillPatternFields(binary.parseOuter(raw));}
async function main(){
  await fs.mkdir(OUT,{recursive:true});const cases=[],originals=[],skipped=[];
  const base=await read(path.join(INPUT,'barplot-pattern-1.prism'));
  async function add(name,source,raw,request={}){
    const zip=await Zip.loadAsync(source.bytes);zip.file(source.member,raw);
    const file=path.join(OUT,name+'.prism');await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
    cases.push({name,file,source:source.file,sourceHash:hash(source.bytes),graphId:source.graphId,member:source.member,request});
  }
  for(let code=1;code<=19;code++){
    const source=await read(path.join(INPUT,`barplot-pattern-${code}.prism`));
    const sourceFields=fields(source.raw);if(sourceFields.length!==1||sourceFields[0].plotObjectId!==0||sourceFields[0].modern.value!==code)throw Error('Controlled native pattern identity mismatch');
    originals.push({file:source.file,hash:hash(source.bytes),code,fields:sourceFields});
    await add('reference-'+code,source,source.raw,{kind:'native-reference',code});
  }
  const noPattern=await read(path.join(INPUT,'barplot-no-pattern.prism'));
  originals.push({file:noPattern.file,hash:hash(noPattern.bytes),code:20,fields:fields(noPattern.raw)});
  await add('writer-none',base,codec.patchSeriesFillPattern(base.raw,0,20).after,{kind:'writer',code:20});
  for(const code of [2,17,19])await add('writer-'+code,base,codec.patchSeriesFillPattern(base.raw,0,code).after,{kind:'writer',code});
  for(const side of ['modern','legacy']){
    const raw=Uint8Array.from(base.raw),field=fields(raw)[0][side];new DataView(raw.buffer).setUint16(field.offset,2,true);
    await add('authority-'+side,base,raw,{kind:'authority',side});
  }
  for(const color of ['fillcolor','patterncolor'])for(const side of ['named','fixed','both']){
    let raw=Uint8Array.from(base.raw),outer=binary.parseOuter(raw),field=fields(raw)[0];
    const style=outer.records.find(record=>record.offset===field.modern.recordOffset),plot=outer.records.find(record=>record.offset===field.legacy.recordOffset);
    const rgba=color==='fillcolor'?[230,30,60,128]:[30,180,60,255];
    if(side!=='named'){raw.set(rgba,style.start+(color==='fillcolor'?209:221));raw.set(rgba,plot.start+(color==='fillcolor'?72:80));}
    if(side!=='fixed'){
      const frame=binary.extractZvalFrame(outer),tree=binary.parsePropertyTree(zlib.inflateSync(frame.payload));
      const maps=tree.get('SEDObject_Array').filter(item=>item instanceof Map&&item.get('XYPlot_Map') instanceof Map);
      if(maps.length!==1)throw Error('Pattern color owner is ambiguous');
      const leaf=maps[0].get('XYPlot_Map').get('PCFF_Plot::'+color);if(leaf.type!==1||leaf.bytes.length!==4)throw Error('Unknown native pattern color');
      leaf.bytes=Uint8Array.from(rgba);raw=codec.replacePropertyTree(raw,tree).after;
    }
    await add(color+'-'+side,base,raw,{kind:'color',color,side,rgba});
  }
  for(const seed of ['portfolio-box-and-whiskers-graph','portfolio-semitransparent-overlapping-area-fills']){
    const source=await read(path.join(ROOT,'seeds',seed,'baseline.prism'));
    const sourceFields=fields(source.raw).filter(field=>Number.isInteger(field.dataSetIndex)&&field.dataSetIndex>=0
      &&field.modern.value>=1&&field.modern.value<=20);
    if(!sourceFields.length){skipped.push({seed,reason:'No source-bound supported native plot'});continue;}
    await add(seed+'-control',source,source.raw,{kind:'family-control',seed});
    let raw=source.raw;for(const field of sourceFields)raw=codec.patchSeriesFillPattern(raw,field.plotObjectId,5).after;
    await add(seed+'-pattern',source,raw,{kind:'family',seed,code:5,plotIds:sourceFields.map(field=>field.plotObjectId)});
  }
  await fs.writeFile(path.join(OUT,'prepared.json'),JSON.stringify({cases,originals,skipped},null,2));
  if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({cases:cases.length,originals:originals.length,skipped,output:OUT}));return;}
  const commands=[],images=[];
  for(const item of cases){
    const saved=path.join(OUT,item.name+'-resaved.prism');
    for(const stage of ['opened','reopened']){
      const png=path.join(OUT,item.name+'-'+stage+'.png'),pdf=path.join(OUT,item.name+'-'+stage+'.pdf');images.push(png);
      commands.push('Open '+quote(stage==='opened'?item.file:saved),'GoTo G, 1','ExportPNG '+quote(png)+' 300','ExportPDF '+quote(pdf));
      if(stage==='opened')commands.push('Save '+quote(saved),'Save '+quote(path.join(OUT,item.name+'.pzfx')));
      commands.push('Close');
    }
  }
  const native=await runNative(commands,'fill-patterns',OUT),paint=await pixels(images),observations=[];
  for(const item of cases){
    const source=await read(item.source),saved=await read(path.join(OUT,item.name+'-resaved.prism'));
    const transported=await decodePzfx({pzfx:path.join(OUT,item.name+'.pzfx')});
    const pzfx=transported.graphs.flatMap(graph=>(graph.fields.seriesStyles||[]).map(style=>({plotObjectId:style.plotObjectId,...style.fillPattern})));
    const image=stage=>paint[path.join(OUT,item.name+'-'+stage+'.png')];
    observations.push({...item,fields:fields(saved.raw),pzfxFields:pzfx,
      renderedReopen:JSON.stringify([image('opened').size,image('opened').pixelHash])===JSON.stringify([image('reopened').size,image('reopened').pixelHash]),
      imageOpened:image('opened'),sourceUnchanged:hash(await fs.readFile(item.source))===item.sourceHash,
      rawDataUnchanged:await dataUnchanged(source.zip,saved.zip)});
  }
  const observed=new Map(observations.map(row=>[row.name,row]));
  const same=(a,b)=>observed.get(a).imageOpened.pixelHash===observed.get(b).imageOpened.pixelHash;
  const originalsUnchanged=(await Promise.all(originals.map(async item=>hash(await fs.readFile(item.file))===item.hash))).every(Boolean);
  const report={native,originalsUnchanged,skipped,observations,
    authority:{modernMatchesReference2:same('authority-modern','reference-2'),legacyMatchesReference1:same('authority-legacy','reference-1')},
    writerChecks:[2,17,19].map(code=>({code,matchesNativeReference:same('writer-'+code,'reference-'+code)})),
    familyEffects:observations.filter(row=>row.request.kind==='family').map(row=>({seed:row.request.seed,
      changedFromControl:!same(row.name,row.request.seed+'-control')})),
    scope:'Controlled native Prism pattern files, same-UID interventions, native save/reopen and PZFX transport. Public UI/write permissions unchanged.'};
  await fs.writeFile(path.join(OUT,'report.json'),JSON.stringify(report,null,2));
  execFileSync('python',[path.join(__dirname,'analyze-prism-fill-pattern-pdfs.py'),OUT],{stdio:'inherit'});
  console.log(JSON.stringify({cases:observations.length,originalsUnchanged,authority:report.authority,writerChecks:report.writerChecks,familyEffects:report.familyEffects,output:OUT}));
  if(!originalsUnchanged||observations.some(row=>!row.sourceUnchanged||!row.rawDataUnchanged||!row.renderedReopen)||report.writerChecks.some(row=>!row.matchesNativeReference))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
