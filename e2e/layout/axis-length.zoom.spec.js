const { test, expect } = require('@playwright/test');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady, waitForRenderCacheOutcome } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive } = require('../helpers/archiveDriver');

const cases = ['box', 'scatter', 'line', 'hist', 'roc', 'survival', 'pca', 'pie', 'venn']
  .map(type => ({ type, mode: type === 'venn' ? 'upset' : type === 'pie' ? 'stacked' : 'default' }));

async function inspect(page, type) {
  return page.evaluate(type => {
    const tab = window.Main.session.getActiveTab();
    const root = window.Shared.workspaceTabs.getMountedRoot(tab.id, type);
    const box = root.querySelector('.svgbox');
    const svg = box.querySelector('svg:not(.resizer-options-icon)');
    const axis = svg.querySelector('[data-axis-line="1"][data-axis-key="x"]')
      || svg.querySelector('[data-axis-control="1"][data-axis-key="x"]');
    // Inspect SVG geometry independently of the toolbar measurement helper.
    const matrix = svg.getCTM().inverse().multiply(axis.getCTM());
    const dx = Number(axis.getAttribute('x2')) - Number(axis.getAttribute('x1'));
    const dy = Number(axis.getAttribute('y2')) - Number(axis.getAttribute('y1'));
    const length = Math.hypot(matrix.a * dx + matrix.c * dy, matrix.b * dx + matrix.d * dy);
    const projection = window.Shared.exportProjection.resolve(svg, { componentName: type });
    return {
      tabId: tab.id, length,
      zoom: box.__sharedResizableBoxApi.getZoomLevel(),
      frame: [Number(box.dataset.resizerBaseWidth), Number(box.dataset.resizerBaseHeight)],
      exportSize: [projection.physical.width, projection.physical.height]
    };
  }, type);
}

async function axisInput(page, component) {
  await page.locator(`#${component.pageId} [data-axis-control="1"][data-axis-key="x"]`).first().dispatchEvent('click');
  const input = page.locator('.axis-controls-panel__input--length');
  await expect(input).toBeVisible();
  await expect(input).toBeEnabled();
  return input;
}

async function zoomTo(page, component, zoom) {
  const input = page.locator(`#${component.pageId}`).getByRole('spinbutton', { name: 'Zoom level percent', exact: true });
  await input.fill(String(zoom * 100));
  await input.press('Enter');
  await expect.poll(async () => (await inspect(page, component.type)).zoom).toBe(zoom);
  await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requirePublished: true, requireIdle: true });
}

async function settledGeometry(page, type) {
  let previous;
  let consecutive = 0;
  let state;
  await expect.poll(async () => {
    state = await inspect(page, type);
    const key = JSON.stringify([state.frame, state.length, state.exportSize]);
    consecutive = key === previous ? consecutive + 1 : 0;
    previous = key;
    return consecutive >= 3;
  }, { intervals: [250], timeout: 15_000 }).toBe(true);
  return state;
}

test('Line clipped-data scene remains an editable published owner through archive reopen', async ({ page }, testInfo) => {
  const component = COMPONENT_CATALOG.find(item => item.type === 'line');
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/index.html');
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  const ready = () => waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requirePublished: true, requireIdle: true });
  await ready();
  const read = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const root = Shared.workspaceTabs.getMountedRoot(tab.id, 'line');
    const svg = root.querySelector('#lineSvg');
    return { id: tab.id, data: tab.payload.data, range: [root.querySelector('#lineYMin').value, root.querySelector('#lineYMax').value],
      marks: svg.querySelectorAll('[data-series]').length,
      geometry: [svg.dataset.cartesianAxisLengthX, svg.dataset.cartesianAxisLengthY],
      owner: svg.dataset.graphFrameOwnerTabId, complete: svg.dataset.cartesianLayoutComplete,
      published: Main.components.registry.line.hasRenderedGraph({ tab, tabId: tab.id, root }) };
  });
  const initial = await read();
  expect(initial.marks).toBeGreaterThan(0);
  const min = page.getByRole('spinbutton', { name: 'Y axis minimum', exact: true });
  const max = page.getByRole('spinbutton', { name: 'Y axis maximum', exact: true });
  await max.fill('1000001');
  await max.press('Tab');
  await ready();
  const expanded = await read();
  await min.fill('1000000');
  await min.press('Tab');
  // The actual finished frame is required independently of the readiness predicate.
  await expect.poll(async () => { const s = await read(); return { range:s.range, marks:s.marks, complete:s.complete }; }).toEqual({ range:['1000000','1000001'], marks:0, complete:'true' });
  const clipped = await read();
  await testInfo.attach('clipped-owner', { body: JSON.stringify(clipped), contentType: 'application/json' });
  expect(clipped.owner).toBe(initial.id);
  expect(clipped.data).toEqual(initial.data);
  expect(clipped.published).toBe(true);
  await ready();
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), initial.id)).toBe(true);
  await ready();
  expect(await read()).toEqual(expanded);
  expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), initial.id)).toBe(true);
  await ready();
  expect(await read()).toEqual(clipped);
  await page.locator('#lineSvg').screenshot({ path: testInfo.outputPath('clipped.png') });
  const archives = [];
  for (const includeCache of [true, false]) {
    const archive = await buildWorkspaceArchive(page, { useWorker: false,
      includeRenderCacheInSnapshot: includeCache, captureRenderCacheBeforeSnapshot: includeCache });
    const parsed = await parseWorkspaceArchive(page, archive.base64);
    const saved = parsed.session.tabs.find(tab => tab.type === 'line');
    expect(Boolean(saved.archiveRenderCache)).toBe(includeCache);
    archives.push({ archive, includeCache });
  }
  await openComponentFromWelcome(page, component, { loadExample:true });
  await ready();
  const peer = await read();
  expect(peer.id).not.toBe(initial.id);
  expect(peer.marks).toBeGreaterThan(0);
  await page.locator(`.workspace-tab[data-tab-id="${initial.id}"]`).click();
  await ready();
  expect(await read()).toEqual(clipped);
  for (const { archive, includeCache } of archives) {
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
    await ready();
    const reopened = await read();
    // Archive hydration may assign a fresh runtime tab ID; the published
    // frame must be rehomed to that ID, with all user state unchanged.
    expect(reopened).toEqual({ ...clipped, id: reopened.id, owner: reopened.id });
    if (includeCache) {
      const hit = await waitForRenderCacheOutcome(page, component, { expectedTabId: reopened.id,
        afterCursor: 0, phase: 'hydrate', source: 'archive', outcome: 'hit' });
      await testInfo.attach('clipped-cache-hit', { body: JSON.stringify(hit), contentType: 'application/json' });
    }
    await page.locator('#lineSvg').screenshot({ path: testInfo.outputPath(`clipped-reopened-${includeCache ? 'cached' : 'redrawn'}.png`) });
  }
  await min.fill('');
  await min.press('Tab');
  await max.fill('');
  await max.press('Tab');
  await ready();
  expect((await read()).marks).toBeGreaterThan(0);
  expect((await read()).data).toEqual(initial.data);
});

for (const entry of cases) {
  test(`${entry.type} ${entry.mode}: axis length and edits stay canonical across zoom`, async ({ page }) => {
    test.setTimeout(120_000);
    const component = COMPONENT_CATALOG.find(item => item.type === entry.type);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/index.html');
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    if (entry.mode === 'upset') await page.locator('#vennPlotType').selectOption('upset');
    if (entry.mode === 'stacked') await page.locator('#pieChartType').selectOption('stacked');
    await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requirePublished: true, requireIdle: true });
    await zoomTo(page, component, 1);
    // Mount the Format toolbar before taking the baseline: opening it changes
    // the available viewport and can settle the renderer's initial constraints.
    await axisInput(page, component);
    const before = await settledGeometry(page, entry.type);
    const automaticPcaCache = entry.type === 'pca'
      ? await page.evaluateHandle(() => window.Components.pca.captureRenderCache({ tabId: window.Main.session.getActiveTab().id }))
      : null;
    if (automaticPcaCache) {
      expect(await page.evaluate(cache => window.Components.pca.canRestoreRenderCache(cache, {
        tabId: window.Main.session.getActiveTab().id
      }), automaticPcaCache)).toBe(true);
    }
    for (const zoom of [0.5, 1.5, 1]) {
      await zoomTo(page, component, zoom);
      const input = await axisInput(page, component);
      await expect.poll(async () => Number(await input.inputValue())).toBeCloseTo(before.length, 0);
      const state = await inspect(page, entry.type);
      expect(state.frame).toEqual(before.frame);
      expect(state.length).toBeCloseTo(before.length, 2);
      expect(state.exportSize).toEqual(before.exportSize);
    }
    const target = Math.round(before.length * 1.15);
    await zoomTo(page, component, 0.5);
    let input = await axisInput(page, component);
    await input.fill(String(target));
    await input.press('Enter');
    await expect.poll(async () => (await inspect(page, entry.type)).length, { timeout: 20_000 }).toBeCloseTo(target, 0);
    // A first draw may hit the requested length while a newer input commit is
    // still refining. Check the settled result before changing the view.
    const edited = await settledGeometry(page, entry.type);
    expect(edited.length).toBeCloseTo(target, 0);
    if (automaticPcaCache) {
      // An automatic-layout cache must not replace the newly explicit layout.
      expect(await page.evaluate(cache => {
        const pca = window.Components.pca;
        const meta = { tabId: window.Main.session.getActiveTab().id };
        return [pca.canRestoreRenderCache(cache, meta), pca.restoreRenderCache(cache, meta)];
      }, automaticPcaCache)).toEqual([false, false]);
      await automaticPcaCache.dispose();
    }
    await zoomTo(page, component, 1.5);
    input = await axisInput(page, component);
    await expect.poll(async () => Number(await input.inputValue())).toBeCloseTo(target, 0);
    expect((await inspect(page, entry.type)).frame).toEqual(edited.frame);
    // The alternate physical unit must describe the same canonical axis.
    const unit = page.locator('.axis-controls-panel__input--unit');
    await unit.selectOption('mm');
    await expect.poll(async () => Number(await input.inputValue())).toBeCloseTo(target * 25.4 / 96, 0);
    await unit.selectOption('px');

    if (entry.type === 'pca') {
      const model = await page.evaluate(() => window.Components.pca.getPayload().config.explicitAxisLayout);
      expect(model?.version).toBe(1);
      const restored = await page.evaluate(() => {
        const component = window.Components.pca;
        const tabId = window.Main.session.getActiveTab().id;
        const cache = component.captureRenderCache({ tabId });
        const root = window.Shared.workspaceTabs.getMountedRoot(tabId, 'pca');
        root.querySelector('#pcaPlot').replaceChildren();
        return component.restoreRenderCache(cache, { tabId });
      });
      expect(restored).toBe(true);
      expect((await settledGeometry(page, entry.type)).length).toBeCloseTo(target, 0);
      // A full normal draw must obey the same contract as the resize draw.
      await page.evaluate(() => window.Components.pca.draw({ force: true, reason: 'e2e-explicit-axis-redraw' }));
      await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requirePublished: true, requireIdle: true });
      expect((await settledGeometry(page, entry.type)).length).toBeCloseTo(target, 0);
    }
    if (['box', 'pca'].includes(entry.type) && entry.mode === 'default') {
      for (const includeRenderCache of entry.type === 'pca' ? [true, false] : [true]) {
        const modelBefore = entry.type === 'pca'
          ? await page.evaluate(() => window.Components.pca.getPayload().config.explicitAxisLayout) : null;
        const archive = await buildWorkspaceArchive(page, { useWorker: false, includeRenderCacheInSnapshot: includeRenderCache, captureRenderCacheBeforeSnapshot: includeRenderCache });
        if (entry.type === 'pca') {
          const parsed = await parseWorkspaceArchive(page, archive.base64);
          const saved = parsed.session.tabs.find(tab => tab.type === 'pca');
          expect(Boolean(saved.archiveRenderCache)).toBe(includeRenderCache);
          expect(saved.payload.config.explicitAxisLayout).toEqual(modelBefore);
        }
        await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: entry.type });
        await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requirePublished: true, requireIdle: true });
        await expect.poll(async () => (await inspect(page, entry.type)).frame).toEqual(edited.frame);
        input = await axisInput(page, component);
        await expect.poll(async () => Number(await input.inputValue())).toBeCloseTo(target, 0);
        expect((await inspect(page, entry.type)).length).toBeCloseTo(target, 0);
        if (entry.type === 'pca') {
          expect(await page.evaluate(() => window.Components.pca.getPayload().config.explicitAxisLayout)).toEqual(modelBefore);
          await page.evaluate(() => window.Components.pca.draw({ force: true, reason: 'e2e-reopened-axis-redraw' }));
          await waitForComponentOwnerReady(page, component, { requireMountedRoot: true, requirePublished: true, requireIdle: true });
          expect((await settledGeometry(page, entry.type)).length).toBeCloseTo(target, 0);
        }
      }
    }
  });
}
