'use strict';
const { workspaceTabTarget } = require('../helpers/uiDriver');

// SG04: real native files -> Line/Scatter owner controls and visualized SVG,
// same-component tab isolation and .graph recovery. No native writeback.
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { externalFixtureUnavailable } = require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const FIXTURES = path.resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled');
const SCATTER_CASES = [
  { file: 'linear-replicates-individual-1715.prism', legend: false },
  { file: 'scatter-graph.prism', legend: true }
];

async function importGraph(page, file, component){
  const previousIds = new Set(await page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => tab.id)));
  await page.locator('#welcomeGraphFileInput').setInputFiles(path.join(FIXTURES, file));
  await expect.poll(() => page.evaluate(ids => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome && !ids.includes(tab.id)).map(tab => tab.type), [...previousIds]),
  { timeout: 60_000 }).toContain(component);
  const id = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
  await waitForComponentOwnerReady(page, component,
    { tabId: id, requireIdle: true, requireMountedRoot: true });
  return id;
}

async function activate(page, id, component){
  if(await page.evaluate(() => window.Main.session.workspaceState.activeTabId) !== id){
    const tab = await workspaceTabTarget(page, id);
    await tab.hover();
    await tab.click();
  }
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.activeTabId)).toBe(id);
  await waitForComponentOwnerReady(page, component,
    { tabId: id, requireIdle: true, requireMountedRoot: true });
}

async function readScatter(page){
  return page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    const owner = window.Components.scatter.__testHooks.getSession(tab.id);
    const read = id => document.querySelector(`#${id}`)?.checked;
    return {
      id: tab.id,
      title: tab.title,
      legend: read('scatterShowLegend'),
      grid: read('scatterShowGrid'),
      frame: read('scatterShowFrame'),
      payload: {
        legend: tab.payload?.config?.showLegend,
        grid: tab.payload?.config?.showGrid,
        frame: tab.payload?.config?.showFrame,
        userOverride: tab.payload?.config?.legendUserOverride,
        autoHidden: tab.payload?.config?.legendAutoHidden
      },
      owner: {
        userOverride: owner?.cache?.controlsRuntime?.legendUserOverride,
        autoHidden: owner?.cache?.controlsRuntime?.legendAutoHidden
      },
      svg: !!document.querySelector('#scatterPlot svg'),
      plotKeys: Object.keys(owner?.state?.styles?.labelStyles || {})
    };
  });
}

function assertScatter(actual, expected){
  expect(actual.svg).toBe(true);
  expect(actual.legend).toBe(expected.legend);
  expect(actual.grid).toBe(false);
  expect(actual.frame).toBe(false);
  expect(actual.payload).toEqual({
    legend: expected.legend, grid: false, frame: false,
    userOverride: true, autoHidden: false
  });
  expect(actual.owner.userOverride).toBe(true);
  expect(actual.owner.autoHidden).toBe(false);
}

test('Scatter native legend visibility and marker ownership isolate and survive .graph reopening', async ({page}) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const ids = [];
  const observed = [];
  for(const [index, fixture] of SCATTER_CASES.entries()){
    if(index) await page.locator('#addWorkspaceTab').click();
    ids.push(await importGraph(page, fixture.file, 'scatter'));
    const state = await readScatter(page);
    assertScatter(state, fixture);
    expect(state.plotKeys.length).toBeGreaterThan(0);
    observed.push(state);
  }
  expect(ids[0]).not.toBe(ids[1]);
  for(const [index, fixture] of SCATTER_CASES.entries()){
    await activate(page, ids[index], 'scatter');
    const state = await readScatter(page);
    assertScatter(state, fixture);
    expect(state.plotKeys).toEqual(observed[index].plotKeys);
  }
  const archive = await buildWorkspaceArchive(page,
    { scope: 'workspace', reason: 'sg04-prism-xy-presentation' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'),
    { componentType: 'scatter' });
  const reopened = await page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'scatter').map(tab => ({id:tab.id, title:tab.title})));
  expect(reopened).toHaveLength(2);
  // Native graph titles, including collision suffixes, are not file names.
  expect(new Set(observed.map(state=>state.title)).size).toBe(2);
  expect(reopened.map(tab=>tab.title).sort()).toEqual(observed.map(state=>state.title).sort());
  for(const [index, fixture] of SCATTER_CASES.entries()){
    const tab = reopened.find(entry => entry.title === observed[index].title);
    expect(tab).toBeTruthy();
    await activate(page, tab.id, 'scatter');
    const state = await readScatter(page);
    assertScatter(state, fixture);
    expect(state.plotKeys).toEqual(observed[index].plotKeys);
  }
});

test('Line accepts the same native grid/frame/legend settings without Scatter ownership', async ({page}) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const id = await importGraph(page, 'line-graph.prism', 'line');
  const snapshot = await page.evaluate(id => {
    const tab = window.Main.session.workspaceState.tabs.find(item => item.id === id);
    return {
      legend: tab?.payload?.config?.showLegend,
      grid: tab?.payload?.config?.showGrid,
      frame: tab?.payload?.config?.showFrame,
      svg: !!document.querySelector('#linePlot svg')
    };
  }, id);
  expect(snapshot).toEqual({ legend: true, grid: false, frame: false, svg: true });
});

test('ordinary grouped Scatter exposes the same SD and SEM selector and keeps history per owner',async({page})=>{
  test.setTimeout(120000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="scatter"] [data-welcome-action="new"]').click();
  await waitForComponentOwnerReady(page,'scatter',{requireIdle:true,requireMountedRoot:true});
  const owner=await page.evaluate(()=>Main.session.getActiveTab().id);
  await page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const payload=Components.scatter.getPayload();
    payload.config.tableFormat='grouped';
    payload.config.replicates=3;
    payload.config.showGroupedReplicatePoints=false;
    payload.config.showErrorBars=true;
    payload.config.uncertaintyDisplay='bars';
    payload.config.uncertaintyMetric='sd';
    payload.data=[['Labels','X','A','A','A'],['',1,1,2,3],['',2,2,4,6]];
    Components.scatter.loadFromPayload(payload,{tabId:tab.id,tab});
  });
  await waitForComponentOwnerReady(page,'scatter',{expectedTabId:owner,requireIdle:true,requireMountedRoot:true});
  const marker=page.locator('#scatterPlot [data-scatter-point-interaction]').first();
  await marker.click();
  const mode=page.getByRole('combobox',{name:'Uncertainty display'}).last();
  const metric=page.getByRole('combobox',{name:'Uncertainty type'}).last();
  await expect(mode).toHaveValue('bars'); await expect(metric).toHaveValue('sd');
  const first=()=>page.evaluate(()=>document.querySelector('#scatterPlot [data-scatter-point-interaction]').__scatterPointData);
  await expect.poll(async()=> (await first()).upper).toBeCloseTo(3);
  await metric.selectOption('sem');
  await expect.poll(async()=> (await first()).upper).toBeCloseTo(2+1/Math.sqrt(3));
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await expect.poll(async()=> (await first()).upper).toBeCloseTo(3);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await expect.poll(async()=> (await first()).upper).toBeCloseTo(2+1/Math.sqrt(3));
  await mode.selectOption('none');
  await expect(metric).toBeHidden();
  await mode.selectOption('bars');
  await expect(metric).toHaveValue('sem');
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'scatter'});
  await waitForComponentOwnerReady(page,'scatter',{requireIdle:true,requireMountedRoot:true});
  await expect.poll(()=>page.evaluate(()=>Components.scatter.getPayload().config.uncertaintyMetric)).toBe('sem');
});

test('native Line SD and SEM are ordinary uncertainty types and survive edits and legacy reopening', async ({page}) => {
  const fs = require('node:fs');
  const fixture = process.env.GRAPHITIX_LINE_UNCERTAINTY_FIXTURE;
  const legacy = process.env.GRAPHITIX_LINE_UNCERTAINTY_LEGACY;
  const baselineFile = process.env.GRAPHITIX_LINE_UNCERTAINTY_BASELINE;
  test.skip(externalFixtureUnavailable('GRAPHITIX_LINE_UNCERTAINTY_FIXTURE',fixture)
    || externalFixtureUnavailable('GRAPHITIX_LINE_UNCERTAINTY_LEGACY',legacy)
    || externalFixtureUnavailable('GRAPHITIX_LINE_UNCERTAINTY_BASELINE',baselineFile), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires the local two-graph Prism fixture and genuine pre-migration archive');
  test.setTimeout(240_000);
  const old = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
  const original = fs.readFileSync(fixture);
  const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
  const expected = { 'mean SD': 'sd', 'mean SEM': 'sem' };
  await page.setViewportSize({width:1650,height:950});
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await page.waitForFunction(() => Main.session.workspaceState.sourceDocuments.length > 0
    && !Main.session.workspaceState.prismImportOperation?.active, null, {timeout:60_000});
  await waitForDocumentOpenComplete(page);
  const tabs = () => page.evaluate(() => Main.session.workspaceState.tabs.filter(t=>t.type==='line')
    .map(t=>({id:t.id,title:t.title})));
  async function activateTitle(title){
    const owner = (await tabs()).find(t=>t.title===title);
    expect(owner).toBeTruthy();
    await activate(page,owner.id,'line');
    await waitForComponentOwnerReady(page,'line',{expectedTabId:owner.id,requireIdle:true,requirePublished:true,requireMountedRoot:true,timeout:30_000});
    await page.locator('#linePlot path[data-line-style-role="line"]').first().dispatchEvent('click');
    return owner.id;
  }
  const panel = page.locator('[data-xy-uncertainty-controls]:visible');
  const type = panel.getByRole('combobox',{name:'Uncertainty type'});
  const display = panel.getByRole('combobox',{name:'Uncertainty display'});
  async function read(metric, mode='bars'){
    await expect(type).toHaveValue(metric);
    await expect(display).toHaveValue(mode);
    await expect(display.locator('option[value="source"]')).toHaveCount(0);
    await expect(page.locator('#linePlot svg')).toHaveAttribute('data-line-uncertainty-metric',metric,{timeout:30_000});
    const result = await page.evaluate(()=>{
      const tab=Main.session.getActiveTab();
      const svg=Shared.workspaceTabs.getMountedRoot(tab.id,'line').querySelector('#linePlot svg');
      return {title:tab.title,metric:Components.line.getPayload().config.uncertaintyMetric,
        points:[...svg.querySelectorAll('[data-line-point-interaction]')].map(e=>JSON.parse(e.getAttribute('data-line-point-interaction')).point),
        bars:[...svg.querySelectorAll('[data-line-error-bar="1"]')].map(e=>({d:e.getAttribute('d'),height:e.getBBox().height})),
        bands:svg.querySelectorAll('[data-line-uncertainty-band="1"]').length};
    });
    expect(result.metric).toBe(metric);
    expect(result.points.length).toBeGreaterThan(0);
    const intervals=[];
    for(const p of result.points){
      const values=p.replicates;
      const n=values.length;
      const mean=values.reduce((a,b)=>a+b,0)/n;
      expect(p.y).toBeCloseTo(mean,9);
      if(n<2){expect(p.lower).toBeNull();expect(p.upper).toBeNull();continue;}
      const sd=Math.sqrt(values.reduce((sum,v)=>sum+(v-mean)**2,0)/(n-1));
      const margin=metric==='sem'?sd/Math.sqrt(n):sd;
      expect(p.lower).toBeCloseTo(mean-margin,9);
      expect(p.upper).toBeCloseTo(mean+margin,9);
      intervals.push(2*margin);
    }
    if(mode==='bars'){
      expect(result.bars).toHaveLength(intervals.length);
      const scales=intervals.map((v,i)=>v>0?result.bars[i].height/v:null).filter(v=>v!==null);
      expect(scales.length).toBeGreaterThan(0);
      expect(scales[0]).toBeGreaterThan(0);
      for(const scale of scales)expect(scale).toBeCloseTo(scales[0],3);
    }else{
      expect(result.bars).toHaveLength(0);
      expect(result.bands).toBeGreaterThan(0);
    }
    return result;
  }
  expect(await tabs()).toHaveLength(2);
  for(const [title,metric] of Object.entries(expected)){
    await activateTitle(title);
    const fresh=await read(metric);
    const before=old.find(t=>t.title===title);
    expect(fresh.points.map(p=>[p.x,p.y,p.lower,p.upper])).toEqual(before.markers.map(p=>[p.x,p.y,p.lower,p.upper]));
    expect(fresh.bars.map(b=>b.d)).toEqual(before.bars);
  }
  await activateTitle('mean SD');
  await type.selectOption('sem');
  await read('sem');
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await read('sd');
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await read('sem');
  await display.selectOption('band');
  await expect(page.locator('#linePlot [data-line-uncertainty-band="1"]').first()).toBeVisible();
  await read('sem','band');
  await activateTitle('mean SEM');
  await read('sem');
  await type.selectOption('sd');
  await read('sd');
  await activateTitle('mean SD');
  await read('sem','band');
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',reason:'line-uncertainty-type-regression'});
  await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:'line'});
  await waitForDocumentOpenComplete(page);
  await activateTitle('mean SD');
  await read('sem','band');
  await activateTitle('mean SEM');
  await read('sd');
  await openWorkspaceArchiveBuffer(page,fs.readFileSync(legacy),{componentType:'line',fileName:'legacy.graph'});
  await waitForDocumentOpenComplete(page);
  for(const [title,metric] of Object.entries(expected)){
    await activateTitle(title);
    const migrated=await read(metric);
    const before=old.find(t=>t.title===title);
    expect(migrated.points.map(p=>[p.x,p.y,p.lower,p.upper])).toEqual(before.markers.map(p=>[p.x,p.y,p.lower,p.upper]));
    expect(migrated.bars.map(b=>b.d)).toEqual(before.bars);
  }
  expect(fs.readFileSync(fixture)).toEqual(original);
});
