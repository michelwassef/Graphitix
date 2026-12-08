const path = require('path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

const fixture = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/testfile-multigraph.prism');
const graphSequence = ['STAG2_RNA_seq2', 'STAG1_RNA_seq2', 'STAG2', 'MED1', 'PAXIP1', 'NIPBL'];

test('Prism graph navigator order survives a non-first initial selection, Fit and .graph reopening', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  // Select the last Prism graph first, as can happen when the source project
  // was saved with that graph active. The underlying native inventory is unchanged.
  await page.evaluate(() => {
    const original = window.Shared.tableImport.openFile;
    window.Shared.tableImport.openFile = function(input, options) {
      const pending = original.apply(this, arguments);
      if (options?.inspectPrismOnly !== true) return pending;
      return Promise.resolve(pending).then(result => {
        const last = result.prismImportViews.filter(view => view.graphId
          && view.prismMeta?.supported !== false).at(-1);
        if (!last) throw new Error('No graph selection in the native Prism fixture');
        result.prismTableId = last.tableId;
        result.prismGraphId = last.graphId;
        result.prismMeta = last.prismMeta;
        return result;
      });
    };
  });
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => {
    const state = window.Main?.session?.workspaceState;
    return !state?.prismImportOperation && state?.tabs?.filter(tab => !tab.isWelcome).length === 6;
  }), { timeout: 120_000 }).toBe(true);

  const before = await page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => ({
      title: tab.title, id: tab.id, view: window.Shared.resizer.getGraphViewState(tab)
    })));
  expect(before.map(tab => tab.title)).toEqual(graphSequence);
  expect(new Set(before.map(tab => tab.id)).size).toBe(6);
  expect(before.every(tab => tab.view?.mode === 'fit')).toBe(true);

  const roundTrip = await page.evaluate(async () => {
    const context = window.Main.tabs.getSessionActionsContext();
    const checkpoint = await window.Main.sessionActions.createDocumentCheckpoint(context, {
      scope: 'workspace', reason: 'prism-order-fit-test', snapshotKind: 'manual-save',
      policyMode: 'manual-save', captureRenderCacheBeforeSnapshot: true
    });
    const archive = await window.Main.sessionActions.serializeDocumentCheckpoint(context,
      checkpoint, { useWorker: false });
    const loaded = await window.Main.sessionActions.applyArchiveBlob(context, archive,
      { fileName: 'prism-order-fit.graph', loadMode: 'replace' });
    return { status: loaded.status, bytes: archive.size,
      tabs: window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome)
        .map(tab => ({ title: tab.title, view: window.Shared.resizer.getGraphViewState(tab) })) };
  });
  expect(roundTrip.status).toBe('loaded');
  expect(roundTrip.bytes).toBeGreaterThan(0);
  expect(roundTrip.tabs.map(tab => tab.title)).toEqual(graphSequence);
  expect(roundTrip.tabs.every(tab => tab.view?.mode === 'fit')).toBe(true);

  // Test a deliberately oversized native figure through the shared resizer.
  // Fit is a display projection; it must never change canonical graph width.
  const oversized = await page.evaluate(() => {
    const box = document.querySelector('#boxGraphPanel .svgbox');
    const api = box?.__sharedResizableBoxApi;
    if (!api) throw new Error('Active owner has no graph resizer');
    const tab = window.Main.session.getActiveTab();
    const revision = tab.userRevision;
    const previous = { w: box.dataset.graphWidthPx, h: box.dataset.graphHeightPx };
    box.dataset.graphWidthPx = '1500';
    box.dataset.graphHeightPx = '700';
    const expected = api.getFitZoomLevel();
    api.setViewMode('fit', { markUserModified: false });
    const result = { expected, zoom: api.getZoomLevel(),
      displayedWidth: box.getBoundingClientRect().width,
      baseWidth: box.dataset.graphWidthPx,
      revisionUnchanged: tab.userRevision === revision };
    // Manual zoom must not jump to the previous 50% floor after auto-fit.
    api.setZoomLevel(0.3, { reason: 'input' });
    result.manualZoom = api.getZoomLevel();
    result.manualMode = api.getViewState()?.mode;
    box.dataset.graphWidthPx = previous.w;
    box.dataset.graphHeightPx = previous.h;
    api.refreshFit();
    return result;
  });
  expect(oversized.expected).toBeCloseTo(0.2);
  expect(oversized.zoom).toBeCloseTo(0.2);
  expect(oversized.displayedWidth).toBeGreaterThan(250);
  expect(oversized.displayedWidth).toBeLessThan(350);
  expect(oversized.baseWidth).toBe('1500');
  expect(oversized.revisionUnchanged).toBe(true);
  expect(oversized.manualZoom).toBeCloseTo(0.3);
  expect(oversized.manualMode).toBe('manual');
  expect(errors).toEqual([]);
});
