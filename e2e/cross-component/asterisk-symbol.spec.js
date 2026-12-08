const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const cases = [
  { type:'box', point:'[data-box-point-interaction]' },
  { type:'scatter', point:'[data-scatter-point-interaction]' },
  { type:'line', point:'[data-line-point-interaction]' },
  { type:'pca', point:'[data-pca-point-interaction]' }
];

test('asterisk uses the ordinary marker picker and survives archive reopen in every marker component', async ({page},testInfo)=>{
  test.setTimeout(180000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=(type,id)=>waitForComponentOwnerReady(page,type,{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const getAsterisks=({type,point})=>page.locator('#'+type+'Plot '+point).evaluateAll(nodes=>nodes.filter(n=>n.tagName.toLowerCase()==='path' && (n.getAttribute('d')?.match(/L/g)||[]).length===23).length);
  const owners=[];
  for(const entry of cases){
    const {type,point}=entry;
    await openComponentFromWelcome(page,{type,pageId:type+'Page',exampleButtonId:type+'LoadExample'},{first:owners.length===0,loadExample:true});
    const id=await page.evaluate(()=>window.Main.session.workspaceState.activeTabId);
    await ready(type,id);
    if(type==='box'){
      await page.locator('#boxGraphType').selectOption('strip');
      await ready(type,id);
    }
    const plot=page.locator('#'+type+'Plot');
    await expect(plot.locator(point).first()).toBeVisible();
    await plot.locator(point).first().dispatchEvent('click');
    const toolbar=page.locator('.font-toolbar-host[data-font-toolbar-scope="'+type+'"]').last();
    await expect(toolbar).toBeVisible();
    const scope=toolbar.locator('.additional-line-controls-panel__field--scope select').first();
    if(await scope.locator('option[value="global"]').count()) await scope.selectOption('global');
    await toolbar.locator('.shared-shape-color-swatch').first().click();
    const picker=page.getByRole('dialog',{name:'Color picker'});
    await expect(picker.getByRole('radio',{name:'Asterisk',exact:true})).toBeVisible();
    await picker.getByRole('radio',{name:'Asterisk',exact:true}).check({force:true});
    await ready(type,id);
    await expect.poll(()=>getAsterisks(entry)).toBeGreaterThan(0);
    await plot.screenshot({path:testInfo.outputPath(type+'-asterisk.png')});
    owners.push({id,...entry});
  }
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'pca'});
  await waitForDocumentOpenComplete(page);
  for(const entry of owners){
    const id=await page.evaluate(type=>window.Main.session.workspaceState.tabs.find(t=>t.type===type)?.id,entry.type);
    expect(id).toBeTruthy();
    await page.evaluate(id=>window.Main.tabs.activateTab(id),id);
    await ready(entry.type,id);
    await expect.poll(()=>getAsterisks(entry)).toBeGreaterThan(0);
  }
});
