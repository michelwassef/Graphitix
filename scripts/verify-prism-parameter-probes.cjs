'use strict';
// Small native-oracle checks for the two serializer families. Source files
// remain immutable; experimental storage edits never change UI permissions.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const {execFileSync}=require('node:child_process');
const Zip=require('../libs/jszip.min.js');
const binary=require('../js/shared/prismBinary.js');
require('../js/shared/prismCapabilities.js');
globalThis.Shared.prismBinary=binary;
globalThis.pako=require('../libs/pako.min.js');
const codec=require('../js/shared/prismCodec.js');
const {runNative}=require('./certify-prism-native.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const OUT=path.join(ROOT,'decoding-production','native-parameter-probes');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const quote=p=>{if(/["\r\n%]/.test(p))throw Error('Unsupported native path');return `"${p}"`;};
async function json(zip,member){return JSON.parse(await zip.file(member).async('string'));}
async function prepare(name,source,edit){
  const original=await fs.readFile(source),zip=await Zip.loadAsync(original,{checkCRC32:true});
  const document=await json(zip,'document.json'),requests=[];
  for(const uid of document.sheets.graphs)requests.push(...await edit(zip,uid));
  const candidate=path.join(OUT,name+'.prism');await fs.writeFile(candidate,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  return {name,source,candidate,sourceSha256:hash(original),graphIds:document.sheets.graphs,requests};
}
async function pixels(files){
  const program=[
    'import sys,json,hashlib,collections',
    'from PIL import Image',
    'out={}',
    'for p in sys.argv[1:]:',
    ' im=Image.open(p).convert("RGBA"); c=collections.Counter(im.getdata())',
    ' out[p]={"size":list(im.size),"pixelHash":hashlib.sha256(im.tobytes()).hexdigest(),"redPixels":sum(n for (r,g,b,a),n in c.items() if r>180 and g<80 and b<100 and a>240),"greenPixels":sum(n for (r,g,b,a),n in c.items() if g>130 and r<100 and b<130 and a>240)}',
    'print(json.dumps(out))'
  ].join('\n');
  return JSON.parse(execFileSync('python',['-c',program,...files],{encoding:'utf8',maxBuffer:1024*1024}));
}
async function main(){
  await fs.mkdir(OUT,{recursive:true});
  const cases=[];
  cases.push(await prepare('grid-colors',path.resolve(__dirname,'../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-grid-only-20261026.prism'),async(zip,uid)=>{
    const member=`graphs/${uid}/data.bin`,raw=await zip.file(member).async('uint8array');
    const frame=binary.extractZvalFrame(binary.parseOuter(raw));
    const tree=binary.parsePropertyTree(zlib.inflateSync(frame.payload));
    const array=tree.get('PCFF_GridLine_Array');
    if(!Array.isArray(array)||array.length!==2)throw Error('Unexpected grid color profile');
    const colors=[[230,30,60,255],[30,180,60,255]];
    array.forEach((leaf,index)=>{if(leaf.type!==1||leaf.bytes.length!==4)throw Error('Unknown color type');leaf.bytes=Uint8Array.from(colors[index]);});
    zip.file(member,codec.replacePropertyTree(raw,tree).after);
    return colors.map((color,index)=>({uid,member,path:`/PCFF_GridLine_Array/${index}`,rawHex:Buffer.from(color).toString('hex')}));
  }));
  cases.push(await prepare('mvgraph-settings',path.join(ROOT,'seeds/sample-cox-sample-data/baseline.prism'),async(zip,uid)=>{
    const member=`graphs/${uid}/sheet.json`,sheet=await json(zip,member);
    if(sheet.graph?.['@class']!=='MVGraph')throw Error('Expected native MVGraph');
    const title='Decoded native title';
    sheet.graph.title.text.string=title;sheet.graph.title.isVisible=true;
    sheet.graph.title.text.formatting=[{range:`0~${title.length-1}`,attributes:{fontSize:14,fontWeight:'bold'}}];
    sheet.graph.axisX.strokeColor='#1eb43cff';sheet.graph.axisX.strokeThickness=2;
    zip.file(member,JSON.stringify(sheet));
    return [{uid,member,title,axisColor:'#1eb43cff',axisThickness:2}];
  }));
  cases.push(await prepare('axis-font-family',path.join(ROOT,'seeds/portfolio-before-after/baseline.prism'),async(zip,uid)=>{
    const fonts=binary.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array'));
    const font=fonts.fonts.find(font=>font.name==='Corbel');
    if(!font)throw Error('Native font reference is unavailable');
    const member=`graphs/${uid}/data.bin`,raw=await zip.file(member).async('uint8array');
    const outer=binary.parseOuter(raw),view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
    for(const segment of outer.records.filter(record=>record.type===0x8025&&record.size>=46))view.setUint32(segment.start+34,font.id,true);
    zip.file(member,raw);return [{uid,member,fontFamily:'Corbel'}];
  }));
  cases.push(await prepare('axis-title-font-family',path.resolve(__dirname,'../__tests__/fixtures/prism-binary/v10/controlled/subclones-Foxa1-washout-XTitle.prism'),async(zip,uid)=>{
    const fontTable=binary.parseFontTable(await zip.file('misc/used_fonts.bin').async('uint8array'));
    const font=fontTable.fonts.find(item=>item.name==='Times New Roman'&&item.usableFamilyName);
    if(!font)throw Error('Native text font reference is unavailable');
    const member=`graphs/${uid}/data.bin`,raw=await zip.file(member).async('uint8array');
    const path='/payload/config/fontStyles/xTitle/fontFamily';
    const baseline=codec.readTextBaseline(raw,path,{fontTable});
    if(!baseline.found)throw Error('Native X-title font baseline is unresolved');
    const patched=codec.patchTextFields(raw,[{path,baseline:baseline.value,value:font.name}],{fontTable});
    zip.file(member,patched.after);return [{uid,member,role:'xLabel',fontFamily:font.name}];
  }));
  await fs.writeFile(path.join(OUT,'prepared-probes.json'),JSON.stringify({status:'prepared-not-native-certified',cases},null,2));
  if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({prepared:cases.length,output:OUT}));return;}
  const commands=[],images=[];
  for(const item of cases){
    const stages=[['source',item.source],['candidate',item.candidate],['reopened',path.join(OUT,item.name+'-resaved.prism')]];
    for(const [stage,file] of stages){
      commands.push('Open '+quote(file));
      for(let index=1;index<=item.graphIds.length;index++){
        const image=path.join(OUT,`${item.name}-${stage}-${index}.png`);images.push(image);
        commands.push(`GoTo G, ${index}`,'ExportPNG '+quote(image)+' 100');
      }
      if(stage==='candidate')commands.push('Save '+quote(path.join(OUT,item.name+'-resaved.prism')));
      commands.push('Close');
    }
  }
  const launch=await runNative(commands,'parameter-probes',OUT),paint=await pixels(images);
  const report={nativeRun:launch,scope:'Controlled native field retention and rendered reopen only; no universal Prism/UI writer certification',cases:[]};
  for(const item of cases){
    const saved=await Zip.loadAsync(await fs.readFile(path.join(OUT,item.name+'-resaved.prism')),{checkCRC32:true});
    const document=await json(saved,'document.json');
    if(JSON.stringify([...document.sheets.graphs].sort())!==JSON.stringify([...item.graphIds].sort()))throw Error('Native graph identities changed');
    const readback=[];
    for(const request of item.requests){
      if(request.fontFamily){
        const fonts=binary.parseFontTable(await saved.file('misc/used_fonts.bin').async('uint8array'));
        const graph=binary.parseOuter(await saved.file(request.member).async('uint8array'));
        const refs=request.role
          ? binary.resolveTextFontReferences(binary.extractTexts(graph).titleTextObjects.filter(text=>text.role===request.role),fonts.fonts)
          : binary.extractAxisFontReferences(graph,fonts.fonts);
        const retained=request.role
          ? refs.length===1&&refs[0].runs.length===1&&refs[0].runs[0].family===request.fontFamily
          : refs.length===3&&refs.every(ref=>ref.family===request.fontFamily);
        readback.push({...request,retained,saved:refs});
      }else if(request.rawHex){
        const frame=binary.extractZvalFrame(binary.parseOuter(await saved.file(request.member).async('uint8array')));
        const field=binary.propertyTreeFields(binary.parsePropertyTree(zlib.inflateSync(frame.payload))).find(field=>field.path===request.path);
        readback.push({...request,retained:field?.rawHex===request.rawHex});
      }else{
        const graph=(await json(saved,request.member)).graph;
        readback.push({...request,retained:graph.title.text.string===request.title&&graph.title.isVisible===true
          &&graph.axisX.strokeColor===request.axisColor&&graph.axisX.strokeThickness===request.axisThickness});
      }
    }
    const original=await Zip.loadAsync(await fs.readFile(item.source));
    let rawDataUnchanged=true;
    for(const member of Object.keys(original.files).filter(member=>/^data\/.+\.(csv|dt)$/.test(member))){
      if(!saved.file(member)||!Buffer.from(await original.file(member).async('uint8array')).equals(Buffer.from(await saved.file(member).async('uint8array'))))rawDataUnchanged=false;
    }
    const stageHashes=stage=>item.graphIds.map((_,i)=>paint[path.join(OUT,`${item.name}-${stage}-${i+1}.png`)].pixelHash).sort();
    const renderedChange=JSON.stringify(stageHashes('source'))!==JSON.stringify(stageHashes('candidate'));
    const renderedReopen=JSON.stringify(stageHashes('candidate'))===JSON.stringify(stageHashes('reopened'));
    const sourceUnchanged=hash(await fs.readFile(item.source))===item.sourceSha256;
    const row={name:item.name,graphs:item.graphIds.length,readback,sourceUnchanged,rawDataUnchanged,renderedChange,renderedReopen,
      images:Object.fromEntries(Object.entries(paint).filter(([file])=>path.basename(file).startsWith(item.name)))};
    row.passed=sourceUnchanged&&rawDataUnchanged&&renderedChange&&renderedReopen&&readback.every(check=>check.retained);report.cases.push(row);
  }
  await fs.writeFile(path.join(OUT,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({cases:report.cases.map(({name,passed,graphs})=>({name,passed,graphs})),output:OUT}));
  if(report.cases.some(item=>!item.passed))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={pixels};
