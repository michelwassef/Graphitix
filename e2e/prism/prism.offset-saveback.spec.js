'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');

for (const extension of ['prism', 'pzfx']) {
  test('native XY offset edits preserve peer frames and survive archive reopening (' + extension + ')', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const name = 'Axis-decoration-variants.' + extension;
    const fixture = path.resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled', name);
    const original = fs.readFileSync(fixture);
    await installLocalCdnOverrides(page);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/index.html');
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    const owners = () => page.evaluate(() => Main.session.workspaceState.tabs.filter(t => t.prismBinding?.graphId)
      .map(t => ({ id: t.id, type: t.type, graphId: t.prismBinding.graphId, title: t.title, presentation: t.payload?.config?.axisPresentation2d })));
    await expect.poll(async () => (await owners()).length, { timeout: 60000 }).toBe(5);
    await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active);
    const baseline = (await owners()).find(t => t.title.includes('01-baseline'));
    const offset = (await owners()).find(t => t.title.includes('04-offset-axes'));
    expect(baseline).toBeTruthy();
    expect(offset).toBeTruthy();
    const activate = async graphId => {
      const owner = (await owners()).find(t => t.graphId === graphId);
      if (await page.evaluate(() => Main.session.workspaceState.activeTabId) !== owner.id) {
        await page.locator('#workspaceTabsList .workspace-tab[data-tab-id="' + owner.id + '"] .workspace-tab__label').click();
      }
      await expect.poll(() => page.evaluate(() => Main.session.workspaceState.activeTabId)).toBe(owner.id);
      await waitForComponentOwnerReady(page, owner.type, { tabId: owner.id, requireMountedRoot: true, requireIdle: true, requirePublished: true });
    };
    const host = page.locator('[data-cartesian-axis-presentation-host="' + baseline.type + '"]');
    const frame = host.locator('[data-axis-presentation-field="frameStyle"]');
    const gap = host.locator('[data-axis-presentation-field="gapPx"]');
    const selectGap = async value => {
      const details = host.locator('[data-axis-presentation-options]');
      if (await details.getAttribute('open') === null) await details.locator('summary').click();
      await gap.fill(String(value));
      await gap.dispatchEvent('change');
    };
    await activate(offset.graphId);
    await expect(frame).toHaveValue('offset');
    await expect(gap).toHaveValue('19.2');
    await activate(baseline.graphId);
    await expect(frame).toHaveValue('none');
    await frame.selectOption('offset');
    await selectGap(28.8);
    await expect.poll(async () => (await owners()).find(t => t.graphId === baseline.graphId).presentation)
      .toMatchObject({ frameStyle: 'offset', offset: { mode: 'manual', gapPx: 28.8 } });
    await activate(offset.graphId);
    await expect(gap).toHaveValue('19.2');
    await activate(baseline.graphId);
    await expect(gap).toHaveValue('28.8');
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'native-offset' });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: baseline.type });
    await activate(baseline.graphId);
    await expect(frame).toHaveValue('offset');
    await expect(gap).toHaveValue('28.8');
    const preflight = await page.evaluate(async () => {
      const tab = Main.session.getActiveTab();
      const descriptor = Main.session.workspaceState.sourceDocuments.find(d => d.sourceId === tab.prismBinding.sourceId);
      const result = await Main.prismDocuments.preflightSaveToPrism(Main.tabs.getSessionActionsContext(), {
        initiatingTabId: tab.id, sourceId: descriptor.sourceId, sourceGeneration: descriptor.sourceGeneration
      });
      return { status: result.status, result: result.result, stateChanges: result.prepared?.preflight.stateChanges };
    });
    expect(preflight.status, JSON.stringify(preflight)).toBe('ready');
    await installPrismCopyProbe(page, 'offsetCopy', original.toString('base64'), name);
    const componentPage = page.locator('#' + baseline.type + 'Page');
    await componentPage.getByRole('tab', { name: 'General', exact: true }).click();
    await componentPage.locator('#save' + baseline.type[0].toUpperCase() + baseline.type.slice(1)).click();
    const candidate = await exportPrismCopy(page, 'offsetCopy');
    const checked = await page.evaluate(async ({ extension, changed, unchanged }) => {
      const before = window.offsetCopy.original, after = window.offsetCopy.bytes();
      const B = Shared.prismBinary;
      let read;
      if (extension === 'prism') {
        const [left, right] = await Promise.all([JSZip.loadAsync(before), JSZip.loadAsync(after)]);
        read = async (side, id) => (side ? right : left).file('graphs/' + id + '/data.bin').async('uint8array');
      } else {
        const left = Shared.pzfxTransport.open(before), right = Shared.pzfxTransport.open(after);
        read = async (side, id) => (side ? right : left).readGraph(id);
      }
      const result = B.extractCartesianAxisPresentation(B.parseOuter(await read(true, changed)));
      const preserved = await Promise.all(unchanged.map(async id => await Shared.prismDocument.sha256(await read(false, id))
        === await Shared.prismDocument.sha256(await read(true, id))));
      return { result, preserved };
    }, { extension, changed: baseline.graphId, unchanged: (await owners()).filter(t => t.graphId !== baseline.graphId).map(t => t.graphId) });
    expect(checked.result).toMatchObject({ frameStyle: 'offset', offset: { mode: 'manual', gapPx: 28.8 } });
    expect(checked.preserved).toEqual([true, true, true, true]);
    fs.writeFileSync(testInfo.outputPath('offset-copy.' + extension), candidate);
  });
}
