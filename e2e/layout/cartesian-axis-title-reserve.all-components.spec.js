const { test, expect } = require('@playwright/test');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');

const CARTESIAN_COMPONENTS = [
  { type: 'box', pageId: 'boxPage' },
  { type: 'scatter', pageId: 'scatterPage' },
  { type: 'pca', pageId: 'pcaPage' },
  { type: 'line', pageId: 'linePage' },
  { type: 'roc', pageId: 'rocPage' },
  { type: 'survival', pageId: 'survivalPage' },
  { type: 'hist', pageId: 'histPage' },
  { type: 'pie', pageId: 'piePage', chartType: 'pie' },
  { type: 'pie', pageId: 'piePage', chartType: 'donut' },
  { type: 'pie', pageId: 'piePage', chartType: 'stacked' }
];

async function captureCartesianTitleGeometry(svg, targetRole = 'graphTitle'){
  return svg.evaluate((node, targetRole) => {
    const bounds = node.getBBox();
    const graphTitle = node.querySelector('text[data-font-role="graphTitle"]');
    const targetTitle = node.querySelector(`text[data-font-role="${targetRole}"]`);
    const graphFrame = node.closest('.svgbox');
    const graphFrameRect = graphFrame?.getBoundingClientRect?.();
    const graphFrameStyle = graphFrame ? getComputedStyle(graphFrame) : null;
    const svgRect = node.getBoundingClientRect();
    const titleRect = graphTitle?.getBoundingClientRect?.();
    const screenMatrix = node.getScreenCTM?.();
    const zoom = Number(graphFrame?.dataset?.resizerZoomLevel || 1);
    const rootInverse = node.getScreenCTM()?.inverse?.() || null;
    const toSvgBounds = target => {
      if(!target) return null;
      let box = null;
      try{ box = target.getBBox?.(); }catch(_err){ return null; }
      if(!box || !(box.width > 0) || !(box.height > 0)) return null;
      let transform = null;
      if(rootInverse){
        try{ transform = rootInverse.multiply(target.getScreenCTM?.()); }catch(_err){}
      }
      const points = [
        [box.x, box.y], [box.x + box.width, box.y],
        [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]
      ].map(([x, y]) => transform
        ? { x: transform.a * x + transform.c * y + transform.e, y: transform.b * x + transform.d * y + transform.f }
        : { x, y });
      if(points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;
      return {
        minX: Math.min(...points.map(point => point.x)),
        minY: Math.min(...points.map(point => point.y)),
        maxX: Math.max(...points.map(point => point.x)),
        maxY: Math.max(...points.map(point => point.y))
      };
    };
    const traceBounds = Array.from(node.querySelectorAll('[data-pie-trace="1"]'))
      .map(toSvgBounds).filter(Boolean);
    const shapeBounds = traceBounds.length ? {
      minX: Math.min(...traceBounds.map(item => item.minX)),
      minY: Math.min(...traceBounds.map(item => item.minY)),
      maxX: Math.max(...traceBounds.map(item => item.maxX)),
      maxY: Math.max(...traceBounds.map(item => item.maxY))
    } : null;
    const svgViewBox = String(node.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const firstLineBaseline = role => {
      const title = node.querySelector(`text[data-font-role="${role}"]`);
      const line = title?.querySelector('tspan[data-title-line="1"]') || title;
      if(!line) return null;
      const baseline = Number(line.getAttribute('y') || title.getAttribute('y'));
      if(!Number.isFinite(baseline)) return null;
      const point = node.createSVGPoint();
      point.x = 0;
      point.y = baseline;
      const matrix = line.getScreenCTM();
      return rootInverse && matrix ? point.matrixTransform(matrix).matrixTransform(rootInverse).y : baseline;
    };
    return {
      isCartesian: node.dataset.cartesianLayoutComplete === 'true',
      plotX: Number(node.dataset.cartesianPlotX),
      plotY: Number(node.dataset.cartesianPlotY),
      plotWidth: Number(node.dataset.cartesianPlotWidth),
      plotHeight: Number(node.dataset.cartesianPlotHeight),
      graphTitleAnchorX: Number(graphTitle?.getAttribute('x')),
      graphTitleText: graphTitle?.dataset?.titleBlockText || graphTitle?.textContent || '',
      graphTitleFontPx: graphTitle ? Number.parseFloat(getComputedStyle(graphTitle).fontSize) : 0,
      graphTitleRect: titleRect ? { left: titleRect.left, right: titleRect.right, top: titleRect.top, bottom: titleRect.bottom, width: titleRect.width, height: titleRect.height } : null,
      targetTitleRect: (() => {
        const rect = targetTitle?.getBoundingClientRect?.();
        return rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height } : null;
      })(),
      graphTitleBounds: toSvgBounds(graphTitle),
      targetTitleBounds: toSvgBounds(targetTitle),
      legendBounds: Array.from(node.querySelectorAll('[data-legend-viewport-content="true"]'))
        .filter(legend => getComputedStyle(legend).visibility === 'visible' && getComputedStyle(legend).display !== 'none')
        .map(toSvgBounds).filter(Boolean),
      shapeBounds,
      svgRect: { left: svgRect.left, right: svgRect.right, top: svgRect.top, bottom: svgRect.bottom },
      frameRect: graphFrameRect ? { left: graphFrameRect.left, right: graphFrameRect.right, top: graphFrameRect.top, bottom: graphFrameRect.bottom } : null,
      renderedScaleX: Number(screenMatrix?.a) || 0,
      graphFrameFlowWidth: graphFrameRect
        ? (graphFrameRect.width + (Number.parseFloat(graphFrameStyle?.marginLeft || '0') || 0)
          + (Number.parseFloat(graphFrameStyle?.marginRight || '0') || 0)) / zoom
        : 0,
      graphFrameExtraLeft: Number.parseFloat(graphFrame?.style?.getPropertyValue('--graph-content-extra-left') || '0') || 0,
      graphFrameExtraRight: Number.parseFloat(graphFrame?.style?.getPropertyValue('--graph-content-extra-right') || '0') || 0,
      graphFrameExtraTop: Number.parseFloat(graphFrame?.style?.getPropertyValue('--graph-content-extra-top') || '0') || 0,
      graphFrameExtraBottom: Number.parseFloat(graphFrame?.style?.getPropertyValue('--graph-content-extra-bottom') || '0') || 0,
      titleBaselines: {
        graph: firstLineBaseline('graphTitle'),
        x: firstLineBaseline('xTitle'),
        y: firstLineBaseline('yTitle')
      },
      translationX: Number(node.dataset.cartesianPlotTranslationX),
      translationY: Number(node.dataset.cartesianPlotTranslationY),
      requiredLeft: Number(node.dataset.cartesianRequiredLeft),
      baselineLeft: Number(node.dataset.cartesianBaselineLeft),
      generation: Number(node.dataset.cartesianLayoutGeneration),
      layout: {
        userHeight: Number(node.dataset.cartesianUserHeight),
        baselineBottom: Number(node.dataset.cartesianBaselineBottom),
        requiredBottom: Number(node.dataset.cartesianRequiredBottom),
        plotBottom: Number(node.dataset.cartesianPlotY) + Number(node.dataset.cartesianPlotHeight),
        planBottomReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionBottom),
        planLeftReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionLeft),
        planTopReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionTop),
        planRightReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionRight),
        titleLineExtensions: node.__cartesianLayoutPlan?.titleLineExtensions || null
      },
      baseWidth: Number(node.dataset.graphContentBaseWidth),
      baseHeight: Number(node.dataset.graphContentBaseHeight),
      renderedScaleY: Number(node.dataset.graphContentRenderedScaleY),
      svgHeight: Number(node.getAttribute('height')),
      reserves: {
        left: Number(node.dataset.graphContentReserveLeft) || 0,
        right: Number(node.dataset.graphContentReserveRight) || 0,
        top: Number(node.dataset.graphContentReserveTop) || 0,
        bottom: Number(node.dataset.graphContentReserveBottom) || 0
      },
      summaryCarry: node.dataset.statsFigureSummaryCarried === '1'
        ? Number(node.dataset.statsFigureSummaryCarryReserveBottom) || 0
        : 0,
      summaryReserve: node.querySelector('g[data-stats-figure-summary="1"]')
        ? Number(node.dataset.statsFigureSummaryReserveBottom) || 0
        : 0,
      contentBounds: {
        minX: Number(bounds.x),
        minY: Number(bounds.y),
        maxX: Number(bounds.x + bounds.width),
        maxY: Number(bounds.y + bounds.height)
      },
      viewBox: svgViewBox
    };
  }, targetRole);
}

function expectViewportToMatchMeasuredOverflow(before, after, componentType, role){
  const expected = {
    left: Math.max(before.reserves.left, -after.contentBounds.minX, after.layout.planLeftReserve || 0, 0),
    right: Math.max(
      before.reserves.right,
      after.contentBounds.maxX - after.baseWidth,
      after.layout.planRightReserve || 0,
      0
    ),
    top: Math.max(before.reserves.top, -after.contentBounds.minY, after.layout.planTopReserve || 0, 0),
    bottom: Math.max(
      before.reserves.bottom,
      after.contentBounds.maxY - after.baseHeight + after.summaryCarry,
      after.summaryReserve,
      after.layout.planBottomReserve || 0,
      0
    )
  };
  for(const side of ['left', 'right', 'top', 'bottom']){
    expect(after.reserves[side], `${componentType} ${role} title ${side} reserve ${JSON.stringify({ before, after, expected })}`)
      // SVG viewport and measured text bounds can differ by a fraction of a
      // CSS pixel across redraws; keep the geometry error below half a pixel.
      .toBeCloseTo(expected[side], 0);
  }
}


function expectViewportToContainMeasuredTitle(after, componentType, role){
  const bounds = after.targetTitleBounds;
  expect(bounds, `${componentType} ${role} title has measurable rendered bounds`).not.toBeNull();
  const expected = {
    left: Math.max(0, -bounds.minX),
    right: Math.max(0, bounds.maxX - after.baseWidth),
    top: Math.max(0, -bounds.minY),
    bottom: Math.max(0, bounds.maxY - after.baseHeight)
  };
  for(const side of ['left', 'right', 'top', 'bottom']){
    expect(after.reserves[side], `${componentType} ${role} title ${side} reserve`)
      .toBeGreaterThanOrEqual(expected[side] - 0.5);
  }
  const [minX, minY, width, height] = after.viewBox;
  expect(bounds.minX).toBeGreaterThanOrEqual(minX - 0.5);
  expect(bounds.maxX).toBeLessThanOrEqual(minX + width + 0.5);
  expect(bounds.minY).toBeGreaterThanOrEqual(minY - 0.5);
  expect(bounds.maxY).toBeLessThanOrEqual(minY + height + 0.5);
  const visibleFrame = {
    left: after.frameRect.left - after.graphFrameExtraLeft,
    right: after.frameRect.right + after.graphFrameExtraRight,
    top: after.frameRect.top - after.graphFrameExtraTop,
    bottom: after.frameRect.bottom + after.graphFrameExtraBottom
  };
  for(const outer of [after.svgRect, visibleFrame]){
    expect(after.targetTitleRect.left, `${componentType} ${role} title left edge`).toBeGreaterThanOrEqual(outer.left - 1);
    expect(after.targetTitleRect.right, `${componentType} ${role} title right edge`).toBeLessThanOrEqual(outer.right + 1);
    expect(after.targetTitleRect.top, `${componentType} ${role} title top edge`).toBeGreaterThanOrEqual(outer.top - 1);
    expect(after.targetTitleRect.bottom, `${componentType} ${role} title bottom edge`).toBeLessThanOrEqual(outer.bottom + 1);
  }
}

async function addTitleLines(page, svg, role, componentType, addedLineCount = 3){
  const title = svg.locator(`text[data-font-role="${role}"]`).first();
  if(await title.count() === 0) return false;
  const before = await captureCartesianTitleGeometry(svg);
  const initial = await title.evaluate(node => node.dataset.titleBlockText || node.textContent || '');
  await title.dblclick();
  const editor = page.locator('.inline-edit-input').last();
  await expect(editor).toBeVisible();
  await editor.fill(initial);
  await editor.press('End');
  const addedLines = [];
  for(let index = 0; index < addedLineCount; index += 1){
    const line = `Added ${role} line ${index + 1}`;
    addedLines.push(line);
    await editor.press('Enter');
    await editor.type(line);
  }
  await expect(editor).toBeVisible();
  await page.mouse.click(3, 3);
  await expect(editor).toBeHidden();
  await expect.poll(() => svg.locator(`text[data-font-role="${role}"]`).first().evaluate(
    node => node.dataset.titleBlockText || node.textContent || ''
  )).toBe([initial, ...addedLines].join('\n'));
  await waitForComponentOwnerReady(page, componentType, {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 30_000
  });

  const after = await svg.evaluate((node, targetRole) => {
    const text = node.querySelector(`text[data-font-role="${targetRole}"]`);
    const lines = Array.from(text?.querySelectorAll('tspan[data-title-line="1"]') || []);
    return {
      lineHeight: Number(text?.dataset?.titleLineHeight) || Number.parseFloat(getComputedStyle(text).fontSize),
      baselines: lines.map(line => Number(line.getAttribute('y'))),
      plotX: Number(node.dataset.cartesianPlotX),
      plotY: Number(node.dataset.cartesianPlotY),
      plotWidth: Number(node.dataset.cartesianPlotWidth),
      plotHeight: Number(node.dataset.cartesianPlotHeight),
      translationX: Number(node.dataset.cartesianPlotTranslationX),
      requiredLeft: Number(node.dataset.cartesianRequiredLeft),
      baselineLeft: Number(node.dataset.cartesianBaselineLeft),
      layout: {
        userHeight: Number(node.dataset.cartesianUserHeight),
        baselineBottom: Number(node.dataset.cartesianBaselineBottom),
        requiredBottom: Number(node.dataset.cartesianRequiredBottom),
        plotBottom: Number(node.dataset.cartesianPlotY) + Number(node.dataset.cartesianPlotHeight),
        planBottomReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionBottom),
        planLeftReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionLeft),
        planTopReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionTop),
        planRightReserve: Number(node.__cartesianLayoutPlan?.contentEnvelope?.extensionRight),
        titleLineExtensions: node.__cartesianLayoutPlan?.titleLineExtensions || null
      },
      baseWidth: Number(node.dataset.graphContentBaseWidth),
      baseHeight: Number(node.dataset.graphContentBaseHeight),
      viewBox: String(node.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number),
      renderedScaleY: Number(node.dataset.graphContentRenderedScaleY),
      svgHeight: Number(node.getAttribute('height')),
      reserves: {
        left: Number(node.dataset.graphContentReserveLeft) || 0,
        right: Number(node.dataset.graphContentReserveRight) || 0,
        top: Number(node.dataset.graphContentReserveTop) || 0,
        bottom: Number(node.dataset.graphContentReserveBottom) || 0
      },
      summaryCarry: node.dataset.statsFigureSummaryCarried === '1'
        ? Number(node.dataset.statsFigureSummaryCarryReserveBottom) || 0
        : 0,
      summaryReserve: node.querySelector('g[data-stats-figure-summary="1"]')
        ? Number(node.dataset.statsFigureSummaryReserveBottom) || 0
        : 0,
      contentBounds: (() => {
        const bounds = node.getBBox();
        return {
          minX: Number(bounds.x),
          minY: Number(bounds.y),
          maxX: Number(bounds.x + bounds.width),
          maxY: Number(bounds.y + bounds.height)
        };
      })(),
      generation: Number(node.dataset.cartesianLayoutGeneration),
      generatedText: text?.dataset?.pcaAxisGeneratedLabel || null
    };
  }, role);
  const afterLayout = await captureCartesianTitleGeometry(svg, role);
  if(componentType === 'pca' && role !== 'graphTitle'){
    await expect.poll(() => title.evaluate(node => node.dataset.pcaAxisGeneratedLabel || ''))
      .toBe([initial, ...addedLines].join('\n'));
  }
  expect(after.baselines).toHaveLength(addedLineCount + 1);
  const renderedFontSize = await svg.locator(`text[data-font-role="${role}"]`).first().evaluate(
    node => Number.parseFloat(getComputedStyle(node).fontSize)
  );
  expect(after.lineHeight).toBeCloseTo(renderedFontSize, 2);
  for(let index = 1; index < after.baselines.length; index += 1){
    expect(after.baselines[index] - after.baselines[index - 1]).toBeCloseTo(after.lineHeight, 2);
  }
  if(componentType === 'pie'){
    expect(afterLayout.shapeBounds).not.toBeNull();
    expect(afterLayout.shapeBounds.maxX - afterLayout.shapeBounds.minX)
      .toBeCloseTo(before.shapeBounds.maxX - before.shapeBounds.minX, 2);
    expect(afterLayout.shapeBounds.maxY - afterLayout.shapeBounds.minY)
      .toBeCloseTo(before.shapeBounds.maxY - before.shapeBounds.minY, 2);
  }else{
    expect(after.plotWidth).toBeCloseTo(before.plotWidth, 2);
    expect(after.plotHeight).toBeCloseTo(before.plotHeight, 2);
  }
  expect(after.baseWidth).toBeCloseTo(before.baseWidth, 2);
  expect(after.baseHeight).toBeCloseTo(before.baseHeight, 2);
  if(before.isCartesian){ expectViewportToMatchMeasuredOverflow(before, after, componentType, role); }
  expectViewportToContainMeasuredTitle(afterLayout, componentType, role);
  for(const bounds of afterLayout.legendBounds){
    const [x, y, width, height] = afterLayout.viewBox;
    expect(bounds.minX, `${componentType} legend left after ${role} edit`).toBeGreaterThanOrEqual(x - 0.5);
    expect(bounds.maxX, `${componentType} legend right after ${role} edit`).toBeLessThanOrEqual(x + width + 0.5);
    expect(bounds.minY, `${componentType} legend top after ${role} edit`).toBeGreaterThanOrEqual(y - 0.5);
    expect(bounds.maxY, `${componentType} legend bottom after ${role} edit`).toBeLessThanOrEqual(y + height + 0.5);
  }
  expect(after.viewBox[0], `${componentType} ${role} viewBox origin X`).toBeCloseTo(-after.reserves.left, 2);
  expect(after.viewBox[1], `${componentType} ${role} viewBox origin Y`).toBeCloseTo(-after.reserves.top, 2);
  expect(after.viewBox[2] - after.baseWidth, `${componentType} ${role} exact SVG width reserve`)
    .toBeCloseTo(after.reserves.left + after.reserves.right, 2);
  expect(after.viewBox[3] - after.baseHeight, `${componentType} ${role} exact SVG height reserve`)
    .toBeCloseTo(after.reserves.top + after.reserves.bottom, 2);
  if(role === 'yTitle'){
    expect(after.plotX - before.plotX, `${componentType} Y-title reserve: ${JSON.stringify({ before, after })}`)
      .toBeCloseTo(addedLineCount * after.lineHeight, 2);
    expect(after.plotY).toBeCloseTo(before.plotY, 2);
  }else if(role === 'graphTitle'){
    if(componentType === 'pie'){
      expect(afterLayout.shapeBounds.minX).toBeCloseTo(before.shapeBounds.minX, 2);
      expect(afterLayout.shapeBounds.minY - before.shapeBounds.minY)
        .toBeCloseTo(addedLineCount * after.lineHeight, 2);
      expect(afterLayout.shapeBounds.maxX - afterLayout.shapeBounds.minX)
        .toBeCloseTo(before.shapeBounds.maxX - before.shapeBounds.minX, 2);
      expect(afterLayout.shapeBounds.maxY - afterLayout.shapeBounds.minY)
        .toBeCloseTo(before.shapeBounds.maxY - before.shapeBounds.minY, 2);
    }else{
      expect(after.plotY - before.plotY, `${componentType} graph-title reserve: ${JSON.stringify({ before, after })}`)
        .toBeCloseTo(addedLineCount * after.lineHeight, 2);
      expect(after.plotX).toBeCloseTo(before.plotX, 2);
    }
    if(Number.isFinite(before.titleBaselines.x) && Number.isFinite(afterLayout.titleBaselines.x)){
      expect(afterLayout.titleBaselines.x - before.titleBaselines.x,
        `${componentType} graph title must move the X title with the plot: ${JSON.stringify({ before, afterLayout })}`)
        .toBeCloseTo(after.plotY - before.plotY, 2);
    }
  }else{
    expect(after.plotX).toBeCloseTo(before.plotX, 2);
    expect(after.plotY).toBeCloseTo(before.plotY, 2);
  }
  return true;
}

async function replaceGraphTitle(page, svg, componentType, value){
  const title = svg.locator('text[data-font-role="graphTitle"]').first();
  const editor = page.locator('.inline-edit-input').last();
  await title.dblclick();
  await expect(editor).toBeVisible();
  await editor.fill(value);
  await page.mouse.click(3, 3);
  await expect(editor).toBeHidden();
  await expect.poll(() => title.evaluate(node => node.dataset.titleBlockText || node.textContent || '')).toBe(value);
  await waitForComponentOwnerReady(page, componentType, {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 30_000
  });
}

async function exportGraphTitle(svg, componentType, expectedTitle){
  return svg.evaluate((node, { type, expectedTitle }) => {
    const xml = window.Shared?.exporter?.svgElementToXml?.(node, `e2e-${type}-long-title`, {
      componentName: type
    });
    if(!xml) return null;
    const exported = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement;
    const textNodes = Array.from(exported.querySelectorAll('text'));
    const title = textNodes.find(candidate => (candidate.textContent || '').includes(expectedTitle)) || null;
    const logicalViewBox = window.Shared?.exportProjection?.parseViewBox?.(
      exported.getAttribute('data-export-logical-view-box')
    );
    return {
      text: title?.textContent || '',
      x: Number(title?.getAttribute('x')),
      anchor: title?.getAttribute('text-anchor') || null,
      logicalViewBox
    };
  }, { type: componentType, expectedTitle });
}

async function changeGraphTitleFontSize(page, svg, componentType, points){
  const title = svg.locator('text[data-font-role="graphTitle"]').first();
  await title.dispatchEvent('click');
  const panel = page.locator('.font-controls-panel[data-open="1"]');
  await expect(panel).toBeVisible();
  const size = panel.locator('input[aria-label="Font size"]');
  const scope = panel.locator('.font-controls-panel__field--scope select');
  const previous = Number(await size.inputValue());
  await scope.selectOption('graph');
  await size.fill(String(points));
  await size.dispatchEvent('change');
  await waitForComponentOwnerReady(page, componentType, { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
  return previous;
}

function expectLongCartesianTitle(before, after){
  expect(after.reserves.left).toBeGreaterThan(before.reserves.left);
  expect(after.reserves.right).toBeGreaterThan(before.reserves.right);
  expect(after.contentBounds.minX).toBeLessThan(0);
  expect(after.contentBounds.maxX).toBeGreaterThan(after.baseWidth);
  expect(after.viewBox[0]).toBeCloseTo(-after.reserves.left, 2);
  expect(after.viewBox[2]).toBeCloseTo(
    after.baseWidth + after.reserves.left + after.reserves.right,
    2
  );
  expect(after.graphTitleAnchorX).toBeCloseTo(before.graphTitleAnchorX, 2);
  expect(after.graphTitleFontPx).toBeCloseTo(before.graphTitleFontPx, 2);
  expect(after.graphTitleRect.height).toBeCloseTo(before.graphTitleRect.height, 0);
  expect(after.renderedScaleX).toBeCloseTo(before.renderedScaleX, 2);
  expect(after.renderedScaleY).toBeCloseTo(before.renderedScaleY, 2);
  const visibleFrame = {
    left: after.frameRect.left - after.graphFrameExtraLeft,
    right: after.frameRect.right + after.graphFrameExtraRight,
    top: after.frameRect.top - after.graphFrameExtraTop,
    bottom: after.frameRect.bottom + after.graphFrameExtraBottom
  };
  for(const outer of [after.svgRect, visibleFrame]){
    expect(after.graphTitleRect.left).toBeGreaterThanOrEqual(outer.left - 1);
    expect(after.graphTitleRect.right).toBeLessThanOrEqual(outer.right + 1);
    expect(after.graphTitleRect.top).toBeGreaterThanOrEqual(outer.top - 1);
    expect(after.graphTitleRect.bottom).toBeLessThanOrEqual(outer.bottom + 1);
  }
  expect(after.graphFrameExtraLeft).toBeGreaterThan(0);
  expect(after.graphFrameExtraRight).toBeGreaterThan(0);
  expect(after.graphFrameFlowWidth).toBeGreaterThan(before.graphFrameFlowWidth);
  if(Number.isFinite(before.plotX) && Number.isFinite(after.plotX)){
    expect(after.plotX).toBeCloseTo(before.plotX, 2);
    expect(after.plotY).toBeCloseTo(before.plotY, 2);
    expect(after.plotWidth).toBeCloseTo(before.plotWidth, 2);
    expect(after.plotHeight).toBeCloseTo(before.plotHeight, 2);
  }else{
    expect(after.shapeBounds).not.toBeNull();
    for(const key of ['minX', 'minY', 'maxX', 'maxY']){
      expect(after.shapeBounds[key]).toBeCloseTo(before.shapeBounds[key], 2);
    }
  }
}

async function openTitleFixture(page, component){
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForComponentOwnerReady(page, component.type, {
    requireMountedRoot: true,
    requireIdle: true,
    timeout: 30_000
  });
  if(component.chartType){
    await page.locator('#pieChartType').selectOption(component.chartType);
    await waitForComponentOwnerReady(page, component.type, {
      requireMountedRoot: true,
      requireIdle: true,
      timeout: 30_000
    });
  }
  const svg = page.locator(`#${component.pageId}:not([hidden]) .svgbox svg`).first();
  if(component.type === 'pie'){
    await expect(svg).toHaveAttribute('data-graph-content-viewport', 'true');
  }else{
    await expect(svg).toHaveAttribute('data-cartesian-layout-complete', 'true');
  }
  return svg;
}

test.setTimeout(120_000);

for(const component of CARTESIAN_COMPONENTS){
  const caseLabel = component.chartType ? `${component.type} ${component.chartType}` : component.type;
  test(`${caseLabel} long graph titles expand the viewport without resizing the plot`, async ({ page }) => {
    const svg = await openTitleFixture(page, component);
    const beforeLongTitle = await captureCartesianTitleGeometry(svg);
    const longTitle = `Centered ${'wide graph title '.repeat(24)}`;
    await replaceGraphTitle(page, svg, component.type, longTitle);
    const afterLongTitle = await captureCartesianTitleGeometry(svg);
    expectViewportToContainMeasuredTitle(afterLongTitle, component.type, 'graphTitle');
    expectLongCartesianTitle(beforeLongTitle, afterLongTitle);
    const exportedTitle = await exportGraphTitle(svg, component.type, longTitle);
    expect(exportedTitle?.text).toBe(longTitle);
    expect(exportedTitle?.x).toBeCloseTo(afterLongTitle.graphTitleAnchorX, 2);
    expect(exportedTitle?.logicalViewBox).toBeTruthy();
    expect(afterLongTitle.graphTitleBounds.minX).toBeGreaterThanOrEqual(exportedTitle.logicalViewBox.minX - 0.5);
    expect(afterLongTitle.graphTitleBounds.maxX).toBeLessThanOrEqual(
      exportedTitle.logicalViewBox.minX + exportedTitle.logicalViewBox.width + 0.5
    );
    await replaceGraphTitle(page, svg, component.type, beforeLongTitle.graphTitleText);
    const restoredShortTitle = await captureCartesianTitleGeometry(svg);
    expect(restoredShortTitle.reserves.left).toBeLessThan(afterLongTitle.reserves.left);
    expect(restoredShortTitle.reserves.right).toBeLessThan(afterLongTitle.reserves.right);
    expect(restoredShortTitle.graphTitleAnchorX).toBeCloseTo(beforeLongTitle.graphTitleAnchorX, 2);
    if(component.type === 'box'){
      const shortTitleGeometry = await captureCartesianTitleGeometry(svg);
      const previousFontSize = await changeGraphTitleFontSize(page, svg, component.type, 28);
      const largerFontGeometry = await captureCartesianTitleGeometry(svg);
      expect(largerFontGeometry.graphTitleFontPx).toBeGreaterThan(shortTitleGeometry.graphTitleFontPx);
      expect(largerFontGeometry.plotWidth).toBeCloseTo(shortTitleGeometry.plotWidth, 2);
      await replaceGraphTitle(page, svg, component.type, longTitle);
      const afterLargeTitle = await captureCartesianTitleGeometry(svg);
      expectLongCartesianTitle(largerFontGeometry, afterLargeTitle);
      expect(afterLargeTitle.graphTitleFontPx).toBeGreaterThan(beforeLongTitle.graphTitleFontPx);
      await replaceGraphTitle(page, svg, component.type, beforeLongTitle.graphTitleText);
      await changeGraphTitleFontSize(page, svg, component.type, previousFontSize);
      expect((await captureCartesianTitleGeometry(svg)).graphTitleText).toBe(beforeLongTitle.graphTitleText);
    }
    if(component.type === 'hist'){
      await page.selectOption('#histSeriesDisplay', 'panels');
      await waitForComponentOwnerReady(page, 'hist', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
      const beforePanelsTitle = await captureCartesianTitleGeometry(svg);
      await replaceGraphTitle(page, svg, 'hist', longTitle);
      expectLongCartesianTitle(beforePanelsTitle, await captureCartesianTitleGeometry(svg));
      await replaceGraphTitle(page, svg, 'hist', beforePanelsTitle.graphTitleText);
    }
  });

  test(`${caseLabel} applicable X/Y titles use exact shared Cartesian reserves`, async ({ page }) => {
    const svg = await openTitleFixture(page, component);
    expect(await addTitleLines(page, svg, 'graphTitle', component.type)).toBe(true);
    // Box and Pie do not expose editable Y-axis titles. Any internal Y-role
    // text in those renderers is not an axis-title editing surface.
    if(component.type !== 'box' && component.type !== 'pie'){
      expect(await addTitleLines(page, svg, 'yTitle', component.type)).toBe(true);
    }
    const hasXTitle = await addTitleLines(page, svg, 'xTitle', component.type);
    if(component.type === 'box' || component.type === 'pie'){
      expect(hasXTitle).toBe(false);
    }else{
      expect(hasXTitle).toBe(true);
    }
  });
}
