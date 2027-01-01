'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForOwnerReady}=require('../../test-support/readiness');
const {getComponentByType}=require('../../test-support/componentCatalog');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');

for(const type of ['scatter','line']){
  test(type+' scoped raw transform history stays in the owning graph',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const owner=()=>page.evaluate(()=>Main.session.getActiveTab().id);
    const ready=async id=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    const a=await owner();await ready(a);
    const read=p=>p.evaluate(type=>{
      const tab=Main.session.getActiveTab(),table=Shared.hot.getOwnedTable(tab);
      const manager=table['__'+type+'DataViewsManager'];
      const view=manager.getActiveView();
      return {id:tab.id,active:view.id,views:manager.getViews().map(v=>({id:v.id,title:v.title,
        sourceViewId:v.sourceViewId,options:v.transformOptions,data:v.data})),readOnly:table.__dataViewsReadOnly};
    },type);
    const toolbar=()=>page.locator('#'+type+'Page:not([hidden]) .workspace-toolbar');
    const showData=async()=>{
      await toolbar().getByRole('tab',{name:'Data',exact:true}).click();
      await toolbar().getByRole('button', { name: 'Transform', exact: true }).click();
    };
    await showData();
    const scope=()=>toolbar().getByRole('combobox',{name:'Transform target'});
    await expect(scope()).toBeVisible();
    await expect(scope()).toHaveValue('y');
    const initial=await read(page);
    await scope().selectOption('x');
    await toolbar().locator('#'+type+'TransformLog2p1').click();
    await expect.poll(async()=>(await read(page)).views.length).toBe(2);
    const after=await read(page),view=after.views.find(v=>v.id===after.active);
    const x=type==='scatter'?1:0;
    expect(view.options).toMatchObject({startCol:x,endCol:x,headerRows:1,invalidNumeric:'missing',targetScope:'x'});
    expect(after.readOnly).toBe(true);
    expect(view.data[0]).toEqual(initial.views[0].data[0]);
    let checked=0;
    for(let i=1;i<view.data.length;i++){
      const before=initial.views[0].data[i],row=view.data[i];
      if(!before) continue;
      expect(row.filter((_v,j)=>j!==x)).toEqual(before.filter((_v,j)=>j!==x));
      if(typeof before[x]==='number'&&before[x]>-1){
        expect(row[x]).toBeCloseTo(Math.log2(before[x]+1),10);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
    await ready(a);
    await page.screenshot({path:testInfo.outputPath('x-transform.png')});
    await page.setViewportSize({width:1200,height:850});
    await scope().scrollIntoViewIfNeeded();
    await page.screenshot({path:testInfo.outputPath('x-transform-narrow.png')});
    await page.setViewportSize({width:1920,height:1080});
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
    await expect.poll(async()=>(await read(page)).views.length).toBe(1);
    expect((await read(page)).active).toBe('raw');
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
    await expect.poll(async()=>(await read(page)).active).toBe(view.id);
    expect((await read(page)).views).toEqual(after.views);
    // A user close is also reversible; no obsolete source matrix is restored.
    await page.locator('#'+type+'Page:not([hidden]) .data-view-tabs__close[data-view-id="'+view.id+'"]').click();
    await expect.poll(async()=>(await read(page)).views.length).toBe(1);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
    await expect.poll(async()=>(await read(page)).active).toBe(view.id);
    await openComponentFromWelcome(page,getComponentByType(type),{loadExample:true});
    const b=await owner();expect(b).not.toBe(a);await ready(b);await showData();
    await expect(scope()).toHaveValue('y');
    const sibling=await read(page);
    expect(sibling.views.length).toBe(1);
    // Y-only leaves X untouched, and Multiple commits one pipeline using
    // the same selected scope for all its operations.
    await toolbar().locator('#'+type+'TransformLog10').click();
    await expect.poll(async()=>(await read(page)).views.length).toBe(2);
    const yOnly=await read(page),yView=yOnly.views.find(v=>v.id===yOnly.active);
    expect(yView.options.targetScope).toBe('y');
    expect(yView.data.map(row=>row[x])).toEqual(sibling.views[0].data.map(row=>row[x]));
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),b)).toBe(true);
    await expect.poll(async()=>(await read(page)).views.length).toBe(1);
    await scope().selectOption('xy');
    await toolbar().locator('[data-transform-multi-toggle]').check();
    await toolbar().locator('#'+type+'TransformLog2p1').click();
    await toolbar().locator('#'+type+'TransformLog10').click();
    await toolbar().locator('[data-transform-apply]').click();
    await expect.poll(async()=>(await read(page)).views.length).toBe(2);
    const pipeline=await read(page),pipelineView=pipeline.views.find(v=>v.id===pipeline.active);
    expect(pipelineView.options.targetScope).toBe('xy');
    expect(pipelineView.title).toContain('log2(x+1) + log10(x)');
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),b)).toBe(true);
    await expect.poll(async()=>(await read(page)).views.length).toBe(1);
    await toolbar().locator('[data-transform-multi-toggle]').uncheck();
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(false);
    expect(await read(page)).toEqual(sibling);
    await page.locator('.workspace-tab[data-tab-id="'+a+'"]').click();await ready(a);await showData();
    await expect(scope()).toHaveValue('x');
    expect((await read(page)).views).toEqual(after.views);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const restored=await reopened.evaluate(()=>Main.session.workspaceState.tabs.find(t=>t.payload?.dataViews?.views?.length===2)?.id);
      expect(restored).toBeTruthy();
      await reopened.locator('.workspace-tab[data-tab-id="'+restored+'"]').click();
      await waitForOwnerReady(reopened,{type,expectedTabId:restored,requireIdle:true});
      const result=await read(reopened);
      expect(result.active).toBe(view.id);
      expect(result.views).toEqual(after.views);
    }finally{await fresh.close();}
  });
}
