const { selectReplicateMode, clickExampleButton } = require('../helpers/uiDriver');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForObservationWindow, waitForComponentOwnerReady } = require('../helpers/contractWaits');

async function waitForBoxIdle(page) {
  await page.waitForFunction(() => {
    const box = window.Components?.box;
    return !!document.querySelector('#boxPlot #boxSvg')
      && (!box?.isIdleForSnapshot || box.isIdleForSnapshot());
  }, null, { timeout: 20_000 });
}

test('Box live styles avoid exposed full-frame redraws', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
  await expect(page.locator('#boxPointMode')).toHaveValue('overlay');
  await clickExampleButton(page, 'box');
  await waitForBoxIdle(page);
  await expect(page.locator('#boxErrorMode')).toHaveValue('upper');
  const defaultBody = page.locator('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])').first();
  await expect(defaultBody).toHaveAttribute('fill', '#D1D1D1');
  await expect(defaultBody).toHaveAttribute('stroke', '#000000');
  // Body borders are drawn at twice the requested width and clipped inward.
  await expect(defaultBody).toHaveAttribute('data-inner-stroke-width', '1');
  const defaultPoint = page.locator('#boxSvg g[data-export-layer="box-points"][data-trace="1"] circle').first();
  await expect(defaultPoint).toHaveAttribute('fill', '#000000');
  await expect(defaultPoint).toHaveAttribute('stroke-width', '0');
  await expect(defaultPoint).toHaveAttribute('r', '3');
  for (const graphType of ['notched', 'violin', 'strip']) {
    await page.locator('#boxGraphType').selectOption(graphType);
    await waitForBoxIdle(page);
    await expect(defaultPoint).toHaveCSS('fill', 'rgb(0, 0, 0)');
    if (graphType !== 'strip') {
      await expect(defaultBody).toHaveCSS('stroke', 'rgb(0, 0, 0)');
      await expect(defaultBody).toHaveAttribute('data-inner-stroke-width', '1');
    }
  }
  await page.locator('#boxGraphType').selectOption('box');
  await waitForBoxIdle(page);
  await expect(defaultBody).toHaveCSS('stroke', 'rgb(0, 0, 0)');
  await expect(defaultBody).toHaveAttribute('data-inner-stroke-width', '1');

  await page.evaluate(() => {
    window.__boxTokenBeforeLiveStyle = Number(window.Components?.box?.__getState?.()?.drawToken) || 0;
  });
  await page.locator('#boxColorSchemeSelect').selectOption('grayscale');
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.();
    return Number(state?.drawToken || 0) === Number(window.__boxTokenBeforeLiveStyle || 0) + 1;
  }, null, { timeout: 20_000, polling: 'raf' });

  const drawTokenDelta = await page.evaluate(() =>
    (Number(window.Components?.box?.__getState?.()?.drawToken) || 0) - window.__boxTokenBeforeLiveStyle
  );
  expect(drawTokenDelta).toBe(1);

  await page.evaluate(() => {
    const plot = document.getElementById('boxPlot');
    window.__boxSvgMissingDuringViewRefresh = false;
    window.__boxViewRefreshObserver = new MutationObserver(() => {
      if(!plot.querySelector('#boxSvg')){
        window.__boxSvgMissingDuringViewRefresh = true;
      }
    });
    window.__boxViewRefreshObserver.observe(plot, { childList: true, subtree: true });
  });
  await page.locator('#boxPointMode').selectOption('overlay');
  await waitForBoxIdle(page);

  const exposedGap = await page.evaluate(() => {
    window.__boxViewRefreshObserver?.disconnect();
    return window.__boxSvgMissingDuringViewRefresh === true;
  });
  expect(exposedGap).toBe(false);
});

test('Box trace border stays independent and meets bar whiskers', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await page.locator('#boxGraphType').selectOption('bar');
  await page.locator('#boxPointMode').selectOption('overlay');
  await waitForBoxIdle(page);

  const traceBody = page.locator('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])');
  const tracePoints = page.locator('#boxSvg g[data-export-layer="box-points"][data-trace="1"] circle');
  const traceErrorBar = page.locator('#boxSvg [data-box-overlay-kind="bar-error"][data-trace="1"]');
  await expect(traceBody).toBeVisible();
  await expect(tracePoints.first()).toBeVisible();
  await expect(traceErrorBar).toBeVisible();
  const pointStrokeBefore = await tracePoints.first().getAttribute('stroke');
  const errorWidthBefore = await traceErrorBar.getAttribute('stroke-width');

  await traceBody.click();
  const traceControls = page.locator('.box-shape-controls');
  await expect(traceControls).toBeVisible();
  await traceControls.locator('.shared-border-style-chip').click();
  const picker = page.locator('.shared-color-picker[data-visible="1"]');
  const thicknessInput = picker.locator('input[aria-label="Border thickness"]');
  await thicknessInput.fill('10');
  await thicknessInput.press('Enter');
  const hexInput = picker.locator('.shared-color-picker__hex-input');
  await hexInput.fill('#0072B2');
  await hexInput.press('Enter');
  await waitForBoxIdle(page);

  await expect(traceBody).toHaveAttribute('stroke', '#0072b2');
  await expect.poll(() => tracePoints.first().getAttribute('stroke')).toBe(pointStrokeBefore);
  await expect(traceErrorBar).toHaveAttribute('stroke-width', errorWidthBefore);
  const seamGap = await page.evaluate(() => {
    const body = document.querySelector('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])');
    const error = document.querySelector('#boxSvg [data-box-overlay-kind="bar-error"][data-trace="1"]');
    const bodyBounds = body.getBBox();
    const errorBounds = error.getBBox();
    const errorWidth = Number(error.getAttribute('stroke-width'));
    const capExtension = error.getAttribute('stroke-linecap') === 'square' ? errorWidth / 2 : 0;
    const visibleBarTop = bodyBounds.y;
    const visibleWhiskerBottom = errorBounds.y + errorBounds.height + capExtension;
    return Math.abs(visibleBarTop - visibleWhiskerBottom);
  });
  expect(seamGap).toBeLessThanOrEqual(0.25);

  await page.locator('#boxFlipAxes').check();
  await waitForBoxIdle(page);
  const flippedSeamGap = await page.evaluate(() => {
    const body = document.querySelector('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])');
    const error = document.querySelector('#boxSvg [data-box-overlay-kind="bar-error"][data-trace="1"]');
    const bodyBounds = body.getBBox();
    const errorBounds = error.getBBox();
    const errorWidth = Number(error.getAttribute('stroke-width'));
    const capExtension = error.getAttribute('stroke-linecap') === 'square' ? errorWidth / 2 : 0;
    const visibleBarRight = bodyBounds.x + bodyBounds.width;
    const visibleWhiskerLeft = errorBounds.x - capExtension;
    return Math.abs(visibleBarRight - visibleWhiskerLeft);
  });
  expect(flippedSeamGap).toBeLessThanOrEqual(0.25);
});

test('Box trace and overlay borders use the same painted thickness', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await page.locator('#boxGraphType').selectOption('bar');
  await page.locator('#boxPointMode').selectOption('none');
  const settle = () => waitForComponentOwnerReady(page, 'box', { requirePublished: true, requireIdle: true });
  await settle();

  const setTraceWidth = async width => {
    await page.locator('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])').click();
    await page.locator('.box-shape-controls .shared-border-style-chip').click();
    const input = page.locator('.shared-color-picker[data-visible="1"] input[aria-label="Border thickness"]');
    await input.fill(String(width));
    await input.press('Enter');
    await page.keyboard.press('Escape');
    await settle();
  };
  const setOverlayWidth = async width => {
    await page.locator('.additional-line-controls-panel .shared-border-style-chip').click();
    const input = page.locator('.shared-color-picker[data-visible="1"] input[aria-label="Thickness"]');
    await input.fill(String(width));
    await input.press('Enter');
    await page.keyboard.press('Escape');
    await settle();
  };

  await setTraceWidth(2.5);
  await setOverlayWidth(2.5);

  const widths = await page.evaluate(() => {
    const body = document.querySelector('#boxSvg [data-box-shape="body"][data-trace="1"]:not([data-summary-line])');
    const overlay = document.querySelector('#boxSvg [data-box-overlay-kind="bar-error"][data-trace="1"]');
    const innerClipId = body?.getAttribute('data-inner-stroke-clip');
    const innerClip = innerClipId ? document.getElementById(innerClipId) : null;
    const railClip = document.querySelector('#boxSvg clipPath[data-box-plot-area="1"]');
    return {
      traceSemanticWidth: window.Shared.svgGeometry.getStrokeWidth(body),
      traceRenderedWidth: Number(body?.getAttribute('stroke-width')),
      traceClip: body?.getAttribute('clip-path'),
      innerClipUrl: innerClipId ? `url(#${innerClipId})` : null,
      innerClipRail: innerClip?.firstElementChild?.getAttribute('clip-path') || null,
      dataLayerClip: document.querySelector('#boxSvg g[data-layer="box-data"]')?.getAttribute('clip-path') || null,
      railClipUrl: railClip?.id ? `url(#${railClip.id})` : null,
      overlayWidth: Number(overlay?.getAttribute('stroke-width'))
    };
  });

  expect(widths.traceSemanticWidth).toBe(2.5);
  expect(widths.traceRenderedWidth).toBe(5);
  expect(widths.overlayWidth).toBe(2.5);
  expect(widths.traceClip).toBe(widths.innerClipUrl);
  expect(widths.innerClipRail || widths.dataLayerClip).toBe(widths.railClipUrl);
});

test('Box grouped formatting scopes trace styles to the selected series', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await selectReplicateMode(page, 'box', 'grouped');
  await clickExampleButton(page, 'box');
  await page.locator('#boxGraphType').selectOption('bar');
  await page.locator('#boxShowLegend').check();
  await waitForBoxIdle(page);

  const groupPair = await page.evaluate(() => {
    const traces = window.Components?.box?.__getState?.()?.cachedDrawInput?.traces || [];
    const groups = new Map();
    traces.forEach((trace, index) => {
      const name = String(trace?.groupName || '');
      if(!name){ return; }
      if(!groups.has(name)){ groups.set(name, []); }
      groups.get(name).push(index);
    });
    const entries = Array.from(groups.entries());
    const pair = entries.find(([, indices]) => indices.length > 1);
    return pair ? {
      name: pair[0],
      indices: pair[1].slice(0, 2),
      groupIndex: entries.findIndex(([name]) => name === pair[0])
    } : null;
  });
  expect(groupPair).not.toBeNull();

  const bodyForTrace = index => page.locator(
    `#boxSvg [data-box-shape="body"][data-trace="${index}"]:not([data-summary-line])`
  ).first();
  await bodyForTrace(groupPair.indices[0]).click();
  const controls = page.locator('.box-shape-controls');
  await expect(controls).toBeVisible();
  const traceScope = controls.locator('select').first();
  const traceScopeOptions = await traceScope.locator('option').evaluateAll(options => options.map(option => ({
    value: option.value,
    label: option.textContent?.trim() || '',
    scopeKind: option.dataset.scopeKind || ''
  })));
  expect(traceScopeOptions[0]).toEqual({ value: 'global', label: 'Global', scopeKind: '' });
  expect(traceScopeOptions.slice(1).length).toBeGreaterThan(0);
  expect(traceScopeOptions.slice(1).every(option => option.value.startsWith('group::') && option.scopeKind === 'group')).toBe(true);
  expect(traceScopeOptions.some(option => option.value === 'trace')).toBe(false);
  await expect(traceScope).toHaveValue(`group::${groupPair.groupIndex}`);
  const overlayScope = page.locator('.additional-line-controls-panel__field--scope select').first();
  await expect(overlayScope).toBeVisible();
  await expect(overlayScope).toHaveValue(`group::${groupPair.groupIndex}`);
  const overlayScopeOptions = await overlayScope.locator('option').evaluateAll(options => options.map(option => option.value));
  expect(overlayScopeOptions.slice(1).every(value => value.startsWith('group::'))).toBe(true);
  await controls.locator('.shared-border-style-chip').click();
  const picker = page.locator('.shared-color-picker[data-visible="1"]');
  await picker.locator('input[aria-label="Border thickness"]').fill('4.5');
  await picker.locator('input[aria-label="Border thickness"]').press('Enter');
  await waitForBoxIdle(page);

  const selectedGroupWidths = await page.locator(
    `#boxSvg [data-box-shape="body"][data-group-index="${groupPair.groupIndex}"]:not([data-summary-line="1"])`
  ).evaluateAll(nodes => nodes.map(node => window.Shared.svgGeometry.getStrokeWidth(node)));
  expect(selectedGroupWidths.length).toBeGreaterThan(1);
  expect(selectedGroupWidths.every(width => width === 4.5)).toBe(true);

  await controls.locator('.shared-fill-style-chip').click();
  const fillPicker = page.locator('.shared-color-picker[data-visible="1"]');
  await fillPicker.locator('.shared-color-picker__hex-input').fill('#00aa55');
  await fillPicker.locator('.shared-color-picker__hex-input').press('Enter');
  await waitForBoxIdle(page);

  const selectedGroupFills = await page.locator(
    `#boxSvg [data-box-shape="body"][data-group-index="${groupPair.groupIndex}"]:not([data-summary-line="1"])`
  ).evaluateAll(nodes => nodes.map(node => node.getAttribute('fill')));
  expect(selectedGroupFills.length).toBeGreaterThan(1);
  expect(selectedGroupFills.every(fill => String(fill || '').toLowerCase() === '#00aa55')).toBe(true);

  const uniformLegendWidths = await page.locator(
    '#boxSvg [data-legend-viewport-content="true"] [data-legend-swatch="1"]'
  ).evaluateAll(nodes => nodes.map(node => window.Shared.svgGeometry.getStrokeWidth(node)));
  expect(uniformLegendWidths.length).toBeGreaterThan(0);
  expect(uniformLegendWidths[groupPair.groupIndex]).toBe(4.5);
});

test('Box palette and color-mode changes preserve the active graph type', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await waitForBoxIdle(page);
  await page.locator('#boxGraphType').selectOption('bar');
  await waitForBoxIdle(page);

  await page.evaluate(() => {
    const tab = window.Main?.session?.getActiveTab?.() || window.Main?.tabs?.getActiveTab?.();
    if (!tab?.payload?.config) {
      throw new Error('Active Box payload is unavailable.');
    }
    // Models a stale archive snapshot arriving while the live owner is Bar.
    tab.payload.config.graphType = 'strip';
  });

  await page.locator('#boxColorSchemeSelect').selectOption('scientific');
  await waitForBoxIdle(page);
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');

  await page.locator('#boxColorIndividual').check();
  await waitForBoxIdle(page);
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
  await expect(page.locator('#boxSvg [data-box-overlay-kind="bar-error"]')).toHaveCount(6);

  const persistedGraphType = await page.evaluate(() => {
    const tab = window.Main?.session?.getActiveTab?.() || window.Main?.tabs?.getActiveTab?.();
    return tab?.payload?.config?.graphType || null;
  });
  expect(persistedGraphType).toBe('bar');
});

test('Box palette changes keep median overlays visible in box variants', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await waitForBoxIdle(page);

  for (const graphType of ['box', 'notched', 'violin']) {
    await page.locator('#boxGraphType').selectOption(graphType);
    await page.locator('#boxPointMode').selectOption('none');
    await waitForBoxIdle(page);
    await page.locator('#boxColorSchemeSelect').selectOption('grayscale');
    await waitForBoxIdle(page);
    await page.locator('#boxColorSchemeSelect').selectOption('scientific');
    await waitForBoxIdle(page);

    const result = await page.evaluate(currentGraphType => {
      const svg = document.querySelector('#boxPlot #boxSvg');
      if (!svg) {
        return { medianCount: 0, sameAsBodyCount: 0 };
      }
      const bodyByTrace = new Map(
        Array.from(svg.querySelectorAll('[data-box-shape="body"][data-trace]:not([data-summary-line="1"])'))
          .filter(node => node.getAttribute('data-box-violin-density') === '1' || node.tagName.toLowerCase() === 'rect')
          .map(node => [node.getAttribute('data-trace'), node.getAttribute('fill')])
      );
      const medians = currentGraphType === 'violin'
        ? Array.from(svg.querySelectorAll('line[data-box-shape="body"][data-trace]'))
            .filter(node => node.getAttribute('y1') === node.getAttribute('y2'))
        : Array.from(svg.querySelectorAll(`[data-box-overlay-kind="${currentGraphType}-median"][data-trace]`));
      return {
        medianCount: medians.length,
        sameAsBodyCount: medians.filter(node => node.getAttribute('stroke') === bodyByTrace.get(node.getAttribute('data-trace'))).length,
        paints: medians.slice(0, 2).map(node => ({
          stroke: node.getAttribute('stroke'),
          body: bodyByTrace.get(node.getAttribute('data-trace'))
        }))
      };
    }, graphType);

    expect(result, `${graphType} median paint`).toMatchObject({ medianCount: 6, sameAsBodyCount: 0 });
  }
});

test('Violin defaults to opaque fill and keeps inset styling after dataset reorder', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await waitForBoxIdle(page);
  await page.locator('#boxGraphType').selectOption('box');
  await waitForBoxIdle(page);
  const boxOpacity = await page.locator('#boxSvg [data-box-shape="body"][data-trace="0"]')
    .first().evaluate(node => ({
      fillOpacity: node.getAttribute('fill-opacity'),
      computedFillOpacity: getComputedStyle(node).fillOpacity
    }));
  expect(boxOpacity).toEqual({ fillOpacity: null, computedFillOpacity: '1' });
  await page.locator('#boxGraphType').selectOption('violin');
  await page.locator('#boxPointMode').selectOption('none');
  await waitForBoxIdle(page);
  const violinOpacity = await page.locator('#boxSvg path[data-box-violin-density="1"][data-trace="0"]')
    .evaluateAll(nodes => nodes.map(node => ({
      fillOpacity: node.getAttribute('fill-opacity'),
      computedFillOpacity: getComputedStyle(node).fillOpacity
    })));
  expect(violinOpacity.length).toBeGreaterThan(0);
  expect(violinOpacity.every(style => style.fillOpacity === null && style.computedFillOpacity === '1')).toBe(true);
  await page.locator('#boxColorSchemeSelect').selectOption('grayscale');
  await waitForBoxIdle(page);
  await page.locator('#boxColorSchemeSelect').selectOption('soft');
  await waitForBoxIdle(page);

  const inspectViolinStyles = () => page.evaluate(() => {
    const svg = document.querySelector('#boxPlot #boxSvg');
    const firstTrace = svg?.querySelector('path[data-box-violin-density="1"][data-trace="0"]');
    const traceShapes = firstTrace
      ? Array.from(svg.querySelectorAll('[data-box-shape="body"][data-trace="0"]'))
      : [];
    const inset = traceShapes.find(node => node.tagName.toLowerCase() === 'rect');
    const median = traceShapes.find(node => node.tagName.toLowerCase() === 'line'
      && node.getAttribute('y1') === node.getAttribute('y2'));
    return {
      bodyFill: firstTrace?.getAttribute('fill') || null,
      insetFill: inset?.getAttribute('fill') || null,
      medianStroke: median?.getAttribute('stroke') || null
    };
  });

  const before = await inspectViolinStyles();
  expect(before.insetFill).toBe('#fff');

  const originalHeaderRow = await page.evaluate(() => {
    const state = window.Components?.box?.__getState?.();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    const data = hot?.getData?.() || [];
    return Array.isArray(data[0]) ? data[0].slice(0, 6) : [];
  });
  const dragDispatched = await page.evaluate(async () => {
    const handle = document.querySelector('#hot .ag-header-cell[col-id="c0"] .hot-col-drag-handle');
    const target = document.querySelector('#hot .ag-header-cell[col-id="c1"]');
    if(!handle || !target){
      return false;
    }
    const rect = target.getBoundingClientRect();
    handle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      clientX: rect.left,
      clientY: rect.top + Math.max(8, rect.height / 2)
    }));
    target.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      clientX: rect.left + Math.max(8, rect.width * 0.75),
      clientY: rect.top + Math.max(8, rect.height / 2)
    }));
    await new Promise(resolve => requestAnimationFrame(resolve));
    window.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true,
      cancelable: true,
      button: 0
    }));
    return true;
  });
  expect(dragDispatched).toBe(true);
  await expect.poll(async () => page.evaluate(() => {
    const state = window.Components?.box?.__getState?.();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    const data = hot?.getData?.() || [];
    return Array.isArray(data[0]) ? data[0].slice(0, 6) : [];
  }), { timeout: 15_000, intervals: [100, 200, 400] }).not.toEqual(originalHeaderRow);
  await waitForBoxIdle(page);

  const after = await inspectViolinStyles();
  expect(after.insetFill).toBe('#fff');
  expect(after.insetFill).toBe(before.insetFill);
  expect(after.medianStroke).not.toBe(after.bodyFill);
});

test('Box Density samples updates only the violin layer', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await page.locator('#boxGraphType').selectOption('violin');
  await page.locator('#boxPointMode').selectOption('none');
  await waitForBoxIdle(page);

  await page.evaluate(() => {
    const svg = document.querySelector('#boxPlot #boxSvg');
    window.__boxViolinSvg = svg;
    window.__boxViolinPathBefore = svg?.querySelector('path[data-box-violin-density="1"]')?.getAttribute('d') || '';
    window.__boxViolinTokenBefore = Number(window.Components?.box?.__getState?.()?.drawToken) || 0;
  });
  await page.locator('#boxViolinSamples').evaluate(input => {
    input.value = '160';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(async () => page.evaluate(() => {
    const svg = document.querySelector('#boxPlot #boxSvg');
    const path = svg?.querySelector('path[data-box-violin-density="1"]');
    return !!path && path.getAttribute('d') !== window.__boxViolinPathBefore;
  }), { timeout: 20_000 }).toBe(true);

  const result = await page.evaluate(() => {
    const svg = document.querySelector('#boxPlot #boxSvg');
    const path = svg?.querySelector('path[data-box-violin-density="1"]');
    return {
      sameSvg: svg === window.__boxViolinSvg,
      pathChanged: !!path && path.getAttribute('d') !== window.__boxViolinPathBefore,
      drawTokenDelta: (Number(window.Components?.box?.__getState?.()?.drawToken) || 0) - window.__boxViolinTokenBefore
    };
  });
  expect(result).toEqual({ sameSvg: true, pathChanged: true, drawTokenDelta: 0 });
});

test('Box worker statistics publishes default pairwise annotations immediately', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await page.locator('#boxGraphType').selectOption('box');
  await page.locator('#boxPointMode').selectOption('none');
  await page.evaluate(async () => {
    const box = window.Components?.box;
    const state = box?.__getState?.();
    const hot = state?.ensureHotForActiveTab?.() || state?.hot;
    if (!box || !hot || typeof hot.loadData !== 'function') {
      throw new Error('Box table is unavailable');
    }
    const rows = [['Control', 'Treatment']];
    for (let index = 0; index < 4_000; index += 1) {
      rows.push([index % 19, 50 + (index % 23)]);
    }
    hot.loadData(rows, { source: 'e2e-box-worker-significance', recordUndo: false });
    const workers = window.Shared?.Workers;
    if (workers && typeof workers.runTask === 'function' && !workers.__boxSignificanceRunTask) {
      workers.__boxSignificanceRunTask = workers.runTask;
      workers.runTask = function workerSignificanceProbe(task) {
        if (task?.action === 'box-stats') {
          window.__boxSignificanceWorkerUsed = true;
        }
        return workers.__boxSignificanceRunTask.apply(this, arguments);
      };
    }
  });
  await page.waitForFunction(() => {
    const traces = window.Components?.box?.__getState?.()?.cachedDrawInput?.traces || [];
    return traces.reduce((count, trace) => count + (trace?.rawY?.length || 0), 0) >= 8_000;
  }, null, { timeout: 30_000 });
  await waitForBoxIdle(page);

  const conditionInputs = page.locator('.stats-conditions-checkboxes input[type="checkbox"]');
  const conditionCount = await conditionInputs.count();
  for (let index = 0; index < conditionCount; index += 1) {
    if (index < 2) {
      await conditionInputs.nth(index).check();
    } else {
      await conditionInputs.nth(index).uncheck();
    }
  }
  await waitForBoxIdle(page);

  const significanceToggle = page.locator('#boxShowSignificance');
  await expect(significanceToggle).not.toBeChecked();
  await page.locator('#boxComputeStats').click();
  await expect(significanceToggle).toBeChecked({ timeout: 20_000 });
  await page.waitForFunction(() => {
    const state = window.Components?.box?.__getState?.() || null;
    return state?.statsComputationPending !== true
      && Number(state?.statsLastRunVersion) > 0
      && Number(state?.statsLastRunVersion) === Number(state?.statsContextVersion);
  }, null, { timeout: 30_000 });
  await waitForObservationWindow(page, 2_000, {
    label: 'Box worker statistics delayed-render window'
  });

  const result = await page.evaluate(() => {
    const box = window.Components?.box;
    const state = box?.__getState?.() || null;
    const svg = document.querySelector('#boxPlot #boxSvg');
    const annotationLayer = svg?.querySelector('[data-box-significance-layer="1"]');
    const annotationBounds = annotationLayer?.getBBox?.() || null;
    const viewBox = svg?.viewBox?.baseVal || null;
    return {
      idle: !box?.isIdleForSnapshot || box.isIdleForSnapshot(),
      annotationCount: svg?.querySelectorAll('.box-significance-annotation').length || 0,
      annotationsInsideViewport: !!annotationBounds && !!viewBox
        && annotationBounds.x >= viewBox.x - 1
        && annotationBounds.y >= viewBox.y - 1
        && annotationBounds.x + annotationBounds.width <= viewBox.x + viewBox.width + 1
        && annotationBounds.y + annotationBounds.height <= viewBox.y + viewBox.height + 1,
      statsCurrent: Number(state?.statsLastRunVersion) > 0
        && Number(state?.statsLastRunVersion) === Number(state?.statsContextVersion),
      workerUsed: window.__boxSignificanceWorkerUsed === true,
      showSignificanceBars: state?.showSignificanceBars === true,
      modelMode: state?.statsLastAnnotationModel?.mode || null,
      modelPairCount: state?.statsLastAnnotationModel?.pairs?.length || 0,
      contextGeometryReady: state?.statsContext?.svg === svg
        && typeof state?.statsContext?.helpers?.categoryCenter === 'function'
        && typeof state?.statsContext?.helpers?.valueToCoord === 'function'
    };
  });
  expect(result.idle).toBe(true);
  expect(result.annotationCount, JSON.stringify(result)).toBeGreaterThan(0);
  expect(result.annotationsInsideViewport).toBe(true);
  expect(result.statsCurrent).toBe(true);
  expect(result.workerUsed).toBe(true);
  expect(result.showSignificanceBars).toBe(true);
  expect(result.modelMode).toBe('single');
  expect(result.modelPairCount).toBeGreaterThan(0);
  expect(result.contextGeometryReady).toBe(true);
});
