const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
const dendrogramSelector = '#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]';

async function waitForCells(page) {
  await page.waitForFunction(() => (
    document.querySelectorAll('#heatmapPage:not([hidden]) #heatmapSvg [data-export-layer="heatmap-cells"] rect').length >= 9
  ), null, { timeout: 60_000 });
}

async function readDendrogramOwner(page, tabId) {
  return page.evaluate(ownerTabId => {
    const tab = window.Main?.session?.workspaceState?.tabs?.find?.(entry => entry.id === ownerTabId) || null;
    const session = window.Components?.heatmap?.__testHooks?.getSession?.(ownerTabId) || null;
    const root = document.querySelector('#heatmapPage:not([hidden])');
    return {
      payload: tab?.payload?.config?.dendrogram || null,
      session: session?.state?.dendrogramSettings || null,
      renderedColor: root?.querySelector('#heatmapSvg .heatmap-dendrogram')?.getAttribute('stroke') || null,
      activeTabId: window.Main?.session?.workspaceState?.activeTabId || null
    };
  }, tabId);
}

test('Heatmap dendrogram settings stay with their tab across same-type switches', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await page.waitForSelector(dendrogramSelector, { timeout: 60_000 });
  const tabA = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
  expect(tabA).toBeTruthy();

  await page.locator(dendrogramSelector).click({ force: true });
  const panel = page.locator('.dendrogram-controls-panel');
  await expect(panel).toBeVisible();
  const mode = panel.getByRole('combobox', {name: 'Thickness mode', exact: true});
  const thickness = panel.locator('input.dendrogram-controls-panel__input--small');
  const color = panel.locator('input.dendrogram-controls-panel__color-input');
  const scope = panel.getByRole('combobox', {name: 'Scope', exact: true});
  await expect(scope).toHaveValue('row');
  await mode.selectOption('fixed');
  await thickness.fill('3.5');
  await thickness.dispatchEvent('change');
  await color.fill('#2468ac');

  const expected = { mode: 'fixed', thicknessPt: 3.5, color: '#2468ac' };
  await page.waitForFunction(({ tabId, value }) => {
    const tab = window.Main?.session?.workspaceState?.tabs?.find?.(entry => entry.id === tabId) || null;
    const session = window.Components?.heatmap?.__testHooks?.getSession?.(tabId) || null;
    const matches = source => source
      && source.mode === value.mode
      && Number(source.thicknessPt) === value.thicknessPt
      && String(source.color || '').toLowerCase() === value.color;
    return matches(session?.state?.dendrogramSettings) && matches(tab?.payload?.config?.dendrogram);
  }, { tabId: tabA, value: expected });

  const columnTree = page.locator('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="horizontal"]');
  const rowTree = page.locator(dendrogramSelector);
  const initialColumnColor = await columnTree.getAttribute('stroke');
  expect(initialColumnColor).not.toBe(expected.color);
  await columnTree.click({force: true});
  await expect(scope).toHaveValue('column');
  await expect(scope.locator('option')).toHaveText(['Row', 'Column', 'Row + column']);
  await scope.selectOption('both');
  await color.fill('#8326ac');
  await expect(rowTree).toHaveAttribute('stroke', '#8326ac');
  await expect(columnTree).toHaveAttribute('stroke', '#8326ac');
  expect(await page.evaluate(() => Shared.undoManager.undo())).toBe(true);
  await expect(rowTree).toHaveAttribute('stroke', expected.color);
  await expect(columnTree).toHaveAttribute('stroke', initialColumnColor);
  await rowTree.click({force: true});
  await expect(scope).toHaveValue('row');

  const expectedScoped = (await readDendrogramOwner(page, tabA)).payload;
  expect(expectedScoped.column.color).toBe(initialColumnColor);
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/heatmap');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const captureDendrogram = async (label, file) => {
    await page.setViewportSize({ width: 320, height: 560 });
    const toolbar = page.locator('#heatmapPage:not([hidden]) .workspace-toolbar');
    await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
    await page.evaluate(() => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector('#heatmapPage:not([hidden]) .workspace-toolbar')));
    const trigger = toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Dendrogram"]');
    await expect(trigger, `Heatmap ${label} dendrogram disclosure`).toBeVisible();
    await trigger.click();
    const tray = toolbar.locator('.workspace-toolbar__section--active .ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    const rows = await tray.locator('.ribbon-form-row').evaluateAll(nodes => nodes.filter(node => node.getClientRects().length).map(node =>
      node.querySelector('.dendrogram-controls-panel__field-label')?.textContent.trim()
        || node.querySelector('.dendrogram-controls-panel__summary-label')?.textContent.trim() || node.textContent.trim().replace(/\s+/g, ' ')));
    expect(rows).toEqual(['Scope', 'Thickness mode', 'Thickness (pt)', 'Color']);
    expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: path.join(evidenceDir, file) });
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
    return rows;
  };
  const rowFields = await captureDendrogram('rows', 'dendrogram-rows-320x560.png');
  await page.setViewportSize({ width: 1365, height: 768 });
  const columnSelector = '#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="horizontal"]';
  await expect(page.locator(columnSelector).first()).toBeVisible();
  await page.locator(columnSelector).first().click({ force: true });
  await expect(panel).toBeVisible();
  const columnFields = await captureDendrogram('columns', 'dendrogram-columns-320x560.png');
  fs.writeFileSync(path.join(evidenceDir, 'dendrogram-conditional-ledger.json'), JSON.stringify({
    viewport: { width: 320, height: 560 }, rowFields, columnFields,
    rowTrees: await page.locator('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]').count(),
    columnTrees: await page.locator(columnSelector).count()
  }, null, 2) + '\n');

  await openComponentFromWelcome(page, component, { first: false, loadExample: true });
  await waitForCells(page);
  const tabB = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
  expect(tabB).toBeTruthy();
  expect(tabB).not.toBe(tabA);
  const ownerB = await readDendrogramOwner(page, tabB);
  expect(ownerB.session?.color?.toLowerCase()).not.toBe(expected.color);
  expect(ownerB.payload?.color?.toLowerCase()).not.toBe(expected.color);

  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabA}"]`).click();
  const readyA = await waitForComponentOwnerReady(page, component, {
    expectedTabId: tabA,
    requireMountedRoot: true,
    requirePublished: true,
    timeout: 30_000
  });
  expect(readyA?.owner?.activeTabId).toBe(tabA);
  await page.locator(dendrogramSelector).click({ force: true });
  await expect(mode).toHaveValue(expected.mode);
  await expect(thickness).toHaveValue(String(expected.thicknessPt));
  await expect(color).toHaveValue(expected.color);
  const restoredA = await readDendrogramOwner(page, tabA);
  expect(restoredA.activeTabId).toBe(tabA);
  expect(restoredA.session).toEqual(expectedScoped);
  expect(restoredA.payload).toEqual(expectedScoped);
  expect(restoredA.renderedColor?.toLowerCase()).toBe(expected.color);
});
