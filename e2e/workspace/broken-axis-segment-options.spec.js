'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {COMPONENT_MATRIX,openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer,parseWorkspaceArchive}=require('../helpers/archiveDriver');

for(const type of ['box','scatter','line']){
  test(type+' segment overrides are ordinary editable owner state and survive reopen',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    const component=COMPONENT_MATRIX.find(c=>c.type===type);
    const axis=type==='scatter'?'x':'y';
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1280,height:850});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const ready=p=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    const owner=p=>p.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    const read=p=>p.evaluate(({type,axis})=>{
      const t=Main.session.getActiveTab();
      return Components[type].getPayload({tabId:t.id}).config.axis.brokenAxis[axis];
    },{type,axis});
    const open=async p=>{
      await p.locator('#'+component.pageId+':not([hidden]) [data-axis-control="1"][data-axis-key="'+axis+'"]').first().dispatchEvent('click');
      const trigger=p.getByRole('button',{name:'Break axis',exact:true});
      await expect(trigger).toBeVisible();
      await trigger.click();
      const dialog=p.getByRole('dialog',{name:'Broken axis settings'});
      await expect(dialog).toBeVisible();
      return dialog;
    };
    await ready(page);
    const a=await owner(page);
    const initial=await read(page);
    let dialog=await open(page);
    expect(await read(page)).toEqual(initial);
    await dialog.getByRole('checkbox',{name:'Enable Broken Axis'}).check();
    const rows=dialog.locator('.axis-controls-panel__segment-row');
    await expect(rows).toHaveCount(2);
    const before=await read(page);
    expect(before.enabled).toBe(true);
    // Enabling and seeding segments is exactly one history entry.
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a.id)).toBe(true);
    await expect.poll(()=>read(page)).toEqual(initial);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a.id)).toBe(true);
    await expect.poll(()=>read(page)).toEqual(before);
    await rows.nth(0).locator('summary').click();
    const field=(i,key)=>rows.nth(i).locator('[data-segment-field="'+key+'"]');
    const edit=async(i,key,value)=>{
      const input=field(i,key);
      await input.fill(String(value));
      await input.dispatchEvent('change');
      await expect.poll(async()=>(await read(page)).segments[i][key]).toBe(value);
    };
    const step=(before.segments[0].end-before.segments[0].start)/2;
    await edit(0,'lengthWeight',5);
    await edit(0,'gapAfterPx',12);
    await edit(0,'tickInterval',step);
    await edit(0,'tickStart',before.segments[0].start);
    await rows.nth(1).locator('summary').click();
    await edit(1,'lengthWeight',95);
    await ready(page);
    const settings=await read(page);
    expect(settings.segments[0]).toMatchObject({lengthWeight:5,gapAfterPx:12,tickInterval:step,tickStart:before.segments[0].start});
    expect(settings.segments[1].lengthWeight).toBe(95);
    await page.screenshot({path:testInfo.outputPath('segment-options.png')});
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await openComponentFromWelcome(page,component,{loadExample:true});
    await ready(page);
    const b=await owner(page);
    expect(b.id).not.toBe(a.id);
    expect(await read(page)).toEqual({enabled:false,segments:[]});
    const other=await read(page);
    // History targeted to A must not project state into mounted owner B.
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a.id)).toBe(true);
    expect(await read(page)).toEqual(other);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a.id)).toBe(true);
    expect(await read(page)).toEqual(other);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'e2e-broken-axis-owner'}),a.id);
    await ready(page);
    expect(await read(page)).toEqual(settings);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=parsed.session.tabs.find(t=>t.archiveRuntimeTabId===a.id);
    expect(saved.payload.config.axis.brokenAxis[axis]).toEqual(settings);
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const id=await reopened.evaluate(title=>Main.session.workspaceState.tabs.find(t=>t.title===title)?.id,saved.title);
      expect(id).toBeTruthy();
      await reopened.evaluate(id=>Main.tabs.activateTab(id,{reason:'e2e-broken-axis-reopen'}),id);
      await ready(reopened);
      expect(await read(reopened)).toEqual(settings);
      const restored=await open(reopened);
      const first=restored.locator('.axis-controls-panel__segment-row').first();
      await expect(first.locator('[data-segment-field="lengthWeight"]')).toHaveValue('5');
      await expect(first.locator('[data-segment-field="gapAfterPx"]')).toHaveValue('12');
    }finally{await fresh.close();}
  });
}
