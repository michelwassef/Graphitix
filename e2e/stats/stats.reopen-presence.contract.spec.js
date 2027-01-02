/**
 * Cross-component contract: a component's rendered stats panel must survive a real
 * .graph archive reopen (and, for the rebuild-from-state components, crash recovery).
 *
 * The render cache governs the reopen restore path. Components that snapshot their stats
 * DOM and replay it can silently drop content on the serialize -> deserialize boundary
 * (SVG is stripped, node refs orphan, listeners are lost). This spec measures the stats
 * region's rendered "richness" (svg count + table rows + vector primitives + text length)
 * before save and after reopen, and fails on any loss. PCA has its own deeper spec
 * (pca.stats-restore.spec.js); this contract owns the other stats components.
 *
 * jsdom cannot host this (no layout / getBoundingClientRect == 0), so it must run in a
 * real browser.
 */
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const {
  openComponentFromWelcome,
  clickExpectedExampleButton,
  waitForDocumentOpenComplete
} = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const {
  buildWorkspaceArchive,
  openWorkspaceArchive,
  saveWorkspaceArchive
} = require('../helpers/archiveDriver');
const {
  clearRecoverySnapshot,
  reloadAndAcceptRecovery,
  seedRecoveryArchive
} = require('../helpers/recoveryDriver');

// compute: id of a "Compute statistics" button to click after loading data (null = auto-computes on draw).
// containers: the stats-panel container ids that together hold the component's rendered statistics.
const CASES = [
  { key: 'box', pageId: 'boxPage', exampleButtonId: 'boxLoadExample', compute: 'boxComputeStats', recovery: true, containers: ['statsResults'], requiredStatsText: /p-value|ANOVA|t-test|Mann|comparison/i },
  { key: 'scatter', pageId: 'scatterPage', exampleButtonId: 'scatterLoadExample', compute: 'scatterComputeStats', containers: ['scatterStatsResults'], requiredStatsText: /correlation|regression|p-value|R²/i },
  { key: 'line', pageId: 'linePage', exampleButtonId: 'lineLoadExample', compute: 'lineComputeStats', containers: ['lineStatsResults'], requiredStatsText: /statistics|regression|forecast|p-value|slope/i },
  { key: 'pie', pageId: 'piePage', exampleButtonId: 'pieLoadExample', compute: 'pieComputeStats', containers: ['pieStatsResults'], requiredStatsText: /chi-square|g-test|proportion|p-value/i },
  { key: 'hist', pageId: 'histPage', exampleButtonId: 'histLoadExample', compute: null, containers: ['histStatsResults'], requiredStatsText: /mean|median|standard deviation|statistics/i },
  {
    key: 'roc',
    pageId: 'rocPage',
    exampleButtonId: 'rocLoadExample',
    compute: async page => {
      await page.evaluate(async () => {
        window.Components?.roc?.draw?.({ reason: 'e2e-stats-reopen-presence' });
        await window.Components?.roc?.awaitReadyForSnapshot?.({ reason: 'e2e-stats-reopen-presence-ready' });
      });
    },
    recovery: true,
    containers: ['rocStatsResults'],
    requiredStatsText: /ROC metrics|AUC|precision.?recall/i
  },
  { key: 'survival', pageId: 'survivalPage', exampleButtonId: 'survivalLoadExample', compute: null, containers: ['survivalStatsPValueFormat', 'survivalStatsSummary', 'survivalStatsLogRank', 'survivalStatsHazardRatios', 'survivalStatsCox'], requiredStatsText: /log-rank|hazard|Cox|survival/i },
  { key: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample', compute: null, containers: ['heatmapStatsContent'], requiredStatsText: /items analysed|results|correlation|method/i },
  { key: 'surface', pageId: 'surfacePage', exampleButtonId: 'surfaceLoadExample', compute: null, containers: ['surfaceStatsSummary'], requiredStatsText: /summary|mean|standard deviation|statistics/i }
];

function statsRichnessInPage(containerIds) {
  const normalizeStatsText = value => {
    const superscriptDigits = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
    return String(value || '')
      .replace(/([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*×\s*10([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+)/g, (_match, mantissa, exponent) => (
        `${mantissa}e${Array.from(exponent).map(char => superscriptDigits[char] || char).join('')}`
      ))
      .replace(/\s+/g, ' ')
      .trim();
  };
  let svgs = 0, rows = 0, vectors = 0, textLen = 0, exportControls = 0;
  const pValues = [];
  const containerTexts = [];
  for (const id of containerIds) {
    const el = document.getElementById(id);
    if (!el) { continue; }
    svgs += el.querySelectorAll('svg').length;
    rows += el.querySelectorAll('tr').length;
    vectors += el.querySelectorAll('path, rect, circle, line, polyline').length;
    const text = normalizeStatsText(el.textContent);
    textLen += text.length;
    containerTexts.push(text);
    // Read the numeric source, not rounded or thresholded display text.
    el.querySelectorAll('[data-stats-pvalue-raw]').forEach(node => {
      const raw = node.dataset.statsPvalueRaw;
      const value = raw == null || raw.trim() === '' ? NaN : Number(raw);
      if(Number.isFinite(value)){ pValues.push(value); }
    });
    exportControls += el.querySelectorAll('.stats-table-actions select.export-select').length;
  }
  return {
    svgs,
    rows,
    vectors,
    textLen,
    exportControls,
    pValues: Array.from(new Set(pValues)).sort((a, b) => a - b),
    textSignature: containerTexts.join('\n---stats-container---\n')
  };
}

async function captureRocStatsPersistenceState(page) {
  return page.evaluate(() => {
    const payload = window.Components?.roc?.getPayload?.() || {};
    const stats = payload.stats || {};
    return JSON.parse(JSON.stringify({
      graphType: payload.config?.graphType || null,
      analysisSpec: stats.reportModel?.analysisSpec || null,
      resultsText: String(stats.reportModel?.resultsText || '').toLowerCase().replace(/\s+/g, ' ').trim()
    }));
  });
}

function pValueFormatStateInPage(containerIds) {
  const state = window.Main?.session?.workspaceState;
  const active = state?.tabs?.find(tab => tab?.id === state.activeTabId) || null;
  let panel = null;
  let select = null;
  for (const id of containerIds) {
    const candidate = document.getElementById(id);
    const candidateSelect = candidate?.querySelector?.('.stats-pvalue-format-select') || null;
    if (candidateSelect) {
      panel = candidate;
      select = candidateSelect;
      break;
    }
  }
  return {
    available: !!select,
    selectValue: String(select?.value || '').trim(),
    reporting: panel
      ? window.Shared?.statsReporting?.getPValueFormatScientific?.({ target: panel, tabId: active?.id || null }) === true
      : false,
    payload: active?.payload?.meta?.statsReporting?.pValueScientific
  };
}

function survivalPValueFormatPlacementInPage() {
  const host = document.getElementById('survivalStatsPValueFormat');
  const logRank = document.getElementById('survivalStatsLogRank');
  const summary = document.getElementById('survivalStatsSummary');
  const beforeLogRank = !!host && !!logRank
    && !!(host.compareDocumentPosition(logRank) & Node.DOCUMENT_POSITION_FOLLOWING);
  return {
    hostVisible: !!host && !host.hidden,
    beforeLogRank,
    nestedControls: summary?.querySelectorAll?.('.stats-pvalue-format-select').length || 0,
    topLevelControls: host?.querySelectorAll?.('.stats-pvalue-format-select').length || 0
  };
}

async function enableScientificPValueFormat(page, containerIds) {
  const before = await page.evaluate(pValueFormatStateInPage, containerIds);
  if (!before.available) return before;
  if (!before.reporting) {
    await page.evaluate(ids => {
      for (const id of ids) {
        const select = document.getElementById(id)?.querySelector?.('.stats-pvalue-format-select');
        if (select) {
          select.value = 'scientific';
          select.dispatchEvent(new Event('change', { bubbles: true }));
          return;
        }
      }
    }, containerIds);
  }
  await expect.poll(() => page.evaluate(pValueFormatStateInPage, containerIds), { timeout: 25_000 })
    .toMatchObject({ available: true, selectValue: 'scientific', reporting: true, payload: true });
  return page.evaluate(pValueFormatStateInPage, containerIds);
}

async function buildAndCompute(page, c) {
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
  await openComponentFromWelcome(page, { type: c.key, pageId: c.pageId, exampleButtonId: c.exampleButtonId }, { first: true });
  await page.waitForFunction(t => !!window.Components?.[t]?.ready, c.key, { timeout: 30_000 });
  await clickExpectedExampleButton(page, c.exampleButtonId);
  await waitForComponentOwnerReady(page, { type: c.key, pageId: c.pageId }, { requireMountedRoot: true });
  if (typeof c.compute === 'function') {
    await c.compute(page);
  } else if (c.compute) {
    const computeButton = page.locator(`#${c.compute}:visible`).first();
    await expect(computeButton).toBeVisible({ timeout: 30_000 });
    await expect(computeButton).toBeEnabled({ timeout: 30_000 });
    await computeButton.click();
  }
  await expect
    .poll(async () => (await page.evaluate(statsRichnessInPage, c.containers)).textLen, { timeout: 30_000 })
    .toBeGreaterThan(0);
}

async function captureArchive(page, stem, outputPath) {
  await saveWorkspaceArchive(page, outputPath, {
    scope: 'workspace',
    snapshotKind: 'document-snapshot',
    compression: 'STORE',
    reason: 'e2e-stats-contract'
  });
  return outputPath;
}

async function activateComponentTab(page, key) {
  let handle;
  try {
    handle = await page.waitForFunction(t => {
      const tabs = window.Main?.session?.workspaceState?.tabs || [];
      const tab = tabs.find(item => item && !item.isWelcome && item.type === t);
      return tab?.id || false;
    }, key, { timeout: 60_000, polling: 'raf' });
  } catch (error) {
    const state = await page.evaluate(() => ({
      tabs: (window.Main?.session?.workspaceState?.tabs || []).map(tab => ({
        id: tab?.id || null,
        type: tab?.type || null,
        isWelcome: !!tab?.isWelcome,
        payloadType: tab?.payload?.type || null
      })),
      activeTabId: window.Main?.session?.workspaceState?.activeTabId || null,
      documentOperation: window.Main?.session?.workspaceState?.documentOperation || null,
      diagnostics: window.Main?.sessionActions?.getDocumentOpenDiagnostics?.() || null
    }));
    throw new Error(`Recovery component tab was not restored: ${JSON.stringify(state)}`, { cause: error });
  }
  const tabId = await handle.jsonValue();
  await page.evaluate(async id => {
    const result = window.Main?.tabs?.activateTab?.(id, { reason: 'e2e-stats-contract-activate' });
    if (result && typeof result.then === 'function') await result;
  }, tabId);
  await waitForComponentOwnerReady(page, { type: key, pageId: `${key}Page` }, {
    expectedTabId: tabId,
    requireMountedRoot: true
  });
}

function expectNoStatsLoss(before, after, label, requiredText) {
  expect(after.svgs, `${label}: stats SVG count dropped (${after.svgs} < ${before.svgs})`).toBeGreaterThanOrEqual(before.svgs);
  expect(after.rows, `${label}: stats table rows dropped (${after.rows} < ${before.rows})`).toBeGreaterThanOrEqual(before.rows);
  expect(after.vectors, `${label}: stats vector primitives dropped (${after.vectors} < ${before.vectors})`).toBeGreaterThanOrEqual(before.vectors);
  expect(after.textLen, `${label}: restored stats have no text`).toBeGreaterThan(0);
  if (requiredText) {
    expect(after.textSignature, `${label}: restored stats lost required semantic facts`).toMatch(requiredText);
  }
  expect(after.exportControls, `${label}: stats export controls dropped (${after.exportControls} < ${before.exportControls})`).toBeGreaterThanOrEqual(before.exportControls);
  const missing = before.pValues.filter(expected => !after.pValues.some(actual =>
    Math.abs(actual - expected) <= Math.max(Number.MIN_VALUE, Math.abs(expected) * 1e-5)
  ));
  expect(missing, `${label}: restored statistics lost numeric p-values`).toEqual([]);
}

// Exercise a restored native export select through the real CSV download route.
async function expectExportControlsLive(page, containers, label, expectedControlCount) {
  if (!expectedControlCount) { return; }
  const selector = containers
    .map(id => `#${id} .stats-table-actions select.export-select[aria-label="Download"]`)
    .join(', ');
  const downloadControl = page.locator(selector).first();
  expect(await downloadControl.count(), `${label}: restored Download select exists`).toBeGreaterThan(0);
  await expect(downloadControl, `${label}: restored Download select is visible`).toBeVisible();
  await expect(downloadControl.locator('option[value="csv"]'), `${label}: CSV remains available`).toHaveCount(1);
  const downloadEvent = page.waitForEvent('download', { timeout: 20_000 });
  await downloadControl.selectOption('csv');
  const download = await downloadEvent;
  expect(download.suggestedFilename(), `${label}: CSV download filename`).toMatch(/\.csv$/i);
  await expect(downloadControl, `${label}: export select resets after action`).toHaveValue('');
}

async function seedRecoverySnapshot(page) {
  await clearRecoverySnapshot(page);
  const archive = await buildWorkspaceArchive(page, {
    scope: 'workspace',
    snapshotKind: 'recovery',
    policyMode: 'recovery',
    reason: 'recovery-interval',
    useWorker: true
  });
  const metadata = await page.evaluate(() => {
    const workspaceState = window.Main?.session?.workspaceState || {};
    const graphTabs = (workspaceState.tabs || []).filter(tab => tab && !tab.isWelcome && tab.type);
    return {
      tabCount: graphTabs.length,
      fileName: workspaceState.sessionFileName || 'workspace.graph',
      filePath: workspaceState.sessionFilePath || '',
      fileScope: workspaceState.sessionFileScope || 'workspace'
    };
  });
  return seedRecoveryArchive(page, archive.base64, {
    reason: 'recovery-interval',
    dirty: true,
    hasData: true,
    ...metadata
  });
}

for (const c of CASES) {
  test(`${c.key} stats survive file reopen`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);

    await buildAndCompute(page, c);
    if (c.key === 'survival') {
      await expect.poll(() => page.evaluate(survivalPValueFormatPlacementInPage), { timeout: 20_000 })
        .toMatchObject({ hostVisible: true, beforeLogRank: true, nestedControls: 0, topLevelControls: 1 });
    }
    const pValueFormatBefore = await enableScientificPValueFormat(page, c.containers);
    const before = await page.evaluate(statsRichnessInPage, c.containers);
    const rocBefore = c.key === 'roc' ? await captureRocStatsPersistenceState(page) : null;
    const archivePath = await captureArchive(page, `contract-${c.key}-reopen`, testInfo.outputPath(`contract-${c.key}-reopen.graph`));

    await openWorkspaceArchive(page, archivePath, {
      componentType: c.key,
      timeout: 45_000
    });
    await waitForDocumentOpenComplete(page);
    await expect(page.locator(`#${c.pageId}:not([hidden])`)).toBeVisible({ timeout: 30_000 });
    await waitForComponentOwnerReady(page, { type: c.key, pageId: c.pageId }, { requireMountedRoot: true });
    await expect
      .poll(async () => (await page.evaluate(statsRichnessInPage, c.containers)).textLen, { timeout: 30_000 })
      .toBeGreaterThan(0);

    const after = await page.evaluate(statsRichnessInPage, c.containers);
    expectNoStatsLoss(before, after, `${c.key} reopen`, c.requiredStatsText);
    if (c.key === 'survival') {
      await expect.poll(() => page.evaluate(survivalPValueFormatPlacementInPage), { timeout: 20_000 })
        .toMatchObject({ hostVisible: true, beforeLogRank: true, nestedControls: 0, topLevelControls: 1 });
    }
    if (pValueFormatBefore.available) {
      await expect.poll(() => page.evaluate(pValueFormatStateInPage, c.containers), { timeout: 25_000 })
        .toMatchObject({ available: true, selectValue: 'scientific', reporting: true, payload: true });
    }
    if (c.key === 'roc') {
      expect(await captureRocStatsPersistenceState(page)).toStrictEqual(rocBefore);
    }
    await expectExportControlsLive(page, c.containers, `${c.key} reopen`, before.exportControls);
    expect(issues.critical.filter(e => e.kind !== 'requestfailed')).toEqual([]);
  });

  if (c.recovery) {
    test(`${c.key} stats survive crash recovery`, async ({ page }) => {
      test.setTimeout(180_000);
      const issues = registerIssueCollectors(page);
      await installLocalCdnOverrides(page);

      await buildAndCompute(page, c);
      const before = await page.evaluate(statsRichnessInPage, c.containers);
      const rocBefore = c.key === 'roc' ? await captureRocStatsPersistenceState(page) : null;
      await seedRecoverySnapshot(page);

      const recoveryDialogAccepted = await reloadAndAcceptRecovery(page, { timeout: 30_000 });
      expect(recoveryDialogAccepted, 'crash recovery should offer the seeded dirty snapshot').toBe(true);
      await activateComponentTab(page, c.key);
      await expect(page.locator(`#${c.pageId}:not([hidden])`)).toBeVisible({ timeout: 30_000 });
      await expect
        .poll(async () => (await page.evaluate(statsRichnessInPage, c.containers)).textLen, { timeout: 30_000 })
        .toBeGreaterThan(0);

      const after = await page.evaluate(statsRichnessInPage, c.containers);
      expectNoStatsLoss(before, after, `${c.key} recovery`, c.requiredStatsText);
      if (c.key === 'roc') {
        expect(await captureRocStatsPersistenceState(page)).toStrictEqual(rocBefore);
      }
      await expectExportControlsLive(page, c.containers, `${c.key} recovery`, before.exportControls);
      expect(issues.critical.filter(e => e.kind !== 'requestfailed')).toEqual([]);
    });
  }
}


test('Survival descriptive single-cohort summary survives reopen without optional inference', async ({ page }, testInfo) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' }, { first: true });
  const input = await page.evaluate(() => {
    const survival = Components.survival;
    const payload = survival.createEmptyPayload();
    payload.data = [['Cohort', 2, 1], ['Cohort', 3, 0], ['Cohort', 4, 1], ['Cohort', 5, 0],
      ['Cohort', 7, 1], ['Cohort', 9, 0], ['Cohort', 10, 1], ['Cohort', 12, 0]];
    const tab = Main.session.getActiveTab();
    Main.session.commitTabPayload(tab, payload, { reason: 'single-cohort-input', origin: 'lifecycle' });
    survival.loadFromPayload(payload, { tab, tabId: tab.id });
    return payload.data;
  });
  await waitForComponentOwnerReady(page, { type: 'survival', pageId: 'survivalPage' }, { requireMountedRoot: true });
  const summary = page.locator('#survivalStatsSummary');
  await expect(summary).toContainText('Group Summary');
  const row = summary.locator('tbody tr').first();
  const before = await row.locator('th, td').allTextContents();
  expect(before.slice(0, 5)).toEqual(['Cohort', '8', '4', '4', '10']);
  const inferentialResults = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    return Components.survival.getPayload({ tabId: tab.id }).stats || null;
  });
  expect(await page.evaluate(() => Main.session.getActiveTab().payload.data)).toEqual(input);
  expect(await inferentialResults()).toBeNull();
  const archivePath = await captureArchive(page, 'single-cohort-survival', testInfo.outputPath('single-cohort-survival.graph'));
  await openWorkspaceArchive(page, archivePath, { componentType: 'survival' });
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page, { type: 'survival', pageId: 'survivalPage' }, { requireMountedRoot: true });
  await expect(summary).toContainText('Group Summary');
  expect(await row.locator('th, td').allTextContents()).toEqual(before);
  expect(await page.evaluate(() => Main.session.getActiveTab().payload.data)).toEqual(input);
  expect(await inferentialResults()).toBeNull();
});
