const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, parseWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

for (const type of ['box', 'pca']) {
  test(type + ' independent marker paint, inactive undo and archive fidelity', async ({page}, testInfo) => {
    test.setTimeout(150_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1920,height:1080});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const ready = id => waitForComponentOwnerReady(page,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
    const snapshot = id => page.evaluate(({type,id}) => {
      const p=window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload;
      const c=p.config;
      return { data:p.data, paint:type==='box' ? {global:c.pointGlobalStyle,points:c.pointStyles||{},plots:c.plotStyles||{}} : c.pointStyleScopes };
    },{type,id});
    const load = async first => {
      await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first});
      const id=await page.evaluate(()=>window.Main.session.getActiveTab().id);
      await clickExpectedExampleButton(page,type+'LoadExample');
      await ready(id);
      if(type==='box') {
        await page.locator('#boxGraphType').selectOption('strip');
        await ready(id);
      }
      return id;
    };
    const show = async () => {
      await page.locator('#'+type+'Plot [data-'+type+'-point-interaction]').first().dispatchEvent('click');
      const toolbar=page.locator('.'+type+'-point-controls');
      await expect(toolbar).toBeVisible();
      await toolbar.locator('.additional-line-controls-panel__field--scope select').selectOption('global');
      return toolbar;
    };
    const edit = async (id,name,value) => {
      const slider=(await show()).getByRole('slider',{name,exact:true});
      await slider.evaluate((node,value)=>{node.value=String(value);node.dispatchEvent(new Event('input',{bubbles:true}));},value);
      await ready(id);
      const current=await snapshot(id);
      const key=name==='Fill transparency'?'markerFillAlpha':'markerOutlineAlpha';
      expect(current.paint.global[key]).toBe(value/100);
    };
    const activate=async id=>{await page.evaluate(id=>window.Main.tabs.activateTab(id),id);await ready(id);};
    const a=await load(true);
    await edit(a,'Fill transparency',80);
    const beforeOutline=await snapshot(a);
    await edit(a,'Outline transparency',20);
    const first=await snapshot(a);
    const b=await load(false);
    await edit(b,'Fill transparency',25);
    await edit(b,'Outline transparency',75);
    const second=await snapshot(b);
    expect(await snapshot(a)).toEqual(first);
    expect(await page.evaluate(id=>window.Shared.undoManager.undo({tabId:id}),a)).toBe(true);
    await expect.poll(()=>snapshot(a)).toEqual(beforeOutline);
    expect(await snapshot(b)).toEqual(second);
    expect(await page.evaluate(id=>window.Shared.undoManager.redo({tabId:id}),a)).toBe(true);
    await expect.poll(()=>snapshot(a)).toEqual(first);
    expect(await snapshot(b)).toEqual(second);
    await activate(a);
    const toolbar=await show();
    await expect(toolbar.getByRole('slider',{name:'Fill transparency',exact:true})).toHaveValue('80');
    await expect(toolbar.getByRole('slider',{name:'Outline transparency',exact:true})).toHaveValue('20');
    await toolbar.screenshot({path:testInfo.outputPath(type+'-toolbar.png')});
    await page.locator('#'+type+'Plot svg').first().screenshot({path:testInfo.outputPath(type+'-graph.png')});
    const archive=await buildWorkspaceArchive(page);
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    const saved=parsed.session.tabs.filter(t=>t.type===type).map(t=>{
      const c=t.payload.config;
      return {data:t.payload.data,paint:type==='box'?{global:c.pointGlobalStyle,points:c.pointStyles||{},plots:c.plotStyles||{}}:c.pointStyleScopes};
    });
    expect(saved).toEqual([first,second]);
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await waitForDocumentOpenComplete(page);
    const restored=await page.evaluate(type=>window.Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
    expect(restored).toHaveLength(2);
    await activate(restored[0]); expect(await snapshot(restored[0])).toEqual(first);
    await activate(restored[1]); expect(await snapshot(restored[1])).toEqual(second);
    expect(await snapshot(restored[0])).toEqual(first);
  });
}
