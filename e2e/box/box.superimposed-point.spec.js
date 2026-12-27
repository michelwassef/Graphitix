'use strict';
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

for(const graphType of ['point','strip']){
test('Grouped '+graphType+' superimposition aligns categories without merging series and persists independent owners',async({page,browser,baseURL})=>{
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=(page,id)=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read=(page,id)=>page.evaluate(id=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id),s=Components.box.__testHooks.getSession(id);
    return {data:t.payload.data,layout:t.payload.config.groupLayout,ownerLayout:s.state.visual.groupLayout,
      controlLayout:s.state.controls.layoutMode,graphType:t.payload.config.graphType,
      flip:t.payload.config.flipAxes,pointPlot:t.payload.config.pointPlot,summary:t.payload.config.individualSummary,
      summaryCenter:t.payload.config.summaryCenter,observations:t.payload.config.stripObservations};
  },id);
  const load=async first=>{
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await selectReplicateMode(page,'box','grouped');
    await clickExampleButton(page,'box');
    await ready(page,id);
    await page.locator('#boxGraphType').selectOption(graphType);
    await ready(page,id);
    if(graphType==='strip'){
      await page.locator('#boxIndividualSummary').selectOption('median-point');await ready(page,id);
      await page.locator('#boxSummaryCenter').selectOption('line');await ready(page,id);
      await page.locator('#boxStripObservations').check();await ready(page,id);
    }
    return id;
  };
  const measure=(page,flip)=>page.locator('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])').evaluate((svg,{flip,graphType})=>{
    const axis=flip?'y':'x';
    const selector=graphType==='point'?'[data-box-summary-symbol="1"]':'[data-summary-line="1"]';
    return {ticks:[...svg.querySelectorAll('[data-box-major-tick-axis="'+axis+'"]')].map(n=>Number(n.getAttribute(axis+'1'))).sort((a,b)=>a-b),
      marks:[...svg.querySelectorAll('g[data-summary][data-trace]')].map(g=>{
        const n=g.querySelector(selector);
        if(!n) throw new Error('Missing ordinary summary mark');
        const b=n.getBBox();
        return {center:flip?b.y+b.height/2:b.x+b.width/2,trace:g.getAttribute('data-trace'),interval:g.querySelectorAll('[data-summary-line="1"]').length};
      }),
      raw:[...svg.querySelectorAll('[data-box-point-interaction][data-point-cx][data-point-cy]')].map(n=>{
        const {groupName,categoryName,value,index}=JSON.parse(n.getAttribute('data-box-point-interaction'));
        return {groupName,categoryName,value,index,center:Number(n.getAttribute('data-point-c'+axis))};
      })
    };
  },{flip,graphType});
  const check=async(page,flip,overlay)=>{
    const g=await measure(page,flip);
    expect(g.ticks).toHaveLength(3);
    expect(g.marks).toHaveLength(6);
    expect(new Set(g.marks.map(m=>m.trace)).size).toBe(6);
    expect(g.marks.every(m=>m.interval>0)).toBe(true);
    const pitch=g.ticks[1]-g.ticks[0];
    for(const tick of g.ticks){
      const marks=g.marks.filter(m=>Math.abs(m.center-tick)<pitch*0.49);
      expect(marks).toHaveLength(2);
      if(overlay) expect(marks.every(m=>Math.abs(m.center-tick)<0.01)).toBe(true);
      else expect(Math.abs(marks[0].center-marks[1].center)).toBeGreaterThan(1);
    }
    if(graphType==='strip'){
      const source=await page.evaluate(()=>{
        const data=Main.session.getActiveTab().payload.data;
        return data.slice(2).flatMap(row=>row.filter(v=>v!==''&&v!=null&&Number.isFinite(Number(v))).map(Number));
      });
      expect(g.raw.map(p=>Number(p.value)).sort((a,b)=>a-b)).toEqual(source.sort((a,b)=>a-b));
      expect(new Set(g.raw.map(p=>JSON.stringify([p.groupName,p.categoryName,p.index]))).size).toBe(g.raw.length);
      expect(new Set(g.raw.map(p=>JSON.stringify([p.groupName,p.categoryName]))).size).toBe(6);
      if(overlay) for(const tick of g.ticks){
        expect(new Set(g.raw.filter(p=>Math.abs(p.center-tick)<pitch*0.49).map(p=>p.groupName)).size).toBe(2);
      }
    }
  };
  const a=await load(true);
  await check(page,false,false);
  const layout=page.locator('#boxLayoutMode');
  await layout.selectOption('superimposed');await ready(page,a);
  await check(page,false,true);
  const first=await read(page,a);
  expect(first).toMatchObject({layout:'superimposed',ownerLayout:'superimposed',controlLayout:'superimposed',graphType});
  const b=await load(false);
  await page.locator('#boxFlipAxes').check();await ready(page,b);
  await check(page,true,false);
  const second=await read(page,b);
  expect(second).toMatchObject({layout:'interleaved',ownerLayout:'interleaved',controlLayout:'interleaved'});
  await layout.selectOption('superimposed');await ready(page,b);
  await check(page,true,true);
  const horizontal=await read(page,b);
  expect(horizontal).toMatchObject({layout:'superimposed',ownerLayout:'superimposed',controlLayout:'superimposed',flip:true});
  expect(horizontal.data).toEqual(second.data);
  expect(await read(page,a)).toEqual(first);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(page,a)).toEqual({...first,layout:'interleaved',ownerLayout:'interleaved',controlLayout:'interleaved'});
  expect(await read(page,b)).toEqual(horizontal);
  await expect(layout).toHaveValue('superimposed');
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(page,a)).toEqual(first);
  expect(await read(page,b)).toEqual(horizontal);
  await page.locator('#boxGraphType').selectOption('bar');await ready(page,b);
  await expect(layout).toHaveValue('interleaved');
  await expect(layout.locator('option[value="superimposed"]')).toBeDisabled();
  await page.locator('#boxGraphType').selectOption(graphType);await ready(page,b);
  await layout.selectOption('superimposed');await ready(page,b);
  const finalB=await read(page,b);
  await page.evaluate(id=>Main.tabs.activateTab(id),a);await ready(page,a);
  await expect(layout).toHaveValue('superimposed');await check(page,false,true);
  expect(await read(page,a)).toEqual(first);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const fresh=await context.newPage();await installLocalCdnOverrides(fresh);await fresh.goto('/index.html');
    await openWorkspaceArchiveBuffer(fresh,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
    await waitForDocumentOpenComplete(fresh);
    const ids=await fresh.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
    expect(ids).toHaveLength(2);
    for(const [id,expected,flip] of [[ids[0],first,false],[ids[1],finalB,true]]){
      await fresh.evaluate(id=>Main.tabs.activateTab(id),id);await ready(fresh,id);
      expect(await read(fresh,id)).toEqual(expected);
      await expect(fresh.locator('#boxLayoutMode')).toHaveValue('superimposed');
      await check(fresh,flip,true);
    }
  }finally{await context.close();}
});
}
