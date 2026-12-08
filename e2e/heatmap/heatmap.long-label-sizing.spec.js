const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForAnimationFrame } = require('../helpers/contractWaits');

const longLabel = 'sdfsdffffffffffffffffffffffffffffffffffffff';
const fixture = [
  ['Nuclear feature', 'WDBC-M-012', 'WDBC-M-012', 'WDBC-M-026'],
  ['Mean Radius', .7851, .2387, .5749], ['Mean Texture', -1.734, -.3719, -.6422],
  ['Mean Perimeter', .9085, .2339, .6695], ['Mean Area', .7077, .1446, .4817],
  ['Mean Smoothness', 1.3938, .0944, 1.4061], ['Mean Compactness', 2.2156, .1994, 1.5363],
  ['Mean Concavity', 1.736, -.1286, 1.0183], ['Mean Concave Points', 1.7359, .1365, 1.5977],
  ['Mean Symmetry', 1.669, .0075, 3.4573], ['Mean Fractal Dimension', 2.2054, -.291, 1.5663],
  ['Radius Error', 2.4799, .2375, 2.2934], ['Texture Error', -.5265, -.4202, -.4321],
  ['Perimeter Error', 2.5589, .1534, 1.9303], ['Area Error', 2.783, .2257, 1.7007],
  ['Smoothness Error', -.2372, -.3689, .1045]
];

async function geometry(page, label) {
  await page.waitForFunction(expected => {
    const svg = document.getElementById('heatmapSvg');
    return svg?.dataset.heatmapRenderComplete === 'true'
      && Array.from(svg.querySelectorAll('[data-font-role="columnLabel"]'))
        .some(node => node.textContent === expected);
  }, label);
  let previous;
  for(let attempt = 0; attempt < 60; attempt += 1){
    await waitForAnimationFrame(page, 2);
    const current = await page.evaluate(() => {
      const svg = document.getElementById('heatmapSvg');
      const rect = node => {
        const r = node.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return {
        frame: rect(svg),
        matrix: rect(svg.querySelector('[data-heatmap-cell-hit-layer]')),
        title: rect(svg.querySelector('[data-font-role="graphTitle"]')),
        columns: rect(svg.querySelector('[data-layer="column-labels"]')),
        rows: rect(svg.querySelector('[data-layer="row-labels"]')),
        bar: rect(svg.querySelector('[data-heatmap-color-scale-bar]')),
        cellSize: svg.dataset.parameterConfigCellSize,
        fontSize: svg.dataset.parameterConfigFontSize
      };
    });
    if(previous && JSON.stringify(current) === JSON.stringify(previous)) return current;
    previous = current;
  }
  throw new Error('Heatmap geometry did not settle');
}

for(const view of ['corr-columns', 'corr-rows']){
  test(`Heatmap ${view} fits a long edited header without runaway shrinkage`, async ({ page }) => {
    test.setTimeout(90_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true });
    const data = view === 'corr-columns' ? fixture : fixture[0].map((_, col) => fixture.map(row => row[col]));
    await page.evaluate(matrix => window.Components.heatmap.__getState().hot.loadData(matrix), data);
    await page.selectOption('#heatmapView', view);
    const before = await geometry(page, 'WDBC-M-012');

    // Exercise the actual grid editor and its header-change redraw path.
    const header = view === 'corr-columns'
      ? '#heatmapHot .ag-floating-top-container .ag-cell[col-id="c1"]'
      : '#heatmapHot .ag-pinned-left-cols-container .ag-row[row-index="0"] .ag-cell[col-id="c0"]';
    await page.locator(header).dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(longLabel);
    await page.keyboard.press('Enter');
    const edited = await geometry(page, longLabel);

    expect(edited.matrix.width).toBeGreaterThan(before.matrix.width * .52);
    expect(Math.abs(edited.matrix.width - edited.matrix.height)).toBeLessThan(.5);
    expect(edited.title.top).toBeGreaterThanOrEqual(edited.frame.top - 1);
    expect(edited.columns.top - edited.title.bottom).toBeGreaterThanOrEqual(3);
    expect(edited.columns.top - edited.title.bottom).toBeLessThan(32);
    expect(edited.bar.left).toBeGreaterThan(edited.rows.right);
    expect(edited.frame).toEqual(before.frame);
    expect(edited.cellSize).toBe(before.cellSize);
    expect(edited.fontSize).toBe(before.fontSize);

    await page.evaluate(() => window.Components.heatmap.draw());
    const redrawn = await geometry(page, longLabel);
    expect(Math.abs(redrawn.matrix.width - edited.matrix.width)).toBeLessThan(.5);
    expect(Math.abs(redrawn.matrix.top - edited.matrix.top)).toBeLessThan(.5);

    await page.evaluate(({ row, col }) => {
      window.Components.heatmap.__getState().hot.setDataAtCell(row, col, 'WDBC-M-012', 'edit');
    }, view === 'corr-columns' ? { row: 0, col: 1 } : { row: 1, col: 0 });
    const restored = await geometry(page, 'WDBC-M-012');
    expect(Math.abs(restored.matrix.width - before.matrix.width)).toBeLessThan(.5);
    expect(Math.abs(restored.matrix.top - before.matrix.top)).toBeLessThan(.5);
  });
}
