const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

async function dragPanelResizerOnce(page, checkpoint = false) {
  const handle = page.locator('#scatterPage:not([hidden]) .panel-resizer').first();
  await expect(handle).toHaveCount(1);
  const box = await handle.boundingBox();
  if (!box) throw new Error('Missing scatter panel resizer');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 90, y, { steps: 10 });
  if (checkpoint) {
    await page.evaluate(() => {
      const session = Main.session;
      const original = session.captureUserModifiedTabLayout;
      const witness = window.__panelCheckpointWitness = [];
      session.captureUserModifiedTabLayout = function(tab, options) {
        if (options?.reason !== 'scatter-panel-drag') return original.call(this, tab, options);
        // Model a canonical layout checkpoint that has already accepted the
        // final geometry before the gesture's own history capture.
        const first = original.call(this, tab, options);
        const second = original.call(this, tab, options);
        witness.push({
          firstAccepted: first.accepted,
          secondAccepted: second.accepted,
          secondChanged: second.changed,
          split: first.layout?.workspace,
          after: second.layout?.workspace
        });
        return second;
      };
    });
  }
  await page.mouse.up();
  await waitForComponentOwnerReady(page, 'scatter', {
    requireMountedRoot: true,
    requireIdle: true
  });
}

async function verifyPanelDragHistory(page, checkpoint) {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await clickExpectedExampleButton(page, 'scatterLoadExample');
  await waitForComponentOwnerReady(page, 'scatter', {
    requireMountedRoot: true,
    requireIdle: true
  });

  const activeTabId = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
  expect(activeTabId).toBeTruthy();
  await page.evaluate((tabId) => {
    window.Shared?.undoManager?.clearTab?.(tabId, { reason: 'e2e-scatter-panel-drag-clear' });
  }, activeTabId);

  await dragPanelResizerOnce(page, checkpoint);
  if (checkpoint) {
    const receipts = await page.evaluate(() => window.__panelCheckpointWitness);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      firstAccepted: true, secondAccepted: true, secondChanged: false,
      split: { version: 1, tableFraction: expect.any(Number) }
    });
    expect(receipts[0].after).toEqual(receipts[0].split);
  }

  const history = await page.evaluate((tabId) => window.Shared?.undoManager?.getTabHistoryInfo?.(tabId) || null, activeTabId);
  expect(history?.stackLength).toBe(1);
  expect(Array.isArray(history?.labels) ? history.labels[0] : '').toBe('panel-layout:scatter');

  expect(issues.critical).toEqual([]);
}

test('scatter panel drag records exactly one undo entry per drag', async ({ page }) => {
  await verifyPanelDragHistory(page, false);
});

test('scatter panel drag records history after an equivalent canonical checkpoint', async ({ page }) => {
  await verifyPanelDragHistory(page, true);
});
