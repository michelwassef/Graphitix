const { test, expect } = require('@playwright/test');
const {
  openComponentFromWelcome,
  waitForDocumentOpenComplete
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { saveWorkspaceArchive, openWorkspaceArchive } = require('../helpers/archiveDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

test('Pie biomedical example calculates its two-cohort comparison', async ({ page }) => {
  await installLocalCdnOverrides(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if(message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'pie', pageId: 'piePage' }, { first: true, loadExample: true });

  const scopeRow = page.locator('#pieStatsControls .box-stats-options__row').filter({
    has: page.locator('label').filter({ hasText: /^Comparison scope$/ })
  });
  const scope = scopeRow.locator(':scope > select');
  await expect(scope).toHaveValue('all');
  const alphaInput = page.locator('#pieStatsInferenceControls [data-stats-inference-key="alpha"]');
  await expect(alphaInput).toBeVisible();
  await expect(alphaInput).toHaveValue('0.05');
  await page.locator('#pieComputeStats').click();

  const results = page.locator('#pieStatsResults');
  await expect(results).toContainText('Overall test summary');
  await expect(results).toContainText('40.1367');
  await expect(results).toContainText('Reporting and reproducibility');
  await expect(results.locator(':scope > .stats-significance-controls')).toHaveCount(0);
  await expect(results.locator('.stats-pvalue-format-inline')).toBeVisible();
  await expect(results.locator('.stats-pvalue-format-select')).toHaveValue('decimal');
  await expect(results.locator('.stats-results-main .stats-significance-badge').first()).toHaveText('*');

  const tabs = await page.evaluate(() => {
    const state = window.Main.session.workspaceState;
    return {
      pie: state.activeTabId,
      welcome: state.tabs.find(tab => tab.isWelcome)?.id || null
    };
  });
  if(tabs.welcome){
    await page.evaluate(id => window.Main.tabs.activateTab(id, { reason: 'e2e-pie-stats-away' }), tabs.welcome);
    await page.evaluate(id => window.Main.tabs.activateTab(id, { reason: 'e2e-pie-stats-return' }), tabs.pie);
    await expect(alphaInput).toBeVisible();
    await expect(alphaInput).toHaveValue('0.05');
    await expect(results.locator(':scope > .stats-significance-controls')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('Pie one-column data calculates against equal proportions', async ({ page }) => {
  await installLocalCdnOverrides(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if(message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'pie', pageId: 'piePage' }, { first: true });
  await page.evaluate(() => {
    const pie = window.Components.pie;
    const payload = pie.createEmptyPayload();
    payload.data = [
      ['Response', 'Observed'],
      ['Complete', 10],
      ['Partial', 20],
      ['None', 30]
    ];
    pie.loadFromPayload(payload);
  });

  await expect(page.locator('#pieExpectedColumn')).toHaveValue('equal-proportions');
  await page.locator('#pieComputeStats').click();

  const results = page.locator('#pieStatsResults');
  await expect(results).toContainText('Goodness-of-fit test');
  await expect(results).toContainText('equal expected proportions');
  await expect(results).toContainText('10.0000');
  await expect(results).toContainText('Reporting and reproducibility');
  expect(errors).toEqual([]);
});


test('Pie Calculate uses current included observations and clears failed results from owner state', async ({ page }, testInfo) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'pie', pageId: 'piePage' }, { first: true });
  await page.evaluate(async () => {
    const pie = window.Components.pie;
    const payload = pie.createEmptyPayload();
    payload.data = [['Category', 'Observed'], ['A', 10], ['B', 20], ['C', 30]];
    const tab = Main.session.getActiveTab();
    Main.session.assignTabPayload(tab, payload, { reason: 'pie-stats-live-fixture' });
    await pie.loadFromPayload(payload, { tabId: tab.id });
  });
  await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requirePublished: true, requireIdle: true });
  await expect(page.locator('#pieValueColumn')).toHaveValue('1');
  await expect(page.locator('#pieComputeStats')).toBeEnabled();

  // Deliberately do not wait for the graph's scheduled redraw after the edit.
  // The statistical calculation must read current HOT data, not the previous draw's model.
  const immediate = await page.evaluate(() => {
    const tabId = window.Main.session.getActiveTab().id;
    const hot = window.Components.pie.__testHooks.getSession(tabId).managers.hot;
    hot.setDataAtCell(1, 1, 50, 'edit');
    if (Number(hot.getDataAtCell(1, 1)) !== 50) throw new Error('Current observation edit was not admitted');
    const button = document.getElementById('pieComputeStats');
    if (button.disabled) throw new Error('Calculate became disabled immediately after the observation edit');
    button.click();
    const session = Components.pie.__testHooks.getSession(tabId);
    return { text: document.getElementById('pieStatsResults').textContent, lastRunSignature: session.state.stats.lastRunSignature, model: session.results.statsPanelModel.resultsModel };
  });
  await testInfo.attach('immediate-calculation',{body:JSON.stringify(immediate,null,2),contentType:'application/json'});
  try {
    await expect(page.locator('#pieStatsResults')).toContainText('14.0000');
  } finally {
    const settled = await page.evaluate(()=>{
      const owner=Components.pie.__testHooks.getSession(Main.session.getActiveTab().id);
      return {text:document.getElementById('pieStatsResults').textContent,lastRunSignature:owner.state.stats.lastRunSignature,model:owner.results.statsPanelModel.resultsModel};
    });
    await testInfo.attach('settled-calculation',{body:JSON.stringify(settled,null,2),contentType:'application/json'});
  }

  // A failed recalculation must not leave the old computed report in durable
  // session state, where it could reappear after switching tabs or reopening.
  await page.evaluate(() => {
    const tabId = window.Main.session.getActiveTab().id;
    const hot = window.Components.pie.__testHooks.getSession(tabId).managers.hot;
    hot.setDataAtCell([[1, 1, 0], [2, 1, 0], [3, 1, 0]], 'edit');
    if ([1, 2, 3].some(row => Number(hot.getDataAtCell(row, 1)) !== 0)) throw new Error('Zero observation edits were not admitted');
    document.getElementById('pieComputeStats').click();
  });
  await expect(page.locator('#pieStatsResults')).toContainText('Observed total must be greater than zero');
  const persisted = await page.evaluate(() => {
    const tabId = window.Main.session.getActiveTab().id;
    const session = window.Components.pie.__testHooks.getSession(tabId);
    return {
      lastRunSignature: session.state.stats.lastRunSignature,
      resultModel: session.results.statsPanelModel.resultsModel,
      reportModel: session.results.statsPanelModel.reportModel
    };
  });
  expect(persisted).toEqual({ lastRunSignature: null, resultModel: null, reportModel: null });
});

test('Pie retains requested conditions and rejects an unavailable reference', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type:'pie', pageId:'piePage' }, { first:true });
  const rows = [['Category','A','B','C'],['Yes',10,20,30],['No',30,20,10],['Other',10,10,10]];
  await page.evaluate(rows => {
    const pie = Components.pie;
    const payload = pie.createEmptyPayload();
    payload.data = rows;
    pie.loadFromPayload(payload);
  }, rows);
  const row = label => page.locator('#pieStatsControls .box-stats-options__row').filter({ has:page.getByText(label,{exact:true}) });
  await row('Comparison scope').locator('select').selectOption('reference');
  const reference = row('Reference condition').locator('select');
  await reference.selectOption('3');
  const selected = page.locator('#pieStatsControls input[id^=pieStatCol]:checked');
  const edit = values => page.evaluate(values => Components.pie.__testHooks.getSession(Main.session.workspaceState.activeTabId)
    .managers.hot.setDataAtCell(values.map((value,r) => [r,3,value]), 'edit'), values);
  await edit(['','','','']);
  await expect(selected).toHaveCount(2);
  await expect(reference).toHaveValue('');
  await page.locator('#pieComputeStats').click();
  await expect(page.locator('#pieStatsResults')).toContainText('Select an available reference');
  await edit(rows.map(row => row[3]));
  await expect(selected).toHaveCount(3);
  await expect(reference).toHaveValue('3');
  await row('Comparison scope').locator('select').selectOption('all');
  for(const col of [1,2,3]) await page.locator(`#pieStatCol${col}`).uncheck();
  await expect(selected).toHaveCount(0);
  await page.locator('#pieComputeStats').click();
  await expect(selected).toHaveCount(0);
});


test('Pie pairwise reports preserve full numerical p-values through formatting and archive reopen', async ({ page }, testInfo) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'pie', pageId: 'piePage' }, { first: true });
  await page.evaluate(() => {
    const pie = Components.pie;
    const payload = pie.createEmptyPayload();
    payload.data = [['Response', 'Baseline', 'Week 1', 'Week 4'],
      ['Positive', 30, 45, 60], ['Neutral', 40, 35, 20], ['Negative', 30, 20, 10]];
    pie.loadFromPayload(payload);
  });
  const select = label => page.locator('#pieStatsControls .box-stats-options__row')
    .filter({ has: page.getByText(label, { exact: true }) }).locator('select');
  await select('Comparison scope').selectOption('all');
  await select('Choose test').selectOption('g-test');
  await select('Multiplicity control').selectOption('holm');
  await page.locator('#pieComputeStats').click();
  await expect(page.locator('#pieComputeStats')).toHaveText('Calculate statistics again');

  const pairwiseValues = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const model = Components.pie.getPayload({ tabId: tab.id }).config.stats.resultsModel;
    const visit = node => {
      if (node?.type === 'stats-table' && node.model.options.fileName === 'pie-pairwise-comparisons') return node.model;
      for (const child of node?.children || []) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    };
    const table = visit(model);
    if (!table) throw new Error('Missing pairwise report');
    const keys = ['pValue', 'pAdjusted'].map(key => table.columns.findIndex(column => column.key === key));
    return table.cellMetaRows.map(row => keys.map(index => row[index].pValueRaw));
  });
  const expected = [[0.06830792155933801, 0.06830792155933801],
    [1.42099425329463e-6, 4.26298275988389e-6], [0.010230199732773972, 0.020460399465547945]];
  const before = await pairwiseValues();
  for (let i = 0; i < expected.length; i += 1) {
    for (let j = 0; j < expected[i].length; j += 1) {
      expect(before[i][j]).toBeCloseTo(expected[i][j], 13);
    }
  }
  await page.locator('#pieStatsResults .stats-pvalue-format-select').selectOption('scientific');
  expect(await pairwiseValues()).toEqual(before);
  const archive = testInfo.outputPath('pie-pairwise-precision.graph');
  await saveWorkspaceArchive(page, archive, { scope: 'workspace' });
  await openWorkspaceArchive(page, archive, { componentType: 'pie' });
  await waitForDocumentOpenComplete(page);
  await expect(page.locator('#pieComputeStats')).toHaveText('Calculate statistics again');
  expect(await pairwiseValues()).toEqual(before);
  await expect(page.locator('#pieStatsResults .stats-pvalue-format-select')).toHaveValue('scientific');
});
