const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForAnimationFrame, waitForComponentOwnerReady } = require('../helpers/contractWaits');

const PIE = { type: 'pie', pageId: 'piePage', exampleButtonId: 'pieLoadExample' };

test('stacked Pie unlocked horizontal resize publishes one stable viewport per width', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, PIE, { first: true, loadExample: true });
  await page.locator('#piePage:not([hidden]) #pieChartType').selectOption('stacked');
  await page.waitForFunction(() =>
    document.querySelectorAll('#piePage:not([hidden]) #piePlot [data-pie-trace-mode="stacked"]').length > 0
  );
  await waitForComponentOwnerReady(page, 'pie', {
    requireMountedRoot: true,
    requirePublished: true,
    requireIdle: true,
    timeout: 30_000
  });

  const readEndpoint = () => page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const box = document.querySelector('#piePage:not([hidden]) .svgbox');
    const saved = tab.layoutState.svgBox.dataset;
    return {
      revision: tab.userRevision,
      history: Shared.undoManager.getTabHistoryInfo(tab.id),
      frame: [box.dataset.graphWidthPx, box.dataset.graphHeightPx],
      savedFrame: [saved.graphWidthPx, saved.graphHeightPx],
      data: tab.payload.data,
      stats: tab.payload.config.stats
    };
  });
  const before = await readEndpoint();
  await page.evaluate(() => {
    const panel = document.querySelector('#piePage:not([hidden]) #pieGraphPanel');
    const ownerId = window.Main.session.workspaceState.activeTabId;
    const getOwnerState = () => window.Components.pie.__testHooks.getSession(ownerId)?.state;
    let stateRef = getOwnerState();
    if (!stateRef) throw new Error('Missing Pie owner state');
    window.__pieResizeOwnerStateReplacements = 0;
    window.__pieResizeTransientStatePublications = 0;
    window.__pieResizeOwnerStateSampling = true;
    window.__pieResizeGeometrySamples = [];
    const sampleOwnerState = () => {
      if (!window.__pieResizeOwnerStateSampling) return;
      const nextState = getOwnerState();
      if (stateRef && nextState && nextState !== stateRef) {
        window.__pieResizeOwnerStateReplacements += 1;
      }
      stateRef = nextState;
      if (nextState?.resizeState?.active === true) {
        window.__pieResizeTransientStatePublications += 1;
      }
      const svg = panel?.querySelector('#piePlot svg#pieSvg');
      const bars = Array.from(svg?.querySelectorAll?.('[data-pie-trace-mode="stacked"]') || []);
      const box = panel?.querySelector('.svgbox');
      if (svg && bars.length) {
        const xs = bars.map(node => Number(node.getAttribute('x'))).filter(Number.isFinite);
        const widths = bars.map(node => Number(node.getAttribute('width'))).filter(Number.isFinite);
        window.__pieResizeGeometrySamples.push({
          boxWidth: box?.getBoundingClientRect?.().width || 0,
          svgWidth: svg.getBoundingClientRect().width,
          viewWidth: Number(svg.viewBox?.baseVal?.width) || 0,
          barX: xs.length ? Math.min(...xs) : 0,
          barWidth: widths[0] || 0,
          renderedBarWidth: bars[0]?.getBoundingClientRect?.().width || 0
        });
      }
      requestAnimationFrame(sampleOwnerState);
    };
    requestAnimationFrame(sampleOwnerState);
    window.__pieResizeOverlayPaints = [];
    const sample = () => {
      const overlay = panel?.querySelector('.venn-loading-overlay');
      if(overlay && !overlay.hidden && overlay.classList.contains('is-visible')) {
        window.__pieResizeOverlayPaints.push(performance.now());
      }
    };
    window.__pieResizeOverlayObserver = new MutationObserver(sample);
    window.__pieResizeOverlayObserver.observe(panel, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', 'aria-hidden']
    });
  });

  const handle = page.locator('#piePage:not([hidden]) #pieGraphPanel .svgbox .resizer-vertical').first();
  const box = await handle.boundingBox();
  if (!box) throw new Error('Pie graph resize handle is unavailable');
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let step = 1; step <= 40; step += 1) {
    await page.mouse.move(startX + step * 2, startY);
    await waitForAnimationFrame(page);
  }
  const ownerState = await page.evaluate(() => {
    window.__pieResizeOwnerStateSampling = false;
    const samples = window.__pieResizeGeometrySamples || [];
    return {
      replacements: window.__pieResizeOwnerStateReplacements || 0,
      transientPublications: window.__pieResizeTransientStatePublications || 0,
      geometry: samples,
      liveGeometry: samples[samples.length - 1] || null
    };
  });
  const during = await readEndpoint();
  const deferredRecovery = await page.evaluate(() => Main.documentState.writeRecoverySnapshot('resize-preview-recovery'));
  expect(deferredRecovery).toMatchObject({ status: 'deferred', reason: 'pending-owner-interaction' });
  expect(await readEndpoint()).toEqual(during);
  await page.mouse.up();
  await waitForComponentOwnerReady(page, 'pie', {
    requireMountedRoot: true,
    requirePublished: true,
    requireIdle: true,
    timeout: 30_000
  });

  const settled = await page.evaluate(() => {
    window.__pieResizeOverlayObserver?.disconnect();
    const panel = document.querySelector('#piePage:not([hidden]) #pieGraphPanel');
    const box = panel?.querySelector('.svgbox');
    const svg = panel?.querySelector('#piePlot svg#pieSvg');
    const bar = svg?.querySelector('[data-pie-trace-mode="stacked"]');
    return {
      overlayPaints: window.__pieResizeOverlayPaints || [],
      boxWidth: box?.getBoundingClientRect?.().width || 0,
      viewWidth: Number(svg?.viewBox?.baseVal?.width) || 0,
      renderedBarWidth: bar?.getBoundingClientRect?.().width || 0
    };
  });
  const viewWidthsByBoxWidth = new Map();
  ownerState.geometry.forEach(sample => {
    const key = Math.round(sample.boxWidth);
    const widths = viewWidthsByBoxWidth.get(key) || [];
    widths.push(sample.viewWidth);
    viewWidthsByBoxWidth.set(key, widths);
  });
  const viewportSpreads = Array.from(viewWidthsByBoxWidth.values())
    .filter(widths => widths.length > 1)
    .map(widths => Math.max(...widths) - Math.min(...widths));
  await testInfo.attach('pie-live-resize-owner-and-geometry.json', {body:JSON.stringify({ownerState,settled,viewportSpreads},null,2),contentType:'application/json'});
  expect(ownerState.replacements).toBe(0);
  expect(ownerState.transientPublications).toBe(0);
  expect(Math.max(0, ...viewportSpreads)).toBeLessThanOrEqual(2);
  expect(ownerState.liveGeometry).not.toBeNull();
  expect(Math.abs(ownerState.liveGeometry.boxWidth - settled.boxWidth)).toBeLessThanOrEqual(1);
  expect(Math.abs(ownerState.liveGeometry.viewWidth - settled.viewWidth)).toBeLessThanOrEqual(2);
  expect(Math.abs(ownerState.liveGeometry.renderedBarWidth - settled.renderedBarWidth)).toBeLessThanOrEqual(2);
  expect(settled.overlayPaints).toEqual([]);
  const after = await readEndpoint();
  await testInfo.attach('pie-resize-transaction-endpoints.json', {
    body: JSON.stringify({ before, during, after }), contentType: 'application/json'
  });
  expect(during.revision).toBe(before.revision);
  expect(during.history).toEqual(before.history);
  expect(during.savedFrame).toEqual(before.savedFrame);
  expect(after.revision).toBe(before.revision + 1);
  expect(after.history.stackLength).toBe(before.history.stackLength + 1);
  expect(after.history.pointer).toBe(before.history.pointer + 1);
  expect(after.frame).toEqual(after.savedFrame);
  expect(after.frame).not.toEqual(before.frame);
  expect(after.data).toEqual(before.data);
  expect(after.stats).toEqual(before.stats);
  // The due recovery must resume through its ordinary scheduler and retain
  // the accepted frame and rich cache, rather than capture the preview.
  const committedRevision = await page.evaluate(() => Main.session.workspaceState.sessionRevision);
  await expect.poll(() => page.evaluate(() => Main.documentState.getRecoveryPerformance()?.revision), { timeout: 30_000 }).toBe(committedRevision);
  const recovered = await page.evaluate(async () => {
    const record = await new Promise((resolve, reject) => {
      const request = indexedDB.open('graphitix-document-state', 2);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const get = db.transaction('snapshots', 'readonly').objectStore('snapshots').get(Main.documentState.getRecoveryStorageKeys().snapshot);
        get.onsuccess = () => { db.close(); resolve(get.result); };
        get.onerror = () => { db.close(); reject(get.error); };
      };
    });
    const parsed = await Shared.graphArchive.parseFile(record.blob, { fileName: 'recovery.graph' });
    const tab = parsed.session.tabs.find(item => item.type === 'pie');
    return { revision: record.meta.revision, frame: ['graphWidthPx', 'graphHeightPx'].map(key => tab.layout.svgBox.dataset[key]),
      data: tab.payload.data, stats: tab.payload.config.stats, hasCache: !!tab.archiveRenderCache };
  });
  expect(recovered).toEqual({ revision: committedRevision, frame: after.savedFrame, data: after.data, stats: after.stats, hasCache: true });
  const replay = async direction => {
    expect(await page.evaluate(action => Shared.undoManager[action](), direction)).toBe(true);
    await waitForComponentOwnerReady(page, 'pie', {
      requireMountedRoot: true, requirePublished: true, requireIdle: true, timeout: 30_000
    });
    return readEndpoint();
  };
  const undone = await replay('undo');
  const redone = await replay('redo');
  await testInfo.attach('pie-resize-history-endpoints.json', {
    body: JSON.stringify({ before, after, undone, redone }), contentType: 'application/json'
  });
  expect(undone.frame).toEqual(before.frame);
  expect(undone.savedFrame).toEqual(before.savedFrame);
  expect(undone.history.pointer).toBe(before.history.pointer);
  expect(redone.frame).toEqual(after.frame);
  expect(redone.savedFrame).toEqual(after.savedFrame);
  expect(redone.history).toEqual(after.history);
  expect(undone.data).toEqual(before.data);
  expect(redone.data).toEqual(after.data);
  expect(undone.stats).toEqual(before.stats);
  expect(redone.stats).toEqual(after.stats);
  expect(issues.critical).toEqual([]);
});
