const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { clickExampleButton } = require('../helpers/uiDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive } = require('../helpers/archiveDriver');

const PIE = { type: 'pie', pageId: 'piePage', exampleButtonId: 'pieLoadExample' };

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
    await waitForDocumentOpenComplete(page);
    const ready=()=>waitForComponentOwnerReady(page,'pie',{requirePublished:true,requireIdle:true,requireMountedRoot:true});
    await ready();
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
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
