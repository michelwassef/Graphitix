const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');

const cases = [
  {
    type: 'hist',
    prepare: ['#histStatsDiagnosticsMode', 'normal-vs-lognormal'],
    setting: '#histStatsComparisonMode',
    value: 'ks',
    panels: ['#histStatsResults'],
    plot: '#histPlot svg'
  },
  {
    type: 'box',
    setting: '#boxStatsFamily',
    value: 'nonparametric',
    panels: ['#statsResults', '#statsTable'],
    plot: '#boxPlot svg'
  },
  {
    type: 'line',
    setting: '#lineStatType',
    value: 'spearman',
    panels: ['#lineStatsResults'],
    plot: '#linePlot svg'
  },
  {
    type: 'roc',
    prepare: ['#rocSinglePMethod', 'auto'],
    setting: '#rocSinglePMethod',
    value: 'asymptotic',
    panels: ['#rocStatsResults'],
    plot: '#rocPlot svg'
  },
  {
    type: 'survival',
    setting: '#survivalPairwiseCorrection',
    value: 'holm',
    panels: ['#survivalStatsSummary', '#survivalStatsLogRank', '#survivalStatsHazardRatios', '#survivalStatsCox'],
    plot: '#survivalPlot svg'
  },
  {
    type: 'pie',
    setting: '#pieStatsControl-2',
    value: 'g-test',
    panels: ['#pieStatsResults'],
    plot: '#piePlot svg'
  },
  {
    type: 'scatter',
    setting: '#scatterStatType',
    value: 'spearman',
    panels: ['#scatterStatsResults'],
    plot: '#scatterPlot svg'
  },
  {
    type: 'scatter',
    prepare: ['#scatterRegressionMode', 'linearThroughOrigin'],
    setting: '#scatterRegressionMode',
    value: 'linear',
    panels: ['#scatterStatsResults'],
    plot: '#scatterPlot svg',
    redraw: true
  }
];

async function settleComponent(page, type){
  await page.evaluate(async componentType => {
    const tab = window.Main.session.getActiveTab();
    await window.Components[componentType].draw({ tabId: tab.id, force: true, reason: 'stats-stale-panel-regression' });
    await window.Components[componentType].awaitReadyForSnapshot?.({
      tab,
      tabId: tab.id,
      reason: 'stats-stale-panel-regression',
      timeoutMs: 20_000
    });
  }, type);
}

async function waitForStablePresentation(page, scenario){
  await page.evaluate(async ({ panels, plot }) => {
    let previous = null;
    let stableFrames = 0;
    for(let frame = 0; frame < 120 && stableFrames < 6; frame += 1){
      await new Promise(resolve => requestAnimationFrame(resolve));
      const current = {
        svg: document.querySelector(plot),
        panels: panels.map(selector => {
          const target = document.querySelector(selector);
          return [target?.getBoundingClientRect().height ?? null, target?.textContent.trim().length ?? 0];
        })
      };
      const stable = previous
        && current.svg === previous.svg
        && current.panels.every((value, index) => value[0] === previous.panels[index][0] && value[1] === previous.panels[index][1]);
      stableFrames = stable ? stableFrames + 1 : 0;
      previous = current;
    }
    if(stableFrames < 6){
      throw new Error('Statistics presentation did not settle after calculation.');
    }
  }, scenario);
}

test('analysis setting changes clear stale results without redrawing report-only plots', async ({ page }) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1600, height: 1100 });

  for (const scenario of cases){
    await page.goto('/index.html');
    const component = COMPONENT_CATALOG.find(entry => entry.type === scenario.type);
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await settleComponent(page, scenario.type);

    if(scenario.prepare){
      await page.locator(scenario.prepare[0]).selectOption(scenario.prepare[1]);
      await settleComponent(page, scenario.type);
    }

    const calculate = page.locator(`#${scenario.type}ComputeStats`);
    await expect(calculate).toBeEnabled({ timeout: 20_000 });
    const initialSetting = await page.locator(scenario.setting).inputValue();
    await page.locator(scenario.setting).selectOption(scenario.value);
    await settleComponent(page, scenario.type);
    await expect(calculate).toHaveText('Calculate statistics');
    await page.locator(scenario.setting).selectOption(initialSetting);
    await settleComponent(page, scenario.type);
    await expect(calculate).toHaveText('Calculate statistics');
    await expect(calculate).toBeEnabled();
    await calculate.click();
    await page.waitForFunction(type => {
      const status = document.getElementById(`${type}StatsStatus`)?.textContent || '';
      return /up to date|calculated for the current|current for this data/i.test(status);
    }, scenario.type, { timeout: 35_000 });
    await page.evaluate(async componentType => {
      const tab = window.Main.session.getActiveTab();
      await window.Components[componentType].awaitReadyForSnapshot?.({
        tab,
        tabId: tab.id,
        reason: 'stats-setting-stale-panel-baseline',
        timeoutMs: 20_000
      });
    }, scenario.type);
    await waitForStablePresentation(page, scenario);

    const before = await page.evaluate(({ panels, plot }) => {
      window.__statsSettingInitialSvg = document.querySelector(plot);
      return {
        heights: panels.map(selector => document.querySelector(selector)?.getBoundingClientRect().height ?? null),
        content: panels.map(selector => document.querySelector(selector)?.textContent.trim().length ?? 0),
        hasSvg: !!window.__statsSettingInitialSvg
      };
    }, scenario);
    expect(before.heights.every(height => Number.isFinite(height) && height > 0), scenario.type).toBe(true);
    expect(before.content.every(length => length > 0), scenario.type).toBe(true);
    expect(before.hasSvg, scenario.type).toBe(true);

    await page.evaluate(type => {
      const component = window.Components[type];
      const draw = component.draw.bind(component);
      window.__statsSettingDrawCalls = [];
      component.draw = options => {
        window.__statsSettingDrawCalls.push(options || null);
        return draw(options);
      };
    }, scenario.type);

    await page.locator(scenario.setting).selectOption(scenario.value);
    await expect.poll(() => page.evaluate(panels => panels.every(selector =>
      !document.querySelector(selector)?.querySelector('table, .stats-table-card, .stats-report-panel')
    ), scenario.type === 'survival' ? scenario.panels.slice(1) : scenario.panels), { timeout: 5_000 }).toBe(true);

    const after = await page.evaluate(({ panels, plot }) => {
      const frames = [];
      return new Promise(resolve => {
        const sample = () => {
          frames.push(panels.map(selector => document.querySelector(selector)?.getBoundingClientRect().height ?? null));
          if(frames.length < 20){
            requestAnimationFrame(sample);
            return;
          }
          resolve({
            heights: panels.map(selector => document.querySelector(selector)?.getBoundingClientRect().height ?? null),
            content: panels.map(selector => document.querySelector(selector)?.textContent.trim().length ?? 0),
            stale: panels.map(selector => document.querySelector(selector)?.getAttribute('data-stats-stale') || null),
            sameSvg: document.querySelector(plot) === window.__statsSettingInitialSvg,
            drawCalls: window.__statsSettingDrawCalls,
            frameHeights: frames
          });
        };
        requestAnimationFrame(sample);
      });
    }, scenario);

    if(scenario.type !== 'survival'){
      expect(after.stale.every(value => value === 'true'), scenario.type).toBe(true);
      expect(after.content.every(length => length === 0), `${scenario.type}: ${JSON.stringify(after)}`).toBe(true);
      if(!scenario.redraw){
        expect(after.sameSvg, `${scenario.type} report-only setting: ${JSON.stringify(after.drawCalls)}`).toBe(true);
        expect(after.drawCalls, `${scenario.type} report-only setting must not schedule a plot draw`).toEqual([]);
      }
    }
    await expect(calculate).toBeEnabled();
    await expect(calculate).toHaveText('Recalculate statistics');

    await calculate.click();
    await page.waitForFunction(type => {
      const status = document.getElementById(`${type}StatsStatus`)?.textContent || '';
      return /up to date|calculated for the current|current for this data/i.test(status);
    }, scenario.type, { timeout: 35_000 });
    await expect.poll(() => page.evaluate(panels => panels.map(selector => (
      document.querySelector(selector)?.getAttribute('data-stats-stale') || null
    )), scenario.panels), { timeout: 5_000 }).toEqual(scenario.panels.map(() => null));
  }
});


// Exercise actual committed table changes, not a call to the scheduler itself.
// One representative analysis per manual component is sufficient to verify the
// shared policy; the scientific method contracts are tested independently.
for (const scenario of cases.filter((entry, index) => cases.findIndex(other => other.type === entry.type) === index)) {
  test(`${scenario.type}: established analysis follows edits and exclusions; settings require confirmation`, async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html');
    const component = COMPONENT_CATALOG.find(entry => entry.type === scenario.type);
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await settleComponent(page, scenario.type);
    if (scenario.prepare) {
      await page.locator(scenario.prepare[0]).selectOption(scenario.prepare[1]);
      await settleComponent(page, scenario.type);
    }
    const calculate = page.locator(`#${scenario.type}ComputeStats`);
    const automatic = calculate.locator('..').getByRole('checkbox', { name: 'Automatically recalculate when data change' });
    const policy = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      return Shared.componentLifecycle.statsCalculation.read(type, tab);
    }, scenario.type);
    const edit = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const hot = Components[type].__testHooks.getSession(tab.id).managers.hot;
      const rows = hot.getData();
      // All of these examples have at least one numeric observation below
      // their header. Keep categorical columns untouched.
      for (let r = 1; r < rows.length; r += 1) {
        const c = rows[r].findIndex((value, col) => value != null && String(value).trim() !== ''
          && Number.isFinite(Number(value)) && Number(value) > 1 && !Shared.hot.isCellExcluded(hot, r, col));
        if (c === -1) continue;
        hot.setDataAtCell(r, c, Number(rows[r][c]) + 1, 'edit');
        return { cell: [r, c], pending: Shared.componentLifecycle.statsCalculation.read(type, tab).pendingData };
      }
      throw new Error('Example has no editable numeric observation');
    }, scenario.type);
    await expect(automatic).toBeChecked();
    const { cell } = await edit();
    await settleComponent(page, scenario.type);
    await expect(calculate).toHaveText('Calculate statistics');
    expect((await policy()).hasCalculated).toBe(false);
    await calculate.click();
    await expect(calculate).toHaveText('Calculate statistics again', { timeout: 35_000 });
    expect((await edit()).pending).toBe(true);
    await expect(calculate).toHaveText('Calculate statistics again', { timeout: 35_000 });
    expect((await policy()).pendingData).toBe(false);
    const exclusionQueued = await page.evaluate(({type, cell}) => {
      const tab = Main.session.getActiveTab();
      const hot = Components[type].__testHooks.getSession(tab.id).managers.hot;
      hot.applyExclusions({rows: [], cols: [], cells: [cell]}, {silent: false, source: 'test-user-exclusion'});
      return Shared.componentLifecycle.statsCalculation.read(type, tab).pendingData;
    }, {type: scenario.type, cell});
    expect(exclusionQueued).toBe(true);
    await expect(calculate).toHaveText('Calculate statistics again', { timeout: 35_000 });
    // Scatter's diagnostic DataViews are consumers of the established analysis,
    // not independent permission to recalculate it.
    const scatterDiagnostics = () => page.evaluate(() => {
      const tab = Main.session.getActiveTab();
      const manager = Components.scatter.__testHooks.getSession(tab.id).managers.dataViews;
      return manager.getViews()
        .filter(view => ['scatter:residuals', 'scatter:residual-qq'].includes(view.computationKey))
        .map(view => ({ id: view.id, key: view.computationKey, stale: view.sourceDataStale === true }))
        .sort((a, b) => a.key.localeCompare(b.key));
    });
    const diagnostics = scenario.type === 'scatter' ? await scatterDiagnostics() : null;
    if (diagnostics) {
      expect(diagnostics.map(view => view.key)).toEqual(['scatter:residual-qq', 'scatter:residuals']);
      expect(diagnostics.every(view => !view.stale)).toBe(true);
    }
    await page.locator(scenario.setting).selectOption(scenario.value);
    await expect(calculate).toHaveText('Recalculate statistics');
    expect((await policy()).confirmationRequired).toBe(true);
    expect((await edit()).pending).toBe(false);
    await settleComponent(page, scenario.type);
    expect((await policy()).confirmationRequired).toBe(true);
    expect((await policy()).pendingData).toBe(false);
    await expect(calculate).toHaveText('Recalculate statistics');
    if (diagnostics) expect(await scatterDiagnostics()).toEqual(diagnostics.map(view => ({ ...view, stale: true })));
    await calculate.click();
    await expect(calculate).toHaveText('Calculate statistics again', { timeout: 35_000 });
    if (diagnostics) expect(await scatterDiagnostics()).toEqual(diagnostics);
    await automatic.uncheck();
    expect((await edit()).pending).toBe(false);
    await settleComponent(page, scenario.type);
    expect((await policy()).autoRecalculate).toBe(false);
    expect((await policy()).pendingData).toBe(false);
    await expect(calculate).toHaveText('Recalculate statistics');
    if (diagnostics) expect(await scatterDiagnostics()).toEqual(diagnostics.map(view => ({ ...view, stale: true })));
  });
}

test('Venn universe settings stay manual; established overlap analysis follows input changes', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  const component = COMPONENT_CATALOG.find(entry => entry.type === 'venn');
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await settleComponent(page, 'venn');
  const section = page.locator('#significanceSection');
  const universe = section.locator('#totalGenes');
  if (!(await universe.isVisible())) {
    await section.locator('summary').click({ timeout: 5_000 });
  }
  await expect(universe).toBeVisible({ timeout: 5_000 });
  const calculate = section.locator('#calcSignificance');
  await universe.fill('25000', { timeout: 5_000 });
  await expect(calculate).toHaveText('Calculate statistics');
  await calculate.click({ timeout: 5_000 });
  await expect(calculate).toHaveText('Calculate statistics again');
  await universe.fill('25001', { timeout: 5_000 });
  await expect(calculate).toHaveText('Recalculate statistics');
  await calculate.click({ timeout: 5_000 });
  await expect(calculate).toHaveText('Calculate statistics again');
  const queued = await page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const hot = Components.venn.__testHooks.getSession(tab.id).managers.hot;
    hot.setDataAtCell(1, 0, 'GRAPHITIX_TEST_GENE', 'edit');
    return Shared.componentLifecycle.statsCalculation.read('venn', tab).pendingData;
  });
  expect(queued).toBe(true);
  await expect(calculate).toHaveText('Calculate statistics again', { timeout: 15_000 });
});
