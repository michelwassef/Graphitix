const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { makeCategoricalRowsFixture } = require('../../test-support/prismCategoricalRowsFixture');

for(const graphType of ['strip', 'box']) {
test(`Prism categorical ${graphType} rows retain replicates and archive meaning`, async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name: 'synthetic-subject-rows.prism', mimeType: 'application/octet-stream',
    buffer: await makeCategoricalRowsFixture({ graphType })
  });
  await waitForOwnerReady(page, { type: 'box', requireMountedRoot: true, requirePublished: true, requireIdle: true });
  const read = () => page.evaluate(() => {
    const owner = window.Components.box.__testHooks.getSession(window.Main.session.getActiveTab().id);
    const payload = window.Components.box.getPayload();
    const projection = payload.config.prismGraphPresentation;
    const projected = Shared.tableImport.projectPrismCategoricalAnalysis({ data: payload.data }, projection);
    return { raw: payload.data, projection, projected: projected.data,
      connections: owner.state.visual.connectPointsAcrossDatasets,
      graphType: payload.config.graphType };
  });
  const before = await read();
  expect(before.projection.kind).toBe('categorical-row-means');
  expect(before.graphType).toBe(graphType);
  if(graphType === 'strip') expect(before.connections).toBe(true);
  expect(before.projected[0]).toHaveLength(before.projection.seriesColumns.length);
  expect(before.raw[0].length).toBeGreaterThan(before.projected[0].length);
  if(graphType === 'strip') {
    await expect(page.locator('#boxConnectPointsAcrossDatasets')).toBeChecked();
    await expect(page.locator('#boxIndividualSummary')).toHaveValue('none');
  } else {
    await expect(page.locator('#boxWhiskerRule')).toHaveValue('range');
  }
  await expect(page.locator('#boxPlot svg [data-box-point-connections="1"]')).toHaveCount(graphType === 'strip' ? 1 : 0);
  await page.evaluate(async () => {
    const tab = window.Main.session.getActiveTab();
    await window.Components.box.awaitReadyForSnapshot({ tab, tabId: tab.id, type: 'box', componentKey: 'box', timeoutMs: 20_000 });
    const context = window.Main.tabs.getSessionActionsContext();
    const blob = await window.Main.sessionActions.buildWorkspaceArchiveBlob(context, {
      scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE', useWorker: false
    });
    const file = new File([blob], 'categorical-rows.graph', { type: 'application/zip' });
    await window.Main.sessionActions.loadWorkspaceFile(context, file, { fileName: file.name });
  });
  await waitForOwnerReady(page, { type: 'box', requireMountedRoot: true, requirePublished: true, requireIdle: true });
  expect(await read()).toEqual(before);
  await expect(page.locator('#boxPlot svg [data-box-point-connections="1"]')).toHaveCount(graphType === 'strip' ? 1 : 0);
});

}
