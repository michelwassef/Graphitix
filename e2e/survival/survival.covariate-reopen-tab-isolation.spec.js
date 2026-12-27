const { test, expect } = require('@playwright/test');
const { openWorkspaceArchive, saveWorkspaceArchive } = require('../helpers/archiveDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

function survivalPayload({ label, data, covariateSettings, xLabel }) {
  return {
    type: 'survival',
    data,
    exclusions: [],
    filters: null,
    config: {
      showCI: true,
      showCensor: true,
      showHazardRatios: true,
      fitCoxModel: true,
      showGrid: true,
      showFrame: true,
      showLegend: true,
      xLabel,
      yLabel: `Survival ${label}`,
      title: `Survival ${label}`,
      covariateSettings,
      statsPanels: {}
    },
    stats: null
  };
}

const FIRST_PAYLOAD = survivalPayload({
  label: 'Covariate A',
  xLabel: 'Time with age and marker',
  covariateSettings: {
    4: { enabled: true, type: 'baseline' },
    5: { enabled: true, type: 'baseline' }
  },
  data: [
    ['Control', 2, 1, '', 50, 0.8],
    ['Control', 4, 0, '', 58, 1.0],
    ['Control', 6, 1, '', 62, 1.2],
    ['Control', 8, 1, '', 65, 1.4],
    ['Treatment', 3, 1, '', 48, 0.5],
    ['Treatment', 5, 0, '', 54, 0.7],
    ['Treatment', 7, 1, '', 60, 0.9],
    ['Treatment', 10, 1, '', 67, 1.1]
  ]
});

const SECOND_PAYLOAD = survivalPayload({
  label: 'Covariate B',
  xLabel: 'Time with dose only',
  covariateSettings: {
    4: { enabled: true, type: 'baseline' }
  },
  data: [
    ['Low', 1, 1, '', 2],
    ['Low', 3, 0, '', 4],
    ['Low', 5, 1, '', 6],
    ['Low', 9, 1, '', 8],
    ['High', 2, 1, '', 3],
    ['High', 6, 0, '', 5],
    ['High', 8, 1, '', 7],
    ['High', 12, 1, '', 9]
  ]
});

async function currentTabId(page) {
  return page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
}

async function activateTab(page, tabId) {
  const tab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).first();
  await expect(tab).toBeVisible({ timeout: 20_000 });
  await tab.click({ force: true });
  await page.waitForSelector('#survivalPage:not([hidden])', { timeout: 20_000 });
}

async function ensureSurvivalReady(page) {
  await page.evaluate(async () => {
    if (typeof window.Main?.components?.ensureComponent === 'function') {
      await window.Main.components.ensureComponent('survival', { reason: 'e2e-survival-direct-payload' });
    }
  });
  await page.waitForFunction(() =>
    typeof window.Components?.survival?.loadFromPayload === 'function'
      && typeof window.Components?.survival?.draw === 'function',
    null,
    { timeout: 45_000 }
  );
}

async function loadSurvivalPayload(page, payload) {
  await ensureSurvivalReady(page);
  await page.evaluate(async (nextPayload) => {
    const tab = Main.session.workspaceState.tabs.find(entry => entry.id === Main.session.workspaceState.activeTabId);
    Main.session.assignTabPayload(tab, nextPayload, { reason: 'e2e-survival-covariate-isolation' });
    await Components.survival.loadFromPayload(nextPayload, { tab, tabId: tab.id, source: 'e2e-survival-covariate-isolation' });
    await Components.survival.draw({ tabId: tab.id, reason: 'e2e-survival-covariate-isolation' });
  }, payload);
  await waitForSurvivalCovariates(page, payload);
}

async function waitForSurvivalCovariates(page, expectedPayload) {
  const expected = {
    xLabel: expectedPayload.config.xLabel,
    covariateSettings: expectedPayload.config.covariateSettings
  };
  await page.waitForFunction((wanted) => {
    const root = document.querySelector('#survivalPage:not([hidden])');
    const payload = window.Components?.survival?.getPayload?.() || null;
    if (!root || !payload || payload.config?.xLabel !== wanted.xLabel) {
      return false;
    }
    const settings = payload.config?.covariateSettings || {};
    return Object.entries(wanted.covariateSettings).every(([key, cfg]) => {
      const checkbox = root.querySelector(`#survivalCovariateToggle-${key}`);
      const select = root.querySelector(`select[data-column-index="${key}"]`);
      return settings[key]?.enabled === cfg.enabled
        && settings[key]?.type === cfg.type
        && !!checkbox
        && checkbox.checked === cfg.enabled
        && (!cfg.enabled || select?.value === cfg.type);
    });
  }, expected, { timeout: 45_000 });
}

async function readCovariateSnapshot(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#survivalPage:not([hidden])');
    const payload = window.Components?.survival?.getPayload?.() || null;
    const settings = payload?.config?.covariateSettings || {};
    const controls = {};
    root?.querySelectorAll?.('[id^="survivalCovariateToggle-"]').forEach((checkbox) => {
      const key = checkbox.id.replace('survivalCovariateToggle-', '');
      const select = root.querySelector(`select[data-column-index="${key}"]`);
      const row = checkbox.closest('.survival-covariate-option');
      controls[key] = {
        enabled: !!checkbox.checked,
        type: select?.value || null,
        rowDisplay: row ? getComputedStyle(row).display : null,
        rowInlineDisplay: row?.style.display || '',
        selectMinWidth: select ? getComputedStyle(select).minWidth : null,
        selectInlineMinWidth: select?.style.minWidth || ''
      };
    });
    return {
      xLabel: payload?.config?.xLabel || '',
      settings,
      controls,
      hintCount: root?.querySelectorAll?.('.survival-covariate-hint-text').length || 0,
      hintInlineStyle: root?.querySelector?.('.survival-covariate-hint-text')?.style.cssText || '',
      statsText: root?.querySelector?.('#survivalStatsCox')?.textContent || ''
    };
  });
}

function expectCovariates(snapshot, expectedPayload) {
  expect(snapshot.xLabel).toBe(expectedPayload.config.xLabel);
  for (const [key, cfg] of Object.entries(expectedPayload.config.covariateSettings)) {
    expect(snapshot.settings[key], `payload covariate ${key}`).toMatchObject(cfg);
    expect(snapshot.controls[key], `DOM covariate ${key}`).toMatchObject({
      ...cfg,
      rowDisplay: 'flex',
      rowInlineDisplay: ''
    });
    expect(Number.parseFloat(snapshot.controls[key].selectMinWidth)).toBeGreaterThan(0);
    expect(snapshot.controls[key].selectInlineMinWidth).toBe(snapshot.controls[key].selectMinWidth);
  }
  expect(snapshot.hintCount).toBe(1);
  expect(snapshot.hintInlineStyle).toBe('');
  expect(snapshot.statsText).toMatch(/Cox|Reporting and reproducibility|coefficient/i);
}

async function captureWorkspaceArchive(page, archivePath) {
  await saveWorkspaceArchive(page, archivePath, {
    scope: 'workspace',
    snapshotKind: 'document-snapshot',
    compression: 'STORE',
    reason: 'e2e-survival-covariate-reopen-isolation'
  });
  return archivePath;
}

async function reopenArchive(page, archivePath) {
  await openWorkspaceArchive(page, archivePath, { timeout: 60_000 });
  await waitForDocumentOpenComplete(page);
  await page.waitForFunction(() => {
    const state = window.Main?.session?.workspaceState || {};
    return (state.tabs || []).filter(tab => tab && tab.type === 'survival').length === 2;
  }, null, { timeout: 60_000 });
}

async function reopenedSurvivalTabIds(page) {
  return page.evaluate(() => {
    const state = window.Main?.session?.workspaceState || {};
    return (state.tabs || []).filter(tab => tab && tab.type === 'survival').map(tab => tab.id);
  });
}

test('survival covariate controls stay isolated across same-component tabs and reopen', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });

  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' }, { first: true });
  await loadSurvivalPayload(page, FIRST_PAYLOAD);
  const firstTabId = await currentTabId(page);
  expect(firstTabId).toBeTruthy();
  await page.locator('#survivalComputeStats').click();
  await expect.poll(() => page.evaluate(() => Components.survival.getPayload().stats?.flags?.statisticsCalculated)).toBe(true);

  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' });
  await loadSurvivalPayload(page, SECOND_PAYLOAD);
  const secondTabId = await currentTabId(page);
  expect(secondTabId).toBeTruthy();
  await page.locator('#survivalComputeStats').click();
  await expect.poll(() => page.evaluate(() => Components.survival.getPayload().stats?.flags?.statisticsCalculated)).toBe(true);
  expect(secondTabId).not.toBe(firstTabId);

  await activateTab(page, firstTabId);
  await waitForSurvivalCovariates(page, FIRST_PAYLOAD);
  expectCovariates(await readCovariateSnapshot(page), FIRST_PAYLOAD);

  await activateTab(page, secondTabId);
  await waitForSurvivalCovariates(page, SECOND_PAYLOAD);
  expectCovariates(await readCovariateSnapshot(page), SECOND_PAYLOAD);

  const archivePath = await captureWorkspaceArchive(page, testInfo.outputPath('survival-covariate-reopen-isolation.graph'));
  await reopenArchive(page, archivePath);
  const [reopenedFirstId, reopenedSecondId] = await reopenedSurvivalTabIds(page);

  await activateTab(page, reopenedFirstId);
  await waitForSurvivalCovariates(page, FIRST_PAYLOAD);
  expectCovariates(await readCovariateSnapshot(page), FIRST_PAYLOAD);

  await activateTab(page, reopenedSecondId);
  await waitForSurvivalCovariates(page, SECOND_PAYLOAD);
  expectCovariates(await readCovariateSnapshot(page), SECOND_PAYLOAD);

  expect(issues.critical.filter(entry => entry.kind !== 'requestfailed')).toEqual([]);
});

// GTX-069: a temporary loss of model inputs must never change the hypothesis.
test('survival preserves requested Cox covariates through unavailable inputs and archive recovery', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' }, { first: true });
  const data = Array.from({ length: 24 }, (_, i) => [
    i % 2 ? 'Treatment' : 'Control', i + 2, i % 5 ? 1 : 0, i % 3 ? 0 : 1,
    [5, 8, 3, 9, 6, 4, 7, 1, 10, 2, 11, 6][i % 12]
  ]);
  const settings = { 4: { enabled: true, type: 'time' } };
  const payload = survivalPayload({ label: 'Interval model', data, covariateSettings: settings, xLabel: 'Interval time' });
  await loadSurvivalPayload(page, payload);
  const firstTabId = await currentTabId(page);
  const checkbox = page.locator('#survivalCovariateToggle-4');
  // This witness exercises explicit invalidation and manual recalculation,
  // not the independently tested automatic-data-change policy.
  const automatic = page.locator('#survivalComputeStats').locator('..')
    .getByRole('checkbox', { name: 'Automatically recalculate when data change' });
  await automatic.uncheck();
  const select = page.locator('#survivalCovariateControls select[data-column-index="4"]');
  const hint = page.locator('#survivalCovariateControls .survival-covariate-hint-text');
  const readSettings = () => page.evaluate(() => Components.survival.getPayload().config.covariateSettings);
  const readStats = () => page.evaluate(() => Components.survival.getPayload().stats);
  const edit = (column, restore) => page.evaluate(({ data, column, restore }) => {
    Components.survival.__getState().hot.setDataAtCell(data.map((row, i) => [i, column, restore ? row[column] : '']), 'edit');
  }, { data, column, restore });
  const expectRequested = async () => {
    await expect.poll(readSettings).toEqual(settings);
    await expect(checkbox).toBeChecked();
    await expect(select).toHaveValue('time');
  };
  const calculate = async () => {
    await page.locator('#survivalComputeStats').click();
    await expect.poll(async () => (await readStats())?.flags?.statisticsCalculated).toBe(true);
    return readStats();
  };
  const expectBlocked = async (reason) => {
    await expectRequested();
    await expect(hint).toContainText(reason);
    await expect.poll(readStats).toBeNull();
    const result = await calculate();
    expect(result.coxModel).toMatchObject({ available: false, message: expect.stringContaining(reason) });
    expect(result.hazardRatios.available).toBe(false);
    expect(result.logRank.available).toBe(true);
  };
  const expectValid = async () => {
    await expectRequested();
    await expect.poll(readStats).toBeNull();
    const result = await calculate();
    expect(result.coxModel).toMatchObject({ available: true, design: {
      covariateSelections: [{ columnIndex: 4, type: 'time' }]
    } });
  };

  await expectValid();
  await edit(3, false);
  await expectBlocked('require interval starts');
  const undoReceipt = await page.evaluate(() => {
    const hot=Components.survival.__getState().hot;
    const tab=Main.session.getActiveTab();
    const before=Shared.undoManager.getTabHistoryInfo(tab.id);
    const accepted=hot.undo();
    return {accepted,before,after:Shared.undoManager.getTabHistoryInfo(tab.id),
      entries:hot.getSourceData().slice(0,24).map(row=>row[3]),
      canonical:tab.payload.data.slice(0,24).map(row=>row[3])};
  });
  expect(undoReceipt).toMatchObject({accepted:true,entries:data.map(row=>row[3]),canonical:data.map(row=>row[3])});
  expect(undoReceipt.after.pointer).toBe(undoReceipt.before.pointer-1);
  await expectValid();
  await page.evaluate(() => Components.survival.__getState().hot.redo());
  await expectBlocked('require interval starts');
  await edit(3, true);
  await expectValid();
  await edit(4, false);
  await expectBlocked('Selected Cox covariates unavailable');
  const clearedData = await page.evaluate(() => Components.survival.getPayload().data);

  // A second Survival owner has its own independent baseline model.
  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' });
  await loadSurvivalPayload(page, SECOND_PAYLOAD);
  const secondTabId = await currentTabId(page);
  expect(secondTabId).not.toBe(firstTabId);
  await activateTab(page, firstTabId);
  await expectRequested();
  await expect.poll(() => page.evaluate(() => Components.survival.getPayload().data)).toEqual(clearedData);
  await expect(hint).toContainText('Selected Cox covariates unavailable');
  await expect.poll(async () => (await readStats())?.coxModel?.available).toBe(false);

  const archive = await captureWorkspaceArchive(page, testInfo.outputPath('survival-unavailable-covariates.graph'));
  await reopenArchive(page, archive);
  const [reopenedFirstId, reopenedSecondId] = await reopenedSurvivalTabIds(page);
  await activateTab(page, reopenedSecondId);
  await waitForSurvivalCovariates(page, SECOND_PAYLOAD);
  await activateTab(page, reopenedFirstId);
  await expectRequested();
  await expect.poll(async () => (await readStats())?.coxModel?.available).toBe(false);
  await edit(4, true);
  await expectValid();

  for (const column of [4, 3]) {
    await page.evaluate(column => Components.survival.__getState().hot.applyExclusions(
      { rows: [], cols: [column], cells: [] }, { silent: false, source: 'e2e-cox-exclude' }), column);
    await expectBlocked(column === 4 ? 'Selected Cox covariates unavailable' : 'require interval starts');
    await page.evaluate(() => Components.survival.__getState().hot.applyExclusions(
      { rows: [], cols: [], cells: [] }, { silent: false, source: 'e2e-cox-include' }));
    await expectValid();
  }
  await edit(4, false);
  await expectBlocked('Selected Cox covariates unavailable');
  await checkbox.click(); // The unavailable row disappears after explicit deselection.
  await expect.poll(async () => (await readSettings())[4]?.enabled).toBe(false);
  await expect.poll(readStats).toBeNull();
  expect((await calculate()).coxModel.design.covariateSelections).toEqual([]);
});
