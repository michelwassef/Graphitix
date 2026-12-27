const { test, expect } = require('@playwright/test');
const {
  COMPONENT_MATRIX,
  openComponentFromWelcome,
  clickExpectedExampleButton,
  waitForDocumentOpenComplete
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const SCATTER = COMPONENT_MATRIX.find(item => item.type === 'scatter');

async function openScatter(page, first) {
  await openComponentFromWelcome(page, SCATTER, { first });
  await page.waitForSelector('#scatterPage:not([hidden])', { timeout: 30_000 });
  await clickExpectedExampleButton(page, SCATTER.exampleButtonId);
  await page.waitForFunction(() => {
    const state = window.Main?.session?.workspaceState;
    const tab = state?.tabs?.find(item => item?.id === state.activeTabId) || null;
    const hot = tab?.type === 'scatter'
      ? window.Shared?.hot?.__tabTablePools?.scatter?.byTab?.[tab.id]?.instance
      : null;
    return !!hot && Array.isArray(hot.getData?.()) && hot.getData().length > 1
      && Array.isArray(tab?.payload?.data) && tab.payload.data.length > 1;
  }, null, { timeout: 90_000 });
}

test('scatter color-scheme application preserves the owner AG Grid and its data', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openScatter(page, true);
  await openScatter(page, false);

  const result = await page.evaluate(async () => {
    const session = window.Main.session;
    const component = window.Main.components.registry.scatter;
    const tab = session.workspaceState.tabs.find(item => item.id === session.workspaceState.activeTabId);
    const before = session.clonePayload(tab.payload);
    const ownerHot = window.Shared?.hot?.__tabTablePools?.scatter?.byTab?.[tab.id]?.instance || null;
    if(!ownerHot) throw new Error(`Missing owner-scoped Scatter grid for ${tab.id}`);
    const beforeData = ownerHot.getData();
    const next = session.clonePayload(before);
    next.config = { ...(next.config || {}), colorScheme: next.config?.colorScheme === 'scientific' ? 'bright' : 'scientific' };
    component.applyColorSchemePayload(next, { tab, tabId: tab.id, reason: 'e2e-color-scheme-grid-isolation' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = window.Shared.workspaceTabs.getMountedRoot(tab.id, 'scatter');
    const wrapper = root?.querySelector('#scatterHotWrapper');
    const container = root?.querySelector('#scatterHot');
    const hot = window.Shared?.hot?.__tabTablePools?.scatter?.byTab?.[tab.id]?.instance || null;
    return {
      wrapperConnected: !!wrapper?.isConnected,
      containerConnected: !!container?.isConnected,
      wrapperWidth: wrapper?.getBoundingClientRect?.().width || 0,
      containerWidth: container?.getBoundingClientRect?.().width || 0,
      sameData: JSON.stringify(hot?.getData?.() || null) === JSON.stringify(beforeData),
      ownerTabId: hot?.__scatterTabId || null,
      tabId: tab.id
    };
  });

  expect(result.wrapperConnected).toBe(true);
  expect(result.containerConnected).toBe(true);
  expect(result.wrapperWidth).toBeGreaterThan(100);
  expect(result.containerWidth).toBeGreaterThan(100);
  expect(result.sameData).toBe(true);
  expect(result.ownerTabId).toBe(result.tabId);
});

// Exercise the exact ordinary global paint owner through the real palette UI,
// including independent owners and a fresh browser context.
test('Scatter palette commits global symbol paint before projection and preserves peer/history/archive', async ({page,browser,baseURL}) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  const ready=(p,id)=>waitForComponentOwnerReady(p,'scatter',{expectedTabId:id,requirePublished:true,requireIdle:true,requireMountedRoot:true});
  const read=(p,id)=>p.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.id===id);
    const session=Components.scatter.__testHooks.getSession(id);
    const keys=['fill','border','borderWidth','alpha','globalShape','markerFillAlpha','markerOutlineAlpha'];
    const pick=c=>Object.fromEntries(keys.map(k=>[k,c?.[k]??null]));
    const active=Main.session.workspaceState.activeTabId===id;
    const live=active?Components.scatter.getPayload({tabId:id}):null;
    return {scheme:tab.payload.config.colorScheme,paint:pick(tab.payload.config),owner:pick(session?.state.styles),
      colors:tab.payload.config.labelColors,styles:tab.payload.config.labelStyles,data:tab.payload.data,
      live:live?pick(live.config):null};
  },id);
  const load=async(first)=>{
    await openComponentFromWelcome(page,SCATTER,{first});
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    await page.evaluate(async()=>{
      const scatter=Components.scatter;
      scatter.__ensureHotForActiveTab().loadData([['Sample','X','Y'],['A',1,2],['A',2,3],['B',3,4],['B',4,5]]);
      await scatter.draw({force:true,reason:'palette-owner-regression'});
    });
    await ready(page,id);return id;
  };
  const activate=async(p,id)=>{await p.evaluate(id=>Main.tabs.activateTab(id),id);await ready(p,id);};
  const stable=({live,...state})=>state;
  const a=await load(true);const originalA=await read(page,a);
  const b=await load(false);const originalB=await read(page,b);
  await activate(page,a);
  const expected=await page.evaluate(()=>{
    const c=Shared.colorSchemes.applyToPayload('scatter',Components.scatter.getPayload(),'colorblind-8').config;
    return {fill:c.fill,border:c.border};
  });
  const picker=page.locator('#scatterPage:not([hidden]) .color-scheme-picker:visible').first();
  await picker.locator('[data-color-scheme-toggle="1"]').click();
  await picker.locator('[data-scheme-id="colorblind-8"]').click();
  const choice=picker.locator('[data-color-scheme-choice="1"]');
  if(await choice.isVisible())await choice.locator('[data-color-scheme-choice-action="replace"]').click();
  await ready(page,a);
  await expect(page.locator('#scatterPage:not([hidden]) select[data-color-scheme-select="1"]')).toHaveValue('colorblind-8');
  const edited=await read(page,a);
  expect(edited.paint).toMatchObject(expected);expect(edited.owner).toMatchObject(expected);expect(edited.live).toMatchObject(expected);
  expect(edited.data).toEqual(originalA.data);expect(stable(await read(page,b))).toEqual(stable(originalB));
  await activate(page,b);expect(await read(page,b)).toEqual(originalB);
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  await expect.poll(async()=> (await read(page,a)).paint).toEqual(originalA.paint);
  expect(await read(page,b)).toEqual(originalB);
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await expect.poll(async()=> (await read(page,a)).paint).toEqual(edited.paint);
  await activate(page,a);expect(await read(page,a)).toEqual(edited);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  const cold=await browser.newContext({baseURL});
  try{
    const p=await cold.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
    await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:'scatter'});
    await waitForDocumentOpenComplete(p);
    const ids=await p.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='scatter').map(t=>t.id));
    expect(ids).toHaveLength(2);
    await activate(p,ids[0]);expect(await read(p,ids[0])).toEqual(edited);
    await activate(p,ids[1]);expect(await read(p,ids[1])).toEqual(originalB);
  }finally{await cold.close();}
});
