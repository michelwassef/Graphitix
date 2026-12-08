'use strict';

// Production import + document checkpoint + complete native writer audit.
// Usage: node scripts/audit-prism-workspace-write.cjs OUTPUT_DIR PORT [--expanded] FILE_OR_DIRECTORY...
// This is not a native application or per-control UI certification.
// Source specimens are never modified.
const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');
const {installLocalCdnOverrides} = require('../e2e/helpers/vendorOverrides');
const {waitForDocumentOpenComplete} = require('../e2e/helpers/workspaceDriver');

const [output,portText,...args] = process.argv.slice(2);
const expanded = args.includes('--expanded');
const roots = args.filter(arg=>arg!=='--expanded');
const port = Number(portText);
if (!output || !Number.isInteger(port) || port < 1024 || port > 65535 || !roots.length) {
  throw new Error('Supply an output directory, unused browser port and native files or corpus directories.');
}
const url = 'http://127.0.0.1:'+port;

async function filesFor(root) {
  const stat=await fs.stat(root);
  if(stat.isFile()) return /\.(prism|pzfx)$/i.test(root)?[path.resolve(root)]:[];
  return (await fs.readdir(root,{recursive:true}))
    .filter(name=>/\.(prism|pzfx)$/i.test(name)).map(name=>path.resolve(root,name));
}
async function inspect(page,file) {
  await installLocalCdnOverrides(page);
  await page.goto(url+'/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await page.waitForFunction(()=>window.Main.session.workspaceState.sourceDocuments.length>0,null,{timeout:120000});
  await waitForDocumentOpenComplete(page);
  await page.waitForFunction(()=>!window.Main.session.workspaceState.prismImportOperation?.active,null,{timeout:120000});
  return page.evaluate(async expanded=>{
    const {Main,Shared}=window;
    const descriptors=Main.session.workspaceState.sourceDocuments;
    const reports=[];
    for(const d of descriptors){
      const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
        sourceId:d.sourceId,reason:'prism-workspace-audit',snapshotKind:'document-snapshot',
        policyMode:'manual-save',captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false
      });
      const descriptor=checkpoint.sourceArchive.documents.find(x=>x.sourceId===d.sourceId);
      const asset=checkpoint.sourceArchive.assets.find(x=>x.sourceId===d.sourceId);
      if(!descriptor||!asset)throw new Error('Checkpoint did not retain the imported source.');
      const tabs=checkpoint.snapshot.tabs.filter(t=>t.prismBinding?.sourceId===d.sourceId);
      const bindings=tabs.map(tab=>({tab,binding:tab.prismBinding}));
      const preflight=async entries=>{
        try {
          const result=await Shared.prismWriter.preflight({sourceBytes:asset.bytes,descriptor,bindings:entries});
          return {available:result.available,status:result.status||null,reason:result.reason||null,
            changes:result.stateChanges||result.changes||[],patches:(result.patches||[]).map(p=>({
              kind:p.kind,name:p.name||null,graphIds:p.graphIds||[],tableId:p.tableId||null
            })),candidateHash:result.candidateHash||null};
        } catch(error) {
          return {available:false,status:'error',reason:error.message,changes:[],patches:[],candidateHash:null};
        }
      };
      const unchanged=await preflight(bindings);
      // A font-family edit must resolve to an existing, unambiguous native
      // font ID. Do not invent a font-table entry for a coverage probe.
      const nativeZip=/\.prism$/i.test(d.originalName||'')
        ? await window.JSZip.loadAsync(asset.bytes) : null;
      const fontBytes=await nativeZip?.file('misc/used_fonts.bin')?.async('uint8array');
      const nativeFonts=fontBytes?Shared.prismBinary.parseFontTable(fontBytes)?.fonts||[]:[];
      const owners=[];
      // A probe is a deliberate value change on a cloned checkpoint,
      // not a claim that every possible value or UI interaction works.
      const quickPaths=['/payload/config/axis/color','/payload/config/fontStyles/xTick/fill',
        '/payload/config/fontStyles/yTick/fill','/payload/config/fontStyles/graphTitle/fill'];
      function requestedValue(pointer,value,state){
        if(typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)){
          return value.toLowerCase()==='#123456'?'#a02070':'#123456';
        }
        if(!expanded)return undefined;
        const c=state.payload.config||{};
        // Only mutate explicit, ordinary values. Automatic bounds, absent
        // topology and composite dataset presentation need their own witnesses.
        if(/\/config\/(?:title|xLabel|yLabel)$/.test(pointer)&&typeof value==='string'&&value.trim()){
          const role=pointer.endsWith('xLabel')?'xTitle':pointer.endsWith('yLabel')?'yTitle':'graphTitle';
          return c.fontStyles?.[role]?.hidden===true?undefined:value+' (audit)';
        }
        if(/\/axis\/notation[XY]$/.test(pointer)&&typeof value==='string'&&c['log'+pointer.at(-1)]!==true){
          return value==='power10'?'decimal':'power10';
        }
        if(/\/axisPresentation2d\/frameStyle$/.test(pointer)&&['none','plain','mirrored','inward'].includes(value)&&c.axisPresentation2d?.axisVisibility==='both'){
          return value==='plain'?'mirrored':'plain';
        }
        if(/\/axisPresentation2d\/axisVisibility$/.test(pointer)&&value==='both'&&c.axisPresentation2d?.frameStyle==='none'&&!c.axisPresentation2d?.scaleBars?.enabled){
          return 'x';
        }
        if(/\/(?:labelShapes\/[^/]+|shape)$/.test(pointer)&&typeof value==='string'&&value){
          return value==='square'?'circle':'square';
        }
        if(/\/fontStyles\/(?:xTick|yTick)\/fontFamily$/.test(pointer)&&typeof value==='string'){
          return nativeFonts.find(font=>font.id>0&&font.usableFamilyName&&font.name!==value
            &&nativeFonts.filter(candidate=>candidate.id>0&&candidate.usableFamilyName&&candidate.name===font.name).length===1)?.name;
        }
        const minor=Shared.prismCapabilities.parseMinorTickPath(pointer);
        if(minor&&(state.type==='box'&&minor.axis!==(c.flipAxes?'x':'y')
          ||state.type==='pie'&&(c.chartType!=='stacked'||minor.axis!=='y')))return undefined;
        if(minor?.field==='minorTickSpacing'&&['auto','equal','logarithmic',null].includes(value)){
          const axis=minor.axis.toUpperCase();
          const log=state.type==='box'?c.logScale===true:c['log'+axis]===true;
          const notation=state.type==='box'?c.axis?.notation?.[minor.axis]:c.axis?.['notation'+axis];
          const effective=value==='auto'?(log||notation==='power10'?'logarithmic':'equal'):value??(log?'logarithmic':'equal');
          return effective==='equal'?'logarithmic':'equal';
        }
        if(pointer==='/payload/config/groupShapes'&&Array.isArray(value)&&value.length&&typeof value[0]==='string'){
          return [value[0]==='square'?'circle':'square',...value.slice(1)];
        }
        if(typeof value==='boolean'){
          if(pointer.endsWith('/axisPresentation2d/scaleBars/enabled') && !value
            && state.payload.config?.axisPresentation2d?.axisVisibility==='both'
            && state.payload.config?.axisPresentation2d?.frameStyle!=='none') return undefined;
          return !value;
        }
        if(/\/fontWeight$/.test(pointer)&&['400','700','normal','bold'].includes(value)){
          return ['700','bold'].includes(value)?'400':'700';
        }
        if(/\/fontStyle$/.test(pointer)&&['normal','italic'].includes(value))return value==='italic'?'normal':'italic';
        if(/\/fontSize$/.test(pointer)&&typeof value==='string'&&/^\d+(?:\.\d+)?pt$/.test(value)){
          return parseFloat(value)===12?'14pt':'12pt';
        }
        const numeric=typeof value==='number'||typeof value==='string'&&value.trim()!==''?Number(value):NaN;
        if(!Number.isFinite(numeric))return undefined;
        const typed=n=>typeof value==='string'?String(n):n;
        if(/\/logBase[XY]$/.test(pointer)&&c['log'+pointer.at(-1)]===true&&[2,10].includes(numeric))return typed(numeric===2?10:2);
        if(/\/gridStyle\/transparency$/.test(pointer)&&numeric>=0&&numeric<=100)return typed(numeric===20?40:20);
        if(/\/cartesianAxisLength[XY]$/.test(pointer)&&numeric>0&&c.axisPresentation2d?.frameStyle!=='offset')return typed(Math.round((numeric+32)*600/96)*96/600);
        if(/\/offset\/gapPx$/.test(pointer)&&numeric>0&&c.axisPresentation2d?.frameStyle==='offset')return typed(numeric===12.8?8:12.8);
        if(/\/axis\/tickInterval[XY]$/.test(pointer)&&numeric>0)return typed(numeric*2);
        if(/\/axis\/tickStart[XY]$/.test(pointer)){
          const step=Number(c.axis?.['tickInterval'+pointer.at(-1)]);
          if(step>0)return typed(numeric+step);
        }
        if(/\/config\/[xy](?:Min|Max)$/.test(pointer)&&c.axisPresentation2d?.frameStyle!=='offset'){
          const axis=pointer.at(-4),min=Number(c[axis+'Min']),max=Number(c[axis+'Max']);
          if(c[axis+'Min']!==''&&c[axis+'Max']!==''&&c[axis+'Min']!=null&&c[axis+'Max']!=null&&max>min){
            if(c['log'+axis.toUpperCase()])return typed(numeric*(pointer.endsWith('Min')?0.5:2));
            return typed(numeric+(max-min)*(pointer.endsWith('Min')?-0.1:0.1));
          }
        }
        if(/majorTickLength(?:\/[xy]|[XY])$/.test(pointer))return typed(numeric===8?10:8);
        if(/minorTickSubdivisions(?:\/[xy]|[XY])$/.test(pointer))return typed(numeric===3?4:3);
        if(/\/(?:markerFillAlpha|markerOutlineAlpha|opacity|alpha|lineAlpha|markerAlpha)$/.test(pointer)
          && numeric>=0&&numeric<=1)return typed(numeric===0.75?0.5:0.75);
        // Marker sizes are native integer units, not stroke widths.
        if(/\/(?:size|dotSize)$/.test(pointer)&&numeric>0)return typed(numeric===7?9:7);
        // Use the same point-to-CSS-pixel calibration as the production
        // reader/writer. Arbitrary pixel steps are not native stroke presets.
        if(/\/(?:errorBarWidth|borderWidth|strokeWidth|lineStrokeWidth|markerStrokeWidth|thickness|outerBorderWidth)$/.test(pointer)
          && numeric>=0){
          const width=Shared.prismCapabilities.strokeWidthToCssPixels;
          const two=width(2);
          return typed(Math.abs(numeric-two)<1e-6?width(3):two);
        }
        return undefined;
      }
      // A graph patch alone is not evidence that the requested field was
      // encoded. Require exact native readback and all coupled edits.
      // Only the known Scatter global-to-owned projection may change the
      // destination path/type; every emitted owned field must agree.
      function qualifyEdits({tab,graphId,pointer,requested,relatedEdits,projectedEdits,result}){
        const edits=result.changes.filter(change=>change.graphId===graphId).flatMap(change=>change.edits||[]);
        const matches=(path,value)=>edits.some(edit=>edit.path===path&&Object.is(edit.value,value));
        if(!relatedEdits.every(edit=>matches(edit.path,edit.value)))return 'missing-related-edit';
        if(projectedEdits){
          return projectedEdits.length>0&&projectedEdits.every(edit=>matches(edit.path,edit.value))
            ?'owned-projection':'missing-projected-edit';
        }
        if(matches(pointer,requested))return 'direct';
        const aliases={alpha:'alpha',border:'borderColor',borderWidth:'borderWidth',dotSize:'size',fill:'fill',markerFillAlpha:'markerFillAlpha',markerOutlineAlpha:'markerOutlineAlpha'};
        const prefix='/payload/config/';
        const key=pointer.startsWith(prefix)?pointer.slice(prefix.length):'';
        if(tab.type!=='scatter'||!Object.hasOwn(aliases,key))return 'missing-requested-edit';
        // The production writer has already resolved each effective series
        // through native source/plot identity and verified the patched graph.
        // Dormant style-map keys are not native series. Do not duplicate its
        // owner resolution or count them as affected destinations.
        const numeric=['alpha','borderWidth','dotSize','markerFillAlpha','markerOutlineAlpha'].includes(key);
        const expectedValue=numeric?Number(requested):requested;
        if(numeric&&!Number.isFinite(expectedValue))return 'missing-requested-edit';
        const destination=new RegExp('^/payload/config/labelStyles/[^/]+/'+aliases[key]+'$');
        return edits.length>0&&new Set(edits.map(edit=>edit.path)).size===edits.length
          &&edits.every(edit=>destination.test(edit.path)&&Object.is(edit.value,expectedValue))
          ?'owned-alias':'missing-requested-edit';
      }
      for(const [index,entry] of bindings.entries()){
        const {tab,binding}=entry,proof=binding.savebackProof||binding.retentionProof?.state;
        const paths=Object.keys(proof?.fingerprints||{}).sort().map(path=>{
          const disposition=Shared.prismDocument.classifyPrismSavePath(path);
          return {path,kind:disposition.kind,id:disposition.id};
        });
        const owner={title:tab.title,type:tab.type,graphId:binding.graphId,tableId:binding.tableId,
          dataFormat:binding.dataFormat,sourceOnly:!!binding.sourceTableOnly,
          tableRetentionOnly:!!binding.tableRetentionOnly,retentionOnly:!!binding.retentionOnly,
          graphProof:!!binding.savebackProof?.prismGraphBinaryHash,
          preservationProof:!!binding.retentionProof,
          paths,probes:[]};
        const candidates=paths.filter(path=>path.kind==='native-candidate'
          && Shared.prismDocument.classifyPrismWritePath(path.path)?.scope==='graph').map(path=>path.path);
        const probePaths=expanded?[...new Set([...quickPaths,...candidates])]:quickPaths;
        for(const pointer of probePaths){
          const state={type:tab.type,payload:tab.payload,layout:tab.layout,metadata:{title:tab.title,type:tab.type,uiState:tab.uiState}};
          const value=Shared.prismDocument.readJsonPointer(state,pointer);
          if(value===undefined){
            owner.probes.push({path:pointer,status:'not-present'});continue;
          }
          const requested=requestedValue(pointer,value,state);
          if(requested===undefined){
            owner.probes.push({path:pointer,status:'no-mutation-recipe',current:value});continue;
          }
          if(!binding.graphId||!owner.graphProof){
            owner.probes.push({path:pointer,status:'no-graph-write-proof'});continue;
          }
          if(!unchanged.available){
            owner.probes.push({path:pointer,status:'blocked-at-baseline'});continue;
          }
          const cloned=structuredClone(bindings);
          const parts=pointer.slice(1).split('/').map(part=>part.replace(/~1/g,'/').replace(/~0/g,'~'));
          const key=parts.pop();
          const clonedTab=cloned[index].tab;
          const root={payload:clonedTab.payload,layout:clonedTab.layout};
          const target=parts.reduce((obj,k)=>obj?.[k],root);
          if(!target||!Object.hasOwn(target,key)){
            owner.probes.push({path:pointer,status:'no-mutation-recipe',current:value,reason:'missing-editable-property'});continue;
          }
          target[key]=requested;
          const relatedEdits=[];
          let projectedEdits=null;
          const cfg=clonedTab.payload.config;
          const original=tab.payload.config;
          // The ordinary XY toggle replaces the imported asymmetric grid
          // preference with null. Individual axes are native semantic
          // projections, not independent mounted controls.
          if(['scatter','line'].includes(tab.type)&&(pointer==='/payload/config/showGrid'||/^\/payload\/config\/axis\/gridAxes\/[xy]$/.test(pointer))){
            const resolve=Shared.prismSemanticProjection.resolveXYGridAxes;
            const before=resolve({showGrid:original.showGrid,gridAxes:original.axis?.gridAxes});
            if(pointer.endsWith('/showGrid')){
              cfg.axis.gridAxes=null;
            }else{
              cfg.axis.gridAxes={...before,[key]:requested};
              cfg.showGrid=cfg.axis.gridAxes.x||cfg.axis.gridAxes.y;
            }
            const after=resolve({showGrid:cfg.showGrid,gridAxes:cfg.axis.gridAxes});
            projectedEdits=['x','y'].filter(axis=>before[axis]!==after[axis])
              .map(axis=>({path:'/payload/config/axis/gridAxes/'+axis,value:after[axis]}));
          }
          const minor=Shared.prismCapabilities.parseMinorTickPath(pointer);
          if(minor&&minor.field!=='minorTicks'){
            const axis=minor.axis;
            const enabledPath=tab.type==='box'?'/payload/config/axis/minorTicks/'+axis:'/payload/config/axis/minorTicks'+axis.toUpperCase();
            const wasEnabled=Shared.prismDocument.readJsonPointer(state,enabledPath)===true;
            if(!wasEnabled){
              if(tab.type==='box')cfg.axis.minorTicks[axis]=true;
              else cfg.axis['minorTicks'+axis.toUpperCase()]=true;
              relatedEdits.push({path:enabledPath,value:true});
            }
          }
          if(pointer==='/payload/config/groupShapes'&&Array.isArray(requested)){
            projectedEdits=[{path:pointer+'/0',value:requested[0]}];
          }
          // Keep the legacy frame mirror aligned, as in the actual frame
          // control. It is not a second independent native graph edit.
          if(pointer.endsWith('/axisPresentation2d/frameStyle')&&Object.hasOwn(clonedTab.payload.config,'showFrame')){
            clonedTab.payload.config.showFrame=['plain','mirrored','inward'].includes(requested);
          }
          // The ordinary scale-bar control is available only with an axis
          // hidden. Exercise the supported coupled operation on the clone.
          const presentation=clonedTab.payload.config?.axisPresentation2d;
          if(pointer.endsWith('/axisPresentation2d/scaleBars/enabled')
            && requested===true && presentation?.axisVisibility==='both'){
            presentation.axisVisibility='neither';
            relatedEdits.push({path:'/payload/config/axisPresentation2d/axisVisibility',value:'neither'});
          }
          const result=await preflight(cloned);
          const wrote=result.available&&['ready','candidate'].includes(result.status)&&result.patches.some(p=>p.kind==='graph'&&p.graphIds.includes(binding.graphId));
          const qualification=wrote?qualifyEdits({tab,graphId:binding.graphId,pointer,requested,relatedEdits,projectedEdits,result}):null;
          const verified=['direct','owned-alias','owned-projection'].includes(qualification);
          owner.probes.push({path:pointer,current:value,requested,relatedEdits,projectedEdits,qualification,
            status:wrote?(verified?'candidate-verified':'candidate-unproven'):result.available?'no-native-write':result.status==='error'?'error':'blocked',result});
        }
        const byPath=new Map(owner.probes.map(probe=>[probe.path,probe.status]));
        for(const path of paths){
          path.probeStatus=byPath.get(path.path) || (path.kind==='native-candidate'?'not-probed':'not-a-native-candidate');
        }
        owners.push(owner);
      }
      reports.push({sourceId:d.sourceId,sourceHash:d.baselineHash,originalName:d.originalName,
        nativeInventory:d.objectIndex||null,unchanged,owners});
    }
    return reports;
  },expanded);
}
async function run(){
  await fs.mkdir(output,{recursive:true});
  if(await fetch(url+'/index.html').then(()=>true,()=>false))throw new Error('Audit port already occupied.');
  const server=spawn(process.execPath,[path.join(__dirname,'e2e-server.cjs'),'--port',String(port)],{stdio:'ignore'});
  let browser;
  try{
    for(let i=0;i<100;i++){
      if(await fetch(url+'/index.html').then(r=>r.ok,()=>false))break;
      if(server.exitCode!==null||i===99)throw new Error('Audit server failed to start.');
      await new Promise(resolve=>{setTimeout(resolve,200);});
    }
    browser=await chromium.launch();
    const files=[...new Set((await Promise.all(roots.map(filesFor))).flat())].sort();
    const records=[];
    for(const file of files){
      const context=await browser.newContext();
      try{
        const page=await context.newPage();
        records.push({file,documents:await inspect(page,file)});
      }catch(error){records.push({file,error:error.message});}
      finally{await context.close();}
      await fs.writeFile(path.join(output,'workspace-write-audit.json'),JSON.stringify(records,null,2));
      console.log('Audited',file,records.at(-1).error||'completed');
    }
    const docs=records.flatMap(r=>r.documents||[]);
    const probes=docs.flatMap(d=>d.owners.flatMap(o=>o.probes));
    const counts={};
    for(const probe of probes)counts[probe.status]=(counts[probe.status]||0)+1;
    const inventoryStatus={};
    for(const entry of docs.flatMap(d=>d.owners.flatMap(o=>o.paths))){
      const key=entry.kind+':'+entry.probeStatus;
      inventoryStatus[key]=(inventoryStatus[key]||0)+1;
    }
    const summary={mode:expanded?'expanded':'quick',inventoryStatus,files:records.length,errors:records.filter(r=>r.error).length,
      documents:docs.length,baselineAvailable:docs.filter(d=>d.unchanged.available).length,
      owners:docs.reduce((sum,d)=>sum+d.owners.length,0),probeStatus:counts};
    await fs.writeFile(path.join(output,'workspace-write-summary.json'),JSON.stringify(summary,null,2));
    console.log(JSON.stringify(summary));
  }finally{if(browser)await browser.close();server.kill();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
