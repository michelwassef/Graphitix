'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, COMPONENT_MATRIX } = require('../helpers/workspaceDriver');
const { clickExampleButton } = require('../helpers/uiDriver');

for (const type of ['box', 'scatter', 'line']) {
  test(`${type} full-table history publishes the owning payload before save`, async ({ page }) => {
    test.setTimeout(120_000);
    const component = COMPONENT_MATRIX.find(item => item.type === type);
    if (!component) throw new Error(`No workspace contract for ${type}`);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true });
    await page.waitForSelector(`#${component.pageId}:not([hidden])`, { timeout: 30_000 });
    await clickExampleButton(page, component);
    await expect.poll(() => page.evaluate(kind => {
      const tab = window.Main?.session?.getActiveTab?.();
      return tab?.type === kind && !!window.Shared?.hot?.__tabTablePools?.[kind]?.byTab?.[tab.id]?.instance;
    }, type), { timeout: 30_000 }).toBe(true);

    const result = await page.evaluate(kind => {
      const tab = window.Main.session.getActiveTab();
      const hot = window.Shared.hot.__tabTablePools[kind].byTab[tab.id].instance;
      const row = 2, col = 1;
      const before = hot.getDataAtCell(row, col);
      const edited = 123.75;
      const matrix = hot.getData().map(values => values.slice());
      matrix[row][col] = edited;
      hot.loadData(matrix, { source: 'e2e-full-table-edit', recordUndo: true });
      const changed = [hot.getDataAtCell(row, col), tab.payload?.data?.[row]?.[col]];
      const didUndo = hot.undo();
      const restored = [hot.getDataAtCell(row, col), tab.payload?.data?.[row]?.[col]];
      const didRedo = hot.redo();
      const redone = [hot.getDataAtCell(row, col), tab.payload?.data?.[row]?.[col]];
      return { before, edited, changed, didUndo, restored, didRedo, redone };
    }, type);
    expect(result.changed).toEqual([result.edited, result.edited]);
    expect(result.didUndo).toBe(true);
    expect(result.restored).toEqual([result.before, result.before]);
    expect(result.didRedo).toBe(true);
    expect(result.redone).toEqual([result.edited, result.edited]);
  });
}
