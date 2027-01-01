const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchive, parseWorkspaceArchive } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { clickWorkspaceTab, workspaceTabTarget, selectReplicateMode, clickExampleButton, activateToolbarSection } = require('../helpers/uiDriver');
const { legendEntriesControls } = require('../helpers/graphPresentationToolbar');
const { clearRecoverySnapshot, reloadAndAcceptRecovery } = require('../helpers/recoveryDriver');
const pageErrors = new WeakMap();

async function prepareNativeCandidate(page, fixture) {
  return page.evaluate(async encoded => {
    const checkpoint = await window.Main.sessionActions.createDocumentCheckpoint(window.Main.tabs.getSessionActionsContext(), {
      reason: 'test-prism-source-rows', snapshotKind: 'document-snapshot', policyMode: 'manual-save',
      captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false
    });
    const tabs = checkpoint.snapshot.tabs.filter(tab => tab.prismBinding);
    const result = await Shared.prismWriter.preflight({
      sourceBytes: Uint8Array.from(atob(encoded), character => character.charCodeAt(0)),
      descriptor: window.Main.session.workspaceState.sourceDocuments[0],
      bindings: tabs.map(tab => ({ tab, binding: tab.prismBinding }))
    });
    if (!result.available || !result.candidateBytes) return { available: result.available, reason: result.reason, changes: result.changes };
    const zip = await window.JSZip.loadAsync(result.candidateBytes);
    const tableId = tabs[0].prismBinding.tableId;
    return { available: true, content: JSON.parse(await zip.file(`data/tables/${tableId}/content.json`).async('string')),
      csv: await zip.file(`data/tables/${tableId}/data.csv`).async('string'),
      tablePatches: result.patches.filter(patch => patch.kind === 'table-data').length };
  }, require('fs').readFileSync(fixture).toString('base64'));
}

test('Prism linked observation rows support typing, paste, insertion, deletion, native save and reopen', async ({ page, browserName }, testInfo) => {
  test.setTimeout(150_000);
  const fixture = require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/linked/testline.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome && tab.datasetId && tab.prismBinding).length), { timeout: 60_000 }).toBe(2);
  const ids = await page.evaluate(() => Object.fromEntries(window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => [tab.type, tab.id])));
  await clickWorkspaceTab(page, ids.line);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  const readYTitlePosition = () => page.evaluate(id => window.Main.session.workspaceState.tabs
    .find(tab => tab.id === id).payload.config.labelPositions?.yLabel ?? null, ids.line);
  const titlePosition = await readYTitlePosition();
  const readSource = () => page.evaluate(() => {
    const source = Main.session.linkedDatasetStore.get(Main.session.getActiveTab().datasetId);
    return { cells: source.cells, rowIds: source.rowIds };
  });
  const original = await readSource();
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.alter('remove_row', 3, 1, 'header-menu'), ids.line);
  await expect.poll(async () => (await readSource()).cells.length).toBe(original.cells.length - 1);
  const shortened = await prepareNativeCandidate(page, fixture);
  // Ordinary deletion is supported, but native physical-row attributes still
  // require the original observation identities in their original positions.
  expect(shortened).toMatchObject({ available: false, reason: expect.stringContaining('Native source structural row changes are not yet certified') });
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.undo(), ids.line);
  await expect.poll(readSource).toEqual(original);
  expect(await prepareNativeCandidate(page, fixture)).toMatchObject({ available: true, content: { numberOfRows: 5 } });
  const nextCell = page.locator('#lineHot .ag-center-cols-container [row-index="5"] [col-id="c1"]');
  await nextCell.dblclick();
  await page.locator('#lineHot .ag-cell-inline-editing input').fill('6.2');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.Main.session.linkedDatasetStore
    .get(window.Main.session.getActiveTab().datasetId).cells.length)).toBe(7);
  await nextCell.click();
  const pasteText = '6.2\t3.2\t8.1\n4.4\t4.8\t9';
  if (browserName === 'firefox') {
    // Firefox does not implement Playwright's clipboard permission grant.
    // Exercise the same mounted grid paste listener with a browser event.
    expect(await page.locator('#lineHot').evaluate((host, text) => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', text);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: transfer });
      host.dispatchEvent(event);
      return event.defaultPrevented;
    }, pasteText)).toBe(true);
  } else {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await page.evaluate(text => navigator.clipboard.writeText(text), pasteText);
    await page.keyboard.press('Control+V');
  }
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  await expect.poll(() => page.locator('#linePlot svg [data-line-point-interaction]').evaluateAll(nodes =>
    Math.max(...nodes.map(node => JSON.parse(node.getAttribute('data-line-point-interaction')).point.x))))
    .toBe(7);
  await page.screenshot({ path: testInfo.outputPath('line-added-observations.png'), fullPage: true });
  await clickWorkspaceTab(page, ids.box);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: ids.box, requireIdle: true });
  expect(await page.evaluate(id => Shared.hot.__tabTablePools.box.byTab[id].instance.getSourceData()
    .slice(6, 8).map(row => row.slice(0, 3).map(Number)), ids.box)).toEqual([[6.2, 3.2, 8.1], [4.4, 4.8, 9]]);
  await page.evaluate(id => {
    const grid = Shared.hot.__tabTablePools.box.byTab[id].instance;
    grid.alter('insert_row_above', 2, 1, 'header-menu');
    grid.alter('remove_row', 3, 1, 'header-menu');
    grid.undo();
    grid.undo();
  }, ids.box);
  expect(await page.evaluate(() => window.Main.session.linkedDatasetStore
    .get(window.Main.session.getActiveTab().datasetId).cells.length)).toBe(8);
  expect(await readYTitlePosition()).toEqual(titlePosition);
  const nativeSave = await prepareNativeCandidate(page, fixture);
  expect(nativeSave, JSON.stringify(nativeSave)).toMatchObject({ available: true, content: { numberOfRows: 7 } });
  expect(nativeSave.csv.trim().split(/\r?\n/).slice(-2)).toEqual(['6.2,3.2,8.1', '4.4,4.8,9']);
  const archive = await buildWorkspaceArchive(page);
  const parsed = await parseWorkspaceArchive(page, archive.base64);
  expect(parsed.manifest.datasets[0].rows.ids).toHaveLength(8);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('added-observations.graph'), componentType: 'box' });
  const restored = await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome)
    .map(tab => ({ type: tab.type, rows: tab.payload.data.length, linked: !!tab.datasetId })));
  expect(restored.every(tab => tab.rows === 8 && tab.linked)).toBe(true);
});

test('Prism graphs from one native table share edits without sharing graph settings', async ({ page }) => {
  test.setTimeout(90_000);
  await page.locator('#welcomeGraphFileInput').setInputFiles(require('path').join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10/linked/one-table-2-box.prism'));
  await expect.poll(() => page.evaluate(() => {
    const tabs = window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome);
    return tabs.length === 2 && tabs.every(tab => tab.datasetId && tab.prismBinding)
      && new Set(tabs.map(tab => tab.datasetId)).size === 1;
  }), { timeout: 60_000 }).toBe(true);
  // Select native identities, not incidental workspace tab order.
  const nativeOwners = () => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => ({
      id: tab.id, graphId: tab.prismBinding.graphId, graphType: tab.payload.config.graphType
    })));
  const initial = await nativeOwners();
  const box = initial.find(tab => tab.graphId === '3FC6CF16-9A5C-4378-AB66-0A148CB3B39A');
  const strip = initial.find(tab => tab.graphId === '137B3B1E-0F05-42B0-B05D-117143ACBD7A');
  expect(box?.graphType).toBe('box');
  expect(strip?.graphType).toBe('strip');
  await clickWorkspaceTab(page, box.id);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: box.id, requireIdle: true });
  await page.selectOption('#boxGraphType', 'bar');
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
  await page.evaluate(id => Shared.hot.__tabTablePools.box.byTab[id].instance.setDataAtCell(1, 0, 12, 'edit'), box.id);
  await clickWorkspaceTab(page, strip.id);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: strip.id, requireIdle: true });
  await expect(page.locator('#boxGraphType')).toHaveValue('strip');
  expect(await page.evaluate(id => Shared.hot.__tabTablePools.box.byTab[id].instance.getSourceData()[1][0], strip.id)).toBe(12);
  await clickWorkspaceTab(page, box.id);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: box.id, requireIdle: true });
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
});

test('Prism Column source links Box and implicit-X Line through edits and reopen', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.locator('#welcomeGraphFileInput').setInputFiles(require('path').join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10/linked/testline.prism'));
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome)
    .map(tab => ({ type: tab.type, linked: !!tab.datasetId })).sort((a,b) => a.type.localeCompare(b.type))),
  { timeout: 60_000 }).toEqual([
    { type: 'box', linked: true }, { type: 'line', linked: true }
  ]);
  const ids = await page.evaluate(() => Object.fromEntries(window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => [tab.type, tab.id])));
  for (const type of ['line', 'box']) {
    await clickWorkspaceTab(page, ids[type]);
    await waitForOwnerReady(page, { type, expectedTabId: ids[type], requireIdle: true });
    await expect(page.locator(type === 'line' ? '#linePlot svg' : '#boxPlot svg')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`prism-${type}.png`), fullPage: true });
  }
  expect(await page.evaluate(() => {
    const tabs = window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome);
    return new Set(tabs.map(tab => tab.datasetId)).size;
  })).toBe(1);
  await page.evaluate(id => {
    Shared.hot.__tabTablePools.box.byTab[id].instance.setDataAtCell(1, 0, 9, 'edit');
  }, ids.box);
  await clickWorkspaceTab(page, ids.line);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  expect(await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.getSourceData()[1].slice(0, 4), ids.line))
    .toEqual(['', 9, '2.3', '4.2']);
  const nativeSave = await prepareNativeCandidate(page, require('path').join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10/linked/testline.prism'));
  expect(nativeSave, JSON.stringify(nativeSave)).toMatchObject({ available: true });
  expect(nativeSave.tablePatches).toBeGreaterThan(0);
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.undo(), ids.line);
  const archive = await buildWorkspaceArchive(page);
  const parsed = await parseWorkspaceArchive(page, archive.base64);
  expect(parsed.manifest.datasets).toHaveLength(1);
  expect(parsed.session.tabs.find(tab => tab.type === 'line').payload.data[1]).toEqual(['', '3.4', '2.3', '4.2']);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('linked-prism.graph') });
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => !tab.isWelcome)
    .map(tab => tab.type).sort())).toEqual(['box', 'line']);
});

test('PZFX linked Box and Line preserve source edits in both views and archive', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const fixture = require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/linked/testline.pzfx');
  await installPrismCopyProbe(page, '__pzfxLinkedSave', require('fs').readFileSync(fixture).toString('base64'), 'testline.pzfx');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome && tab.datasetId && tab.prismBinding).length), { timeout: 60_000 }).toBe(2);
  const ids = await page.evaluate(() => Object.fromEntries(window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => [tab.type, tab.id])));
  await clickWorkspaceTab(page, ids.box);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: ids.box, requireIdle: true });
  await page.evaluate(id => Shared.hot.__tabTablePools.box.byTab[id].instance.setDataAtCell(1, 0, 9, 'edit'), ids.box);
  await clickWorkspaceTab(page, ids.line);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  expect(await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.getSourceData()[1][1], ids.line)).toBe(9);
  const candidate = await page.evaluate(async encoded => {
    const checkpoint = await window.Main.sessionActions.createDocumentCheckpoint(window.Main.tabs.getSessionActionsContext(), {
      reason: 'test-pzfx-linked', snapshotKind: 'document-snapshot', policyMode: 'manual-save',
      captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false
    });
    const tabs = checkpoint.snapshot.tabs.filter(tab => tab.prismBinding);
    const result = await Shared.prismWriter.preflight({ sourceBytes: Uint8Array.from(atob(encoded), char => char.charCodeAt(0)),
      descriptor: window.Main.session.workspaceState.sourceDocuments[0], bindings: tabs.map(tab => ({ tab, binding: tab.prismBinding })) });
    if (!result.available) return { available: false, reason: result.reason, changes: result.changes };
    const project = Shared.pzfxTransport.open(result.candidateBytes);
    const columns = project.sourceColumns(project.table(tabs[0].prismBinding.tableId));
    return { available: true, rows: columns.map(column => column.values.map(node => node.textContent)), views: tabs.length };
  }, require('fs').readFileSync(fixture).toString('base64'));
  expect(candidate, JSON.stringify(candidate)).toMatchObject({ available: true, views: 2 });
  expect(candidate.rows.flat().map(String)).toContain('9');
  const readSource = () => page.evaluate(() => {
    const source = Main.session.linkedDatasetStore.get(Main.session.getActiveTab().datasetId);
    return { cells: source.cells, rowIds: source.rowIds };
  });
  const original = await readSource();
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.alter('remove_row', 3, 1, 'header-menu'), ids.line);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.undo(), ids.line);
  await expect.poll(() => page.evaluate(() => window.Main.session.linkedDatasetStore.get(window.Main.session.getActiveTab().datasetId).cells.length)).toBe(6);
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.redo(), ids.line);
  await expect.poll(() => page.evaluate(() => window.Main.session.linkedDatasetStore.get(window.Main.session.getActiveTab().datasetId).cells.length)).toBe(5);
  const shortened = await page.evaluate(async encoded => {
    const checkpoint = await window.Main.sessionActions.createDocumentCheckpoint(window.Main.tabs.getSessionActionsContext(), {
      reason: 'test-pzfx-linked-row', snapshotKind: 'document-snapshot', policyMode: 'manual-save',
      captureRenderCacheBeforeSnapshot: false, includeRenderCacheInSnapshot: false
    });
    const tabs = checkpoint.snapshot.tabs.filter(tab => tab.prismBinding);
    const result = await Shared.prismWriter.preflight({ sourceBytes: Uint8Array.from(atob(encoded), char => char.charCodeAt(0)),
      descriptor: window.Main.session.workspaceState.sourceDocuments[0], bindings: tabs.map(tab => ({ tab, binding: tab.prismBinding })) });
    if (!result.available) return { available: false, reason: result.reason };
    const project = Shared.pzfxTransport.open(result.candidateBytes);
    const columns = project.sourceColumns(project.table(tabs[0].prismBinding.tableId));
    return { available: true, rows: columns.map(column => column.values.map(node => node.textContent)) };
  }, require('fs').readFileSync(fixture).toString('base64'));
  // PZFX has no certified physical-row deletion inverse. The ordinary
  // linked edit remains valid and must survive an archive independently.
  expect(shortened, JSON.stringify(shortened)).toMatchObject({ available: false,
    reason: expect.stringContaining('Native source structural row changes are not yet certified') });
  const deleted = await readSource();
  expect(deleted.cells).toEqual(original.cells.filter((_, index) => index !== 3));
  expect(deleted.rowIds).toEqual(original.rowIds.filter((_, index) => index !== 3));
  const deletedArchive = await buildWorkspaceArchive(page);
  const deletedParsed = await parseWorkspaceArchive(page, deletedArchive.base64);
  expect(deletedParsed.manifest.datasets[0].rows.ids).toEqual(deleted.rowIds);
  expect(deletedParsed.session.tabs.filter(tab => tab.prismBinding).every(tab => tab.payload.data.length === deleted.cells.length)).toBe(true);
  // Restore the original physical identity order before exercising the
  // independently supported native value, append and style operations.
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.undo(), ids.line);
  await expect.poll(readSource).toEqual(original);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  const save = async count => {
    const workspace = page.locator('#linePage:not([hidden])');
    await workspace.getByRole('tab', { name: 'General', exact: true }).click();
    await workspace.getByRole('button', { name: 'Save changes', exact: true }).click();
    await exportPrismCopy(page, '__pzfxLinkedSave');
    await expect.poll(() => page.evaluate(expected => window.__pzfxLinkedSave.copies >= expected ? window.__pzfxLinkedSave.copies
      : document.getElementById('prismSaveFormatPrompt-status')?.textContent || 'pending', count),
      { timeout: 30_000 }).toBe(count);
  };
  await save(1);
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.setDataAtCell(6, 1, '6.2', 'edit'), ids.line);
  await expect.poll(async () => (await readSource()).cells.length).toBe(original.cells.length + 1);
  const appended = await readSource();
  expect(appended.cells.slice(0, -1)).toEqual(original.cells);
  expect(appended.rowIds.slice(0, -1)).toEqual(original.rowIds);
  expect(String(appended.cells.at(-1)[0])).toBe('6.2');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  await save(2);
  const savedValues = await page.evaluate(() => {
    const project = Shared.pzfxTransport.open(window.__pzfxLinkedSave.bytes());
    return project.sourceColumns(project.table(window.Main.session.getActiveTab().prismBinding.tableId))
      .map(column => column.values.map(node => node.textContent));
  });
  expect(savedValues[0].at(-1)).toBe('6.2');
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.setDataAtCell(0, 1, 'Renamed', 'edit'), ids.line);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  await save(3);
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.setDataAtCell(0, 1, 'Untreated', 'edit'), ids.line);
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  await save(4);
  const savedTitle = await page.evaluate(() => {
    const project = Shared.pzfxTransport.open(window.__pzfxLinkedSave.bytes());
    return project.sourceColumns(project.table(window.Main.session.getActiveTab().prismBinding.tableId))[0].title.textContent;
  });
  expect(savedTitle).toBe('Untreated');
  const oldBoxHash = await page.evaluate(async id => {
    const graphId = window.Main.session.workspaceState.tabs.find(tab => tab.id === id).prismBinding.graphId;
    return Shared.prismDocument.sha256(Shared.pzfxTransport.open(window.__pzfxLinkedSave.bytes()).readGraph(graphId));
  }, ids.box);
  const marker = page.locator('#linePlot [data-line-point-interaction]').first();
  await expect(marker).toBeVisible();
  await marker.click();
  const toolbar = page.locator('.font-toolbar-host[data-font-toolbar-scope="line"]').last();
  await toolbar.locator('.shared-fill-style-chip').first().click();
  const picker = page.getByRole('dialog', { name: 'Color picker' });
  const color = picker.getByRole('textbox', { name: 'Enter a hex color' });
  await color.fill('#008000');
  await color.press('Enter');
  await page.keyboard.press('Escape');
  await save(5);
  const graphs = await page.evaluate(async ({ boxId, lineId }) => {
    const project = Shared.pzfxTransport.open(window.__pzfxLinkedSave.bytes());
    const graphId = id => window.Main.session.workspaceState.tabs.find(tab => tab.id === id).prismBinding.graphId;
    const info = await Shared.prismBinary.inspect(project.readGraph(graphId(lineId)), bytes => window.pako.inflate(bytes));
    return { boxHash: await Shared.prismDocument.sha256(project.readGraph(graphId(boxId))),
      colors: info.seriesStyles.map(style => style.symbolColor?.hex) };
  }, { boxId: ids.box, lineId: ids.line });
  expect(graphs.boxHash).toBe(oldBoxHash);
  expect(graphs.colors).toContain('#008000');
  const expectedHash = await page.evaluate(async () => Shared.prismDocument.sha256(window.__pzfxLinkedSave.original));
  const archive = await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('linked-pzfx.graph') });
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => tab.prismBinding?.sourceFormat === 'pzfx').length)).toBe(2);
  const restored = await page.evaluate(() => ({
    sources: window.Main.session.workspaceState.sourceDocuments.map(source => ({ format: source.sourceFormat, hash: source.baselineHash })),
    datasets: new Set(window.Main.session.workspaceState.tabs.filter(tab => tab.prismBinding).map(tab => tab.datasetId)).size
  }));
  expect(restored).toEqual({ sources: [{ format: 'pzfx', hash: expectedHash }], datasets: 1 });
});

async function active(page) {
  return page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return { id: tab.id, title: tab.title, type: tab.type };
  });
}

async function link(page, sourceId, type) {
  await clickWorkspaceTab(page, sourceId, { button: 'right' });
  await page.locator('#tabContextCreateLinked').click();
  const {type:sourceType,format} = await page.evaluate(id => {
    const tab = window.Main.session.workspaceState.tabs.find(tab => tab.id === id);
    return {type:tab.type,format:tab.payload.config.tableFormat};
  }, sourceId);
  const enabled = await page.locator('#tabContextLinkedTypes [data-linked-type]:enabled')
    .evaluateAll(actions => actions.map(action => action.dataset.linkedType).sort());
  expect(enabled).toEqual(sourceType === 'heatmap' || (sourceType === 'box' && format !== 'grouped') ? ['box', 'heatmap'] : [sourceType]);
  await page.locator(`[data-linked-type="${type}"]`).click();
  await expect.poll(async () => (await active(page)).id).not.toBe(sourceId);
  const tab = await active(page);
  await waitForOwnerReady(page, { type, expectedTabId: tab.id, requireIdle: true });
  return tab;
}

test.beforeEach(async ({ page }) => {
  const errors = [];
  pageErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
  await installLocalCdnOverrides(page);
  await page.goto('/index.html');
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

for (const type of ['box', 'line', 'scatter']) {
  test(`${type}: linked source refuses before editor and dependent publication`, async ({page}) => {
    test.setTimeout(120_000);
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const source=await active(page);
    const target=await link(page,source.id,type);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:target.id,requireIdle:true});
    await ready();
    const result=await page.evaluate(()=>{
      const session=Main.session, owner=session.getActiveTab(), grid=Shared.hot.getOwnedTable(owner);
      const manager=Shared.hot.getAttachedDataViewsManager(grid);
      const members=session.linkedDatasetStore.members(owner.datasetId);
      const before=()=>JSON.stringify({record:session.linkedDatasetStore.get(owner.datasetId),
        owners:members.map(tab=>({payload:tab.payload,binding:tab.dataBindings,revision:tab.userRevision,
          linkedRevision:tab.linkedDatasetRevision,pending:tab.linkedDatasetProjectionPending,
          signature:tab.payloadSignature,cacheSignature:tab.renderCacheSignature,
          history:Shared.undoManager.getTabHistoryInfo({tabId:tab.id})})),
        editor:grid.getSourceData(),selection:grid.getSelectedLast(),views:manager.serialize({includeData:true}),
        revision:session.workspaceState.sessionRevision});
      const initial=before();
      const prepare=manager.prepareActiveSourceUpdate;
      let attempts=0;
      manager.prepareActiveSourceUpdate=()=>{attempts++;return null;};
      let refused;
      try {refused=grid.setDataAtCell(1,1,123.5,'edit')===false;}
      finally {manager.prepareActiveSourceUpdate=prepare;}
      return {attempts,refused,unchanged:before()===initial};
    });
    expect(result).toEqual({attempts:1,refused:true,unchanged:true});
    await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(1,1,123.5,'edit'));
    await ready();
    expect(await page.evaluate(()=>{
      const session=Main.session,owner=session.getActiveTab(), grid=Shared.hot.getOwnedTable(owner);
      const record=session.linkedDatasetStore.get(owner.datasetId);
      return {source:record.cells[1][1],payload:owner.payload.data[1][1],editor:grid.getSourceData()[1][1],
        raw:Shared.hot.getAttachedDataViewsManager(grid).getView('raw').data[1][1]};
    })).toEqual({source:123.5,payload:123.5,editor:123.5,raw:123.5});
    await clickWorkspaceTab(page, source.id);
    await waitForOwnerReady(page,{type,expectedTabId:source.id,requireIdle:true});
    expect(await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSourceData()[1][1])).toBe(123.5);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await waitForOwnerReady(page,{type,expectedTabId:source.id,requireIdle:true});
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await waitForOwnerReady(page,{type,expectedTabId:source.id,requireIdle:true});
    expect(await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSourceData()[1][1])).toBe(123.5);
  });

  test(`${type}: linked structural replacement and replay share source acceptance`, async ({page}) => {
    test.setTimeout(120_000);
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const source=await active(page);
    const target=await link(page,source.id,type);
    const ready=()=>waitForOwnerReady(page,{type,expectedTabId:target.id,requireIdle:true});
    await ready();
    await page.evaluate(()=>{
      const owner=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(owner);
      const before=Main.session.linkedDatasetStore.get(owner.datasetId);
      grid.alter('insert_row_below',grid.countSourceRows()-1,4,'autoGrow');
      if(Main.session.linkedDatasetStore.get(owner.datasetId)!==before) throw new Error('Editor growth changed canonical source');
    });
    await ready();
    const command=async (action,refuse)=>page.evaluate(({action,refuse})=>{
      const session=Main.session,owner=session.getActiveTab(),grid=Shared.hot.getOwnedTable(owner);
      const manager=Shared.hot.getAttachedDataViewsManager(grid);
      const members=session.linkedDatasetStore.members(owner.datasetId);
      const snapshot=()=>JSON.stringify({record:session.linkedDatasetStore.get(owner.datasetId),
        owners:members.map(tab=>({payload:tab.payload,binding:tab.dataBindings,revision:tab.userRevision,
          linkedRevision:tab.linkedDatasetRevision,pending:tab.linkedDatasetProjectionPending,
          signature:tab.payloadSignature,cacheSignature:tab.renderCacheSignature,
          archiveCacheSignature:tab.archiveRenderCacheSignature,uiState:tab.uiState,
          history:Shared.undoManager.getTabHistoryInfo({tabId:tab.id})})),
        editor:grid.getSourceData(),selection:grid.getSelectedLast(),
        exclusions:grid.exportExclusions(),filters:grid.exportFilters(),
        views:manager.serialize({includeData:true}),revision:session.workspaceState.sessionRevision});
      const original=snapshot(),prepare=manager.prepareLinkedPrimaryUpdate;
      let attempts=0;
      const setGridOption=grid.gridApi.setGridOption;
      const observations=[];
      grid.gridApi.setGridOption=function(key,...args){
        if(key==='rowData'){
          const record=session.linkedDatasetStore.get(owner.datasetId);
          observations.push(Shared.dataViewPersistence.sameRawMatrix(manager.getView('raw').data,record.cells)
            && Shared.dataViewPersistence.sameRawMatrix(owner.payload.data,record.cells));
        }
        return setGridOption.call(this,key,...args);
      };
      if(refuse) manager.prepareLinkedPrimaryUpdate=()=>{attempts++;return null;};
      let accepted;
      try {
        if(action==='insert') accepted=grid.alter('insert_row_above',2,1,'header-menu');
        else if(action==='spare-insert'){
          const length=session.linkedDatasetStore.get(owner.datasetId).cells.length;
          if(grid.countSourceRows()<=length+1) throw new Error('Expected spare editor rows');
          accepted=grid.alter('insert_row_above',length+1,1,'header-menu');
        }
        else if(action==='replace'){
          const matrix=session.linkedDatasetStore.get(owner.datasetId).cells.map(row=>row.slice());
          matrix[1][1]=123.5;
          accepted=grid.loadData(matrix,{source:'test-replace',recordUndo:true});
        }else accepted=Shared.undoManager[action]();
      }finally {manager.prepareLinkedPrimaryUpdate=prepare;grid.gridApi.setGridOption=setGridOption;}
      const record=session.linkedDatasetStore.get(owner.datasetId);
      return {attempts,refused:accepted===false,unchanged:snapshot()===original,observations,
        rows:record.cells.length,value:record.cells[1][1],
        admitted:Shared.dataViewPersistence.sameRawValues(grid.getSourceData(),record.cells)
          && Shared.dataViewPersistence.sameRawMatrix(owner.payload.data,record.cells)
          && Shared.dataViewPersistence.sameRawMatrix(manager.getView('raw').data,record.cells)};
    },{action,refuse});
    const original=await page.evaluate(()=>Main.session.linkedDatasetStore.get(Main.session.getActiveTab().datasetId).cells);
    for(const action of ['spare-insert','undo','redo','undo','insert','undo','redo','replace','undo','redo']){
      expect(await command(action,true)).toMatchObject({attempts:1,refused:true,unchanged:true});
      const accepted=await command(action,false);
      expect(accepted).toMatchObject({refused:false,unchanged:false,admitted:true});
      expect(accepted.observations.length).toBeGreaterThan(0);
      expect(accepted.observations.every(Boolean)).toBe(true);
      if(action==='insert'||action==='spare-insert') expect(accepted.rows).toBe(original.length+1);
      if(action==='replace') expect(accepted.value).toBe(123.5);
      await ready();
    }
    await clickWorkspaceTab(page, source.id);
    await waitForOwnerReady(page,{type,expectedTabId:source.id,requireIdle:true});
    expect(await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSourceData()[1][1])).toBe(123.5);
  });
}

for (const {type,grouped=false,automatic=false,densityPeer=false} of [{type:'box'},{type:'box',grouped:true},{type:'scatter'},{type:'scatter',automatic:true},{type:'scatter',automatic:true,densityPeer:true}]) {
  test(`${type}${grouped?' grouped':''}${automatic?' automatic palette':''}${densityPeer?' with density peer':''}: dense direct linked peers defer matrix projection`, async ({page},testInfo)=>{
    test.setTimeout(180000);
    await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
    const source=await active(page);
    const ready=owner=>waitForOwnerReady(page,{type,expectedTabId:owner.id,requireIdle:true,requirePublished:true});
    await ready(source);
    if(grouped){
      await selectReplicateMode(page,'box','grouped');
      await activateToolbarSection(page,'box','Data');
      await page.locator('#boxGroupedReplicates').fill('2');
      await page.locator('#boxGroupedReplicates').press('Enter');
    }
    if(type==='scatter'&&!automatic){
      const picker=page.locator('#scatterPage:not([hidden]) .color-scheme-picker');
      await picker.locator('[data-color-scheme-toggle="1"]').click();
      await picker.locator('[data-scheme-id="colorblind-8"]').click();
      await ready(source);
    }
    if(automatic){
      // Isolate categorical palette defaults from automatic density mode.
      // At this observation count density has its own meaningful legend.
      await page.locator('#scatterPage:not([hidden]) #scatterColorMode').selectOption('solid');
      await ready(source);
      expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.colorMode)).toBe('solid');
    }
    await page.evaluate(({type,grouped,automatic})=>{
      const grid=Shared.hot.getOwnedTable(Main.session.getActiveTab());
      const matrix=type==='scatter'?[['Label','X','Y']]:grouped?[['A','','B',''],['Early','Late','Early','Late']]:[['A','B']];
      for(let i=1;i<=12001;i++) matrix.push(type==='scatter'?['Group '+(automatic?Number(i===12001):i%2),i,i%53]:grouped?[i%71,i%53,i%61,i%47]:[i%71,i%53]);
      grid.loadData(matrix,{source:'dense-linked-fixture',recordUndo:true});
    },{type,grouped,automatic});
    await ready(source);
    const target=await link(page,source.id,type);
    await ready(target);
    if(automatic){
      const peerMode=densityPeer?'auto':'solid';
      await page.locator('#scatterPage:not([hidden]) #scatterColorMode').selectOption(peerMode);
      await ready(target);
      expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.colorMode)).toBe(peerMode);
    }
    const receipt=await page.evaluate(({source,type,grouped})=>{
      const session=Main.session,owner=session.getActiveTab(),peer=session.workspaceState.tabs.find(tab=>tab.id===source.id);
      const component=Components[type],grid=Shared.hot.getOwnedTable(owner);
      const previous=peer.payload,record=session.linkedDatasetStore.get(owner.datasetId);
      const row=12001+Number(grouped),col=1,old=record.cells[row][col],value=old+123;
      const apply=component.applyTablePayloadData, calls=[];
      component.applyTablePayloadData=function(payload,matrix,meta){calls.push(meta?.tab?.id||meta?.tabId);return apply.apply(this,arguments);};
      try {grid.setDataAtCell(row,col,value,'edit');}
      finally {component.applyTablePayloadData=apply;}
      const next=session.linkedDatasetStore.get(owner.datasetId);
      return {row,col,value,old,rows:record.cells.length,eligible:!component.requiresTablePayloadDataProjection(previous,{tab:peer,before:record,after:next}),
        groupedState:previous.config.grouped,activeGrouped:owner.payload.config.grouped,
        palette:{override:previous.config.colorSchemeUserOverride,scheme:previous.config.colorScheme},
        activePalette:{override:owner.payload.config.colorSchemeUserOverride,scheme:owner.payload.config.colorScheme},
        calls,pending:peer.linkedDatasetProjectionPending,untouched:peer.payload===previous&&peer.payload.data[row][col]===old,
        current:session.linkedDatasetStore.get(owner.datasetId).cells[row][col]===value&&owner.payload.data[row][col]===value};
    },{source,type,grouped});
    expect(receipt).toMatchObject({rows:12002+Number(grouped),eligible:true,pending:true,untouched:true,current:true});
    if(grouped){
      expect(receipt.groupedState).toMatchObject({replicatesPerGroup:2,groups:['A','B'],conditions:['Early','Late']});
      expect(receipt.activeGrouped).toEqual(receipt.groupedState);
    }
    if(automatic){
      expect(receipt.palette.override).toBe(false);
      expect(receipt.activePalette).toEqual(receipt.palette);
    }
    expect(receipt.calls).not.toContain(source.id);
    await ready(target);
    await clickWorkspaceTab(page, source.id);
    await ready(source);
    expect(await page.evaluate(({row,col,value})=>{
      const tab=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(tab);
      return !tab.linkedDatasetProjectionPending&&tab.payload.data[row][col]===value&&grid.getSourceData()[row][col]===value;
    },receipt)).toBe(true);
    if(grouped) expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.grouped)).toEqual(receipt.groupedState);
    if(grouped||automatic){
      // An inactive owner's accepted header/palette change must survive
      // another observation-only revision before that owner is mounted.
      const transition=await page.evaluate(({grouped,target})=>{
        const owner=Main.session.getActiveTab(),peer=Main.session.workspaceState.tabs.find(tab=>tab.id===target.id);
        const grid=Shared.hot.getOwnedTable(owner),store=Main.session.linkedDatasetStore;
        const before=store.get(owner.datasetId);
        const previous=peer.payload;
        grid.setDataAtCell(grouped?0:12001,0,grouped?'Renamed A':'Group 0','edit');
        const after=store.get(owner.datasetId);
        const config=owner.payload.config;
        const peerConfig=Main.session.readLinkedOwnerProjection(peer,after).payload.config;
        return {requiresProjection:Components[owner.type].requiresTablePayloadDataProjection(previous,{tab:peer,before,after}),
          revision:after.revision,grouped:config.grouped,palette:config.colorScheme,legend:config.showLegend,
          peer:{grouped:peerConfig.grouped,palette:peerConfig.colorScheme,legend:peerConfig.showLegend}};
      },{grouped,target});
      expect(transition.requiresProjection).toBe(true);
      if(grouped){
        expect(transition.grouped.groups).toEqual(['Renamed A','B']);
        expect(transition.peer.grouped.groups).toEqual(['Renamed A','B']);
      }else{
        expect(transition).toMatchObject({palette:'grayscale',legend:false,peer:{palette:'grayscale',legend:densityPeer}});
      }
      await ready(source);
      const second=await page.evaluate(({row,col,value})=>{
        const owner=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(owner);
        grid.setDataAtCell(row,col,value+1,'edit');
        return Main.session.linkedDatasetStore.get(owner.datasetId).revision;
      },receipt);
      expect(second).toBe(transition.revision+1);
      await ready(source);
      const pending=await page.evaluate(({target,row,col})=>{
        const peer=Main.session.workspaceState.tabs.find(tab=>tab.id===target.id);
        const record=Main.session.linkedDatasetStore.get(peer.datasetId);
        const recovery=Main.session.captureRecoveryTabState(peer);
        const endpoint=Main.session.readLinkedOwnerProjection(peer,record).payload;
        const pick=config=>({grouped:config.grouped,palette:config.colorScheme,legend:config.showLegend});
        return {metadata:pick(endpoint.config),recovery:pick(recovery.payload.config),data:endpoint.data[row][col]};
      },{target,...receipt});
      expect(pending).toEqual({metadata:transition.peer,recovery:transition.peer,data:receipt.value+1});
      const readEndpoint=()=>page.evaluate(({row,col})=>{
        const tab=Main.session.getActiveTab(),config=tab.payload.config;
        return {grouped:config.grouped,palette:config.colorScheme,legend:config.showLegend,
          data:tab.payload.data[row][col],grid:Shared.hot.getOwnedTable(tab).getSourceData()[row][col]};
      },receipt);
      const expected=await readEndpoint();
      expect(expected).toMatchObject({data:receipt.value+1,grid:receipt.value+1});
      if(grouped) expect(expected.grouped.groups).toEqual(['Renamed A','B']);
      else expect(expected).toMatchObject({palette:'grayscale',legend:false});
      await clickWorkspaceTab(page, target.id);
      await ready(target);
      const peerExpected={...transition.peer,data:receipt.value+1,grid:receipt.value+1};
      expect(await readEndpoint()).toEqual(peerExpected);
      if(densityPeer){
        await expect(page.locator('#scatterPage:not([hidden]) svg text').filter({hasText:/^High density$/})).toBeVisible();
        await expect(page.locator('#scatterPage:not([hidden]) svg text').filter({hasText:/^Low density$/})).toBeVisible();
      }
      const archive=await buildWorkspaceArchive(page,{scope:'workspace'});
      await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('dense-linked.graph'),componentType:type});
      await waitForOwnerReady(page,{type,requireIdle:true,requirePublished:true});
      expect(await readEndpoint()).toEqual(peerExpected);
      if(densityPeer){
        await expect(page.locator('#scatterPage:not([hidden]) svg text').filter({hasText:/^High density$/})).toBeVisible();
        await expect(page.locator('#scatterPage:not([hidden]) svg text').filter({hasText:/^Low density$/})).toBeVisible();
      }
    }
  });
}

test('linked group colors are distinct, preserve selection and restore from archive', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const tabButton = id => page.locator('.workspace-tab[data-tab-id="' + id + '"]');
  await openComponentFromWelcome(page, getComponentByType('box'), { first: true, loadExample: true });
  const a = await active(page);
  const a2 = await link(page, a.id, 'box');
  await openComponentFromWelcome(page, getComponentByType('line'), { loadExample: true });
  const b = await active(page);
  const b2 = await link(page, b.id, 'line');
  await page.mouse.move(10, 10);
  const groupColors = async () => page.locator('#workspaceTabsList .workspace-tab')
    .evaluateAll(tabs => tabs.map(tab => ({
      title: tab.querySelector('.workspace-tab__label').textContent,
      color: tab.dataset.linkGroupColor || null,
      background: getComputedStyle(tab).backgroundColor,
      stripe: getComputedStyle(tab).backgroundImage,
      selected: tab.getAttribute('aria-selected')
    })));

  const groups = page.locator('#workspaceTabsList .is-data-linked');
  await expect(groups).toHaveCount(2);
  await expect(tabButton(a2.id)).toHaveAttribute('data-link-group-color', 'sage');
  await expect(tabButton(a2.id)).toHaveCSS('background-color', 'rgb(222, 238, 230)');
  await expect(tabButton(b2.id)).toHaveAttribute('data-link-group-color', 'blue');
  await expect(tabButton(b2.id)).toHaveAttribute('aria-selected', 'true');
  await expect(tabButton(a2.id)).toHaveCSS('border-right-color', 'rgb(81, 153, 125)');
  await expect(tabButton(a2.id)).toHaveCSS('border-right-width', '2px');
  const activeColors = await tabButton(b2.id).evaluate(button => ({
    background: getComputedStyle(button).backgroundColor,
    group: getComputedStyle(button).getPropertyValue('--linked-tab-accent').trim(),
    selection: getComputedStyle(button.querySelector('.workspace-tab__label'), '::after').backgroundColor
  }));
  expect(activeColors.background).not.toBe('rgb(255, 255, 255)');
  expect(activeColors.background).not.toBe('rgb(224, 234, 247)');
  expect(activeColors.group).toBe('#658dbe');
  expect(activeColors.selection).toBe('rgb(11, 110, 105)');

  await tabButton(a2.id).hover();
  await expect.poll(() => tabButton(a2.id).evaluate(button => getComputedStyle(button).backgroundColor))
    .not.toBe('rgb(222, 238, 230)');
  await expect(tabButton(a2.id)).toHaveCSS('background-image', 'linear-gradient(to top, rgb(81, 153, 125) 3px, rgba(0, 0, 0, 0) 3px)');
  await page.mouse.move(10, 10);
  await expect(tabButton(a2.id)).toHaveCSS('background-color', 'rgb(222, 238, 230)');
  const menu = page.locator('#workspaceLinkedMenu');
  const members = menu.getByRole('menuitemradio');
  await tabButton(b2.id).click();
  await expect(members).toHaveCount(2);
  await expect(members.first()).toContainText(b2.title);
  await expect(members.last()).toContainText(b.title);
  await members.last().hover();
  await expect(page.locator('.linked-menu__side img')).toBeVisible();
  await page.screenshot({path: testInfo.outputPath('linked-list.png')});
  await members.last().click();
  await waitForOwnerReady(page, { type: 'line', expectedTabId: b.id });
  await expect(menu).toBeHidden();
  await tabButton(a2.id).hover();
  await expect(menu.locator('img')).toHaveCount(2);
  await page.screenshot({path: testInfo.outputPath('linked-cards.png')});
  const desktop = page.viewportSize();
  await page.setViewportSize({width: 480, height: 320});
  await expect(menu).toBeHidden();
  await tabButton(a2.id).hover();
  await expect(menu).toBeVisible();
  expect(await menu.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await members.last().scrollIntoViewIfNeeded();
  await page.screenshot({path: testInfo.outputPath('linked-scroll.png')});
  await members.first().locator('img').click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: a2.id });
  await tabButton(b.id).click();
  await members.last().hover();
  const side = page.locator('.linked-menu__side');
  await expect(side).toBeVisible();
  const bounds = await side.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual((await menu.boundingBox()).x);
  await page.screenshot({path: testInfo.outputPath('linked-narrow.png')});
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(tabButton(a2.id)).toHaveAttribute('aria-selected', 'true');
  await page.setViewportSize(desktop);
  await tabButton(b.id).press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: b2.id });
  await page.mouse.move(10, 10);
  // A real keyboard reorder moves the whole linked block, not its active owner.
  await tabButton(b2.id).press('Control+Shift+ArrowLeft');
  await expect(tabButton(b2.id)).toHaveAttribute('data-link-group-color', 'sage');
  await expect(tabButton(a2.id)).toHaveAttribute('data-link-group-color', 'blue');
  await expect(tabButton(b2.id)).toHaveAttribute('aria-selected', 'true');
  await tabButton(b2.id).press('Control+Shift+ArrowRight');
  await expect(tabButton(a2.id)).toHaveAttribute('data-link-group-color', 'sage');
  await expect(tabButton(b2.id)).toHaveAttribute('data-link-group-color', 'blue');
  await expect(tabButton(b2.id)).toHaveAttribute('aria-selected', 'true');
  await expect(tabButton(a2.id)).toHaveCSS('background-color', 'rgb(222, 238, 230)');
  const before = await groupColors();
  const appearance = page.locator('#linePage:not([hidden]) [data-color-appearance-select="1"]');
  await appearance.selectOption('dark');
  await expect(appearance).toHaveValue('dark');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: b2.id, requireIdle: true });
  await expect.poll(groupColors).toEqual(before);
  await page.locator('#workspaceTabsList').screenshot({ path: testInfo.outputPath('linked-group-colors.png') });
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', useWorker: false });
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('colored-groups.graph'), componentType: 'line' });
  await waitForDocumentOpenComplete(page);
  // Runtime tab IDs are allocated afresh on archive load. The visible order,
  // membership and selection must be identical, not the ephemeral IDs.
  const [restoredA, restoredA2, restoredB, restoredB2] =
    await page.evaluate(() => Main.session.workspaceState.tabs.filter(tab => tab.linkGroupId).map(tab => tab.id));
  await waitForOwnerReady(page, { type: 'line', expectedTabId: restoredB2, requireIdle: true });
  await expect.poll(groupColors).toEqual(before);
  await expect(tabButton(restoredB2)).toHaveAttribute('aria-selected', 'true');

  await clickWorkspaceTab(page, restoredA, { button: 'right' });
  await page.locator('#tabContextRename').click();
  const rename = page.getByRole('textbox', { name: 'Rename workspace tab' });
  await expect(rename).toHaveValue(a.title);
  await rename.fill('Renamed original');
  await rename.press('Enter');
  await expect(tabButton(restoredB2)).toHaveAttribute('aria-selected', 'true');
  await tabButton(restoredA2).click();
  await expect(members.last()).toContainText('Renamed original');
  await page.keyboard.press('Escape');
  await tabButton(restoredA2).click({ button: 'right' });
  await page.locator('#tabContextUnlink').click();
  await expect(tabButton(restoredA)).not.toHaveAttribute('data-link-group-color', /.+/);
  await expect(tabButton(restoredA2)).not.toHaveAttribute('data-link-group-color', /.+/);
  await expect(tabButton(restoredB)).toHaveCount(0);
  await expect(tabButton(restoredB2)).toHaveAttribute('data-link-group-color', 'sage');
});

for (const type of ['box', 'heatmap', 'pca', 'scatter', 'line']) {
  test(`${type}: linked tabs use ordinary numbered names`, async ({ page }) => {
    test.setTimeout(90_000);
    await openComponentFromWelcome(page, getComponentByType(type), { first: true, loadExample: true });
    const source = await active(page);
    const second = await link(page, source.id, type);
    expect(second.title).toBe(`${source.title} #2`);
    const third = await link(page, second.id, type);
    expect(third.title).toBe(`${source.title} #3`);
    await expect(page.locator(`.workspace-tab[data-tab-id="${third.id}"] .workspace-tab__label`)).toHaveText(`🔗 ${third.title}`);
    const edit = await page.evaluate(() => {
      const tab = window.Main.session.getActiveTab();
      const grid = Shared.hot.__tabTablePools[tab.type].byTab[tab.id].instance;
      const matrix = grid.getSourceData();
      for (let row = 1; row < matrix.length; row++) {
        const col = matrix[row].findIndex(value => value !== '' && value != null && Number.isFinite(Number(value)));
        if (col < 0) continue;
        const previous = matrix[row][col], value = Number(previous) + 5;
        grid.setDataAtCell(row, col, value, 'edit');
        const history = Shared.undoManager.getTabHistoryInfo({ tabId: tab.id });
        grid.undo();
        const undone = window.Main.session.linkedDatasetStore.get(tab.datasetId).cells[row][col];
        grid.redo();
        return { row, col, previous, undone, value, history };
      }
      throw new Error('Example requires a numeric observation');
    });
    expect(edit.undone, JSON.stringify(edit.history)).toBe(edit.previous);
    expect(edit.history.labels.filter(label => /heatmapCluster/.test(label))).toEqual([]);
    await clickWorkspaceTab(page, source.id);
    await waitForOwnerReady(page, { type, expectedTabId: source.id });
    expect(await page.evaluate(({ row, col }) => {
      const tab = window.Main.session.getActiveTab();
      return Shared.hot.__tabTablePools[tab.type].byTab[tab.id].instance.getSourceData()[row][col];
    }, edit)).toBe(edit.value);
  });
}

test('Box to Heatmap links propagate raw edits and retain destination names', async ({ page }) => {
  test.setTimeout(90_000);
  await openComponentFromWelcome(page, getComponentByType('box'), { first: true, loadExample: true });
  const source = await active(page);
  const target = await link(page, source.id, 'heatmap');
  expect(target.title).toBe('Heatmap & Clustering');
  await clickWorkspaceTab(page, source.id);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: source.id });
  await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    Shared.hot.__tabTablePools.box.byTab[tab.id].instance.setDataAtCell(1, 1, 77, 'edit');
  });
  await clickWorkspaceTab(page, target.id);
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: target.id });
  expect(await page.evaluate(() => window.Main.session.getActiveTab().payload.data[1][1])).toBe(77);
});

test('ordinary grouped dimension growth preserves independent peer masks and result history', async ({page},testInfo)=>{
  test.setTimeout(150000);
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const source=await active(page);
  const ready=tab=>waitForOwnerReady(page,{type:tab.type,expectedTabId:tab.id,requireIdle:true,requirePublished:true});
  const activate=async tab=>{
    await clickWorkspaceTab(page, tab.id);
    await ready(tab);
  };
  await selectReplicateMode(page,'box','grouped');
  await activateToolbarSection(page,'box','Data');
  const dimension=page.locator('#boxGroupedReplicates');
  await dimension.fill('3');
  await dimension.press('Tab');
  const matrix=[['A','','','B','',''],['Early','Middle','Late','Early','Middle','Late'],
    [1,11,21,31,41,51],[3,13,23,33,43,53],[9,19,29,39,49,59]];
  await page.evaluate(data=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(data,
    {source:'grouped-dimension-fixture',recordUndo:true}),matrix);
  await ready(source);
  const peer=await link(page,source.id,'box');
  const maskA={rows:[],cols:[0],cells:[[2,1]]};
  const maskB={rows:[3],cols:[],cells:[[4,5]]};
  const setMask=async mask=>page.evaluate(value=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
    .applyExclusions(value,{silent:false}),mask);
  await setMask(maskB);
  const reduction=async()=>{
    await activateToolbarSection(page,'box','Data');
    await expect(page.locator('[data-grouped-reduction]:visible')).toBeEnabled();
    await page.locator('[data-grouped-reduction]:visible').click();
    await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
    const result=await active(page);
    await ready(result);
    return result;
  };
  const resultB=await reduction();
  await activate(source);
  await setMask(maskA);
  await reduction();
  await activate(source);
  await activateToolbarSection(page,'box','Data');
  const keys=await page.evaluate(({source,peer})=>[source,peer].map(owner=>Main.session.workspaceState.tabs
    .find(tab=>tab.id===owner.id).dataBindings[0].groupedReductionOwnerKey),{source,peer});
  expect(new Set(keys).size).toBe(2);
  expect(keys.every(key=>typeof key==='string' && key.length>0)).toBe(true);
  const read=()=>page.evaluate(([sourceKey,peerKey])=>{
    const session=Main.session,tabs=session.workspaceState.tabs;
    const find=(type,key)=>{
      const matches=tabs.filter(tab=>tab.type===type && (type==='box'
        ? tab.dataBindings?.[0]?.groupedReductionOwnerKey : tab.dataBindings?.[0]?.computed?.sourceOwnerKey)===key);
      if(matches.length!==1) throw new Error('Expected exactly one owner for each physical reduction key');
      return matches[0];
    };
    const a=find('box',sourceKey),b=find('box',peerKey),record=session.linkedDatasetStore.get(a.datasetId);
    const snapshot=tab=>{const endpoint=session.readLinkedOwnerProjection(tab,record).payload;
      return {data:endpoint.data,mask:endpoint.exclusions,grouped:endpoint.config.grouped,
        colors:endpoint.config.colors};};
    return {revision:record.revision,rows:record.rowIds,columns:record.columnIds,
      source:snapshot(a),peer:snapshot(b),resultA:snapshot(find('heatmap',sourceKey)),resultB:snapshot(find('heatmap',peerKey))};
  },keys);
  const before=await read();
  expect(before.source.mask).toEqual(maskA);
  expect(before.peer.mask).toEqual(maskB);
  expect(before.resultA.data).toEqual([['','A','B'],['Early',null,33],['Middle',16,43],['Late',23,53]]);
  expect(before.resultB.data).toEqual([['','A','B'],['Early',5,35],['Middle',15,45],['Late',25,51]]);
  await dimension.fill('4');
  await dimension.press('Tab');
  await ready(source);
  const after=await read();
  expect(after.revision).toBe(before.revision+1);
  expect(after.rows).toEqual(before.rows);
  expect(after.columns.slice(0,before.columns.length)).toEqual(before.columns);
  expect(after.columns.length).toBe(8);
  expect(new Set(after.columns).size).toBe(8);
  expect(after.source.data.slice(2)).toEqual(before.source.data.slice(2));
  expect(after.peer.data).toEqual(after.source.data);
  expect(after.source.mask).toEqual(maskA);
  expect(after.peer.mask).toEqual(maskB);
  expect(after.source.grouped).toEqual(after.peer.grouped);
  expect(after.source.grouped.replicatesPerGroup).toBe(4);
  expect(after.resultA.data).toEqual([['','Group 1','Group 2'],['Week 1',null,43],['Week 2',16,53],['Week 3',23,null],['Week 4',33,null]]);
  expect(after.resultB.data).toEqual([['','Group 1','Group 2'],['Week 1',5,45],['Week 2',15,51],['Week 3',25,null],['Week 4',35,null]]);
  await activate(peer);
  await activateToolbarSection(page,'box','Data');
  await expect(dimension).toHaveValue('4');
  await activate(resultB);
  const endpoint=({revision,...state})=>state;
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect(endpoint(await read())).toEqual(endpoint(before));
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect(endpoint(await read())).toEqual(endpoint(after));
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('grouped-dimension-growth.graph'),componentType:'heatmap'});
  const reopened=await active(page);
  await ready(reopened);
  expect(await page.evaluate(()=>Main.session.getActiveTab().dataBindings[0].computed.sourceOwnerKey)).toBe(keys[1]);
  expect(await read()).toEqual({...after,revision:after.revision+2});
});

test('ordinary grouped median Heatmap preserves source-owner exclusions, result axes and archive', async ({page},testInfo)=>{
  test.setTimeout(150_000);
  const dialogs=[];
  page.on('dialog',async dialog=>{
    if(dialog.type()==='beforeunload') return dialog.accept();
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const source=await active(page);
  await selectReplicateMode(page,'box','grouped');
  await activateToolbarSection(page,'box','Data');
  await page.locator('#boxGroupedReplicates').fill('2');
  await page.locator('#boxGroupedReplicates').press('Enter');
  const matrix=[['A','','B',''],['Early','Late','Early','Late'],
    [1,10,9,100],[3,20,7,''],[100,30,5,300],[5,'',3,500]];
  await page.evaluate(async data=>{
    const owner=Main.session.getActiveTab(),table=Shared.hot.getOwnedTable(owner);
    table.loadData(data,{source:'grouped-reduction-fixture',recordUndo:true});
    await Components.box.draw({force:true,reason:'grouped-reduction-fixture'});
  },matrix);
  await waitForOwnerReady(page,{type:'box',expectedTabId:source.id,requireIdle:true});
  expect(await page.evaluate(()=>Main.session.getActiveTab().payload.data.slice(0,6).map(row=>row.slice(0,4)))).toEqual(matrix);
  const mask={rows:[3],cols:[1],cells:[[4,0],[5,3]]};
  await page.evaluate(mask=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).applyExclusions(mask,{silent:false}),mask);
  await activateToolbarSection(page,'box','Data');
  const create=page.locator('[data-grouped-reduction]:visible');
  await expect(create).toBeEnabled();
  await create.click();
  await expect.poll(async()=>dialogs.length?dialogs[0]:(await active(page)).type,{timeout:15000}).toBe('heatmap');
  const target=await active(page);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:target.id,requireIdle:true});
  const snapshot=()=>page.evaluate(({source,target})=>{
    const session=Main.session,find=id=>session.workspaceState.tabs.find(tab=>tab.id===id);
    const a=find(source.id),b=find(target.id),record=session.linkedDatasetStore.get(a.datasetId);
    return {source:a.payload.data,sourceMask:a.payload.exclusions,result:b.payload.data,
      targetMask:b.payload.exclusions,proof:b.dataBindings[0].computed,revision:record.revision};
  },{source,target});
  const initial=await snapshot();
  expect(initial.result).toEqual([['','A','B'],['Early',3,5],['Late',null,200]]);
  expect(initial.sourceMask).toEqual(mask);
  expect(initial.targetMask).toEqual({rows:[],cols:[],cells:[]});
  expect(initial.proof.sourceRevision).toBe(initial.revision);
  const resultMask={rows:[],cols:[],cells:[[1,2]]};
  await page.evaluate(mask=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).applyExclusions(mask,{silent:false}),resultMask);
  expect((await snapshot()).targetMask).toEqual(resultMask);
  expect((await snapshot()).sourceMask).toEqual(mask);
  await clickWorkspaceTab(page, source.id);
  await waitForOwnerReady(page,{type:'box',expectedTabId:source.id,requireIdle:true});
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(2,0,9,'edit'));
  expect((await snapshot()).result).toEqual([['','A','B'],['Early',7,5],['Late',null,200]]);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect((await snapshot()).result).toEqual(initial.result);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect((await snapshot()).result).toEqual([['','A','B'],['Early',7,5],['Late',null,200]]);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).applyExclusions({rows:[],cols:[],cells:[]},{silent:false}));
  const updated=await snapshot();
  expect(updated.result).toEqual([['','A','B'],['Early',7,6],['Late',20,300]]);
  expect(updated.targetMask).toEqual(resultMask);
  // Use the ordinary menu gesture, not a direct exclusion setter, so this
  // proves canonical history, dependency admission and owner-local masks.
  const bodyRow=await page.evaluate(()=>2-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
  await page.evaluate(row=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).gridApi.ensureIndexVisible(row),bodyRow);
  const cell=page.locator('#boxPage:not([hidden]) .ag-center-cols-container .ag-row[row-index="'+bodyRow+'"] .ag-cell[col-id="c0"]');
  await expect(cell).toHaveText('9');
  const exclude=async()=>{
    await cell.click();await cell.click({button:'right'});
    await page.getByText('Exclude selection from analysis',{exact:true}).filter({visible:true}).click();
  };
  await page.evaluate(()=>{
    const session=Main.session,commit=session.commitTabPayload;
    session.commitTabPayload=function(owner,payload,meta){
      if(meta?.reason?.startsWith('table-exclusions-')) return false;
      return commit.call(this,owner,payload,meta);
    };
    window.restoreGroupedExclusionAdmission=()=>{session.commitTabPayload=commit;};
  });
  try{
    await exclude();
    expect(await snapshot()).toEqual(updated);
    await expect(cell).not.toHaveClass(/hot-cell-excluded-cell/);
  }finally{await page.evaluate(()=>window.restoreGroupedExclusionAdmission());}
  await exclude();
  const excluded=await snapshot();
  expect(excluded.sourceMask).toEqual({rows:[],cols:[],cells:[[2,0]]});
  expect(excluded.result).toEqual([['','A','B'],['Early',5,6],['Late',20,300]]);
  expect(excluded.targetMask).toEqual(resultMask);
  expect(excluded.revision).toBe(updated.revision);
  await expect(cell).toHaveClass(/hot-cell-excluded-cell/);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect(await snapshot()).toEqual(updated);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect(await snapshot()).toEqual(excluded);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect(await snapshot()).toEqual(updated);
  // Insert a complete source group before both original groups. The result
  // is independently shaped and its excluded B cell follows B, not column 2.
  expect(await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab())
    .alter('insert_col_left',0,2,'column-header-menu'))).toBe(true);
  const inserted=await snapshot();
  expect(inserted.result).toEqual([['','Group 1','A','B'],['Early',null,7,6],['Late',null,20,300]]);
  expect(inserted.targetMask).toEqual({rows:[],cols:[],cells:[[1,3]]});
  expect(inserted.proof.resultAxes.columns.slice(1)).toEqual(updated.proof.resultAxes.columns);
  await clickWorkspaceTab(page, target.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:target.id,requireIdle:true});
  const readGrid=()=>page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSourceData()
    .slice(0,3).map(row=>row.slice(0,Main.session.getActiveTab().payload.data[0].length)));
  expect(await readGrid()).toEqual(inserted.result);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect((await snapshot()).result).toEqual(updated.result);
  expect((await snapshot()).targetMask).toEqual(resultMask);
  expect(await readGrid()).toEqual(updated.result);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect((await snapshot()).result).toEqual(inserted.result);
  expect((await snapshot()).targetMask).toEqual(inserted.targetMask);
  expect(await readGrid()).toEqual(inserted.result);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  const final=await snapshot();
  expect(final.result).toEqual(updated.result);
  expect(final.targetMask).toEqual(updated.targetMask);
  // Changing role dimensions is a source transaction, even if the physical
  // column axis is unchanged. Ambiguous split/merged result roles retire.
  await clickWorkspaceTab(page, source.id);
  await waitForOwnerReady(page,{type:'box',expectedTabId:source.id,requireIdle:true});
  await activateToolbarSection(page,'box','Data');
  const dimension=page.locator('#boxGroupedReplicates');
  const changeDimension=async()=>{
    await dimension.fill('1');
    await dimension.press('Tab');
  };
  await page.evaluate(()=>{
    const api=Shared.linkedDatasets,original=api.planGroupedResultRoleChange;
    api.planGroupedResultRoleChange=()=>null;
    window.restoreGroupedRoleAdmission=()=>{api.planGroupedResultRoleChange=original;};
  });
  try{
    await changeDimension();
    await expect(dimension).toHaveValue('2');
    expect(await snapshot()).toEqual(final);
  }finally{await page.evaluate(()=>window.restoreGroupedRoleAdmission());}
  await changeDimension();
  await waitForOwnerReady(page,{type:'box',expectedTabId:source.id,requireIdle:true,requirePublished:true});
  const repartitioned=await snapshot();
  expect(repartitioned.revision).toBe(final.revision+1);
  expect(repartitioned.source.slice(2)).toEqual(final.source.slice(2));
  expect(repartitioned.sourceMask).toEqual(final.sourceMask);
  expect(repartitioned.proof.sourceColumnIds).toEqual(final.proof.sourceColumnIds);
  expect(repartitioned.result).toEqual([['','Group 1','Group 2','Group 3','Group 4'],['Week 1',7,20,6,300]]);
  expect(repartitioned.targetMask).toEqual({rows:[],cols:[],cells:[]});
  await expect(dimension).toHaveValue('1');
  await clickWorkspaceTab(page, target.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:target.id,requireIdle:true});
  expect(await page.evaluate(()=>Main.session.getActiveTab().payload.data)).toEqual(repartitioned.result);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  const restoredRoles=await snapshot();
  expect(restoredRoles.source).toEqual(final.source);
  expect(restoredRoles.result).toEqual(final.result);
  expect(restoredRoles.targetMask).toEqual(final.targetMask);
  expect(restoredRoles.proof.resultAxes).toEqual(final.proof.resultAxes);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect((await snapshot()).result).toEqual(repartitioned.result);
  expect((await snapshot()).targetMask).toEqual(repartitioned.targetMask);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  const archived=await snapshot();
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('grouped-median.graph'),componentType:'heatmap'});
  const restored=await page.evaluate(()=>{
    const tabs=Main.session.workspaceState.tabs.filter(tab=>!tab.isWelcome);
    const a=tabs.find(tab=>tab.type==='box'),b=tabs.find(tab=>tab.type==='heatmap');
    return {source:a.payload.data,result:b.payload.data,sourceMask:a.payload.exclusions,
      targetMask:b.payload.exclusions,proof:b.dataBindings[0].computed};
  });
  expect(restored).toEqual({source:archived.source,result:archived.result,sourceMask:archived.sourceMask,
    targetMask:archived.targetMask,proof:archived.proof});
});

test('ordinary Heatmap matrix extent survives independent owners, history and archive', async ({page},testInfo)=>{
  test.setTimeout(150000);
  await page.setViewportSize({width:1600,height:1000});
  const activeExtent=()=>page.locator('#heatmapPage:not([hidden]) #heatmapMatrixExtent');
  const geometry=()=>page.evaluate(()=>{
    const root=document.querySelector('#heatmapPage:not([hidden]) #heatmapSvg');
    const matrix=root.querySelector('[data-heatmap-cell-hit-layer="1"]');
    const cell=root.querySelector('[data-heatmap-value-cell="1"]');
    if(!matrix || !cell) return null;
    return {extent:Main.session.getActiveTab().payload.config.matrixExtentPt??null,
      width:matrix.width.baseVal.value,height:matrix.height.baseVal.value,
      cellWidth:cell.width.baseVal.value,cellHeight:cell.height.baseVal.value};
  });
  const activate=async id=>{
    await clickWorkspaceTab(page, id);
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:id,requireIdle:true,requirePublished:true});
  };
  const create=async(first,rows,cols)=>{
    await openComponentFromWelcome(page,getComponentByType('heatmap'),{first});
    const id=(await active(page)).id;
    await page.selectOption('#heatmapPage:not([hidden]) #heatmapView','values');
    await page.evaluate(async({rows,cols})=>{
      const owner=Main.session.getActiveTab();
      const data=[['',...Array.from({length:cols},(_,i)=>'C'+i)],
        ...Array.from({length:rows},(_,i)=>['R'+i,...Array.from({length:cols},(_,j)=>i+j+1)])];
      Shared.hot.getOwnedTable(owner).loadData(data,{source:'matrix-extent-fixture',recordUndo:true});
      await Components.heatmap.draw({force:true,reason:'matrix-extent-fixture'});
    },{rows,cols});
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:id,requireIdle:true,requirePublished:true});
    return id;
  };
  const check=async(extent,rows,cols,ratio=cols/rows)=>{
    const side=extent===null?60*Math.max(rows,cols):extent*4/3;
    const width=side*Math.min(1,ratio),height=side/Math.max(1,ratio);
    // SVGAnimatedLength exposes single-precision coordinates.
    await expect.poll(geometry).toEqual({extent,width:Math.fround(width),height:Math.fround(height),
      cellWidth:Math.fround(width/cols),cellHeight:Math.fround(height/rows)});
    await expect(activeExtent()).toHaveValue(extent===null?'':String(extent));
    if(extent!==null){
      await expect.poll(()=>page.locator('#heatmapPage:not([hidden]) #heatmapSvg').evaluate((svg,expected)=>{
        const cell=svg.querySelector('[data-heatmap-value-cell="1"]');
        const {width,height}=cell.getBoundingClientRect();
        return width>0&&height>0?Math.abs(width/height-expected):Infinity;
      },ratio*rows/cols)).toBeLessThan(0.001);
      const exported=await page.evaluate(()=>{
        const svg=Components.heatmap.getExportSvg();
        const projection=Shared.exportProjection.resolve(svg,{componentName:'heatmap'});
        const matrix=svg.querySelector('[data-heatmap-cell-hit-layer="1"]');
        return {scale:projection.logicalToPhysical,
          longSidePt:Math.max(Number(matrix.getAttribute('width'))*projection.logicalToPhysical.x,
            Number(matrix.getAttribute('height'))*projection.logicalToPhysical.y)*72/96};
      });
      expect(exported.scale).toEqual({x:1,y:1,uniform:true});
      expect(exported.longSidePt).toBeCloseTo(extent,8);
    }
  };
  const physicalText=()=>page.locator('#heatmapPage:not([hidden]) #heatmapSvg').evaluate(svg=>{
    const root=svg.getScreenCTM().inverse();
    return [...svg.querySelectorAll('[data-layer="row-labels"] > text,[data-layer="column-labels"] > text')].map(node=>{
      const m=root.multiply(node.getScreenCTM());
      return {text:node.textContent,size:parseFloat(getComputedStyle(node).fontSize),
        sx:Math.hypot(m.a,m.b),sy:Math.hypot(m.c,m.d)};
    });
  });
  const setExtent=async(value,mode)=>{
    await page.locator('#heatmapPage:not([hidden]) [data-heatmap-value-cell="1"]').first().click({position:{x:2,y:2}});
    if(mode) await page.locator('#heatmapPage:not([hidden]) #heatmapProportions').selectOption(mode);
    await activeExtent().fill(value);
    await activeExtent().press('Tab');
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:(await active(page)).id,requireIdle:true,requirePublished:true});
  };
  const a=await create(true,3,4);
  await check(null,3,4);
  const matrix=page.locator('#heatmapPage:not([hidden]) [data-heatmap-cell-hit-layer]');
  const initial=await matrix.boundingBox();
  const originalRatio=initial.width/initial.height;
  await setExtent('216');
  await check(216,3,4,originalRatio);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await check(null,3,4);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await check(216,3,4,originalRatio);
  const b=await create(false,5,4);
  await check(null,5,4);
  await setExtent('225','cells');
  await check(225,5,4);
  await activate(a);
  await check(216,3,4,originalRatio);
  const beforeResize=await physicalText();
  expect(beforeResize).toHaveLength(7);
  for(const label of beforeResize){
    expect(label.sx).toBeCloseTo(1,6);
    expect(label.sy).toBeCloseTo(1,6);
  }
  await page.setViewportSize({width:1100,height:850});
  await check(216,3,4,originalRatio);
  const afterResize=await physicalText();
  expect(afterResize.map(({text,size})=>({text,size}))).toEqual(beforeResize.map(({text,size})=>({text,size})));
  for(const label of afterResize){
    expect(label.sx).toBeCloseTo(1,6);
    expect(label.sy).toBeCloseTo(1,6);
  }
  await page.screenshot({path:testInfo.outputPath('matrix-extent-narrow.png')});
  await activate(b);
  await check(225,5,4);
  await setExtent('');
  await expect(activeExtent()).toHaveValue('');
  await expect.poll(async()=>{const box=await matrix.boundingBox();return box.width/box.height;}).toBeCloseTo(4/5,3);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await check(225,5,4);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('matrix-extent.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const ids=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='heatmap').map(t=>({id:t.id,extent:t.payload.config.matrixExtentPt})));
  expect(ids.map(t=>t.extent)).toEqual([216,225]);
  await activate(ids[0].id);
  await check(216,3,4,originalRatio);
  expect((await physicalText()).map(({text,size})=>({text,size}))).toEqual(beforeResize.map(({text,size})=>({text,size})));
  await activate(ids[1].id);
  await check(225,5,4);
});

test('ordinary Heatmap appearance owns label bands, matrix decorations and color-bar geometry', async ({page},testInfo)=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:1600,height:1000});
  const control=id=>page.locator(`#heatmapPage:not([hidden]) #${id}`);
  const ready=async()=>waitForOwnerReady(page,{type:'heatmap',expectedTabId:(await active(page)).id,requireIdle:true,requirePublished:true});
  const activate=async id=>{await clickWorkspaceTab(page, id);await ready();};
  const create=async(first,offset)=>{
    await openComponentFromWelcome(page,getComponentByType('heatmap'),{first});
    await control('heatmapView').selectOption('values');
    await page.evaluate(async offset=>{
      const tab=Main.session.getActiveTab();
      Shared.hot.getOwnedTable(tab).loadData([['','A','B','C'],['One',1+offset,'',3+offset],['Two',4+offset,5+offset,6+offset]],
        {source:'ordinary-appearance-fixture',recordUndo:true});
      await Components.heatmap.draw({force:true,reason:'ordinary-appearance-fixture'});
    },offset);
    await ready();
    return (await active(page)).id;
  };
  const toolbar=page.locator('#heatmapPage:not([hidden]) .workspace-toolbar');
  const matrix=page.locator('#heatmapPage:not([hidden]) [data-heatmap-value-cell="1"]').first();
  const number=async(id,value)=>{await control(id).fill(value);await control(id).press('Tab');await ready();};
  const scene=()=>page.evaluate(()=>{
    const tab=Main.session.getActiveTab(),svg=Components.heatmap.getExportSvg();
    const matrix=svg.querySelector('[data-heatmap-cell-hit-layer="1"]');
    const rect=node=>Object.fromEntries(['x','y','width','height'].map(k=>[k,Number(node.getAttribute(k))]));
    const labels=axis=>[...svg.querySelectorAll(`[data-layer="${axis}-labels"] text`)].map(node=>({text:node.textContent,x:Number(node.getAttribute('x')),y:Number(node.getAttribute('y')),anchor:node.getAttribute('text-anchor'),transform:node.getAttribute('transform')}));
    return {appearance:tab.payload.config.matrixAppearance??null,data:tab.payload.data,matrix:rect(matrix),
      rows:labels('row'),columns:labels('column'),bar:rect(svg.querySelector('[data-heatmap-color-scale-bar="1"]')),
      ticks:[...svg.querySelectorAll('[data-heatmap-color-scale-tick="1"]')].map(n=>Number(n.getAttribute('x2'))-Number(n.getAttribute('x1'))),
      tickLabels:[...svg.querySelectorAll('.heatmap-color-scale > text')].map(n=>n.textContent),
      grid:[...svg.querySelectorAll('[data-heatmap-value-cell="1"]')].map(n=>n.getAttribute('stroke')),
      missing:[...svg.querySelectorAll('[data-heatmap-missing-marker="cross"]')].map(n=>n.getAttribute('d')),
      border:svg.querySelector('[data-heatmap-matrix-border="1"]')?rect(svg.querySelector('[data-heatmap-matrix-border="1"]')):null};
  });
  const a=await create(true,0);
  await matrix.click({position:{x:2,y:2}});
  const proportions=control('heatmapProportions');
  const ratio=async()=>{
    const bounds=await control('heatmapSvg').locator('[data-heatmap-cell-hit-layer]').boundingBox();
    return bounds.width/bounds.height;
  };
  const shape=async mode=>{await proportions.selectOption(mode);await ready();};
  await expect(proportions).toHaveValue('preserve');
  const initialRatio=await ratio();
  await number('heatmapMatrixExtent','216');
  expect(await ratio()).toBeCloseTo(initialRatio,3);
  await shape('matrix');
  expect(await ratio()).toBeCloseTo(1,3);
  await shape('cells');
  expect(await ratio()).toBeCloseTo(1.5,3);
  await shape('preserve');
  expect(await ratio()).toBeCloseTo(initialRatio,3);
  await number('heatmapMatrixExtent','');
  await shape('matrix');
  expect(await ratio()).toBeCloseTo(1,3);
  await shape('cells');
  expect(await ratio()).toBeCloseTo(1.5,3);
  await number('heatmapMatrixExtent','216');
  const original=await scene();
  expect(original.appearance).toBeNull();
  await control('heatmapRowLabelSide').selectOption('left');await ready();
  await control('heatmapColumnLabelSide').selectOption('bottom');await ready();
  await control('heatmapColumnLabelRotation').selectOption('horizontal');await ready();
  await matrix.click({position:{x:8,y:8}});
  await expect(toolbar.locator('[data-heatmap-format-panel] .workspace-toolbar__panel-title'))
    .toHaveText(['Heatmap colors','Matrix']);
  await expect(toolbar.locator('#heatmapCellGrid')).toBeVisible();
  await expect(toolbar.locator('#heatmapColorBarWidth')).toHaveCount(0);
  await control('heatmapCellGrid').uncheck();await ready();
  await control('heatmapMatrixBorder').check();await ready();
  await control('heatmapMissingMarker').selectOption('cross');await ready();
  const colorBar=page.locator('#heatmapPage:not([hidden]) #heatmapSvg [data-heatmap-color-scale-bar="1"]');
  await colorBar.click();
  await expect(toolbar.locator('[data-heatmap-format-panel] .workspace-toolbar__panel-title'))
    .toHaveText(['Heatmap colors','Color bar']);
  await control('heatmapColorBarTickCount').selectOption('3');await ready();
  await number('heatmapColorBarWidth','24');
  await number('heatmapColorBarGap','16');
  await number('heatmapColorBarTickLength','6');
  const edited=await scene();
  expect(edited.appearance).toEqual({rowLabels:'left',columnLabels:'bottom',columnRotation:'horizontal',cellGrid:false,matrixBorder:true,missingMarker:'cross',colorBarWidthPx:24,colorBarGapPx:16,colorBarTickPx:6,colorBarTickCount:3});
  expect(edited.data).toEqual(original.data);
  expect(edited.matrix.width).toBe(288);
  expect(edited.matrix.height).toBe(192);
  expect(edited.rows.every(label=>label.x<edited.matrix.x&&label.anchor==='end')).toBe(true);
  expect(edited.columns.every(label=>label.y>edited.matrix.y+edited.matrix.height&&label.anchor==='middle')).toBe(true);
  expect(edited.columns.every(label=>!label.transform?.includes('rotate('))).toBe(true);
  expect(edited.grid.every(stroke=>stroke===null)).toBe(true);
  expect(edited.missing).toHaveLength(1);
  expect(edited.border).toEqual(edited.matrix);
  expect(edited.bar.width).toBe(24);
  expect(edited.ticks.every(length=>length===6)).toBe(true);
  expect(edited.tickLabels).toHaveLength(3);
  await expect(control('heatmapColorBarTickCount')).toHaveValue('3');
  const heightMode=toolbar.getByLabel('Legend height', {exact:true});
  await heightMode.selectOption('fixed');await ready();
  expect(await page.evaluate(()=>Main.session.getActiveTab().payload.config.legendHeightMode)).toBe('fixed');
  await heightMode.selectOption('match-heatmap');await ready();
  await page.screenshot({path:testInfo.outputPath('appearance-desktop.png')});
  const b=await create(false,10);
  expect((await scene()).appearance).toBeNull();
  await expect(control('heatmapColorBarTickCount')).toHaveValue('');
  expect(await page.evaluate(id=>Shared.undoManager.undo({tabId:id}),a)).toBe(true);
  expect((await scene()).appearance).toBeNull();
  expect(await page.evaluate(id=>Shared.undoManager.redo({tabId:id}),a)).toBe(true);
  await activate(a);
  await expect(control('heatmapColorBarTickCount')).toHaveValue('3');
  expect(await scene()).toEqual(edited);
  for(const [label, fieldId] of [['Matrix','heatmapMissingMarker'],['Color bar','heatmapColorBarWidth']]){
    await page.setViewportSize({width:1600,height:1000});
    if(label==='Matrix') await matrix.click({position:{x:8,y:8}});
    else await colorBar.click();
    await page.setViewportSize({width:320,height:630});
    const trigger=toolbar.getByRole('button',{name:label,exact:true});
    await trigger.focus();await trigger.press('Enter');
    const tray=toolbar.locator(`.ribbon-tray[aria-label="${label}"]:visible`);
    await expect(tray.locator(`#${fieldId}`)).toBeVisible();
    expect(await tray.evaluate(node=>{
      const box=node.getBoundingClientRect();
      return box.left>=0 && box.right<=innerWidth && node.scrollWidth<=node.clientWidth;
    })).toBe(true);
    await page.screenshot({path:testInfo.outputPath(`appearance-${label.toLowerCase().replace(' ','-')}-320.png`)});
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  expect(await scene()).toEqual(edited);
  await page.setViewportSize({width:1600,height:1000});await ready();
  await activateToolbarSection(page,'heatmap','General');
  await page.getByRole('button',{name:'Match styles across open graphs'}).click();
  const prompt=page.locator('#styleSyncPrompt');
  await page.locator('#styleSyncSource').selectOption(a);
  await page.locator(`#styleSyncTargets input[value="${b}"]`).check();
  for(const group of await prompt.locator('[data-style-group]:enabled').all()) await group.setChecked((await group.getAttribute('data-style-group'))==='appearance');
  await prompt.locator('[data-style-sync-apply]').click();await expect(prompt).toBeHidden();
  await activate(b);
  const matched=await scene();
  expect(matched.appearance).toEqual(edited.appearance);
  await expect(control('heatmapColorBarTickCount')).toHaveValue('3');
  expect(matched.data).not.toEqual(edited.data);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('matrix-appearance.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const ids=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='heatmap').map(t=>t.id));
  await activate(ids[0]);await expect(control('heatmapColorBarTickCount')).toHaveValue('3');expect(await scene()).toEqual(edited);
  await activate(ids[1]);await expect(control('heatmapColorBarTickCount')).toHaveValue('3');expect(await scene()).toEqual(matched);
});

test('grouped Heatmap occurrence typography survives physical insertion, retirement and owner history',async({page},testInfo)=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:1600,height:1000});
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const source=await active(page);
  const ready=tab=>waitForOwnerReady(page,{type:tab.type,expectedTabId:tab.id,requireIdle:true,requirePublished:true});
  const activate=async tab=>{await clickWorkspaceTab(page, tab.id);await ready(tab);};
  await selectReplicateMode(page,'box','grouped');
  await activateToolbarSection(page,'box','Data');
  await page.locator('#boxGroupedReplicates').fill('2');
  await page.locator('#boxGroupedReplicates').press('Tab');
  await page.evaluate(data=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(data,
    {source:'grouped-role-font-fixture',recordUndo:true}),[['A','','B',''],['Early','Late','Early','Late'],[1,2,3,4],[5,6,7,8]]);
  await ready(source);
  const create=async method=>{
    await activate(source);await activateToolbarSection(page,'box','Data');
    await page.locator('[data-grouped-reduction-field="method"]:visible').selectOption(method);
    await page.locator('[data-grouped-reduction]:visible').click();
    await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
    const tab=await active(page);await ready(tab);
    return tab;
  };
  const a=await create('median'),b=await create('mean');
  const read=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({
    method:t.dataBindings[0].computed.method,data:t.payload.data,roles:Shared.linkedDatasets.groupedRoleIdentity(t.payload.config,t.dataBindings[0].computed.resultAxes),
    fonts:t.payload.config.fontStyles||{},runtime:Shared.fontControls.exportScopeStyles('heatmap',{tabId:t.id,allowLegacyFallback:false})||{}
  })));
  const styleRole=async(tab,role,index,size)=>{
    await activate(tab);
    const key=await page.evaluate(({role,index})=>{
      const owner=Main.session.getActiveTab();
      return Shared.linkedDatasets.groupedRoleIdentity(owner.payload.config,owner.dataBindings[0].computed.resultAxes)[role][index];
    },{role,index});
    const label=page.locator(`#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="${role==='rows'?'rowLabel':'columnLabel'}"]`).filter({visible:true});
    const node=await label.evaluateAll((nodes,key)=>nodes.findIndex(n=>n.dataset.fontKey===key),key);
    expect(node).toBeGreaterThanOrEqual(0);
    await label.nth(node).dispatchEvent('click');
    const panel=page.locator('.font-controls-panel[data-open="1"]');
    await expect(panel).toBeVisible();
    await panel.locator('.font-controls-panel__field--scope select').selectOption('selection');
    const input=panel.locator('input[aria-label="Font size"]');
    await input.fill(String(size));await input.press('Tab');
    await ready(tab);
    await expect.poll(async()=> (await read()).find(x=>x.method===(tab.id===a.id?'median':'mean')).fonts[key]?.fontSize).toBe(`${size}pt`);
    return key;
  };
  const aKey=await styleRole(a,'columns',1,22);
  const bKey=await styleRole(b,'rows',0,17);
  const initial=await read();
  expect(initial[0].fonts[aKey].fontSize).toBe('22pt');
  expect(initial[1].fonts[bKey].fontSize).toBe('17pt');
  expect(initial[1].fonts[aKey]).toBeUndefined();
  expect(initial.every(x=>JSON.stringify(x.fonts)===JSON.stringify(x.runtime))).toBe(true);
  await activate(source);
  const alter=(action,index)=>page.evaluate(({action,index})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).alter(action,index,2,'column-header-menu'),{action,index});
  expect(await alter('insert_col_left',0)).toBe(true);await ready(source);
  const inserted=await read();
  expect(inserted[0].roles.columns.slice(1)).toEqual(initial[0].roles.columns);
  expect(inserted[0].roles.rows).toEqual(initial[0].roles.rows);
  expect(inserted[0].fonts).toEqual(initial[0].fonts);
  expect(inserted[1].fonts).toEqual(initial[1].fonts);
  await activate(a);
  const exportRoles=()=>page.evaluate(()=>[...Components.heatmap.getExportSvg().querySelectorAll('[data-layer="column-labels"] text')].map(n=>({key:n.dataset.fontKey,text:n.textContent})));
  expect((await exportRoles()).some(x=>x.key===aKey&&x.text==='B')).toBe(true);
  await activate(source);
  expect(await alter('remove_col',4)).toBe(true);await ready(source);
  const removed=await read();
  expect(removed[0].roles.columns).not.toContain(aKey);
  expect(removed[0].fonts[aKey]).toBeUndefined();
  expect(removed[0].runtime[aKey]).toBeUndefined();
  expect(removed[1].fonts[bKey]).toEqual(initial[1].fonts[bKey]);
  await activate(a);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready(a);
  expect(await read()).toEqual(inserted);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);await ready(a);
  expect(await read()).toEqual(removed);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);await ready(a);
  await activateToolbarSection(page,'heatmap','General');
  await page.getByRole('button',{name:'Match styles across open graphs'}).click();
  const prompt=page.locator('#styleSyncPrompt');
  await page.locator('#styleSyncSource').selectOption(a.id);
  await page.locator(`#styleSyncTargets input[value="${b.id}"]`).check();
  for(const group of await prompt.locator('[data-style-group]:enabled').all()) await group.setChecked((await group.getAttribute('data-style-group'))==='fonts');
  // Only selection-specific fonts differ at this point. A font-only Match
  // Styles operation must be a no-op, not an accepted cross-owner edit.
  const beforeMatch=await read();
  await prompt.locator('[data-style-sync-apply]').click();
  await expect(prompt.locator('#styleSyncStatus')).toContainText('No tabs were updated.');
  expect(await read()).toEqual(beforeMatch);
  await prompt.locator('[data-style-sync-cancel]').click();
  await expect(prompt).toBeHidden();
  // Also exercise a genuine transferable font edit in the same operation.
  const oldFont=await page.evaluate(()=>parseFloat(Main.session.getActiveTab().payload.config.fontStyles?.__graph__?.fontSize));
  const nextFont=oldFont===16?18:16;
  await page.locator('#heatmapPage:not([hidden]) #heatmapSvg text[data-font-role="columnLabel"]').first().click();
  const fontPanel=page.locator('.font-controls-panel[data-open="1"]');
  await fontPanel.locator('.font-controls-panel__field--scope select').selectOption('graph');
  const graphFont=fontPanel.locator('input[aria-label="Font size"]');
  await graphFont.fill(String(nextFont));
  await graphFont.press('Tab');
  await ready(a);
  const graphStyle=await page.evaluate(()=>Main.session.getActiveTab().payload.config.fontStyles?.__graph__);
  expect(graphStyle?.fontSize).toBe(`${nextFont}pt`);
  expect((await read())[0].runtime.__graph__).toEqual(graphStyle);
  const inheritedLabelSize=async tab=>{
    await activate(tab);
    return page.evaluate(()=>{
      const owner=Main.session.getActiveTab();
      const svg=Components.heatmap.getExportSvg();
      const key=Shared.linkedDatasets.groupedRoleIdentity(owner.payload.config,owner.dataBindings[0].computed.resultAxes).columns[0];
      const label=[...svg.querySelectorAll('[data-layer="column-labels"] text')].find(node=>node.dataset.fontKey===key);
      return label?.getAttribute('font-size')||label?.style.fontSize;
    });
  };
  const sourceSize=await inheritedLabelSize(a);
  expect(parseFloat(sourceSize)).toBeGreaterThan(0);
  await page.getByRole('button',{name:'Match styles across open graphs'}).click();
  await page.locator('#styleSyncSource').selectOption(a.id);
  await page.locator(`#styleSyncTargets input[value="${b.id}"]`).check();
  for(const group of await prompt.locator('[data-style-group]:enabled').all()) await group.setChecked((await group.getAttribute('data-style-group'))==='fonts');
  await prompt.locator('[data-style-sync-apply]').click();await expect(prompt).toBeHidden();
  expect(await page.evaluate(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id).payload.config.fontStyles?.__graph__,b.id)).toEqual(graphStyle);
  expect((await read())[1].runtime.__graph__).toEqual(graphStyle);
  expect(await inheritedLabelSize(b)).toEqual(sourceSize);
  expect((await read())[1].fonts[aKey]).toBeUndefined();
  expect((await read())[1].fonts[bKey]).toEqual(initial[1].fonts[bKey]);
  const final=await read(),archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('grouped-role-typography.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  expect(await read()).toEqual(final);
});

test('detached grouped Heatmap keeps physical typography through independent structural commands', async ({page},testInfo)=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:1440,height:900});
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const source=await active(page);
  const ready=tab=>waitForOwnerReady(page,{type:tab.type,expectedTabId:tab.id,requireIdle:true,requirePublished:true});
  const activate=async tab=>{await clickWorkspaceTab(page, tab.id);await ready(tab);};
  await selectReplicateMode(page,'box','grouped');
  await activateToolbarSection(page,'box','Data');
  await page.locator('#boxGroupedReplicates').fill('2');
  await page.locator('#boxGroupedReplicates').press('Tab');
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(
    [['A','','B',''],['Early','Late','Early','Late'],[1,2,3,4],[5,6,7,8]],{source:'detached-role-fixture',recordUndo:true}));
  await ready(source);
  const create=async method=>{
    await activate(source);await activateToolbarSection(page,'box','Data');
    await page.locator('[data-grouped-reduction-field="method"]:visible').selectOption(method);
    await page.locator('[data-grouped-reduction]:visible').click();
    await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
    const tab=await active(page);await ready(tab);return tab;
  };
  const a=await create('median'),b=await create('mean');
  const snapshot=()=>page.evaluate(()=>{
    return Main.session.workspaceState.tabs.filter(t=>!t.isWelcome).map(t=>({
      title:t.title,type:t.type,datasetId:t.datasetId||null,data:t.payload.data,config:t.payload.config,
      axes:t.payload.sourceAxes||null,
      roles:t.type==='heatmap'?Shared.linkedDatasets.heatmapRoleIdentity(t,t.datasetId?Main.session.linkedDatasetStore.get(t.datasetId):null):null,
      runtime:t.type==='heatmap'?Shared.fontControls.exportScopeStyles('heatmap',{tabId:t.id,allowLegacyFallback:false}):null
    })).sort((x,y)=>x.title.localeCompare(y.title));
  });
  await activate(a);await activateToolbarSection(page,'heatmap','General');
  const root=page.locator('#heatmapPage:not([hidden])');
  const before=await snapshot();
  const owner=tabs=>tabs.find(t=>t.title===a.title);
  const oldKey=owner(before).roles.columns[1];
  await root.locator(`#heatmapSvg text[data-font-key="${oldKey}"]`).click();
  const panel=page.locator('.font-controls-panel[data-open="1"]');
  await panel.locator('.font-controls-panel__field--scope select').selectOption('selection');
  const font=panel.locator('input[aria-label="Font size"]');
  await font.fill('22');await font.press('Tab');await ready(a);
  await page.keyboard.press('Escape');
  await clickWorkspaceTab(page, a.id, {button:'right'});
  await page.locator('#tabContextUnlink').click();await ready(a);
  const independent=await snapshot(),copy=owner(independent),key=copy.roles.columns[1];
  expect(copy.datasetId).toBeNull();
  expect(copy.data).toEqual(owner(before).data);
  expect(copy.config.fontStyles[key].fontSize).toBe('22pt');
  expect(copy.runtime).toEqual(copy.config.fontStyles);
  const checkPeers=async()=>expect((await snapshot()).filter(t=>t.title!==a.title)).toEqual(independent.filter(t=>t.title!==a.title));
  const columnAction=async(column,label)=>{
    await root.locator(`.ag-header-cell[col-id="c${column}"]:visible`).click({button:'right'});
    await page.locator('.ag-hot-menu').last().getByText(label,{exact:true}).click();
    await ready(a);
  };
  await columnAction(1,'Insert 1 column(s) before');
  const inserted=owner(await snapshot());
  expect(inserted.roles.columns.slice(1)).toEqual(copy.roles.columns);
  expect(inserted.config.fontStyles[key]).toEqual(copy.config.fontStyles[key]);
  expect(inserted.config.fontStyles[inserted.roles.columns[0]]).toBeUndefined();
  await checkPeers();
  await activateToolbarSection(page,'heatmap','General');
  const replay=async phase=>{await root.locator(`button[data-undo-command="${phase}"]:visible`).click();await ready(a);};
  await replay('undo');
  expect(owner(await snapshot()).data).toEqual(copy.data);
  expect(owner(await snapshot()).roles).toEqual(copy.roles);
  await replay('redo');
  expect(owner(await snapshot()).roles).toEqual(inserted.roles);
  await columnAction(1,'Delete 1 column(s)');
  expect(owner(await snapshot()).roles).toEqual(copy.roles);
  await columnAction(1,'Move column right');
  const moved=owner(await snapshot());
  expect(moved.roles.columns).toEqual(copy.roles.columns.slice().reverse());
  expect(moved.data).toEqual(copy.data.map(row=>[row[0],row[2],row[1]]));
  expect(moved.config.fontStyles[key]).toEqual(copy.config.fontStyles[key]);
  const rendered=()=>page.evaluate(key=>{
    const label=[...Components.heatmap.getExportSvg().querySelectorAll('[data-layer="column-labels"] text')].find(n=>n.dataset.fontKey===key);
    return label?{text:label.textContent,size:label.getAttribute('font-size')||label.style.fontSize}:null;
  },key);
  const scene=await rendered();
  expect(scene?.text).toBe('B');expect(parseFloat(scene.size)).toBeGreaterThan(0);
  await checkPeers();
  await page.screenshot({path:testInfo.outputPath('detached-role-reordered.png')});
  await activate(b);await activate(a);expect(await rendered()).toEqual(scene);
  const final=await snapshot(),archive=await buildWorkspaceArchive(page,{scope:'workspace',payloadMode:'full',includeRenderCacheInSnapshot:true});
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('detached-role-project.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  await waitForOwnerReady(page,{type:'heatmap',requireIdle:true,requirePublished:true});
  expect(await snapshot()).toEqual(final);
  expect(await rendered()).toEqual(scene);
});

test('ordinary grouped Heatmap recipes retain distinct methods, labels and shared source history', async ({page},testInfo)=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:1600,height:1000});
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  let source=(await active(page)).id;
  await selectReplicateMode(page,'box','grouped');
  await activateToolbarSection(page,'box','Data');
  await page.locator('#boxGroupedReplicates').fill('2');
  await page.locator('#boxGroupedReplicates').press('Enter');
  const matrix=[['Control','','Treatment',''],['Early','Late','Early','Late'],[1,2,-2,4],[2,'',0,4],[9,'',2,'']];
  await page.evaluate(async data=>{
    Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(data,{source:'grouped-recipe-fixture',recordUndo:true});
    await Components.box.draw({force:true,reason:'grouped-recipe-fixture'});
  },matrix);
  const activateSource=async()=>{
    await clickWorkspaceTab(page, source);
    await waitForOwnerReady(page,{type:'box',expectedTabId:source,requireIdle:true,requirePublished:true});
    await activateToolbarSection(page,'box','Data');
  };
  const expected={
    median:[2,0,2,4],mean:[4,0,2,4],geomean:[Math.cbrt(18),null,2,4],
    sd:[Math.sqrt(19),2,0,0],sem:[Math.sqrt(19/3),2/Math.sqrt(3),0,0],cv:[Math.sqrt(19)/4,null,0,0]
  };
  const field=key=>page.locator(`[data-grouped-reduction-field="${key}"]:visible`);
  const read=()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>tab.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction')
    .map(tab=>({data:tab.payload.data,computed:tab.dataBindings[0].computed,mask:tab.payload.exclusions,datasetId:tab.datasetId,
      readOnly:tab.payload.dataViews.views.find(view=>view.id==='raw').readOnly})));
  const checkValues=(entry,values)=>entry.data.slice(1).flatMap(row=>row.slice(1)).forEach((value,i)=>{
    if(values[i]===null) expect(value).toBeNull();
    else expect(value).toBeCloseTo(values[i],12);
  });
  for(const method of Object.keys(expected)){
    await activateSource();
    await field('method').selectOption(method);
    await field('rowLabelMode').selectOption(method==='mean'?'ordinal':'source');
    await field('columnLabelMode').selectOption(method==='mean'?'ordinal':'source');
    if(method==='mean') await page.screenshot({path:testInfo.outputPath('grouped-recipe-controls.png')});
    await page.locator('[data-grouped-reduction]:visible').click();
    await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:(await active(page)).id,requireIdle:true,requirePublished:true});
    const entry=(await read()).find(item=>item.computed.method===method);
    expect(entry.readOnly).toBe(true);
    expect(entry.data[0]).toEqual(method==='mean'?['','A','B']:['','Control','Treatment']);
    expect(entry.data.slice(1).map(row=>row[0])).toEqual(method==='mean'?['1','2']:['Early','Late']);
    checkValues(entry,expected[method]);
  }
  const initial=await read();
  expect(new Set(initial.map(entry=>entry.datasetId)).size).toBe(1);
  expect(initial.every(entry=>JSON.stringify(entry.computed.resultAxes)===JSON.stringify(initial[0].computed.resultAxes))).toBe(true);
  await activateSource();
  const row=await page.evaluate(()=>2-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
  const cell=page.locator(`#boxPage:not([hidden]) .ag-center-cols-container .ag-row[row-index="${row}"] .ag-cell[col-id="c0"]`);
  await expect(cell).toHaveText('1');
  await cell.click();
  await cell.click({button:'right'});
  await page.getByText('Exclude selection from analysis',{exact:true}).filter({visible:true}).click();
  const excluded=await read();
  const aEarly={median:5.5,mean:5.5,geomean:Math.sqrt(18),sd:7/Math.sqrt(2),sem:3.5,cv:(7/Math.sqrt(2))/5.5};
  for(const entry of excluded){
    checkValues(entry,[aEarly[entry.computed.method],...expected[entry.computed.method].slice(1)]);
    expect(entry.computed.mask.cells).toHaveLength(1);
  }
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect(await read()).toEqual(initial);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect(await read()).toEqual(excluded);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('grouped-recipes.graph'),componentType:'box'});
  await waitForDocumentOpenComplete(page);
  expect(await read()).toEqual(excluded);
  source=await page.evaluate(key=>Main.session.workspaceState.tabs.find(tab=>tab.dataBindings?.[0]?.groupedReductionOwnerKey===key).id,initial[0].computed.sourceOwnerKey);
  await activateSource();
  await expect(field('method')).toHaveValue('cv');
});

test('ordinary grouped computation edits publish owner-local scientific history and current source provenance',async({page},testInfo)=>{
  test.setTimeout(150000);
  await page.setViewportSize({width:1600,height:1000});
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const source=(await active(page)).id;
  await selectReplicateMode(page,'box','grouped');
  await activateToolbarSection(page,'box','Data');
  await page.locator('#boxGroupedReplicates').fill('2');
  await page.locator('#boxGroupedReplicates').press('Enter');
  const matrix=[['Control','','Treatment',''],['Early','Late','Early','Late'],[1,2,-2,4],[2,'',0,4],[9,'',2,'']];
  await page.evaluate(async data=>{
    Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData(data,{source:'grouped-recipe-fixture',recordUndo:true});
    await Components.box.draw({force:true,reason:'grouped-recipe-fixture'});
  },matrix);
  const activate=async(type,id)=>{
    await clickWorkspaceTab(page, id);
    await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
    await activateToolbarSection(page,type,'Data');
  };
  const create=async()=>{
    await activate('box',source);
    await page.locator('[data-grouped-reduction]:visible').click();
    await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
    const id=(await active(page)).id;
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:id,requireIdle:true,requirePublished:true});
    return id;
  };
  const a=await create(),b=await create();
  const read=()=>page.evaluate(({a,b,source})=>{
    const s=Main.session,tabs=s.workspaceState.tabs;
    const owner=tabs.find(t=>t.id===source),record=s.linkedDatasetStore.get(owner.datasetId);
    return {revision:record.revision,cells:record.cells,results:[a,b].map(id=>{
      const tab=tabs.find(t=>t.id===id),raw=tab.payload.dataViews.views.find(v=>v.id==='raw');
      return {proof:tab.dataBindings[0].computed,data:tab.payload.data,raw:{data:raw.data,title:raw.title,readOnly:raw.readOnly},mask:tab.payload.exclusions};
    })};
  },{a,b,source});
  const before=await read();
  await activate('heatmap',a);
  const field=key=>page.locator(`[data-grouped-reduction-field="${key}"]:visible`);
  const edit=async(key,value)=>{
    await field(key).selectOption(value);
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:a,requireIdle:true,requirePublished:true});
  };
  await expect(field('method')).toHaveValue('median');
  await edit('method','mean');
  const mean=await read();
  expect(mean.revision).toBe(before.revision);
  expect(mean.cells).toEqual(before.cells);
  expect(mean.results[1]).toEqual(before.results[1]);
  expect(mean.results[0].proof.resultAxes).toEqual(before.results[0].proof.resultAxes);
  expect(mean.results[0].data).toEqual([['','Control','Treatment'],['Early',4,0],['Late',2,4]]);
  expect(mean.results[0].raw).toEqual({data:mean.results[0].data,title:'Grouped means',readOnly:true});
  await edit('rowLabelMode','ordinal');
  await edit('columnLabelMode','ordinal');
  const ordinal=await read();
  expect(ordinal.results[0].data).toEqual([['','A','B'],['1',4,0],['2',2,4]]);
  expect(ordinal.results[1]).toEqual(before.results[1]);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await expect(field('columnLabelMode')).toHaveValue('source');
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect(await read()).toEqual(ordinal);
  await edit('method','sd');
  const sd=await read();
  expect(sd.results[0].proof.singletonPolicy).toBe('zero');
  expect(sd.results[0].data[2]).toEqual(['2',0,0]);
  expect(sd.results[0].data[1][1]).toBeCloseTo(Math.sqrt(19),12);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect(await read()).toEqual(ordinal);
  await activate('box',source);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(2,0,10,'edit'));
  const changed=await read();
  expect(changed.results[0].data[1][1]).toBe(7);
  expect(changed.results[1].data[1][1]).toBe(9);
  expect(changed.results[0].proof.resultAxes).toEqual(before.results[0].proof.resultAxes);
  await activate('heatmap',a);
  await expect(field('method')).toHaveValue('mean');
  await activate('heatmap',b);
  await expect(field('method')).toHaveValue('median');
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('grouped-editable-computation.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(tab=>{
    const raw=tab.payload.dataViews.views.find(v=>v.id==='raw');
    return {proof:tab.dataBindings[0].computed,data:tab.payload.data,raw:{data:raw.data,title:raw.title,readOnly:raw.readOnly},mask:tab.payload.exclusions};
  }));
  expect(restored).toEqual(changed.results);
});

test('grouped reduction title provenance and narrow keyboard creation survive duplication and reopen', async ({page},testInfo)=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:900,height:850});
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true});
  const source=(await active(page)).id;
  await activateToolbarSection(page,'box','Data');
  const panel=page.locator('#boxPage:not([hidden]) [data-grouped-reduction-panel]');
  const create=panel.locator('[data-grouped-reduction]');
  await expect(panel).toBeHidden();
  await expect(create).toBeDisabled();
  await expect(panel).toHaveAttribute('title','Select a grouped Raw data table to create a linked Heatmap.');
  await selectReplicateMode(page,'box','grouped');
  await activateToolbarSection(page,'box','Data');
  await expect(panel).toBeVisible();
  await page.locator('#boxGroupedReplicates').fill('2');
  await page.locator('#boxGroupedReplicates').press('Enter');
  await page.evaluate(async()=>{
    Shared.hot.getOwnedTable(Main.session.getActiveTab()).loadData([['Control','','Treatment',''],['Early','Late','Early','Late'],[1,2,-2,4],[2,'',0,4],[9,'',2,'']],{source:'grouped-title-fixture',recordUndo:true});
    await Components.box.draw({force:true,reason:'grouped-title-fixture'});
  });
  const ready=(type,id)=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
  const activate=async(type,id)=>{await clickWorkspaceTab(page, id);await ready(type,id);await activateToolbarSection(page,type,'Data');};
  const rename=async(id,title)=>{
    await (await workspaceTabTarget(page, id)).press('F2');
    const input=page.locator(`.workspace-tab__rename[data-rename-tab-id="${id}"]`);
    await expect(input).toBeFocused();await input.fill(title);await input.press('Enter');
    await expect.poll(()=>page.evaluate(id=>Main.session.workspaceState.tabs.find(t=>t.id===id).title,id)).toBe(title);
  };
  const read=id=>page.evaluate(id=>{const t=Main.session.workspaceState.tabs.find(t=>t.id===id);return {title:t.title,mode:t.uiState?.groupedReductionTitleMode||null,method:t.dataBindings?.[0]?.computed?.method||null,data:t.payload.data,datasetId:t.datasetId||null,readOnly:t.payload.dataViews?.views?.find(v=>v.id==='raw')?.readOnly===true};},id);
  await rename(source,'Assay source');
  await expect(create).toBeEnabled();
  await create.focus();await expect(create).toBeInViewport();
  await page.screenshot({path:testInfo.outputPath('grouped-reduction-keyboard-narrow.png')});
  await create.press('Enter');
  await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
  const a=(await active(page)).id;await ready('heatmap',a);
  await expect.poll(async()=>(await read(a)).title).toBe('Assay source - Grouped medians');
  await activate('heatmap',a);
  const method=page.locator('[data-grouped-reduction-field="method"]:visible');
  await method.selectOption('mean');await ready('heatmap',a);
  const mean=await read(a);expect(mean.title).toBe('Assay source - Grouped means');expect(mean.mode).toBe('generated');
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await expect.poll(async()=>(await read(a)).title).toBe('Assay source - Grouped medians');
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await expect.poll(()=>read(a)).toEqual(mean);
  await rename(source,'Renamed source');
  await expect.poll(async()=>(await read(a)).title).toBe('Renamed source - Grouped means');
  await rename(a,'Authored reduction');
  await method.selectOption('sd');await ready('heatmap',a);
  const authored=await read(a);expect(authored.title).toBe('Authored reduction');expect(authored.mode).toBe('authored');
  await clickWorkspaceTab(page, a, {button:'right'});
  await page.locator('#tabContextDuplicateReuse').click();
  await expect.poll(async()=>(await active(page)).id).not.toBe(a);
  const fork=(await active(page)).id;await ready('heatmap',fork);
  const independent=await read(fork);
  expect(independent).toMatchObject({title:'Authored reduction #2',mode:null,method:null,data:authored.data,datasetId:null,readOnly:false});
  await rename(source,'Final source');
  expect(await read(a)).toEqual(authored);expect(await read(fork)).toEqual(independent);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('grouped-title-provenance.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.type==='heatmap').map(t=>({title:t.title,mode:t.uiState?.groupedReductionTitleMode||null,method:t.dataBindings?.[0]?.computed?.method||null,data:t.payload.data,datasetId:t.datasetId||null,readOnly:t.payload.dataViews?.views?.find(v=>v.id==='raw')?.readOnly===true})));
  expect(restored).toEqual([authored,independent]);
});

test('legacy grouped reduction archive preserves its numerical contract alongside newly authored results', async ({page},testInfo)=>{
  test.setTimeout(150000);
  const fixture = require('path').join(__dirname,'../../__tests__/fixtures/archive/v5/grouped-reduction-legacy.graph');
  await openWorkspaceArchive(page,fixture,{componentType:'box'});
  await waitForDocumentOpenComplete(page);
  const read = () => page.evaluate(() => {
    const tabs = Main.session.workspaceState.tabs.filter(tab=>!tab.isWelcome);
    const source = tabs.find(tab=>tab.type==='box');
    const record = Main.session.linkedDatasetStore.get(source.datasetId);
    return {source:record.cells,rows:record.rowIds,columns:record.columnIds,revision:record.revision,
      results:tabs.filter(tab=>tab.type==='heatmap').map(tab=>({data:tab.payload.data,
        proof:tab.dataBindings[0].computed,config:tab.payload.config,mask:tab.payload.exclusions,
        readOnly:tab.payload.dataViews.views.find(view=>view.id==='raw').readOnly}))};
  });
  const activateSource=async()=>{
    const id=await page.evaluate(()=>Main.session.workspaceState.tabs.find(tab=>tab.type==='box').id);
    await clickWorkspaceTab(page, id);
    await waitForOwnerReady(page,{type:'box',expectedTabId:id,requireIdle:true,requirePublished:true});
    await activateToolbarSection(page,'box','Data');
  };
  await activateSource();
  const before=await read();
  expect(before.results).toHaveLength(6);
  const dispersion=before.results.filter(item=>['sd','sem','cv'].includes(item.proof.method));
  expect(dispersion).toHaveLength(3);
  for(const item of dispersion){
    expect(item.proof.singletonPolicy).toBeUndefined();
    expect(item.data[2][1]).toBeNull();
    expect(item.readOnly).toBe(true);
  }
  await page.locator('[data-grouped-reduction-field="method"]:visible').selectOption('sd');
  await page.locator('[data-grouped-reduction]:visible').click();
  await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:(await active(page)).id,requireIdle:true,requirePublished:true});
  const mixed=await read();
  expect(mixed.results.slice(0,6)).toEqual(before.results);
  expect(mixed.results[6].proof.singletonPolicy).toBe('zero');
  expect(mixed.results[6].data[2][1]).toBe(0);
  await activateSource();
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(3,1,6,'edit'));
  const edited=await read();
  expect(edited.rows).toEqual(mixed.rows);
  expect(edited.columns).toEqual(mixed.columns);
  expect(edited.results[4].proof.singletonPolicy).toBeUndefined();
  for(const result of edited.results.filter(item=>item.proof.method==='sd')) expect(result.data[2][1]).toBeCloseTo(Math.sqrt(8),12);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect((await read()).results.map(item=>item.data)).toEqual(mixed.results.map(item=>item.data));
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect((await read()).results.map(item=>item.data)).toEqual(edited.results.map(item=>item.data));
  const committed=await read();
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('mixed-reduction-contracts.graph'),componentType:'box'});
  await waitForDocumentOpenComplete(page);
  await activateSource();
  expect(await read()).toEqual(committed);
});

for(const profile of ['mean','median','geomean','sd','sem','cv','custom-min','custom-max','custom-both']){
const custom=profile.startsWith('custom-');
const method=custom?'median':profile;
test(`native grouped Heatmap reconstructs sparse ${profile.toUpperCase()} through its canonical source owner`, async ({page},testInfo)=>{
  test.setTimeout(150000);
  const seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const fixture=seed && require('path').join(require('path').dirname(seed),custom?`discriminating-${profile}.prism`:`edges-${method}.prism`);
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Native grouped Heatmap witness required.');
  const graphId='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A';
  const expected=custom?require('../../__tests__/fixtures/prism-grouped-reduction-range-oracle.json').profiles[profile]
    :require('../../__tests__/fixtures/prism-grouped-reduction-edge-oracle.json').methods[method];
  const expectedTicks={mean:[0,50,100],median:[0,50,100],geomean:[20,40,60,80,100],sd:[0,5,10],sem:[0,2,4,6],cv:[0,0.5,1],
    'custom-min':[20,40,60,80,100],'custom-max':[0,10,20],'custom-both':[15,20]}[profile];
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const read=()=>page.evaluate(id=>{
    const tabs=Main.session.workspaceState.tabs;
    const target=tabs.find(tab=>tab.prismBinding?.graphId===id && tab.type==='heatmap');
    if(!target) return null;
    const proof=target.dataBindings[0].computed;
    const source=tabs.find(tab=>tab.dataBindings?.[0]?.groupedReductionOwnerKey===proof.sourceOwnerKey);
    return {targetId:target.id,sourceId:source?.id,linked:target.datasetId===source?.datasetId,
      proof,data:target.payload.data,colors:target.payload.config.colors,title:target.payload.config.title,
      matrixAppearance:target.payload.config.matrixAppearance,retentionOnly:target.prismBinding.retentionOnly,
      tableRetentionOnly:target.prismBinding.tableRetentionOnly,graphHash:target.prismBinding.savebackProof?.prismGraphBinaryHash,
      nativeComputation:target.prismBinding.sourceComputation,nativeSourceHash:target.prismBinding.retainedSourceMatrixHash,
      raw:target.payload.dataViews.views.find(view=>view.id==='raw')};
  },graphId);
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const state=await read();
  expect(state.linked).toBe(true);
  expect(state.proof.method).toBe(method);
  expect(state.proof.singletonPolicy).toBe(['sd','sem','cv'].includes(method)?'zero':undefined);
  expect(state.retentionOnly).toBeUndefined();
  expect(state.tableRetentionOnly).toBe(true);
  expect(state.graphHash).toMatch(/^[a-f0-9]{64}$/);
  expect(state.nativeComputation).toEqual(state.proof);
  expect(state.nativeSourceHash).toMatch(/^[a-f0-9]{64}$/);
  expect(state.raw.readOnly).toBe(true);
  expect(state.title).toBe('');
  expected.values.forEach((row,r)=>row.forEach((value,c)=>{
    if(value===null) expect(state.data[r+1][c+1]).toBeNull();
    else expect(state.data[r+1][c+1]).toBeCloseTo(value,10);
  }));
  expect(state.colors).toMatchObject({palette:'magma-256',missingColor:'#ffffff',scale:{
    min:expected.autoMin===false?expected.range[0]:null,max:expected.autoMax===false?expected.range[1]:null,
    interpolation:'toward-next',outOfRange:'missing'}});
  await clickWorkspaceTab(page, state.targetId);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.targetId,requireIdle:true,requirePublished:true});
  await page.screenshot({path:testInfo.outputPath(`native-grouped-${method}.png`),fullPage:true});
  const readScene=()=>page.evaluate(()=>{
    const root=document.querySelector('#heatmapSvg');
    const colors=Array.from(root.querySelectorAll('[data-heatmap-value-cell="1"]'),node=>{
      const fill=node.getAttribute('fill');
      if(fill.startsWith('#')) return fill.toLowerCase();
      return '#'+fill.match(/\d+/g).map(value=>Number(value).toString(16).padStart(2,'0')).join('');
    });
    const cells=[...root.querySelectorAll('[data-heatmap-value-cell="1"]')];
    const cellStrokes=cells.map(node=>node.getAttribute('stroke'));
    const cellShapeRendering=cells.map(node=>node.getAttribute('shape-rendering'));
    const border=root.querySelector('[data-heatmap-matrix-border="1"]');
    const cellBoxes=cells.map(node=>node.getBBox());
    const borderBox=border?.getBBox();
    const cellsBounds=cellBoxes.length?[Math.min(...cellBoxes.map(box=>box.x)),Math.min(...cellBoxes.map(box=>box.y)),
      Math.max(...cellBoxes.map(box=>box.x+box.width)),Math.max(...cellBoxes.map(box=>box.y+box.height))]:null;
    const borderBounds=borderBox?[borderBox.x,borderBox.y,borderBox.x+borderBox.width,borderBox.y+borderBox.height]:null;
    const matrixBorder=border?{
      stroke:border.getAttribute('stroke'),strokeWidth:border.getAttribute('stroke-width'),
      bounds:borderBounds,cellsBounds,
      // The cell-box coordinates include a screen-transform round trip; keep
      // the comparison tighter than 0.00001 SVG units.
      matchesMatrixBounds:cellBoxes.length>0&&borderBounds.every((value,index)=>Math.abs(value-cellsBounds[index])<1e-5)
    }:null;
    const colorBarSteps=Array.from(root.querySelectorAll('[data-heatmap-color-scale-step]'),node=>node.getAttribute('fill'));
    const colorBarStepStrokes=Array.from(root.querySelectorAll('[data-heatmap-color-scale-step]'),node=>node.getAttribute('stroke'));
    const columnRotations=Array.from(root.querySelectorAll('[data-layer="column-labels"] > text'),node=>node.getAttribute('transform'));
    const labels=axis=>Array.from(root.querySelectorAll(`[data-layer="${axis}-labels"] > text`),node=>node.textContent);
    const stats=Components.heatmap.getPayload({tabId:Main.session.getActiveTab().id}).stats;
    const scale=root.querySelector('[data-heatmap-legend-display-width]');
    const ticks=Array.from(scale?.querySelectorAll('text')||[],node=>Number.parseFloat(node.textContent))
      .filter(Number.isFinite).sort((a,b)=>a-b);
    const missingMarkers=[...root.querySelectorAll('[data-heatmap-missing-marker="cross"]')].reduce((count,path)=>
      count+((path.getAttribute('d').match(/M/g)||[]).length/2),0);
    return {colors,cellStrokes,cellShapeRendering,matrixBorder,colorBarSteps,colorBarStepStrokes,columnRotations,rows:labels('row'),columns:labels('column'),range:[stats.scaleMin,stats.scaleMax],ticks,missingMarkers};
  });
  const scene=await readScene();
  const expectedMissing=expected.values.flat().filter(value=>value===null).length;
  expect(state.matrixAppearance?.missingMarker||'none').toBe(expectedMissing?'cross':'none');
  expect(state.matrixAppearance?.cellGrid).toBe(false);
  expect(state.matrixAppearance?.columnRotation).toBe('horizontal');
  expect(state.matrixAppearance?.colorBarWidthPx).toBe(24.5);
  expect(state.matrixAppearance?.matrixBorder).toBe(true);
  expect(scene.cellStrokes.every(stroke=>stroke===null)).toBe(true);
  expect(scene.cellShapeRendering.every(value=>value==='crispEdges')).toBe(true);
  expect(scene.matrixBorder,JSON.stringify(scene.matrixBorder)).toMatchObject({stroke:'#000',strokeWidth:'1',matchesMatrixBounds:true});
  expect(scene.colorBarSteps).toHaveLength(256);
  expect(scene.colorBarStepStrokes.every(stroke=>stroke==='#333')).toBe(true);
  expect(scene.columnRotations.every(transform=>!transform||!transform.includes('rotate('))).toBe(true);
  expect(scene.missingMarkers).toBe(expectedMissing);
  expect(scene.ticks).toEqual(expectedTicks);
  await captureGroupedHeatmapScene(page,testInfo,graphId,'read');
  if(profile==='mean'){
    const borderControl=page.locator('#heatmapPage:not([hidden]) #heatmapMatrixBorder');
    await expect(borderControl).toBeChecked();
    await borderControl.uncheck();
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.targetId,requireIdle:true,requirePublished:true});
    expect((await read()).matrixAppearance.matrixBorder??false).toBe(false);
    expect((await readScene()).matrixBorder).toBeNull();
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.targetId,requireIdle:true,requirePublished:true});
    expect((await read()).matrixAppearance.matrixBorder).toBe(true);
    expect((await readScene()).matrixBorder).toMatchObject({matchesMatrixBounds:true});
  }
  if(profile==='cv'){
    const canonical=await page.evaluate(async()=>{
      const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
        reason:'test-grouped-native-source-proof',snapshotKind:'document-snapshot',policyMode:'manual-save',
        captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false});
      const bindings=checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding).map(tab=>({tab,binding:tab.prismBinding}));
      const groups=await Shared.prismDocument.validateSourceTableOwners(Main.session.workspaceState.sourceDocuments[0],bindings);
      const group=groups.get(bindings.find(entry=>entry.binding.component==='heatmap').binding.tableId);
      return {changed:group.changed,computed:group.verifiedDerivedEntries.map(entry=>entry.binding.graphId),
        editable:group.editableEntries.map(entry=>entry.binding.component)};
    });
    expect(canonical.changed).toBe(false);
    expect(canonical.computed).toContain(graphId);
    expect(canonical.editable).toContain('box');
  }
  expect(scene.colors).toEqual(expected.colors.flat());
  expect(scene.rows).toEqual(['1','2','3','4','5']);
  expect(scene.columns).toEqual(['A','B','C','D']);
  scene.range.forEach((value,i)=>expect(value).toBeCloseTo(expected.range[i],10));
  if(custom){
    await page.locator('#heatmapPage:not([hidden]) .color-scheme-picker__edit').click();
    const policy=page.locator('[data-quantitative-type="heatmap"]:visible [data-quantitative-field="outOfRange"]');
    await expect(policy).toHaveValue('missing');
    await policy.selectOption('clip');
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.targetId,requireIdle:true,requirePublished:true});
    const clipped=await readScene();
    expect(clipped.range).toEqual(scene.range);
    expect(clipped.colors).not.toEqual(scene.colors);
    expect((await read()).data).toEqual(state.data);
    expect((await read()).proof).toEqual(state.proof);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.targetId,requireIdle:true,requirePublished:true});
    expect(await readScene()).toEqual(scene);
    await expect(policy).toHaveValue('missing');
  }
  await clickWorkspaceTab(page, state.sourceId);
  await waitForOwnerReady(page,{type:'box',expectedTabId:state.sourceId,requireIdle:true,requirePublished:true});
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(2,0,5,'edit'));
  const edited=await read();
  const editedValue={mean:16/3,median:5,geomean:Math.cbrt(90),sd:Math.sqrt(37/3),sem:Math.sqrt(37/9),cv:Math.sqrt(37/3)/(16/3)}[method];
  expect(edited.data[1][1]).toBeCloseTo(editedValue,10);
  expect(edited.proof.resultAxes).toEqual(state.proof.resultAxes);
  expect(edited.data.slice(2)).toEqual(state.data.slice(2));
  expect(edited.data[1].slice(2)).toEqual(state.data[1].slice(2));
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect((await read()).data).toEqual(state.data);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  expect((await read()).data).toEqual(edited.data);
  await clickWorkspaceTab(page, state.targetId);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.targetId,requireIdle:true,requirePublished:true});
  const committed=await read();
  const editedScene=await readScene();
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath(`native-grouped-${method}.graph`),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const reopened=await read();
  expect(reopened.data).toEqual(committed.data);
  expect(reopened.proof).toEqual(committed.proof);
  expect(reopened.colors).toEqual(committed.colors);
  await clickWorkspaceTab(page, reopened.targetId);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:reopened.targetId,requireIdle:true,requirePublished:true});
  expect(await readScene()).toEqual(editedScene);
});
}

async function readNativeGroupedHeatmapScene(page,{includeLegendTicks=false}={}){
  return page.evaluate(includeLegendTicks=>{
    const root=document.querySelector('#heatmapSvg');
    const colors=Array.from(root.querySelectorAll('[data-heatmap-value-cell="1"]'),node=>{
      const fill=node.getAttribute('fill');
      return fill.startsWith('#')?fill.toLowerCase():'#'+fill.match(/\d+/g).map(value=>Number(value).toString(16).padStart(2,'0')).join('');
    });
    const labels=axis=>Array.from(root.querySelectorAll(`[data-layer="${axis}-labels"] > text`),node=>node.textContent);
    const stats=Components.heatmap.getPayload({tabId:Main.session.getActiveTab().id}).stats;
    const scene={colors,rows:labels('row'),columns:labels('column'),range:[stats.scaleMin,stats.scaleMax]};
    if(includeLegendTicks){
      const origin=root.getScreenCTM().inverse();
      const bounds=node=>{
        const box=node.getBBox(),matrix=origin.multiply(node.getScreenCTM());
        const corners=[[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]]
          .map(([x,y])=>new DOMPoint(x,y).matrixTransform(matrix));
        return [Math.min(...corners.map(p=>p.x)),Math.min(...corners.map(p=>p.y)),Math.max(...corners.map(p=>p.x)),Math.max(...corners.map(p=>p.y))];
      };
      const cell=root.querySelector('[data-heatmap-value-cell="1"]');
      const row=root.querySelector('[data-layer="row-labels"] > text');
      const column=root.querySelector('[data-layer="column-labels"] > text');
      const cellBounds=bounds(cell),rowBounds=bounds(row),columnBounds=bounds(column);
      scene.legendTicks=Array.from(root.querySelectorAll('[data-heatmap-legend-display-width] text'),node=>node.textContent);
      scene.labelSides={rows:rowBounds[2]<cellBounds[0]?'left':rowBounds[0]>cellBounds[2]?'right':'overlap',
        columns:columnBounds[3]<cellBounds[1]?'top':columnBounds[1]>cellBounds[3]?'bottom':'overlap'};
    }
    return scene;
  },includeLegendTicks);
}

async function preflightNativeGroupedHeatmapCopy(page,sourceBytes){
  return page.evaluate(async encoded=>{
    const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
      reason:'test-grouped-heatmap-recipe',snapshotKind:'document-snapshot',policyMode:'manual-save',
      captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false});
    const result=await Shared.prismWriter.preflight({sourceBytes:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),
      descriptor:Main.session.workspaceState.sourceDocuments[0],bindings:checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding).map(tab=>({tab,binding:tab.prismBinding}))});
    return {available:result.available,reason:result.reason,changes:result.changes,
      patches:result.patches?.map(patch=>({kind:patch.kind,name:patch.name,edits:patch.edits}))};
  },sourceBytes.toString('base64'));
}

async function captureGroupedHeatmapScene(page,testInfo,graphId,phase){
  const fs=require('node:fs'),path=require('node:path');
  const svg=page.locator('#heatmapPage:not([hidden]) #heatmapSvg');
  const scene=await svg.evaluate(root=>{
    const origin=root.getScreenCTM().inverse();
    const bounds=node=>{
      const box=node.getBBox(),matrix=origin.multiply(node.getScreenCTM());
      const corners=[[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]]
        .map(([x,y])=>new DOMPoint(x,y).matrixTransform(matrix));
      return [Math.min(...corners.map(p=>p.x)),Math.min(...corners.map(p=>p.y)),Math.max(...corners.map(p=>p.x)),Math.max(...corners.map(p=>p.y))];
    };
    const cells=[...root.querySelectorAll('[data-heatmap-value-cell="1"]')].map(node=>({bounds:bounds(node),fill:node.getAttribute('fill'),stroke:node.getAttribute('stroke'),shapeRendering:node.getAttribute('shape-rendering')}));
    const matrixBorderNode=root.querySelector('[data-heatmap-matrix-border="1"]');
    const matrixBorder=matrixBorderNode?{bounds:bounds(matrixBorderNode),stroke:matrixBorderNode.getAttribute('stroke'),
      strokeWidth:matrixBorderNode.getAttribute('stroke-width')}:null;
    const labels=['row','column'].flatMap(axis=>[...root.querySelectorAll(`[data-layer="${axis}-labels"] > text`)].map(node=>{
      const style=getComputedStyle(node);
      return {axis,text:node.textContent,bounds:bounds(node),transform:node.getAttribute('transform'),family:style.fontFamily,size:style.fontSize,weight:style.fontWeight};
    }));
    const legend=root.querySelector('[data-heatmap-legend-display-width]');
    const legendMetrics=legend?{bounds:bounds(legend),labels:[...legend.querySelectorAll('text')].map(node=>({
      text:node.textContent,bounds:bounds(node)
    })),steps:[...root.querySelectorAll('[data-heatmap-color-scale-step]')].map(node=>({
      fill:node.getAttribute('fill'),stroke:node.getAttribute('stroke'),bounds:bounds(node)
    }))}:null;
    const matrixAppearance=Components.heatmap.getPayload({tabId:Main.session.getActiveTab().id}).config?.matrixAppearance||{};
    return {svg:new XMLSerializer().serializeToString(root),cells,labels,legend:legendMetrics,matrixAppearance,matrixBorder,viewBox:root.getAttribute('viewBox')};
  });
  const {svg:serialized,...metrics}=scene;
  fs.writeFileSync(testInfo.outputPath(`${phase}-${graphId}.svg`),serialized);
  fs.writeFileSync(testInfo.outputPath(`${phase}-${graphId}.json`),JSON.stringify(metrics,null,2));
  const evidenceRoot=process.env.GRAPHITIX_PRISM_VISUAL_EVIDENCE_DIR;
  const evidenceBase=evidenceRoot&&path.join(evidenceRoot,
    `${testInfo.title.replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'')}-${phase}-${graphId}`);
  if(evidenceBase){
    fs.mkdirSync(path.dirname(evidenceBase),{recursive:true});
    fs.writeFileSync(`${evidenceBase}.svg`,serialized);
    fs.writeFileSync(`${evidenceBase}.json`,JSON.stringify(metrics,null,2));
  }
  await page.evaluate(()=>{window.showSaveFilePicker=undefined;});
  const download=page.locator('#heatmapPage:not([hidden]) #heatmapExportControls [data-action-key="download"]');
  await download.locator('button.export-select').click();
  const pending=page.waitForEvent('download');
  await download.locator('[data-format="png"]').click();
  const file=await pending;
  if(!file.suggestedFilename().toLowerCase().endsWith('.png')) throw new Error('Heatmap PNG export returned a non-PNG file.');
  await file.saveAs(testInfo.outputPath(`${phase}-${graphId}.png`));
  if(evidenceBase) fs.copyFileSync(testInfo.outputPath(`${phase}-${graphId}.png`),`${evidenceBase}.png`);
}

test('native grouped Heatmap perceptual palette edits export only the owned graph',async({page},testInfo)=>{
  test.setTimeout(150000);
  const fixture=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Native grouped Heatmap witness required.');
  const fs=require('node:fs');
  const path=require('node:path');
  const original=fs.readFileSync(fixture);
  const oracle=require('../../__tests__/fixtures/prism-grouped-heatmap-palette-copy-oracle.json');
  expect(require('node:crypto').createHash('sha256').update(original).digest('hex')).toBe(oracle.baselineSha256);
  const graphId='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A';
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const read=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.prismBinding?.graphId===id && tab.type==='heatmap');
    if(!tab) return null;
    return {id:tab.id,proof:tab.dataBindings[0].computed,data:tab.payload.data,colors:tab.payload.config.colors};
  },graphId);
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const before=await read();
  await clickWorkspaceTab(page, before.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:before.id,requireIdle:true,requirePublished:true});
  const originalScene=await readNativeGroupedHeatmapScene(page);
  await captureGroupedHeatmapScene(page,testInfo,graphId,'read');
  const root=page.locator('#heatmapPage:not([hidden])');
  await activateToolbarSection(page,'heatmap','General');
  const preflight=()=>page.evaluate(async encoded=>{
    const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
      reason:'test-grouped-heatmap-palette',snapshotKind:'document-snapshot',policyMode:'manual-save',
      captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false});
    const bindings=checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding).map(tab=>({tab,binding:tab.prismBinding}));
    const result=await Shared.prismWriter.preflight({sourceBytes:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),
      descriptor:Main.session.workspaceState.sourceDocuments[0],bindings});
    return {available:result.available,reason:result.reason,changes:result.changes,patches:result.patches?.map(p=>({kind:p.kind,name:p.name,edits:p.edits}))};
  },original.toString('base64'));
  for(const name of ['Viridis','Inferno','Plasma']){
    await root.locator('.color-scheme-picker__button').click();
    await root.getByRole('option',{name:name+' (256 stops)',exact:true}).click();
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:before.id,requireIdle:true,requirePublished:true});
    const state=await read();
    expect(state.colors).toEqual({...before.colors,palette:name.toLowerCase()+'-256'});
    expect(state.proof).toEqual(before.proof);
    expect(state.data).toEqual(before.data);
    expect(await readNativeGroupedHeatmapScene(page)).toEqual({...originalScene,colors:oracle.profiles[name.toLowerCase()].colors});
    await captureGroupedHeatmapScene(page,testInfo,graphId,'write-'+name.toLowerCase());
    const result=await preflight();
    expect(result,JSON.stringify(result)).toMatchObject({available:true,patches:[{kind:'graph',name:`graphs/${graphId}/data.bin`,edits:[{path:'/payload/config/colors/palette',value:state.colors.palette,baseline:before.colors.palette}]}]});
    await installPrismCopyProbe(page,'nativeGroupedPaletteCopy',original.toString('base64'),path.basename(fixture));
    await root.getByRole('button',{name:'Save changes',exact:true}).click();
    const bytes=await exportPrismCopy(page,'nativeGroupedPaletteCopy');
    const JSZip=require('jszip');
    const oldZip=await JSZip.loadAsync(original),newZip=await JSZip.loadAsync(bytes);
    expect(Object.keys(newZip.files).sort()).toEqual(Object.keys(oldZip.files).sort());
    const changed=[];
    for(const member of Object.keys(oldZip.files)){
      if(oldZip.files[member].dir) continue;
      if(!(await oldZip.file(member).async('nodebuffer')).equals(await newZip.file(member).async('nodebuffer'))) changed.push(member);
    }
    expect(changed).toEqual([`graphs/${graphId}/data.bin`]);
    fs.writeFileSync(testInfo.outputPath(name.toLowerCase()+'-Graphitix-copy.prism'),bytes);
  }
  await root.locator('.color-scheme-picker__edit').click();
  await root.locator('[data-quantitative-field="outOfRange"]:visible').selectOption('clip');
  const blocked=await preflight();
  expect(blocked.available).toBe(false);
  expect(blocked.changes.some(change=>change.paths?.includes('/payload/config/colors/scale/outOfRange'))).toBe(true);
});

for(const palette of ['viridis','inferno','plasma']){
test(`native grouped Heatmap ${palette} desktop copy reimport and reciprocal palette export`,async({page},testInfo)=>{
  test.setTimeout(150000);
  const seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const path=require('node:path'),fs=require('node:fs');
  const fixture=seed&&path.join(path.dirname(seed),'grouped-palette-native-desktop',palette+'-resaved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop-resaved grouped palette copy required.');
  const oracle=require('../../__tests__/fixtures/prism-grouped-heatmap-palette-copy-oracle.json');
  const magma=require('../../__tests__/fixtures/prism-grouped-reduction-edge-oracle.json').methods.cv;
  const original=fs.readFileSync(fixture);
  expect(require('node:crypto').createHash('sha256').update(original).digest('hex')).toBe(oracle.profiles[palette].resavedSha256);
  const graphId='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A';
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const read=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.prismBinding?.graphId===id&&tab.type==='heatmap');
    if(!tab) return null;
    const proof=tab.dataBindings[0].computed;
    const source=Main.session.workspaceState.tabs.find(owner=>owner.dataBindings?.[0]?.groupedReductionOwnerKey===proof.sourceOwnerKey);
    const record=Main.session.linkedDatasetStore.get(tab.datasetId);
    return {id:tab.id,proof,data:tab.payload.data,colors:tab.payload.config.colors,
      nativeComputation:tab.prismBinding.sourceComputation,sourceHash:tab.prismBinding.retainedSourceMatrixHash,
      sourceData:record.cells,linked:tab.datasetId===source?.datasetId,
      readOnly:tab.payload.dataViews.views.find(view=>view.id==='raw').readOnly};
  },graphId);
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const before=await read();
  expect(before).toMatchObject({linked:true,readOnly:true,proof:{method:'cv',singletonPolicy:'zero'},colors:{palette:palette+'-256'}});
  expect(before.nativeComputation).toEqual(before.proof);
  oracle.values.forEach((row,r)=>row.forEach((value,c)=>{
    if(value===null) expect(before.data[r+1][c+1]).toBeNull();
    else expect(before.data[r+1][c+1]).toBeCloseTo(value,10);
  }));
  await clickWorkspaceTab(page, before.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:before.id,requireIdle:true,requirePublished:true});
  const originalScene=await readNativeGroupedHeatmapScene(page);
  expect(originalScene.colors).toEqual(oracle.profiles[palette].colors);
  await captureGroupedHeatmapScene(page,testInfo,graphId,'read');
  expect(originalScene.rows).toEqual(['1','2','3','4','5']);
  expect(originalScene.columns).toEqual(['A','B','C','D']);
  originalScene.range.forEach((value,i)=>expect(value).toBeCloseTo(oracle.range[i],10));
  const root=page.locator('#heatmapPage:not([hidden])');
  await activateToolbarSection(page,'heatmap','General');
  await root.locator('.color-scheme-picker__button').click();
  await root.getByRole('option',{name:'Magma (256 stops)',exact:true}).click();
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:before.id,requireIdle:true,requirePublished:true});
  const expected={...before,colors:{...before.colors,palette:'magma-256'}};
  expect(await read()).toEqual(expected);
  const changedScene={...originalScene,colors:magma.colors.flat()};
  expect(await readNativeGroupedHeatmapScene(page)).toEqual(changedScene);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:before.id,requireIdle:true,requirePublished:true});
  expect(await read()).toEqual(before);
  expect(await readNativeGroupedHeatmapScene(page)).toEqual(originalScene);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:before.id,requireIdle:true,requirePublished:true});
  expect(await read()).toEqual(expected);
  await captureGroupedHeatmapScene(page,testInfo,graphId,'write-magma');
  await installPrismCopyProbe(page,'nativeGroupedPaletteCopy',original.toString('base64'),path.basename(fixture));
  await root.getByRole('button',{name:'Save changes',exact:true}).click({timeout:15000});
  const bytes=await exportPrismCopy(page,'nativeGroupedPaletteCopy');
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath(palette+'-reciprocal.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const reopened=await read();
  expect(reopened).toEqual({...expected,id:reopened.id});
  await clickWorkspaceTab(page, reopened.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:reopened.id,requireIdle:true,requirePublished:true});
  expect(await readNativeGroupedHeatmapScene(page)).toEqual(changedScene);
  const JSZip=require('jszip'),oldZip=await JSZip.loadAsync(original),newZip=await JSZip.loadAsync(bytes);
  expect(Object.keys(newZip.files).sort()).toEqual(Object.keys(oldZip.files).sort());
  const changed=[];
  for(const member of Object.keys(oldZip.files)){
    if(oldZip.files[member].dir) continue;
    if(!(await oldZip.file(member).async('nodebuffer')).equals(await newZip.file(member).async('nodebuffer'))) changed.push(member);
  }
  expect(changed).toEqual([`graphs/${graphId}/data.bin`]);
  fs.writeFileSync(testInfo.outputPath(palette+'-to-magma-Graphitix-copy.prism'),bytes);
});
}

for(const palette of ['viridis','inferno','plasma']){
test(`native grouped Heatmap reciprocal ${palette} desktop resave reimports exact Magma scene`,async({page})=>{
  test.setTimeout(90000);
  const seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const path=require('node:path'),fs=require('node:fs');
  const fixture=seed&&path.join(path.dirname(seed),'grouped-reciprocal-native-desktop',palette+'-resaved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual reciprocal desktop resave required.');
  const expected=require('../../__tests__/fixtures/prism-grouped-heatmap-reciprocal-oracle.json').profiles[palette];
  const science=require('../../__tests__/fixtures/prism-grouped-reduction-edge-oracle.json').methods.cv;
  expect(require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex')).toBe(expected.resavedSha256);
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.prismBinding?.graphId==='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A'&&tab.type==='heatmap');
    if(!tab) return null;
    const proof=tab.dataBindings[0].computed;
    return {id:tab.id,proof,native:tab.prismBinding.sourceComputation,data:tab.payload.data,palette:tab.payload.config.colors.palette,
      readOnly:tab.payload.dataViews.views.find(v=>v.id==='raw').readOnly,linked:Main.session.workspaceState.tabs.some(owner=>owner.dataBindings?.[0]?.groupedReductionOwnerKey===proof.sourceOwnerKey&&owner.datasetId===tab.datasetId)};
  });
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const state=await read();
  expect(state).toMatchObject({proof:{method:'cv',singletonPolicy:'zero'},palette:'magma-256',readOnly:true,linked:true});
  expect(state.native).toEqual(state.proof);
  science.values.forEach((row,r)=>row.forEach((value,c)=>{
    if(value===null) expect(state.data[r+1][c+1]).toBeNull();
    else expect(state.data[r+1][c+1]).toBeCloseTo(value,10);
  }));
  await clickWorkspaceTab(page, state.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.id,requireIdle:true,requirePublished:true});
  const scene=await readNativeGroupedHeatmapScene(page);
  expect(scene.colors).toEqual(expected.colors);
  expect(scene.rows).toEqual(['1','2','3','4','5']);
  expect(scene.columns).toEqual(['A','B','C','D']);
  scene.range.forEach((value,i)=>expect(value).toBeCloseTo(science.range[i],10));
});
}

for(const [from,to] of [['auto-range','custom-min'],['auto-range','custom-max'],['auto-range','custom-both'],['custom-both','auto-range']]){
test(`native grouped Heatmap range ${from} to ${to} exports owned endpoints`,async({page},testInfo)=>{
  test.setTimeout(150000);
  const path=require('node:path'),fs=require('node:fs'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const fixture=seed&&path.join(path.dirname(seed),`discriminating-${from}.prism`);
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independent native range witness required.');
  const profiles=require('../../__tests__/fixtures/prism-grouped-reduction-range-oracle.json').profiles;
  const original=fs.readFileSync(fixture),graphId='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A';
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const read=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.prismBinding?.graphId===id&&tab.type==='heatmap');
    if(!tab) return null;
    return {id:tab.id,data:tab.payload.data,proof:tab.dataBindings[0].computed,style:tab.payload.config.colors};
  },graphId);
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const before=await read();
  await clickWorkspaceTab(page, before.id);
  const ready=id=>waitForOwnerReady(page,{type:'heatmap',expectedTabId:id,requireIdle:true,requirePublished:true});
  await ready(before.id);
  const originalScene=await readNativeGroupedHeatmapScene(page);
  expect(originalScene.colors).toEqual(profiles[from].colors.flat());
  await captureGroupedHeatmapScene(page,testInfo,graphId,'read');
  const root=page.locator('#heatmapPage:not([hidden])');
  await activateToolbarSection(page,'heatmap','General');
  await root.locator('.color-scheme-picker__edit').click();
  const expected=profiles[to];
  for(const [i,key] of ['min','max'].entries()){
    const value=expected[key==='min'?'autoMin':'autoMax']?null:expected.range[i];
    if(before.style.scale[key]===value) continue;
    const input=root.locator(`[data-quantitative-field="${key}"]:visible`);
    await input.fill(value===null?'':String(value));
    await input.press('Tab');
    await ready(before.id);
  }
  const changed=await read();
  expect(changed.proof).toEqual(before.proof);
  expect(changed.data).toEqual(before.data);
  expect(changed.style.scale).toMatchObject({min:expected.autoMin?null:expected.range[0],max:expected.autoMax?null:expected.range[1]});
  const scene=await readNativeGroupedHeatmapScene(page);
  expect(scene).toEqual({...originalScene,colors:expected.colors.flat(),range:expected.range});
  await page.keyboard.press('Escape');
  await activateToolbarSection(page,'heatmap','General');
  await captureGroupedHeatmapScene(page,testInfo,graphId,'write');
  const eligibility=await page.evaluate(async encoded=>{
    const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
      reason:'test-grouped-heatmap-range',snapshotKind:'document-snapshot',policyMode:'manual-save',
      captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false});
    const result=await Shared.prismWriter.preflight({sourceBytes:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),
      descriptor:Main.session.workspaceState.sourceDocuments[0],bindings:checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding).map(tab=>({tab,binding:tab.prismBinding}))});
    return {available:result.available,reason:result.reason,changes:result.changes};
  },original.toString('base64'));
  expect(eligibility,JSON.stringify(eligibility)).toMatchObject({available:true});
  await installPrismCopyProbe(page,'nativeGroupedRangeCopy',original.toString('base64'),path.basename(fixture));
  await root.locator('#saveHeatmap').click({timeout:15000});
  const bytes=await exportPrismCopy(page,'nativeGroupedRangeCopy');
  const JSZip=require('jszip'),a=await JSZip.loadAsync(original),b=await JSZip.loadAsync(bytes);
  expect(Object.keys(a.files).sort()).toEqual(Object.keys(b.files).sort());
  const different=[];
  for(const name of Object.keys(a.files)) if(!a.files[name].dir&&!(await a.file(name).async('nodebuffer')).equals(await b.file(name).async('nodebuffer'))) different.push(name);
  expect(different).toEqual([`graphs/${graphId}/data.bin`]);
  fs.writeFileSync(testInfo.outputPath(`${from}-to-${to}-Graphitix-copy.prism`),bytes);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath(`${from}-to-${to}.graph`),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const reopened=await read();
  expect(reopened).toEqual({...changed,id:reopened.id});
  await clickWorkspaceTab(page, reopened.id);
  await ready(reopened.id);
  expect(await readNativeGroupedHeatmapScene(page)).toEqual(scene);
});
}

const groupedRecipeTransitions=[...['mean','median','geomean','sd','sem'].map(method=>({from:'edges-cv',to:'edges-'+method,fields:{method}})),
  ...['row-titles','column-titles','both-titles'].map(labels=>({from:'authored-ordinal-saved',to:'authored-'+labels+'-saved',fields:{
    ...(labels!=='column-titles'?{rowLabelMode:'source'}:{}),...(labels!=='row-titles'?{columnLabelMode:'source'}:{})}})),
  {from:'authored-both-titles-saved',to:'authored-ordinal-saved',fields:{rowLabelMode:'ordinal',columnLabelMode:'ordinal'}}];

for(const [from,to] of [['auto-range','custom-min'],['auto-range','custom-max'],['auto-range','custom-both'],['custom-both','auto-range']]){
test(`native grouped Heatmap range ${from} to ${to} desktop resave reimports exact scene`,async({page})=>{
  test.setTimeout(90000);
  const path=require('node:path'),fs=require('node:fs'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const directory=seed&&path.join(path.dirname(seed),'grouped-range-native-desktop');
  const name=from+'-to-'+to,fixture=directory&&path.join(directory,name+'-resaved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop range resave required.');
  const receipt=JSON.parse(fs.readFileSync(path.join(directory,'oracle.json'),'utf8'))[name];
  expect(require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex')).toBe(receipt.resavedSha256);
  const expected=require('../../__tests__/fixtures/prism-grouped-reduction-range-oracle.json').profiles[to];
  expect(receipt.colors).toEqual(expected.colors.flat());
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.prismBinding?.graphId==='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A'&&t.type==='heatmap');
    if(!tab) return null;
    const proof=tab.dataBindings[0].computed;
    return {id:tab.id,proof,native:tab.prismBinding.sourceComputation,data:tab.payload.data,style:tab.payload.config.colors,
      readOnly:tab.payload.dataViews.views.find(v=>v.id==='raw').readOnly,linked:Main.session.workspaceState.tabs.some(owner=>owner.dataBindings?.[0]?.groupedReductionOwnerKey===proof.sourceOwnerKey&&owner.datasetId===tab.datasetId)};
  });
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const state=await read();
  expect(state).toMatchObject({proof:{method:'median'},readOnly:true,linked:true,style:{palette:'magma-256',scale:{
    min:expected.autoMin?null:expected.range[0],max:expected.autoMax?null:expected.range[1]}}});
  expect(state.native).toEqual(state.proof);
  expected.values.forEach((row,r)=>row.forEach((value,c)=>{
    if(value===null) expect(state.data[r+1][c+1]).toBeNull();
    else expect(state.data[r+1][c+1]).toBeCloseTo(value,10);
  }));
  await clickWorkspaceTab(page, state.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.id,requireIdle:true,requirePublished:true});
  expect(await readNativeGroupedHeatmapScene(page)).toEqual({colors:receipt.colors,rows:['1','2','3','4','5'],columns:['A','B','C','D'],range:expected.range});
});
}

for(const {from,to,fields} of groupedRecipeTransitions){
test(`native grouped Heatmap recipe ${from} to ${to} desktop resave reimports exact result`,async({page})=>{
  test.setTimeout(90000);
  const path=require('node:path'),fs=require('node:fs'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const directory=seed&&path.join(path.dirname(seed),'grouped-recipe-native-desktop');
  const name=from+'-to-'+to,fixture=directory&&path.join(directory,name+'-resaved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop recipe resave required.');
  const receipt=JSON.parse(fs.readFileSync(path.join(directory,'oracle.json'),'utf8'))[name];
  expect(require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex')).toBe(receipt.resavedSha256);
  const method=fields.method||'median';
  const expected=fields.method?require('../../__tests__/fixtures/prism-grouped-reduction-edge-oracle.json').methods[method]:{
    values:[[12.125,12.975,16.375,21.495],[12.175,13.825,17.225,23.175],
      [12.375,14.675,18.075,24.825],[12.65,15.5375,19.775,24.875]],
    range:[12.125,24.875],colors:receipt.colors
  };
  expect(receipt.colors).toEqual(expected.colors.flat());
  const rows=to.includes('row-titles')||to.includes('both-titles')?['Baseline','Week 1','Week 2','Week 3']:Array.from({length:expected.values.length},(_,i)=>String(i+1));
  const columns=to.includes('column-titles')||to.includes('both-titles')?['Control - Low','Treatment - Low','Control - High','Treatment - High']:['A','B','C','D'];
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  const read=()=>page.evaluate(()=>{
    const tab=Main.session.workspaceState.tabs.find(t=>t.prismBinding?.graphId==='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A'&&t.type==='heatmap');
    if(!tab) return null;
    const proof=tab.dataBindings[0].computed,raw=tab.payload.dataViews.views.find(v=>v.id==='raw');
    return {id:tab.id,proof,native:tab.prismBinding.sourceComputation,data:tab.payload.data,raw,
      linked:Main.session.workspaceState.tabs.some(owner=>owner.dataBindings?.[0]?.groupedReductionOwnerKey===proof.sourceOwnerKey&&owner.datasetId===tab.datasetId)};
  });
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const state=await read();
  expect(state.proof.method).toBe(method);
  for(const [key,value] of Object.entries(fields)) expect(state.proof[key]??'source').toBe(value);
  expect(state.native).toEqual(state.proof);
  expect(state.linked).toBe(true);
  expect(state.raw).toMatchObject({title:state.proof.title,readOnly:true,data:state.data});
  expect(state.data[0].slice(1)).toEqual(columns);
  expect(state.data.slice(1).map(row=>row[0])).toEqual(rows);
  expected.values.forEach((row,r)=>row.forEach((value,c)=>{
    if(value===null) expect(state.data[r+1][c+1]).toBeNull();
    else expect(state.data[r+1][c+1]).toBeCloseTo(value,10);
  }));
  await clickWorkspaceTab(page, state.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:state.id,requireIdle:true,requirePublished:true});
  const scene=await readNativeGroupedHeatmapScene(page);
  expect(scene.colors).toEqual(receipt.colors);
  expect(scene.rows).toEqual(rows);
  expect(scene.columns).toEqual(columns);
  scene.range.forEach((value,i)=>expect(value).toBeCloseTo(expected.range[i],10));
});

test(`native grouped Heatmap recipe ${from} to ${to} retains owned settings and copy admission`,async({page},testInfo)=>{
  test.setTimeout(150000);
  const path=require('node:path'),fs=require('node:fs'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const fixture=seed&&path.join(path.dirname(seed),from+'.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independent native recipe witness required.');
  const graphId='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A';
  const original=fs.readFileSync(fixture);
  const read=()=>page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.prismBinding?.graphId===id&&tab.type==='heatmap');
    if(!tab) return null;
    const proof=tab.dataBindings[0].computed,source=Main.session.workspaceState.tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey===proof.sourceOwnerKey);
    const raw=tab.payload.dataViews.views.find(v=>v.id==='raw');
      return {id:tab.id,proof,data:tab.payload.data,colors:tab.payload.config.colors,matrixExtentPt:tab.payload.config.matrixExtentPt,
        title:tab.payload.config.title,matrixAppearance:tab.payload.config.matrixAppearance,raw:{title:raw.title,readOnly:raw.readOnly,data:raw.data},
      sourceData:source.payload.data,sourceRevision:Main.session.linkedDatasetStore.get(tab.datasetId).revision};
  },graphId);
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(async()=>!!await read(),{timeout:60000}).toBe(true);
  const before=await read();
  const ready=id=>waitForOwnerReady(page,{type:'heatmap',expectedTabId:id,requireIdle:true,requirePublished:true});
  await clickWorkspaceTab(page, before.id);
  await ready(before.id);
  const originalScene=await readNativeGroupedHeatmapScene(page);
  await captureGroupedHeatmapScene(page,testInfo,graphId,'read');
  await activateToolbarSection(page,'heatmap','Data');
  for(const [key,value] of Object.entries(fields)){
    await page.locator(`[data-grouped-reduction-field="${key}"]:visible`).selectOption(value);
    await ready(before.id);
  }
  let changed=await read();
  expect(changed.sourceData).toEqual(before.sourceData);
  expect(changed.sourceRevision).toBe(before.sourceRevision);
  expect(changed.proof.resultAxes).toEqual(before.proof.resultAxes);
  expect(changed.raw).toEqual({title:changed.proof.title,readOnly:true,data:changed.data});
  let scene=await readNativeGroupedHeatmapScene(page);
  if(fields.method){
    const expected=require('../../__tests__/fixtures/prism-grouped-reduction-edge-oracle.json').methods[fields.method];
    expect(changed.proof.method).toBe(fields.method);
    expected.values.forEach((row,r)=>row.forEach((value,c)=>{
      if(value===null) expect(changed.data[r+1][c+1]).toBeNull();
      else expect(changed.data[r+1][c+1]).toBeCloseTo(value,10);
    }));
    expect(scene.colors).toEqual(expected.colors.flat());
    expect(scene.rows).toEqual(originalScene.rows);
    expect(scene.columns).toEqual(originalScene.columns);
    scene.range.forEach((value,i)=>expect(value).toBeCloseTo(expected.range[i],10));
  }else{
    const rows=to.includes('row-titles')||to.includes('both-titles')?['Baseline','Week 1','Week 2','Week 3']:['1','2','3','4'];
    const columns=to.includes('column-titles')||to.includes('both-titles')?['Control - Low','Treatment - Low','Control - High','Treatment - High']:['A','B','C','D'];
    expect(changed.data[0].slice(1)).toEqual(columns);
    expect(changed.data.slice(1).map(row=>row[0])).toEqual(rows);
    expect(changed.data.slice(1).map(row=>row.slice(1))).toEqual(before.data.slice(1).map(row=>row.slice(1)));
    expect(scene.colors).toEqual(originalScene.colors);
    expect(scene.range).toEqual(originalScene.range);
  }
  const composed=from==='edges-cv'&&to==='edges-mean';
  if(composed){
    const recipeResult=changed;
    await activateToolbarSection(page,'heatmap','General');
    const root=page.locator('#heatmapPage:not([hidden])');
    await root.locator('.color-scheme-picker__button').click();
    await root.getByRole('option',{name:'Viridis (256 stops)',exact:true}).click();
    await ready(before.id);
    await root.locator('.color-scheme-picker__edit').click();
    for(const [field,value] of [['min','0'],['max','100']]){
      const input=root.locator(`[data-quantitative-field="${field}"]:visible`);
      await input.fill(value);await input.press('Tab');await ready(before.id);
    }
    await page.keyboard.press('Escape');
    await root.locator('[data-heatmap-value-cell="1"]').first().click({position:{x:2,y:2}});
    const extent=root.locator('#heatmapMatrixExtent');
    await extent.fill('216');await extent.press('Tab');await ready(before.id);
    await root.locator('#heatmapSvg [data-heatmap-color-scale-bar="1"]').click();
    await root.locator('#heatmapColorBarTickCount').selectOption('4');await ready(before.id);
    const unsupportedCount=await preflightNativeGroupedHeatmapCopy(page,original);
    expect(unsupportedCount.available).toBe(false);
    expect(unsupportedCount.changes.flatMap(change=>change.paths)).toContain('/payload/config/matrixAppearance/colorBarTickCount');
    await root.locator('#heatmapColorBarTickCount').selectOption('3');await ready(before.id);
    changed=await read();
    expect(changed.proof.method).toBe('mean');
    expect(changed.colors).toMatchObject({palette:'viridis-256',scale:{min:0,max:100}});
    expect(changed.matrixExtentPt).toBe(216);
    expect(changed.matrixAppearance.colorBarTickCount).toBe(3);
    expect(changed.proof).toEqual(recipeResult.proof);
    expect(changed.data).toEqual(recipeResult.data);
    expect(changed.sourceData).toEqual(before.sourceData);
    expect(changed.sourceRevision).toBe(before.sourceRevision);
    scene=await readNativeGroupedHeatmapScene(page,{includeLegendTicks:true});
    expect(scene.range).toEqual([0,100]);
    expect(scene.legendTicks).toEqual(['0','50','100']);
    expect(scene.labelSides).toEqual({rows:'left',columns:'bottom'});
  }
  await activateToolbarSection(page,'heatmap','General');
  await captureGroupedHeatmapScene(page,testInfo,graphId,'write');
  const eligibility=await preflightNativeGroupedHeatmapCopy(page,original);
  expect(eligibility,JSON.stringify(eligibility)).toMatchObject({available:true});
  await installPrismCopyProbe(page,'nativeGroupedRecipeCopy',original.toString('base64'),path.basename(fixture));
  await page.locator('#heatmapPage:not([hidden]) #saveHeatmap').click({timeout:15000});
  const bytes=await exportPrismCopy(page,'nativeGroupedRecipeCopy');
  const JSZip=require('jszip'),a=await JSZip.loadAsync(original),b=await JSZip.loadAsync(bytes);
  expect(Object.keys(a.files).sort()).toEqual(Object.keys(b.files).sort());
  const different=[];
  for(const name of Object.keys(a.files)) if(!a.files[name].dir&&!(await a.file(name).async('nodebuffer')).equals(await b.file(name).async('nodebuffer'))) different.push(name);
  expect(different).toEqual([`graphs/${graphId}/data.bin`]);
  if(composed){
    const reader=require('../../js/shared/prismBinary.js');
    const graph=await b.file(`graphs/${graphId}/data.bin`).async('uint8array');
    const reduction=reader.extractGraphFamilyEvidence(reader.parseOuter(graph)).evidence.heatmapReduction;
    expect(reduction).toMatchObject({legendTickCount:3,majorTickMode:35,majorTickInterval:50,
      range:{min:0,max:100,autoMin:false,autoMax:false}});
  }
  fs.writeFileSync(testInfo.outputPath(`${from}-to-${to}-Graphitix-copy.prism`),bytes);
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath(`${from}-to-${to}.graph`),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const reopened=await read();
  expect(reopened).toEqual({...changed,id:reopened.id});
  await clickWorkspaceTab(page, reopened.id);
  await ready(reopened.id);
  expect(await readNativeGroupedHeatmapScene(page,{includeLegendTicks:composed})).toEqual(scene);
});
}

for(const [effect,extent] of [['numeric'],['row-label'],['column-label'],['exclusion'],['insert'],['delete'],['insert',240]]){
test(`native grouped source ${effect}${extent?' and matrix extent':''} edit publishes both Heatmap owners and exports a closed transaction`,async({page},testInfo)=>{
  test.setTimeout(150000);
  const fs=require('node:fs'),path=require('node:path'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const fixture=seed&&path.join(path.dirname(seed),'authored-both-titles-saved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independent native grouped source closure witness required.');
  const original=fs.readFileSync(fixture);
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await waitForDocumentOpenComplete(page);
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding&&t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>t.prismBinding.graphId).sort()),{timeout:60000}).toEqual(['14AAB5A3-47B4-4AF9-AE05-C5544A2A176A','49C4D8FE-2914-46E3-B95D-0D36F1DC3DA5']);
  const capture=()=>page.evaluate(()=>{
    const tabs=Main.session.workspaceState.tabs.filter(t=>t.prismBinding);
    const source=tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey);
    return {source:{id:source.id,binding:source.prismBinding,data:source.payload.data,projection:source.dataBindings[0].projection,
      grouped:source.payload.config.grouped,exclusions:source.payload.exclusions,stats:source.payload.config.stats,
      pointStyles:source.payload.config.pointStyles,summaryStyles:source.payload.config.summaryStyles},
      results:tabs.filter(t=>t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({id:t.id,graphId:t.prismBinding.graphId,
        proof:t.dataBindings[0].computed,data:t.payload.data,colors:t.payload.config.colors,fontStyles:t.payload.config.fontStyles,
        matrixExtentPt:t.payload.config.matrixExtentPt})),
      bindings:tabs.map(t=>({id:t.id,type:t.type,graphId:t.prismBinding.graphId,retentionOnly:t.prismBinding.retentionOnly,tableRetentionOnly:t.prismBinding.tableRetentionOnly,sourceTableOnly:t.prismBinding.sourceTableOnly})),
      record:Main.session.linkedDatasetStore.get(source.datasetId)};
  });
  const before=await capture();
  const extentOwner=before.results.find(t=>t.graphId==='14AAB5A3-47B4-4AF9-AE05-C5544A2A176A');
  if(extent){
    await clickWorkspaceTab(page, extentOwner.id);
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:extentOwner.id,requireIdle:true,requirePublished:true});
    await page.locator('#heatmapPage:not([hidden]) [data-heatmap-value-cell="1"]').first().click({position:{x:2,y:2}});
    const control=page.locator('#heatmapPage:not([hidden]) #heatmapMatrixExtent');
    await expect(control).toHaveValue(String(extentOwner.matrixExtentPt));
    await control.fill(String(extent));
    await control.press('Tab');
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:extentOwner.id,requireIdle:true,requirePublished:true});
    expect((await capture()).results.map(t=>t.matrixExtentPt)).toEqual(before.results.map(t=>t.id===extentOwner.id?extent:t.matrixExtentPt));
  }
  fs.writeFileSync(testInfo.outputPath('baseline.json'),JSON.stringify(before,null,2));
  const sourceId=before.source.id;
  await clickWorkspaceTab(page, sourceId);
  await waitForOwnerReady(page,{type:'box',expectedTabId:sourceId,requireIdle:true,requirePublished:true});
  if(['insert','delete'].includes(effect)){
    const header=page.locator('#boxPage:not([hidden]) .ag-floating-top .ag-cell[col-id="c1"]:visible').last();
    await header.click({button:'right'});
    await page.getByRole('menuitem',{name:effect==='insert'?'Insert condition before (all linked graphs)':'Delete condition from linked source',exact:true}).click();
  }else if(effect==='exclusion'){
    const bodyRow=await page.evaluate(()=>2-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
    const cell=page.locator(`#boxPage:not([hidden]) .ag-center-cols-container .ag-row[row-index="${bodyRow}"] .ag-cell[col-id="c0"]`);
    await cell.click();
    await cell.click({button:'right'});
    await page.getByText('Exclude selection from analysis',{exact:true}).filter({visible:true}).click();
  }else await page.evaluate(effect=>{
    const table=Shared.hot.getOwnedTable(Main.session.getActiveTab());
    if(effect==='row-label') table.setDataAtCell(1,0,'early','edit');
    else if(effect==='column-label') table.setDataAtCell(0,0,'control','edit');
    else table.setDataAtCell(2,0,100,'edit');
  },effect);
  await waitForOwnerReady(page,{type:'box',expectedTabId:sourceId,requireIdle:true,requirePublished:true});
  const edited=await capture();
  fs.writeFileSync(testInfo.outputPath('source-edited.json'),JSON.stringify(edited,null,2));
  expect(edited.record.revision).toBe(before.record.revision+(effect==='exclusion'?0:1));
  for(const owner of edited.results){
    const previous=before.results.find(t=>t.graphId===owner.graphId);
    expect(owner.matrixExtentPt).toBe(extent&&owner.id===extentOwner.id?extent:previous.matrixExtentPt);
    if(['insert','delete'].includes(effect)){
      const retained=new Set(edited.record.rowIds);
      const prior=new Set(before.record.rowIds);
      const retainedCells=axis=>axis.map(group=>group.filter(key=>retained.has(Number(key.split('/')[0].slice(2)))&&prior.has(Number(key.split('/')[0].slice(2)))));
      expect(retainedCells(owner.proof.resultAxes.columns)).toEqual(retainedCells(previous.proof.resultAxes.columns));
      const expected=previous.data.slice(1).map(row=>row.slice(1));
      expected.splice(1,effect==='delete'?1:0,...(effect==='insert'?[[null,null,null,null]]:[]));
      expect(owner.data.slice(1).map(row=>row.slice(1))).toEqual(expected);
    }else expect(owner.proof.resultAxes).toEqual(previous.proof.resultAxes);
    expect(owner.proof.sourceRevision).toBe(edited.record.revision);
    expect(owner.data[1][1]).toBe(effect==='numeric'?12.275:12.125);
    if(effect==='exclusion') expect(owner.proof.mask.cells).toHaveLength(1);
    if(effect==='row-label') expect(owner.data[1][0]).toBe(owner.proof.rowLabelMode==='ordinal'?'1':'early');
    if(effect==='column-label') expect(owner.data[0][1]).toBe(owner.proof.columnLabelMode==='ordinal'?'A':'control');
  }
  const eligibility=await page.evaluate(async encoded=>{
    const checkpoint=await Main.sessionActions.createDocumentCheckpoint(Main.tabs.getSessionActionsContext(),{
      reason:'test-grouped-source-closure',snapshotKind:'document-snapshot',policyMode:'manual-save',captureRenderCacheBeforeSnapshot:false,includeRenderCacheInSnapshot:false});
    const bindings=checkpoint.snapshot.tabs.filter(tab=>tab.prismBinding).map(tab=>({tab,binding:tab.prismBinding}));
    const preflight=owners=>Shared.prismWriter.preflight({sourceBytes:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),
      descriptor:Main.session.workspaceState.sourceDocuments[0],bindings:owners});
    const result=await preflight(bindings);
    const missing=await preflight(bindings.filter(entry=>entry.binding.graphId!=='49C4D8FE-2914-46E3-B95D-0D36F1DC3DA5'));
    const missingAll=await preflight(bindings.filter(entry=>!entry.binding.sourceComputation));
    const forged=structuredClone(bindings);
    forged.find(entry=>entry.binding.sourceComputation).tab.payload.data[1][1]+=1;
    const invalid=await preflight(forged);
    return {available:result.available,reason:result.reason,changes:result.changes,patches:result.patches?.map(p=>({name:p.name,kind:p.kind,edits:p.edits})),
      sourceStats:bindings.find(entry=>entry.binding.component==='box')?.tab.payload.config.stats,
      sourceStyles:bindings.filter(entry=>entry.binding.component==='box').map(entry=>({pointStyles:entry.tab.payload.config.pointStyles,summaryStyles:entry.tab.payload.config.summaryStyles})),
      missingOwner:missing.available,missingAll:missingAll.available,forgedResult:invalid.available};
  },original.toString('base64'));
  fs.writeFileSync(testInfo.outputPath('edited.json'),JSON.stringify({edited,eligibility},null,2));
  expect(eligibility,JSON.stringify(eligibility)).toMatchObject({available:true,missingOwner:false,missingAll:false,forgedResult:false});
  await activateToolbarSection(page,'box','General');
  await installPrismCopyProbe(page,'nativeGroupedSourceCopy',original.toString('base64'),path.basename(fixture));
  await page.locator('#boxPage:not([hidden])').getByRole('button',{name:'Save changes',exact:true}).click();
  const bytes=await exportPrismCopy(page,'nativeGroupedSourceCopy');
  fs.writeFileSync(testInfo.outputPath(`grouped-source-${effect}-copy.prism`),bytes);
  if(extent){
    const reader=require('../../js/shared/prismBinary.js');
    const zip=await require('jszip').loadAsync(bytes);
    for(const result of edited.results){
      const binary=await zip.file(`graphs/${result.graphId}/data.bin`).async('uint8array');
      const shape=reader.locateGroupedHeatmapShape(reader.parseOuter(binary));
      expect(shape).toMatchObject({rows:5,columns:4,extentPt:result.matrixExtentPt});
    }
  }
  if(['insert','delete'].includes(effect)){
    for(const result of edited.results){
      await clickWorkspaceTab(page, result.id);
      await waitForOwnerReady(page,{type:'heatmap',expectedTabId:result.id,requireIdle:true,requirePublished:true});
      await captureGroupedHeatmapScene(page,testInfo,result.graphId,'write');
    }
    await clickWorkspaceTab(page, sourceId);
    await waitForOwnerReady(page,{type:'box',expectedTabId:sourceId,requireIdle:true,requirePublished:true});
  }
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  const undone=await capture();
  expect(undone.results.map(t=>t.data)).toEqual(before.results.map(t=>t.data));
  expect(undone.results.map(t=>t.matrixExtentPt)).toEqual(edited.results.map(t=>t.matrixExtentPt));
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  const redone=await capture();
  expect(redone.results.map(t=>t.data)).toEqual(edited.results.map(t=>t.data));
  expect(redone.results.map(t=>t.matrixExtentPt)).toEqual(edited.results.map(t=>t.matrixExtentPt));
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath(`grouped-source-${effect}.graph`),componentType:'box'});
  await waitForDocumentOpenComplete(page);
  const reopened=await capture();
  expect(reopened.results.map(t=>t.data)).toEqual(edited.results.map(t=>t.data));
  expect(reopened.results.map(t=>t.matrixExtentPt)).toEqual(edited.results.map(t=>t.matrixExtentPt));
});
}

test('transposed grouped source condition splice publishes physical roles and both computed owners',async({page},testInfo)=>{
  test.setTimeout(180000);
  const fs=require('node:fs'),path=require('node:path'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const fixture=seed&&path.join(path.dirname(seed),'authored-both-titles-saved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Transposed grouped source witness required.');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await waitForDocumentOpenComplete(page);
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(t=>t.prismBinding&&t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').length),{timeout:60000}).toBe(2);
  const read=()=>page.evaluate(()=>{
    const tabs=Main.session.workspaceState.tabs.filter(t=>t.datasetId);
    const source=tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey);
    const record=Main.session.linkedDatasetStore.get(source.datasetId);
    return {source:{id:source.id,data:source.payload.data,grouped:source.payload.config.grouped,
      exclusions:source.payload.exclusions,projection:source.dataBindings[0].projection,
      presentation:source.payload.config.prismDatasetPresentation,plotStyles:source.payload.config.plotStyles},
      record:{cells:record.cells,rowIds:record.rowIds,columnIds:record.columnIds,revision:record.revision},
      results:tabs.filter(t=>t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({
        id:t.id,graphId:t.prismBinding.graphId,data:t.payload.data,computed:t.dataBindings[0].computed,
        raw:t.payload.dataViews.views.find(v=>v.id==='raw').readOnly}))};
  });
  const activate=async(type,id)=>{
    await clickWorkspaceTab(page, id);
    await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
  };
  let initial=await read();
  const mean=initial.results.find(t=>t.computed.rowLabelMode==='ordinal');
  await activate('heatmap',mean.id);
  await activateToolbarSection(page,'heatmap','Data');
  await page.locator('[data-grouped-reduction-field="method"]:visible').selectOption('mean');
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:mean.id,requireIdle:true,requirePublished:true});
  await activate('box',initial.source.id);
  const bodyRow=await page.evaluate(()=>2-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
  const body=page.locator(`#boxPage:not([hidden]) .ag-center-cols-container .ag-row[row-index="${bodyRow}"] .ag-cell[col-id="c1"]`);
  await body.click();
  await body.click({button:'right'});
  await page.getByText('Exclude selection from analysis',{exact:true}).filter({visible:true}).click();
  initial=await read();
  const header=page.locator('#boxPage:not([hidden]) .ag-floating-top .ag-cell[col-id="c1"]:visible').last();
  await header.click({button:'right'});
  await page.getByRole('menuitem',{name:'Insert condition before (all linked graphs)',exact:true}).click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:initial.source.id,requireIdle:true,requirePublished:true});
  const inserted=await read();
  fs.writeFileSync(testInfo.outputPath('condition-splice.json'),JSON.stringify({initial,inserted},null,2));
  expect(inserted.source.grouped).toMatchObject({replicatesPerGroup:5,conditions:['Baseline','Condition 2','Week 1','Week 2','Week 3']});
  expect(inserted.record.rowIds.filter(id=>initial.record.rowIds.includes(id))).toEqual(initial.record.rowIds);
  expect(inserted.record.columnIds).toEqual(initial.record.columnIds);
  expect(inserted.source.presentation).toEqual(initial.source.presentation);
  expect(inserted.source.plotStyles).toEqual(initial.source.plotStyles);
  expect(inserted.source.exclusions.cells).toContainEqual([2,2]);
  for(const result of inserted.results){
    const before=initial.results.find(t=>t.graphId===result.graphId);
    expect(result.raw).toBe(true);
    expect(result.computed.method).toBe(before.computed.method);
    expect(result.computed.mask).toEqual(before.computed.mask);
    expect(result.data).toHaveLength(6);
    expect(result.data[2]).toEqual([result.computed.rowLabelMode==='ordinal'?'2':'Condition 2',null,null,null,null]);
    expect(result.data.slice(1).filter((_r,i)=>i!==1).map(row=>row.slice(1))).toEqual(before.data.slice(1).map(row=>row.slice(1)));
  }
  await activate('heatmap',mean.id);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  const undone=await read();
  expect(undone.source.data).toEqual(initial.source.data);
  expect(undone.source.exclusions).toEqual(initial.source.exclusions);
  expect(undone.results.map(t=>t.data)).toEqual(initial.results.map(t=>t.data));
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  const redone=await read();
  expect(redone.source.data).toEqual(inserted.source.data);
  expect(redone.source.exclusions).toEqual(inserted.source.exclusions);
  expect(redone.results.map(t=>t.data)).toEqual(inserted.results.map(t=>t.data));
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('projected-grouped-conditions.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const restored=await read();
  expect(restored.source.data).toEqual(redone.source.data);
  expect(restored.source.grouped).toEqual(redone.source.grouped);
  expect(restored.source.exclusions).toEqual(redone.source.exclusions);
  expect(restored.results.map(t=>({data:t.data,computed:t.computed,raw:t.raw}))).toEqual(redone.results.map(t=>({data:t.data,computed:t.computed,raw:t.raw})));

  // Delete an occupied original condition (not the newly inserted blank
  // one): its physical exclusion must retire and restore with history.
  await activate('box',restored.source.id);
  const deletionHeader=page.locator('#boxPage:not([hidden]) .ag-floating-top .ag-cell[col-id="c2"]:visible').last();
  await deletionHeader.click({button:'right'});
  await page.getByRole('menuitem',{name:'Delete condition from linked source',exact:true}).click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:restored.source.id,requireIdle:true,requirePublished:true});
  const deleted=await read();
  expect(deleted.source.grouped).toMatchObject({replicatesPerGroup:4,conditions:['Baseline','Condition 2','Week 2','Week 3']});
  expect(deleted.record.rowIds).toEqual(restored.record.rowIds.filter((_id,index)=>index!==3));
  expect(deleted.record.cells).toEqual(restored.record.cells.filter((_row,index)=>index!==3));
  expect(deleted.record.columnIds).toEqual(restored.record.columnIds);
  expect(deleted.source.exclusions.cells||[]).toEqual([]);
  expect(deleted.source.presentation).toEqual(restored.source.presentation);
  expect(deleted.source.plotStyles).toEqual(restored.source.plotStyles);
  for(const result of deleted.results){
    const before=restored.results.find(t=>t.graphId===result.graphId);
    expect(result.raw).toBe(true);
    expect(result.computed.method).toBe(before.computed.method);
    expect(result.computed.mask).toEqual({...before.computed.mask,cells:before.computed.mask.cells.filter(([rowId])=>rowId!==restored.record.rowIds[3])});
    const expected=before.data.filter((_row,index)=>index!==3).map((row,index)=>
      index&&result.computed.rowLabelMode==='ordinal'?[String(index),...row.slice(1)]:row);
    expect(result.data).toEqual(expected);
  }
  const dependent=deleted.results.find(t=>t.computed.rowLabelMode==='ordinal');
  await activate('heatmap',dependent.id);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  const restoredDeletion=await read();
  expect(restoredDeletion.source.data).toEqual(restored.source.data);
  expect(restoredDeletion.source.exclusions).toEqual(restored.source.exclusions);
  expect(restoredDeletion.record.rowIds).toEqual(restored.record.rowIds);
  expect(restoredDeletion.results.map(t=>({data:t.data,mask:t.computed.mask,axes:t.computed.resultAxes}))).toEqual(restored.results.map(t=>({data:t.data,mask:t.computed.mask,axes:t.computed.resultAxes})));
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  const repeatedDeletion=await read();
  expect(repeatedDeletion.source.data).toEqual(deleted.source.data);
  expect(repeatedDeletion.source.exclusions).toEqual(deleted.source.exclusions);
  expect(repeatedDeletion.record.rowIds).toEqual(deleted.record.rowIds);
  expect(repeatedDeletion.results.map(t=>({data:t.data,mask:t.computed.mask,axes:t.computed.resultAxes}))).toEqual(deleted.results.map(t=>({data:t.data,mask:t.computed.mask,axes:t.computed.resultAxes})));
  const deletionArchive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,deletionArchive,{filePath:testInfo.outputPath('projected-grouped-deletion.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const reopenedDeletion=await read();
  expect(reopenedDeletion.source.data).toEqual(repeatedDeletion.source.data);
  expect(reopenedDeletion.source.grouped).toEqual(repeatedDeletion.source.grouped);
  expect(reopenedDeletion.source.exclusions).toEqual(repeatedDeletion.source.exclusions);
  expect(reopenedDeletion.record).toEqual(repeatedDeletion.record);
  expect(reopenedDeletion.results.map(t=>({data:t.data,computed:t.computed,raw:t.raw}))).toEqual(repeatedDeletion.results.map(t=>({data:t.data,computed:t.computed,raw:t.raw})));
});

for (const [variant, label] of [['blank',''],['labelled','Condition 2']]) {
  test(`native grouped inserted ${variant} condition retains both Heatmap owners`,async({page},testInfo)=>{
    test.setTimeout(90000);
    const path=require('node:path'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
    const fixture=seed&&path.join(path.dirname(seed),'condition-and-legend-native-desktop',`ui-insert-${variant}.prism`);
    const {externalFixtureUnavailable}=require('../helpers/privateWitness');
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independently authored native condition witness required.');
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    await waitForDocumentOpenComplete(page);
    const read=()=>page.evaluate(()=>{
      const tabs=Main.session.workspaceState.tabs;
      const source=tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey);
      return {conditions:source?.payload.config.grouped.conditions,
        sourceData:source?.payload.data,
        results:tabs.filter(t=>t.prismBinding&&t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({
          id:t.id,graphId:t.prismBinding.graphId,data:t.payload.data,proof:t.dataBindings[0].computed,
          readOnly:t.payload.dataViews.views.find(v=>v.id==='raw').readOnly,linked:source?.datasetId===t.datasetId}))};
    });
    await expect.poll(async()=>(await read()).results.length,{timeout:15000}).toBe(2);
    const state=await read();
    expect(state.conditions).toEqual(['Baseline',label,'Week 1','Week 2','Week 3']);
    expect(state.results).toHaveLength(2);
    for(const result of state.results){
      expect(result.linked).toBe(true);
      expect(result.readOnly).toBe(true);
      expect(result.data.slice(1).map(row=>row.slice(1))).toEqual([
        [12.125,12.975,16.375,21.495],[null,null,null,null],[12.175,13.825,17.225,23.175],
        [12.375,14.675,18.075,24.825],[12.65,15.5375,19.775,24.875]]);
      expect(result.data[2][0]).toBe(result.proof.rowLabelMode==='ordinal'?'2':label);
      await clickWorkspaceTab(page, result.id);
      await waitForOwnerReady(page,{type:'heatmap',expectedTabId:result.id,requireIdle:true,requirePublished:true});
      await captureGroupedHeatmapScene(page,testInfo,result.graphId,'read');
    }
  });
}

test('native grouped deletion retains spare physical capacity through subsequent linked edits',async({page},testInfo)=>{
  test.setTimeout(180000);
  const path=require('node:path'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const fixture=seed&&path.join(path.dirname(seed),'native-condition-deletion','ui-delete-week1-resaved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Independently authored native condition deletion required.');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await waitForDocumentOpenComplete(page);
  const read=()=>page.evaluate(()=>{
    const tabs=Main.session.workspaceState.tabs;
    const source=tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey);
    const record=source&&Main.session.linkedDatasetStore.get(source.datasetId);
    return {source:source&&{id:source.id,data:source.payload.data,grouped:source.payload.config.grouped,
      projection:source.dataBindings[0].projection,exclusions:source.payload.exclusions},
    record:record&&{cells:record.cells,rowIds:record.rowIds,columnIds:record.columnIds,revision:record.revision},
    results:tabs.filter(t=>t.prismBinding&&t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({
      id:t.id,graphId:t.prismBinding.graphId,data:t.payload.data,computed:t.dataBindings[0].computed,
      readOnly:t.payload.dataViews.views.find(v=>v.id==='raw').readOnly}))};
  });
  const activate=async(type,id)=>{
    await clickWorkspaceTab(page, id);
    await waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
  };
  await expect.poll(async()=>(await read()).results.length,{timeout:60000}).toBe(2);
  const initial=await read();
  expect(initial.source.grouped.conditions).toEqual(['Baseline','Week 2','Week 3']);
  expect(initial.record.cells).toHaveLength(5);
  const spareId=initial.record.rowIds.at(-1),spare=initial.record.cells.at(-1);
  expect(spare).toEqual(Array(33).fill(''));
  await activate('box',initial.source.id);
  const header=col=>page.locator(`#boxPage:not([hidden]) .ag-floating-top .ag-cell[col-id="c${col}"]:visible`).last();
  await header(2).click({button:'right'});
  await page.getByRole('menuitem',{name:'Insert condition after (all linked graphs)',exact:true}).click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:initial.source.id,requireIdle:true,requirePublished:true});
  const inserted=await read();
  expect(inserted.source.grouped.conditions).toEqual(['Baseline','Week 2','Week 3','Condition 4']);
  expect(inserted.record.rowIds.slice(0,4)).toEqual(initial.record.rowIds.slice(0,4));
  expect(inserted.record.rowIds.at(-1)).toBe(spareId);
  expect(inserted.record.cells.at(-1)).toEqual(spare);
  expect(inserted.record.rowIds[4]).not.toBe(spareId);
  for(const result of inserted.results){
    const before=initial.results.find(t=>t.graphId===result.graphId);
    expect(result.readOnly).toBe(true);
    expect(result.computed.sourceRevision).toBe(inserted.record.revision);
    expect(result.computed.resultAxes.rows).toHaveLength(4);
    expect(result.computed.resultAxes.rows.flat().some(key=>key.startsWith(`r:${spareId}/`))).toBe(false);
    expect(result.data.slice(0,4)).toEqual(before.data);
    expect(result.data[4]).toEqual([result.computed.rowLabelMode==='ordinal'?'4':'Condition 4',null,null,null,null]);
  }
  await activate('heatmap',inserted.results[0].id);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  const undone=await read();
  expect(undone.record.rowIds).toEqual(initial.record.rowIds);
  expect(undone.record.cells).toEqual(initial.record.cells);
  expect(undone.source.data).toEqual(initial.source.data);
  expect(undone.results.map(t=>t.data)).toEqual(initial.results.map(t=>t.data));
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  const redone=await read();
  expect(redone.record.rowIds).toEqual(inserted.record.rowIds);
  expect(redone.record.cells).toEqual(inserted.record.cells);
  expect(redone.results.map(t=>t.data)).toEqual(inserted.results.map(t=>t.data));
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('grouped-retained-capacity.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  const reopened=await read();
  expect(reopened.record).toEqual(redone.record);
  expect(reopened.source.data).toEqual(redone.source.data);
  expect(reopened.source.projection).toEqual(redone.source.projection);
  expect(reopened.results.map(({id,...result})=>result)).toEqual(redone.results.map(({id,...result})=>result));
});

test('native grouped numeric source transaction desktop resave reimports both exact Heatmaps',async({page})=>{
  test.setTimeout(90000);
  const fs=require('node:fs'),path=require('node:path'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
  const directory=seed&&path.join(path.dirname(seed),'grouped-numeric-native-desktop');
  const fixture=directory&&path.join(directory,'numeric-resaved.prism');
  const {externalFixtureUnavailable}=require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop grouped source transaction resave required.');
  const receipt=JSON.parse(fs.readFileSync(path.join(directory,'oracle.json'),'utf8'));
  expect(require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex')).toBe(receipt.resavedSha256);
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await waitForDocumentOpenComplete(page);
  const read=()=>page.evaluate(()=>{
    const tabs=Main.session.workspaceState.tabs;
    const source=tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey);
    return {source:source?.payload.data,results:tabs.filter(t=>t.prismBinding&&t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({
      id:t.id,graphId:t.prismBinding.graphId,data:t.payload.data,proof:t.dataBindings[0].computed,
      native:t.prismBinding.sourceComputation,raw:t.payload.dataViews.views.find(v=>v.id==='raw'),
      linked:source?.datasetId===t.datasetId,scale:t.payload.config.colors.scale}))};
  });
  await expect.poll(async()=>(await read()).results.length,{timeout:60000}).toBe(2);
  const state=await read();
  expect(Number(state.source[2][0])).toBe(100);
  const expected=[[12.275,12.975,16.375,21.495],[12.175,13.825,17.225,23.175],
    [12.375,14.675,18.075,24.825],[12.65,15.5375,19.775,24.875]];
  for(const owner of state.results){
    expect(owner).toMatchObject({linked:true,proof:{method:'median'},raw:{readOnly:true,data:owner.data},scale:{min:null,max:null}});
    expect(owner.native).toEqual(owner.proof);
    expect(owner.data.slice(1).map(row=>row.slice(1))).toEqual(expected);
    await clickWorkspaceTab(page, owner.id);
    await waitForOwnerReady(page,{type:'heatmap',expectedTabId:owner.id,requireIdle:true,requirePublished:true});
    expect(await readNativeGroupedHeatmapScene(page)).toEqual({colors:receipt.graphs[owner.graphId].colors,
      rows:owner.data.slice(1).map(row=>row[0]),columns:owner.data[0].slice(1),range:[12.175,24.875]});
  }
});

for(const effect of ['row-label','column-label','exclusion']){
  test(`native grouped ${effect} source transaction desktop resave reimports both exact Heatmaps`,async({page})=>{
    test.setTimeout(90000);
    const fs=require('node:fs'),path=require('node:path'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
    const directory=seed&&path.join(path.dirname(seed),'grouped-source-effects-native-desktop');
    const fixture=directory&&path.join(directory,`${effect}-resaved.prism`);
    const {externalFixtureUnavailable}=require('../helpers/privateWitness');
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop grouped source transaction resave required.');
    const receipt=JSON.parse(fs.readFileSync(path.join(directory,`${effect}-oracle.json`),'utf8'));
    expect(require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex')).toBe(receipt.resavedSha256);
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    await waitForDocumentOpenComplete(page);
    const read=()=>page.evaluate(()=>{
      const tabs=Main.session.workspaceState.tabs;
      const source=tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey);
      return {source:source?.payload.data,exclusions:source?.payload.exclusions,
        canonical:source&&Main.session.linkedDatasetStore.get(source.datasetId).cells,
        results:tabs.filter(t=>t.prismBinding&&t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({
          id:t.id,graphId:t.prismBinding.graphId,data:t.payload.data,proof:t.dataBindings[0].computed,
          native:t.prismBinding.sourceComputation,raw:t.payload.dataViews.views.find(v=>v.id==='raw'),
          linked:source?.datasetId===t.datasetId,scale:t.payload.config.colors.scale}))};
    });
    await expect.poll(async()=>(await read()).results.length,{timeout:60000}).toBe(2);
    const state=await read();
    expect(state.exclusions).toEqual({rows:[],cols:[],cells:effect==='exclusion'?[[2,0]]:[]});
    if(effect==='row-label') expect(state.canonical[1][0]).toBe('early');
    if(effect==='column-label') expect(state.canonical[0].slice(1,9)).toEqual(Array(8).fill('control'));
    const values=[[12.125,12.975,16.375,21.495],[12.175,13.825,17.225,23.175],
      [12.375,14.675,18.075,24.825],[12.65,15.5375,19.775,24.875]];
    for(const owner of state.results){
      expect(owner).toMatchObject({linked:true,proof:{method:'median'},raw:{readOnly:true,data:owner.data},scale:{min:null,max:null}});
      expect(owner.native).toEqual(owner.proof);
      expect(owner.proof.mask.cells).toEqual(effect==='exclusion'?[[1,1]]:[]);
      expect(owner.data.slice(1).map(row=>row.slice(1))).toEqual(values);
      expect(owner.data[1][0]).toBe(owner.proof.rowLabelMode==='ordinal'?'1':effect==='row-label'?'early':'Baseline');
      expect(owner.data[0][1]).toBe(owner.proof.columnLabelMode==='ordinal'?'A':effect==='column-label'?'control':'Control - Low');
      await clickWorkspaceTab(page, owner.id);
      await waitForOwnerReady(page,{type:'heatmap',expectedTabId:owner.id,requireIdle:true,requirePublished:true});
      expect(await readNativeGroupedHeatmapScene(page)).toEqual({colors:receipt.graphs[owner.graphId].colors,
        rows:owner.data.slice(1).map(row=>row[0]),columns:owner.data[0].slice(1),range:[12.125,24.875]});
    }
  });
}

for(const effect of ['insert','delete']){
  test(`native grouped ${effect} structural transaction desktop resave reimports both Heatmaps`,async({page},testInfo)=>{
    test.setTimeout(90000);
    const fs=require('node:fs'),path=require('node:path'),seed=process.env.GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE;
    const directory=seed&&path.join(path.dirname(seed),'structural-export-v7-native');
    const fixture=directory&&path.join(directory,`${effect}-resaved.prism`);
    const {externalFixtureUnavailable}=require('../helpers/privateWitness');
    test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_HEATMAP_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Actual desktop structural transaction resave required.');
    const receipt=JSON.parse(fs.readFileSync(path.join(directory,`${effect}-oracle.json`),'utf8'));
    expect(require('node:crypto').createHash('sha256').update(fs.readFileSync(fixture)).digest('hex')).toBe(receipt.resavedSha256);
    await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
    await waitForDocumentOpenComplete(page);
    const read=()=>page.evaluate(()=>{
      const tabs=Main.session.workspaceState.tabs;
      const source=tabs.find(t=>t.dataBindings?.[0]?.groupedReductionOwnerKey);
      return {canonical:source&&Main.session.linkedDatasetStore.get(source.datasetId).cells,
        results:tabs.filter(t=>t.prismBinding&&t.dataBindings?.[0]?.computed?.kind==='grouped-cell-reduction').map(t=>({
          id:t.id,graphId:t.prismBinding.graphId,data:t.payload.data,proof:t.dataBindings[0].computed,
          native:t.prismBinding.sourceComputation,raw:t.payload.dataViews.views.find(v=>v.id==='raw'),
          linked:source?.datasetId===t.datasetId,scale:t.payload.config.colors.scale}))};
    });
    await expect.poll(async()=>(await read()).results.length,{timeout:60000}).toBe(2);
    const state=await read();
    const values=[[12.125,12.975,16.375,21.495],[12.175,13.825,17.225,23.175],
      [12.375,14.675,18.075,24.825],[12.65,15.5375,19.775,24.875]];
    const labels=['Baseline','Week 1','Week 2','Week 3'];
    values.splice(1,effect==='delete'?1:0,...(effect==='insert'?[[null,null,null,null]]:[]));
    labels.splice(1,effect==='delete'?1:0,...(effect==='insert'?['Condition 2']:[]));
    for(const owner of state.results){
      expect(owner).toMatchObject({linked:true,proof:{method:'median'},raw:{readOnly:true,data:owner.data},scale:{min:null,max:null}});
      expect(owner.native).toEqual(owner.proof);
      expect(owner.data.slice(1).map(row=>row.slice(1))).toEqual(values);
      expect(owner.data.slice(1).map(row=>row[0])).toEqual(owner.proof.rowLabelMode==='ordinal'?labels.map((_,i)=>String(i+1)):labels);
      const cells=receipt.graphs[owner.graphId];
      expect(cells.colors).toHaveLength(values.length*4);
      await clickWorkspaceTab(page, owner.id);
      await waitForOwnerReady(page,{type:'heatmap',expectedTabId:owner.id,requireIdle:true,requirePublished:true});
      expect(await readNativeGroupedHeatmapScene(page)).toEqual({colors:cells.colors,
        rows:owner.data.slice(1).map(row=>row[0]),columns:owner.data[0].slice(1),range:[12.125,24.875]});
      await captureGroupedHeatmapScene(page,testInfo,owner.graphId,'reimport');
    }
  });
}

test('native grouped Box source feeds ordinary linked median Heatmap through physical cells', async ({page},testInfo)=>{
  test.setTimeout(150000);
  const fixture = process.env.GRAPHITIX_PRISM_GROUPED_REDUCTION_FIXTURE;
  const { externalFixtureUnavailable } = require('../helpers/privateWitness');
  test.skip(externalFixtureUnavailable('GRAPHITIX_PRISM_GROUPED_REDUCTION_FIXTURE',fixture),'[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] External native grouped reduction witness required.');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>
    tab.type==='box' && tab.prismBinding && tab.dataBindings?.[0]?.projection).length),{timeout:60000}).toBe(1);
  let source=await page.evaluate(()=>Main.session.workspaceState.tabs.find(tab=>tab.type==='box' && tab.prismBinding).id);
  await clickWorkspaceTab(page, source);
  await waitForOwnerReady(page,{type:'box',expectedTabId:source,requireIdle:true,requirePublished:true});
  await activateToolbarSection(page,'box','Data');
  const create=page.locator('[data-grouped-reduction]:visible');
  await expect(create).toBeEnabled();
  await create.click();
  await expect.poll(async()=>(await active(page)).type).toBe('heatmap');
  let target=await active(page);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:target.id,requireIdle:true,requirePublished:true});
  const read=()=>page.evaluate(({source,target})=>{
    const session=Main.session,a=session.workspaceState.tabs.find(tab=>tab.id===source),b=session.workspaceState.tabs.find(tab=>tab.id===target);
    const record=session.linkedDatasetStore.get(a.datasetId),proof=b.dataBindings[0].computed;
    return {source:a.payload.data,sourceMask:a.payload.exclusions,result:b.payload.data,targetMask:b.payload.exclusions,
      proof,canonical:record.cells,revision:record.revision,linked:a.datasetId===b.datasetId};
  },{source,target:target.id});
  const before=await read();
  expect(before.linked).toBe(true);
  expect(before.result.slice(1).map(row=>row.slice(1))).toEqual([
    [12.125,12.975,16.375,21.495],[12.175,13.825,17.225,23.175],
    [12.375,14.675,18.075,24.825],[12.65,15.5375,19.775,24.875]
  ]);
  expect(before.proof.resultAxes.rows.map(row=>row.length)).toEqual([32,32,32,32]);
  expect(before.proof.resultAxes.columns.map(col=>col.length)).toEqual([32,32,32,32]);
  await clickWorkspaceTab(page, source);
  await waitForOwnerReady(page,{type:'box',expectedTabId:source,requireIdle:true,requirePublished:true});
  const bodyRow=await page.evaluate(()=>2-Number(Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSettings().fixedRowsTop||0));
  const cell=row=>page.locator(`#boxPage:not([hidden]) .ag-center-cols-container .ag-row[row-index="${row}"] .ag-cell[col-id="c0"]`);
  const exclude=async row=>{
    await cell(row).click();
    await cell(row).click({button:'right'});
    await page.getByText('Exclude selection from analysis',{exact:true}).filter({visible:true}).click();
  };
  await exclude(bodyRow);
  await exclude(bodyRow+1);
  const excluded=await read();
  expect(excluded.proof.mask.cells).toHaveLength(2);
  expect(excluded.proof.resultAxes).toEqual(before.proof.resultAxes);
  expect(excluded.canonical).toEqual(before.canonical);
  expect(excluded.result[1][1]).toBe(12.275);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect((await read()).proof.mask.cells).toHaveLength(1);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  expect(await read()).toEqual(before);
  await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(2,0,100,'edit'));
  const edited=await read();
  expect(edited.revision).toBe(before.revision+1);
  expect(edited.proof.resultAxes).toEqual(before.proof.resultAxes);
  expect(edited.result[1][1]).toBe(12.275);
  await clickWorkspaceTab(page, target.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:target.id,requireIdle:true,requirePublished:true});
  const archive=await buildWorkspaceArchive(page);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('projected-grouped-median.graph'),componentType:'heatmap'});
  await waitForDocumentOpenComplete(page);
  target=await active(page);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:target.id,requireIdle:true,requirePublished:true});
  source=await page.evaluate(key=>Main.session.workspaceState.tabs.find(tab=>tab.dataBindings?.[0]?.groupedReductionOwnerKey===key).id,edited.proof.sourceOwnerKey);
  await clickWorkspaceTab(page, source);
  await waitForOwnerReady(page,{type:'box',expectedTabId:source,requireIdle:true,requirePublished:true});
  expect(await read()).toEqual(edited);
  await clickWorkspaceTab(page, target.id);
  await waitForOwnerReady(page,{type:'heatmap',expectedTabId:target.id,requireIdle:true,requirePublished:true});
  expect(await read()).toEqual(edited);
});

async function journalRecords(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('graphitix-document-state', 2);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('canonical-journal', 'readonly');
      const read = transaction.objectStore('canonical-journal').getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
      transaction.oncomplete = () => db.close();
    };
  }));
}

async function retainOnlyJournal(page, storage) {
  if (storage === 'indexeddb') {
    const localJournalKey = await page.evaluate(() => window.Main.documentState.getRecoveryStorageKeys().local);
    await page.addInitScript(key => localStorage.removeItem(key), localJournalKey);
    await clearRecoverySnapshot(page, { clearCanonicalJournal: false });
    return;
  }
  await page.evaluate(async () => {
    window.Main.documentState.dispose();
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('graphitix-document-state', 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['snapshots', 'canonical-journal'], 'readwrite');
      tx.objectStore('snapshots').clear(); tx.objectStore('canonical-journal').clear();
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
}

for (const storage of ['local', 'indexeddb']) {
  test(`Prism ${storage} journal restores inserted observations and graph-local X identities`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.locator('#welcomeGraphFileInput').setInputFiles(require('path').join(__dirname,
      '../../__tests__/fixtures/prism-binary/v10/linked/testline.prism'));
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs
      .filter(tab => !tab.isWelcome && tab.datasetId && tab.prismBinding).length), { timeout: 60_000 }).toBe(2);
    const ids = await page.evaluate(() => Object.fromEntries(window.Main.session.workspaceState.tabs
      .filter(tab => !tab.isWelcome).map(tab => [tab.type, tab.id])));
    await clickWorkspaceTab(page, ids.line);
    await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
    await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.setDataAtCell(2, 0, 22, 'edit'), ids.line);
    await clickWorkspaceTab(page, ids.box);
    await waitForOwnerReady(page, { type: 'box', expectedTabId: ids.box, requireIdle: true });
    await page.evaluate(id => {
      const grid = Shared.hot.__tabTablePools.box.byTab[id].instance;
      grid.setDataAtCell(6, 0, 6.2, 'edit');
      grid.alter('insert_row_above', 2, 1, 'header-menu');
      window.Main.documentState.persistCanonicalJournalNow();
    }, ids.box);
    await expect.poll(async () => (await journalRecords(page)).find(record => record.kind === 'canonical-dataset')?.data.length,
      { timeout: 20_000 }).toBe(8);
    await retainOnlyJournal(page, storage);
    expect(await reloadAndAcceptRecovery(page)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs.filter(tab => tab.datasetId)
      .map(tab => tab.payload.data.length))).toEqual([8, 8]);
    const restored = await page.evaluate(() => {
      const tabs = window.Main.session.workspaceState.tabs;
      const line = tabs.find(tab => tab.type === 'line');
      const source = window.Main.session.linkedDatasetStore.get(line.datasetId);
      return { localX: Number(line.payload.data[3][0]), y: Number(line.payload.data[3][1]),
        last: Number(source.cells.at(-1)[0]), ids: source.rowIds, legend: line.payload.config.showLegend };
    });
    expect(restored).toEqual({ localX: 22, y: 4.3, last: 6.2, ids: [0, 1, 7, 2, 3, 4, 5, 6], legend: false });
  });
  test(`linked ${storage} journal restores one source and independent graph settings`, async ({ page }) => {
    test.setTimeout(120_000);
    await clearRecoverySnapshot(page);
    await openComponentFromWelcome(page, getComponentByType('box'), { first: true, loadExample: true });
    const source = await active(page);
    const target = await link(page, source.id, 'box');
    const originalType = await page.locator('#boxGraphType').inputValue();
    const variant = await page.locator('#boxGraphType option').evaluateAll(options =>
      options.find(option => /violin/i.test(option.textContent)).value);
    await page.locator('#boxGraphType').selectOption(variant);
    await clickWorkspaceTab(page, source.id);
    await waitForOwnerReady(page, { type: 'box', expectedTabId: source.id });
    await page.evaluate(() => {
      const tab = window.Main.session.getActiveTab();
      Shared.hot.__tabTablePools.box.byTab[tab.id].instance.setDataAtCell(1, 0, 88, 'edit');
    });
    await expect.poll(async () => {
      const records = await journalRecords(page);
      const meta = records.find(record => record.kind === 'canonical-journal');
      return records.find(record => record.kind === 'canonical-dataset'
        && record.revision === meta?.datasets?.[0]?.revision)?.data?.[1]?.[0];
    }).toBe(88);
    const journal = await page.evaluate(() => {
      window.Main.documentState.persistCanonicalJournalNow();
      return JSON.parse(localStorage.getItem(window.Main.documentState.getRecoveryStorageKeys().local));
    });
    expect(journal.datasets).toHaveLength(1);
    expect(journal.tabs.filter(tab => tab.datasetId)).toHaveLength(2);
    expect(journal.tabs.every(tab => tab.payload.data === null)).toBe(true);
    await retainOnlyJournal(page, storage);
    expect(await reloadAndAcceptRecovery(page)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.Main?.session?.workspaceState.tabs
      .filter(tab => tab.datasetId).map(tab => Number(tab.payload.data[1][0])))).toEqual([88, 88]);
    const restored = await page.evaluate(() => window.Main.session.workspaceState.tabs
      .filter(tab => tab.datasetId).map(tab => ({ id: tab.id, graphType: tab.payload.config.graphType })));
    expect(restored.map(tab => tab.graphType)).toEqual([originalType, variant]);
    for (const tab of restored) {
      await clickWorkspaceTab(page, tab.id);
      await waitForOwnerReady(page, { type: 'box', expectedTabId: tab.id });
      await expect(page.locator('#boxGraphType')).toHaveValue(tab.graphType);
      expect(await page.evaluate(() => {
        const owner = window.Main.session.getActiveTab();
        return Number(Shared.hot.__tabTablePools.box.byTab[owner.id].instance.getSourceData()[1][0]);
      })).toBe(88);
    }
    expect(target.id).not.toBe(source.id);
  });
}

test('single-tab Save retains unsaved shared owners and rejects coverage overtaken by an edit', async ({ page }) => {
  test.setTimeout(120_000);
  await openComponentFromWelcome(page, getComponentByType('box'), { first: true, loadExample: true });
  const source = await active(page);
  await link(page, source.id, 'box');
  const result = await page.evaluate(async sourceId => {
    const session = window.Main.session, actions = window.Main.sessionActions;
    const context = window.Main.tabs.getSessionActionsContext();
    const saved = [];
    let editDuringWrite = false;
    Shared.fileIO.saveGraphFileAs = async options => {
      const blob = await options.getPayload();
      const parsed = await Shared.graphArchive.parseFile(blob);
      saved.push(parsed.session.tabs.map(tab => Number(tab.payload.data[1][0])));
      if (editDuringWrite) {
        const active = session.getActiveTab();
        Shared.hot.__tabTablePools.box.byTab[active.id].instance.setDataAtCell(1, 0, 99, 'edit');
      }
      options.setFileName(options.fileName);
      return { status: 'saved' };
    };
    await actions.saveWorkspaceArchiveWithScope(context, { scope: 'workspace', forcePicker: true });
    const owner = session.getActiveTab();
    Shared.hot.__tabTablePools.box.byTab[owner.id].instance.setDataAtCell(1, 0, 77, 'edit');
    await actions.saveWorkspaceArchiveWithScope(context, { scope: 'tab', targetTabId: owner.id, forcePicker: true });
    const afterOne = { dirty: session.workspaceState.sessionUserDirty,
      otherDirty: session.isTabUserModified(sourceId), ownerDirty: session.isTabUserModified(owner) };
    editDuringWrite = true;
    await actions.saveWorkspaceArchiveWithScope(context, { scope: 'workspace', forcePicker: true });
    return { afterOne, dirtyAfterRace: session.workspaceState.sessionUserDirty, saved };
  }, source.id);
  expect(result.afterOne).toEqual({ dirty: true, otherDirty: true, ownerDirty: false });
  expect(result.saved.slice(1)).toEqual([[77], [77, 77]]);
  expect(result.dirtyAfterRace).toBe(true);
});

test('linked row history crosses components and unsupported column changes remain atomic', async ({ page }) => {
  test.setTimeout(120_000);
  await openComponentFromWelcome(page, getComponentByType('box'), { first: true, loadExample: true });
  const source = await active(page);
  const target = await link(page, source.id, 'heatmap');
  await clickWorkspaceTab(page, source.id);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: source.id });
  const before = await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    const grid = Shared.hot.__tabTablePools.box.byTab[tab.id].instance;
    const data = window.Main.session.linkedDatasetStore.snapshot(tab.datasetId).data;
    const rows = grid.alter('insert_row_above', 1, 1, 'row-header-menu');
    const afterRows = window.Main.session.linkedDatasetStore.get(tab.datasetId);
    grid.alter('insert_col_left', 1, 1, 'column-header-menu');
    const afterColumns = window.Main.session.linkedDatasetStore.get(tab.datasetId);
    return { data, rows, blockedColumn: afterRows === afterColumns };
  });
  await clickWorkspaceTab(page, target.id);
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: target.id });
  const history = await page.evaluate(() => {
    const session = window.Main.session, owner = session.getActiveTab();
    const grid = Shared.hot.__tabTablePools.heatmap.byTab[owner.id].instance;
    const after = session.linkedDatasetStore.snapshot(owner.datasetId).data;
    grid.undo();
    const undone = session.linkedDatasetStore.snapshot(owner.datasetId).data;
    grid.redo();
    return { after, undone, redone: session.linkedDatasetStore.snapshot(owner.datasetId).data,
      type: session.getActiveTab().type };
  });
  expect(history.undone).toEqual(before.data);
  expect(history.after.length).toBe(before.data.length + 1);
  expect(before.blockedColumn).toBe(true);
  expect(history.after[0].length).toBe(before.data[0].length);
  expect(history.redone).toEqual(history.after);
  expect(history.type).toBe('heatmap');
});

test('unlinking a middle member preserves group order, data and archive reopen', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await openComponentFromWelcome(page, getComponentByType('box'), { first: true, loadExample: true });
  const source = await active(page);
  const middle = await link(page, source.id, 'box');
  const last = await link(page, middle.id, 'box');
  await clickWorkspaceTab(page, middle.id, { button: 'right' });
  await page.locator('#tabContextUnlink').click();
  expect(await page.evaluate(() => window.Main.session.linkedDatasetStore.validateTabs(window.Main.session.workspaceState.tabs))).toBe(true);
  const before = await page.evaluate(id => window.Main.session.workspaceState.tabs.find(t => t.id === id).payload.data[1][0], middle.id);
  await clickWorkspaceTab(page, source.id);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: source.id });
  await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    Shared.hot.__tabTablePools.box.byTab[tab.id].instance.setDataAtCell(1, 0, 123, 'edit');
  });
  await clickWorkspaceTab(page, last.id);
  await waitForOwnerReady(page, { type: 'box', expectedTabId: last.id });
  expect(await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return Shared.hot.__tabTablePools.box.byTab[tab.id].instance.getSourceData()[1][0];
  })).toBe(123);
  expect(await page.evaluate(id => window.Main.session.workspaceState.tabs.find(t => t.id === id).payload.data[1][0], middle.id)).toBe(before);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', useWorker: false });
  const parsed = await parseWorkspaceArchive(page, archive.base64);
  const sourceRevision = await page.evaluate(id => {
    const tab = window.Main.session.workspaceState.tabs.find(t => t.id === id);
    return window.Main.session.linkedDatasetStore.get(tab.datasetId).revision;
  }, source.id);
  expect(sourceRevision).toBeGreaterThan(0);
  expect(parsed.session.tabs.filter(t => t.datasetId)).toHaveLength(2);
  expect(parsed.session.tabs.filter(t => t.datasetId).map(t => t.linkedSourceRevision)).toEqual([sourceRevision, sourceRevision]);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('linked.graph'), componentType: 'box' });
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.documentOperation)).toBeNull();
  expect(await page.evaluate(() => window.Main.session.linkedDatasetStore.validateTabs(window.Main.session.workspaceState.tabs))).toBe(true);
  expect(await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(t => t.datasetId).map(t => Number(t.payload.data[1][0])))).toEqual([123, 123]);
  expect(await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(t => t.datasetId).map(t => ({
    canonical: window.Main.session.linkedDatasetStore.get(t.datasetId).revision,
    applied: t.linkedDatasetRevision, saved: t.savedDatasetRevision
  })))).toEqual(Array.from({ length: 2 }, () => ({ canonical: sourceRevision, applied: sourceRevision, saved: sourceRevision })));
});

test('palette undo does not resurrect shared source observations', async ({page},testInfo)=>{
  test.setTimeout(120_000);
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true,loadExample:true});
  const a=await active(page), b=await link(page,a.id,'box');
  const activate=async owner=>{
    await clickWorkspaceTab(page, owner.id);
    await waitForOwnerReady(page,{type:'box',expectedTabId:owner.id,requireIdle:true});
  };
  await activate(b);
  const witness=await page.evaluate(()=>{
    const tab=window.Main.session.getActiveTab(), grid=Shared.hot.__tabTablePools.box.byTab[tab.id].instance;
    const source=window.Main.session.linkedDatasetStore.snapshot(tab.datasetId).data;
    const row=1,col=0,original=source[row][col],edited=Number(original)+123;
    grid.setDataAtCell(row,col,edited,'edit');
    return {row,col,original,edited};
  });
  const read=()=>page.evaluate(({row,col})=>{
    const tab=window.Main.session.getActiveTab(), grid=Shared.hot.__tabTablePools.box.byTab[tab.id].instance;
    return {active:tab.id,source:window.Main.session.linkedDatasetStore.snapshot(tab.datasetId).data[row][col],payload:tab.payload.data[row][col],grid:grid.getSourceData()[row][col],scheme:tab.payload.config.colorScheme,history:Shared.undoManager.getTabHistoryInfo({tabId:tab.id})};
  },witness);
  await activate(a);
  const before=await read();
  const picker=page.locator('#boxPage:not([hidden]) .color-scheme-picker');
  await picker.locator('[data-color-scheme-toggle="1"]').click();
  await picker.locator('[data-scheme-id="colorblind-8"]').click();
  await waitForOwnerReady(page,{type:'box',expectedTabId:a.id,requireIdle:true});
  const afterPalette=await read();
  expect(afterPalette.scheme).toBe('colorblind-8');
  expect(afterPalette.source).toBe(witness.edited);
  await activate(b);
  await page.evaluate(()=>Shared.undoManager.undo());
  const afterSharedUndo=await read();
  expect(afterSharedUndo.source).toBe(witness.original);
  await activate(a);
  const beforePaletteUndo=await read();
  expect(beforePaletteUndo.grid).toBe(witness.original);
  await page.evaluate(()=>Shared.undoManager.undo());
  const afterPaletteUndo=await read();
  expect(afterPaletteUndo.scheme).toBe(before.scheme);
  expect(afterPaletteUndo.source).toBe(witness.original);
  expect(afterPaletteUndo.grid).toBe(witness.original);
  expect(afterPaletteUndo.payload).toBe(witness.original);
  // Shared redo is chronologically earlier than the palette redo.
  await activate(b);
  await page.evaluate(() => Shared.undoManager.redo());
  expect((await read()).source).toBe(witness.edited);
  await activate(a);
  await page.evaluate(() => Shared.undoManager.redo());
  const redone = await read();
  expect(redone.scheme).toBe('colorblind-8');
  expect(redone.source).toBe(witness.edited);
  expect(redone.grid).toBe(witness.edited);
  expect(redone.payload).toBe(witness.edited);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', useWorker: false });
  const parsed = await parseWorkspaceArchive(page, archive.base64);
  expect(parsed.session.tabs.filter(tab => tab.datasetId).map(tab => tab.payload.data[witness.row][witness.col]))
    .toEqual([witness.edited, witness.edited]);
});

test('mapped Raw clipboard move composes shared and local cells across linked owners',async ({page},testInfo)=>{
  test.setTimeout(120_000);
  await page.locator('#welcomeGraphFileInput').setInputFiles(require('path').join(__dirname,
    '../../__tests__/fixtures/prism-binary/v10/linked/testline.prism'));
  await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>tab.datasetId&&tab.prismBinding).length),{timeout:60_000}).toBe(2);
  const ids=await page.evaluate(()=>Object.fromEntries(Main.session.workspaceState.tabs.filter(tab=>tab.datasetId).map(tab=>[tab.type,tab.id])));
  const activate=async type=>{
    await clickWorkspaceTab(page, ids[type]);
    await waitForOwnerReady(page,{type,expectedTabId:ids[type],requireIdle:true,requirePublished:true});
  };
  await activate('line');
  const read=()=>page.evaluate(({line,box})=>{
    const tabs=Main.session.workspaceState.tabs;
    const owner=tabs.find(tab=>tab.id===line),peer=tabs.find(tab=>tab.id===box);
    const source=Main.session.linkedDatasetStore.get(owner.datasetId);
    return {cells:source.cells,rows:source.rowIds,columns:source.columnIds,
      line:owner.payload.data,box:Shared.linkedDatasets.projectPayload(peer.payload,source.cells,{binding:peer.dataBindings[0]}).data,
      local:owner.dataBindings[0].projection.local,history:Shared.undoManager.getTabHistoryInfo(owner).pointer};
  },ids);
  const from=await page.evaluate(()=>{
    const owner=Main.session.getActiveTab();
    const projection=owner.dataBindings[0].projection;
    const row=1;
    if(projection.cells[row][0]!==null||!Number.isInteger(projection.cells[row][1]))throw new Error('Expected local X and mapped Y');
    return {row,col:0};
  });
  const firstCell=page.locator('#lineHot .ag-pinned-left-cols-container [row-index="0"] [col-id="c0"]');
  await firstCell.dblclick();
  const editor=firstCell.locator('input');
  await editor.fill('22');
  await editor.press('Enter');
  await waitForOwnerReady(page,{type:'line',expectedTabId:ids.line,requireIdle:true});
  const before=await read();
  expect(before.line[from.row][from.col]).toBe('22');
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__mixedCutText=text;}}});
  });
  const lastCell=page.locator('#lineHot .ag-center-cols-container [row-index="0"] [col-id="c1"]');
  await expect(firstCell).toBeVisible();
  await expect(lastCell).toBeVisible();
  const start=await firstCell.boundingBox(),end=await lastCell.boundingBox();
  await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
  await page.mouse.down();
  await page.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:8});
  await page.mouse.up();
  expect(await page.evaluate(()=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).getSelectedLast())).toEqual([1,0,1,1]);
  await page.keyboard.press('Control+x');
  await expect.poll(()=>page.evaluate(()=>window.__mixedCutText)).toBe(before.line[from.row].slice(0,2).join('\t'));
  await waitForOwnerReady(page,{type:'line',expectedTabId:ids.line,requireIdle:true});
  const cut=await read();
  expect(cut.line[from.row].slice(0,2)).toEqual(['','']);
  expect(cut.history).toBe(before.history+1);
  const target=page.locator('#lineHot .ag-pinned-left-cols-container [row-index="1"] [col-id="c0"]');
  await target.click();
  await page.evaluate(()=>{
    const owner=Main.session.getActiveTab();
    const transfer=new DataTransfer();
    transfer.setData('text/plain',window.__mixedCutText);
    const event=new Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(event,'clipboardData',{value:transfer});
    Shared.hot.__tabTablePools.line.byTab[owner.id].container.dispatchEvent(event);
  });
  await waitForOwnerReady(page,{type:'line',expectedTabId:ids.line,requireIdle:true});
  const moved=await read();
  expect(moved.line[2].slice(0,2)).toEqual(before.line[1].slice(0,2));
  expect(moved.history).toBe(cut.history);
  await activate('box');
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await waitForOwnerReady(page,{type:'box',expectedTabId:ids.box,requireIdle:true});
  expect(await read()).toEqual(before);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await waitForOwnerReady(page,{type:'box',expectedTabId:ids.box,requireIdle:true});
  expect(await read()).toEqual(moved);
  await activate('line');
  const archive=await buildWorkspaceArchive(page,{scope:'workspace'});
  const parsed=await parseWorkspaceArchive(page,archive.base64);
  expect(parsed.session.tabs.filter(tab=>tab.datasetId)).toHaveLength(2);
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('mixed-linked-move.graph'),componentType:'line'});
  await waitForDocumentOpenComplete(page);
  const reopened=await page.evaluate(()=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.type==='line');
    const record=Main.session.linkedDatasetStore.get(tab.datasetId);
    return {line:tab.payload.data,cells:record.cells,local:tab.dataBindings[0].projection.local};
  });
  expect(reopened).toEqual({line:moved.line,cells:moved.cells,local:moved.local});
});

test('raw grouped Scatter linked column history preserves occurrence typography and source identity', async ({page},testInfo)=>{
  test.setTimeout(180_000);
  const type='scatter';
  await openComponentFromWelcome(page,getComponentByType(type),{first:true,loadExample:true});
  let a=await active(page);
  await selectReplicateMode(page,type,'grouped');
  await clickExampleButton(page,type);
  const ready=id=>waitForOwnerReady(page,{type,expectedTabId:id,requireIdle:true,requirePublished:true});
  await ready(a.id);
  let b=await link(page,a.id,type);
  const root=page.locator('#scatterPage:not([hidden])');
  const labels=root.locator('[data-legend-viewport-content="true"] > text');
  const activate=async id=>{
    await clickWorkspaceTab(page, id);
    await ready(id);
  };
  const author=async (id,size)=>{
    await activate(id);
    const palette=root.locator('.color-scheme-picker');
    await palette.locator('[data-color-scheme-toggle="1"]').click();
    await palette.locator('[data-scheme-id="colorblind-8"]').click();
    await ready(id);
    const show=root.locator('#scatterShowLegend');
    if(!await show.isChecked()){
      const options=root.locator('.resizer-options-summary');
      if(!await show.isVisible()) await options.click();
      await show.check();
      if(await show.isVisible()) await options.click();
      await ready(id);
    }
    expect(await labels.count()).toBeGreaterThan(1);
    await labels.first().click();
    const panel=page.locator('.font-controls-panel[data-open="1"]');
    await panel.locator('.font-controls-panel__field--scope select').selectOption('selection');
    const field=panel.locator('input[aria-label="Font size"]');
    await field.fill(String(size));
    await field.dispatchEvent('change');
    await page.keyboard.press('Escape');
    await ready(id);
    const {details:text}=await legendEntriesControls(page,type);
    await text.locator('[data-legend-text-occurrence] [data-legend-text-mode]').first().selectOption(id===a.id?'custom':'source');
    await ready(id);
    const keys=await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey));
    expect(keys.every(key=>key?.startsWith('legend-occurrence:'))).toBe(true);
    return keys;
  };
  const keysA=await author(a.id,25);
  const keysB=await author(b.id,37);
  expect(keysA).toEqual(keysB);
  await activate(a.id);
  const snapshot=()=>page.evaluate(({a,b})=>{
    const tabs=[a,b].map(id=>Main.session.workspaceState.tabs.find(tab=>tab.id===id));
    const source=Main.session.linkedDatasetStore.get(tabs[0].datasetId);
    return {columns:source.columnIds,cells:source.cells,owners:tabs.map(tab=>{
      const c=tab.payload.config;
      return {labels:c.groupLabels,fonts:c.fontStyles,text:c.legendText,membership:c.legendMembership,
        colors:c.labelColors,shapes:c.labelShapes,styles:c.labelStyles};
    })};
  },{a:a.id,b:b.id});
  const before=await snapshot();
  const roles=await page.evaluate(()=>{
    const c=Main.session.getActiveTab().payload.config;
    return {span:c.replicates,prefix:1+(c.xReplicates?c.replicates:1)};
  });
  expect(parseFloat(before.owners[0].fonts[keysA[0]].fontSize)).toBe(25);
  expect(parseFloat(before.owners[1].fonts[keysB[0]].fontSize)).toBe(37);
  const alter=(action,index,amount)=>page.evaluate(({action,index,amount})=>
    Shared.hot.getOwnedTable(Main.session.getActiveTab()).alter(action,index,amount,'header-menu'),{action,index,amount});
  const customLabel=await labels.first().textContent();
  await page.evaluate(({prefix})=>Shared.hot.getOwnedTable(Main.session.getActiveTab()).setDataAtCell(0,prefix,'Renamed response','edit'),roles);
  await ready(a.id);
  const renamed=await snapshot();
  expect(renamed.columns).toEqual(before.columns);
  for(let i=0;i<2;i++){
    expect(renamed.owners[i].labels).toEqual(['Renamed response',...before.owners[i].labels.slice(1)]);
    expect(renamed.owners[i].fonts).toEqual(before.owners[i].fonts);
    expect(renamed.owners[i].text).toEqual(before.owners[i].text);
  }
  expect(await labels.first().textContent()).toBe(customLabel);
  await activate(b.id);
  expect(await labels.first().textContent()).toBe('Renamed response');
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready(b.id);
  expect(await snapshot()).toEqual(before);
  await activate(a.id);
  // A dependent refusal must precede any source/editor publication.
  const refused=await page.evaluate(({peer,prefix,span})=>{
    const component=Components.scatter, original=component.planLinkedColumnTransform;
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.id===peer);
    const source=Main.session.linkedDatasetStore.get(tab.datasetId);
    const owner=Main.session.getActiveTab(), table=Shared.hot.getOwnedTable(owner);
    const previous=JSON.stringify(table.getData());
    let visited=false;
    component.planLinkedColumnTransform=function(payload,...args){
      if(payload.config===tab.payload.config){visited=true;return null;}
      return original.call(this,payload,...args);
    };
    try{
      const accepted=table.alter('remove_col',prefix,span,'header-menu');
      return {accepted,visited,sourceUnchanged:Main.session.linkedDatasetStore.get(tab.datasetId)===source,
        tableUnchanged:JSON.stringify(table.getData())===previous};
    }finally{component.planLinkedColumnTransform=original;}
  },{peer:b.id,...roles});
  expect(refused).toEqual({accepted:false,visited:true,sourceUnchanged:true,tableUnchanged:true});
  expect(await snapshot()).toEqual(before);
  // The actual editor must refuse a partial block without changing any owner.
  expect(await alter('remove_col',roles.prefix,1)).toBe(false);
  expect(await snapshot()).toEqual(before);
  const reorder=()=>page.evaluate(({prefix,span})=>{
    const hot=Shared.hot.getOwnedTable(Main.session.getActiveTab());
    const order=Array.from({length:hot.countCols()},(_,i)=>i);
    order.splice(prefix,span*2,...order.slice(prefix+span,prefix+span*2),...order.slice(prefix,prefix+span));
    return hot.applyColumnOrder(order);
  },roles);
  expect(await reorder()).toBe(true);
  await ready(a.id);
  const swapped=await snapshot();
  expect(swapped.columns).toEqual([...before.columns.slice(0,roles.prefix),
    ...before.columns.slice(roles.prefix+roles.span,roles.prefix+roles.span*2),
    ...before.columns.slice(roles.prefix,roles.prefix+roles.span),...before.columns.slice(roles.prefix+roles.span*2)]);
  for(let i=0;i<2;i++){
    expect(swapped.owners[i].labels).toEqual([before.owners[i].labels[1],before.owners[i].labels[0],...before.owners[i].labels.slice(2)]);
    expect(swapped.owners[i].fonts).toEqual(before.owners[i].fonts);
    expect(swapped.owners[i].text).toEqual(before.owners[i].text);
  }
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual([keysA[1],keysA[0],...keysA.slice(2)]);
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready(a.id);
  expect(await snapshot()).toEqual(before);
  expect(await alter('insert_col_left',roles.prefix,roles.span)).toBe(true);
  await ready(a.id);
  const inserted=await snapshot();
  expect(inserted.columns.length).toBe(before.columns.length+roles.span);
  expect(inserted.columns.filter(id=>before.columns.includes(id))).toEqual(before.columns);
  expect(inserted.owners[0].labels.slice(1)).toEqual(before.owners[0].labels);
  expect(inserted.owners[1].labels.slice(1)).toEqual(before.owners[1].labels);
  expect(inserted.owners.map(owner=>owner.fonts)).toEqual(before.owners.map(owner=>owner.fonts));
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready(a.id);
  expect(await snapshot()).toEqual(before);
  expect(await alter('remove_col',roles.prefix,roles.span)).toBe(true);
  await ready(a.id);
  const removed=await snapshot();
  expect(removed.columns).toEqual(before.columns.filter((_,i)=>i<roles.prefix||i>=roles.prefix+roles.span));
  for(let i=0;i<2;i++){
    expect(removed.owners[i].labels).toEqual(before.owners[i].labels.slice(1));
    expect(removed.owners[i].fonts).toEqual(before.owners[i].fonts);
    expect(removed.owners[i].text).toEqual(before.owners[i].text);
    expect(removed.owners[i].membership).toEqual(before.owners[i].membership);
  }
  await expect(labels).toHaveCount(keysA.length-1);
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual(keysA.slice(1));
  await activate(b.id);
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual(keysB.slice(1));
  expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
  await ready(b.id);
  expect(await snapshot()).toEqual(before);
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual(keysB);
  expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
  await ready(b.id);
  expect(await snapshot()).toEqual(removed);
  const archive=await buildWorkspaceArchive(page,{scope:'workspace',useWorker:false});
  await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath('raw-scatter-linked.graph'),componentType:type});
  await waitForDocumentOpenComplete(page);
  const restored=await page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>tab.type==='scatter')
    .map(tab=>({id:tab.id,title:tab.title})));
  expect(restored.map(tab=>tab.title).sort()).toEqual([a.title,b.title].sort());
  a=restored.find(tab=>tab.title===a.title);
  b=restored.find(tab=>tab.title===b.title);
  expect((await active(page)).id).toBe(b.id);
  await ready(b.id);
  expect(await snapshot()).toEqual(removed);
  await activate(a.id);
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual(keysA.slice(1));
  // Simulate an old archive with an unbound positional override on the peer.
  // The slot cannot prove a physical series identity, even if its label matches.
  expect(await page.evaluate(id=>{
    const tab=Main.session.workspaceState.tabs.find(tab=>tab.id===id);
    const fontStyles={...tab.payload.config.fontStyles,'legend-0':{fontSize:'19px'}};
    return Main.session.commitTabPayload(tab,{...tab.payload,config:{...tab.payload.config,fontStyles}},
      {reason:'legacy-typography-fixture',projectAcceptedOwner:()=>Shared.workspaceTabs.projectAcceptedFontStyles(tab,fontStyles)});
  },b.id)).toBe(true);
  const legacy=await snapshot();
  expect(legacy.owners[1].fonts['legend-0']).toEqual({fontSize:'19px'});
  expect(await alter('remove_col',roles.prefix,roles.span)).toBe(false);
  expect(await snapshot()).toEqual(legacy);
  await activate(b.id);
  expect(await alter('remove_col',roles.prefix,roles.span)).toBe(false);
  expect(await snapshot()).toEqual(legacy);
});

test('linked duplicate Line identities persist in the incremental durable journal after a column deletion', async ({ page }) => {
  test.setTimeout(150_000);
  await openComponentFromWelcome(page, getComponentByType('line'), { first: true, loadExample: true });
  const a = await active(page);
  await page.evaluate(() => {
    const grid = window.Components.line.getHot();
    grid.setDataAtCell(0, 1, 'Response', 'edit');
    grid.setDataAtCell(0, 2, 'Response', 'edit');
  });
  await waitForOwnerReady(page, { type: 'line', expectedTabId: a.id, requireIdle: true });
  const b = await link(page, a.id, 'line');
  const activate = async owner => {
    await clickWorkspaceTab(page, owner.id);
    await waitForOwnerReady(page, { type:'line', expectedTabId:owner.id, requireIdle:true });
  };
  const picker = page.locator('#linePage:not([hidden]) .color-scheme-picker');
  await picker.locator('[data-color-scheme-toggle="1"]').click();
  await picker.locator('[data-scheme-id="colorblind-8"]').click();
  await waitForOwnerReady(page, {type:'line', expectedTabId:b.id,requireIdle:true});
  const root=page.locator('#linePage:not([hidden])');
  const labels=root.locator('[data-legend-viewport-content="true"] > text');
  const typography=async owner=>{
    await activate(owner);
    const show=root.locator('#lineShowLegend');
    if(!await show.isChecked()){
      const options=root.locator('.resizer-options-summary');
      if(!await show.isVisible()) await options.click();
      await show.check();
      if(await show.isVisible()) await options.click();
      await waitForOwnerReady(page,{type:'line',expectedTabId:owner.id,requireIdle:true});
    }
    await expect(labels).toHaveCount(4);
    expect(await labels.nth(0).textContent()).toBe('Response');
    expect(await labels.nth(1).textContent()).toBe('Response');
    for(let i=0;i<2;i++){
      await labels.nth(i).click();
      const panel=page.locator('.font-controls-panel[data-open="1"]');
      await panel.locator('.font-controls-panel__field--scope select').selectOption('selection');
      const size=panel.locator('input[aria-label="Font size"]');
      await size.fill(String((owner.id===a.id?17:23)+12*i));
      await size.dispatchEvent('change');
      await page.keyboard.press('Escape');
      await waitForOwnerReady(page,{type:'line',expectedTabId:owner.id,requireIdle:true});
    }
    return labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey));
  };
  const keysA=await typography(a), keysB=await typography(b);
  expect(keysA).toEqual(keysB);
  expect(keysA[0]).toMatch(/^legend-occurrence:/);
  expect(keysA[1]).toMatch(/^legend-occurrence:/);
  expect(keysA[0]).not.toBe(keysA[1]);
  await activate(a);
  const witness = () => page.evaluate(({a,b}) => {
    const session = window.Main.session, owners = [a,b].map(id=>session.workspaceState.tabs.find(tab=>tab.id===id));
    const source = session.linkedDatasetStore.get(owners[0].datasetId);
    return { revision:session.workspaceState.sessionRevision, sourceRevision:source.revision, columnIds:source.columnIds,
      owners:owners.map(tab=>({id:tab.id, colors:tab.payload.config.labelColors, labels:tab.payload.config.groupLabels,
        scheme:tab.payload.config.colorScheme,fonts:tab.payload.config.fontStyles})) };
  }, {a:a.id,b:b.id});
  const before = await witness();
  expect(before.owners[0].colors['group:0']).not.toBe(before.owners[0].colors['group:1']);
  expect(before.owners[1].colors['group:0']).not.toBe(before.owners[1].colors['group:1']);
  await expect.poll(async()=> (await journalRecords(page)).filter(r=>r.kind==='canonical-tab'&&[a.id,b.id].includes(r.id)).length).toBe(2);
  await expect.poll(async()=> (await journalRecords(page)).find(r=>r.kind==='canonical-tab'&&r.id===b.id)?.payload.config.labelColors).toEqual(before.owners[1].colors);
  await page.evaluate(()=>window.Components.line.getHot().alter('remove_col',1,1,'header-menu'));
  await waitForOwnerReady(page, {type:'line', expectedTabId:a.id,requireIdle:true});
  const after = await witness();
  expect(after.columnIds).toEqual(before.columnIds.filter((_,index)=>index!==1));
  for (const [index, owner] of after.owners.entries()) {
    expect(owner.colors['group:0']).toBe(before.owners[index].colors['group:1']);
    expect(owner.scheme).toBe(before.owners[index].scheme);
    expect(owner.fonts).toEqual(before.owners[index].fonts);
  }
  await expect(labels).toHaveCount(3);
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual(keysA.slice(1));
  await expect.poll(async()=> (await journalRecords(page)).find(r=>r.kind==='canonical-journal')?.revision,
    {timeout:20_000}).toBeGreaterThanOrEqual(after.revision);
  const assertJournal = async snapshot => {
    await expect.poll(async () => {
      const records = await journalRecords(page);
      const revision = records.find(r => r.kind === 'canonical-journal')?.revision;
      if (revision < snapshot.revision) return null;
      return snapshot.owners.map(owner =>
        ({colors:records.find(r=>r.kind==='canonical-tab'&&r.id===owner.id)?.payload.config.labelColors,
          fonts:records.find(r=>r.kind==='canonical-tab'&&r.id===owner.id)?.payload.config.fontStyles}));
    }).toEqual(snapshot.owners.map(({colors,fonts})=>({colors,fonts})));
  };
  await assertJournal(after);
  await activate(b);
  await page.evaluate(() => Shared.undoManager.undo());
  await waitForOwnerReady(page, {type:'line', expectedTabId:b.id,requireIdle:true});
  const undone = await witness();
  expect(undone.columnIds).toEqual(before.columnIds);
  expect(undone.owners).toEqual(before.owners);
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual(keysB);
  await assertJournal(undone);
  await page.evaluate(() => Shared.undoManager.redo());
  await waitForOwnerReady(page, {type:'line', expectedTabId:b.id,requireIdle:true});
  const redone = await witness();
  expect(redone.columnIds).toEqual(after.columnIds);
  expect(redone.owners).toEqual(after.owners);
  await expect(labels).toHaveCount(3);
  expect(await labels.evaluateAll(nodes=>nodes.map(node=>node.dataset.fontKey))).toEqual(keysB.slice(1));
  await assertJournal(redone);
  await retainOnlyJournal(page,'indexeddb');
  expect(await reloadAndAcceptRecovery(page)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.datasetId).length)).toBe(2);
  const reopened = await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.datasetId)
    .map(t=>({colors:t.payload.config.labelColors,scheme:t.payload.config.colorScheme,fonts:t.payload.config.fontStyles,
      sourceRevision:window.Main.session.linkedDatasetStore.get(t.datasetId).revision,
      appliedRevision:t.linkedDatasetRevision})));
  expect(redone.sourceRevision).toBeGreaterThan(before.sourceRevision);
  expect(reopened).toEqual(after.owners.map(({colors,scheme,fonts})=>({colors,scheme,fonts,
    sourceRevision:redone.sourceRevision, appliedRevision:redone.sourceRevision})));
});


for (const storage of ['local', 'indexeddb']) {
  test(`linked inactive derived view survives ${storage} journal recovery`, async ({ page }) => {
    test.setTimeout(120_000);
    await openComponentFromWelcome(page, getComponentByType('box'), {first:true,loadExample:true});
    const a = await active(page);
    const b = await link(page, a.id, 'heatmap');
    const activate = async owner => {
      await clickWorkspaceTab(page, owner.id);
      await waitForOwnerReady(page, {type:owner.type || 'heatmap',expectedTabId:owner.id,requireIdle:true});
    };
    await page.evaluate(() => Shared.workspaceToolbar.activateSection('heatmap','Data'));
    await page.locator('.workspace-toolbar:visible').getByRole('button', { name: 'Transform', exact: true }).click();
    await page.locator('#heatmapTransformCenterRowsMean').click();
    await waitForOwnerReady(page, {type:'heatmap',expectedTabId:b.id,requireIdle:true});
    const derived = await page.evaluate(() => {
      const manager = window.Components.heatmap.__getState().hot.__heatmapDataViewsManager;
      const snapshot = manager.serialize({includeData:true});
      return {view:snapshot.views.find(view=>view.id===snapshot.activeViewId), raw:snapshot.views.find(view=>view.id==='raw').data};
    });
    expect(derived.view.title).toBe('Center rows (mean)');
    const original = derived.raw[1].filter(value=>value!==null && value!=='').map(Number);
    expect(original.length).toBeGreaterThan(1);
    expect(original.every(Number.isFinite)).toBe(true);
    const centered = row => row.map(value => value - row.reduce((a,b)=>a+b,0)/row.length);
    const edited = original.slice();
    edited[0] += 6;
    const expectRow = (row,expected) => expected.forEach((value,i)=>expect(Number(row[i])).toBeCloseTo(value,8));
    expectRow(derived.view.data[1],centered(original));
    await activate(a);
    await page.evaluate(value => Shared.hot.__tabTablePools.box.byTab[window.Main.session.getActiveTab().id].instance.setDataAtCell(1,0,value,'edit'),edited[0]);
    await expect.poll(() => page.evaluate(id=>window.Main.session.workspaceState.tabs.find(tab=>tab.id===id).linkedDatasetProjectionPending,b.id)).toBe(true);
    await expect.poll(async () => (await journalRecords(page)).find(r=>r.kind==='canonical-dataset')?.data[1][0]).toBe(edited[0]);
    const journal = await page.evaluate(() => {
      window.Main.documentState.persistCanonicalJournalNow();
      return JSON.parse(localStorage.getItem(window.Main.documentState.getRecoveryStorageKeys().local));
    });
    const saved = journal.tabs.find(tab=>tab.id===b.id);
    expect(saved.payload.activeDataViewId).toBe(derived.view.id);
    expect(saved.payload.data).toBeNull();
    // The prepared dependent projection is already admitted. The durable
    // endpoint must contain that exact recomputed view, with Raw omitted.
    expect(saved.linkedDatasetRevision).toBe(journal.datasets[0].revision);
    expect(saved.linkedDatasetProjectionPending).toBe(false);
    const savedView=saved.payload.dataViews.views.find(v=>v.id===derived.view.id);
    expect(savedView.sourceDataStale).not.toBe(true);
    expectRow(savedView.data[1],centered(edited));
    await retainOnlyJournal(page,storage);
    expect(await reloadAndAcceptRecovery(page)).toBe(true);
    await expect.poll(()=>page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.datasetId).length)).toBe(2);
    const restored = await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(t=>t.datasetId).map(t=>({
      id:t.id, selected:t.payload.activeDataViewId, views:t.payload.dataViews?.views, raw:t.payload.data
    })));
    const target = restored.find(t=>t.selected===derived.view.id);
    expect(target).toBeDefined();
    expect(Number(target.raw[1][0])).toBe(edited[0]);
    expectRow(target.views.find(v=>v.id===derived.view.id).data[1],centered(edited));
    expect(target.views.find(v=>v.id===derived.view.id)).toEqual(savedView);
    await activate(target);
    const live = await page.evaluate(() => {
      const hot = window.Components.heatmap.__getState().hot;
      return {id:hot.__heatmapDataViewsManager.serialize().activeViewId, row:hot.getSourceData()[1]};
    });
    expect(live.id).toBe(derived.view.id);
    expectRow(live.row,centered(edited));
  });
}

for (const operation of ['match','publication','panel']) {
  test(`presentation history isolation audit: ${operation}`, async ({page},testInfo)=>{
    test.setTimeout(150000);
    const {activateToolbarSection}=require('../helpers/uiDriver');
    await page.setViewportSize({width:1920,height:1080});
    await openComponentFromWelcome(page,getComponentByType('scatter'),{first:true,loadExample:true});
    const a=await active(page),b=await link(page,a.id,'scatter');
    const activate=async owner=>{
      await clickWorkspaceTab(page, owner.id);
      await waitForOwnerReady(page,{type:'scatter',expectedTabId:owner.id,requireIdle:true,requirePublished:true});
    };
    await activate(b);
    if(operation==='match'){
      await activateToolbarSection(page,'scatter','Format');
      await page.locator('#scatterPage:not([hidden]) [data-plot-point="1"]').last().click();
      await page.locator('.scatter-point-controls select').first().selectOption('global');
      await page.getByRole('button',{name:'Fill / shape'}).click();
      const hex=page.locator('.shared-color-picker__hex-input');
      await hex.fill('#e74c3c'); await hex.press('Enter'); await page.keyboard.press('Escape');
      await expect.poll(()=>page.evaluate(()=>Main.session.getActiveTab().payload.config.fill)).toBe('#e74c3c');
    }
    const witness=await page.evaluate(()=>{
      const tab=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(tab);
      const original=Main.session.linkedDatasetStore.snapshot(tab.datasetId).data[1][1],edited=Number(original)+123;
      if(!Number.isFinite(edited)) throw Error('Expected numeric linked cell');
      grid.setDataAtCell(1,1,edited,'edit'); return {original,edited};
    });
    const read=()=>page.evaluate(()=>{
      const tab=Main.session.getActiveTab(),grid=Shared.hot.getOwnedTable(tab);
      return {active:tab.id,source:Main.session.linkedDatasetStore.snapshot(tab.datasetId).data[1][1],payload:tab.payload.data[1][1],grid:grid.getSourceData()[1][1],live:Components.scatter.getPayload({tabId:tab.id}).data[1][1],fill:tab.payload.config.fill,font:tab.payload.config.fontSize,split:tab.layoutState?.workspace,history:Shared.undoManager.getTabHistoryInfo({tabId:tab.id})};
    });
    await activate(a);
    const before=await read();
    expect(before.source).toBe(witness.edited); expect(before.grid).toBe(witness.edited);
    if(operation==='match'){
      await activateToolbarSection(page,'scatter','General');
      await page.getByRole('button',{name:'Match styles across open graphs'}).click();
      const prompt=page.locator('#styleSyncPrompt');
      await page.locator('#styleSyncSource').selectOption(b.id);
      await page.locator('#styleSyncTargets input[value="'+a.id+'"]').check();
      for(const group of await prompt.locator('[data-style-group]:enabled').all()) await group.setChecked((await group.getAttribute('data-style-group'))==='appearance');
      await prompt.locator('[data-style-sync-apply]').click();
      await expect(prompt).toBeHidden();
      await expect.poll(async()=>(await read()).fill).toBe('#e74c3c');
    }else if(operation==='publication'){
      await page.locator('#scatterPage:not([hidden]) [data-publication-style-select]').selectOption('npg_single');
      await page.locator('#scatterPage:not([hidden]) [data-publication-style-apply]').click();
      await expect.poll(async()=>Number((await read()).font)).toBe(7);
    }else{
      const handle=page.locator('#scatterPage:not([hidden]) .panel-resizer').first();
      await expect(handle).toBeVisible();
      const rect=await handle.boundingBox(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
      await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x-90,y,{steps:10}); await page.mouse.up();
    }
    await waitForOwnerReady(page,{type:'scatter',expectedTabId:a.id,requireIdle:true});
    const after=await read(),prefix={match:'style-sync:',publication:'publication-style:',panel:'panel-layout:'}[operation];
    expect(after.history.labels.some(label=>label.startsWith(prefix)),JSON.stringify(after.history)).toBe(true);
    expect(after.source).toBe(witness.edited); expect(after.grid).toBe(witness.edited);
    await activate(b);
    expect(await page.evaluate(()=>Shared.undoManager.undo())).toBe(true);
    const sourceUndone=await read(); expect(sourceUndone.source).toBe(witness.original);
    await activate(a);
    const preReplay=await read(); expect(preReplay.source).toBe(witness.original); expect(preReplay.grid).toBe(witness.original);
    const replay=await page.evaluate(()=>Shared.undoManager.undo());
    await waitForOwnerReady(page,{type:'scatter',expectedTabId:a.id,requireIdle:true});
    const settled=await read();
    expect.soft(replay).toBe(true);
    for(const key of ['source','grid','payload','live']) expect.soft(settled[key],key).toBe(witness.original);
    if(operation==='match') expect.soft(settled.fill).toBe(before.fill);
    if(operation==='publication') expect.soft(settled.font).toBe(before.font);
    if(operation==='panel'){
      expect(before.split?.tableFraction).not.toBe(after.split?.tableFraction);
      expect(settled.split).toEqual(before.split);
    }
    await activate(b);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    expect((await read()).source).toBe(witness.edited);
    await activate(a);
    expect(await page.evaluate(()=>Shared.undoManager.redo())).toBe(true);
    await waitForOwnerReady(page,{type:'scatter',expectedTabId:a.id,requireIdle:true,requirePublished:true});
    const redone=await read();
    for(const key of ['source','grid','payload','live']) expect(redone[key],key).toBe(witness.edited);
    expect(redone.fill).toBe(after.fill);
    expect(redone.font).toBe(after.font);
    if(operation==='panel') expect(redone.split).toEqual(after.split);
    const mode={match:'full',publication:'lite',panel:'adaptive'}[operation];
    const archive=await buildWorkspaceArchive(page,{scope:'workspace',payloadMode:mode,useWorker:false,
      captureRenderCacheBeforeSnapshot:mode!=='lite',includeRenderCacheInSnapshot:mode!=='lite'});
    const parsed=await parseWorkspaceArchive(page,archive.base64);
    expect(parsed.session.tabs.filter(tab=>tab.datasetId).map(tab=>tab.payload.data[1][1])).toEqual([witness.edited,witness.edited]);
    await openWorkspaceArchive(page,archive,{filePath:testInfo.outputPath(mode+'.graph'),componentType:'scatter'});
    await expect.poll(()=>page.evaluate(()=>Main.session.workspaceState.tabs.filter(tab=>tab.datasetId).length)).toBe(2);
    const reopened=await page.evaluate(title=>{
      const tab=Main.session.workspaceState.tabs.find(item=>item.title===title&&item.datasetId);
      return tab&&{id:tab.id,title:tab.title};
    },a.title);
    expect(reopened).toBeTruthy();
    await activate(reopened);
    const restored=await read();
    for(const key of ['source','grid','payload','live']) expect(restored[key],key).toBe(witness.edited);
    expect(restored.fill).toBe(redone.fill);
    expect(restored.font).toBe(redone.font);
    if(operation==='panel') expect(restored.split).toEqual(redone.split);
    await page.screenshot({path:testInfo.outputPath('restored-desktop.png')});

  });
}
