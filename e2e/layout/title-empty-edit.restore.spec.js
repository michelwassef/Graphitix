const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');

test('empty title edits hide without erasing text and restore from graph options', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, {
    type: 'box',
    pageId: 'boxPage'
  }, {
    first: true,
    loadExample: true
  });

  const root = page.locator('#boxPage:not([hidden])');
  const svgBox = root.locator('.svgbox').first();
  const title = svgBox.locator('text[data-font-role="graphTitle"]').first();
  const originalTitle = await title.textContent();

  await title.dblclick();
  const editor = page.locator('.inline-edit-input');
  await editor.fill('');
  await editor.press('Enter');
  await expect(editor).toBeVisible();
  await expect(editor).toHaveValue('\n');
  await page.mouse.click(3, 3);
  await expect(editor).toBeHidden();

  await expect.poll(() => svgBox.locator('text[data-font-role="graphTitle"]').first().evaluate(node => ({
    text: node.textContent,
    visibility: getComputedStyle(node).visibility
  }))).toEqual({
    text: originalTitle,
    visibility: 'hidden'
  });
  await expect.poll(() => page.evaluate(() => {
    const state = window.Main?.session?.workspaceState;
    return state?.tabs?.find(tab => tab?.id === state.activeTabId)?.userModified === true;
  })).toBe(true);

  await root.locator('.resizer-options-summary').click();
  const graphToggle = root.locator('.resizer-graph-title-checkbox');
  await expect(graphToggle).not.toBeChecked();
  await graphToggle.check();

  await expect.poll(() => svgBox.locator('text[data-font-role="graphTitle"]').first().evaluate(node => ({
    text: node.textContent,
    visible: getComputedStyle(node).visibility !== 'hidden'
  }))).toEqual({
    text: originalTitle,
    visible: true
  });

  await root.locator('.resizer-options-summary').click();
  const yTitle = svgBox.locator('text[data-font-role="yTitle"]').first();
  const originalYTitle = await yTitle.textContent();
  await yTitle.dblclick();
  const axisEditor = page.locator('.inline-edit-input');
  await axisEditor.fill('');
  await axisEditor.press('Enter');
  await expect(axisEditor).toBeVisible();
  await expect(axisEditor).toHaveValue('\n');
  await page.mouse.click(3, 3);
  await expect(axisEditor).toBeHidden();

  await root.locator('.resizer-options-summary').click();
  const axesToggle = root.locator('.resizer-axes-title-checkbox');
  await expect(axesToggle).not.toBeChecked();
  await expect.poll(() => svgBox.locator('text[data-font-role="yTitle"]').first().evaluate(node => ({
    text: node.textContent,
    hidden: getComputedStyle(node).visibility === 'hidden'
  }))).toEqual({
    text: originalYTitle,
    hidden: true
  });
  await axesToggle.check();
  await expect.poll(() => svgBox.locator('text[data-font-role="yTitle"]').first().evaluate(
    (node, expectedTitle) => node.textContent === expectedTitle && getComputedStyle(node).visibility !== 'hidden',
    originalYTitle
  )).toBe(true);

  const payloadTitles = await page.evaluate(async () => {
    const payload = await Promise.resolve(window.Components?.box?.getPayload?.());
    return {
      graph: payload?.config?.titleText ?? payload?.config?.title ?? payload?.titleText ?? null,
      y: payload?.config?.yLabelText ?? payload?.config?.yLabel ?? payload?.yLabelText ?? null
    };
  });
  expect(payloadTitles).toEqual({
    graph: originalTitle,
    y: originalYTitle
  });
});
