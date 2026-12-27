const { test, expect } = require('@playwright/test');
const { COMPONENT_MATRIX, openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

const HISTOGRAM = COMPONENT_MATRIX.find(component => component.type === 'hist');

async function renderHistogram(page, data, reason) {
  await page.evaluate(async ({ matrix, drawReason }) => {
    const component = window.Components?.hist;
    const tab = window.Main?.tabs?.getActiveTab?.();
    const payload = component?.createEmptyPayload?.();
    if (!component || !payload || !tab) {
      throw new Error('Histogram workspace is not ready');
    }
    payload.data = matrix;
    component.loadFromPayload(payload, {
      source: drawReason,
      tab,
      tabId: tab.id,
      skipDraw: true
    });
    await component.draw({ reason: drawReason, tabId: tab.id });
  }, { matrix: data, drawReason: reason });
  await page.waitForFunction(() => {
    const svg = document.querySelector('#histPage:not([hidden]) #histSvg');
    return svg?.querySelector?.('text[data-font-role="graphTitle"]');
  }, null, { timeout: 30_000 });
}

async function captureGeometry(page) {
  return page.evaluate(() => {
    const svg = document.querySelector('#histPage:not([hidden]) #histSvg');
    const title = svg?.querySelector?.('text[data-font-role="graphTitle"]');
    const matrix = title?.getScreenCTM?.();
    const rect = svg?.getBoundingClientRect?.();
    const viewBox = String(svg?.getAttribute?.('viewBox') || '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    return {
      preserveAspectRatio: svg?.getAttribute?.('preserveAspectRatio') || '',
      scaleX: matrix ? Math.hypot(matrix.a, matrix.b) : NaN,
      scaleY: matrix ? Math.hypot(matrix.c, matrix.d) : NaN,
      renderedWidth: rect?.width || 0,
      renderedHeight: rect?.height || 0,
      viewBox,
      legendCount: svg?.querySelectorAll?.('text[data-font-role="legend"]')?.length || 0
    };
  });
}

test('Histogram multi-series legends preserve uniform graph and font scaling', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, HISTOGRAM, { first: true });

  const values = [38, 42, 45, 50, 55, 62, 70, 78, 86, 94];
  await renderHistogram(page, [
    ['Control'],
    ...values.map(value => [value])
  ], 'e2e-hist-single-series-aspect');
  const single = await captureGeometry(page);

  await renderHistogram(page, [
    ['Control', 'Treatment'],
    ...values.map((value, index) => [value, value + (index % 3) + 2])
  ], 'e2e-hist-multi-series-aspect');
  const multiple = await captureGeometry(page);

  expect(single.preserveAspectRatio).toBe('xMidYMid meet');
  expect(multiple.preserveAspectRatio).toBe('xMidYMid meet');
  expect(multiple.legendCount).toBe(2);
  expect(Math.abs(single.scaleX - single.scaleY)).toBeLessThanOrEqual(0.01);
  expect(Math.abs(multiple.scaleX - multiple.scaleY)).toBeLessThanOrEqual(0.01);
  expect(multiple.scaleX).toBeGreaterThanOrEqual(single.scaleX * 0.95);
});


function readHistogramYAxes() {
  const svg = document.querySelector('#histPage:not([hidden]) #histSvg');
  const panels = Array.from(svg?.querySelectorAll('[data-hist-panel-index]') || []);
  const logarithmic = document.querySelector('#histLogY').checked;
  const readValue = node => {
    const label = window.Shared.chartStyle.readMathText(node);
    const power = /^10([⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+)$/.exec(label);
    const superscripts = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
    const value = power ? Math.pow(10, Number(Array.from(power[1], char => superscripts[char]).join(''))) : Number(label);
    return logarithmic ? Math.log10(value) : value;
  };
  return (panels.length ? panels : [svg]).map(root => {
    const ticks = Array.from(root.querySelectorAll('text[data-font-role="yTick"]'))
      .map(node => ({ value: readValue(node), y: Number(node.getAttribute('y')) }))
      .sort((a, b) => a.value - b.value);
    const vertical = Array.from(root.querySelectorAll('line'))
      .filter(node => node.getAttribute('x1') === node.getAttribute('x2'))
      .sort((a, b) => Math.abs(Number(b.getAttribute('y2')) - Number(b.getAttribute('y1')))
        - Math.abs(Number(a.getAttribute('y2')) - Number(a.getAttribute('y1'))))[0];
    const top = Math.min(Number(vertical.getAttribute('y1')), Number(vertical.getAttribute('y2')));
    const low = ticks[0];
    const high = ticks[ticks.length - 1];
    const unitsPerPixel = (high.value - low.value) / (low.y - high.y);
    const max = high.value + (high.y - top) * unitsPerPixel;
    return { max: logarithmic ? Math.pow(10, max) : max, topTick: logarithmic ? Math.pow(10, high.value) : high.value };
  });
}

test('Histogram automatic Y range ends at a tick at smaller defaults and preserves manual limits', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, HISTOGRAM, { first: true, loadExample: true });
  const settled = () => waitForComponentOwnerReady(page, 'hist', {
    requireMountedRoot: true, requirePublished: true, requireIdle: true, timeout: 30_000
  });
  await settled();
  await testInfo.attach('histogram-300px-auto-axis.png', {
    body: await page.locator('#histGraphPanel').screenshot(), contentType: 'image/png'
  });
  const initial = await page.evaluate(readHistogramYAxes);
  expect(initial).toHaveLength(1);
  expect(initial[0].max).toBeCloseTo(100, 5);
  expect(initial[0].topTick).toBeCloseTo(initial[0].max, 5);

  for(const display of ['overlay', 'panels']){
    await page.locator('#histSeriesDisplay').selectOption(display);
    await settled();
    await page.locator('#histYMax').fill('105');
    await page.locator('#histYMax').dispatchEvent('change');
    await settled();
    const manual = await page.evaluate(readHistogramYAxes);
    expect(manual.length).toBe(display === 'panels' ? 2 : 1);
    for(const axis of manual){
      expect(axis.max).toBeCloseTo(105, 5);
    }
    await page.locator('#histYMax').fill('');
    await page.locator('#histYMax').dispatchEvent('change');
    await settled();
    const automatic = await page.evaluate(readHistogramYAxes);
    for(const axis of automatic){
      expect(axis.max).toBeGreaterThan(85);
      expect(axis.topTick).toBeCloseTo(axis.max, 5);
    }
    await page.locator('#histLogY').check();
    await settled();
    await page.locator('#histYMax').fill('105');
    await page.locator('#histYMax').dispatchEvent('change');
    await settled();
    for(const axis of await page.evaluate(readHistogramYAxes)){
      expect(axis.max).toBeCloseTo(105, 5);
    }
    await page.locator('#histYMax').fill('');
    await page.locator('#histYMax').dispatchEvent('change');
    await settled();
    for(const axis of await page.evaluate(readHistogramYAxes)){
      expect(axis.max).toBeCloseTo(100, 5);
      expect(axis.topTick).toBeCloseTo(axis.max, 5);
    }
    await page.locator('#histLogY').uncheck();
    await settled();
  }
});
