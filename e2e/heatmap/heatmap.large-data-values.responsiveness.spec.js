const path = require('path');
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForAnimationFrame, waitForComponentOwnerReady } = require('../helpers/contractWaits');

const LARGE_VALUES_CSV = path.resolve(__dirname, '..', '..', '__tests__', 'fixtures', 'scatter', 'v1', 'test-scatter-medium.csv');

async function readHeatmapLayout(page) {
  return page.evaluate(() => {
    const rectValues=rect=>({left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height});
    const bounds = selector => {
      const rect = document.querySelector(selector)?.getBoundingClientRect?.();
      return rect ? rectValues(rect) : null;
    };
    const project=(box,ctm)=>{
      const points=[new DOMPoint(box.x,box.y),new DOMPoint(box.x+box.width,box.y),
        new DOMPoint(box.x,box.y+box.height),new DOMPoint(box.x+box.width,box.y+box.height)]
        .map(point=>point.matrixTransform(ctm));
      return {left:Math.min(...points.map(p=>p.x)),right:Math.max(...points.map(p=>p.x)),
        top:Math.min(...points.map(p=>p.y)),bottom:Math.max(...points.map(p=>p.y))};
    };
    const authoredRect=node=>Object.fromEntries(['x','y','width','height'].map(key=>[key,node[key].baseVal.value]));
    const matrixHit=document.querySelector('#heatmapSvg [data-heatmap-cell-hit-layer="1"]');
    const dendrogramAudit=orientation=>{
      const group=document.querySelector(`#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="${orientation}"]`);
      if(!group) return null;
      const path=group.querySelector('path');
      const ctm=group.getScreenCTM();
      const clipId=/^url\(#(.+)\)$/.exec(group.getAttribute('clip-path')||'')?.[1];
      const clipPath=clipId&&document.getElementById(clipId);
      const clip=clipPath?.querySelector('rect');
      return {raw:rectValues(group.getBoundingClientRect()),centerline:project(path.getBBox(),path.getScreenCTM()),
        clip:clip?project(authoredRect(clip),ctm):null,clipUnits:clipPath?.getAttribute('clipPathUnits')||null,
        clipApplied:!!clipId&&getComputedStyle(group).clipPath.includes('#'+clipId),stroke:getComputedStyle(path).strokeWidth,
        vectorEffect:getComputedStyle(path).vectorEffect};
    };
    return {
      matrix: bounds('#heatmapSvg [data-heatmap-cell-hit-layer="1"]')
        || bounds('#heatmapSvg [data-export-layer="heatmap-cells"]'),
      matrixGeometry:matrixHit?project(authoredRect(matrixHit),matrixHit.getScreenCTM()):null,
      rowDendrogram: bounds('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]'),
      rowLabels: bounds('#heatmapSvg [data-layer="row-labels"]'),
      columnDendrogram: bounds('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="horizontal"]'),
      rowDendrogramAudit:dendrogramAudit('vertical'),
      columnDendrogramAudit:dendrogramAudit('horizontal'),
      scale: bounds('#heatmapSvg [data-heatmap-color-scale-bar="1"]')
    };
  });
}

test('large Data-values heatmap stays responsive, cancellable, and exportable without quadratic row clustering', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(
    page,
    { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
    { first: true, loadExample: true }
  );
  await page.waitForFunction(() => !!window.Components?.heatmap?.ready);
  await page.locator('#heatmapView').selectOption('values');
  await page.waitForFunction(() => (
    document.getElementById('heatmapSvg')?.dataset?.heatmapModelType === 'values'
      && !!document.querySelector('#heatmapSvg [data-export-layer="heatmap-cells"]')
      && !!document.querySelector('#heatmapSvg .heatmap-color-scale')
  ));
  const smallLayout = await readHeatmapLayout(page);
  const initialCommitMeta = await page.evaluate(() => (
    window.Components?.heatmap?.__testHooks?.getRenderCommitMeta?.() || null
  ));
  expect(initialCommitMeta).toMatchObject({
    modelType: 'values'
  });
  expect(initialCommitMeta?.rowCount).toBeGreaterThan(0);
  expect(initialCommitMeta?.rowCount).toBeLessThan(7358);
  expect(initialCommitMeta?.dataSignature).toBeTruthy();
  expect(initialCommitMeta?.settingsSignature).toBeTruthy();
  // Keep the 7,358-row workload intact; only the unsupported clustering
  // request is removed. The bounded clustering scenario below covers it.
  await page.locator('#heatmapClusterGenes').uncheck();
  await page.waitForFunction(() => !document.querySelector('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]'));
  const baselineCommitMeta = await page.evaluate(() => (
    window.Components.heatmap.__testHooks.getRenderCommitMeta()
  ));
  expect(baselineCommitMeta?.rowCount).toBe(initialCommitMeta.rowCount);
  await page.locator('#heatmapFile').evaluate(input => {
    input.dataset.importOptionsConfirmed = 'true';
  });

  await page.evaluate(() => {
    window.__heatmapOriginalNextFrame = window.Shared.jobs.nextFrame;
    window.__heatmapRenderCheckpointReached = false;
    const ownerTabId = Main.session.workspaceState.activeTabId;
    const gate = new Promise(resolve => { window.__releaseHeatmapRender = resolve; });
    window.Shared.jobs.nextFrame = () => {
      const job = Shared.jobs.getActiveFor({ component: 'heatmap', tabId: ownerTabId, kind: 'graph' });
      if(!job || job.signal?.aborted) return window.__heatmapOriginalNextFrame();
      window.__heatmapRenderCheckpointReached = true;
      return gate;
    };
  });
  await page.locator('#heatmapFile').setInputFiles(LARGE_VALUES_CSV);
  await page.waitForFunction(() => {
    const overlay = document.querySelector('#heatmapGraphPanel .venn-loading-overlay:not([hidden])');
    return !!overlay && window.__heatmapRenderCheckpointReached === true;
  }, null, { timeout: 60_000 });
  const pendingCommitMeta = await page.evaluate(() => (
    window.Components?.heatmap?.__testHooks?.getRenderCommitMeta?.() || null
  ));
  expect(pendingCommitMeta).toEqual(baselineCommitMeta);
  await page.evaluate(() => {
    const probe = { last: performance.now(), maxGapMs: 0, ticks: 0 };
    window.__heatmapResponsivenessProbe = probe;
    window.__heatmapResponsivenessTimer = window.setInterval(() => {
      const current = performance.now();
      probe.maxGapMs = Math.max(probe.maxGapMs, current - probe.last);
      probe.last = current;
      probe.ticks += 1;
    }, 25);
  });
  const initialStop = page.locator('#heatmapGraphPanel [data-overlay-action="cancel"]');
  await initialStop.click();
  await page.waitForFunction(() => (
    document.querySelector('#heatmapGraphPanel .venn-loading-overlay')?.dataset?.jobStatus === 'cancelled'
  ));
  const cancelledCommitMeta = await page.evaluate(() => (
    window.Components?.heatmap?.__testHooks?.getRenderCommitMeta?.() || null
  ));
  expect(cancelledCommitMeta).toEqual(baselineCommitMeta);
  await page.evaluate(() => {
    if(window.__heatmapOriginalNextFrame){
      window.Shared.jobs.nextFrame = window.__heatmapOriginalNextFrame;
    }
    window.__releaseHeatmapRender();
    delete window.__releaseHeatmapRender;
    delete window.__heatmapOriginalNextFrame;
  });
  await page.locator('#heatmapGraphPanel [data-overlay-action="retry"]').click();
  // Retry must publish the complete owner model, regardless of whether a
  // transient loading overlay remains observable.
  await page.waitForFunction(() => {
    const svg = document.getElementById('heatmapSvg');
    const overlay = document.querySelector('#heatmapGraphPanel .venn-loading-overlay:not([hidden])');
    const heatmap = window.Components?.heatmap;
    const commitMeta = heatmap?.__testHooks?.getRenderCommitMeta?.() || null;
    return svg?.dataset?.heatmapModelType === 'values'
      && !overlay
      && commitMeta?.modelType === 'values'
      && commitMeta?.rowCount === 7358
      && commitMeta?.columnCount === 3
      && heatmap?.__getState?.()?.lastStats?.rowCount === 7358;
  }, null, { timeout: 180_000 });

  const committedLargeMeta = await page.evaluate(() => (
    window.Components?.heatmap?.__testHooks?.getRenderCommitMeta?.() || null
  ));
  expect(committedLargeMeta).toMatchObject({
    modelType: 'values',
    rowCount: 7358,
    columnCount: 3
  });
  expect(committedLargeMeta?.dataSignature).toBeTruthy();
  expect(committedLargeMeta?.dataSignature).not.toBe(initialCommitMeta.dataSignature);
  // The WDBC example has 40 conditions, so its data-aware default hides cell
  // values. The imported matrix has only two conditions, so the same default
  // intentionally enables them. That legitimate owner setting change must
  // advance the committed settings signature together with the large model.
  expect(committedLargeMeta?.settingsSignature).toBeTruthy();
  expect(committedLargeMeta?.settingsSignature).not.toBe(initialCommitMeta.settingsSignature);
  await expect(page.locator('#heatmapShowValues')).toBeChecked();

  const metrics = await page.evaluate(async () => {
    window.clearInterval(window.__heatmapResponsivenessTimer);
    const heatmap = window.Components.heatmap;
    const state = heatmap.__getState();
    const sourceSvg = document.getElementById('heatmapSvg');
    const activeTabId = window.Main?.session?.workspaceState?.activeTabId || null;
    const activeTab = window.Main?.session?.workspaceState?.tabs?.find(tab => tab?.id === activeTabId) || null;
    const previewConfig = window.Main?.components?.registry?.heatmap || null;
    window.Main?.previews?.updateTabPreviewFromWorkspace?.(activeTab, previewConfig, {
      forceCapture: true,
      reason: 'e2e-heavy-heatmap-preview'
    });
    await window.Main?.previews?.awaitPendingCaptures?.([activeTabId]);
    const exportSvg = heatmap.__testHooks?.buildExportSvgFromSource?.(sourceSvg) || null;
    return {
      responsiveness: window.__heatmapResponsivenessProbe,
      performance: heatmap.__testHooks?.getPerformance?.()?.performance || null,
      workerRecords: heatmap.__testHooks?.getWorkerRecords?.() || [],
      rows: state.lastStats?.rowCount || 0,
      columns: state.lastStats?.columnCount || 0,
      rowLabels: document.querySelectorAll('#heatmapSvg text[data-font-role="rowLabel"]').length,
      columnLabels: document.querySelectorAll('#heatmapSvg text[data-font-role="columnLabel"]').length,
      sourceRowLabels: Number(document.getElementById('heatmapSvg')?.dataset?.heatmapRowLabelCount || 0),
      renderedRowLabels: Number(document.getElementById('heatmapSvg')?.dataset?.heatmapRenderedRowLabelCount || 0),
      renderedColumnLabels: Number(document.getElementById('heatmapSvg')?.dataset?.heatmapRenderedColumnLabelCount || 0),
      sceneMode: document.getElementById('heatmapSvg')?.dataset?.heatmapSceneMode || null,
      sceneWidth: Number(document.getElementById('heatmapSvg')?.dataset?.heatmapSceneWidth || 0),
      sceneHeight: Number(document.getElementById('heatmapSvg')?.dataset?.heatmapSceneHeight || 0),
      viewBox: (() => {
        const box = document.getElementById('heatmapSvg')?.viewBox?.baseVal;
        return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
      })(),
      cellRects: document.querySelectorAll('#heatmapSvg [data-layer="cells"] rect').length,
      cellCanvases: document.querySelectorAll('#heatmapSvg [data-layer="cells"] canvas').length,
      cellRenderMode: document.querySelector('#heatmapSvg [data-export-layer="heatmap-cells"]')?.getAttribute('data-render-mode') || null,
      canvasRevision: Number(document.getElementById('heatmapSvg')?.dataset?.heatmapCanvasRevision || 0),
      canvasBitmapWidth: document.querySelector('#heatmapSvg [data-layer="cells"] canvas')?.width || 0,
      canvasBitmapHeight: document.querySelector('#heatmapSvg [data-layer="cells"] canvas')?.height || 0,
      rowDendrograms: document.querySelectorAll('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]').length,
      columnDendrograms: document.querySelectorAll('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="horizontal"]').length,
      rowDendrogramPaths: document.querySelectorAll('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"] path').length,
      columnDendrogramPaths: document.querySelectorAll('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="horizontal"] path').length,
      denseLabelDeferredRegistrations: Array.from(document.querySelectorAll('#heatmapSvg [data-layer="row-labels"] > text, #heatmapSvg [data-layer="column-labels"] > text'))
        .filter(node => window.Shared?.fontControls?.isTextRegistrationDeferred?.(node)).length,
      denseLabelScopeAttrs: document.querySelectorAll('#heatmapSvg [data-layer="row-labels"] > text[data-font-scope], #heatmapSvg [data-layer="column-labels"] > text[data-font-scope]').length,
      denseLabelTabAttrs: document.querySelectorAll('#heatmapSvg [data-layer="row-labels"] > text[data-font-tab-id], #heatmapSvg [data-layer="column-labels"] > text[data-font-tab-id]').length,
      denseLabelSourceIndexAttrs: document.querySelectorAll('#heatmapSvg [data-layer="row-labels"] > text[data-heatmap-source-index], #heatmapSvg [data-layer="column-labels"] > text[data-heatmap-source-index]').length,
      denseLabelBaseTransformAttrs: document.querySelectorAll('#heatmapSvg [data-layer="row-labels"] > text[data-heatmap-base-transform], #heatmapSvg [data-layer="column-labels"] > text[data-heatmap-base-transform]').length,
      denseLabelFontSizeAttrs: document.querySelectorAll('#heatmapSvg [data-layer="row-labels"] > text[font-size], #heatmapSvg [data-layer="column-labels"] > text[font-size]').length,
      liveSvgMarkupLength: document.getElementById('heatmapSvg')?.outerHTML?.length || 0,
      columnDendrogramBranches: Number(document.querySelector('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="horizontal"]')?.getAttribute('data-dendrogram-branch-count') || 0),
      canvasInsideDendrogramOrScale: document.querySelectorAll('#heatmapSvg .heatmap-dendrogram canvas, #heatmapSvg .heatmap-color-scale canvas, #heatmapSvg .heatmap-dendrogram foreignObject, #heatmapSvg .heatmap-color-scale foreignObject').length,
      scaleVectorOverlay: document.querySelector('#heatmapSvg .heatmap-color-scale')?.getAttribute('data-heatmap-vector-overlay') || null,
      scaleStops: document.querySelectorAll('#heatmapSvg .heatmap-color-scale rect').length
        ? document.querySelectorAll('#heatmapSvg linearGradient stop').length
        : 0,
      scaleWidth: document.querySelector('#heatmapSvg .heatmap-color-scale rect')?.getBoundingClientRect?.().width || 0,
      previewFormat: activeTab?.previewMeta?.format || null,
      previewOwnerTabId: activeTab?.previewMarkup?.match?.(/data-preview-owner-tab-id="([^"]+)"/)?.[1] || null,
      activeTabId,
      rowLabelVisualHeight: document.querySelector('#heatmapSvg [data-layer="row-labels"] > text')?.getBoundingClientRect?.().height || 0,
      rowLabelTransform: document.querySelector('#heatmapSvg [data-layer="row-labels"] > text')?.getAttribute?.('transform') || '',
      columnLabelTransform: document.querySelector('#heatmapSvg [data-layer="column-labels"] > text')?.getAttribute?.('transform') || '',
      rowLabelScaleY: (() => {
        const transform = document.querySelector('#heatmapSvg [data-layer="row-labels"] > text')?.getAttribute?.('transform') || '';
        const match = transform.match(/^matrix\([^,]+,[^,]+,[^,]+,([^,]+),/i);
        return match ? Number(match[1]) : NaN;
      })(),
      labelProjection: sourceSvg?.getAttribute?.('data-heatmap-label-projection') || null,
      previewImageCount: (activeTab?.previewMarkup?.match?.(/<img/g) || []).length,
      previewMarkupLength: activeTab?.previewMarkup?.length || 0,
      exportProjection: exportSvg?.getAttribute?.('data-heatmap-export-projection') || null,
      exportRowLabels: exportSvg?.querySelectorAll?.('[data-layer="row-labels"] > text')?.length || 0,
      exportColumnLabels: exportSvg?.querySelectorAll?.('[data-layer="column-labels"] > text')?.length || 0,
      exportRowLabelTransform: exportSvg?.querySelector?.('[data-layer="row-labels"] > text')?.getAttribute?.('transform') || '',
      exportColumnLabelTransform: exportSvg?.querySelector?.('[data-layer="column-labels"] > text')?.getAttribute?.('transform') || '',
      exportCanvasNodes: exportSvg?.querySelectorAll?.('canvas, foreignObject')?.length || 0,
      exportRasterImages: exportSvg?.querySelectorAll?.('[data-heatmap-raster-export="1"]')?.length || 0,
      exportVectorCellCount: Number(exportSvg?.querySelector?.('[data-export-layer="heatmap-cells"]')?.getAttribute?.('data-heatmap-vector-cell-count') || 0),
      exportVectorBuckets: exportSvg?.querySelectorAll?.('[data-heatmap-vector-cell-bucket="1"]')?.length || 0
    };
  });
  const largeLayout = await readHeatmapLayout(page);
  await testInfo.attach('heatmap-large-values-metrics.json', {
    body: JSON.stringify({...metrics,smallLayout,largeLayout}, null, 2),
    contentType: 'application/json'
  });
  expect(metrics.rows).toBe(7358);
  expect(metrics.columns).toBe(3);
  expect(metrics.workerRecords.some(record => record.itemCount === 7358)).toBe(false);
  expect(metrics.sourceRowLabels).toBe(7358);
  expect(metrics.rowLabels).toBe(metrics.renderedRowLabels);
  expect(metrics.rowLabels).toBeGreaterThan(1);
  expect(metrics.rowLabels).toBeLessThan(metrics.sourceRowLabels);
  expect(metrics.rowLabels).toBeLessThanOrEqual(160);
  expect(metrics.columnLabels).toBe(metrics.renderedColumnLabels);
  expect(metrics.columnLabels).toBe(3);
  expect(metrics.sceneMode).toBe('normalized-canvas');
  expect(metrics.viewBox).toBeTruthy();
  expect(Math.abs(metrics.viewBox.x)).toBeLessThan(0.01);
  expect(Math.abs(metrics.viewBox.y)).toBeLessThan(0.01);
  expect(Math.abs(metrics.viewBox.width - metrics.sceneWidth)).toBeLessThan(0.01);
  expect(Math.abs(metrics.viewBox.height - metrics.sceneHeight)).toBeLessThan(0.01);
  expect(metrics.cellRenderMode).toBe('canvas');
  expect(metrics.cellCanvases).toBe(1);
  expect(metrics.cellRects).toBeLessThanOrEqual(1);
  expect(metrics.canvasRevision).toBeGreaterThan(0);
  expect(metrics.canvasBitmapWidth).toBeGreaterThan(1);
  expect(metrics.canvasBitmapHeight).toBeGreaterThan(1);
  expect(metrics.rowDendrograms).toBe(0);
  expect(metrics.columnDendrograms).toBe(1);
  expect(metrics.rowDendrogramPaths).toBe(0);
  expect(metrics.columnDendrogramPaths).toBe(1);
  expect(metrics.denseLabelDeferredRegistrations).toBe(metrics.rowLabels + metrics.columnLabels);
  expect(metrics.denseLabelScopeAttrs).toBe(0);
  expect(metrics.denseLabelTabAttrs).toBe(0);
  expect(metrics.denseLabelSourceIndexAttrs).toBe(metrics.rowLabels + metrics.columnLabels);
  expect(metrics.denseLabelBaseTransformAttrs).toBe(0);
  expect(metrics.denseLabelFontSizeAttrs).toBeLessThanOrEqual(metrics.columnLabels);
  expect(metrics.liveSvgMarkupLength).toBeLessThan(1800000);
  expect(metrics.columnDendrogramBranches).toBe(2);
  expect(metrics.canvasInsideDendrogramOrScale).toBe(0);
  expect(metrics.scaleVectorOverlay).toBe('1');
  expect(metrics.scaleStops).toBeGreaterThan(1);
  expect(metrics.scaleWidth).toBeGreaterThan(2);
  expect(metrics.scaleWidth).toBeLessThan(80);
  expect(metrics.labelProjection).toBe('pixel-sampled');
  expect(metrics.previewFormat).toBe('png');
  expect(metrics.previewOwnerTabId).toBe(metrics.activeTabId);
  // SVG text measurement can land a fraction above the 2px visual target after
  // browser subpixel rounding.
  expect(metrics.rowLabelVisualHeight).toBeLessThanOrEqual(2.1);
  expect(metrics.rowLabelTransform).toContain('matrix(');
  expect(metrics.rowLabelScaleY).toBeGreaterThan(0);
  expect(metrics.rowLabelScaleY).toBeLessThan(0.002);
  expect(metrics.previewImageCount).toBe(1);
  expect(metrics.previewMarkupLength).toBeLessThan(220000);
  expect(metrics.exportProjection).toBe('vector-matrix');
  expect(metrics.exportRowLabels).toBe(metrics.sourceRowLabels);
  expect(metrics.exportColumnLabels).toBe(metrics.columns);
  expect(metrics.exportRowLabelTransform).toContain('matrix(');
  expect(metrics.exportColumnLabelTransform).toContain('rotate(-90');
  // Export preserves live aspect correction; sparse column labels must not gain a synthetic matrix.
  expect(metrics.exportColumnLabelTransform.includes('matrix(')).toBe(
    metrics.columnLabelTransform.includes('matrix(')
  );
  expect(metrics.exportCanvasNodes).toBe(0);
  expect(metrics.exportRasterImages).toBe(0);
  expect(metrics.exportVectorCellCount).toBe(metrics.rows * metrics.columns);
  expect(metrics.exportVectorBuckets).toBeGreaterThan(0);
  expect(smallLayout.rowDendrogram).toBeTruthy();
  expect(smallLayout.rowLabels).toBeTruthy();
  expect(smallLayout.columnDendrogram).toBeTruthy();
  expect(smallLayout.scale).toBeTruthy();
  expect(largeLayout.matrix.width).toBeGreaterThan(40);
  expect(largeLayout.matrix.height).toBeGreaterThan(60);
  expect(largeLayout.rowDendrogram).toBeNull();
  const matrixGeometry=largeLayout.matrixGeometry;
  const tree=largeLayout.columnDendrogramAudit;
  expect(matrixGeometry).toBeTruthy();
  expect(tree.clipApplied).toBe(true);
  expect(tree.clipUnits).toBe('userSpaceOnUse');
  expect(tree.clip.bottom-tree.clip.top).toBeGreaterThan(20);
  expect(tree.centerline.bottom-tree.centerline.top).toBeGreaterThan(20);
  expect(largeLayout.rowLabels.left).toBeGreaterThanOrEqual(largeLayout.matrix.right - 1);
  expect(largeLayout.scale.left).toBeGreaterThan(largeLayout.rowLabels.right);
  // SVG group client bounds are not clipped paint bounds: Firefox includes
  // stroke expansion and Chromium does not. Verify the actual projected
  // branch geometry and the installed user-space clip, not an engine-specific
  // unpainted bounding box. The terminal boundary must coincide to 0.01 px.
  expect(tree.centerline.top).toBeCloseTo(matrixGeometry.bottom,2);
  expect(tree.clip.top).toBeCloseTo(matrixGeometry.bottom,2);
  expect(tree.centerline.left).toBeGreaterThanOrEqual(matrixGeometry.left);
  expect(tree.centerline.right).toBeLessThanOrEqual(matrixGeometry.right);
  expect(Math.abs(largeLayout.scale.top - largeLayout.matrix.top)).toBeLessThan(3);
  expect(Math.abs(largeLayout.scale.bottom - largeLayout.matrix.bottom)).toBeLessThan(3);
  expect(metrics.responsiveness.ticks).toBeGreaterThan(2);
  expect(metrics.responsiveness.maxGapMs).toBeLessThan(1500);

  const resizeBefore = await page.evaluate(() => {
    const svg = document.getElementById('heatmapSvg');
    const canvas = svg?.querySelector('[data-export-layer="heatmap-cells"] canvas') || null;
    const rowLabel = svg?.querySelector('[data-layer="row-labels"] > text') || null;
    const scale = svg?.querySelector('.heatmap-color-scale') || null;
    const title = svg?.querySelector('text[data-font-role="graphTitle"]') || null;
    const matrix = svg?.querySelector('[data-heatmap-cell-hit-layer="1"]') || null;
    window.__heatmapHeavyResizeCanvas = canvas;
    window.__heatmapHeavyResizeRowLabel = rowLabel;
    window.__heatmapHeavyResizeScale = scale;
    const canvasRect = canvas?.getBoundingClientRect?.() || null;
    const matrixRect = matrix?.getBoundingClientRect?.() || null;
    const scaleRect = scale?.getBoundingClientRect?.() || null;
    const titleRect = title?.getBoundingClientRect?.() || null;
    return {
      revision: Number(svg?.dataset?.heatmapCanvasRevision || 0),
      titleWidth: titleRect?.width || 0,
      titleHeight: titleRect?.height || 0,
      width: canvasRect?.width || 0,
      height: canvasRect?.height || 0,
      matrixWidth: matrixRect?.width || 0,
      scaleLeft: scaleRect?.left || 0
    };
  });
  const handle = page.locator('#heatmapGraphPanel .svgbox .resizer-vertical').first();
  await expect(handle).toBeVisible();
  const handleBox = await handle.boundingBox();
  expect(handleBox).toBeTruthy();
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 90, startY, { steps: 12 });
  await waitForAnimationFrame(page);
  const resizeDuring = await page.evaluate(() => {
    const svg = document.getElementById('heatmapSvg');
    const canvas = svg?.querySelector('[data-export-layer="heatmap-cells"] canvas') || null;
    const rowLabel = svg?.querySelector('[data-layer="row-labels"] > text') || null;
    const scale = svg?.querySelector('.heatmap-color-scale') || null;
    const title = svg?.querySelector('text[data-font-role="graphTitle"]') || null;
    const matrix = svg?.querySelector('[data-heatmap-cell-hit-layer="1"]') || null;
    const canvasRect = canvas?.getBoundingClientRect?.() || null;
    const matrixRect = matrix?.getBoundingClientRect?.() || null;
    const scaleRect = scale?.getBoundingClientRect?.() || null;
    const titleRect = title?.getBoundingClientRect?.() || null;
    return {
      sameCanvas: canvas === window.__heatmapHeavyResizeCanvas,
      titleWidth: titleRect?.width || 0,
      titleHeight: titleRect?.height || 0,
      sameRowLabel: rowLabel === window.__heatmapHeavyResizeRowLabel,
      sameScale: scale === window.__heatmapHeavyResizeScale,
      resizeActive: svg?.closest('.svgbox')?.dataset?.heatmapResizeActive === 'true',
      liveProjection: svg?.dataset?.heatmapLiveResizeProjection === 'true',
      reuseActive: svg?.dataset?.heatmapCanvasResizeReuse === 'true',
      layerReuse: svg?.querySelector('[data-export-layer="heatmap-cells"]')?.getAttribute('data-resize-reused') === 'true',
      revision: Number(svg?.dataset?.heatmapCanvasRevision || 0),
      width: canvasRect?.width || 0,
      height: canvasRect?.height || 0,
      matrixWidth: matrixRect?.width || 0,
      scaleLeft: scaleRect?.left || 0
    };
  });
  expect(resizeDuring.sameCanvas).toBe(true);
  expect(resizeDuring.sameRowLabel).toBe(true);
  expect(resizeDuring.sameScale).toBe(true);
  expect(resizeDuring.resizeActive).toBe(true);
  expect(resizeDuring.liveProjection).toBe(true);
  expect(resizeDuring.reuseActive).toBe(true);
  expect(resizeDuring.layerReuse).toBe(true);
  expect(resizeDuring.revision).toBe(resizeBefore.revision);
  expect(Math.abs(resizeDuring.width - resizeBefore.width)).toBeGreaterThan(5);
  expect(Math.abs(resizeDuring.matrixWidth - resizeBefore.matrixWidth)).toBeGreaterThan(5);
  expect(Math.abs(resizeDuring.scaleLeft - resizeBefore.scaleLeft)).toBeGreaterThan(5);
  expect(Math.abs(resizeDuring.titleWidth - resizeBefore.titleWidth)).toBeLessThan(1.5);
  expect(Math.abs(resizeDuring.titleHeight - resizeBefore.titleHeight)).toBeLessThan(1.5);

  await page.mouse.up();
  await page.waitForFunction(previousRevision => {
    const svg = document.getElementById('heatmapSvg');
    const canvas = svg?.querySelector('[data-export-layer="heatmap-cells"] canvas') || null;
    return Number(svg?.dataset?.heatmapCanvasRevision || 0) > previousRevision
      && svg?.dataset?.heatmapCanvasResizeReuse !== 'true'
      && canvas !== window.__heatmapHeavyResizeCanvas;
  }, resizeBefore.revision, { timeout: 30_000 });
  const resizeAfter = await page.evaluate(() => {
    const svg = document.getElementById('heatmapSvg');
    const canvas = svg?.querySelector('[data-export-layer="heatmap-cells"] canvas') || null;
    const rowLabel = svg?.querySelector('[data-layer="row-labels"] > text') || null;
    return {
      newCanvas: canvas !== window.__heatmapHeavyResizeCanvas,
      newRowLabelProjection: rowLabel !== window.__heatmapHeavyResizeRowLabel,
      resizeActive: svg?.closest('.svgbox')?.dataset?.heatmapResizeActive === 'true',
      liveProjection: svg?.dataset?.heatmapLiveResizeProjection === 'true',
      reuseActive: svg?.dataset?.heatmapCanvasResizeReuse === 'true',
      revision: Number(svg?.dataset?.heatmapCanvasRevision || 0),
      draw: window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.draw || null
    };
  });
  expect(resizeAfter.newCanvas).toBe(true);
  expect(resizeAfter.newRowLabelProjection).toBe(true);
  expect(resizeAfter.resizeActive).toBe(false);
  expect(resizeAfter.liveProjection).toBe(false);
  expect(resizeAfter.reuseActive).toBe(false);
  expect(resizeAfter.revision).toBeGreaterThan(resizeBefore.revision);
  expect(resizeAfter.draw?.viewOnly).toBe(true);
  expect(issues.critical).toEqual([]);
});

test('Data-values row clustering accepts the exact 512-item boundary and rejects 513 before dispatch', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true });
  const lines = fs.readFileSync(LARGE_VALUES_CSV, 'utf8').trim().split(/\r?\n/);
  const importRows = async count => {
    await page.locator('#heatmapFile').evaluate(input => { input.dataset.importOptionsConfirmed = 'true'; });
    await page.locator('#heatmapFile').setInputFiles({
      name: 'bounded-values.csv', mimeType: 'text/csv',
      buffer: Buffer.from(lines.slice(0, count + 1).join('\n'))
    });
  };
  await page.locator('#heatmapView').selectOption('values');
  await importRows(512);
  await page.waitForFunction(() => window.Components.heatmap.__testHooks.getRenderCommitMeta()?.rowCount === 512);
  await page.locator('#heatmapClusterGenes').check();
  await page.waitForFunction(() => {
    const tree = document.querySelector('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]');
    return tree?.getAttribute('data-dendrogram-branch-count') === '511'
      && window.Components.heatmap.__testHooks.getWorkerRecords().some(record => record.itemCount === 512 && record.status === 'done');
  });
  const layout = await readHeatmapLayout(page);
  const tree = layout.rowDendrogramAudit;
  const matrix = layout.matrixGeometry;
  expect(matrix).toBeTruthy();
  expect(tree.clipApplied).toBe(true);
  expect(tree.clipUnits).toBe('userSpaceOnUse');
  expect(tree.centerline.right - tree.centerline.left).toBeGreaterThan(20);
  expect(tree.clip.right - tree.clip.left).toBeGreaterThan(20);
  // As for the column tree above, browser group bounds can include paint
  // outside the actual clip. Require the projected branch and clip boundary
  // to meet the matrix exactly, without changing either authored geometry.
  expect(tree.centerline.right).toBeCloseTo(matrix.left, 2);
  expect(tree.clip.right).toBeCloseTo(matrix.left, 2);
  expect(tree.centerline.top).toBeGreaterThanOrEqual(matrix.top);
  expect(tree.centerline.bottom).toBeLessThanOrEqual(matrix.bottom);
  const cluster = await page.evaluate(() => {
    const tree = document.querySelector('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]');
    return {
      worker: window.Components.heatmap.__testHooks.getWorkerRecords().find(record => record.itemCount === 512 && record.status === 'done'),
      paths: tree.querySelectorAll('path').length,
      segments: Number(tree.getAttribute('data-dendrogram-segment-count')),
      rawSegments: Number(tree.getAttribute('data-dendrogram-raw-segment-count')),
      pathLength: tree.querySelector('path')?.getAttribute('d')?.length
    };
  });
  expect(cluster.worker.algorithm).toBe('average-correlation-vector');
  expect(cluster.paths).toBe(1);
  expect(cluster.segments).toBeGreaterThan(1);
  expect(cluster.segments).toBeLessThanOrEqual(cluster.rawSegments);
  expect(cluster.pathLength).toBeGreaterThan(100);
  expect(cluster.pathLength).toBeLessThan(650000);

  await importRows(513);
  await expect(page.locator('#heatmapGraphPanel')).toContainText('The supported limit is 512 items.');
  expect(await page.evaluate(() => window.Components.heatmap.__testHooks.getWorkerRecords()
    .some(record => record.itemCount === 513))).toBe(false);
  await waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true, requireIdle: true, requirePublished: false
  });
  const blocked = await readHeatmapPublication(page);
  expect(blocked.ownerStats?.type).toBe('empty');
  expect(blocked.canonicalStats).toMatchObject({ type: 'empty', message: blocked.ownerStats.message });
  expect(blocked).toMatchObject({ reportMatches: true, canonicalResult: false, liveResult: false, cache: null });
  await page.locator('#heatmapClusterGenes').uncheck();
  await page.waitForFunction(() => window.Components.heatmap.__testHooks.getRenderCommitMeta()?.rowCount === 513);
  await expect(page.locator('#heatmapSvg .heatmap-dendrogram[data-dendrogram-orientation="vertical"]')).toHaveCount(0);
  expect(issues.critical).toEqual([]);
});
async function readHeatmapPublication(page) {
  return page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const owner = Components.heatmap.__testHooks.getSession(tab.id);
    const hot = Shared.hot.getOwnedTable(tab);
    const manager = Shared.hot.getAttachedDataViewsManager(hot);
    const raw = manager.serialize({ includeData: true }).views.find(v => v.kind === 'raw');
    return {
      raw: raw.data,
      clustering: tab.payload.config.clustering,
      ownerClustering: owner.state.controls.clustering,
      canonicalStats: tab.payload.stats ?? null,
      ownerStats: owner.results.stats ?? null,
      reportMatches: JSON.stringify(tab.payload.config.statsPanelModel) === JSON.stringify(owner.results.statsPanelModel),
      canonicalResult: !!tab.payload.dataViews?.views.some(v => v.transformSpec?.type === 'heatmapCorrelationMatrix'),
      liveResult: manager.getViews().some(v => v.transformSpec?.type === 'heatmapCorrelationMatrix'),
      cache: tab.payload.renderModelCache ?? null
    };
  });
}

async function expectTerminalHeatmapPublication(page, before, message) {
  await expect(page.locator('#heatmapGraphPanel')).toContainText(message);
  await waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true, requireIdle: true, requirePublished: false
  });
  const result = await readHeatmapPublication(page);
  expect(result.raw).toEqual(before.raw);
  expect(result.ownerStats).toMatchObject({ type: 'empty', message: expect.stringContaining(message) });
  expect(result.canonicalStats).toMatchObject({ type: 'empty', message: result.ownerStats.message });
  expect(result).toMatchObject({ reportMatches: true, canonicalResult: false, liveResult: false, cache: null });
}

test('Row correlation over the pairwise limit publishes a terminal empty result', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true });
  const lines = fs.readFileSync(LARGE_VALUES_CSV, 'utf8').trim().split(/\r?\n/);
  await page.locator('#heatmapView').selectOption('corr-columns');
  await page.locator('#heatmapFile').evaluate(input => { input.dataset.importOptionsConfirmed = 'true'; });
  await page.locator('#heatmapFile').setInputFiles({
    name: 'over-limit-correlation.csv', mimeType: 'text/csv',
    buffer: Buffer.from(lines.slice(0, 514).join('\n'))
  });
  const ready = () => waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true, requireIdle: true, requirePublished: true
  });
  await ready();
  const before = await readHeatmapPublication(page);
  expect(before.raw.length).toBe(514);
  expect(before.clustering.rows.enabled).toBe(false);
  expect(before.clustering.columns.enabled).toBe(true);
  expect(before.ownerClustering).toEqual(before.clustering);
  expect(before.clustering.columns.showDendrogram).toBe(true);
  await expect(page.locator('#heatmapClusterArrays')).toBeChecked();
  expect(before.canonicalStats?.type).toBe('correlation');
  expect(before.canonicalResult).toBe(true);
  await page.locator('#heatmapView').selectOption('corr-rows');
  await expectTerminalHeatmapPublication(page, before, 'The supported limit is 512 items.');
  const blocked = await readHeatmapPublication(page);
  expect(blocked.clustering).toEqual(before.clustering);
  expect(blocked.ownerClustering).toEqual(before.clustering);
  await page.locator('#heatmapView').selectOption('corr-columns');
  await ready();
  const after = await readHeatmapPublication(page);
  expect(after.raw).toEqual(before.raw);
  expect(after.clustering).toEqual(before.clustering);
  expect(after.ownerClustering).toEqual(before.clustering);
  expect(after.canonicalStats).toEqual(before.canonicalStats);
  expect(after).toMatchObject({ reportMatches: true, canonicalResult: true, liveResult: true });
  expect(issues.critical).toEqual([]);
});

test('Invalid Euclidean row clustering publishes a terminal empty correlation result', async ({ page }) => {
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true });
  await page.locator('#heatmapView').selectOption('corr-rows');
  await page.locator('#heatmapFile').evaluate(input => { input.dataset.importOptionsConfirmed = 'true'; });
  await page.locator('#heatmapFile').setInputFiles({
    name: 'disjoint-observations.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Feature,A,B,C,D\nRow A,1,2,,\nRow B,,,3,4\nRow C,2,4,6,8\n')
  });
  await page.locator('#heatmapClusterGenes').check();
  await page.locator('#heatmapGenesMetric').selectOption('pearson');
  const ready = () => waitForComponentOwnerReady(page, 'heatmap', {
    requireMountedRoot: true, requireIdle: true, requirePublished: true
  });
  await ready();
  const before = await readHeatmapPublication(page);
  expect(before.canonicalStats?.type).toBe('correlation');
  expect(before.canonicalResult).toBe(true);
  await page.locator('#heatmapGenesMetric').selectOption('euclidean');
  await expectTerminalHeatmapPublication(page, before, 'Euclidean clustering requires a shared observed coordinate');
  await page.locator('#heatmapGenesMetric').selectOption('pearson');
  await ready();
  const after = await readHeatmapPublication(page);
  expect(after.raw).toEqual(before.raw);
  expect(after.clustering).toEqual(before.clustering);
  expect(after.canonicalStats).toEqual(before.canonicalStats);
  expect(after).toMatchObject({ reportMatches: true, canonicalResult: true, liveResult: true });
  await page.locator('#heatmapView').selectOption('corr-columns');
  await ready();
  await page.locator('#heatmapClusterArrays').check();
  await page.locator('#heatmapArraysMetric').selectOption('spearman');
  await ready();
  const columns = await readHeatmapPublication(page);
  expect(columns.clustering.rows).toEqual(before.clustering.rows);
  expect(columns.clustering.columns.metric).toBe('spearman');
  await page.locator('#heatmapView').selectOption('corr-rows');
  await ready();
  const rows = await readHeatmapPublication(page);
  expect(rows.clustering).toEqual(columns.clustering);
  expect(rows.ownerClustering).toEqual(columns.clustering);
  expect(rows.canonicalStats).toEqual(before.canonicalStats);
  expect(issues.critical).toEqual([]);
});
