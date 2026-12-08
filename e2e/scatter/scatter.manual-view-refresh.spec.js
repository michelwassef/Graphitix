const path = require('path');
const { test, expect } = require('@playwright/test');
const {
  openComponentFromWelcome,
  importDataFile,
  confirmDataImportPrompt,
  getActiveWorkspaceTabMeta
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

async function collectCount(page, label) {
  return page.evaluate(targetLabel => {
    const entries = Array.isArray(window.Shared?.Performance?._entries)
      ? window.Shared.Performance._entries
      : [];
    return entries.filter(entry => String(entry?.label || '') === targetLabel).length;
  }, label);
}

async function latestMeta(page, label) {
  return page.evaluate(targetLabel => {
    const entries = Array.isArray(window.Shared?.Performance?._entries)
      ? window.Shared.Performance._entries
      : [];
    const matches = entries.filter(entry => String(entry?.label || '') === targetLabel);
    return matches.length ? (matches[matches.length - 1].meta || null) : null;
  }, label);
}

async function waitForCountIncrease(page, label, before, timeout = 30000) {
  await page.waitForFunction(
    ({ targetLabel, baseline }) => {
      const entries = Array.isArray(window.Shared?.Performance?._entries)
        ? window.Shared.Performance._entries
        : [];
      const count = entries.filter(entry => String(entry?.label || '') === targetLabel).length;
      return count > baseline;
    },
    { targetLabel: label, baseline: before },
    { timeout }
  );
}

async function waitForScatterIdle(page, timeout = 90000) {
  await page.waitForFunction(() => {
    const state = window.Components?.scatter?.__testGetState?.();
    const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
    const mode = layer?.getAttribute?.('data-render-mode') || null;
    return !!state
      && state.drawInProgress !== true
      && !state.pendingDrawOpts
      && !state.pendingDrawReasons
      && mode !== 'canvas-pending';
  }, null, { timeout });
}

async function waitForScatterPointCanvas(page, timeout = 180000) {
  await page.waitForFunction(() => {
    const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
    return !!layer
      && layer.getAttribute('data-render-mode') === 'canvas'
      && !!layer.querySelector('foreignObject[data-point-renderer="canvas-preview"] canvas')
      && !!layer.getAttribute('data-canvas-render-strategy');
  }, null, { timeout });
}

test.describe('Scatter live updates with view-only optimizations', () => {
  test('large dataset keeps style changes view-only and recollects only on data edits', async ({ page }) => {
    test.setTimeout(300000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'scatter', pageId: 'scatterPage', exampleButtonId: 'scatterLoadExample' },
      { first: true }
    );

    const csvPath = path.resolve(__dirname, '../../__tests__/fixtures/scatter/v1/test-scatter.csv');
    await importDataFile(page, '#scatterFile', csvPath);

    await expect(page.locator('#scatterRenderRow')).toHaveCount(0);
    await expect(page.locator('#scatterRenderButton')).toHaveCount(0);
    await expect(page.locator('#scatterAutoDrawNotice')).toHaveCount(0);

    await page.waitForFunction(() => {
      const entries = Array.isArray(window.Shared?.Performance?._entries)
        ? window.Shared.Performance._entries
        : [];
      const hasDraw = entries.some(entry => String(entry?.label || '') === 'scatter.draw');
      const hasCollect = entries.some(entry => String(entry?.label || '') === 'scatter.data.collect');
      return hasDraw && hasCollect;
    }, null, { timeout: 180000 });
    await page.waitForFunction(() => {
      const svg = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg');
      const layer = svg?.querySelector?.('[data-layer="points"]');
      return !!svg && !!layer;
    }, null, { timeout: 180000 });
    await waitForScatterIdle(page, 180000);

    const largeRenderMeta = await page.evaluate(() => {
      const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
      return {
        renderMode: layer?.getAttribute?.('data-render-mode') || null,
        canvasStrategy: layer?.getAttribute?.('data-canvas-render-strategy') || null,
        canvasSpriteBuckets: Number(layer?.getAttribute?.('data-canvas-sprite-buckets') || 0),
        canvasPathBuckets: Number(layer?.getAttribute?.('data-canvas-path-buckets') || 0),
        nodeCount: layer ? layer.querySelectorAll('*').length : 0,
        hasCanvasLayer: !!layer?.querySelector?.('foreignObject[data-point-renderer="canvas-preview"] canvas')
      };
    });
    if(largeRenderMeta.renderMode === 'canvas'){
      expect(largeRenderMeta.hasCanvasLayer, 'large scatter point layer should use canvas foreignObject rendering').toBe(true);
      expect(largeRenderMeta.canvasStrategy, 'large scatter canvas should use cached marker sprites').toMatch(/^(indexed-sprite|sprite)$/);
      expect(largeRenderMeta.canvasSpriteBuckets, 'large scatter canvas should draw at least one sprite bucket').toBeGreaterThan(0);
      expect(largeRenderMeta.canvasPathBuckets, 'uniform large scatter canvas should avoid path buckets').toBe(0);
      expect(largeRenderMeta.nodeCount, 'canvas point layer should stay compact on huge datasets').toBeLessThan(10);
    }else if(largeRenderMeta.renderMode === 'batched-circles'){
      expect(largeRenderMeta.nodeCount, 'batched point layer should stay compact on huge datasets').toBeLessThan(300);
    }else{
      expect(largeRenderMeta.nodeCount).toBeGreaterThanOrEqual(0);
    }

    let beforeDraw = await collectCount(page, 'scatter.draw');
    let beforeCollect = await collectCount(page, 'scatter.data.collect');
    await page.evaluate(() => {
      const input = document.querySelector('#scatterPage:not([hidden]) #scatterFill');
      if(input){
        input.value = '#1f78b4';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await waitForCountIncrease(page, 'scatter.draw', beforeDraw, 60000);
    await waitForScatterIdle(page, 60000);
    expect((await latestMeta(page, 'scatter.draw'))?.renderImpact, 'fill color should be a paint-only draw').toBe('paint');
    let afterCollect = await collectCount(page, 'scatter.data.collect');
    expect(afterCollect, 'fill color change should not recollect data').toBe(beforeCollect);

    beforeDraw = await collectCount(page, 'scatter.draw');
    beforeCollect = afterCollect;
    await page.evaluate(() => {
      const plot = document.querySelector('#scatterPage:not([hidden]) #scatterPlot');
      const state = { sawGap: false, initialVisiblePoints: false, hadVisiblePoints: false };
      const hasVisiblePoints = () => {
        const svgs = Array.from(plot?.querySelectorAll('svg') || []);
        for(let i = 0; i < svgs.length; i += 1){
          const svg = svgs[i];
          if(svg?.style?.visibility === 'hidden'){
            continue;
          }
          if(svg?.querySelector?.('[data-layer="points"]')){
            return true;
          }
        }
        return false;
      };
      const initialVisible = hasVisiblePoints();
      state.initialVisiblePoints = initialVisible;
      state.hadVisiblePoints = initialVisible;
      const observer = new MutationObserver(() => {
        const currentlyVisible = hasVisiblePoints();
        if(currentlyVisible){
          state.hadVisiblePoints = true;
        }else if(state.initialVisiblePoints && state.hadVisiblePoints){
          state.sawGap = true;
        }
      });
      if(plot){
        observer.observe(plot, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
      }
      window.__scatterPointGapObserver = { observer, state };
    });
    await page.evaluate(() => {
      const toggle = document.querySelector('#scatterPage:not([hidden]) #scatterShowLine');
      if(toggle){
        toggle.checked = !toggle.checked;
        toggle.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await waitForCountIncrease(page, 'scatter.draw', beforeDraw, 60000);
    await waitForScatterIdle(page, 60000);
    expect((await latestMeta(page, 'scatter.draw'))?.renderImpact, 'trendline should be an analysis draw').toBe('analysis');
    const pointGapState = await page.evaluate(() => {
      const payload = window.__scatterPointGapObserver;
      if(payload?.observer && typeof payload.observer.disconnect === 'function'){
        payload.observer.disconnect();
      }
      const state = payload?.state || null;
      window.__scatterPointGapObserver = null;
      return state;
    });
    if(pointGapState?.initialVisiblePoints){
      expect(!!pointGapState?.sawGap, 'trendline toggle should not transiently clear the visible points layer').toBe(false);
    }
    afterCollect = await collectCount(page, 'scatter.data.collect');
    expect(afterCollect, 'trendline toggle should not recollect data').toBe(beforeCollect);

    beforeDraw = await collectCount(page, 'scatter.draw');
    beforeCollect = afterCollect;
    const selectedCount = await page.evaluate(() => {
      const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
      const hooks = window.Components?.scatter?.__testHooks;
      if(hot && hooks?.setRowSelected){
        hooks.setRowSelected(hot, 1, true, { preserveExisting: true });
      }
      const api = hot?.gridApi;
      if(!api || typeof api.forEachNode !== 'function'){
        return 0;
      }
      let count = 0;
      api.forEachNode(node => {
        if(node?.isSelected?.()){
          count += 1;
        }
      });
      return count;
    });
    expect(selectedCount, 'row selection should apply immediately without update button').toBeGreaterThan(0);
    await waitForCountIncrease(page, 'scatter.draw', beforeDraw, 60000);
    await waitForScatterIdle(page, 60000);
    afterCollect = await collectCount(page, 'scatter.data.collect');
    expect(afterCollect, 'row selection label update should not recollect data').toBe(beforeCollect);

    beforeDraw = await collectCount(page, 'scatter.draw');
    beforeCollect = afterCollect;
    await page.evaluate(() => {
      const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
      if(hot && typeof hot.setDataAtCell === 'function'){
        hot.setDataAtCell(1, 1, '999', 'e2e-live-data-edit');
      }
    });
    await waitForCountIncrease(page, 'scatter.draw', beforeDraw, 60000);
    await waitForCountIncrease(page, 'scatter.data.collect', beforeCollect, 60000);
    expect((await latestMeta(page, 'scatter.draw'))?.renderImpact, 'data edits should be analysis draws').toBe('analysis');
  });

  test('large volcano dataset skips expensive threshold row selection and reaches canvas render', async ({ page }) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'scatter', pageId: 'scatterPage' },
      { first: true }
    );

    await page.waitForFunction(() => {
      const scatter = window.Components?.scatter;
      const hot = scatter?.__ensureHotForActiveTab?.();
      return !!(hot && hot.gridApi && typeof hot.loadData === 'function');
    }, null, { timeout: 60000 });

    await page.evaluate(() => {
      const typeSelect = document.querySelector('#scatterPage:not([hidden]) #scatterGraphType');
      if(typeSelect){
        typeSelect.value = 'volcano';
        typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const thresholdToggle = document.querySelector('#scatterPage:not([hidden]) #scatterShowSignificantLabels');
      if(thresholdToggle){
        thresholdToggle.checked = true;
      }
      const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
      const rows = [['gene', 'log_fc', 'p_value']];
      for(let idx = 1; idx <= 20000; idx += 1){
        const sign = idx % 2 === 0 ? 1 : -1;
        const significant = idx <= 12;
        rows.push([
          `GENE_${idx}`,
          significant ? String(sign * (1.5 + (idx % 100) / 200)) : String(sign * 0.2),
          significant ? '1e-8' : '0.8'
        ]);
      }
      hot.loadData(rows);
      window.Components.scatter.draw();
    });

    await page.waitForFunction(() => {
      const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
      return !!layer && layer.getAttribute('data-render-mode') === 'canvas'
        && !!layer.querySelector('foreignObject[data-point-renderer="canvas-preview"] canvas');
    }, null, { timeout: 120000 });

    const state = await page.evaluate(() => {
      const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
      const selectedCount = hot?.gridApi?.getSelectedNodes?.()?.length || 0;
      const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
      const thresholdControls = document.querySelector('#scatterPage:not([hidden]) #scatterThresholdControls');
      const significantOptions = document.querySelector('#scatterPage:not([hidden]) #scatterSignificantOptions');
      const significantToggle = document.querySelector('#scatterPage:not([hidden]) #scatterShowSignificantLabels');
      const defaultLabels = document.querySelectorAll('#scatterPlot svg [data-layer="point-labels"] text');
      return {
        selectedCount,
        renderMode: layer?.getAttribute?.('data-render-mode') || null,
        nodeCount: layer ? layer.querySelectorAll('*').length : 0,
        thresholdDisplay: thresholdControls ? getComputedStyle(thresholdControls).display : null,
        thresholdHidden: thresholdControls?.hidden ?? null,
        thresholdInlineDisplay: thresholdControls?.style.display ?? null,
        significantDisplay: significantOptions ? getComputedStyle(significantOptions).display : null,
        significantHidden: significantOptions?.hidden ?? null,
        significantInlineDisplay: significantOptions?.style.display ?? null,
        significantChecked: !!significantToggle?.checked,
        significantDisabled: !!significantToggle?.disabled,
        defaultLabelCount: defaultLabels.length
      };
    });

    expect(state.renderMode).toBe('canvas');
    expect(state.nodeCount).toBeLessThan(10);
    expect(state.selectedCount).toBeLessThan(1000);
    expect(state.thresholdDisplay).not.toBe('none');
    expect(state.thresholdHidden).toBe(false);
    expect(state.thresholdInlineDisplay).toBe('');
    expect(state.significantDisplay).not.toBe('none');
    expect(state.significantHidden).toBe(false);
    expect(state.significantInlineDisplay).toBe('');
    expect(state.significantChecked).toBe(false);
    expect(state.significantDisabled).toBe(false);
    expect(state.defaultLabelCount).toBe(0);

    await page.evaluate(() => {
      const significantToggle = document.querySelector('#scatterPage:not([hidden]) #scatterShowSignificantLabels');
      if(significantToggle){
        significantToggle.checked = true;
        significantToggle.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    await page.waitForFunction(() => {
      const labels = document.querySelectorAll('#scatterPlot svg [data-layer="point-labels"] text');
      return labels.length >= 12;
    }, null, { timeout: 120000 });

    const explicitLabelState = await page.evaluate(() => {
      const hot = window.Components?.scatter?.__ensureHotForActiveTab?.();
      const labels = Array.from(document.querySelectorAll('#scatterPlot svg [data-layer="point-labels"] text'))
        .map(node => node.textContent || '');
      const svg = document.querySelector('#scatterPlot svg');
      const viewBox = svg?.viewBox?.baseVal;
      const boundaryOverflowCount = svg && viewBox
        ? Array.from(svg.querySelectorAll('[data-layer="point-labels"] text')).filter(node => {
          const box = node.getBBox();
          return box.x < viewBox.x - 0.5
            || box.y < viewBox.y - 0.5
            || box.x + box.width > viewBox.x + viewBox.width + 0.5
            || box.y + box.height > viewBox.y + viewBox.height + 0.5;
        }).length
        : -1;
      return {
        selectedCount: hot?.gridApi?.getSelectedNodes?.()?.length || 0,
        labelCount: labels.length,
        hasFirstLabel: labels.includes('GENE_1'),
        hasLastExpectedLabel: labels.includes('GENE_12'),
        boundaryOverflowCount
      };
    });

    expect(explicitLabelState.selectedCount).toBeLessThan(1000);
    expect(explicitLabelState.labelCount).toBeGreaterThanOrEqual(12);
    expect(explicitLabelState.hasFirstLabel).toBe(true);
    expect(explicitLabelState.hasLastExpectedLabel).toBe(true);
    expect(explicitLabelState.boundaryOverflowCount).toBe(0);
  });

  test('large plain scatter keeps auto density while avoiding large label bookkeeping', async ({ page }) => {
    test.setTimeout(180000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'scatter', pageId: 'scatterPage' },
      { first: true }
    );

    await page.waitForFunction(() => {
      const scatter = window.Components?.scatter;
      const hot = scatter?.__ensureHotForActiveTab?.();
      return !!(hot && hot.gridApi && typeof hot.loadData === 'function');
    }, null, { timeout: 60000 });

    await page.evaluate(() => {
      const typeSelect = document.querySelector('#scatterPage:not([hidden]) #scatterGraphType');
      if(typeSelect){
        typeSelect.value = 'scatter';
        typeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const colorMode = document.querySelector('#scatterPage:not([hidden]) #scatterColorMode');
      if(colorMode){
        colorMode.value = 'auto';
        colorMode.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    const rows = ['label,x,y,z'];
    for(let idx = 1; idx <= 20000; idx += 1){
      const angle = idx / 37;
      rows.push([
        `POINT_${idx}`,
        String((idx % 1000) / 10),
        String(Math.sin(angle) * 20 + (idx % 400) / 8),
        String((idx % 300) + 1)
      ].join(','));
    }
    await page.locator('#scatterFile').setInputFiles({
      name: 'large-scatter.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(rows.join('\n'))
    });
    await confirmDataImportPrompt(page, { timeout: 180000 });

    await page.waitForFunction(() => {
      const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
      return !!layer && layer.getAttribute('data-render-mode') === 'canvas'
        && !!layer.querySelector('foreignObject[data-point-renderer="canvas-preview"] canvas');
    }, null, { timeout: 120000 });

    const summary = await page.evaluate(() => {
      const hooks = window.Components?.scatter?.__testHooks;
      const state = hooks?.getLargeDatasetRenderSummary?.() || {};
      const autoMode = hooks?.resolveColorMode?.({
        mode: 'auto',
        graphType: 'scatter',
        pointCount: 20000,
        viewMode: '2d'
      }) || {};
      const explicitDensity = hooks?.resolveColorMode?.({
        mode: 'density',
        graphType: 'scatter',
        pointCount: 20000,
        viewMode: '2d'
      }) || {};
      const solidMode = hooks?.resolveColorMode?.({
        mode: 'solid',
        graphType: 'scatter',
        pointCount: 20000,
        viewMode: '2d'
      }) || {};
      const policy = hooks?.resolveLargeDatasetPolicy?.({
        graphType: 'scatter',
        rowCount: 20000,
        pointCount: 20000,
        viewMode: '2d'
      }) || {};
      const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
      const canvas = layer?.querySelector?.('foreignObject[data-point-renderer="canvas-preview"] canvas') || null;
      return {
        ...state,
        autoApplied: autoMode.applied || null,
        explicitDensityApplied: explicitDensity.applied || null,
        solidApplied: solidMode.applied || null,
        collectLabelSet: !!policy.collectLabelSet,
        useLargePointMode: !!policy.useLargePointMode,
        nodeCount: layer ? layer.querySelectorAll('*').length : 0,
        canvasStrategy: layer?.getAttribute?.('data-canvas-render-strategy') || null,
        indexedPoints: Number(layer?.getAttribute?.('data-canvas-indexed-points') || 0),
        canvasWidth: canvas?.width || 0,
        canvasHeight: canvas?.height || 0,
        dataUrl: canvas?.toDataURL?.('image/png') || ''
      };
    });

    await expect(page.locator('#scatterPage:not([hidden]) #scatterDensityPalette')).toHaveValue('turbo');
    expect(await page.evaluate(() => window.Components.scatter.getPayload().config.densityPalette)).toBe('turbo');
    expect(await page.evaluate(() => window.Components.scatter.getPayload().config.preservePrismColors)).toBe(false);

    expect(summary.renderMode).toBe('canvas');
    expect(summary.canvasStrategy).toBe('indexed-sprite');
    expect(summary.indexedPoints).toBe(20000);
    expect(summary.nodeCount).toBeLessThan(10);
    expect(summary.colorModeDesired).toBe('auto');
    expect(summary.colorModeApplied).toBe('density');
    expect(summary.autoApplied).toBe('density');
    expect(summary.explicitDensityApplied).toBe('density');
    expect(summary.solidApplied).toBe('solid');
    expect(summary.collectLabelSet).toBe(false);
    expect(summary.useLargePointMode).toBe(true);
    expect(summary.labelCount).toBe(0);

    const beforeDraw = await collectCount(page, 'scatter.draw');
    await page.evaluate(() => {
      window.__GRAPHITIX_SCATTER_DISABLE_INDEXED_CANVAS_FAST_PATH = true;
      window.Components?.scatter?.draw?.({ reason: 'e2e-indexed-pixel-compare', viewOnly: true });
    });
    await waitForCountIncrease(page, 'scatter.draw', beforeDraw, 120000);
    await waitForScatterPointCanvas(page, 180000);

    const legacy = await page.evaluate(() => {
      const layer = document.querySelector('#scatterPage:not([hidden]) #scatterPlot svg [data-layer="points"]');
      const canvas = layer?.querySelector?.('foreignObject[data-point-renderer="canvas-preview"] canvas') || null;
      return {
        strategy: layer?.getAttribute?.('data-canvas-render-strategy') || null,
        width: canvas?.width || 0,
        height: canvas?.height || 0,
        dataUrl: canvas?.toDataURL?.('image/png') || ''
      };
    });

    expect(legacy.strategy).toBe('sprite');
    expect(legacy.width).toBe(summary.canvasWidth);
    expect(legacy.height).toBe(summary.canvasHeight);
    expect(legacy.dataUrl).toBe(summary.dataUrl);
  });

  test('a cancelled canvas frame releases its Scatter draw after switching tabs', async ({ page }) => {
    test.setTimeout(300000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: true });
    const tabA = (await getActiveWorkspaceTabMeta(page))?.id;
    expect(tabA).toBeTruthy();

    await page.evaluate(() => {
      const lifecycle = window.Shared.componentLifecycle;
      const hold = {
        originalSchedule: lifecycle.scheduleComponentFrame,
        originalRequestAnimationFrame: window.requestAnimationFrame,
        nextId: 1_000_000_000,
        captureNext: false,
        captured: null,
        pending: null
      };
      window.__scatterCanvasFrameHold = hold;
      window.requestAnimationFrame = callback => {
        if (hold.captureNext) {
          hold.captureNext = false;
          const id = ++hold.nextId;
          hold.pending = { id, callback };
          return id;
        }
        return hold.originalRequestAnimationFrame.call(window, callback);
      };
      lifecycle.scheduleComponentFrame = function scheduleComponentFrame(component, key, meta, callback, onStale) {
        if (key === 'scatter' && meta?.reason === 'scatter-canvas-bucket-frame' && !hold.captured) {
          hold.captureNext = true;
          const id = hold.originalSchedule.call(this, component, key, meta, callback, onStale);
          hold.captured = { tabId: meta.tabId, id };
          return id;
        }
        return hold.originalSchedule.call(this, component, key, meta, callback, onStale);
      };
    });

    try {
      const csvPath = path.resolve(__dirname, '../../__tests__/fixtures/scatter/v1/test-scatter.csv');
      await importDataFile(page, '#scatterFile', csvPath, { timeout: 180000 });
      await page.waitForFunction(() => window.__scatterCanvasFrameHold?.captured, null, { timeout: 180000 });
      const ownerAState = await page.evaluate(tabId => {
        const session = window.Components.scatter.__testHooks.getSession(tabId);
        return {
          frameTabId: window.__scatterCanvasFrameHold.captured.tabId,
          inProgress: session?.timers?.drawRuntime?.inProgress === true,
          dirty: session?.cache?.renderRuntime?.dataDirty === true,
          settledCursor: window.Shared.componentLifecycle.getLifecycleEventCursor()
        };
      }, tabA);
      expect(ownerAState).toMatchObject({ frameTabId: tabA, inProgress: true, dirty: true });

      await openComponentFromWelcome(page, { type: 'scatter', pageId: 'scatterPage' }, { first: false });
      const tabB = (await getActiveWorkspaceTabMeta(page))?.id;
      expect(tabB).toBeTruthy();
      expect(tabB).not.toBe(tabA);
      const ownerBBefore = await page.evaluate(tabId => {
        const tab = window.Main.session.workspaceState.tabs.find(item => item.id === tabId);
        const session = window.Components.scatter.__testHooks.getSession(tabId);
        const root = session?.root || session?.refs?.root || window.Shared.workspaceTabs.getMountedRoot(tab, 'scatter');
        return {
          payload: JSON.stringify(tab?.payload || null),
          table: JSON.stringify(session?.managers?.hot?.getData?.() || []),
          plot: root?.querySelector('#scatterPlot')?.innerHTML || ''
        };
      }, tabB);

      const settledEvent = await page.evaluate(({ tabId, afterCursor }) => (
        window.Shared.componentLifecycle.waitForLifecycleEvent({
          componentKey: 'scatter',
          tabId,
          action: 'draw-settled',
          afterCursor,
          timeoutMs: 8000
        })
      ), { tabId: tabA, afterCursor: ownerAState.settledCursor });
      expect(settledEvent.phase).toBe('cancelled');
      const ownerBAfter = await page.evaluate(tabId => {
        const tab = window.Main.session.workspaceState.tabs.find(item => item.id === tabId);
        const session = window.Components.scatter.__testHooks.getSession(tabId);
        const root = session?.root || session?.refs?.root || window.Shared.workspaceTabs.getMountedRoot(tab, 'scatter');
        return {
          payload: JSON.stringify(tab?.payload || null),
          table: JSON.stringify(session?.managers?.hot?.getData?.() || []),
          plot: root?.querySelector('#scatterPlot')?.innerHTML || '',
          activeTabId: window.Main.session.workspaceState.activeTabId
        };
      }, tabB);
      expect(ownerBAfter).toEqual({ ...ownerBBefore, activeTabId: tabB });
    } finally {
      await page.evaluate(() => {
        const hold = window.__scatterCanvasFrameHold;
        if (hold) {
          window.Shared.componentLifecycle.scheduleComponentFrame = hold.originalSchedule;
          window.requestAnimationFrame = hold.originalRequestAnimationFrame;
          window.__scatterCanvasFrameHold = null;
        }
      });
    }
  });
});
