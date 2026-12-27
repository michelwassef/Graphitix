'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { makeNativeXYGridFixture } = require('../../scripts/prism-xy-grid-fixture.cjs');

const SOURCE_ROOT = path.resolve(__dirname, '../../__tests__/fixtures/prism-binary/v10/controlled');
const CASES = [
  { type: 'scatter', plot: 'scatterPlot', gridControl: 'scatterShowGrid', source: 'scatter-graph.prism' },
  { type: 'line', plot: 'linePlot', gridControl: 'lineShowGrid', source: 'line-graph.prism' }
];
let temporaryDirectory;

const activeTabId = page => page.evaluate(() => window.Main.session.workspaceState.activeTabId);

const readNativeOwners = (page, type) => page.evaluate(type => window.Main.session.workspaceState.tabs
  .filter(tab => tab.type === type).map(tab => ({
    id: tab.id, title: tab.title, sourceId: tab.prismBinding?.sourceId, graphId: tab.prismBinding?.graphId
  })), type);

async function prepareGridSource(component, x, y) {
  const name = `${component.type}-${x ? 'x' : 'no-x'}-${y ? 'y' : 'no-y'}.prism`;
  const fixture = await makeNativeXYGridFixture(path.join(SOURCE_ROOT, component.source), { x, y });
  const filePath = path.join(temporaryDirectory, name);
  await fs.writeFile(filePath, fixture.bytes);
  return { name, filePath, axes: { x, y } };
}

async function importFromWelcome(page, fixture, type) {
  const existing = new Set(await page.evaluate(() => window.Main.session.workspaceState.tabs
    .filter(tab => !tab.isWelcome).map(tab => tab.id)));
  await page.locator('#welcomeGraphFileInput').setInputFiles(fixture.filePath);
  await expect.poll(() => page.evaluate(ids => window.Main.session.workspaceState.tabs
    .filter(tab => tab.type === ids.type && !ids.existing.includes(tab.id))
    .map(tab => tab.id), { type, existing: [...existing] }), { timeout: 60_000 })
    .toHaveLength(1);
  const id = await activeTabId(page);
  await waitForComponentOwnerReady(page, type, { tabId: id, requireIdle: true, requireMountedRoot: true });
  return id;
}

async function activate(page, id, type) {
  if (await activeTabId(page) !== id) {
    await page.locator(`#workspaceTabsList .workspace-tab[data-tab-id="${id}"] .workspace-tab__label`).click();
  }
  await expect.poll(() => activeTabId(page)).toBe(id);
  await waitForComponentOwnerReady(page, type, { tabId: id, requireIdle: true, requireMountedRoot: true });
}

async function inspectGrid(page, component) {
  return page.evaluate(({ type, plot, gridControl }) => {
    const tab = window.Main.session.getActiveTab();
    const owner = window.Components[type].__testHooks.getSession(tab.id);
    const svg = document.querySelector(`#${plot} svg`);
    const paths = [...(svg?.querySelectorAll('path[data-grid-control="1"]') || [])]
      .filter(node => node.getAttribute('stroke') !== 'transparent');
    let vertical = 0;
    let horizontal = 0;
    for (const node of paths) {
      const data = node.getAttribute('d') || '';
      for (const [, x1, y1, x2, y2] of data.matchAll(/M\s*([\d.e+-]+)\s*([\d.e+-]+)\s*L\s*([\d.e+-]+)\s*([\d.e+-]+)/g)) {
        const dx = Math.abs(Number(x1) - Number(x2));
        const dy = Math.abs(Number(y1) - Number(y2));
        if (dx < 1e-6 && dy > 1e-6) vertical++;
        if (dy < 1e-6 && dx > 1e-6) horizontal++;
      }
    }
    return {
      ownerAxes: owner?.state?.axisSettings?.gridAxes ?? null,
      persistedAxes: tab.payload?.config?.axis?.gridAxes ?? null,
      showGrid: document.getElementById(gridControl)?.checked ?? null,
      svgPresent: Boolean(svg), vertical, horizontal
    };
  }, component);
}

async function expectGrid(page, component, axes) {
  await expect.poll(async () => inspectGrid(page, component)).toMatchObject({
    ownerAxes: axes, persistedAxes: axes, showGrid: true, svgPresent: true
  });
  const observed = await inspectGrid(page, component);
  expect(observed.vertical > 0).toBe(axes.x);
  expect(observed.horizontal > 0).toBe(axes.y);
}

test.beforeAll(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'graphitix-prism-grid-'));
});

test.afterAll(async () => {
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

for (const component of CASES) {
  test(`${component.type}: native X/Y grids render, isolate same-type tabs and survive .graph recovery`, async ({ page }) => {
    test.setTimeout(180_000);
    const first = await prepareGridSource(component, true, false);
    const second = await prepareGridSource(component, false, true);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    const firstId = await importFromWelcome(page, first, component.type);
    await expectGrid(page, component, first.axes);
    await page.locator('#addWorkspaceTab').click();
    const secondId = await importFromWelcome(page, second, component.type);
    expect(secondId).not.toBe(firstId);
    await expectGrid(page, component, second.axes);
    await activate(page, firstId, component.type);
    await expectGrid(page, component, first.axes);
    await activate(page, secondId, component.type);
    await expectGrid(page, component, second.axes);

    // The combined checkbox is an explicit user override: disabling it
    // removes the native asymmetric override, enabling it draws both grids.
    await page.locator(`#${component.gridControl}`).uncheck();
    await expect.poll(() => inspectGrid(page, component)).toMatchObject({
      ownerAxes: null, persistedAxes: null, showGrid: false, vertical: 0, horizontal: 0
    });
    await page.locator(`#${component.gridControl}`).check();
    await expect.poll(() => inspectGrid(page, component)).toMatchObject({
      ownerAxes: null, persistedAxes: null, showGrid: true, svgPresent: true
    });
    const explicitlyCombined = await inspectGrid(page, component);
    expect(explicitlyCombined.vertical).toBeGreaterThan(0);
    expect(explicitlyCombined.horizontal).toBeGreaterThan(0);

    const originalOwners = await readNativeOwners(page, component.type);
    expect(originalOwners).toHaveLength(2);
    const firstOwner = originalOwners.find(tab => tab.id === firstId);
    const secondOwner = originalOwners.find(tab => tab.id === secondId);
    for (const owner of [firstOwner, secondOwner]) {
      expect(owner.sourceId).toBeTruthy();
      expect(owner.graphId).toBeTruthy();
    }
    expect(firstOwner.sourceId).not.toBe(secondOwner.sourceId);
    const archive = await buildWorkspaceArchive(page, {
      scope: 'workspace', reason: 'prism-xy-asymmetric-grid-e4'
    });
    await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), {
      componentType: component.type
    });
    await expect.poll(() => page.evaluate(type => window.Main.session.workspaceState.tabs
      .filter(tab => tab.type === type).length, component.type), { timeout: 60_000 }).toBe(2);
    const reopened = await readNativeOwners(page, component.type);
    const matchesNativeOwner = (tab, original) => tab.sourceId === original.sourceId && tab.graphId === original.graphId;
    const firstReopened = reopened.find(tab => matchesNativeOwner(tab, firstOwner));
    const secondReopened = reopened.find(tab => matchesNativeOwner(tab, secondOwner));
    expect(firstReopened).toBeTruthy();
    expect(secondReopened).toBeTruthy();
    expect(firstReopened.title).toBe(firstOwner.title);
    expect(secondReopened.title).toBe(secondOwner.title);
    await activate(page, firstReopened.id, component.type);
    await expectGrid(page, component, first.axes);
    await activate(page, secondReopened.id, component.type);
    await expect.poll(() => inspectGrid(page, component)).toMatchObject({
      ownerAxes: null, persistedAxes: null, showGrid: true, svgPresent: true
    });
    const restored = await inspectGrid(page, component);
    expect(restored.vertical).toBeGreaterThan(0);
    expect(restored.horizontal).toBeGreaterThan(0);
  });
}
