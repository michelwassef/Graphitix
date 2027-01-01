const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { test, expect } = require('@playwright/test');
const {
  openComponentFromWelcome,
  clickExpectedExampleButton
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

async function getHeatmapDrawPerf(page) {
  return page.evaluate(() => {
    const hook = window.Components?.heatmap?.__testHooks?.getPerformance?.();
    return hook?.performance?.draw || null;
  });
}

async function waitForHeatmapDrawAdvance(page, previousTimestamp, timeout = 60_000) {
  await page.waitForFunction(prev => {
    const hook = window.Components?.heatmap?.__testHooks?.getPerformance?.();
    const draw = hook?.performance?.draw || null;
    return Number(draw?.timestamp || 0) > Number(prev || 0);
  }, previousTimestamp, { timeout });
  return getHeatmapDrawPerf(page);
}

async function replaceHeatmapTitle(page, value){
  const title = page.locator('#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="graphTitle"]').first();
  await title.dblclick();
  const editor = page.locator('.inline-edit-input').last();
  await expect(editor).toBeVisible();
  await editor.fill(value);
  await page.mouse.click(3, 3);
  await expect(editor).toBeHidden();
  await expect.poll(() => title.evaluate(node => node.dataset.titleBlockText || node.textContent || '')).toBe(value);
  await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
}

async function captureHeatmapTitleEnvelope(page){
  return page.locator('#heatmapPage:not([hidden]) #heatmapSvg').evaluate(svg => {
    const title = svg.querySelector('text[data-font-role="graphTitle"]');
    const matrix = svg.querySelector('[data-export-layer="heatmap-cells"]');
    const frame = svg.closest('.svgbox');
    const frameRect = frame?.getBoundingClientRect?.();
    const frameStyle = frame ? getComputedStyle(frame) : null;
    const svgRect = svg.getBoundingClientRect();
    const titleRect = title?.getBoundingClientRect?.();
    const rootMatrix = svg.getScreenCTM?.();
    const zoom = Number(frame?.dataset?.resizerZoomLevel || 1);
    const matrixBounds = matrix?.getBBox?.();
    const titleBox = title?.getBBox?.();
    const titleTransform = title && rootMatrix ? rootMatrix.inverse().multiply(title.getScreenCTM()) : null;
    const titlePoints = titleBox && titleTransform ? [
      [titleBox.x, titleBox.y], [titleBox.x + titleBox.width, titleBox.y],
      [titleBox.x, titleBox.y + titleBox.height], [titleBox.x + titleBox.width, titleBox.y + titleBox.height]
    ].map(([x, y]) => titleTransform.a * x + titleTransform.c * y + titleTransform.e) : [];
    return {
      titleBounds: titlePoints.length ? { minX: Math.min(...titlePoints), maxX: Math.max(...titlePoints) } : null,
      titleAnchorX: Number(title?.getAttribute('x')),
      titleFontPx: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      zoom,
      titleRect: titleRect ? { left: titleRect.left, right: titleRect.right, top: titleRect.top, bottom: titleRect.bottom, height: titleRect.height } : null,
      svgRect: { left: svgRect.left, right: svgRect.right, top: svgRect.top, bottom: svgRect.bottom },
      frameRect: frameRect ? { left: frameRect.left, right: frameRect.right, top: frameRect.top, bottom: frameRect.bottom } : null,
      renderedScaleX: Number(rootMatrix?.a) || 0,
      renderedScaleY: Number(rootMatrix?.d) || 0,
      baseWidth: Number(svg.dataset.graphContentBaseWidth),
      reserves: {
        left: Number(svg.dataset.graphContentReserveLeft || 0),
        right: Number(svg.dataset.graphContentReserveRight || 0)
      },
      viewBox: String(svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number),
      matrix: matrixBounds ? {
        x: Number(matrixBounds.x),
        y: Number(matrixBounds.y),
        width: Number(matrixBounds.width),
        height: Number(matrixBounds.height)
      } : null,
      frameFlowWidth: frameRect
        ? (frameRect.width + (Number.parseFloat(frameStyle?.marginLeft || '0') || 0)
          + (Number.parseFloat(frameStyle?.marginRight || '0') || 0)) / zoom
        : 0,
      frameExtraLeft: Number.parseFloat(frame?.style?.getPropertyValue('--graph-content-extra-left') || '0') || 0,
      frameExtraRight: Number.parseFloat(frame?.style?.getPropertyValue('--graph-content-extra-right') || '0') || 0,
      frameExtraTop: Number.parseFloat(frame?.style?.getPropertyValue('--graph-content-extra-top') || '0') || 0,
      frameExtraBottom: Number.parseFloat(frame?.style?.getPropertyValue('--graph-content-extra-bottom') || '0') || 0
    };
  });
}

function expectLongHeatmapTitleEnvelope(before, after){
  expect(after.reserves.left).toBeGreaterThan(before.reserves.left);
  expect(after.reserves.right).toBeGreaterThan(before.reserves.right);
  expect(after.viewBox[0]).toBeCloseTo(-after.reserves.left, 2);
  expect(after.viewBox[2]).toBeCloseTo(
    after.baseWidth + after.reserves.left + after.reserves.right,
    2
  );
  expect(after.titleAnchorX).toBeCloseTo(before.titleAnchorX, 2);
  expect(after.titleFontPx).toBeCloseTo(before.titleFontPx, 2);
  const imageScale = after.zoom / before.zoom;
  expect(Math.abs(after.titleRect.height - before.titleRect.height * imageScale)).toBeLessThanOrEqual(1.5);
  expect(after.renderedScaleX / before.renderedScaleX).toBeCloseTo(imageScale, 2);
  expect(after.renderedScaleY / before.renderedScaleY).toBeCloseTo(imageScale, 2);
  const visibleFrame = {
    left: after.frameRect.left - after.frameExtraLeft,
    right: after.frameRect.right + after.frameExtraRight,
    top: after.frameRect.top - after.frameExtraTop,
    bottom: after.frameRect.bottom + after.frameExtraBottom
  };
  for(const outer of [after.svgRect, visibleFrame]){
    expect(after.titleRect.left).toBeGreaterThanOrEqual(outer.left - 1.5);
    expect(after.titleRect.right).toBeLessThanOrEqual(outer.right + 1.5);
    expect(after.titleRect.top).toBeGreaterThanOrEqual(outer.top - 1.5);
    expect(after.titleRect.bottom).toBeLessThanOrEqual(outer.bottom + 1.5);
  }
  expect(after.matrix).toEqual(before.matrix);
  expect(after.frameExtraLeft).toBeGreaterThan(0);
  expect(after.frameExtraRight).toBeGreaterThan(0);
  expect(after.frameFlowWidth).toBeGreaterThan(before.frameFlowWidth);
}

test.describe('Heatmap title clearance', () => {
  test('keeps correlation graph and color-scale title glyphs in separate bands', async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, {
      type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample'
    }, { first: true });
    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 45_000 });
    const svg = page.locator('#heatmapPage:not([hidden]) #heatmapSvg');
    const matrix = svg.locator('[data-export-layer="heatmap-cells"]');
    const before = await matrix.boundingBox();
    const width = (await svg.boundingBox()).width;
    const input = page.locator('#heatmapRowAxisTitle');
    await input.fill('test');
    await input.press('Tab');
    const rowTitle = svg.locator('[data-layer="row-axis-title"]');
    await expect(rowTitle).toBeVisible();
    const label = await rowTitle.boundingBox();
    const tree = await svg.locator('[data-dendrogram-orientation="vertical"]').boundingBox();
    const viewport = await svg.boundingBox();
    expect(label.x).toBeGreaterThan(viewport.x);
    expect(label.x + label.width).toBeLessThan(tree.x);
    expect(viewport.width).toBeGreaterThan(width);
    const after = await matrix.boundingBox();
    expect(after.width).toBeCloseTo(before.width, 2);
    expect(after.height).toBeCloseTo(before.height, 2);
    await input.fill('');
    await input.press('Tab');
    await expect(rowTitle).toHaveCount(0);
    expect((await svg.boundingBox()).width).toBeCloseTo(width, 2);
    const titleText = ['Long correlation graph title '.repeat(8).trim(), 'Wide second title line '.repeat(8).trim(), 'Wide third title line '.repeat(8).trim()].join('\n');
    await replaceHeatmapTitle(page, titleText);
    const read = () => svg.evaluate(root => {
      const rect = node => {
        const { left, right, top, bottom } = node.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      const graph = Array.from(root.querySelectorAll('text[data-font-role="graphTitle"] tspan[data-title-line="1"]'), rect);
      const legend = Array.from(root.querySelectorAll('[data-heatmap-correlation-legend-title-line]'), rect);
      const bar = root.querySelector('[data-heatmap-color-scale-bar="1"]');
      const matrix = root.querySelector('[data-export-layer="heatmap-cells"]');
      return { graph, legend, bar: rect(bar), matrix: rect(matrix), viewport: rect(root) };
    });
    for (const zoom of [1, 1.5]) {
      await page.evaluate(level => {
        const box = document.querySelector('#heatmapPage:not([hidden]) .svgbox');
        window.Shared.applyResizableBoxZoom(box, { level, reason: 'e2e-heatmap-title-band-zoom' });
      }, zoom);
      await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
      const geometry = await read();
      expect(geometry.graph).toHaveLength(3);
      expect(geometry.legend).toHaveLength(2);
      const overlappingRails = geometry.graph.flatMap(graph => geometry.legend
        .filter(legend => graph.left < legend.right && graph.right > legend.left)
        .map(legend => legend.top - graph.bottom));
      expect(overlappingRails.length, 'fixture must exercise overlapping horizontal text extents').toBeGreaterThan(0);
      expect(Math.min(...overlappingRails), JSON.stringify(geometry)).toBeGreaterThanOrEqual(1);
      expect(geometry.bar.top - Math.max(...geometry.legend.map(line => line.bottom))).toBeGreaterThan(0);
      expect(Math.abs(geometry.bar.top - geometry.matrix.top)).toBeLessThanOrEqual(1);
    }
  });

  test('keeps multiline title spacing stable across redraws', async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true }
    );
    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const capture = () => page.locator('#heatmapPage:not([hidden]) #heatmapSvg').evaluate(svg => {
      const title = svg.querySelector('text[data-font-role="graphTitle"]');
      const matrix = svg.querySelector('[data-export-layer="heatmap-cells"]');
      const matrixBounds = matrix?.getBBox?.();
      const titleRect = title?.getBoundingClientRect?.();
      const columnLabels = Array.from(svg.querySelectorAll('text[data-font-role="columnLabel"]'));
      const minColumnTop = columnLabels.length
        ? Math.min(...columnLabels.map(node => node.getBoundingClientRect().top))
        : NaN;
      const summary = svg.querySelector('g[data-stats-figure-summary="1"]');
      const summaryParent = summary?.parentNode || null;
      const summaryNext = summary?.nextSibling || null;
      if(summaryParent) summaryParent.removeChild(summary);
      let contentBottom = 0;
      try{
        const bounds = svg.getBBox();
        contentBottom = Number(bounds.y) + Number(bounds.height);
      }finally{
        if(summaryParent){
          if(summaryNext?.parentNode === summaryParent) summaryParent.insertBefore(summary, summaryNext);
          else summaryParent.appendChild(summary);
        }
      }
      const viewBox = String(svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const matrixRect = matrix?.getBoundingClientRect?.();
      return {
        text: title?.dataset?.titleBlockText ?? title?.textContent ?? '',
        titleY: Number(title?.getAttribute('y')),
        baselines: Array.from(title?.querySelectorAll('tspan') || [])
          .map(row => Number(row.getAttribute('y'))),
        lineHeight: Number(title?.dataset?.titleLineHeight) || Number.parseFloat(getComputedStyle(title).fontSize),
        matrixY: Number(matrixBounds?.y),
        matrixWidth: Number(matrixBounds?.width),
        matrixHeight: Number(matrixBounds?.height),
        matrixClientHeight: Number(matrixRect?.height),
        titleColumnGapPx: minColumnTop - Number(titleRect?.bottom),
        contentBottom,
        sceneHeight: Number(svg.dataset.heatmapSceneHeight),
        viewBox
      };
    });

    const before = await capture();
    const title = page.locator('#heatmapSvg text[data-font-role="graphTitle"]').first();
    await title.dblclick();
    const editor = page.locator('.inline-edit-input').last();
    await expect(editor).toBeVisible();
    await editor.fill(before.text);
    await editor.press('End');
    await editor.press('Enter');
    await editor.type('Reserve line one');
    await editor.press('Enter');
    await editor.type('Reserve line two');
    await expect(editor).toBeVisible();
    await page.mouse.click(3, 3);
    await expect(editor).toBeHidden();
    const editedTitle = `${before.text}\nReserve line one\nReserve line two`;
    await expect.poll(async () => (await capture()).text).toBe(editedTitle);
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const after = await capture();
    expect(after.baselines).toHaveLength(3);
    expect(after.baselines[1] - after.baselines[0]).toBeCloseTo(after.lineHeight, 2);
    expect(after.baselines[2] - after.baselines[1]).toBeCloseTo(after.lineHeight, 2);
    expect(after.baselines[0], JSON.stringify({ before, after })).toBeCloseTo(before.baselines[0] || before.titleY, 2);
    expect(after.matrixY, JSON.stringify({ before, after })).toBeGreaterThan(before.matrixY);
    expect(after.titleColumnGapPx, JSON.stringify({ before, after })).toBeGreaterThan(1);
    expect(after.matrixWidth).toBeCloseTo(before.matrixWidth, 2);
    expect(after.matrixHeight).toBeCloseTo(before.matrixHeight, 2);
    expect(after.sceneHeight, JSON.stringify({ before, after })).toBeGreaterThan(before.sceneHeight);
    expect(after.viewBox[1] + after.viewBox[3]).toBeGreaterThanOrEqual(after.contentBottom - 0.5);
    expect(after.matrixClientHeight).toBeCloseTo(before.matrixClientHeight, 0);

    const drawTimestamp = await getHeatmapDrawPerf(page);
    await page.evaluate(() => window.Components?.heatmap?.draw?.());
    await waitForHeatmapDrawAdvance(page, drawTimestamp?.timestamp || 0);
    const redrawn = await capture();
    expect(redrawn.text).toBe(editedTitle);
    expect(redrawn.matrixY).toBeCloseTo(after.matrixY, 2);
    expect(redrawn.matrixWidth).toBeCloseTo(after.matrixWidth, 2);
    expect(redrawn.matrixHeight).toBeCloseTo(after.matrixHeight, 2);
    expect(redrawn.sceneHeight).toBeCloseTo(after.sceneHeight, 2);
    expect(redrawn.titleColumnGapPx, JSON.stringify({ after, redrawn })).toBeGreaterThan(1);

    const captureExport = () => page.evaluate(() => {
      const svg = Components.heatmap.getExportSvg();
      const xml = Shared.exporter.svgElementToXml(svg, 'multiline-title-parity', { componentName: 'heatmap' });
      const exported = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement;
      const title = [...exported.querySelectorAll('text')].find(node => node.textContent.includes('Reserve line one') && node.textContent.includes('Reserve line two'));
      return { title: title?.textContent, lines: [...(title?.querySelectorAll('tspan') || [])].map(line => ({ text: line.textContent, y: line.getAttribute('y') })),
        width: exported.getAttribute('width'), height: exported.getAttribute('height'), viewBox: exported.getAttribute('viewBox') };
    });
    const exported = await captureExport();
    expect(exported.lines.map(line => line.text)).toEqual(editedTitle.split('\n'));
    expect(exported.width).toBeTruthy();
    expect(exported.height).toBeTruthy();
    const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
    const archive = await buildWorkspaceArchive(page);
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'heatmap' });
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    const reopened = await capture();
    expect(reopened.text).toBe(editedTitle);
    expect(reopened.baselines).toEqual(redrawn.baselines);
    for (const key of ['matrixY', 'matrixWidth', 'matrixHeight', 'sceneHeight']) {
      expect(reopened[key]).toBeCloseTo(redrawn[key], 2);
    }
    expect(reopened.titleColumnGapPx).toBeGreaterThan(1);
    const reopenedExport = await captureExport();
    expect(reopenedExport.title).toBe(exported.title);
    expect(reopenedExport.lines).toEqual(exported.lines);
    // Physical SVG dimensions are serialized floating-point projections.
    for (const key of ['width', 'height']) expect(Number(reopenedExport[key])).toBeCloseTo(Number(exported[key]), 3);
    const expectedViewBox = exported.viewBox.split(/\s+/).map(Number);
    const actualViewBox = reopenedExport.viewBox.split(/\s+/).map(Number);
    expect(actualViewBox).toHaveLength(4);
    actualViewBox.forEach((value, i) => expect(value).toBeCloseTo(expectedViewBox[i], 3));
  });

  test('preserves title-hidden geometry and label clearance across tab return', async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true }
    );
    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    await page.waitForFunction(() => (
      document.querySelectorAll('#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="columnLabel"]').length > 0
      && window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.draw?.status === 'complete'
    ));

    const captureGeometry = () => page.evaluate(() => {
      const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
      const title = svg?.querySelector('text[data-font-role="graphTitle"]');
      const columns = Array.from(svg?.querySelectorAll('text[data-font-role="columnLabel"]') || []);
      const cells = svg?.querySelector('[data-export-layer="heatmap-cells"]');
      const rowLabel = svg?.querySelector('text[data-font-role="rowLabel"]');
      if(!svg || !title || !columns.length || !cells || !rowLabel){
        return null;
      }
      const svgRect = svg.getBoundingClientRect();
      const cellsRect = cells.getBoundingClientRect();
      const rowLabelRect = rowLabel.getBoundingClientRect();
      const columnLabelRect = columns[0].getBoundingClientRect();
      return {
        viewBox: svg.getAttribute('viewBox'),
        titleVisibility: getComputedStyle(title).visibility,
        svgTop: svgRect.top,
        cellsTop: cellsRect.top,
        cellsWidth: cellsRect.width,
        cellsHeight: cellsRect.height,
        rowLabelHeight: rowLabelRect.height,
        columnLabelWidth: columnLabelRect.width,
        minColumnTop: Math.min(...columns.map(node => node.getBoundingClientRect().top))
      };
    });

    const visible = await captureGeometry();
    expect(visible).toBeTruthy();
    const previousTimestamp = await page.evaluate(() => (
      window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.draw?.timestamp || 0
    ));

    await page.evaluate(() => {
      window.Shared.fontControls.setRoleVisibility('heatmap', 'graphTitle', false);
    });
    await waitForHeatmapDrawAdvance(page, previousTimestamp);

    const hidden = await captureGeometry();
    expect(hidden).toBeTruthy();
    expect(hidden.titleVisibility).toBe('hidden');
    expect(hidden.minColumnTop).toBeGreaterThanOrEqual(hidden.svgTop - 1);
    expect(hidden.viewBox).toBe(visible.viewBox);
    expect(hidden.cellsTop).toBeCloseTo(visible.cellsTop, 1);
    expect(hidden.cellsWidth).toBeCloseTo(visible.cellsWidth, 1);
    expect(hidden.cellsHeight).toBeCloseTo(visible.cellsHeight, 1);
    expect(hidden.rowLabelHeight).toBeCloseTo(visible.rowLabelHeight, 1);
    expect(hidden.columnLabelWidth).toBeCloseTo(visible.columnLabelWidth, 1);

    const heatmapTabId = await page.evaluate(() => (
      window.Main?.session?.workspaceState?.activeTabId || null
    ));
    expect(heatmapTabId).toBeTruthy();
    await page.locator('#workspaceTabsList .workspace-tab').filter({ hasText: 'Welcome' }).click();
    await expect(page.locator('#welcomeScreen')).toBeVisible();
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${heatmapTabId}"]`).click();
    await expect(page.locator('#heatmapPage')).toBeVisible();
    await page.evaluate(async tabId => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await window.Components?.heatmap?.awaitReadyForSnapshot?.({
        tabId,
        reason: 'heatmap-title-hidden-tab-return-test'
      });
    }, heatmapTabId);

    const restored = await captureGeometry();
    expect(restored).toBeTruthy();
    expect(restored.titleVisibility).toBe('hidden');
    expect(restored.minColumnTop).toBeGreaterThanOrEqual(restored.svgTop - 1);
    // The viewBox may be recomputed from current label measurements on tab return.
    // User-visible matrix geometry and title/label clearance are the durable contract.
    expect(restored.cellsTop).toBeCloseTo(hidden.cellsTop, 1);
    expect(restored.cellsWidth).toBeCloseTo(hidden.cellsWidth, 1);
    expect(restored.cellsHeight).toBeCloseTo(hidden.cellsHeight, 1);
    expect(restored.rowLabelHeight).toBeCloseTo(hidden.rowLabelHeight, 1);
    expect(restored.columnLabelWidth).toBeCloseTo(hidden.columnLabelWidth, 1);
  });

  test('keeps a visible gap between graph title and column labels after font/style changes', async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true }
    );
    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    let previous = await getHeatmapDrawPerf(page);
    expect(previous).toBeTruthy();

    await page.evaluate(() => {
      const Shared = window.Shared || {};
      const Components = window.Components || {};
      const fontControls = Shared.fontControls || {};
      const exportStyles = typeof fontControls.exportScopeStyles === 'function'
        ? (fontControls.exportScopeStyles('heatmap') || {})
        : {};
      const nextStyles = { ...exportStyles };
      nextStyles.graphTitle = { ...(nextStyles.graphTitle || {}), fontSize: '28px', fontWeight: '700' };
      const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
      const columnKeys = svg
        ? Array.from(svg.querySelectorAll('text[data-font-role="columnLabel"]'))
            .map(node => String(node?.dataset?.fontKey || '').trim())
            .filter(Boolean)
        : [];
      columnKeys.forEach(key => {
        nextStyles[key] = { ...(nextStyles[key] || {}), fontSize: '24px' };
      });
      if(typeof fontControls.importScopeStyles === 'function'){
        fontControls.importScopeStyles('heatmap', nextStyles, { prune: false });
      }
      if(typeof Components?.heatmap?.draw === 'function'){
        Components.heatmap.draw();
      }
    });

    previous = await waitForHeatmapDrawAdvance(page, previous?.timestamp || 0);
    expect(previous).toBeTruthy();

    const metrics = await page.evaluate(() => {
      const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
      if(!svg){
        return { ok: false, reason: 'missing-svg' };
      }
      const title = svg.querySelector('text[data-font-role="graphTitle"]');
      const columns = Array.from(svg.querySelectorAll('text[data-font-role="columnLabel"]'));
      if(!title || !columns.length){
        return { ok: false, reason: 'missing-label-nodes', hasTitle: !!title, columnCount: columns.length };
      }
      const svgRect = svg.getBoundingClientRect();
      const titleRect = title.getBoundingClientRect();
      const columnTops = columns.map(node => node.getBoundingClientRect().top).filter(Number.isFinite);
      const minColumnTop = columnTops.length ? Math.min(...columnTops) : Number.NaN;
      const gapPx = Number.isFinite(minColumnTop) ? (minColumnTop - titleRect.bottom) : Number.NaN;
      return {
        ok: true,
        gapPx,
        minColumnTop,
        titleBottom: titleRect.bottom,
        titleTop: titleRect.top,
        svgTop: svgRect.top,
        svgBottom: svgRect.bottom,
        titleVisible: titleRect.top >= (svgRect.top - 1) && titleRect.bottom <= (svgRect.bottom + 1),
        columnsTopVisible: Number.isFinite(minColumnTop) ? minColumnTop >= (svgRect.top - 1) : false
      };
    });

    expect(metrics.ok, JSON.stringify(metrics)).toBe(true);
    expect(metrics.titleVisible, JSON.stringify(metrics)).toBe(true);
    expect(metrics.columnsTopVisible, JSON.stringify(metrics)).toBe(true);
    expect(metrics.gapPx, JSON.stringify(metrics)).toBeGreaterThan(1);
  });

  test('keeps a visible gap between graph title and column labels after graph panel resize', async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true }
    );
    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const resizer = page.locator('#heatmapPage .panel-resizer:visible').first();
    await expect(resizer).toBeVisible();
    const box = await resizer.boundingBox();
    expect(box).toBeTruthy();
    if(box){
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
      await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    }

    const metrics = await page.evaluate(() => {
      const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
      if(!svg){
        return { ok: false, reason: 'missing-svg' };
      }
      const title = svg.querySelector('text[data-font-role="graphTitle"]');
      const columns = Array.from(svg.querySelectorAll('text[data-font-role="columnLabel"]'));
      if(!title || !columns.length){
        return { ok: false, reason: 'missing-label-nodes', hasTitle: !!title, columnCount: columns.length };
      }
      const svgRect = svg.getBoundingClientRect();
      const titleRect = title.getBoundingClientRect();
      const columnTops = columns.map(node => node.getBoundingClientRect().top).filter(Number.isFinite);
      const minColumnTop = columnTops.length ? Math.min(...columnTops) : Number.NaN;
      const gapPx = Number.isFinite(minColumnTop) ? (minColumnTop - titleRect.bottom) : Number.NaN;
      return {
        ok: true,
        gapPx,
        minColumnTop,
        titleBottom: titleRect.bottom,
        titleTop: titleRect.top,
        svgTop: svgRect.top,
        svgBottom: svgRect.bottom,
        titleVisible: titleRect.top >= (svgRect.top - 1) && titleRect.bottom <= (svgRect.bottom + 1),
        columnsTopVisible: Number.isFinite(minColumnTop) ? minColumnTop >= (svgRect.top - 1) : false
      };
    });

    expect(metrics.ok, JSON.stringify(metrics)).toBe(true);
    expect(metrics.titleVisible, JSON.stringify(metrics)).toBe(true);
    expect(metrics.columnsTopVisible, JSON.stringify(metrics)).toBe(true);
    expect(metrics.gapPx, JSON.stringify(metrics)).toBeGreaterThan(1);
  });

  test('keeps a multiline Data values title clear of column labels after graph resize', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(
      page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true }
    );
    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const initialCorrelationTitle = await page.locator('#heatmapSvg text[data-font-role="graphTitle"]')
      .evaluate(node => node.dataset.titleBlockText || node.textContent || '');
    const beforeCorrelationTitle = await captureHeatmapTitleEnvelope(page);
    await replaceHeatmapTitle(page, `Centered ${'wide correlation title '.repeat(24)}`);
    expectLongHeatmapTitleEnvelope(beforeCorrelationTitle, await captureHeatmapTitleEnvelope(page));
    await replaceHeatmapTitle(page, initialCorrelationTitle || 'Correlation heatmap');

    await page.selectOption('#heatmapView', 'values');
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const title = page.locator('#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="graphTitle"]').first();
    const initialValueTitle = await title.evaluate(node => node.dataset.titleBlockText || node.textContent || '');
    const beforeValueTitle = await captureHeatmapTitleEnvelope(page);
    await replaceHeatmapTitle(page, `Centered ${'wide value title '.repeat(24)}`);
    expectLongHeatmapTitleEnvelope(beforeValueTitle, await captureHeatmapTitleEnvelope(page));
    await replaceHeatmapTitle(page, initialValueTitle);
    await title.dblclick();
    const editor = page.locator('.inline-edit-input').last();
    await expect(editor).toBeVisible();
    await editor.fill('Heatmap');
    await editor.press('End');
    await editor.press('Enter');
    await editor.type('test');
    await editor.press('Enter');
    await editor.type('test');
    await page.mouse.click(3, 3);
    await expect(editor).toBeHidden();
    await expect.poll(() => title.evaluate(node => node.dataset.titleBlockText || node.textContent || ''))
      .toBe('Heatmap\ntest\ntest');
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const capture = () => page.evaluate(() => {
      const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
      const titleNode = svg?.querySelector('text[data-font-role="graphTitle"]');
      const columns = Array.from(svg?.querySelectorAll('text[data-font-role="columnLabel"]') || []);
      const matrix = svg?.querySelector('[data-export-layer="heatmap-cells"]');
      const titleRect = titleNode?.getBoundingClientRect();
      const svgRect = svg?.getBoundingClientRect();
      const frameRect = svg?.closest('.svgbox')?.getBoundingClientRect();
      const matrixRect = matrix?.getBoundingClientRect();
      const minColumnTop = columns.length
        ? Math.min(...columns.map(node => node.getBoundingClientRect().top))
        : NaN;
      return {
        gapPx: minColumnTop - titleRect.bottom,
        svgWidth: svgRect.width,
        svgHeight: svgRect.height,
        frameWidth: frameRect.width,
        frameHeight: frameRect.height,
        matrixTop: matrixRect.top,
        matrixWidth: matrixRect.width,
        matrixHeight: matrixRect.height,
        viewBox: svg.getAttribute('viewBox'),
        sceneHeight: Number(svg.dataset.heatmapSceneHeight),
        contentReserveBottom: Number(svg.dataset.graphContentReserveBottom || 0)
      };
    });

    const before = await capture();
    expect(before.gapPx, JSON.stringify(before)).toBeGreaterThan(1);
    const handle = page.locator('#heatmapGraphPanel .svgbox .resizer-vertical').first();
    const dragHandle = async (locator, deltaX, deltaY) => {
      const bounds = await locator.boundingBox();
      expect(bounds).toBeTruthy();
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        bounds.x + bounds.width / 2 + deltaX,
        bounds.y + bounds.height / 2 + deltaY,
        { steps: 12 }
      );
      await page.mouse.up();
    };
    await dragHandle(handle, 240, 0);
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

    const resized = await capture();
    expect(resized.frameWidth).toBeGreaterThan(before.frameWidth + 200);
    expect(resized.svgWidth).toBeGreaterThan(before.svgWidth + 100);
    expect(resized.gapPx, JSON.stringify({ before, resized })).toBeGreaterThan(1);

    let drawTimestamp = await getHeatmapDrawPerf(page);
    await page.evaluate(() => window.Components?.heatmap?.draw?.());
    await waitForHeatmapDrawAdvance(page, drawTimestamp?.timestamp || 0);
    const redrawn = await capture();
    expect(redrawn.gapPx, JSON.stringify({ resized, redrawn })).toBeGreaterThan(1);
    expect(redrawn.matrixTop).toBeCloseTo(resized.matrixTop, 1);
    expect(redrawn.matrixWidth).toBeCloseTo(resized.matrixWidth, 1);
    expect(redrawn.matrixHeight).toBeCloseTo(resized.matrixHeight, 1);
    expect(Math.abs(redrawn.svgHeight - resized.svgHeight), JSON.stringify({ resized, redrawn })).toBeLessThan(2);
    expect(Math.abs(redrawn.sceneHeight - resized.sceneHeight), JSON.stringify({ resized, redrawn })).toBeLessThan(16);

    drawTimestamp = await getHeatmapDrawPerf(page);
    await page.evaluate(() => window.Components?.heatmap?.draw?.());
    await waitForHeatmapDrawAdvance(page, drawTimestamp?.timestamp || 0);
    const redrawnAgain = await capture();
    expect(redrawnAgain.gapPx, JSON.stringify({ redrawn, redrawnAgain })).toBeGreaterThan(1);
    expect(Math.abs(redrawnAgain.svgHeight - redrawn.svgHeight), JSON.stringify({ redrawn, redrawnAgain })).toBeLessThan(2);
    expect(Math.abs(redrawnAgain.sceneHeight - redrawn.sceneHeight), JSON.stringify({ redrawn, redrawnAgain })).toBeLessThan(16);

    await dragHandle(handle, -140, 0);
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    const narrowed = await capture();
    expect(narrowed.frameWidth).toBeLessThan(resized.frameWidth - 100);
    expect(narrowed.svgWidth).toBeLessThan(resized.svgWidth - 100);
    expect(narrowed.gapPx, JSON.stringify({ resized, narrowed })).toBeGreaterThan(1);

    drawTimestamp = await getHeatmapDrawPerf(page);
    await page.evaluate(() => window.Components?.heatmap?.draw?.());
    await waitForHeatmapDrawAdvance(page, drawTimestamp?.timestamp || 0);
    const redrawnNarrow = await capture();
    expect(redrawnNarrow.gapPx, JSON.stringify({ narrowed, redrawnNarrow })).toBeGreaterThan(1);
    expect(redrawnNarrow.matrixTop).toBeCloseTo(narrowed.matrixTop, 1);
    expect(redrawnNarrow.matrixWidth).toBeCloseTo(narrowed.matrixWidth, 1);
    expect(redrawnNarrow.matrixHeight).toBeCloseTo(narrowed.matrixHeight, 1);
    expect(Math.abs(redrawnNarrow.svgHeight - narrowed.svgHeight), JSON.stringify({ narrowed, redrawnNarrow })).toBeLessThan(2);
    expect(Math.abs(redrawnNarrow.sceneHeight - narrowed.sceneHeight), JSON.stringify({ narrowed, redrawnNarrow })).toBeLessThan(16);

    const heightHandle = page.locator('#heatmapGraphPanel .svgbox .resizer-horizontal').first();
    await dragHandle(heightHandle, 0, 80);
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    const taller = await capture();
    expect(taller.frameHeight).toBeGreaterThan(redrawnNarrow.frameHeight + 40);
    expect(taller.gapPx, JSON.stringify({ redrawnNarrow, taller })).toBeGreaterThan(1);

    await dragHandle(heightHandle, 0, -50);
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    const shorter = await capture();
    expect(shorter.frameHeight).toBeLessThan(taller.frameHeight - 20);
    expect(shorter.gapPx, JSON.stringify({ taller, shorter })).toBeGreaterThan(1);

    const heatmapTabId = await page.evaluate(() => window.Main?.session?.workspaceState?.activeTabId || null);
    expect(heatmapTabId).toBeTruthy();
    await page.locator('#workspaceTabsList .workspace-tab').filter({ hasText: 'Welcome' }).click();
    await expect(page.locator('#welcomeScreen')).toBeVisible();
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${heatmapTabId}"]`).click();
    await expect(page.locator('#heatmapPage')).toBeVisible();
    await page.evaluate(async tabId => {
      await window.Components?.heatmap?.awaitReadyForSnapshot?.({
        tabId,
        reason: 'heatmap-multiline-title-resize-return-test'
      });
    }, heatmapTabId);
    await waitForComponentOwnerReady(page, 'heatmap', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
    const returned = await capture();
    expect(returned.gapPx, JSON.stringify({ shorter, returned })).toBeGreaterThan(1);
    expect(returned.matrixWidth).toBeCloseTo(shorter.matrixWidth, 1);
    expect(returned.matrixHeight).toBeCloseTo(shorter.matrixHeight, 1);
  });
});

for(const zoomPercent of [95, 100]){
  test(`Heatmap title envelope fits the final rendered glyphs without excess width at ${zoomPercent}%`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page,
      { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
      { first: true });
    await clickExpectedExampleButton(page, 'heatmapLoadExample');
    const ready = () => waitForComponentOwnerReady(page, 'heatmap', {
      requireMountedRoot: true, requireIdle: true, timeout: 30_000
    });
    const expectExactWidth = (geometry, baseline) => {
      const expected = {
        left: Math.max(baseline.reserves.left, -geometry.titleBounds.minX, 0),
        right: Math.max(baseline.reserves.right, geometry.titleBounds.maxX - geometry.baseWidth, 0)
      };
      for(const side of ['left', 'right']){
        // Logical heatmap scenes can be thousands of units wide. Compare the
        // actual rendered discrepancy, allowing fractional zoom rounding.
        expect(Math.abs(geometry.reserves[side] - expected[side]) * geometry.renderedScaleX,
          `${side} title reserve matches final glyph bounds ${JSON.stringify({
            actual: geometry.reserves[side], expected: expected[side], zoom: geometry.zoom
          })}`).toBeLessThan(0.6);
      }
      expect(geometry.titleRect.left).toBeGreaterThanOrEqual(geometry.svgRect.left - 1);
      expect(geometry.titleRect.right).toBeLessThanOrEqual(geometry.svgRect.right + 1);
    };
    await ready();
    const zoom = page.locator('#heatmapPage:not([hidden]) input[aria-label="Zoom level percent"]');
    await zoom.fill(String(zoomPercent));
    await zoom.press('Enter');
    await expect(page.locator('#heatmapGraphPanel .svgbox')).toHaveAttribute('data-resizer-zoom-level', String(zoomPercent / 100));
    await ready();
    for(const view of ['corr-columns', 'corr-rows', 'values']){
      await page.selectOption('#heatmapView', view);
      await ready();
      const title = page.locator('#heatmapSvg text[data-font-role="graphTitle"]');
      const initialText = await title.evaluate(node => node.dataset.titleBlockText || node.textContent || '');
      const before = await captureHeatmapTitleEnvelope(page);
      const longTitle = 'Heatma' + 'd'.repeat(44) + 'p';
      await replaceHeatmapTitle(page, longTitle);
      const after = await captureHeatmapTitleEnvelope(page);
      expect(after.matrix).toEqual(before.matrix);
      expect(after.titleAnchorX).toBeCloseTo(before.titleAnchorX, 2);
      expect(after.titleFontPx).toBeCloseTo(before.titleFontPx, 2);
      expect(after.titleRect.height).toBeCloseTo(before.titleRect.height, 0);
      expect(after.renderedScaleX).toBeCloseTo(before.renderedScaleX, 2);
      expect(after.renderedScaleY).toBeCloseTo(before.renderedScaleY, 2);
      expect(after.frameFlowWidth).toBeGreaterThan(before.frameFlowWidth);
      expectExactWidth(after, before);

      const draw = await getHeatmapDrawPerf(page);
      await page.evaluate(() => window.Components.heatmap.draw());
      await waitForHeatmapDrawAdvance(page, draw.timestamp);
      await ready();
      const redrawn = await captureHeatmapTitleEnvelope(page);
      expectExactWidth(redrawn, before);
      expect(redrawn.frameFlowWidth).toBeCloseTo(after.frameFlowWidth, 0);
      if(view === 'corr-columns'){
        await page.screenshot({ path: 'artifacts/heatmap-title-overshoot-after.png' });
      }

      await replaceHeatmapTitle(page, `${longTitle}\nSecond line`);
      expectExactWidth(await captureHeatmapTitleEnvelope(page), before);
      await replaceHeatmapTitle(page, initialText);
      const restored = await captureHeatmapTitleEnvelope(page);
      expect(restored.frameFlowWidth).toBeCloseTo(before.frameFlowWidth, 0);
      expect(restored.reserves.left).toBeCloseTo(before.reserves.left, 2);
      expect(restored.reserves.right).toBeCloseTo(before.reserves.right, 2);
    }
  });
}
