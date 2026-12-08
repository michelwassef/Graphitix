const path = require('node:path');
const { test, expect } = require('@playwright/test');

const fixture = process.env.GRAPHITIX_PRISM_SYMBOL_FIXTURE || path.resolve('symbol-issue.prism');
const labels = [
  ['4A8A-RefRat', 'Reference Ratio (\u03b8)'],
  ['4A8A-Swollen', 'Polymer Volume Fraction'],
  ['Copy of 4A8A-RefRat', 'Reference Ratio (\u03b8)']
];

test('Prism Symbol titles render in their own tabs and survive a workspace reopen', async ({ page }) => {
  test.setTimeout(120_000);
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await page.waitForFunction(() => !window.Main?.session?.workspaceState?.prismImportOperation
    && window.Main?.session?.workspaceState?.tabs?.some(tab => tab.title === 'Copy of 4A8A-RefRat'));
  async function checkLabels() {
    for (const [name, title] of labels) {
      await page.evaluate(name => {
        const { tabs } = window.Main.session.workspaceState;
        window.Main.tabs.activateTab(tabs.find(tab => tab.title === name).id);
      }, name);
      await expect(page.locator('svg text:visible').filter({ hasText: title }).first())
        .toBeVisible();
    }
  }
  await checkLabels();
  const status = await page.evaluate(async () => {
    const context = window.Main.tabs.getSessionActionsContext();
    const actions = window.Main.sessionActions;
    const checkpoint = await actions.createDocumentCheckpoint(context, {
      scope: 'workspace', reason: 'prism-symbol-test', snapshotKind: 'manual-save',
      policyMode: 'manual-save', captureRenderCacheBeforeSnapshot: true
    });
    const archive = await actions.serializeDocumentCheckpoint(context, checkpoint, { useWorker: false });
    return (await actions.applyArchiveBlob(context, archive,
      { fileName: 'prism-symbol.graph', loadMode: 'replace' })).status;
  });
  expect(status).toBe('loaded');
  await checkLabels();
});
