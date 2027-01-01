'use strict';

const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { externalFixtureUnavailable } = require('../helpers/privateWitness');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const fixture = process.env.GRAPHITIX_PRISM_RAW_HEATMAP_FIXTURE || '';
const graphIds = [
  '96FE1785-C3B8-4ECF-8755-86BBEF5865D8',
  '7EE201D8-A34C-46AC-99A4-92CF0686B476'
];

async function openPrism(page, bytes) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name: 'heatmap-tests.prism', mimeType: 'application/octet-stream', buffer: bytes
  });
  await page.waitForFunction(() => Main.session.workspaceState.sourceDocuments.length > 0, null, {timeout: 60_000});
  await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active, null, {timeout: 60_000});
  await waitForDocumentOpenComplete(page);
}

async function graphOwners(page) {
  const owners = await page.evaluate(ids => ids.map(graphId => {
    const tab = Main.session.workspaceState.tabs.find(item => item.prismBinding?.graphId === graphId);
    return tab ? {id: tab.id, graphId, type: tab.type} : null;
  }), graphIds);
  expect(owners.every(Boolean)).toBe(true);
  expect(owners.map(owner => owner.type)).toEqual(['heatmap', 'heatmap']);
  return owners;
}

async function activate(page, owner) {
  if (await page.evaluate(() => Main.session.getActiveTab()?.id) !== owner.id) {
    await page.locator(`.workspace-tab[data-tab-id="${owner.id}"]`).click();
  }
  await waitForComponentOwnerReady(page, 'heatmap', {
    expectedTabId: owner.id, requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
}

async function capture(page, owner) {
  await activate(page, owner);
  return page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    const root = Shared.workspaceTabs.getMountedRoot(tab, 'heatmap');
    const svg = root?.querySelector('#heatmapSvg');
    const matrix = svg?.querySelector('[data-export-layer="heatmap-cells"]');
    const cell = matrix?.querySelector('rect');
    const cellBox = cell?.getBoundingClientRect();
    const rowAxisTitle = svg?.querySelector('[data-layer="row-axis-title"]');
    const titleBox = rowAxisTitle?.getBoundingClientRect();
    const sceneBox = rowAxisTitle?.getBBox();
    return {
      graphId: tab.prismBinding.graphId,
      type: tab.type,
      config: tab.payload.config,
      rowLabelCount: svg?.querySelectorAll('[data-layer="row-labels"] text[data-font-role="rowLabel"]').length ?? -1,
      columnLabelCount: svg?.querySelectorAll('[data-layer="column-labels"] text[data-font-role="columnLabel"]').length ?? -1,
      rowAxisTitle: rowAxisTitle?.textContent || '',
      rowAxisTitleTransform: rowAxisTitle?.getAttribute('transform') || '',
      verticalTitle: titleBox?.height > titleBox?.width,
      titleSize: sceneBox ? [sceneBox.width,sceneBox.height] : null,
      dendrograms: svg?.querySelectorAll('[data-dendrogram-orientation]').length,
      valueLabels: svg?.querySelectorAll('[data-heatmap-cell-value]').length,
      renderMode: matrix?.dataset.renderMode,
      cellBounds: cellBox ? {width:cellBox.width,height:cellBox.height} : null,
      matrixWidth: Number(svg?.dataset.heatmapMatrixWidth),
      matrixHeight: Number(svg?.dataset.heatmapMatrixHeight),
      renderComplete: svg?.getAttribute('data-heatmap-render-complete')
    };
  }, owner.id);
}

async function captureOwners(page, owners) {
  const states = [];
  for (const owner of owners) states.push(await capture(page, owner));
  return states;
}

test('raw Prism Heatmaps retain both source tables while native tick placement is unsupported', async ({page}) => {
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_RAW_HEATMAP_FIXTURE', fixture),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires the raw Heatmap witness.');
  await openPrism(page, await fs.readFile(fixture));
  const sources = await page.evaluate(() => Main.session.workspaceState.tabs.filter(t => t.datasetId).map(t => ({
    dataOnly: t.prismBinding.sourceTableOnly, visible: Main.session.readPanelVisibility(t).graph,
    rows: Main.session.linkedDatasetStore.get(t.datasetId).cells.length - 1
  })));
  expect(sources.sort((a,b) => a.rows-b.rows)).toEqual([
    {dataOnly:true,visible:false,rows:87}, {dataOnly:true,visible:false,rows:218}
  ]);
});

test('retained raw Heatmap owners preserve physical cells, edits and cold archive geometry', async ({page, browser, baseURL}, testInfo) => {
  const preview = process.env.GRAPHITIX_RAW_HEATMAP_ARCHIVE || '';
  test.skip(externalFixtureUnavailable('GRAPHITIX_RAW_HEATMAP_ARCHIVE', preview),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Requires the retained two-owner Heatmap archive.');
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openWorkspaceArchiveBuffer(page, await fs.readFile(preview), {reload:false,componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const owners = await graphOwners(page);
  const before = await captureOwners(page, owners);
  for(const owner of owners){
    await activate(page,owner);
    const target=testInfo.outputPath(owner.graphId);
    await page.screenshot({path:target+'.png'});
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    const controls = page.locator('#heatmapPage:not([hidden]) #heatmapExportControls');
    await controls.getByRole('button',{name:'Download',exact:true}).click();
    const pending = page.waitForEvent('download');
    await controls.locator('[data-format="png"]:visible').click();
    await (await pending).saveAs(target+'-export.png');
  }
  expect(before.map(item => item.rowAxisTitle)).toEqual(['H3K27me3 signal norm. to mock', 'genes']);
  for (const item of before) {
    expect(item).toMatchObject({type:'heatmap',rowLabelCount:0,columnLabelCount:3,renderComplete:'true',
      config:{matrixAppearance:{rowLabels:'hidden',columnLabels:'bottom',columnRotation:'horizontal',cellGrid:false,matrixBorder:true,colorBarTickCount:3},valueScale:{min:-5,max:5},clusterControlsTouched:true}});
    expect(item.config.clustering).toMatchObject({rows:{enabled:false,showDendrogram:false},columns:{enabled:false,showDendrogram:false}});
    expect(item.rowAxisTitleTransform).toContain('rotate(-90 ');
    expect(item.cellBounds.width).toBeGreaterThan(item.cellBounds.height);
    expect(item).toMatchObject({verticalTitle:true,matrixWidth:192,matrixHeight:192,dendrograms:0,valueLabels:0,renderMode:'svg'});
  }
  await page.screenshot({path:testInfo.outputPath('raw-heatmap-import.png'),fullPage:false});

  await activate(page, owners[0]);
  const side = page.locator('#heatmapPage:not([hidden]) #heatmapRowLabelSide');
  await side.selectOption('right');
  await waitForComponentOwnerReady(page, 'heatmap', {expectedTabId:owners[0].id,requirePublished:true,requireIdle:true});
  await expect(page.locator('#heatmapPage:not([hidden]) #heatmapSvg [data-layer="row-labels"] text[data-font-role="rowLabel"]').first()).toBeVisible();
  expect((await capture(page, owners[0])).rowLabelCount).toBeGreaterThan(0);
  expect(await page.evaluate(id => Shared.undoManager.undo({tabId:id}), owners[0].id)).toBe(true);
  await waitForComponentOwnerReady(page, 'heatmap', {expectedTabId:owners[0].id,requirePublished:true,requireIdle:true});
  expect((await capture(page, owners[0])).rowLabelCount).toBe(0);
  expect(await page.evaluate(id => Shared.undoManager.redo({tabId:id}), owners[0].id)).toBe(true);
  await waitForComponentOwnerReady(page, 'heatmap', {expectedTabId:owners[0].id,requirePublished:true,requireIdle:true});

  await activate(page, owners[0]);
  const rowTitle = page.locator('#heatmapPage:not([hidden]) #heatmapRowAxisTitle');
  await rowTitle.fill('Edited row axis');
  await rowTitle.press('Tab');
  await waitForComponentOwnerReady(page, 'heatmap', {expectedTabId:owners[0].id,requirePublished:true,requireIdle:true});
  expect((await capture(page, owners[0])).rowAxisTitle).toBe('Edited row axis');
  expect((await capture(page, owners[1])).rowAxisTitle).toBe('genes');
  await activate(page, owners[0]);
  expect(await page.evaluate(id => Shared.undoManager.undo({tabId:id}), owners[0].id)).toBe(true);
  await waitForComponentOwnerReady(page, 'heatmap', {expectedTabId:owners[0].id,requirePublished:true,requireIdle:true});
  expect((await capture(page, owners[0])).rowAxisTitle).toBe('H3K27me3 signal norm. to mock');
  expect(await page.evaluate(id => Shared.undoManager.redo({tabId:id}), owners[0].id)).toBe(true);
  await waitForComponentOwnerReady(page, 'heatmap', {expectedTabId:owners[0].id,requirePublished:true,requireIdle:true});

  const archive = await buildWorkspaceArchive(page, {scope:'workspace',useWorker:false});
  const context = await browser.newContext({baseURL});
  try {
    const restored = await context.newPage();
    await installLocalCdnOverrides(restored);
    await restored.goto('/index.html');
    await openWorkspaceArchiveBuffer(restored, Buffer.from(archive.base64,'base64'), {reload:false,componentType:'heatmap'});
    await waitForDocumentOpenComplete(restored);
    const reopenedOwners = await graphOwners(restored);
    expect(await captureOwners(restored,reopenedOwners)).toEqual(await captureOwners(page,owners));
  } finally {
    await context.close();
  }
});


