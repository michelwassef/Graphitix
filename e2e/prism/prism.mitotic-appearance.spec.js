'use strict';

const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');
const JSZip = require('jszip');
const { privateWitnessUnavailable } = require('../helpers/privateWitness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { waitForDocumentOpenComplete } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { installPrismCopyProbe, exportPrismCopy } = require('../helpers/prismCopyDriver');

test('Mitotic Index composes ordinary appearance edits and exports the actual mounted state', async ({ page }, testInfo) => {
  const fixture = process.env.GRAPHITIX_PRISM_MITOTIC_FIXTURE;
  test.skip(privateWitnessUnavailable('GRAPHITIX_PRISM_MITOTIC_FIXTURE'),
    '[skip-policy issue=GTX-053 owner=test-infrastructure expires=2026-12-31 gate=private-native-fixture-provisioning] Requires the private Mitotic Index reference');
  test.setTimeout(240_000);
  const original = await fs.readFile(fixture);
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });

  const open = async file => {
    await page.locator('#welcomeGraphFileInput').setInputFiles(file);
    await waitForDocumentOpenComplete(page);
    await page.locator('.workspace-tab').filter({ hasText: 'Mitotic Index' }).click();
    const id = await page.evaluate(() => Main.session.getActiveTab().id);
    await waitForComponentOwnerReady(page, 'line', {
      expectedTabId: id, requirePublished: true, requireIdle: true, requireMountedRoot: true
    });
    return id;
  };
  const id = await open(fixture);
  const ready = () => waitForComponentOwnerReady(page, 'line', {
    expectedTabId: id, requirePublished: true, requireIdle: true, requireMountedRoot: true
  });
  const config = () => page.evaluate(() => Components.line.getPayload({ tabId: Main.session.getActiveTab().id }).config);
  const initial = await config();
  expect(initial.groupShapes).toEqual(['square', 'triangle']);
  const assertInvisibleAxisHitTargets = async () => {
    const targets = page.locator('#linePlot [data-axis-hit-target="1"]');
    expect(await targets.count()).toBeGreaterThanOrEqual(2);
    expect(await targets.evaluateAll(nodes => nodes.map(node => ({
      stroke: getComputedStyle(node).stroke,
      fill: node.getAttribute('fill'),
      visual: node.hasAttribute('data-graphitix-visual-target'),
      pointerEvents: node.getAttribute('pointer-events')
    })))).toEqual(Array(await targets.count()).fill({
      stroke: 'none', fill: 'transparent', visual: false, pointerEvents: 'fill'
    }));
  };
  await assertInvisibleAxisHitTargets();
  const closeControls = async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  };
  const axis = async key => {
    await closeControls();
    await page.locator(`#linePage [data-axis-hit-target="1"][data-axis-key="${key}"]`).first().click({ force: true });
  };
  const series = async index => {
    await closeControls();
    await page.locator('#linePlot path[data-line-style-role="line"]').nth(index).dispatchEvent('click');
  };
  const palette = async color => {
    await page.locator(`.shared-color-picker[data-visible="1"] [data-color="${color}"]`).first().click();
    await page.keyboard.press('Escape');
  };
  const wheel = locator => locator.dispatchEvent('wheel', { deltaY: -100, deltaMode: 0, bubbles: true, cancelable: true });
  const set = async (locator, value) => {
    await locator.fill(String(value));
    await locator.dispatchEvent('change');
  };
  const changeMarker = async (index, shape, color, expectedShapes) => {
    await series(index);
    await page.locator('.line-point-controls button[aria-label="Fill / shape"]').click();
    await page.locator(`.shared-color-picker[data-visible="1"] input[value="${shape}"]`).dispatchEvent('click');
    await palette(color);
    await expect.poll(async () => (await config()).groupShapes).toEqual(expectedShapes);
  };

  await axis('x');
  await page.locator('button[title*="edit axis line color"]:visible').click();
  await palette('#000000');
  await assertInvisibleAxisHitTargets();
  await axis('x');
  await wheel(page.locator('.axis-controls-panel:visible .shared-border-style-chip').first());
  await expect.poll(async () => (await config()).axis.strokeWidth).toBeCloseTo(1.25, 6);
  await assertInvisibleAxisHitTargets();
  await series(0);
  await page.locator('button[title*="edit line color"]:visible').first().click();
  await palette('#00B050');
  await series(0);
  await wheel(page.locator('button[title*="edit line color"]:visible').first());
  await expect.poll(async () => (await config()).seriesStyles['plot:0'].lineStrokeWidth).toBeCloseTo(1.5, 6);
  await changeMarker(0, 'diamond', '#FF0000', ['diamond', 'triangle']);
  await changeMarker(1, 'circle', '#0070C0', ['diamond', 'circle']);
  await series(0);
  await set(page.getByRole('spinbutton', { name: 'Error bar thickness' }), 3);
  await series(0);
  await set(page.getByRole('slider', { name: 'Fill transparency', exact: true }), 30);
  await axis('x');
  await page.getByRole('button', { name: 'Additional ticks/lines', exact: true }).click();
  await page.locator('.axis-controls-panel__shade-row:visible').first().locator('input[type=color]').click();
  await palette('#FFFF00');
  await axis('x');
  if (!await page.locator('.axis-controls-panel__shade-row:visible').count()) {
    await page.getByRole('button', { name: 'Additional ticks/lines', exact: true }).click();
  }
  await set(page.locator('.axis-controls-panel__shade-row:visible').first().getByRole('spinbutton', { name: 'Opacity %' }), 40);
  await closeControls();
  await page.locator('#linePlot [data-additional-line-overlay="1"]').first().dispatchEvent('click');
  await page.locator('.additional-line-controls-panel[data-open="1"] .shared-border-style-chip:visible').first().click();
  await palette('#C00000');
  await axis('y');
  await page.getByRole('checkbox', { name: 'Toggle minor ticks' }).uncheck();
  await closeControls();
  await ready();

  const assertAppearance = (actual, reopened = false) => {
    expect(actual.groupShapes).toEqual(['diamond', 'circle']);
    expect(actual.axis.color.toLowerCase()).toBe('#000000');
    expect(actual.axis.strokeWidth).toBeCloseTo(1.25, 5);
    expect(actual.axis.minorTicksY).toBe(false);
    expect(Number(actual.errorBarWidth)).toBeCloseTo(3, 5);
    const control = actual.seriesStyles['plot:0'], treated = actual.seriesStyles['plot:1'];
    expect(control.lineStroke.toLowerCase()).toBe('#00b050');
    expect(control.lineStrokeWidth).toBeCloseTo(1.5, 5);
    expect(control.markerFill.toLowerCase()).toBe('#ff0000');
    expect(control.markerFillAlpha).toBeCloseTo(0.3, reopened ? 2 : 6);
    expect(treated.markerFill.toLowerCase()).toBe('#0070c0');
    expect(treated.lineStroke).toBe(initial.seriesStyles['plot:1'].lineStroke);
    expect(actual.axis.additionalTicks.x[0]).toMatchObject({
      lineColor: '#c00000', shadeColor: '#ffff00', shadeOpacity: 40, shadeEnd: 30
    });
    expect(actual.axis.additionalTicks.x[2]).toEqual(initial.axis.additionalTicks.x[2]);
  };
  const legendOffset = () => page.locator('#linePlot [data-legend-drag-contract]').first().evaluate(group => {
    const matrix = group.transform.baseVal.consolidate().matrix;
    const plot = group.ownerSVGElement.dataset;
    return { x: matrix.e - Number(plot.cartesianPlotX), y: matrix.f - Number(plot.cartesianPlotY) };
  });
  const dragLegend = async (dx, dy) => {
    const group = page.locator('#linePlot [data-legend-drag-contract]').first();
    const before = await legendOffset();
    const label = group.locator('text').first();
    // Start on a painted label, not the empty space between legend rows.
    await label.hover();
    const start = await label.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return {x:rect.x + rect.width / 2,y:rect.y + rect.height / 2};
    });
    await page.mouse.down();
    await page.mouse.move(start.x + dx, start.y + dy, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => (await config()).labelPositions.legend?.x).toEqual(expect.any(Number));
    const after = await legendOffset();
    expect(Math.abs(after.x - before.x)).toBeGreaterThan(10);
    return after;
  };
  const axisLength = () => page.locator('#linePlot svg[data-cartesian-layout-complete="true"]').evaluate(svg =>
    Number(svg.dataset.cartesianAxisLengthX));
  const resizeX = async target => {
    await axis('x');
    const input = page.locator('.axis-controls-panel__input--length:visible');
    await input.fill(String(target));
    await input.press('Enter');
    await page.locator('#linePage').getByRole('tab', {name:'General',exact:true}).click();
    await expect.poll(axisLength).toBeCloseTo(target, 0);
    await ready();
  };
  await resizeX(440);
  const moved = await dragLegend(65, 40);
  await page.getByRole('button', { name: 'View graph at actual size' }).click();
  await expect.poll(async () => page.evaluate(() => Main.session.getActiveTab().layoutState.graphView.mode)).toBe('manual');
  assertAppearance(await config());
  await page.screenshot({ path: testInfo.outputPath('combined-mounted.png') });
  await installPrismCopyProbe(page, '__mitoticCopy', original.toString('base64'), 'mitotic-index.prism');
  await page.locator('#linePage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveLine').click();
  const dialog = page.getByRole('dialog', { name: 'Save changes', exact: true });
  await expect(dialog.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30_000 });
  await page.screenshot({ path: testInfo.outputPath('save-dialog.png') });
  const exported = await exportPrismCopy(page, '__mitoticCopy');
  const before = await JSZip.loadAsync(original, { checkCRC32: true });
  const after = await JSZip.loadAsync(exported, { checkCRC32: true });
  expect(Object.keys(after.files).sort()).toEqual(Object.keys(before.files).sort());
  const changed = [];
  for (const [name, entry] of Object.entries(before.files)) {
    if (!entry.dir && !(await entry.async('nodebuffer')).equals(await after.file(name).async('nodebuffer'))) changed.push(name);
  }
  const graphId = await page.evaluate(() => Main.session.getActiveTab().prismBinding.graphId);
  expect(changed).toEqual([`graphs/${graphId}/data.bin`]);
  expect(await fs.readFile(fixture)).toEqual(original);
  const copy = testInfo.outputPath('combined.prism');
  await fs.writeFile(copy, exported);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await open(copy);
  assertAppearance(await config(), true);
  await assertInvisibleAxisHitTargets();
  expect(await axisLength()).toBeCloseTo(440, 0);
  const reopened = await legendOffset();
  expect(Math.abs(reopened.x - moved.x)).toBeLessThan(0.5);
  expect(Math.abs(reopened.y - moved.y)).toBeLessThan(0.5);
  await page.screenshot({ path: testInfo.outputPath('combined-reimported.png') });
  await dragLegend(30, 25);
  await resizeX(490);
  const movedAgain = await legendOffset();
  await installPrismCopyProbe(page, '__mitoticSecondCopy', exported.toString('base64'), 'combined.prism');
  await page.locator('#linePage').getByRole('tab', { name: 'General', exact: true }).click();
  await page.locator('#saveLine').click();
  await expect(dialog.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30_000 });
  const second = await exportPrismCopy(page, '__mitoticSecondCopy');
  const secondPath = testInfo.outputPath('second-copy.prism');
  await fs.writeFile(secondPath, second);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await open(secondPath);
  assertAppearance(await config(), true);
  expect(await axisLength()).toBeCloseTo(490, 0);
  const twice = await legendOffset();
  expect(Math.abs(twice.x - movedAgain.x)).toBeLessThan(0.5);
  expect(Math.abs(twice.y - movedAgain.y)).toBeLessThan(0.5);

  // Resize without an explicit legend edit: the existing native legend
  // follows the ordinary imported plot-relative anchor.
  expect((await config()).labelPositions.legend).toBeNull();
  await resizeX(420);
  const resizedOnly = await legendOffset();
  expect(Math.abs(resizedOnly.x - twice.x)).toBeGreaterThan(10);
  expect((await config()).labelPositions.legend).toBeNull();
  await installPrismCopyProbe(page, '__mitoticResizeOnly', second.toString('base64'), 'second-copy.prism');
  await page.locator('#saveLine').click();
  await expect(dialog.getByRole('button', { name: 'Export Prism copy', exact: true })).toBeEnabled({ timeout: 30_000 });
  const third = await exportPrismCopy(page, '__mitoticResizeOnly');
  const thirdPath = testInfo.outputPath('resize-only.prism');
  await fs.writeFile(thirdPath, third);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await open(thirdPath);
  assertAppearance(await config(), true);
  expect(await axisLength()).toBeCloseTo(420, 0);
  const final = await legendOffset();
  expect(Math.abs(final.x - resizedOnly.x)).toBeLessThan(0.5);
  expect(Math.abs(final.y - resizedOnly.y)).toBeLessThan(0.5);
});
