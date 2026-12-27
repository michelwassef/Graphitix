const { selectReplicateMode, activateToolbarSection } = require('../helpers/uiDriver');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

async function waitForSeriesPath(page) {
  await page.waitForFunction(
    () => document.querySelectorAll('#linePlot path[data-line-style-role="line"]').length > 0,
    null,
    { timeout: 20_000 }
  );
}

async function clickSeriesPath(page) {
  const clicked = await page.evaluate(() => {
    const path = document.querySelector('#linePlot path[data-line-style-role="line"]');
    if (!path) {
      return false;
    }
    path.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return true;
  });
  expect(clicked).toBe(true);
}

async function loadLineExampleForFormat(page, tableFormat) {
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true });
  await selectReplicateMode(page, 'line', tableFormat);
  await clickExpectedExampleButton(page, 'lineLoadExample');
  await waitForSeriesPath(page);
}

test('single-replicate Line keeps the grouped uncertainty toolbar hidden', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await loadLineExampleForFormat(page, 'single');

  const toolbarPanel = page.locator(
    '.font-toolbar-host[data-font-toolbar-scope="line"] .line-uncertainty-inline-panel'
  );
  await clickSeriesPath(page);
  await expect(toolbarPanel).toBeHidden();
  await expect(page.locator('[data-xy-uncertainty-controls]:visible')).toHaveCount(0);
  const connect = page.getByRole('checkbox', { name: /^Connect points for / });
  const disconnected = page.locator('#linePlot path[data-line-connection="disconnected"]');
  await expect(connect).toBeChecked();
  await connect.uncheck();
  await expect(disconnected).toHaveCount(1);
  expect(await page.evaluate(() => window.Shared?.undoManager?.undo?.() === true)).toBe(true);
  await expect(disconnected).toHaveCount(0);
  expect(issues.critical).toEqual([]);
});

test('grouped Line uncertainty toolbar switches between identical-SD error bars and shaded bands', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);

  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  // Load the grouped example directly. Do not round-trip this populated grid
  // through single mode: changing replicate format is a real data transformation
  // (grouped -> single reduces the replicate columns), so switching it back cannot
  // be used as a harmless visibility probe for grouped uncertainty rendering.
  await loadLineExampleForFormat(page, 'grouped');

  const legacyBorderFieldset = page.locator('#lineGraphPanel fieldset').filter({
    has: page.locator('legend', { hasText: 'Border' })
  });
  await expect(legacyBorderFieldset).toHaveCount(0);

  const toolbarPanel = page.locator(
    '.font-toolbar-host[data-font-toolbar-scope="line"] .line-uncertainty-inline-panel'
  );

  await clickSeriesPath(page);
  await expect(toolbarPanel).toBeVisible();
  expect(await page.locator('.workspace-toolbar__panel--additional-line:visible').evaluate(node => ({
    hidden: node.hidden,
    inlineDisplay: node.style.display,
    display: getComputedStyle(node).display
  }))).toEqual({ hidden: false, inlineDisplay: '', display: 'grid' });
  await expect(toolbarPanel.locator('.additional-line-controls-panel__title')).toHaveText('Uncertainty style');
  await expect(toolbarPanel.getByRole('combobox',{name:'Uncertainty type'})).toHaveCount(0);
  const graphPanel = page.locator('[data-xy-uncertainty-controls]:visible');
  await expect(graphPanel).toBeVisible();

  const modeSelect = graphPanel.locator('select[aria-label="Uncertainty display"]');
  const thicknessInput = toolbarPanel.locator('input[aria-label="Error bar thickness"]');
  const thicknessField = thicknessInput.locator('xpath=ancestor::*[contains(@class,"additional-line-controls-panel__field")][1]');
  const transparencyField = toolbarPanel.locator('.additional-line-controls-panel__field--transparency');
  const transparencyInput = transparencyField.locator('input[type="range"]');
  const transparencyValue = transparencyField.locator('.additional-line-controls-panel__range-value');
  const backingWidth = page.locator('#lineErrorBarWidth');
  const backingMode = page.locator('#lineUncertaintyDisplay');
  const backingTransparency = page.locator('#lineUncertaintyBandTransparency');

  await expect(modeSelect).toHaveValue('bars');
  await expect(backingMode).toHaveValue('bars');
  const metric = graphPanel.getByRole('combobox', { name: 'Uncertainty type' });
  await expect(metric).toHaveValue('sd');
  await metric.selectOption('sem');
  await expect.poll(() => page.evaluate(() => Components.line.getPayload().config.uncertaintyMetric)).toBe('sem');
  await expect(page.locator('#linePlot svg')).toHaveAttribute('data-line-uncertainty-metric', 'sem');
  expect(await page.evaluate(() => Shared.undoManager.undo())).toBe(true);
  await expect(metric).toHaveValue('sd');
  await expect(page.locator('#linePlot svg')).toHaveAttribute('data-line-uncertainty-metric', 'sd');
  expect(await page.evaluate(() => Shared.undoManager.redo())).toBe(true);
  await expect(metric).toHaveValue('sem');
  expect(await page.evaluate(() => Shared.undoManager.undo())).toBe(true);
  await expect(metric).toHaveValue('sd');
  await expect(thicknessField).toBeVisible();
  await expect(transparencyField).toBeHidden();
  await expect(page.locator('#linePlot [data-line-error-bar="1"]')).not.toHaveCount(0);
  await expect(page.locator('#linePlot [data-line-uncertainty-band="1"]')).toHaveCount(0);

  const barsPresentationGeometry = await page.evaluate(() => ({
    seriesPaths: Array.from(document.querySelectorAll('#linePlot path[data-line-style-role="line"]')).map(path => path.getAttribute('d') || ''),
    xTicks: Array.from(document.querySelectorAll('#linePlot text[data-font-role="xTick"]')).map(node => node.textContent || ''),
    yTicks: Array.from(document.querySelectorAll('#linePlot text[data-font-role="yTick"]')).map(node => node.textContent || '')
  }));

  await page.evaluate(() => window.Shared?.undoManager?.clear?.({ all: false, reason: 'e2e-line-uncertainty-width' }));
  await thicknessInput.fill('4');
  await thicknessInput.dispatchEvent('change');
  await expect(backingWidth).toHaveValue('4');
  expect(await page.evaluate(() => window.Shared?.undoManager?.canUndo?.() === true)).toBe(true);
  expect(await page.evaluate(() => window.Shared?.undoManager?.undo?.() === true)).toBe(true);
  await expect(backingWidth).toHaveValue('2');
  await expect(thicknessInput).toHaveValue('2');
  expect(await page.evaluate(() => window.Shared?.undoManager?.redo?.() === true)).toBe(true);
  await expect(backingWidth).toHaveValue('4');
  await expect(thicknessInput).toHaveValue('4');

  await page.evaluate(() => window.Shared?.undoManager?.clear?.({ all: false, reason: 'e2e-line-uncertainty-mode' }));
  await modeSelect.selectOption('band');
  await expect(backingMode).toHaveValue('band');
  expect(await page.evaluate(() => window.Shared?.undoManager?.canUndo?.() === true)).toBe(true);
  expect(await page.evaluate(() => window.Shared?.undoManager?.undo?.() === true)).toBe(true);
  await expect(backingMode).toHaveValue('bars');
  await expect(modeSelect).toHaveValue('bars');
  await expect(page.locator('#linePlot [data-line-error-bar="1"]')).not.toHaveCount(0);
  expect(await page.evaluate(() => window.Shared?.undoManager?.redo?.() === true)).toBe(true);
  await expect(backingMode).toHaveValue('band');
  await expect(modeSelect).toHaveValue('band');
  await expect(metric).toBeVisible();
  await expect(metric).toHaveValue('sd');
  await expect(thicknessField).toBeHidden();
  await expect(transparencyField).toBeVisible();
  await expect(transparencyInput).toHaveValue('80');
  await expect(transparencyValue).toHaveText('80%');
  await expect(page.locator('#linePlot [data-line-error-bar="1"]')).toHaveCount(0);
  await expect(page.locator('#linePlot [data-line-uncertainty-band="1"]')).not.toHaveCount(0);

  const bandLayerContract = await page.evaluate(() => {
    const svg = document.querySelector('#linePlot svg');
    const layer = svg?.querySelector('[data-layer="line-uncertainty-bands"]') || null;
    const bands = Array.from(svg?.querySelectorAll('path[data-line-uncertainty-band="1"]') || []);
    const dataLines = Array.from(svg?.querySelectorAll('path[data-line-style-role="line"]') || []);
    return {
      hasLayer: !!layer,
      bandCount: bands.length,
      bandsUseDedicatedIdentity: bands.every(path => (
        !path.hasAttribute('data-series')
        && String(path.dataset?.lineUncertaintySeries || '').trim() !== ''
      )),
      layerPrecedesEveryDataLine: !!layer && dataLines.length > 0 && dataLines.every(path => (
        (layer.compareDocumentPosition(path) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      ))
    };
  });
  expect(bandLayerContract).toEqual({
    hasLayer: true,
    bandCount: expect.any(Number),
    bandsUseDedicatedIdentity: true,
    layerPrecedesEveryDataLine: true
  });
  expect(bandLayerContract.bandCount).toBeGreaterThan(0);

  const bandPresentationGeometry = await page.evaluate(() => ({
    seriesPaths: Array.from(document.querySelectorAll('#linePlot path[data-line-style-role="line"]')).map(path => path.getAttribute('d') || ''),
    xTicks: Array.from(document.querySelectorAll('#linePlot text[data-font-role="xTick"]')).map(node => node.textContent || ''),
    yTicks: Array.from(document.querySelectorAll('#linePlot text[data-font-role="yTick"]')).map(node => node.textContent || '')
  }));
  expect(bandPresentationGeometry).toEqual(barsPresentationGeometry);

  await page.evaluate(() => window.Shared?.undoManager?.clear?.({ all: false, reason: 'e2e-line-uncertainty-transparency' }));
  await transparencyInput.evaluate(input => {
    input.value = '65';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(backingTransparency).toHaveValue('65');
  await expect(transparencyValue).toHaveText('65%');
  expect(await page.evaluate(() => window.Shared?.undoManager?.canUndo?.() === true)).toBe(true);
  expect(await page.evaluate(() => window.Shared?.undoManager?.undo?.() === true)).toBe(true);
  await expect(backingTransparency).toHaveValue('80');
  await expect(transparencyInput).toHaveValue('80');
  await expect(transparencyValue).toHaveText('80%');
  expect(await page.evaluate(() => window.Shared?.undoManager?.redo?.() === true)).toBe(true);
  await expect(backingTransparency).toHaveValue('65');
  await expect(transparencyInput).toHaveValue('65');
  await expect(transparencyValue).toHaveText('65%');
  await page.waitForFunction(() => {
    const band = document.querySelector('#linePlot [data-line-uncertainty-band="1"]');
    const opacity = Number(band?.getAttribute('fill-opacity'));
    return Number.isFinite(opacity) && opacity > 0.34 && opacity < 0.36;
  }, null, { timeout: 20_000 });

  const payload = await page.evaluate(() => window.Components?.line?.getPayload?.() || null);
  expect(payload?.config?.uncertaintyDisplay).toBe('band');
  expect(payload?.config?.uncertaintyBandTransparency).toBe('65');
  expect(payload?.config?.errorBarWidth).toBe('4');

  await modeSelect.selectOption('bars');
  await expect(backingMode).toHaveValue('bars');
  await expect(page.locator('#linePlot [data-line-error-bar="1"]')).not.toHaveCount(0);
  await expect(page.locator('#linePlot [data-line-uncertainty-band="1"]')).toHaveCount(0);

  const additionalLinePanel = page.locator(
    '.workspace-toolbar__panel--additional-line[role="toolbar"][aria-label="Additional line controls"]'
  );
  await expect(additionalLinePanel).toHaveAttribute('data-open', '1');
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' });
  await expect(additionalLinePanel).toBeHidden();

  expect(issues.critical).toEqual([]);
});


test('Line viewport admission refusal retains the committed Cartesian scene', async ({ page }, testInfo) => {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/index.html');
  await loadLineExampleForFormat(page, 'single');
  await activateToolbarSection(page, 'line', 'Format');
  await waitForComponentOwnerReady(page, 'line', {
    requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  const read = () => page.evaluate(() => {
    const plot = document.querySelector('#linePage:not([hidden]) #linePlot');
    const svg = plot.querySelector('#lineSvg');
    const box = plot.closest('.svgbox');
    return { sameScene: svg === window.__lineBeforeViewportRefusal,
      oldConnected: window.__lineBeforeViewportRefusal.isConnected,
      scene: { complete: svg.dataset.cartesianLayoutComplete,
        axisX: svg.dataset.cartesianAxisLengthX, axisY: svg.dataset.cartesianAxisLengthY,
        generation: svg.dataset.cartesianLayoutGeneration },
      box: { generation: box.dataset.cartesianLayoutGeneration,
        width: box.dataset.graphWidthPx, height: box.dataset.graphHeightPx },
      fontMetadata: Object.fromEntries(Object.entries(box.dataset).filter(([key]) => /^(font|resizerFont|resizerRendered.*StyleScale)/.test(key))),
      fontControlMetadata: { ...document.querySelector('#linePage:not([hidden]) #lineFontSize').dataset },
      fontLabel: document.querySelector('#linePage:not([hidden]) #lineFontSizeVal').textContent,
      plotViewport: plot.dataset.graphContentViewport || null,
      plotStyle: plot.style.cssText };
  });
  await page.evaluate(() => {
    window.__lineBeforeViewportRefusal = document.querySelector('#lineSvg');
    window.__lineViewportRefusalCount = 0;
    const chartStyle = Shared.chartStyle;
    const prepareFont = chartStyle.prepareScaledFontSize;
    const publishFont = chartStyle.publishPreparedFontSize;
    const target = document.querySelector('#lineSvg').closest('.svgbox');
    const candidates = new WeakSet();
    window.__lineFontAdmission = { prepared: 0, published: 0 };
    chartStyle.prepareScaledFontSize = function (options) {
      const info = prepareFont.call(this, options);
      if(options.svgBox === target){
        candidates.add(info);
        window.__lineFontAdmission.prepared++;
      }
      return info;
    };
    chartStyle.publishPreparedFontSize = function (info, label) {
      if(candidates.has(info)) window.__lineFontAdmission.published++;
      return publishFont.call(this, info, label);
    };
    const original = Shared.cartesianLayout.publishCartesianLayout;
    Shared.cartesianLayout.publishCartesianLayout = function (target, plan, context) {
      if (context?.component === 'line' && typeof context.presentation?.prepare === 'function') {
        return original.call(this, target, plan, { ...context, presentation: { ...context.presentation, prepare: () => {
          window.__lineViewportRefusalCount++;
          return null;
        } } });
      }
      return original.call(this, target, plan, context);
    };
  });
  const before = await read();
  expect(before.sameScene).toBe(true);
  expect(before.scene.complete).toBe('true');
  const origin = page.getByRole('combobox', { name: 'Origin', exact: true });
  await expect(origin).toBeVisible();
  await origin.selectOption({ label: 'Zero' });
  await expect.poll(() => page.evaluate(() => window.__lineViewportRefusalCount)).toBeGreaterThan(0);
  await page.waitForFunction(() => Components.line.isIdleForSnapshot() === true);
  const after = await read();
  const fontAdmission = await page.evaluate(() => window.__lineFontAdmission);
  await testInfo.attach('line-viewport-refusal-endpoints', { body: JSON.stringify({ before, after, fontAdmission }), contentType: 'application/json' });
  expect(after).toEqual(before);
  expect(fontAdmission.prepared).toBeGreaterThan(0);
  expect(fontAdmission.published).toBe(0);
});


test('new Line owner has a canonical blank payload before its first format edit', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' }, { first: true });
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  const read = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const live = Main.components.registry.line.getPayload({ tab, tabId: tab.id, reason: 'blank-owner-witness' });
    return { id: tab.id, payload: tab.payload, live, signature: tab.payloadSignature,
      checkpoint: Main.session.workspaceState.loadedWorkspaces[tab.id]?.payloadSignature,
      revision: tab.userRevision };
  });
  const first = await read();
  expect(first.payload).not.toBeNull();
  expect(first.payload.type).toBe('line');
  expect(first.payload.data).toEqual(first.live.data);
  expect(first.payload.config).toEqual(first.live.config);
  expect(first.signature).toBeTruthy();
  expect(first.checkpoint).toBe(first.signature);
  await openComponentFromWelcome(page, { type: 'line', pageId: 'linePage' });
  await waitForComponentOwnerReady(page, 'line', { requireMountedRoot: true, requireIdle: true });
  const second = await read();
  expect(second.id).not.toBe(first.id);
  expect(second.payload).not.toBeNull();
  expect(second.payload.data).toEqual(second.live.data);
  expect(second.payload.config).toEqual(second.live.config);
  expect(second.checkpoint).toBe(second.signature);
  const peer = await page.evaluate(id => Main.session.workspaceState.tabs.find(tab => tab.id === id).payload, first.id);
  expect(peer).toEqual(first.payload);
});
