'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('@playwright/test');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../e2e/helpers/workspaceDriver');
const { selectReplicateMode } = require('../e2e/helpers/uiDriver');
const { installLocalCdnOverrides } = require('../e2e/helpers/vendorOverrides');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'assets', 'readme-examples');
const specs = [
 ['box-single','box','single','single',{boxGraphType:'box'}],
 ['box-violin','box','single','single',{boxGraphType:'violin'}],
 ['box-grouped','box','grouped','grouped',{}],
 ['scatter-bubble','scatter',null,'scatterBubble',{scatterViewMode:'bubble'}],
 ['scatter-grouped','scatter','grouped','grouped',{}],
 ['scatter-3d','scatter',null,'scatter3d',{scatterViewMode:'3d'}],
 ['line-grouped','line','grouped','groupedDoseResponse',{}],
 ['line-area','line','single','standard',{lineDisplayMode:'area'}],
 ['line-3d','line','3d','threeD',{lineViewMode:'3d'}],
 ['pca-grouped','pca','grouped','grouped',{}],
 ['pca-3d','pca','standard','standard',{pcaViewMode:'3d'}],
 ['pca-grouped-3d','pca','grouped','grouped',{pcaViewMode:'3d'}],
 ['hist-density','hist',null,'default',{histPlotMode:'density'}],
 ['roc-pr','roc',null,'default',{rocGraphType:'pr'}],
 ['pie-stacked','pie',null,'default',{pieChartType:'stacked'}],
 ['venn-upset','venn',null,'default',{vennPlotType:'upset'}],
];
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{
 let file;
 try {file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!file.startsWith(root+path.sep))throw Error('invalid path');if(fs.statSync(file).isDirectory())file=path.join(file,'index.html');res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);}
 catch{res.writeHead(404);res.end();}
});
async function capture(browser,url,spec) {
 const [name,type,mode,key,controls]=spec;
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 try{
  await installLocalCdnOverrides(page);
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#welcomeScreen[data-welcome-ready="true"]',{timeout:60000});
  await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true});
  if(mode)await selectReplicateMode(page,type,mode);
  const scope=page.locator('#'+type+'Page:not([hidden])');
  const apply=async()=>{for(const [id,value] of Object.entries(controls)){const control=scope.locator('#'+id);if(await control.inputValue()!==value)await control.selectOption(value,{timeout:20000});}};
  await apply();
  await clickExpectedExampleButton(page,type==='venn'?'sample':type+'LoadExample');
  await apply();
  await page.waitForFunction(({type,key,mode,controls})=>{
   const state=window.Main.session.workspaceState,tab=state.tabs.find(x=>x.id===state.activeTabId);
   if(tab?.type!==type||window.Components?.[type]?.ready!==true)return false;
   const root=window.Shared.workspaceTabs.getMountedRoot?.(tab.id,type)||document.querySelector('#'+type+'Page:not([hidden])');
   if(!root)return false;
   if(mode&&root.querySelector('[data-replicate-select]')?.value!==mode)return false;
   if(Object.entries(controls).some(([id,value])=>root.querySelector('#'+id)?.value!==value))return false;
   const record=window.Shared.exampleDatasets.get(type,key);
   if(!record)return false;
   if(Array.isArray(record.data)){
    const candidates=[window.Components[type].getHot?.()?.getData?.(),window.Components[type].getPayload?.()?.data,tab.payload?.data];
    const expected=record.data;
    const eq=(v,w)=>String(v??'')===String(w??'');
    if(!candidates.some(matrix=>Array.isArray(matrix)&&matrix.length>=expected.length&&expected.slice(0,Math.min(expected.length,4)).every((row,i)=>row.slice(0,6).every((v,j)=>v===''||v==null||eq(v,matrix[i]?.[j])))))return false;
   }
   const svg=root.querySelector('.svgbox svg:not(.resizer-options-icon), svg[data-preview-source="true"]');
   return !!svg&&svg.querySelectorAll('path,line,rect,circle,polygon,polyline,text').length>10;
  },{type,key,mode,controls},{timeout:90000});
  const result=await page.evaluate(async({type,name,controls})=>{
   const state=window.Main.session.workspaceState,tab=state.tabs.find(x=>x.id===state.activeTabId);
   const comp=window.Components[type];
   const ready=await comp.awaitReadyForSnapshot?.({tabId:tab.id,componentKey:type,reason:'readme-native-gallery'});
   if(ready?.ok===false)throw Error('Snapshot readiness: '+ready.reason);
   await window.Shared.componentLifecycle.waitForAnimationFrames(3);
   const root=window.Shared.workspaceTabs.getMountedRoot?.(tab.id,type)||document.querySelector('#'+type+'Page:not([hidden])');
   if(Object.entries(controls).some(([id,value])=>root.querySelector('#'+id)?.value!==value))throw Error('Wrong graph mode');
   const svg=comp.getExportSvg?.()||comp.getPreviewSvg?.(tab)||root.querySelector('.svgbox svg:not(.resizer-options-icon), svg[data-preview-source="true"]');
   if(!(svg instanceof SVGElement))throw Error('No native export SVG');
   const xml=window.Shared.exporter.svgElementToXml(svg,name);
   const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
   if(doc.querySelector('parsererror'))throw Error('Invalid SVG XML');
   const source=doc.documentElement;
   if(source.querySelectorAll('path,line,rect,circle,polygon,polyline,text').length<10)throw Error('Empty graph');
   const vb=source.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
   const w=Number.parseFloat(source.getAttribute('width')),h=Number.parseFloat(source.getAttribute('height'));
   if(!vb||vb.length!==4||!vb.every(Number.isFinite)||vb[2]<=0||vb[3]<=0){
    if(!(w>0&&h>0))throw Error('Invalid native export bounds');
    source.setAttribute('viewBox','0 0 '+w+' '+h);
   }
   // The original native SVG is embedded as-is except for its outer viewport.
   // Preserve all child elements, styling, legend, axes, and plot geometry.
   source.setAttribute('x','8');source.setAttribute('y','8');source.setAttribute('width','304');source.setAttribute('height','204');source.setAttribute('preserveAspectRatio','xMidYMid meet');
   const wrapper=document.createElementNS('http://www.w3.org/2000/svg','svg');
   wrapper.setAttribute('xmlns','http://www.w3.org/2000/svg');
   wrapper.setAttribute('width','320');wrapper.setAttribute('height','220');wrapper.setAttribute('viewBox','0 0 320 220');
   wrapper.setAttribute('role','img');wrapper.setAttribute('aria-label',name+' — native Graphitix export');
   const rect=document.createElementNS(wrapper.namespaceURI,'rect');
   rect.setAttribute('width','320');rect.setAttribute('height','220');rect.setAttribute('fill','#ffffff');
   wrapper.append(rect,document.importNode(source,true));
   return {svg:new XMLSerializer().serializeToString(wrapper),texts:[...source.querySelectorAll('text')].map(e=>e.textContent).slice(0,20)};
  },{type,name,controls});
  if(errors.length)throw Error(errors.join('; '));
  if(/(?:NaN|Infinity|undefined)(?:[,\s"]|$)/.test(result.svg.match(/(?:d|points|transform)="[^"]*"/g)?.join(' ')||''))throw Error('Non-finite graph geometry');
  fs.writeFileSync(path.join(out,name+'.svg'),result.svg+'\n','utf8');
  console.log('Generated native',name,result.texts.join(' | '));
 } catch(error){await page.screenshot({path:path.join(root,'gallery-'+name+'-failure.png')}).catch(()=>{});throw Error(name+': '+error.message);}
 finally{await page.close();}
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true});
 const url='http://127.0.0.1:'+server.address().port+'/index.html';
 try{
  const results=[];
  for(let i=0;i<specs.length;i+=3)results.push(...await Promise.allSettled(specs.slice(i,i+3).map(s=>capture(browser,url,s))));
  const failed=results.filter(r=>r.status==='rejected');if(failed.length)throw Error(failed.map(r=>r.reason.message).join('\n'));
 } finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
