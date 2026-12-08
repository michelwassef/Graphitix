const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

test('Line applies the selected logarithm base to axis settings and tick labels', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, {
    first: true,
    loadExample: true
  });
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });

  const logX = page.locator('#linePage:not([hidden]) #lineLogX');
  const logBaseX = page.locator('#linePage:not([hidden]) #lineLogBaseX');
  await logX.check();
  const dialog = page.getByRole('dialog', { name: 'Logarithmic scale' });
  await dialog.locator('input[value="hide"]').check();
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => page.evaluate(() => window.Components.line.getPayload().config.logX)).toBe(true);
  await expect(logBaseX).toBeEnabled();

  const xTickLabels = () => page.locator('#lineSvg text[data-font-role="xTick"]').allTextContents();
  await expect.poll(async () => (await xTickLabels()).length).toBeGreaterThan(0);
  await expect.poll(xTickLabels).toContain('10⁰');
  const base10Labels = await xTickLabels();

  await logBaseX.selectOption('2');
  await expect.poll(async () => page.evaluate(() => window.Components.line.getPayload().config.logBaseX)).toBe(2);
  await expect.poll(xTickLabels).not.toEqual(base10Labels);
  await expect.poll(xTickLabels).toEqual(expect.arrayContaining(['2×10⁰', '4×10⁰', '8×10⁰']));
});
