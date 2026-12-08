const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, parseWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

test('Line marker defaults and per-series paint remain owner-bound and survive reopening', async ({page},testInfo) => {
  test.setTimeout(150_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({width:1920,height:1080});
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const type={type:'line',pageId:'linePage'};
  const ready=id=>waitForComponentOwnerReady(page,'line',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const ownerId=()=>page.evaluate(()=>window.Main.session.getActiveTab().id);
  const read=id=>page.evaluate(id=>{
    const c=window.Main.session.workspaceState.tabs.find(t=>t.id===id).payload.config;
    return {fill:c.markerFillAlpha??null,outline:c.markerOutlineAlpha??null,series:c.seriesStyles||{}};
  },id);
  const load=async(first)=>{
    await openComponentFromWelcome(page,type,{first});
    const id=await ownerId();
    await clickExpectedExampleButton(page,'lineLoadExample');
    await ready(id);
    return id;
  };
  const show=async()=>{
    await page.locator('#linePlot path[data-line-style-role="line"]').first().dispatchEvent('click');
    const toolbar=page.locator('.line-point-controls');
    await expect(toolbar).toBeVisible();
    await toolbar.locator('.additional-line-controls-panel__field--scope select').selectOption('global');
    return toolbar;
  };
  const edit=async(id,fill,outline)=>{
    const toolbar=await show();
    for(const [name,value] of [['Fill transparency',fill],['Outline transparency',outline]]){
      const slider=toolbar.getByRole('slider',{name,exact:true});
      await slider.evaluate((node,value)=>{node.value=String(value);node.dispatchEvent(new Event('input',{bubbles:true}));},value);
      await ready(id);
    }
    await expect.poll(async()=>{const p=await read(id);return [p.fill,p.outline];}).toEqual([fill/100,outline/100]);
    await toolbar.screenshot({path:testInfo.outputPath(id+'-line-symbol-controls.png')});
  };
  const activate=async id=>{await page.evaluate(id=>window.Main.tabs.activateTab(id),id);await ready(id);};
  const paint=()=>page.locator('#linePlot g[data-line-style-role="markers"]').evaluateAll(groups=>groups.flatMap(g=>Array.from(g.querySelectorAll('circle,ellipse,path,polygon,rect'),n=>[n.getAttribute('fill-opacity'),n.getAttribute('stroke-opacity')])));
  const a=await load(true);await edit(a,80,20);
  const first=await read(a);
  await expect.poll(async()=>{const marks=await paint();return marks.length>0&&marks.every(([f,s])=>Math.abs(Number(f)-0.2)<1e-9&&Math.abs(Number(s)-0.8)<1e-9);}).toBe(true);
  const b=await load(false);await edit(b,25,75);
  const second=await read(b);
  expect(await read(a)).toEqual(first);
  await activate(a);
  const toolbar=await show();
  await expect(toolbar.getByRole('slider',{name:'Fill transparency',exact:true})).toHaveValue('80');
  await expect(toolbar.getByRole('slider',{name:'Outline transparency',exact:true})).toHaveValue('20');
  const archive=await buildWorkspaceArchive(page);
  const parsed=await parseWorkspaceArchive(page,archive.base64);
  expect(parsed.session.tabs.filter(t=>t.type==='line').map(t=>[t.payload.config.markerFillAlpha,t.payload.config.markerOutlineAlpha])).toEqual([[0.8,0.2],[0.25,0.75]]);
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'line'});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.type==='line').map(t=>t.id));
  expect(restored).toHaveLength(2);
  await activate(restored[0]);expect(await read(restored[0])).toEqual(first);
  await activate(restored[1]);expect(await read(restored[1])).toEqual(second);
  expect(await read(restored[0])).toEqual(first);
});
