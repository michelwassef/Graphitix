const {test,expect}=require('@playwright/test');
const {installLocalCdnOverrides}=require('../helpers/vendorOverrides');
const {openComponentFromWelcome,clickExpectedExampleButton,waitForDocumentOpenComplete}=require('../helpers/workspaceDriver');
const {waitForComponentOwnerReady}=require('../helpers/contractWaits');
const {buildWorkspaceArchive,openWorkspaceArchiveBuffer}=require('../helpers/archiveDriver');

test('categorical lines follow dataset gaps, flip axes, and stay isolated across history and archive restore',async({page},testInfo)=>{
  test.setTimeout(180000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=id=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const load=async first=>{
    await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first});
    const id=await page.evaluate(()=>window.Main.session.workspaceState.activeTabId);
    await clickExpectedExampleButton(page,'boxLoadExample');
    await ready(id);
    return id;
  };
  const plot=page.locator('#boxPlot svg').first();
  const marks=plot.locator('line[data-box-category-separator="1"]');
  const entries=id=>page.evaluate(id=>window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.axis?.categoricalSeparators||[],id);
  const open=async axis=>{
    await plot.locator('[data-axis-control="1"][data-axis-key="'+axis+'"]').first().dispatchEvent('click');
    const trigger=page.getByRole('button',{name:'Additional lines',exact:true});
    await expect(trigger).toBeVisible();
    if(await trigger.getAttribute('aria-expanded')!=='true')await trigger.click();
    return page.locator('.axis-controls-panel__categorical-separators');
  };
  const activate=async id=>{await page.evaluate(id=>window.Main.tabs.activateTab(id),id);await ready(id);};
  const checkGeometry=async axis=>{
    const coords=await marks.evaluateAll((nodes,axis)=>nodes.map(n=>[
      Number(n.getAttribute(axis+'1')),Number(n.getAttribute(axis+'2'))
    ]),axis);
    expect(coords.every(([a,b])=>Number.isFinite(a)&&a===b)).toBe(true);
  };
  const a=await load(true);
  let editor=await open('x');
  await editor.getByRole('button',{name:'+ Add line',exact:true}).click();
  await ready(a);await expect(marks).toHaveCount(1);
  editor=await open('x');
  await editor.getByRole('button',{name:'+ Add line',exact:true}).click();
  await ready(a);await expect(marks).toHaveCount(2);
  const first=await entries(a);
  expect(first).toHaveLength(2);
  await checkGeometry('x');
  await page.screenshot({path:testInfo.outputPath('separator-editor.png')});
  await page.locator('#boxFlipAxes').check();await ready(a);
  await expect(marks).toHaveCount(2);await checkGeometry('y');
  expect(await entries(a)).toEqual(first);
  await page.locator('#boxFlipAxes').uncheck();await ready(a);
  const b=await load(false);
  await expect(marks).toHaveCount(0);
  editor=await open('x');
  await editor.getByRole('button',{name:'+ Add line',exact:true}).click();await ready(b);
  const second=await entries(b);
  expect(second).toHaveLength(1);expect(await entries(a)).toEqual(first);
  await activate(a);
  await marks.first().dispatchEvent('click');
  const lineToolbar=page.locator('.additional-line-controls-panel');
  await expect(lineToolbar).toBeVisible();
  const pattern=lineToolbar.locator('select').filter({has:page.locator('option[value="dotted"]')});
  await pattern.selectOption('dotted');await ready(a);
  expect((await entries(a))[0].linePattern).toBe('dotted');
  const changed=await entries(a);
  await activate(b);expect(await entries(b)).toEqual(second);
  expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>entries(a)).toEqual(first);
  expect(await entries(b)).toEqual(second);
  expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>entries(a)).toEqual(changed);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='box').map(t=>t.id));
  expect(restored).toHaveLength(2);
  await activate(restored[0]);await expect(marks).toHaveCount(2);expect(await entries(restored[0])).toEqual(changed);
  await activate(restored[1]);await expect(marks).toHaveCount(1);expect(await entries(restored[1])).toEqual(second);
});

test('categorical separators follow structural column transactions and undo deletion',async({page})=>{
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first:true});
  await clickExpectedExampleButton(page,'boxLoadExample');
  const id=await page.evaluate(()=>window.Main.session.workspaceState.activeTabId);
  const ready=()=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const entries=()=>page.evaluate(id=>window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.axis?.categoricalSeparators||[],id);
  await ready();
  const plot=page.locator('#boxPlot svg').first();
  const marks=plot.locator('line[data-box-category-separator="1"]');
  await plot.locator('[data-axis-control="1"][data-axis-key="x"]').first().dispatchEvent('click');
  const trigger=page.getByRole('button',{name:'Additional lines',exact:true});
  await trigger.click();
  const editor=page.locator('.axis-controls-panel__categorical-separators');
  await editor.getByRole('button',{name:'+ Add line',exact:true}).click();
  await ready();
  const original=await entries();
  expect(original).toMatchObject([{before:[0],after:[1]}]);
  const alter=(action,index)=>page.evaluate(({action,index})=>window.Components.box.__getState().hot.spliceSourceColumns(index,1,action==='insert_col_left'),{action,index});
  expect(await alter('insert_col_left',0)).toBe(true);
  await ready();
  await expect.poll(entries).toMatchObject([{before:[1],after:[2]}]);
  await expect(marks).toHaveCount(1);
  await page.evaluate(()=>window.Components.box.__getState().hot.setDataAtCell(0,1,'Renamed dataset','edit'));
  await ready();
  await expect.poll(entries).toMatchObject([{before:[1],after:[2]}]);
  await expect(marks).toHaveCount(1);
  expect(await alter('remove_col',1)).toBe(true);
  await ready();
  await expect.poll(entries).toEqual([]);
  await expect(marks).toHaveCount(0);
  await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),id);
  await ready();
  await expect.poll(entries).toMatchObject([{before:[1],after:[2]}]);
  await expect(marks).toHaveCount(1);
  await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),id);
  await ready();
  await expect.poll(entries).toEqual([]);
  await expect(marks).toHaveCount(0);
});

test('category gap editor supports entered grouped and single summary layouts',async({page})=>{
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'box',pageId:'boxPage'},{first:true});
  await clickExpectedExampleButton(page,'boxLoadExample');
  for(const layout of ['column','grouped']){
    const schema={layout,datasets:8,format:{version:1,kind:'summary',center:'mean',uncertainty:'sd',sampleSize:true},
      orientation:'rows',...(layout==='grouped'?{conditionsPerGroup:4}:{})};
    expect(await page.evaluate(async schema=>Main.tabs.createIndependentInputTab(Main.session.getActiveTab().id,schema,{rows:1}),schema)).toBe(true);
    const id=await page.evaluate(()=>Main.session.workspaceState.activeTabId);
    const ready=()=>waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    await waitForComponentOwnerReady(page,'box',{expectedTabId:id,requirePublished:false,requireIdle:true,requireMountedRoot:true});
    await clickExpectedExampleButton(page,'boxLoadExample');
    await ready();
    const plot=page.locator('#boxPlot svg').first();
    const marks=plot.locator('line[data-box-category-separator="1"]');
    await plot.locator('[data-axis-control="1"][data-axis-key="x"]').first().dispatchEvent('click');
    const trigger=page.getByRole('button',{name:'Additional lines',exact:true});
    await expect(trigger).toBeVisible();
    if(await trigger.getAttribute('aria-expanded')!=='true')await trigger.click();
    const editor=page.locator('.axis-controls-panel__categorical-separators');
    await editor.getByRole('button',{name:'+ Add line',exact:true}).click();
    await ready();
    await expect(marks).toHaveCount(1);
    const snapshot=await page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id).payload.config.axis.categoricalSeparators,id);
    expect(snapshot).toHaveLength(1);
    if(layout==='grouped'){
      expect(snapshot[0].before.length).toBeGreaterThan(1);
      expect(snapshot[0].after.length).toBeGreaterThan(1);
    }else{
      expect(snapshot[0]).toMatchObject({before:[0],after:[1]});
    }
    await page.locator('#boxFlipAxes').check();
    await ready();
    await expect(marks).toHaveCount(1);
    const [y1,y2]=await marks.first().evaluate(n=>[Number(n.getAttribute('y1')),Number(n.getAttribute('y2'))]);
    expect(y1).toBe(y2);
  }
});
