const { test, expect } = require('@playwright/test');

const HEAVY_HEATMAP_ROWS = 5000;
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');

async function activateWelcomeTab(page) {
  await page.evaluate(() => {
    const welcomeTab = window.Main?.session?.workspaceState?.tabs?.find(tab => tab?.isWelcome);
    if (welcomeTab && typeof window.Main?.tabs?.activateTab === 'function') {
      window.Main.tabs.activateTab(welcomeTab.id, { reason: 'e2e-preview-hover' });
    }
  });
  await page.waitForFunction(() => {
    const state = window.Main?.session?.workspaceState;
    const active = state?.tabs?.find(tab => tab?.id === state.activeTabId);
    return !!active?.isWelcome;
  }, null, { timeout: 20000 });
}

async function captureActiveTabPreview(page) {
  return page.evaluate(async () => {
    const state = window.Main?.session?.workspaceState;
    const tab = state?.tabs?.find(item => item?.id === state.activeTabId);
    const config = tab?.type ? window.Main?.components?.registry?.[tab.type] : null;
    if (!tab || !config || typeof window.Main?.previews?.updateTabPreviewFromWorkspace !== 'function') {
      return null;
    }
    window.Main.previews.updateTabPreviewFromWorkspace(tab, config, {
      forceCapture: true,
      reason: 'e2e-canvas-preview'
    });
    await window.Main.previews.awaitPendingCaptures?.([tab.id]);
    return {
      tabId: tab.id,
      type: tab.type,
      hasPreview: !!tab.previewMarkup,
      meta: tab.previewMeta || null,
      markup: tab.previewMarkup || ''
    };
  });
}

async function hoverStoredPreview(page, tabId) {
  const tabButton = page.locator(`button.workspace-tab[data-tab-id="${tabId}"]`);
  await tabButton.hover();
  await page.waitForFunction(targetId => {
    const tooltip = document.querySelector('.workspace-tab__preview-tooltip');
    return !!tooltip
      && tooltip.dataset.tabId === targetId
      && tooltip.style.display !== 'none'
      && tooltip.querySelector('img[data-tab-preview-format="png"]');
  }, tabId, { timeout: 20000 });
  return page.evaluate(() => {
    const tooltip = document.querySelector('.workspace-tab__preview-tooltip');
    const image = tooltip?.querySelector('img[data-tab-preview-format="png"]') || null;
    return {
      text: tooltip?.textContent || '',
      width: Number(image?.getAttribute('width') || tooltip?.offsetWidth || 0),
      height: Number(image?.getAttribute('height') || tooltip?.offsetHeight || 0),
      naturalWidth: Number(image?.naturalWidth || 0),
      naturalHeight: Number(image?.naturalHeight || 0),
      imageSrc: image?.getAttribute('src') || '',
      hasPlaceholder: !!tooltip?.querySelector('[data-preview-placeholder]')
    };
  });
}

async function assertCanvasPreview(page, preview, type) {
  expect(preview, `${type} preview capture should return metadata`).toBeTruthy();
  expect(preview.type).toBe(type);
  expect(preview.hasPreview).toBe(true);
  expect(preview.meta?.format).toBe('png');
  expect(preview.meta?.rasterized).toBe(true);
  expect(preview.meta?.rasterScale).toBeGreaterThanOrEqual(2);
  expect(preview.meta?.rasterScale).toBeLessThanOrEqual(3);
  expect(preview.meta?.pixelWidth).toBe(Math.round(preview.meta.width * preview.meta.rasterScale));
  expect(preview.meta?.pixelHeight).toBe(Math.round(preview.meta.height * preview.meta.rasterScale));
  expect(preview.markup).toContain('data-tab-preview-format="png"');
  expect(preview.markup).not.toContain('<svg');
  expect(preview.markup).not.toContain('data-preview-placeholder');
  expect(preview.markup).not.toContain('Preparing preview');
  // Native graph resolution is intentionally larger than the displayed tooltip.
  expect(preview.markup.length).toBeLessThan(2000000);

  await activateWelcomeTab(page);
  const tooltip = await hoverStoredPreview(page, preview.tabId);
  expect(tooltip.width).toBeGreaterThan(0);
  expect(tooltip.height).toBeGreaterThan(0);
  expect(tooltip.naturalWidth).toBeGreaterThanOrEqual(tooltip.width * 2);
  expect(tooltip.naturalHeight).toBeGreaterThanOrEqual(tooltip.height * 2);
  expect(tooltip.imageSrc).toMatch(/^data:image\/png;base64,/);
  expect(tooltip.imageSrc.length).toBeGreaterThan(100);
  expect(tooltip.hasPlaceholder).toBe(false);
  expect(tooltip.text).not.toContain('Preparing preview');
  return tooltip;
}

async function renderHeavyDataValuesHeatmap(page, { rowCount, variant }) {
  await page.waitForFunction(() => {
    const hot = window.Components?.heatmap?.__getState?.()?.hot;
    return !!(hot && hot.gridApi && typeof hot.loadData === 'function');
  }, null, { timeout: 60000 });

  await page.evaluate(async ({ count, dataVariant }) => {
    const view = document.getElementById('heatmapView');
    if(view){
      view.value = 'values';
      view.dispatchEvent(new Event('change', { bubbles: true }));
    }
    ['heatmapClusterGenes', 'heatmapClusterArrays'].forEach(id => {
      const checkbox = document.getElementById(id);
      if(checkbox && checkbox.checked){
        checkbox.checked = false;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    const rows = [['Label', 'A', 'B', 'C']];
    for(let index = 1; index <= count; index += 1){
      const sign = dataVariant === 'inverse' ? -1 : 1;
      rows.push([
        `${dataVariant === 'inverse' ? 'Inverse' : 'Primary'} gene ${index}`,
        (sign * Math.sin(index / 17) * 4).toFixed(4),
        (sign * Math.cos(index / 23) * 3).toFixed(4),
        (sign * (Math.sin(index / 41) * 2 + Math.cos(index / 13))).toFixed(4)
      ]);
    }
    const hot = window.Components?.heatmap?.__getState?.()?.hot;
    hot.loadData(rows);
    await Promise.resolve(window.Components?.heatmap?.draw?.({
      reason: `e2e-heavy-preview-${dataVariant}`
    }));
  }, { count: rowCount, dataVariant: variant });

  await page.waitForFunction(expectedRows => {
    const svg = document.getElementById('heatmapSvg');
    const layer = svg?.querySelector('[data-export-layer="heatmap-cells"]');
    return svg?.dataset?.heatmapModelType === 'values'
      && layer?.getAttribute('data-render-mode') === 'canvas'
      && !!layer.querySelector('foreignObject[data-point-renderer="heatmap-canvas"] canvas')
      && window.Components?.heatmap?.__getState?.()?.lastStats?.rowCount === expectedRows;
  }, rowCount, { timeout: 120000 });
}

test.describe('Canvas-backed tab previews', () => {
  test('large box individual values preview uses the actual canvas bitmap', async ({ page }) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'box', pageId: 'boxPage' },
      { first: true }
    );

    await page.waitForFunction(() => {
      const state = window.Components?.box?.__getState?.();
      const hot = state?.ensureHotForActiveTab?.() || state?.hot;
      return !!(hot && hot.gridApi && typeof hot.loadData === 'function');
    }, null, { timeout: 60000 });

    await page.evaluate(() => {
      const rows = [['Libraryrep1', 'Libraryrep2']];
      for (let idx = 1; idx <= 3000; idx += 1) {
        const left = Math.round(280 + Math.sin(idx / 17) * 120 + (idx % 41) * 3);
        const right = Math.round(175 + Math.cos(idx / 19) * 75 + (idx % 37) * 2);
        rows.push([String(left), String(right)]);
      }
      const typeSelect = document.getElementById('boxGraphType');
      if (typeSelect) {
        typeSelect.value = 'strip';
        typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const state = window.Components?.box?.__getState?.();
      const hot = state?.ensureHotForActiveTab?.() || state?.hot;
      hot.loadData(rows);
      window.Components?.box?.draw?.();
    });

    await page.waitForFunction(() => {
      return !!document.querySelector('#boxPlot g[data-export-layer="box-points"] foreignObject[data-point-renderer] canvas');
    }, null, { timeout: 120000 });

    const renderState = await page.evaluate(() => {
      const layers = Array.from(document.querySelectorAll('#boxPlot g[data-export-layer="box-points"]'));
      return {
        layerCount: layers.length,
        canvasCount: document.querySelectorAll('#boxPlot g[data-export-layer="box-points"] foreignObject[data-point-renderer] canvas').length,
        vectorPointCount: document.querySelectorAll('#boxPlot g[data-export-layer="box-points"] circle, #boxPlot g[data-export-layer="box-points"] path[data-box-export-geometry="1"]').length
      };
    });
    expect(renderState.layerCount).toBeGreaterThan(0);
    expect(renderState.canvasCount).toBeGreaterThan(0);
    expect(renderState.vectorPointCount).toBeLessThan(20);

    const preview = await captureActiveTabPreview(page);
    await assertCanvasPreview(page, preview, 'box');

    await page.locator(`#workspaceTabsList [data-tab-id="${preview.tabId}"]`).click();
    await waitForOwnerReady(page, { type: 'box', expectedTabId: preview.tabId, requireIdle: true });
    const hidden = await page.evaluate(async () => {
      const session = Main.session;
      const tab = session.getActiveTab();
      const config = Main.components.registry[tab.type];
      const preview = Main.previews.captureWorkspacePreview(config, tab, { reason: 'e2e-hide-pending-canvas' });
      const pending = Main.previews.awaitPendingCaptures([tab.id]);
      const accepted = session.setPanelVisibility(tab, 'graph', false);
      await pending;
      return { queued: preview?.pendingPng === true, accepted, hidden: !session.readPanelVisibility(tab).graph,
        markup: tab.previewMarkup, signature: tab.previewSignature, meta: tab.previewMeta };
    });
    expect(hidden).toEqual({ queued: true, accepted: true, hidden: true, markup: null, signature: null, meta: null });
    const button = page.locator(`#workspaceTabsList [data-tab-id="${preview.tabId}"]`);
    await expect(button).not.toHaveAttribute('data-has-preview', 'true');
    await page.locator('#workspaceTabsList .workspace-tab.is-welcome').click();
    await button.hover();
    await expect(page.locator('.workspace-tab__preview-tooltip')).toBeHidden();
  });

  test('large scatter preview uses the actual canvas bitmap', async ({ page }) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'scatter', pageId: 'scatterPage' },
      { first: true }
    );

    await page.waitForFunction(() => {
      const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
      return !!(hot && hot.gridApi && typeof hot.loadData === 'function');
    }, null, { timeout: 60000 });

    await page.evaluate(() => {
      const rows = [['label', 'x', 'y']];
      for (let idx = 1; idx <= 18000; idx += 1) {
        const x = (idx / 140).toFixed(4);
        const y = (Math.sin(idx / 31) * 12 + Math.cos(idx / 97) * 5 + idx / 900).toFixed(4);
        rows.push([`P${idx}`, x, y]);
      }
      const typeSelect = document.getElementById('scatterGraphType');
      if (typeSelect) {
        typeSelect.value = 'scatter';
        typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
      hot.loadData(rows);
      window.Components?.scatter?.draw?.();
    });

    await page.waitForFunction(() => {
      const layer = document.querySelector('#scatterPlot svg [data-layer="points"]');
      return !!layer
        && layer.getAttribute('data-render-mode') === 'canvas'
        && !!layer.querySelector('foreignObject[data-point-renderer="canvas-preview"] canvas');
    }, null, { timeout: 120000 });

    const renderState = await page.evaluate(() => {
      const layer = document.querySelector('#scatterPlot svg [data-layer="points"]');
      return {
        renderMode: layer?.getAttribute?.('data-render-mode') || null,
        canvasCount: layer?.querySelectorAll?.('foreignObject[data-point-renderer="canvas-preview"] canvas').length || 0,
        pointNodeCount: layer?.querySelectorAll?.('circle, path, rect').length || 0
      };
    });
    expect(renderState.renderMode).toBe('canvas');
    expect(renderState.canvasCount).toBeGreaterThan(0);
    expect(renderState.pointNodeCount).toBeLessThan(20);

    const preview = await captureActiveTabPreview(page);
    await assertCanvasPreview(page, preview, 'scatter');
  });

  test('large Data-values heatmap preview uses the actual matrix canvas bitmap', async ({ page }) => {
    test.setTimeout(240000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage' },
      { first: true }
    );

    await renderHeavyDataValuesHeatmap(page, {
      rowCount: HEAVY_HEATMAP_ROWS,
      variant: 'primary'
    });

    const renderState = await page.evaluate(() => {
      const layer = document.querySelector('#heatmapSvg [data-export-layer="heatmap-cells"]');
      return {
        renderMode: layer?.getAttribute('data-render-mode') || null,
        canvasCount: layer?.querySelectorAll('foreignObject[data-point-renderer="heatmap-canvas"] canvas').length || 0,
        cellRectCount: layer?.querySelectorAll('rect').length || 0
      };
    });
    expect(renderState.renderMode).toBe('canvas');
    expect(renderState.canvasCount).toBe(1);
    expect(renderState.cellRectCount).toBeLessThanOrEqual(1);

    const vectorExport = await page.evaluate(() => {
      const svg = window.Components?.heatmap?.getExportSvg?.() || null;
      const layer = svg?.querySelector?.('[data-export-layer="heatmap-cells"]') || null;
      return {
        renderMode: layer?.getAttribute?.('data-render-mode') || null,
        canvasCount: layer?.querySelectorAll?.('canvas').length || 0,
        rectCount: layer?.querySelectorAll?.('rect').length || 0,
        bucketPathCount: layer?.querySelectorAll?.('path[data-heatmap-vector-cell-bucket="1"]').length || 0,
        vectorCellCount: Number(layer?.getAttribute?.('data-heatmap-vector-cell-count') || 0)
      };
    });
    expect(vectorExport.renderMode).toBe('vector-export');
    expect(vectorExport.canvasCount).toBe(0);
    expect(vectorExport.bucketPathCount).toBeGreaterThan(0);
    expect(vectorExport.vectorCellCount).toBe(HEAVY_HEATMAP_ROWS * 3);

    const preview = await captureActiveTabPreview(page);
    const firstTooltip = await assertCanvasPreview(page, preview, 'heatmap');
    expect(preview.markup.match(/<img/g)).toHaveLength(1);
    expect(preview.meta?.size).toBeGreaterThan(0);

    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage' },
      { first: false }
    );
    await renderHeavyDataValuesHeatmap(page, {
      rowCount: HEAVY_HEATMAP_ROWS,
      variant: 'inverse'
    });
    const secondPreview = await captureActiveTabPreview(page);
    const secondTooltip = await assertCanvasPreview(page, secondPreview, 'heatmap');
    expect(secondPreview.tabId).not.toBe(preview.tabId);
    expect(secondTooltip.imageSrc).not.toBe(firstTooltip.imageSrc);

    const firstTooltipAfterSecondCapture = await hoverStoredPreview(page, preview.tabId);
    expect(firstTooltipAfterSecondCapture.imageSrc).toBe(firstTooltip.imageSrc);

    const refreshedInactivePreview = await page.evaluate(async firstTabId => {
      const state = window.Main?.session?.workspaceState;
      const tab = state?.tabs?.find(item => item?.id === firstTabId);
      const config = window.Main?.components?.registry?.heatmap || null;
      if(!tab || !config){ return null; }
      tab.previewMarkup = '<svg data-preview-placeholder="true"><text>Preview simplified</text><text>Large dataset</text></svg>';
      tab.previewSignature = tab.payloadSignature || 'stale-placeholder';
      tab.previewMeta = {
        width: 220,
        height: 160,
        simplified: true,
        canvasBitmap: false,
        canvasSimplified: true,
        hybrid: false,
        renderCacheSequence: Number(tab.renderCache?.captureSequence || 0),
        payloadVersion: Number(tab.payloadVersion || 0),
        layoutVersion: Number(tab.layoutVersion || 0)
      };
      window.Main.previews.updateTabPreviewFromWorkspace(tab, config, {
        reason: 'e2e-inactive-heatmap-placeholder-refresh'
      });
      await window.Main.previews.awaitPendingCaptures?.([tab.id]);
      return {
        markup: tab.previewMarkup || '',
        meta: tab.previewMeta || null
      };
    }, preview.tabId);
    expect(refreshedInactivePreview?.markup).toContain('data-tab-preview-format="png"');
    expect(refreshedInactivePreview?.markup).not.toContain('data-preview-placeholder');
    expect(refreshedInactivePreview?.markup).not.toContain('Preview simplified');
    expect(refreshedInactivePreview?.meta?.format).toBe('png');
  });

});
