const { clickPaintedSvgTarget } = require('../helpers/svgGeometry');
const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const COMPONENTS = [
  { type: 'roc', pageId: 'rocPage', exampleButtonId: 'rocLoadExample', plotId: 'rocPlot' },
  { type: 'survival', pageId: 'survivalPage', exampleButtonId: 'survivalLoadExample', plotId: 'survivalPlot' }
];

async function waitForOwner(page, component) {
  await waitForComponentOwnerReady(page, component.type, {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 60_000
  });
}

for (const type of ['line', 'scatter']) {
  test(`${type} ordinary legend commits authored paint only after admission and reopens exact history result`, async ({ page, browser, baseURL }) => {
    test.setTimeout(180_000);
    const viewport = { width: 1440, height: 900 };
    await installLocalCdnOverrides(page);
    await page.setViewportSize(viewport);
    await page.goto('/index.html');
    const component = { type, pageId: `${type}Page` };
    const ready = p => waitForComponentOwnerReady(p,component.type,{requireMountedRoot:true,requirePublished:true,requireIdle:true});
    const snapshot = (p,id) => p.evaluate(({type,id}) => {
      const {payload:p} = Main.session.workspaceState.tabs.find(tab=>tab.id===id);
      const c=p.config;
      return {data:p.data,stats:p.stats??c.stats,colors:c.labelColors||{},
        shapes:type==='line'?c.groupShapes:c.labelShapes||{},styles:type==='line'?c.seriesStyles||{}:c.labelStyles||{}};
    },{type,id});
    const swatches = p => p.locator(`#${type}Page:not([hidden]) #${type}Plot ${type==='line'?'[data-legend-marker]':'[data-legend-swatch="1"]'}[data-legend-key]`);
    const scene = p => swatches(p).evaluateAll(nodes=>nodes.map(n=>[n.dataset.legendKey,n.tagName,n.getAttribute('fill')?.toUpperCase(),n.getAttribute('d')]));
    const load = async first => {
      await openComponentFromWelcome(page,component,{first});
      expect(await page.evaluate(type=>{
        const c=Components[type];
        const accepted=c.__ensureHotForActiveTab().loadData(type==='line'?[['X','A','B'],[1,2,5],[2,3,6],[3,4,8]]:
          [['Sample','X','Y'],['A',1,2],['A',2,3],['B',3,4],['B',4,5]],{source:'edit',recordUndo:true});
        c.draw();
        return accepted!==false;
      },type)).toBe(true);
      await ready(page);
      await expect(swatches(page)).toHaveCount(2);
      await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().payload.data[0].slice(0,3))).toEqual(type==='line'?['X','A','B']:['Sample','X','Y']);
      // Checkpoint the populated fixture's initial scientific context, not a
      // pending publication from the preceding grid replacement. All gesture
      // and replay assertions below read only the stored payload.
      await page.evaluate(()=>Main.session.persistActiveTabState(Main.session.getActiveTab(),{reason:'legend-fixture-checkpoint',captureLivePayload:true}));
      await ready(page);
      await expect.poll(()=>page.evaluate(type=>{
        const p=Main.session.getActiveTab().payload;
        const stats=p.stats??p.config.stats;
        return type==='line'?stats.signature:stats.contextSignature;
      },type)).toEqual(expect.any(String));
      return page.evaluate(()=>Main.session.getActiveTab().id);
    };
    const id=await load(true),before=await snapshot(page,id),initialScene=await scene(page);
    const key=initialScene[0][0];
    expect(before.colors).not.toHaveProperty(key);
    const history=()=>page.evaluate(id=>({history:Shared.undoManager.getTabHistoryInfo(id),revision:Main.session.workspaceState.tabs.find(t=>t.id===id).userRevision}),id);
    const start=await history();
    const picker=page.getByRole('dialog',{name:'Color picker'});
    const hex=picker.getByRole('textbox',{name:'Enter a hex color'});
    const open=async()=>{await clickPaintedSvgTarget(page,swatches(page).first());await expect(picker).toBeVisible();};
    const choose=async color=>{await hex.fill(color);await hex.press('Enter');};
    await open();const inherited=await hex.inputValue();
    expect(await history()).toEqual(start);
    await page.evaluate(type=>{
      const session=Main.session,original=session.commitTabPayload;
      session.commitTabPayload=function(tab,payload,opts){
        if(opts?.reason===type+'-legend-color') return false;
        return original.apply(this,arguments);
      };
      window.__restoreLegendAdmission=()=>{session.commitTabPayload=original;};
    },type);
    try{
      await choose('#ABCDEF');await expect(hex).toHaveValue(inherited);
      expect(await snapshot(page,id)).toEqual(before);expect(await history()).toEqual(start);
      expect(await scene(page)).toEqual(initialScene);
    }finally{await page.evaluate(()=>window.__restoreLegendAdmission());}
    await choose(inherited);await page.keyboard.press('Escape');await ready(page);
    const authored=await snapshot(page,id);
    expect(authored.colors[key].toUpperCase()).toBe(inherited.toUpperCase());
    expect(await scene(page)).toEqual(initialScene);
    expect((await history()).history.stackLength).toBe(start.history.stackLength+1);
    await open();await choose('#ABCDEF');await page.keyboard.press('Escape');await ready(page);
    const painted=await snapshot(page,id),paintedScene=await scene(page);
    expect(painted.colors[key].toUpperCase()).toBe('#ABCDEF');
    expect(paintedScene[0][2].toUpperCase()).toBe('#ABCDEF');
    expect(paintedScene[1]).toEqual(initialScene[1]);
    await open();await picker.locator('[data-shape-value="square"]').click();
    await page.keyboard.press('Escape');await ready(page);
    const shaped=await snapshot(page,id),shapedScene=await scene(page);
    expect(shaped.shapes).not.toEqual(painted.shapes);expect(shapedScene[0]).not.toEqual(paintedScene[0]);
    expect(shapedScene[1]).toEqual(initialScene[1]);
    expect(shaped.data).toEqual(before.data);expect(shaped.stats).toEqual(before.stats);
    expect((await history()).history.labels.slice(start.history.stackLength)).toEqual([`${type}:legend-color`,`${type}:legend-color`,`${type}:legend-shape`]);
    const peer=await load(false),peerBefore=await snapshot(page,peer);
    for(const [phase,expected] of [['undo',painted],['undo',authored],['undo',before],['redo',authored],['redo',painted],['redo',shaped]]){
      expect(await page.evaluate(({phase,id})=>Shared.undoManager[phase]({tabId:id}),{phase,id})).toBe(true);
      await expect.poll(()=>snapshot(page,id)).toEqual(expected);
      expect(await snapshot(page,peer)).toEqual(peerBefore);
    }
    await page.evaluate(id=>Main.tabs.activateTab(id),id);await ready(page);
    expect(await scene(page)).toEqual(shapedScene);
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',payloadMode:'full'});
    const fresh=await browser.newContext({baseURL,viewport});
    try{
      const p=await fresh.newPage();await installLocalCdnOverrides(p);await p.goto('/index.html');
      await openWorkspaceArchiveBuffer(p,Buffer.from(archive.base64,'base64'),{reload:false,componentType:type});
      await waitForDocumentOpenComplete(p);
      const ids=await p.evaluate(type=>Main.session.workspaceState.tabs.filter(t=>t.type===type).map(t=>t.id),type);
      expect(ids).toHaveLength(2);
      await p.evaluate(id=>Main.tabs.activateTab(id),ids[0]);await ready(p);
      expect(await snapshot(p,ids[0])).toEqual(shaped);expect(await scene(p)).toEqual(shapedScene);
      expect(await snapshot(p,ids[1])).toEqual(peerBefore);
    }finally{await fresh.close();}
  });

  test(`${type} ordinary legend explicitly owns the inherited shape and ignores a repeated choice`, async ({page}) => {
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1440,height:900});
    await page.goto('/index.html');
    const component={type,pageId:`${type}Page`};
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true});
    const load=async first=>{
      await openComponentFromWelcome(page,component,{first});
      expect(await page.evaluate(type=>{
        const c=Components[type];
        const accepted=c.__ensureHotForActiveTab().loadData(type==='line'?[['X','A','B'],[1,2,5],[2,3,6],[3,4,8]]:
          [['Sample','X','Y'],['A',1,2],['A',2,3],['B',3,4],['B',4,5]],{source:'edit',recordUndo:true});
        c.draw();
        return accepted!==false;
      },type)).toBe(true);
      await ready();
      await page.evaluate(()=>Main.session.persistActiveTabState(Main.session.getActiveTab(),{reason:'legend-fixture-checkpoint',captureLivePayload:true}));
      await ready();
      return page.evaluate(()=>Main.session.getActiveTab().id);
    };
    const peer=await load(true),id=await load(false);
    const snapshot=tabId=>page.evaluate(({type,tabId})=>{
      const tab=Main.session.workspaceState.tabs.find(t=>t.id===tabId),p=tab.payload;
      return {data:p.data,stats:p.stats??p.config.stats,shapes:type==='line'?p.config.groupShapes:p.config.labelShapes||{},
        history:Shared.undoManager.getTabHistoryInfo(tabId),revision:tab.userRevision};
    },{type,tabId});
    const peerBefore=await snapshot(peer),before=await snapshot(id);
    const swatches=page.locator(`#${type}Page:not([hidden]) #${type}Plot ${type==='line'?'[data-legend-marker]':'[data-legend-swatch="1"]'}[data-legend-key]`);
    await expect(swatches).toHaveCount(2);
    const scene=()=>swatches.evaluateAll(nodes=>nodes.map(n=>[n.dataset.legendKey,n.tagName,n.getAttribute('fill'),n.getAttribute('d')]));
    const inheritedScene=await scene();
    const picker=page.getByRole('dialog',{name:'Color picker'});
    const open=async()=>{await clickPaintedSvgTarget(page,swatches.first());await expect(picker).toBeVisible();};
    await open();
    const selectedShape=picker.locator('[data-shape-value] input[type="radio"]:checked');
    await expect(selectedShape).toHaveCount(1);
    const inheritedShape=await selectedShape.getAttribute('value');
    const choose=async()=>{
      await picker.locator(`[data-shape-value="${inheritedShape}"]`).click();
      await page.keyboard.press('Escape');await ready();
    };
    await choose();
    const authored=await snapshot(id);
    expect(authored.shapes).not.toEqual(before.shapes);
    expect(authored.data).toEqual(before.data);expect(authored.stats).toEqual(before.stats);
    expect(await scene()).toEqual(inheritedScene);
    expect(authored.history.stackLength).toBe(before.history.stackLength+1);
    expect(authored.revision).toBe(before.revision+1);
    expect(await snapshot(peer)).toEqual(peerBefore);
    await open();await choose();
    expect(await snapshot(id)).toEqual(authored);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready();
    expect((await snapshot(id)).shapes).toEqual(before.shapes);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);await ready();
    expect((await snapshot(id)).shapes).toEqual(authored.shapes);
    expect(await scene()).toEqual(inheritedScene);
    expect(await snapshot(peer)).toEqual(peerBefore);
  });
}

async function getLegendSwatch(page, component) {
  const plot = page.locator(`#${component.pageId}:not([hidden]) #${component.plotId}`);
  const swatch = plot.locator('[data-legend-swatch="1"][data-legend-key]').first();
  await expect(swatch).toBeAttached();
  return { plot, swatch };
}

async function readLegendAppearance(plot, key) {
  return plot.evaluate((root, legendKey) => Array.from(root.querySelectorAll('[data-legend-key]'))
    .filter(node => node.dataset.legendKey === legendKey && node.tagName.toLowerCase() !== 'text')
    .map(node => ({
      fill: node.getAttribute('fill'),
      stroke: node.getAttribute('stroke'),
      computedFill: getComputedStyle(node).fill,
      computedStroke: getComputedStyle(node).stroke
    })), key);
}

for (const component of COMPONENTS) {
  test(`${component.type} legend color picker closes on owner change and rejects a stale eyedropper result`, async ({ page }) => {
    test.setTimeout(180_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await waitForOwner(page, component);
    const firstTabId = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
    const firstOwner = await getLegendSwatch(page, component);
    const legendKey = await firstOwner.swatch.getAttribute('data-legend-key');
    expect(legendKey).toBeTruthy();
    const firstAppearance = await readLegendAppearance(firstOwner.plot, legendKey);
    expect(firstAppearance.length).toBeGreaterThan(0);

    await openComponentFromWelcome(page, component, { loadExample: true });
    await waitForOwner(page, component);
    const secondTabId = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
    expect(secondTabId).toBeTruthy();
    expect(secondTabId).not.toBe(firstTabId);

    await page.evaluate(tabId => window.Main.tabs.activateTab(tabId, { reason: 'e2e-legend-picker-owner-open' }), firstTabId);
    await waitForOwner(page, component);
    await page.evaluate(() => {
      window.__legendEyeDropperStarted = false;
      window.__legendEyeDropperResolved = false;
      window.__resolveLegendEyeDropper = color => {
        window.__legendEyeDropperResolved = true;
        window.__resolveLegendEyeDropperValue({ sRGBHex: color });
      };
      window.EyeDropper = class {
        open() {
          window.__legendEyeDropperStarted = true;
          return new Promise(resolve => { window.__resolveLegendEyeDropperValue = resolve; });
        }
      };
    });

    const picker = page.getByRole('dialog', { name: 'Color picker' });
    const firstTrigger = await getLegendSwatch(page, component);
    await clickPaintedSvgTarget(page, firstTrigger.swatch);
    await expect(picker).toBeVisible();
    await picker.locator('.shared-color-picker__eyedropper').click();
    await page.waitForFunction(() => window.__legendEyeDropperStarted === true);

    await page.evaluate(tabId => window.Main.tabs.activateTab(tabId, { reason: 'e2e-legend-picker-owner-close' }), secondTabId);
    await waitForOwner(page, component);
    await expect(picker).toBeHidden();

    const secondOwner = await getLegendSwatch(page, component);
    const secondKey = await secondOwner.swatch.getAttribute('data-legend-key');
    const secondAppearance = await readLegendAppearance(secondOwner.plot, secondKey);
    await clickPaintedSvgTarget(page, secondOwner.swatch);
    await expect(picker).toBeVisible();
    const hex = picker.getByRole('textbox', { name: 'Enter a hex color' });
    const secondPickerColor = await hex.inputValue();
    await page.evaluate(() => window.__resolveLegendEyeDropper('#FF0000'));
    await page.waitForFunction(() => window.__legendEyeDropperResolved === true);
    await expect(hex).toHaveValue(secondPickerColor);
    await expect.poll(() => readLegendAppearance(secondOwner.plot, secondKey)).toEqual(secondAppearance);

    await page.evaluate(tabId => window.Main.tabs.activateTab(tabId, { reason: 'e2e-legend-picker-owner-verify' }), firstTabId);
    await waitForOwner(page, component);
    const restoredFirstOwner = await getLegendSwatch(page, component);
    await expect.poll(() => readLegendAppearance(restoredFirstOwner.plot, legendKey)).toEqual(firstAppearance);
  });
}
