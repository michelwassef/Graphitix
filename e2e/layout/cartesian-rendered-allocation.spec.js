'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');
const { privateWitnessUnavailable, externalFixtureUnavailable } = require('../helpers/privateWitness');

const TOLERANCE = 0.75;
const nativeGraphs = [
  { key: 'GRAPHITIX_CARTESIAN_GEOMETRY_COLUMN', ids: [
    '25ED9AFB-8BC0-4803-BF60-25D6EFE2E3B0', '4A5DF804-976C-43A6-BC15-F729BD3BF5E2'
  ] },
  { key: 'GRAPHITIX_CARTESIAN_GEOMETRY_GROUPED', ids: [
    '3BF453B9-9A51-4818-965A-77608A7C8C9B', '33D83250-A94C-4EFF-9A8A-68ABF336C45A',
    'A7026BFD-97A5-428D-8DE8-019EDC6BE5FB', '08A626F4-624B-432F-AA53-A80532865F80'
  ] }
];
const legacyKey = 'GRAPHITIX_CARTESIAN_GEOMETRY_LEGACY_DIR';

async function setup(page) {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
}

async function ready(page, type) {
  await waitForComponentOwnerReady(page, type, {
    requireMountedRoot: true, requirePublished: true, requireIdle: true
  });
}

async function openOrdinary(page, type) {
  await openComponentFromWelcome(page, { type, pageId: type + 'Page' }, {
    first: true, loadExample: true
  });
  await ready(page, type);
}

async function loadNative(page, filename, ids) {
  await page.locator('#welcomeGraphFileInput').setInputFiles(filename);
  await expect.poll(() => page.evaluate(ids => Main.session.workspaceState.tabs
    .filter(tab => ids.includes(tab.prismBinding?.graphId)).length, ids), {
    timeout: 90000
  }).toBe(ids.length);
  await page.waitForFunction(() => Main.session.workspaceState.prismImportOperation?.active !== true);
  await waitForDocumentOpenComplete(page);
}

async function activateNative(page, graphId) {
  const tabId = await page.evaluate(id => Main.session.workspaceState.tabs
    .find(tab => tab.prismBinding?.graphId === id)?.id, graphId);
  expect(tabId).toBeTruthy();
  await page.evaluate(id => Main.tabs.activateTab(id), tabId);
  await ready(page, 'box');
  expect(await page.evaluate(() => Main.session.getActiveTab().prismBinding.graphId)).toBe(graphId);
}

// Independent evidence: measure actual painted primary-axis endpoints in root
// SVG coordinates, not the renderer's reported width or axis-length fields.
async function geometry(page, type) {
  return page.evaluate(type => {
    const tab = Main.session.getActiveTab();
    const root = Shared.workspaceTabs.getMountedRoot(tab.id, type);
    const frame = root.querySelector('.svgbox');
    const svg = root.querySelector('#' + type + 'Plot svg');
    const plan = Shared.cartesianLayout.readPublishedPlan(frame, { tabId: tab.id, component: type });
    if (!svg || !plan) throw new Error('Missing published Cartesian geometry');
    const inverse = svg.getScreenCTM().inverse();
    const extent = axis => {
      const selector = type === 'box'
        ? 'line[data-box-primary-axis="' + axis + '"]'
        : 'line[data-axis-control="1"][data-axis-key="' + axis + '"]';
      const points = [...svg.querySelectorAll(selector)].flatMap(node => [1, 2].map(index =>
        new DOMPoint(Number(node.getAttribute('x' + index)), Number(node.getAttribute('y' + index)))
          .matrixTransform(node.getScreenCTM()).matrixTransform(inverse)));
      const values = points.map(point => axis === 'x' ? point.x : point.y);
      if (!values.length) throw new Error('Missing painted primary ' + axis + ' axis');
      return [Math.min(...values), Math.max(...values)];
    };
    const x = extent('x');
    const y = extent('y');
    const actual = { x: x[0], y: y[0], width: x[1] - x[0], height: y[1] - y[0] };
    const title = svg.querySelector('text[data-font-role="graphTitle"]');
    const anchor = title ? new DOMPoint(Number(title.getAttribute('x')), Number(title.getAttribute('y')))
      .matrixTransform(title.getScreenCTM()).matrixTransform(inverse) : null;
    return {
      actual, plotRect: plan.plotRect, allocationRect: plan.allocationRect,
      axisLengths: plan.axisLengths, frame: plan.userFrame,
      ratio: actual.width / actual.height,
      anchor: anchor ? { x: anchor.x, y: anchor.y } : null,
      label: type === 'box' ? Components.box.getPayload({ tabId: tab.id })?.config?.labelPositions?.title : null
    };
  }, type);
}

function expectNear(actual, expected, label) {
  expect(Math.abs(actual - expected), label).toBeLessThanOrEqual(TOLERANCE);
}

function expectGeometry(result) {
  for (const key of ['x', 'y', 'width', 'height']) {
    expectNear(result.actual[key], result.plotRect[key], 'painted plot ' + key);
  }
  expectNear(result.actual.width, result.axisLengths.x, 'painted X length');
  expectNear(result.actual.height, result.axisLengths.y, 'painted Y length');
}

function expectTitlePosition(result) {
  expect(result.label.reference).toBe('cartesian-plot-v1');
  expectNear(result.anchor.x, result.actual.x + result.label.relX * result.actual.width, 'relative title X');
  expectNear(result.anchor.y, result.actual.y + result.label.relY * result.actual.height, 'relative title Y');
}

async function drag(page, locator, dx, dy) {
  await locator.scrollIntoViewIfNeeded();
  const bounds = await locator.boundingBox();
  expect(bounds).not.toBeNull();
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}

async function lockRatio(page) {
  const lock = page.locator('#boxPage:not([hidden]) .graph-controls-header .resizer-aspect-checkbox');
  await lock.evaluate(input => {
    if (!input.checked) {
      input.checked = true;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await ready(page, 'box');
  await expect(lock).toBeChecked();
}

async function resizeLocked(page) {
  await lockRatio(page);
  const before = await geometry(page, 'box');
  await drag(page, page.locator('#boxPage:not([hidden]) .svgbox .resizer-vertical').first(), 97, 0);
  await ready(page, 'box');
  const after = await geometry(page, 'box');
  expectGeometry(after);
  expect(Math.abs(after.actual.width - before.actual.width)).toBeGreaterThan(5);
  expect(Math.abs(after.ratio / before.ratio - 1)).toBeLessThanOrEqual(0.01);
  return after;
}

async function reopen(page, archive) {
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'box' });
  await waitForDocumentOpenComplete(page);
}

for (const type of ['box', 'scatter', 'line']) {
  test('ordinary ' + type + ' publishes painted primary-axis geometry', async ({ page }) => {
    test.setTimeout(90000);
    await setup(page);
    await openOrdinary(page, type);
    expectGeometry(await geometry(page, type));
  });
}

test('ordinary Box spacing changes the painted rail but not its allocation', async ({ page }) => {
  test.setTimeout(90000);
  await setup(page);
  await openOrdinary(page, 'box');
  const before = await geometry(page, 'box');
  expectGeometry(before);
  // The ordinary control accepts 0.2–1.0; use two distinct non-unit
  // values and then restore the full allocation without changing its size.
  for (const spacing of [0.75, 0.5, 1]) {
    await page.locator('#boxPlot svg line[data-axis-control="1"][data-axis-key="x"]').first().dispatchEvent('click');
    const input = page.getByLabel('Dataset spacing', { exact: true });
    await expect(input).toBeVisible();
    await input.fill(String(spacing));
    await input.press('Enter');
    await ready(page, 'box');
    const after = await geometry(page, 'box');
    expectGeometry(after);
    expectNear(after.actual.width, before.actual.width * spacing, 'spacing-adjusted painted width');
    expectNear(after.allocationRect.width, before.allocationRect.width, 'unmodified allocation');
    expectNear(after.actual.height, before.actual.height, 'orthogonal rail');
  }
});

for (const { key, ids } of nativeGraphs) {
  test(key + ' native Box owners retain painted geometry on cold reopen', async ({ page }) => {
    test.skip(privateWitnessUnavailable(key), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Controlled original native file required.');
    test.setTimeout(150000);
    await setup(page);
    await loadNative(page, process.env[key], ids);
    const before = new Map();
    for (const id of ids) {
      await activateNative(page, id);
      const result = await geometry(page, 'box');
      expectGeometry(result);
      before.set(id, result);
    }
    await reopen(page, await buildWorkspaceArchive(page));
    for (const id of ids) {
      await activateNative(page, id);
      const result = await geometry(page, 'box');
      expectGeometry(result);
      for (const dimension of ['x', 'y', 'width', 'height']) {
        expectNear(result.actual[dimension], before.get(id).actual[dimension], 'cold native ' + dimension);
      }
    }
  });
}

test('native Box title drag and ratio lock use the same painted coordinates', async ({ page }) => {
  const key = 'GRAPHITIX_CARTESIAN_GEOMETRY_GELCOMPONENT';
  test.skip(privateWitnessUnavailable(key), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Controlled original native file required.');
  test.setTimeout(150000);
  await setup(page);
  const id = 'BAC19EA9-A5CA-4869-B198-CBB97877E618';
  await loadNative(page, process.env[key], [id]);
  await activateNative(page, id);
  const initial = await geometry(page, 'box');
  await drag(page, page.locator('#boxPlot svg text[data-font-role="graphTitle"]').first(), 17, -8);
  await ready(page, 'box');
  const moved = await geometry(page, 'box');
  expect(Math.abs(moved.anchor.x - initial.anchor.x)).toBeGreaterThan(5);
  expectTitlePosition(moved);
  const resized = await resizeLocked(page);
  expectTitlePosition(resized);
  expectNear(resized.anchor.x, resized.actual.x + moved.label.relX * resized.actual.width, 'title after resize');
});

test('native horizontal Box reconstructs a valid locked frame from its published geometry', async ({ page }) => {
  const { key, ids } = nativeGraphs[0];
  test.skip(privateWitnessUnavailable(key), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Controlled original native file required.');
  test.setTimeout(90000);
  await setup(page);
  await loadNative(page, process.env[key], [ids[1]]);
  await activateNative(page, ids[1]);
  const locked = await page.evaluate(() => {
    const tab = Main.session.getActiveTab();
    const root = Shared.workspaceTabs.getMountedRoot(tab.id, 'box');
    const plan = Shared.cartesianLayout.readPublishedPlan(root.querySelector('.svgbox'), {
      tabId: tab.id, component: 'box'
    });
    return Shared.cartesianLayout.resolveLockedRenderGeometry({
      userFrame: plan.userFrame, transaction: { plan, plotRatio: plan.axisLengths.x / plan.axisLengths.y }
    });
  });
  expect(locked.valid).toBe(true);
  await resizeLocked(page);
});

// Exact pre-refactor witnesses captured in #2611, including the stale absolute
// title coordinates after resizing. Keep both full and lite archives immutable.
const legacy = [
  { kind: 'native', cache: 'full', sha: '0af251f3251fcd5b6b9bdceb2972e7cd3c7ee9f702c7b78277d1e8f4cd188886' },
  { kind: 'native', cache: 'lite', sha: '3d66c0c204bf1925ab40980663263bca8237bec24fb7b4f197d3925b25f49466' },
  { kind: 'ordinary', cache: 'full', sha: 'f8e431704001a54ff3c3b6b9897729cf15dcaea5627d678e64e9ef177198d483' },
  { kind: 'ordinary', cache: 'lite', sha: '1597558895c91babab0797ae1b39910131380173265586f0ef1f7cbd3c7dc173' }
];
const expectedLegacy = {
  native: { actual: { x: 17, y: 38, width: 385, height: 192.3333333333 }, anchor: { x: 211.9919313961, y: 1.5108945751 } },
  ordinary: { actual: { x: 36, y: 38, width: 231.75, height: 192 }, anchor: { x: 174.4493905464, y: 14.0003051758 } }
};

for (const { kind, cache, sha } of legacy) {
  test('legacy Box ' + kind + ' ' + cache + ' archive migrates the displayed title exactly once', async ({ page }) => {
    const filename = process.env[legacyKey] && path.join(process.env[legacyKey], kind + '-' + cache + '.graph');
    test.skip(externalFixtureUnavailable(legacyKey, filename), '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=external-fixture-provisioning] Exact pre-refactor archive witness required.');
    test.setTimeout(150000);
    const bytes = fs.readFileSync(filename);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha);
    await setup(page);
    await openWorkspaceArchiveBuffer(page, bytes, { componentType: 'box' });
    await waitForDocumentOpenComplete(page);
    const activate = () => kind === 'native' ? activateNative(page, nativeGraphs[0].ids[1]) : ready(page, 'box');
    await activate();
    const result = await geometry(page, 'box');
    expectGeometry(result);
    expectTitlePosition(result);
    for (const key of ['x', 'y', 'width', 'height']) {
      expectNear(result.actual[key], expectedLegacy[kind].actual[key], 'legacy rail ' + key);
    }
    for (const key of ['x', 'y']) {
      expectNear(result.anchor[key], expectedLegacy[kind].anchor[key], 'legacy displayed title ' + key);
    }
    await reopen(page, await buildWorkspaceArchive(page, {
      useWorker: false, includeRenderCacheInSnapshot: cache === 'full',
      captureRenderCacheBeforeSnapshot: cache === 'full'
    }));
    await activate();
    const restored = await geometry(page, 'box');
    expectGeometry(restored);
    expectTitlePosition(restored);
    expect(restored.label).toEqual(result.label);
    for (const key of ['x', 'y']) expectNear(restored.anchor[key], result.anchor[key], 'resaved title ' + key);
  });
}
