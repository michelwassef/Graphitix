const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const COMPONENTS = [
  { type: 'scatter', pageId: 'scatterPage', plotId: 'scatterPlot' },
  { type: 'line', pageId: 'linePage', plotId: 'linePlot' }
];

async function applyManualAxisFrame(page, type) {
  await page.evaluate(async componentType => {
    const component = window.Components[componentType];
    const payload = component.getPayload();
    payload.data = componentType === 'scatter'
      ? [['Label', 'X', 'Y'], ['', 1, 2], ['', 2, 5], ['', 4, 8], ['', 8, 15]]
      : [['X', 'Series A', 'Series B'], [0, 2, 3], [1, 5, 6], [2, 8, 9], [3, 15, 20]];
    Object.assign(payload.config, {
      yMin: '1', yMax: '21', originMode: 'lower',
      equalAxes: false, equalScaleAxes: false
    });
    Object.assign(payload.config.axis, { tickIntervalY: 5, tickStartY: 5 });
    const tab = window.Main.session.getActiveTab();
    window.Main.session.assignTabPayload(tab, payload, { reason: 'e2e-manual-axis-frame' });
    await component.loadFromPayload(payload, {
      tabId: tab.id,
      reason: 'e2e-manual-axis-frame'
    });
  }, type);
  await waitForComponentOwnerReady(page, type, { requireIdle: true, requireMountedRoot: true });
}

async function readAxisSpine(page, component) {
  await waitForComponentOwnerReady(page, component.type, { requireIdle: true, requireMountedRoot: true });
  return page.evaluate(({ plotId }) => {
    const svg = document.querySelector(`#${plotId} svg`);
    const x = svg?.querySelector('line[data-axis-control="1"][data-axis-key="x"]');
    const y = svg?.querySelector('line[data-axis-control="1"][data-axis-key="y"]');
    if (!x || !y) return null;
    return {
      yMin: Number(y.dataset.axisBoundMin),
      yMax: Number(y.dataset.axisBoundMax),
      spineTop: Number(y.getAttribute('y1')),
      spineBottom: Number(y.getAttribute('y2')),
      xAxisY: Number(x.getAttribute('y1')),
      majorTicks: Array.from(svg.querySelectorAll('text[data-font-role="yTick"]'))
        .map(node => Number(node.textContent)).filter(Number.isFinite).sort((a, b) => a - b)
    };
  }, component);
}

for (const component of COMPONENTS) {
  test(`${component.type} Y-axis spine covers non-tick manual limits before and after .graph reopen`, async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await applyManualAxisFrame(page, component.type);

    const assertSpine = async () => {
      const geometry = await readAxisSpine(page, component);
      expect(geometry).not.toBeNull();
      expect({ min: geometry.yMin, max: geometry.yMax }).toEqual({ min: 1, max: 21 });
      expect(geometry.majorTicks).toEqual([5, 10, 15, 20]);
      expect(geometry.spineTop).toBeLessThan(geometry.spineBottom);
      expect(geometry.spineBottom).toBeCloseTo(geometry.xAxisY, 1);
      return geometry;
    };

    const before = await assertSpine();
    const archive = await buildWorkspaceArchive(page, {
      scope: 'workspace', reason: `e2e-${component.type}-manual-axis-frame`
    });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), {
      componentType: component.type
    });
    const after = await assertSpine();
    expect(after.spineBottom - after.spineTop).toBeCloseTo(before.spineBottom - before.spineTop, 1);
  });
}
