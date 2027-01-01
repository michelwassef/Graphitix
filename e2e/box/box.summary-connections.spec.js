'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {selectReplicateMode,clickExampleButton,activateToolbarSection}=require('../helpers/uiDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');
const {clickPaintedSvgTarget}=require('../helpers/svgGeometry');

test('Point summary connections use physical series and gaps, independent role styles and cold owners',async({page,browser,baseURL})=>{
  test.setTimeout(120000);
  page.setDefaultTimeout(12000);
  await installLocalCdnOverrides(page);await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=(page,id)=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read=(page,id)=>page.evaluate(id=>{
    const t=Main.session.workspaceState.tabs.find(t=>t.id===id),s=Components.box.__testHooks.getSession(id);
    return {data:t.payload.data,pointPlot:t.payload.config.pointPlot,ownerPoint:s.state.controls.pointPlot,
      rawStyle:t.payload.config.connectionLineStyle,rawEnabled:t.payload.config.connectPointsAcrossDatasets,
      graphType:t.payload.config.graphType,scope:t.payload.config.summaryScope,layout:t.payload.config.groupLayout,flip:t.payload.config.flipAxes};
  },id);
  const control=page.locator('#boxConnectSummaries');
  const summarySelector='[data-box-summary-connections="1"]',rawSelector='[data-box-point-connections="1"]';
  const geometry=page=>page.locator('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])').evaluate(svg=>{
    const marks=[...svg.querySelectorAll('g[data-summary][data-style-trace] [data-box-summary-symbol="1"]')].map(n=>{
      const b=n.getBBox();return {column:Number(n.closest('[data-style-trace]').getAttribute('data-style-trace')),x:b.x+b.width/2,y:b.y+b.height/2};
    });
    const paths=[...svg.querySelectorAll('[data-box-summary-connections="1"]')].map(n=>({
      group:Number(n.dataset.seriesGroup),d:n.getAttribute('d'),width:Number(n.getAttribute('stroke-width')),stroke:n.getAttribute('stroke')
    }));
    return {marks,paths,raw:svg.querySelectorAll('[data-box-point-connections="1"]').length};
  });
  const check=async(page,expected)=>{
    const g=await geometry(page);
    expect(g.paths).toHaveLength(expected.length);
    for(const [group,segments] of expected.entries()){
      const path=g.paths.find(p=>p.group===group);
      expect(path).toBeTruthy();
      const parts=[...path.d.matchAll(/([ML])\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g)];
      const target=segments.flatMap(segment=>segment.map((col,i)=>({kind:i?'L':'M',mark:g.marks.find(m=>m.column===col)})));
      expect(parts).toHaveLength(target.length);
      for(const [i,t] of target.entries()){
        expect(t.mark).toBeTruthy();
        expect(parts[i][1]).toBe(t.kind);
        expect(Number(parts[i][2])).toBeCloseTo(t.mark.x,3);
        expect(Number(parts[i][3])).toBeCloseTo(t.mark.y,3);
      }
    }
    return g;
  };
  const load=async(first,grouped)=>{
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    if(grouped) await selectReplicateMode(page,'box','grouped');
    await clickExampleButton(page,'box');await ready(page,id);
    if(grouped){
      await activateToolbarSection(page,'box','Data');
      await expect(page.locator('#boxGroupedReplicates')).toBeVisible();
      await page.locator('#boxGroupedReplicates').fill('5');
      await page.locator('#boxGroupedReplicates').press('Enter');
    }
    const data=grouped
      ? [['A','','','','','B','','','',''],['T0','T1','T2','T3','T4','T0','T1','T2','T3','T4'],[2,4,'',8,10,3,5,7,9,11],[4,6,'',10,12,5,7,9,11,13],[6,8,'',12,14,7,9,11,13,15]]
      : [['A','B','Missing','D','E'],[1,3,'',7,9],[2,4,'',8,10],[3,5,'',9,11]];
    await page.evaluate(async data=>{
      const box=Components.box,s=box.__getState(),hot=s.ensureHotForActiveTab?.()||s.hot;
      hot.loadData(data);await box.draw({force:true,reason:'summary-connection-geometry'});
    },data);
    await ready(page,id);
    await page.locator('#boxGraphType').selectOption('point');await ready(page,id);
    return id;
  };
  const setWidth=async(selector,width)=>{
    await clickPaintedSvgTarget(page,page.locator('#boxPlot '+selector).first());
    const panel=page.locator('.additional-line-controls-panel[data-open="1"]:visible');
    await expect(panel).toBeVisible();
    await panel.locator('input[type="number"]').first().evaluate((el,v)=>{
      el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
    },width);
    await page.keyboard.press('Escape');
  };
  const evidenceRoot=path.resolve(process.cwd(),'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/box');
  fs.mkdirSync(evidenceRoot,{recursive:true});
  const menuCaptures=[];
  const captureConnectionMenu=async(label,file,expectedRows=['Style','Thickness','Pattern','Transparency'])=>{
    await page.setViewportSize({width:320,height:560});
    await page.evaluate(()=>Shared.toolbarOverflow.refresh(document.querySelector('#boxPage:not([hidden]) .workspace-toolbar')));
    const toolbar=page.locator('#boxPage:not([hidden]) .workspace-toolbar');
    await toolbar.getByRole('tab',{name:'Format',exact:true}).click();
    const trigger=toolbar.locator(`.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="${label}"]`);
    await expect(trigger,`mounted Box ${label} disclosure`).toBeVisible();
    const provider=await trigger.evaluate(node=>node.closest('.workspace-toolbar__panel')?.dataset.ribbonProvider||node.closest('.workspace-toolbar__panel')?.className||'unknown');
    await trigger.click();
    const tray=toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    const geometry=await tray.evaluate(element=>({
      x:element.getBoundingClientRect().x,y:element.getBoundingClientRect().y,
      width:element.getBoundingClientRect().width,height:element.getBoundingClientRect().height,
      scrollWidth:element.scrollWidth,clientWidth:element.clientWidth,
      rowLabels:Array.from(element.querySelectorAll('.ribbon-form-row')).filter(row=>row.getClientRects().length)
        .map(row=>row.querySelector('span')?.textContent.trim()||row.textContent.trim().replace(/\s+/g,' '))
    }));
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
    expect(geometry.rowLabels).toEqual(expectedRows);
    await page.screenshot({path:path.join(evidenceRoot,file)});
    menuCaptures.push({component:'box',ownerId:await page.evaluate(()=>Main.session.getActiveTab().id),label,provider,
      viewport:{width:320,height:560},file,geometry});
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
    await page.setViewportSize({width:1920,height:1080});
    await page.evaluate(()=>Shared.toolbarOverflow.refresh(document.querySelector('#boxPage:not([hidden]) .workspace-toolbar')));
  };
  const groupedSegments=[[[0,1],[3,4]],[[5,6,7,8,9]]],columnSegments=[[[0,1],[3,4]]];
  const a=await load(true,true);
  await page.locator('#boxLayoutMode').selectOption('superimposed');await ready(page,a);
  await expect(control).not.toBeChecked();
  const prior=await read(page,a);
  await control.check();await ready(page,a);
  await check(page,groupedSegments);
  expect((await read(page,a)).data).toEqual(prior.data);
  await page.locator('#boxSummaryScope').selectOption('category');await ready(page,a);
  await expect(control).toBeDisabled();await expect(page.locator('#boxPlot '+summarySelector)).toHaveCount(0);
  await page.locator('#boxSummaryScope').selectOption('series');await ready(page,a);
  await expect(control).toBeChecked();await check(page,groupedSegments);
  await page.locator('#boxFlipAxes').check();await ready(page,a);
  const before=await check(page,groupedSegments),beforeStyle=await read(page,a);
  const interval=page.locator('#boxPlot g[data-summary] [data-summary-line="1"]').first();
  const intervalWidth=await interval.getAttribute('stroke-width');
  await setWidth(summarySelector,3.1);
  await captureConnectionMenu('Summary connections','summary-connections-320x560.png');
  await clickPaintedSvgTarget(page,interval);
  await captureConnectionMenu('Overlay','overlay-320x560.png',['Scope','Style','Thickness','Pattern','Transparency']);
  await expect.poll(async()=> (await read(page,a)).pointPlot.connectionStyle?.thickness).toBeCloseTo(3.1,5);
  await expect.poll(async()=> (await geometry(page)).paths.map(p=>p.width)).toEqual([3.1,3.1]);
  expect(await interval.getAttribute('stroke-width')).toBe(intervalWidth);
  const first=await read(page,a);expect(first.rawStyle).toEqual(beforeStyle.rawStyle);
  const b=await load(false,false);
  await expect(control).not.toBeChecked();
  await control.check();await ready(page,b);
  await check(page,columnSegments);
  await page.locator('#boxStripObservations').check();await ready(page,b);
  await page.locator('#boxConnectPointsAcrossDatasets').check();await ready(page,b);
  await expect.poll(async()=> (await geometry(page)).raw).toBeGreaterThan(0);
  const summaryWidth=(await geometry(page)).paths[0].width;
  await setWidth(rawSelector,2.4);
  await captureConnectionMenu('Observation connections','observation-connections-320x560.png');
  await expect.poll(async()=> (await read(page,b)).rawStyle?.thickness).toBeCloseTo(2.4,5);
  expect((await geometry(page)).paths[0].width).toBe(summaryWidth);
  const second=await read(page,b);expect(second.pointPlot.connectionStyle).toBeUndefined();
  expect(await read(page,a)).toEqual(first);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(page,a)).toEqual(beforeStyle);
  expect(await read(page,b)).toEqual(second);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(page,a)).toEqual(first);
  await page.evaluate(id=>Main.tabs.activateTab(id),a);await ready(page,a);
  const after=await check(page,groupedSegments);
  expect(after.paths.map(p=>p.width)).toEqual([3.1,3.1]);
  expect(after.paths.map(p=>p.d)).toEqual(before.paths.map(p=>p.d));
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL});
  try{
    const fresh=await context.newPage();await installLocalCdnOverrides(fresh);await fresh.setViewportSize({width:1920,height:1080});
    await fresh.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openWorkspaceArchiveBuffer(fresh,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'box'});
    await waitForDocumentOpenComplete(fresh);
    const ids=await fresh.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
    expect(ids).toHaveLength(2);
    for(const [id,expected,segments] of [[ids[0],first,groupedSegments],[ids[1],second,columnSegments]]){
      await fresh.evaluate(id=>Main.tabs.activateTab(id),id);await ready(fresh,id);
      expect(await read(fresh,id)).toEqual(expected);
      await expect(fresh.locator('#boxConnectSummaries')).toBeChecked();
      await check(fresh,segments);
    }
  }finally{await context.close();}
  fs.writeFileSync(path.join(evidenceRoot,'connections-conditional-ledger.json'),JSON.stringify(menuCaptures,null,2)+'\n');
});
