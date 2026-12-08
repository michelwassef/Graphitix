'use strict';

const { test, expect } = require('@playwright/test');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { saveWorkspaceArchive } = require('../helpers/archiveDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

const boxControl = id => `#boxPage:not([hidden]) #${id}`;

async function openBox(page, first){
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, {
    first,
    loadExample: true
  });
  return page.evaluate(() => window.Main.session.workspaceState.activeTabId);
}

async function projectBox(page, tabId){
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${tabId}"]`).click({ force: true });
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.activeTabId)).toBe(tabId);
}

async function snapshot(page){
  return page.evaluate(() => {
    const id = window.Main.session.workspaceState.activeTabId;
    const session = window.Components.box.__testHooks.getSession(id);
    const runtime = window.Shared.workspaceTabs.getOwnedRuntimeRecord(id, 'box');
    const tab = window.Main.session.workspaceState.tabs.find(entry => entry.id === id);
    const root = window.Shared.workspaceTabs.getMountedRoot(id, 'box') || document.querySelector('#boxPage:not([hidden])');
    return {
      id,
      graphType: root.querySelector('#boxGraphType')?.value,
      visibleExtent: root.querySelector('#boxViolinExtent')?.value,
      visibleAuto: root.querySelector('#boxViolinBandwidthAuto')?.checked,
      visibleSamples: Number(root.querySelector('#boxViolinSamples')?.value),
      visibleBandwidth: Number(root.querySelector('#boxViolinBandwidthValue')?.value),
      visibleLayout: root.querySelector('#boxLayoutMode')?.value,
      ownerViolin: session?.state.visual?.violin,
      runtimeViolin: runtime?.visual?.violin,
      savedViolin: tab?.payload?.config?.violin,
      ownerLayout: session?.state.visual?.groupLayout,
      savedLayout: tab?.payload?.config?.groupLayout,
      ownerBorders: session?.state.visual?.graphTypeBorderWidths,
      savedBorders: tab?.payload?.config?.borderWidths
    };
  });
}

async function expectBoxVisual(page, expected){
  await expect.poll(() => snapshot(page), {
    timeout: 20_000,
    intervals: [100, 200, 400]
  }).toMatchObject(expected);
}

test('Box owner controls, stale snapshot and archived reopen stay isolated across two Box tabs', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  const tabA = await openBox(page, true);
  await page.locator(boxControl('boxGraphType')).selectOption('violin');
  await page.locator(boxControl('boxViolinExtent')).selectOption('trimmed');
  await page.locator(boxControl('boxViolinSamples')).fill('128');
  await page.locator(boxControl('boxViolinBandwidthAuto')).uncheck();
  await page.locator(boxControl('boxViolinBandwidthValue')).fill('2.75');
  await page.locator(boxControl('boxViolinBandwidthValue')).blur();

  await expectBoxVisual(page, {
    id: tabA,
    visibleExtent: 'trimmed',
    visibleAuto: false,
    visibleSamples: 128,
    visibleBandwidth: 2.75,
    ownerViolin: { extentMode: 'trimmed', autoBandwidth: false, sampleCount: 128, bandwidth: 2.75 },
    runtimeViolin: { extentMode: 'trimmed', autoBandwidth: false, sampleCount: 128, bandwidth: 2.75 },
    savedViolin: { extentMode: 'trimmed', autoBandwidth: false, sampleCount: 128, bandwidth: 2.75 }
  });

  // Switching types must not reset the violin configuration or the per-type borders.
  await page.locator(boxControl('boxGraphType')).selectOption('bar');
  await page.locator(boxControl('boxGraphType')).selectOption('violin');
  await expectBoxVisual(page, {
    graphType: 'violin',
    visibleExtent: 'trimmed',
    ownerBorders: { bar: '1', violin: '1' },
    savedBorders: { bar: '1', violin: '1' }
  });

  // This build has no Box border-width input. Validate non-default per-type
  // widths using the existing payload hydrator, rather than a fictional UI.
  await page.evaluate(tabId => {
    const box = window.Components.box;
    const payload = box.getPayload();
    payload.config.borderWidths = {
      ...payload.config.borderWidths,
      violin: '3.5',
      bar: '2.25'
    };
    payload.config.borderWidth = '3.5';
    payload.config.groupLayout = 'separated';
    box.loadFromPayload(payload, { tabId, source: 'gtx017-custom-visual-fixture', skipDraw: true });
    window.Main.session.updateTabPayload(tabId, () => payload, { reason: 'gtx017-custom-visual-fixture' });
  }, tabA);
  await expectBoxVisual(page, {
    ownerBorders: { violin: '3.5', bar: '2.25' },
    savedBorders: { violin: '3.5', bar: '2.25' },
    ownerLayout: 'separated',
    savedLayout: 'separated'
  });

  const tabB = await openBox(page, false);
  expect(tabB).not.toBe(tabA);
  await expectBoxVisual(page, {
    id: tabB,
    visibleExtent: 'extended',
    visibleAuto: true,
    visibleSamples: 80,
    ownerViolin: { extentMode: 'extended', autoBandwidth: true, sampleCount: 80 },
    ownerLayout: 'interleaved',
    ownerBorders: { bar: '1', violin: '1' }
  });
  await page.locator(boxControl('boxGraphType')).selectOption('violin');
  await page.locator(boxControl('boxViolinSamples')).fill('224');
  await expectBoxVisual(page, {
    savedViolin: { extentMode: 'extended', sampleCount: 224 },
    ownerViolin: { extentMode: 'extended', sampleCount: 224 }
  });

  await projectBox(page, tabA);
  await expectBoxVisual(page, {
    id: tabA,
    visibleExtent: 'trimmed',
    visibleSamples: 128,
    visibleBandwidth: 2.75,
    ownerViolin: { extentMode: 'trimmed', sampleCount: 128, bandwidth: 2.75 },
    savedViolin: { extentMode: 'trimmed', sampleCount: 128, bandwidth: 2.75 },
    ownerLayout: 'separated',
    savedLayout: 'separated',
    ownerBorders: { violin: '3.5', bar: '2.25' },
    savedBorders: { violin: '3.5', bar: '2.25' }
  });

  // Regression: a stale runtime snapshot must never overwrite an already-hydrated owner.
  await page.evaluate(tabId => {
    window.Components.box.__testHooks.applyBoxRuntimeSnapshotForTest({
      ownedRuntime: {
        controls: { graphType: 'bar' },
        visual: {
          violin: { extentMode: 'extended', autoBandwidth: true, sampleCount: 80 },
          groupLayout: 'interleaved',
          graphTypeBorderWidths: { violin: '9' }
        }
      }
    }, { tabId, reason: 'e2e-gtx017-stale-runtime' });
  }, tabA);
  await expectBoxVisual(page, {
    ownerViolin: { extentMode: 'trimmed', sampleCount: 128, bandwidth: 2.75 },
    savedViolin: { extentMode: 'trimmed', sampleCount: 128, bandwidth: 2.75 },
    ownerLayout: 'separated',
    ownerBorders: { violin: '3.5', bar: '2.25' }
  });

  const archive = await saveWorkspaceArchive(page,
    testInfo.outputPath('box-visual-owner-isolation.graph'), {
      scope: 'workspace',
      snapshotKind: 'document-snapshot',
      compression: 'STORE',
      reason: 'e2e-gtx017-owner-reopen'
    });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#workspaceSessionInput').setInputFiles(archive.filePath);
  await waitForDocumentOpenComplete(page);
  const reopenedTabs = await page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'box').map(tab => tab.id));
  expect(reopenedTabs).toHaveLength(2);
  await projectBox(page, reopenedTabs[0]);
  await expectBoxVisual(page, {
    visibleExtent: 'trimmed',
    visibleAuto: false,
    visibleBandwidth: 2.75,
    visibleSamples: 128,
    ownerViolin: { extentMode: 'trimmed', bandwidth: 2.75, sampleCount: 128 },
    savedViolin: { extentMode: 'trimmed', bandwidth: 2.75, sampleCount: 128 },
    ownerLayout: 'separated',
    savedLayout: 'separated',
    ownerBorders: { violin: '3.5', bar: '2.25' },
    savedBorders: { violin: '3.5', bar: '2.25' }
  });
  await projectBox(page, reopenedTabs[1]);
  await expectBoxVisual(page, {
    visibleExtent: 'extended',
    visibleAuto: true,
    visibleSamples: 224,
    ownerViolin: { extentMode: 'extended', sampleCount: 224 },
    savedViolin: { extentMode: 'extended', sampleCount: 224 }
  });
  expect(issues.critical.filter(issue => issue.kind !== 'requestfailed')).toEqual([]);
});

test('ordinary workspace reopening preserves allocated tab titles in either order and usable Data toolbar', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openBox(page, true);
  await openBox(page, false);
  const ownerTitles = () => page.evaluate(() => Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'box').map(tab => ({ id: tab.id, title: tab.title })));
  const owners = await ownerTitles();
  expect(owners).toHaveLength(2);
  const rename = async (id, value) => {
    const label = page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"] .workspace-tab__label`);
    await label.dblclick();
    const input = page.locator('#workspaceTabsDock > .workspace-tab__rename');
    await expect(input).toBeFocused();
    await input.fill(value);
    await input.press('Enter');
    await expect(label).toHaveText(value);
  };
  await rename(owners[1].id, 'Sample');
  await rename(owners[0].id, 'Sample #2');
  const expected = (await ownerTitles()).map(tab => tab.title);
  expect(expected).toEqual(['Sample #2', 'Sample']);
  await page.locator('#boxPage:not([hidden])').getByRole('tab', { name: 'Data', exact: true }).click();
  const archive = await saveWorkspaceArchive(page, testInfo.outputPath('ordered-titles.graph'), {
    scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE',
    reason: 'e2e-ordered-titles'
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#workspaceSessionInput').setInputFiles(archive.filePath);
  await waitForDocumentOpenComplete(page);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect((await ownerTitles()).map(tab => tab.title)).toEqual(expected);
  for (const width of [1280, 900]) {
    await page.setViewportSize({ width, height: 720 });
    const root = page.locator('#boxPage:not([hidden])');
    await root.getByRole('tab', { name: 'Data', exact: true }).click();
    const raw = root.getByRole('button', { name: 'Raw values', exact: true });
    await expect(raw).toBeVisible();
    expect(await raw.evaluate(button => !!button.closest('[data-toolbar-overflow-track="1"]'))).toBe(true);
    await root.getByRole('tab', { name: 'General', exact: true }).click();
    await expect(root.getByRole('tab', { name: 'General', exact: true })).toHaveAttribute('aria-selected', 'true');
  }
});

test('Column summary commits invalidate only the edited owner automatic value-axis hint and survive reopen', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const file = require('node:path').resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-flipped.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(file);
  await expect.poll(() => page.evaluate(() => window.Main.session.getActiveTab()?.prismBinding?.graphId),
    { timeout: 60_000 }).toBeTruthy();
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  const tabA = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
  const read = id => page.evaluate(tabId => {
    const owner = window.Components.box.__testHooks.getSession(tabId);
    const tab = window.Main.session.workspaceState.tabs.find(entry => entry.id === tabId);
    const axis = owner?.state.layout?.axisSettings;
    return {
      summary: owner?.state.visual?.individualSummary,
      control: owner?.state.controls?.individualSummary,
      saved: tab?.payload?.config?.individualSummary,
      x: axis?.x?.autoRangeHint ?? null,
      y: axis?.y?.autoRangeHint ?? null,
      savedX: tab?.payload?.config?.axis?.autoRangeHint?.x ?? null,
      savedY: tab?.payload?.config?.axis?.autoRangeHint?.y ?? null,
      limits: [tab?.payload?.config?.yMin ?? '', tab?.payload?.config?.yMax ?? '']
    };
  }, id);
  const original = await read(tabA);
  expect(original.summary).toBe('median-point');
  expect(original.x).not.toBeNull();
  expect(original.savedX).toEqual(original.x);
  const tabB = await openBox(page, false);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  const sibling = await read(tabB);
  await projectBox(page, tabA);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await page.locator(boxControl('boxIndividualSummary')).selectOption('mean-ci');
  const expected = { ...original, summary: 'mean-ci', control: 'mean-ci', saved: 'mean-ci', x: null, savedX: null };
  await expect.poll(() => read(tabA)).toEqual(expected);
  expect(await read(tabB)).toEqual(sibling);
  await projectBox(page, tabB);
  await projectBox(page, tabA);
  await expect.poll(() => read(tabA)).toEqual(expected);
  await expect(page.locator(boxControl('boxIndividualSummary'))).toHaveValue('mean-ci');
  const archive = await saveWorkspaceArchive(page, testInfo.outputPath('column-summary-owners.graph'), {
    scope: 'workspace', snapshotKind: 'document-snapshot', compression: 'STORE',
    reason: 'e2e-column-summary-owner'
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#workspaceSessionInput').setInputFiles(archive.filePath);
  await waitForDocumentOpenComplete(page);
  const reopened = await page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => tab.type === 'box').map(tab => tab.id));
  expect(reopened).toHaveLength(2);
  await projectBox(page, reopened[0]);
  await expect.poll(() => read(reopened[0])).toEqual(expected);
  await projectBox(page, reopened[1]);
  await expect.poll(() => read(reopened[1])).toEqual(sibling);
});
