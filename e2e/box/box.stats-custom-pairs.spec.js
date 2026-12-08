const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const {waitForOwnerReady}=require('../../test-support/readiness');
const Zip=require('../../libs/jszip.min.js');

async function loadBoxExample(page) {
  await expect(page.locator('#boxLoadExample')).toBeVisible({ timeout: 20_000 });
  await page.locator('#boxLoadExample').click();
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    const context = state?.statsContext;
    return !!(context && Array.isArray(context.traces) && context.traces.length >= 3);
  }, null, { timeout: 20_000 });
  await expect(page.locator('#boxStatsScope')).toBeVisible({ timeout: 20_000 });
}

async function expectPairsImmediatelyFollowComparisonScope(page) {
  const rowOrder = await page.locator('#statsControls .box-stats-options__column--primary').evaluate(column => {
    const rows = Array.from(column.querySelectorAll('.box-stats-options__row'));
    const labelText = row => row.querySelector(':scope > label')?.textContent?.trim() || '';
    const scopeIndex = rows.findIndex(row => labelText(row) === 'Comparison scope');
    const pairsIndex = rows.findIndex(row => labelText(row) === 'Pairs');
    return { scopeIndex, pairsIndex };
  });
  expect(rowOrder.pairsIndex).toBe(rowOrder.scopeIndex + 1);
}

test('box custom pairs calculate on the first click after editing multiple pairs', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadBoxExample(page);

  await page.locator('#boxStatsScope').selectOption('custom');
  await expectPairsImmediatelyFollowComparisonScope(page);
  const pairInput = page
    .locator('#statsControls .box-stats-options__row')
    .filter({ has: page.locator('label').filter({ hasText: /^Pairs$/ }) })
    .locator('input[type="text"]');
  await expect(pairInput).toBeVisible();

  await pairInput.fill('1-2');
  const pairwiseProcedure = page.locator('#boxStatsPostHoc');
  await expect(pairwiseProcedure).toBeVisible();
  await expect(pairwiseProcedure).toBeDisabled();
  await expect(pairwiseProcedure.locator('option:checked')).toHaveText('None');
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxComputeStats')).toHaveText('Calculate statistics again', { timeout: 30_000 });

  await pairInput.fill('1-2,3-4');
  await expect(pairwiseProcedure.locator('option:checked')).toHaveText('Manual pairs');
  await expect(page.locator('#boxStatsCorrection')).toBeVisible();
  await expect(page.locator('#statsCorrectionNote')).toContainText('2 tests');
  await expect(page.locator('#boxComputeStats')).toHaveText('Recalculate statistics');

  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxComputeStats')).toHaveText('Calculate statistics again', { timeout: 30_000 });
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    return !!(
      state
      && state.statsPairsText === '1-2,3-4'
      && Array.isArray(state.statsCustomPairs)
      && state.statsCustomPairs.length === 2
      && Number(state.statsLastRunVersion) > 0
      && Number(state.statsLastRunVersion) === Number(state.statsContextVersion)
    );
  }, null, { timeout: 20_000 });

  expect(issues.critical).toEqual([]);
});

test('box custom pairs retain keyboard focus through recovery render-cache capture', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await loadBoxExample(page);

  await page.locator('#boxStatsScope').selectOption('custom');
  await expectPairsImmediatelyFollowComparisonScope(page);
  const pairInput = page
    .locator('#statsControls .box-stats-options__row')
    .filter({ has: page.locator('label').filter({ hasText: /^Pairs$/ }) })
    .locator('input[type="text"]');
  await expect(pairInput).toBeVisible();

  await pairInput.fill('1-2');
  await expect.poll(() => pairInput.evaluate(node => document.activeElement === node)).toBe(true);
  await waitForOwnerReady(page,{type:'box',requireMountedRoot:true,requirePublished:true,requireIdle:true});

  // Capture the actual recovery archive while the editor retains focus.
  const archive = await page.evaluate(async () => {
    const blob=await Main.sessionActions.buildWorkspaceArchiveBlob(Main.tabs.getSessionActionsContext(),{
      scope:'workspace',snapshotKind:'recovery',policyMode:'recovery',useWorker:true,
      reason:'box-custom-pairs-focus-regression'
    });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  expect(archive.length).toBeGreaterThan(0);
  const zip=await Zip.loadAsync(Buffer.from(archive));
  const payloads=await Promise.all(Object.keys(zip.files).filter(name=>name.endsWith('/payload.json'))
    .map(async name=>JSON.parse(await zip.file(name).async('string'))));
  const boxes=payloads.filter(payload=>payload.type==='box');
  expect(boxes).toHaveLength(1);
  expect(boxes[0].config.stats.pairsText).toBe('1-2');

  await expect.poll(() => pairInput.evaluate(node => document.activeElement === node)).toBe(true);
  await page.keyboard.type(',3-4');
  await expect(pairInput).toHaveValue('1-2,3-4');
  await expect(page.locator('#boxStatsPostHoc option:checked')).toHaveText('Manual pairs');
  await expect(page.locator('#boxStatsCorrection')).toBeVisible();
  await expect(page.locator('#statsCorrectionNote')).toContainText('2 tests');

  expect(issues.critical).toEqual([]);
});
