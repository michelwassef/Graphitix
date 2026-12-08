'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');

const CASES = [
  { type: 'box', axis: 'y', bounds: [15, 25] },
  { type: 'box', axis: 'x', bounds: [15, 25], flipped: true },
  { type: 'scatter', axis: 'x', bounds: [12, 24] },
  { type: 'scatter', axis: 'y', bounds: [80, 140] },
  { type: 'line', axis: 'x', bounds: [3, 7] },
  { type: 'line', axis: 'y', bounds: [270, 330] }
];

for (const graph of CASES) {
  test(`${graph.type} ${graph.axis}${graph.flipped ? ' flipped' : ''}: reference-line shading renders, reopens and remains tab-isolated`, async ({ page }) => {
    test.setTimeout(180_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type: graph.type, pageId: `${graph.type}Page` }, {
      first: true, loadExample: true
    });

    if (graph.flipped) {
      await page.locator('#boxFlipAxes').check();
    }

    const axisTarget = page.locator(
      `#${graph.type}Page [data-axis-hit-target="1"][data-axis-key="${graph.axis}"]`
    ).first();
    await expect(axisTarget).toBeVisible();
    await axisTarget.click({ force: true });
    const additionalButton = page.locator('.axis-controls-panel__button--additional-ticks:visible');
    await additionalButton.click();
    const addMark = page.locator('.axis-controls-panel__button--add-extra:visible');
    await addMark.click();
    await addMark.click();
    const rows = page.locator('.axis-controls-panel__extra-row:visible');
    await expect(rows.last()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
    for (let index = 0; index < 2; index += 1) {
      const input = rows.nth(index - 2).locator('.axis-controls-panel__extra-input--value');
      await input.fill(String(graph.bounds[index]));
      await input.press('Tab');
    }
    const firstShade = page.locator('.axis-controls-panel__shade-row:visible').nth(-2);
    await firstShade.locator('input[type="checkbox"]').check();
    const colorInput = firstShade.locator('input[type="color"]');
    const visibleBand = page.locator(`#${graph.type}Page svg rect[data-axis-shade="${graph.axis}"]`);
    await colorInput.click();
    const picker = page.locator('.shared-color-picker[data-visible="1"]');
    await expect(picker).toBeVisible();
    for (const color of ['#FF0000', '#FFFF00', '#0070C0']) {
      await picker.locator(`[data-color="${color}"]`).first().click();
      await expect(visibleBand).toHaveAttribute('fill', color.toLowerCase());
      await expect(colorInput).toHaveValue(color.toLowerCase());
      await expect(picker).toBeVisible();
      expect(await colorInput.evaluate(input => window.Shared.getColorPickerAnchor() === input)).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    const opacity = firstShade.getByRole('spinbutton', { name: 'Opacity %' });
    await opacity.fill('45');
    await opacity.press('Tab');

    await expect(visibleBand).toHaveCount(1, { timeout: 20_000 });
    await expect(visibleBand).toHaveAttribute('fill', '#0070c0');
    await expect(visibleBand).toHaveAttribute('fill-opacity', '0.45');
    // An SVG node in a hidden layer is not a visible fill (the original Box defect).
    await expect(visibleBand).toBeVisible();
    {
      // All three components own the same background-layer contract. Check
      // visual stacking instead of only asserting that SVG nodes exist.
      const depth = await visibleBand.evaluate(band => {
        const svg = band.ownerSVGElement;
        const children = Array.from(svg.children).filter(node => node.tagName.toLowerCase() !== 'defs');
        const fillLayer = svg.querySelector(':scope > g[data-layer="axis-reference-shading"]');
        const lineLayer = svg.querySelector(':scope > g[data-layer="axis-reference-lines"]');
        const referenceLines = Array.from(lineLayer?.querySelectorAll('line[data-additional-line-control="1"]') || []);
        return {
          bandInFillLayer: band.parentNode === fillLayer,
          firstTwoLayers: children[0] === fillLayer && children[1] === lineLayer,
          lineCount: referenceLines.length,
          allLinesInReferenceLayer: referenceLines.every(line => line.parentNode === lineLayer),
          otherContentsFollow: children.slice(2).every(node =>
            !!(lineLayer.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING))
        };
      });
      expect(depth).toMatchObject({
        bandInFillLayer: true,
        firstTwoLayers: true,
        allLinesInReferenceLayer: true,
        otherContentsFollow: true
      });
      expect(depth.lineCount).toBeGreaterThanOrEqual(2);
    }
    const bounds = await visibleBand.boundingBox();
    expect(bounds?.width).toBeGreaterThan(10);
    expect(bounds?.height).toBeGreaterThan(10);
    await additionalButton.click();
    if (graph.type === 'box') {
      const boxGeometry = await visibleBand.evaluate((band, axis) => {
        const svg = band.ownerSVGElement;
        const rect = band.getBoundingClientRect();
        const lineLayer = svg.querySelector('g[data-layer="axis-reference-lines"]');
        const grid = svg.querySelector('g[data-layer="box-grid"]');
        const lines = Array.from(lineLayer.querySelectorAll('line[data-additional-line-control="1"]'));
        const horizontal = axis === 'y';
        const positions = lines.map(line => {
          const bounds = line.getBoundingClientRect();
          return horizontal ? (bounds.top + bounds.bottom) / 2 : (bounds.left + bounds.right) / 2;
        }).sort((a, b) => a - b);
        const edges = horizontal ? [rect.top, rect.bottom] : [rect.left, rect.right];
        return {
          layersAligned: [band.parentNode, lineLayer, grid].every(node =>
            node.getAttribute('transform') === band.parentNode.getAttribute('transform')),
          behindGrid: !!(lineLayer.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING),
          edgeError: positions.length === 2
            ? Math.max(Math.abs(positions[0] - edges[0]), Math.abs(positions[1] - edges[1]))
            : Infinity
        };
      }, graph.axis);
      expect(boxGeometry.layersAligned).toBe(true);
      expect(boxGeometry.behindGrid).toBe(true);
      expect(boxGeometry.edgeError).toBeLessThan(3);
      await expect(page.locator('#boxPage svg g[data-layer="box-grid"]').first()).toHaveCSS('display', 'none');
      await page.locator('#boxShowGrid').check();
      await expect(visibleBand).toBeVisible();
      await page.locator('#boxShowGrid').uncheck();
      await expect(visibleBand).toBeVisible();
    }
    if (graph.type === 'box') {
      // References remain editable even when the optional grid is above them.
      await page.locator('#boxShowGrid').check();
      const reference = page.locator('#boxPage g[data-layer="axis-reference-lines"] line[data-additional-line-control="1"]').first();
      await reference.click({ force: true });
      await expect(page.locator('.additional-line-controls-panel[data-open="1"]')).toBeVisible();
      await page.keyboard.press('Escape');
      await page.locator('#boxShowGrid').uncheck();
    } else {
      // The transparent interaction target must remain usable even though
      // reference lines now paint underneath the plotted data.
      const lineHitTarget = page.locator(
        `#${graph.type}Page g[data-layer="axis-reference-lines"] rect[data-additional-line-overlay="1"]`
      ).last();
      await expect(lineHitTarget).toBeAttached();
      await lineHitTarget.click({ force: true });
      await expect(page.locator('.additional-line-controls-panel[data-open="1"]')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    const restored = await page.evaluate(async ({ type, axis }) => {
      const context = window.Main.tabs.getSessionActionsContext();
      const sourceOwner = window.Main.session.getActiveTab();
      const initial = window.Components[type].getPayload({ tabId: sourceOwner.id })
        .config.axis.additionalTicks[axis];
      const blob = await window.Main.sessionActions.buildWorkspaceArchiveBlob(context, {
        scope: 'workspace', useWorker: false
      });
      const archive = await window.Shared.graphArchive.parseFile(blob, {
        fileName: 'reference-shading.graph'
      });
      const saved = archive.session.tabs.find(tab => tab.type === type)?.payload
        ?.config?.axis?.additionalTicks?.[axis];
      if (JSON.stringify(initial) !== JSON.stringify(saved)) {
        throw new Error('Shading style was not preserved in the .graph archive');
      }
      const result = await window.Main.sessionActions.applyArchiveBlob(context, blob, {
        fileName: 'reference-shading.graph', loadMode: 'replace'
      });
      return result?.status;
    }, graph);
    expect(restored).toBe('loaded');
    await expect(visibleBand).toHaveCount(1, { timeout: 40_000 });
    await expect(visibleBand).toHaveAttribute('fill', '#0070c0');
    await expect(visibleBand).toHaveAttribute('fill-opacity', '0.45');
    await expect(visibleBand).toBeVisible();

    const originalId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    // Exercise the shared popup's disposal in the original Line X witness.
    // Every axis separately checks persisted color and sibling isolation.
    let retiredColor = null;
    if (graph.type === 'line' && graph.axis === 'x') {
      await axisTarget.click({ force: true });
      await additionalButton.click();
      await colorInput.click();
      await expect(picker).toBeVisible();
      retiredColor = await colorInput.elementHandle();
    }
    const newId = await page.evaluate(async type => {
      window.Main.tabs.handleAddTabClick({ reason: 'reference-shading-test' });
      await window.Main.tabs.launchWelcomeGraph(type, {
        loadExample: true, reason: 'reference-shading-isolation'
      });
      return window.Main.session.getActiveTab().id;
    }, graph.type);
    expect(newId).not.toBe(originalId);
    await expect(picker).toBeHidden();
    if (retiredColor) {
      expect(await retiredColor.evaluate(input => input.isConnected)).toBe(false);
      await retiredColor.evaluate(input => {
        input.value = '#ff0000';
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    await expect(visibleBand).toHaveCount(0, { timeout: 20_000 });
    await page.evaluate(id => window.Main.tabs.activateTab(id, {
      reason: 'reference-shading-restore-owner'
    }), originalId);
    await expect(visibleBand).toHaveCount(1, { timeout: 30_000 });
    await expect(visibleBand).toHaveAttribute('fill', '#0070c0');
    expect(issues.critical).toEqual([]);
  });
}
