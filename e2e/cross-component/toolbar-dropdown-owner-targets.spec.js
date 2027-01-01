'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { COMPONENT_CATALOG } = require('../../test-support/componentCatalog');
const { waitForOwnerReady } = require('../../test-support/readiness');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome, clickExpectedExampleButton } = require('../helpers/workspaceDriver');
const { activateToolbarSection, clickExampleButton, selectReplicateMode } = require('../helpers/uiDriver');
const { presentationPanel, selectLegend } = require('../helpers/graphPresentationToolbar');

const TEXT_SCOPE_COMPONENTS = [
  { type: 'box', axisRoles: ['yTitle'], legend: true },
  { type: 'scatter', axisRoles: ['xTitle', 'yTitle'], legend: true },
  { type: 'pca', axisRoles: ['xTitle', 'yTitle'], legend: true },
  { type: 'line', axisRoles: ['xTitle', 'yTitle'], legend: true },
  { type: 'roc', axisRoles: ['xTitle', 'yTitle'], legend: true },
  { type: 'survival', axisRoles: ['xTitle', 'yTitle'], legend: true },
  { type: 'hist', axisRoles: ['xTitle', 'yTitle'], legend: true },
  { type: 'pie', axisRoles: [], legend: true }
];

const COMPONENT_TEXT_ROUTES = [
  { type: 'venn', targets: [{ role: 'setLabel' }, { role: 'xTitle', mode: 'upset' }, { role: 'yTitle', mode: 'upset' }] },
  { type: 'heatmap', targets: [{ role: 'rowLabel' }, { role: 'columnLabel' }, { role: 'scaleTick' }] },
  { type: 'surface', targets: [{ role: 'xTick' }, { role: 'yTick' }, { role: 'zTick' }, { role: 'scaleTick' }] },
  { type: 'pie', targets: [{ role: 'seriesLabel' }, { role: 'annotation', enable: '#pieShowPercents' }] }
];

const LEGEND_OWNERS = ['line', 'scatter', 'box', 'pca', 'hist', 'roc', 'survival', 'pie'];

const evidenceRoot = path.resolve(process.cwd(), 'artifacts/toolbar-body-grouping-2026-12-28/review/dropdown-composition/conditional-final-2026-12-30');

function catalogComponent(type) {
  const component = COMPONENT_CATALOG.find(item => item.type === type);
  if (!component) throw new Error(`Missing component catalog entry for ${type}`);
  return component;
}

async function openExampleOwner(page, component) {
  await installLocalCdnOverrides(page);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true });
  await clickExpectedExampleButton(page, component.exampleButtonId);
  if (component.type === 'box') {
    await page.setViewportSize({ width: 1400, height: 900 });
    await refreshToolbar(page, component);
    await selectReplicateMode(page, component, 'grouped');
    await clickExampleButton(page, component);
  }
  const ownerId = await page.evaluate(() => Main.session.getActiveTab().id);
  const ready = () => waitForOwnerReady(page, {
    type: component.type,
    pageId: component.pageId,
    expectedTabId: ownerId,
    requireIdle: true,
    requirePublished: true
  });
  await ready();
  return { ownerId, ready };
}

async function ensureLegendVisible(page, component, ownerId) {
  const root = page.locator(`#${component.pageId}:not([hidden])`);
  const showLegend = root.locator(`#${component.type}ShowLegend`);
  if (!await showLegend.count() || await showLegend.isChecked()) return;
  let openedOptions = false;
  if (!await showLegend.isVisible()) {
    await root.locator('.resizer-options-summary').click();
    openedOptions = true;
  }
  await expect(showLegend).toBeVisible();
  await showLegend.check();
  if (openedOptions) await page.keyboard.press('Escape');
  await waitForOwnerReady(page, {
    type: component.type,
    pageId: component.pageId,
    expectedTabId: ownerId,
    requireIdle: true,
    requirePublished: true
  });
}

async function selectMountedTextTarget(page, type, target) {
  const component = catalogComponent(type);
  const rootSvg = type === 'venn' ? '#stage' : `#${type}Svg`;
  const root = `#${component.pageId}:not([hidden]) ${rootSvg}`;
  const targets = target === 'legend'
    ? page.locator(`${root} text[data-font-role="legend"], ${root} [data-legend-viewport-content="true"] text`)
    : page.locator(`${root} text[data-font-role="${target}"]`);
  const locator = targets.filter({ visible: true }).first();
  await expect(locator, `${type} ${target} text target`).toBeVisible();
  const paintedLine = locator.locator(':scope > tspan').first();
  if (await paintedLine.count()) await paintedLine.click();
  else await locator.click();
  await expect(page.locator('.font-controls-panel')).toBeVisible();
}

async function ensureCheckboxEnabled(page, component, ownerId, ready, selector) {
  const root = page.locator(`#${component.pageId}:not([hidden])`);
  const control = root.locator(selector);
  if (await control.isChecked()) return;
  let openedOptions = false;
  if (!await control.isVisible()) {
    await root.locator('.resizer-options-summary').click();
    openedOptions = true;
  }
  await expect(control).toBeVisible();
  await control.check();
  if (openedOptions) await page.keyboard.press('Escape');
  await ready();
  expect(await page.evaluate(() => Main.session.getActiveTab().id)).toBe(ownerId);
}

async function refreshToolbar(page, component) {
  await page.evaluate(pageId => {
    const root = document.querySelector(`#${pageId}:not([hidden]) .workspace-toolbar`);
    window.Shared?.toolbarOverflow?.refresh?.(root);
  }, component.pageId);
}

async function inspectTextDisclosure(page, component, target, label, expectedRows, width, file) {
  await page.setViewportSize({ width, height: 560 });
  await refreshToolbar(page, component);
  await activateToolbarSection(page, component, 'Format');
  const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
  const section = toolbar.locator('.workspace-toolbar__section--active');
  const trigger = section.locator(`[data-ribbon-disclosure="1"][aria-label="${label}"]`);
  await expect(trigger, `${component.type} ${target} ${label} trigger`).toBeVisible();
  await trigger.click();
  const tray = section.locator(`.ribbon-tray[aria-label="${label}"]:visible`).last();
  await expect(tray).toBeVisible();
  const panel = page.locator('.font-controls-panel');
  await expect(panel.locator('.font-controls-panel__field--scope')).toBeVisible();
  const rows = await tray.locator('.ribbon-form-row:visible').evaluateAll(nodes =>
    nodes.map(node => node.textContent.trim().replace(/\s+/g, ' ')));
  expect(rows, `${component.type} ${target} ${label} row order`).toHaveLength(expectedRows.length);
  expectedRows.forEach((value, index) => expect(rows[index]).toContain(value));
  const geometry = await tray.evaluate(node => ({
    clientWidth: node.clientWidth,
    scrollWidth: node.scrollWidth,
    viewportWidth: innerWidth,
    rows: [...node.querySelectorAll('.ribbon-form-row')].filter(row => row.getClientRects().length > 0)
      .map(row => { const rect = row.getBoundingClientRect(); return { x: rect.x, right: rect.right, height: rect.height }; })
  }));
  expect(geometry.scrollWidth, `${component.type} ${target} ${label} horizontal overflow`).toBeLessThanOrEqual(geometry.clientWidth);
  expect(geometry.rows.every(row => row.x >= 0 && row.right <= geometry.viewportWidth && row.height >= 24)).toBe(true);
  const imagePath = path.join(evidenceRoot, 'text', 'targets', file);
  fs.mkdirSync(path.dirname(imagePath), { recursive: true });
  await page.screenshot({ path: imagePath });
  await page.keyboard.press('Escape');
  await expect(tray).toBeHidden();
  return { rows, geometry, file };
}

for (const route of TEXT_SCOPE_COMPONENTS) {
  test(`${route.type}: axis and Legend Text groups fit their mounted targets`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const component = catalogComponent(route.type);
    const { ownerId } = await openExampleOwner(page, component);
    const browser = testInfo.project.name;
    const targetResults = [];

    if (route.legend) {
      await page.setViewportSize({ width: 1400, height: 900 });
      await refreshToolbar(page, component);
      await ensureLegendVisible(page, component, ownerId);
      await page.setViewportSize({ width: 320, height: 560 });
      await refreshToolbar(page, component);
    }

    for (const target of [...route.axisRoles, ...(route.legend ? ['legend'] : [])]) {
      await page.setViewportSize({ width: 1400, height: 900 });
      await refreshToolbar(page, component);
      await selectMountedTextTarget(page, route.type, target);
      await page.setViewportSize({ width: 320, height: 560 });
      await refreshToolbar(page, component);
      const narrow = await inspectTextDisclosure(page, component, target, 'Text',
        ['Font', 'Size', 'Color', 'Format', 'Alignment'], 320,
        `${route.type}-${target}-text-320x560-${browser}.png`);

      const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
      const section = toolbar.locator('.workspace-toolbar__section--active');
      const widths = [];
      for (const width of [360, 480, 600, 720]) {
        await page.setViewportSize({ width, height: 560 });
        await refreshToolbar(page, component);
        const labels = await section.locator('[data-ribbon-disclosure="1"]:visible')
          .evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
        widths.push({ width, labels });
      }
      const styleWidth = widths.find(item => item.labels.includes('Text style'))?.width;
      const textStyle = styleWidth === undefined ? null : await inspectTextDisclosure(page, component, target, 'Text style',
        ['Format', 'Alignment'], styleWidth,
        `${route.type}-${target}-text-style-${styleWidth}x560-${browser}.png`);
      targetResults.push({ target, styleWidth: styleWidth ?? null, textStyleAvailable: textStyle !== null, widths, narrow, textStyle });
    }

    fs.writeFileSync(path.join(evidenceRoot, 'text', 'targets', `${route.type}-target-groups-${browser}.json`), JSON.stringify({
      type: route.type, browser, ownerId, viewport: { narrow: { width: 320, height: 560 }, textStyleHeight: 560 }, targets: targetResults
    }, null, 2) + '\n');
  });
}

for (const route of COMPONENT_TEXT_ROUTES) {
  test(`${route.type}: component-specific Text roles fit their mounted targets`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const component = catalogComponent(route.type);
    const { ownerId, ready } = await openExampleOwner(page, component);
    const browser = testInfo.project.name;
    const targetResults = [];

    for (const target of route.targets) {
      await page.setViewportSize({ width: 1400, height: 900 });
      await refreshToolbar(page, component);
      if (target.mode) {
        await page.locator(`#${component.pageId}:not([hidden]) #${component.type}PlotType`)
          .selectOption(target.mode);
        await ready();
      }
      if (target.enable) await ensureCheckboxEnabled(page, component, ownerId, ready, target.enable);
      await selectMountedTextTarget(page, route.type, target.role);
      await page.setViewportSize({ width: 320, height: 560 });
      await refreshToolbar(page, component);
      const narrow = await inspectTextDisclosure(page, component, target.role, 'Text',
        ['Font', 'Size', 'Color', 'Format', 'Alignment'], 320,
        `${route.type}-${target.mode || 'default'}-${target.role}-text-320x560-${browser}.png`);

      const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
      const section = toolbar.locator('.workspace-toolbar__section--active');
      const widths = [];
      for (const width of [360, 480, 600, 720]) {
        await page.setViewportSize({ width, height: 560 });
        await refreshToolbar(page, component);
        const labels = await section.locator('[data-ribbon-disclosure="1"]:visible')
          .evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
        widths.push({ width, labels });
      }
      const styleWidth = widths.find(item => item.labels.includes('Text style'))?.width;
      const textStyle = styleWidth === undefined ? null : await inspectTextDisclosure(page, component, target.role, 'Text style',
        ['Format', 'Alignment'], styleWidth,
        `${route.type}-${target.mode || 'default'}-${target.role}-text-style-${styleWidth}x560-${browser}.png`);
      targetResults.push({ ...target, styleWidth: styleWidth ?? null, textStyleAvailable: textStyle !== null, widths, narrow, textStyle });
    }

    fs.writeFileSync(path.join(evidenceRoot, 'text', 'targets', `${route.type}-component-text-${browser}.json`), JSON.stringify({
      type: route.type, browser, ownerId, targets: targetResults
    }, null, 2) + '\n');
  });
}

for (const type of LEGEND_OWNERS) {
  test(`${type}: Legend Spacing, Samples and Frame retain their conditional fields`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const component = catalogComponent(type);
    const { ownerId, ready } = await openExampleOwner(page, component);
    const browser = testInfo.project.name;
    await page.setViewportSize({ width: 1400, height: 900 });
    await refreshToolbar(page, component);
    await ensureLegendVisible(page, component, ownerId);
    await selectLegend(page, type);
    await page.setViewportSize({ width: 320, height: 560 });
    await refreshToolbar(page, component);
    await activateToolbarSection(page, component, 'Format');
    const panel = presentationPanel(page, type, 'legend');
    const layoutField = key => panel.locator(`[data-legend-layout-field="${key}"]`);
    const toolbar = page.locator(`#${component.pageId}:not([hidden]) .workspace-toolbar`);
    const section = toolbar.locator('.workspace-toolbar__section--active');
    const openGroup = async label => {
      await page.setViewportSize({ width: 1400, height: 900 });
      await refreshToolbar(page, component);
      await selectLegend(page, type);
      await page.setViewportSize({ width: 320, height: 560 });
      await refreshToolbar(page, component);
      await activateToolbarSection(page, component, 'Format');
      const trigger = section.locator(`[data-ribbon-disclosure="1"][aria-label="${label}"]`);
      await expect(trigger, `${type} ${label} trigger`).toBeVisible();
      await trigger.click();
      const tray = section.locator(`.ribbon-tray[aria-label="${label}"]:visible`).last();
      await expect(tray).toBeVisible();
      const rows = await tray.locator('.ribbon-form-row:visible').evaluateAll(nodes =>
        nodes.map(node => node.textContent.trim().replace(/\s+/g, ' ')));
      const geometry = await tray.evaluate(node => ({
        clientWidth: node.clientWidth,
        scrollWidth: node.scrollWidth,
        viewportWidth: innerWidth,
        rows: [...node.querySelectorAll('.ribbon-form-row')].filter(row => row.getClientRects().length > 0)
          .map(row => { const rect = row.getBoundingClientRect(); return { x: rect.x, right: rect.right, height: rect.height }; })
      }));
      expect(geometry.scrollWidth, `${type} ${label} horizontal overflow`).toBeLessThanOrEqual(geometry.clientWidth);
      expect(geometry.rows.every(row => row.x >= 0 && row.right <= geometry.viewportWidth && row.height >= 24)).toBe(true);
      return { tray, rows, geometry };
    };
    const captureOwner = () => page.evaluate(type => {
      const tab = Main.session.getActiveTab();
      const svg = document.querySelector(`#${type}Page:not([hidden]) #${type}Svg`);
      const plot = svg?.closest('.svgbox')?.dataset || {};
      return {
        payloadLayout: Components[type].getPayload({ tabId: tab.id }).config.legendLayout ?? null,
        data: tab.payload.data,
        plotRect: [plot.cartesianPlotX, plot.cartesianPlotY, plot.cartesianPlotWidth, plot.cartesianPlotHeight]
      };
    }, type);
    const baseline = await captureOwner();
    const field = key => layoutField(key);
    const files = [];
    let rowGapState = null;
    let minimumPitchState = null;
    let wrapState = null;

    const spacingAuto = await openGroup('Spacing');
    expect(await field('rowSpacingMode')).toHaveValue('auto');
    await expect(field('rowGapPx')).toBeHidden();
    await expect(field('rowPitchPx')).toBeHidden();
    await expect(field('labelWidthPx')).toBeVisible();
    await expect(field('lineSpacingPx')).toBeVisible();
    expect(spacingAuto.rows.map(row => row.split(' ')[0])).toEqual(['Row', 'Wrap', 'Label']);
    const autoImage = `${type}-legend-spacing-auto-320x560-${browser}.png`;
    const autoPath = path.join(evidenceRoot, 'legend', 'owner-conditional-2026-12-31', autoImage);
    fs.mkdirSync(path.dirname(autoPath), { recursive: true });
    await page.screenshot({ path: autoPath });
    files.push(autoImage);
    await page.keyboard.press('Escape');
    await expect(spacingAuto.tray).toBeHidden();

    await openGroup('Spacing');
    await field('rowSpacingMode').selectOption('rowGapPx');
    await ready();
    await expect(field('rowGapPx')).toBeVisible();
    await expect(field('rowPitchPx')).toBeHidden();
    await field('rowGapPx').fill('10');
    await field('rowGapPx').press('Tab');
    await ready();
    let current = await captureOwner();
    expect(current.payloadLayout).toEqual({ rowGapPx: 10 });
    expect(current.data).toEqual(baseline.data);
    expect(current.plotRect).toEqual(baseline.plotRect);
    rowGapState = current;
    const rowGapImage = `${type}-legend-spacing-row-gap-320x560-${browser}.png`;
    const rowGapPath = path.join(evidenceRoot, 'legend', 'owner-conditional-2026-12-31', rowGapImage);
    await page.screenshot({ path: rowGapPath });
    files.push(rowGapImage);
    await page.keyboard.press('Escape');

    await openGroup('Spacing');
    await field('rowSpacingMode').selectOption('rowPitchPx');
    await ready();
    await expect(field('rowGapPx')).toBeHidden();
    await expect(field('rowPitchPx')).toBeVisible();
    await field('rowPitchPx').fill('24');
    await field('rowPitchPx').press('Tab');
    await ready();
    current = await captureOwner();
    expect(current.payloadLayout).toEqual({ rowPitchPx: 24 });
    expect(current.data).toEqual(baseline.data);
    expect(current.plotRect).toEqual(baseline.plotRect);
    minimumPitchState = current;
    const pitchImage = `${type}-legend-spacing-minimum-pitch-320x560-${browser}.png`;
    const pitchPath = path.join(evidenceRoot, 'legend', 'owner-conditional-2026-12-31', pitchImage);
    await page.screenshot({ path: pitchPath });
    files.push(pitchImage);
    await page.keyboard.press('Escape');

    await openGroup('Spacing');
    await field('rowSpacingMode').selectOption('auto');
    await ready();
    await expect(field('rowGapPx')).toBeHidden();
    await expect(field('rowPitchPx')).toBeHidden();
    await field('labelWidthPx').fill('80');
    await field('labelWidthPx').press('Tab');
    await ready();
    await field('lineSpacingPx').fill('18');
    await field('lineSpacingPx').press('Tab');
    await ready();
    current = await captureOwner();
    expect(current.payloadLayout).toEqual({ labelWidthPx: 80, lineSpacingPx: 18 });
    expect(current.data).toEqual(baseline.data);
    expect(current.plotRect).toEqual(baseline.plotRect);
    wrapState = current;
    const wrapImage = `${type}-legend-spacing-wrap-line-height-320x560-${browser}.png`;
    const wrapPath = path.join(evidenceRoot, 'legend', 'owner-conditional-2026-12-31', wrapImage);
    await page.keyboard.press('Escape');
    const wrapGroup = await openGroup('Spacing');
    expect(wrapGroup.rows.map(row => row.split(' ')[0])).toEqual(['Row', 'Wrap', 'Label']);
    await expect(field('labelWidthPx')).toHaveValue('80');
    await expect(field('lineSpacingPx')).toHaveValue('18');
    await page.screenshot({ path: wrapPath });
    files.push(wrapImage);
    await page.keyboard.press('Escape');

    const samples = await openGroup('Samples');
    expect(samples.rows).toHaveLength(3);
    expect(samples.rows[0]).toContain('Sample width');
    expect(samples.rows[1]).toContain('Match series marker sizes');
    expect(samples.rows[2]).toContain('Text gap');
    for (const key of ['sampleWidthPx', 'matchMarkers', 'sampleGapPx']) await expect(field(key)).toBeVisible();
    const samplesImage = `${type}-legend-samples-320x560-${browser}.png`;
    const samplesPath = path.join(evidenceRoot, 'legend', 'owner-conditional-2026-12-31', samplesImage);
    await page.screenshot({ path: samplesPath });
    files.push(samplesImage);
    await page.keyboard.press('Escape');

    const frame = await openGroup('Frame');
    const frameRows = frame.rows;
    expect(frameRows).toHaveLength(3);
    expect(frameRows[0]).toContain('Legend border');
    expect(frameRows[1]).toContain('Pattern');
    expect(frameRows[2]).toContain('Transparency');
    for (const selector of [
      '.font-controls-panel__field--legend-border',
      '.font-controls-panel__field--legend-pattern',
      '.font-controls-panel__field--legend-transparency'
    ]) await expect(panel.locator(selector)).toBeVisible();
    const frameImage = `${type}-legend-frame-320x560-${browser}.png`;
    const framePath = path.join(evidenceRoot, 'legend', 'owner-conditional-2026-12-31', frameImage);
    await page.screenshot({ path: framePath });
    files.push(frameImage);
    await page.keyboard.press('Escape');

    fs.writeFileSync(path.join(evidenceRoot, 'legend', 'owner-conditional-2026-12-31', `${type}-conditional-ledger-${browser}.json`), JSON.stringify({
      type, browser, ownerId, viewport: { width: 320, height: 560 },
      spacingModes: ['auto', 'rowGapPx', 'rowPitchPx', 'auto'],
      rowGapPx: 10, rowPitchPx: 24, labelWidthPx: 80, lineSpacingPx: 18,
      samplesRows: samples.rows, frameRows, state: {
        automatic: baseline.payloadLayout,
        rowGap: rowGapState.payloadLayout,
        minimumPitch: minimumPitchState.payloadLayout,
        wrapAndLineSpacing: wrapState.payloadLayout
      }, geometry: {
        baselinePlotRect: baseline.plotRect,
        rowGapPlotRect: rowGapState.plotRect,
        minimumPitchPlotRect: minimumPitchState.plotRect,
        wrapAndLineSpacingPlotRect: wrapState.plotRect,
        sourceDataInvariant: true
      }, captures: files
    }, null, 2) + '\n');
  });
}
