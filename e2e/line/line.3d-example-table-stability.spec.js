const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { observeStableValue, waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

async function captureLine3dTable(page) {
  return page.evaluate(() => {
    const line = window.Components?.line;
    const hot = line?.getHot?.();
    const matrix = hot?.getData?.() || [];
    const lastMeaningfulColumn = matrix.reduce((last, row) => {
      if(!Array.isArray(row)) return last;
      for(let col = row.length - 1; col >= 0; col -= 1){
        if(row[col] != null && String(row[col]).trim()){
          return Math.max(last, col);
        }
      }
      return last;
    }, -1);
    return {
      seriesCount: line?.__testHooks?.inferLine3dSeriesCount?.(matrix),
      meaningfulColumns: lastMeaningfulColumn + 1,
      datasetHeaders: (matrix[0] || []).slice(0, 18),
      axisHeaders: (matrix[1] || []).slice(0, 18),
      firstDataRows: matrix.slice(2, 5).map(row => (row || []).slice(0, 18)),
      signature: JSON.stringify(matrix)
    };
  });
}

async function openLine3dExample(page) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true });

  await selectReplicateMode(page, 'line', '3d');
  await page.locator('#lineViewMode').selectOption('3d');
  await clickExampleButton(page, { type: 'line', pageId: 'linePage', exampleButtonId: 'lineLoadExample' }, { requireMountedRoot: true });
  await expect(page.locator('#linePlot svg[data-view-mode="3d"]')).toBeVisible();

  await expect.poll(async () => {
    const snapshot = await captureLine3dTable(page);
    return [snapshot.seriesCount, snapshot.meaningfulColumns, snapshot.firstDataRows[0]?.[0]];
  }, { timeout: 15_000 }).toEqual([6, 18, 0.25]);
}

test('Line 3D example load keeps its canonical table stable', async ({ page }) => {
  test.setTimeout(60_000);
  await openLine3dExample(page);
  const settled = await captureLine3dTable(page);
  await observeStableValue(page,
    async () => (await captureLine3dTable(page)).signature,
    { durationMs: 1_000, label: 'Line 3D table schema' }
  );
  const later = await captureLine3dTable(page);

  expect(later.signature).toBe(settled.signature);
  expect(later.datasetHeaders.filter((_, index) => index % 3 === 0)).toEqual([
    'Subject 1', 'Subject 2', 'Subject 3', 'Subject 4', 'Subject 5', 'Subject 6'
  ]);
  expect(later.axisHeaders.slice(0, 3)).toEqual([
    'Time (h)', 'Concentration (µg/mL)', 'Subject index'
  ]);
  expect(later.firstDataRows.every(row => typeof row[0] === 'number')).toBe(true);
});

test('Line 3D example retains its exact table and owner on archive reopen', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  const captureOwner = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const owner = Components.line.__testHooks.getSessionForTab(tab.id);
    const svg = document.querySelector('#linePlot svg[data-view-mode="3d"]');
    return { data: tab.payload.data, sourceAxes: tab.payload.sourceAxes,
      rotationBound: svg?.__plot3dRotationControl?.ownerSession === owner };
  });
  await openLine3dExample(page);
  await waitForComponentOwnerReady(page, 'line', { requireIdle: true, requirePublished: true, requireMountedRoot: true });
  const before = await captureLine3dTable(page);
  const ownerBefore = await captureOwner();
  expect(ownerBefore.rotationBound).toBe(true);
  expect(ownerBefore.sourceAxes).toBeTruthy();
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', useWorker: false });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page, 'line', { requireIdle: true, requirePublished: true, requireMountedRoot: true });
  expect(await captureLine3dTable(page)).toEqual(before);
  expect(await captureOwner()).toEqual(ownerBefore);
  await expect(page.locator('#linePlot svg[data-view-mode="3d"]')).toBeVisible();
  expect(issues.critical).toEqual([]);
});
