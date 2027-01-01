const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForAnimationFrame, waitForComponentOwnerReady } = require('../helpers/contractWaits');

const HEATMAP = {
  type: 'heatmap',
  pageId: 'heatmapPage',
  exampleButtonId: 'heatmapLoadExample'
};

async function readGraphTextGeometry(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#heatmapPage:not([hidden])');
    const svg = root?.querySelector('#heatmapSvg');
    const box = svg?.closest('.svgbox');
    if(!svg || !box){
      throw new Error('Heatmap text projection is not mounted');
    }
    const svgRect = svg.getBoundingClientRect();
    const roles = ['graphTitle', 'rowLabel', 'scaleTitle', 'scaleTick'];
    const text = Object.fromEntries(roles.map(role => [role, Array.from(
      svg.querySelectorAll(`text[data-font-role="${role}"]`)
    ).map(node => {
      const rect = node.getBoundingClientRect();
      return {
        left: rect.left - svgRect.left,
        top: rect.top - svgRect.top,
        width: rect.width,
        height: rect.height,
        right: rect.right - svgRect.left,
        bottom: rect.bottom - svgRect.top
      };
    })]));
    return {
      svgWidth: svgRect.width,
      svgHeight: svgRect.height,
      text,
      zoom: Number(box.dataset.resizerZoomLevel || box.dataset.resizerZoom || 1)
    };
  });
}

function expectImageMagnified(actual, original, scale) {
  for(const [role, originalNodes] of Object.entries(original.text)){
    const actualNodes = actual.text[role];
    expect(actualNodes).toHaveLength(originalNodes.length);
    actualNodes.forEach((node, index) => {
      const source = originalNodes[index];
      for(const dimension of ['left', 'top', 'width', 'height', 'right', 'bottom']){
        expect(Math.abs(node[dimension] - source[dimension] * scale)).toBeLessThanOrEqual(1.5);
      }
    });
  }
  expect(Math.abs(actual.svgWidth - original.svgWidth * scale)).toBeLessThanOrEqual(2);
  expect(Math.abs(actual.svgHeight - original.svgHeight * scale)).toBeLessThanOrEqual(2);
}

test('Heatmap zoom magnifies the whole existing SVG, including text', async ({ page }) => {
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

  const original = await readGraphTextGeometry(page);
  expect(original.zoom).toBe(1);
  const zoom = page.getByRole('spinbutton', { name: 'Zoom level percent', exact: true });
  await zoom.fill('62');
  await zoom.press('Enter');
  await page.waitForFunction(() => Number(
    document.querySelector('#heatmapPage:not([hidden]) .svgbox')?.dataset?.resizerZoomLevel
  ) === 0.62);
  await waitForAnimationFrame(page);
  const zoomed = await readGraphTextGeometry(page);
  expect(zoomed.zoom).toBe(0.62);
  expectImageMagnified(zoomed, original, 0.62);

  const overflow = await page.evaluate(() => {
    const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
    const svgRect = svg.getBoundingClientRect();
    return Array.from(svg.querySelectorAll('text')).flatMap(node => {
      const rect = node.getBoundingClientRect();
      const outside = rect.left < svgRect.left - 1
        || rect.right > svgRect.right + 1
        || rect.top < svgRect.top - 1
        || rect.bottom > svgRect.bottom + 1;
      if(!outside){ return []; }
      return [{
        role: node.dataset?.fontRole || node.closest('[data-font-role]')?.dataset?.fontRole || '',
        text: node.textContent
      }];
    });
  });
  expect(overflow).toEqual([]);
});
