const { test, expect } = require('@playwright/test');
const { clickExampleButton } = require('../helpers/uiDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

async function loadScatterExample(page) {
  await clickExampleButton(page, 'scatter');
  await page.waitForFunction(() => {
    const hot = window.Components?.scatter?.__getActiveHot?.();
    const data = hot?.getData?.() || [];
    return Array.isArray(data) && data.length > 2;
  }, null, { timeout: 20_000 });
}

async function computeScatterStatsWithTrendline(page) {
  // The trend line checkbox is disabled until statistics are calculated (matches line.js),
  // so compute stats first, then enable the trend line.
  await expect(page.locator('#scatterComputeStats')).toBeEnabled({ timeout: 20_000 });
  await page.locator('#scatterComputeStats').click();
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.', { timeout: 35_000 });
  await expect(page.locator('#scatterShowLine')).toBeEnabled({ timeout: 20_000 });
  if (!(await page.locator('#scatterShowLine').isChecked())) {
    const menu = page.locator('#scatterRegressionOverlayMenu');
    const trigger = page.locator('#scatterRegressionOverlayButton');
    if (!(await menu.isVisible())) await trigger.click();
    await expect(menu).toBeVisible();
    await page.locator('#scatterShowLine').check();
    if (await menu.isVisible()) await trigger.click();
  }
}

async function getScatterDataRowCount(page) {
  return page.evaluate(() => {
    const hot = window.Components?.scatter?.__getActiveHot?.();
    const data = hot?.getData?.() || [];
    if (!Array.isArray(data) || !data.length) return 0;
    const startRow = 1;
    let count = 0;
    for (let r = startRow; r < data.length; r += 1) {
      const row = Array.isArray(data[r]) ? data[r] : [];
      const hasValue = row.some(cell => {
        if (cell == null || cell === '') return false;
        const num = Number(cell);
        return Number.isFinite(num) || String(cell).trim().length > 0;
      });
      if (hasValue) count += 1;
    }
    return count;
  });
}

async function waitForActiveScatterPayload(page) {
  await page.waitForFunction(() => {
    const state = window.Main?.session?.workspaceState;
    const active = state?.tabs?.find(tab => tab?.id === state?.activeTabId) || null;
    return active?.type === 'scatter'
      && active.payload
      && Array.isArray(active.payload.data)
      && active.payload.data.length > 1;
  }, null, { timeout: 20_000 });
}

test('scatter duplicate reuse keeps data, trendline state, and stats-ready state', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });

  await loadScatterExample(page);
  await computeScatterStatsWithTrendline(page);
  const sourceRows = await getScatterDataRowCount(page);
  expect(sourceRows).toBeGreaterThan(0);
  await waitForActiveScatterPayload(page);

  await page.evaluate(async () => {
    const tabs = window.Main?.tabs;
    const maybeAdd = tabs?.handleAddTabClick?.();
    if (maybeAdd && typeof maybeAdd.then === 'function') await maybeAdd;
    const maybeSelect = tabs?.handleGraphSelection?.('scatter', { reason: 'e2e-scatter-duplicate-reuse' });
    if (maybeSelect && typeof maybeSelect.then === 'function') await maybeSelect;
  });
  await expect(page.locator('#duplicatePrompt:not([hidden])')).toBeVisible({ timeout: 20_000 });
  await page.locator('#duplicateReuse').click();
  await page.waitForSelector('#scatterPage:not([hidden])', { timeout: 20_000 });

  await expect(page.locator('#scatterShowLine')).toBeChecked({ timeout: 20_000 });
  const duplicatedRows = await getScatterDataRowCount(page);
  expect(duplicatedRows).toBeGreaterThan(0);
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.', { timeout: 20_000 });

  expect(issues.critical).toEqual([]);
});


test('constrained 5PL preserves estimated parameter count and residual df across archive reopen', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await page.evaluate(() => {
    const rows = [['Label','X','Y']];
    for(let i=0;i<27;i++){
      const x=-3+i*0.25;
      rows.push(['P'+i,x,2+8/Math.pow(1+Math.pow(10,(0.2-x)*1.3),1.4)+0.02*Math.sin(i)]);
    }
    window.Components.scatter.__ensureHotForActiveTab().loadData(rows);
  });
  await page.locator('#scatterRegressionMode').selectOption('doseResponse5pl');
  await page.locator('#scatterParameterConstraintsJson').evaluate(node => {
    for(let parent=node.parentElement;parent;parent=parent.parentElement){
      if(parent.tagName==='DETAILS') parent.open=true;
    }
  });
  await page.locator('#scatterRegressionMode').selectOption('doseResponse4pl');
  // Fixed parameters are now supported by 4PL; arbitrary bounds remain invalid.
  const readAccepted=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    return {regression:tab.payload.config.regression,stats:tab.payload.config.stats,
      revision:tab.userRevision,views:tab.payload.dataViews};
  });
  const accepted=await readAccepted();
  await page.locator('#scatterParameterConstraintsJson').fill(JSON.stringify({Bottom:{min:0,max:1}}));
  await page.locator('#scatterParameterConstraintsJson').dispatchEvent('change');
  await expect(page.locator('#scatterFitSpecStatus')).toContainText('4PL supports explicit fixed parameter values only');
  expect(await readAccepted()).toEqual(accepted);
  await page.locator('#scatterComputeStats').click();
  await expect(page.locator('#scatterStatsStatus')).not.toContainText('Statistics up to date.');
  expect(await page.evaluate(() => window.Components.scatter.getPayload().config.stats.precomputedStats?.regression || null)).toBeNull();
  await page.locator('#scatterRegressionMode').selectOption('doseResponse5pl');
  await page.locator('#scatterParameterConstraintsJson').fill(JSON.stringify({LogLocation:{value:0.2,fixed:true}}));
  await expect(page.locator('#scatterComputeStats')).toBeEnabled();
  await page.locator('#scatterComputeStats').click();
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.', { timeout: 35_000 });
  const readModel = () => page.evaluate(() => {
    const model = window.Components.scatter.getPayload().config.stats.precomputedStats?.regression;
    return model && {k:model.metrics.parameterCount,n:model.metrics.sampleSize,df:model.metrics.residualDf,
      intervalDf:model.intervals.degreesOfFreedom, coefficients:model.coefficients,
      aic:model.metrics.aic,aicc:model.metrics.aicc,bic:model.metrics.bic};
  });
  const first = await readModel();
  expect(first).toMatchObject({k:4,n:27,df:23,intervalDf:23});
  expect(first.coefficients).toHaveLength(5);
  for(const key of ['aic','aicc','bic']) expect(Number.isFinite(first[key])).toBe(true);
  const archive = await buildWorkspaceArchive(page);
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64,'base64'), {componentType:'scatter'});
  await expect(page.locator('#scatterStatsStatus')).toContainText('Statistics up to date.', {timeout:45_000});
  expect(await readModel()).toEqual(first);
});
