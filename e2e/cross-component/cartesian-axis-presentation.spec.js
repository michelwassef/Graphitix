'use strict';

const { test, expect } = require('@playwright/test');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');
const { buildWorkspaceArchive, openWorkspaceArchiveBuffer } = require('../helpers/archiveDriver');

const CARTESIAN_COMPONENTS = [
  'box', 'scatter', 'line', 'hist', 'pca', 'roc', 'survival', 'pie'
].map(type => ({ type, pageId: `${type}Page`, plotId: `${type}Plot` }));

const roleSelect = (page, type, field) => page.locator(
  `[data-cartesian-axis-presentation-host="${type}"] [data-axis-presentation-field="${field}"]`
);

async function readAxisRoles(page, component) {
  return page.locator(`#${component.plotId} [data-axis-presentation-role]`).evaluateAll(nodes => (
    nodes.map(node => ({ role: node.dataset.axisPresentationRole, hidden: node.getAttribute('display') === 'none', transform: node.getAttribute('transform') }))
  ));
}

for (const component of CARTESIAN_COMPONENTS) {
  test(`${component.type}: 2D axis options survive redraw, hide axes and offset only their own roles`, async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    if (component.type === 'pie') {
      await page.locator('#pieChartType').selectOption('stacked');
    }
    await waitForComponentOwnerReady(page, component.type, { requireIdle: true, requireMountedRoot: true });

    const frame = roleSelect(page, component.type, 'frameStyle');
    const visibility = roleSelect(page, component.type, 'axisVisibility');
    await expect(frame).toBeVisible();
    await frame.selectOption('mirrored');
    await visibility.selectOption('neither');
    await expect.poll(() => readAxisRoles(page, component)).toEqual([
      expect.objectContaining({ role: 'x', hidden: true }),
      expect.objectContaining({ role: 'y', hidden: true })
    ]);
    if (component.type === 'line') {
      const dataPaths = await page.locator('#linePlot svg').evaluate(svg =>
        [...svg.querySelectorAll('path[data-series]')].filter(path =>
          !path.closest('[data-axis-presentation-role]') && !!path.getAttribute('d')
        ).length
      );
      expect(dataPaths).toBeGreaterThan(0);
    }
    await frame.selectOption('offset');
    await expect.poll(() => readAxisRoles(page, component)).toEqual([
      expect.objectContaining({ role: 'x', hidden: true, transform: 'translate(0 10)' }),
      expect.objectContaining({ role: 'y', hidden: true, transform: 'translate(-10 0)' })
    ]);
    const config = await page.evaluate(type => window.Components[type].getPayload()?.config?.axisPresentation2d, component.type);
    expect(config).toMatchObject({ version: 1, frameStyle: 'offset', axisVisibility: 'neither' });
  });
}

test('Line: restored .graph retains both the controls and axis geometry', async ({ page }) => {
  test.setTimeout(120_000);
  const component = { type: 'line', pageId: 'linePage', plotId: 'linePlot' };
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, component, { first: true, loadExample: true });
  await roleSelect(page, 'line', 'frameStyle').selectOption('inward');
  await roleSelect(page, 'line', 'axisVisibility').selectOption('x');
  await waitForComponentOwnerReady(page, 'line', { requireIdle: true, requireMountedRoot: true });
  const before = await page.evaluate(() => window.Components.line.getPayload()?.config?.axisPresentation2d);
  expect(before).toMatchObject({ frameStyle: 'inward', axisVisibility: 'x' });
  const archive = await buildWorkspaceArchive(page, { scope: 'workspace', reason: 'e2e-cartesian-presentation' });
  await openWorkspaceArchiveBuffer(page, Buffer.from(archive.base64, 'base64'), { componentType: 'line' });
  await waitForComponentOwnerReady(page, 'line', { requireIdle: true, requireMountedRoot: true });
  await expect(roleSelect(page, 'line', 'frameStyle')).toHaveValue('inward');
  await expect(roleSelect(page, 'line', 'axisVisibility')).toHaveValue('x');
  expect(await page.evaluate(() => window.Components.line.getPayload()?.config?.axisPresentation2d)).toEqual(before);
  const roles = await readAxisRoles(page, component);
  expect(roles).toEqual([
    expect.objectContaining({ role: 'x', hidden: false }),
    expect.objectContaining({ role: 'y', hidden: true })
  ]);
});

for (const type of ['line', 'scatter']) {
  test(`${type}: large axis offset must not invent saved axis-title positions`, async ({ page }) => {
    test.setTimeout(120_000);
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, { type, pageId: `${type}Page`, plotId: `${type}Plot` },
      { first: true, loadExample: true });
    await waitForComponentOwnerReady(page, type, { requireIdle: true, requireMountedRoot: true });
    const frame = roleSelect(page, type, 'frameStyle');
    await frame.selectOption('offset');
    const host = page.locator(`[data-cartesian-axis-presentation-host="${type}"]`);
    const details = host.locator('details');
    if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
    const gap = host.locator('[data-axis-presentation-field="gapPx"]');
    await gap.fill('48');
    await gap.dispatchEvent('change');
    await expect.poll(async () => page.evaluate(component => {
      const value = window.Components[component]?.getPayload?.()?.config;
      const roles = document.querySelectorAll(`#${component}Plot [data-axis-presentation-role]`);
      const labelPositions = value?.labelPositions;
      return {
        xOffset: roles[0]?.getAttribute('transform'),
        yOffset: roles[1]?.getAttribute('transform'),
        xPosition: labelPositions?.xLabel ?? null,
        yPosition: labelPositions?.yLabel ?? null
      };
    }, type)).toEqual({
      xOffset: 'translate(0 48)', yOffset: 'translate(-48 0)',
      xPosition: null, yPosition: null
    });
    const titleOverlap = await page.locator(`#${type}Plot svg`).evaluate(svg => {
      const intersects = (a, b) => a.left < b.right && a.right > b.left
        && a.top < b.bottom && a.bottom > b.top;
      for (const [titleRole, tickRole] of [['xTitle', 'xTick'], ['yTitle', 'yTick']]) {
        const title = svg.querySelector(`[data-font-role="${titleRole}"]`);
        if (!title) continue;
        const titleRect = title.getBoundingClientRect();
        for (const tick of svg.querySelectorAll(`[data-font-role="${tickRole}"]`)) {
          if (intersects(titleRect, tick.getBoundingClientRect())) return true;
        }
      }
      return false;
    });
    expect(titleOverlap).toBe(false);
  });
}

// The settings must be owned by the original tab, even when the second tab is
// created from a payload that predates axisPresentation2d. In particular Pie
// must never hydrate a replacement payload from another tab's control mirror.
for (const type of ['box', 'line', 'pie']) {
  test(`${type}: a new same-type tab starts independently and both owners survive switching`, async ({ page }) => {
    test.setTimeout(150_000);
    const component = { type, pageId: `${type}Page`, plotId: `${type}Plot` };
    await installLocalCdnOverrides(page);
    await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
    await openComponentFromWelcome(page, component, { first: true, loadExample: true });
    if (type === 'pie') await page.locator('#pieChartType').selectOption('stacked');
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true });

    const frame = roleSelect(page, type, 'frameStyle');
    const visibility = roleSelect(page, type, 'axisVisibility');
    const firstId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
    await frame.selectOption('mirrored');
    await visibility.selectOption('x');
    await expect.poll(() => page.evaluate(t => window.Components[t].getPayload()?.config?.axisPresentation2d, type))
      .toMatchObject({ frameStyle: 'mirrored', axisVisibility: 'x' });

    await openComponentFromWelcome(page, component, { first: false, loadExample: true });
    if (type === 'pie') await page.locator('#pieChartType').selectOption('stacked');
    await waitForComponentOwnerReady(page, type, { requireMountedRoot: true });
    const secondId = await page.evaluate(() => window.Main.session.workspaceState.activeTabId);
    expect(secondId).not.toBe(firstId);

    // A fresh Pie/Box/Line must not inherit the prior owner's mirrored frame
    // or X-only visibility, even if the newly loaded payload omits these keys.
    await expect(frame).not.toHaveValue('mirrored');
    await expect(visibility).toHaveValue('both');
    await frame.selectOption('offset');
    await visibility.selectOption('neither');
    await expect.poll(() => page.evaluate(t => window.Components[t].getPayload()?.config?.axisPresentation2d, type))
      .toMatchObject({ frameStyle: 'offset', axisVisibility: 'neither' });

    for (const [tabId, expectedFrame, expectedVisibility] of [
      [firstId, 'mirrored', 'x'], [secondId, 'offset', 'neither'],
      [firstId, 'mirrored', 'x'], [secondId, 'offset', 'neither']
    ]) {
      await page.evaluate(id => window.Main.tabs.activateTab(id, { reason: 'cartesian-axis-owner-isolation' }), tabId);
      await waitForComponentOwnerReady(page, type, { requireMountedRoot: true });
      await expect(frame).toHaveValue(expectedFrame);
      await expect(visibility).toHaveValue(expectedVisibility);
      await expect.poll(() => page.evaluate(t => window.Components[t].getPayload()?.config?.axisPresentation2d, type))
        .toMatchObject({ frameStyle: expectedFrame, axisVisibility: expectedVisibility });
    }
  });
}

// The shared editor is used by every 2D Cartesian component. Its layout must
// stay compact in ordinary control panels and remain readable when they narrow.
test('Shared 2D axis controls: inline labels and responsive field-pair reflow', async ({ page }) => {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => !!window.Shared?.cartesianAxisPresentationControls)).toBe(true);

  await page.evaluate(() => {
    const panel = document.createElement('div');
    panel.className = 'config-panel';
    panel.innerHTML = '<fieldset><div class="cartesian-axis-presentation" id="axis-reflow-fixture"></div></fieldset>';
    document.body.append(panel);
    const host = document.querySelector('#axis-reflow-fixture');
    window.Shared.cartesianAxisPresentationControls.project(host, {
      frameStyle: 'mirrored', axisVisibility: 'x'
    });
  });

  for (const [width, pairOnOneRow, inlineLabels] of [
    [540, true, true], [320, false, true], [180, false, false]
  ]) {
    const geometry = await page.evaluate(nextWidth => {
      const host = document.querySelector('#axis-reflow-fixture');
      host.style.width = `${nextWidth}px`;
      const fields = [...host.querySelectorAll('.cartesian-axis-presentation__field')];
      return fields.map(field => {
        const label = field.querySelector('span').getBoundingClientRect();
        const select = field.querySelector('select').getBoundingClientRect();
        const boundary = field.getBoundingClientRect();
        return {
          top: boundary.top,
          inline: Math.abs((label.top + label.height / 2) - (select.top + select.height / 2)) < 5,
          selectWithinField: select.left >= boundary.left - 1 && select.right <= boundary.right + 1
        };
      });
    }, width);
    expect(geometry).toHaveLength(2);
    expect(geometry.every(field => field.selectWithinField)).toBe(true);
    expect(Math.abs(geometry[0].top - geometry[1].top) < 5).toBe(pairOnOneRow);
    expect(geometry.every(field => field.inline)).toBe(inlineLabels);
  }
  expect(await page.evaluate(() => window.Shared.cartesianAxisPresentationControls.read(
    document.querySelector('#axis-reflow-fixture')
  ))).toMatchObject({ frameStyle: 'mirrored', axisVisibility: 'x' });
});
