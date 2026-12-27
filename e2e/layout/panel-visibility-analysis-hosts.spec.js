'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { activateToolbarSection } = require('../helpers/uiDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { getComponentByType } = require('../../test-support/componentCatalog');

const analysisHosts = [
  { type: 'pca', source: '#pcaMethodCtl', target: '#pcaStatsAlgorithmHost', control: '#pcaMethod' },
  { type: 'surface', source: '#surfaceInterpretationFieldset', target: '#surfaceStatsInterpretationHost', control: '#surfaceXAxis' },
  { type: 'heatmap', source: '#heatmapClusteringFieldset', target: '#heatmapStatsClusteringHost', control: '#heatmapArraysMetric' },
  { type: 'roc', source: '#rocClassificationFieldset', target: '#rocStatsClassificationHost', control: '#rocPositiveClass' },
  { type: 'hist', source: '#histBinsFieldset', target: '#histStatsBinsHost', control: '#histFrequencyCreateMode' }
];

for (const item of analysisHosts) {
  test(`${item.type} keeps its analysis control reachable with Graph hidden`, async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = getComponentByType(item.type);
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await waitForOwnerReady(page, { type: item.type, requireMountedRoot: true });

    const root = page.locator(`#${component.pageId}:not([hidden])`);
    const graph = root.locator('[data-workspace-region="graph"]').first();
    const statistics = root.locator('[data-workspace-region="statistics"]').first();
    const source = root.locator(item.source);
    const host = root.locator(item.target);
    const control = root.locator(item.control);
    await expect(source).toBeVisible();
    const originalParent = await source.evaluateHandle(node => node.parentElement);
    const value = await control.inputValue();
    const toggle = async (panel, visible) => {
      const toolbar = await activateToolbarSection(page, component, 'General');
      const button = toolbar.locator(`[data-panel-visibility-toggle="${panel}"]`);
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', String(visible));
    };

    await toggle('graph', false);
    await expect(graph).toBeHidden();
    await expect(statistics).toBeVisible();
    await expect(source).toBeVisible();
    await expect(host).toBeVisible();
    expect(await source.evaluate((node, target) => node.parentElement === target, await host.elementHandle())).toBe(true);
    await expect(control).toBeVisible();
    await expect(control).toBeEnabled();
    await expect(control).toHaveValue(value);
    await control.click();
    await page.keyboard.press('Escape');
    await page.screenshot({ path: testInfo.outputPath(`${item.type}-statistics-only.png`) });

    await toggle('graph', true);
    await expect(graph).toBeVisible();
    await expect(source).toBeVisible();
    expect(await source.evaluate((node, parent) => node.parentElement === parent, originalParent)).toBe(true);
    await expect(control).toHaveValue(value);
    await toggle('statistics', false);
    await expect(statistics).toBeHidden();
    await expect(source).toBeVisible();
    await expect(control).toHaveValue(value);
    await toggle('graph', false);
    await expect(graph).toBeHidden();
    await expect(source).toBeHidden();
    await toggle('statistics', true);
    await expect(host).toBeVisible();
    await expect(source).toBeVisible();
    await toggle('graph', true);
    await expect(graph).toBeVisible();
    expect(await source.evaluate((node, parent) => node.parentElement === parent, originalParent)).toBe(true);
    await expect(control).toHaveValue(value);
  });
}

test('Heatmap Adjust data and Filter rows stay reachable with either right panel', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const component = getComponentByType('heatmap');
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForOwnerReady(page, { type: 'heatmap', requireMountedRoot: true });

  const root = page.locator('#heatmapPage:not([hidden])');
  const shared = root.locator('.heatmap-lower-panels[data-workspace-region="shared"]');
  const adjust = shared.locator('fieldset').filter({ hasText: 'Adjust data' });
  const filter = shared.locator('fieldset').filter({ hasText: 'Filter rows' });
  const toggle = async (panel, visible) => {
    const toolbar = await activateToolbarSection(page, component, 'General');
    const button = toolbar.locator(`[data-panel-visibility-toggle="${panel}"]`);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', String(visible));
  };

  await expect(adjust).toBeVisible();
  await expect(filter).toBeVisible();
  await toggle('statistics', false);
  await expect(shared).toBeVisible();
  await expect(adjust).toBeVisible();
  await expect(filter).toBeVisible();
  await toggle('graph', false);
  await expect(shared).toBeHidden();
  await toggle('statistics', true);
  await expect(shared).toBeVisible();
  await expect(adjust).toBeVisible();
  await expect(filter).toBeVisible();
  await toggle('graph', true);
  await expect(shared).toBeVisible();
});

test('Venn keeps all eight analysis siblings together under Statistics visibility', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const component = getComponentByType('venn');
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForOwnerReady(page, { type: 'venn', requireMountedRoot: true });

  const root = page.locator('#vennPage:not([hidden])');
  const graph = root.locator('#vennGraphPanel [data-workspace-region="graph"]');
  const regions = root.locator('#vennGraphPanel [data-workspace-region="statistics"]');
  const regionStructure = () => regions.evaluateAll(nodes => nodes.map(node => ({
    tag: node.tagName,
    id: node.id,
    className: node.className
  })));
  const originalStructure = await regionStructure();
  expect(originalStructure).toHaveLength(8);
  const toggle = async (panel, visible) => {
    const toolbar = await activateToolbarSection(page, component, 'General');
    const button = toolbar.locator(`[data-panel-visibility-toggle="${panel}"]`);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', String(visible));
  };

  await toggle('graph', false);
  await expect(graph).toBeHidden();
  await expect(root.locator('#vennGraphPanel')).toBeVisible();
  expect(await regionStructure()).toEqual(originalStructure);
  await toggle('statistics', false);
  await expect(root.locator('#vennGraphPanel')).toBeHidden();
  await toggle('statistics', true);
  await expect(root.locator('#vennGraphPanel')).toBeVisible();
  expect(await regionStructure()).toEqual(originalStructure);
  await toggle('graph', true);
  await expect(graph).toBeVisible();
  expect(await regionStructure()).toEqual(originalStructure);
});
