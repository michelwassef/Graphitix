const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { saveWorkspaceArchive } = require('../helpers/archiveDriver');

async function waitForSurvivalRender(page, expected = {}) {
  await page.waitForFunction((wanted) => {
    const root = document.querySelector('#survivalPage:not([hidden])');
    const svg = root?.querySelector?.('#survivalSvg') || null;
    const payload = window.Components?.survival?.getPayload?.() || null;
    if (!root || !svg || !payload) {
      return false;
    }
    const config = payload.config || {};
    if (wanted.xLabel && config.xLabel !== wanted.xLabel) {
      return false;
    }
    if (wanted.yLabel && config.yLabel !== wanted.yLabel) {
      return false;
    }
    if (typeof wanted.showCI === 'boolean' && !!config.showCI !== wanted.showCI) {
      return false;
    }
    if (typeof wanted.showCensor === 'boolean' && !!config.showCensor !== wanted.showCensor) {
      return false;
    }
    if (typeof wanted.showLegend === 'boolean' && !!config.showLegend !== wanted.showLegend) {
      return false;
    }
    if (typeof wanted.showHazardRatios === 'boolean' && !!config.showHazardRatios !== wanted.showHazardRatios) {
      return false;
    }
    if (typeof wanted.fitCoxModel === 'boolean' && !!config.fitCoxModel !== wanted.fitCoxModel) {
      return false;
    }
    if (wanted.noteText && !String(config.notes?.text || '').includes(wanted.noteText)) {
      return false;
    }
    const svgText = svg.textContent || '';
    return (!wanted.xLabel || svgText.includes(wanted.xLabel))
      && (!wanted.yLabel || svgText.includes(wanted.yLabel));
  }, expected, { timeout: 45_000 });
}

async function applySurvivalControls(page, controls) {
  await page.evaluate((next) => {
    const setChecked = (id, checked) => {
      if (typeof checked !== 'boolean') return;
      const el = document.querySelector(`#survivalPage:not([hidden]) #${id}`);
      if (!el) return;
      el.checked = checked;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const setValue = (id, value) => {
      if (value == null) return;
      const el = document.querySelector(`#survivalPage:not([hidden]) #${id}`);
      if (!el) return;
      el.value = String(value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setChecked('survivalShowCI', next.showCI);
    setChecked('survivalShowCensor', next.showCensor);
    setChecked('survivalShowGrid', next.showGrid);
    setChecked('survivalShowFrame', next.showFrame);
    setChecked('survivalShowLegend', next.showLegend);
    setChecked('survivalShowHazardRatios', next.showHazardRatios);
    setChecked('survivalFitCox', next.fitCoxModel);
    setValue('survivalTimeMax', next.timeMax);
    const currentPayload = window.Components?.survival?.getPayload?.() || null;
    if (currentPayload && (next.xLabel || next.yLabel)) {
      window.Components?.survival?.loadFromPayload?.({
        ...currentPayload,
        config: {
          ...(currentPayload.config || {}),
          ...(next.xLabel ? { xLabel: next.xLabel } : {}),
          ...(next.yLabel ? { yLabel: next.yLabel } : {})
        }
      }, { source: 'e2e-survival-label-config', skipDraw: true });
    }
    if (next.noteText) {
      const details = document.querySelector('#survivalPage:not([hidden]) #survivalGraphPanel details.shared-notes');
      const editor = details?.querySelector?.('[data-notes-editor="1"], textarea') || null;
      if (details && editor) {
        details.open = true;
        if ('value' in editor) {
          editor.value = next.noteText;
        } else {
          editor.innerHTML = next.noteText;
        }
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    window.Components?.survival?.draw?.({ reason: 'e2e-survival-controls' });
  }, controls);
  await waitForSurvivalRender(page, controls);
  // Inferential results are explicitly requested, as in the covariate
  // isolation witness. Drawing a curve alone does not calculate statistics.
  await page.locator('#survivalPage:not([hidden]) #survivalComputeStats').click();
  await expect.poll(() => page.evaluate(() => Components.survival.getPayload().stats?.flags?.statisticsCalculated)).toBe(true);
}

async function readSurvivalState(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#survivalPage:not([hidden])');
    const svg = root?.querySelector?.('#survivalSvg') || null;
    const payload = window.Components?.survival?.getPayload?.() || null;
    const config = payload?.config || {};
    const text = svg?.textContent || '';
    return {
      controls: {
        showCI: !!root?.querySelector?.('#survivalShowCI')?.checked,
        showCensor: !!root?.querySelector?.('#survivalShowCensor')?.checked,
        showGrid: !!root?.querySelector?.('#survivalShowGrid')?.checked,
        showFrame: !!root?.querySelector?.('#survivalShowFrame')?.checked,
        showLegend: !!root?.querySelector?.('#survivalShowLegend')?.checked,
        showHazardRatios: !!root?.querySelector?.('#survivalShowHazardRatios')?.checked,
        fitCoxModel: !!root?.querySelector?.('#survivalFitCox')?.checked,
        timeMax: root?.querySelector?.('#survivalTimeMax')?.value || '',
        xLabel: config.xLabel || '',
        yLabel: config.yLabel || ''
      },
      payload: {
        showCI: !!config.showCI,
        showCensor: !!config.showCensor,
        showGrid: !!config.showGrid,
        showFrame: !!config.showFrame,
        showLegend: !!config.showLegend,
        showHazardRatios: !!config.showHazardRatios,
        fitCoxModel: !!config.fitCoxModel,
        timeMax: String(config.timeMax || ''),
        xLabel: config.xLabel || '',
        yLabel: config.yLabel || ''
      },
      notes: {
        domText: root?.querySelector?.('#survivalGraphPanel details.shared-notes [data-notes-editor="1"], #survivalGraphPanel details.shared-notes textarea')?.textContent
          || root?.querySelector?.('#survivalGraphPanel details.shared-notes textarea')?.value
          || '',
        payloadText: config.notes?.text || '',
        payloadOpen: !!config.notes?.open
      },
      svg: {
        hasSvg: !!svg,
        text,
        ciPathCount: svg ? Array.from(svg.querySelectorAll('path[fill-opacity="0.15"]')).length : 0,
        censorMarkCount: svg ? svg.querySelectorAll('[data-survival-censor-mark="1"]').length : 0
      },
      stats: {
        hazardText: root?.querySelector?.('#survivalStatsHazardRatios')?.textContent || '',
        coxText: root?.querySelector?.('#survivalStatsCox')?.textContent || '',
        reportText: root?.querySelector?.('#survivalStatsReportHost')?.textContent || ''
      }
    };
  });
}

function expectSurvivalState(actual, expected) {
  expect(actual.svg.hasSvg).toBe(true);
  for (const key of ['showCI', 'showCensor', 'showGrid', 'showFrame', 'showLegend', 'showHazardRatios', 'fitCoxModel', 'timeMax']) {
    expect(actual.controls[key], `DOM control ${key}`).toBe(expected[key]);
    expect(actual.payload[key], `payload config ${key}`).toBe(expected[key]);
  }
  for (const key of ['xLabel', 'yLabel']) {
    expect(actual.payload[key], `payload config ${key}`).toBe(expected[key]);
  }
  expect(actual.svg.text).toContain(expected.xLabel);
  expect(actual.svg.text).toContain(expected.yLabel);
  if (expected.noteText) {
    expect(actual.notes.domText).toContain(expected.noteText);
    expect(actual.notes.payloadText).toContain(expected.noteText);
    expect(actual.notes.payloadOpen).toBe(true);
  }
  if (expected.showCI) {
    expect(actual.svg.ciPathCount).toBeGreaterThan(0);
  } else {
    expect(actual.svg.ciPathCount).toBe(0);
  }
  if (expected.showCensor) {
    expect(actual.svg.censorMarkCount).toBeGreaterThan(0);
  }
  if (expected.showHazardRatios) {
    expect(actual.stats.hazardText).toMatch(/Hazard Ratio|Relative hazard|Reporting and reproducibility/i);
  } else {
    expect(actual.stats.hazardText).toMatch(/Enable "Show hazard ratios" above to compute pairwise comparisons\./i);
  }
  if (expected.fitCoxModel) {
    expect(actual.stats.coxText).toMatch(/Cox Model|Reporting and reproducibility/i);
  } else {
    expect(actual.stats.coxText).toMatch(/Enable "Fit Cox model"|Cox model disabled|Fit Cox:\s*No/i);
  }
}

async function currentTabId(page) {
  return page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
}

async function activateTab(page, tabId) {
  const tab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).first();
  await expect(tab).toBeVisible({ timeout: 20_000 });
  await tab.click({ force: true });
  await page.waitForSelector('#survivalPage:not([hidden])', { timeout: 20_000 });
}

async function captureWorkspaceArchive(page, archivePath) {
  await saveWorkspaceArchive(page, archivePath, {
    scope: 'workspace',
    snapshotKind: 'document-snapshot',
    compression: 'STORE',
    reason: 'e2e-survival-same-type-reopen-isolation',
    fileName: 'survival-same-type-reopen-isolation.graph'
  });
  return archivePath;
}

async function reopenArchive(page, archivePath) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
  await page.locator('#workspaceSessionInput').setInputFiles(archivePath);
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

test('survival configuration starts with Graph followed by Color scheme', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });

  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' }, { first: true });

  await expect.poll(async () => page.locator('#survivalGraphPanel .config-panel > fieldset legend').allTextContents())
    .toEqual(['Graph', 'Color scheme', 'Grid & axis', 'Font', 'Publication style']);
});

test('survival same-type controls and stats stay isolated across tab switch and reopen', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  const first = {
    showCI: true,
    showCensor: false,
    showGrid: true,
    showFrame: true,
    showLegend: false,
    showHazardRatios: false,
    fitCoxModel: false,
    timeMax: '13',
    xLabel: 'Time A',
    yLabel: 'Survival A',
    noteText: 'Survival tab A note'
  };
  const second = {
    showCI: false,
    showCensor: true,
    showGrid: false,
    showFrame: false,
    showLegend: true,
    showHazardRatios: true,
    fitCoxModel: true,
    timeMax: '21',
    xLabel: 'Time B',
    yLabel: 'Survival B',
    noteText: 'Survival tab B note'
  };

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });

  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' }, { first: true });
  await clickExpectedExampleButton(page, 'survivalLoadExample');
  await applySurvivalControls(page, first);
  const firstTabId = await currentTabId(page);
  expect(firstTabId).toBeTruthy();

  await openComponentFromWelcome(page, { type: 'survival', pageId: 'survivalPage' });
  await clickExpectedExampleButton(page, 'survivalLoadExample');
  await applySurvivalControls(page, second);
  const secondTabId = await currentTabId(page);
  expect(secondTabId).toBeTruthy();
  expect(secondTabId).not.toBe(firstTabId);

  await activateTab(page, firstTabId);
  await waitForSurvivalRender(page, first);
  expectSurvivalState(await readSurvivalState(page), first);

  await activateTab(page, secondTabId);
  await waitForSurvivalRender(page, second);
  expectSurvivalState(await readSurvivalState(page), second);

  const archivePath = await captureWorkspaceArchive(page, testInfo.outputPath('survival-same-type-reopen-isolation.graph'));
  await reopenArchive(page, archivePath);
  const [reopenedFirstId, reopenedSecondId] = await reopenedSurvivalTabIds(page);
  expect(reopenedFirstId).toBeTruthy();
  expect(reopenedSecondId).toBeTruthy();

  await activateTab(page, reopenedFirstId);
  await waitForSurvivalRender(page, first);
  expectSurvivalState(await readSurvivalState(page), first);

  await activateTab(page, reopenedSecondId);
  await waitForSurvivalRender(page, second);
  expectSurvivalState(await readSurvivalState(page), second);

  expect(issues.critical.filter(entry => entry.kind !== 'requestfailed')).toEqual([]);
});

test('Survival endpoint edit retains independent saved automatic bounds through undo and redo', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.once('dialog', dialog => dialog.accept());
  const fixture = require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/survival-baseline-20261026.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.type), { timeout: 80_000 }).toBe('survival');
  const id = await currentTabId(page);
  const ready = () => require('../helpers/contractWaits').waitForComponentOwnerReady(page, 'survival', {
    expectedTabId: id, requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  await ready();
  await require('../helpers/uiDriver').activateToolbarSection(page, 'survival', 'Format');
  const input = page.locator('#survivalPage:not([hidden]) #survivalTimeMax');
  const read = () => page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    const owner = Components.survival.__testHooks.getSession(id);
    const svg = document.querySelector('#survivalPage:not([hidden]) #survivalSvg');
    return {
      limit: owner.state.controls.timeMax,
      savedLimit: tab.payload.config.timeMax,
      hint: owner.state.axisSettings.x.autoRangeHint,
      savedHint: tab.payload.config.axis.autoRangeHintX,
      yHint: owner.state.axisSettings.y.autoRangeHint,
      savedYHint: tab.payload.config.axis.autoRangeHintY,
      manualMax: owner.state.axisSettings.x.max,
      savedManualMax: tab.payload.config.axis.xMax,
      data: tab.payload.data,
      ticks: Array.from(svg.querySelectorAll('[data-font-role="xTick"]'), node => node.textContent.trim()),
      history: Shared.undoManager.getTabHistoryInfo(id)
    };
  }, id);
  const initial = await read();
  const originalHint = { min: 0, max: 400, tickInterval: 100, tickStart: 0 };
  expect(initial.hint).toEqual(originalHint);
  expect(initial.savedHint).toEqual(originalHint);
  expect(initial.yHint).toEqual({ min: 0, max: 1.1, tickInterval: 0.5, tickStart: 0 });
  expect(initial.savedYHint).toEqual(initial.yHint);
  expect(initial.ticks).toEqual(['0', '100', '200', '300', '400']);
  await expect(input).toHaveValue('');
  await input.pressSequentially('500');
  expect(await read()).toEqual(initial);
  expect(await page.evaluate(() => Components.survival.getPayload().config.timeMax)).toBe('');
  await input.press('Tab');
  await ready();
  const edited = await read();
  const wanted = { limit: '500', savedLimit: '500', hint: { ...originalHint, max: null },
    savedHint: { ...originalHint, max: null }, yHint: initial.yHint, savedYHint: initial.savedYHint,
    manualMax: 500, savedManualMax: 500, data: initial.data };
  expect.soft(edited).toMatchObject(wanted);
  expect.soft(edited.hint).toEqual(wanted.hint);
  expect.soft(edited.savedHint).toEqual(wanted.savedHint);
  expect.soft(edited.ticks).toEqual(['0', '100', '200', '300', '400', '500']);
  expect.soft(edited.history.stackLength).toBe(initial.history.stackLength + 1);
  await input.fill('500.0');
  await input.press('Tab');
  expect(await read()).toEqual(edited);
  await expect(input).toHaveValue('500');
  await input.fill('600');
  await input.press('Escape');
  await input.press('Tab');
  expect(await read()).toEqual(edited);
  await expect(input).toHaveValue('500');
  await page.evaluate(() => {
    const session = Main.session;
    const commit = session.commitTabPayload;
    window.__endpointOriginalCommit = commit;
    session.commitTabPayload = function(tab, payload, meta){
      return meta?.reason === 'survival-time-max-change' ? false : commit.call(this, tab, payload, meta);
    };
  });
  try{
    await input.fill('600');
    await input.press('Tab');
    expect(await read()).toEqual(edited);
    await expect(input).toHaveValue('500');
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(false);
    expect(await read()).toEqual(edited);
  }finally{
    await page.evaluate(() => {
      Main.session.commitTabPayload = window.__endpointOriginalCommit;
      delete window.__endpointOriginalCommit;
    });
  }
  const undo = await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id);
  await ready();
  const undone = await read();
  const { history: _history, ...originalState } = initial;
  expect.soft(undo).toBe(true);
  expect.soft(undone).toMatchObject(originalState);
  expect.soft(undone.hint).toEqual(originalHint);
  expect.soft(undone.savedHint).toEqual(originalHint);
  const redo = await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id);
  await ready();
  const redone = await read();
  await testInfo.attach('endpoint-baseline', { body: JSON.stringify({ initial, edited, undo, undone, redo, redone }, null, 2), contentType: 'application/json' });
  expect.soft(redo).toBe(true);
  expect.soft(redone.hint).toEqual(wanted.hint);
  expect.soft(redone.savedHint).toEqual(wanted.savedHint);
  expect(redone).toMatchObject(wanted);
});
