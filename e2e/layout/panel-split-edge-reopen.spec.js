'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { activateTab, activateToolbarSection } = require('../helpers/uiDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');

const component = COMPONENT_CATALOG.find(item => item.type === 'scatter');

test('panel visibility projects all four modes without replacing the saved split or frame', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  const box = COMPONENT_CATALOG.find(item => item.type === 'box');
  await openComponentFromWelcome(page, box, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, box, { requireMountedRoot: true, requireIdle: true });
  const firstTabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  const root = page.locator('#boxPage:not([hidden])');
  const table = root.locator('#boxTablePanel');
  const graphPanel = root.locator('#boxGraphPanel');
  const graph = graphPanel.locator('[data-workspace-region="graph"]');
  const statistics = graphPanel.locator('[data-workspace-region="statistics"]');
  const separator = root.locator('#boxPanelResizer');
  const expand = table.getByRole('button', { name: 'Expand input table', exact: true });
  await graph.locator('#boxGraphType').selectOption('box');
  await waitForComponentOwnerReady(page, box, { requireMountedRoot: true, requireIdle: true });
  const graphQuartile = graph.locator('#boxGraphQuartileMethodHost #boxQuartileMethod');
  const statsQuartile = statistics.locator('#boxStatsQuartileMethodHost #boxQuartileMethod');
  await expect(graphQuartile).toBeVisible();
  const quartileMethod = await graphQuartile.inputValue();
  await expand.click();
  await expand.click();
  const toolbar = await activateToolbarSection(page, box, 'General');
  const graphToggle = toolbar.locator('[data-panel-visibility-toggle="graph"]');
  const statisticsToggle = toolbar.locator('[data-panel-visibility-toggle="statistics"]');
  const togglePanel = async panel => {
    const activeToolbar = await activateToolbarSection(page, box, 'General');
    await activeToolbar.locator(`[data-panel-visibility-toggle="${panel}"]`).click();
  };
  const capture = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const layout = Shared.componentLayout.captureStateFor(tab.type, { tabId: tab.id, exact: true, preparation: true });
    const frame = layout.svgBox.dataset;
    return { split: layout.workspace, width: frame.graphWidthPx, height: frame.graphHeightPx };
  });
  const before = await capture();
  expect(before.split.tableFraction).toBeGreaterThan(0);
  expect(before.split.tableFraction).toBeLessThan(1);
  await expect(graph).toBeVisible();
  await expect(statistics).toBeVisible();
  await activateToolbarSection(page, box, 'Data');
  await expect(toolbar.locator('[data-panel-visibility-toggle="graph"]')).toBeHidden();
  await activateToolbarSection(page, box, 'Format');
  await expect(toolbar.locator('[data-panel-visibility-toggle="statistics"]')).toBeHidden();
  await activateToolbarSection(page, box, 'General');
  await expect(graphToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(statisticsToggle).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('both-panels-desktop.png') });
  await statisticsToggle.focus();
  await page.keyboard.press('Space');
  await expect(statisticsToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(statistics).toBeHidden();
  await expect(graph).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('graph-only-desktop.png') });
  await togglePanel('graph');
  await expect(graphToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(graphPanel).toBeHidden();
  await expect(separator).toBeHidden();
  await expect(table).toBeVisible();
  expect(await table.evaluate(panel => panel.parentElement.clientWidth - panel.clientWidth)).toBeLessThanOrEqual(2);
  expect(await capture()).toEqual(before);
  await page.screenshot({ path: testInfo.outputPath('data-only-desktop.png') });

  await page.setViewportSize({ width: 900, height: 700 });
  await activateToolbarSection(page, box, 'General');
  await page.screenshot({ path: testInfo.outputPath('data-only-narrow.png') });
  await togglePanel('statistics');
  await expect(statisticsToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(statistics).toBeVisible();
  await expect(separator).toBeVisible();
  await expect(graph).toBeHidden();
  await expect(statsQuartile).toBeVisible();
  await expect(statsQuartile).toHaveValue(quartileMethod);
  expect(await capture()).toEqual(before);
  await expect(statistics).toBeVisible();
  await activateToolbarSection(page, box, 'General');
  await page.screenshot({ path: testInfo.outputPath('statistics-only-narrow.png') });
  await togglePanel('graph');
  await expect(graphToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(graph).toBeVisible();
  await expect(statistics).toBeVisible();
  await expect(graphQuartile).toHaveValue(quartileMethod);
  expect(await capture()).toEqual(before);
  await page.screenshot({ path: testInfo.outputPath('both-panels-narrow.png') });

  await togglePanel('statistics');
  await expect(statisticsToggle).toHaveAttribute('aria-pressed', 'false');
  await activateToolbarSection(page, box, 'General');
  await page.screenshot({ path: testInfo.outputPath('graph-only-narrow.png') });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expand.click();
  const maximized = await capture();
  expect(maximized.split.tableFraction).toBe(1);
  await togglePanel('graph');
  await expect(graphToggle).toHaveAttribute('aria-pressed', 'false');
  expect(await capture()).toEqual(maximized);
  await togglePanel('graph');
  await expect(graphToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(graph).toBeVisible();
  expect((await capture()).split.tableFraction).toBe(maximized.split.lastExpandedTableFraction);
  const historyToolbar = await activateToolbarSection(page, box, 'General');
  const undo = historyToolbar.locator('[data-undo-command="undo"]');
  const redo = historyToolbar.locator('[data-undo-command="redo"]');
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(graphPanel).toBeHidden();
  expect(await capture()).toEqual(maximized);
  await redo.click();
  await expect(graph).toBeVisible();
  expect((await capture()).split.tableFraction).toBe(maximized.split.lastExpandedTableFraction);

  await openComponentFromWelcome(page, box, { loadExample: true });
  const secondTabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  expect(secondTabId).not.toBe(firstTabId);
  const secondRoot = page.locator('#boxPage:not([hidden])');
  const secondGraph = secondRoot.locator('[data-workspace-region="graph"]');
  const secondToolbar = await activateToolbarSection(page, box, 'General');
  await secondToolbar.locator('[data-panel-visibility-toggle="graph"]').click();
  await expect(secondGraph).toBeHidden();
  await activateTab(page, firstTabId, box);
  await expect(root.locator('[data-workspace-region="graph"]')).toBeVisible();
  await activateTab(page, secondTabId, box);
  await expect(secondGraph).toBeHidden();
});

async function buildArchive(page) {
  return page.evaluate(async () => {
    const session = window.Main?.session;
    const workspace = session?.workspaceState || {};
    const tab = workspace.tabs?.find(item => item?.id === workspace.activeTabId);
    if(!tab?.type) throw new Error('Active graph tab unavailable');
    session.captureUserModifiedTabLayout?.(tab, { reason: 'panel-split-edge-reopen' });
    const clone = value => JSON.parse(JSON.stringify(value ?? null));
    const blob = await window.Shared.graphArchive.buildArchiveBlob({
      scope: 'workspace',
      activeIndex: 0,
      fileName: 'panel-split-edge.graph',
      useWorker: false,
      tabs: [{
        id: tab.id,
        runtimeTabId: tab.id,
        title: tab.title,
        type: tab.type,
        payload: clone(tab.payload),
        layout: clone(tab.layoutState)
      }]
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for(let offset = 0; offset < bytes.length; offset += 0x8000){
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  });
}

async function reopenArchive(page, base64, fraction) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#workspaceSessionInput').setInputFiles({
    name: 'panel-split-edge.graph',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(base64, 'base64')
  });
  const expectedEdge = fraction === 0 ? 'start' : 'end';
  await page.waitForFunction(edge => {
    const workspace = window.Main?.session?.workspaceState || {};
    const tab = workspace.tabs?.find(item => item?.id === workspace.activeTabId);
    const page = document.querySelector('#scatterPage:not([hidden])');
    const divider = page?.querySelector('#scatterPanelResizer');
    return tab?.type === 'scatter' && divider?.dataset?.panelSplitEdge === edge;
  }, expectedEdge, { timeout: 60_000, polling: 'raf' });
  const layout = await page.evaluate(edge => {
    const page = document.getElementById('scatterPage');
    const divider = page?.querySelector('#scatterPanelResizer');
    const table = page?.querySelector('#scatterTablePanel');
    const graph = page?.querySelector('#scatterGraphPanel');
    const wrap = page?.querySelector('.wrap');
    const dividerRect = divider?.getBoundingClientRect();
    const wrapRect = wrap?.getBoundingClientRect();
    const wrapStyle = wrap ? getComputedStyle(wrap) : null;
    const contentLeft = (wrapRect?.left || 0) + (Number.parseFloat(wrapStyle?.paddingLeft) || 0);
    const contentRight = (wrapRect?.right || 0) - (Number.parseFloat(wrapStyle?.paddingRight) || 0);
    const tab = window.Main?.session?.workspaceState?.tabs?.find(item => item?.id === window.Main?.session?.workspaceState?.activeTabId);
    return {
      fraction: Number(tab?.layoutState?.workspace?.tableFraction),
      edge: divider?.dataset?.panelSplitEdge || '',
      now: divider?.getAttribute('aria-valuenow'),
      tableWidth: table?.getBoundingClientRect?.().width || 0,
      graphWidth: graph?.getBoundingClientRect?.().width || 0,
      tableHidden: table?.getAttribute('aria-hidden') === 'true',
      graphHidden: graph?.getAttribute('aria-hidden') === 'true',
      dividerAtEdge: edge === 'start'
        ? Math.abs((dividerRect?.left || 0) - contentLeft) < 1
        : Math.abs((dividerRect?.right || 0) - contentRight) < 1
    };
  }, expectedEdge);
  expect(layout.fraction).toBe(fraction);
  expect(layout.edge).toBe(expectedEdge);
  expect(layout.now).toBe(String(fraction * 100));
  expect(layout.dividerAtEdge).toBe(true);
  if(fraction === 0){
    expect(layout.tableWidth).toBe(0);
    expect(layout.graphWidth).toBeGreaterThan(0);
    expect(layout.tableHidden).toBe(true);
  }else{
    expect(layout.graphWidth).toBe(0);
    expect(layout.tableWidth).toBeGreaterThan(0);
    expect(layout.graphHidden).toBe(true);
  }
}

test('collapsed table and graph panel splits survive archive reopen', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requireIdle: true });

  const divider = page.locator('#scatterPage:not([hidden]) #scatterPanelResizer');
  await divider.focus();
  await page.keyboard.press('Home');
  await expect(divider).toHaveAttribute('aria-valuenow', '0');
  const leftArchive = await buildArchive(page);
  await reopenArchive(page, leftArchive, 0);

  await page.locator('#scatterPage:not([hidden]) #scatterPanelResizer').focus();
  await page.keyboard.press('End');
  await expect(page.locator('#scatterPage:not([hidden]) #scatterPanelResizer')).toHaveAttribute('aria-valuenow', '100');
  const rightArchive = await buildArchive(page);
  await reopenArchive(page, rightArchive, 1);
});

test('pointer dragging moves the divider to either workspace edge', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requireIdle: true });

  const divider = page.locator('#scatterPage:not([hidden]) #scatterPanelResizer');
  const dragToWorkspaceEdge = async edge => {
    const geometry = await page.evaluate(direction => {
      const pageRoot = document.querySelector('#scatterPage:not([hidden])');
      const wrap = pageRoot?.querySelector('.wrap');
      const handle = pageRoot?.querySelector('#scatterPanelResizer');
      if(!wrap || !handle) throw new Error('Workspace divider is not mounted');
      const wrapRect = wrap.getBoundingClientRect();
      const handleRect = handle.getBoundingClientRect();
      const style = getComputedStyle(wrap);
      const edge = direction === 'left'
        ? wrapRect.left + (Number.parseFloat(style.paddingLeft) || 0)
        : wrapRect.right - (Number.parseFloat(style.paddingRight) || 0);
      return {
        startX: handleRect.left + handleRect.width / 2,
        edge,
        y: handleRect.top + handleRect.height / 2
      };
    }, edge);
    await page.mouse.move(geometry.startX, geometry.y);
    await page.mouse.down();
    await page.mouse.move(geometry.edge, geometry.y, { steps: 12 });
    await page.mouse.up();
    const dividerEdge = await page.evaluate(direction => {
      const pageRoot = document.querySelector('#scatterPage:not([hidden])');
      const wrap = pageRoot?.querySelector('.wrap');
      const handle = pageRoot?.querySelector('#scatterPanelResizer');
      const wrapRect = wrap?.getBoundingClientRect();
      const handleRect = handle?.getBoundingClientRect();
      const style = wrap ? getComputedStyle(wrap) : null;
      const expected = direction === 'left'
        ? (wrapRect?.left || 0) + (Number.parseFloat(style?.paddingLeft) || 0)
        : (wrapRect?.right || 0) - (Number.parseFloat(style?.paddingRight) || 0);
      const actual = direction === 'left' ? handleRect?.left : handleRect?.right;
      return Math.abs((actual || 0) - expected);
    }, edge);
    expect(dividerEdge).toBeLessThan(1);
  };

  await dragToWorkspaceEdge('left');
  await expect(divider).toHaveAttribute('aria-valuenow', '0');
  await expect(page.locator('#scatterTablePanel')).toHaveAttribute('aria-hidden', 'true');

  await dragToWorkspaceEdge('right');
  await expect(divider).toHaveAttribute('aria-valuenow', '100');
  await expect(page.locator('#scatterGraphPanel')).toHaveAttribute('aria-hidden', 'true');
});

test('input layout buttons restore the owner split after switching tabs and reopening', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requireIdle: true });

  const root = page.locator('#scatterPage:not([hidden])');
  const divider = root.locator('#scatterPanelResizer');
  const hide = root.getByRole('button', { name: 'Hide input table', exact: true });
  const expand = root.getByRole('button', { name: 'Expand input table', exact: true });
  const readOwner = () => page.evaluate(() => {
    const state = window.Main.session.workspaceState;
    const tab = state.tabs.find(item => item.id === state.activeTabId);
    const svgBox = document.querySelector('#scatterPage:not([hidden]) .svgbox');
    return {
      id: tab.id,
      workspace: tab.layoutState?.workspace,
      graphSize: [svgBox.dataset.graphWidthPx, svgBox.dataset.graphHeightPx]
    };
  });

  await divider.focus();
  await page.keyboard.press('Shift+ArrowRight');
  const original = await readOwner();
  expect(original.workspace.tableFraction).toBeGreaterThan(0);
  expect(original.workspace.tableFraction).toBeLessThan(1);

  await hide.click();
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  await expect(root.locator('#scatterTablePanel')).toHaveAttribute('aria-hidden', 'true');
  await expect.poll(async () => (await readOwner()).workspace).toEqual({
    version: 1, tableFraction: 0, lastExpandedTableFraction: original.workspace.tableFraction
  });

  await expand.click();
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  await expect(hide).toHaveAttribute('aria-pressed', 'false');
  await expect(root.locator('#scatterGraphPanel')).toHaveAttribute('aria-hidden', 'true');
  expect((await readOwner()).graphSize).toEqual(original.graphSize);
  await expect.poll(async () => (await readOwner()).workspace.tableFraction).toBe(1);

  await page.locator('#workspaceTabsList .workspace-tab').filter({ hasText: 'Welcome' }).first().click();
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${original.id}"]`).click();
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  await expect(root.locator('#scatterGraphPanel')).toHaveAttribute('aria-hidden', 'true');

  const archive = await buildArchive(page);
  await reopenArchive(page, archive, 1);
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  expect((await readOwner()).workspace.lastExpandedTableFraction).toBe(original.workspace.tableFraction);
  await expand.click();
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  await expect(hide).toHaveAttribute('aria-pressed', 'false');
  await expect(root.locator('#scatterGraphPanel')).not.toHaveAttribute('aria-hidden', 'true');
  await expect.poll(async () => (await readOwner()).workspace.tableFraction).toBeCloseTo(original.workspace.tableFraction, 5);
  expect((await readOwner()).graphSize).toEqual(original.graphSize);
});

for (const item of COMPONENT_CATALOG) {
  test(`${item.type} input layout actions are usable in all three views`, async ({ page }) => {
    test.setTimeout(90_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, item, { first: true, loadExample: true });
    await waitForComponentOwnerReady(page, item, { requireMountedRoot: true, requireIdle: true });
    const root = page.locator(`#${item.pageId}:not([hidden])`);
    const hide = root.getByRole('button', { name: 'Hide input table', exact: true });
    const expand = root.getByRole('button', { name: 'Expand input table', exact: true });
    const table = root.locator(item.type === 'venn' ? '#vennInputPanel' : `#${item.type}TablePanel`);
    const graph = root.locator(`#${item.type}GraphPanel`);
    const graphSize = () => graph.locator('.svgbox').first().evaluate(el => [
      Number(el.dataset.graphWidthPx || el.dataset.resizerBaseWidth),
      Number(el.dataset.graphHeightPx || el.dataset.resizerBaseHeight)
    ]);
    const originalGraphSize = await graphSize();
    expect(originalGraphSize.every(value => Number.isFinite(value) && value > 0)).toBe(true);
    await expect(hide).toBeVisible();
    await expect(expand).toBeVisible();
    await expect(root.locator('.workspace-input-header > .workspace-panel-actions')).toBeVisible();
    const tableBox = await table.boundingBox();
    const buttonBox = await expand.boundingBox();
    const gridHeaderBox = await root.locator('.workspace-input-host .ag-header').first().boundingBox();
    expect(gridHeaderBox).not.toBeNull();
    expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(gridHeaderBox.y + 0.1);
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(tableBox.x + tableBox.width);
    expect(buttonBox.x + buttonBox.width).toBeGreaterThan(tableBox.x + tableBox.width - 30);
    await hide.click();
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await expect(table).toHaveAttribute('aria-hidden', 'true');
    await expect(expand).toBeVisible();
    await expand.click();
    await expect(expand).toHaveAttribute('aria-pressed', 'true');
    await expect(graph).toHaveAttribute('aria-hidden', 'true');
    await expect(hide).toBeVisible();
    await expand.click();
    await expect(expand).toHaveAttribute('aria-pressed', 'false');
    await expect(table).not.toHaveAttribute('aria-hidden', 'true');
    await expect(graph).not.toHaveAttribute('aria-hidden', 'true');
    expect(await graphSize()).toEqual(originalGraphSize);
  });
}

test('input layout actions preserve independent same-component owners, data edits and undo history', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const box = COMPONENT_CATALOG.find(item => item.type === 'box');
  await openComponentFromWelcome(page, box, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, box, { requireMountedRoot: true, requireIdle: true });
  const root = page.locator('#boxPage:not([hidden])');
  const hide = root.getByRole('button', { name: 'Hide input table', exact: true });
  const expand = root.getByRole('button', { name: 'Expand input table', exact: true });
  const readActive = () => page.evaluate(() => {
    const state = window.Main.session.workspaceState;
    const tab = state.tabs.find(item => item.id === state.activeTabId);
    return { id: tab.id, workspace: tab.layoutState?.workspace };
  });
  const readCell = tabId => page.evaluate(id =>
    window.Shared.hot.__tabTablePools.box.byTab[id].instance.getDataAtCell(1, 0), tabId);

  const first = await readActive();
  await expand.click();
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(id => {
    const hot = window.Shared.hot.__tabTablePools.box.byTab[id].instance;
    hot.setDataAtCell(1, 0, 42);
  }, first.id);
  await expect.poll(() => readCell(first.id)).toBe(42);

  await openComponentFromWelcome(page, box, { first: false, loadExample: true });
  await waitForComponentOwnerReady(page, box, { requireMountedRoot: true, requireIdle: true });
  const second = await readActive();
  expect(second.id).not.toBe(first.id);
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  await expect(hide).toHaveAttribute('aria-pressed', 'false');
  expect(await readCell(second.id)).not.toBe(42);
  await hide.click();
  await expect(hide).toHaveAttribute('aria-pressed', 'true');

  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${first.id}"]`).click();
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  expect(await readCell(first.id)).toBe(42);
  await expand.click();
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  await expect(root.locator('#boxGraphPanel')).not.toHaveAttribute('aria-hidden', 'true');
  expect(await readCell(first.id)).toBe(42);
  await page.evaluate(() => window.Shared.undoManager.undo());
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.Shared.undoManager.redo());
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  const firstRestored = await readActive();

  // A document-level pointer gesture from an old owner must not survive
  // activation of another same-component workspace.
  await root.locator('#boxPanelResizer').dispatchEvent('pointerdown', {
    pointerId: 999, button: 0, clientX: 400
  });
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${second.id}"]`).click();
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  const secondBefore = await readActive();
  await page.evaluate(() => {
    for(const type of ['pointermove', 'pointerup']){
      document.dispatchEvent(new PointerEvent(type, { pointerId: 999, clientX: 800, bubbles: true }));
    }
  });
  expect(await readActive()).toEqual(secondBefore);
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  expect(await readCell(second.id)).not.toBe(42);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${first.id}"]`).click();
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  expect(await readActive()).toEqual(firstRestored);
});

for (const type of ['venn', 'surface']) {
  test(`${type} input layout actions remain usable when the panels stack`, async ({ page }) => {
    test.setTimeout(90_000);
    const item = COMPONENT_CATALOG.find(entry => entry.type === type);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, item, { first: true, loadExample: true });
    await waitForComponentOwnerReady(page, item, { requireMountedRoot: true, requireIdle: true });
    await page.setViewportSize({ width: 650, height: 900 });
    const root = page.locator(`#${item.pageId}:not([hidden])`);
    const hide = root.getByRole('button', { name: 'Hide input table', exact: true });
    const expand = root.getByRole('button', { name: 'Expand input table', exact: true });
    const table = root.locator(type === 'venn' ? '#vennInputPanel' : '#surfaceTablePanel');
    const graph = root.locator(`#${type}GraphPanel`);
    await expect.poll(() => root.locator('.wrap').evaluate(el => getComputedStyle(el).flexDirection)).toBe('column');
    await hide.click();
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await expect(table).toHaveAttribute('aria-hidden', 'true');
    await expect.poll(() => table.evaluate(el => el.getBoundingClientRect().height)).toBe(0);
    await expand.click();
    await expect(expand).toHaveAttribute('aria-pressed', 'true');
    await expect(graph).toHaveAttribute('aria-hidden', 'true');
    await expect.poll(() => graph.evaluate(el => el.getBoundingClientRect().height)).toBe(0);
    await expand.click();
    await expect(expand).toHaveAttribute('aria-pressed', 'false');
    await expect(table).not.toHaveAttribute('aria-hidden', 'true');
    await expect(graph).not.toHaveAttribute('aria-hidden', 'true');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => root.locator('.wrap').evaluate(el => getComputedStyle(el).flexDirection)).toBe('row');
    await expect(hide).toBeVisible();
    await expect(expand).toBeVisible();
  });
}

test('input header reserves space across scaling, crowded tabs and narrow splits', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requireIdle: true });
  const root = page.locator('#scatterPage:not([hidden])');
  const input = root.locator('.workspace-input-header');
  const graph = root.locator('.workspace-panel-header');
  const actions = root.locator('.workspace-panel-actions');
  const hide = actions.getByRole('button', { name: 'Hide input table' });
  const expand = actions.getByRole('button', { name: 'Expand input table' });
  const divider = root.locator('#scatterPanelResizer');
  const geometry = () => root.evaluate(el => {
    const rect = selector => el.querySelector(selector).getBoundingClientRect();
    const group = rect('.workspace-panel-actions');
    const header = rect('.workspace-input-header');
    const tabs = rect('.data-view-tabs');
    const grid = rect('.workspace-input-host .ag-header');
    return {
      verticalGap: grid.top - group.bottom,
      fitsHeader: group.right <= header.right + 0.1 && group.top >= header.top - 0.1,
      separateFromTabs: tabs.right <= group.left + 0.1
    };
  });

  // Exercise the real DataViews manager rather than inserting artificial tabs.
  await root.locator('.data-view-host').evaluate(wrapper => {
    const manager = wrapper.__dataViewsOwner;
    const data = [['X', 'Y'], [1, 2]];
    for(let i = 0; i < 8; i++){
      manager.createDerivedView({ title: 'Derived data ' + (i + 1), data, activate: false });
    }
  });
  await expect(root.locator('.data-view-tabs__tab')).toHaveCount(9);
  // CSS zoom exercises fractional layout scaling without relying on browser
  // chrome keyboard shortcuts (which are unavailable in headless browsers).
  for(const zoom of [0.8, 1, 1.25, 1.5, 2]){
    await page.evaluate(value => { document.documentElement.style.zoom = String(value); }, zoom);
    await expect(input.locator('.workspace-panel-actions')).toBeVisible();
    await expect.poll(geometry).toMatchObject({ fitsHeader: true, separateFromTabs: true });
    expect((await geometry()).verticalGap).toBeGreaterThanOrEqual(0);
  }
  await page.evaluate(() => { document.documentElement.style.zoom = ''; });
  await hide.focus();
  await page.keyboard.press('Enter');
  await expect(graph.locator('.workspace-panel-actions')).toBeVisible();
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await divider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(graph.locator('.workspace-panel-actions')).toBeVisible();
  await expect(hide).toHaveAttribute('aria-pressed', 'false');
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(input.locator('.workspace-panel-actions')).toBeVisible();
  await expect(expand).toBeFocused();
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  expect((await geometry()).verticalGap).toBeGreaterThanOrEqual(0);
  await expect(actions).toHaveCount(1);
});

test('expanding a small editable input grid replenishes its column capacity without a scroll', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const box = COMPONENT_CATALOG.find(item => item.type === 'box');
  await openComponentFromWelcome(page, box, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, box, { requireMountedRoot: true, requireIdle: true });
  const readGrid = () => page.evaluate(() => {
    const { workspaceState } = window.Main.session;
    const owner = workspaceState.tabs.find(tab => tab.id === workspaceState.activeTabId);
    const hot = window.Shared.hot.__tabTablePools.box.byTab[owner.id].instance;
    const root = document.querySelector('#boxPage:not([hidden])');
    const viewport = root.querySelector('.ag-body-viewport .ag-center-cols-viewport');
    const columns = hot.gridApi.getDisplayedCenterColumns();
    return {
      width: viewport.clientWidth,
      columnWidth: columns.reduce((sum, column) => sum + column.getActualWidth(), 0),
      cols: hot.countCols(),
      rows: hot.countRows(),
      value: hot.getDataAtCell(1, 0)
    };
  });
  const before = await readGrid();
  await page.getByRole('button', { name: 'Expand input table', exact: true }).click();
  await expect.poll(async () => (await readGrid()).width).toBeGreaterThan(before.width);
  await expect.poll(async () => {
    const grid = await readGrid();
    return grid.columnWidth - grid.width;
  }).toBeGreaterThanOrEqual(0);
  const expanded = await readGrid();
  expect(expanded.value).toEqual(before.value);
  expect(expanded.rows).toEqual(before.rows);
});


for (const type of ['box', 'line']) {
  test(type + ' spare-column edit restores exact original source matrix on undo', async ({ page }, testInfo) => {
    test.setTimeout(90000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/index.html');
    const config = COMPONENT_CATALOG.find(item => item.type === type);
    await openComponentFromWelcome(page, config, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, config, { requireMountedRoot: true, requireIdle: true });
    await ready();
    await page.evaluate(type => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[type].byTab[owner.id].instance;
      hot.loadData(type === 'line' ? [['X', 'A'], [1, 2], [2, 3]] : [['A', 'B'], [1, 2], [2, 3]], { source: 'edit', recordUndo: true });
    }, type);
    await ready();
    const read = () => page.evaluate(() => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
      return {
        data: owner.payload.data,
        grid: hot.getSourceData(),
        capacity: [hot.countRows(), hot.countCols()],
        id: owner.id,
        revision: owner.userRevision,
        axes: owner.payload.sourceAxes || null
      };
    });
    const before = await read();
    expect(before.data[0].slice(0, 2)).toEqual(type === 'line' ? ['X', 'A'] : ['A', 'B']);
    const col = Math.max(...before.data.map(row => row.length));
    if (col >= before.capacity[1]) {
      await page.evaluate(() => {
        const owner = Main.session.getActiveTab();
        const hot = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
        hot.alter('insert_col_end', hot.countCols() - 1, 7, 'autoGrow');
      });
      await ready();
    }
    const prepared = await read();
    expect(prepared.data).toEqual(before.data);
    expect(col).toBeLessThan(prepared.capacity[1]);
    await page.evaluate(col => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
      hot.setDataAtCell([[0, col, 'New dataset'], [1, col, 4], [2, col, 5]], 'edit');
    }, col);
    await ready();
    const edited = await read();
    expect(edited.data[0][col]).toBe('New dataset');
    expect(edited.data[1][col]).toBe(4);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), before.id)).toBe(true);
    await ready();
    const undone = await read();
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), before.id)).toBe(true);
    await ready();
    const redone = await read();
    await testInfo.attach('source-history', { body: JSON.stringify({ before: prepared, edited, undone, redone }), contentType: 'application/json' });
    expect.soft(undone.data).toEqual(prepared.data);
    expect.soft(undone.grid).toEqual(prepared.grid);
    expect.soft(undone.capacity).toEqual(prepared.capacity);
    expect.soft(redone.data).toEqual(edited.data);
    expect.soft(redone.grid).toEqual(edited.grid);
    expect.soft(redone.capacity).toEqual(edited.capacity);
    expect.soft(edited.revision).toBe(prepared.revision + 1);
    expect.soft(undone.revision).toBe(edited.revision + 1);
    expect.soft(redone.revision).toBe(undone.revision + 1);
    if(type === 'line'){
      expect(prepared.axes).toBeTruthy();
      const identity = ({sourceId, rowIds, columnIds}) => ({sourceId,rowIds,columnIds});
      expect.soft(identity(undone.axes)).toEqual(identity(prepared.axes));
      expect.soft(identity(redone.axes)).toEqual(identity(edited.axes));
      expect.soft(edited.axes.sourceId).toBe(prepared.axes.sourceId);
      expect.soft(edited.axes.columnIds.slice(0,prepared.axes.columnIds.length)).toEqual(prepared.axes.columnIds);
      expect.soft(undone.axes.nextColumnId).toBeGreaterThanOrEqual(edited.axes.nextColumnId);
      expect.soft(redone.axes.nextColumnId).toBeGreaterThanOrEqual(undone.axes.nextColumnId);
    }

    // Different addressed widths must not create source slots in a row
    // just because another row in the same batch extends further.
    const asymmetricCol = col + 2;
    expect(asymmetricCol).toBeLessThan(redone.capacity[1]);
    await page.evaluate(({col,asymmetricCol}) => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
      hot.setDataAtCell([[0,asymmetricCol,'Another dataset'],[1,col,8],[2,asymmetricCol,9]],'edit');
    }, {col,asymmetricCol});
    await ready();
    const asymmetric = await read();
    const expected = redone.data.map(row=>row.slice());
    for(const [row,column,value] of [[0,asymmetricCol,'Another dataset'],[1,col,8],[2,asymmetricCol,9]]){
      while(expected[row].length <= column) expected[row].push('');
      expected[row][column] = value;
    }
    await testInfo.attach('asymmetric-source-edit', {body:JSON.stringify({before:redone,asymmetric,expected}),contentType:'application/json'});
    expect.soft(asymmetric.data).toEqual(expected);
    expect.soft(asymmetric.revision).toBe(redone.revision+1);
  });
}



for (const type of ['box', 'line']) {
  test(type + ' cell history publication refusal preserves editor, owner and pointer', async ({ page }) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/index.html');
    const config = COMPONENT_CATALOG.find(item => item.type === type);
    await openComponentFromWelcome(page, config, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, config, { requireMountedRoot: true, requireIdle: true });
    await ready();
    await page.evaluate(type => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[type].byTab[owner.id].instance;
      hot.loadData(type === 'line' ? [['X', 'A'], [1, 2], [2, 3]] : [['A', 'B'], [1, 2], [2, 3]], { source: 'edit', recordUndo: true });
    }, type);
    await ready();
    const read = () => page.evaluate(() => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
      return {
        data: owner.payload.data,
        grid: hot.getSourceData(),
        capacity: [hot.countRows(), hot.countCols()],
        revision: owner.userRevision,
        axes: owner.payload.sourceAxes || null,
        dataViews: Shared.hot.getAttachedDataViewsManager(hot)?.serialize({ includeData: true }) || null,
        history: Shared.undoManager.getTabHistoryInfo({tabId:owner.id})
      };
    });
    const before = await read();
    await page.evaluate(() => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
      hot.setDataAtCell(1, 1, 42, 'edit');
    });
    await ready();
    const edited = await read();
    expect(edited.data[1][1]).toBe(42);
    expect(edited.revision).toBe(before.revision + 1);
    const replay = (direction, refuse = false) => page.evaluate(({ direction, refuse }) => {
      const session = Main.session;
      const owner = session.getActiveTab();
      const originalCommit = session.commitTabPayload;
      const originalUpdate = session.updateTabPayload;
      let attempts = 0;
      const reject = () => { attempts += 1; return false; };
      if (refuse) {
        session.commitTabPayload = reject;
        session.updateTabPayload = reject;
      }
      try {
        return { accepted: Shared.undoManager[direction]({ tabId: owner.id }), attempts };
      } finally {
        session.commitTabPayload = originalCommit;
        session.updateTabPayload = originalUpdate;
      }
    }, { direction, refuse });
    const refusedUndo = await replay('undo', true);
    expect(refusedUndo.attempts).toBeGreaterThan(0);
    expect.soft(refusedUndo.accepted).toBe(false);
    await ready();
    expect.soft(await read()).toEqual(edited);
    expect(await replay('undo')).toMatchObject({ accepted: true });
    await ready();
    const undone = await read();
    expect(undone.data).toEqual(before.data);
    expect(undone.grid).toEqual(before.grid);
    expect(undone.revision).toBe(edited.revision + 1);
    const refusedRedo = await replay('redo', true);
    expect(refusedRedo.attempts).toBeGreaterThan(0);
    expect.soft(refusedRedo.accepted).toBe(false);
    await ready();
    expect.soft(await read()).toEqual(undone);
    expect(await replay('redo')).toMatchObject({ accepted: true });
    await ready();
    const redone = await read();
    expect(redone.data).toEqual(edited.data);
    expect(redone.grid).toEqual(edited.grid);
    expect(redone.revision).toBe(undone.revision + 1);

    // Both clipboard routes must accept the same canonical/editor endpoint:
    // a small rectangle and compact rectangles with and without the bulk
    // top-left optimization. Preserve ragged widths, not just cell values.
    const paste = (text, refuse) => page.evaluate(async ({text,refuse}) => {
      const session = Main.session, owner = session.getActiveTab();
      const originalCommit = session.commitTabPayload, originalUpdate = session.updateTabPayload;
      let attempts = 0;
      session.commitTabPayload = function(...args) { attempts++; return refuse ? false : originalCommit.apply(this,args); };
      session.updateTabPayload = function(...args) { attempts++; return refuse ? false : originalUpdate.apply(this,args); };
      try {
        const transfer = new DataTransfer();
        transfer.setData('text/plain',text);
        const event = new Event('paste',{bubbles:true,cancelable:true});
        Object.defineProperty(event,'clipboardData',{value:transfer});
        Shared.hot.__tabTablePools[owner.type].byTab[owner.id].container.dispatchEvent(event);
        const deadline = performance.now()+10000;
        while(!attempts && performance.now()<deadline) await new Promise(resolve=>setTimeout(resolve,10));
        return {attempts,handled:event.defaultPrevented};
      } finally {
        session.commitTabPayload = originalCommit;
        session.updateTabPayload = originalUpdate;
      }
    },{text,refuse});
    const blocks = [
      {name:'ordinary',row:1,col:1,rows:[['81'],['82']]},
      {name:'compact offset',row:1,col:1,rows:Array.from({length:2050},(_,i)=>[String(i+81)])},
      {name:'compact bulk',row:0,col:0,rows:[type==='line'?['X','B']:['A','B'],
        ...Array.from({length:1025},(_,i)=>[String(i+1),String(i+81)])]}
    ];
    for(const block of blocks){
      await page.evaluate(({row,col})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).selectCell(row,col),block);
      await ready();
      const start = await read();
      const text = block.rows.map(row=>row.join('\t')).join('\n');
      const refused = await paste(text,true);
      expect(refused.handled).toBe(true);
      expect(refused.attempts).toBeGreaterThan(0);
      await ready();
      expect(await read(),`${block.name}: rejected clipboard`).toEqual(start);
      const published = await paste(text,false);
      expect(published.attempts).toBeGreaterThan(0);
      await ready();
      const pasted = await read();
      expect(pasted.data[block.row+block.rows.length-1][block.col+block.rows.at(-1).length-1]).toBe(block.rows.at(-1).at(-1));
      expect(pasted.revision).toBe(start.revision+1);
      expect(pasted.history.pointer).toBe(start.history.pointer+1);
      expect(await replay('undo',true)).toMatchObject({accepted:false});
      await ready();
      expect(await read(),`${block.name}: rejected Undo`).toEqual(pasted);
      expect(await replay('undo')).toMatchObject({accepted:true});
      await ready();
      const restored = await read();
      expect(restored.data).toEqual(start.data);
      expect(restored.grid).toEqual(start.grid);
      expect(restored.capacity).toEqual(start.capacity);
      expect(restored.revision).toBe(pasted.revision+1);
      expect(await replay('redo',true)).toMatchObject({accepted:false});
      await ready();
      expect(await read(),`${block.name}: rejected Redo`).toEqual(restored);
      expect(await replay('redo')).toMatchObject({accepted:true});
      await ready();
      const replayed = await read();
      expect(replayed.data).toEqual(pasted.data);
      expect(replayed.grid).toEqual(pasted.grid);
      expect(replayed.capacity).toEqual(pasted.capacity);
      expect(replayed.revision).toBe(restored.revision+1);
      expect(await replay('undo')).toMatchObject({accepted:true});
      await ready();
    }
  });
}



for (const type of ['box', 'line']) {
  test(type + ' ordinary cell publication refusal preserves editor and DataViews', async ({ page }) => {
    test.setTimeout(90000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/index.html');
    const config = COMPONENT_CATALOG.find(item => item.type === type);
    await openComponentFromWelcome(page, config, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, config, { requireMountedRoot: true, requireIdle: true });
    await ready();
    await page.evaluate(type => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[type].byTab[owner.id].instance;
      hot.loadData(type === 'line' ? [['X', 'A'], [1, 2], [2, 3]] : [['A', 'B'], [1, 2], [2, 3]], { source: 'edit', recordUndo: true });
    }, type);
    await ready();
    const read = () => page.evaluate(() => {
      const owner = Main.session.getActiveTab();
      const hot = Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
      return {
        data: owner.payload.data,
        grid: hot.getSourceData(),
        capacity: [hot.countRows(), hot.countCols()],
        revision: owner.userRevision,
        axes: owner.payload.sourceAxes || null,
        dataViews: Shared.hot.getAttachedDataViewsManager(hot)?.serialize({ includeData: true }) || null,
        history: Shared.undoManager.getTabHistoryInfo({tabId:owner.id})
      };
    });
    const initial = await read();
    await page.evaluate(() => {
      const owner = Main.session.getActiveTab();
      Shared.hot.getOwnedTable(owner).setDataAtCell(1, 1, 41, 'edit');
    });
    await ready();
    const edited = await read();
    expect(edited.data[1][1]).toBe(41);
    expect(edited.revision).toBe(initial.revision + 1);
    expect(edited.dataViews).not.toBeNull();
    for (const route of ['single', 'batch', 'populate', 'paste']) {
      const refused = await page.evaluate(async route => {
        const session = Main.session;
        const owner = session.getActiveTab();
        const originalCommit = session.commitTabPayload;
        const originalUpdate = session.updateTabPayload;
        let attempts = 0;
        const reject = () => { attempts += 1; return false; };
        session.commitTabPayload = reject;
        session.updateTabPayload = reject;
        try {
          const hot = Shared.hot.getOwnedTable(owner);
          if (route === 'batch') hot.setDataAtCell([[1, 1, 42], [2, 1, 43]], 'edit');
          else if (route === 'populate') hot.populateFromArray(1, 1, [[42], [43]], undefined, undefined, 'overwrite', 'edit');
          else if (route === 'paste') {
            hot.selectCell(1, 1);
            const transfer = new DataTransfer();
            transfer.setData('text/plain', '42\n43');
            const event = new Event('paste', { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'clipboardData', { value: transfer });
            Shared.hot.__tabTablePools[owner.type].byTab[owner.id].container.dispatchEvent(event);
            const deadline = performance.now() + 5000;
            while (!attempts && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
          }
          else hot.setDataAtCell(1, 1, 42, 'edit');
        } finally {
          session.commitTabPayload = originalCommit;
          session.updateTabPayload = originalUpdate;
        }
        return attempts;
      }, route);
      expect(refused).toBeGreaterThan(0);
      await ready();
      expect(await read(), route).toEqual(edited);
    }
    await page.evaluate(() => {
      const session = Main.session;
      const owner = session.getActiveTab();
      const hot = Shared.hot.getOwnedTable(owner);
      const originalCommit = session.commitTabPayload;
      const originalUpdate = session.updateTabPayload;
      window.__sourceEditRefusal = { attempts: 0, restore() {
        session.commitTabPayload = originalCommit;
        session.updateTabPayload = originalUpdate;
      } };
      session.commitTabPayload = session.updateTabPayload = () => {
        window.__sourceEditRefusal.attempts++;
        return false;
      };
      const rowIndex = hot.toVisualRow(1) - (Number(hot.getSettings().fixedRowsTop) || 0);
      hot.gridApi.startEditingCell({ rowIndex, colKey: 'c1' });
    });
    try {
      const input = page.locator('.ag-cell-inline-editing input.ag-text-field-input, .ag-popup-editor input.ag-text-field-input').first();
      await expect(input).toBeVisible();
      expect(await read(), 'opening editor is not a source edit').toEqual(edited);
      await input.fill('42');
      expect(await read(), 'draft input is not a source edit').toEqual(edited);
      await input.press('Enter');
      await expect.poll(() => page.evaluate(() => window.__sourceEditRefusal.attempts)).toBeGreaterThan(0);
      await ready();
      expect(await read(), 'ordinary typing before restoring commit functions').toEqual(edited);
    } finally {
      await page.evaluate(() => {
        window.__sourceEditRefusal.restore();
        delete window.__sourceEditRefusal;
      });
    }
    await ready();
    expect(await read(), 'ordinary typing').toEqual(edited);
    expect(await page.evaluate(() => Shared.undoManager.undo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
    await ready();
    const undone = await read();
    expect(undone.data).toEqual(initial.data);
    expect(undone.grid).toEqual(initial.grid);
    expect(undone.revision).toBe(edited.revision + 1);
    const startEditing = () => page.evaluate(() => {
      const hot = Shared.hot.getOwnedTable(Main.session.getActiveTab());
      hot.gridApi.startEditingCell({ rowIndex: hot.toVisualRow(1) - (Number(hot.getSettings().fixedRowsTop) || 0), colKey: 'c1' });
    });
    const input = page.locator('.ag-cell-inline-editing input.ag-text-field-input, .ag-popup-editor input.ag-text-field-input').first();
    await startEditing();
    await input.fill('99');
    await input.press('Escape');
    await ready();
    expect(await read(), 'cancelled draft').toEqual(undone);
    await startEditing();
    await input.fill('42');
    await input.press('Enter');
    await ready();
    const accepted = await read();
    expect(accepted.data[1][1]).toBe('42');
    expect(accepted.revision).toBe(undone.revision + 1);
    expect(accepted.history.pointer).toBe(undone.history.pointer + 1);
    expect(accepted.capacity).toEqual(undone.capacity);
    expect(await page.evaluate(() => Shared.undoManager.undo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
    await ready();
    expect((await read()).data).toEqual(undone.data);
    expect(await page.evaluate(() => Shared.undoManager.redo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
    await ready();
    expect((await read()).data).toEqual(accepted.data);
  });
}
