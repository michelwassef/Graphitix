const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

const PINNED_COLUMN_COMPONENTS = [
  { type: 'heatmap', pageId: 'heatmapPage' },
  { type: 'line', pageId: 'linePage' },
  { type: 'pca', pageId: 'pcaPage' }
];

test.use({ deviceScaleFactor: 1.25 });

async function waitForGrid(page, pageId) {
  await page.waitForFunction(id => {
    const root = document.querySelector(`#${id}:not([hidden]) .ag-root-wrapper`);
    return !!root?.querySelector('.ag-header-cell[col-id="__rowHeader"]')
      && !!root.querySelector('.ag-header-cell[col-id="c0"]')
      && !!root.querySelector('.ag-cell[col-id="__rowHeader"]')
      && !!root.querySelector('.ag-cell[col-id="c0"]');
  }, pageId, { timeout: 30_000 });
}

async function measureGridColumns(page, component) {
  return page.evaluate(({ id, type }) => {
    const grid = document.querySelector(`#${id}:not([hidden]) .ag-root-wrapper`);
    if(!grid) return null;
    const first = selector => Array.from(grid.querySelectorAll(selector))
      .find(node => node.getBoundingClientRect().width > 0) || null;
    const rect = node => {
      if(!node) return null;
      const bounds = node.getBoundingClientRect();
      return { left: bounds.left, right: bounds.right, width: bounds.width };
    };
    const instance = type === 'heatmap'
      ? window.__LAST_HEATMAP_HOT__
      : type === 'line' ? window.Components?.line?.getHot?.() : window.Components?.pca?.getHotInstance?.();
    const columnPins = Object.fromEntries((instance?.gridApi?.getColumnState?.() || [])
      .filter(column => ['__rowHeader', 'c0'].includes(column.colId))
      .map(column => [column.colId, column.pinned || null]));
    return {
      rowHeaderHeader: rect(first('.ag-header-cell[col-id="__rowHeader"]')),
      firstDataHeader: rect(first('.ag-header-cell[col-id="c0"]')),
      nextDataHeader: rect(first('.ag-header-cell[col-id="c1"]')),
      rowHeaderCell: rect(first('.ag-cell[col-id="__rowHeader"]')),
      firstDataCell: rect(first('.ag-cell[col-id="c0"]')),
      nextDataCell: rect(first('.ag-cell[col-id="c1"]')),
      columnPins
    };
  }, { id: component.pageId, type: component.type });
}

function expectRowHeaderBeforeData(layout, component, phase) {
  expect(layout, `${component} grid must be mounted during ${phase}`).not.toBeNull();
  expect(layout.rowHeaderHeader.right, `${component} header row number column during ${phase}`)
    .toBeLessThanOrEqual(layout.firstDataHeader.left + 1);
  expect(layout.rowHeaderCell.right, `${component} row number cells during ${phase}`)
    .toBeLessThanOrEqual(layout.firstDataCell.left + 1);
  expect(Math.abs(layout.rowHeaderHeader.left - layout.rowHeaderCell.left), `${component} row header alignment during ${phase}`)
    .toBeLessThanOrEqual(1);
  expect(Math.abs(layout.firstDataHeader.left - layout.firstDataCell.left), `${component} first data column alignment during ${phase}`)
    .toBeLessThanOrEqual(1);
}

for (const component of PINNED_COLUMN_COMPONENTS) {
  test(`${component.type} keeps row headers before its pinned first data column through viewport resize`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1536, height: 900 });
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await waitForComponentOwnerReady(page, component.type, {
      requireMountedRoot: true,
      requirePublished: true,
      requireIdle: true,
      timeout: 30_000
    });
    await waitForGrid(page, component.pageId);
    await page.waitForFunction(type => {
      const instance = type === 'heatmap'
        ? window.__LAST_HEATMAP_HOT__
        : type === 'line' ? window.Components?.line?.getHot?.() : window.Components?.pca?.getHotInstance?.();
      const pins = Object.fromEntries((instance?.gridApi?.getColumnState?.() || [])
        .map(column => [column.colId, column.pinned || null]));
      return pins.__rowHeader === 'left' && pins.c0 === 'left';
    }, component.type, { timeout: 15_000 });

    let currentWidth = 1536;
    const resizeThrough = async width => {
      const direction = width < currentWidth ? -1 : 1;
      while(currentWidth !== width){
        currentWidth = direction < 0
          ? Math.max(width, currentWidth - 64)
          : Math.min(width, currentWidth + 64);
        await page.setViewportSize({ width: currentWidth, height: 900 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      }
      await page.evaluate(() => new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));
      await waitForGrid(page, component.pageId);
    };

    await page.evaluate(type => {
      const instance = type === 'heatmap'
        ? window.__LAST_HEATMAP_HOT__
        : type === 'line' ? window.Components?.line?.getHot?.() : window.Components?.pca?.getHotInstance?.();
      instance?.gridApi?.applyColumnState?.({ state: [
        { colId: '__rowHeader', width: 45 },
        { colId: 'c0', width: 116 }
      ], applyOrder: false });
    }, component.type);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const expandedHeader = await measureGridColumns(page, component);
    expect(expandedHeader.columnPins).toEqual({ __rowHeader: 'left', c0: 'left' });
    expectRowHeaderBeforeData(expandedHeader, component.type, 'expanded row header');
    await resizeThrough(589);
    const narrow = await measureGridColumns(page, component);
    expect(narrow.columnPins.__rowHeader).toBe('left');
    expect(narrow.columnPins.c0).toBeNull();
    expectRowHeaderBeforeData(narrow, component.type, 'narrow width');
    await resizeThrough(320);
    expectRowHeaderBeforeData(await measureGridColumns(page, component), component.type, 'smallest width');
    await resizeThrough(1536);
    const restored = await measureGridColumns(page, component);
    expect(restored.columnPins).toEqual({ __rowHeader: 'left', c0: 'left' });
    expectRowHeaderBeforeData(restored, component.type, 'restored width');
  });
}
