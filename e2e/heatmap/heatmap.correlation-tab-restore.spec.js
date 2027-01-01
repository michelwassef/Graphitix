const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

function parseAspectRatio(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    return NaN;
  }
  const ratioMatch = raw.match(/^([0-9.]+)\s*\/\s*([0-9.]+)$/);
  if (ratioMatch) {
    const numerator = Number(ratioMatch[1]);
    const denominator = Number(ratioMatch[2]);
    return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0
      ? numerator / denominator
      : NaN;
  }
  const numeric = Number(raw);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : NaN;
}

async function waitForHeatmapCells(page) {
  await page.waitForFunction(() => {
    const cells = document.querySelectorAll('#heatmapPage:not([hidden]) #heatmapSvg [data-export-layer="heatmap-cells"] rect');
    return cells.length >= 9;
  }, null, { timeout: 60_000 });
}

async function setHeatmapView(page, view) {
  const current = await page.locator('#heatmapPage:not([hidden]) #heatmapView').inputValue();
  if (current === view) {
    return;
  }
  await page.locator('#heatmapPage:not([hidden]) #heatmapView').selectOption(view);
  await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
}

async function captureHeatmapGeometry(page) {
  return page.evaluate(() => {
    const svgBox = document.querySelector('#heatmapPage:not([hidden]) #heatmapGraphPanel .svgbox');
    const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
    const cellsGroup = svg?.querySelector('[data-export-layer="heatmap-cells"]');
    const firstRowLabel = svg?.querySelector('text[data-font-role="rowLabel"]') || null;
    const firstColumnLabel = svg?.querySelector('text[data-font-role="columnLabel"]') || null;
    const firstCellRect = svg?.querySelector('[data-export-layer="heatmap-cells"] rect') || null;
    const firstCellValue = svg?.querySelector('text[data-font-role="cellValue"]') || null;
    const asRect = target => {
      if (!target || typeof target.getBoundingClientRect !== 'function') {
        return null;
      }
      const rect = target.getBoundingClientRect();
      return {
        width: Number(rect.width.toFixed(3)),
        height: Number(rect.height.toFixed(3))
      };
    };
    const readComputedFontPx = node => {
      if (!node || typeof getComputedStyle !== 'function') {
        return NaN;
      }
      const raw = getComputedStyle(node).fontSize;
      const numeric = Number.parseFloat(String(raw || '').trim());
      return Number.isFinite(numeric) ? Number(numeric.toFixed(3)) : NaN;
    };
    const firstCellRectBounds = firstCellRect?.getBoundingClientRect?.() || null;
    const firstCellValueBounds = firstCellValue?.getBoundingClientRect?.() || null;
    const cellValueToCellHeightRatio = (
      firstCellRectBounds
      && firstCellValueBounds
      && Number.isFinite(firstCellRectBounds.height)
      && firstCellRectBounds.height > 0
      && Number.isFinite(firstCellValueBounds.height)
    )
      ? Number((firstCellValueBounds.height / firstCellRectBounds.height).toFixed(4))
      : NaN;
    const dataset = svgBox?.dataset || null;
    return {
      svgBox: asRect(svgBox),
      svg: asRect(svg),
      cells: asRect(cellsGroup),
      rowLabelRect: asRect(firstRowLabel),
      columnLabelRect: asRect(firstColumnLabel),
      cellRect: asRect(firstCellRect),
      cellValueRect: asRect(firstCellValue),
      rowLabelFontPx: readComputedFontPx(firstRowLabel),
      columnLabelFontPx: readComputedFontPx(firstColumnLabel),
      cellValueFontPx: readComputedFontPx(firstCellValue),
      cellValueToCellHeightRatio,
      viewBox: svg?.getAttribute('viewBox') || '',
      preserveAspectRatio: svg?.getAttribute('preserveAspectRatio') || '',
      graphAspectRatio: svgBox?.style?.getPropertyValue('--graph-aspect-ratio') || '',
      styleAspectRatio: svgBox?.style?.aspectRatio || '',
      datasetAspectRatio: dataset?.resizerAspectRatio || '',
      aspectLocked: dataset?.resizerAspectLocked || '',
      defaultWidth: dataset?.resizerDefaultWidth || '',
      defaultHeight: dataset?.resizerDefaultHeight || ''
    };
  });
}

async function openSecondTab(page, component) {
  await openComponentFromWelcome(page, component, { first: false });
}

function expectNear(actual, expected, tolerance, label) {
  expect(Number.isFinite(actual), `${label}: actual is not finite (${actual})`).toBe(true);
  expect(Number.isFinite(expected), `${label}: expected is not finite (${expected})`).toBe(true);
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
}

function expectOptionalNear(actual, expected, tolerance, label) {
  const actualFinite = Number.isFinite(actual);
  const expectedFinite = Number.isFinite(expected);
  expect(actualFinite, `${label}: presence changed`).toBe(expectedFinite);
  if(actualFinite){
    expectNear(actual, expected, tolerance, label);
  }
}

function expectHeatmapVisualInvariants(restored, initial) {
  expect(restored.aspectLocked).toBe('true');
  expect(restored.preserveAspectRatio).toBe('xMinYMid meet');
  expect(Math.abs(restored.svgBox.width - initial.svgBox.width)).toBeLessThan(2);
  expect(Math.abs(restored.svgBox.height - initial.svgBox.height)).toBeLessThan(2);
  expect(Math.abs(restored.svg.width - initial.svg.width)).toBeLessThan(2);
  expect(Math.abs(restored.svg.height - initial.svg.height)).toBeLessThan(2);
  expect(Math.abs(parseAspectRatio(restored.graphAspectRatio) - parseAspectRatio(initial.graphAspectRatio))).toBeLessThan(0.02);
  expectNear(restored.rowLabelFontPx, initial.rowLabelFontPx, 0.7, 'row-label font size');
  expectNear(restored.columnLabelFontPx, initial.columnLabelFontPx, 0.7, 'column-label font size');
  expectOptionalNear(restored.cellValueFontPx, initial.cellValueFontPx, 0.7, 'cell-value font size');
  expectNear(restored.rowLabelRect.height, initial.rowLabelRect.height, 2, 'row-label rendered height');
  expectNear(restored.columnLabelRect.width, initial.columnLabelRect.width, 2, 'column-label rendered width');
  expectNear(restored.rowLabelRect.height, restored.columnLabelRect.width, 1, 'correlation label rendered size parity');
  expectNear(restored.cellRect.height, initial.cellRect.height, 2, 'cell rect height');
  expect(restored.cellValueRect === null, 'cell-value presence changed').toBe(initial.cellValueRect === null);
  if(restored.cellValueRect){
    expectNear(restored.cellValueRect.height, initial.cellValueRect.height, 2, 'cell value rendered height');
  }
  expectOptionalNear(
    restored.cellValueToCellHeightRatio,
    initial.cellValueToCellHeightRatio,
    0.08,
    'cell value / cell height ratio'
  );
  const restoredStyleAspect = String(restored.styleAspectRatio || '').trim();
  if (restoredStyleAspect) {
    expect(parseAspectRatio(restoredStyleAspect)).toBeGreaterThan(0);
  } else {
    expect(restoredStyleAspect).toBe('');
  }
}

for (const scenario of [
  { view: 'corr-columns', label: 'Correlation (columns)' },
  { view: 'corr-rows', label: 'Correlation (rows)' }
]) {
  test(`Heatmap tab restore preserves ${scenario.label} geometry`, async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true }
    );
    await setHeatmapView(page, scenario.view);
    const empty = await captureHeatmapGeometry(page);

    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    await waitForHeatmapCells(page);
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const initialTabId = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
    expect(initialTabId).toBeTruthy();

    const initial = await captureHeatmapGeometry(page);
    expect(initial.aspectLocked).toBe('true');
    expectNear(initial.rowLabelRect.height, initial.columnLabelRect.width, 1, 'initial correlation label rendered size parity');
    expect(parseAspectRatio(initial.graphAspectRatio)).toBeGreaterThan(0);
    const initialStyleAspect = String(initial.styleAspectRatio || '').trim();
    if (initialStyleAspect) {
      expect(parseAspectRatio(initialStyleAspect)).toBeGreaterThan(0);
    } else {
      expect(initialStyleAspect).toBe('');
    }
    expect(Math.abs(initial.svgBox.width - empty.svgBox.width)).toBeLessThan(2);
    expect(Math.abs(initial.svgBox.height - empty.svgBox.height)).toBeLessThan(2);

    await openSecondTab(page, { type: 'box', pageId: 'boxPage' });
    await page.waitForSelector('#boxPage:not([hidden])', { timeout: 20_000 });
    await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    await page.evaluate((tabId) => {
      document.querySelector(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`)?.click();
    }, initialTabId);
    await page.waitForSelector('#heatmapPage:not([hidden])', { timeout: 20_000 });
    await waitForComponentOwnerReady(page, 'heatmap', {
      expectedTabId: initialTabId,
      requireMountedRoot: true,
      requireIdle: true,
      timeout: 30_000
    });

    const restored = await captureHeatmapGeometry(page);
    expectHeatmapVisualInvariants(restored, initial);
  });
}


test('Heatmap recomputes selected correlation view after transformation and adjustment replacement', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' }, { first: true, loadExample: true });
  await setHeatmapView(page, 'corr-columns');
  await waitForHeatmapCells(page);
  await page.waitForFunction(() => window.Components.heatmap.__getState().hot.__heatmapDataViewsManager.getViews().some(v => v.transformSpec?.type === 'heatmapCorrelationMatrix'));
  const initial = await page.evaluate(() => {
    const manager = window.Components.heatmap.__getState().hot.__heatmapDataViewsManager;
    const output = manager.getViews().find(v => v.transformSpec?.type === 'heatmapCorrelationMatrix');
    manager.activateView(output.id, { reason: 'tab-click' });
    Shared.workspaceToolbar.activateSection('heatmap', 'Data');
    return { id: output.id, raw: manager.serialize({ includeData: true }).views[0].data };
  });
  const expectSource = async type => {
    await expect.poll(() => page.evaluate(({ id, type }) => {
      const manager = window.Components.heatmap.__getState().hot.__heatmapDataViewsManager;
      const output = manager.getView(id);
      const source = manager.getView(output?.sourceViewId);
      return { selected: manager.getActiveViewId() === id, current: output?.sourceDataStale === false && output.sourceDatasetRevision === source?.revision,
        type: source?.transformSpec?.type || 'raw' };
    }, { id: initial.id, type }), { timeout: 30_000 }).toEqual({ selected: true, current: true, type });
  };
  await page.locator('.workspace-toolbar:visible').getByRole('button', { name: 'Transform', exact: true }).click();
  await page.locator('#heatmapTransformNormalizeCols').click();
  await expectSource('normalizeColumns');
  await page.locator('#heatmapNormalizeGenes').check();
  await expectSource('heatmapMaterialized');
  const firstMaterialized = await page.evaluate(id => window.Components.heatmap.__getState().hot.__heatmapDataViewsManager.getView(id).sourceViewId, initial.id);
  await page.locator('#heatmapFilterPresentEnable').check();
  await expect.poll(() => page.evaluate(id => {
    const manager = window.Components.heatmap.__getState().hot.__heatmapDataViewsManager;
    const source = manager.getView(manager.getView(id)?.sourceViewId);
    return source?.transformSpec?.dataTransformState?.filters?.presentEnabled === true && manager.getActiveViewId() === id ? source.id : null;
  }, initial.id), { timeout: 30_000 }).not.toBeNull();
  await expectSource('heatmapMaterialized');
  expect(await page.evaluate(id => window.Components.heatmap.__getState().hot.__heatmapDataViewsManager.getView(id), firstMaterialized)).toBeNull();
  await page.locator('#heatmapFilterPresentEnable').uncheck();
  await page.locator('#heatmapNormalizeGenes').uncheck();
  await expectSource('normalizeColumns');
  expect(await page.evaluate(() => window.Components.heatmap.__getState().hot.__heatmapDataViewsManager.serialize({ includeData: true }).views[0].data)).toEqual(initial.raw);
  expect(errors).toEqual([]);
});

test('Heatmap DataView controls survive redraw while pressed and shade the whole tab', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' }, { first: true });
  const ready = () => waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true, requireIdle: true, timeout: 30_000
  });
  // The six-column ToothGrowth matrix from the Distribution Charts example.
  await page.evaluate(() => {
    window.Components.heatmap.__getState().hot.loadData(Shared.exampleDatasets.get('box', 'single').data);
  });
  await setHeatmapView(page, 'corr-columns');
  const tabs = page.locator('#heatmapPage .data-view-tabs__tab');
  const raw = tabs.filter({ hasText: /^Raw$/ });
  const correlation = tabs.filter({ hasText: /^Correlation matrix \(columns\)$/ });
  const centered = tabs.filter({ hasText: /^Center rows \(mean\)$/ });
  await correlation.click();
  await ready();
  await page.evaluate(() => Shared.workspaceToolbar.activateSection('heatmap', 'Data'));
  await page.locator('.workspace-toolbar:visible').getByRole('button', { name: 'Transform', exact: true }).click();
  await page.locator('#heatmapTransformCenterRowsMean').click();
  await expect(centered).toBeEnabled();
  await ready();
  const original = await page.evaluate(() => {
    const manager = window.Components.heatmap.__getState().hot.__heatmapDataViewsManager;
    const state = manager.serialize({ includeData: true });
    const center = state.views.find(view => view.title === 'Center rows (mean)');
    return { raw: state.views[0].data, center };
  });
  await raw.click();
  await ready();
  await raw.click();
  await expect(raw).toHaveAttribute('aria-pressed', 'true');

  const tabColors = () => centered.evaluate(button => ({
    item: getComputedStyle(button.parentElement).backgroundColor,
    controls: Array.from(button.parentElement.children, child => getComputedStyle(child).backgroundColor)
  }));
  const idleColors = await tabColors();
  await centered.hover();
  const hoveredColors = await tabColors();
  expect(hoveredColors.item).not.toBe(idleColors.item);
  expect(hoveredColors.controls).toEqual(idleColors.controls);
  expect(hoveredColors.controls).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);

  // A real native click spans two pointer events. Publication or mount refresh
  // between them must not replace its target, even when another view changes.
  await page.mouse.down();
  const pressed = await centered.elementHandle();
  await page.evaluate(() => window.Components.heatmap.__getState().hot.__heatmapDataViewsManager.refresh());
  expect(await pressed.evaluate(button => button.isConnected)).toBe(true);
  await page.mouse.up();
  await expect(centered).toHaveAttribute('aria-pressed', 'true');
  await ready();

  await raw.click();
  await ready();
  await centered.hover();
  await page.mouse.down();
  const duringDraw = await centered.elementHandle();
  await page.evaluate(() => {
    const method = document.querySelector('#heatmapMethod');
    method.value = 'spearman';
    method.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => {
    const manager = window.Components.heatmap.__getState().hot.__heatmapDataViewsManager;
    return manager.getViews().find(view => view.transformSpec?.type === 'heatmapCorrelationMatrix')?.transformSpec?.method;
  })).toBe('spearman');
  expect(await duringDraw.evaluate(button => button.isConnected)).toBe(true);
  await page.mouse.up();
  await expect(centered).toHaveAttribute('aria-pressed', 'true');
  await ready();

  const current = await page.evaluate(() => {
    const hot = window.Components.heatmap.__getState().hot;
    const manager = hot.__heatmapDataViewsManager;
    return { raw: manager.serialize({ includeData: true }).views[0].data,
      active: manager.getActiveViewId(), center: manager.getActiveView().data,
      grid: hot.getData().slice(0, 11) };
  });
  expect(current.active).toBe(original.center.id);
  expect(current.raw).toEqual(original.raw);
  expect(current.center).toEqual(original.center.data);
  expect(current.grid).toEqual(original.center.data.slice(0, 11));
  expect(errors).toEqual([]);
});

for (const { inputMethod, materialized } of [
  { inputMethod: 'paste', materialized: true },
  { inputMethod: 'paste', materialized: false },
  { inputMethod: 'csv', materialized: true }
]) {
  test(`User-entered Heatmap data (${inputMethod}, ${materialized ? 'adjustment' : 'toolbar'}) preserves centered view selection`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true, loadExample: false });
    const ready = () => waitForComponentOwnerReady(page, 'heatmap', {
      requireMountedRoot: true, requireIdle: true, timeout: 30_000
    });
    const paste = (matrix, row = 0, col = 0) => page.evaluate(({ matrix, row, col }) => {
      const hot = Components.heatmap.__getState().hot;
      hot.selectCell(row, col);
      const clipboard = new DataTransfer();
      clipboard.setData('text/plain', matrix.map(values => values.join('\t')).join('\n'));
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: clipboard });
      document.getElementById('heatmapHot').dispatchEvent(event);
    }, { matrix, row, col });
    const snapshot = () => page.evaluate(() => {
      const hot = Components.heatmap.__getState().hot;
      const manager = hot.__heatmapDataViewsManager;
      const state = manager.serialize({ includeData: true });
      return { active: state.activeViewId, raw: state.views[0],
        center: state.views.find(view => view.title === 'Center rows (mean)'),
        grid: hot.getData(), rows: hot.countRows(), cols: hot.countCols() };
    });
    const data = [
      ['Group A', 'Group B', 'Group C', 'Group D', 'Group E', 'Group F'],
      [4.2, 16.5, 23.6, 15.2, 19.7, 25.5],
      [11.5, 16.5, 18.5, 15.2, 23.6, 26.4],
      [7.3, 15.2, 33.9, 16.5, 21.5, 25.2],
      [5.8, 17.3, 25.5, 9.7, 23.6, 24.5],
      [6.4, 22.5, 26.4, 14.5, 20, 24.8],
      [10, 23.3, 32.5, 5.1, 25.2, 30.9],
      [11.2, 16.4, 26.7, 11.2, 14.5, 26.4],
      [11.2, 18.8, 21.5, 9.4, 14.5, 27.3],
      [5.2, 19.7, 23.3, 16.5, 14.5, 29.4],
      [7, 15.5, 29.5, 27.3, 27.3, 23]
    ];
    await ready();
    if (inputMethod === 'paste') {
      await paste(data);
    } else {
      await page.locator('#heatmapFile').setInputFiles({
        name: 'entered-heatmap.csv', mimeType: 'text/csv',
        buffer: Buffer.from(data.map(row => row.join(',')).join('\n'))
      });
      await page.getByRole('dialog', { name: 'Import data file' }).getByRole('button', { name: 'Import', exact: true }).click();
    }
    await expect.poll(async () => Number((await snapshot()).raw.data[1][0])).toBe(4.2);
    await ready();
    const input = await snapshot();
    await setHeatmapView(page, 'corr-columns');
    const tabs = page.locator('#heatmapPage .data-view-tabs__tab');
    const rawTab = tabs.filter({ hasText: /^Raw$/ });
    const centerTab = tabs.filter({ hasText: /^Center rows \(mean\)$/ });
    await tabs.filter({ hasText: /^Correlation matrix \(columns\)$/ }).click();
    await ready();
    if (materialized) {
      await page.locator('#heatmapCenterGenes').check();
    } else {
      await page.evaluate(() => Shared.workspaceToolbar.activateSection('heatmap', 'Data'));
      await page.locator('.workspace-toolbar:visible').getByRole('button', { name: 'Transform', exact: true }).click();
      await page.locator('#heatmapTransformCenterRowsMean').click();
    }
    await expect(centerTab).toBeEnabled();
    await ready();
    const original = await snapshot();
    expect(original.center.transformSpec.type).toBe(materialized ? 'heatmapMaterialized' : 'centerRows');
    expect(original.center.replayable).toBe(!materialized);
    // Pasting expands editable capacity beyond the six populated columns.
    if (inputMethod === 'paste') expect(original.raw.data[0].length).toBeGreaterThan(data[0].length);
    for (let i = 0; i < 3; i += 1) {
      await rawTab.click();
      await ready();
      await rawTab.click();
      const raw = await snapshot();
      expect(raw.raw).toEqual(original.raw);
      expect(raw.rows).toBe(input.rows);
      expect(raw.cols).toBe(input.cols);
      await expect(centerTab).toBeEnabled();
      await centerTab.click();
      await expect(centerTab).toHaveAttribute('aria-pressed', 'true');
      await ready();
      const current = await snapshot();
      expect(current.raw).toEqual(original.raw);
      expect(current.center).toEqual(original.center);
      expect(current.grid.slice(0, original.center.data.length)).toEqual(original.center.data);
    }
    if (inputMethod === 'paste' && materialized) {
      await rawTab.click();
      await ready();
      const restored = await page.evaluate(async () => {
        const context = Main.tabs.getSessionActionsContext();
        const archive = await Main.sessionActions.buildWorkspaceArchiveBlob(context, {
          scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE',
          reason: 'e2e-centered-view-reopen'
        });
        const result = await Main.sessionActions.applyArchiveBlob(context, archive, {
          fileName: 'centered.graph', loadMode: 'replace'
        });
        return result.status;
      });
      expect(restored).toBe('loaded');
      await ready();
      await expect(rawTab).toHaveAttribute('aria-pressed', 'true');
      await expect(centerTab).toBeEnabled();
      const reopened = await snapshot();
      expect(reopened.raw.data).toEqual(original.raw.data);
      expect(reopened.raw.revision).toBe(original.raw.revision);
      expect(reopened.center.data).toEqual(original.center.data);
      expect(reopened.center.sourceDataStale).toBe(false);
      expect(reopened.rows).toBe(input.rows);
      expect(reopened.cols).toBe(input.cols);
      await centerTab.click();
      await ready();
      await expect(centerTab).toHaveAttribute('aria-pressed', 'true');
      expect((await snapshot()).grid.slice(0, original.center.data.length)).toEqual(original.center.data);
    }
    // Real source edits must still invalidate materialized results; replayable
    // recipes must recompute from the new revision.
    await rawTab.click();
    await ready();
    await paste([[14.2]], 1, 0);
    await expect.poll(async () => Number((await snapshot()).raw.data[1][0])).toBe(14.2);
    await ready();
    if (materialized) {
      const stale = await snapshot();
      expect(stale.raw.revision).toBeGreaterThan(original.raw.revision);
      expect(stale.center.sourceDataStale).toBe(true);
      await expect(centerTab).toBeDisabled();
      expect(errors).toEqual([]);
      return;
    }
    await centerTab.click();
    await expect(centerTab).toHaveAttribute('aria-pressed', 'true');
    await ready();
    const edited = await snapshot();
    expect(edited.raw.revision).toBeGreaterThan(original.raw.revision);
    expect(edited.center.sourceDatasetRevision).toBe(edited.raw.revision);
    expect(edited.center.sourceDataStale).toBe(false);
    expect(edited.center.data[1][0]).toBeCloseTo(14.2 - (14.2 + 16.5 + 23.6 + 15.2 + 19.7 + 25.5) / 6, 10);
    expect(edited.grid).toEqual(edited.center.data);
    expect(errors).toEqual([]);
  });
}

test('Heatmap Values transition restores the selected correlation source in the grid and canonical owner', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' }, { first: true, loadExample: true });
  const ready = () => waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, requirePublished: true });
  await ready();
  const raw = await page.evaluate(() => {
    const t = Main.session.getActiveTab();
    const manager = Shared.hot.getAttachedDataViewsManager(Shared.hot.getOwnedTable(t));
    return manager.serialize({ includeData: true }).views.find(v => v.kind === 'raw');
  });
  const correlation = page.locator('#heatmapPage:not([hidden]) .data-view-tabs__tab').filter({ hasText: /^Correlation matrix \(columns\)$/ });
  await correlation.click();
  await ready();
  await expect(correlation).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#heatmapView').selectOption('values');
  await ready();
  const actual = await page.evaluate(() => {
    const t = Main.session.getActiveTab();
    const hot = Shared.hot.getOwnedTable(t);
    const manager = Shared.hot.getAttachedDataViewsManager(hot);
    const source = manager.serialize({ includeData: true }).views.find(v => v.kind === 'raw');
    const owner = Components.heatmap.__testHooks.getSession(t.id);
    return { source, active: manager.getActiveViewId(),
      gridMatchesRaw: Shared.dataViewPersistence.sameRawValues(hot.getData(), source.data),
      canonicalMatchesRaw: Shared.dataViewPersistence.sameRawValues(t.payload.data, source.data),
      noCorrelation: !manager.getViews().some(v => v.transformSpec?.type === 'heatmapCorrelationMatrix'),
      view: t.payload.config.view, stats: t.payload.stats?.type,
      reportMatches: JSON.stringify(t.payload.config.statsPanelModel) === JSON.stringify(owner.results.statsPanelModel) };
  });
  expect(actual.gridMatchesRaw, 'selected result removal must project the actual Raw grid').toBe(true);
  expect(actual.source).toEqual(raw);
  expect(actual).toMatchObject({ active: 'raw', canonicalMatchesRaw: true, noCorrelation: true, view: 'values', stats: 'values', reportMatches: true });
  expect(errors).toEqual([]);
});

test('Heatmap insufficient correlation publishes empty results after source exclusions and recomputes when restored', async ({page}) => {
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html',{waitUntil:'domcontentloaded'});
  await openComponentFromWelcome(page,{type:'heatmap',pageId:'heatmapPage',exampleButtonId:'heatmapLoadExample'},{first:true,loadExample:true});
  const ready=(published=true)=>waitForComponentOwnerReady(page,'heatmap',{requireMountedRoot:true,requireIdle:true,requirePublished:published});
  await ready();
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab();
    const hot=Shared.hot.getOwnedTable(tab);
    const manager=Shared.hot.getAttachedDataViewsManager(hot);
    const owner=Components.heatmap.__testHooks.getSession(tab.id);
    const raw=manager.serialize({includeData:true}).views.find(v=>v.kind==='raw');
    return {raw:raw.data,exclusions:tab.payload.exclusions,liveExclusions:hot.exportExclusions(),
      canonicalStats:tab.payload.stats??null,ownerStats:owner.results.stats??null,
      reportMatches:JSON.stringify(tab.payload.config.statsPanelModel)===JSON.stringify(owner.results.statsPanelModel),
      canonicalResult:!!tab.payload.dataViews?.views.some(v=>v.transformSpec?.type==='heatmapCorrelationMatrix'),
      liveResult:manager.getViews().some(v=>v.transformSpec?.type==='heatmapCorrelationMatrix'),
      cache:tab.payload.renderModelCache??null};
  });
  const original=await read();
  expect(original.canonicalStats?.type).toBe('correlation');
  expect(original.canonicalResult).toBe(true);
  const columns=Array.from({length:original.raw[0].length-2},(_,i)=>i+2);
  expect(columns.length).toBeGreaterThan(0);
  const mark=excluded=>page.evaluate(({columns,excluded})=>{
    const hot=Shared.hot.getOwnedTable(Main.session.getActiveTab());
    hot.__hotExclusionController.markColumns(columns,excluded);
  },{columns,excluded});
  await mark(true);
  await expect(page.locator('#heatmapPage:not([hidden]) #heatmapSvg')).toHaveAttribute('data-heatmap-render-state','empty');
  await ready(false);
  const empty=await read();
  expect(empty.raw).toEqual(original.raw);
  expect(empty.exclusions).toEqual(empty.liveExclusions);
  expect(empty.exclusions.cols).toEqual(expect.arrayContaining(columns));
  expect(empty.ownerStats).toBeNull();
  expect(empty.liveResult).toBe(false);
  expect(empty.canonicalStats,'empty correlation must publish the canonical empty result').toBeNull();
  expect(empty.canonicalResult).toBe(false);
  expect(empty.cache).toBeNull();
  expect(empty.reportMatches).toBe(true);
  await mark(false);
  await ready();
  const restored=await read();
  expect(restored.raw).toEqual(original.raw);
  expect(restored.exclusions).toEqual(original.exclusions);
  expect(restored.canonicalResult).toBe(true);
  expect(restored.canonicalStats).toEqual(original.canonicalStats);
  expect(restored.reportMatches).toBe(true);
  expect(errors).toEqual([]);
});
