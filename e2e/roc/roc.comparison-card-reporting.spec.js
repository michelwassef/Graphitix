const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

// The paired-comparison card is the only place a two-curve ROC result is
// reported with its interval level and method. These contracts exercise the
// DeLong and resampling branches directly, so a card that throws before it
// publishes, or that mislabels the interval/method, fails here instead of only
// inside the advisor/tab-isolation flow.

async function openRocExample(page) {
  await openComponentFromWelcome(page, { type: 'roc', pageId: 'rocPage' }, { first: true });
  await page.waitForFunction(() => !!window.Components?.roc?.ready, null, { timeout: 35_000 });
  await clickExpectedExampleButton(page, 'rocLoadExample');
  await page.waitForFunction(() => {
    const payload = window.Components?.roc?.getPayload?.();
    return Array.isArray(payload?.data) && payload.data.length > 3;
  }, null, { timeout: 35_000 });
}

async function configureComparison(page, diffMethod, { iterations = null } = {}) {
  if(iterations != null){
    await page.evaluate(count => {
      const roc = window.Components?.roc;
      const tabId = window.Main?.session?.workspaceState?.activeTabId || null;
      const payload = roc?.getPayload?.();
      if(!roc?.loadFromPayload || !payload || payload.type !== 'roc' || !tabId){
        throw new Error('Unable to configure deterministic ROC resampling');
      }
      payload.stats = { ...(payload.stats || {}), resamplingIterations: count };
      roc.loadFromPayload(payload, {
        tabId,
        source: 'e2e-contract-fast-resampling',
        skipDraw: true,
        skipDataLoad: true
      });
    }, iterations);
  }
  await page.locator('#rocPage:not([hidden]) #rocDiffMethod').selectOption(diffMethod);
  const compareSelect = page.locator('#rocPage:not([hidden]) #rocCompareSelection');
  await expect(compareSelect.locator('option').nth(1)).toBeAttached({ timeout: 30_000 });
  await compareSelect.selectOption({ index: 1 });
  await page.locator('#rocPage:not([hidden]) #rocComputeStats').click();
  await page.waitForFunction(() => !!document.querySelector('#rocPage:not([hidden]) #rocStatsResults .roc-curve-comparison-card'), null, { timeout: 60_000 });
}

async function readComparisonCard(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#rocPage:not([hidden])');
    const card = root?.querySelector?.('#rocStatsResults .roc-curve-comparison-card') || null;
    const headers = Array.from(card?.querySelectorAll?.('thead th') || []).map(cell => String(cell.textContent || '').trim());
    const footnotes = Array.from(card?.querySelectorAll?.('.stats-table-footnote') || []).map(node => String(node.textContent || '').trim());
    return {
      present: !!card,
      caption: String(card?.querySelector?.('.stats-table-caption')?.textContent || '').trim(),
      headers,
      bodyText: String(card?.querySelector?.('tbody')?.textContent || '').trim(),
      footnotes,
      computeDisabled: !!root?.querySelector?.('#rocComputeStats')?.disabled,
      status: String(root?.querySelector?.('#rocStatsStatus')?.textContent || '').trim(),
      reportPresent: !!root?.querySelector?.('.stats-report-panel')
    };
  });
}

test('ROC comparison card publishes its interval level, method, and completes the draw', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openRocExample(page);

  await configureComparison(page, 'delong');
  const delong = await readComparisonCard(page);
  expect(delong.present).toBe(true);
  expect(delong.caption).toBe('Difference between two ROC AUCs');
  expect(delong.headers).toContain('95% CI');
  expect(delong.headers).toContain('ΔAUC');
  expect(delong.bodyText).toMatch(/DeLong/);
  expect(delong.footnotes.join(' ')).toContain('The paired DeLong comparison uses the same labeled observations for both curves.');
  // A throw inside the comparison card aborted the draw tail and left these stale.
  expect(delong.computeDisabled).toBe(false);
  expect(delong.status).not.toContain('Calculating statistics');
  expect(delong.reportPresent).toBe(true);

  await configureComparison(page, 'bootstrap', { iterations: 100 });
  const bootstrap = await readComparisonCard(page);
  expect(bootstrap.present).toBe(true);
  expect(bootstrap.headers).toContain('95% CI');
  expect(bootstrap.bodyText).toContain('paired bootstrap');
  expect(bootstrap.footnotes.join(' ')).toContain('paired bootstrap resampling used 100 iterations with seed');
  expect(bootstrap.footnotes.join(' ')).not.toContain('The paired DeLong comparison');
  expect(bootstrap.computeDisabled).toBe(false);
  expect(bootstrap.status).not.toContain('Calculating statistics');

  expect(issues.critical.filter(entry => entry.kind !== 'requestfailed')).toEqual([]);
});
