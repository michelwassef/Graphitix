'use strict';
// Offline native-result oracle only. Nothing here imports saved statistics
// into Graphitix. Deliberately omit RecalcAll to test normal native opening.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const Zip=require('../libs/jszip.min.js'),{runNative}=require('./certify-prism-native.cjs');
const {quote}=require('./probe-prism-native-precedence.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const stateControls=process.argv.includes('--state-controls');
const additionalFamilies=process.argv.includes('--additional-families');
const tableResults=process.argv.includes('--table-results');
const classesFlag=process.argv.indexOf('--classes');
const selectedClasses=classesFlag>=0?String(process.argv[classesFlag+1]||'').split(','):null;
if(selectedClasses?.some(name=>! /^[A-Z_]+$/.test(name)))throw Error('Invalid analysis class');
const OUT=path.join(ROOT,'decoding-production',(stateControls?'native-cache-state':'native-cache-invalidation')+(tableResults?'-tables':additionalFamilies?'-additional':'')+(selectedClasses?'-'+selectedClasses.join('-').toLowerCase():''));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function numbers(value,p='',out=new Map()){
  if(typeof value==='number'&&Number.isFinite(value))out.set(p,value);
  else if(Array.isArray(value))value.forEach((child,i)=>numbers(child,p+'/'+i,out));
  else if(value&&typeof value==='object')for(const [key,child]of Object.entries(value))numbers(child,p+'/'+key,out);
  return out;
}
const close=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)/Math.max(Math.abs(a),Math.abs(b))<=1e-8);
function differences(a,b){
  const paths=[...new Set([...a.keys(),...b.keys()])];
  return paths.filter(p=>!close(a.get(p),b.get(p)));
}
async function result(zip,id){
  if(tableResults)return resultTables(zip,id);
  const entry=zip.file(`analyses/${id}/results.json`);if(!entry)return new Map();
  const json=JSON.parse(await entry.async('string'));return numbers(json.content??json);
}
// Read only explicitly declared analysis-view tables. Never scan unrelated
// observations or treat UUID/order metadata as a numerical result oracle.
function csvRows(text){
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;
    }else if(!quoted&&(c===','||c==='\n'||c==='\r')){
      row.push(cell);cell='';
      if(c!==','){rows.push(row);row=[];if(c==='\r'&&text[i+1]==='\n')i++;}
    }else cell+=c;
  }
  if(quoted)throw Error('Unterminated CSV field');
  if(cell||row.length){row.push(cell);rows.push(row);}
  return rows;
}
async function resultTables(zip,id){
  const member=zip.file(`analyses/${id}/sheet.json`);if(!member)return new Map();
  const analysis=JSON.parse(await member.async('string')),out=new Map();
  for(const ref of analysis.resultSheets||[]){
    const uid=typeof ref==='string'?ref:ref?.uid;if(!uid)continue;
    const viewFile=zip.file(`analyses/${id}/result_sheets/${uid}.json`);if(!viewFile)continue;
    const view=JSON.parse(await viewFile.async('string'));
    const sheetFile=zip.file(`data/sheets/${view.dataSheet}/sheet.json`);if(!sheetFile)continue;
    const sheet=JSON.parse(await sheetFile.async('string'));
    const csv=zip.file(`data/tables/${sheet.table?.uid}/data.csv`);if(!csv)continue;
    const rows=csvRows(await csv.async('string')),prefix='/view/'+uid;
    out.set(prefix+'/rows',rows.length);
    rows.forEach((row,r)=>{out.set(prefix+'/row/'+r+'/columns',row.length);row.forEach((cell,c)=>{
      if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cell.trim())){
        const value=Number(cell);if(Number.isFinite(value))out.set(prefix+'/cell/'+r+'/'+c,value);
      }
    });});
  }
  return out;
}
async function findInputs(){
  const chosen=[],skipped=[];
  const known=['BLAND_ALTMAN','ONE_WAY_ANOVA','NONLINEAR_REGRESSION','T_TESTS_AND_NONPARAMETRIC','ROC_CURVE'];
  const inventory=additionalFamilies||tableResults?JSON.parse(await fs.readFile(path.join(ROOT,'decoding-production/parameter-catalog.json'),'utf8')):null;
  const tableClasses=['TRNSFORM','FREQUENCY_DISTRIBUTION','PLOT_FUNCTION','NORMALIZE','ROW_STATISTICS','FIT_SPLINE_LOWESS','REMOVE_BASELINE','TRANSPOSE'];
  const wanted=new Set(tableResults?tableClasses:additionalFamilies?Object.keys(inventory.analysisClasses).filter(name=>!known.includes(name)):known);
  if(selectedClasses)for(const name of wanted)if(!selectedClasses.includes(name))wanted.delete(name);
  const dirs=(await fs.readdir(path.join(ROOT,'variants'),{withFileTypes:true})).filter(d=>d.isDirectory()).sort((a,b)=>a.name.localeCompare(b.name));
  for(const dir of dirs){
    const directory=path.join(ROOT,'variants',dir.name);let receipt;
    try{receipt=JSON.parse(await fs.readFile(path.join(directory,'receipt.json'),'utf8'));}catch(error){if(error.code==='ENOENT')continue;throw error;}
    if(!wanted.has(receipt.analysisClass))continue;
    const data=receipt.kind==='native-script-source-edit'&&receipt.sourceEditMatched===true;
    const parameter=(additionalFamilies||tableResults||receipt.analysisClass==='ROC_CURVE')
      &&(receipt.parameterRetained===true||receipt.parametersRetained===true)
      &&(Array.isArray(receipt.parameterPath)||Array.isArray(receipt.parameterChecks));
    if(!data&&!parameter)continue;
    if(receipt.analysisClass==='NONLINEAR_REGRESSION'&&!dir.name.startsWith('portfolio-confidence-bands'))continue;
    const sourceFile=receipt.source,referenceFile=path.join(directory,'project.prism');
    const sourceBytes=await fs.readFile(sourceFile),referenceBytes=await fs.readFile(referenceFile);
    const source=await Zip.loadAsync(sourceBytes,{checkCRC32:true}),reference=await Zip.loadAsync(referenceBytes,{checkCRC32:true});
    const old=await result(source,receipt.analysisId),expected=await result(reference,receipt.analysisId);
    const changed=differences(old,expected);
    if(!changed.length||(tableResults&&!changed.some(name=>name.includes('/cell/')))){skipped.push({id:receipt.id,reason:'No discriminatory numerical result change'});continue;}
    const member=data?receipt.expected.member:`analyses/${receipt.analysisId}/parameters.json`,marker=member.replace(/\.(csv|json)$/,'.dt');
    if(!source.file(marker)||!reference.file(marker)){skipped.push({id:receipt.id,reason:'Missing revision marker'});continue;}
    const markerBytes=await source.file(marker).async('nodebuffer');
    if(!/^[a-f\d]{32}$/i.test(markerBytes.toString('ascii'))){skipped.push({id:receipt.id,reason:'Unknown revision marker grammar'});continue;}
    const document=JSON.parse(await source.file('document.json').async('string'));
    chosen.push({id:receipt.id,analysisClass:receipt.analysisClass,analysisId:receipt.analysisId,sourceFile,referenceFile,
      sourceHash:hash(sourceBytes),referenceHash:hash(referenceBytes),sourceBytes,source,reference,old,expected,changed,
      member,marker,kind:data?'data':'parameters',graphCount:document.sheets?.graphs?.length||0});
    wanted.delete(receipt.analysisClass);
  }
  if(tableResults){
    let supplemental;
    try{supplemental=JSON.parse(await fs.readFile(path.join(ROOT,'decoding-production/native-table-oracles/input-pairs.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
    for(const pair of supplemental?.pairs||[]){
      if(!wanted.has(pair.analysisClass)||!pair.sourceUnchanged||!pair.editedMemberRetained)continue;
      const sourceBytes=await fs.readFile(pair.source),referenceBytes=await fs.readFile(pair.reference);
      const source=await Zip.loadAsync(sourceBytes),reference=await Zip.loadAsync(referenceBytes);
      const old=await result(source,pair.analysisId),expected=await result(reference,pair.analysisId),changed=differences(old,expected);
      if(!changed.some(name=>name.includes('/cell/'))){skipped.push({id:pair.id,reason:'No discriminatory table result change'});continue;}
      const member=pair.edit.member,marker=member.replace(/\.(csv|json)$/,'.dt');
      if(!source.file(marker)||!reference.file(marker)){skipped.push({id:pair.id,reason:'Missing table oracle revision marker'});continue;}
      chosen.push({id:pair.id,analysisClass:pair.analysisClass,analysisId:pair.analysisId,sourceFile:pair.source,referenceFile:pair.reference,
        sourceHash:hash(sourceBytes),referenceHash:hash(referenceBytes),sourceBytes,source,reference,old,expected,changed,
        member,marker,kind:pair.kind,graphCount:JSON.parse(await source.file('document.json').async('string')).sheets?.graphs?.length||0});
      wanted.delete(pair.analysisClass);
    }
  }
  return {chosen,skipped,uncovered:[...wanted]};
}
async function main(){
  await fs.mkdir(OUT,{recursive:true});const {chosen,skipped,uncovered}=await findInputs(),cases=[];
  for(const input of chosen){
    const originalMarker=await input.source.file(input.marker).async('nodebuffer');
    const variants=stateControls?[
      ['calculated-false',originalMarker,{dirty:true}],['results-removed',originalMarker,{remove:true}],
      ['uncalculated-no-results',originalMarker,{dirty:true,remove:true}],['forced-recalculation',originalMarker,{force:true}]
    ]:[['preserved',originalMarker],
      ['native-reference',await input.reference.file(input.marker).async('nodebuffer')],
      ['random-revision',Buffer.from(crypto.randomBytes(16).toString('hex'))]];
    const seen=new Map();
    for(const [strategy,marker,flags={}]of variants){
      const digest=hash(Buffer.concat([marker,Buffer.from(JSON.stringify(flags))])),prior=seen.get(digest);if(prior){prior.strategies.push(strategy);continue;}
      const zip=await Zip.loadAsync(input.sourceBytes);
      zip.file(input.member,await input.reference.file(input.member).async('uint8array'));zip.file(input.marker,marker);
      if(flags.dirty){const member=`analyses/${input.analysisId}/sheet.json`,sheet=JSON.parse(await zip.file(member).async('string'));sheet.isCalculated=false;zip.file(member,JSON.stringify(sheet));}
      if(flags.remove)zip.remove(`analyses/${input.analysisId}/results.json`);
      const name=input.analysisClass.toLowerCase()+'-'+strategy,file=path.join(OUT,name+'.prism');
      await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
      const item={name,file,strategies:[strategy],forceCalculation:flags.force===true,input};seen.set(digest,item);cases.push(item);
    }
  }
  await fs.writeFile(path.join(OUT,'prepared.json'),JSON.stringify({cases:cases.map(({input,...item})=>({...item,analysisClass:input.analysisClass,
    oracle:input.id,source:input.sourceFile,sourceHash:input.sourceHash,referenceHash:input.referenceHash,
    changedMember:input.member,marker:input.marker,numericalOracleDifferences:input.changed.length})),skipped,uncovered},null,2));
  if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({classes:chosen.map(input=>input.analysisClass),cases:cases.length,uncovered,output:OUT}));return;}
  const commands=[];
  for(const item of cases){
    commands.push('Open '+quote(item.file));if(item.forceCalculation)commands.push('RecalcAll');
    commands.push('Save '+quote(path.join(OUT,item.name+'-opened.prism')));
    if(item.input.graphCount)commands.push('GoTo G, 1');
    commands.push('Save '+quote(path.join(OUT,item.name+'-viewed.prism')),'Close');
  }
  if(!cases.length)throw Error('No discriminatory native oracle found');
  const native=await runNative(commands,'cache-invalidation',OUT),observations=[];
  for(const item of cases){
    const stages={};
    for(const stage of ['opened','viewed']){
      const zip=await Zip.loadAsync(await fs.readFile(path.join(OUT,item.name+'-'+stage+'.prism')),{checkCRC32:true}),actual=await result(zip,item.input.analysisId);
      const mismatches=differences(actual,item.input.expected),changed=differences(actual,item.input.old);
      const sheet=JSON.parse(await zip.file(`analyses/${item.input.analysisId}/sheet.json`).async('string'));
      stages[stage]={numericalFields:actual.size,matchesNativeRecalculation:actual.size>0&&mismatches.length===0,
        isCalculated:sheet.isCalculated,
        changedFromOldResults:changed.length,oracleMismatchCount:mismatches.length,oracleMismatchPaths:mismatches.slice(0,10),
        modifiedMemberRetained:Buffer.from(await zip.file(item.input.member).async('uint8array')).equals(Buffer.from(await item.input.reference.file(item.input.member).async('uint8array'))),
        markerAfterSave:zip.file(item.input.marker)?await zip.file(item.input.marker).async('string'):null};
    }
    observations.push({analysisClass:item.input.analysisClass,oracle:item.input.id,kind:item.input.kind,strategies:item.strategies,
      numericalOracleDifferences:item.input.changed.length,stages});
  }
  const originalsUnchanged=(await Promise.all(chosen.map(async input=>hash(await fs.readFile(input.sourceFile))===input.sourceHash
    &&hash(await fs.readFile(input.referenceFile))===input.referenceHash))).every(Boolean);
  const report={native,originalsUnchanged,observations,skipped,uncovered,oracleStorage:tableResults?'UUID-linked materialized analysis-view tables':'analysis results.json',
    scope:stateControls?'Cache-state experiments plus explicitly labeled forced-recalculation positive controls; no public write permission.':
      'Normal native Open/Save and graph visit, without RecalcAll. Offline numerical oracle only; no new public analysis-write permission.'};
  await fs.writeFile(path.join(OUT,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({originalsUnchanged,uncovered,cases:observations.map(item=>({analysisClass:item.analysisClass,kind:item.kind,strategies:item.strategies,
    openedMatches:item.stages.opened.matchesNativeRecalculation,viewedMatches:item.stages.viewed.matchesNativeRecalculation,
    memberRetained:item.stages.viewed.modifiedMemberRetained})),output:OUT}));
  if(!originalsUnchanged)process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={csvRows,resultTables,differences};
