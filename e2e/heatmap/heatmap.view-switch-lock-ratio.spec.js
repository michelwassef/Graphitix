const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { saveWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForAnimationFrame, waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { expectTargetsAtLeast24 } = require('../helpers/targetSizeAssertions');

async function waitForHeatmapCells(page) {
  await page.waitForFunction(() => {
    const cells = document.querySelectorAll('#heatmapSvg [data-export-layer="heatmap-cells"] rect');
    return cells.length >= 9;
  }, null, { timeout: 60_000 });
}

async function loadHeatmapFixture(page) {
  await page.waitForFunction(() => {
    const state = window.Components?.heatmap?.__getState?.() || null;
    return !!(state?.hot && typeof state.hot.loadData === 'function');
  }, null, { timeout: 45_000 });
  await page.evaluate(() => {
    const hot = window.Components?.heatmap?.__getState?.()?.hot || null;
    if(!hot || typeof hot.loadData !== 'function'){
      throw new Error('heatmap hot instance unavailable');
    }
    hot.loadData([
      ['Gene', 'Sample_A', 'Sample_B', 'Sample_C'],
      ['GeneA', 2.1, 2.4, 6.8],
      ['GeneB', 5.5, 5.8, 2.2],
      ['GeneC', 1.2, 1.0, 7.9],
      ['GeneD', 3.8, 3.5, 1.6],
      ['GeneE', 4.5, 4.2, 3.1]
    ], { source: 'e2e-heatmap-view-switch-fixture' });
  });
}

async function drawTimestamp(page) {
  return page.evaluate(() => {
    const state = window.Components?.heatmap?.__getState?.() || null;
    return Number(state?.performance?.draw?.timestamp || 0);
  });
}

async function waitForDrawAdvance(page, previousTimestamp, timeout = 60_000) {
  await page.waitForFunction(prev => {
    const state = window.Components?.heatmap?.__getState?.() || null;
    const draw = state?.performance?.draw || null;
    return Number(draw?.timestamp || 0) > Number(prev || 0);
  }, previousTimestamp, { timeout });
}

async function getHeatmapStateSnapshot(page) {
  return page.evaluate(() => {
    const state = window.Components?.heatmap?.__getState?.() || null;
    const checkbox = document.querySelector('#heatmapGraphPanel .resizer-aspect-checkbox');
    const svgBox = document.querySelector('#heatmapGraphPanel .svgbox');
    return {
      view: document.getElementById('heatmapView')?.value || null,
      modelType: state?.lastRenderModel?.type || null,
      checkboxChecked: !!checkbox?.checked,
      checkboxDisabled: !!checkbox?.disabled,
      lockDataset: svgBox?.dataset?.resizerAspectLocked || null,
      preserveAspectRatio: document.getElementById('heatmapSvg')?.getAttribute('preserveAspectRatio') || null
    };
  });
}

async function readHeatmapGeometry(page) {
  return page.evaluate(() => {
    const svgBox = document.querySelector('#heatmapPage:not([hidden]) #heatmapGraphPanel .svgbox');
    const svg = document.getElementById('heatmapSvg');
    const cells = Array.from(svg?.querySelectorAll?.('[data-export-layer="heatmap-cells"] rect') || []);
    const frame = svgBox?.getBoundingClientRect?.();
    const bounds = cells.reduce((acc, cell) => {
      const rect = cell.getBoundingClientRect();
      acc.left = Math.min(acc.left, rect.left);
      acc.top = Math.min(acc.top, rect.top);
      acc.right = Math.max(acc.right, rect.right);
      acc.bottom = Math.max(acc.bottom, rect.bottom);
      return acc;
    }, { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
    const matrixWidth = bounds.right - bounds.left;
    const matrixHeight = bounds.bottom - bounds.top;
    return {
      frameWidth: frame?.width || 0,
      frameHeight: frame?.height || 0,
      frameRatio: frame?.height ? frame.width / frame.height : 0,
      matrixWidth,
      matrixHeight,
      matrixRatio: matrixHeight ? matrixWidth / matrixHeight : 0,
      preserveAspectRatio: svg?.getAttribute('preserveAspectRatio') || null,
      drawSequence: Number(window.Components?.heatmap?.__getState?.()?.performance?.draw?.sequence || 0)
    };
  });
}

async function waitForStableHeatmapGeometry(page) {
  let previous = null;
  let stableSamples = 0;
  for(let attempt = 0; attempt < 50; attempt += 1){
    await waitForHeatmapCells(page);
    const current = await readHeatmapGeometry(page);
    const stable = previous
      && Math.abs(current.frameWidth - previous.frameWidth) < 0.1
      && Math.abs(current.frameHeight - previous.frameHeight) < 0.1
      && Math.abs(current.matrixWidth - previous.matrixWidth) < 0.1
      && Math.abs(current.matrixHeight - previous.matrixHeight) < 0.1;
    stableSamples = stable ? stableSamples + 1 : 0;
    if(stableSamples >= 2) return current;
    previous = current;
    await waitForAnimationFrame(page);
  }
  throw new Error('Heatmap geometry did not settle');
}

async function setHeatmapLock(page, checked) {
  const root = page.locator('#heatmapPage:not([hidden])');
  const checkbox = root.locator('.resizer-aspect-checkbox');
  await expect(checkbox).toBeEnabled();
  if((await checkbox.isChecked()) !== checked){
    const options = root.locator('.resizer-options-summary');
    await options.click();
    await checkbox.setChecked(checked);
    await options.click();
  }
  await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true });
}

async function dragHeatmapHandle(page, selector, dx, dy) {
  const handle = page.locator(`#heatmapPage:not([hidden]) .svgbox ${selector}`).first();
  await handle.scrollIntoViewIfNeeded();
  const bounds = await handle.boundingBox();
  expect(bounds).not.toBeNull();
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}

function expectRatioNear(actual, expected, relativeTolerance = 0.005) {
  expect(Math.abs(actual / expected - 1)).toBeLessThanOrEqual(relativeTolerance);
}

test.describe('Heatmap view switch and lock ratio behavior', () => {
  for (const correlationView of ['corr-columns', 'corr-rows']) {
    test(`switching from ${correlationView} to data values updates immediately and lock ratio stays user-toggleable`, async ({ page }) => {
      test.setTimeout(120_000);
      await installLocalCdnOverrides(page);
      await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

      await openComponentFromWelcome(
        page,
        { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
        { first: true }
      );
      await loadHeatmapFixture(page);
      await waitForHeatmapCells(page);

      const correlationTimestamp = await drawTimestamp(page);
      await page.selectOption('#heatmapView', correlationView);
      await waitForDrawAdvance(page, correlationTimestamp);
      await waitForComponentOwnerReady(page, 'heatmap', {
        requireMountedRoot: true,
        requireIdle: true
      });

      let snapshot = await getHeatmapStateSnapshot(page);
      expect(snapshot.view).toBe(correlationView);
      expect(snapshot.modelType).toBe('correlation');
      expect(snapshot.checkboxChecked).toBe(true);
      expect(snapshot.checkboxDisabled).toBe(true);

      let previousTs = await drawTimestamp(page);
      await page.selectOption('#heatmapView', 'values');
      await waitForDrawAdvance(page, previousTs);

      snapshot = await getHeatmapStateSnapshot(page);
      expect(snapshot.view).toBe('values');
      expect(snapshot.modelType).toBe('values');
      expect(snapshot.checkboxDisabled).toBe(false);
      expect(snapshot.checkboxChecked).toBe(false);
      expect(snapshot.lockDataset).toBe('false');
      expect(snapshot.preserveAspectRatio).toBe('none');

      const optionsSummary = page.locator('#heatmapGraphPanel .resizer-options-summary');
      await expectTargetsAtLeast24(optionsSummary, 'Heatmap graph options trigger');
      await optionsSummary.click();
      const lockRatioInMenu = page.locator('#heatmapGraphPanel .resizer-options-menu .resizer-aspect-checkbox');
      await expect(lockRatioInMenu).toBeVisible();
      await expect(lockRatioInMenu).toBeEnabled();
      await expectTargetsAtLeast24(
        page.locator('#heatmapGraphPanel .resizer-options-menu .resizer-aspect-control'),
        'Heatmap resizer Lock ratio'
      );

      await lockRatioInMenu.click();
      await expect(lockRatioInMenu).toBeChecked();

      snapshot = await getHeatmapStateSnapshot(page);
      expect(snapshot.view).toBe('values');
      expect(snapshot.modelType).toBe('values');
      expect(snapshot.checkboxDisabled).toBe(false);
      expect(snapshot.checkboxChecked).toBe(true);
      expect(snapshot.lockDataset).toBe('true');
      expect(snapshot.preserveAspectRatio).toBe('none');

      await lockRatioInMenu.click();
      await expect(lockRatioInMenu).not.toBeChecked();

      snapshot = await getHeatmapStateSnapshot(page);
      expect(snapshot.view).toBe('values');
      expect(snapshot.modelType).toBe('values');
      expect(snapshot.checkboxDisabled).toBe(false);
      expect(snapshot.checkboxChecked).toBe(false);
      expect(snapshot.lockDataset).toBe('false');
      expect(snapshot.preserveAspectRatio).toBe('none');
    });
  }

  test('Data values Lock ratio preserves current frame and matrix geometry from the first resize', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true }
    );
    await loadHeatmapFixture(page);
    await waitForHeatmapCells(page);
    const previousTs = await drawTimestamp(page);
    await page.selectOption('#heatmapView', 'values');
    await waitForDrawAdvance(page, previousTs);
    await setHeatmapLock(page, false);
    const root = page.locator('#heatmapPage:not([hidden])');
    await root.getByRole('button', { name: 'View graph at actual size', exact: true }).click();
    const options = root.locator('.resizer-options-summary');
    await options.click();
    for(const [dimension, value] of [['width', 377], ['height', 350]]){
      const field = root.getByRole('spinbutton', { name: `Graph ${dimension} in pixels`, exact: true });
      await field.fill(String(value));
      await field.press('Enter');
      await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true });
    }
    await options.click();
    // Exercise the non-unit zoom path, not only the simpler 100% projection.
    await root.getByRole('button', { name: 'Fit graph to window', exact: true }).click();

    const beforeLock = await waitForStableHeatmapGeometry(page);
    expect(beforeLock.preserveAspectRatio).toBe('none');

    await setHeatmapLock(page, true);
    const afterLock = await waitForStableHeatmapGeometry(page);
    expect(afterLock.frameWidth).toBeCloseTo(beforeLock.frameWidth, 1);
    expect(afterLock.frameHeight).toBeCloseTo(beforeLock.frameHeight, 1);
    expect(afterLock.matrixWidth).toBeCloseTo(beforeLock.matrixWidth, 1);
    expect(afterLock.matrixHeight).toBeCloseTo(beforeLock.matrixHeight, 1);
    expect(afterLock.preserveAspectRatio).toBe('none');

    await dragHeatmapHandle(page, '.resizer-vertical', 58, 0);
    const pointerEnd = await readHeatmapGeometry(page);
    const afterFirstResize = await waitForStableHeatmapGeometry(page);
    expect(Math.abs(afterFirstResize.frameWidth - pointerEnd.frameWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(afterFirstResize.frameHeight - pointerEnd.frameHeight)).toBeLessThanOrEqual(1);
    expect(afterFirstResize.drawSequence - pointerEnd.drawSequence).toBeLessThanOrEqual(1);
    expectRatioNear(afterFirstResize.matrixRatio, beforeLock.matrixRatio);
    expectRatioNear(
      afterFirstResize.matrixWidth / beforeLock.matrixWidth,
      afterFirstResize.matrixHeight / beforeLock.matrixHeight,
      0.01
    );

    await dragHeatmapHandle(page, '.resizer-vertical', -38, 0);
    const reversePointerEnd = await readHeatmapGeometry(page);
    const afterReverseResize = await waitForStableHeatmapGeometry(page);
    expect(Math.abs(afterReverseResize.frameWidth - reversePointerEnd.frameWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(afterReverseResize.frameHeight - reversePointerEnd.frameHeight)).toBeLessThanOrEqual(1);
    expect(afterReverseResize.drawSequence - reversePointerEnd.drawSequence).toBeLessThanOrEqual(1);
    expectRatioNear(afterReverseResize.matrixRatio, beforeLock.matrixRatio);

    const assertReopenedGeometry = async (before, locked) => {
      const file = testInfo.outputPath(locked ? 'locked.graph' : 'unlocked.graph');
      await saveWorkspaceArchive(page, file, {
        scope: 'workspace', snapshotKind: 'document-snapshot',
        compression: 'STORE', reason: 'heatmap-lock-ratio-reopen'
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await openWorkspaceArchive(page, file, { componentType: 'heatmap', timeout: 30000 });
      await waitForComponentOwnerReady(page, 'heatmap', {
        requireMountedRoot: true, requireIdle: true, timeout: 30000
      });
      const restored = await waitForStableHeatmapGeometry(page);
      expect((await getHeatmapStateSnapshot(page)).checkboxChecked).toBe(locked);
      for(const field of ['frameWidth', 'frameHeight', 'matrixWidth', 'matrixHeight']){
        expect(Math.abs(restored[field] - before[field]), field).toBeLessThanOrEqual(1);
      }
      expectRatioNear(restored.matrixRatio, before.matrixRatio);
      await page.locator('#heatmapSvg').screenshot({ path: testInfo.outputPath(locked ? 'locked-reopened.png' : 'unlocked-reopened.png') });
      return restored;
    };
    await page.locator('#heatmapSvg').screenshot({ path: testInfo.outputPath('locked-before-reopen.png') });
    const reopenedLocked = await assertReopenedGeometry(afterReverseResize, true);
    await setHeatmapLock(page, false);
    const afterUnlock = await waitForStableHeatmapGeometry(page);
    expect(afterUnlock.frameWidth).toBeCloseTo(reopenedLocked.frameWidth, 1);
    expect(afterUnlock.frameHeight).toBeCloseTo(reopenedLocked.frameHeight, 1);
    expect(afterUnlock.matrixWidth).toBeCloseTo(reopenedLocked.matrixWidth, 1);
    expect(afterUnlock.matrixHeight).toBeCloseTo(reopenedLocked.matrixHeight, 1);
    await page.locator('#heatmapSvg').screenshot({ path: testInfo.outputPath('unlocked-before-reopen.png') });
    await assertReopenedGeometry(afterUnlock, false);
  });
});

test('Heatmap graph options stay within a 320×400 viewport', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 400 });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, {
    type: 'heatmap',
    pageId: 'heatmapPage',
    exampleButtonId: 'heatmapLoadExample'
  }, {
    first: true,
    loadExample: true
  });

  const graphPanel = page.locator('#heatmapGraphPanel');
  const optionsSummary = graphPanel.locator('.resizer-options-summary');
  await expectTargetsAtLeast24(optionsSummary, 'Heatmap graph options trigger at 320×400');
  await optionsSummary.click();
  const menu = graphPanel.locator('.resizer-options-menu');
  await expect(menu).toBeVisible();
  const optionTargets = menu.locator([
    '.resizer-aspect-control:visible',
    '.resizer-fontresize-control:visible',
    '.resizer-title-control:visible',
    '.resizer-legend-control:visible',
    '.resizer-axeslength-summary:visible'
  ].join(', '));
  await expectTargetsAtLeast24(optionTargets, 'Heatmap visible graph-option controls at 320×400');
  const bounds = await menu.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight
    };
  });
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewportWidth);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.viewportHeight);
});
