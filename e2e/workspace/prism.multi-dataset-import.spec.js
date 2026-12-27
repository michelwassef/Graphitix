const path = require('path');
const fs = require('fs');
const zlib = require('node:zlib');
const { test, expect } = require('@playwright/test');
const JSZip = require('../../libs/jszip.min.js');
const prismBinary = require('../../js/shared/prismBinary.js');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { activateToolbarSection, activateTab } = require('../helpers/uiDriver');
const { buildWorkspaceArchive, parseWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');

const expectedTabs = [
    { title: 'Grouped: Entering replicate data', type: 'box' },
    { title: 'XY: Entering replicate data', type: 'scatter' },
    { title: 'Data 6', type: 'scatter' },
    { title: 'Survival: Two groups', type: 'survival' },
    { title: 'Data - missing columns', type: 'line' },
    { title: 'Data 6 #2', type: 'scatter' }
  ];
const expectedPzfxTabs = [
  ...expectedTabs.slice(0, 2),
  { title: 'XY: Entering replicate data #2', type: 'scatter' },
  { title: 'XY: Entering replicate data #3', type: 'scatter' },
  ...expectedTabs.slice(2)
];
const prismV1SingleFixtures = [
  { file: 'box-chart.prism', type: 'box' },
  { file: 'column.pzfx', type: 'box' },
  { file: 'example-file-line.prism', type: 'line' },
  { file: 'example-file-line-y-axis.prism', type: 'line' },
  { file: 'example-file-line-y-axis2.prism', type: 'line' },
  { file: 'example-file-prism10-axis-thickness-0.5.prism', type: 'box' },
  { file: 'example-file-prism10-test.prism', type: 'box' },
  { file: 'example-file-prism10.prism', type: 'box' },
  { file: 'example-file-scatter-axes-titles.prism', type: 'scatter' },
  { file: 'example-file-scatter.prism', type: 'scatter' },
  { file: 'individual-chart.prism', type: 'box' },
  { file: 'parts_of_whole.pzfx', type: 'pie' },
  { file: 'pie-chart.prism', type: 'pie' },
  { file: 'survival-graph.prism', type: 'survival' },
  { file: 'survival.pzfx', type: 'survival' },
  { file: 'test.prism', type: 'scatter' },
  { file: 'violin-chart.prism', type: 'box' },
  { file: 'violin-chart2.prism', type: 'box' },
  { file: 'x_y_no_rep.pzfx', type: 'scatter' }
];
// Independent regression oracle: the Dec 2 native export calibration is
// expressed in CSS pixels, not the former typographic-point width.
const prismThicknessToCssPixels = points => points === 0
  ? 0
  : 0.9576 * points + 0.9592;

test('keeps dismissal visible while scrolling a long Prism import report', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 585 });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const fixture = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism', 'v1', 'column.pzfx');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const notice = page.getByRole('region', { name: 'Prism import notice' });
  await expect(notice).toBeVisible({ timeout: 40_000 });
  await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    const limitations = Array.from({ length: 38 }, (_, index) => (
      `Table ${index + 1}: This view cannot be represented in Graphitix.`
    ));
    const fidelity = window.Shared.prismFidelityDetails;
    fidelity.publishImportNotice([tab], limitations);
    fidelity.sync(tab);
  });
  const details = notice.locator('.prism-import-notice__details');
  const dismiss = notice.getByRole('button', { name: 'Dismiss Prism import notice' });
  const lastDetail = details.getByText(/^Table 38:/);
  await expect(details).toBeHidden();
  await notice.getByRole('button', { name: 'Show details' }).click();
  await lastDetail.scrollIntoViewIfNeeded();
  await expect(lastDetail).toBeInViewport({ ratio: 1 });
  await expect(dismiss).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('grid', { name: 'Box data table' })).toBeVisible();
  await notice.getByRole('button', { name: 'Hide details' }).click();
  await expect(details).toBeHidden();
  await dismiss.click();
  await expect(notice).toHaveCount(0);
});

test('Prism import notice is non-modal, collapsed by default and isolated by import', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const dialogs = [];
  page.on('dialog', async dialog => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  const input = page.locator('#welcomeGraphFileInput');
  const notice = page.getByRole('region', { name: 'Prism import notice' });
  const details = notice.locator('.prism-import-notice__details');
  const welcome = page.getByRole('tab', { name: 'Welcome', exact: true });
  const fixture = name => path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism', 'v1', name);
  const activeId = () => page.evaluate(() => window.Main.session.workspaceState.activeTabId);
  const openTab = id => page.locator(`#workspaceTabsList [data-tab-id="${id}"]`).click();

  await input.setInputFiles(fixture('column.pzfx'));
  await expect(notice).toBeVisible({ timeout: 40_000 });
  await expect(notice.getByText('Prism import is experimental', { exact: true })).toBeVisible();
  await expect(details).toBeHidden();
  await expect(notice.getByRole('button', { name: 'Show details' })).toHaveAttribute('aria-expanded', 'false');
  const first = await activeId();
  await notice.getByRole('button', { name: 'Show details' }).click();
  await expect(details).toBeVisible();
  await expect(details).toContainText('Only mapped changes can be saved back');
  await expect(notice.getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');
  await welcome.click();
  await expect(notice).toHaveCount(0);
  await openTab(first);
  await expect(details).toBeVisible();
  await notice.getByRole('button', { name: 'Dismiss Prism import notice' }).click();
  await expect(notice).toHaveCount(0);

  await welcome.click();
  await input.setInputFiles(fixture('box-chart.prism'));
  await expect(notice).toBeVisible({ timeout: 40_000 });
  await expect(details).toBeHidden();
  const second = await activeId();
  expect(second).not.toBe(first);
  await openTab(first);
  await expect(notice).toHaveCount(0);
  await openTab(second);
  await expect(notice).toBeVisible();
  await expect(details).toBeHidden();
  expect(dialogs).toEqual([]);
});

test('imports Prism marker styles for the matching condition and axis thickness', async ({ page }) => {
  test.setTimeout(90_000);
  const prismPath = path.join(
    __dirname,
    '..',
    '..',
    '__tests__',
    'fixtures',
    'prism-binary',
    'v10',
    'controlled',
    'individual-red-square.prism'
  );
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles(prismPath);

  await expect.poll(() => page.evaluate(() => {
    const tabs = window.Main?.session?.workspaceState?.tabs || [];
    return tabs.filter(tab => !tab.isWelcome).map(tab => tab.type);
  }), { timeout: 80_000 }).toEqual(['box']);

  const tabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.();
    const svg = document.querySelector('#boxPlot svg');
    const plotWidth = Number(svg?.dataset?.cartesianPlotWidth);
    const plotHeight = Number(svg?.dataset?.cartesianPlotHeight);
    return document.querySelector('#boxGraphType')?.value === 'strip'
      && state?.pointStyles?.[2]?.shape === 'square'
      && state?.pointStyles?.[2]?.fill === '#ff0000'
      && state?.pointStyles?.[2]?.stroke === '#000000'
      && state?.pointStyles?.[2]?.size === 3
      && Math.abs(plotWidth - 128) < 1
      && Math.abs(plotHeight - 192) < 1;
  }, null, { timeout: 30_000 });

  const imported = await page.evaluate(tabId => {
    const state = window.Components?.box?.__getState?.();
    const svg = document.querySelector('#boxPlot svg');
    const markers = [0, 1, 2].map(index => {
      const group = svg?.querySelector(`g[data-export-layer="box-points"][data-trace="${index}"]`);
      const marker = group?.querySelector('circle:not([data-point-proxy="1"]), rect:not([data-point-proxy="1"]), path:not([data-point-proxy="1"])');
      return marker ? {
        tag: marker.tagName.toLowerCase(),
        fill: marker.getAttribute('fill'),
        stroke: marker.getAttribute('stroke'),
        size: Number(marker.getAttribute('data-point-size'))
      } : null;
    });
    const axisLines = Array.from(svg?.querySelectorAll('[data-box-primary-axis]') || []);
    return {
      pointStyles: state?.pointStyles || {},
      axisStrokeWidth: state?.axisSettings?.strokeWidth,
      axisLineWidths: axisLines.map(line => Number(line.getAttribute('stroke-width'))),
      plotWidth: Number(svg?.dataset?.cartesianPlotWidth),
      plotHeight: Number(svg?.dataset?.cartesianPlotHeight),
      fonts: window.Shared?.fontControls?.exportScopeStyles?.('box', { tabId }) || {},
      markers
    };
  }, tabId);

  expect(imported.pointStyles[0]).toMatchObject({ shape: 'circle', fill: '#000000', size: 3, sizeMode: 'manual' });
  expect(imported.pointStyles[1]).toMatchObject({ shape: 'circle', fill: '#000000', size: 3, sizeMode: 'manual' });
  expect(imported.pointStyles[2]).toMatchObject({ shape: 'square', fill: '#ff0000', stroke: '#000000', size: 3, sizeMode: 'manual' });
  expect(imported.axisStrokeWidth).toBeCloseTo(prismThicknessToCssPixels(1), 3);
  expect(imported.axisLineWidths).toHaveLength(2);
  imported.axisLineWidths.forEach(width => expect(width).toBeCloseTo(prismThicknessToCssPixels(1), 3));
  expect(imported.fonts.graphTitle).toMatchObject({ fontSize: '14pt' });
  expect(imported.fonts.xTitle).toMatchObject({ fontSize: '12pt' });
  expect(imported.fonts.yTitle).toMatchObject({ fontSize: '12pt' });
  expect(imported.plotWidth).toBeCloseTo(128, 0);
  expect(imported.plotHeight).toBeCloseTo(192, 0);
  expect(imported.markers[0]).toMatchObject({ tag: 'circle', fill: '#000000' });
  expect(imported.markers[1]).toMatchObject({ tag: 'circle', fill: '#000000' });
  expect(imported.markers[2]).toMatchObject({ tag: 'rect', fill: '#ff0000', stroke: '#000000' });
  expect(imported.markers.map(marker => marker.size)).toEqual([6, 6, 6]);
});

test('applies Prism tick intervals to Line without forcing automatic axis bounds', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'line-graph-yaxis-range-probe.prism', 'line');
  await page.waitForFunction(id => {
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && session?.state?.controls?.yMin === '220'
      && session?.state?.controls?.yMax === '380'
      && session?.state?.axisSettings?.y?.tickStart === 220
      && window.Components?.line?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id);
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    const renderedYTicks = Array.from(root?.querySelectorAll('#lineSvg [data-font-role="yTick"]') || [])
      .map(node => node.textContent?.trim() || '');
    return {
      controls: session?.state?.controls || {},
      axis: session?.state?.axisSettings || {},
      payload: tab?.payload?.config || {},
      renderedYTicks
    };
  }, tabId);
  expect(imported.controls).toMatchObject({ xMin: '', xMax: '', yMin: '220', yMax: '380' });
  expect(imported.axis.x.tickInterval).toBe(2);
  expect(imported.axis.y.tickInterval).toBe(40);
  expect(imported.axis.y.tickStart).toBe(220);
  expect(imported.payload).toMatchObject({ xMin: '', xMax: '', yMin: '220', yMax: '380' });
  expect(imported.payload.axis).toMatchObject({ tickIntervalX: 2, tickIntervalY: 40, tickStartY: 220 });
  expect(imported.renderedYTicks).toEqual(['220', '260', '300', '340', '380']);
});

test('renders Prism saved automatic axis bounds without converting them to manual limits', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'line-graph.prism', 'line');
  await page.waitForFunction(id => {
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    const ticks = Array.from(root?.querySelectorAll('#lineSvg [data-font-role="yTick"]') || [])
      .map(node => node.textContent?.trim() || '');
    return window.Main?.session?.workspaceState?.activeTabId === id
      && session?.state?.axisSettings?.y?.autoRangeHint?.min === 200
      && session?.state?.axisSettings?.y?.autoRangeHint?.max === 400
      && ticks.length > 0
      && window.Components?.line?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id);
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    return {
      controls: session?.state?.controls || {},
      hint: session?.state?.axisSettings?.y?.autoRangeHint || null,
      payloadAxis: tab?.payload?.config?.axis || {},
      labels: session?.state?.labels || {},
      payloadLabels: {
        title: tab?.payload?.config?.title,
        x: tab?.payload?.config?.xLabel,
        y: tab?.payload?.config?.yLabel,
        inference: tab?.payload?.config?.axisLabelInference
      },
      renderedLabels: {
        title: root?.querySelector('#lineSvg [data-font-role="graphTitle"]')?.textContent?.trim() || '',
        x: root?.querySelector('#lineSvg [data-font-role="xTitle"]')?.textContent?.trim() || '',
        y: root?.querySelector('#lineSvg [data-font-role="yTitle"]')?.textContent?.trim() || ''
      },
      renderedYTicks: Array.from(root?.querySelectorAll('#lineSvg [data-font-role="yTick"]') || [])
        .map(node => node.textContent?.trim() || '')
    };
  }, tabId);

  expect(imported.controls).toMatchObject({ xMin: '', xMax: '', yMin: '', yMax: '' });
  expect(imported.hint).toEqual({ min: 200, max: 400, tickInterval: 50, tickStart: 200 });
  expect(imported.payloadAxis.autoRangeHintY).toEqual(imported.hint);
  expect(imported.renderedYTicks).toEqual(['200', '250', '300', '350', '400']);
  const sourceLabels = { title: 'Data 1', x: 'Study day', y: 'YTitle' };
  expect(imported.labels).toMatchObject({ ...sourceLabels, axisLabelInference: { x: false, y: false } });
  expect(imported.payloadLabels).toMatchObject({ ...sourceLabels, inference: { x: false, y: false } });
  expect(imported.renderedLabels).toEqual(sourceLabels);

  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  await page.waitForFunction(() => {
    const tab = window.Main?.session?.getActiveTab?.() || null;
    const root = tab ? window.Shared?.workspaceTabs?.getMountedRoot?.(tab.id, 'line') : null;
    return tab?.type === 'line'
      && !!root?.querySelector('#lineSvg')
      && window.Components?.line?.isIdleForSnapshot?.() === true;
  }, { timeout: 30_000 });
  const reopened = await page.evaluate(() => {
    const tab = window.Main?.session?.getActiveTab?.() || null;
    const session = tab ? window.Components?.line?.__testHooks?.getSession?.(tab.id) || null : null;
    const root = tab ? window.Shared?.workspaceTabs?.getMountedRoot?.(tab.id, 'line') || null : null;
    return {
      labels: session?.state?.labels || {},
      payload: tab?.payload?.config || {},
      rendered: {
        title: root?.querySelector('#lineSvg [data-font-role="graphTitle"]')?.textContent?.trim() || '',
        x: root?.querySelector('#lineSvg [data-font-role="xTitle"]')?.textContent?.trim() || '',
        y: root?.querySelector('#lineSvg [data-font-role="yTitle"]')?.textContent?.trim() || ''
      }
    };
  });
  expect(reopened.labels).toMatchObject({ ...sourceLabels, axisLabelInference: { x: false, y: false } });
  expect(reopened.payload).toMatchObject({ title: 'Data 1', xLabel: 'Study day', yLabel: 'YTitle', axisLabelInference: { x: false, y: false } });
  expect(reopened.rendered).toEqual(sourceLabels);
});

test('renders saved automatic Prism axes in Scatter, Box and Survival', async ({ browser }) => {
  test.setTimeout(150_000);
  const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT || 4173}`;

  let page = await browser.newPage({ baseURL });
  const scatterTabId = await importControlledFixture(page, 'scatter-graph.prism', 'scatter');
  await page.waitForFunction(id => {
    const session = window.Components?.scatter?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'scatter') || null;
    return session?.state?.axisSettings?.y?.autoRangeHint?.min === 200
      && root?.querySelector('#scatterPlot #scatterSvg [data-font-role="yTick"]')
      && window.Components?.scatter?.isIdleForSnapshot?.() === true;
  }, scatterTabId, { timeout: 30_000 });
  const scatter = await page.evaluate(id => {
    const session = window.Components?.scatter?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'scatter') || null;
    return {
      axis: session?.state?.axisSettings || {},
      yTicks: Array.from(root?.querySelectorAll('#scatterPlot #scatterSvg [data-font-role="yTick"]') || [])
        .map(node => node.textContent?.trim() || '')
    };
  }, scatterTabId);
  expect(scatter.axis.y.autoRangeHint).toEqual({ min: 200, max: 400, tickInterval: 50, tickStart: 200 });
  expect(scatter.yTicks).toEqual(['200', '250', '300', '350', '400']);
  await page.close();

  page = await browser.newPage({ baseURL });
  const boxTabId = await importControlledFixture(page, 'individual-baseline-boxplot.prism', 'box');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    return window.Components?.box?.__getState?.()?.axisSettings?.y?.autoRangeHint?.max === 10
      && root?.querySelector('#boxPlot [data-font-role="yTick"]')
      && window.Components?.box?.isIdleForSnapshot?.() === true;
  }, boxTabId, { timeout: 30_000 });
  const box = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    return {
      axis: window.Components?.box?.__getState?.()?.axisSettings || {},
      yTicks: Array.from(root?.querySelectorAll('#boxPlot [data-font-role="yTick"]') || [])
        .map(node => node.textContent?.trim() || ''),
      yMin: document.querySelector('#boxYMin')?.value || '',
      yMax: document.querySelector('#boxYMax')?.value || ''
    };
  }, boxTabId);
  expect(box.axis.y.autoRangeHint).toEqual({ min: 0, max: 10, logBase: 0, tickInterval: 2, tickStart: 0 });
  expect(box.yTicks).toEqual(['0', '2', '4', '6', '8', '10']);
  expect({ yMin: box.yMin, yMax: box.yMax }).toEqual({ yMin: '', yMax: '' });
  await page.close();

  page = await browser.newPage({ baseURL });
  const survivalTabId = await importControlledFixture(page, 'survival-baseline-20261026.prism', 'survival');
  await page.waitForFunction(id => {
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    return session?.state?.axisSettings?.y?.autoRangeHint?.max === 1.1
      && root?.querySelector('#survivalSvg [data-font-role="yTick"]')
      && window.Components?.survival?.isIdleForSnapshot?.() === true;
  }, survivalTabId, { timeout: 30_000 });
  const survival = await page.evaluate(id => {
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    return {
      axis: session?.state?.axisSettings || {},
      xTicks: Array.from(root?.querySelectorAll('#survivalSvg [data-font-role="xTick"]') || [])
        .map(node => node.textContent?.trim() || ''),
      yTicks: Array.from(root?.querySelectorAll('#survivalSvg [data-font-role="yTick"]') || [])
        .map(node => node.textContent?.trim() || '')
    };
  }, survivalTabId);
  expect(survival.axis.x.autoRangeHint).toEqual({ min: 0, max: 400, tickInterval: 100, tickStart: 0 });
  expect(survival.axis.y.autoRangeHint).toEqual({ min: 0, max: 1.1, tickInterval: 0.5, tickStart: 0 });
  expect(survival.xTicks).toEqual(['0', '100', '200', '300', '400']);
  expect(survival.yTicks).toEqual(['0', '50', '100']);
  await page.close();
});

test('imports and renders Prism manual axis bounds and tick starts in Scatter, Box and Survival', async ({ browser }) => {
  test.setTimeout(120_000);
  const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${process.env.PLAYWRIGHT_WEB_PORT || 4173}`;
  let page = await browser.newPage({ baseURL });
  const scatterFixture = await createPrismAxisRangeVariant('scatter-graph.prism', {
    x: { min: 0, max: 10, tickInterval: 2, tickStart: 0 },
    y: { min: 200, max: 400, tickInterval: 50, tickStart: 200 }
  });
  const scatterTabId = await importControlledFixture(page, 'scatter-graph.prism', 'scatter', scatterFixture);
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'scatter') || null;
    return !!root?.querySelector('#scatterPlot #scatterSvg') && window.Components?.scatter?.isIdleForSnapshot?.() === true;
  }, scatterTabId, { timeout: 30_000 });
  const scatter = await page.evaluate(id => {
    const session = window.Components?.scatter?.__testHooks?.getSession?.(id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'scatter') || null;
    const ticks = axis => Array.from(root?.querySelectorAll(`#scatterPlot #scatterSvg [data-font-role="${axis}Tick"]`) || [])
      .map(node => node.textContent?.trim() || '');
    return {
      config: session?.state?.config || session?.config || {},
      axis: session?.state?.axisSettings || {},
      xTicks: ticks('x'),
      yTicks: ticks('y')
    };
  }, scatterTabId);
  expect(scatter.axis.x.tickStart).toBe(0);
  expect(scatter.axis.y.tickStart).toBe(200);
  expect(scatter.xTicks).toEqual(['0', '2', '4', '6', '8', '10']);
  expect(scatter.yTicks).toEqual(['200', '250', '300', '350', '400']);
  await page.close();

  page = await browser.newPage({ baseURL });
  const boxFixture = await createPrismAxisRangeVariant('individual-baseline-boxplot.prism', {
    y: { min: 2, max: 8, tickInterval: 2, tickStart: 2 }
  });
  const boxTabId = await importControlledFixture(page, 'individual-baseline-boxplot.prism', 'box', boxFixture);
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    return !!root?.querySelector('#boxPlot svg') && window.Components?.box?.isIdleForSnapshot?.() === true;
  }, boxTabId, { timeout: 30_000 });
  const box = await page.evaluate(id => {
    const axis = window.Components?.box?.__getState?.()?.axisSettings || {};
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    return {
      axis,
      controls: {
        yMin: document.querySelector('#boxYMin')?.value || '',
        yMax: document.querySelector('#boxYMax')?.value || ''
      },
      workspaceConfigFill: window.Main?.session?.workspaceState?.tabs?.find(tab => tab.id === id)?.payload?.config?.fill || null,
      yTicks: Array.from(root?.querySelectorAll('#boxPlot [data-font-role="yTick"]') || [])
        .map(node => node.textContent?.trim() || '')
    };
  }, boxTabId);
  expect(box.axis.y.tickStart).toBe(2);
  expect(box.controls).toMatchObject({ yMin: '2', yMax: '8' });
  expect(box.yTicks).toEqual(['2', '4', '6', '8']);
  await page.close();

  page = await browser.newPage({ baseURL });
  const survivalFixture = await createPrismAxisRangeVariant('survival-baseline-20261026.prism', {
    x: { min: 10, max: 90, tickInterval: 20, tickStart: 10 },
    y: { min: 20, max: 80, tickInterval: 20, tickStart: 20 }
  });
  const survivalTabId = await importControlledFixture(page, 'survival-baseline-20261026.prism', 'survival', survivalFixture);
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    return !!root?.querySelector('#survivalSvg') && window.Components?.survival?.isIdleForSnapshot?.() === true;
  }, survivalTabId, { timeout: 30_000 });
  const survival = await page.evaluate(id => {
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    const payload = window.Components?.survival?.getPayload?.({ tabId: id }) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    const ticks = axis => Array.from(root?.querySelectorAll(`#survivalSvg [data-font-role="${axis}Tick"]`) || [])
      .map(node => node.textContent?.trim() || '');
    return {
      axis: session?.state?.axisSettings || {},
      payloadAxis: payload?.config?.axis || {},
      xTicks: ticks('x'),
      yTicks: ticks('y')
    };
  }, survivalTabId);
  expect(survival.axis.x).toMatchObject({ min: 10, max: 90, tickInterval: 20, tickStart: 10 });
  expect(survival.axis.y).toMatchObject({ min: 0.2, max: 0.8, tickInterval: 0.2, tickStart: 0.2 });
  expect(survival.payloadAxis).toMatchObject({ xMin: 10, xMax: 90, tickStartX: 10, yMin: 0.2, yMax: 0.8, tickStartY: 0.2, tickLabelMultiplierY: 100 });
  expect(survival.xTicks).toEqual(['10', '30', '50', '70', '90']);
  expect(survival.yTicks).toEqual(['20', '40', '60', '80']);
  await activateToolbarSection(page, 'survival', 'Format');
  const input = page.locator('#survivalPage:not([hidden]) #survivalTimeMax');
  await expect(input).toHaveValue('90');
  const readManual = id => page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    const owner = Components.survival.__testHooks.getSession(id);
    const root = Shared.workspaceTabs.getMountedRoot(id, 'survival');
    return { timeMax: owner.state.controls.timeMax, savedTimeMax: tab.payload.config.timeMax,
      x: owner.state.axisSettings.x, y: owner.state.axisSettings.y,
      saved: tab.payload.config.axis, data: tab.payload.data,
      xTicks: Array.from(root.querySelectorAll('#survivalSvg [data-font-role="xTick"]'), node => node.textContent.trim()) };
  }, id);
  const original = await readManual(survivalTabId);
  expect(original.timeMax).toBe('90');
  expect(original.savedTimeMax).toBe('90');
  const ready = id => waitForComponentOwnerReady(page, 'survival', {
    expectedTabId: id, requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  await input.fill('95');
  await input.press('Tab');
  await ready(survivalTabId);
  const edited = await readManual(survivalTabId);
  expect(edited).toEqual({ ...original, timeMax: '95', savedTimeMax: '95',
    x: { ...original.x, max: 95 }, saved: { ...original.saved, xMax: 95 } });
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), survivalTabId)).toBe(true);
  await ready(survivalTabId);
  expect(await readManual(survivalTabId)).toEqual(original);
  expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), survivalTabId)).toBe(true);
  await ready(survivalTabId);
  expect(await readManual(survivalTabId)).toEqual(edited);
  await input.fill('');
  await input.press('Tab');
  await ready(survivalTabId);
  const cleared = await readManual(survivalTabId);
  expect(cleared).toMatchObject({ timeMax: '', savedTimeMax: '', x: { min: 10, max: null },
    saved: { xMin: 10, xMax: null }, y: original.y, data: original.data });
  expect(cleared.xTicks[0]).toBe('10');
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'survival' });
  const reopenedId = await page.evaluate(() => Main.session.getActiveTab().id);
  await ready(reopenedId);
  expect(await readManual(reopenedId)).toEqual(cleared);
  await page.close();
});

test('renders downward triangles in Box individual-value plots', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'individual-red-square.prism', 'box');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    return !!root?.querySelector('#boxPlot svg')
      && window.Components?.box?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });
  await page.evaluate(() => {
    window.Components.box.__testHooks.persistTracePointStyle(2, { shape: 'triangle-down' }, { recordUndo: false });
  });
  await page.waitForFunction(id => {
    return window.Components?.box?.__getState?.()?.pointStyles?.[2]?.shape === 'triangle-down';
  }, tabId, { timeout: 30_000 });

  const pathData = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    return root?.querySelector('#boxPlot svg path[data-shape="triangle-down"]')?.getAttribute('d') || '';
  }, tabId);
  const vertices = [...pathData.matchAll(/[-\d.]+/g)].map(match => Number(match[0]));
  expect(vertices.length).toBeGreaterThanOrEqual(6);
  expect(vertices[1]).toBeLessThan(vertices[5]);
});

async function importControlledFixture(page, fixtureName, expectedType = 'box', fixtureBuffer = null, fixtureFolder = 'controlled'){
  const expectedTypes = Array.isArray(expectedType) ? expectedType : [expectedType];
  const fixturePath = path.join(
    __dirname,
    '..',
    '..',
    '__tests__',
    'fixtures',
    'prism-binary',
    'v10',
    fixtureFolder,
    fixtureName
  );
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixtureBuffer
    ? { name: fixtureName, mimeType: 'application/octet-stream', buffer: fixtureBuffer }
    : fixturePath);
  await expect.poll(() => page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).filter(tab => !tab.isWelcome).map(tab => tab.type)
  )), { timeout: 80_000 }).toEqual(expectedTypes);
  const lastOwner = await page.evaluate(() => {
    const tab = window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome).at(-1);
    return { id: tab.id, type: tab.type };
  });
  await waitForComponentOwnerReady(page, lastOwner.type, {
    tabId: lastOwner.id, requireMountedRoot: true, requireIdle: true, timeout: 30_000
  });
  const tabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
  return tabId;
}

for (const [name, graphType] of [
  ['grouped-individual-2-boxplot.prism', 'box'],
  ['grouped-individual-2-boxplot.pzfx', 'box'],
  ['grouped-individual-2-violinplot.prism', 'violin'],
  ['grouped-individual-2-violinplot.pzfx', 'violin']
]) {
  test(`imports grouped distribution ${name}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, name);
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    await expect(page.locator('#boxGraphType')).toHaveValue(graphType);
    const config = await page.evaluate(() => window.Components.box.getPayload().config);
    expect(config.graphType).toBe(graphType);
    expect(config.tableFormat).toBe('grouped');
    await expect(page.locator('#boxPage [data-box-shape="body"]').first()).toBeVisible();
    if (graphType === 'violin') {
      await expect(page.locator('#boxPage path[data-box-violin-density="1"]').first()).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath(`${graphType}-import.png`), fullPage: true });
  });
}

for (const extension of ['prism', 'pzfx']) {
  for (const [suffix, mode] of [['-bar-upper', 'upper'], ['-bar-bidirectional', 'both']]) {
    test(`imports grouped ${mode} error bars from ${extension}`, async ({ page }) => {
      test.setTimeout(90_000);
      const tabId = await importControlledFixture(page, `grouped-individual-2${suffix}.${extension}`);
      await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
      await expect(page.locator('#boxGraphType')).toHaveValue('bar');
      await expect(page.locator('#boxErrorMode')).toHaveValue(mode);
      const config = await page.evaluate(() => window.Components.box.getPayload().config);
      expect(config.errorMode).toBe(mode);
    });
  }
  test(`replicate summaries and log axes survive ${extension} import and reopen`, async ({ page }) => {
    test.setTimeout(120_000);
    await importControlledFixture(page, `subclones-Foxa1-washout.${extension}`, ['box', 'box']);
    async function check() {
      const tabs = await page.evaluate(() => window.Main.session.workspaceState.tabs
        .filter(tab => !tab.isWelcome).map(tab => ({ id: tab.id, title: tab.title })));
      expect(tabs).toHaveLength(2);
      for (const [index, tab] of tabs.entries()) {
        const tabLabel = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"] .workspace-tab__label`);
        if (await page.evaluate(() => window.Main.session.workspaceState.activeTabId) !== tab.id) {
          await tabLabel.hover();
          await page.waitForFunction(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          await tabLabel.click();
        }
        await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.activeTabId)).toBe(tab.id);
        await waitForComponentOwnerReady(page, 'box', { tabId: tab.id, requireMountedRoot: true, requireIdle: true });
        const config = await page.evaluate(() => window.Components.box.getPayload().config);
        if (index === 0) {
          expect(config.individualSummary).toBe('mean-sd');
          await expect(page.locator('#boxPlot svg g[data-summary="mean-sd"]').first()).toBeAttached();
          expect(config.fontStyles.graphTitle.hidden).toBe(true);
          expect(config.fontStyles.xTitle.hidden).toBe(true);
          expect(config.fontStyles.yTitle.hidden).not.toBe(true);
          await expect(page.locator('#boxPlot text[data-font-role="graphTitle"]')).toHaveCSS('visibility', 'hidden');
          await expect(page.locator('#boxPlot text[data-font-role="xTitle"]')).toHaveCSS('visibility', 'hidden');
          await expect(page.locator('#boxPlot text[data-font-role="yTitle"]')).not.toHaveCSS('visibility', 'hidden');
        } else {
          expect(config.fontStyles.graphTitle?.hidden).not.toBe(true);
          expect(config.fontStyles.xTitle?.hidden).not.toBe(true);
          expect(config.logScale).toBe(true);
          expect(String(config.logBase)).toBe('2');
          expect(Number(config.yMin)).toBe(1);
          expect(Number(config.yMax)).toBe(2);
        }
      }
    }
    await check();
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
    await check();
    const firstTab = await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome)[0].id);
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTab}"]`).click();
    await waitForComponentOwnerReady(page, 'box', { tabId: firstTab, requireMountedRoot: true, requireIdle: true });
    await page.locator('#boxPage .resizer-options-summary').first().click();
    await page.getByRole('checkbox', { name: 'Show X axis title' }).check();
    await expect(page.locator('#boxPlot text[data-font-role="xTitle"]')).not.toHaveCSS('visibility', 'hidden');
    await expect(page.locator('#boxPlot text[data-font-role="graphTitle"]')).toHaveCSS('visibility', 'hidden');
    await expect(page.locator('#boxPlot text[data-font-role="yTitle"]')).not.toHaveCSS('visibility', 'hidden');
  });
  for (const kind of ['individual', 'bar', 'bar-flipped']) {
    test(`grouped ${kind} ${extension} styles and legend survive layout changes and reopen`, async ({ page }, testInfo) => {
      test.setTimeout(120_000);
      const tabId = await importControlledFixture(page, `grouped-${kind}.${extension}`, 'box', null,
        extension === 'prism' ? 'controlled' : 'matched-pzfx');
      const read = () => page.evaluate(() => {
        const config = window.Components.box.getPayload().config;
        const svg = document.querySelector('#boxPlot svg');
        const marks = Array.from(svg?.querySelectorAll('g[data-export-layer="box-points"][data-style-trace]') || []).map(group => {
          const mark = group.querySelector('circle:not([data-point-proxy="1"]), rect:not([data-point-proxy="1"]), path:not([data-point-proxy="1"])');
          return { column: Number(group.dataset.styleTrace), tag: mark?.tagName.toLowerCase(), fill: mark?.getAttribute('fill')?.toLowerCase() };
        }).sort((a, b) => a.column - b.column);
        const legend = Array.from(svg?.querySelectorAll('[data-legend-marker], [data-legend-swatch]:not(g)') || []).map(node => ({
          tag: node.tagName.toLowerCase(), fill: node.getAttribute('fill')?.toLowerCase()
        }));
        const bodies = Array.from(svg?.querySelectorAll('[data-box-shape="body"]') || []).map(node => {
          const bounds = node.getBBox();
          return { width: bounds.width, height: bounds.height };
        });
        return { config, marks, legend, bodies, text: svg?.textContent || '' };
      });
      await expect.poll(async () => (await read()).config.showLegend).toBe(true);
      await expect(page.locator('#boxFlipAxes')).toBeChecked({ checked: kind === 'bar-flipped' });
      expect((await read()).config.graphType).toBe(kind === 'individual' ? 'strip' : 'bar');
      if (kind === 'bar-flipped') expect((await read()).bodies.some(body => body.width > body.height * 5)).toBe(true);
      if (kind === 'individual') {
        await expect.poll(async () => (await read()).marks.length).toBe(9);
        expect((await read()).marks).toEqual(Array.from({ length: 9 }, (_, column) => ({
          column, tag: ['circle', 'rect', 'path'][Math.floor(column / 3)], fill: '#000000'
        })));
      }
      let initial = await read();
      for (const label of ['T1 : uninduced', 'T2 : induced', 'T3 : washout']) expect(initial.text).toContain(label);
      expect(initial.legend.map(mark => mark.fill)).toEqual(kind === 'individual'
        ? ['#000000', '#000000', '#000000'] : ['#0000ff', '#ff0000', '#808080']);
      if (kind === 'individual') {
        expect(initial.legend.map(mark => mark.tag)).toEqual(['circle', 'rect', 'path']);
        // The median line crosses the marker centre; select its exposed corner.
        await page.locator('#boxPlot g[data-export-layer="box-points"][data-style-trace="4"] rect:not([data-point-proxy="1"])').first()
          .click({ position: { x: 2, y: 1 }, timeout: 10_000 });
        const scope = page.locator('.box-point-controls select').first();
        await expect(scope).toBeVisible();
        await scope.selectOption('group::1');
        await page.getByRole('button', { name: 'Fill / shape', exact: true }).click();
        const picker = page.locator('.shared-color-picker[data-visible="1"]');
        await picker.locator('.shared-color-picker__hex-input').fill('#00ff00');
        await picker.locator('.shared-color-picker__hex-input').press('Enter');
        await page.keyboard.press('Escape');
        await expect.poll(async () => (await read()).marks.filter(mark => mark.fill === '#00ff00').map(mark => mark.column))
          .toEqual([3, 4, 5]);
        await expect.poll(async () => (await read()).legend[1]?.fill).toBe('#00ff00');
        const value = await page.evaluate(() => {
          const hot = window.Components.box.__getState().hot;
          const previous = hot.getDataAtCell(2, 4);
          hot.setDataAtCell(2, 4, '');
          return previous;
        });
        await expect.poll(async () => (await read()).marks.length).toBe(8);
        expect((await read()).marks.filter(mark => mark.fill === '#00ff00').map(mark => mark.column)).toEqual([3, 5]);
        await page.evaluate(previous => window.Components.box.__getState().hot.setDataAtCell(2, 4, previous), value);
        await expect.poll(async () => (await read()).marks.length).toBe(9);
        initial = await read();
      }
      await page.locator('#boxLayoutMode').selectOption('separated');
      await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
      await expect.poll(async () => (await read()).config.groupLayout).toBe('separated');
      if (kind === 'individual') await expect.poll(async () => (await read()).marks).toEqual(initial.marks);
      if (kind === 'individual') {
        await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: false });
        expect(await page.evaluate(() => Object.keys(window.Components.box.getPayload().config.pointStyles || {}))).toEqual([]);
        const inactiveStyles = await page.evaluate(id => window.Components.box.__testHooks.getSession(id).state.styles.pointStyles, tabId);
        expect(inactiveStyles).toEqual(initial.config.pointStyles);
        await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
        await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
        expect((await read()).marks).toEqual(initial.marks);
      }
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
      const restoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.prismBinding)?.id);
      await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredId}"]`).click();
      await waitForComponentOwnerReady(page, 'box', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
      const restored = await read();
      expect(restored.config.styleIndexing).toBe('column-v1');
      expect(restored.config.showLegend).toBe(true);
      expect(restored.config.flipAxes).toBe(kind === 'bar-flipped');
      if (kind === 'bar-flipped') expect(restored.bodies.some(body => body.width > body.height * 5)).toBe(true);
      expect(restored.config.pointStyles).toEqual(initial.config.pointStyles);
      if (kind === 'individual') expect(restored.marks).toEqual(initial.marks);
      for (const label of ['T1 : uninduced', 'T2 : induced', 'T3 : washout']) expect(restored.text).toContain(label);
      await page.screenshot({ path: testInfo.outputPath('grouped-import.png') });
    });
  }
}

test('imports Prism outlined markers and median styling through archive reopen', async ({ page }) => {
  test.setTimeout(120_000);
  const tabId = await importControlledFixture(page, 'xy-strip-outline-green-3pt-native.prism', 'box', null, 'saveback');
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  const read = () => page.evaluate(() => {
    const config = window.Components.box.getPayload().config;
    const root = document.querySelector('#boxPage:not([hidden]) #boxPlot');
    const marker = root?.querySelector('g[data-export-layer="box-points"][data-trace="1"] circle:not([data-point-proxy="1"]), g[data-export-layer="box-points"][data-trace="1"] path:not([data-point-proxy="1"]), g[data-export-layer="box-points"][data-trace="1"] rect:not([data-point-proxy="1"])');
    const summary = root?.querySelector('g[data-summary][data-trace="1"] [data-summary-line="1"]');
    return { presentation: config.prismGraphPresentation,
      point: config.pointStyles?.[1], summary: config.summaryStyles?.[1],
      marker: marker && { fill: marker.getAttribute('fill'), stroke: marker.getAttribute('stroke'),
        width: Number(marker.getAttribute('stroke-width')) },
      summaryStroke: summary?.getAttribute('stroke') || null };
  });
  const initial = await read();
  expect(initial.point).toMatchObject({ shape: 'circle', fill: '#0000ff', stroke: '#00ff00' });
  expect(initial.point.borderWidth).toBeCloseTo(prismThicknessToCssPixels(3), 3);
  expect(initial.summary).toMatchObject({ color: '#ff0000' });
  expect(initial.summary.thickness).toBeCloseTo(prismThicknessToCssPixels(3), 3);
  expect(initial.marker).toMatchObject({ fill: '#0000ff', stroke: '#00ff00' });
  expect(initial.marker.width).toBeGreaterThan(0);
  expect(initial.summaryStroke).toBe('#ff0000');
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  const parsed = await parseWorkspaceArchive(page, archive.base64, 'column-points.graph');
  const savedTab = parsed.session.tabs.find(tab => tab.type === 'box');
  // Categorical XY uses its own presentation projection. `pointMode` is the
  // Column-table control and must not be used to reinterpret an XY graph.
  expect(savedTab?.payload?.config?.graphType).toBe('strip');
  expect(savedTab?.payload?.config?.prismGraphPresentation).toMatchObject({ kind: 'xy-row-means' });
  expect(savedTab?.payload?.config?.prismGraphPresentation)
    .toEqual(initial.presentation);
  expect(savedTab?.payload?.config?.pointStyles?.[1]).toEqual(initial.point);
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  const restoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.prismBinding)?.id);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredId}"]`).click();
  await waitForComponentOwnerReady(page, 'box', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
  expect(await read()).toEqual(initial);
});

for (const graphType of ['strip', 'box']) {
  test(`categorical XY ${graphType} preserves raw replicates, rendered means and owner state through reopen`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const fixture = graphType === 'strip' ? 'xy-individual-values-baseline.prism' : 'xy-boxplot-baseline.prism';
    const tabId = await importControlledFixture(page, fixture, 'box');
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    const read = () => page.evaluate(() => {
      const component = window.Components.box;
      const payload = component.getPayload();
      const points = Array.from(document.querySelectorAll('#boxPage:not([hidden]) [data-box-point-interaction]'))
        .map(node => node.__boxPointData).filter(point => Number.isFinite(point?.value))
        .map(point => ({ series: point.seriesName, value: point.value }));
      const body = document.querySelector('#boxPage:not([hidden]) [data-box-shape="body"][data-trace="0"]');
      const ticks = Array.from(document.querySelectorAll('#boxPage:not([hidden]) [data-box-axis-tick="y"]'))
        .map(node => ({ value: Number(node.textContent), y: Number(node.getAttribute('y')) }))
        .filter(tick => Number.isFinite(tick.value) && Number.isFinite(tick.y));
      const valueAt = y => ticks[0].value + (y - ticks[0].y) * (ticks[1].value - ticks[0].value) / (ticks[1].y - ticks[0].y);
      const bounds = body && ticks.length >= 2 ? {
        q3: valueAt(Number(body.getAttribute('y'))),
        q1: valueAt(Number(body.getAttribute('y')) + Number(body.getAttribute('height')))
      } : null;
      return { raw: payload.data.slice(0, 7).map(row => row.slice(0, 7)),
        presentation: payload.config.prismGraphPresentation, type: payload.config.graphType,
        quartileMethod: payload.config.quartileMethod, whiskerRule: payload.config.whisker?.rule, points, bounds };
    });
    const initial = await read();
    expect(initial.type).toBe(graphType);
    expect(initial.quartileMethod).toBe('prism');
    expect(initial.whiskerRule).toBe('range');
    expect(initial.presentation).toMatchObject({ kind: 'xy-row-means', seriesColumns: [[1, 2, 3], [4, 5, 6]] });
    expect(initial.raw[1]).toEqual(['0', '45', '34', '', '34', '31', '29']);
    if (graphType === 'strip') {
      expect(initial.points).toHaveLength(12);
      expect(initial.points.some(point => point.value === 39.5)).toBe(true);
      expect(initial.points.some(point => Math.abs(point.value - 94 / 3) < 1e-8)).toBe(true);
    } else {
      expect(initial.bounds.q1).toBeCloseTo(53.625, 3);
      expect(initial.bounds.q3).toBeCloseTo(102.5833333333, 3);
    }
    await page.evaluate(id => {
      const hot = window.Components.box.__testHooks.getSession(id).managers.hot;
      hot.setDataAtCell([[1, 0, '3'], [1, 2, '55']], 'edit');
    }, tabId);
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    const edited = await read();
    expect(edited.raw[1]).toEqual(['3', '45', '55', '', '34', '31', '29']);
    if (graphType === 'strip') expect(edited.points.some(point => point.value === 50)).toBe(true);
    if (graphType === 'box') expect(edited.bounds.q1).toBeCloseTo(56.25, 3);
    await page.locator('#boxPage:not([hidden]) #boxPlot').screenshot({ path: testInfo.outputPath('categorical-xy.png') });
    // An ordinary Box owner must not inherit the XY storage projection.
    await page.locator('#addWorkspaceTab').click();
    await page.locator('#graphSelectionGrid .graph-card[data-graph-type="box"] [data-welcome-action="new"]').click();
    await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
    expect(await page.evaluate(() => window.Components.box.getPayload().config.prismGraphPresentation)).toBeUndefined();
    expect(await page.evaluate(() => window.Components.box.getPayload().config.quartileMethod)).toBeUndefined();
    expect(await page.evaluate(() => window.Components.box.getPayload().config.whisker.rule)).toBe('iqr15');
    const ordinaryId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await page.locator('#boxPage:not([hidden]) #boxGraphType').selectOption('box');
    await page.locator('#boxPage:not([hidden]) #boxWhiskerRule').selectOption('custom');
    await page.locator('#boxPage:not([hidden]) #boxWhiskerCustomMultiplier').fill('2.75');
    await waitForComponentOwnerReady(page, 'box', { tabId: ordinaryId, requireMountedRoot: true, requireIdle: true });
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    expect(await read()).toEqual(edited);
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${ordinaryId}"]`).click();
    await waitForComponentOwnerReady(page, 'box', { tabId: ordinaryId, requireMountedRoot: true, requireIdle: true });
    expect(await page.evaluate(() => window.Components.box.getPayload().config.whisker))
      .toMatchObject({ rule: 'custom', customMultiplier: 2.75 });
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
    await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
    const restoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.payload?.config?.prismGraphPresentation)?.id);
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredId}"]`).click();
    await waitForComponentOwnerReady(page, 'box', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
    expect(await read()).toEqual(edited);
    const restoredOrdinaryId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab =>
      tab.type === 'box' && !tab.payload?.config?.prismGraphPresentation && tab.payload?.config?.whisker?.rule === 'custom')?.id);
    expect(restoredOrdinaryId).toBeTruthy();
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredOrdinaryId}"]`).click();
    await waitForComponentOwnerReady(page, 'box', { tabId: restoredOrdinaryId, requireMountedRoot: true, requireIdle: true });
    expect(await page.evaluate(() => window.Components.box.getPayload().config.whisker))
      .toMatchObject({ rule: 'custom', customMultiplier: 2.75 });
  });
}

test('Prism Box descriptive statistics use the same quartiles as its graph', async ({ page }) => {
  test.setTimeout(120_000);
  const tabId = await importControlledFixture(page, 'xy-boxplot-baseline.prism', 'box');
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  await page.locator('#boxPage:not([hidden]) #boxComputeStats').click();
  await expect(page.locator('#boxPage:not([hidden]) #boxStatsStatus')).toContainText('Statistics up to date.', { timeout: 40_000 });
  const firstRow = page.locator('#boxPage:not([hidden]) #statsTable tbody tr').first();
  await expect(firstRow).toContainText('53.63');
  await expect(firstRow).toContainText('102.58');
});

for (const [fixture, folder] of [
  ['individual-baseline-boxplot.prism', 'controlled'],
  ['individual-baseline-boxplot.pzfx', 'matched-pzfx']
]) test(`${fixture} Column Box retains its quartile calculation`, async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, fixture, 'box', null, folder);
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  const result = await page.evaluate(() => {
    const root = document.querySelector('#boxPage:not([hidden])');
    const body = root.querySelector('[data-box-shape="body"][data-trace="0"]');
    const ticks = Array.from(root.querySelectorAll('[data-box-axis-tick="y"]'))
      .map(node => ({ value: Number(node.textContent), y: Number(node.getAttribute('y')) }))
      .filter(tick => Number.isFinite(tick.value) && Number.isFinite(tick.y));
    if (!body || ticks.length < 2) return null;
    const valueAt = y => ticks[0].value + (y - ticks[0].y) * (ticks[1].value - ticks[0].value) / (ticks[1].y - ticks[0].y);
    return { method: window.Components.box.getPayload().config.quartileMethod,
      q3: valueAt(Number(body.getAttribute('y'))),
      q1: valueAt(Number(body.getAttribute('y')) + Number(body.getAttribute('height'))) };
  });
  expect(result.method).toBe('prism');
  expect(result.q1).toBeCloseTo(3.2, 3);
  expect(result.q3).toBeCloseTo(4.2, 3);
});

for (const component of ['line', 'scatter']) {
  test(`numeric XY replicate storage retains its ${component} graph presentation`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const fixture = component === 'line' ? 'example-file-line.prism' : 'test.prism';
    const tabId = await importControlledFixture(page, fixture, component, null, '../../prism/v1');
    await waitForComponentOwnerReady(page, component, { tabId, requireMountedRoot: true, requireIdle: true });
    const imported = await page.evaluate(type => {
      const payload = window.Components[type].getPayload();
      return { config: payload.config, raw: payload.data.slice(0, 7).map(row => row.slice(0, type === 'scatter' ? 8 : 7)),
        points: Array.from(document.querySelectorAll(`#${type}Page:not([hidden]) [data-${type}-point-interaction]`))
          .map(node => node[`__${type}PointData`]) };
    }, component);
    expect(imported.config.tableFormat).toBe('grouped');
    expect(imported.config.prismGraphPresentation).toBeUndefined();
    if (component === 'scatter') {
      expect(imported.config.prismXYPresentation).toEqual(['mean-sd', 'mean-sd']);
      expect(imported.points).toHaveLength(12);
      expect(imported.points.every(point => !point.isGroupedReplicatePoint)).toBe(true);
      await expect(page.locator('#scatterPage:not([hidden]) [data-scatter-error-bar]')).toHaveCount(12);
    }
    if (component === 'line') expect(imported.raw[1]).toEqual(['0', '45', '34', '', '34', '31', '29']);
    else expect(imported.raw[1]).toEqual(['', '0', '45', '34', '', '12', '', '20']);
    expect(imported.points.length).toBeGreaterThan(0);
    await testInfo.attach('numeric-xy-presentation', { body: JSON.stringify(imported), contentType: 'application/json' });
    await page.locator(`#${component}Page:not([hidden]) #${component}Plot`).screenshot({ path: testInfo.outputPath('numeric-xy.png') });
  });
}

for (const [fixture, expected, count] of [
  ['scatter-mixed-individual-native.prism', ['mean-sd', 'individual'], 23],
  ['scatter-mixed-mean-native.prism', ['mean-sd', 'mean'], 12],
  ['scatter-mixed-sem-native.prism', ['mean-sd', 'mean-sem'], 12],
  ['scatter-mixed-ci-native.prism', ['mean-sd', 'mean-ci'], 12],
  ['scatter-mixed-range-native.prism', ['mean-sd', 'mean-range'], 12]
]) {
  test(`imports independent numeric Scatter presentations: ${fixture}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, fixture, 'scatter', null, 'saveback');
    await waitForComponentOwnerReady(page, 'scatter', { tabId, requireMountedRoot: true, requireIdle: true });
    const result = await page.evaluate(() => ({ config: window.Components.scatter.getPayload().config,
      points: Array.from(document.querySelectorAll('#scatterPage:not([hidden]) [data-scatter-point-interaction]'))
        .map(node => node.__scatterPointData) }));
    expect(result.config.prismXYPresentation).toEqual(expected);
    expect(result.points).toHaveLength(count);
    const control = result.points.filter(point => point.series === 'Control');
    expect(control).toHaveLength(6);
    expect(control.find(point => point.x === 0).y).toBe(39.5);
    expect(result.points.filter(point => point.series === 'Test' && point.isGroupedReplicatePoint)).toHaveLength(expected[1] === 'individual' ? 17 : 0);
    const errorBars = page.locator('#scatterPage:not([hidden]) [data-scatter-error-bar][data-series="Test"]');
    if (['mean-sem', 'mean-ci', 'mean-range'].includes(expected[1])) {
      await expect(errorBars).toHaveCount(6);
      const first = result.points.find(point => point.series === 'Test' && point.x === 0);
      expect(first.y).toBe(16);
      const halfWidth = expected[1] === 'mean-ci' ? 4 * 12.706204736 : 4;
      expect(first.upper).toBeCloseTo(16 + halfWidth, 5);
      expect(first.lower).toBeCloseTo(16 - halfWidth, 5);
      if (expected[1] === 'mean-range') {
        const later = result.points.find(point => point.series === 'Test' && point.x === 48);
        expect(later.lower).toBe(30);
        expect(later.upper).toBe(50);
      }
    } else await expect(errorBars).toHaveCount(0);
    if (expected[1] === 'mean-sem') {
      await page.locator('#addWorkspaceTab').click();
      await page.locator('#graphSelectionGrid .graph-card[data-graph-type="scatter"] [data-welcome-action="new"]').click();
      await waitForComponentOwnerReady(page, 'scatter', { requireMountedRoot: true, requireIdle: true });
      expect(await page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toBeUndefined();
      await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
      await waitForComponentOwnerReady(page, 'scatter', { tabId, requireMountedRoot: true, requireIdle: true });
      expect(await page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(expected);
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'scatter' });
      const restoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.payload?.config?.prismXYPresentation)?.id);
      await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredId}"]`).click();
      await waitForComponentOwnerReady(page, 'scatter', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
      expect(await page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(expected);
      await expect(page.locator('#scatterPage:not([hidden]) [data-scatter-error-bar][data-series="Test"]')).toHaveCount(6);
      await page.locator('#scatterPage:not([hidden]) [data-scatter-point-interaction]').first().click();
      const mode = page.locator('[data-xy-uncertainty-controls]:visible select[aria-label="Uncertainty display"]').last();
      await expect(mode).toHaveValue('mixed');
      expect(await page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(expected);
      await mode.selectOption('individual');
      await expect.poll(() => page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(['individual', 'individual']);
      await expect(page.locator('#scatterPage:not([hidden]) [data-scatter-error-bar]')).toHaveCount(0);
      await mode.selectOption('none');
      await expect.poll(() => page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(['mean','mean']);
      await mode.selectOption('bars');
      for(const metric of ['sem','ci','range','sd']){
        await page.locator('#scatterPage:not([hidden]) [data-scatter-point-interaction]').first().click();
        await page.getByRole('combobox',{name:'Uncertainty type'}).last().selectOption(metric);
        await expect.poll(() => page.evaluate(() => window.Components.scatter.getPayload().config.prismXYPresentation)).toEqual(['mean-'+metric,'mean-'+metric]);
      }
    }
  });
}

test('1715 Prism import applies untitled per-plot marker style and standard grouped headers', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'linear-replicates-individual-1715.prism', 'scatter');
  await waitForComponentOwnerReady(page, 'scatter', { tabId, requireMountedRoot: true, requireIdle: true });
  await expect.poll(() => page.evaluate(() => {
    const payload = window.Components.scatter.getPayload();
    return {
      header: payload.data?.[0]?.[2],
      raw: payload.data?.slice(1).map(row => [row[1], row[2], row[3]].map(String)),
      marker: payload.config?.labelStyles?.['plot:0'] || null,
      points: Array.from(document.querySelectorAll(
        '#scatterPage:not([hidden]) #scatterPlot [data-scatter-point-interaction]'
      )).map(node => ({ x: node.__scatterPointData?.x, y: node.__scatterPointData?.y,
        fill: node.getAttribute('fill') }))
    };
  })).toMatchObject({
    header: 'Group 1 title',
    raw: [['1', '23', '28'], ['2', '35', '41'], ['3', '51', '61']],
    marker: { fill: '#000000', size: 4, shape: 'circle' },
    points: [
      { x: 1, y: 23, fill: '#000000' }, { x: 1, y: 28, fill: '#000000' },
      { x: 2, y: 35, fill: '#000000' }, { x: 2, y: 41, fill: '#000000' },
      { x: 3, y: 51, fill: '#000000' }, { x: 3, y: 61, fill: '#000000' }
    ]
  });
});

test('ordinary grouped Scatter draws individual replicates without extra summary markers', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
  await page.evaluate(async () => {
    const payload = window.Components.scatter.getPayload();
    payload.data = [
      ['Labels', 'Time', 'Group 1 title', ''],
      ['', 1, 23, 28], ['', 2, 35, 41], ['', 3, 51, 61]
    ];
    Object.assign(payload.config, {
      graphType: 'scatter', tableFormat: 'grouped', replicates: 2,
      showGroupedReplicatePoints: true, showErrorBars: false
    });
    delete payload.config.prismXYPresentation;
    delete payload.config.prismDatasetPresentation;
    const tab = window.Main.session.getActiveTab();
    window.Main.session.assignTabPayload(tab, payload, { reason: 'e2e-grouped-scatter-replicates' });
    await window.Components.scatter.loadFromPayload(payload, {
      tabId: tab.id, reason: 'e2e-grouped-scatter-replicates'
    });
  });
  await expect.poll(() => page.evaluate(() => Array.from(document.querySelectorAll(
    '#scatterPage:not([hidden]) #scatterPlot [data-scatter-point-interaction]'
  )).map(node => [node.__scatterPointData?.x, node.__scatterPointData?.y]))).toEqual([
    [1, 23], [1, 28], [2, 35], [2, 41], [3, 51], [3, 61]
  ]);
});

for (const component of ['line', 'scatter']) {
  test(`imports native ${component} log axes, scientific notation and translucent markers together`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, `${component}-exchange-native.prism`,
      component, null, 'saveback');
    await waitForComponentOwnerReady(page, component, { tabId, requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    const config = await page.evaluate(type => window.Components[type].getPayload().config, component);
    expect(config.logY).toBe(true);
    expect(config.axis.notationY).toBe('scientific');
    if (component === 'line') {
      const style = Object.values(config.seriesStyles).find(style => style.markerFill === '#008000');
      expect(style.markerAlpha).toBeCloseTo(0.5, 2);
      const marker = page.locator('#linePage:not([hidden]) #linePlot [data-line-point-interaction][fill="#008000"]').first();
      expect(await marker.evaluate(node => Number(getComputedStyle(node).opacity) * Number(getComputedStyle(node).fillOpacity))).toBeCloseTo(0.5, 2);
    } else {
      const style = Object.values(config.labelStyles).find(style => style.fill === '#0000ff');
      expect(style.alpha).toBeCloseTo(0.5, 2);
      const marker = page.locator('#scatterPage:not([hidden]) #scatterPlot [data-scatter-point-interaction][fill="#0000ff"]').first();
      await expect(marker).toBeVisible();
      expect(await marker.evaluate(node => Number(getComputedStyle(node).opacity) * Number(getComputedStyle(node).fillOpacity))).toBeCloseTo(0.5, 2);
    }
    await page.locator(`#${component}Page:not([hidden]) #${component}Plot`).screenshot({ path: testInfo.outputPath('imported-native.png') });
  });
}

async function startDelayedPrismStyleImport(page, component, fixtureName, fixtureBuffer = null){
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator(`#graphSelectionGrid .graph-card[data-graph-type="${component}"] [data-welcome-action="new"]`).click();
  const firstTabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator('#addWorkspaceTab').click();
  await page.locator(`#graphSelectionGrid .graph-card[data-graph-type="${component}"] [data-welcome-action="new"]`).click();
  const secondTabId = await page.evaluate(id => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome && tab.id !== id)?.id || null
  ), firstTabId);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.evaluate(() => {
    const tableImport = window.Shared?.tableImport;
    const originalOpenFile = tableImport?.openFile;
    const gate = { started: false, release: null };
    window.__prismDelayedImportGate = gate;
    const waitForRelease = new Promise(resolve => { gate.release = resolve; });
    tableImport.openFile = (...args) => {
      gate.started = true;
      return waitForRelease.then(() => originalOpenFile(...args)).finally(() => {
        tableImport.openFile = originalOpenFile;
      });
    };
  });
  const fixturePath = path.join(
    __dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled', fixtureName
  );
  await page.locator(`[data-workspace-tab-id="${firstTabId}"] #${component}File`).setInputFiles(fixtureBuffer
    ? { name: fixtureName, mimeType: 'application/octet-stream', buffer: fixtureBuffer }
    : fixturePath);
  await page.waitForFunction(() => window.__prismDelayedImportGate?.started === true);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${secondTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, secondTabId);
  await waitForComponentOwnerReady(page, component, {
    tabId: secondTabId, requireMountedRoot: true, requireIdle: true, timeout: 30_000
  });
  await page.evaluate(() => window.__prismDelayedImportGate?.release?.());
  return { firstTabId, secondTabId };
}

async function createPrismAxisRangeVariant(fixtureName, ranges, axisLengths = {}, fixtureFolder = 'controlled'){
  const fixturePath = path.join(
    __dirname,
    '..',
    '..',
    '__tests__',
    'fixtures',
    'prism-binary',
    'v10',
    fixtureFolder,
    fixtureName
  );
  const zip = await JSZip.loadAsync(fs.readFileSync(fixturePath));
  const documentModel = JSON.parse(await zip.file('document.json').async('string'));
  const graphIds = documentModel.sheets?.graphs || [];
  let changed = false;
  for(const graphId of graphIds){
    const graphPath = `graphs/${graphId}/data.bin`;
    const graph = Buffer.from(await zip.file(graphPath).async('uint8array'));
    const outer = prismBinary.parseOuter(graph);
    const summaries = outer?.records.filter(record => record.type === 0x0017 && record.size === 60) || [];
    const axisSegments = outer?.records.filter(record => record.type === 0x8025
      && (record.size === 122 || record.size === 134)) || [];
    if(summaries.length !== 3 || axisSegments.length !== 9){
      continue;
    }
    const view = new DataView(graph.buffer, graph.byteOffset, graph.byteLength);
    const segmentsByIndex = new Map(axisSegments.map(record => [view.getUint16(record.start, true), record]));
    const axisIndex = { x: 0, y: 1 };
    Object.entries(ranges || {}).forEach(([axis, range]) => {
      const index = axisIndex[axis];
      if(index == null){ return; }
      const segment = segmentsByIndex.get(index * 3);
      const summary = summaries[index];
      if(!segment || !summary){
        throw new Error(`Missing ${axis} axis records in ${fixtureName}`);
      }
      view.setUint16(summary.start + 40, 12, true);
      const settings = outer.records.filter(record => record.type === 0x00a5);
      if(settings.length === 3 && settings[index].size === 68 && segment.size === 134){
        const flags = view.getUint16(settings[index].start + 4, true);
        view.setUint16(settings[index].start + 4, (flags & ~12) | 12, true);
      }
      view.setFloat64(segment.start + 2, range.min, true);
      view.setFloat64(segment.start + 10, range.max, true);
      graph.copy(graph, summary.start + 16, segment.start + 2, segment.start + 18);
      view.setFloat64(segment.start + 54, range.tickInterval, true);
      view.setFloat64(segment.start + 62, range.tickStart, true);
    });
    Object.entries(axisLengths || {}).forEach(([axis, length]) => {
      const index = axisIndex[axis];
      const segment = index == null ? null : segmentsByIndex.get(index * 3);
      const storedUnits = Number(length) * 600 / 96;
      if(!segment || !Number.isFinite(storedUnits) || storedUnits < 1 || storedUnits > 65535){
        throw new Error(`Invalid ${axis} axis length in ${fixtureName}`);
      }
      view.setUint16(segment.start + 30, Math.round(storedUnits), true);
    });
    zip.file(graphPath, graph);
    changed = true;
    break;
  }
  if(!changed){
    throw new Error(`Could not locate Prism axis records in ${fixtureName}`);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

for(const component of ['line', 'scatter']){
  test(`preserves manual logarithmic ${component} ranges through inactive import and archive reopen`, async ({ page }) => {
    test.setTimeout(120_000);
    const fixtureName = `${component}-exchange-native.prism`;
    const bytes = await createPrismAxisRangeVariant(fixtureName, {
      y: { min: 1, max: 3, tickInterval: 1, tickStart: 1 }
    }, {}, 'saveback');
    const { firstTabId, secondTabId } = await startDelayedPrismStyleImport(page, component, fixtureName, bytes);
    await page.waitForFunction(id => {
      const config = window.Main.session.workspaceState.tabs.find(tab => tab.id === id)?.payload?.config;
      return config?.logY === true && Number(config.yMin) === 10 && Number(config.yMax) === 1000
        && config.axis?.tickStartY === 10;
    }, firstTabId);
    const sibling = await page.evaluate(type => window.Components[type].getPayload().config, component);
    expect(sibling.logY).toBe(false);
    expect(sibling.yMin).toBe('');
    expect(sibling.yMax).toBe('');
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
    await waitForComponentOwnerReady(page, component, { tabId: firstTabId, requireMountedRoot: true, requireIdle: true });
    const read = () => page.evaluate(type => {
      const tab = window.Main.session.getActiveTab();
      const root = window.Shared.workspaceTabs.getMountedRoot(tab.id, type);
      const config = window.Components[type].getPayload().config;
      return { logY: config.logY, min: Number(config.yMin), max: Number(config.yMax),
        tickStart: config.axis.tickStartY,
        ticks: Array.from(root.querySelectorAll(`[data-font-role="yTick"]`)).map(node => node.textContent) };
    }, component);
    const imported = await read();
    expect(imported).toMatchObject({ logY: true, min: 10, max: 1000, tickStart: 10 });
    expect(imported.ticks).toHaveLength(3);
    expect(imported.ticks[0]).toContain('¹');
    expect(imported.ticks[2]).toContain('³');
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: component });
    await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requireIdle: true });
    expect(await read()).toEqual(imported);
    expect(firstTabId).not.toBe(secondTabId);
  });
}

test('Box manual range receipt reads the authoritative value-axis controls', async ({ page }) => {
  test.setTimeout(120_000);
  const file = 'individual-baseline-boxplot.prism';
  const bytes = await createPrismAxisRangeVariant(file, {
    x: { min: 0, max: 10, tickInterval: 2, tickStart: 0 },
    y: { min: 0, max: 15, tickInterval: 5, tickStart: 0 }
  });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.__boxRangeReceipts = [];
    window.Shared.tableImport.setPrismImportTrace(true);
    window.Shared.tableImport.setPrismImportTraceSink(record => {
      if(record.event === 'application') window.__boxRangeReceipts.push(record);
    });
  });
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles({
    name: file, mimeType: 'application/octet-stream', buffer: bytes
  });
  await expect.poll(() => page.evaluate(() => window.__boxRangeReceipts.length)).toBeGreaterThan(0);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  const result = await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    const owner = window.Components.box.__testHooks.getSession(tab.id);
    const config = tab.payload.config;
    const axes = owner.state.layout.axisSettings;
    return {
      min: config.yMin, max: config.yMax,
      axes: [axes.x, axes.y].map(axis => ['min', 'max'].filter(key => Object.hasOwn(axis, key))),
      fields: window.__boxRangeReceipts.find(record => record.targetOwnerTabId === tab.id)?.fieldFidelity || []
    };
  });
  expect(result).toMatchObject({ min: '0', max: '15', axes: [[], []] });
  expect(result.fields).toEqual(expect.arrayContaining([
    expect.objectContaining({ nativePath: 'graph.axes.ranges.primaryY.min', status: 'applied', GraphitixConfigPath: 'config.yMin' }),
    expect.objectContaining({ nativePath: 'graph.axes.ranges.primaryY.max', status: 'applied', GraphitixConfigPath: 'config.yMax' }),
    expect.objectContaining({ nativePath: 'graph.axes.ranges.x.min', status: 'unsupported', reason: 'categorical-manual-range-not-representable' }),
    expect.objectContaining({ nativePath: 'graph.axes.ranges.x.max', status: 'unsupported', reason: 'categorical-manual-range-not-representable' })
  ]));
});

test('Box keeps imported Prism axes narrower than its normal readability minimum', async ({ page }) => {
  test.setTimeout(120_000);
  const fixture = await createPrismAxisRangeVariant('individual-baseline-boxplot.prism', {}, { x: 59.04 });
  const tabId = await importControlledFixture(page, 'individual-baseline-boxplot.prism', 'box', fixture);
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    return !!root?.querySelector('#boxPlot svg') && window.Components?.box?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const readAxisLengths = async id => page.evaluate(ownerId => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(ownerId, 'box') || null;
    const frame = root?.querySelector('#boxPlot')?.closest('.svgbox') || null;
    return {
      x: Number(frame?.dataset?.cartesianAxisLengthX),
      y: Number(frame?.dataset?.cartesianAxisLengthY)
    };
  }, id);
  const geometry = await readAxisLengths(tabId);
  expect(geometry.x).toBeCloseTo(59.04, 0);
  expect(geometry.y).toBeCloseTo(192, 0);

  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  const parsed = await parseWorkspaceArchive(page, archive.base64, 'axis-length.graph');
  const savedTab = parsed.session.tabs.find(tab => tab.type === 'box');
  expect(savedTab?.payload?.config?.axis?.importedMinimumPlotPx).toEqual({ x: 59.04, y: 192 });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  const restoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.prismBinding)?.id);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredId}"]`).click();
  await waitForComponentOwnerReady(page, 'box', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
  expect(await readAxisLengths(restoredId)).toEqual(geometry);

  const resized = await page.evaluate(ownerId => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(ownerId, 'box') || null;
    const frame = root?.querySelector('#boxPlot')?.closest('.svgbox') || null;
    if (!frame || typeof window.Shared?.applyResizableBoxSize !== 'function') return null;
    const rect = frame.getBoundingClientRect();
    window.Shared.applyResizableBoxSize(frame, {
      width: Math.round(rect.width + 120),
      height: Math.round(rect.height),
      preserveAspectLock: false,
      reason: 'e2e-prism-box-user-resize'
    });
    window.Components?.box?.__getState?.()?.scheduleDraw?.({
      viewOnly: true,
      reason: 'e2e-prism-box-user-resize'
    });
    return true;
  }, restoredId);
  expect(resized).toBe(true);
  await waitForComponentOwnerReady(page, 'box', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
  const userResizedGeometry = await readAxisLengths(restoredId);
  expect(userResizedGeometry.x).toBeGreaterThan(geometry.x + 40);
  const resizedArchive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  const resizedParsed = await parseWorkspaceArchive(page, resizedArchive.base64, 'resized-axis.graph');
  const resizedTab = resizedParsed.session.tabs.find(tab => tab.type === 'box');
  expect(resizedTab?.payload?.config?.axis?.importedMinimumPlotPx).toEqual({ x: 59.04, y: 192 });
  await openWorkspaceArchiveBuffer(page, Buffer.from(resizedArchive.base64, 'base64'), { componentType: 'box' });
  const resizedRestoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.prismBinding)?.id);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${resizedRestoredId}"]`).click();
  await waitForComponentOwnerReady(page, 'box', { tabId: resizedRestoredId, requireMountedRoot: true, requireIdle: true });
  expect(await readAxisLengths(resizedRestoredId)).toEqual(userResizedGeometry);
});

async function importPrismV1Fixture(page, fixtureName, expectedType){
  const fixturePath = path.join(
    __dirname,
    '..',
    '..',
    '__tests__',
    'fixtures',
    'prism',
    'v1',
    fixtureName
  );
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixturePath);
  await expect.poll(() => page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).filter(tab => !tab.isWelcome).map(tab => tab.type)
  )), { timeout: 80_000 }).toEqual([expectedType]);
  const tabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
  return tabId;
}

async function createPrismSeriesColorVariant(fixtureName, seriesIndex, color){
  const fixturePath = path.join(
    __dirname,
    '..',
    '..',
    '__tests__',
    'fixtures',
    'prism-binary',
    'v10',
    'controlled',
    fixtureName
  );
  const zip = await JSZip.loadAsync(fs.readFileSync(fixturePath));
  const documentModel = JSON.parse(await zip.file('document.json').async('string'));
  const graphPath = `graphs/${documentModel.sheets.graphs[0]}/data.bin`;
  const graph = Buffer.from(await zip.file(graphPath).async('uint8array'));
  const outer = prismBinary.parseOuter(graph);
  const frame = outer && prismBinary.extractZvalFrame(outer);
  const zval = outer?.records.find(record => record.type === 0x0852);
  if(!frame || !zval){
    throw new Error(`Missing Prism graph property tree in ${fixtureName}`);
  }
  const rawProperties = Buffer.from(require('../../libs/pako.min.js').inflate(frame.payload));
  const key = Buffer.from('PCFF_Plot::connectlinecolor');
  const valueOffsets = [];
  let keyOffset = -1;
  while((keyOffset = rawProperties.indexOf(key, keyOffset + 1)) >= 0){
    const typeOffset = keyOffset + key.length + 8;
    const sizeOffset = keyOffset + key.length + 12;
    const valueOffset = keyOffset + key.length + 16;
    if(rawProperties.readUInt32LE(typeOffset) !== 1 || rawProperties.readUInt32LE(sizeOffset) !== 4){
      throw new Error(`Unexpected Prism line-color value in ${fixtureName}`);
    }
    valueOffsets.push(valueOffset);
  }
  if(valueOffsets.length <= seriesIndex){
    throw new Error(`Could not find Prism series ${seriesIndex} line color in ${fixtureName}`);
  }
  const rgba = /^#[0-9a-f]{6}$/i.test(color)
    ? color.slice(1).match(/.{2}/g).map(value => parseInt(value, 16)).concat(255)
    : null;
  if(!rgba){
    throw new Error(`Invalid fixture color: ${color}`);
  }
  rawProperties.set(rgba, valueOffsets[seriesIndex]);
  const compressed = zlib.deflateSync(rawProperties, { level: 9 });
  const zvalPayload = Buffer.alloc(16 + compressed.length);
  zvalPayload.write('Zval', 0, 'ascii');
  zvalPayload.writeUInt32LE(compressed.length, 4);
  zvalPayload.writeUInt32LE(rawProperties.length, 8);
  compressed.copy(zvalPayload, 12);
  zvalPayload.write('Zend', 12 + compressed.length, 'ascii');
  const recordHeader = Buffer.alloc(6);
  recordHeader.writeUInt16LE(zval.type, 0);
  recordHeader.writeUInt32LE(zvalPayload.length, 2);
  const changedGraph = Buffer.concat([
    graph.subarray(0, zval.offset),
    recordHeader,
    zvalPayload,
    graph.subarray(zval.offset + 6 + zval.size)
  ]);
  const delta = zvalPayload.length - zval.size;
  outer.records.filter(record => (record.type & 0xC000) === 0x8000
    && record.offset < zval.offset
    && record.offset + 6 + record.size >= zval.offset + 6 + zval.size)
    .forEach(record => changedGraph.writeUInt32LE(record.size + delta, record.offset + 2));
  zip.file(graphPath, changedGraph);
  return zip.generateAsync({ type: 'nodebuffer' });
}


for(const scenario of [
  { file: 'individual-baseline-bar.prism', graphType: 'bar', pointMode: 'none' },
  { file: 'individual-baseline-bar-plus-individual-value-overlay.prism', graphType: 'bar', pointMode: 'overlay' },
  { file: 'individual-baseline-boxplot.prism', graphType: 'box', pointMode: 'none' }
]){
  test(`imports Prism ${scenario.graphType} graph type from ${scenario.file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file);
    await page.waitForFunction(({ id, graphType, pointMode }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      return window.Main?.session?.workspaceState?.activeTabId === id
        && root?.querySelector('#boxGraphType')?.value === graphType
        && (!pointMode || root?.querySelector('#boxPointMode')?.value === pointMode)
        && !!root?.querySelector('#boxPlot svg')
        && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, { id: tabId, graphType: scenario.graphType, pointMode: scenario.pointMode }, { timeout: 30_000 });
  });
}

test('Column Box retains independent Prism point visibility through render and archive reopen', async ({ page }) => {
  test.setTimeout(120_000);
  const fixturePath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10',
    'controlled', 'individual-baseline-boxplot.prism');
  const zip = await JSZip.loadAsync(fs.readFileSync(fixturePath));
  const documentModel = JSON.parse(await zip.file('document.json').async('string'));
  const graphId = documentModel.sheets.graphs[0];
  const member = `graphs/${graphId}/data.bin`;
  const binary = Buffer.from(await zip.file(member).async('uint8array'));
  const outer = prismBinary.parseOuter(new Uint8Array(binary));
  const modes = prismBinary.extractColumnPointModes(outer);
  expect(modes).toHaveLength(3);
  const visibleByDataSet = new Map([[0, false], [1, true], [2, false]]);
  const oldHidden = modes.filter(item => !item.pointsVisible).length;
  const newHidden = Array.from(visibleByDataSet.values()).filter(visible => !visible).length;
  const graph = outer.records.find(record => record.type === 0x0013);
  binary[graph.start + 26] += newHidden - oldHidden;
  const styles = Object.values(prismBinary.locateSeriesStyleFields(outer) || {});
  modes.forEach(item => {
    binary[styles.find(style => style.dataSetIndex === item.dataSetIndex).styleRecordStart + 125]
      = visibleByDataSet.get(item.dataSetIndex) ? 6 : 0;
  });
  zip.file(member, binary);
  const variant = await zip.generateAsync({ type: 'nodebuffer' });
  const tabId = await importControlledFixture(page, 'column-box-mixed-point-visibility.prism', 'box', variant);
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });

  const read = id => page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    const svg = root?.querySelector('#boxPlot svg') || null;
    return {
      pointMode: root?.querySelector('#boxPointMode')?.value,
      visibility: [0, 1, 2].map(index => session?.state?.styles?.pointStyles?.[index]?.visible),
      pointCounts: [0, 1, 2].map(index => svg?.querySelectorAll(
        `g[data-export-layer="box-points"][data-trace="${index}"] circle:not([data-point-proxy="1"]), g[data-export-layer="box-points"][data-trace="${index}"] rect:not([data-point-proxy="1"]), g[data-export-layer="box-points"][data-trace="${index}"] path:not([data-point-proxy="1"])`
      ).length || 0)
    };
  }, id);
  const initial = await read(tabId);
  expect(initial.pointMode).toBe('overlay');
  expect(initial.visibility).toEqual([false, true, false]);
  expect(initial.pointCounts[0]).toBe(0);
  expect(initial.pointCounts[1]).toBeGreaterThan(0);
  expect(initial.pointCounts[2]).toBe(0);

  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  const restoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs.find(tab => tab.prismBinding)?.id);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredId}"]`).click();
  await waitForComponentOwnerReady(page, 'box', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
  expect(await read(restoredId)).toEqual(initial);
});

for(const scenario of [
  { file: 'individual-baseline-frame-only-20261026.prism', showFrame: true, showGrid: false },
  { file: 'individual-baseline-grid-only-20261026.prism', showFrame: false, showGrid: true }
]){
  test(`imports Prism frame and horizontal grid from ${scenario.file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file);
    await page.waitForFunction(({ id, showFrame, showGrid }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const svg = root?.querySelector('#boxPlot svg') || null;
      const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
      return window.Main?.session?.workspaceState?.activeTabId === id
        && !!svg
        && root?.querySelector('[data-cartesian-axis-presentation-host="box"] [data-axis-presentation-field="frameStyle"]')?.value
          === window.Shared.cartesianAxisPresentation.fromControls(session?.state?.controls).frameStyle
        && window.Shared.cartesianAxisPresentation.toLegacyShowFrame(
          window.Shared.cartesianAxisPresentation.fromControls(session?.state?.controls)
        ) === showFrame
        && root?.querySelector('#boxShowGrid')?.checked === showGrid
        && session?.state?.controls?.showFrame === showFrame
        && session?.state?.controls?.showGrid === showGrid
        && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, { id: tabId, showFrame: scenario.showFrame, showGrid: scenario.showGrid }, { timeout: 30_000 });

    const rendered = await page.evaluate(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const svg = root?.querySelector('#boxPlot svg') || null;
      const frame = svg?.querySelector('[data-box-frame="1"]') || null;
      const frameLines = frame && getComputedStyle(frame).display !== 'none'
        ? Array.from(frame.querySelectorAll('[data-presentation-part="frame"][data-frame-edge]')) : [];
      const gridLayer = svg?.querySelector('[data-layer="box-grid"]') || null;
      return {
        frameLinesVisible: frameLines.filter(line => getComputedStyle(line).display !== 'none').length,
        gridLinesVisible: gridLayer && getComputedStyle(gridLayer).display !== 'none'
          ? gridLayer.childElementCount : 0
      };
    }, tabId);
    expect(rendered.frameLinesVisible).toBe(scenario.showFrame ? 2 : 0);
    expect(rendered.gridLinesVisible > 0).toBe(scenario.showGrid);
  });
}

for(const scenario of [
  { file: 'individual-baseline-boxplot-treated-border-red.prism', graphType: 'box', treatedFill: '#808080', treatedBorder: '#ff0000', points: [2, 2, 2] },
  { file: 'individual-baseline-boxplot-treated-border-red.pzfx', folder: 'matched-pzfx', graphType: 'box', treatedFill: '#808080', treatedBorder: '#ff0000', points: [2, 2, 2] },
  { file: 'individual-baseline-boxplot-Treated-red-filled.prism', graphType: 'box', treatedFill: '#ff0000', treatedBorder: '#000000', points: [2, 2, 2] },
  { file: 'individual-baseline-boxplot-1px-border.prism', graphType: 'box', treatedFill: '#808080', treatedBorder: '#000000', points: [2, 2, 1] },
  { file: 'individual-baseline-bar-no-border.prism', graphType: 'bar', treatedFill: '#808080', treatedBorder: '#000000', points: [0, 0, 0] }
]){
  test(`applies Prism ${scenario.graphType} fill and border styles from ${scenario.file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file, 'box', null, scenario.folder || 'controlled');
    await page.waitForFunction(({ id, graphType }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      return window.Main?.session?.workspaceState?.activeTabId === id
        && root?.querySelector('#boxGraphType')?.value === graphType
        && !!root?.querySelector('#boxPlot svg [data-box-shape="body"]:not([data-summary-line="1"])[data-trace="2"]')
        && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, { id: tabId, graphType: scenario.graphType }, { timeout: 30_000 });
    const imported = await page.evaluate(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
      const svg = root?.querySelector('#boxPlot svg') || null;
      const body = svg?.querySelector('[data-box-shape="body"]:not([data-summary-line="1"])[data-trace="2"]') || null;
      const median = svg?.querySelector('[data-box-overlay-kind="box-median"][data-trace="2"]') || null;
      const whiskers = svg?.querySelector('[data-box-overlay-kind="box-whiskers"][data-trace="2"]') || null;
      return {
        style: session?.state?.styles?.traceShapeStyles?.[2] || null,
        styles: [0, 1, 2].map(index => session?.state?.styles?.traceShapeStyles?.[index] || null),
        summaryStyle: session?.state?.styles?.summaryStyles?.[2] || null,
        fillColor: session?.state?.visual?.fillColors?.[2] || null,
        borderColor: session?.state?.visual?.borderColors?.[2] || null,
        rendered: body ? {
          fill: body.getAttribute('fill'),
          stroke: body.getAttribute('stroke'),
          width: Number(body.getAttribute('data-inner-stroke-width') ?? body.getAttribute('stroke-width'))
        } : null,
        overlayWidths: {
          median: median ? Number(median.getAttribute('stroke-width')) : null,
          whiskers: whiskers ? Number(whiskers.getAttribute('stroke-width')) : null
        },
        overlayColors: {
          median: median?.getAttribute('stroke') || null,
          whiskers: whiskers?.getAttribute('stroke') || null
        }
      };
    }, tabId);
    const expectedWidths = scenario.points.map(prismThicknessToCssPixels);
    expect(imported.style).toMatchObject({
      fill: scenario.treatedFill, borderColor: scenario.treatedBorder, thickness: expectedWidths[2]
    });
    expect(imported.styles).toMatchObject([
      { fill: 'rgba(0, 0, 0, 0.502)', borderColor: '#000000', thickness: expectedWidths[0] },
      { fill: '#a0a0a4', borderColor: '#000000', thickness: expectedWidths[1] },
      { fill: scenario.treatedFill, borderColor: scenario.treatedBorder, thickness: expectedWidths[2] }
    ]);
    expect(imported.fillColor).toBe(scenario.treatedFill);
    expect(imported.borderColor).toBe(scenario.treatedBorder);
    expect(imported.rendered).toMatchObject({
      fill: scenario.treatedFill,
      stroke: expectedWidths[2] > 0 ? scenario.treatedBorder : 'none',
      width: expectedWidths[2]
    });
    if(scenario.graphType === 'box'){
      expect(imported.summaryStyle).toMatchObject({ color: scenario.treatedBorder, thickness: expectedWidths[2] });
      expect(imported.overlayWidths).toEqual({
        median: expectedWidths[2],
        whiskers: expectedWidths[2]
      });
      expect(imported.overlayColors).toEqual({
        median: scenario.treatedBorder,
        whiskers: scenario.treatedBorder
      });
    }
  });
}

test('applies Prism bar error-bar color and thickness to the matching dataset', async ({ page }) => {
  test.setTimeout(90_000);
  const file = 'individual-baseline-bar-treated-errorbar-5pt-red-20261027.prism';
  const tabId = await importControlledFixture(page, file);
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    return session?.state?.controls?.graphType === 'bar'
      && !!root?.querySelector('#boxPlot svg [data-box-overlay-kind="bar-error"][data-style-trace="2"]')
      && window.Components?.box?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    const overlay = root?.querySelector('#boxPlot svg [data-box-overlay-kind="bar-error"][data-style-trace="2"]') || null;
    return {
      summaryStyles: session?.state?.styles?.summaryStyles || {},
      overlay: overlay ? {
        color: overlay.getAttribute('stroke'),
        width: Number(overlay.getAttribute('stroke-width'))
      } : null
    };
  }, tabId);
  const treatedWidth = prismThicknessToCssPixels(5);
  expect(imported.summaryStyles[0]).toMatchObject({ color: '#000000', thickness: prismThicknessToCssPixels(0.5) });
  expect(imported.summaryStyles[1]).toMatchObject({ color: '#000000', thickness: prismThicknessToCssPixels(0.5) });
  expect(imported.summaryStyles[2]).toMatchObject({ color: '#ff0000', thickness: treatedWidth });
  expect(imported.overlay).toEqual({ color: '#ff0000', width: treatedWidth });
});

for(const scenario of [
  { file: 'individual-baseline-boxplot-log2-yaxis-20261027.prism', base: 2, notation: 'decimal', hint: { min: 2, max: 16, tickInterval: 1, tickStart: 2 }, ticks: ['2', '4', '8', '16'] },
  { file: 'individual-baseline-boxplot-log2-yaxis-scientific-20261027.prism', base: 2, notation: 'scientific', hint: { min: 2, max: 16, tickInterval: 1, tickStart: 2 }, ticks: ['2×10⁰', '4×10⁰', '8×10⁰', '1.6×10¹'] },
  { file: 'individual-baseline-boxplot-log10-yaxis-20261027.prism', base: 10, notation: 'decimal', hint: { min: 1, max: 10, tickInterval: 1, tickStart: 1 }, ticks: ['1', '10'] }
]){
  test(`imports Prism log base ${scenario.base} with ${scenario.notation} tick labels`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file);
    await page.waitForFunction(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
      const ticks = root?.querySelectorAll('#boxPlot svg [data-box-axis-tick="y"]') || [];
      return session?.state?.controls?.logScale === true
        && !!session?.state?.controls?.logBase
        && ticks.length > 0
        && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, tabId, { timeout: 30_000 });

    const imported = await page.evaluate(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
      const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id) || null;
      return {
        controls: session?.state?.controls || {},
        hint: session?.state?.layout?.axisSettings?.y?.autoRangeHint || null,
        notation: session?.state?.layout?.axisSettings?.y?.notation || null,
        payload: tab?.payload?.config || {},
        ticks: Array.from(root?.querySelectorAll('#boxPlot svg [data-box-axis-tick="y"]') || [])
          .map(node => node.textContent?.trim() || '')
      };
    }, tabId);
    expect(imported.controls).toMatchObject({ logScale: true, logBase: scenario.base, yMin: '', yMax: '' });
    expect(imported.hint).toEqual(scenario.hint);
    expect(imported.notation).toBe(scenario.notation);
    expect(imported.payload.axis?.notation?.y).toBe(scenario.notation);
    expect(imported.payload).toMatchObject({ logScale: true, logBase: scenario.base });
    expect(imported.ticks).toEqual(scenario.ticks);
  });
}

for(const scenario of [
  { file: 'scatter-graph.prism', type: 'scatter' },
  { file: 'line-graph.prism', type: 'line' }
]){
  test(`routes the same XY table to ${scenario.type} from its graph connections`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file, scenario.type);
    await page.waitForFunction(({ id, type }) => {
      const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id);
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, type) || null;
      const plot = type === 'line' ? '#linePlot #lineSvg' : '#scatterPlot #scatterSvg';
      const component = window.Components?.[type];
      return tab?.type === type
        && !!root?.querySelector(plot)
        && component?.isIdleForSnapshot?.() === true;
    }, { id: tabId, type: scenario.type }, { timeout: 30_000 });
  });
}

for(const scenario of [
  { file: 'scatter-graph.prism', type: 'scatter' },
  { file: 'line-graph.prism', type: 'line' }
]){
  test(`applies decoded Prism axes and per-dataset styles to ${scenario.type}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file, scenario.type);
    await page.waitForFunction(({ id, type }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, type) || null;
      return window.Main?.session?.workspaceState?.activeTabId === id
        && !!root?.querySelector(`#${type}Plot svg`)
        && window.Components?.[type]?.isIdleForSnapshot?.() === true;
    }, { id: tabId, type: scenario.type }, { timeout: 30_000 });

    const imported = await page.evaluate(({ id, type }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, type) || null;
      const session = window.Components?.[type]?.__testHooks?.getSession?.(id) || null;
      const svgBox = root?.querySelector(`#${type}Plot`)?.closest('.svgbox') || null;
      const fonts = window.Shared?.fontControls?.exportScopeStyles?.(type, { tabId: id }) || {};
      return {
        axes: session?.state?.axisSettings || null,
        axisLengths: {
          x: Number(svgBox?.dataset?.cartesianAxisLengthX),
          y: Number(svgBox?.dataset?.cartesianAxisLengthY)
        },
        fonts,
        labels: session?.state?.labels || null,
        grouped: session?.state?.grouped || null,
        styles: session?.state?.styles || null,
        largeAutoApplied: window.Components?.scatter?.__testHooks?.resolveColorMode?.({
          mode: session?.state?.styles?.colorMode || 'auto',
          graphType: 'scatter',
          pointCount: 20000,
          viewMode: '2d',
          preservePrismColors: session?.state?.styles?.preservePrismColors === true
        })?.applied || null,
        largeAutoSuppressed: window.Components?.scatter?.__testHooks?.resolveColorMode?.({
          mode: session?.state?.styles?.colorMode || 'auto',
          graphType: 'scatter',
          pointCount: 20000,
          viewMode: '2d',
          preservePrismColors: session?.state?.styles?.preservePrismColors === true
        })?.autoDensitySuppressed || false,
        explicitDensityApplied: window.Components?.scatter?.__testHooks?.resolveColorMode?.({
          mode: 'density',
          graphType: 'scatter',
          pointCount: 20000,
          viewMode: '2d',
          preservePrismColors: session?.state?.styles?.preservePrismColors === true
        })?.applied || null
      };
    }, { id: tabId, type: scenario.type });

    expect(imported.axes.strokeWidth).toBeCloseTo(prismThicknessToCssPixels(1), 3);
    expect(imported.axes.x.majorTickLength).toBe(8);
    expect(imported.axes.y.majorTickLength).toBe(8);
    expect(imported.axisLengths.x).toBeCloseTo(288, 0);
    expect(imported.axisLengths.y).toBeCloseTo(192, 0);
    expect(imported.fonts.xTick).toMatchObject({ fontSize: '11pt', fontWeight: '700' });
    expect(imported.fonts.yTick).toMatchObject({ fontSize: '11pt', fontWeight: '700' });

    if(scenario.type === 'scatter'){
      expect(imported.styles.colorMode).toBe('auto');
      expect(imported.styles.preservePrismColors).toBe(true);
      expect(imported.largeAutoApplied).toBe('solid');
      expect(imported.largeAutoSuppressed).toBe(true);
      expect(imported.explicitDensityApplied).toBe('density');
      expect(imported.fonts.graphTitle).toMatchObject({ fontSize: '14pt' });
      expect(imported.fonts.xTitle).toMatchObject({ fontSize: '12pt' });
      expect(imported.fonts.yTitle).toMatchObject({ fontSize: '12pt' });
      expect(imported.styles.labelStyles['Median reaction time']).toMatchObject({
        shape: 'square', size: 4, fill: '#000000'
      });
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'scatter' });
      const restoredId = await page.evaluate(() => window.Main.session.workspaceState.tabs
        .find(tab => tab.type === 'scatter' && tab.payload?.config?.preservePrismColors === true)?.id);
      expect(restoredId).toBeTruthy();
      await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restoredId}"]`).click();
      await waitForComponentOwnerReady(page, 'scatter', { tabId: restoredId, requireMountedRoot: true, requireIdle: true });
      const restored = await page.evaluate(id => {
        const session = window.Components.scatter.__testHooks.getSession(id);
        const settings = session?.state?.styles || {};
        return {
          colorMode: settings.colorMode,
          preservePrismColors: settings.preservePrismColors,
          largeAutoApplied: window.Components.scatter.__testHooks.resolveColorMode({
            mode: settings.colorMode,
            graphType: 'scatter',
            pointCount: 20000,
            viewMode: '2d',
            preservePrismColors: settings.preservePrismColors
          })?.applied || null
        };
      }, restoredId);
      expect(restored).toEqual({ colorMode: 'auto', preservePrismColors: true, largeAutoApplied: 'solid' });
    }else{
      expect(imported.grouped.labels).toEqual(['Mean reaction time', 'Median reaction time', '25th percentile']);
      expect(imported.grouped.shapes).toEqual(['circle', 'square', 'triangle']);
      expect(imported.styles.series['Median reaction time']).toMatchObject({ dotSize: 4, markerFill: '#000000' });
    }
  });
}

test('keeps Prism downward triangles distinct from upward triangles in categorical XY graphs', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'treated-triangle-down.prism', 'box');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    return session?.state?.styles?.pointStyles?.[1]?.shape === 'triangle-down'
      && !!root?.querySelector('#boxPlot svg g[data-export-layer="box-points"][data-trace="1"] path:not([data-point-proxy="1"])')
      && window.Components?.box?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    const paths = Array.from(root?.querySelectorAll('#boxPlot svg g[data-export-layer="box-points"][data-trace="1"] path:not([data-point-proxy="1"])') || []);
    return {
      treatedShape: session?.state?.styles?.pointStyles?.[1]?.shape,
      points: paths.map(path => path.getAttribute('d'))
    };
  }, tabId);

  expect(imported.treatedShape).toBe('triangle-down');
  expect(imported.points.some(d => /^M\s*[-\d.]+\s+[-\d.]+\s+L\s*[-\d.]+\s+[-\d.]+\s+L\s*[-\d.]+\s+[-\d.]+\s+Z$/.test(d || ''))).toBe(true);
  const downwardPath = imported.points.find(d => /^M\s*[-\d.]+\s+[-\d.]+\s+L\s*[-\d.]+\s+[-\d.]+\s+L\s*[-\d.]+\s+[-\d.]+\s+Z$/.test(d || ''));
  expect(downwardPath).toBeTruthy();
  const vertices = [...downwardPath.matchAll(/[-\d.]+/g)].map(match => Number(match[0]));
  const ys = [vertices[1], vertices[3], vertices[5]];
  expect(ys.filter(y => Math.abs(y - Math.min(...ys)) < 1e-8)).toHaveLength(2);
  expect(ys.filter(y => Math.abs(y - Math.max(...ys)) < 1e-8)).toHaveLength(1);
});

test('imports Prism symbol size and color for the matching categorical XY condition', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'treated-red.prism', 'box');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    return session?.state?.styles?.pointStyles?.[1]?.size === 9
      && session?.state?.styles?.pointStyles?.[1]?.fill === '#ff0000'
      && !!root?.querySelector('#boxPlot svg g[data-export-layer="box-points"][data-trace="1"] path:not([data-point-proxy="1"])')
      && window.Components?.box?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    const redMarkers = Array.from(root?.querySelectorAll('#boxPlot svg g[data-export-layer="box-points"][data-trace="1"] path:not([data-point-proxy="1"])') || [])
      .filter(marker => marker.getAttribute('fill') === '#ff0000');
    return {
      treated: session?.state?.styles?.pointStyles?.[1] || null,
      redMarkers: redMarkers.length,
      markerSizes: redMarkers.map(marker => Number(marker.getAttribute('data-point-size')))
    };
  }, tabId);

  expect(imported.treated).toMatchObject({ shape: 'triangle-down', size: 9, fill: '#ff0000' });
  expect(imported.redMarkers).toBeGreaterThan(0);
  imported.markerSizes.forEach(size => expect(size).toBeCloseTo(18, 0));
});

test('imports changed Prism marker and axis styles into connected Line graphs', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'line-replicates-exchange-native.prism', 'line', null, 'saveback');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    return session?.state?.grouped?.labels?.includes('Treated')
      && !!root?.querySelector('#linePlot #lineSvg')
      && window.Components?.line?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    const svg = root?.querySelector('#linePlot svg') || null;
    return {
      axis: session?.state?.axisSettings || null,
      grouped: session?.state?.grouped || null,
      styles: session?.state?.styles || null,
      fonts: window.Shared?.fontControls?.exportScopeStyles?.('line', { tabId: id }) || {},
      treatedPlot: session?.state?.prismDatasetPresentation?.find(record => record.sourceId === 'B65E9D27-1C1C-407D-9CB4-563EC601E224') || null,
      redMarkers: Array.from(svg?.querySelectorAll('g[data-series="Treated"][data-line-style-role="markers"] rect') || [])
        .filter(marker => marker.getAttribute('fill') === '#ff0000')
        .map(marker => Number(marker.getAttribute('width')))
    };
  }, tabId);

  expect(imported.axis.strokeWidth).toBeCloseTo(prismThicknessToCssPixels(1), 3);
  expect(imported.axis.x.majorTickLength).toBe(8);
  expect(imported.axis.y.majorTickLength).toBe(8);
  expect(imported.grouped.shapes[1]).toBe('square');
  expect(imported.treatedPlot).toMatchObject({ plotObjectId: '1', legendLabel: 'Treated' });
  expect(imported.styles.series['plot:1']).toMatchObject({ dotSize: 9, markerFill: '#ff0000' });
  expect(imported.fonts.graphTitle).toMatchObject({ fontSize: '14pt' });
  expect(imported.fonts.xTitle).toMatchObject({ fontSize: '12pt' });
  expect(imported.fonts.yTitle).toMatchObject({ fontSize: '12pt' });
  expect(imported.redMarkers.length).toBeGreaterThan(0);
  imported.redMarkers.forEach(size => expect(size).toBeCloseTo(18, 0));
});

test('keeps each matched PZFX Line marker on its indexed dataset', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(
    page,
    'line-graph-mean-reaction-time-line-red.pzfx',
    'line',
    null,
    'matched-pzfx'
  );
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    return session?.state?.grouped?.shapes?.[2] === 'triangle'
      && root?.querySelectorAll('#linePlot svg g[data-series="25th percentile"][data-line-style-role="markers"] path').length > 0
      && window.Components?.line?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    const markers = Array.from(root?.querySelectorAll(
      '#linePlot svg g[data-series="25th percentile"][data-line-style-role="markers"] path'
    ) || []);
    return {
      shapes: session?.state?.grouped?.shapes,
      markerPaths: markers.map(marker => marker.getAttribute('d'))
    };
  }, tabId);

  expect(imported.shapes).toEqual(['circle', 'square', 'triangle']);
  expect(imported.markerPaths.length).toBeGreaterThan(0);
  imported.markerPaths.forEach(pathData => {
    const numbers = [...String(pathData || '').matchAll(/[-\d.]+/g)].map(match => Number(match[0]));
    expect(numbers.length).toBeGreaterThanOrEqual(6);
    expect(numbers[1]).toBeLessThan(numbers[3]);
    expect(numbers[1]).toBeLessThan(numbers[5]);
  });
});

test('imports XY replicates as two grouped Line conditions', async ({ page }) => {
  test.setTimeout(90_000);
  const prismPath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism', 'v1', 'example-file-line-y-axis.prism');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles(prismPath);
  await expect.poll(() => page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).filter(tab => !tab.isWelcome).map(tab => tab.type)
  )), { timeout: 80_000 }).toEqual(['line']);
  const tabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click();
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && !!root?.querySelector('#linePlot #lineSvg')
      && window.Components?.line?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });
  const groupedTable = await page.evaluate(id => {
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    const hot = session?.managers?.hot || window.Components?.line?.getHot?.() || null;
    return {
      replicates: session?.state?.grouped?.replicates,
      labels: session?.state?.grouped?.labels || [],
      tableFormat: session?.state?.controls?.tableFormat,
      header: hot?.getData?.()?.[0]?.slice(0, 7) || [],
      firstDataRow: hot?.getData?.()?.[1]?.slice(0, 7) || []
    };
  }, tabId);
  expect(groupedTable).toMatchObject({
    replicates: 3,
    labels: ['Control', 'Treated'],
    tableFormat: 'grouped',
    header: ['Hours', 'Control', '', '', 'Treated', '', ''],
    firstDataRow: ['0', '45', '34', '', '34', '31', '29']
  });
});

test('routes both XY and column tables in the mixed Prism archive', async ({ page }) => {
  test.setTimeout(90_000);
  await importControlledFixture(page, 'treated-size-6.prism', ['box', 'box']);
  const tabs = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome)
      .map(tab => ({ id: tab.id, type: tab.type }))
  ));
  expect(tabs.map(tab => tab.type)).toEqual(['box', 'box']);
  let activeTabId = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);

  for(const tab of tabs){
    if(activeTabId !== tab.id){
      await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"]`).click();
      activeTabId = tab.id;
    }
    await waitForComponentOwnerReady(page, tab.type, {
      expectedTabId: tab.id,
      requireMountedRoot: true,
      requirePublished: true,
      timeout: 30_000
    });
    await page.waitForFunction(({ id, type }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, type) || null;
      const graph = type === 'scatter'
        ? root?.querySelector('#scatterPlot #scatterSvg')
        : root?.querySelector('#boxPlot svg');
      return window.Main?.session?.workspaceState?.activeTabId === id
        && !!graph
        && graph.isConnected;
    }, tab, { timeout: 30_000 });
  }
});

for(const file of [
  'axis-width-4cm.prism',
  'axis-height-6cm.prism',
  'axis-thickness-2pt.prism',
  'axis-thickness-3pt.prism'
]){
  test(`routes categorical XY axis-style sample to Box: ${file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, file, ['box', 'box']);
    await page.waitForFunction(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      return window.Main?.session?.workspaceState?.activeTabId === id
        && !!root?.querySelector('#boxPlot svg')
        && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, tabId, { timeout: 30_000 });
  });
}

for(const scenario of [
  { file: 'individual-baseline.prism', x: 8, y: 8 },
  { file: 'individual-baseline-yaxis-ticklength-short.prism', x: 8, y: 6 }
]){
  test(`imports Prism tick lengths from ${scenario.file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file);
    await page.waitForFunction(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      return window.Main?.session?.workspaceState?.activeTabId === id
        && !!root?.querySelector('#boxPlot svg line[data-box-major-tick-axis="x"]')
        && !!root?.querySelector('#boxPlot svg line[data-box-major-tick-axis="y"]')
        && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, tabId, { timeout: 30_000 });
    const imported = await page.evaluate(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const svg = root?.querySelector('#boxPlot svg') || null;
      const tickLength = axis => {
        const tick = svg?.querySelector(`line[data-box-major-tick-axis="${axis}"]`);
        return tick ? Math.hypot(
          Number(tick.getAttribute('x2')) - Number(tick.getAttribute('x1')),
          Number(tick.getAttribute('y2')) - Number(tick.getAttribute('y1'))
        ) : null;
      };
      const state = window.Components?.box?.__getState?.();
      return {
        x: state?.axisSettings?.x?.majorTickLength,
        y: state?.axisSettings?.y?.majorTickLength,
        renderedX: tickLength('x'),
        renderedY: tickLength('y')
      };
    }, tabId);
    expect(imported.x).toBe(scenario.x);
    expect(imported.y).toBe(scenario.y);
    expect(imported.renderedX).toBeCloseTo(scenario.x, 2);
    expect(imported.renderedY).toBeCloseTo(scenario.y, 2);
  });
}

for(const scenario of [
  { file: 'individual-baseline.prism', xSize: 11, xWeight: '700', ySize: 11, yWeight: '700' },
  { file: 'individual-baseline-xaxis-labels-nonbold.prism', xSize: 11, xWeight: '400', ySize: 11, yWeight: '700' },
  { file: 'individual-baseline-yaxis-labels-nonbold.prism', xSize: 11, xWeight: '700', ySize: 11, yWeight: '400' },
  { file: 'individual-baseline-xaxis-labels-fontsize-14.prism', xSize: 14, xWeight: '700', ySize: 11, yWeight: '700' },
  { file: 'individual-baseline-yaxis-labels-fontsize-14.prism', xSize: 11, xWeight: '700', ySize: 14, yWeight: '700' }
]){
  test(`imports Prism X/Y tick-label fonts from ${scenario.file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file);
    await page.waitForFunction(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const svg = root?.querySelector('#boxPlot svg') || null;
      return window.Main?.session?.workspaceState?.activeTabId === id
        && !!svg?.querySelector('[data-box-axis-tick="x"]')
        && !!svg?.querySelector('[data-box-axis-tick="y"]')
        && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, tabId, { timeout: 30_000 });
    const imported = await page.evaluate(id => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const svg = root?.querySelector('#boxPlot svg') || null;
      const style = axis => {
        const label = svg?.querySelector(`[data-box-axis-tick="${axis}"]`);
        const computed = label ? window.getComputedStyle(label) : null;
        return {
          sizePx: Number.parseFloat(computed?.fontSize || ''),
          weight: computed?.fontWeight || null
        };
      };
      return { x: style('x'), y: style('y') };
    }, tabId);
    expect(imported.x.sizePx).toBeCloseTo(scenario.xSize * (96 / 72), 2);
    expect(imported.x.weight).toBe(scenario.xWeight);
    expect(imported.y.sizePx).toBeCloseTo(scenario.ySize * (96 / 72), 2);
    expect(imported.y.weight).toBe(scenario.yWeight);
  });
}

for (const extension of ['prism', 'pzfx']) {
test(`imports and renders every mixed-type demo .${extension} table`, async ({ page }) => {
  test.setTimeout(90_000);
  const prismPath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism', 'v1', `demo_dataset.${extension}`);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());

  await page.locator('#welcomeGraphFileInput').setInputFiles(prismPath);

  await expect.poll(() => page.evaluate(() => {
    const tabs = window.Main?.session?.workspaceState?.tabs || [];
    return tabs.filter(tab => !tab.isWelcome).map(tab => ({ title: tab.title, type: tab.type }));
  }), { timeout: 80_000 }).toEqual(extension === 'pzfx' ? expectedPzfxTabs : expectedTabs);

  const importedTabs = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome)
      .map(tab => ({ id: tab.id, title: tab.title, type: tab.type }))
  ));
  for (const tab of importedTabs) {
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"]`).click();
    const root = page.locator(`[data-workspace-tab-id="${tab.id}"]`);
    await expect(root.locator(`#${tab.type}Svg`)).toHaveCount(1);
    await expect(root.locator('.svgbox')).not.toContainText('Add data to the input table');
    if(tab.title === 'Grouped: Entering replicate data'){
      await expect(root.locator('#boxTableFormat')).toHaveValue('grouped');
      await expect(root.locator('#boxGroupedReplicates')).toHaveValue('5');
    }
  }
});
}

for (const extension of ['prism', 'pzfx']) {
  test(`imports donut proportions and trace border from ${extension}`, async ({ page }) => {
    test.setTimeout(120_000);
    await importControlledFixture(page, `donut.${extension}`, 'pie', null, 'parts-of-whole');
    const trace = page.locator('#pieSvg [data-pie-trace="1"][data-pie-trace-mode="donut"]').first();
    await expect(trace).toBeVisible();
    const check = async () => {
      const result = await trace.evaluate(node => {
        const radii = [...node.getAttribute('d').matchAll(/A\s+([\d.]+)\s+([\d.]+)/g)].map(match => Number(match[1]));
        return { radii, stroke: node.getAttribute('stroke'), width: Number(node.getAttribute('stroke-width')) };
      });
      expect(result.radii).toHaveLength(2);
      expect(result.radii[1] / result.radii[0]).toBeCloseTo(0.5, 5);
      expect(result.stroke).toBe('#000000');
      expect(result.width).toBeGreaterThan(0);
      await trace.dispatchEvent('click');
      await expect(page.locator('#pieBorderWidth')).toHaveValue(String(prismThicknessToCssPixels(0.5)));
      await expect(page.locator('.pie-trace-controls')).toContainText('1.44');
    };
    await check();
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'pie' });
    await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requireIdle: true });
    await check();
    await page.close();
  });
}

for (const type of ['pie', 'donut']) {
  test(`${type} frame stays within the graph when its legend is shown`, async ({ page }) => {
    test.setTimeout(90_000);
    await importControlledFixture(page, `${type}.prism`, 'pie', null, 'parts-of-whole');
    await page.locator('#pieShowFrame').check();
    await expect.poll(() => page.evaluate(() => {
      const svg = document.querySelector('#pieSvg');
      const right = svg?.querySelector('[data-frame-edge="right"]');
      return right ? {
        frameRight: Number(right.getAttribute('x1')),
        graphWidth: Number(svg.dataset.pieBaseWidth)
      } : null;
    })).toEqual(expect.objectContaining({ frameRight: expect.any(Number), graphWidth: expect.any(Number) }));
    const readBounds = () => page.evaluate(() => {
      const svg = document.querySelector('#pieSvg');
      const edge = svg.querySelector('[data-frame-edge="right"]');
      const box = document.querySelector('#pieGraphPanel .svgbox').getBoundingClientRect();
      const edgeRect = edge.getBoundingClientRect();
      const traceRect = svg.querySelector('[data-pie-trace="1"]').getBoundingClientRect();
      return { frameRight: Number(edge.getAttribute('x1')), graphWidth: Number(svg.dataset.pieBaseWidth),
        edgeScreen: edgeRect.right, boxScreen: box.right,
        trace: { x: traceRect.x, y: traceRect.y, width: traceRect.width, height: traceRect.height } };
    });
    const bounds = await readBounds();
    expect(bounds.frameRight).toBe(bounds.graphWidth);
    expect(bounds.edgeScreen).toBeLessThanOrEqual(bounds.boxScreen + 1);
    await page.locator('#pieShowLegend').evaluate(node => {
      node.checked = false;
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForFunction(() => !document.querySelector('#pieSvg [data-legend-viewport-content="true"]'));
    await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requireIdle: true });
    const hidden = await readBounds();
    expect(hidden.frameRight).toBe(hidden.graphWidth);
    for (const key of ['x', 'y', 'width', 'height']) expect(hidden.trace[key]).toBeCloseTo(bounds.trace[key], 0);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'pie' });
    await waitForComponentOwnerReady(page, 'pie', { requireMountedRoot: true, requireIdle: true });
    const restored = await readBounds();
    expect(restored.frameRight).toBe(restored.graphWidth);
  });
}

for(const scenario of prismV1SingleFixtures){
  test(`opens and renders Prism v1 fixture ${scenario.file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importPrismV1Fixture(page, scenario.file, scenario.type);
    await page.waitForFunction(({ id, type }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, type) || null;
      const graph = {
        box: root?.querySelector('#boxPlot svg'),
        line: root?.querySelector('#linePlot #lineSvg'),
        scatter: root?.querySelector('#scatterPlot #scatterSvg'),
        pie: root?.querySelector('#pieSvg'),
        survival: root?.querySelector('#survivalSvg')
      }[type];
      const component = window.Components?.[type];
      return window.Main?.session?.workspaceState?.activeTabId === id
        && !!graph
        && component?.isIdleForSnapshot?.() === true;
    }, { id: tabId, type: scenario.type }, { timeout: 30_000 });
    const graphHasData = await page.evaluate(({ id, type }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, type) || null;
      if(type === 'box'){
        return (window.Components?.box?.__testHooks?.getSession?.(id)?.managers?.hot?.getData?.() || []).length > 2;
      }
      if(type === 'line'){
        return root?.querySelectorAll('#linePlot #lineSvg [data-line-style-role="line"]').length > 0;
      }
      if(type === 'scatter'){
        return root?.querySelectorAll('#scatterPlot #scatterSvg [data-scatter-point-interaction]').length > 0;
      }
      if(type === 'pie'){
        return root?.querySelectorAll('#pieSvg path[data-pie-trace="1"]').length > 0;
      }
      return root?.querySelectorAll('#survivalSvg path[data-group]').length > 0;
    }, { id: tabId, type: scenario.type });
    expect(graphHasData).toBe(true);
  });
}

for(const extension of ['prism', 'pzfx']){
test(`preserves automatic Prism labels, fonts, axis geometry and bar colors in linked .${extension} tables`, async ({ page }) => {
  test.setTimeout(150_000);
  const expectedTitles = ['STAG2_RNA_seq2', 'STAG1_RNA_seq2', 'STAG2', 'MED1', 'PAXIP1', 'NIPBL'];
  const prismPath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', `testfile.${extension}`);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles(prismPath);

  await expect.poll(() => page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome && tab.type === 'box')
      .map(tab => tab.title)
      .sort()
  )), { timeout: 120_000 }).toEqual(expectedTitles.slice().sort());

  const tabs = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).filter(tab => !tab.isWelcome).map(tab => ({ id: tab.id, title: tab.title }))
  ));
  for(const tab of tabs){
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"]`).click();
    await page.waitForFunction(({ id, title }) => {
      if(window.Main?.session?.workspaceState?.activeTabId !== id){
        return false;
      }
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
      const svg = root?.querySelector('#boxPlot svg');
      const graphTitle = svg?.querySelector('[data-font-role="graphTitle"]')?.textContent?.trim() || '';
      return graphTitle === title && window.Components?.box?.isIdleForSnapshot?.() === true;
    }, { id: tab.id, title: tab.title }, { timeout: 30_000 });
  }
  const imported = await page.evaluate(tabs => tabs.map(({ id, title: tabTitle }) => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box') || null;
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    const svgBox = root?.querySelector('#boxPlot')?.closest('.svgbox') || null;
    const svg = root?.querySelector('#boxPlot svg') || null;
    return {
      tabTitle,
      title: svg?.querySelector('[data-font-role="graphTitle"]')?.textContent || '',
      xLabel: svg?.querySelector('[data-font-role="xTitle"]')?.textContent || '',
      yLabel: svg?.querySelector('[data-box-axis-title="y"]')?.textContent || '',
      width: Number(svgBox?.dataset?.cartesianAxisLengthX),
      height: Number(svgBox?.dataset?.cartesianAxisLengthY),
      axisWidth: Number(svg?.querySelector('[data-box-primary-axis]')?.getAttribute('stroke-width')),
      fonts: window.Shared?.fontControls?.exportScopeStyles?.('box', { tabId: id }) || {},
      fills: Object.values(session?.state?.styles?.traceShapeStyles || {}).map(style => style?.fill || null)
    };
  }), tabs);

  expect(imported).toHaveLength(expectedTitles.length);
  expect(imported.every(item => item.title.trim() === item.tabTitle && item.xLabel.trim() === 'XTitle')).toBe(true);
  imported.forEach(item => {
    const firstGraph = item.tabTitle === 'STAG2_RNA_seq2';
    expect(item.yLabel).toBe('TPM counts');
    expect(item.axisWidth).toBeCloseTo(prismThicknessToCssPixels(firstGraph ? 2 : 1), 3);
    expect(item.fonts.graphTitle).toMatchObject({ fontSize: '14pt', fontWeight: '700' });
    expect(item.fonts.xTitle).toMatchObject({ fontSize: '12pt', fontWeight: '700' });
    expect(item.fonts.yTitle).toMatchObject({ fontSize: '12pt', fontWeight: '700' });
    expect(item.fonts.xTick).toMatchObject({ fontSize: '11pt', fontWeight: '700' });
    expect(item.fonts.yTick).toMatchObject({ fontSize: '11pt', fontWeight: '700' });
    expect(item.fills.some(fill => fill && fill !== '#808080')).toBe(true);
    expect(item.width).toBeCloseTo(firstGraph ? 370.56 : 288, 0);
    expect(item.height).toBeCloseTo(firstGraph ? 261.12 : 192, 0);
  });
  const secondGraph = imported.find(item => item.tabTitle === 'STAG1_RNA_seq2');
  expect(secondGraph.fills).toContain('#008000');
  expect(secondGraph.fills).toContain('#ad07e3');
});
}

test('applies verified graph metadata and recomputes Survival curves in testnew.prism', async ({ page }) => {
  test.setTimeout(150_000);
  const expected = [
    { title: 'XY: Entering replicate data', type: 'scatter' },
    { title: 'Grouped: Entering replicate data', type: 'box' },
    { title: 'Data 6', type: 'scatter' },
    { title: 'Survival: Two groups', type: 'survival' }
  ];
  const prismPath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'matched-pzfx', 'testnew.prism');
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#welcomeGraphFileInput').setInputFiles(prismPath);

  await expect.poll(() => page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome)
      .map(({ title, type }) => ({ title, type }))
      .sort((a, b) => a.title.localeCompare(b.title))
  )), { timeout: 120_000 }).toEqual(expected.slice().sort((a, b) => a.title.localeCompare(b.title)));

  const tabs = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome)
      .map(({ id, title, type }) => ({ id, title, type }))
  ));
  for(const tab of tabs){
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"]`).click();
    await page.waitForFunction(({ id, type }) => window.Main?.session?.workspaceState?.activeTabId === id
      && window.Components?.[type]?.isIdleForSnapshot?.() === true, tab, { timeout: 30_000 });
  }
  const stateByTitle = await page.evaluate(tabs => Object.fromEntries(tabs.map(({ id, title, type }) => {
    const session = window.Components?.[type]?.__testHooks?.getSession?.(id) || null;
    const state = session?.state || {};
    const tab = window.Main?.session?.workspaceState?.tabs?.find(item => String(item.id) === String(id)) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, type) || null;
    const graphBox = root?.querySelector('.svgbox') || null;
    const axisSettings = type === 'box'
      ? (state.layout?.axisSettings || state.axisSettings || null)
      : (state.axisSettings || null);
    const survivalSvg = root?.querySelector('#survivalSvg') || null;
    const survivalSvgBox = survivalSvg?.closest('.svgbox') || null;
    return [title, {
      labels: state.labels || null,
      axis: state.axisSettings || null,
      plotGeometry: {
        width: Number(graphBox?.dataset?.cartesianAxisLengthX),
        height: Number(graphBox?.dataset?.cartesianAxisLengthY)
      },
      axisStrokeWidth: axisSettings?.strokeWidth,
      fonts: window.Shared?.fontControls?.exportScopeStyles?.(type, { tabId: id }) || {},
      groupedType: state.controls?.graphType || '',
      scatterShapes: state.styles?.labelShapes || {},
      scatterFitRecipe: state.prismFitRecipe || null,
      scatterFitPaths: Array.from(root?.querySelectorAll('[data-scatter-overlay="trend"]') || [])
        .map(path => path.getAttribute('data-series') || ''),
      survivalAxis: state.axisSettings || null,
      prismGraphId: tab?.prismBinding?.graphId || '',
      survivalGeometry: {
        width: Number(survivalSvgBox?.dataset?.cartesianAxisLengthX),
        height: Number(survivalSvgBox?.dataset?.cartesianAxisLengthY)
      },
      survivalColors: state.labelColors || {},
      survivalCurves: Array.from(root?.querySelectorAll('#survivalSvg path[data-survival-series-color-target="stroke"][data-group]') || [])
        .filter(path => !path.hasAttribute('data-survival-censor-mark'))
        .map(path => [path.getAttribute('data-group'), path.getAttribute('stroke'), path.getAttribute('d')]),
      survivalCensorMarkCount: root?.querySelectorAll('#survivalSvg path[data-survival-censor-mark="1"]').length || 0
    }];
  })), tabs);

  expect(stateByTitle['XY: Entering replicate data'].labels).toMatchObject({
    title: 'XY: Entering replicate data', x: 'Hours', y: 'YTitle'
  });
  expect(stateByTitle['XY: Entering replicate data'].axis.strokeWidth)
    .toBeCloseTo(prismThicknessToCssPixels(1), 3);
  expect(stateByTitle['XY: Entering replicate data'].fonts).toMatchObject({
    xTick: { fontSize: '11pt', fontWeight: '700' },
    yTick: { fontSize: '11pt', fontWeight: '700' }
  });
  expect(stateByTitle['XY: Entering replicate data'].scatterFitRecipe).toMatchObject({
    modelId: 'doseResponse4pl', xScale: 'raw-concentration', method: 'ols',
    series: [
      { sourceDatasetId: '8A86F10D-90B5-426F-B09A-D792BC48ADC3' },
      { sourceDatasetId: '206EAA55-5478-4851-8F42-F602C6BAFD60' }
    ]
  });
  expect(stateByTitle['XY: Entering replicate data'].scatterFitPaths.slice().sort())
    .toEqual(['Control', 'Treated']);
  expect(stateByTitle['Grouped: Entering replicate data'].groupedType).toBe('strip');
  expect(stateByTitle['Data 6'].scatterShapes).toMatchObject({ Negative: 'circle', Positive: 'square' });
  const survival = stateByTitle['Survival: Two groups'];
  expect(survival.prismGraphId).toBe('E5652A45-54B5-45EB-A053-E348B46143C5');
  expect(survival.survivalAxis.y.tickLabelMultiplier).toBe(100);
  expect(survival.survivalGeometry.width).toBeCloseTo(288, 0);
  expect(survival.survivalGeometry.height).toBeCloseTo(192, 0);
  expect(survival.survivalColors).toMatchObject({ Control: '#000000', Treated: '#a0a0a4' });
  expect(survival.survivalCurves.map(([group, color]) => [group, color]).sort())
    .toEqual([['Control', '#000000'], ['Treated', '#a0a0a4']]);
  expect(survival.survivalCurves.every(([, , pathData]) => pathData?.startsWith('M'))).toBe(true);
  expect(survival.survivalCensorMarkCount).toBeGreaterThan(0);
  for(const title of expected.map(item => item.title).filter(title => title !== 'Survival: Two groups')){
    expect(stateByTitle[title].plotGeometry.width).toBeCloseTo(288, 0);
    expect(stateByTitle[title].plotGeometry.height).toBeCloseTo(192, 0);
    expect(stateByTitle[title].axisStrokeWidth).toBeCloseTo(prismThicknessToCssPixels(1), 3);
  }
});

test('renders six-byte Prism plot labels through the ordinary Box legend', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.on('dialog', dialog => dialog.accept());
  const prismPath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism', 'v1', 'demo_dataset.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(prismPath);
  await expect.poll(() => page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome)
      .some(tab => tab.title === 'Grouped: Entering replicate data' && tab.type === 'box')
  )), { timeout: 90_000 }).toBe(true);

  const tab = await page.evaluate(() => {
    const item = (window.Main?.session?.workspaceState?.tabs || [])
      .find(candidate => !candidate.isWelcome
        && candidate.title === 'Grouped: Entering replicate data'
        && candidate.type === 'box');
    return item ? { id: item.id, title: item.title } : null;
  });
  const nativeTableViewer = page.locator('.prism-native-table-viewer');
  await expect(nativeTableViewer).toBeVisible({ timeout: 30_000 });
  await nativeTableViewer.getByRole('button', { name: 'Close' }).click();
  const importedTab = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tab.id}"]`);
  await expect(importedTab).toBeEnabled({ timeout: 30_000 });
  await importedTab.click();
  await waitForComponentOwnerReady(page, 'box', { tabId: tab.id, requireMountedRoot: true, requireIdle: true });
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'box');
    const labels = Array.from(root?.querySelectorAll('[data-box-legend="1"] text') || [])
      .map(node => node.textContent?.trim());
    return labels.includes('Cysticercus') && labels.includes('ESA');
  }, tab.id, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const root = window.Shared.workspaceTabs.getMountedRoot(id, 'box');
    const session = window.Components.box.__testHooks.getSession(id);
    return {
      labels: Array.from(root?.querySelectorAll('[data-box-legend="1"] text') || [])
        .map(node => node.textContent?.trim()),
      presentations: (session?.state?.prismDatasetPresentation || [])
        .map(item => [item.dataSetId, item.plotObjectId, item.legendLabel])
        .filter(item => item[2])
    };
  }, tab.id);
  expect(imported.labels).toEqual(expect.arrayContaining(['Cysticercus', 'ESA']));
  expect(imported.presentations.map(item => item[2]).sort()).toEqual(['Cysticercus', 'ESA']);
});

test('preserves Prism Box styles when the import owner becomes inactive', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="box"] [data-welcome-action="new"]').click();
  const firstTabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator('#addWorkspaceTab').click();
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="box"] [data-welcome-action="new"]').click();
  const secondTabId = await page.evaluate(ids => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome && tab.id !== ids.first)?.id || null
  ), { first: firstTabId });
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();

  await page.evaluate(() => {
    const tableImport = window.Shared?.tableImport;
    const originalOpenFile = tableImport?.openFile;
    if(typeof originalOpenFile !== 'function'){
      throw new Error('Prism table importer is unavailable');
    }
    window.__prismImportGate = { started: false, release: null };
    const gate = window.__prismImportGate;
    const waitForRelease = new Promise(resolve => { gate.release = resolve; });
    tableImport.openFile = (...args) => {
      gate.started = true;
      return waitForRelease.then(() => originalOpenFile(...args)).then(result => {
        gate.completed = result?.prismImportAccepted === true;
        return result;
      });
    };
  });
  const fixturePath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled', 'individual-red-square.prism');
  await page.locator(`[data-workspace-tab-id="${firstTabId}"] #boxFile`).setInputFiles(fixturePath);
  await page.waitForFunction(() => window.__prismImportGate?.started === true);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${secondTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, secondTabId);
  await page.evaluate(() => window.__prismImportGate?.release?.());
  await page.waitForFunction(() => window.__prismImportGate?.completed === true, null, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    return {
      title: session?.state?.labels?.titleText,
      pointStyle: session?.state?.styles?.pointStyles?.[2],
      axisWidth: session?.state?.layout?.axisSettings?.strokeWidth,
      activeTabId: window.Main?.session?.workspaceState?.activeTabId
    };
  }, firstTabId);
  expect(imported.activeTabId).toBe(secondTabId);
  expect(imported.pointStyle).toMatchObject({ shape: 'square', fill: '#ff0000', size: 3 });
  expect(imported.axisWidth).toBeCloseTo(prismThicknessToCssPixels(1), 3);

  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id,
  firstTabId, { timeout: 30_000 });
  const reactivated = await page.evaluate(id => {
    const box = window.Components?.box;
    const session = box?.__testHooks?.getSession?.(id) || null;
    const payload = box?.getPayload?.() || null;
    return {
      sessionStyle: session?.state?.styles?.pointStyles?.[2] || null,
      projectedStyle: box?.__getState?.()?.pointStyles?.[2] || null,
      payloadStyle: payload?.config?.pointStyles?.[2] || null,
      isIdle: box?.isIdleForSnapshot?.() === true
    };
  }, firstTabId);
  expect(reactivated.sessionStyle).toMatchObject({ shape: 'square', fill: '#ff0000', size: 3 });
  expect(reactivated.projectedStyle).toMatchObject({ shape: 'square', fill: '#ff0000', size: 3 });
  expect(reactivated.payloadStyle).toMatchObject({ shape: 'square', fill: '#ff0000', size: 3 });
});

test('preserves Prism Box graph subtype when its import owner becomes inactive', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="box"] [data-welcome-action="new"]').click();
  const firstTabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator('#addWorkspaceTab').click();
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="box"] [data-welcome-action="new"]').click();
  const secondTabId = await page.evaluate(id => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome && tab.id !== id)?.id || null
  ), firstTabId);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.evaluate(() => {
    const tableImport = window.Shared?.tableImport;
    const originalOpenFile = tableImport?.openFile;
    window.__prismSubtypeImportGate = { started: false, release: null };
    const gate = window.__prismSubtypeImportGate;
    const waitForRelease = new Promise(resolve => { gate.release = resolve; });
    tableImport.openFile = (...args) => {
      gate.started = true;
      return waitForRelease.then(() => originalOpenFile(...args));
    };
  });
  const fixturePath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled', 'individual-baseline-bar.prism');
  await page.locator(`[data-workspace-tab-id="${firstTabId}"] #boxFile`).setInputFiles(fixturePath);
  await page.waitForFunction(() => window.__prismSubtypeImportGate?.started === true);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${secondTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, secondTabId);
  await page.evaluate(() => window.__prismSubtypeImportGate?.release?.());
  await page.waitForFunction(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id) || null;
    return tab?.payload?.config?.graphType === 'bar';
  }, firstTabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const session = window.Components?.box?.__testHooks?.getSession?.(id) || null;
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id) || null;
    return {
      activeTabId: window.Main?.session?.workspaceState?.activeTabId,
      graphType: session?.state?.controls?.graphType,
      payloadGraphType: tab?.payload?.config?.graphType
    };
  }, firstTabId);
  expect(imported.activeTabId).toBe(secondTabId);
  expect(imported.graphType).toBe('bar');
  expect(imported.payloadGraphType).toBe('bar');

  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id
    && document.querySelector('#boxGraphType')?.value === 'bar', firstTabId, { timeout: 30_000 });
});

test('persists delayed Prism Scatter styles through owner-tab activation and payload capture', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="scatter"] [data-welcome-action="new"]').click();
  const firstTabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator('#addWorkspaceTab').click();
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="scatter"] [data-welcome-action="new"]').click();
  const secondTabId = await page.evaluate(id => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome && tab.id !== id)?.id || null
  ), firstTabId);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.evaluate(() => {
    const tableImport = window.Shared?.tableImport;
    const originalOpenFile = tableImport?.openFile;
    window.__prismScatterImportGate = { started: false, release: null };
    const gate = window.__prismScatterImportGate;
    const waitForRelease = new Promise(resolve => { gate.release = resolve; });
    tableImport.openFile = (...args) => {
      gate.started = true;
      return waitForRelease.then(() => originalOpenFile(...args));
    };
  });
  const fixturePath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'saveback', 'scatter-exchange-native.prism');
  await page.locator(`[data-workspace-tab-id="${firstTabId}"] #scatterFile`).setInputFiles(fixturePath);
  await page.waitForFunction(() => window.__prismScatterImportGate?.started === true);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${secondTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, secondTabId);
  await page.evaluate(() => window.__prismScatterImportGate?.release?.());
  await page.waitForFunction(id => {
    const session = window.Components?.scatter?.__testHooks?.getSession?.(id) || null;
    return session?.state?.styles?.labelStyles?.['Median reaction time']?.fill === '#0000ff';
  }, firstTabId, { timeout: 30_000 });
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'scatter') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && window.Components?.scatter?.isIdleForSnapshot?.() === true
      && !!root?.querySelector('#scatterPlot svg g[data-export-layer="scatter-points"] circle[data-plot-point="1"]');
  }, firstTabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const scatter = window.Components?.scatter;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'scatter') || null;
    const session = scatter?.__testHooks?.getSession?.(id) || null;
    const payload = scatter?.getPayload?.() || null;
    return {
      projected: session?.state?.styles?.labelStyles?.['Median reaction time'] || null,
      payload: payload?.config?.labelStyles?.['Median reaction time'] || null,
      rendered: Array.from(root?.querySelectorAll('#scatterPlot svg g[data-export-layer="scatter-points"] circle[data-plot-point="1"]') || [])
        .map(marker => ({ fill: marker.getAttribute('fill'), width: Number(marker.getAttribute('r')) * 2 }))
    };
  }, firstTabId);
  expect(imported.projected).toMatchObject({ shape: 'circle', size: 7, fill: '#0000ff' });
  expect(imported.payload).toMatchObject({ shape: 'circle', size: 7, fill: '#0000ff' });
  expect(imported.rendered.some(marker => marker.fill === '#0000ff')).toBe(true);
  imported.rendered.filter(marker => marker.fill === '#0000ff').forEach(marker => expect(marker.width).toBeCloseTo(14, 0));
});

test('persists delayed Prism Line color through owner-tab activation and payload capture', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="line"] [data-welcome-action="new"]').click();
  const firstTabId = await page.evaluate(() => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome)?.id || null
  ));
  await page.locator('#addWorkspaceTab').click();
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="line"] [data-welcome-action="new"]').click();
  const secondTabId = await page.evaluate(id => (
    (window.Main?.session?.workspaceState?.tabs || []).find(tab => !tab.isWelcome && tab.id !== id)?.id || null
  ), firstTabId);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.evaluate(() => {
    const tableImport = window.Shared?.tableImport;
    const originalOpenFile = tableImport?.openFile;
    window.__prismLineImportGate = { started: false, release: null };
    const gate = window.__prismLineImportGate;
    const waitForRelease = new Promise(resolve => { gate.release = resolve; });
    tableImport.openFile = (...args) => {
      gate.started = true;
      return waitForRelease.then(() => originalOpenFile(...args));
    };
  });
  const fixturePath = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary', 'v10', 'controlled', 'line-graph-mean-reaction-time-line-red.prism');
  await page.locator(`[data-workspace-tab-id="${firstTabId}"] #lineFile`).setInputFiles(fixturePath);
  await page.waitForFunction(() => window.__prismLineImportGate?.started === true);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${secondTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, secondTabId);
  await page.evaluate(() => window.__prismLineImportGate?.release?.());
  await page.waitForFunction(id => {
    const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
    return session?.state?.styles?.series?.['Median reaction time']?.lineStroke === '#ff0000';
  }, firstTabId, { timeout: 30_000 });
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && window.Components?.line?.isIdleForSnapshot?.() === true
      && !!root?.querySelector('#linePlot [data-line-style-role="line"][data-series="Median reaction time"]');
  }, firstTabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const line = window.Components?.line;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
    const session = line?.__testHooks?.getSession?.(id) || null;
    const payload = line?.getPayload?.() || null;
    return {
      projected: session?.state?.styles?.series?.['Median reaction time'] || null,
      payload: payload?.config?.seriesStyles?.['Median reaction time'] || null,
      rendered: Array.from(root?.querySelectorAll('#linePlot [data-line-style-role="line"][data-series="Median reaction time"]') || [])
        .map(node => node.getAttribute('stroke'))
    };
  }, firstTabId);
  expect(imported.projected).toMatchObject({ lineStroke: '#ff0000' });
  expect(imported.payload).toMatchObject({ lineStroke: '#ff0000' });
  expect(imported.rendered.length).toBeGreaterThan(0);
  imported.rendered.forEach(color => expect(color).toBe('#ff0000'));
});

test('persists delayed Prism Pie slice color through owner-tab activation and payload capture', async ({ page }) => {
  test.setTimeout(120_000);
  const { firstTabId, secondTabId } = await startDelayedPrismStyleImport(
    page, 'pie', 'pie-chart-import-slice-B-red.prism'
  );
  await page.waitForFunction(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id) || null;
    return tab?.payload?.config?.colors?.B === '#ff0000'
      && tab?.payload?.config?.title === 'Number of Students';
  }, firstTabId, { timeout: 30_000 });
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && window.Components?.pie?.isIdleForSnapshot?.() === true
      && root?.querySelector('#pieSvg [data-pie-trace="1"][data-pie-trace-label="B"]')?.getAttribute('fill') === '#ff0000';
  }, firstTabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const component = window.Components.pie;
    const runtime = component.captureRuntimeState({ tabId: id });
    runtime.__internalState = { version: 2, componentKey: 'pie', tabId: id, targets: {
      state: { titleText: 'Stale default', colors: { B: '#00ff00' } },
      projectedPieSession: { state: { titleText: 'Stale default', colors: { B: '#00ff00' } } }
    } };
    component.applyRuntimeState(runtime, { tabId: id, reason: 'legacy-runtime-authority-check' });
    const foreignAccepted = component.applyRuntimeState({ ...runtime, tabId: 'foreign-owner',
      __runtimeOwner: { ...runtime.__runtimeOwner, tabId: 'foreign-owner' } }, { tabId: id });
    const unknownCaptureEmpty = component.captureRuntimeState({ tabId: 'unknown-owner' }) === null;
    const session = component.__testHooks.getSession(id);
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    return { activeTabId: window.Main?.session?.workspaceState?.activeTabId, foreignAccepted, unknownCaptureEmpty,
      color: session?.state?.colors?.B, payloadColor: tab?.payload?.config?.colors?.B,
      title: session?.state?.titleText, payloadTitle: tab?.payload?.config?.title,
      renderedTitle: root?.querySelector('#pieSvg [data-font-role="graphTitle"]')?.textContent || '' };
  }, firstTabId);
  expect(imported.activeTabId).toBe(firstTabId);
  expect(imported.foreignAccepted).toBe(false);
  expect(imported.unknownCaptureEmpty).toBe(true);
  expect(imported.color).toBe('#ff0000');
  expect(imported.payloadColor).toBe('#ff0000');
  expect(imported.title).toBe('Number of Students');
  expect(imported.payloadTitle).toBe('Number of Students');
  expect(imported.renderedTitle).toBe('Number of Students');
  expect(secondTabId).not.toBe(firstTabId);
});

test('persists delayed Prism Survival series color through owner-tab activation and payload capture', async ({ page }) => {
  test.setTimeout(120_000);
  const fixtureName = 'survival-yaxis-tick-normal-20261026.prism';
  const redFixture = await createPrismSeriesColorVariant(fixtureName, 1, '#ff0000');
  const { firstTabId, secondTabId } = await startDelayedPrismStyleImport(
    page, 'survival', fixtureName, redFixture
  );
  await page.waitForFunction(id => {
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id) || null;
    return tab?.payload?.config?.labelColors?.['Treatment A'] === '#ff0000'
      && tab?.payload?.config?.title === 'Survival proportions: Survival of Three groups'
      && tab?.payload?.config?.xLabel === 'Days'
      && tab?.payload?.config?.yLabel === 'Probability of Survival';
  }, firstTabId, { timeout: 30_000 });
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${firstTabId}"]`).click();
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && window.Components?.survival?.isIdleForSnapshot?.() === true
      && Array.from(root?.querySelectorAll('#survivalSvg path[data-survival-series-color-target="stroke"][data-group="Treatment A"]') || [])
        .some(path => path.getAttribute('stroke') === '#ff0000');
  }, firstTabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const component = window.Components.survival;
    const runtime = component.captureRuntimeState({ tabId: id });
    runtime.__internalState = { version: 2, componentKey: 'survival', tabId: id, targets: {
      state: { titleText: 'Stale default', labelColors: { 'Treatment A': '#00ff00' } }
    } };
    component.applyRuntimeState(runtime, { tabId: id, reason: 'legacy-runtime-authority-check' });
    const foreignAccepted = component.applyRuntimeState({ ...runtime, tabId: 'foreign-owner',
      __runtimeOwner: { ...runtime.__runtimeOwner, tabId: 'foreign-owner' } }, { tabId: id });
    const unknownCaptureEmpty = component.captureRuntimeState({ tabId: 'unknown-owner' }) === null;
    const session = component.__testHooks.getSession(id);
    const tab = (window.Main?.session?.workspaceState?.tabs || []).find(item => item.id === id) || null;
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    return { activeTabId: window.Main?.session?.workspaceState?.activeTabId, foreignAccepted, unknownCaptureEmpty,
      color: session?.state?.labelColors?.['Treatment A'],
      payloadColor: tab?.payload?.config?.labelColors?.['Treatment A'],
      title: session?.state?.titleText, xLabel: session?.state?.controls?.xLabel,
      yLabel: session?.state?.controls?.yLabel, config: tab?.payload?.config,
      rendered: {
        title: root?.querySelector('#survivalSvg [data-font-role="graphTitle"]')?.textContent || '',
        xLabel: root?.querySelector('#survivalSvg [data-font-role="xTitle"]')?.textContent || '',
        yLabel: root?.querySelector('#survivalSvg [data-font-role="yTitle"]')?.textContent || ''
      } };
  }, firstTabId);
  expect(imported.activeTabId).toBe(firstTabId);
  expect(imported.foreignAccepted).toBe(false);
  expect(imported.unknownCaptureEmpty).toBe(true);
  expect(imported.color).toBe('#ff0000');
  expect(imported.payloadColor).toBe('#ff0000');
  expect(imported.title).toBe('Survival proportions: Survival of Three groups');
  expect(imported.xLabel).toBe('Days');
  expect(imported.yLabel).toBe('Probability of Survival');
  expect(imported.config).toMatchObject({ title: 'Survival proportions: Survival of Three groups',
    xLabel: 'Days', yLabel: 'Probability of Survival' });
  expect(imported.rendered).toEqual({ title: 'Survival proportions: Survival of Three groups',
    xLabel: 'Days', yLabel: 'Probability of Survival' });
  expect(secondTabId).not.toBe(firstTabId);
});

for(const scenario of [
  { file: 'line-graph.prism', dataset: 'Median reaction time', points: 0.5, color: '#000000' },
  { file: 'line-graph-mean-reaction-time-line-1pt-thickness.prism', dataset: 'Median reaction time', points: 1, color: '#000000' },
  { file: 'line-graph-mean-reaction-time-line-4pt-thickness.prism', dataset: 'Median reaction time', points: 4, color: '#000000' },
  { file: 'line-graph-mean-reaction-time-line-red.prism', dataset: 'Median reaction time', points: 0.5, color: '#ff0000' }
]){
  test(`applies Prism line width and color from ${scenario.file}`, async ({ page }) => {
    test.setTimeout(90_000);
    const tabId = await importControlledFixture(page, scenario.file, 'line');
    await page.waitForFunction(id => window.Components?.line?.isIdleForSnapshot?.() === true
      && window.Main?.session?.workspaceState?.activeTabId === id,
    tabId, { timeout: 30_000 });
    const style = await page.evaluate(({ id, key }) => {
      const session = window.Components?.line?.__testHooks?.getSession?.(id) || null;
      return session?.state?.styles?.series?.[key] || null;
    }, { id: tabId, key: scenario.dataset });
    const rendered = await page.evaluate(({ id, key }) => {
      const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'line') || null;
      return Array.from(root?.querySelectorAll('[data-line-style-role="line"]') || [])
        .filter(node => node.getAttribute('data-series') === key)
        .map(node => ({
          color: node.getAttribute('stroke'),
          width: Number(node.getAttribute('stroke-width'))
        }));
    }, { id: tabId, key: scenario.dataset });
    expect(rendered.length).toBeGreaterThan(0);
    rendered.forEach(line => expect(line.color).toBe(scenario.color));
    expect(style?.lineStroke).toBe(scenario.color);
    const expectedWidth = prismThicknessToCssPixels(scenario.points);
    expect(style?.lineStrokeWidth).toBeCloseTo(expectedWidth, 3);
    rendered.forEach(line => expect(line.width).toBeCloseTo(expectedWidth, 3));
  });
}

test('applies Prism per-slice color to its matching Pie category', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'pie-chart-import-slice-B-red.prism', 'pie');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && !!root?.querySelector('#pieSvg [data-pie-trace="1"][data-pie-trace-label="B"]')
      && window.Components?.pie?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    const session = window.Components?.pie?.__testHooks?.getSession?.(id) || null;
    const slices = Array.from(root?.querySelectorAll('#pieSvg [data-pie-trace="1"][data-pie-trace-mode="pie"]') || []);
    return {
      title: session?.state?.titleText,
      renderedTitle: root?.querySelector('#pieSvg [data-font-role="graphTitle"]')?.textContent || '',
      colors: session?.state?.colors || {},
      fills: slices.map(slice => [slice.getAttribute('data-pie-trace-label'), slice.getAttribute('fill')])
    };
  }, tabId);
  expect(imported.title).toBe('Number of Students');
  expect(imported.renderedTitle).toBe('Number of Students');
  expect(imported.colors.B).toBe('#ff0000');
  expect(imported.fills.find(([label]) => label === 'B')?.[1]).toBe('#ff0000');
});

test('imports and renders the Prism parts-of-a-whole PZFX graph as a Pie', async ({ page }) => {
  test.setTimeout(90_000);
  const fixture = fs.readFileSync(path.join(
    __dirname,
    '..',
    '..',
    '__tests__',
    'fixtures',
    'prism',
    'v1',
    'parts_of_whole.pzfx'
  ));
  const tabId = await importControlledFixture(page, 'parts_of_whole.pzfx', 'pie', fixture);
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && root?.querySelectorAll('#pieSvg path[data-pie-trace="1"][data-pie-trace-mode="pie"]').length === 4
      && window.Components?.pie?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    const session = window.Components?.pie?.__testHooks?.getSession?.(id) || null;
    const labels = Array.from(root?.querySelectorAll('#pieSvg path[data-pie-trace="1"][data-pie-trace-mode="pie"]') || [])
      .map(path => path.getAttribute('data-pie-trace-label'));
    return {
      values: (session?.managers?.hot?.getData?.() || []).slice(1)
        .filter(row => String(row?.[0] ?? '').trim())
        .map(row => [row[0], row[1]]),
      labels
    };
  }, tabId);
  expect(imported.values).toEqual([
    ['Round and yellow', '315'],
    ['Round and green', '108'],
    ['Angular and yellow', '101'],
    ['Angular and green', '32']
  ]);
  expect(imported.labels).toEqual(imported.values.map(row => row[0]));
});

for (const extension of ['prism', 'pzfx']) {
  for (const type of ['pie', 'donut', 'stacked']) {
    test(`imports and renders ${type} from ${extension}`, async ({ page }) => {
      test.setTimeout(90_000);
      const tabId = await importControlledFixture(page, `${type}.${extension}`, 'pie', null, 'parts-of-whole');
      await expect.poll(() => page.evaluate(({ id, mode }) => {
        const root = window.Shared.workspaceTabs.getMountedRoot(id, 'pie');
        return {
          control: root?.querySelector('#pieChartType')?.value,
          payload: window.Components.pie.getPayload()?.config?.chartType,
          traces: root?.querySelectorAll(`[data-pie-trace="1"][data-pie-trace-mode="${mode}"]`).length || 0
        };
      }, { id: tabId, mode: type }), { timeout: 30_000 }).toEqual({ control: type, payload: type, traces: 5 });
      await expect.poll(() => page.evaluate(() => Number(window.Components.pie.getPayload()?.config?.borderWidth)))
        .toBeCloseTo(prismThicknessToCssPixels(1), 4);
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'pie' });
      await expect.poll(() => page.evaluate(mode => ({
        control: document.querySelector('#pieChartType')?.value,
        payload: window.Components.pie.getPayload()?.config?.chartType,
        traces: document.querySelectorAll(`#pieSvg [data-pie-trace="1"][data-pie-trace-mode="${mode}"]`).length
      }), type), { timeout: 30_000 }).toEqual({ control: type, payload: type, traces: 5 });
    });
  }
}

test('Pie native perimeter does not replace category legend paint or leak radial owner metadata', async ({ page }) => {
  test.setTimeout(120_000);
  const importedId = await importControlledFixture(page, 'pie-outer-border-3pt.prism', 'pie');
  const read = () => page.evaluate(() => {
    const pie = window.Components.pie;
    const tab = window.Main.session.getActiveTab();
    const payload = pie.getPayload({ tabId: tab.id });
    const runtime = pie.captureRuntimeState({ tabId: tab.id });
    const root = window.Shared.workspaceTabs.getMountedRoot(tab.id, 'pie');
    const traces = Object.fromEntries([...root.querySelectorAll('#pieSvg [data-pie-trace-label]')]
      .map(node => [node.dataset.pieTraceLabel, node.getAttribute('fill')]));
    const legend = Object.fromEntries([...root.querySelectorAll('#pieSvg [data-legend-swatch="1"][data-legend-key]')]
      .map(node => [node.dataset.legendKey, node.getAttribute('fill')]));
    return {
      data: payload.data, colors: payload.config.colors, legend, traces,
      perimeter: payload.config.outerBorderEnabled,
      diameter: payload.config.prismRadialDiameterPx,
      total: payload.config.prismTotalVisible,
      slicePresentation: payload.config.prismSlicePresentation,
      runtimeDiameter: runtime.state.prismRadialDiameterPx,
      runtimeTotal: runtime.state.prismTotalVisible,
      runtimeSlicePresentation: runtime.state.prismSlicePresentation
    };
  });
  const imported = await read();
  expect(imported.perimeter).toBe(true);
  expect(Object.keys(imported.legend).length).toBeGreaterThan(1);
  expect(new Set(Object.values(imported.traces)).size).toBeGreaterThan(1);
  expect(imported.legend).toEqual(imported.traces);
  expect(imported.slicePresentation).toBeNull();
  expect(imported.runtimeSlicePresentation).toBeNull();
  expect(imported.diameter).toBeGreaterThan(0);
  expect(imported.runtimeDiameter).toBe(imported.diameter);
  expect(imported.runtimeTotal).toBe(imported.total);
  const cacheAdmission = await page.evaluate(() => {
    const pie = window.Components.pie, tab = window.Main.session.getActiveTab();
    const cache = pie.captureRenderCache({ tabId: tab.id });
    const legacy = { ...cache, __graphitixRenderCache: { ...cache.__graphitixRenderCache } };
    delete legacy.__graphitixRenderCache.radialLegendPaint;
    return {
      current: pie.canRestoreRenderCache(cache, { tab, payload: tab.payload }),
      legacy: pie.canRestoreRenderCache(legacy, { tab, payload: tab.payload })
    };
  });
  expect(cacheAdmission).toEqual({ current: true, legacy: false });

  // Create the corresponding ordinary graph through the ordinary component
  // owner, using just its category colors and input table.
  await openComponentFromWelcome(page, { type: 'pie', pageId: 'piePage' });
  const ordinaryId = await page.evaluate(({ data, colors }) => {
    const pie = window.Components.pie, tab = window.Main.session.getActiveTab();
    const payload = pie.createEmptyPayload();
    payload.data = data;
    Object.assign(payload.config, { title: 'Ordinary category legend', colors, showLegend: true });
    pie.loadFromPayload(payload, { tabId: tab.id });
    return tab.id;
  }, imported);
  await waitForComponentOwnerReady(page, 'pie', { tabId: ordinaryId, requireMountedRoot: true, requirePublished: true, requireIdle: true });
  const ordinary = await read();
  expect(ordinary.legend).toEqual(imported.legend);
  expect(ordinary.traces).toEqual(imported.traces);
  expect(ordinary).toMatchObject({
    perimeter: false, diameter: 0, runtimeDiameter: null, total: null, runtimeTotal: null,
    slicePresentation: null, runtimeSlicePresentation: null
  });
  await page.evaluate(id => window.Main.tabs.activateTab(id), importedId);
  await waitForComponentOwnerReady(page, 'pie', { tabId: importedId, requireMountedRoot: true, requirePublished: true, requireIdle: true });
  expect(await read()).toEqual(imported);

  // Spare-grid capacity serialization is tracked separately in GTX-022.
  // Compare the entire populated rectangle, retaining interior empty rows.
  const sourceContent = ({ data, ...presentation }) => {
    let end = data.length;
    while (end && data[end - 1].every(cell => cell === '' || cell == null)) end--;
    return { data: data.slice(0, end), ...presentation };
  };
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'pie' });
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => tab.type === 'pie').length)).toBe(2);
  const owners = await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => tab.type === 'pie')
    .map(tab => ({ id: tab.id, imported: !!tab.prismBinding })));
  for (const owner of owners) {
    await page.evaluate(id => window.Main.tabs.activateTab(id), owner.id);
    await waitForComponentOwnerReady(page, 'pie', { tabId: owner.id, requireMountedRoot: true, requirePublished: true, requireIdle: true });
    expect(sourceContent(await read())).toEqual(sourceContent(owner.imported ? imported : ordinary));
  }
});

test('imports Prism Pie internal and outer borders independently', async ({ page }) => {
  test.setTimeout(120_000);
  const threePointTab = await importControlledFixture(page, 'pie-outer-border-3pt.prism', 'pie');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    const session = window.Components?.pie?.__testHooks?.getSession?.(id) || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && !!root?.querySelector('#pieSvg [data-pie-trace="1"]')
      && Number(session?.state?.controls?.borderWidth) > 0
      && window.Components?.pie?.isIdleForSnapshot?.() === true;
  }, threePointTab, { timeout: 30_000 });
  const enabled = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    const session = window.Components?.pie?.__testHooks?.getSession?.(id) || null;
    const trace = root?.querySelector('#pieSvg [data-pie-trace="1"]') || null;
    const perimeter = root?.querySelector('#pieSvg [data-pie-outer-border="true"]') || null;
    const payload = window.Components?.pie?.getPayload?.({ tabId: id }) || null;
    return {
      color: session?.state?.controls?.borderColor,
      width: Number(session?.state?.controls?.borderWidth),
      persisted: {
        color: payload?.config?.borderColor,
        width: Number(payload?.config?.borderWidth),
        outerColor: payload?.config?.outerBorderColor,
        outerWidth: Number(payload?.config?.outerBorderWidth),
        outerEnabled: payload?.config?.outerBorderEnabled
      },
      renderedColor: trace?.getAttribute('stroke'),
      renderedWidth: Number(trace?.getAttribute('stroke-width')),
      outerColor: perimeter?.getAttribute('stroke'),
      outerWidth: Number(perimeter?.getAttribute('stroke-width')),
      sliceCount: root?.querySelectorAll('#pieSvg [data-pie-trace="1"]').length || 0
    };
  }, threePointTab);
  expect(enabled.color).toBe('#000000');
  expect(enabled.width).toBeCloseTo(prismThicknessToCssPixels(0.5), 5);
  expect(enabled.persisted).toEqual({
    color: '#000000',
    width: prismThicknessToCssPixels(0.5),
    outerColor: '#000000',
    outerWidth: prismThicknessToCssPixels(3),
    outerEnabled: true
  });
  expect(enabled.renderedColor).toBe('#000000');
  expect(enabled.renderedWidth).toBeGreaterThan(0);
  expect(enabled.outerColor).toBe('#000000');
  expect(enabled.outerWidth).toBeGreaterThan(enabled.renderedWidth);
  expect(enabled.sliceCount).toBeGreaterThan(1);
});

test('preserves a disabled Prism outer Pie border and its internal border', async ({ page }) => {
  test.setTimeout(90_000);
  const disabledTab = await importControlledFixture(page, 'pie-outer-border-off.prism', 'pie');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    const session = window.Components?.pie?.__testHooks?.getSession?.(id) || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && !!root?.querySelector('#pieSvg')
      && session?.state?.controls?.outerBorderEnabled === false
      && window.Components?.pie?.isIdleForSnapshot?.() === true;
  }, disabledTab, { timeout: 30_000 });
  const disabled = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'pie') || null;
    const session = window.Components?.pie?.__testHooks?.getSession?.(id) || null;
    return {
      enabled: session?.state?.controls?.outerBorderEnabled,
      width: Number(session?.state?.controls?.borderWidth),
      traceCount: [...(root?.querySelectorAll('#pieSvg [data-pie-trace="1"]') || [])]
        .filter(node => Number(node.getAttribute('stroke-width')) > 0).length,
      perimeterCount: root?.querySelectorAll('#pieSvg [data-pie-outer-border="true"]').length || 0
    };
  }, disabledTab);
  expect(disabled).toEqual({
    enabled: false,
    width: prismThicknessToCssPixels(0.5),
    traceCount: 4,
    perimeterCount: 0
  });
});

test('applies Prism Survival line width and color to the matching group', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'survival-line-1pt-20261026.prism', 'survival');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && !!root?.querySelector('#survivalSvg')
      && window.Components?.survival?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });

  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    return {
      widths: session?.state?.labelStrokeWidth || {},
      colors: session?.state?.labelColors || {},
      curves: Array.from(root?.querySelectorAll('#survivalSvg path[data-survival-series-color-target="stroke"][data-group]') || [])
        .filter(path => !path.hasAttribute('data-survival-censor-mark'))
        .map(path => ({
          group: path.getAttribute('data-group'),
          color: path.getAttribute('stroke'),
          width: Number(path.getAttribute('stroke-width'))
        }))
    };
  }, tabId);
  expect(imported.curves.map(curve => curve.group)).toEqual(['Control', 'Treatment A', 'Treatment B']);
  expect(imported.curves.map(curve => curve.color)).toEqual(['#000000', '#000000', '#000000']);
  expect(imported.curves.map(curve => curve.width)).toEqual([
    expect.closeTo(prismThicknessToCssPixels(2), 3),
    expect.closeTo(prismThicknessToCssPixels(1), 3),
    expect.closeTo(prismThicknessToCssPixels(2), 3)
  ]);
  expect(imported.colors).toMatchObject({
    Control: '#000000',
    'Treatment A': '#000000',
    'Treatment B': '#000000'
  });
});

test('imports Survival colors and percent tick spacing from the Prism graph', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'survival-three-groups-tick-normal.prism', 'survival');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && !!root?.querySelector('#survivalSvg path[data-survival-series-color-target="stroke"][data-group]')
      && session?.state?.labelColors?.['Treatment B'] === '#000000'
      && window.Components?.survival?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    const curves = Array.from(root?.querySelectorAll('#survivalSvg path[data-survival-series-color-target="stroke"][data-group]') || [])
      .filter(path => !path.hasAttribute('data-survival-censor-mark'));
    const numericLabels = Array.from(root?.querySelectorAll('#survivalSvg text') || [])
      .map(node => node.textContent?.trim() || '')
      .filter(text => /^\d+(?:\.\d+)?$/.test(text));
    return {
      colors: session?.state?.labelColors || {},
      tickIntervals: {
        x: session?.state?.axisSettings?.x?.tickInterval,
        y: session?.state?.axisSettings?.y?.tickInterval
      },
      curves: curves.map(node => [node.getAttribute('data-group'), node.getAttribute('stroke')]),
      numericLabels
    };
  }, tabId);
  expect(imported.colors).toMatchObject({
    Control: '#000000',
    'Treatment A': '#000000',
    'Treatment B': '#000000'
  });
  expect(imported.tickIntervals).toEqual({ x: 100, y: 0.5 });
  expect(imported.curves).toEqual([
    ['Control', '#000000'],
    ['Treatment A', '#000000'],
    ['Treatment B', '#000000']
  ]);
  expect(imported.numericLabels).toContain('50');
  expect(imported.numericLabels).not.toContain('0.5');
});

test('keeps Prism Survival series colors isolated across same-type tabs', async ({ page }) => {
  test.setTimeout(120_000);
  const fixtureName = 'survival-yaxis-tick-normal-20261026.prism';
  const redFixture = await createPrismSeriesColorVariant(fixtureName, 1, '#ff0000');
  const redTabId = await importControlledFixture(page, fixtureName, 'survival', redFixture);
  const blackFixturePath = path.join(
    __dirname,
    '..',
    '..',
    '__tests__',
    'fixtures',
    'prism-binary',
    'v10',
    'controlled',
    fixtureName
  );

  await page.locator('#addWorkspaceTab').click();
  await expect(page.locator('#graphSelectionGrid')).toBeVisible();
  await page.locator('#graphSelectionGrid .graph-card[data-graph-type="survival"] [data-welcome-action="new"]').click();
  const blackTabId = await page.evaluate(() => {
    const tabs = window.Main?.session?.workspaceState?.tabs || [];
    return tabs.filter(tab => tab.type === 'survival').at(-1)?.id || null;
  });
  await expect.poll(() => page.evaluate(id => window.Main?.session?.workspaceState?.activeTabId === id, blackTabId))
    .toBe(true);
  await page.locator(`[data-workspace-tab-id="${blackTabId}"] #survivalFile`).setInputFiles(blackFixturePath);
  await page.waitForFunction(id => {
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && session?.state?.labelColors?.Control === '#000000'
      && session?.state?.labelColors?.['Treatment A'] === '#000000'
      && session?.state?.labelColors?.['Treatment B'] === '#000000'
      && window.Components?.survival?.isIdleForSnapshot?.() === true;
  }, blackTabId, { timeout: 30_000 });

  const readTabColors = async tabId => page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    const curves = Array.from(root?.querySelectorAll('#survivalSvg path[data-survival-series-color-target="stroke"][data-group]') || [])
      .filter(path => !path.hasAttribute('data-survival-censor-mark'))
      .map(path => [path.getAttribute('data-group'), path.getAttribute('stroke')]);
    return { colors: session?.state?.labelColors || {}, curves };
  }, tabId);

  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${redTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id
    && window.Components?.survival?.isIdleForSnapshot?.() === true, redTabId, { timeout: 30_000 });
  const redColors = await readTabColors(redTabId);
  expect(redColors.colors).toMatchObject({ Control: '#000000', 'Treatment A': '#ff0000', 'Treatment B': '#000000' });
  expect(redColors.curves).toEqual([
    ['Control', '#000000'], ['Treatment A', '#ff0000'], ['Treatment B', '#000000']
  ]);

  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${blackTabId}"]`).click();
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id
    && window.Components?.survival?.isIdleForSnapshot?.() === true, blackTabId, { timeout: 30_000 });
  const blackColors = await readTabColors(blackTabId);
  expect(blackColors.colors).toMatchObject({ Control: '#000000', 'Treatment A': '#000000', 'Treatment B': '#000000' });
  expect(blackColors.curves).toEqual([
    ['Control', '#000000'], ['Treatment A', '#000000'], ['Treatment B', '#000000']
  ]);
});

test('applies visible Prism Survival labels, axis size, thickness, tick presets and font styles', async ({ page }) => {
  test.setTimeout(90_000);
  const tabId = await importControlledFixture(page, 'survival-yaxis-tick-normal-20261026.prism', 'survival');
  await page.waitForFunction(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    return window.Main?.session?.workspaceState?.activeTabId === id
      && !!root?.querySelector('#survivalSvg')
      && window.Components?.survival?.isIdleForSnapshot?.() === true;
  }, tabId, { timeout: 30_000 });
  const imported = await page.evaluate(id => {
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(id, 'survival') || null;
    const session = window.Components?.survival?.__testHooks?.getSession?.(id) || null;
    const svgBox = root?.querySelector('#survivalPlot')?.closest('.svgbox') || null;
    const svg = root?.querySelector('#survivalSvg') || null;
    const tickLength = axis => {
      const tick = Array.from(svg?.querySelectorAll('line[data-survival-axis-style-target="1"]') || [])
        .find(line => axis === 'y'
          ? Math.abs(Number(line.getAttribute('y2')) - Number(line.getAttribute('y1'))) < 0.01
          : Math.abs(Number(line.getAttribute('x2')) - Number(line.getAttribute('x1'))) < 0.01);
      return tick ? Math.hypot(Number(tick.getAttribute('x2')) - Number(tick.getAttribute('x1')),
        Number(tick.getAttribute('y2')) - Number(tick.getAttribute('y1'))) : null;
    };
    return {
      title: session?.state?.titleText,
      controls: session?.state?.controls,
      rendered: {
        title: svg?.querySelector('[data-font-role="graphTitle"]')?.textContent || '',
        xLabel: svg?.querySelector('[data-font-role="xTitle"]')?.textContent || '',
        yLabel: svg?.querySelector('[data-font-role="yTitle"]')?.textContent || ''
      },
      axis: session?.state?.axisSettings,
      width: Number(svgBox?.dataset?.cartesianAxisLengthX),
      height: Number(svgBox?.dataset?.cartesianAxisLengthY),
      labelColors: session?.state?.labelColors || {},
      curves: Array.from(root?.querySelectorAll('#survivalSvg path[data-survival-series-color-target="stroke"][data-group]') || [])
        .filter(path => !path.hasAttribute('data-survival-censor-mark'))
        .map(path => ({ group: path.getAttribute('data-group'), color: path.getAttribute('stroke'), width: Number(path.getAttribute('stroke-width')) })),
      fonts: window.Shared?.fontControls?.exportScopeStyles?.('survival', { tabId: id }) || {},
      xTick: tickLength('x'),
      yTick: tickLength('y')
    };
  }, tabId);
  expect(imported.title).toBe('Survival proportions: Survival of Three groups');
  expect(imported.controls.xLabel).toBe('Days');
  expect(imported.controls.yLabel).toBe('Probability of Survival');
  expect(imported.rendered).toEqual({ title: 'Survival proportions: Survival of Three groups',
    xLabel: 'Days', yLabel: 'Probability of Survival' });
  expect(imported.width).toBeCloseTo(288, 0);
  expect(imported.height).toBeCloseTo(192, 0);
  expect(imported.axis.strokeWidth).toBeCloseTo(prismThicknessToCssPixels(2), 3);
  expect(imported.axis.x.tickInterval).toBe(100);
  expect(imported.axis.y.tickInterval).toBe(0.5);
  expect(imported.xTick).toBeCloseTo(6, 1);
  expect(imported.axis.y.majorTickLength).toBe(8);
  expect(imported.curves.map(curve => curve.group)).toEqual(['Control', 'Treatment A', 'Treatment B']);
  expect(imported.curves.map(curve => curve.color)).toEqual(['#000000', '#000000', '#000000']);
  expect(imported.curves.map(curve => curve.width)).toEqual(Array(3).fill(expect.closeTo(prismThicknessToCssPixels(2), 3)));
  expect(imported.labelColors).toMatchObject({ Control: '#000000', 'Treatment A': '#000000', 'Treatment B': '#000000' });
  expect(imported.fonts).toMatchObject({
    graphTitle: { fontSize: '14pt', fontWeight: '700' },
    xTitle: { fontSize: '12pt', fontWeight: '700' },
    yTitle: { fontSize: '12pt', fontWeight: '700' },
    xTick: { fontSize: '11pt', fontWeight: '700' },
    yTick: { fontSize: '11pt', fontWeight: '700' }
  });
});
for(const extension of ['prism', 'pzfx']){
  test(`preserves PNAS ${extension} graph semantics, owner isolation and archive reopen`, async ({ page }) => {
    test.setTimeout(150_000);
    const [targetTitle, neighborTitle, bulkTitle, fourthTitle] = extension === 'prism'
      ? ['EZH2 versus MKI67', 'EZH2/EZH1 ratio versus MKI67', 'EZH2/EZH1 ratio versus MKI67 bulk', 'EZH1 versus MKI67']
      : ['EZH2 expression versus proliferation rate', 'EZH2/EZH1 ratio vs. proliferation',
        'EZH2/EZH1 ratio versus proliferation rate', 'EZH1 expression versus proliferation rate'];
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    page.on('dialog', dialog => dialog.accept());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('#welcomeGraphFileInput').setInputFiles(path.join(__dirname, '..', '..', '__tests__', 'fixtures',
      'prism-binary', 'v10', 'paired', `figure-PNAS.${extension}`));
    await expect.poll(() => page.evaluate(() => (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome).map(tab => tab.type)), { timeout: 80_000 }).toEqual(Array(4).fill('scatter'));
    await expect.poll(() => page.evaluate(() => (window.Main?.session?.workspaceState?.tabs || [])
      .filter(tab => !tab.isWelcome).map(tab => tab.title)), { timeout: 30_000 })
      .toEqual(expect.arrayContaining([targetTitle, neighborTitle, bulkTitle, fourthTitle]));
    const tabs = await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome)
      .map(tab => ({ id: tab.id, title: tab.title })));
    const target = tabs.find(tab => tab.title === targetTitle);
    const other = tabs.find(tab => tab.title === neighborTitle);
    const bulk = tabs.find(tab => tab.title === bulkTitle);
    expect(target).toBeTruthy();
    const capture = async id => {
      await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"]`).click();
      await waitForComponentOwnerReady(page, 'scatter', { tabId: id, requireMountedRoot: true, requireIdle: true });
      await page.waitForFunction(tabId => {
        const root = window.Shared.workspaceTabs.getMountedRoot(tabId, 'scatter');
        return root?.querySelector('[data-font-role="yTitle"]')?.textContent?.includes('expression')
          || root?.querySelector('[data-font-role="yTitle"]')?.textContent?.includes('ratio');
      }, id, { timeout: 20_000 });
      return page.evaluate(tabId => {
        const component = window.Components.scatter;
        const root = window.Shared.workspaceTabs.getMountedRoot(tabId, 'scatter');
        const session = component.__testHooks.getSession(tabId);
        const svgBox = root.querySelector('#scatterPlot')?.closest('.svgbox');
        const svg = root.querySelector('#scatterPlot svg');
        const title = role => svg?.querySelector(`[data-font-role="${role}"]`)?.textContent || '';
        const formatted = role => {
          const node = svg?.querySelector(`[data-font-role="${role}"]`);
          if(!node){ return []; }
          const spans = Array.from(node.querySelectorAll('tspan')).filter(span => !span.querySelector('tspan'));
          return (spans.length ? spans : [node]).map(span => ({ text: span.textContent,
            style: getComputedStyle(span).fontStyle, weight: getComputedStyle(span).fontWeight }));
        };
        const data = component.getPayload().data;
        const columns = Math.max(...data.map(row => row.length));
        const labelsByKey = new Map([...svg.querySelectorAll('[data-scatter-point-interaction]')]
          .map(node => node.__scatterPointData)
          .filter(point => point?.plotObjectId != null)
          .map(point => [window.Shared.datasetPresentation.keyFor(point), point.label]));
        const displayKey = key => labelsByKey.get(key) || key;
        return {
          title: title('graphTitle'), xTitle: title('xTitle'), yTitle: title('yTitle'),
          dimensions: [Number(svgBox?.dataset.cartesianAxisLengthX), Number(svgBox?.dataset.cartesianAxisLengthY)],
          styles: Object.fromEntries(Object.entries(session.state.styles.labelStyles)
            .map(([key, style]) => [displayKey(key), style])),
          globalFill: session.state.styles.fill,
          formatted: { title: formatted('graphTitle'), x: formatted('xTitle'), y: formatted('yTitle') },
          // Empty grid rows can be sparse before hydration and rectangular after it.
          data: data.map(row => Array.from({ length: columns }, (_, column) => row[column] ?? '')),
          xTicks: Array.from(svg?.querySelectorAll('[data-font-role="xTick"]') || []).map(node => node.textContent),
          yTicks: Array.from(svg?.querySelectorAll('[data-font-role="yTick"]') || []).map(node => node.textContent),
          pointColors: Array.from(new Set(Array.from(svg?.querySelectorAll('[data-plot-point="1"]') || [])
            .map(node => node.getAttribute('fill')))).sort(),
          legend: Array.from(svg?.querySelectorAll('[data-legend-key][data-legend-swatch="1"]') || [])
            .map(node => ({ key: displayKey(node.dataset.legendKey), tag: node.tagName.toLowerCase(), d: node.getAttribute('d') })),
          legendLabels: Array.from(svg?.querySelectorAll('text[data-legend-key]') || [])
            .map(node => ({ key: displayKey(node.dataset.legendKey), text: node.getAttribute('aria-label') || node.textContent }))
        };
      }, id);
    };
    const initial = await capture(target.id);
    expect(initial.title).toBe('EZH2 expression versus proliferation rate');
    expect(initial.xTitle).toBe('log2 MKI67 expression');
    expect(initial.yTitle).toBe('log2 EZH2 expression');
    expect(initial.formatted.title.filter(span => span.style === 'italic').map(span => span.text.trim()).filter(Boolean))
      .toEqual(['EZH2', 'versus']);
    expect(initial.formatted.y.filter(span => span.style === 'italic').map(span => span.text.trim()).filter(Boolean)).toEqual(['EZH2']);
    expect(initial.formatted.title.every(span => span.weight === '700')).toBe(true);
    // The shared frame solver consumes source targets within 0.75 CSS pixels.
    expect(Math.abs(initial.dimensions[0] - 268.32)).toBeLessThanOrEqual(0.75);
    expect(Math.abs(initial.dimensions[1] - 268.48)).toBeLessThanOrEqual(0.75);
    const tickValues = values => values.map(value => Number(value.replace(/\u2212/g, '-')));
    expect(tickValues(initial.xTicks)).toEqual([-10, -5, 0, 5, 10]);
    expect(tickValues(initial.yTicks)).toEqual([-6, -4, -2, 0, 2, 4, 6]);
    expect(initial.styles.Lymphoma).toMatchObject({ fill: '#ff00ff', shape: 'circle' });
    expect(initial.styles.MDS).toMatchObject({ fill: '#ff8000', shape: 'triangle-down' });
    expect(initial.pointColors).toEqual(expect.arrayContaining(['#ff00ff', '#0000ff', '#00c000', '#ff8000']));
    const legend = initial.legend.find(item => item.key === 'MDS');
    expect(legend?.tag).toBe('path');
    const coordinates = legend.d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    expect(coordinates[1]).toBeGreaterThan(coordinates[3]);
    const neighbor = await capture(other.id);
    expect(neighbor.styles.Lymphoma.fill).toBe('#ff0000');
    expect(neighbor.yTitle).toBe('log2 EZH2/EZH1 ratio');
    if(extension === 'pzfx'){
      expect(neighbor.legendLabels).toEqual(expect.arrayContaining([
        { key: 'Lymphoma', text: 'Lymphoma > EZH2 LOF' },
        { key: 'PNF', text: 'Plexiform neurofibromas > EZH1 /2 redundancy' },
        { key: 'ATA', text: 'Autonomous adenomas > EZH1 GOF' },
        { key: 'MDS', text: 'Myelodysplastic syndromes > EZH2 LOF' }
      ]));
    }
    const bulkInitial = await capture(bulk.id);
    expect(bulkInitial.globalFill).toBe('#ff00ff');
    expect(bulkInitial.pointColors).toEqual(['#ff00ff']);
    expect(bulkInitial.formatted.x).toEqual([{ text: 'MKI67', style: 'italic', weight: '400' }]);
    expect(bulkInitial.formatted.title.filter(span => span.style === 'italic').map(span => span.text.trim())).toEqual(['versus']);
    const artifact = path.join(__dirname, '..', '..', 'artifacts', 'prism-pnas-diagnosis', `browser-${extension}`);
    fs.mkdirSync(artifact, { recursive: true });
    await page.screenshot({ path: path.join(artifact, 'graphitix-bulk.png'), fullPage: true });
    expect(await capture(target.id)).toEqual(initial);
    await page.screenshot({ path: path.join(artifact, 'graphitix.png'), fullPage: true });
    fs.writeFileSync(path.join(artifact, 'state.json'), JSON.stringify(initial, null, 2));
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'scatter' });
    const reopenedId = await page.evaluate(title => window.Main.session.workspaceState.tabs
      .find(tab => tab.title === title).id, targetTitle);
    expect(await capture(reopenedId)).toEqual(initial);
    const reopenedBulk = await page.evaluate(title => window.Main.session.workspaceState.tabs
      .find(tab => tab.title === title).id, bulkTitle);
    expect(await capture(reopenedBulk)).toEqual(bulkInitial);
    expect(errors).toEqual([]);
  });
}
test('persists delayed single-series Prism color and italic titles in the inactive owner', async ({ page }) => {
  test.setTimeout(90_000);
  const source = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/paired/figure-PNAS.prism');
  const zip = await JSZip.loadAsync(fs.readFileSync(source));
  const document = JSON.parse(await zip.file('document.json').async('string'));
  const tableId = (await Promise.all(document.sheets.data.map(async id => ({ id,
    title: JSON.parse(await zip.file(`data/sheets/${id}/sheet.json`).async('string')).title }))))
    .find(table => table.title.endsWith('MKI67 bulk')).id;
  document.sheets.data = [tableId];
  document.sheets.graphs = ['1902D884-7D60-435F-9E6A-C9F29ABC7AF7'];
  zip.file('document.json', JSON.stringify(document));
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  for(let index = 0; index < 2; index++){
    if(index){ await page.locator('#addWorkspaceTab').click(); }
    await page.locator('#graphSelectionGrid .graph-card[data-graph-type="scatter"] [data-welcome-action="new"]').click();
  }
  const ids = await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome).map(tab => tab.id));
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${ids[0]}"]`).click();
  await waitForComponentOwnerReady(page, 'scatter', { tabId: ids[0], requireMountedRoot: true, requireIdle: true });
  await page.evaluate(() => {
    const importer = window.Shared.tableImport, original = importer.openFile;
    window.__singleSeriesImport = { started: false, release: null };
    const wait = new Promise(resolve => { window.__singleSeriesImport.release = resolve; });
    importer.openFile = (...args) => { window.__singleSeriesImport.started = true; return wait.then(() => original(...args)); };
  });
  await page.locator(`[data-workspace-tab-id="${ids[0]}"] #scatterFile`).setInputFiles({ name: 'bulk-only.prism', mimeType: 'application/octet-stream', buffer });
  await page.waitForFunction(() => window.__singleSeriesImport.started);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${ids[1]}"]`).click();
  await waitForComponentOwnerReady(page, 'scatter', { tabId: ids[1], requireMountedRoot: true, requireIdle: true });
  const before = await page.evaluate(() => window.Components.scatter.getPayload().config.fill);
  await page.evaluate(() => window.__singleSeriesImport.release());
  await expect.poll(() => page.evaluate(id => window.Components.scatter.__testHooks.getSession(id).state.styles.fill, ids[0])).toBe('#ff00ff');
  expect(await page.evaluate(() => window.Components.scatter.getPayload().config.fill)).toBe(before);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${ids[0]}"]`).click();
  await waitForComponentOwnerReady(page, 'scatter', { tabId: ids[0], requireMountedRoot: true, requireIdle: true });
  const restored = await page.evaluate(id => {
    const root = window.Shared.workspaceTabs.getMountedRoot(id, 'scatter');
    const x = root.querySelector('[data-font-role="xTitle"]');
    return { config: window.Components.scatter.getPayload().config,
      colors: Array.from(new Set(Array.from(root.querySelectorAll('[data-plot-point="1"]')).map(node => node.getAttribute('fill')))),
      x: { text: x.textContent, style: getComputedStyle(x).fontStyle } };
  }, ids[0]);
  expect(restored.colors).toEqual(['#ff00ff']);
  expect(restored.config.fill).toBe('#ff00ff');
  expect(restored.x).toEqual({ text: 'MKI67', style: 'italic' });
});


for (const type of ['line', 'scatter']) {
  test(type + ' prepared axis endpoint gesture and publication refusal', async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    const id = await importControlledFixture(page, type + '-graph.prism', type);
    const ready = () => waitForComponentOwnerReady(page, type, {
      tabId: id, requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    await ready();
    await activateToolbarSection(page, type, 'Format');
    const input = page.locator('#' + type + 'Page:not([hidden])')
      .getByLabel('Y axis minimum', { exact: true });
    const read = () => page.evaluate(({ id, type }) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
      const owner = Components[type].__testHooks.getSession(id);
      const config = tab.payload.config;
      return {
        limit: type === 'line' ? owner.state.controls.yMin : String(owner.state.axisSettings.y.manualMin ?? ''),
        savedLimit: config.yMin,
        hint: owner.state.axisSettings.y.autoRangeHint,
        savedHint: config.axis.autoRangeHintY,
        data: tab.payload.data,
        revision: tab.userRevision,
        history: Shared.undoManager.getTabHistoryInfo(id)
      };
    }, { id, type });
    const initial = await read();
    await input.fill('');
    await input.pressSequentially('250');
    expect(await read()).toEqual(initial);
    await input.press('Tab');
    await ready();
    const edited = await read();
    expect(edited.limit).toBe('250');
    expect(edited.savedLimit).toBe('250');
    expect(edited.hint).toEqual({ ...initial.hint, min: null });
    expect(edited.savedHint).toEqual(edited.hint);
    expect(edited.history.stackLength).toBe(initial.history.stackLength + 1);
    expect(edited.revision).toBe(initial.revision + 1);
    await input.fill('250.0');
    await input.press('Tab');
    expect(await read()).toEqual(edited);
    await expect(input).toHaveValue('250');

    const wheel = () => input.evaluate(node => {
      for (let i = 0; i < 3; i++){
        node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
      }
      return node.value;
    });
    const draft = await wheel();
    expect(Number(draft)).toBeGreaterThan(250);
    await page.waitForFunction(type => {
      const node = document.querySelector('#' + type + 'YMin');
      return Shared.workspaceToolbar.getNumericWheelPhase(node) === null;
    }, type);
    await ready();
    const wheeled = await read();
    expect(wheeled.limit).toBe(draft);
    expect(wheeled.history.stackLength).toBe(edited.history.stackLength + 1);
    expect(wheeled.revision).toBe(edited.revision + 1);

    // Cancel within the same event turn, before the idle deadline.
    const cancelled = await input.evaluate(node => {
      node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
      const draft = node.value;
      Shared.workspaceToolbar.flushNumericWheelGesture({ commit: false, reason: 'test-cancel' });
      return draft;
    });
    expect(cancelled).not.toBe(wheeled.limit);
    expect(await read()).toEqual(wheeled);
    await expect(input).toHaveValue(wheeled.limit);
    await input.fill('280');
    await input.press('Escape');
    await input.press('Tab');
    await expect(input).toHaveValue(wheeled.limit);
    expect(await read()).toEqual(wheeled);
    await input.evaluate(node => {
      node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
      node.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    });
    await expect(input).toHaveValue(wheeled.limit);
    expect(await read()).toEqual(wheeled);

    const setRefusal = reject => page.evaluate(({ type, reject }) => {
      const session = Main.session;
      if(reject){
        const commit = session.commitTabPayload;
        window.__axisEndpointOriginalCommit = commit;
        session.commitTabPayload = function(tab, payload, meta){
          if(meta?.reason === type + '-axis-limit-change') return false;
          return commit.call(this, tab, payload, meta);
        };
      }else{
        session.commitTabPayload = window.__axisEndpointOriginalCommit;
        delete window.__axisEndpointOriginalCommit;
      }
    }, { type, reject });
    await setRefusal(true);
    try{
      await input.fill('270');
      await input.press('Tab');
      expect(await read()).toEqual(wheeled);
      await expect(input).toHaveValue(wheeled.limit);
      expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(false);
      expect(await read()).toEqual(wheeled);
    }finally{
      await setRefusal(false);
    }
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    const undone = await read();
    expect(undone.limit).toBe(edited.limit);
    expect(undone.hint).toEqual(edited.hint);
    expect(undone.data).toEqual(initial.data);
    await setRefusal(true);
    try{
      expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(false);
      expect(await read()).toEqual(undone);
    }finally{
      await setRefusal(false);
    }
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    await expect(input).toHaveValue(wheeled.limit);
    expect((await read()).data).toEqual(initial.data);
  });

  test(type + ' prepared axis endpoint logarithmic replay and ordinary peer isolation', async ({ page }, testInfo) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    const id = await importControlledFixture(page, type + '-graph.prism', type);
    const ready = tabId => waitForComponentOwnerReady(page, type, {
      expectedTabId: tabId, requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    await ready(id);
    await activateToolbarSection(page, type, 'Format');
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const input = root.getByLabel('Y axis minimum', { exact: true });
    const log = root.locator('#' + type + 'LogY');
    const logBase = root.locator('#' + type + 'LogBaseY');
    const warning = root.getByRole('alert').filter({ hasText: 'Cannot enable log scale on the Y axis' });
    const read = tabId => page.evaluate(({ tabId, type }) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === tabId);
      const owner = Components[type].__testHooks.getSession(tabId);
      const c = tab.payload.config;
      return {
        data: tab.payload.data,
        saved: { min: c.yMin, max: c.yMax, log: c.logY, base: c.logBaseY,
          origin: c.originMode, zero: c.includeZeroY, axis: c.axis },
        runtime: { axis: owner.state.axisSettings.y,
          min: type === 'line' ? owner.state.controls.yMin : String(owner.state.axisSettings.y.manualMin ?? ''),
          log: type === 'line' ? owner.state.controls.logY : owner.state.axisSettings.y.logEnabled,
          zero: type === 'line' ? owner.state.controls.includeZeroY : owner.state.axisSettings.origin.includeZeroY }
      };
    }, { tabId, type });
    await log.check();
    const dialog = page.getByRole('dialog', { name: 'Logarithmic scale' });
    if(await dialog.isVisible()){
      await dialog.locator('input[value="hide"]').check();
      await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    }
    await expect(log).toBeChecked();
    await logBase.selectOption('2');
    await ready(id);
    await expect.poll(async () => (await read(id)).saved.log).toBe(true);
    await expect.poll(async () => (await read(id)).saved.base).toBe(2);
    const original = await read(id);
    expect(original.saved.base).toBe(2);
    await input.fill('250');
    await input.press('Tab');
    await ready(id);
    const positive = await read(id);
    expect(positive.saved.log).toBe(true);
    expect(positive.runtime.log).toBe(true);
    await input.fill('0');
    await input.press('Tab');
    await ready(id);
    const edited = await read(id);
    expect(edited.saved.min).toBe('0');
    expect(edited.runtime.min).toBe('0');
    expect(edited.saved.log).toBe(false);
    expect(edited.runtime.log).toBe(false);
    expect(edited.saved.base).toBe(2);
    expect(edited.runtime.axis.autoRangeHint).toEqual(positive.runtime.axis.autoRangeHint);
    await expect(log).not.toBeChecked();
    await expect(warning).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('log-transition-desktop.png') });
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready(id);
    expect(await read(id)).toEqual(positive);
    await expect(log).toBeChecked();
    await expect(warning).toBeHidden();
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready(id);
    expect(await read(id)).toEqual(original);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready(id);
    expect(await read(id)).toEqual(positive);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready(id);
    expect(await read(id)).toEqual(edited);

    await openComponentFromWelcome(page, { type, pageId: type + 'Page' }, { first: false });
    const peerId = await page.evaluate(() => Main.session.getActiveTab().id);
    expect(peerId).not.toBe(id);
    await ready(peerId);
    await activateToolbarSection(page, type, 'Format');
    // A freshly created empty owner can legitimately have no payload until
    // its first accepted edit. Assert the displayed default independently.
    const peerBefore = await page.evaluate(({ peerId, type }) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === peerId);
      const state = Components[type].__testHooks.getSession(peerId).state;
      return { payload: tab.payload, limit: type === 'line' ? state.controls.yMin : String(state.axisSettings.y.manualMin ?? '') };
    }, { peerId, type });
    expect(peerBefore.limit).toBe('');
    await expect(input).toHaveValue(peerBefore.limit);
    await input.fill('12');
    await input.press('Tab');
    await ready(peerId);
    const peerEdited = await read(peerId);
    expect(peerEdited.saved.min).toBe('12');
    expect(await read(id)).toEqual(edited);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    expect(await read(id)).toEqual(positive);
    expect(await read(peerId)).toEqual(peerEdited);
    await expect(input).toHaveValue('12');
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    expect(await read(peerId)).toEqual(peerEdited);
    await activateTab(page, id, type, { requireMountedRoot: true });
    await ready(id);
    expect(await read(id)).toEqual(edited);
    await expect(input).toHaveValue('0');
    await page.setViewportSize({ width: 1200, height: 850 });
    await input.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('log-transition-narrow.png') });
    const titles = await page.evaluate(({ id, peerId }) => [id, peerId].map(ownerId =>
      Main.session.workspaceState.tabs.find(tab => tab.id === ownerId).title), { id, peerId });
    expect(titles[0]).not.toBe(titles[1]);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    const reopenedIds = await page.evaluate(({ titles, type }) => titles.map(title =>
      Main.session.workspaceState.tabs.find(tab => tab.type === type && tab.title === title)?.id), { titles, type });
    expect(reopenedIds.every(Boolean)).toBe(true);
    expect(reopenedIds[0]).not.toBe(reopenedIds[1]);
    await activateTab(page, reopenedIds[0], type, { requireMountedRoot: true });
    await ready(reopenedIds[0]);
    expect(await read(reopenedIds[0])).toEqual(edited);
    await activateTab(page, reopenedIds[1], type, { requireMountedRoot: true });
    await ready(reopenedIds[1]);
    expect(await read(reopenedIds[1])).toEqual(peerEdited);
    await expect(input).toHaveValue('12');
  });

  for (const endpoint of ['min', 'max']) {
    test(type + ' ordinary independent axis endpoint ' + endpoint + ' preserves the opposite saved hint', async ({ page }) => {
      test.setTimeout(120000);
      const id = await importControlledFixture(page, type + '-graph.prism', type);
      const ready = () => waitForComponentOwnerReady(page, type, {
        requireMountedRoot: true, requirePublished: true, requireIdle: true
      });
      const read = () => page.evaluate(({ type, endpoint }) => {
        const tab = Main.session.getActiveTab();
        const owner = Components[type].__testHooks.getSession(tab.id);
        const root = Shared.workspaceTabs.getMountedRoot(tab.id, type);
        const get = key => root.querySelector('#' + type + 'Y' + key).value;
        return {
          controls: { min: get('Min'), max: get('Max') },
          hint: owner.state.axisSettings.y.autoRangeHint,
          savedHint: tab.payload.config.axis.autoRangeHintY,
          ticks: Array.from(root.querySelectorAll('#' + type + 'Svg [data-font-role="yTick"]'), node => node.textContent.trim())
        };
      }, { type, endpoint });
      await ready();
      const original = { min: 200, max: 400, tickInterval: 50, tickStart: 200 };
      await expect.poll(async () => (await read()).hint).toEqual(original);
      const initial = await read();
      expect(initial.controls).toEqual({ min: '', max: '' });
      expect(initial.ticks).toEqual(['200', '250', '300', '350', '400']);
      expect(id).toBeTruthy();
      await activateToolbarSection(page, type, 'Format');
      const root = page.locator('#' + type + 'Page:not([hidden])');
      const input = root.getByLabel(endpoint === 'min' ? 'Y axis minimum' : 'Y axis maximum', { exact: true });
      const entered = endpoint === 'min' ? '250' : '350';
      await input.fill(entered);
      await input.press('Tab');
      await ready();
      const expected = { ...original, [endpoint]: null };
      const edited = await read();
      expect(edited.hint).toEqual(expected);
      expect(edited.savedHint).toEqual(expected);
      expect(edited.controls).toEqual({ ...initial.controls, [endpoint]: entered });
      expect(edited.ticks).toEqual(endpoint === 'min' ? ['250', '300', '350', '400'] : ['200', '250', '300', '350']);
      // Exact replay is a separate gate; retain failure rather than
      // substituting a freshly imported range after undo.
      expect.soft(await page.evaluate(() => Shared.undoManager.undo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
      await ready();
      expect.soft(await read()).toEqual(initial);
      expect.soft(await page.evaluate(() => Shared.undoManager.redo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
      await ready();
      expect.soft(await read()).toEqual(edited);
      await input.fill('');
      await input.press('Tab');
      await ready();
      const cleared = await read();
      expect(cleared.controls).toEqual(initial.controls);
      expect(cleared.hint).toEqual(expected);
      expect(cleared.savedHint).toEqual(expected);
      const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
      await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
      await ready();
      expect(await read()).toEqual(cleared);
    });
  }
}


// Ordinary major spacing uses the same prepared owner transaction as limits.
for (const type of ['line', 'scatter', 'box', 'survival', 'hist', 'pie', 'pca', 'roc']) {
  test(type + ' prepared major tick interval gesture and archive isolation', async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = { type, pageId: type + 'Page' };
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    const activeId = () => page.evaluate(() => Main.session.getActiveTab().id);
    const id = await activeId();
    const ready = ownerId => waitForComponentOwnerReady(page, type, {
      expectedTabId: ownerId, requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    const input = page.locator('#' + component.pageId + ':not([hidden]) .axis-controls-panel__field--tick-interval input');
    const openAxis = async () => {
      if (!await input.isVisible()) {
        await page.locator('#' + component.pageId + ':not([hidden]) [data-axis-control="1"][data-axis-key="y"]').first().dispatchEvent('click');
      }
      await expect(input).toBeVisible();
      await expect(input).toBeEnabled();
    };
    const read = ownerId => page.evaluate(({ ownerId, type }) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === ownerId);
      const owner = Components[type].__testHooks.getSession(ownerId);
      const axes = type === 'box' ? owner.state.layout.axisSettings
        : type === 'pca' ? owner.state.state.axisSettings : owner.state.axisSettings;
      const config = tab.payload.config;
      return {
        interval: axes.y.tickInterval,
        hint: axes.y.autoRangeHint,
        saved: type === 'box' ? config.axis.tickInterval.y : config.axis.tickIntervalY,
        savedHint: type === 'box' ? config.axis.autoRangeHint.y : config.axis.autoRangeHintY,
        otherInterval: axes.x.tickInterval,
        otherHint: axes.x.autoRangeHint,
        data: tab.payload.data,
        limits: [config.xMin, config.xMax, config.yMin, config.yMax, config.timeMax]
      };
    }, { ownerId, type });
    const history = ownerId => page.evaluate(ownerId => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === ownerId);
      return { revision: tab.userRevision, history: Shared.undoManager.getTabHistoryInfo(ownerId) };
    }, ownerId);
    await ready(id);
    if(type === 'pie'){
      await page.locator('#pieChartType').selectOption('stacked');
      await ready(id);
    }
    await openAxis();
    const initial = await read(id);
    const initialHistory = await history(id);
    expect(initial.interval).toBeNull();
    const displayed = await input.inputValue();
    const cancelled = await input.evaluate(node => {
      node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
      const draft = node.value;
      Shared.workspaceToolbar.flushNumericWheelGesture({ commit: false, reason: 'test-cancel' });
      return draft;
    });
    expect(cancelled).not.toBe(displayed);
    expect(await read(id)).toEqual(initial);
    expect(await history(id)).toEqual(initialHistory);
    await expect(input).toHaveValue(displayed);

    const requested = ['survival', 'pca', 'roc'].includes(type) ? '0.2' : '12';
    await input.fill('');
    await input.pressSequentially(requested);
    expect(await read(id)).toEqual(initial);
    await input.press('Tab');
    await ready(id);
    const edited = await read(id);
    expect(edited).toEqual({ ...initial, interval: Number(requested), saved: Number(requested) });
    const editedHistory = await history(id);
    expect(editedHistory.revision).toBe(initialHistory.revision + 1);
    expect(editedHistory.history.stackLength).toBe(initialHistory.history.stackLength + 1);
    await openAxis();
    await expect(input).toHaveValue(requested);
    await input.fill(requested + (requested.includes('.') ? '0' : '.0'));
    await input.press('Tab');
    expect(await history(id)).toEqual(editedHistory);
    await input.fill('17');
    await input.press('Escape');
    await input.press('Tab');
    await expect(input).toHaveValue(requested);
    expect(await read(id)).toEqual(edited);
    expect(await history(id)).toEqual(editedHistory);

    await page.evaluate(type => {
      const session = Main.session;
      window.__tickOriginalCommit = session.commitTabPayload;
      session.commitTabPayload = function(tab, payload, meta){
        return meta?.reason === type + '-axis-tick-interval' ? false : window.__tickOriginalCommit.call(this, tab, payload, meta);
      };
    }, type);
    try {
      await input.fill('19');
      await input.press('Tab');
      expect(await read(id)).toEqual(edited);
      await expect(input).toHaveValue(requested);
      expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(false);
      expect(await history(id)).toEqual(editedHistory);
    } finally {
      await page.evaluate(() => {
        Main.session.commitTabPayload = window.__tickOriginalCommit;
        delete window.__tickOriginalCommit;
      });
    }

    const wheelDraft = await input.evaluate(node => {
      for (let i = 0; i < 3; i++){
        node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
      }
      return node.value;
    });
    await expect.poll(() => page.evaluate(() => {
      const node = document.querySelector('.axis-controls-panel[data-open="1"] .axis-controls-panel__field--tick-interval input');
      return Shared.workspaceToolbar.getNumericWheelPhase(node);
    })).toBeNull();
    await ready(id);
    const wheeled = await read(id);
    expect(wheeled).toEqual({ ...edited, interval: Number(wheelDraft), saved: Number(wheelDraft) });
    const wheelHistory = await history(id);
    expect(wheelHistory.revision).toBe(editedHistory.revision + 1);
    expect(wheelHistory.history.stackLength).toBe(editedHistory.history.stackLength + 1);
    await openAxis();
    await input.fill('');
    await input.press('Tab');
    await ready(id);
    expect(await read(id)).toEqual(initial);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready(id);
    expect(await read(id)).toEqual(wheeled);

    await openComponentFromWelcome(page, component, { first: false, loadExample: true });
    const peerId = await activeId();
    await ready(peerId);
    if(type === 'pie'){
      await page.locator('#pieChartType').selectOption('stacked');
      await ready(peerId);
    }
    await openAxis();
    const peerInterval = ['survival', 'pca', 'roc'].includes(type) ? '0.3' : '3';
    await input.fill(peerInterval);
    await input.press('Tab');
    await ready(peerId);
    const peer = await read(peerId);
    expect(peer.saved).toBe(Number(peerInterval));
    expect(await read(id)).toEqual(wheeled);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    expect(await read(id)).toEqual(edited);
    expect(await read(peerId)).toEqual(peer);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    expect(await read(id)).toEqual(wheeled);
    expect(await read(peerId)).toEqual(peer);
    await activateTab(page, id, type, { requireMountedRoot: true });
    await ready(id);
    await openAxis();
    await expect(input).toHaveValue(wheelDraft);

    const titles = await page.evaluate(ids => ids.map(ownerId =>
      Main.session.workspaceState.tabs.find(tab => tab.id === ownerId).title), [id, peerId]);
    expect(titles[0]).not.toBe(titles[1]);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    const ids = await page.evaluate(({ titles, type }) => titles.map(title =>
      Main.session.workspaceState.tabs.find(tab => tab.type === type && tab.title === title)?.id), { titles, type });
    expect(ids.every(Boolean)).toBe(true);
    for (const [ownerId, snapshot] of [[ids[0], wheeled], [ids[1], peer]]) {
      await activateTab(page, ownerId, type, { requireMountedRoot: true });
      await ready(ownerId);
      expect(await read(ownerId)).toEqual(snapshot);
      await openAxis();
      await expect(input).toHaveValue(String(snapshot.interval));
    }
  });
}


for (const scenario of [
  { type: 'line', file: 'line-graph.prism', axis: 'y', limit: '#lineYMin', bound: '250', step: 25, ticks: [250, 275, 300, 325, 350, 375, 400] },
  { type: 'scatter', file: 'scatter-graph.prism', axis: 'y', limit: '#scatterYMin', bound: '250', step: 25, ticks: [250, 275, 300, 325, 350, 375, 400] },
  { type: 'box', file: 'individual-baseline-boxplot.prism', axis: 'x', limit: '#boxYMax', bound: '12', step: 3, ticks: [0, 3, 6, 9, 12] },
  { type: 'survival', file: 'survival-baseline-20261026.prism', axis: 'x', limit: '#survivalTimeMax', bound: '500', step: 125, ticks: [0, 125, 250, 375, 500] }
]) {
  test(scenario.type + ' ordinary major tick spacing preserves imported independent bounds', async ({ page }) => {
    test.setTimeout(120000);
    const { type, file, axis, limit, bound, step, ticks } = scenario;
    await page.setViewportSize({ width: 1600, height: 1000 });
    const id = await importControlledFixture(page, file, type);
    const ready = () => waitForComponentOwnerReady(page, type, {
      requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const intervalInput = root.locator('.axis-controls-panel__field--tick-interval input');
    const openAxis = async () => {
      if(!await intervalInput.isVisible()){
        await root.locator('[data-axis-control="1"][data-axis-key="' + axis + '"]').first().dispatchEvent('click');
      }
      await expect(intervalInput).toBeVisible();
      await expect(intervalInput).toBeEnabled();
    };
    const read = () => page.evaluate(({ type, axis }) => {
      const tab = Main.session.getActiveTab();
      const owner = Components[type].__testHooks.getSession(tab.id);
      const axes = type === 'box' ? owner.state.layout.axisSettings : owner.state.axisSettings;
      const config = tab.payload.config;
      const other = axis === 'y' ? 'x' : 'y';
      const root = Shared.workspaceTabs.getMountedRoot(tab.id, type);
      const selector = type === 'box' ? 'text[data-box-axis-tick="' + axis + '"]'
        : '#' + type + 'Svg [data-font-role="' + axis + 'Tick"]';
      return {
        interval: axes[axis].tickInterval,
        hint: axes[axis].autoRangeHint,
        saved: type === 'box' ? config.axis.tickInterval[axis] : config.axis['tickInterval' + axis.toUpperCase()],
        savedHint: type === 'box' ? config.axis.autoRangeHint[axis] : config.axis['autoRangeHint' + axis.toUpperCase()],
        other: axes[other],
        data: tab.payload.data,
        limits: [config.xMin, config.xMax, config.yMin, config.yMax, config.timeMax],
        ticks: Array.from(root.querySelectorAll(selector), node => Number(node.textContent.trim()))
      };
    }, { type, axis });
    await ready();
    if(type === 'box'){
      await root.locator('#boxFlipAxes').check();
      await ready();
    }
    await activateToolbarSection(page, type, 'Format');
    const limitInput = root.locator(limit);
    await limitInput.fill(bound);
    await limitInput.press('Tab');
    await ready();
    const initial = await read();
    expect(initial.hint).toBeTruthy();
    expect(initial.hint.tickInterval).toBeGreaterThan(0);
    expect(initial.savedHint).toEqual(initial.hint);
    await openAxis();
    await intervalInput.fill(String(step));
    await intervalInput.press('Tab');
    await ready();
    const edited = await read();
    const hint = { ...initial.hint, tickInterval: null };
    expect(edited).toEqual({ ...initial, interval: step, saved: step, hint, savedHint: hint, ticks });
    await openAxis();
    await intervalInput.fill('');
    await intervalInput.press('Tab');
    await ready();
    const cleared = await read();
    expect(cleared).toEqual({ ...edited, interval: null, saved: null, ticks: cleared.ticks });
    await openAxis();
    await expect(intervalInput).toHaveAttribute('data-uses-default', '1');
    expect(cleared.ticks.length).toBeGreaterThan(1);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await read()).toEqual(edited);
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await read()).toEqual(initial);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await read()).toEqual(edited);
    expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
    await ready();
    expect(await read()).toEqual(cleared);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await ready();
    expect(await read()).toEqual(cleared);
    await openAxis();
    await expect(intervalInput).toHaveAttribute('data-uses-default', '1');
  });
}


// Hydrate a saved automatic spacing observation into an otherwise ordinary
// Graphitix archive. No native file or private runtime-state injection is used.
for(const type of ['line', 'scatter', 'box', 'survival']){
  test(type + ' spacing-only observation in a fully manual frame survives ordinary archive history', async ({ page }, testInfo) => {
    test.setTimeout(150000);
    const component = { type, pageId: type + 'Page' };
    const axis = type === 'survival' ? 'x' : 'y';
    const maximum = type === 'line' ? 400 : type === 'survival' ? 300 : 100;
    const hint = { min: null, max: null, logBase: 0,
      tickInterval: type === 'line' ? 73 : type === 'survival' ? 70 : 23,
      tickStart: type === 'line' ? 15 : type === 'survival' ? 10 : 5 };
    const ticks = type === 'line' ? [15, 88, 161, 234, 307, 380]
      : type === 'survival' ? [10, 80, 150, 220, 290] : [5, 28, 51, 74, 97];
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, type, {
      requireMountedRoot: true, requireIdle: true, requirePublished: true
    });
    const root = page.locator('#' + component.pageId + ':not([hidden])');
    const input = root.locator('.axis-controls-panel__field--tick-interval input');
    const maxInput = root.locator('#' + type + (type === 'survival' ? 'TimeMax' : 'YMax'));
    const set = async (control, value) => {
      await control.fill(String(value));
      await control.press('Tab');
      await ready();
    };
    await ready();
    await activateToolbarSection(page, type, 'Format');
    if(type !== 'survival') await set(root.locator('#' + type + 'YMin'), 0);
    await set(maxInput, maximum);
    const ordinary = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    const saved = (await parseWorkspaceArchive(page, ordinary.base64)).session.tabs.find(tab => tab.type === type);
    const seed = await page.evaluate(async ({ saved, type, axis, hint }) => {
      const cfg = saved.payload.config.axis;
      if(type === 'box'){
        cfg.autoRangeHint[axis] = hint;
        cfg.tickInterval[axis] = null;
        cfg.tickStart[axis] = null;
      }else{
        const suffix = axis.toUpperCase();
        cfg['autoRangeHint' + suffix] = hint;
        cfg['tickInterval' + suffix] = null;
        cfg['tickStart' + suffix] = null;
        // Survival exposes an ordinary upper bound; the archive also stores
        // its existing independent lower-bound setting.
        if(type === 'survival') cfg.xMin = 0;
      }
      delete saved.archiveRenderCache;
      delete saved.previewMarkup;
      const blob = await Shared.graphArchive.buildArchiveBlob({
        scope: 'workspace', activeIndex: 0, useWorker: false, tabs: [saved]
      });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    }, { saved, type, axis, hint });
    await openWorkspaceArchiveBuffer(page, Buffer.from(seed), { componentType: type });
    await ready();
    const id = await page.evaluate(() => Main.session.getActiveTab().id);
    const read = ownerId => page.evaluate(({ ownerId, type, axis }) => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === ownerId);
      const owner = Components[type].__testHooks.getSession(ownerId);
      const axes = type === 'box' ? owner.state.layout.axisSettings : owner.state.axisSettings;
      const cfg = tab.payload.config;
      const suffix = axis.toUpperCase();
      return {
        hint: axes[axis].autoRangeHint,
        interval: axes[axis].tickInterval,
        savedHint: type === 'box' ? cfg.axis.autoRangeHint[axis] : cfg.axis['autoRangeHint' + suffix],
        savedInterval: type === 'box' ? cfg.axis.tickInterval[axis] : cfg.axis['tickInterval' + suffix],
        limits: type === 'survival' ? [cfg.axis.xMin, Number(cfg.timeMax)] : [Number(cfg.yMin), Number(cfg.yMax)],
        other: axes[axis === 'x' ? 'y' : 'x'],
        data: tab.payload.data
      };
    }, { ownerId, type, axis });
    const initial = await read(id);
    expect(initial).toMatchObject({ hint, savedHint: hint, interval: null, savedInterval: null, limits: [0, maximum] });
    expect(initial.data).toEqual(saved.payload.data);
    const labels = () => root.locator(type === 'box'
      ? 'text[data-box-axis-tick="' + axis + '"]'
      : '#' + type + 'Svg [data-font-role="' + axis + 'Tick"]').allTextContents()
      .then(values => values.map(Number).sort((a,b) => a - b));
    const axisTarget = root.locator('[data-axis-hit-target="1"][data-axis-key="' + axis + '"]').first();
    const open = async () => {
      if(!await input.isVisible()){
        await axisTarget.scrollIntoViewIfNeeded();
        await axisTarget.click();
      }
      await expect(input).toBeVisible();
      await expect(input).toBeEnabled();
    };
    await expect.poll(labels).toEqual(ticks);
    await open();
    await expect(input).toHaveValue(String(hint.tickInterval));
    await expect(input).toHaveAttribute('data-uses-default', '1');
    await page.screenshot({ path: testInfo.outputPath('spacing-desktop.png') });
    const revision = await page.evaluate(() => Main.session.getActiveTab().userRevision);
    await set(input, type === 'survival' ? 50 : 20);
    const edited = await read(id);
    expect(edited).toEqual({ ...initial, hint: null, savedHint: null,
      interval: type === 'survival' ? 50 : 20, savedInterval: type === 'survival' ? 50 : 20 });
    expect(await page.evaluate(() => Main.session.getActiveTab().userRevision)).toBe(revision + 1);
    const undo = () => page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id);
    const redo = () => page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id);
    expect(await undo()).toBe(true);
    await ready();
    expect(await read(id)).toEqual(initial);
    await expect.poll(labels).toEqual(ticks);
    await open();
    await set(input, '');
    const cleared = await read(id);
    expect(cleared).toEqual({ ...initial, hint: null, savedHint: null });
    expect(await undo()).toBe(true);
    await ready();
    expect(await read(id)).toEqual(initial);
    await page.keyboard.press('Escape');
    await activateToolbarSection(page, type, 'Format');
    await set(maxInput, maximum + 10);
    expect(await read(id)).toEqual({ ...initial, hint: null, savedHint: null, limits: [0, maximum + 10] });
    expect(await undo()).toBe(true);
    await ready();
    expect(await read(id)).toEqual(initial);
    await expect.poll(labels).toEqual(ticks);
    await openComponentFromWelcome(page, component, { first: false, loadExample: true });
    await ready();
    const peerId = await page.evaluate(() => Main.session.getActiveTab().id);
    const peer = await read(peerId);
    expect(peerId).not.toBe(id);
    expect(peer.hint).toBeNull();
    expect(await redo()).toBe(true);
    expect((await read(id)).hint).toBeNull();
    expect(await read(peerId)).toEqual(peer);
    expect(await undo()).toBe(true);
    expect(await read(id)).toEqual(initial);
    expect(await read(peerId)).toEqual(peer);
    await activateTab(page, id, type, { requireMountedRoot: true });
    await ready();
    await expect.poll(labels).toEqual(ticks);
    const titles = await page.evaluate(ids => ids.map(ownerId =>
      Main.session.workspaceState.tabs.find(tab => tab.id === ownerId).title), [id, peerId]);
    expect(titles[0]).not.toBe(titles[1]);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    const ids = await page.evaluate(({ titles, type }) => titles.map(title =>
      Main.session.workspaceState.tabs.find(tab => tab.type === type && tab.title === title)?.id), { titles, type });
    expect(ids.every(Boolean)).toBe(true);
    await activateTab(page, ids[1], type, { requireMountedRoot: true });
    await ready();
    expect(await read(ids[1])).toEqual(peer);
    await activateTab(page, ids[0], type, { requireMountedRoot: true });
    await ready();
    expect(await read(ids[0])).toEqual(initial);
    await expect.poll(labels).toEqual(ticks);
    await page.setViewportSize({ width: 390, height: 844 });
    await open();
    await expect(input).toHaveValue(String(hint.tickInterval));
    await expect(input).toHaveAttribute('data-uses-default', '1');
    await input.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('spacing-narrow.png') });
  });
}


for(const type of ['box', 'survival']){
  test(type + ' spacing-only observation follows the numeric axis role after reopen', async ({ page }) => {
    test.setTimeout(120000);
    const axis = type === 'box' ? 'x' : 'y';
    const hint = { min: null, max: null, logBase: 0,
      tickInterval: type === 'box' ? 23 : 0.23, tickStart: type === 'box' ? 5 : 0.05 };
    const ticks = type === 'box' ? [5, 28, 51, 74, 97] : [0.05, 0.28, 0.51, 0.74, 0.97];
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: type + 'Page' }, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, type, {
      requireMountedRoot: true, requireIdle: true, requirePublished: true
    });
    const root = page.locator('#' + type + 'Page:not([hidden])');
    await ready();
    const ordinary = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    const saved = (await parseWorkspaceArchive(page, ordinary.base64)).session.tabs.find(tab => tab.type === type);
    const seed = await page.evaluate(async ({ saved, type, hint }) => {
      const cfg = saved.payload.config;
      if(type === 'box'){
        cfg.yMin = '0';
        cfg.yMax = '100';
        cfg.axis.autoRangeHint.y = hint;
        cfg.axis.tickInterval.y = null;
        cfg.axis.tickStart.y = null;
      }else{
        Object.assign(cfg.axis, { yMin: 0, yMax: 1, autoRangeHintY: hint, tickIntervalY: null, tickStartY: null });
      }
      delete saved.archiveRenderCache;
      delete saved.previewMarkup;
      const blob = await Shared.graphArchive.buildArchiveBlob({ scope: 'workspace', activeIndex: 0, useWorker: false, tabs: [saved] });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    }, { saved, type, hint });
    await openWorkspaceArchiveBuffer(page, Buffer.from(seed), { componentType: type });
    await ready();
    if(type === 'box'){
      await activateToolbarSection(page, type, 'Format');
      await root.locator('#boxFlipAxes').check();
      await ready();
    }
    const labels = () => root.locator(type === 'box'
      ? 'text[data-box-axis-tick="x"]' : '#survivalSvg [data-font-role="yTick"]').allTextContents()
      .then(values => values.map(Number).sort((a,b) => a - b));
    const read = () => page.evaluate(({type, axis}) => {
      const tab = Main.session.getActiveTab();
      const owner = Components[type].__testHooks.getSession(tab.id);
      const axes = type === 'box' ? owner.state.layout.axisSettings : owner.state.axisSettings;
      const cfg = tab.payload.config;
      return { hint: axes[axis].autoRangeHint, step: axes[axis].tickInterval,
        otherHint: axes[axis === 'x' ? 'y' : 'x'].autoRangeHint,
        savedHint: type === 'box' ? cfg.axis.autoRangeHint.x : cfg.axis.autoRangeHintY,
        limits: type === 'box' ? [Number(cfg.yMin), Number(cfg.yMax)] : [cfg.axis.yMin, cfg.axis.yMax],
        data: tab.payload.data };
    }, {type,axis});
    const initial = await read();
    expect(initial).toMatchObject({ hint, savedHint: hint, step: null, otherHint: null,
      limits: [0, type === 'box' ? 100 : 1] });
    await expect.poll(labels).toEqual(ticks);
    await root.locator('[data-axis-hit-target="1"][data-axis-key="' + axis + '"]').first().click();
    const input = root.locator('.axis-controls-panel__field--tick-interval input');
    await expect(input).toHaveValue(String(hint.tickInterval));
    await expect(input).toHaveAttribute('data-uses-default', '1');
    const step = type === 'box' ? 27 : 0.3;
    await input.fill(String(step));
    await input.press('Tab');
    await ready();
    expect(await read()).toEqual({ ...initial, hint: null, savedHint: null, step });
    await expect.poll(labels).toEqual(type === 'box' ? [0, 27, 54, 81] : [0, 0.3, 0.6, 0.9]);
    expect(await page.evaluate(() => Shared.undoManager.undo({ tabId: Main.session.getActiveTab().id }))).toBe(true);
    await ready();
    expect(await read()).toEqual(initial);
    await expect.poll(labels).toEqual(ticks);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await ready();
    expect(await read()).toEqual(initial);
    await expect.poll(labels).toEqual(ticks);
    if(type === 'box'){
      await activateToolbarSection(page, type, 'Format');
      await root.locator('#boxFlipAxes').uncheck();
      await ready();
      await expect.poll(async () => (await root.locator('text[data-box-axis-tick="y"]').allTextContents()).map(Number).sort((a,b) => a - b)).toEqual(ticks);
      expect((await read()).otherHint).toEqual(hint);
    }
  });
}

for(const type of ['line','scatter']){
  test(type+' source history owns imported automatic range retirement',async({page})=>{
    test.setTimeout(150000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    const component={type,pageId:type+'Page'};
    await openComponentFromWelcome(page,component,{first:true,loadExample:true});
    const ready=()=>waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requireIdle:true,requirePublished:true});
    await ready();
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    const saved=(await parseWorkspaceArchive(page,archive.base64)).session.tabs.find(tab=>tab.type===type);
    const x={min:-10,max:1000,logBase:0,tickInterval:100,tickStart:0};
    const y={min:-10,max:1000,logBase:0,tickInterval:100,tickStart:0};
    const seed=await page.evaluate(async({saved,x,y})=>{
      Object.assign(saved.payload.config.axis,{autoRangeHintX:x,autoRangeHintY:y});
      delete saved.archiveRenderCache;delete saved.previewMarkup;
      const blob=await Shared.graphArchive.buildArchiveBlob({scope:'workspace',activeIndex:0,useWorker:false,tabs:[saved]});
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },{saved,x,y});
    await openWorkspaceArchiveBuffer(page,Buffer.from(seed),{componentType:type});await ready();
    const id=await page.evaluate(()=>Main.session.getActiveTab().id);
    const read=ownerId=>page.evaluate(({type,ownerId})=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.id===ownerId);
      const axis=tab.payload.config.axis,live=Components[type].__testHooks.getSession(ownerId).state.axisSettings;
      return {data:tab.payload.data,x:axis.autoRangeHintX,y:axis.autoRangeHintY,
        liveX:live.x.autoRangeHint,liveY:live.y.autoRangeHint};
    },{type,ownerId});
    const initial=await read(id);
    expect(initial).toMatchObject({x,y,liveX:x,liveY:y});
    const edit=async(column,value)=>{
      const cell=page.locator('#'+type+'Page:not([hidden]) #'+type+'Hot .ag-row[row-index="1"] .ag-cell[col-id="c'+column+'"]');
      await cell.dblclick();const input=cell.locator('input');await expect(input).toBeFocused();
      await input.fill(String(value));await input.press('Enter');
      await expect.poll(async()=> (await read(id)).data.some(row=>Number(row[column])===value)).toBe(true);
      await ready();
    };
    await edit(1,901);
    const afterY=await read(id);
    expect(afterY).toMatchObject({x,y:null,liveX:x,liveY:null});
    await edit(0,902);
    const afterX=await read(id);
    expect(afterX).toMatchObject({x:null,y:null,liveX:null,liveY:null});
    const undo=()=>page.evaluate(id=>Shared.undoManager.undo({tabId:id}),id);
    const redo=()=>page.evaluate(id=>Shared.undoManager.redo({tabId:id}),id);
    await openComponentFromWelcome(page,component,{first:false,loadExample:true});await ready();
    const peer=await page.evaluate(()=>Main.session.getActiveTab().id),peerBefore=await read(peer);
    expect(await undo()).toBe(true);expect(await read(id)).toEqual(afterY);
    expect(await undo()).toBe(true);expect(await read(id)).toEqual(initial);
    expect(await redo()).toBe(true);expect(await read(id)).toEqual(afterY);
    expect(await read(peer)).toEqual(peerBefore);
    await activateTab(page,id,type);await ready();expect(await read(id)).toEqual(afterY);
    const editedArchive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    const parsedEditedArchive=await parseWorkspaceArchive(page,editedArchive.base64);
    expect(parsedEditedArchive.session.tabs.filter(tab=>tab.type===type)).toHaveLength(2);
    await openWorkspaceArchiveBuffer(page,Buffer.from(editedArchive.base64,'base64'));
    await waitForDocumentOpenComplete(page);
    await ready();
    const restored=await page.evaluate(()=>Main.session.getActiveTab().id);
    expect(await read(restored)).toEqual(afterY);
  });
}

for(const type of ['line', 'scatter', 'box']){
  test(type + ' automatic spacing inside a manual frame ignores clipped data edits', async ({ page }) => {
    test.setTimeout(120000);
    const maximum = type === 'box' ? 100 : 400;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: type + 'Page' }, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, type, {
      requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    const root = page.locator('#' + type + 'Page:not([hidden])');
    await ready();
    await activateToolbarSection(page, type, 'Format');
    for(const [suffix, value] of [['YMin', 0], ['YMax', maximum]]){
      const input = root.locator('#' + type + suffix);
      await input.fill(String(value));
      await input.press('Tab');
      await ready();
    }
    const read = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const cfg = tab.payload.config;
      const svg = document.querySelector('#' + type + 'Page:not([hidden]) #' + type + 'Svg');
      return {
        bounds: [Number(cfg.yMin), Number(cfg.yMax)],
        interval: type === 'box' ? cfg.axis.tickInterval.y : cfg.axis.tickIntervalY,
        hint: type === 'box' ? cfg.axis.autoRangeHint.y : cfg.axis.autoRangeHintY,
        ticks: Array.from(svg.querySelectorAll(type === 'box'
          ? 'text[data-box-axis-tick="y"]' : '[data-font-role="yTick"]'), node => Number(node.textContent))
          .sort((a, b) => a - b),
        data: tab.payload.data
      };
    }, type);
    const before = await read();
    expect(before).toMatchObject({ bounds: [0, maximum], interval: null, hint: null });
    expect(before.ticks.length).toBeGreaterThan(2);
    const table = root.locator(type === 'box' ? '#hot' : '#' + type + 'Hot');
    const cell = table.locator('.ag-center-cols-container .ag-row[row-index="1"] .ag-cell[col-id="c' +
      (type === 'box' ? '1' : '2') + '"]');
    const original = Number((await cell.innerText()).trim());
    expect(Number.isFinite(original)).toBe(true);
    expect(original).toBeGreaterThanOrEqual(0);
    expect(original).toBeLessThanOrEqual(maximum);
    await cell.dblclick();
    const editor = cell.locator('input');
    await expect(editor).toBeFocused();
    await editor.fill('100000');
    await editor.press('Enter');
    await expect.poll(async () => (await read()).data.some(row => row.some(value => Number(value) === 100000)))
      .toBe(true);
    await ready();
    const after = await read();
    expect(after.data).not.toEqual(before.data);
    expect(after).toEqual({ ...before, data: after.data });
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await ready();
    expect(await read()).toEqual(after);
  });
}

for(const profile of [
  { type: 'line', axis: 'y', max: 403, step: 73 },
  { type: 'scatter', axis: 'y', max: 103, step: 23 },
  { type: 'box', axis: 'y', max: 103, step: 23 },
  { type: 'box', axis: 'x', max: 103, step: 23 },
  { type: 'survival', axis: 'x', max: 303, step: 73 }
]){
  test(profile.type + ' ' + profile.axis + ' explicit major spacing never expands a manual frame', async ({ page }) => {
    test.setTimeout(120000);
    const { type, axis, max, step } = profile;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: type + 'Page' }, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, type, {
      requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const set = async (control, value) => {
      await control.fill(String(value));
      await control.press('Tab');
      await ready();
    };
    await ready();
    await activateToolbarSection(page, type, 'Format');
    if(type !== 'survival') await set(root.locator('#' + type + 'YMin'), 0);
    await set(root.locator('#' + type + (type === 'survival' ? 'TimeMax' : 'YMax')), max);
    if(type === 'box' && axis === 'x'){
      await root.locator('#boxFlipAxes').check();
      await ready();
    }
    const readFrame = () => page.evaluate(({type, axis}) => {
      const root = document.querySelector('#' + type + 'Page:not([hidden])');
      // Only the published graph owns the visible scene. A replacement
      // can be staged between separate readiness and observation calls.
      const frames = root.querySelectorAll('#' + type + 'Svg');
      if(frames.length !== 1) throw Error('Expected exactly one published graph');
      const svg = frames[0];
      if(svg.dataset.graphFramePublication === 'staged' || svg.getAttribute('aria-hidden') === 'true'
        || getComputedStyle(svg).visibility !== 'visible'){
        throw Error('Expected the visible committed graph');
      }
      const labels = type === 'box' ? 'text[data-box-axis-tick="' + axis + '"]'
        : '[data-font-role="' + axis + 'Tick"]';
      const spine = svg.querySelector(type === 'box' ? 'line[data-box-primary-axis="' + axis + '"]'
        : 'line[data-axis-control="1"][data-axis-key="' + axis + '"]');
      const tickValues = Array.from(svg.querySelectorAll(labels), node => ({
        value: Number(node.textContent.trim()), position: Number(node.getAttribute(axis))
      })).filter(tick => Number.isFinite(tick.value) && Number.isFinite(tick.position))
        .sort((a,b) => a.value - b.value);
      if(!spine || tickValues.length < 2) throw Error('Missing numeric tick anchors or spine');
      const first = tickValues[0];
      const last = tickValues.at(-1);
      const slope = (last.value - first.value) / (last.position - first.position);
      const at = position => first.value + (position - first.position) * slope;
      const ends = [at(Number(spine.getAttribute(axis + '1'))), at(Number(spine.getAttribute(axis + '2')))];
      return { min: Math.min(...ends), max: Math.max(...ends), ticks: tickValues.map(t => t.value) };
    }, {type,axis});
    const target = root.locator('[data-axis-hit-target="1"][data-axis-key="' + axis + '"]').first();
    await target.click();
    const input = root.locator('.axis-controls-panel__field--tick-interval input');
    await expect(input).toBeVisible();
    await set(input, step);
    const frame = await readFrame();
    expect.soft(frame.max).toBeCloseTo(max, 1);
    if(type !== 'survival') expect.soft(frame.min).toBeCloseTo(0, 1);
    expect(frame.ticks.every(tick => tick <= max + 1e-9)).toBe(true);
    expect(frame.ticks.at(-1)).toBeLessThan(max);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: type });
    await ready();
    expect(await readFrame()).toEqual(frame);
  });
}

for(const profile of [
  { type: 'line', axis: 'y', max: 400, step: 73, origin: -25 },
  { type: 'scatter', axis: 'y', max: 100, step: 20, origin: -5 },
  { type: 'box', axis: 'y', max: 100, step: 20, origin: -5 },
  { type: 'box', axis: 'x', max: 100, step: 20, origin: -5 },
  { type: 'survival', axis: 'x', max: 400, step: 80, origin: -25 }
]){
  test(profile.type + ' ' + profile.axis + ' ordinary independent tick origin preserves bounds and history', async ({ page }, testInfo) => {
    test.setTimeout(120000);
    const {type,axis,max,step,origin} = profile;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({width:1600,height:1000});
    await page.goto('/index.html',{waitUntil:'domcontentloaded'});
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{first:true,loadExample:true});
    const ready = () => waitForComponentOwnerReady(page,type,{requireMountedRoot:true,requirePublished:true,requireIdle:true});
    const root = page.locator('#'+type+'Page:not([hidden])');
    const set = async (control,value) => {
      await control.fill(value === null ? '' : String(value));
      await control.press('Tab');
      await ready();
    };
    await ready();
    await activateToolbarSection(page,type,'Format');
    if(type !== 'survival') await set(root.locator('#'+type+'YMin'),0);
    await set(root.locator('#'+type+(type === 'survival' ? 'TimeMax' : 'YMax')),max);
    if(type === 'box' && axis === 'x'){
      await root.locator('#boxFlipAxes').check();
      await ready();
    }
    const target = root.locator('[data-axis-hit-target="1"][data-axis-key="'+axis+'"]').first();
    const openAxis = async () => {
      await target.click();
      await expect(root.locator('.axis-controls-panel__field--tick-origin input')).toBeVisible();
    };
    await openAxis();
    const intervalInput = root.locator('.axis-controls-panel__field--tick-interval input');
    const originInput = root.locator('.axis-controls-panel__field--tick-origin input');
    const read = () => page.evaluate(({type,axis}) => {
      const tab = Main.session.getActiveTab();
      const cfg = tab.payload.config;
      const owner = Components[type].__testHooks.getSession(tab.id);
      const setting = type === 'box' ? owner.state.layout.axisSettings[axis] : owner.state.axisSettings[axis];
      const suffix = axis.toUpperCase();
      const saved = type === 'box'
        ? {origin:cfg.axis.tickStart[axis],interval:cfg.axis.tickInterval[axis]}
        : {origin:cfg.axis['tickStart'+suffix],interval:cfg.axis['tickInterval'+suffix]};
      const svg = document.querySelector('#'+type+'Page:not([hidden]) #'+type+'Svg');
      const labels = type === 'box' ? 'text[data-box-axis-tick="'+axis+'"]' : '[data-font-role="'+axis+'Tick"]';
      const spine = svg.querySelector(type === 'box' ? 'line[data-box-primary-axis="'+axis+'"]'
        : 'line[data-axis-control="1"][data-axis-key="'+axis+'"]');
      const ticks = Array.from(svg.querySelectorAll(labels),node=>({
        value:Number(node.textContent.trim().replace(/\u2212/g,'-')),
        position:Number(node.getAttribute(axis))
      })).sort((a,b)=>a.value-b.value);
      if(!spine || ticks.length < 2) throw Error('Missing published numeric scale');
      const first=ticks[0],last=ticks.at(-1);
      const slope=(last.value-first.value)/(last.position-first.position);
      const ends=[1,2].map(n=>first.value+(Number(spine.getAttribute(axis+n))-first.position)*slope).sort((a,b)=>a-b);
      const policy=type==='box'?cfg.axis.tickOriginPolicy?.[axis]:cfg.axis['tickOriginPolicy'+suffix];
      return {origin:setting.tickStart,interval:setting.tickInterval,saved,policy:setting.tickOriginPolicy??null,savedPolicy:policy??null,
        bounds:ends.map(value=>Number(value.toFixed(5)) + 0),ticks:ticks.map(t=>t.value),data:tab.payload.data};
    },{type,axis});
    await set(intervalInput,step);
    const initial=await read();
    expect(initial).toMatchObject({origin:null,interval:step,saved:{origin:null,interval:step}});
    expect(initial.bounds[1]).toBeCloseTo(max,4);
    await set(originInput,origin);
    const anchored=await read();
    expect(anchored).toMatchObject({origin,interval:step,saved:{origin,interval:step},bounds:initial.bounds,data:initial.data});
    expect(anchored.ticks).not.toEqual(initial.ticks);
    for(const tick of anchored.ticks) expect((tick-origin)/step).toBeCloseTo(Math.round((tick-origin)/step),8);
    await set(originInput,0);
    expect(await read()).toMatchObject({origin:0,interval:step,saved:{origin:0,interval:step},bounds:initial.bounds});
    const undo=()=>page.evaluate(()=>Shared.undoManager.undo({tabId:Main.session.getActiveTab().id}));
    expect(await undo()).toBe(true);
    await ready();
    expect(await read()).toEqual(anchored);
    await set(intervalInput,null);
    const automatic=await read();
    expect(automatic).toMatchObject({origin,interval:null,saved:{origin,interval:null},bounds:initial.bounds,data:initial.data});
    const effective=automatic.ticks[1]-automatic.ticks[0];
    expect(effective).toBeGreaterThan(0);
    for(const tick of automatic.ticks) expect((tick-origin)/effective).toBeCloseTo(Math.round((tick-origin)/effective),8);
    await set(originInput,null);
    expect(await read()).toMatchObject({origin:null,interval:null,saved:{origin:null,interval:null}});
    expect(await undo()).toBe(true);
    await ready();
    expect(await read()).toEqual(automatic);
    await root.screenshot({path:testInfo.outputPath('origin-desktop.png')});
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await ready();
    expect(await read()).toEqual(automatic);
    await openAxis();
    await expect(originInput).toHaveValue(String(origin));
    await page.setViewportSize({width:1024,height:850});
    await ready();
    await expect(originInput).toBeVisible();
    await root.screenshot({path:testInfo.outputPath('origin-narrow.png')});
    // Exercise both ordinary automatic anchors on a nonaligned frame.
    // Survival has only a public maximum control; its automatic lower
    // endpoint is measured from the published spine.
    await page.setViewportSize({width:1600,height:1000});
    await set(originInput,null);
    await set(intervalInput,step);
    if(type!=='survival'){
      await activateToolbarSection(page,type,'Format');
      await set(root.locator('#'+type+'YMin'),3);
      await openAxis();
    }
    const policyControl=root.getByRole('combobox',{name:'Automatic tick alignment'});
    const legacy=await read();
    expect(legacy).toMatchObject({origin:null,interval:step,policy:null,savedPolicy:null});
    const checkPolicy=async policy=>{
      const state=await read();
      expect(state).toMatchObject({origin:null,interval:step,policy,savedPolicy:policy,bounds:legacy.bounds,data:legacy.data});
      const anchor=policy==='zero'?0:state.bounds[0];
      const ticks=[];
      for(let i=Math.ceil((state.bounds[0]-anchor)/step-1e-8);i<=Math.floor((state.bounds[1]-anchor)/step+1e-8);i++){
        ticks.push(anchor+i*step);
      }
      expect(state.ticks).toEqual(ticks);
      return state;
    };
    await policyControl.selectOption('zero');
    await ready();
    const zero=await checkPolicy('zero');
    await policyControl.selectOption('frame');
    await ready();
    const frame=await checkPolicy('frame');
    await set(originInput,origin);
    await expect(policyControl).toBeDisabled();
    expect(await read()).toMatchObject({origin,policy:'frame',savedPolicy:'frame',bounds:frame.bounds});
    await set(originInput,null);
    await expect(policyControl).toBeEnabled();
    expect(await read()).toEqual(frame);
    await policyControl.selectOption('');
    await ready();
    expect(await read()).toEqual(legacy);
    expect(await undo()).toBe(true);
    await ready();
    expect(await read()).toEqual(frame);
    const owner=await page.evaluate(()=>({id:Main.session.getActiveTab().id,title:Main.session.getActiveTab().title}));
    await openComponentFromWelcome(page,{type,pageId:type+'Page'},{loadExample:true});
    await ready();
    const peer=await page.evaluate(()=>Main.session.getActiveTab().payload);
    expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),owner.id)).toBe(true);
    expect(await page.evaluate(()=>Main.session.getActiveTab().payload)).toEqual(peer);
    expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),owner.id)).toBe(true);
    expect(await page.evaluate(()=>Main.session.getActiveTab().payload)).toEqual(peer);
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'origin-policy-reactivate'}),owner.id);
    await ready();
    expect(await read()).toEqual(frame);
    await openAxis();
    await policyControl.selectOption('zero');
    await ready();
    expect(await read()).toEqual(zero);
    await root.screenshot({path:testInfo.outputPath('origin-policy-desktop.png')});
    const policyArchive=await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(policyArchive.base64,'base64'),{componentType:type});
    const restored=await page.evaluate(title=>Main.session.workspaceState.tabs.find(tab=>tab.title===title)?.id,owner.title);
    expect(restored).toBeTruthy();
    await page.evaluate(id=>Main.tabs.activateTab(id,{reason:'origin-policy-cold-reopen'}),restored);
    await ready();
    expect(await read()).toEqual(zero);
    await openAxis();
    await expect(policyControl).toHaveValue('zero');
    await page.setViewportSize({width:1024,height:850});
    await ready();
    await expect(policyControl).toBeVisible();
    await root.screenshot({path:testInfo.outputPath('origin-policy-narrow.png')});
  });
}

for(const profile of [
  { type: 'scatter', file: 'stale', uid: '425B6327-6132-4E4B-AC19-380AA57B5495', bounds: [0,30], step: 10, ticks: [0,10,20,30] },
  { type: 'scatter', file: 'fixed', uid: '425B6327-6132-4E4B-AC19-380AA57B5495', bounds: [0,30], step: 2, ticks: Array.from({length:16},(_,i)=>i*2), fixed: true },
  { type: 'line', file: 'line-visible', uid: '6F17C452-2A15-4927-A826-2FA3DABF89EB', bounds: [180,420], step: 50, ticks: [200,250,300,350,400] },
  { type: 'box', file: 'box-visible', uid: '7092CC33-3024-4C80-A6A5-A3C702137AC3', bounds: [0,12], step: 5, ticks: [0,5,10] },
  { type: 'box', file: 'box-safe', uid: '7092CC33-3024-4C80-A6A5-A3C702137AC3', bounds: [0,15], step: 5, ticks: [0,5,10,15] },
  { type: 'survival', file: 'survival-visible', uid: '1F1E3DE6-AB0C-4E76-BC8B-BC12D6DB5E7E', bounds: [0,1], step: 0.2, ticks: [0,20,40,60,80,100] }
]){
  test(profile.type + ' native major spacing ' + profile.file + ' preserves ordinary authority and cold reopen', async ({ page }, testInfo) => {
    test.setTimeout(120000);
    const { type, file, uid, bounds, step, ticks, fixed } = profile;
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const sourcePath = path.join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled', 'axis-major-spacing-' + file + '.prism');
    const source = fs.readFileSync(sourcePath);
    await page.locator('#welcomeGraphFileInput').setInputFiles(sourcePath);
    await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.prismBinding?.graphId), {timeout:30000}).toBe(uid);
    const ready = () => waitForComponentOwnerReady(page, type, {
      requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    const root = page.locator('#' + type + 'Page:not([hidden])');
    const svg = root.locator('#' + type + 'Svg');
    await ready();
    const read = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const cfg = tab.payload.config;
      const owner = Components[type].__testHooks.getSession(tab.id);
      const axis = type === 'box' ? owner.state.layout.axisSettings.y : owner.state.axisSettings.y;
      const svg = document.querySelector('#' + type + 'Page:not([hidden]) #' + type + 'Svg');
      const saved = type === 'box' ? { hint: cfg.axis.autoRangeHint.y, step: cfg.axis.tickInterval.y, start: cfg.axis.tickStart.y }
        : { hint: cfg.axis.autoRangeHintY, step: cfg.axis.tickIntervalY, start: cfg.axis.tickStartY };
      return { graphId: tab.prismBinding?.graphId, bounds: type === 'survival' ? [cfg.axis.yMin,cfg.axis.yMax] : [Number(cfg.yMin),Number(cfg.yMax)],
        hint: axis.autoRangeHint, step: axis.tickInterval, start: axis.tickStart, saved,
        ticks: Array.from(svg.querySelectorAll(type === 'box' ? 'text[data-box-axis-tick="y"]' : '[data-font-role="yTick"]'), node => Number(node.textContent.trim().replace(/\u2212/g,'-').replace('%',''))).sort((a,b)=>a-b),
        data: tab.payload.data };
    }, type);
    const initial = await read();
    await testInfo.attach('initial-owner', { body: JSON.stringify(initial), contentType: 'application/json' });
    await svg.screenshot({path:testInfo.outputPath('native-import.png')});
    const hint = fixed ? null : { min:null,max:null,logBase:0,tickInterval:step,tickStart:0 };
    const settings = { hint, step: fixed ? step : null, start: fixed ? 0 : null };
    expect(initial).toMatchObject({ graphId:uid,bounds,ticks,...settings,saved:settings });
    await root.locator('[data-axis-hit-target="1"][data-axis-key="y"]').first().click();
    const input = root.locator('.axis-controls-panel__field--tick-interval input');
    await expect(input).toHaveValue(String(step));
    if(!fixed) await expect(input).toHaveAttribute('data-uses-default','1');
    else await expect(input).not.toHaveAttribute('data-uses-default','1');
    const edited = fixed ? step * 2 : { scatter: 5, line: 60, box: 3, survival: 0.25 }[type];
    await input.fill(String(edited));
    await input.press('Tab');
    await ready();
    expect(await read()).toMatchObject({ hint:null,step:edited,saved:{hint:null,step:edited},bounds,data:initial.data });
    const editedState = await read();
    let copy;
    if(file === 'box-visible'){
      const refusal = await page.evaluate(async () => {
        const tab = Main.session.getActiveTab();
        const descriptor = Main.session.workspaceState.sourceDocuments.find(item => item.sourceId === tab.prismBinding.sourceId);
        const result = await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(), {
          initiatingTabId: tab.id, sourceId: descriptor.sourceId, sourceGeneration: descriptor.sourceGeneration
        });
        return { status: result.status, result: result.result };
      });
      expect(refusal.status).not.toBe('ready');
      expect(JSON.stringify(refusal)).toContain('automatic minor tick subdivisions');
      expect(await read()).toEqual(editedState);
      expect(fs.readFileSync(sourcePath)).toEqual(source);
    }else if(!fixed){
      await installPrismCopyProbe(page, 'majorSpacingCopy', source.toString('base64'), path.basename(sourcePath));
      await root.getByRole('tab', { name: 'General', exact: true }).click();
      await root.getByRole('button', { name: 'Save changes', exact: true }).click();
      copy = await exportPrismCopy(page, 'majorSpacingCopy');
      const before = await JSZip.loadAsync(source, { checkCRC32: true });
      const after = await JSZip.loadAsync(copy, { checkCRC32: true });
      expect(Object.keys(after.files).sort()).toEqual(Object.keys(before.files).sort());
      const changed = [];
      for(const [name, entry] of Object.entries(after.files)){
        if(!entry.dir && !(await entry.async('nodebuffer')).equals(await before.file(name).async('nodebuffer'))) changed.push(name);
      }
      const graph = 'graphs/' + uid + '/data.bin';
      expect(changed).toEqual([graph]);
      const outer = prismBinary.parseOuter(await after.file(graph).async('uint8array'));
      expect(prismBinary.extractAxisSemantics(outer).primaryY.majorTickSpacing).toEqual({ mode: 'explicit' });
      expect(prismBinary.locateAxisNumericFields(outer).y.range.settingsFlags.value).toBe(1);
      expect(fs.readFileSync(sourcePath)).toEqual(source);
      fs.writeFileSync(testInfo.outputPath('ordinary-interval-copy.prism'), copy);
      await svg.screenshot({path:testInfo.outputPath('ordinary-interval.png')});
    }
    expect(await page.evaluate(() => Shared.undoManager.undo({tabId:Main.session.getActiveTab().id}))).toBe(true);
    await ready();
    expect(await read()).toEqual(initial);
    const archive = await buildWorkspaceArchive(page,{scope:'workspace',snapshotKind:'document-snapshot'});
    await openWorkspaceArchiveBuffer(page,Buffer.from(archive.base64,'base64'),{componentType:type});
    await ready();
    expect(await read()).toEqual(initial);
    await svg.screenshot({path:testInfo.outputPath('native-reopened.png')});
    if(copy){
      await page.reload({waitUntil:'domcontentloaded'});
      await page.locator('#welcomeGraphFileInput').setInputFiles({
        name: 'ordinary-interval-copy.prism', mimeType: 'application/octet-stream', buffer: copy
      });
      await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.prismBinding?.graphId), {timeout:30000}).toBe(uid);
      await ready();
      const reimported = await read();
      expect(reimported).toMatchObject({ graphId:uid, bounds, step:edited, hint:null, ticks:editedState.ticks, data:initial.data });
      await svg.screenshot({path:testInfo.outputPath('ordinary-interval-native-reimport.png')});
    }
  });
}
