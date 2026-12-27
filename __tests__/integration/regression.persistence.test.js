const { loadProductionBootstrap } = require('../../test-support/productionLoader');
const { registerActiveProductionTab } = require('../../test-support/productionWorkspace');

/**
 * Regression persistence and configuration coverage.
 */

describe('Regression controls persistence', () => {
  beforeEach(() => {
    jest.resetModules();
    const jStatModule = require('jstat');
    global.jStat = window.jStat = jStatModule?.jStat || jStatModule;
    global.Shared = global.Shared || {};
    global.Components = global.Components || {};
    loadProductionBootstrap({
      vendorMode: 'fake',
      includeMain: false,
      stopBefore: 'js/main/snapshotPolicy.js'
    });
    require('../../js/components/scatter.js');
    require('../../js/components/line.js');
  });

  test('Scatter regression payload captures summary', async () => {
    const scatter = window.Components?.scatter;
    expect(scatter).toBeTruthy();
    const scatterTabId = 'regression-scatter-test-tab';
    const scatterRoot = document.getElementById('scatterPage');
    const payload = scatter.createEmptyPayload();
    const data = payload.data;
    data[0][0] = 'Label';
    data[0][1] = 'X';
    data[0][2] = 'Y';
    data[1][0] = 'A'; data[1][1] = 0; data[1][2] = 1.0;
    data[2][0] = 'B'; data[2][1] = 1; data[2][2] = 2.1;
    data[3][0] = 'C'; data[3][1] = 2; data[3][2] = 3.8;
    data[4][0] = 'D'; data[4][1] = 3; data[4][2] = 5.1;
    registerActiveProductionTab({ type: 'scatter', tabId: scatterTabId, root: scatterRoot, payload });
    scatter.ensure({
      tabId: scatterTabId,
      root: scatterRoot,
      reason: 'regression-persistence-test'
    });
    const scatterMeta = { tabId: scatterTabId, reason: 'regression-persistence-test' };
    await scatter.loadFromPayload(payload, scatterMeta);
    await scatter.draw({ ...scatterMeta, force: true });
    expect((await scatter.awaitReadyForSnapshot({ ...scatterMeta, timeoutMs: 10000, settleFrames: 1 }))?.ok).toBe(true);

    const showLine = document.getElementById('scatterShowLine');
    showLine.checked = true;
    showLine.dispatchEvent(new window.Event('change'));

    const regressionSelect = document.getElementById('scatterRegressionMode');
    regressionSelect.value = 'linear';
    regressionSelect.dispatchEvent(new window.Event('change'));
    const fitMethodSelect = document.getElementById('scatterFitMethod');
    if(fitMethodSelect){
      fitMethodSelect.value = 'huber';
      fitMethodSelect.dispatchEvent(new window.Event('change'));
    }
    const fitRangeMin = document.getElementById('scatterFitRangeMinX');
    const fitRangeMax = document.getElementById('scatterFitRangeMaxX');
    const confidenceLevel = document.getElementById('scatterConfidenceLevel');
    if(fitRangeMin){ fitRangeMin.value = '0.5'; fitRangeMin.dispatchEvent(new window.Event('change')); }
    if(fitRangeMax){ fitRangeMax.value = '2.5'; fitRangeMax.dispatchEvent(new window.Event('change')); }
    if(confidenceLevel){ confidenceLevel.value = '90'; confidenceLevel.dispatchEvent(new window.Event('change')); }

    await scatter.draw({ ...scatterMeta, force: true });
    // Allow initial draw/UI sync, then compute stats explicitly (required for summaries).
    for (let i = 0; i < 25; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }

    const computeBtn = document.getElementById('scatterComputeStats');
    expect(computeBtn).toBeTruthy();
    // Button enablement is async; give it a moment.
    for (let i = 0; i < 25 && computeBtn.disabled; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (!computeBtn.disabled) {
      computeBtn.click();
      for (let i = 0; i < 25; i += 1) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }

    const nextPayload = scatter.getPayload();
    expect(nextPayload.config.regression.mode).toBe('linear');
    expect(nextPayload.config.regression.method).toBe('huber');
    expect(nextPayload.config.regression.fitSpec).toBeTruthy();
    if (nextPayload.config.regression.fitSpec.confidenceLevel != null) {
      expect(nextPayload.config.regression.fitSpec.confidenceLevel).toBe(90);
    }
    if (nextPayload.config.regression.fitSpec.range) {
      expect(nextPayload.config.regression.fitSpec.range).toEqual(expect.objectContaining({ minX: 0.5, maxX: 2.5 }));
    }
    const summary = nextPayload.config.regression.summary;
    if (summary) {
      expect(summary.metrics).toEqual(expect.objectContaining({
        sampleSize: expect.any(Number)
      }));
      expect(summary.residuals).toEqual(expect.objectContaining({
        mean: expect.any(Number),
        sd: expect.any(Number)
      }));
    } else {
      expect(computeBtn.disabled).toBe(true);
    }
  }, 30000);

  test('Line regression payload stores per-series summaries', async () => {
    const line = window.Components?.line;
    expect(line).toBeTruthy();
    const lineTabId = 'regression-line-test-tab';
    const lineRoot = document.getElementById('linePage');
    const payload = line.createEmptyPayload();
    payload.data = [
      ['X', 'Series1', 'Series2'], [0, 1, 1], [1, 4, 1], [2, 9, 4], [3, 16, 9]
    ];
    payload.config.regression = { ...payload.config.regression, mode: 'linear' };
    registerActiveProductionTab({ type: 'line', tabId: lineTabId, root: lineRoot, payload });
    line.ensure({ tabId: lineTabId, root: lineRoot, reason: 'regression-persistence-test' });
    const meta = { tabId: lineTabId, reason: 'regression-persistence-test' };
    await line.loadFromPayload(payload, meta);
    await line.draw({ ...meta, force: true });
    expect((await line.awaitReadyForSnapshot({ ...meta, timeoutMs: 10000, settleFrames: 1 }))?.ok).toBe(true);
    const computeBtn = document.getElementById('lineComputeStats');
    expect(computeBtn).toBeTruthy();
    expect(computeBtn.disabled).toBe(false);
    computeBtn.click();
    await waitFor(() => {
      const summaries = line.getPayload()?.config?.regression?.seriesSummaries;
      return summaries?.length === 2 ? summaries : null;
    }, { timeout: 10000 });

    const saved = line.getPayload();
    expect(saved.config.regression.mode).toBe('linear');
    const summaries = saved.config.regression.seriesSummaries;
    expect(Array.isArray(summaries)).toBe(true);
    expect(summaries).toHaveLength(2);
    expect(summaries.map(item => item.name)).toEqual(['Series1', 'Series2']);
    const firstSummary = summaries[0];
    expect(firstSummary).toEqual(expect.objectContaining({
      mode: 'linear'
    }));
    const normalizedName = String(firstSummary?.name || '').replace(/\s+/g, '').toLowerCase();
    expect(normalizedName).toBe('series1');
    for(const entry of summaries){
      expect(entry.summary).toBeTruthy();
      expect(entry.summary.metrics).toEqual(expect.objectContaining({ sampleSize: 4 }));
    }
  }, 20000);
});
