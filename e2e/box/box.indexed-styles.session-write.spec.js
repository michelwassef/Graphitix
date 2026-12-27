const { test, expect } = require('@playwright/test');
const { clickExampleButton } = require('../helpers/uiDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

test('Box keeps each graph type’s summary style through switching and reopen', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  const type = page.locator('#boxPage:not([hidden]) #boxGraphType');
  const write = color => page.evaluate(value => window.Components.box.__testHooks.persistBoxSummaryStyle(0, { color: value }), color);
  const read = () => page.evaluate(() => window.Components.box.getPayload().config.summaryStyles?.[0]?.color);
  await type.selectOption('strip');
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  await expect(type).toHaveValue('strip');
  await write('#ff0000');
  await type.selectOption('box');
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  await write('#0000ff');
  await type.selectOption('strip');
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  expect(await read()).toBe('#ff0000');
  await type.selectOption('box');
  await waitForComponentOwnerReady(page, 'box', { tabId, requireMountedRoot: true, requireIdle: true });
  expect(await read()).toBe('#0000ff');
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await read()).toBe('#0000ff');
  await type.selectOption('strip');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await read()).toBe('#ff0000');
});

test('Box indexed style controls write to the owning session before capture', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });

  const result = await page.evaluate(() => {
    const box = window.Components?.box;
    const activeTab = window.Main?.session?.getActiveTab?.();
    const hooks = box?.__testHooks;
    const owner = activeTab?.id ? hooks?.getSession?.(activeTab.id) : null;
    if (!box || !owner || !hooks?.persistTraceShapeStyle || !hooks?.persistTracePointStyle || !hooks?.persistBoxSummaryStyle || !hooks?.captureSessionState) {
      throw new Error('Box style writers or active owner session are unavailable.');
    }

    hooks.persistTraceShapeStyle(2, { fill: '#123456' });
    hooks.persistTracePointStyle(3, { fill: '#234567', stroke: '#345678' });
    hooks.persistBoxSummaryStyle(4, { color: '#456789' });

    const state = box.__getState();
    owner.state.visual.fillColors = ['#123456'];
    owner.state.visual.borderColors = ['#654321'];
    state.fillColors = ['#abcdef'];
    state.borderColors = ['#fedcba'];
    state.traceShapeStyles = { 2: { fill: '#abcdef' } };
    state.pointStyles = { 3: { fill: '#abcdef' } };
    state.summaryStyles = { 4: { color: '#abcdef' } };
    hooks.captureSessionState(owner, { tabId: owner.tabId, reason: 'indexed-style-canonical-capture' }, { readActiveGlobals: true });
    const payload = box.getPayload();
    const foreignRemapAccepted = hooks.remapBoxDatasetStylesForColumnInsert({
      __boxTabId: 'box-indexed-styles-missing-owner',
      countCols: () => 6
    }, 1, 1, 'foreign-owner-contract');
    box.loadFromPayload(payload, {
      tabId: owner.tabId,
      reason: 'indexed-style-payload-roundtrip',
      skipDraw: true,
      skipInitialDraw: true,
      suppressAutoDraw: true
    });

    return {
      traceShapeStyles: owner.state.styles?.traceShapeStyles,
      pointStyles: owner.state.styles?.pointStyles,
      summaryStyles: owner.state.styles?.summaryStyles,
      fillColors: owner.state.visual?.fillColors,
      borderColors: owner.state.visual?.borderColors,
      payloadStyles: payload?.config?.shapeStyles,
      payloadColors: payload?.config?.colors,
      foreignRemapAccepted,
      payloadDirty: !!activeTab.payloadDirty
    };
  });

  expect(result.traceShapeStyles).toMatchObject({ 2: { fill: '#123456' } });
  expect(result.pointStyles).toMatchObject({ 3: { fill: '#234567', stroke: '#345678' } });
  expect(result.summaryStyles).toMatchObject({ 4: { color: '#456789' } });
  expect(result.fillColors).toEqual(['#123456']);
  expect(result.borderColors).toEqual(['#654321']);
  expect(result.payloadStyles).toMatchObject({ 2: { fill: '#123456' } });
  expect(result.payloadColors).toEqual(['#123456']);
  expect(result.foreignRemapAccepted).toBe(false);
  expect(result.payloadDirty).toBe(true);
});

test('Box indexed styles stay isolated across same-type tab activation', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#welcomeScreen')).toBeVisible();

  const readActiveTabId = () => page.evaluate(() => String(window.Main?.session?.getActiveTab?.()?.id || ''));
  const writeActiveStyle = fill => page.evaluate(value => {
    const box = window.Components?.box;
    const tab = window.Main?.session?.getActiveTab?.();
    const owner = tab?.id ? box?.__testHooks?.getSession?.(tab.id) : null;
    if (!owner || !box?.__testHooks?.persistTraceShapeStyle) {
      throw new Error('Active Box owner or style writer is unavailable.');
    }
    box.__testHooks.persistTraceShapeStyle(0, { fill: value });
    return owner.state.styles?.traceShapeStyles?.[0]?.fill || null;
  }, fill);

  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  const tabA = await readActiveTabId();
  expect(await writeActiveStyle('#aa0000')).toBe('#aa0000');
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: false });
  const tabB = await readActiveTabId();
  expect(tabB).not.toBe(tabA);
  const ownerA = await page.evaluate(id => window.Components?.box?.__testHooks?.getSession?.(id)?.state?.styles?.traceShapeStyles?.[0]?.fill || null, tabA);
  expect(ownerA).toBe('#aa0000');

  expect(await writeActiveStyle('#00bb00')).toBe('#00bb00');
  const ownersWhileBActive = await page.evaluate(ids => {
    const getStyle = id => window.Components?.box?.__testHooks?.getSession?.(id)?.state?.styles?.traceShapeStyles?.[0]?.fill || null;
    return ids.map(getStyle);
  }, [tabA, tabB]);
  expect(ownersWhileBActive).toEqual(['#aa0000', '#00bb00']);

  await page.evaluate(id => window.Main?.tabs?.activateTab?.(id, { reason: 'box-indexed-style-isolation-revisit' }), tabA);
  await page.waitForFunction(id => window.Main?.session?.workspaceState?.activeTabId === id, tabA, { timeout: 20_000 });
  const projectedA = await page.evaluate(() => window.Components?.box?.__getState?.()?.traceShapeStyles?.[0]?.fill || null);
  expect(projectedA).toBe('#aa0000');
  expect(await writeActiveStyle('#aa3333')).toBe('#aa3333');

  const finalOwners = await page.evaluate(ids => {
    const getStyle = id => window.Components?.box?.__testHooks?.getSession?.(id)?.state?.styles?.traceShapeStyles?.[0]?.fill || null;
    return ids.map(getStyle);
  }, [tabA, tabB]);
  expect(finalOwners).toEqual(['#aa3333', '#00bb00']);
});


test('Box native distribution styles stay coupled through edits and workspace reopen', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await page.evaluate(() => {
    const box = window.Components.box, tabId = window.Main.session.getActiveTab().id;
    const payload = box.getPayload();
    Object.assign(payload.config, { graphType: 'box', distributionBorderMode: 'coupled',
      shapeStyles: { 0: { fill: '#ffffff', borderColor: '#123456', thickness: 2 } },
      summaryStyles: { 0: { color: '#123456', thickness: 2 } } });
    box.loadFromPayload(payload, { tabId, reason: 'native-distribution-hydration' });
  });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await page.evaluate(() => window.Components.box.__testHooks.persistBoxSummaryStyle(0, { color: '#ff0000', thickness: 3 }));
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  const styles = () => page.evaluate(() => {
    const config = window.Components.box.getPayload().config;
    return { mode: config.distributionBorderMode, shape: config.shapeStyles[0], summary: config.summaryStyles[0] };
  });
  expect(await styles()).toMatchObject({ mode: 'coupled', shape: { borderColor: '#ff0000', thickness: 3 }, summary: { color: '#ff0000', thickness: 3 } });
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await styles()).toMatchObject({ mode: 'coupled', shape: { borderColor: '#ff0000', thickness: 3 }, summary: { color: '#ff0000', thickness: 3 } });
  await page.evaluate(() => window.Components.box.__testHooks.persistTraceShapeStyle(0, { borderColor: '#0000ff', thickness: 4 }));
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await styles()).toMatchObject({ shape: { borderColor: '#0000ff', thickness: 4 }, summary: { color: '#0000ff', thickness: 4 } });
});

test('Violin summary marks use the ordinary owner style through flip and reopen', async ({ page }) => {
  test.setTimeout(120_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await expect(page.locator('#boxSvg [data-box-shape="body"]').first()).toBeVisible();
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await page.locator('#boxGraphType').selectOption('violin');
  await page.locator('#boxPointMode').selectOption('none');
  const settle = () => waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requirePublished: true, requireIdle: true });
  await settle();
  const read = () => page.evaluate(() => {
    const body = document.querySelector('#boxSvg [data-box-violin-density="1"][data-trace="0"]');
    const marks = [...document.querySelectorAll('#boxSvg [data-summary-line="1"][data-trace="0"][data-box-overlay-kind^="violin-"]')];
    return { body: body && [body.getAttribute('stroke'), body.getAttribute('data-inner-stroke-width')],
      marks: marks.map(node => ({ kind: node.getAttribute('data-box-overlay-kind'), stroke: node.getAttribute('stroke'),
        width: Number(node.getAttribute('stroke-width')), fill: node.getAttribute('fill') })) };
  });
  await expect(page.locator('#boxSvg [data-box-violin-density="1"][data-trace="0"]')).toBeVisible();
  const before = await read();
  expect(before.body).not.toBeNull();
  expect(before.marks).toHaveLength(3);
  await page.evaluate(() => window.Components.box.__testHooks.persistBoxSummaryStyle(0, { color: '#b41c77', thickness: 3 }));
  await settle();
  const assertStyle = async () => {
    const result = await read();
    expect(result.body).toEqual(before.body);
    expect(result.marks).toHaveLength(3);
    for(const mark of result.marks){
      expect(mark.stroke).toBe('#b41c77');
      expect(mark.width).toBe(3);
    }
    expect(result.marks.find(mark => mark.kind === 'violin-inset').fill).toBe('#fff');
  };
  await assertStyle();
  await page.locator('#boxFlipAxes').check();
  await settle();
  await assertStyle();
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  await settle();
  await expect(page.locator('#boxFlipAxes')).toBeChecked();
  await assertStyle();
});
