const { test, expect } = require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {COMPONENT_MATRIX,openComponentFromWelcome}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,parseWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const probes={
 scatter:{selector:'#scatterViewMode',value:'3d',target:'scatterState',key:'requestedViewMode',path:'config.viewMode'},
 surface:{selector:'#surfaceInterpolation',target:'state',key:'settings',sub:'interpolation',path:'config.settings.interpolation'},
 roc:{selector:'#rocScoreDirection',value:'lower',target:'state',key:'scoreDirection',path:'config.scoreDirection'}
};
for(const component of COMPONENT_MATRIX.filter(c=>["scatter","surface","roc"].includes(c.type))){
 test('stale runtime cannot regress committed graph settings and archive: '+component.type,async({page})=>{
  test.setTimeout(90000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page,component,{first:true,loadExample:true});
  await waitForComponentOwnerReady(page,component.type,{requireMountedRoot:true,requireIdle:true});
  const probe=probes[component.type];
  const initial=await page.evaluate(({type,probe,pageId})=>{
   const module=window.Components[type],tab=window.Main.session.workspaceState.tabs.find(t=>t.id===window.Main.session.workspaceState.activeTabId);
   const meta={tab,tabId:tab.id,reason:'gtx082-graph-audit'};
   const select=document.querySelector('#'+pageId+':not([hidden]) '+probe.selector);
   if(!select)return {blocked:'missing control'};
   const path=(p)=>probe.path.split('.').reduce((v,k)=>v?.[k],p);
   const old=JSON.parse(JSON.stringify(module.captureRuntimeState(meta)));
   window.__gtx082Graph={old,meta,initialControl:select.value};
   return {control:select.value,options:[...select.options].filter(o=>!o.disabled).map(o=>o.value),payload:path(module.getPayload(meta)),oldPayload:path(module.getPayload(meta))};
  },{type:component.type,probe,pageId:component.pageId});
  expect(initial.blocked).toBeUndefined();
  const value=initial.options.includes(probe.value)&&probe.value!==initial.control?probe.value:initial.options.find(v=>v!==initial.control);
  expect(value).toBeDefined();
  await page.evaluate(({pageId,probe,value})=>{
   const select=document.querySelector('#'+pageId+':not([hidden]) '+probe.selector);
   select.value=value;
   select.dispatchEvent(new Event('change',{bubbles:true}));
  },{pageId:component.pageId,probe,value});
  await waitForComponentOwnerReady(page,component.type,{requireMountedRoot:true,requireIdle:true});
  const report=await page.evaluate(async({type,probe,pageId})=>{
   const module=window.Components[type],{old,meta}=window.__gtx082Graph;
   const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
   const select=()=>document.querySelector('#'+pageId+':not([hidden]) '+probe.selector)?.value;
   const path=p=>probe.path.split('.').reduce((v,k)=>v?.[k],p);

   await window.Main.session.persistUserModifiedTabState(meta.tab,{
    reason:'gtx082-confirm-user-edit',origin:'user',snapshotIntent:{captureLivePayload:true,allowSkipLivePayloadCapture:false}
   });
   const fresh=clone(await module.captureRuntimeState(meta));
   const read=()=>({control:select(),stored:path(meta.tab.payload),payload:path(module.getPayload(meta))});
   const before=read();
   const noMirror={...fresh};
   const controlApplied=await module.applyRuntimeState(noMirror,{...meta,preservePayloadState:true});
   const controlRead=read();
   const current=clone(await module.captureRuntimeState(meta));
   const staleAccepted=await module.applyRuntimeState(old,{...meta,preservePayloadState:true});
   const staleValue=read();
   const oldValue=window.__gtx082Graph.initialControl;
   const field=probe.sub?{[probe.sub]:oldValue}:oldValue;
   const candidate={...current,__internalState:{tabId:meta.tabId,componentKey:type,
     targets:{[probe.target]:{[probe.key]:field,...(type==='scatter'?{viewMode:oldValue}:{})}}}};
   const accepted=await module.applyRuntimeState(candidate,{...meta,preservePayloadState:true});
   const immediate={control:select(),stored:path(meta.tab.payload)};
   const after=read();
   // This is the ordinary subsequent draw, not a direct state mutation.
   let drawError=null;
   try{await module.draw({tabId:meta.tabId,reason:'gtx082-graph-audit-redraw'});}catch(e){drawError=e.message;}
   const redrawn=read();
   return {type,before,controlApplied,controlRead,staleAccepted,staleValue,accepted,immediate,after,redrawn,drawError};
  },{type:component.type,probe,pageId:component.pageId});

  expect(report.accepted).toBe(true);
  expect(report.controlApplied).toBe(true);
  expect(report.staleAccepted).toBe(false);
  expect(report.staleValue.payload).toEqual(report.before.payload);
  expect(report.after.payload).toEqual(report.before.payload);
  expect(report.redrawn.payload).toEqual(report.before.payload);
  expect(report.redrawn.control).toEqual(value);
  expect(report.drawError).toBeNull();
  expect(report.before.payload).toEqual(report.before.stored);
  expect(report.controlRead.payload).toEqual(report.before.payload);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE'});
  const parsed=await parseWorkspaceArchive(page,archive.base64);
  const archived=parsed.session.tabs.find(t=>t.type===component.type);
  const archivedValue=probe.path.split('.').reduce((v,k)=>v?.[k],archived.payload);
  const hasBridge=JSON.stringify(archived).includes('"__internalState"');
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:component.type});
  await waitForComponentOwnerReady(page,component.type,{requireMountedRoot:true,requireIdle:true});
  const reopened=await page.evaluate(({type,probe,pageId})=>{
   const module=window.Components[type],tab=window.Main.session.workspaceState.tabs.find(t=>t.id===window.Main.session.workspaceState.activeTabId);
   return {control:document.querySelector('#'+pageId+':not([hidden]) '+probe.selector)?.value,
     payload:probe.path.split('.').reduce((v,k)=>v?.[k],module.getPayload({tab,tabId:tab.id}))};
  },{type:component.type,probe,pageId:component.pageId});
  expect(hasBridge).toBe(false);
  expect(archivedValue).toEqual(report.before.payload);
  expect(reopened.payload).toEqual(report.before.payload);
  expect(reopened.control).toEqual(value);
 });
}
