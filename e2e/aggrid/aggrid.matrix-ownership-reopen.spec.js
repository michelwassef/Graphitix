'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

// GTX-049: a restored native table must not hand out live editable rows, and
// structural changes must advance the matrix revision without violating GTX-048.
for (const type of ['box', 'scatter', 'line', 'roc', 'pca']) {
  test(`${type} public matrix remains read-only and versioned after native reopen`, async ({ page }) => {
    test.setTimeout(120_000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.stack || error.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator(`#graphSelectionGrid [data-graph-type="${type}"]`)
      .getByRole('button', { name: 'Load example' }).first().click();
    await page.waitForFunction(componentType =>
      window.Main?.session?.workspaceState?.tabs?.some(tab => tab.type === componentType), type);

    const archiveResult = await page.evaluate(async () => {
      const context = Main.tabs.getSessionActionsContext();
      const blob = await Main.sessionActions.buildWorkspaceArchiveBlob(context, {
        scope: 'workspace', reason: 'gtx049-read-only-ownership'
      });
      return Main.sessionActions.applyArchiveBlob(context, blob, {
        fileName: 'ownership-restore.graph', loadMode: 'replace'
      });
    });
    expect(archiveResult.status).toBe('loaded');
    await page.waitForFunction(componentType => {
      const tab = Main.session.workspaceState.tabs.find(item => item.type === componentType);
      return !!Shared.hot.__tabTablePools?.[componentType]?.byTab?.[tab?.id]?.instance;
    }, type);

    const observed = await page.evaluate(componentType => {
      const tab = Main.session.workspaceState.tabs.find(item => item.type === componentType);
      const hot = Shared.hot.__tabTablePools[componentType].byTab[tab.id].instance;
      const read = hot.getSourceData();
      const sample = read[1]?.[1];
      const version = read.__graphitixMatrixRevision;
      const repeated = hot.getData() === read && hot._data === read;
      const immutable = Object.isFrozen(read) && read.every(Object.isFrozen);
      const blocked = read[1] ? !Reflect.set(read[1], 1, 'illicit edit') : true;
      const stillOriginal = Object.is(hot.getSourceData()[1]?.[1], sample);
      const beforeCols = hot.countCols();
      hot.alter('insert_col_end', beforeCols - 1, 1, 'header-menu');
      const changed = hot.getSourceData();
      const revised = changed.__graphitixMatrixRevision > version
        && changed.__graphitixMatrixSignature.includes(`cols${hot.countCols()}`);
      hot.alter('remove_col', beforeCols, 1, 'header-menu');
      return { repeated, immutable, blocked, stillOriginal, revised,
        restoredCols: hot.countCols(), beforeCols };
    }, type);
    expect(observed).toMatchObject({
      repeated: true, immutable: true, blocked: true, stillOriginal: true, revised: true
    });
    expect(observed.restoredCols).toBe(observed.beforeCols);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(pageErrors).toEqual([]);
  });
}
