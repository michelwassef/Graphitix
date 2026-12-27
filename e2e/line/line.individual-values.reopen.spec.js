'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

const COMPONENT = { type: 'line', pageId: 'linePage', exampleButtonId: 'lineLoadExample' };
const MODE = '[data-xy-uncertainty-controls]:visible select[aria-label="Uncertainty display"]';

async function readLineDisplay(page){
  return page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const root = Shared.workspaceTabs.getMountedRoot(tab.id, 'line');
    const svg = root?.querySelector('#linePlot svg');
    const markers = [...(svg?.querySelectorAll('[data-line-point-interaction]') || [])]
      .map(node => JSON.parse(node.getAttribute('data-line-point-interaction')));
    return {
      id: tab.id,
      mode: Components.line.getPayload()?.config?.uncertaintyDisplay,
      markers: markers.length,
      markerInteractions: markers,
      rawReplicateIndices: [...new Set(markers.map(item => item.point.replicateIndex)
        .filter(Number.isInteger))].sort((a, b) => a - b),
      yValues: markers.map(item => item.point.y),
      bars: svg?.querySelectorAll('[data-line-error-bar="1"]').length || 0,
      bands: svg?.querySelectorAll('[data-line-uncertainty-band="1"]').length || 0,
      lines: [...(svg?.querySelectorAll('path[data-line-style-role="line"]') || [])]
        .map(path => ({ series: path.dataset.series, d: path.getAttribute('d') }))
    };
  });
}

async function waitForDisplay(page, expected){
  await page.waitForFunction(mode => {
    const tab = Main.session.getActiveTab();
    if(tab?.type !== 'line') return false;
    const svg = Shared.workspaceTabs.getMountedRoot(tab.id, 'line')?.querySelector('#linePlot svg');
    return Components.line.getPayload()?.config?.uncertaintyDisplay === mode
      && svg?.dataset?.lineUncertaintyDisplay === mode
      && Components.line.isIdleForSnapshot?.() === true;
  }, expected, { timeout: 45_000 });
}

async function openDisplaySelector(page){
  const selector = page.locator(MODE).first();
  await expect(selector).toBeVisible();
  return selector;
}

test('ordinary grouped Line draws individual replicate tracks and preserves presentation across tabs and .graph reopen', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, COMPONENT, { first: true });
  await selectReplicateMode(page, COMPONENT, 'grouped');
  await clickExampleButton(page, COMPONENT, { requireMountedRoot: true });
  await waitForDisplay(page, 'bars');
  const summary = await readLineDisplay(page);
  expect(summary.markers).toBeGreaterThan(0);
  expect(summary.bars).toBeGreaterThan(0);

  const selector = await openDisplaySelector(page);
  await selector.selectOption('individual');
  await waitForDisplay(page, 'individual');
  const individual = await readLineDisplay(page);
  expect(individual.markers).toBe(summary.markers * 3); // Grouped example: three physical replicate columns.
  expect(individual.rawReplicateIndices).toEqual([0, 1, 2]);
  expect(individual.bars).toBe(0);
  expect(individual.bands).toBe(0);
  expect(individual.lines).not.toEqual(summary.lines);

  await selector.selectOption('bars');
  await waitForDisplay(page, 'bars');
  const restored = await readLineDisplay(page);
  expect(restored.yValues).toEqual(summary.yValues);
  expect(restored.lines).toEqual(summary.lines);
  expect(restored.bars).toBe(summary.bars);

  await selector.selectOption('individual');
  await waitForDisplay(page, 'individual');
  const firstId = individual.id;
  await openComponentFromWelcome(page, COMPONENT, { first: false });
  const second = await page.evaluate(() => ({ id: Main.session.getActiveTab().id,
    mode: Components.line.getPayload()?.config?.uncertaintyDisplay }));
  expect(second.id).not.toBe(firstId);
  expect(second.mode).toBe('bars');
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstId}"]`).first().click();
  await waitForDisplay(page, 'individual');
  expect((await readLineDisplay(page)).yValues).toEqual(individual.yValues);

  const archive = await buildWorkspaceArchive(page);
  expect(archive.size).toBeGreaterThan(0);
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  await page.waitForFunction(() => (Main.session.workspaceState?.tabs || []).filter(tab => tab.type === 'line').length === 2);
  const owners = await page.evaluate(() => Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'line').map(tab => ({ id: tab.id, mode: tab.payload?.config?.uncertaintyDisplay })));
  expect(owners.map(owner => owner.mode).sort()).toEqual(['bars', 'individual']);
  const reopenedIndividual = owners.find(owner => owner.mode === 'individual');
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${reopenedIndividual.id}"]`).first().click();
  await waitForDisplay(page, 'individual');
  const after = await readLineDisplay(page);
  expect(after.yValues).toEqual(individual.yValues);
  expect(after.lines).toEqual(individual.lines);
  expect(after.markerInteractions).toEqual(individual.markerInteractions);
  expect(issues.critical).toEqual([]);
});

test('ordinary grouped Line draws raw replicate markers with one connected mean trajectory per series, and reopens identically', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, COMPONENT, { first: true });
  await selectReplicateMode(page, COMPONENT, 'grouped');
  await clickExampleButton(page, COMPONENT, { requireMountedRoot: true });
  await waitForDisplay(page, 'bars');
  const summary = await readLineDisplay(page);

  const selector = await openDisplaySelector(page);
  await selector.selectOption('individual');
  await waitForDisplay(page, 'individual');
  const replicateTracks = await readLineDisplay(page);

  await selector.selectOption('individual-means');
  await waitForDisplay(page, 'individual-means');
  const meanTracks = await readLineDisplay(page);
  expect(meanTracks.markers).toBe(replicateTracks.markers);
  expect(meanTracks.yValues).toEqual(replicateTracks.yValues);
  expect(meanTracks.rawReplicateIndices).toEqual(replicateTracks.rawReplicateIndices);
  expect(meanTracks.bars).toBe(0);
  expect(meanTracks.bands).toBe(0);
  expect(meanTracks.lines.length).toBe(summary.lines.length);
  expect(meanTracks.lines.every(entry => entry.d && entry.d.includes('L'))).toBe(true);
  expect(meanTracks.lines).not.toEqual(replicateTracks.lines);

  const firstId = meanTracks.id;
  await openComponentFromWelcome(page, COMPONENT, { first: false });
  const second = await page.evaluate(() => ({ id: Main.session.getActiveTab().id,
    mode: Components.line.getPayload()?.config?.uncertaintyDisplay }));
  expect(second.id).not.toBe(firstId);
  expect(second.mode).toBe('bars');
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstId}"]`).first().click();
  await waitForDisplay(page, 'individual-means');
  expect((await readLineDisplay(page)).lines).toEqual(meanTracks.lines);

  const archive = await buildWorkspaceArchive(page);
  expect(archive.size).toBeGreaterThan(0);
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  await page.waitForFunction(() => (Main.session.workspaceState?.tabs || []).filter(tab => tab.type === 'line').length === 2);
  const owners = await page.evaluate(() => Main.session.workspaceState.tabs.filter(tab => tab.type === 'line')
    .map(tab => ({ id: tab.id, mode: tab.payload?.config?.uncertaintyDisplay })));
  expect(owners.map(owner => owner.mode).sort()).toEqual(['bars', 'individual-means']);
  const reopened = owners.find(owner => owner.mode === 'individual-means');
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${reopened.id}"]`).first().click();
  await waitForDisplay(page, 'individual-means');
  const restored = await readLineDisplay(page);
  expect(restored.yValues).toEqual(meanTracks.yValues);
  expect(restored.lines).toEqual(meanTracks.lines);
  expect(restored.markerInteractions).toEqual(meanTracks.markerInteractions);
  expect(restored.bars).toBe(0);
  expect(issues.critical).toEqual([]);
});
