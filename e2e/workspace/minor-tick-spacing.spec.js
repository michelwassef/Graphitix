'use strict';
const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {COMPONENT_MATRIX,openComponentFromWelcome,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer,parseWorkspaceArchive}=require('../helpers/archiveDriver');

async function assertMinorAppearance(page,component,axis){
  const label=page.locator('.axis-controls-panel__mini-field-label:visible');
  await expect(label).toHaveText('Count');
  await expect(label).toHaveCSS('text-transform','none');
  const marks=page.locator('#'+component.pageId+' svg [data-axis-minor-tick="'+axis+'"]');
  await expect(marks.first()).toBeAttached();
  await expect.poll(()=>marks.evaluateAll(nodes=>nodes.length>0 && nodes.every(node=>{
    const style=getComputedStyle(node);
    const bounds=node.getBoundingClientRect();
    return node.getAttribute('stroke-linecap')==='butt' && style.strokeLinecap==='butt'
      && style.visibility==='visible' && Number.parseFloat(style.strokeWidth)>0
      && Math.max(bounds.width,bounds.height)>0;
  }))).toBe(true);
}

for(const type of ['box','scatter','line','hist','roc','survival']){
  test(type+' minor tick settings belong to an ordinary owner and survive archive reopen',async({page,browser,baseURL},testInfo)=>{
    test.setTimeout(150000);
    const component=COMPONENT_MATRIX.find(c=>c.type===type);
    const axis=type==='scatter'?'x':'y';
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1280,height:850});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const ready=p=>waitForComponentOwnerReady(p,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    const owner=p=>p.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    const read=(p,id=null)=>p.evaluate(({type,axis,id})=>{
      const tabId=id||Main.session.getActiveTab().id;
      const cfg=Components[type].getPayload({tabId}).config.axis;
      const fields=['minorTicks','minorTickSubdivisions','minorTickSpacing'];
      return Object.fromEntries(fields.map(f=>[f,type==='box'?cfg[f]?.[axis]:cfg[f+axis.toUpperCase()]]));
    },{type,axis,id});
    const open=async p=>{
      await p.locator('#'+component.pageId+':not([hidden]) [data-axis-control="1"][data-axis-key="'+axis+'"]').first().dispatchEvent('click');
      const select=p.getByRole('combobox',{name:'Minor tick spacing'});
      await expect(select).toBeVisible();
      return select;
    };
    await ready(page);
    const a=await owner(page);
    const initial=await read(page);
    expect(initial.minorTickSpacing).toBe('auto');
    let select=await open(page);
    expect(await read(page)).toEqual(initial);
    const toggle=page.getByRole('checkbox',{name:'Toggle minor ticks'});
    if(!(await toggle.isChecked())) await toggle.check();
    await expect(select).toBeEnabled();
    await select.selectOption('equal');
    await expect.poll(async()=>(await read(page)).minorTickSpacing).toBe('equal');
    const count=page.getByRole('spinbutton',{name:'Minor ticks per interval'});
    await count.fill('8');
    await count.dispatchEvent('change');
    await expect.poll(async()=>(await read(page)).minorTickSubdivisions).toBe(8);
    await select.selectOption('logarithmic');
    await expect.poll(async()=>(await read(page)).minorTickSpacing).toBe('logarithmic');
    const settings=await read(page);
    expect(settings).toEqual({minorTicks:true,minorTickSubdivisions:8,minorTickSpacing:'logarithmic'});
    await ready(page);
    await assertMinorAppearance(page,component,axis);
    await page.screenshot({path:testInfo.outputPath('minor-tick-spacing.png')});
    await page.keyboard.press('Escape');
    await openComponentFromWelcome(page,component,{loadExample:true});
    await ready(page);
    const b=await owner(page);
    expect(b.id).not.toBe(a.id);
    const other=await read(page);
    expect(other.minorTickSpacing).not.toBe('logarithmic');
    const undo=()=>page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a.id);
    const redo=()=>page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a.id);
    expect(await undo()).toBe(true);
    expect((await read(page,a.id)).minorTickSpacing).toBe('equal');
    expect(await read(page)).toEqual(other);
    if(initial.minorTickSubdivisions!==8){
      expect(await undo()).toBe(true);
      expect((await read(page,a.id)).minorTickSubdivisions).toBe(initial.minorTickSubdivisions);
      expect(await read(page)).toEqual(other);
    }
    expect(await undo()).toBe(true);
    expect((await read(page,a.id)).minorTickSpacing).toBe(initial.minorTickSpacing);
    if(!initial.minorTicks){
      expect(await undo()).toBe(true);
      expect((await read(page,a.id)).minorTicks).toBe(false);
    }
    expect(await read(page)).toEqual(other);
    for(let i=0;i<2+Number(initial.minorTickSubdivisions!==8)+Number(!initial.minorTicks);i++){
      expect(await redo()).toBe(true);
      expect(await read(page)).toEqual(other);
    }
    expect(await read(page,a.id)).toEqual(settings);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'e2e-minor-tick-owner'}),a.id);
    await ready(page);
    expect(await read(page)).toEqual(settings);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=parsed.session.tabs.find(t=>t.archiveRuntimeTabId===a.id);
    expect(type==='box'?saved.payload.config.axis.minorTickSpacing[axis]:saved.payload.config.axis['minorTickSpacing'+axis.toUpperCase()]).toBe('logarithmic');
    const fresh=await browser.newContext({baseURL});
    try{
      const reopened=await fresh.newPage();
      await installLocalCdnOverrides(reopened);
      await reopened.goto('/index.html');
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(reopened);
      const id=await reopened.evaluate(title=>Main.session.workspaceState.tabs.find(t=>t.title===title)?.id,saved.title);
      expect(id).toBeTruthy();
      await reopened.evaluate(id=>Main.tabs.activateTab(id,{reason:'e2e-minor-tick-reopen'}),id);
      await ready(reopened);
      expect(await read(reopened)).toEqual(settings);
      select=await open(reopened);
      await expect(select).toHaveValue('logarithmic');
      await assertMinorAppearance(reopened,component,axis);
      // A real archive synthesized without the new preference must use the
      // historical algorithm, not silently adopt new Auto semantics.
      const legacy=await reopened.evaluate(async ({saved,type})=>{
        const cfg=saved.payload.config.axis;
        if(type==='box') delete cfg.minorTickSpacing;
        else{delete cfg.minorTickSpacingX;delete cfg.minorTickSpacingY;}
        delete saved.archiveRenderCache;
        delete saved.previewMarkup;
        const blob=await Shared.graphArchive.buildArchiveBlob({scope:'workspace',activeIndex:0,useWorker:false,tabs:[saved]});
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      },{saved,type});
      await openWorkspaceArchiveBuffer(reopened,Buffer.from(legacy),{componentType:type});
      await waitForDocumentOpenComplete(reopened);
      await ready(reopened);
      expect(await read(reopened)).toEqual({...settings,minorTickSpacing:null});
      await expect(await open(reopened)).toHaveValue('');
    }finally{await fresh.close();}
  });
}

for(const type of ['pca','pie']){
  test(type+' Cartesian minor tick marks use the shared flat cap',async({page},testInfo)=>{
    const component=COMPONENT_MATRIX.find(c=>c.type===type);
    const axis=type==='pca'?'x':'y';
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1280,height:850});
    await page.goto('/index.html');
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true,timeout:30000});
    await ready();
    if(type==='pie'){
      await page.locator('#pieChartType').selectOption('stacked');
      await ready();
    }
    await page.locator('#'+component.pageId+' [data-axis-control="1"][data-axis-key="'+axis+'"]').first().dispatchEvent('click');
    const toggle=page.getByRole('checkbox',{name:'Toggle minor ticks'});
    await expect(toggle).toBeVisible();
    if(!(await toggle.isChecked())) await toggle.check();
    await ready();
    await assertMinorAppearance(page,component,axis);
    await page.screenshot({path:testInfo.outputPath('minor-tick-caps.png')});
  });
}
