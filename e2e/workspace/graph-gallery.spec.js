'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { activateToolbarSection } = require('../helpers/uiDriver');
const { buildWorkspaceArchive, openWorkspaceArchive, parseWorkspaceArchive } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');

test('hidden graph owners omit browser and archive previews without hiding their peers', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const component = getComponentByType('box');
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  const visibleId = await page.evaluate(() => Main.session.getActiveTab().id);
  await openComponentFromWelcome(page, component, { loadExample: true });
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  const hiddenId = await page.evaluate(() => Main.session.getActiveTab().id);
  const setGraph = async visible => {
    const toolbar = await activateToolbarSection(page, component, 'General');
    const button = toolbar.locator('[data-panel-visibility-toggle="graph"]');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', String(visible));
  };
  const tabButton = id => page.locator(`#workspaceTabsList [data-tab-id="${id}"]`);
  const tooltip = page.locator('.workspace-tab__preview-tooltip');
  const gallery = page.locator('#workspaceGallery');
  const openGallery = async () => {
    await page.locator('#workspaceGalleryButton').click();
    await expect(gallery).toBeVisible();
  };
  const card = id => gallery.locator(`[data-gallery-tab-id="${id}"]`);

  await expect(tabButton(hiddenId)).toHaveAttribute('data-has-preview', 'true');
  await setGraph(false);
  await expect(tabButton(hiddenId)).not.toHaveAttribute('data-has-preview', 'true');
  const activeVisibility = () => page.evaluate(() => Main.session.readPanelVisibility(Main.session.getActiveTab()));
  await page.locator('#boxPage:not([hidden]) button[data-undo-command="undo"]').click();
  await expect.poll(activeVisibility).toEqual({ graph: true, statistics: true });
  await page.locator('#boxPage:not([hidden]) button[data-undo-command="redo"]').click();
  await expect.poll(activeVisibility).toEqual({ graph: false, statistics: true });
  await tabButton(visibleId).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: visibleId, requireIdle: true });
  await tabButton(hiddenId).hover();
  await expect(tooltip).toBeHidden();
  await openGallery();
  await expect(card(visibleId).locator('img')).toHaveCount(1);
  await expect(card(hiddenId)).toHaveAttribute('data-preview-state', 'hidden');
  await expect(card(hiddenId).locator('.workspace-gallery__thumbnail')).toBeHidden();
  await expect(card(hiddenId).locator('img')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('hidden-preview-desktop.png') });
  await page.setViewportSize({ width: 900, height: 700 });
  await waitForOwnerReady(page, { type: 'box', expectedTabId: visibleId, requireIdle: true });
  await expect(card(hiddenId).locator('.workspace-gallery__thumbnail')).toBeHidden();
  await expect(card(hiddenId).locator('img')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('hidden-preview-narrow.png') });
  await page.keyboard.press('Escape');

  const archive = await buildWorkspaceArchive(page);
  const parsed = await parseWorkspaceArchive(page, archive.base64);
  const hiddenIndex = parsed.session.tabs.findIndex(tab => tab.uiState?.panelVisibility?.graph === false);
  expect(hiddenIndex).toBeGreaterThanOrEqual(0);
  expect(parsed.session.tabs[hiddenIndex].previewMarkup).toBeFalsy();
  expect(parsed.session.tabs.some(tab => !!tab.previewMarkup)).toBe(true);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('hidden-preview.graph'), componentType: 'box' });
  const reopenedId = await page.evaluate(() => Main.session.workspaceState.tabs.find(tab =>
    tab.uiState?.panelVisibility?.graph === false)?.id);
  expect(reopenedId).toBeTruthy();
  await expect(tabButton(reopenedId)).not.toHaveAttribute('data-has-preview', 'true');
  await tabButton(reopenedId).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: reopenedId, requireIdle: true });
  await setGraph(true);
  await openGallery();
  await expect(card(reopenedId).locator('img')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await setGraph(false);
  await tabButton(reopenedId).click({ button: 'right' });
  await page.locator('#tabContextDuplicateReuse').click();
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  const duplicateId = await page.evaluate(() => Main.session.getActiveTab().id);
  expect(duplicateId).not.toBe(reopenedId);
  expect(await activeVisibility()).toEqual({ graph: false, statistics: true });
  await expect(tabButton(duplicateId)).not.toHaveAttribute('data-has-preview', 'true');
  await setGraph(true);
  await openGallery();
  await expect(card(reopenedId)).toHaveAttribute('data-preview-state', 'hidden');
  await expect(card(duplicateId).locator('img')).toHaveCount(1);
});

test('gallery presents existing owners without activating or changing them', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const button = page.locator('#workspaceGalleryButton');
  const gallery = page.locator('#workspaceGallery');
  await expect(button).toBeDisabled();
  const component = getComponentByType('box');
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  const first = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await openComponentFromWelcome(page, component, { loadExample: true });
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  const graphType = page.locator('#boxGraphType');
  const differentType = await graphType.locator('option').evaluateAll(options => options.find(option => !option.selected && !option.disabled).value);
  await graphType.selectOption(differentType);
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  const second = await page.evaluate(() => window.Main.session.getActiveTab().id);
  // Switching away takes an ordinary owner checkpoint. An idle draw alone
  // does not capture a reusable frame for the gallery's checkpoint test.
  await page.locator(`#workspaceTabsList [data-tab-id="${first}"]`).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: first, requireIdle: true });
  await page.locator(`#workspaceTabsList [data-tab-id="${second}"]`).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: second, requireIdle: true });
  await page.evaluate(({ first, second }) => {
    window.Main.tabs.beginRenameTab(first);
    window.Main.tabs.commitTabRename(first, 'First graph');
    window.Main.tabs.beginRenameTab(second);
    window.Main.tabs.commitTabRename(second, 'Second graph');
  }, { first, second });
  const state = () => page.evaluate(() => {
    const s = window.Main.session.workspaceState;
    const t = window.Main.session.getActiveTab();
    const plot = Shared.workspaceTabs.getMountedRoot(t, t.type).querySelector('.svgbox');
    return { id: t.id, count: s.tabs.length, dirty: s.sessionUserDirty,
      revision: s.sessionRevision, payload: t.payloadSignature, layout: t.layoutSignature,
      cache: !!window.Main.session.getCurrentRenderCacheCheckpoint(t),
      width: plot.clientWidth, height: plot.clientHeight };
  });
  // Verify that the checkpoint matches the mounted frame before measuring
  // gallery-only effects.
  await page.waitForFunction(() => {
    const tab = window.Main.session.getActiveTab();
    const root = Shared.workspaceTabs.getMountedRoot(tab, tab.type);
    return window.Main.session.getCurrentRenderCacheCheckpoint(tab)
      && tab.layoutState?.svgBox?.dataset?.cartesianPublicationGeneration
        === root.querySelector('.svgbox').dataset.cartesianPublicationGeneration
      && Shared.componentLifecycle.isPublicationSettled(window.Main.components.get(tab.type), { tab, tabId: tab.id }).ok;
  });
  await page.evaluate(() => window.Main.session.flushCanonicalUserMutationState());
  const baseline = await state();
  await button.click();
  await expect(gallery).toBeVisible();
  await expect(gallery.locator('[data-gallery-tab-id]')).toHaveCount(2);
  await expect(gallery.locator('[data-gallery-tab-id] img')).toHaveCount(2);
  const sources = await gallery.locator('[data-gallery-tab-id] img').evaluateAll(images => images.map(image => image.src));
  expect(new Set(sources).size).toBe(2);
  await expect(gallery.locator('[aria-current=true]')).toHaveAttribute('data-gallery-tab-id', second);
  await gallery.getByRole('searchbox').fill('First');
  await expect(gallery.locator('[data-gallery-tab-id]')).toHaveCount(1);
  await gallery.getByRole('button', { name: 'Expand gallery' }).click();
  await expect(gallery).toHaveAttribute('data-mode', 'expanded');
  await expect(gallery.getByRole('searchbox')).toHaveValue('First');
  await expect(page.locator('#workspacePages')).toHaveAttribute('inert', '');
  expect(await state()).toEqual(baseline);
  await page.keyboard.press('Control+z');
  expect(await state()).toEqual(baseline);
  await gallery.getByRole('searchbox').fill('');
  await page.screenshot({ path: testInfo.outputPath('expanded-gallery.png') });
  await page.keyboard.press('Escape');
  await expect(gallery).toBeHidden();
  expect(await state()).toEqual(baseline);
  await button.click();
  await page.screenshot({ path: testInfo.outputPath('compact-gallery.png') });
  await gallery.getByRole('button', { name: 'Expand gallery' }).click();
  await page.locator(`#workspaceTabsList [data-tab-id="${second}"]`).click();
  await expect(gallery).toBeHidden();
  expect(await state()).toEqual(baseline);
  await button.click();
  await gallery.locator(`[data-gallery-tab-id="${first}"]`).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: first, requireIdle: true });
  await expect(gallery).toBeHidden();
  const archive = await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('gallery.graph'), componentType: 'box' });
  await waitForOwnerReady(page, { type: 'box', requireIdle: true });
  const inactive = await page.evaluate(() => {
    const tab = window.Main.session.workspaceState.tabs.find(item => item.type === 'box' && item.id !== window.Main.session.getActiveTab().id);
    if (!window.Main.session.getCurrentRenderCacheCheckpoint(tab)) throw new Error('Expected owner-specific archive cache');
    window.Main.previews.clearTabPreview(tab, { reason: 'gallery-test' });
    return tab.id;
  });
  const reopened = await state();
  await button.click();
  await expect(gallery.locator('[data-gallery-tab-id]')).toHaveCount(2);
  await expect(gallery.locator(`[data-gallery-tab-id="${inactive}"] img`)).toBeVisible();
  await expect(gallery.locator('[data-gallery-tab-id] img')).toHaveCount(2);
  expect(await state()).toEqual(reopened);
});
