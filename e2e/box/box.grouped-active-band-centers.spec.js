const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

const fixture = path.join(__dirname, '..', '..', '__tests__', 'fixtures', 'prism-binary',
  'v10', 'controlled', 'grouped-individual-2-bar-bidirectional.pzfx');

for(const horizontal of [false, true]){
  test(`Box grouped category slots ignore unplotted groups (${horizontal ? 'horizontal' : 'vertical'})`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1550, height: 950 });
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    await waitForComponentOwnerReady(page, 'box', {
      requireMountedRoot: true, requirePublished: true, requireIdle: true
    });
    const box = page.locator('#boxPage:not([hidden])');
    await box.locator('#boxLayoutMode').selectOption('interleaved');
    await box.locator('#boxFlipAxes').setChecked(horizontal);
    await waitForComponentOwnerReady(page, 'box', { requirePublished: true, requireIdle: true });

    const measure = async () => box.locator('#boxPlot svg:not([data-box-pending-render="1"]):not([aria-hidden="true"])')
      .evaluate((svg, useY) => {
        const coord = useY ? 'y' : 'x';
        const ticks = Array.from(svg.querySelectorAll(`[data-box-major-tick-axis="${coord}"]`), node =>
          Number(node.getAttribute(`${coord}1`))).sort((a, b) => a - b);
        const bodies = Array.from(svg.querySelectorAll('[data-box-shape="body"]'))
          .filter(node => node.getAttribute('fill') !== 'none')
          .map(node => {
            const bounds = node.getBBox();
            return {
              center: useY ? bounds.y + bounds.height / 2 : bounds.x + bounds.width / 2,
              width: useY ? bounds.height : bounds.width
            };
          });
        return { ticks, bodies };
      }, horizontal);
    const assertBands = (geometry, count) => {
      expect(geometry.ticks).toHaveLength(3);
      expect(geometry.bodies).toHaveLength(3 * count);
      const pitch = Math.abs(geometry.ticks[1] - geometry.ticks[0]);
      for(const tick of geometry.ticks){
        const bodies = geometry.bodies.filter(body => Math.abs(body.center - tick) < pitch * 0.49)
          .sort((a, b) => a.center - b.center);
        expect(bodies).toHaveLength(count);
        if(count === 1){
          expect(Math.abs(bodies[0].center - tick)).toBeLessThan(0.5);
          expect(bodies[0].width / pitch).toBeCloseTo(2 / 3, 2);
        }else{
          expect(Math.abs((bodies[0].center + bodies[1].center) / 2 - tick)).toBeLessThan(0.5);
          expect(bodies[1].center - bodies[0].center).toBeGreaterThan(bodies[0].width);
        }
      }
    };
    assertBands(await measure(), 2);

    await page.evaluate(async () => {
      const component = window.Components.box;
      const state = component.__getState();
      const hot = state.ensureHotForActiveTab?.() || state.hot;
      const matrix = hot.getData().map(row => row.slice());
      for(let row = 2; row < matrix.length; row++){
        for(let col = 3; col < 6; col++) matrix[row][col] = '';
      }
      hot.loadData(matrix);
      await component.draw({ force: true, reason: 'grouped-active-band-centers-regression' });
    });
    await waitForComponentOwnerReady(page, 'box', { requirePublished: true, requireIdle: true });
    assertBands(await measure(), 1);
  });
}
