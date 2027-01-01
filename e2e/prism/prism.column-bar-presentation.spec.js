'use strict';
const { workspaceTabTarget } = require('../helpers/uiDriver');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');

const { test, expect } = require('@playwright/test');
const JSZip = require('jszip');
const {waitForDocumentOpenComplete} = require('../helpers/workspaceDriver');
const { makeColumnBarFixture, makeCenterOnlyBarFixture } = require('../../test-support/prismColumnBarFixture');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

test('Column bar overlays preserve direction and orientation through owner switching and reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const cases = [];
  for (const flipped of [false, true]) {
    for (const overlay of [false, true]) {
      if (cases.length) await page.locator('#addWorkspaceTab').click();
      const previousIds = await page.evaluate(() => Main.session.workspaceState.tabs.map(t => t.id));
      const buffer = await makeColumnBarFixture({ overlay, flipped });
      const document = JSON.parse(await (await JSZip.loadAsync(buffer)).file('document.json').async('string'));
      expect(document.sheets.graphs).toHaveLength(1);
      const graphRef = document.sheets.graphs[0];
      const graphId = typeof graphRef === 'string' ? graphRef : graphRef.uid;
      await page.locator('#welcomeGraphFileInput').setInputFiles({ name: 'column-bar.prism',
        mimeType: 'application/octet-stream', buffer });
      await page.waitForFunction(ids => Main.session.workspaceState.tabs.some(t => t.prismBinding && !ids.includes(t.id)), previousIds);
      await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active);
      await waitForDocumentOpenComplete(page);
      const topology = await page.evaluate(() => Main.session.workspaceState.tabs.map(t => ({id:t.id,type:t.type,sourceId:t.datasetId,binding:t.prismBinding})));
      await testInfo.attach(`column-bar-${flipped}-${overlay}-owners`, {body:JSON.stringify(topology,null,2),contentType:'application/json'});
      const owners = topology.filter(t => t.type === 'box' && !previousIds.includes(t.id) && t.binding?.graphId === graphId);
      expect(owners).toHaveLength(1);
      const owner = {...owners[0], graphId};
      await activate(page, owner.id);
      const item = { ...owner, flipped, overlay };
      cases.push(item);
      await verify(page, item);
    }
  }
  for (const item of cases) {
    await activate(page, item.id);
    await verify(page, item);
  }
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'column-bar-presentation' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  for (const item of cases) {
    const owners = await page.evaluate(({sourceId,graphId}) => Main.session.workspaceState.tabs
      .filter(tab => tab.type === 'box' && tab.datasetId === sourceId && tab.prismBinding?.graphId === graphId).map(t => t.id), item);
    expect(owners).toHaveLength(1);
    const id = owners[0];
    await activate(page, id);
    await verify(page, item);
  }
});

async function activate(page, id) {
  if (await page.evaluate(() => window.Main.session.workspaceState.activeTabId) !== id) {
    const label = await workspaceTabTarget(page, id);
    await label.hover();
    await label.click();
  }
  await waitForComponentOwnerReady(page, 'box', { expectedTabId: id, requireIdle: true,
    requireMountedRoot: true, requirePublished: true });
}

async function verify(page, item) {
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
  await expect(page.locator('#boxIndividualSummary')).toHaveValue('mean-sd');
  await expect(page.locator('#boxPointMode')).toHaveValue(item.overlay ? 'overlay' : 'none');
  await expect(page.locator('#boxErrorMode')).toHaveValue(item.overlay ? 'both' : 'upper');
  if (item.flipped) await expect(page.locator('#boxFlipAxes')).toBeChecked();
  else await expect(page.locator('#boxFlipAxes')).not.toBeChecked();
  if (item.flipped && !item.overlay) {
    const ticks = page.locator('#boxPlot [data-box-axis-tick="x"]');
    await expect(ticks).toHaveText(['0', '2', '4', '6', '8', '10']);
    const categories = await page.locator('#boxPlot [data-box-axis-tick="y"]').evaluateAll(nodes =>
      nodes.map(node => ({ text: node.textContent, y: Number(node.getAttribute('y')) }))
        .sort((a, b) => a.y - b.y).map(node => node.text));
    expect(categories).toEqual(['Treated', 'Placebo', 'Untreated']);
    const lengths = await page.evaluate(() => {
      const svg = document.querySelector('#boxPlot svg');
      return ['x', 'y'].map(axis => {
        const line = svg.querySelector(`[data-box-primary-axis="${axis}"]`);
        return Math.hypot(Number(line.getAttribute('x2')) - Number(line.getAttribute('x1')),
          Number(line.getAttribute('y2')) - Number(line.getAttribute('y1')));
      });
    });
    // The native-axis target contract settles within 0.75 CSS px:
    // the owning resizable frame is quantized to whole pixels.
    expect(Math.abs(lengths[0] - 288)).toBeLessThanOrEqual(0.75);
    expect(Math.abs(lengths[1] - 192)).toBeLessThanOrEqual(0.75);
  }
  const paths = page.locator('#boxPlot [data-box-overlay-kind="bar-error"]');
  await expect(paths).toHaveCount(3);
  for (const node of await paths.all()) {
    await expect(node).toHaveAttribute('data-box-overlay-segment-count', item.overlay ? '3' : '2');
    const coordinates = (await node.getAttribute('d')).match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
    // The first segment is the actual whisker, followed by its endpoint caps.
    expect(coordinates.length).toBeGreaterThanOrEqual(8);
    if (item.flipped) {
      expect(coordinates[1]).toBeCloseTo(coordinates[3], 5);
      expect(Math.abs(coordinates[0] - coordinates[2])).toBeGreaterThan(1);
    } else {
      expect(coordinates[0]).toBeCloseTo(coordinates[2], 5);
      expect(Math.abs(coordinates[1] - coordinates[3])).toBeGreaterThan(1);
    }
  }
}

test('native zero dataset reference preserves OFT bar styles and ordinary comparisons', async ({ page }, testInfo) => {
  const fixture = process.env.GRAPHITIX_PRISM_OFT_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_OFT_FIXTURE'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private OFT native reference');
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.type),
    { timeout: 60_000 }).toBe('box');
  await waitForComponentOwnerReady(page, 'box', { requireIdle: true, requireMountedRoot: true, requirePublished: true });
  const appearance = await page.evaluate(() => {
    const svg = document.querySelector('#boxPlot svg');
    return {
      bodies: [...svg.querySelectorAll('[data-box-shape="body"]:not([data-summary-line="1"])')].map(node => ({
        fill: node.getAttribute('fill'), stroke: node.getAttribute('stroke'),
        width: Number(node.getAttribute('data-inner-stroke-width'))
      })),
      points: [...svg.querySelectorAll('circle')].map(node => Number(node.getAttribute('r')))
    };
  });
  expect(appearance.bodies).toEqual(Array(3).fill({ fill: '#ffffff', stroke: '#000000', width: 1.9168 }));
  expect(appearance.points).toEqual(Array(25).fill(2));
  await verifyOftSemEndpoints(page);
  await expect(page.locator('#boxShowSignificance')).toBeChecked();
  const labels = page.locator('#boxPlot text.box-significance-annotation');
  await expect(labels).toHaveCount(3, { timeout: 35_000 });
  await expect(page.locator('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]')).toHaveCount(3);
  const verifyStars = async () => {
    await expect.poll(async () => (await labels.allTextContents()).sort()).toEqual(['*', '**', 'ns']);
    await expect.poll(() => labels.evaluateAll(nodes => Object.fromEntries(nodes.map(node =>
      [node.textContent, Number(node.getAttribute('data-sig-level'))])))).toEqual({ ns: 0, '**': 0, '*': 1 });
  };
  await verifyStars();
  await page.getByRole('tab', { name: 'Format', exact: true }).click();
  await page.locator('#boxPlot path.box-significance-hit-overlay').first().dispatchEvent('click');
  await page.locator('[data-significance-label-mode]').selectOption('decision');
  await expect.poll(async () => (await labels.allTextContents()).sort()).toEqual(['*', '*', 'NS']);
  await page.locator('#boxPlot path.box-significance-hit-overlay').first().dispatchEvent('click');
  await page.locator('[data-significance-label-mode]').selectOption('p');
  await expect.poll(async () => (await labels.allTextContents()).sort()).toEqual(['0.004', '0.027', '0.632']);
  await page.locator('#boxPlot path.box-significance-hit-overlay').first().dispatchEvent('click');
  await page.locator('[data-significance-label-mode]').selectOption('stars');
  await verifyStars();
  await page.locator('#boxPlot svg').screenshot({ path: testInfo.outputPath('oft-ordinary-comparisons.png') });
  const owner = await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return { id: tab.id, sourceId: tab.datasetId };
  });
  await page.locator('#addWorkspaceTab').click();
  await page.locator('#welcomeGraphFileInput').setInputFiles({ name: 'column-bar.prism',
    mimeType: 'application/octet-stream', buffer: await makeColumnBarFixture({ overlay: false, flipped: false }) });
  await expect.poll(() => page.evaluate(id => {
    const tab = window.Main.session.getActiveTab();
    return tab?.type === 'box' && tab.id !== id;
  }, owner.id), { timeout: 60_000 }).toBe(true);
  await waitForComponentOwnerReady(page, 'box', { requireIdle: true, requireMountedRoot: true, requirePublished: true });
  await expect(page.locator('#boxShowSignificance')).not.toBeChecked();
  expect(await page.evaluate(() => window.Components.box.getPayload().config.significanceLabelMode)).toBe('p');
  await activate(page, owner.id);
  await verifyOftSemEndpoints(page);
  await verifyStars();
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'native-comparison-stars' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  const reopenedId = await page.evaluate(sourceId => window.Main.session.workspaceState.tabs
    .find(tab => tab.type === 'box' && tab.datasetId === sourceId)?.id, owner.sourceId);
  await activate(page, reopenedId);
  await verifyOftSemEndpoints(page);
  await verifyStars();
});


// Independently derive mean + sample SEM from the actual owner observations.
// The cap is the true statistical endpoint; the shaft begins just outside
// the rendered bar border, so its physical length is not the SEM.
async function verifyOftSemEndpoints(page) {
  await expect(page.locator('#boxIndividualSummary')).toHaveValue('mean-sem');
  const actual = await page.evaluate(() => {
    const { data, config } = window.Components.box.getPayload();
    const root = document.querySelector('#boxPlot svg');
    const ticks = [...root.querySelectorAll('[data-box-axis-tick="y"]')]
      .map(node => ({value:Number(node.textContent), y:Number(node.getAttribute('y'))}))
      .filter(tick => Number.isFinite(tick.value) && Number.isFinite(tick.y))
      .sort((a,b) => a.value-b.value);
    const [a,b] = ticks;
    const slope = (b.value-a.value)/(b.y-a.y);
    const endpoints = [...root.querySelectorAll('[data-box-overlay-kind="bar-error"]')]
      .map(node => {
        const [x,,,y] = node.getAttribute('d').match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
        return {x,value:a.value+(y-a.y)*slope};
      }).sort((a,b)=>a.x-b.x).map(item=>item.value);
    return { data, metric:config.barSummary, endpoints };
  });
  expect(actual.metric).toBe('mean-sem');
  const expected = Array.from({length:actual.data[0].length}, (_,column) => {
    const values = actual.data.slice(1).map(row=>row[column])
      .filter(value=>value!=null && String(value).trim()!=='').map(Number).filter(Number.isFinite);
    if(values.length<2) return null;
    const mean=values.reduce((sum,value)=>sum+value,0)/values.length;
    const sd=Math.sqrt(values.reduce((sum,value)=>sum+(value-mean)**2,0)/(values.length-1));
    return mean+sd/Math.sqrt(values.length);
  }).filter(value=>value!==null);
  expect(actual.endpoints).toHaveLength(expected.length);
  actual.endpoints.forEach((value,index)=>expect(value).toBeCloseTo(expected[index],8));
}

test('legacy and modern comparison owners retain their computed annotations on reopen', async ({ page }) => {
  const legacy = process.env.GRAPHITIX_PRISM_LEGACY_COMPARISON_FIXTURE;
  const modern = process.env.GRAPHITIX_PRISM_KET_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_LEGACY_COMPARISON_FIXTURE', 'GRAPHITIX_PRISM_KET_FIXTURE'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private Ak-Gels and KET native references');
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const owners = () => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'box' && tab.prismBinding?.graphId)
    .map(tab => ({ id:tab.id, graphId:tab.prismBinding.graphId, tableId:tab.prismBinding.dataSheetId })));
  await page.locator('#welcomeGraphFileInput').setInputFiles(legacy);
  await expect.poll(async () => (await owners()).length, {timeout:60_000}).toBe(3);
  const legacyOwners = await owners();
  const expected = new Map(legacyOwners.map(owner => [
    owner.graphId, owner.tableId === 'Table3' ? ['**','**','ns'] : ['****','****','ns']
  ]));
  const verify = async owner => {
    await activate(page, owner.id);
    await expect(page.locator('#boxShowSignificance')).toBeChecked();
    await expect.poll(async () => (await page.locator('#boxPlot text.box-significance-annotation').allTextContents()).sort(),
      {timeout:35_000}).toEqual(expected.get(owner.graphId));
    expect(await page.evaluate(() => window.Components.box.getPayload().config.significanceLabelMode)).toBe('stars');
  };
  for(const owner of legacyOwners) await verify(owner);
  await page.locator('#addWorkspaceTab').click();
  await page.locator('#welcomeGraphFileInput').setInputFiles(modern);
  await expect.poll(async () => (await owners()).length, {timeout:60_000}).toBe(4);
  const ket = (await owners()).find(owner => !expected.has(owner.graphId));
  expect(ket).toBeTruthy();
  expected.set(ket.graphId, ['ns','ns']);
  await verify(ket);
  for(const owner of await owners()) await verify(owner);
  const archive = await buildWorkspaceArchive(page, {scope:'workspace', reason:'native-comparison-owners'});
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64,'base64'), {componentType:'box'});
  const restored = await owners();
  expect(restored).toHaveLength(4);
  for(const owner of restored) await verify(owner);
});


test('native two-sample comparison owners select the graph-linked tests and restore annotations', async ({ page }, testInfo) => {
  const fixture = process.env.GRAPHITIX_PRISM_TWO_SAMPLE_COMPARISON_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_TWO_SAMPLE_COMPARISON_FIXTURE'), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private Fig. 6b_c_d native reference');
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const expected = new Map([
    ['325943DA-892F-476A-9DE4-96E5C2EBA004', {stars:'**', p:'0.003'}],
    ['5F5D39CE-E947-4EE4-B67F-4D484B67ACD1', {stars:'**', p:'0.001'}],
    ['9932245C-9DD3-4F5D-9080-F4CDE379B9F5', {stars:'*', p:'0.023'}]
  ]);
  const owners = () => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'box' && tab.prismBinding?.graphId)
    .map(tab => ({ id:tab.id, graphId:tab.prismBinding.graphId })));
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(async () => (await owners()).length, {timeout:60_000}).toBe(3);
  const verify = async (owner, checkP = false) => {
    const reference = expected.get(owner.graphId);
    expect(reference).toBeTruthy();
    await activate(page, owner.id);
    await expect(page.locator('#boxShowSignificance')).toBeChecked();
    const label = page.locator('#boxPlot text.box-significance-annotation');
    await expect(label).toHaveText(reference.stars, {timeout:35_000});
    if(checkP) {
      await page.locator('#boxPlot svg').screenshot({path:testInfo.outputPath(owner.graphId+'.png')});
      await page.getByRole('tab', {name:'Format',exact:true}).click();
      const hit = page.locator('#boxPlot path.box-significance-hit-overlay').first();
      await hit.dispatchEvent('click');
      await page.locator('[data-significance-label-mode]').selectOption('p');
      await expect(label).toHaveText(reference.p);
      await hit.dispatchEvent('click');
      await page.locator('[data-significance-label-mode]').selectOption('stars');
      await expect(label).toHaveText(reference.stars);
    }
  };
  for(const owner of await owners()) await verify(owner, true);
  for(const owner of await owners()) await verify(owner);
  const archive = await buildWorkspaceArchive(page, {scope:'workspace',reason:'native-two-sample-comparisons'});
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64,'base64'), {componentType:'box'});
  const restored = await owners();
  expect(restored).toHaveLength(3);
  for(const owner of restored) await verify(owner, true);
});


for(const family of ['column', 'grouped']){
  for(const sourceFormat of ['prism', 'pzfx']){
    test(`center-only Bar summaries retain observations and owner geometry: ${family} ${sourceFormat}`, async ({ page }) => {
      test.setTimeout(150_000);
      await installLocalCdnOverrides(page);
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
      const cases = [];
      for(const metric of ['mean-point', 'median-point', 'geo-mean']){
        if(cases.length) await page.locator('#addWorkspaceTab').click();
        const previousId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
        const fixture = await makeCenterOnlyBarFixture({ family, sourceFormat, metric });
        await page.locator('#welcomeGraphFileInput').setInputFiles({
          name: fixture.name, mimeType: 'application/octet-stream', buffer: fixture.bytes
        });
        await expect.poll(() => page.evaluate(oldId => {
          const tab = window.Main.session.getActiveTab();
          return tab?.type === 'box' && tab.id !== oldId;
        }, previousId), { timeout: 60_000 }).toBe(true);
        await waitForComponentOwnerReady(page, 'box', { requireIdle: true, requireMountedRoot: true, requirePublished: true });
        const owner = await page.evaluate(() => {
          const tab = window.Main.session.getActiveTab();
          return { id: tab.id, sourceId: tab.datasetId };
        });
        const snapshot = await captureCenterBar(page, owner.id, family, metric);
        if(cases.length) expect(snapshot.observations).toEqual(cases[0].snapshot.observations);
        cases.push({ ...owner, metric, snapshot });
      }
      for(const item of cases){
        await activate(page, item.id);
        expect(await captureCenterBar(page, item.id, family, item.metric)).toEqual(item.snapshot);
      }
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'center-only-bar-owner' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
      for(const item of cases){
        const id = await page.evaluate(sourceId => window.Main.session.workspaceState.tabs
          .find(tab => tab.type === 'box' && tab.datasetId === sourceId)?.id, item.sourceId);
        expect(id).toBeTruthy();
        await activate(page, id);
        expect(await captureCenterBar(page, id, family, item.metric)).toEqual(item.snapshot);
      }
    });
  }
}

async function captureCenterBar(page, ownerId, family, metric) {
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
  await expect(page.locator('#boxIndividualSummary')).toHaveValue(metric);
  await expect(page.locator('#boxPlot [data-box-overlay-kind="bar-error"]')).toHaveCount(0);
  const actual = await page.evaluate(() => {
    const { data, config } = window.Components.box.getPayload();
    const svg = document.querySelector('#boxPlot svg');
    const ticks = [...svg.querySelectorAll('[data-box-axis-tick="y"]')]
      .map(node => ({ value: Number(node.textContent), y: Number(node.getAttribute('y')) }))
      .filter(tick => Number.isFinite(tick.value) && Number.isFinite(tick.y))
      .sort((a,b) => a.value-b.value);
    const [a,b] = ticks;
    const slope = (b.value-a.value)/(b.y-a.y);
    const bodies = [...svg.querySelectorAll('[data-box-shape="body"]:not([data-summary-line="1"])')];
    const centers = bodies.map(node => {
      // Read the original double-precision path, not float32 DOM bounding boxes.
      const coords = node.getAttribute('d').match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi).map(Number);
      return a.value + (Math.min(...coords.filter((_,i) => i % 2 === 1))-a.y)*slope;
    }).sort((a,b) => a-b);
    const grid = [...document.querySelectorAll('[role="grid"]')]
      .filter(node => node.getClientRects().length)
      .map(node => ({ rows: node.getAttribute('aria-rowcount'), cols: node.getAttribute('aria-colcount') }));
    const { tabId, ...ui } = window.Components.box.captureUiState().table;
    return { data, metric: config.barSummary, centers, grid, ui, tabId,
      viewBox: svg.getAttribute('viewBox'), paths: bodies.map(node => node.getAttribute('d')) };
  });
  expect(actual.tabId).toBe(ownerId);
  expect(actual.metric).toBe(metric);
  expect(actual.grid).toHaveLength(1);
  // The canonical native source excludes spare grid capacity. Preserve all
  // populated rows exactly, including internal blanks and replicate slots.
  const last = actual.data.findLastIndex(row => row.some(value => value != null && value !== ''));
  expect(last).toBeGreaterThanOrEqual(family === 'grouped' ? 2 : 1);
  expect(actual.data.slice(last + 1).every(row => row.every(value => value === ''))).toBe(true);
  const observations = actual.data.slice(0, last + 1);
  const expected = observations[0].map((_, column) => {
    const values = observations.slice(family === 'grouped' ? 2 : 1)
      .map(row => row[column]).filter(value => value != null && String(value).trim() !== '')
      .map(Number).sort((a,b) => a-b);
    expect(values.length).toBeGreaterThan(0);
    expect(values.every(value => Number.isFinite(value) && value > 0)).toBe(true);
    if(metric === 'median-point'){
      return (values[Math.floor((values.length-1)/2)] + values[Math.floor(values.length/2)])/2;
    }
    if(metric === 'geo-mean') return Math.exp(values.reduce((sum,value) => sum+Math.log(value), 0)/values.length);
    return values.reduce((sum,value) => sum+value, 0)/values.length;
  }).sort((a,b) => a-b);
  expect(actual.centers).toHaveLength(expected.length);
  actual.centers.forEach((value,index) => expect(value).toBeCloseTo(expected[index], 7));
  return { observations, rowCount: actual.data.length, grid: actual.grid, ui: actual.ui,
    viewBox: actual.viewBox, paths: actual.paths };
}
