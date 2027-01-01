'use strict';
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { getComponentByType } = require('../../test-support/componentCatalog');

const types = ['box', 'scatter', 'line', 'pca', 'heatmap', 'hist', 'surface'];

async function readViews(page, type) {
  return page.evaluate(type => {
    const owner = Main.session.getActiveTab();
    const table = Shared.hot.getOwnedTable(owner);
    const manager = table['__' + type + 'DataViewsManager'];
    const views = manager.getViews();
    return {
      active: manager.getActiveViewId(),
      views: views.map(view => ({
        id: view.id, title: view.title, data: view.data,
        spec: view.transformSpec, options: view.transformOptions,
        source: view.sourceViewId
      }))
    };
  }, type);
}

for (const type of types) {
  test(type + ': shared Log10 preset executes against the owning table and supports history', async ({ page }, testInfo) => {
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/index.html');
    const component = getComponentByType(type);
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    const ownerId = await page.evaluate(() => Main.session.getActiveTab().id);
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    const root = page.locator('#' + component.pageId + ':not([hidden])');
    const toolbar = root.locator('.workspace-toolbar');
    await toolbar.getByRole('tab', { name: 'Data', exact: true }).click();
    const before = await readViews(page, type);
    expect(before.active).toBe('raw');
    await toolbar.getByRole('button', { name: 'Transform', exact: true }).click();
    const button = toolbar.getByRole('button', { name: 'Log10', exact: true });
    await expect(button).toBeVisible();
    await button.click();
    await expect.poll(async () => (await readViews(page, type)).views.length).toBe(before.views.length + 1);
    const after = await readViews(page, type);
    const view = after.views.find(v => !before.views.some(b => b.id === v.id));
    expect(view.source).toBe('raw');
    expect(view.spec).toMatchObject({ type: 'log', base: 10, pseudoCount: 0, invalidNumeric: 'missing' });
    // Check the actual owner projection against independent arithmetic,
    // respecting each component's admitted row and column boundaries.
    const witness = await page.evaluate(({type, id}) => {
      const owner = Main.session.getActiveTab(), table = Shared.hot.getOwnedTable(owner);
      const manager = table['__' + type + 'DataViewsManager'];
      const derived = manager.getView(id), raw = manager.getView(derived.sourceViewId);
      const options = derived.transformOptions;
      const startRow = Math.max(options.headerRows || 0, options.startRow || 0);
      const startCol = options.startCol || 0;
      const protectedCols = new Set(options.protectedCols || []);
      let checked = 0, invalid = 0;
      const errors = [];
      for (let r = 0; r < raw.data.length; r++) {
        for (let c = 0; c < raw.data[r].length; c++) {
          const value = raw.data[r][c], actual = derived.data[r]?.[c];
          const target = r >= startRow && c >= startCol
            && (options.endRow == null || r <= options.endRow)
            && (options.endCol == null || c <= options.endCol) && !protectedCols.has(c);
          const numeric = target ? Shared.dataTransforms.toFiniteNumber(value) : null;
          let expected = value;
          if (numeric !== null) {
            if (numeric > 0) { expected = Math.log10(numeric); checked++; }
            else { expected = ''; invalid++; }
          }
          if (actual !== expected && !(typeof expected === 'number' && typeof actual === 'number'
            && Math.abs(actual - expected) < 1e-12)) {
            if (errors.length < 5) errors.push({ r, c, expected, actual });
          }
        }
      }
      return { checked, invalid, errors, startRow, startCol };
    }, {type, id: view.id});
    expect(witness.errors).toEqual([]);
    expect(witness.checked).toBeGreaterThan(0);
    await waitForOwnerReady(page, { type, expectedTabId: ownerId, requireIdle: true, requirePublished: true });
    await page.screenshot({path: testInfo.outputPath(type + '-log10.png')});
    expect(await page.evaluate(id => Shared.undoManager.undo({tabId:id}), ownerId)).toBe(true);
    await expect.poll(async () => (await readViews(page, type)).views.length).toBe(before.views.length);
    expect((await readViews(page, type)).active).toBe('raw');
    expect(await page.evaluate(id => Shared.undoManager.redo({tabId:id}), ownerId)).toBe(true);
    await expect.poll(async () => (await readViews(page, type)).views.length).toBe(after.views.length);
    const restored = await readViews(page, type);
    expect(restored.views.find(v => v.id === view.id)).toEqual(view);
  });
}
