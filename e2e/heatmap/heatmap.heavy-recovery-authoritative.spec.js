const path = require('path');
const { test, expect } = require('@playwright/test');
const {
  openComponentFromWelcome,
  openReplacementWorkspaceArchive,
  waitForDocumentOpenComplete
} = require('../helpers/workspaceDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { buildWorkspaceArchive, parseWorkspaceArchive, writeBase64File } = require('../helpers/archiveDriver');
const { activateToolbarSection } = require('../helpers/uiDriver');
const { waitForOwnerReady } = require('../../test-support/readiness');

const LARGE_VALUES_CSV = path.resolve(__dirname, '..', '..', '__tests__', 'fixtures', 'scatter', 'v1', 'test-scatter-medium.csv');

async function waitForPublishedHeatmap(page) {
  await page.waitForFunction(() => {
    const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
    if (!svg || svg.getAttribute('data-heatmap-render-complete') !== 'true') {
      return false;
    }
    const layer = svg.querySelector('[data-export-layer="heatmap-cells"]');
    if (!layer) {
      return false;
    }
    const rectCount = layer.querySelectorAll('rect').length;
    const canvas = layer.querySelector('canvas');
    return rectCount > 0 || !!(canvas && canvas.width > 0 && canvas.height > 0);
  }, null, { timeout: 90_000 });
}

async function clearRecoverySnapshot(page) {
  const dismissUnexpectedRecovery = async dialog => {
    await dialog.dismiss();
  };
  page.on('dialog', dismissUnexpectedRecovery);
  try {
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  } finally {
    page.off('dialog', dismissUnexpectedRecovery);
  }

  await page.evaluate(async () => {
    await new Promise(resolve => {
      const request = indexedDB.open('graphitix-document-state', 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('snapshots')) {
          request.result.createObjectStore('snapshots');
        }
      };
      request.onerror = () => resolve();
      request.onsuccess = () => {
        try {
          const db = request.result;
          const transaction = db.transaction('snapshots', 'readwrite');
          transaction.objectStore('snapshots').delete(window.Main?.documentState?.getRecoveryStorageKeys().snapshot || 'active-recovery');
          transaction.oncomplete = () => {
            db.close();
            resolve();
          };
          transaction.onerror = () => {
            db.close();
            resolve();
          };
        } catch (_error) {
          resolve();
        }
      };
    });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
}

async function installHeavyHeatmap(page) {
  await page.waitForFunction(() => !!window.Components?.heatmap?.ready && !!window.__LAST_HEATMAP_HOT__);
  await page.locator('#heatmapView').selectOption('values');
  await page.locator('#heatmapFile').evaluate(input => {
    input.dataset.importOptionsConfirmed = 'true';
  });
  await page.locator('#heatmapFile').setInputFiles(LARGE_VALUES_CSV);

  await page.waitForFunction(() => {
    const tab = window.Main?.session?.getActiveTab?.();
    const stats = window.Components?.heatmap?.__getState?.()?.lastStats;
    return tab?.type === 'heatmap'
      && tab?.payload?.data?.[7358]?.[0] === '1'
      && stats?.rowCount === 7358
      && stats?.columnCount === 3;
  }, null, { timeout: 90_000 });
  await waitForPublishedHeatmap(page);
}

async function editHeatmapTitle(page, value) {
  const title = page.locator('#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="graphTitle"]').first();
  await expect(title).toBeVisible({ timeout: 30_000 });
  await title.dblclick();
  const editor = page.locator('.inline-edit-input').last();
  await expect(editor).toBeVisible();
  await editor.fill(value);
  await page.mouse.click(3, 3);
  await expect(editor).toBeHidden();
  await expect(page.locator('#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="graphTitle"]').first()).toHaveText(value);
}

async function seedRecoverySnapshot(page) {
  await page.evaluate(async () => {
    const openDb = () => new Promise((resolve, reject) => {
      const request = indexedDB.open('graphitix-document-state', 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('snapshots')) {
          request.result.createObjectStore('snapshots');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB open failed.'));
    });

    const context = window.Main.tabs.getSessionActionsContext();
    const blob = await window.Main.sessionActions.buildWorkspaceArchiveBlob(context, {
      scope: 'workspace',
      snapshotKind: 'recovery',
      policyMode: 'recovery',
      captureRenderCacheBeforeSnapshot: false,
      includeRenderCacheInSnapshot: false,
      reason: 'e2e-heavy-heatmap-recovery-no-cache',
      useWorker: true
    });
    const parsed = await window.Shared.graphArchive.parseFile(blob, { fileName: 'recovery.graph' });
    const recoveredHeatmap = parsed?.session?.tabs?.find(tab => tab?.type === 'heatmap');
    if (!recoveredHeatmap || recoveredHeatmap.archiveRenderCache) {
      throw new Error('Recovery fixture must contain authoritative Heatmap payload without a render cache.');
    }
    if (!recoveredHeatmap.payload?.renderModelCache?.model) {
      throw new Error('Recovery fixture must persist the completed Heatmap render model.');
    }
    const tabs = window.Main.session.workspaceState.tabs.filter(tab => tab && !tab.isWelcome && tab.type);
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('snapshots', 'readwrite');
      tx.objectStore('snapshots').put({
        meta: {
          app: 'Graphitix',
          kind: 'recovery',
          version: 1,
          savedAt: new Date().toISOString(),
          updatedAt: Date.now(),
          reason: 'e2e-heavy-heatmap-recovery-no-cache',
          dirty: true,
          hasData: true,
          tabCount: tabs.length,
          fileName: 'workspace.graph',
          fileScope: 'workspace'
        },
        blob
      }, window.Main?.documentState?.getRecoveryStorageKeys().snapshot || 'active-recovery');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('IndexedDB recovery write failed.'));
      };
    });
  });
}

async function reloadAndAcceptRecovery(page) {
  await page.addInitScript(() => {
    window.__heatmapRecoveryOverlaySeen = false;
    const observe = () => {
      const overlay = document.querySelector('#heatmapGraphPanel .venn-loading-overlay:not([hidden])');
      if (overlay) {
        window.__heatmapRecoveryOverlaySeen = true;
      }
    };
    new MutationObserver(observe).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'class', 'data-job-status']
    });
  });
  const handler = async dialog => {
    await dialog.accept();
  };
  page.on('dialog', handler);
  try {
    const recoveryPrompt = page.waitForEvent('dialog', {
      predicate: dialog => dialog.message().includes('Graphitix found recovered changes'),
      timeout: 30_000
    });
    await Promise.all([
      page.reload({ waitUntil: 'domcontentloaded' }),
      recoveryPrompt
    ]);
  } finally {
    page.off('dialog', handler);
  }
}

test('heavy Heatmap publishes one complete graph after crash recovery', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const issues = registerIssueCollectors(page);
  const readinessTimeouts = [];
  page.on('console', message => {
    const text = message.text();
    if (text.includes('workspace restore readiness timed out') || text.includes('workspace async step timed out')) {
      readinessTimeouts.push(text);
    }
  });
  await installLocalCdnOverrides(page);
  await clearRecoverySnapshot(page);
  await openComponentFromWelcome(page, { type: 'heatmap', pageId: 'heatmapPage' }, { first: true });

  await installHeavyHeatmap(page);
  const initialPerformance = await page.evaluate(() => ({
    draw: window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.draw || null,
    renderStages: window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.renderStages || null,
    publication: window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.publication || null,
    workers: window.Components?.heatmap?.__testHooks?.getWorkerRecords?.() || []
  }));
  await editHeatmapTitle(page, 'Recovered heavy heatmap');
  await waitForPublishedHeatmap(page);
  await seedRecoverySnapshot(page);
  await reloadAndAcceptRecovery(page);
  await waitForDocumentOpenComplete(page, 45_000);

  await page.waitForSelector('#heatmapPage:not([hidden])', { timeout: 60_000 });
  await waitForPublishedHeatmap(page);

  const restored = await page.evaluate(() => {
    const svg = document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
    const layer = svg?.querySelector('[data-export-layer="heatmap-cells"]');
    const documentOverlay = document.getElementById('documentOpenOverlay');
    return {
      complete: svg?.getAttribute('data-heatmap-render-complete') || null,
      title: svg?.querySelector('text[data-font-role="graphTitle"]')?.textContent || '',
      activeTabId: window.Main?.session?.workspaceState?.activeTabId || null,
      payloadTitle: window.Main?.session?.getActiveTab?.()?.payload?.config?.title ?? null,
      ownerTitle: window.Components?.heatmap?.__testHooks?.getSession?.(window.Main?.session?.workspaceState?.activeTabId)?.state?.titleText ?? null,
      moduleTitle: window.Components?.heatmap?.__testHooks?.getState?.()?.titleText ?? null,
      rectCount: layer?.querySelectorAll('rect').length || 0,
      canvasCount: layer?.querySelectorAll('canvas').length || 0,
      overlaySeen: window.__heatmapRecoveryOverlaySeen === true,
      documentOverlayPresent: !!documentOverlay,
      documentOverlayHidden: documentOverlay?.hidden === true,
      documentOperation: window.Main?.session?.workspaceState?.documentOperation || null,
      bodyBusy: document.body?.getAttribute('aria-busy') || null,
      activationError: window.Main?.session?.workspaceState?.tabs?.find(tab => tab?.type === 'heatmap')?.activationError || null
    };
  });
  const recoveryPerformance = await page.evaluate(() => ({
    draw: window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.draw || null,
    renderStages: window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.renderStages || null,
    publication: window.Components?.heatmap?.__testHooks?.getPerformance?.()?.performance?.publication || null,
    workers: window.Components?.heatmap?.__testHooks?.getWorkerRecords?.() || [],
    lifecycleEvents: (window.Shared?.componentLifecycle?.getLifecycleEvents?.() || [])
      .filter(event => event?.componentKey === 'heatmap' && /draw|restore|schedule/i.test(String(event?.action || '')))
  }));
  await testInfo.attach('heatmap-recovery-performance.json', {
    body: JSON.stringify({ initialPerformance, recoveryPerformance }, null, 2),
    contentType: 'application/json'
  });

  expect(restored.complete).toBe('true');
  expect(restored.title).toBe('Recovered heavy heatmap');
  expect(restored.rectCount + restored.canvasCount).toBeGreaterThan(0);
  expect(restored.overlaySeen).toBe(true);
  expect(restored.documentOverlayPresent).toBe(true);
  expect(restored.documentOverlayHidden).toBe(true);
  expect(restored.documentOperation).toBeNull();
  expect(restored.bodyBusy).toBeNull();
  expect(restored.activationError).toBeNull();
  expect(recoveryPerformance.draw?.renderModelCacheReused).toBe(true);
  expect(recoveryPerformance.workers).toEqual([]);
  expect(recoveryPerformance.draw?.totalMs).toBeLessThan(initialPerformance.draw?.totalMs);
  expect(recoveryPerformance.lifecycleEvents.filter(event => event.action === 'draw-executed')).toHaveLength(1);
  expect(readinessTimeouts).toEqual([]);
  expect(issues.critical).toEqual([]);
});

test('heavy Heatmap owners retain independent models and frames through edits and two cold archive cycles', async ({ page, browser }, testInfo) => {
  test.setTimeout(360_000);
  const issues = [registerIssueCollectors(page)];
  const baseURL = new URL(page.url() === 'about:blank' ? testInfo.project.use.baseURL : page.url()).origin;
  const viewport = page.viewportSize();
  let coldContext = null;
  await installLocalCdnOverrides(page);
  await clearRecoverySnapshot(page);
  const timings = [];
  const component = { type: 'heatmap', pageId: 'heatmapPage' };
  const active = () => page.evaluate(() => Main.session.getActiveTab().id);
  const ready = async id => {
    await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: id,
      requireMountedRoot: true, requireIdle: true, requirePublished: true, timeout: 90_000 });
    await waitForPublishedHeatmap(page);
    await expect.poll(() => page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
      return !!Main.session.getCurrentRenderCacheCheckpoint(tab);
    }, id), { timeout: 30_000 }).toBe(true);
  };
  const owners = () => page.evaluate(() => Main.session.workspaceState.tabs.filter(t => t.type === 'heatmap').map(t => ({
    id: t.id, title: t.payload.config.title, dataSignature: t.payload.renderModelCache?.dataSignature,
    modelSettingsSignature: t.payload.renderModelCache?.settingsSignature,
    payload: t.payload, layout: Main.session.rehomeTabScopedState(t.layoutState, 'workspace-0'),
    current: !!Main.session.getCurrentRenderCacheCheckpoint(t)
  })));
  const compare = (actual, expected) => {
    expect(actual.map(({ id, ...owner }) => owner)).toEqual(expected.map(({ id, ...owner }) => owner));
  };
  const activate = async (id, label) => {
    const start = Date.now();
    const cursor = await page.evaluate(() => Shared.componentLifecycle.getLifecycleEventCursor());
    await page.locator(`.workspace-tab[data-tab-id="${id}"]`).click();
    await ready(id);
    const evidence = await page.evaluate(({ id, cursor }) => ({
      draws: Shared.componentLifecycle.getLifecycleEvents(cursor).filter(e => e.tabId === id && e.action === 'draw-settled'),
      title: document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="graphTitle"]')?.textContent,
      performance: Components.heatmap.__testHooks.getPerformance().performance,
      workers: Components.heatmap.__testHooks.getWorkerRecords(id)
    }), { id, cursor });
    timings.push({ label, elapsedMs: Date.now() - start, ...evidence });
    expect(evidence.draws, label).toEqual([]);
    expect(evidence.title).toBe((await owners()).find(t => t.id === id).title);
  };
  for (const [index, title] of ['Heavy first owner', 'Heavy second owner'].entries()) {
    const start = Date.now();
    await openComponentFromWelcome(page, component, { first: index === 0 });
    await installHeavyHeatmap(page);
    const id = await active();
    await editHeatmapTitle(page, title);
    await ready(id);
    timings.push({ label: `initial-import-${index}`, elapsedMs: Date.now() - start,
      performance: await page.evaluate(() => Components.heatmap.__testHooks.getPerformance().performance) });
  }
  const original = await owners();
  expect(original).toHaveLength(2);
  expect(original.every(t => t.current && t.payload.renderModelCache?.model)).toBe(true);
  const save = async (label, expected) => {
    const archive = await buildWorkspaceArchive(page, { scope: 'workspace', payloadMode: 'full',
      includeRenderCacheInSnapshot: true, captureRenderCacheBeforeSnapshot: false });
    const parsed = await parseWorkspaceArchive(page, archive.base64);
    const evidence = await page.evaluate(tabs => tabs.map(t => ({
      title: t.payload.config.title, payload: t.payload,
      layout: Main.session.rehomeTabScopedState(t.layout, 'workspace-0'),
      cache: !!t.archiveRenderCache,
      payloadExact: t.archiveRenderCacheSignature === Main.session.serializePayloadSignature(t.payload),
      layoutExact: t.archiveRenderCacheLayoutSignature === Main.session.serializePayloadSignature(t.layout)
    })), parsed.session.tabs);
    expect(evidence).toHaveLength(2);
    for (const [index, tab] of evidence.entries()) {
      expect(tab).toMatchObject({ title: expected[index].title, cache: true, payloadExact: true, layoutExact: true });
      expect(tab.payload).toEqual(expected[index].payload);
      expect(tab.layout).toEqual(expected[index].layout);
    }
    return writeBase64File(archive.base64, testInfo.outputPath(`${label}.graph`));
  };
  const coldOpen = async (file, expected, label) => {
    // A saved test archive is the only input to a fresh document. Do not
    // navigate a dirty page, suppress beforeunload or inherit recovery storage.
    if (coldContext) await coldContext.close();
    else await page.close();
    coldContext = await browser.newContext({ baseURL, viewport });
    page = await coldContext.newPage();
    issues.push(registerIssueCollectors(page));
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#welcomeScreen')).toBeVisible({ timeout: 20_000 });
    const cursor = await page.evaluate(() => Shared.renderCacheDiagnostics.getCursor());
    const start = Date.now();
    await openReplacementWorkspaceArchive(page, file);
    await ready(await active());
    timings.push({ label: `${label}-cold-open`, elapsedMs: Date.now() - start });
    compare(await owners(), expected);
    const restored = await owners();
    for (let pass = 0; pass < 2; pass++) {
      for (const owner of [...restored].reverse()) await activate(owner.id, `${label}-switch-${pass}-${owner.title}`);
    }
    const cacheEvents = await page.evaluate(cursor => Shared.renderCacheDiagnostics.getEvents({ afterCursor: cursor })
      .filter(e => e.phase === 'hydrate').map(e => ({ tabId: e.tabId, outcome: e.outcome, owner: e.cacheOwnerTabId })), cursor);
    expect(new Set(cacheEvents.filter(e => e.outcome === 'hit').map(e => e.tabId))).toEqual(new Set(restored.map(t => t.id)));
    expect(cacheEvents.filter(e => e.outcome === 'hit').every(e => e.owner === e.tabId)).toBe(true);
    expect(cacheEvents.filter(e => e.outcome === 'fallback-redraw')).toEqual([]);
    compare(await owners(), expected);
  };
  try {
    const first = await save('heavy-original', original);
    await coldOpen(first, original, 'original');
    const [a, b] = await owners();
    await activate(a.id, 'edit-owner');
    const root = page.locator('#heatmapPage:not([hidden])');
    await activateToolbarSection(page, 'heatmap', 'General');
    await root.locator('#heatmapView').selectOption('corr-columns');
    await ready(a.id);
    await root.locator('#heatmapView').selectOption('values');
    await ready(a.id);
    await root.getByRole('button', { name: 'Edit colors and scale', exact: true }).click();
    const stops = page.locator('.font-toolbar-host[data-font-toolbar-scope="heatmap"] [data-quantitative-field="stopCount"]:visible');
    await stops.fill('7');
    await stops.press('Tab');
    await ready(a.id);
    await expect.poll(() => page.evaluate(id => Main.session.workspaceState.tabs.find(tab => tab.id === id).payload.config.colors.palette.length, a.id)).toBe(7);
    const appearance = (await owners())[0];
    expect(appearance.payload.data).toEqual(a.payload.data);
    expect(appearance.dataSignature).toBe(a.dataSignature);
    await root.locator('[data-heatmap-cell-hit-layer="1"]').click();
    await root.locator('#heatmapMatrixExtent').fill('216');
    await root.locator('#heatmapMatrixExtent').press('Tab');
    await ready(a.id);
    expect((await owners())[0].payload.data).toEqual(a.payload.data);
    await page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(t => t.id === id);
      Shared.hot.getOwnedTable(tab).setDataAtCell(1, 1, 123.456, 'edit');
    }, a.id);
    await ready(a.id);
    const scientific = (await owners())[0];
    expect(Number(scientific.payload.data[1][1])).toBe(123.456);
    expect(scientific.dataSignature).not.toBe(a.dataSignature);
    await page.evaluate(id => {
      const tab = Main.session.workspaceState.tabs.find(t => t.id === id);
      Shared.hot.getOwnedTable(tab).alter('remove_row', 2, 1, 'header-menu');
    }, a.id);
    await ready(a.id);
    const edited = await owners();
    expect(edited[0].payload.data).toEqual(scientific.payload.data.filter((_, index) => index !== 2));
    expect(edited[0].dataSignature).not.toBe(scientific.dataSignature);
    compare([edited[1]], [b]);
    await page.screenshot({ path: testInfo.outputPath('heavy-edited-owner.png') });
    const second = await save('heavy-edited', edited);
    await coldOpen(second, edited, 'edited');
    const third = await save('heavy-edited-untouched-resave', await owners());
    await coldOpen(third, edited, 'edited-untouched');
    expect(issues.flatMap(item => item.critical)).toEqual([]);
  } finally {
    await testInfo.attach('heavy-owner-performance.json', { body: JSON.stringify(timings, null, 2), contentType: 'application/json' });
    if (coldContext) await coldContext.close();
  }
});
