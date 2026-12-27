const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { clickExampleButton } = require('../helpers/uiDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive } = require('../helpers/archiveDriver');

const PIE = { type: 'pie', pageId: 'piePage', exampleButtonId: 'pieLoadExample' };

// Native imports can mount an ordinary placeholder before their graph owner
// is published. Capture the actual imported owner, never that placeholder.
async function waitForNativePieOwner(page){
  const handle=await page.waitForFunction(()=>{
    const state=Main.session.workspaceState;
    const tab=Main.session.getActiveTab();
    if(state.prismImportOperation?.active || tab?.type!=='pie' || !tab.prismBinding?.graphId) return false;
    return tab.id;
  },null,{timeout:60000});
  const id=await handle.jsonValue();
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page,'pie',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  return id;
}

test('stack direction preserves data, isolates owners and survives archive reopen', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const ready = () => waitForComponentOwnerReady(page, 'pie', { requirePublished: true, requireIdle: true });
  const read = () => page.evaluate(() => {
    const { data, config } = window.Components.pie.getPayload();
    return { data, order: config.stackOrder, type: config.chartType };
  });
  const activate = async id => {
    await page.evaluate(id => window.Main.tabs.activateTab(id), id);
    await ready();
  };
  await openComponentFromWelcome(page, PIE, { first: true });
  await clickExampleButton(page, PIE, { requireMountedRoot: true });
  await ready();
  const first = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await page.locator('#pieChartType').selectOption('stacked');
  await ready();
  const initial = await read();
  expect(initial.order).toBe('bottom-up');
  await page.locator('#pieStackOrder').selectOption('top-down');
  await ready();
  const changed = await read();
  expect(changed).toEqual({ ...initial, order: 'top-down' });
  await openComponentFromWelcome(page, PIE, { loadExample: true });
  await ready();
  const second = await page.evaluate(() => window.Main.session.getActiveTab().id);
  const sibling = await read();
  expect(sibling.order).toBe('bottom-up');
  await activate(first);
  expect(await read()).toEqual(changed);
  await activate(second);
  expect(await read()).toEqual(sibling);
  const archive = await buildWorkspaceArchive(page);
  const parsed = await parseWorkspaceArchive(page, archive.base64);
  expect(parsed.session.tabs.filter(tab => tab.type === 'pie').map(tab => ({
    order: tab.payload?.config?.stackOrder, type: tab.payload?.config?.chartType
  }))).toEqual([
    { order: 'top-down', type: 'stacked' },
    { order: 'bottom-up', type: 'pie' }
  ]);
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'pie' });
  await waitForDocumentOpenComplete(page);
  const restored = await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(t => t.type === 'pie').map(t => t.id));
  expect(restored).toHaveLength(2);
  // Inactive archive owners may be lazy: check their hydrated payloads.
  await activate(restored[0]);
  expect(await read()).toEqual(changed);
  await expect(page.locator('#pieStackOrder')).toHaveValue('top-down');
  await activate(restored[1]);
  expect(await read()).toEqual(sibling);
});

test('ordinary canonical Pie total visibility preserves owner and archive',async ({page})=>{
  test.setTimeout(120000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=id=>waitForComponentOwnerReady(page,'pie',{expectedTabId:id,requirePublished:true,requireIdle:true});
  const read=id=>page.evaluate(id=>window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.showTotal,id);
  const a=await (async()=>{
    await openComponentFromWelcome(page,PIE,{first:true,loadExample:true});
    return page.evaluate(()=>window.Main.session.getActiveTab().id);
  })();
  await ready(a);
  await page.locator('#pieChartType').selectOption('donut');
  await ready(a);
  await page.locator('#pieShowTotal').check();
  await ready(a);
  expect(await read(a)).toBe(true);
  await expect(page.locator('#pieSvg').getByText(/^Total=/).first()).toBeVisible();
  await openComponentFromWelcome(page,PIE,{loadExample:true});
  const b=await page.evaluate(()=>window.Main.session.getActiveTab().id);
  await ready(b);
  expect(await read(b)).toBe(false);
  expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toBe(false);
  expect(await read(b)).toBe(false);
  expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>read(a)).toBe(true);
  await page.evaluate(id=>window.Main.tabs.activateTab(id),a);
  await ready(a);
  await expect(page.locator('#pieShowTotal')).toBeChecked();
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'pie'});
  await waitForDocumentOpenComplete(page);
  const ids=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='pie').map(t=>t.id));
  expect(await read(ids[0])).toBe(true);
  expect(await read(ids[1])).toBe(false);
  await page.evaluate(id=>window.Main.tabs.activateTab(id),ids[0]);
  await ready(ids[0]);
  await expect(page.locator('#pieShowTotal')).toBeChecked();
  await expect(page.locator('#pieSvg').getByText(/^Total=/).first()).toBeVisible();
});

for(const extension of ['prism','pzfx']){
  test('native ordinary canonical donut total visibility '+extension,async ({page})=>{
    test.setTimeout(90000);
    const fixture=require('node:path').resolve(__dirname,'../../__tests__/fixtures/prism-binary/v10/parts-of-whole/donut.'+extension);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    const id=await waitForNativePieOwner(page);
    const ready=()=>waitForComponentOwnerReady(page,'pie',{requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const read=()=>page.evaluate(()=>Main.session.getActiveTab().payload.config.showTotal);
    const control=page.locator('#pieShowTotal');
    const label=page.locator('#pieSvg').getByText(/^Total=/);
    await expect(page.locator('#pieChartType')).toHaveValue('donut');
    expect(await read()).toBe(true);
    await expect(control).toBeChecked();
    await expect(label.first()).toBeVisible();
    await control.uncheck();
    await ready();
    expect(await read()).toBe(false);
    await expect(label).toHaveCount(0);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await read()).toBe(true);
    await expect(label.first()).toBeVisible();
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id)).toBe(true);
    await ready();
    expect(await read()).toBe(false);
    const archive=await buildWorkspaceArchive(page);
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'pie'});
    await waitForDocumentOpenComplete(page);
    await ready();
    expect(await read()).toBe(false);
    await expect(control).not.toBeChecked();
    await expect(label).toHaveCount(0);
  });
}

test('ordinary outer perimeter is independent of segment borders and survives owner history and cold reopen',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(180000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=(p,id)=>waitForComponentOwnerReady(p,'pie',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read=(p,id)=>p.evaluate(id=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    const c=t.payload.config;
    const svg=document.querySelector('#piePage:not([hidden]) #pieSvg');
    const attrs=(n,keys)=>keys.map(k=>n.getAttribute(k));
    return {data:t.payload.data,enabled:c.outerBorderEnabled,color:c.outerBorderColor,width:c.outerBorderWidth,
      marks:[...svg.querySelectorAll('[data-pie-trace="1"]')].map(n=>attrs(n,['x','y','width','height','fill','stroke','stroke-width'])),
      borders:[...svg.querySelectorAll('[data-pie-outer-border="true"]')].map(n=>({shape:n.localName,
        attrs:attrs(n,['x','y','width','height','fill','stroke','stroke-width','pointer-events'])})),
      totals:[...svg.querySelectorAll('[data-pie-total-label="1"]')].map(n=>attrs(n,['x','y','text-anchor']).concat(n.textContent)),
      legend:[...svg.querySelectorAll('[data-legend-swatch="1"]')].map(n=>attrs(n,['data-legend-key','fill']))};
  },id);
  const activate=async(p,id)=>{await p.evaluate(id=>Main.tabs.activateTab(id),id);await ready(p,id);};
  const format=async(p)=>{
    const root=p.locator('#piePage:not([hidden])');
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('tab',{name:'Format',exact:true}).click();
    const panel=root.locator('[data-pie-perimeter-panel]:visible');
    await expect(panel).toBeVisible();
    return panel;
  };
  await openComponentFromWelcome(page,PIE,{first:true,loadExample:true});
  const a=await page.evaluate(()=>Main.session.getActiveTab().id);await ready(page,a);
  await page.locator('#pieChartType').selectOption('stacked');await ready(page,a);
  await page.locator('#pieShowTotal').check();await ready(page,a);
  const before=await read(page,a);
  expect(before.enabled).toBe(false);expect(before.borders).toHaveLength(0);
  let panel=await format(page);
  await panel.getByRole('checkbox',{name:'Show outer border'}).check();await ready(page,a);
  const shown=await read(page,a);
  expect(shown.enabled).toBe(true);expect(shown.width).toBe(1);
  panel=await format(page);
  await panel.getByRole('button',{name:'Outer border color',exact:true}).click();
  const picker=page.locator('.shared-color-picker[data-visible="1"]');
  const hex=picker.locator('.shared-color-picker__hex-input');
  await hex.fill('#0072b2');await hex.press('Enter');await ready(page,a);
  expect((await read(page,a)).color.toLowerCase()).toBe('#0072b2');
  await page.keyboard.press('Escape');
  panel=await format(page);
  const width=panel.getByRole('spinbutton',{name:'Outer border width'});
  await width.fill('3');await width.press('Tab');await ready(page,a);
  const edited=await read(page,a);
  expect(edited.width).toBe(3);
  expect(edited.marks).toEqual(before.marks);expect(edited.data).toEqual(before.data);
  expect(edited.legend).toEqual(before.legend);expect(edited.totals).toEqual(before.totals);
  const xs=[...new Set(edited.marks.map(m=>m[0]))];
  expect(edited.borders).toHaveLength(xs.length);
  for(const border of edited.borders){
    const [x,y,w,h,fill,stroke,sw,pointer]=border.attrs;
    const segments=edited.marks.filter(m=>m[0]===x);
    expect(border.shape).toBe('rect');
    expect(w).toBe(segments[0][2]);
    expect(Number(y)).toBeCloseTo(Math.min(...segments.map(m=>Number(m[1]))),8);
    expect(Number(h)).toBeCloseTo(segments.reduce((n,m)=>n+Number(m[3]),0),8);
    expect([fill,stroke.toLowerCase(),pointer]).toEqual(['none','#0072b2','none']);
    expect(Number(sw)).toBeGreaterThan(0);
  }
  await page.screenshot({path:testInfo.outputPath('outer-perimeter-desktop.png')});
  await openComponentFromWelcome(page,PIE,{loadExample:true});
  const b=await page.evaluate(()=>Main.session.getActiveTab().id);await ready(page,b);
  const peer=await read(page,b);expect(peer.enabled).toBe(false);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.outerBorderWidth,a)).toBe(1);
  expect(await read(page,b)).toEqual(peer);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await activate(page,a);expect(await read(page,a)).toEqual(edited);
  const cache=await page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
    const cache=Components.pie.captureRenderCache({tabId:id});
    const old={...cache,__graphitixRenderCache:{...cache.__graphitixRenderCache}};
    delete old.__graphitixRenderCache.stackedPerimeter;
    const meta={tabId:id,payload:tab.payload};
    return {current:Components.pie.canRestoreRenderCache(cache,meta),old:Components.pie.canRestoreRenderCache(old,meta)};
  },a);
  expect(cache).toEqual({current:true,old:false});
  await page.setViewportSize({width:1280,height:800});panel=await format(page);
  await expect(panel.getByRole('spinbutton',{name:'Outer border width'})).toHaveValue('3');
  await page.screenshot({path:testInfo.outputPath('outer-perimeter-narrow.png')});
  await ready(page,a);const final=await read(page,a);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const cold=await browser.newContext({baseURL,viewport:{width:1280,height:800}});
  try{
    const p=await cold.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
    await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'pie'});
    await waitForDocumentOpenComplete(p);
    const ids=await p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='pie').map(t=>t.id));
    await activate(p,ids[0]);expect(await read(p,ids[0])).toEqual(final);
    panel=await format(p);await expect(panel.getByRole('checkbox',{name:'Show outer border'})).toBeChecked();
    await expect(panel.getByRole('spinbutton',{name:'Outer border width'})).toHaveValue('3');
    await panel.getByRole('checkbox',{name:'Show outer border'}).uncheck();await ready(p,ids[0]);
    expect((await read(p,ids[0])).borders).toHaveLength(0);
    await activate(p,ids[1]);expect((await read(p,ids[1])).enabled).toBe(false);
  }finally{await cold.close();}
});

test('native stacked perimeter ordinary Format edits export a faithful native copy',async({page},testInfo)=>{
  test.setTimeout(120000);
  const fs=require('node:fs/promises'),path=require('node:path'),Zip=require('jszip'),zlib=require('node:zlib');
  const binary=require('../../js/shared/prismBinary.js');
  const {installPrismCopyProbe,exportPrismCopy}=require('../helpers/prismCopyDriver');
  const fixture=path.resolve(__dirname,'../../__tests__/fixtures/prism-binary/v10/parts-of-whole/stacked.prism');
  const original=await fs.readFile(fixture);
  await installLocalCdnOverrides(page);await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const id=await waitForNativePieOwner(page);
  const ready=()=>waitForComponentOwnerReady(page,'pie',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const root=page.locator('#piePage:not([hidden])');
  const format=async()=>{
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('tab',{name:'Format',exact:true}).click();
    const panel=root.locator('[data-pie-perimeter-panel]:visible');await expect(panel).toBeVisible();return panel;
  };
  const graphId=await page.evaluate(()=>Main.session.getActiveTab().prismBinding.graphId);
  const member='graphs/'+graphId+'/data.bin';
  const inspect=async bytes=>{
    const zip=await Zip.loadAsync(bytes,{checkCRC32:true});
    const info=await binary.inspect(await zip.file(member).async('uint8array'),x=>zlib.inflateSync(x));
    return {zip,info};
  };
  const baseline=await inspect(original);
  expect(baseline.info.pieBorder.outer.enabled).toBe(true);
  expect(baseline.info.pieBorder.inner.enabled).toBe(false);
  let panel=await format();
  await panel.getByRole('button',{name:'Outer border color',exact:true}).click();
  const hex=page.locator('.shared-color-picker[data-visible="1"] .shared-color-picker__hex-input');
  await hex.fill('#0072b2');await hex.press('Enter');await ready();await page.keyboard.press('Escape');
  panel=await format();
  const width=panel.getByRole('spinbutton',{name:'Outer border width'});
  // The writer uses the measured native stroke calibration, not 96/72 DPI.
  // Exercise an exact representable 3 pt width through the ordinary input.
  const nativeWidth=await page.evaluate(()=>Shared.prismCapabilities.strokeWidthToCssPixels(3));
  await width.fill(String(nativeWidth));await width.press('Tab');await ready();
  const save=async()=>{
    await installPrismCopyProbe(page,'stackBorderCopy',original.toString('base64'),path.basename(fixture));
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Save changes',exact:true}).getByRole('button',{name:'Export Prism copy',exact:true})).toBeEnabled({timeout:30000});
    return exportPrismCopy(page,'stackBorderCopy');
  };
  const candidate=await save(),after=await inspect(candidate);
  expect(after.info.pieBorder.outer).toMatchObject({enabled:true,color:{hex:'#0072b2'},thickness:{points:3,automatic:false}});
  expect(after.info.pieBorder.inner).toEqual(baseline.info.pieBorder.inner);
  expect(after.info.pieSlices).toEqual(baseline.info.pieSlices);
  expect(after.info.axisGeometry).toEqual(baseline.info.axisGeometry);
  expect(after.info.partsOfWholeGraphType).toBe(baseline.info.partsOfWholeGraphType);
  expect(after.info.pieDisplayFlags).toEqual(baseline.info.pieDisplayFlags);
  const unchanged=Object.keys(baseline.zip.files).filter(k=>!baseline.zip.files[k].dir&&k!==member);
  expect(Object.keys(after.zip.files).sort()).toEqual(Object.keys(baseline.zip.files).sort());
  for(const key of unchanged) expect(await after.zip.file(key).async('nodebuffer'),key).toEqual(await baseline.zip.file(key).async('nodebuffer'));
  expect(await fs.readFile(fixture)).toEqual(original);
  await fs.writeFile(testInfo.outputPath('stack-perimeter-actual.prism'),candidate);
  panel=await format();await panel.getByRole('checkbox',{name:'Show outer border'}).uncheck();await ready();
  await expect(root.locator('#pieSvg [data-pie-outer-border="true"]')).toHaveCount(0);
  const hidden=await save(),disabled=await inspect(hidden);
  expect(disabled.info.pieBorder.outer).toMatchObject({enabled:false,color:{hex:'#0072b2'},thickness:{points:3,automatic:false}});
  expect(disabled.info.pieBorder.inner).toEqual(baseline.info.pieBorder.inner);
  expect(disabled.info.pieSlices).toEqual(baseline.info.pieSlices);
  expect(disabled.info.axisGeometry).toEqual(baseline.info.axisGeometry);
  for(const key of unchanged) expect(await disabled.zip.file(key).async('nodebuffer'),key).toEqual(await baseline.zip.file(key).async('nodebuffer'));
  expect(await fs.readFile(fixture)).toEqual(original);
  await fs.writeFile(testInfo.outputPath('stack-perimeter-off-actual.prism'),hidden);
});

test('actual and desktop-resaved stacked perimeter copies reimport into ordinary owner controls',async({page},testInfo)=>{
  test.setTimeout(150000);
  const fs=require('node:fs/promises'),path=require('node:path');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_STACK_PERIMETER_REIMPORT'),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires actual and desktop-resaved stack perimeter copies.');
  const root=path.resolve(process.env.GRAPHITIX_PRISM_STACK_PERIMETER_REIMPORT);
  const actualRoot=path.join(root,'native-copy-2');
  const dir=path.join(actualRoot,(await fs.readdir(actualRoot)).find(name=>name.includes('chromium')));
  const files=[['on',path.join(dir,'stack-perimeter-actual.prism')],['on',path.join(root,'native-desktop/on-resaved.prism')],
    ['off',path.join(dir,'stack-perimeter-off-actual.prism')],['off',path.join(root,'native-desktop/off-resaved.prism')]];
  await installLocalCdnOverrides(page);
  const scenes=[];
  for(const [state,file] of files){
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    const id=await waitForNativePieOwner(page);
    const expectedWidth=await page.evaluate(()=>Shared.prismCapabilities.strokeWidthToCssPixels(3));
    const scene=await page.evaluate(id=>{
      const c=Main.session.workspaceState.tabs.find(tab=>tab.id===id).payload.config;
      const svg=document.querySelector('#piePage:not([hidden]) #pieSvg');
      const attrs=(n,keys)=>keys.map(k=>n.getAttribute(k));
      return {enabled:c.outerBorderEnabled,color:c.outerBorderColor.toLowerCase(),width:c.outerBorderWidth,
        data:Components.pie.getPayload({tabId:id}).data,
        segments:[...svg.querySelectorAll('[data-pie-trace-mode="stacked"]')].map(n=>attrs(n,['x','y','width','height','fill','stroke','stroke-width'])),
        perimeter:[...svg.querySelectorAll('[data-pie-outer-border="true"]')].map(n=>attrs(n,['x','y','width','height','fill','stroke','stroke-width'])),
        totals:[...svg.querySelectorAll('[data-pie-total-label="1"]')].map(n=>attrs(n,['x','y','text-anchor']).concat(n.textContent))};
    },id);
    expect(scene.enabled).toBe(state==='on');expect(scene.color).toBe('#0072b2');expect(scene.width).toBeCloseTo(expectedWidth,8);
    expect(scene.perimeter).toHaveLength(state==='on'?1:0);
    if(state==='on') expect(scene.perimeter[0][5].toLowerCase()).toBe('#0072b2');
    expect(scene.segments.every(mark=>mark[5]===null)).toBe(true);
    scenes.push(scene);
    await page.locator('#piePage:not([hidden])').getByRole('tab',{name:'Format',exact:true}).click();
    const panel=page.locator('[data-pie-perimeter-panel]:visible');
    await expect(panel).toBeVisible();
    if(state==='on') await expect(panel.getByRole('checkbox',{name:'Show outer border'})).toBeChecked();
    else await expect(panel.getByRole('checkbox',{name:'Show outer border'})).not.toBeChecked();
    await expect(panel.getByRole('spinbutton',{name:'Outer border width'})).toHaveValue(String(expectedWidth));
  }
  expect(scenes[0]).toEqual(scenes[1]);expect(scenes[2]).toEqual(scenes[3]);
  expect(scenes[0].segments).toEqual(scenes[2].segments);
  expect(scenes[0].data).toEqual(scenes[2].data);
  expect(scenes[0].totals).toEqual(scenes[2].totals);
  await fs.writeFile(testInfo.outputPath('fresh-perimeter-scenes.json'),JSON.stringify(scenes));
});

test('ordinary stack width edits preserve category centers, owner isolation, history and archive',async({page,browser,baseURL},testInfo)=>{
  test.setTimeout(150000);
  await installLocalCdnOverrides(page);await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=(p,id)=>waitForComponentOwnerReady(p,'pie',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read=(p,id)=>p.evaluate(id=>{
    const t=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    const svg=document.querySelector('#piePage:not([hidden]) #pieSvg'),box=svg.closest('.svgbox');
    const marks=[...svg.querySelectorAll('[data-pie-trace-mode="stacked"]')].map(n=>({
      x:Number(n.getAttribute('x')),y:Number(n.getAttribute('y')),w:Number(n.getAttribute('width')),
      h:Number(n.getAttribute('height')),fill:n.getAttribute('fill')
    }));
    return {data:t.payload.data,fraction:t.payload.config.stackWidthFraction??null,
      plot:[Number(box.dataset.cartesianPlotX),Number(box.dataset.cartesianPlotWidth),Number(box.dataset.cartesianPlotHeight)],
      marks,totals:[...svg.querySelectorAll('[data-pie-total-label="1"]')].map(n=>({x:Number(n.getAttribute('x')),text:n.textContent}))};
  },id);
  const activate=async(p,id)=>{await p.evaluate(id=>Main.tabs.activateTab(id),id);await ready(p,id);};
  const format=async(p)=>{
    const root=p.locator('#piePage:not([hidden])');
    await root.getByRole('tab',{name:'General',exact:true}).click();
    await root.getByRole('tab',{name:'Format',exact:true}).click();
    const input=root.locator('[data-pie-stack-width-panel]:visible').getByRole('spinbutton',{name:'Stack width (%)'});
    await expect(input).toBeVisible();return input;
  };
  await openComponentFromWelcome(page,PIE,{first:true,loadExample:true});
  const a=await page.evaluate(()=>Main.session.getActiveTab().id);await ready(page,a);
  await page.locator('#pieChartType').selectOption('stacked');await ready(page,a);
  await page.locator('#pieShowTotal').check();await ready(page,a);
  const original=await read(page,a);
  expect(original.fraction).toBeNull();expect(original.totals.length).toBeGreaterThan(1);
  let input=await format(page);await expect(input).toHaveValue('');
  await input.fill('50');await input.press('Tab');await ready(page,a);
  const half=await read(page,a);
  const count=half.totals.length,band=half.plot[1]/count;
  expect(half.fraction).toBe(.5);expect(half.data).toEqual(original.data);
  expect(half.plot).toEqual(original.plot);
  expect(half.marks.map(m=>[m.y,m.h,m.fill])).toEqual(original.marks.map(m=>[m.y,m.h,m.fill]));
  expect(half.totals.map(m=>m.text)).toEqual(original.totals.map(m=>m.text));
  for(let i=0;i<count;i++){
    const center=half.plot[0]+band*(i+.5);
    expect(half.totals[i].x).toBeCloseTo(center,7);
    expect(half.marks.some(m=>Math.abs(m.x+m.w/2-center)<1e-6)).toBe(true);
  }
  expect(half.marks.every(m=>Math.abs(m.w-band*.5)<1e-6)).toBe(true);
  input=await format(page);await input.fill('25');await input.press('Tab');await ready(page,a);
  const quarter=await read(page,a);expect(quarter.fraction).toBe(.25);
  expect(quarter.totals).toEqual(half.totals);
  expect(quarter.marks.every(m=>Math.abs(m.w-band*.25)<1e-6)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('stack-width-desktop.png')});
  await openComponentFromWelcome(page,PIE,{loadExample:true});
  const b=await page.evaluate(()=>Main.session.getActiveTab().id);await ready(page,b);
  expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.stackWidthFraction??null)).toBeNull();
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.stackWidthFraction??null)).toBeNull();
  await activate(page,a);expect(await read(page,a)).toEqual(half);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);await ready(page,a);
  expect(await read(page,a)).toEqual(quarter);
  input=await format(page);await expect(input).toHaveValue('25');
  await input.fill('');await input.press('Tab');await ready(page,a);expect(await read(page,a)).toEqual(original);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);await ready(page,a);
  expect(await read(page,a)).toEqual(quarter);
  const cache=await page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id),cache=Components.pie.captureRenderCache({tabId:id});
    const old={...cache,__graphitixRenderCache:{...cache.__graphitixRenderCache}};delete old.__graphitixRenderCache.stackedWidthGeometry;
    return [Components.pie.canRestoreRenderCache(cache,{tabId:id,payload:tab.payload}),
      Components.pie.canRestoreRenderCache(old,{tabId:id,payload:tab.payload})];
  },a);expect(cache).toEqual([true,false]);
  await page.setViewportSize({width:1280,height:800});input=await format(page);await expect(input).toHaveValue('25');
  await page.screenshot({path:testInfo.outputPath('stack-width-narrow.png')});
  await ready(page,a);const final=await read(page,a);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const context=await browser.newContext({baseURL,viewport:{width:1280,height:800}});
  try{
    const p=await context.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
    await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'pie'});
    await waitForDocumentOpenComplete(p);
    const ids=await p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='pie').map(t=>t.id));
    await activate(p,ids[0]);expect(await read(p,ids[0])).toEqual(final);
    input=await format(p);await expect(input).toHaveValue('25');
    await activate(p,ids[1]);expect(await p.evaluate(()=>Main.session.getActiveTab().payload.config.stackWidthFraction??null)).toBeNull();
  }finally{await context.close();}
});

test('native certified stack width fractions project through ordinary geometry controls',async({page,browser,baseURL})=>{
  test.setTimeout(150000);
  const path=require('node:path');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_STACK_GEOMETRY'),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires desktop-certified stack width variants.');
  await installLocalCdnOverrides(page);
  const read=(p,id)=>p.evaluate(id=>{
      const c=Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config;
      const svg=document.querySelector('#piePage:not([hidden]) #pieSvg'),box=svg.closest('.svgbox');
      const bar=svg.querySelector('[data-pie-trace-mode="stacked"]'),total=svg.querySelector('[data-pie-total-label="1"]');
      const perimeter=svg.querySelector('rect[data-pie-outer-border="true"]');
      return {fraction:c.stackWidthFraction,axisTarget:c.axis.prismAxisTargetPx,frameLayout:c.axis.cartesianFrameLayout,
        x:Number(box.dataset.cartesianPlotWidth),y:Number(box.dataset.cartesianPlotHeight),
        width:Number(bar.getAttribute('width')),center:Number(bar.getAttribute('x'))+Number(bar.getAttribute('width'))/2,
        total:Number(total.getAttribute('x')),borderWidth:Number(perimeter.getAttribute('width'))};
  },id);
  for(const [name,fraction] of [['frac25',.25],['control',.5],['both75',.75]]){
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await page.locator('#welcomeGraphFileInput').setInputFiles(path.join(process.env.GRAPHITIX_PRISM_STACK_GEOMETRY,name+'-resaved.prism'));
    const id=await waitForNativePieOwner(page),scene=await read(page,id);
    expect(scene.fraction).toBe(fraction);expect(scene.axisTarget).toBeNull();expect(scene.frameLayout?.version).toBe(1);
    expect(Math.abs(scene.x-192)).toBeLessThanOrEqual(1.5);expect(Math.abs(scene.y-192)).toBeLessThanOrEqual(1.5);
    expect(scene.width).toBeCloseTo(scene.x*fraction,6);
    expect(scene.borderWidth).toBeCloseTo(scene.width,7);expect(scene.total).toBeCloseTo(scene.center,7);
    await page.locator('#piePage:not([hidden])').getByRole('tab',{name:'Format',exact:true}).click();
    const input=page.locator('[data-pie-stack-width-panel]:visible').getByRole('spinbutton',{name:'Stack width (%)'});
    await expect(input).toHaveValue(String(fraction*100));
    if(name==='control'){
      const ready=(p,id)=>waitForComponentOwnerReady(p,'pie',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
      await input.fill('75');await input.press('Tab');await ready(page,id);
      const edited=await read(page,id);
      expect(edited.fraction).toBe(.75);expect(edited.x).toBe(scene.x);expect(edited.y).toBe(scene.y);
      expect(edited.width).toBeCloseTo(scene.x*.75,6);expect(edited.total).toBeCloseTo(scene.total,7);
      const root=page.locator('#piePage:not([hidden])');
      await root.getByRole('tab',{name:'General',exact:true}).click();
      await root.getByRole('button',{name:'Save changes',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Save changes',exact:true});
      await expect(dialog.getByText(/\/payload\/config\/stackWidthFraction/)).toBeVisible({timeout:30000});
      await expect(dialog.getByRole('button',{name:'Export Prism copy',exact:true,includeHidden:true})).toBeDisabled();
      await expect(dialog.getByRole('button',{name:'Save Graphitix file (.graph)',exact:true})).toBeEnabled();
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
      const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
      const cold=await browser.newContext({baseURL,viewport:page.viewportSize()});
      try{
        const p=await cold.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
        await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'pie'});
        await waitForDocumentOpenComplete(p);
        const owner=await p.evaluate(()=>Main.session.getActiveTab().id);await ready(p,owner);
        expect(await read(p,owner)).toEqual(edited);
        await p.locator('#piePage:not([hidden])').getByRole('tab',{name:'Format',exact:true}).click();
        await expect(p.locator('[data-pie-stack-width-panel]:visible').getByRole('spinbutton',{name:'Stack width (%)'})).toHaveValue('75');
      }finally{await cold.close();}
      expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
      await ready(page,id);expect(await read(page,id)).toEqual(scene);
    }
  }
});

// Totals are an ordinary chart control, not a Prism-only annotation. Check
// the numeric content, independent category labels, geometry and owner life.
test('ordinary stacked totals preserve plot rails, owner history and cold archive', async ({page,browser,baseURL}, testInfo) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1649,height:928});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const data = [['Category','Long control cohort','Long treatment cohort','Long comparison cohort'],['A',40,20,24],['B',58,20,32],['C',10,32,16]];
  const ready = (p,id) => waitForComponentOwnerReady(p,'pie',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read = (p,id) => p.evaluate(id => {
    const t=Main.session.workspaceState.tabs.find(t=>t.id===id);
    const svg=document.querySelector('#piePage:not([hidden]) #pieSvg');
    const config=t.payload.config;
    const rects=[...svg.querySelectorAll('rect[data-pie-trace-mode="stacked"]')].map(r=>['x','y','width','height','fill'].map(k=>r.getAttribute(k)));
    const totals=[...svg.querySelectorAll('[data-pie-total-label="1"]')];
    const svgRect=svg.getBoundingClientRect();
    const barCenters=[...new Set([...svg.querySelectorAll('rect[data-pie-trace-mode="stacked"]')].map(r=>{
      const bounds=r.getBoundingClientRect();return bounds.left+bounds.width/2;
    }))].sort((a,b)=>a-b);
    const railBottom=Math.max(...[...svg.querySelectorAll('rect[data-pie-trace-mode="stacked"],rect[data-pie-outer-border="true"],text[data-font-role="xTick"]')]
      .map(n=>n.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0).map(r=>r.bottom));
    const totalAlignment=totals.map((n,i)=>{
      const bounds=n.getBoundingClientRect();
      return {offset:bounds.left+bounds.width/2-barCenters[i],anchor:n.getAttribute('text-anchor'),rotation:n.getAttribute('transform'),clearance:bounds.top-railBottom};
    });
    const bounds=totals.map(n=>{const r=n.getBoundingClientRect();return {left:r.left-svgRect.left,right:svgRect.right-r.right,top:r.top-svgRect.top,bottom:svgRect.bottom-r.bottom};});
    return {showTotal:config.showTotal,type:config.chartType,data:t.payload.data,rects,
      totals:totals.map(n=>n.textContent),bounds,totalAlignment};
  },id);
  const activate=async(p,id)=>{await p.evaluate(id=>Main.tabs.activateTab(id),id);await ready(p,id);};
  await openComponentFromWelcome(page,PIE,{first:true,loadExample:true});
  const a=await page.evaluate(()=>Main.session.getActiveTab().id);
  await ready(page,a);
  await page.evaluate(({data,id})=>{
    const hot=Shared.hot.__tabTablePools.pie.byTab[id].instance;
    hot.loadData(data,{source:'e2e-stacked-total',suppressSchedule:true});
    Shared.hot.syncOwnerTabPayloadFullData(data,'e2e-stacked-total',{source:'e2e-stacked-total',hotInstance:hot,tabId:id,affectsAnalysis:true});
  },{data,id:a});
  await page.locator('#pieChartType').selectOption('stacked');
  await ready(page,a);
  const control=page.locator('#piePage:not([hidden]) #pieShowTotal');
  await expect(control).toBeVisible({timeout:5000});
  await expect(control).not.toBeChecked();
  const before=await read(page,a);
  expect(before.rects).toHaveLength(9);
  expect(before.totals).toEqual([]);
  await control.check();
  await ready(page,a);
  await expect.poll(async()=> (await read(page,a)).totals).toEqual(['Total=108','Total=72','Total=72']);
  const edited=await read(page,a);
  expect(edited.showTotal).toBe(true);
  expect(edited.data).toEqual(before.data);
  expect(edited.rects).toEqual(before.rects);
  await expect(page.locator('#pieSvg').getByText('Long control cohort',{exact:true})).toBeVisible();
  await expect(page.locator('#pieSvg').getByText('Long treatment cohort',{exact:true})).toBeVisible();
  const verifyBounds = state => state.bounds.forEach(box=>Object.values(box).forEach(n=>expect(n).toBeGreaterThanOrEqual(-1)));
  const verifyCentered = state => {
    expect(state.totalAlignment).toHaveLength(state.totals.length);
    for(const label of state.totalAlignment){
      expect(label.anchor).toBe('middle');
      expect(label.rotation).toBeNull();
      expect(Math.abs(label.offset)).toBeLessThanOrEqual(1);
      expect(label.clearance).toBeGreaterThan(0);
    }
  };
  verifyBounds(edited);
  verifyCentered(edited);
  await page.screenshot({path:testInfo.outputPath('stacked-total-standard.png')});
  await openComponentFromWelcome(page,PIE,{loadExample:true});
  const b=await page.evaluate(()=>Main.session.getActiveTab().id);
  await ready(page,b);
  expect((await read(page,b)).showTotal).toBe(false);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.showTotal,a)).toBe(false);
  expect((await read(page,b)).showTotal).toBe(false);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config.showTotal,a)).toBe(true);
  await activate(page,a);
  await page.setViewportSize({width:1280,height:800});
  await page.evaluate(async()=>{
    const box=document.querySelector('#pieGraphPanel .svgbox');
    Shared.applyResizableBoxSize(box,{width:300,height:box.getBoundingClientRect().height,axis:'both',forceExact:true,preserveAspectLock:false,reason:'e2e-stacked-total-narrow'});
    await Components.pie.draw({reason:'e2e-stacked-total-narrow'});
  });
  await ready(page,a);
  const narrow=await read(page,a);
  expect(narrow.totals).toEqual(edited.totals);
  verifyBounds(narrow);
  verifyCentered(narrow);
  await page.screenshot({path:testInfo.outputPath('stacked-total-narrow.png')});
  const final=await read(page,a);
  expect(final.totals).toEqual(edited.totals);
  expect(final.data).toEqual(before.data);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const cold=await browser.newContext({baseURL,viewport:{width:1280,height:800}});
  try {
    const p=await cold.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
    await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'pie'});
    await waitForDocumentOpenComplete(p);
    const ids=await p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='pie').map(t=>t.id));
    expect(ids).toHaveLength(2);
    await activate(p,ids[0]);
    const reopened=await read(p,ids[0]);
    const {bounds,totalAlignment,...scene}=reopened;
    const {bounds:previousBounds,totalAlignment:previousAlignment,...previousScene}=final;
    verifyCentered(reopened);
    expect(totalAlignment).toHaveLength(previousAlignment.length);
    expect(scene).toEqual(previousScene);
    verifyBounds(reopened);
    expect(bounds).toHaveLength(previousBounds.length);
    await expect(p.locator('#pieShowTotal')).toBeChecked();
    await activate(p,ids[1]);expect((await read(p,ids[1])).showTotal).toBe(false);
  } finally {await cold.close();}
});

for(const extension of ['prism','pzfx']){
  test('native stacked total maps to ordinary Pie owner '+extension,async({page})=>{
    test.setTimeout(90000);
    const fixture=require('node:path').resolve(__dirname,'../../__tests__/fixtures/prism-binary/v10/parts-of-whole/stacked.'+extension);
    await installLocalCdnOverrides(page);await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    const id=await waitForNativePieOwner(page);
    const ready=()=>waitForComponentOwnerReady(page,'pie',{requirePublished:true,requireIdle:true,requireMountedRoot:true});
    await expect(page.locator('#pieChartType')).toHaveValue('stacked');
    const control=page.locator('#pieShowTotal'),total=page.locator('#pieSvg [data-pie-total-label="1"]');
    await expect(control).toBeVisible();await expect(control).toBeChecked();
    await expect(total).toHaveText('Total=61');
    if(extension==='prism'){
      const perimeter=page.locator('#pieSvg rect[data-pie-outer-border="true"]');
      await expect(perimeter).toHaveCount(1);
      await expect(perimeter).toHaveAttribute('stroke','#000000');
      await expect(perimeter).toHaveAttribute('fill','none');
      const scene=await perimeter.evaluate(n=>({strokeWidth:Number(n.getAttribute('stroke-width')),
        independent:[...n.ownerSVGElement.querySelectorAll('rect[data-pie-trace-mode="stacked"]')].every(e=>!e.hasAttribute('stroke'))}));
      expect(scene.strokeWidth).toBeGreaterThan(0);expect(scene.independent).toBe(true);
    }
    const alignment=await total.evaluate(n=>{
      const svg=n.ownerSVGElement,bar=svg.querySelector('rect[data-pie-trace-mode="stacked"]');
      const text=n.getBoundingClientRect(),segment=bar.getBoundingClientRect();
      const all=[...svg.querySelectorAll('rect[data-pie-trace-mode="stacked"],rect[data-pie-outer-border="true"]')];
      const bottom=Math.max(...all.map(mark=>{const b=mark.getBBox();return b.y+b.height+Number(mark.getAttribute('stroke-width')||0)/2;}));
      return {offset:text.left+text.width/2-segment.left-segment.width/2,anchor:n.getAttribute('text-anchor'),rotation:n.getAttribute('transform'),clearance:n.getBBox().y-bottom};
    });
    expect(alignment.anchor).toBe('middle');
    expect(alignment.rotation).toBeNull();
    expect(Math.abs(alignment.offset)).toBeLessThanOrEqual(1);
    expect(alignment.clearance).toBeGreaterThan(2);
    const cache=await page.evaluate(id=>{
      const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
      const cache=Components.pie.captureRenderCache({tabId:id});
      const legacy={...cache,__graphitixRenderCache:{...cache?.__graphitixRenderCache}};
      delete legacy.__graphitixRenderCache.stackedTotalLabels;
      const previous={...cache,__graphitixRenderCache:{...cache?.__graphitixRenderCache,stackedTotalLabels:'series-label-v3'}};
      const restoreMeta={tabId:id,payload:tab.payload};
      return {marker:cache?.__graphitixRenderCache?.stackedTotalLabels,
        acceptsCurrent:Components.pie.canRestoreRenderCache(cache,restoreMeta),
        acceptsLegacy:Components.pie.canRestoreRenderCache(legacy,restoreMeta),
        acceptsMisaligned:Components.pie.canRestoreRenderCache(previous,restoreMeta)};
    },id);
    expect(cache).toEqual({marker:'series-label-v4',acceptsCurrent:true,acceptsLegacy:false,acceptsMisaligned:false});
    await control.uncheck();await ready();await expect(total).toHaveCount(0);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id)).toBe(true);
    await ready();await expect(total).toHaveText('Total=61');
    expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.showTotal)).toBe(true);
  });
}
