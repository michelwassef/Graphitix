'use strict';

const { loadProductionBootstrap } = require('../../test-support/productionLoader');

jest.setTimeout(120000);

if(typeof window !== 'undefined' && window.SVGElement
  && typeof window.SVGElement.prototype.getBBox !== 'function'){
  window.SVGElement.prototype.getBBox = function getBBoxStub(){
    return { x: 0, y: 0, width: 1, height: 1 };
  };
}

async function flushAsyncWork(iterations = 20){
  for(let i = 0; i < iterations; i += 1){
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

async function waitFor(predicate, iterations = 500){
  for(let i = 0; i < iterations; i += 1){
    if(predicate()) return true;
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  return !!predicate();
}

async function waitForMs(predicate, timeoutMs = 15000){
  const deadline = Date.now() + timeoutMs;
  while(Date.now() < deadline){
    if(predicate()) return true;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return !!predicate();
}

function loadApp(component){
  delete window.Main;
  delete window.Components;
  delete window.Shared;
  if(globalThis !== window){
    delete globalThis.Shared;
  }
  jest.resetModules();
  loadProductionBootstrap({ vendorMode: 'fake', preloadComponents: [component] });
}

describe('workspace hidden Graph draw independence', () => {
  beforeEach(() => {
    const activeTab = window.Main?.session?.getActiveTab?.() || null;
    if(activeTab?.type && typeof window.Components?.[activeTab.type]?.disposeTab === 'function'){
      window.Components[activeTab.type].disposeTab(activeTab, {
        tabId: activeTab.id,
        reason: 'hidden-graph-test-reset'
      });
    }
  });

  test('ROC updates Statistics while Graph is hidden, keeps the live figure, and redraws on reveal', async () => {
    loadApp('roc');
    const maybe = window.Main?.tabs?.handleGraphSelection?.('roc', { reason: 'hidden-graph-roc-setup' });
    if(maybe && typeof maybe.then === 'function') await maybe;
    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      document.getElementById('duplicateEmpty')?.click();
    }
    await flushAsyncWork(4);
    const roc = window.Components?.roc;
    const session = window.Main.session;
    const tab = session.getActiveTab();
    const tabId = tab?.id || null;
    const root = document.querySelector('#rocPage:not([hidden])');
    expect(roc && tab && tabId && root).toBeTruthy();
    document.getElementById('rocLoadExample')?.click();
    expect(await waitFor(() => !!root.querySelector('#rocPlot svg path[data-series][d]'))).toBe(true);
    await flushAsyncWork(10);
    const method = root.querySelector('#rocSinglePMethod');
    expect(method).toBeTruthy();
    method.value = 'auto';
    method.dispatchEvent(new Event('change', { bubbles: true }));
    await flushAsyncWork(20);
    await roc.awaitReadyForSnapshot({ tab, tabId, reason: 'hidden-graph-roc-prepare', timeoutMs: 20000 });
    expect(root.querySelector('#rocComputeStats')?.disabled).toBe(false);
    expect(await session.setPanelVisibility(tab, 'graph', false)).toBe(true);
    await flushAsyncWork(6);
    const graphPanel = root.querySelector('#rocGraphPanel');
    const svgBefore = root.querySelector('#rocPlot svg');
    expect(graphPanel?.hasAttribute('data-workspace-graph-hidden')).toBe(true);
    expect(svgBefore).toBeTruthy();
    const beforeMarkup = svgBefore.outerHTML;
    const cursor = window.Shared.componentLifecycle.getLifecycleEventCursor();

    const calculate = root.querySelector('#rocComputeStats');
    expect(calculate).toBeTruthy();
    calculate.click();
    expect(await waitFor(() => /Calculated results are current|current for this data/i.test(root.querySelector('#rocStatsStatus')?.textContent || ''))).toBe(true);
    expect(await waitFor(() => {
      const panel = root.querySelector('#rocStatsResults');
      return !!panel
        && panel.getAttribute('data-stats-stale') !== 'true'
        && !!panel.querySelector('.stats-table-card, table, .stats-report-panel');
    })).toBe(true);
    expect(await waitFor(() => calculate.textContent.trim() === 'Calculate statistics again')).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(cursor)
      .some(event => event.componentKey === 'roc' && event.tabId === tabId && event.action === 'draw-settled'))).toBe(true);
    await flushAsyncWork(25);
    await roc.awaitReadyForSnapshot({ tab, tabId, reason: 'hidden-graph-roc-ready', timeoutMs: 20000 });
    expect(root.querySelector('#rocPlot svg')).toBe(svgBefore);
    expect(root.querySelector('#rocPlot svg').outerHTML).toBe(beforeMarkup);
    expect(root.querySelectorAll('[data-graph-frame-publication="suppressed"], [data-graph-frame-publication="staged"]')).toHaveLength(0);
    const hiddenEvents = window.Shared.componentLifecycle.getLifecycleEvents(cursor)
      .filter(event => event.componentKey === 'roc' && event.tabId === tabId && event.action === 'draw-settled');
    expect(hiddenEvents.some(event => event.details?.publication?.graphHiddenSuppressed === true)).toBe(true);
    expect(hiddenEvents.every(event => event.phase !== 'complete')).toBe(true);
    expect(window.Shared.componentLifecycle.canReuseOwnerDrawPublication(tab)).toBe(false);

    const revealCursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    expect(await session.setPanelVisibility(tab, 'graph', true)).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === 'roc' && event.tabId === tabId
        && event.action === 'draw-request' && event.reason === 'graph-panel-revealed'))).toBe(true);
    expect(await waitFor(() => root.querySelector('#rocPlot svg') && root.querySelector('#rocPlot svg') !== svgBefore)).toBe(true);
    await roc.awaitReadyForSnapshot({ tab, tabId, reason: 'hidden-graph-roc-revealed', timeoutMs: 20000 });
    await flushAsyncWork(15);
    expect(graphPanel?.hasAttribute('data-workspace-graph-hidden')).toBe(false);
    const revealedSvg = root.querySelector('#rocPlot svg');
    expect(revealedSvg).toBeTruthy();
    expect(revealedSvg.querySelector('path[data-series][d]')).toBeTruthy();
    expect(revealedSvg).not.toBe(svgBefore);
    expect(root.querySelectorAll('[data-graph-frame-publication="suppressed"], [data-graph-frame-publication="staged"]')).toHaveLength(0);
    expect(window.Shared.componentLifecycle.canReuseOwnerDrawPublication(tab)).toBe(true);
  });

  test('Heatmap updates Statistics for a hidden view edit without painting the hidden figure', async () => {
    loadApp('heatmap');
    const maybe = window.Main?.tabs?.handleGraphSelection?.('heatmap', { reason: 'hidden-graph-heatmap-setup' });
    if(maybe && typeof maybe.then === 'function') await maybe;
    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      document.getElementById('duplicateEmpty')?.click();
    }
    await flushAsyncWork(4);
    const heatmap = window.Components?.heatmap;
    const session = window.Main.session;
    const tab = session.getActiveTab();
    const tabId = tab?.id || null;
    const root = document.querySelector('#heatmapPage:not([hidden])');
    expect(heatmap && tab && tabId && root).toBeTruthy();
    root.querySelector('#heatmapLoadExample').click();
    expect(await waitFor(() => {
      const svg = root.querySelector('#heatmapSvg');
      return !!svg && svg.querySelectorAll('rect, path, text').length > 6;
    })).toBe(true);
    await flushAsyncWork(25);
    expect(await session.setPanelVisibility(tab, 'graph', false)).toBe(true);
    await flushAsyncWork(5);
    const graphPanel = root.querySelector('#heatmapGraphPanel');
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(true);
    const svgBefore = root.querySelector('#heatmapSvg');
    const markupBefore = svgBefore.outerHTML;
    const statsBefore = root.querySelector('#heatmapStatsContent').innerHTML;
    const cursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    const view = root.querySelector('#heatmapView');
    view.value = 'values';
    view.dispatchEvent(new Event('change', { bubbles: true }));
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(cursor)
      .some(event => event.componentKey === 'heatmap' && event.tabId === tabId
        && event.action === 'draw-settled'))).toBe(true);
    await flushAsyncWork(20);
    const hiddenEvents = window.Shared.componentLifecycle.getLifecycleEvents(cursor)
      .filter(event => event.componentKey === 'heatmap' && event.tabId === tabId && event.action === 'draw-settled');
    expect(hiddenEvents.some(event => event.details?.publication?.graphHiddenSuppressed === true)).toBe(true);
    expect(root.querySelector('#heatmapSvg')).toBe(svgBefore);
    expect(root.querySelector('#heatmapSvg').outerHTML).toBe(markupBefore);
    expect(root.querySelector('#heatmapStatsContent').innerHTML).not.toBe(statsBefore);
    expect(root.querySelector('#heatmapStatsContent').textContent.trim().length).toBeGreaterThan(0);
    expect(graphPanel.querySelectorAll('[data-graph-frame-publication]')).toHaveLength(0);

    const revealCursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    expect(await session.setPanelVisibility(tab, 'graph', true)).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === 'heatmap' && event.tabId === tabId
        && event.action === 'draw-request' && event.reason === 'graph-panel-revealed'))).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === 'heatmap' && event.tabId === tabId
        && event.action === 'draw-settled' && event.phase === 'complete'))).toBe(true);
    await flushAsyncWork(20);
    expect(root.querySelector('#heatmapSvg')).toBeTruthy();
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(false);
  });

  test('Venn calculates overlap statistics while Graph is hidden and redraws on reveal', async () => {
    loadApp('venn');
    const maybe = window.Main?.tabs?.handleGraphSelection?.('venn', { reason: 'hidden-graph-venn-setup' });
    if(maybe && typeof maybe.then === 'function') await maybe;
    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      document.getElementById('duplicateEmpty')?.click();
    }
    await flushAsyncWork(4);
    const venn = window.Components?.venn;
    const session = window.Main.session;
    const tab = session.getActiveTab();
    const tabId = tab?.id || null;
    const root = document.querySelector('#vennPage:not([hidden])');
    expect(venn && tab && tabId && root).toBeTruthy();
    expect(await waitFor(() => !!root.querySelector('#sample'))).toBe(true);
    root.querySelector('#sample').click();
    expect(await waitFor(() => {
      const stage = root.querySelector('#stage');
      return !!stage && stage.querySelectorAll('path, circle, text').length > 4;
    })).toBe(true);
    await flushAsyncWork(25);
    const total = root.querySelector('#totalGenes');
    expect(total).toBeTruthy();
    total.value = '100';
    total.dispatchEvent(new Event('input', { bubbles: true }));
    await flushAsyncWork(20);
    expect(await session.setPanelVisibility(tab, 'graph', false)).toBe(true);
    await flushAsyncWork(5);
    const graphPanel = root.querySelector('#vennGraphPanel');
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(true);
    const stageBefore = root.querySelector('#stage');
    const markupBefore = stageBefore.outerHTML;
    const cursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    const calculate = root.querySelector('#calcSignificance');
    expect(calculate?.disabled).toBe(false);
    calculate.click();
    expect(await waitFor(() => {
      const results = root.querySelector('#significanceResults');
      return !!results && results.getAttribute('data-stats-stale') !== 'true'
        && !!results.querySelector('table');
    })).toBe(true);
    await flushAsyncWork(25);
    const hiddenEvents = window.Shared.componentLifecycle.getLifecycleEvents(cursor)
      .filter(event => event.componentKey === 'venn' && event.tabId === tabId && event.action === 'draw-settled');
    expect(hiddenEvents.some(event => event.details?.publication?.graphHiddenSuppressed === true)).toBe(true);
    expect(hiddenEvents.every(event => event.phase !== 'complete')).toBe(true);
    expect(root.querySelector('#stage')).toBe(stageBefore);
    expect(root.querySelector('#stage').outerHTML).toBe(markupBefore);
    expect(graphPanel.querySelectorAll('[data-graph-frame-publication]')).toHaveLength(0);

    const revealCursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    expect(await session.setPanelVisibility(tab, 'graph', true)).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === 'venn' && event.tabId === tabId
        && event.action === 'draw-request' && event.reason === 'graph-panel-revealed'))).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === 'venn' && event.tabId === tabId
        && event.action === 'draw-settled' && event.phase === 'complete'))).toBe(true);
    await flushAsyncWork(15);
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(false);
    expect(root.querySelector('#stage')?.querySelectorAll('path, circle, text').length).toBeGreaterThan(4);
  });

  test.each([
    ['pie', 'pieLoadExample', '#piePlot svg', 'pieComputeStats', 'pieStatsStatus', 'pieStatsResults']
  ])('%s calculates Statistics while Graph is hidden without changing the live figure', async (component, loadId, selector, computeId, statusId, reportId) => {
    loadApp(component);
    const maybe = window.Main?.tabs?.handleGraphSelection?.(component, { reason: `hidden-graph-${component}-stats-setup` });
    if(maybe && typeof maybe.then === 'function') await maybe;
    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      document.getElementById('duplicateEmpty')?.click();
    }
    await flushAsyncWork(4);
    const session = window.Main.session;
    const tab = session.getActiveTab();
    const tabId = tab?.id || null;
    const root = document.querySelector(`#${component}Page:not([hidden])`);
    expect(root && tab && tabId).toBeTruthy();
    expect(await waitFor(() => !!root.querySelector(`#${loadId}`))).toBe(true);
    root.querySelector(`#${loadId}`).click();
    expect(await waitFor(() => {
      const plot = root.querySelector(selector);
      return !!plot && plot.childNodes.length > 0;
    })).toBe(true);
    await flushAsyncWork(25);
    expect(await session.setPanelVisibility(tab, 'graph', false)).toBe(true);
    await flushAsyncWork(5);
    const graphPanel = root.querySelector(`#${component}GraphPanel`);
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(true);
    const plotBefore = root.querySelector(selector);
    const markupBefore = plotBefore.outerHTML;
    const containerMarkupBefore = plotBefore.parentElement?.outerHTML || '';
    const svgBoxMarkupBefore = plotBefore.closest('.svgbox')?.outerHTML || '';
    const report = root.querySelector(`#${reportId}`);
    const reportBefore = report.innerHTML;
    const compute = root.querySelector(`#${computeId}`);
    expect(await waitFor(() => compute && compute.disabled === false)).toBe(true);
    compute.click();
    const completed = await waitForMs(() => {
      const status = root.querySelector(`#${statusId}`);
      const text = status?.textContent || '';
      return compute.disabled === false
        && /up to date|current|calculated/i.test(text)
        && /again/i.test(compute.textContent || '')
        && root.querySelector(`#${reportId}`).textContent.trim().length > 0;
    });
    if(!completed){
      throw new Error(JSON.stringify({
        component,
        button: compute.textContent,
        status: root.querySelector(`#${statusId}`)?.textContent,
        reportChanged: root.querySelector(`#${reportId}`).innerHTML !== reportBefore,
        reportText: root.querySelector(`#${reportId}`).textContent.slice(0, 120)
      }));
    }
    await flushAsyncWork(20);
    const plotHidden = root.querySelector(selector);
    expect(plotHidden).toBe(plotBefore);
    expect(plotHidden.outerHTML).toBe(markupBefore);
    expect(plotHidden.parentElement?.outerHTML || '').toBe(containerMarkupBefore);
    expect(plotHidden.closest('.svgbox')?.outerHTML || '').toBe(svgBoxMarkupBefore);
    expect(root.querySelector(`#${reportId}`).textContent.trim().length).toBeGreaterThan(0);
    expect(graphPanel.querySelectorAll('[data-graph-frame-publication="suppressed"], [data-graph-frame-publication="staged"]')).toHaveLength(0);
    expect(window.Shared.framePublication.getStagedCount({ component, tabId })).toBe(0);

    const revealCursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    expect(await session.setPanelVisibility(tab, 'graph', true)).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === component && event.tabId === tabId
        && event.action === 'draw-request' && event.reason === 'graph-panel-revealed'))).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === component && event.tabId === tabId
        && event.action === 'draw-settled' && event.phase === 'complete'))).toBe(true);
    await flushAsyncWork(15);
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(false);
    expect(root.querySelector(selector)?.childNodes.length).toBeGreaterThan(0);
  });

  test.each([
    ['box', 'boxLoadExample', '#boxPlot svg'],
    ['scatter', 'scatterLoadExample', '#scatterPlot svg'],
    ['line', 'lineLoadExample', '#linePlot svg'],
    ['hist', 'histLoadExample', '#histPlot svg'],
    ['pie', 'pieLoadExample', '#piePlot svg'],
    ['pca', 'pcaLoadExample', '#pcaPlot svg'],
    ['surface', 'surfaceLoadExample', '#surfaceSvg'],
    ['heatmap', 'heatmapLoadExample', '#heatmapSvg'],
    ['venn', 'sample', '#stage'],
    ['survival', 'survivalLoadExample', '#survivalPlot svg']
  ])('%s draw keeps the live figure intact while Graph is hidden and redraws on reveal', async (component, loadId, selector) => {
    loadApp(component);
    const maybe = window.Main?.tabs?.handleGraphSelection?.(component, {
      reason: `hidden-graph-${component}-setup`
    });
    if(maybe && typeof maybe.then === 'function') await maybe;
    const duplicatePrompt = document.getElementById('duplicatePrompt');
    if(duplicatePrompt && !duplicatePrompt.hasAttribute('hidden')){
      document.getElementById('duplicateEmpty')?.click();
    }
    await flushAsyncWork(4);
    const api = window.Components?.[component];
    const session = window.Main.session;
    const tab = session.getActiveTab();
    const tabId = tab?.id || null;
    const root = document.querySelector(`#${component}Page:not([hidden])`);
    expect(api && tab && tabId && root).toBeTruthy();
    expect(await waitFor(() => !!root.querySelector(`#${loadId}`))).toBe(true);
    root.querySelector(`#${loadId}`).click();
    expect(await waitFor(() => {
      const plot = root.querySelector(selector);
      return !!plot && plot.childNodes.length > 0;
    })).toBe(true);
    await flushAsyncWork(30);
    const graphPanel = root.querySelector(`#${component}GraphPanel`);
    expect(graphPanel).toBeTruthy();
    expect(await session.setPanelVisibility(tab, 'graph', false)).toBe(true);
    await flushAsyncWork(5);
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(true);

    const plotBefore = root.querySelector(selector);
    expect(plotBefore).toBeTruthy();
    const markupBefore = plotBefore.outerHTML;
    const containerMarkupBefore = plotBefore.parentElement?.outerHTML || '';
    const svgBoxMarkupBefore = plotBefore.closest('.svgbox')?.outerHTML || '';
    const cursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    await Promise.resolve(api.draw({
      tab,
      tabId,
      force: true,
      reason: `${component}-hidden-graph-contract`
    }));
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(cursor)
      .some(event => event.componentKey === component && event.tabId === tabId
        && event.action === 'draw-settled'))).toBe(true);
    await flushAsyncWork(5);
    const hiddenEvents = window.Shared.componentLifecycle.getLifecycleEvents(cursor)
      .filter(event => event.componentKey === component && event.tabId === tabId && event.action === 'draw-settled');
    expect(hiddenEvents.some(event => event.details?.publication?.graphHiddenSuppressed === true)).toBe(true);
    expect(hiddenEvents.every(event => event.phase !== 'complete')).toBe(true);
    const plotHidden = root.querySelector(selector);
    expect(plotHidden).toBe(plotBefore);
    expect(plotHidden.outerHTML).toBe(markupBefore);
    expect(plotHidden.parentElement?.outerHTML || '').toBe(containerMarkupBefore);
    expect(plotHidden.closest('.svgbox')?.outerHTML || '').toBe(svgBoxMarkupBefore);
    expect(graphPanel.querySelectorAll('[data-graph-frame-publication="suppressed"], [data-graph-frame-publication="staged"]')).toHaveLength(0);
    expect(window.Shared.framePublication.getStagedCount({ component, tabId })).toBe(0);

    const revealCursor = window.Shared.componentLifecycle.getLifecycleEventCursor();
    expect(await session.setPanelVisibility(tab, 'graph', true)).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === component && event.tabId === tabId
        && event.action === 'draw-request' && event.reason === 'graph-panel-revealed'))).toBe(true);
    expect(await waitFor(() => window.Shared.componentLifecycle.getLifecycleEvents(revealCursor)
      .some(event => event.componentKey === component && event.tabId === tabId
        && event.action === 'draw-settled' && event.phase === 'complete'))).toBe(true);
    await flushAsyncWork(15);
    expect(graphPanel.hasAttribute('data-workspace-graph-hidden')).toBe(false);
    const plotRevealed = root.querySelector(selector);
    expect(plotRevealed).toBeTruthy();
    expect(plotRevealed.childNodes.length).toBeGreaterThan(0);
    expect(graphPanel.querySelectorAll('[data-graph-frame-publication="suppressed"], [data-graph-frame-publication="staged"]')).toHaveLength(0);
    expect(window.Shared.componentLifecycle.canReuseOwnerDrawPublication(tab)).toBe(true);
  });
});
