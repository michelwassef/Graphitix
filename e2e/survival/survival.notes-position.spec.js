const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

test('survival notes are mounted under graph drawing zone', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' }, { first: true });

  await clickExpectedExampleButton(page, 'survivalLoadExample');
  await waitForComponentOwnerReady(page, 'survival', { requireMountedRoot: true, requireIdle: true, timeout: 20_000 });
  await expect(page.locator('#survivalPlot svg#survivalSvg')).toBeVisible();

  const notes = page.locator('#survivalGraphPanel .survival-plot-stack > details.shared-notes');
  const graphFrame = page.locator('#survivalGraphPanel .survival-plot-stack > .graph-frame');
  await expect(graphFrame.locator('.svgbox')).toBeVisible();
  await expect(graphFrame).toBeVisible();
  await expect(notes).toBeVisible();

  const ordering = await page.evaluate(() => {
    const stack = document.querySelector('#survivalGraphPanel .survival-plot-stack');
    const frame = stack?.querySelector(':scope > .graph-frame');
    const note = stack?.querySelector(':scope > details.shared-notes');
    if (!stack || !frame || !note) {
      return null;
    }
    const children = Array.from(stack.children);
    return {
      sameParent: note.parentElement === stack,
      notesAfterFrame: children.indexOf(note) > children.indexOf(frame)
    };
  });
  expect(ordering).not.toBeNull();
  expect(ordering.sameParent).toBe(true);
  expect(ordering.notesAfterFrame).toBe(true);

  const frameRect = await graphFrame.boundingBox();
  const notesRect = await notes.boundingBox();
  expect(frameRect).not.toBeNull();
  expect(notesRect).not.toBeNull();
  expect(notesRect.y).toBeGreaterThan(frameRect.y + frameRect.height - 1);

  expect(issues.critical).toEqual([]);
});
