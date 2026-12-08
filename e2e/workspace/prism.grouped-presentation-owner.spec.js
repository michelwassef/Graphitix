'use strict';
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const cases = [
  { file: 'stacked-bars-flipped.prism', graphType: 'bar', layout: 'stacked', flip: true, points: 'none' },
  { file: 'separated-bars.prism', graphType: 'bar', layout: 'separated', flip: false, points: 'none' },
  { file: 'separated-scatter.prism', graphType: 'strip', layout: 'separated', flip: false },
  { file: 'interleaved-scatter+bars.prism', graphType: 'bar', layout: 'interleaved', flip: false, points: 'overlay' }
];

async function observedOwner(page){
  return page.evaluate(() => {
    const tab = window.Main?.session?.getActiveTab?.();
    const state = window.Components?.box?.__getState?.();
    const root = window.Shared?.workspaceTabs?.getMountedRoot?.(tab?.id, 'box') || null;
    return {
      id: tab?.id, type: tab?.type,
      payload: tab?.payload?.config || {},
      layout: state?.groupLayout,
      format: state?.tableFormat,
      graphType: root?.querySelector?.('#boxGraphType')?.value
        || document.querySelector('#boxGraphType')?.value,
      layoutControl: root?.querySelector?.('#boxLayoutMode')?.value
        || document.querySelector('#boxLayoutMode')?.value,
      flipped: root?.querySelector?.('#boxFlipAxes')?.checked
        ?? document.querySelector('#boxFlipAxes')?.checked,
      pointControl: root?.querySelector?.('#boxPointMode')?.value
        || document.querySelector('#boxPointMode')?.value,
      rendered: Boolean(root?.querySelector?.('#boxPlot svg') || document.querySelector('#boxPlot svg'))
    };
  });
}

for(const expected of cases){
  test(`native Grouped presentation owns editor state and survives reopen: ${expected.file}`, async ({ page }) => {
    test.setTimeout(100_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    page.on('dialog', dialog => dialog.accept());
    const file = path.join(__dirname, '..', '..', '__tests__', 'fixtures',
      'prism-binary', 'v10', 'grouped-layout', expected.file);
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await expect.poll(async () => (await observedOwner(page)).type,
      { timeout: 60_000 }).toBe('box');
    const owner = await observedOwner(page);
    await waitForComponentOwnerReady(page, 'box', {
      expectedTabId: owner.id, requireMountedRoot: true, requireIdle: true, requirePublished: true, timeout: 30_000
    });
    await expect.poll(async () => {
      const state = await observedOwner(page);
      return [state.graphType, state.layoutControl, state.layout, state.flipped];
    }, { timeout: 30_000 }).toEqual([expected.graphType, expected.layout, expected.layout, expected.flip]);
    const imported = await observedOwner(page);
    expect(imported.format).toBe('grouped');
    expect(imported.rendered).toBe(true);
    expect(imported.payload.groupLayout).toBe(expected.layout);
    expect(imported.payload.flipAxes).toBe(expected.flip);
    if(expected.points) expect(imported.pointControl).toBe(expected.points);
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
    await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, requirePublished: true, timeout: 30_000 });
    const reopened = await observedOwner(page);
    expect(reopened.type).toBe('box');
    expect(reopened.graphType).toBe(expected.graphType);
    expect(reopened.layoutControl).toBe(expected.layout);
    expect(reopened.layout).toBe(expected.layout);
    expect(reopened.payload.groupLayout).toBe(expected.layout);
    expect(reopened.flipped).toBe(expected.flip);
    expect(reopened.rendered).toBe(true);
    if(expected.points) expect(reopened.pointControl).toBe(expected.points);
  });
}
