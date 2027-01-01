const { test, expect } = require('@playwright/test');
const {
  openComponentFromWelcome,
  clickExpectedExampleButton
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForAnimationFrame, waitForComponentOwnerReady } = require('../helpers/contractWaits');

const HEATMAP = {
  type: 'heatmap',
  pageId: 'heatmapPage',
  exampleButtonId: 'heatmapLoadExample'
};

async function readTypography(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#heatmapPage:not([hidden])');
    const svg = root?.querySelector('#heatmapSvg');
    const title = svg?.querySelector('text[data-font-role="graphTitle"]');
    const rowLabel = svg?.querySelector('text[data-font-role="rowLabel"]');
    const box = svg?.closest('.svgbox');
    if(!title || !rowLabel || !box){
      throw new Error('Heatmap text projection is not mounted');
    }
    return {
      titleHeight: title.getBoundingClientRect().height,
      rowLabelWidth: rowLabel.getBoundingClientRect().width,
      zoom: Number(box.dataset.resizerZoomLevel || box.dataset.resizerZoom || 1)
    };
  });
}

function expectTypographyStable(actual, expected) {
  expect(Math.abs(actual.titleHeight - expected.titleHeight)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(actual.rowLabelWidth - expected.rowLabelWidth)).toBeLessThanOrEqual(1.5);
}

test('Heatmap text projection tracks fit zoom across workspace divider resizing', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, HEATMAP, { first: true });
  await clickExpectedExampleButton(page, HEATMAP.exampleButtonId);
  await waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true,
    requireIdle: true
  });

  const fullSize = await readTypography(page);
  await page.setViewportSize({ width: 740, height: 900 });
  await waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true,
    requireIdle: true
  });
  await waitForAnimationFrame(page);
  const narrow = await readTypography(page);

  const divider = page.locator('#heatmapPanelResizer');
  const bounds = await divider.boundingBox();
  expect(bounds).toBeTruthy();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 120, bounds.y + bounds.height / 2, { steps: 12 });
  await page.mouse.up();
  await waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true,
    requireIdle: true
  });
  const split = await readTypography(page);
  expect(split.zoom).toBe(narrow.zoom);
  expectTypographyStable(split, narrow);

  await page.setViewportSize({ width: 1440, height: 900 });
  await waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true,
    requireIdle: true
  });
  await waitForAnimationFrame(page);
  const restored = await readTypography(page);
  expect(restored.zoom).toBe(fullSize.zoom);
  expectTypographyStable(restored, fullSize);
});
