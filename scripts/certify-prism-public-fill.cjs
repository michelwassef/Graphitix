'use strict';

// Certify a candidate exported by the real Graphitix UI preflight.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const binary=require('../js/shared/prismBinary.js');
globalThis.Shared=globalThis.Shared||{};
globalThis.Shared.prismBinary=binary;
require('../js/shared/prismCapabilities.js');
globalThis.pako=require('../libs/pako.min.js');
const codec=require('../js/shared/prismCodec.js');
const {read}=require('./probe-prism-fill-patterns.cjs');
const {runNative}=require('./certify-prism-native.cjs');
const {quote,dataUnchanged}=require('./probe-prism-native-precedence.cjs');
const {pixels}=require('./verify-prism-parameter-probes.cjs');

const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function requireCondition(condition,message){if(!condition)throw new Error(message);}
async function inspectStyles(raw){
  const result=await binary.inspect(raw,bytes=>globalThis.pako.inflate(bytes));
  requireCondition(Array.isArray(result?.seriesStyles),'Native graph style inspection is unavailable.');
  return result.seriesStyles;
}
function styleFor(styles,plotObjectId){
  const matches=styles.filter(style=>Number(style.plotObjectId)===Number(plotObjectId));
  requireCondition(matches.length===1,`Native plot ${plotObjectId} is missing or ambiguous.`);
  return matches[0];
}
function colorIs(style,color,alpha){
  const rgba=style?.patternColor?.rgba;
  return Array.isArray(rgba)&&rgba.length===4&&rgba[0]===color[0]&&rgba[1]===color[1]
    &&rgba[2]===color[2]&&rgba[3]===alpha;
}
function fillIs(style,rgba){
  return Array.isArray(style?.fillColor?.rgba)&&style.fillColor.rgba.length===4
    &&style.fillColor.rgba.every((value,index)=>value===rgba[index]);
}
async function readManifest(file){
  const manifest=JSON.parse(await fs.readFile(file,'utf8'));
  requireCondition(manifest.schemaVersion===1,'Unsupported public pattern certification manifest.');
  requireCondition(manifest.component==='box'&&['bar','box'].includes(manifest.graphType),
    'The public native certification profile must be a supported Box bar or box graph.');
  requireCondition(manifest.sourceFormat==='prism'&&String(manifest.tableType).toLowerCase()==='column',
    'This certifier covers the ordinary native Column `.prism` preflight branch only.');
  requireCondition(Number.isInteger(manifest.targetPlotId), 'Manifest target plot identity is invalid.');
  manifest.editScope=manifest.editScope||'plot';
  manifest.caseId=String(manifest.caseId||manifest.graphType);
  manifest.affectedPlotIds=Array.isArray(manifest.affectedPlotIds)&&manifest.affectedPlotIds.length
    ?manifest.affectedPlotIds:[manifest.targetPlotId];
  requireCondition(['plot','global'].includes(manifest.editScope),'Manifest edit scope is invalid.');
  requireCondition(manifest.affectedPlotIds.every(Number.isInteger)
    &&new Set(manifest.affectedPlotIds).size===manifest.affectedPlotIds.length,
    'Affected native plot identities are invalid or duplicated.');
  requireCondition(Number.isInteger(manifest.expectedPatternCode)&&manifest.expectedPatternCode>=1&&manifest.expectedPatternCode<=19,
    'Manifest requested pattern is invalid.');
  if(manifest.editScope!=='global')requireCondition(Array.isArray(manifest.expectedBackgroundRgba)
    &&manifest.expectedBackgroundRgba.length===4,'Manifest translucent background is missing.');
  const sourceFile=path.resolve(path.dirname(file),manifest.sourceFile);
  const candidateFile=path.resolve(path.dirname(file),manifest.candidateFile);
  const sourceBytes=await fs.readFile(sourceFile),candidateBytes=await fs.readFile(candidateFile);
  requireCondition(hash(sourceBytes)===manifest.sourceHash,'Retained source bytes no longer match the UI preflight receipt.');
  requireCondition(hash(candidateBytes)===manifest.candidateHash,'Candidate bytes no longer match the UI preflight receipt.');
  return {...manifest,manifestFile:file,sourceFile,candidateFile,sourceBytes,candidateBytes};
}
async function certify(item,output){
  const source=await read(item.sourceFile),candidate=await read(item.candidateFile);
  requireCondition(source.graphId===item.graphId&&candidate.graphId===item.graphId,
    'Candidate graph identity differs from the retained source binding.');
  requireCondition(binary.extractColumnGraphType(source.outer)===item.graphType
    &&binary.extractColumnGraphType(candidate.outer)===item.graphType,
    'Native source and public candidate graph family do not match the declared Bar/Box profile.');
  requireCondition(item.bindingSourceId===item.sourceId&&item.bindingDatasetIds.length>0,
    'Retained Prism source binding identity is incomplete.');
  const ownerPlan=item.planOwners.filter(owner=>owner.tabId===item.ownerTabId&&owner.graphId===item.graphId);
  requireCondition(ownerPlan.length===1&&item.bindingDatasetIds.every(id=>ownerPlan[0].datasetIds.includes(String(id))),
    'Candidate plan owner does not match the source-bound dataset identity.');
  requireCondition(Array.isArray(item.bindingGraphDatasetIds)&&item.bindingGraphDatasetIds.length>0,
    'Retained binding has no native graph dataset order.');
  const viewDatasetIds=(item.bindingViewDatasetIds.length?item.bindingViewDatasetIds:item.bindingDatasetIds).map(String);
  const sourceDocument=JSON.parse(await source.zip.file('document.json').async('string'));
  const candidateDocument=JSON.parse(await candidate.zip.file('document.json').async('string'));
  requireCondition(JSON.stringify(sourceDocument.sheets.graphs)===JSON.stringify(candidateDocument.sheets.graphs),
    'Candidate changed the native graph set or ordering.');
  const graphNumber=sourceDocument.sheets.graphs.indexOf(item.graphId)+1;
  requireCondition(graphNumber>0,'Bound graph is absent from the retained source archive.');
  const sourceStyles=await inspectStyles(source.raw),candidateStyles=await inspectStyles(candidate.raw);
  const sourceTarget=styleFor(sourceStyles,item.targetPlotId),candidateTarget=styleFor(candidateStyles,item.targetPlotId);
  const affected=new Set(item.affectedPlotIds.map(String));
  const expectedInk=item.expectedPatternColor.match(/^#([0-9a-f]{6})$/i);
  requireCondition(expectedInk,'Expected pattern ink must be an opaque CSS hex color.');
  const inkRgb=expectedInk[1].match(/../g).map(value=>parseInt(value,16));
  for(const plotId of item.affectedPlotIds){
    const sourceStyle=styleFor(sourceStyles,plotId),candidateStyle=styleFor(candidateStyles,plotId);
    const presentation=item.presentation.filter(record=>String(record.plotObjectId)===String(plotId));
    requireCondition(presentation.length===1,'An affected native plot has no unique retained source occurrence.');
    const occurrence=presentation[0];
    const presentationSource=String(occurrence.sourceId??occurrence.dataSetId??'');
    const nativeIndex=candidateStyle.dataSetIndex;
    const repeated=(item.bindingGraphDatasetIds||[]).map(String).filter(id=>id===presentationSource).length>1;
    requireCondition(presentationSource&&item.bindingDatasetIds.map(String).includes(presentationSource)
      &&String(item.bindingGraphDatasetIds[nativeIndex]??'')===presentationSource,
      `Plot ${plotId} does not join to its retained native source dataset.`);
    if(repeated){
      requireCondition(Number(occurrence.index)===nativeIndex,
        `Repeated source plot ${plotId} has no exact native occurrence index.`);
    }else{
      requireCondition(viewDatasetIds[occurrence.index]===presentationSource
        &&item.bindingSeriesIndices[occurrence.index]===nativeIndex,
        `Plot ${plotId} owner order does not map to its native graph occurrence.`);
    }
    if(item.editScope==='plot'&&String(plotId)===String(item.targetPlotId)){
      requireCondition(sourceStyle.fillPattern?.nativeCode===item.baselinePatternCode,
        'The retained source does not contain the declared native baseline preset.');
    }
    requireCondition(candidateStyle.fillPattern?.nativeCode===item.expectedPatternCode
      &&candidateStyle.fillPattern?.legacyCode===Math.min(item.expectedPatternCode,16)
      &&colorIs(candidateStyle,inkRgb,255),
      `The public candidate did not update native plot ${plotId} preset and ink.`);
    if(item.editScope==='global'){
      requireCondition(JSON.stringify(candidateStyle.fillColor)===JSON.stringify(sourceStyle.fillColor),
        `The global edit changed native plot ${plotId} background.`);
    }
  }
  if(item.expectedBackgroundRgba){
    requireCondition(fillIs(sourceTarget,item.expectedBackgroundRgba)
      &&fillIs(candidateTarget,item.expectedBackgroundRgba),
      'The translucent native plot background changed during the pattern edit.');
  }
  for(const unrelated of sourceStyles.filter(style=>!affected.has(String(style.plotObjectId)))){
    const retained=styleFor(candidateStyles,unrelated.plotObjectId);
    requireCondition(JSON.stringify(retained.fillPattern)===JSON.stringify(unrelated.fillPattern)
      &&JSON.stringify(retained.patternColor)===JSON.stringify(unrelated.patternColor)
      &&JSON.stringify(retained.fillColor)===JSON.stringify(unrelated.fillColor),
      `The candidate changed unrelated plot ${unrelated.plotObjectId}.`);
  }

  const targetChanges=item.changes.filter(change=>change.tabId===item.ownerTabId&&change.graphId===item.graphId);
  requireCondition(targetChanges.length===1,'The candidate plan does not bind exactly one change to the imported owner and graph.');
  const requested=targetChanges.flatMap(change=>change.requested||[]);
  for(const plotId of item.affectedPlotIds){
    const patternPath=`/payload/config/plotStyles/plot:${plotId}/traceShapeStyle/fillPattern`;
    const inkPath=`/payload/config/plotStyles/plot:${plotId}/traceShapeStyle/fillPatternColor`;
    requireCondition(requested.some(edit=>edit.path===patternPath&&edit.value===`prism-${String(item.expectedPatternCode).padStart(2,'0')}`),
      `Preflight plan lacks the source-bound preset request for plot ${plotId}.`);
    requireCondition(requested.some(edit=>edit.path===inkPath&&String(edit.value).toLowerCase()===item.expectedPatternColor.toLowerCase()),
      `Preflight plan lacks the source-bound ink request for plot ${plotId}.`);
  }
  requireCondition(!requested.some(edit=>/\/colors\/0$/.test(edit.path)),
    'Preflight plan unexpectedly changed the independent plot background.');

  // Compare the public candidate graph against independently applied native
  // field primitives. This is a checker reference, never the certified input.
  const expectedGraphType=item.graphType;
  const codecOptions={component:'box',graphType:expectedGraphType,tableFormat:'column',
    graphDatasetIds:item.bindingGraphDatasetIds.map(String),sourceDatasetIds:viewDatasetIds,
    seriesIndices:item.bindingSeriesIndices,plotStyles:item.plotStyles,plotOccurrences:item.presentation};
  let expectedRaw=new Uint8Array(source.raw);
  for(const plotId of item.affectedPlotIds){
    expectedRaw=codec.patchSeriesFillPattern(expectedRaw,plotId,item.expectedPatternCode).after;
    const patternPath=`/payload/config/plotStyles/plot:${plotId}/traceShapeStyle/fillPattern`;
    const inkPath=`/payload/config/plotStyles/plot:${plotId}/traceShapeStyle/fillPatternColor`;
    const patternBaseline=codec.readGraphStyleBaseline(expectedRaw,patternPath,codecOptions);
    const inkBaseline=codec.readGraphStyleBaseline(expectedRaw,inkPath,codecOptions);
    requireCondition(patternBaseline.found&&inkBaseline.found,
      `Native per-plot baselines for ${plotId} are unavailable to the independent checker.`);
    expectedRaw=codec.patchGraphStyleFields(expectedRaw,[
      {path:patternPath,baseline:patternBaseline.value,value:`prism-${String(item.expectedPatternCode).padStart(2,'0')}`},
      {path:inkPath,baseline:inkBaseline.value,value:item.expectedPatternColor}
    ],codecOptions).after;
  }
  requireCondition(Buffer.from(expectedRaw).equals(Buffer.from(candidate.raw)),
    'Public preflight candidate graph differs from the independently checked preset and ink writes.');

  const sourceMembers=Object.keys(source.zip.files).filter(name=>!source.zip.files[name].dir).sort();
  const candidateMembers=Object.keys(candidate.zip.files).filter(name=>!candidate.zip.files[name].dir).sort();
  requireCondition(JSON.stringify(sourceMembers)===JSON.stringify(candidateMembers),
    'Candidate changed the retained project member set.');
  for(const name of sourceMembers){
    if(name===source.member)continue;
    const [before,after]=await Promise.all([source.zip.file(name).async('uint8array'),candidate.zip.file(name).async('uint8array')]);
    requireCondition(Buffer.from(before).equals(Buffer.from(after)),`Candidate changed an unrelated source member: ${name}.`);
  }
  requireCondition(await dataUnchanged(source.zip,candidate.zip),'Candidate changed raw external Prism data members.');

  const prefix=path.join(output,`${Date.now()}-${item.caseId}`);
  const sourcePng=`${prefix}-source.png`,openedPng=`${prefix}-candidate.png`;
  const reopenedPng=`${prefix}-reopened.png`,openedPdf=`${prefix}-candidate.pdf`,reopenedPdf=`${prefix}-reopened.pdf`;
  const savedFile=`${prefix}-native-resaved.prism`;
  const commands=[
    `Open ${quote(item.sourceFile)}`,`GoTo G, ${graphNumber}`,`ExportPNG ${quote(sourcePng)} 300`,'Close',
    `Open ${quote(item.candidateFile)}`,`GoTo G, ${graphNumber}`,`ExportPNG ${quote(openedPng)} 300`,
    `ExportPDF ${quote(openedPdf)}`,`Save ${quote(savedFile)}`,'Close',
    `Open ${quote(savedFile)}`,`GoTo G, ${graphNumber}`,`ExportPNG ${quote(reopenedPng)} 300`,
    `ExportPDF ${quote(reopenedPdf)}`,'Close'
  ];
  const native=await runNative(commands,`public-fill-${item.caseId}`,output);
  const saved=await read(savedFile),savedStyles=await inspectStyles(saved.raw);
  for(const plotId of item.affectedPlotIds){
    const reopenedStyle=styleFor(savedStyles,plotId);
    requireCondition(reopenedStyle.fillPattern?.nativeCode===item.expectedPatternCode
      &&reopenedStyle.fillPattern?.legacyCode===Math.min(item.expectedPatternCode,16)
      &&colorIs(reopenedStyle,inkRgb,255),
      `Prism Save As/reopen did not retain plot ${plotId} preset and ink.`);
    if(item.editScope==='global'){
      requireCondition(JSON.stringify(reopenedStyle.fillColor)===JSON.stringify(styleFor(sourceStyles,plotId).fillColor),
        `Prism Save As/reopen changed global target background ${plotId}.`);
    }
  }
  if(item.expectedBackgroundRgba){
    const savedTarget=styleFor(savedStyles,item.targetPlotId);
    requireCondition(fillIs(savedTarget,item.expectedBackgroundRgba),
      'Prism Save As/reopen did not retain the translucent native background.');
  }
  for(const unrelated of sourceStyles.filter(style=>!affected.has(String(style.plotObjectId)))){
    const retained=styleFor(savedStyles,unrelated.plotObjectId);
    requireCondition(JSON.stringify(retained.fillPattern)===JSON.stringify(unrelated.fillPattern)
      &&JSON.stringify(retained.patternColor)===JSON.stringify(unrelated.patternColor)
      &&JSON.stringify(retained.fillColor)===JSON.stringify(unrelated.fillColor),
      `Prism Save As/reopen changed unrelated plot ${unrelated.plotObjectId}.`);
  }
  requireCondition(await dataUnchanged(source.zip,saved.zip),'Prism Save As/reopen changed raw source data members.');
  requireCondition(await dataUnchanged(candidate.zip,saved.zip),'Prism Save As/reopen changed candidate raw data members.');
  requireCondition(hash(await fs.readFile(item.sourceFile))===item.sourceHash,
    'Native certification modified the retained original source file.');
  requireCondition(hash(await fs.readFile(item.candidateFile))===item.candidateHash,
    'Native certification modified the real UI preflight candidate.');
  const imagePixels=await pixels([sourcePng,openedPng,reopenedPng]);
  const sourceImage=imagePixels[sourcePng],openedImage=imagePixels[openedPng],reopenedImage=imagePixels[reopenedPng];
  requireCondition(openedImage.pixelHash!==sourceImage.pixelHash,
    'Prism did not visibly change the requested pattern/ink from the retained source.');
  requireCondition(openedImage.pixelHash===reopenedImage.pixelHash
    &&JSON.stringify(openedImage.size)===JSON.stringify(reopenedImage.size),
    'Native Prism rendering changed after Save As, close, and reopen.');
  requireCondition((await fs.stat(openedPdf)).size>0&&(await fs.stat(reopenedPdf)).size>0,
    'Native vector PDF export was empty.');
  return {caseId:item.caseId,editScope:item.editScope,component:item.component,graphType:item.graphType,
    sourceId:item.sourceId,graphId:item.graphId,affectedPlotIds:item.affectedPlotIds,
    targetPlotId:item.targetPlotId,siblingPlotId:item.siblingPlotId,requestedPreset:item.expectedPatternCode,
    requestedInk:item.expectedPatternColor,background:item.expectedBackgroundRgba,
    sourceHash:item.sourceHash,candidateHash:item.candidateHash,native,images:{sourcePng,openedPng,reopenedPng,openedPdf,reopenedPdf},
    pixels:{source:sourceImage,candidate:openedImage,reopened:reopenedImage},
    candidateGraphMatchesIndependentFieldWrites:true,unrelatedMembersPreserved:true,
    dataUnchanged:true,sourceUnchanged:true,candidateUnchanged:true,saveReopenStylesPreserved:true};
}
async function main(){
  const input=process.argv.indexOf('--manifest');
  const outputFlag=process.argv.indexOf('--output');
  const target=input>=0?process.argv[input+1]:process.argv[2];
  if(!target)throw new Error('Pass --manifest <UI-candidate manifest> or a manifest directory.');
  const targetPath=path.resolve(target);
  const stat=await fs.stat(targetPath);
  const manifests=stat.isDirectory()
    ?(await fs.readdir(targetPath)).filter(name=>/-manifest\.json$/.test(name)).map(name=>path.join(targetPath,name))
    :[targetPath];
  if(!manifests.length)throw new Error('No public fill-pattern candidate manifests were found.');
  const output=outputFlag>=0?path.resolve(process.argv[outputFlag+1]):path.dirname(manifests[0]);
  await fs.mkdir(output,{recursive:true});
  const results=[];
  for(const manifestFile of manifests)results.push(await certify(await readManifest(manifestFile),output));
  const report={schemaVersion:1,passed:true,scope:'Native public Graphitix UI candidates for the tested Prism Box bar/box source profiles only.',cases:results};
  for(const item of results){
    await fs.writeFile(path.join(output,`public-fill-certification-${item.caseId}.json`),
      JSON.stringify({...report,cases:[item]},null,2));
  }
  await fs.writeFile(path.join(output,'public-fill-certification.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({passed:true,cases:results.map(({graphType,requestedPreset,requestedInk})=>({graphType,requestedPreset,requestedInk})),output}));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
