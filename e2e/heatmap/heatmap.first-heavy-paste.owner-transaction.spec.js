const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

function buildHeavyHeatmapTsv(rowCount = 1000) {
  const rows = ['Gene\tS1\tS2\tS3\tS4'];
  for (let index = 0; index < rowCount; index += 1) {
    rows.push(`Gene_${index}\t${index + 1}\t${index + 2}\t${index + 3}\t${index + 4}`);
  }
  return rows.join('\n');
}

test('first heavy Heatmap paste supersedes a pending projection and survives tab switching', async ({ page }) => {
  test.setTimeout(150_000);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(
    page,
    { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' },
    { first: true, loadExample: false }
  );
  await page.waitForFunction(() => !!window.Components?.heatmap?.ready && !!window.__LAST_HEATMAP_HOT__);
  await page.locator('#heatmapView').selectOption('values');

  const heatmapTabId = await page.evaluate(() => {
    const tab = window.Main?.session?.getActiveTab?.();
    const hot = window.__LAST_HEATMAP_HOT__;
    if (!tab?.id || !hot) {
      throw new Error('Heatmap owner or table is unavailable');
    }
    hot.selectCell?.(0, 0, 0, 0);
    window.__heatmapFirstPasteTransaction = window.Shared.hot.beginOwnerProjectionTransaction({
      hotInstance: hot,
      reason: 'table-import'
    });
    if (!window.__heatmapFirstPasteTransaction) {
      throw new Error('Unable to start owner projection transaction');
    }
    return tab.id;
  });

  const source = () => page.evaluate(() => {
    const { data, config } = Main.session.getActiveTab().payload;
    return { data, clustering: config.clustering, applied: config.clusterDefaultsAutoApplied };
  });
  const initial = await source();
  await page.evaluate(id=>{
    const workspace=Main.components.registry.heatmap;
    const original=workspace.hasRenderablePayload;
    window.__heatmapSourceObserver=[];
    workspace.hasRenderablePayload=function(payload,meta){
      if(meta?.tab?.id===id && payload?.data?.[1000]?.[0]==='Gene_999'){
        const owner=Components.heatmap.__testHooks.getSession(id);
        window.__heatmapSourceObserver.push({canonical:payload.config.clustering,live:owner.state.controls.clustering});
      }
      return original.call(this,payload,meta);
    };
  },heatmapTabId);
  const tsv = buildHeavyHeatmapTsv();
  await page.evaluate((text) => {
    const host = document.getElementById('heatmapHot');
    if (!host) {
      throw new Error('Heatmap AG Grid host is unavailable');
    }
    const transfer = new DataTransfer();
    transfer.setData('text/plain', text);
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', { value: transfer });
    host.dispatchEvent(pasteEvent);
  }, tsv);

  await page.waitForFunction((tabId) => {
    const workspaceState = window.Main?.session?.workspaceState;
    const tab = workspaceState?.tabs?.find(candidate => candidate?.id === tabId);
    const transaction = window.__heatmapFirstPasteTransaction;
    const lastRow = tab?.payload?.data?.[1000] || [];
    return workspaceState?.sessionUserDirty === true
      && lastRow[0] === 'Gene_999'
      && window.Shared.hot.isOwnerProjectionTransactionCurrent(transaction) === false
      && window.Shared.hot.getLastOwnerProjectionTransaction(tab)?.interruptedByUserMutation === true;
  }, heatmapTabId, { timeout: 30_000 });

  await page.waitForFunction(() => {
    const svg = document.getElementById('heatmapSvg');
    const overlay = document.querySelector('#heatmapGraphPanel .venn-loading-overlay:not([hidden])');
    return !overlay
      && svg?.dataset?.heatmapModelType === 'values'
      && window.Components?.heatmap?.__getState?.()?.lastStats?.rowCount === 1000;
  }, null, { timeout: 90_000 });

  const sourceDefaults = await page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(t => t.id === id);
    const owner = Components.heatmap.__testHooks.getSession(id);
    return { canonical: tab.payload.config.clustering, live: owner.state.controls.clustering };
  }, heatmapTabId);
  expect(sourceDefaults.canonical).toEqual(sourceDefaults.live);
  expect(sourceDefaults.canonical.rows).toMatchObject({ enabled: false, showDendrogram: false });
  expect(sourceDefaults.canonical.columns).toMatchObject({ enabled: true, showDendrogram: true });
  const observations=await page.evaluate(()=>window.__heatmapSourceObserver);
  expect(observations.length).toBeGreaterThan(0);
  for(const observation of observations) expect(observation.live).toEqual(observation.canonical);

  await page.locator('#workspaceTabsList .workspace-tab').filter({ hasText: 'Welcome' }).click();
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${heatmapTabId}"]`).click();
  await page.waitForFunction(() => !!window.Components?.heatmap?.ready && !!window.__LAST_HEATMAP_HOT__);

  const restored = await page.evaluate((tabId) => {
    const tab = window.Main?.session?.workspaceState?.tabs?.find(candidate => candidate?.id === tabId);
    const hot = window.__LAST_HEATMAP_HOT__;
    return {
      payloadLastLabel: tab?.payload?.data?.[1000]?.[0] || null,
      tableLastLabel: hot?.getDataAtCell?.(1000, 0) || null,
      rowCount: window.Components?.heatmap?.__getState?.()?.lastStats?.rowCount || 0,
      graphType: document.getElementById('heatmapSvg')?.dataset?.heatmapModelType || null
    };
  }, heatmapTabId);

  expect(restored).toEqual({
    payloadLastLabel: 'Gene_999',
    tableLastLabel: 'Gene_999',
    rowCount: 1000,
    graphType: 'values'
  });
  const sourceReads = await page.evaluate(async tabId => {
    const heatmap = window.Components.heatmap;
    await heatmap.awaitReadyForSnapshot({ tabId, reason: 'e2e-source-read-before' });
    const hot = window.__LAST_HEATMAP_HOT__;
    const read = hot.getIncludedDataMatrix;
    let count = 0;
    hot.getIncludedDataMatrix = function(...args) {
      count += 1;
      return read.apply(this, args);
    };
    try {
      await heatmap.draw({ tabId, force: true, renderImpact: 'analysis', reason: 'e2e-source-read' });
      return { count, rows: heatmap.__getState().lastStats?.rowCount };
    } finally {
      hot.getIncludedDataMatrix = read;
    }
  }, heatmapTabId);
  expect(sourceReads).toEqual({ count: 1, rows: 1000 });
  const pasted = await source();
  for (const [direction, expected] of [['undo', initial], ['redo', pasted]]) {
    expect(await page.evaluate(action => Shared.undoManager[action]({ tabId: Main.session.getActiveTab().id }), direction)).toBe(true);
    await waitForComponentOwnerReady(page, 'heatmap', {
      expectedTabId: heatmapTabId, requireMountedRoot: true, requireIdle: true, requirePublished: false
    });
    expect(await source()).toEqual(expected);
  }
  expect(issues.critical).toEqual([]);
});

test('First Heatmap cell edit commits automatic clustering with owner-scoped undo and redo', async ({ page }) => {
  const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true });
  await page.locator('#heatmapView').selectOption('values');
  const a = await page.evaluate(() => Main.session.getActiveTab().id);
  const ready = id => waitForComponentOwnerReady(page, component, {
    expectedTabId: id, requireMountedRoot: true, requireIdle: true, requirePublished: false
  });
  const read = id => page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(t => t.id === id);
    const owner = Components.heatmap.__testHooks.getSession(id);
    return {
      clustering: tab.payload.config.clustering,
      ownerClustering: owner.state.controls.clustering,
      cell: tab.payload.data?.[1]?.[1] ?? '',
      defaultsApplied: owner.state.clusterDefaultsAutoApplied
    };
  }, id);
  await ready(a);
  const before = await read(a);
  expect(before.clustering).toEqual(before.ownerClustering);
  expect(before.cell).toBe('');
  await page.evaluate(id => {
    const tab = Main.session.workspaceState.tabs.find(t => t.id === id);
    Shared.hot.getOwnedTable(tab).setDataAtCell(1, 1, 7, 'edit');
  }, a);
  await ready(a);
  const after = await read(a);
  expect(after.cell).toBe(7);
  expect(after.defaultsApplied).toBe(true);
  expect(after.clustering).toEqual(after.ownerClustering);
  expect(after.clustering.rows.enabled).toBe(true);
  expect(after.clustering.columns.enabled).toBe(true);

  await openComponentFromWelcome(page, component, { first: false });
  const b = await page.evaluate(() => Main.session.getActiveTab().id);
  await page.locator('#heatmapView').selectOption('values');
  await ready(b);
  expect(b).not.toBe(a);
  const peer = await read(b);
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), a)).toBe(true);
  expect(await read(a)).toEqual(before);
  expect(await read(b)).toEqual(peer);
  expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), a)).toBe(true);
  expect(await read(a)).toEqual(after);
  expect(await read(b)).toEqual(peer);
  await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${a}"]`).click();
  await ready(a);
  expect(await read(a)).toEqual(after);
  expect(issues.critical).toEqual([]);
});

test('Linked Heatmaps replay first source defaults independently and retain explicit choices', async ({ page }) => {
  const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true });
  const a = await page.evaluate(() => Main.session.getActiveTab().id);
  await page.locator('#heatmapView').selectOption('values');
  const rows = page.locator('#heatmapClusterGenes');
  await rows.check();
  await rows.uncheck();
  await page.locator(`.workspace-tab[data-tab-id="${a}"]`).click({ button: 'right' });
  await page.locator('#tabContextCreateLinked').click();
  await page.locator('[data-linked-type="heatmap"]').click();
  await page.waitForFunction(id => Main.session.getActiveTab().id !== id, a);
  const b = await page.evaluate(() => Main.session.getActiveTab().id);
  await page.locator('#heatmapView').selectOption('values');
  const ready = () => waitForComponentOwnerReady(page, component, {
    expectedTabId: b, requireMountedRoot: true, requireIdle: true, requirePublished: false
  });
  const read = () => page.evaluate(ids => ids.map(id => {
    const tab = Main.session.workspaceState.tabs.find(item => item.id === id);
    const { clustering, clusterControlsTouched, clusterDefaultsAutoApplied } = tab.payload.config;
    const owner = Components.heatmap.__testHooks.getSession(id);
    return { clustering, clusterControlsTouched, clusterDefaultsAutoApplied,
      live: owner.state.controls.clustering, applied: owner.state.clusterDefaultsAutoApplied,
      value: Main.session.linkedDatasetStore.get(tab.datasetId).cells[1]?.[1] ?? '' };
  }), [a, b]);
  await ready();
  const before = await read();
  expect(before[0].clusterControlsTouched).toBe(true);
  await page.locator('#heatmapHot .ag-center-cols-container [row-index="0"] [col-id="c1"]').dblclick();
  await page.locator('#heatmapHot .ag-cell-inline-editing input').fill('7');
  await page.keyboard.press('Enter');
  await ready();
  const after = await read();
  expect(after[0]).toEqual({ ...before[0], value: '7' });
  expect(after[1].clustering.rows.enabled).toBe(true);
  expect(after[1].live).toEqual(after[1].clustering);
  expect(after[1].applied).toBe(true);
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), a)).toBe(true);
  await ready();
  expect(await read()).toEqual(before);
  expect(await page.evaluate(id => Shared.undoManager.redo({ tabId: id }), a)).toBe(true);
  await ready();
  expect(await read()).toEqual(after);
  // A later explicit edit in B conflicts with the shared command requested
  // through A. Refuse before touching the cells or either owner's settings.
  await rows.uncheck();
  await ready();
  const explicit = await read();
  expect(explicit[1].clusterControlsTouched).toBe(true);
  expect(await page.evaluate(id => Shared.undoManager.undo({ tabId: id }), a)).toBe(false);
  expect(await read()).toEqual(explicit);
  expect(issues.critical).toEqual([]);
});

test('First wide CSV restores Heatmap source choices in one step and after cold reopen', async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
  const ready = p => waitForComponentOwnerReady(p, component, {
    requireMountedRoot: true, requireIdle: true, requirePublished: false
  });
  const read = p => p.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const owner = Components.heatmap.__testHooks.getSession(tab.id);
    const config = tab.payload.config;
    return {
      data: tab.payload.data,
      clustering: config.clustering, applied: config.clusterDefaultsAutoApplied,
      touched: config.clusterControlsTouched, show: config.showValues,
      controls: owner.state.controls.clustering, liveApplied: owner.state.clusterDefaultsAutoApplied,
      visible: ['heatmapClusterGenes', 'heatmapClusterArrays', 'heatmapShowValues']
        .map(id => document.getElementById(id).checked)
    };
  });
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
  await openComponentFromWelcome(page, component, { first: true });
  await page.locator('#heatmapView').selectOption('values');
  await ready(page);
  const before = await read(page);
  const content = Array.from({ length: 5 }, (_, r) =>
    Array.from({ length: 12 }, (_, c) => c === 0 ? 'Gene' + r : r ? r * c + c % (r + 1) : 'S' + c).join(',')).join('\n');
  await page.locator('#heatmapFile').evaluate(input => { input.dataset.importOptionsConfirmed = 'true'; });
  await page.locator('#heatmapFile').setInputFiles({ name: 'wide.csv', mimeType: 'text/csv', buffer: Buffer.from(content) });
  await page.waitForFunction(() => Components.heatmap.__testHooks.getRenderCommitMeta()?.rowCount === 4);
  await ready(page);
  const after = await read(page);
  expect(after).toMatchObject({ applied: true, liveApplied: true, show: false, visible: [true, true, false] });
  expect(after.controls).toEqual(after.clustering);
  await page.screenshot({ path: testInfo.outputPath('wide.png') });
  for (const [direction, expected] of [['undo', before], ['redo', after]]) {
    expect(await page.evaluate(action => Shared.undoManager[action]({ tabId: Main.session.getActiveTab().id }), direction)).toBe(true);
    await ready(page);
    expect(await read(page)).toEqual(expected);
  }
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot', payloadMode: 'lite' });
  const context = await browser.newContext({ baseURL, viewport });
  try {
    const fresh = await context.newPage();
    await installLocalCdnOverrides(fresh);
    await fresh.goto('/index.html');
    await openWorkspaceArchiveBuffer(fresh, Buffer.from(archive.base64, 'base64'), { reload: false, componentType: 'heatmap' });
    await waitForDocumentOpenComplete(fresh);
    await ready(fresh);
    expect(await read(fresh)).toEqual(after);
    await fresh.setViewportSize({ width: 1000, height: 800 });
    await ready(fresh);
    await fresh.screenshot({ path: testInfo.outputPath('reopened-narrow.png') });
  } finally {
    await context.close();
  }
});

test('Linked Heatmap palettes remain independent of shared source and inactive history', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const component = { type: 'heatmap', pageId: 'heatmapPage', exampleButtonId: 'heatmapLoadExample' };
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  const issues = registerIssueCollectors(page);
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true });
  const a = await page.evaluate(() => Main.session.getActiveTab().id);
  const ready = (p, id) => waitForComponentOwnerReady(p, component, {
    expectedTabId: id, requireMountedRoot: true, requireIdle: true, requirePublished: true
  });
  const activate = async (p, id) => {
    await p.evaluate(id => Main.tabs.activateTab(id), id);
    await ready(p, id);
  };
  const read = (p, ids) => p.evaluate(ids => {
    const tabs = ids.map(id => Main.session.workspaceState.tabs.find(tab => tab.id === id));
    return {
      owners: tabs.map(tab => ({
        datasetId: tab.datasetId,
        data: tab.payload.data,
        config: tab.payload.config,
        stats: tab.payload.stats,
        palette: Components.heatmap.__testHooks.getSession(tab.id).state.palette
      })),
      source: Main.session.linkedDatasetStore.get(tabs[0].datasetId)
    };
  }, ids);
  const unchangedByPalette = ({ config, palette: _palette, ...owner }) => {
    const { colors: _colors, valueScale: _valueScale, ...rest } = config;
    return { ...owner, config: rest };
  };
  const choose = async (id, name) => {
    const root = page.locator('#heatmapPage:not([hidden])');
    await root.locator('[data-heatmap-color-scale-bar="1"]').click();
    await root.locator('.color-scheme-picker__button').click();
    await root.locator('.color-scheme-picker__option[data-scheme-id="surface-' + name + '"]').click();
    await ready(page, id);
  };
  await page.locator('#heatmapView').selectOption('values');
  await page.locator('#heatmapFile').evaluate(input => { input.dataset.importOptionsConfirmed = 'true'; });
  const csv = 'Gene,S1,S2,S3\nA,-4,0,8\nB,2,-1,6\nC,1,7,-2';
  await page.locator('#heatmapFile').setInputFiles({
    name: 'linked-palette.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)
  });
  await page.waitForFunction(() => Components.heatmap.__testHooks.getRenderCommitMeta()?.rowCount === 3);
  await ready(page, a);
  await page.locator(`.workspace-tab[data-tab-id="${a}"]`).click({ button: 'right' });
  await page.locator('#tabContextCreateLinked').click();
  await page.locator('[data-linked-type="heatmap"]').click();
  await page.waitForFunction(id => Main.session.getActiveTab().id !== id, a);
  const b = await page.evaluate(() => Main.session.getActiveTab().id);
  await page.locator('#heatmapView').selectOption('values');
  await ready(page, b);
  const ids = [a, b];
  const initial = await read(page, ids);
  expect(initial.source).toBeTruthy();
  expect(initial.owners.map(owner => owner.datasetId)).toEqual([initial.source.id, initial.source.id]);
  expect(initial.source.cells[1].slice(0, 4)).toEqual(['A', '-4', '0', '8']);
  await choose(b, 'magma');
  const magma = await read(page, ids);
  expect(magma.source).toEqual(initial.source);
  expect(magma.owners[0]).toEqual(initial.owners[0]);
  expect(unchangedByPalette(magma.owners[1])).toEqual(unchangedByPalette(initial.owners[1]));
  expect(magma.owners[1].config.colors).toEqual({ version: 1, palette: 'magma', scale: { mode: 'linear', min: null, max: null } });
  expect(magma.owners[1].palette).toEqual(magma.owners[1].config.colors);
  await activate(page, a);
  await choose(a, 'viridis');
  const both = await read(page, ids);
  expect(both.source).toEqual(initial.source);
  expect(both.owners[1]).toEqual(magma.owners[1]);
  expect(unchangedByPalette(both.owners[0])).toEqual(unchangedByPalette(initial.owners[0]));
  expect(both.owners[0].config.colors.palette).toBe('viridis');
  for (const [phase, expected] of [['undo', initial.owners[1]], ['redo', both.owners[1]]]) {
    expect(await page.evaluate(({ b, phase }) => Shared.undoManager[phase]({ tabId: b }), { b, phase })).toBe(true);
    await ready(page, a);
    expect(await read(page, ids)).toEqual({ source: both.source, owners: [both.owners[0], expected] });
  }
  await activate(page, b);
  expect(await read(page, ids)).toEqual(both);
  await expect(page.locator('#heatmapPage:not([hidden]) .color-scheme-picker__button')).toHaveAccessibleName('Palette: Magma');
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', snapshotKind: 'document-snapshot', payloadMode: 'lite' });
  const context = await browser.newContext({ baseURL, viewport });
  try {
    const fresh = await context.newPage();
    await installLocalCdnOverrides(fresh);
    await fresh.goto('/index.html');
    await openWorkspaceArchiveBuffer(fresh, Buffer.from(archive.base64, 'base64'), { reload: false, componentType: 'heatmap' });
    await waitForDocumentOpenComplete(fresh);
    const reopenedIds = await fresh.evaluate(() => Main.session.workspaceState.tabs.filter(tab => tab.type === 'heatmap').map(tab => tab.id));
    expect(reopenedIds).toHaveLength(2);
    for (const [index, name] of ['Viridis', 'Magma'].entries()) {
      await activate(fresh, reopenedIds[index]);
      await expect(fresh.locator('#heatmapPage:not([hidden]) .color-scheme-picker__button')).toHaveAccessibleName('Palette: ' + name);
    }
    const reopened = await read(fresh, reopenedIds);
    expect(reopened.owners.map(owner => owner.datasetId)).toEqual([reopened.source.id, reopened.source.id]);
    expect(reopened.source.cells).toEqual(both.source.cells);
    expect(reopened.source.revision).toBe(both.source.revision);
    expect(reopened.source.rowIds).toEqual(both.source.rowIds);
    expect(reopened.source.columnIds).toEqual(both.source.columnIds);
    const withoutRuntimeId = ({ datasetId: _datasetId, ...owner }) => owner;
    expect(reopened.owners.map(withoutRuntimeId)).toEqual(both.owners.map(withoutRuntimeId));
  } finally {
    await context.close();
  }
  expect(issues.critical).toEqual([]);
});
