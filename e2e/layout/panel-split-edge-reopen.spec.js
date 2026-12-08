'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');

const component = COMPONENT_CATALOG.find(item => item.type === 'scatter');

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
