const { test, expect } = require('@playwright/test');
const { clickExampleButton, activateToolbarSection, activateTab } = require('../helpers/uiDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

// A manual bound is the axis frame. Ticks are generated inside it, so the last
// tick can stop short of the bound; the drawn spine must still reach it.
function readRenderedYAxis() {
  const svg = document.querySelector('#boxPlot svg');
  if (!svg) {
    return null;
  }
  // Compare label anchors and the spine in the same SVG user space: text rects
  // carry baseline and stroke noise that would blur a one-unit assertion.
  const ticks = Array.from(svg.querySelectorAll('text[data-box-axis-tick="y"]'))
    .map(node => ({ value: Number(node.textContent), y: Number(node.getAttribute('y')) }))
    .filter(tick => Number.isFinite(tick.value) && Number.isFinite(tick.y))
    .sort((a, b) => b.value - a.value);
  const spine = svg.querySelector('line[data-box-primary-axis="y"]');
  if (!ticks.length || ticks.length < 2 || !spine) {
    return null;
  }
  const spineTop = Number(spine.getAttribute('y1'));
  const spineBottom = Number(spine.getAttribute('y2'));
  const pxPerUnit = Math.abs(ticks[0].y - ticks[1].y) / Math.abs(ticks[0].value - ticks[1].value);
  if (!Number.isFinite(pxPerUnit) || pxPerUnit <= 0 || !Number.isFinite(spineTop) || !Number.isFinite(spineBottom)) {
    return null;
  }
  const topTick = ticks[0];
  const bottomTick = ticks[ticks.length - 1];
  return {
    tickValues: ticks.map(tick => tick.value),
    renderedMax: topTick.value + (topTick.y - spineTop) / pxPerUnit,
    renderedMin: bottomTick.value - (spineBottom - bottomTick.y) / pxPerUnit
  };
}

async function readRenderedYAxisSettled(page) {
  return expect.poll(() => page.evaluate(readRenderedYAxis), { timeout: 20_000 }).not.toBeNull()
    .then(() => page.evaluate(readRenderedYAxis));
}

test('Box keeps manual axis bounds as the drawn frame when the last tick stops short', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 60_000 });

  await page.locator('#boxYMin').fill('-10');
  await page.locator('#boxYMin').press('Tab');
  await page.locator('#boxYMax').fill('4');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

  const rendered = await readRenderedYAxisSettled(page);

  // Ticks stay decoration inside the frame: none is invented at the bound.
  expect(rendered.tickValues[0]).toBe(2.5);
  expect(rendered.tickValues[rendered.tickValues.length - 1]).toBe(-10);

  // The spine reaches the requested bounds instead of the outermost tick.
  expect(rendered.renderedMax).toBeCloseTo(4, 1);
  expect(rendered.renderedMin).toBeCloseTo(-10, 1);

  const bounds = await page.evaluate(() => {
    const payload = window.Components.box.getPayload();
    return { yMin: payload.config.yMin, yMax: payload.config.yMax };
  });
  expect(bounds).toEqual({ yMin: '-10', yMax: '4' });
  expect(issues.critical).toEqual([]);
});

// Out-of-range observations are clipped at the plot rail, never pinned onto the
// bound: a value of 34 must not be drawn as if it were 4, and a single outlier
// must not stretch the canvas.
function readClippedMarks() {
  const svg = document.querySelector('#boxPlot svg');
  if (!svg) {
    return null;
  }
  const layer = svg.querySelector('g[data-layer="box-data"]');
  const clipRect = svg.querySelector('clipPath[data-box-plot-area="1"] rect');
  if (!layer || !clipRect) {
    return null;
  }
  const marks = Array.from(layer.querySelectorAll('[data-box-point-interaction]'))
    .map(node => {
      const data = JSON.parse(node.getAttribute('data-box-point-interaction'));
      const cy = Number(node.getAttribute('data-point-cy') || node.getAttribute('cy'));
      return { value: Number(data.value), cy };
    })
    .filter(mark => Number.isFinite(mark.value) && Number.isFinite(mark.cy));
  return {
    clipTop: Number(clipRect.getAttribute('y')),
    clipBottom: Number(clipRect.getAttribute('y')) + Number(clipRect.getAttribute('height')),
    layerClip: layer.getAttribute('clip-path'),
    canvasHeight: Number(svg.getAttribute('height')),
    marks
  };
}

test('Box clips observations beyond a manual bound instead of pinning them to it', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 60_000 });
  const autoCanvasHeight = await page.evaluate(() => Number(document.querySelector('#boxPlot svg')?.getAttribute('height')));

  await page.locator('#boxYMax').fill('6');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

  const clipped = await expect.poll(() => page.evaluate(readClippedMarks), { timeout: 20_000 }).not.toBeNull()
    .then(() => page.evaluate(readClippedMarks));

  // Marks live in a clipped layer sized to the plot rail.
  expect(clipped.layerClip).toMatch(/^url\(#/);
  expect(clipped.clipBottom).toBeGreaterThan(clipped.clipTop);

  // The example data reaches 33.9, so most observations are above the bound.
  const outOfRange = clipped.marks.filter(mark => mark.value > 6);
  expect(outOfRange.length).toBeGreaterThan(0);
  // Strictly above the rail: a pinned mark would sit exactly on it.
  outOfRange.forEach(mark => expect(mark.cy).toBeLessThan(clipped.clipTop));
  expect(clipped.marks.filter(mark => mark.value > 6 && mark.cy >= clipped.clipTop).length).toBe(0);

  // Interaction data keeps the true value rather than a clamped one.
  expect(Math.max(...clipped.marks.map(mark => mark.value))).toBeGreaterThan(30);

  // A far outlier must not enlarge the figure.
  expect(clipped.canvasHeight).toBeGreaterThan(0);
  expect(clipped.canvasHeight).toBeLessThanOrEqual(autoCanvasHeight + 1);
  expect(issues.critical).toEqual([]);
});


test('Box derives its zero line without saving an axis edit and preserves explicit overrides on reopen', async ({ page }) => {
  test.setTimeout(90_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await page.locator('#boxYMin').fill('-10');
  await page.locator('#boxYMin').press('Tab');
  await page.locator('#boxYMax').fill('40');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  const zero = page.locator('#boxPlot [data-box-zero-reference="1"]');
  await expect(zero).toHaveCount(1);
  const ticks = () => page.evaluate(() => window.Components.box.getPayload().config.axis.additionalTicks.y);
  expect(await ticks()).toEqual([]);
  const automaticArchive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(automaticArchive.base64, 'base64'), { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  await expect(zero).toHaveCount(1);
  expect(await ticks()).toEqual([]);
  expect(await page.evaluate(() => {
    const hooks = window.Components.box.__testHooks;
    const owner = hooks.getSession(window.Main.session.getActiveTab().id);
    return hooks.updateAxisAdditionalTick('y', 0, { lineColor: '#ff0000', lineWidth: 3 }, owner);
  })).toBe(true);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toMatchObject([{ value: 0, lineColor: '#ff0000', lineWidth: 3, source: 'box-zero-reference-custom' }]);
  const customizedArchive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(customizedArchive.base64, 'base64'), { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toMatchObject([{ lineColor: '#ff0000', lineWidth: 3 }]);
  await expect(zero).toHaveAttribute('stroke', '#ff0000');
  expect(await page.evaluate(() => {
    const hooks = window.Components.box.__testHooks;
    return hooks.removeAxisAdditionalTick('y', 0, hooks.getSession(window.Main.session.getActiveTab().id));
  })).toBe(true);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toEqual([]);
  await expect(zero).toHaveCount(1);
  expect(await page.evaluate(() => {
    const hooks = window.Components.box.__testHooks;
    return hooks.removeAxisAdditionalTick('y', 0, hooks.getSession(window.Main.session.getActiveTab().id));
  })).toBe(true);
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true });
  expect(await ticks()).toMatchObject([{ showLine: false, source: 'box-zero-reference-custom' }]);
  await expect(zero).toHaveCount(0);
});

test('Box endpoint edit retains the opposite saved automatic bound through undo and redo', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.once('dialog', dialog => dialog.accept());
  const fixture = require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-boxplot.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.type), { timeout: 80_000 }).toBe('box');
  const id = await page.evaluate(() => Main.session.getActiveTab().id);
  const ready = () => waitForComponentOwnerReady(page, 'box', {
    expectedTabId: id, requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  await ready();
  await activateToolbarSection(page, 'box', 'Format');
  const input = page.locator('#boxPage:not([hidden]) #boxYMax');
  const read = () => page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    const owner = Components.box.__testHooks.getSession(id);
    return {
      limit: owner.state.controls.yMax,
      savedLimit: tab.payload.config.yMax,
      hint: owner.state.layout.axisSettings.y.autoRangeHint,
      savedHint: tab.payload.config.axis.autoRangeHint.y,
      opposite: owner.state.controls.yMin,
      revision: tab.userRevision,
      data: tab.payload.data,
      history: Shared.undoManager.getTabHistoryInfo(id)
    };
  }, id);
  const initial = await read();
  const originalHint = { min: 0, max: 10, logBase: 0, tickInterval: 2, tickStart: 0 };
  expect(initial.hint).toEqual(originalHint);
  expect(initial.savedHint).toEqual(originalHint);
  expect(initial.limit).toBe('');
  await expect(input).toHaveValue('');
  await input.pressSequentially('12');
  expect(await read()).toEqual(initial);
  expect(await page.evaluate(() => Components.box.getPayload().config.yMax)).toBe('');
  await input.press('Tab');
  await ready();
  const edited = await read();
  const editedFrame = await readRenderedYAxisSettled(page);
  expect.soft(edited.limit).toBe('12');
  expect.soft(edited.savedLimit).toBe('12');
  expect.soft(edited.hint).toEqual({ ...originalHint, max: null });
  expect.soft(edited.savedHint).toEqual({ ...originalHint, max: null });
  expect.soft(edited.opposite).toBe(initial.opposite);
  expect.soft(editedFrame.renderedMax).toBeCloseTo(12, 1);
  expect.soft(editedFrame.renderedMin).toBeCloseTo(0, 1);
  expect.soft(edited.history.stackLength).toBe(initial.history.stackLength + 1);
  expect(edited.revision).toBe(initial.revision + 1);
  await input.fill('12.0');
  await input.press('Tab');
  expect(await read()).toEqual(edited);
  await expect(input).toHaveValue('12');
  await input.evaluate(node => {
    node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 }));
    Shared.workspaceToolbar.flushNumericWheelGesture({ commit: false, reason: 'test-cancel' });
  });
  await expect(input).toHaveValue('12');
  expect(await read()).toEqual(edited);
  await page.evaluate(() => {
    const session = Main.session;
    const commit = session.commitTabPayload;
    window.__endpointOriginalCommit = commit;
    session.commitTabPayload = function(tab, payload, meta){
      return meta?.reason === 'box-axis-limit-change' ? false : commit.call(this, tab, payload, meta);
    };
  });
  try{
    await input.fill('14');
    await input.press('Tab');
    expect(await read()).toEqual(edited);
    await expect(input).toHaveValue('12');
    expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(false);
    expect(await read()).toEqual(edited);
  }finally{
    await page.evaluate(() => {
      Main.session.commitTabPayload = window.__endpointOriginalCommit;
      delete window.__endpointOriginalCommit;
    });
  }
  const undo = await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id);
  await ready();
  const undone = await read();
  expect.soft(undo).toBe(true);
  expect.soft(undone).toMatchObject({ limit: initial.limit, savedLimit: initial.savedLimit,
    hint: originalHint, savedHint: originalHint, opposite: initial.opposite });
  expect.soft(undone.hint).toEqual(originalHint);
  expect.soft(undone.savedHint).toEqual(originalHint);
  const redo = await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id);
  await ready();
  const redone = await read();
  await testInfo.attach('endpoint-baseline', { body: JSON.stringify({ initial, edited, editedFrame, undo, undone, redo, redone }, null, 2), contentType: 'application/json' });
  expect.soft(redo).toBe(true);
  expect.soft(redone.hint).toEqual({ ...originalHint, max: null });
  expect.soft(redone.savedHint).toEqual({ ...originalHint, max: null });
  expect(redone).toMatchObject({ limit: '12', savedLimit: '12', hint: { ...originalHint, max: null },
    savedHint: { ...originalHint, max: null }, opposite: initial.opposite });
  expect(redone.data).toEqual(initial.data);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requirePublished: true, requireIdle: true });
  await activateToolbarSection(page, 'box', 'Format');
  await expect(input).toHaveValue('12');
  expect(await page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    return { data: tab.payload.data, hint: tab.payload.config.axis.autoRangeHint.y };
  })).toEqual({ data: initial.data, hint: redone.hint });
});

test('Box automatic range hints follow the plotted axis role through flip and endpoint editing', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.once('dialog', dialog => dialog.accept());
  const fixture = require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-boxplot.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.type), { timeout: 80_000 }).toBe('box');
  const id = await page.evaluate(() => Main.session.getActiveTab().id);
  const ready = tabId => waitForComponentOwnerReady(page, 'box', {
    expectedTabId: tabId, requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  await ready(id);
  const read = tabId => page.evaluate(tabId => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === tabId);
    const owner = Components.box.__testHooks.getSession(tabId);
    const axis = owner.state.layout.axisSettings;
    return {
      limit: owner.state.controls.yMax, flip: owner.state.controls.flipAxes,
      x: axis.x.autoRangeHint, y: axis.y.autoRangeHint, saved: tab.payload.config.axis.autoRangeHint,
      data: tab.payload.data, savedLimit: tab.payload.config.yMax
    };
  }, tabId);
  const initial = await read(id);
  expect(initial.y).toEqual({ min: 0, max: 10, logBase: 0, tickInterval: 2, tickStart: 0 });
  expect(initial.flip).toBe(false);
  await page.locator('#boxPage:not([hidden]) #boxFlipAxes').check();
  await ready(id);
  const flipped = await read(id);
  expect(flipped).toEqual({ ...initial, flip: true, x: initial.y, y: initial.x,
    saved: { x: initial.y, y: initial.x } });
  await activateToolbarSection(page, 'box', 'Format');
  const input = page.locator('#boxPage:not([hidden]) #boxYMax');
  await input.fill('12');
  await input.press('Tab');
  await ready(id);
  const edited = await read(id);
  expect(edited).toEqual({ ...flipped, limit: '12', savedLimit: '12',
    x: { ...flipped.x, max: null }, saved: { ...flipped.saved, x: { ...flipped.x, max: null } } });
  const ticks = await page.locator('#boxPlot text[data-box-axis-tick="x"]').allTextContents();
  expect(ticks.map(Number)).toEqual([0, 2, 4, 6, 8, 10, 12]);
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: false, loadExample: true });
  const peerId = await page.evaluate(() => Main.session.getActiveTab().id);
  expect(peerId).not.toBe(id);
  await ready(peerId);
  await activateToolbarSection(page, 'box', 'Format');
  await expect(input).toHaveValue('');
  await input.fill('30');
  await input.press('Tab');
  await ready(peerId);
  const peer = await read(peerId);
  expect(peer.savedLimit).toBe('30');
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), id)).toBe(true);
  expect(await read(id)).toEqual(flipped);
  expect(await read(peerId)).toEqual(peer);
  await expect(input).toHaveValue('30');
  expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), id)).toBe(true);
  expect(await read(peerId)).toEqual(peer);
  await activateTab(page, id, 'box', { requireMountedRoot: true });
  await ready(id);
  expect(await read(id)).toEqual(edited);
  await expect(input).toHaveValue('12');
});

test('Box endpoint history restores logarithmic settings atomically', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  page.once('dialog', dialog => dialog.accept());
  const fixture = require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled/individual-baseline-boxplot-log2-yaxis-20261027.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => Main.session.getActiveTab()?.type), { timeout: 80_000 }).toBe('box');
  const id = await page.evaluate(() => Main.session.getActiveTab().id);
  const ready = () => waitForComponentOwnerReady(page, 'box', {
    expectedTabId: id, requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
  await ready();
  await activateToolbarSection(page, 'box', 'Format');
  const input = page.locator('#boxPage:not([hidden]) #boxYMin');
  const log = page.locator('#boxPage:not([hidden]) #boxLogScale');
  const read = () => page.evaluate(tabId => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === tabId);
    const owner = Components.box.__testHooks.getSession(tabId);
    return {
      limit: owner.state.controls.yMin, log: owner.state.controls.logScale,
      hint: owner.state.layout.axisSettings.y.autoRangeHint,
      config: tab.payload.config, data: tab.payload.data
    };
  }, id);
  const initial = await read();
  expect(initial.log).toBe(true);
  expect(initial.config.logBase).toBe(2);
  expect(initial.hint).toMatchObject({ min: 2, max: 16 });
  await input.fill('0');
  await input.press('Tab');
  await ready();
  const edited = await read();
  expect(edited).toMatchObject({ limit: '0', log: false,
    hint: { ...initial.hint, min: null }, config: { yMin: '0', logScale: false, logBase: 2 }, data: initial.data });
  await expect(log).not.toBeChecked();
  await expect(page.locator('#boxPage:not([hidden]) [data-log-validation-warning]')).toBeVisible();
  expect(await page.evaluate(tabId => Shared.undoManager.undo({ tabId }), id)).toBe(true);
  await ready();
  const undone = await read();
  expect(undone).toMatchObject({ limit: initial.limit, log: initial.log, hint: initial.hint,
    config: { yMin: initial.config.yMin, logScale: true, logBase: 2, axis: { autoRangeHint: initial.config.axis.autoRangeHint } }, data: initial.data });
  await expect(log).toBeChecked();
  await expect(page.locator('#boxPage:not([hidden]) [data-log-validation-warning]')).toBeHidden();
  expect(await page.evaluate(tabId => Shared.undoManager.redo({ tabId }), id)).toBe(true);
  await ready();
  expect(await read()).toMatchObject({ limit: edited.limit, log: edited.log, hint: edited.hint,
    config: { yMin: '0', logScale: false, logBase: 2, axis: { autoRangeHint: edited.config.axis.autoRangeHint } }, data: initial.data });
  await expect(log).not.toBeChecked();
});
