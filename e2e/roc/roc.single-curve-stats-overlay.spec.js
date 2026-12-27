const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { saveWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForOwnerReady } = require('../../test-support/readiness');

function referenceRows() {
  return [
    ...Array.from({ length: 17 }, (_, index) => [1, 20 - index]),
    [0, 3],
    [1, 2],
    [1, 1],
    [1, -1.739706],
    [0, -2],
    [1, -3],
    ...Array.from({ length: 9 }, (_, index) => [0, -4 - index])
  ];
}

async function loadRocData(page, data) {
  const pastedData = data.map(row => row.map(value => String(value ?? '')));
  const origin = new URL(page.url()).origin;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.evaluate(text => navigator.clipboard.writeText(text),
    pastedData.map(row => row.join('\t')).join('\n'));
  const firstCell = page.locator('#rocHot .hot-pinned-row-scroll-region .ag-cell[col-id="c0"]');
  await firstCell.click();
  await page.keyboard.press('Control+V');
  const tabId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
  await waitForOwnerReady(page, { type: 'roc', expectedTabId: tabId, requireIdle: true, requirePublished: true });
  await expect.poll(() => page.evaluate(({ rows, width }) => {
    const data = window.Main.session.workspaceState.tabs.find(tab => tab.id === window.Main.session.workspaceState.activeTabId).payload.data;
    return data.slice(0, rows).map(row => row.slice(0, width));
  }, { rows: pastedData.length, width: pastedData[0].length })).toEqual(pastedData);
}

test('single ROC curve uses stats overlay and multiple curves keep comparison overlay', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
  await openComponentFromWelcome(page, { type: 'roc', pageId: 'rocPage' }, { first: true });

  const rows = referenceRows();
  await loadRocData(page, [['Label', 'Assay A'], ...rows]);

  const root = page.locator('#rocPage:not([hidden])');
  await expect(root.locator('#rocStatsResults .roc-curve-comparison-card')).toHaveCount(0);
  await expect(root.locator('#rocShowComparisonOnPlotLabel')).toHaveText('Stats on plot');
  await expect(root.locator('[data-graph-selection-fieldset="1"] #rocShowComparisonOnPlot')).toBeVisible();
  await expect(root.locator('fieldset:not([data-graph-selection-fieldset="1"]) #rocShowComparisonOnPlot')).toHaveCount(0);
  await root.locator('#rocShowComparisonOnPlot').check();
  await expect(root.locator('#rocSvg .roc-plot-stats')).not.toContainText(/p\s*[<=>≤≥]/);
  await root.locator('#rocSinglePMethod').selectOption('auto');
  await expect(root.locator('#rocComputeStats')).toBeEnabled();
  await root.locator('#rocComputeStats').click();
  await expect(root.locator('#rocSvg .roc-plot-stats')).toContainText('AUC = 0.978; p < 0.001', { timeout: 30_000 });

  const savedPayload = await page.evaluate(() => window.Components?.roc?.getPayload?.() || null);
  expect(savedPayload?.stats?.singleCurveInference?.curves?.[0]?.aucUncertainty?.pValue).toBeGreaterThan(0);
  await page.evaluate(async payload => {
    const workspace = window.Main?.session?.workspaceState || {};
    const tabId = workspace.activeTabId || null;
    const component = window.Components?.roc;
    const owner = component?.__testHooks?.getSession?.(tabId) || null;
    if (!component || !owner || !tabId) throw new Error('Active ROC owner is unavailable');
    owner.cache.analysisModel = null;
    component.loadFromPayload(payload, { tabId, skipDraw: true, source: 'single-curve-inference-round-trip' });
    await component.draw({ tabId, reason: 'single-curve-inference-round-trip-redraw', force: true });
  }, savedPayload);
  await expect(root.locator('#rocSvg .roc-plot-stats')).toContainText('AUC = 0.978; p < 0.001', { timeout: 30_000 });

  const twoCurveData = [
    ['Label', 'Assay A', 'Assay B'],
    ...rows.map(([label, score], index) => [label, score, score + ((index % 3) - 1) * 0.2])
  ];
  await loadRocData(page, twoCurveData);

  await expect(root.locator('#rocShowComparisonOnPlotLabel')).toHaveText('Stats on plot');
  await root.locator('#rocSinglePMethod').selectOption('off');
  await expect(root.locator('#rocCompareSelection')).toHaveValue('');
  await expect(root.locator('#rocComputeStats')).toBeDisabled();
  await root.locator('#rocCompareSelection').selectOption({ index: 1 });
  await expect(root.locator('#rocComputeStats')).toBeEnabled();
  await root.locator('#rocComputeStats').click();
  await expect(root.locator('#rocSvg .roc-plot-stats')).toContainText(/ΔAUC|95% CI|p\s*[<=>≤≥]/, { timeout: 30_000 });
  await expect(root.locator('#rocStatsResults .roc-curve-comparison-card')).toContainText(/ΔAUC/);
  await expect(root.locator('#rocStatsResults .roc-curve-comparison-card')).toContainText(/p-value/i);

  expect(issues.critical.filter(entry => entry.kind !== 'requestfailed')).toEqual([]);
});

test('complete separation warning survives tab switches, legacy report invalidation and archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'roc', pageId: 'rocPage' }, { first: true });
  const root = page.locator('#rocPage:not([hidden])');
  const warning = root.locator('.roc-auc-ci-warning');
  const separated = [['Label', 'Separated'], [0, -4], [0, -3], [1, 2], [1, 3]];
  await loadRocData(page, separated);
  await root.locator('#rocScoreDirection').selectOption('lower');
  await root.locator('#rocPositiveClass').selectOption({ label: '0' });
  await expect(warning).toContainText('zero estimated variance', { timeout: 30_000 });
  await expect(root.locator('.roc-auc-direction-warning')).toHaveCount(0);
  await root.locator('#rocSinglePMethod').selectOption('auto');
  await root.locator('#rocComputeStats').click();
  await expect.poll(() => page.evaluate(() =>
    window.Components.roc.getPayload().stats?.singleCurveInference?.curves?.[0]?.aucUncertainty?.pValue
  ), { timeout: 30_000 }).toBeGreaterThan(0);

  const saved = await page.evaluate(() => {
    const roc = window.Components.roc;
    const tabId = window.Main.session.workspaceState.activeTabId;
    const payload = roc.getPayload();
    const cache = roc.captureRenderCache({ tabId });
    const legacyCache = JSON.parse(JSON.stringify(cache));
    delete legacyCache.__graphitixRenderCache.rocReportVersion;
    return {
      tabId, payload,
      currentCacheAccepted: roc.canRestoreRenderCache(cache, { tabId }),
      legacyCacheAccepted: roc.canRestoreRenderCache(legacyCache, { tabId })
    };
  });
  expect(saved.currentCacheAccepted).toBe(true);
  expect(saved.legacyCacheAccepted).toBe(false);
  expect(saved.payload.data.slice(0, separated.length).map(row => row.slice(0, 2)))
    .toEqual(separated.map(row => row.map(value => String(value ?? ''))));
  const originalInference = saved.payload.stats.singleCurveInference;
  const legacy = JSON.parse(JSON.stringify(saved.payload));
  for (const key of ['analysisSignature', 'statsPanelSignature']) {
    const signature = JSON.parse(legacy.stats[key]);
    delete signature.rocReportVersion;
    legacy.stats[key] = JSON.stringify(signature);
  }
  legacy.stats.resultsModel.children = legacy.stats.resultsModel.children.filter(node =>
    !String(node.className || '').includes('roc-auc-ci-warning')
  );
  await page.evaluate(async ({ payload, tabId }) => {
    const roc = window.Components.roc;
    roc.__testHooks.getSession(tabId).cache.analysisModel = null;
    roc.loadFromPayload(payload, { tabId, skipDraw: true, source: 'legacy-roc-report' });
    await roc.draw({ tabId, force: true, reason: 'legacy-roc-report-redraw' });
  }, { payload: legacy, tabId: saved.tabId });
  await expect(warning).toContainText('zero estimated variance', { timeout: 30_000 });
  expect(await page.evaluate(() => window.Components.roc.getPayload().stats.singleCurveInference)).toEqual(originalInference);

  await openComponentFromWelcome(page, { type: 'roc', pageId: 'rocPage' });
  await loadRocData(page, [['Label', 'Overlapping'], ...referenceRows()]);
  await expect(root.locator('#rocStatsResults')).toContainText('Overlapping', { timeout: 30_000 });
  await expect(warning).toHaveCount(0);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${saved.tabId}"]`).first().click({ force: true });
  await expect(warning).toContainText('zero estimated variance', { timeout: 30_000 });
  const archivePath = testInfo.outputPath('roc-separation.graph');
  await saveWorkspaceArchive(page, archivePath, {
    scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE',
    reason: 'roc-separation-warning-round-trip'
  });
  await openWorkspaceArchive(page, archivePath, { componentType: 'roc' });
  await waitForDocumentOpenComplete(page);
  await expect(warning).toContainText('zero estimated variance', { timeout: 30_000 });
  await expect(warning).toHaveAttribute('role', 'alert');
  expect(await page.evaluate(() => window.Components.roc.getPayload().stats.singleCurveInference)).toEqual(originalInference);
  const card = root.locator('.stats-table-card').filter({ hasText: 'ROC discrimination' });
  await expect(card.locator('tbody')).toContainText('Unavailable (complete separation; uncertainty remains)');
  for (const format of ['CSV', 'JSON']) {
    await card.getByRole('button', { name: 'Download', exact: true }).click();
    const downloadEvent = page.waitForEvent('download');
    await card.getByRole('menuitem', { name: format, exact: true }).click();
    const download = await downloadEvent;
    const exported = await fs.readFile(await download.path(), 'utf8');
    expect(exported).toContain('Unavailable (complete separation; uncertainty remains)');
    if(format === 'JSON'){
      expect(JSON.parse(exported).footnotes.join(' ')).toContain('zero estimated variance');
    }
  }
});


test('ordinary ROC estimator and confidence profile are editable, owner-local and survive an archive roundtrip', async ({page},testInfo) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'roc',pageId:'rocPage'},{first:true});
  const root=page.locator('#rocPage:not([hidden])');
  const data=[['Label','Assay A'],...referenceRows()];
  await loadRocData(page,data);
  const id=await page.evaluate(()=>Main.session.workspaceState.activeTabId);
  await root.locator('#rocAucVarianceMethod').selectOption('hanley-mcneil-empirical');
  await root.locator('#rocAucCiMethod').selectOption('normal');
  await root.locator('#rocRateCiMethod').selectOption('clopper-pearson');
  await root.locator('#rocConfidenceLevel').fill('90');
  await root.locator('#rocConfidenceLevel').press('Tab');
  await root.locator('#rocSinglePMethod').selectOption('normal-null');
  await root.locator('#rocComputeStats').click();
  const snapshot=()=>page.evaluate(()=>{
    const id=Main.session.workspaceState.activeTabId;
    const owner=Components.roc.__testHooks.getSession(id);
    const estimates=Components.roc.__testHooks.currentCurveEstimates(owner);
    const stat=estimates?.curves?.[0];
    const liveStat=owner.cache.analysisModel?.stats?.[0];
    return {estimates,liveAucCiLow:liveStat?.aucCiLow ?? null,settings:owner.state.intervalSettings,payload:Components.roc.getPayload().stats.intervalSettings,
      pMethod:owner.state.singleRocPMethod,savedPMethod:Components.roc.getPayload().stats.singleRocPMethod,
      stat:stat?{ciLevel:stat.ciLevel,aucCiLow:stat.aucCiLow,aucCiHigh:stat.aucCiHigh,aucSe:stat.aucSe,aucVarianceMethod:stat.aucVarianceMethod,aucCiMethod:stat.aucCiMethod,rateCiMethod:stat.rateCiMethod,pVal:stat.pVal,pRequestedMethod:stat.pRequestedMethod}:null};
  });
  await expect.poll(async()=> (await snapshot()).stat?.pVal,{timeout:30000}).toBeGreaterThan(0);
  const original=await snapshot();
  await root.locator('#rocRateCiMethod').selectOption('wilson-brown');
  await expect(root.locator('#rocComputeStats')).toHaveText('Recalculate statistics');
  await expect.poll(async()=> (await snapshot()).stat?.rateCiMethod).toBe('wilson-brown');
  expect((await snapshot()).stat.pVal).toBeNull();
  expect(await page.evaluate(()=>Shared.componentLifecycle.statsCalculation.read('roc',Main.session.getActiveTab()).confirmationRequired)).toBe(true);
  await root.locator('#rocComputeStats').click();
  await expect(root.locator('#rocComputeStats')).toHaveText('Calculate statistics again');
  await expect.poll(async()=> (await snapshot()).stat?.pVal).toBe(original.stat.pVal);
  const before=await snapshot();
  expect(before.settings).toEqual({confidenceLevel:0.9,aucCiMethod:'normal',aucVarianceMethod:'hanley-mcneil-empirical',rateCiMethod:'wilson-brown'});
  expect(before.stat.rateCiMethod).toBe('wilson-brown');
  expect(before.estimates.curves[0].cutoff.rows).not.toEqual(original.estimates.curves[0].cutoff.rows);
  expect(before.payload).toEqual(before.settings);
  expect(before.pMethod).toBe('normal-null');
  expect(before.savedPMethod).toBe(before.pMethod);
  expect(before.stat.aucVarianceMethod).toBe('hanley-mcneil-empirical');
  expect(before.stat.pRequestedMethod).toBe('normal-null');
  expect(before.stat.aucSe).toBeCloseTo(0.021295504546257227,14);
  expect(before.stat.pVal).toBeCloseTo(1.1641503497055381e-5,13);
  expect(before.stat.aucCiLow).toBeCloseTo(0.9433269904643057,12);
  expect(before.stat.aucCiHigh).toBe(1);
  expect(before.liveAucCiLow).toBe(before.stat.aucCiLow);
  expect(before.estimates.signature).toBeTruthy();
  expect(before.estimates.version).toBe(2);
  const cutoff=before.estimates.curves[0].cutoff;
  expect(cutoff.rows.length).toBeGreaterThan(1);
  expect(cutoff.rows[cutoff.selectedIndex].sensitivity).toBe(20/21);
  expect(cutoff.rows[cutoff.selectedIndex].specificity).toBe(10/11);
  expect(cutoff.rows[0].lrPositive).toBe('Infinity');
  const discrimination=root.locator('#rocStatsResults .stats-table-card').filter({hasText:'ROC discrimination'}).locator('tbody');
  await expect(discrimination).toContainText('normal AUC null, no tie or continuity correction');
  await expect(discrimination).not.toContainText('Asymptotic, tie corrected');
  await expect(root.locator('#rocStatsResults')).toContainText('AUC 90% CI');
  await expect(root.locator('#rocStatsResults')).not.toContainText('AUC 95% CI');
  await openComponentFromWelcome(page,{type:'roc',pageId:'rocPage'});
  await loadRocData(page,data);
  await expect(root.locator('#rocConfidenceLevel')).toHaveValue('');
  await expect(root.locator('#rocAucVarianceMethod')).toHaveValue('delong');
  await expect(root.locator('#rocSinglePMethod')).not.toHaveValue('normal-null');
  await expect(root.locator('#rocAucCiMethod')).toHaveValue('logit');
  await expect(root.locator('#rocRateCiMethod')).toHaveValue('wilson');
  await expect(root.locator('#rocStatsResults')).toContainText('AUC 95% CI');
  await page.locator('#workspaceTabsList .workspace-tab[data-tab-id="'+id+'"]').first().click({force:true});
  await expect(root.locator('#rocConfidenceLevel')).toHaveValue('90');
  await expect(root.locator('#rocAucVarianceMethod')).toHaveValue('hanley-mcneil-empirical');
  await expect(root.locator('#rocSinglePMethod')).toHaveValue('normal-null');
  await expect(root.locator('#rocAucCiMethod')).toHaveValue('normal');
  await expect(root.locator('#rocRateCiMethod')).toHaveValue('wilson-brown');
  await expect(root.locator('#rocStatsResults')).toContainText('AUC 90% CI');
  const archive=testInfo.outputPath('roc-confidence.graph');
  await saveWorkspaceArchive(page,archive,{scope:'workspace',snapshotKind:'document-snapshot',compression:'STORE',reason:'roc-interval-settings'});
  await openWorkspaceArchive(page,archive,{componentType:'roc'});
  await waitForDocumentOpenComplete(page);
  await expect(root.locator('#rocConfidenceLevel')).toHaveValue('90');
  await expect(root.locator('#rocAucVarianceMethod')).toHaveValue('hanley-mcneil-empirical');
  await expect(root.locator('#rocSinglePMethod')).toHaveValue('normal-null');
  await expect(root.locator('#rocAucCiMethod')).toHaveValue('normal');
  await expect(root.locator('#rocRateCiMethod')).toHaveValue('wilson-brown');
  await expect(root.locator('#rocStatsResults')).toContainText('AUC 90% CI');
  await expect(discrimination).toContainText('normal AUC null, no tie or continuity correction');
  await expect.poll(()=>page.evaluate(()=>Components.roc.getPayload().stats.singleCurveInference?.curves?.[0]?.aucUncertainty?.pValue)).toBe(before.stat.pVal);
  await expect.poll(async()=> (await snapshot()).estimates).toEqual(before.estimates);
  expect((await snapshot()).stat).toEqual(before.stat);
});
