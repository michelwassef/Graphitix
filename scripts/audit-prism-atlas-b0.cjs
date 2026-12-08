'use strict';
// B0 independent corpus audit. Source projects/PNGs remain entirely external;
// the written report contains only identifiers, values, verdicts and hashes.
// Usage: node scripts/audit-prism-atlas-b0.cjs --input /corpus --output /report.json [--baseline-root /previous/program]
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const args = process.argv.slice(2);
const option = key => { const index = args.indexOf(key); return index < 0 ? null : args[index+1]; };
const input = option('--input'), output = option('--output'), baselineRoot = option('--baseline-root');
const root = path.resolve(__dirname, '..');
const propertyKeys = ['graphFamily', 'graphType', 'plotCount', 'inputRefs', 'title',
  'xTitle', 'yTitle', 'xTickInterval', 'yTickInterval', 'xScale', 'yScale',
  'frame', 'grid', 'nativeObjectCount', 'independentPng',
  'nativePlotOccurrences', 'nativePlotObjectIds', 'sourceLineageStatus',
  'upstreamSourceTables', 'upstreamNativeAnalyses', 'verifiedNativePlots'];
function normalize(value) { return String(value || '').toLowerCase().replace(/^[*_]+/, '').replace(/\.png$/,'').replace(/[^a-z0-9]+/g,''); }
function familyStatus(nativeFamily, graphType, component, supported) {
  if (!supported) return 'not-importable';
  if (['box','bar','strip','violin'].includes(nativeFamily)) {
    return graphType === nativeFamily && component === 'box' ? 'native-family-aligned' : 'native-family-mismatch';
  }
  if (nativeFamily === 'series') return ['line','scatter'].includes(component) ? 'component-family-aligned' : 'native-family-mismatch';
  return 'native-family-undetermined';
}
async function walk(dir, base = dir) {
  const files=[];
  for(const entry of (await fs.readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    const filename=path.join(dir,entry.name);
    if (entry.isDirectory()) files.push(...await walk(filename, base));
    else if(entry.isFile()) files.push({filename,relative:path.relative(base,filename).replaceAll('\\','/')});
  }
  return files;
}
async function worker() {
  const sourceRoot = path.resolve(option('--worker-root'));
  const atlas = path.resolve(input);
  const files = await walk(atlas);
  const nativeProjects=files.filter(f=>f.relative.toLowerCase().endsWith('.prism'));
  const pzfxs=files.filter(f=>f.relative.toLowerCase().endsWith('.pzfx'));
  const pngs=files.filter(f=>f.relative.toLowerCase().endsWith('.png'));
  const JSZip=require(path.join(sourceRoot,'libs/jszip.min.js'));
  const {inspectFile}=require(path.join(sourceRoot,'scripts/prism-semantic-projection-fixtures.cjs'));
  require(path.join(sourceRoot,'js/shared/prismCodec.js'));
  const S=global.Shared;
  const projects=[];
  const graphRecords=[];
  const analyses=[];
  let errors=[];
  for (const file of nativeProjects) {
    const bytes=await fs.readFile(file.filename);
    const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
    const doc=JSON.parse(await zip.file('document.json').async('string'));
    const inspected=await inspectFile(file.filename);
    errors.push(...(inspected.errors||[]).map(x=>({project:file.relative,...x})));
    const views=inspected.result?.prismImportViews||[];
    projects.push({path:file.relative,sourceSha256:sha(bytes),graphsDeclared:(doc.sheets?.graphs||[]).length,
      viewsRepresented:views.length,
      viewsImported:views.filter(view => view.prismMeta?.supported !== false).length,
      viewsUnsupported:views.filter(view => view.prismMeta?.supported === false).length,
      nativeAnalysisCount:(doc.sheets?.analyses||[]).length,
      prismVersion:doc.modifiedBy?.version||null, platform:doc.modifiedBy?.platform||null});
    for(const uid of doc.sheets?.analyses||[]) {
      const member=zip.file(`analyses/${uid}/sheet.json`);
      if(!member) { errors.push({project:file.relative,code:'missing-native-analysis-sheet',uid});continue; }
      const json=JSON.parse(await member.async('string'));
      const params=zip.file(`analyses/${uid}/parameters.json`);
      analyses.push({project:file.relative,analysisUid:uid,analysisClass:json.analysisClass||null,
        title:json.title||null, parametersMemberPresent:!!params,
        // Preserve independent references as data, never as runtime results.
        savedResultsPresent:Boolean(json.currentResultSheet||json.isCalculated),
        graphitixImportMode:'parameters-only'});
    }
    for(const uid of doc.sheets?.graphs||[]) {
      const binaryName=`graphs/${uid}/data.bin`;
      const member=zip.file(binaryName);
      if(!member) {errors.push({project:file.relative,code:'missing-native-binary',uid});continue;}
      const binary=await member.async('uint8array');
      const outer=S.prismBinary.parseOuter(binary);
      if(!outer) {errors.push({project:file.relative,code:'invalid-native-binary',uid});continue;}
      const native=S.prismBinary.extractGraphFamilyEvidence(outer);
      const view=views.find(item=>item.graphId===uid);
      const nativeInventory=(inspected.result?.prismNativeGraphInventory||[])
        .find(item=>item.graphId===uid);
      const texts=['title','xLabel','yLabel'].map(key=>S.prismCodec.readTextBaseline(binary,`/payload/config/${key}`));
      const component=view?.prismMeta?.component||null;
      const axisReader=axis=>S.prismCodec.readAxisNumericBaseline(binary,`/payload/config/axis/tickInterval/${axis}`,{component:component||'box'});
      const xInterval=axisReader('x'),yInterval=axisReader('y');
      const frame=S.prismCodec.readAxisNumericBaseline(binary,'/payload/config/showFrame',{component:component||'box'});
      const grid=S.prismCodec.readAxisNumericBaseline(binary,'/payload/config/showGrid',{component:component||'box'});
      const axes=S.prismBinary.extractAxisScales(outer)||{};
      const graphSheet=JSON.parse(await zip.file(`graphs/${uid}/sheet.json`).async('string'));
      const pngChoices=pngs.filter(p=>path.dirname(p.relative)===path.dirname(file.relative));
      const title=texts[0].found?texts[0].value:'';
      const pngMatches=pngChoices.filter(p=>normalize(path.basename(p.relative,'.png'))===normalize(title));
      // An unambiguous title/PNG match is an ORACLE LINK only, not a visual match assertion.
      const oracle=pngMatches.length===1?pngMatches[0]:null;
      const status=familyStatus(native.family,view?.prismMeta?.graphType||'',component,view?.prismMeta?.supported===true);
      const r={project:file.relative, graphUid:uid,binarySha256:sha(binary),title,
        graphType:view?.prismMeta?.graphType||null,component,tableType:view?.prismMeta?.tableType||null,
        family:native.family||'unknown',familyConfidence:native.confidence||null,
        familyStatus:status,graphTypeSource:view?.prismMeta?.graphTypeSource||null,
        graphIndex:graphRecords.length,sourceTableOwners:view?.sourceTableOwners||[],
        nativePlotCount:native.evidence?.plotCount??null,
        plotRefs:graphSheet.inputDataSets?.length??null,
        graphViewFound:Boolean(view && view.prismMeta?.supported !== false),
        graphViewRepresented:Boolean(view), nativeProfile:projects.at(-1).prismVersion,
        nativeLineageStatus:nativeInventory?.sourceStatus||null,
        upstreamNativeAnalyses:nativeInventory?.analysisUids||[],
        props:{graphFamily:native.family||null,graphType:view?.prismMeta?.graphType||null,
          plotCount:native.evidence?.plotCount??null,inputRefs:graphSheet.inputDataSets?.length??null,
          title,xTitle:texts[1].found?texts[1].value:null,yTitle:texts[2].found?texts[2].value:null,
          xTickInterval:xInterval.found?xInterval.value:null,
          yTickInterval:yInterval.found?yInterval.value:null,
          xScale:axes.x?.type||null,yScale:axes.primaryY?.type||null,
          frame:frame.found?frame.value:null,grid:grid.found?grid.value:null,
          nativeObjectCount:S.prismBinary.extractGraphObjectTree?.(outer)?.objects?.length??null,
          independentPng:oracle?.relative||null,
          nativePlotOccurrences:nativeInventory?.plotCount??null,
          nativePlotObjectIds:nativeInventory?.plotIds||null,
          sourceLineageStatus:nativeInventory?.sourceStatus||null,
          upstreamSourceTables:nativeInventory?.sourceTableOwners||null,
          upstreamNativeAnalyses:nativeInventory?.analysisUids||null,
          verifiedNativePlots:nativeInventory?.plots?.filter(plot=>plot.status==='native-id-verified').length??null},
        oracleStatus:oracle?'linked-by-unambiguous-title':'not-linked',
        oracleSha256:oracle?sha(await fs.readFile(oracle.filename)):null,
        externalReferenceVerifiedVisually:false};
      graphRecords.push(r);
    }
  }
  const report={schemaVersion:1, evidenceLevel:'E1-native-and-production-import; E3/E5-not-run',
    corpus:{projects:nativeProjects.length,pzfx:pzfxs.length,png:pngs.length,
      nativeGraphBinaries:graphRecords.length,analysisSheets:analyses.length},
    projects,graphRecords,analyses,errors};
  await fs.writeFile(output,JSON.stringify(report,null,2)+'\n');
}
async function main() {
  if(!input||!output)throw new Error('Usage: node scripts/audit-prism-atlas-b0.cjs --input ATLAS --output REPORT.json [--baseline-root ROOT]');
  if(option('--worker-root'))return worker();
  const after=path.resolve(output), before=after.replace(/\.json$/i,'.before.json');
  const run=(sourceRoot,dest)=>execFileSync(process.execPath,[__filename,'--worker-root',sourceRoot,'--input',input,'--output',dest],{stdio:'inherit',maxBuffer:16*1024*1024});
  run(root,after);
  if(baselineRoot)run(path.resolve(baselineRoot),before);
  const current=JSON.parse(await fs.readFile(after,'utf8'));
  const original=baselineRoot?JSON.parse(await fs.readFile(before,'utf8')):null;
  const index=original&&new Map(original.graphRecords.map(r=>[`${r.project}:${r.graphUid}`,r]));
  const changes=[];
  const rows=[];
  for (const graph of current.graphRecords) {
    const beforeGraph=index?.get(`${graph.project}:${graph.graphUid}`);
    for(const property of propertyKeys) {
      const nativeValue=graph.props[property];
      const previous=beforeGraph?.props[property]??null;
      const status=property==='graphType'?graph.familyStatus:
        ['nativePlotOccurrences','nativePlotObjectIds','sourceLineageStatus',
          'upstreamSourceTables','upstreamNativeAnalyses','verifiedNativePlots'].includes(property)
          ? (nativeValue==null?'source-lineage-not-modeled':'native-uuid-source-evidence-not-rendered'):
        property==='independentPng'?(nativeValue?'oracle-linked-not-pixel-compared':'oracle-unlinked'):
        nativeValue==null?'not-decoded':'native-decoded-no-render-oracle';
      rows.push({project:graph.project,graphUid:graph.graphUid,title:graph.title,
        sourceSha256:current.projects.find(x=>x.path===graph.project)?.sourceSha256,
        graphBinarySha256:graph.binarySha256,property,baseline:previous,after:nativeValue,status,
        independentlyPrismExportedPng:graph.props.independentPng,
        pngPixelCompared:false,verdict:previous!=null&&JSON.stringify(previous)!==JSON.stringify(nativeValue)?'CHANGED':'UNCHANGED_OR_NOT_COMPARED'});
    }
    if(beforeGraph&&(beforeGraph.family!==graph.family||beforeGraph.graphType!==graph.graphType)) {
      changes.push({project:graph.project,graphUid:graph.graphUid,title:graph.title,
        beforeNativeFamily:beforeGraph.family,afterNativeFamily:graph.family,
        beforeGraphType:beforeGraph.graphType,afterGraphType:graph.graphType,
        beforeFamilyStatus:beforeGraph.familyStatus,afterFamilyStatus:graph.familyStatus});
    }
  }
  const statusCounts=records=>records.reduce((out,r)=>(out[r.familyStatus]=(out[r.familyStatus]||0)+1,out),{});
  const summary={...current.corpus, propertyRows:rows.length,
    afterFamilyStatuses:statusCounts(current.graphRecords),beforeFamilyStatuses:original?statusCounts(original.graphRecords):null,
    graphClassificationChanges:changes,
    linkedPngs:current.graphRecords.filter(r=>r.props.independentPng).length,
    unlinkedGraphs:current.graphRecords.filter(r=>!r.props.independentPng).length,
    importGraphViewGaps:current.projects.filter(r=>r.viewsImported!==r.graphsDeclared),
    explicitUnsupportedViews:current.projects.reduce((sum,r)=>sum+r.viewsUnsupported,0),
    nativeGraphInventoryCoverage:current.projects.every(r=>r.viewsRepresented===r.graphsDeclared),
    nativePlotSourceBindings:current.graphRecords.reduce((sum,r)=>sum+(r.props.verifiedNativePlots||0),0),
    externalSvgOracleCount:0,independentPixelMatchesVerified:0,prismNativeWritebackCertified:0,
    statsRecomputedAgainstPrismOracle:0};
  current.summary=summary;
  current.propertyMatrix=rows;
  await fs.writeFile(after,JSON.stringify(current,null,2)+'\n');
  const csv=after.replace(/\.json$/i,'.csv');
  const keys=['project','graphUid','title','property','baseline','after','status','verdict','independentlyPrismExportedPng','pngPixelCompared','sourceSha256','graphBinarySha256'];
  const quote=value=>'"'+String(value==null?'':typeof value==='object'?JSON.stringify(value):value).replaceAll('"','""')+'"';
  await fs.writeFile(csv,[keys.join(','),...rows.map(row=>keys.map(k=>quote(row[k])).join(','))].join('\n')+'\n');
  console.log(JSON.stringify(summary,null,2));
}
main().catch(error=>{console.error(error.stack||error);process.exitCode=1});
