const originalDebug = console.debug;
const originalLog = console.log;
const { loadProductionBootstrap } = require('../../test-support/productionLoader');
const { waitForIntegrationOwnerReady } = require('../../test-support/readiness');

async function waitForSurvivalOwner(tabId, condition = null) {
  return waitForIntegrationOwnerReady({
    type: 'survival',
    expectedTabId: tabId,
    requireMountedRoot: true,
    condition: condition || undefined
  });
}

async function selectSurvivalGraph() {
  const graphSelection = window.Main?.tabs?.handleGraphSelection;
  expect(typeof graphSelection).toBe('function');
  const maybe = graphSelection('survival', { reason: 'survival-stats-test-selection' });
  if (maybe && typeof maybe.then === 'function') {
    await maybe;
  }
  const tabId = window.Main?.session?.getActiveTab?.()?.id || null;
  await waitForSurvivalOwner(tabId);
  return tabId;
}

const cloneForTest = value => JSON.parse(JSON.stringify(value));

describe('Survival statistics pipeline', () => {
  beforeEach(() => {
    const previousSurvival = window.Components?.survival || null;
    const previousTabs = window.Main?.session?.workspaceState?.tabs || [];
    if(previousSurvival?.deactivateTab){
      previousTabs.filter(tab => tab?.type === 'survival').forEach(tab => {
        previousSurvival.deactivateTab(tab, { tabId: tab.id, reason: 'survival-test-reset' });
      });
    }
    delete window.Main;
    delete window.Components;
    jest.resetModules();
    console.debug = jest.fn();
    console.log = jest.fn();
    if (typeof global.__restoreTestDebugLogs === 'function') {
      global.__restoreTestDebugLogs();
    }
    if (typeof global.__resetGrid__ === 'function') {
      global.__resetGrid__();
    }
    loadProductionBootstrap({
      vendorMode: 'fake',
      preloadComponents: ['survival']
    });
  });

  afterEach(() => {
    if (typeof global.__suppressTestDebugLogs === 'function') {
      global.__suppressTestDebugLogs();
    }
  });

  afterAll(() => {
    console.debug = originalDebug;
    console.log = originalLog;
  });

  test('capacity-independent signatures admit only exact historical analysis evidence', async () => {
    const tabId = await selectSurvivalGraph();
    const survival = window.Components.survival;
    const hooks = survival.__testHooks;
    const state = survival.__getState();
    const controls = { showHazardRatios: true, fitCoxModel: true };
    const observations = [['A', 1, 1, null], [null, null, null, null], ['B', 2, 0, null]];
    const allocate = width => observations.map(row => [...row, ...Array(width - row.length).fill(null)]);
    const old = allocate(12);
    const reopened = allocate(42);
    const originalReceipt = version => {
      const input = JSON.stringify({
        data: old,
        groupOrder: state.groupOrder,
        showHazardRatios: true,
        fitCoxModel: true,
        covariateSettings: state.covariateSettings,
        inferenceLevel: window.Shared.statsInference.getAlpha({ tabId }),
        delayedEntryRiskSets: true
      });
      let a = 2166136261;
      let b = 2246822519;
      for (let i = 0; i < input.length; i += 1) {
        a = Math.imul(a ^ input.charCodeAt(i), 16777619);
        b = Math.imul(b ^ input.charCodeAt(i), 3266489917);
      }
      return 'survival-stats-' + version + '-' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36) + '-' + input.length;
    };
    const plan = {};
    const blocked = { message: 'Unavailable requested model' };
    const legacy = originalReceipt('v5');
    const legacyBlocked = originalReceipt('v6-blocked-cox');
    const current = hooks.buildStatsAnalysisSignature(controls, plan, old);
    expect(current).toMatch(/^survival-stats-v7-/);
    expect(hooks.buildStatsAnalysisSignature(controls, plan, reopened)).toBe(current);
    expect(hooks.buildStatsAnalysisSignature(controls, plan, [...reopened, Array(42).fill(null)])).toBe(current);
    expect(hooks.matchesLegacyCapacitySignature(legacy, controls, plan, reopened)).toBe(true);
    expect(hooks.matchesLegacyCapacitySignature(legacyBlocked, controls, blocked, reopened)).toBe(true);
    expect(hooks.matchesLegacyCapacitySignature(legacy, controls, blocked, reopened)).toBe(false);
    expect(hooks.matchesLegacyCapacitySignature(legacyBlocked, controls, plan, reopened)).toBe(false);
    const changed = reopened.map(row => row.slice());
    changed[0][1] = 3;
    expect(hooks.matchesLegacyCapacitySignature(legacy, controls, plan, changed)).toBe(false);
    expect(hooks.buildStatsAnalysisSignature(controls, plan, changed)).not.toBe(current);
    const extra = reopened.map(row => row.slice());
    extra[0][41] = 1;
    expect(hooks.matchesLegacyCapacitySignature(legacy, controls, plan, extra)).toBe(false);
    expect(hooks.matchesLegacyCapacitySignature(legacy, controls, plan, reopened.slice(1))).toBe(false);
    expect(hooks.matchesLegacyCapacitySignature(legacy, { ...controls, fitCoxModel: false }, plan, reopened)).toBe(false);
  }, 30000);

  test('Cox preparation rejects unavailable requested covariates without changing their type', async () => {
    await selectSurvivalGraph();
    const survival = window.Components.survival;
    const state = survival.__getState();
    const settings = { 4: { enabled: true, type: 'time' }, 5: { enabled: true, type: 'baseline' } };
    state.covariateSettings = cloneForTest(settings);
    const columns = [{ index: 4, header: 'Marker' }, { index: 5, header: 'Age' }];
    const summary = {
      covariateColumns: columns,
      series: [{ name: 'Cohort', records: [
        { time: 4, entry: 1, event: true, extras: [1, 42] },
        { time: 7, entry: 0, event: true, extras: [2, 53] }
      ] }]
    };
    const prepare = survival.__testHooks.prepareCoxData;
    expect(prepare(summary)).toMatchObject({ available: true, design: { covariateSelections: [
      { columnIndex: 4, type: 'time' }, { columnIndex: 5, type: 'baseline' }
    ] } });
    expect(prepare({ ...summary, covariateColumns: [columns[1]] })).toMatchObject({
      available: false, message: expect.stringMatching(/covariates unavailable/i)
    });
    // A positive interval start in an observation excluded from the actual
    // Cox model does not make the requested interval model executable.
    const invalidInterval = cloneForTest(summary);
    invalidInterval.series[0].records[0].extras[1] = '';
    expect(prepare(invalidInterval)).toMatchObject({
      available: false, message: expect.stringMatching(/require interval starts/i)
    });
    expect(state.covariateSettings).toEqual(settings);
    expect(prepare(summary).available).toBe(true);
  });

  test('Hazard ratios and Cox model stats render and persist', async () => {
    const tabId = await selectSurvivalGraph();

    const loadBtn = document.getElementById('survivalLoadExample');
    expect(loadBtn).toBeTruthy();
    loadBtn.click();
    await waitForSurvivalOwner(tabId, () => (
      window.Components?.survival?.__getState?.()?.lastSummary?.series?.length || 0
    ) > 0);

    const hazardToggle = document.getElementById('survivalShowHazardRatios');
    const coxToggle = document.getElementById('survivalFitCox');
    expect(hazardToggle).toBeTruthy();
    expect(coxToggle).toBeTruthy();
    expect(hazardToggle.checked).toBe(false);
    expect(coxToggle.checked).toBe(false);

    // Each accepted control commit projects the full owner control state,
    // so dispatch the second toggle only after the first commit settles.
    hazardToggle.checked = true;
    hazardToggle.dispatchEvent(new Event('change', { bubbles: true }));
    await waitForSurvivalOwner(tabId, () => (
      window.Components?.survival?.__getState?.()?.controls?.showHazardRatios === true
    ));
    coxToggle.checked = true;
    coxToggle.dispatchEvent(new Event('change', { bubbles: true }));
    await waitForSurvivalOwner(tabId, () => {
      const controls = window.Components?.survival?.__getState?.()?.controls;
      return controls?.showHazardRatios === true && controls?.fitCoxModel === true;
    });

    await window.Components?.survival?.draw?.({
      tabId,
      reason: 'survival-stats-controls-selected'
    });
    const logRankPanel = document.getElementById('survivalStatsLogRank');
    expect(logRankPanel?.textContent).toMatch(/Calculate statistics/i);
    expect(window.Components?.survival?.getPayload?.()?.stats).toBeNull();
    const calculateButton = document.getElementById('survivalComputeStats');
    expect(calculateButton).toBeTruthy();
    expect(calculateButton.disabled).toBe(false);
    calculateButton.click();
    await waitForSurvivalOwner(tabId, () => {
      const stats = window.Components?.survival?.getPayload?.()?.stats;
      return stats?.flags?.statisticsCalculated === true && stats?.logRank?.available === true;
    });

    const hazardSection = document.getElementById('survivalStatsHazardRatios');
    const coxSection = document.getElementById('survivalStatsCox');
    expect(hazardSection).toBeTruthy();
    expect(coxSection).toBeTruthy();

    const payload = window.Components?.survival?.getPayload?.();
    expect(payload).toBeTruthy();
    expect(payload.config.showHazardRatios).toBe(true);
    expect(payload.config.fitCoxModel).toBe(true);
    expect(payload.stats?.logRank?.available).toBe(true);
    expect(payload.stats?.coxModel?.diagnostics?.proportionalHazards).toBeTruthy();
    expect(document.getElementById('survivalStatsCox')?.textContent).toMatch(/Formal Proportional-Hazards Score Test/i);
    expect(payload.stats?.analysisSignature).toMatch(/^survival-stats-v7-/);
  }, 30000);

  test('a selected covariate enables and calculates a one-cohort Cox model', async () => {
    const tabId = await selectSurvivalGraph();
    const survival = window.Components.survival;
    const payload = survival.createEmptyPayload();
    const ages = [5, 8, 3, 9, 6, 4, 7, 1, 10, 2, 11, 6];
    payload.data = ages.map((age, index) => ['Cohort', index + 1, index % 4 === 3 ? 0 : 1, '', age]);
    payload.config.fitCoxModel = true;
    payload.config.showHazardRatios = false;
    payload.config.covariateSettings = { 4: { enabled: true, type: 'baseline' } };

    survival.loadFromPayload(payload, { tabId, skipDraw: true, source: 'single-cohort-cox-test' });
    await survival.draw({ tabId, force: true, reason: 'single-cohort-cox-test' });
    const calculateButton = document.getElementById('survivalComputeStats');
    expect(calculateButton?.disabled).toBe(false);

    calculateButton.click();
    await waitForSurvivalOwner(tabId, () => {
      const stats = survival.getPayload()?.stats;
      return stats?.coxModel?.available === true && stats?.flags?.statisticsCalculated === true;
    });
    expect(survival.getPayload()?.stats?.coxModel?.available).toBe(true);
    expect(survival.getPayload()?.stats?.flags?.statisticsCalculated).toBe(true);
  }, 30000);

  test('changing survival correction requires confirmation and preserves raw pairwise p-values', async () => {
    const tabId = await selectSurvivalGraph();
    const survival = window.Components.survival;
    const payload = survival.createEmptyPayload();
    payload.data = [
      ...[4, 6, 8, 10, 12, 14].map(time => ['A', time, 1, '']),
      ...[2, 4, 6, 8, 10, 12].map(time => ['B', time, 1, '']),
      ...[1, 3, 5, 7, 9, 11].map(time => ['C', time, 1, ''])
    ];
    payload.config.pairwiseCorrection = 'bh';
    survival.loadFromPayload(payload, { tabId, skipDraw: true, source: 'survival-correction-reuse-test' });
    await survival.draw({ tabId, force: true, reason: 'survival-correction-reuse-test' });
    const calculateButton = document.getElementById('survivalComputeStats');
    expect(calculateButton).toBeTruthy();
    expect(calculateButton.disabled).toBe(false);
    calculateButton.click();
    await waitForSurvivalOwner(tabId, () => (
      survival.getPayload()?.stats?.pairwiseComparisons?.available === true
    ));
    const before = survival.getPayload()?.stats?.pairwiseComparisons;
    expect(before?.available).toBe(true);
    const rawPValues = before.rows.map(row => row.p);

    const correction = document.getElementById('survivalPairwiseCorrection');
    correction.value = 'holm';
    correction.dispatchEvent(new Event('change', { bubbles: true }));
    await waitForSurvivalOwner(tabId, () => (
      survival.getPayload()?.stats == null
      && window.Shared.componentLifecycle.statsCalculation.read('survival', tabId)?.confirmationRequired === true
    ));
    expect(survival.getPayload()?.stats).toBeNull();
    const recalculateButton = document.getElementById('survivalComputeStats');
    expect(recalculateButton).toBeTruthy();
    expect(recalculateButton.disabled).toBe(false);
    recalculateButton.click();
    await waitForSurvivalOwner(tabId, () => {
      const comparisons = survival.getPayload()?.stats?.pairwiseComparisons;
      return comparisons?.available === true && comparisons?.correction?.key === 'holm';
    });
    expect(window.Shared.componentLifecycle.statsCalculation.read('survival', tabId)?.confirmationRequired).toBe(false);
    const after = survival.getPayload()?.stats?.pairwiseComparisons;

    expect(after?.available).toBe(true);
    expect(after.rows.map(row => row.p)).toEqual(rawPValues);
    expect(after.correction?.key).toBe('holm');
    expect(after.rows.map(row => row.adjustedP)).toEqual(
      window.Shared.stats.adjustPValues(rawPValues, { method: 'holm' })
    );
    const reportModel = survival.getPayload()?.config?.statsPanels?.cox?.reportModel;
    expect(JSON.stringify(reportModel)).toContain('Holm');
    expect(JSON.stringify(reportModel)).not.toContain('Benjamini');

    const session = survival.__testHooks.getSession(tabId);
    const currentStats = survival.getPayload()?.stats;
    const legacyStats = { ...currentStats, analysisSignature: survival.__testHooks.buildLegacyStatsAnalysisSignature() };
    session.results.stats = legacyStats;
    survival.__getState().lastStats = legacyStats;
    await survival.draw({ tabId, force: true, reason: 'survival-legacy-stat-signature-reuse' });
    expect(survival.getPayload()?.stats?.analysisSignature).toMatch(/^survival-stats-v7-/);
    expect(survival.getPayload()?.stats?.pairwiseComparisons?.available).toBe(true);

    // A previously saved result without its input signature cannot be
    // certified as current, even when its source table is unchanged.
    const signedPayload = cloneForTest(survival.getPayload());
    const unsignedPayload = cloneForTest(signedPayload);
    unsignedPayload.stats.analysisSignature = '';
    unsignedPayload.stats.logRank.p = 0;
    survival.loadFromPayload(unsignedPayload, { tabId, skipDraw: true, source: 'survival-unsigned-result' });
    await survival.draw({ tabId, force: true, reason: 'survival-unsigned-result' });
    expect(survival.__getState().lastSummary.statisticsCalculated).toBe(false);
    expect(survival.getPayload()?.stats).toBeNull();
    expect(session.results.stats).toBeNull();

    // A signed result also becomes stale when its observations change.
    const changedPayload = cloneForTest(signedPayload);
    changedPayload.data[0][1] = Number(changedPayload.data[0][1]) + 1;
    survival.loadFromPayload(changedPayload, { tabId, skipDraw: true, source: 'survival-changed-input' });
    await survival.draw({ tabId, force: true, reason: 'survival-changed-input' });
    expect(survival.__getState().lastSummary.statisticsCalculated).toBe(false);
    expect(survival.getPayload()?.stats).toBeNull();
  }, 30000);


  test('passive cache hydration preserves the durable stats-panel model exactly', async () => {
    const tabId = await selectSurvivalGraph();

    const lifecycle = window.Shared.componentLifecycle;
    const cursor = lifecycle.getLifecycleEventCursor();
    document.getElementById('survivalLoadExample')?.click();
    const scheduled = await lifecycle.waitForLifecycleEvent({ componentKey: 'survival', tabId,
      action: 'draw-settled', afterCursor: cursor,
      predicate: event => event.details?.publication?.accepted === true
        && (window.Components.survival.__getState().lastSummary?.series?.length || 0) > 0 });
    expect(scheduled.phase).toBe('complete');
    await waitForSurvivalOwner(tabId, () => (
      window.Components?.survival?.__getState?.()?.lastSummary?.series?.length || 0
    ) > 0);
    const directCursor = lifecycle.getLifecycleEventCursor();
    expect(await window.Components.survival.draw({ tabId, reason: 'survival-passive-cache-hydration-test' })).toBe(true);
    const direct = await lifecycle.waitForLifecycleEvent({ componentKey: 'survival', tabId,
      action: 'draw-settled', afterCursor: directCursor,
      predicate: event => event.reason === 'survival-passive-cache-hydration-test' });
    expect(direct.details.publication).toMatchObject({ current: true, accepted: true });
    expect(direct.details.publication.id).toBeGreaterThan(scheduled.details.publication.id);
    expect(lifecycle.canReuseOwnerDrawPublication(window.Main.session.getActiveTab())).toBe(true);

    const before = window.Components?.survival?.getPayload?.();
    expect(before?.config?.statsPanels).toBeTruthy();

    window.Components.survival.loadFromPayload(cloneForTest(before), {
      tabId: window.Main?.session?.getActiveTab?.()?.id || null,
      skipDraw: true,
      skipInitialDraw: true,
      restoreRenderCache: true,
      suppressStatsRecompute: true,
      passiveControls: true
    });

    const after = window.Components?.survival?.getPayload?.();
    expect(after?.config?.statsPanels).toStrictEqual(before.config.statsPanels);
    expect(after?.stats?.statsPanels).toStrictEqual(before.stats?.statsPanels);

    const runtime = window.Components.survival.captureRuntimeState({
      tabId,
      reason: 'survival-passive-stats-runtime-round-trip'
    });
    expect(runtime?.state?.statsPanelModels).toStrictEqual(before.config.statsPanels);
    expect(window.Components.survival.applyRuntimeState(cloneForTest(runtime), {
      tabId,
      reason: 'survival-passive-stats-runtime-round-trip-apply'
    })).toBe(true);
    const afterRuntime = window.Components?.survival?.getPayload?.();
    expect(afterRuntime?.config?.statsPanels).toStrictEqual(before.config.statsPanels);
    expect(afterRuntime?.stats?.statsPanels).toStrictEqual(before.stats?.statsPanels);
  }, 30000);

  test('axis labels are edited inline after removing the Labels panel controls', async () => {
    const tabId = await selectSurvivalGraph();

    document.getElementById('survivalLoadExample')?.click();
    await waitForSurvivalOwner(tabId, () => (
      window.Components?.survival?.__getState?.()?.lastSummary?.series?.length || 0
    ) > 0);
    await window.Components.survival.draw({ tabId, reason: 'survival-axis-label-edit-test' });

    const configLegends = Array.from(document.querySelectorAll('#survivalGraphPanel .config-panel legend'))
      .map(node => node.textContent.trim());
    expect(configLegends).not.toContain('Labels');
    expect(document.getElementById('survivalXLabel')).toBeNull();
    expect(document.getElementById('survivalYLabel')).toBeNull();

    const xAxisTitle = Array.from(document.querySelectorAll('#survivalPlot svg text'))
      .find(node => node.textContent === 'Time');
    expect(xAxisTitle).toBeTruthy();

    xAxisTitle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await waitForSurvivalOwner(tabId, () => !!document.querySelector('.inline-edit-input'));

    const editor = document.querySelector('.inline-edit-input');
    expect(editor).toBeTruthy();
    editor.value = 'Months';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));

    expect(document.querySelector('.inline-edit-input')).toBeNull();
    const payload = window.Components?.survival?.getPayload?.();
    expect(payload?.config?.xLabel).toBe('Months');
  }, 30000);

  test('number-at-risk counts and display defaults persist', async () => {
    const hooks = window.Components?.survival?.__testHooks;
    expect(typeof hooks?.atRiskCount).toBe('function');
    const group = {
      records: [
        { entry: 0, time: 10 },
        { entry: 5, time: 12 },
        { entry: 8, time: 8 }
      ]
    };
    expect(hooks.atRiskCount(group, 0)).toBe(1);
    expect(hooks.atRiskCount(group, 6)).toBe(2);
    expect(hooks.atRiskCount(group, 8)).toBe(3);
    expect(hooks.atRiskCount(group, 11)).toBe(1);
    expect(typeof hooks.cumulativeCensoredCount).toBe('function');
    const censorGroup = {
      records: [
        { entry: 0, time: 4, event: 0 },
        { entry: 0, time: 6, event: 1 },
        { entry: 5, time: 8, event: false },
        { entry: 7, time: 9, event: true }
      ]
    };
    expect(hooks.cumulativeCensoredCount(censorGroup, 3)).toBe(0);
    expect(hooks.cumulativeCensoredCount(censorGroup, 4)).toBe(1);
    expect(hooks.cumulativeCensoredCount(censorGroup, 8)).toBe(2);

    const tabId = await selectSurvivalGraph();
    document.getElementById('survivalLoadExample')?.click();
    await waitForSurvivalOwner(tabId, () => (
      window.Components?.survival?.__getState?.()?.lastSummary?.series?.length || 0
    ) > 0);
    await window.Components.survival.draw({ tabId, reason: 'test-risk-table-defaults' });
    const risk = document.getElementById('survivalShowRiskTable');
    const summary = document.getElementById('survivalShowPlotStats');
    const legend = document.getElementById('survivalShowLegend');
    expect(risk).toBeTruthy();
    expect(summary).toBeTruthy();
    expect(risk.checked).toBe(false);
    expect(legend?.checked).toBe(true);
    expect(window.Components.survival.createEmptyPayload().config.showLegend).toBe(true);
    risk.checked = false;
    summary.checked = true;
    risk.dispatchEvent(new Event('change', { bubbles: true }));
    summary.dispatchEvent(new Event('change', { bubbles: true }));
    const payload = window.Components.survival.getPayload();
    expect(payload.config.showRiskTable).toBe(false);
    expect(payload.config.showPlotStats).toBe(true);
  }, 30000);

  test('number-at-risk layout reserves auxiliary label width without changing plot width', () => {
    const resolveLabelWidth = window.Components?.survival?.__testHooks?.resolveRiskTableLabelWidth;
    expect(typeof resolveLabelWidth).toBe('function');
    const compact = resolveLabelWidth({
      fontSize: 12,
      groups: [{ name: 'A', records: Array.from({ length: 12 }, () => ({})) }]
    });
    const publicationTable = resolveLabelWidth({
      fontSize: 12,
      groups: [{ name: 'Maintenance chemotherapy with extended treatment cohort', records: Array.from({ length: 12 }, () => ({})) }]
    });
    expect(publicationTable).toBeGreaterThan(compact);
    expect(publicationTable).toBeGreaterThan(150);
  });

  test('legacy payloads and recovery snapshots do not acquire new figure annotations on restore', async () => {
    const tabId = await selectSurvivalGraph();
    document.getElementById('survivalLoadExample')?.click();
    await waitForSurvivalOwner(tabId, () => (
      window.Components?.survival?.__getState?.()?.lastSummary?.series?.length || 0
    ) > 0);
    const survival = window.Components.survival;

    const legacyPayload = JSON.parse(JSON.stringify(survival.getPayload()));
    delete legacyPayload.config.showHazardRatios;
    delete legacyPayload.config.fitCoxModel;
    delete legacyPayload.config.showRiskTable;
    delete legacyPayload.config.showPlotStats;
    delete legacyPayload.config.showLegend;
    survival.loadFromPayload(legacyPayload, {
      tabId,
      source: 'legacy-survival-display-controls-test',
      skipDraw: true,
      skipInitialDraw: true
    });
    await waitForSurvivalOwner(tabId, () => (
      document.getElementById('survivalShowHazardRatios')?.checked === true
      && document.getElementById('survivalFitCox')?.checked === true
    ));
    expect(document.getElementById('survivalShowRiskTable').checked).toBe(false);
    expect(document.getElementById('survivalShowPlotStats').checked).toBe(false);
    expect(document.getElementById('survivalShowHazardRatios').checked).toBe(true);
    expect(document.getElementById('survivalFitCox').checked).toBe(true);
    expect(document.getElementById('survivalShowLegend').checked).toBe(true);

    const legacySnapshot = JSON.parse(JSON.stringify(survival.captureRuntimeState({
      tabId,
      reason: 'legacy-survival-runtime-capture-test'
    })));
    expect(legacySnapshot?.state?.controls).toBeTruthy();
    delete legacySnapshot.state.controls.showRiskTable;
    delete legacySnapshot.state.controls.showPlotStats;
    delete legacySnapshot.state.controls.showHazardRatios;
    delete legacySnapshot.state.controls.fitCoxModel;
    delete legacySnapshot.state.controls.showLegend;
    expect(survival.applyRuntimeState(legacySnapshot, {
      tabId,
      reason: 'legacy-survival-runtime-apply-test'
    })).toBe(true);
    await waitForSurvivalOwner(tabId, () => (
      document.getElementById('survivalShowHazardRatios')?.checked === true
      && document.getElementById('survivalFitCox')?.checked === true
    ));
    expect(document.getElementById('survivalShowRiskTable').checked).toBe(false);
    expect(document.getElementById('survivalShowPlotStats').checked).toBe(false);
    expect(document.getElementById('survivalShowHazardRatios').checked).toBe(true);
    expect(document.getElementById('survivalFitCox').checked).toBe(true);
    expect(document.getElementById('survivalShowLegend').checked).toBe(true);
  }, 30000);

});
