const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { test, expect } = require('@playwright/test');
const { clickExampleButton } = require('../helpers/uiDriver');
const {
  openComponentFromWelcome
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');

async function loadScatterExample(page) {
  await clickExampleButton(page, 'scatter');
  await page.waitForFunction(() => {
    const hot = window.Components?.scatter?.__getActiveHot?.();
    const data = hot?.getData?.() || [];
    return Array.isArray(data) && data.length > 2;
  }, null, { timeout: 20_000 });
}

// Trend-line availability is gated by explicit statistics computation.
test('scatter trend line requires explicit stats calculation and only toggles visibility', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });

  await loadScatterExample(page);
  await waitForComponentOwnerReady(page, 'scatter', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

  const showLine = page.locator('#scatterPage:not([hidden]) #scatterShowLine');
  const showPlotStats = page.locator('#scatterPage:not([hidden]) #scatterShowPlotStats');
  const summaryTable = page.locator('#scatterPage:not([hidden]) #scatterShowFigureSummary');

  // Data alone must not enable the trend control before an explicit analysis.
  await expect(showLine, 'Trend line must be disabled before statistics').toBeDisabled();
  await expect(showPlotStats, 'Stats on plot must be disabled before results exist').toBeDisabled();
  await expect(summaryTable, 'Summary table must be disabled before stats are calculated').toBeDisabled();
  const disabledStyles = await page.evaluate(() => {
    return ['scatterShowPlotStats', 'scatterShowFigureSummary'].map(id => {
      const input = document.getElementById(id);
      const label = input?.closest('label');
      const style = label ? getComputedStyle(label) : null;
      return {
        opacity: style?.opacity || '',
        filter: style?.filter || '',
        cursor: style?.cursor || '',
        pointerEvents: style?.pointerEvents || ''
      };
    });
  });
  expect(disabledStyles[1], 'Summary table must use the same disabled presentation as Stats on plot')
    .toEqual(disabledStyles[0]);
  const controlLayout = await page.evaluate(() => {
    const group = document.getElementById('scatterGraphRegressionOptionsGrid');
    const heading = group?.querySelector('.stats-figure-controls__heading');
    const plotLabel = document.getElementById('scatterShowPlotStats')?.closest('label');
    const summaryLabel = document.getElementById('scatterShowFigureSummary')?.closest('label');
    const headingStyle = heading ? getComputedStyle(heading) : null;
    const optionStyle = plotLabel ? getComputedStyle(plotLabel) : null;
    const plotBox = document.getElementById('scatterShowPlotStats')?.getBoundingClientRect();
    const summaryBox = document.getElementById('scatterShowFigureSummary')?.getBoundingClientRect();
    return {
      headingTop: heading?.getBoundingClientRect().top || 0,
      plotTop: plotLabel?.getBoundingClientRect().top || 0,
      summaryTop: summaryLabel?.getBoundingClientRect().top || 0,
      headingFont: headingStyle ? [headingStyle.fontFamily, headingStyle.fontSize, headingStyle.fontWeight, headingStyle.letterSpacing] : [],
      optionFont: optionStyle ? [optionStyle.fontFamily, optionStyle.fontSize, optionStyle.fontWeight, optionStyle.letterSpacing] : [],
      plotBox: plotBox ? [plotBox.width, plotBox.height] : [],
      summaryBox: summaryBox ? [summaryBox.width, summaryBox.height] : []
    };
  });
  expect(Math.abs(controlLayout.headingTop - controlLayout.plotTop)).toBeLessThanOrEqual(2);
  expect(Math.abs(controlLayout.plotTop - controlLayout.summaryTop)).toBeLessThanOrEqual(2);
  expect(controlLayout.headingFont).toEqual(controlLayout.optionFont);
  expect(controlLayout.summaryBox).toEqual(controlLayout.plotBox);

  // Calculation comes exclusively from the dedicated statistics button.
  const compute = page.locator('#scatterPage:not([hidden]) #scatterComputeStats');
  await expect(compute).toBeEnabled();
  await compute.click();
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.', { timeout: 35_000 });
  await waitForComponentOwnerReady(page, 'scatter', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

  // Once computed, results-dependent controls are also usable.
  await expect(showLine, 'Show trend line must be enabled after stats are calculated').toBeEnabled();
  await expect(showPlotStats, 'Show stats on plot must be enabled after stats are calculated').toBeEnabled();
  await expect(summaryTable, 'Summary table must be enabled after stats are calculated').toBeEnabled();

  await page.locator('#scatterRegressionOverlayButton').click();
  await showLine.check();
  await expect(page.locator('#scatterPage:not([hidden]) #scatterPlot svg path[data-scatter-overlay="trend"]'))
    .toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.');
  await showLine.uncheck();
  await expect(page.locator('#scatterPage:not([hidden]) #scatterPlot svg path[data-scatter-overlay="trend"]'))
    .toHaveCount(0);
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.');

  expect(issues.critical).toEqual([]);
});

// Regression: the owner callback previously reprojected saved checkbox state
// before processing the native change event, so both grouped trends remained off.
test('grouped Scatter overlay toggles preserve their owner and render each fit', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await page.evaluate(async () => {
    const payload = window.Components.scatter.getPayload();
    payload.data = [
      ['Labels', 'Time', 'Drug', '', 'Vehicle', ''],
      ['', 1, 11, 12, 34, 32],
      ['', 2, 17, 19, 29, 27],
      ['', 3, 25, 27, 21, 19],
      ['', 4, 32, 31, 12, 14]
    ];
    Object.assign(payload.config, {
      graphType: 'scatter', tableFormat: 'grouped', replicates: 2,
      showGroupedReplicatePoints: true, showErrorBars: false
    });
    delete payload.config.prismXYPresentation;
    delete payload.config.prismDatasetPresentation;
    const tab = window.Main.session.getActiveTab();
    window.Main.session.assignTabPayload(tab, payload, { reason: 'grouped-overlay-regression' });
    await window.Components.scatter.loadFromPayload(payload, {
      tabId: tab.id, reason: 'grouped-overlay-regression'
    });
  });
  await waitForComponentOwnerReady(page, 'scatter', {
    requireMountedRoot: true, requireIdle: true, timeout: 30_000
  });
  const line = page.locator('#scatterPage:not([hidden]) #scatterShowLine');
  const confidence = page.locator('#scatterPage:not([hidden]) #scatterShowCI');
  const trendPaths = page.locator('#scatterPage:not([hidden]) #scatterPlot svg path[data-scatter-overlay="trend"]');
  const confidenceBands = page.locator('#scatterPage:not([hidden]) #scatterPlot svg path[data-scatter-overlay="confidence"]');
  const fitLegendLines = page.locator('#scatterPage:not([hidden]) #scatterPlot svg [data-legend-line="1"]');
  const fitLegendKeys = () => fitLegendLines.evaluateAll(nodes => nodes.map(node => node.dataset.legendKey));
  const showLegend = page.locator('#scatterPage:not([hidden]) #scatterShowLegend');
  if (!(await showLegend.isVisible())) {
    await page.locator('#scatterPage:not([hidden]) .resizer-options-summary').first().click();
  }
  if (!(await showLegend.isChecked())) {
    await showLegend.check();
    await waitForComponentOwnerReady(page, 'scatter', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
  }
  await expect(line).toBeDisabled();
  await page.locator('#scatterComputeStats').click();
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.', { timeout: 35_000 });
  await expect(line).toBeEnabled();
  await page.locator('#scatterRegressionOverlayButton').click();
  await line.check();
  await expect(line).toBeChecked();
  await expect(trendPaths).toHaveCount(2, { timeout: 30_000 });
  await expect(fitLegendLines).toHaveCount(2);
  expect(await fitLegendKeys()).toEqual(['group:0', 'group:1']);
  expect(await fitLegendLines.evaluateAll(nodes => nodes.every(node => !!node.parentElement?.querySelector('[data-legend-marker="1"]')))).toBe(true);
  await confidence.check();
  await expect(confidence).toBeChecked();
  await expect(confidenceBands).toHaveCount(2, { timeout: 30_000 });
  const seriesOptions = page.locator('#scatterRegressionOverlayMenu [data-fit-curve-key]');
  await expect(seriesOptions).toHaveCount(2);
  const drug = page.locator('#scatterRegressionOverlayMenu [data-fit-curve-key="group:0"]');
  const before = await page.evaluate(() => Components.scatter.getPayload().config.stats);
  await drug.uncheck();
  await expect(trendPaths).toHaveCount(1, { timeout: 30_000 });
  await expect(fitLegendLines).toHaveCount(1);
  expect(await fitLegendKeys()).toEqual(['group:1']);
  await expect(confidenceBands).toHaveCount(1, { timeout: 30_000 });
  expect(await page.evaluate(() => Components.scatter.getPayload().config.labelStyles['group:0'].fitCurveVisible)).toBe(false);
  expect(await page.evaluate(() => Components.scatter.getPayload().config.stats)).toEqual(before);
  expect(await page.evaluate(() => Shared.undoManager.undo())).toBe(true);
  await expect(trendPaths).toHaveCount(2, { timeout: 30_000 });
  await expect(fitLegendLines).toHaveCount(2);
  expect(await fitLegendKeys()).toEqual(['group:0', 'group:1']);
  await expect(confidenceBands).toHaveCount(2, { timeout: 30_000 });
  await expect(drug).toBeChecked();
  expect(await page.evaluate(() => Shared.undoManager.redo())).toBe(true);
  await expect(trendPaths).toHaveCount(1, { timeout: 30_000 });
  await expect(fitLegendLines).toHaveCount(1);
  expect(await fitLegendKeys()).toEqual(['group:1']);
  await expect(confidenceBands).toHaveCount(1, { timeout: 30_000 });
  await expect(drug).not.toBeChecked();
  await drug.check();
  await expect(trendPaths).toHaveCount(2, { timeout: 30_000 });
  await expect(fitLegendLines).toHaveCount(2);
  expect(await fitLegendKeys()).toEqual(['group:0', 'group:1']);
  await line.uncheck();
  await expect(trendPaths).toHaveCount(0, { timeout: 30_000 });
  await expect(fitLegendLines).toHaveCount(0);
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.');
  expect(issues.critical).toEqual([]);
});
