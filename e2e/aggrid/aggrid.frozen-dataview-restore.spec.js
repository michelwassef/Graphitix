'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

// Reproduces GTX-048 on an ordinary native .graph archive. A restored
// DataView may lend immutable rows to the editable AG Grid projection.
// Automatic capacity growth and explicit column editing must never write
// through those borrowed rows.
for (const type of ['scatter', 'roc', 'box', 'pca']) {
  test(`${type} native archive restores without frozen-row mutations`, async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.stack || error.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator(`#graphSelectionGrid [data-graph-type="${type}"]`)
      .getByRole('button', { name: 'Load example' }).first().click();
    await page.waitForFunction(componentType =>
      window.Main?.session?.workspaceState?.tabs?.some(tab => tab.type === componentType), type);

    await page.waitForFunction(componentType => {
      const tab = Main.session.workspaceState.tabs.find(item => item.type === componentType);
      const hot = Shared.hot.__tabTablePools?.[componentType]?.byTab?.[tab?.id]?.instance;
      return !!hot?.getDataAtRow?.(0);
    }, type);

    const before = await page.evaluate(componentType => {
      const tab = Main.session.workspaceState.tabs.find(item => item.type === componentType);
      const hot = Shared.hot.__tabTablePools?.[componentType]?.byTab?.[tab.id]?.instance;
      if (!hot) throw new Error(`${componentType}: editable AG Grid is missing`);
      return { row: hot.getDataAtRow(0).slice(0, 3), id: tab.id };
    }, type);
    const reopened = await page.evaluate(async () => {
      const context = Main.tabs.getSessionActionsContext();
      const blob = await Main.sessionActions.buildWorkspaceArchiveBlob(context, {
        scope: 'workspace', reason: 'frozen-dataview-restore-regression'
      });
      return Main.sessionActions.applyArchiveBlob(context, blob, {
        fileName: 'frozen-data-restore.graph', loadMode: 'replace'
      });
    });
    expect(reopened.status).toBe('loaded');
    await page.waitForFunction(({ componentType }) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.type === componentType);
      return !!Shared.hot.__tabTablePools?.[componentType]?.byTab?.[tab?.id]?.instance;
    }, { componentType: type });

    const result = await page.evaluate(componentType => {
      const tab = Main.session.workspaceState.tabs.find(item => item.type === componentType);
      const hot = Shared.hot.__tabTablePools[componentType].byTab[tab.id].instance;
      const firstRow = hot.getDataAtRow(0).slice(0, 3);
      const previousCols = hot.countCols();
      hot.alter('insert_col_end', previousCols - 1, 1, 'autoGrow');
      hot.alter('remove_col', previousCols, 1, 'header-menu');
      return { firstRow, currentCols: hot.countCols(), previousCols };
    }, type);
    expect(result.firstRow).toEqual(before.row);
    expect(result.currentCols).toBe(result.previousCols);
    // Allow scheduled automatic growth, which originally threw on the next frame.
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(pageErrors).toEqual([]);
  });
}
