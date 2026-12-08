'use strict';
// Exhaust the three known range-activation controls in eight native files.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const Zip=require('../libs/jszip.min.js'),binary=require('../js/shared/prismBinary.js');
const {runNative}=require('./certify-prism-native.cjs'),{pixels}=require('./verify-prism-parameter-probes.cjs');
const {load,dataUnchanged,quote}=require('./probe-prism-native-precedence.cjs');
const codec=require('../js/shared/prismCodec.js');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const OUT=path.join(ROOT,'decoding-production','native-range-activation');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const groups=['mode','settingsMode','settingsFlags'],bits=[12,12,9];
async function main(){
  await fs.mkdir(OUT,{recursive:true});
  const source=await load(path.resolve(__dirname,'../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-grid-only-20261026.prism'));
  const range=binary.locateAxisNumericFields(source.outer)?.y?.range;if(!range)throw Error('Range profile unavailable');
  const baseline=source.info.axisRanges.primaryY,target=baseline.min+(baseline.max-baseline.min)*0.08;
  const full=codec.patchAxisNumericFields(source.raw,[{path:'/payload/config/yMin',baseline:baseline.manual?baseline.min:null,value:target}],{component:'box'}).after;
  const cases=[];
  async function candidate(name,raw,extra){
    const zip=await Zip.loadAsync(source.bytes);zip.file(source.member,raw);
    const file=path.join(OUT,name+'.prism');await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
    cases.push({name,file,...extra});
  }
  for(let mask=0;mask<8;mask++){
    const raw=Uint8Array.from(full),view=new DataView(raw.buffer);
    groups.forEach((group,index)=>view.setUint16(range[group].offset,range[group].value|((mask&(1<<index))?bits[index]:0),true));
    await candidate('activation-'+mask,raw,{mask});
  }
  // Once active, isolate the summary and segment lower-limit copies.
  for(const side of ['summary','segment']){
    const raw=Uint8Array.from(full),view=new DataView(raw.buffer);
    view.setFloat64(side==='summary'?range.min.offset:range.min.mirrorOffset,baseline.min,true);
    await candidate('active-limit-'+side,raw,{limitSide:side});
  }
  const commands=[],images=[];
  const baselineImage=path.join(OUT,'baseline.png');images.push(baselineImage);
  commands.push('Open '+quote(source.file),'GoTo G, 1','ExportPNG '+quote(baselineImage)+' 100','Close');
  for(const item of cases){
    const saved=path.join(OUT,item.name+'-resaved.prism');
    commands.push('Open '+quote(item.file),'GoTo G, 1');
    for(const stage of ['opened','reopened']){
      const image=path.join(OUT,item.name+'-'+stage+'.png');images.push(image);
      if(stage==='reopened')commands.push('Open '+quote(saved),'GoTo G, 1');
      commands.push('ExportPNG '+quote(image)+' 100');if(stage==='opened')commands.push('Save '+quote(saved));commands.push('Close');
    }
  }
  const reference=path.join(OUT,'script-reference.png');images.push(reference);
  commands.push('Open '+quote(source.file),'GoTo G, 1',`SetAxisLimits Y bottom ${target}`,'ExportPNG '+quote(reference)+' 100',
    'Save '+quote(path.join(OUT,'script-reference.prism')),'Close');
  await fs.writeFile(path.join(OUT,'prepared.json'),JSON.stringify({source:source.file,sourceHash:hash(source.bytes),target,
    controls:groups.map((group,index)=>({group,...range[group],activationBits:bits[index]})),cases},null,2));
  const native=await runNative(commands,'range-activation',OUT),paint=await pixels(images);
  const key=image=>JSON.stringify([paint[image].size,paint[image].pixelHash]);
  const observations=[];
  for(const item of cases){
    const saved=await load(path.join(OUT,item.name+'-resaved.prism')),fields=binary.locateAxisNumericFields(saved.outer)?.y?.range;
    const flags=Object.fromEntries(groups.map(group=>[group,fields?.[group]?.value]));
    const summary=saved.outer.records.filter(record=>record.type===0x0017&&record.size===60)[1];
    const view=new DataView(saved.raw.buffer,saved.raw.byteOffset,saved.raw.byteLength);
    observations.push({...item,savedFlags:flags,parserManual:saved.info.axisRanges.primaryY.manual,
      lowerLimits:{segment:saved.info.axisRanges.primaryY.min,summary:view.getFloat64(summary.start+16,true)},
      rawDataUnchanged:await dataUnchanged(source.zip,saved.zip),
      changedFromBaseline:key(path.join(OUT,item.name+'-opened.png'))!==key(baselineImage),
      matchesFullyActive:key(path.join(OUT,item.name+'-opened.png'))===key(path.join(OUT,'activation-7-opened.png')),
      renderedReopen:key(path.join(OUT,item.name+'-opened.png'))===key(path.join(OUT,item.name+'-reopened.png'))});
  }
  const active=observations.filter(item=>item.mask!==undefined&&item.changedFromBaseline&&item.matchesFullyActive);
  const minimal=active.filter(item=>!active.some(other=>other.mask!==item.mask&&(other.mask&item.mask)===other.mask)).map(item=>item.mask);
  const scriptSaved=await load(path.join(OUT,'script-reference.prism'));
  const report={native,sourceUnchanged:hash(await fs.readFile(source.file))===hash(source.bytes),
    rawDataUnchanged:observations.every(item=>item.rawDataUnchanged),target,controls:groups,
    minimalSufficientMasks:minimal,fullyActiveChangesRender:observations.find(item=>item.mask===7).changedFromBaseline,
    scriptReference:{matchesFullyActive:key(reference)===key(path.join(OUT,'activation-7-opened.png')),
      changedFromBaseline:key(reference)!==key(baselineImage),parserRange:scriptSaved.info.axisRanges.primaryY},
    observations,scope:'Exhaustive combinations for this native range profile and source state; no public write permission'};
  await fs.writeFile(path.join(OUT,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({minimalSufficientMasks:minimal,sourceUnchanged:report.sourceUnchanged,rawDataUnchanged:report.rawDataUnchanged,
    fullyActiveChangesRender:report.fullyActiveChangesRender,scriptReference:report.scriptReference,
    cases:observations.map(({name,parserManual,changedFromBaseline,matchesFullyActive,renderedReopen})=>({name,parserManual,changedFromBaseline,matchesFullyActive,renderedReopen})),output:OUT}));
  if(!report.sourceUnchanged||!report.rawDataUnchanged||observations.some(item=>!item.renderedReopen))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
