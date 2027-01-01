const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

async function openVennTab(page, { first = false } = {}) {
  const before = new Set(await page.locator('#workspaceTabsList .workspace-tab[data-tab-id]').evaluateAll(tabs =>
    tabs.map(tab => String(tab.getAttribute('data-tab-id') || '').trim()).filter(id => id && id !== 'welcome')
  ));
  await openComponentFromWelcome(page, { type: 'venn', pageId: 'vennPage', exampleButtonId: 'sample' }, { first });
  await page.waitForSelector('#vennPage:not([hidden]) #stage', { timeout: 45_000 });
  const after = await page.locator('#workspaceTabsList .workspace-tab[data-tab-id]').evaluateAll(tabs =>
    tabs.map(tab => String(tab.getAttribute('data-tab-id') || '').trim()).filter(id => id && id !== 'welcome')
  );
  const tabId = after.find(id => !before.has(id));
  expect(tabId).toBeTruthy();
  return tabId;
}

async function activateVennTab(page, tabId, { preservePointer = false, requirePublished = true } = {}) {
  const tab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).first();
  if (preservePointer) {
    await tab.evaluate(element => element.click());
  } else {
    await tab.click({ force: true });
  }
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, tabId, { timeout: 20_000 });
  await page.waitForSelector('#vennPage:not([hidden]) #stage', { timeout: 30_000 });
  await waitForComponentOwnerReady(page, 'venn', {
    expectedTabId: tabId,
    requireMountedRoot: true,
    requirePublished,
    requireIdle: true,
    timeout: 30_000
  });
}

test('Venn intersection gene tooltip escapes page clipping and closes with its owner', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 840 });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const firstId = await openVennTab(page, { first: true });
  await page.evaluate(() => {
    const root = document.querySelector('#vennPage:not([hidden])');
    const common = Array.from({ length: 180 }, (_, index) => `GENE_${String(index + 1).padStart(3, '0')}`);
    for (const [selector, value] of [
      ['#listA', [...common, 'ALPHA_ONLY'].join('\n')],
      ['#listB', [...common, 'BETA_ONLY'].join('\n')],
      ['#listC', '']
    ]) {
      const input = root.querySelector(selector);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    window.Components.venn.__getState().ui.syncTableFromInputs({ refresh: true, skipPayloadSync: false });
    window.Components.venn.draw({ reason: 'e2e-venn-tooltip-viewport', force: true, userInitiated: true });
    window.__vennTooltipWitness = root.querySelector('#tooltip');
    window.__vennTooltipHome = root;
  });
  await expect(page.locator('#vennPage:not([hidden]) #stage text[data-venn-label-key="region-AB"]')).toBeVisible();
  const secondId = await openVennTab(page);
  await activateVennTab(page, firstId);

  const intersectionLabel = page.locator('#vennPage:not([hidden]) #stage text[data-venn-label-key="region-AB"]');
  await expect(intersectionLabel).toBeVisible();
  await intersectionLabel.hover();
  const shown = await page.evaluate(() => {
    const tooltip = window.__vennTooltipWitness;
    const rect = tooltip.getBoundingClientRect();
    return {
      display: tooltip.style.display,
      hostedByBody: tooltip.parentElement === document.body,
      bottom: rect.bottom,
      childCount: tooltip.children.length,
      text: tooltip.textContent
    };
  });
  expect(shown.display).toBe('block');
  expect(shown.hostedByBody).toBe(true);
  expect(shown.bottom).toBeLessThanOrEqual(840);
  expect(shown.childCount).toBe(180);
  expect(shown.text).toContain('GENE_180');

  await activateVennTab(page, secondId, { preservePointer: true, requirePublished: false });
  const hidden = await page.evaluate(() => {
    const tooltip = window.__vennTooltipWitness;
    return {
      display: tooltip.style.display,
      text: tooltip.textContent,
      restoredToOwner: tooltip.parentElement === window.__vennTooltipHome
    };
  });
  expect(hidden).toEqual({ display: 'none', text: '', restoredToOwner: true });
});
