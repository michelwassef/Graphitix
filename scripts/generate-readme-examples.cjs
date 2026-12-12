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
}

async function snapshot(page, entry) {
  return page.evaluate(({ type, dataset, controls }) => {
    const tab = window.Main.session.getActiveTab();
    if (!tab || tab.type !== type || tab.isWelcome) throw new Error('Incorrect example owner');
    const root = window.Shared.workspaceTabs.getMountedRoot(tab.id, type);
    if (!root) throw new Error('Example owner root missing');
    const payload = window.Components[type].getPayload({ tabId: tab.id });
    const matrix = type === 'venn' ? payload.data.table : payload.data;
    const actualControls = Object.fromEntries(Object.keys(controls).map(id => {
      const control = root.querySelector('#' + id);
      if (!control) throw new Error('Missing example control ' + id);
      return [id, control.type === 'checkbox' ? control.checked : control.value];
    }));
    return {
      matrix,
      record: window.Shared.exampleDatasets.get(type, dataset),
      controls: actualControls,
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
  fs.writeFileSync(path.join(directory, entry.id + '.graph'), Buffer.from(archive.base64, 'base64'));
  return before;
}

async function verifyExample(page, baseUrl, entry, before) {
  await page.goto(baseUrl + '?example=' + encodeURIComponent(entry.id), { waitUntil: 'domcontentloaded' });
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
  const after = await snapshot(page, entry);
  assertDataset(entry, after);
  assert.deepEqual(after.matrix, before.matrix, entry.id + ': native archive data round-trip');
  assert.deepEqual(after.controls, before.controls, entry.id + ': native archive controls round-trip');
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
    for (const entry of catalog) {
      let before;
      await withPage(browser, async page => { before = await createExample(page, baseUrl, entry, directory); });
      await withPage(browser, page => verifyExample(page, baseUrl, entry, before));
      process.stdout.write('Generated and reopened ' + entry.id + '.graph\n');
    }
    await withPage(browser, async page => {
      const dialog = page.waitForEvent('dialog').then(value => {
        assert.match(value.message(), /example could not be opened/i);
        return value.accept();
      });
      await page.goto(baseUrl + '?example=not-a-registered-example');
      await dialog;
      await page.waitForSelector('#welcomeScreen:not([hidden])[data-welcome-ready="true"]');
      assert.equal(await page.evaluate(() => window.Main.session.getActiveTab().isWelcome), true);
    });
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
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
