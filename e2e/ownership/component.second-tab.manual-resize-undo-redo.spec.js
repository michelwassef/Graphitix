const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

const COMPONENTS = [
  { type: 'box', pageId: 'boxPage' },
  { type: 'scatter', pageId: 'scatterPage' },
  { type: 'line', pageId: 'linePage' }
];

async function openComponentTab(page, component, { first = false } = {}) {
  await openComponentFromWelcome(page, component, { first });
}

async function getWorkspaceTabIds(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#workspaceTabsList .workspace-tab[data-tab-id]'))
      .map(tab => String(tab.getAttribute('data-tab-id') || '').trim())
      .filter(id => id && id !== 'welcome')
  );
}

async function activateTabById(page, tabId, component) {
  const tab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).first();
  await tab.click({ force: true });
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, tabId, { timeout: 20_000 });
  await waitForComponentOwnerReady(page, component, {
    expectedTabId: tabId,
    requireMountedRoot: true,
    requireIdle: true
  });
}

async function dragResizeHandle(page, component) {
  const handle = page.locator(`#${component.pageId}:not([hidden]) .svgbox .resizer-horizontal`).first();
  await expect(handle).toHaveCount(1);
  const box = await handle.boundingBox();
  if (!box) throw new Error(`Missing resizer handle for ${component.pageId}`);
  const x = box.x + box.width / 2;
  const y = box.y + Math.max(2, Math.min(box.height - 2, box.height / 2));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 90, { steps: 12 });
  await page.mouse.up();
  await waitForComponentOwnerReady(page, component, {
    requireMountedRoot: true,
    requireIdle: true
  });
}

async function readSvgBoxSize(page, pageId) {
  return page.evaluate((pid) => {
    const root = document.querySelector(`#${pid}:not([hidden])`);
    const svgBox = root?.querySelector?.('.svgbox');
    const rect = svgBox?.getBoundingClientRect?.();
    if (!rect) return null;
    return { width: Math.round(rect.width), height: Math.round(rect.height) };
  }, pageId);
}

async function readOwnerFrame(page, tabId) {
  return page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(entry => entry.id === id);
    const dataset = tab.layoutState.svgBox.dataset;
    return {
      frame: { width: dataset.graphWidthPx, height: dataset.graphHeightPx, view: tab.layoutState.graphView },
      revision: tab.userRevision,
      payloadSignature: tab.payloadSignature,
      history: Shared.undoManager.getTabHistoryInfo(id)
    };
  }, tabId);
}

test('manual graph resize undo/redo works on second same-type tab', async ({ page }) => {
  test.setTimeout(240_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();

  for (let i = 0; i < COMPONENTS.length; i += 1) {
    const component = COMPONENTS[i];
    await test.step(component.type, async () => {
      const firstSet = new Set(await getWorkspaceTabIds(page));
      await openComponentTab(page, component, { first: i === 0 });
      const firstTabs = await getWorkspaceTabIds(page);
      const firstId = firstTabs.find(id => !firstSet.has(id));
      expect(firstId).toBeTruthy();

      const secondSet = new Set(firstTabs);
      await openComponentTab(page, component, { first: false });
      const secondTabs = await getWorkspaceTabIds(page);
      const secondId = secondTabs.find(id => !secondSet.has(id));
      expect(secondId).toBeTruthy();
      expect(secondId).not.toBe(firstId);

      await activateTabById(page, secondId, component);
      await page.evaluate((tabId) => {
        window.Shared?.undoManager?.clearTab?.(tabId, { reason: 'e2e-second-tab-resize-clear' });
      }, secondId);

      const before = await readSvgBoxSize(page, component.pageId);
      const beforeOwner = await readOwnerFrame(page, secondId);
      await dragResizeHandle(page, component);
      const after = await readSvgBoxSize(page, component.pageId);
      const afterOwner = await readOwnerFrame(page, secondId);
      expect(afterOwner.frame).not.toEqual(beforeOwner.frame);
      expect(afterOwner.revision).toBe(beforeOwner.revision + 1);
      expect(afterOwner.history.stackLength).toBe(beforeOwner.history.stackLength + 1);

      const undoStatus = await page.evaluate(async (tabId) => {
        const manager = window.Shared?.undoManager;
        const canUndo = !!manager?.canUndo?.({ tabId });
        const undoApplied = await manager?.undo?.({ tabId });
        const canRedo = !!manager?.canRedo?.({ tabId });
        return { canUndo, undoApplied, canRedo };
      }, secondId);
      await waitForComponentOwnerReady(page, component, {
        expectedTabId: secondId,
        requireMountedRoot: true,
        requireIdle: true
      });
      const undone = await readSvgBoxSize(page, component.pageId);
      expect((await readOwnerFrame(page, secondId)).frame).toEqual(beforeOwner.frame);
      const redoStatus = await page.evaluate(async (tabId) => {
        const manager = window.Shared?.undoManager;
        const redoApplied = await manager?.redo?.({ tabId });
        return { redoApplied };
      }, secondId);
      await waitForComponentOwnerReady(page, component, {
        expectedTabId: secondId,
        requireMountedRoot: true,
        requireIdle: true
      });
      const redone = await readSvgBoxSize(page, component.pageId);
      expect((await readOwnerFrame(page, secondId)).frame).toEqual(afterOwner.frame);

      expect(undoStatus.canUndo, `${component.type}: second-tab resize should create undo entry`).toBeTruthy();
      expect(undoStatus.undoApplied, `${component.type}: second-tab resize undo should apply`).toBeTruthy();
      expect(undoStatus.canRedo, `${component.type}: second-tab resize undo should expose redo`).toBeTruthy();
      expect(redoStatus.redoApplied, `${component.type}: second-tab resize redo should apply`).toBeTruthy();
      expect(Math.abs(after.height - before.height), `${component.type}: resize should change height`).toBeGreaterThan(8);
      expect(Math.abs(undone.height - before.height), `${component.type}: undo should restore original height`).toBeLessThanOrEqual(4);
      expect(Math.abs(redone.height - after.height), `${component.type}: redo should restore resized height`).toBeLessThanOrEqual(4);

      // Replaying the same command while a sibling is mounted must update only
      // the addressed owner's durable layout, not the current component DOM.
      await activateTabById(page, firstId, component);
      const siblingBefore = await readOwnerFrame(page, firstId);
      const siblingSize = await readSvgBoxSize(page, component.pageId);
      expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), secondId)).toBe(true);
      expect((await readOwnerFrame(page, secondId)).frame).toEqual(beforeOwner.frame);
      expect(await readOwnerFrame(page, firstId)).toEqual(siblingBefore);
      expect(await readSvgBoxSize(page, component.pageId)).toEqual(siblingSize);
      expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), secondId)).toBe(true);
      expect((await readOwnerFrame(page, secondId)).frame).toEqual(afterOwner.frame);
      expect(await readOwnerFrame(page, firstId)).toEqual(siblingBefore);
      expect(await readSvgBoxSize(page, component.pageId)).toEqual(siblingSize);
      await activateTabById(page, secondId, component);
      expect(await readSvgBoxSize(page, component.pageId)).toEqual(redone);
    });
  }

  expect(issues.critical).toEqual([]);
});
