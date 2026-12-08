const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

test('Scatter applies the selected logarithm base to axis settings and tick labels', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, {
    first: true,
    loadExample: true
  });
  await waitForComponentOwnerReady(page, 'scatter', { requireMountedRoot: true, requireIdle: true });

  const logX = page.locator('#scatterPage:not([hidden]) #scatterLogX');
  const logBaseX = page.locator('#scatterPage:not([hidden]) #scatterLogBaseX');
  await logX.check();

  const xTickLabels = () => page.locator('#scatterSvg text[data-font-role="xTick"]').allTextContents();
  await expect.poll(xTickLabels).toContain('10⁰');
  const base10Labels = await xTickLabels();

  await logBaseX.selectOption('2');
  await expect.poll(async () => page.evaluate(() => window.Components.scatter.getPayload().config.logBaseX)).toBe(2);
  await expect.poll(xTickLabels).not.toEqual(base10Labels);
  // Automatic notation is shared across logarithmic axes and represents
  // original-domain values in decimal scientific notation, not base^n text.
  await expect.poll(xTickLabels).toEqual(['4\u00d710\u2070', '8\u00d710\u2070', '1.6\u00d710\u00b9', '3.2\u00d710\u00b9']);
  const positions = await page.locator('#scatterSvg text[data-font-role="xTick"]')
    .evaluateAll(nodes => nodes.map(node => Number(node.getAttribute('x'))));
  const spacing = positions.slice(1).map((position, index) => position - positions[index]);
  expect(spacing[0]).toBeGreaterThan(0);
  spacing.forEach(gap => expect(gap).toBeCloseTo(spacing[0], 5));

  const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', useWorker: false });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'scatter' });
  await waitForComponentOwnerReady(page, 'scatter', { requireMountedRoot: true, requireIdle: true });
  await expect(logBaseX).toHaveValue('2');
  await expect.poll(xTickLabels).toEqual(['4\u00d710\u2070', '8\u00d710\u2070', '1.6\u00d710\u00b9', '3.2\u00d710\u00b9']);
});
