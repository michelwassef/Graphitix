const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

// A manual bound is the axis frame. Ticks are generated inside it, so the last
// tick can stop short of the bound; the drawn spine must still reach it.
function readRenderedYAxis() {
  const svg = document.querySelector('#boxPlot svg');
  if (!svg) {
    return null;
  }
  // Compare label anchors and the spine in the same SVG user space: text rects
  // carry baseline and stroke noise that would blur a one-unit assertion.
  const ticks = Array.from(svg.querySelectorAll('text[data-box-axis-tick="y"]'))
    .map(node => ({ value: Number(node.textContent), y: Number(node.getAttribute('y')) }))
    .filter(tick => Number.isFinite(tick.value) && Number.isFinite(tick.y))
    .sort((a, b) => b.value - a.value);
  const spine = svg.querySelector('line[data-box-primary-axis="y"]');
  if (!ticks.length || ticks.length < 2 || !spine) {
    return null;
  }
  const spineTop = Number(spine.getAttribute('y1'));
  const spineBottom = Number(spine.getAttribute('y2'));
  const pxPerUnit = Math.abs(ticks[0].y - ticks[1].y) / Math.abs(ticks[0].value - ticks[1].value);
  if (!Number.isFinite(pxPerUnit) || pxPerUnit <= 0 || !Number.isFinite(spineTop) || !Number.isFinite(spineBottom)) {
    return null;
  }
  const topTick = ticks[0];
  const bottomTick = ticks[ticks.length - 1];
  return {
    tickValues: ticks.map(tick => tick.value),
    renderedMax: topTick.value + (topTick.y - spineTop) / pxPerUnit,
    renderedMin: bottomTick.value - (spineBottom - bottomTick.y) / pxPerUnit
  };
}

async function readRenderedYAxisSettled(page) {
  return expect.poll(() => page.evaluate(readRenderedYAxis), { timeout: 20_000 }).not.toBeNull()
    .then(() => page.evaluate(readRenderedYAxis));
}

test('Box keeps manual axis bounds as the drawn frame when the last tick stops short', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await page.locator('#boxLoadExample').click();
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 60_000 });

  await page.locator('#boxYMin').fill('-10');
  await page.locator('#boxYMin').press('Tab');
  await page.locator('#boxYMax').fill('4');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

  const rendered = await readRenderedYAxisSettled(page);

  // Ticks stay decoration inside the frame: none is invented at the bound.
  expect(rendered.tickValues[0]).toBe(2.5);
  expect(rendered.tickValues[rendered.tickValues.length - 1]).toBe(-10);

  // The spine reaches the requested bounds instead of the outermost tick.
  expect(rendered.renderedMax).toBeCloseTo(4, 1);
  expect(rendered.renderedMin).toBeCloseTo(-10, 1);

  const bounds = await page.evaluate(() => {
    const payload = window.Components.box.getPayload();
    return { yMin: payload.config.yMin, yMax: payload.config.yMax };
  });
  expect(bounds).toEqual({ yMin: '-10', yMax: '4' });
  expect(issues.critical).toEqual([]);
});

// Out-of-range observations are clipped at the plot rail, never pinned onto the
// bound: a value of 34 must not be drawn as if it were 4, and a single outlier
// must not stretch the canvas.
function readClippedMarks() {
  const svg = document.querySelector('#boxPlot svg');
  if (!svg) {
    return null;
  }
  const layer = svg.querySelector('g[data-layer="box-data"]');
  const clipRect = svg.querySelector('clipPath[data-box-plot-area="1"] rect');
  if (!layer || !clipRect) {
    return null;
  }
  const marks = Array.from(layer.querySelectorAll('[data-box-point-interaction]'))
    .map(node => {
      const data = JSON.parse(node.getAttribute('data-box-point-interaction'));
      const cy = Number(node.getAttribute('data-point-cy') || node.getAttribute('cy'));
      return { value: Number(data.value), cy };
    })
    .filter(mark => Number.isFinite(mark.value) && Number.isFinite(mark.cy));
  return {
    clipTop: Number(clipRect.getAttribute('y')),
    clipBottom: Number(clipRect.getAttribute('y')) + Number(clipRect.getAttribute('height')),
    layerClip: layer.getAttribute('clip-path'),
    canvasHeight: Number(svg.getAttribute('height')),
    marks
  };
}

test('Box clips observations beyond a manual bound instead of pinning them to it', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await page.locator('#boxLoadExample').click();
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 60_000 });
  const autoCanvasHeight = await page.evaluate(() => Number(document.querySelector('#boxPlot svg')?.getAttribute('height')));

  await page.locator('#boxYMax').fill('6');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

  const clipped = await expect.poll(() => page.evaluate(readClippedMarks), { timeout: 20_000 }).not.toBeNull()
    .then(() => page.evaluate(readClippedMarks));

  // Marks live in a clipped layer sized to the plot rail.
  expect(clipped.layerClip).toMatch(/^url\(#/);
  expect(clipped.clipBottom).toBeGreaterThan(clipped.clipTop);

  // The example data reaches 33.9, so most observations are above the bound.
  const outOfRange = clipped.marks.filter(mark => mark.value > 6);
  expect(outOfRange.length).toBeGreaterThan(0);
  // Strictly above the rail: a pinned mark would sit exactly on it.
  outOfRange.forEach(mark => expect(mark.cy).toBeLessThan(clipped.clipTop));
  expect(clipped.marks.filter(mark => mark.value > 6 && mark.cy >= clipped.clipTop).length).toBe(0);

  // Interaction data keeps the true value rather than a clamped one.
  expect(Math.max(...clipped.marks.map(mark => mark.value))).toBeGreaterThan(30);

  // A far outlier must not enlarge the figure.
  expect(clipped.canvasHeight).toBeGreaterThan(0);
  expect(clipped.canvasHeight).toBeLessThanOrEqual(autoCanvasHeight + 1);
  expect(issues.critical).toEqual([]);
});


test('Box derives its zero line without saving an axis edit and preserves explicit overrides on reopen', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await page.locator('#boxLoadExample').click();
  await page.locator('#boxYMin').fill('-10');
  await page.locator('#boxYMin').press('Tab');
  await page.locator('#boxYMax').fill('40');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  const zero = page.locator('#boxPlot [data-box-zero-reference="1"]');
  await expect(zero).toHaveCount(1);
  const ticks = () => page.evaluate(() => window.Components.box.getPayload().config.axis.additionalTicks.y);
  expect(await ticks()).toEqual([]);
  const automaticArchive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(automaticArchive.base64, 'base64'), { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect(zero).toHaveCount(1);
  expect(await ticks()).toEqual([]);
  await page.evaluate(() => window.Components.box.__testHooks.updateAxisAdditionalTick('y', 0, { lineColor: '#ff0000', lineWidth: 3 }));
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toMatchObject([{ value: 0, lineColor: '#ff0000', lineWidth: 3, source: 'box-zero-reference-custom' }]);
  const customizedArchive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(customizedArchive.base64, 'base64'), { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toMatchObject([{ lineColor: '#ff0000', lineWidth: 3 }]);
  await expect(zero).toHaveAttribute('stroke', '#ff0000');
  await page.evaluate(() => window.Components.box.__testHooks.removeAxisAdditionalTick('y', 0));
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toEqual([]);
  await expect(zero).toHaveCount(1);
  await page.evaluate(() => window.Components.box.__testHooks.removeAxisAdditionalTick('y', 0));
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toMatchObject([{ showLine: false, source: 'box-zero-reference-custom' }]);
  await expect(zero).toHaveCount(0);
});
