'use strict';

const { expect } = require('@playwright/test');
const { getComponentByType } = require('../../test-support/componentCatalog.js');
const { waitForOwnerReady } = require('../../test-support/readiness.js');

function resolveComponent(componentOrType) {
  if (typeof componentOrType === 'string') {
    return getComponentByType(componentOrType);
  }
  if (!componentOrType?.type || !componentOrType?.pageId || !componentOrType?.exampleButtonId) {
    throw new Error('UI driver requires a complete component catalog entry');
  }
  return componentOrType;
}

async function clickExampleButton(page, componentOrType, options = {}) {
  const component = resolveComponent(componentOrType);
  await activateToolbarSection(page, component, 'Data', options);
  const timeout = Number.isFinite(Number(options.timeout)) ? Number(options.timeout) : 20_000;
  const root = page.locator(`#${component.pageId}:not([hidden])`).first();
  await root.waitFor({ state: 'visible', timeout });
  const button = root.locator(`#${component.exampleButtonId}`).first();
  await button.waitFor({ state: 'visible', timeout });
  if (!(await button.isEnabled())) {
    throw new Error(`${component.type}: example control is disabled`);
  }
  // This is intentionally a Playwright locator action. API setup and direct
  // DOM click fallbacks belong to a different driver and cannot certify UI.
  await button.click({ noWaitAfter: true, timeout });
  const evidence = await waitForOwnerReady(page, {
    type: component.type,
    pageId: component.pageId,
    expectedTabId: options.expectedTabId || null,
    timeout,
    requireMountedRoot: options.requireMountedRoot === true
  });
  // Example setup historically leaves the General toolbar selected.
  await activateToolbarSection(page, component, 'General', options);
  return evidence;
}

async function workspaceTabTarget(page, id) {
  const group = await page.evaluate(tabId =>
    window.Main.session.workspaceState.tabs.find(tab => tab.id === tabId)?.linkGroupId, id);
  const selector = '[data-tab-id="' + id + '"]';
  if (group) {
    const anchor = page.locator('#workspaceTabsList .is-data-linked[data-link-group-id="' + group + '"]');
    if (await anchor.count()) {
      await anchor.click();
      return page.locator('#workspaceLinkedMenu ' + selector);
    }
  }
  return page.locator('#workspaceTabsList .workspace-tab' + selector);
}

async function clickWorkspaceTab(page, id, options) {
  await (await workspaceTabTarget(page, id)).click(options);
}

async function activateTab(page, tabId, componentOrType, options = {}) {
  const component = resolveComponent(componentOrType);
  const id = String(tabId || '').trim();
  if (!id) {
    throw new Error(`${component.type}: UI tab activation requires an owner tab ID`);
  }
  const timeout = Number.isFinite(Number(options.timeout)) ? Number(options.timeout) : 20_000;
  await clickWorkspaceTab(page, id, { timeout });
  await page.waitForFunction(ownerId => {
    return String(window.Main?.session?.workspaceState?.activeTabId || '') === String(ownerId);
  }, id, { timeout, polling: 'raf' });
  return waitForOwnerReady(page, {
    type: component.type,
    pageId: component.pageId,
    expectedTabId: id,
    timeout,
    requireMountedRoot: options.requireMountedRoot === true
  });
}

async function activateToolbarSection(page, componentOrType, sectionLabel, options = {}) {
  const component = resolveComponent(componentOrType);
  const label = String(sectionLabel || '').trim();
  if (!label) {
    throw new Error(`${component.type}: toolbar section label is required`);
  }
  const timeout = Number.isFinite(Number(options.timeout)) ? Number(options.timeout) : 20_000;
  const root = page.locator(`#${component.pageId}:not([hidden])`).first();
  await root.waitFor({ state: 'visible', timeout });
  const toolbar = root.locator(`.workspace-page__topbar[data-toolbar="${component.type}"] .workspace-toolbar`).first();
  await toolbar.waitFor({ state: 'visible', timeout });
  const tab = toolbar.locator('.workspace-toolbar__tab[data-toolbar-section-target]')
    .filter({ hasText: new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\s*$`, 'i') })
    .first();
  await tab.waitFor({ state: 'visible', timeout });
  await tab.click({ timeout });
  await page.waitForFunction(({ type, pageId, expectedLabel }) => {
    const root = document.querySelector(`#${pageId}:not([hidden])`);
    const toolbar = root?.querySelector?.(`.workspace-page__topbar[data-toolbar="${type}"] .workspace-toolbar`);
    const active = toolbar?.querySelector?.('.workspace-toolbar__tab[data-toolbar-section-target][aria-selected="true"]');
    return String(active?.textContent || '').trim().toLowerCase() === String(expectedLabel || '').trim().toLowerCase();
  }, { type: component.type, pageId: component.pageId, expectedLabel: label }, { timeout, polling: 'raf' });
  return toolbar;
}

async function selectReplicateMode(page, componentOrType, value) {
  const component = resolveComponent(componentOrType);
  const toolbar = await activateToolbarSection(page, component, 'Data');
  const button = toolbar.locator(`button[data-replicate-value="${value}"]`);
  await button.click();
  await page.waitForFunction(({ pageId, expected }) => {
    const root = document.querySelector(`#${pageId}:not([hidden])`);
    return root?.querySelector('[data-replicate-select]')?.value === expected
      && root?.querySelector('[data-replicate-value][aria-pressed="true"]')?.dataset.replicateValue === expected;
  }, { pageId: component.pageId, expected: value });
  return toolbar;
}

async function revealMinorTicks(page){
  const button = page.getByRole('button', { name: 'Minor ticks', exact: true });
  const toggle = page.getByRole('checkbox', { name: 'Toggle minor ticks' });
  await expect(button.or(toggle).first()).toBeVisible();
  if (!await toggle.isVisible()) await button.click();
  await expect(toggle).toBeVisible();
}

module.exports = {
  revealMinorTicks,
  workspaceTabTarget,
  clickWorkspaceTab,
  activateTab,
  activateToolbarSection,
  clickExampleButton,
  selectReplicateMode,
  resolveComponent
};
