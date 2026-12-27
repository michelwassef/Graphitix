const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const {
  openComponentFromWelcome,
  waitForDocumentOpenComplete
} = require('../helpers/workspaceDriver');
const { clickExampleButton, activateTab } = require('../helpers/uiDriver');
const { saveWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

async function loadScatterExample(page) {
  await clickExampleButton(page, 'scatter', { requireMountedRoot: true });
  await page.waitForFunction(() => {
    const hot = window.Components?.scatter?.__getActiveHot?.();
    const data = hot?.getData?.() || [];
    return Array.isArray(data) && data.length > 2;
  }, null, { timeout: 20_000 });
}

async function waitForScatterIdle(page) {
  return waitForComponentOwnerReady(page, 'scatter', {
    requireMountedRoot: true,
    requirePublished: true,
    requireIdle: true,
    timeout: 60_000
  });
}

function hasTrendPath(page) {
  return page.evaluate(
    () => !!document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg path[data-scatter-overlay="trend"]')
  );
}

function readTrendLegendSwatches(page) {
  return page.evaluate(() => {
    const svg = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg');
    return [...(svg?.querySelectorAll('[data-legend-line="1"]') || [])].map(line => ({
      key: line.dataset.legendKey || null,
      plotObjectId: line.dataset.plotObjectId || null,
      stroke: line.getAttribute('stroke'),
      strokeWidth: line.getAttribute('stroke-width'),
      opacity: line.getAttribute('stroke-opacity'),
      dash: line.getAttribute('stroke-dasharray'),
      hasMarker: !!line.parentElement?.querySelector('[data-legend-marker="1"]')
    }));
  });
}

async function captureWorkspaceArchive(page, outputPath) {
  return saveWorkspaceArchive(page, outputPath, {
    scope: 'workspace',
    snapshotKind: 'document-snapshot',
    compression: 'STORE',
    reason: 'e2e-reopen-trend-archive'
  }).then(result => result.filePath);
}

async function dragScatterResize(page, deltaY = 80) {
  const handle = page.locator('#scatterPage:not([hidden]) .svgbox .resizer-horizontal').first();
  const box = await handle.boundingBox();
  if (!box) return;
  const x = box.x + box.width / 2;
  const y = box.y + Math.max(2, Math.min(box.height - 2, box.height / 2));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + deltaY, { steps: 12 });
  await page.mouse.up();
}

test('scatter trend line persists after reopening a saved file', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });

  await loadScatterExample(page);

  // Compute stats with trend off, then enable the trend line so the saved file has it on.
  const showLineEl = page.locator('#scatterShowLine');
  const showLegendEl = page.locator('#scatterShowLegend');
  const overlayMenu = page.locator('#scatterRegressionOverlayMenu');
  const overlayTrigger = page.locator('#scatterRegressionOverlayButton');
  await expect(showLineEl).toHaveCount(1);
  await expect(showLegendEl).toHaveCount(1);
  const graphOptions = page.locator('#scatterPage:not([hidden]) .resizer-options-summary').first();
  if (!(await showLegendEl.isVisible())) await graphOptions.click();
  await expect(showLegendEl).toBeVisible();
  if (!(await showLegendEl.isChecked())) {
    await showLegendEl.check();
    await waitForScatterIdle(page);
  }
  if (await showLineEl.isChecked()) {
    if (!(await overlayMenu.isVisible())) await overlayTrigger.click();
    await expect(showLineEl).toBeVisible();
    await showLineEl.uncheck();
    if (await overlayMenu.isVisible()) await overlayTrigger.click();
    await waitForScatterIdle(page);
  }
  await expect(page.locator('#scatterComputeStats')).toBeEnabled({ timeout: 20_000 });
  await page.locator('#scatterComputeStats').click();
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.', { timeout: 35_000 });
  expect(await readTrendLegendSwatches(page), 'a hidden trend must not remain in the legend').toEqual([]);
  if (!(await overlayMenu.isVisible())) await overlayTrigger.click();
  await expect(showLineEl).toBeVisible();
  await showLineEl.check();
  if (await overlayMenu.isVisible()) await overlayTrigger.click();
  await waitForScatterIdle(page);

  expect(await hasTrendPath(page), 'trend path should be present before save').toBe(true);
  const trendLegendBeforeSave = await readTrendLegendSwatches(page);
  expect(trendLegendBeforeSave.length, 'visible fit curves should appear beside their point markers').toBeGreaterThan(0);
  expect(trendLegendBeforeSave.every(entry => entry.hasMarker)).toBe(true);

  const archivePath = await captureWorkspaceArchive(page, testInfo.outputPath('scatter-reopen-trend.graph'));

  // Reload and reopen the saved workspace.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#workspaceSessionInput')).toHaveCount(1, { timeout: 20_000 });
  await openWorkspaceArchive(page, archivePath, {
    reload: false,
    componentType: 'scatter',
    timeout: 120_000
  });
  await waitForDocumentOpenComplete(page);

  const restoredTabId = await page.evaluate(() => {
    const tabs = window.Main?.session?.workspaceState?.tabs || [];
    return (tabs.find(t => t && t.type === 'scatter' && !t.isWelcome) || {}).id || null;
  });
  expect(restoredTabId, 'scatter tab not found after reopen').toBeTruthy();

  await activateTab(page, restoredTabId, 'scatter', { timeout: 60_000 });

  // The trend checkbox must still be checked after reopen.
  await expect(page.locator('#scatterShowLine')).toBeChecked({ timeout: 20_000 });

  // Force a live redraw (the resize handle drag) — this is exactly the interaction that
  // previously dropped the restored trend line. Then give async restore a chance to settle.
  await dragScatterResize(page, 80);
  await waitForScatterIdle(page);

  // The trend line must still be rendered — it must not flash and disappear.
  expect(
    await hasTrendPath(page),
    'trend line must remain rendered after reopening the file and a live redraw'
  ).toBe(true);
  expect(await readTrendLegendSwatches(page), 'fit legend swatches must survive archive reopening').toEqual(trendLegendBeforeSave);

  expect(issues.critical).toEqual([]);
});
