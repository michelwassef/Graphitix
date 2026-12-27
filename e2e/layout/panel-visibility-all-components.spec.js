'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { activateToolbarSection } = require('../helpers/uiDriver');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer, parseWorkspaceArchive } = require('../helpers/archiveDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { getComponentByType } = require('../../test-support/componentCatalog');

const componentTypes = ['venn', 'box', 'scatter', 'pca', 'surface', 'line', 'heatmap', 'roc', 'survival', 'hist', 'pie'];

async function panelButton(page, component, panel) {
  const toolbar = await activateToolbarSection(page, component, 'General');
  return toolbar.locator(`[data-panel-visibility-toggle="${panel}"]`);
}

async function expectMode(page, component, graph, statistics) {
  await expect(await panelButton(page, component, 'graph')).toHaveAttribute('aria-pressed', String(graph));
  await expect(await panelButton(page, component, 'statistics')).toHaveAttribute('aria-pressed', String(statistics));
}

async function setMode(page, component, graph, statistics) {
  for (const [panel, visible] of [['graph', graph], ['statistics', statistics]]) {
    const button = await panelButton(page, component, panel);
    if (await button.getAttribute('aria-pressed') !== String(visible)) await button.click();
    await expect(button).toHaveAttribute('aria-pressed', String(visible));
  }
}

async function frameSnapshot(region) {
  return region.evaluate(async node => {
    const digest = async value => [...new Uint8Array(await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(value)
    ))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return {
      svg: await Promise.all([...node.querySelectorAll('svg[id]')].map(async svg => ({
        viewBox: svg.getAttribute('viewBox'),
        width: svg.getAttribute('width'),
        height: svg.getAttribute('height'),
        content: await digest(svg.innerHTML)
      }))),
      canvas: await Promise.all([...node.querySelectorAll('canvas')].map(async canvas => ({
        width: canvas.width,
        height: canvas.height,
        pixels: await digest(canvas.toDataURL())
      })))
    };
  });
}

async function editVisibleTable(page, root, type) {
  const tableId = type === 'box' ? 'hot' : `${type}Hot`;
  const cells = root.locator(`#${tableId} .ag-center-cols-container .ag-row .ag-cell[col-id]`);
  let numeric = null;
  let fallback = null;
  for (const cell of await cells.all()) {
    if (!(await cell.isVisible())) continue;
    const text = (await cell.innerText()).trim();
    if (!text) continue;
    fallback ||= { cell, text };
    const value = Number(text.replaceAll(',', ''));
    if (Number.isFinite(value)) {
      numeric = { cell, text, value };
      break;
    }
  }
  const target = numeric || fallback;
  expect(target, `${type} must expose an editable data cell`).toBeTruthy();
  const next = numeric
    ? String(type === 'hist' ? numeric.value + 1000 : Number((numeric.value + 1.137).toFixed(3)))
    : `${target.text}-edited`;
  await target.cell.dblclick();
  await expect(target.cell).toHaveClass(/ag-cell-inline-editing/);
  const editor = target.cell.locator('input,textarea').first();
  await expect(editor).toBeVisible();
  await editor.fill(next);
  await editor.press('Enter');
  await expect(target.cell).not.toHaveClass(/ag-cell-inline-editing/);
  return next;
}

for (const type of componentTypes) {
  test(`${type} keeps all four toolbar modes and publishes one fresh reveal draw after hidden work`, async ({ page }, testInfo) => {
    test.setTimeout(type === 'box' ? 180_000 : 120_000);
    await installLocalCdnOverrides(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const component = getComponentByType(type);
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    await waitForOwnerReady(page, { type, requireMountedRoot: true, requireIdle: true });

    const root = page.locator(`#${component.pageId}:not([hidden])`);
    const graphRegion = root.locator('[data-workspace-region="graph"]').first();
    const statisticsRegion = root.locator('[data-workspace-region="statistics"]').first();
    const graph = await panelButton(page, component, 'graph');
    const statistics = await panelButton(page, component, 'statistics');
    await expectMode(page, component, true, true);
    await expect(graphRegion).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${type}-both-desktop.png`) });

    await graph.click();
    await expect(graphRegion).toBeHidden();
    await expect(statisticsRegion).toBeVisible();
    await expectMode(page, component, false, true);
    await page.screenshot({ path: testInfo.outputPath(`${type}-statistics-only.png`) });

    await statistics.focus();
    await page.keyboard.press('Space');
    await expect(statisticsRegion).toBeHidden();
    await expectMode(page, component, false, false);
    await page.screenshot({ path: testInfo.outputPath(`${type}-data-only-desktop.png`) });

    await graph.focus();
    await page.keyboard.press('Space');
    await expect(graphRegion).toBeVisible();
    await expect(statisticsRegion).toBeHidden();
    await expectMode(page, component, true, false);
    await page.screenshot({ path: testInfo.outputPath(`${type}-graph-only-desktop.png`) });

    await statistics.click();
    await expect(statisticsRegion).toBeVisible();
    await expectMode(page, component, true, true);
    await waitForOwnerReady(page, { type, requireMountedRoot: true, requireIdle: true });

    await page.setViewportSize({ width: 900, height: 700 });
    await waitForOwnerReady(page, { type, requireMountedRoot: true, requireIdle: true });
    await page.screenshot({ path: testInfo.outputPath(`${type}-both-narrow.png`) });
    await setMode(page, component, false, true);
    await expect(graphRegion).toBeHidden();
    await expect(statisticsRegion).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${type}-statistics-only-narrow.png`) });
    await setMode(page, component, false, false);
    await expect(graphRegion).toBeHidden();
    await expect(statisticsRegion).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath(`${type}-data-only-narrow.png`) });
    await setMode(page, component, true, false);
    await expect(graphRegion).toBeVisible();
    await expect(statisticsRegion).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath(`${type}-graph-only-narrow.png`) });
    await setMode(page, component, true, true);
    await expect(graphRegion).toBeVisible();
    await expect(statisticsRegion).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });
    await waitForOwnerReady(page, { type, requireMountedRoot: true, requireIdle: true });

    const owner = await page.evaluate(() => ({
      id: window.Main.session.getActiveTab().id,
      data: JSON.stringify(window.Main.session.getActiveTab().payload.data)
    }));
    const hiddenCursor = await page.evaluate(() => window.Shared.componentLifecycle.getLifecycleEventCursor());
    await (await panelButton(page, component, 'graph')).click();
    await expect(graphRegion).toBeHidden();
    await expect(statisticsRegion).toBeVisible();
    await waitForOwnerReady(page, { type, requireMountedRoot: true, requireIdle: true });
    const beforeHiddenWork = await frameSnapshot(graphRegion);

    if (type === 'heatmap') {
      await root.locator('#heatmapLogTransform').check();
      await expect(root.locator('#heatmapLogTransform')).toBeChecked();
    } else {
      await editVisibleTable(page, root, type);
      await expect.poll(() => page.evaluate(id => JSON.stringify(
        window.Main.session.workspaceState.tabs.find(tab => tab.id === id)?.payload.data
      ), owner.id), { timeout: 30_000 }).not.toBe(owner.data);
    }
    await expect.poll(() => page.evaluate(({ type, id, cursor }) =>
      window.Shared.componentLifecycle.getLifecycleEvents(cursor).filter(event => event.componentKey === type
        && event.tabId === id && event.action === 'draw-settled'
        && event.details?.publication?.graphHiddenSuppressed === true).length,
    { type, id: owner.id, cursor: hiddenCursor }), { timeout: 30_000 }).toBeGreaterThan(0);
    expect(await frameSnapshot(graphRegion)).toEqual(beforeHiddenWork);

    const revealCursor = await page.evaluate(() => window.Shared.componentLifecycle.getLifecycleEventCursor());
    await (await panelButton(page, component, 'graph')).click();
    await expect(graphRegion).toBeVisible();
    await expect.poll(() => page.evaluate(({ type, id, cursor }) =>
      window.Shared.componentLifecycle.getLifecycleEvents(cursor).filter(event => event.componentKey === type
        && event.tabId === id && event.action === 'draw-request' && event.reason === 'graph-panel-revealed').length,
    { type, id: owner.id, cursor: revealCursor }), { timeout: 30_000 }).toBe(1);
    await waitForOwnerReady(page, { type, requireMountedRoot: true, requireIdle: true });
    const revealEvents = await page.evaluate(({ type, id, cursor }) =>
      window.Shared.componentLifecycle.getLifecycleEvents(cursor).filter(event => event.componentKey === type
        && event.tabId === id && (event.action === 'draw-request' || event.action === 'draw-settled'))
        .map(event => ({
        action: event.action,
        reason: event.reason || null,
        phase: event.phase || null,
        requestId: event.details?.requestId || event.details?.drawRequestId || null,
        drawToken: event.details?.drawToken || event.details?.publication?.drawToken || null,
        publication: event.details?.publication ? {
          accepted: event.details.publication.accepted === true,
          status: event.details.publication.status || null,
          graphHiddenSuppressed: event.details.publication.graphHiddenSuppressed === true
        } : null
      })), { type, id: owner.id, cursor: revealCursor });
    expect(revealEvents.filter(event => event.action === 'draw-settled' && event.phase === 'complete'
      && event.publication?.accepted === true && event.reason !== 'resize-observer'),
      JSON.stringify(revealEvents)).toHaveLength(1);
    expect(await frameSnapshot(graphRegion)).not.toEqual(beforeHiddenWork);

    if (type === 'box') {
      for (const payloadMode of ['full', 'lite', 'adaptive']) {
        for (const mode of [[true, true], [true, false], [false, true], [false, false]]) {
          await setMode(page, component, mode[0], mode[1]);
          const archive = await buildWorkspaceArchive(page, {
            scope: 'workspace', useWorker: false, payloadMode
          });
          const fileName = `panel-visibility-${payloadMode}.graph`;
          const parsed = await parseWorkspaceArchive(page, archive.base64, fileName);
          const archivedOwner = parsed.session.tabs.find(tab => tab.type === type && !tab.isWelcome);
          expect(archivedOwner).toBeTruthy();
          const storedVisibility = archivedOwner.uiState?.panelVisibility;
          expect({
            graph: storedVisibility?.graph !== false,
            statistics: storedVisibility?.statistics !== false
          }).toEqual({ graph: mode[0], statistics: mode[1] });
          if (!mode[0]) expect(archivedOwner.previewMarkup).toBeFalsy();
          const savedPayload = archivedOwner.payload;
          await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), {
            fileName, reload: true, componentType: type
          });
          await waitForOwnerReady(page, { type, requireMountedRoot: true, requireIdle: true });
          const restored = await page.evaluate(() => {
            const tab = Main.session.getActiveTab();
            return { payload: tab.payload, visibility: Main.session.readPanelVisibility(tab), id: tab.id };
          });
          expect(restored.visibility).toEqual({ graph: mode[0], statistics: mode[1] });
          expect(restored.payload).toEqual(savedPayload);
          await expectMode(page, component, mode[0], mode[1]);
          const restoredRoot = page.locator(`#${component.pageId}:not([hidden])`);
          await expect(restoredRoot.locator('[data-workspace-region="graph"]').first()).toHaveCount(1);
          if (mode[0]) await expect(restoredRoot.locator('[data-workspace-region="graph"]').first()).toBeVisible();
          else await expect(restoredRoot.locator('[data-workspace-region="graph"]').first()).toBeHidden();
          if (mode[1]) await expect(restoredRoot.locator('[data-workspace-region="statistics"]').first()).toBeVisible();
          else await expect(restoredRoot.locator('[data-workspace-region="statistics"]').first()).toBeHidden();
          if (!mode[0]) {
            await expect(page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${restored.id}"]`))
              .not.toHaveAttribute('data-has-preview', 'true');
          }
        }
      }
    }

    await setMode(page, component, false, true);
    await expect(graphRegion).toBeHidden();
    const closingOwnerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
    await page.evaluate(id => window.Main.tabs.closeTab(id, {
      force: true, skipPrompt: true, reason: 'e2e-close-owner-with-hidden-graph'
    }), closingOwnerId);
    await expect(page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${closingOwnerId}"]`)).toHaveCount(0);
    await expect.poll(() => page.evaluate(id => window.Main.session.workspaceState.tabs.some(tab => tab.id === id), closingOwnerId)).toBe(false);
  });
}

test('Heatmap checks Graph visibility again when a pending user draw commits', async ({ page }) => {
  test.setTimeout(60_000);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const component = getComponentByType('heatmap');
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await waitForOwnerReady(page, { type: 'heatmap', requireMountedRoot: true, requireIdle: true });

  const root = page.locator('#heatmapPage:not([hidden])');
  const graphRegion = root.locator('[data-workspace-region="graph"]').first();
  const ownerId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  const cursor = await page.evaluate(() => window.Shared.componentLifecycle.getLifecycleEventCursor());
  await page.evaluate(() => {
    const jobs = window.Shared.jobs;
    const originalFactory = jobs.createExecutionContext;
    const gate = { entered: false, released: false, release: null };
    window.__heatmapVisibilityCheckpoint = gate;
    window.__heatmapOriginalExecutionFactory = originalFactory;
    jobs.createExecutionContext = function createHeldHeatmapExecution(options) {
      const execution = originalFactory.call(this, options);
      if (options?.component !== 'heatmap' || !execution) return execution;
      return new Proxy(execution, {
        get(target, key, receiver) {
          if (key !== 'checkpoint') return Reflect.get(target, key, receiver);
          const checkpoint = Reflect.get(target, key, target);
          if (typeof checkpoint !== 'function') return checkpoint;
          return async (...args) => {
            gate.entered = true;
            if (!gate.released) await new Promise(resolve => { gate.release = resolve; });
            return Reflect.apply(checkpoint, target, args);
          };
        }
      });
    };
  });

  const metric = root.locator('#heatmapArraysMetric');
  await metric.selectOption('spearman');
  await expect(metric).toHaveValue('spearman');
  await expect.poll(() => page.evaluate(() => window.__heatmapVisibilityCheckpoint?.entered), {
    timeout: 30_000
  }).toBe(true);
  await (await panelButton(page, component, 'graph')).click();
  await expect(graphRegion).toBeHidden();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const hiddenFrame = await frameSnapshot(graphRegion);
  await page.evaluate(() => {
    const gate = window.__heatmapVisibilityCheckpoint;
    gate.released = true;
    gate.release?.();
  });
  await expect.poll(() => page.evaluate(({ id, cursor }) =>
    window.Shared.componentLifecycle.getLifecycleEvents(cursor).some(event => event.componentKey === 'heatmap'
      && event.tabId === id && event.action === 'draw-settled'
      && event.details?.publication?.graphHiddenSuppressed === true), { id: ownerId, cursor }), {
    timeout: 30_000
  }).toBe(true);
  expect(await frameSnapshot(graphRegion)).toEqual(hiddenFrame);

  const revealCursor = await page.evaluate(() => window.Shared.componentLifecycle.getLifecycleEventCursor());
  await (await panelButton(page, component, 'graph')).click();
  await expect(graphRegion).toBeVisible();
  await expect.poll(() => page.evaluate(({ id, cursor }) =>
    window.Shared.componentLifecycle.getLifecycleEvents(cursor).filter(event => event.componentKey === 'heatmap'
      && event.tabId === id && event.action === 'draw-request' && event.reason === 'graph-panel-revealed').length,
  { id: ownerId, cursor: revealCursor }), { timeout: 30_000 }).toBe(1);
  await expect.poll(() => page.evaluate(({ id, cursor }) =>
    window.Shared.componentLifecycle.getLifecycleEvents(cursor).filter(event => event.componentKey === 'heatmap'
      && event.tabId === id && event.action === 'draw-settled' && event.phase === 'complete'
      && event.reason === 'graph-panel-revealed').length,
  { id: ownerId, cursor: revealCursor }), { timeout: 30_000 }).toBe(1);
  expect(await frameSnapshot(graphRegion)).not.toEqual(hiddenFrame);
  await page.evaluate(() => {
    window.Shared.jobs.createExecutionContext = window.__heatmapOriginalExecutionFactory;
    delete window.__heatmapVisibilityCheckpoint;
    delete window.__heatmapOriginalExecutionFactory;
  });
});

test('Summary data exposes the visible reason when Statistics cannot run', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  const component = getComponentByType('box');
  await openComponentFromWelcome(page, component, { first: true });
  await waitForOwnerReady(page, { type: 'box', requireMountedRoot: true, requireIdle: true });

  const root = page.locator('#boxPage:not([hidden])');
  await activateToolbarSection(page, component, 'Data');
  await root.getByRole('button', { name: 'Summary data', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Summary table/ });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Estimate').selectOption('median');
  await dialog.getByLabel('Uncertainty').selectOption('limits');
  await dialog.getByRole('button', { name: /^(Apply|Create table)$/ }).click();
  await expect(dialog).toBeHidden();
  await waitForOwnerReady(page, { type: 'box', requireMountedRoot: true, requireIdle: true });

  const toolbar = await activateToolbarSection(page, component, 'General');
  const graph = toolbar.locator('[data-panel-visibility-toggle="graph"]');
  const statistics = toolbar.locator('[data-panel-visibility-toggle="statistics"]');
  const reason = 'Statistics are unavailable for this summary layout.';
  await expect(graph).toBeEnabled();
  await expect(statistics).toBeDisabled();
  await expect(statistics).toHaveAttribute('aria-pressed', 'true');
  await expect(statistics).toHaveAttribute('title', reason);
  await expect(statistics).toHaveAttribute('data-tooltip', reason);
});
