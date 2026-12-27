'use strict';

const { loadProductionBootstrap } = require('../../test-support/productionLoader');

jest.setTimeout(120000);

async function flushAsyncWork(iterations = 20){
  for(let i = 0; i < iterations; i += 1){
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

async function waitFor(predicate, iterations = 400){
  for(let i = 0; i < iterations; i += 1){
    if(predicate()) return true;
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return !!predicate();
}

describe('ROC analysis-setting stale panel contract', () => {
  beforeEach(async () => {
    const previousRoc = window.Components?.roc || null;
    const previousTabs = window.Main?.session?.workspaceState?.tabs || [];
    if(previousRoc?.disposeTab){
      previousTabs.filter(tab => tab?.type === 'roc').forEach(tab => {
        previousRoc.disposeTab(tab, { tabId: tab.id, reason: 'roc-settings-stale-test-reset' });
      });
    }
    delete window.Main;
    delete window.Components;
    delete window.Shared;
    if(globalThis !== window){
      delete globalThis.Shared;
    }
    jest.resetModules();
    loadProductionBootstrap({ vendorMode: 'fake', preloadComponents: ['roc'] });
    const maybe = window.Main?.tabs?.handleGraphSelection?.('roc', { reason: 'roc-settings-stale-test-setup' });
    if(maybe && typeof maybe.then === 'function') await maybe;
    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      document.getElementById('duplicateEmpty')?.click();
    }
    await flushAsyncWork(4);
  });

  test('report-only and interval analysis-setting changes keep results stale and cleared until recalculation', async () => {
    const roc = window.Components?.roc;
    const tab = window.Main?.session?.getActiveTab?.();
    const tabId = tab?.id || null;
    const root = document.querySelector('#rocPage:not([hidden])');
    expect(roc && tab && tabId && root).toBeTruthy();
    document.getElementById('rocLoadExample')?.click();
    expect(await waitFor(() => !!root.querySelector('#rocPlot svg path[data-series][d]'))).toBe(true);
    await flushAsyncWork(10);
    const session = roc.__testHooks.getSession(tabId);
    expect(session).toBeTruthy();
    const policy = () => window.Shared.componentLifecycle.statsCalculation.read('roc', tab);
    const settle = async (reason) => {
      await flushAsyncWork(20);
      await roc.awaitReadyForSnapshot({ tab, tabId, reason, timeoutMs: 20000 });
      await flushAsyncWork(10);
    };
    const selectValue = (id, value) => {
      const field = root.querySelector(`#${id}`);
      expect(field).toBeTruthy();
      field.value = value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const calculate = () => root.querySelector('#rocComputeStats');
    const statsPanel = () => root.querySelector('#rocStatsResults');
    const statsPanelIsCurrent = () => {
      const panel = statsPanel();
      return !!panel
        && panel.getAttribute('data-stats-stale') !== 'true'
        && !!panel.querySelector('.stats-table-card, table, .stats-report-panel');
    };
    const expectStaleAndEmpty = () => {
      const panel = statsPanel();
      expect(panel).toBeTruthy();
      expect(panel.getAttribute('data-stats-stale')).toBe('true');
      expect(panel.querySelector('table, .stats-table-card, .stats-report-panel')).toBeNull();
      expect(panel.textContent.trim()).toBe('');
      expect(calculate()?.disabled).toBe(false);
      expect(calculate()?.textContent.trim()).toBe('Recalculate statistics');
    };

    selectValue('rocSinglePMethod', 'auto');
    await settle('roc-settings-stale-test-prepare');
    expect(calculate()?.disabled).toBe(false);
    calculate().click();
    expect(await waitFor(() => /Calculated results are current|current for this data/i.test(root.querySelector('#rocStatsStatus')?.textContent || ''))).toBe(true);
    expect(await waitFor(statsPanelIsCurrent)).toBe(true);
    expect(await waitFor(() => calculate()?.textContent.trim() === 'Calculate statistics again')).toBe(true);
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: false });
    expect(session.results?.singleCurveInference).toBeTruthy();
    const initialSvg = root.querySelector('#rocPlot svg');
    expect(initialSvg).toBeTruthy();

    // Presentation redraws keep current results intact.
    await roc.draw({ tab, tabId, force: true, reason: 'roc-settings-stale-test-current-redraw' });
    await settle('roc-settings-stale-test-current-redraw');
    expect(statsPanelIsCurrent()).toBe(true);
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: false });
    expect(calculate()?.textContent.trim()).toBe('Calculate statistics again');
    const currentSvg = root.querySelector('#rocPlot svg');
    expect(currentSvg).toBeTruthy();

    // Report-only single-curve test method: no plot redraw, results stay stale and cleared.
    selectValue('rocSinglePMethod', 'asymptotic');
    await settle('roc-settings-stale-test-report-only');
    expect(root.querySelector('#rocPlot svg')).toBe(currentSvg);
    expectStaleAndEmpty();
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: true });
    expect(session.results?.singleCurveInference).toBeNull();
    expect(session.state?.analysisSignature || '').toBe('');
    expect(session.state?.statsPanelSignature || '').toBe('');

    // A forced presentation redraw while confirmation is pending updates the plot
    // but must not republish calculated results as current.
    await roc.draw({ tab, tabId, force: true, reason: 'roc-settings-stale-test-forced-draw' });
    await settle('roc-settings-stale-test-forced-draw');
    expect(root.querySelector('#rocPlot svg')).toBeTruthy();
    expect(session.state?.analysisSignature || '').toBeTruthy();
    expect(session.state?.statsPanelSignature || '').toBe('');
    expectStaleAndEmpty();
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: true });
    expect(session.results?.singleCurveInference).toBeNull();

    calculate().click();
    expect(await waitFor(statsPanelIsCurrent)).toBe(true);
    expect(await waitFor(() => calculate()?.textContent.trim() === 'Calculate statistics again')).toBe(true);
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: false });

    // Interval settings change estimates and plot presentation. The draw must refresh
    // estimates without republishing the stale results panel.
    selectValue('rocRateCiMethod', 'wilson-brown');
    expect(await waitFor(() => roc.__testHooks.currentCurveEstimates(session)?.curves?.[0]?.rateCiMethod === 'wilson-brown')).toBe(true);
    const estimates = roc.__testHooks.currentCurveEstimates(session);
    expect(session.state?.analysisSignature).toBe(estimates?.signature);
    expect(session.state?.statsPanelSignature || '').toBe('');
    expect(session.results?.singleCurveInference).toBeNull();
    expect(estimates?.curves?.[0]?.pVal ?? null).toBeNull();
    expectStaleAndEmpty();
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: true });

    calculate().click();
    expect(await waitFor(statsPanelIsCurrent)).toBe(true);
    expect(await waitFor(() => calculate()?.textContent.trim() === 'Calculate statistics again')).toBe(true);
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: false });

    // Reopening a saved stale result keeps the panel stale and empty until recalculation.
    const legacyModelPayload = roc.getPayload({ tabId });
    expect(legacyModelPayload?.stats?.resultsModel).toBeTruthy();
    expect(legacyModelPayload?.stats?.reportModel).toBeTruthy();
    selectValue('rocSinglePMethod', 'exact');
    await settle('roc-settings-stale-test-save-stale');
    expectStaleAndEmpty();
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: true });
    const savedStalePayload = roc.getPayload({ tabId });
    expect(savedStalePayload?.stats?.resultsModel).toBeNull();
    expect(savedStalePayload?.stats?.reportModel).toBeNull();
    expect(roc.loadFromPayload(savedStalePayload, { tabId, source: 'roc-settings-stale-test-reopen' })).toBe(true);
    await settle('roc-settings-stale-test-reopen');
    expectStaleAndEmpty();
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: true });

    // A legacy stale archive with a saved panel model must also clear the owner copies.
    expect(roc.loadFromPayload(legacyModelPayload, { tabId, source: 'roc-settings-stale-test-legacy-reopen' })).toBe(true);
    await settle('roc-settings-stale-test-legacy-reopen');
    expectStaleAndEmpty();
    expect(policy()).toMatchObject({ hasCalculated: true, confirmationRequired: true });
    const reopenedPayload = roc.getPayload({ tabId });
    expect(reopenedPayload?.stats?.statsPanelSignature || '').toBe('');
    expect(reopenedPayload?.stats?.resultsModel).toBeNull();
    expect(reopenedPayload?.stats?.reportModel).toBeNull();
    expect(reopenedPayload?.stats?.singleCurveInference).toBeNull();
    expect(reopenedPayload?.stats?.curveEstimates?.signature || '').toBe(reopenedPayload?.stats?.analysisSignature || '');
    expect(reopenedPayload?.stats?.curveEstimates?.curves?.[0]?.pVal ?? null).toBeNull();
  });
});
