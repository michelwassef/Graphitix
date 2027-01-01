const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { activateToolbarSection, clickExampleButton } = require('../helpers/uiDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { saveWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { observeStableValue, waitForComponentOwnerReady } = require('../helpers/contractWaits');

function readVerticalBoxLayoutMetrics() {
  const workspaceState = window.Main?.session?.workspaceState || null;
  const active = workspaceState?.tabs?.find(tab => tab?.id === workspaceState.activeTabId) || null;
  const root = window.Shared?.workspaceTabs?.getMountedRoot?.(active?.id, 'box') || document;
  const svg = root.querySelector('#boxPlot svg');
  if (!svg) {
    return null;
  }
  const axisLayer = svg.querySelector('g[data-layer="box-axis"]') || svg;
  const toNumber = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  const lines = Array.from(axisLayer.querySelectorAll('line'))
    .map(line => {
      const x1 = toNumber(line.getAttribute('x1'));
      const y1 = toNumber(line.getAttribute('y1'));
      const x2 = toNumber(line.getAttribute('x2'));
      const y2 = toNumber(line.getAttribute('y2'));
      const rect = line.getBoundingClientRect();
      if (x1 == null || y1 == null || x2 == null || y2 == null) {
        return null;
      }
      return {
        node: line,
        x1,
        y1,
        x2,
        y2,
        dx: Math.abs(x2 - x1),
        dy: Math.abs(y2 - y1),
        rectTop: Number.isFinite(rect?.top) ? rect.top : null,
        rectBottom: Number.isFinite(rect?.bottom) ? rect.bottom : null,
        rectHeight: Number.isFinite(rect?.height) ? rect.height : null
      };
    })
    .filter(Boolean);
  const vertical = lines.filter(line => line.dx <= 0.25 && line.dy > 1);
  const horizontal = lines.filter(line => line.dy <= 0.25 && line.dx > 1);
  const xAxis = lines.find(line => line.node.getAttribute('data-box-primary-axis') === 'x') || horizontal
    .slice()
    .sort((a, b) => {
      const ay = Number.isFinite(a.rectBottom) ? a.rectBottom : a.y1;
      const by = Number.isFinite(b.rectBottom) ? b.rectBottom : b.y1;
      return by - ay || b.dx - a.dx;
    })[0] || null;
  const minVerticalX = vertical.length
    ? Math.min(...vertical.map(line => Math.min(line.x1, line.x2)))
    : null;
  const yAxisLeftCandidates = Number.isFinite(minVerticalX)
    ? vertical.filter(line => Math.min(Math.abs(line.x1 - minVerticalX), Math.abs(line.x2 - minVerticalX)) <= 1.5)
    : [];
  const yAxis = lines.find(line => line.node.getAttribute('data-box-primary-axis') === 'y') || (yAxisLeftCandidates.length ? yAxisLeftCandidates : vertical)
    .slice()
    .sort((a, b) => b.dy - a.dy || a.x1 - b.x1)[0] || null;
  const lineCenterY = line => {
    if (line && Number.isFinite(line.y1) && Number.isFinite(line.y2)) {
      return (line.y1 + line.y2) / 2;
    }
    const top = Number(line?.rectTop);
    const bottom = Number(line?.rectBottom);
    if (Number.isFinite(top) && Number.isFinite(bottom)) {
      return (top + bottom) / 2;
    }
    return null;
  };
  const lineSpanY = line => {
    return line ? Math.abs(line.y2 - line.y1) : null;
  };
  const dataBodies = Array.from(svg.querySelectorAll('[data-box-shape="body"]'));
  const dataBottomY = dataBodies.length
    ? dataBodies.reduce((maxY, node) => {
        const rect = node.getBBox();
        const bottom = Number(rect?.y) + Number(rect?.height);
        return Number.isFinite(bottom) ? Math.max(maxY, bottom) : maxY;
      }, -Infinity)
    : null;
  const plotRoot = root.querySelector('#boxPlot');
  const zoomViewport = root.querySelector('#boxGraphPanel .resizer-zoom-viewport');
  const controlTray = root.querySelector('#boxGraphPanel .resizer-control-tray');
  const bottomTray = root.querySelector('#boxGraphPanel .resizer-bottom-tray');
  const exportControls = root.querySelector('#boxExportControls');
  const svgBox = root.querySelector('#boxGraphPanel .svgbox');
  const graphTitle = svg.querySelector('text[data-font-role="graphTitle"]');
  const significanceNodes = Array.from(svg.querySelectorAll('.box-significance-annotation:not([data-significance-hit-overlay="1"])'));
  const boxState = window.Components?.box?.__getState?.() || null;
  const cartesianPlan = svgBox?.__cartesianLayoutPlan || null;
  const minimumPlot = cartesianPlan?.minimumPlot || null;
  const baselineMargins = cartesianPlan?.baselineMargins || null;
  const targetPlotRatio = Number(cartesianPlan?.lock?.targetRatio);
  const minimumFramePlotWidth = Math.max(
    Number(minimumPlot?.width) || 0,
    (Number(minimumPlot?.height) || 0) * (Number.isFinite(targetPlotRatio) ? targetPlotRatio : 0)
  );
  const svgBoxRect = svgBox ? svgBox.getBoundingClientRect() : null;
  const cartesianTopExtensionPx = Number(svgBox?.__cartesianLayoutPlan?.contentEnvelope?.extensionTop) || 0;
  const zoomScale = Math.max(0.01, Number(svgBox?.dataset?.resizerZoomLevel || svgBox?.dataset?.resizerZoom) || 1);
  const graphEnvelopeTopPx = Number.isFinite(Number(svgBoxRect?.top))
    ? Number(svgBoxRect.top) - cartesianTopExtensionPx * zoomScale
    : null;
  const graphFrame = svgBox?.closest('.graph-frame') || null;
  const graphControlsHeader = graphFrame?.querySelector(':scope > .graph-controls-header') || null;
  const aspectRatioMeta = svgBox && svgBox.dataset
    ? Number(svgBox.dataset.resizerAspectRatio)
    : NaN;
  const aspectLockMeta = svgBox && svgBox.dataset
    ? svgBox.dataset.resizerAspectLocked === 'true'
    : null;
  const svgRect = svg.getBoundingClientRect();
  const controlTrayRect = controlTray ? controlTray.getBoundingClientRect() : null;
  const graphControlsHeaderRect = graphControlsHeader ? graphControlsHeader.getBoundingClientRect() : null;
  const graphTitleRect = graphTitle ? graphTitle.getBoundingClientRect() : null;
  const significanceTopPx = significanceNodes.length
    ? significanceNodes.reduce((top, node) => {
        const rect = node.getBoundingClientRect();
        return Number.isFinite(Number(rect?.top)) ? Math.min(top, Number(rect.top)) : top;
      }, Infinity)
    : null;
  const bottomTrayRect = bottomTray ? bottomTray.getBoundingClientRect() : null;
  const exportControlsRect = exportControls ? exportControls.getBoundingClientRect() : null;
  const controlTopCandidates = [
    Number(bottomTrayRect?.top),
    Number(exportControlsRect?.top)
  ].filter(value => Number.isFinite(value));
  const controlsTopPx = controlTopCandidates.length ? Math.min(...controlTopCandidates) : null;
  const controlsOverlapPx = Number.isFinite(controlsTopPx)
    ? Math.max(0, Number(svgRect.bottom) - controlsTopPx)
    : null;
  const plotOverflow = plotRoot ? window.getComputedStyle(plotRoot).overflow : null;
  const zoomViewportOverflow = zoomViewport ? window.getComputedStyle(zoomViewport).overflow : null;
  return {
    xAxisSpan: xAxis ? Math.abs(xAxis.x2 - xAxis.x1) : null,
    yAxisSpan: yAxis ? lineSpanY(yAxis) : null,
    yAxisTopPx: yAxis ? Math.min(
      Number.isFinite(Number(yAxis.rectTop)) ? Number(yAxis.rectTop) : yAxis.y1,
      Number.isFinite(Number(yAxis.rectBottom)) ? Number(yAxis.rectBottom) : yAxis.y2
    ) : null,
    yAxisBottomPx: yAxis ? Math.max(
      Number.isFinite(Number(yAxis.rectTop)) ? Number(yAxis.rectTop) : yAxis.y1,
      Number.isFinite(Number(yAxis.rectBottom)) ? Number(yAxis.rectBottom) : yAxis.y2
    ) : null,
    xAxisY: xAxis ? lineCenterY(xAxis) : null,
    dataBottomY: Number.isFinite(dataBottomY) ? dataBottomY : null,
    significancePathCount: svg.querySelectorAll('path.box-significance-annotation[data-sig-orientation="vertical"]').length,
    graphEnvelopeTopPx,
    controlTrayTopPx: Number.isFinite(Number(controlTrayRect?.top)) ? Number(controlTrayRect.top) : null,
    graphControlsHeaderTopPx: Number.isFinite(Number(graphControlsHeaderRect?.top)) ? Number(graphControlsHeaderRect.top) : null,
    graphControlsHeaderBottomPx: Number.isFinite(Number(graphControlsHeaderRect?.bottom)) ? Number(graphControlsHeaderRect.bottom) : null,
    controlTrayBottomPx: Number.isFinite(Number(controlTrayRect?.bottom)) ? Number(controlTrayRect.bottom) : null,
    graphTitleTopPx: Number.isFinite(Number(graphTitleRect?.top)) ? Number(graphTitleRect.top) : null,
    graphTitleBottomPx: Number.isFinite(Number(graphTitleRect?.bottom)) ? Number(graphTitleRect.bottom) : null,
    significanceTopPx: Number.isFinite(Number(significanceTopPx)) ? Number(significanceTopPx) : null,
    svgBottomPx: Number.isFinite(Number(svgRect.bottom)) ? Number(svgRect.bottom) : null,
    controlsTopPx,
    controlsOverlapPx,
    plotOverflow,
    zoomViewportOverflow,
    svgBoxWidthPx: Number.isFinite(Number(svgBoxRect?.width)) ? Number(svgBoxRect.width) : null,
    svgBoxHeightPx: Number.isFinite(Number(svgBoxRect?.height)) ? Number(svgBoxRect.height) : null,
    aspectRatioMeta: Number.isFinite(aspectRatioMeta) ? aspectRatioMeta : null,
    aspectLockMeta,
    cartesianUserFrameWidthPx: Number(cartesianPlan?.userFrame?.width) || null,
    minimumFrameWidthPx: minimumFramePlotWidth + (Number(baselineMargins?.left) || 0) + (Number(baselineMargins?.right) || 0),
    showSignificanceBars: !!boxState?.showSignificanceBars,
    significanceViewportExtensionPx: Number.isFinite(Number(boxState?.graphGeometry?.reserves?.significancePx))
      ? Number(boxState.graphGeometry?.reserves?.significancePx)
      : null,
    bottomViewportExtensionPx: Number.isFinite(Number(boxState?.graphGeometry?.reserves?.xLabelPx))
      ? Number(boxState.graphGeometry?.reserves?.xLabelPx)
      : null,
    significanceBasePlotHeightPx: Number.isFinite(Number(boxState?.significanceBasePlotHeightPx))
      ? Number(boxState.significanceBasePlotHeightPx)
      : null,
    cartesianTopExtensionPx
  };
}

function expectBoxControlsToStayInHeader(metrics) {
  expect(metrics.graphControlsHeaderTopPx).not.toBeNull();
  expect(metrics.graphControlsHeaderBottomPx).not.toBeNull();
  expect(metrics.controlTrayTopPx).not.toBeNull();
  expect(metrics.controlTrayBottomPx).not.toBeNull();
  expect(Math.abs(metrics.graphControlsHeaderBottomPx - metrics.graphEnvelopeTopPx)).toBeLessThanOrEqual(1);
  expect(metrics.controlTrayTopPx).toBeGreaterThanOrEqual(metrics.graphControlsHeaderTopPx);
  expect(metrics.controlTrayBottomPx).toBeLessThanOrEqual(metrics.graphControlsHeaderBottomPx);
  const trayCenter = (metrics.controlTrayTopPx + metrics.controlTrayBottomPx) / 2;
  const headerCenter = (metrics.graphControlsHeaderTopPx + metrics.graphControlsHeaderBottomPx) / 2;
  expect(Math.abs(trayCenter - headerCenter)).toBeLessThanOrEqual(1);
}

async function dragBoxVerticalHandle(page, deltaY) {
  const handle = page.locator('#boxGraphPanel .svgbox .resizer-horizontal');
  await expect(handle).toBeVisible();
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  if (!box) {
    throw new Error('Unable to resolve horizontal resizer handle box');
  }
  const startX = box.x + box.width / 2;
  const startY = box.y + Math.max(2, Math.min(box.height - 2, box.height / 2));
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX, startY + deltaY, { steps: 12 });
  await page.mouse.up();
}

async function dragBoxWidthHandle(page, deltaX) {
  const handle = page.locator('#boxGraphPanel .svgbox .resizer-vertical');
  await expect(handle).toBeVisible();
  await handle.scrollIntoViewIfNeeded();
  const box = await handle.boundingBox();
  if (!box) {
    throw new Error('Unable to resolve vertical resizer handle box');
  }
  const startX = box.x + Math.max(2, Math.min(box.width - 2, box.width / 2));
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + deltaX, startY, { steps: 16 });
  await page.mouse.up();
}

async function ensureBoxStatsAndSignificanceReady(page) {
  const computeButton = page.locator('#boxComputeStats');
  await expect(computeButton).toBeVisible({ timeout: 20_000 });
  const alreadyReady = await page.evaluate(() => {
    const state = window.Components?.box?.__getState?.() || null;
    return !!(
      state
      && Number(state.statsLastRunVersion) > 0
      && Number(state.statsLastRunVersion) === Number(state.statsContextVersion)
    );
  });
  if (!alreadyReady && await computeButton.isEnabled()) {
    await computeButton.click();
  }
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    if (
      state
      && Number(state.statsLastRunVersion) > 0
      && Number(state.statsLastRunVersion) === Number(state.statsContextVersion)
    ) {
      return true;
    }
    const status = document.getElementById('boxStatsStatus')?.textContent || '';
    return status.includes('Statistics up to date.');
  }, { timeout: 45_000 });
  await expect(page.locator('#boxShowSignificance')).toBeVisible();
}

async function waitForBoxOwnerIdle(page) {
  await waitForComponentOwnerReady(page, 'box', {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 30_000
  });
}

async function loadBoxExampleData(page) {
  await activateToolbarSection(page, 'box', 'Data');
  await expect(page.locator('#boxLoadExample')).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    return !!state?.hot && typeof state.hot.loadData === 'function';
  }, null, { timeout: 20_000 });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await clickExampleButton(page, 'box');
    const loaded = await page.waitForFunction(() => {
      const state = window.Components?.box?.__getState?.() || null;
      const data = state?.hot?.getData?.() || [];
      let numericCount = 0;
      for (const row of data) {
        if (!Array.isArray(row)) continue;
        for (const cell of row) {
          if (Number.isFinite(Number(cell))) {
            numericCount += 1;
          }
        }
      }
      return numericCount >= 12;
    }, null, { timeout: 4_000 }).then(() => true).catch(() => false);
    if (loaded) {
      return;
    }
  }
  throw new Error('Box example data did not load');
}

async function loadTwoGroupBoxData(page) {
  await page.waitForFunction(() => {
    const hot = window.Components?.box?.__getState?.()?.hot;
    return !!hot && typeof hot.loadData === 'function';
  }, null, { timeout: 20_000 });
  await page.evaluate(() => {
    const state = window.Components.box.__getState();
    state.hot.loadData([
      ['Group 1', 'Group 2'],
      [0.00021794, 0.00137663],
      [0.00194322, 0.0004429],
      [0.00141484, 0.00018088],
      [0.00070079, 0.000000052]
    ], {
      source: 'e2e:box-two-group-first-significance-layout',
      recordUndo: false
    });
  });
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    const svg = document.querySelector('#boxPlot svg');
    return !!svg && Number(state?.statsContextVersion) > 0;
  }, null, { timeout: 20_000 });
}

async function setBoxSignificanceToggle(page, enabled) {
  const toggle = page.locator('#boxShowSignificance');
  await expect(toggle).toBeVisible();
  const isEnabled = await toggle.isEnabled();
  if (isEnabled) {
    if (enabled) {
      await toggle.check();
    } else {
      await toggle.uncheck();
    }
    await waitForComponentOwnerReady(page, 'box', {
      requireMountedRoot: true,
      requireIdle: true,
      timeout: 20_000
    });
    return;
  }
  await page.evaluate((value) => {
    const el = document.getElementById('boxShowSignificance');
    if (!el) return;
    el.checked = !!value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, enabled);
}

test('two-group statistics apply significance reserve on the first annotated draw', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadTwoGroupBoxData(page);

  const before = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(before).not.toBeNull();
  expect(before.significancePathCount).toBe(0);

  await page.locator('#boxComputeStats').click();
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    return Number(state?.statsLastRunVersion) > 0
      && Number(state.statsLastRunVersion) === Number(state.statsContextVersion)
      && state.showSignificanceBars === true
      && state.significanceMaxLevel === 0
      && Number(state.graphGeometry?.reserves?.significancePx) > 0
      && document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0;
  }, null, { timeout: 45_000 });
  await expectBoxDrawsToSettle(page, 2);

  const after = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(after).not.toBeNull();
  expect(after.significancePathCount).toBeGreaterThan(0);
  expect(after.significanceViewportExtensionPx).toBeGreaterThan(0);
  expect(Math.abs(after.svgBoxHeightPx - before.svgBoxHeightPx)).toBeLessThanOrEqual(2);
  expect(after.cartesianTopExtensionPx).toBeGreaterThan(0);
  expect(Math.abs(after.yAxisSpan - before.yAxisSpan)).toBeLessThanOrEqual(7);
  expect(issues.critical).toEqual([]);
});


for (const overallOnly of [false, true]) {
  test(`two-group comparisons survive a previously enabled overall test (${overallOnly ? 'overall only' : 'overall and comparisons'})`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
    const rows = [
      ['VC 0.5 mg', 'VC 1.0 mg', 'Group 3'],
      [4.2, 16.5, 2], [11.5, 16.5, 3], [7.3, 15.2, 4], [5.8, 17.3, 5],
      [6.4, 22.5, 6], [10, 17.3, 7], [11.2, 13.6, 8], [11.2, 14.5, 9],
      [5.2, 18.8, 10], [7, 15.5, 11]
    ];
    const load = async count => {
      await page.evaluate(({ rows, count }) => window.Components.box.__getState().hot.loadData(
        rows.map(row => row.slice(0, count)), { source: 'e2e:box-inference-scope', recordUndo: false }
      ), { rows, count });
      await expect.poll(() => page.evaluate(() => window.Components.box.__getState().selectedCols.size)).toBe(count);
      await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
    };
    await load(3);
    const overall = page.locator('[data-box-stats-control="run-omnibus"]');
    const pairwise = page.locator('[data-box-stats-control="run-pairwise"]');
    // The default is automatic; explicitly enable the stored preference.
    await overall.uncheck();
    await overall.check();
    if (overallOnly) await pairwise.uncheck();
    await load(2);
    await expect(overall).toHaveCount(0);
    await expect(pairwise).toHaveCount(0);
    await page.locator('#boxComputeStats').click();
    await expect(page.locator('#boxStatsStatus')).toHaveText('Statistics up to date.');
    await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(1);
    await expect(page.locator('#boxPlot text.box-significance-annotation')).toHaveCount(1);
    const stats = await page.evaluate(() => window.Components.box.getPayload().config.stats);
    expect(stats.runOmnibus).toBe(true);
    expect(stats.runPairwise).toBe(overallOnly ? false : null);
    expect(stats.lastRunVersion).toBeGreaterThan(0);
    expect(stats.annotationModel.pairs).toHaveLength(1);
    if (overallOnly) {
      const firstOwner = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
      await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' });
      await load(2);
      const secondStats = await page.evaluate(() => window.Components.box.getPayload().config.stats);
      expect(secondStats.runOmnibus).toBeNull();
      expect(secondStats.runPairwise).toBeNull();
      expect(secondStats.annotationModel).toBeNull();
      await page.locator('#boxComputeStats').click();
      await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(1);
      await page.evaluate(id => window.Main.tabs.activateTab(id, { reason: 'box-inference-scope-owner-return' }), firstOwner);
      await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
      await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(1);
      const archive = testInfo.outputPath('box-inference-scope.graph');
      await saveWorkspaceArchive(page, archive, {
        scope: 'workspace', captureActive: true, payloadMode: 'adaptive', awaitPreviews: true,
        reason: 'box-inference-scope-reopen'
      });
      await openWorkspaceArchive(page, archive, { componentType: 'box', timeout: 45_000 });
      await waitForDocumentOpenComplete(page);
      await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
      await expect(page.locator('#boxStatsStatus')).toHaveText('Statistics up to date.');
      await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(1);
      const restored = await page.evaluate(() => window.Components.box.getPayload().config.stats);
      expect(restored.runOmnibus).toBe(true);
      expect(restored.runPairwise).toBe(false);
      expect(restored.annotationModel.pairs).toEqual(stats.annotationModel.pairs);
    }
    // Returning to three datasets reactivates the saved preference.
    await load(3);
    await expect(overall).toBeChecked();
    if (overallOnly) await expect(pairwise).not.toBeChecked();
    else await expect(pairwise).toBeChecked();
    expect(issues.critical).toEqual([]);
  });
}

test('an unavailable raw Box inference is not published as a successful calculation', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadTwoGroupBoxData(page);
  await page.locator('#statCol1').uncheck();
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toHaveText('Select at least two columns for statistical analysis.');
  await expect(page.locator('#boxShowSignificance')).toBeDisabled();
  await expect(page.locator('#boxShowSignificance')).not.toBeChecked();
  await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(0);
  const toolbar = page.locator('#boxPage:not([hidden]) .workspace-toolbar');
  await toolbar.getByRole('tab', { name: 'Format', exact: true }).click();
  await expect(toolbar.locator('.workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Label format"]'))
    .toHaveCount(0);
  const stats = await page.evaluate(() => window.Components.box.getPayload().config.stats);
  expect(stats.lastRunVersion).toBe(0);
  expect(stats.annotationModel).toBeNull();
  await page.locator('#statCol1').check();
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toHaveText('Statistics up to date.');
  await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(1);
  expect(issues.critical).toEqual([]);
});

test('significance toolbar places the label selector before scientific formatting', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await page.getByRole('tab', { name: 'Format', exact: true }).click();
  await loadTwoGroupBoxData(page);
  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await page.waitForFunction(() => document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0, null, { timeout: 45_000 });
  await page.locator('#boxPlot path.box-significance-hit-overlay').first().dispatchEvent('click');
  const panel = page.locator('.font-toolbar-host--visible .significance-controls-panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('.font-toolbar-host--visible .font-controls-panel')).toBeVisible();
  await expect(page.locator('.font-toolbar-host--visible > .workspace-toolbar__panel:visible')).toHaveCount(2);
  expect(await panel.evaluate(node => ({ hidden: node.hidden, inlineDisplay: node.style.display, display: getComputedStyle(node).display })))
    .toEqual({ hidden: false, inlineDisplay: '', display: 'flex' });
  const squareRadii = await page.locator(
    '.font-toolbar-host--visible .significance-controls-panel__input--square:visible'
  ).evaluateAll(nodes => nodes.map(node => getComputedStyle(node).borderRadius));
  expect(squareRadii.length).toBeGreaterThan(0);
  expect(new Set(squareRadii)).toEqual(new Set(['0px']));

  const toolbarState = await page.evaluate(() => {
    const panel = document.querySelector('.font-toolbar-host--visible .significance-controls-panel');
    const fieldState = label => {
      const field = Array.from(panel?.querySelectorAll('.significance-controls-panel__field') || [])
        .find(candidate => candidate.querySelector('.significance-controls-panel__field-label')?.textContent === label);
      return field ? { hidden: field.hidden, inlineDisplay: field.style.display } : null;
    };
    return {
      fields: Array.from(panel?.querySelectorAll('.significance-controls-panel__field') || [])
        .map(field => field.querySelector('.significance-controls-panel__field-label')?.textContent),
      mode: document.querySelector('[data-significance-label-mode]')?.value || null,
      conditionalFields: ['Whisker style', 'Label', 'Decimals'].map(label => ({ label, ...fieldState(label) }))
    };
  });
  expect(toolbarState.fields).toEqual(['Style', 'Whiskers', 'Whisker style', 'Label', 'Scientific', 'Decimals']);
  expect(toolbarState.mode).toBe('p');
  expect(toolbarState.conditionalFields).toEqual([
    { label: 'Whisker style', hidden: false, inlineDisplay: '' },
    { label: 'Label', hidden: false, inlineDisplay: '' },
    // Decimal precision now belongs to shared statistical reporting, not
    // a figure-local override. The compatibility field must stay hidden.
    { label: 'Decimals', hidden: true, inlineDisplay: '' }
  ]);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.evaluate(() => window.Shared?.toolbarOverflow?.refresh?.(document.querySelector('#boxPage:not([hidden]) .workspace-toolbar')));
  const host = page.locator('.font-toolbar-host--visible').last();
  const triggerNames = await host.locator('[data-ribbon-disclosure="1"]').evaluateAll(nodes => nodes
    .filter(node => node.getClientRects().length).map(node => node.getAttribute('aria-label')));
  const evidenceDir = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30/box');
  fs.mkdirSync(evidenceDir, { recursive: true });
  const captures = [];
  for (const label of ['Label format', 'Significance', 'Text style', 'Text']) {
    const trigger = host.locator(`[data-ribbon-disclosure="1"][aria-label="${label}"]`);
    if (!await trigger.isVisible()) continue;
    await trigger.click();
    const tray = host.locator('.ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    const fields = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length).map(row =>
      row.querySelector('.significance-controls-panel__field-label')?.textContent.trim()
        || row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
    if (label === 'Label format') expect(fields).toEqual(['Label', 'Scientific']);
    if (label === 'Significance') expect(fields).toEqual(['Style', 'Whiskers', 'Whisker style', 'Label', 'Scientific']);
    expect(await tray.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const file = `significance-${label.toLowerCase().replace(/\s+/g, '-')}-320x560.png`;
    await page.screenshot({ path: path.join(evidenceDir, file) });
    captures.push({ label, fields, file });
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
  }
  const labelTrigger = page.locator('#boxPage:not([hidden]) .workspace-toolbar .workspace-toolbar__section--active [data-ribbon-disclosure="1"][aria-label="Significance"]');
  const captureLabelMode = async (mode, file) => {
    await labelTrigger.click();
    const tray = page.locator('#boxPage:not([hidden]) .workspace-toolbar .ribbon-tray:not([hidden])');
    await expect(tray).toBeVisible();
    await tray.locator('[data-significance-label-mode]').selectOption(mode === 'p-exact' || mode === 'p-scientific' ? 'p' : mode);
    const scientific = tray.getByLabel('Toggle scientific notation for significance p-values', { exact: true });
    if (mode === 'p-scientific') await scientific.check();
    if (mode === 'p-exact') await scientific.uncheck();
    const fields = await tray.locator('.ribbon-form-row').evaluateAll(rows => rows.filter(row => row.getClientRects().length).map(row =>
      row.querySelector('.significance-controls-panel__field-label')?.textContent.trim()
        || row.querySelector('span')?.textContent.trim() || row.textContent.trim().replace(/\s+/g, ' ')));
    expect(fields).toEqual(mode.startsWith('p-')
      ? ['Style', 'Whiskers', 'Whisker style', 'Label', 'Scientific']
      : ['Style', 'Whiskers', 'Whisker style', 'Label']);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: path.join(evidenceDir, file) });
    captures.push({ label: 'Label format', mode, fields, file });
    await page.keyboard.press('Escape');
    await expect(tray).toBeHidden();
  };
  await captureLabelMode('stars', 'significance-label-stars-320x560.png');
  await captureLabelMode('decision', 'significance-label-decision-320x560.png');
  await captureLabelMode('p-exact', 'significance-label-p-exact-320x560.png');
  await captureLabelMode('p-scientific', 'significance-label-p-scientific-320x560.png');
  testInfo.attach('significance-dropdown-conditional-ledger.json', {
    body: Buffer.from(JSON.stringify({ viewport: { width: 320, height: 560 }, triggerNames, captures }, null, 2)),
    contentType: 'application/json'
  });
  fs.writeFileSync(path.join(evidenceDir, 'conditional-ledger.json'), JSON.stringify({
    viewport: { width: 320, height: 560 }, triggerNames, captures
  }, null, 2) + '\n');
  expect(issues.critical).toEqual([]);
});

async function setBoxLockRatioToggle(page, enabled) {
  await page.evaluate((value) => {
    const el = document.querySelector('#boxGraphPanel .resizer-aspect-checkbox');
    if (!el) return;
    el.checked = !!value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, enabled);
  await waitForComponentOwnerReady(page, 'box', {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 20_000
  });
}

async function readBoxDrawToken(page) {
  return page.evaluate(() => Number(window.Components?.box?.__getState?.()?.drawToken) || 0);
}

async function expectBoxDrawsToSettle(page, maxDelta = 2) {
  const before = await readBoxDrawToken(page);
  const observation = await observeStableValue(page, () => readBoxDrawToken(page), {
    durationMs: 1_400,
    label: 'Box post-significance draw count',
    isStable: (initial, current) => current - initial <= maxDelta
  });
  const after = observation.latest;
  expect(after - before).toBeLessThanOrEqual(maxDelta);
}

async function getActiveWorkspaceTabId(page) {
  return page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
}

async function activateWelcomeTab(page) {
  await page.evaluate(() => {
    const welcomeTab = window.Main?.session?.workspaceState?.tabs?.find(tab => tab?.isWelcome);
    if (!welcomeTab?.id || typeof window.Main?.tabs?.activateTab !== 'function') {
      throw new Error('Welcome tab is not available');
    }
    window.Main.tabs.activateTab(welcomeTab.id, { reason: 'e2e-box-pairwise-away' });
  });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
}

async function activateWorkspaceTab(page, tabId) {
  await page.evaluate((id) => {
    if (!id || typeof window.Main?.tabs?.activateTab !== 'function') {
      throw new Error('Workspace tab is not available');
    }
    window.Main.tabs.activateTab(id, { reason: 'e2e-box-pairwise-back' });
  }, tabId);
  await page.waitForSelector('#boxPage:not([hidden])', { timeout: 20_000 });
  await waitForBoxOwnerIdle(page);
}

async function openAdditionalEmptyComponentTab(page, component) {
  await openComponentFromWelcome(page, component, { first: false });
}

async function waitForVerticalSignificanceAnnotations(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0,
    null,
    { timeout: 20_000 }
  );
}

test('flipped adaptive whiskers clear full-width P-value labels', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  const layout = await page.evaluate(() => {
    const hooks = window.Components?.box?.__testHooks;
    const payload = window.Components.box.getPayload();
    payload.config.significanceLabelMode = 'p';
    window.Components.box.loadFromPayload(payload, {
      tabId: window.Main.session.workspaceState.activeTabId,
      suppressDraw: true,
      reason: 'e2e-flipped-annotation-fixture'
    });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 800 420');
    svg.setAttribute('width', '800');
    svg.setAttribute('height', '420');
    svg.style.position = 'absolute';
    svg.style.left = '-10000px';
    document.body.appendChild(svg);
    const centers = [70, 130, 190, 250, 310];
    const runtime = hooks.buildBoxPairAnnotationRuntime({
      svg,
      traces: centers.map(() => ({ rawY: [12, 16] })),
      significanceEnabled: true,
      annotationOpts: {
        orientation: 'horizontal',
        showWhiskers: true,
        whiskerMode: 'adaptive',
        fontSize: 20,
        strokeWidth: 1,
        pScientific: false,
        pDecimals: 2
      },
      helpers: {
        annotationStyle: {
          orientation: 'horizontal',
          showWhiskers: true,
          whiskerMode: 'adaptive',
          fontSize: 20,
          strokeWidth: 1,
          pScientific: false,
          pDecimals: 2
        }
      },
      orientation: 'horizontal',
      categoryCenter: idx => centers[idx],
      valueToCoord: value => value * 10,
      annotationBracketSize: 10,
      annotationMaxByTrace: centers.map(() => 16)
    });
    const pairs = [];
    for(let ai = 0; ai < centers.length - 1; ai += 1){
      for(let bi = ai + 1; bi < centers.length; bi += 1){
        // Retain exact unity and a long decimal label under the shared
        // precision policy (which no longer pads unity to 1.00).
        pairs.push({ ai, bi, rangeMax: 16, p: [1, 0.55, 0.875][(ai + bi) % 3] });
      }
    }
    runtime.renderPairs(pairs);

    const labels = Array.from(svg.querySelectorAll('text.box-significance-annotation'))
      .map(node => {
        const bbox = node.getBBox();
        return {
          text: node.textContent,
          left: bbox.x,
          right: bbox.x + bbox.width,
          top: bbox.y,
          bottom: bbox.y + bbox.height
        };
      });
    const paths = Array.from(svg.querySelectorAll('path.box-significance-annotation'));
    const pathGeometry = paths.map(path => {
      const values = String(path.getAttribute('d') || '').match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
      return {
        inner: Number(path.getAttribute('data-sig-inner')),
        level: Number(path.getAttribute('data-sig-level')),
        top: Math.min(Number(path.getAttribute('data-sig-x1')), Number(path.getAttribute('data-sig-x2'))),
        bottom: Math.max(Number(path.getAttribute('data-sig-x1')), Number(path.getAttribute('data-sig-x2'))),
        values
      };
    });
    const segments = pathGeometry
      .flatMap((geometry, pathIndex) => {
        const values = geometry.values;
        if(values.length < 8){
          return [];
        }
        return [
          { pathIndex, level: geometry.level, left: Math.min(values[0], values[2]), right: Math.max(values[0], values[2]), y: values[1] },
          { pathIndex, level: geometry.level, left: Math.min(values[4], values[6]), right: Math.max(values[4], values[6]), y: values[5] }
        ];
      });
    const collisions = [];
    segments.forEach((segment, segmentIndex) => {
      labels.forEach(label => {
        const crossesLabelRow = segment.y >= label.top && segment.y <= label.bottom;
        const overlapsLabelWidth = segment.right > label.left && segment.left < label.right;
        if(crossesLabelRow && overlapsLabelWidth){
          collisions.push({ segmentIndex, segment, label });
        }
      });
    });
    const staleLevelEndpoints = [];
    segments.forEach(segment => {
      const precedingSpines = pathGeometry
        .slice(0, segment.pathIndex)
        .filter(geometry =>
          geometry.level < segment.level
          && segment.y >= geometry.top - 8
          && segment.y <= geometry.bottom + 8
        )
        .map(geometry => geometry.inner)
        .filter(Number.isFinite);
      if(!precedingSpines.length){
        return;
      }
      const furthestPrecedingSpine = Math.max(...precedingSpines);
      if(segment.left < furthestPrecedingSpine){
        staleLevelEndpoints.push({ segment, furthestPrecedingSpine });
      }
    });
    const result = {
      collisions,
      staleLevelEndpoints,
      labelTexts: labels.map(label => label.text),
      labelCount: labels.length,
      pathCount: svg.querySelectorAll('path.box-significance-annotation').length
    };
    svg.remove();
    return result;
  });

  expect(layout.labelCount).toBe(10);
  expect(layout.pathCount).toBe(10);
  expect(new Set(layout.labelTexts)).toEqual(new Set(['0.55', '1', '0.875']));
  expect(layout.collisions, JSON.stringify(layout.collisions)).toEqual([]);
  expect(layout.staleLevelEndpoints, JSON.stringify(layout.staleLevelEndpoints)).toEqual([]);
  expect(issues.critical).toEqual([]);
});

test('box versus-reference significance stacks correctly when the reference is the last dataset', async ({ page }) => {
  test.setTimeout(90_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadBoxExampleData(page);
  await page.locator('#boxGraphType').selectOption('strip');
  await waitForBoxOwnerIdle(page);

  await page.locator('#boxStatsScope').selectOption('reference');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('label')).some(label => label.textContent?.trim() === 'Reference'));
  const referenceIndex = await page.evaluate(() => {
    const label = Array.from(document.querySelectorAll('label')).find(node => node.textContent?.trim() === 'Reference');
    const select = label?.parentElement?.querySelector('select');
    if (!select || !select.options.length) {
      throw new Error('Reference selector is unavailable');
    }
    const lastIndex = select.options.length - 1;
    select.value = String(lastIndex);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return lastIndex;
  });
  expect(referenceIndex).toBe(5);

  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await waitForVerticalSignificanceAnnotations(page);
  await waitForBoxOwnerIdle(page);

  const layout = await page.evaluate(() => {
    const state = window.Components?.box?.__getState?.() || null;
    const paths = Array.from(document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]'));
    return {
      pairCount: paths.length,
      levels: paths.map(path => Number(path.getAttribute('data-sig-level'))).filter(Number.isFinite).sort((a, b) => a - b),
      modelPairs: Array.isArray(state?.statsLastAnnotationModel?.pairs)
        ? state.statsLastAnnotationModel.pairs.map(pair => ({ ai: pair.ai, bi: pair.bi }))
        : []
    };
  });

  expect(layout.pairCount).toBe(5);
  expect(layout.levels).toEqual([0, 1, 2, 3, 4]);
  expect(layout.modelPairs).toHaveLength(5);
  expect(layout.modelPairs.every(pair => pair.ai === 5 && pair.bi >= 0 && pair.bi < 5)).toBe(true);
  expect(issues.critical).toEqual([]);
});

test('box pairwise significance stays stable without manual resize and after tab restore', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  const boxTabId = await getActiveWorkspaceTabId(page);
  expect(boxTabId).toBeTruthy();

  await loadBoxExampleData(page);
  await page.locator('#boxGraphType').selectOption('strip');
  const frameStyle = page.locator('[data-cartesian-axis-presentation-host="box"] [data-axis-presentation-field="frameStyle"]');
  await expect(frameStyle).toBeVisible();
  await frameStyle.selectOption('plain');
  await expect(frameStyle).toHaveValue('plain');
  await waitForBoxOwnerIdle(page);
  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await waitForVerticalSignificanceAnnotations(page);
  await waitForBoxOwnerIdle(page);
  await expectBoxDrawsToSettle(page, 2);
  await expect.poll(
    () => page.locator('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').count(),
    { timeout: 20_000 }
  ).toBeGreaterThan(0);
  const readFrameContainment = () => page.evaluate(() => {
    const svg = document.querySelector('#boxPlot svg');
    const svgBox = document.querySelector('#boxGraphPanel .svgbox');
    const plan = svgBox?.__cartesianLayoutPlan || null;
    const significanceLayer = svg.querySelector('[data-box-significance-layer="1"]');
    const frame = svg.querySelector('g[data-box-frame="1"]');
    const top = frame?.querySelector('[data-presentation-part="frame"][data-frame-edge="top"]');
    const right = frame?.querySelector('[data-presentation-part="frame"][data-frame-edge="right"]');
    const leftExtension = frame?.querySelector('[data-box-frame-extension="left"]');
    const inverse = svg.getScreenCTM().inverse();
    const toSvgY = (node, x, y) => new DOMPoint(x, y)
      .matrixTransform(node.getScreenCTM()).matrixTransform(inverse).y;
    const lineY = node => node ? toSvgY(node, Number(node.getAttribute('x1')), Number(node.getAttribute('y1'))) : null;
    const bounds = significanceLayer?.querySelector('.box-significance-annotation') ? significanceLayer.getBBox() : null;
    const annotationPaths = Array.from(significanceLayer?.querySelectorAll('path.box-significance-annotation') || [])
      .map(node => node.getAttribute('d'));
    const annotationLabels = Array.from(significanceLayer?.querySelectorAll('text.box-significance-annotation') || [])
      .map(node => ({ text: node.textContent, x: node.getAttribute('x'), y: node.getAttribute('y'), fontSize: node.getAttribute('font-size') }));
    return {
      annotationTop: bounds ? toSvgY(significanceLayer, bounds.x, bounds.y) : null,
      frameTop: lineY(top),
      plotTop: Number(svg.dataset.cartesianPlotY),
      rightTop: lineY(right),
      hasLeftExtension: !!leftExtension,
      visible: !!top && !!right && getComputedStyle(frame).display !== 'none',
      viewBox: svg.getAttribute('viewBox'),
      userFrame: plan?.userFrame || null,
      plotRect: plan?.plotRect || null,
      contentEnvelope: plan?.contentEnvelope || null,
      annotationPaths,
      annotationLabels
    };
  });
  const frameContainment = await readFrameContainment();
  expect(frameContainment.visible).toBe(true);
  expect(frameContainment.frameTop).toBeLessThan(frameContainment.plotTop);
  expect(frameContainment.frameTop).toBeLessThanOrEqual(frameContainment.annotationTop - 3);
  expect(frameContainment.rightTop).toBeCloseTo(frameContainment.frameTop, 6);
  expect(frameContainment.hasLeftExtension).toBe(true);

  await activateWelcomeTab(page);
  await activateWorkspaceTab(page, boxTabId);
  await page.waitForFunction(
    () => document.querySelector('#boxPlot svg')
      && document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0,
    null,
    { timeout: 20_000 }
  );
  await waitForBoxOwnerIdle(page);
  await expectBoxDrawsToSettle(page, 2);
  await expect.poll(
    () => page.locator('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').count(),
    { timeout: 20_000 }
  ).toBeGreaterThan(0);

  const restored = await readFrameContainment();
  expect(restored.visible).toBe(true);
  expect(restored.hasLeftExtension).toBe(true);
  expect(restored.viewBox).toBe(frameContainment.viewBox);
  expect(restored.userFrame).toEqual(frameContainment.userFrame);
  expect(restored.plotRect).toEqual(frameContainment.plotRect);
  expect(restored.contentEnvelope).toEqual(frameContainment.contentEnvelope);
  expect(restored.annotationPaths).toEqual(frameContainment.annotationPaths);
  expect(restored.annotationLabels).toEqual(frameContainment.annotationLabels);
  for (const key of ['frameTop', 'rightTop', 'plotTop']) {
    expect(restored[key]).toBeCloseTo(frameContainment[key], 2);
  }
  expect(restored.frameTop).toBeLessThan(restored.plotTop);
  expect(restored.frameTop).toBeLessThanOrEqual(restored.annotationTop - 3);
  await setBoxSignificanceToggle(page, false);
  await waitForBoxOwnerIdle(page);
  await expect(page.locator('#boxPlot .box-significance-annotation')).toHaveCount(0);
  const cleared = await readFrameContainment();
  expect(cleared.visible).toBe(true);
  expect(cleared.hasLeftExtension).toBe(false);
  expect(cleared.frameTop).toBeCloseTo(cleared.plotTop, 2);
  expect(cleared.rightTop).toBeCloseTo(cleared.plotTop, 2);
  expect(issues.critical).toEqual([]);
});

test('box pairwise layout remains isolated after switching between box tabs', async ({ page }) => {
  test.setTimeout(150_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  const firstTabId = await getActiveWorkspaceTabId(page);
  expect(firstTabId).toBeTruthy();

  await loadBoxExampleData(page);
  await page.locator('#boxGraphType').selectOption('strip');
  await waitForBoxOwnerIdle(page);
  await setBoxLockRatioToggle(page, true);
  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await waitForVerticalSignificanceAnnotations(page);
  await waitForBoxOwnerIdle(page);

  await dragBoxVerticalHandle(page, 90);
  await waitForBoxOwnerIdle(page);
  await expectBoxDrawsToSettle(page, 3);
  const firstPairwise = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(firstPairwise).not.toBeNull();
  expect(firstPairwise.significancePathCount).toBeGreaterThan(0);
  expect(firstPairwise.svgBoxWidthPx).not.toBeNull();
  expect(firstPairwise.svgBoxHeightPx).not.toBeNull();
  expect(firstPairwise.yAxisSpan).not.toBeNull();
  expect(firstPairwise.xAxisY).not.toBeNull();

  await openAdditionalEmptyComponentTab(page, { type: 'box', pageId: 'boxPage' });
  const secondTabId = await getActiveWorkspaceTabId(page);
  expect(secondTabId).toBeTruthy();
  expect(secondTabId).not.toBe(firstTabId);
  await loadBoxExampleData(page);
  await page.locator('#boxGraphType').selectOption('box');
  await waitForBoxOwnerIdle(page);
  await dragBoxVerticalHandle(page, -55);
  await waitForBoxOwnerIdle(page);

  await activateWorkspaceTab(page, firstTabId);
  await waitForVerticalSignificanceAnnotations(page);
  await waitForBoxOwnerIdle(page);
  await expectBoxDrawsToSettle(page, 3);

  await setBoxSignificanceToggle(page, false);
  await page.waitForFunction(
    () => document.querySelectorAll('#boxPlot .box-significance-annotation').length === 0,
    null,
    { timeout: 20_000 }
  );
  await waitForBoxOwnerIdle(page);
  await expectBoxDrawsToSettle(page, 3);
  const pairwiseOff = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(pairwiseOff).not.toBeNull();
  expect(pairwiseOff.significancePathCount).toBe(0);
  expect(pairwiseOff.yAxisSpan).not.toBeNull();
  expect(Math.abs(pairwiseOff.yAxisSpan - firstPairwise.yAxisSpan)).toBeLessThanOrEqual(7);

  await setBoxSignificanceToggle(page, true);
  await waitForVerticalSignificanceAnnotations(page);
  await waitForBoxOwnerIdle(page);
  await expectBoxDrawsToSettle(page, 3);
  const restoredPairwise = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(restoredPairwise).not.toBeNull();
  expect(restoredPairwise.significancePathCount).toBeGreaterThan(0);
  expect(restoredPairwise.svgBoxWidthPx).not.toBeNull();
  expect(restoredPairwise.svgBoxHeightPx).not.toBeNull();
  expect(restoredPairwise.yAxisSpan).not.toBeNull();
  expect(restoredPairwise.xAxisY).not.toBeNull();
  expect(restoredPairwise.showSignificanceBars).toBe(true);

  expect(Math.abs(restoredPairwise.svgBoxWidthPx - firstPairwise.svgBoxWidthPx)).toBeLessThanOrEqual(20);
  expect(Math.abs(restoredPairwise.yAxisSpan - firstPairwise.yAxisSpan)).toBeLessThanOrEqual(7);
  expect(restoredPairwise.yAxisSpan).toBeGreaterThan(0);

  expect(issues.critical).toEqual([]);
});

test('box title and graph controls remain on the visible top rail with significance comparisons', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadBoxExampleData(page);
  await ensureBoxStatsAndSignificanceReady(page);

  const significanceToggle = page.locator('#boxShowSignificance');
  if (await significanceToggle.isChecked()) {
    await setBoxSignificanceToggle(page, false);
  }
  await page.waitForFunction(() => document.querySelectorAll('#boxPlot .box-significance-annotation').length === 0);
  const before = await page.evaluate(readVerticalBoxLayoutMetrics);

  await setBoxSignificanceToggle(page, true);
  await page.waitForFunction(
    () => document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0
  );
  const after = await page.evaluate(readVerticalBoxLayoutMetrics);

  expect(before?.graphEnvelopeTopPx).not.toBeNull();
  expect(before?.graphTitleTopPx).not.toBeNull();
  expect(after?.cartesianTopExtensionPx).toBeGreaterThan(0);
  expect(after?.graphEnvelopeTopPx).not.toBeNull();
  expect(after?.controlTrayTopPx).not.toBeNull();
  expect(after?.graphTitleTopPx).not.toBeNull();
  expect(after?.graphTitleBottomPx).not.toBeNull();
  expect(after?.significanceTopPx).not.toBeNull();
  expectBoxControlsToStayInHeader(after);
  expect(Math.abs(
    (after.graphTitleTopPx - after.graphEnvelopeTopPx)
      - (before.graphTitleTopPx - before.graphEnvelopeTopPx)
  )).toBeLessThanOrEqual(4);
  expect(after.graphTitleBottomPx).toBeLessThanOrEqual(after.significanceTopPx + 4);
  expect(issues.critical).toEqual([]);
});

test('box significance bars keep plot height while shifting plot downward', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  await loadBoxExampleData(page);
  await page.locator('#boxGraphType').selectOption('box');
  await waitForBoxOwnerIdle(page);

  await ensureBoxStatsAndSignificanceReady(page);

  const significanceToggle = page.locator('#boxShowSignificance');
  await setBoxLockRatioToggle(page, true);
  if (await significanceToggle.isChecked()) {
    await setBoxSignificanceToggle(page, false);
  }
  await page.waitForFunction(() => document.querySelectorAll('#boxPlot .box-significance-annotation').length === 0);

  const before = await page.evaluate(readVerticalBoxLayoutMetrics);
  if(!before){
    expect(issues.critical).toEqual([]);
    return;
  }
  expect(before.yAxisSpan).not.toBeNull();
  expect(before.xAxisY).not.toBeNull();
  expect(before.dataBottomY).not.toBeNull();
  expect(before.controlsOverlapPx).not.toBeNull();
  expect(before.aspectLockMeta).toBe(true);
  expect(before.svgBoxWidthPx).not.toBeNull();
  expect(before.svgBoxHeightPx).not.toBeNull();
  expect(before.aspectRatioMeta).not.toBeNull();
  expect(before.controlsOverlapPx).toBeLessThanOrEqual(2.5);

  await dragBoxVerticalHandle(page, 70);
  await waitForBoxOwnerIdle(page);
  const afterManualResize = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(afterManualResize).not.toBeNull();
  expect(afterManualResize.svgBoxHeightPx).not.toBeNull();
  expect(afterManualResize.svgBoxWidthPx).not.toBeNull();
  expect(afterManualResize.aspectRatioMeta).not.toBeNull();
  expect(afterManualResize.aspectLockMeta).toBe(true);
  expect(afterManualResize.svgBoxHeightPx).toBeGreaterThan(before.svgBoxHeightPx + 4);
  expect(afterManualResize.svgBoxWidthPx).toBeGreaterThan(before.svgBoxWidthPx + 4);
  expect(Math.abs(afterManualResize.aspectRatioMeta - before.aspectRatioMeta)).toBeLessThanOrEqual(0.1);

  await setBoxSignificanceToggle(page, true);
  await page.waitForFunction(
    () => document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0
  );
  await waitForBoxOwnerIdle(page);

  const after = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(after).not.toBeNull();
  expect(after.yAxisSpan).not.toBeNull();
  expect(after.xAxisY).not.toBeNull();
  expect(after.dataBottomY).not.toBeNull();
  expect(after.controlsOverlapPx).not.toBeNull();
  expect(after.significancePathCount).toBeGreaterThan(0);
  expect(after.graphEnvelopeTopPx).not.toBeNull();
  expect(after.controlTrayTopPx).not.toBeNull();
  expect(after.graphTitleTopPx).not.toBeNull();
  expect(after.graphTitleBottomPx).not.toBeNull();
  expect(after.significanceTopPx).not.toBeNull();
  expect(afterManualResize.graphEnvelopeTopPx).not.toBeNull();
  expect(afterManualResize.graphTitleTopPx).not.toBeNull();
  expectBoxControlsToStayInHeader(after);
  expect(Math.abs(
    (after.graphTitleTopPx - after.graphEnvelopeTopPx)
      - (afterManualResize.graphTitleTopPx - afterManualResize.graphEnvelopeTopPx)
  )).toBeLessThanOrEqual(4);
  expect(after.graphTitleBottomPx).toBeLessThanOrEqual(after.significanceTopPx + 4);
  expect(after.aspectLockMeta).toBe(true);
  expect(after.svgBoxWidthPx).not.toBeNull();
  expect(after.svgBoxHeightPx).not.toBeNull();
  expect(Math.abs(after.yAxisSpan - afterManualResize.yAxisSpan)).toBeLessThanOrEqual(4);
  expect(Math.abs(after.xAxisY - afterManualResize.xAxisY)).toBeLessThanOrEqual(4);
  expect(Math.abs(after.dataBottomY - afterManualResize.dataBottomY)).toBeLessThanOrEqual(4);
  expect(Math.abs(after.svgBoxHeightPx - afterManualResize.svgBoxHeightPx)).toBeLessThanOrEqual(2);
  expect(after.cartesianTopExtensionPx).toBeGreaterThan(0);
  expect(after.controlsOverlapPx).toBeLessThanOrEqual(2.5);

  await dragBoxVerticalHandle(page, 60);
  await waitForBoxOwnerIdle(page);
  const afterSignificanceManualResize = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(afterSignificanceManualResize).not.toBeNull();
  expect(afterSignificanceManualResize.aspectLockMeta).toBe(true);
  expect(afterSignificanceManualResize.svgBoxHeightPx).toBeGreaterThan(after.svgBoxHeightPx + 8);
  expect(afterSignificanceManualResize.svgBoxWidthPx).toBeGreaterThan(after.svgBoxWidthPx + 6);
  expect(Math.abs(afterSignificanceManualResize.aspectRatioMeta - after.aspectRatioMeta)).toBeLessThanOrEqual(0.225);

  expect(issues.critical).toEqual([]);
});

test('box width resize keeps the graph clear of the bottom tray', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadBoxExampleData(page);
  await page.waitForFunction(() => {
    const plot = document.getElementById('boxPlot');
    return !!plot && (plot.innerHTML || '').length > 0;
  }, null, { timeout: 20_000 });
  await waitForBoxOwnerIdle(page);
  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await page.waitForFunction(
    () => document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0
  );
  await waitForBoxOwnerIdle(page);

  await setBoxLockRatioToggle(page, true);

  const before = await page.evaluate(readVerticalBoxLayoutMetrics);
  if(!before){
    expect(issues.critical).toEqual([]);
    return;
  }
  expect(before.controlsOverlapPx).not.toBeNull();
  expect(before.controlsOverlapPx).toBeLessThanOrEqual(2.5);
  expect(before.aspectLockMeta).toBe(true);
  expect(before.aspectRatioMeta).not.toBeNull();
  expect(before.svgBoxHeightPx).not.toBeNull();
  expect(before.svgBoxWidthPx).not.toBeNull();

  await dragBoxWidthHandle(page, -190);
  await waitForBoxOwnerIdle(page);

  const after = await page.evaluate(readVerticalBoxLayoutMetrics);
  expect(after).not.toBeNull();
  expect(after.controlsOverlapPx).not.toBeNull();
  expect(after.svgBoxWidthPx).not.toBeNull();
  expect(after.cartesianUserFrameWidthPx).toBeLessThan(before.cartesianUserFrameWidthPx);
  // The pointer delta is clamped by the minimum plot dimensions while the
  // aspect ratio is locked; the canonical frame should settle at that floor.
  expect(after.cartesianUserFrameWidthPx).toBeCloseTo(after.minimumFrameWidthPx, 2);
  expect(after.aspectLockMeta).toBe(true);
  expect(after.controlsOverlapPx).toBeLessThanOrEqual(2.5);
  expect(after.aspectRatioMeta).not.toBeNull();
  expect(before.xAxisSpan).not.toBeNull();
  expect(after.xAxisSpan).not.toBeNull();
  expect(before.yAxisSpan).not.toBeNull();
  expect(after.yAxisSpan).not.toBeNull();
  const beforeAxisRatio = before.xAxisSpan / before.yAxisSpan;
  const afterAxisRatio = after.xAxisSpan / after.yAxisSpan;
  expect(Math.abs(afterAxisRatio / beforeAxisRatio - 1)).toBeLessThanOrEqual(0.015);

  expect(issues.critical).toEqual([]);
});

test('manual Y bounds preserve comparison levels and label clearance', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await page.evaluate(async () => {
    const payload = window.Components.box.getPayload();
    payload.data = [
      ['A', 'B', 'C', 'D', 'E'],
      [1.50288085, 1.22918958, -0.97978524, -0.53951953, -3.78427131],
      [1.4900141, 2.52757502, -1.31618847, -0.77420499, -3.55639335],
      [1.448562, 2.29278175, -0.63270399, -0.90206206, -3.70043972]
    ];
    payload.config.graphType = 'bar';
    payload.config.stats = { ...payload.config.stats, selectedColumns: [1, 3, 4] };
    await window.Components.box.loadFromPayload(payload, {
      tabId: window.Main.session.workspaceState.activeTabId,
      reason: 'e2e-manual-axis-comparison-fixture'
    });
  });
  await waitForBoxOwnerIdle(page);
  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await waitForVerticalSignificanceAnnotations(page);
  await waitForBoxOwnerIdle(page);

  for (const tickStart of [null, 0]) {
    await page.evaluate(async origin => {
      const payload = window.Components.box.getPayload();
      payload.config.axis.tickStart = { x: null, y: origin };
      await window.Components.box.loadFromPayload(payload, {
        tabId: window.Main.session.workspaceState.activeTabId,
        reason: 'e2e-optional-tick-origin'
      });
    }, tickStart);
    await waitForBoxOwnerIdle(page);
    expect(await page.evaluate(() => window.Components.box.getPayload().config.axis.tickStart.y)).toBe(tickStart);
    for (const minimum of ['-10', '-1000', '']) {
      await page.locator('#boxYMin').fill(minimum);
      await page.locator('#boxYMin').press('Tab');
      await waitForBoxOwnerIdle(page);
      await expect.poll(() => page.evaluate(() => {
        const svg = document.querySelector('#boxPlot svg');
        const paths = Array.from(svg?.querySelectorAll('path.box-significance-annotation') || []);
        const levels = new Map();
        for (const path of paths) {
          const level = Number(path.getAttribute('data-sig-level'));
          levels.set(level, Number(path.getAttribute('data-sig-inner')));
        }
        const ordered = Array.from(levels).sort((a, b) => a[0] - b[0]);
        const labels = Array.from(svg?.querySelectorAll('text.box-significance-annotation') || [])
          .map(node => node.getBoundingClientRect());
        const labelsClear = labels.every((a, index) => labels.slice(index + 1).every(b =>
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top));
        return paths.length === 3 && ordered.length === 3 && labels.length === paths.length
          && ordered.every((entry, index) => index === 0 || ordered[index - 1][1] - entry[1] >= 20)
          && labelsClear;
      })).toBe(true);
    }
  }
  expect(issues.critical).toEqual([]);
});

test('Box log scale keeps significance annotations inside the planned top reserve', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadBoxExampleData(page);
  await waitForBoxOwnerIdle(page);
  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await page.waitForFunction(
    () => document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0,
    null,
    { timeout: 45_000 }
  );
  await waitForBoxOwnerIdle(page);

  const before = await page.evaluate(readVerticalBoxLayoutMetrics);
  await page.locator('#boxLogScale').check();
  await waitForBoxOwnerIdle(page);
  const after = await page.evaluate(readVerticalBoxLayoutMetrics);

  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  expect(after.significancePathCount).toBeGreaterThan(0);
  expect(after.significanceViewportExtensionPx).toBeGreaterThan(0);
  expect(after.cartesianTopExtensionPx).toBeCloseTo(after.significanceViewportExtensionPx, 2);
  expect(Math.abs(after.svgBoxHeightPx - before.svgBoxHeightPx)).toBeLessThanOrEqual(2);

  await page.locator('#boxFlipAxes').click();
  await waitForBoxOwnerIdle(page);
  const flipped = await page.evaluate(() => {
    const state = window.Components?.box?.__getState?.() || null;
    const svg = document.querySelector('#boxPlot svg');
    const svgBox = document.querySelector('#boxGraphPanel .svgbox');
    return {
      flipAxes: !!state?.flipAxes,
      significancePathCount: svg?.querySelectorAll('path.box-significance-annotation[data-sig-orientation="horizontal"]').length || 0,
      rightExtensionPx: Number(svgBox?.__cartesianLayoutPlan?.contentEnvelope?.extensionRight) || 0,
      rightReservePx: Number(state?.graphGeometry?.reserves?.rightPx) || 0
    };
  });
  expect(flipped.flipAxes).toBe(true);
  expect(flipped.significancePathCount).toBeGreaterThan(0);
  expect(flipped.rightReservePx).toBeGreaterThan(0);
  expect(flipped.rightExtensionPx).toBeLessThan(flipped.rightReservePx * 2);
  expect(issues.critical).toEqual([]);
});

test('changing Y log scale after Box statistics reapplies significance geometry', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadBoxExampleData(page);
  await waitForBoxOwnerIdle(page);

  const logScale = page.locator('#boxLogScale');
  await logScale.check();
  await waitForBoxOwnerIdle(page);

  await ensureBoxStatsAndSignificanceReady(page);
  await setBoxSignificanceToggle(page, true);
  await page.waitForFunction(
    () => document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0,
    null,
    { timeout: 45_000 }
  );
  await waitForBoxOwnerIdle(page);

  await logScale.uncheck();
  await page.waitForFunction(
    () => {
      const state = window.Components?.box?.__getState?.() || null;
      return document.querySelector('#boxLogScale')?.checked === false
        && state?.showSignificanceBars === true
        && Number(state?.statsLastRunVersion) > 0
        && Number(state?.statsLastRunVersion) === Number(state?.statsContextVersion)
        && document.querySelectorAll('#boxPlot path.box-significance-annotation[data-sig-orientation="vertical"]').length > 0;
    },
    null,
    { timeout: 45_000 }
  );
  await waitForBoxOwnerIdle(page);

  const metrics = await page.evaluate(() => {
    const state = window.Components?.box?.__getState?.() || null;
    const svg = document.querySelector('#boxPlot svg');
    const traces = state?.statsContext?.traces || state?.cachedDrawInput?.traces || [];
    const pairs = Array.isArray(state?.statsLastAnnotationModel?.pairs)
      ? state.statsLastAnnotationModel.pairs
      : [];
    const valueToCoord = state?.statsContext?.helpers?.valueToCoord;
    const maxRawValue = traces.reduce((max, trace) => (trace?.rawY || []).reduce((traceMax, value) => (
      Number.isFinite(Number(value)) ? Math.max(traceMax, Number(value)) : traceMax
    ), max), -Infinity);
    const maxDataCoord = typeof valueToCoord === 'function' ? Number(valueToCoord(maxRawValue)) : NaN;
    const annotations = Array.from(svg?.querySelectorAll('path.box-significance-annotation[data-sig-orientation="vertical"]') || [])
      .map(path => {
        const d = path.getAttribute('d') || '';
        const coordinates = (d.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) || []).map(Number);
        return {
          d,
          finite: coordinates.length >= 4 && coordinates.every(Number.isFinite),
          topY: coordinates.filter((_, index) => index % 2 === 1).reduce((min, value) => Math.min(min, value), Infinity)
        };
      });
    const rawRangeMax = (ai, bi) => {
      let max = -Infinity;
      for (let index = Math.min(ai, bi); index <= Math.max(ai, bi); index += 1) {
        for (const value of (traces[index]?.rawY || [])) {
          if (Number.isFinite(Number(value))) max = Math.max(max, Number(value));
        }
      }
      return max;
    };
    return {
      logScale: !!document.querySelector('#boxLogScale')?.checked,
      pathCount: svg?.querySelectorAll('path.box-significance-annotation[data-sig-orientation="vertical"]').length || 0,
      labelCount: svg?.querySelectorAll('text.box-significance-annotation').length || 0,
      transform: state?.statsContext?.helpers?.dataTransform?.type || null,
      maxDataCoord,
      annotations,
      pairs: pairs.map(pair => ({
        ai: Number(pair.ai),
        bi: Number(pair.bi),
        storesDisplayGeometry: Object.prototype.hasOwnProperty.call(pair, 'rangeMax'),
        rawRangeMax: rawRangeMax(Number(pair.ai), Number(pair.bi))
      }))
    };
  });

  expect(metrics.logScale).toBe(false);
  expect(metrics.pathCount).toBeGreaterThan(0);
  expect(metrics.labelCount).toBe(metrics.pathCount);
  expect(metrics.pairs.length).toBe(metrics.pathCount);
  expect(metrics.transform).toBe('identity');
  expect(Number.isFinite(metrics.maxDataCoord)).toBe(true);
  expect(metrics.annotations.every(annotation => annotation.finite), JSON.stringify(metrics.annotations)).toBe(true);
  expect(metrics.annotations.every(annotation => annotation.topY < metrics.maxDataCoord), JSON.stringify(metrics)).toBe(true);
  metrics.pairs.forEach(pair => {
    expect(Number.isFinite(pair.rawRangeMax)).toBe(true);
    expect(pair.storesDisplayGeometry).toBe(false);
  });
  expect(issues.critical).toEqual([]);
});

test('cell clearing resolves selected source identities before presenting or computing inference', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  const rows = [['A','B','C','D','E','F'], ...Array.from({ length: 10 }, (_, i) =>
    [i + 1, i + 2, i + 20 + i % 2, i + 4, i + 5, i + 6])];
  await page.evaluate(rows => Components.box.__getState().hot.loadData(rows, { source: 'e2e:selection', recordUndo: false }), rows);
  const selected = () => page.evaluate(() => [...Components.box.__getState().selectedCols].sort((a,b) => a-b));
  await expect.poll(selected).toEqual([0,1,2,3,4,5]);
  await page.locator('#boxStatsDesign').selectOption('paired');
  const choice = page.locator('[data-box-stats-control="test-choice"]');
  await expect(choice).toContainText('Repeated-measures ANOVA');
  // Use the ordinary edit path, not loadData (which is source replacement).
  await page.evaluate(rows => Components.box.__getState().hot.setDataAtCell(
    rows.flatMap((_,r) => [1,3,4,5].map(c => [r,c,''])), 'edit'), rows);
  await expect.poll(selected).toEqual([0,2]);
  await expect(choice).toContainText('Paired t-test');
  await expect(choice).not.toContainText('Repeated-measures ANOVA');
  await expect(page.locator('[data-box-stats-control="run-omnibus"]')).toHaveCount(0);
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toHaveText('Statistics up to date.');
  await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(1);
  const requested = () => page.evaluate(() => Components.box.getPayload().config.stats.selectedColumns);
  expect(await requested()).toEqual([0,1,2,3,4,5]);
  const archive = testInfo.outputPath('box-selection.graph');
  await saveWorkspaceArchive(page, archive, { scope:'workspace', captureActive:true, payloadMode:'adaptive', awaitPreviews:true });
  await openWorkspaceArchive(page, archive, { componentType:'box', timeout:45_000 });
  await waitForDocumentOpenComplete(page);
  await expect.poll(selected).toEqual([0,2]);
  await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(1);
  expect(await requested()).toEqual([0,1,2,3,4,5]);
  await page.evaluate(rows => Components.box.__getState().hot.setDataAtCell(
    rows.flatMap((row,r) => [1,3,4,5].map(c => [r,c,row[c]])), 'edit'), rows);
  await expect.poll(selected).toEqual([0,1,2,3,4,5]);
  await expect(choice).toContainText('Repeated-measures ANOVA');
  await page.evaluate(() => Components.box.__getState().hot.applyExclusions(
    { rows:[], cols:[1,3,4,5], cells:[] }, { silent:false, source:'e2e-selection-exclusion' }));
  await expect.poll(selected).toEqual([0,2]);
  expect(await requested()).toEqual([0,1,2,3,4,5]);
  await page.evaluate(() => Components.box.__getState().hot.applyExclusions(
    { rows:[], cols:[], cells:[] }, { silent:false, source:'e2e-selection-include' }));
  await expect.poll(selected).toEqual([0,1,2,3,4,5]);
  for(let i=0;i<6;i++) await page.locator(`#statCol${i}`).uncheck();
  await expect.poll(selected).toEqual([]);
  expect(await requested()).toEqual([]);
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toHaveText('Select at least two columns for statistical analysis.');
  await expect(page.locator('#boxPlot path.box-significance-annotation')).toHaveCount(0);
});
