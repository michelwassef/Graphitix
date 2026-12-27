'use strict';

const { expect } = require('@playwright/test');

function componentRoot(page, type) {
  return page.locator(`#${type}Page:not([hidden])`);
}

function fontPanel(page) {
  return page.locator('.font-controls-panel');
}

function presentationPanel(page, type, name) {
  return componentRoot(page, type)
    .locator(`.font-toolbar-host--visible > .workspace-toolbar__panel[data-presentation-panel="${name}"]`);
}

async function clickGraphTarget(page, type, selector, group) {
  const target = componentRoot(page, type).locator(`#${type}Svg ${selector}`).first();
  await target.waitFor({ state: 'visible', timeout: 15000 });
  await target.click();
  const panel = presentationPanel(page, type, group);
  await expect(panel).toBeVisible({ timeout: 10000 });
  await expect(fontPanel(page)).toBeVisible({ timeout: 10000 });
  return panel;
}

async function selectLegend(page, type) {
  const panel = presentationPanel(page, type, 'legend');
  if (!await panel.isVisible().catch(() => false)) {
    const target = componentRoot(page, type)
      .locator(`#${type}Svg text[data-font-role="legend"], #${type}Svg [data-legend-viewport-content="true"] text`)
      .first();
    await target.waitFor({ state: 'visible', timeout: 15000 });
    // Wrapped legend labels are <text> with line <tspan>s. The center of the
    // whole text box can fall between lines, where SVG hit-testing reaches
    // only the root <svg>; click a painted line instead.
    const line = target.locator(':scope > tspan').first();
    await (await line.count() ? line : target).click();
  }
  await expect(panel).toBeVisible({ timeout: 10000 });
  return panel;
}

async function selectTitle(page, type, role = 'graphTitle') {
  const panel = presentationPanel(page, type, 'title');
  if (!await panel.isVisible().catch(() => false)) {
    return clickGraphTarget(page, type, `[data-font-role="${role}"]`, 'title');
  }
  await expect(panel).toBeVisible({ timeout: 10000 });
  return panel;
}

async function legendLayoutControls(page, type) {
  const panel = await selectLegend(page, type);
  const field = key => panel.locator(`[data-legend-layout-field="${key}"]`);
  await expect(field('sampleWidthPx')).toBeVisible({ timeout: 10000 });
  return { panel, field };
}

async function legendEntriesControls(page, type) {
  const panel = await selectLegend(page, type);
  const toggle = panel.locator('[data-legend-entries-toggle]');
  await expect(toggle).toBeVisible({ timeout: 10000 });
  const details = panel.locator('[data-legend-membership-controls]');
  if (!await details.isVisible().catch(() => false)) {
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click();
  }
  await expect(details).toBeVisible({ timeout: 10000 });
  return { panel, details, fields: details.locator('[data-legend-occurrence-id]') };
}

async function clickVisiblePoint(page, type) {
  // Other controls in a test can leave the chart scrolled above the viewport;
  // bring the plot back to the center before asking which point is hit-testable.
  const plot = componentRoot(page, type).locator(`#${type}Plot`).first();
  await plot.waitFor({ state: 'visible', timeout: 15000 });
  await plot.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await page.waitForTimeout(150);
  const points = componentRoot(page, type)
    .locator(`#${type}Plot [data-${type}-point-interaction]:not([data-point-proxy="1"])`);
  await points.first().waitFor({ state: 'attached', timeout: 15000 });
  const target = await points.evaluateAll(nodes => {
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      for (const dx of [0.5, 0.25, 0.75]) {
        for (const dy of [0.5, 0.25, 0.75]) {
          // Use whole-pixel coordinates like real pointer input; fractional SVG
          // hit tests can differ between browsers.
          const x = Math.round(rect.left + rect.width * dx);
          const y = Math.round(rect.top + rect.height * dy);
          if (node.contains(document.elementFromPoint(x, y))) return { x, y };
        }
      }
    }
    return null;
  });
  if (!target) return false;
  await page.mouse.click(target.x, target.y);
  return true;
}

async function markerPolicyControl(page, type) {
  // Fixed marker dimensions are a marker property in the Symbol panel, which
  // opens from a plotted point like any other marker style edit.
  const input = page.locator('.font-toolbar-host--visible [data-marker-size-policy-field="fixed"]');
  if (!await input.isVisible().catch(() => false)) {
    const clicked = await clickVisiblePoint(page, type);
    expect(clicked, 'A visible plotted point must open the Symbol panel').toBe(true);
  }
  await expect(input).toBeVisible({ timeout: 10000 });
  return input;
}

module.exports = {
  componentRoot,
  fontPanel,
  presentationPanel,
  selectLegend,
  selectTitle,
  legendLayoutControls,
  legendEntriesControls,
  markerPolicyControl
};
