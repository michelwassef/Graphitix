'use strict';
// External, native-authored references for analyses whose numerical output is
// materialized in linked tables rather than results.json. No runtime imports.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const Zip=require('../libs/jszip.min.js'),{runNative}=require('./certify-prism-native.cjs');
const {quote}=require('./probe-prism-native-precedence.cjs');
const {csvRows,resultTables,differences}=require('./probe-prism-cache-invalidation.cjs');
const ROOT=process.env.PRISM_ATLAS_ROOT||'C:/Users/Michel/Documents/Prism-compatibility-atlas-20261113';
const OUT=path.join(ROOT,'decoding-production/native-table-oracles');
const wanted=new Set(['FREQUENCY_DISTRIBUTION','PLOT_FUNCTION','NORMALIZE','ROW_STATISTICS','REMOVE_BASELINE','TRANSPOSE','FIT_SPLINE_LOWESS']);
const classesFlag=process.argv.indexOf('--classes');
if(classesFlag>=0){const selected=String(process.argv[classesFlag+1]||'').split(',');if(selected.some(name=>!wanted.has(name)))throw Error('Unknown table class');for(const name of wanted)if(!selected.includes(name))wanted.delete(name);}
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const uid=ref=>typeof ref==='string'?ref:ref?.uid;
const json=async(zip,name)=>{const entry=zip.file(name);return entry?JSON.parse(await entry.async('string')):null;};
async function rawAncestor(zip,analysis){
  const producers=new Map();
  for(const name of Object.keys(zip.files).filter(name=>/^analyses\/[^/]+\/sheet.json$/.test(name))){
    const owner=await json(zip,name);
    for(const ref of owner.resultSheets||[]){
      const view=await json(zip,name.replace('sheet.json',`result_sheets/${uid(ref)}.json`));
      if(view?.dataSheet){if(producers.has(view.dataSheet)&&producers.get(view.dataSheet).uid!==owner.uid)throw Error('Ambiguous native result owner');producers.set(view.dataSheet,owner);}
    }
  }
  const queue=(analysis.inputSheets||[]).map(uid),visited=new Set();
  while(queue.length){
    const id=queue.shift();if(!id||visited.has(id))continue;visited.add(id);
    const owner=producers.get(id);
    if(owner){queue.push(...(owner.inputSheets||[]).map(uid));continue;}
    const sheet=await json(zip,`data/sheets/${id}/sheet.json`);
    if(!sheet?.table?.uid||(sheet.flags||[]).includes('ANALYSIS_VIEW'))continue;
    const member=`data/tables/${sheet.table.uid}/data.csv`,file=zip.file(member);if(!file)continue;
    const rows=csvRows(await file.async('string'));
    // This native XY transpose maps X values to labels, so choose its Y
    // observation column for a discriminatory numerical-output intervention.
    const firstColumn=analysis.analysisClass==='TRANSPOSE'&&sheet.table.format==='xy'?1:0;
    for(let r=0;r<rows.length;r++)for(let c=firstColumn;c<rows[r].length;c++){
      const value=rows[r][c].trim();
      if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))continue;
      const before=Number(value);if(!Number.isFinite(before)||Math.abs(before)>1e100)continue;
      const after=before+Math.max(Math.abs(before)*0.17,0.413);
      if(!Number.isFinite(after)||after===before)continue;
      rows[r][c]=String(after);
      const csv=rows.map(row=>row.map(cell=>/[",\r\n]/.test(cell)?'"'+cell.replaceAll('"','""')+'"':cell).join(',')).join('\n')+'\n';
      return {member,csv,sheetId:id,row:r,column:c,before,after};
    }
  }
  throw Error('No independent numerical ancestor found');
}
async function main(){
  await fs.mkdir(OUT,{recursive:true});const pairs=[],commands=[];
  const previous=classesFlag>=0?JSON.parse(await fs.readFile(path.join(OUT,'input-pairs.json'),'utf8')):null;
  for(const seed of (await fs.readdir(path.join(ROOT,'seeds'))).sort()){
    const source=path.join(ROOT,'seeds',seed,'baseline.prism');let bytes;
    try{bytes=await fs.readFile(source);}catch(error){if(['ENOENT','ENOTDIR'].includes(error.code))continue;throw error;}
    const original=await Zip.loadAsync(bytes,{checkCRC32:true});
    for(const name of Object.keys(original.files).filter(name=>/^analyses\/[^/]+\/sheet.json$/.test(name))){
      const analysis=await json(original,name);if(!wanted.has(analysis.analysisClass))continue;
      const zip=await Zip.loadAsync(bytes),stem=analysis.analysisClass.toLowerCase(),candidate=path.join(OUT,stem+'-candidate.prism'),reference=path.join(OUT,stem+'-reference.prism');
      let edit,kind;
      if(analysis.analysisClass==='PLOT_FUNCTION'){
        const member=name.replace('sheet.json','parameters.json'),params=await json(zip,member);
        const before=params.content.calc.xValues.max;
        const after=params.content.calc.xValues.min+(before-params.content.calc.xValues.min)*0.8;
        params.content.calc.xValues.max=after;zip.file(member,JSON.stringify(params));
        edit={member,path:['content','calc','xValues','max'],before,after};kind='parameters';
      }else{edit=await rawAncestor(zip,analysis);zip.file(edit.member,edit.csv);delete edit.csv;kind='data';}
      await fs.writeFile(candidate,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
      pairs.push({id:'table-oracle-'+stem,analysisClass:analysis.analysisClass,analysisId:analysis.uid,source,sourceHash:hash(bytes),reference,candidate,kind,edit});
      commands.push('Open '+quote(candidate),'RecalcAll','Save '+quote(reference),'Close');wanted.delete(analysis.analysisClass);
    }
  }
  const native=await runNative(commands,'table-oracles',OUT);
  for(const pair of pairs){
    const source=await Zip.loadAsync(await fs.readFile(pair.source)),reference=await Zip.loadAsync(await fs.readFile(pair.reference));
    const actual=await resultTables(reference,pair.analysisId),old=await resultTables(source,pair.analysisId);
    pair.numericalDifferences=differences(old,actual).length;
    pair.referenceNumericalFields=actual.size;pair.sourceUnchanged=hash(await fs.readFile(pair.source))===pair.sourceHash;
    const candidate=await Zip.loadAsync(await fs.readFile(pair.candidate));
    pair.editedMemberRetained=pair.kind==='parameters'
      ?isDeepStrictEqual(await json(reference,pair.edit.member),await json(candidate,pair.edit.member))
      :Buffer.from(await reference.file(pair.edit.member).async('uint8array')).equals(Buffer.from(await candidate.file(pair.edit.member).async('uint8array')));
    pair.retentionComparison=pair.kind==='parameters'?'JSON values, independent of native whitespace/number formatting':'exact CSV bytes';
  }
  if(previous)for(const pair of previous.pairs||[])if(!pairs.some(item=>item.analysisClass===pair.analysisClass))pairs.push(pair);
  await fs.writeFile(path.join(OUT,'input-pairs.json'),JSON.stringify({native,pairs,uncovered:[...wanted]},null,2));
  console.log(JSON.stringify({pairs: pairs.map(({analysisClass,numericalDifferences,referenceNumericalFields,sourceUnchanged,editedMemberRetained})=>({analysisClass,numericalDifferences,referenceNumericalFields,sourceUnchanged,editedMemberRetained})),uncovered:[...wanted],output:OUT}));
  if(pairs.some(pair=>!pair.sourceUnchanged||!pair.numericalDifferences||!pair.editedMemberRetained)||wanted.size)process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={rawAncestor};
