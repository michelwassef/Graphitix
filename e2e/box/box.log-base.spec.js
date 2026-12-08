const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

test('Box applies the selected logarithm base to its value-axis settings and ticks', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, {
    first: true,
    loadExample: true
  });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });

  const logScale = page.locator('#boxPage:not([hidden]) #boxLogScale');
  const logBase = page.locator('#boxPage:not([hidden]) #boxLogBase');
  await logScale.check();

  const yTickLabels = () => page.locator('#boxPlot text[data-box-axis-tick="y"]').allTextContents();
  await expect.poll(yTickLabels).not.toHaveLength(0);
  const base10Labels = await yTickLabels();

  await logBase.selectOption('2');
  await expect.poll(async () => page.evaluate(() => window.Components.box.getPayload().config.logBase)).toBe(2);
  await expect.poll(yTickLabels).not.toEqual(base10Labels);
});
