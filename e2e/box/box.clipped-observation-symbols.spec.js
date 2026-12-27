const { test, expect } = require('@playwright/test');
const { clickExampleButton } = require('../helpers/uiDriver');
const { installLocalCdnOverrides } = require('../helpers/vendorOverrides');
const { openComponentFromWelcome } = require('../helpers/workspaceDriver');
const { registerIssueCollectors } = require('../helpers/diagnostics');
const { waitForComponentOwnerReady } = require('../helpers/contractWaits');

// A symbol that overlaps the plot rail is a partial observation at the frame
// edge, so it must be drawn whole. Marks whose centre is far outside the rail
// stay hidden so they never paint in the margins, and the panel reports the
// observations the manual limits exclude.
function readMarkClip() {
  const svg = document.querySelector('#boxPlot svg');
  if (!svg) {
    return null;
  }
  const layer = svg.querySelector('g[data-layer="box-data"]');
  const rail = svg.querySelector('clipPath[data-box-plot-area="1"] rect');
  const mark = svg.querySelector('clipPath[data-box-mark-area="1"] rect');
  if (!layer || !rail || !mark) {
    return null;
  }
  const warning = document.querySelector('[data-box-clipped-observations]');
  const marks = Array.from(svg.querySelectorAll('[data-box-point-interaction]'))
    .map(node => {
      const payload = JSON.parse(node.getAttribute('data-box-point-interaction'));
      const cyAttr = node.getAttribute('data-point-cy');
      const cy = Number(cyAttr != null ? cyAttr : node.getAttribute('cy'));
      return { value: Number(payload.value), cy, r: Number(node.getAttribute('r')) };
    })
    .filter(entry => Number.isFinite(entry.value) && Number.isFinite(entry.cy) && Number.isFinite(entry.r));
  return {
    railTop: Number(rail.getAttribute('y')),
    railBottom: Number(rail.getAttribute('y')) + Number(rail.getAttribute('height')),
    markTop: Number(mark.getAttribute('y')),
    markBottom: Number(mark.getAttribute('y')) + Number(mark.getAttribute('height')),
    layerClip: layer.getAttribute('clip-path') || '',
    railClip: `url(#${rail.parentElement.id})`,
    glyphClips: Array.from(layer.children)
      .filter(child => child.getAttribute('data-export-layer') !== 'box-points')
      .map(child => {
        const clip = child.getAttribute('clip-path') || '';
        const innerId = child.getAttribute('data-inner-stroke-clip');
        if (innerId && clip === `url(#${innerId})`) {
          const inner = Array.from(svg.querySelectorAll('clipPath')).find(node => node.id === innerId);
          return inner?.firstElementChild?.getAttribute('clip-path') || '';
        }
        return clip;
      }),
    marks,
    warning: warning ? { hidden: warning.hidden, text: (warning.textContent || '').trim() } : null
  };
}

async function readSettledMarkClip(page) {
  await expect.poll(() => page.evaluate(readMarkClip), { timeout: 20_000 }).not.toBeNull();
  return page.evaluate(readMarkClip);
}

async function openExampleBox(page) {
  await installLocalCdnOverrides(page);
  await page.goto('/index.html', { waitUntil: 'domcontentloaded' });
  await openComponentFromWelcome(page, { type: 'box', pageId: 'boxPage' }, { first: true });
  await clickExampleButton(page, 'box');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 60_000 });
}

test('Box draws a point symbol that overlaps a manual bound whole instead of slicing it', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await openExampleBox(page);

  // 29.2 sits just below the two highest 2.0 mg observations, so their symbols
  // straddle the rail instead of being fully outside the frame.
  await page.locator('#boxYMax').fill('29.2');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
  const snapshot = await readSettledMarkClip(page);

  // Point symbols get a clip that clears the rail; geometry keeps the exact rail.
  expect(snapshot.layerClip).toContain('box-mark-area-');
  expect(snapshot.markTop).toBeLessThan(snapshot.railTop);
  expect(snapshot.glyphClips.length).toBeGreaterThan(0);
  snapshot.glyphClips.forEach(clip => expect(clip).toBe(snapshot.railClip));

  const straddling = snapshot.marks.filter(mark => mark.cy - mark.r < snapshot.railTop && mark.cy + mark.r > snapshot.railTop);
  expect(straddling.length).toBeGreaterThan(0);
  // The padded clip clears every symbol that overlaps the rail: no slicing.
  straddling.forEach(mark => expect(mark.cy - mark.r).toBeGreaterThanOrEqual(snapshot.markTop - 0.01));

  // Marks that do not overlap the rail stay hidden rather than painting in the margin.
  const farOutside = snapshot.marks.filter(mark => mark.value > 29.2 && mark.cy + mark.r < snapshot.markTop);
  expect(farOutside.length).toBeGreaterThan(0);

  expect(issues.critical).toEqual([]);
});

test('Box reports observations excluded by manual axis limits and clears the report', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await openExampleBox(page);

  await page.locator('#boxYMax').fill('29.2');
  await page.locator('#boxYMax').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
  const upper = await readSettledMarkClip(page);
  expect(upper.warning).not.toBeNull();
  expect(upper.warning.hidden).toBe(false);
  expect(upper.warning.text).toBe('5 observations are outside the plotted Y range: 5 above the Y max (29.2), up to 33.9.');

  // A one-ended lower limit reports the lower side only, and a symbol that
  // straddles the bottom rail is drawn whole there too. The bound comes from the
  // rendered data so observations stay on both sides of it as fixtures evolve.
  const auto = await readSettledMarkClip(page);
  const sortedValues = auto.marks.map(mark => mark.value).sort((a, b) => a - b);
  const target = sortedValues[Math.floor(sortedValues.length * 0.4)];
  const lowerLimit = String(Number((target - 0.05).toFixed(2)));
  await page.locator('#boxYMax').fill('');
  await page.locator('#boxYMax').press('Tab');
  await page.locator('#boxYMin').fill(lowerLimit);
  await page.locator('#boxYMin').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
  const lower = await readSettledMarkClip(page);
  expect(lower.warning.hidden).toBe(false);
  expect(lower.warning.text).toMatch(new RegExp(`^\\d+ observations are outside the plotted Y range: \\d+ below the Y min \\(${lowerLimit.replace('.', '\\.')}\\), down to [\\d.]+\\.$`));
  expect(lower.markBottom).toBeGreaterThan(lower.railBottom);
  const straddlingBottom = lower.marks.filter(mark => mark.cy + mark.r > lower.railBottom && mark.cy - mark.r < lower.railBottom);
  expect(straddlingBottom.length).toBeGreaterThan(0);
  straddlingBottom.forEach(mark => expect(mark.cy + mark.r).toBeLessThanOrEqual(lower.markBottom + 0.01));

  // Clearing the manual limits restores the automatic range and the report.
  await page.locator('#boxYMin').fill('');
  await page.locator('#boxYMin').press('Tab');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
  const cleared = await readSettledMarkClip(page);
  expect(cleared.warning.hidden).toBe(true);
  expect(cleared.warning.text).toBe('');

  expect(issues.critical).toEqual([]);
});

function readBoxRenderedBarRail(){
  const svg = document.querySelector('#boxPlot svg');
  const rect = svg?.querySelector('clipPath[data-box-plot-area="1"] rect');
  const xAxis = svg?.querySelector('line[data-box-primary-axis="x"]');
  const yAxis = svg?.querySelector('line[data-box-primary-axis="y"]');
  if(!rect || !xAxis || !yAxis) return null;
  return {
    railRight: Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')),
    railBottom: Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')),
    axisRight: Number(xAxis.getAttribute('x2')),
    axisBottom: Math.max(Number(yAxis.getAttribute('y1')), Number(yAxis.getAttribute('y2')))
  };
}

test('Box bar clipping uses the rendered axes even when the Cartesian layout plan disagrees', async ({ page }) => {
  test.setTimeout(120_000);
  const issues = registerIssueCollectors(page);
  await openExampleBox(page);
  await page.locator('#boxGraphType').selectOption('bar');
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });

  // Reproduce the mismatched frame seen with some imported Prism dimensions.
  // The Cartesian plan is the viewport proposal; only the rendered axes are
  // authoritative for clipping the marks already drawn in the data layer.
  await page.evaluate(() => {
    const layout = window.Shared.cartesianLayout;
    const original = layout.planCartesianLayout;
    layout.planCartesianLayout = function(input) {
      const plan = original.call(this, input);
      if(input?.owner?.component !== 'box') return plan;
      return {
        ...plan,
        plotRect: { ...plan.plotRect, height: plan.plotRect.height - 48, width: plan.plotRect.width - 16 }
      };
    };
    window.Components.box.draw({ force: true, renderImpact: 'structural', reason: 'test-rendered-bar-rail' });
  });

  await expect.poll(() => page.evaluate(readBoxRenderedBarRail), { timeout: 30_000 }).not.toBeNull();
  const frame = await page.evaluate(readBoxRenderedBarRail);

  expect(frame.railBottom).toBeCloseTo(frame.axisBottom, 3);
  expect(frame.railRight).toBeCloseTo(frame.axisRight, 3);

  await page.locator('#boxFlipAxes').check();
  await waitForComponentOwnerReady(page, 'box', { requireMountedRoot: true, requireIdle: true, timeout: 30_000 });
  const flipped = await page.evaluate(readBoxRenderedBarRail);
  expect(flipped).not.toBeNull();
  expect(flipped.railBottom).toBeCloseTo(flipped.axisBottom, 3);
  expect(flipped.railRight).toBeCloseTo(flipped.axisRight, 3);
  expect(issues.critical).toEqual([]);
});
