const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

for (const type of ['box', 'scatter', 'line']) {
  test(`${type} respects Decimal and Scientific on both log bases`, async ({ page }) => {
    test.setTimeout(90_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: `${type}Page` }, { first: true });
    await page.evaluate(type => {
      const values = [0.03125, 0.25, 1, 4, 32];
      const matrix = type === 'box' ? [['A'], ...values.map(value => [value])]
        : type === 'scatter' ? [['Labels', 'X', 'Y'], ...values.map((value, index) => [`p${index}`, index + 1, value])]
          : [['X', 'Y'], ...values.map((value, index) => [index + 1, value])];
      const owner = window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      owner.managers.hot.loadData(matrix, { source: 'e2e-axis-notation', recordUndo: false });
    }, type);
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    await page.locator(type === 'box' ? '#boxLogScale' : `#${type}LogY`).check();
    const base = page.locator(type === 'box' ? '#boxLogBase' : `#${type}LogBaseY`);
    const ticks = page.locator(`#${type}Plot svg [data-font-role="yTick"]`);
    for (const value of ['2', '10']) {
      await base.selectOption(value);
      for (const notation of ['Decimal', 'Scientific', 'Automatic', 'Logarithms']) {
        await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
        await page.locator(`#${type}Page [data-axis-control="1"][data-axis-key="y"]`).first().dispatchEvent('click');
        await page.getByRole('button', { name: 'Choose number format' }).click();
        await page.getByRole('listbox', { name: 'Number format' }).getByRole('option', { name: notation, exact: true }).click();
        await page.keyboard.press('Escape');
        await waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
        await expect.poll(() => ticks.allTextContents()).not.toEqual([]);
        const labels = await ticks.allTextContents();
        if (notation === 'Decimal') {
          expect(labels.every(label => /^-?\d+(?:\.\d+)?$/.test(label))).toBe(true);
          expect(labels.some(label => Number(label) > 0 && Number(label) < 1)).toBe(true);
        } else if (notation === 'Logarithms') {
          expect(labels.every(label => /^-?\d+(?:\.\d+)?$/.test(label))).toBe(true);
          expect(labels.some(label => Number(label) < 0)).toBe(true);
          expect(labels).toContain('0');
        } else {
          expect(labels.some(label => /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/.test(label))).toBe(true);
        }
      }
    }
  });
}

for(const type of ['box', 'scatter', 'line']) {
  test(`${type} imports native logarithm numbering and restores it from archive`, async ({ page }, testInfo) => {
    const { makeAxisNumberingFixture } = require('../../test-support/prismAxisNumberingFixture');
    const { waitForOwnerReady } = require('../../test-support/readiness');
    test.setTimeout(90_000);
    await installLocalCdnOverrides(page);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#welcomeGraphFileInput').setInputFiles({ name: 'synthetic-logarithm-numbering.prism',
      mimeType: 'application/octet-stream', buffer: await makeAxisNumberingFixture(type) });
    await page.waitForFunction(() => Main.session.workspaceState.tabs.some(t => t.prismBinding));
    await page.waitForFunction(() => !Main.session.workspaceState.prismImportOperation?.active);
    await waitForDocumentOpenComplete(page);
    const graphId = type === 'box' ? '7092CC33-3024-4C80-A6A5-A3C702137AC3' : '6F17C452-2A15-4927-A826-2FA3DABF89EB';
    const activateNativeGraph = async () => {
      const topology = await page.evaluate(() => Main.session.workspaceState.tabs.map(t => ({id:t.id,type:t.type,title:t.title,binding:t.prismBinding})));
      await testInfo.attach('native-owner-topology', {body:JSON.stringify(topology,null,2),contentType:'application/json'});
      await expect.poll(() => page.evaluate(({type, graphId}) => window.Main.session.workspaceState.tabs.filter(tab => tab.type === type && String(tab.prismBinding?.graphId).toUpperCase() === graphId).length, {type, graphId})).toBe(1);
      const id = await page.evaluate(({type, graphId}) => window.Main.session.workspaceState.tabs.find(tab => tab.type === type && String(tab.prismBinding?.graphId).toUpperCase() === graphId).id, {type, graphId});
      await page.evaluate(id => window.Main.tabs.activateTab(id), id);
      await waitForOwnerReady(page, { type, expectedTabId: id, requireMountedRoot: true, requirePublished: true, requireIdle: true });
    };
    await activateNativeGraph();
    const ticks = page.locator(`#${type}Plot svg [data-font-role="yTick"]`);
    await expect(ticks.first()).toBeVisible();
    const before = await ticks.allTextContents();
    expect(before).toContain('-4');
    expect(before).toContain('0');
    expect(before).toContain('5');
    await page.evaluate(async type => {
      const tab = window.Main.session.getActiveTab();
      await window.Components[type].awaitReadyForSnapshot({ tab, tabId: tab.id, type, componentKey: type, timeoutMs: 20_000 });
      const context = window.Main.tabs.getSessionActionsContext();
      const blob = await window.Main.sessionActions.buildWorkspaceArchiveBlob(context, {
        scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE', useWorker: false });
      const file = new File([blob], 'logarithm-numbering.graph', { type: 'application/zip' });
      await window.Main.sessionActions.loadWorkspaceFile(context, file, { fileName: file.name });
    }, type);
    await activateNativeGraph();
    expect(await ticks.allTextContents()).toEqual(before);
    if(type === 'box') {
      for(const family of ['bar', 'notched', 'violin', 'strip']) {
        await page.locator('#boxGraphType').selectOption(family);
        await waitForOwnerReady(page, { type, requireMountedRoot: true, requirePublished: true, requireIdle: true });
        await expect(ticks.first()).toBeVisible();
        expect(await ticks.allTextContents()).toContain('0');
        expect((await ticks.allTextContents()).every(label => /^-?\d+(?:\.\d+)?$/.test(label))).toBe(true);
      }
    }
  });
}

for (const type of ['line', 'scatter']) {
  test(`${type} preserves distinct high-offset scientific ticks in the graph and SVG export`, async ({ page }, testInfo) => {
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: `${type}Page` }, { first: true, loadExample: true });
    const ready = () => waitForComponentOwnerReady(page, type, { requireMountedRoot: true, requireIdle: true });
    await ready();
    await page.evaluate(type => {
      const values = [1000000, 1000000.25, 1000000.5, 1000000.75, 1000001];
      const matrix = type === 'line' ? [['X', 'Y'], ...values.map((v, i) => [i + 1, v])]
        : [['Labels', 'X', 'Y'], ...values.map((v, i) => [`p${i}`, i + 1, v])];
      const owner = window.Components[type].__testHooks.getSession(window.Main.session.getActiveTab().id);
      owner.managers.hot.loadData(matrix, { source: 'e2e-axis-notation', recordUndo: false });
    }, type);
    await ready();
    await page.evaluate(type => {
      for (const [suffix, value] of [['YMin', '1000000'], ['YMax', '1000001']]) {
        const control = document.getElementById(type + suffix);
        control.value = value;
        control.dispatchEvent(new Event('input', { bubbles: true }));
        control.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, type);
    await ready();
    const svg = page.locator(`#${type}Svg`);
    const ticks = ['106', '1.00000025\u00d7106', '1.0000005\u00d7106', '1.00000075\u00d7106', '1.000001\u00d7106'];
    await expect(svg.locator('[data-font-role="yTick"]')).toHaveText(ticks);
    const exportLabels = await svg.evaluate(node => {
      const xml = window.Shared.exporter.svgElementToXml(node, 'high-offset-axis-regression');
      const parsed = new DOMParser().parseFromString(xml, 'image/svg+xml');
      return Array.from(parsed.querySelectorAll('text'), element => element.textContent);
    });
    expect(exportLabels).toEqual(expect.arrayContaining(ticks));
    await svg.screenshot({ path: testInfo.outputPath(`${type}-high-offset-axis.png`) });
  });
}
