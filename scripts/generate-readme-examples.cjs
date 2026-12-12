'use strict';

// Generate public, editable examples from ordinary Graphitix UI controls and
// the built-in datasets. Only the staged Pages directory receives archives;
// no private workspace or user-provided file is ever read by this generator.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createStaticServer, LEGEND_CONTROL_IDS, LEGEND_MARKER_PATTERN } = require('./generate-welcome-example-thumbnails.cjs');
const { selectReplicateMode } = require('../e2e/helpers/uiDriver');
const { waitForOwnerReady } = require('../test-support/readiness');
const { buildWorkspaceArchive, parseWorkspaceArchive } = require('../e2e/helpers/archiveDriver');
const { seedRecoveryArchive, reloadAndAcceptRecovery } = require('../e2e/helpers/recoveryDriver');
const { waitForDocumentOpenComplete } = require('../e2e/helpers/workspaceDriver');

const ROOT = path.resolve(__dirname, '..');
const ASSET_DIR = 'assets/readme-examples';
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TIMEOUT = 120000;
const VIEWPORT = { width: 1440, height: 1000 };

function readCatalog(siteRoot) {
  const directory = path.join(siteRoot, ASSET_DIR);
  const catalog = JSON.parse(fs.readFileSync(path.join(directory, 'catalog.json'), 'utf8'));
  const readme = fs.readFileSync(path.join(siteRoot, 'README.md'), 'utf8');
  assert.ok(Array.isArray(catalog) && catalog.length, 'Empty gallery catalog');
  const ids = catalog.map(entry => entry.id);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate gallery IDs');
  for (const id of ids) {
    assert.match(id, ID_PATTERN);
    assert.ok(fs.existsSync(path.join(directory, id + '.svg')), 'Missing preview: ' + id);
  }
  const links = Array.from(readme.matchAll(/<a href="https:\/\/michelwassef\.github\.io\/Graphitix\/\?example=([a-z0-9-]+)"[^>]*>\s*<img src="assets\/readme-examples\/([a-z0-9-]+)\.svg"/g));
  assert.deepEqual(links.map(match => match[1]).sort(), ids.slice().sort(), 'README link coverage');
  for (const match of links) assert.equal(match[1], match[2], 'README preview/link mismatch');
  const previews = fs.readdirSync(directory).filter(name => name.endsWith('.svg')).map(name => name.slice(0, -4));
  assert.deepEqual(previews.sort(), ids.slice().sort(), 'Gallery preview coverage');
  return catalog;
}

function trimMatrix(matrix) {
  assert.ok(Array.isArray(matrix), 'Example matrix is missing');
  const rows = matrix.map(row => {
    assert.ok(Array.isArray(row), 'Invalid example row');
    const cells = row.map(value => value == null ? '' : String(value));
    while (cells.length && cells.at(-1) === '') cells.pop();
    return cells;
  });
  while (rows.length && !rows.at(-1).length) rows.pop();
  return rows;
}

function expectedMatrix(entry, record) {
  if (entry.type !== 'venn') return record.data;
  const { labels, sets } = record.data;
  return [labels, ...Array.from({ length: Math.max(...sets.map(set => set.length)) },
    (_, index) => sets.map(set => set[index] ?? ''))];
}

function assertDataset(entry, snapshot) {
  const actual = trimMatrix(snapshot.matrix);
  const expected = trimMatrix(expectedMatrix(entry, snapshot.record));
  // Canonical grouped table editors can normalize their header labels, but
  // every observation (including labels, missing cells and column order)
  // must be the one from the designated native example dataset.
  assert.deepEqual(actual.slice(entry.headerRows), expected.slice(entry.headerRows), entry.id + ': dataset observations');
  assert.deepEqual(snapshot.controls, entry.controls, entry.id + ': graph/table subtype');
  assert.equal(snapshot.titleVisible, true, entry.id + ': graph title');
  assert.equal(snapshot.notesMatch, true, entry.id + ': native dataset provenance');
}

async function snapshot(page, entry) {
  return page.evaluate(({ type, dataset, controls }) => {
    const tab = window.Main.session.getActiveTab();
    if (!tab || tab.type !== type || tab.isWelcome) throw new Error('Incorrect example owner');
    const root = window.Shared.workspaceTabs.getMountedRoot(tab.id, type);
    if (!root) throw new Error('Example owner root missing');
    const payload = window.Components[type].getPayload({ tabId: tab.id });
    const matrix = type === 'venn' ? payload.data.table : payload.data;
    const record = window.Shared.exampleDatasets.get(type, dataset);
    const notes = root.querySelector('.shared-notes__editor');
    const actualControls = Object.fromEntries(Object.keys(controls).map(id => {
      const control = root.querySelector('#' + id);
      if (!control) throw new Error('Missing example control ' + id);
      return [id, control.type === 'checkbox' ? control.checked : control.value];
    }));
    return {
      matrix,
      editor: (() => {
        const hot = window.Shared.hot.__tabTablePools?.[type]?.byTab?.[tab.id]?.instance;
        return hot ? { rows: hot.countRows(), cols: hot.countCols() } : null;
      })(),
      record,
      controls: actualControls,
      notesMatch: notes?.textContent === record?.notes,
      titleVisible: root.querySelector('.resizer-graph-title-checkbox')?.checked === true
    };
  }, entry);
}

async function ready(page, entry, tabId) {
  await waitForOwnerReady(page, {
    type: entry.type, expectedTabId: tabId, timeout: TIMEOUT,
    requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
}

async function createExample(page, baseUrl, entry, directory) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#welcomeScreen[data-welcome-ready="true"]');
  const tabId = await page.evaluate(async ({ type, dataset }) => {
    if (!window.Shared.exampleDatasets.has(type, dataset)) throw new Error('Unknown native dataset');
    return window.Main.tabs.launchWelcomeGraph(type, { reason: 'readme-example-generation' });
  }, entry);
  assert.ok(tabId, entry.id + ': workspace creation');
  const tableMode = entry.controls[entry.type + 'TableFormat'];
  if (tableMode) await selectReplicateMode(page, entry.type, tableMode);
  if (entry.variant) {
    assert.equal(await page.evaluate(({ variant, type, tabId }) => {
      if (window.Main.session.getActiveTab()?.id !== tabId
        || window.Main.graphVariants.getById(variant)?.type !== type) return false;
      return window.Main.graphVariants.applyVariant(variant, { reason: 'readme-example-generation' });
    }, { ...entry, tabId }), true, entry.id + ': native graph variant');
  }
  // The Line 3D table mode owns the 3D view; this is the same control used
  // by the existing Line 3D example regression.
  if (entry.id === 'line-3d') await page.locator('#lineViewMode').selectOption('3d');

  const result = await page.evaluate(({ type, tabId }) => window.Main.desktopCommands.execute('loadExampleData', {
    type, tabId, origin: 'welcome', reason: 'readme-example-generation'
  }), { type: entry.type, tabId });
  assert.ok(['handled', 'sent'].includes(result?.status), entry.id + ': example command');
  await ready(page, entry, tabId);

  // The existing gallery intentionally shows titles, with legends visible
  // only on previews that contain them. Use the ordinary owner controls.
  const legendId = LEGEND_CONTROL_IDS[entry.type] || null;
  const preview = fs.readFileSync(path.join(directory, entry.id + '.svg'), 'utf8');
  const showLegend = LEGEND_MARKER_PATTERN.test(preview);
  await page.evaluate(({ type, tabId, legendId, showLegend }) => {
    if (window.Main.session.getActiveTab()?.id !== tabId) throw new Error('Example owner changed');
    const root = window.Shared.workspaceTabs.getMountedRoot(tabId, type);
    const setCheckbox = (control, value) => {
      if (!(control instanceof HTMLInputElement) || control.type !== 'checkbox') {
        throw new Error('Native appearance control is missing');
      }
      if (control.checked !== value) control.click();
    };
    setCheckbox(root.querySelector('.resizer-graph-title-checkbox'), true);
    if (legendId) setCheckbox(root.querySelector('#' + legendId), showLegend);
  }, { type: entry.type, tabId, legendId, showLegend });
  await ready(page, entry, tabId);
  const before = await snapshot(page, entry);
  assertDataset(entry, before);

  const archive = await buildWorkspaceArchive(page, {
    scope: 'tab', targetTabId: tabId, reason: 'readme-example-generation',
    snapshotKind: 'archive-save', payloadMode: 'full', useWorker: false
  });
  const parsed = await parseWorkspaceArchive(page, archive.base64, entry.id + '.graph');
  assert.equal(parsed.session.tabs.length, 1, entry.id + ': archive tab count');
  assert.equal(parsed.session.tabs[0].type, entry.type, entry.id + ': archive type');
  assert.equal(parsed.session.sourceDocuments?.length || 0, 0, entry.id + ': no external source documents');
  assert.equal(parsed.sourceAssets?.length || 0, 0, entry.id + ': no external source assets');
  const archived = parsed.session.tabs[0].payload;
  const archivedMatrix = entry.type === 'venn' ? archived.data.table : archived.data;
  assert.deepEqual(archivedMatrix, before.matrix, entry.id + ': exact matrix at archive serialization');
  assert.equal(parsed.session.tabs[0].uiState?.component?.table?.editorColumnCapacity,
    before.editor?.cols, entry.id + ': owner editor capacity at archive serialization');
  fs.writeFileSync(path.join(directory, entry.id + '.graph'), Buffer.from(archive.base64, 'base64'));
  return before;
}

async function waitForOpenedExample(page, entry) {
  await page.waitForFunction(({ type, id }) => {
    const state = window.Main?.session?.workspaceState;
    const active = window.Main?.session?.getActiveTab?.();
    return active?.type === type && !active.isWelcome
      && !state.documentOperation?.active && state.sessionFileTargetKind === 'new'
      && !state.sessionFileHandle && state.sessionFileName === id + '.graph'
      && !new URLSearchParams(location.search).has('example');
  }, entry, { timeout: TIMEOUT });
  const tabId = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await ready(page, entry, tabId);
}

async function verifyExample(page, baseUrl, entry, before) {
  await page.goto(baseUrl + '?example=' + encodeURIComponent(entry.id), { waitUntil: 'domcontentloaded' });
  await waitForOpenedExample(page, entry);
  const after = await snapshot(page, entry);
  assertDataset(entry, after);
  // Report source, editor and exact-representation failures separately; the
  // populated observation assertion alone cannot certify native restoration.
  const matrixShape = matrix => ({
    rows: matrix.length,
    widths: matrix.reduce((counts, row) => {
      counts[row.length] = (counts[row.length] || 0) + 1;
      return counts;
    }, {})
  });
  const matrixMatches = require('node:util').isDeepStrictEqual(after.matrix, before.matrix);
  if (!matrixMatches) {
    console.error(entry.id + ': exact matrix mismatch', JSON.stringify({
      before: matrixShape(before.matrix), after: matrixShape(after.matrix),
      beforeEditor: before.editor, afterEditor: after.editor
    }));
  }
  assert.deepEqual(after.matrix, before.matrix, entry.id + ': native archive data round-trip');
  if (!require('node:util').isDeepStrictEqual(after.editor, before.editor)) {
    console.error(entry.id + ': editor extent mismatch', JSON.stringify({ before: before.editor, after: after.editor }));
  }
  assert.deepEqual(after.editor, before.editor, entry.id + ': editor extent round-trip');
  assert.deepEqual(after.controls, before.controls, entry.id + ': native archive controls round-trip');
  if (entry.id === 'box') {
    // Programmatic navigation is not user input. Verify that even a scroll
    // to the last saved column leaves the restored capacity untouched.
    const lastColumn = await page.evaluate(async () => {
      const owner = window.Main.session.getActiveTab();
      const hot = window.Shared.hot.__tabTablePools.box.byTab[owner.id].instance;
      const last = 'c' + (hot.countCols() - 1);
      hot.gridApi.ensureColumnVisible(last);
      await new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });
      return last;
    });
    const passive = await snapshot(page, entry);
    assert.deepEqual(passive.editor, after.editor, 'Programmatic navigation must preserve restored capacity');
    assert.deepEqual(passive.matrix, after.matrix, 'Programmatic navigation must preserve source data');
    // A genuine browser input at the edge must still extend the editable
    // grid, without materializing spare columns in the source matrix.
    await page.locator('.ag-center-cols-container .ag-cell[col-id="' + lastColumn + '"]:visible').first().click();
    await page.waitForFunction(columns => {
      const owner = window.Main.session.getActiveTab();
      const hot = window.Shared.hot.__tabTablePools.box.byTab[owner.id].instance;
      return hot.countCols() > columns;
    }, after.editor.cols, { timeout: TIMEOUT });
    const expanded = await snapshot(page, entry);
    assert.deepEqual(expanded.matrix, after.matrix, 'Interactive column growth must preserve source data');
  }
}

async function withPage(browser, callback) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    await callback(page);
    if (errors.length) throw errors[0];
  } finally {
    await context.close();
  }
}

async function verifyInvalidExample(page, baseUrl, query, missingFile = false) {
  let graphRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('.graph')) graphRequests++;
  });
  if (missingFile) {
    await page.route('**/assets/readme-examples/box.graph', route => route.fulfill({ status: 404, body: 'Not found' }));
  }
  const dialog = page.waitForEvent('dialog', { timeout: TIMEOUT }).then(async value => {
    const message = value.message();
    await value.accept();
    assert.match(message, /example could not be opened/i);
  });
  await page.goto(baseUrl + query, { waitUntil: 'domcontentloaded' });
  await dialog;
  await page.waitForSelector('#welcomeScreen:not([hidden])[data-welcome-ready="true"]');
  assert.equal(await page.evaluate(() => window.Main.session.getActiveTab().isWelcome), true);
  assert.equal(graphRequests, missingFile ? 1 : 0, 'Invalid IDs must not fetch archives');
}

async function verifyLateResponse(page, baseUrl) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const requested = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/box.graph'), { timeout: TIMEOUT });
  await page.route('**/assets/readme-examples/box.graph', async route => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto(baseUrl + '?example=box', { waitUntil: 'domcontentloaded' });
    await requested;
    const owner = await page.evaluate(() => window.Main.tabs.launchWelcomeGraph('hist', {
      loadExample: true, reason: 'readme-example-late-response-test'
    }));
    assert.ok(owner);
    await ready(page, { type: 'hist' }, owner);
    const before = await page.evaluate(() => ({
      id: window.Main.session.getActiveTab().id,
      data: window.Main.session.getActiveTab().payload.data
    }));
    const response = page.waitForResponse(value => new URL(value.url()).pathname.endsWith('/box.graph'), { timeout: TIMEOUT });
    release();
    await (await response).finished();
    await page.evaluate(() => new Promise(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    const after = await page.evaluate(() => ({
      id: window.Main.session.getActiveTab().id,
      data: window.Main.session.getActiveTab().payload.data
    }));
    assert.deepEqual(after, before, 'Late example response must not replace the user workspace');
  } finally {
    release();
  }
}

async function verifyRecoveryIsolation(page, baseUrl, directory, entry) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#welcomeScreen[data-welcome-ready="true"]');
  // Ordinary startup must finish binding its recovery scope before seeding
  // the previous session; otherwise the fixture races initial discovery.
  await page.waitForFunction(() => !!sessionStorage.getItem('graphitix.recovery.scope'), null, { timeout: TIMEOUT });
  const previous = await page.evaluate(() => window.Main.documentState.getRecoveryStorageKeys());
  const original = fs.readFileSync(path.join(directory, 'box.graph')).toString('base64');
  await seedRecoveryArchive(page, original, { fileName: 'previous-unsaved-work.graph' });
  const dialogs = [];
  page.on('dialog', async value => {
    dialogs.push(value.message());
    await value.dismiss();
  });
  await page.goto(baseUrl + '?example=' + entry.id, { waitUntil: 'domcontentloaded' });
  await waitForOpenedExample(page, entry);
  const witness = await page.evaluate(async oldKey => {
    const current = window.Main.documentState.getRecoveryStorageKeys();
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('graphitix-document-state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const record = await new Promise((resolve, reject) => {
        const request = db.transaction('snapshots').objectStore('snapshots').get(oldKey);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return { currentKey: current.snapshot, oldFile: record?.meta?.fileName };
    } finally {
      db.close();
    }
  }, previous.snapshot);
  assert.notEqual(witness.currentKey, previous.snapshot, 'Example needs an independent recovery scope');
  assert.equal(witness.oldFile, 'previous-unsaved-work.graph', 'Existing unsaved recovery must survive');
  assert.deepEqual(dialogs, [], 'Explicit example launch must not consume another recovery record');
}

// Exercise live, independently edited documents in the same browser origin
// and context, with identical component/runtime owner IDs but distinct data
// and layout. Never seed or mutate recovery storage in this test.
async function readRecoveryWitness(page) {
  return page.evaluate(() => {
    const owner = window.Main.session.getActiveTab();
    const root = window.Shared.workspaceTabs.getMountedRoot(owner.id, owner.type);
    const payload = window.Components[owner.type].getPayload({ tabId: owner.id });
    const graph = root.querySelector('.svgbox');
    return {
      type: owner.type, title: owner.title, data: payload.data,
      width: Math.round(graph.getBoundingClientRect().width),
      titleVisible: root.querySelector('.resizer-graph-title-checkbox').checked
    };
  });
}

async function checkpointRecovery(page) {
  const receipt = await page.evaluate(async () => {
    const session = window.Main.session;
    const owner = session.getActiveTab();
    await session.flushCanonicalUserMutationState();
    if (!window.Main.documentState.persistCanonicalJournalNow()) throw new Error('Recovery journal write failed');
    const revision = session.workspaceState.sessionRevision;
    const result = await window.Main.documentState.writeRecoverySnapshot('gallery-concurrent-recovery');
    if (!['saved', 'skipped'].includes(result.status)) throw new Error(JSON.stringify(result));
    return { keys: window.Main.documentState.getRecoveryStorageKeys(), ownerId: owner.id, revision };
  });
  await page.waitForFunction(async ({ keys, revision, ownerId }) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('graphitix-document-state', 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const tx = db.transaction(['snapshots', 'canonical-journal'], 'readonly');
      const read = request => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [snapshot, meta, owner] = await Promise.all([
        read(tx.objectStore('snapshots').get(keys.snapshot)),
        read(tx.objectStore('canonical-journal').get(keys.journalMeta)),
        read(tx.objectStore('canonical-journal').get(keys.prefix + 'tab:' + ownerId))
      ]);
      const mirror = JSON.parse(localStorage.getItem(keys.local) || 'null');
      return snapshot?.meta?.revision >= revision && meta?.revision >= revision
        && !!owner && !!mirror?.tabs?.some(tab => tab.id === ownerId);
    } finally { db.close(); }
  }, receipt, { timeout: TIMEOUT });
  return { ...receipt, witness: await readRecoveryWitness(page) };
}

async function createIndependentRecoveryWorkspace(page, baseUrl, value, titleVisible, widthDelta) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#welcomeScreen[data-welcome-ready="true"]');
  const ownerId = await page.evaluate(() => window.Main.tabs.launchWelcomeGraph('box', {
    loadExample: true, reason: 'gallery-concurrent-recovery'
  }));
  assert.ok(ownerId);
  await ready(page, { type: 'box' }, ownerId);
  await page.evaluate(({ ownerId, value, titleVisible }) => {
    const session = window.Main.session;
    const owner = session.getActiveTab();
    if (owner.id !== ownerId) throw new Error('Wrong recovery owner');
    const root = window.Shared.workspaceTabs.getMountedRoot(ownerId, 'box');
    const hot = window.Shared.hot.__tabTablePools.box.byTab[ownerId].instance;
    hot.setDataAtCell(1, 0, value, 'edit');
    const title = root.querySelector('.resizer-graph-title-checkbox');
    if (title.checked !== titleVisible) title.click();
    owner.title = 'Independent workspace ' + value;
    session.markSessionDirty('gallery-concurrent-recovery-rename', { tabId: ownerId, origin: 'user' });
  }, { ownerId, value, titleVisible });
  const root = page.locator('#boxPage:not([hidden])');
  const options = root.locator('.graph-controls-header .resizer-options-summary').first();
  await options.click();
  const field = root.getByRole('spinbutton', { name: 'Graph width in pixels' }).first();
  await field.fill(String(Math.round(Number(await field.inputValue()) + widthDelta)));
  await field.press('Enter');
  await ready(page, { type: 'box' }, ownerId);
  const receipt = await checkpointRecovery(page);
  assert.equal(receipt.witness.data[1][0], value);
  assert.equal(receipt.witness.titleVisible, titleVisible);
  return receipt;
}

async function assertRecoveredWorkspace(page, receipt) {
  await waitForDocumentOpenComplete(page);
  await page.waitForFunction(title => window.Main?.session?.getActiveTab?.()?.title === title,
    receipt.witness.title, { timeout: TIMEOUT });
  const owner = await page.evaluate(() => window.Main.session.getActiveTab().id);
  await ready(page, { type: receipt.witness.type }, owner);
  assert.deepEqual(await readRecoveryWitness(page), receipt.witness, 'Recovery must restore its own exact data and layout');
  assert.deepEqual(await page.evaluate(() => window.Main.documentState.getRecoveryStorageKeys()), receipt.keys,
    'Recovery must reclaim its own namespace');
}

async function verifyConcurrentRecoveryIsolation(baseUrl, entry) {
  // Exercise renderer lifetime ownership in the full Chromium browser,
  // not the separate headless-shell executable used for asset generation.
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const first = await context.newPage();
    const second = await context.newPage();
    const a = await createIndependentRecoveryWorkspace(first, baseUrl, 11, true, 40);
    const b = await createIndependentRecoveryWorkspace(second, baseUrl, 23, false, 100);
    assert.equal(a.ownerId, b.ownerId, 'Exercise identical runtime owner IDs across browser tabs');
    assert.notEqual(a.keys.prefix, b.keys.prefix);
    assert.notDeepEqual(a.witness.data, b.witness.data);
    assert.notEqual(a.witness.width, b.witness.width);

    const example = await context.newPage();
    // Model an opener-created or duplicated browser tab inheriting storage.
    const inherited = await first.evaluate(() => sessionStorage.getItem('graphitix.recovery.scope'));
    assert.ok(inherited);
    await example.addInitScript(scope => {
      if (!sessionStorage.getItem('graphitix.recovery.scope')) sessionStorage.setItem('graphitix.recovery.scope', scope);
    }, inherited);
    const dialogs = [];
    const onDialog = async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); };
    example.on('dialog', onDialog);
    await example.goto(baseUrl + '?example=' + entry.id, { waitUntil: 'domcontentloaded' });
    await waitForOpenedExample(example, entry);
    const exampleKeys = await example.evaluate(() => window.Main.documentState.getRecoveryStorageKeys());
    assert.equal(new Set([a.keys.prefix, b.keys.prefix, exampleKeys.prefix]).size, 3);
    assert.deepEqual(dialogs, [], 'Example must not offer or discard either existing recovery');
    example.off('dialog', onDialog);
    await example.evaluate(() => {
      const session = window.Main.session;
      const owner = session.getActiveTab();
      const hot = window.Shared.hot.__tabTablePools[owner.type].byTab[owner.id].instance;
      hot.setDataAtCell(1, 0, 37, 'edit');
      owner.title = 'Edited public example';
      session.markSessionDirty('gallery-concurrent-recovery-rename', { tabId: owner.id, origin: 'user' });
    });
    const c = await checkpointRecovery(example);
    assert.deepEqual(c.keys, exampleKeys);
    assert.equal(c.witness.data[1][0], 37);

    // Independent refreshes must reclaim the original documents, not the
    // example or each other's recovery records.
    for (const [page, receipt] of [[first, a], [second, b], [example, c]]) {
      assert.equal(await reloadAndAcceptRecovery(page, { timeout: TIMEOUT }), true);
      await assertRecoveredWorkspace(page, receipt);
    }
    process.stdout.write('Verified three independent browser recovery scopes, data and layouts after reload.\n');
    // A renderer crash must release only the affected namespace. The two
    // surviving pages stay live and continue protecting their own records.
    await second.bringToFront();
    const session = await context.newCDPSession(second);
    await session.send('Inspector.enable');
    const crashed = second.waitForEvent('crash', { timeout: 30000 });
    const command = session.send('Page.crash').catch(error => {
      if (!/target (?:crashed|closed)|target page, context or browser has been closed/i.test(error.message)) throw error;
    });
    await Promise.race([crashed, command.then(() => crashed)]);
    await second.close();
    await command;
    const restorer = await context.newPage();
    restorer.on('dialog', dialog => dialog.accept());
    await restorer.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await assertRecoveredWorkspace(restorer, b);
    await assertRecoveredWorkspace(first, a);
    await assertRecoveredWorkspace(example, c);
    process.stdout.write('Verified actual renderer crash recovery without disturbing either surviving browser tab.\n');
  } finally { await browser.close(); }
}

async function generateReadmeExamples(siteRoot) {
  const root = path.resolve(siteRoot);
  // Only a staged static artifact may receive these generated files.
  assert.equal(root, path.join(ROOT, '_site'), 'Examples must be generated in the staged Pages site');
  const catalog = readCatalog(root);
  const directory = path.join(root, ASSET_DIR);
  const server = await createStaticServer(0);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const baseUrl = 'http://127.0.0.1:' + server.address().port + '/_site/index.html';
    const failures = [];
    for (const entry of catalog) {
      try {
        let before;
        await withPage(browser, async page => { before = await createExample(page, baseUrl, entry, directory); });
        await withPage(browser, page => verifyExample(page, baseUrl, entry, before));
        process.stdout.write('Generated and reopened ' + entry.id + '.graph\n');
      } catch (error) {
        failures.push(new Error(entry.id + ': ' + error.message.split('\n')[0], { cause: error }));
        console.error('Gallery example failed: ' + entry.id, error.message.split('\n')[0]);
      }
    }
    await withPage(browser, page => verifyInvalidExample(page, baseUrl, '?example=not-a-registered-example'));
    await withPage(browser, page => verifyInvalidExample(page, baseUrl, '?example=../box'));
    await withPage(browser, page => verifyInvalidExample(page, baseUrl, '?example=box&example=pie'));
    await withPage(browser, page => verifyInvalidExample(page, baseUrl, '?example=box', true));
    if (fs.existsSync(path.join(directory, 'box.graph'))) {
      await withPage(browser, page => verifyLateResponse(page, baseUrl));
      if (fs.existsSync(path.join(directory, 'pie.graph'))) {
        await withPage(browser, page => verifyRecoveryIsolation(page, baseUrl, directory, catalog.find(entry => entry.id === 'pie')));
        await verifyConcurrentRecoveryIsolation(baseUrl, catalog.find(entry => entry.id === 'box'));
      }
    }
    if (failures.length) {
      throw new AggregateError(failures, failures.length + ' of ' + catalog.length + ' gallery examples failed: '
        + failures.map(error => error.message).join('; '));
    }
    process.stdout.write('Verified invalid links, missing assets, late responses and independent concurrent browser recovery.\n');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => { server.close(resolve); });
  }
  return catalog.length;
}

module.exports = { generateReadmeExamples, readCatalog, trimMatrix };

if (require.main === module) {
  generateReadmeExamples(path.join(ROOT, '_site')).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
