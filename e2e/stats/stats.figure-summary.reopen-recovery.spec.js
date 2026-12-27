const { test, expect } = require('@playwright/test');
const { expectToothGrowthTukeyReport } = require('../helpers/boxTukeyReport');
const {
  buildWorkspaceArchive,
  openWorkspaceArchiveBuffer,
  parseWorkspaceArchive
} = require('../helpers/archiveDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');

async function prepareBox(page){
  await openComponentFromWelcome(page, { type:'box', pageId:'boxPage' }, { first:true });
  await clickExpectedExampleButton(page, 'boxLoadExample');
  await expect(page.locator('#boxComputeStats')).toBeEnabled({ timeout:30_000 });
  await page.locator('#boxComputeStats').click();
  await expect(page.locator('#boxStatsStatus')).toContainText(/up to date/i, { timeout:60_000 });
  await page.locator('.workspace-page:not([hidden]) .stats-figure-summary-checkbox').last().check();
  await expect(page.locator('#boxPlot svg g[data-stats-figure-summary="1"]')).toHaveCount(1, { timeout:20_000 });
}

async function exportSummaryGeometry(page){
  return page.evaluate(() => {
    const svg = document.querySelector('#boxPlot svg');
    const xml = window.Shared?.exporter?.svgElementToXml?.(svg, 'stats-figure-summary-browser-export') || '';
    const parsed = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const summaryTitle = Array.from(parsed.querySelectorAll('text'))
      .find(node => /STATISTICS|STATISTICAL (?:ANALYSIS|SUMMARY)|ANALYSIS SUMMARY/i.test(node.textContent || '')) || null;
    return {
      count:summaryTitle ? 1 : 0,
      text:parsed.documentElement.textContent,
      hasDominantBaseline:!!summaryTitle?.hasAttribute('dominant-baseline'),
      hasExplicitY:Number.isFinite(Number(summaryTitle?.getAttribute('y'))),
      hasParentDy:!!summaryTitle?.hasAttribute('dy'),
      hasSummaryDataAttributes:Array.from(parsed.querySelectorAll('[data-stats-summary-role]')).length > 0
    };
  });
}

async function captureArchivePayload(page, snapshotKind, componentType = 'box'){
  const archive = await buildWorkspaceArchive(page, {
    scope:'workspace',
    snapshotKind,
    policyMode:snapshotKind === 'recovery' ? 'recovery' : 'manual-save',
    reason:`e2e-stats-figure-summary-${snapshotKind}`,
    compression:'STORE',
    useWorker:false
  });
  const parsed = await parseWorkspaceArchive(page, archive.base64, `${snapshotKind}.graph`);
  const component = parsed.session.tabs.find(tab => tab.type === componentType);
  return { meta:component?.payload?.meta || null, session:parsed.session, base64:archive.base64 };
}

async function prepareVennSummary(page, first){
  await openComponentFromWelcome(page, { type:'venn', pageId:'vennPage' }, { first });
  await clickExpectedExampleButton(page, 'sample');
  await page.waitForFunction(() => document.querySelector('#vennPage:not([hidden]) #stage [data-venn-trace-id]'));
  await page.locator('#significanceSection').evaluate(node => { node.open = true; });
  await page.locator('#totalGenes').fill('25000');
  await page.locator('#calcSignificance').click();
  await expect(page.locator('#significanceResults')).toContainText(/hypergeometric|overlap enrichment/i, { timeout:45_000 });
  const summary = page.locator('#vennPage:not([hidden]) .stats-figure-summary-checkbox').last();
  await expect(summary).toBeVisible({ timeout:30_000 });
  await summary.check();
  await expect(page.locator('#vennPage:not([hidden]) #stage g[data-stats-figure-summary="1"]')).toHaveCount(1, { timeout:30_000 });
  return page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
}

async function readVennGeometry(page){
  return page.evaluate(() => {
    const stage = document.querySelector('#vennPage:not([hidden]) #stage');
    const summary = stage?.querySelector('g[data-stats-figure-summary="1"]');
    if(!stage || !summary) return null;
    const root = stage.closest('#vennPage');
    const circles = [...stage.querySelectorAll('circle[data-venn-trace-id]')];
    const circleBottom = circles.reduce((bottom, node) => Math.max(bottom, node.getBoundingClientRect().bottom), 0);
    const summaryRect = summary.getBoundingClientRect();
    const inputPanel = root?.querySelector('#vennInputPanel') || null;
    const tablePanel = root?.querySelector('#vennTablePanel') || null;
    const numericMode = root?.querySelector('#vennNumericMode') || null;
    const graphFrame = root?.querySelector('#vennGraphPanel .svgbox') || null;
    const inputRect = inputPanel?.getBoundingClientRect?.() || null;
    const numericRect = numericMode?.getBoundingClientRect?.() || null;
    const graphRect = graphFrame?.getBoundingClientRect?.() || null;
    return {
      gap:summaryRect.top - circleBottom,
      circleBottom,
      circleDiameters:circles.map(node => node.getBoundingClientRect().width),
      summaryTop:summaryRect.top,
      summaryBottom:summaryRect.bottom,
      stageBottom:stage.getBoundingClientRect().bottom,
      tableFlexGrow:Number.parseFloat(getComputedStyle(tablePanel).flexGrow),
      numericBottomGap:inputRect && numericRect ? inputRect.bottom - numericRect.bottom : null,
      graphFrame:{ width:graphRect?.width || 0, height:graphRect?.height || 0 },
      reserve:Number(stage.dataset.statsFigureSummaryReserveBottom || 0),
      viewBox:String(stage.getAttribute('viewBox') || ''),
      baseViewBoxHeight:Number(stage.dataset.statsFigureSummaryBaseViewBoxHeight || 0),
      viewBoxHeight:Number(String(stage.getAttribute('viewBox') || '').trim().split(/[ ,]+/)[3] || 0)
    };
  });
}

async function prepareSpecializedSummary(page, type, config){
  await openComponentFromWelcome(page, { type, pageId:config.pageId }, { first:true });
  await clickExpectedExampleButton(page, config.example);
  if(config.compute){
    await expect(page.locator(config.compute)).toBeEnabled({ timeout:30_000 });
    await page.locator(config.compute).click();
    await expect(page.locator(config.status)).toContainText(/up to date/i, { timeout:60_000 });
  }else{
    await page.evaluate(componentType => window.Components?.[componentType]?.draw?.(), type);
  }
  const pageSelector = `#${config.pageId}:not([hidden])`;
  const summaryControl = page.locator(`${pageSelector} .stats-figure-summary-checkbox`).last();
  await expect(summaryControl).toBeVisible({ timeout:45_000 });
  if(!(await summaryControl.isChecked())) await summaryControl.check();
  await expect(page.locator(`${pageSelector} ${config.plot} g[data-stats-figure-summary="1"]`))
    .toHaveCount(1, { timeout:45_000 });
  const tabId = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
  await page.evaluate(async ({ type:componentType, tabId:ownerTabId }) => {
    await window.Components?.[componentType]?.awaitReadyForSnapshot?.({
      tabId:ownerTabId,
      timeoutMs:30_000,
      settleFrames:3
    });
  }, { type, tabId });
  return tabId;
}

async function readSpecializedGeometry(page, config){
  return page.evaluate(({ pageId, plot }) => {
    const pageRoot = document.querySelector(`#${pageId}:not([hidden])`);
    const svg = pageRoot?.querySelector?.(plot) || null;
    const summary = svg?.querySelector?.('g[data-stats-figure-summary="1"]') || null;
    if(!svg || !summary) return null;
    const svgRect = svg.getBoundingClientRect();
    const summaryRect = summary.getBoundingClientRect();
    const graphBottom = Array.from(svg.querySelectorAll('*'))
      .filter(node => node !== summary
        && !node.closest?.('g[data-stats-figure-summary="1"]')
        && !node.closest?.('defs,clipPath,mask,pattern'))
      .reduce((bottom, node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? Math.max(bottom, rect.bottom) : bottom;
      }, 0);
    const graphTop = Array.from(svg.querySelectorAll('*'))
      .filter(node => node !== summary
        && !node.closest?.('g[data-stats-figure-summary="1"]')
        && !node.closest?.('defs,clipPath,mask'))
      .reduce((top, node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? Math.min(top, rect.top) : top;
      }, Infinity);
    const graphLeft = Array.from(svg.querySelectorAll('*'))
      .filter(node => node !== summary
        && !node.closest?.('g[data-stats-figure-summary="1"]')
        && !node.closest?.('defs,clipPath,mask'))
      .reduce((left, node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? Math.min(left, rect.left) : left;
      }, Infinity);
    const graphRight = Array.from(svg.querySelectorAll('*'))
      .filter(node => node !== summary
        && !node.closest?.('g[data-stats-figure-summary="1"]')
        && !node.closest?.('defs,clipPath,mask'))
      .reduce((right, node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? Math.max(right, rect.right) : right;
      }, 0);
    return {
      gap:summaryRect.top - graphBottom,
      summaryInsideSvg:summaryRect.bottom <= svgRect.bottom + 2,
      svgRect:{top:svgRect.top, bottom:svgRect.bottom, height:svgRect.height},
      summaryRect:{top:summaryRect.top, bottom:summaryRect.bottom, height:summaryRect.height},
      graphTop,
      graphWidth:graphRight - graphLeft,
      graphHeight:graphBottom - graphTop,
      graphBottom,
      reserve:Number(svg.dataset.statsFigureSummaryReserveBottom || 0),
    };
  }, config);
}

async function installSummaryRecoverySampler(page, config){
  await page.addInitScript(({ type, plot, directSvg }) => {
    window.__statsSummaryRecoverySamples = [];
    window.__statsSummaryRecoverySamplingComplete = false;
    const requiredSamples = 8;
    let cacheRestored = false;
    const startedAt = performance.now();
    const sample = () => {
      if(performance.now() - startedAt > 20_000) return;
      if(cacheRestored){
        const svg = directSvg
          ? document.querySelector(plot)
          : document.querySelector(`${plot} svg`);
        if(svg){
          window.__statsSummaryRecoverySamples.push({
            summaryCount:svg.querySelectorAll('g[data-stats-figure-summary="1"]').length,
            at:performance.now() - startedAt
          });
          if(window.__statsSummaryRecoverySamples.length >= requiredSamples){
            window.__statsSummaryRecoverySamplingComplete = true;
          }
        }
      }
      requestAnimationFrame(sample);
    };
    window.addEventListener('graphitix:lifecycle-event', event => {
      const detail = event?.detail || {};
      if(detail.action === 'activate-complete'
        && detail.componentKey === type){
        cacheRestored = true;
      }
    });
    sample();
  }, config);
}

async function captureSpecializedRecoveryArchive(page, type){
  const archive = await buildWorkspaceArchive(page, {
    scope:'workspace',
    snapshotKind:'recovery',
    policyMode:'recovery',
    reason:`e2e-stats-figure-summary-${type}-recovery`,
    compression:'STORE',
    useWorker:false
  });
  const parsed = await parseWorkspaceArchive(page, archive.base64, 'recovery.graph');
  const tab = parsed.session.tabs.find(entry => entry.type === type) || null;
  const cache = tab?.archiveRenderCache || null;
  const rootState = cache?.svgRootState || null;
  const dataAttributes = rootState?.dataAttributes || {};
  return {
    base64:archive.base64,
    hasCache:!!cache,
    hasCanonicalViewport:!!(
      dataAttributes['data-graph-content-base-height']
      || dataAttributes['data-stats-figure-summary-base-height']
    )
  };
}

test('figure-summary toggle is serialized and projected after file reopen and recovery archive creation', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil:'domcontentloaded' });
  await prepareBox(page);
  const exported = await exportSummaryGeometry(page);
  expect(exported.count).toBeGreaterThan(0);
  expect(exported.hasDominantBaseline).toBe(false);
  expect(exported.hasExplicitY).toBe(true);
  expect(exported.hasParentDy).toBe(false);
  expect(exported.hasSummaryDataAttributes).toBe(false);
  expect(exported.text.replace(/\s+/g,'')).toContain('15comparisonsevaluated;individualresultsinthecompletestatisticalreport.');
  await expectToothGrowthTukeyReport(page);
  expect(exported.text).not.toContain('unavailable (invalid probability)');

  const manual = await captureArchivePayload(page, 'document-snapshot');
  const recovery = await captureArchivePayload(page, 'recovery');
  expect(manual.meta?.statsReporting?.figureSummaryEnabled).toBe(true);
  expect(recovery.meta?.statsReporting?.figureSummaryEnabled).toBe(true);

  await openWorkspaceArchiveBuffer(page, Buffer.from(manual.base64, 'base64'), {
    fileName:'stats-figure-summary-reopen.graph',
    componentType:'box',
    timeout:45_000
  });
  await expect(page.locator('#boxPage:not([hidden])')).toBeVisible({ timeout:45_000 });
  await expect(page.locator('.workspace-page:not([hidden]) .stats-figure-summary-checkbox').last()).toBeChecked({ timeout:30_000 });
  await expect(page.locator('#boxPlot svg g[data-stats-figure-summary="1"]')).toHaveCount(1, { timeout:30_000 });
  const reopenedSummary = await page.locator('#boxPlot svg g[data-stats-figure-summary="1"]').textContent();
  expect(reopenedSummary.replace(/\s+/g,'')).toContain('15comparisonsevaluated;individualresultsinthecompletestatisticalreport.');
  await expectToothGrowthTukeyReport(page);
  await expect(page.locator('#boxPlot svg g[data-stats-figure-summary="1"]')).not.toContainText('unavailable (invalid probability)');
  expect(issues.critical).toEqual([]);
});

test('Venn summary cache preserves graph-to-table spacing through recovery', async ({ page }) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil:'domcontentloaded' });

  const summaryTab = await prepareVennSummary(page, true);
  const plotStats = page.locator('#vennPage:not([hidden]) #vennShowPlotStats');
  await expect(plotStats).toBeEnabled({ timeout:30_000 });
  await plotStats.check();
  await expect(page.locator('#vennPage:not([hidden]) #stage [data-venn-plot-stats="1"]')).toHaveCount(1, { timeout:30_000 });
  const before = await readVennGeometry(page);
  expect(before?.gap).toBeLessThan(100);
  expect(before?.tableFlexGrow).toBeGreaterThanOrEqual(0.99);
  expect(before?.numericBottomGap).toBeLessThanOrEqual(14);

  const otherTab = await prepareVennSummary(page, false);
  await expect(page.locator('#vennPage:not([hidden]) #vennShowPlotStats')).not.toBeChecked();
  await expect(page.locator('#vennPage:not([hidden]) #stage [data-venn-plot-stats="1"]')).toHaveCount(0);
  await page.locator('#vennPage:not([hidden]) .stats-figure-summary-checkbox').last().uncheck();
  await expect(page.locator('#vennPage:not([hidden]) #stage g[data-stats-figure-summary="1"]')).toHaveCount(0);
  await page.locator(`.workspace-tab[data-tab-id="${summaryTab}"]`).click({ force:true });
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, summaryTab, { timeout:20_000 });
  await expect(page.locator('#vennPage:not([hidden]) #stage [data-venn-trace-id]')).toHaveCount(3, { timeout:30_000 });
  await page.evaluate(async tabId => {
    await window.Components?.venn?.awaitReadyForSnapshot?.({ tabId, timeoutMs:30_000, settleFrames:3 });
  }, summaryTab);

  const recovery = await captureArchivePayload(page, 'recovery', 'venn');
  await openWorkspaceArchiveBuffer(page, Buffer.from(recovery.base64, 'base64'), {
    fileName:'stats-figure-summary-venn-recovery.graph',
    componentType:'venn',
    timeout:45_000
  });
  await expect(page.locator('#vennPage:not([hidden])')).toBeVisible({ timeout:45_000 });

  const recoveredSummaryTab = await page.evaluate(() => {
    const tabs = window.Main?.session?.workspaceState?.tabs || [];
    // The first tab is the summary owner created above; the second Venn tab
    // deliberately has the feature disabled.
    return tabs.find(tab => tab.type === 'venn')?.id || null;
  });
  expect(recoveredSummaryTab).toBeTruthy();
  await page.locator(`.workspace-tab[data-tab-id="${recoveredSummaryTab}"]`).click({ force:true });
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, recoveredSummaryTab, { timeout:20_000 });
  await expect(page.locator('#vennPage:not([hidden]) .stats-figure-summary-checkbox').last()).toBeChecked({ timeout:30_000 });
  await expect(page.locator('#vennPage:not([hidden]) #vennShowPlotStats')).toBeChecked({ timeout:30_000 });
  await expect(page.locator('#vennPage:not([hidden]) #stage g[data-stats-figure-summary="1"]')).toHaveCount(1, { timeout:30_000 });
  await expect(page.locator('#vennPage:not([hidden]) #stage [data-venn-plot-stats="1"]')).toHaveCount(1, { timeout:30_000 });
  const after = await readVennGeometry(page);
  expect(after?.gap).toBeLessThan(100);
  expect(after?.summaryTop).toBeGreaterThanOrEqual(after?.circleBottom - 2);
  expect(after?.summaryBottom).toBeLessThanOrEqual(after?.stageBottom + 2);
  expect(after?.tableFlexGrow).toBeGreaterThanOrEqual(0.99);
  expect(after?.numericBottomGap).toBeLessThanOrEqual(14);
  expect(after?.graphFrame.width).toBeCloseTo(before.graphFrame.width, 0);
  expect(after?.graphFrame.height).toBeCloseTo(before.graphFrame.height, 0);
  expect(after?.circleDiameters).toHaveLength(before.circleDiameters.length);
  after.circleDiameters.forEach((diameter, index) => {
    expect(diameter).toBeCloseTo(before.circleDiameters[index], 0);
  });
  expect(otherTab).not.toBe(summaryTab);
  expect(issues.critical).toEqual([]);
});

for (const specialized of [
  { type:'scatter', pageId:'scatterPage', plot:'#scatterPlot svg', directSvg:true, example:'scatterLoadExample', compute:'#scatterComputeStats', status:'#scatterStatsStatus', recoverySampler:true },
  { type:'pie', pageId:'piePage', plot:'#piePlot svg', directSvg:true, example:'pieLoadExample', compute:'#pieComputeStats', status:'#pieStatsStatus', recoverySampler:true },
  { type:'heatmap', pageId:'heatmapPage', plot:'#heatmapSvg', example:'heatmapLoadExample' },
  { type:'surface', pageId:'surfacePage', plot:'#surfaceSvg', example:'surfaceLoadExample' }
]) {
  test(`${specialized.type} summary cache preserves graph-to-table spacing through recovery`, async ({ page }) => {
    test.setTimeout(180_000);
    const issues = registerIssueCollectors(page);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil:'domcontentloaded' });

    await prepareSpecializedSummary(page, specialized.type, specialized);
    const before = await readSpecializedGeometry(page, specialized);
    expect(before?.summaryInsideSvg).toBe(true);
    expect(before?.reserve).toBeGreaterThan(0);
    expect(before?.gap).toBeLessThan(160);

    const recovery = await captureSpecializedRecoveryArchive(page, specialized.type);
    expect(recovery.hasCache).toBe(true);
    if(['heatmap', 'surface'].includes(specialized.type)){
      expect(recovery.hasCanonicalViewport).toBe(true);
    }
    if(specialized.recoverySampler){
      await installSummaryRecoverySampler(page, specialized);
    }
    await openWorkspaceArchiveBuffer(page, Buffer.from(recovery.base64, 'base64'), {
      fileName:`${specialized.type}-stats-figure-summary-recovery.graph`,
      componentType:specialized.type,
      timeout:45_000
    });
    await expect(page.locator(`#${specialized.pageId}:not([hidden])`)).toBeVisible({ timeout:45_000 });
    await expect(page.locator(`#${specialized.pageId}:not([hidden]) .stats-figure-summary-checkbox`).last())
      .toBeChecked({ timeout:30_000 });
    await expect(page.locator(`#${specialized.pageId}:not([hidden]) ${specialized.plot} g[data-stats-figure-summary="1"]`))
      .toHaveCount(1, { timeout:45_000 });
    const after = await readSpecializedGeometry(page, specialized);
    expect(after?.summaryInsideSvg).toBe(true);
    expect(after?.reserve).toBeGreaterThan(0);
    expect(after?.gap).toBeLessThan(160);
    expect(after?.gap).toBeGreaterThanOrEqual(-2);
    if(specialized.type === 'heatmap'){
      // Heatmap remeasures text bounds after restore, so its viewBox origin can
      // move while the visible plot stays the same size.
      expect(Math.abs(after.graphWidth - before.graphWidth)).toBeLessThanOrEqual(2);
      expect(Math.abs(after.graphHeight - before.graphHeight)).toBeLessThanOrEqual(2);
    }
    if(specialized.recoverySampler){
      await page.waitForFunction(() => window.__statsSummaryRecoverySamplingComplete === true, null, { timeout:30_000 });
      const samples = await page.evaluate(() => ({
        cacheEventSeen:Array.isArray(window.__statsSummaryRecoverySamples)
          && window.__statsSummaryRecoverySamples.length > 0,
        emptyAfterCacheRestore:(window.__statsSummaryRecoverySamples || [])
          .filter(sample => sample.summaryCount === 0).length
      }));
      expect(samples.cacheEventSeen).toBe(true);
      expect(samples.emptyAfterCacheRestore).toBe(0);
    }
    expect(issues.critical).toEqual([]);
  });
}
