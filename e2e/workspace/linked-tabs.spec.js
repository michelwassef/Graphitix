const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');
'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { buildWorkspaceArchive, openWorkspaceArchive, parseWorkspaceArchive } = require('../helpers/archiveDriver');
const { getComponentByType } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');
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
    if (!result.available || !result.candidateBytes) return { available: result.available, reason: result.reason };
    const zip = await window.JSZip.loadAsync(result.candidateBytes);
    const tableId = tabs[0].prismBinding.tableId;
    return { available: true, content: JSON.parse(await zip.file(`data/tables/${tableId}/content.json`).async('string')),
      csv: await zip.file(`data/tables/${tableId}/data.csv`).async('string'),
      tablePatches: result.patches.filter(patch => patch.kind === 'table-data').length };
  }, require('fs').readFileSync(fixture).toString('base64'));
}

test('Prism linked observation rows support typing, paste, insertion, deletion, native save and reopen', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const fixture = require('path').join(__dirname, '../../__tests__/fixtures/prism-binary/v10/linked/testline.prism');
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture);
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome && tab.datasetId && tab.prismBinding).length), { timeout: 60_000 }).toBe(2);
  const ids = await page.evaluate(() => Object.fromEntries(window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => [tab.type, tab.id])));
  await page.locator(`.workspace-tab[data-tab-id="${ids.line}"]`).click();
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  const readYTitlePosition = () => page.evaluate(id => window.Main.session.workspaceState.tabs
    .find(tab => tab.id === id).payload.config.labelPositions?.yLabel ?? null, ids.line);
  const titlePosition = await readYTitlePosition();
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.alter('remove_row', 3, 1, 'header-menu'), ids.line);
  const shortened = await prepareNativeCandidate(page, fixture);
  expect(shortened, JSON.stringify(shortened)).toMatchObject({ available: true, content: { numberOfRows: 4 } });
  expect(shortened.csv.trim().split(/\r?\n/)).toHaveLength(4);
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.undo(), ids.line);
  const nextCell = page.locator('#lineHot .ag-center-cols-container [row-index="5"] [col-id="c1"]');
  await nextCell.dblclick();
  await page.locator('#lineHot .ag-cell-inline-editing input').fill('6.2');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.Main.session.linkedDatasetStore
    .get(window.Main.session.getActiveTab().datasetId).cells.length)).toBe(7);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
  await page.evaluate(() => navigator.clipboard.writeText('6.2\t3.2\t8.1\n4.4\t4.8\t9'));
  await nextCell.click();
  await page.keyboard.press('Control+V');
  await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
  await expect.poll(() => page.locator('#linePlot svg [data-line-point-interaction]').evaluateAll(nodes =>
    Math.max(...nodes.map(node => JSON.parse(node.getAttribute('data-line-point-interaction')).point.x))))
    .toBe(7);
  await page.screenshot({ path: testInfo.outputPath('line-added-observations.png'), fullPage: true });
  await page.locator(`.workspace-tab[data-tab-id="${ids.box}"]`).click();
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
  await page.locator('.workspace-tab[data-tab-id="'+box.id+'"]').click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: box.id, requireIdle: true });
  await page.selectOption('#boxGraphType', 'bar');
  await expect(page.locator('#boxGraphType')).toHaveValue('bar');
  await page.evaluate(id => Shared.hot.__tabTablePools.box.byTab[id].instance.setDataAtCell(1, 0, 12, 'edit'), box.id);
  await page.locator('.workspace-tab[data-tab-id="'+strip.id+'"]').click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: strip.id, requireIdle: true });
  await expect(page.locator('#boxGraphType')).toHaveValue('strip');
  expect(await page.evaluate(id => Shared.hot.__tabTablePools.box.byTab[id].instance.getSourceData()[1][0], strip.id)).toBe(12);
  await page.locator('.workspace-tab[data-tab-id="'+box.id+'"]').click();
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
    await page.locator(`.workspace-tab[data-tab-id="${ids[type]}"]`).click();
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
  await page.locator(`.workspace-tab[data-tab-id="${ids.line}"]`).click();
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
  await page.locator(`.workspace-tab[data-tab-id="${ids.box}"]`).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: ids.box, requireIdle: true });
  await page.evaluate(id => Shared.hot.__tabTablePools.box.byTab[id].instance.setDataAtCell(1, 0, 9, 'edit'), ids.box);
  await page.locator(`.workspace-tab[data-tab-id="${ids.line}"]`).click();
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
  expect(shortened, JSON.stringify(shortened)).toMatchObject({ available: true });
  expect(shortened.rows.every(column => column.length === 4)).toBe(true);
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
  await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.setDataAtCell(5, 1, '6.2', 'edit'), ids.line);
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
  await page.locator(`.workspace-tab[data-tab-id="${sourceId}"]`).click({ button: 'right' });
  await page.locator('#tabContextCreateLinked').click();
  const sourceType = await page.evaluate(id => window.Main.session.workspaceState.tabs.find(tab => tab.id === id).type, sourceId);
  const enabled = await page.locator('#tabContextLinkedTypes [data-linked-type]:enabled')
    .evaluateAll(actions => actions.map(action => action.dataset.linkedType).sort());
  expect(enabled).toEqual(['box', 'heatmap'].includes(sourceType) ? ['box', 'heatmap'] : [sourceType]);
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

  for (const owner of [a, a2]) {
    await expect(tabButton(owner.id)).toHaveAttribute('data-link-group-color', 'sage');
    await expect(tabButton(owner.id)).toHaveCSS('background-color', 'rgb(222, 238, 230)');
  }
  for (const owner of [b, b2]) {
    await expect(tabButton(owner.id)).toHaveAttribute('data-link-group-color', 'blue');
  }
  await expect(tabButton(b.id)).toHaveCSS('background-color', 'rgb(224, 234, 247)');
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

  await tabButton(a.id).hover();
  await expect.poll(() => tabButton(a.id).evaluate(button => getComputedStyle(button).backgroundColor))
    .not.toBe('rgb(222, 238, 230)');
  await expect(tabButton(a.id)).toHaveCSS('background-image', 'linear-gradient(to top, rgb(81, 153, 125) 3px, rgba(0, 0, 0, 0) 3px)');
  await page.mouse.move(10, 10);
  await expect(tabButton(a.id)).toHaveCSS('background-color', 'rgb(222, 238, 230)');
  // A real keyboard reorder moves the whole linked block, not its active owner.
  await tabButton(b2.id).press('Control+Shift+ArrowLeft');
  await expect(tabButton(b.id)).toHaveAttribute('data-link-group-color', 'sage');
  await expect(tabButton(a.id)).toHaveAttribute('data-link-group-color', 'blue');
  await expect(tabButton(b2.id)).toHaveAttribute('aria-selected', 'true');
  await tabButton(b2.id).press('Control+Shift+ArrowRight');
  await expect(tabButton(a.id)).toHaveAttribute('data-link-group-color', 'sage');
  await expect(tabButton(b.id)).toHaveAttribute('data-link-group-color', 'blue');
  await expect(tabButton(b2.id)).toHaveAttribute('aria-selected', 'true');
  await expect(tabButton(a.id)).toHaveCSS('background-color', 'rgb(222, 238, 230)');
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
    await page.locator('#workspaceTabsList .workspace-tab.is-data-linked')
      .evaluateAll(tabs => tabs.map(tab => tab.dataset.tabId));
  await waitForOwnerReady(page, { type: 'line', expectedTabId: restoredB2, requireIdle: true });
  await expect.poll(groupColors).toEqual(before);
  await expect(tabButton(restoredB2)).toHaveAttribute('aria-selected', 'true');

  await tabButton(restoredA2).click({ button: 'right' });
  await page.locator('#tabContextUnlink').click();
  await expect(tabButton(restoredA)).not.toHaveAttribute('data-link-group-color', /.+/);
  await expect(tabButton(restoredA2)).not.toHaveAttribute('data-link-group-color', /.+/);
  await expect(tabButton(restoredB)).toHaveAttribute('data-link-group-color', 'sage');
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
    await page.locator(`.workspace-tab[data-tab-id="${source.id}"]`).click();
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
  await page.locator(`.workspace-tab[data-tab-id="${source.id}"]`).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: source.id });
  await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    Shared.hot.__tabTablePools.box.byTab[tab.id].instance.setDataAtCell(1, 1, 77, 'edit');
  });
  await page.locator(`.workspace-tab[data-tab-id="${target.id}"]`).click();
  await waitForOwnerReady(page, { type: 'heatmap', expectedTabId: target.id });
  expect(await page.evaluate(() => window.Main.session.getActiveTab().payload.data[1][1])).toBe(77);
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
    await page.addInitScript(() => localStorage.removeItem(window.Main.documentState.getRecoveryStorageKeys().local));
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
    await page.locator(`.workspace-tab[data-tab-id="${ids.line}"]`).click();
    await waitForOwnerReady(page, { type: 'line', expectedTabId: ids.line, requireIdle: true });
    await page.evaluate(id => Shared.hot.__tabTablePools.line.byTab[id].instance.setDataAtCell(2, 0, 22, 'edit'), ids.line);
    await page.locator(`.workspace-tab[data-tab-id="${ids.box}"]`).click();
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
    await page.locator(`.workspace-tab[data-tab-id="${source.id}"]`).click();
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
      await page.locator(`.workspace-tab[data-tab-id="${tab.id}"]`).click();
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
  await page.locator(`.workspace-tab[data-tab-id="${source.id}"]`).click();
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
  await page.locator(`.workspace-tab[data-tab-id="${target.id}"]`).click();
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
  await page.locator(`.workspace-tab[data-tab-id="${middle.id}"]`).click({ button: 'right' });
  await page.locator('#tabContextUnlink').click();
  expect(await page.evaluate(() => window.Main.session.linkedDatasetStore.validateTabs(window.Main.session.workspaceState.tabs))).toBe(true);
  const before = await page.evaluate(id => window.Main.session.workspaceState.tabs.find(t => t.id === id).payload.data[1][0], middle.id);
  await page.locator(`.workspace-tab[data-tab-id="${source.id}"]`).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: source.id });
  await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    Shared.hot.__tabTablePools.box.byTab[tab.id].instance.setDataAtCell(1, 0, 123, 'edit');
  });
  await page.locator(`.workspace-tab[data-tab-id="${last.id}"]`).click();
  await waitForOwnerReady(page, { type: 'box', expectedTabId: last.id });
  expect(await page.evaluate(() => {
    const tab = window.Main.session.getActiveTab();
    return Shared.hot.__tabTablePools.box.byTab[tab.id].instance.getSourceData()[1][0];
  })).toBe(123);
  expect(await page.evaluate(id => window.Main.session.workspaceState.tabs.find(t => t.id === id).payload.data[1][0], middle.id)).toBe(before);
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', useWorker: false });
  const parsed = await parseWorkspaceArchive(page, archive.base64);
  expect(parsed.session.tabs.filter(t => t.datasetId)).toHaveLength(2);
  await openWorkspaceArchive(page, archive, { filePath: testInfo.outputPath('linked.graph'), componentType: 'box' });
  await expect.poll(() => page.evaluate(() => window.Main.session.workspaceState.documentOperation)).toBeNull();
  expect(await page.evaluate(() => window.Main.session.linkedDatasetStore.validateTabs(window.Main.session.workspaceState.tabs))).toBe(true);
  expect(await page.evaluate(() => window.Main.session.workspaceState.tabs.filter(t => t.datasetId).map(t => Number(t.payload.data[1][0])))).toEqual([123, 123]);
});

test('palette undo does not resurrect shared source observations', async ({page},testInfo)=>{
  test.setTimeout(120_000);
  await openComponentFromWelcome(page,getComponentByType('box'),{first:true,loadExample:true});
  const a=await active(page), b=await link(page,a.id,'box');
  const activate=async owner=>{
    await page.locator('.workspace-tab[data-tab-id="'+owner.id+'"]').click();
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
    await page.locator('.workspace-tab[data-tab-id="'+owner.id+'"]').click();
    await waitForOwnerReady(page, { type:'line', expectedTabId:owner.id, requireIdle:true });
  };
  const picker = page.locator('#linePage:not([hidden]) .color-scheme-picker');
  await picker.locator('[data-color-scheme-toggle="1"]').click();
  await picker.locator('[data-scheme-id="colorblind-8"]').click();
  await waitForOwnerReady(page, {type:'line', expectedTabId:b.id,requireIdle:true});
  await activate(a);
  const witness = () => page.evaluate(({a,b}) => {
    const session = window.Main.session, owners = [a,b].map(id=>session.workspaceState.tabs.find(tab=>tab.id===id));
    const source = session.linkedDatasetStore.get(owners[0].datasetId);
    return { revision:session.workspaceState.sessionRevision, columnIds:source.columnIds,
      owners:owners.map(tab=>({id:tab.id, colors:tab.payload.config.labelColors, labels:tab.payload.config.groupLabels,
        scheme:tab.payload.config.colorScheme})) };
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
  }
  await expect.poll(async()=> (await journalRecords(page)).find(r=>r.kind==='canonical-journal')?.revision,
    {timeout:20_000}).toBeGreaterThanOrEqual(after.revision);
  const assertJournal = async snapshot => {
    await expect.poll(async () => {
      const records = await journalRecords(page);
      const revision = records.find(r => r.kind === 'canonical-journal')?.revision;
      if (revision < snapshot.revision) return null;
      return snapshot.owners.map(owner =>
        records.find(r => r.kind === 'canonical-tab' && r.id === owner.id)?.payload.config.labelColors);
    }).toEqual(snapshot.owners.map(owner => owner.colors));
  };
  await assertJournal(after);
  await activate(b);
  await page.evaluate(() => Shared.undoManager.undo());
  await waitForOwnerReady(page, {type:'line', expectedTabId:b.id,requireIdle:true});
  const undone = await witness();
  expect(undone.columnIds).toEqual(before.columnIds);
  expect(undone.owners).toEqual(before.owners);
  await assertJournal(undone);
  await page.evaluate(() => Shared.undoManager.redo());
  await waitForOwnerReady(page, {type:'line', expectedTabId:b.id,requireIdle:true});
  const redone = await witness();
  expect(redone.columnIds).toEqual(after.columnIds);
  expect(redone.owners).toEqual(after.owners);
  await assertJournal(redone);
  await retainOnlyJournal(page,'indexeddb');
  expect(await reloadAndAcceptRecovery(page)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.datasetId).length)).toBe(2);
  const reopened = await page.evaluate(()=>window.Main.session.workspaceState.tabs.filter(t=>t.datasetId)
    .map(t=>({colors:t.payload.config.labelColors,scheme:t.payload.config.colorScheme})));
  expect(reopened).toEqual(after.owners.map(({colors,scheme})=>({colors,scheme})));
});


for (const storage of ['local', 'indexeddb']) {
  test(`linked inactive derived view survives ${storage} journal recovery`, async ({ page }) => {
    test.setTimeout(120_000);
    await openComponentFromWelcome(page, getComponentByType('box'), {first:true,loadExample:true});
    const a = await active(page);
    const b = await link(page, a.id, 'heatmap');
    const activate = async owner => {
      await page.locator(`.workspace-tab[data-tab-id="${owner.id}"]`).click();
      await waitForOwnerReady(page, {type:owner.type || 'heatmap',expectedTabId:owner.id,requireIdle:true});
    };
    await page.evaluate(() => Shared.workspaceToolbar.activateSection('heatmap','Data'));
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
    expect(saved.linkedDatasetRevision).toBeLessThan(journal.datasets[0].revision);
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
    await activate(target);
    const live = await page.evaluate(() => {
      const hot = window.Components.heatmap.__getState().hot;
      return {id:hot.__heatmapDataViewsManager.serialize().activeViewId, row:hot.getSourceData()[1]};
    });
    expect(live.id).toBe(derived.view.id);
    expectRow(live.row,centered(edited));
  });
}
