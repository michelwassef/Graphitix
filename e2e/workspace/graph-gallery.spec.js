'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');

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
  // Wait for the ordinary graph-type edit and its deferred canonical
  // publication before measuring gallery-only effects.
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
